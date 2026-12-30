import Foundation

// MARK: - Core Enums

public enum DiagramLens: String, Codable, CaseIterable, Identifiable, Hashable {
    case c4Context
    case c4Container
    case c4Component
    case c4Code
    case sequence
    case entityRelation
    case stateMachine
    case dataflow
    case blastRadius
    case runtime

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .c4Context: return "C4 Context"
        case .c4Container: return "C4 Container"
        case .c4Component: return "C4 Component"
        case .c4Code: return "C4 Code"
        case .sequence: return "Sequence"
        case .entityRelation: return "ER Schema"
        case .stateMachine: return "State"
        case .dataflow: return "Flow"
        case .blastRadius: return "Blast Radius"
        case .runtime: return "Runtime Ports"
        }
    }

    public var directiveName: String {
        switch self {
        case .c4Context: return "c4-context"
        case .c4Container: return "c4-container"
        case .c4Component: return "c4-component"
        case .c4Code: return "c4-code"
        case .sequence: return "sequence"
        case .entityRelation: return "er"
        case .stateMachine: return "state"
        case .dataflow: return "dataflow"
        case .blastRadius: return "blast-radius"
        case .runtime: return "runtime"
        }
    }

    public static func fromDirective(_ raw: String) -> DiagramLens? {
        switch raw.trimmingCharacters(in: .whitespaces).lowercased() {
        case "c4-context", "c4context": return .c4Context
        case "c4-container", "c4container", "c4": return .c4Container
        case "c4-component", "c4component": return .c4Component
        case "c4-code", "c4code": return .c4Code
        case "sequence", "sequencediagram": return .sequence
        case "er", "erdiagram", "entityrelation": return .entityRelation
        case "state", "statediagram", "state-machine": return .stateMachine
        case "dataflow", "flowchart": return .dataflow
        case "blast-radius", "blastradius": return .blastRadius
        case "runtime": return .runtime
        default: return nil
        }
    }
}

public enum NodeKind: String, Codable, Hashable {
    case actor
    case externalSystem
    case container
    case crateOrPackage
    case module
    case routeOrEndpoint
    case ipcCommand
    case dbTable
    case stateNode
    case queueOrTopic

    public var directiveName: String {
        switch self {
        case .actor: return "actor"
        case .externalSystem: return "external"
        case .container: return "container"
        case .crateOrPackage: return "crate"
        case .module: return "module"
        case .routeOrEndpoint: return "route"
        case .ipcCommand: return "ipc"
        case .dbTable: return "datastore"
        case .stateNode: return "state"
        case .queueOrTopic: return "queue"
        }
    }

    public static func fromDirective(_ raw: String) -> NodeKind? {
        switch raw.trimmingCharacters(in: .whitespaces).lowercased() {
        case "actor", "user": return .actor
        case "external", "externalsystem": return .externalSystem
        case "container": return .container
        case "crate", "package", "crateorpackage": return .crateOrPackage
        case "module": return .module
        case "route", "endpoint", "routeorendpoint": return .routeOrEndpoint
        case "ipc", "ipccommand": return .ipcCommand
        case "datastore", "db", "dbtable", "table": return .dbTable
        case "state", "statenode": return .stateNode
        case "queue", "topic", "queueortopic": return .queueOrTopic
        default: return nil
        }
    }
}

public enum DiffState: String, Codable, Hashable {
    case unchanged
    case added
    case modified
    case removed

    public func combine(_ other: DiffState) -> DiffState {
        if self == .removed || other == .removed { return .removed }
        if self == .added || other == .added { return .added }
        if self == .modified || other == .modified { return .modified }
        return .unchanged
    }
}

public enum EdgeKind: String, Codable, Hashable {
    case imports
    case calls
    case ipc
    case http
    case readsWrites
    case foreignKey
    case transitionsTo
    case publishes
}

public enum DocFramework: String, Codable, Hashable {
    case markdown
    case astroStarlight
    case mdx
    case vitepress
    case docusaurus
    case mkdocs
    case adr

    public var displayName: String {
        switch self {
        case .markdown: return "Markdown"
        case .astroStarlight: return "Astro Starlight"
        case .mdx: return "MDX"
        case .vitepress: return "VitePress"
        case .docusaurus: return "Docusaurus"
        case .mkdocs: return "MkDocs"
        case .adr: return "ADR"
        }
    }
}

public enum ExecutionZone: String, Codable, CaseIterable, Hashable {
    case edge
    case cloud
    case local
    case ci
    case external
}

public enum LogicNodeRole: String, Codable, Hashable {
    case trigger
    case decision
    case step
    case io
    case error
    case output
}

public enum ExplainMode: String, Codable, CaseIterable, Identifiable, Hashable {
    case summary
    case logicFlow = "logic-flow"
    case audit
    case contracts
    case walkthrough

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .summary: return "Summary"
        case .logicFlow: return "Logic Flow"
        case .audit: return "Audit"
        case .contracts: return "Contracts"
        case .walkthrough: return "Walkthrough"
        }
    }
}

public enum BackdropEffect: String, Codable, CaseIterable, Identifiable, Hashable {
    case none
    case hudWindow
    case sidebar
    case underWindowBackground

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .none: return "Solid"
        case .hudWindow: return "HUD Vibrancy"
        case .sidebar: return "Sidebar Blur"
        case .underWindowBackground: return "Under-Window Glass"
        }
    }
}

public enum AmbientEffect: String, Codable, CaseIterable, Identifiable, Hashable {
    case none
    case snowfall

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .none: return "None (Standard)"
        case .snowfall: return "Winter (Snowfall)"
        }
    }

    public var description: String {
        switch self {
        case .none:
            return "Clean workspace without animated seasonal or ambient effects."
        case .snowfall:
            return "Works with any theme. Gentle falling snow with interactive bottom snowdrifts that melt during activity."
        }
    }
}

public enum DocsStorageMode: String, Codable, CaseIterable, Identifiable, Hashable {
    case dcosmos
    case existingRepo
    case separateRepo

    public var id: String { rawValue }
}

public struct ProjectDocsStorageOverride: Codable, Equatable {
    public var docsStorageMode: DocsStorageMode
    public var docsRepoPath: String?

    public init(docsStorageMode: DocsStorageMode, docsRepoPath: String? = nil) {
        self.docsStorageMode = docsStorageMode
        self.docsRepoPath = docsRepoPath
    }
}

// MARK: - Extracted Facts Models

public struct ExtractedSymbol: Codable, Equatable {
    public var name: String
    public var kind: String // fn, struct, class, interface, route, ipc, state, enum
    public var line: Int
    public var isPublic: Bool

    public init(name: String, kind: String, line: Int, isPublic: Bool = true) {
        self.name = name
        self.kind = kind
        self.line = line
        self.isPublic = isPublic
    }
}

public struct TableColumn: Codable, Equatable {
    public var name: String
    public var colType: String
    public var isPrimary: Bool
    public var isForeignKey: Bool
    public var foreignTable: String?
    public var nullable: Bool

    public init(
        name: String,
        colType: String,
        isPrimary: Bool = false,
        isForeignKey: Bool = false,
        foreignTable: String? = nil,
        nullable: Bool = true
    ) {
        self.name = name
        self.colType = colType
        self.isPrimary = isPrimary
        self.isForeignKey = isForeignKey
        self.foreignTable = foreignTable
        self.nullable = nullable
    }
}

public struct TableSchema: Codable, Equatable {
    public var name: String
    public var line: Int
    public var columns: [TableColumn]

    public init(name: String, line: Int, columns: [TableColumn] = []) {
        self.name = name
        self.line = line
        self.columns = columns
    }
}

public struct ExtractedFileFacts: Codable, Equatable {
    public var relPath: String
    public var language: String
    public var packageOrCrate: String?
    public var imports: [String]
    public var symbols: [ExtractedSymbol]
    public var tables: [TableSchema]
    public var states: [String]
    public var routes: [String]
    public var httpCalls: [String]

    public init(
        relPath: String,
        language: String,
        packageOrCrate: String? = nil,
        imports: [String] = [],
        symbols: [ExtractedSymbol] = [],
        tables: [TableSchema] = [],
        states: [String] = [],
        routes: [String] = [],
        httpCalls: [String] = []
    ) {
        self.relPath = relPath
        self.language = language
        self.packageOrCrate = packageOrCrate
        self.imports = imports
        self.symbols = symbols
        self.tables = tables
        self.states = states
        self.routes = routes
        self.httpCalls = httpCalls
    }
}

// MARK: - Blueprint Graph Models

public struct BlueprintNode: Codable, Identifiable, Equatable {
    public var id: String
    public var parentId: String?
    public var kind: NodeKind
    public var label: String
    public var subtitle: String?
    public var boundPaths: [String]
    public var symbolName: String?
    public var lineRange: [Int]?
    public var x: Double
    public var y: Double
    public var width: Double
    public var height: Double
    public var pinned: Bool
    public var diffState: DiffState
    public var contractDeltaSummary: String?
    public var activeAgentIds: [String]
    public var driftWarningCount: Int
    public var activeRuntimePort: UInt16?

    public init(
        id: String,
        kind: NodeKind,
        label: String,
        subtitle: String? = nil,
        boundPaths: [String] = [],
        symbolName: String? = nil,
        lineRange: [Int]? = nil,
        x: Double = 0,
        y: Double = 0,
        width: Double = 190,
        height: Double = 64,
        pinned: Bool = false
    ) {
        self.id = id
        self.parentId = nil
        self.kind = kind
        self.label = label
        self.subtitle = subtitle
        self.boundPaths = boundPaths
        self.symbolName = symbolName
        self.lineRange = lineRange
        self.x = x
        self.y = y
        self.width = width
        self.height = height
        self.pinned = pinned
        self.diffState = .unchanged
        self.contractDeltaSummary = nil
        self.activeAgentIds = []
        self.driftWarningCount = 0
        self.activeRuntimePort = nil
    }
}

public struct BlueprintEdge: Codable, Identifiable, Equatable {
    public var id: String
    public var sourceId: String
    public var targetId: String
    public var kind: EdgeKind
    public var label: String?
    public var points: [[Double]]
    public var diffState: DiffState
    public var violatesRuleId: String?

    public init(sourceId: String, targetId: String, kind: EdgeKind, label: String? = nil) {
        self.id = "\(sourceId)->\(targetId):\(kind.rawValue)"
        self.sourceId = sourceId
        self.targetId = targetId
        self.kind = kind
        self.label = label
        self.points = []
        self.diffState = .unchanged
        self.violatesRuleId = nil
    }
}

public struct SequenceStep: Codable, Identifiable, Equatable {
    public var index: Int
    public var fromNodeId: String
    public var toNodeId: String
    public var message: String
    public var protocolName: String
    public var sourcePath: String?
    public var diffState: DiffState

    public var id: Int { index }

    public init(
        index: Int,
        fromNodeId: String,
        toNodeId: String,
        message: String,
        protocolName: String,
        sourcePath: String? = nil,
        diffState: DiffState = .unchanged
    ) {
        self.index = index
        self.fromNodeId = fromNodeId
        self.toNodeId = toNodeId
        self.message = message
        self.protocolName = protocolName
        self.sourcePath = sourcePath
        self.diffState = diffState
    }
}

public struct ErColumnSpec: Codable, Equatable, Hashable {
    public var name: String
    public var colType: String
    public var isPrimary: Bool
    public var isForeignKey: Bool
    public var nullable: Bool
    public var diffState: DiffState

    public init(
        name: String,
        colType: String,
        isPrimary: Bool = false,
        isForeignKey: Bool = false,
        nullable: Bool = true,
        diffState: DiffState = .unchanged
    ) {
        self.name = name
        self.colType = colType
        self.isPrimary = isPrimary
        self.isForeignKey = isForeignKey
        self.nullable = nullable
        self.diffState = diffState
    }
}

public struct BlueprintGraph: Codable, Equatable {
    public var repoRoot: String
    public var lens: DiagramLens
    public var scope: String?
    public var baseRef: String
    public var generatedAtMs: Int64
    public var computeDurationMs: Double
    public var nodes: [BlueprintNode]
    public var edges: [BlueprintEdge]
    public var sequenceSteps: [SequenceStep]
    public var erColumns: [String: [ErColumnSpec]]

    public init(
        repoRoot: String,
        lens: DiagramLens,
        scope: String? = nil,
        baseRef: String = "HEAD",
        nodes: [BlueprintNode] = [],
        edges: [BlueprintEdge] = [],
        sequenceSteps: [SequenceStep] = [],
        erColumns: [String: [ErColumnSpec]] = [:]
    ) {
        self.repoRoot = repoRoot
        self.lens = lens
        self.scope = scope
        self.baseRef = baseRef
        self.generatedAtMs = Int64(Date().timeIntervalSince1970 * 1000)
        self.computeDurationMs = 0
        self.nodes = nodes
        self.edges = edges
        self.sequenceSteps = sequenceSteps
        self.erColumns = erColumns
    }
}

public struct BlueprintDiff: Codable, Equatable {
    public var baseRef: String
    public var addedNodeIds: [String]
    public var modifiedNodeIds: [String]
    public var removedNodes: [BlueprintNode]
    public var contractDeltas: [String: String]
    public var ruleViolationCount: Int

    public init(
        baseRef: String,
        addedNodeIds: [String] = [],
        modifiedNodeIds: [String] = [],
        removedNodes: [BlueprintNode] = [],
        contractDeltas: [String: String] = [:],
        ruleViolationCount: Int = 0
    ) {
        self.baseRef = baseRef
        self.addedNodeIds = addedNodeIds
        self.modifiedNodeIds = modifiedNodeIds
        self.removedNodes = removedNodes
        self.contractDeltas = contractDeltas
        self.ruleViolationCount = ruleViolationCount
    }
}

// MARK: - Agents, Docs & Diagnostics Models

public struct AgentStreamOverlay: Codable, Identifiable, Equatable {
    public var agentId: String
    public var label: String
    public var source: String
    public var worktreePath: String
    public var branchName: String?
    public var declaredIntent: String?
    public var touchedNodeIds: [String]
    public var dirtyFileCount: Int
    public var dirtyFiles: [String]
    public var lastActivityAtMs: Int64

    public var id: String { agentId }

    public init(
        agentId: String,
        label: String,
        source: String,
        worktreePath: String,
        branchName: String? = nil,
        declaredIntent: String? = nil,
        touchedNodeIds: [String] = [],
        dirtyFileCount: Int = 0,
        dirtyFiles: [String] = [],
        lastActivityAtMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)
    ) {
        self.agentId = agentId
        self.label = label
        self.source = source
        self.worktreePath = worktreePath
        self.branchName = branchName
        self.declaredIntent = declaredIntent
        self.touchedNodeIds = touchedNodeIds
        self.dirtyFileCount = dirtyFileCount
        self.dirtyFiles = dirtyFiles
        self.lastActivityAtMs = lastActivityAtMs
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        agentId = try c.decode(String.self, forKey: .agentId)
        label = try c.decode(String.self, forKey: .label)
        source = try c.decode(String.self, forKey: .source)
        worktreePath = try c.decode(String.self, forKey: .worktreePath)
        branchName = try c.decodeIfPresent(String.self, forKey: .branchName)
        declaredIntent = try c.decodeIfPresent(String.self, forKey: .declaredIntent)
        touchedNodeIds = try c.decodeIfPresent([String].self, forKey: .touchedNodeIds) ?? []
        dirtyFileCount = try c.decodeIfPresent(Int.self, forKey: .dirtyFileCount) ?? 0
        dirtyFiles = try c.decodeIfPresent([String].self, forKey: .dirtyFiles) ?? []
        lastActivityAtMs = try c.decodeIfPresent(Int64.self, forKey: .lastActivityAtMs) ?? Int64(Date().timeIntervalSince1970 * 1000)
    }
}

public struct BrokenDocRef: Codable, Equatable, Identifiable {
    public var line: Int
    public var rawRef: String
    public var reason: String
    public var suggestedReplacement: String?

    public var id: String { "\(line):\(rawRef)" }

    public init(line: Int, rawRef: String, reason: String = "missingFile", suggestedReplacement: String? = nil) {
        self.line = line
        self.rawRef = rawRef
        self.reason = reason
        self.suggestedReplacement = suggestedReplacement
    }
}

public struct ManagedBlockInfo: Codable, Equatable, Identifiable {
    public var id: String
    public var lens: DiagramLens
    public var scope: String?
    public var startByte: Int
    public var endByte: Int
    public var startLine: Int
    public var endLine: Int
    public var synced: Bool

    public init(
        id: String,
        lens: DiagramLens,
        scope: String? = nil,
        startByte: Int,
        endByte: Int,
        startLine: Int,
        endLine: Int,
        synced: Bool
    ) {
        self.id = id
        self.lens = lens
        self.scope = scope
        self.startByte = startByte
        self.endByte = endByte
        self.startLine = startLine
        self.endLine = endLine
        self.synced = synced
    }
}

public struct DocTargetSummary: Codable, Identifiable, Equatable {
    public var relPath: String
    public var framework: DocFramework
    public var title: String
    public var managedBlockCount: Int
    public var driftedBlockCount: Int
    public var managedBlocks: [ManagedBlockInfo]
    public var brokenRefs: [BrokenDocRef]

    public var id: String { relPath }

    public init(
        relPath: String,
        framework: DocFramework,
        title: String,
        managedBlockCount: Int,
        driftedBlockCount: Int = 0,
        managedBlocks: [ManagedBlockInfo] = [],
        brokenRefs: [BrokenDocRef] = []
    ) {
        self.relPath = relPath
        self.framework = framework
        self.title = title
        self.managedBlockCount = managedBlockCount
        self.driftedBlockCount = driftedBlockCount
        self.managedBlocks = managedBlocks
        self.brokenRefs = brokenRefs
    }
}

public struct ManagedBlockPatch: Codable, Identifiable, Equatable {
    public var relPath: String
    public var blockId: String
    public var lens: DiagramLens
    public var oldContent: String
    public var newContent: String
    public var startByte: Int
    public var endByte: Int
    public var changed: Bool

    public var id: String { "\(relPath)::\(blockId)::\(startByte)" }

    public init(
        relPath: String,
        blockId: String,
        lens: DiagramLens,
        oldContent: String,
        newContent: String,
        startByte: Int,
        endByte: Int,
        changed: Bool
    ) {
        self.relPath = relPath
        self.blockId = blockId
        self.lens = lens
        self.oldContent = oldContent
        self.newContent = newContent
        self.startByte = startByte
        self.endByte = endByte
        self.changed = changed
    }
}

public struct DoctorCheckItem: Codable, Identifiable, Equatable {
    public var id: String
    public var label: String
    public var status: String // ok, warn, error
    public var detail: String

    public init(id: String, label: String, status: String, detail: String) {
        self.id = id
        self.label = label
        self.status = status
        self.detail = detail
    }
}

public struct DoctorReport: Codable, Equatable {
    public var repoRoot: String
    public var healthScore: Int
    public var totalFilesIndexed: Int
    public var cacheHitCount: Int
    public var cacheMissCount: Int
    public var indexDurationMs: Double
    public var totalDocFiles: Int
    public var managedBlocks: Int
    public var driftedBlocks: Int
    public var brokenRefCount: Int
    public var ruleViolationCount: Int
    public var checks: [DoctorCheckItem]
    public var undocumentedHotDirs: [String]

    public init(
        repoRoot: String,
        healthScore: Int = 100,
        totalFilesIndexed: Int = 0,
        cacheHitCount: Int = 0,
        cacheMissCount: Int = 0,
        indexDurationMs: Double = 0,
        totalDocFiles: Int = 0,
        managedBlocks: Int = 0,
        driftedBlocks: Int = 0,
        brokenRefCount: Int = 0,
        ruleViolationCount: Int = 0,
        checks: [DoctorCheckItem] = [],
        undocumentedHotDirs: [String] = []
    ) {
        self.repoRoot = repoRoot
        self.healthScore = healthScore
        self.totalFilesIndexed = totalFilesIndexed
        self.cacheHitCount = cacheHitCount
        self.cacheMissCount = cacheMissCount
        self.indexDurationMs = indexDurationMs
        self.totalDocFiles = totalDocFiles
        self.managedBlocks = managedBlocks
        self.driftedBlocks = driftedBlocks
        self.brokenRefCount = brokenRefCount
        self.ruleViolationCount = ruleViolationCount
        self.checks = checks
        self.undocumentedHotDirs = undocumentedHotDirs
    }
}

// MARK: - Workspaces & Settings Models

public struct SubprojectEntry: Codable, Identifiable, Equatable {
    public var path: String
    public var relPath: String
    public var name: String
    public var kind: String

    public var id: String { path }

    public init(path: String, relPath: String, name: String, kind: String) {
        self.path = path
        self.relPath = relPath
        self.name = name
        self.kind = kind
    }
}

public struct WorkspaceEntry: Codable, Identifiable, Equatable {
    public var path: String
    public var name: String
    public var docFramework: DocFramework?
    public var branch: String?
    public var dirtyCount: Int
    public var worktreeCount: Int
    public var driftCount: Int
    public var activeAgentCount: Int
    public var subprojects: [SubprojectEntry]

    public var id: String { path }

    public init(
        path: String,
        name: String,
        docFramework: DocFramework? = nil,
        branch: String? = nil,
        dirtyCount: Int = 0,
        worktreeCount: Int = 1,
        driftCount: Int = 0,
        activeAgentCount: Int = 0,
        subprojects: [SubprojectEntry] = []
    ) {
        self.path = path
        self.name = name
        self.docFramework = docFramework
        self.branch = branch
        self.dirtyCount = dirtyCount
        self.worktreeCount = worktreeCount
        self.driftCount = driftCount
        self.activeAgentCount = activeAgentCount
        self.subprojects = subprojects
    }
}

public struct ProjectAppearanceOverride: Codable, Equatable {
    public var themeId: String?
    public var accentColor: String?
    public var surfaceOpacity: Double?
    public var ambientEffect: AmbientEffect?
    public var ambientEffectIntensity: Double?

    public init(
        themeId: String? = nil,
        accentColor: String? = nil,
        surfaceOpacity: Double? = nil,
        ambientEffect: AmbientEffect? = nil,
        ambientEffectIntensity: Double? = nil
    ) {
        self.themeId = themeId
        self.accentColor = accentColor
        self.surfaceOpacity = surfaceOpacity
        self.ambientEffect = ambientEffect
        self.ambientEffectIntensity = ambientEffectIntensity
    }
}

public struct WorkspaceGroup: Codable, Identifiable, Equatable {
    public var id: String
    public var name: String
    public var projectPaths: [String]
    public var docsStorageMode: DocsStorageMode?
    public var docsRepoPath: String?

    public init(
        id: String,
        name: String,
        projectPaths: [String] = [],
        docsStorageMode: DocsStorageMode? = nil,
        docsRepoPath: String? = nil
    ) {
        self.id = id
        self.name = name
        self.projectPaths = projectPaths
        self.docsStorageMode = docsStorageMode
        self.docsRepoPath = docsRepoPath
    }
}

public struct AppSettings: Codable, Equatable {
    public var themeId: String
    public var accentColor: String?
    public var backdropEffect: BackdropEffect
    public var surfaceOpacity: Double
    public var translucentChrome: Bool
    public var ambientEffect: AmbientEffect
    public var ambientEffectIntensity: Double
    public var monoFontSize: Double
    public var showTechBadges: Bool
    public var projectAppearances: [String: ProjectAppearanceOverride]
    public var workspaceGroups: [WorkspaceGroup]
    public var activeWorkspaceId: String?
    public var hiddenRepos: [String]
    public var recentRepos: [String]
    public var workspaceRoots: [String]
    public var autoSyncManagedDocs: Bool
    public var anchorStorage: String
    public var docsStorageMode: DocsStorageMode
    public var docsRepoPath: String?
    public var projectDocsStorage: [String: ProjectDocsStorageOverride]
    public var aiProvider: String?
    public var aiModel: String?
    /// Updates the system architecture with AI after a push. When off, the app only shows a notice.
    public var autoUpdateArchitecture: Bool

    public init(
        themeId: String = "dcosmos-observatory",
        accentColor: String? = nil,
        backdropEffect: BackdropEffect = .hudWindow,
        surfaceOpacity: Double = 0.94,
        translucentChrome: Bool = true,
        ambientEffect: AmbientEffect = .none,
        ambientEffectIntensity: Double = 0.55,
        monoFontSize: Double = 12,
        showTechBadges: Bool = true,
        projectAppearances: [String: ProjectAppearanceOverride] = [:],
        workspaceGroups: [WorkspaceGroup] = [],
        activeWorkspaceId: String? = nil,
        hiddenRepos: [String] = [],
        recentRepos: [String] = [],
        workspaceRoots: [String] = [],
        autoSyncManagedDocs: Bool = false,
        anchorStorage: String = "inline",
        docsStorageMode: DocsStorageMode = .dcosmos,
        docsRepoPath: String? = nil,
        projectDocsStorage: [String: ProjectDocsStorageOverride] = [:],
        aiProvider: String? = nil,
        aiModel: String? = nil,
        autoUpdateArchitecture: Bool = true
    ) {
        self.themeId = themeId
        self.accentColor = accentColor
        self.backdropEffect = backdropEffect
        self.surfaceOpacity = surfaceOpacity
        self.translucentChrome = translucentChrome
        self.ambientEffect = ambientEffect
        self.ambientEffectIntensity = ambientEffectIntensity
        self.monoFontSize = monoFontSize
        self.showTechBadges = showTechBadges
        self.projectAppearances = projectAppearances
        self.workspaceGroups = workspaceGroups
        self.activeWorkspaceId = activeWorkspaceId
        self.hiddenRepos = hiddenRepos
        self.recentRepos = recentRepos
        self.workspaceRoots = workspaceRoots
        self.autoSyncManagedDocs = autoSyncManagedDocs
        self.anchorStorage = anchorStorage
        self.docsStorageMode = docsStorageMode
        self.docsRepoPath = docsRepoPath
        self.projectDocsStorage = projectDocsStorage
        self.aiProvider = aiProvider
        self.aiModel = aiModel
        self.autoUpdateArchitecture = autoUpdateArchitecture
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        themeId = try c.decodeIfPresent(String.self, forKey: .themeId) ?? "dcosmos-observatory"
        accentColor = try c.decodeIfPresent(String.self, forKey: .accentColor)
        backdropEffect = try c.decodeIfPresent(BackdropEffect.self, forKey: .backdropEffect) ?? .hudWindow
        surfaceOpacity = try c.decodeIfPresent(Double.self, forKey: .surfaceOpacity) ?? 0.94
        translucentChrome = try c.decodeIfPresent(Bool.self, forKey: .translucentChrome) ?? true
        ambientEffect = try c.decodeIfPresent(AmbientEffect.self, forKey: .ambientEffect) ?? .none
        ambientEffectIntensity = try c.decodeIfPresent(Double.self, forKey: .ambientEffectIntensity) ?? 0.55
        monoFontSize = try c.decodeIfPresent(Double.self, forKey: .monoFontSize) ?? 12
        showTechBadges = try c.decodeIfPresent(Bool.self, forKey: .showTechBadges) ?? true
        projectAppearances = try c.decodeIfPresent([String: ProjectAppearanceOverride].self, forKey: .projectAppearances) ?? [:]
        workspaceGroups = try c.decodeIfPresent([WorkspaceGroup].self, forKey: .workspaceGroups) ?? []
        activeWorkspaceId = try c.decodeIfPresent(String.self, forKey: .activeWorkspaceId)
        hiddenRepos = try c.decodeIfPresent([String].self, forKey: .hiddenRepos) ?? []
        recentRepos = try c.decodeIfPresent([String].self, forKey: .recentRepos) ?? []
        workspaceRoots = try c.decodeIfPresent([String].self, forKey: .workspaceRoots) ?? []
        autoSyncManagedDocs = try c.decodeIfPresent(Bool.self, forKey: .autoSyncManagedDocs) ?? false
        anchorStorage = try c.decodeIfPresent(String.self, forKey: .anchorStorage) ?? "inline"
        docsStorageMode = try c.decodeIfPresent(DocsStorageMode.self, forKey: .docsStorageMode) ?? .dcosmos
        docsRepoPath = try c.decodeIfPresent(String.self, forKey: .docsRepoPath)
        projectDocsStorage = try c.decodeIfPresent([String: ProjectDocsStorageOverride].self, forKey: .projectDocsStorage) ?? [:]
        aiProvider = try c.decodeIfPresent(String.self, forKey: .aiProvider)
        aiModel = try c.decodeIfPresent(String.self, forKey: .aiModel)
        autoUpdateArchitecture = try c.decodeIfPresent(Bool.self, forKey: .autoUpdateArchitecture) ?? true
    }
}

// MARK: - Logic Flow, Internals, Screen Memories, Search & Commit Drift

public struct LogicParamSpec: Codable, Identifiable, Equatable {
    public var name: String
    public var typeHint: String?
    public var defaultSample: String

    public var id: String { name }

    public init(name: String, typeHint: String? = nil, defaultSample: String) {
        self.name = name
        self.typeHint = typeHint
        self.defaultSample = defaultSample
    }
}

public struct LogicFlowNode: Codable, Identifiable, Equatable {
    public var id: String
    public var role: LogicNodeRole
    public var label: String
    public var detail: String
    public var layer: Int
    public var filePath: String?
    public var lineStart: Int?
    public var lineEnd: Int?
    public var codeSnippet: String?
    public var bindings: [String]
    public var drillTarget: String?
    public var conditionExpr: String?
    public var transformHint: String?

    public init(
        id: String,
        role: LogicNodeRole,
        label: String,
        detail: String,
        layer: Int,
        filePath: String? = nil,
        lineStart: Int? = nil,
        lineEnd: Int? = nil,
        codeSnippet: String? = nil,
        bindings: [String] = [],
        drillTarget: String? = nil,
        conditionExpr: String? = nil,
        transformHint: String? = nil
    ) {
        self.id = id
        self.role = role
        self.label = label
        self.detail = detail
        self.layer = layer
        self.filePath = filePath
        self.lineStart = lineStart
        self.lineEnd = lineEnd
        self.codeSnippet = codeSnippet
        self.bindings = bindings
        self.drillTarget = drillTarget
        self.conditionExpr = conditionExpr
        self.transformHint = transformHint
    }
}

public struct LogicFlowEdge: Codable, Identifiable, Equatable {
    public var id: String
    public var from: String
    public var to: String
    public var label: String?
    public var kind: String

    public init(id: String, from: String, to: String, label: String? = nil, kind: String = "flow") {
        self.id = id
        self.from = from
        self.to = to
        self.label = label
        self.kind = kind
    }
}

public struct RuntimeBinding: Codable, Identifiable, Equatable {
    public var name: String
    public var kind: String
    public var detail: String
    public var sourcePath: String?

    public var id: String { "\(kind):\(name)" }

    public init(name: String, kind: String, detail: String, sourcePath: String? = nil) {
        self.name = name
        self.kind = kind
        self.detail = detail
        self.sourcePath = sourcePath
    }
}

public struct ElementHandlerSummary: Codable, Identifiable, Equatable {
    public var id: String
    public var name: String
    public var triggerKind: String
    public var filePath: String
    public var lineStart: Int
    public var lineEnd: Int
    public var summary: String
    public var bindings: [String]

    public init(
        id: String,
        name: String,
        triggerKind: String,
        filePath: String,
        lineStart: Int,
        lineEnd: Int,
        summary: String,
        bindings: [String] = []
    ) {
        self.id = id
        self.name = name
        self.triggerKind = triggerKind
        self.filePath = filePath
        self.lineStart = lineStart
        self.lineEnd = lineEnd
        self.summary = summary
        self.bindings = bindings
    }
}

public struct ElementInternals: Codable, Equatable {
    public var repoRoot: String
    public var elementName: String
    public var scopePath: String?
    public var runtimeKind: String
    public var zone: ExecutionZone?
    public var handlers: [ElementHandlerSummary]
    public var bindings: [RuntimeBinding]
    public var nodes: [LogicFlowNode]
    public var edges: [LogicFlowEdge]
    public var aiFlowDocPath: String?

    public init(
        repoRoot: String,
        elementName: String,
        scopePath: String? = nil,
        runtimeKind: String,
        zone: ExecutionZone? = nil,
        handlers: [ElementHandlerSummary] = [],
        bindings: [RuntimeBinding] = [],
        nodes: [LogicFlowNode] = [],
        edges: [LogicFlowEdge] = [],
        aiFlowDocPath: String? = nil
    ) {
        self.repoRoot = repoRoot
        self.elementName = elementName
        self.scopePath = scopePath
        self.runtimeKind = runtimeKind
        self.zone = zone
        self.handlers = handlers
        self.bindings = bindings
        self.nodes = nodes
        self.edges = edges
        self.aiFlowDocPath = aiFlowDocPath
    }
}

public struct LogicFlowGraph: Codable, Equatable {
    public var repoRoot: String
    public var elementName: String
    public var handlerId: String
    public var handlerName: String
    public var filePath: String
    public var lineStart: Int
    public var lineEnd: Int
    public var summary: String
    public var params: [LogicParamSpec]
    public var bindings: [RuntimeBinding]
    public var nodes: [LogicFlowNode]
    public var edges: [LogicFlowEdge]
    public var aiFlowDocPath: String?

    public init(
        repoRoot: String,
        elementName: String,
        handlerId: String,
        handlerName: String,
        filePath: String,
        lineStart: Int,
        lineEnd: Int,
        summary: String,
        params: [LogicParamSpec] = [],
        bindings: [RuntimeBinding] = [],
        nodes: [LogicFlowNode] = [],
        edges: [LogicFlowEdge] = [],
        aiFlowDocPath: String? = nil
    ) {
        self.repoRoot = repoRoot
        self.elementName = elementName
        self.handlerId = handlerId
        self.handlerName = handlerName
        self.filePath = filePath
        self.lineStart = lineStart
        self.lineEnd = lineEnd
        self.summary = summary
        self.params = params
        self.bindings = bindings
        self.nodes = nodes
        self.edges = edges
        self.aiFlowDocPath = aiFlowDocPath
    }
}

public struct ScreenMemoryNote: Codable, Equatable {
    public var screenKey: String
    public var title: String
    public var mode: String
    public var relPath: String
    public var sourceFiles: [String]
    public var sourceHash: String?
    public var currentHash: String?
    public var anchoredCommit: String?
    public var isStale: Bool
    public var updatedAt: String
    public var body: String

    public init(
        screenKey: String,
        title: String,
        mode: String,
        relPath: String,
        sourceFiles: [String] = [],
        sourceHash: String? = nil,
        currentHash: String? = nil,
        anchoredCommit: String? = nil,
        isStale: Bool = false,
        updatedAt: String = "",
        body: String = ""
    ) {
        self.screenKey = screenKey
        self.title = title
        self.mode = mode
        self.relPath = relPath
        self.sourceFiles = sourceFiles
        self.sourceHash = sourceHash
        self.currentHash = currentHash
        self.anchoredCommit = anchoredCommit
        self.isStale = isStale
        self.updatedAt = updatedAt
        self.body = body
    }
}

public struct SystemSearchHit: Codable, Identifiable, Equatable {
    public var id: String
    public var kind: String // service | zone | handler | binding | table | symbol | note
    public var title: String
    public var subtitle: String
    public var repoPath: String
    public var elementName: String
    public var zone: String
    public var handlerId: String?
    public var filePath: String?
    public var line: Int?
    public var score: Int

    public init(
        id: String,
        kind: String,
        title: String,
        subtitle: String,
        repoPath: String,
        elementName: String,
        zone: String,
        handlerId: String? = nil,
        filePath: String? = nil,
        line: Int? = nil,
        score: Int = 0
    ) {
        self.id = id
        self.kind = kind
        self.title = title
        self.subtitle = subtitle
        self.repoPath = repoPath
        self.elementName = elementName
        self.zone = zone
        self.handlerId = handlerId
        self.filePath = filePath
        self.line = line
        self.score = score
    }
}

public struct ProjectCommitStatus: Codable, Identifiable, Equatable {
    public var repoPath: String
    public var name: String
    public var headOid: String?
    public var anchoredCommit: String?
    public var commitsAhead: Int
    public var dirtyCount: Int
    public var dirtyFiles: [String]
    public var changedFiles: [String]
    public var committedChangedFiles: [String]
    public var topologyImpacted: Bool
    public var staleNotes: [String]
    public var impactedDocs: [String]

    public var id: String { repoPath }

    public init(
        repoPath: String,
        name: String,
        headOid: String? = nil,
        anchoredCommit: String? = nil,
        commitsAhead: Int = 0,
        dirtyCount: Int = 0,
        dirtyFiles: [String] = [],
        changedFiles: [String] = [],
        committedChangedFiles: [String] = [],
        topologyImpacted: Bool = false,
        staleNotes: [String] = [],
        impactedDocs: [String] = []
    ) {
        self.repoPath = repoPath
        self.name = name
        self.headOid = headOid
        self.anchoredCommit = anchoredCommit
        self.commitsAhead = commitsAhead
        self.dirtyCount = dirtyCount
        self.dirtyFiles = dirtyFiles
        self.changedFiles = changedFiles
        self.committedChangedFiles = committedChangedFiles
        self.topologyImpacted = topologyImpacted
        self.staleNotes = staleNotes
        self.impactedDocs = impactedDocs
    }
}

public struct ImpactedArtifactReport: Codable, Equatable {
    public var projects: [ProjectCommitStatus]
    public var totalCommitsAhead: Int
    public var totalDirtyFiles: Int
    public var totalImpactedArtifacts: Int
    public var digestPath: String?
    public var syncedFiles: [String]
    public var message: String

    public init(
        projects: [ProjectCommitStatus] = [],
        totalCommitsAhead: Int = 0,
        totalDirtyFiles: Int = 0,
        totalImpactedArtifacts: Int = 0,
        digestPath: String? = nil,
        syncedFiles: [String] = [],
        message: String = ""
    ) {
        self.projects = projects
        self.totalCommitsAhead = totalCommitsAhead
        self.totalDirtyFiles = totalDirtyFiles
        self.totalImpactedArtifacts = totalImpactedArtifacts
        self.digestPath = digestPath
        self.syncedFiles = syncedFiles
        self.message = message
    }
}

public struct WorkingTreeNodeDelta: Codable, Identifiable, Equatable {
    public var id: String
    public var kind: String
    public var label: String
    public var state: String // added | modified | removed
    public var detail: String
    public var repoPath: String
    public var elementName: String
    public var filePath: String?
    public var line: Int?
    public var handlerId: String?

    public init(
        id: String,
        kind: String,
        label: String,
        state: String,
        detail: String,
        repoPath: String,
        elementName: String,
        filePath: String? = nil,
        line: Int? = nil,
        handlerId: String? = nil
    ) {
        self.id = id
        self.kind = kind
        self.label = label
        self.state = state
        self.detail = detail
        self.repoPath = repoPath
        self.elementName = elementName
        self.filePath = filePath
        self.line = line
        self.handlerId = handlerId
    }
}

public struct DraftDocPreview: Codable, Identifiable, Equatable {
    public var repoPath: String
    public var relPath: String
    public var blockId: String
    public var changed: Bool
    public var summary: String

    public var id: String { "\(repoPath):\(relPath):\(blockId)" }

    public init(repoPath: String, relPath: String, blockId: String, changed: Bool, summary: String) {
        self.repoPath = repoPath
        self.relPath = relPath
        self.blockId = blockId
        self.changed = changed
        self.summary = summary
    }
}

public struct WorkingTreeImpactReport: Codable, Equatable {
    public var totalDirtyFiles: Int
    public var dirtyFiles: [String]
    public var nodeDeltas: [WorkingTreeNodeDelta]
    public var logicDeltas: [WorkingTreeNodeDelta]
    public var staleNotesIfCommitted: [String]
    public var draftDocPreviews: [DraftDocPreview]
    public var ruleViolationCount: Int
    public var hasUncommittedChanges: Bool
    public var message: String

    public init(
        totalDirtyFiles: Int = 0,
        dirtyFiles: [String] = [],
        nodeDeltas: [WorkingTreeNodeDelta] = [],
        logicDeltas: [WorkingTreeNodeDelta] = [],
        staleNotesIfCommitted: [String] = [],
        draftDocPreviews: [DraftDocPreview] = [],
        ruleViolationCount: Int = 0,
        hasUncommittedChanges: Bool = false,
        message: String = ""
    ) {
        self.totalDirtyFiles = totalDirtyFiles
        self.dirtyFiles = dirtyFiles
        self.nodeDeltas = nodeDeltas
        self.logicDeltas = logicDeltas
        self.staleNotesIfCommitted = staleNotesIfCommitted
        self.draftDocPreviews = draftDocPreviews
        self.ruleViolationCount = ruleViolationCount
        self.hasUncommittedChanges = hasUncommittedChanges
        self.message = message
    }
}

public struct LocalAiCli: Codable, Identifiable, Equatable {
    public var id: String
    public var label: String
    public var executable: String
    public var available: Bool

    public init(id: String, label: String, executable: String, available: Bool) {
        self.id = id
        self.label = label
        self.executable = executable
        self.available = available
    }
}

public struct DebugLogEntry: Codable, Identifiable, Equatable {
    public var id: Int
    public var timestampMs: Int64
    public var source: String
    public var level: String
    public var message: String

    public init(id: Int, timestampMs: Int64, source: String, level: String, message: String) {
        self.id = id
        self.timestampMs = timestampMs
        self.source = source
        self.level = level
        self.message = message
    }
}

public struct OpenWorkspacePayload: Equatable {
    public var repoRoot: String
    public var graph: BlueprintGraph
    public var docs: [DocTargetSummary]
    public var agents: [AgentStreamOverlay]
    public var doctor: DoctorReport
    public var mermaidPreview: String

    public init(
        repoRoot: String,
        graph: BlueprintGraph,
        docs: [DocTargetSummary],
        agents: [AgentStreamOverlay],
        doctor: DoctorReport,
        mermaidPreview: String
    ) {
        self.repoRoot = repoRoot
        self.graph = graph
        self.docs = docs
        self.agents = agents
        self.doctor = doctor
        self.mermaidPreview = mermaidPreview
    }
}

// MARK: - Request Journey Studio & Impacted Journey Models

public struct WorkspaceEndpointEntry: Codable, Identifiable, Equatable {
    public var repoPath: String
    public var repoName: String
    public var elementName: String
    public var handlerId: String
    public var handlerName: String
    public var triggerKind: String
    public var routeOrChannel: String?
    public var filePath: String
    public var lineStart: Int
    public var zone: ExecutionZone
    public var summary: String

    public var id: String { "\(repoPath)::\(elementName)::\(handlerId)" }

    public init(
        repoPath: String,
        repoName: String,
        elementName: String,
        handlerId: String,
        handlerName: String,
        triggerKind: String,
        routeOrChannel: String? = nil,
        filePath: String,
        lineStart: Int,
        zone: ExecutionZone = .local,
        summary: String = ""
    ) {
        self.repoPath = repoPath
        self.repoName = repoName
        self.elementName = elementName
        self.handlerId = handlerId
        self.handlerName = handlerName
        self.triggerKind = triggerKind
        self.routeOrChannel = routeOrChannel
        self.filePath = filePath
        self.lineStart = lineStart
        self.zone = zone
        self.summary = summary
    }
}

public struct ModifiedLineHunk: Codable, Equatable {
    public var oldStart: Int
    public var oldLines: Int
    public var newStart: Int
    public var newLines: Int
    public var added: Int
    public var removed: Int
    public var previewPatch: String

    public init(oldStart: Int, oldLines: Int, newStart: Int, newLines: Int, added: Int, removed: Int, previewPatch: String) {
        self.oldStart = oldStart
        self.oldLines = oldLines
        self.newStart = newStart
        self.newLines = newLines
        self.added = added
        self.removed = removed
        self.previewPatch = previewPatch
    }
}

public struct ModifiedLogicNodeHit: Codable, Identifiable, Equatable {
    public var nodeId: String
    public var nodeLabel: String
    public var role: String
    public var state: String // added | modified
    public var addedLines: Int
    public var removedLines: Int
    public var patchSnippet: String
    public var attribution: String // direct | imported-helper

    public var id: String { nodeId }

    public init(
        nodeId: String,
        nodeLabel: String,
        role: String,
        state: String,
        addedLines: Int,
        removedLines: Int,
        patchSnippet: String = "",
        attribution: String = "direct"
    ) {
        self.nodeId = nodeId
        self.nodeLabel = nodeLabel
        self.role = role
        self.state = state
        self.addedLines = addedLines
        self.removedLines = removedLines
        self.patchSnippet = patchSnippet
        self.attribution = attribution
    }
}

public struct ImpactedJourneySummary: Codable, Identifiable, Equatable {
    public var id: String
    public var title: String
    public var diffScope: String // wip | head | branch
    public var repoPath: String
    public var elementName: String
    public var handlerId: String
    public var triggerKind: String
    public var zone: ExecutionZone
    public var changedFiles: [String]
    public var totalAdded: Int
    public var totalRemoved: Int
    public var modifiedNodes: [ModifiedLogicNodeHit]
    public var precomputedBranchChoices: [String: String]
    public var downstreamBindingsAfterEdit: [String]
    public var scenarioVariant: String?

    public init(
        id: String,
        title: String,
        diffScope: String,
        repoPath: String,
        elementName: String,
        handlerId: String,
        triggerKind: String,
        zone: ExecutionZone = .local,
        changedFiles: [String] = [],
        totalAdded: Int = 0,
        totalRemoved: Int = 0,
        modifiedNodes: [ModifiedLogicNodeHit] = [],
        precomputedBranchChoices: [String: String] = [:],
        downstreamBindingsAfterEdit: [String] = [],
        scenarioVariant: String? = nil
    ) {
        self.id = id
        self.title = title
        self.diffScope = diffScope
        self.repoPath = repoPath
        self.elementName = elementName
        self.handlerId = handlerId
        self.triggerKind = triggerKind
        self.zone = zone
        self.changedFiles = changedFiles
        self.totalAdded = totalAdded
        self.totalRemoved = totalRemoved
        self.modifiedNodes = modifiedNodes
        self.precomputedBranchChoices = precomputedBranchChoices
        self.downstreamBindingsAfterEdit = downstreamBindingsAfterEdit
        self.scenarioVariant = scenarioVariant
    }
}

public struct SavedJourneySummary: Codable, Identifiable, Equatable {
    public var id: String
    public var slug: String
    public var relPath: String
    public var title: String
    public var entryNodeId: String?
    public var entryHandlerId: String?
    public var repoPath: String?
    public var updatedAt: String
    public var bodyMarkdown: String

    public init(
        id: String,
        slug: String,
        relPath: String,
        title: String,
        entryNodeId: String? = nil,
        entryHandlerId: String? = nil,
        repoPath: String? = nil,
        updatedAt: String = "",
        bodyMarkdown: String = ""
    ) {
        self.id = id
        self.slug = slug
        self.relPath = relPath
        self.title = title
        self.entryNodeId = entryNodeId
        self.entryHandlerId = entryHandlerId
        self.repoPath = repoPath
        self.updatedAt = updatedAt
        self.bodyMarkdown = bodyMarkdown
    }
}

public struct DetachedJourneyPayload: Codable, Hashable {
    public let repoPath: String?
    public let entryNodeId: String?
    public let entryHandlerId: String?
    public let initialTab: String?
    public let diffScope: String?

    public init(
        repoPath: String? = nil,
        entryNodeId: String? = nil,
        entryHandlerId: String? = nil,
        initialTab: String? = nil,
        diffScope: String? = nil
    ) {
        self.repoPath = repoPath
        self.entryNodeId = entryNodeId
        self.entryHandlerId = entryHandlerId
        self.initialTab = initialTab
        self.diffScope = diffScope
    }
}

// MARK: - Helpers

public func slugIdentifier(_ raw: String) -> String {
    var out = ""
    var prevUnderscore = false
    for scalar in raw.lowercased().unicodeScalars {
        if CharacterSet.alphanumerics.contains(scalar) && scalar.isASCII {
            out.append(Character(scalar))
            prevUnderscore = false
        } else if !prevUnderscore && !out.isEmpty {
            out.append("_")
            prevUnderscore = true
        }
    }
    let trimmed = out.trimmingCharacters(in: CharacterSet(charactersIn: "_"))
    return trimmed.isEmpty ? "node" : trimmed
}

public func normalizeRelPath(_ raw: String) -> String {
    var p = raw.replacingOccurrences(of: "\\", with: "/")
    while p.hasPrefix("./") {
        p.removeFirst(2)
    }
    return p
}
