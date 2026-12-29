import AppKit
import dCosmosCore
import SwiftUI

private enum JourneyLauncherTab: String, CaseIterable, Identifiable {
    case impacted
    case routes
    case system
    case saved

    var id: String { rawValue }

    var label: String {
        switch self {
        case .impacted: return "Impacted"
        case .routes: return "Routes"
        case .system: return "System"
        case .saved: return "Saved"
        }
    }

    var icon: String {
        switch self {
        case .impacted: return "bolt.badge.clock"
        case .routes: return "point.topleft.down.to.point.bottomright.curvepath"
        case .system: return "cube.transparent"
        case .saved: return "bookmark"
        }
    }
}

private enum JourneyDiffScope: String, CaseIterable, Identifiable {
    case wip
    case head
    case branch

    var id: String { rawValue }

    var label: String {
        switch self {
        case .wip: return "WIP"
        case .head: return "Last Commit"
        case .branch: return "Branch"
        }
    }
}

private enum JourneyRenderMode: String, CaseIterable, Identifiable {
    case twoD = "2D"
    case threeD = "3D"
    var id: String { rawValue }
}

private enum JourneySpeed: String, CaseIterable, Identifiable {
    case normal = "1x"
    case fast = "1.5x"
    case manual = "Manual"

    var id: String { rawValue }

    var intervalSeconds: Double {
        switch self {
        case .normal: return 1.5
        case .fast: return 1.0
        case .manual: return 0
        }
    }
}

private func triggerKindColorHex(_ kind: String) -> String {
    switch kind.lowercased() {
    case "http": return "#38BDF8"
    case "email": return "#F472B6"
    case "queue": return "#FB923C"
    case "cron": return "#FACC15"
    case "ipc": return "#22D3EE"
    default: return "#A5B4FC"
    }
}

private func journeyRoleColor(_ role: String) -> Color {
    switch role {
    case "client", "trigger": return Color(hex: "#38BDF8")
    case "service": return Color(hex: "#818CF8")
    case "decision": return Color(hex: "#FACC15")
    case "database", "io": return Color(hex: "#34D399")
    case "queue": return Color(hex: "#FB923C")
    case "error": return Color(hex: "#F43F5E")
    case "output": return Color(hex: "#2DD4BF")
    case "docs": return Color(hex: "#A78BFA")
    case "cli": return Color(hex: "#94A3B8")
    default: return Color(hex: "#60A5FA")
    }
}

private func journeyZoneColor(_ zone: String?) -> Color {
    switch zone {
    case "edge": return Color(hex: "#38BDF8")
    case "cloud": return Color(hex: "#818CF8")
    case "ci": return Color(hex: "#FACC15")
    case "external": return Color(hex: "#F472B6")
    default: return Color(hex: "#34D399")
    }
}

// MARK: - Detached Request Journey Studio Window

struct JourneyStudioView: View {
    @EnvironmentObject var store: ObservatoryStore
    let payload: DetachedJourneyPayload

    init(payload: DetachedJourneyPayload) {
        self.payload = payload
    }

    @State private var leftTab: JourneyLauncherTab = .routes
    @State private var diffScope: JourneyDiffScope = .wip
    @State private var renderMode: JourneyRenderMode = .twoD
    @State private var speed: JourneySpeed = .normal
    @State private var searchQuery: String = ""

    @State private var impactedJourneys: [ImpactedJourneySummary] = []
    @State private var impactedLoading = false
    @State private var activeImpactedId: String?

    @State private var endpoints: [WorkspaceEndpointEntry] = []
    @State private var endpointsLoading = false

    @State private var savedJourneys: [SavedJourneySummary] = []
    @State private var loadingLayer: String?

    @State private var session: JourneySession?
    @State private var internalsCache: [String: ElementInternals] = [:]
    @State private var logicCache: [String: LogicFlowGraph] = [:]

    @State private var paramDrafts: [String: String] = [:]
    @State private var inputsExpanded = false
    @State private var toastMessage: String?

    // Canvas camera state
    @State private var pan: CGSize = .zero
    @State private var zoom: CGFloat = 1.0
    @State private var pinchBaseZoom: CGFloat = 1.0
    @State private var dragStartPan: CGSize = .zero
    @State private var orbitYaw: Double = -0.35
    @State private var orbitPitch: Double = 0.28
    @State private var dragStartYaw: Double = -0.35
    @State private var dragStartPitch: Double = 0.28
    @State private var autoLaunched = false

    @FocusState private var searchFocused: Bool
    @State private var keyMonitor: Any?

    private var accentColor: Color {
        Color(hex: store.appearance.accentHex)
    }

    private var isLight: Bool {
        store.theme.isLight
    }

    private var effectiveRoots: [String] {
        var roots: [String] = []
        if let active = payload.repoPath, !active.isEmpty {
            roots.append(active)
        }
        let wsPaths = store.activeWorkspaceProjects.map(\.path)
        for p in wsPaths where !roots.contains(p) {
            roots.append(p)
        }
        if roots.isEmpty, let ar = store.activeRepo, !ar.isEmpty {
            roots.append(ar)
        }
        return roots
    }

    private var systemGraph: (nodes: [JourneyNode], edges: [JourneyEdge]) {
        var nodes: [JourneyNode] = [
            JourneyNode(
                id: "users",
                label: "Users / Clients",
                subtitle: "client entry",
                role: "client",
                zone: "local",
                zoneLabel: "Local"
            )
        ]
        for path in effectiveRoots.prefix(12) {
            let name = URL(fileURLWithPath: path).lastPathComponent
            let z = LogicFlowExtractor.inferExecutionZone(
                scanRoot: URL(fileURLWithPath: path),
                elementName: name,
                runtimeKind: "service",
                bindings: []
            )
            nodes.append(JourneyNode(
                id: "ws_\(slugIdentifier(name))",
                label: name,
                subtitle: path,
                role: "service",
                zone: z.rawValue,
                zoneLabel: JourneyEngine.zoneLabel(for: z),
                repoPath: path
            ))
        }
        nodes.append(JourneyNode(
            id: "docs_store",
            label: "Docs & Mermaid IR",
            subtitle: "markdown / mdx",
            role: "docs",
            zone: "local",
            zoneLabel: "Local"
        ))
        nodes.append(JourneyNode(
            id: "git_mcp",
            label: "Git & MCP Contracts",
            subtitle: "local files & stdio",
            role: "cli",
            zone: "local",
            zoneLabel: "Local"
        ))

        var edges: [JourneyEdge] = []
        var idx = 0
        for n in nodes where n.role == "service" {
            edges.append(JourneyEdge(id: "sy_\(idx)", from: "users", to: n.id, label: "request"))
            idx += 1
            edges.append(JourneyEdge(id: "sy_\(idx)", from: n.id, to: "docs_store", label: "sync docs"))
            idx += 1
            edges.append(JourneyEdge(id: "sy_\(idx)", from: n.id, to: "git_mcp", label: "local contracts"))
            idx += 1
        }
        return (nodes, edges)
    }

    private var activeFrame: JourneyFrame? {
        session.flatMap { JourneyEngine.activeFrame(in: $0) }
    }

    private var activeStep: JourneyStep? {
        session.flatMap { JourneyEngine.activeStep(in: $0) }
    }

    private var timelineData: (items: [JourneyTimelineItem], currentIndex: Int, total: Int) {
        session.map { JourneyEngine.timeline(for: $0) } ?? ([], 0, 0)
    }

    private var findings: JourneyFindings? {
        session.map { JourneyEngine.computeFindings(for: $0) }
    }

    private var previewHighlight: BranchPreviewHighlight? {
        session.flatMap { JourneyEngine.previewHighlight(for: $0) }
    }

    private var playbackTimer = Timer.publish(every: 0.25, on: .main, in: .common).autoconnect()
    @State private var lastAutoStepAt: Date = .distantPast

    var body: some View {
        VStack(spacing: 0) {
            topBar
            Divider().opacity(0.35)

            HStack(spacing: 0) {
                leftSidebar
                    .frame(width: 280)
                Divider().opacity(0.35)

                centerCanvasArea
                    .frame(maxWidth: .infinity, maxHeight: .infinity)

                Divider().opacity(0.35)
                rightInspector
                    .frame(width: 310)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            Divider().opacity(0.35)
            bottomTimelineRail
                .frame(height: 82)
        }
        .background(isLight ? Color(hex: "#F4F6FA") : Color(hex: "#0A0E17"))
        .overlay(alignment: .bottom) {
            if let toastMessage {
                Text(toastMessage)
                    .font(.system(size: 11.5, weight: .medium))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Capsule().fill(Color.black.opacity(0.84)))
                    .foregroundColor(.white)
                    .overlay(Capsule().strokeBorder(accentColor.opacity(0.5), lineWidth: 1))
                    .padding(.bottom, 96)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }
        }
        .onAppear {
            if let tab = payload.initialTab, let parsed = JourneyLauncherTab(rawValue: tab.lowercased()) {
                leftTab = parsed
            }
            if let scope = payload.diffScope, let parsed = JourneyDiffScope(rawValue: scope.lowercased()) {
                diffScope = parsed
            }
            loadAllData()
            installKeyMonitor()
        }
        .onDisappear {
            if let keyMonitor {
                NSEvent.removeMonitor(keyMonitor)
                self.keyMonitor = nil
            }
        }
        .onChange(of: diffScope) { _ in
            loadImpactedJourneys()
        }
        .onReceive(playbackTimer) { now in
            guard var cur = session, cur.status == .playing, speed.intervalSeconds > 0 else { return }
            if now.timeIntervalSince(lastAutoStepAt) >= speed.intervalSeconds {
                lastAutoStepAt = now
                cur = JourneyEngine.stepForward(cur)
                session = cur
            }
        }
    }

    // MARK: - Top Bar

    private var topBar: some View {
        HStack(spacing: 10) {
            BrandLogoView(size: 24, withCard: true)

            VStack(alignment: .leading, spacing: 1) {
                Text(session?.title ?? "Request Journey Studio")
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                HStack(spacing: 6) {
                    if let frame = activeFrame {
                        Text(frame.depth.displayName)
                            .font(.system(size: 9.5, weight: .bold))
                            .foregroundColor(accentColor)
                    }
                    if let status = session?.status {
                        Text(status.rawValue.uppercased().replacingOccurrences(of: "_", with: " "))
                            .font(.system(size: 9, weight: .semibold))
                            .foregroundColor(status == .atFork ? Color(hex: "#FACC15") : (status == .completed ? Color(hex: "#34D399") : .secondary))
                    }
                    if let loadingLayer {
                        Text(loadingLayer)
                            .font(.system(size: 9.5))
                            .foregroundColor(.secondary)
                            .lineLimit(1)
                    }
                }
            }

            Spacer(minLength: 8)

            Picker("Mode", selection: Binding(
                get: { session?.autoResolveMode ?? .inputsHappy },
                set: { newMode in
                    if let s = session {
                        session = JourneyEngine.setAutoResolveMode(s, mode: newMode)
                    }
                }
            )) {
                ForEach(JourneyAutoResolveMode.allCases) { mode in
                    Text(mode.shortLabel).tag(mode)
                }
            }
            .pickerStyle(.menu)
            .frame(width: 112)
            .help("Auto-resolve mode for decision forks")

            Picker("Speed", selection: $speed) {
                ForEach(JourneySpeed.allCases) { sp in
                    Text(sp.rawValue).tag(sp)
                }
            }
            .pickerStyle(.segmented)
            .frame(width: 138)

            HStack(spacing: 3) {
                Button(action: stepPrev) {
                    Image(systemName: "backward.frame.fill")
                        .font(.system(size: 11))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(session == nil)
                .help("Previous step (← / h)")

                Button(action: togglePlay) {
                    Image(systemName: session?.status == .playing ? "pause.fill" : "play.fill")
                        .font(.system(size: 11))
                }
                .buttonStyle(.borderedProminent)
                .tint(accentColor)
                .controlSize(.small)
                .disabled(session == nil)
                .help("Play / Pause (Space)")

                Button(action: stepNext) {
                    Image(systemName: "forward.frame.fill")
                        .font(.system(size: 11))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(session == nil)
                .help("Next step (→ / l)")

                Button(action: resetPlayback) {
                    Image(systemName: "arrow.counterclockwise")
                        .font(.system(size: 11))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(session == nil)
                .help("Reset to start")
            }

            Picker("Dim", selection: $renderMode) {
                ForEach(JourneyRenderMode.allCases) { m in
                    Text(m.rawValue).tag(m)
                }
            }
            .pickerStyle(.segmented)
            .frame(width: 78)

            Button(action: saveCurrentJourney) {
                Label("Save", systemImage: "square.and.arrow.down")
                    .font(.system(size: 11, weight: .medium))
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .disabled(session == nil)
            .help("Save Journey to .dcosmos/journeys/")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(isLight ? Color.white.opacity(0.9) : Color(hex: "#0F1522").opacity(0.96))
    }

    // MARK: - Left 4-Tab Launcher Sidebar

    private var leftSidebar: some View {
        VStack(spacing: 0) {
            HStack(spacing: 2) {
                ForEach(JourneyLauncherTab.allCases) { tab in
                    Button(action: { leftTab = tab }) {
                        VStack(spacing: 2) {
                            Image(systemName: tab.icon)
                                .font(.system(size: 11))
                            Text(tab.label)
                                .font(.system(size: 9.5, weight: leftTab == tab ? .semibold : .regular))
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                        .background(
                            RoundedRectangle(cornerRadius: 6)
                                .fill(leftTab == tab ? accentColor.opacity(0.18) : Color.clear)
                        )
                        .foregroundColor(leftTab == tab ? accentColor : .secondary)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(6)

            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 10.5))
                    .foregroundColor(.secondary)
                TextField("Filter journeys… (/)", text: $searchQuery)
                    .textFieldStyle(.plain)
                    .font(.system(size: 11.5))
                    .focused($searchFocused)
                if !searchQuery.isEmpty {
                    Button(action: { searchQuery = "" }) {
                        Image(systemName: "xmark.circle.fill")
                            .font(.system(size: 10.5))
                            .foregroundColor(.secondary)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.06)))
            .padding(.horizontal, 8)
            .padding(.bottom, 8)

            Divider().opacity(0.25)

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 6) {
                    switch leftTab {
                    case .impacted:
                        impactedTabContent
                    case .routes:
                        routesTabContent
                    case .system:
                        systemTabContent
                    case .saved:
                        savedTabContent
                    }
                }
                .padding(8)
            }
        }
        .background(isLight ? Color(hex: "#EEF2F7").opacity(0.85) : Color(hex: "#0D121E").opacity(0.95))
    }

    @ViewBuilder
    private var impactedTabContent: some View {
        Picker("Scope", selection: $diffScope) {
            ForEach(JourneyDiffScope.allCases) { s in
                Text(s.label).tag(s)
            }
        }
        .pickerStyle(.segmented)
        .padding(.bottom, 4)

        if impactedLoading {
            HStack(spacing: 6) {
                ProgressView().controlSize(.small)
                Text("Scanning modified flows…")
                    .font(.system(size: 11))
                    .foregroundColor(.secondary)
            }
            .padding(.vertical, 12)
        } else if filteredImpacted.isEmpty {
            emptySidebarHint(
                icon: "checkmark.seal",
                title: "No impacted routes",
                subtitle: "No handlers overlap \(diffScope.label) diffs in this workspace."
            )
        } else {
            ForEach(filteredImpacted) { imp in
                Button(action: { launchImpacted(imp) }) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 5) {
                            Text(imp.triggerKind.uppercased())
                                .font(.system(size: 8.5, weight: .bold))
                                .padding(.horizontal, 5)
                                .padding(.vertical, 1.5)
                                .background(Capsule().fill(Color(hex: triggerKindColorHex(imp.triggerKind)).opacity(0.2)))
                                .foregroundColor(Color(hex: triggerKindColorHex(imp.triggerKind)))

                            Text(imp.elementName)
                                .font(.system(size: 10))
                                .foregroundColor(.secondary)
                                .lineLimit(1)

                            Spacer()

                            Text("+\(imp.totalAdded)")
                                .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                                .foregroundColor(Color(hex: "#34D399"))
                            Text("-\(imp.totalRemoved)")
                                .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                                .foregroundColor(Color(hex: "#F43F5E"))
                        }

                        Text(imp.title)
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundColor(.primary)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)

                        if !imp.downstreamBindingsAfterEdit.isEmpty {
                            HStack(spacing: 4) {
                                ForEach(imp.downstreamBindingsAfterEdit.prefix(3), id: \.self) { b in
                                    Text(b)
                                        .font(.system(size: 9, weight: .medium))
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 1)
                                        .background(RoundedRectangle(cornerRadius: 4).fill(Color(hex: "#FACC15").opacity(0.14)))
                                        .foregroundColor(Color(hex: "#FACC15"))
                                }
                            }
                        }
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        RoundedRectangle(cornerRadius: 7)
                            .fill(activeImpactedId == imp.id ? accentColor.opacity(0.16) : Color.primary.opacity(0.04))
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 7)
                            .strokeBorder(activeImpactedId == imp.id ? accentColor.opacity(0.65) : Color.primary.opacity(0.08), lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
            }
        }
    }

    @ViewBuilder
    private var routesTabContent: some View {
        if endpointsLoading {
            HStack(spacing: 6) {
                ProgressView().controlSize(.small)
                Text("Discovering endpoints…")
                    .font(.system(size: 11))
                    .foregroundColor(.secondary)
            }
            .padding(.vertical, 12)
        } else if groupedEndpoints.isEmpty {
            emptySidebarHint(
                icon: "signpost.right.and.left",
                title: "No routes discovered",
                subtitle: "Open a repository with HTTP, Queue, Cron, Email, IPC, or CLI handlers."
            )
        } else {
            ForEach(groupedEndpoints, id: \.kind) { group in
                Text("\(group.kind.uppercased()) (\(group.items.count))")
                    .font(.system(size: 9.5, weight: .bold))
                    .foregroundColor(Color(hex: triggerKindColorHex(group.kind)))
                    .padding(.top, 4)

                ForEach(group.items) { ep in
                    Button(action: { launchEndpoint(ep) }) {
                        VStack(alignment: .leading, spacing: 2) {
                            HStack {
                                Text(ep.handlerName)
                                    .font(.system(size: 11.5, weight: .medium))
                                    .foregroundColor(.primary)
                                    .lineLimit(1)
                                Spacer()
                                Circle()
                                    .fill(journeyZoneColor(ep.zone.rawValue))
                                    .frame(width: 6, height: 6)
                            }
                            Text("\(ep.elementName) · \(ep.filePath):\(ep.lineStart)")
                                .font(.system(size: 9.5, design: .monospaced))
                                .foregroundColor(.secondary)
                                .lineLimit(1)
                        }
                        .padding(7)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.04)))
                        .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.07), lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder
    private var systemTabContent: some View {
        let graph = systemGraph
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let nodes = graph.nodes.filter {
            q.isEmpty || $0.label.lowercased().contains(q) || $0.subtitle.lowercased().contains(q)
        }
        ForEach(nodes) { node in
            Button(action: { launchSystemNode(node.id) }) {
                HStack(spacing: 8) {
                    Circle()
                        .fill(journeyRoleColor(node.role))
                        .frame(width: 8, height: 8)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(node.label)
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundColor(.primary)
                            .lineLimit(1)
                        Text("\(node.role.uppercased()) · \(node.zoneLabel ?? "Local")")
                            .font(.system(size: 9.5))
                            .foregroundColor(.secondary)
                    }
                    Spacer()
                    Image(systemName: "play.circle")
                        .font(.system(size: 12))
                        .foregroundColor(.secondary)
                }
                .padding(7)
                .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.04)))
                .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.07), lineWidth: 1))
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private var savedTabContent: some View {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let list = savedJourneys.filter {
            q.isEmpty || $0.title.lowercased().contains(q) || $0.relPath.lowercased().contains(q)
        }
        if list.isEmpty {
            emptySidebarHint(
                icon: "bookmark.slash",
                title: "No saved journeys",
                subtitle: "Click Save in the top bar to persist a replayable tour to .dcosmos/journeys/."
            )
        } else {
            ForEach(list) { sj in
                Button(action: { launchSavedJourney(sj) }) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(sj.title)
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundColor(.primary)
                            .lineLimit(1)
                        Text(sj.relPath)
                            .font(.system(size: 9.5, design: .monospaced))
                            .foregroundColor(.secondary)
                            .lineLimit(1)
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 6).fill(Color.primary.opacity(0.04)))
                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.07), lineWidth: 1))
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func emptySidebarHint(icon: String, title: String, subtitle: String) -> some View {
        VStack(spacing: 6) {
            Image(systemName: icon)
                .font(.system(size: 20))
                .foregroundColor(.secondary.opacity(0.7))
            Text(title)
                .font(.system(size: 11.5, weight: .semibold))
            Text(subtitle)
                .font(.system(size: 10))
                .foregroundColor(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
        .padding(.horizontal, 12)
    }

    // MARK: - Center Interactive 2D/3D Canvas

    private var centerCanvasArea: some View {
        ZStack {
            if let frame = activeFrame {
                TimelineView(.animation(paused: NSWorkspace.shared.accessibilityDisplayShouldReduceMotion || session?.status != .playing)) { timeline in
                    let phase = timeline.date.timeIntervalSinceReferenceDate
                    Canvas { ctx, size in
                        drawCanvasBackdrop(ctx: &ctx, size: size)
                        if renderMode == .twoD {
                            draw2DFrame(ctx: &ctx, size: size, frame: frame, phase: phase)
                        } else {
                            draw3DFrame(ctx: &ctx, size: size, frame: frame, phase: phase)
                        }
                    }
                    .contentShape(Rectangle())
                    .gesture(
                        DragGesture(minimumDistance: 2)
                            .onChanged { val in
                                if renderMode == .twoD {
                                    pan = CGSize(
                                        width: dragStartPan.width + val.translation.width,
                                        height: dragStartPan.height + val.translation.height
                                    )
                                } else {
                                    orbitYaw = dragStartYaw + Double(val.translation.width) * 0.008
                                    orbitPitch = min(1.15, max(-1.15, dragStartPitch + Double(val.translation.height) * 0.007))
                                }
                            }
                            .onEnded { _ in
                                dragStartPan = pan
                                dragStartYaw = orbitYaw
                                dragStartPitch = orbitPitch
                            }
                    )
                    .gesture(
                        MagnificationGesture()
                            .onChanged { scale in
                                zoom = min(2.6, max(0.35, pinchBaseZoom * scale))
                            }
                            .onEnded { _ in
                                pinchBaseZoom = zoom
                            }
                    )
                }

                // Floating HUD top-left
                VStack {
                    HStack {
                        HStack(spacing: 6) {
                            Text(frame.depth.rawValue)
                                .font(.system(size: 10, weight: .bold))
                                .foregroundColor(accentColor)
                            Text(frame.scopeLabel)
                                .font(.system(size: 10.5, weight: .medium))
                            Text("·")
                                .foregroundColor(.secondary)
                            Text("\(frame.nodes.count) nodes · \(frame.edges.count) edges")
                                .font(.system(size: 10))
                                .foregroundColor(.secondary)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Capsule().fill(isLight ? Color.white.opacity(0.88) : Color.black.opacity(0.62)))
                        .overlay(Capsule().strokeBorder(Color.primary.opacity(0.12), lineWidth: 1))

                        Spacer()

                        Button(action: resetCamera) {
                            Text("\(Int(zoom * 100))% · Reset")
                                .font(.system(size: 10, weight: .medium, design: .monospaced))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(Capsule().fill(isLight ? Color.white.opacity(0.85) : Color.black.opacity(0.55)))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(10)
                    Spacer()

                    if let preview = previewHighlight {
                        HStack(spacing: 6) {
                            Image(systemName: "arrow.triangle.branch")
                                .font(.system(size: 10))
                            Text("Previewing branch → \(preview.targetLabel)")
                                .font(.system(size: 10.5, weight: .semibold))
                        }
                        .foregroundColor(Color(hex: "#FACC15"))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(Capsule().fill(Color.black.opacity(0.78)))
                        .overlay(Capsule().strokeBorder(Color(hex: "#FACC15").opacity(0.7), lineWidth: 1))
                        .padding(.bottom, 12)
                    }
                }
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "point.3.connected.trianglepath.dotted")
                        .font(.system(size: 36))
                        .foregroundColor(accentColor.opacity(0.7))
                    Text("Select a journey from the left sidebar")
                        .font(.system(size: 14, weight: .semibold))
                    Text("Inspect Impacted diffs, Workspace Routes, L0 System nodes, or Saved Tours.")
                        .font(.system(size: 11.5))
                        .foregroundColor(.secondary)
                }
            }
        }
    }

    private func drawCanvasBackdrop(ctx: inout GraphicsContext, size: CGSize) {
        let base = isLight ? Color(hex: "#F5F7FB") : Color(hex: "#0A0F1A")
        ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(base))

        let gridSpacing: CGFloat = 28 * zoom
        guard gridSpacing >= 8 else { return }
        let lineColor = isLight ? Color.black.opacity(0.05) : Color.white.opacity(0.045)
        let offsetX = (pan.width.truncatingRemainder(dividingBy: gridSpacing))
        let offsetY = (pan.height.truncatingRemainder(dividingBy: gridSpacing))

        var path = Path()
        var x = offsetX
        while x < size.width {
            path.move(to: CGPoint(x: x, y: 0))
            path.addLine(to: CGPoint(x: x, y: size.height))
            x += gridSpacing
        }
        var y = offsetY
        while y < size.height {
            path.move(to: CGPoint(x: 0, y: y))
            path.addLine(to: CGPoint(x: size.width, y: y))
            y += gridSpacing
        }
        ctx.stroke(path, with: .color(lineColor), lineWidth: 0.75)
    }

    private func computeLayeredPositions(frame: JourneyFrame) -> [String: CGPoint] {
        let nodeMap = Dictionary(frame.nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var inDeg: [String: Int] = [:]
        var adj: [String: [String]] = [:]
        for n in frame.nodes { inDeg[n.id] = 0 }
        for e in frame.edges where nodeMap[e.from] != nil && nodeMap[e.to] != nil {
            adj[e.from, default: []].append(e.to)
            inDeg[e.to, default: 0] += 1
        }

        // BFS topological layer assignment
        var layer: [String: Int] = [:]
        var queue = frame.nodes.filter { $0.id == frame.startNodeId || inDeg[$0.id, default: 0] == 0 }.map(\.id)
        for q in queue { layer[q] = 0 }
        var qi = 0
        while qi < queue.count {
            let cur = queue[qi]
            qi += 1
            let nextL = (layer[cur] ?? 0) + 1
            for nb in adj[cur] ?? [] {
                if layer[nb] == nil || (nextL > (layer[nb] ?? 0) && nextL < frame.nodes.count) {
                    layer[nb] = nextL
                    queue.append(nb)
                }
            }
        }
        for n in frame.nodes where layer[n.id] == nil {
            layer[n.id] = 0
        }

        var buckets: [Int: [JourneyNode]] = [:]
        for n in frame.nodes {
            buckets[layer[n.id] ?? 0, default: []].append(n)
        }

        var pos: [String: CGPoint] = [:]
        let colW: CGFloat = 230
        let rowH: CGFloat = 104
        let sortedLayers = buckets.keys.sorted()
        let totalW = CGFloat(max(0, sortedLayers.count - 1)) * colW

        for l in sortedLayers {
            let items = (buckets[l] ?? []).sorted { a, b in
                let errA = a.role == "error" ? 1 : 0
                let errB = b.role == "error" ? 1 : 0
                if errA != errB { return errA < errB }
                return a.label < b.label
            }
            let totalH = CGFloat(max(0, items.count - 1)) * rowH
            let x = CGFloat(l) * colW - totalW / 2
            for (idx, n) in items.enumerated() {
                let y = CGFloat(idx) * rowH - totalH / 2
                pos[n.id] = CGPoint(x: x, y: y)
            }
        }
        return pos
    }

    private func draw2DFrame(ctx: inout GraphicsContext, size: CGSize, frame: JourneyFrame, phase: TimeInterval) {
        let positions = computeLayeredPositions(frame: frame)
        let center = CGPoint(x: size.width / 2 + pan.width, y: size.height / 2 + pan.height)
        let activeNodeId = frame.steps.indices.contains(frame.stepIndex) ? frame.steps[frame.stepIndex].nodeId : nil
        let visitedNodeIds = Set(frame.steps.prefix(frame.stepIndex + 1).map(\.nodeId))
        let visitedEdgeIds = Set(frame.steps.prefix(frame.stepIndex + 1).compactMap(\.viaEdgeId))
        let preview = session.flatMap { JourneyEngine.previewHighlight(for: $0) }

        func toScreen(_ pt: CGPoint) -> CGPoint {
            CGPoint(x: center.x + pt.x * zoom, y: center.y + pt.y * zoom)
        }

        // Draw edges
        for edge in frame.edges {
            guard let p0Raw = positions[edge.from], let p1Raw = positions[edge.to] else { continue }
            let p0 = toScreen(p0Raw)
            let p1 = toScreen(p1Raw)
            let isPreview = preview?.edgeId == edge.id
            let isVisited = visitedEdgeIds.contains(edge.id)
            let isOnPath = frame.edgeIds.contains(edge.id)

            let ctrlOffset = max(36 * zoom, abs(p1.x - p0.x) * 0.42)
            var path = Path()
            path.move(to: p0)
            path.addCurve(
                to: p1,
                control1: CGPoint(x: p0.x + ctrlOffset, y: p0.y),
                control2: CGPoint(x: p1.x - ctrlOffset, y: p1.y)
            )

            if isPreview {
                ctx.stroke(
                    path,
                    with: .color(Color(hex: "#FACC15")),
                    style: StrokeStyle(lineWidth: 2.8, lineCap: .round, dash: [7, 5], dashPhase: -CGFloat(phase * 28))
                )
            } else if isVisited {
                ctx.stroke(path, with: .color(accentColor.opacity(0.32)), lineWidth: 6.5)
                ctx.stroke(path, with: .color(accentColor), lineWidth: 2.2)
            } else if isOnPath {
                ctx.stroke(path, with: .color(accentColor.opacity(0.45)), style: StrokeStyle(lineWidth: 1.6, dash: [4, 4]))
            } else {
                ctx.stroke(path, with: .color(isLight ? Color.black.opacity(0.14) : Color.white.opacity(0.16)), lineWidth: 1.2)
            }

            // Active comet pulse along the latest traversed edge
            if isVisited && frame.steps.indices.contains(frame.stepIndex) && frame.steps[frame.stepIndex].viaEdgeId == edge.id {
                let t = CGFloat(phase.truncatingRemainder(dividingBy: 1.2) / 1.2)
                let cometPt = cubicPoint(p0: p0, c1: CGPoint(x: p0.x + ctrlOffset, y: p0.y), c2: CGPoint(x: p1.x - ctrlOffset, y: p1.y), p1: p1, t: t)
                let dotRect = CGRect(x: cometPt.x - 4.5, y: cometPt.y - 4.5, width: 9, height: 9)
                ctx.fill(Path(ellipseIn: dotRect), with: .color(Color.white))
                ctx.stroke(Path(ellipseIn: dotRect.insetBy(dx: -2, dy: -2)), with: .color(accentColor.opacity(0.8)), lineWidth: 2)
            }
        }

        // Draw nodes
        let cardW: CGFloat = 166 * zoom
        let cardH: CGFloat = 58 * zoom
        for node in frame.nodes {
            guard let raw = positions[node.id] else { continue }
            let pt = toScreen(raw)
            let rect = CGRect(x: pt.x - cardW / 2, y: pt.y - cardH / 2, width: cardW, height: cardH)
            let roleColor = journeyRoleColor(node.role)
            let isActive = activeNodeId == node.id
            let isVisited = visitedNodeIds.contains(node.id)
            let isPreviewTarget = preview?.targetId == node.id
            let isModified = node.diffState != nil

            let rr = RoundedRectangle(cornerRadius: 10 * zoom)
            let path = rr.path(in: rect)

            if isActive {
                ctx.stroke(rr.path(in: rect.insetBy(dx: -4, dy: -4)), with: .color(accentColor.opacity(0.55)), lineWidth: 2.5)
            } else if isPreviewTarget {
                ctx.stroke(rr.path(in: rect.insetBy(dx: -4, dy: -4)), with: .color(Color(hex: "#FACC15").opacity(0.9)), style: StrokeStyle(lineWidth: 2.2, dash: [5, 3]))
            }

            let fill = isLight ? Color.white.opacity(0.94) : Color(hex: "#141B2D").opacity(0.94)
            ctx.fill(path, with: .color(fill))

            let borderColor: Color
            if isPreviewTarget {
                borderColor = Color(hex: "#FACC15")
            } else if isActive {
                borderColor = accentColor
            } else if isModified {
                borderColor = Color(hex: "#34D399")
            } else if isVisited {
                borderColor = roleColor.opacity(0.85)
            } else {
                borderColor = roleColor.opacity(0.32)
            }
            ctx.stroke(path, with: .color(borderColor), lineWidth: isActive ? 2.0 : 1.2)

            // Top accent filament
            var topLine = Path()
            topLine.move(to: CGPoint(x: rect.minX + 10 * zoom, y: rect.minY + 1))
            topLine.addLine(to: CGPoint(x: rect.maxX - 10 * zoom, y: rect.minY + 1))
            ctx.stroke(topLine, with: .color(borderColor.opacity(0.85)), lineWidth: 2)

            // Labels
            if zoom >= 0.45 {
                let roleText = Text(node.role.uppercased() + (isModified ? " · ~MOD" : ""))
                    .font(.system(size: max(7, 8 * zoom), weight: .bold))
                    .foregroundColor(isModified ? Color(hex: "#34D399") : roleColor)
                ctx.draw(roleText, at: CGPoint(x: rect.midX, y: rect.minY + 14 * zoom), anchor: .center)

                let titleText = Text(truncate(node.label, max: 22))
                    .font(.system(size: max(8.5, 11 * zoom), weight: .semibold))
                    .foregroundColor(isLight ? Color(hex: "#0F172A") : Color.white)
                ctx.draw(titleText, at: CGPoint(x: rect.midX, y: rect.midY + 3 * zoom), anchor: .center)

                if !node.subtitle.isEmpty && zoom >= 0.72 {
                    let subText = Text(truncate(node.subtitle, max: 24))
                        .font(.system(size: 8.5 * zoom))
                        .foregroundColor(.secondary)
                    ctx.draw(subText, at: CGPoint(x: rect.midX, y: rect.maxY - 11 * zoom), anchor: .center)
                }
            }
        }
    }

    private func draw3DFrame(ctx: inout GraphicsContext, size: CGSize, frame: JourneyFrame, phase: TimeInterval) {
        let positions = computeLayeredPositions(frame: frame)
        let activeNodeId = frame.steps.indices.contains(frame.stepIndex) ? frame.steps[frame.stepIndex].nodeId : nil
        let visitedEdgeIds = Set(frame.steps.prefix(frame.stepIndex + 1).compactMap(\.viaEdgeId))
        let preview = session.flatMap { JourneyEngine.previewHighlight(for: $0) }
        let cx = size.width / 2
        let cy = size.height / 2

        let cosY = cos(orbitYaw)
        let sinY = sin(orbitYaw)
        let cosP = cos(orbitPitch)
        let sinP = sin(orbitPitch)

        func project(_ pt: CGPoint, z: Double) -> (CGPoint, CGFloat) {
            let x = Double(pt.x)
            let y = Double(pt.y)
            let rx = x * cosY + z * sinY
            let rz = -x * sinY + z * cosY
            let ry = y * cosP - rz * sinP
            let finalZ = y * sinP + rz * cosP
            let depth = 680.0 / max(180.0, 680.0 + finalZ)
            let sx = cx + CGFloat(rx * depth) * zoom
            let sy = cy + CGFloat(ry * depth) * zoom
            return (CGPoint(x: sx, y: sy), CGFloat(depth) * zoom)
        }

        // Edges in 3D space
        for edge in frame.edges {
            guard let p0Raw = positions[edge.from], let p1Raw = positions[edge.to] else { continue }
            let (p0, _) = project(p0Raw, z: 0)
            let (p1, _) = project(p1Raw, z: 0)
            let isPreview = preview?.edgeId == edge.id
            let isVisited = visitedEdgeIds.contains(edge.id)
            var path = Path()
            path.move(to: p0)
            path.addLine(to: p1)
            if isPreview {
                ctx.stroke(path, with: .color(Color(hex: "#FACC15")), style: StrokeStyle(lineWidth: 2.6, dash: [7, 4], dashPhase: -CGFloat(phase * 24)))
            } else if isVisited {
                ctx.stroke(path, with: .color(accentColor), lineWidth: 2.2)
            } else {
                ctx.stroke(path, with: .color(isLight ? Color.black.opacity(0.16) : Color.white.opacity(0.18)), lineWidth: 1.1)
            }
        }

        // Nodes sorted by depth
        let projected = frame.nodes.compactMap { node -> (JourneyNode, CGPoint, CGFloat)? in
            guard let raw = positions[node.id] else { return nil }
            let z = node.role == "error" ? 45.0 : (node.role == "decision" ? -25.0 : 0.0)
            let (pt, scale) = project(raw, z: z)
            return (node, pt, scale)
        }.sorted { $0.2 < $1.2 }

        for (node, pt, scale) in projected {
            let w = 148 * scale
            let h = 48 * scale
            let rect = CGRect(x: pt.x - w / 2, y: pt.y - h / 2, width: w, height: h)
            let isActive = activeNodeId == node.id
            let isPreviewTarget = preview?.targetId == node.id
            let color = isPreviewTarget ? Color(hex: "#FACC15") : (isActive ? accentColor : journeyRoleColor(node.role))
            let rr = RoundedRectangle(cornerRadius: 9 * scale)
            ctx.fill(rr.path(in: rect), with: .color(isLight ? Color.white.opacity(0.92) : Color(hex: "#141B2D").opacity(0.92)))
            ctx.stroke(rr.path(in: rect), with: .color(color), lineWidth: isActive ? 2.2 : 1.2)
            let title = Text(truncate(node.label, max: 20))
                .font(.system(size: max(8, 10.5 * scale), weight: .semibold))
                .foregroundColor(isLight ? Color(hex: "#0F172A") : Color.white)
            ctx.draw(title, at: pt, anchor: .center)
        }
    }

    private func cubicPoint(p0: CGPoint, c1: CGPoint, c2: CGPoint, p1: CGPoint, t: CGFloat) -> CGPoint {
        let u = 1 - t
        let x = u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x
        let y = u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y
        return CGPoint(x: x, y: y)
    }

    // MARK: - Right Findings & Data Flow Inspector

    private var rightInspector: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let session, let frame = activeFrame, let step = activeStep {
                    // Depth Call-Stack Bar
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 4) {
                            ForEach(Array(session.frames.enumerated()), id: \.offset) { idx, fr in
                                Text(fr.depth.rawValue)
                                    .font(.system(size: 9.5, weight: .bold))
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Capsule().fill(idx == session.activeFrameIndex ? accentColor.opacity(0.24) : Color.primary.opacity(0.06)))
                                    .foregroundColor(idx == session.activeFrameIndex ? accentColor : .secondary)
                                if idx < session.frames.count - 1 {
                                    Image(systemName: "chevron.right")
                                        .font(.system(size: 8))
                                        .foregroundColor(.secondary)
                                }
                            }
                            Spacer()
                            if session.activeFrameIndex > 0 {
                                Button("Pop") {
                                    self.session = JourneyEngine.popLayerFrame(session)
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                            }
                        }

                        Text(step.label)
                            .font(.system(size: 13.5, weight: .bold))
                        Text(step.caption)
                            .font(.system(size: 11.5))
                            .foregroundColor(.secondary)
                            .fixedSize(horizontal: false, vertical: true)

                        if step.drillTarget != nil || (frame.depth == .l0 && step.repoPath != nil) {
                            Button(action: drillCurrentStep) {
                                Label("Drill Deeper (Enter)", systemImage: "arrow.down.right.circle")
                                    .font(.system(size: 11, weight: .medium))
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                    }
                    .padding(10)
                    .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.04)))

                    // Jump to Modified Step button
                    if let f = findings, let modIdx = f.firstModifiedTimelineIndex {
                        Button(action: {
                            self.session = JourneyEngine.jumpToTimelineIndex(session, timelineIndex: modIdx)
                        }) {
                            HStack {
                                Image(systemName: "arrow.turn.right.down")
                                Text("Jump to Modified Step ⤵")
                                Spacer()
                                Text("+\(f.totalAddedLines) / -\(f.totalRemovedLines)")
                                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                            }
                            .font(.system(size: 11, weight: .semibold))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 7)
                            .background(RoundedRectangle(cornerRadius: 7).fill(Color(hex: "#34D399").opacity(0.16)))
                            .foregroundColor(Color(hex: "#34D399"))
                            .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Color(hex: "#34D399").opacity(0.45), lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }

                    // Numbered [1]-[9] Fork Cards with Ghost Hover Preview
                    if step.branchOptions.count > 1 {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("DECISION FORK (\(step.branchOptions.count) BRANCHES)")
                                .font(.system(size: 9.5, weight: .bold))
                                .foregroundColor(Color(hex: "#FACC15"))

                            ForEach(Array(step.branchOptions.prefix(9).enumerated()), id: \.element.edgeId) { idx, opt in
                                let isChosen = session.branchChoices[step.nodeId] == opt.edgeId
                                Button(action: {
                                    self.session = JourneyEngine.selectBranch(session, nodeId: step.nodeId, edgeId: opt.edgeId)
                                }) {
                                    HStack(spacing: 8) {
                                        Text("[\(idx + 1)]")
                                            .font(.system(size: 10, weight: .bold, design: .monospaced))
                                            .foregroundColor(Color(hex: "#FACC15"))
                                        VStack(alignment: .leading, spacing: 1) {
                                            Text(opt.targetLabel)
                                                .font(.system(size: 11, weight: .semibold))
                                                .foregroundColor(.primary)
                                                .lineLimit(1)
                                            if let eLbl = opt.edgeLabel, !eLbl.isEmpty {
                                                Text(eLbl)
                                                    .font(.system(size: 9.5))
                                                    .foregroundColor(.secondary)
                                            }
                                        }
                                        Spacer()
                                        if isChosen {
                                            Image(systemName: "checkmark.circle.fill")
                                                .foregroundColor(Color(hex: "#34D399"))
                                        }
                                    }
                                    .padding(8)
                                    .background(RoundedRectangle(cornerRadius: 6).fill(isChosen ? Color(hex: "#34D399").opacity(0.14) : Color(hex: "#FACC15").opacity(0.08)))
                                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(isChosen ? Color(hex: "#34D399").opacity(0.5) : Color(hex: "#FACC15").opacity(0.3), lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                                .onHover { hovering in
                                    if let cur = self.session {
                                        self.session = JourneyEngine.setPreviewBranch(cur, edgeId: hovering ? opt.edgeId : nil)
                                    }
                                }
                            }
                        }
                    }

                    // Sample Inputs with Valid / Empty Presets
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("SAMPLE INPUTS")
                                .font(.system(size: 9.5, weight: .bold))
                                .foregroundColor(.secondary)
                            Spacer()
                            Button(inputsExpanded ? "Hide" : "Edit") {
                                inputsExpanded.toggle()
                            }
                            .buttonStyle(.plain)
                            .font(.system(size: 10, weight: .medium))
                            .foregroundColor(accentColor)
                        }

                        HStack(spacing: 6) {
                            Button("Valid Sample") {
                                applyInputPreset(variant: "valid")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)

                            Button("Empty / Invalid") {
                                applyInputPreset(variant: "empty")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }

                        if inputsExpanded {
                            let keys = paramDrafts.keys.sorted()
                            if keys.isEmpty {
                                Text("No typed parameters detected for this handler.")
                                    .font(.system(size: 10.5))
                                    .foregroundColor(.secondary)
                            } else {
                                ForEach(keys, id: \.self) { k in
                                    HStack(spacing: 6) {
                                        Text(k)
                                            .font(.system(size: 10, design: .monospaced))
                                            .foregroundColor(.secondary)
                                            .frame(width: 82, alignment: .leading)
                                        TextField("", text: Binding(
                                            get: { paramDrafts[k] ?? "" },
                                            set: { paramDrafts[k] = $0 }
                                        ))
                                        .textFieldStyle(.roundedBorder)
                                        .font(.system(size: 10.5, design: .monospaced))
                                    }
                                }
                                Button("Apply Inputs") {
                                    applyDraftInputs()
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(accentColor)
                                .controlSize(.small)
                            }
                        }
                    }
                    .padding(10)
                    .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.04)))

                    // Inline Git diff hunk viewer for active modified node
                    if let nodeObj = frame.nodes.first(where: { $0.id == step.nodeId }),
                       let patch = nodeObj.diffPatch, !patch.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("MODIFIED DIFF HUNK")
                                .font(.system(size: 9.5, weight: .bold))
                                .foregroundColor(Color(hex: "#34D399"))
                            ScrollView(.horizontal, showsIndicators: true) {
                                Text(patch)
                                    .font(.system(size: 9.5, design: .monospaced))
                                    .foregroundColor(.primary.opacity(0.9))
                                    .textSelection(.enabled)
                                    .padding(8)
                            }
                            .background(RoundedRectangle(cornerRadius: 6).fill(Color.black.opacity(isLight ? 0.06 : 0.45)))
                        }
                    }

                    // Tech Badges for active step
                    let detectedTech = TechGlossary.detectTechnologies(
                        text: "\(step.label) \(step.subtitle) \(step.role)",
                        zone: step.zone.flatMap { ExecutionZone(rawValue: $0) },
                        limit: 4
                    )
                    if !detectedTech.isEmpty {
                        TechBadgeRow(entries: detectedTech, compact: true)
                    }

                    // Findings Summary
                    if let f = findings {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("JOURNEY FINDINGS")
                                .font(.system(size: 9.5, weight: .bold))
                                .foregroundColor(.secondary)

                            findingMetricRow(label: "Outcome", value: f.terminalOutcome.uppercased(), color: f.terminalOutcome == "error" ? Color(hex: "#F43F5E") : (f.terminalOutcome == "completed" ? Color(hex: "#34D399") : .secondary))
                            findingMetricRow(label: "Guards Evaluated", value: "\(f.guardsEvaluated)", color: Color(hex: "#FACC15"))
                            findingMetricRow(label: "Modified Steps", value: "\(f.modifiedStepCount) (+\(f.totalAddedLines)/-\(f.totalRemovedLines))", color: Color(hex: "#34D399"))

                            if !f.zonesCrossed.isEmpty {
                                Text("Trust Zones: \(f.zonesCrossed.joined(separator: " → "))")
                                    .font(.system(size: 10.5))
                                    .foregroundColor(.secondary)
                            }
                            if !f.bindingsTouched.isEmpty {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text("Bindings Touched")
                                        .font(.system(size: 10, weight: .semibold))
                                        .foregroundColor(.secondary)
                                    Text(f.bindingsTouched.joined(separator: ", "))
                                        .font(.system(size: 10, design: .monospaced))
                                        .foregroundColor(accentColor)
                                }
                            }
                            if !f.downstreamBindingsAfterEdit.isEmpty {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text("Mutated Downstream of Diff")
                                        .font(.system(size: 10, weight: .semibold))
                                        .foregroundColor(Color(hex: "#FACC15"))
                                    Text(f.downstreamBindingsAfterEdit.joined(separator: ", "))
                                        .font(.system(size: 10, design: .monospaced))
                                        .foregroundColor(Color(hex: "#FACC15"))
                                }
                            }
                        }
                        .padding(10)
                        .background(RoundedRectangle(cornerRadius: 8).fill(Color.primary.opacity(0.04)))
                    }
                } else {
                    Text("No active journey selected.")
                        .font(.system(size: 11.5))
                        .foregroundColor(.secondary)
                        .padding(.top, 20)
                }
            }
            .padding(10)
        }
        .background(isLight ? Color(hex: "#EEF2F7").opacity(0.7) : Color(hex: "#0D121E").opacity(0.92))
    }

    private func findingMetricRow(label: String, value: String, color: Color) -> some View {
        HStack {
            Text(label)
                .font(.system(size: 10.5))
                .foregroundColor(.secondary)
            Spacer()
            Text(value)
                .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                .foregroundColor(color)
        }
    }

    // MARK: - Bottom Timeline Stepper Rail

    private var bottomTimelineRail: some View {
        let tl = timelineData
        return ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(tl.items) { item in
                        Button(action: {
                            if let s = session {
                                session = JourneyEngine.jumpToTimelineIndex(s, timelineIndex: item.timelineIndex)
                            }
                        }) {
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 4) {
                                    Text(item.depth.rawValue)
                                        .font(.system(size: 8.5, weight: .bold))
                                        .foregroundColor(item.isCurrent ? accentColor : .secondary)
                                    if item.isModified {
                                        Circle()
                                            .fill(Color(hex: "#34D399"))
                                            .frame(width: 5, height: 5)
                                    }
                                    if item.hasFork {
                                        Image(systemName: "arrow.triangle.branch")
                                            .font(.system(size: 8))
                                            .foregroundColor(Color(hex: "#FACC15"))
                                    }
                                }
                                Text(item.label)
                                    .font(.system(size: 10.5, weight: item.isCurrent ? .bold : .medium))
                                    .foregroundColor(item.isCurrent ? .primary : (item.isVisited ? .primary.opacity(0.82) : .secondary))
                                    .lineLimit(1)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 7)
                            .frame(minWidth: 104, alignment: .leading)
                            .background(
                                RoundedRectangle(cornerRadius: 7)
                                    .fill(item.isCurrent ? accentColor.opacity(0.22) : (item.isVisited ? Color.primary.opacity(0.06) : Color.primary.opacity(0.025)))
                            )
                            .overlay(
                                RoundedRectangle(cornerRadius: 7)
                                    .strokeBorder(item.isCurrent ? accentColor : (item.isModified ? Color(hex: "#34D399").opacity(0.5) : Color.primary.opacity(0.09)), lineWidth: item.isCurrent ? 1.5 : 1)
                            )
                        }
                        .buttonStyle(.plain)
                        .id(item.timelineIndex)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 12)
            }
            .onChange(of: tl.currentIndex) { idx in
                withAnimation(.easeInOut(duration: 0.2)) {
                    proxy.scrollTo(idx, anchor: .center)
                }
            }
        }
        .background(isLight ? Color.white.opacity(0.9) : Color(hex: "#0F1522").opacity(0.96))
    }

    // MARK: - Filtered Data

    private var filteredImpacted: [ImpactedJourneySummary] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return impactedJourneys }
        return impactedJourneys.filter {
            $0.title.lowercased().contains(q) || $0.elementName.lowercased().contains(q) || $0.triggerKind.lowercased().contains(q)
        }
    }

    private var groupedEndpoints: [(kind: String, items: [WorkspaceEndpointEntry])] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let filtered = endpoints.filter {
            q.isEmpty || $0.handlerName.lowercased().contains(q) || $0.elementName.lowercased().contains(q) || $0.triggerKind.lowercased().contains(q)
        }
        let dict = Dictionary(grouping: filtered, by: { $0.triggerKind.lowercased() })
        return dict.keys.sorted().map { k in (kind: k, items: dict[k] ?? []) }
    }

    // MARK: - Actions & Async Loading

    private func loadAllData() {
        let roots = effectiveRoots
        guard !roots.isEmpty else { return }

        endpointsLoading = true
        let savedRoot = payload.repoPath ?? roots[0]
        Task.detached(priority: .userInitiated) {
            let list = LogicFlowExtractor.listWorkspaceEndpoints(projectPaths: roots)
            let saved = JourneyEngine.listSavedJourneys(repoURL: URL(fileURLWithPath: savedRoot))
            await MainActor.run {
                self.endpoints = list
                self.savedJourneys = saved
                self.endpointsLoading = false
                self.autoLaunchIfNeeded()
            }
        }

        loadImpactedJourneys()
    }

    private func loadImpactedJourneys() {
        let roots = effectiveRoots
        guard !roots.isEmpty else { return }
        let scope = diffScope.rawValue
        impactedLoading = true
        Task.detached(priority: .userInitiated) {
            let list = LogicFlowExtractor.listImpactedJourneys(projectPaths: roots, diffScope: scope)
            await MainActor.run {
                self.impactedJourneys = list
                self.impactedLoading = false
                if !list.isEmpty && self.payload.initialTab == nil && self.payload.entryHandlerId == nil && self.payload.entryNodeId == nil {
                    self.leftTab = .impacted
                }
            }
        }
    }

    private func autoLaunchIfNeeded() {
        guard !autoLaunched, session == nil else { return }
        if let handlerId = payload.entryHandlerId,
           let match = endpoints.first(where: { $0.handlerId == handlerId }) {
            autoLaunched = true
            launchEndpoint(match)
            return
        }
        if let entryNodeId = payload.entryNodeId, payload.initialTab == nil {
            let low = entryNodeId.lowercased()
            let graph = systemGraph
            let matchedSys = graph.nodes.first(where: { $0.id.lowercased() == low })
                ?? (low.contains("user") || low.contains("client")
                    ? graph.nodes.first(where: { $0.id == "users" })
                    : graph.nodes.first(where: { $0.role == "service" && (low.contains($0.label.lowercased()) || $0.label.lowercased().contains(low)) }))
            if let matchedSys {
                autoLaunched = true
                leftTab = .system
                launchSystemNode(matchedSys.id)
                return
            }
        }
        if let repoPath = payload.repoPath,
           let match = endpoints.first(where: { $0.repoPath == repoPath }) {
            autoLaunched = true
            launchEndpoint(match)
        } else if let first = endpoints.first {
            autoLaunched = true
            launchEndpoint(first)
        }
    }

    private func launchSystemNode(_ nodeId: String) {
        activeImpactedId = nil
        let g = systemGraph
        session = JourneyEngine.startFromSystemNode(nodes: g.nodes, edges: g.edges, startNodeId: nodeId)
        resetCamera()
    }

    private func launchEndpoint(
        _ ep: WorkspaceEndpointEntry,
        title: String? = nil,
        modifiedNodes: [ModifiedLogicNodeHit] = [],
        precomputedBranchChoices: [String: String] = [:],
        autoResolveMode: JourneyAutoResolveMode = .inputsHappy,
        impactedId: String? = nil
    ) {
        activeImpactedId = impactedId
        loadingLayer = "Opening \(ep.elementName) › \(ep.handlerName)…"
        let sysGraph = systemGraph
        let cachedInternals = internalsCache[ep.repoPath]
        let logicKey = "\(ep.repoPath)::\(ep.handlerId)"
        let cachedLogic = logicCache[logicKey]

        Task.detached(priority: .userInitiated) {
            let repoURL = URL(fileURLWithPath: ep.repoPath)
            let internals = cachedInternals ?? LogicFlowExtractor.extractElementInternals(at: repoURL, elementName: ep.elementName, scopePath: nil)
            let logic = cachedLogic ?? (try? LogicFlowExtractor.extractHandlerLogicFlow(at: repoURL, elementName: ep.elementName, handlerId: ep.handlerId))
            await MainActor.run {
                self.internalsCache[ep.repoPath] = internals
                if let logic {
                    self.logicCache[logicKey] = logic
                    self.paramDrafts = Dictionary(logic.params.map { ($0.name, $0.defaultSample) }, uniquingKeysWith: { first, _ in first })
                    self.session = JourneyEngine.startFromEndpoint(
                        endpoint: ep,
                        systemNodes: sysGraph.nodes,
                        systemEdges: sysGraph.edges,
                        internals: internals,
                        logic: logic,
                        title: title,
                        modifiedNodes: modifiedNodes,
                        precomputedBranchChoices: precomputedBranchChoices,
                        autoResolveMode: autoResolveMode
                    )
                    self.resetCamera()
                } else {
                    self.showToast("No logic flow found for \(ep.handlerName)")
                }
                self.loadingLayer = nil
            }
        }
    }

    private func launchImpacted(_ imp: ImpactedJourneySummary) {
        let ep = WorkspaceEndpointEntry(
            repoPath: imp.repoPath,
            repoName: URL(fileURLWithPath: imp.repoPath).lastPathComponent,
            elementName: imp.elementName,
            handlerId: imp.handlerId,
            handlerName: imp.title,
            triggerKind: imp.triggerKind,
            filePath: imp.changedFiles.first ?? "",
            lineStart: 1,
            zone: imp.zone,
            summary: "\(imp.changedFiles.count) modified file(s)"
        )
        launchEndpoint(
            ep,
            title: imp.title,
            modifiedNodes: imp.modifiedNodes,
            precomputedBranchChoices: imp.precomputedBranchChoices,
            autoResolveMode: .targetModified,
            impactedId: imp.id
        )
    }

    private func launchSavedJourney(_ sj: SavedJourneySummary) {
        if let handlerId = sj.entryHandlerId,
           let matched = endpoints.first(where: { $0.handlerId == handlerId }) {
            launchEndpoint(matched, title: sj.title)
            return
        }
        let parsed = JourneyEngine.parseSavedJourneySteps(from: sj.bodyMarkdown)
        guard !parsed.isEmpty else {
            showToast("Saved journey \"\(sj.title)\" has no steps.")
            return
        }
        let nodes = parsed.enumerated().map { idx, st in
            JourneyNode(
                id: st.node.isEmpty ? "step_\(idx)" : st.node,
                label: st.node.isEmpty ? "Step \(idx + 1)" : st.node,
                subtitle: st.depth.rawValue,
                role: st.depth == .l0 ? "service" : (st.depth == .l1 ? "trigger" : "step"),
                drillTarget: st.handler
            )
        }
        let edges = (0..<max(0, parsed.count - 1)).map { idx in
            JourneyEdge(id: "sj_\(idx)", from: nodes[idx].id, to: nodes[idx + 1].id, label: parsed[idx].via)
        }
        session = JourneyEngine.createSession(
            nodes: nodes,
            edges: edges,
            startNodeId: nodes[0].id,
            id: sj.id,
            title: sj.title,
            depth: parsed[0].depth,
            scopeLabel: "Saved Tour",
            repoPath: sj.repoPath,
            autoPlay: false
        )
        resetCamera()
    }

    private func drillCurrentStep() {
        guard let cur = session, let frame = activeFrame, let step = activeStep else { return }
        if frame.depth == .l0, let repoPath = step.repoPath {
            loadingLayer = "Inspecting \(step.label)…"
            Task.detached(priority: .userInitiated) {
                let internals = LogicFlowExtractor.extractElementInternals(at: URL(fileURLWithPath: repoPath), elementName: step.label, scopePath: step.scopePath)
                let g = JourneyEngine.internalsToGraph(internals)
                await MainActor.run {
                    if let start = g.nodes.first(where: { $0.role == "trigger" })?.id ?? g.nodes.first?.id {
                        self.session = JourneyEngine.pushLayerFrame(cur, depth: .l1, scopeLabel: step.label, nodes: g.nodes, edges: g.edges, startNodeId: start, repoPath: repoPath, elementName: step.label, status: .paused)
                        self.resetCamera()
                    }
                    self.loadingLayer = nil
                }
            }
            return
        }
        if let target = step.drillTarget, let repoPath = frame.repoPath, let elem = frame.elementName {
            loadingLayer = "Loading \(step.label) logic…"
            Task.detached(priority: .userInitiated) {
                let logic = try? LogicFlowExtractor.extractHandlerLogicFlow(at: URL(fileURLWithPath: repoPath), elementName: elem, handlerId: target)
                await MainActor.run {
                    if let logic {
                        let g = JourneyEngine.logicToGraph(logic)
                        if let start = g.nodes.first(where: { $0.role == "trigger" })?.id ?? g.nodes.first?.id {
                            self.session = JourneyEngine.pushLayerFrame(cur, depth: .l2, scopeLabel: step.label, nodes: g.nodes, edges: g.edges, startNodeId: start, repoPath: repoPath, elementName: elem, handlerId: target, status: .paused)
                            self.resetCamera()
                        }
                    }
                    self.loadingLayer = nil
                }
            }
        }
    }

    private func saveCurrentJourney() {
        guard let session else { return }
        guard let targetRoot = payload.repoPath ?? effectiveRoots.first else {
            showToast("No repository available to save this journey.")
            return
        }
        let repoURL = URL(fileURLWithPath: targetRoot)
        do {
            let saved = try JourneyEngine.saveJourneyDoc(repoURL: repoURL, title: session.title, session: session)
            showToast("Saved to \(saved.relPath)")
            savedJourneys = JourneyEngine.listSavedJourneys(repoURL: repoURL)
        } catch {
            showToast("Save failed: \(error.localizedDescription)")
        }
    }

    private func applyInputPreset(variant: String) {
        guard var cur = session else { return }
        if let frame = activeFrame, let hId = frame.handlerId, let rPath = frame.repoPath,
           let logic = logicCache["\(rPath)::\(hId)"] {
            let vals = JourneyEngine.buildSampleInputs(params: logic.params, variant: variant)
            cur.sampleInputs = vals
            paramDrafts = Dictionary(vals.map { ($0.key, $0.value.displayString) }, uniquingKeysWith: { first, _ in first })
            session = cur
            showToast(variant == "valid" ? "Applied Valid Sample inputs" : "Applied Empty / Invalid inputs")
        } else {
            var nextInputs: [String: JourneyValue] = [:]
            for k in paramDrafts.keys {
                nextInputs[k] = variant == "valid" ? .string("sample") : .string("")
            }
            cur.sampleInputs = nextInputs
            paramDrafts = Dictionary(nextInputs.map { ($0.key, $0.value.displayString) }, uniquingKeysWith: { first, _ in first })
            session = cur
        }
    }

    private func applyDraftInputs() {
        guard var cur = session else { return }
        var parsed: [String: JourneyValue] = [:]
        for (k, raw) in paramDrafts where !k.trimmingCharacters(in: .whitespaces).isEmpty {
            parsed[k] = JourneyEngine.parseInputValue(raw)
        }
        cur.sampleInputs = parsed
        session = cur
        inputsExpanded = false
        showToast("Applied custom sample inputs.")
    }

    private func togglePlay() {
        guard var cur = session else { return }
        if cur.status == .playing {
            cur.status = .paused
        } else if cur.status == .completed {
            cur = JourneyEngine.jumpToTimelineIndex(cur, timelineIndex: 0)
            cur.status = .playing
            lastAutoStepAt = Date()
        } else {
            cur.status = .playing
            lastAutoStepAt = Date()
        }
        session = cur
    }

    private func stepNext() {
        if let cur = session {
            session = JourneyEngine.stepForward(cur, allowForkAutoAdvance: false)
        }
    }

    private func stepPrev() {
        if let cur = session {
            session = JourneyEngine.stepBackward(cur)
        }
    }

    private func resetPlayback() {
        if let cur = session {
            session = JourneyEngine.jumpToTimelineIndex(cur, timelineIndex: 0)
        }
    }

    private func resetCamera() {
        pan = .zero
        dragStartPan = .zero
        zoom = 1.0
        pinchBaseZoom = 1.0
        orbitYaw = -0.35
        orbitPitch = 0.28
        dragStartYaw = -0.35
        dragStartPitch = 0.28
    }

    private func showToast(_ msg: String) {
        withAnimation(.easeInOut(duration: 0.2)) {
            toastMessage = msg
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.8) {
            if toastMessage == msg {
                withAnimation(.easeInOut(duration: 0.2)) {
                    toastMessage = nil
                }
            }
        }
    }

    private func installKeyMonitor() {
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
            guard let chars = event.charactersIgnoringModifiers else { return event }
            if searchFocused {
                if event.keyCode == 53 { // Esc
                    searchFocused = false
                    return nil
                }
                return event
            }
            // Allow Cmd/Ctrl shortcuts through
            if event.modifierFlags.contains(.command) || event.modifierFlags.contains(.control) {
                return event
            }
            switch event.keyCode {
            case 49: // Space
                togglePlay()
                return nil
            case 123: // Left arrow
                stepPrev()
                return nil
            case 124: // Right arrow
                stepNext()
                return nil
            case 36: // Enter
                drillCurrentStep()
                return nil
            case 51: // Backspace
                if let s = session { session = JourneyEngine.popLayerFrame(s) }
                return nil
            default:
                break
            }
            let lower = chars.lowercased()
            if lower == "/" {
                searchFocused = true
                return nil
            } else if lower == "h" {
                stepPrev()
                return nil
            } else if lower == "l" {
                stepNext()
                return nil
            } else if lower == "f" {
                resetCamera()
                return nil
            } else if let digit = Int(lower), digit >= 1, digit <= 9,
                      let cur = session,
                      let step = JourneyEngine.activeStep(in: cur),
                      step.branchOptions.indices.contains(digit - 1) {
                let opt = step.branchOptions[digit - 1]
                session = JourneyEngine.selectBranch(cur, nodeId: step.nodeId, edgeId: opt.edgeId)
                return nil
            }
            return event
        }
    }

    private func truncate(_ s: String, max len: Int) -> String {
        guard s.count > len else { return s }
        return String(s.prefix(len - 1)) + "…"
    }
}

// MARK: - Compact Reusable Inline Journey Dock

struct SystemJourneyDockView: View {
    @EnvironmentObject var store: ObservatoryStore
    @Environment(\.openWindow) private var openWindow

    let nodes: [JourneyNode]
    let edges: [JourneyEdge]
    let repoPath: String?
    var onActiveNodeChange: ((String?) -> Void)?

    @State private var selectedEntryId: String = ""
    @State private var autoLayers: Bool = true
    @State private var session: JourneySession?

    private var accentColor: Color {
        Color(hex: store.appearance.accentHex)
    }

    private var entries: [JourneyNode] {
        JourneyEngine.inferJourneyEntryNodes(nodes: nodes, edges: edges)
    }

    private var activeStep: JourneyStep? {
        session.flatMap { JourneyEngine.activeStep(in: $0) }
    }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "point.topleft.down.to.point.bottomright.curvepath")
                .font(.system(size: 12, weight: .semibold))
                .foregroundColor(accentColor)

            Picker("Entry", selection: $selectedEntryId) {
                ForEach(entries) { e in
                    Text(e.label).tag(e.id)
                }
            }
            .pickerStyle(.menu)
            .frame(maxWidth: 165)
            .onChange(of: selectedEntryId) { newId in
                guard !newId.isEmpty else { return }
                let s = JourneyEngine.startFromSystemNode(nodes: nodes, edges: edges, startNodeId: newId)
                session = s
                onActiveNodeChange?(s.flatMap { JourneyEngine.activeStep(in: $0)?.nodeId })
            }

            Toggle("L0→L2 Auto", isOn: $autoLayers)
                .toggleStyle(.checkbox)
                .font(.system(size: 10.5))

            HStack(spacing: 3) {
                Button(action: {
                    guard let s = session else { return }
                    let next = JourneyEngine.stepBackward(s)
                    session = next
                    onActiveNodeChange?(JourneyEngine.activeStep(in: next)?.nodeId)
                }) {
                    Image(systemName: "chevron.left").font(.system(size: 10))
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
                .disabled(session == nil)

                Button(action: {
                    guard let s = session else {
                        if let first = entries.first {
                            selectedEntryId = first.id
                            let started = JourneyEngine.startFromSystemNode(nodes: nodes, edges: edges, startNodeId: first.id)
                            session = started
                            onActiveNodeChange?(started.flatMap { JourneyEngine.activeStep(in: $0)?.nodeId })
                        }
                        return
                    }
                    let next = JourneyEngine.stepForward(s, allowForkAutoAdvance: autoLayers)
                    session = next
                    onActiveNodeChange?(JourneyEngine.activeStep(in: next)?.nodeId)
                }) {
                    Image(systemName: "chevron.right").font(.system(size: 10))
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
            }

            Text(activeStep?.caption ?? "Pick an entry node to trace a request journey.")
                .font(.system(size: 11))
                .foregroundColor(.secondary)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)

            Button(action: {
                openWindow(value: DetachedJourneyPayload(
                    repoPath: repoPath ?? store.activeRepo,
                    entryNodeId: activeStep?.nodeId ?? (selectedEntryId.isEmpty ? nil : selectedEntryId),
                    entryHandlerId: activeStep?.drillTarget
                ))
            }) {
                Text("Journey Studio ↗")
                    .font(.system(size: 10.5, weight: .semibold))
            }
            .buttonStyle(.borderedProminent)
            .tint(accentColor)
            .controlSize(.small)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(.ultraThinMaterial)
        .overlay(alignment: .top) {
            Divider().opacity(0.35)
        }
        .onAppear {
            if selectedEntryId.isEmpty, let first = entries.first {
                selectedEntryId = first.id
            }
        }
    }
}
