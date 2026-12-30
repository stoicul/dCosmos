import Foundation

public struct FlowBox: Equatable {
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double

    public init(x: Double, y: Double, w: Double, h: Double) {
        (self.x, self.y, self.w, self.h) = (x, y, w, h)
    }

    public func contains(_ px: Double, _ py: Double) -> Bool { px >= x && px <= x + w && py >= y && py <= y + h }
}

/// The nodes of one project in one column.
public struct FlowGroup {
    public let label: String
    public let project: Int
    public var box: FlowBox
}

private func groupLabel(_ graph: FlowGraph, _ project: Int) -> String {
    project < 0 ? "Databases and services" : graph.flow.projects[project].name
}

/// Nodes by column and project, ordered so that linked nodes face each other. Empty columns are left out.
private func orderGroups(_ nodes: [FlowNode], _ links: [FlowLink]) -> [[[FlowNode]]] {
    var columns: [[[FlowNode]]] = FlowGraph.columnTitles.indices.map { c in
        var projects: [Int] = []
        for n in nodes where n.column == c && !projects.contains(n.project) { projects.append(n.project) }
        func size(_ g: [FlowNode]) -> Double { g.reduce(0) { $0 + $1.weight } }
        return projects.map { p in nodes.filter { $0.column == c && $0.project == p } }.stableSorted { size($0) > size($1) }
    }
    var near: [String: [(id: String, weight: Double)]] = [:]
    for l in links {
        near[l.from, default: []].append((l.to, Double(l.count)))
        near[l.to, default: []].append((l.from, Double(l.count)))
    }
    var place: [String: Double] = [:]
    func number() {
        for column in columns {
            let flat = column.flatMap { $0 }
            for (i, n) in flat.enumerated() { place[n.id] = (Double(i) + 0.5) / Double(flat.count) }
        }
    }
    func pull(_ n: FlowNode) -> Double {
        if n.kind == .more { return 2 }
        let all = near[n.id] ?? []
        let total = all.reduce(0) { $0 + $1.weight }
        return total > 0 ? all.reduce(0) { $0 + place[$1.id]! * $1.weight } / total : 1
    }
    number()
    for pass in 0..<8 {
        for c in pass % 2 == 1 ? Array(columns.indices.reversed()) : Array(columns.indices) {
            for g in columns[c].indices {
                let at = Dictionary(uniqueKeysWithValues: columns[c][g].map { ($0.id, pull($0)) })
                columns[c][g] = columns[c][g].stableSorted { at[$0.id]! < at[$1.id]! }
            }
            func middle(_ g: [FlowNode]) -> Double { g.reduce(0) { $0 + min(1, pull($1)) } / Double(g.count) }
            columns[c] = columns[c].map { ($0, middle($0)) }.stableSorted { $0.1 < $1.1 }.map(\.0)
            number()
        }
    }
    return columns.filter { !$0.isEmpty }
}

/// Columns from screens to data; ribbons are as thick as the number of calls.
public struct RiverLayout {
    public struct Ribbon {
        public let link: FlowLink
        /// Center of each end.
        public let x0: Double
        public let x1: Double
        public let y0: Double
        public let y1: Double
        public let size: Double
    }

    public static let nodeW = 190.0
    private static let gapX = 210.0
    private static let rowH = 26.0

    public private(set) var w = 0.0
    public private(set) var h = 44.0
    public private(set) var boxes: [String: FlowBox] = [:]
    public private(set) var groups: [FlowGroup] = []
    public private(set) var ribbons: [Ribbon] = []
    public private(set) var columns: [(title: String, x: Double)] = []

    private static func thickness(_ l: FlowLink) -> Double {
        switch l.kind {
        case .package: return 0.8
        case .uses: return 1.5
        default: return 1.5 + Double(min(60, l.count)) * 1.3
        }
    }

    public init(_ graph: FlowGraph, _ nodes: [FlowNode], _ links: [FlowLink]) {
        let used = orderGroups(nodes, links)
        guard !used.isEmpty else { return }
        let leaving = Dictionary(grouping: links, by: \.from)
        let arriving = Dictionary(grouping: links, by: \.to)
        func total(_ list: [FlowLink]?) -> Double { (list ?? []).reduce(0) { $0 + Self.thickness($1) } }
        let height = Dictionary(uniqueKeysWithValues: nodes.map { n in
            (n.id, max(Self.rowH, total(leaving[n.id]) + 6, total(arriving[n.id]) + 6))
        })
        func columnHeight(_ c: [[FlowNode]]) -> Double {
            c.reduce(-22) { $0 + 52 + $1.reduce(0) { $0 + height[$1.id]! + 5 } }
        }
        let tallest = used.map(columnHeight).max()!
        for (k, column) in used.enumerated() {
            let x = Double(k) * (Self.nodeW + Self.gapX)
            columns.append((FlowGraph.columnTitles[column[0][0].column], x))
            var y = 44 + (tallest - columnHeight(column)) / 2
            for g in column {
                let top = y
                y += 30
                for n in g {
                    boxes[n.id] = FlowBox(x: x, y: y, w: Self.nodeW, h: height[n.id]!)
                    y += height[n.id]! + 5
                }
                let box = FlowBox(x: x - 10, y: top, w: Self.nodeW + 20, h: y - top + 5)
                groups.append(FlowGroup(label: groupLabel(graph, g[0].project), project: g[0].project, box: box))
                y += 22
            }
        }
        w = Double(used.count) * (Self.nodeW + Self.gapX) - Self.gapX
        h = tallest + 44

        /// Where each link touches a node, ordered by where it goes.
        func ends(_ links: [String: [FlowLink]], other: KeyPath<FlowLink, String>) -> [String: Double] {
            var out: [String: Double] = [:]
            for (id, list) in links {
                let box = boxes[id]!
                var y = box.y + (box.h - total(list)) / 2
                for l in list.stableSorted(by: { boxes[$0[keyPath: other]]!.y < boxes[$1[keyPath: other]]!.y }) {
                    out[l.id] = y + Self.thickness(l) / 2
                    y += Self.thickness(l)
                }
            }
            return out
        }
        let starts = ends(leaving, other: \.to)
        let goals = ends(arriving, other: \.from)
        ribbons = links.map { l in
            let (a, b) = (boxes[l.from]!, boxes[l.to]!)
            // A link inside a column leaves and arrives on the right.
            let x0 = a.x > b.x ? a.x : a.x + a.w
            let x1 = a.x < b.x ? b.x : b.x + b.w
            return Ribbon(link: l, x0: x0, x1: x1, y0: starts[l.id]!, y1: goals[l.id]!, size: Self.thickness(l))
        }
    }
}

/// One platform per project and role, in the same left-to-right order as the river.
public struct CityLayout {
    private static let blockW = 118.0
    private static let blockD = 66.0
    private static let gap = 26.0
    private static let pad = 26.0
    private static let top = 62.0

    public private(set) var w = 0.0
    public private(set) var h = 0.0
    public private(set) var boxes: [String: FlowBox] = [:]
    public private(set) var groups: [FlowGroup] = []

    public init(_ graph: FlowGraph, _ nodes: [FlowNode], _ links: [FlowLink]) {
        let columns = orderGroups(nodes, links)
        guard !columns.isEmpty else { return }
        let target = max(3, (Double(nodes.count).squareRoot() * 0.95).rounded(.up))
        // Size of each platform and how many blocks it has side by side.
        let platforms = columns.map { column -> [(nodes: [FlowNode], cols: Int, w: Double, h: Double)] in
            let total = Double(column.reduce(0) { $0 + $1.count })
            let across = max(1, min(5, Int((total / target).rounded(.up))))
            return column.map { g in
                let cols = min(across, g.count)
                let rows = (g.count + cols - 1) / cols
                let w = Self.pad * 2 + Double(cols) * (Self.blockW + Self.gap) - Self.gap
                return (g, cols, w, Self.top + Self.pad + Double(rows) * (Self.blockD + Self.gap) - Self.gap)
            }
        }
        let depths = platforms.map { $0.reduce(-46) { $0 + $1.h + 46 } }
        h = depths.max()!
        var x = 0.0
        for (column, depth) in zip(platforms, depths) {
            var y = (h - depth) / 2
            for p in column {
                for (i, n) in p.nodes.enumerated() {
                    boxes[n.id] = FlowBox(
                        x: x + Self.pad + Double(i % p.cols) * (Self.blockW + Self.gap),
                        y: y + Self.top + Double(i / p.cols) * (Self.blockD + Self.gap),
                        w: Self.blockW,
                        h: Self.blockD
                    )
                }
                let project = p.nodes[0].project
                groups.append(FlowGroup(label: groupLabel(graph, project), project: project, box: FlowBox(x: x, y: y, w: p.w, h: p.h)))
                y += p.h + 46
            }
            x += column.map(\.w).max()! + 130
        }
        w = x - 130
    }

    /// How tall a block is: its traffic, or how close it is to what is selected or changed.
    public static func heights(_ nodes: [FlowNode], _ highlight: FlowHighlight?) -> [String: Double] {
        let most = max(1, nodes.map(\.weight).max() ?? 1)
        return Dictionary(uniqueKeysWithValues: nodes.map { n in
            guard let highlight else { return (n.id, 12 + 150 * (n.weight / most).squareRoot()) }
            return (n.id, highlight.nodes[n.id].map { max(40, 170 - 38 * Double(abs($0))) } ?? 5)
        })
    }
}

/// A block of the city on the screen.
public struct CityBlock {
    public struct Side {
        public let points: [CGPoint]
        /// Sides along the depth of the city are drawn darker.
        public let isDark: Bool
    }

    /// Height of the platforms.
    public static let ground = 16.0

    public let id: String
    public let depth: Double
    public let top: [CGPoint]
    /// The sides that face the viewer.
    public let sides: [Side]

    /// Every block, the farthest one first.
    public static func project(_ boxes: [String: FlowBox], heights: [String: Double], by projection: SystemMapProjection) -> [CityBlock] {
        boxes.map { id, b in
            func ring(_ up: Double) -> [CGPoint] { corners(of: b, up: up, by: projection) }
            let (top, bottom) = (ring(ground + (heights[id] ?? 0)), ring(ground))
            let sides = (0..<4).compactMap { i -> Side? in
                let j = (i + 1) % 4
                let p = [top[j], top[i], bottom[i], bottom[j]]
                let turn = (p[1].x - p[0].x) * (p[2].y - p[1].y) - (p[1].y - p[0].y) * (p[2].x - p[1].x)
                return turn > 0 ? Side(points: p, isDark: i % 2 == 1) : nil
            }
            let center = projection.point(MapPoint(x: b.x + b.w / 2, y: b.y + b.h / 2, up: ground))
            return CityBlock(id: id, depth: center.depth, top: top, sides: sides)
        }
        .sorted { ($0.depth, $0.id) > ($1.depth, $1.id) }
    }

    public static func corners(of b: FlowBox, up: Double, by projection: SystemMapProjection) -> [CGPoint] {
        [(b.x, b.y), (b.x + b.w, b.y), (b.x + b.w, b.y + b.h), (b.x, b.y + b.h)].map { x, y in
            let p = projection.point(MapPoint(x: x, y: y, up: up))
            return CGPoint(x: p.x, y: p.y)
        }
    }

    public func contains(_ p: CGPoint) -> Bool {
        ([top] + sides.map(\.points)).contains { q in
            q.indices.reduce(false) { odd, i in
                let (a, b) = (q[i], q[(i + 1) % q.count])
                return (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x ? !odd : odd
            }
        }
    }
}
