import Foundation

// MARK: - Core Journey Types

public enum JourneyDepth: String, Codable, CaseIterable, Hashable {
    case l0 = "L0"
    case l1 = "L1"
    case l2 = "L2"

    public var displayName: String {
        switch self {
        case .l0: return "L0 · System"
        case .l1: return "L1 · Internals"
        case .l2: return "L2 · Logic"
        }
    }
}

public enum JourneyStatus: String, Codable, Hashable {
    case playing
    case paused
    case atFork = "at_fork"
    case completed
}

public enum JourneyAutoResolveMode: String, Codable, CaseIterable, Identifiable, Hashable {
    case targetModified = "target-modified"
    case inputsHappy = "inputs-happy"
    case errorPaths = "error-paths"
    case manualForks = "manual-forks"

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .targetModified: return "Modified Path"
        case .inputsHappy: return "Inputs / Happy"
        case .errorPaths: return "Error Paths"
        case .manualForks: return "Manual Forks"
        }
    }

    public var shortLabel: String {
        switch self {
        case .targetModified: return "Modified"
        case .inputsHappy: return "Happy"
        case .errorPaths: return "Errors"
        case .manualForks: return "Manual"
        }
    }

    public var hint: String {
        switch self {
        case .targetModified: return "Routes directly through modified code without stopping at unrelated forks."
        case .inputsHappy: return "Evaluates sample inputs when confident; otherwise follows the primary happy path."
        case .errorPaths: return "Prioritizes error and rejection branches at decision diamonds."
        case .manualForks: return "Pauses at unconfident decision forks for interactive [1]-[9] branch choice."
        }
    }
}

public enum JourneyValue: Codable, Equatable, Hashable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case null

    public var displayString: String {
        switch self {
        case .string(let s): return s.isEmpty ? "\"\"" : s
        case .number(let n):
            if n.rounded() == n && abs(n) < 1e12 {
                return String(Int64(n))
            }
            return String(n)
        case .bool(let b): return b ? "true" : "false"
        case .null: return "null"
        }
    }

    public var isTruthy: Bool {
        switch self {
        case .string(let s): return !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && s.lowercased() != "false" && s != "0"
        case .number(let n): return n != 0 && !n.isNaN
        case .bool(let b): return b
        case .null: return false
        }
    }

    public var length: Int {
        switch self {
        case .string(let s): return s.count
        case .number(let n): return String(n).count
        case .bool: return 1
        case .null: return 0
        }
    }

    public var asNumber: Double? {
        switch self {
        case .number(let n): return n
        case .string(let s): return Double(s.trimmingCharacters(in: .whitespaces))
        case .bool(let b): return b ? 1 : 0
        case .null: return nil
        }
    }
}

public struct JourneyNode: Identifiable, Codable, Equatable, Hashable {
    public var id: String
    public var label: String
    public var subtitle: String
    public var role: String
    public var zone: String?
    public var zoneLabel: String?
    public var repoPath: String?
    public var scopePath: String?
    public var drillTarget: String?
    public var conditionExpr: String?
    public var transformHint: String?
    public var bindings: [String]
    public var filePath: String?
    public var lineStart: Int?
    public var diffState: String? // "added" | "modified" | "removed"
    public var diffAdded: Int?
    public var diffRemoved: Int?
    public var diffPatch: String?
    public var diffAttribution: String?

    public init(
        id: String,
        label: String,
        subtitle: String = "",
        role: String = "step",
        zone: String? = nil,
        zoneLabel: String? = nil,
        repoPath: String? = nil,
        scopePath: String? = nil,
        drillTarget: String? = nil,
        conditionExpr: String? = nil,
        transformHint: String? = nil,
        bindings: [String] = [],
        filePath: String? = nil,
        lineStart: Int? = nil,
        diffState: String? = nil,
        diffAdded: Int? = nil,
        diffRemoved: Int? = nil,
        diffPatch: String? = nil,
        diffAttribution: String? = nil
    ) {
        self.id = id
        self.label = label
        self.subtitle = subtitle
        self.role = role
        self.zone = zone
        self.zoneLabel = zoneLabel
        self.repoPath = repoPath
        self.scopePath = scopePath
        self.drillTarget = drillTarget
        self.conditionExpr = conditionExpr
        self.transformHint = transformHint
        self.bindings = bindings
        self.filePath = filePath
        self.lineStart = lineStart
        self.diffState = diffState
        self.diffAdded = diffAdded
        self.diffRemoved = diffRemoved
        self.diffPatch = diffPatch
        self.diffAttribution = diffAttribution
    }
}

public struct JourneyEdge: Identifiable, Codable, Equatable, Hashable {
    public var id: String
    public var from: String
    public var to: String
    public var label: String?
    public var kind: String?

    public init(id: String, from: String, to: String, label: String? = nil, kind: String? = nil) {
        self.id = id
        self.from = from
        self.to = to
        self.label = label
        self.kind = kind
    }
}

public struct JourneyBranchOption: Identifiable, Codable, Equatable, Hashable {
    public var id: String { edgeId }
    public var edgeId: String
    public var targetId: String
    public var targetLabel: String
    public var edgeLabel: String?
    public var edgeKind: String?
    public var targetRole: String?

    public init(
        edgeId: String,
        targetId: String,
        targetLabel: String,
        edgeLabel: String? = nil,
        edgeKind: String? = nil,
        targetRole: String? = nil
    ) {
        self.edgeId = edgeId
        self.targetId = targetId
        self.targetLabel = targetLabel
        self.edgeLabel = edgeLabel
        self.edgeKind = edgeKind
        self.targetRole = targetRole
    }
}

public struct JourneyStep: Identifiable, Codable, Equatable, Hashable {
    public var id: String { "\(index):\(nodeId)" }
    public var index: Int
    public var nodeId: String
    public var label: String
    public var subtitle: String
    public var role: String
    public var zone: String?
    public var zoneLabel: String?
    public var viaEdgeId: String?
    public var viaEdgeLabel: String?
    public var caption: String
    public var branchOptions: [JourneyBranchOption]
    public var repoPath: String?
    public var scopePath: String?
    public var drillTarget: String?

    public init(
        index: Int,
        nodeId: String,
        label: String,
        subtitle: String,
        role: String,
        zone: String? = nil,
        zoneLabel: String? = nil,
        viaEdgeId: String? = nil,
        viaEdgeLabel: String? = nil,
        caption: String,
        branchOptions: [JourneyBranchOption] = [],
        repoPath: String? = nil,
        scopePath: String? = nil,
        drillTarget: String? = nil
    ) {
        self.index = index
        self.nodeId = nodeId
        self.label = label
        self.subtitle = subtitle
        self.role = role
        self.zone = zone
        self.zoneLabel = zoneLabel
        self.viaEdgeId = viaEdgeId
        self.viaEdgeLabel = viaEdgeLabel
        self.caption = caption
        self.branchOptions = branchOptions
        self.repoPath = repoPath
        self.scopePath = scopePath
        self.drillTarget = drillTarget
    }
}

public struct RequestJourney: Equatable {
    public var startNodeId: String
    public var startLabel: String
    public var steps: [JourneyStep]
    public var edgeIds: Set<String>
    public var nodeIds: Set<String>

    public init(startNodeId: String, startLabel: String, steps: [JourneyStep], edgeIds: Set<String>, nodeIds: Set<String>) {
        self.startNodeId = startNodeId
        self.startLabel = startLabel
        self.steps = steps
        self.edgeIds = edgeIds
        self.nodeIds = nodeIds
    }
}

public struct JourneyFrame: Identifiable, Equatable {
    public var id: String { frameId }
    public var frameId: String
    public var depth: JourneyDepth
    public var scopeLabel: String
    public var repoPath: String?
    public var elementName: String?
    public var scopePath: String?
    public var handlerId: String?
    public var nodes: [JourneyNode]
    public var edges: [JourneyEdge]
    public var startNodeId: String
    public var steps: [JourneyStep]
    public var edgeIds: Set<String>
    public var nodeIds: Set<String>
    public var stepIndex: Int
    public var callerNodeId: String?

    public init(
        frameId: String,
        depth: JourneyDepth,
        scopeLabel: String,
        repoPath: String? = nil,
        elementName: String? = nil,
        scopePath: String? = nil,
        handlerId: String? = nil,
        nodes: [JourneyNode],
        edges: [JourneyEdge],
        startNodeId: String,
        steps: [JourneyStep],
        edgeIds: Set<String>,
        nodeIds: Set<String>,
        stepIndex: Int = 0,
        callerNodeId: String? = nil
    ) {
        self.frameId = frameId
        self.depth = depth
        self.scopeLabel = scopeLabel
        self.repoPath = repoPath
        self.elementName = elementName
        self.scopePath = scopePath
        self.handlerId = handlerId
        self.nodes = nodes
        self.edges = edges
        self.startNodeId = startNodeId
        self.steps = steps
        self.edgeIds = edgeIds
        self.nodeIds = nodeIds
        self.stepIndex = stepIndex
        self.callerNodeId = callerNodeId
    }
}

public struct JourneyTimelineItem: Identifiable, Equatable {
    public var id: Int { timelineIndex }
    public var timelineIndex: Int
    public var frameIndex: Int
    public var depth: JourneyDepth
    public var scopeLabel: String
    public var nodeId: String
    public var label: String
    public var zoneLabel: String?
    public var viaEdgeLabel: String?
    public var caption: String
    public var hasFork: Bool
    public var repoPath: String?
    public var handlerId: String?
    public var isCurrent: Bool
    public var isVisited: Bool
    public var isModified: Bool
    public var diffAdded: Int
    public var diffRemoved: Int
}

public struct JourneyStepFinding: Equatable {
    public var nodeId: String
    public var label: String
    public var deltaSummary: String
    public var stateSnapshot: [String: JourneyValue]
    public var isModified: Bool
    public var confidence: String? // "inputs" | "default-happy" | "error-audit" | "target-modified" | "manual"
}

public struct JourneyFindings: Equatable {
    public var zonesCrossed: [String]
    public var bindingsTouched: [String]
    public var downstreamBindingsAfterEdit: [String]
    public var guardsEvaluated: Int
    public var untestedBranchCount: Int
    public var modifiedStepCount: Int
    public var totalAddedLines: Int
    public var totalRemovedLines: Int
    public var firstModifiedTimelineIndex: Int?
    public var terminalOutcome: String // "completed" | "error" | "in-progress"
    public var terminalLabel: String
    public var stepFindings: [String: JourneyStepFinding]
}

public struct BranchPreviewHighlight: Equatable {
    public var edgeId: String
    public var sourceId: String
    public var targetId: String
    public var targetLabel: String
}

public struct JourneySession: Identifiable, Equatable {
    public var id: String
    public var title: String
    public var frames: [JourneyFrame]
    public var activeFrameIndex: Int
    public var branchChoices: [String: String]
    public var sampleInputs: [String: JourneyValue]?
    public var autoResolveMode: JourneyAutoResolveMode
    public var previewBranchEdgeId: String?
    public var status: JourneyStatus
    public var savedNotesByNode: [String: String]

    public init(
        id: String,
        title: String,
        frames: [JourneyFrame],
        activeFrameIndex: Int = 0,
        branchChoices: [String: String] = [:],
        sampleInputs: [String: JourneyValue]? = nil,
        autoResolveMode: JourneyAutoResolveMode = .inputsHappy,
        previewBranchEdgeId: String? = nil,
        status: JourneyStatus = .paused,
        savedNotesByNode: [String: String] = [:]
    ) {
        self.id = id
        self.title = title
        self.frames = frames
        self.activeFrameIndex = activeFrameIndex
        self.branchChoices = branchChoices
        self.sampleInputs = sampleInputs
        self.autoResolveMode = autoResolveMode
        self.previewBranchEdgeId = previewBranchEdgeId
        self.status = status
        self.savedNotesByNode = savedNotesByNode
    }
}

public struct JourneyConditionEvaluation: Equatable {
    public var matched: Bool
    public var confident: Bool
    public var matchedKeys: [String]
}

// MARK: - Journey Engine

public enum JourneyEngine {
    // MARK: Zone labels

    public static func zoneLabel(for zone: ExecutionZone) -> String {
        switch zone {
        case .edge: return "Edge"
        case .cloud: return "Cloud"
        case .local: return "Local"
        case .ci: return "CI / Build"
        case .external: return "External"
        }
    }

    // MARK: Graph Converters

    public static func internalsToGraph(_ internals: ElementInternals) -> (nodes: [JourneyNode], edges: [JourneyEdge]) {
        let z = internals.zone ?? .local
        let zLabel = zoneLabel(for: z)
        let nodes = internals.nodes.map { n in
            JourneyNode(
                id: n.id,
                label: n.label,
                subtitle: n.detail,
                role: n.role.rawValue,
                zone: z.rawValue,
                zoneLabel: zLabel,
                repoPath: internals.repoRoot,
                drillTarget: n.drillTarget,
                conditionExpr: n.conditionExpr,
                transformHint: n.transformHint,
                bindings: n.bindings,
                filePath: n.filePath,
                lineStart: n.lineStart
            )
        }
        let edges = internals.edges.map { e in
            JourneyEdge(id: e.id, from: e.from, to: e.to, label: e.label, kind: e.kind)
        }
        return (nodes, edges)
    }

    public static func logicToGraph(
        _ logic: LogicFlowGraph,
        modifiedHits: [ModifiedLogicNodeHit] = []
    ) -> (nodes: [JourneyNode], edges: [JourneyEdge]) {
        let hitMap = Dictionary(modifiedHits.map { ($0.nodeId, $0) }, uniquingKeysWith: { first, _ in first })
        let nodes = logic.nodes.map { n -> JourneyNode in
            let hit = hitMap[n.id]
            return JourneyNode(
                id: n.id,
                label: n.label,
                subtitle: n.detail,
                role: n.role.rawValue,
                repoPath: logic.repoRoot,
                drillTarget: n.drillTarget,
                conditionExpr: n.conditionExpr,
                transformHint: n.transformHint,
                bindings: n.bindings,
                filePath: n.filePath,
                lineStart: n.lineStart,
                diffState: hit.map { $0.state == "added" ? "added" : "modified" },
                diffAdded: hit?.addedLines,
                diffRemoved: hit?.removedLines,
                diffPatch: hit?.patchSnippet,
                diffAttribution: hit?.attribution
            )
        }
        let edges = logic.edges.map { e in
            JourneyEdge(id: e.id, from: e.from, to: e.to, label: e.label, kind: e.kind)
        }
        return (nodes, edges)
    }

    public static func buildSampleInputs(params: [LogicParamSpec], variant: String) -> [String: JourneyValue] {
        var out: [String: JourneyValue] = [:]
        for p in params {
            if variant == "valid" {
                out[p.name] = parseInputValue(p.defaultSample)
            } else {
                let t = (p.typeHint ?? "").lowercased()
                if t.contains("bool") {
                    out[p.name] = .bool(false)
                } else if t.contains("num") || t.contains("int") || t.contains("f32") || t.contains("f64") || t.contains("double") {
                    out[p.name] = .number(0)
                } else {
                    out[p.name] = .string("")
                }
            }
        }
        return out
    }

    public static func parseInputValue(_ raw: String) -> JourneyValue {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty || t.lowercased() == "null" || t.lowercased() == "nil" {
            return .null
        }
        if t.lowercased() == "true" { return .bool(true) }
        if t.lowercased() == "false" { return .bool(false) }
        if let num = Double(t), !num.isNaN { return .number(num) }
        if (t.hasPrefix("\"") && t.hasSuffix("\"")) || (t.hasPrefix("'") && t.hasSuffix("'")) {
            let inner = String(t.dropFirst().dropLast())
            return .string(inner)
        }
        return .string(t)
    }

    // MARK: Self-Contained Condition Evaluator

    /// Evaluates a guard expression against `inputs` with confidence tracking.
    /// Supports `!`, `&&`, `||`, `.length`, comparisons (`==`, `===`, `!=`, `!==`, `>=`, `<=`, `>`, `<`),
    /// and fuzzy suffix matching (e.g. `{ email: "" }` matches `!dto.email`).
    public static func evaluateJourneyCondition(
        expr: String,
        inputs: [String: JourneyValue]
    ) -> JourneyConditionEvaluation {
        let trimmed = expr.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !inputs.isEmpty else {
            return JourneyConditionEvaluation(matched: false, confident: false, matchedKeys: [])
        }

        // Split top-level OR (`||`)
        let orParts = trimmed.components(separatedBy: "||").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        if orParts.count > 1 {
            var anyMatched = false
            var anyConfident = false
            var keys: [String] = []
            for part in orParts {
                let res = evaluateJourneyCondition(expr: part, inputs: inputs)
                if res.confident {
                    anyConfident = true
                    keys.append(contentsOf: res.matchedKeys.filter { !keys.contains($0) })
                    if res.matched { anyMatched = true }
                }
            }
            return JourneyConditionEvaluation(matched: anyMatched, confident: anyConfident, matchedKeys: keys)
        }

        // Split top-level AND (`&&`)
        let andParts = trimmed.components(separatedBy: "&&").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        if andParts.count > 1 {
            var allMatched = true
            var anyConfident = false
            var keys: [String] = []
            for part in andParts {
                let res = evaluateJourneyCondition(expr: part, inputs: inputs)
                if res.confident {
                    anyConfident = true
                    keys.append(contentsOf: res.matchedKeys.filter { !keys.contains($0) })
                    if !res.matched { allMatched = false }
                } else {
                    allMatched = false
                }
            }
            return JourneyConditionEvaluation(matched: anyConfident && allMatched, confident: anyConfident, matchedKeys: keys)
        }

        var clause = trimmed
        while clause.hasPrefix("(") && clause.hasSuffix(")") && clause.count > 2 {
            clause = String(clause.dropFirst().dropLast()).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if clause.lowercased().hasPrefix("if ") {
            clause = String(clause.dropFirst(3)).trimmingCharacters(in: .whitespacesAndNewlines)
        }

        // Binary comparisons
        let ops = ["===", "!==", "==", "!=", ">=", "<=", ">", "<"]
        for op in ops {
            if let range = clause.range(of: op) {
                let lhs = String(clause[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
                let rhs = String(clause[range.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
                guard let (lVal, lKey) = resolveOperand(lhs, inputs: inputs) else {
                    return JourneyConditionEvaluation(matched: false, confident: false, matchedKeys: [])
                }
                let rVal = resolveOperand(rhs, inputs: inputs)?.value ?? parseInputValue(rhs)
                let matched = compareValues(lVal, op: op, rVal)
                return JourneyConditionEvaluation(matched: matched, confident: true, matchedKeys: [lKey])
            }
        }

        // Negation (`!foo`, `!dto.email`)
        var negated = false
        while clause.hasPrefix("!") {
            negated.toggle()
            clause = String(clause.dropFirst()).trimmingCharacters(in: .whitespacesAndNewlines)
        }

        if let (val, key) = resolveOperand(clause, inputs: inputs) {
            let result = negated ? !val.isTruthy : val.isTruthy
            return JourneyConditionEvaluation(matched: result, confident: true, matchedKeys: [key])
        }

        return JourneyConditionEvaluation(matched: false, confident: false, matchedKeys: [])
    }

    private static func resolveOperand(_ raw: String, inputs: [String: JourneyValue]) -> (value: JourneyValue, key: String)? {
        var token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if token.hasSuffix(".isEmpty") {
            let base = String(token.dropLast(".isEmpty".count))
            if let resolved = resolveOperand(base, inputs: inputs) {
                return (.bool(resolved.value.length == 0), resolved.key)
            }
            return nil
        }
        var wantsLength = false
        if token.hasSuffix(".length") || token.hasSuffix(".count") {
            wantsLength = true
            token = token.hasSuffix(".length") ? String(token.dropLast(7)) : String(token.dropLast(6))
        }

        // Exact key match
        if let val = inputs[token] {
            return (wantsLength ? .number(Double(val.length)) : val, token)
        }

        // Case-insensitive match
        let lower = token.lowercased()
        if let pair = inputs.first(where: { $0.key.lowercased() == lower }) {
            return (wantsLength ? .number(Double(pair.value.length)) : pair.value, pair.key)
        }

        // Dotted suffix match (e.g. `dto.email` -> `email`, `req.body.token` -> `token`)
        if let suffix = token.split(separator: ".").last.map(String.init) {
            let suffixLower = suffix.lowercased()
            if let pair = inputs.first(where: { $0.key.lowercased() == suffixLower }) {
                return (wantsLength ? .number(Double(pair.value.length)) : pair.value, pair.key)
            }
        }

        return nil
    }

    private static func compareValues(_ lhs: JourneyValue, op: String, _ rhs: JourneyValue) -> Bool {
        switch op {
        case "==", "===":
            if lhs == rhs { return true }
            if let ln = lhs.asNumber, let rn = rhs.asNumber { return ln == rn }
            return lhs.displayString.lowercased() == rhs.displayString.lowercased()
        case "!=", "!==":
            return !compareValues(lhs, op: "==", rhs)
        case ">":
            if let ln = lhs.asNumber, let rn = rhs.asNumber { return ln > rn }
            return lhs.displayString > rhs.displayString
        case "<":
            if let ln = lhs.asNumber, let rn = rhs.asNumber { return ln < rn }
            return lhs.displayString < rhs.displayString
        case ">=":
            if let ln = lhs.asNumber, let rn = rhs.asNumber { return ln >= rn }
            return lhs.displayString >= rhs.displayString
        case "<=":
            if let ln = lhs.asNumber, let rn = rhs.asNumber { return ln <= rn }
            return lhs.displayString <= rhs.displayString
        default:
            return false
        }
    }

    // MARK: Journey Builder

    public static func inferJourneyEntryNodes(nodes: [JourneyNode], edges: [JourneyEdge]) -> [JourneyNode] {
        var outCount: [String: Int] = [:]
        var inCount: [String: Int] = [:]
        for e in edges {
            outCount[e.from, default: 0] += 1
            inCount[e.to, default: 0] += 1
        }
        func score(_ n: JourneyNode) -> Int {
            let out = outCount[n.id, default: 0]
            let inc = inCount[n.id, default: 0]
            if out == 0 { return -1 }
            var s = out
            if n.role == "client" || n.role == "trigger" { s += 100 }
            if inc == 0 { s += 50 }
            if n.role == "service" || n.role == "cli" { s += 10 }
            return s
        }
        return nodes
            .filter { outCount[$0.id, default: 0] > 0 }
            .sorted {
                let s0 = score($0)
                let s1 = score($1)
                if s0 != s1 { return s0 > s1 }
                return $0.label.localizedCaseInsensitiveCompare($1.label) == .orderedAscending
            }
    }

    private static func describeHop(_ node: JourneyNode, viaEdgeLabel: String?, isStart: Bool) -> String {
        let whereText = node.zoneLabel.map { " (\($0))" } ?? ""
        if isStart {
            let sub = node.subtitle.isEmpty ? "" : " — \(node.subtitle)"
            return "Starts at \(node.label)\(whereText)\(sub)."
        }
        let verb: String
        switch node.role {
        case "database", "io": verb = "Reads/writes data at"
        case "queue": verb = "Enqueues/delivers via"
        case "docs": verb = "Updates/reads"
        case "cli": verb = "Invokes tool"
        case "error": verb = "Fails with"
        default: verb = "Flows into"
        }
        let via = viaEdgeLabel.map { " via \"\($0)\"" } ?? ""
        return "\(verb) \(node.label)\(whereText)\(via)."
    }

    private static func edgePriority(
        edge: JourneyEdge,
        target: JourneyNode?,
        outDegree: [String: Int]
    ) -> Int {
        var score = 0
        let lbl = (edge.label ?? "").lowercased()
        let tLbl = (target?.label ?? "").lowercased()
        if edge.kind == "error" || target?.role == "error" { score -= 60 }
        if edge.kind == "branch_true" || edge.kind == "http" || edge.kind == "ipc" { score += 20 }
        if lbl.range(of: #"\b(?:http|https|rest|api|fetch|get|post|put|patch|delete|request|grpc|graphql|ipc|rpc)\b"#, options: .regularExpression) != nil {
            score += 24
        }
        // Early-return guard: prevent dead-end early returns from hijacking the default happy path.
        if let t = target, t.role == "output", outDegree[t.id, default: 0] == 0, lbl == "yes" {
            score -= 35
        }
        if let t = target, outDegree[t.id, default: 0] > 0 { score += 8 }
        if let eLbl = edge.label, !eLbl.isEmpty { score += 5 }
        if target?.repoPath != nil { score += 18 }
        if target?.role == "service" || target?.role == "cli" { score += 10 }
        if tLbl.range(of: #"\b(?:backend|api|server|gateway|worker|service)\b"#, options: .regularExpression) != nil {
            score += 12
        }
        if target?.role == "database" || target?.role == "io" { score += 8 }
        if target?.role == "queue" { score += 6 }
        if target?.role == "docs" { score -= 12 }
        return score
    }

    /// Computes fork choices (`forkNodeId -> edgeId`) along a cycle-safe path maximizing coverage of `targetNodeIds`.
    public static func solveBranchesToTargets(
        nodes: [JourneyNode],
        edges: [JourneyEdge],
        startNodeId: String,
        targetNodeIds: [String]
    ) -> [String: String] {
        var choices: [String: String] = [:]
        guard !targetNodeIds.isEmpty else { return choices }
        let targets = Set(targetNodeIds)
        let validNodes = Set(nodes.map(\.id))
        var outMap: [String: [JourneyEdge]] = [:]
        for e in edges where validNodes.contains(e.from) && validNodes.contains(e.to) {
            outMap[e.from, default: []].append(e)
        }

        var bestScore = 0
        var bestPath: [(from: String, edgeId: String)] = []
        var budget = 800

        func dfs(
            cur: String,
            visited: inout Set<String>,
            path: inout [(from: String, edgeId: String)],
            score: Int
        ) {
            guard budget > 0 else { return }
            budget -= 1
            let nextScore = score + (targets.contains(cur) ? 1 : 0)
            if nextScore > bestScore || (nextScore == bestScore && nextScore > 0 && path.count < bestPath.count) {
                bestScore = nextScore
                bestPath = path
            }
            for e in outMap[cur] ?? [] where !visited.contains(e.to) {
                visited.insert(e.to)
                path.append((cur, e.id))
                dfs(cur: e.to, visited: &visited, path: &path, score: nextScore)
                path.removeLast()
                visited.remove(e.to)
            }
        }

        var visited: Set<String> = [startNodeId]
        var path: [(from: String, edgeId: String)] = []
        dfs(cur: startNodeId, visited: &visited, path: &path, score: 0)
        for step in bestPath {
            if (outMap[step.from]?.count ?? 0) > 1 {
                choices[step.from] = step.edgeId
            }
        }
        return choices
    }

    /// Builds an ordered, cycle-safe downstream Request Journey from `startNodeId`.
    public static func buildRequestJourney(
        nodes: [JourneyNode],
        edges: [JourneyEdge],
        startNodeId: String,
        maxSteps: Int = 16,
        branchChoices: [String: String] = [:]
    ) -> RequestJourney? {
        let nodeMap = Dictionary(nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        guard let startNode = nodeMap[startNodeId] else { return nil }

        var outDegree: [String: Int] = [:]
        for e in edges {
            outDegree[e.from, default: 0] += 1
        }

        var steps: [JourneyStep] = []
        var edgeIds = Set<String>()
        var nodeIds = Set<String>()
        var visited = Set<String>()

        var cur: JourneyNode? = startNode
        var incomingEdge: JourneyEdge?

        while let current = cur, !visited.contains(current.id), steps.count < maxSteps {
            visited.insert(current.id)
            nodeIds.insert(current.id)
            if let inc = incomingEdge {
                edgeIds.insert(inc.id)
            }

            let outgoing = edges
                .filter { $0.from == current.id && !visited.contains($0.to) && nodeMap[$0.to] != nil }
                .sorted {
                    edgePriority(edge: $0, target: nodeMap[$0.to], outDegree: outDegree) >
                        edgePriority(edge: $1, target: nodeMap[$1.to], outDegree: outDegree)
                }

            let branchOptions = outgoing.map { e in
                JourneyBranchOption(
                    edgeId: e.id,
                    targetId: e.to,
                    targetLabel: nodeMap[e.to]?.label ?? e.to,
                    edgeLabel: e.label,
                    edgeKind: e.kind,
                    targetRole: nodeMap[e.to]?.role
                )
            }

            steps.append(JourneyStep(
                index: steps.count,
                nodeId: current.id,
                label: current.label,
                subtitle: current.subtitle,
                role: current.role,
                zone: current.zone,
                zoneLabel: current.zoneLabel,
                viaEdgeId: incomingEdge?.id,
                viaEdgeLabel: incomingEdge?.label,
                caption: describeHop(current, viaEdgeLabel: incomingEdge?.label, isStart: steps.isEmpty),
                branchOptions: branchOptions,
                repoPath: current.repoPath,
                scopePath: current.scopePath,
                drillTarget: current.drillTarget
            ))

            guard let firstOut = outgoing.first else { break }
            let preferredId = branchChoices[current.id]
            let chosen = outgoing.first(where: { $0.id == preferredId }) ?? firstOut
            incomingEdge = chosen
            cur = nodeMap[chosen.to]
        }

        return RequestJourney(
            startNodeId: startNodeId,
            startLabel: startNode.label,
            steps: steps,
            edgeIds: edgeIds,
            nodeIds: nodeIds
        )
    }

    // MARK: Frame Factory & Session Launchers

    private static func makeFrame(
        depth: JourneyDepth,
        scopeLabel: String,
        nodes: [JourneyNode],
        edges: [JourneyEdge],
        startNodeId: String,
        branchChoices: [String: String],
        repoPath: String? = nil,
        elementName: String? = nil,
        scopePath: String? = nil,
        handlerId: String? = nil,
        callerNodeId: String? = nil
    ) -> JourneyFrame? {
        guard let built = buildRequestJourney(
            nodes: nodes,
            edges: edges,
            startNodeId: startNodeId,
            maxSteps: 16,
            branchChoices: branchChoices
        ) else {
            return nil
        }
        let frameId = "\(depth.rawValue):\(repoPath ?? ""):\(handlerId ?? startNodeId)"
        return JourneyFrame(
            frameId: frameId,
            depth: depth,
            scopeLabel: scopeLabel,
            repoPath: repoPath,
            elementName: elementName,
            scopePath: scopePath,
            handlerId: handlerId,
            nodes: nodes,
            edges: edges,
            startNodeId: startNodeId,
            steps: built.steps,
            edgeIds: built.edgeIds,
            nodeIds: built.nodeIds,
            stepIndex: 0,
            callerNodeId: callerNodeId
        )
    }

    public static func createSession(
        nodes: [JourneyNode],
        edges: [JourneyEdge],
        startNodeId: String,
        id: String? = nil,
        title: String? = nil,
        depth: JourneyDepth = .l0,
        scopeLabel: String? = nil,
        repoPath: String? = nil,
        elementName: String? = nil,
        scopePath: String? = nil,
        handlerId: String? = nil,
        sampleInputs: [String: JourneyValue]? = nil,
        branchChoices: [String: String] = [:],
        autoResolveMode: JourneyAutoResolveMode = .inputsHappy,
        autoPlay: Bool = false,
        savedNotesByNode: [String: String] = [:]
    ) -> JourneySession? {
        guard let frame = makeFrame(
            depth: depth,
            scopeLabel: scopeLabel ?? (depth == .l0 ? "System" : "Service"),
            nodes: nodes,
            edges: edges,
            startNodeId: startNodeId,
            branchChoices: branchChoices,
            repoPath: repoPath,
            elementName: elementName,
            scopePath: scopePath,
            handlerId: handlerId
        ) else {
            return nil
        }
        return JourneySession(
            id: id ?? "journey-\(Int(Date().timeIntervalSince1970))",
            title: title ?? frame.steps.first?.label ?? "Request Journey",
            frames: [frame],
            activeFrameIndex: 0,
            branchChoices: branchChoices,
            sampleInputs: sampleInputs,
            autoResolveMode: autoResolveMode,
            previewBranchEdgeId: nil,
            status: autoPlay ? .playing : .paused,
            savedNotesByNode: savedNotesByNode
        )
    }

    public static func startFromSystemNode(
        nodes: [JourneyNode],
        edges: [JourneyEdge],
        startNodeId: String,
        title: String? = nil
    ) -> JourneySession? {
        let label = nodes.first(where: { $0.id == startNodeId })?.label ?? startNodeId
        return createSession(
            nodes: nodes,
            edges: edges,
            startNodeId: startNodeId,
            id: "system-\(slugIdentifier(startNodeId))",
            title: title ?? "System › \(label)",
            depth: .l0,
            scopeLabel: "System",
            autoPlay: false
        )
    }

    public static func startFromEndpoint(
        endpoint: WorkspaceEndpointEntry,
        systemNodes: [JourneyNode],
        systemEdges: [JourneyEdge],
        internals: ElementInternals,
        logic: LogicFlowGraph,
        title: String? = nil,
        modifiedNodes: [ModifiedLogicNodeHit] = [],
        precomputedBranchChoices: [String: String] = [:],
        autoResolveMode: JourneyAutoResolveMode = .inputsHappy
    ) -> JourneySession? {
        let l1 = internalsToGraph(internals)
        guard let l1Start = l1.nodes.first(where: { $0.drillTarget == endpoint.handlerId })
            ?? l1.nodes.first(where: { $0.role == "trigger" })
            ?? l1.nodes.first else {
            return nil
        }

        let seededInputs = buildSampleInputs(params: logic.params, variant: "valid")
        let normPath: (String) -> String = { p in
            p.replacingOccurrences(of: "\\", with: "/").lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        }
        let sysServiceNode = systemNodes.first {
            $0.role == "service" && $0.repoPath.map(normPath) == normPath(endpoint.repoPath)
        } ?? systemNodes.first {
            $0.role == "service" && $0.label.lowercased() == endpoint.elementName.lowercased()
        }
        let sysEntryEdge = sysServiceNode.flatMap { svc in
            systemEdges.first(where: { $0.from == "users" && $0.to == svc.id })
        }

        var mergedChoices = precomputedBranchChoices
        if let entryEdge = sysEntryEdge {
            mergedChoices["users"] = entryEdge.id
        }

        var session: JourneySession?
        if let svcNode = sysServiceNode {
            session = createSession(
                nodes: systemNodes,
                edges: systemEdges,
                startNodeId: "users",
                id: "\(slugIdentifier(endpoint.elementName))-\(slugIdentifier(endpoint.handlerName))",
                title: title ?? "\(endpoint.elementName) › \(endpoint.handlerName)",
                depth: .l0,
                scopeLabel: "System",
                sampleInputs: seededInputs.isEmpty ? nil : seededInputs,
                branchChoices: mergedChoices,
                autoResolveMode: autoResolveMode,
                autoPlay: false
            )
            if var s = session {
                if let svcIdx = s.frames[0].steps.firstIndex(where: { $0.nodeId == svcNode.id }) {
                    s.frames[0].stepIndex = svcIdx
                }
                s = pushLayerFrame(
                    s,
                    depth: .l1,
                    scopeLabel: endpoint.elementName,
                    nodes: l1.nodes,
                    edges: l1.edges,
                    startNodeId: l1Start.id,
                    repoPath: endpoint.repoPath,
                    elementName: endpoint.elementName,
                    handlerId: endpoint.handlerId,
                    status: .paused
                )
                session = s
            }
        } else {
            session = createSession(
                nodes: l1.nodes,
                edges: l1.edges,
                startNodeId: l1Start.id,
                id: "\(slugIdentifier(endpoint.elementName))-\(slugIdentifier(endpoint.handlerName))",
                title: title ?? "\(endpoint.elementName) › \(endpoint.handlerName)",
                depth: .l1,
                scopeLabel: endpoint.elementName,
                repoPath: endpoint.repoPath,
                elementName: endpoint.elementName,
                handlerId: endpoint.handlerId,
                sampleInputs: seededInputs.isEmpty ? nil : seededInputs,
                branchChoices: mergedChoices,
                autoResolveMode: autoResolveMode,
                autoPlay: false
            )
        }

        guard var ready = session else { return nil }
        let l2 = logicToGraph(logic, modifiedHits: modifiedNodes)
        if let l2Start = l2.nodes.first(where: { $0.role == "trigger" })?.id ?? l2.nodes.first?.id {
            ready = pushLayerFrame(
                ready,
                depth: .l2,
                scopeLabel: endpoint.handlerName,
                nodes: l2.nodes,
                edges: l2.edges,
                startNodeId: l2Start,
                repoPath: endpoint.repoPath,
                elementName: endpoint.elementName,
                handlerId: endpoint.handlerId,
                status: .paused
            )
        }
        return jumpToTimelineIndex(ready, timelineIndex: 0)
    }

    public static func startFromImpacted(
        impacted: ImpactedJourneySummary,
        systemNodes: [JourneyNode],
        systemEdges: [JourneyEdge],
        internals: ElementInternals,
        logic: LogicFlowGraph
    ) -> JourneySession? {
        let ep = WorkspaceEndpointEntry(
            repoPath: impacted.repoPath,
            repoName: URL(fileURLWithPath: impacted.repoPath).lastPathComponent,
            elementName: impacted.elementName,
            handlerId: impacted.handlerId,
            handlerName: logic.handlerName,
            triggerKind: impacted.triggerKind,
            filePath: logic.filePath,
            lineStart: logic.lineStart,
            zone: impacted.zone,
            summary: "\(impacted.changedFiles.count) modified file(s)"
        )
        return startFromEndpoint(
            endpoint: ep,
            systemNodes: systemNodes,
            systemEdges: systemEdges,
            internals: internals,
            logic: logic,
            title: impacted.title,
            modifiedNodes: impacted.modifiedNodes,
            precomputedBranchChoices: impacted.precomputedBranchChoices,
            autoResolveMode: .targetModified
        )
    }

    // MARK: Navigation & Call-Stack Operations

    public static func activeFrame(in session: JourneySession) -> JourneyFrame? {
        guard session.frames.indices.contains(session.activeFrameIndex) else { return nil }
        return session.frames[session.activeFrameIndex]
    }

    public static func activeStep(in session: JourneySession) -> JourneyStep? {
        guard let frame = activeFrame(in: session), !frame.steps.isEmpty else { return nil }
        let idx = min(max(0, frame.stepIndex), frame.steps.count - 1)
        return frame.steps[idx]
    }

    public static func timeline(for session: JourneySession) -> (items: [JourneyTimelineItem], currentIndex: Int, total: Int) {
        var items: [JourneyTimelineItem] = []
        var currentIndex = 0
        for (fi, frame) in session.frames.enumerated() {
            let nodeMap = Dictionary(frame.nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            for (si, step) in frame.steps.enumerated() {
                let isCurrent = fi == session.activeFrameIndex && si == frame.stepIndex
                let isVisited = fi < session.activeFrameIndex || (fi == session.activeFrameIndex && si <= frame.stepIndex)
                if isCurrent { currentIndex = items.count }
                let nodeObj = nodeMap[step.nodeId]
                items.append(JourneyTimelineItem(
                    timelineIndex: items.count,
                    frameIndex: fi,
                    depth: frame.depth,
                    scopeLabel: frame.scopeLabel,
                    nodeId: step.nodeId,
                    label: step.label,
                    zoneLabel: step.zoneLabel,
                    viaEdgeLabel: step.viaEdgeLabel,
                    caption: step.caption,
                    hasFork: step.branchOptions.count > 1,
                    repoPath: step.repoPath ?? frame.repoPath,
                    handlerId: step.drillTarget ?? frame.handlerId,
                    isCurrent: isCurrent,
                    isVisited: isVisited,
                    isModified: nodeObj?.diffState != nil,
                    diffAdded: nodeObj?.diffAdded ?? 0,
                    diffRemoved: nodeObj?.diffRemoved ?? 0
                ))
            }
        }
        return (items, currentIndex, items.count)
    }

    public static func evaluateForkWithInputs(
        node: JourneyNode,
        outgoingEdges: [JourneyEdge],
        inputs: [String: JourneyValue]?
    ) -> String? {
        guard let inputs, outgoingEdges.count >= 2, node.role == "decision" else { return nil }
        let expr = node.conditionExpr ?? (node.subtitle.isEmpty ? node.label : node.subtitle)
        let eval = evaluateJourneyCondition(expr: expr, inputs: inputs)
        guard eval.confident else { return nil }
        if eval.matched {
            return outgoingEdges.first(where: {
                $0.kind == "branch_true" || $0.kind == "error" ||
                    $0.label?.lowercased() == "yes" || $0.label?.lowercased() == "true"
            })?.id ?? outgoingEdges.first?.id
        } else {
            return outgoingEdges.first(where: {
                $0.kind == "branch_false" || $0.label?.lowercased() == "no" || $0.label?.lowercased() == "false"
            })?.id ?? outgoingEdges.last?.id
        }
    }

    private static func pickErrorBranchEdge(nodes: [JourneyNode], outgoing: [JourneyEdge]) -> String? {
        let nodeMap = Dictionary(nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return outgoing.first(where: { e in
            let t = nodeMap[e.to]
            return e.kind == "error" || t?.role == "error" || (e.label?.lowercased().contains("error") ?? false)
        })?.id
    }

    private static func pickHappyBranchEdge(nodes: [JourneyNode], outgoing: [JourneyEdge]) -> String? {
        let nodeMap = Dictionary(nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return outgoing.first(where: { e in
            let t = nodeMap[e.to]
            return e.kind != "error" && t?.role != "error"
        })?.id ?? outgoing.first?.id
    }

    public static func pushLayerFrame(
        _ session: JourneySession,
        depth: JourneyDepth,
        scopeLabel: String,
        nodes: [JourneyNode],
        edges: [JourneyEdge],
        startNodeId: String,
        repoPath: String? = nil,
        elementName: String? = nil,
        scopePath: String? = nil,
        handlerId: String? = nil,
        status: JourneyStatus = .playing
    ) -> JourneySession {
        let caller = activeStep(in: session)
        guard let nextFrame = makeFrame(
            depth: depth,
            scopeLabel: scopeLabel,
            nodes: nodes,
            edges: edges,
            startNodeId: startNodeId,
            branchChoices: session.branchChoices,
            repoPath: repoPath,
            elementName: elementName,
            scopePath: scopePath,
            handlerId: handlerId,
            callerNodeId: caller?.nodeId
        ) else {
            return session
        }
        var next = session
        let kept = activeFrame(in: session) != nil ? Array(session.frames.prefix(session.activeFrameIndex + 1)) : []
        next.frames = kept + [nextFrame]
        next.activeFrameIndex = next.frames.count - 1
        next.previewBranchEdgeId = nil
        next.status = status
        return next
    }

    public static func popLayerFrame(_ session: JourneySession) -> JourneySession {
        var next = session
        if next.activeFrameIndex > 0 {
            next.activeFrameIndex -= 1
        }
        next.previewBranchEdgeId = nil
        next.status = .paused
        return next
    }

    public static func stepForward(_ session: JourneySession, allowForkAutoAdvance: Bool = true) -> JourneySession {
        guard let frame = activeFrame(in: session),
              frame.steps.indices.contains(frame.stepIndex) else {
            var done = session
            done.status = .completed
            done.previewBranchEdgeId = nil
            return done
        }

        let curStep = frame.steps[frame.stepIndex]

        // Fork evaluation before stepping inside the current frame
        if !allowForkAutoAdvance
            && curStep.branchOptions.count > 1
            && session.branchChoices[curStep.nodeId] == nil
            && frame.stepIndex < frame.steps.count - 1 {
            let nodeObj = frame.nodes.first(where: { $0.id == curStep.nodeId })
            let outgoing = frame.edges.filter { $0.from == curStep.nodeId }
            switch session.autoResolveMode {
            case .errorPaths:
                if let errEdge = pickErrorBranchEdge(nodes: frame.nodes, outgoing: outgoing) {
                    var updated = selectBranch(session, nodeId: curStep.nodeId, edgeId: errEdge)
                    updated.status = session.status
                    return updated
                }
            case .inputsHappy, .targetModified:
                if let nodeObj, session.autoResolveMode == .inputsHappy,
                   let autoEdge = evaluateForkWithInputs(node: nodeObj, outgoingEdges: outgoing, inputs: session.sampleInputs) {
                    var updated = selectBranch(session, nodeId: curStep.nodeId, edgeId: autoEdge)
                    updated.status = session.status
                    return updated
                }
                if let happyEdge = pickHappyBranchEdge(nodes: frame.nodes, outgoing: outgoing),
                   frame.steps[frame.stepIndex + 1].viaEdgeId != happyEdge {
                    var updated = selectBranch(session, nodeId: curStep.nodeId, edgeId: happyEdge)
                    updated.status = session.status
                    return updated
                }
            case .manualForks:
                if let nodeObj,
                   let autoEdge = evaluateForkWithInputs(node: nodeObj, outgoingEdges: outgoing, inputs: session.sampleInputs) {
                    return selectBranch(session, nodeId: curStep.nodeId, edgeId: autoEdge)
                }
                var paused = session
                paused.status = .atFork
                paused.previewBranchEdgeId = nil
                return paused
            }
        }

        // Pre-loaded deeper child frame (L0 -> L1 -> L2)
        if session.frames.indices.contains(session.activeFrameIndex + 1) {
            let nextFrame = session.frames[session.activeFrameIndex + 1]
            if nextFrame.callerNodeId == curStep.nodeId || frame.stepIndex >= frame.steps.count - 1 {
                var next = session
                next.frames[session.activeFrameIndex + 1].stepIndex = 0
                next.activeFrameIndex += 1
                next.previewBranchEdgeId = nil
                return next
            }
        }

        // Advance within active frame
        if frame.stepIndex < frame.steps.count - 1 {
            var next = session
            next.frames[session.activeFrameIndex].stepIndex += 1
            next.previewBranchEdgeId = nil
            return next
        }

        // End of nested frame: pop back to parent and resume downstream
        if session.activeFrameIndex > 0 {
            var targetIdx = session.activeFrameIndex - 1
            while targetIdx >= 0 {
                let parent = session.frames[targetIdx]
                if parent.stepIndex < parent.steps.count - 1 {
                    var next = session
                    next.frames = Array(session.frames.prefix(targetIdx + 1))
                    next.frames[targetIdx].stepIndex += 1
                    next.activeFrameIndex = targetIdx
                    next.previewBranchEdgeId = nil
                    if next.status == .atFork { next.status = .paused }
                    return next
                }
                targetIdx -= 1
            }
        }

        var done = session
        done.status = .completed
        done.previewBranchEdgeId = nil
        return done
    }

    public static func stepBackward(_ session: JourneySession) -> JourneySession {
        guard let frame = activeFrame(in: session) else { return session }
        var next = session
        if frame.stepIndex > 0 {
            next.frames[session.activeFrameIndex].stepIndex -= 1
        } else if session.activeFrameIndex > 0 {
            next.activeFrameIndex -= 1
        }
        next.previewBranchEdgeId = nil
        next.status = .paused
        return next
    }

    public static func selectBranch(_ session: JourneySession, nodeId: String, edgeId: String) -> JourneySession {
        guard let frame = activeFrame(in: session) else { return session }
        var nextChoices = session.branchChoices
        nextChoices[nodeId] = edgeId
        guard var rebuilt = makeFrame(
            depth: frame.depth,
            scopeLabel: frame.scopeLabel,
            nodes: frame.nodes,
            edges: frame.edges,
            startNodeId: frame.startNodeId,
            branchChoices: nextChoices,
            repoPath: frame.repoPath,
            elementName: frame.elementName,
            scopePath: frame.scopePath,
            handlerId: frame.handlerId,
            callerNodeId: frame.callerNodeId
        ) else {
            return session
        }
        if let forkIdx = rebuilt.steps.firstIndex(where: { $0.nodeId == nodeId }) {
            rebuilt.stepIndex = min(forkIdx + 1, max(0, rebuilt.steps.count - 1))
        } else {
            rebuilt.stepIndex = min(frame.stepIndex, max(0, rebuilt.steps.count - 1))
        }
        var next = session
        next.frames[session.activeFrameIndex] = rebuilt
        next.branchChoices = nextChoices
        next.previewBranchEdgeId = nil
        next.status = .paused
        return next
    }

    public static func jumpToTimelineIndex(_ session: JourneySession, timelineIndex: Int) -> JourneySession {
        var cursor = 0
        for (fi, frame) in session.frames.enumerated() {
            if timelineIndex < cursor + frame.steps.count {
                var next = session
                next.frames[fi].stepIndex = max(0, timelineIndex - cursor)
                next.activeFrameIndex = fi
                next.previewBranchEdgeId = nil
                next.status = .paused
                return next
            }
            cursor += frame.steps.count
        }
        return session
    }

    public static func setPreviewBranch(_ session: JourneySession, edgeId: String?) -> JourneySession {
        if session.previewBranchEdgeId == edgeId { return session }
        var next = session
        next.previewBranchEdgeId = edgeId
        return next
    }

    public static func previewHighlight(for session: JourneySession) -> BranchPreviewHighlight? {
        guard let edgeId = session.previewBranchEdgeId,
              let frame = activeFrame(in: session),
              let edge = frame.edges.first(where: { $0.id == edgeId }) else {
            return nil
        }
        let target = frame.nodes.first(where: { $0.id == edge.to })
        return BranchPreviewHighlight(
            edgeId: edge.id,
            sourceId: edge.from,
            targetId: edge.to,
            targetLabel: target?.label ?? edge.to
        )
    }

    public static func setAutoResolveMode(_ session: JourneySession, mode: JourneyAutoResolveMode) -> JourneySession {
        var next = session
        next.autoResolveMode = mode
        return next
    }

    // MARK: Findings Computation

    public static func computeFindings(for session: JourneySession) -> JourneyFindings {
        var zonesCrossed: [String] = []
        var bindingsTouched: [String] = []
        var downstreamBindingsAfterEdit: [String] = []
        var stepFindings: [String: JourneyStepFinding] = [:]

        var guardsEvaluated = 0
        var untestedBranchCount = 0
        var modifiedStepCount = 0
        var totalAddedLines = 0
        var totalRemovedLines = 0
        var firstModifiedTimelineIndex: Int?
        var sawModified = false
        var runningState: [String: JourneyValue] = session.sampleInputs ?? [:]
        var terminalOutcome = "in-progress"
        var terminalLabel = ""
        var timelineIdx = 0

        for frame in session.frames {
            let nodeMap = Dictionary(frame.nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            for step in frame.steps {
                let n = nodeMap[step.nodeId]
                if let zl = step.zoneLabel, zonesCrossed.last != zl {
                    zonesCrossed.append(zl)
                }
                let isModified = n?.diffState != nil
                if isModified {
                    modifiedStepCount += 1
                    sawModified = true
                    totalAddedLines += n?.diffAdded ?? 0
                    totalRemovedLines += n?.diffRemoved ?? 0
                    if firstModifiedTimelineIndex == nil {
                        firstModifiedTimelineIndex = timelineIdx
                    }
                }
                for b in n?.bindings ?? [] {
                    if !bindingsTouched.contains(b) { bindingsTouched.append(b) }
                    if sawModified && !downstreamBindingsAfterEdit.contains(b) {
                        downstreamBindingsAfterEdit.append(b)
                    }
                }
                if step.branchOptions.count > 1 {
                    untestedBranchCount += max(0, step.branchOptions.count - 1)
                }

                var deltaSummary = step.caption
                var confidence: String?
                if step.role == "decision" {
                    guardsEvaluated += 1
                    let cond = n?.conditionExpr ?? (step.subtitle.isEmpty ? step.label : step.subtitle)
                    if session.sampleInputs != nil {
                        let ev = evaluateJourneyCondition(expr: cond, inputs: runningState)
                        if ev.confident {
                            deltaSummary = "Evaluated (\(cond)) → \(ev.matched ? "YES" : "NO") via \(ev.matchedKeys.joined(separator: ", "))"
                            confidence = "inputs"
                        } else {
                            let fallback = session.autoResolveMode == .errorPaths ? "error path" : "happy path"
                            deltaSummary = "Guard (\(cond)) checked internal state — continued \(fallback)"
                            confidence = session.autoResolveMode == .errorPaths ? "error-audit" : "default-happy"
                        }
                    } else {
                        deltaSummary = "Guard (\(cond))"
                        confidence = session.branchChoices[step.nodeId] != nil ? "manual" : "default-happy"
                    }
                } else if step.role == "trigger" {
                    let keys = Array(runningState.keys.sorted())
                    deltaSummary = keys.isEmpty ? "Entered \(step.label)" : "Initialized inputs: \(keys.prefix(4).joined(separator: ", "))"
                } else if step.role == "error" {
                    runningState["_outcome"] = .string("error")
                    runningState["_error"] = .string(step.label)
                    deltaSummary = "Halted with error: \(step.label)"
                    terminalOutcome = "error"
                    terminalLabel = step.label
                } else if step.role == "output" {
                    runningState["_outcome"] = .string("completed")
                    runningState["_output"] = .string(step.label)
                    deltaSummary = "Returned: \(step.label)"
                    terminalOutcome = "completed"
                    terminalLabel = step.label
                } else if isModified {
                    let added = n?.diffAdded ?? 0
                    let removed = n?.diffRemoved ?? 0
                    let hint = n?.transformHint ?? (step.subtitle.isEmpty ? step.label : step.subtitle)
                    deltaSummary = "Modified code (+\(added) / -\(removed)) · \(hint)"
                    confidence = "target-modified"
                } else if let bindings = n?.bindings, !bindings.isEmpty {
                    runningState["_lastBinding"] = .string(bindings[0])
                    deltaSummary = "Touched \(bindings.joined(separator: ", "))"
                }

                stepFindings[step.nodeId] = JourneyStepFinding(
                    nodeId: step.nodeId,
                    label: step.label,
                    deltaSummary: deltaSummary,
                    stateSnapshot: runningState,
                    isModified: isModified,
                    confidence: confidence
                )
                timelineIdx += 1
            }
        }

        return JourneyFindings(
            zonesCrossed: zonesCrossed,
            bindingsTouched: bindingsTouched,
            downstreamBindingsAfterEdit: downstreamBindingsAfterEdit,
            guardsEvaluated: guardsEvaluated,
            untestedBranchCount: untestedBranchCount,
            modifiedStepCount: modifiedStepCount,
            totalAddedLines: totalAddedLines,
            totalRemovedLines: totalRemovedLines,
            firstModifiedTimelineIndex: firstModifiedTimelineIndex,
            terminalOutcome: terminalOutcome,
            terminalLabel: terminalLabel,
            stepFindings: stepFindings
        )
    }

    // MARK: Persistence (.dcosmos/journeys/<slug>.md)

    public static func serializeJourneyToMarkdown(
        session: JourneySession,
        title: String? = nil,
        extraNotes: String = ""
    ) -> String {
        let effectiveTitle = (title?.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap { $0.isEmpty ? nil : $0 } ?? session.title
        let slug = slugIdentifier(effectiveTitle).replacingOccurrences(of: "_", with: "-")
        let tl = timeline(for: session)
        let firstFrame = session.frames.first

        func yamlEscape(_ raw: String) -> String {
            let escaped = raw
                .replacingOccurrences(of: "\\", with: "\\\\")
                .replacingOccurrences(of: "\"", with: "\\\"")
                .replacingOccurrences(of: "\n", with: " ")
            return "\"\(escaped)\""
        }

        var lines: [String] = [
            "---",
            "id: \(slug)",
            "title: \(yamlEscape(effectiveTitle))",
        ]
        if let entryRepo = firstFrame?.elementName {
            lines.append("entryRepo: \(yamlEscape(entryRepo))")
        }
        if let repoPath = firstFrame?.repoPath {
            lines.append("repoPath: \(yamlEscape(repoPath))")
        }
        if let entryHandler = firstFrame?.handlerId {
            lines.append("entryHandler: \(yamlEscape(entryHandler))")
        }
        let iso = ISO8601DateFormatter().string(from: Date())
        lines.append("updatedAt: \(yamlEscape(iso))")
        lines.append("steps:")
        for item in tl.items {
            lines.append("  - depth: \(item.depth.rawValue)")
            lines.append("    node: \(yamlEscape(item.nodeId))")
            if let via = item.viaEdgeLabel {
                lines.append("    via: \(yamlEscape(via))")
            }
            if let handlerId = item.handlerId {
                lines.append("    handler: \(yamlEscape(handlerId))")
            }
            lines.append("    note: \(yamlEscape(item.caption))")
        }
        lines.append("---")
        lines.append("")
        let trimmedNotes = extraNotes.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedNotes.isEmpty {
            lines.append(trimmedNotes)
        } else {
            lines.append("# \(effectiveTitle)")
            lines.append("")
            lines.append("Saved request journey covering **\(tl.total)** step(s).")
            lines.append("")
            for item in tl.items {
                lines.append("\(item.timelineIndex + 1). **[\(item.depth.rawValue)] \(item.label)** — \(item.caption)")
            }
        }
        lines.append("")
        return lines.joined(separator: "\n")
    }

    @discardableResult
    public static func saveJourneyDoc(
        repoURL: URL,
        title: String,
        session: JourneySession
    ) throws -> SavedJourneySummary {
        let fm = FileManager.default
        let dir = repoURL.appendingPathComponent(".dcosmos/journeys", isDirectory: true)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let slug = slugIdentifier(title).replacingOccurrences(of: "_", with: "-")
        let fileURL = dir.appendingPathComponent("\(slug).md")
        let markdown = serializeJourneyToMarkdown(session: session, title: title)
        try markdown.write(to: fileURL, atomically: true, encoding: .utf8)
        let iso = ISO8601DateFormatter().string(from: Date())
        let firstFrame = session.frames.first
        return SavedJourneySummary(
            id: slug,
            slug: slug,
            relPath: ".dcosmos/journeys/\(slug).md",
            title: title,
            entryNodeId: firstFrame?.startNodeId,
            entryHandlerId: firstFrame?.handlerId,
            repoPath: firstFrame?.repoPath ?? repoURL.path,
            updatedAt: iso,
            bodyMarkdown: markdown
        )
    }

    public static func listSavedJourneys(repoURL: URL) -> [SavedJourneySummary] {
        let fm = FileManager.default
        let dir = repoURL.appendingPathComponent(".dcosmos/journeys", isDirectory: true)
        guard let urls = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles]) else {
            return []
        }
        let iso = ISO8601DateFormatter()
        var out: [SavedJourneySummary] = []
        for url in urls where url.pathExtension.lowercased() == "md" {
            guard let content = try? String(contentsOf: url, encoding: .utf8) else { continue }
            let slug = url.deletingPathExtension().lastPathComponent
            let meta = parseFrontmatter(content)
            let modDate = (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? Date.distantPast
            out.append(SavedJourneySummary(
                id: meta["id"] ?? slug,
                slug: slug,
                relPath: ".dcosmos/journeys/\(url.lastPathComponent)",
                title: meta["title"] ?? slug.replacingOccurrences(of: "-", with: " ").capitalized,
                entryNodeId: meta["entryNodeId"] ?? parseFirstStepNode(content),
                entryHandlerId: meta["entryHandler"],
                repoPath: meta["repoPath"] ?? repoURL.path,
                updatedAt: meta["updatedAt"] ?? iso.string(from: modDate),
                bodyMarkdown: content
            ))
        }
        return out.sorted { $0.updatedAt > $1.updatedAt }
    }

    public static func parseSavedJourneySteps(from markdown: String) -> [(depth: JourneyDepth, node: String, via: String?, handler: String?, note: String?)] {
        guard markdown.hasPrefix("---") else { return [] }
        let parts = markdown.components(separatedBy: "---")
        guard parts.count >= 3 else { return [] }
        let fm = parts[1]
        var steps: [(depth: JourneyDepth, node: String, via: String?, handler: String?, note: String?)] = []
        var curDepth: JourneyDepth = .l0
        var curNode: String?
        var curVia: String?
        var curHandler: String?
        var curNote: String?

        func flush() {
            guard let n = curNode else { return }
            steps.append((curDepth, n, curVia, curHandler, curNote))
            curDepth = .l0
            curNode = nil
            curVia = nil
            curHandler = nil
            curNote = nil
        }

        var inSteps = false
        for rawLine in fm.components(separatedBy: .newlines) {
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)
            if trimmed == "steps:" {
                inSteps = true
                continue
            }
            guard inSteps else { continue }
            if trimmed.hasPrefix("- ") {
                flush()
                let rest = String(trimmed.dropFirst(2))
                if rest.hasPrefix("depth:") {
                    let v = unquoteYAML(String(rest.dropFirst(6)))
                    curDepth = JourneyDepth(rawValue: v) ?? .l0
                }
            } else if trimmed.hasPrefix("node:") {
                curNode = unquoteYAML(String(trimmed.dropFirst(5)))
            } else if trimmed.hasPrefix("via:") {
                curVia = unquoteYAML(String(trimmed.dropFirst(4)))
            } else if trimmed.hasPrefix("handler:") {
                curHandler = unquoteYAML(String(trimmed.dropFirst(8)))
            } else if trimmed.hasPrefix("note:") {
                curNote = unquoteYAML(String(trimmed.dropFirst(5)))
            } else if !rawLine.hasPrefix(" ") && !trimmed.isEmpty {
                break
            }
        }
        flush()
        return steps
    }

    private static func parseFrontmatter(_ content: String) -> [String: String] {
        guard content.hasPrefix("---") else { return [:] }
        let parts = content.components(separatedBy: "---")
        guard parts.count >= 3 else { return [:] }
        var map: [String: String] = [:]
        for line in parts[1].components(separatedBy: .newlines) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("-") || trimmed == "steps:" || line.hasPrefix("  ") { continue }
            guard let colon = trimmed.firstIndex(of: ":") else { continue }
            let key = String(trimmed[..<colon]).trimmingCharacters(in: .whitespaces)
            let val = unquoteYAML(String(trimmed[trimmed.index(after: colon)...]))
            if !key.isEmpty && !val.isEmpty {
                map[key] = val
            }
        }
        return map
    }

    private static func parseFirstStepNode(_ content: String) -> String? {
        parseSavedJourneySteps(from: content).first?.node
    }

    private static func unquoteYAML(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("\"") && s.hasSuffix("\"") && s.count >= 2 {
            s = String(s.dropFirst().dropLast())
            s = s.replacingOccurrences(of: "\\\"", with: "\"")
                .replacingOccurrences(of: "\\\\", with: "\\")
        }
        return s
    }
}
