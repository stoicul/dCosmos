import Foundation

public struct MapGroup: Equatable {
    public let id: String
    public let label: String
    public let parentId: String?
    public let colorHex: String

    public init(id: String, label: String, parentId: String? = nil, colorHex: String) {
        self.id = id
        self.label = label
        self.parentId = parentId
        self.colorHex = colorHex
    }
}

public struct MapFrame {
    public let id: String
    public let label: String
    public let colorHex: String
    /// 0 for a frame that is in no other frame.
    public let depth: Int
    public let x: Double
    public let y: Double
    public let w: Double
    public let h: Double

    /// Height of the top of the frame in the tilted view.
    public var top: Double { Double(depth + 1) * SystemMap.frameLift }
}

public struct MapPoint {
    public let x: Double
    public let y: Double
    /// Height above the ground.
    public let up: Double

    public init(x: Double, y: Double, up: Double) {
        self.x = x
        self.y = y
        self.up = up
    }
}

/// Framed layout for the 3D System view: cards sit inside the frame they belong to, frames can hold
/// other frames, and connected things are placed next to each other in the order of the connections.
public struct SystemMap {
    public static let cardW = 224.0
    public static let cardH = 66.0
    public static let frameLift = 26.0
    public static let cardLift = 34.0

    /// Card centers.
    public private(set) var cards: [String: MapPoint] = [:]
    /// Outer frames come before the frames inside them.
    public private(set) var frames: [MapFrame] = []
    public private(set) var w = 0.0
    public private(set) var h = 0.0

    private static let columnGap = 46.0
    private static let rowGap = 44.0
    private static let pad = 26.0
    private static let padTop = 78.0

    /// - Parameters:
    ///   - nodes: Cards in reading order.
    ///   - groupOf: The frame of each card.
    ///   - edges: Ends can be a card or a whole frame.
    ///   - aspect: Width over height of the space to fill.
    public init(nodes: [String], groupOf: [String: String], groups allGroups: [MapGroup], edges: [(from: String, to: String)], aspect: Double = 1.6) {
        let groups = Dictionary(allGroups.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let cardIds = nodes.filter { groups[$0] == nil }
        guard !cardIds.isEmpty else { return }

        var parentOf: [String: String] = [:]
        for g in groups.values {
            // A frame that ends up inside itself is treated as an outer frame.
            var seen: Set<String> = [g.id]
            var parent = g.parentId
            var isValid = true
            while let p = parent, isValid {
                isValid = groups[p] != nil && seen.insert(p).inserted
                parent = groups[p]?.parentId
            }
            if isValid, let p = g.parentId { parentOf[g.id] = p }
        }
        for id in cardIds {
            if let g = groupOf[id], groups[g] != nil { parentOf[id] = g }
        }

        var children: [String?: [String]] = [:]
        var used: Set<String> = []
        for card in cardIds {
            var cur: String? = card
            while let id = cur, used.insert(id).inserted {
                children[parentOf[id], default: []].append(id)
                cur = parentOf[id]
            }
        }
        /// The child of `level` that holds `id`, or `id` itself.
        func child(holding id: String, at level: String?) -> String? {
            var cur: String? = used.contains(id) ? id : nil
            while let c = cur, parentOf[c] != level { cur = parentOf[c] }
            return cur
        }

        var blocks: [String: Block] = [:]
        func arrange(_ level: String?, target: Double) -> Block {
            let items = children[level] ?? []
            var sizes: [String: (w: Double, h: Double)] = [:]
            for id in items {
                if groups[id] != nil {
                    let b = arrange(id, target: 1.5)
                    blocks[id] = b
                    sizes[id] = (b.w, b.h)
                } else {
                    sizes[id] = (Self.cardW, Self.cardH)
                }
            }
            let links = edges.compactMap { e -> (from: String, to: String)? in
                guard let a = child(holding: e.from, at: level), let b = child(holding: e.to, at: level), a != b else { return nil }
                return (a, b)
            }
            let ranks = Self.order(items, links: links)
            let sidePad = level == nil ? 0 : Self.pad
            let topPad = level == nil ? 0 : Self.padTop
            var best: (cost: Double, block: Block)?
            // Try reading to the right and reading down, with every wrapping; keep what fits the space best.
            for down in [false, true] {
                for stack in 1...max(1, items.count) {
                    let lines = Self.wrap(ranks, sizes: sizes, down: down, stack: stack)
                    for shelves in 1...min(4, max(1, lines.count)) {
                        var block = Self.pack(lines, sizes: sizes, down: down, shelfCount: shelves)
                        block.w += sidePad * 2
                        block.h += topPad + sidePad
                        // Prefer the order of the connections when a wrapped version is only slightly smaller.
                        let cost = max(block.w, block.h * target) * (1 + 0.04 * Double(shelves - 1))
                        if let best, cost >= best.cost - 1 { continue }
                        block.at = block.at.map { ($0.id, $0.x + sidePad, $0.y + topPad) }
                        best = (cost, block)
                    }
                }
            }
            return best!.block
        }

        let root = arrange(nil, target: aspect)
        w = root.w
        h = root.h
        func place(_ block: Block, x: Double, y: Double, depth: Int) {
            for item in block.at {
                if let b = blocks[item.id], let g = groups[item.id] {
                    frames.append(MapFrame(id: g.id, label: g.label, colorHex: g.colorHex, depth: depth, x: x + item.x, y: y + item.y, w: b.w, h: b.h))
                } else {
                    cards[item.id] = MapPoint(
                        x: x + item.x + Self.cardW / 2,
                        y: y + item.y + Self.cardH / 2,
                        up: Double(depth) * Self.frameLift + Self.cardLift
                    )
                }
            }
            for item in block.at {
                if let b = blocks[item.id] { place(b, x: x + item.x, y: y + item.y, depth: depth + 1) }
            }
        }
        place(root, x: 0, y: 0, depth: 0)
    }

    /// Where an edge touches the card or frame `id` on its way to `other`.
    public func anchor(_ id: String, toward other: String) -> MapPoint? {
        if let c = cards[id] { return c }
        guard let f = frames.first(where: { $0.id == id }) else { return nil }
        let goal: (x: Double, y: Double)
        if let c = cards[other] {
            goal = (c.x, c.y)
        } else if let o = frames.first(where: { $0.id == other }) {
            goal = (o.x + o.w / 2, o.y + o.h / 2)
        } else {
            return nil
        }
        let x = min(max(goal.x, f.x), f.x + f.w)
        let y = min(max(goal.y, f.y), f.y + f.h)
        if x != goal.x || y != goal.y { return MapPoint(x: x, y: y, up: f.top) }
        // The other end is inside this frame: leave through the nearest side.
        return MapPoint(x: goal.x - f.x < f.x + f.w - goal.x ? f.x : f.x + f.w, y: goal.y, up: f.top)
    }

    // MARK: - Steps of the layout

    private struct Block {
        var w: Double
        var h: Double
        /// Top left corner of each direct child.
        var at: [(id: String, x: Double, y: Double)]
    }

    private struct Line {
        var ids: [String]
        /// Size along and across the reading direction.
        var main: Double
        var cross: Double
    }

    private typealias Sizes = [String: (w: Double, h: Double)]

    /// Groups the items by their distance from the start and puts connected ones next to each other.
    private static func order(_ items: [String], links: [(from: String, to: String)]) -> [[String]] {
        var out: [String: [Int]] = [:]
        var incoming: [String: Int] = [:]
        for (i, l) in links.enumerated() {
            out[l.from, default: []].append(i)
            incoming[l.to, default: 0] += 1
        }
        // Links that close a loop are followed backwards.
        var state: [String: Int] = [:]
        var back: Set<Int> = []
        func visit(_ id: String) {
            state[id] = 1
            for i in out[id] ?? [] {
                let to = links[i].to
                if state[to] == 1 { back.insert(i) } else if state[to] == nil { visit(to) }
            }
            state[id] = 2
        }
        for id in items.filter({ incoming[$0] == nil }) + items.filter({ incoming[$0] != nil }) where state[id] == nil {
            visit(id)
        }
        let forward = links.enumerated().map { back.contains($0.offset) ? (from: $0.element.to, to: $0.element.from) : $0.element }
        var next: [String: [String]] = [:]
        var waiting: [String: Int] = [:]
        for l in forward {
            next[l.from, default: []].append(l.to)
            waiting[l.to, default: 0] += 1
        }
        var rank: [String: Int] = [:]
        var queue = items.filter { waiting[$0] == nil }
        var i = 0
        while i < queue.count {
            let id = queue[i]
            i += 1
            for to in next[id] ?? [] {
                rank[to] = max(rank[to] ?? 0, (rank[id] ?? 0) + 1)
                waiting[to]! -= 1
                if waiting[to] == 0 { queue.append(to) }
            }
        }

        let linked = Set(links.flatMap { [$0.from, $0.to] })
        let last = linked.map { rank[$0] ?? 0 }.max() ?? -1
        var ranks = [[String]](repeating: [], count: last + 2)
        // Cards without connections on this level go last.
        for id in items { ranks[linked.contains(id) ? rank[id] ?? 0 : last + 1].append(id) }
        ranks.removeAll { $0.isEmpty }

        var near: [String: [String]] = [:]
        for l in links {
            near[l.from, default: []].append(l.to)
            near[l.to, default: []].append(l.from)
        }
        var position: [String: Double] = [:]
        func number() {
            for r in ranks {
                for (i, id) in r.enumerated() { position[id] = Double(i) - Double(r.count - 1) / 2 }
            }
        }
        number()
        for pass in 0..<6 {
            let sweep = pass % 2 == 0 ? Array(ranks.indices) : ranks.indices.reversed()
            for r in sweep {
                let pull = ranks[r].enumerated().map { index, id -> (id: String, at: Double, index: Int) in
                    let ns = near[id] ?? []
                    let at = ns.isEmpty ? position[id]! : ns.reduce(0) { $0 + position[$1]! } / Double(ns.count)
                    return (id, at, index)
                }
                ranks[r] = pull.sorted { ($0.at, $0.index) < ($1.at, $1.index) }.map(\.id)
            }
            number()
        }
        return ranks
    }

    /// Splits every rank into lines of about `stack` cards.
    private static func wrap(_ ranks: [[String]], sizes: Sizes, down: Bool, stack: Int) -> [Line] {
        let gap = down ? columnGap : rowGap
        let limit = Double(stack) * ((down ? cardW : cardH) + gap) - gap
        var lines: [Line] = []
        for rank in ranks {
            for (i, id) in rank.enumerated() {
                let s = sizes[id]!
                let main = down ? s.h : s.w
                let cross = down ? s.w : s.h
                if i == 0 || lines[lines.count - 1].cross + gap + cross > limit {
                    lines.append(Line(ids: [id], main: main, cross: cross))
                } else {
                    lines[lines.count - 1].ids.append(id)
                    lines[lines.count - 1].main = max(lines[lines.count - 1].main, main)
                    lines[lines.count - 1].cross += gap + cross
                }
            }
        }
        return lines
    }

    /// Places the lines behind each other on the given number of shelves.
    private static func pack(_ lines: [Line], sizes: Sizes, down: Bool, shelfCount: Int) -> Block {
        let mainGap = down ? rowGap : columnGap
        let crossGap = down ? columnGap : rowGap
        let total = lines.reduce(0) { $0 + $1.main + mainGap }
        let limit = max(lines.map(\.main).max() ?? 0, total / Double(shelfCount) * 1.08)
        var shelves: [[Line]] = []
        var filled = 0.0
        for line in lines {
            if shelves.isEmpty || filled + line.main > limit {
                shelves.append([])
                filled = 0
            }
            shelves[shelves.count - 1].append(line)
            filled += line.main + mainGap
        }
        var at: [(id: String, x: Double, y: Double)] = []
        var across = 0.0
        var mainSize = 0.0
        for shelf in shelves {
            let cross = shelf.map(\.cross).max() ?? 0
            var along = 0.0
            for line in shelf {
                var c = across + (cross - line.cross) / 2
                for id in line.ids {
                    let s = sizes[id]!
                    let m = along + (line.main - (down ? s.h : s.w)) / 2
                    at.append(down ? (id, c, m) : (id, m, c))
                    c += (down ? s.w : s.h) + crossGap
                }
                along += line.main + mainGap
            }
            mainSize = max(mainSize, along - mainGap)
            across += cross + crossGap
        }
        let crossSize = max(0, across - crossGap)
        return down ? Block(w: crossSize, h: mainSize, at: at) : Block(w: mainSize, h: crossSize, at: at)
    }
}

/// Projection of the map to the screen. The whole map is in view at the default angle and zoom 1.
public struct SystemMapProjection {
    public static let defaultYaw = -0.12
    public static let defaultPitch = 1.02
    public static let pitchRange = 0.3...1.5

    /// World size of the longer side of the map; keeps the perspective the same for every system.
    private static let world = 900.0
    private static let camera = 1500.0

    private let map: (w: Double, h: Double)
    private let yaw: Double
    private let pitch: Double
    private let unit: Double
    private let scale: Double
    private let offset: (x: Double, y: Double)

    public init(map: SystemMap, yaw: Double, pitch: Double, zoom: Double, panX: Double, panY: Double, viewW: Double, viewH: Double) {
        self.init(w: map.w, h: map.h, yaw: yaw, pitch: pitch, zoom: zoom, panX: panX, panY: panY, viewW: viewW, viewH: viewH)
    }

    /// `home` is the angle at which the whole map fits the view at zoom 1.
    public init(
        w: Double,
        h: Double,
        home: (yaw: Double, pitch: Double) = (Self.defaultYaw, Self.defaultPitch),
        yaw: Double,
        pitch: Double,
        zoom: Double,
        panX: Double,
        panY: Double,
        viewW: Double,
        viewH: Double
    ) {
        map = (w, h)
        self.yaw = yaw
        self.pitch = pitch
        unit = Self.world / max(1, w, h)
        let unit = unit
        let corners = [0, w].flatMap { x in
            [0, h].map { y in
                Self.rotate((x - w / 2) * unit, 0, (h / 2 - y) * unit, yaw: home.yaw, pitch: home.pitch)
            }
        }
        let xs = corners.map(\.x)
        let ys = corners.map(\.y)
        let minX = xs.min()!, maxX = xs.max()!, minY = ys.min()!, maxY = ys.max()!
        let card = SystemMap.cardH * unit
        let fitW = max(80, viewW - 48) / (maxX - minX + card)
        let fitH = max(80, viewH - 96) / (maxY - minY + card * 1.4)
        // A small system is not blown up beyond the size its cards have in 2D.
        scale = min(fitW, fitH, 1.15 / unit) * zoom
        offset = (viewW / 2 + panX - (minX + maxX) / 2 * scale, viewH / 2 - 16 + panY - (minY + maxY) / 2 * scale)
    }

    public func point(_ p: MapPoint) -> (x: Double, y: Double, depth: Double, scale: Double) {
        let r = Self.rotate((p.x - map.w / 2) * unit, p.up * unit, (map.h / 2 - p.y) * unit, yaw: yaw, pitch: pitch)
        return (offset.x + r.x * scale, offset.y + r.y * scale, r.depth, r.scale * unit * scale)
    }

    private static func rotate(_ x: Double, _ up: Double, _ z: Double, yaw: Double, pitch: Double) -> (x: Double, y: Double, depth: Double, scale: Double) {
        let rx = x * cos(yaw) - z * sin(yaw)
        let rz = x * sin(yaw) + z * cos(yaw)
        let depth = rz * cos(pitch) - up * sin(pitch)
        let scale = camera / max(200, camera + depth)
        return (rx * scale, -(rz * sin(pitch) + up * cos(pitch)) * scale, depth, scale)
    }
}
