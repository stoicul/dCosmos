import dCosmosCore
import SwiftUI

/// Shared 2D/3D Unreal-style smoked-glass `GraphicsContext` primitives used across
/// `BlueprintCanvasView`, `SystemArchitectureView`, and `JourneyStudioView`.
enum CanvasGraphics {

    // MARK: - Two-Tier Blueprint Grid & Radial Observatory Spotlight

    static func drawBlueprintGrid(
        ctx: inout GraphicsContext,
        size: CGSize,
        zoom: Double,
        pan: CGSize,
        isLight: Bool,
        accentHex: String
    ) {
        let accent = Color(hex: accentHex)
        let minDim = min(size.width, size.height)
        let maxDim = max(size.width, size.height)

        // Radial observatory stage illumination
        let spotCenter = CGPoint(x: size.width * 0.5, y: size.height * 0.44)
        let spotGradient: Gradient
        if isLight {
            spotGradient = Gradient(stops: [
                .init(color: accent.opacity(0.055), location: 0),
                .init(color: Color(red: 15/255, green: 23/255, blue: 42/255).opacity(0.03), location: 1),
            ])
        } else {
            spotGradient = Gradient(stops: [
                .init(color: accent.opacity(0.095), location: 0),
                .init(color: accent.opacity(0.025), location: 0.55),
                .init(color: Color(red: 2/255, green: 6/255, blue: 16/255).opacity(0.28), location: 1),
            ])
        }
        ctx.fill(
            Path(CGRect(origin: .zero, size: size)),
            with: .radialGradient(
                spotGradient,
                center: spotCenter,
                startRadius: minDim * 0.05,
                endRadius: max(1, maxDim * 0.72)
            )
        )

        // Two-tier Blueprint drafting grid: 28pt minor, 140pt major (5x minor)
        let minor = 28.0 * zoom
        let major = minor * 5.0

        func positiveMod(_ a: Double, _ m: Double) -> Double {
            guard m > 0 else { return 0 }
            let r = a.truncatingRemainder(dividingBy: m)
            return r < 0 ? r + m : r
        }

        if minor >= 11 {
            let minorAlpha = min(1.0, (minor - 11.0) / 14.0) * 0.055
            let minorColor = isLight
                ? Color(red: 15/255, green: 23/255, blue: 42/255).opacity(minorAlpha)
                : Color(red: 148/255, green: 163/255, blue: 184/255).opacity(minorAlpha)

            let ox = positiveMod(pan.width, minor)
            let oy = positiveMod(pan.height, minor)
            var path = Path()
            var x = ox
            while x < size.width {
                let px = x.rounded() + 0.5
                path.move(to: CGPoint(x: px, y: 0))
                path.addLine(to: CGPoint(x: px, y: size.height))
                x += minor
            }
            var y = oy
            while y < size.height {
                let py = y.rounded() + 0.5
                path.move(to: CGPoint(x: 0, y: py))
                path.addLine(to: CGPoint(x: size.width, y: py))
                y += minor
            }
            ctx.stroke(path, with: .color(minorColor), lineWidth: 1)
        }

        if major >= 24 {
            let majorAlpha = isLight ? 0.11 : 0.125
            let ox = positiveMod(pan.width, major)
            let oy = positiveMod(pan.height, major)
            var majorPath = Path()
            var x = ox
            while x < size.width {
                let px = x.rounded() + 0.5
                majorPath.move(to: CGPoint(x: px, y: 0))
                majorPath.addLine(to: CGPoint(x: px, y: size.height))
                x += major
            }
            var y = oy
            while y < size.height {
                let py = y.rounded() + 0.5
                majorPath.move(to: CGPoint(x: 0, y: py))
                majorPath.addLine(to: CGPoint(x: size.width, y: py))
                y += major
            }
            ctx.stroke(majorPath, with: .color(accent.opacity(majorAlpha)), lineWidth: 1)

            // 7pt '+' crosshairs at major intersections
            if major >= 48 {
                let crossAlpha = isLight ? 0.24 : 0.26
                var crossPath = Path()
                var cx = ox
                while cx < size.width {
                    var cy = oy
                    let px = cx.rounded() + 0.5
                    while cy < size.height {
                        let py = cy.rounded() + 0.5
                        crossPath.move(to: CGPoint(x: px - 3.5, y: py))
                        crossPath.addLine(to: CGPoint(x: px + 3.5, y: py))
                        crossPath.move(to: CGPoint(x: px, y: py - 3.5))
                        crossPath.addLine(to: CGPoint(x: px, y: py + 3.5))
                        cy += major
                    }
                    cx += major
                }
                ctx.stroke(crossPath, with: .color(accent.opacity(crossAlpha)), lineWidth: 1)
            }
        }
    }

    // MARK: - Smoked-Glass Blueprint Card

    static func drawGlassCard(
        ctx: inout GraphicsContext,
        rect: CGRect,
        cornerRadius: CGFloat = 10,
        accentColor: Color,
        isLight: Bool,
        isSelected: Bool = false,
        isHovered: Bool = false,
        isPulsing: Bool = false,
        pulsePhase: Double = 0,
        headerHeight: CGFloat = 22
    ) {
        let cardPath = Path(roundedRect: rect, cornerRadius: cornerRadius)

        // 1. Dual-pass outer energy aura when selected, hovered, or pulsing
        let pulseStrength = isPulsing ? (0.45 + 0.55 * (0.5 + 0.5 * sin(pulsePhase * 2 * .pi))) : 0
        let auraStrength = max(isSelected ? 0.85 : 0, isHovered ? 0.65 : 0, pulseStrength)
        if auraStrength > 0.04 {
            ctx.stroke(cardPath, with: .color(accentColor.opacity(0.22 * auraStrength)), lineWidth: 7)
            ctx.stroke(cardPath, with: .color(accentColor.opacity(0.36 * auraStrength)), lineWidth: 3.2)
        }

        // 2. Layered contact drop shadow (no expensive software blur)
        let shadowOffsetY: CGFloat = (isSelected || isHovered) ? 6 : 3
        let shadowRect = rect.offsetBy(dx: 0, dy: shadowOffsetY)
        let shadowColor = isLight
            ? Color(red: 15/255, green: 23/255, blue: 42/255).opacity(0.10)
            : Color(red: 2/255, green: 6/255, blue: 18/255).opacity(0.45)
        ctx.fill(Path(roundedRect: shadowRect, cornerRadius: cornerRadius), with: .color(shadowColor))

        // 3. Vertical smoked-glass linear gradient
        let bodyGradient: Gradient
        if isLight {
            bodyGradient = Gradient(colors: [
                Color.white.opacity(0.96),
                Color(red: 241/255, green: 245/255, blue: 249/255).opacity(0.94),
            ])
        } else {
            let topColor = (isHovered || isSelected)
                ? Color(red: 26/255, green: 35/255, blue: 58/255).opacity(0.95)
                : Color(red: 19/255, green: 27/255, blue: 46/255).opacity(0.93)
            let bottomColor = Color(red: 10/255, green: 15/255, blue: 28/255).opacity(0.96)
            bodyGradient = Gradient(colors: [topColor, bottomColor])
        }
        ctx.fill(
            cardPath,
            with: .linearGradient(
                bodyGradient,
                startPoint: CGPoint(x: rect.minX, y: rect.minY),
                endPoint: CGPoint(x: rect.minX, y: rect.maxY)
            )
        )

        // 4. Clipped tinted header wash + 1pt divider + 2.5pt top luminous filament
        if headerHeight > 0 {
            ctx.drawLayer { layer in
                layer.clip(to: cardPath)

                let headerRect = CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: headerHeight)
                let headerGrad = Gradient(stops: [
                    .init(color: accentColor.opacity(isLight ? 0.18 : 0.32), location: 0),
                    .init(color: accentColor.opacity(isLight ? 0.09 : 0.16), location: 0.65),
                    .init(color: accentColor.opacity(isLight ? 0.04 : 0.06), location: 1),
                ])
                layer.fill(
                    Path(headerRect),
                    with: .linearGradient(
                        headerGrad,
                        startPoint: CGPoint(x: rect.minX, y: rect.minY),
                        endPoint: CGPoint(x: rect.maxX, y: rect.minY + headerHeight)
                    )
                )

                // 1pt divider under header
                layer.fill(
                    Path(CGRect(x: rect.minX, y: rect.minY + headerHeight - 1, width: rect.width, height: 1)),
                    with: .color(accentColor.opacity(isLight ? 0.22 : 0.28))
                )

                // 2.5pt top luminous filament
                let filamentGrad = Gradient(stops: [
                    .init(color: accentColor.opacity(0.95), location: 0),
                    .init(color: accentColor.opacity(0.55), location: 0.7),
                    .init(color: accentColor.opacity(0.15), location: 1),
                ])
                layer.fill(
                    Path(CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: 2.5)),
                    with: .linearGradient(
                        filamentGrad,
                        startPoint: CGPoint(x: rect.minX, y: rect.minY),
                        endPoint: CGPoint(x: rect.maxX, y: rect.minY)
                    )
                )
            }
        }

        // 5. Crisp outer rim stroke
        let rimColor = isSelected
            ? accentColor
            : (isHovered ? accentColor.opacity(0.92) : accentColor.opacity(isLight ? 0.45 : 0.50))
        ctx.stroke(cardPath, with: .color(rimColor), lineWidth: isSelected ? 2.1 : (isHovered ? 1.8 : 1.3))

        // 6. 1pt inner specular highlight
        if rect.width > 8 && rect.height > 8 {
            let innerRect = rect.insetBy(dx: 1, dy: 1)
            let innerColor = isLight ? Color.white.opacity(0.75) : Color.white.opacity(0.075)
            ctx.stroke(
                Path(roundedRect: innerRect, cornerRadius: max(2, cornerRadius - 1)),
                with: .color(innerColor),
                lineWidth: 1
            )
        }
    }

    // MARK: - Rounded Orthogonal / S-Curve Wire Paths

    static func traceRoundedPolyline(points: [CGPoint], cornerRadius: CGFloat = 10) -> Path {
        var path = Path()
        guard let first = points.first else { return path }
        path.move(to: first)

        if points.count == 2 {
            let p0 = points[0]
            let p1 = points[1]
            let dx = p1.x - p0.x
            let dy = p1.y - p0.y
            if abs(dx) > 12 && abs(dy) > 12 {
                let pull = max(24.0, min(abs(dx) * 0.48, 120.0))
                let dir: CGFloat = dx >= 0 ? 1 : -1
                path.addCurve(
                    to: p1,
                    control1: CGPoint(x: p0.x + pull * dir, y: p0.y),
                    control2: CGPoint(x: p1.x - pull * dir, y: p1.y)
                )
            } else {
                path.addLine(to: p1)
            }
            return path
        }

        if points.count > 2 {
            for i in 1..<(points.count - 1) {
                let prev = points[i - 1]
                let cur = points[i]
                let next = points[i + 1]
                let d1 = hypot(cur.x - prev.x, cur.y - prev.y)
                let d2 = hypot(next.x - cur.x, next.y - cur.y)
                let r = min(cornerRadius, d1 * 0.45, d2 * 0.45)
                if r > 0.5 {
                    path.addArc(tangent1End: cur, tangent2End: next, radius: r)
                } else {
                    path.addLine(to: cur)
                }
            }
            if let last = points.last {
                path.addLine(to: last)
            }
        }
        return path
    }

    // MARK: - Port Pins, Arrowheads & Pill Labels

    static func drawPortPin(
        ctx: inout GraphicsContext,
        at point: CGPoint,
        color: Color,
        radius: CGFloat = 3.2
    ) {
        let outer = CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2)
        ctx.fill(Path(ellipseIn: outer), with: .color(color.opacity(0.95)))
        let innerR = max(1.0, radius * 0.45)
        let inner = CGRect(x: point.x - innerR, y: point.y - innerR, width: innerR * 2, height: innerR * 2)
        ctx.fill(Path(ellipseIn: inner), with: .color(Color.white.opacity(0.88)))
    }

    static func drawArrowHead(
        ctx: inout GraphicsContext,
        from: CGPoint,
        to: CGPoint,
        color: Color,
        size: CGFloat = 7
    ) {
        let dx = to.x - from.x
        let dy = to.y - from.y
        let len = hypot(dx, dy)
        guard len > 0.001 else { return }
        let ux = dx / len
        let uy = dy / len
        let px = -uy
        let py = ux
        let wing = size * 0.52

        var tri = Path()
        tri.move(to: to)
        tri.addLine(to: CGPoint(x: to.x - ux * size + px * wing, y: to.y - uy * size + py * wing))
        tri.addLine(to: CGPoint(x: to.x - ux * size - px * wing, y: to.y - uy * size - py * wing))
        tri.closeSubpath()
        ctx.fill(tri, with: .color(color))
    }

    static func drawPillLabel(
        ctx: inout GraphicsContext,
        text: String,
        at center: CGPoint,
        bgColor: Color,
        borderColor: Color,
        textColor: Color
    ) {
        let font = Font.system(size: 9.5, weight: .semibold, design: .monospaced)
        let resolved = ctx.resolve(Text(text).font(font).foregroundColor(textColor))
        let measured = resolved.measure(in: CGSize(width: 280, height: 28))
        let pillW = measured.width + 10
        let pillH = measured.height + 5
        let rect = CGRect(x: center.x - pillW * 0.5, y: center.y - pillH * 0.5, width: pillW, height: pillH)
        let pill = Path(roundedRect: rect, cornerRadius: pillH * 0.5)
        ctx.fill(pill, with: .color(bgColor))
        ctx.stroke(pill, with: .color(borderColor), lineWidth: 1)
        ctx.draw(resolved, at: center, anchor: .center)
    }

    // MARK: - Curve-Locked Tapered Signal Comets

    static func samplePolyline(points: [CGPoint], u: Double) -> CGPoint {
        guard !points.isEmpty else { return .zero }
        if points.count == 1 { return points[0] }
        let clamped = max(0, min(1, u))

        var segLengths: [Double] = []
        var total: Double = 0
        for i in 1..<points.count {
            let l = Double(hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
            segLengths.append(l)
            total += l
        }
        guard total > 0.001 else { return points[0] }

        let target = clamped * total
        var acc: Double = 0
        for i in 0..<segLengths.count {
            let len = segLengths[i]
            if acc + len >= target || i == segLengths.count - 1 {
                let localT = len > 0.001 ? max(0, min(1, (target - acc) / len)) : 0
                let a = points[i]
                let b = points[i + 1]
                return CGPoint(
                    x: a.x + (b.x - a.x) * localT,
                    y: a.y + (b.y - a.y) * localT
                )
            }
            acc += len
        }
        return points.last ?? points[0]
    }

    static func drawPolylineComet(
        ctx: inout GraphicsContext,
        points: [CGPoint],
        phase: Double,
        color: Color,
        scale: Double = 1.0
    ) {
        guard points.count >= 2 else { return }
        let normalizedPhase = phase - floor(phase)
        let tailSegments = 6
        let tailSpan = 0.14

        // 6-segment tapered tail
        for i in 0..<tailSegments {
            let u0 = normalizedPhase - Double(tailSegments - i) * (tailSpan / Double(tailSegments))
            let u1 = normalizedPhase - Double(tailSegments - i - 1) * (tailSpan / Double(tailSegments))
            guard u1 > 0 else { continue }
            let p0 = samplePolyline(points: points, u: max(0, u0))
            let p1 = samplePolyline(points: points, u: min(1, u1))
            let progress = Double(i + 1) / Double(tailSegments)
            var seg = Path()
            seg.move(to: p0)
            seg.addLine(to: p1)
            ctx.stroke(
                seg,
                with: .color(color.opacity(0.18 + 0.68 * progress)),
                style: StrokeStyle(lineWidth: (1.2 + 2.4 * progress) * scale, lineCap: .round)
            )
        }

        // Halo + bright #FEF9C3 head
        let head = samplePolyline(points: points, u: normalizedPhase)
        let haloR = 5.6 * scale
        ctx.fill(
            Path(ellipseIn: CGRect(x: head.x - haloR, y: head.y - haloR, width: haloR * 2, height: haloR * 2)),
            with: .color(color.opacity(0.32))
        )
        let coreR = 2.6 * scale
        ctx.fill(
            Path(ellipseIn: CGRect(x: head.x - coreR, y: head.y - coreR, width: coreR * 2, height: coreR * 2)),
            with: .color(Color(hex: "#FEF9C3"))
        )
    }

    static func sampleCubicBezier(p0: CGPoint, c1: CGPoint, c2: CGPoint, p3: CGPoint, t: Double) -> CGPoint {
        let u = max(0, min(1, t))
        let mu = 1 - u
        let mu2 = mu * mu
        let u2 = u * u
        let x = mu2 * mu * Double(p0.x)
            + 3 * mu2 * u * Double(c1.x)
            + 3 * mu * u2 * Double(c2.x)
            + u2 * u * Double(p3.x)
        let y = mu2 * mu * Double(p0.y)
            + 3 * mu2 * u * Double(c1.y)
            + 3 * mu * u2 * Double(c2.y)
            + u2 * u * Double(p3.y)
        return CGPoint(x: x, y: y)
    }

    static func drawBezierComet(
        ctx: inout GraphicsContext,
        p0: CGPoint,
        c1: CGPoint,
        c2: CGPoint,
        p3: CGPoint,
        phase: Double,
        color: Color,
        scale: Double = 1.0
    ) {
        let normalizedPhase = phase - floor(phase)
        let tailSegments = 6
        let tailSpan = 0.14

        for i in 0..<tailSegments {
            let u0 = normalizedPhase - Double(tailSegments - i) * (tailSpan / Double(tailSegments))
            let u1 = normalizedPhase - Double(tailSegments - i - 1) * (tailSpan / Double(tailSegments))
            guard u1 > 0 else { continue }
            let a = sampleCubicBezier(p0: p0, c1: c1, c2: c2, p3: p3, t: max(0, u0))
            let b = sampleCubicBezier(p0: p0, c1: c1, c2: c2, p3: p3, t: min(1, u1))
            let progress = Double(i + 1) / Double(tailSegments)
            var seg = Path()
            seg.move(to: a)
            seg.addLine(to: b)
            ctx.stroke(
                seg,
                with: .color(color.opacity(0.18 + 0.68 * progress)),
                style: StrokeStyle(lineWidth: (1.2 + 2.4 * progress) * scale, lineCap: .round)
            )
        }

        let head = sampleCubicBezier(p0: p0, c1: c1, c2: c2, p3: p3, t: normalizedPhase)
        let haloR = 5.6 * scale
        ctx.fill(
            Path(ellipseIn: CGRect(x: head.x - haloR, y: head.y - haloR, width: haloR * 2, height: haloR * 2)),
            with: .color(color.opacity(0.32))
        )
        let coreR = 2.6 * scale
        ctx.fill(
            Path(ellipseIn: CGRect(x: head.x - coreR, y: head.y - coreR, width: coreR * 2, height: coreR * 2)),
            with: .color(Color(hex: "#FEF9C3"))
        )
    }
}
