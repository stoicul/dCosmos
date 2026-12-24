import Foundation

public enum DiagramLens: String, Codable, CaseIterable, Identifiable {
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

public enum NodeKind: String, Codable {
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
}

public enum DiffState: String, Codable {
    case unchanged
    case added
    case modified
    case removed
}

public enum EdgeKind: String, Codable {
    case imports
    case calls
    case ipc
    case http
    case readsWrites
    case foreignKey
    case transitionsTo
    case publishes
}

public struct BlueprintNode: Codable, Identifiable, Equatable {
    public var id: String
    public var parentId: String?
    public var kind: NodeKind
    public var label: String
    public var subtitle: String?
    public var boundPaths: [String]
    public var symbolName: String?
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
        x: Double = 0,
        y: Double = 0,
        width: Double = 180,
        height: Double = 64,
        pinned: Bool = false
    ) {
        self.id = id
        self.parentId = nil
        self.kind = kind
        self.label = label
        self.subtitle = subtitle
        self.boundPaths = boundPaths
        self.symbolName = nil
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

public struct BlueprintGraph: Codable {
    public var repoRoot: String
    public var lens: DiagramLens
    public var scope: String?
    public var baseRef: String
    public var nodes: [BlueprintNode]
    public var edges: [BlueprintEdge]

    public init(repoRoot: String, lens: DiagramLens, nodes: [BlueprintNode] = [], edges: [BlueprintEdge] = []) {
        self.repoRoot = repoRoot
        self.lens = lens
        self.scope = nil
        self.baseRef = "HEAD"
        self.nodes = nodes
        self.edges = edges
    }
}

public struct AgentStreamOverlay: Codable, Identifiable {
    public var agentId: String
    public var label: String
    public var source: String
    public var worktreePath: String
    public var branchName: String?
    public var declaredIntent: String?
    public var touchedNodeIds: [String]
    public var dirtyFileCount: Int

    public var id: String { agentId }
}

public struct DocTargetSummary: Codable, Identifiable {
    public var relPath: String
    public var framework: String
    public var title: String
    public var managedBlockCount: Int
    public var driftedBlockCount: Int
    public var brokenRefCount: Int

    public var id: String { relPath }
}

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
