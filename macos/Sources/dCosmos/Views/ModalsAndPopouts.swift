import AppKit
import dCosmosCore
import SwiftUI

// MARK: - Command Palette (`⌘K`) with System & Logic Omni-Search

struct CommandPaletteView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var query: String = ""
    @State private var hits: [SystemSearchHit] = []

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
                Image(systemName: "magnifyingglass")
                    .foregroundColor(Color(hex: accent))
                TextField("Search services, handlers, KV/DB bindings, memories, or commands…", text: $query)
                    .textFieldStyle(.plain)
                    .font(.body)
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
                        Text("SYSTEM & LOGIC MATCHES")
                            .font(.caption2.bold())
                            .foregroundColor(Color(hex: theme.textMutedHex))
                            .padding(.horizontal, 10)
                            .padding(.top, 6)

                        ForEach(hits) { hit in
                            Button(action: { navigateToHit(hit) }) {
                                HStack(spacing: 8) {
                                    Text(hit.zone.uppercased())
                                        .font(.system(size: 9, weight: .bold, design: .monospaced))
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 2)
                                        .background(Color(hex: accent).opacity(0.2))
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
                }
                .padding(.bottom, 10)
            }
            .frame(maxHeight: 360)
        }
        .frame(width: 580)
        .background(Color(hex: theme.panelHex))
        .onChange(of: query) { q in
            let trimmed = q.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.count < 2 {
                hits = []
                return
            }
            var paths = store.activeWorkspaceProjects.map { $0.path }
            if paths.isEmpty, let r = store.activeRepo { paths = [r] }
            hits = SystemSearchEngine.searchProjects(projectPaths: paths, query: trimmed, limit: 20)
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

    var body: some View {
        let theme = store.theme

        VStack(spacing: 0) {
            HStack {
                Label("dCosmos Settings — Themes, Modes & Workspace", systemImage: "gearshape.fill")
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
                        projectsTab
                    case .docs:
                        docsTab
                    }
                }
                .padding(16)
            }
        }
        .frame(width: 680, height: 540)
        .onAppear {
            tab = store.settingsInitialTab
            selectedProject = store.settingsFocusProject ?? store.activeRepo ?? store.workspaces.first?.path ?? ""
        }
    }

    private func appearanceTab(theme: CosmosTheme) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            GroupBox("Seasonal & Ambient Effects") {
                VStack(alignment: .leading, spacing: 8) {
                    Picker("Ambient Mode", selection: Binding(
                        get: { store.settings.ambientEffect },
                        set: { val in store.updateSettings { $0.ambientEffect = val } }
                    )) {
                        ForEach(AmbientEffect.allCases) { m in
                            Text(m.label).tag(m)
                        }
                    }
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

            GroupBox("Accent & Vibrancy") {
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
                        set: { val in store.updateSettings { $0.backdropEffect = val } }
                    )) {
                        ForEach(BackdropEffect.allCases) { b in
                            Text(b.label).tag(b)
                        }
                    }

                    HStack {
                        Text("Surface Opacity: \(Int(store.settings.surfaceOpacity * 100))%")
                            .font(.caption)
                        Slider(value: Binding(
                            get: { store.settings.surfaceOpacity },
                            set: { val in store.updateSettings { $0.surfaceOpacity = val } }
                        ), in: 0.60...1.0)
                    }

                    HStack {
                        Text("Monospace Font Size: \(Int(store.settings.monoFontSize)) pt")
                            .font(.caption)
                        Slider(value: Binding(
                            get: { store.settings.monoFontSize },
                            set: { val in store.updateSettings { $0.monoFontSize = val } }
                        ), in: 10...18, step: 1)
                    }
                }
                .padding(6)
            }

            GroupBox("Software Updates") {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("dCosmos v\(UpdateService.currentVersion)")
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

    private var projectsTab: some View {
        VStack(alignment: .leading, spacing: 12) {
            Picker("Project", selection: $selectedProject) {
                ForEach(store.workspaces) { ws in
                    Text(ws.name).tag(ws.path)
                }
            }
            if !selectedProject.isEmpty {
                let key = normalizeProjectPathKey(selectedProject)
                let cur = store.settings.projectAppearances[key]
                Picker("Theme Override", selection: Binding(
                    get: { cur?.themeId ?? "__inherit__" },
                    set: { val in
                        var next = cur ?? ProjectAppearanceOverride()
                        next.themeId = (val == "__inherit__") ? nil : val
                        store.setProjectAppearance(selectedProject, override: next)
                    }
                )) {
                    Text("Inherit Global Theme").tag("__inherit__")
                    ForEach(CosmosTheme.presets) { t in
                        Text(t.label).tag(t.id)
                    }
                }

                Button("Reset Override for Project") {
                    store.setProjectAppearance(selectedProject, override: nil)
                }
                .buttonStyle(.bordered)
            }
        }
    }

    private var docsTab: some View {
        let storage = store.resolvedDocsStorage
        return VStack(alignment: .leading, spacing: 14) {
            GroupBox("Docs Storage Mode (\(storage.workspaceName ?? "Global"))") {
                VStack(alignment: .leading, spacing: 8) {
                    Picker("Mode", selection: Binding(
                        get: { storage.mode },
                        set: { val in store.setDocsStorageConfig(mode: val) }
                    )) {
                        Text("Inside Existing Repo").tag(DocsStorageMode.existingRepo)
                        Text("Separate Dedicated Docs Repo").tag(DocsStorageMode.separateRepo)
                    }

                    if storage.mode == .separateRepo {
                        HStack {
                            Text(storage.docsRepoPath ?? "No separate docs repo selected")
                                .font(.caption.monospaced())
                                .lineLimit(1)
                            Spacer()
                            Button("Choose Folder…") {
                                if let url = store.pickFolder(title: "Choose Separate Docs Repo") {
                                    store.setDocsStorageConfig(docsRepoPath: url.path, updatePath: true)
                                }
                            }
                        }
                    }

                    Toggle("Auto-Sync Managed Mermaid Blocks", isOn: Binding(
                        get: { store.settings.autoSyncManagedDocs },
                        set: { val in store.updateSettings { $0.autoSyncManagedDocs = val } }
                    ))
                }
                .padding(6)
            }

            GroupBox("Workspace Scan Folders") {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(store.settings.workspaceRoots, id: \.self) { root in
                        HStack {
                            Text(root).font(.caption.monospaced()).lineLimit(1)
                            Spacer()
                            Button(action: { store.removeWorkspaceRoot(root) }) {
                                Image(systemName: "trash").font(.caption)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    HStack {
                        TextField("Add folder path…", text: $wsDraft)
                            .textFieldStyle(.roundedBorder)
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
            }
        }
    }
}

// MARK: - Add / Create Project Modal (`⌘O` / `⌘N`)

struct AddProjectView: View {
    @EnvironmentObject var store: ObservatoryStore
    @State private var tab: AddProjectTab = .open
    @State private var existingPath: String = ""
    @State private var newName: String = "my-system-docs"
    @State private var parentURL: URL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Developer")
    @State private var template: ProjectTemplate = .markdownDocs
    @State private var initGit: Bool = true
    @State private var errorText: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Add or Create dCosmos Project")
                    .font(.headline)
                Spacer()
                Button("Close") { store.addProjectOpen = false }
                    .keyboardShortcut(.cancelAction)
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
                    Button("Browse…") {
                        if let url = store.pickFolder(title: "Open Project Folder") {
                            existingPath = url.path
                        }
                    }
                }
                HStack {
                    Spacer()
                    Button("Open Project") {
                        store.addExistingProject(existingPath)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(existingPath.trimmingCharacters(in: .whitespaces).isEmpty)
                }

            case .create:
                TextField("Project Name", text: $newName)
                    .textFieldStyle(.roundedBorder)
                HStack {
                    Text(parentURL.path).font(.caption).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    Button("Choose Folder…") {
                        if let url = store.pickFolder(title: "Parent Folder") {
                            parentURL = url
                        }
                    }
                }
                Picker("Template", selection: $template) {
                    Text("Markdown + ADRs").tag(ProjectTemplate.markdownDocs)
                    Text("Astro Starlight (.mdx)").tag(ProjectTemplate.astroStarlight)
                    Text("Initialize Existing Folder").tag(ProjectTemplate.initExisting)
                }
                Toggle("Initialize Git repository (git init -b main)", isOn: $initGit)
                if let errorText {
                    Text(errorText).font(.caption).foregroundColor(.red)
                }
                HStack {
                    Spacer()
                    Button("Create & Open") {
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
                ForEach(store.settings.workspaceRoots, id: \.self) { root in
                    HStack {
                        Text(root).font(.caption.monospaced())
                        Spacer()
                        Button("Remove") { store.removeWorkspaceRoot(root) }
                            .buttonStyle(.bordered)
                            .controlSize(.mini)
                    }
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
        .frame(width: 490)
        .onAppear { tab = store.addProjectInitialTab }
    }
}

// MARK: - Docs Doctor & CI Hooks & Debug Console

struct DocsDoctorView: View {
    @EnvironmentObject var store: ObservatoryStore

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Docs Doctor — Health Score: \(store.doctor?.healthScore ?? 100)%")
                    .font(.headline)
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

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Git Hooks & CI/CD Sync")
                    .font(.headline)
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
                    Button("Install pre-push Hook") {
                        if let p = try? DocsEngine.installRepoHook(at: url, mode: "pre-push") {
                            store.showToast("Installed \(p)")
                        }
                    }
                    .buttonStyle(.borderedProminent)
                    Button("Install post-commit Hook") {
                        if let p = try? DocsEngine.installRepoHook(at: url, mode: "post-commit") {
                            store.showToast("Installed \(p)")
                        }
                    }
                    .buttonStyle(.bordered)
                }
                Button("Generate .github/workflows/dcosmos-docs.yml") {
                    if let p = try? DocsEngine.generateCiWorkflow(at: url) {
                        store.showToast("Generated \(p)")
                    }
                }
                .buttonStyle(.bordered)
            } else {
                Text("Open a project first to install Git hooks or CI workflows.").font(.caption)
            }
        }
        .padding(18)
        .frame(width: 460)
    }
}

struct DebugConsoleView: View {
    @EnvironmentObject var store: ObservatoryStore

    var body: some View {
        let theme = store.theme
        VStack(spacing: 0) {
            HStack {
                Label("Debug & Agent Console (\(store.debugLogs.count))", systemImage: "terminal")
                    .font(.caption.bold())
                Spacer()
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

            ScrollView {
                LazyVStack(alignment: .leading, spacing: 3) {
                    ForEach(store.debugLogs) { entry in
                        HStack(spacing: 8) {
                            Text("[\(entry.source)/\(entry.level)]")
                                .font(.system(size: 10, weight: .semibold, design: .monospaced))
                                .foregroundColor(entry.level == "error" ? .red : Color(hex: store.appearance.accentHex))
                            Text(entry.message)
                                .font(.system(size: 10.5, design: .monospaced))
                                .foregroundColor(Color(hex: theme.textSecondaryHex))
                            Spacer()
                        }
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
            }
            .frame(height: 130)
            .background(Color(hex: theme.bgHex))
        }
    }
}

// MARK: - Ambient Snowfall Overlay

struct AmbientSnowfallView: View {
    let intensity: Double

    var body: some View {
        TimelineView(.animation(minimumInterval: 0.05)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            Canvas { ctx, size in
                let count = Int(36 * intensity)
                for i in 0..<max(8, count) {
                    let seed = Double(i) * 19.37
                    let speed = 22.0 + Double(i % 7) * 6.0
                    let x = (sin(seed) * 0.5 + 0.5) * size.width + sin(t * 0.9 + seed) * 18.0
                    let y = ((t * speed + seed * 40.0).truncatingRemainder(dividingBy: max(100, size.height)))
                    let r = 1.4 + Double(i % 3) * 0.8
                    ctx.fill(Path(ellipseIn: CGRect(x: x, y: y, width: r * 2, height: r * 2)), with: .color(.white.opacity(0.45 * intensity)))
                }
            }
        }
        .allowsHitTesting(false)
    }
}

// MARK: - Detached Pop-out Window Views

struct DetachedCanvasWindowView: View {
    let payload: DetachedCanvasPayload
    @EnvironmentObject var store: ObservatoryStore
    @State private var graph: BlueprintGraph?
    @State private var selectedNodeId: String?

    var body: some View {
        Group {
            if let graph {
                BlueprintCanvasView(
                    graph: graph,
                    selectedNodeId: selectedNodeId,
                    blastMode: false,
                    showPorts: store.showPorts,
                    theme: store.theme,
                    accentHex: store.appearance.accentHex,
                    paneId: "detached",
                    onSelectNode: { selectedNodeId = $0 },
                    onPinNode: { _, _, _ in },
                    onSwitchLens: { newLens in load(lens: newLens) },
                    onInspectInSystem: { _ in },
                    onSplitPane: { _, _ in },
                    onPopOut: { _, _ in }
                )
            } else {
                ProgressView("Loading blueprint…")
            }
        }
        .onAppear { load(lens: payload.lens) }
    }

    private func load(lens: DiagramLens) {
        let url = URL(fileURLWithPath: payload.repoPath)
        let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
        var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: lens, scope: payload.scope)
        BlueprintLayoutEngine.layout(graph: &g)
        graph = g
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
        DocReaderView(
            repoPath: payload.repoPath,
            docRelPath: payload.docRelPath,
            theme: store.theme,
            accentHex: store.appearance.accentHex
        )
    }
}
