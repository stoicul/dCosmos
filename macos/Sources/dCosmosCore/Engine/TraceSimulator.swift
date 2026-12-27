import Foundation

public struct SimulatedStepState: Equatable {
    public let nodeId: String
    public let inputSummary: String
    public let outputSummary: String
    public let deltaSummary: String
    public let branchTaken: String?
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
        if trimmed == "true" { return true }
        if trimmed == "false" { return false }
        if trimmed == "null" { return NSNull() }
        if let num = Double(trimmed), trimmed.range(of: #"^-?\d+(\.\d+)?$"#, options: .regularExpression) != nil {
            return num
        }
        if (trimmed.hasPrefix("{") && trimmed.hasSuffix("}")) ||
            (trimmed.hasPrefix("[") && trimmed.hasSuffix("]")) ||
            (trimmed.hasPrefix("\"") && trimmed.hasSuffix("\"")),
           let data = trimmed.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) {
            return obj
        }
        return trimmed
    }

    public static func evaluateCondition(_ expr: String, context: [String: Any]) -> Bool {
        let cleaned = expr.trimmingCharacters(in: .whitespacesAndNewlines)
        if cleaned.isEmpty { return true }
        if cleaned.hasPrefix("!") && !cleaned.hasPrefix("!=") {
            return !evaluateCondition(String(cleaned.dropFirst()), context: context)
        }

        let cmpPattern = #"^([a-zA-Z0-9_.]+)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$"#
        if let regex = try? NSRegularExpression(pattern: cmpPattern),
           let m = regex.firstMatch(in: cleaned, range: NSRange(location: 0, length: (cleaned as NSString).length)) {
            let ns = cleaned as NSString
            let lhsPath = ns.substring(with: m.range(at: 1))
            let op = ns.substring(with: m.range(at: 2))
            let rhsRaw = ns.substring(with: m.range(at: 3))
            let lhs = resolvePath(context, path: lhsPath)
            let rhs = parseParamValue(rhsRaw)
            switch op {
            case "===", "==":
                return areEqual(lhs, rhs)
            case "!==", "!=":
                return !areEqual(lhs, rhs)
            case ">":
                return (asDouble(lhs) ?? 0) > (asDouble(rhs) ?? 0)
            case "<":
                return (asDouble(lhs) ?? 0) < (asDouble(rhs) ?? 0)
            case ">=":
                return (asDouble(lhs) ?? 0) >= (asDouble(rhs) ?? 0)
            case "<=":
                return (asDouble(lhs) ?? 0) <= (asDouble(rhs) ?? 0)
            default:
                break
            }
        }

        if cleaned.range(of: #"^[a-zA-Z0-9_.]+$"#, options: .regularExpression) != nil {
            return isTruthy(resolvePath(context, path: cleaned))
        }

        for (k, v) in context {
            if cleaned.contains(k) {
                if let b = v as? Bool, !b { return false }
                if v is NSNull { return false }
                if let s = v as? String, s.isEmpty { return false }
            }
        }
        return true
    }

    public static func simulate(
        nodes: [LogicFlowNode],
        edges: [LogicFlowEdge],
        startNodeId: String,
        inputs: [String: Any]?
    ) -> SimulatedTraceResult {
        let nodeMap = Dictionary(uniqueKeysWithValues: nodes.map { ($0.id, $0) })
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

            switch node.role {
            case .trigger:
                deltaSummary = "Initialized \(inputs.count) input(s)"
            case .decision:
                let cond = node.conditionExpr ?? (node.detail.isEmpty ? node.label : node.detail)
                let result = evaluateCondition(cond, context: currentState)
                branchTaken = result ? "yes" : "no"
                outputState["_lastBranch"] = "\(cond) => \(result)"
                deltaSummary = "Evaluated (\(cond)) -> \(result ? "YES" : "NO")"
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
                branchTaken: branchTaken
            )

            let outgoing = edges.filter { $0.from == cid }
            if outgoing.isEmpty { break }

            var chosen: LogicFlowEdge?
            if node.role == .decision, let branch = branchTaken {
                if branch == "yes" {
                    chosen = outgoing.first(where: {
                        $0.kind == "branch_true" || $0.kind == "error" ||
                        $0.label?.lowercased() == "yes" || $0.label?.lowercased() == "true"
                    }) ?? outgoing.first
                } else {
                    chosen = outgoing.first(where: {
                        $0.kind == "branch_false" ||
                        $0.label?.lowercased() == "no" || $0.label?.lowercased() == "false"
                    }) ?? outgoing.last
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

    private static func resolvePath(_ ctx: [String: Any], path: String) -> Any? {
        let parts = path.split(separator: ".").map(String.init)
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
}
