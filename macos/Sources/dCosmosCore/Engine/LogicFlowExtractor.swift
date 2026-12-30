import Foundation

/// Pure-Swift static logic & runtime bindings extractor (L1 Element Internals + L2 Handler Logic Flow).
/// Supports Cloudflare Workers (`wrangler.toml`/`json`/`jsonc` KV, D1, R2, Queues, Cron, Email),
/// Tauri IPC commands, HTTP routes, Swift/Rust/TS/JS/Python/Go functions, and `if`/`catch`/`await`/I/O control flow.
public enum LogicFlowExtractor {
    public static func extractElementInternals(
        at repoURL: URL,
        elementName: String,
        scopePath: String? = nil
    ) -> ElementInternals {
        let scanRoot = resolveScanRoot(repoURL: repoURL, elementName: elementName, scopePath: scopePath)
        var bindings = extractManifestBindings(scanRoot: scanRoot, repoRoot: repoURL)
        var bindingNames = Set(bindings.map { $0.name })
        let runtimeKind = detectRuntimeKind(scanRoot: scanRoot, bindings: bindings)
        let sourceFiles = collectCandidateSourceFiles(scanRoot: scanRoot, repoRoot: repoURL, limit: 80)

        var handlers: [ElementHandlerSummary] = []
        for (relPath, absURL) in sourceFiles {
            guard let content = try? String(contentsOf: absURL, encoding: .utf8) else { continue }
            let found = discoverHandlers(in: relPath, content: content, bindings: &bindings, bindingNames: &bindingNames)
            handlers.append(contentsOf: found)
            if handlers.count >= 24 { break }
        }

        handlers.sort {
            let p0 = triggerPriority($0.triggerKind)
            let p1 = triggerPriority($1.triggerKind)
            if p0 != p1 { return p0 < p1 }
            if $0.filePath != $1.filePath { return $0.filePath < $1.filePath }
            return $0.lineStart < $1.lineStart
        }
        if handlers.count > 16 { handlers = Array(handlers.prefix(16)) }
        attachComponents(scanRoot: scanRoot, repoRoot: repoURL, handlers: &handlers, bindings: &bindings)

        var nodes: [LogicFlowNode] = []
        var edges: [LogicFlowEdge] = []
        var triggerNodes: [String: String] = [:]
        var bindingNodeIds: [String: String] = [:]

        for h in handlers {
            let (trigId, trigLabel, trigDetail) = triggerNodeMeta(h.triggerKind)
            if triggerNodes[trigId] == nil {
                triggerNodes[trigId] = trigLabel
                nodes.append(LogicFlowNode(
                    id: trigId,
                    role: .trigger,
                    label: trigLabel,
                    detail: trigDetail,
                    layer: 0,
                    filePath: h.filePath,
                    lineStart: h.lineStart,
                    lineEnd: h.lineEnd
                ))
            }

            let hNodeId = slugIdentifier("hdl_\(h.filePath)_\(h.name)")
            let snippet = (try? String(contentsOf: repoURL.appendingPathComponent(h.filePath), encoding: .utf8))
                .map { extractSnippet($0, start: h.lineStart, end: min(h.lineStart + 5, h.lineEnd)) }

            nodes.append(LogicFlowNode(
                id: hNodeId,
                role: .step,
                label: h.name,
                detail: "\(h.triggerKind) · \(h.summary)",
                layer: 1,
                filePath: h.filePath,
                lineStart: h.lineStart,
                lineEnd: h.lineEnd,
                codeSnippet: snippet,
                bindings: h.bindings,
                drillTarget: h.id
            ))
            edges.append(LogicFlowEdge(id: "\(trigId)->\(hNodeId)", from: trigId, to: hNodeId, label: h.triggerKind, kind: "flow"))

            for bname in h.bindings {
                let bNodeId = slugIdentifier("bind_\(bname)")
                if bindingNodeIds[bNodeId] == nil {
                    let meta = bindings.first { $0.name == bname }
                    let bKind = meta?.kind ?? "io"
                    let bDetail = meta?.detail ?? "\(bKind) binding"
                    bindingNodeIds[bNodeId] = bname
                    nodes.append(LogicFlowNode(
                        id: bNodeId,
                        role: .io,
                        label: bname,
                        detail: bDetail,
                        layer: 2,
                        filePath: meta?.sourcePath,
                        bindings: [bname]
                    ))
                }
                edges.append(LogicFlowEdge(id: "\(hNodeId)->\(bNodeId)", from: hNodeId, to: bNodeId, label: "uses", kind: "io"))
            }
        }

        for b in bindings.prefix(16) {
            let bNodeId = slugIdentifier("bind_\(b.name)")
            if bindingNodeIds[bNodeId] == nil {
                bindingNodeIds[bNodeId] = b.name
                nodes.append(LogicFlowNode(
                    id: bNodeId,
                    role: .io,
                    label: b.name,
                    detail: b.detail,
                    layer: 2,
                    filePath: b.sourcePath,
                    bindings: [b.name]
                ))
            }
        }

        // Components used by code outside the listed handlers, such as shared services and jobs.
        let linked = Set(edges.map(\.to))
        let loose = bindings.filter { $0.kind != "env" }.map { slugIdentifier("bind_\($0.name)") }
            .filter { bindingNodeIds[$0] != nil && !linked.contains($0) }
        if !loose.isEmpty {
            let id = "shared_code"
            nodes.append(LogicFlowNode(
                id: id, role: .step, label: "Shared code", detail: "services and jobs behind the handlers", layer: 1
            ))
            for to in loose {
                edges.append(LogicFlowEdge(id: "\(id)->\(to)", from: id, to: to, label: "uses", kind: "io"))
            }
        }

        let aiDoc = findAiFlowDoc(repoRoot: repoURL, elementName: elementName)
        let zone = inferExecutionZone(scanRoot: scanRoot, elementName: elementName, runtimeKind: runtimeKind, bindings: bindings)

        return ElementInternals(
            repoRoot: repoURL.path,
            elementName: elementName,
            scopePath: scopePath,
            runtimeKind: runtimeKind,
            zone: zone,
            handlers: handlers,
            bindings: bindings,
            nodes: nodes,
            edges: edges,
            aiFlowDocPath: aiDoc
        )
    }

    /// Adds the databases, queues and external services of the element, and links each handler to the
    /// ones it uses. Imports count for the whole file, any other evidence only inside the handler.
    private static func attachComponents(
        scanRoot: URL,
        repoRoot: URL,
        handlers: inout [ElementHandlerSummary],
        bindings: inout [RuntimeBinding]
    ) {
        let prefix = InfraPath.relative(InfraPath.normalized(scanRoot.path), to: InfraPath.normalized(repoRoot.path))
        func inRepo(_ file: String) -> String { prefix.isEmpty ? file : "\(prefix)/\(file)" }
        var found: [RuntimeBinding] = []
        for c in SystemInventoryScanner.scanComponents(in: scanRoot.path) {
            if c.kind == "ci" || bindings.contains(where: { $0.name == c.name }) { continue }
            for i in handlers.indices {
                let here = c.evidence.filter { inRepo($0.file) == handlers[i].filePath }
                let precise = here.filter { !$0.note.hasPrefix("imports ") }
                let isUsed = precise.isEmpty
                    ? !here.isEmpty
                    : precise.contains { $0.line >= handlers[i].lineStart && $0.line <= handlers[i].lineEnd }
                if isUsed && !handlers[i].bindings.contains(c.name) { handlers[i].bindings.append(c.name) }
            }
            let detail = [c.tech == c.name ? c.kind : c.tech] + c.facts.prefix(1)
            found.append(RuntimeBinding(
                name: c.name,
                kind: c.kind,
                detail: detail.joined(separator: " · "),
                sourcePath: c.evidence.first.map { inRepo($0.file) }
            ))
        }
        // Real components come before plain environment variables, which can be many.
        bindings = found + bindings
    }

    public static func extractHandlerLogicFlow(
        at repoURL: URL,
        elementName: String,
        handlerId: String
    ) throws -> LogicFlowGraph {
        let parts = handlerId.components(separatedBy: "::")
        let relPath = normalizeRelPath(parts.first ?? handlerId)
        let targetName = parts.count > 1 ? parts[1] : ""
        let targetLine = parts.count > 2 ? Int(parts[2]) : nil

        let absURL = repoURL.appendingPathComponent(relPath)
        let content = try String(contentsOf: absURL, encoding: .utf8)
        let lines = content.components(separatedBy: "\n")
        guard !lines.isEmpty else {
            throw NSError(domain: "dCosmos", code: 2, userInfo: [NSLocalizedDescriptionKey: "File is empty: \(relPath)"])
        }

        let isPython = relPath.hasSuffix(".py")
        let startIdx = resolveHandlerStartLine(lines: lines, targetName: targetName, targetLine: targetLine)
        let endIdx = findBlockEnd(lines: lines, startIdx: startIdx, isPython: isPython)
        let handlerName = targetName.isEmpty ? (relPath.split(separator: "/").last.map(String.init) ?? relPath) : targetName

        let manifestBindings = extractManifestBindings(scanRoot: repoURL, repoRoot: repoURL)
        let localHelpers = collectLocalFunctionNames(lines: lines)

        var nodes: [LogicFlowNode] = []
        var edges: [LogicFlowEdge] = []
        var discoveredBindings: [String: RuntimeBinding] = [:]

        let sigLine = lines[startIdx].trimmingCharacters(in: .whitespaces)
        let triggerId = "step_0_trigger"
        nodes.append(LogicFlowNode(
            id: triggerId,
            role: .trigger,
            label: "Entry: \(handlerName)",
            detail: truncateLabel(sigLine, max: 44),
            layer: 0,
            filePath: relPath,
            lineStart: startIdx + 1,
            lineEnd: min(startIdx + 2, endIdx) + 1,
            codeSnippet: extractSnippet(content, start: startIdx + 1, end: min(startIdx + 4, endIdx) + 1)
        ))

        var prevMainId = triggerId
        var pendingEdge: (label: String, kind: String)?
        var stepSeq = 1
        var decisionCount = 0
        var ioCount = 0
        var errorCount = 0
        var i = startIdx + 1

        while i <= endIdx && nodes.count < 22 {
            let trimmed = lines[i].trimmingCharacters(in: .whitespaces)
            let lineNo = i + 1

            if trimmed.isEmpty || trimmed.hasPrefix("//") || trimmed.hasPrefix("/*") || trimmed.hasPrefix("*") || trimmed.hasPrefix("#")
                || trimmed == "{" || trimmed == "}" || trimmed == "});" || trimmed == "};" || trimmed == "try {" || trimmed == "try:" {
                i += 1
                continue
            }

            // 1. Catch / Except
            if trimmed.hasPrefix("catch") || trimmed.hasPrefix("} catch") || trimmed.hasPrefix("except ") || trimmed == "except:" {
                let catchEnd = findBlockEnd(lines: lines, startIdx: i, isPython: isPython)
                let catchBody = lines[i...min(catchEnd, i + 6)].joined(separator: "\n")
                let nid = "step_\(stepSeq)_error"
                stepSeq += 1
                errorCount += 1
                nodes.append(LogicFlowNode(
                    id: nid,
                    role: .error,
                    label: summarizeErrorBlock(catchBody),
                    detail: truncateLabel(trimmed, max: 40),
                    layer: 2,
                    filePath: relPath,
                    lineStart: lineNo,
                    lineEnd: catchEnd + 1,
                    codeSnippet: extractSnippet(content, start: lineNo, end: min(catchEnd + 1, lineNo + 6)),
                    bindings: extractLineBindings(catchBody, manifest: manifestBindings, discovered: &discoveredBindings),
                    transformHint: "error = caught exception"
                ))
                edges.append(LogicFlowEdge(id: "\(prevMainId)->\(nid)", from: prevMainId, to: nid, label: "on error", kind: "error"))
                i = catchEnd + 1
                continue
            }

            // 2. Decision / Guard (`if`, `else if`, `guard`, `switch`)
            if let cond = extractDecisionCondition(trimmed) {
                let nid = "step_\(stepSeq)_decision"
                stepSeq += 1
                decisionCount += 1
                let blockEnd = findBlockEnd(lines: lines, startIdx: i, isPython: isPython)
                let blockText = lines[i...min(blockEnd, i + 5)].joined(separator: "\n")
                let lineBindings = extractLineBindings(blockText, manifest: manifestBindings, discovered: &discoveredBindings)

                nodes.append(LogicFlowNode(
                    id: nid,
                    role: .decision,
                    label: humanizeCondition(cond),
                    detail: truncateLabel(cond, max: 42),
                    layer: 0,
                    filePath: relPath,
                    lineStart: lineNo,
                    lineEnd: blockEnd + 1,
                    codeSnippet: extractSnippet(content, start: lineNo, end: min(blockEnd + 1, lineNo + 5)),
                    bindings: lineBindings,
                    conditionExpr: cond
                ))
                let eInfo = pendingEdge ?? ("", "flow")
                pendingEdge = nil
                edges.append(LogicFlowEdge(
                    id: "\(prevMainId)->\(nid)",
                    from: prevMainId,
                    to: nid,
                    label: eInfo.label.isEmpty ? nil : eInfo.label,
                    kind: eInfo.kind
                ))

                let isShort = (blockEnd - i) <= 6
                if isShort && (blockText.contains("setReject") || blockText.contains("throw ") || blockText.contains("return ") || blockText.contains("Err(")) {
                    let isErr = blockText.contains("setReject") || blockText.contains("throw ") || blockText.contains("Err(") || blockText.contains("status: 4") || blockText.contains("status: 5")
                    let branchId = "step_\(stepSeq)_branch"
                    stepSeq += 1
                    if isErr { errorCount += 1 }
                    nodes.append(LogicFlowNode(
                        id: branchId,
                        role: isErr ? .error : .output,
                        label: summarizeEarlyExit(blockText, isErr: isErr),
                        detail: isErr ? "guard reject / error" : "early return",
                        layer: 2,
                        filePath: relPath,
                        lineStart: lineNo,
                        lineEnd: blockEnd + 1,
                        codeSnippet: extractSnippet(content, start: lineNo, end: blockEnd + 1),
                        bindings: lineBindings,
                        transformHint: isErr ? "rejected = true" : "returned = true"
                    ))
                    edges.append(LogicFlowEdge(
                        id: "\(nid)->\(branchId)",
                        from: nid,
                        to: branchId,
                        label: "yes",
                        kind: isErr ? "error" : "branch_true"
                    ))
                    prevMainId = nid
                    pendingEdge = ("no", "branch_false")
                    i = blockEnd + 1
                    continue
                }

                prevMainId = nid
                pendingEdge = ("yes", "branch_true")
                i += 1
                continue
            }

            // 3. Explicit Reject / Throw
            if trimmed.contains("setReject(") || trimmed.hasPrefix("throw ") {
                let nid = "step_\(stepSeq)_error"
                stepSeq += 1
                errorCount += 1
                nodes.append(LogicFlowNode(
                    id: nid,
                    role: .error,
                    label: trimmed.contains("setReject(") ? "Reject message" : "Throw error",
                    detail: truncateLabel(trimmed, max: 42),
                    layer: 2,
                    filePath: relPath,
                    lineStart: lineNo,
                    lineEnd: lineNo,
                    codeSnippet: extractSnippet(content, start: lineNo, end: min(lineNo + 2, endIdx + 1)),
                    transformHint: "rejected = true"
                ))
                let eInfo = pendingEdge ?? ("error", "error")
                pendingEdge = nil
                edges.append(LogicFlowEdge(id: "\(prevMainId)->\(nid)", from: prevMainId, to: nid, label: eInfo.label, kind: "error"))
                prevMainId = nid
                i += 1
                continue
            }

            // 4. External I/O / Runtime Binding
            if let io = classifyIoStatement(trimmed) {
                let nid = "step_\(stepSeq)_io"
                stepSeq += 1
                ioCount += 1
                let lineBindings = extractLineBindings(trimmed, manifest: manifestBindings, discovered: &discoveredBindings)
                nodes.append(LogicFlowNode(
                    id: nid,
                    role: .io,
                    label: io.label,
                    detail: io.detail,
                    layer: 2,
                    filePath: relPath,
                    lineStart: lineNo,
                    lineEnd: lineNo,
                    codeSnippet: extractSnippet(content, start: lineNo, end: min(lineNo + 3, endIdx + 1)),
                    bindings: lineBindings,
                    transformHint: extractAssignmentTarget(trimmed)
                ))
                let eInfo = pendingEdge ?? (io.edgeLabel, "io")
                pendingEdge = nil
                edges.append(LogicFlowEdge(id: "\(prevMainId)->\(nid)", from: prevMainId, to: nid, label: eInfo.label, kind: eInfo.kind))
                prevMainId = nid
                i += 1
                continue
            }

            // 5. Return / Output
            if trimmed.hasPrefix("return ") || trimmed == "return;" || trimmed.hasPrefix("Ok(") {
                let nid = "step_\(stepSeq)_out"
                stepSeq += 1
                let outLabel = summarizeReturnStatement(trimmed)
                nodes.append(LogicFlowNode(
                    id: nid,
                    role: .output,
                    label: outLabel,
                    detail: truncateLabel(trimmed, max: 42),
                    layer: 2,
                    filePath: relPath,
                    lineStart: lineNo,
                    lineEnd: lineNo,
                    codeSnippet: extractSnippet(content, start: lineNo, end: min(lineNo + 2, endIdx + 1)),
                    transformHint: "output = \(outLabel)"
                ))
                let eInfo = pendingEdge ?? ("return", "flow")
                pendingEdge = nil
                edges.append(LogicFlowEdge(id: "\(prevMainId)->\(nid)", from: prevMainId, to: nid, label: eInfo.label, kind: eInfo.kind))
                prevMainId = nid
                i += 1
                continue
            }

            // 6. Local helper call or await transform step
            if trimmed.contains("await ") || extractCalledLocalHelper(trimmed, localHelpers: localHelpers, selfName: handlerName) != nil {
                let nid = "step_\(stepSeq)_step"
                stepSeq += 1
                let helper = extractCalledLocalHelper(trimmed, localHelpers: localHelpers, selfName: handlerName)
                let drill = helper.map { "\(relPath)::\($0.name)::\($0.line)" }
                let label = helper.map { "Call \($0.name)()" } ?? truncateLabel(trimmed, max: 30)
                nodes.append(LogicFlowNode(
                    id: nid,
                    role: .step,
                    label: label,
                    detail: truncateLabel(trimmed, max: 42),
                    layer: 1,
                    filePath: relPath,
                    lineStart: lineNo,
                    lineEnd: lineNo,
                    codeSnippet: extractSnippet(content, start: lineNo, end: min(lineNo + 2, endIdx + 1)),
                    bindings: extractLineBindings(trimmed, manifest: manifestBindings, discovered: &discoveredBindings),
                    drillTarget: drill,
                    transformHint: extractAssignmentTarget(trimmed)
                ))
                let eInfo = pendingEdge ?? (drill != nil ? "calls" : "", drill != nil ? "call" : "flow")
                pendingEdge = nil
                edges.append(LogicFlowEdge(id: "\(prevMainId)->\(nid)", from: prevMainId, to: nid, label: eInfo.label.isEmpty ? nil : eInfo.label, kind: eInfo.kind))
                prevMainId = nid
            }

            i += 1
        }

        // Append synthetic Complete output node if handler ends without an explicit return/output
        if let last = nodes.last, last.role != .output && last.role != .error {
            let compId = "step_\(stepSeq)_complete"
            nodes.append(LogicFlowNode(
                id: compId,
                role: .output,
                label: "Complete",
                detail: "Implicit handler completion",
                layer: 2,
                filePath: relPath,
                lineStart: endIdx + 1,
                lineEnd: endIdx + 1,
                transformHint: "output = complete"
            ))
            let eInfo = pendingEdge ?? ("done", "flow")
            edges.append(LogicFlowEdge(id: "\(prevMainId)->\(compId)", from: prevMainId, to: compId, label: eInfo.label.isEmpty ? nil : eInfo.label, kind: eInfo.kind))
        }

        let params = inferHandlerParams(sigLine: sigLine, nodes: nodes)
        let summary = "\(nodes.count) steps · \(decisionCount) decision\(decisionCount == 1 ? "" : "s") · \(ioCount) I/O · \(errorCount) error path\(errorCount == 1 ? "" : "s")"
        return LogicFlowGraph(
            repoRoot: repoURL.path,
            elementName: elementName,
            handlerId: handlerId,
            handlerName: handlerName,
            filePath: relPath,
            lineStart: startIdx + 1,
            lineEnd: endIdx + 1,
            summary: summary,
            params: params,
            bindings: Array(discoveredBindings.values).sorted { $0.name < $1.name },
            nodes: nodes,
            edges: edges,
            aiFlowDocPath: findAiFlowDoc(repoRoot: repoURL, elementName: elementName)
        )
    }

    // MARK: - Manifest & Runtime Helpers

    public static func inferExecutionZone(
        scanRoot: URL,
        elementName: String,
        runtimeKind: String,
        bindings: [RuntimeBinding]
    ) -> ExecutionZone {
        let fm = FileManager.default
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("wrangler.toml").path)
            || fm.fileExists(atPath: scanRoot.appendingPathComponent("wrangler.json").path)
            || fm.fileExists(atPath: scanRoot.appendingPathComponent("wrangler.jsonc").path)
            || runtimeKind.lowercased().contains("worker")
            || runtimeKind.lowercased().contains("edge") {
            return .edge
        }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("src-tauri").path)
            || fm.fileExists(atPath: scanRoot.appendingPathComponent("Package.swift").path)
            || runtimeKind.lowercased().contains("tauri")
            || runtimeKind.lowercased().contains("swift")
            || runtimeKind.lowercased().contains("cli") {
            return .local
        }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent(".github/workflows").path) && bindings.isEmpty {
            return .ci
        }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("Dockerfile").path)
            || fm.fileExists(atPath: scanRoot.appendingPathComponent("fly.toml").path)
            || fm.fileExists(atPath: scanRoot.appendingPathComponent("railway.json").path)
            || !bindings.isEmpty {
            return .cloud
        }
        return SystemTopology.inferExecutionZone(label: elementName, subtitle: runtimeKind)
    }

    private static func resolveScanRoot(repoURL: URL, elementName: String, scopePath: String?) -> URL {
        let fm = FileManager.default
        if let scopePath, !scopePath.trimmingCharacters(in: .whitespaces).isEmpty {
            let sub = repoURL.appendingPathComponent(scopePath)
            if fm.fileExists(atPath: sub.path) { return sub }
        }
        let byName = repoURL.appendingPathComponent(elementName)
        if fm.fileExists(atPath: byName.path) { return byName }
        for prefix in ["apps", "packages", "services", "workers", "crates"] {
            let candidate = repoURL.appendingPathComponent("\(prefix)/\(elementName)")
            if fm.fileExists(atPath: candidate.path) { return candidate }
        }
        return repoURL
    }

    private static func extractManifestBindings(scanRoot: URL, repoRoot: URL) -> [RuntimeBinding] {
        var out: [RuntimeBinding] = []
        var seen = Set<String>()

        func add(_ name: String, _ kind: String, _ detail: String, _ src: String) {
            guard !name.isEmpty, seen.insert("\(kind):\(name)").inserted else { return }
            out.append(RuntimeBinding(name: name, kind: kind, detail: detail, sourcePath: src))
        }

        for fname in ["wrangler.toml", "wrangler.json", "wrangler.jsonc"] {
            let url = scanRoot.appendingPathComponent(fname)
            guard let raw = try? String(contentsOf: url, encoding: .utf8) else { continue }
            if fname.hasSuffix(".toml") {
                var section = ""
                for line in raw.components(separatedBy: "\n") {
                    let t = line.trimmingCharacters(in: .whitespaces)
                    if t.hasPrefix("[") {
                        section = t.trimmingCharacters(in: CharacterSet(charactersIn: "[] "))
                        continue
                    }
                    if let b = capture(#"binding\s*=\s*"([^"]+)""#, in: t) {
                        let kind = section.contains("kv") ? "kv" : (section.contains("d1") ? "d1" : (section.contains("r2") ? "r2" : (section.contains("queue") ? "queue" : (section.contains("services") ? "service" : (section.contains("send_email") ? "email" : "binding")))))
                        add(b, kind, "\(fname) · \(section)", fname)
                    }
                    if section == "vars", let k = capture(#"^([A-Za-z0-9_]+)\s*="#, in: t) {
                        add(k, "var", "\(fname) · [vars]", fname)
                    }
                    if section.contains("services"), let svc = capture(#"service\s*=\s*"([^"]+)""#, in: t) {
                        add(svc, "service", "\(fname) · [[services]]", fname)
                    }
                    if section.contains("send_email"), let name = capture(#"name\s*=\s*"([^"]+)""#, in: t) {
                        add(name, "email", "\(fname) · [[send_email]]", fname)
                    }
                    if section.contains("triggers"), let cron = capture(#""([^"]*\*[^"]*)""#, in: t) {
                        add("cron:\(cron)", "cron", "\(fname) · cron trigger", fname)
                    }
                }
            } else {
                for b in matches(#""binding"\s*:\s*"([^"]+)""#, in: raw) {
                    add(b, "binding", "\(fname) · binding", fname)
                }
            }
        }
        return out
    }

    private static func detectRuntimeKind(scanRoot: URL, bindings: [RuntimeBinding]) -> String {
        let fm = FileManager.default
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("wrangler.toml").path)
            || fm.fileExists(atPath: scanRoot.appendingPathComponent("wrangler.jsonc").path) {
            if bindings.contains(where: { $0.kind == "kv" || $0.kind == "d1" || $0.kind == "queue" }) {
                return "Cloudflare Worker"
            }
            return "Cloudflare Edge Worker"
        }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("Package.swift").path) { return "Swift Package / macOS" }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("src-tauri").path) { return "Tauri Desktop App" }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("Cargo.toml").path) { return "Rust Crate" }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("package.json").path) { return "TypeScript / Node Service" }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("pyproject.toml").path) { return "Python Service" }
        if fm.fileExists(atPath: scanRoot.appendingPathComponent("go.mod").path) { return "Go Service" }
        return "Software Module"
    }

    private static func collectCandidateSourceFiles(scanRoot: URL, repoRoot: URL, limit: Int) -> [(String, URL)] {
        let fm = FileManager.default
        var results: [(String, URL)] = []
        let repoPrefix = repoRoot.path.hasSuffix("/") ? repoRoot.path : repoRoot.path + "/"
        guard let enumerator = fm.enumerator(at: scanRoot, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles]) else {
            return []
        }
        for case let url as URL in enumerator {
            let isDir = (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) ?? false
            if isDir {
                if PolyglotExtractor.ignoredDirs.contains(url.lastPathComponent) { enumerator.skipDescendants() }
                continue
            }
            let fileName = url.lastPathComponent.lowercased()
            if fileName.contains(".test.") || fileName.contains(".spec.") { continue }
            let ext = url.pathExtension.lowercased()
            guard ["ts", "tsx", "js", "jsx", "mjs", "rs", "swift", "py", "go"].contains(ext) else { continue }
            let rel = normalizeRelPath(url.path.replacingOccurrences(of: repoPrefix, with: ""))
            results.append((rel, url))
        }
        results.sort { a, b in
            let pa = entrypointPriority(a.0)
            let pb = entrypointPriority(b.0)
            if pa != pb { return pa < pb }
            return a.0 < b.0
        }
        return results.count > limit ? Array(results.prefix(limit)) : results
    }

    private static func entrypointPriority(_ relPath: String) -> Int {
        let name = relPath.split(separator: "/").last.map { String($0).lowercased() } ?? relPath.lowercased()
        if name.hasPrefix("index.") || name.hasPrefix("worker.") || name.hasPrefix("main.")
            || name.contains(".controller.") || name.hasPrefix("server.") || name == "lib.rs" {
            return 0
        }
        return 1
    }

    private static func discoverHandlers(
        in relPath: String,
        content: String,
        bindings: inout [RuntimeBinding],
        bindingNames: inout Set<String>
    ) -> [ElementHandlerSummary] {
        var found: [ElementHandlerSummary] = []
        let lines = content.components(separatedBy: "\n")
        let isPython = relPath.hasSuffix(".py")

        for (idx, raw) in lines.enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            let lineNo = idx + 1
            var matchedName: String?
            var triggerKind = "fn"

            if let n = capture(#"(?:async\s+)?(email|fetch|scheduled|queue)\s*\("#, in: t) {
                matchedName = n
                triggerKind = n == "scheduled" ? "cron" : n
            } else if let n = capture(#"export\s+(?:async\s+)?function\s+(onRequest(?:Get|Post|Put|Delete)?|[A-Za-z0-9_]+)"#, in: t) {
                matchedName = n
                triggerKind = n.lowercased().contains("request") ? "http" : "export"
            } else if idx > 0 && lines[idx - 1].contains("#[tauri::command]"),
                      let n = capture(#"fn\s+([A-Za-z0-9_]+)"#, in: t) {
                matchedName = n
                triggerKind = "ipc"
            } else if let n = capture(#"@(?:Get|Post|Put|Patch|Delete)\(\s*["']?([^"'\)]*)["']?\s*\)"#, in: t) {
                // NestJS controller route decorator — attach to next method declaration if present
                if idx + 1 < lines.count,
                   let methodName = capture(#"(?:public\s+|async\s+)*([A-Za-z0-9_]+)\s*\("#, in: lines[idx + 1].trimmingCharacters(in: .whitespaces)) {
                    matchedName = n.isEmpty ? methodName : "\(methodName) (\(n))"
                } else {
                    matchedName = n.isEmpty ? "route" : n
                }
                triggerKind = "http"
            } else if let rt = capture(#"\.(?:get|post|put|patch|delete)\(\s*["'](/[^"']*)["']"#, in: t) {
                matchedName = rt
                triggerKind = "http"
            } else if let n = capture(#"^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z0-9_]+)"#, in: t) {
                matchedName = n
                triggerKind = "fn"
            } else if let n = capture(#"^(?:public|internal)?\s*(?:static\s+)?func\s+([A-Za-z0-9_]+)"#, in: t) {
                matchedName = n
                triggerKind = "fn"
            } else if let n = capture(#"^(?:async\s+)?def\s+([A-Za-z0-9_]+)"#, in: t) {
                matchedName = n
                triggerKind = "fn"
            }

            guard let name = matchedName else { continue }
            let endIdx = findBlockEnd(lines: lines, startIdx: idx, isPython: isPython)
            let body = lines[idx...min(endIdx, lines.count - 1)].joined(separator: "\n")
            var usedBindings: [String] = []
            for b in matches(#"env\.([A-Z0-9_]+)"#, in: body) {
                if !usedBindings.contains(b) { usedBindings.append(b) }
                if bindingNames.insert(b).inserted {
                    bindings.append(RuntimeBinding(name: b, kind: "env", detail: "\(relPath):\(lineNo)", sourcePath: relPath))
                }
            }
            for bname in bindingNames where body.contains(bname) && !usedBindings.contains(bname) {
                usedBindings.append(bname)
            }
            if body.contains("message.forward") && !usedBindings.contains("email.forward") {
                usedBindings.append("email.forward")
            }
            let awaitCount = body.components(separatedBy: "await ").count - 1
            let branchCount = body.components(separatedBy: "if ").count + body.components(separatedBy: "if(").count - 2
            let lineCount = max(1, endIdx - idx + 1)
            let summary = "\(lineCount) lines · \(awaitCount) awaits · \(max(0, branchCount)) branches"
            found.append(ElementHandlerSummary(
                id: "\(relPath)::\(name)::\(lineNo)",
                name: name,
                triggerKind: triggerKind,
                filePath: relPath,
                lineStart: lineNo,
                lineEnd: endIdx + 1,
                summary: summary,
                bindings: usedBindings
            ))
        }
        return found
    }

    private static func triggerPriority(_ kind: String) -> Int {
        switch kind {
        case "email": return 0
        case "http": return 1
        case "fetch": return 2
        case "queue": return 3
        case "cron": return 4
        case "ipc": return 5
        case "export": return 6
        default: return 10
        }
    }

    private static func triggerNodeMeta(_ kind: String) -> (String, String, String) {
        switch kind {
        case "email": return ("trig_email", "Incoming Email", "SMTP / Cloudflare Email")
        case "http", "fetch": return ("trig_http", "HTTP Request", "Fetch / API route")
        case "cron": return ("trig_cron", "Cron Schedule", "Scheduled trigger")
        case "queue": return ("trig_queue", "Queue Batch", "Async message consumer")
        case "ipc": return ("trig_ipc", "IPC Command", "Desktop command bridge")
        default: return ("trig_fn", "Module Entry", "Exported handler / function")
        }
    }

    // MARK: - L2 Parsing Helpers

    private static func resolveHandlerStartLine(lines: [String], targetName: String, targetLine: Int?) -> Int {
        if let tl = targetLine, tl > 0, tl <= lines.count { return tl - 1 }
        if !targetName.isEmpty {
            for (idx, line) in lines.enumerated() where line.contains(targetName) && (line.contains("fn ") || line.contains("function ") || line.contains("func ") || line.contains("def ") || line.contains("\(targetName)(")) {
                return idx
            }
        }
        return 0
    }

    private static func findBlockEnd(lines: [String], startIdx: Int, isPython: Bool) -> Int {
        guard startIdx < lines.count else { return startIdx }
        if isPython {
            let baseIndent = lines[startIdx].prefix(while: { $0 == " " || $0 == "\t" }).count
            for idx in (startIdx + 1)..<min(lines.count, startIdx + 200) {
                let l = lines[idx]
                if l.trimmingCharacters(in: .whitespaces).isEmpty { continue }
                let indent = l.prefix(while: { $0 == " " || $0 == "\t" }).count
                if indent <= baseIndent { return idx - 1 }
            }
            return min(lines.count - 1, startIdx + 120)
        }
        var depth = 0
        var seenOpen = false
        for idx in startIdx..<min(lines.count, startIdx + 250) {
            for ch in lines[idx] {
                if ch == "{" { depth += 1; seenOpen = true }
                else if ch == "}" {
                    depth -= 1
                    if seenOpen && depth <= 0 { return idx }
                }
            }
        }
        return min(lines.count - 1, startIdx + 80)
    }

    private static func extractDecisionCondition(_ trimmed: String) -> String? {
        if let cond = capture(#"^(?:else\s+)?if\s*\((.+)\)\s*\{?$"#, in: trimmed) { return cond }
        if let cond = capture(#"^(?:else\s+)?if\s+(.+?)\s*\{$"#, in: trimmed) { return cond }
        if let cond = capture(#"^(?:elif|if)\s+(.+):$"#, in: trimmed) { return cond }
        if let cond = capture(#"^guard\s+(.+?)\s+else\s*\{"#, in: trimmed) { return "!\(cond)" }
        return nil
    }

    private static func humanizeCondition(_ cond: String) -> String {
        let c = cond.trimmingCharacters(in: .whitespaces)
        if c.hasPrefix("!") { return "Missing \(c.dropFirst())?" }
        return "\(truncateLabel(c, max: 26))?"
    }

    private static func summarizeErrorBlock(_ body: String) -> String {
        if body.contains("setReject") { return "Reject message" }
        if body.contains("status: 4") || body.contains("401") || body.contains("403") { return "4xx Error Response" }
        if body.contains("status: 5") || body.contains("500") { return "5xx Server Error" }
        return "Handle error"
    }

    private static func summarizeEarlyExit(_ body: String, isErr: Bool) -> String {
        if let msg = capture(#"setReject\(\s*["']([^"']+)["']"#, in: body) {
            return "Reject: \(truncateLabel(msg, max: 24))"
        }
        if isErr { return "Reject / Error" }
        return "Early Return"
    }

    private static func classifyIoStatement(_ trimmed: String) -> (label: String, detail: String, edgeLabel: String)? {
        if let m = capture(#"env\.([A-Z0-9_]+)\.([a-zA-Z0-9_]+)\("#, group: 1, in: trimmed),
           let op = capture(#"env\.[A-Z0-9_]+\.([a-zA-Z0-9_]+)\("#, group: 1, in: trimmed) {
            return ("\(m).\(op)()", truncateLabel(trimmed, max: 42), "binding")
        }
        if trimmed.contains("message.forward(") {
            let target = capture(#"forward\(\s*["']([^"']+)["']"#, in: trimmed) ?? "recipient"
            return ("Forward -> \(target)", "Email forward", "forward")
        }
        if trimmed.contains("fetch(") {
            return ("HTTP fetch()", truncateLabel(trimmed, max: 42), "http")
        }
        if trimmed.contains(".prepare(") || trimmed.contains(".query(") || trimmed.contains(".execute(") {
            return ("DB Query", truncateLabel(trimmed, max: 42), "sql")
        }
        return nil
    }

    private static func summarizeReturnStatement(_ trimmed: String) -> String {
        if trimmed.contains("Response.json") { return "JSON Response" }
        if trimmed.contains("new Response") { return "HTTP Response" }
        if trimmed.hasPrefix("Ok(") { return "Ok Result" }
        return truncateLabel(trimmed, max: 30)
    }

    private static func extractAssignmentTarget(_ trimmed: String) -> String? {
        if let lhs = capture(#"^(?:const|let|var|val)\s+([A-Za-z0-9_]+)\s*=\s*(.+)$"#, group: 1, in: trimmed),
           let rhs = capture(#"^(?:const|let|var|val)\s+[A-Za-z0-9_]+\s*=\s*(.+)$"#, group: 1, in: trimmed) {
            return "\(lhs) = \(rhs)"
        }
        return nil
    }

    private static func extractLineBindings(
        _ text: String,
        manifest: [RuntimeBinding],
        discovered: inout [String: RuntimeBinding]
    ) -> [String] {
        var used: [String] = []
        for b in manifest where text.contains(b.name) {
            used.append(b.name)
            discovered[b.name] = b
        }
        for b in matches(#"env\.([A-Z0-9_]+)"#, in: text) where !used.contains(b) {
            used.append(b)
            if discovered[b] == nil {
                discovered[b] = RuntimeBinding(name: b, kind: "env", detail: "Runtime env binding")
            }
        }
        return used
    }

    private static func collectLocalFunctionNames(lines: [String]) -> [(name: String, line: Int)] {
        var out: [(String, Int)] = []
        for (idx, line) in lines.enumerated() {
            let t = line.trimmingCharacters(in: .whitespaces)
            if let n = capture(#"(?:async\s+)?function\s+([A-Za-z0-9_]+)|fn\s+([A-Za-z0-9_]+)|func\s+([A-Za-z0-9_]+)|def\s+([A-Za-z0-9_]+)"#, in: t) {
                out.append((n, idx + 1))
            }
        }
        return out
    }

    private static func extractCalledLocalHelper(_ trimmed: String, localHelpers: [(name: String, line: Int)], selfName: String) -> (name: String, line: Int)? {
        for h in localHelpers where h.name != selfName && trimmed.contains("\(h.name)(") {
            return h
        }
        return nil
    }

    private static func inferHandlerParams(sigLine: String, nodes: [LogicFlowNode]) -> [LogicParamSpec] {
        var params: [LogicParamSpec] = []
        if let inside = capture(#"\(([^)]*)\)"#, in: sigLine) {
            for rawPart in inside.split(separator: ",") {
                let clean = rawPart.trimmingCharacters(in: .whitespaces)
                if clean.isEmpty || clean == "ctx" { continue }
                let pieces = clean.split(separator: ":", maxSplits: 1)
                let pname = String(pieces[0]).trimmingCharacters(in: .whitespaces)
                let typeHint = pieces.count > 1 ? String(pieces[1]).trimmingCharacters(in: .whitespaces) : nil
                let sample = pname == "message" ? #"{"from":"alice@example.com","to":"inbox@example.com"}"# : (pname == "env" ? #"{"ALLOWLIST_KV":"ready"}"# : "true")
                params.append(LogicParamSpec(name: pname, typeHint: typeHint, defaultSample: sample))
            }
        }
        var inferredCount = 0
        for n in nodes where n.role == .decision {
            guard let cond = n.conditionExpr else { continue }
            let parts = cond.components(separatedBy: "&&").flatMap { $0.components(separatedBy: "||") }
            for part in parts {
                let ids = matches(#"!?\s*([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)"#, in: part)
                for id in ids {
                    let clean = id.trimmingCharacters(in: .whitespaces)
                    if ["true", "false", "null", "nil", "undefined", "None", "return", "typeof", "in"].contains(clean) { continue }
                    if !params.contains(where: { $0.name == clean }) {
                        params.append(LogicParamSpec(name: clean, typeHint: "inferred", defaultSample: "true"))
                        inferredCount += 1
                        if inferredCount >= 4 { break }
                    }
                }
                if inferredCount >= 4 { break }
            }
            if inferredCount >= 4 { break }
        }
        return params
    }

    // MARK: - Workspace Endpoints & Impacted Journeys

    public static func listWorkspaceEndpoints(projectPaths: [String]) -> [WorkspaceEndpointEntry] {
        var entries: [WorkspaceEndpointEntry] = []
        var seen = Set<String>()
        for path in projectPaths {
            let repoURL = URL(fileURLWithPath: path)
            let repoName = repoURL.lastPathComponent
            let internals = extractElementInternals(at: repoURL, elementName: repoName, scopePath: nil)
            let zone = internals.zone ?? .local
            for h in internals.handlers {
                let key = "\(path)::\(h.id)"
                guard seen.insert(key).inserted else { continue }
                let route: String?
                if h.name.contains("(") && h.name.contains("/") {
                    route = capture(#"\(([^)]+)\)"#, in: h.name)
                } else if h.name.hasPrefix("/") {
                    route = h.name
                } else {
                    route = nil
                }
                entries.append(WorkspaceEndpointEntry(
                    repoPath: path,
                    repoName: repoName,
                    elementName: repoName,
                    handlerId: h.id,
                    handlerName: h.name,
                    triggerKind: h.triggerKind,
                    routeOrChannel: route,
                    filePath: h.filePath,
                    lineStart: h.lineStart,
                    zone: zone,
                    summary: h.summary
                ))
            }
        }
        return entries.sorted {
            let p0 = triggerPriority($0.triggerKind)
            let p1 = triggerPriority($1.triggerKind)
            if p0 != p1 { return p0 < p1 }
            if $0.repoName != $1.repoName { return $0.repoName < $1.repoName }
            return $0.handlerName < $1.handlerName
        }
    }

    public static func listImpactedJourneys(projectPaths: [String], diffScope: String) -> [ImpactedJourneySummary] {
        var summaries: [ImpactedJourneySummary] = []
        let scope = diffScope.lowercased()

        for path in projectPaths {
            let repoURL = URL(fileURLWithPath: path)
            let repoName = repoURL.lastPathComponent
            let fileHunks = localDiffFileLineHunks(at: repoURL, scope: scope)
            guard !fileHunks.isEmpty else { continue }

            let internals = extractElementInternals(at: repoURL, elementName: repoName, scopePath: nil)
            let zone = internals.zone ?? .local

            for h in internals.handlers {
                guard let flow = try? extractHandlerLogicFlow(at: repoURL, elementName: repoName, handlerId: h.id) else {
                    continue
                }
                let directHunks = fileHunks[normalizeRelPath(h.filePath)] ?? []
                var hits: [ModifiedLogicNodeHit] = []
                var changedFiles = Set<String>()
                var totalAdded = 0
                var totalRemoved = 0

                // Direct hunk overlap against L2 nodes
                for node in flow.nodes {
                    guard let nStart = node.lineStart else { continue }
                    let nEnd = node.lineEnd ?? nStart
                    for hunk in directHunks {
                        let hEnd = hunk.newStart + max(0, hunk.newLines - 1)
                        if max(nStart, hunk.newStart) <= min(nEnd, max(hEnd, hunk.newStart)) {
                            hits.append(ModifiedLogicNodeHit(
                                nodeId: node.id,
                                nodeLabel: node.label,
                                role: node.role.rawValue,
                                state: hunk.oldLines == 0 ? "added" : "modified",
                                addedLines: hunk.added,
                                removedLines: hunk.removed,
                                patchSnippet: hunk.previewPatch,
                                attribution: "direct"
                            ))
                            changedFiles.insert(normalizeRelPath(h.filePath))
                            totalAdded += hunk.added
                            totalRemoved += hunk.removed
                            break
                        }
                    }
                }

                // 1-hop imported helper attribution
                if hits.isEmpty, let content = try? String(contentsOf: repoURL.appendingPathComponent(h.filePath), encoding: .utf8) {
                    let imports = matches(#"from\s+["']([^"']+)["']"#, in: content)
                    for imp in imports {
                        let impName = imp.split(separator: "/").last.map { String($0).replacingOccurrences(of: ".js", with: "").replacingOccurrences(of: ".ts", with: "") } ?? imp
                        if let matchFile = fileHunks.keys.first(where: { $0.contains("/\(impName).") || $0.hasSuffix("/\(impName).swift") || $0.hasSuffix("/\(impName).rs") }),
                           let helperHunks = fileHunks[matchFile],
                           !helperHunks.isEmpty {
                            let addedSum = helperHunks.reduce(0) { $0 + $1.added }
                            let remSum = helperHunks.reduce(0) { $0 + $1.removed }
                            if let targetNode = flow.nodes.first(where: { $0.role == .step || $0.role == .io }) ?? flow.nodes.first {
                                hits.append(ModifiedLogicNodeHit(
                                    nodeId: targetNode.id,
                                    nodeLabel: targetNode.label,
                                    role: targetNode.role.rawValue,
                                    state: "modified",
                                    addedLines: addedSum,
                                    removedLines: remSum,
                                    patchSnippet: helperHunks.first?.previewPatch ?? "",
                                    attribution: "imported-helper"
                                ))
                                changedFiles.insert(matchFile)
                                totalAdded += addedSum
                                totalRemoved += remSum
                            }
                            break
                        }
                    }
                }

                guard !hits.isEmpty else { continue }
                let targetNodeIds = Set(hits.map { $0.nodeId })
                let branches = solveBranchesToTargets(flow: flow, targetIds: targetNodeIds)
                let downstreamBindings = Array(Set(
                    flow.nodes.filter { targetNodeIds.contains($0.id) }.flatMap { $0.bindings }
                )).sorted()

                let hasErrorHit = hits.contains { $0.role == LogicNodeRole.error.rawValue }
                let variant = hasErrorHit ? "error-path" : "happy-path"

                summaries.append(ImpactedJourneySummary(
                    id: "imp:\(scope):\(repoName):\(h.id)",
                    title: "\(repoName) · \(h.name)",
                    diffScope: scope,
                    repoPath: path,
                    elementName: repoName,
                    handlerId: h.id,
                    triggerKind: h.triggerKind,
                    zone: zone,
                    changedFiles: Array(changedFiles).sorted(),
                    totalAdded: totalAdded,
                    totalRemoved: totalRemoved,
                    modifiedNodes: hits,
                    precomputedBranchChoices: branches,
                    downstreamBindingsAfterEdit: downstreamBindings,
                    scenarioVariant: variant
                ))
            }
        }
        return summaries
    }

    private static func solveBranchesToTargets(flow: LogicFlowGraph, targetIds: Set<String>) -> [String: String] {
        guard !targetIds.isEmpty, let startId = flow.nodes.first?.id else { return [:] }
        var outgoing: [String: [LogicFlowEdge]] = [:]
        for e in flow.edges { outgoing[e.from, default: []].append(e) }
        var choices: [String: String] = [:]
        var visited = Set<String>()

        func dfs(_ current: String) -> Bool {
            if targetIds.contains(current) { return true }
            if !visited.insert(current).inserted { return false }
            let outs = outgoing[current] ?? []
            for edge in outs {
                if dfs(edge.to) {
                    if outs.count > 1 {
                        choices[current] = edge.id
                    }
                    return true
                }
            }
            return false
        }
        _ = dfs(startId)
        return choices
    }

    /// Local unified diff hunk parser so Track B compiles independently of Track A's `GitWorktreeReader` additions.
    private static func localDiffFileLineHunks(at repoURL: URL, scope: String) -> [String: [ModifiedLineHunk]] {
        let args: [String]
        switch scope {
        case "head":
            args = ["diff", "-U0", "HEAD~1", "HEAD"]
        case "branch":
            let base = GitWorktreeReader.runGit(at: repoURL, args: ["merge-base", "HEAD", "main"])?.trimmingCharacters(in: .whitespacesAndNewlines)
                ?? GitWorktreeReader.runGit(at: repoURL, args: ["merge-base", "HEAD", "master"])?.trimmingCharacters(in: .whitespacesAndNewlines)
                ?? "HEAD~1"
            args = ["diff", "-U0", base, "HEAD"]
        default:
            args = ["diff", "-U0", "HEAD"]
        }
        guard let raw = GitWorktreeReader.runGit(at: repoURL, args: args) else { return [:] }
        var result: [String: [ModifiedLineHunk]] = [:]
        var currentFile: String?
        var curOldStart = 0, curOldLines = 0, curNewStart = 0, curNewLines = 0
        var curAdded = 0, curRemoved = 0
        var curLines: [String] = []

        func flushHunk() {
            guard let f = currentFile, !curLines.isEmpty else { return }
            result[f, default: []].append(ModifiedLineHunk(
                oldStart: curOldStart,
                oldLines: curOldLines,
                newStart: curNewStart,
                newLines: curNewLines,
                added: curAdded,
                removed: curRemoved,
                previewPatch: curLines.prefix(8).joined(separator: "\n")
            ))
            curLines.removeAll()
            curAdded = 0
            curRemoved = 0
        }

        for line in raw.components(separatedBy: "\n") {
            if line.hasPrefix("+++ b/") {
                flushHunk()
                currentFile = normalizeRelPath(String(line.dropFirst(6)))
                continue
            }
            if line.hasPrefix("@@ ") {
                flushHunk()
                if let oS = capture(#"-([0-9]+)"#, in: line) { curOldStart = Int(oS) ?? 0 }
                if let oL = capture(#"-[0-9]+,([0-9]+)"#, in: line) { curOldLines = Int(oL) ?? 1 } else { curOldLines = 1 }
                if let nS = capture(#"\+([0-9]+)"#, in: line) { curNewStart = Int(nS) ?? 0 }
                if let nL = capture(#"\+[0-9]+,([0-9]+)"#, in: line) { curNewLines = Int(nL) ?? 1 } else { curNewLines = 1 }
                continue
            }
            guard currentFile != nil else { continue }
            if line.hasPrefix("+") && !line.hasPrefix("+++") {
                curAdded += 1
                curLines.append(line)
            } else if line.hasPrefix("-") && !line.hasPrefix("---") {
                curRemoved += 1
                curLines.append(line)
            }
        }
        flushHunk()
        return result
    }

    private static func findAiFlowDoc(repoRoot: URL, elementName: String) -> String? {
        let slug = slugIdentifier(elementName)
        let rel = "docs/flows/\(slug).md"
        return FileManager.default.fileExists(atPath: repoRoot.appendingPathComponent(rel).path) ? rel : nil
    }

    private static func extractSnippet(_ content: String, start: Int, end: Int) -> String {
        let lines = content.components(separatedBy: "\n")
        let lo = max(1, start)
        let hi = min(lines.count, max(lo, end))
        return (lo...hi).map { ln in
            String(format: "%4d | %@", ln, lines[ln - 1])
        }.joined(separator: "\n")
    }

    private static func truncateLabel(_ s: String, max: Int) -> String {
        if s.count <= max { return s }
        return String(s.prefix(max - 1)) + "…"
    }

    private static func capture(_ pattern: String, group: Int = 1, in text: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = text as NSString
        guard let m = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else { return nil }
        for g in group..<m.numberOfRanges {
            let r = m.range(at: g)
            if r.location != NSNotFound {
                return ns.substring(with: r).trimmingCharacters(in: .whitespaces)
            }
        }
        return nil
    }

    private static func matches(_ pattern: String, in text: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return [] }
        let ns = text as NSString
        return regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).compactMap { m in
            guard m.numberOfRanges > 1, m.range(at: 1).location != NSNotFound else { return nil }
            return ns.substring(with: m.range(at: 1))
        }
    }
}
