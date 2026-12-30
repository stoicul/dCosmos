import dCosmosCore
import SwiftUI

enum FlowPalette {
    /// Warm colors are kept for impact, so projects never use them.
    private static let projects = ["#60a5fa", "#a78bfa", "#2dd4bf", "#f472b6", "#a3e635", "#22d3ee", "#c084fc", "#94a3b8"]
    private static let stores = "#34d399"
    private static let impact = ["#f43f5e", "#fb7a3c", "#fbbf24", "#d9b95b"]

    static func project(_ index: Int) -> String { index < 0 ? stores : projects[index % projects.count] }
    static func impact(_ distance: Int) -> String { impact[min(distance, impact.count - 1)] }

    /// The color mixed with the background: 1 is the full color.
    static func shade(_ hex: String, _ strength: Double, isLight: Bool) -> Color {
        let value = Int(hex.dropFirst(), radix: 16) ?? 0
        let background = isLight ? 1.0 : 12.0 / 255
        func part(_ shift: Int) -> Double { Double((value >> shift) & 255) / 255 * strength + background * (1 - strength) }
        return Color(red: part(16), green: part(8), blue: part(0))
    }
}

/// Draws the data flow as a river (2D) or as a city (3D).
struct DataFlowRenderer {
    let picture: FlowPicture
    let highlight: FlowHighlight?
    let selected: String?
    let hovered: String?
    let isLight: Bool
    /// Seconds, or nil when nothing should move.
    let time: Double?

    private var ink: Color { Color(hex: isLight ? "#0f172a" : "#f1f5f9") }
    private var softInk: Color { Color(hex: isLight ? "#475569" : "#94a3b8") }
    private var paper: Color { Color(hex: isLight ? "#ffffff" : "#111a2e") }
    private var dot: Color { isLight ? ink : .white }

    private func color(_ n: FlowNode) -> String {
        if highlight?.kind == .impact, let step = highlight?.nodes[n.id] { return FlowPalette.impact(step) }
        return FlowPalette.project(n.project)
    }

    private func isLit(_ id: String) -> Bool { highlight.map { $0.nodes[id] != nil } ?? true }

    private enum Strength: Int { case hidden, faint, normal, strong }

    /// Lines from a hovered node light up on their own, so a glance does not need a click.
    private func strength(_ l: FlowLink) -> Strength {
        let isMine = hovered != nil && (l.from == hovered || l.to == hovered)
        if let highlight {
            if highlight.links.contains(l.id) { return .strong }
            return l.kind == .package ? .hidden : .faint
        }
        if l.kind == .package && !isMine { return .hidden }
        return hovered == nil ? .normal : isMine ? .strong : .faint
    }

    /// Text on one line, shortened to fit.
    private func label(_ text: String, size: Double, weight: Font.Weight, color: Color, maxWidth: Double, in ctx: GraphicsContext)
        -> (text: GraphicsContext.ResolvedText, size: CGSize) {
        func resolve(_ s: String) -> (GraphicsContext.ResolvedText, CGSize) {
            let t = ctx.resolve(Text(s).font(.system(size: size, weight: weight)).foregroundColor(color))
            return (t, t.measure(in: CGSize(width: 2000, height: 100)))
        }
        var fitted = resolve(text)
        var count = text.count
        while fitted.1.width > maxWidth, count > 1 {
            count = max(1, min(count - 1, Int(Double(count) * maxWidth / fitted.1.width)))
            fitted = resolve(text.prefix(count).trimmingCharacters(in: .whitespaces) + "…")
        }
        return fitted
    }

    private func dots(_ points: [CGPoint], radius: Double, in ctx: GraphicsContext) {
        for p in points {
            ctx.fill(Path(ellipseIn: CGRect(x: p.x - radius, y: p.y - radius, width: radius * 2, height: radius * 2)), with: .color(dot))
        }
    }

    /// Position of a moving dot. A change travels against the calls: from the API back to its callers.
    private func progress(_ value: Double) -> Double {
        let u = value.truncatingRemainder(dividingBy: 1)
        return highlight?.kind == .impact ? 1 - u : u
    }

    // MARK: - River

    /// Draws in layout coordinates; the context is already moved and scaled.
    func drawRiver(_ layout: RiverLayout, boxes: [String: FlowBox], zoom: Double, in ctx: GraphicsContext) {
        for c in layout.columns {
            let title = label(c.title, size: 14, weight: .bold, color: softInk, maxWidth: 300, in: ctx)
            ctx.draw(title.text, at: CGPoint(x: c.x, y: 10), anchor: .leading)
        }
        for g in layout.groups {
            let color = Color(hex: FlowPalette.project(g.project))
            let frame = Path(roundedRect: CGRect(x: g.box.x, y: g.box.y, width: g.box.w, height: g.box.h), cornerRadius: 12)
            ctx.fill(frame, with: .color(color.opacity(0.07)))
            ctx.stroke(frame, with: .color(color.opacity(0.35)), lineWidth: 1)
            let title = label(g.label, size: 12.5, weight: .bold, color: color, maxWidth: g.box.w - 20, in: ctx)
            ctx.draw(title.text, at: CGPoint(x: g.box.x + 11, y: g.box.y + 15), anchor: .leading)
        }

        let byId = Dictionary(uniqueKeysWithValues: picture.nodes.map { ($0.id, $0) })
        let ribbons = layout.ribbons.map { ($0, strength($0.link)) }
        for level in [Strength.faint, .normal, .strong] {
            for (r, strength) in ribbons where strength == level {
                guard let a = boxes[r.link.from], let b = boxes[r.link.to], let na = byId[r.link.from], let nb = byId[r.link.to] else { continue }
                // Follow the boxes while they move to a new place.
                let start = CGPoint(x: r.x0, y: r.y0 + a.y - layout.boxes[r.link.from]!.y)
                let end = CGPoint(x: r.x1, y: r.y1 + b.y - layout.boxes[r.link.to]!.y)
                drawRibbon(r, strength, from: start, to: end, colors: (color(na), color(nb)), in: ctx)
            }
        }
        for n in picture.nodes {
            if let b = boxes[n.id] { drawCard(n, b, zoom: zoom, in: ctx) }
        }
    }

    private func drawRibbon(_ r: RiverLayout.Ribbon, _ strength: Strength, from start: CGPoint, to end: CGPoint, colors: (String, String), in ctx: GraphicsContext) {
        let isInside = r.x0 == r.x1
        let bend = isInside ? 90 : (r.x1 - r.x0) / 2
        let c0 = CGPoint(x: start.x + bend, y: start.y)
        let c1 = CGPoint(x: isInside ? end.x + bend : end.x - bend, y: end.y)
        var path = Path()
        path.move(to: start)
        path.addCurve(to: end, control1: c0, control2: c1)
        let isDashed = r.link.kind == .uses || r.link.kind == .package
        let alpha = strength == .strong ? 0.62 : strength == .faint ? 0.05 : isDashed ? 0.16 : 0.3
        ctx.stroke(
            path,
            with: .linearGradient(
                Gradient(colors: [Color(hex: colors.0).opacity(alpha), Color(hex: colors.1).opacity(alpha)]),
                startPoint: CGPoint(x: r.x0, y: 0),
                endPoint: CGPoint(x: isInside ? r.x0 + 1 : r.x1, y: 0)
            ),
            style: StrokeStyle(lineWidth: max(1.5, r.size), dash: isDashed ? [5, 4] : [])
        )
        guard strength == .strong, let time else { return }
        let count = min(4, 1 + r.link.count / 6)
        dots((0..<count).map { i in
            let u = progress(time * 0.35 + Double(i) / Double(count) + (r.y0 * 7).truncatingRemainder(dividingBy: 10) / 10)
            let v = 1 - u
            func mix(_ p: KeyPath<CGPoint, CGFloat>) -> Double {
                v * v * v * start[keyPath: p] + 3 * v * v * u * c0[keyPath: p] + 3 * v * u * u * c1[keyPath: p] + u * u * u * end[keyPath: p]
            }
            return CGPoint(x: mix(\.x), y: mix(\.y))
        }, radius: 2.6, in: ctx)
    }

    private func drawCard(_ n: FlowNode, _ b: FlowBox, zoom: Double, in ctx: GraphicsContext) {
        var ctx = ctx
        ctx.opacity = isLit(n.id) ? 1 : 0.26
        let color = Color(hex: color(n))
        let rect = CGRect(x: b.x, y: b.y, width: b.w, height: b.h)
        let card = Path(roundedRect: rect, cornerRadius: 7)
        ctx.fill(card, with: .color(paper))
        ctx.fill(card, with: .color(color.opacity(highlight != nil && isLit(n.id) ? 0.3 : 0.15)))
        var edge = ctx
        edge.clip(to: card)
        edge.fill(Path(CGRect(x: b.x, y: b.y, width: 4, height: b.h)), with: .color(color))
        let isActive = n.id == selected || n.id == hovered
        ctx.stroke(
            card,
            with: .color(isActive ? ink : color.opacity(0.75)),
            style: StrokeStyle(lineWidth: n.id == selected ? 2.4 / min(1, zoom) : 1.1, dash: n.kind == .more ? [4, 3] : [])
        )
        let middle = b.y + b.h / 2
        let tag = label(tag(n), size: 11, weight: .semibold, color: softInk, maxWidth: 80, in: ctx)
        ctx.draw(tag.text, at: CGPoint(x: b.x + b.w - 9, y: middle), anchor: .trailing)
        let name = label(n.name, size: 13, weight: .semibold, color: ink, maxWidth: b.w - tag.size.width - 32, in: ctx)
        ctx.draw(name.text, at: CGPoint(x: b.x + 13, y: middle), anchor: .leading)
    }

    private func tag(_ n: FlowNode) -> String {
        if highlight?.kind == .impact, let step = highlight?.nodes[n.id] {
            return step == 0 ? "changed" : step == 1 ? "1 step" : "\(step) steps"
        }
        if n.kind == .store { return n.items.isEmpty ? "" : n.items.count == 1 ? "1 table" : "\(n.items.count) tables" }
        return n.weight >= 1 ? "\(Int(n.weight.rounded()))" : ""
    }

    // MARK: - City

    func drawCity(_ layout: CityLayout, boxes: [String: FlowBox], heights: [String: Double], projection: SystemMapProjection, in ctx: GraphicsContext) {
        for g in layout.groups { drawPlatform(g, projection, in: ctx) }
        let byId = Dictionary(uniqueKeysWithValues: picture.nodes.map { ($0.id, $0) })
        for block in CityBlock.project(boxes, heights: heights, by: projection) {
            if let n = byId[block.id] { drawBlock(block, n, in: ctx) }
        }
        // Project names stay readable from every side, so they are drawn over the blocks.
        for g in layout.groups {
            let p = projection.point(MapPoint(x: g.box.x + 18, y: g.box.y + 28, up: CityBlock.ground))
            let size = max(11, min(20, 25 * p.scale))
            let color = Color(hex: FlowPalette.project(g.project))
            let title = label(g.label, size: size, weight: .bold, color: color, maxWidth: 400, in: ctx)
            let back = CGRect(x: p.x - 4, y: p.y - title.size.height / 2, width: title.size.width + 8, height: title.size.height)
            ctx.fill(Path(roundedRect: back, cornerRadius: 4), with: .color(paper.opacity(0.78)))
            ctx.draw(title.text, at: CGPoint(x: p.x, y: p.y), anchor: .leading)
        }

        func roof(_ id: String) -> MapPoint? {
            boxes[id].map { MapPoint(x: $0.x + $0.w / 2, y: $0.y + $0.h / 2, up: CityBlock.ground + (heights[id] ?? 0)) }
        }
        let arcs = picture.links.enumerated().map { ($0.offset, $0.element, strength($0.element)) }
        for level in [Strength.normal, .strong] {
            for (i, l, strength) in arcs where strength == level && !(level == .normal && l.kind == .uses) {
                guard let a = roof(l.from), let b = roof(l.to), let na = byId[l.from], let nb = byId[l.to] else { continue }
                drawArc(l, isStrong: level == .strong, index: i, from: a, to: b, colors: (color(na), color(nb)), projection, in: ctx)
            }
        }
        drawNames(roof, projection, in: ctx)
    }

    private func polygon(_ points: [CGPoint]) -> Path {
        var p = Path()
        p.move(to: points[0])
        for q in points.dropFirst() { p.addLine(to: q) }
        p.closeSubpath()
        return p
    }

    private func drawPlatform(_ g: FlowGroup, _ projection: SystemMapProjection, in ctx: GraphicsContext) {
        let hex = FlowPalette.project(g.project)
        let top = CityBlock.corners(of: g.box, up: CityBlock.ground, by: projection)
        let bottom = CityBlock.corners(of: g.box, up: 0, by: projection)
        for i in 0..<4 {
            let j = (i + 1) % 4
            ctx.fill(polygon([top[i], top[j], bottom[j], bottom[i]]), with: .color(FlowPalette.shade(hex, 0.26, isLight: isLight)))
        }
        let face = polygon(top)
        ctx.fill(face, with: .color(Color(hex: isLight ? "#f8fafc" : "#0f172a")))
        ctx.fill(face, with: .color(Color(hex: hex).opacity(0.08)))
        ctx.stroke(face, with: .color(Color(hex: hex).opacity(0.6)), lineWidth: 1.3)
    }

    private func drawBlock(_ block: CityBlock, _ n: FlowNode, in ctx: GraphicsContext) {
        let lit = isLit(n.id)
        let strength = lit ? 1 : 0.35
        let hex = color(n)
        var ctx = ctx
        ctx.opacity = lit ? 1 : 0.5
        for side in block.sides {
            let by = side.isDark ? 0.42 : 0.56
            let ys = side.points.map(\.y)
            ctx.fill(polygon(side.points), with: .linearGradient(
                Gradient(colors: [
                    FlowPalette.shade(hex, by * strength + 0.06, isLight: isLight),
                    FlowPalette.shade(hex, by * strength * 0.45, isLight: isLight),
                ]),
                startPoint: CGPoint(x: 0, y: ys.min()!),
                endPoint: CGPoint(x: 0, y: ys.max()!)
            ))
        }
        let isActive = n.id == selected || n.id == hovered
        let top = polygon(block.top)
        ctx.fill(top, with: .color(FlowPalette.shade(hex, 0.86 * strength, isLight: isLight)))
        ctx.stroke(top, with: .color(isActive ? ink : Color(hex: hex).opacity(lit ? 1 : 0.4)), lineWidth: isActive ? 2.4 : 1)
    }

    private func drawArc(
        _ l: FlowLink, isStrong: Bool, index: Int, from a: MapPoint, to b: MapPoint, colors: (String, String),
        _ projection: SystemMapProjection, in ctx: GraphicsContext
    ) {
        let arch = 40 + min(210, hypot(b.x - a.x, b.y - a.y) * 0.22)
        func point(_ u: Double) -> CGPoint {
            let up = a.up + (b.up - a.up) * u + arch * 4 * u * (1 - u)
            let p = projection.point(MapPoint(x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, up: up))
            return CGPoint(x: p.x, y: p.y)
        }
        var path = Path()
        path.move(to: point(0))
        for k in 1...28 { path.addLine(to: point(Double(k) / 28)) }
        let width = 1 + min(6, Double(l.count).squareRoot())
        if isStrong { ctx.stroke(path, with: .color(Color(hex: colors.1).opacity(0.18)), lineWidth: width + 7) }
        let alpha = isStrong ? 0.95 : 0.34
        ctx.stroke(
            path,
            with: .linearGradient(
                Gradient(colors: [Color(hex: colors.0).opacity(alpha), Color(hex: colors.1).opacity(alpha)]),
                startPoint: point(0),
                endPoint: point(1)
            ),
            style: StrokeStyle(lineWidth: isStrong ? width : width * 0.7, dash: l.kind == .uses || l.kind == .package ? [5, 4] : [])
        )
        if isStrong, let time {
            dots([0, 0.5].map { point(progress(time * 0.4 + $0 + Double(index) * 0.137)) }, radius: 3, in: ctx)
        }
    }

    /// Names, the most important first; a name that would cover another one is left out.
    private func drawNames(_ roof: (String) -> MapPoint?, _ projection: SystemMapProjection, in ctx: GraphicsContext) {
        func rank(_ n: FlowNode) -> Double {
            let step = highlight?.nodes[n.id].map { 1e4 - 100 * Double(abs($0)) } ?? 0
            return (n.id == selected || n.id == hovered ? 1e6 : 0) + step + n.weight
        }
        var taken: [CGRect] = []
        for n in picture.nodes.sorted(by: { (rank($0), $0.id) > (rank($1), $1.id) }) {
            let isMain = n.id == selected || n.id == hovered
            guard isLit(n.id) || n.id == hovered, let at = roof(n.id) else { continue }
            let p = projection.point(at)
            let size = max(10.5, min(15, 19 * p.scale))
            let name = label(n.name, size: size, weight: .semibold, color: ink, maxWidth: 150, in: ctx)
            let w = name.size.width + 12
            let box = CGRect(x: p.x - w / 2, y: p.y - size * 0.85, width: w, height: size * 1.7)
            if !isMain && taken.contains(where: { $0.intersects(box) }) { continue }
            taken.append(box)
            let pill = Path(roundedRect: box, cornerRadius: box.height / 2)
            ctx.fill(pill, with: .color(paper.opacity(0.88)))
            ctx.stroke(pill, with: .color(Color(hex: color(n)).opacity(isMain ? 1 : 0.55)), lineWidth: isMain ? 1.8 : 1)
            ctx.draw(name.text, at: CGPoint(x: p.x, y: p.y), anchor: .center)
        }
    }
}
