import Foundation

public struct ForbidDependencyRule: Equatable {
    public let id: String
    public let fromGlob: String
    public let toGlob: String
    public let reason: String
}

/// Comprehensive docs, drift, boundary rules, diagnostics, and CI/Hook generation engine.
public enum DocsEngine {
    public static func scanDocs(at repoURL: URL, facts: [ExtractedFileFacts]) -> [DocTargetSummary] {
        let fm = FileManager.default
        var docs: [DocTargetSummary] = []
        let prefix = repoURL.path.hasSuffix("/") ? repoURL.path : repoURL.path + "/"

        guard let enumerator = fm.enumerator(at: repoURL, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) else {
            return []
        }
        for case let url as URL in enumerator {
            let isDir = (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            if isDir {
                if PolyglotExtractor.ignoredDirs.contains(url.lastPathComponent) { enumerator.skipDescendants() }
                continue
            }
            let ext = url.pathExtension.lowercased()
            guard ["md", "mdx", "markdown", "rst", "adoc", "asciidoc", "qmd"].contains(ext) else { continue }
            let rel = normalizeRelPath(url.path.replacingOccurrences(of: prefix, with: ""))
            guard let raw = try? String(contentsOf: url, encoding: .utf8) else { continue }
            let blocks = DocSurgicalSplicer.findMermaidBlocks(in: raw)
            let fw = detectFramework(relPath: rel, ext: ext, repoURL: repoURL)
            var managedInfos: [ManagedBlockInfo] = []
            var driftedCount = 0

            for b in blocks {
                guard let sync = b.sync else { continue }
                var expectedGraph = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: facts, lens: sync.lens, scope: sync.scope)
                BlueprintLayoutEngine.layout(graph: &expectedGraph)
                let expectedMermaid = MermaidCodec.emitMermaid(graph: expectedGraph, syncId: sync.id)
                let normOld = b.innerContent.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
                let normNew = expectedMermaid.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
                let synced = (normOld == normNew)
                if !synced { driftedCount += 1 }
                managedInfos.append(ManagedBlockInfo(
                    id: sync.id,
                    lens: sync.lens,
                    scope: sync.scope,
                    startByte: b.innerStartByte,
                    endByte: b.innerEndByte,
                    startLine: b.startLine,
                    endLine: b.endLine,
                    synced: synced
                ))
            }

            let broken = scanBrokenRefs(repoURL: repoURL, docRelPath: rel, content: raw, facts: facts)
            docs.append(DocTargetSummary(
                relPath: rel,
                framework: fw,
                title: extractDocTitle(raw, fallback: url.lastPathComponent),
                managedBlockCount: managedInfos.count,
                driftedBlockCount: driftedCount,
                managedBlocks: managedInfos,
                brokenRefs: broken
            ))
        }
        return docs.sorted { $0.relPath < $1.relPath }
    }

    public static func previewDocSync(at repoURL: URL, docRelPath: String, facts: [ExtractedFileFacts]) -> [ManagedBlockPatch] {
        let docURL = repoURL.appendingPathComponent(docRelPath)
        guard let raw = try? String(contentsOf: docURL, encoding: .utf8) else { return [] }
        let blocks = DocSurgicalSplicer.findMermaidBlocks(in: raw)
        var patches: [ManagedBlockPatch] = []
        for b in blocks {
            guard let sync = b.sync else { continue }
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: facts, lens: sync.lens, scope: sync.scope)
            BlueprintLayoutEngine.layout(graph: &g)
            let next = MermaidCodec.emitMermaid(graph: g, syncId: sync.id)
            let oldNorm = b.innerContent.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            let newNorm = next.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            patches.append(ManagedBlockPatch(
                relPath: docRelPath,
                blockId: sync.id,
                lens: sync.lens,
                oldContent: b.innerContent,
                newContent: next,
                startByte: b.innerStartByte,
                endByte: b.innerEndByte,
                changed: oldNorm != newNorm
            ))
        }
        return patches
    }

    @discardableResult
    public static func applyDocSync(at repoURL: URL, docRelPath: String, facts: [ExtractedFileFacts]) -> Int {
        let docURL = repoURL.appendingPathComponent(docRelPath)
        guard var current = try? String(contentsOf: docURL, encoding: .utf8) else { return 0 }
        let blocks = DocSurgicalSplicer.findMermaidBlocks(in: current)
        var count = 0
        // Splice from bottom to top so byte offsets remain valid.
        for b in blocks.reversed() {
            guard let sync = b.sync else { continue }
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: facts, lens: sync.lens, scope: sync.scope)
            BlueprintLayoutEngine.layout(graph: &g)
            let next = MermaidCodec.emitMermaid(graph: g, syncId: sync.id)
            let oldNorm = b.innerContent.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            let newNorm = next.replacingOccurrences(of: "\r\n", with: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if oldNorm != newNorm {
                current = DocSurgicalSplicer.spliceBlock(original: current, block: b, newMermaidLF: next)
                count += 1
            }
        }
        if count > 0 {
            try? current.write(to: docURL, atomically: true, encoding: .utf8)
        }
        return count
    }

    public static func scanBrokenRefs(
        repoURL: URL,
        docRelPath: String,
        content: String,
        facts: [ExtractedFileFacts]
    ) -> [BrokenDocRef] {
        var broken: [BrokenDocRef] = []
        let knownFiles = Set(facts.map { $0.relPath })
        let docDir = URL(fileURLWithPath: docRelPath).deletingLastPathComponent().path
        var inFence = false
        let fm = FileManager.default

        for (idx, line) in content.components(separatedBy: "\n").enumerated() {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") {
                inFence.toggle()
                continue
            }
            if inFence { continue }
            let lineNo = idx + 1

            // Markdown relative links
            if let regex = try? NSRegularExpression(pattern: #"\]\(([^)]+)\)"#) {
                let ns = line as NSString
                for m in regex.matches(in: line, range: NSRange(location: 0, length: ns.length)) {
                    let target = ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespaces)
                    if target.isEmpty || target.hasPrefix("http://") || target.hasPrefix("https://") || target.hasPrefix("#") || target.hasPrefix("mailto:") {
                        continue
                    }
                    let pathOnly = target.split(separator: "#").first.map(String.init) ?? target
                    if pathOnly.isEmpty { continue }
                    let resolvedRel = (docDir == "." || docDir.isEmpty) ? pathOnly : "\(docDir)/\(pathOnly)"
                    if !fm.fileExists(atPath: repoURL.appendingPathComponent(resolvedRel).path) && !fm.fileExists(atPath: repoURL.appendingPathComponent(pathOnly).path) {
                        broken.append(BrokenDocRef(line: lineNo, rawRef: target, reason: "missingFile"))
                    }
                }
            }

            // Backticked repo source references
            if let regex = try? NSRegularExpression(pattern: #"`([^`]+)`"#) {
                let ns = line as NSString
                for m in regex.matches(in: line, range: NSRange(location: 0, length: ns.length)) {
                    let span = ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespaces)
                    if looksLikeRepoSourceFile(span) {
                        if !fm.fileExists(atPath: repoURL.appendingPathComponent(span).path) && !knownFiles.contains(span) {
                            let fname = span.split(separator: "/").last.map(String.init) ?? span
                            let suggestion = knownFiles.first(where: { $0.hasSuffix(fname) })
                            broken.append(BrokenDocRef(line: lineNo, rawRef: span, reason: "missingFile", suggestedReplacement: suggestion))
                        }
                    }
                }
            }
        }
        return broken
    }

    // MARK: - Rules & Structural Diff

    public static func loadRules(at repoURL: URL) -> [ForbidDependencyRule] {
        let url = repoURL.appendingPathComponent(".dcosmos/rules.toml")
        guard let raw = try? String(contentsOf: url, encoding: .utf8) else { return [] }
        var rules: [ForbidDependencyRule] = []
        var curId = ""
        var curFrom = ""
        var curTo = ""
        var curReason = ""
        func flush() {
            if !curId.isEmpty && !curFrom.isEmpty && !curTo.isEmpty {
                rules.append(ForbidDependencyRule(id: curId, fromGlob: curFrom, toGlob: curTo, reason: curReason))
            }
            curId = ""; curFrom = ""; curTo = ""; curReason = ""
        }
        for line in raw.components(separatedBy: "\n") {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t == "[[forbid_dependency]]" {
                flush()
                continue
            }
            if let eq = t.firstIndex(of: "=") {
                let k = t[..<eq].trimmingCharacters(in: .whitespaces)
                let v = t[t.index(after: eq)...].trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                switch k {
                case "id": curId = v
                case "from": curFrom = v
                case "to": curTo = v
                case "reason": curReason = v
                default: break
                }
            }
        }
        flush()
        return rules
    }

    @discardableResult
    public static func evaluateRules(graph: inout BlueprintGraph, rules: [ForbidDependencyRule]) -> Int {
        guard !rules.isEmpty else { return 0 }
        let nodePaths = Dictionary(graph.nodes.map { ($0.id, $0.boundPaths) }, uniquingKeysWith: { first, _ in first })
        var violations = 0
        for idx in graph.edges.indices {
            graph.edges[idx].violatesRuleId = nil
            guard let srcPaths = nodePaths[graph.edges[idx].sourceId],
                  let dstPaths = nodePaths[graph.edges[idx].targetId] else { continue }
            for rule in rules {
                let fromHit = srcPaths.contains { globMatch(pattern: rule.fromGlob, path: $0) }
                let toHit = dstPaths.contains { globMatch(pattern: rule.toGlob, path: $0) }
                if fromHit && toHit {
                    graph.edges[idx].violatesRuleId = rule.id
                    violations += 1
                    break
                }
            }
        }
        return violations
    }

    public static func computeBlueprintDiff(
        at repoURL: URL,
        baseRef: String,
        currentFacts: [ExtractedFileFacts]
    ) -> BlueprintDiff {
        let currentMap = Dictionary(currentFacts.map { ($0.relPath, $0) }, uniquingKeysWith: { first, _ in first })
        var added: [String] = []
        var modified: [String] = []
        var removedNodes: [BlueprintNode] = []
        var deltas: [String: String] = [:]

        // Fast path: ask git only for changed paths against baseRef
        if let nameStatus = GitWorktreeReader.runGit(at: repoURL, args: ["diff", "--name-status", baseRef]) {
            var changedStatuses: [String: String] = [:]
            for raw in nameStatus.components(separatedBy: "\n") {
                let line = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                guard !line.isEmpty else { continue }
                let parts = line.split(separator: "\t").map(String.init)
                guard parts.count >= 2 else { continue }
                let status = parts[0]
                if status.hasPrefix("R"), parts.count >= 3 {
                    let oldPath = normalizeRelPath(parts[1])
                    let newPath = normalizeRelPath(parts[2])
                    changedStatuses[oldPath] = "D"
                    changedStatuses[newPath] = "A"
                } else {
                    changedStatuses[normalizeRelPath(parts[1])] = String(status.prefix(1))
                }
            }

            // Include untracked files when diffing working tree against HEAD
            if baseRef == "HEAD",
               let untracked = GitWorktreeReader.runGit(at: repoURL, args: ["ls-files", "--others", "--exclude-standard"]) {
                for raw in untracked.components(separatedBy: "\n") {
                    let rel = normalizeRelPath(raw.trimmingCharacters(in: .whitespacesAndNewlines))
                    guard !rel.isEmpty, PolyglotExtractor.isSupportedSourceFile(rel) else { continue }
                    if changedStatuses[rel] == nil { changedStatuses[rel] = "A" }
                }
            }

            for (rel, status) in changedStatuses.sorted(by: { $0.key < $1.key }) {
                guard PolyglotExtractor.isSupportedSourceFile(rel) else { continue }
                let slug = slugIdentifier(rel)
                if status == "D" {
                    let label = rel.split(separator: "/").last.map(String.init) ?? rel
                    var removed = BlueprintNode(id: slug, kind: .module, label: label, subtitle: "removed", boundPaths: [rel])
                    removed.diffState = .removed
                    removedNodes.append(removed)
                    deltas[slug] = "-deleted file"
                    continue
                }
                guard let curr = currentMap[rel] else { continue }
                if status == "A" || GitWorktreeReader.readFileAtRef(at: repoURL, ref: baseRef, relPath: rel) == nil {
                    added.append(slug)
                    let pub = curr.symbols.filter { $0.isPublic }.count
                    deltas[slug] = pub > 0 ? "+new file (\(pub) public symbols)" : "+new file"
                    continue
                }
                if let oldText = GitWorktreeReader.readFileAtRef(at: repoURL, ref: baseRef, relPath: rel),
                   let base = PolyglotExtractor.extractFileContent(relPath: rel, content: oldText) {
                    let baseSyms = Set(base.symbols.map { $0.name })
                    let currSyms = Set(curr.symbols.map { $0.name })
                    let addedS = currSyms.subtracting(baseSyms).count
                    let removedS = baseSyms.subtracting(currSyms).count
                    let impChanged = Set(base.imports) != Set(curr.imports)
                    modified.append(slug)
                    var parts: [String] = []
                    if addedS > 0 { parts.append("+\(addedS) sym") }
                    if removedS > 0 { parts.append("-\(removedS) sym") }
                    if impChanged { parts.append("~imports") }
                    deltas[slug] = parts.isEmpty ? "~edited" : parts.joined(separator: ", ")
                } else {
                    modified.append(slug)
                    deltas[slug] = "~edited"
                }
            }

            return BlueprintDiff(
                baseRef: baseRef,
                addedNodeIds: added,
                modifiedNodeIds: modified,
                removedNodes: removedNodes,
                contractDeltas: deltas
            )
        }

        // Fallback if git diff failed (e.g., non-git directory or invalid ref)
        var baseFacts: [ExtractedFileFacts] = []
        for f in currentFacts {
            if let oldText = GitWorktreeReader.readFileAtRef(at: repoURL, ref: baseRef, relPath: f.relPath),
               let parsed = PolyglotExtractor.extractFileContent(relPath: f.relPath, content: oldText) {
                baseFacts.append(parsed)
            }
        }
        let baseMap = Dictionary(baseFacts.map { ($0.relPath, $0) }, uniquingKeysWith: { first, _ in first })
        for curr in currentFacts {
            let slug = slugIdentifier(curr.relPath)
            guard let base = baseMap[curr.relPath] else {
                added.append(slug)
                let pub = curr.symbols.filter { $0.isPublic }.count
                deltas[slug] = pub > 0 ? "+new file (\(pub) public symbols)" : "+new file"
                continue
            }
            let baseSyms = Set(base.symbols.map { $0.name })
            let currSyms = Set(curr.symbols.map { $0.name })
            let addedS = currSyms.subtracting(baseSyms).count
            let removedS = baseSyms.subtracting(currSyms).count
            let impChanged = Set(base.imports) != Set(curr.imports)
            if addedS > 0 || removedS > 0 || impChanged {
                modified.append(slug)
                var parts: [String] = []
                if addedS > 0 { parts.append("+\(addedS) sym") }
                if removedS > 0 { parts.append("-\(removedS) sym") }
                if impChanged { parts.append("~imports") }
                deltas[slug] = parts.joined(separator: ", ")
            }
        }
        return BlueprintDiff(
            baseRef: baseRef,
            addedNodeIds: added,
            modifiedNodeIds: modified,
            removedNodes: removedNodes,
            contractDeltas: deltas
        )
    }

    public static func mergeDiff(_ diff: BlueprintDiff, into graph: inout BlueprintGraph) {
        let addedSet = Set(diff.addedNodeIds)
        let modSet = Set(diff.modifiedNodeIds)
        for i in graph.nodes.indices {
            var state = DiffState.unchanged
            var summaries: [String] = []
            for p in graph.nodes[i].boundPaths {
                let slug = slugIdentifier(p)
                if addedSet.contains(slug) {
                    state = state.combine(.added)
                    if let d = diff.contractDeltas[slug] { summaries.append(d) }
                } else if modSet.contains(slug) {
                    state = state.combine(.modified)
                    if let d = diff.contractDeltas[slug] { summaries.append(d) }
                }
            }
            graph.nodes[i].diffState = state
            if !summaries.isEmpty {
                graph.nodes[i].contractDeltaSummary = Array(Set(summaries)).prefix(2).joined(separator: " · ")
            }
        }
        graph.baseRef = diff.baseRef
    }

    // MARK: - Doctor Report, Git Hooks & CI Workflow

    public static func buildDoctorReport(
        repoURL: URL,
        scan: IncrementalScanResult,
        docs: [DocTargetSummary],
        ruleViolations: Int
    ) -> DoctorReport {
        let managed = docs.reduce(0) { $0 + $1.managedBlockCount }
        let drifted = docs.reduce(0) { $0 + $1.driftedBlockCount }
        let broken = docs.reduce(0) { $0 + $1.brokenRefs.count }
        let score = max(0, 100 - min(85, drifted * 6 + broken * 4 + ruleViolations * 10))
        let detectedFrameworks = Array(Set(docs.map { $0.framework.displayName })).sorted()

        let checks = [
            DoctorCheckItem(
                id: "cache",
                label: "SHA-256 Incremental Symbol Cache",
                status: "ok",
                detail: "\(scan.facts.count) files (\(scan.cacheHits) hits / \(scan.cacheMisses) misses) in \(String(format: "%.1f", scan.durationMs)) ms"
            ),
            DoctorCheckItem(
                id: "docs-sync",
                label: "Managed Mermaid Sync Blocks",
                status: drifted == 0 ? "ok" : "warn",
                detail: "\(managed) managed block(s), \(drifted) drifted"
            ),
            DoctorCheckItem(
                id: "broken-refs",
                label: "Documentation Path & Symbol References",
                status: broken == 0 ? "ok" : "warn",
                detail: "\(broken) broken reference(s) across \(docs.count) doc file(s)"
            ),
            DoctorCheckItem(
                id: "rules",
                label: "Architecture Boundary Rules (.dcosmos/rules.toml)",
                status: ruleViolations == 0 ? "ok" : "error",
                detail: "\(ruleViolations) rule violation(s)"
            ),
            DoctorCheckItem(
                id: "framework",
                label: "Docs Framework Detection",
                status: detectedFrameworks.isEmpty ? "warn" : "ok",
                detail: detectedFrameworks.isEmpty
                    ? "No documentation files detected"
                    : "Detected: \(detectedFrameworks.joined(separator: ", "))"
            ),
        ]

        return DoctorReport(
            repoRoot: repoURL.path,
            healthScore: score,
            totalFilesIndexed: scan.facts.count,
            cacheHitCount: scan.cacheHits,
            cacheMissCount: scan.cacheMisses,
            indexDurationMs: scan.durationMs,
            totalDocFiles: docs.count,
            managedBlocks: managed,
            driftedBlocks: drifted,
            brokenRefCount: broken,
            ruleViolationCount: ruleViolations,
            checks: checks
        )
    }

    public static func installRepoHook(at repoURL: URL, mode: String) throws -> String {
        let hookName = (mode == "post-commit") ? "post-commit" : "pre-push"
        let hooksDir = repoURL.appendingPathComponent(".git/hooks", isDirectory: true)
        try FileManager.default.createDirectory(at: hooksDir, withIntermediateDirectories: true)
        let hookURL = hooksDir.appendingPathComponent(hookName)
        let script = """
        #!/bin/sh
        # sCosmos automated architecture & docs check
        if command -v dcosmos-cli >/dev/null 2>&1; then
          dcosmos-cli check --ci
        elif [ -x "/Applications/sCosmos.app/Contents/MacOS/dCosmos" ]; then
          /Applications/sCosmos.app/Contents/MacOS/dCosmos --check --ci
        elif [ -x "/Applications/dCosmos.app/Contents/MacOS/dCosmos" ]; then
          /Applications/dCosmos.app/Contents/MacOS/dCosmos --check --ci
        fi
        """
        try script.write(to: hookURL, atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: hookURL.path)
        return ".git/hooks/\(hookName)"
    }

    public static func generateCiWorkflow(at repoURL: URL) throws -> String {
        let dir = repoURL.appendingPathComponent(".github/workflows", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let target = dir.appendingPathComponent("dcosmos-docs.yml")
        let yml = """
        name: sCosmos Architecture & Docs Sync

        on:
          pull_request:
            types: [opened, synchronize, reopened]
          push:
            branches: [main, master]

        permissions:
          contents: write
          pull-requests: write

        jobs:
          dcosmos-check:
            name: Check Drift & Rules
            runs-on: ubuntu-latest
            steps:
              - name: Checkout repository
                uses: actions/checkout@v4
                with:
                  fetch-depth: 0

              - name: Verify sCosmos CLI
                id: cli
                run: |
                  if command -v dcosmos-cli >/dev/null 2>&1; then
                    echo "available=true" >> "$GITHUB_OUTPUT"
                  else
                    echo "available=false" >> "$GITHUB_OUTPUT"
                    echo "::warning::dcosmos-cli not installed on runner; skipping automated check."
                  fi

              - name: Run Architecture & Docs Drift Check
                if: steps.cli.outputs.available == 'true'
                run: dcosmos-cli check --ci

              - name: Generate Structural Diff Summary
                if: github.event_name == 'pull_request' && steps.cli.outputs.available == 'true'
                run: |
                  BASE_REF="origin/${GITHUB_BASE_REF:-main}"
                  dcosmos-cli diff --base "$BASE_REF" --format markdown > dcosmos-diff.md

              - name: Post or Update PR Diff Comment
                if: github.event_name == 'pull_request' && steps.cli.outputs.available == 'true'
                uses: actions/github-script@v7
                with:
                  script: |
                    const fs = require('fs');
                    const bodyPath = 'dcosmos-diff.md';
                    if (!fs.existsSync(bodyPath)) return;
                    const marker = '<!-- dcosmos-arch-diff -->';
                    const body = marker + '\\n' + fs.readFileSync(bodyPath, 'utf8');
                    const { data: comments } = await github.rest.issues.listComments({
                      owner: context.repo.owner,
                      repo: context.repo.repo,
                      issue_number: context.issue.number,
                    });
                    const existing = comments.find(c => c.body && c.body.includes(marker));
                    if (existing) {
                      await github.rest.issues.updateComment({
                        owner: context.repo.owner,
                        repo: context.repo.repo,
                        comment_id: existing.id,
                        body,
                      });
                    } else {
                      await github.rest.issues.createComment({
                        owner: context.repo.owner,
                        repo: context.repo.repo,
                        issue_number: context.issue.number,
                        body,
                      });
                    }

              - name: Auto-Sync Managed Doc Blocks on Push
                if: github.event_name == 'push' && steps.cli.outputs.available == 'true'
                run: |
                  dcosmos-cli sync --write
                  if [ -n "$(git status --porcelain)" ]; then
                    git config user.name "github-actions[bot]"
                    git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
                    git add -A
                    git commit -m "chore(docs): auto-sync sCosmos managed diagrams"
                    git push
                  fi
        """
        try yml.write(to: target, atomically: true, encoding: .utf8)
        return ".github/workflows/dcosmos-docs.yml"
    }

    // MARK: - Private Helpers

    private static func detectFramework(relPath: String, ext: String, repoURL: URL) -> DocFramework {
        if relPath.contains("src/content/docs/") { return .astroStarlight }
        if relPath.contains("/adr/") || relPath.lowercased().contains("adr-") { return .adr }
        if FileManager.default.fileExists(atPath: repoURL.appendingPathComponent(".vitepress").path) { return .vitepress }
        if FileManager.default.fileExists(atPath: repoURL.appendingPathComponent("docusaurus.config.js").path) { return .docusaurus }
        if FileManager.default.fileExists(atPath: repoURL.appendingPathComponent("mkdocs.yml").path) { return .mkdocs }
        return ext == "mdx" ? .mdx : .markdown
    }

    private static func extractDocTitle(_ raw: String, fallback: String) -> String {
        for line in raw.components(separatedBy: "\n").prefix(20) {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("title:") {
                let v = t.dropFirst(6).trimmingCharacters(in: CharacterSet(charactersIn: " \"'\r"))
                if !v.isEmpty { return v }
            }
            if t.hasPrefix("# ") {
                let v = String(t.dropFirst(2)).trimmingCharacters(in: .whitespaces)
                if !v.isEmpty { return v }
            }
        }
        return fallback
    }

    private static func looksLikeRepoSourceFile(_ s: String) -> Bool {
        guard s.contains("/"), !s.contains(" "), !s.contains("*"), !s.contains("<"), !s.contains(":") else { return false }
        let ext = (s as NSString).pathExtension.lowercased()
        return ["rs", "ts", "tsx", "js", "jsx", "py", "go", "swift", "sql", "prisma"].contains(ext)
    }

    private static func globMatch(pattern: String, path: String) -> Bool {
        var regex = "^"
        var i = pattern.startIndex
        while i < pattern.endIndex {
            let ch = pattern[i]
            if ch == "*" {
                let next = pattern.index(after: i)
                if next < pattern.endIndex && pattern[next] == "*" {
                    let afterTwo = pattern.index(after: next)
                    if afterTwo < pattern.endIndex && pattern[afterTwo] == "/" {
                        regex += "(?:.*/)?"
                        i = pattern.index(after: afterTwo)
                        continue
                    }
                    regex += ".*"
                    i = next
                } else {
                    regex += "[^/]*"
                }
            } else if ch == "?" {
                regex += "[^/]"
            } else {
                regex += NSRegularExpression.escapedPattern(for: String(ch))
            }
            i = pattern.index(after: i)
        }
        regex += "$"
        return path.range(of: regex, options: .regularExpression) != nil
    }
}
