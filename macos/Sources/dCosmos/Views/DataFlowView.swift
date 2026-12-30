import AppKit
import dCosmosCore
import SwiftUI

/// Moves boxes and heights from the last picture to the next one.
private final class FlowMotion {
    private var boxes: [String: FlowBox] = [:]
    private var heights: [String: Double] = [:]
    private var last = Date()
    private var is3D = false

    func step(to goal: [String: FlowBox], heights goalHeights: [String: Double], is3D: Bool, moves: Bool) -> ([String: FlowBox], [String: Double]) {
        let now = Date()
        // The two views place nodes differently: do not slide from one to the other.
        if is3D != self.is3D { (boxes, heights) = ([:], [:]) }
        self.is3D = is3D
        let k = moves ? 1 - exp(-min(0.1, now.timeIntervalSince(last)) / 0.09) : 1
        last = now
        func ease(_ a: Double, _ b: Double) -> Double { a + (b - a) * k }
        boxes = Dictionary(uniqueKeysWithValues: goal.map { id, b in
            guard let a = boxes[id] else { return (id, b) }
            return (id, FlowBox(x: ease(a.x, b.x), y: ease(a.y, b.y), w: b.w, h: ease(a.h, b.h)))
        })
        heights = Dictionary(uniqueKeysWithValues: goalHeights.map { id, h in (id, ease(heights[id] ?? 0, h)) })
        return (boxes, heights)
    }
}

/// Shows which screen calls which endpoint, where the data goes, and what a change can affect.
struct DataFlowView: View {
    @ObservedObject var state: DataFlowState
    let theme: CosmosTheme
    let accent: String

    private struct Camera {
        var x: Double
        var y: Double
        var zoom: Double
    }

    private struct Orbit {
        var yaw = -0.24
        var pitch = 0.9
        var zoom = 1.0
        var panX = 0.0
        var panY = 34.0
    }

    /// Space for the legend below the picture.
    private static let legendHeight = 50.0

    /// Nil while the whole river is in view.
    @State private var camera: Camera?
    @State private var orbit = Orbit()
    @State private var dragStart: (camera: Camera, orbit: Orbit, moves: Bool)?
    @State private var pinchStart: Double?
    @State private var hovered: String?
    @State private var settledVersion = -1
    @State private var motion = FlowMotion()

    private var isEmpty: Bool { state.graph?.nodes.isEmpty ?? true }

    var body: some View {
        HStack(spacing: 0) {
            ZStack(alignment: .bottomLeading) {
                if isEmpty { note } else {
                    GeometryReader { geo in canvas(geo.size) }
                    legend.padding(12)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            if !isEmpty {
                Divider()
                DataFlowPanel(state: state, theme: theme, accent: accent).frame(width: 300)
            }
        }
        .background(Color(hex: theme.bgHex))
        .onChange(of: state.version) { _ in
            camera = nil
            if let id = hovered, state.picture?.shownAs.values.contains(id) != true { hovered = nil }
        }
    }

    private var note: some View {
        HStack(spacing: 8) {
            if state.graph == nil {
                ProgressView().controlSize(.small)
                Text("Reading calls, endpoints and tables…")
            } else {
                Text("No calls between screens, endpoints or tables were found in this workspace.")
            }
        }
        .font(.callout)
        .foregroundColor(Color(hex: theme.textSecondaryHex))
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: - Canvas

    private func fitted(_ river: RiverLayout, _ size: CGSize) -> Camera {
        let (w, h) = (Double(size.width), Double(size.height) - Self.legendHeight)
        let zoom = max(0.05, min(1.25, (w - 64) / max(1, river.w), (h - 24) / max(1, river.h)))
        return Camera(x: (w - river.w * zoom) / 2, y: (h + 24 - river.h * zoom) / 2, zoom: zoom)
    }

    private func currentCamera(_ size: CGSize) -> Camera {
        camera ?? state.river.map { fitted($0, size) } ?? Camera(x: 0, y: 0, zoom: 1)
    }

    private func projection(_ city: CityLayout, _ size: CGSize) -> SystemMapProjection {
        let home = Orbit()
        return SystemMapProjection(
            w: city.w, h: city.h, home: (home.yaw, home.pitch), yaw: orbit.yaw, pitch: orbit.pitch, zoom: orbit.zoom,
            panX: orbit.panX, panY: orbit.panY, viewW: size.width, viewH: size.height - Self.legendHeight
        )
    }

    private func hit(_ p: CGPoint, _ size: CGSize) -> String? {
        if let city = state.city {
            return CityBlock.project(city.boxes, heights: state.heights, by: projection(city, size)).last { $0.contains(p) }?.id
        }
        let c = currentCamera(size)
        return state.river?.boxes.first { $0.value.contains((p.x - c.x) / c.zoom, (p.y - c.y) / c.zoom) }?.key
    }

    private func canvas(_ size: CGSize) -> some View {
        let isCalm = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let version = state.version
        let moves = !isCalm && settledVersion != version
        let isFlowing = !isCalm && (state.highlight != nil || hovered != nil)
        return TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: !moves && !isFlowing)) { timeline in
            let time = isFlowing ? timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 10_000) : nil
            Canvas { ctx, _ in draw(ctx, size, time: time, moves: moves) }
        }
        .contentShape(Rectangle())
        .background(CanvasEventCatcher(onScroll: { dx, dy, modifiers, point in
            if state.is3D || !modifiers.isDisjoint(with: [.command, .control, .option]) {
                zoom(by: exp(Double(max(-60, min(60, dy))) * 0.008), at: point, size)
            } else {
                var c = currentCamera(size)
                c.x += dx
                c.y += dy
                camera = c
            }
        }))
        .onContinuousHover { phase in
            var next: String?
            if case .active(let p) = phase { next = hit(p, size) }
            if next != hovered {
                hovered = next
                (next == nil ? NSCursor.arrow : NSCursor.pointingHand).set()
            }
        }
        .gesture(
            DragGesture(minimumDistance: 4)
                .onChanged { drag(by: $0.translation, size) }
                .onEnded { _ in dragStart = nil }
        )
        .simultaneousGesture(
            MagnificationGesture()
                .onChanged { scale in
                    zoom(by: scale / (pinchStart ?? 1), at: CGPoint(x: size.width / 2, y: size.height / 2), size)
                    pinchStart = scale
                }
                .onEnded { _ in pinchStart = nil }
        )
        .onTapGesture(count: 1) { p in state.select(hit(p, size)) }
        .accessibilityLabel("Data flow between screens, APIs and data. The same information is listed in the panel.")
        .task(id: version) {
            try? await Task.sleep(nanoseconds: 750_000_000)
            if !Task.isCancelled { settledVersion = version }
        }
    }

    private func draw(_ ctx: GraphicsContext, _ size: CGSize, time: Double?, moves: Bool) {
        guard let picture = state.picture else { return }
        let renderer = DataFlowRenderer(
            picture: picture, highlight: state.shownHighlight, selected: state.selected, hovered: hovered, isLight: theme.isLight, time: time
        )
        if let city = state.city {
            let (boxes, heights) = motion.step(to: city.boxes, heights: state.heights, is3D: true, moves: moves)
            renderer.drawCity(city, boxes: boxes, heights: heights, projection: projection(city, size), in: ctx)
        } else if let river = state.river {
            let (boxes, _) = motion.step(to: river.boxes, heights: [:], is3D: false, moves: moves)
            let c = currentCamera(size)
            var ctx = ctx
            ctx.translateBy(x: c.x, y: c.y)
            ctx.scaleBy(x: c.zoom, y: c.zoom)
            renderer.drawRiver(river, boxes: boxes, zoom: c.zoom, in: ctx)
        }
    }

    /// A drag turns the city, or moves it with Shift. It moves the river.
    private func drag(by d: CGSize, _ size: CGSize) {
        let start = dragStart ?? (currentCamera(size), orbit, NSEvent.modifierFlags.contains(.shift))
        dragStart = start
        if !state.is3D {
            camera = Camera(x: start.camera.x + d.width, y: start.camera.y + d.height, zoom: start.camera.zoom)
        } else if start.moves {
            orbit.panX = start.orbit.panX + d.width
            orbit.panY = start.orbit.panY + d.height
        } else {
            let range = SystemMapProjection.pitchRange
            orbit.yaw = start.orbit.yaw + d.width * 0.006
            orbit.pitch = min(range.upperBound, max(range.lowerBound, start.orbit.pitch + d.height * 0.005))
        }
    }

    /// Keeps the point under the pointer in its place.
    private func zoom(by factor: Double, at p: CGPoint, _ size: CGSize) {
        if state.is3D {
            let next = max(0.5, min(6, orbit.zoom * factor))
            let k = next / orbit.zoom
            let x = p.x - size.width / 2
            let y = p.y - ((size.height - Self.legendHeight) / 2 - 16)
            orbit.panX = x - (x - orbit.panX) * k
            orbit.panY = y - (y - orbit.panY) * k
            orbit.zoom = next
        } else {
            let c = currentCamera(size)
            let next = max(0.15, min(4, c.zoom * factor))
            let k = next / c.zoom
            camera = Camera(x: p.x - (p.x - c.x) * k, y: p.y - (p.y - c.y) * k, zoom: next)
        }
    }

    // MARK: - Legend

    private var legend: some View {
        HStack(spacing: 14) {
            if state.highlight?.kind == .impact {
                ForEach(Array(["Changed", "1 step away", "2 steps", "3 or more"].enumerated()), id: \.offset) { i, text in
                    HStack(spacing: 5) {
                        RoundedRectangle(cornerRadius: 2).fill(Color(hex: FlowPalette.impact(i))).frame(width: 9, height: 9)
                        Text(text)
                    }
                }
            } else {
                Text(sizeHint)
            }
            Text(state.is3D ? "Drag to turn · Shift-drag to move" : "Drag to move · Pinch or ⌘-scroll to zoom")
            Button("Fit") {
                camera = nil
                orbit = Orbit()
            }
            .buttonStyle(.bordered)
            .controlSize(.mini)
        }
        .font(.system(size: 10.5))
        .lineLimit(1)
        .foregroundColor(Color(hex: theme.textSecondaryHex))
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Color(hex: theme.panelHex).opacity(0.92))
        .cornerRadius(8)
    }

    private var sizeHint: String {
        if !state.is3D { return "Thicker lines carry more calls" }
        return state.highlight == nil ? "Taller blocks have more traffic" : "Taller blocks are closer to the selected one"
    }
}
