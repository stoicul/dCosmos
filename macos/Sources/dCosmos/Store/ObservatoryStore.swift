import AppKit
import dCosmosCore
import Foundation
import SwiftUI

public enum AddProjectTab: String, CaseIterable {
    case open
    case create
    case workspace
}

public enum ProjectTemplate: String, CaseIterable {
    case markdownDocs = "markdown-docs"
    case astroStarlight = "astro-starlight"
    case initExisting = "init-existing"
}

public enum SettingsTab: String, CaseIterable {
    case appearance
    case projects
    case docs
}

public enum WorkspaceViewMode: String, CaseIterable {
    case code
    case split
    case docs
}

public enum WorkspaceSurface: String, CaseIterable {
    case project
    case system
}

public enum SystemDrillCrumb: Identifiable, Equatable {
    case system(label: String)
    case internals(label: String, repoPath: String, elementName: String, scopePath: String?)
    case logic(label: String, repoPath: String, elementName: String, handlerId: String)

    public var id: String {
        switch self {
        case .system(let l): return "sys:\(l)"
        case .internals(_, let r, let e, let s): return "int:\(r):\(e):\(s ?? "")"
        case .logic(_, let r, let e, let h): return "log:\(r):\(e):\(h)"
        }
    }

    public var label: String {
        switch self {
        case .system(let l), .internals(let l, _, _, _), .logic(let l, _, _, _):
            return l
        }
    }
}

public struct NavHistoryEntry: Equatable {
    public let workspaceSurface: WorkspaceSurface
    public let repoPath: String?
    public let lens: DiagramLens
}

public struct CanvasPane: Identifiable, Equatable {
    public let id: String
    public var lens: DiagramLens
    public var scope: String?
    public var graph: BlueprintGraph?
    public var selectedNodeId: String?
    public var loading: Bool
}

public struct DetachedCanvasPayload: Codable, Hashable {
    public let repoPath: String
    public let lens: DiagramLens
    public let scope: String?
}

public struct DetachedSystemPayload: Codable, Hashable {
    public let repoPath: String?
}

public struct DetachedDocPayload: Codable, Hashable {
    public let repoPath: String
    public let docRelPath: String
}

public struct ResolvedDocsStorage {
    public let mode: DocsStorageMode
    public let docsRepoPath: String?
    public let isPinned: Bool
    public let scope: String
    public let workspaceName: String?
}

@MainActor
final class ObservatoryStore: ObservableObject {
    @Published var settings: AppSettings = AppSettings()
    @Published var workspaces: [WorkspaceEntry] = []
    @Published var openTabs: [String] = []
    @Published var activeRepo: String?
    @Published var lens: DiagramLens = .c4Container
    @Published var scope: String?
    @Published var baseRef: String = "HEAD"
    @Published var graph: BlueprintGraph = BlueprintGraph(repoRoot: "", lens: .c4Container)
    @Published var docs: [DocTargetSummary] = []
    @Published var agents: [AgentStreamOverlay] = []
    @Published var doctor: DoctorReport?
    @Published var mermaidPreview: String = ""
    @Published var selectedNodeId: String?
    @Published var selectedDocPath: String?
    @Published var docPatches: [ManagedBlockPatch] = []

    @Published var sidebarOpen: Bool = true
    @Published var inspectorOpen: Bool = false
    @Published var zenZoom: Bool = false
    @Published var fullscreenPaneId: String?
    @Published var workspaceSurface: WorkspaceSurface = .system
    @Published var systemDrillStack: [SystemDrillCrumb] = [.system(label: "System")]
    @Published var viewMode: WorkspaceViewMode = .code
    @Published var extraPanes: [CanvasPane] = []
    @Published var showPorts: Bool = false
    @Published var blastMode: Bool = false
    @Published var followLiveChanges: Bool = false
    @Published var previewMode: String = "live-diff"
    @Published var wipReport: WorkingTreeImpactReport?
    @Published var navHistory: [NavHistoryEntry] = []

    @Published var commandPaletteOpen: Bool = false
    @Published var settingsOpen: Bool = false
    @Published var settingsInitialTab: SettingsTab = .appearance
    @Published var settingsFocusProject: String?
    @Published var doctorOpen: Bool = false
    @Published var ciHooksOpen: Bool = false
    @Published var addProjectOpen: Bool = false
    @Published var addProjectInitialTab: AddProjectTab = .open
    @Published var debugConsoleOpen: Bool = false
    @Published var debugLogs: [DebugLogEntry] = []
    @Published var toast: String?
    @Published var loading: Bool = false
    @Published var activityPulse: Int = 0
    @Published var commitDrift: ImpactedArtifactReport?
    @Published var updateStatus: UpdateStatus = .idle

    private var anchorsByRepo: [String: [String: AnchorCoordinate]] = [:]
    private var watcher: WorkspaceWatcher?
    private let updateService = UpdateService()
    private var updateCheckTimer: Timer?
    private var updateMonitorStarted = false
    private var nextPaneSeq = 1
    private var nextLogSeq = 1
    private var toastDismissTask: Task<Void, Never>?

    var appearance: ResolvedAppearance {
        ResolvedAppearance.resolve(settings: settings, projectPath: activeRepo)
    }

    var theme: CosmosTheme {
        appearance.theme
    }

    var activeWorkspaceGroup: WorkspaceGroup? {
        guard let aid = settings.activeWorkspaceId else { return nil }
        return settings.workspaceGroups.first { $0.id == aid }
    }

    var activeWorkspaceProjects: [WorkspaceEntry] {
        let hidden = Set(settings.hiddenRepos.map { normalizeProjectPathKey($0) })
        let visible = workspaces.filter { !hidden.contains(normalizeProjectPathKey($0.path)) }
        guard let group = activeWorkspaceGroup else { return visible }
        let allowed = Set(group.projectPaths.map { normalizeProjectPathKey($0) })
        return visible.filter { allowed.contains(normalizeProjectPathKey($0.path)) }
    }

    var resolvedDocsStorage: ResolvedDocsStorage {
        if let group = activeWorkspaceGroup {
            let mode = group.docsStorageMode ?? settings.docsStorageMode
            let pinned = nonEmpty(group.docsRepoPath) ?? (mode == .separateRepo ? nonEmpty(settings.docsRepoPath) : nil)
            if let pinned {
                return ResolvedDocsStorage(mode: mode, docsRepoPath: pinned, isPinned: true, scope: "workspace", workspaceName: group.name)
            }
            return ResolvedDocsStorage(
                mode: mode,
                docsRepoPath: activeRepo ?? group.projectPaths.first ?? workspaces.first?.path,
                isPinned: false,
                scope: "workspace",
                workspaceName: group.name
            )
        }
        let mode = settings.docsStorageMode
        let pinned = nonEmpty(settings.docsRepoPath)
        return ResolvedDocsStorage(
            mode: mode,
            docsRepoPath: pinned ?? activeRepo ?? workspaces.first?.path,
            isPinned: pinned != nil,
            scope: "global",
            workspaceName: nil
        )
    }

    // MARK: - Settings Persistence

    private static var settingsURL: URL {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        return appSupport.appendingPathComponent("dCosmos/settings.json")
    }

    func bootstrap() {
        loadSettings()
        if settings.workspaceRoots.isEmpty {
            let devDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Developer").path
            if FileManager.default.fileExists(atPath: devDir) {
                settings.workspaceRoots = [devDir]
            } else {
                settings.workspaceRoots = [FileManager.default.currentDirectoryPath]
            }
        }
        rescanWorkspaces()
        if let first = settings.recentRepos.first ?? workspaces.first?.path {
            openRepo(first, preserveSurface: true)
        }
        refreshCommitDrift()
        startUpdateMonitorIfNeeded()
    }

    // MARK: - Software Updates

    private func startUpdateMonitorIfNeeded() {
        guard !updateMonitorStarted else { return }
        updateMonitorStarted = true

        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            await self?.checkForUpdates(manual: false)
        }

        updateCheckTimer?.invalidate()
        let timer = Timer.scheduledTimer(withTimeInterval: 600, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.checkForUpdates(manual: false)
            }
        }
        timer.tolerance = 60
        updateCheckTimer = timer
    }

    func checkForUpdates(manual: Bool = false) async {
        if case .downloading = updateStatus { return }
        if case .installing = updateStatus { return }
        let priorRelease = updateStatus.availableRelease

        if manual {
            updateStatus = .checking
        }

        do {
            if let release = try await updateService.checkForUpdate(force: manual) {
                let isNewDiscovery = priorRelease?.version != release.version
                updateStatus = .available(release)
                if manual || isNewDiscovery {
                    showToast("Update v\(release.version) available — click Update in header to install")
                }
            } else {
                updateStatus = .upToDate(checkedAt: Date())
                if manual {
                    showToast("dCosmos is up to date (v\(UpdateService.currentVersion))")
                }
            }
        } catch {
            if manual || priorRelease == nil {
                updateStatus = .failed(message: error.localizedDescription, release: priorRelease)
                if manual {
                    showToast("Update check failed: \(error.localizedDescription)")
                }
            }
        }
    }

    func installAvailableUpdate() async {
        guard let release = updateStatus.availableRelease else { return }
        if case .downloading = updateStatus { return }
        if case .installing = updateStatus { return }

        updateStatus = .downloading(release, progress: 0)
        do {
            let (workDir, newAppURL) = try await updateService.downloadUpdate(release) { [weak self] progress in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    if case .downloading(let active, _) = self.updateStatus, active == release {
                        self.updateStatus = .downloading(release, progress: progress)
                    }
                }
            }

            updateStatus = .installing(release)
            try await updateService.launchInstallerAndExit(
                workDir: workDir,
                newAppURL: newAppURL,
                onBeforeTerminate: { [weak self] in
                    self?.saveSettings()
                },
                terminateApp: {
                    NSApp.terminate(nil)
                }
            )
        } catch {
            updateStatus = .failed(message: error.localizedDescription, release: release)
            showToast("Auto-update failed: \(error.localizedDescription)")
        }
    }

    func loadSettings() {
        let url = Self.settingsURL
        if let data = try? Data(contentsOf: url),
           let decoded = try? JSONDecoder().decode(AppSettings.self, from: data) {
            self.settings = decoded
        }
    }

    func saveSettings() {
        let url = Self.settingsURL
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(settings) {
            try? data.write(to: url, options: .atomic)
        }
    }

    func updateSettings(_ mutate: (inout AppSettings) -> Void) {
        mutate(&settings)
        saveSettings()
    }

    // MARK: - Workspace Scanning & Opening

    func rescanWorkspaces() {
        let groupPaths = settings.workspaceGroups.flatMap { $0.projectPaths }
        let pinned = dedupePaths(settings.recentRepos + groupPaths, max: 200)
        workspaces = PolyglotExtractor.scanWorkspaces(roots: settings.workspaceRoots, pinnedRepos: pinned)
        refreshCommitDrift()
    }

    func openRepo(_ repoPath: String, lens newLens: DiagramLens? = nil, baseRef newBase: String? = nil, preserveSurface: Bool = false) {
        let trimmed = repoPath.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let url = URL(fileURLWithPath: trimmed)
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue else {
            showToast("Folder not found: \(trimmed)")
            return
        }

        let useLens = newLens ?? lens
        let useBase = newBase ?? baseRef
        let nextSurface: WorkspaceSurface = preserveSurface ? workspaceSurface : .project
        loading = true

        let prevSurface = workspaceSurface
        let prevRepo = activeRepo
        let prevLens = lens
        if prevSurface != nextSurface || prevRepo != url.path || prevLens != useLens {
            if prevRepo != nil || prevSurface == .system {
                navHistory = Array(navHistory.suffix(24)) + [NavHistoryEntry(workspaceSurface: prevSurface, repoPath: prevRepo, lens: prevLens)]
            }
        }

        let repoChanged = prevRepo.map { normalizeProjectPathKey($0) != normalizeProjectPathKey(url.path) } ?? true
        activeRepo = url.path
        workspaceSurface = nextSurface
        lens = useLens
        baseRef = useBase
        if !preserveSurface && repoChanged {
            systemDrillStack = [.system(label: "System")]
        }

        let tabKey = normalizeProjectPathKey(url.path)
        if !openTabs.contains(where: { normalizeProjectPathKey($0) == tabKey }) {
            openTabs.append(url.path)
        }
        if !preserveSurface {
            settings.recentRepos = dedupePaths([url.path] + settings.recentRepos, max: 20)
            saveSettings()
        }

        watcher?.stop()
        watcher = WorkspaceWatcher(repoURL: url) { [weak self] in
            Task { @MainActor in
                self?.appendDebugLog(source: "watcher", level: "info", message: "Filesystem change detected in \(url.lastPathComponent)")
                self?.refreshActiveRepo()
            }
        }
        watcher?.start()

        refreshActiveRepo()
        loading = false
    }

    func refreshActiveRepo() {
        guard let repoPath = activeRepo else { return }
        let url = URL(fileURLWithPath: repoPath)
        let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
        var built = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: lens, scope: scope)

        if baseRef != "HEAD" {
            let diff = DocsEngine.computeBlueprintDiff(at: url, baseRef: baseRef, currentFacts: scan.facts)
            DocsEngine.mergeDiff(diff, into: &built)
        }
        let rules = DocsEngine.loadRules(at: url)
        let violations = DocsEngine.evaluateRules(graph: &built, rules: rules)

        var repoAnchors = anchorsByRepo[normalizeProjectPathKey(url.path)] ?? [:]
        if repoAnchors.isEmpty {
            repoAnchors = loadAnchors(at: url)
            anchorsByRepo[normalizeProjectPathKey(url.path)] = repoAnchors
        }
        BlueprintLayoutEngine.layout(graph: &built, anchors: repoAnchors)

        // Agent overlays (dirty worktree + .git/dcosmos/agent-intents.jsonl)
        let dirty = GitWorktreeReader.dirtyFiles(at: url)
        let branch = GitWorktreeReader.currentBranch(at: url) ?? "main"
        var streamList: [AgentStreamOverlay] = []

        if !dirty.isEmpty {
            let aid = "wt:\(slugIdentifier(branch))"
            var touched: [String] = []
            for i in built.nodes.indices {
                if built.nodes[i].boundPaths.contains(where: { bp in dirty.contains { $0.hasPrefix(bp) || bp.hasPrefix($0) } }) {
                    built.nodes[i].activeAgentIds.append(aid)
                    if built.nodes[i].diffState == .unchanged { built.nodes[i].diffState = .modified }
                    touched.append(built.nodes[i].id)
                }
            }
            streamList.append(AgentStreamOverlay(
                agentId: aid,
                label: "Branch \(branch)",
                source: "worktree",
                worktreePath: url.path,
                branchName: branch,
                declaredIntent: "\(dirty.count) modified file(s)",
                touchedNodeIds: touched,
                dirtyFileCount: dirty.count
            ))
        }

        for intent in GitWorktreeReader.readAgentIntents(at: url) {
            var touched: [String] = []
            for i in built.nodes.indices {
                if built.nodes[i].boundPaths.contains(where: { bp in intent.targetPaths.contains { $0.contains(bp) || bp.contains($0) } }) {
                    if !built.nodes[i].activeAgentIds.contains(intent.agentId) {
                        built.nodes[i].activeAgentIds.append(intent.agentId)
                    }
                    touched.append(built.nodes[i].id)
                }
            }
            streamList.append(AgentStreamOverlay(
                agentId: intent.agentId,
                label: intent.agentName,
                source: "mcp",
                worktreePath: url.path,
                declaredIntent: intent.taskSummary,
                touchedNodeIds: touched,
                dirtyFileCount: intent.targetPaths.count,
                lastActivityAtMs: intent.timestampMs
            ))
        }

        if showPorts {
            let ports = PolyglotExtractor.detectListeningPorts()
            if let firstPort = ports.first?.port, !built.nodes.isEmpty {
                for i in built.nodes.indices where built.nodes[i].kind == .container || built.nodes[i].kind == .crateOrPackage {
                    built.nodes[i].activeRuntimePort = firstPort
                    break
                }
            }
        }

        let scannedDocs = DocsEngine.scanDocs(at: url, facts: scan.facts)
        let docReport = DocsEngine.buildDoctorReport(repoURL: url, scan: scan, docs: scannedDocs, ruleViolations: violations)

        self.graph = built
        self.docs = scannedDocs
        self.agents = streamList
        self.doctor = docReport
        self.mermaidPreview = MermaidCodec.emitMermaid(graph: built, syncId: "macos-live")
        if selectedDocPath == nil {
            self.selectedDocPath = scannedDocs.first?.relPath
        }
        if let selDoc = self.selectedDocPath {
            self.docPatches = DocsEngine.previewDocSync(at: url, docRelPath: selDoc, facts: scan.facts)
        }
        self.activityPulse += 1
        refreshSplitPanes()
        refreshCommitDrift()
    }

    // MARK: - Navigation & View Controls

    func setLens(_ targetLens: DiagramLens) {
        lens = targetLens
        workspaceSurface = .project
        if let repo = activeRepo {
            openRepo(repo, lens: targetLens)
        } else if let first = activeWorkspaceProjects.first?.path ?? workspaces.first?.path {
            openRepo(first, lens: targetLens)
        }
    }

    func setBaseRef(_ ref: String) {
        baseRef = ref
        refreshActiveRepo()
    }

    func resetSystemToTop() {
        workspaceSurface = .system
        systemDrillStack = [.system(label: "System")]
    }

    func goBack() {
        guard let last = navHistory.popLast() else { return }
        if last.workspaceSurface == .system {
            workspaceSurface = .system
        } else if let path = last.repoPath {
            openRepo(path, lens: last.lens, preserveSurface: false)
        }
    }

    func closeTab(_ repoPath: String) {
        let key = normalizeProjectPathKey(repoPath)
        openTabs.removeAll { normalizeProjectPathKey($0) == key }
        if activeRepo.map({ normalizeProjectPathKey($0) == key }) == true {
            if let next = openTabs.first {
                openRepo(next)
            } else {
                activeRepo = nil
                graph = BlueprintGraph(repoRoot: "", lens: lens)
                docs = []
                agents = []
                doctor = nil
                mermaidPreview = ""
            }
        }
    }

    func toggleShowPorts() {
        showPorts.toggle()
        refreshActiveRepo()
    }

    func toggleBlastMode() {
        blastMode.toggle()
    }

    // MARK: - Split Panes

    func addSplitPane(lens paneLens: DiagramLens? = nil, scope paneScope: String? = nil) {
        let id = "pane-\(nextPaneSeq)"
        nextPaneSeq += 1
        let useLens = paneLens ?? .sequence
        var pane = CanvasPane(id: id, lens: useLens, scope: paneScope, graph: nil, selectedNodeId: nil, loading: false)
        if let repo = activeRepo {
            let url = URL(fileURLWithPath: repo)
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: useLens, scope: paneScope)
            BlueprintLayoutEngine.layout(graph: &g)
            pane.graph = g
        }
        extraPanes.append(pane)
    }

    func closeSplitPane(_ paneId: String) {
        extraPanes.removeAll { $0.id == paneId }
        if fullscreenPaneId == paneId { fullscreenPaneId = nil }
    }

    func setSplitPaneLens(_ paneId: String, lens newLens: DiagramLens) {
        guard let idx = extraPanes.firstIndex(where: { $0.id == paneId }) else { return }
        extraPanes[idx].lens = newLens
        if let repo = activeRepo {
            let url = URL(fileURLWithPath: repo)
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: newLens, scope: extraPanes[idx].scope)
            BlueprintLayoutEngine.layout(graph: &g)
            extraPanes[idx].graph = g
        }
    }

    func refreshSplitPanes() {
        guard let repo = activeRepo, !extraPanes.isEmpty else { return }
        let url = URL(fileURLWithPath: repo)
        let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
        for idx in extraPanes.indices {
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: extraPanes[idx].lens, scope: extraPanes[idx].scope)
            BlueprintLayoutEngine.layout(graph: &g)
            extraPanes[idx].graph = g
        }
    }

    // MARK: - Docs & Pinning

    func selectDoc(_ relPath: String?) {
        selectedDocPath = relPath
        docPatches = []
        guard let repo = activeRepo, let relPath else { return }
        let url = URL(fileURLWithPath: repo)
        let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
        docPatches = DocsEngine.previewDocSync(at: url, docRelPath: relPath, facts: scan.facts)
    }

    func syncDoc(_ relPath: String) {
        guard let repo = activeRepo else { return }
        let url = URL(fileURLWithPath: repo)
        let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
        let count = DocsEngine.applyDocSync(at: url, docRelPath: relPath, facts: scan.facts)
        showToast("Synced \(count) managed Mermaid block(s) in \(relPath)")
        refreshActiveRepo()
        selectDoc(relPath)
    }

    func pinNodePosition(id: String, x: Double, y: Double) {
        if let idx = graph.nodes.firstIndex(where: { $0.id == id }) {
            graph.nodes[idx].x = x
            graph.nodes[idx].y = y
            graph.nodes[idx].pinned = true
        }
        guard let repo = activeRepo else { return }
        let key = normalizeProjectPathKey(repo)
        var map = anchorsByRepo[key] ?? [:]
        map[id] = AnchorCoordinate(x: x, y: y, pinned: true)
        anchorsByRepo[key] = map
        saveAnchors(map, at: URL(fileURLWithPath: repo))
    }

    private func loadAnchors(at repoURL: URL) -> [String: AnchorCoordinate] {
        let url = repoURL.appendingPathComponent(".dcosmos/anchors.json")
        guard let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode([String: AnchorCoordinate].self, from: data) else {
            return [:]
        }
        return decoded
    }

    private func saveAnchors(_ map: [String: AnchorCoordinate], at repoURL: URL) {
        let dir = repoURL.appendingPathComponent(".dcosmos", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(map) {
            try? data.write(to: dir.appendingPathComponent("anchors.json"), options: .atomic)
        }
    }

    // MARK: - Workspaces & Projects Management

    func createWorkspaceGroup(name: String, projectPaths: [String] = []) {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let id = "ws-\(Int(Date().timeIntervalSince1970))-\(Int.random(in: 100...999))"
        let group = WorkspaceGroup(id: id, name: clean.isEmpty ? "New Workspace" : clean, projectPaths: dedupePaths(projectPaths, max: 100))
        updateSettings { s in
            s.workspaceGroups.append(group)
            s.activeWorkspaceId = id
        }
        showToast("Created workspace: \(group.name)")
    }

    func openMonorepoAsWorkspace(parentName: String, subprojectPaths: [String]) {
        let clean = parentName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Monorepo" : parentName
        let unique = dedupePaths(subprojectPaths, max: 100)
        let subKeys = Set(unique.map { normalizeProjectPathKey($0) })
        updateSettings { s in
            s.hiddenRepos.removeAll { subKeys.contains(normalizeProjectPathKey($0)) }
            if let idx = s.workspaceGroups.firstIndex(where: { $0.name.lowercased() == clean.lowercased() }) {
                s.workspaceGroups[idx].projectPaths = dedupePaths(s.workspaceGroups[idx].projectPaths + unique, max: 100)
                s.activeWorkspaceId = s.workspaceGroups[idx].id
            } else {
                let id = "ws-\(Int(Date().timeIntervalSince1970))"
                s.workspaceGroups.append(WorkspaceGroup(id: id, name: clean, projectPaths: unique))
                s.activeWorkspaceId = id
            }
        }
        rescanWorkspaces()
        showToast("Opened \"\(clean)\" workspace (\(unique.count) subprojects)")
    }

    func deleteWorkspaceGroup(_ id: String) {
        updateSettings { s in
            s.workspaceGroups.removeAll { $0.id == id }
            if s.activeWorkspaceId == id { s.activeWorkspaceId = nil }
        }
        showToast("Deleted workspace")
    }

    func toggleProjectInWorkspace(workspaceId: String, repoPath: String) {
        let targetKey = normalizeProjectPathKey(repoPath)
        updateSettings { s in
            guard let idx = s.workspaceGroups.firstIndex(where: { $0.id == workspaceId }) else { return }
            if s.workspaceGroups[idx].projectPaths.contains(where: { normalizeProjectPathKey($0) == targetKey }) {
                s.workspaceGroups[idx].projectPaths.removeAll { normalizeProjectPathKey($0) == targetKey }
            } else {
                s.workspaceGroups[idx].projectPaths.append(repoPath)
            }
        }
    }

    func moveProjectToWorkspace(fromWorkspaceId: String?, toWorkspaceId: String, repoPath: String) {
        let targetKey = normalizeProjectPathKey(repoPath)
        updateSettings { s in
            if let fromId = fromWorkspaceId, fromId != toWorkspaceId,
               let fIdx = s.workspaceGroups.firstIndex(where: { $0.id == fromId }) {
                s.workspaceGroups[fIdx].projectPaths.removeAll { normalizeProjectPathKey($0) == targetKey }
            }
            if let tIdx = s.workspaceGroups.firstIndex(where: { $0.id == toWorkspaceId }),
               !s.workspaceGroups[tIdx].projectPaths.contains(where: { normalizeProjectPathKey($0) == targetKey }) {
                s.workspaceGroups[tIdx].projectPaths.append(repoPath)
            }
        }
        showToast("Moved project to workspace")
    }

    func addExistingProject(_ repoPath: String) {
        let trimmed = repoPath.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let key = normalizeProjectPathKey(trimmed)
        updateSettings { s in
            s.hiddenRepos.removeAll { normalizeProjectPathKey($0) == key }
            if let aid = s.activeWorkspaceId,
               let idx = s.workspaceGroups.firstIndex(where: { $0.id == aid }),
               !s.workspaceGroups[idx].projectPaths.contains(where: { normalizeProjectPathKey($0) == key }) {
                s.workspaceGroups[idx].projectPaths.append(trimmed)
            }
        }
        openRepo(trimmed)
        rescanWorkspaces()
        addProjectOpen = false
    }

    func removePinnedProject(_ repoPath: String) {
        let key = normalizeProjectPathKey(repoPath)
        updateSettings { s in
            s.recentRepos.removeAll { normalizeProjectPathKey($0) == key }
            s.hiddenRepos = dedupePaths([repoPath] + s.hiddenRepos, max: 200)
        }
        showToast("Removed from dCosmos (files untouched)")
    }

    func restoreHiddenProjects() {
        updateSettings { $0.hiddenRepos = [] }
        showToast("Restored removed projects")
    }

    func addWorkspaceRoot(_ folderPath: String) {
        let clean = folderPath.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        updateSettings { s in
            s.workspaceRoots = dedupePaths(s.workspaceRoots + [clean], max: 20)
        }
        rescanWorkspaces()
        showToast("Added workspace folder: \(clean)")
    }

    func removeWorkspaceRoot(_ folderPath: String) {
        let key = normalizeProjectPathKey(folderPath)
        updateSettings { s in
            s.workspaceRoots.removeAll { normalizeProjectPathKey($0) == key }
        }
        rescanWorkspaces()
    }

    func createProject(parentURL: URL, name: String, template: ProjectTemplate, initGit: Bool) throws {
        let fm = FileManager.default
        let target: URL
        if template == .initExisting {
            target = parentURL
        } else {
            let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleanName.isEmpty, !cleanName.contains("/"), !cleanName.contains("..") else {
                throw NSError(domain: "dCosmos", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid project name"])
            }
            target = parentURL.appendingPathComponent(cleanName, isDirectory: true)
            try fm.createDirectory(at: target, withIntermediateDirectories: true)
        }

        let config = """
        version = 1
        anchor_storage = "inline"
        docs_roots = ["docs", "src/content/docs", "README.md", "ARCHITECTURE.md"]
        """
        let dcosmosDir = target.appendingPathComponent(".dcosmos", isDirectory: true)
        try fm.createDirectory(at: dcosmosDir, withIntermediateDirectories: true)
        try config.write(to: dcosmosDir.appendingPathComponent("config.toml"), atomically: true, encoding: .utf8)

        let projectLabel = target.lastPathComponent
        if template == .astroStarlight {
            let docsDir = target.appendingPathComponent("src/content/docs", isDirectory: true)
            try fm.createDirectory(at: docsDir, withIntermediateDirectories: true)
            let archMdx = """
            ---
            title: System Architecture
            description: Live architecture blueprint synced by dCosmos.
            ---

            ```mermaid
            flowchart LR
                %% @dcosmos-sync id="overview" lens="c4-container"
                client("Client App") --> core["Core Engine"]
            ```
            """
            try archMdx.write(to: docsDir.appendingPathComponent("architecture.mdx"), atomically: true, encoding: .utf8)
        } else {
            let docsDir = target.appendingPathComponent("docs", isDirectory: true)
            try fm.createDirectory(at: docsDir, withIntermediateDirectories: true)
            let archMd = """
            # \(projectLabel) — System Architecture

            ```mermaid
            flowchart LR
                %% @dcosmos-sync id="overview" lens="c4-container"
                client("Client App") --> core["Core Engine"]
            ```
            """
            let archURL = docsDir.appendingPathComponent("architecture.md")
            if !fm.fileExists(atPath: archURL.path) {
                try archMd.write(to: archURL, atomically: true, encoding: .utf8)
            }
        }

        if initGit && !fm.fileExists(atPath: target.appendingPathComponent(".git").path) {
            _ = GitWorktreeReader.runGit(at: target, args: ["init", "-b", "main"])
        }

        addExistingProject(target.path)
        showToast("Ready: \(projectLabel)")
    }

    func setDocsStorageConfig(mode: DocsStorageMode? = nil, docsRepoPath: String? = nil, updatePath: Bool = false) {
        updateSettings { s in
            if let aid = s.activeWorkspaceId,
               let idx = s.workspaceGroups.firstIndex(where: { $0.id == aid }) {
                if let mode { s.workspaceGroups[idx].docsStorageMode = mode }
                if updatePath { s.workspaceGroups[idx].docsRepoPath = docsRepoPath }
            } else {
                if let mode { s.docsStorageMode = mode }
                if updatePath { s.docsRepoPath = docsRepoPath }
            }
        }
    }

    func setProjectAppearance(_ projectPath: String, override: ProjectAppearanceOverride?) {
        let key = normalizeProjectPathKey(projectPath)
        updateSettings { s in
            if let override {
                s.projectAppearances[key] = override
            } else {
                s.projectAppearances.removeValue(forKey: key)
            }
        }
    }

    // MARK: - Commit Drift, Logging & Toasts

    func refreshCommitDrift() {
        let paths = activeWorkspaceProjects.map { $0.path }
        guard !paths.isEmpty else {
            commitDrift = nil
            wipReport = nil
            return
        }
        let archPath = resolvedDocsStorage.docsRepoPath ?? activeRepo ?? paths.first
        let archURL = archPath.map { URL(fileURLWithPath: $0) }
        Task.detached { [weak self] in
            let drift = SystemDigestAndNotes.getWorkspaceCommitDrift(projectPaths: paths, archRepoURL: archURL)
            await MainActor.run {
                self?.commitDrift = drift
            }
        }
    }

    func loadWipReportLazy() {
        let paths = activeWorkspaceProjects.map { $0.path }
        guard !paths.isEmpty else { wipReport = nil; return }
        Task.detached { [weak self] in
            let wip = SystemDigestAndNotes.previewWorkingTreeImpact(projectPaths: paths)
            await MainActor.run {
                self?.wipReport = wip
            }
        }
    }

    func syncImpactedArtifacts() {
        let paths = activeWorkspaceProjects.map { $0.path }
        guard !paths.isEmpty else { return }
        let archPath = resolvedDocsStorage.docsRepoPath ?? activeRepo ?? paths.first
        let archURL = archPath.map { URL(fileURLWithPath: $0) }
        let report = SystemDigestAndNotes.syncImpactedArtifacts(projectPaths: paths, archRepoURL: archURL)
        commitDrift = report
        appendDebugLog(source: "system", level: "info", message: report.message)
        showToast(report.message)
        refreshActiveRepo()
    }

    func appendDebugLog(source: String, level: String, message: String) {
        let entry = DebugLogEntry(
            id: nextLogSeq,
            timestampMs: Int64(Date().timeIntervalSince1970 * 1000),
            source: source,
            level: level,
            message: message
        )
        nextLogSeq += 1
        debugLogs.append(entry)
        if debugLogs.count > 300 {
            debugLogs.removeFirst(debugLogs.count - 300)
        }
    }

    func showToast(_ message: String) {
        toast = message
        toastDismissTask?.cancel()
        toastDismissTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 3_200_000_000)
            guard !Task.isCancelled else { return }
            self?.toast = nil
        }
    }

    func pickFolder(title: String = "Select Folder") -> URL? {
        let panel = NSOpenPanel()
        panel.title = title
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        return panel.runModal() == .OK ? panel.url : nil
    }

    // MARK: - Utilities

    private func nonEmpty(_ s: String?) -> String? {
        guard let t = s?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
        return t
    }

    private func dedupePaths(_ paths: [String], max: Int) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for raw in paths {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { continue }
            let k = normalizeProjectPathKey(trimmed)
            if seen.insert(k).inserted {
                out.append(trimmed)
                if out.count >= max { break }
            }
        }
        return out
    }
}
