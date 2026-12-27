import Foundation

/// Full JSON-RPC 2.0 MCP stdio server matching Windows `dcosmos-mcp` (9 tools).
public struct McpStdioServer {
    public static func handleRequest(repoURL: URL, rawJSON: String) -> String? {
        guard let data = rawJSON.data(using: .utf8),
              let req = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = req["id"] else { return nil }
        let method = req["method"] as? String ?? ""
        let params = req["params"] as? [String: Any] ?? [:]

        let result: [String: Any]
        switch method {
        case "initialize":
            result = [
                "protocolVersion": "2024-11-05",
                "serverInfo": ["name": "dcosmos-mcp", "version": "0.3.0"],
                "capabilities": ["tools": [String: Any]()]
            ]
        case "tools/list":
            result = [
                "tools": [
                    ["name": "get_system_blueprint", "description": "Returns a compact Mermaid architecture blueprint and node-to-path index.", "inputSchema": ["type": "object", "properties": ["lens": ["type": "string"], "scope": ["type": "string"]]]],
                    ["name": "get_blast_radius", "description": "Returns affected modules and docs for a list of repo-relative file paths.", "inputSchema": ["type": "object", "required": ["paths"], "properties": ["paths": ["type": "array", "items": ["type": "string"]]]]],
                    ["name": "report_agent_focus", "description": "Broadcasts active coding agent focus so the dCosmos canvas highlights touched subsystems live.", "inputSchema": ["type": "object", "required": ["agentName", "taskSummary", "targetPaths"], "properties": ["agentName": ["type": "string"], "taskSummary": ["type": "string"], "targetPaths": ["type": "array", "items": ["type": "string"]]]]],
                    ["name": "sync_managed_docs", "description": "Surgically syncs %% @dcosmos-sync Mermaid blocks across Markdown and Astro Starlight MDX files.", "inputSchema": ["type": "object", "properties": ["dryRun": ["type": "boolean"]]]],
                    ["name": "get_system_map", "description": "Reads the high-level cross-project architecture Markdown file (docs/architecture.md or custom relPath).", "inputSchema": ["type": "object", "properties": ["relPath": ["type": "string"]]]],
                    ["name": "upsert_system_map", "description": "Creates or updates the high-level cross-project Mermaid architecture block in docs/architecture.md (preserving surrounding prose).", "inputSchema": ["type": "object", "required": ["mermaid"], "properties": ["relPath": ["type": "string"], "title": ["type": "string"], "mermaid": ["type": "string"], "summary": ["type": "string"]]]],
                    ["name": "query_system_context", "description": "Zero-scan read of execution zone, runtime bindings, handler logic flow, and saved .dcosmos/notes memories.", "inputSchema": ["type": "object", "properties": ["element": ["type": "string"], "handlerId": ["type": "string"], "depth": ["type": "string"], "includeMemories": ["type": "boolean"]]]],
                    ["name": "search_system", "description": "Fast ranked search across cached services, handlers, runtime bindings (KV/D1/Queue/env), tables, symbols, and screen memory notes.", "inputSchema": ["type": "object", "required": ["query"], "properties": ["query": ["type": "string"], "kind": ["type": "string"], "limit": ["type": "integer"]]]],
                    ["name": "get_architecture_drift_since_commit", "description": "Checks current Git HEAD and dirty files against anchoredCommit in docs/architecture.md and .dcosmos/notes/*.md.", "inputSchema": ["type": "object", "properties": ["relPath": ["type": "string"]]]],
                ]
            ]
        case "tools/call":
            let tool = params["name"] as? String ?? ""
            let args = params["arguments"] as? [String: Any] ?? [:]
            result = executeTool(repoURL: repoURL, tool: tool, args: args)
        default:
            result = ["ok": true]
        }

        let resp: [String: Any] = ["jsonrpc": "2.0", "id": id, "result": result]
        guard let out = try? JSONSerialization.data(withJSONObject: resp) else { return nil }
        return String(data: out, encoding: .utf8)
    }

    private static func executeTool(repoURL: URL, tool: String, args: [String: Any]) -> [String: Any] {
        switch tool {
        case "get_system_blueprint":
            let lens = (args["lens"] as? String).flatMap { DiagramLens.fromDirective($0) } ?? .c4Container
            let scope = args["scope"] as? String
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            var graph = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: scan.facts, lens: lens, scope: scope)
            BlueprintLayoutEngine.layout(graph: &graph)
            let mermaid = MermaidCodec.emitMermaid(graph: graph, syncId: "mcp-blueprint")
            return ["content": [["type": "text", "text": mermaid]]]

        case "get_blast_radius":
            let paths = args["paths"] as? [String] ?? []
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            let graph = PolyglotExtractor.buildBlueprintGraph(repoRoot: repoURL.path, facts: scan.facts, lens: .c4Component)
            let touched = graph.nodes.filter { n in n.boundPaths.contains { bp in paths.contains { bp.contains($0) } } }.map { $0.id }
            let dependents = graph.edges.filter { touched.contains($0.targetId) }.map { $0.sourceId }
            let docs = DocsEngine.scanDocs(at: repoURL, facts: scan.facts)
                .filter { !$0.managedBlocks.isEmpty || !$0.brokenRefs.isEmpty }
                .map { $0.relPath }
            let payload: [String: Any] = ["touchedNodes": touched, "upstreamDependents": dependents, "docsToReview": docs]
            return ["content": [["type": "text", "text": prettyJSON(payload)]]]

        case "report_agent_focus":
            let agentName = args["agentName"] as? String ?? "Coding Agent"
            let task = args["taskSummary"] as? String ?? "Editing codebase"
            let paths = args["targetPaths"] as? [String] ?? []
            let rec = AgentIntentRecord(agentId: "mcp:\(slugIdentifier(agentName))", agentName: agentName, taskSummary: task, targetPaths: paths)
            GitWorktreeReader.appendAgentIntent(at: repoURL, record: rec)
            return ["content": [["type": "text", "text": "Focused \(agentName) on \(paths.count) path(s)"]]]

        case "sync_managed_docs":
            let dryRun = (args["dryRun"] as? Bool) ?? true
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: repoURL)
            let docs = DocsEngine.scanDocs(at: repoURL, facts: scan.facts)
            var updated = 0
            if !dryRun {
                for d in docs where d.managedBlockCount > 0 {
                    updated += DocsEngine.applyDocSync(at: repoURL, docRelPath: d.relPath, facts: scan.facts)
                }
            }
            return ["content": [["type": "text", "text": "dryRun=\(dryRun), updatedBlocks=\(updated)"]]]

        case "get_system_map":
            let rel = args["relPath"] as? String ?? "docs/architecture.md"
            let url = repoURL.appendingPathComponent(rel)
            if let text = try? String(contentsOf: url, encoding: .utf8) {
                return ["content": [["type": "text", "text": text]]]
            }
            return ["content": [["type": "text", "text": "No system map found at \(rel). Use upsert_system_map to create one."]]]

        case "upsert_system_map":
            let rel = args["relPath"] as? String ?? "docs/architecture.md"
            let title = args["title"] as? String ?? "System Architecture Map"
            let summary = args["summary"] as? String ?? "High-level cross-project architecture maintained by humans and AI agents via dcosmos-mcp."
            let mermaid = (args["mermaid"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !mermaid.isEmpty else {
                return ["isError": true, "content": [["type": "text", "text": "mermaid argument must not be empty"]]]
            }
            let target = repoURL.appendingPathComponent(rel)
            try? FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            let updatedBody: String
            if let existing = try? String(contentsOf: target, encoding: .utf8),
               let startRange = existing.range(of: "```mermaid") {
                let afterOpen = startRange.upperBound
                if let endRange = existing[afterOpen...].range(of: "```") {
                    updatedBody = String(existing[..<afterOpen]) + "\n" + mermaid + "\n" + String(existing[endRange.lowerBound...])
                } else {
                    updatedBody = existing + "\n\n```mermaid\n\(mermaid)\n```\n"
                }
            } else {
                updatedBody = "---\ntitle: \(title)\ntype: system-map\n---\n\n# \(title)\n\n\(summary)\n\n## Cross-Project Topology\n\n```mermaid\n%% @dcosmos-sync id=\"system-map\" lens=\"c4-context\"\n\(mermaid)\n```\n"
            }
            do {
                try updatedBody.write(to: target, atomically: true, encoding: .utf8)
                return ["content": [["type": "text", "text": "Updated system map at \(rel)"]]]
            } catch {
                return ["isError": true, "content": [["type": "text", "text": "Failed to write \(rel): \(error.localizedDescription)"]]]
            }

        case "query_system_context":
            let defaultEl = repoURL.lastPathComponent
            let rawEl = (args["element"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
            let element = (rawEl?.isEmpty == false) ? rawEl! : defaultEl
            let handlerId = args["handlerId"] as? String
            let depth = (args["depth"] as? String) ?? (handlerId != nil ? "logic" : "internals")
            let includeMemories = (args["includeMemories"] as? Bool) ?? true

            let internals = LogicFlowExtractor.extractElementInternals(at: repoURL, elementName: element)
            var logicDict: Any = NSNull()
            if depth == "logic" {
                let targetId = handlerId ?? internals.handlers.first?.id
                if let tid = targetId,
                   let lg = try? LogicFlowExtractor.extractHandlerLogicFlow(at: repoURL, elementName: element, handlerId: tid),
                   let data = try? JSONEncoder().encode(lg),
                   let obj = try? JSONSerialization.jsonObject(with: data) {
                    logicDict = obj
                }
            }
            var memories: [[String: Any]] = []
            if includeMemories {
                let notesDir = repoURL.appendingPathComponent(".dcosmos/notes")
                if let items = try? FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: nil) {
                    for url in items.prefix(8) where url.pathExtension.lowercased() == "md" {
                        if let raw = try? String(contentsOf: url, encoding: .utf8) {
                            memories.append(["relPath": ".dcosmos/notes/\(url.lastPathComponent)", "preview": String(raw.prefix(1200))])
                        }
                    }
                }
            }
            let enc = JSONEncoder()
            let bindingsObj = (try? JSONSerialization.jsonObject(with: enc.encode(internals.bindings))) ?? []
            let handlersObj = (try? JSONSerialization.jsonObject(with: enc.encode(internals.handlers))) ?? []
            let payload: [String: Any] = [
                "element": element,
                "depth": depth,
                "headCommit": GitWorktreeReader.resolveHeadOidFast(at: repoURL) as Any,
                "zone": internals.zone?.rawValue as Any,
                "runtimeKind": internals.runtimeKind,
                "bindings": bindingsObj,
                "handlers": handlersObj,
                "logicFlow": logicDict,
                "memories": memories
            ]
            return ["content": [["type": "text", "text": prettyJSON(payload)]]]

        case "search_system":
            let query = args["query"] as? String ?? ""
            let kind = args["kind"] as? String
            let limit = args["limit"] as? Int ?? 20
            let hits = SystemSearchEngine.searchRepo(at: repoURL, query: query, kindFilter: kind, limit: limit)
            let jsonText: String
            if let data = try? JSONEncoder().encode(hits),
               let str = String(data: data, encoding: .utf8) {
                jsonText = str
            } else {
                jsonText = "[]"
            }
            return ["content": [["type": "text", "text": jsonText]]]

        case "get_architecture_drift_since_commit":
            let drift = SystemDigestAndNotes.getWorkspaceCommitDrift(projectPaths: [repoURL.path], archRepoURL: repoURL)
            if let data = try? JSONEncoder().encode(drift),
               let str = String(data: data, encoding: .utf8) {
                return ["content": [["type": "text", "text": str]]]
            }
            return ["content": [["type": "text", "text": "{}"]]]

        default:
            return ["isError": true, "content": [["type": "text", "text": "Unknown tool: \(tool)"]]]
        }
    }

    public static func run(repoURL: URL) {
        while let line = readLine() {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            if let resp = handleRequest(repoURL: repoURL, rawJSON: trimmed) {
                print(resp)
                fflush(stdout)
            }
        }
    }

    private static func prettyJSON(_ obj: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys]),
              let str = String(data: data, encoding: .utf8) else { return "{}" }
        return str
    }
}
