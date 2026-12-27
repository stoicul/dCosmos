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

    @State private var zoom: Double = 1.0
    @State private var pan: CGSize = .zero
    @State private var dragBasePan: CGSize?
    @State private var draggingNodeId: String?
    @State private var dragNodeOrigin: CGPoint?
    @State private var contextNode: BlueprintNode?
    @State private var pulsePhase: Double = 0

    var body: some View {
        ZStack(alignment: .topTrailing) {
            GeometryReader { geo in
                let hasMcpPulse = graph.nodes.contains { $0.activeAgentIds.contains { $0.hasPrefix("mcp:") } }
                Group {
                    if hasMcpPulse {
                        TimelineView(.animation(minimumInterval: 0.06)) { timeline in
                            let phase = timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3.0) / 3.0
                            renderCanvas(phase: phase)
                        }
                    } else {
                        renderCanvas(phase: 0)
                    }
                }
                .contentShape(Rectangle())
                .gesture(
                    DragGesture(minimumDistance: 2)
                        .onChanged { val in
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
                                onPinNode(nid, origin.x + val.translation.width / zoom, origin.y + val.translation.height / zoom)
                            } else if let base = dragBasePan {
                                pan = CGSize(width: base.width + val.translation.width, height: base.height + val.translation.height)
                            }
                        }
                        .onEnded { _ in
                            draggingNodeId = nil
                            dragNodeOrigin = nil
                            dragBasePan = nil
                        }
                )
                .onTapGesture(count: 2) { loc in
                    let worldPt = screenToWorld(loc)
                    if hitTestNode(at: worldPt) == nil {
                        onSelectNode(nil)
                    }
                }
                .onTapGesture(count: 1) { loc in
                    let worldPt = screenToWorld(loc)
                    if let hit = hitTestNode(at: worldPt) {
                        onSelectNode(hit.id)
                    }
                }
                .onExitCommand {
                    onSelectNode(nil)
                }
                .gesture(
                    MagnificationGesture()
                        .onChanged { mag in
                            zoom = min(2.5, max(0.28, mag))
                        }
                )
                .contextMenu {
                    if selectedNodeId != nil {
                        Button("Clear Selection (Esc)") { onSelectNode(nil) }
                        Divider()
                    }
                    if let node = selectedNode ?? graph.nodes.first {
                        Button("Inspect '\(node.label)' in System View") { onInspectInSystem(node) }
                        Button("Split Pane Scoped Here") { onSplitPane(graph.lens, node.boundPaths.first) }
                        Button("Pop Out Window") { onPopOut(graph.lens, node.boundPaths.first) }
                        Divider()
                        Button("Pin Position") { onPinNode(node.id, node.x, node.y) }
                        if let rel = node.boundPaths.first, !graph.repoRoot.isEmpty {
                            Button("Reveal in Finder") {
                                let url = URL(fileURLWithPath: graph.repoRoot).appendingPathComponent(rel)
                                NSWorkspace.shared.activateFileViewerSelecting([url])
                            }
                        }
                    } else {
                        Button("Fit View") { resetCamera(in: geo.size) }
                        Button("Pop Out Canvas") { onPopOut(graph.lens, graph.scope) }
                    }
                }
            }

            // Floating Camera & Orbit Toolbar
            HStack(spacing: 6) {
                if graph.lens.rawValue.hasPrefix("c4") {
                    Menu("Orbit: \(graph.lens.label)") {
                        Button("Context") { onSwitchLens(.c4Context) }
                        Button("Container") { onSwitchLens(.c4Container) }
                        Button("Component") { onSwitchLens(.c4Component) }
                        Button("Code") { onSwitchLens(.c4Code) }
                    }
                    .menuStyle(.borderlessButton)
                    .font(.caption2)
                }
                Button(action: { zoom = max(0.3, zoom - 0.15) }) {
                    Image(systemName: "minus.magnifyingglass")
                }
                .buttonStyle(.plain)
                Text("\(Int(zoom * 100))%")
                    .font(.caption2.monospacedDigit())
                Button(action: { zoom = min(2.4, zoom + 0.15) }) {
                    Image(systemName: "plus.magnifyingglass")
                }
                .buttonStyle(.plain)
                Button(action: { zoom = 1.0; pan = .zero }) {
                    Image(systemName: "arrow.counterclockwise")
                }
                .buttonStyle(.plain)
                .help("Reset Zoom & Pan")
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(Color(hex: theme.panelHex).opacity(0.9))
            .cornerRadius(8)
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(hex: accentHex).opacity(0.35), lineWidth: 1))
            .padding(12)
        }
        .background(Color(hex: theme.bgHex))
    }

    private var selectedNode: BlueprintNode? {
        guard let selectedNodeId else { return nil }
        return graph.nodes.first { $0.id == selectedNodeId }
    }

    private func renderCanvas(phase: Double) -> some View {
        Canvas { ctx, size in
            drawGrid(ctx: &ctx, size: size)

            var transform = CGAffineTransform.identity
            transform = transform.translatedBy(x: pan.width, y: pan.height)
            transform = transform.scaledBy(x: zoom, y: zoom)
            ctx.concatenate(transform)

            if graph.lens == .sequence {
                drawSequenceDiagram(ctx: &ctx)
            } else {
                let blastHighlight = computeBlastSet()
                drawBlueprintEdges(ctx: &ctx, blastSet: blastHighlight, phase: phase)
                drawBlueprintNodes(ctx: &ctx, blastSet: blastHighlight)
            }
        }
    }

    private func screenToWorld(_ pt: CGPoint) -> CGPoint {
        CGPoint(x: (pt.x - pan.width) / zoom, y: (pt.y - pan.height) / zoom)
    }

    private func hitTestNode(at worldPt: CGPoint) -> BlueprintNode? {
        for n in graph.nodes.reversed() {
            let rect = CGRect(x: n.x, y: n.y, width: n.width, height: n.height)
            if rect.contains(worldPt) { return n }
        }
        return nil
    }

    private func resetCamera(in size: CGSize) {
        zoom = 1.0
        pan = .zero
    }

    private func computeBlastSet() -> Set<String>? {
        guard blastMode || graph.lens == .blastRadius, let sid = selectedNodeId else { return nil }
        var set: Set<String> = [sid]
        var queue = [sid]
        while !queue.isEmpty {
            let cur = queue.removeFirst()
            for e in graph.edges where e.sourceId == cur || e.targetId == cur {
                let other = (e.sourceId == cur) ? e.targetId : e.sourceId
                if set.insert(other).inserted { queue.append(other) }
            }
        }
        return set
    }

    private func drawGrid(ctx: inout GraphicsContext, size: CGSize) {
        let step = 32.0 * zoom
        guard step >= 8 else { return }
        let offX = pan.width.truncatingRemainder(dividingBy: step)
        let offY = pan.height.truncatingRemainder(dividingBy: step)
        var x = offX
        while x < size.width {
            var p = Path()
            p.move(to: CGPoint(x: x, y: 0))
            p.addLine(to: CGPoint(x: x, y: size.height))
            ctx.stroke(p, with: .color(Color(hex: accentHex).opacity(0.06)), lineWidth: 1)
            x += step
        }
        var y = offY
        while y < size.height {
            var p = Path()
            p.move(to: CGPoint(x: 0, y: y))
            p.addLine(to: CGPoint(x: size.width, y: y))
            ctx.stroke(p, with: .color(Color(hex: accentHex).opacity(0.06)), lineWidth: 1)
            y += step
        }
    }

    private func drawBlueprintEdges(ctx: inout GraphicsContext, blastSet: Set<String>?, phase: Double) {
        let activeAgents = Set(graph.nodes.filter { !$0.activeAgentIds.isEmpty }.map { $0.id })
        for e in graph.edges where e.points.count >= 2 {
            let inBlast = blastSet == nil || (blastSet!.contains(e.sourceId) && blastSet!.contains(e.targetId))
            let isViolation = e.violatesRuleId != nil
            let isAgentEdge = activeAgents.contains(e.sourceId) || activeAgents.contains(e.targetId)

            var path = Path()
            path.move(to: CGPoint(x: e.points[0][0], y: e.points[0][1]))
            for pt in e.points.dropFirst() {
                path.addLine(to: CGPoint(x: pt[0], y: pt[1]))
            }

            let strokeColor: Color = isViolation ? .red : (isAgentEdge ? Color(hex: theme.goldHex) : Color(hex: accentHex))
            ctx.stroke(path, with: .color(strokeColor.opacity(inBlast ? 0.68 : 0.12)), lineWidth: isViolation || isAgentEdge ? 2.1 : 1.5)

            if isAgentEdge, let first = e.points.first, let last = e.points.last {
                let cx = first[0] + (last[0] - first[0]) * phase
                let cy = first[1] + (last[1] - first[1]) * phase
                let dot = Path(ellipseIn: CGRect(x: cx - 3.5, y: cy - 3.5, width: 7, height: 7))
                ctx.fill(dot, with: .color(Color(hex: theme.goldHex)))
            }

            if let lbl = e.label, !lbl.isEmpty, inBlast {
                let mid = e.points[e.points.count / 2]
                ctx.draw(
                    Text(lbl).font(.system(size: 9.5, design: .monospaced)).foregroundColor(Color(hex: theme.textSecondaryHex)),
                    at: CGPoint(x: mid[0], y: mid[1] - 9)
                )
            }
        }
    }

    private func drawBlueprintNodes(ctx: inout GraphicsContext, blastSet: Set<String>?) {
        for n in graph.nodes {
            let inBlast = blastSet == nil || blastSet!.contains(n.id)
            let isSel = (n.id == selectedNodeId)
            let hasAgent = !n.activeAgentIds.isEmpty
            let rect = CGRect(x: n.x, y: n.y, width: n.width, height: n.height)
            let rounded = Path(roundedRect: rect, cornerRadius: 9)

            let strokeColor: Color
            if hasAgent {
                strokeColor = Color(hex: theme.goldHex)
            } else if n.diffState == .added {
                strokeColor = .green
            } else if n.diffState == .modified {
                strokeColor = .orange
            } else if isSel {
                strokeColor = Color(hex: accentHex)
            } else {
                strokeColor = Color(hex: accentHex).opacity(0.45)
            }

            ctx.fill(rounded, with: .color(Color(hex: theme.panelHex).opacity(inBlast ? 0.96 : 0.25)))
            ctx.stroke(rounded, with: .color(strokeColor.opacity(inBlast ? 1.0 : 0.25)), lineWidth: isSel || hasAgent ? 2.4 : 1.4)

            let isRemoved = (n.diffState == .removed)
            if inBlast {
                ctx.draw(
                    Text(n.label).font(.system(size: 12.5, weight: .semibold)).foregroundColor(Color(hex: theme.textPrimaryHex).opacity(isRemoved ? 0.55 : 1.0)),
                    at: CGPoint(x: n.x + 12, y: n.y + 12),
                    anchor: .topLeading
                )
                if n.diffState != .unchanged {
                    let badge = n.diffState == .added ? "+ NEW" : (n.diffState == .removed ? "- REMOVED" : "~ WIP")
                    let badgeColor: Color = n.diffState == .added ? .green : (n.diffState == .removed ? .red : .orange)
                    ctx.draw(
                        Text(badge).font(.system(size: 8.5, weight: .bold, design: .monospaced)).foregroundColor(badgeColor),
                        at: CGPoint(x: n.x + n.width - 10, y: n.y + 10),
                        anchor: .topTrailing
                    )
                }
                if let sub = n.subtitle {
                    ctx.draw(
                        Text(sub).font(.system(size: 10, design: .monospaced)).foregroundColor(Color(hex: theme.textMutedHex)),
                        at: CGPoint(x: n.x + 12, y: n.y + 32),
                        anchor: .topLeading
                    )
                }
                if graph.lens == .entityRelation, let cols = graph.erColumns[n.id] {
                    for (ci, col) in cols.prefix(8).enumerated() {
                        let badge = col.isPrimary ? "PK " : (col.isForeignKey ? "FK " : "   ")
                        ctx.draw(
                            Text("\(badge)\(col.name): \(col.colType)")
                                .font(.system(size: 9.5, design: .monospaced))
                                .foregroundColor(col.isPrimary ? Color(hex: theme.goldHex) : Color(hex: theme.textSecondaryHex)),
                            at: CGPoint(x: n.x + 12, y: n.y + 48 + Double(ci) * 16),
                            anchor: .topLeading
                        )
                    }
                }
                if showPorts, let port = n.activeRuntimePort {
                    let pill = CGRect(x: n.x + n.width - 58, y: n.y - 10, width: 52, height: 18)
                    ctx.fill(Path(roundedRect: pill, cornerRadius: 5), with: .color(Color.green.opacity(0.85)))
                    ctx.draw(
                        Text(":\(port)").font(.system(size: 9.5, weight: .bold, design: .monospaced)).foregroundColor(.black),
                        at: CGPoint(x: pill.midX, y: pill.midY)
                    )
                }
            }
        }
    }

    private func drawSequenceDiagram(ctx: inout GraphicsContext) {
        var xMap: [String: Double] = [:]
        for n in graph.nodes {
            let rect = CGRect(x: n.x, y: n.y, width: n.width, height: 48)
            ctx.fill(Path(roundedRect: rect, cornerRadius: 8), with: .color(Color(hex: theme.panelHex)))
            ctx.stroke(Path(roundedRect: rect, cornerRadius: 8), with: .color(Color(hex: accentHex)), lineWidth: 1.5)
            ctx.draw(Text(n.label).font(.system(size: 12, weight: .semibold)).foregroundColor(Color(hex: theme.textPrimaryHex)), at: CGPoint(x: rect.midX, y: rect.midY))

            let cx = rect.midX
            xMap[n.id] = cx
            var lifeline = Path()
            lifeline.move(to: CGPoint(x: cx, y: rect.maxY))
            lifeline.addLine(to: CGPoint(x: cx, y: rect.maxY + Double(max(180, graph.sequenceSteps.count * 44 + 60))))
            ctx.stroke(lifeline, with: .color(Color(hex: theme.textMutedHex).opacity(0.35)), style: StrokeStyle(lineWidth: 1.2, dash: [5, 5]))
        }

        for (i, step) in graph.sequenceSteps.enumerated() {
            guard let x1 = xMap[step.fromNodeId], let x2 = xMap[step.toNodeId] else { continue }
            let y = 148.0 + Double(i) * 44.0
            var line = Path()
            line.move(to: CGPoint(x: x1, y: y))
            line.addLine(to: CGPoint(x: x2, y: y))
            ctx.stroke(line, with: .color(Color(hex: accentHex)), lineWidth: 1.6)
            ctx.draw(
                Text("\(step.index). [\(step.protocolName)] \(step.message)")
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundColor(Color(hex: theme.textSecondaryHex)),
                at: CGPoint(x: (x1 + x2) * 0.5, y: y - 12)
            )
        }
    }
}
