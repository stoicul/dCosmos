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

        // 1. Cycle-safe Kahn longest-path layer assignment
        let nodeIds = graph.nodes.map { $0.id }
        let idToIndex = Dictionary(nodeIds.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        var adjacency: [Int: [Int]] = [:]
        var inDegree: [Int] = Array(repeating: 0, count: graph.nodes.count)
        for e in graph.edges {
            guard let si = idToIndex[e.sourceId], let ti = idToIndex[e.targetId], si != ti else { continue }
            adjacency[si, default: []].append(ti)
            inDegree[ti] += 1
        }

        var rank: [Int] = Array(repeating: 0, count: graph.nodes.count)
        var queue: [Int] = (0..<graph.nodes.count).filter { inDegree[$0] == 0 }.sorted { graph.nodes[$0].id < graph.nodes[$1].id }
        var visited: [Bool] = Array(repeating: false, count: graph.nodes.count)
        var processedCount = 0
        var head = 0

        while processedCount < graph.nodes.count {
            if head >= queue.count {
                // Cycle fallback: pick unvisited node with lowest remaining in-degree, tie-break by id
                if let pick = (0..<graph.nodes.count)
                    .filter({ !visited[$0] })
                    .min(by: {
                        if inDegree[$0] != inDegree[$1] { return inDegree[$0] < inDegree[$1] }
                        return graph.nodes[$0].id < graph.nodes[$1].id
                    }) {
                    queue.append(pick)
                } else {
                    break
                }
            }
            let u = queue[head]
            head += 1
            if visited[u] { continue }
            visited[u] = true
            processedCount += 1

            for v in adjacency[u] ?? [] {
                if !visited[v] {
                    if rank[v] < rank[u] + 1 {
                        rank[v] = rank[u] + 1
                    }
                    inDegree[v] = max(0, inDegree[v] - 1)
                    if inDegree[v] == 0 {
                        queue.append(v)
                    }
                }
            }
        }

        let maxRank = rank.max() ?? 0
        var layers: [[Int]] = Array(repeating: [], count: maxRank + 1)
        for i in graph.nodes.indices {
            layers[rank[i]].append(i)
        }
        for r in layers.indices {
            layers[r].sort { graph.nodes[$0].id < graph.nodes[$1].id }
        }

        // Build neighbor maps for barycenter crossing minimization
        var preds: [Int: [Int]] = [:]
        var succs: [Int: [Int]] = [:]
        for e in graph.edges {
            guard let si = idToIndex[e.sourceId], let ti = idToIndex[e.targetId], si != ti else { continue }
            if rank[si] < rank[ti] {
                preds[ti, default: []].append(si)
                succs[si, default: []].append(ti)
            }
        }

        // 2. 3-pass anchored barycenter crossing minimization
        for _ in 0..<3 {
            // Forward pass (left to right)
            if layers.count > 1 {
                for r in 1..<layers.count {
                    let prevPos = Dictionary(layers[r - 1].enumerated().map { ($1, Double($0)) }, uniquingKeysWith: { first, _ in first })
                    let curOrder = Dictionary(layers[r].enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
                    layers[r].sort { a, b in
                        let pa = anchors[graph.nodes[a].id]?.pinned == true
                        let pb = anchors[graph.nodes[b].id]?.pinned == true
                        if pa && pb {
                            let ya = anchors[graph.nodes[a].id]?.y ?? 0
                            let yb = anchors[graph.nodes[b].id]?.y ?? 0
                            if ya != yb { return ya < yb }
                        }
                        let ba = barycenter(node: a, neighbors: preds[a] ?? [], neighborPos: prevPos) ?? Double(curOrder[a] ?? 0)
                        let bb = barycenter(node: b, neighbors: preds[b] ?? [], neighborPos: prevPos) ?? Double(curOrder[b] ?? 0)
                        if abs(ba - bb) > 1e-6 { return ba < bb }
                        return graph.nodes[a].id < graph.nodes[b].id
                    }
                }
            }
            // Backward pass (right to left)
            if layers.count > 1 {
                for r in stride(from: layers.count - 2, through: 0, by: -1) {
                    let nextPos = Dictionary(layers[r + 1].enumerated().map { ($1, Double($0)) }, uniquingKeysWith: { first, _ in first })
                    let curOrder = Dictionary(layers[r].enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
                    layers[r].sort { a, b in
                        let pa = anchors[graph.nodes[a].id]?.pinned == true
                        let pb = anchors[graph.nodes[b].id]?.pinned == true
                        if pa && pb {
                            let ya = anchors[graph.nodes[a].id]?.y ?? 0
                            let yb = anchors[graph.nodes[b].id]?.y ?? 0
                            if ya != yb { return ya < yb }
                        }
                        let ba = barycenter(node: a, neighbors: succs[a] ?? [], neighborPos: nextPos) ?? Double(curOrder[a] ?? 0)
                        let bb = barycenter(node: b, neighbors: succs[b] ?? [], neighborPos: nextPos) ?? Double(curOrder[b] ?? 0)
                        if abs(ba - bb) > 1e-6 { return ba < bb }
                        return graph.nodes[a].id < graph.nodes[b].id
                    }
                }
            }
        }

        // 3. Coordinate assignment respecting pinned/soft anchors
        var xCursor = 64.0
        for layer in layers where !layer.isEmpty {
            var yCursor = 64.0
            var colW = 190.0
            for idx in layer {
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

        // 4. 3-case orthogonal edge routing
        var nodeMap: [String: BlueprintNode] = [:]
        for n in graph.nodes { nodeMap[n.id] = n }
        for i in graph.edges.indices {
            guard let s = nodeMap[graph.edges[i].sourceId], let t = nodeMap[graph.edges[i].targetId] else {
                continue
            }
            graph.edges[i].points = routeOrthogonalEdge(source: s, target: t)
        }
    }

    public static func rerouteEdgesForNode(edges: inout [BlueprintEdge], nodes: [BlueprintNode], movedNodeId: String) {
        var nodeMap: [String: BlueprintNode] = [:]
        for n in nodes { nodeMap[n.id] = n }
        for i in edges.indices {
            if edges[i].sourceId == movedNodeId || edges[i].targetId == movedNodeId {
                guard let s = nodeMap[edges[i].sourceId], let t = nodeMap[edges[i].targetId] else { continue }
                edges[i].points = routeOrthogonalEdge(source: s, target: t)
            }
        }
    }

    private static func barycenter(node: Int, neighbors: [Int], neighborPos: [Int: Double]) -> Double? {
        guard !neighbors.isEmpty else { return nil }
        var sum = 0.0
        var count = 0
        for nb in neighbors {
            if let p = neighborPos[nb] {
                sum += p
                count += 1
            }
        }
        return count > 0 ? sum / Double(count) : nil
    }

    private static func routeOrthogonalEdge(source s: BlueprintNode, target t: BlueprintNode) -> [[Double]] {
        let sMidX = s.x + s.width * 0.5
        let sMidY = s.y + s.height * 0.5
        let tMidX = t.x + t.width * 0.5
        let tMidY = t.y + t.height * 0.5

        // Self-loop detour above node
        if s.id == t.id {
            let x1 = s.x + s.width * 0.7
            let x2 = s.x + s.width * 0.3
            let topY = s.y - 28.0
            return [[x1, s.y], [x1, topY], [x2, topY], [x2, s.y]]
        }

        // Case 3: Top <-> Bottom vertical elbow when nodes overlap horizontally
        let horizOverlap = abs(sMidX - tMidX) < max(s.width, t.width) * 0.65
        let vertSep = abs(sMidY - tMidY) > max(s.height, t.height) * 0.5
        if horizOverlap && vertSep {
            if tMidY > sMidY {
                let y1 = s.y + s.height
                let y2 = t.y
                let midY = (y1 + y2) * 0.5
                return [[sMidX, y1], [sMidX, midY], [tMidX, midY], [tMidX, y2]]
            } else {
                let y1 = s.y
                let y2 = t.y + t.height
                let midY = (y1 + y2) * 0.5
                return [[sMidX, y1], [sMidX, midY], [tMidX, midY], [tMidX, y2]]
            }
        }

        // Case 2: Right -> Left back-edge detour above both nodes
        if tMidX < sMidX {
            let x1 = s.x + s.width
            let y1 = sMidY
            let x2 = t.x
            let y2 = tMidY
            let detourY = min(s.y, t.y) - 32.0
            let exitX = x1 + 24.0
            let enterX = x2 - 24.0
            return [[x1, y1], [exitX, y1], [exitX, detourY], [enterX, detourY], [enterX, y2], [x2, y2]]
        }

        // Case 1: Left -> Right elbow
        let x1 = s.x + s.width
        let y1 = sMidY
        let x2 = t.x
        let y2 = tMidY
        let midX = (x1 + x2) * 0.5
        return [[x1, y1], [midX, y1], [midX, y2], [x2, y2]]
    }
}
