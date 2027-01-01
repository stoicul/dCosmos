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

public struct ActiveAiTask: Equatable {
    public enum Status: Equatable {
        case running
        case succeeded
        case failed
    }

    public let id: String
    public var action: String
    public var provider: String
    public var model: String?
    public var status: Status
    public var startedAt: Date
    public var finishedAt: Date?
    public var lastLine: String?
    public var outputPath: String?
    public var folderPath: String?
    public var error: String?

    public var elapsedSeconds: Int {
        let end = finishedAt ?? Date()
        return max(0, Int(end.timeIntervalSince(startedAt).rounded(.down)))
    }
}

public struct ResolvedDocsStorage {
    public let mode: DocsStorageMode
    public let docsRepoPath: String?
    public let isPinned: Bool
    public let scope: String
    public let workspaceName: String?
    public let projectPath: String?
    public let isDefaultDcosmos: Bool

    public init(
        mode: DocsStorageMode,
        docsRepoPath: String?,
        isPinned: Bool,
        scope: String,
        workspaceName: String?,
        projectPath: String? = nil,
        isDefaultDcosmos: Bool = false
    ) {
        self.mode = mode
        self.docsRepoPath = docsRepoPath
        self.isPinned = isPinned
        self.scope = scope
        self.workspaceName = workspaceName
        self.projectPath = projectPath
        self.isDefaultDcosmos = isDefaultDcosmos
    }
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
    @Published var isRescanningWorkspaces: Bool = false
    @Published var activeAiTask: ActiveAiTask?
    @Published var activityPulse: Int = 0
    @Published var commitDrift: ImpactedArtifactReport?
    /// Pushed commits the system architecture does not describe yet.
    @Published var architecturePush = ArchitecturePushStatus()
    @Published var architectureUpdating = false
    /// Goes up when `docs/architecture.md` was rewritten, so open views read it again.
    @Published var architectureRevision = 0
    @Published var updateStatus: UpdateStatus = .idle

    private var anchorsByRepo: [String: [String: AnchorCoordinate]] = [:]
    private var watcher: WorkspaceWatcher?
    private var anchorSaveTask: Task<Void, Never>?
    private let updateService = UpdateService()
    private var updateCheckTimer: Timer?
    private var updateMonitorStarted = false
    private var pushCheckTimer: Timer?
    private var pushCheckGeneration = 0
    /// Pushes this session already ran the AI for.
    private var handledPushes = Set<String>()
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

    static var dcosmosDocsRootURL: URL {
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        return appSupport.appendingPathComponent("dCosmos/docs", isDirectory: true)
    }

    static func dcosmosScopedDocsPath(scopePrefix: String, key: String, label: String) -> String {
        let slug = label.lowercased()
            .replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "-"))
        let base = slug.isEmpty ? "default" : String(slug.prefix(40))
        var hash: UInt64 = 0xcbf29ce484222325
        for byte in key.utf8 {
            hash ^= UInt64(byte)
            hash = hash &* 0x100000001b3
        }
        let hex = String(format: "%08x", UInt32(truncatingIfNeeded: hash))
        return dcosmosDocsRootURL
            .appendingPathComponent("\(scopePrefix)-\(base)-\(hex)", isDirectory: true)
            .path
    }

    func resolvedDocsStorage(for repoPath: String?) -> ResolvedDocsStorage {
        if let repoPath {
            let key = normalizeProjectPathKey(repoPath)
            if let override = settings.projectDocsStorage[key] {
                let name = URL(fileURLWithPath: repoPath).lastPathComponent
                switch override.docsStorageMode {
                case .dcosmos:
                    let path = Self.dcosmosScopedDocsPath(scopePrefix: "repo", key: key, label: name)
                    return ResolvedDocsStorage(
                        mode: .dcosmos,
                        docsRepoPath: path,
                        isPinned: true,
                        scope: "project",
                        workspaceName: activeWorkspaceGroup?.name,
                        projectPath: repoPath,
                        isDefaultDcosmos: true
                    )
                case .existingRepo:
                    let target = nonEmpty(override.docsRepoPath) ?? repoPath
                    return ResolvedDocsStorage(
                        mode: .existingRepo,
                        docsRepoPath: target,
                        isPinned: nonEmpty(override.docsRepoPath) != nil,
                        scope: "project",
                        workspaceName: activeWorkspaceGroup?.name,
                        projectPath: repoPath,
                        isDefaultDcosmos: false
                    )
                case .separateRepo:
                    let target = nonEmpty(override.docsRepoPath) ?? nonEmpty(settings.docsRepoPath)
                    return ResolvedDocsStorage(
                        mode: .separateRepo,
                        docsRepoPath: target,
                        isPinned: target != nil,
                        scope: "project",
                        workspaceName: activeWorkspaceGroup?.name,
                        projectPath: repoPath,
                        isDefaultDcosmos: false
                    )
                }
            }
        }

        if let group = activeWorkspaceGroup {
            let mode = group.docsStorageMode ?? settings.docsStorageMode
            if mode == .dcosmos {
                let path = Self.dcosmosScopedDocsPath(scopePrefix: "workspace", key: group.id, label: group.name)
                return ResolvedDocsStorage(
                    mode: .dcosmos,
                    docsRepoPath: path,
                    isPinned: false,
                    scope: "workspace",
                    workspaceName: group.name,
                    projectPath: nil,
                    isDefaultDcosmos: true
                )
            }
            let pinned = nonEmpty(group.docsRepoPath) ?? (mode == .separateRepo ? nonEmpty(settings.docsRepoPath) : nil)
            if let pinned {
                return ResolvedDocsStorage(
                    mode: mode,
                    docsRepoPath: pinned,
                    isPinned: true,
                    scope: "workspace",
                    workspaceName: group.name,
                    projectPath: nil,
                    isDefaultDcosmos: false
                )
            }
            if let sharedRoot = GitWorktreeReader.sharedCheckoutRoot(of: group.projectPaths) {
                return ResolvedDocsStorage(
                    mode: mode,
                    docsRepoPath: sharedRoot,
                    isPinned: false,
                    scope: "workspace",
                    workspaceName: group.name,
                    projectPath: nil,
                    isDefaultDcosmos: false
                )
            }
            let allowed = Set(group.projectPaths.map { normalizeProjectPathKey($0) })
            let activeInGroup = repoPath.flatMap { allowed.contains(normalizeProjectPathKey($0)) ? $0 : nil }
            return ResolvedDocsStorage(
                mode: mode,
                docsRepoPath: activeInGroup ?? group.projectPaths.first ?? workspaces.first?.path,
                isPinned: false,
                scope: "workspace",
                workspaceName: group.name,
                projectPath: nil,
                isDefaultDcosmos: false
            )
        }

        let mode = settings.docsStorageMode
        if mode == .dcosmos {
            let key = repoPath.map { normalizeProjectPathKey($0) } ?? "global"
            let label = repoPath.map { URL(fileURLWithPath: $0).lastPathComponent } ?? "global"
            let prefix = repoPath == nil ? "global" : "repo"
            let path = Self.dcosmosScopedDocsPath(scopePrefix: prefix, key: key, label: label)
            return ResolvedDocsStorage(
                mode: .dcosmos,
                docsRepoPath: path,
                isPinned: false,
                scope: "global",
                workspaceName: nil,
                projectPath: repoPath,
                isDefaultDcosmos: true
            )
        }
        let pinned = nonEmpty(settings.docsRepoPath)
        return ResolvedDocsStorage(
            mode: mode,
            docsRepoPath: pinned ?? repoPath ?? workspaces.first?.path,
            isPinned: pinned != nil,
            scope: "global",
            workspaceName: nil,
            projectPath: repoPath,
            isDefaultDcosmos: false
        )
    }

    var resolvedDocsStorage: ResolvedDocsStorage {
        resolvedDocsStorage(for: activeRepo)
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
            let cwd = FileManager.default.currentDirectoryPath
            if FileManager.default.fileExists(atPath: devDir) {
                settings.workspaceRoots = [devDir]
            } else if cwd != "/" && !cwd.isEmpty {
                settings.workspaceRoots = [cwd]
            }
        }
        rescanWorkspaces()
        if let first = settings.recentRepos.first ?? workspaces.first?.path {
            openRepo(first, preserveSurface: true)
        }
        refreshCommitDrift()
        startUpdateMonitorIfNeeded()
        startPushMonitor()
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
                    showToast("sCosmos is up to date (v\(UpdateService.currentVersion))")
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
           var decoded = try? JSONDecoder().decode(AppSettings.self, from: data) {
            let sanitizedRoots = decoded.workspaceRoots.filter {
                let t = $0.trimmingCharacters(in: .whitespacesAndNewlines)
                return !t.isEmpty && t != "/"
            }
            let changed = sanitizedRoots.count != decoded.workspaceRoots.count
            decoded.workspaceRoots = sanitizedRoots
            self.settings = decoded
            if changed { saveSettings() }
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
        let before = settings
        mutate(&settings)
        saveSettings()
        if before.autoUpdateArchitecture != settings.autoUpdateArchitecture || before.activeWorkspaceId != settings.activeWorkspaceId {
            checkArchitecturePush()
        }
    }

    // MARK: - Workspace Scanning & Opening

    private var rescanGeneration: Int = 0
    private var activeLoadingTasks: Int = 0

    private func beginLoading() {
        activeLoadingTasks += 1
        loading = true
    }

    private func endLoading() {
        activeLoadingTasks = max(0, activeLoadingTasks - 1)
        loading = activeLoadingTasks > 0
    }

    func rescanWorkspaces() {
        rescanGeneration += 1
        let gen = rescanGeneration
        let roots = settings.workspaceRoots
        let groupPaths = settings.workspaceGroups.flatMap { $0.projectPaths }
        let pinned = dedupePaths(settings.recentRepos + groupPaths, max: 200)
        isRescanningWorkspaces = true
        beginLoading()
        Task.detached(priority: .userInitiated) { [weak self] in
            let scanned = PolyglotExtractor.scanWorkspaces(roots: roots, pinnedRepos: pinned)
            await MainActor.run {
                guard let self else { return }
                self.endLoading()
                guard self.rescanGeneration == gen else { return }
                self.isRescanningWorkspaces = false
                self.workspaces = scanned
                self.refreshCommitDrift()
                self.checkArchitecturePush()
            }
        }
    }

    func openRepo(
        _ repoPath: String,
        lens newLens: DiagramLens? = nil,
        baseRef newBase: String? = nil,
        preserveSurface: Bool = false,
        recordHistory: Bool = true
    ) {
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

        let prevSurface = workspaceSurface
        let prevRepo = activeRepo
        let prevLens = lens
        if recordHistory && (prevSurface != nextSurface || prevRepo != url.path || prevLens != useLens) {
            if prevRepo != nil || prevSurface == .system {
                navHistory = Array(navHistory.suffix(24)) + [NavHistoryEntry(workspaceSurface: prevSurface, repoPath: prevRepo, lens: prevLens)]
            }
        }

        let tabKey = normalizeProjectPathKey(url.path)
        // Sync activeWorkspaceId if clicking a tab belonging to a different workspace group
        if let activeGroup = activeWorkspaceGroup,
           !activeGroup.projectPaths.contains(where: { normalizeProjectPathKey($0) == tabKey }),
           let matchedGroup = settings.workspaceGroups.first(where: { group in
               group.projectPaths.contains(where: { normalizeProjectPathKey($0) == tabKey })
           }) {
            settings.activeWorkspaceId = matchedGroup.id
            systemDrillStack = [.system(label: "System")]
            saveSettings()
        }

        let repoChanged = prevRepo.map { normalizeProjectPathKey($0) != tabKey } ?? true
        activeRepo = url.path
        workspaceSurface = nextSurface
        lens = useLens
        baseRef = useBase
        if !preserveSurface && repoChanged {
            systemDrillStack = [.system(label: "System")]
        }

        if !openTabs.contains(where: { normalizeProjectPathKey($0) == tabKey }) {
            openTabs.append(url.path)
        }
        if !preserveSurface {
            settings.recentRepos = dedupePaths([url.path] + settings.recentRepos, max: 20)
            saveSettings()
        }

        watcher?.stop()
        watcher = WorkspaceWatcher(repoURL: url) { [weak self] changedPaths in
            Task { @MainActor in
                guard let self else { return }
                let detail = changedPaths.isEmpty
                    ? "Filesystem change detected in \(url.lastPathComponent)"
                    : "Changed in \(url.lastPathComponent): \(changedPaths.prefix(3).joined(separator: ", "))"
                self.appendDebugLog(source: "watcher", level: "info", message: detail)
                self.refreshActiveRepo(changedPaths: changedPaths)
            }
        }
        watcher?.start()

        refreshActiveRepo()
    }

    private var refreshGeneration: Int = 0

    func refreshActiveRepo(changedPaths: [String] = []) {
        guard let repoPath = activeRepo else { return }
        refreshGeneration += 1
        let gen = refreshGeneration
        let url = URL(fileURLWithPath: repoPath)
        let currentLens = lens
        let currentScope = scope
        let currentBaseRef = baseRef
        let currentShowPorts = showPorts
        let currentAutoSync = settings.autoSyncManagedDocs
        let currentFollowLive = followLiveChanges
        let existingAnchors = anchorsByRepo[normalizeProjectPathKey(url.path)] ?? [:]
        let existingSelectedDoc = selectedDocPath
        let isWatcherTriggered = !changedPaths.isEmpty
        if !isWatcherTriggered {
            beginLoading()
        }

        Task.detached(priority: .userInitiated) { [weak self] in
            var scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            var built = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: currentLens, scope: currentScope)

            // Always compute diff (even when baseRef == "HEAD", comparing working tree vs HEAD)
            let diff = DocsEngine.computeBlueprintDiff(at: url, baseRef: currentBaseRef, currentFacts: scan.facts)
            DocsEngine.mergeDiff(diff, into: &built)

            let rules = DocsEngine.loadRules(at: url)
            let violations = DocsEngine.evaluateRules(graph: &built, rules: rules)

            let repoAnchors: [String: AnchorCoordinate]
            if existingAnchors.isEmpty {
                repoAnchors = Self.loadAnchorsOffMain(at: url)
            } else {
                repoAnchors = existingAnchors
            }
            BlueprintLayoutEngine.layout(graph: &built, anchors: repoAnchors)

            // Agent overlays (primary + linked git worktrees + .git/dcosmos/agent-intents.jsonl)
            let worktrees = GitWorktreeReader.listWorktrees(at: url)
            let primaryKey = normalizeProjectPathKey(url.path)
            var streamList: [AgentStreamOverlay] = []

            let worktreeCandidates: [WorktreeEntry] = worktrees.isEmpty
                ? [WorktreeEntry(path: url.path, branch: GitWorktreeReader.currentBranch(at: url) ?? "main")]
                : worktrees

            for wt in worktreeCandidates {
                let wtURL = URL(fileURLWithPath: wt.path)
                let wtDirtyWithStatus = GitWorktreeReader.dirtyFilesWithStatus(at: wtURL)
                let isPrimary = normalizeProjectPathKey(wt.path) == primaryKey
                if wtDirtyWithStatus.isEmpty && isPrimary { continue }
                let dirtyClean = wtDirtyWithStatus.map { entry -> String in
                    if entry.hasPrefix("?? ") { return String(entry.dropFirst(3)) }
                    if entry.hasPrefix("M ") { return String(entry.dropFirst(2)) }
                    return entry
                }
                let branch = wt.branch ?? GitWorktreeReader.currentBranch(at: wtURL) ?? "main"
                let aid = "wt:\(slugIdentifier(branch))"
                var touched: [String] = []
                for i in built.nodes.indices {
                    if built.nodes[i].boundPaths.contains(where: { bp in dirtyClean.contains { $0.hasPrefix(bp) || bp.hasPrefix($0) } }) {
                        if !built.nodes[i].activeAgentIds.contains(aid) {
                            built.nodes[i].activeAgentIds.append(aid)
                        }
                        if built.nodes[i].diffState == .unchanged && !dirtyClean.isEmpty {
                            built.nodes[i].diffState = .modified
                        }
                        touched.append(built.nodes[i].id)
                    }
                }
                if !dirtyClean.isEmpty || !isPrimary {
                    streamList.append(AgentStreamOverlay(
                        agentId: aid,
                        label: isPrimary ? "Branch \(branch)" : "Worktree \(branch)",
                        source: "worktree",
                        worktreePath: wt.path,
                        branchName: branch,
                        declaredIntent: dirtyClean.isEmpty ? "Clean linked worktree" : "\(dirtyClean.count) modified file(s)",
                        touchedNodeIds: touched,
                        dirtyFileCount: dirtyClean.count,
                        dirtyFiles: wtDirtyWithStatus
                    ))
                }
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
                    dirtyFiles: intent.targetPaths.map { "M \($0)" },
                    lastActivityAtMs: intent.timestampMs
                ))
            }

            if currentShowPorts {
                let ports = PolyglotExtractor.detectListeningPorts()
                let repoNameLower = url.lastPathComponent.lowercased()
                for i in built.nodes.indices {
                    let nodeLabel = built.nodes[i].label.lowercased()
                    if let matched = ports.first(where: { entry in
                        let proc = entry.command.lowercased()
                        return (!nodeLabel.isEmpty && (proc.contains(nodeLabel) || nodeLabel.contains(proc)))
                            || (!repoNameLower.isEmpty && (proc.contains(repoNameLower) || repoNameLower.contains(proc)))
                    }) {
                        built.nodes[i].activeRuntimePort = matched.port
                    }
                }
            }

            var scannedDocs = DocsEngine.scanDocs(at: url, facts: scan.facts)
            var autoSyncedCount = 0
            if currentAutoSync && isWatcherTriggered {
                for doc in scannedDocs where doc.driftedBlockCount > 0 {
                    autoSyncedCount += DocsEngine.applyDocSync(at: url, docRelPath: doc.relPath, facts: scan.facts)
                }
                if autoSyncedCount > 0 {
                    scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
                    scannedDocs = DocsEngine.scanDocs(at: url, facts: scan.facts)
                }
            }

            // Propagate doc drift + broken refs onto matching graph nodes
            for doc in scannedDocs {
                let warnings = doc.driftedBlockCount + doc.brokenRefs.count
                guard warnings > 0 else { continue }
                let docStem = URL(fileURLWithPath: doc.relPath).deletingPathExtension().lastPathComponent.lowercased()
                for i in built.nodes.indices {
                    let matchesPath = built.nodes[i].boundPaths.contains { bp in
                        doc.relPath.contains(bp) || bp.contains(doc.relPath)
                    }
                    let matchesStem = !docStem.isEmpty && (
                        built.nodes[i].label.lowercased().contains(docStem)
                        || built.nodes[i].id.lowercased().contains(docStem)
                    )
                    if matchesPath || matchesStem {
                        built.nodes[i].driftWarningCount += warnings
                    }
                }
            }

            let docReport = DocsEngine.buildDoctorReport(repoURL: url, scan: scan, docs: scannedDocs, ruleViolations: violations)
            let preview = MermaidCodec.emitMermaid(graph: built, syncId: "macos-live")
            let nextSelectedDoc = existingSelectedDoc ?? scannedDocs.first?.relPath
            let patches = nextSelectedDoc.map { DocsEngine.previewDocSync(at: url, docRelPath: $0, facts: scan.facts) } ?? []

            var followNodeId: String?
            if currentFollowLive && !changedPaths.isEmpty {
                let firstChanged = changedPaths[0].lowercased()
                followNodeId = built.nodes.first(where: { node in
                    node.boundPaths.contains { bp in
                        let normBp = bp.lowercased()
                        return !normBp.isEmpty && (firstChanged.hasPrefix(normBp) || normBp.hasPrefix(firstChanged) || firstChanged.contains(normBp))
                    }
                })?.id
            }

            await MainActor.run { [built, scannedDocs, streamList, docReport, preview, nextSelectedDoc, patches, repoAnchors, followNodeId, autoSyncedCount] in
                guard let self else { return }
                if !isWatcherTriggered {
                    self.endLoading()
                }
                guard self.refreshGeneration == gen else { return }
                self.anchorsByRepo[normalizeProjectPathKey(url.path)] = repoAnchors
                self.graph = built
                self.docs = scannedDocs
                self.agents = streamList
                self.doctor = docReport
                self.mermaidPreview = preview
                if self.selectedDocPath == nil {
                    self.selectedDocPath = nextSelectedDoc
                }
                self.docPatches = patches
                if let followNodeId {
                    self.selectedNodeId = followNodeId
                }
                if autoSyncedCount > 0 {
                    self.appendDebugLog(source: "system", level: "info", message: "Auto-synced \(autoSyncedCount) managed Mermaid block(s)")
                }
                self.activityPulse += 1
                self.refreshSplitPanes()
                self.refreshCommitDrift()
            }
        }
    }

    nonisolated private static func loadAnchorsOffMain(at repoURL: URL) -> [String: AnchorCoordinate] {
        let url = repoURL.appendingPathComponent(".dcosmos/anchors.json")
        guard let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode([String: AnchorCoordinate].self, from: data) else {
            return [:]
        }
        return decoded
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
        guard let last = navHistory.last else { return }
        let remaining = Array(navHistory.dropLast())
        navHistory = remaining
        if last.workspaceSurface == .system {
            workspaceSurface = .system
            systemDrillStack = [.system(label: "System")]
        } else if let path = last.repoPath {
            openRepo(path, lens: last.lens, preserveSurface: false, recordHistory: false)
        }
        navHistory = remaining
    }

    func setActiveWorkspaceId(_ id: String?) {
        updateSettings { $0.activeWorkspaceId = id }
        systemDrillStack = [.system(label: "System")]
        if let id, let group = settings.workspaceGroups.first(where: { $0.id == id }) {
            let allowed = Set(group.projectPaths.map { normalizeProjectPathKey($0) })
            if let current = activeRepo, !allowed.contains(normalizeProjectPathKey(current)) {
                watcher?.stop()
                watcher = nil
                activeRepo = nil
                graph = BlueprintGraph(repoRoot: "", lens: lens)
                docs = []
                agents = []
                doctor = nil
                mermaidPreview = ""
                selectedNodeId = nil
                selectedDocPath = nil
                docPatches = []
            }
        }
        refreshCommitDrift()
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
        guard extraPanes.count < 3 else {
            showToast("Maximum of 4 split canvases reached")
            return
        }
        let id = "pane-\(nextPaneSeq)"
        nextPaneSeq += 1
        let useLens = paneLens ?? lens
        if viewMode == .docs {
            viewMode = .split
        }
        let pane = CanvasPane(id: id, lens: useLens, scope: paneScope, graph: nil, selectedNodeId: nil, loading: activeRepo != nil)
        extraPanes.append(pane)
        guard let repo = activeRepo else { return }
        let url = URL(fileURLWithPath: repo)
        Task.detached(priority: .userInitiated) { [weak self] in
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: useLens, scope: paneScope)
            BlueprintLayoutEngine.layout(graph: &g)
            await MainActor.run { [weak self, g] in
                guard let self, let idx = self.extraPanes.firstIndex(where: { $0.id == id }) else { return }
                self.extraPanes[idx].graph = g
                self.extraPanes[idx].loading = false
            }
        }
    }

    func closeSplitPane(_ paneId: String) {
        extraPanes.removeAll { $0.id == paneId }
        if fullscreenPaneId == paneId { fullscreenPaneId = nil }
    }

    func setSplitPaneLens(_ paneId: String, lens newLens: DiagramLens) {
        guard let idx = extraPanes.firstIndex(where: { $0.id == paneId }) else { return }
        let paneScope = extraPanes[idx].scope
        extraPanes[idx].lens = newLens
        guard let repo = activeRepo else { return }
        extraPanes[idx].loading = true
        let url = URL(fileURLWithPath: repo)
        Task.detached(priority: .userInitiated) { [weak self] in
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: newLens, scope: paneScope)
            BlueprintLayoutEngine.layout(graph: &g)
            await MainActor.run { [weak self, g] in
                guard let self, let i = self.extraPanes.firstIndex(where: { $0.id == paneId }) else { return }
                self.extraPanes[i].graph = g
                self.extraPanes[i].loading = false
            }
        }
    }

    func refreshSplitPanes() {
        guard let repo = activeRepo, !extraPanes.isEmpty else { return }
        let snapshot = extraPanes.map { ($0.id, $0.lens, $0.scope) }
        let url = URL(fileURLWithPath: repo)
        Task.detached(priority: .userInitiated) { [weak self] in
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            var results: [(String, BlueprintGraph)] = []
            for (paneId, paneLens, paneScope) in snapshot {
                var g = PolyglotExtractor.buildBlueprintGraph(repoRoot: url.path, facts: scan.facts, lens: paneLens, scope: paneScope)
                BlueprintLayoutEngine.layout(graph: &g)
                results.append((paneId, g))
            }
            await MainActor.run { [weak self, results] in
                guard let self else { return }
                for (paneId, g) in results {
                    if let idx = self.extraPanes.firstIndex(where: { $0.id == paneId }) {
                        self.extraPanes[idx].graph = g
                        self.extraPanes[idx].loading = false
                    }
                }
            }
        }
    }

    // MARK: - Docs & Pinning

    func selectDoc(_ relPath: String?) {
        selectedDocPath = relPath
        docPatches = []
        guard let repo = activeRepo, let relPath else { return }
        let url = URL(fileURLWithPath: repo)
        Task.detached(priority: .userInitiated) { [weak self] in
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            let patches = DocsEngine.previewDocSync(at: url, docRelPath: relPath, facts: scan.facts)
            await MainActor.run { [weak self, patches] in
                guard let self, self.selectedDocPath == relPath else { return }
                self.docPatches = patches
            }
        }
    }

    func syncDoc(_ relPath: String) {
        guard let repo = activeRepo else { return }
        let url = URL(fileURLWithPath: repo)
        Task.detached(priority: .userInitiated) { [weak self] in
            let scan = PolyglotExtractor.scanWorkspaceIncremental(at: url)
            let count = DocsEngine.applyDocSync(at: url, docRelPath: relPath, facts: scan.facts)
            await MainActor.run { [weak self] in
                guard let self else { return }
                self.showToast("Synced \(count) managed Mermaid block(s) in \(relPath)")
                self.refreshActiveRepo()
                self.selectDoc(relPath)
            }
        }
    }

    func pinNodePosition(id: String, x: Double, y: Double) {
        if let idx = graph.nodes.firstIndex(where: { $0.id == id }) {
            graph.nodes[idx].x = x
            graph.nodes[idx].y = y
            graph.nodes[idx].pinned = true
            rerouteEdgesForNodeInMemory(movedNodeId: id)
        }
        guard let repo = activeRepo else { return }
        let key = normalizeProjectPathKey(repo)
        var map = anchorsByRepo[key] ?? [:]
        map[id] = AnchorCoordinate(x: x, y: y, pinned: true)
        anchorsByRepo[key] = map

        guard settings.anchorStorage == "sidecar" else {
            return
        }
        anchorSaveTask?.cancel()
        let repoURL = URL(fileURLWithPath: repo)
        anchorSaveTask = Task.detached(priority: .utility) {
            try? await Task.sleep(nanoseconds: 250_000_000)
            guard !Task.isCancelled else { return }
            Self.saveAnchorsOffMain(map, at: repoURL)
        }
    }

    private func rerouteEdgesForNodeInMemory(movedNodeId: String) {
        let nodeById = Dictionary(uniqueKeysWithValues: graph.nodes.map { ($0.id, $0) })
        for i in graph.edges.indices {
            let srcId = graph.edges[i].sourceId
            let dstId = graph.edges[i].targetId
            guard srcId == movedNodeId || dstId == movedNodeId,
                  let s = nodeById[srcId],
                  let t = nodeById[dstId] else { continue }
            let sx = s.x + s.width
            let sy = s.y + s.height / 2
            let tx = t.x
            let ty = t.y + t.height / 2
            if tx >= sx + 20 {
                let midX = (sx + tx) / 2
                graph.edges[i].points = [[sx, sy], [midX, sy], [midX, ty], [tx, ty]]
            } else {
                let detentY = min(s.y, t.y) - 28
                graph.edges[i].points = [
                    [s.x + s.width / 2, s.y],
                    [s.x + s.width / 2, detentY],
                    [t.x + t.width / 2, detentY],
                    [t.x + t.width / 2, t.y]
                ]
            }
        }
    }

    nonisolated private static func saveAnchorsOffMain(_ map: [String: AnchorCoordinate], at repoURL: URL) {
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

    func removeProjectFromWorkspace(workspaceId: String, repoPath: String) {
        let targetKey = normalizeProjectPathKey(repoPath)
        updateSettings { s in
            guard let idx = s.workspaceGroups.firstIndex(where: { $0.id == workspaceId }) else { return }
            s.workspaceGroups[idx].projectPaths.removeAll { normalizeProjectPathKey($0) == targetKey }
        }
        showToast("Removed project from workspace (files untouched)")
    }

    func createSeparateDocsRepo(name: String, parentPath: String, template: ProjectTemplate) {
        let parentURL = URL(fileURLWithPath: parentPath)
        let cleanName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanName.isEmpty, !cleanName.contains("/"), !cleanName.contains("..") else {
            showToast("Invalid docs repository name")
            return
        }
        let target = parentURL.appendingPathComponent(cleanName, isDirectory: true)
        do {
            try createProject(parentURL: parentURL, name: cleanName, template: template, initGit: true)
            addWorkspaceRoot(parentURL.path)
            setDocsStorageConfig(mode: .separateRepo, docsRepoPath: target.path, updatePath: true)
            refreshCommitDrift()
            showToast("Created separate docs repo: \(cleanName)")
        } catch {
            appendDebugLog(source: "system", level: "error", message: "Failed to create docs repo: \(error.localizedDescription)")
            showToast("Failed to create docs repo: \(error.localizedDescription)")
        }
    }

    func removePinnedProject(_ repoPath: String) {
        let key = normalizeProjectPathKey(repoPath)
        updateSettings { s in
            s.recentRepos.removeAll { normalizeProjectPathKey($0) == key }
            s.hiddenRepos = dedupePaths([repoPath] + s.hiddenRepos, max: 200)
        }
        showToast("Removed from sCosmos (files untouched)")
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

        func writeIfAbsent(_ url: URL, _ content: String) throws {
            if !fm.fileExists(atPath: url.path) {
                try fm.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
                try content.write(to: url, atomically: true, encoding: .utf8)
            }
        }

        let config = """
        version = 1
        anchor_storage = "inline"
        docs_roots = ["docs", "src/content/docs", "README.md", "ARCHITECTURE.md"]
        """
        let rulesToml = """
        # sCosmos architecture boundary rules
        [[rules]]
        id = "no-ui-to-db"
        description = "UI containers should not query datastore tables directly"
        from_kind = "container"
        to_kind = "datastore"
        severity = "warn"
        """
        let dcosmosDir = target.appendingPathComponent(".dcosmos", isDirectory: true)
        try fm.createDirectory(at: dcosmosDir, withIntermediateDirectories: true)
        try writeIfAbsent(dcosmosDir.appendingPathComponent("config.toml"), config)
        try writeIfAbsent(dcosmosDir.appendingPathComponent("rules.toml"), rulesToml)

        let projectLabel = target.lastPathComponent
        let readmeContent = """
        # \(projectLabel)

        Managed with sCosmos live architecture blueprints.
        """
        try writeIfAbsent(target.appendingPathComponent("README.md"), readmeContent)

        let adrContent = """
        # ADR-001: Architecture Overview

        - Status: Accepted
        - Context: Initialized with sCosmos.
        - Decision: Keep architecture diagrams live and anchored in Markdown via `%% @dcosmos-sync`.
        """
        try writeIfAbsent(target.appendingPathComponent("docs/adr/ADR-001-architecture.md"), adrContent)

        if template == .astroStarlight {
            let docsDir = target.appendingPathComponent("src/content/docs", isDirectory: true)
            try fm.createDirectory(at: docsDir, withIntermediateDirectories: true)
            let archMdx = """
            ---
            title: System Architecture
            description: Live architecture blueprint synced by sCosmos.
            ---

            ```mermaid
            flowchart LR
                %% @dcosmos-sync id="overview" lens="c4-container"
                client("Client App") --> core["Core Engine"]
            ```
            """
            let indexMdx = """
            ---
            title: \(projectLabel)
            description: Architecture documentation powered by Astro Starlight & sCosmos.
            ---

            Welcome to the **\(projectLabel)** documentation site.
            See [System Architecture](./architecture) for the live blueprint.
            """
            let packageJson = """
            {
              "name": "\(slugIdentifier(projectLabel))",
              "version": "0.1.0",
              "private": true,
              "scripts": {
                "dev": "astro dev",
                "build": "astro build",
                "preview": "astro preview"
              },
              "dependencies": {
                "astro": "^4.0.0",
                "@astrojs/starlight": "^0.25.0"
              }
            }
            """
            let astroConfig = """
            import { defineConfig } from 'astro/config';
            import starlight from '@astrojs/starlight';

            export default defineConfig({
              integrations: [
                starlight({
                  title: '\(projectLabel)',
                }),
              ],
            });
            """
            try writeIfAbsent(docsDir.appendingPathComponent("architecture.mdx"), archMdx)
            try writeIfAbsent(docsDir.appendingPathComponent("index.mdx"), indexMdx)
            try writeIfAbsent(target.appendingPathComponent("package.json"), packageJson)
            try writeIfAbsent(target.appendingPathComponent("astro.config.mjs"), astroConfig)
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
            try writeIfAbsent(docsDir.appendingPathComponent("architecture.md"), archMd)
        }

        if initGit && !fm.fileExists(atPath: target.appendingPathComponent(".git").path) {
            if GitWorktreeReader.runGit(at: target, args: ["init", "-b", "main"]) == nil {
                _ = GitWorktreeReader.runGit(at: target, args: ["init"])
            }
        }

        addExistingProject(target.path)
        showToast("Ready: \(projectLabel)")
    }

    func setDocsStorageConfig(mode: DocsStorageMode? = nil, docsRepoPath: String? = nil, updatePath: Bool = false) {
        updateSettings { s in
            if let aid = s.activeWorkspaceId,
               let idx = s.workspaceGroups.firstIndex(where: { $0.id == aid }) {
                if let mode {
                    s.workspaceGroups[idx].docsStorageMode = mode
                    if mode == .dcosmos && !updatePath {
                        s.workspaceGroups[idx].docsRepoPath = nil
                    }
                }
                if updatePath { s.workspaceGroups[idx].docsRepoPath = docsRepoPath }
            } else {
                if let mode {
                    s.docsStorageMode = mode
                    if mode == .dcosmos && !updatePath {
                        s.docsRepoPath = nil
                    }
                }
                if updatePath { s.docsRepoPath = docsRepoPath }
            }
        }
    }

    func setProjectDocsStorage(_ projectPath: String, override: ProjectDocsStorageOverride?) {
        let key = normalizeProjectPathKey(projectPath)
        updateSettings { s in
            if let override {
                s.projectDocsStorage[key] = override
            } else {
                s.projectDocsStorage.removeValue(forKey: key)
            }
        }
    }

    func openDocsFolder(_ path: String) {
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        NSWorkspace.shared.open(url)
    }

    // MARK: - Active AI Agent Status

    func beginAiTask(action: String, provider: String, model: String?, folderPath: String? = nil) {
        let cleanModel = model?.trimmingCharacters(in: .whitespacesAndNewlines)
        activeAiTask = ActiveAiTask(
            id: UUID().uuidString,
            action: action,
            provider: provider,
            model: (cleanModel?.isEmpty == false) ? cleanModel : nil,
            status: .running,
            startedAt: Date(),
            finishedAt: nil,
            lastLine: "Starting \(provider)…",
            outputPath: nil,
            folderPath: folderPath,
            error: nil
        )
    }

    func updateAiTaskLog(_ line: String) {
        let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, activeAiTask?.status == .running else { return }
        activeAiTask?.lastLine = trimmed
    }

    func finishAiTask(outputPath: String? = nil, folderPath: String? = nil) {
        guard var task = activeAiTask else { return }
        task.status = .succeeded
        task.finishedAt = Date()
        if let outputPath { task.outputPath = outputPath }
        if let folderPath { task.folderPath = folderPath }
        activeAiTask = task
    }

    func failAiTask(_ error: String) {
        guard var task = activeAiTask else { return }
        task.status = .failed
        task.finishedAt = Date()
        task.error = error
        activeAiTask = task
    }

    func dismissAiTask() {
        activeAiTask = nil
    }

    func setProjectAppearance(_ projectPath: String, override: ProjectAppearanceOverride?) {
        let key = normalizeProjectPathKey(projectPath)
        updateSettings { s in
            if let override {
                let isEmpty = override.themeId == nil
                    && override.accentColor == nil
                    && override.surfaceOpacity == nil
                    && override.ambientEffect == nil
                    && override.ambientEffectIntensity == nil
                if isEmpty {
                    s.projectAppearances.removeValue(forKey: key)
                } else {
                    s.projectAppearances[key] = override
                }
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

    // MARK: - System Architecture Updates After a Push

    /// Looks for new pushes while the app is open. Reads local Git files only.
    private func startPushMonitor() {
        pushCheckTimer?.invalidate()
        let timer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in self?.checkArchitecturePush() }
        }
        timer.tolerance = 5
        pushCheckTimer = timer
    }

    private var architectureScope: (paths: [String], docsRoot: URL)? {
        let paths = activeWorkspaceProjects.map(\.path)
        guard !paths.isEmpty, let root = resolvedDocsStorage.docsRepoPath ?? activeRepo ?? paths.first else { return nil }
        return (paths, URL(fileURLWithPath: root))
    }

    func checkArchitecturePush() {
        pushCheckGeneration += 1
        let generation = pushCheckGeneration
        guard let scope = architectureScope else {
            architecturePush = ArchitecturePushStatus()
            return
        }
        Task { @MainActor in
            let status = await Task.detached(priority: .utility) {
                ArchitectureUpdater.pushStatus(projectPaths: scope.paths, docsRoot: scope.docsRoot)
            }.value
            // The user may have switched to another workspace in the meantime.
            guard pushCheckGeneration == generation, let now = architectureScope,
                  now.docsRoot == scope.docsRoot, now.paths == scope.paths else { return }
            if architecturePush != status {
                architecturePush = status
                refreshCommitDrift()
            }
            if !status.key.isEmpty, settings.autoUpdateArchitecture, !handledPushes.contains(status.key),
               activeAiTask?.status != .running {
                updateArchitecture(automatic: true)
            }
        }
    }

    /// `includeLocal` also covers commits that were not pushed yet.
    func updateArchitecture(includeLocal: Bool = false, automatic: Bool = false) {
        guard !architectureUpdating, let scope = architectureScope else { return }
        guard activeAiTask?.status != .running else {
            showToast("Another AI task is running. Try again when it is done.")
            return
        }
        // One automatic try per push: a failed one waits for the user instead of running again and again.
        if !architecturePush.key.isEmpty { handledPushes.insert(architecturePush.key) }
        let clis = SystemDigestAndNotes.detectLocalAiClis().filter(\.available)
        guard let cli = clis.first(where: { $0.id == settings.aiProvider }) ?? clis.first else {
            showToast("No AI tool found (codex, claude, gemini or agy), so the architecture was not updated")
            return
        }
        let model = settings.aiModel
        architectureUpdating = true
        beginAiTask(
            action: automatic
                ? "New push in \(architecturePush.projectNames): updating the system architecture"
                : "Updating the system architecture",
            provider: cli.id,
            model: model,
            folderPath: scope.docsRoot.appendingPathComponent("docs").path
        )
        let log: @Sendable (String) -> Void = { line in
            Task { @MainActor [weak self] in
                self?.updateAiTaskLog(line)
                self?.appendDebugLog(source: "agent", level: "info", message: line)
            }
        }
        Task { @MainActor in
            do {
                let changed = try await Task.detached(priority: .utility) {
                    try ArchitectureUpdater.update(
                        projectPaths: scope.paths, docsRoot: scope.docsRoot, cliId: cli.id, model: model,
                        includeLocal: includeLocal, onLogLine: log
                    )
                }.value
                finishAiTask(outputPath: changed ? "docs/architecture.md" : nil)
                showToast(changed
                    ? "System architecture updated"
                    : "Checked the new commits: the system architecture is still correct")
                architectureRevision += 1
                refreshCommitDrift()
            } catch {
                failAiTask(error.localizedDescription)
                showToast("The system architecture was not updated: \(error.localizedDescription)")
                appendDebugLog(source: "agent", level: "error", message: error.localizedDescription)
            }
            architectureUpdating = false
            checkArchitecturePush()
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
        if debugLogs.count > 400 {
            debugLogs.removeFirst(debugLogs.count - 400)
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
