import Foundation

public struct McpStdioServer {
    public static func run(repoURL: URL) {
        while let line = readLine() {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            guard let data = trimmed.data(using: .utf8),
                  let req = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let id = req["id"] else { continue }
            let method = req["method"] as? String ?? ""
            var result: [String: Any] = ["ok": true]

            if method == "initialize" {
                result = [
                    "protocolVersion": "2024-11-05",
                    "serverInfo": ["name": "dCosmos-mcp", "version": "0.1.0"],
                    "capabilities": ["tools": [String: Any]()]
                ]
            } else if method == "tools/list" {
                result = [
                    "tools": [
                        ["name": "get_system_blueprint", "description": "Returns Mermaid blueprint for repo"],
                        ["name": "report_agent_focus", "description": "Broadcasts active agent intent"]
                    ]
                ]
            } else if method == "tools/call",
                      let params = req["params"] as? [String: Any],
                      params["name"] as? String == "get_system_blueprint" {
                let (graph, _) = PolyglotExtractor.scanWorkspace(at: repoURL)
                let mermaid = MermaidCodec.emitMermaid(graph: graph, syncId: "mcp-blueprint")
                result = ["content": [["type": "text", "text": mermaid]]]
            }

            let resp: [String: Any] = ["jsonrpc": "2.0", "id": id, "result": result]
            if let out = try? JSONSerialization.data(withJSONObject: resp),
               let text = String(data: out, encoding: .utf8) {
                print(text)
                fflush(stdout)
            }
        }
    }
}
