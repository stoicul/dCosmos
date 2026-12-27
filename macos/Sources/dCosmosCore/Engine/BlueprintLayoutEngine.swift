import Foundation

public struct AnchorCoordinate: Codable, Equatable {
    public var x: Double
    public var y: Double
    public var pinned: Bool

    public init(x: Double, y: Double, pinned: Bool = false) {
        self.x = x
        self.y = y
        self.pinned = pinned
    }
}

/// Pure-Swift Incremental Anchored Sugiyama layout with ER/Sequence sizing and orthogonal edge routing.
public enum BlueprintLayoutEngine {
    public static func layout(graph: inout BlueprintGraph, anchors: [String: AnchorCoordinate] = [:]) {
        guard !graph.nodes.isEmpty else { return }

        // Size nodes deterministically based on text & lens
        for i in graph.nodes.indices {
            let labelLen = Double(graph.nodes[i].label.count)
            let subLen = Double(graph.nodes[i].subtitle?.count ?? 0)
            let baseW = max(180.0, min(320.0, max(labelLen * 8.2, subLen * 6.6) + 42.0))
            graph.nodes[i].width = baseW
            if graph.lens == .entityRelation, let cols = graph.erColumns[graph.nodes[i].id] {
                graph.nodes[i].height = Double(max(72, 46 + min(10, cols.count) * 18))
            } else {
                graph.nodes[i].height = 66.0
            }
        }

        if graph.lens == .sequence {
            var xCursor = 64.0
            for i in graph.nodes.indices {
                graph.nodes[i].x = xCursor
                graph.nodes[i].y = 64.0
                xCursor += graph.nodes[i].width + 72.0
            }
            return
        }

        var rank: [String: Int] = [:]
        for n in graph.nodes { rank[n.id] = 0 }

        var changed = true
        var passes = 0
        while changed && passes < 32 {
            changed = false
            passes += 1
            for e in graph.edges {
                let rs = rank[e.sourceId] ?? 0
                let rt = rank[e.targetId] ?? 0
                if rt < rs + 1 && e.sourceId != e.targetId {
                    rank[e.targetId] = rs + 1
                    changed = true
                }
            }
        }

        let maxRank = rank.values.max() ?? 0
        var layers: [[Int]] = Array(repeating: [], count: maxRank + 1)
        for i in graph.nodes.indices {
            layers[rank[graph.nodes[i].id] ?? 0].append(i)
        }

        var xCursor = 64.0
        for layer in layers where !layer.isEmpty {
            let sorted = layer.sorted { graph.nodes[$0].id < graph.nodes[$1].id }
            var yCursor = 64.0
            var colW = 190.0
            for idx in sorted {
                colW = max(colW, graph.nodes[idx].width)
                let id = graph.nodes[idx].id
                if let a = anchors[id] {
                    if a.pinned {
                        graph.nodes[idx].x = a.x
                        graph.nodes[idx].y = a.y
                        graph.nodes[idx].pinned = true
                    } else {
                        graph.nodes[idx].x = a.x * 0.85 + xCursor * 0.15
                        graph.nodes[idx].y = a.y * 0.85 + yCursor * 0.15
                    }
                } else {
                    graph.nodes[idx].x = xCursor
                    graph.nodes[idx].y = yCursor
                }
                yCursor += graph.nodes[idx].height + 42.0
            }
            xCursor += colW + 115.0
        }

        var nodeMap: [String: BlueprintNode] = [:]
        for n in graph.nodes { nodeMap[n.id] = n }
        for i in graph.edges.indices {
            guard let s = nodeMap[graph.edges[i].sourceId], let t = nodeMap[graph.edges[i].targetId] else {
                continue
            }
            let x1 = s.x + s.width
            let y1 = s.y + s.height * 0.5
            let x2 = t.x
            let y2 = t.y + t.height * 0.5
            let midX = (x1 + x2) * 0.5
            graph.edges[i].points = [[x1, y1], [midX, y1], [midX, y2], [x2, y2]]
        }
    }
}
