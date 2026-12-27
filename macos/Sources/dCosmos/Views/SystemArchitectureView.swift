import AppKit
import dCosmosCore
import SwiftUI

private struct SysRenderNode: Identifiable {
    let id: String
    let label: String
    let subtitle: String
    let layer: Int
    let role: String
    let zone: ExecutionZone
    let zoneLabel: String
    let icon: ServiceIconKind
    let colorHex: String
    let repoPath: String?
    let scopePath: String?
    let filePath: String?
    let lineStart: Int?
    let lineEnd: Int?
    let codeSnippet: String?
    let bindings: [String]
    let drillTarget: String?
    let conditionExpr: String?
    let transformHint: String?
    var x: Double = 0
    var y: Double = 0
    var width: Double = 210
    var height: Double = 68
}

struct SystemArchitectureView: View {
    @EnvironmentObject var store: ObservatoryStore
    let overrideRepoPath: String?
    @Environment(\.openWindow) private var openWindow

    @State private var view3D: Bool = false
    @State private var quickFilter: String = ""
    @State private var sliceSeeds: Set<String> = []
    @State private var sliceHops: Int = 2 // 1, 2, or 64
    @State private var selectedNodeId: String?
    @State private var zoom: Double = 1.0
    @State private var pan: CGSize = .zero
    @State private var dragBasePan: CGSize?

    // L1 / L2 live state
    @State private var internals: ElementInternals?
    @State private var logicFlow: LogicFlowGraph?
    @State private var paramInputs: [String: String] = [:]
    @State private var traceActive: Bool = false
    @State private var tracePlaying: Bool = false
    @State private var traceStepIndex: Int = 0
    @State private var traceTimer: Timer?
    @State private var showCodePeek: Bool = false
    @State private var wipDrawerOpen: Bool = false

    // Screen Memory Drawer & AI CLI
    @State private var memoryOpen: Bool = false
    @State private var memoryMode: ExplainMode = .summary
    @State private var memoryNote: ScreenMemoryNote?
    @State private var memoryDraft: String = ""
    @State private var availableClis: [LocalAiCli] = []
    @State private var selectedCliId: String = "codex"
    @State private var aiBusy: Bool = false

    init(overrideRepoPath: String? = nil) {
        self.overrideRepoPath = overrideRepoPath
    }

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex
        let depth = store.systemDrillStack.last ?? .system(label: "System")

        VStack(spacing: 0) {
            toolbar(depth: depth, theme: theme, accent: accent)

            if let drift = store.commitDrift, (drift.totalCommitsAhead > 0 || drift.totalImpactedArtifacts > 0), case .system = depth {
                driftBanner(drift: drift, theme: theme, accent: accent)
            }

            HStack(spacing: 0) {
                ZStack(alignment: .bottomLeading) {
                    let built = buildRenderGraph(depth: depth)
                    let sliceResult = computeActiveSlice(edges: built.edges)
                    let traceResult = computeActiveTrace(depth: depth, nodes: built.nodes, edges: built.edges)

                    systemCanvas(
                        nodes: built.nodes,
                        edges: built.edges,
                        slice: sliceResult,
                        trace: traceResult,
                        depth: depth,
                        theme: theme,
                        accent: accent
                    )

                    // Slice Brief Card
                    if !sliceSeeds.isEmpty, let slice = sliceResult {
                        sliceBriefCard(nodes: built.nodes, edges: built.edges, slice: slice, theme: theme, accent: accent)
                            .padding(14)
                    }

                    // Trace Simulator Bar (L2)
                    if case .logic = depth, let lf = logicFlow {
                        traceSimulatorBar(logicFlow: lf, trace: traceResult, theme: theme, accent: accent)
                            .padding(14)
                    }
                }

                if showCodePeek, let sel = currentSelectedNode(depth: depth) {
                    codePeekPane(node: sel, theme: theme, accent: accent)
                }

                if wipDrawerOpen, let wip = store.wipReport {
                    wipImpactDrawer(wip: wip, theme: theme, accent: accent)
                }

                if memoryOpen {
                    screenMemoryDrawer(depth: depth, theme: theme, accent: accent)
                }
            }
        }
        .background(Color(hex: theme.bgHex))
        .onAppear {
            availableClis = SystemDigestAndNotes.detectLocalAiClis()
            if let firstAvail = availableClis.first(where: { $0.available }) {
                selectedCliId = firstAvail.id
            }
            loadDepthData(depth)
        }
        .onChange(of: store.systemDrillStack) { nextStack in
            stopTrace()
            selectedNodeId = nil
            sliceSeeds.removeAll()
            if let top = nextStack.last {
                loadDepthData(top)
            }
        }
    }

    // MARK: - Top Toolbar & Breadcrumbs

    private func toolbar(depth: SystemDrillCrumb, theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 8) {
            // Breadcrumb Trail
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(Array(store.systemDrillStack.enumerated()), id: \.element.id) { idx, crumb in
                        if idx > 0 {
                            Image(systemName: "chevron.right")
                                .font(.caption2)
                                .foregroundColor(Color(hex: theme.textMutedHex))
                        }
                        Button(crumb.label) {
                            store.systemDrillStack = Array(store.systemDrillStack.prefix(idx + 1))
                        }
                        .buttonStyle(.plain)
                        .font(.system(size: 11.5, weight: idx == store.systemDrillStack.count - 1 ? .bold : .medium))
                        .foregroundColor(idx == store.systemDrillStack.count - 1 ? Color(hex: accent) : Color(hex: theme.textSecondaryHex))
                    }
                }
            }

            Spacer()

            // Quick Filter
            HStack(spacing: 4) {
                Image(systemName: "line.3.horizontal.decrease.circle")
                    .font(.caption2)
                    .foregroundColor(Color(hex: theme.textMutedHex))
                TextField("Filter…", text: $quickFilter)
                    .textFieldStyle(.plain)
                    .font(.caption)
                    .frame(width: 110)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(Color(hex: theme.elevatedHex))
            .cornerRadius(6)

            // 2D / 3D Toggle
            Picker("", selection: $view3D) {
                Text("2D").tag(false)
                Text("3D").tag(true)
            }
            .pickerStyle(.segmented)
            .frame(width: 84)

            if let wip = store.wipReport, wip.hasUncommittedChanges {
                Menu("View ▾") {
                    Picker("Diff Mode", selection: $store.previewMode) {
                        Text("Live+Diff").tag("live-diff")
                        Text("HEAD").tag("head")
                    }
                }
                .menuStyle(.borderlessButton)
                .font(.caption)
            }

            let dirtySum = store.activeWorkspaceProjects.reduce(0) { $0 + $1.dirtyCount }
            if dirtySum > 0 && (store.commitDrift?.totalCommitsAhead ?? 0) == 0 {
                Button(action: {
                    memoryOpen = false
                    wipDrawerOpen.toggle()
                    if wipDrawerOpen { store.loadWipReportLazy() }
                }) {
                    Label("WIP (\(dirtySum))", systemImage: "waveform.path.ecg")
                        .font(.caption)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            if case .system = depth {
                Menu("Generate Map") {
                    Button("Create Template (docs/architecture.md)") {
                        if let root = primaryRepoURL {
                            let paths = store.activeWorkspaceProjects.map { $0.path }
                            if let rel = try? SystemDigestAndNotes.createSystemMapTemplate(at: root, projectPaths: paths) {
                                store.showToast("Created \(rel)")
                                store.refreshActiveRepo()
                            }
                        }
                    }
                    Divider()
                    ForEach(availableClis) { cli in
                        Button("AI: \(cli.label)\(cli.available ? "" : " (not in PATH)")") {
                            generateSystemMap(cliId: cli.id)
                        }
                        .disabled(!cli.available || aiBusy)
                    }
                }
                .menuStyle(.borderlessButton)
                .font(.caption)
            } else if case .internals(_, let repoPath, let elName, let scopePath) = depth {
                Menu("Explain Logic") {
                    ForEach(availableClis) { cli in
                        Button("Generate docs/flows with \(cli.id)") {
                            generateLogicFlowDoc(repoPath: repoPath, elementName: elName, scopePath: scopePath, cliId: cli.id)
                        }
                        .disabled(!cli.available || aiBusy)
                    }
                }
                .menuStyle(.borderlessButton)
                .font(.caption)
            }

            Button(action: { showCodePeek.toggle() }) {
                Label("Code", systemImage: "chevron.left.forwardslash.chevron.right")
                    .font(.caption)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)

            Button(action: {
                wipDrawerOpen = false
                memoryOpen.toggle()
                if memoryOpen { loadScreenMemory(for: depth) }
            }) {
                Label("Memory & AI", systemImage: "note.text")
                    .font(.caption)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)

            Button(action: {
                openWindow(value: DetachedSystemPayload(repoPath: primaryRepoURL?.path))
            }) {
                Image(systemName: "arrow.up.forward.square")
            }
            .buttonStyle(.plain)
            .help("Pop Out System Architecture")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(Color(hex: theme.panelHex).opacity(0.92))
    }

    private func driftBanner(drift: ImpactedArtifactReport, theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundColor(Color(hex: theme.goldHex))
            Text(drift.message)
                .font(.caption)
                .foregroundColor(Color(hex: theme.textPrimaryHex))
            Spacer()
            Button("Sync Impacted & Digest") {
                store.syncImpactedArtifacts()
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.mini)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Color(hex: theme.goldHex).opacity(0.14))
    }

    // MARK: - Canvas Rendering

    private func systemCanvas(
        nodes: [SysRenderNode],
        edges: [SysEdge],
        slice: SystemSliceResult?,
        trace: SimulatedTraceResult?,
        depth: SystemDrillCrumb,
        theme: CosmosTheme,
        accent: String
    ) -> some View {
        let q = quickFilter.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        return Canvas { ctx, size in
            var transform = CGAffineTransform.identity
            transform = transform.translatedBy(x: pan.width, y: pan.height)
            transform = transform.scaledBy(x: zoom, y: zoom)
            ctx.concatenate(transform)

            func project(_ x: Double, _ y: Double, layer: Int) -> CGPoint {
                if !view3D { return CGPoint(x: x, y: y) }
                let isoX = (x - y) * 0.72 + 420
                let isoY = (x + y) * 0.36 + Double(layer) * 90 + 40
                return CGPoint(x: isoX, y: isoY)
            }

            // Zone Containers (L0 only in 2D)
            if case .system = depth, !view3D {
                let grouped = Dictionary(grouping: nodes, by: { $0.zone })
                for (zone, zNodes) in grouped where !zNodes.isEmpty {
                    let minX = (zNodes.map { $0.x }.min() ?? 0) - 18
                    let minY = (zNodes.map { $0.y }.min() ?? 0) - 28
                    let maxX = (zNodes.map { $0.x + $0.width }.max() ?? 200) + 18
                    let maxY = (zNodes.map { $0.y + $0.height }.max() ?? 100) + 18
                    let zRect = CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
                    let zStyle = SystemTopology.zoneStyle(zone)
                    let zColor = Color(hex: zStyle.colorHex)
                    ctx.fill(Path(roundedRect: zRect, cornerRadius: 12), with: .color(zColor.opacity(0.06)))
                    ctx.stroke(Path(roundedRect: zRect, cornerRadius: 12), with: .color(zColor.opacity(0.4)), style: StrokeStyle(lineWidth: 1.4, dash: [6, 4]))
                    ctx.draw(
                        Text(zStyle.label.uppercased())
                            .font(.system(size: 10, weight: .bold, design: .monospaced))
                            .foregroundColor(zColor),
                        at: CGPoint(x: minX + 12, y: minY + 8),
                        anchor: .topLeading
                    )
                }
            }

            let nodeMap = Dictionary(uniqueKeysWithValues: nodes.map { ($0.id, $0) })

            // Edges
            for e in edges {
                guard let s = nodeMap[e.from], let t = nodeMap[e.to] else { continue }
                let p1 = project(s.x + s.width, s.y + s.height * 0.5, layer: s.layer)
                let p2 = project(t.x, t.y + t.height * 0.5, layer: t.layer)
                let inSlice = slice == nil || slice!.edgeIds.contains(e.id)
                let inTrace = trace == nil || trace!.edgeIds.contains(e.id)

                var path = Path()
                path.move(to: p1)
                let ctrl1 = CGPoint(x: p1.x + (p2.x - p1.x) * 0.45, y: p1.y)
                let ctrl2 = CGPoint(x: p1.x + (p2.x - p1.x) * 0.55, y: p2.y)
                path.addCurve(to: p2, control1: ctrl1, control2: ctrl2)

                let edgeColor: Color = e.kind == "error" ? .red : (e.kind == "io" ? .mint : Color(hex: accent))
                let alpha = (inSlice && inTrace) ? 0.78 : 0.14
                ctx.stroke(path, with: .color(edgeColor.opacity(alpha)), lineWidth: (trace != nil && inTrace) ? 2.4 : 1.6)

                if let lbl = e.label, !lbl.isEmpty, inSlice {
                    ctx.draw(
                        Text(lbl).font(.system(size: 9.5, design: .monospaced)).foregroundColor(Color(hex: theme.textSecondaryHex).opacity(alpha)),
                        at: CGPoint(x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 - 8)
                    )
                }
            }

            // Nodes
            for n in nodes {
                let pt = project(n.x, n.y, layer: n.layer)
                let rect = CGRect(x: pt.x, y: pt.y, width: n.width, height: n.height)
                let matchesFilter = q.isEmpty || n.label.lowercased().contains(q) || n.subtitle.lowercased().contains(q) || n.zone.rawValue.contains(q)
                let inSlice = slice == nil || slice!.nodeIds.contains(n.id)
                let inTrace = trace == nil || trace!.nodeSet.contains(n.id)
                let visibleAlpha = (matchesFilter && inSlice && inTrace) ? 1.0 : 0.22
                let isSel = (n.id == selectedNodeId) || sliceSeeds.contains(n.id)
                let isTraceHead = trace.flatMap { t in
                    let idx = min(traceStepIndex, max(0, t.order.count - 1))
                    return t.order.indices.contains(idx) ? t.order[idx] == n.id : false
                } ?? false

                let nColor = Color(hex: n.colorHex)
                let shapePath: Path
                if n.role == "decision" {
                    var d = Path()
                    d.move(to: CGPoint(x: rect.midX, y: rect.minY - 6))
                    d.addLine(to: CGPoint(x: rect.maxX + 6, y: rect.midY))
                    d.addLine(to: CGPoint(x: rect.midX, y: rect.maxY + 6))
                    d.addLine(to: CGPoint(x: rect.minX - 6, y: rect.midY))
                    d.closeSubpath()
                    shapePath = d
                } else {
                    shapePath = Path(roundedRect: rect, cornerRadius: 10)
                }

                ctx.fill(shapePath, with: .color(Color(hex: theme.panelHex).opacity(0.95 * visibleAlpha)))
                ctx.stroke(
                    shapePath,
                    with: .color((isTraceHead ? Color(hex: theme.goldHex) : (isSel ? Color(hex: accent) : nColor)).opacity(visibleAlpha)),
                    lineWidth: (isSel || isTraceHead) ? 2.6 : 1.5
                )

                // Service icon + label + subtitle
                let symName = SystemTopology.systemSymbolName(for: n.icon)
                ctx.draw(
                    Image(systemName: symName),
                    at: CGPoint(x: rect.minX + 16, y: rect.minY + 20)
                )
                ctx.draw(
                    Text(n.label).font(.system(size: 12.5, weight: .semibold)).foregroundColor(Color(hex: theme.textPrimaryHex).opacity(visibleAlpha)),
                    at: CGPoint(x: rect.minX + 30, y: rect.minY + 12),
                    anchor: .topLeading
                )
                ctx.draw(
                    Text(n.subtitle).font(.system(size: 10, design: .monospaced)).foregroundColor(Color(hex: theme.textMutedHex).opacity(visibleAlpha)),
                    at: CGPoint(x: rect.minX + 14, y: rect.minY + 34),
                    anchor: .topLeading
                )
            }
        }
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 2)
                .onChanged { val in
                    if dragBasePan == nil { dragBasePan = pan }
                    if let base = dragBasePan {
                        pan = CGSize(width: base.width + val.translation.width, height: base.height + val.translation.height)
                    }
                }
                .onEnded { _ in dragBasePan = nil }
        )
        .onTapGesture(count: 2) { loc in
            let built = buildRenderGraph(depth: depth)
            if let hit = hitTest(loc: loc, nodes: built.nodes) {
                drillIntoNode(hit, depth: depth)
            } else {
                selectedNodeId = nil
            }
        }
        .onTapGesture(count: 1) { loc in
            let built = buildRenderGraph(depth: depth)
            if let hit = hitTest(loc: loc, nodes: built.nodes) {
                selectedNodeId = hit.id
                if NSEvent.modifierFlags.contains(.shift) {
                    if sliceSeeds.contains(hit.id) { sliceSeeds.remove(hit.id) } else { sliceSeeds.insert(hit.id) }
                }
            }
        }
        .onExitCommand {
            selectedNodeId = nil
        }
        .gesture(MagnificationGesture().onChanged { zoom = min(2.4, max(0.3, $0)) })
        .contextMenu {
            if selectedNodeId != nil {
                Button("Clear Selection (Esc)") { selectedNodeId = nil }
                Divider()
            }
            let built = buildRenderGraph(depth: depth)
            if let sel = built.nodes.first(where: { $0.id == selectedNodeId }) ?? built.nodes.first {
                if sel.drillTarget != nil || sel.repoPath != nil {
                    Button("Inspect Internals / Logic Flow") { drillIntoNode(sel, depth: depth) }
                }
                Menu("Isolate System Slice") {
                    Button("1 Hop Around '\(sel.label)'") { sliceSeeds = [sel.id]; sliceHops = 1 }
                    Button("2 Hops Around '\(sel.label)'") { sliceSeeds = [sel.id]; sliceHops = 2 }
                    Button("Full Upstream -> Downstream Chain") { sliceSeeds = [sel.id]; sliceHops = 64 }
                    if !sliceSeeds.isEmpty {
                        Button("Clear Slice") { sliceSeeds.removeAll() }
                    }
                }
                if let rp = sel.repoPath {
                    Button("Open in C4 Blueprint") { store.openRepo(rp, lens: .c4Container) }
                    Button("Reveal in Finder") { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: rp)]) }
                }
                if case .logic = depth {
                    Button("Trace Execution From Here") {
                        traceActive = true
                        traceStepIndex = 0
                    }
                }
            }
            Divider()
            Button("Reset Zoom & Pan") { zoom = 1.0; pan = .zero }
        }
    }

    // MARK: - Subviews (Slice Brief, Trace Simulator, Code Peek, Screen Memory Drawer)

    private func sliceBriefCard(nodes: [SysRenderNode], edges: [SysEdge], slice: SystemSliceResult, theme: CosmosTheme, accent: String) -> some View {
        let sliceNodes = nodes.filter { slice.nodeIds.contains($0.id) }
        let zones = Array(Set(sliceNodes.map { $0.zone.rawValue.uppercased() })).sorted()
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("SYSTEM SLICE · \(sliceNodes.count) nodes")
                    .font(.caption.bold())
                    .foregroundColor(Color(hex: accent))
                Spacer()
                Picker("", selection: $sliceHops) {
                    Text("1 hop").tag(1)
                    Text("2 hops").tag(2)
                    Text("Full").tag(64)
                }
                .pickerStyle(.segmented)
                .frame(width: 150)
                Button("Clear") { sliceSeeds.removeAll() }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
            }
            Text("Zones crossed: \(zones.joined(separator: " -> "))")
                .font(.caption2)
                .foregroundColor(Color(hex: theme.textSecondaryHex))
        }
        .padding(10)
        .frame(width: 340)
        .background(Color(hex: theme.panelHex).opacity(0.95))
        .cornerRadius(9)
        .overlay(RoundedRectangle(cornerRadius: 9).stroke(Color(hex: accent).opacity(0.45), lineWidth: 1))
    }

    private func traceSimulatorBar(logicFlow: LogicFlowGraph, trace: SimulatedTraceResult?, theme: CosmosTheme, accent: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Button(traceActive ? "Reset Trace" : "Simulate Trace") {
                    traceActive.toggle()
                    traceStepIndex = 0
                    if !traceActive { stopTrace() }
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.small)

                if traceActive, let trace, !trace.order.isEmpty {
                    Button(action: { traceStepIndex = max(0, traceStepIndex - 1) }) {
                        Image(systemName: "backward.frame.fill")
                    }
                    .buttonStyle(.plain)

                    Button(action: { togglePlayTrace(maxSteps: trace.order.count) }) {
                        Image(systemName: tracePlaying ? "pause.fill" : "play.fill")
                    }
                    .buttonStyle(.plain)

                    Button(action: { traceStepIndex = min(trace.order.count - 1, traceStepIndex + 1) }) {
                        Image(systemName: "forward.frame.fill")
                    }
                    .buttonStyle(.plain)

                    Text("Step \(min(traceStepIndex + 1, trace.order.count))/\(trace.order.count)")
                        .font(.caption2.monospacedDigit())

                    if trace.order.indices.contains(traceStepIndex),
                       let st = trace.stepStates[trace.order[traceStepIndex]] {
                        Text("· \(st.deltaSummary)")
                            .font(.caption2)
                            .foregroundColor(Color(hex: theme.goldHex))
                            .lineLimit(1)
                    }
                }
            }

            if !logicFlow.params.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(logicFlow.params) { p in
                            HStack(spacing: 4) {
                                Text("\(p.name):")
                                    .font(.caption2.monospaced())
                                    .foregroundColor(Color(hex: theme.textMutedHex))
                                TextField(p.defaultSample, text: Binding(
                                    get: { paramInputs[p.name] ?? p.defaultSample },
                                    set: { paramInputs[p.name] = $0 }
                                ))
                                .textFieldStyle(.roundedBorder)
                                .font(.caption2.monospaced())
                                .frame(width: 140)
                            }
                        }
                    }
                }
            }
        }
        .padding(10)
        .background(Color(hex: theme.panelHex).opacity(0.95))
        .cornerRadius(9)
        .overlay(RoundedRectangle(cornerRadius: 9).stroke(Color(hex: accent).opacity(0.45), lineWidth: 1))
    }

    private func codePeekPane(node: SysRenderNode, theme: CosmosTheme, accent: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("SOURCE PEEK")
                    .font(.caption2.bold())
                    .foregroundColor(Color(hex: theme.textMutedHex))
                Spacer()
                Button(action: { showCodePeek = false }) { Image(systemName: "xmark") }.buttonStyle(.plain)
            }
            Text(node.label).font(.caption.bold())
            if let fp = node.filePath {
                Text("\(fp)\(node.lineStart.map { ":\($0)" } ?? "")")
                    .font(.caption2.monospaced())
                    .foregroundColor(Color(hex: accent))
            }
            ScrollView {
                Text(node.codeSnippet ?? "Select a handler or logic step to inspect its source lines.")
                    .font(.system(size: store.settings.monoFontSize, design: .monospaced))
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(10)
        .frame(width: 290)
        .background(Color(hex: theme.panelHex))
    }

    private func wipImpactDrawer(wip: WorkingTreeImpactReport, theme: CosmosTheme, accent: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("WIP IMPACT PREVIEW")
                    .font(.caption2.bold())
                    .foregroundColor(Color(hex: theme.goldHex))
                Spacer()
                Button(action: { wipDrawerOpen = false }) { Image(systemName: "xmark") }.buttonStyle(.plain)
            }
            Text("\(wip.totalDirtyFiles) uncommitted file(s) · Docs sync on commit")
                .font(.caption2)
                .foregroundColor(Color(hex: theme.textMutedHex))
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    Text("CONTRACT DELTAS").font(.system(size: 9.5, weight: .bold)).foregroundColor(Color(hex: theme.textMutedHex))
                    if wip.nodeDeltas.isEmpty {
                        Text("No structural deltas yet.").font(.caption2).foregroundColor(.secondary)
                    } else {
                        ForEach(wip.nodeDeltas) { d in
                            VStack(alignment: .leading, spacing: 2) {
                                Text("[\(d.state.uppercased())] \(d.label)").font(.caption.bold())
                                Text(d.detail).font(.caption2).foregroundColor(.secondary)
                            }
                        }
                    }
                    Text("LOGIC FLOW DELTAS").font(.system(size: 9.5, weight: .bold)).foregroundColor(Color(hex: theme.textMutedHex)).padding(.top, 4)
                    if wip.logicDeltas.isEmpty {
                        Text("No logic branch deltas detected.").font(.caption2).foregroundColor(.secondary)
                    } else {
                        ForEach(wip.logicDeltas) { d in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(d.label).font(.caption.bold())
                                Text(d.detail).font(.caption2).foregroundColor(.secondary)
                            }
                        }
                    }
                    Text("DRAFT DOC PREVIEW (NOT WRITTEN)").font(.system(size: 9.5, weight: .bold)).foregroundColor(Color(hex: theme.textMutedHex)).padding(.top, 4)
                    Text("\(wip.draftDocPreviews.count) managed block(s) · \(wip.staleNotesIfCommitted.count) memory note(s) would update on commit")
                        .font(.caption2)
                        .foregroundColor(.secondary)
                    Text("BOUNDARY CHECK").font(.system(size: 9.5, weight: .bold)).foregroundColor(Color(hex: theme.textMutedHex)).padding(.top, 4)
                    Text("\(wip.ruleViolationCount) rule violation(s)")
                        .font(.caption2)
                        .foregroundColor(wip.ruleViolationCount > 0 ? .red : .green)
                }
            }
        }
        .padding(10)
        .frame(width: 300)
        .background(Color(hex: theme.panelHex))
    }

    private func screenMemoryDrawer(depth: SystemDrillCrumb, theme: CosmosTheme, accent: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("SCREEN MEMORY")
                    .font(.caption2.bold())
                    .foregroundColor(Color(hex: theme.textMutedHex))
                Spacer()
                if memoryNote?.isStale == true {
                    Text("STALE")
                        .font(.caption2.bold())
                        .padding(.horizontal, 5)
                        .background(Color.orange.opacity(0.25))
                        .cornerRadius(4)
                }
                Button(action: { memoryOpen = false }) { Image(systemName: "xmark") }.buttonStyle(.plain)
            }

            Picker("Mode", selection: $memoryMode) {
                ForEach(ExplainMode.allCases) { m in
                    Text(m.label).tag(m)
                }
            }
            .labelsHidden()
            .onChange(of: memoryMode) { _ in loadScreenMemory(for: depth) }

            HStack(spacing: 6) {
                Menu("Explain with AI") {
                    ForEach(availableClis) { cli in
                        Button(cli.label) { explainWithAi(depth: depth, cliId: cli.id) }
                            .disabled(!cli.available || aiBusy)
                    }
                }
                .controlSize(.small)
                Spacer()
                Button("Save Note") { saveScreenMemory(for: depth) }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
            }

            TextEditor(text: $memoryDraft)
                .font(.system(size: 11.5, design: .monospaced))
                .frame(maxHeight: .infinity)
        }
        .padding(10)
        .frame(width: 310)
        .background(Color(hex: theme.panelHex))
    }

    // MARK: - Data Loading & Graph Construction

    private var primaryRepoURL: URL? {
        if let overrideRepoPath { return URL(fileURLWithPath: overrideRepoPath) }
        if let r = store.activeRepo { return URL(fileURLWithPath: r) }
        if let first = store.activeWorkspaceProjects.first?.path { return URL(fileURLWithPath: first) }
        return nil
    }

    private func buildRenderGraph(depth: SystemDrillCrumb) -> (nodes: [SysRenderNode], edges: [SysEdge]) {
        switch depth {
        case .system:
            return buildL0Graph()
        case .internals:
            guard let internals else { return ([], []) }
            return layoutLayeredLogicNodes(internals.nodes, edges: internals.edges, zone: internals.zone ?? .local)
        case .logic:
            guard let logicFlow else { return ([], []) }
            return layoutLayeredLogicNodes(logicFlow.nodes, edges: logicFlow.edges, zone: .local)
        }
    }

    private func buildL0Graph() -> (nodes: [SysRenderNode], edges: [SysEdge]) {
        // Prefer docs/architecture.md if present, else fall back to workspace projects
        if let docsPath = store.resolvedDocsStorage.docsRepoPath ?? primaryRepoURL?.path {
            let archURL = URL(fileURLWithPath: docsPath).appendingPathComponent("docs/architecture.md")
            if let raw = try? String(contentsOf: archURL, encoding: .utf8),
               let block = DocSurgicalSplicer.findMermaidBlocks(in: raw).first {
                let parsed = MermaidCodec.parseTopology(from: block.innerContent)
                if !parsed.nodes.isEmpty {
                    let projectByName = Dictionary(uniqueKeysWithValues: store.activeWorkspaceProjects.map { ($0.name.lowercased(), $0.path) })
                    var nodes: [SysRenderNode] = parsed.nodes.map { pn in
                        let zInfo = pn.subgraphId.flatMap { parsed.zones[$0] }
                        let zone = zInfo?.kind ?? SystemTopology.inferExecutionZone(label: pn.label)
                        let zLabel = zInfo?.label ?? SystemTopology.zoneStyle(zone).label
                        let icon = parsed.icons[pn.id] ?? SystemTopology.inferServiceIcon(label: pn.label)
                        let rp = projectByName[pn.label.lowercased()] ?? projectByName[pn.id.lowercased()]
                        return SysRenderNode(
                            id: pn.id,
                            label: pn.label,
                            subtitle: zLabel,
                            layer: SystemTopology.zoneStyle(zone).plane,
                            role: "service",
                            zone: zone,
                            zoneLabel: zLabel,
                            icon: icon,
                            colorHex: SystemTopology.zoneStyle(zone).colorHex,
                            repoPath: rp,
                            scopePath: nil,
                            filePath: "docs/architecture.md",
                            lineStart: nil,
                            lineEnd: nil,
                            codeSnippet: nil,
                            bindings: [],
                            drillTarget: rp,
                            conditionExpr: nil,
                            transformHint: nil
                        )
                    }
                    layoutByZone(&nodes)
                    let edges = parsed.edges.enumerated().map { SysEdge(id: "e\($0.offset)", from: $0.element.from, to: $0.element.to, label: $0.element.label) }
                    return (nodes, edges)
                }
            }
        }

        let projects = store.activeWorkspaceProjects
        var nodes = projects.map { ws -> SysRenderNode in
            let internals = LogicFlowExtractor.extractElementInternals(at: URL(fileURLWithPath: ws.path), elementName: ws.name)
            let zone = internals.zone ?? .local
            return SysRenderNode(
                id: slugIdentifier(ws.name),
                label: ws.name,
                subtitle: "\(internals.runtimeKind) · \(internals.handlers.count) handlers",
                layer: SystemTopology.zoneStyle(zone).plane,
                role: "service",
                zone: zone,
                zoneLabel: SystemTopology.zoneStyle(zone).label,
                icon: SystemTopology.inferServiceIcon(label: ws.name, subtitle: internals.runtimeKind),
                colorHex: SystemTopology.zoneStyle(zone).colorHex,
                repoPath: ws.path,
                scopePath: nil,
                filePath: nil,
                lineStart: nil,
                lineEnd: nil,
                codeSnippet: nil,
                bindings: internals.bindings.map { $0.name },
                drillTarget: ws.path,
                conditionExpr: nil,
                transformHint: nil
            )
        }
        layoutByZone(&nodes)
        return (nodes, [])
    }

    private func layoutByZone(_ nodes: inout [SysRenderNode]) {
        let order: [ExecutionZone] = [.local, .edge, .cloud, .ci, .external]
        var xCursor = 60.0
        for zone in order {
            let indices = nodes.indices.filter { nodes[$0].zone == zone }
            if indices.isEmpty { continue }
            var yCursor = 80.0
            for idx in indices {
                nodes[idx].x = xCursor
                nodes[idx].y = yCursor
                yCursor += nodes[idx].height + 28.0
            }
            xCursor += 270.0
        }
    }

    private func layoutLayeredLogicNodes(_ rawNodes: [LogicFlowNode], edges: [LogicFlowEdge], zone: ExecutionZone) -> ([SysRenderNode], [SysEdge]) {
        var nodes = rawNodes.map { n in
            SysRenderNode(
                id: n.id,
                label: n.label,
                subtitle: n.detail,
                layer: n.layer,
                role: n.role.rawValue,
                zone: zone,
                zoneLabel: SystemTopology.zoneStyle(zone).label,
                icon: SystemTopology.inferServiceIcon(label: n.label, subtitle: n.detail, role: n.role.rawValue),
                colorHex: roleColorHex(n.role),
                repoPath: primaryRepoURL?.path,
                scopePath: nil,
                filePath: n.filePath,
                lineStart: n.lineStart,
                lineEnd: n.lineEnd,
                codeSnippet: n.codeSnippet,
                bindings: n.bindings,
                drillTarget: n.drillTarget,
                conditionExpr: n.conditionExpr,
                transformHint: n.transformHint
            )
        }
        for layer in 0...2 {
            let indices = nodes.indices.filter { nodes[$0].layer == layer }
            var yCursor = 60.0
            for idx in indices {
                nodes[idx].x = 60.0 + Double(layer) * 280.0
                nodes[idx].y = yCursor
                yCursor += nodes[idx].height + 34.0
            }
        }
        let sysEdges = edges.map { SysEdge(id: $0.id, from: $0.from, to: $0.to, label: $0.label, kind: $0.kind) }
        return (nodes, sysEdges)
    }

    private func roleColorHex(_ role: LogicNodeRole) -> String {
        switch role {
        case .trigger: return "#FACC15"
        case .decision: return "#C084FC"
        case .step: return "#818CF8"
        case .io: return "#34D399"
        case .error: return "#FB7185"
        case .output: return "#38BDF8"
        }
    }

    private func loadDepthData(_ depth: SystemDrillCrumb) {
        switch depth {
        case .system:
            internals = nil
            logicFlow = nil
        case .internals(_, let repoPath, let elName, let scopePath):
            internals = LogicFlowExtractor.extractElementInternals(at: URL(fileURLWithPath: repoPath), elementName: elName, scopePath: scopePath)
            logicFlow = nil
        case .logic(_, let repoPath, let elName, let handlerId):
            let lf = try? LogicFlowExtractor.extractHandlerLogicFlow(at: URL(fileURLWithPath: repoPath), elementName: elName, handlerId: handlerId)
            logicFlow = lf
            if let lf {
                var defaults: [String: String] = [:]
                for p in lf.params { defaults[p.name] = p.defaultSample }
                paramInputs = defaults
            }
        }
        if memoryOpen { loadScreenMemory(for: depth) }
    }

    private func drillIntoNode(_ node: SysRenderNode, depth: SystemDrillCrumb) {
        switch depth {
        case .system:
            guard let rp = node.repoPath ?? primaryRepoURL?.path else { return }
            store.systemDrillStack.append(.internals(label: node.label, repoPath: rp, elementName: node.label, scopePath: node.scopePath))
        case .internals(_, let rp, let elName, _):
            guard let target = node.drillTarget else { return }
            store.systemDrillStack.append(.logic(label: node.label, repoPath: rp, elementName: elName, handlerId: target))
        case .logic(_, let rp, let elName, _):
            guard let target = node.drillTarget else { return }
            store.systemDrillStack.append(.logic(label: node.label, repoPath: rp, elementName: elName, handlerId: target))
        }
    }

    private func hitTest(loc: CGPoint, nodes: [SysRenderNode]) -> SysRenderNode? {
        let wx = (loc.x - pan.width) / zoom
        let wy = (loc.y - pan.height) / zoom
        return nodes.reversed().first { CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height).contains(CGPoint(x: wx, y: wy)) }
    }

    private func computeActiveSlice(edges: [SysEdge]) -> SystemSliceResult? {
        guard !sliceSeeds.isEmpty else { return nil }
        return SystemTopology.computeSystemSlice(
            seedIds: Array(sliceSeeds),
            edges: edges.map { SliceableEdge(id: $0.id, from: $0.from, to: $0.to) },
            hops: sliceHops
        )
    }

    private func computeActiveTrace(depth: SystemDrillCrumb, nodes: [SysRenderNode], edges: [SysEdge]) -> SimulatedTraceResult? {
        guard traceActive, case .logic = depth, let lf = logicFlow, let startId = lf.nodes.first?.id else { return nil }
        var inputs: [String: Any] = [:]
        for p in lf.params {
            inputs[p.name] = TraceSimulator.parseParamValue(paramInputs[p.name] ?? p.defaultSample)
        }
        return TraceSimulator.simulate(nodes: lf.nodes, edges: lf.edges, startNodeId: startId, inputs: inputs)
    }

    private func togglePlayTrace(maxSteps: Int) {
        if tracePlaying {
            stopTrace()
            return
        }
        tracePlaying = true
        traceTimer = Timer.scheduledTimer(withTimeInterval: 0.9, repeats: true) { _ in
            Task { @MainActor in
                if traceStepIndex + 1 < maxSteps {
                    traceStepIndex += 1
                } else {
                    stopTrace()
                }
            }
        }
    }

    private func stopTrace() {
        tracePlaying = false
        traceTimer?.invalidate()
        traceTimer = nil
    }

    private func currentSelectedNode(depth: SystemDrillCrumb) -> SysRenderNode? {
        guard let selectedNodeId else { return nil }
        return buildRenderGraph(depth: depth).nodes.first { $0.id == selectedNodeId }
    }

    // MARK: - AI & Screen Memories

    private func screenKey(for depth: SystemDrillCrumb) -> (key: String, title: String, element: String, files: [String]) {
        switch depth {
        case .system:
            return ("system-overview:\(memoryMode.rawValue)", "System Overview", "System", ["docs/architecture.md"])
        case .internals(_, _, let el, _):
            let files = Array(Set((internals?.handlers ?? []).map { $0.filePath })).sorted()
            return ("internals:\(el):\(memoryMode.rawValue)", "\(el) Internals", el, files)
        case .logic(_, _, let el, let hid):
            let fp = logicFlow?.filePath ?? ""
            return ("logic:\(el):\(hid):\(memoryMode.rawValue)", "\(el) · \(logicFlow?.handlerName ?? hid)", el, fp.isEmpty ? [] : [fp])
        }
    }

    private func loadScreenMemory(for depth: SystemDrillCrumb) {
        guard let root = primaryRepoURL else { return }
        let meta = screenKey(for: depth)
        let docsURL = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) }
        if let note = SystemDigestAndNotes.loadScreenMemory(repoURL: root, screenKey: meta.key, sourceFiles: meta.files, docsRepoURL: docsURL) {
            memoryNote = note
            memoryDraft = note.body
        } else {
            memoryNote = nil
            memoryDraft = ""
        }
    }

    private func saveScreenMemory(for depth: SystemDrillCrumb) {
        guard let root = primaryRepoURL else { return }
        let meta = screenKey(for: depth)
        let docsURL = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) }
        if let saved = try? SystemDigestAndNotes.saveScreenMemory(repoURL: root, screenKey: meta.key, title: meta.title, mode: memoryMode.rawValue, sourceFiles: meta.files, body: memoryDraft, docsRepoURL: docsURL) {
            memoryNote = saved
            store.showToast("Saved Screen Memory: \(saved.relPath)")
        }
    }

    private func explainWithAi(depth: SystemDrillCrumb, cliId: String) {
        guard let root = primaryRepoURL else { return }
        let meta = screenKey(for: depth)
        let docsURL = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) }
        aiBusy = true
        Task.detached {
            do {
                let note = try SystemDigestAndNotes.explainScreenWithCli(
                    repoURL: root,
                    screenKey: meta.key,
                    elementName: meta.element,
                    scopePath: nil,
                    mode: memoryMode,
                    sourceFiles: meta.files,
                    cliId: cliId,
                    docsRepoURL: docsURL
                )
                await MainActor.run {
                    memoryNote = note
                    memoryDraft = note.body
                    aiBusy = false
                    store.showToast("AI memory updated via \(cliId)")
                }
            } catch {
                await MainActor.run {
                    aiBusy = false
                    store.showToast("AI CLI failed: \(error.localizedDescription)")
                }
            }
        }
    }

    private func generateSystemMap(cliId: String) {
        guard let root = primaryRepoURL else { return }
        let paths = store.activeWorkspaceProjects.map { $0.path }
        aiBusy = true
        Task.detached {
            do {
                let rel = try SystemDigestAndNotes.generateSystemMapWithCli(repoURL: root, cliId: cliId, workspacePaths: paths)
                await MainActor.run {
                    aiBusy = false
                    store.showToast("Generated \(rel) via \(cliId)")
                    store.refreshActiveRepo()
                }
            } catch {
                await MainActor.run {
                    aiBusy = false
                    store.showToast("System map AI failed: \(error.localizedDescription)")
                }
            }
        }
    }

    private func generateLogicFlowDoc(repoPath: String, elementName: String, scopePath: String?, cliId: String) {
        let root = URL(fileURLWithPath: repoPath)
        let docsURL = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) }
        aiBusy = true
        Task.detached {
            do {
                let rel = try SystemDigestAndNotes.generateElementLogicWithCli(repoURL: root, elementName: elementName, scopePath: scopePath, cliId: cliId, docsRepoURL: docsURL)
                await MainActor.run {
                    aiBusy = false
                    store.showToast("Generated \(rel) via \(cliId)")
                }
            } catch {
                await MainActor.run {
                    aiBusy = false
                    store.showToast("Logic doc AI failed: \(error.localizedDescription)")
                }
            }
        }
    }
}
