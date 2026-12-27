export interface SimulatedStepState {
  nodeId: string;
  inputSnapshot: Record<string, unknown>;
  outputSnapshot: Record<string, unknown>;
  deltaSummary: string;
  branchTaken?: string;
}

export interface SimulatedTraceResult {
  order: string[];
  edgeIds: Set<string>;
  nodeSet: Set<string>;
  stepStates: Record<string, SimulatedStepState>;
}

export interface TraceSimNode {
  id: string;
  role: string;
  label: string;
  detail?: string;
  subtitle?: string;
  bindings?: string[];
  conditionExpr?: string | null;
  transformHint?: string | null;
}

export interface TraceSimEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: string;
}

export function parseParamValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function resolvePath(ctx: Record<string, unknown>, path: string): unknown {
  const parts = path.trim().split(".");
  let cur: unknown = ctx;
  for (const p of parts) {
    if (cur && typeof cur === "object" && p in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[p];
    } else {
      return undefined;
    }
  }
  return cur;
}

/**
 * Safely evaluates a simple guard/condition expression against the current data state
 * without using eval() or Function().
 */
export function evaluateCondition(expr: string, ctx: Record<string, unknown>): boolean {
  const cleaned = expr.trim();
  if (!cleaned) return true;

  // Negation: !foo or !foo.bar
  if (cleaned.startsWith("!") && !cleaned.startsWith("!=")) {
    return !evaluateCondition(cleaned.slice(1), ctx);
  }

  // Binary comparison: a === b, a !== b, a == b, a != b, a >= b, a <= b, a > b, a < b
  const cmpMatch = /^([a-zA-Z0-9_.]+)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$/.exec(cleaned);
  if (cmpMatch) {
    const [, lhsPath, op, rhsRaw] = cmpMatch;
    const lhs = resolvePath(ctx, lhsPath);
    const rhs = parseParamValue(rhsRaw);
    switch (op) {
      case "===":
      case "==":
        return lhs === rhs;
      case "!==":
      case "!=":
        return lhs !== rhs;
      case ">":
        return Number(lhs) > Number(rhs);
      case "<":
        return Number(lhs) < Number(rhs);
      case ">=":
        return Number(lhs) >= Number(rhs);
      case "<=":
        return Number(lhs) <= Number(rhs);
    }
  }

  // Direct identifier / property path truthiness
  if (/^[a-zA-Z0-9_.]+$/.test(cleaned)) {
    const val = resolvePath(ctx, cleaned);
    return Boolean(val);
  }

  // Fallback: check if any referenced key in ctx is explicitly false/empty
  for (const [k, v] of Object.entries(ctx)) {
    if (cleaned.includes(k) && (v === false || v === null || v === "")) {
      return false;
    }
  }
  return true;
}

export interface ConditionEvalResult {
  matched: boolean;
  confident: boolean;
  matchedKeys: string[];
}

function resolveFuzzyPath(
  ctx: Record<string, unknown>,
  path: string
): { found: boolean; value: unknown; key?: string } {
  const cleaned = path.trim();
  const exact = resolvePath(ctx, cleaned);
  if (exact !== undefined) {
    return { found: true, value: exact, key: cleaned };
  }
  const parts = cleaned.split(".");
  const leaf = parts[parts.length - 1];
  if (leaf && leaf in ctx) {
    return { found: true, value: ctx[leaf], key: leaf };
  }
  // Search one level inside nested object params (e.g. params.dto = { email: "..." }).
  for (const [topKey, topVal] of Object.entries(ctx)) {
    if (topVal && typeof topVal === "object" && !Array.isArray(topVal)) {
      const obj = topVal as Record<string, unknown>;
      if (leaf && leaf in obj) {
        return { found: true, value: obj[leaf], key: `${topKey}.${leaf}` };
      }
    }
  }
  return { found: false, value: undefined };
}

/**
 * Confidence-aware condition evaluator supporting `&&`, `||`, `!`, comparisons,
 * `.length`, exact dotted paths, and fuzzy suffix matching against sample inputs.
 * When `confident` is false, callers should NOT falsely branch into an error guard.
 */
export function evaluateConditionWithConfidence(
  expr: string,
  ctx: Record<string, unknown>
): ConditionEvalResult {
  const cleaned = expr.trim();
  if (!cleaned) return { matched: true, confident: false, matchedKeys: [] };

  if (cleaned.includes("||")) {
    const parts = cleaned.split("||").map((p) => evaluateConditionWithConfidence(p, ctx));
    const confident = parts.some((p) => p.confident);
    return {
      matched: parts.some((p) => p.confident && p.matched) || (!confident && parts.some((p) => p.matched)),
      confident,
      matchedKeys: parts.flatMap((p) => p.matchedKeys),
    };
  }
  if (cleaned.includes("&&")) {
    const parts = cleaned.split("&&").map((p) => evaluateConditionWithConfidence(p, ctx));
    const confident = parts.some((p) => p.confident);
    return {
      matched: parts.every((p) => p.matched),
      confident,
      matchedKeys: parts.flatMap((p) => p.matchedKeys),
    };
  }

  if (cleaned.startsWith("!") && !cleaned.startsWith("!=")) {
    const inner = evaluateConditionWithConfidence(cleaned.slice(1), ctx);
    return {
      matched: inner.confident ? !inner.matched : false,
      confident: inner.confident,
      matchedKeys: inner.matchedKeys,
    };
  }

  const cmpMatch = /^([a-zA-Z0-9_.]+)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$/.exec(cleaned);
  if (cmpMatch) {
    const [, lhsPath, op, rhsRaw] = cmpMatch;
    let resolved = resolveFuzzyPath(ctx, lhsPath);
    if (!resolved.found && lhsPath.endsWith(".length")) {
      const base = resolveFuzzyPath(ctx, lhsPath.slice(0, -".length".length));
      if (base.found) {
        const len =
          typeof base.value === "string" || Array.isArray(base.value) ? base.value.length : 0;
        resolved = { found: true, value: len, key: lhsPath };
      }
    }
    if (!resolved.found) {
      return { matched: false, confident: false, matchedKeys: [] };
    }
    const lhs = resolved.value;
    const rhs = parseParamValue(rhsRaw);
    let ok = false;
    switch (op) {
      case "===":
      case "==":
        ok = lhs === rhs;
        break;
      case "!==":
      case "!=":
        ok = lhs !== rhs;
        break;
      case ">":
        ok = Number(lhs) > Number(rhs);
        break;
      case "<":
        ok = Number(lhs) < Number(rhs);
        break;
      case ">=":
        ok = Number(lhs) >= Number(rhs);
        break;
      case "<=":
        ok = Number(lhs) <= Number(rhs);
        break;
    }
    return { matched: ok, confident: true, matchedKeys: resolved.key ? [resolved.key] : [] };
  }

  if (/^[a-zA-Z0-9_.]+$/.test(cleaned)) {
    const res = resolveFuzzyPath(ctx, cleaned);
    if (!res.found) {
      return { matched: false, confident: false, matchedKeys: [] };
    }
    return {
      matched: Boolean(res.value),
      confident: true,
      matchedKeys: res.key ? [res.key] : [],
    };
  }

  for (const [k, v] of Object.entries(ctx)) {
    if (cleaned.includes(k)) {
      return {
        matched: !(v === false || v === null || v === ""),
        confident: true,
        matchedKeys: [k],
      };
    }
  }
  return { matched: false, confident: false, matchedKeys: [] };
}

function cloneObj(obj: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(obj)) as Record<string, unknown>;
}

/**
 * Simulates execution downstream from `startNodeId` using populated `inputs`,
 * choosing concrete decision branches and tracking data transformations at each step.
 */
export function simulateLogicTrace(
  nodes: TraceSimNode[],
  edges: TraceSimEdge[],
  startNodeId: string,
  inputs: Record<string, unknown> | null
): SimulatedTraceResult {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const order: string[] = [];
  const edgeIds = new Set<string>();
  const nodeSet = new Set<string>();
  const stepStates: Record<string, SimulatedStepState> = {};

  if (!inputs) {
    // Plain structural BFS trace (no input filtering)
    const visited = new Set<string>([startNodeId]);
    const queue = [startNodeId];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      order.push(cur);
      nodeSet.add(cur);
      for (const e of edges) {
        if (e.from === cur) {
          edgeIds.add(e.id);
          if (!visited.has(e.to)) {
            visited.add(e.to);
            queue.push(e.to);
          }
        }
      }
    }
    return { order, edgeIds, nodeSet, stepStates };
  }

  let currentState = cloneObj(inputs);
  const visited = new Set<string>();
  let curId: string | null = startNodeId;
  let guard = 0;

  while (curId && !visited.has(curId) && guard < 60) {
    guard++;
    visited.add(curId);
    order.push(curId);
    nodeSet.add(curId);

    const node = nodeMap.get(curId);
    if (!node) break;

    const inputSnapshot = cloneObj(currentState);
    const outputSnapshot = cloneObj(currentState);
    let deltaSummary = "Passed state downstream";
    let branchTaken: string | undefined;

    if (node.role === "trigger") {
      deltaSummary = `Initialized ${Object.keys(inputs).length} input(s)`;
    } else if (node.role === "decision") {
      const cond = node.conditionExpr || node.detail || node.subtitle || node.label;
      const result = evaluateCondition(cond, currentState);
      branchTaken = result ? "yes" : "no";
      outputSnapshot._lastBranch = `${cond} => ${result}`;
      deltaSummary = `Evaluated (${cond}) → ${result ? "YES" : "NO"}`;
    } else if (node.role === "error") {
      outputSnapshot._status = "error";
      outputSnapshot._error = node.label;
      deltaSummary = `Halted with ${node.label}`;
    } else if (node.role === "output") {
      outputSnapshot._status = "completed";
      outputSnapshot._output = node.label;
      deltaSummary = `Produced ${node.label}`;
    } else {
      // Step or I/O: apply transform hint or binding update
      const hint = node.transformHint || node.detail || node.subtitle || node.label;
      const assignMatch = /^([a-zA-Z0-9_]+)\s*=\s*(.+)$/.exec(hint);
      if (assignMatch) {
        const [, targetVar, expr] = assignMatch;
        const existing = outputSnapshot[targetVar];
        if (existing === undefined) {
          outputSnapshot[targetVar] = node.role === "io" ? `[${node.label}]` : `[computed: ${expr}]`;
          deltaSummary = `${targetVar}: undefined → ${JSON.stringify(outputSnapshot[targetVar])}`;
        } else {
          deltaSummary = `${targetVar} = ${JSON.stringify(existing)} (${expr})`;
        }
      } else {
        const tag = node.bindings?.[0] || node.label;
        outputSnapshot._lastOp = tag;
        deltaSummary = `${node.label} executed`;
      }
    }

    currentState = outputSnapshot;
    stepStates[curId] = {
      nodeId: curId,
      inputSnapshot,
      outputSnapshot,
      deltaSummary,
      branchTaken,
    };

    const outgoing = edges.filter((e) => e.from === curId);
    if (outgoing.length === 0) break;

    let chosen: TraceSimEdge | undefined;
    if (node.role === "decision" && branchTaken) {
      if (branchTaken === "yes") {
        chosen =
          outgoing.find(
            (e) =>
              e.kind === "branch_true" ||
              e.kind === "error" ||
              e.label?.toLowerCase() === "yes" ||
              e.label?.toLowerCase() === "true"
          ) ?? outgoing[0];
      } else {
        chosen =
          outgoing.find(
            (e) =>
              e.kind === "branch_false" ||
              e.label?.toLowerCase() === "no" ||
              e.label?.toLowerCase() === "false"
          ) ?? outgoing[outgoing.length - 1];
      }
    } else {
      // Prefer non-error main flow when tracing normally
      chosen = outgoing.find((e) => e.kind !== "error") ?? outgoing[0];
    }

    if (!chosen) break;
    edgeIds.add(chosen.id);
    curId = chosen.to;
  }

  return { order, edgeIds, nodeSet, stepStates };
}
