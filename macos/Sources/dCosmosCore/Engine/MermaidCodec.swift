import Foundation

public struct ParsedSyncDirective: Equatable {
    public let id: String
    public let lens: DiagramLens
    public let scope: String?
}

public struct ParsedMermaidTopologyNode: Equatable {
    public let id: String
    public let label: String
    public let shape: String
    public let subgraphId: String?
}

public struct ParsedMermaidTopologyEdge: Equatable {
    public let from: String
    public let to: String
    public let label: String?
}

public struct ParsedMermaidSubgraph: Equatable {
    public let id: String
    public let label: String
}

public struct ParsedMermaidTopology {
    public let subgraphs: [ParsedMermaidSubgraph]
    public let zones: [String: (kind: ExecutionZone, label: String)]
    public let icons: [String: ServiceIconKind]
    public let nodes: [ParsedMermaidTopologyNode]
    public let edges: [ParsedMermaidTopologyEdge]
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

    public static func parseTopology(from mermaidBlock: String) -> ParsedMermaidTopology {
        let zones = SystemTopology.parseZoneDirectives(in: mermaidBlock)
        let icons = SystemTopology.parseIconDirectives(in: mermaidBlock)
        var subgraphs: [ParsedMermaidSubgraph] = []
        var subgraphStack: [String] = []
        var nodeMap: [String: ParsedMermaidTopologyNode] = [:]
        var nodeOrder: [String] = []
        var edges: [ParsedMermaidTopologyEdge] = []

        func ensureNode(id: String, label: String? = nil, shape: String = "[]") {
            let cleanId = id.trimmingCharacters(in: .whitespaces)
            guard !cleanId.isEmpty else { return }
            if nodeMap[cleanId] == nil {
                nodeMap[cleanId] = ParsedMermaidTopologyNode(
                    id: cleanId,
                    label: label ?? cleanId,
                    shape: shape,
                    subgraphId: subgraphStack.last
                )
                nodeOrder.append(cleanId)
            } else if let label, !label.isEmpty, nodeMap[cleanId]?.label == cleanId {
                nodeMap[cleanId] = ParsedMermaidTopologyNode(
                    id: cleanId,
                    label: label,
                    shape: shape,
                    subgraphId: nodeMap[cleanId]?.subgraphId ?? subgraphStack.last
                )
            }
        }

        for rawLine in mermaidBlock.components(separatedBy: "\n") {
            let trimmed = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty || trimmed.hasPrefix("%%") || trimmed.hasPrefix("flowchart") || trimmed.hasPrefix("graph ") || trimmed.hasPrefix("classDef") || trimmed.hasPrefix("style ") {
                continue
            }
            if trimmed.hasPrefix("subgraph ") {
                let rest = String(trimmed.dropFirst("subgraph ".count)).trimmingCharacters(in: .whitespaces)
                if let br = rest.firstIndex(of: "[") {
                    let sgId = String(rest[..<br]).trimmingCharacters(in: .whitespaces)
                    let sgLbl = String(rest[br...]).trimmingCharacters(in: CharacterSet(charactersIn: "[]\"' "))
                    subgraphs.append(ParsedMermaidSubgraph(id: sgId, label: sgLbl.isEmpty ? sgId : sgLbl))
                    subgraphStack.append(sgId)
                } else {
                    let sgId = slugIdentifier(rest)
                    subgraphs.append(ParsedMermaidSubgraph(id: sgId, label: rest.trimmingCharacters(in: CharacterSet(charactersIn: "\"'"))))
                    subgraphStack.append(sgId)
                }
                continue
            }
            if trimmed == "end" {
                if !subgraphStack.isEmpty { subgraphStack.removeLast() }
                continue
            }

            // Edge lines: A -->|label| B or A --> B or A -.-> B
            if let edgeMatch = parseEdgeLine(trimmed) {
                ensureNode(id: edgeMatch.lhsId, label: edgeMatch.lhsLabel, shape: edgeMatch.lhsShape)
                ensureNode(id: edgeMatch.rhsId, label: edgeMatch.rhsLabel, shape: edgeMatch.rhsShape)
                edges.append(ParsedMermaidTopologyEdge(from: edgeMatch.lhsId, to: edgeMatch.rhsId, label: edgeMatch.edgeLabel))
                continue
            }

            // Standalone node declaration: id["Label"] or id[("DB")]
            if let parsed = parseNodeToken(trimmed) {
                ensureNode(id: parsed.id, label: parsed.label, shape: parsed.shape)
            }
        }

        let nodes = nodeOrder.compactMap { nodeMap[$0] }
        return ParsedMermaidTopology(subgraphs: subgraphs, zones: zones, icons: icons, nodes: nodes, edges: edges)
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
        let bg = darkMode ? "#0C111D" : "#F8FAFC"
        let card = darkMode ? "#151D30" : "#FFFFFF"
        let text = darkMode ? "#F1F5F9" : "#0F172A"
        let subText = darkMode ? "#94A3B8" : "#475569"
        let accent = darkMode ? "#6366F1" : "#4F46E5"
        let maxX = max(640.0, (graph.nodes.map { $0.x + $0.width + 64 }.max() ?? 640))
        let maxY = max(320.0, (graph.nodes.map { $0.y + $0.height + 64 }.max() ?? 320))
        var out = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 \(Int(maxX)) \(Int(maxY))\" width=\"\(Int(maxX))\" height=\"\(Int(maxY))\">\n"
        out += "<rect width=\"100%\" height=\"100%\" fill=\"\(bg)\" rx=\"12\"/>\n"
        for e in graph.edges where e.points.count >= 2 {
            let pts = e.points.map { "\($0[0]),\($0[1])" }.joined(separator: " ")
            out += "<polyline points=\"\(pts)\" fill=\"none\" stroke=\"\(accent)\" stroke-opacity=\"0.55\" stroke-width=\"1.6\"/>\n"
        }
        for n in graph.nodes {
            out += "<rect x=\"\(n.x)\" y=\"\(n.y)\" width=\"\(n.width)\" height=\"\(n.height)\" rx=\"8\" fill=\"\(card)\" stroke=\"\(accent)\" stroke-width=\"1.6\"/>\n"
            out += "<text x=\"\(n.x + 14)\" y=\"\(n.y + 26)\" fill=\"\(text)\" font-size=\"13\" font-weight=\"600\" font-family=\"-apple-system, sans-serif\">\(escapeXml(n.label))</text>\n"
            if let sub = n.subtitle {
                out += "<text x=\"\(n.x + 14)\" y=\"\(n.y + 46)\" fill=\"\(subText)\" font-size=\"10.5\" font-family=\"ui-monospace, monospace\">\(escapeXml(sub))</text>\n"
            }
        }
        out += "</svg>\n"
        return out
    }

    // MARK: - Private Parsing Helpers

    private static func escapeXml(_ raw: String) -> String {
        raw.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }

    private static func parseAttrs(_ raw: String) -> [String: String] {
        var result: [String: String] = [:]
        let pattern = #"([A-Za-z0-9_-]+)\s*=\s*"([^"]*)""#
        if let regex = try? NSRegularExpression(pattern: pattern) {
            let ns = raw as NSString
            for m in regex.matches(in: raw, range: NSRange(location: 0, length: ns.length)) {
                result[ns.substring(with: m.range(at: 1))] = ns.substring(with: m.range(at: 2))
            }
        }
        return result
    }

    private static func parseEdgeLine(_ line: String) -> (lhsId: String, lhsLabel: String?, lhsShape: String, rhsId: String, rhsLabel: String?, rhsShape: String, edgeLabel: String?)? {
        let pattern = #"^(.+?)\s*(?:-->|==>|-.->|--)\s*(?:\|([^|]+)\|)?\s*(.+)$"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        let ns = line as NSString
        guard let m = regex.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) else { return nil }
        let lhsRaw = ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespaces)
        let edgeLabel = m.range(at: 2).location != NSNotFound ? ns.substring(with: m.range(at: 2)).trimmingCharacters(in: .whitespaces) : nil
        let rhsRaw = ns.substring(with: m.range(at: 3)).trimmingCharacters(in: .whitespaces)
        let lhs = parseNodeToken(lhsRaw) ?? (id: slugIdentifier(lhsRaw), label: nil, shape: "[]")
        let rhs = parseNodeToken(rhsRaw) ?? (id: slugIdentifier(rhsRaw), label: nil, shape: "[]")
        return (lhs.id, lhs.label, lhs.shape, rhs.id, rhs.label, rhs.shape, edgeLabel)
    }

    private static func parseNodeToken(_ token: String) -> (id: String, label: String?, shape: String)? {
        let t = token.trimmingCharacters(in: .whitespaces)
        let patterns: [(String, String)] = [
            (#"^([A-Za-z0-9_-]+)\[\("([^"]*)"\)\]"#, "[("),
            (#"^([A-Za-z0-9_-]+)\(\["([^"]*)"\]\)"#, "(["),
            (#"^([A-Za-z0-9_-]+)\["([^"]*)"\]"#, "["),
            (#"^([A-Za-z0-9_-]+)\("([^"]*)"\)"#, "("),
            (#"^([A-Za-z0-9_-]+)\{"([^"]*)"\}"#, "{"),
            (#"^([A-Za-z0-9_-]+)\[([^\]]+)\]"#, "["),
            (#"^([A-Za-z0-9_-]+)$"#, "[]"),
        ]
        for (pat, shape) in patterns {
            if let regex = try? NSRegularExpression(pattern: pat),
               let m = regex.firstMatch(in: t, range: NSRange(location: 0, length: (t as NSString).length)) {
                let ns = t as NSString
                let id = ns.substring(with: m.range(at: 1))
                let lbl = m.numberOfRanges > 2 && m.range(at: 2).location != NSNotFound ? ns.substring(with: m.range(at: 2)) : nil
                return (id, lbl, shape)
            }
        }
        return nil
    }
}
