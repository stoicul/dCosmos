#!/usr/bin/env swift
import AppKit
import Foundation

let fm = FileManager.default
let iconsetURL = URL(fileURLWithPath: "Assets/AppIcon.iconset")
try? fm.createDirectory(at: iconsetURL, withIntermediateDirectories: true)

func renderIcon(size: Int, outputURL: URL) {
    let s = CGFloat(size)
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: size,
        pixelsHigh: size,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    if let ctx = NSGraphicsContext.current?.cgContext {
        let center = CGPoint(x: s / 2, y: s / 2)

        // 1. Rounded dark-navy background card (#121726) with Indigo border (#6366F1 @ 86%)
        let cardRect = CGRect(x: s * 0.06, y: s * 0.06, width: s * 0.88, height: s * 0.88)
        let bgPath = CGPath(
            roundedRect: cardRect,
            cornerWidth: s * 0.22,
            cornerHeight: s * 0.22,
            transform: nil
        )
        ctx.addPath(bgPath)
        ctx.setFillColor(NSColor(srgbRed: 0.071, green: 0.090, blue: 0.149, alpha: 1.0).cgColor)
        ctx.fillPath()

        ctx.addPath(bgPath)
        ctx.setStrokeColor(NSColor(srgbRed: 0.388, green: 0.400, blue: 0.945, alpha: 0.86).cgColor)
        ctx.setLineWidth(max(1.2, s * 0.022))
        ctx.strokePath()

        // 2. Dual crossed orbital ellipses matching BrandLogo.tsx (-35° Gold & +35° Sky in SVG Y-down)
        //    In CoreGraphics Y-up, +35° tilts up-right (matching SVG -35°), -35° tilts down-right (matching SVG +35°).
        let rx = s * 0.38
        let ry = s * 0.125
        let orbitRect = CGRect(x: -rx, y: -ry, width: rx * 2, height: ry * 2)

        ctx.saveGState()
        ctx.translateBy(x: center.x, y: center.y)
        ctx.rotate(by: 35.0 * .pi / 180.0)
        ctx.setStrokeColor(NSColor(srgbRed: 0.980, green: 0.800, blue: 0.082, alpha: 1.0).cgColor)
        ctx.setLineWidth(max(1.5, s * 0.038))
        ctx.strokeEllipse(in: orbitRect)
        ctx.restoreGState()

        ctx.saveGState()
        ctx.translateBy(x: center.x, y: center.y)
        ctx.rotate(by: -35.0 * .pi / 180.0)
        ctx.setStrokeColor(NSColor(srgbRed: 0.220, green: 0.741, blue: 0.973, alpha: 0.92).cgColor)
        ctx.setLineWidth(max(1.5, s * 0.038))
        ctx.strokeEllipse(in: orbitRect)
        ctx.restoreGState()

        // 3. Planet core with radial indigo gradient (#3730A3 -> #141A29) and #818CF8 border
        let coreR = s * 0.225
        let coreRect = CGRect(x: center.x - coreR, y: center.y - coreR, width: coreR * 2, height: coreR * 2)
        ctx.saveGState()
        ctx.addEllipse(in: coreRect)
        ctx.clip()
        let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()
        let gradColors = [
            NSColor(srgbRed: 0.216, green: 0.188, blue: 0.639, alpha: 1.0).cgColor,
            NSColor(srgbRed: 0.078, green: 0.102, blue: 0.161, alpha: 1.0).cgColor,
        ] as CFArray
        if let gradient = CGGradient(colorsSpace: colorSpace, colors: gradColors, locations: [0.0, 1.0]) {
            let gradCenter = CGPoint(x: center.x - coreR * 0.18, y: center.y + coreR * 0.28)
            ctx.drawRadialGradient(
                gradient,
                startCenter: gradCenter,
                startRadius: 0,
                endCenter: gradCenter,
                endRadius: coreR * 1.28,
                options: [.drawsAfterEndLocation]
            )
        }
        ctx.restoreGState()

        ctx.setStrokeColor(NSColor(srgbRed: 0.506, green: 0.549, blue: 0.973, alpha: 1.0).cgColor)
        ctx.setLineWidth(max(1.6, s * 0.046))
        ctx.strokeEllipse(in: coreRect)

        // 4. 's' glyph, the same stroked curve as BrandLogo.tsx (#F0F9FF), flipped to CoreGraphics Y-up
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * s, y: y * s) }
        let glyph = CGMutablePath()
        glyph.move(to: pt(0.574, 0.564))
        glyph.addCurve(to: pt(0.500, 0.610), control1: pt(0.562, 0.596), control2: pt(0.534, 0.610))
        glyph.addCurve(to: pt(0.426, 0.556), control1: pt(0.456, 0.610), control2: pt(0.426, 0.588))
        glyph.addCurve(to: pt(0.500, 0.500), control1: pt(0.426, 0.520), control2: pt(0.462, 0.509))
        glyph.addCurve(to: pt(0.574, 0.444), control1: pt(0.538, 0.491), control2: pt(0.574, 0.480))
        glyph.addCurve(to: pt(0.500, 0.390), control1: pt(0.574, 0.412), control2: pt(0.544, 0.390))
        glyph.addCurve(to: pt(0.426, 0.436), control1: pt(0.466, 0.390), control2: pt(0.438, 0.404))
        ctx.addPath(glyph)
        ctx.setStrokeColor(NSColor(srgbRed: 0.941, green: 0.976, blue: 1.0, alpha: 1.0).cgColor)
        ctx.setLineWidth(s * 0.062)
        ctx.setLineCap(.round)
        ctx.setLineJoin(.round)
        ctx.strokePath()

        // 5. Glowing orbital satellite dots + outer halos (Gold upper-right, Sky Blue upper-left)
        let goldSat = CGPoint(x: s * 0.80, y: s * 0.71)
        let goldHaloR = s * 0.044
        ctx.setFillColor(NSColor(srgbRed: 0.980, green: 0.800, blue: 0.082, alpha: 0.28).cgColor)
        ctx.fillEllipse(in: CGRect(x: goldSat.x - goldHaloR, y: goldSat.y - goldHaloR, width: goldHaloR * 2, height: goldHaloR * 2))
        let goldDotR = s * 0.025
        ctx.setFillColor(NSColor(srgbRed: 0.980, green: 0.800, blue: 0.082, alpha: 1.0).cgColor)
        ctx.fillEllipse(in: CGRect(x: goldSat.x - goldDotR, y: goldSat.y - goldDotR, width: goldDotR * 2, height: goldDotR * 2))

        let skySat = CGPoint(x: s * 0.20, y: s * 0.71)
        let skyHaloR = s * 0.040
        ctx.setFillColor(NSColor(srgbRed: 0.220, green: 0.741, blue: 0.973, alpha: 0.28).cgColor)
        ctx.fillEllipse(in: CGRect(x: skySat.x - skyHaloR, y: skySat.y - skyHaloR, width: skyHaloR * 2, height: skyHaloR * 2))
        let skyDotR = s * 0.023
        ctx.setFillColor(NSColor(srgbRed: 0.220, green: 0.741, blue: 0.973, alpha: 1.0).cgColor)
        ctx.fillEllipse(in: CGRect(x: skySat.x - skyDotR, y: skySat.y - skyDotR, width: skyDotR * 2, height: skyDotR * 2))
    }
    NSGraphicsContext.restoreGraphicsState()

    if let pngData = rep.representation(using: .png, properties: [:]) {
        try? pngData.write(to: outputURL)
    }
}

let sizes: [(name: String, px: Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024),
]

for entry in sizes {
    renderIcon(size: entry.px, outputURL: iconsetURL.appendingPathComponent(entry.name))
}
renderIcon(size: 512, outputURL: URL(fileURLWithPath: "Assets/app_icon.png"))
print("Generated Assets/AppIcon.iconset")
