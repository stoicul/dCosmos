import Foundation

public struct ParsedSyncDirective: Equatable {
    public let id: String
    public let lens: DiagramLens
    public let scope: String?
}

public struct ParsedBindDirective: Equatable {
    public let nodeId: String
    public let kind: NodeKind?
    public let path: String?
    public let x: Double?
    public let y: Double?
    public let pinned: Bool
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
    public let kind: String?

    public init(from: String, to: String, label: String?, kind: String? = nil) {
        self.from = from
        self.to = to
        self.label = label
        self.kind = kind
    }
}

public struct ParsedMermaidSubgraph: Equatable {
    public let id: String
    public let label: String
    /// The subgraph this one is written in.
    public var parentId: String? = nil
}

public struct ParsedMermaidTopology {
    public let subgraphs: [ParsedMermaidSubgraph]
    public let zones: [String: (kind: ExecutionZone, label: String)]
    public let icons: [String: ServiceIconKind]
    public let bindings: [String: ParsedBindDirective]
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

    public static func parseBindDirective(_ line: String) -> ParsedBindDirective? {
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard trimmed.hasPrefix("%%") else { return nil }
        let afterComment = trimmed.dropFirst(2).trimmingCharacters(in: .whitespaces)
        guard afterComment.hasPrefix("@dcosmos-bind") else { return nil }
        let rest = afterComment.dropFirst("@dcosmos-bind".count).trimmingCharacters(in: .whitespaces)
        let parts = rest.split(separator: " ", maxSplits: 1, omittingEmptySubsequences: true)
        guard let nodeId = parts.first.map(String.init), !nodeId.isEmpty else { return nil }
        let attrStr = parts.count > 1 ? String(parts[1]) : ""
        let attrs = parseAttrs(attrStr)
        var ax: Double?
        var ay: Double?
        if let anchor = attrs["anchor"] {
            let coords = anchor.split(separator: ",").compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
            if coords.count == 2 {
                ax = coords[0]
                ay = coords[1]
            }
        }
        return ParsedBindDirective(
            nodeId: nodeId,
            kind: attrs["kind"].flatMap { NodeKind.fromDirective($0) },
            path: attrs["path"],
            x: ax,
            y: ay,
            pinned: attrs["pinned"]?.lowercased() == "true"
        )
    }

    public static func parseTopology(from mermaidBlock: String) -> ParsedMermaidTopology {
        let zones = SystemTopology.parseZoneDirectives(in: mermaidBlock)
        let icons = SystemTopology.parseIconDirectives(in: mermaidBlock)
        var bindings: [String: ParsedBindDirective] = [:]
        var subgraphs: [ParsedMermaidSubgraph] = []
        var subgraphStack: [String] = []
        var nodeMap: [String: ParsedMermaidTopologyNode] = [:]
        var nodeOrder: [String] = []
        var edges: [ParsedMermaidTopologyEdge] = []

        let lowerHeader = mermaidBlock.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let isSequence = lowerHeader.contains("sequencediagram")
        let isEr = lowerHeader.contains("erdiagram")
        let isState = lowerHeader.contains("statediagram")
        var inErEntity = false

        func ensureNode(id: String, label: String? = nil, shape: String = "[]") {
            let cleanId = id.trimmingCharacters(in: .whitespaces)
            guard !cleanId.isEmpty else { return }
            let incomingLabel = (label?.isEmpty == false) ? label : nil
            if let existing = nodeMap[cleanId] {
                let useLabel = (existing.label == cleanId && incomingLabel != nil) ? incomingLabel! : existing.label
                let isIncomingRichShape = !shape.isEmpty && shape != "[]" && shape != "rect"
                let isExistingRichShape = !existing.shape.isEmpty && existing.shape != "[]" && existing.shape != "rect"
                let useShape = (!isExistingRichShape && isIncomingRichShape) ? shape : existing.shape
                let useSubgraph = existing.subgraphId ?? subgraphStack.last
                nodeMap[cleanId] = ParsedMermaidTopologyNode(
                    id: cleanId,
                    label: useLabel,
                    shape: useShape,
                    subgraphId: useSubgraph
                )
            } else {
                nodeMap[cleanId] = ParsedMermaidTopologyNode(
                    id: cleanId,
                    label: incomingLabel ?? cleanId,
                    shape: shape,
                    subgraphId: subgraphStack.last
                )
                nodeOrder.append(cleanId)
            }
        }

        for rawLine in mermaidBlock.components(separatedBy: "\n") {
            let trimmed = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { continue }
            if trimmed.hasPrefix("%%") {
                if let bind = parseBindDirective(trimmed) {
                    bindings[bind.nodeId] = bind
                }
                continue
            }
            let low = trimmed.lowercased()
            if low.hasPrefix("flowchart") || low.hasPrefix("graph ") || low.hasPrefix("direction ")
                || low.hasPrefix("classdef") || low.hasPrefix("class ") || low.hasPrefix("style ")
                || low.hasPrefix("linkstyle") || low.hasPrefix("click ")
                || low.hasPrefix("sequencediagram") || low.hasPrefix("erdiagram") || low.hasPrefix("statediagram")
                || low.hasPrefix("autonumber") || low.hasPrefix("note ") || low.hasPrefix("activate ") || low.hasPrefix("deactivate ") {
                continue
            }

            if isEr {
                if inErEntity {
                    if trimmed == "}" { inErEntity = false }
                    continue
                }
                if trimmed.hasSuffix("{"), let entityId = trimmed.split(whereSeparator: { $0.isWhitespace || $0 == "{" }).first.map(String.init) {
                    ensureNode(id: entityId, label: entityId, shape: "[(")
                    inErEntity = true
                    continue
                }
                if let rel = parseErRelationLine(trimmed) {
                    ensureNode(id: rel.from, label: rel.from, shape: "[(")
                    ensureNode(id: rel.to, label: rel.to, shape: "[(")
                    edges.append(ParsedMermaidTopologyEdge(from: rel.from, to: rel.to, label: rel.label, kind: "fk"))
                    continue
                }
                continue
            }

            if isSequence {
                if let part = parseSequenceParticipantLine(trimmed) {
                    ensureNode(id: part.id, label: part.label, shape: "()")
                    continue
                }
                if let msg = parseSequenceMessageLine(trimmed) {
                    ensureNode(id: msg.from, label: msg.from, shape: "()")
                    ensureNode(id: msg.to, label: msg.to, shape: "()")
                    let kind = inferEdgeKind(label: msg.label, arrow: msg.arrow)
                    edges.append(ParsedMermaidTopologyEdge(from: msg.from, to: msg.to, label: msg.label, kind: kind))
                    continue
                }
                continue
            }

            if isState {
                if let st = parseStateAliasLine(trimmed) {
                    ensureNode(id: st.id, label: st.label, shape: "([")
                    continue
                }
                if let edge = parseStateTransitionLine(trimmed) {
                    let fromId = edge.from == "[*]" ? "__start__" : edge.from
                    let toId = edge.to == "[*]" ? "__end__" : edge.to
                    ensureNode(id: fromId, label: edge.from == "[*]" ? "Start" : fromId, shape: "([")
                    ensureNode(id: toId, label: edge.to == "[*]" ? "End" : toId, shape: "([")
                    let kind = inferEdgeKind(label: edge.label, arrow: "-->")
                    edges.append(ParsedMermaidTopologyEdge(from: fromId, to: toId, label: edge.label, kind: kind))
                    continue
                }
                continue
            }

            if trimmed.hasPrefix("subgraph ") {
                let rest = String(trimmed.dropFirst("subgraph ".count)).trimmingCharacters(in: .whitespaces)
                if let br = rest.firstIndex(of: "[") {
                    let sgId = String(rest[..<br]).trimmingCharacters(in: .whitespaces)
                    let sgLbl = String(rest[br...]).trimmingCharacters(in: CharacterSet(charactersIn: "[]\"' "))
                    subgraphs.append(ParsedMermaidSubgraph(id: sgId, label: sgLbl.isEmpty ? sgId : sgLbl, parentId: subgraphStack.last))
                    subgraphStack.append(sgId)
                } else {
                    let sgId = slugIdentifier(rest)
                    subgraphs.append(ParsedMermaidSubgraph(id: sgId, label: rest.trimmingCharacters(in: CharacterSet(charactersIn: "\"'")), parentId: subgraphStack.last))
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
                let kind = inferEdgeKind(label: edgeMatch.edgeLabel, arrow: edgeMatch.arrow)
                edges.append(ParsedMermaidTopologyEdge(from: edgeMatch.lhsId, to: edgeMatch.rhsId, label: edgeMatch.edgeLabel, kind: kind))
                continue
            }

            // Standalone node declaration: id["Label"], id[('DB')], id(["Stadium"])
            if let parsed = parseNodeToken(trimmed) {
                ensureNode(id: parsed.id, label: parsed.label, shape: parsed.shape)
            }
        }

        let nodes = nodeOrder.compactMap { nodeMap[$0] }
        return ParsedMermaidTopology(subgraphs: subgraphs, zones: zones, icons: icons, bindings: bindings, nodes: nodes, edges: edges)
    }

    public static func emitMermaid(graph: BlueprintGraph, syncId: String) -> String {
        var lines: [String] = []
        let scopeAttr = graph.scope.map { " scope=\"\($0)\"" } ?? ""
        let sortedNodes = graph.nodes.sorted { $0.id < $1.id }
        let sortedEdges = graph.edges.sorted { $0.id < $1.id }

        switch graph.lens {
        case .sequence:
            lines.append("sequenceDiagram")
            lines.append("    %% @dcosmos-sync id=\"\(syncId)\" lens=\"\(graph.lens.directiveName)\"\(scopeAttr)")
            for n in sortedNodes {
                let safe = n.label.replacingOccurrences(of: "\"", with: "'")
                lines.append("    participant \(n.id) as \(safe)")
            }
            if !graph.sequenceSteps.isEmpty {
                for step in graph.sequenceSteps.sorted(by: { $0.index < $1.index }) {
                    let msg = step.message.isEmpty ? step.protocolName : step.message
                    lines.append("    \(step.fromNodeId)->>\(step.toNodeId): \(msg)")
                }
            } else {
                for e in sortedEdges {
                    let msg = (e.label?.isEmpty == false) ? e.label! : e.kind.rawValue
                    lines.append("    \(e.sourceId)->>\(e.targetId): \(msg)")
                }
            }

        case .entityRelation:
            lines.append("erDiagram")
            lines.append("    %% @dcosmos-sync id=\"\(syncId)\" lens=\"\(graph.lens.directiveName)\"\(scopeAttr)")
            for n in sortedNodes {
                let cols = graph.erColumns[n.id] ?? []
                if cols.isEmpty {
                    lines.append("    \(n.id) {")
                    lines.append("    }")
                } else {
                    lines.append("    \(n.id) {")
                    for c in cols {
                        let typeTok = c.colType.replacingOccurrences(of: " ", with: "_")
                        let tag = c.isPrimary ? " PK" : (c.isForeignKey ? " FK" : "")
                        lines.append("        \(typeTok) \(c.name)\(tag)")
                    }
                    lines.append("    }")
                }
            }
            for e in sortedEdges {
                let lbl = (e.label?.isEmpty == false) ? e.label! : "rel"
                lines.append("    \(e.sourceId) ||--o{ \(e.targetId) : \(lbl)")
            }

        case .stateMachine:
            lines.append("stateDiagram-v2")
            lines.append("    %% @dcosmos-sync id=\"\(syncId)\" lens=\"\(graph.lens.directiveName)\"\(scopeAttr)")
            for n in sortedNodes {
                let safe = n.label.replacingOccurrences(of: "\"", with: "'")
                lines.append("    state \"\(safe)\" as \(n.id)")
            }
            for e in sortedEdges {
                if let lbl = e.label, !lbl.isEmpty {
                    lines.append("    \(e.sourceId) --> \(e.targetId) : \(lbl)")
                } else {
                    lines.append("    \(e.sourceId) --> \(e.targetId)")
                }
            }

        default:
            lines.append("flowchart LR")
            lines.append("    %% @dcosmos-sync id=\"\(syncId)\" lens=\"\(graph.lens.directiveName)\"\(scopeAttr)")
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
            for e in sortedEdges {
                if let lbl = e.label, !lbl.isEmpty {
                    lines.append("    \(e.sourceId) -->|\(lbl)| \(e.targetId)")
                } else {
                    lines.append("    \(e.sourceId) --> \(e.targetId)")
                }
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
        let addedColor = "#10B981"
        let modifiedColor = "#F59E0B"
        let removedColor = "#F43F5E"
        let ruleColor = "#EF4444"
        let agentColor = "#FACC15"

        let maxX = max(640.0, (graph.nodes.map { $0.x + $0.width + 64 }.max() ?? 640))
        let maxY = max(320.0, (graph.nodes.map { $0.y + $0.height + 64 }.max() ?? 320))
        var out = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 \(Int(maxX)) \(Int(maxY))\" width=\"\(Int(maxX))\" height=\"\(Int(maxY))\">\n"
        out += "<defs>\n"
        out += "  <marker id=\"arrow\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"6\" markerHeight=\"6\" orient=\"auto-start-reverse\">\n"
        out += "    <path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"\(accent)\"/>\n"
        out += "  </marker>\n"
        out += "  <marker id=\"arrow-rule\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"6\" markerHeight=\"6\" orient=\"auto-start-reverse\">\n"
        out += "    <path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"\(ruleColor)\"/>\n"
        out += "  </marker>\n"
        out += "  <marker id=\"arrow-added\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"6\" markerHeight=\"6\" orient=\"auto-start-reverse\">\n"
        out += "    <path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"\(addedColor)\"/>\n"
        out += "  </marker>\n"
        out += "  <marker id=\"arrow-mod\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"6\" markerHeight=\"6\" orient=\"auto-start-reverse\">\n"
        out += "    <path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"\(modifiedColor)\"/>\n"
        out += "  </marker>\n"
        out += "  <marker id=\"arrow-rem\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"6\" markerHeight=\"6\" orient=\"auto-start-reverse\">\n"
        out += "    <path d=\"M 0 1 L 10 5 L 0 9 z\" fill=\"\(removedColor)\"/>\n"
        out += "  </marker>\n"
        out += "</defs>\n"
        out += "<rect width=\"100%\" height=\"100%\" fill=\"\(bg)\" rx=\"12\"/>\n"
        for e in graph.edges where e.points.count >= 2 {
            let pts = e.points.map { "\($0[0]),\($0[1])" }.joined(separator: " ")
            let (stroke, marker, dash): (String, String, String)
            if e.violatesRuleId != nil {
                (stroke, marker, dash) = (ruleColor, "arrow-rule", "")
            } else {
                switch e.diffState {
                case .added: (stroke, marker, dash) = (addedColor, "arrow-added", "")
                case .modified: (stroke, marker, dash) = (modifiedColor, "arrow-mod", "")
                case .removed: (stroke, marker, dash) = (removedColor, "arrow-rem", " stroke-dasharray=\"6,4\"")
                case .unchanged: (stroke, marker, dash) = (accent, "arrow", "")
                }
            }
            out += "<polyline points=\"\(pts)\" fill=\"none\" stroke=\"\(stroke)\" stroke-opacity=\"0.78\" stroke-width=\"1.6\"\(dash) marker-end=\"url(#\(marker))\"/>\n"
        }
        for n in graph.nodes {
            let stroke: String
            let dash: String
            if !n.activeAgentIds.isEmpty {
                stroke = agentColor
                dash = ""
            } else {
                switch n.diffState {
                case .added: stroke = addedColor; dash = ""
                case .modified: stroke = modifiedColor; dash = ""
                case .removed: stroke = removedColor; dash = " stroke-dasharray=\"5,3\""
                case .unchanged: stroke = accent; dash = ""
                }
            }
            out += "<rect x=\"\(n.x)\" y=\"\(n.y)\" width=\"\(n.width)\" height=\"\(n.height)\" rx=\"8\" fill=\"\(card)\" stroke=\"\(stroke)\" stroke-width=\"1.6\"\(dash)/>\n"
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

    private static func inferEdgeKind(label: String?, arrow: String) -> String? {
        // "Error reporting" names a service, not a failure.
        let low = (label ?? "").lowercased()
            .replacingOccurrences(of: #"\berrors?\s+(reports?|reporting|tracking|monitoring|logs?|logging)\b"#, with: "", options: .regularExpression)
        if low.contains("error") || low.contains("reject") || low.contains("fail") || low.contains("catch") || low.contains("throw") {
            return "error"
        }
        if low == "yes" || low == "true" || low == "ok" || low == "match" {
            return "branch_true"
        }
        if low == "no" || low == "false" || low == "else" {
            return "branch_false"
        }
        if arrow.contains("-.->") || arrow.contains("-->>") {
            return "async"
        }
        return nil
    }

    private static func parseEdgeLine(_ line: String) -> (lhsId: String, lhsLabel: String?, lhsShape: String, rhsId: String, rhsLabel: String?, rhsShape: String, edgeLabel: String?, arrow: String)? {
        let patterns: [(pattern: String, arrowGroup: Int, labelGroup: Int, rhsGroup: Int)] = [
            (#"^(.+?)\s*(-->|==>|-\.->|--)\s*\|([^|]+)\|\s*(.+)$"#, 2, 3, 4),
            (#"^(.+?)\s*(--)\s*([^->][^|]*?)\s*(-->|==>)\s*(.+)$"#, 4, 3, 5),
            (#"^(.+?)\s*(-\.)\s*([^.]+?)\s*(\.->)\s*(.+)$"#, 4, 3, 5),
            (#"^(.+?)\s*(==)\s*([^=]+?)\s*(==>)\s*(.+)$"#, 4, 3, 5),
            (#"^(.+?)\s*(-->|==>|-\.->|--)\s*(.+)$"#, 2, -1, 3),
        ]
        let ns = line as NSString
        let fullRange = NSRange(location: 0, length: ns.length)
        for spec in patterns {
            guard let regex = try? NSRegularExpression(pattern: spec.pattern),
                  let m = regex.firstMatch(in: line, range: fullRange) else { continue }
            let lhsRaw = ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespaces)
            let rawArrow = ns.substring(with: m.range(at: spec.arrowGroup))
            let arrow = rawArrow == ".->" ? "-.->" : rawArrow
            let edgeLabel: String? = (spec.labelGroup > 0 && m.range(at: spec.labelGroup).location != NSNotFound)
                ? ns.substring(with: m.range(at: spec.labelGroup)).trimmingCharacters(in: .whitespaces)
                : nil
            let rhsRaw = ns.substring(with: m.range(at: spec.rhsGroup)).trimmingCharacters(in: .whitespaces)
            // Ignore lines where lhs or rhs is empty
            guard !lhsRaw.isEmpty, !rhsRaw.isEmpty else { continue }
            let lhs = parseNodeToken(lhsRaw) ?? (id: slugIdentifier(lhsRaw), label: nil, shape: "[]")
            let rhs = parseNodeToken(rhsRaw) ?? (id: slugIdentifier(rhsRaw), label: nil, shape: "[]")
            return (lhs.id, lhs.label, lhs.shape, rhs.id, rhs.label, rhs.shape, (edgeLabel?.isEmpty == true ? nil : edgeLabel), arrow)
        }
        return nil
    }

    private static func parseSequenceParticipantLine(_ line: String) -> (id: String, label: String)? {
        let pat = #"^(?:participant|actor)\s+([A-Za-z0-9_-]+)(?:\s+as\s+(.+))?$"#
        guard let regex = try? NSRegularExpression(pattern: pat, options: [.caseInsensitive]) else { return nil }
        let ns = line as NSString
        guard let m = regex.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) else { return nil }
        let id = ns.substring(with: m.range(at: 1))
        let label = m.range(at: 2).location != NSNotFound
            ? ns.substring(with: m.range(at: 2)).trimmingCharacters(in: CharacterSet(charactersIn: " \"'"))
            : id
        return (id, label)
    }

    private static func parseSequenceMessageLine(_ line: String) -> (from: String, to: String, arrow: String, label: String?)? {
        let pat = #"^([A-Za-z0-9_-]+)\s*(->>|-->>|->|-->|-x|--x)\s*([A-Za-z0-9_-]+)\s*:\s*(.*)$"#
        guard let regex = try? NSRegularExpression(pattern: pat) else { return nil }
        let ns = line as NSString
        guard let m = regex.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) else { return nil }
        let from = ns.substring(with: m.range(at: 1))
        let arrow = ns.substring(with: m.range(at: 2))
        let to = ns.substring(with: m.range(at: 3))
        let lbl = ns.substring(with: m.range(at: 4)).trimmingCharacters(in: .whitespaces)
        return (from, to, arrow, lbl.isEmpty ? nil : lbl)
    }

    private static func parseErRelationLine(_ line: String) -> (from: String, to: String, label: String?)? {
        let pat = #"^([A-Za-z0-9_-]+)\s+[|o}{][|o}]--[|o}{][|o}]\s+([A-Za-z0-9_-]+)\s*:\s*(.*)$"#
        guard let regex = try? NSRegularExpression(pattern: pat) else { return nil }
        let ns = line as NSString
        guard let m = regex.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) else { return nil }
        let from = ns.substring(with: m.range(at: 1))
        let to = ns.substring(with: m.range(at: 2))
        let lbl = ns.substring(with: m.range(at: 3)).trimmingCharacters(in: CharacterSet(charactersIn: " \"'"))
        return (from, to, lbl.isEmpty ? nil : lbl)
    }

    private static func parseStateAliasLine(_ line: String) -> (id: String, label: String)? {
        let pat = #"^state\s+["']([^"']+)["']\s+as\s+([A-Za-z0-9_-]+)$"#
        guard let regex = try? NSRegularExpression(pattern: pat, options: [.caseInsensitive]) else { return nil }
        let ns = line as NSString
        guard let m = regex.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) else { return nil }
        return (ns.substring(with: m.range(at: 2)), ns.substring(with: m.range(at: 1)))
    }

    private static func parseStateTransitionLine(_ line: String) -> (from: String, to: String, label: String?)? {
        let pat = #"^(\[\*\]|[A-Za-z0-9_-]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_-]+)(?:\s*:\s*(.*))?$"#
        guard let regex = try? NSRegularExpression(pattern: pat) else { return nil }
        let ns = line as NSString
        guard let m = regex.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) else { return nil }
        let from = ns.substring(with: m.range(at: 1))
        let to = ns.substring(with: m.range(at: 2))
        let lbl = m.range(at: 3).location != NSNotFound
            ? ns.substring(with: m.range(at: 3)).trimmingCharacters(in: .whitespaces)
            : nil
        return (from, to, (lbl?.isEmpty == true) ? nil : lbl)
    }

    private static func parseNodeToken(_ token: String) -> (id: String, label: String?, shape: String)? {
        let t = token.trimmingCharacters(in: .whitespaces)
        let patterns: [(String, String)] = [
            (#"^([A-Za-z0-9_-]+)\[\(["']([^"']*)["']\)\]"#, "cylinder"),
            (#"^([A-Za-z0-9_-]+)\[\(([^)]*)\)\]"#, "cylinder"),
            (#"^([A-Za-z0-9_-]+)\(\[["']([^"']*)["']\]\)"#, "stadium"),
            (#"^([A-Za-z0-9_-]+)\(\[([^\]]*)\]\)"#, "stadium"),
            (#"^([A-Za-z0-9_-]+)\{\{["']([^"']*)["']\}\}"#, "hexagon"),
            (#"^([A-Za-z0-9_-]+)\{\{([^}]*)\}\}"#, "hexagon"),
            (#"^([A-Za-z0-9_-]+)\[\[["']([^"']*)["']\]\]"#, "subroutine"),
            (#"^([A-Za-z0-9_-]+)\[\[([^\]]*)\]\]"#, "subroutine"),
            (#"^([A-Za-z0-9_-]+)\(\(["']([^"']*)["']\)\)"#, "circle"),
            (#"^([A-Za-z0-9_-]+)\(\(([^)]*)\)\)"#, "circle"),
            (#"^([A-Za-z0-9_-]+)\[["']([^"']*)["']\]"#, "rect"),
            (#"^([A-Za-z0-9_-]+)\(["']([^"']*)["']\)"#, "rect"),
            (#"^([A-Za-z0-9_-]+)\{["']([^"']*)["']\}"#, "diamond"),
            (#"^([A-Za-z0-9_-]+)\[([^\]]+)\]"#, "rect"),
            (#"^([A-Za-z0-9_-]+)\{([^}]+)\}"#, "diamond"),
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
