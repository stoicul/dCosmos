import AppKit
import dCosmosCore
import SwiftUI

private struct SysRenderNode: Identifiable {
    var id: String
    let label: String
    let subtitle: String
    let layer: Int
    let role: SysRole
    let zone: ExecutionZone
    let zoneLabel: String
    var subgraphId: String? = nil
    var subgraphLabel: String? = nil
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
    let diffState: String? // "added" | "modified" | "removed"
    /// Shown instead of the role's own tag, e.g. "TOPIC" for a queue-shaped card.
    var tag: String? = nil
    var infra: InfraComponent? = nil
    /// Stands for a whole frame of the diagram that an arrow points at.
    var isGroup = false
    /// Id in the system diagram, set on cards shown around an opened project.
    var outsideId: String? = nil
    var x: Double = 0
    var y: Double = 0
    var width: Double = 224
    var height: Double = 66
}

private struct SysEdge: Identifiable {
    let id: String
    let from: String
    let to: String
    let label: String?
    var kind: String = "flow"
}

private struct SysGraph {
    var nodes: [SysRenderNode] = []
    var edges: [SysEdge] = []
    /// Frames of the diagram.
    var groups: [MapGroup] = []
    var outside: SysOutside?
}

/// The rest of the system, shown around an opened project.
private struct SysOutside {
    var nodes: [SysRenderNode]
    var edges: [SysEdge]
    var groups: [MapGroup]
    /// Stands for the opened project; edges of the system point at it.
    let frameId: String
    let frameLabel: String
    /// The frame around the contents of the project in 2D.
    var box: CGRect = .zero
}

/// Keeps the last 3D layout, so turning the map does not compute it again.
private final class SystemMapCache {
    private var key: Int?
    private var map: SystemMap?

    func map(key: Int, make: () -> SystemMap) -> SystemMap {
        if self.key == key, let map { return map }
        let made = make()
        self.key = key
        map = made
        return made
    }
}

private enum SysGroupBy: String, CaseIterable {
    case projects = "Projects"
    case zones = "Zones"
    case roles = "Roles"
}

private enum SysFlowSource: String, CaseIterable {
    case live = "Live Code"
    case aiFlow = "AI Flow"
}

private struct DepthCacheEntry {
    let loadedAt: Date
    let internals: ElementInternals?
    let logicFlow: LogicFlowGraph?
    let aiFlowGraph: (nodes: [SysRenderNode], edges: [SysEdge], sourceRelPath: String)?
}

private struct DiscoveredArchDoc {
    let repoPath: String
    let relPath: String
    let isSingleSubprojectHijack: Bool
    let content: String
}

struct SystemArchitectureView: View {
    @EnvironmentObject var store: ObservatoryStore
    let overrideRepoPath: String?
    @Environment(\.openWindow) private var openWindow

    // View & Camera state (separate 2D pan vs 3D cx/cy offset)
    @State private var view3D: Bool = false
    @State private var orbitYaw: Double = SystemMapProjection.defaultYaw
    @State private var orbitPitch: Double = SystemMapProjection.defaultPitch
    @State private var dragBaseOrbit: (yaw: Double, pitch: Double)?
    @State private var pan2D: CGSize = .zero
    @State private var pan3D: CGSize = .zero
    @State private var dragBasePan: CGSize?
    @State private var zoom: Double = 1.0
    @State private var pinchBaseZoom: Double?
    @State private var flowCometsEnabled: Bool = true
    @State private var isFullscreen: Bool = false
    @State private var mapCache = SystemMapCache()

    // Map or data flow. Held without observing it: only `DataFlowView` draws from it.
    @State private var showsDataFlow = false
    @State private var dataFlow = DataFlowState()

    // Filtering, Grouping, Source
    @State private var quickFilter: String = ""
    @FocusState private var filterFocused: Bool
    @State private var groupBy: SysGroupBy = .projects
    @State private var flowSource: SysFlowSource = .live
    @State private var bannerDismissed: Bool = false

    // Node dragging & hover
    @State private var nodeOffsets: [String: CGSize] = [:]
    @State private var draggingNodeId: String?
    @State private var dragNodeBaseOffset: CGSize?
    @State private var hoveredNodeId: String?

    // Slice & Selection
    @State private var sliceSeeds: Set<String> = []
    @State private var sliceHops: Int = 2 // 1, 2, or 64
    @State private var selectedNodeId: String?

    // L0 / L1 / L2 live state & cache
    @State private var l0ProjectMeta: [String: ElementInternals] = [:]
    @State private var inventory: SystemInventory?
    @State private var inventoryTask: Task<Void, Never>?
    /// Detected components that the written diagram does not mention.
    @State private var missingComponents: [String] = []
    /// Shows the detected system although a written diagram exists.
    @State private var preferDetected: Bool = false
    @State private var internals: ElementInternals?
    @State private var logicFlow: LogicFlowGraph?
    @State private var aiFlowCache: (nodes: [SysRenderNode], edges: [SysEdge], sourceRelPath: String)?
    @State private var depthCache: [String: DepthCacheEntry] = [:]
    @State private var depthLoading: Bool = false
    @State private var depthLoadTask: Task<Void, Never>?
    @State private var depthSpinnerTask: Task<Void, Never>?

    // Trace state (works at L0, L1, L2)
    @State private var paramInputs: [String: String] = [:]
    @State private var customParamKeys: [String] = []
    @State private var newParamKey: String = ""
    @State private var showAddParam: Bool = false
    @State private var traceActive: Bool = false
    @State private var tracePlaying: Bool = false
    @State private var traceStepIndex: Int = 0
    @State private var traceTimer: Timer?

    // Drawers & Modals
    @State private var showCodePeek: Bool = false
    @State private var wipDrawerOpen: Bool = false
    @State private var wipLoading: Bool = false
    private struct MarkdownSourceTarget: Identifiable {
        let repoPath: String
        let relPath: String
        var id: String { "\(repoPath)::\(relPath)" }
    }

    @State private var markdownSourceTarget: MarkdownSourceTarget?

    // Screen Memory Drawer & AI CLI
    @State private var memoryOpen: Bool = false
    @State private var memoryEditing: Bool = false
    @State private var memoryMode: ExplainMode = .summary
    @State private var memoryNote: ScreenMemoryNote?
    @State private var memoryDraft: String = ""
    @State private var availableClis: [LocalAiCli] = []
    @State private var selectedCliId: String = "codex"
    @State private var aiBusy: Bool = false

    // Keyboard monitor handle
    @State private var keyMonitor: Any?

    init(overrideRepoPath: String? = nil) {
        self.overrideRepoPath = overrideRepoPath
    }

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex
        let depth = store.systemDrillStack.last ?? .system(label: rootCrumbLabel)
        let archDoc = findArchitectureDoc()
        let built = buildRenderGraph(depth: depth, archDoc: archDoc)
        let activeSlice = computeActiveSlice(edges: built.edges)
        let traceResult = computeActiveTrace(depth: depth, nodes: built.nodes, edges: built.edges)
        // Everything on the canvas: the open screen and the system around it.
        let shownNodes = built.nodes + (built.outside?.nodes ?? [])
        let shownEdges = built.edges + (built.outside?.edges ?? [])

        VStack(spacing: 0) {
            toolbar(depth: depth, archDoc: archDoc, theme: theme, accent: accent)

            if !bannerDismissed, case .system = depth {
                if let drift = store.commitDrift, (drift.totalCommitsAhead > 0 || drift.totalImpactedArtifacts > 0) {
                    driftBanner(drift: drift, archDoc: archDoc, theme: theme, accent: accent)
                } else if let doc = archDoc, doc.isSingleSubprojectHijack {
                    hijackBanner(doc: doc, theme: theme)
                } else if archDoc == nil && !store.activeWorkspaceProjects.isEmpty {
                    autoBaselineBanner(theme: theme, accent: accent)
                }
            }

            if case .internals = depth, let internals {
                internalsStripBar(internals: internals, theme: theme, accent: accent)
            }

            HStack(spacing: 0) {
                if isDataFlowOpen {
                    DataFlowView(state: dataFlow, theme: theme, accent: accent)
                } else {
                    ZStack {
                        systemCanvas(
                            nodes: shownNodes,
                            edges: shownEdges,
                            graph: built,
                            slice: activeSlice,
                            trace: traceResult,
                            depth: depth,
                            theme: theme,
                            accent: accent
                        )

                        // Floating loading indicator (delayed 140ms)
                        if depthLoading {
                            VStack {
                                HStack(spacing: 6) {
                                    ProgressView().controlSize(.mini)
                                    Text("Loading layer…")
                                        .font(.caption2.monospaced())
                                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(Color(hex: theme.panelHex).opacity(0.92))
                                .cornerRadius(8)
                                .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(hex: accent).opacity(0.35), lineWidth: 1))
                                .padding(.top, 12)
                                Spacer()
                            }
                        }

                        // Top-left floating "View Explanation" pill when Screen Memory exists
                        if let note = memoryNote, !memoryOpen {
                            VStack {
                                HStack {
                                    Button(action: {
                                        wipDrawerOpen = false
                                        memoryOpen = true
                                        memoryEditing = false
                                    }) {
                                        HStack(spacing: 5) {
                                            Circle()
                                                .fill(note.isStale ? Color(hex: "#FBBF24") : Color(hex: "#34D399"))
                                                .frame(width: 6, height: 6)
                                            Text("View Explanation")
                                                .font(.system(size: 11, weight: .semibold))
                                            if note.isStale {
                                                Text("STALE")
                                                    .font(.system(size: 8.5, weight: .bold))
                                                    .foregroundColor(Color(hex: "#FBBF24"))
                                            }
                                        }
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 5)
                                        .background(Color(hex: theme.panelHex).opacity(0.94))
                                        .cornerRadius(99)
                                        .overlay(Capsule().stroke(Color(hex: accent).opacity(0.4), lineWidth: 1))
                                    }
                                    .buttonStyle(.plain)
                                    .padding(12)
                                    Spacer()
                                }
                                Spacer()
                            }
                        }

                        // Bottom overlays: Legend + HUD + Trace / Slice / Floating Selection Card
                        VStack(spacing: 8) {
                            Spacer()

                            HStack(alignment: .bottom, spacing: 10) {
                                VStack(alignment: .leading, spacing: 8) {
                                    if !sliceSeeds.isEmpty, let slice = activeSlice {
                                        sliceBriefCard(nodes: built.nodes, edges: built.edges, slice: slice, theme: theme, accent: accent)
                                    }

                                    if traceActive || (depth.isLogic && logicFlow != nil) {
                                        traceSimulatorBar(depth: depth, nodes: built.nodes, trace: traceResult, theme: theme, accent: accent)
                                    }

                                    roleLegendBar(depth: depth, theme: theme)
                                }

                                Spacer()

                                VStack(alignment: .trailing, spacing: 8) {
                                    if let selId = selectedNodeId, let sel = shownNodes.first(where: { $0.id == selId }) {
                                        floatingSelectionCard(
                                            node: sel,
                                            nodes: shownNodes,
                                            edges: shownEdges,
                                            depth: depth,
                                            trace: traceResult,
                                            theme: theme,
                                            accent: accent
                                        )
                                    }

                                    canvasHudBar(depth: depth, theme: theme, accent: accent)
                                }
                            }
                            .padding(12)
                        }
                    }

                }

                if !isDataFlowOpen, showCodePeek, let sel = currentSelectedNode(nodes: built.nodes) {
                    codePeekPane(node: sel, theme: theme, accent: accent)
                }

                if wipDrawerOpen {
                    wipImpactDrawer(theme: theme, accent: accent)
                }

                if memoryOpen {
                    screenMemoryDrawer(depth: depth, theme: theme, accent: accent)
                }
            }
        }
        .background(Color(hex: theme.bgHex))
        .sheet(item: $markdownSourceTarget) { target in
            VStack(spacing: 0) {
                DocReaderView(
                    repoPath: target.repoPath,
                    docRelPath: target.relPath,
                    theme: theme,
                    accentHex: accent,
                    onBack: { markdownSourceTarget = nil }
                )
            }
            .frame(minWidth: 720, minHeight: 540)
        }
        .onAppear {
            availableClis = SystemDigestAndNotes.detectLocalAiClis()
            if let preferred = store.settings.aiProvider,
               availableClis.contains(where: { $0.id == preferred && $0.available }) {
                selectedCliId = preferred
            } else if let firstAvail = availableClis.first(where: { $0.available }) {
                selectedCliId = firstAvail.id
            }
            syncRootCrumbLabel()
            refreshL0ProjectMeta()
            loadDepthData(depth)
            loadScreenMemory(for: depth)
            installKeyMonitor()
        }
        .onChange(of: store.settings.aiProvider) { next in
            if let next, availableClis.contains(where: { $0.id == next && $0.available }) {
                selectedCliId = next
            }
        }
        .onDisappear {
            stopTrace()
            depthSpinnerTask?.cancel()
            depthLoadTask?.cancel()
            inventoryTask?.cancel()
            removeKeyMonitor()
        }
        .onChange(of: store.architectureRevision) { _ in
            refreshL0ProjectMeta()
            loadDataFlow()
        }
        .onChange(of: isDataFlowOpen) { _ in loadDataFlow() }
        .onChange(of: view3D) { dataFlow.set3D($0) }
        .onChange(of: inventory) { _ in loadDataFlow() }
        .onChange(of: store.activeWorkspaceProjects.map(\.dirtyCount)) { _ in loadDataFlow() }
        .onChange(of: store.settings.activeWorkspaceId) { _ in
            resetForWorkspaceSwitch()
        }
        .onChange(of: store.activeWorkspaceProjects.map { $0.path }) { _ in
            refreshL0ProjectMeta()
            loadDataFlow()
        }
        .onChange(of: store.systemDrillStack) { nextStack in
            stopTrace()
            selectedNodeId = nil
            sliceSeeds.removeAll()
            nodeOffsets.removeAll()
            if view3D {
                pan3D = .zero
                zoom = 1.0
            }
            if let top = nextStack.last {
                // Auto-switch to 2D on L2 entry for clean left-to-right DAG flow
                if case .logic = top {
                    view3D = false
                }
                loadDepthData(top)
                loadScreenMemory(for: top)
            }
        }
        .onChange(of: traceStepIndex) { nextIdx in
            guard traceActive, let trace = computeActiveTrace(depth: depth, nodes: built.nodes, edges: built.edges) else { return }
            if trace.order.indices.contains(nextIdx) {
                selectedNodeId = trace.order[nextIdx]
            }
        }
        .onChange(of: flowSource) { _ in
            loadDepthData(depth, forceRefresh: false)
        }
    }

    // MARK: - Data Flow

    /// The data flow is about the whole system, so it is only offered on the system screen.
    private var isDataFlowOpen: Bool {
        guard showsDataFlow else { return false }
        if case .system = store.systemDrillStack.last ?? .system(label: rootCrumbLabel) { return true }
        return false
    }

    private func loadDataFlow() {
        guard isDataFlowOpen else { return }
        dataFlow.set3D(view3D)
        dataFlow.load(paths: store.activeWorkspaceProjects.map(\.path), inventory: inventory)
    }

    // MARK: - Breadcrumb Helpers

    private var rootCrumbLabel: String {
        if let ws = store.activeWorkspaceGroup, !ws.name.isEmpty {
            return "System · \(ws.name)"
        }
        return "System"
    }

    private func syncRootCrumbLabel() {
        guard !store.systemDrillStack.isEmpty else {
            store.systemDrillStack = [.system(label: rootCrumbLabel)]
            return
        }
        if case .system = store.systemDrillStack[0] {
            let expected = rootCrumbLabel
            if store.systemDrillStack[0].label != expected {
                store.systemDrillStack[0] = .system(label: expected)
            }
        }
    }

    private func resetForWorkspaceSwitch() {
        stopTrace()
        depthLoadTask?.cancel()
        store.systemDrillStack = [.system(label: rootCrumbLabel)]
        zoom = 1.0
        pinchBaseZoom = nil
        pan2D = .zero
        pan3D = .zero
        orbitYaw = SystemMapProjection.defaultYaw
        orbitPitch = SystemMapProjection.defaultPitch
        selectedNodeId = nil
        hoveredNodeId = nil
        sliceSeeds.removeAll()
        quickFilter = ""
        nodeOffsets.removeAll()
        depthCache.removeAll()
        internals = nil
        logicFlow = nil
        aiFlowCache = nil
        bannerDismissed = false
        inventory = nil
        missingComponents = []
        preferDetected = false
        refreshL0ProjectMeta()
        loadScreenMemory(for: .system(label: rootCrumbLabel))
    }

    private func runtimeSummaryBadge(depth: SystemDrillCrumb, archDoc: DiscoveredArchDoc?) -> String {
        switch depth {
        case .system:
            if showsDetected(archDoc), let inventory {
                let scope = inventory.truncated ? "partly read" : "\(inventory.components.count) components"
                return "Detected · \(scope)"
            }
            if let archDoc {
                return "AI / \(archDoc.relPath)"
            }
            return "Auto baseline"
        case .internals:
            if let internals {
                return "\(internals.runtimeKind) · \(internals.handlers.count) handlers"
            }
            return "Scanning…"
        case .logic:
            if let logicFlow {
                return logicFlow.summary
            }
            if let ai = aiFlowCache {
                return "AI / \(ai.sourceRelPath)"
            }
            return "Loading flow…"
        }
    }

    // MARK: - Top Toolbar & Breadcrumbs

    private func toolbar(depth: SystemDrillCrumb, archDoc: DiscoveredArchDoc?, theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 8) {
            // Breadcrumb Trail
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 5) {
                    ForEach(Array(store.systemDrillStack.enumerated()), id: \.element.id) { idx, crumb in
                        let isLast = idx == store.systemDrillStack.count - 1
                        let label: String = {
                            if idx == 0, case .system = crumb { return rootCrumbLabel }
                            return crumb.label
                        }()
                        if idx > 0 {
                            Image(systemName: "chevron.right")
                                .font(.caption2)
                                .foregroundColor(Color(hex: theme.textMutedHex))
                        }
                        Button(label) {
                            store.systemDrillStack = Array(store.systemDrillStack.prefix(idx + 1))
                        }
                        .buttonStyle(.plain)
                        .disabled(isLast)
                        .font(.system(size: 11.5, weight: isLast ? .bold : .medium))
                        .foregroundColor(isLast ? Color(hex: accent) : Color(hex: theme.textSecondaryHex))
                    }

                    // Summary badge next to breadcrumbs
                    Text(runtimeSummaryBadge(depth: depth, archDoc: archDoc))
                        .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color(hex: theme.elevatedHex))
                        .cornerRadius(5)
                        .lineLimit(1)
                }
            }

            Spacer()

            if case .system = depth {
                Picker("", selection: $showsDataFlow) {
                    Text("Map").tag(false)
                    Text("Data flow").tag(true)
                }
                .pickerStyle(.segmented)
                .frame(width: 140)
                .help("Switch between the system map and how data moves through the code")
            }

            if !isDataFlowOpen, case .system = depth, hasUsableDiagram(archDoc), inventory != nil {
                detectedSwitch(diagramPath: archDoc?.relPath ?? "the diagram", theme: theme)
            }

            // Quick Filter
            if !isDataFlowOpen {
                HStack(spacing: 4) {
                    Image(systemName: "line.3.horizontal.decrease.circle")
                        .font(.caption2)
                        .foregroundColor(Color(hex: theme.textMutedHex))
                    TextField("Filter… (/)", text: $quickFilter)
                        .textFieldStyle(.plain)
                        .font(.caption)
                        .frame(width: 112)
                        .focused($filterFocused)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(Color(hex: theme.elevatedHex))
                .cornerRadius(6)
            }

            // 2D / 3D Toggle
            Picker("", selection: $view3D) {
                Text("2D").tag(false)
                Text("3D").tag(true)
            }
            .pickerStyle(.segmented)
            .frame(width: 82)

            // Expanded View Menu
            if !isDataFlowOpen {
                Menu("View") {
                    Picker("Group By", selection: $groupBy) {
                        ForEach(SysGroupBy.allCases, id: \.self) { g in
                            Text("Group By: \(g.rawValue)").tag(g)
                        }
                    }
                    Toggle("Tech Badges", isOn: Binding(
                        get: { store.settings.showTechBadges },
                        set: { val in store.updateSettings { $0.showTechBadges = val } }
                    ))
                    Divider()
                    Picker("Diff Mode", selection: $store.previewMode) {
                        Text("Live+Diff").tag("live-diff")
                        Text("HEAD").tag("head")
                    }
                    Picker("Source", selection: $flowSource) {
                        ForEach(SysFlowSource.allCases, id: \.self) { src in
                            Text(src.rawValue).tag(src)
                        }
                    }
                    if let target = markdownTargetForCurrentDepth(depth: depth, archDoc: archDoc) {
                        Divider()
                        Button("View Markdown Source (\(target.relPath))") {
                            markdownSourceTarget = MarkdownSourceTarget(repoPath: target.repoPath, relPath: target.relPath)
                        }
                    }
                    if let docsPath = store.resolvedDocsStorage.docsRepoPath {
                        Divider()
                        Button("Docs: \(URL(fileURLWithPath: docsPath).lastPathComponent)") {
                            store.settingsInitialTab = .docs
                            store.settingsOpen = true
                        }
                    }
                }
                .menuStyle(.borderlessButton)
                .font(.caption)
            }

            // Contextual status pill (Sync or WIP)
            if let drift = store.commitDrift, (drift.totalImpactedArtifacts > 0 || drift.totalCommitsAhead > 0) {
                Button(action: { store.syncImpactedArtifacts() }) {
                    Label(
                        drift.totalImpactedArtifacts > 0 ? "Sync (\(drift.totalImpactedArtifacts))" : "+\(drift.totalCommitsAhead) · Sync",
                        systemImage: "arrow.clockwise"
                    )
                    .font(.caption)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .help(drift.message)
            } else {
                let dirtySum = store.activeWorkspaceProjects.reduce(0) { $0 + $1.dirtyCount }
                if dirtySum > 0 {
                    Button(action: { openWipDrawer() }) {
                        Label("WIP (\(dirtySum))", systemImage: "waveform.path.ecg")
                            .font(.caption)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
            }

            if case .system = depth {
                Menu {
                    Button("Create Template (docs/architecture.md)") {
                        let targetRoot = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) } ?? primaryRepoURL
                        if let root = targetRoot {
                            let paths = store.activeWorkspaceProjects.map { $0.path }
                            if let rel = try? SystemDigestAndNotes.createSystemMapTemplate(at: root, projectPaths: paths) {
                                store.showToast("Created \(rel) in \(root.lastPathComponent)")
                                store.refreshActiveRepo()
                            }
                        } else {
                            store.showToast("Open a project or workspace first")
                        }
                    }
                    Divider()
                    ForEach(availableClis) { cli in
                        Button("AI: \(cli.label)\(cli.available ? "" : " (not in PATH)")") {
                            selectedCliId = cli.id
                            store.updateSettings { $0.aiProvider = cli.id }
                            generateSystemMap(cliId: cli.id)
                        }
                        .disabled(!cli.available || aiBusy)
                    }
                    Divider()
                    Button("AI Provider & Model Settings…") {
                        store.settingsInitialTab = .docs
                        store.settingsOpen = true
                    }
                } label: {
                    HStack(spacing: 4) {
                        if aiBusy {
                            ProgressView().controlSize(.mini)
                        } else {
                            Image(systemName: "sparkles").font(.caption2)
                        }
                        Text(aiBusy ? "Generating…" : "Generate Map").font(.caption)
                    }
                }
                .menuStyle(.borderlessButton)
            } else if case .internals(_, let repoPath, let elName, let scopePath) = depth {
                Menu("Explain Logic") {
                    ForEach(availableClis) { cli in
                        Button("Generate docs/flows with \(cli.id)") {
                            selectedCliId = cli.id
                            store.updateSettings { $0.aiProvider = cli.id }
                            generateLogicFlowDoc(repoPath: repoPath, elementName: elName, scopePath: scopePath, cliId: cli.id)
                        }
                        .disabled(!cli.available || aiBusy)
                    }
                    Divider()
                    Button("AI Provider & Model Settings…") {
                        store.settingsInitialTab = .docs
                        store.settingsOpen = true
                    }
                }
                .menuStyle(.borderlessButton)
                .font(.caption)
            }

            // Trace toggle (works at L0, L1, L2)
            if !isDataFlowOpen {
                Button(action: {
                    if traceActive {
                        let count = buildRenderGraph(depth: depth, archDoc: archDoc).nodes.count
                        togglePlayTrace(maxSteps: max(1, count))
                    } else {
                        traceActive = true
                        traceStepIndex = 0
                    }
                }) {
                    Label(traceActive ? (tracePlaying ? "Pause" : "Play") : "Trace", systemImage: tracePlaying ? "pause.fill" : "play.fill")
                        .font(.caption)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Button(action: { showCodePeek.toggle() }) {
                    Label("Code", systemImage: "chevron.left.forwardslash.chevron.right")
                        .font(.caption)
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }

            Button(action: {
                wipDrawerOpen = false
                memoryOpen.toggle()
                if memoryOpen { loadScreenMemory(for: depth) }
            }) {
                HStack(spacing: 4) {
                    Image(systemName: "note.text").font(.caption2)
                    Text("Memory").font(.caption)
                    if let note = memoryNote {
                        Circle()
                            .fill(note.isStale ? Color(hex: "#FBBF24") : Color(hex: "#34D399"))
                            .frame(width: 6, height: 6)
                    }
                }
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

            Button(action: { isFullscreen.toggle() }) {
                Image(systemName: isFullscreen ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
            }
            .buttonStyle(.plain)
            .help(isFullscreen ? "Exit Full Screen (Esc)" : "Full Screen System View")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(Color(hex: theme.panelHex).opacity(0.92))
    }

    // MARK: - Drift, Hijack & Auto-Baseline Banners

    @ViewBuilder
    private func detectedSwitch(diagramPath: String, theme: CosmosTheme) -> some View {
        Picker("", selection: $preferDetected) {
            Text("Diagram").tag(false)
            Text("Detected").tag(true)
        }
        .pickerStyle(.segmented)
        .frame(width: 150)
        .help("Switch between \(diagramPath) and the system read from config files and code")
        if !missingComponents.isEmpty {
            Button("\(missingComponents.count) not in diagram") { preferDetected = true }
                .buttonStyle(.plain)
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(Color(hex: theme.goldHex))
                .help("Found in config or code, but not in the diagram: \(missingComponents.joined(separator: ", "))")
        }
    }

    private func driftBanner(drift: ImpactedArtifactReport, archDoc: DiscoveredArchDoc?, theme: CosmosTheme, accent: String) -> some View {
        let driftedProjects = drift.projects.filter { $0.commitsAhead > 0 }
        let summaryList = driftedProjects.prefix(4).map { "\($0.name) (+\($0.commitsAhead) commits)" }.joined(separator: " · ")

        return HStack(spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundColor(Color(hex: theme.goldHex))
            VStack(alignment: .leading, spacing: 1) {
                Text(drift.message)
                    .font(.caption.bold())
                    .foregroundColor(Color(hex: theme.textPrimaryHex))
                    .lineLimit(1)
                if !summaryList.isEmpty {
                    Text(summaryList + (driftedProjects.count > 4 ? " · +\(driftedProjects.count - 4) more" : ""))
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                        .lineLimit(1)
                }
            }
            Spacer()
            Button("Sync Anchors") {
                store.syncImpactedArtifacts()
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.mini)

            Button("Update Docs with AI (\(selectedCliId))") {
                store.updateArchitecture(includeLocal: true)
            }
            .buttonStyle(.bordered)
            .controlSize(.mini)
            .disabled(aiBusy || store.architectureUpdating)

            Button(action: { bannerDismissed = true }) {
                Image(systemName: "xmark")
                    .font(.caption2)
                    .foregroundColor(Color(hex: theme.textMutedHex))
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Color(hex: theme.goldHex).opacity(0.14))
    }

    private func hijackBanner(doc: DiscoveredArchDoc, theme: CosmosTheme) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "info.circle.fill")
                .foregroundColor(Color(hex: "#FBBF24"))
            Text("Single-subproject map (\(doc.relPath) in \(URL(fileURLWithPath: doc.repoPath).lastPathComponent)) found inside a multi-project workspace. Showing the detected system instead — generate a workspace-level docs/architecture.md.")
                .font(.caption)
                .foregroundColor(Color(hex: theme.textPrimaryHex))
                .lineLimit(2)
            Spacer()
            Button("Generate Workspace Map (\(selectedCliId))") {
                generateSystemMap(cliId: selectedCliId)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.mini)
            .disabled(aiBusy)
            Button(action: { bannerDismissed = true }) {
                Image(systemName: "xmark").font(.caption2)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Color(hex: "#FBBF24").opacity(0.12))
    }

    private func autoBaselineBanner(theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "sparkles")
                .foregroundColor(Color(hex: accent))
            Text(inventory == nil
                ? "Reading config files and code…"
                : "Showing the system detected in config files and code. Generate docs/architecture.md to add descriptions and grouping.")
                .font(.caption)
                .foregroundColor(Color(hex: theme.textPrimaryHex))
                .lineLimit(1)
            Spacer()
            Button("Generate Map (\(selectedCliId))") {
                generateSystemMap(cliId: selectedCliId)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.mini)
            .disabled(aiBusy)
            Button(action: { bannerDismissed = true }) {
                Image(systemName: "xmark").font(.caption2)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(Color(hex: accent).opacity(0.12))
    }

    // MARK: - L1 Internals Bar Strip

    private func internalsStripBar(internals: ElementInternals, theme: CosmosTheme, accent: String) -> some View {
        let bindingEntries = TechGlossary.detectTechnologies(
            label: internals.elementName,
            subtitle: internals.runtimeKind,
            bindings: internals.bindings.map { "\($0.name) \($0.kind)" },
            zone: internals.zone,
            limit: 10
        )

        return HStack(spacing: 10) {
            if !internals.handlers.isEmpty {
                Text("Handlers:")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 5) {
                        ForEach(internals.handlers.prefix(12)) { h in
                            Button(action: {
                                if case .internals(_, let rp, let elName, _) = store.systemDrillStack.last {
                                    store.systemDrillStack.append(.logic(label: h.name, repoPath: rp, elementName: elName, handlerId: h.id))
                                }
                            }) {
                                HStack(spacing: 3) {
                                    Image(systemName: "arrow.turn.down.right")
                                        .font(.system(size: 8.5))
                                        .foregroundColor(Color(hex: theme.goldHex))
                                    Text(h.name)
                                        .font(.system(size: 10.5, weight: .medium, design: .monospaced))
                                }
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(Color(hex: theme.elevatedHex))
                                .cornerRadius(5)
                                .overlay(RoundedRectangle(cornerRadius: 5).stroke(Color(hex: accent).opacity(0.28), lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }

            if !bindingEntries.isEmpty && store.settings.showTechBadges {
                Divider().frame(height: 16)
                Text("Bindings:")
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                TechBadgeRow(entries: bindingEntries, compact: true)
                    .frame(maxWidth: 320, alignment: .leading)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 5)
        .background(Color(hex: theme.panelHex).opacity(0.75))
    }

    // MARK: - 3D Map

    /// Frame of every card in 3D: the groups of the diagram, or projects, zones or roles.
    private func mapFrames(for graph: SysGraph, depth: SystemDrillCrumb, accent: String) -> (groups: [MapGroup], groupOf: [String: String]) {
        var groups: [MapGroup] = []
        var groupOf: [String: String] = [:]
        func put(_ n: SysRenderNode, in id: String, label: String, colorHex: String) {
            if !groups.contains(where: { $0.id == id }) { groups.append(MapGroup(id: id, label: label, colorHex: colorHex)) }
            groupOf[n.id] = id
        }
        if let outside = graph.outside {
            groups = outside.groups.map {
                $0.id == outside.frameId ? MapGroup(id: $0.id, label: $0.label, parentId: $0.parentId, colorHex: accent) : $0
            }
            for n in outside.nodes {
                guard let id = n.subgraphId else { continue }
                put(n, in: id, label: n.subgraphLabel ?? n.zoneLabel, colorHex: SystemTopology.zoneStyle(n.zone).colorHex)
            }
            for n in graph.nodes { groupOf[n.id] = outside.frameId }
            return (groups, groupOf)
        }
        let cards = graph.nodes.filter { !$0.isGroup }
        let usesDiagram = depth.isSystem && groupBy == .projects && cards.contains { $0.subgraphId != nil }
        if usesDiagram { groups = graph.groups }
        let layerNames: [String]
        switch depth {
        case .system: layerNames = ["Edge & Clients", "Core Services", "Data & External"]
        case .internals: layerNames = ["Triggers & Routes", "Handlers & Logic", "Bindings & Storage"]
        case .logic: layerNames = ["Entry & Inputs", "Branches & Steps", "Effects & Return"]
        }
        for n in cards {
            let zoneColor = SystemTopology.zoneStyle(n.zone).colorHex
            if usesDiagram {
                if let id = n.subgraphId { put(n, in: id, label: n.subgraphLabel ?? n.zoneLabel, colorHex: zoneColor) }
            } else if !depth.isSystem || groupBy == .roles {
                let layer = min(2, max(0, n.layer))
                put(n, in: "layer:\(layer)", label: layerNames[layer], colorHex: ["#FACC15", accent, "#34D399"][layer])
            } else if groupBy == .projects {
                let info = projectFrameInfo(for: n)
                put(n, in: info.key, label: info.title, colorHex: info.isProject ? accent : zoneColor)
            } else {
                put(n, in: "zone:\(n.zone.rawValue)", label: SystemTopology.zoneStyle(n.zone).label, colorHex: zoneColor)
            }
        }
        return (groups, groupOf)
    }

    private func mapRenderer(
        nodes: [SysRenderNode],
        edges: [SysEdge],
        graph: SysGraph,
        depth: SystemDrillCrumb,
        size: CGSize,
        theme: CosmosTheme,
        accent: String
    ) -> SystemMapRenderer {
        let framed = mapFrames(for: graph, depth: depth, accent: accent)
        // The map is tilted, so it can be deeper than the canvas is high.
        let aspect = max(80, size.width - 48) / max(80, size.height - 96) * sin(SystemMapProjection.defaultPitch)
        let ids = nodes.filter { !$0.isGroup }.map(\.id)
        var hasher = Hasher()
        hasher.combine(ids)
        hasher.combine(framed.groupOf)
        for g in framed.groups { hasher.combine([g.id, g.label, g.parentId ?? "", g.colorHex]) }
        for e in edges { hasher.combine([e.from, e.to]) }
        hasher.combine((aspect * 20).rounded())
        let map = mapCache.map(key: hasher.finalize()) {
            SystemMap(nodes: ids, groupOf: framed.groupOf, groups: framed.groups, edges: edges.map { ($0.from, $0.to) }, aspect: aspect)
        }
        let projection = SystemMapProjection(
            map: map,
            yaw: orbitYaw,
            pitch: orbitPitch,
            zoom: zoom,
            panX: pan3D.width,
            panY: pan3D.height,
            viewW: size.width,
            viewH: size.height
        )
        return SystemMapRenderer(map: map, projection: projection, theme: theme, openFrameId: graph.outside?.frameId)
    }

    // MARK: - Canvas Rendering

    private func systemCanvas(
        nodes: [SysRenderNode],
        edges: [SysEdge],
        graph: SysGraph,
        slice: SystemSliceResult?,
        trace: SimulatedTraceResult?,
        depth: SystemDrillCrumb,
        theme: CosmosTheme,
        accent: String
    ) -> some View {
        let q = quickFilter.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let reduceMotion = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        let animateComets = flowCometsEnabled && !reduceMotion

        // Filter to sliced subgraph when System Slice is active
        let visibleNodes: [SysRenderNode] = slice.map { sl in nodes.filter { sl.nodeIds.contains($0.id) } } ?? nodes
        let visibleEdges: [SysEdge] = slice.map { sl in edges.filter { sl.edgeIds.contains($0.id) } } ?? edges

        // 1-hop neighbor set for hover or selection illumination
        let focusId = hoveredNodeId ?? selectedNodeId
        let hoverNeighbors: Set<String> = {
            guard let fid = focusId else { return [] }
            var set: Set<String> = [fid]
            for e in visibleEdges {
                if e.from == fid { set.insert(e.to) }
                if e.to == fid { set.insert(e.from) }
            }
            return set
        }()

        return GeometryReader { geo in
            let canvasSize = geo.size
            let map = view3D
                ? mapRenderer(nodes: visibleNodes, edges: visibleEdges, graph: graph, depth: depth, size: canvasSize, theme: theme, accent: accent)
                : nil

            TimelineView(.animation(minimumInterval: 1.0 / 30.0, paused: !animateComets)) { timeline in
                let phase = animateComets ? timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 100.0) : 0.0

                Canvas { ctx, size in
                    let nodeMap = Dictionary(visibleNodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
                    let activePan = view3D ? pan3D : pan2D

                    // 2-tier blueprint drafting grid + radial spotlight in both 2D and 3D
                    drawSysBlueprintGrid(ctx: &ctx, size: size, zoom: view3D ? 1.0 : zoom, pan: activePan, theme: theme, accent: accent)

                    if let map {
                        draw3DScene(
                            ctx: &ctx,
                            map: map,
                            edges: visibleEdges,
                            nodeMap: nodeMap,
                            trace: trace,
                            hoverNeighbors: hoverNeighbors,
                            q: q,
                            phase: phase,
                            animateComets: animateComets,
                            depth: depth,
                            theme: theme,
                            accent: accent
                        )
                    } else {
                        draw2DScene(
                            ctx: &ctx,
                            size: size,
                            nodes: visibleNodes,
                            edges: visibleEdges,
                            outside: slice == nil ? graph.outside : nil,
                            nodeMap: nodeMap,
                            trace: trace,
                            hoverNeighbors: hoverNeighbors,
                            q: q,
                            phase: phase,
                            animateComets: animateComets,
                            depth: depth,
                            theme: theme,
                            accent: accent
                        )
                    }
                }
            }
            .contentShape(Rectangle())
            .onContinuousHover { phase in
                switch phase {
                case .active(let loc):
                    let hit = hitTest(loc: loc, nodes: visibleNodes, map: map)
                    hoveredNodeId = hit?.id
                case .ended:
                    hoveredNodeId = nil
                }
            }
            .gesture(
                DragGesture(minimumDistance: 3)
                    .onChanged { val in
                        if !view3D {
                            if draggingNodeId == nil && dragBasePan == nil {
                                if let hit = hitTest(loc: val.startLocation, nodes: visibleNodes, map: map) {
                                    draggingNodeId = hit.id
                                    dragNodeBaseOffset = nodeOffsets[hit.id] ?? .zero
                                } else {
                                    dragBasePan = pan2D
                                }
                            }
                            if let nid = draggingNodeId, let base = dragNodeBaseOffset {
                                nodeOffsets[nid] = CGSize(
                                    width: base.width + val.translation.width / max(0.2, zoom),
                                    height: base.height + val.translation.height / max(0.2, zoom)
                                )
                            } else if let base = dragBasePan {
                                pan2D = CGSize(width: base.width + val.translation.width, height: base.height + val.translation.height)
                            }
                        } else {
                            // Shift-drag moves the map, a plain drag turns it.
                            if dragBaseOrbit == nil && dragBasePan == nil {
                                if NSEvent.modifierFlags.contains(.shift) {
                                    dragBasePan = pan3D
                                } else {
                                    dragBaseOrbit = (orbitYaw, orbitPitch)
                                }
                            }
                            if let base = dragBasePan {
                                pan3D = CGSize(width: base.width + val.translation.width, height: base.height + val.translation.height)
                            } else if let base = dragBaseOrbit {
                                orbitYaw = base.yaw + val.translation.width * 0.008
                                let range = SystemMapProjection.pitchRange
                                orbitPitch = min(range.upperBound, max(range.lowerBound, base.pitch + val.translation.height * 0.007))
                            }
                        }
                    }
                    .onEnded { _ in
                        draggingNodeId = nil
                        dragNodeBaseOffset = nil
                        dragBasePan = nil
                        dragBaseOrbit = nil
                    }
            )
            .onTapGesture(count: 2) { loc in
                if let hit = hitTest(loc: loc, nodes: visibleNodes, map: map) {
                    drillIntoNode(hit, depth: depth)
                } else {
                    selectedNodeId = nil
                }
            }
            .onTapGesture(count: 1) { loc in
                if let hit = hitTest(loc: loc, nodes: visibleNodes, map: map) {
                    selectedNodeId = hit.id
                    if NSEvent.modifierFlags.contains(.shift) {
                        if sliceSeeds.contains(hit.id) { sliceSeeds.remove(hit.id) } else { sliceSeeds.insert(hit.id) }
                    }
                } else {
                    selectedNodeId = nil
                }
            }
            .gesture(
                MagnificationGesture()
                    .onChanged { mag in
                        if pinchBaseZoom == nil { pinchBaseZoom = zoom }
                        zoom = min(2.6, max(0.3, (pinchBaseZoom ?? 1.0) * mag))
                    }
                    .onEnded { _ in
                        pinchBaseZoom = nil
                    }
            )
            .contextMenu {
                if selectedNodeId != nil {
                    Button("Clear Selection (Esc)") { selectedNodeId = nil }
                    Divider()
                }
                if let sel = visibleNodes.first(where: { $0.id == selectedNodeId }) {
                    if sel.drillTarget != nil || sel.repoPath != nil {
                        Button("Inspect Internals / Logic Flow (D)") { drillIntoNode(sel, depth: depth) }
                    }
                    Button("Open in Journey Studio (J)") { openJourneyForNode(sel, depth: depth) }
                    Button("Trace From Here") {
                        selectedNodeId = sel.id
                        traceActive = true
                        traceStepIndex = 0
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
                }
                Divider()
                Button("Reset Camera & Orbit") { resetCamera() }
            }
        }
    }

    private func draw3DScene(
        ctx: inout GraphicsContext,
        map: SystemMapRenderer,
        edges: [SysEdge],
        nodeMap: [String: SysRenderNode],
        trace: SimulatedTraceResult?,
        hoverNeighbors: Set<String>,
        q: String,
        phase: Double,
        animateComets: Bool,
        depth: SystemDrillCrumb,
        theme: CosmosTheme,
        accent: String
    ) {
        let isFocused = hoveredNodeId != nil || selectedNodeId != nil || trace != nil
        let focusId = hoveredNodeId ?? selectedNodeId
        let styles = edges.map { e -> MapEdgeStyle in
            let inTrace = trace == nil || trace!.edgeIds.contains(e.id)
            let inHover = focusId == nil || e.from == focusId || e.to == focusId
            let strong = isFocused && inTrace && inHover
            let isAsync = e.kind == "async" || nodeMap[e.from]?.role == .queue || nodeMap[e.to]?.role == .queue
            return MapEdgeStyle(
                from: e.from,
                to: e.to,
                label: e.label,
                color: sysEdgeColor(kind: isAsync ? "async" : e.kind, accent: accent),
                dashed: isAsync,
                alpha: strong ? 0.95 : (isFocused ? 0.12 : 0.6),
                strong: strong
            )
        }
        map.draw(ctx: &ctx, edges: styles, phase: animateComets ? phase : nil, animateAll: !isFocused) { ctx, card in
            guard let n = nodeMap[card.id] else { return }
            let matchesFilter = q.isEmpty || n.label.lowercased().contains(q) || n.subtitle.lowercased().contains(q) || n.zone.rawValue.contains(q) || n.role.rawValue.contains(q)
            let inTrace = trace == nil || trace!.nodeSet.contains(n.id)
            let inHover = hoverNeighbors.isEmpty || hoverNeighbors.contains(n.id)
            drawSysNodeShape(
                ctx: &ctx,
                node: n,
                rect: card.rect,
                scale: card.scale,
                alpha: (matchesFilter && inTrace && inHover) ? 1.0 : 0.22,
                isSelected: n.id == selectedNodeId || sliceSeeds.contains(n.id),
                isHovered: hoveredNodeId == n.id,
                isTraceHead: isCurrentTraceHead(trace: trace, nodeId: n.id),
                theme: theme,
                accent: accent,
                isCompact: card.scale < 0.72
            )
        }
    }

    private func draw2DScene(
        ctx: inout GraphicsContext,
        size: CGSize,
        nodes: [SysRenderNode],
        edges: [SysEdge],
        outside: SysOutside?,
        nodeMap: [String: SysRenderNode],
        trace: SimulatedTraceResult?,
        hoverNeighbors: Set<String>,
        q: String,
        phase: Double,
        animateComets: Bool,
        depth: SystemDrillCrumb,
        theme: CosmosTheme,
        accent: String
    ) {
        var transform = CGAffineTransform.identity
        transform = transform.translatedBy(x: pan2D.width, y: pan2D.height)
        transform = transform.scaledBy(x: zoom, y: zoom)
        ctx.concatenate(transform)

        // Project / Subgraph / Zone container boxes at L0/L1 2D
        let isFocused = (hoveredNodeId != nil || selectedNodeId != nil || trace != nil)
        if let outside {
            let box = Path(roundedRect: outside.box, cornerRadius: 18)
            ctx.fill(box, with: .color(Color(hex: accent).opacity(0.05)))
            ctx.stroke(box, with: .color(Color(hex: accent).opacity(0.6)), lineWidth: 1.6)
            ctx.draw(
                Text(outside.frameLabel)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundColor(Color(hex: theme.textPrimaryHex)),
                in: CGRect(x: outside.box.minX + 18, y: outside.box.minY + 14, width: outside.box.width - 36, height: 20)
            )
        } else if !depth.isLogic && !nodes.isEmpty {
            let hasProjectFrames = depth.isSystem && groupBy == .projects
            let hasSubgraphs = depth.isSystem && groupBy == .zones && nodes.contains { $0.subgraphId != nil }
            if hasProjectFrames || hasSubgraphs {
                var groupOrder: [String] = []
                var grouped: [String: [SysRenderNode]] = [:]
                var groupMeta: [String: (title: String, isProject: Bool, zone: ExecutionZone)] = [:]
                for n in nodes {
                    let info: (key: String, title: String, isProject: Bool)
                    if hasProjectFrames {
                        info = projectFrameInfo(for: n)
                    } else {
                        let k = n.subgraphId ?? n.zone.rawValue
                        info = (k, n.subgraphLabel ?? n.zoneLabel, false)
                    }
                    if grouped[info.key] == nil {
                        groupOrder.append(info.key)
                        groupMeta[info.key] = (info.title, info.isProject, n.zone)
                    }
                    grouped[info.key, default: []].append(n)
                }
                for key in groupOrder {
                    guard let members = grouped[key], let meta = groupMeta[key] else { continue }
                    let minX = (members.map { $0.x }.min() ?? 40) - 24
                    let maxX = (members.map { $0.x + $0.width }.max() ?? 300) + 24
                    let minY = (members.map { $0.y }.min() ?? 40) - 46
                    let maxY = (members.map { $0.y + $0.height }.max() ?? 160) + 24
                    let box = CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
                    let frameColor = meta.isProject ? Color(hex: accent) : Color(hex: SystemTopology.zoneStyle(meta.zone).colorHex)
                    let rawTitle = meta.title.uppercased()
                    let title = meta.isProject ? rawTitle : rawTitle
                    let memberInFocus = !isFocused || members.contains { (trace == nil || trace!.nodeSet.contains($0.id)) && (hoverNeighbors.isEmpty || hoverNeighbors.contains($0.id)) }
                    let boxAlpha = memberInFocus ? 1.0 : 0.35

                    ctx.fill(Path(roundedRect: box, cornerRadius: 16), with: .color(frameColor.opacity((theme.isLight ? 0.065 : (meta.isProject ? 0.075 : 0.045)) * boxAlpha)))
                    if meta.isProject {
                        ctx.stroke(Path(roundedRect: box, cornerRadius: 16), with: .color(frameColor.opacity(0.46 * boxAlpha)), lineWidth: 1.4)
                    } else {
                        ctx.stroke(Path(roundedRect: box, cornerRadius: 16), with: .color(frameColor.opacity(0.32 * boxAlpha)), style: StrokeStyle(lineWidth: 1.15, dash: [7, 5]))
                    }
                    let pillW = max(44.0, Double(title.count) * 5.8 + 18.0)
                    drawSysPillLabel(
                        ctx: &ctx,
                        text: title,
                        center: CGPoint(x: minX + 16 + pillW * 0.5, y: minY + 20),
                        textColor: frameColor.opacity(0.96 * boxAlpha),
                        bgColor: Color(hex: theme.panelHex).opacity(0.94 * boxAlpha),
                        borderColor: frameColor.opacity(0.55 * boxAlpha),
                        fontSize: 9.0
                    )
                }
            } else {
                let laneNames: [String]
                let laneColors: [String]
                if groupBy == .roles {
                    laneNames = ["CLIENTS & ENTRY", "APIS, COMPUTE & CLI", "QUEUES, DATA & EXTERNAL"]
                    laneColors = ["#FACC15", accent, "#34D399"]
                } else {
                    laneNames = ["LOCAL / CLIENTS", "EDGE · CLOUD · CI", "EXTERNAL SAAS"]
                    laneColors = ["#34D399", "#38BDF8", "#FACC15"]
                }
                let minX = (nodes.map { $0.x }.min() ?? 40) - 34
                let maxX = (nodes.map { $0.x + $0.width }.max() ?? 900) + 34
                let spanW = max(720, maxX - minX)

                for laneIdx in 0...2 {
                    let laneNodes = nodes.filter { groupBy == .roles ? $0.layer == laneIdx : SystemTopology.zoneStyle($0.zone).plane == laneIdx }
                    guard !laneNodes.isEmpty else { continue }
                    let minY = (laneNodes.map { $0.y }.min() ?? 40) - 32
                    let maxY = (laneNodes.map { $0.y + $0.height }.max() ?? 160) + 22
                    let laneRect = CGRect(x: minX, y: minY, width: spanW, height: maxY - minY)
                    let lColor = Color(hex: laneColors[laneIdx])
                    ctx.fill(Path(roundedRect: laneRect, cornerRadius: 12), with: .color(lColor.opacity(0.055)))
                    ctx.stroke(Path(roundedRect: laneRect, cornerRadius: 12), with: .color(lColor.opacity(0.32)), style: StrokeStyle(lineWidth: 1.1, dash: [6, 4]))
                    ctx.draw(
                        Text(laneNames[laneIdx])
                            .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                            .foregroundColor(lColor.opacity(0.85)),
                        at: CGPoint(x: minX + 12, y: minY + 9),
                        anchor: .topLeading
                    )
                }
            }
        }

        // Smart edge port routing with vertical/horizontal Bezier handles, dashed async/queue edges, arrowheads & comets
        for (edgeIdx, e) in edges.enumerated() {
            if let outside, e.from == outside.frameId || e.to == outside.frameId {
                drawOutsideEdge(e, index: edgeIdx, outside: outside, nodeMap: nodeMap, isFocused: isFocused, phase: animateComets ? phase : nil, ctx: &ctx, theme: theme, accent: accent)
                continue
            }
            guard let s = nodeMap[e.from], let t = nodeMap[e.to] else { continue }
            let sMid = CGPoint(x: s.x + s.width * 0.5, y: s.y + s.height * 0.5)
            let tMid = CGPoint(x: t.x + t.width * 0.5, y: t.y + t.height * 0.5)
            let vecX = tMid.x - sMid.x
            let vecY = tMid.y - sMid.y

            let p1: CGPoint
            let p2: CGPoint
            let ctrl1: CGPoint
            let ctrl2: CGPoint
            if abs(vecY) > abs(vecX) * 0.65 {
                let goingDown = vecY >= 0
                p1 = CGPoint(x: sMid.x, y: goingDown ? s.y + s.height : s.y)
                p2 = CGPoint(x: tMid.x, y: goingDown ? t.y : t.y + t.height)
                let dy = max(40.0, abs(p2.y - p1.y) * 0.48)
                ctrl1 = CGPoint(x: p1.x, y: p1.y + (goingDown ? dy : -dy))
                ctrl2 = CGPoint(x: p2.x, y: p2.y + (goingDown ? -dy : dy))
            } else {
                let goingRight = vecX >= 0
                p1 = CGPoint(x: goingRight ? s.x + s.width : s.x, y: sMid.y)
                p2 = CGPoint(x: goingRight ? t.x : t.x + t.width, y: tMid.y)
                let dx = max(50.0, abs(p2.x - p1.x) * 0.45)
                ctrl1 = CGPoint(x: p1.x + (goingRight ? dx : -dx), y: p1.y)
                ctrl2 = CGPoint(x: p2.x + (goingRight ? -dx : dx), y: p2.y)
            }

            let inTrace = trace == nil || trace!.edgeIds.contains(e.id)
            let inHover = hoverNeighbors.isEmpty || (hoverNeighbors.contains(e.from) && hoverNeighbors.contains(e.to))
            let isEdgeHighlighted = isFocused && inTrace && inHover
            let sameFrame: Bool = {
                if depth.isSystem && groupBy == .projects {
                    return projectFrameInfo(for: s).key == projectFrameInfo(for: t).key
                }
                return s.subgraphId != nil && s.subgraphId == t.subgraphId
            }()
            let isAsync = e.kind == "async" || s.role == .queue || t.role == .queue
            let edgeColor = sysEdgeColor(kind: isAsync ? "async" : e.kind, accent: accent)
            let alpha: Double
            if isEdgeHighlighted {
                alpha = 0.94
            } else if isFocused {
                alpha = 0.075
            } else {
                alpha = sameFrame ? 0.24 : 0.52
            }

            var path = Path()
            path.move(to: p1)
            path.addCurve(to: p2, control1: ctrl1, control2: ctrl2)

            if isEdgeHighlighted {
                ctx.stroke(path, with: .color(edgeColor.opacity(0.28)), lineWidth: 5.5)
            }
            let baseLineW: Double = isEdgeHighlighted ? 2.4 : (sameFrame ? 1.15 : 1.5)
            if isAsync {
                ctx.stroke(path, with: .color(edgeColor.opacity(alpha)), style: StrokeStyle(lineWidth: baseLineW, dash: [6, 4]))
            } else {
                ctx.stroke(path, with: .color(edgeColor.opacity(alpha)), lineWidth: baseLineW)
            }

            // Port pin & arrowhead
            if !isFocused || isEdgeHighlighted {
                drawSysPortPin(ctx: &ctx, point: p1, color: edgeColor.opacity(alpha))
                let arrowAngle = atan2(p2.y - ctrl2.y, p2.x - ctrl2.x)
                drawSysArrowHead(ctx: &ctx, tip: p2, angle: arrowAngle, color: edgeColor.opacity(alpha), size: isEdgeHighlighted ? 8.0 : 6.5)
            }

            // Animated comet (only on highlighted edges, or cross-frame edges when idle)
            if animateComets && (isEdgeHighlighted || (!isFocused && !sameFrame)) {
                let u = (phase * 0.38 + Double(edgeIdx) * 0.17).truncatingRemainder(dividingBy: 1.0)
                drawSysBezierComet(ctx: &ctx, p0: p1, c1: ctrl1, c2: ctrl2, p1: p2, t: u, color: edgeColor)
            }

            // Label pill ONLY when hovered/selected/traced (prevents cluttered label pileup at rest!)
            if isEdgeHighlighted {
                let mid = bezierPoint(p0: p1, c1: ctrl1, c2: ctrl2, p1: p2, t: 0.5)
                let crossZoneLabel: String? = (s.zone != t.zone && depth.isSystem)
                    ? "\(s.zone.rawValue.uppercased()) → \(t.zone.rawValue.uppercased())"
                    : nil
                if let lbl = e.label, !lbl.isEmpty {
                    drawSysPillLabel(
                        ctx: &ctx,
                        text: lbl,
                        center: CGPoint(x: mid.x, y: mid.y - 6),
                        textColor: Color(hex: theme.textPrimaryHex),
                        bgColor: Color(hex: theme.panelHex).opacity(0.95),
                        borderColor: edgeColor.opacity(0.65)
                    )
                } else if let cz = crossZoneLabel {
                    drawSysPillLabel(
                        ctx: &ctx,
                        text: cz,
                        center: CGPoint(x: mid.x, y: mid.y - 6),
                        textColor: Color(hex: theme.goldHex),
                        bgColor: Color(hex: theme.panelHex).opacity(0.94),
                        borderColor: Color(hex: theme.goldHex).opacity(0.55)
                    )
                }
            }
        }

        // Nodes (all 7 silhouettes)
        for n in nodes {
            let rect = CGRect(x: n.x, y: n.y, width: n.width, height: n.height)
            let matchesFilter = q.isEmpty || n.label.lowercased().contains(q) || n.subtitle.lowercased().contains(q) || n.zone.rawValue.contains(q) || n.role.rawValue.contains(q)
            let inTrace = trace == nil || trace!.nodeSet.contains(n.id)
            let inHover = hoverNeighbors.isEmpty || hoverNeighbors.contains(n.id)
            let alpha = (matchesFilter && inTrace && inHover) ? 1.0 : 0.22
            let isSel = (n.id == selectedNodeId) || sliceSeeds.contains(n.id)
            let isTraceHead = isCurrentTraceHead(trace: trace, nodeId: n.id)

            drawSysNodeShape(
                ctx: &ctx,
                node: n,
                rect: rect,
                scale: 1.0,
                alpha: alpha,
                isSelected: isSel,
                isHovered: hoveredNodeId == n.id,
                isTraceHead: isTraceHead,
                theme: theme,
                accent: accent
            )
        }
    }

    /// Connects the frame of the opened project with a card beside it.
    private func drawOutsideEdge(
        _ e: SysEdge,
        index: Int,
        outside: SysOutside,
        nodeMap: [String: SysRenderNode],
        isFocused: Bool,
        phase: Double?,
        ctx: inout GraphicsContext,
        theme: CosmosTheme,
        accent: String
    ) {
        let leavesFrame = e.from == outside.frameId
        guard let card = nodeMap[leavesFrame ? e.to : e.from] else { return }
        let isLeft = card.x < outside.box.minX
        let atCard = CGPoint(x: isLeft ? card.x + card.width : card.x, y: card.y + card.height / 2)
        let atFrame = CGPoint(
            x: isLeft ? outside.box.minX : outside.box.maxX,
            y: min(max(atCard.y, outside.box.minY + 16), outside.box.maxY - 16)
        )
        let start = leavesFrame ? atFrame : atCard
        let end = leavesFrame ? atCard : atFrame
        let reach = (end.x - start.x) * 0.45
        let c1 = CGPoint(x: start.x + reach, y: start.y)
        let c2 = CGPoint(x: end.x - reach, y: end.y)
        let isStrong = card.id == hoveredNodeId || card.id == selectedNodeId
        let isAsync = e.kind == "async" || card.role == .queue
        let color = sysEdgeColor(kind: isAsync ? "async" : e.kind, accent: accent)
        let alpha = isStrong ? 0.95 : (isFocused ? 0.2 : 0.6)
        var path = Path()
        path.move(to: start)
        path.addCurve(to: end, control1: c1, control2: c2)
        ctx.stroke(path, with: .color(color.opacity(alpha)), style: StrokeStyle(lineWidth: isStrong ? 2.4 : 1.5, dash: isAsync ? [6, 4] : []))
        drawSysArrowHead(ctx: &ctx, tip: end, angle: end.x > start.x ? 0 : Double.pi, color: color.opacity(alpha), size: isStrong ? 8.0 : 6.5)
        if let phase, isStrong || !isFocused {
            let u = (phase * 0.38 + Double(index) * 0.17).truncatingRemainder(dividingBy: 1.0)
            drawSysBezierComet(ctx: &ctx, p0: start, c1: c1, c2: c2, p1: end, t: u, color: color)
        }
        if let label = e.label, !label.isEmpty, isStrong || !isFocused {
            drawSysPillLabel(
                ctx: &ctx,
                text: truncate(label, max: 24),
                center: CGPoint(x: (start.x + end.x) / 2, y: (start.y + end.y) / 2),
                textColor: Color(hex: theme.textPrimaryHex),
                bgColor: Color(hex: theme.panelHex).opacity(0.95),
                borderColor: color.opacity(0.65)
            )
        }
    }

    // MARK: - Local Unreal Canvas Drawing Helpers

    private func drawSysBlueprintGrid(ctx: inout GraphicsContext, size: CGSize, zoom: Double, pan: CGSize, theme: CosmosTheme, accent: String) {
        // Radial spotlight behind workspace
        let center = CGPoint(x: size.width * 0.5, y: size.height * 0.45)
        let spotRadius = max(size.width, size.height) * 0.65
        ctx.fill(
            Path(CGRect(origin: .zero, size: size)),
            with: .radialGradient(
                Gradient(colors: [
                    Color(hex: accent).opacity(theme.isLight ? 0.06 : 0.075),
                    Color.clear
                ]),
                center: center,
                startRadius: 20,
                endRadius: spotRadius
            )
        )

        let minorStep = max(16.0, 28.0 * zoom)
        let majorStep = minorStep * 5.0
        let ox = pan.width.truncatingRemainder(dividingBy: minorStep)
        let oy = pan.height.truncatingRemainder(dividingBy: minorStep)
        let majOx = pan.width.truncatingRemainder(dividingBy: majorStep)
        let majOy = pan.height.truncatingRemainder(dividingBy: majorStep)

        if zoom >= 0.42 {
            var minor = Path()
            var x = ox
            while x < size.width {
                minor.move(to: CGPoint(x: x, y: 0))
                minor.addLine(to: CGPoint(x: x, y: size.height))
                x += minorStep
            }
            var y = oy
            while y < size.height {
                minor.move(to: CGPoint(x: 0, y: y))
                minor.addLine(to: CGPoint(x: size.width, y: y))
                y += minorStep
            }
            ctx.stroke(minor, with: .color(Color(hex: theme.isLight ? "#64748B" : "#94A3B8").opacity(theme.isLight ? 0.08 : 0.05)), lineWidth: 0.6)
        }

        var major = Path()
        var crosses = Path()
        var mx = majOx
        while mx < size.width {
            major.move(to: CGPoint(x: mx, y: 0))
            major.addLine(to: CGPoint(x: mx, y: size.height))
            var my = majOy
            while my < size.height {
                crosses.move(to: CGPoint(x: mx - 3.5, y: my))
                crosses.addLine(to: CGPoint(x: mx + 3.5, y: my))
                crosses.move(to: CGPoint(x: mx, y: my - 3.5))
                crosses.addLine(to: CGPoint(x: mx, y: my + 3.5))
                my += majorStep
            }
            mx += majorStep
        }
        var my = majOy
        while my < size.height {
            major.move(to: CGPoint(x: 0, y: my))
            major.addLine(to: CGPoint(x: size.width, y: my))
            my += majorStep
        }
        ctx.stroke(major, with: .color(Color(hex: accent).opacity(theme.isLight ? 0.11 : 0.08)), lineWidth: 0.8)
        ctx.stroke(crosses, with: .color(Color(hex: accent).opacity(0.22)), lineWidth: 1.0)
    }

    private func shapePath(for role: SysRole, rect: CGRect, scale: Double) -> (path: Path, isDashed: Bool) {
        switch role {
        case .client, .trigger:
            // Pill / stadium silhouette
            return (Path(roundedRect: rect, cornerRadius: rect.height * 0.5), false)
        case .decision:
            // Diamond silhouette
            var p = Path()
            p.move(to: CGPoint(x: rect.midX, y: rect.minY - 5 * scale))
            p.addLine(to: CGPoint(x: rect.maxX + 8 * scale, y: rect.midY))
            p.addLine(to: CGPoint(x: rect.midX, y: rect.maxY + 5 * scale))
            p.addLine(to: CGPoint(x: rect.minX - 8 * scale, y: rect.midY))
            p.closeSubpath()
            return (p, false)
        case .queue:
            // Hexagon silhouette
            let cut = min(18 * scale, rect.width * 0.14)
            var p = Path()
            p.move(to: CGPoint(x: rect.minX + cut, y: rect.minY))
            p.addLine(to: CGPoint(x: rect.maxX - cut, y: rect.minY))
            p.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
            p.addLine(to: CGPoint(x: rect.maxX - cut, y: rect.maxY))
            p.addLine(to: CGPoint(x: rect.minX + cut, y: rect.maxY))
            p.addLine(to: CGPoint(x: rect.minX, y: rect.midY))
            p.closeSubpath()
            return (p, false)
        case .docs:
            // Folded document silhouette
            let fold = min(14 * scale, rect.height * 0.25)
            var p = Path()
            p.move(to: CGPoint(x: rect.minX + 6 * scale, y: rect.minY))
            p.addLine(to: CGPoint(x: rect.maxX - fold, y: rect.minY))
            p.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + fold))
            p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - 6 * scale))
            p.addQuadCurve(to: CGPoint(x: rect.maxX - 6 * scale, y: rect.maxY), control: CGPoint(x: rect.maxX, y: rect.maxY))
            p.addLine(to: CGPoint(x: rect.minX + 6 * scale, y: rect.maxY))
            p.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - 6 * scale), control: CGPoint(x: rect.minX, y: rect.maxY))
            p.addLine(to: CGPoint(x: rect.minX, y: rect.minY + 6 * scale))
            p.addQuadCurve(to: CGPoint(x: rect.minX + 6 * scale, y: rect.minY), control: CGPoint(x: rect.minX, y: rect.minY))
            p.closeSubpath()
            return (p, false)
        case .database:
            // 3D cylinder silhouette
            let capH = min(11 * scale, rect.height * 0.22)
            var p = Path()
            p.move(to: CGPoint(x: rect.minX, y: rect.minY + capH))
            p.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + capH), control: CGPoint(x: rect.midX, y: rect.minY - capH * 0.5))
            p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - capH))
            p.addQuadCurve(to: CGPoint(x: rect.minX, y: rect.maxY - capH), control: CGPoint(x: rect.midX, y: rect.maxY + capH * 0.5))
            p.closeSubpath()
            return (p, false)
        case .cloud:
            // Dashed cloud pill
            return (Path(roundedRect: rect, cornerRadius: min(18 * scale, rect.height * 0.35)), true)
        default:
            // Smoked-glass rounded card
            return (Path(roundedRect: rect, cornerRadius: max(4, 10 * scale)), false)
        }
    }

    private func drawSysNodeShape(
        ctx: inout GraphicsContext,
        node n: SysRenderNode,
        rect: CGRect,
        scale: Double,
        alpha: Double,
        isSelected: Bool,
        isHovered: Bool,
        isTraceHead: Bool,
        theme: CosmosTheme,
        accent: String,
        isCompact: Bool = false
    ) {
        let nColor = Color(hex: n.colorHex)
        let borderColor = isTraceHead ? Color(hex: theme.goldHex) : (isSelected ? Color(hex: accent) : (isHovered ? Color.white.opacity(0.8) : nColor))
        let (shape, isCloudDashed) = shapePath(for: n.role, rect: rect, scale: scale)

        // Contact drop shadow
        ctx.drawLayer { layer in
            layer.addFilter(.shadow(color: .black.opacity(0.32 * alpha), radius: isSelected ? 10 : 5, x: 0, y: 3))
            layer.fill(
                shape,
                with: .linearGradient(
                    Gradient(colors: [
                        Color(hex: theme.panelHex).opacity(0.95 * alpha),
                        Color(hex: theme.bgHex).opacity(0.97 * alpha)
                    ]),
                    startPoint: CGPoint(x: rect.midX, y: rect.minY),
                    endPoint: CGPoint(x: rect.midX, y: rect.maxY)
                )
            )
        }

        // Clipped header wash for smoked-glass card silhouettes
        if n.role != .decision && n.role != .database {
            ctx.drawLayer { layer in
                layer.clip(to: shape)
                let hdrRect = CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: min(19 * scale, rect.height * 0.34))
                layer.fill(Path(hdrRect), with: .color(nColor.opacity(0.14 * alpha)))
                let topFilament = CGRect(x: rect.minX, y: rect.minY, width: rect.width, height: max(1.5, 2.2 * scale))
                layer.fill(Path(topFilament), with: .color(borderColor.opacity(0.85 * alpha)))
            }
        }

        // Outer stroke (dashed for cloud)
        if isCloudDashed {
            ctx.stroke(shape, with: .color(borderColor.opacity(alpha)), style: StrokeStyle(lineWidth: (isSelected || isTraceHead) ? 2.4 : 1.4, dash: [6, 4]))
        } else {
            ctx.stroke(shape, with: .color(borderColor.opacity(alpha)), lineWidth: (isSelected || isTraceHead) ? 2.4 : 1.4)
        }

        // Database top cap rim ellipse
        if n.role == .database {
            let capH = min(11 * scale, rect.height * 0.22)
            var rim = Path()
            rim.move(to: CGPoint(x: rect.minX, y: rect.minY + capH))
            rim.addQuadCurve(to: CGPoint(x: rect.maxX, y: rect.minY + capH), control: CGPoint(x: rect.midX, y: rect.minY + capH * 2.1))
            ctx.stroke(rim, with: .color(borderColor.opacity(0.6 * alpha)), lineWidth: 1.0)
        }

        // Folded doc corner flap
        if n.role == .docs {
            let fold = min(14 * scale, rect.height * 0.25)
            var flap = Path()
            flap.move(to: CGPoint(x: rect.maxX - fold, y: rect.minY))
            flap.addLine(to: CGPoint(x: rect.maxX - fold, y: rect.minY + fold))
            flap.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + fold))
            ctx.stroke(flap, with: .color(borderColor.opacity(0.55 * alpha)), lineWidth: 1.0)
        }

        // Queue slot ticks inside hexagon edges for unmistakable message-queue silhouette
        if n.role == .queue {
            let cut = min(18 * scale, rect.width * 0.14)
            var ticks = Path()
            for offset in [0.0, 4.5] {
                let lx = rect.minX + cut + offset * scale
                let rx = rect.maxX - cut - offset * scale
                ticks.move(to: CGPoint(x: lx, y: rect.minY + 10 * scale))
                ticks.addLine(to: CGPoint(x: lx, y: rect.maxY - 10 * scale))
                ticks.move(to: CGPoint(x: rx, y: rect.minY + 10 * scale))
                ticks.addLine(to: CGPoint(x: rx, y: rect.maxY - 10 * scale))
            }
            ctx.stroke(ticks, with: .color(borderColor.opacity(0.28 * alpha)), lineWidth: 1.0)
        }

        // Dashed diff ring for modified/added/removed nodes
        if let ds = n.diffState {
            let diffColor: Color = ds == "added" ? Color(hex: "#34D399") : (ds == "removed" ? Color(hex: "#FB7185") : Color(hex: "#FBBF24"))
            let outer = rect.insetBy(dx: -4 * scale, dy: -4 * scale)
            ctx.stroke(Path(roundedRect: outer, cornerRadius: 12 * scale), with: .color(diffColor.opacity(0.75 * alpha)), style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
        }

        // Selection / trace head outer aura
        if isSelected || isTraceHead {
            let glow = rect.insetBy(dx: -3 * scale, dy: -3 * scale)
            ctx.stroke(Path(roundedRect: glow, cornerRadius: 12 * scale), with: .color(borderColor.opacity(0.35)), lineWidth: 4 * scale)
        }

        // Small cards show only the icon and the name, in larger text.
        if isCompact {
            let inset = (n.role == .queue || n.role == .client ? 18.0 : 10.0) * scale
            let middle = rect.midY + (n.role == .database ? 5 * scale : 0)
            let icon = 24 * scale
            var symbol = ctx.resolve(Image(systemName: SystemTopology.systemSymbolName(for: n.icon)))
            symbol.shading = .color(nColor.opacity(0.95 * alpha))
            ctx.draw(symbol, in: CGRect(x: rect.minX + inset, y: middle - icon / 2, width: icon, height: icon))
            // "Caddy · reverse proxy": the first part is the name.
            let name = n.label.components(separatedBy: " · ").first ?? n.label
            let fontSize = max(14, min(21, 10.5 / max(0.01, scale))) * scale
            let text = ctx.resolve(
                Text(name)
                    .font(.system(size: fontSize, weight: .semibold))
                    .foregroundColor(Color(hex: theme.textPrimaryHex).opacity(alpha))
            )
            let left = rect.minX + inset + icon + 7 * scale
            let space = CGSize(width: max(10, rect.maxX - inset - left), height: rect.height - 8 * scale)
            let size = text.measure(in: space)
            ctx.draw(text, in: CGRect(x: left, y: middle - size.height / 2, width: space.width, height: size.height))
            return
        }

        guard scale > 0.42 else { return }

        // Role/tech header micro-tag
        let microTag = n.tag ?? SystemTopology.displayTag(role: n.role, icon: n.icon, zone: n.zone)
        ctx.draw(
            Text(microTag)
                .font(.system(size: max(6.5, 7.8 * scale), weight: .bold, design: .monospaced))
                .foregroundColor(nColor.opacity(0.95 * alpha)),
            at: CGPoint(x: rect.minX + (n.role == .queue ? 22 * scale : 12 * scale), y: rect.minY + 4 * scale),
            anchor: .topLeading
        )

        // Yellow ↳ DRILL badge when drillable
        if n.drillTarget != nil || n.repoPath != nil {
            drawSysPillLabel(
                ctx: &ctx,
                text: "↳ DRILL",
                center: CGPoint(x: rect.maxX - 28 * scale, y: rect.minY - 6 * scale),
                textColor: Color(hex: "#141A29"),
                bgColor: Color(hex: "#FACC15").opacity(0.92 * alpha),
                borderColor: Color(hex: "#FACC15").opacity(alpha),
                fontSize: max(6.5, 7.5 * scale)
            )
        }

        // Tinted aspect-preserved SF Symbol icon
        let symName = SystemTopology.systemSymbolName(for: n.icon)
        let iconSize = max(9, 13 * scale)
        var resolvedIcon = ctx.resolve(Image(systemName: symName))
        resolvedIcon.shading = .color(nColor.opacity(0.95 * alpha))
        let contentX = n.role == .queue ? 24 * scale : 16 * scale
        let iconRect = CGRect(
            x: rect.minX + contentX - iconSize * 0.5,
            y: rect.minY + (n.role == .decision ? rect.height * 0.48 : 33 * scale) - iconSize * 0.5,
            width: iconSize,
            height: iconSize
        )
        ctx.draw(resolvedIcon, in: iconRect)

        // Label & tech-stack subtitle
        ctx.draw(
            Text(truncate(n.label, max: 28))
                .font(.system(size: max(8, 11.2 * scale), weight: .semibold))
                .foregroundColor(Color(hex: theme.textPrimaryHex).opacity(alpha)),
            at: CGPoint(x: rect.minX + (contentX + 13 * scale), y: rect.minY + 21 * scale),
            anchor: .topLeading
        )
        ctx.draw(
            Text(truncate(n.subtitle, max: 34))
                .font(.system(size: max(6.5, 8.8 * scale), design: .monospaced))
                .foregroundColor(Color(hex: theme.textMutedHex).opacity(alpha)),
            at: CGPoint(x: rect.minX + (contentX + 13 * scale), y: rect.minY + 38 * scale),
            anchor: .topLeading
        )
    }

    private func drawSysArrowHead(ctx: inout GraphicsContext, tip: CGPoint, angle: Double, color: Color, size: Double = 7.5) {
        let left = CGPoint(x: tip.x - size * cos(angle - 0.48), y: tip.y - size * sin(angle - 0.48))
        let right = CGPoint(x: tip.x - size * cos(angle + 0.48), y: tip.y - size * sin(angle + 0.48))
        var p = Path()
        p.move(to: tip)
        p.addLine(to: left)
        p.addLine(to: right)
        p.closeSubpath()
        ctx.fill(p, with: .color(color))
    }

    private func drawSysPortPin(ctx: inout GraphicsContext, point: CGPoint, color: Color) {
        let r = 3.2
        ctx.fill(Path(ellipseIn: CGRect(x: point.x - r, y: point.y - r, width: r * 2, height: r * 2)), with: .color(color))
    }

    private func drawSysPillLabel(
        ctx: inout GraphicsContext,
        text: String,
        center: CGPoint,
        textColor: Color,
        bgColor: Color,
        borderColor: Color,
        fontSize: Double = 8.5
    ) {
        let approxW = max(28.0, Double(text.count) * fontSize * 0.62 + 12.0)
        let h = fontSize + 7.0
        let rect = CGRect(x: center.x - approxW * 0.5, y: center.y - h * 0.5, width: approxW, height: h)
        let pill = Path(roundedRect: rect, cornerRadius: h * 0.5)
        ctx.fill(pill, with: .color(bgColor))
        ctx.stroke(pill, with: .color(borderColor), lineWidth: 0.9)
        ctx.draw(
            Text(text)
                .font(.system(size: fontSize, weight: .semibold, design: .monospaced))
                .foregroundColor(textColor),
            at: center,
            anchor: .center
        )
    }

    private func bezierPoint(p0: CGPoint, c1: CGPoint, c2: CGPoint, p1: CGPoint, t: Double) -> CGPoint {
        let inv = 1.0 - t
        let x = inv * inv * inv * p0.x + 3 * inv * inv * t * c1.x + 3 * inv * t * t * c2.x + t * t * t * p1.x
        let y = inv * inv * inv * p0.y + 3 * inv * inv * t * c1.y + 3 * inv * t * t * c2.y + t * t * t * p1.y
        return CGPoint(x: x, y: y)
    }

    private func drawSysBezierComet(ctx: inout GraphicsContext, p0: CGPoint, c1: CGPoint, c2: CGPoint, p1: CGPoint, t: Double, color: Color) {
        for seg in 0..<5 {
            let u = max(0, t - Double(seg) * 0.025)
            let pt = bezierPoint(p0: p0, c1: c1, c2: c2, p1: p1, t: u)
            let r = max(1.4, 3.8 - Double(seg) * 0.55)
            let a = max(0.15, 0.95 - Double(seg) * 0.18)
            ctx.fill(Path(ellipseIn: CGRect(x: pt.x - r, y: pt.y - r, width: r * 2, height: r * 2)), with: .color(seg == 0 ? Color.white.opacity(0.95) : color.opacity(a)))
        }
    }

    private func drawSysQuadComet(ctx: inout GraphicsContext, p0: CGPoint, c: CGPoint, p1: CGPoint, t: Double, color: Color) {
        for seg in 0..<5 {
            let u = max(0, t - Double(seg) * 0.028)
            let inv = 1.0 - u
            let x = inv * inv * p0.x + 2 * inv * u * c.x + u * u * p1.x
            let y = inv * inv * p0.y + 2 * inv * u * c.y + u * u * p1.y
            let r = max(1.3, 3.4 - Double(seg) * 0.5)
            let a = max(0.14, 0.9 - Double(seg) * 0.18)
            ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .color(seg == 0 ? Color.white.opacity(0.95) : color.opacity(a)))
        }
    }

    private func sysEdgeColor(kind: String, accent: String) -> Color {
        switch kind {
        case "branch_true": return Color(hex: "#34D399")
        case "branch_false": return Color(hex: "#FBBF24")
        case "error": return Color(hex: "#FB7185")
        case "io": return Color(hex: "#34D399")
        case "async": return Color(hex: "#FB923C")
        default: return Color(hex: accent)
        }
    }

    private func truncate(_ s: String, max: Int) -> String {
        if s.count <= max { return s }
        return String(s.prefix(max - 1)) + "…"
    }

    private func isCurrentTraceHead(trace: SimulatedTraceResult?, nodeId: String) -> Bool {
        guard let trace, !trace.order.isEmpty else { return false }
        let idx = min(traceStepIndex, max(0, trace.order.count - 1))
        return trace.order[idx] == nodeId
    }

    // MARK: - HUD, Legend & Floating Selection Card

    private func roleLegendBar(depth: SystemDrillCrumb, theme: CosmosTheme) -> some View {
        let items: [(String, String)] = depth.isLogic
            ? [("Trigger", "#FACC15"), ("Decision", "#C084FC"), ("Step", "#818CF8"), ("I/O", "#34D399"), ("Error", "#FB7185"), ("Output", "#38BDF8")]
            : [("Client", "#FACC15"), ("Service", "#818CF8"), ("Database", "#34D399"), ("Queue", "#C084FC"), ("Docs", "#38BDF8"), ("Cloud", "#F59E0B")]
        return HStack(spacing: 10) {
            ForEach(items, id: \.0) { label, hex in
                HStack(spacing: 4) {
                    Circle().fill(Color(hex: hex)).frame(width: 6, height: 6)
                    Text(label)
                        .font(.system(size: 9.5, weight: .medium))
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                }
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Color(hex: theme.panelHex).opacity(0.88))
        .cornerRadius(8)
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.white.opacity(0.08), lineWidth: 1))
    }

    private func canvasHudBar(depth: SystemDrillCrumb, theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 6) {
            Text("\(Int((zoom * 100).rounded()))%")
                .font(.system(size: 10, weight: .semibold, design: .monospaced))
                .foregroundColor(Color(hex: theme.textSecondaryHex))
                .frame(minWidth: 38)

            if store.systemDrillStack.count > 1 {
                Button("Up") {
                    store.systemDrillStack.removeLast()
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
            }

            Button("Reset") { resetCamera() }
                .buttonStyle(.bordered)
                .controlSize(.mini)

            Button(action: { flowCometsEnabled.toggle() }) {
                Label("Flow", systemImage: flowCometsEnabled ? "sparkle" : "circle.dashed")
                    .font(.system(size: 10))
            }
            .buttonStyle(.bordered)
            .controlSize(.mini)
            .tint(flowCometsEnabled ? Color(hex: accent) : .secondary)

            Button(action: { isFullscreen.toggle() }) {
                Image(systemName: isFullscreen ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                    .font(.system(size: 10))
            }
            .buttonStyle(.bordered)
            .controlSize(.mini)
            .help(isFullscreen ? "Exit Full Screen (Esc)" : "Full Screen")
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 5)
        .background(Color(hex: theme.panelHex).opacity(0.92))
        .cornerRadius(8)
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.white.opacity(0.09), lineWidth: 1))
    }

    private func connections(of node: SysRenderNode, nodes: [SysRenderNode], edges: [SysEdge]) -> [InfraConnection] {
        let labels = Dictionary(nodes.map { ($0.id, $0.label) }, uniquingKeysWith: { first, _ in first })
        return edges.compactMap { e -> InfraConnection? in
            guard e.from == node.id || e.to == node.id else { return nil }
            let isOutgoing = e.from == node.id
            let otherId = isOutgoing ? e.to : e.from
            guard let otherLabel = labels[otherId] else { return nil }
            return InfraConnection(id: e.id, otherId: otherId, otherLabel: otherLabel, label: e.label ?? "", isOutgoing: isOutgoing)
        }
    }

    private func floatingSelectionCard(
        node: SysRenderNode,
        nodes: [SysRenderNode],
        edges: [SysEdge],
        depth: SystemDrillCrumb,
        trace: SimulatedTraceResult?,
        theme: CosmosTheme,
        accent: String
    ) -> some View {
        let badges = TechGlossary.detectTechnologies(
            label: node.label,
            subtitle: node.subtitle,
            paths: [node.filePath, node.repoPath].compactMap { $0 },
            bindings: node.bindings,
            zone: node.zone,
            kind: node.role.rawValue,
            limit: 6
        )
        let traceState = trace?.stepStates[node.id]

        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(node.label)
                        .font(.system(size: 12.5, weight: .bold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                    Text("\(node.tag ?? node.role.rawValue.uppercased()) · \(node.zoneLabel)")
                        .font(.system(size: 9.5, design: .monospaced))
                        .foregroundColor(Color(hex: node.colorHex))
                }
                Spacer()
                Button(action: { selectedNodeId = nil }) {
                    Image(systemName: "xmark").font(.caption2)
                }
                .buttonStyle(.plain)
            }

            if !node.subtitle.isEmpty {
                Text(node.subtitle)
                    .font(.caption2)
                    .foregroundColor(Color(hex: theme.textSecondaryHex))
            }

            if !badges.isEmpty && store.settings.showTechBadges {
                TechBadgeRow(entries: badges, compact: true)
            }

            if !node.bindings.isEmpty {
                Text("Bindings: \(node.bindings.joined(separator: ", "))")
                    .font(.system(size: 9.5, design: .monospaced))
                    .foregroundColor(Color(hex: theme.textMutedHex))
                    .lineLimit(2)
            }

            if !depth.isLogic {
                InfraDetailsView(
                    component: node.infra,
                    connections: connections(of: node, nodes: nodes, edges: edges),
                    theme: theme,
                    accent: accent,
                    onSelect: { selectedNodeId = $0 },
                    onCopy: { place in
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(place, forType: .string)
                        store.showToast("Copied \(place)")
                    }
                )
            }

            if let snippet = node.codeSnippet, !snippet.isEmpty {
                ScrollView {
                    Text(snippet)
                        .font(.system(size: 9.5, design: .monospaced))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: 82)
                .padding(6)
                .background(Color(hex: theme.bgHex).opacity(0.85))
                .cornerRadius(6)
            }

            if let st = traceState {
                VStack(alignment: .leading, spacing: 3) {
                    Text("TRACE SNAPSHOT")
                        .font(.system(size: 8.5, weight: .bold, design: .monospaced))
                        .foregroundColor(Color(hex: theme.goldHex))
                    Text(st.deltaSummary)
                        .font(.caption2)
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                    if !st.outputSnapshot.isEmpty {
                        Text(snapshotJsonString(st.outputSnapshot))
                            .font(.system(size: 9, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textSecondaryHex))
                            .lineLimit(5)
                    }
                }
                .padding(6)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(hex: theme.goldHex).opacity(0.1))
                .cornerRadius(6)
            }

            HStack(spacing: 6) {
                if node.drillTarget != nil || node.repoPath != nil {
                    Button("Drill") { drillIntoNode(node, depth: depth) }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.mini)
                }
                if node.infra == nil {
                    Button("Journey") { openJourneyForNode(node, depth: depth) }
                        .buttonStyle(.bordered)
                        .controlSize(.mini)
                }
                Button("Trace") {
                    selectedNodeId = node.id
                    traceActive = true
                    traceStepIndex = 0
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
            }
        }
        .padding(10)
        .frame(width: 300)
        .background(Color(hex: theme.panelHex).opacity(0.96))
        .cornerRadius(10)
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color(hex: accent).opacity(0.42), lineWidth: 1))
        .shadow(color: .black.opacity(0.35), radius: 10, x: 0, y: 4)
    }

    // MARK: - Slice Brief & Trace Simulator Bars

    private func sliceBriefCard(nodes: [SysRenderNode], edges: [SysEdge], slice: SystemSliceResult, theme: CosmosTheme, accent: String) -> some View {
        let sliceNodes = nodes.filter { slice.nodeIds.contains($0.id) }
        let sliceEdges = edges.filter { slice.edgeIds.contains($0.id) }
        let nodeMap = Dictionary(sliceNodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let crossZoneCount = sliceEdges.filter { e in
            guard let a = nodeMap[e.from], let b = nodeMap[e.to] else { return false }
            return a.zone != b.zone
        }.count
        let zones = Array(Set(sliceNodes.map { $0.zone.rawValue.uppercased() })).sorted()

        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("SLICE · \(sliceNodes.count) nodes · \(sliceEdges.count) edges · \(crossZoneCount) cross-zone")
                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                    .foregroundColor(Color(hex: accent))
                Spacer()
                Picker("", selection: $sliceHops) {
                    Text("1 hop").tag(1)
                    Text("2 hops").tag(2)
                    Text("Full").tag(64)
                }
                .pickerStyle(.segmented)
                .frame(width: 145)
                Button("Clear") { sliceSeeds.removeAll() }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
            }
            Text("Zones crossed: \(zones.joined(separator: " → "))")
                .font(.caption2)
                .foregroundColor(Color(hex: theme.textSecondaryHex))
        }
        .padding(10)
        .frame(width: 400)
        .background(Color(hex: theme.panelHex).opacity(0.95))
        .cornerRadius(9)
        .overlay(RoundedRectangle(cornerRadius: 9).stroke(Color(hex: accent).opacity(0.45), lineWidth: 1))
    }

    private func traceSimulatorBar(depth: SystemDrillCrumb, nodes: [SysRenderNode], trace: SimulatedTraceResult?, theme: CosmosTheme, accent: String) -> some View {
        let baseParams = logicFlow?.params ?? []
        return VStack(alignment: .leading, spacing: 8) {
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

                Spacer()

                Button("+ Param") { showAddParam.toggle() }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
            }

            if showAddParam {
                HStack(spacing: 6) {
                    TextField("param key (e.g. req.body.email)", text: $newParamKey)
                        .textFieldStyle(.roundedBorder)
                        .font(.caption2.monospaced())
                        .frame(width: 210)
                    Button("Add") {
                        let k = newParamKey.trimmingCharacters(in: .whitespacesAndNewlines)
                        if !k.isEmpty && !customParamKeys.contains(k) {
                            customParamKeys.append(k)
                            paramInputs[k] = ""
                        }
                        newParamKey = ""
                        showAddParam = false
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.mini)
                }
            }

            if !baseParams.isEmpty || !customParamKeys.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(baseParams) { p in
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
                                .frame(width: 130)
                            }
                        }
                        ForEach(customParamKeys, id: \.self) { k in
                            HStack(spacing: 4) {
                                Text("\(k):")
                                    .font(.caption2.monospaced())
                                    .foregroundColor(Color(hex: accent))
                                TextField("value", text: Binding(
                                    get: { paramInputs[k] ?? "" },
                                    set: { paramInputs[k] = $0 }
                                ))
                                .textFieldStyle(.roundedBorder)
                                .font(.caption2.monospaced())
                                .frame(width: 120)
                                Button(action: {
                                    customParamKeys.removeAll { $0 == k }
                                    paramInputs.removeValue(forKey: k)
                                }) {
                                    Image(systemName: "xmark.circle.fill").font(.caption2)
                                }
                                .buttonStyle(.plain)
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

    // MARK: - Side Drawers (Code Peek, WIP Impact, Screen Memory)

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

    private func openWipDrawer() {
        memoryOpen = false
        wipDrawerOpen.toggle()
        if wipDrawerOpen {
            wipLoading = (store.wipReport == nil)
            store.loadWipReportLazy()
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 900_000_000)
                wipLoading = false
            }
        }
    }

    private func wipImpactDrawer(theme: CosmosTheme, accent: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("WIP IMPACT PREVIEW")
                    .font(.caption2.bold())
                    .foregroundColor(Color(hex: theme.goldHex))
                Spacer()
                Button(action: { wipDrawerOpen = false }) { Image(systemName: "xmark") }.buttonStyle(.plain)
            }

            Button("Explain WIP Changes (\(selectedCliId))") {
                explainWipWithAi(cliId: selectedCliId)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)
            .disabled(aiBusy)

            if let wip = store.wipReport {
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
                                Button(action: {
                                    if let hid = d.handlerId, !hid.isEmpty {
                                        store.systemDrillStack = [
                                            .system(label: rootCrumbLabel),
                                            .internals(label: d.elementName, repoPath: d.repoPath, elementName: d.elementName, scopePath: nil),
                                            .logic(label: d.label, repoPath: d.repoPath, elementName: d.elementName, handlerId: hid)
                                        ]
                                    } else if !d.repoPath.isEmpty {
                                        store.systemDrillStack = [
                                            .system(label: rootCrumbLabel),
                                            .internals(label: d.elementName, repoPath: d.repoPath, elementName: d.elementName, scopePath: nil)
                                        ]
                                    }
                                }) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        HStack {
                                            Text(d.label).font(.caption.bold())
                                            Spacer()
                                            Image(systemName: "arrow.turn.down.right")
                                                .font(.caption2)
                                                .foregroundColor(Color(hex: theme.goldHex))
                                        }
                                        Text(d.detail).font(.caption2).foregroundColor(.secondary)
                                    }
                                    .padding(6)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(Color(hex: theme.elevatedHex))
                                    .cornerRadius(6)
                                }
                                .buttonStyle(.plain)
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
            } else {
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text(wipLoading ? "Analyzing uncommitted changes…" : "Loading WIP report…")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.top, 12)
                Spacer()
            }
        }
        .padding(10)
        .frame(width: 310)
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
                        Button(cli.label) {
                            selectedCliId = cli.id
                            store.updateSettings { $0.aiProvider = cli.id }
                            explainWithAi(depth: depth, cliId: cli.id)
                        }
                        .disabled(!cli.available || aiBusy)
                    }
                    Divider()
                    Button("AI Provider & Model Settings…") {
                        store.settingsInitialTab = .docs
                        store.settingsOpen = true
                    }
                }
                .controlSize(.small)

                if let model = store.settings.aiModel, !model.trimmingCharacters(in: .whitespaces).isEmpty {
                    Text(model)
                        .font(.system(size: 9.5, design: .monospaced))
                        .foregroundColor(.secondary)
                        .lineLimit(1)
                }

                Button(memoryEditing ? "Preview" : "Edit Note") {
                    memoryEditing.toggle()
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                Spacer()

                if memoryEditing {
                    Button("Save") {
                        saveScreenMemory(for: depth)
                        memoryEditing = false
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }
            }

            if memoryEditing {
                TextEditor(text: $memoryDraft)
                    .font(.system(size: 11.5, design: .monospaced))
                    .frame(maxHeight: .infinity)
            } else {
                ScrollView {
                    if memoryDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text("No explanation saved for this screen yet. Click **Explain with AI** or **Edit Note** to author one.")
                            .font(.caption)
                            .foregroundColor(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.top, 8)
                    } else {
                        SimpleMarkdownPreview(markdown: memoryDraft, theme: theme, accent: accent)
                    }
                }
                .frame(maxHeight: .infinity)
            }
        }
        .padding(10)
        .frame(width: 320)
        .background(Color(hex: theme.panelHex))
    }

    // MARK: - Data Loading, Caching & Graph Construction

    private var primaryRepoURL: URL? {
        if let overrideRepoPath { return URL(fileURLWithPath: overrideRepoPath) }
        if let r = store.activeRepo { return URL(fileURLWithPath: r) }
        if let first = store.activeWorkspaceProjects.first?.path { return URL(fileURLWithPath: first) }
        return nil
    }

    private func findArchitectureDoc() -> DiscoveredArchDoc? {
        let workspaceProjects = store.activeWorkspaceProjects
        let docsRoot = store.resolvedDocsStorage.docsRepoPath ?? primaryRepoURL?.path
        let candidates = ["docs/architecture.md", "docs/system-map.md"]

        // Check resolved docs root first
        if let root = docsRoot {
            for rel in candidates {
                let url = URL(fileURLWithPath: root).appendingPathComponent(rel)
                if let raw = try? String(contentsOf: url, encoding: .utf8),
                   !DocSurgicalSplicer.findMermaidBlocks(in: raw).isEmpty {
                    let isSubproject = workspaceProjects.count > 1 && workspaceProjects.contains { $0.path == root } && !raw.contains("projectCommits:")
                    return DiscoveredArchDoc(repoPath: root, relPath: rel, isSingleSubprojectHijack: isSubproject, content: raw)
                }
            }
        }

        // Check immediate subproject docs (e.g. */architecture.md, */system-map.md)
        for proj in workspaceProjects {
            for rel in ["docs/architecture.md", "docs/system-map.md", "architecture.md", "system-map.md"] {
                let url = URL(fileURLWithPath: proj.path).appendingPathComponent(rel)
                if let raw = try? String(contentsOf: url, encoding: .utf8),
                   !DocSurgicalSplicer.findMermaidBlocks(in: raw).isEmpty {
                    let isHijack = workspaceProjects.count > 1
                    return DiscoveredArchDoc(repoPath: proj.path, relPath: rel, isSingleSubprojectHijack: isHijack, content: raw)
                }
            }
        }
        return nil
    }

    private func markdownTargetForCurrentDepth(depth: SystemDrillCrumb, archDoc: DiscoveredArchDoc?) -> (repoPath: String, relPath: String)? {
        switch depth {
        case .system:
            if let doc = archDoc { return (doc.repoPath, doc.relPath) }
            return nil
        case .internals(_, let rp, let el, _):
            let rel = "docs/flows/\(slugIdentifier(el)).md"
            if FileManager.default.fileExists(atPath: URL(fileURLWithPath: rp).appendingPathComponent(rel).path) {
                return (rp, rel)
            }
            return nil
        case .logic(_, let rp, _, let hid):
            let rel = "docs/flows/\(slugIdentifier(hid)).md"
            if FileManager.default.fileExists(atPath: URL(fileURLWithPath: rp).appendingPathComponent(rel).path) {
                return (rp, rel)
            }
            return nil
        }
    }

    private func buildRenderGraph(depth: SystemDrillCrumb, archDoc: DiscoveredArchDoc?) -> SysGraph {
        var result: SysGraph
        switch depth {
        case .system:
            result = buildL0Graph(archDoc: archDoc)
        case .internals:
            guard let internals else { return SysGraph() }
            let inner = layoutLayeredLogicNodes(internals.nodes, edges: internals.edges, zone: internals.zone ?? .local, useDag2D: false)
            result = SysGraph(nodes: inner.0, edges: inner.1)
            styleBindings(&result.nodes, internals: internals)
            addOutside(to: &result, depth: depth, archDoc: archDoc)
        case .logic:
            if flowSource == .aiFlow, let ai = aiFlowCache {
                result = SysGraph(nodes: ai.nodes, edges: ai.edges)
            } else if let logicFlow {
                let flow = layoutLayeredLogicNodes(logicFlow.nodes, edges: logicFlow.edges, zone: .local, useDag2D: !view3D)
                result = SysGraph(nodes: flow.0, edges: flow.1)
            } else {
                result = SysGraph()
            }
        }

        // Apply 2D user drag offsets
        if !view3D && !nodeOffsets.isEmpty {
            for i in result.nodes.indices {
                if let off = nodeOffsets[result.nodes[i].id] {
                    result.nodes[i].x += off.width
                    result.nodes[i].y += off.height
                }
            }
            for i in result.outside?.nodes.indices ?? 0..<0 {
                if let off = nodeOffsets[result.outside!.nodes[i].id] {
                    result.outside!.nodes[i].x += off.width
                    result.outside!.nodes[i].y += off.height
                }
            }
        }
        return result
    }

    /// Adds the system around an opened project: all of it in 3D, the cards it is connected to in 2D.
    private func addOutside(to graph: inout SysGraph, depth: SystemDrillCrumb, archDoc: DiscoveredArchDoc?) {
        guard case .internals(let label, let repoPath, let elementName, let scopePath) = depth, !graph.nodes.isEmpty else { return }
        let system = buildL0Graph(archDoc: archDoc)
        let cards = system.nodes.filter { !$0.isGroup }
        let key = normalizeProjectPathKey(repoPath)
        let inRepo = cards.filter { $0.repoPath.map(normalizeProjectPathKey) == key }
        func isNamed(_ n: SysRenderNode) -> Bool { n.label == elementName || n.label == label }
        guard let opened = inRepo.first(where: isNamed)
            ?? cards.first(where: isNamed)
            ?? (inRepo.count == 1 ? inRepo[0] : inRepo.first(where: { $0.scopePath == scopePath })) else { return }

        func out(_ id: String) -> String { "out:\(id)" }
        let frameId = out(opened.id)
        var edges = system.edges.filter { $0.from != $0.to }.map {
            SysEdge(id: out($0.id), from: out($0.from), to: out($0.to), label: $0.label, kind: $0.kind)
        }
        var nodes = system.nodes.filter { $0.id != opened.id }.map { n -> SysRenderNode in
            var copy = n
            copy.id = out(n.id)
            copy.outsideId = n.id
            copy.subgraphId = n.subgraphId.map(out)
            return copy
        }
        var groups = system.groups.map { MapGroup(id: out($0.id), label: $0.label, parentId: $0.parentId.map(out), colorHex: $0.colorHex) }
        let parent = opened.subgraphId.map(out)
        if let parent, !groups.contains(where: { $0.id == parent }) {
            groups.append(MapGroup(id: parent, label: opened.subgraphLabel ?? opened.zoneLabel, colorHex: SystemTopology.zoneStyle(opened.zone).colorHex))
        }
        groups.append(MapGroup(id: frameId, label: opened.label, parentId: parent, colorHex: opened.colorHex))
        if view3D {
            graph.outside = SysOutside(nodes: nodes, edges: edges, groups: groups, frameId: frameId, frameLabel: opened.label)
            return
        }

        edges = edges.filter { $0.from == frameId || $0.to == frameId }
        let callers = Set(edges.map(\.from)).subtracting([frameId])
        let near = callers.union(edges.map(\.to))
        nodes = nodes.filter { near.contains($0.id) }
        guard !nodes.isEmpty else { return }

        // Callers on the left, what the project uses on the right, its contents framed in the middle.
        let gap = 170.0
        let step = 92.0
        let left = 60.0
        let minX = graph.nodes.map(\.x).min()!
        let maxX = graph.nodes.map { $0.x + $0.width }.max()!
        let minY = graph.nodes.map(\.y).min()!
        let maxY = graph.nodes.map { $0.y + $0.height }.max()!
        let leftCount = nodes.filter { callers.contains($0.id) }.count
        let height = max(maxY - minY + 92, Double(max(leftCount, nodes.count - leftCount)) * step)
        let boxX = left + (leftCount > 0 ? SystemMap.cardW + gap : 0)
        let box = CGRect(x: boxX, y: 64 + (height - (maxY - minY + 92)) / 2, width: maxX - minX + 72, height: maxY - minY + 92)
        for i in graph.nodes.indices {
            graph.nodes[i].x += box.minX + 36 - minX
            graph.nodes[i].y += box.minY + 58 - minY
        }
        for isLeft in [true, false] {
            let side = nodes.indices.filter { callers.contains(nodes[$0].id) == isLeft }
            for (row, i) in side.enumerated() {
                nodes[i].x = isLeft ? left : box.maxX + gap
                nodes[i].y = box.midY + (Double(row) - Double(side.count - 1) / 2) * step - nodes[i].height / 2
            }
        }
        graph.outside = SysOutside(nodes: nodes, edges: edges, groups: groups, frameId: frameId, frameLabel: opened.label, box: box)
    }

    private func buildL0Graph(archDoc: DiscoveredArchDoc?) -> SysGraph {
        if showsDetected(archDoc), let inventory { return buildDetectedGraph(inventory) }

        // Use docs/architecture.md or docs/system-map.md when valid and not hijacking a multi-project workspace
        if let doc = archDoc, !doc.isSingleSubprojectHijack,
           let block = DocSurgicalSplicer.findMermaidBlocks(in: doc.content).first {
            let parsed = MermaidCodec.parseTopology(from: block.innerContent)
            if !parsed.nodes.isEmpty {
                let projects = store.activeWorkspaceProjects
                let subgraphLabels = Dictionary(parsed.subgraphs.map { ($0.id, $0.label) }, uniquingKeysWith: { first, _ in first })
                let groups = parsed.subgraphs.map { g -> (group: MapGroup, zone: ExecutionZone) in
                    let label = SystemTopology.splitRichLabel(parsed.zones[g.id]?.label ?? g.label).title
                    let zone = parsed.zones[g.id]?.kind ?? SystemTopology.normalizeZoneKind(g.label) ?? SystemTopology.inferExecutionZone(label: label)
                    return (MapGroup(id: g.id, label: label, parentId: g.parentId, colorHex: SystemTopology.zoneStyle(zone).colorHex), zone)
                }
                let groupById = Dictionary(groups.map { ($0.group.id, $0) }, uniquingKeysWith: { first, _ in first })
                var nodes: [SysRenderNode] = parsed.nodes.map { pn in
                    // An arrow can point at a whole frame.
                    if let g = groupById[pn.id] {
                        let style = SystemTopology.zoneStyle(g.zone)
                        return SysRenderNode(
                            id: pn.id,
                            label: g.group.label,
                            subtitle: "everything in this group",
                            layer: 1,
                            role: .service,
                            zone: g.zone,
                            zoneLabel: style.label,
                            subgraphId: g.group.parentId,
                            subgraphLabel: g.group.parentId.flatMap { groupById[$0]?.group.label },
                            icon: .service,
                            colorHex: style.colorHex,
                            repoPath: nil,
                            scopePath: nil,
                            filePath: nil,
                            lineStart: nil,
                            lineEnd: nil,
                            codeSnippet: nil,
                            bindings: [],
                            drillTarget: nil,
                            conditionExpr: nil,
                            transformHint: nil,
                            diffState: nil,
                            tag: "GROUP",
                            isGroup: true
                        )
                    }
                    let sgId = pn.subgraphId
                    let zInfo = sgId.flatMap { parsed.zones[$0] }
                    let sgLabel = sgId.flatMap { zInfo?.label ?? subgraphLabels[$0] }
                    let rich = SystemTopology.splitRichLabel(pn.label)
                    let fullHintText = [rich.title, rich.subtitle ?? ""].joined(separator: " ")
                    let role = SystemTopology.classifyRole(label: fullHintText, shapeHint: pn.shape)
                    let zone = zInfo?.kind
                        ?? sgLabel.flatMap { SystemTopology.normalizeZoneKind($0) }
                        ?? SystemTopology.inferExecutionZone(label: rich.title, subtitle: rich.subtitle ?? "", role: role.rawValue)
                    let zLabel = zInfo?.label ?? SystemTopology.zoneStyle(zone).label
                    let icon = parsed.icons[pn.id] ?? SystemTopology.inferServiceIcon(label: rich.title, subtitle: rich.subtitle ?? "", role: role.rawValue)
                    let cardColor = SystemTopology.roleColorHex(role: role, icon: icon)

                    // Match boundPath from %% @dcosmos-bind first, then label/id match
                    let boundPath = parsed.bindings[pn.id]?.path?.trimmingCharacters(in: .whitespacesAndNewlines)
                    let lowTitle = rich.title.lowercased()
                    let lowId = pn.id.lowercased()
                    let rp: String? = {
                        if let boundPath, !boundPath.isEmpty {
                            let lowBound = boundPath.lowercased()
                            if let exact = projects.first(where: { $0.name.lowercased() == lowBound || $0.path.lowercased().hasSuffix("/\(lowBound)") }) {
                                return exact.path
                            }
                        }
                        return projects.first { p in
                            let pname = p.name.lowercased()
                            return pname == lowTitle || pname == lowId || SystemTopology.hasWord(lowTitle, pname) || (lowTitle.count >= 4 && pname.contains(lowTitle))
                        }?.path
                    }()

                    let layer = groupBy == .roles ? SystemTopology.layerIndex(for: role) : SystemTopology.zoneStyle(zone).plane
                    return SysRenderNode(
                        id: pn.id,
                        label: rich.title,
                        subtitle: rich.subtitle ?? sgLabel ?? zLabel,
                        layer: layer,
                        role: role,
                        zone: zone,
                        zoneLabel: zLabel,
                        subgraphId: sgId,
                        subgraphLabel: sgLabel,
                        icon: icon,
                        colorHex: cardColor,
                        repoPath: rp,
                        scopePath: nil,
                        filePath: doc.relPath,
                        lineStart: nil,
                        lineEnd: nil,
                        codeSnippet: nil,
                        bindings: [],
                        drillTarget: rp,
                        conditionExpr: nil,
                        transformHint: nil,
                        diffState: nil
                    )
                }
                layoutL0Nodes(&nodes)
                let edges = parsed.edges.enumerated().map {
                    SysEdge(id: "e\($0.offset)", from: $0.element.from, to: $0.element.to, label: $0.element.label, kind: $0.element.kind ?? "flow")
                }
                return SysGraph(nodes: nodes, edges: edges, groups: groups.map(\.group))
            }
        }

        // Shown until the workspace has been read. Connected 3-tier L0 auto-baseline graph:
        // Users / Developers -> workspace projects -> Docs & Mermaid IR + Git & MCP Contracts
        let projects = store.activeWorkspaceProjects
        guard !projects.isEmpty else { return SysGraph() }

        var nodes: [SysRenderNode] = []
        var edges: [SysEdge] = []

        let entryId = "auto_users_developers"
        nodes.append(SysRenderNode(
            id: entryId,
            label: "Users / Developers",
            subtitle: "Entry & Clients",
            layer: 0,
            role: .client,
            zone: .local,
            zoneLabel: SystemTopology.zoneStyle(.local).label,
            icon: .web,
            colorHex: "#FACC15",
            repoPath: nil,
            scopePath: nil,
            filePath: nil,
            lineStart: nil,
            lineEnd: nil,
            codeSnippet: nil,
            bindings: [],
            drillTarget: nil,
            conditionExpr: nil,
            transformHint: nil,
            diffState: nil
        ))

        let docsNodeId = "auto_docs_mermaid_ir"
        let contractsNodeId = "auto_git_mcp_contracts"

        for ws in projects {
            let meta = l0ProjectMeta[ws.path]
            let zone = meta?.zone ?? SystemTopology.inferExecutionZone(label: ws.name)
            let runtimeLabel = meta?.runtimeKind ?? "project"
            let handlerCount = meta?.handlers.count ?? 0
            let subtitle = meta != nil ? "\(runtimeLabel) · \(handlerCount) handlers" : "scanning…"
            let role = SystemTopology.classifyRole(label: "\(ws.name) \(runtimeLabel)")
            let pid = slugIdentifier(ws.name)
            nodes.append(SysRenderNode(
                id: pid,
                label: ws.name,
                subtitle: subtitle,
                layer: 1,
                role: role,
                zone: zone,
                zoneLabel: SystemTopology.zoneStyle(zone).label,
                icon: SystemTopology.inferServiceIcon(label: ws.name, subtitle: runtimeLabel, role: role.rawValue),
                colorHex: SystemTopology.zoneStyle(zone).colorHex,
                repoPath: ws.path,
                scopePath: nil,
                filePath: nil,
                lineStart: nil,
                lineEnd: nil,
                codeSnippet: nil,
                bindings: meta?.bindings.map { $0.name } ?? [],
                drillTarget: ws.path,
                conditionExpr: nil,
                transformHint: nil,
                diffState: ws.dirtyCount > 0 ? "modified" : nil
            ))
            edges.append(SysEdge(id: "e_u_\(pid)", from: entryId, to: pid, label: "uses"))
            edges.append(SysEdge(id: "e_d_\(pid)", from: pid, to: docsNodeId, label: "sync"))
            edges.append(SysEdge(id: "e_c_\(pid)", from: pid, to: contractsNodeId, label: "intents"))
        }

        nodes.append(SysRenderNode(
            id: docsNodeId,
            label: "Docs & Mermaid IR",
            subtitle: "@dcosmos-sync / bind",
            layer: 2,
            role: .docs,
            zone: .local,
            zoneLabel: SystemTopology.zoneStyle(.local).label,
            icon: .docs,
            colorHex: "#38BDF8",
            repoPath: store.resolvedDocsStorage.docsRepoPath ?? projects.first?.path,
            scopePath: nil,
            filePath: nil,
            lineStart: nil,
            lineEnd: nil,
            codeSnippet: nil,
            bindings: [],
            drillTarget: nil,
            conditionExpr: nil,
            transformHint: nil,
            diffState: nil
        ))
        nodes.append(SysRenderNode(
            id: contractsNodeId,
            label: "Git & MCP Contracts",
            subtitle: "agent-intents.jsonl",
            layer: 2,
            role: .queue,
            zone: .local,
            zoneLabel: SystemTopology.zoneStyle(.local).label,
            icon: .git,
            colorHex: "#C084FC",
            repoPath: nil,
            scopePath: nil,
            filePath: nil,
            lineStart: nil,
            lineEnd: nil,
            codeSnippet: nil,
            bindings: [],
            drillTarget: nil,
            conditionExpr: nil,
            transformHint: nil,
            diffState: nil
        ))

        layoutL0Nodes(&nodes)
        return SysGraph(nodes: nodes, edges: edges)
    }

    private func hasUsableDiagram(_ archDoc: DiscoveredArchDoc?) -> Bool {
        archDoc.map { !$0.isSingleSubprojectHijack } ?? false
    }

    /// The detected system is shown when it was asked for, or when there is no diagram to show.
    private func showsDetected(_ archDoc: DiscoveredArchDoc?) -> Bool {
        guard let inventory, !inventory.units.isEmpty else { return false }
        return preferDetected || !hasUsableDiagram(archDoc)
    }

    private func buildDetectedGraph(_ inventory: SystemInventory) -> SysGraph {
        let built = InventoryTopology.build(inventory)
        let changed = Set(store.activeWorkspaceProjects.filter { $0.dirtyCount > 0 }.map { normalizeProjectPathKey($0.path) })
        var nodes = built.nodes.map { n -> SysRenderNode in
            let style = n.style
            let isChanged = n.scopePath == nil && n.repoPath.map { changed.contains(normalizeProjectPathKey($0)) } == true
            return SysRenderNode(
                id: n.id,
                label: n.label,
                subtitle: n.subtitle,
                layer: SystemTopology.layerIndex(for: style.role),
                role: style.role,
                zone: n.zone,
                zoneLabel: SystemTopology.zoneStyle(n.zone).label,
                subgraphId: style.group,
                subgraphLabel: style.group,
                icon: style.icon,
                colorHex: SystemTopology.roleColorHex(role: style.role, icon: style.icon),
                repoPath: n.repoPath,
                scopePath: n.scopePath,
                filePath: nil,
                lineStart: nil,
                lineEnd: nil,
                codeSnippet: nil,
                bindings: [],
                drillTarget: n.repoPath,
                conditionExpr: nil,
                transformHint: nil,
                diffState: isChanged ? "modified" : nil,
                tag: style.tag,
                infra: n.component
            )
        }
        layoutL0Nodes(&nodes)
        let edges = built.links.map { SysEdge(id: $0.id, from: $0.from, to: $0.to, label: $0.label.isEmpty ? nil : $0.label, kind: $0.kind) }
        return SysGraph(nodes: nodes, edges: edges)
    }

    /// Draws the databases, queues and services a project uses in the shapes of the system view.
    private func styleBindings(_ nodes: inout [SysRenderNode], internals: ElementInternals) {
        let kinds = Dictionary(internals.bindings.map { ($0.name, $0.kind) }, uniquingKeysWith: { first, _ in first })
        nodes = nodes.map { n in
            guard n.role == .io, let style = kinds[n.label].flatMap(InventoryTopology.bindingStyle) else { return n }
            return SysRenderNode(
                id: n.id,
                label: n.label,
                subtitle: n.subtitle,
                layer: n.layer,
                role: style.role,
                zone: n.zone,
                zoneLabel: n.zoneLabel,
                icon: style.icon,
                colorHex: SystemTopology.roleColorHex(role: style.role, icon: style.icon),
                repoPath: nil,
                scopePath: nil,
                filePath: n.filePath,
                lineStart: nil,
                lineEnd: nil,
                codeSnippet: nil,
                bindings: [],
                drillTarget: nil,
                conditionExpr: nil,
                transformHint: nil,
                diffState: n.diffState,
                tag: style.tag,
                x: n.x,
                y: n.y,
                width: n.width,
                height: n.height
            )
        }
    }

    private func projectFrameInfo(for node: SysRenderNode) -> (key: String, title: String, isProject: Bool) {
        if let rp = node.repoPath, !rp.isEmpty {
            let name = URL(fileURLWithPath: rp).lastPathComponent
            return ("proj:\(normalizeProjectPathKey(rp))", name, true)
        }
        let k = node.subgraphId ?? node.zone.rawValue
        let title = node.subgraphLabel ?? node.zoneLabel
        return ("zone:\(k)", title, false)
    }

    private func layoutL0Nodes(_ nodes: inout [SysRenderNode]) {
        let hasProjectFrames = groupBy == .projects
        let hasSubgraphs = groupBy == .zones && nodes.contains { $0.subgraphId != nil }
        if hasProjectFrames || hasSubgraphs {
            func frameOrder(_ first: SysRenderNode, title: String, isProject: Bool) -> Int {
                let low = title.lowercased()
                if low.contains("admin") || low.contains("ops") || first.zone == .local { return 0 }
                if low.contains("portal") || low.contains("client") || low.contains("edge") || first.zone == .edge { return 1 }
                if isProject && (low.contains("core") || low.contains("api")) { return 2 }
                if isProject && (low.contains("serverless") || low.contains("olap") || low.contains("gateway")) { return 3 }
                if !isProject && (low.contains("queue") || low.contains("messag")) { return 4 }
                if !isProject && (low.contains("data") || low.contains("analytic") || low.contains("storage")) { return 5 }
                if low.contains("customer") || low.contains("scanner") { return 6 }
                if first.zone == .external || low.contains("saas") { return 7 }
                return 8 // IaC / CI / docs / contracts
            }

            var groupOrder: [String] = []
            var indicesByGroup: [String: [Int]] = [:]
            var titlesByGroup: [String: (title: String, isProject: Bool)] = [:]
            for i in nodes.indices {
                let info: (key: String, title: String, isProject: Bool) = hasProjectFrames
                    ? projectFrameInfo(for: nodes[i])
                    : (nodes[i].subgraphId ?? nodes[i].zone.rawValue, nodes[i].subgraphLabel ?? nodes[i].zoneLabel, false)
                if indicesByGroup[info.key] == nil {
                    groupOrder.append(info.key)
                    titlesByGroup[info.key] = (info.title, info.isProject)
                }
                indicesByGroup[info.key, default: []].append(i)
            }
            groupOrder.sort { k1, k2 in
                let n1 = nodes[indicesByGroup[k1]![0]]
                let n2 = nodes[indicesByGroup[k2]![0]]
                let t1 = titlesByGroup[k1]!
                let t2 = titlesByGroup[k2]!
                let o1 = frameOrder(n1, title: t1.title, isProject: t1.isProject)
                let o2 = frameOrder(n2, title: t2.title, isProject: t2.isProject)
                if o1 != o2 { return o1 < o2 }
                return t1.title.localizedCaseInsensitiveCompare(t2.title) == .orderedAscending
            }

            // Spacious 3-column grid of framed groups with wide open alleys for cross-project edges
            let colsPerGridRow = 3
            let cardW = 224.0
            let cardH = 66.0
            let innerGapX = 24.0
            let innerGapY = 20.0
            let padX = 24.0
            let padTop = 46.0
            let padBottom = 24.0
            let frameGapX = 110.0
            let frameGapY = 92.0

            struct FrameSpec {
                let key: String
                let idxs: [Int]
                let innerCols: Int
                let width: Double
                let height: Double
            }

            let specs: [FrameSpec] = groupOrder.compactMap { key in
                guard let idxs = indicesByGroup[key], !idxs.isEmpty else { return nil }
                let innerCols = idxs.count <= 2 ? idxs.count : (idxs.count <= 4 ? 2 : 3)
                let rows = Int(ceil(Double(idxs.count) / Double(innerCols)))
                let w = Double(innerCols) * cardW + Double(max(0, innerCols - 1)) * innerGapX + padX * 2
                let h = Double(rows) * cardH + Double(max(0, rows - 1)) * innerGapY + padTop + padBottom
                return FrameSpec(key: key, idxs: idxs, innerCols: innerCols, width: w, height: h)
            }

            var yCursor = 72.0
            var rowStart = 0
            while rowStart < specs.count {
                let rowEnd = min(specs.count, rowStart + colsPerGridRow)
                let rowSlice = specs[rowStart..<rowEnd]
                let maxRowH = rowSlice.map { $0.height }.max() ?? 160.0
                var xCursor = 72.0
                for spec in rowSlice {
                    for (posIdx, nodeIdx) in spec.idxs.enumerated() {
                        let c = posIdx % spec.innerCols
                        let r = posIdx / spec.innerCols
                        nodes[nodeIdx].x = xCursor + padX + Double(c) * (cardW + innerGapX)
                        nodes[nodeIdx].y = yCursor + padTop + Double(r) * (cardH + innerGapY)
                    }
                    xCursor += spec.width + frameGapX
                }
                yCursor += maxRowH + frameGapY
                rowStart = rowEnd
            }
            return
        }

        // Wrapped horizontal swimlanes grouped by Roles or Zones
        var yCursor = 86.0
        let maxPerRow = 5
        let xGap = 36.0
        let yGap = 22.0
        for laneIdx in 0...2 {
            let indices = nodes.indices.filter {
                groupBy == .roles ? nodes[$0].layer == laneIdx : SystemTopology.zoneStyle(nodes[$0].zone).plane == laneIdx
            }
            guard !indices.isEmpty else { continue }
            let rowCount = Int(ceil(Double(indices.count) / Double(maxPerRow)))
            for (posIdx, idx) in indices.enumerated() {
                let col = posIdx % maxPerRow
                let row = posIdx / maxPerRow
                nodes[idx].x = 72.0 + Double(col) * (nodes[idx].width + xGap)
                nodes[idx].y = yCursor + Double(row) * (nodes[idx].height + yGap)
            }
            let blockH = Double(rowCount) * 66.0 + Double(max(0, rowCount - 1)) * yGap
            yCursor += blockH + 74.0
        }
    }

    private func layoutLayeredLogicNodes(
        _ rawNodes: [LogicFlowNode],
        edges: [LogicFlowEdge],
        zone: ExecutionZone,
        useDag2D: Bool
    ) -> ([SysRenderNode], [SysEdge]) {
        var nodes = rawNodes.map { n in
            let sysRole = SysRole(rawValue: n.role.rawValue) ?? .step
            return SysRenderNode(
                id: n.id,
                label: n.label,
                subtitle: n.detail,
                layer: n.layer,
                role: sysRole,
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
                transformHint: n.transformHint,
                diffState: nil
            )
        }

        if useDag2D {
            let dagPos = SystemTopology.computeLogicFlowLayout2D(nodes: rawNodes, edges: edges)
            for i in nodes.indices {
                if let p = dagPos[nodes[i].id] {
                    nodes[i].x = p.x
                    nodes[i].y = p.y
                }
            }
        } else {
            for layer in 0...2 {
                let indices = nodes.indices.filter { nodes[$0].layer == layer }
                var yCursor = 80.0
                for idx in indices {
                    nodes[idx].x = 72.0 + Double(layer) * 290.0
                    nodes[idx].y = yCursor
                    yCursor += nodes[idx].height + 36.0
                }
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

    private func refreshInventory(projectPaths: [String]) {
        inventoryTask?.cancel()
        guard !projectPaths.isEmpty else {
            inventory = nil
            missingComponents = []
            return
        }
        inventoryTask = Task { @MainActor in
            let found = await Task.detached(priority: .userInitiated) {
                SystemInventoryScanner.scan(projectPaths: projectPaths)
            }.value
            guard !Task.isCancelled else { return }
            inventory = found
            guard let doc = findArchitectureDoc(), hasUsableDiagram(doc),
                  let block = DocSurgicalSplicer.findMermaidBlocks(in: doc.content).first else {
                missingComponents = []
                return
            }
            let labels = MermaidCodec.parseTopology(from: block.innerContent).nodes.map { n -> String in
                let rich = SystemTopology.splitRichLabel(n.label)
                return "\(rich.title) \(rich.subtitle ?? "")"
            }
            missingComponents = InventoryTopology.missingFromDiagram(found, labels: labels).map(\.name)
        }
    }

    private func refreshL0ProjectMeta() {
        let projects = store.activeWorkspaceProjects.map { (path: $0.path, name: $0.name) }
        refreshInventory(projectPaths: projects.map(\.path))
        guard !projects.isEmpty else {
            l0ProjectMeta = [:]
            return
        }
        Task.detached(priority: .userInitiated) {
            var collected: [String: ElementInternals] = [:]
            for p in projects {
                collected[p.path] = LogicFlowExtractor.extractElementInternals(
                    at: URL(fileURLWithPath: p.path),
                    elementName: p.name
                )
            }
            let snapshot = collected
            await MainActor.run {
                l0ProjectMeta = snapshot
            }
        }
    }

    private func loadDepthData(_ depth: SystemDrillCrumb, forceRefresh: Bool = false) {
        depthSpinnerTask?.cancel()
        depthSpinnerTask = nil
        depthLoadTask?.cancel()
        if case .system = depth {
            internals = nil
            logicFlow = nil
            aiFlowCache = nil
            depthLoading = false
            return
        }

        let cacheKey = "\(depth.id)|\(flowSource.rawValue)"
        if !forceRefresh, let cached = depthCache[cacheKey], Date().timeIntervalSince(cached.loadedAt) < 5.0 {
            internals = cached.internals
            logicFlow = cached.logicFlow
            aiFlowCache = cached.aiFlowGraph
            if let lf = cached.logicFlow {
                var defaults: [String: String] = [:]
                for p in lf.params { defaults[p.name] = p.defaultSample }
                paramInputs = defaults
            }
            depthLoading = false
            return
        }

        let spinnerTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 140_000_000)
            if !Task.isCancelled { depthLoading = true }
        }
        depthSpinnerTask = spinnerTask

        let useAiFlow = (flowSource == .aiFlow)
        let docsRoot = store.resolvedDocsStorage.docsRepoPath
        depthLoadTask = Task.detached(priority: .userInitiated) {
            var loadedInternals: ElementInternals?
            var loadedLogic: LogicFlowGraph?
            var loadedAiFlow: (nodes: [SysRenderNode], edges: [SysEdge], sourceRelPath: String)?

            switch depth {
            case .system:
                break
            case .internals(_, let repoPath, let elName, let scopePath):
                loadedInternals = LogicFlowExtractor.extractElementInternals(
                    at: URL(fileURLWithPath: repoPath),
                    elementName: elName,
                    scopePath: scopePath
                )
            case .logic(_, let repoPath, let elName, let handlerId):
                loadedLogic = try? LogicFlowExtractor.extractHandlerLogicFlow(
                    at: URL(fileURLWithPath: repoPath),
                    elementName: elName,
                    handlerId: handlerId
                )
                if useAiFlow {
                    let candidates = [repoPath, docsRoot].compactMap { $0 }
                    let slugs = [slugIdentifier(handlerId), slugIdentifier(elName)]
                    for root in candidates {
                        for sl in slugs {
                            let rel = "docs/flows/\(sl).md"
                            let url = URL(fileURLWithPath: root).appendingPathComponent(rel)
                            if let raw = try? String(contentsOf: url, encoding: .utf8),
                               let block = DocSurgicalSplicer.findMermaidBlocks(in: raw).first {
                                let parsed = MermaidCodec.parseTopology(from: block.innerContent)
                                if !parsed.nodes.isEmpty {
                                    let nodes: [SysRenderNode] = parsed.nodes.enumerated().map { idx, pn in
                                        let role = SystemTopology.classifyRole(label: pn.label, shapeHint: pn.shape)
                                        return SysRenderNode(
                                            id: pn.id,
                                            label: pn.label,
                                            subtitle: rel,
                                            layer: SystemTopology.layerIndex(for: role),
                                            role: role,
                                            zone: .local,
                                            zoneLabel: "AI Flow",
                                            icon: SystemTopology.inferServiceIcon(label: pn.label, role: role.rawValue),
                                            colorHex: "#38BDF8",
                                            repoPath: repoPath,
                                            scopePath: nil,
                                            filePath: rel,
                                            lineStart: nil,
                                            lineEnd: nil,
                                            codeSnippet: nil,
                                            bindings: [],
                                            drillTarget: nil,
                                            conditionExpr: nil,
                                            transformHint: nil,
                                            diffState: nil,
                                            x: 72.0 + Double(idx % 4) * 260.0,
                                            y: 100.0 + Double(idx / 4) * 120.0
                                        )
                                    }
                                    let edges = parsed.edges.enumerated().map {
                                        SysEdge(id: "ai_e\($0.offset)", from: $0.element.from, to: $0.element.to, label: $0.element.label, kind: $0.element.kind ?? "flow")
                                    }
                                    loadedAiFlow = (nodes, edges, rel)
                                    break
                                }
                            }
                        }
                        if loadedAiFlow != nil { break }
                    }
                }
            }

            if Task.isCancelled {
                spinnerTask.cancel()
                return
            }

            let snapInternals = loadedInternals
            let snapLogic = loadedLogic
            let snapAiFlow = loadedAiFlow
            await MainActor.run {
                spinnerTask.cancel()
                depthLoading = false
                depthCache[cacheKey] = DepthCacheEntry(
                    loadedAt: Date(),
                    internals: snapInternals,
                    logicFlow: snapLogic,
                    aiFlowGraph: snapAiFlow
                )
                internals = snapInternals
                logicFlow = snapLogic
                aiFlowCache = snapAiFlow
                if let lf = snapLogic {
                    var defaults: [String: String] = [:]
                    for p in lf.params { defaults[p.name] = p.defaultSample }
                    paramInputs = defaults
                }
            }
        }
    }

    private func drillIntoNode(_ node: SysRenderNode, depth: SystemDrillCrumb) {
        // A card around the opened project: open that one instead, or go back to the whole system.
        if node.outsideId != nil {
            let root = SystemDrillCrumb.system(label: rootCrumbLabel)
            if let rp = node.repoPath {
                store.systemDrillStack = [root, .internals(label: node.label, repoPath: rp, elementName: node.label, scopePath: node.scopePath)]
            } else {
                store.systemDrillStack = [root]
            }
            return
        }
        switch depth {
        case .system:
            // A database or an external service has no code of its own to open.
            guard node.infra == nil, !node.isGroup, node.id != InventoryTopology.usersId,
                  let rp = node.repoPath ?? primaryRepoURL?.path else { return }
            store.systemDrillStack.append(.internals(label: node.label, repoPath: rp, elementName: node.label, scopePath: node.scopePath))
        case .internals(_, let rp, let elName, _):
            guard let target = node.drillTarget else { return }
            store.systemDrillStack.append(.logic(label: node.label, repoPath: rp, elementName: elName, handlerId: target))
        case .logic(_, let rp, let elName, _):
            guard let target = node.drillTarget else { return }
            store.systemDrillStack.append(.logic(label: node.label, repoPath: rp, elementName: elName, handlerId: target))
        }
    }

    private func openJourneyForNode(_ node: SysRenderNode, depth: SystemDrillCrumb) {
        let rp = node.repoPath ?? primaryRepoURL?.path
        let handlerId: String? = {
            if case .logic(_, _, _, let hid) = depth { return hid }
            return node.drillTarget
        }()
        openWindow(value: DetachedJourneyPayload(
            repoPath: rp,
            entryNodeId: node.id,
            entryHandlerId: handlerId,
            initialTab: "routes",
            diffScope: "wip"
        ))
    }

    private func resetCamera() {
        zoom = 1.0
        pinchBaseZoom = nil
        pan2D = .zero
        pan3D = .zero
        orbitYaw = SystemMapProjection.defaultYaw
        orbitPitch = SystemMapProjection.defaultPitch
        nodeOffsets.removeAll()
    }

    private func hitTest(loc: CGPoint, nodes: [SysRenderNode], map: SystemMapRenderer?) -> SysRenderNode? {
        if let map {
            guard let card = map.cards.last(where: { $0.rect.contains(loc) }) else { return nil }
            return nodes.first { $0.id == card.id }
        }
        let wx = (loc.x - pan2D.width) / max(0.1, zoom)
        let wy = (loc.y - pan2D.height) / max(0.1, zoom)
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
        guard traceActive, !nodes.isEmpty else { return nil }

        // Build inputs dictionary from base + custom params
        var inputs: [String: Any] = [:]
        if let lf = logicFlow {
            for p in lf.params {
                inputs[p.name] = TraceSimulator.parseParamValue(paramInputs[p.name] ?? p.defaultSample)
            }
        }
        for k in customParamKeys {
            inputs[k] = TraceSimulator.parseParamValue(paramInputs[k] ?? "")
        }

        if case .logic = depth, let lf = logicFlow, !lf.nodes.isEmpty {
            let startId = selectedNodeId.flatMap { id in lf.nodes.contains(where: { $0.id == id }) ? id : nil }
                ?? lf.nodes.first(where: { $0.role == .trigger })?.id
                ?? lf.nodes[0].id
            return TraceSimulator.simulate(nodes: lf.nodes, edges: lf.edges, startNodeId: startId, inputs: inputs.isEmpty ? nil : inputs)
        }

        // L0 / L1 structural or input-driven trace
        let simNodes = nodes.map { n in
            LogicFlowNode(
                id: n.id,
                role: LogicNodeRole(rawValue: n.role.rawValue) ?? .step,
                label: n.label,
                detail: n.subtitle,
                layer: n.layer,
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
        let simEdges = edges.map { LogicFlowEdge(id: $0.id, from: $0.from, to: $0.to, label: $0.label, kind: $0.kind) }
        let startId = selectedNodeId.flatMap { id in nodes.contains(where: { $0.id == id }) ? id : nil }
            ?? nodes.first(where: { $0.role == .client || $0.role == .trigger })?.id
            ?? nodes[0].id
        return TraceSimulator.simulate(nodes: simNodes, edges: simEdges, startNodeId: startId, inputs: inputs.isEmpty ? nil : inputs)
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

    private func currentSelectedNode(nodes: [SysRenderNode]) -> SysRenderNode? {
        guard let selectedNodeId else { return nil }
        return nodes.first { $0.id == selectedNodeId }
    }

    private func snapshotJsonString(_ dict: [String: String]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: dict, options: [.prettyPrinted, .sortedKeys]),
              let str = String(data: data, encoding: .utf8) else {
            return dict.map { "\($0.key): \($0.value)" }.joined(separator: "\n")
        }
        return str
    }

    // MARK: - Keyboard Shortcuts (/, D, J, Esc)

    private func installKeyMonitor() {
        removeKeyMonitor()
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            // Let text fields handle typing normally except Escape
            let isEditingText = (NSApp.keyWindow?.firstResponder is NSTextView)
            if event.keyCode == 53 { // Esc
                if isDataFlowOpen, dataFlow.selected != nil {
                    dataFlow.select(nil)
                    return nil
                }
                if isFullscreen {
                    isFullscreen = false
                    return nil
                }
                if selectedNodeId != nil {
                    selectedNodeId = nil
                    return nil
                }
                return event
            }
            // The other keys act on the map.
            guard !isEditingText, !isDataFlowOpen else { return event }
            let mods = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
            guard mods.isEmpty else { return event }

            switch event.charactersIgnoringModifiers?.lowercased() {
            case "/":
                filterFocused = true
                return nil
            case "d":
                let depth = store.systemDrillStack.last ?? .system(label: rootCrumbLabel)
                let built = buildRenderGraph(depth: depth, archDoc: findArchitectureDoc())
                if let selId = selectedNodeId, let sel = (built.nodes + (built.outside?.nodes ?? [])).first(where: { $0.id == selId }) {
                    drillIntoNode(sel, depth: depth)
                    return nil
                }
            case "j":
                let depth = store.systemDrillStack.last ?? .system(label: rootCrumbLabel)
                let built = buildRenderGraph(depth: depth, archDoc: findArchitectureDoc())
                if let selId = selectedNodeId, let sel = (built.nodes + (built.outside?.nodes ?? [])).first(where: { $0.id == selId }) {
                    openJourneyForNode(sel, depth: depth)
                } else {
                    openWindow(value: DetachedJourneyPayload(repoPath: store.resolvedDocsStorage.docsRepoPath ?? primaryRepoURL?.path, initialTab: "impacted", diffScope: "wip"))
                }
                return nil
            default:
                break
            }
            return event
        }
    }

    private func removeKeyMonitor() {
        if let keyMonitor {
            NSEvent.removeMonitor(keyMonitor)
            self.keyMonitor = nil
        }
    }

    // MARK: - AI & Screen Memories (Windows-aligned keys + Live Debug Console streaming)

    private func screenKey(for depth: SystemDrillCrumb) -> (key: String, title: String, element: String, files: [String]) {
        switch depth {
        case .system:
            let groupSlug = slugIdentifier(store.activeWorkspaceGroup?.name ?? "workspace")
            return ("system:\(groupSlug)", "System Overview", "System", ["docs/architecture.md"])
        case .internals(_, _, let el, _):
            let files = Array(Set((internals?.handlers ?? []).map { $0.filePath })).sorted()
            return ("internals:\(el)", "\(el) Internals", el, files)
        case .logic(_, _, let el, let hid):
            let fp = logicFlow?.filePath ?? ""
            return ("logic:\(el)::\(hid)", "\(el) · \(logicFlow?.handlerName ?? hid)", el, fp.isEmpty ? [] : [fp])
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
        if let saved = try? SystemDigestAndNotes.saveScreenMemory(
            repoURL: root,
            screenKey: meta.key,
            title: meta.title,
            mode: memoryMode.rawValue,
            sourceFiles: meta.files,
            body: memoryDraft,
            docsRepoURL: docsURL
        ) {
            memoryNote = saved
            store.showToast("Saved Screen Memory: \(saved.relPath)")
        }
    }

    private func logAgentLine(_ line: String, isStderr: Bool) {
        Task { @MainActor in
            store.appendDebugLog(source: "agent", level: isStderr ? "warn" : "info", message: line)
        }
    }

    private func explainWithAi(depth: SystemDrillCrumb, cliId: String) {
        guard let root = primaryRepoURL else { return }
        let meta = screenKey(for: depth)
        let docsURL = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) }
        let modeSnapshot = memoryMode
        let modelSnapshot = store.settings.aiModel
        aiBusy = true
        store.beginAiTask(
            action: "Explaining \(meta.element)",
            provider: cliId,
            model: modelSnapshot,
            folderPath: docsURL?.path ?? root.path
        )
        Task.detached {
            do {
                let note = try SystemDigestAndNotes.explainScreenWithCli(
                    repoURL: root,
                    screenKey: meta.key,
                    elementName: meta.element,
                    scopePath: nil,
                    mode: modeSnapshot,
                    sourceFiles: meta.files,
                    cliId: cliId,
                    model: modelSnapshot,
                    docsRepoURL: docsURL,
                    onLogLine: { line, isErr in
                        Task { @MainActor in
                            store.updateAiTaskLog(line)
                            store.appendDebugLog(source: "agent", level: isErr ? "warn" : "info", message: line)
                        }
                    }
                )
                await MainActor.run {
                    memoryNote = note
                    memoryDraft = note.body
                    memoryEditing = false
                    aiBusy = false
                    store.finishAiTask(outputPath: note.relPath, folderPath: docsURL?.path ?? root.path)
                    store.showToast("AI memory updated via \(cliId)")
                }
            } catch {
                await MainActor.run {
                    aiBusy = false
                    store.failAiTask(error.localizedDescription)
                    store.showToast("AI CLI failed: \(error.localizedDescription)")
                    store.appendDebugLog(source: "agent", level: "error", message: error.localizedDescription)
                }
            }
        }
    }

    private func explainWipWithAi(cliId: String) {
        let paths = store.activeWorkspaceProjects.map { $0.path }
        guard !paths.isEmpty else { return }
        let cwdURL = primaryRepoURL ?? URL(fileURLWithPath: paths[0])
        let modelSnapshot = store.settings.aiModel
        aiBusy = true
        store.beginAiTask(
            action: "Explaining WIP changes",
            provider: cliId,
            model: modelSnapshot,
            folderPath: cwdURL.appendingPathComponent(".git/dcosmos").path
        )
        store.showToast("Explaining WIP changes via \(cliId)…")
        Task.detached(priority: .userInitiated) {
            do {
                let rel = try SystemDigestAndNotes.explainWipWithCli(
                    projectPaths: paths,
                    cliId: cliId,
                    model: modelSnapshot,
                    cwd: cwdURL,
                    onLogLine: { line, isErr in
                        Task { @MainActor in
                            store.updateAiTaskLog(line)
                            store.appendDebugLog(source: "agent", level: isErr ? "warn" : "info", message: line)
                        }
                    }
                )
                await MainActor.run {
                    aiBusy = false
                    store.finishAiTask(outputPath: rel, folderPath: cwdURL.appendingPathComponent(".git/dcosmos").path)
                    store.showToast("WIP explanation written to \(rel)")
                }
            } catch {
                await MainActor.run {
                    aiBusy = false
                    store.failAiTask(error.localizedDescription)
                    store.showToast("Explain WIP failed: \(error.localizedDescription)")
                    store.appendDebugLog(source: "agent", level: "error", message: error.localizedDescription)
                }
            }
        }
    }

    private func generateSystemMap(cliId: String) {
        let targetRoot = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) } ?? primaryRepoURL
        guard let root = targetRoot else {
            store.showToast("Open a project or workspace first to generate docs/architecture.md")
            return
        }
        let paths = store.activeWorkspaceProjects.map { $0.path }
        let modelSnapshot = store.settings.aiModel
        aiBusy = true
        store.beginAiTask(
            action: "Generating System Architecture",
            provider: cliId,
            model: modelSnapshot,
            folderPath: root.appendingPathComponent("docs").path
        )
        store.showToast("Generating docs/architecture.md via \(cliId)…")
        Task.detached(priority: .userInitiated) {
            do {
                let rel = try SystemDigestAndNotes.generateSystemMapWithCli(
                    repoURL: root,
                    cliId: cliId,
                    model: modelSnapshot,
                    workspacePaths: paths,
                    onLogLine: { line, isErr in
                        Task { @MainActor in
                            store.updateAiTaskLog(line)
                            store.appendDebugLog(source: "agent", level: isErr ? "warn" : "info", message: line)
                        }
                    }
                )
                await MainActor.run {
                    aiBusy = false
                    bannerDismissed = false
                    store.finishAiTask(outputPath: rel, folderPath: root.appendingPathComponent("docs").path)
                    store.showToast("Generated \(rel) via \(cliId)")
                    store.refreshActiveRepo()
                    refreshL0ProjectMeta()
                }
            } catch {
                await MainActor.run {
                    aiBusy = false
                    store.failAiTask(error.localizedDescription)
                    store.showToast("AI CLI (\(cliId)) failed: \(error.localizedDescription)")
                    store.appendDebugLog(source: "agent", level: "error", message: error.localizedDescription)
                }
            }
        }
    }

    private func generateLogicFlowDoc(repoPath: String, elementName: String, scopePath: String?, cliId: String) {
        let root = URL(fileURLWithPath: repoPath)
        let docsURL = store.resolvedDocsStorage.docsRepoPath.map { URL(fileURLWithPath: $0) }
        let modelSnapshot = store.settings.aiModel
        aiBusy = true
        store.beginAiTask(
            action: "Generating logic flow for \(elementName)",
            provider: cliId,
            model: modelSnapshot,
            folderPath: (docsURL ?? root).appendingPathComponent("docs/flows").path
        )
        Task.detached {
            do {
                let rel = try SystemDigestAndNotes.generateElementLogicWithCli(
                    repoURL: root,
                    elementName: elementName,
                    scopePath: scopePath,
                    cliId: cliId,
                    model: modelSnapshot,
                    docsRepoURL: docsURL,
                    onLogLine: { line, isErr in
                        Task { @MainActor in
                            store.updateAiTaskLog(line)
                            store.appendDebugLog(source: "agent", level: isErr ? "warn" : "info", message: line)
                        }
                    }
                )
                await MainActor.run {
                    aiBusy = false
                    store.finishAiTask(outputPath: rel, folderPath: (docsURL ?? root).appendingPathComponent("docs/flows").path)
                    store.showToast("Generated \(rel) via \(cliId)")
                }
            } catch {
                await MainActor.run {
                    aiBusy = false
                    store.failAiTask(error.localizedDescription)
                    store.showToast("Logic doc AI failed: \(error.localizedDescription)")
                    store.appendDebugLog(source: "agent", level: "error", message: error.localizedDescription)
                }
            }
        }
    }
}

private extension SystemDrillCrumb {
    var isSystem: Bool {
        if case .system = self { return true }
        return false
    }

    var isLogic: Bool {
        if case .logic = self { return true }
        return false
    }
}

private struct SimpleMarkdownPreview: View {
    let markdown: String
    let theme: CosmosTheme
    let accent: String

    var body: some View {
        let lines = markdown.components(separatedBy: "\n")
        VStack(alignment: .leading, spacing: 5) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, raw in
                let trimmed = raw.trimmingCharacters(in: .whitespaces)
                if trimmed.isEmpty {
                    Spacer().frame(height: 3)
                } else if trimmed.hasPrefix("### ") {
                    Text(inlineAttr(String(trimmed.dropFirst(4))))
                        .font(.system(size: 12, weight: .bold))
                        .foregroundColor(Color(hex: accent))
                } else if trimmed.hasPrefix("## ") {
                    Text(inlineAttr(String(trimmed.dropFirst(3))))
                        .font(.system(size: 13, weight: .bold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                        .padding(.top, 4)
                } else if trimmed.hasPrefix("# ") {
                    Text(inlineAttr(String(trimmed.dropFirst(2))))
                        .font(.system(size: 14.5, weight: .bold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                } else if trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") {
                    HStack(alignment: .top, spacing: 6) {
                        Text("•").foregroundColor(Color(hex: accent))
                        Text(inlineAttr(String(trimmed.dropFirst(2))))
                            .font(.system(size: 11.5))
                            .foregroundColor(Color(hex: theme.textSecondaryHex))
                    }
                } else {
                    Text(inlineAttr(trimmed))
                        .font(.system(size: 11.5))
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }

    private func inlineAttr(_ s: String) -> AttributedString {
        (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
    }
}
