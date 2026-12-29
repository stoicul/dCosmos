import Foundation

public struct ConditionEvalResult: Equatable {
    public let matched: Bool
    public let confident: Bool
    public let matchedKeys: [String]

    public init(matched: Bool, confident: Bool, matchedKeys: [String]) {
        self.matched = matched
        self.confident = confident
        self.matchedKeys = matchedKeys
    }
}

public struct SimulatedStepState: Equatable {
    public let nodeId: String
    public let inputSummary: String
    public let outputSummary: String
    public let deltaSummary: String
    public let branchTaken: String?
    public let outputSnapshot: [String: String]

    public init(
        nodeId: String,
        inputSummary: String,
        outputSummary: String,
        deltaSummary: String,
        branchTaken: String?,
        outputSnapshot: [String: String] = [:]
    ) {
        self.nodeId = nodeId
        self.inputSummary = inputSummary
        self.outputSummary = outputSummary
        self.deltaSummary = deltaSummary
        self.branchTaken = branchTaken
        self.outputSnapshot = outputSnapshot
    }
}

public struct SimulatedTraceResult {
    public let order: [String]
    public let edgeIds: Set<String>
    public let nodeSet: Set<String>
    public let stepStates: [String: SimulatedStepState]
}

public enum TraceSimulator {
    public static func parseParamValue(_ raw: String) -> Any {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return "" }
        if (trimmed.hasPrefix("\"") && trimmed.hasSuffix("\"") && trimmed.count >= 2) ||
            (trimmed.hasPrefix("'") && trimmed.hasSuffix("'") && trimmed.count >= 2) {
            return String(trimmed.dropFirst().dropLast())
        }
        if trimmed == "true" { return true }
        if trimmed == "false" { return false }
        if trimmed == "null" || trimmed == "nil" || trimmed == "undefined" { return NSNull() }
        if let num = Double(trimmed), trimmed.range(of: #"^-?\d+(\.\d+)?$"#, options: .regularExpression) != nil {
            return num
        }
        if (trimmed.hasPrefix("{") && trimmed.hasSuffix("}")) ||
            (trimmed.hasPrefix("[") && trimmed.hasSuffix("]")),
           let data = trimmed.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) {
            return obj
        }
        return trimmed
    }

    public static func evaluateCondition(_ expr: String, context: [String: Any]) -> Bool {
        evaluateConditionWithConfidence(expr, inputs: context).matched
    }

    public static func evaluateConditionWithConfidence(_ expr: String, inputs: [String: Any]) -> ConditionEvalResult {
        var cleaned = stripOuterParens(expr.trimmingCharacters(in: .whitespacesAndNewlines))
        if cleaned.isEmpty {
            return ConditionEvalResult(matched: true, confident: false, matchedKeys: [])
        }

        // Split on top-level ||
        let orParts = splitTopLevelLogical(cleaned, op: "||")
        if orParts.count > 1 {
            let results = orParts.map { evaluateConditionWithConfidence($0, inputs: inputs) }
            let matched = results.contains(where: { $0.matched })
            let confident = results.contains(where: { $0.confident })
            let keys = uniqueOrdered(results.flatMap { $0.matchedKeys })
            return ConditionEvalResult(matched: matched, confident: confident, matchedKeys: keys)
        }

        // Split on top-level &&
        let andParts = splitTopLevelLogical(cleaned, op: "&&")
        if andParts.count > 1 {
            let results = andParts.map { evaluateConditionWithConfidence($0, inputs: inputs) }
            let confidentResults = results.filter { $0.confident }
            let matched: Bool
            if confidentResults.isEmpty {
                matched = false
            } else {
                matched = results.allSatisfy { $0.confident ? $0.matched : true }
            }
            let confident = !confidentResults.isEmpty && results.allSatisfy { $0.confident }
            let keys = uniqueOrdered(results.flatMap { $0.matchedKeys })
            return ConditionEvalResult(matched: matched, confident: confident, matchedKeys: keys)
        }

        // Logical negation
        if cleaned.hasPrefix("!") && !cleaned.hasPrefix("!=") {
            let inner = String(cleaned.dropFirst()).trimmingCharacters(in: .whitespacesAndNewlines)
            let res = evaluateConditionWithConfidence(inner, inputs: inputs)
            return ConditionEvalResult(
                matched: res.confident ? !res.matched : false,
                confident: res.confident,
                matchedKeys: res.matchedKeys
            )
        }

        cleaned = stripOuterParens(cleaned)

        // Binary comparison: lhs (===|!==|==|!=|>=|<=|>|<) rhs
        let cmpPattern = #"^(.+?)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$"#
        if let regex = try? NSRegularExpression(pattern: cmpPattern),
           let m = regex.firstMatch(in: cleaned, range: NSRange(location: 0, length: (cleaned as NSString).length)) {
            let ns = cleaned as NSString
            let lhsExpr = ns.substring(with: m.range(at: 1)).trimmingCharacters(in: .whitespaces)
            let op = ns.substring(with: m.range(at: 2))
            let rhsExpr = ns.substring(with: m.range(at: 3)).trimmingCharacters(in: .whitespaces)

            let lhsRes = resolveValue(lhsExpr, inputs: inputs)
            let rhsRes = resolveValue(rhsExpr, inputs: inputs)
            let keys = uniqueOrdered(lhsRes.matchedKeys + rhsRes.matchedKeys)
            let confident = lhsRes.found || rhsRes.found
            guard confident else {
                return ConditionEvalResult(matched: false, confident: false, matchedKeys: [])
            }

            let lhs = lhsRes.value
            let rhs: Any? = rhsRes.found ? rhsRes.value : parseParamValue(rhsExpr)
            let matched: Bool
            switch op {
            case "===", "==":
                matched = areEqual(lhs, rhs)
            case "!==", "!=":
                matched = !areEqual(lhs, rhs)
            case ">":
                matched = (asDouble(lhs) ?? 0) > (asDouble(rhs) ?? 0)
            case "<":
                matched = (asDouble(lhs) ?? 0) < (asDouble(rhs) ?? 0)
            case ">=":
                matched = (asDouble(lhs) ?? 0) >= (asDouble(rhs) ?? 0)
            case "<=":
                matched = (asDouble(lhs) ?? 0) <= (asDouble(rhs) ?? 0)
            default:
                matched = false
            }
            return ConditionEvalResult(matched: matched, confident: true, matchedKeys: keys)
        }

        // Direct path / identifier / .length truthiness
        if cleaned.range(of: #"^[a-zA-Z0-9_.$?]+$"#, options: .regularExpression) != nil {
            let cleanPath = cleaned.replacingOccurrences(of: "?.", with: ".")
            let res = resolveValue(cleanPath, inputs: inputs)
            return ConditionEvalResult(
                matched: res.found ? isTruthy(res.value) : false,
                confident: res.found,
                matchedKeys: res.matchedKeys
            )
        }

        // Fallback: scan for any known input keys mentioned in expression
        var matchedKeys: [String] = []
        var anyFalsy = false
        for (k, v) in inputs where k.count >= 2 && cleaned.range(of: "\\b\(NSRegularExpression.escapedPattern(for: k))\\b", options: .regularExpression) != nil {
            matchedKeys.append(k)
            if !isTruthy(v) { anyFalsy = true }
        }
        if !matchedKeys.isEmpty {
            return ConditionEvalResult(matched: !anyFalsy, confident: true, matchedKeys: uniqueOrdered(matchedKeys))
        }
        return ConditionEvalResult(matched: false, confident: false, matchedKeys: [])
    }

    public static func simulate(
        nodes: [LogicFlowNode],
        edges: [LogicFlowEdge],
        startNodeId: String,
        inputs: [String: Any]? = nil
    ) -> SimulatedTraceResult {
        let nodeMap = Dictionary(nodes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var order: [String] = []
        var edgeIds = Set<String>()
        var nodeSet = Set<String>()
        var stepStates: [String: SimulatedStepState] = [:]

        guard let inputs else {
            var visited: Set<String> = [startNodeId]
            var queue: [String] = [startNodeId]
            while !queue.isEmpty {
                let cur = queue.removeFirst()
                order.append(cur)
                nodeSet.insert(cur)
                for e in edges where e.from == cur {
                    edgeIds.insert(e.id)
                    if !visited.contains(e.to) {
                        visited.insert(e.to)
                        queue.append(e.to)
                    }
                }
            }
            return SimulatedTraceResult(order: order, edgeIds: edgeIds, nodeSet: nodeSet, stepStates: stepStates)
        }

        var currentState = inputs
        var visited = Set<String>()
        var curId: String? = startNodeId
        var guardCount = 0

        while let cid = curId, !visited.contains(cid), guardCount < 60 {
            guardCount += 1
            visited.insert(cid)
            order.append(cid)
            nodeSet.insert(cid)
            guard let node = nodeMap[cid] else { break }

            let inputSummary = summarizeState(currentState)
            var outputState = currentState
            var deltaSummary = "Passed state downstream"
            var branchTaken: String?
            var decisionConfident = true

            switch node.role {
            case .trigger:
                deltaSummary = "Initialized \(inputs.count) input(s)"
            case .decision:
                let cond = node.conditionExpr ?? (node.detail.isEmpty ? node.label : node.detail)
                let eval = evaluateConditionWithConfidence(cond, inputs: currentState)
                decisionConfident = eval.confident
                if eval.confident {
                    branchTaken = eval.matched ? "yes" : "no"
                    outputState["_lastBranch"] = "\(cond) => \(eval.matched)"
                    let keysNote = eval.matchedKeys.isEmpty ? "" : " [\(eval.matchedKeys.joined(separator: ", "))]"
                    deltaSummary = "Evaluated (\(cond)) -> \(eval.matched ? "YES" : "NO")\(keysNote)"
                } else {
                    branchTaken = "continue"
                    outputState["_lastBranch"] = "\(cond) => unconfident (continue)"
                    deltaSummary = "Skipped unconfident guard (\(cond)) -> happy path"
                }
            case .error:
                outputState["_status"] = "error"
                outputState["_error"] = node.label
                deltaSummary = "Halted with \(node.label)"
            case .output:
                outputState["_status"] = "completed"
                outputState["_output"] = node.label
                deltaSummary = "Produced \(node.label)"
            case .step, .io:
                let hint = node.transformHint ?? (node.detail.isEmpty ? node.label : node.detail)
                if let assignRange = hint.range(of: #"^([a-zA-Z0-9_]+)\s*=\s*(.+)$"#, options: .regularExpression) {
                    let parts = String(hint[assignRange]).split(separator: "=", maxSplits: 1)
                    if parts.count == 2 {
                        let targetVar = parts[0].trimmingCharacters(in: .whitespaces)
                        let expr = parts[1].trimmingCharacters(in: .whitespaces)
                        if outputState[targetVar] == nil {
                            let val = node.role == .io ? "[\(node.label)]" : "[computed: \(expr)]"
                            outputState[targetVar] = val
                            deltaSummary = "\(targetVar): nil -> \(val)"
                        } else {
                            deltaSummary = "\(targetVar) = \(String(describing: outputState[targetVar]!))"
                        }
                    }
                } else {
                    outputState["_lastOp"] = node.bindings.first ?? node.label
                    deltaSummary = "\(node.label) executed"
                }
            }

            currentState = outputState
            stepStates[cid] = SimulatedStepState(
                nodeId: cid,
                inputSummary: inputSummary,
                outputSummary: summarizeState(outputState),
                deltaSummary: deltaSummary,
                branchTaken: branchTaken,
                outputSnapshot: snapshotStrings(outputState)
            )

            let outgoing = edges.filter { $0.from == cid }
            if outgoing.isEmpty { break }

            var chosen: LogicFlowEdge?
            if node.role == .decision, let branch = branchTaken {
                if !decisionConfident || branch == "continue" {
                    // Follow the non-error continuation branch instead of crashing into 404/error
                    chosen = outgoing.first(where: { edge in
                        let toRole = nodeMap[edge.to]?.role
                        return edge.kind != "error" && toRole != .error
                    }) ?? outgoing.first(where: { $0.kind == "branch_false" || $0.label?.lowercased() == "no" })
                    ?? outgoing.first
                } else if branch == "yes" {
                    chosen = outgoing.first(where: {
                        $0.kind == "branch_true" || $0.kind == "error" ||
                        $0.label?.lowercased() == "yes" || $0.label?.lowercased() == "true"
                    }) ?? outgoing.first
                } else {
                    chosen = outgoing.first(where: {
                        $0.kind == "branch_false" ||
                        $0.label?.lowercased() == "no" || $0.label?.lowercased() == "false"
                    }) ?? outgoing.first(where: { nodeMap[$0.to]?.role != .error }) ?? outgoing.last
                }
            } else {
                chosen = outgoing.first(where: { $0.kind != "error" }) ?? outgoing.first
            }

            guard let nextEdge = chosen else { break }
            edgeIds.insert(nextEdge.id)
            curId = nextEdge.to
        }

        return SimulatedTraceResult(order: order, edgeIds: edgeIds, nodeSet: nodeSet, stepStates: stepStates)
    }

    // MARK: - Private Resolution Helpers

    private struct ResolvedValue {
        let found: Bool
        let value: Any?
        let matchedKeys: [String]
    }

    private static func resolveValue(_ rawExpr: String, inputs: [String: Any]) -> ResolvedValue {
        let expr = rawExpr.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "?.", with: ".")
        if expr.isEmpty { return ResolvedValue(found: false, value: nil, matchedKeys: []) }

        // Literals
        if expr == "true" { return ResolvedValue(found: true, value: true, matchedKeys: []) }
        if expr == "false" { return ResolvedValue(found: true, value: false, matchedKeys: []) }
        if expr == "null" || expr == "nil" || expr == "undefined" {
            return ResolvedValue(found: true, value: NSNull(), matchedKeys: [])
        }
        if (expr.hasPrefix("\"") && expr.hasSuffix("\"") && expr.count >= 2) ||
            (expr.hasPrefix("'") && expr.hasSuffix("'") && expr.count >= 2) {
            return ResolvedValue(found: true, value: String(expr.dropFirst().dropLast()), matchedKeys: [])
        }
        if expr.range(of: #"^-?\d+(\.\d+)?$"#, options: .regularExpression) != nil, let d = Double(expr) {
            return ResolvedValue(found: true, value: d, matchedKeys: [])
        }

        // .length suffix
        if expr.hasSuffix(".length") {
            let basePath = String(expr.dropLast(".length".count))
            let base = resolvePathWithFallback(inputs, path: basePath)
            guard base.found else { return ResolvedValue(found: false, value: nil, matchedKeys: []) }
            let len = lengthOf(base.value)
            return ResolvedValue(found: true, value: Double(len), matchedKeys: base.matchedKeys)
        }

        return resolvePathWithFallback(inputs, path: expr)
    }

    private static func resolvePathWithFallback(_ ctx: [String: Any], path: String) -> ResolvedValue {
        // 1. Exact dotted path
        if let exact = resolveExactPath(ctx, path: path) {
            return ResolvedValue(found: true, value: exact, matchedKeys: [path])
        }

        // 2. Direct full-key lookup (e.g. flat param dict with "body.email")
        if let direct = ctx[path] {
            return ResolvedValue(found: true, value: direct, matchedKeys: [path])
        }

        // 3. Bare leaf suffix matching (e.g. req.body.email -> email)
        let parts = path.split(separator: ".").map(String.init)
        if let leaf = parts.last, !leaf.isEmpty {
            if let leafVal = ctx[leaf] {
                return ResolvedValue(found: true, value: leafVal, matchedKeys: [leaf])
            }
            for (k, v) in ctx {
                if k.lowercased() == leaf.lowercased() || k.lowercased().hasSuffix(".\(leaf.lowercased())") {
                    return ResolvedValue(found: true, value: v, matchedKeys: [k])
                }
                if let nested = v as? [String: Any], let nv = nested[leaf] {
                    return ResolvedValue(found: true, value: nv, matchedKeys: ["\(k).\(leaf)"])
                }
            }
        }
        return ResolvedValue(found: false, value: nil, matchedKeys: [])
    }

    private static func resolveExactPath(_ ctx: [String: Any], path: String) -> Any? {
        let parts = path.split(separator: ".").map(String.init)
        guard !parts.isEmpty else { return nil }
        var cur: Any? = ctx
        for p in parts {
            if let dict = cur as? [String: Any], let next = dict[p] {
                cur = next
            } else {
                return nil
            }
        }
        return cur
    }

    private static func lengthOf(_ value: Any?) -> Int {
        guard let v = value else { return 0 }
        if v is NSNull { return 0 }
        if let s = v as? String { return s.count }
        if let a = v as? [Any] { return a.count }
        if let d = v as? [String: Any] { return d.count }
        return 0
    }

    private static func stripOuterParens(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasPrefix("(") && s.hasSuffix(")") {
            var depth = 0
            var wrapsWhole = true
            let chars = Array(s)
            for (i, ch) in chars.enumerated() {
                if ch == "(" { depth += 1 }
                else if ch == ")" {
                    depth -= 1
                    if depth == 0 && i < chars.count - 1 {
                        wrapsWhole = false
                        break
                    }
                }
            }
            if wrapsWhole && depth == 0 {
                s = String(s.dropFirst().dropLast()).trimmingCharacters(in: .whitespacesAndNewlines)
            } else {
                break
            }
        }
        return s
    }

    private static func splitTopLevelLogical(_ raw: String, op: String) -> [String] {
        var parts: [String] = []
        var depth = 0
        var inSingle = false
        var inDouble = false
        let chars = Array(raw)
        let opChars = Array(op)
        var start = 0
        var i = 0
        while i < chars.count {
            let ch = chars[i]
            if ch == "\"" && !inSingle { inDouble.toggle() }
            else if ch == "'" && !inDouble { inSingle.toggle() }
            else if !inSingle && !inDouble {
                if ch == "(" { depth += 1 }
                else if ch == ")" { depth = max(0, depth - 1) }
                else if depth == 0 && i + opChars.count <= chars.count &&
                    Array(chars[i..<(i + opChars.count)]) == opChars {
                    let seg = String(chars[start..<i]).trimmingCharacters(in: .whitespacesAndNewlines)
                    if !seg.isEmpty { parts.append(seg) }
                    i += opChars.count
                    start = i
                    continue
                }
            }
            i += 1
        }
        if parts.isEmpty { return [raw] }
        let tail = String(chars[start...]).trimmingCharacters(in: .whitespacesAndNewlines)
        if !tail.isEmpty { parts.append(tail) }
        return parts
    }

    private static func uniqueOrdered(_ items: [String]) -> [String] {
        var seen = Set<String>()
        return items.filter { seen.insert($0).inserted }
    }

    private static func isTruthy(_ value: Any?) -> Bool {
        guard let v = value else { return false }
        if v is NSNull { return false }
        if let b = v as? Bool { return b }
        if let n = v as? Double { return n != 0 }
        if let n = v as? Int { return n != 0 }
        if let s = v as? String { return !s.isEmpty && s != "false" && s != "0" }
        if let a = v as? [Any] { return !a.isEmpty }
        if let d = v as? [String: Any] { return !d.isEmpty }
        return true
    }

    private static func asDouble(_ value: Any?) -> Double? {
        if let d = value as? Double { return d }
        if let i = value as? Int { return Double(i) }
        if let s = value as? String { return Double(s) }
        return nil
    }

    private static func areEqual(_ a: Any?, _ b: Any?) -> Bool {
        if a == nil && b == nil { return true }
        if a is NSNull && b is NSNull { return true }
        if let ba = a as? Bool, let bb = b as? Bool { return ba == bb }
        if let da = asDouble(a), let db = asDouble(b) { return da == db }
        if let sa = a as? String, let sb = b as? String { return sa == sb }
        return false
    }

    private static func summarizeState(_ dict: [String: Any]) -> String {
        dict.keys.sorted().map { k in
            "\(k): \(String(describing: dict[k] ?? "nil"))"
        }.joined(separator: ", ")
    }

    private static func snapshotStrings(_ dict: [String: Any]) -> [String: String] {
        var out: [String: String] = [:]
        for k in dict.keys.sorted() {
            if let v = dict[k] {
                if v is NSNull { out[k] = "null" }
                else { out[k] = String(describing: v) }
            } else {
                out[k] = "nil"
            }
        }
        return out
    }
}
