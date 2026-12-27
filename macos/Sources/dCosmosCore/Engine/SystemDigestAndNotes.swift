import CryptoKit
import Foundation

/// Handles `.dcosmos/system-digest.md`, `.dcosmos/notes/*.md` Screen Memories,
/// commit-anchored incremental drift detection, and local AI CLI orchestration (`codex`, `claude`, `gemini`, `agy`).
public enum SystemDigestAndNotes {
    // MARK: - System Digest (`.dcosmos/system-digest.md`)

    public static func renderSystemDigest(
        at repoURL: URL,
        projectCommits: [String: String],
        elements: [ElementInternals],
        facts: [ExtractedFileFacts],
        generatedAtIso: String
    ) -> String {
        var lines: [String] = []
        lines.append("---")
        lines.append("schemaVersion: 1")
        lines.append("generatedAt: \"\(generatedAtIso)\"")
        lines.append("projectCommits:")
        if projectCommits.isEmpty {
            lines.append("  {}")
        } else {
            for key in projectCommits.keys.sorted() {
                let oid = projectCommits[key] ?? ""
                let short = oid.count > 12 ? String(oid.prefix(12)) : oid
                lines.append("  \"\(key.replacingOccurrences(of: "\"", with: "\\\""))\": \"\(short)\"")
            }
        }
        lines.append("---")
        lines.append("")
        lines.append("# dCosmos System Digest")
        lines.append("")
        lines.append("> Read this file or call `dcosmos-mcp` `query_system_context` / `search_system` before scanning raw source directories.")
        lines.append("")
        lines.append("## Zones & Services")
        lines.append("")
        lines.append("| Element | Zone | Runtime | Handlers | Bindings |")
        lines.append("| :--- | :--- | :--- | :--- | :--- |")
        for el in elements {
            let zone = el.zone?.rawValue ?? "local"
            let hList = el.handlers.isEmpty ? "—" : el.handlers.prefix(5).map { "`\($0.name)()`" }.joined(separator: ", ")
            let bList = el.bindings.isEmpty ? "—" : el.bindings.prefix(6).map { "`\($0.name)` (\($0.kind))" }.joined(separator: ", ")
            lines.append("| `\(el.elementName)` | `\(zone)` | \(el.runtimeKind) | \(hList) | \(bList) |")
        }

        let entryLines = elements.flatMap { el in
            el.handlers.prefix(10).map { h in
                "- **`\(el.elementName)` · `\(h.name)()`** (`\(h.triggerKind)`) — `\(h.filePath):\(h.lineStart)` — \(h.summary)"
            }
        }
        if !entryLines.isEmpty {
            lines.append("")
            lines.append("## Key Entrypoints")
            lines.append("")
            lines.append(contentsOf: entryLines.prefix(24))
        }

        let tableLines = facts.flatMap { f in
            f.tables.map { t in "- **`\(t.name)`** (\(t.columns.count) cols) — `\(f.relPath)`" }
        }
        if !tableLines.isEmpty {
            lines.append("")
            lines.append("## Data Tables")
            lines.append("")
            lines.append(contentsOf: tableLines.prefix(20))
        }

        let notesDir = repoURL.appendingPathComponent(".dcosmos/notes")
        if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
            var noteLines: [String] = []
            for url in items where url.pathExtension.lowercased() == "md" {
                guard let raw = try? String(contentsOf: url, encoding: .utf8) else { continue }
                let fname = url.lastPathComponent
                var title = fname.replacingOccurrences(of: ".md", with: "")
                var mode = "summary"
                var commit = ""
                for line in raw.components(separatedBy: "\n").prefix(12) {
                    if let sep = line.firstIndex(of: ":") {
                        let k = line[..<sep].trimmingCharacters(in: .whitespaces)
                        let v = line[line.index(after: sep)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                        if k == "title" && !v.isEmpty { title = v }
                        if k == "mode" && !v.isEmpty { mode = v }
                        if k == "anchoredCommit" && !v.isEmpty { commit = String(v.prefix(7)) }
                    }
                }
                let badge = commit.isEmpty ? "" : " @ `\(commit)`"
                noteLines.append("- `.dcosmos/notes/\(fname)` — **\(title)** (`\(mode)`\(badge))")
            }
            if !noteLines.isEmpty {
                lines.append("")
                lines.append("## Saved Screen Memories")
                lines.append("")
                lines.append(contentsOf: noteLines.sorted().prefix(24))
            }
        }
        lines.append("")
        return lines.joined(separator: "\n")
    }

    @discardableResult
    public static func writeSystemDigest(
        at repoURL: URL,
        projectCommits: [String: String],
        elements: [ElementInternals],
        facts: [ExtractedFileFacts]
    ) throws -> String {
        let dir = repoURL.appendingPathComponent(".dcosmos", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let iso = ISO8601DateFormatter().string(from: Date())
        let md = renderSystemDigest(at: repoURL, projectCommits: projectCommits, elements: elements, facts: facts, generatedAtIso: iso)
        try md.write(to: dir.appendingPathComponent("system-digest.md"), atomically: true, encoding: .utf8)
        return ".dcosmos/system-digest.md"
    }

    // MARK: - Screen Memories (`.dcosmos/notes/*.md`)

    public static func computeSourceFilesHash(at repoURL: URL, sourceFiles: [String]) -> String? {
        guard !sourceFiles.isEmpty else { return nil }
        var hasher = SHA256()
        var foundAny = false
        for rel in sourceFiles.sorted() {
            let url = repoURL.appendingPathComponent(rel)
            if let data = try? Data(contentsOf: url) {
                hasher.update(data: Data(rel.utf8))
                hasher.update(data: data)
                foundAny = true
            }
        }
        guard foundAny else { return nil }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    public static func loadScreenMemory(
        repoURL: URL,
        screenKey: String,
        sourceFiles: [String],
        docsRepoURL: URL? = nil
    ) -> ScreenMemoryNote? {
        let storageRoot = docsRepoURL ?? repoURL
        let slug = slugIdentifier(screenKey)
        let relPath = ".dcosmos/notes/\(slug).md"
        let url = storageRoot.appendingPathComponent(relPath)
        guard let raw = try? String(contentsOf: url, encoding: .utf8) else { return nil }

        var title = screenKey
        var mode = "summary"
        var sourceHash: String?
        var anchoredCommit: String?
        var updatedAt = ""
        var parsedFiles: [String] = []
        var body = raw

        let norm = raw.replacingOccurrences(of: "\r\n", with: "\n")
        if norm.hasPrefix("---\n"), let endRange = norm.range(of: "\n---\n", range: norm.index(norm.startIndex, offsetBy: 4)..<norm.endIndex) {
            let header = String(norm[norm.index(norm.startIndex, offsetBy: 4)..<endRange.lowerBound])
            body = String(norm[endRange.upperBound...]).trimmingCharacters(in: .newlines)
            for line in header.components(separatedBy: "\n") {
                if let sep = line.firstIndex(of: ":") {
                    let k = line[..<sep].trimmingCharacters(in: .whitespaces)
                    let v = line[line.index(after: sep)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                    switch k {
                    case "title": if !v.isEmpty { title = v }
                    case "mode": if !v.isEmpty { mode = v }
                    case "sourceHash": if !v.isEmpty { sourceHash = v }
                    case "anchoredCommit": if !v.isEmpty { anchoredCommit = v }
                    case "updatedAt": updatedAt = v
                    case "sourceFiles":
                        parsedFiles = v.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).split(separator: ",").map {
                            $0.trimmingCharacters(in: CharacterSet(charactersIn: " \"'"))
                        }.filter { !$0.isEmpty }
                    default: break
                    }
                }
            }
        }

        let effectiveFiles = parsedFiles.isEmpty ? sourceFiles : parsedFiles
        let currentHash = computeSourceFilesHash(at: repoURL, sourceFiles: effectiveFiles)
        let isStale = (sourceHash != nil && currentHash != nil && sourceHash != currentHash)

        return ScreenMemoryNote(
            screenKey: screenKey,
            title: title,
            mode: mode,
            relPath: relPath,
            sourceFiles: effectiveFiles,
            sourceHash: sourceHash,
            currentHash: currentHash,
            anchoredCommit: anchoredCommit,
            isStale: isStale,
            updatedAt: updatedAt,
            body: body
        )
    }

    @discardableResult
    public static func saveScreenMemory(
        repoURL: URL,
        screenKey: String,
        title: String,
        mode: String,
        sourceFiles: [String],
        body: String,
        docsRepoURL: URL? = nil
    ) throws -> ScreenMemoryNote {
        let storageRoot = docsRepoURL ?? repoURL
        let notesDir = storageRoot.appendingPathComponent(".dcosmos/notes", isDirectory: true)
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)

        let slug = slugIdentifier(screenKey)
        let relPath = ".dcosmos/notes/\(slug).md"
        let currentHash = computeSourceFilesHash(at: repoURL, sourceFiles: sourceFiles)
        let headOid = GitWorktreeReader.resolveHeadOidFast(at: repoURL).map { String($0.prefix(12)) }
        let updatedAt = ISO8601DateFormatter().string(from: Date())

        let note = ScreenMemoryNote(
            screenKey: screenKey,
            title: title,
            mode: mode,
            relPath: relPath,
            sourceFiles: sourceFiles,
            sourceHash: currentHash,
            currentHash: currentHash,
            anchoredCommit: headOid,
            isStale: false,
            updatedAt: updatedAt,
            body: body
        )

        let filesList = sourceFiles.map { "\"\($0)\"" }.joined(separator: ", ")
        var md = "---\n"
        md += "screenKey: \"\(screenKey)\"\n"
        md += "title: \"\(title.replacingOccurrences(of: "\"", with: "\\\""))\"\n"
        md += "mode: \"\(mode)\"\n"
        if let currentHash { md += "sourceHash: \"\(currentHash)\"\n" }
        if let headOid { md += "anchoredCommit: \"\(headOid)\"\n" }
        md += "sourceFiles: [\(filesList)]\n"
        md += "updatedAt: \"\(updatedAt)\"\n"
        md += "---\n\n"
        md += body
        if !body.hasSuffix("\n") { md += "\n" }

        try md.write(to: storageRoot.appendingPathComponent(relPath), atomically: true, encoding: .utf8)
        return note
    }

    // MARK: - Local AI CLI Detection & Prompt Execution

    public static func detectLocalAiClis() -> [LocalAiCli] {
        let specs: [(id: String, label: String, bin: String)] = [
            ("codex", "Codex CLI (ChatGPT sub)", "codex"),
            ("claude", "Claude Code (Claude sub)", "claude"),
            ("gemini", "Gemini CLI (Google sub)", "gemini"),
            ("agy", "Antigravity CLI (agy)", "agy"),
        ]
        return specs.map { spec in
            LocalAiCli(id: spec.id, label: spec.label, executable: spec.bin, available: locateCliExecutable(spec.bin) != nil)
        }
    }

    public static func locateCliExecutable(_ bin: String) -> String? {
        let searchPaths = (ProcessInfo.processInfo.environment["PATH"] ?? "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin")
            .split(separator: ":")
            .map(String.init)
            + [
                "\(NSHomeDirectory())/.local/bin",
                "\(NSHomeDirectory())/.npm-global/bin",
                "/opt/homebrew/bin",
                "/usr/local/bin",
            ]
        let fm = FileManager.default
        for dir in searchPaths {
            let candidate = URL(fileURLWithPath: dir).appendingPathComponent(bin).path
            if fm.isExecutableFile(atPath: candidate) {
                return candidate
            }
        }
        return nil
    }

    public static func explainScreenWithCli(
        repoURL: URL,
        screenKey: String,
        elementName: String,
        scopePath: String?,
        mode: ExplainMode,
        sourceFiles: [String],
        cliId: String,
        docsRepoURL: URL? = nil
    ) throws -> ScreenMemoryNote {
        let internals = LogicFlowExtractor.extractElementInternals(at: repoURL, elementName: elementName, scopePath: scopePath)
        let contextSummary = """
        Element: \(elementName) (\(internals.runtimeKind), zone: \(internals.zone?.rawValue ?? "local"))
        Bindings: \(internals.bindings.map { "\($0.name) (\($0.kind))" }.joined(separator: ", "))
        Handlers: \(internals.handlers.map { "\($0.name) [\($0.filePath):\($0.lineStart)] - \($0.summary)" }.joined(separator: "; "))
        Source files: \(sourceFiles.joined(separator: ", "))
        """
        let prompt = """
        You are documenting '\(elementName)' in dCosmos (mode: \(mode.rawValue)).
        Write concise, practical Markdown explaining:
        1. Role & execution zone
        2. Triggers, entrypoints & bindings
        3. Key decisions, data transforms & error paths.
        Context:
        \(contextSummary)
        """
        let aiOutput = try runCliPrompt(cliId: cliId, prompt: prompt, cwd: repoURL)
        return try saveScreenMemory(
            repoURL: repoURL,
            screenKey: screenKey,
            title: "\(elementName) — \(mode.label)",
            mode: mode.rawValue,
            sourceFiles: sourceFiles,
            body: aiOutput,
            docsRepoURL: docsRepoURL
        )
    }

    public static func generateElementLogicWithCli(
        repoURL: URL,
        elementName: String,
        scopePath: String?,
        cliId: String,
        docsRepoURL: URL? = nil
    ) throws -> String {
        let internals = LogicFlowExtractor.extractElementInternals(at: repoURL, elementName: elementName, scopePath: scopePath)
        let prompt = """
        Generate concise Markdown logic documentation for '\(elementName)' (\(internals.runtimeKind)).
        Include a ```mermaid flowchart block showing triggers, handlers, decisions, and bindings:
        Handlers: \(internals.handlers.map { "\($0.name) (\($0.filePath):\($0.lineStart))" }.joined(separator: ", "))
        Bindings: \(internals.bindings.map { "\($0.name) [\($0.kind)]" }.joined(separator: ", "))
        """
        let output = try runCliPrompt(cliId: cliId, prompt: prompt, cwd: repoURL)
        let storageRoot = docsRepoURL ?? repoURL
        let dir = storageRoot.appendingPathComponent("docs/flows", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let rel = "docs/flows/\(slugIdentifier(elementName)).md"
        try output.write(to: storageRoot.appendingPathComponent(rel), atomically: true, encoding: .utf8)
        return rel
    }

    public static func generateSystemMapWithCli(
        repoURL: URL,
        cliId: String,
        workspacePaths: [String]
    ) throws -> String {
        let projectSummary = workspacePaths.map { path -> String in
            let url = URL(fileURLWithPath: path)
            let internals = LogicFlowExtractor.extractElementInternals(at: url, elementName: url.lastPathComponent)
            return "- \(url.lastPathComponent): \(internals.runtimeKind) [zone=\(internals.zone?.rawValue ?? "cloud")] bindings=[\(internals.bindings.map { $0.name }.joined(separator: ", "))]"
        }.joined(separator: "\n")

        let prompt = """
        Generate a concise dCosmos system architecture Markdown file with YAML frontmatter and a ```mermaid flowchart LR block using subgraph zones and %% @dcosmos-zone directives for:
        \(projectSummary)
        """
        let output = try runCliPrompt(cliId: cliId, prompt: prompt, cwd: repoURL)
        let dir = repoURL.appendingPathComponent("docs", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let target = dir.appendingPathComponent("architecture.md")
        try output.write(to: target, atomically: true, encoding: .utf8)
        return "docs/architecture.md"
    }

    public static func createSystemMapTemplate(at repoURL: URL, projectPaths: [String]) throws -> String {
        let docsDir = repoURL.appendingPathComponent("docs", isDirectory: true)
        try FileManager.default.createDirectory(at: docsDir, withIntermediateDirectories: true)
        let target = docsDir.appendingPathComponent("architecture.md")
        var commitsYaml = ""
        var nodesLines: [String] = []
        for p in projectPaths.prefix(12) {
            let u = URL(fileURLWithPath: p)
            let name = u.lastPathComponent
            let id = slugIdentifier(name)
            if let oid = GitWorktreeReader.resolveHeadOidFast(at: u) {
                commitsYaml += "  \"\(name)\": \"\(String(oid.prefix(12)))\"\n"
            }
            nodesLines.append("        \(id)[\"\(name)\"]")
        }
        if commitsYaml.isEmpty { commitsYaml = "  {}\n" }
        let content = """
        ---
        title: System Architecture
        type: system-map
        anchoredAt: "\(ISO8601DateFormatter().string(from: Date()))"
        projectCommits:
        \(commitsYaml)---

        # System Architecture

        ```mermaid
        flowchart LR
            %% @dcosmos-sync id="system-map" lens="c4-context"
            %% @dcosmos-zone id="zone_local" kind="local" label="Local Workspace"
            subgraph zone_local ["Local Workspace"]
        \(nodesLines.joined(separator: "\n"))
            end
        ```
        """
        try content.write(to: target, atomically: true, encoding: .utf8)
        return "docs/architecture.md"
    }

    private static func runCliPrompt(cliId: String, prompt: String, cwd: URL) throws -> String {
        guard let exe = locateCliExecutable(cliId) else {
            throw NSError(domain: "dCosmos", code: 404, userInfo: [NSLocalizedDescriptionKey: "CLI '\(cliId)' was not found in PATH."])
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: exe)
        process.currentDirectoryURL = cwd
        switch cliId {
        case "codex": process.arguments = ["exec", prompt]
        case "claude": process.arguments = ["-p", prompt]
        case "gemini": process.arguments = ["-p", prompt]
        default: process.arguments = [prompt]
        }
        let outPipe = Pipe()
        let errPipe = Pipe()
        process.standardOutput = outPipe
        process.standardError = errPipe
        try process.run()
        process.waitUntilExit()
        let outText = String(decoding: outPipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        if process.terminationStatus != 0 || outText.isEmpty {
            let errText = String(decoding: errPipe.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            throw NSError(domain: "dCosmos", code: Int(process.terminationStatus), userInfo: [NSLocalizedDescriptionKey: errText.isEmpty ? "CLI \(cliId) failed" : errText])
        }
        return outText
    }

    // MARK: - Commit-Anchored Drift & Incremental Sync

    public static func getWorkspaceCommitDrift(
        projectPaths: [String],
        archRepoURL: URL?
    ) -> ImpactedArtifactReport {
        var anchoredMap: [String: String] = [:]
        if let archRepoURL,
           let archMd = try? String(contentsOf: archRepoURL.appendingPathComponent("docs/architecture.md"), encoding: .utf8) {
            anchoredMap = parseProjectCommits(from: archMd)
        }

        var statuses: [ProjectCommitStatus] = []
        var totalAhead = 0
        var totalDirty = 0
        var totalImpacted = 0

        for path in projectPaths {
            let url = URL(fileURLWithPath: path)
            let name = url.lastPathComponent
            let headOid = GitWorktreeReader.resolveHeadOidFast(at: url)
            let dirty = GitWorktreeReader.dirtyFiles(at: url)
            let anchored = anchoredMap[name] ?? anchoredMap.first(where: { $0.key.hasSuffix("/\(name)") })?.value

            let commitsAhead: Int
            let committedChanged: [String]
            if let base = anchored {
                if let h = headOid, (h.hasPrefix(base) || base.hasPrefix(h)) {
                    commitsAhead = 0
                    committedChanged = []
                } else {
                    commitsAhead = GitWorktreeReader.commitsAheadCount(at: url, sinceCommit: base)
                    committedChanged = GitWorktreeReader.listCommittedChangedFilesBetween(at: url, baseRef: base, targetRef: "HEAD")
                }
            } else {
                commitsAhead = 0
                committedChanged = []
            }

            let topologyImpacted = commitsAhead > 0 && committedChanged.contains { isTopologyManifest($0) }
            var staleNotes: [String] = []
            if commitsAhead > 0 {
                let notesDir = url.appendingPathComponent(".dcosmos/notes")
                if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
                    for noteURL in items where noteURL.pathExtension.lowercased() == "md" {
                        if let raw = try? String(contentsOf: noteURL, encoding: .utf8),
                           committedChanged.contains(where: { raw.contains($0) }) {
                            staleNotes.append(".dcosmos/notes/\(noteURL.lastPathComponent)")
                        }
                    }
                }
            }

            totalAhead += commitsAhead
            totalDirty += dirty.count
            totalImpacted += staleNotes.count + (topologyImpacted ? 1 : 0)
            statuses.append(ProjectCommitStatus(
                repoPath: path,
                name: name,
                headOid: headOid,
                anchoredCommit: anchored,
                commitsAhead: commitsAhead,
                dirtyCount: dirty.count,
                dirtyFiles: dirty,
                changedFiles: committedChanged,
                committedChangedFiles: committedChanged,
                topologyImpacted: topologyImpacted,
                staleNotes: staleNotes
            ))
        }

        let msg: String
        if totalImpacted > 0 {
            msg = "\(totalImpacted) committed doc(s) impacted across \(totalAhead) commit(s) ahead"
        } else if totalAhead > 0 {
            msg = "\(totalAhead) commit(s) ahead — no topology manifests impacted"
        } else if totalDirty > 0 {
            msg = "\(totalDirty) uncommitted file(s) — Live WIP Preview active (docs sync on commit)"
        } else {
            msg = "All anchored architecture docs are up to date"
        }
        return ImpactedArtifactReport(
            projects: statuses,
            totalCommitsAhead: totalAhead,
            totalDirtyFiles: totalDirty,
            totalImpactedArtifacts: totalImpacted,
            message: msg
        )
    }

    public static func previewWorkingTreeImpact(projectPaths: [String]) -> WorkingTreeImpactReport {
        var allDirty: [String] = []
        var nodeDeltas: [WorkingTreeNodeDelta] = []
        var logicDeltas: [WorkingTreeNodeDelta] = []
        var staleNotes: [String] = []
        var draftDocs: [DraftDocPreview] = []
        var violations = 0

        for path in projectPaths.prefix(16) {
            let root = URL(fileURLWithPath: path)
            let name = root.lastPathComponent
            let dirty = GitWorktreeReader.dirtyFiles(at: root)
            if dirty.isEmpty { continue }

            for rel in dirty {
                allDirty.append("\(name)/\(rel)")
                let oldText = GitWorktreeReader.readFileAtRef(at: root, ref: "HEAD", relPath: rel) ?? ""
                let newText = (try? String(contentsOf: root.appendingPathComponent(rel), encoding: .utf8)) ?? ""
                if isTopologyManifest(rel) {
                    nodeDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_manifest_\(name)_\(rel)"),
                        kind: "binding",
                        label: rel,
                        state: oldText.isEmpty ? "added" : "modified",
                        detail: "Manifest / runtime bindings modified (previewing live)",
                        repoPath: path,
                        elementName: name,
                        filePath: rel,
                        line: 1
                    ))
                    continue
                }
                guard PolyglotExtractor.isSupportedSourceFile(rel) else { continue }
                let oldFacts = PolyglotExtractor.extractFileContent(relPath: rel, content: oldText)
                let newFacts = PolyglotExtractor.extractFileContent(relPath: rel, content: newText)
                let oldSyms = Set(oldFacts?.symbols.map { $0.name } ?? [])
                let newSyms = Dictionary(uniqueKeysWithValues: (newFacts?.symbols ?? []).map { ($0.name, $0) })

                for (symName, sym) in newSyms where !oldSyms.contains(symName) {
                    nodeDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_add_\(rel)_\(symName)"),
                        kind: sym.kind == "ipc" || sym.kind == "route" ? "handler" : "module",
                        label: symName,
                        state: "added",
                        detail: "+new \(sym.kind) at \(rel):\(sym.line)",
                        repoPath: path,
                        elementName: name,
                        filePath: rel,
                        line: sym.line,
                        handlerId: ["fn", "ipc", "route"].contains(sym.kind) ? "\(rel)::\(symName)::\(sym.line)" : nil
                    ))
                }
                for symName in oldSyms where newSyms[symName] == nil {
                    nodeDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_rem_\(rel)_\(symName)"),
                        kind: "module",
                        label: symName,
                        state: "removed",
                        detail: "-removed from \(rel)",
                        repoPath: path,
                        elementName: name,
                        filePath: rel
                    ))
                }

                let dIf = (newText.components(separatedBy: "if ").count - oldText.components(separatedBy: "if ").count)
                let dCatch = (newText.components(separatedBy: "catch").count - oldText.components(separatedBy: "catch").count)
                if dIf != 0 || dCatch != 0 {
                    var parts: [String] = []
                    if dIf != 0 { parts.append(String(format: "%+d branch(es)", dIf)) }
                    if dCatch != 0 { parts.append(String(format: "%+d error path(s)", dCatch)) }
                    logicDeltas.append(WorkingTreeNodeDelta(
                        id: slugIdentifier("wip_flow_\(rel)"),
                        kind: "logic",
                        label: rel.split(separator: "/").last.map(String.init) ?? rel,
                        state: "modified",
                        detail: parts.joined(separator: " · "),
                        repoPath: path,
                        elementName: name,
                        filePath: rel
                    ))
                }
            }

            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: root)
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: root.path, facts: scan.facts, lens: .c4Component)
            violations += DocsEngine.evaluateRules(graph: &g, rules: DocsEngine.loadRules(at: root))

            for doc in DocsEngine.scanDocs(at: root, facts: scan.facts) where doc.managedBlockCount > 0 {
                for patch in DocsEngine.previewDocSync(at: root, docRelPath: doc.relPath, facts: scan.facts) where patch.changed {
                    draftDocs.append(DraftDocPreview(
                        repoPath: path,
                        relPath: patch.relPath,
                        blockId: patch.blockId,
                        changed: true,
                        summary: "Block `\(patch.blockId)` would update on commit"
                    ))
                }
            }

            let notesDir = root.appendingPathComponent(".dcosmos/notes")
            if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
                for noteURL in items where noteURL.pathExtension.lowercased() == "md" {
                    if let raw = try? String(contentsOf: noteURL, encoding: .utf8),
                       dirty.contains(where: { raw.contains($0) }) {
                        staleNotes.append("\(name)/.dcosmos/notes/\(noteURL.lastPathComponent)")
                    }
                }
            }
        }

        let hasWip = !allDirty.isEmpty
        return WorkingTreeImpactReport(
            totalDirtyFiles: allDirty.count,
            dirtyFiles: allDirty,
            nodeDeltas: nodeDeltas,
            logicDeltas: logicDeltas,
            staleNotesIfCommitted: staleNotes,
            draftDocPreviews: draftDocs,
            ruleViolationCount: violations,
            hasUncommittedChanges: hasWip,
            message: hasWip
                ? "Previewing \(allDirty.count) uncommitted file(s) · \(nodeDeltas.count) contract delta(s) · \(logicDeltas.count) logic shift(s)"
                : "Working tree is clean — canvas matches committed HEAD"
        )
    }

    public static func syncImpactedArtifacts(
        projectPaths: [String],
        archRepoURL: URL?
    ) -> ImpactedArtifactReport {
        var commitsMap: [String: String] = [:]
        var allElements: [ElementInternals] = []
        var allFacts: [ExtractedFileFacts] = []
        var syncedFiles: [String] = []

        for path in projectPaths {
            let url = URL(fileURLWithPath: path)
            let name = url.lastPathComponent
            if let oid = GitWorktreeReader.resolveHeadOidFast(at: url) {
                commitsMap[name] = String(oid.prefix(12))
            }
            allElements.append(LogicFlowExtractor.extractElementInternals(at: url, elementName: name))
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            allFacts.append(contentsOf: scan.facts)

            // Sync any drifted managed docs inside each project
            let docs = DocsEngine.scanDocs(at: url, facts: scan.facts)
            for doc in docs where doc.driftedBlockCount > 0 {
                let count = DocsEngine.applyDocSync(at: url, docRelPath: doc.relPath, facts: scan.facts)
                if count > 0 { syncedFiles.append("\(name)/\(doc.relPath)") }
            }
        }

        var digestPath: String?
        if let targetRoot = archRepoURL ?? projectPaths.first.map({ URL(fileURLWithPath: $0) }) {
            if let rel = try? writeSystemDigest(at: targetRoot, projectCommits: commitsMap, elements: allElements, facts: allFacts) {
                digestPath = rel
                syncedFiles.append(rel)
            }
            let archURL = targetRoot.appendingPathComponent("docs/architecture.md")
            if let existing = try? String(contentsOf: archURL, encoding: .utf8) {
                let stamped = stampProjectCommits(in: existing, commits: commitsMap)
                try? stamped.write(to: archURL, atomically: true, encoding: .utf8)
                syncedFiles.append("docs/architecture.md")
            }
        }

        var report = getWorkspaceCommitDrift(projectPaths: projectPaths, archRepoURL: archRepoURL)
        report.digestPath = digestPath
        report.syncedFiles = syncedFiles
        report.message = "Synced \(syncedFiles.count) artifact(s) & updated system digest"
        return report
    }

    private static func parseProjectCommits(from archMd: String) -> [String: String] {
        var map: [String: String] = [:]
        var inCommits = false
        for line in archMd.components(separatedBy: "\n").prefix(40) {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("projectCommits:") { inCommits = true; continue }
            if inCommits {
                if t == "---" || (!line.hasPrefix(" ") && !line.hasPrefix("\t") && !t.isEmpty) {
                    break
                }
                if let sep = t.firstIndex(of: ":") {
                    let k = t[..<sep].trimmingCharacters(in: CharacterSet(charactersIn: " \"'"))
                    let v = t[t.index(after: sep)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                    if !k.isEmpty && !v.isEmpty && v != "{}" {
                        map[k] = v
                    }
                }
            }
        }
        return map
    }

    private static func stampProjectCommits(in archMd: String, commits: [String: String]) -> String {
        let iso = ISO8601DateFormatter().string(from: Date())
        var block = "anchoredAt: \"\(iso)\"\nprojectCommits:\n"
        for k in commits.keys.sorted() {
            block += "  \"\(k)\": \"\(commits[k] ?? "")\"\n"
        }
        let norm = archMd.replacingOccurrences(of: "\r\n", with: "\n")
        if norm.hasPrefix("---\n"), let endRange = norm.range(of: "\n---\n", range: norm.index(norm.startIndex, offsetBy: 4)..<norm.endIndex) {
            let header = String(norm[norm.index(norm.startIndex, offsetBy: 4)..<endRange.lowerBound])
            var kept: [String] = []
            var skipCommits = false
            for line in header.components(separatedBy: "\n") {
                let t = line.trimmingCharacters(in: .whitespaces)
                if t.hasPrefix("anchoredAt:") { continue }
                if t.hasPrefix("projectCommits:") { skipCommits = true; continue }
                if skipCommits {
                    if line.hasPrefix(" ") || line.hasPrefix("\t") { continue }
                    skipCommits = false
                }
                kept.append(line)
            }
            let newHeader = kept.joined(separator: "\n") + (kept.isEmpty ? "" : "\n") + block
            return "---\n" + newHeader + "---\n" + String(norm[endRange.upperBound...])
        }
        return "---\n\(block)---\n\n\(archMd)"
    }

    private static func isTopologyManifest(_ relPath: String) -> Bool {
        let low = relPath.lowercased()
        return low.hasSuffix("wrangler.toml") || low.hasSuffix("wrangler.json") || low.hasSuffix("wrangler.jsonc")
            || low.hasSuffix("cargo.toml") || low.hasSuffix("package.json") || low.hasSuffix("package.swift")
            || low.hasSuffix("dockerfile") || low.hasSuffix("schema.prisma") || low.hasSuffix(".sql")
    }
}
