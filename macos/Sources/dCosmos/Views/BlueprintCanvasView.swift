import AppKit
import dCosmosCore
import SwiftUI

struct BlueprintCanvasView: View {
    let graph: BlueprintGraph
    let selectedNodeId: String?
    let blastMode: Bool
    let showPorts: Bool
    let theme: CosmosTheme
    let accentHex: String
    let paneId: String
    let onSelectNode: (String?) -> Void
    let onPinNode: (String, Double, Double) -> Void
    let onSwitchLens: (DiagramLens) -> Void
    let onInspectInSystem: (BlueprintNode) -> Void
    let onSplitPane: (DiagramLens, String?) -> Void
    let onPopOut: (DiagramLens, String?) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var zoom: Double = 1.0
    @State private var pan: CGSize = .zero
    @State private var pinchBaseZoom: Double?
    @State private var dragBasePan: CGSize?
    @State private var draggingNodeId: String?
    @State private var dragNodeOrigin: CGPoint?
    @State private var hoveredNodeId: String?
    @State private var flowEnabled: Bool = true
    @State private var viewportSize: CGSize = CGSize(width: 900, height: 600)
    @State private var orbitScrollCooldown: Date = .distantPast

    // Custom viewport-clamped context menu state
    @State private var contextMenuPoint: CGPoint?
    @State private var contextMenuNode: BlueprintNode?

    private static let c4OrbitOrder: [DiagramLens] = [
        .c4Context, .c4Container, .c4Component, .c4Code,
    ]

    var body: some View {
        let blastInfo = computeBlastAnalysis()
        let hoverNeighbors = computeHoverNeighbors()
        let hasAnimatedSignals = flowEnabled && !reduceMotion && shouldAnimateSignals(blastInfo: blastInfo)

        ZStack(alignment: .topTrailing) {
            GeometryReader { geo in
                ZStack(alignment: .topLeading) {
                    // Canvas Layer
                    Group {
                        if hasAnimatedSignals {
                            TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { timeline in
                                let t = timeline.date.timeIntervalSinceReferenceDate
                                let flowPhase = t.truncatingRemainder(dividingBy: 2.6) / 2.6
                                let pulsePhase = t.truncatingRemainder(dividingBy: 1.8) / 1.8
                                renderCanvas(
                                    flowPhase: flowPhase,
                                    pulsePhase: pulsePhase,
                                    blastInfo: blastInfo,
                                    hoverNeighbors: hoverNeighbors
                                )
                            }
                        } else {
                            renderCanvas(
                                flowPhase: 0,
                                pulsePhase: 0,
                                blastInfo: blastInfo,
                                hoverNeighbors: hoverNeighbors
                            )
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .contentShape(Rectangle())
                    .background(
                        CanvasEventCatcher(
                            onScroll: { deltaX, deltaY, modifiers, loc in
                                handleScroll(
                                    deltaX: deltaX,
                                    deltaY: deltaY,
                                    modifiers: modifiers,
                                    location: loc
                                )
                            },
                            onRightClick: { loc in
                                let world = screenToWorld(loc)
                                contextMenuNode = hitTestNode(at: world)
                                contextMenuPoint = loc
                            }
                        )
                    )
                    .onContinuousHover { phase in
                        switch phase {
                        case .active(let loc):
                            let world = screenToWorld(loc)
                            let hit = hitTestNode(at: world)?.id
                            if hit != hoveredNodeId {
                                hoveredNodeId = hit
                                if hit != nil {
                                    NSCursor.pointingHand.set()
                                } else {
                                    NSCursor.arrow.set()
                                }
                            }
                        case .ended:
                            if hoveredNodeId != nil {
                                hoveredNodeId = nil
                                NSCursor.arrow.set()
                            }
                        }
                    }
                    .gesture(
                        DragGesture(minimumDistance: 2)
                            .onChanged { val in
                                dismissContextMenu()
                                let worldPt = screenToWorld(val.startLocation)
                                if draggingNodeId == nil, dragBasePan == nil {
                                    if let hit = hitTestNode(at: worldPt) {
                                        draggingNodeId = hit.id
                                        dragNodeOrigin = CGPoint(x: hit.x, y: hit.y)
                                        onSelectNode(hit.id)
                                    } else {
                                        dragBasePan = pan
                                    }
                                }
                                if let nid = draggingNodeId, let origin = dragNodeOrigin {
                                    onPinNode(
                                        nid,
                                        origin.x + val.translation.width / max(zoom, 0.01),
                                        origin.y + val.translation.height / max(zoom, 0.01)
                                    )
                                } else if let base = dragBasePan {
                                    pan = CGSize(
                                        width: base.width + val.translation.width,
                                        height: base.height + val.translation.height
                                    )
                                }
                            }
                            .onEnded { _ in
                                draggingNodeId = nil
                                dragNodeOrigin = nil
                                dragBasePan = nil
                            }
                    )
                    .simultaneousGesture(
                        MagnificationGesture()
                            .onChanged { mag in
                                dismissContextMenu()
                                let base = pinchBaseZoom ?? zoom
                                if pinchBaseZoom == nil { pinchBaseZoom = base }
                                zoom = clampZoom(base * Double(mag))
                            }
                            .onEnded { _ in
                                pinchBaseZoom = nil
                            }
                    )
                    .onTapGesture(count: 2) { loc in
                        dismissContextMenu()
                        let worldPt = screenToWorld(loc)
                        if let hit = hitTestNode(at: worldPt) {
                            onInspectInSystem(inspectedNodeCopy(hit))
                        } else {
                            onSelectNode(nil)
                            fitGraphToView(in: geo.size)
                        }
                    }
                    .onTapGesture(count: 1) { loc in
                        if contextMenuPoint != nil {
                            dismissContextMenu()
                            return
                        }
                        let worldPt = screenToWorld(loc)
                        if let hit = hitTestNode(at: worldPt) {
                            onSelectNode(hit.id)
                        } else {
                            onSelectNode(nil)
                        }
                    }
                    .onExitCommand {
                        if contextMenuPoint != nil {
                            dismissContextMenu()
                        } else {
                            onSelectNode(nil)
                        }
                    }

                    // Custom viewport-clamped glass context menu
                    if let menuPt = contextMenuPoint {
                        contextMenuOverlay(at: menuPt, node: contextMenuNode, viewport: geo.size)
                    }

                    // Floating Node Inspector Card (.node-floating-card)
                    if let node = selectedNode {
                        floatingNodeCard(node: node, blastInfo: blastInfo)
                            .padding(.leading, 12)
                            .padding(.bottom, 12)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
                    }
                }
                .onAppear { viewportSize = geo.size }
                .onChange(of: geo.size) { viewportSize = $0 }
            }

            // Upgraded Floating Camera & Orbit HUD
            hudBar(blastInfo: blastInfo)
                .padding(12)
        }
        .background(Color(hex: theme.bgHex))
        .onDisappear {
            NSCursor.arrow.set()
        }
    }

    // MARK: - Subviews

    private func hudBar(blastInfo: BlastAnalysis?) -> some View {
        HStack(spacing: 6) {
            if graph.lens.rawValue.hasPrefix("c4") {
                Menu("Orbit: \(graph.lens.label)") {
                    Button("Context") { onSwitchLens(.c4Context) }
                    Button("Container") { onSwitchLens(.c4Container) }
                    Button("Component") { onSwitchLens(.c4Component) }
                    Button("Code") { onSwitchLens(.c4Code) }
                }
                .menuStyle(.borderlessButton)
                .font(.caption2.weight(.medium))
                .foregroundColor(Color(hex: theme.textPrimaryHex))
            }

            Divider().frame(height: 12).opacity(0.35)

            // Stats badge
            Text("\(graph.nodes.count) nodes · \(graph.edges.count) edges")
                .font(.system(size: 10, design: .monospaced))
                .foregroundColor(Color(hex: theme.textSecondaryHex))

            // Blast summary pill when active
            if let blast = blastInfo, !blast.seedIds.isEmpty {
                Divider().frame(height: 12).opacity(0.35)
                Text("Blast: \(blast.seedIds.count) seed · \(blast.upstreamIds.count) up · \(blast.downstreamIds.count) down")
                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                    .foregroundColor(Color(hex: "#FDA4AF"))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(Color(hex: "#F43F5E").opacity(0.18)))
                    .overlay(Capsule().stroke(Color(hex: "#F43F5E").opacity(0.45), lineWidth: 1))
            }

            Divider().frame(height: 12).opacity(0.35)

            // Flow animation toggle
            Button(action: { flowEnabled.toggle() }) {
                HStack(spacing: 3) {
                    Circle()
                        .fill(flowEnabled ? Color(hex: "#38BDF8") : Color(hex: theme.textMutedHex))
                        .frame(width: 5.5, height: 5.5)
                    Text("Flow")
                        .font(.system(size: 10, weight: .semibold))
                }
                .foregroundColor(flowEnabled ? Color(hex: "#38BDF8") : Color(hex: theme.textMutedHex))
                .padding(.horizontal, 6)
                .padding(.vertical, 2)
                .background(
                    Capsule().fill(flowEnabled ? Color(hex: "#38BDF8").opacity(0.14) : Color.clear)
                )
            }
            .buttonStyle(.plain)
            .help("Toggle animated signal comets")

            Divider().frame(height: 12).opacity(0.35)

            Button(action: { zoomAtViewportCenter(factor: 0.85) }) {
                Image(systemName: "minus.magnifyingglass")
                    .font(.system(size: 11))
            }
            .buttonStyle(.plain)
            .help("Zoom Out")

            Text("\(Int((zoom * 100).rounded()))%")
                .font(.system(size: 10, weight: .medium, design: .monospaced))
                .frame(minWidth: 36)

            Button(action: { zoomAtViewportCenter(factor: 1.18) }) {
                Image(systemName: "plus.magnifyingglass")
                    .font(.system(size: 11))
            }
            .buttonStyle(.plain)
            .help("Zoom In")

            Button(action: { fitGraphToView(in: viewportSize) }) {
                Text("Fit")
                    .font(.system(size: 10, weight: .semibold))
                    .padding(.horizontal, 5)
                    .padding(.vertical, 2)
                    .background(RoundedRectangle(cornerRadius: 4).fill(Color(hex: accentHex).opacity(0.14)))
            }
            .buttonStyle(.plain)
            .help("Fit graph bounds to view (54pt padding)")

            Button(action: { resetCamera() }) {
                HStack(spacing: 2) {
                    Image(systemName: "arrow.counterclockwise")
                        .font(.system(size: 10))
                    Text("Reset")
                        .font(.system(size: 10, weight: .medium))
                }
            }
            .buttonStyle(.plain)
            .help("Reset Zoom & Pan to 100%")
        }
        .foregroundColor(Color(hex: theme.textPrimaryHex))
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Color(hex: theme.panelHex).opacity(0.88))
        .cornerRadius(8)
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(Color(hex: accentHex).opacity(0.35), lineWidth: 1)
        )
        .shadow(color: .black.opacity(theme.isLight ? 0.1 : 0.35), radius: 10, y: 3)
    }

    private func floatingNodeCard(node: BlueprintNode, blastInfo: BlastAnalysis?) -> some View {
        let stateColor = diffColor(for: node.diffState, fallback: Color(hex: accentHex))
        let roleText = nodeKindTag(node.kind)
        let techEntries = TechGlossary.detectTechnologies(
            text: "\(node.label) \(node.subtitle ?? "") \(node.boundPaths.joined(separator: " ")) \(node.contractDeltaSummary ?? "")",
            limit: 4
        )

        return VStack(alignment: .leading, spacing: 7) {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(node.label)
                        .font(.system(size: 12.5, weight: .bold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                        .lineLimit(2)

                    HStack(spacing: 5) {
                        Text(roleText)
                        Text("·")
                        Text(node.diffState.rawValue.uppercased())
                            .foregroundColor(node.diffState == .unchanged ? Color(hex: theme.textMutedHex) : stateColor)
                        if node.pinned {
                            Text("·")
                            Text("PINNED")
                                .foregroundColor(Color(hex: theme.goldHex))
                        }
                        if let blast = blastInfo {
                            if blast.seedIds.contains(node.id) {
                                Text("· BLAST")
                                    .foregroundColor(Color(hex: "#F43F5E"))
                            } else if blast.upstreamIds.contains(node.id) {
                                Text("· UP")
                                    .foregroundColor(Color(hex: "#F59E0B"))
                            } else if blast.downstreamIds.contains(node.id) {
                                Text("· DOWN")
                                    .foregroundColor(Color(hex: "#38BDF8"))
                            }
                        }
                    }
                    .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                }

                Spacer(minLength: 4)

                Button(action: { onSelectNode(nil) }) {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundColor(Color(hex: theme.textMutedHex))
                        .frame(width: 18, height: 18)
                }
                .buttonStyle(.plain)
                .help("Close inspector card")
            }

            if let delta = node.contractDeltaSummary, !delta.isEmpty {
                Text(delta)
                    .font(.system(size: 10.5, design: .monospaced))
                    .foregroundColor(Color(hex: "#FDBA74"))
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 5).fill(Color(hex: "#F59E0B").opacity(0.12)))
                    .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(hex: "#F59E0B").opacity(0.32), lineWidth: 1))
            }

            if !node.boundPaths.isEmpty {
                VStack(alignment: .leading, spacing: 2.5) {
                    ForEach(Array(node.boundPaths.prefix(3)), id: \.self) { path in
                        HStack(spacing: 4) {
                            Image(systemName: "doc.text")
                                .font(.system(size: 8.5))
                                .foregroundColor(Color(hex: theme.textMutedHex))
                            Text(path)
                                .font(.system(size: 9.5, design: .monospaced))
                                .foregroundColor(Color(hex: theme.textSecondaryHex))
                                .lineLimit(1)
                                .truncationMode(.middle)
                        }
                    }
                    if node.boundPaths.count > 3 {
                        Text("+\(node.boundPaths.count - 3) more bound path\(node.boundPaths.count - 3 == 1 ? "" : "s")")
                            .font(.system(size: 9, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                    }
                }
            }

            if !techEntries.isEmpty {
                TechBadgeRow(entries: techEntries, compact: true)
            }

            HStack(spacing: 6) {
                Button(action: { onInspectInSystem(inspectedNodeCopy(node)) }) {
                    Label("System View", systemImage: "cube.transparent")
                        .font(.system(size: 10, weight: .semibold))
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)

                Button(action: { onSplitPane(graph.lens, node.boundPaths.first) }) {
                    Label("Split", systemImage: "rectangle.split.2x1")
                        .font(.system(size: 10, weight: .medium))
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
            }
        }
        .padding(11)
        .frame(width: 288, alignment: .leading)
        .background(Color(hex: theme.panelHex).opacity(0.92))
        .cornerRadius(10)
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(stateColor.opacity(0.45), lineWidth: 1)
        )
        .shadow(color: .black.opacity(theme.isLight ? 0.14 : 0.48), radius: 14, y: 5)
    }

    private func contextMenuOverlay(at point: CGPoint, node: BlueprintNode?, viewport: CGSize) -> some View {
        let menuW: CGFloat = 236
        let estimatedH: CGFloat = node != nil ? 218 : 112
        let clampedX = min(max(8, point.x), max(8, viewport.width - menuW - 8))
        let clampedY = min(max(8, point.y), max(8, viewport.height - estimatedH - 8))

        return VStack(alignment: .leading, spacing: 2) {
            if let node {
                Text("\(nodeKindTag(node.kind)) · \(truncate(node.label, max: 24))")
                    .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)

                Divider().opacity(0.25)

                contextMenuItem("Inspect '\(inspectLabel(for: node))' in System View", icon: "cube.transparent") {
                    onInspectInSystem(inspectedNodeCopy(node))
                }
                contextMenuItem("Split Pane Scoped Here", icon: "rectangle.split.2x1") {
                    onSplitPane(graph.lens, node.boundPaths.first)
                }
                contextMenuItem("Pop Out Window", icon: "macwindow.badge.plus") {
                    onPopOut(graph.lens, node.boundPaths.first)
                }

                Divider().opacity(0.25)

                contextMenuItem(node.pinned ? "Keep Pinned Position" : "Pin Position", icon: "pin") {
                    onPinNode(node.id, node.x, node.y)
                }
                if let rel = node.boundPaths.first, !graph.repoRoot.isEmpty {
                    contextMenuItem("Reveal in Finder", icon: "folder") {
                        let url = URL(fileURLWithPath: graph.repoRoot).appendingPathComponent(rel)
                        NSWorkspace.shared.activateFileViewerSelecting([url])
                    }
                }
                if selectedNodeId != nil {
                    Divider().opacity(0.25)
                    contextMenuItem("Clear Selection (Esc)", icon: "xmark.circle") {
                        onSelectNode(nil)
                    }
                }
            } else {
                Text("CANVAS · \(graph.lens.label.uppercased())")
                    .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)

                Divider().opacity(0.25)

                contextMenuItem("Fit Graph to View", icon: "arrow.up.left.and.arrow.down.right") {
                    fitGraphToView(in: viewport)
                }
                contextMenuItem("Reset Camera (100%)", icon: "arrow.counterclockwise") {
                    resetCamera()
                }
                contextMenuItem("Pop Out Canvas", icon: "macwindow.badge.plus") {
                    onPopOut(graph.lens, graph.scope)
                }
                if selectedNodeId != nil {
                    Divider().opacity(0.25)
                    contextMenuItem("Clear Selection (Esc)", icon: "xmark.circle") {
                        onSelectNode(nil)
                    }
                }
            }
        }
        .padding(6)
        .frame(width: menuW, alignment: .leading)
        .background(Color(hex: theme.panelHex).opacity(0.95))
        .cornerRadius(9)
        .overlay(
            RoundedRectangle(cornerRadius: 9)
                .stroke(Color(hex: accentHex).opacity(0.42), lineWidth: 1)
        )
        .shadow(color: .black.opacity(theme.isLight ? 0.16 : 0.55), radius: 16, y: 6)
        .position(x: clampedX + menuW * 0.5, y: clampedY + estimatedH * 0.5)
        .zIndex(20)
    }

    private func contextMenuItem(_ title: String, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: {
            dismissContextMenu()
            action()
        }) {
            HStack(spacing: 7) {
                Image(systemName: icon)
                    .font(.system(size: 10.5))
                    .foregroundColor(Color(hex: accentHex))
                    .frame(width: 14)
                Text(title)
                    .font(.system(size: 11, weight: .medium))
                    .foregroundColor(Color(hex: theme.textPrimaryHex))
                    .lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    // MARK: - Canvas Rendering

    private func renderCanvas(
        flowPhase: Double,
        pulsePhase: Double,
        blastInfo: BlastAnalysis?,
        hoverNeighbors: Set<String>?
    ) -> some View {
        Canvas { ctx, size in
            CanvasGraphics.drawBlueprintGrid(
                ctx: &ctx,
                size: size,
                zoom: zoom,
                pan: pan,
                isLight: theme.isLight,
                accentHex: accentHex
            )

            var transform = CGAffineTransform.identity
            transform = transform.translatedBy(x: pan.width, y: pan.height)
            transform = transform.scaledBy(x: zoom, y: zoom)
            ctx.concatenate(transform)

            if graph.lens == .sequence {
                drawSequenceDiagram(ctx: &ctx, pulsePhase: pulsePhase)
            } else {
                drawBlueprintEdges(
                    ctx: &ctx,
                    blastInfo: blastInfo,
                    hoverNeighbors: hoverNeighbors,
                    flowPhase: flowPhase
                )
                drawBlueprintNodes(
                    ctx: &ctx,
                    blastInfo: blastInfo,
                    hoverNeighbors: hoverNeighbors,
                    pulsePhase: pulsePhase
                )
            }
        }
    }

    private func drawBlueprintEdges(
        ctx: inout GraphicsContext,
        blastInfo: BlastAnalysis?,
        hoverNeighbors: Set<String>?,
        flowPhase: Double
    ) {
        let activeAgentNodes = Set(graph.nodes.filter { !$0.activeAgentIds.isEmpty }.map { $0.id })
        let lensIsFlowing = (graph.lens == .dataflow || graph.lens == .runtime)

        for (edgeIdx, e) in graph.edges.enumerated() where e.points.count >= 2 {
            let pts = e.points.compactMap { pair -> CGPoint? in
                guard pair.count >= 2 else { return nil }
                return CGPoint(x: pair[0], y: pair[1])
            }
            guard pts.count >= 2 else { continue }

            let isBlastEdge = blastInfo?.impactedEdgeIds.contains(e.id) ?? false
            let inBlast = blastInfo == nil || isBlastEdge
            let isHoverEdge: Bool = {
                guard let hoveredNodeId else { return false }
                return e.sourceId == hoveredNodeId || e.targetId == hoveredNodeId
            }()
            let inHover = hoverNeighbors == nil || isHoverEdge

            let isViolation = e.violatesRuleId != nil
            let isAgentEdge = activeAgentNodes.contains(e.sourceId) || activeAgentNodes.contains(e.targetId)
            let isRemoved = (e.diffState == .removed)

            let strokeColor: Color
            if isViolation {
                strokeColor = Color(hex: "#F43F5E")
            } else if isBlastEdge {
                strokeColor = Color(hex: "#FB923C")
            } else if e.diffState == .added {
                strokeColor = Color(hex: "#34D399")
            } else if e.diffState == .modified {
                strokeColor = Color(hex: "#F59E0B")
            } else if isRemoved {
                strokeColor = Color(hex: "#EF4444")
            } else if isAgentEdge {
                strokeColor = Color(hex: theme.goldHex)
            } else {
                strokeColor = Color(hex: accentHex)
            }

            let highlighted = inBlast && inHover
            let alpha: Double = highlighted ? (isHoverEdge || isBlastEdge || isViolation ? 0.92 : 0.72) : 0.14
            let baseWidth: CGFloat = (isViolation || isAgentEdge || isBlastEdge || isHoverEdge) ? 2.2 : 1.5
            let path = CanvasGraphics.traceRoundedPolyline(points: pts, cornerRadius: 10)

            // Dual-pass edge bloom when highlighted
            if highlighted && !isRemoved {
                ctx.stroke(
                    path,
                    with: .color(strokeColor.opacity(isBlastEdge || isHoverEdge || isViolation ? 0.24 : 0.11)),
                    style: StrokeStyle(lineWidth: baseWidth + 4.5, lineCap: .round, lineJoin: .round)
                )
            }

            if isRemoved {
                ctx.stroke(
                    path,
                    with: .color(strokeColor.opacity(alpha)),
                    style: StrokeStyle(lineWidth: baseWidth, lineCap: .round, lineJoin: .round, dash: [6, 4])
                )
            } else {
                ctx.stroke(
                    path,
                    with: .color(strokeColor.opacity(alpha)),
                    style: StrokeStyle(lineWidth: baseWidth, lineCap: .round, lineJoin: .round)
                )
            }

            // Origin port pin & target arrowhead
            if let first = pts.first, let last = pts.last {
                let prev = pts[pts.count - 2]
                CanvasGraphics.drawPortPin(
                    ctx: &ctx,
                    at: first,
                    color: strokeColor.opacity(highlighted ? 0.95 : 0.35),
                    radius: highlighted ? 3.2 : 2.4
                )
                CanvasGraphics.drawArrowHead(
                    ctx: &ctx,
                    from: prev,
                    to: last,
                    color: strokeColor.opacity(highlighted ? 0.95 : 0.35),
                    size: highlighted ? 7.5 : 5.8
                )
            }

            // Curve-locked comets
            let hasWtOrMcp = graph.nodes.contains {
                ($0.id == e.sourceId || $0.id == e.targetId) &&
                    $0.activeAgentIds.contains { $0.hasPrefix("wt:") || $0.hasPrefix("mcp:") }
            }
            let shouldComet = flowEnabled && !reduceMotion && !isRemoved && (
                hasWtOrMcp || isBlastEdge || isHoverEdge || lensIsFlowing
            )
            if shouldComet && zoom >= 0.38 {
                let staggeredPhase = (flowPhase + Double(edgeIdx % 7) * 0.143).truncatingRemainder(dividingBy: 1.0)
                let cometColor: Color = isBlastEdge
                    ? Color(hex: "#FB923C")
                    : (hasWtOrMcp ? Color(hex: theme.goldHex) : strokeColor)

                if pts.count == 2, abs(pts[1].x - pts[0].x) > 12, abs(pts[1].y - pts[0].y) > 12 {
                    let dx = pts[1].x - pts[0].x
                    let pull = max(24.0, min(abs(dx) * 0.48, 120.0))
                    let dir: CGFloat = dx >= 0 ? 1 : -1
                    CanvasGraphics.drawBezierComet(
                        ctx: &ctx,
                        p0: pts[0],
                        c1: CGPoint(x: pts[0].x + pull * dir, y: pts[0].y),
                        c2: CGPoint(x: pts[1].x - pull * dir, y: pts[1].y),
                        p3: pts[1],
                        phase: staggeredPhase,
                        color: cometColor,
                        scale: isBlastEdge || isHoverEdge ? 1.1 : 0.92
                    )
                } else {
                    CanvasGraphics.drawPolylineComet(
                        ctx: &ctx,
                        points: pts,
                        phase: staggeredPhase,
                        color: cometColor,
                        scale: isBlastEdge || isHoverEdge ? 1.1 : 0.92
                    )
                }
            }

            // Pill-backed edge label (! violatesRuleId when present)
            if highlighted && zoom >= 0.48 {
                let labelText: String? = {
                    if let rule = e.violatesRuleId, !rule.isEmpty {
                        return "! \(rule)"
                    }
                    if let lbl = e.label, !lbl.isEmpty {
                        return lbl
                    }
                    return nil
                }()
                if let labelText {
                    let mid = CanvasGraphics.samplePolyline(points: pts, u: 0.5)
                    let bg = theme.isLight
                        ? Color.white.opacity(0.92)
                        : Color(red: 10/255, green: 15/255, blue: 28/255).opacity(0.92)
                    CanvasGraphics.drawPillLabel(
                        ctx: &ctx,
                        text: truncate(labelText, max: 28),
                        at: CGPoint(x: mid.x, y: mid.y - 10),
                        bgColor: bg,
                        borderColor: strokeColor.opacity(0.55),
                        textColor: isViolation ? Color(hex: "#FDA4AF") : Color(hex: theme.textSecondaryHex)
                    )
                }
            }
        }
    }

    private func drawBlueprintNodes(
        ctx: inout GraphicsContext,
        blastInfo: BlastAnalysis?,
        hoverNeighbors: Set<String>?,
        pulsePhase: Double
    ) {
        let showText = zoom >= 0.45

        for n in graph.nodes {
            let isSel = (n.id == selectedNodeId)
            let isHovered = (n.id == hoveredNodeId)
            let hasAgent = !n.activeAgentIds.isEmpty
            let isRemoved = (n.diffState == .removed)

            let blastRole = blastInfo?.role(for: n.id)
            let inBlast = blastInfo == nil || blastRole != nil
            let inHover = hoverNeighbors == nil || hoverNeighbors!.contains(n.id)
            let dimmed = !(inBlast && inHover)

            let accentColor: Color
            if let blastRole {
                switch blastRole {
                case .seed: accentColor = Color(hex: "#F43F5E")
                case .upstream: accentColor = Color(hex: "#F59E0B")
                case .downstream: accentColor = Color(hex: "#38BDF8")
                }
            } else if hasAgent {
                accentColor = Color(hex: theme.goldHex)
            } else if n.diffState == .added {
                accentColor = Color(hex: "#34D399")
            } else if n.diffState == .modified {
                accentColor = Color(hex: "#F59E0B")
            } else if isRemoved {
                accentColor = Color(hex: "#EF4444")
            } else {
                accentColor = Color(hex: accentHex)
            }

            let rect = CGRect(x: n.x, y: n.y, width: n.width, height: n.height)

            let drawNodeContent: (inout GraphicsContext) -> Void = { c in
                CanvasGraphics.drawGlassCard(
                    ctx: &c,
                    rect: rect,
                    cornerRadius: 10,
                    accentColor: accentColor,
                    isLight: theme.isLight,
                    isSelected: isSel,
                    isHovered: isHovered,
                    isPulsing: hasAgent || blastRole == .seed,
                    pulsePhase: pulsePhase,
                    headerHeight: 22
                )

                // Always keep non-blast / non-neighbor nodes legible (never blank boxes!)
                if showText {
                    // Header left: NodeKind uppercase micro-tag
                    c.draw(
                        Text(nodeKindTag(n.kind))
                            .font(.system(size: 8.5, weight: .bold, design: .monospaced))
                            .foregroundColor(accentColor.opacity(0.95)),
                        at: CGPoint(x: n.x + 10, y: n.y + 11),
                        anchor: .leading
                    )

                    // Header right: diff tag (+ NEW, - REMOVED, ~ WIP)
                    if n.diffState != .unchanged {
                        let tag = n.diffState == .added ? "+ NEW" : (isRemoved ? "- REMOVED" : "~ WIP")
                        let tagColor = diffColor(for: n.diffState, fallback: accentColor)
                        c.draw(
                            Text(tag)
                                .font(.system(size: 8.0, weight: .bold, design: .monospaced))
                                .foregroundColor(tagColor),
                            at: CGPoint(x: n.x + n.width - 10, y: n.y + 11),
                            anchor: .trailing
                        )
                    }

                    // Title (truncated to card width)
                    let maxTitleChars = max(10, Int((n.width - 22) / 6.9))
                    c.draw(
                        Text(truncate(n.label, max: maxTitleChars))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundColor(Color(hex: theme.textPrimaryHex).opacity(isRemoved ? 0.58 : 1.0)),
                        at: CGPoint(x: n.x + 10, y: n.y + 30),
                        anchor: .topLeading
                    )

                    // Subtitle
                    if let sub = n.subtitle, !sub.isEmpty {
                        let maxSubChars = max(12, Int((n.width - 22) / 5.9))
                        c.draw(
                            Text(truncate(sub, max: maxSubChars))
                                .font(.system(size: 9.5, design: .monospaced))
                                .foregroundColor(Color(hex: theme.textMutedHex)),
                            at: CGPoint(x: n.x + 10, y: n.y + 47),
                            anchor: .topLeading
                        )
                    }

                    // ER columns: gold #FACC15 PK and sky-blue #38BDF8 FK
                    if graph.lens == .entityRelation, let cols = graph.erColumns[n.id] {
                        let colStartY = n.y + 62
                        let maxColChars = max(12, Int((n.width - 24) / 5.6))
                        for (ci, col) in cols.prefix(10).enumerated() {
                            let prefix = col.isPrimary ? "PK " : (col.isForeignKey ? "FK " : "   ")
                            let color: Color
                            if col.isPrimary {
                                color = Color(hex: "#FACC15")
                            } else if col.isForeignKey {
                                color = Color(hex: "#38BDF8")
                            } else {
                                color = Color(hex: theme.textSecondaryHex)
                            }
                            let line = truncate("\(prefix)\(col.name): \(col.colType)", max: maxColChars)
                            c.draw(
                                Text(line)
                                    .font(.system(size: 9.2, design: .monospaced))
                                    .foregroundColor(color),
                                at: CGPoint(x: n.x + 10, y: colStartY + Double(ci) * 15),
                                anchor: .topLeading
                            )
                        }
                    }

                    // Top stacked pill badges: BLAST, UP, DOWN, +NEW, ~MOD, PIN, :port
                    drawTopBadges(ctx: &c, node: n, blastRole: blastRole)
                }
            }

            if dimmed {
                ctx.drawLayer { layer in
                    layer.opacity = 0.24
                    drawNodeContent(&layer)
                }
            } else {
                drawNodeContent(&ctx)
            }
        }
    }

    private func drawTopBadges(ctx: inout GraphicsContext, node: BlueprintNode, blastRole: BlastRole?) {
        var badges: [(String, Color, Color)] = [] // (text, bg, textColor)
        if let blastRole {
            switch blastRole {
            case .seed:
                badges.append(("BLAST", Color(hex: "#F43F5E"), .white))
            case .upstream:
                badges.append(("UP", Color(hex: "#F59E0B"), .black))
            case .downstream:
                badges.append(("DOWN", Color(hex: "#38BDF8"), .black))
            }
        }
        if node.diffState == .added {
            badges.append(("+NEW", Color(hex: "#10B981"), .black))
        } else if node.diffState == .modified {
            badges.append(("~MOD", Color(hex: "#F59E0B"), .black))
        }
        if node.pinned {
            badges.append(("PIN", Color(hex: theme.goldHex), .black))
        }
        if showPorts, let port = node.activeRuntimePort {
            badges.append((":\(port)", Color(hex: "#22C55E"), .black))
        }

        guard !badges.isEmpty else { return }

        var cursorX = node.x + node.width - 4
        let badgeY = node.y - 9
        for (text, bg, fg) in badges.reversed() {
            let font = Font.system(size: 8.0, weight: .bold, design: .monospaced)
            let resolved = ctx.resolve(Text(text).font(font).foregroundColor(fg))
            let measured = resolved.measure(in: CGSize(width: 120, height: 18))
            let w = measured.width + 8
            let h: CGFloat = 14
            let rect = CGRect(x: cursorX - w, y: badgeY - h * 0.5, width: w, height: h)
            ctx.fill(Path(roundedRect: rect, cornerRadius: 4), with: .color(bg.opacity(0.92)))
            ctx.draw(resolved, at: CGPoint(x: rect.midX, y: rect.midY), anchor: .center)
            cursorX -= (w + 4)
        }
    }

    private func drawSequenceDiagram(ctx: inout GraphicsContext, pulsePhase: Double) {
        var xMap: [String: Double] = [:]
        let lifelineHeight = Double(max(200, graph.sequenceSteps.count * 48 + 70))

        for n in graph.nodes {
            let isSel = (n.id == selectedNodeId)
            let isHovered = (n.id == hoveredNodeId)
            let rect = CGRect(x: n.x, y: n.y, width: n.width, height: 52)
            let cardAccent = diffColor(for: n.diffState, fallback: Color(hex: accentHex))

            CanvasGraphics.drawGlassCard(
                ctx: &ctx,
                rect: rect,
                cornerRadius: 9,
                accentColor: cardAccent,
                isLight: theme.isLight,
                isSelected: isSel,
                isHovered: isHovered,
                isPulsing: !n.activeAgentIds.isEmpty,
                pulsePhase: pulsePhase,
                headerHeight: 16
            )

            ctx.draw(
                Text(nodeKindTag(n.kind))
                    .font(.system(size: 7.5, weight: .bold, design: .monospaced))
                    .foregroundColor(cardAccent),
                at: CGPoint(x: rect.midX, y: rect.minY + 8),
                anchor: .center
            )
            ctx.draw(
                Text(truncate(n.label, max: max(10, Int((n.width - 16) / 6.8))))
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundColor(Color(hex: theme.textPrimaryHex)),
                at: CGPoint(x: rect.midX, y: rect.minY + 34),
                anchor: .center
            )

            let cx = rect.midX
            xMap[n.id] = cx
            var lifeline = Path()
            lifeline.move(to: CGPoint(x: cx, y: rect.maxY))
            lifeline.addLine(to: CGPoint(x: cx, y: rect.maxY + lifelineHeight))
            ctx.stroke(
                lifeline,
                with: .color(Color(hex: theme.textMutedHex).opacity(0.32)),
                style: StrokeStyle(lineWidth: 1.2, dash: [5, 5])
            )
        }

        let pillBg = theme.isLight
            ? Color.white.opacity(0.92)
            : Color(red: 10/255, green: 15/255, blue: 28/255).opacity(0.92)

        for (i, step) in graph.sequenceSteps.enumerated() {
            guard let x1 = xMap[step.fromNodeId], let x2 = xMap[step.toNodeId] else { continue }
            let y = 148.0 + Double(i) * 48.0
            let stepColor = diffColor(for: step.diffState, fallback: Color(hex: accentHex))
            let start = CGPoint(x: x1, y: y)
            let end = CGPoint(x: x2, y: y)

            var line = Path()
            line.move(to: start)
            line.addLine(to: end)
            if step.diffState == .removed {
                ctx.stroke(line, with: .color(stepColor.opacity(0.85)), style: StrokeStyle(lineWidth: 1.7, dash: [6, 4]))
            } else {
                ctx.stroke(line, with: .color(stepColor.opacity(0.20)), lineWidth: 5.0)
                ctx.stroke(line, with: .color(stepColor.opacity(0.90)), lineWidth: 1.7)
            }

            CanvasGraphics.drawPortPin(ctx: &ctx, at: start, color: stepColor, radius: 3.0)
            CanvasGraphics.drawArrowHead(ctx: &ctx, from: start, to: end, color: stepColor, size: 7.2)

            CanvasGraphics.drawPillLabel(
                ctx: &ctx,
                text: "\(step.index). [\(step.protocolName)] \(truncate(step.message, max: 32))",
                at: CGPoint(x: (x1 + x2) * 0.5, y: y - 14),
                bgColor: pillBg,
                borderColor: stepColor.opacity(0.45),
                textColor: Color(hex: theme.textSecondaryHex)
            )
        }
    }

    // MARK: - Directed Blast Radius BFS

    private enum BlastRole {
        case seed, upstream, downstream
    }

    private struct BlastAnalysis {
        var seedIds: Set<String>
        var upstreamIds: Set<String>
        var downstreamIds: Set<String>
        var impactedEdgeIds: Set<String>

        func role(for nodeId: String) -> BlastRole? {
            if seedIds.contains(nodeId) { return .seed }
            if upstreamIds.contains(nodeId) { return .upstream }
            if downstreamIds.contains(nodeId) { return .downstream }
            return nil
        }
    }

    private func computeBlastAnalysis() -> BlastAnalysis? {
        guard blastMode || graph.lens == .blastRadius else { return nil }

        let seeds: Set<String>
        if let sid = selectedNodeId {
            seeds = [sid]
        } else {
            // Auto-seed from modified/added/removed or active-agent nodes
            let autoSeeds = graph.nodes.filter {
                $0.diffState != .unchanged || !$0.activeAgentIds.isEmpty
            }.map(\.id)
            seeds = Set(autoSeeds)
        }
        guard !seeds.isEmpty else { return nil }

        var incoming: [String: [BlueprintEdge]] = [:]
        var outgoing: [String: [BlueprintEdge]] = [:]
        for e in graph.edges {
            outgoing[e.sourceId, default: []].append(e)
            incoming[e.targetId, default: []].append(e)
        }

        var upstream: Set<String> = []
        var downstream: Set<String> = []
        var impactedEdges: Set<String> = []

        // Upstream directed BFS (edges entering seed/upstream)
        var upQueue = Array(seeds)
        var upVisited = seeds
        while !upQueue.isEmpty {
            let cur = upQueue.removeFirst()
            for e in incoming[cur] ?? [] {
                impactedEdges.insert(e.id)
                if upVisited.insert(e.sourceId).inserted {
                    if !seeds.contains(e.sourceId) {
                        upstream.insert(e.sourceId)
                    }
                    upQueue.append(e.sourceId)
                }
            }
        }

        // Downstream directed BFS (edges leaving seed/downstream)
        var downQueue = Array(seeds)
        var downVisited = seeds
        while !downQueue.isEmpty {
            let cur = downQueue.removeFirst()
            for e in outgoing[cur] ?? [] {
                impactedEdges.insert(e.id)
                if downVisited.insert(e.targetId).inserted {
                    if !seeds.contains(e.targetId) && !upstream.contains(e.targetId) {
                        downstream.insert(e.targetId)
                    }
                    downQueue.append(e.targetId)
                }
            }
        }

        return BlastAnalysis(
            seedIds: seeds,
            upstreamIds: upstream,
            downstreamIds: downstream,
            impactedEdgeIds: impactedEdges
        )
    }

    private func computeHoverNeighbors() -> Set<String>? {
        guard let hoveredNodeId else { return nil }
        var set: Set<String> = [hoveredNodeId]
        for e in graph.edges {
            if e.sourceId == hoveredNodeId { set.insert(e.targetId) }
            if e.targetId == hoveredNodeId { set.insert(e.sourceId) }
        }
        return set
    }

    private func shouldAnimateSignals(blastInfo: BlastAnalysis?) -> Bool {
        if graph.lens == .dataflow || graph.lens == .runtime { return true }
        if blastInfo != nil && !(blastInfo?.impactedEdgeIds.isEmpty ?? true) { return true }
        if hoveredNodeId != nil { return true }
        return graph.nodes.contains {
            $0.activeAgentIds.contains { $0.hasPrefix("wt:") || $0.hasPrefix("mcp:") }
        }
    }

    // MARK: - Camera & Event Handling

    private func handleScroll(
        deltaX: CGFloat,
        deltaY: CGFloat,
        modifiers: NSEvent.ModifierFlags,
        location: CGPoint
    ) {
        dismissContextMenu()

        let isZoomModifier = modifiers.contains(.control) || modifiers.contains(.command)
        let isOption = modifiers.contains(.option)

        if isZoomModifier && graph.lens.rawValue.hasPrefix("c4") {
            // Semantic C4 orbit switching on Ctrl/Cmd + Scroll
            let now = Date()
            guard now.timeIntervalSince(orbitScrollCooldown) > 0.28 else { return }
            guard abs(deltaY) > 1.5 else { return }
            guard let idx = Self.c4OrbitOrder.firstIndex(of: graph.lens) else { return }
            let nextIdx = deltaY > 0 ? max(0, idx - 1) : min(Self.c4OrbitOrder.count - 1, idx + 1)
            if nextIdx != idx {
                orbitScrollCooldown = now
                onSwitchLens(Self.c4OrbitOrder[nextIdx])
            }
            return
        }

        if isOption || isZoomModifier {
            // Cursor-focal zoom
            let factor = deltaY >= 0 ? 1.0 + min(0.25, Double(deltaY) * 0.015) : 1.0 / (1.0 + min(0.25, Double(-deltaY) * 0.015))
            zoomAtPoint(location, factor: factor)
        } else {
            // Smooth trackpad / mouse-wheel pan
            pan = CGSize(width: pan.width + deltaX, height: pan.height + deltaY)
        }
    }

    private func zoomAtPoint(_ screenPt: CGPoint, factor: Double) {
        let oldZoom = zoom
        let newZoom = clampZoom(oldZoom * factor)
        guard abs(newZoom - oldZoom) > 0.0001 else { return }
        let worldX = (Double(screenPt.x) - pan.width) / oldZoom
        let worldY = (Double(screenPt.y) - pan.height) / oldZoom
        zoom = newZoom
        pan = CGSize(
            width: Double(screenPt.x) - worldX * newZoom,
            height: Double(screenPt.y) - worldY * newZoom
        )
    }

    private func zoomAtViewportCenter(factor: Double) {
        zoomAtPoint(CGPoint(x: viewportSize.width * 0.5, y: viewportSize.height * 0.5), factor: factor)
    }

    private func clampZoom(_ value: Double) -> Double {
        min(2.6, max(0.25, value))
    }

    private func screenToWorld(_ pt: CGPoint) -> CGPoint {
        CGPoint(x: (pt.x - pan.width) / max(zoom, 0.01), y: (pt.y - pan.height) / max(zoom, 0.01))
    }

    private func hitTestNode(at worldPt: CGPoint) -> BlueprintNode? {
        for n in graph.nodes.reversed() {
            let rect = CGRect(x: n.x, y: n.y, width: n.width, height: n.height)
            if rect.contains(worldPt) { return n }
        }
        return nil
    }

    private func fitGraphToView(in size: CGSize) {
        guard !graph.nodes.isEmpty, size.width > 120, size.height > 120 else {
            resetCamera()
            return
        }
        let padding: Double = 54.0
        var minX = Double.greatestFiniteMagnitude
        var minY = Double.greatestFiniteMagnitude
        var maxX = -Double.greatestFiniteMagnitude
        var maxY = -Double.greatestFiniteMagnitude

        for n in graph.nodes {
            minX = min(minX, n.x)
            minY = min(minY, n.y)
            maxX = max(maxX, n.x + n.width)
            maxY = max(maxY, n.y + (graph.lens == .sequence ? 52.0 : n.height))
        }
        if graph.lens == .sequence {
            maxY += Double(max(180, graph.sequenceSteps.count * 48 + 70))
        }

        let contentW = max(1, maxX - minX)
        let contentH = max(1, maxY - minY)
        let availW = max(1, Double(size.width) - padding * 2)
        let availH = max(1, Double(size.height) - padding * 2)
        let fitZoom = clampZoom(min(availW / contentW, availH / contentH))

        zoom = fitZoom
        let midX = (minX + maxX) * 0.5
        let midY = (minY + maxY) * 0.5
        pan = CGSize(
            width: Double(size.width) * 0.5 - midX * fitZoom,
            height: Double(size.height) * 0.5 - midY * fitZoom
        )
    }

    private func resetCamera() {
        zoom = 1.0
        pan = .zero
    }

    private func dismissContextMenu() {
        if contextMenuPoint != nil {
            contextMenuPoint = nil
            contextMenuNode = nil
        }
    }

    // MARK: - Formatting Helpers

    private var selectedNode: BlueprintNode? {
        guard let selectedNodeId else { return nil }
        return graph.nodes.first { $0.id == selectedNodeId }
    }

    private func inspectLabel(for node: BlueprintNode) -> String {
        if !graph.repoRoot.isEmpty {
            let base = URL(fileURLWithPath: graph.repoRoot).lastPathComponent
            if !base.isEmpty { return base }
        }
        return node.label
    }

    private func inspectedNodeCopy(_ node: BlueprintNode) -> BlueprintNode {
        let base = inspectLabel(for: node)
        var copy = node
        copy.label = base
        return copy
    }

    private func nodeKindTag(_ kind: NodeKind) -> String {
        switch kind {
        case .actor: return "ACTOR"
        case .externalSystem: return "EXT"
        case .container: return "CONTAINER"
        case .crateOrPackage: return "CRATE"
        case .module: return "MODULE"
        case .routeOrEndpoint: return "ROUTE"
        case .ipcCommand: return "IPC"
        case .dbTable: return "TABLE"
        case .stateNode: return "STATE"
        case .queueOrTopic: return "QUEUE"
        }
    }

    private func diffColor(for state: DiffState, fallback: Color) -> Color {
        switch state {
        case .added: return Color(hex: "#34D399")
        case .modified: return Color(hex: "#F59E0B")
        case .removed: return Color(hex: "#EF4444")
        case .unchanged: return fallback
        }
    }

    private func truncate(_ s: String, max limit: Int) -> String {
        guard s.count > limit, limit > 1 else { return s }
        return String(s.prefix(limit - 1)) + "…"
    }
}

// MARK: - AppKit Scroll-Wheel, Orbit & Right-Click Catcher

struct CanvasEventCatcher: NSViewRepresentable {
    var onScroll: (CGFloat, CGFloat, NSEvent.ModifierFlags, CGPoint) -> Void
    /// Without it a right click is left to SwiftUI.
    var onRightClick: ((CGPoint) -> Void)?

    func makeNSView(context: Context) -> EventCatcherNSView {
        let view = EventCatcherNSView()
        view.onScroll = onScroll
        view.onRightClick = onRightClick
        return view
    }

    func updateNSView(_ nsView: EventCatcherNSView, context: Context) {
        nsView.onScroll = onScroll
        nsView.onRightClick = onRightClick
    }

    final class EventCatcherNSView: NSView {
        var onScroll: ((CGFloat, CGFloat, NSEvent.ModifierFlags, CGPoint) -> Void)?
        var onRightClick: ((CGPoint) -> Void)?

        private var scrollMonitor: Any?
        private var rightClickMonitor: Any?

        override var acceptsFirstResponder: Bool { false }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            removeMonitors()
            guard window != nil else { return }

            scrollMonitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { [weak self] event in
                guard let self, let win = self.window, event.window === win else { return event }
                let local = self.convert(event.locationInWindow, from: nil)
                guard self.bounds.contains(local) else { return event }
                // Convert AppKit bottom-left Y to SwiftUI top-left Y
                let swiftPoint = CGPoint(x: local.x, y: self.bounds.height - local.y)
                self.onScroll?(event.scrollingDeltaX, event.scrollingDeltaY, event.modifierFlags, swiftPoint)
                return nil
            }

            rightClickMonitor = NSEvent.addLocalMonitorForEvents(matching: .rightMouseDown) { [weak self] event in
                guard let self, let onRightClick = self.onRightClick, let win = self.window, event.window === win else { return event }
                let local = self.convert(event.locationInWindow, from: nil)
                guard self.bounds.contains(local) else { return event }
                let swiftPoint = CGPoint(x: local.x, y: self.bounds.height - local.y)
                onRightClick(swiftPoint)
                return nil
            }
        }

        override func removeFromSuperview() {
            removeMonitors()
            super.removeFromSuperview()
        }

        deinit {
            removeMonitors()
        }

        private func removeMonitors() {
            if let scrollMonitor {
                NSEvent.removeMonitor(scrollMonitor)
                self.scrollMonitor = nil
            }
            if let rightClickMonitor {
                NSEvent.removeMonitor(rightClickMonitor)
                self.rightClickMonitor = nil
            }
        }
    }
}
