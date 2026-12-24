import Foundation

public struct ParsedSyncDirective {
    public let id: String
    public let lens: DiagramLens
    public let scope: String?
}

/// Pure-Swift bidirectional Mermaid + `%% @dcosmos-*` codec (zero external deps).
public enum MermaidCodec {
    public static func parseSyncDirective(_ line: String) -> ParsedSyncDirective? {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard trimmed.hasPrefix("%%") else { return nil }
        let afterComment = trimmed.dropFirst(2).trimmingCharacters(in: .whitespaces)
        guard afterComment.hasPrefix("@dcosmos-sync") else { return nil }
        let attrs = parseAttrs(String(afterComment.dropFirst("@dcosmos-sync".count)))
        let id = attrs["id"] ?? "default"
        let lens = attrs["lens"].flatMap { DiagramLens.fromDirective($0) } ?? .c4Container
        return ParsedSyncDirective(id: id, lens: lens, scope: attrs["scope"])
    }

    public static func emitMermaid(graph: BlueprintGraph, syncId: String) -> String {
        var lines: [String] = []
        let scopeAttr = graph.scope.map { " scope=\"\($0)\"" } ?? ""
        lines.append("flowchart LR")
        lines.append("    %% @dcosmos-sync id=\"\(syncId)\" lens=\"\(graph.lens.directiveName)\"\(scopeAttr)")
        let sortedNodes = graph.nodes.sorted { $0.id < $1.id }
        for n in sortedNodes {
            let safe = n.label.replacingOccurrences(of: "\"", with: "'")
            switch n.kind {
            case .dbTable:
                lines.append("    \(n.id)[(\"\(safe)\")]")
            case .stateNode:
                lines.append("    \(n.id){\"\(safe)\"}")
            case .container, .actor:
                lines.append("    \(n.id)(\"\(safe)\")")
            default:
                lines.append("    \(n.id)[\"\(safe)\"]")
            }
        }
        let sortedEdges = graph.edges.sorted { $0.id < $1.id }
        for e in sortedEdges {
            if let lbl = e.label, !lbl.isEmpty {
                lines.append("    \(e.sourceId) -->|\(lbl)| \(e.targetId)")
            } else {
                lines.append("    \(e.sourceId) --> \(e.targetId)")
            }
        }
        for n in sortedNodes {
            let pathAttr = n.boundPaths.first.map { " path=\"\($0)\"" } ?? ""
            let anchor = (n.x != 0 || n.y != 0 || n.pinned)
                ? String(format: " anchor=\"%.1f,%.1f\" pinned=\"%@\"", n.x, n.y, n.pinned ? "true" : "false")
                : ""
            lines.append("    %% @dcosmos-bind \(n.id) kind=\"\(n.kind.directiveName)\"\(pathAttr)\(anchor)")
        }
        return lines.joined(separator: "\n")
    }

    public static func renderSVG(graph: BlueprintGraph, darkMode: Bool = true) -> String {
        let bg = darkMode ? "#0c111d" : "#f8fafc"
        let card = darkMode ? "#151d30" : "#ffffff"
        let text = darkMode ? "#f1f5f9" : "#0f172a"
        let accent = darkMode ? "#6366f1" : "#4f46e5"
        let maxX = max(640.0, (graph.nodes.map { $0.x + $0.width + 64 }.max() ?? 640))
        let maxY = max(320.0, (graph.nodes.map { $0.y + $0.height + 64 }.max() ?? 320))
        var out = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 \(Int(maxX)) \(Int(maxY))\" width=\"\(Int(maxX))\" height=\"\(Int(maxY))\">\n"
        out += "<rect width=\"100%\" height=\"100%\" fill=\"\(bg)\" rx=\"12\"/>\n"
        for n in graph.nodes {
            out += "<rect x=\"\(n.x)\" y=\"\(n.y)\" width=\"\(n.width)\" height=\"\(n.height)\" rx=\"8\" fill=\"\(card)\" stroke=\"\(accent)\" stroke-width=\"1.6\"/>\n"
            out += "<text x=\"\(n.x + 14)\" y=\"\(n.y + 26)\" fill=\"\(text)\" font-size=\"13\" font-weight=\"600\">\(n.label)</text>\n"
        }
        out += "</svg>\n"
        return out
    }

    private static func parseAttrs(_ raw: String) -> [String: String] {
        var result: [String: String] = [:]
        let pattern = #"([A-Za-z0-9_-]+)\s*=\s*"([^"]*)""#
        if let regex = try? NSRegularExpression(pattern: pattern) {
            let ns = raw as NSString
            for m in regex.matches(in: raw, range: NSRange(location: 0, length: ns.length)) {
                let k = ns.substring(with: m.range(at: 1))
                let v = ns.substring(with: m.range(at: 2))
                result[k] = v
            }
        }
        return result
    }
}
