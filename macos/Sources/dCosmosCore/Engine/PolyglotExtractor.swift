import CryptoKit
import Foundation

public struct SymbolCacheEntry: Codable {
    public var hashHex: String
    public var mtimeNs: Int64
    public var facts: ExtractedFileFacts
}

public struct IncrementalScanResult {
    public let facts: [ExtractedFileFacts]
    public let cacheHits: Int
    public let cacheMisses: Int
    public let durationMs: Double
}

public final class SymbolCache {
    private let repoURL: URL
    private var entries: [String: SymbolCacheEntry] = [:]
    public private(set) var hitCount: Int = 0
    public private(set) var missCount: Int = 0

    private var cacheFileURL: URL {
        let dotGit = repoURL.appendingPathComponent(".git")
        if FileManager.default.fileExists(atPath: dotGit.path) {
            return repoURL.appendingPathComponent(".git/dcosmos/cache-swift.json")
        }
        return repoURL.appendingPathComponent(".dcosmos/cache/symbol-cache.json")
    }

    public init(repoURL: URL) {
        self.repoURL = repoURL
    }

    public static func load(at repoURL: URL) -> SymbolCache {
        let cache = SymbolCache(repoURL: repoURL)
        let url = cache.cacheFileURL
        if let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode([String: SymbolCacheEntry].self, from: data) {
            cache.entries = decoded
        }
        return cache
    }

    public static func hashBytes(_ data: Data) -> String {
        let digest = SHA256.hash(data: data)
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    public func getIfFresh(relPath: String, hashHex: String) -> ExtractedFileFacts? {
        if let entry = entries[relPath], entry.hashHex == hashHex {
            hitCount += 1
            return entry.facts
        }
        missCount += 1
        return nil
    }

    public func put(relPath: String, hashHex: String, mtimeNs: Int64, facts: ExtractedFileFacts) {
        entries[relPath] = SymbolCacheEntry(hashHex: hashHex, mtimeNs: mtimeNs, facts: facts)
    }

    public func pruneMissing(livePaths: Set<String>) {
        entries = entries.filter { livePaths.contains($0.key) }
    }

    public func allFacts() -> [ExtractedFileFacts] {
        entries.keys.sorted().compactMap { entries[$0]?.facts }
    }

    public func save() {
        let dir = cacheFileURL.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(entries) {
            try? data.write(to: cacheFileURL, options: .atomic)
        }
    }
}

/// Pure-Swift polyglot structural extractor supporting Swift, Rust, TS/JS/Astro, Python, Go, SQL, and Prisma.
public enum PolyglotExtractor {
    public static let ignoredDirs: Set<String> = [
        ".git", "node_modules", "target", "dist", "build", ".astro", ".next", ".turbo", ".build", ".svelte-kit", ".venv", "__pycache__"
    ]

    public static func isSupportedSourceFile(_ relPath: String) -> Bool {
        let low = relPath.lowercased()
        return low.hasSuffix(".swift")
            || low.hasSuffix(".rs")
            || low.hasSuffix("cargo.toml")
            || low.hasSuffix(".ts")
            || low.hasSuffix(".tsx")
            || low.hasSuffix(".js")
            || low.hasSuffix(".jsx")
            || low.hasSuffix(".mjs")
            || low.hasSuffix(".astro")
            || low.hasSuffix(".py")
            || low.hasSuffix(".go")
            || low.hasSuffix(".sql")
            || low.hasSuffix(".prisma")
    }

    public static func scanWorkspaceIncremental(at root: URL) -> IncrementalScanResult {
        let t0 = Date()
        let cache = SymbolCache.load(at: root)
        let fm = FileManager.default
        var livePaths = Set<String>()
        let rootPrefix = root.path.hasSuffix("/") ? root.path : root.path + "/"

        func processFileURL(_ url: URL, rel: String) {
            let normRel = normalizeRelPath(rel)
            guard isSupportedSourceFile(normRel) else { return }
            let vals = try? url.resourceValues(forKeys: [.isDirectoryKey, .contentModificationDateKey, .fileSizeKey])
            if (vals?.isDirectory ?? false) || (vals?.fileSize ?? 0) > 2 * 1024 * 1024 { return }
            guard let data = try? Data(contentsOf: url) else { return }
            livePaths.insert(normRel)
            let hash = SymbolCache.hashBytes(data)
            if cache.getIfFresh(relPath: normRel, hashHex: hash) != nil {
                return
            }
            let mtimeNs = Int64((vals?.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1_000_000_000)
            let text = String(decoding: data, as: UTF8.self)
            if let facts = extractFileContent(relPath: normRel, content: text) {
                cache.put(relPath: normRel, hashHex: hash, mtimeNs: mtimeNs, facts: facts)
            }
        }

        let dotGit = root.appendingPathComponent(".git")
        if fm.fileExists(atPath: dotGit.path),
           let listed = GitWorktreeReader.runGit(at: root, args: ["ls-files", "--cached", "--others", "--exclude-standard"]) {
            for raw in listed.components(separatedBy: "\n") {
                let rel = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !rel.isEmpty else { continue }
                let segs = rel.split(separator: "/").map(String.init)
                if segs.dropLast().contains(where: { ignoredDirs.contains($0) }) { continue }
                let fileURL = root.appendingPathComponent(rel)
                if fm.fileExists(atPath: fileURL.path) {
                    processFileURL(fileURL, rel: rel)
                }
            }
        } else if let enumerator = fm.enumerator(
            at: root,
            includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey, .fileSizeKey],
            options: [.skipsPackageDescendants, .skipsHiddenFiles]
        ) {
            for case let url as URL in enumerator {
                let name = url.lastPathComponent
                let vals = try? url.resourceValues(forKeys: [.isDirectoryKey])
                if vals?.isDirectory ?? false {
                    if ignoredDirs.contains(name) {
                        enumerator.skipDescendants()
                    }
                    continue
                }
                let rel = url.path.replacingOccurrences(of: rootPrefix, with: "")
                processFileURL(url, rel: rel)
            }
        }

        cache.pruneMissing(livePaths: livePaths)
        cache.save()
        let elapsed = Date().timeIntervalSince(t0) * 1000.0
        return IncrementalScanResult(
            facts: cache.allFacts(),
            cacheHits: cache.hitCount,
            cacheMisses: cache.missCount,
            durationMs: elapsed
        )
    }

    /// Backwards-compatible helper returning a laid-out `BlueprintGraph` and `DocTargetSummary` list.
    public static func scanWorkspace(at root: URL, lens: DiagramLens = .c4Container) -> (BlueprintGraph, [DocTargetSummary]) {
        let scan = scanWorkspaceIncremental(at: root)
        var graph = buildBlueprintGraph(repoRoot: root.path, facts: scan.facts, lens: lens, scope: nil)
        BlueprintLayoutEngine.layout(graph: &graph)
        let docs = DocsEngine.scanDocs(at: root, facts: scan.facts)
        return (graph, docs)
    }

    public static func extractFileContent(relPath: String, content: String) -> ExtractedFileFacts? {
        let norm = normalizeRelPath(relPath)
        let low = norm.lowercased()
        if low.hasSuffix("cargo.toml") {
            return extractCargoToml(relPath: norm, content: content)
        }
        if low.hasSuffix(".rs") {
            return extractRust(relPath: norm, content: content)
        }
        if low.hasSuffix(".swift") {
            return extractSwift(relPath: norm, content: content)
        }
        if low.hasSuffix(".ts") || low.hasSuffix(".tsx") || low.hasSuffix(".js") || low.hasSuffix(".jsx") || low.hasSuffix(".mjs") || low.hasSuffix(".astro") {
            return extractTsJs(relPath: norm, content: content)
        }
        if low.hasSuffix(".py") {
            return extractPython(relPath: norm, content: content)
        }
        if low.hasSuffix(".go") {
            return extractGo(relPath: norm, content: content)
        }
        if low.hasSuffix(".sql") {
            return extractSQL(relPath: norm, content: content)
        }
        if low.hasSuffix(".prisma") {
            return extractPrisma(relPath: norm, content: content)
        }
        return nil
    }

    // MARK: - Language Extractors

    private static func extractCargoToml(relPath: String, content: String) -> ExtractedFileFacts {
        var pkgName: String?
        var imports: [String] = []
        var inDeps = false
        for raw in content.split(separator: "\n") {
            let t = raw.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("[") {
                inDeps = t == "[dependencies]" || t == "[workspace.dependencies]"
                continue
            }
            if t.hasPrefix("name ="), pkgName == nil {
                pkgName = t.split(separator: "=", maxSplits: 1).last?.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "\"'"))
            } else if inDeps, let eq = t.firstIndex(of: "="), !t.hasPrefix("#") {
                let dep = String(t[..<eq]).trimmingCharacters(in: .whitespaces)
                if !dep.isEmpty { imports.append(dep) }
            }
        }
        return ExtractedFileFacts(relPath: relPath, language: "rust", packageOrCrate: pkgName, imports: imports)
    }

    private static func extractRust(relPath: String, content: String) -> ExtractedFileFacts {
        var imports: [String] = []
        var symbols: [ExtractedSymbol] = []
        var routes: [String] = []
        var states: [String] = []
        var pendingTauriCmd = false
        var activeStateEnum = false
        var braceDepth = 0
        let lines = content.components(separatedBy: "\n")

        for (idx, raw) in lines.enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let lineNo = idx + 1
            if t.contains("#[tauri::command]") {
                pendingTauriCmd = true
                continue
            }
            if t.hasPrefix("use ") {
                let mod = t.dropFirst(4).trimmingCharacters(in: CharacterSet(charactersIn: "; "))
                if !mod.isEmpty { imports.append(mod) }
            }
            if let name = captureFirst(#"(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z0-9_]+)"#, in: t) {
                let kind = pendingTauriCmd ? "ipc" : "fn"
                symbols.append(ExtractedSymbol(name: name, kind: kind, line: lineNo, isPublic: t.hasPrefix("pub") || pendingTauriCmd))
                pendingTauriCmd = false
            } else {
                pendingTauriCmd = false
            }
            if let st = captureFirst(#"(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait)\s+([A-Za-z0-9_]+)"#, group: 2, in: t) {
                let isEnum = t.contains("enum ")
                symbols.append(ExtractedSymbol(name: st, kind: isEnum ? "enum" : "struct", line: lineNo, isPublic: t.hasPrefix("pub")))
                if isEnum && isStateEnumName(st) {
                    activeStateEnum = true
                    braceDepth = t.filter({ $0 == "{" }).count - t.filter({ $0 == "}" }).count
                    continue
                }
            } else if activeStateEnum {
                if !t.isEmpty && !t.hasPrefix("//") && !t.hasPrefix("#") && !t.hasPrefix("}"),
                   let variant = captureFirst(#"^([A-Z][A-Za-z0-9_]*)"#, in: t) {
                    states.append(variant)
                }
                braceDepth += t.filter({ $0 == "{" }).count - t.filter({ $0 == "}" }).count
                if braceDepth <= 0 { activeStateEnum = false }
            }
            if let rt = captureFirst(#"#\[(?:get|post|put|delete|patch)\("([^"]+)"\)"#, in: t) {
                routes.append(rt)
            }
        }
        appendSqlRefSymbols(in: content, into: &symbols)
        return ExtractedFileFacts(relPath: relPath, language: "rust", packageOrCrate: inferCrateName(relPath), imports: imports, symbols: symbols, states: Array(Set(states)).sorted(), routes: routes)
    }

    private static func extractSwift(relPath: String, content: String) -> ExtractedFileFacts {
        var imports: [String] = []
        var symbols: [ExtractedSymbol] = []
        var states: [String] = []
        var activeStateEnum = false
        var braceDepth = 0
        for (idx, raw) in content.components(separatedBy: "\n").enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let lineNo = idx + 1
            if t.hasPrefix("import ") {
                imports.append(String(t.dropFirst(7)).trimmingCharacters(in: .whitespaces))
            }
            if let name = captureFirst(#"(?:public|internal|private|fileprivate)?\s*(?:static\s+)?func\s+([A-Za-z0-9_]+)"#, in: t) {
                symbols.append(ExtractedSymbol(name: name, kind: "fn", line: lineNo, isPublic: !t.hasPrefix("private")))
            }
            if let name = captureFirst(#"(?:public|internal|final)?\s*(?:struct|class|enum|actor|protocol)\s+([A-Za-z0-9_]+)"#, in: t) {
                let isEnum = t.contains("enum ")
                symbols.append(ExtractedSymbol(name: name, kind: isEnum ? "enum" : "struct", line: lineNo, isPublic: !t.hasPrefix("private")))
                if isEnum && isStateEnumName(name) {
                    activeStateEnum = true
                    braceDepth = t.filter({ $0 == "{" }).count - t.filter({ $0 == "}" }).count
                    continue
                }
            } else if activeStateEnum {
                if t.hasPrefix("case "), let c = captureFirst(#"case\s+([A-Za-z0-9_]+)"#, in: t) {
                    states.append(c)
                }
                braceDepth += t.filter({ $0 == "{" }).count - t.filter({ $0 == "}" }).count
                if braceDepth <= 0 { activeStateEnum = false }
            }
        }
        return ExtractedFileFacts(relPath: relPath, language: "swift", packageOrCrate: inferSwiftModule(relPath), imports: imports, symbols: symbols, states: Array(Set(states)).sorted())
    }

    private static func extractTsJs(relPath: String, content: String) -> ExtractedFileFacts {
        var imports: [String] = []
        var symbols: [ExtractedSymbol] = []
        var routes: [String] = []
        var httpCalls: [String] = []
        var states: [String] = []
        var activeStateEnum = false
        var braceDepth = 0
        for (idx, raw) in content.components(separatedBy: "\n").enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let lineNo = idx + 1
            if let imp = captureFirst(#"from\s+["']([^"']+)["']"#, in: t) {
                imports.append(imp)
            }
            if let fn = captureFirst(#"(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)"#, in: t) {
                symbols.append(ExtractedSymbol(name: fn, kind: "fn", line: lineNo, isPublic: t.contains("export ")))
            }
            if let cls = captureFirst(#"(?:export\s+)?(?:class|interface|type|enum)\s+([A-Za-z0-9_]+)"#, in: t) {
                let isEnum = t.contains("enum ")
                symbols.append(ExtractedSymbol(name: cls, kind: isEnum ? "enum" : "struct", line: lineNo, isPublic: t.contains("export ")))
                if isEnum && isStateEnumName(cls) {
                    activeStateEnum = true
                    braceDepth = t.filter({ $0 == "{" }).count - t.filter({ $0 == "}" }).count
                    continue
                }
                // TS union type: type OrderState = 'pending' | 'paid' | 'shipped';
                if t.contains("type "), isStateEnumName(cls), let eqIdx = t.firstIndex(of: "=") {
                    let rhs = String(t[t.index(after: eqIdx)...])
                    for lit in captureAll(#"["']([A-Za-z0-9_-]+)["']"#, in: rhs) {
                        states.append(lit)
                    }
                }
            } else if activeStateEnum {
                if let member = captureFirst(#"^([A-Za-z_][A-Za-z0-9_]*)\s*(?:=|,|$)"#, in: t) {
                    states.append(member)
                }
                braceDepth += t.filter({ $0 == "{" }).count - t.filter({ $0 == "}" }).count
                if braceDepth <= 0 { activeStateEnum = false }
            }
            if let invokeCmd = captureFirst(#"invoke(?:<[^>]+>)?\(\s*["']([A-Za-z0-9_]+)["']"#, in: t) {
                symbols.append(ExtractedSymbol(name: invokeCmd, kind: "ipc", line: lineNo, isPublic: true))
            }
            if let rt = captureFirst(#"\.(?:get|post|put|delete|patch)\(\s*["'](/[^"']*)["']"#, in: t) {
                routes.append(rt)
            }
            if let url = captureFirst(#"fetch\(\s*["']([^"']+)["']"#, in: t) {
                httpCalls.append(url)
            }
        }
        appendSqlRefSymbols(in: content, into: &symbols)
        return ExtractedFileFacts(relPath: relPath, language: "typescript", packageOrCrate: inferTsPackage(relPath), imports: imports, symbols: symbols, states: Array(Set(states)).sorted(), routes: routes, httpCalls: httpCalls)
    }

    private static func extractPython(relPath: String, content: String) -> ExtractedFileFacts {
        var imports: [String] = []
        var symbols: [ExtractedSymbol] = []
        var routes: [String] = []
        var states: [String] = []
        var activeStateIndent: Int?
        for (idx, raw) in content.components(separatedBy: "\n").enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let indent = raw.prefix(while: { $0 == " " || $0 == "\t" }).count
            let lineNo = idx + 1
            if let baseIndent = activeStateIndent {
                if !t.isEmpty && indent <= baseIndent {
                    activeStateIndent = nil
                } else if let member = captureFirst(#"^([A-Za-z_][A-Za-z0-9_]*)\s*="#, in: t) {
                    states.append(member)
                }
            }
            if let imp = captureFirst(#"^(?:from|import)\s+([A-Za-z0-9_.]+)"#, in: t) {
                imports.append(imp)
            }
            if let fn = captureFirst(#"^(?:async\s+)?def\s+([A-Za-z0-9_]+)"#, in: t) {
                symbols.append(ExtractedSymbol(name: fn, kind: "fn", line: lineNo, isPublic: !fn.hasPrefix("_")))
            }
            if let cls = captureFirst(#"^class\s+([A-Za-z0-9_]+)"#, in: t) {
                symbols.append(ExtractedSymbol(name: cls, kind: "struct", line: lineNo, isPublic: true))
                if isStateEnumName(cls) && t.lowercased().contains("enum") {
                    activeStateIndent = indent
                }
            }
            if let rt = captureFirst(#"@(?:app|router)\.(?:get|post|put|delete|route)\(\s*["']([^"']+)["']"#, in: t) {
                routes.append(rt)
            }
        }
        appendSqlRefSymbols(in: content, into: &symbols)
        return ExtractedFileFacts(relPath: relPath, language: "python", imports: imports, symbols: symbols, states: Array(Set(states)).sorted(), routes: routes)
    }

    private static func extractGo(relPath: String, content: String) -> ExtractedFileFacts {
        var imports: [String] = []
        var symbols: [ExtractedSymbol] = []
        var states: [String] = []
        var stateTypeNames = Set<String>()
        for (idx, raw) in content.components(separatedBy: "\n").enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let lineNo = idx + 1
            if let imp = captureFirst(#"^import\s+"([^"]+)""#, in: t) {
                imports.append(imp)
            }
            if let fn = captureFirst(#"^func\s+(?:\([^)]+\)\s+)?([A-Za-z0-9_]+)"#, in: t) {
                let isPub = fn.first?.isUppercase ?? false
                symbols.append(ExtractedSymbol(name: fn, kind: "fn", line: lineNo, isPublic: isPub))
            }
            if let st = captureFirst(#"^type\s+([A-Za-z0-9_]+)\s+(?:struct|interface|string|int)"#, in: t) {
                let isPub = st.first?.isUppercase ?? false
                symbols.append(ExtractedSymbol(name: st, kind: isStateEnumName(st) ? "enum" : "struct", line: lineNo, isPublic: isPub))
                if isStateEnumName(st) { stateTypeNames.insert(st) }
            }
            if let cName = captureFirst(#"^([A-Za-z0-9_]+)\s+([A-Za-z0-9_]+)\s*="#, group: 1, in: t),
               let cType = captureFirst(#"^([A-Za-z0-9_]+)\s+([A-Za-z0-9_]+)\s*="#, group: 2, in: t),
               stateTypeNames.contains(cType) || isStateEnumName(cType) {
                states.append(cName)
            }
        }
        appendSqlRefSymbols(in: content, into: &symbols)
        return ExtractedFileFacts(relPath: relPath, language: "go", imports: imports, symbols: symbols, states: Array(Set(states)).sorted())
    }

    private static func extractSQL(relPath: String, content: String) -> ExtractedFileFacts {
        var tables: [TableSchema] = []
        let lines = content.components(separatedBy: "\n")
        var currentTable: TableSchema?
        for (idx, raw) in lines.enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let lineNo = idx + 1
            if let tbl = captureFirst(#"(?i)CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"\[]?([A-Za-z0-9_.]+)[`"\]]?"#, in: t) {
                if let prev = currentTable { tables.append(prev) }
                currentTable = TableSchema(name: tbl, line: lineNo, columns: [])
                continue
            }
            if var cur = currentTable {
                if t.hasPrefix(")") || t.hasPrefix(");") {
                    tables.append(cur)
                    currentTable = nil
                } else if !t.isEmpty && !t.hasPrefix("--") && !t.uppercased().hasPrefix("PRIMARY KEY") && !t.uppercased().hasPrefix("CONSTRAINT") && !t.uppercased().hasPrefix("UNIQUE") {
                    let parts = t.trimmingCharacters(in: CharacterSet(charactersIn: ",")).split(separator: " ", maxSplits: 2)
                    if parts.count >= 2 {
                        let colName = String(parts[0]).trimmingCharacters(in: CharacterSet(charactersIn: "`\"[]"))
                        let colType = String(parts[1])
                        let up = t.uppercased()
                        let isPk = up.contains("PRIMARY KEY")
                        let fkTable = captureFirst(#"(?i)REFERENCES\s+[`"\[]?([A-Za-z0-9_.]+)[`"\]]?"#, in: t)
                        cur.columns.append(TableColumn(
                            name: colName,
                            colType: colType,
                            isPrimary: isPk,
                            isForeignKey: fkTable != nil,
                            foreignTable: fkTable,
                            nullable: !up.contains("NOT NULL")
                        ))
                        currentTable = cur
                    }
                }
            }
        }
        if let prev = currentTable { tables.append(prev) }
        return ExtractedFileFacts(relPath: relPath, language: "sql", tables: tables)
    }

    private static func extractPrisma(relPath: String, content: String) -> ExtractedFileFacts {
        var tables: [TableSchema] = []
        var current: TableSchema?
        for (idx, raw) in content.components(separatedBy: "\n").enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let lineNo = idx + 1
            if let m = captureFirst(#"^model\s+([A-Za-z0-9_]+)\s*\{"#, in: t) {
                if let prev = current { tables.append(prev) }
                current = TableSchema(name: m, line: lineNo, columns: [])
                continue
            }
            if var cur = current {
                if t == "}" {
                    tables.append(cur)
                    current = nil
                } else if !t.isEmpty && !t.hasPrefix("//") && !t.hasPrefix("@@") {
                    let parts = t.split(whereSeparator: { $0.isWhitespace })
                    if parts.count >= 2 {
                        let colName = String(parts[0])
                        let rawType = String(parts[1])
                        let nullable = rawType.hasSuffix("?")
                        let cleanType = rawType.trimmingCharacters(in: CharacterSet(charactersIn: "?[]"))
                        let isPk = t.contains("@id")
                        let isFk = t.contains("@relation")
                        cur.columns.append(TableColumn(name: colName, colType: cleanType, isPrimary: isPk, isForeignKey: isFk, foreignTable: isFk ? cleanType : nil, nullable: nullable))
                        current = cur
                    }
                }
            }
        }
        if let prev = current { tables.append(prev) }
        return ExtractedFileFacts(relPath: relPath, language: "prisma", tables: tables)
    }

    // MARK: - Blueprint Graph Construction & C4 Rollup

    public static func buildBlueprintGraph(
        repoRoot: String,
        facts: [ExtractedFileFacts],
        lens: DiagramLens,
        scope: String? = nil
    ) -> BlueprintGraph {
        let t0 = Date()
        let scoped = facts.filter { f in
            guard let scope, !scope.trimmingCharacters(in: .whitespaces).isEmpty else { return true }
            let clean = scope.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            return f.relPath.hasPrefix(clean)
        }

        var graph: BlueprintGraph
        switch lens {
        case .entityRelation:
            graph = buildErGraph(repoRoot: repoRoot, facts: scoped)
        case .sequence:
            graph = buildSequenceGraph(repoRoot: repoRoot, facts: scoped)
        case .stateMachine:
            graph = buildStateGraph(repoRoot: repoRoot, facts: scoped)
        case .c4Context, .c4Container, .c4Component:
            let component = buildModuleGraph(repoRoot: repoRoot, facts: scoped, lens: .c4Component)
            graph = (lens == .c4Component) ? component : rollupToOrbit(component, targetLens: lens)
        case .c4Code:
            graph = buildCodeGraph(repoRoot: repoRoot, facts: scoped)
        case .dataflow, .blastRadius, .runtime:
            let base = buildModuleGraph(repoRoot: repoRoot, facts: scoped, lens: lens)
            var rolled = rollupToOrbit(base, targetLens: .c4Container)
            rolled.lens = lens
            graph = rolled
        }
        graph.scope = scope
        graph.generatedAtMs = Int64(Date().timeIntervalSince1970 * 1000)
        graph.computeDurationMs = Date().timeIntervalSince(t0) * 1000.0
        return graph
    }

    public static func rollupToOrbit(_ source: BlueprintGraph, targetLens: DiagramLens) -> BlueprintGraph {
        if source.lens == targetLens { return source }
        switch targetLens {
        case .c4Context:
            return rollupGroup(source, targetLens: targetLens, depth: 1, defaultKind: .container)
        case .c4Container:
            return rollupGroup(source, targetLens: targetLens, depth: 2, defaultKind: .crateOrPackage)
        case .c4Component:
            return rollupGroup(source, targetLens: targetLens, depth: 3, defaultKind: .module)
        default:
            return source
        }
    }

    private static func rollupGroup(
        _ source: BlueprintGraph,
        targetLens: DiagramLens,
        depth: Int,
        defaultKind: NodeKind
    ) -> BlueprintGraph {
        var nodeToGroup: [String: String] = [:]
        var groups: [String: BlueprintNode] = [:]
        var childCounts: [String: Int] = [:]
        var groupAgents: [String: Set<String>] = [:]

        for node in source.nodes {
            let gid: String
            let glabel: String
            let gpaths: [String]
            if node.kind == .actor || node.kind == .externalSystem {
                gid = node.id
                glabel = node.label
                gpaths = node.boundPaths
            } else if let firstPath = node.boundPaths.first {
                let segs = firstPath.split(separator: "/").map(String.init)
                let joined = segs.prefix(min(segs.count, depth)).joined(separator: "/")
                gid = slugIdentifier("grp_\(joined)")
                glabel = joined.isEmpty ? node.label : joined
                gpaths = joined.isEmpty ? node.boundPaths : [joined]
            } else {
                gid = node.id
                glabel = node.label
                gpaths = node.boundPaths
            }
            nodeToGroup[node.id] = gid
            var entry = groups[gid] ?? BlueprintNode(
                id: gid,
                kind: (node.kind == .actor || node.kind == .externalSystem) ? node.kind : defaultKind,
                label: glabel,
                boundPaths: gpaths
            )
            entry.diffState = entry.diffState.combine(node.diffState)
            entry.driftWarningCount += node.driftWarningCount
            if entry.activeRuntimePort == nil { entry.activeRuntimePort = node.activeRuntimePort }
            for p in node.boundPaths where !entry.boundPaths.contains(p) && entry.boundPaths.count < 16 {
                entry.boundPaths.append(p)
            }
            for a in node.activeAgentIds {
                groupAgents[gid, default: []].insert(a)
            }
            childCounts[gid, default: 0] += 1
            groups[gid] = entry
        }

        let nodes: [BlueprintNode] = groups.keys.sorted().compactMap { gid in
            guard var n = groups[gid] else { return nil }
            n.activeAgentIds = Array(groupAgents[gid] ?? []).sorted()
            let count = childCounts[gid] ?? 1
            if count > 1 {
                n.subtitle = "\(count) modules"
            }
            return n
        }

        var edgeMap: [String: BlueprintEdge] = [:]
        for e in source.edges {
            guard let gs = nodeToGroup[e.sourceId], let gt = nodeToGroup[e.targetId], gs != gt else { continue }
            let key = "\(gs)->\(gt)"
            var entry = edgeMap[key] ?? BlueprintEdge(sourceId: gs, targetId: gt, kind: e.kind, label: e.label)
            entry.diffState = entry.diffState.combine(e.diffState)
            if entry.violatesRuleId == nil { entry.violatesRuleId = e.violatesRuleId }
            edgeMap[key] = entry
        }

        return BlueprintGraph(
            repoRoot: source.repoRoot,
            lens: targetLens,
            scope: source.scope,
            baseRef: source.baseRef,
            nodes: nodes,
            edges: edgeMap.values.sorted { $0.id < $1.id }
        )
    }

    private static func buildModuleGraph(repoRoot: String, facts: [ExtractedFileFacts], lens: DiagramLens) -> BlueprintGraph {
        var nodes: [String: BlueprintNode] = [:]
        var pkgToNode: [String: String] = [:]
        var ipcHandlers: [String: String] = [:]
        var tableNodes: [String: String] = [:]

        for f in facts {
            let id = slugIdentifier(f.relPath)
            let label = f.relPath.split(separator: "/").last.map(String.init) ?? f.relPath
            let kind: NodeKind = !f.tables.isEmpty ? .dbTable : (f.relPath.contains("/crates/") || f.relPath.hasSuffix("Cargo.toml") || f.relPath.hasSuffix("Package.swift") ? .crateOrPackage : .module)
            let pubCount = f.symbols.filter { $0.isPublic }.count
            var node = BlueprintNode(id: id, kind: kind, label: label, subtitle: "\(f.language) · \(pubCount) sym", boundPaths: [f.relPath])
            node.parentId = f.packageOrCrate.map { slugIdentifier("grp_\($0)") }
            nodes[id] = node

            if let pkg = f.packageOrCrate {
                pkgToNode[pkg.replacingOccurrences(of: "-", with: "_")] = id
            }
            for sym in f.symbols where sym.kind == "ipc" && f.language == "rust" {
                ipcHandlers[sym.name] = id
            }
            for t in f.tables {
                tableNodes[t.name] = id
            }
        }

        var edgeMap: [String: BlueprintEdge] = [:]
        let allFileIds = Dictionary(facts.map { (slugIdentifier($0.relPath), $0) }, uniquingKeysWith: { first, _ in first })

        for f in facts {
            let srcId = slugIdentifier(f.relPath)
            for imp in f.imports {
                let impKey = imp.split(separator: "/").last.map(String.init) ?? imp
                let cleanImp = impKey.replacingOccurrences(of: "-", with: "_").replacingOccurrences(of: ".ts", with: "").replacingOccurrences(of: ".js", with: "")
                if let targetId = pkgToNode[cleanImp], targetId != srcId {
                    let e = BlueprintEdge(sourceId: srcId, targetId: targetId, kind: .imports)
                    edgeMap[e.id] = e
                } else if let match = allFileIds.first(where: { $0.value.relPath.contains("/\(cleanImp).") || $0.value.relPath.hasSuffix("/\(cleanImp).swift") || $0.value.relPath.hasSuffix("/\(cleanImp).rs") }), match.key != srcId {
                    let e = BlueprintEdge(sourceId: srcId, targetId: match.key, kind: .imports)
                    edgeMap[e.id] = e
                }
            }
            for sym in f.symbols where sym.kind == "ipc" && f.language == "typescript" {
                if let targetId = ipcHandlers[sym.name], targetId != srcId {
                    let e = BlueprintEdge(sourceId: srcId, targetId: targetId, kind: .ipc, label: sym.name)
                    edgeMap[e.id] = e
                }
            }
            if !f.httpCalls.isEmpty {
                for other in facts where !other.routes.isEmpty {
                    let targetId = slugIdentifier(other.relPath)
                    if targetId != srcId {
                        let e = BlueprintEdge(sourceId: srcId, targetId: targetId, kind: .http, label: f.httpCalls.first)
                        edgeMap[e.id] = e
                    }
                }
            }
            for sym in f.symbols where sym.kind == "sql_ref" {
                if let tableNodeId = tableNodes[sym.name], tableNodeId != srcId {
                    let e = BlueprintEdge(sourceId: srcId, targetId: tableNodeId, kind: .readsWrites, label: sym.name)
                    edgeMap[e.id] = e
                }
            }
        }

        return BlueprintGraph(
            repoRoot: repoRoot,
            lens: lens,
            nodes: nodes.values.sorted { $0.id < $1.id },
            edges: edgeMap.values.sorted { $0.id < $1.id }
        )
    }

    private static func buildCodeGraph(repoRoot: String, facts: [ExtractedFileFacts]) -> BlueprintGraph {
        var nodes: [BlueprintNode] = []
        var edges: [BlueprintEdge] = []
        for f in facts.prefix(24) {
            let fileLabel = f.relPath.split(separator: "/").last.map(String.init) ?? f.relPath
            let modId = slugIdentifier("mod_\(f.relPath)")
            nodes.append(BlueprintNode(
                id: modId,
                kind: .module,
                label: fileLabel,
                subtitle: f.language,
                boundPaths: [f.relPath]
            ))
            let pubSyms = f.symbols.filter { $0.kind != "sql_ref" && $0.isPublic }.prefix(8)
            for sym in pubSyms {
                let id = slugIdentifier("\(f.relPath)_\(sym.name)_\(sym.line)")
                let kind: NodeKind = sym.kind == "ipc" ? .ipcCommand : (sym.kind == "route" ? .routeOrEndpoint : .module)
                var symNode = BlueprintNode(
                    id: id,
                    kind: kind,
                    label: sym.name,
                    subtitle: "\(sym.kind) · \(fileLabel):\(sym.line)",
                    boundPaths: [f.relPath],
                    symbolName: sym.name,
                    lineRange: [sym.line, sym.line]
                )
                symNode.parentId = modId
                nodes.append(symNode)
                edges.append(BlueprintEdge(sourceId: modId, targetId: id, kind: .calls, label: sym.kind))
            }
        }
        return BlueprintGraph(repoRoot: repoRoot, lens: .c4Code, nodes: nodes, edges: edges)
    }

    private static func buildErGraph(repoRoot: String, facts: [ExtractedFileFacts]) -> BlueprintGraph {
        var nodes: [BlueprintNode] = []
        var edges: [BlueprintEdge] = []
        var erColumns: [String: [ErColumnSpec]] = [:]
        var tableIds: [String: String] = [:]

        for f in facts {
            for t in f.tables {
                let id = slugIdentifier("tbl_\(t.name)")
                tableIds[t.name] = id
                nodes.append(BlueprintNode(
                    id: id,
                    kind: .dbTable,
                    label: t.name,
                    subtitle: "\(t.columns.count) cols · \(f.language)",
                    boundPaths: [f.relPath],
                    height: Double(max(64, 42 + t.columns.prefix(10).count * 18))
                ))
                erColumns[id] = t.columns.map {
                    ErColumnSpec(name: $0.name, colType: $0.colType, isPrimary: $0.isPrimary, isForeignKey: $0.isForeignKey, nullable: $0.nullable)
                }
            }
        }
        for f in facts {
            for t in f.tables {
                guard let srcId = tableIds[t.name] else { continue }
                for col in t.columns where col.isForeignKey {
                    if let fk = col.foreignTable, let dstId = tableIds[fk], dstId != srcId {
                        edges.append(BlueprintEdge(sourceId: srcId, targetId: dstId, kind: .foreignKey, label: col.name))
                    }
                }
            }
        }
        return BlueprintGraph(repoRoot: repoRoot, lens: .entityRelation, nodes: nodes, edges: edges, erColumns: erColumns)
    }

    private static func buildSequenceGraph(repoRoot: String, facts: [ExtractedFileFacts]) -> BlueprintGraph {
        // Trace real 3-tier call chains: Client UI (invoke/fetch) -> Backend IPC/Route -> SQL Table
        let component = buildModuleGraph(repoRoot: repoRoot, facts: facts, lens: .c4Component)
        let ipcEdges = component.edges.filter { $0.kind == .ipc || $0.kind == .http }
        let dbEdges = component.edges.filter { $0.kind == .readsWrites }

        if !ipcEdges.isEmpty || !dbEdges.isEmpty {
            let nodeById = Dictionary(component.nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            var seqNodeIds = Set<String>()
            var seqEdges: [BlueprintEdge] = []
            var steps: [SequenceStep] = []
            var idx = 1

            for e in ipcEdges.prefix(16) {
                seqNodeIds.insert(e.sourceId)
                seqNodeIds.insert(e.targetId)
                seqEdges.append(e)
                steps.append(SequenceStep(
                    index: idx,
                    fromNodeId: e.sourceId,
                    toNodeId: e.targetId,
                    message: e.label ?? e.kind.rawValue,
                    protocolName: e.kind == .ipc ? "IPC" : "HTTP"
                ))
                idx += 1

                for dbe in dbEdges where dbe.sourceId == e.targetId {
                    seqNodeIds.insert(dbe.targetId)
                    seqEdges.append(dbe)
                    steps.append(SequenceStep(
                        index: idx,
                        fromNodeId: dbe.sourceId,
                        toNodeId: dbe.targetId,
                        message: dbe.label ?? "SQL",
                        protocolName: "DB"
                    ))
                    idx += 1
                }
            }

            // Include standalone DB edges if no IPC edge linked them yet
            if steps.isEmpty {
                for dbe in dbEdges.prefix(16) {
                    seqNodeIds.insert(dbe.sourceId)
                    seqNodeIds.insert(dbe.targetId)
                    seqEdges.append(dbe)
                    steps.append(SequenceStep(
                        index: idx,
                        fromNodeId: dbe.sourceId,
                        toNodeId: dbe.targetId,
                        message: dbe.label ?? "SQL",
                        protocolName: "DB"
                    ))
                    idx += 1
                }
            }

            let seqNodes = seqNodeIds.sorted().compactMap { nodeById[$0] }
            if !seqNodes.isEmpty {
                return BlueprintGraph(
                    repoRoot: repoRoot,
                    lens: .sequence,
                    nodes: seqNodes,
                    edges: seqEdges,
                    sequenceSteps: steps
                )
            }
        }

        // Fallback to container-level edges
        let base = rollupToOrbit(component, targetLens: .c4Container)
        var steps: [SequenceStep] = []
        for (i, e) in base.edges.enumerated() {
            let proto: String
            switch e.kind {
            case .ipc: proto = "IPC"
            case .http: proto = "HTTP"
            case .readsWrites: proto = "DB"
            default: proto = "CALL"
            }
            steps.append(SequenceStep(
                index: i + 1,
                fromNodeId: e.sourceId,
                toNodeId: e.targetId,
                message: e.label ?? e.kind.rawValue,
                protocolName: proto
            ))
        }
        return BlueprintGraph(
            repoRoot: repoRoot,
            lens: .sequence,
            nodes: base.nodes,
            edges: base.edges,
            sequenceSteps: steps
        )
    }

    private static func buildStateGraph(repoRoot: String, facts: [ExtractedFileFacts]) -> BlueprintGraph {
        var nodes: [BlueprintNode] = []
        var edges: [BlueprintEdge] = []
        var seen = Set<String>()
        for f in facts {
            var prevId: String?
            for st in f.states.prefix(12) {
                let id = slugIdentifier("st_\(st)")
                if seen.insert(id).inserted {
                    nodes.append(BlueprintNode(id: id, kind: .stateNode, label: st, subtitle: f.relPath, boundPaths: [f.relPath]))
                }
                if let p = prevId, p != id {
                    edges.append(BlueprintEdge(sourceId: p, targetId: id, kind: .transitionsTo))
                }
                prevId = id
            }
        }
        return BlueprintGraph(repoRoot: repoRoot, lens: .stateMachine, nodes: nodes, edges: edges)
    }

    // MARK: - Workspace Scanning & Monorepo Subprojects

    public static func scanWorkspaces(roots: [String], pinnedRepos: [String] = []) -> [WorkspaceEntry] {
        var entriesByKey: [String: WorkspaceEntry] = [:]
        let fm = FileManager.default

        func addRepoURL(_ url: URL) {
            let key = normalizeProjectPathKey(url.path)
            guard entriesByKey[key] == nil else { return }
            var isDir: ObjCBool = false
            guard fm.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue else { return }
            let entry = makeWorkspaceEntry(at: url)
            entriesByKey[key] = entry
        }

        for p in pinnedRepos {
            let trimmed = p.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                addRepoURL(URL(fileURLWithPath: trimmed))
            }
        }

        for rootPath in roots {
            let trimmed = rootPath.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, trimmed != "/" else { continue }
            let rootURL = URL(fileURLWithPath: trimmed)
            if isLikelyProjectDir(rootURL) {
                addRepoURL(rootURL)
            }
            if let children = try? fm.contentsOfDirectory(at: rootURL, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) {
                for child in children {
                    let isDir = (try? child.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
                    guard isDir, !ignoredDirs.contains(child.lastPathComponent) else { continue }
                    if isLikelyProjectDir(child) {
                        addRepoURL(child)
                    }
                }
            }
        }

        return entriesByKey.values.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
    }

    public static func makeWorkspaceEntry(at url: URL) -> WorkspaceEntry {
        let name = url.lastPathComponent
        let branch = GitWorktreeReader.currentBranch(at: url)
        let dirty = GitWorktreeReader.dirtyFiles(at: url)
        let worktrees = GitWorktreeReader.listWorktrees(at: url)
        let intents = GitWorktreeReader.readAgentIntents(at: url)
        let docsFw = detectDocFramework(at: url)
        let subprojects = detectSubprojects(at: url)
        var agentCount = intents.count
        if !dirty.isEmpty { agentCount += 1 }
        return WorkspaceEntry(
            path: url.path,
            name: name,
            docFramework: docsFw,
            branch: branch,
            dirtyCount: dirty.count,
            worktreeCount: max(1, worktrees.count),
            driftCount: 0,
            activeAgentCount: agentCount,
            subprojects: subprojects
        )
    }

    private static let excludedSubprojectNames: Set<String> = [
        "tests", "test", "fixtures", "scripts", "vendor", "assets", "public"
    ]

    public static func detectSubprojects(at root: URL) -> [SubprojectEntry] {
        let fm = FileManager.default
        var found: [String: SubprojectEntry] = [:]

        func recordSubproject(relPath: String) {
            let cleanRel = normalizeRelPath(relPath).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            guard !cleanRel.isEmpty else { return }
            let segs = cleanRel.split(separator: "/").map(String.init)
            if segs.contains(where: { ignoredDirs.contains($0) || excludedSubprojectNames.contains($0.lowercased()) }) {
                return
            }
            let dir = root.appendingPathComponent(cleanRel)
            var isDir: ObjCBool = false
            guard fm.fileExists(atPath: dir.path, isDirectory: &isDir), isDir.boolValue else { return }
            guard let kind = classifyProjectDir(dir) else { return }
            found[cleanRel] = SubprojectEntry(path: dir.path, relPath: cleanRel, name: dir.lastPathComponent, kind: kind)
        }

        // 1. Parse package.json `workspaces`
        let pkgJSON = root.appendingPathComponent("package.json")
        if let data = try? Data(contentsOf: pkgJSON),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            var patterns: [String] = []
            if let arr = obj["workspaces"] as? [String] {
                patterns = arr
            } else if let dict = obj["workspaces"] as? [String: Any], let arr = dict["packages"] as? [String] {
                patterns = arr
            }
            for pat in patterns {
                for rel in expandWorkspaceGlob(root: root, pattern: pat) {
                    recordSubproject(relPath: rel)
                }
            }
        }

        // 2. Parse pnpm-workspace.yaml
        let pnpmYAML = root.appendingPathComponent("pnpm-workspace.yaml")
        if let raw = try? String(contentsOf: pnpmYAML, encoding: .utf8) {
            for line in raw.components(separatedBy: "\n") {
                let t = line.trimmingCharacters(in: .whitespaces)
                if t.hasPrefix("- ") {
                    let pat = t.dropFirst(2).trimmingCharacters(in: CharacterSet(charactersIn: "\"' "))
                    for rel in expandWorkspaceGlob(root: root, pattern: pat) {
                        recordSubproject(relPath: rel)
                    }
                }
            }
        }

        // 3. Parse Cargo.toml `[workspace] members` (root + depth-1)
        func parseCargoWorkspace(at cargoDir: URL, prefix: String) {
            let toml = cargoDir.appendingPathComponent("Cargo.toml")
            guard let raw = try? String(contentsOf: toml, encoding: .utf8) else { return }
            if let block = captureFirst(#"(?s)\[workspace\].*?members\s*=\s*\[(.*?)\]"#, in: raw) {
                for pat in captureAll(#"["']([^"']+)["']"#, in: block) {
                    for rel in expandWorkspaceGlob(root: cargoDir, pattern: pat) {
                        recordSubproject(relPath: prefix.isEmpty ? rel : "\(prefix)/\(rel)")
                    }
                }
            }
        }
        parseCargoWorkspace(at: root, prefix: "")

        // 4. Scan depth-1 and depth-2 directories (including depth-1 Cargo.toml workspaces, .csproj/.fsproj, docs-site configs)
        guard let children = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) else {
            return found.values.sorted { $0.relPath < $1.relPath }
        }
        for child in children {
            let isDir = (try? child.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            let childName = child.lastPathComponent
            guard isDir, !ignoredDirs.contains(childName), !excludedSubprojectNames.contains(childName.lowercased()) else { continue }
            parseCargoWorkspace(at: child, prefix: childName)
            recordSubproject(relPath: childName)
            if let grand = try? fm.contentsOfDirectory(at: child, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) {
                for g in grand {
                    let gDir = (try? g.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
                    let gName = g.lastPathComponent
                    guard gDir, !ignoredDirs.contains(gName), !excludedSubprojectNames.contains(gName.lowercased()) else { continue }
                    recordSubproject(relPath: "\(childName)/\(gName)")
                }
            }
        }
        return found.values.sorted { $0.relPath < $1.relPath }
    }

    private static func expandWorkspaceGlob(root: URL, pattern: String) -> [String] {
        let clean = pattern.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        guard !clean.isEmpty, !clean.hasPrefix("!") else { return [] }
        let fm = FileManager.default
        if clean.hasSuffix("/*") {
            let baseRel = String(clean.dropLast(2))
            let baseURL = root.appendingPathComponent(baseRel)
            guard let children = try? fm.contentsOfDirectory(at: baseURL, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) else {
                return []
            }
            return children.compactMap { child in
                let isDir = (try? child.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
                guard isDir else { return nil }
                return "\(baseRel)/\(child.lastPathComponent)"
            }
        }
        return [clean]
    }

    private static func isLikelyProjectDir(_ dir: URL) -> Bool {
        let fm = FileManager.default
        if fm.fileExists(atPath: dir.appendingPathComponent(".git").path) { return true }
        return classifyProjectDir(dir) != nil
    }

    private static func classifyProjectDir(_ dir: URL) -> String? {
        let fm = FileManager.default
        if fm.fileExists(atPath: dir.appendingPathComponent("wrangler.toml").path)
            || fm.fileExists(atPath: dir.appendingPathComponent("wrangler.jsonc").path) { return "worker" }
        if fm.fileExists(atPath: dir.appendingPathComponent("Package.swift").path) { return "swift" }
        if fm.fileExists(atPath: dir.appendingPathComponent("Cargo.toml").path) { return "rust" }
        if fm.fileExists(atPath: dir.appendingPathComponent("package.json").path) { return "node" }
        if fm.fileExists(atPath: dir.appendingPathComponent("pyproject.toml").path) { return "python" }
        if fm.fileExists(atPath: dir.appendingPathComponent("go.mod").path) { return "go" }
        if fm.fileExists(atPath: dir.appendingPathComponent("mkdocs.yml").path)
            || fm.fileExists(atPath: dir.appendingPathComponent("docusaurus.config.js").path)
            || fm.fileExists(atPath: dir.appendingPathComponent("docusaurus.config.ts").path)
            || fm.fileExists(atPath: dir.appendingPathComponent(".vitepress").path)
            || fm.fileExists(atPath: dir.appendingPathComponent("astro.config.mjs").path) { return "docs" }
        if let items = try? fm.contentsOfDirectory(atPath: dir.path),
           items.contains(where: { $0.hasSuffix(".csproj") || $0.hasSuffix(".fsproj") }) {
            return "dotnet"
        }
        if fm.fileExists(atPath: dir.appendingPathComponent(".dcosmos").path) { return "dcosmos" }
        return nil
    }

    private static func detectDocFramework(at root: URL) -> DocFramework? {
        let fm = FileManager.default
        if fm.fileExists(atPath: root.appendingPathComponent("src/content/docs").path) { return .astroStarlight }
        if fm.fileExists(atPath: root.appendingPathComponent(".vitepress").path) { return .vitepress }
        if fm.fileExists(atPath: root.appendingPathComponent("docusaurus.config.js").path) || fm.fileExists(atPath: root.appendingPathComponent("docusaurus.config.ts").path) { return .docusaurus }
        if fm.fileExists(atPath: root.appendingPathComponent("mkdocs.yml").path) { return .mkdocs }
        if fm.fileExists(atPath: root.appendingPathComponent("docs").path) || fm.fileExists(atPath: root.appendingPathComponent("README.md").path) { return .markdown }
        return nil
    }

    /// Detects active listening TCP ports on macOS via `/usr/sbin/lsof` (on-demand only).
    public static func detectListeningPorts() -> [(pid: Int, command: String, port: UInt16)] {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/sbin/lsof")
        process.arguments = ["-iTCP", "-sTCP:LISTEN", "-n", "-P"]
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = Pipe()
        do {
            try process.run()
            process.waitUntilExit()
            guard process.terminationStatus == 0 else { return [] }
            let out = String(decoding: pipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
            var results: [(Int, String, UInt16)] = []
            for line in out.split(separator: "\n").dropFirst() {
                let cols = line.split(whereSeparator: { $0.isWhitespace })
                guard cols.count >= 9 else { continue }
                let cmd = String(cols[0])
                let pid = Int(cols[1]) ?? 0
                let nameCol = String(cols[cols.count - 2].contains(":") ? cols[cols.count - 2] : cols[cols.count - 1])
                if let colon = nameCol.lastIndex(of: ":"),
                   let port = UInt16(nameCol[nameCol.index(after: colon)...]) {
                    results.append((pid, cmd, port))
                }
            }
            return results
        } catch {
            return []
        }
    }

    // MARK: - Regex / Path Helpers

    private static func captureFirst(_ pattern: String, group: Int = 1, in line: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = line as NSString
        guard let m = regex.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)),
              group < m.numberOfRanges,
              m.range(at: group).location != NSNotFound else { return nil }
        return ns.substring(with: m.range(at: group)).trimmingCharacters(in: .whitespaces)
    }

    private static func captureAll(_ pattern: String, group: Int = 1, in text: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        let ns = text as NSString
        return regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).compactMap { m in
            guard group < m.numberOfRanges, m.range(at: group).location != NSNotFound else { return nil }
            return ns.substring(with: m.range(at: group)).trimmingCharacters(in: .whitespaces)
        }
    }

    private static func isStateEnumName(_ name: String) -> Bool {
        let low = name.lowercased()
        return low.hasSuffix("state") || low.hasSuffix("status") || low.hasSuffix("phase")
    }

    private static func appendSqlRefSymbols(in content: String, into symbols: inout [ExtractedSymbol]) {
        let pattern = #"(?i)\b(?:FROM|INTO|UPDATE)\s+[`"\[]?([A-Za-z_][A-Za-z0-9_]*)[`"\]]?"#
        let sqlKeywords: Set<String> = ["select", "where", "values", "set", "table", "if", "not", "null", "self", "import"]
        var seen = Set<String>()
        for tbl in captureAll(pattern, group: 1, in: content) {
            let low = tbl.lowercased()
            if sqlKeywords.contains(low) || low.count < 2 { continue }
            if seen.insert(tbl).inserted {
                symbols.append(ExtractedSymbol(name: tbl, kind: "sql_ref", line: 0, isPublic: false))
            }
        }
    }

    private static func inferCrateName(_ relPath: String) -> String? {
        let segs = relPath.split(separator: "/")
        if let idx = segs.firstIndex(of: "crates"), idx + 1 < segs.count {
            return String(segs[idx + 1])
        }
        return segs.first.map(String.init)
    }

    private static func inferSwiftModule(_ relPath: String) -> String? {
        let segs = relPath.split(separator: "/")
        if let idx = segs.firstIndex(of: "Sources"), idx + 1 < segs.count {
            return String(segs[idx + 1])
        }
        return segs.first.map(String.init)
    }

    private static func inferTsPackage(_ relPath: String) -> String? {
        let segs = relPath.split(separator: "/")
        if segs.count >= 2 { return segs.prefix(2).joined(separator: "/") }
        return segs.first.map(String.init)
    }
}
