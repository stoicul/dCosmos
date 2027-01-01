import AppKit
import dCosmosCore
import SwiftUI

// MARK: - Command Palette (`⌘K`) with System & Logic Omni-Search

struct CommandPaletteView: View {
    @EnvironmentObject var store: ObservatoryStore
    @FocusState private var searchFocused: Bool
    @State private var query: String = ""
    @State private var hits: [SystemSearchHit] = []
    @State private var isSearching: Bool = false
    @State private var searchTask: Task<Void, Never>?

    private var commands: [(id: String, label: String, run: () -> Void)] {
        [
            ("sys-top", "System Architecture Overview (L0)", { store.resetSystemToTop() }),
            ("lens-c4ctx", "Lens: C4 System Context", { store.setLens(.c4Context) }),
            ("lens-c4cnt", "Lens: C4 Containers", { store.setLens(.c4Container) }),
            ("lens-c4cmp", "Lens: C4 Components", { store.setLens(.c4Component) }),
            ("lens-c4cod", "Lens: C4 Code Symbols", { store.setLens(.c4Code) }),
            ("lens-seq", "Lens: Sequence & IPC Flows", { store.setLens(.sequence) }),
            ("lens-er", "Lens: Database Schema ER", { store.setLens(.entityRelation) }),
            ("lens-state", "Lens: State Machines", { store.setLens(.stateMachine) }),
            ("lens-flow", "Lens: Async Dataflow", { store.setLens(.dataflow) }),
            ("lens-blast", "Lens: Blast Radius", { store.setLens(.blastRadius) }),
            ("lens-runtime", "Lens: Runtime Listening Ports", { store.setLens(.runtime) }),
            ("open-proj", "Open Existing Project Folder… (⌘O)", { store.addProjectInitialTab = .open; store.addProjectOpen = true }),
            ("create-proj", "Create New Docs Project… (⌘N)", { store.addProjectInitialTab = .create; store.addProjectOpen = true }),
            ("ws-folders", "Manage Workspace Scan Folders…", { store.addProjectInitialTab = .workspace; store.addProjectOpen = true }),
            ("zen", "Toggle Zen Blueprint Zoom (⌘⇧Z)", { store.zenZoom.toggle() }),
            ("sb", "Toggle Workspaces Sidebar (⌘B)", { store.sidebarOpen.toggle() }),
            ("doc", "Open Docs Doctor", { store.doctorOpen = true }),
            ("ci", "Git Hooks & GitHub Actions Generator", { store.ciHooksOpen = true }),
            ("settings", "Open Settings & Themes (⌘,)", { store.settingsOpen = true }),
            ("debug", "Toggle Debug & Agent Console", { store.debugConsoleOpen.toggle() }),
            ("refresh", "Refresh Active Workspace", { store.refreshActiveRepo() }),
            ("check-updates", "Check for Updates", { Task { await store.checkForUpdates(manual: true) } }),
        ] + (store.updateStatus.availableRelease.map { rel in
            [("install-update", "Install Update v\(rel.version) & Restart", { Task { await store.installAvailableUpdate() } })]
        } ?? [])
    }

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex
        let filteredCmds = query.trimmingCharacters(in: .whitespaces).isEmpty
            ? commands
            : commands.filter { $0.label.localizedCaseInsensitiveContains(query) }

        VStack(spacing: 0) {
            HStack(spacing: 8) {
                if isSearching {
                    ProgressView()
                        .controlSize(.small)
                        .frame(width: 16, height: 16)
                } else {
                    Image(systemName: "magnifyingglass")
                        .foregroundColor(Color(hex: accent))
                }
                TextField("Search services, handlers, KV/DB bindings, memories, or commands…", text: $query)
                    .textFieldStyle(.plain)
                    .font(.body)
                    .focused($searchFocused)
                    .onSubmit {
                        if let firstHit = hits.first {
                            navigateToHit(firstHit)
                        } else if let firstCmd = filteredCmds.first {
                            firstCmd.run()
                            store.commandPaletteOpen = false
                        }
                    }
                Button(action: { store.commandPaletteOpen = false }) {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundColor(.secondary)
                }
                .buttonStyle(.plain)
            }
            .padding(12)

            Divider()

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 4) {
                    if !hits.isEmpty {
                        Text("SYSTEM & LOGIC MATCHES (\(hits.count))")
                            .font(.caption2.bold())
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .padding(.horizontal, 10)
                            .padding(.top, 6)

                        ForEach(hits) { hit in
                            let zoneColor = Self.zoneBadgeColor(hit.zone)
                            Button(action: { navigateToHit(hit) }) {
                                HStack(spacing: 8) {
                                    Text(hit.zone.uppercased())
                                        .font(.system(size: 9, weight: .bold, design: .monospaced))
                                        .foregroundColor(zoneColor)
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 2)
                                        .background(zoneColor.opacity(0.18))
                                        .overlay(
                                            RoundedRectangle(cornerRadius: 4)
                                                .stroke(zoneColor.opacity(0.45), lineWidth: 1)
                                        )
                                        .cornerRadius(4)
                                    Text(hit.kind)
                                        .font(.system(size: 9.5, design: .monospaced))
                                        .foregroundColor(Color(hex: theme.textMutedHex))
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(hit.title).font(.caption.bold())
                                        Text(hit.subtitle).font(.caption2).foregroundColor(Color(hex: theme.textMutedHex))
                                    }
                                    Spacer()
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    if !filteredCmds.isEmpty {
                        Text("COMMANDS & LENSES")
                            .font(.caption2.bold())
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .padding(.horizontal, 10)
                            .padding(.top, 6)

                        ForEach(filteredCmds, id: \.id) { cmd in
                            Button(action: {
                                cmd.run()
                                store.commandPaletteOpen = false
                            }) {
                                HStack {
                                    Text(cmd.label)
                                        .font(.callout)
                                    Spacer()
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    if hits.isEmpty && filteredCmds.isEmpty && !isSearching {
                        Text("No matches found for \"\(query)\".")
                            .font(.caption)
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 28)
                    }
                }
                .padding(.bottom, 10)
            }
            .frame(maxHeight: 360)
        }
        .frame(width: 580)
        .background(Color(hex: theme.panelHex))
        .onAppear {
            DispatchQueue.main.async {
                searchFocused = true
            }
        }
        .onDisappear {
            searchTask?.cancel()
            searchTask = nil
        }
        .onChange(of: query) { q in
            searchTask?.cancel()
            let trimmed = q.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.count < 2 {
                hits = []
                isSearching = false
                return
            }
            var paths = store.activeWorkspaceProjects.map { $0.path }
            if paths.isEmpty, let r = store.activeRepo { paths = [r] }
            guard !paths.isEmpty else {
                hits = []
                isSearching = false
                return
            }
            isSearching = true
            searchTask = Task {
                try? await Task.sleep(nanoseconds: 80_000_000)
                guard !Task.isCancelled else { return }
                let results = await Task.detached(priority: .userInitiated) {
                    SystemSearchEngine.searchProjects(projectPaths: paths, query: trimmed, limit: 20)
                }.value
                guard !Task.isCancelled else { return }
                await MainActor.run {
                    hits = results
                    isSearching = false
                }
            }
        }
    }

    static func zoneBadgeColor(_ zone: String) -> Color {
        switch zone.lowercased() {
        case "edge": return Color(hex: "#38BDF8")
        case "cloud": return Color(hex: "#818CF8")
        case "local": return Color(hex: "#34D399")
        case "ci": return Color(hex: "#FBBF24")
        case "external": return Color(hex: "#C084FC")
        default: return Color(hex: "#94A3B8")
        }
    }

    private func navigateToHit(_ hit: SystemSearchHit) {
        if !hit.repoPath.isEmpty {
            store.openRepo(hit.repoPath, preserveSurface: true)
        }
        if let hid = hit.handlerId {
            store.systemDrillStack = [
                .system(label: "System"),
                .internals(label: hit.elementName, repoPath: hit.repoPath, elementName: hit.elementName, scopePath: nil),
                .logic(label: hit.title, repoPath: hit.repoPath, elementName: hit.elementName, handlerId: hid),
            ]
        } else {
            store.systemDrillStack = [
                .system(label: "System"),
                .internals(label: hit.elementName, repoPath: hit.repoPath, elementName: hit.elementName, scopePath: nil),
            ]
        }
        store.workspaceSurface = .system
        store.commandPaletteOpen = false
    }
}

// MARK: - Settings Modal (`⌘,`)

struct SettingsView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var tab: SettingsTab = .appearance
    @State private var selectedProject: String = ""
    @State private var wsDraft: String = ""

    // Separate Docs Repo inline creation form
    @State private var showCreateDocsRepoForm: Bool = false
    @State private var docsRepoName: String = "system-docs"
    @State private var docsRepoParent: String = ""
    @State private var docsRepoTemplate: ProjectTemplate = .markdownDocs
    @State private var docsRepoError: String?

    var body: some View {
        let theme = store.theme

        VStack(spacing: 0) {
            HStack {
                Label("sCosmos Settings — Themes, Modes & Workspace", systemImage: "gearshape.fill")
                    .font(.headline)
                Spacer()
                Button("Done") { store.settingsOpen = false }
                    .keyboardShortcut(.cancelAction)
            }
            .padding(14)

            Picker("", selection: $tab) {
                Text("Appearance & Modes").tag(SettingsTab.appearance)
                Text("Project Themes (\(store.settings.projectAppearances.count))").tag(SettingsTab.projects)
                Text("Docs & Workspace").tag(SettingsTab.docs)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, 14)

            Divider().padding(.top, 10)

            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    switch tab {
                    case .appearance:
                        appearanceTab(theme: theme)
                    case .projects:
                        projectsTab(theme: theme)
                    case .docs:
                        docsTab(theme: theme)
                    }
                }
                .padding(16)
            }
        }
        .frame(width: 700, height: 580)
        .onAppear {
            tab = store.settingsInitialTab
            selectedProject = store.settingsFocusProject ?? store.activeRepo ?? store.workspaces.first?.path ?? ""
            if docsRepoParent.isEmpty {
                docsRepoParent = store.settings.workspaceRoots.first
                    ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Developer").path
            }
        }
    }

    private func appearanceTab(theme: CosmosTheme) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            GroupBox("Seasonal & Ambient Effects") {
                VStack(alignment: .leading, spacing: 8) {
                    Picker("Ambient Mode", selection: Binding(
                        get: { store.settings.ambientEffect },
                        set: { val in
                            store.updateSettings { s in
                                let wasNone = s.ambientEffect == .none
                                s.ambientEffect = val
                                if val == .snowfall && wasNone && s.ambientEffectIntensity < 0.25 {
                                    s.ambientEffectIntensity = 0.6
                                } else if val == .snowfall && wasNone {
                                    s.ambientEffectIntensity = 0.6
                                }
                            }
                        }
                    )) {
                        ForEach(AmbientEffect.allCases) { m in
                            Text(m.label).tag(m)
                        }
                    }

                    Text(store.settings.ambientEffect.description)
                        .font(.caption2)
                        .foregroundColor(.secondary)

                    if store.settings.ambientEffect != .none {
                        HStack {
                            Text("Intensity: \(Int(store.settings.ambientEffectIntensity * 100))%")
                                .font(.caption)
                            Slider(value: Binding(
                                get: { store.settings.ambientEffectIntensity },
                                set: { val in store.updateSettings { $0.ambientEffectIntensity = val } }
                            ), in: 0.15...1.0)
                        }
                    }
                }
                .padding(6)
            }

            GroupBox("Global Theme Presets (15 Themes)") {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 8)], spacing: 8) {
                    ForEach(CosmosTheme.presets) { preset in
                        Button(action: { store.updateSettings { $0.themeId = preset.id } }) {
                            HStack(spacing: 8) {
                                Circle()
                                    .fill(Color(hex: preset.bgHex))
                                    .overlay(Circle().stroke(Color(hex: preset.accentHex), lineWidth: 2))
                                    .frame(width: 16, height: 16)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(preset.label).font(.caption.bold())
                                    Text(preset.group).font(.caption2).foregroundColor(.secondary)
                                }
                                Spacer()
                                if store.settings.themeId == preset.id {
                                    Image(systemName: "checkmark")
                                        .font(.caption2)
                                        .foregroundColor(.accentColor)
                                }
                            }
                            .padding(7)
                            .background(Color(hex: theme.elevatedHex).opacity(store.settings.themeId == preset.id ? 0.9 : 0.45))
                            .cornerRadius(7)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(6)
            }

            GroupBox("Accent, Vibrancy & Education") {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        Button("Theme Default") {
                            store.updateSettings { $0.accentColor = nil }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        ForEach(AccentSwatch.presets) { sw in
                            Button(action: { store.updateSettings { $0.accentColor = sw.hex } }) {
                                Circle()
                                    .fill(Color(hex: sw.hex))
                                    .frame(width: 18, height: 18)
                                    .overlay(Circle().stroke(.white, lineWidth: store.settings.accentColor == sw.hex ? 2 : 0))
                            }
                            .buttonStyle(.plain)
                            .help(sw.label)
                        }
                    }

                    Picker("Window Backdrop", selection: Binding(
                        get: { store.settings.backdropEffect },
                        set: { val in
                            store.updateSettings { s in
                                s.backdropEffect = val
                                if val != .none && s.surfaceOpacity >= 0.99 {
                                    s.surfaceOpacity = 0.84
                                }
                            }
                        }
                    )) {
                        ForEach(BackdropEffect.allCases) { b in
                            Text(b.label).tag(b)
                        }
                    }

                    Toggle("Also make sidebar, tab bar & top toolbar translucent", isOn: Binding(
                        get: { store.settings.translucentChrome },
                        set: { val in
                            store.updateSettings { s in
                                s.translucentChrome = val
                                if val && s.surfaceOpacity >= 0.99 {
                                    s.surfaceOpacity = 0.84
                                }
                            }
                        }
                    ))
                    .font(.caption)

                    HStack {
                        Text("Surface Opacity: \(Int(store.settings.surfaceOpacity * 100))%")
                            .font(.caption)
                        Slider(value: Binding(
                            get: { store.settings.surfaceOpacity },
                            set: { val in store.updateSettings { $0.surfaceOpacity = val } }
                        ), in: 0.20...1.0)
                    }

                    HStack {
                        Text("Monospace Font Size: \(Int(store.settings.monoFontSize)) pt")
                            .font(.caption)
                        Slider(value: Binding(
                            get: { store.settings.monoFontSize },
                            set: { val in store.updateSettings { $0.monoFontSize = val } }
                        ), in: 10...18, step: 1)
                    }

                    Toggle("Show educational tech badges & tooltips", isOn: Binding(
                        get: { store.settings.showTechBadges },
                        set: { val in store.updateSettings { $0.showTechBadges = val } }
                    ))
                    .font(.caption)
                }
                .padding(6)
            }

            GroupBox("Software Updates") {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("sCosmos v\(UpdateService.currentVersion)")
                            .font(.caption.bold())
                        Text(updateStatusSummary)
                            .font(.caption2)
                            .foregroundColor(.secondary)
                    }
                    Spacer()
                    if store.updateStatus.availableRelease != nil {
                        Button("Install & Restart") {
                            Task { await store.installAvailableUpdate() }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .disabled(store.updateStatus.isBusy)
                    }
                    Button(store.updateStatus == .checking ? "Checking..." : "Check for Updates") {
                        Task { await store.checkForUpdates(manual: true) }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(store.updateStatus.isBusy)
                }
                .padding(6)
            }
        }
    }

    private var updateStatusSummary: String {
        switch store.updateStatus {
        case .idle:
            return "Checks GitHub Releases automatically for new builds."
        case .checking:
            return "Checking GitHub Releases..."
        case .upToDate:
            return "You are running the latest release."
        case .available(let rel):
            return "Update v\(rel.version) available (\(rel.assetName))."
        case .downloading(let rel, let progress):
            if let progress {
                return "Downloading v\(rel.version)... \(Int((progress * 100).rounded()))%"
            }
            return "Downloading v\(rel.version)..."
        case .installing(let rel):
            return "Installing v\(rel.version) and restarting..."
        case .failed(let msg, _):
            return "Update error: \(msg)"
        }
    }

    private func isEmptyOverride(_ ov: ProjectAppearanceOverride) -> Bool {
        ov.themeId == nil && ov.accentColor == nil && ov.surfaceOpacity == nil && ov.ambientEffect == nil && ov.ambientEffectIntensity == nil
    }

    private func saveOverride(_ path: String, _ next: ProjectAppearanceOverride) {
        if isEmptyOverride(next) {
            store.setProjectAppearance(path, override: nil)
        } else {
            store.setProjectAppearance(path, override: next)
        }
    }

    private func projectsTab(theme: CosmosTheme) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            if store.workspaces.isEmpty {
                Text("Open or add a project folder first to configure per-project theme overrides.")
                    .font(.caption)
                    .foregroundColor(.secondary)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 28)
            } else {
                Picker("Project", selection: $selectedProject) {
                    ForEach(store.workspaces) { ws in
                        let k = normalizeProjectPathKey(ws.path)
                        let hasCustom = store.settings.projectAppearances[k].map { !isEmptyOverride($0) } ?? false
                        Text(hasCustom ? "★ \(ws.name) (Custom)" : ws.name).tag(ws.path)
                    }
                }

                if !selectedProject.isEmpty {
                    let key = normalizeProjectPathKey(selectedProject)
                    let cur = store.settings.projectAppearances[key]
                    let resolved = ResolvedAppearance.resolve(settings: store.settings, projectPath: selectedProject)

                    // Live resolved preview banner
                    HStack(spacing: 12) {
                        Circle()
                            .fill(Color(hex: resolved.theme.bgHex))
                            .overlay(Circle().stroke(Color(hex: resolved.accentHex), lineWidth: 2.5))
                            .frame(width: 24, height: 24)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Live Preview: \(resolved.theme.label)")
                                .font(.caption.bold())
                                .foregroundColor(Color(hex: resolved.theme.textPrimaryHex))
                            Text("Accent \(resolved.accentHex) · Opacity \(Int(resolved.surfaceOpacity * 100))% · Ambient: \(resolved.ambientEffect.label)")
                                .font(.caption2)
                                .foregroundColor(Color(hex: resolved.theme.textSecondaryHex))
                        }
                        Spacer()
                        if resolved.hasProjectOverride {
                            Text("CUSTOM")
                                .font(.system(size: 9, weight: .bold, design: .monospaced))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color(hex: resolved.accentHex).opacity(0.22))
                                .foregroundColor(Color(hex: resolved.accentHex))
                                .cornerRadius(4)
                        } else {
                            Text("INHERITED")
                                .font(.system(size: 9, weight: .bold, design: .monospaced))
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Color.secondary.opacity(0.18))
                                .foregroundColor(Color(hex: resolved.theme.textMutedHex))
                                .cornerRadius(4)
                        }
                    }
                    .padding(10)
                    .background(Color(hex: resolved.theme.panelHex).opacity(max(0.45, resolved.surfaceOpacity)))
                    .cornerRadius(8)
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(hex: resolved.accentHex).opacity(0.45), lineWidth: 1))

                    GroupBox("Color Theme Override") {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 155), spacing: 6)], spacing: 6) {
                            Button {
                                var next = cur ?? ProjectAppearanceOverride()
                                next.themeId = nil
                                saveOverride(selectedProject, next)
                            } label: {
                                HStack {
                                    Text("Inherit Global")
                                        .font(.caption.bold())
                                    Spacer()
                                    if cur?.themeId == nil {
                                        Image(systemName: "checkmark").font(.caption2).foregroundColor(.accentColor)
                                    }
                                }
                                .padding(6)
                                .background(Color(hex: theme.elevatedHex).opacity(cur?.themeId == nil ? 0.9 : 0.4))
                                .cornerRadius(6)
                            }
                            .buttonStyle(.plain)

                            ForEach(CosmosTheme.presets) { preset in
                                Button {
                                    var next = cur ?? ProjectAppearanceOverride()
                                    next.themeId = preset.id
                                    saveOverride(selectedProject, next)
                                } label: {
                                    HStack(spacing: 6) {
                                        Circle()
                                            .fill(Color(hex: preset.bgHex))
                                            .overlay(Circle().stroke(Color(hex: preset.accentHex), lineWidth: 1.8))
                                            .frame(width: 14, height: 14)
                                        Text(preset.label).font(.caption).lineLimit(1)
                                        Spacer()
                                        if cur?.themeId == preset.id {
                                            Image(systemName: "checkmark").font(.caption2).foregroundColor(.accentColor)
                                        }
                                    }
                                    .padding(6)
                                    .background(Color(hex: theme.elevatedHex).opacity(cur?.themeId == preset.id ? 0.9 : 0.4))
                                    .cornerRadius(6)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(6)
                    }

                    GroupBox("Accent, Surface Opacity & Ambient Override") {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 8) {
                                Button("Inherit Accent") {
                                    var next = cur ?? ProjectAppearanceOverride()
                                    next.accentColor = nil
                                    saveOverride(selectedProject, next)
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                                ForEach(AccentSwatch.presets) { sw in
                                    Button {
                                        var next = cur ?? ProjectAppearanceOverride()
                                        next.accentColor = sw.hex
                                        saveOverride(selectedProject, next)
                                    } label: {
                                        Circle()
                                            .fill(Color(hex: sw.hex))
                                            .frame(width: 18, height: 18)
                                            .overlay(Circle().stroke(.white, lineWidth: cur?.accentColor == sw.hex ? 2 : 0))
                                    }
                                    .buttonStyle(.plain)
                                    .help(sw.label)
                                }
                            }

                            HStack {
                                Text("Opacity: \(cur?.surfaceOpacity.map { "\(Int($0 * 100))%" } ?? "Inherited (\(Int(store.settings.surfaceOpacity * 100))%)")")
                                    .font(.caption)
                                    .frame(width: 150, alignment: .leading)
                                Slider(value: Binding(
                                    get: { cur?.surfaceOpacity ?? store.settings.surfaceOpacity },
                                    set: { val in
                                        var next = cur ?? ProjectAppearanceOverride()
                                        next.surfaceOpacity = val
                                        saveOverride(selectedProject, next)
                                    }
                                ), in: 0.20...1.0)
                                if cur?.surfaceOpacity != nil {
                                    Button("Reset") {
                                        var next = cur ?? ProjectAppearanceOverride()
                                        next.surfaceOpacity = nil
                                        saveOverride(selectedProject, next)
                                    }
                                    .buttonStyle(.bordered)
                                    .controlSize(.mini)
                                }
                            }

                            Picker("Ambient Mode", selection: Binding(
                                get: { cur?.ambientEffect?.rawValue ?? "__inherit__" },
                                set: { val in
                                    var next = cur ?? ProjectAppearanceOverride()
                                    if val == "__inherit__" {
                                        next.ambientEffect = nil
                                        next.ambientEffectIntensity = nil
                                    } else {
                                        next.ambientEffect = AmbientEffect(rawValue: val)
                                        if next.ambientEffect == .snowfall && next.ambientEffectIntensity == nil {
                                            next.ambientEffectIntensity = 0.6
                                        }
                                    }
                                    saveOverride(selectedProject, next)
                                }
                            )) {
                                Text("Inherit Global (\(store.settings.ambientEffect.label))").tag("__inherit__")
                                ForEach(AmbientEffect.allCases) { m in
                                    Text(m.label).tag(m.rawValue)
                                }
                            }

                            if (cur?.ambientEffect ?? store.settings.ambientEffect) == .snowfall {
                                HStack {
                                    Text("Intensity: \(Int((cur?.ambientEffectIntensity ?? store.settings.ambientEffectIntensity) * 100))%")
                                        .font(.caption)
                                    Slider(value: Binding(
                                        get: { cur?.ambientEffectIntensity ?? store.settings.ambientEffectIntensity },
                                        set: { val in
                                            var next = cur ?? ProjectAppearanceOverride()
                                            next.ambientEffectIntensity = val
                                            saveOverride(selectedProject, next)
                                        }
                                    ), in: 0.15...1.0)
                                }
                            }
                        }
                        .padding(6)
                    }

                    HStack {
                        Spacer()
                        Button("Reset All Overrides for Project") {
                            store.setProjectAppearance(selectedProject, override: nil)
                        }
                        .buttonStyle(.bordered)
                        .disabled(cur == nil)
                    }
                }
            }
        }
    }

    private func docsTab(theme: CosmosTheme) -> some View {
        let storage = store.resolvedDocsStorage
        let hostCandidates = store.activeWorkspaceProjects.isEmpty ? store.workspaces : store.activeWorkspaceProjects

        return VStack(alignment: .leading, spacing: 14) {
            GroupBox("Docs Storage Mode (\(storage.workspaceName ?? "Global"))") {
                VStack(alignment: .leading, spacing: 10) {
                    Picker("Mode", selection: Binding(
                        get: { storage.mode },
                        set: { val in store.setDocsStorageConfig(mode: val) }
                    )) {
                        Text("sCosmos Storage (Default)").tag(DocsStorageMode.dcosmos)
                        Text("Inside Existing Repo").tag(DocsStorageMode.existingRepo)
                        Text("Separate Dedicated Docs Repo").tag(DocsStorageMode.separateRepo)
                    }

                    if storage.mode == .dcosmos {
                        Text("Generated architecture maps, system digests, notes, and saved journeys are stored inside sCosmos's own app storage so your project repositories stay clean.")
                            .font(.caption2)
                            .foregroundColor(.secondary)
                    } else if storage.mode == .existingRepo {
                        if !hostCandidates.isEmpty {
                            Picker("Host Repository", selection: Binding(
                                get: { storage.docsRepoPath ?? hostCandidates.first?.path ?? "" },
                                set: { val in store.setDocsStorageConfig(docsRepoPath: val, updatePath: true) }
                            )) {
                                ForEach(hostCandidates) { ws in
                                    Text(ws.name).tag(ws.path)
                                }
                            }
                        }
                    } else {
                        HStack {
                            Text(storage.docsRepoPath ?? "No separate docs repo selected")
                                .font(.caption.monospaced())
                                .lineLimit(1)
                                .truncationMode(.middle)
                            Spacer()
                            Button("Choose Folder…") {
                                if let url = store.pickFolder(title: "Choose Separate Docs Repo") {
                                    store.setDocsStorageConfig(docsRepoPath: url.path, updatePath: true)
                                }
                            }
                            Button(showCreateDocsRepoForm ? "Hide Form" : "Create Docs Repo…") {
                                showCreateDocsRepoForm.toggle()
                                docsRepoError = nil
                            }
                            .buttonStyle(.bordered)
                        }

                        if showCreateDocsRepoForm {
                            VStack(alignment: .leading, spacing: 8) {
                                TextField("Docs Repo Name", text: $docsRepoName)
                                    .textFieldStyle(.roundedBorder)
                                HStack {
                                    TextField("Parent directory…", text: $docsRepoParent)
                                        .textFieldStyle(.roundedBorder)
                                        .font(.caption.monospaced())
                                    Button("Browse…") {
                                        if let url = store.pickFolder(title: "Parent Folder for Docs Repo") {
                                            docsRepoParent = url.path
                                        }
                                    }
                                }
                                Picker("Template", selection: $docsRepoTemplate) {
                                    Text("Markdown + System Map").tag(ProjectTemplate.markdownDocs)
                                    Text("Astro Starlight").tag(ProjectTemplate.astroStarlight)
                                }
                                if let docsRepoError {
                                    Text(docsRepoError).font(.caption2).foregroundColor(.red)
                                }
                                HStack {
                                    Spacer()
                                    Button("Scaffold & Link Docs Repo") {
                                        let cleanName = docsRepoName.trimmingCharacters(in: .whitespacesAndNewlines)
                                        let cleanParent = docsRepoParent.trimmingCharacters(in: .whitespacesAndNewlines)
                                        guard !cleanName.isEmpty, !cleanParent.isEmpty else {
                                            docsRepoError = "Provide both a repository name and parent directory."
                                            return
                                        }
                                        do {
                                            try store.createSeparateDocsRepo(name: cleanName, parentPath: cleanParent, template: docsRepoTemplate)
                                            showCreateDocsRepoForm = false
                                            docsRepoError = nil
                                        } catch {
                                            docsRepoError = error.localizedDescription
                                        }
                                    }
                                    .buttonStyle(.borderedProminent)
                                    .controlSize(.small)
                                }
                            }
                            .padding(10)
                            .background(Color(hex: theme.elevatedHex).opacity(0.6))
                            .cornerRadius(7)
                        }
                    }

                    // Active docs root summary banner
                    HStack(spacing: 6) {
                        Image(systemName: "doc.text.magnifyingglass")
                            .font(.caption)
                            .foregroundColor(Color(hex: store.appearance.accentHex))
                        Text("Active docs root: \(storage.docsRepoPath ?? "None selected")")
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textSecondaryHex))
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Spacer(minLength: 4)
                        if let activeDocsPath = storage.docsRepoPath {
                            Button("Open Folder") {
                                store.openDocsFolder(activeDocsPath)
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                        }
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(hex: store.appearance.accentHex).opacity(0.10))
                    .cornerRadius(6)

                    Picker("Anchor Storage", selection: Binding(
                        get: { store.settings.anchorStorage },
                        set: { val in store.updateSettings { $0.anchorStorage = val } }
                    )) {
                        Text("Inline (%% @dcosmos-bind)").tag("inline")
                        Text("Sidecar (.dcosmos/anchors.json)").tag("sidecar")
                    }

                    Toggle("Auto-Sync Managed Mermaid Blocks", isOn: Binding(
                        get: { store.settings.autoSyncManagedDocs },
                        set: { val in store.updateSettings { $0.autoSyncManagedDocs = val } }
                    ))
                }
                .padding(6)
            }

            GroupBox("AI Provider & Model") {
                let detectedClis = SystemDigestAndNotes.detectLocalAiClis()
                VStack(alignment: .leading, spacing: 8) {
                    Text("Choose the default local AI CLI provider and optional model override used by Generate Map, Explain Logic, Explain WIP, and Screen Memory actions.")
                        .font(.caption2)
                        .foregroundColor(.secondary)

                    Picker("Default Provider", selection: Binding(
                        get: { store.settings.aiProvider ?? "" },
                        set: { val in store.updateSettings { $0.aiProvider = val.isEmpty ? nil : val } }
                    )) {
                        Text("Auto (first available)").tag("")
                        ForEach(detectedClis) { cli in
                            Text("\(cli.label)\(cli.available ? "" : " (not in PATH)")").tag(cli.id)
                        }
                    }

                    HStack(spacing: 8) {
                        Text("Model Override")
                            .font(.caption)
                            .frame(width: 96, alignment: .leading)
                        TextField(
                            "CLI default (e.g. gpt-5, claude-sonnet-4, gemini-2.5-pro)",
                            text: Binding(
                                get: { store.settings.aiModel ?? "" },
                                set: { val in
                                    let trimmed = val.trimmingCharacters(in: .whitespacesAndNewlines)
                                    store.updateSettings { $0.aiModel = trimmed.isEmpty ? nil : val }
                                }
                            )
                        )
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 11.5, design: .monospaced))
                    }
                }
                .padding(6)
            }

            GroupBox("System Architecture Updates") {
                VStack(alignment: .leading, spacing: 8) {
                    Toggle("Update the system architecture with AI after a push", isOn: Binding(
                        get: { store.settings.autoUpdateArchitecture },
                        set: { val in store.updateSettings { $0.autoUpdateArchitecture = val } }
                    ))
                    Text("sCosmos compares each project's origin branch with the commit saved in docs/architecture.md, while it is open and when it starts. When this is off, the top bar shows a button for new pushes and you start the update yourself. The AI reads your projects but cannot change them.")
                        .font(.caption2)
                        .foregroundColor(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(6)
            }

            if !hostCandidates.isEmpty {
                GroupBox("Per-Repository Docs Overrides") {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Override the default docs location for individual repositories.")
                            .font(.caption2)
                            .foregroundColor(.secondary)

                        ForEach(hostCandidates) { ws in
                            let key = normalizeProjectPathKey(ws.path)
                            let override = store.settings.projectDocsStorage[key]
                            let modeTag = override?.docsStorageMode.rawValue ?? "inherit"
                            HStack(spacing: 8) {
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(ws.name)
                                        .font(.system(size: 11.5, weight: .medium))
                                    if let customPath = override?.docsRepoPath, !customPath.isEmpty {
                                        Text(customPath)
                                            .font(.system(size: 9.5, design: .monospaced))
                                            .foregroundColor(.secondary)
                                            .lineLimit(1)
                                            .truncationMode(.middle)
                                    }
                                }
                                Spacer(minLength: 8)
                                Picker("", selection: Binding(
                                    get: { modeTag },
                                    set: { val in
                                        switch val {
                                        case "inherit":
                                            store.setProjectDocsStorage(ws.path, override: nil)
                                        case "dcosmos":
                                            store.setProjectDocsStorage(ws.path, override: ProjectDocsStorageOverride(docsStorageMode: .dcosmos))
                                        case "existingRepo":
                                            store.setProjectDocsStorage(ws.path, override: ProjectDocsStorageOverride(docsStorageMode: .existingRepo, docsRepoPath: ws.path))
                                        case "separateRepo":
                                            let existingPath = override?.docsRepoPath ?? store.settings.docsRepoPath
                                            store.setProjectDocsStorage(ws.path, override: ProjectDocsStorageOverride(docsStorageMode: .separateRepo, docsRepoPath: existingPath))
                                        default:
                                            break
                                        }
                                    }
                                )) {
                                    Text("Inherit Default").tag("inherit")
                                    Text("sCosmos Storage").tag("dcosmos")
                                    Text("Inside Repo").tag("existingRepo")
                                    Text("Separate Folder").tag("separateRepo")
                                }
                                .labelsHidden()
                                .frame(width: 150)

                                if override?.docsStorageMode == .separateRepo {
                                    Button("Folder…") {
                                        if let url = store.pickFolder(title: "Docs Folder for \(ws.name)") {
                                            store.setProjectDocsStorage(
                                                ws.path,
                                                override: ProjectDocsStorageOverride(docsStorageMode: .separateRepo, docsRepoPath: url.path)
                                            )
                                        }
                                    }
                                    .buttonStyle(.bordered)
                                    .controlSize(.mini)
                                }
                            }
                        }
                    }
                    .padding(6)
                }
            }

            GroupBox {
                VStack(alignment: .leading, spacing: 6) {
                    if store.settings.workspaceRoots.isEmpty {
                        Text("No workspace scan folders added yet. Add a root directory (e.g. ~/Developer) to auto-discover repositories.")
                            .font(.caption2)
                            .foregroundColor(.secondary)
                            .padding(.vertical, 4)
                    } else {
                        ForEach(store.settings.workspaceRoots, id: \.self) { root in
                            HStack {
                                Text(root).font(.caption.monospaced()).lineLimit(1).truncationMode(.middle)
                                Spacer()
                                Button(action: { store.removeWorkspaceRoot(root) }) {
                                    Image(systemName: "trash").font(.caption)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    HStack {
                        TextField("Add folder path…", text: $wsDraft)
                            .textFieldStyle(.roundedBorder)
                            .onSubmit {
                                let clean = wsDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                                if !clean.isEmpty {
                                    store.addWorkspaceRoot(clean)
                                    wsDraft = ""
                                }
                            }
                        Button("Browse…") {
                            if let url = store.pickFolder(title: "Add Workspace Scan Folder") {
                                store.addWorkspaceRoot(url.path)
                            }
                        }
                        Button("Add") {
                            store.addWorkspaceRoot(wsDraft)
                            wsDraft = ""
                        }
                        .disabled(wsDraft.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
                .padding(6)
            } label: {
                HStack {
                    Text("Workspace Scan Folders")
                    Spacer()
                    Button(action: { store.rescanWorkspaces() }) {
                        Label("Rescan All", systemImage: "arrow.clockwise")
                            .font(.caption2)
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.mini)
                    .disabled(store.loading)
                }
            }
        }
    }
}

// MARK: - Add / Create Project Modal (`⌘O` / `⌘N`)

struct AddProjectView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var tab: AddProjectTab = .open
    @State private var existingPath: String = ""
    @State private var wsDraft: String = ""
    @State private var newName: String = "my-system-docs"
    @State private var parentURL: URL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Developer")
    @State private var template: ProjectTemplate = .markdownDocs
    @State private var initGit: Bool = true
    @State private var errorText: String?

    private let templateCards: [(id: ProjectTemplate, title: String, badge: String, desc: String)] = [
        (.markdownDocs, "Markdown + ADRs", "DOCS", "Creates docs/architecture.md with a managed Mermaid block and .dcosmos/config.toml."),
        (.astroStarlight, "Astro Starlight (.mdx)", "SITE", "Scaffolds src/content/docs/architecture.mdx ready for Astro Starlight documentation sites."),
        (.initExisting, "Initialize Existing Folder", "INIT", "Adds .dcosmos/config.toml and docs/architecture.md to an existing repository without overwriting code."),
    ]

    var body: some View {
        let activeGroup = store.activeWorkspaceGroup

        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Add or Create sCosmos Project")
                    .font(.headline)
                Spacer()
                Button("Close") { store.addProjectOpen = false }
                    .keyboardShortcut(.cancelAction)
            }

            if let group = activeGroup {
                HStack(spacing: 6) {
                    Image(systemName: "square.stack.3d.up")
                        .font(.caption)
                        .foregroundColor(Color(hex: store.appearance.accentHex))
                    Text("Target workspace: \(group.name)")
                        .font(.caption.bold())
                    Spacer()
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Color(hex: store.appearance.accentHex).opacity(0.14))
                .cornerRadius(6)
            }

            Picker("", selection: $tab) {
                Text("Open Existing").tag(AddProjectTab.open)
                Text("Create New").tag(AddProjectTab.create)
                Text("Workspace Folders").tag(AddProjectTab.workspace)
            }
            .pickerStyle(.segmented)

            switch tab {
            case .open:
                HStack {
                    TextField("Repository or docs folder path…", text: $existingPath)
                        .textFieldStyle(.roundedBorder)
                        .onSubmit {
                            let clean = existingPath.trimmingCharacters(in: .whitespacesAndNewlines)
                            if !clean.isEmpty { store.addExistingProject(clean) }
                        }
                    Button("Browse…") {
                        if let url = store.pickFolder(title: "Open Project Folder") {
                            existingPath = url.path
                        }
                    }
                }
                HStack {
                    Spacer()
                    Button(activeGroup.map { "Add to \"\($0.name)\"" } ?? "Open Project") {
                        store.addExistingProject(existingPath)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(existingPath.trimmingCharacters(in: .whitespaces).isEmpty)
                }

            case .create:
                VStack(alignment: .leading, spacing: 6) {
                    Text("TEMPLATE")
                        .font(.system(size: 9.5, weight: .bold))
                        .foregroundColor(.secondary)
                    ForEach(templateCards, id: \.id) { card in
                        let selected = template == card.id
                        Button {
                            template = card.id
                        } label: {
                            HStack(alignment: .top, spacing: 8) {
                                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                                    .foregroundColor(selected ? Color(hex: store.appearance.accentHex) : .secondary)
                                    .padding(.top, 2)
                                VStack(alignment: .leading, spacing: 2) {
                                    HStack(spacing: 6) {
                                        Text(card.title).font(.caption.bold())
                                        Text(card.badge)
                                            .font(.system(size: 8.5, weight: .bold, design: .monospaced))
                                            .padding(.horizontal, 5)
                                            .padding(.vertical, 1)
                                            .background(Color(hex: store.appearance.accentHex).opacity(0.18))
                                            .cornerRadius(4)
                                    }
                                    Text(card.desc)
                                        .font(.caption2)
                                        .foregroundColor(.secondary)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                                Spacer()
                            }
                            .padding(8)
                            .background(Color(hex: store.theme.elevatedHex).opacity(selected ? 0.9 : 0.4))
                            .cornerRadius(7)
                            .overlay(
                                RoundedRectangle(cornerRadius: 7)
                                    .stroke(selected ? Color(hex: store.appearance.accentHex).opacity(0.7) : Color.clear, lineWidth: 1)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }

                if template != .initExisting {
                    TextField("Project Name", text: $newName)
                        .textFieldStyle(.roundedBorder)
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(template == .initExisting ? "Existing Repository Folder" : "Parent Directory")
                        .font(.caption2.bold())
                        .foregroundColor(.secondary)
                    HStack {
                        Text(parentURL.path).font(.caption.monospaced()).lineLimit(1).truncationMode(.middle)
                        Spacer()
                        Button("Choose Folder…") {
                            let title = template == .initExisting ? "Existing Repository Folder" : "Parent Folder"
                            if let url = store.pickFolder(title: title) {
                                parentURL = url
                            }
                        }
                    }
                }

                Toggle("Initialize Git repository (git init -b main)", isOn: $initGit)
                    .font(.caption)

                if let errorText {
                    Text(errorText).font(.caption).foregroundColor(.red)
                }
                HStack {
                    Spacer()
                    Button(activeGroup.map { "Create & Add to \"\($0.name)\"" } ?? "Create & Open") {
                        do {
                            try store.createProject(parentURL: parentURL, name: newName, template: template, initGit: initGit)
                            store.addProjectOpen = false
                        } catch {
                            errorText = error.localizedDescription
                        }
                    }
                    .buttonStyle(.borderedProminent)
                }

            case .workspace:
                if store.settings.workspaceRoots.isEmpty {
                    Text("No workspace scan folders configured yet. Add a folder below to automatically discover repositories.")
                        .font(.caption)
                        .foregroundColor(.secondary)
                        .padding(.vertical, 6)
                } else {
                    ForEach(store.settings.workspaceRoots, id: \.self) { root in
                        HStack {
                            Text(root).font(.caption.monospaced()).lineLimit(1).truncationMode(.middle)
                            Spacer()
                            Button("Remove") { store.removeWorkspaceRoot(root) }
                                .buttonStyle(.bordered)
                                .controlSize(.mini)
                        }
                    }
                }
                HStack {
                    TextField("Enter workspace folder path…", text: $wsDraft)
                        .textFieldStyle(.roundedBorder)
                        .onSubmit {
                            let clean = wsDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                            if !clean.isEmpty {
                                store.addWorkspaceRoot(clean)
                                wsDraft = ""
                            }
                        }
                    Button("Add") {
                        store.addWorkspaceRoot(wsDraft)
                        wsDraft = ""
                    }
                    .disabled(wsDraft.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                Button("Add Workspace Scan Folder…") {
                    if let url = store.pickFolder(title: "Add Workspace Folder") {
                        store.addWorkspaceRoot(url.path)
                    }
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(18)
        .frame(width: 520)
        .onAppear {
            tab = store.addProjectInitialTab
            if let firstRoot = store.settings.workspaceRoots.first, !firstRoot.isEmpty {
                parentURL = URL(fileURLWithPath: firstRoot)
            }
        }
    }
}

// MARK: - Docs Doctor & CI Hooks & Debug Console

struct DocsDoctorView: View {
    @EnvironmentObject var store: ObservatoryStore

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                if let doc = store.doctor {
                    Text("Docs Doctor — Health Score: \(doc.healthScore)%")
                        .font(.headline)
                } else {
                    Text("Docs Doctor")
                        .font(.headline)
                }
                Spacer()
                Button("Done") { store.doctorOpen = false }
                    .keyboardShortcut(.cancelAction)
            }
            if let doc = store.doctor {
                HStack(spacing: 12) {
                    statBox("Indexed", "\(doc.totalFilesIndexed)")
                    statBox("Cache Hits", "\(doc.cacheHitCount)")
                    statBox("Doc Files", "\(doc.totalDocFiles)")
                    statBox("Drifted", "\(doc.driftedBlocks)")
                }
                ForEach(doc.checks) { check in
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: check.status == "ok" ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                            .foregroundColor(check.status == "ok" ? .green : .orange)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(check.label).font(.caption.bold())
                            Text(check.detail).font(.caption2).foregroundColor(.secondary)
                        }
                    }
                }
            } else {
                VStack(spacing: 8) {
                    Image(systemName: "stethoscope")
                        .font(.system(size: 24))
                        .foregroundColor(.secondary)
                    Text("No diagnostics report yet.")
                        .font(.callout.bold())
                    Text("Open a project repository and refresh to run Docs Doctor health checks.")
                        .font(.caption)
                        .foregroundColor(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 24)
            }
        }
        .padding(18)
        .frame(width: 460)
    }

    private func statBox(_ label: String, _ value: String) -> some View {
        VStack(spacing: 2) {
            Text(label).font(.caption2).foregroundColor(.secondary)
            Text(value).font(.title3.bold().monospacedDigit())
        }
        .frame(maxWidth: .infinity)
        .padding(8)
        .background(Color.secondary.opacity(0.12))
        .cornerRadius(7)
    }
}

struct CiHooksView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var busyAction: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Git Hooks & CI/CD Sync")
                    .font(.headline)
                if busyAction != nil {
                    ProgressView().controlSize(.small)
                }
                Spacer()
                Button("Close") { store.ciHooksOpen = false }
                    .keyboardShortcut(.cancelAction)
            }
            Text("Keep documentation and Mermaid blueprints synchronized on local commits, pushes, and GitHub Actions.")
                .font(.caption)
                .foregroundColor(.secondary)

            if let repo = store.activeRepo {
                let url = URL(fileURLWithPath: repo)
                HStack {
                    Button(busyAction == "pre-push" ? "Installing…" : "Install pre-push Hook") {
                        runAction(id: "pre-push") {
                            let p = try DocsEngine.installRepoHook(at: url, mode: "pre-push")
                            return "Installed \(p)"
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(busyAction != nil)

                    Button(busyAction == "post-commit" ? "Installing…" : "Install post-commit Hook") {
                        runAction(id: "post-commit") {
                            let p = try DocsEngine.installRepoHook(at: url, mode: "post-commit")
                            return "Installed \(p)"
                        }
                    }
                    .buttonStyle(.bordered)
                    .disabled(busyAction != nil)
                }
                Button(busyAction == "ci" ? "Generating…" : "Generate .github/workflows/dcosmos-docs.yml") {
                    runAction(id: "ci") {
                        let p = try DocsEngine.generateCiWorkflow(at: url)
                        return "Generated \(p)"
                    }
                }
                .buttonStyle(.bordered)
                .disabled(busyAction != nil)
            } else {
                Text("Open a project first to install Git hooks or CI workflows.").font(.caption)
            }
        }
        .padding(18)
        .frame(width: 460)
    }

    private func runAction(id: String, work: @escaping () throws -> String) {
        busyAction = id
        Task {
            do {
                let msg = try await Task.detached(priority: .userInitiated) {
                    try work()
                }.value
                await MainActor.run {
                    busyAction = nil
                    store.appendDebugLog(source: "system", level: "info", message: msg)
                    store.showToast(msg)
                }
            } catch {
                await MainActor.run {
                    busyAction = nil
                    let errMsg = "Hook/CI error: \(error.localizedDescription)"
                    store.appendDebugLog(source: "system", level: "error", message: errMsg)
                    store.showToast(errMsg)
                }
            }
        }
    }
}

private enum DebugLogFilter: String, CaseIterable, Identifiable {
    case all = "All"
    case agent = "Agent"
    case watcher = "Watcher"
    case system = "System"
    case warnErr = "Warnings/Errors"
    var id: String { rawValue }
}

struct DebugConsoleView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var filter: DebugLogFilter = .all

    private static let timeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "HH:mm:ss"
        return f
    }()

    private var filteredLogs: [DebugLogEntry] {
        switch filter {
        case .all:
            return store.debugLogs
        case .agent:
            return store.debugLogs.filter { $0.source.lowercased() == "agent" }
        case .watcher:
            return store.debugLogs.filter { $0.source.lowercased() == "watcher" }
        case .system:
            return store.debugLogs.filter { $0.source.lowercased() == "system" }
        case .warnErr:
            return store.debugLogs.filter {
                let lvl = $0.level.lowercased()
                return lvl == "warn" || lvl == "warning" || lvl == "error" || lvl == "stderr"
            }
        }
    }

    var body: some View {
        let theme = store.theme
        let visible = filteredLogs

        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Label("Debug & Agent Console (\(visible.count)/\(store.debugLogs.count))", systemImage: "terminal")
                    .font(.caption.bold())

                HStack(spacing: 2) {
                    ForEach(DebugLogFilter.allCases) { f in
                        let active = filter == f
                        Button(f.rawValue) { filter = f }
                            .buttonStyle(.plain)
                            .font(.system(size: 10, weight: active ? .semibold : .regular))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(active ? Color(hex: store.appearance.accentHex).opacity(0.22) : Color.clear)
                            .foregroundColor(active ? Color(hex: theme.textPrimaryHex) : Color(hex: theme.textMutedHex))
                            .cornerRadius(4)
                    }
                }
                .padding(.leading, 6)

                Spacer()

                Button("Copy") {
                    let text = visible.map { entry in
                        "[\(formatTime(entry.timestampMs))] [\(entry.source)/\(entry.level)] \(entry.message)"
                    }.joined(separator: "\n")
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(text, forType: .string)
                    store.showToast("Copied \(visible.count) log line(s)")
                }
                .buttonStyle(.plain)
                .font(.caption2)
                .disabled(visible.isEmpty)

                Button("Clear") { store.debugLogs.removeAll() }
                    .buttonStyle(.plain)
                    .font(.caption2)

                Button(action: { store.debugConsoleOpen = false }) {
                    Image(systemName: "xmark")
                        .font(.caption2)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(Color(hex: theme.elevatedHex))

            ScrollViewReader { proxy in
                ScrollView {
                    if visible.isEmpty {
                        Text(store.debugLogs.isEmpty ? "No console logs yet." : "No logs match filter \"\(filter.rawValue)\".")
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                    } else {
                        LazyVStack(alignment: .leading, spacing: 3) {
                            ForEach(visible) { entry in
                                let lvlColor = levelColor(entry.level)
                                HStack(alignment: .top, spacing: 6) {
                                    Text("[\(formatTime(entry.timestampMs))]")
                                        .font(.system(size: 10, design: .monospaced))
                                        .foregroundColor(Color(hex: theme.textMutedHex))
                                    Text("[\(entry.source)/\(entry.level)]")
                                        .font(.system(size: 10, weight: .semibold, design: .monospaced))
                                        .foregroundColor(lvlColor)
                                    Text(entry.message)
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .foregroundColor(lvlColor == Color(hex: store.appearance.accentHex) ? Color(hex: theme.textSecondaryHex) : lvlColor.opacity(0.95))
                                        .textSelection(.enabled)
                                    Spacer()
                                }
                                .id(entry.id)
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                    }
                }
                .frame(height: 145)
                .background(Color(hex: theme.bgHex))
                .onChange(of: visible.last?.id) { lastId in
                    if let lastId {
                        withAnimation(.easeOut(duration: 0.12)) {
                            proxy.scrollTo(lastId, anchor: .bottom)
                        }
                    }
                }
            }
        }
    }

    private func formatTime(_ ms: Int64) -> String {
        Self.timeFormatter.string(from: Date(timeIntervalSince1970: Double(ms) / 1000.0))
    }

    private func levelColor(_ level: String) -> Color {
        switch level.lowercased() {
        case "error", "stderr":
            return Color(hex: "#FB7185")
        case "warn", "warning":
            return Color(hex: "#FBBF24")
        default:
            return Color(hex: store.appearance.accentHex)
        }
    }
}

// MARK: - Ambient Snowfall Overlay (72 Parallax Flakes + Dynamic Melting Snowdrifts)

struct AmbientSnowfallView: View {
    let intensity: Double
    var isBusy: Bool = false
    var activityPulse: Int = 0

    @State private var driftLevel: Double = 0.22
    @State private var lastPulseMeltAt: Date = .distantPast

    private var reduceMotion: Bool {
        NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    }

    var body: some View {
        let clamped = min(1.0, max(0.15, intensity))
        Group {
            if reduceMotion {
                Canvas { ctx, size in
                    drawScene(ctx: ctx, size: size, t: 0, intensity: clamped, drift: 0.28)
                }
            } else {
                TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { timeline in
                    let t = timeline.date.timeIntervalSinceReferenceDate
                    let pulseMelting = timeline.date.timeIntervalSince(lastPulseMeltAt) < 1.8
                    let effectiveDrift = (isBusy || pulseMelting)
                        ? max(0.08, driftLevel * 0.55)
                        : driftLevel
                    Canvas { ctx, size in
                        drawScene(ctx: ctx, size: size, t: t, intensity: clamped, drift: effectiveDrift)
                    }
                }
                .task(id: "\(isBusy)-\(activityPulse)") {
                    while !Task.isCancelled {
                        try? await Task.sleep(nanoseconds: 280_000_000)
                        guard !Task.isCancelled else { break }
                        let pulseMelting = Date().timeIntervalSince(lastPulseMeltAt) < 1.8
                        if isBusy || pulseMelting {
                            driftLevel = max(0.06, driftLevel - 0.035)
                        } else {
                            let target = 0.35 + clamped * 0.55
                            driftLevel = min(target, driftLevel + 0.008)
                        }
                    }
                }
            }
        }
        .onChange(of: activityPulse) { _ in
            lastPulseMeltAt = Date()
        }
        .allowsHitTesting(false)
    }

    private func drawScene(ctx: GraphicsContext, size: CGSize, t: Double, intensity: Double, drift: Double) {
        let w = max(1, size.width)
        let h = max(1, size.height)

        // 1. Dual-wave bottom snowdrifts (far bank + near bank)
        let maxDriftH = (18.0 + 34.0 * intensity) * drift
        if maxDriftH > 1.0 {
            drawWaveBank(
                ctx: ctx,
                width: w,
                height: h,
                baseHeight: maxDriftH * 0.85,
                amp: maxDriftH * 0.38,
                freq: 2.2,
                phase: 0.4 + t * 0.08,
                color: .white.opacity(0.16 * intensity)
            )
            drawWaveBank(
                ctx: ctx,
                width: w,
                height: h,
                baseHeight: maxDriftH * 0.55,
                amp: maxDriftH * 0.28,
                freq: 3.1,
                phase: 1.9 - t * 0.06,
                color: .white.opacity(0.26 * intensity)
            )
        }

        // 2. 72 depth-layered parallax snowflakes (3 layers: far, mid, near)
        let flakeCount = 72
        for i in 0..<flakeCount {
            let layer = i % 3 // 0 = far, 1 = mid, 2 = near
            let seed = Double(i) * 19.37 + 3.1
            let speedBase = layer == 0 ? 14.0 : (layer == 1 ? 26.0 : 42.0)
            let speed = speedBase + Double((i * 7) % 11) * (layer == 2 ? 2.1 : 1.2)
            let swayAmp = layer == 0 ? 9.0 : (layer == 1 ? 16.0 : 26.0)
            let swayFreq = layer == 0 ? 0.45 : (layer == 1 ? 0.72 : 1.05)

            let normX = (sin(seed * 1.7) * 0.5 + 0.5)
            let x = (normX * w + sin(t * swayFreq + seed) * swayAmp).truncatingRemainder(dividingBy: w)
            let wrappedX = x < 0 ? x + w : x
            let y = (t * speed + seed * 47.0).truncatingRemainder(dividingBy: max(100, h + 16)) - 8

            let r: Double = layer == 0 ? 1.1 : (layer == 1 ? 1.85 : 2.75)
            let alpha: Double = (layer == 0 ? 0.22 : (layer == 1 ? 0.36 : 0.52)) * intensity
            ctx.fill(
                Path(ellipseIn: CGRect(x: wrappedX, y: y, width: r * 2, height: r * 2)),
                with: .color(.white.opacity(alpha))
            )
        }
    }

    private func drawWaveBank(
        ctx: GraphicsContext,
        width: CGFloat,
        height: CGFloat,
        baseHeight: Double,
        amp: Double,
        freq: Double,
        phase: Double,
        color: Color
    ) {
        var path = Path()
        path.move(to: CGPoint(x: 0, y: height))
        let steps = 32
        for s in 0...steps {
            let frac = Double(s) / Double(steps)
            let x = frac * width
            let y = height - baseHeight - sin(frac * .pi * freq + phase) * amp
            path.addLine(to: CGPoint(x: x, y: y))
        }
        path.addLine(to: CGPoint(x: width, y: height))
        path.closeSubpath()
        ctx.fill(path, with: .color(color))
    }
}

// MARK: - Detached Pop-out Window Views

struct DetachedCanvasWindowView: View {
    let payload: DetachedCanvasPayload
    @EnvironmentObject var store: ObservatoryStore
    @State private var graph: BlueprintGraph?
    @State private var selectedNodeId: String?
    @State private var currentLens: DiagramLens = .c4Container
    @State private var loading: Bool = false

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex
        let repoName = URL(fileURLWithPath: payload.repoPath).lastPathComponent

        ZStack {
            Color(hex: theme.bgHex)

            VStack(spacing: 0) {
                // Themed detached-topbar
                HStack(spacing: 10) {
                    BrandLogoView(size: 22)
                    Text(repoName)
                        .font(.system(size: 12.5, weight: .bold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                    if let scope = payload.scope, !scope.isEmpty {
                        Text(scope)
                            .font(.system(size: 10, design: .monospaced))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color(hex: accent).opacity(0.18))
                            .foregroundColor(Color(hex: accent))
                            .cornerRadius(4)
                    }
                    Spacer()
                    Picker("Lens", selection: $currentLens) {
                        ForEach(DiagramLens.allCases) { l in
                            Text(l.label).tag(l)
                        }
                    }
                    .labelsHidden()
                    .frame(width: 145)
                    .controlSize(.small)
                    .onChange(of: currentLens) { newLens in
                        load(lens: newLens)
                    }
                    Button(action: { load(lens: currentLens) }) {
                        if loading {
                            ProgressView().controlSize(.mini)
                        } else {
                            Image(systemName: "arrow.clockwise")
                                .font(.system(size: 12))
                        }
                    }
                    .buttonStyle(.plain)
                    .help("Refresh detached blueprint")
                }
                .padding(.horizontal, 12)
                .frame(height: 40)
                .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
                .overlay(alignment: .bottom) {
                    Rectangle().fill(store.appearance.borderSubtleColor).frame(height: 1)
                }

                Group {
                    if let graph {
                        BlueprintCanvasView(
                            graph: graph,
                            selectedNodeId: selectedNodeId,
                            blastMode: false,
                            showPorts: store.showPorts,
                            theme: theme,
                            accentHex: accent,
                            paneId: "detached",
                            onSelectNode: { selectedNodeId = $0 },
                            onPinNode: { _, _, _ in },
                            onSwitchLens: { newLens in
                                currentLens = newLens
                                load(lens: newLens)
                            },
                            onInspectInSystem: { _ in },
                            onSplitPane: { _, _ in },
                            onPopOut: { _, _ in }
                        )
                    } else {
                        ProgressView("Loading blueprint…")
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
            }

            if store.appearance.ambientEffect == .snowfall {
                AmbientSnowfallView(
                    intensity: store.appearance.ambientEffectIntensity,
                    isBusy: loading,
                    activityPulse: store.activityPulse
                )
            }
        }
        .foregroundColor(Color(hex: theme.textPrimaryHex))
        .preferredColorScheme(theme.isLight ? .light : .dark)
        .onAppear {
            currentLens = payload.lens
            load(lens: payload.lens)
        }
    }

    private func load(lens: DiagramLens) {
        loading = true
        let repoPath = payload.repoPath
        let scope = payload.scope
        Task.detached(priority: .userInitiated) {
            let url = URL(fileURLWithPath: repoPath)
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: lens, scope: scope)
            BlueprintLayoutEngine.layout(graph: &g)
            let built = g
            await MainActor.run {
                graph = built
                loading = false
            }
        }
    }
}

struct DetachedSystemWindowView: View {
    let payload: DetachedSystemPayload
    @EnvironmentObject var store: ObservatoryStore

    var body: some View {
        SystemArchitectureView(overrideRepoPath: payload.repoPath)
            .environmentObject(store)
    }
}

struct DetachedDocWindowView: View {
    let payload: DetachedDocPayload
    @EnvironmentObject var store: ObservatoryStore

    var body: some View {
        let theme = store.theme
        let accent = store.appearance.accentHex
        let repoName = URL(fileURLWithPath: payload.repoPath).lastPathComponent

        ZStack {
            Color(hex: theme.bgHex)

            VStack(spacing: 0) {
                HStack(spacing: 10) {
                    BrandLogoView(size: 22)
                    Text(repoName)
                        .font(.system(size: 12.5, weight: .bold))
                        .foregroundColor(Color(hex: theme.textPrimaryHex))
                    Text(payload.docRelPath)
                        .font(.system(size: 10.5, design: .monospaced))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color(hex: accent).opacity(0.16))
                        .foregroundColor(Color(hex: accent))
                        .cornerRadius(4)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Spacer()
                }
                .padding(.horizontal, 12)
                .frame(height: 40)
                .background(Color(hex: theme.panelHex).opacity(store.appearance.chromeAlpha))
                .overlay(alignment: .bottom) {
                    Rectangle().fill(store.appearance.borderSubtleColor).frame(height: 1)
                }

                DocReaderView(
                    repoPath: payload.repoPath,
                    docRelPath: payload.docRelPath,
                    theme: theme,
                    accentHex: accent
                )
            }

            if store.appearance.ambientEffect == .snowfall {
                AmbientSnowfallView(
                    intensity: store.appearance.ambientEffectIntensity,
                    isBusy: store.loading,
                    activityPulse: store.activityPulse
                )
            }
        }
        .foregroundColor(Color(hex: theme.textPrimaryHex))
        .preferredColorScheme(theme.isLight ? .light : .dark)
    }
}
