import AppKit
import dCosmosCore
import SwiftUI

struct ObservatoryView: View {
    @EnvironmentObject var store: ObservatoryStore
    @Environment(\.openWindow) private var openWindow
    @State private var openAgentPopoverId: String?
    @State private var radarPulse: Bool = false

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
            VisualEffectBackground(effect: store.settings.backdropEffect, isLight: theme.isLight)
            Color(hex: theme.bgHex)
                .opacity(store.appearance.surfaceOpacity)

            VStack(spacing: 0) {
                headerBar(theme: theme, accent: accent)
                radarBar(theme: theme, accent: accent)

                HStack(spacing: 0) {
                    if !store.zenZoom && store.sidebarOpen {
                        ProjectsSidebarView()
                    } else if !store.zenZoom && !store.sidebarOpen {
                        sidebarExpandRail(theme: theme)
                    }

                    if !store.zenZoom && (store.workspaceSurface == .system || store.activeRepo != nil) {
                        lensRail(theme: theme, accent: accent)
                    }

                    mainSurfaceArea(theme: theme, accent: accent)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)

                    if !store.zenZoom && store.inspectorOpen {
                        Rectangle().fill(store.appearance.borderSubtleColor).frame(width: 1)
                        DocsInspectorView()
                    }
                }

                if !store.zenZoom && store.debugConsoleOpen {
                    DebugConsoleView()
                }
                if let task = store.activeAiTask {
                    aiTaskStatusBar(task: task, theme: theme, accent: accent)
                }
                statusBar(theme: theme, accent: accent)
            }

            if store.appearance.ambientEffect == .snowfall {
                AmbientSnowfallView(
                    intensity: store.appearance.ambientEffectIntensity,
                    isBusy: store.loading,
                    activityPulse: store.activityPulse
                )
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
                            .overlay(RoundedRectangle(cornerRadius: 9).stroke(store.appearance.borderStrongColor, lineWidth: 1))
                            .padding(.bottom, 34)
                    }
                }
                .transition(.opacity)
            }
        }
        .foregroundColor(Color(hex: theme.textPrimaryHex))
        .preferredColorScheme(theme.isLight ? .light : .dark)
        .onExitCommand {
            if store.fullscreenPaneId != nil {
                store.fullscreenPaneId = nil
            } else if store.zenZoom {
                store.zenZoom = false
            } else if store.selectedNodeId != nil {
                store.selectedNodeId = nil
            }
        }
        .sheet(isPresented: $store.commandPaletteOpen) { CommandPaletteView().environmentObject(store).preferredColorScheme(theme.isLight ? .light : .dark) }
        .sheet(isPresented: $store.settingsOpen) { SettingsView().environmentObject(store).preferredColorScheme(theme.isLight ? .light : .dark) }
        .sheet(isPresented: $store.addProjectOpen) { AddProjectView().environmentObject(store).preferredColorScheme(theme.isLight ? .light : .dark) }
        .sheet(isPresented: $store.doctorOpen) { DocsDoctorView().environmentObject(store).preferredColorScheme(theme.isLight ? .light : .dark) }
        .sheet(isPresented: $store.ciHooksOpen) { CiHooksView().environmentObject(store).preferredColorScheme(theme.isLight ? .light : .dark) }
        .onAppear {
            if store.activeRepo == nil && store.workspaces.isEmpty {
                store.bootstrap()
            }
        }
    }

    // MARK: - Header Bar (1:1 with Windows topbar)

    private func headerBar(theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 10) {
            HStack(spacing: 8) {
                BrandLogoView(size: 26)
                    .help("Systems Cosmos")

                Button(action: { store.goBack() }) {
                    Image(systemName: "arrow.left")
                        .font(.system(size: 13))
                        .frame(width: 28, height: 28)
                        .foregroundColor(Color(hex: theme.textSecondaryHex))
                }
                .buttonStyle(.plain)
                .disabled(store.navHistory.isEmpty)
                .opacity(store.navHistory.isEmpty ? 0.35 : 1.0)
                .help("Go Back (⌥←)")
            }

            // Open Project Tabs
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(store.openTabs, id: \.self) { tabPath in
                        let name = URL(fileURLWithPath: tabPath).lastPathComponent
                        let active = store.activeRepo.map { normalizeProjectPathKey($0) == normalizeProjectPathKey(tabPath) } ?? false
                        HStack(spacing: 6) {
                            Button(name) { store.openRepo(tabPath) }
                                .buttonStyle(.plain)
                                .font(.system(size: 12))
                            Button(action: { store.closeTab(tabPath) }) {
                                Image(systemName: "xmark")
                                    .font(.system(size: 9))
                                    .opacity(0.65)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 9)
                        .padding(.vertical, 4)
                        .background(active ? Color(hex: theme.elevatedHex) : Color.clear)
                        .foregroundColor(Color(hex: active ? theme.textPrimaryHex : theme.textSecondaryHex))
                        .cornerRadius(6)
                        .overlay(
                            RoundedRectangle(cornerRadius: 6)
                                .stroke(active ? store.appearance.borderStrongColor : Color.clear, lineWidth: 1)
                        )
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            HStack(spacing: 4) {
                Group {
                    ArchitecturePushPill(store: store, theme: theme, accentHex: accent)
                    UpdateBadgePill(store: store, theme: theme, accentHex: accent)
                }

                Button(action: {
                    store.addProjectInitialTab = .open
                    store.addProjectOpen = true
                }) {
                    HStack(spacing: 4) {
                        Image(systemName: "plus")
                            .font(.system(size: 11, weight: .bold))
                        Text("Project")
                            .font(.system(size: 11.5, weight: .semibold))
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Color(hex: store.appearance.accentDeepHex))
                    .foregroundColor(.white)
                    .cornerRadius(6)
                }
                .buttonStyle(.plain)
                .help("Add or Create Project (⌘N)")

                topbarIconButton(symbol: "arrow.clockwise", help: "Refresh", theme: theme) {
                    store.refreshActiveRepo()
                }
                topbarIconButton(symbol: "gearshape.2", help: "Git Hooks & CI", theme: theme) {
                    store.ciHooksOpen = true
                }
                topbarIconButton(symbol: "checkmark.shield", help: "Docs Doctor", theme: theme) {
                    store.doctorOpen = true
                }
                topbarIconButton(symbol: "arrow.up.left.and.arrow.down.right", help: "Zen Zoom (⌘⇧Z)", theme: theme) {
                    store.zenZoom.toggle()
                }
                topbarIconButton(
                    symbol: "sidebar.left",
                    help: store.sidebarOpen ? "Hide Workspaces (⌘B)" : "Show Workspaces (⌘B)",
                    theme: theme,
                    active: store.sidebarOpen
                ) {
                    store.sidebarOpen.toggle()
                }
                topbarIconButton(
                    symbol: "sidebar.right",
                    help: store.inspectorOpen ? "Hide Docs Inspector" : "Show Docs Inspector",
                    theme: theme,
                    active: store.inspectorOpen
                ) {
                    store.inspectorOpen.toggle()
                }
                topbarIconButton(symbol: "command", help: "Command Palette (⌘K)", theme: theme) {
                    store.commandPaletteOpen = true
                }
                topbarIconButton(symbol: "gearshape", help: "Settings (⌘,)", theme: theme) {
                    store.settingsInitialTab = .appearance
                    store.settingsOpen = true
                }
            }
        }
        .padding(.horizontal, 12)
        .frame(height: 44)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
        .overlay(alignment: .bottom) {
            Rectangle().fill(store.appearance.borderSubtleColor).frame(height: 1)
        }
    }

    private func topbarIconButton(
        symbol: String,
        help: String,
        theme: CosmosTheme,
        active: Bool = false,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 13))
                .frame(width: 28, height: 28)
                .background(active ? Color(hex: theme.elevatedHex) : Color.clear)
                .foregroundColor(Color(hex: active ? theme.textPrimaryHex : theme.textSecondaryHex))
                .cornerRadius(6)
                .overlay(
                    RoundedRectangle(cornerRadius: 6)
                        .stroke(active ? store.appearance.borderSubtleColor : Color.clear, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .help(help)
    }

    // MARK: - Changes Radar Bar (1:1 with Windows AgentRadarBar)

    private func radarBar(theme: CosmosTheme, accent: String) -> some View {
        HStack(spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "waveform.path.ecg")
                    .font(.system(size: 12))
                    .foregroundColor(Color(hex: theme.goldHex))
                Text("Changes Radar")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundColor(Color(hex: theme.textPrimaryHex))
            }

            if store.agents.isEmpty {
                Text("Idle — zero active file mutations")
                    .font(.system(size: 11))
                    .foregroundColor(Color(hex: theme.textMutedHex))
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(store.agents) { a in
                            let isMcp = a.source.lowercased() == "mcp" || a.agentId.lowercased().hasPrefix("mcp:")
                            let pillHex = isMcp ? "#38BDF8" : theme.goldHex
                            let intent = a.declaredIntent?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                            let pillText = intent.isEmpty ? a.label : "\(a.label) · \(intent)"
                            let isOpen = openAgentPopoverId == a.agentId

                            Button {
                                openAgentPopoverId = isOpen ? nil : a.agentId
                            } label: {
                                HStack(spacing: 5) {
                                    Circle()
                                        .fill(Color(hex: pillHex))
                                        .frame(width: 6, height: 6)
                                        .opacity(radarPulse ? 0.35 : 1.0)
                                    Text(isMcp ? "MCP" : "WT")
                                        .font(.system(size: 8.5, weight: .bold, design: .monospaced))
                                        .padding(.horizontal, 4)
                                        .padding(.vertical, 1)
                                        .background(Color(hex: pillHex).opacity(0.22))
                                        .cornerRadius(3)
                                    Text(pillText)
                                        .font(.system(size: 11, weight: .medium))
                                        .lineLimit(1)
                                    if a.dirtyFileCount > 0 || !a.dirtyFiles.isEmpty {
                                        Text("\(max(a.dirtyFileCount, a.dirtyFiles.count))")
                                            .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                                            .padding(.horizontal, 4)
                                            .padding(.vertical, 1)
                                            .background(Color(hex: pillHex).opacity(0.25))
                                            .clipShape(Capsule())
                                    }
                                }
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color(hex: pillHex).opacity(isOpen ? 0.26 : 0.14))
                                .foregroundColor(Color(hex: pillHex))
                                .clipShape(Capsule())
                                .overlay(
                                    Capsule()
                                        .stroke(Color(hex: pillHex).opacity(isOpen ? 0.72 : 0.38), lineWidth: 1)
                                )
                            }
                            .buttonStyle(.plain)
                            .help("\(a.label) — Click to inspect dirty files")
                            .popover(isPresented: Binding(
                                get: { openAgentPopoverId == a.agentId },
                                set: { shown in
                                    if !shown && openAgentPopoverId == a.agentId {
                                        openAgentPopoverId = nil
                                    }
                                }
                            ), arrowEdge: .bottom) {
                                agentPopoverContent(agent: a, pillHex: pillHex, theme: theme)
                            }
                        }
                    }
                }
                .onAppear {
                    withAnimation(.easeInOut(duration: 1.0).repeatForever(autoreverses: true)) {
                        radarPulse = true
                    }
                }
            }

            Spacer()

            HStack(spacing: 8) {
                Button(action: { store.followLiveChanges.toggle() }) {
                    HStack(spacing: 4) {
                        Image(systemName: "eye")
                            .font(.system(size: 11))
                        Text(store.followLiveChanges ? "Follow: ON" : "Follow")
                            .font(.system(size: 11))
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(store.followLiveChanges ? Color(hex: accent).opacity(0.18) : Color.clear)
                    .foregroundColor(Color(hex: store.followLiveChanges ? accent : theme.textSecondaryHex))
                    .cornerRadius(5)
                    .overlay(
                        RoundedRectangle(cornerRadius: 5)
                            .stroke(store.followLiveChanges ? store.appearance.borderStrongColor : store.appearance.borderSubtleColor, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
                .help("Auto-focus and highlight modified nodes and their connection paths as files change")

                HStack(spacing: 4) {
                    Image(systemName: "arrow.triangle.branch")
                        .font(.system(size: 11))
                        .foregroundColor(Color(hex: theme.textMutedHex))
                    Picker("", selection: Binding(
                        get: { store.baseRef },
                        set: { store.setBaseRef($0) }
                    )) {
                        Text("vs HEAD").tag("HEAD")
                        Text("vs main").tag("main")
                        Text("vs master").tag("master")
                    }
                    .labelsHidden()
                    .controlSize(.mini)
                    .frame(width: 92)
                }

                if let repo = store.activeRepo {
                    Button(action: {
                        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: repo)])
                    }) {
                        Image(systemName: "folder")
                            .font(.system(size: 12))
                            .frame(width: 24, height: 24)
                            .foregroundColor(Color(hex: theme.textSecondaryHex))
                    }
                    .buttonStyle(.plain)
                    .help("Open Folder")
                }
            }
        }
        .padding(.horizontal, 12)
        .frame(height: 32)
        .background(
            theme.isLight
                ? Color(hex: theme.elevatedHex).opacity(0.65)
                : Color(red: 12.0 / 255.0, green: 17.0 / 255.0, blue: 29.0 / 255.0).opacity(0.65)
        )
        .overlay(alignment: .bottom) {
            Rectangle().fill(store.appearance.borderSubtleColor).frame(height: 1)
        }
    }

    private func agentPopoverContent(agent: AgentStreamOverlay, pillHex: String, theme: CosmosTheme) -> some View {
        let isMcp = agent.source.lowercased() == "mcp" || agent.agentId.lowercased().hasPrefix("mcp:")
        let targetFolder = agent.worktreePath.isEmpty ? store.activeRepo : agent.worktreePath

        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Circle()
                    .fill(Color(hex: pillHex))
                    .frame(width: 7, height: 7)
                Text(agent.label)
                    .font(.caption.bold())
                    .foregroundColor(Color(hex: theme.textPrimaryHex))
                Text(isMcp ? "MCP" : "WORKTREE")
                    .font(.system(size: 8.5, weight: .bold, design: .monospaced))
                    .padding(.horizontal, 5)
                    .padding(.vertical, 1)
                    .background(Color(hex: pillHex).opacity(0.2))
                    .foregroundColor(Color(hex: pillHex))
                    .cornerRadius(4)
                Spacer()
                if let targetFolder, !targetFolder.isEmpty {
                    Button {
                        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: targetFolder)])
                    } label: {
                        Label("Folder", systemImage: "folder")
                            .font(.caption2)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                }
            }

            if let intent = agent.declaredIntent, !intent.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                Text(intent)
                    .font(.caption2)
                    .foregroundColor(Color(hex: theme.textSecondaryHex))
            }

            if let branch = agent.branchName, !branch.isEmpty {
                Label(branch, systemImage: "arrow.triangle.branch")
                    .font(.system(size: 10, design: .monospaced))
                    .foregroundColor(Color(hex: theme.textMutedHex))
            }

            Divider()

            if agent.dirtyFiles.isEmpty {
                Text("No uncommitted file paths recorded for this stream.")
                    .font(.caption2)
                    .foregroundColor(Color(hex: theme.textMutedHex))
                    .padding(.vertical, 4)
            } else {
                Text("DIRTY FILES (\(agent.dirtyFiles.count))")
                    .font(.system(size: 9.5, weight: .bold))
                    .foregroundColor(Color(hex: theme.textMutedHex))

                ScrollView {
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(Array(agent.dirtyFiles.enumerated()), id: \.offset) { _, raw in
                            let parsed = parseDirtyFileLine(raw)
                            let isUntracked = parsed.status == "??"
                            let tagColor = isUntracked ? Color(hex: "#34D399") : Color(hex: theme.goldHex)
                            HStack(spacing: 6) {
                                Text(parsed.status)
                                    .font(.system(size: 9.5, weight: .bold, design: .monospaced))
                                    .foregroundColor(tagColor)
                                    .frame(width: 20, alignment: .leading)
                                    .padding(.horizontal, 4)
                                    .padding(.vertical, 1)
                                    .background(tagColor.opacity(0.16))
                                    .cornerRadius(3)
                                Text(parsed.path)
                                    .font(.system(size: 10.5, design: .monospaced))
                                    .foregroundColor(Color(hex: theme.textSecondaryHex))
                                    .lineLimit(1)
                                    .truncationMode(.middle)
                                Spacer()
                            }
                        }
                    }
                }
                .frame(maxHeight: 200)
            }
        }
        .padding(12)
        .frame(width: 340)
        .background(Color(hex: theme.panelHex))
    }

    private func parseDirtyFileLine(_ raw: String) -> (status: String, path: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("?? ") {
            return ("??", String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces))
        }
        if trimmed.hasPrefix("M ") {
            return ("M", String(trimmed.dropFirst(2)).trimmingCharacters(in: .whitespaces))
        }
        if trimmed.hasPrefix("A ") {
            return ("A", String(trimmed.dropFirst(2)).trimmingCharacters(in: .whitespaces))
        }
        if trimmed.hasPrefix("D ") {
            return ("D", String(trimmed.dropFirst(2)).trimmingCharacters(in: .whitespaces))
        }
        return ("M", trimmed)
    }

    // MARK: - Collapsed Sidebar Expand Rail

    private func sidebarExpandRail(theme: CosmosTheme) -> some View {
        Button(action: { store.sidebarOpen = true }) {
            VStack {
                Image(systemName: "sidebar.left")
                    .font(.system(size: 12))
                    .foregroundColor(Color(hex: theme.textSecondaryHex))
                    .padding(.top, 10)
                Spacer()
            }
            .frame(width: 26)
            .frame(maxHeight: .infinity)
            .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
            .overlay(alignment: .trailing) {
                Rectangle().fill(store.appearance.borderSubtleColor).frame(width: 1)
            }
        }
        .buttonStyle(.plain)
        .help("Expand Workspaces (⌘B)")
    }

    // MARK: - Lens Rail (1:1 with Windows LensRail)

    private func lensRail(theme: CosmosTheme, accent: String) -> some View {
        VStack(spacing: 6) {
            let sysActive = store.workspaceSurface == .system
            Button(action: { store.workspaceSurface = .system }) {
                VStack(spacing: 3) {
                    Image(systemName: "network")
                        .font(.system(size: 14))
                    Text("System")
                        .font(.system(size: 9.5, weight: .semibold))
                }
                .frame(width: 50, height: 46)
                .background(sysActive ? Color(hex: theme.elevatedHex) : Color.clear)
                .foregroundColor(Color(hex: sysActive ? accent : theme.textSecondaryHex))
                .cornerRadius(8)
                .overlay(
                    RoundedRectangle(cornerRadius: 8)
                        .stroke(sysActive ? store.appearance.borderStrongColor : Color.clear, lineWidth: 1)
                )
            }
            .buttonStyle(.plain)
            .help("System Architecture & Logic Flow")

            ForEach(railLenses, id: \.id) { item in
                let isActive = store.workspaceSurface == .project &&
                    (store.lens == item.id || (item.id == .c4Container && store.lens.rawValue.hasPrefix("c4")))
                Button(action: {
                    if store.activeRepo != nil {
                        store.setLens(item.id)
                    } else if let fallback = store.activeWorkspaceProjects.first?.path ?? store.workspaces.first?.path {
                        store.openRepo(fallback, lens: item.id)
                    } else {
                        store.setLens(item.id)
                    }
                }) {
                    VStack(spacing: 3) {
                        Image(systemName: item.icon)
                            .font(.system(size: 14))
                        Text(item.label)
                            .font(.system(size: 9.5, weight: .medium))
                    }
                    .frame(width: 50, height: 44)
                    .background(isActive ? Color(hex: theme.elevatedHex) : Color.clear)
                    .foregroundColor(Color(hex: isActive ? accent : theme.textSecondaryHex))
                    .cornerRadius(8)
                    .overlay(
                        RoundedRectangle(cornerRadius: 8)
                            .stroke(isActive ? store.appearance.borderStrongColor : Color.clear, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
            }

            Spacer()
        }
        .padding(.vertical, 8)
        .frame(width: 62)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
        .overlay(alignment: .trailing) {
            Rectangle().fill(store.appearance.borderSubtleColor).frame(width: 1)
        }
    }

    // MARK: - Main Canvas / System / View Mode Bar / Welcome Area

    @ViewBuilder
    private func mainSurfaceArea(theme: CosmosTheme, accent: String) -> some View {
        if store.workspaceSurface == .system {
            SystemArchitectureView()
        } else if let activeRepo = store.activeRepo {
            VStack(spacing: 0) {
                viewModeBar(theme: theme, accent: accent, activeRepo: activeRepo)

                HStack(spacing: 0) {
                    if store.viewMode != .docs || store.zenZoom {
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
                                openWindow(value: DetachedCanvasPayload(repoPath: activeRepo, lens: l, scope: sc))
                            }
                        )
                    }

                    ForEach(store.extraPanes) { pane in
                        Rectangle().fill(store.appearance.borderSubtleColor).frame(width: 1)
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
                                    onSelectNode: { nodeId in
                                        if let idx = store.extraPanes.firstIndex(where: { $0.id == pane.id }) {
                                            store.extraPanes[idx].selectedNodeId = nodeId
                                        }
                                    },
                                    onPinNode: { nodeId, x, y in
                                        store.pinNodePosition(id: nodeId, x: x, y: y)
                                    },
                                    onSwitchLens: { store.setSplitPaneLens(pane.id, lens: $0) },
                                    onInspectInSystem: { node in
                                        store.workspaceSurface = .system
                                        store.systemDrillStack = [
                                            .system(label: "System"),
                                            .internals(label: node.label, repoPath: activeRepo, elementName: URL(fileURLWithPath: activeRepo).lastPathComponent, scopePath: node.boundPaths.first)
                                        ]
                                    },
                                    onSplitPane: { l, sc in store.addSplitPane(lens: l, scope: sc) },
                                    onPopOut: { l, sc in
                                        openWindow(value: DetachedCanvasPayload(repoPath: activeRepo, lens: l, scope: sc))
                                    }
                                )
                            }
                        }
                    }

                    if (store.viewMode == .split || store.viewMode == .docs) && !store.zenZoom {
                        if store.viewMode == .split {
                            Rectangle().fill(store.appearance.borderSubtleColor).frame(width: 1)
                        }
                        DocsFlowPanelView()
                            .environmentObject(store)
                    }
                }
            }
        } else {
            welcomeEmptyState(theme: theme)
        }
    }

    private func viewModeBar(theme: CosmosTheme, accent: String, activeRepo: String) -> some View {
        HStack(spacing: 10) {
            Text("VIEW")
                .font(.system(size: 10, weight: .bold))
                .foregroundColor(Color(hex: theme.textMutedHex))

            // Orbit Switcher: Code Flow / Parallel / Docs Map
            HStack(spacing: 2) {
                ForEach([
                    (WorkspaceViewMode.code, "Code Flow"),
                    (WorkspaceViewMode.split, "Parallel (Code + Docs)"),
                    (WorkspaceViewMode.docs, "Docs Map"),
                ], id: \.0) { mode, label in
                    let active = store.viewMode == mode
                    Button(label) { store.viewMode = mode }
                        .buttonStyle(.plain)
                        .font(.system(size: 11, weight: .semibold))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(active ? Color(hex: store.appearance.accentDeepHex) : Color.clear)
                        .foregroundColor(active ? .white : Color(hex: theme.textMutedHex))
                        .cornerRadius(5)
                }
            }
            .padding(2)
            .background(Color.black.opacity(theme.isLight ? 0.06 : 0.22))
            .cornerRadius(7)
            .overlay(RoundedRectangle(cornerRadius: 7).stroke(store.appearance.borderSubtleColor, lineWidth: 1))

            // C4 Scope Switcher
            if store.lens.rawValue.hasPrefix("c4") && store.viewMode != .docs {
                HStack(spacing: 2) {
                    ForEach([
                        (DiagramLens.c4Context, "Context"),
                        (DiagramLens.c4Container, "Container"),
                        (DiagramLens.c4Component, "Component"),
                        (DiagramLens.c4Code, "Code"),
                    ], id: \.0) { l, label in
                        let active = store.lens == l
                        Button(label) { store.setLens(l) }
                            .buttonStyle(.plain)
                            .font(.system(size: 11, weight: .semibold))
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(active ? Color(hex: store.appearance.accentDeepHex) : Color.clear)
                            .foregroundColor(active ? .white : Color(hex: theme.textMutedHex))
                            .cornerRadius(5)
                    }
                }
                .padding(2)
                .background(Color.black.opacity(theme.isLight ? 0.06 : 0.22))
                .cornerRadius(7)
                .overlay(RoundedRectangle(cornerRadius: 7).stroke(store.appearance.borderSubtleColor, lineWidth: 1))
            }

            Spacer()

            HStack(spacing: 6) {
                viewModeActionButton(label: "Blast", symbol: "flame", active: store.blastMode, theme: theme, accent: accent) {
                    store.toggleBlastMode()
                }
                viewModeActionButton(label: "Ports", symbol: "dot.radiowaves.left.and.right", active: store.showPorts, theme: theme, accent: accent) {
                    store.toggleShowPorts()
                }
                viewModeActionButton(label: "Split Canvas", symbol: "rectangle.split.2x1", active: false, theme: theme, accent: accent) {
                    store.addSplitPane()
                }
                viewModeActionButton(label: "Pop Out", symbol: "arrow.up.forward.square", active: false, theme: theme, accent: accent) {
                    openWindow(value: DetachedCanvasPayload(repoPath: activeRepo, lens: store.lens, scope: store.scope))
                }
            }
        }
        .padding(.horizontal, 12)
        .frame(height: 36)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
        .overlay(alignment: .bottom) {
            Rectangle().fill(store.appearance.borderSubtleColor).frame(height: 1)
        }
    }

    private func viewModeActionButton(
        label: String,
        symbol: String,
        active: Bool,
        theme: CosmosTheme,
        accent: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 4) {
                Image(systemName: symbol)
                    .font(.system(size: 11))
                Text(label)
                    .font(.system(size: 11))
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(active ? Color(hex: accent).opacity(0.18) : Color.clear)
            .foregroundColor(Color(hex: active ? accent : theme.textSecondaryHex))
            .cornerRadius(6)
            .overlay(
                RoundedRectangle(cornerRadius: 6)
                    .stroke(active ? store.appearance.borderStrongColor : store.appearance.borderSubtleColor, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func welcomeEmptyState(theme: CosmosTheme) -> some View {
        VStack(spacing: 14) {
            BrandLogoView(size: 54)
            Text("Open or Create an sCosmos Project")
                .font(.title3.bold())
                .foregroundColor(Color(hex: theme.textPrimaryHex))
            Text("Track live code & agent changes visually, detect doc drift, and keep Markdown or Astro Starlight diagrams synchronized.")
                .font(.caption)
                .foregroundColor(Color(hex: theme.textMutedHex))
                .multilineTextAlignment(.center)
                .frame(maxWidth: 420)
            HStack(spacing: 10) {
                Button(action: {
                    store.addProjectInitialTab = .open
                    store.addProjectOpen = true
                }) {
                    Label("Open Project Folder", systemImage: "folder")
                        .font(.caption.bold())
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(Color(hex: store.appearance.accentDeepHex))
                        .foregroundColor(.white)
                        .cornerRadius(7)
                }
                .buttonStyle(.plain)

                Button(action: {
                    store.addProjectInitialTab = .create
                    store.addProjectOpen = true
                }) {
                    Label("Create Docs Project", systemImage: "plus")
                        .font(.caption)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(Color(hex: theme.elevatedHex))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                        .cornerRadius(7)
                        .overlay(RoundedRectangle(cornerRadius: 7).stroke(store.appearance.borderSubtleColor, lineWidth: 1))
                }
                .buttonStyle(.plain)

                Button(action: {
                    store.addProjectInitialTab = .workspace
                    store.addProjectOpen = true
                }) {
                    Label("Add Workspace Folder", systemImage: "folder.badge.plus")
                        .font(.caption)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(Color(hex: theme.elevatedHex))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                        .cornerRadius(7)
                        .overlay(RoundedRectangle(cornerRadius: 7).stroke(store.appearance.borderSubtleColor, lineWidth: 1))
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: - Status Bar (1:1 with Windows statusbar)

    private func aiTaskStatusBar(task: ActiveAiTask, theme: CosmosTheme, accent: String) -> some View {
        let modelSuffix = task.model.map { " (\($0))" } ?? ""
        let tintHex: String = {
            switch task.status {
            case .running: return accent
            case .succeeded: return "#34D399"
            case .failed: return "#FB7185"
            }
        }()

        return TimelineView(.periodic(from: task.startedAt, by: 1.0)) { context in
            let elapsed = task.status == .running
                ? max(0, Int(context.date.timeIntervalSince(task.startedAt).rounded(.down)))
                : task.elapsedSeconds

            HStack(spacing: 10) {
                switch task.status {
                case .running:
                    ProgressView().controlSize(.mini)
                    Text("\(task.provider)\(modelSuffix) · \(task.action)…")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                    Text("\(elapsed)s")
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundColor(Color(hex: accent))
                    if let line = task.lastLine, !line.isEmpty {
                        Text(line)
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }
                case .succeeded:
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 11))
                        .foregroundColor(Color(hex: "#34D399"))
                    Text("\(task.provider)\(modelSuffix) finished in \(elapsed)s")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                    if let out = task.outputPath {
                        Text("saved \(out)")
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textSecondaryHex))
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                case .failed:
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 11))
                        .foregroundColor(Color(hex: "#FB7185"))
                    Text("\(task.provider)\(modelSuffix) failed after \(elapsed)s")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(Color(hex: "#FB7185"))
                    if let err = task.error, !err.isEmpty {
                        Text(err)
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textSecondaryHex))
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }
                }

                Spacer(minLength: 8)

                if task.status == .succeeded, let folder = task.folderPath {
                    Button("Open Folder") {
                        store.openDocsFolder(folder)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                }

                Button("Console") {
                    store.debugConsoleOpen = true
                }
                .buttonStyle(.bordered)
                .controlSize(.mini)

                if task.status != .running {
                    Button(action: { store.dismissAiTask() }) {
                        Image(systemName: "xmark")
                            .font(.system(size: 10))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                    }
                    .buttonStyle(.plain)
                    .help("Dismiss")
                }
            }
            .padding(.horizontal, 12)
            .frame(height: 28)
            .background(Color(hex: tintHex).opacity(0.11))
            .overlay(alignment: .top) {
                Rectangle().fill(Color(hex: tintHex).opacity(0.35)).frame(height: 1)
            }
        }
    }

    private func statusBar(theme: CosmosTheme, accent: String) -> some View {
        let hasError = store.debugLogs.contains { $0.level == "error" || $0.level == "stderr" }

        return HStack(spacing: 12) {
            HStack(spacing: 6) {
                Circle()
                    .fill(Color(hex: "#34D399"))
                    .frame(width: 7, height: 7)
                Text("Idle 0.0% CPU · Event-Driven Kernel Watcher")
            }

            if let doc = store.doctor {
                Text(String(format: "Cache: %d files (%d hits · %.1f ms) · Health %d%%", doc.totalFilesIndexed, doc.cacheHitCount, doc.indexDurationMs, doc.healthScore))
            }

            Spacer()

            Button(action: { store.debugConsoleOpen.toggle() }) {
                Text("Console (\(store.debugLogs.count))")
                    .font(.system(size: 10.5, weight: .medium))
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(store.debugConsoleOpen ? Color(hex: theme.elevatedHex) : Color.clear)
                    .foregroundColor(hasError ? Color(hex: "#FB7185") : Color(hex: theme.textSecondaryHex))
                    .cornerRadius(4)
                    .overlay(
                        RoundedRectangle(cornerRadius: 4)
                            .stroke(hasError ? Color(hex: "#FB7185").opacity(0.55) : store.appearance.borderSubtleColor, lineWidth: 1)
                    )
            }
            .buttonStyle(.plain)
            .help("Toggle Debug & Agent Console")

            Text("MCP ready (`dcosmos-cli mcp`)")
        }
        .font(.system(size: 11))
        .foregroundColor(Color(hex: theme.textMutedHex))
        .padding(.horizontal, 12)
        .frame(height: 26)
        .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
        .overlay(alignment: .top) {
            Rectangle().fill(store.appearance.borderSubtleColor).frame(height: 1)
        }
    }
}

/// The `s` of the brand mark, the same stroked curve as BrandLogo.tsx.
private struct BrandGlyphShape: Shape {
    func path(in rect: CGRect) -> Path {
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: rect.minX + x * rect.width, y: rect.minY + y * rect.height)
        }
        var path = Path()
        path.move(to: pt(0.574, 0.436))
        path.addCurve(to: pt(0.500, 0.390), control1: pt(0.562, 0.404), control2: pt(0.534, 0.390))
        path.addCurve(to: pt(0.426, 0.444), control1: pt(0.456, 0.390), control2: pt(0.426, 0.412))
        path.addCurve(to: pt(0.500, 0.500), control1: pt(0.426, 0.480), control2: pt(0.462, 0.491))
        path.addCurve(to: pt(0.574, 0.556), control1: pt(0.538, 0.509), control2: pt(0.574, 0.520))
        path.addCurve(to: pt(0.500, 0.610), control1: pt(0.574, 0.588), control2: pt(0.544, 0.610))
        path.addCurve(to: pt(0.426, 0.564), control1: pt(0.466, 0.610), control2: pt(0.438, 0.596))
        return path
    }
}

struct BrandLogoView: View {
    let size: CGFloat
    var withCard: Bool = true

    var body: some View {
        ZStack {
            if withCard {
                RoundedRectangle(cornerRadius: size * 0.22)
                    .fill(Color(hex: "#121726"))
                    .overlay(
                        RoundedRectangle(cornerRadius: size * 0.22)
                            .stroke(Color(hex: "#6366F1").opacity(0.86), lineWidth: max(1.0, size * 0.022))
                    )
                    .frame(width: size * 0.88, height: size * 0.88)
            }

            // Dual crossed orbital ellipses matching BrandLogo.tsx (-35° Gold & +35° Sky)
            Ellipse()
                .stroke(Color(hex: "#FACC15"), lineWidth: max(1.2, size * (withCard ? 0.038 : 0.045)))
                .frame(width: size * (withCard ? 0.76 : 0.86), height: size * (withCard ? 0.25 : 0.28))
                .rotationEffect(.degrees(-35))

            Ellipse()
                .stroke(Color(hex: "#38BDF8").opacity(0.92), lineWidth: max(1.2, size * (withCard ? 0.038 : 0.045)))
                .frame(width: size * (withCard ? 0.76 : 0.86), height: size * (withCard ? 0.25 : 0.28))
                .rotationEffect(.degrees(35))

            // Glowing orbital satellite dots + outer halos
            Circle()
                .fill(Color(hex: "#FACC15").opacity(0.28))
                .frame(width: size * 0.088, height: size * 0.088)
                .position(x: size * (withCard ? 0.80 : 0.84), y: size * (withCard ? 0.29 : 0.25))
            Circle()
                .fill(Color(hex: "#FACC15"))
                .frame(width: size * 0.050, height: size * 0.050)
                .position(x: size * (withCard ? 0.80 : 0.84), y: size * (withCard ? 0.29 : 0.25))

            Circle()
                .fill(Color(hex: "#38BDF8").opacity(0.28))
                .frame(width: size * 0.080, height: size * 0.080)
                .position(x: size * (withCard ? 0.20 : 0.16), y: size * (withCard ? 0.29 : 0.25))
            Circle()
                .fill(Color(hex: "#38BDF8"))
                .frame(width: size * 0.046, height: size * 0.046)
                .position(x: size * (withCard ? 0.20 : 0.16), y: size * (withCard ? 0.29 : 0.25))

            // Radial gradient Indigo planet core (#3730A3 -> #141A29) with #818CF8 border
            Circle()
                .fill(
                    RadialGradient(
                        gradient: Gradient(colors: [Color(hex: "#3730A3"), Color(hex: "#141A29")]),
                        center: UnitPoint(x: 0.46, y: 0.42),
                        startRadius: 0,
                        endRadius: size * (withCard ? 0.26 : 0.31)
                    )
                )
                .overlay(
                    Circle().stroke(Color(hex: "#818CF8"), lineWidth: max(1.2, size * (withCard ? 0.046 : 0.056)))
                )
                .frame(width: size * (withCard ? 0.45 : 0.54), height: size * (withCard ? 0.45 : 0.54))

            BrandGlyphShape()
                .stroke(
                    Color(hex: "#F0F9FF"),
                    style: StrokeStyle(lineWidth: size * 0.062, lineCap: .round, lineJoin: .round)
                )
                .frame(width: size, height: size)
                .scaleEffect(withCard ? 1.0 : 1.2)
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
                        .font(.system(size: 10.5))
                    Text("Update v\(release.version)")
                        .font(.system(size: 10.5, weight: .semibold))
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
                .foregroundColor(Color(hex: "#FBBF24"))
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(Color(hex: "#F59E0B").opacity(0.16))
                .cornerRadius(7)
                .overlay(RoundedRectangle(cornerRadius: 7).stroke(Color(hex: "#F59E0B").opacity(0.55), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .help("Click to auto-update to sCosmos v\(release.version) and restart")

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
            .help("Downloading sCosmos v\(release.version)...")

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
    let isLight: Bool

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
            view.material = .windowBackground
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
        view.appearance = NSAppearance(named: isLight ? .aqua : .darkAqua)
    }
}
