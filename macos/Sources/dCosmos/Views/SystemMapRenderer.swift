import SwiftUI
import dCosmosCore

struct MapEdgeStyle {
    let from: String
    let to: String
    let label: String?
    let color: Color
    let dashed: Bool
    let alpha: Double
    /// Part of the selection, the hovered card or the trace.
    let strong: Bool
}

struct MapCard {
    let id: String
    let rect: CGRect
    let scale: Double
    let depth: Double
}

/// Draws the framed system as a tilted model.
struct SystemMapRenderer {
    let map: SystemMap
    let projection: SystemMapProjection
    let theme: CosmosTheme
    /// Frame of the project that is open, drawn stronger than the others.
    let openFrameId: String?

    /// Cards on the screen, the nearest one last.
    var cards: [MapCard] {
        map.cards.map { id, p in
            let c = projection.point(p)
            let w = SystemMap.cardW * c.scale
            let h = SystemMap.cardH * c.scale
            return MapCard(id: id, rect: CGRect(x: c.x - w / 2, y: c.y - h / 2, width: w, height: h), scale: c.scale, depth: c.depth)
        }
        .sorted { ($0.depth, $0.id) > ($1.depth, $1.id) }
    }

    func draw(
        ctx: inout GraphicsContext,
        edges: [MapEdgeStyle],
        phase: Double?,
        animateAll: Bool,
        drawCard: (inout GraphicsContext, MapCard) -> Void
    ) {
        for f in map.frames { drawFrame(f, ctx: &ctx) }
        for f in map.frames { drawTitle(f, ctx: &ctx) }

        let cards = self.cards
        let rects = Dictionary(cards.map { ($0.id, $0.rect) }, uniquingKeysWith: { first, _ in first })
        var labels: [(text: String, at: CGPoint, color: Color)] = []
        let ordered = edges.filter { !$0.strong } + edges.filter { $0.strong }
        for (i, e) in ordered.enumerated() {
            guard let a = map.anchor(e.from, toward: e.to), let b = map.anchor(e.to, toward: e.from) else { continue }
            let arch = min(150, hypot(b.x - a.x, b.y - a.y) * 0.2)
            func point(_ u: Double) -> CGPoint {
                let p = projection.point(MapPoint(
                    x: a.x + (b.x - a.x) * u,
                    y: a.y + (b.y - a.y) * u,
                    up: a.up + (b.up - a.up) * u + arch * 4 * u * (1 - u)
                ))
                return CGPoint(x: p.x, y: p.y)
            }
            let pts = (0...32).map { point(Double($0) / 32) }
            // Stop at the border of the card, so the arrow is visible.
            var last = pts.count - 1
            if let goal = rects[e.to]?.insetBy(dx: -2, dy: -2) {
                while last > 1 && goal.contains(pts[last]) { last -= 1 }
            }
            var path = Path()
            path.move(to: pts[0])
            for p in pts[1...last] { path.addLine(to: p) }
            if e.strong { ctx.stroke(path, with: .color(e.color.opacity(0.25)), lineWidth: 7) }
            let style = StrokeStyle(lineWidth: e.strong ? 2.6 : 1.5, dash: e.dashed ? [6, 4] : [])
            ctx.stroke(path, with: .color(e.color.opacity(e.alpha)), style: style)
            drawArrow(tip: pts[last], from: pts[max(0, last - 2)], size: e.strong ? 11 : 8, color: e.color.opacity(e.alpha), ctx: &ctx)
            if let phase, e.strong || animateAll {
                let p = point((phase * 0.5 + Double(i) * 0.13).truncatingRemainder(dividingBy: 1))
                ctx.fill(Path(ellipseIn: CGRect(x: p.x - 3, y: p.y - 3, width: 6, height: 6)), with: .color(Color(hex: "#FDE68A")))
            }
            if e.strong, let label = e.label, !label.isEmpty {
                labels.append((label.count > 44 ? label.prefix(43) + "…" : label, pts[16], e.color))
            }
        }

        for card in cards { drawCard(&ctx, card) }

        for l in labels {
            let text = ctx.resolve(Text(l.text).font(.system(size: 11, weight: .semibold)).foregroundColor(Color(hex: theme.textPrimaryHex)))
            let size = text.measure(in: CGSize(width: 400, height: 40))
            let box = CGRect(x: l.at.x - size.width / 2 - 7, y: l.at.y - size.height / 2 - 3, width: size.width + 14, height: size.height + 6)
            let pill = Path(roundedRect: box, cornerRadius: box.height / 2)
            ctx.fill(pill, with: .color(Color(hex: theme.panelHex).opacity(0.95)))
            ctx.stroke(pill, with: .color(l.color.opacity(0.65)), lineWidth: 1)
            ctx.draw(text, at: l.at, anchor: .center)
        }
    }

    private func corners(_ f: MapFrame, up: Double) -> [CGPoint] {
        [(f.x, f.y), (f.x + f.w, f.y), (f.x + f.w, f.y + f.h), (f.x, f.y + f.h)].map { x, y in
            let p = projection.point(MapPoint(x: x, y: y, up: up))
            return CGPoint(x: p.x, y: p.y)
        }
    }

    private func polygon(_ pts: [CGPoint]) -> Path {
        var p = Path()
        p.move(to: pts[0])
        for q in pts.dropFirst() { p.addLine(to: q) }
        p.closeSubpath()
        return p
    }

    private func drawFrame(_ f: MapFrame, ctx: inout GraphicsContext) {
        let top = corners(f, up: f.top)
        let bottom = corners(f, up: f.top - SystemMap.frameLift * 0.7)
        let color = Color(hex: f.colorHex)
        let isOpen = f.id == openFrameId
        for i in 0..<4 {
            let j = (i + 1) % 4
            let side = polygon([top[i], top[j], bottom[j], bottom[i]])
            ctx.fill(side, with: .color(Color(hex: theme.isLight ? "#DBE3EF" : "#0B1020")))
            ctx.fill(side, with: .color(color.opacity(0.22)))
        }
        let face = polygon(top)
        ctx.fill(face, with: .color(Color(hex: theme.isLight ? "#F8FAFC" : "#10172A")))
        ctx.fill(face, with: .color(color.opacity(isOpen ? 0.14 : 0.07)))
        ctx.stroke(face, with: .color(color.opacity(isOpen ? 1 : 0.6)), lineWidth: isOpen ? 2.4 : 1.4)
    }

    private func drawTitle(_ f: MapFrame, ctx: inout GraphicsContext) {
        let p = projection.point(MapPoint(x: f.x + 18, y: f.y + 26, up: f.top))
        let end = projection.point(MapPoint(x: f.x + f.w - 10, y: f.y + 26, up: f.top))
        let size = max(10, min(20, 19 * p.scale))
        let text = Text(f.label).font(.system(size: size, weight: .bold)).foregroundColor(Color(hex: theme.textPrimaryHex))
        ctx.draw(text, in: CGRect(x: p.x, y: p.y - size * 0.65, width: max(24, end.x - p.x), height: size * 1.4))
    }

    private func drawArrow(tip: CGPoint, from: CGPoint, size: Double, color: Color, ctx: inout GraphicsContext) {
        let angle = atan2(tip.y - from.y, tip.x - from.x)
        func corner(_ turn: Double) -> CGPoint {
            CGPoint(x: tip.x - size * cos(angle + turn), y: tip.y - size * sin(angle + turn))
        }
        ctx.fill(polygon([tip, corner(-0.45), corner(0.45)]), with: .color(color))
    }
}
