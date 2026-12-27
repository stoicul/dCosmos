import Foundation

/// Pure-Swift instant omni-search across cached services, handlers, runtime bindings, tables, symbols, and Screen Memories.
public enum SystemSearchEngine {
    public static func scoreMatch(queryLower: String, candidate: String) -> Int {
        if queryLower.isEmpty { return 0 }
        let low = candidate.lowercased()
        if low == queryLower { return 100 }
        if low.hasPrefix(queryLower) { return 75 }
        let tokens = low.split { !$0.isLetter && !$0.isNumber }
        for tok in tokens {
            if tok == queryLower { return 65 }
            if tok.hasPrefix(queryLower) { return 55 }
        }
        if low.contains(queryLower) { return 30 }
        return 0
    }

    public static func searchRepo(
        at repoURL: URL,
        elementName: String? = nil,
        facts: [ExtractedFileFacts]? = nil,
        query: String,
        kindFilter: String? = nil,
        limit: Int = 25
    ) -> [SystemSearchHit] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return [] }
        let wantKind = kindFilter?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let filterKind = (wantKind == nil || wantKind == "all" || wantKind?.isEmpty == true) ? nil : wantKind
        let elName = elementName ?? repoURL.lastPathComponent
        let maxHits = min(100, max(1, limit))

        var hits: [SystemSearchHit] = []
        var seen = Set<String>()

        let internals = LogicFlowExtractor.extractElementInternals(at: repoURL, elementName: elName)
        let zoneStr = internals.zone?.rawValue ?? "local"

        if filterKind == nil || filterKind == "service" {
            let s = max(scoreMatch(queryLower: q, candidate: elName), scoreMatch(queryLower: q, candidate: internals.runtimeKind))
            if s > 0 {
                let id = slugIdentifier("svc_\(repoURL.path)_\(elName)")
                if seen.insert(id).inserted {
                    hits.append(SystemSearchHit(
                        id: id,
                        kind: "service",
                        title: elName,
                        subtitle: "\(internals.runtimeKind) · \(zoneStr.uppercased())",
                        repoPath: repoURL.path,
                        elementName: elName,
                        zone: zoneStr,
                        score: s + 10
                    ))
                }
            }
        }

        if filterKind == nil || filterKind == "handler" {
            for h in internals.handlers {
                let s = max(
                    scoreMatch(queryLower: q, candidate: h.name),
                    max(scoreMatch(queryLower: q, candidate: h.triggerKind), scoreMatch(queryLower: q, candidate: h.filePath))
                )
                if s > 0 {
                    let id = slugIdentifier("hdl_\(repoURL.path)_\(h.id)")
                    if seen.insert(id).inserted {
                        hits.append(SystemSearchHit(
                            id: id,
                            kind: "handler",
                            title: "\(h.name)()",
                            subtitle: "\(h.triggerKind) · \(h.filePath):\(h.lineStart)",
                            repoPath: repoURL.path,
                            elementName: elName,
                            zone: zoneStr,
                            handlerId: h.id,
                            filePath: h.filePath,
                            line: h.lineStart,
                            score: s + 8
                        ))
                    }
                }
            }
        }

        if filterKind == nil || filterKind == "binding" {
            for b in internals.bindings {
                let s = max(
                    scoreMatch(queryLower: q, candidate: b.name),
                    max(scoreMatch(queryLower: q, candidate: b.kind), scoreMatch(queryLower: q, candidate: b.detail))
                )
                if s > 0 {
                    let id = slugIdentifier("bnd_\(repoURL.path)_\(elName)_\(b.name)")
                    if seen.insert(id).inserted {
                        hits.append(SystemSearchHit(
                            id: id,
                            kind: "binding",
                            title: b.name,
                            subtitle: "\(b.kind.uppercased()) · \(b.detail)",
                            repoPath: repoURL.path,
                            elementName: elName,
                            zone: zoneStr,
                            filePath: b.sourcePath,
                            score: s + 6
                        ))
                    }
                }
            }
        }

        let cachedFacts = facts ?? SymbolCache.load(at: repoURL).allFacts()
        for f in cachedFacts {
            if filterKind == nil || filterKind == "table" {
                for t in f.tables {
                    let s = scoreMatch(queryLower: q, candidate: t.name)
                    if s > 0 {
                        let id = slugIdentifier("tbl_\(repoURL.path)_\(f.relPath)_\(t.name)")
                        if seen.insert(id).inserted {
                            hits.append(SystemSearchHit(
                                id: id,
                                kind: "table",
                                title: t.name,
                                subtitle: "table · \(t.columns.count) cols · \(f.relPath)",
                                repoPath: repoURL.path,
                                elementName: elName,
                                zone: "cloud",
                                filePath: f.relPath,
                                line: t.line,
                                score: s + 5
                            ))
                        }
                    }
                }
            }
            if filterKind == nil || filterKind == "symbol" {
                for sym in f.symbols {
                    let s = scoreMatch(queryLower: q, candidate: sym.name)
                    if s > 0 {
                        let id = slugIdentifier("sym_\(repoURL.path)_\(f.relPath)_\(sym.name)_\(sym.line)")
                        if seen.insert(id).inserted {
                            let hId = ["fn", "ipc", "route"].contains(sym.kind) ? "\(f.relPath)::\(sym.name)::\(sym.line)" : nil
                            hits.append(SystemSearchHit(
                                id: id,
                                kind: "symbol",
                                title: sym.name,
                                subtitle: "\(sym.kind) · \(f.relPath):\(sym.line)",
                                repoPath: repoURL.path,
                                elementName: elName,
                                zone: zoneStr,
                                handlerId: hId,
                                filePath: f.relPath,
                                line: sym.line,
                                score: s
                            ))
                        }
                    }
                }
            }
        }

        if filterKind == nil || filterKind == "note" {
            let notesDir = repoURL.appendingPathComponent(".dcosmos/notes")
            if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
                for url in items where url.pathExtension.lowercased() == "md" {
                    guard let raw = try? String(contentsOf: url, encoding: .utf8) else { continue }
                    let fname = url.lastPathComponent
                    var title = fname.replacingOccurrences(of: ".md", with: "")
                    var mode = "summary"
                    for line in raw.components(separatedBy: "\n").prefix(12) {
                        if let sep = line.firstIndex(of: ":") {
                            let k = line[..<sep].trimmingCharacters(in: .whitespaces)
                            let v = line[line.index(after: sep)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                            if k == "title" && !v.isEmpty { title = v }
                            if k == "mode" && !v.isEmpty { mode = v }
                        }
                    }
                    let ts = scoreMatch(queryLower: q, candidate: title)
                    let bs = raw.lowercased().contains(q) ? 15 : 0
                    let best = max(ts, bs)
                    if best > 0 {
                        let rel = ".dcosmos/notes/\(fname)"
                        let id = slugIdentifier("note_\(repoURL.path)_\(fname)")
                        if seen.insert(id).inserted {
                            hits.append(SystemSearchHit(
                                id: id,
                                kind: "note",
                                title: title,
                                subtitle: "memory (\(mode)) · \(rel)",
                                repoPath: repoURL.path,
                                elementName: elName,
                                zone: zoneStr,
                                filePath: rel,
                                score: best
                            ))
                        }
                    }
                }
            }
        }

        hits.sort {
            if $0.score != $1.score { return $0.score > $1.score }
            return $0.title < $1.title
        }
        return Array(hits.prefix(maxHits))
    }

    public static func searchProjects(
        projectPaths: [String],
        query: String,
        kindFilter: String? = nil,
        limit: Int = 24
    ) -> [SystemSearchHit] {
        var combined: [SystemSearchHit] = []
        for path in projectPaths.prefix(24) {
            let url = URL(fileURLWithPath: path)
            combined.append(contentsOf: searchRepo(at: url, query: query, kindFilter: kindFilter, limit: limit))
        }
        combined.sort {
            if $0.score != $1.score { return $0.score > $1.score }
            return $0.title < $1.title
        }
        return Array(combined.prefix(min(100, max(1, limit))))
    }
}
