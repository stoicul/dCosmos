import AppKit
import dCosmosCore
import SwiftUI

struct ObservatoryView: View {
    @EnvironmentObject var store: ObservatoryStore
    @Environment(\.openWindow) private var openWindow

    private let railLenses: [(id: DiagramLens, label: String, icon: String)] = [
        (.c4Container, "C4", "square.stack.3d.up"),
        (.sequence, "Sequence", "bolt.horizontal"),
        (.entityRelation, "ER", "cylinder.split.1x2"),
        (.stateMachine, "State", "arrow.triangle.2.circlepath"),
        (.dataflow, "Flow", "point.topleft.down.curvedto.point.bottomright.up"),
    ]

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex

        ZStack {
            VisualEffectBackground(effect: store.settings.backdropEffect)
            Color(hex: theme.bgHex)
                .opacity(store.appearance.surfaceOpacity)

            VStack(spacing: 0) {
                if !store.zenZoom {
                    headerBar(theme: theme, accent: accent)
                    radarBar(theme: theme, accent: accent)
                }

                HStack(spacing: 0) {
                    if !store.zenZoom {
                        lensRail(theme: theme, accent: accent)
                    }
                    if !store.zenZoom && store.sidebarOpen {
                        ProjectsSidebarView()
                        Divider()
                    }
                    mainSurfaceArea(theme: theme, accent: accent)
                    if !store.zenZoom && store.inspectorOpen {
                        Divider()
                        DocsInspectorView()
                    }
                }

                if !store.zenZoom && store.debugConsoleOpen {
                    DebugConsoleView()
                }
                if !store.zenZoom {
                    statusBar(theme: theme, accent: accent)
                }
            }

            if store.settings.ambientEffect == .snowfall {
                AmbientSnowfallView(intensity: store.appearance.ambientEffectIntensity)
            }

            if let toast = store.toast {
                VStack {
                    Spacer()
                    if let rel = store.updateStatus.availableRelease, toast.contains("Update v") {
                        Button(action: {
                            Task { await store.installAvailableUpdate() }
                        }) {
                            HStack(spacing: 6) {
                                Image(systemName: "arrow.down.circle.fill")
                                    .foregroundColor(Color(hex: "#FBBF24"))
                                Text("Update v\(rel.version) ready — Click to Install & Restart")
                                    .font(.caption.bold())
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Color(hex: theme.elevatedHex))
                            .foregroundColor(Color(hex: theme.textPrimaryHex))
                            .cornerRadius(9)
                            .overlay(RoundedRectangle(cornerRadius: 9).stroke(Color(hex: "#F59E0B").opacity(0.65), lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                        .padding(.bottom, 34)
                    } else {
                        Text(toast)
                            .font(.caption.bold())
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Color(hex: theme.elevatedHex))
                            .foregroundColor(Color(hex: theme.textPrimaryHex))
                            .cornerRadius(9)
                            .overlay(RoundedRectangle(cornerRadius: 9).stroke(Color(hex: accent).opacity(0.6), lineWidth: 1))
                            .padding(.bottom, 34)
                    }
                }
                .transition(.opacity)
            }
        }
        .sheet(isPresented: $store.commandPaletteOpen) { CommandPaletteView().environmentObject(store) }
        .sheet(isPresented: $store.settingsOpen) { SettingsView().environmentObject(store) }
        .sheet(isPresented: $store.addProjectOpen) { AddProjectView().environmentObject(store) }
        .sheet(isPresented: $store.doctorOpen) { DocsDoctorView().environmentObject(store) }
        .sheet(isPresented: $store.ciHooksOpen) { CiHooksView().environmentObject(store) }
        .onAppear {
            if store.activeRepo == nil && store.workspaces.isEmpty {
                store.bootstrap()
            }
        }
    }

    // MARK: - Header Bar

    private func headerBar(theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 8) {
            if !store.sidebarOpen {
                Button(action: { store.sidebarOpen = true }) {
                    Image(systemName: "sidebar.left")
                }
                .buttonStyle(.plain)
                .help("Expand Workspaces (⌘B)")
            }

            BrandLogoView(size: 24)
            Text("dCosmos")
                .font(.headline)
                .foregroundColor(Color(hex: theme.textPrimaryHex))

            Button(action: { store.goBack() }) {
                Image(systemName: "chevron.left")
            }
            .buttonStyle(.plain)
            .disabled(store.navHistory.isEmpty)
            .help("Back (⌥←)")

            // Open Project Tabs
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(store.openTabs, id: \.self) { tabPath in
                        let name = URL(fileURLWithPath: tabPath).lastPathComponent
                        let active = store.activeRepo.map { normalizeProjectPathKey($0) == normalizeProjectPathKey(tabPath) } ?? false
                        HStack(spacing: 4) {
                            Button(name) { store.openRepo(tabPath) }
                                .buttonStyle(.plain)
                                .font(.caption)
                            Button(action: { store.closeTab(tabPath) }) {
                                Image(systemName: "xmark")
                                    .font(.system(size: 8.5))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(active ? Color(hex: accent).opacity(0.22) : Color(hex: theme.elevatedHex))
                        .cornerRadius(6)
                    }
                }
            }

            Spacer()

            UpdateBadgePill(store: store, theme: theme, accentHex: accent)

            if store.workspaceSurface == .project {
                Picker("", selection: $store.viewMode) {
                    Text("Code").tag(WorkspaceViewMode.code)
                    Text("Split").tag(WorkspaceViewMode.split)
                    Text("Docs").tag(WorkspaceViewMode.docs)
                }
                .pickerStyle(.segmented)
                .frame(width: 155)

                Button(action: { store.addSplitPane() }) {
                    Image(systemName: "rectangle.split.2x1")
                }
                .buttonStyle(.plain)
                .help("Add Split Blueprint Pane")

                if let repo = store.activeRepo {
                    Button(action: {
                        openWindow(value: DetachedCanvasPayload(repoPath: repo, lens: store.lens, scope: store.scope))
                    }) {
                        Image(systemName: "arrow.up.forward.square")
                    }
                    .buttonStyle(.plain)
                    .help("Pop Out Canvas Window")
                }
            }

            Button(action: { store.commandPaletteOpen = true }) {
                Label("Search", systemImage: "command")
                    .font(.caption)
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Omni-Search & Command Palette (⌘K)")

            Button(action: { store.doctorOpen = true }) {
                Image(systemName: "stethoscope")
            }
            .buttonStyle(.plain)
            .help("Docs Doctor")

            Button(action: { store.ciHooksOpen = true }) {
                Image(systemName: "gearshape.2")
            }
            .buttonStyle(.plain)
            .help("Git Hooks & CI/CD")

            Button(action: { store.debugConsoleOpen.toggle() }) {
                Image(systemName: "terminal")
            }
            .buttonStyle(.plain)
            .help("Toggle Debug Console")

            Button(action: { store.inspectorOpen.toggle() }) {
                Image(systemName: "sidebar.right")
            }
            .buttonStyle(.plain)
            .help("Toggle Docs & Mermaid Studio")

            Button(action: { store.zenZoom.toggle() }) {
                Image(systemName: "arrow.up.left.and.arrow.down.right")
            }
            .buttonStyle(.plain)
            .help("Zen Zoom (⌘⇧Z)")

            Button(action: {
                store.settingsInitialTab = .appearance
                store.settingsOpen = true
            }) {
                Image(systemName: "gearshape")
            }
            .buttonStyle(.plain)
            .help("Settings & Themes (⌘,)")
        }
        .padding(.horizontal, 12)
        .frame(height: 44)
        .background(Color(hex: theme.panelHex).opacity(0.92))
    }

    // MARK: - Agent Radar Bar

    private func radarBar(theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "waveform.path.ecg")
                .foregroundColor(Color(hex: theme.goldHex))
            Text("Agent Radar")
                .font(.caption.bold())
                .foregroundColor(Color(hex: theme.textPrimaryHex))
            if store.agents.isEmpty {
                Text("Idle — zero active file mutations")
                    .font(.caption)
                    .foregroundColor(Color(hex: theme.textMutedHex))
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(store.agents) { a in
                            Text("\(a.label) · \(a.declaredIntent ?? "")")
                                .font(.caption2)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color(hex: theme.goldHex).opacity(0.18))
                                .foregroundColor(Color(hex: theme.goldHex))
                                .clipShape(Capsule())
                        }
                    }
                }
            }
            Spacer()
            Button(store.followLiveChanges ? "Follow: ON" : "Follow") {
                store.followLiveChanges.toggle()
            }
            .buttonStyle(.bordered)
            .controlSize(.mini)
            if store.workspaceSurface == .project {
                Button(store.blastMode ? "Blast: ON" : "Blast") {
                    store.toggleBlastMode()
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)

                Button(store.showPorts ? "Ports: ON" : "Ports") {
                    store.toggleShowPorts()
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)
            }
            Button(action: { store.refreshActiveRepo() }) {
                Image(systemName: "arrow.clockwise")
                    .font(.caption2)
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 12)
        .frame(height: 30)
        .background(Color.black.opacity(theme.isLight ? 0.06 : 0.24))
    }

    // MARK: - Left Lens Rail

    private func lensRail(theme: CosmosTheme, accent: String) -> some View {
        VStack(spacing: 8) {
            Button(action: { store.workspaceSurface = .system }) {
                VStack(spacing: 3) {
                    Image(systemName: "network")
                        .font(.system(size: 14))
                    Text("System")
                        .font(.system(size: 9.5, weight: .semibold))
                }
                .frame(width: 54, height: 46)
                .background(store.workspaceSurface == .system ? Color(hex: accent).opacity(0.24) : Color.clear)
                .foregroundColor(store.workspaceSurface == .system ? Color(hex: accent) : Color(hex: theme.textSecondaryHex))
                .cornerRadius(8)
            }
            .buttonStyle(.plain)
            .help("System Architecture & Logic Flow")

            Divider().frame(width: 36)

            ForEach(railLenses, id: \.id) { item in
                let isActive = store.workspaceSurface == .project &&
                    (store.lens == item.id || (item.id == .c4Container && store.lens.rawValue.hasPrefix("c4")))
                Button(action: { store.setLens(item.id) }) {
                    VStack(spacing: 3) {
                        Image(systemName: item.icon)
                            .font(.system(size: 14))
                        Text(item.label)
                            .font(.system(size: 9.5, weight: .medium))
                    }
                    .frame(width: 54, height: 44)
                    .background(isActive ? Color(hex: accent).opacity(0.24) : Color.clear)
                    .foregroundColor(isActive ? Color(hex: accent) : Color(hex: theme.textSecondaryHex))
                    .cornerRadius(8)
                }
                .buttonStyle(.plain)
            }

            Spacer()
        }
        .padding(.vertical, 10)
        .frame(width: 62)
        .background(Color(hex: theme.panelHex).opacity(0.95))
    }

    // MARK: - Main Canvas / System / Split Area

    @ViewBuilder
    private func mainSurfaceArea(theme: CosmosTheme, accent: String) -> some View {
        if store.workspaceSurface == .system {
            SystemArchitectureView()
        } else {
            HStack(spacing: 0) {
                if store.viewMode != .docs {
                    BlueprintCanvasView(
                        graph: store.graph,
                        selectedNodeId: store.selectedNodeId,
                        blastMode: store.blastMode,
                        showPorts: store.showPorts,
                        theme: theme,
                        accentHex: accent,
                        paneId: "primary",
                        onSelectNode: { store.selectedNodeId = $0 },
                        onPinNode: { id, x, y in store.pinNodePosition(id: id, x: x, y: y) },
                        onSwitchLens: { store.setLens($0) },
                        onInspectInSystem: { node in
                            store.workspaceSurface = .system
                            store.systemDrillStack = [
                                .system(label: "System"),
                                .internals(label: node.label, repoPath: store.activeRepo ?? store.graph.repoRoot, elementName: node.label, scopePath: node.boundPaths.first)
                            ]
                        },
                        onSplitPane: { l, sc in store.addSplitPane(lens: l, scope: sc) },
                        onPopOut: { l, sc in
                            if let repo = store.activeRepo {
                                openWindow(value: DetachedCanvasPayload(repoPath: repo, lens: l, scope: sc))
                            }
                        }
                    )
                }

                ForEach(store.extraPanes) { pane in
                    Divider()
                    VStack(spacing: 0) {
                        HStack {
                            Picker("Lens", selection: Binding(
                                get: { pane.lens },
                                set: { store.setSplitPaneLens(pane.id, lens: $0) }
                            )) {
                                ForEach(DiagramLens.allCases) { l in
                                    Text(l.label).tag(l)
                                }
                            }
                            .labelsHidden()
                            Spacer()
                            Button(action: { store.closeSplitPane(pane.id) }) {
                                Image(systemName: "xmark")
                                    .font(.caption2)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(Color(hex: theme.panelHex))

                        if let g = pane.graph {
                            BlueprintCanvasView(
                                graph: g,
                                selectedNodeId: pane.selectedNodeId,
                                blastMode: store.blastMode,
                                showPorts: store.showPorts,
                                theme: theme,
                                accentHex: accent,
                                paneId: pane.id,
                                onSelectNode: { _ in },
                                onPinNode: { _, _, _ in },
                                onSwitchLens: { store.setSplitPaneLens(pane.id, lens: $0) },
                                onInspectInSystem: { _ in },
                                onSplitPane: { l, sc in store.addSplitPane(lens: l, scope: sc) },
                                onPopOut: { l, sc in
                                    if let repo = store.activeRepo {
                                        openWindow(value: DetachedCanvasPayload(repoPath: repo, lens: l, scope: sc))
                                    }
                                }
                            )
                        }
                    }
                }

                if store.viewMode == .split || store.viewMode == .docs,
                   let repo = store.activeRepo,
                   let docPath = store.selectedDocPath ?? store.docs.first?.relPath {
                    if store.viewMode == .split { Divider() }
                    DocReaderView(
                        repoPath: repo,
                        docRelPath: docPath,
                        theme: theme,
                        accentHex: accent,
                        onOpenPopOut: {
                            openWindow(value: DetachedDocPayload(repoPath: repo, docRelPath: docPath))
                        }
                    )
                }
            }
        }
    }

    // MARK: - Status Bar

    private func statusBar(theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 10) {
            Text("FSEvents Kernel Watcher · Pure Swift")
            if let doc = store.doctor {
                Text("· Health \(doc.healthScore)%")
                    .foregroundColor(doc.healthScore >= 85 ? .green : .orange)
            }
            if let drift = store.commitDrift, drift.totalCommitsAhead > 0 {
                Text("· \(drift.totalCommitsAhead) commit(s) ahead")
                    .foregroundColor(Color(hex: theme.goldHex))
            }
            Spacer()
            Text("\(store.graph.nodes.count) nodes · \(store.docs.count) docs")
        }
        .font(.caption2)
        .foregroundColor(Color(hex: theme.textMutedHex))
        .padding(.horizontal, 12)
        .frame(height: 24)
        .background(Color(hex: theme.panelHex))
    }
}

struct BrandLogoView: View {
    let size: CGFloat

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.24)
                .fill(Color(hex: "#121726"))
                .overlay(
                    RoundedRectangle(cornerRadius: size * 0.24)
                        .stroke(Color(hex: "#6366F1"), lineWidth: 1.5)
                )
            Ellipse()
                .stroke(Color(hex: "#FACC15"), lineWidth: 2)
                .frame(width: size * 0.78, height: size * 0.28)
                .rotationEffect(.degrees(32))
            Circle()
                .fill(Color(hex: "#3730A3"))
                .overlay(Circle().stroke(Color(hex: "#818CF8"), lineWidth: 1.6))
                .frame(width: size * 0.48, height: size * 0.48)
            Text("d")
                .font(.system(size: size * 0.36, weight: .bold))
                .foregroundColor(.white)
        }
        .frame(width: size, height: size)
    }
}

private struct UpdateBadgePill: View {
    @ObservedObject var store: ObservatoryStore
    let theme: CosmosTheme
    let accentHex: String

    var body: some View {
        switch store.updateStatus {
        case .available(let release):
            Button {
                Task { await store.installAvailableUpdate() }
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: "arrow.down.circle.fill")
                        .font(.system(size: 11, weight: .bold))
                    Text("Update v\(release.version)")
                        .font(.system(size: 11, weight: .semibold))
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
                .foregroundColor(Color(hex: "#FBBF24"))
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(RoundedRectangle(cornerRadius: 7).fill(Color(hex: "#F59E0B").opacity(0.16)))
                .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color(hex: "#F59E0B").opacity(0.55), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .help("Click to auto-update to dCosmos v\(release.version) and restart")

        case .downloading(let release, let progress):
            let pct = progress.map { Int(($0 * 100).rounded()) }
            HStack(spacing: 5) {
                ProgressView().controlSize(.mini)
                Text(pct.map { "Updating v\(release.version) \($0)%" } ?? "Updating v\(release.version)...")
                    .font(.system(size: 10.5, weight: .semibold))
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
            .foregroundColor(Color(hex: accentHex))
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        RoundedRectangle(cornerRadius: 7).fill(Color(hex: theme.elevatedHex))
                        if let progress {
                            RoundedRectangle(cornerRadius: 7)
                                .fill(Color(hex: accentHex).opacity(0.24))
                                .frame(width: max(0, g.size.width * min(1.0, max(0.0, progress))))
                        }
                    }
                }
            )
            .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color(hex: accentHex).opacity(0.55), lineWidth: 1))
            .help("Downloading dCosmos v\(release.version)...")

        case .installing(let release):
            HStack(spacing: 5) {
                ProgressView().controlSize(.mini)
                Text("Restarting v\(release.version)...")
                    .font(.system(size: 10.5, weight: .semibold))
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
            .foregroundColor(Color(hex: "#34D399"))
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(RoundedRectangle(cornerRadius: 7).fill(Color(hex: "#10B981").opacity(0.16)))
            .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color(hex: "#10B981").opacity(0.55), lineWidth: 1))

        case .failed(let message, let release):
            if let release {
                Button {
                    Task { await store.installAvailableUpdate() }
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.system(size: 10.5))
                        Text("Retry v\(release.version)")
                            .font(.system(size: 10.5, weight: .semibold))
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                    .foregroundColor(Color(hex: "#F43F5E"))
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(RoundedRectangle(cornerRadius: 7).fill(Color(hex: "#F43F5E").opacity(0.15)))
                    .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color(hex: "#F43F5E").opacity(0.5), lineWidth: 1))
                }
                .buttonStyle(.plain)
                .help("Update failed: \(message)\nClick to retry v\(release.version)")
            }

        case .idle, .checking, .upToDate:
            EmptyView()
        }
    }
}

struct VisualEffectBackground: NSViewRepresentable {
    let effect: BackdropEffect

    func makeNSView(context: Context) -> NSVisualEffectView {
        let view = NSVisualEffectView()
        view.blendingMode = .behindWindow
        view.state = .active
        applyMaterial(view)
        return view
    }

    func updateNSView(_ nsView: NSVisualEffectView, context: Context) {
        applyMaterial(nsView)
    }

    private func applyMaterial(_ view: NSVisualEffectView) {
        switch effect {
        case .none:
            view.state = .inactive
        case .hudWindow:
            view.state = .active
            view.material = .hudWindow
        case .sidebar:
            view.state = .active
            view.material = .sidebar
        case .underWindowBackground:
            view.state = .active
            view.material = .underWindowBackground
        }
    }
}
