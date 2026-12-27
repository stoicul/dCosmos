export interface JourneyInputNode {
  id: string;
  label: string;
  subtitle: string;
  role: string;
  zone?: string;
  zoneLabel?: string;
  repoPath?: string;
  scopePath?: string | null;
  drillTarget?: string | null;
  conditionExpr?: string | null;
  transformHint?: string | null;
  bindings?: string[];
  filePath?: string | null;
  lineStart?: number | null;
  diffState?: "added" | "modified" | "removed";
  diffAdded?: number;
  diffRemoved?: number;
  diffPatch?: string;
  diffAttribution?: string;
}

export interface JourneyInputEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: string;
}

export interface JourneyStep {
  index: number;
  nodeId: string;
  label: string;
  subtitle: string;
  role: string;
  zone?: string;
  zoneLabel?: string;
  viaEdgeId?: string;
  viaEdgeLabel?: string;
  caption: string;
  /** All unvisited outgoing choices from this node (for interactive branch selection). */
  branchOptions: Array<{ edgeId: string; targetId: string; targetLabel: string; edgeLabel?: string }>;
  repoPath?: string;
  scopePath?: string | null;
  drillTarget?: string | null;
}

export interface RequestJourney {
  startNodeId: string;
  startLabel: string;
  steps: JourneyStep[];
  edgeIds: Set<string>;
  nodeIds: Set<string>;
}

/**
 * Picks good starting nodes for an End-to-End Request Journey:
 * prioritizes clients, triggers, and nodes with no incoming edges that flow downstream.
 */
export function inferJourneyEntryNodes(
  nodes: JourneyInputNode[],
  edges: JourneyInputEdge[]
): JourneyInputNode[] {
  const outCount = new Map<string, number>();
  const inCount = new Map<string, number>();
  for (const e of edges) {
    outCount.set(e.from, (outCount.get(e.from) ?? 0) + 1);
    inCount.set(e.to, (inCount.get(e.to) ?? 0) + 1);
  }

  const score = (n: JourneyInputNode): number => {
    const out = outCount.get(n.id) ?? 0;
    const inc = inCount.get(n.id) ?? 0;
    if (out === 0) return -1;
    let s = out;
    if (n.role === "client" || n.role === "trigger") s += 100;
    if (inc === 0) s += 50;
    if (n.role === "service" || n.role === "cli") s += 10;
    return s;
  };

  return nodes
    .filter((n) => (outCount.get(n.id) ?? 0) > 0)
    .sort((a, b) => score(b) - score(a) || a.label.localeCompare(b.label));
}

function describeHop(
  node: JourneyInputNode,
  viaEdgeLabel: string | undefined,
  isStart: boolean
): string {
  const where = node.zoneLabel ? ` (${node.zoneLabel})` : "";
  if (isStart) {
    return `Starts at ${node.label}${where}${node.subtitle ? ` — ${node.subtitle}` : ""}.`;
  }
  const verb =
    node.role === "database" || node.role === "io"
      ? "Reads/writes data at"
      : node.role === "queue"
      ? "Enqueues/delivers via"
      : node.role === "docs"
      ? "Updates/reads"
      : node.role === "cli"
      ? "Invokes tool"
      : node.role === "error"
      ? "Fails with"
      : "Flows into";
  const via = viaEdgeLabel ? ` via “${viaEdgeLabel}”` : "";
  return `${verb} ${node.label}${where}${via}.`;
}

function edgePriority(
  edge: JourneyInputEdge,
  target: JourneyInputNode | undefined,
  outDegree: Map<string, number>
): number {
  let score = 0;
  const lbl = (edge.label ?? "").toLowerCase();
  const tLbl = (target?.label ?? "").toLowerCase();
  if (edge.kind === "error" || target?.role === "error") score -= 60;
  if (edge.kind === "branch_true" || edge.kind === "http" || edge.kind === "ipc") score += 20;
  if (/\b(?:http|https|rest|api|fetch|get|post|put|patch|delete|request|grpc|graphql|ipc|rpc)\b/.test(lbl)) {
    score += 24;
  }
  // Avoid dead-end early returns hijacking the default happy path.
  if (target?.role === "output" && (outDegree.get(target.id) ?? 0) === 0 && lbl === "yes") {
    score -= 35;
  }
  if (target && (outDegree.get(target.id) ?? 0) > 0) score += 8;
  if (edge.label) score += 5;
  if (target?.repoPath) score += 18;
  if (target?.role === "service" || target?.role === "cli") score += 10;
  if (/\b(?:backend|api|server|gateway|worker|service)\b/.test(tLbl)) score += 12;
  if (target?.role === "database" || target?.role === "io") score += 8;
  if (target?.role === "queue") score += 6;
  if (target?.role === "docs") score -= 12;
  return score;
}

/**
 * Computes fork choices (`forkNodeId -> edgeId`) along a cycle-safe path from
 * `startNodeId` maximizing coverage of `targetNodeIds` (e.g. modified code steps).
 */
export function solveBranchesToTargets(
  nodes: JourneyInputNode[],
  edges: JourneyInputEdge[],
  startNodeId: string,
  targetNodeIds: string[]
): Record<string, string> {
  const choices: Record<string, string> = {};
  if (targetNodeIds.length === 0) return choices;
  const targets = new Set(targetNodeIds);
  const validNodes = new Set(nodes.map((n) => n.id));
  const outMap = new Map<string, JourneyInputEdge[]>();
  for (const e of edges) {
    if (!validNodes.has(e.from) || !validNodes.has(e.to)) continue;
    const list = outMap.get(e.from) ?? [];
    list.push(e);
    outMap.set(e.from, list);
  }

  let bestScore = 0;
  let bestPath: Array<{ from: string; edgeId: string }> = [];
  let budget = 800;

  const dfs = (
    cur: string,
    visited: Set<string>,
    path: Array<{ from: string; edgeId: string }>,
    score: number
  ) => {
    if (budget <= 0) return;
    budget--;
    const nextScore = score + (targets.has(cur) ? 1 : 0);
    if (
      nextScore > bestScore ||
      (nextScore === bestScore && nextScore > 0 && path.length < bestPath.length)
    ) {
      bestScore = nextScore;
      bestPath = [...path];
    }
    for (const e of outMap.get(cur) ?? []) {
      if (visited.has(e.to)) continue;
      visited.add(e.to);
      path.push({ from: cur, edgeId: e.id });
      dfs(e.to, visited, path, nextScore);
      path.pop();
      visited.delete(e.to);
    }
  };

  dfs(startNodeId, new Set([startNodeId]), [], 0);
  for (const step of bestPath) {
    if ((outMap.get(step.from)?.length ?? 0) > 1) {
      choices[step.from] = step.edgeId;
    }
  }
  return choices;
}

export interface DeepJourneyRecord {
  key: string;
  depth: "L0" | "L1" | "L2";
  label: string;
  nodeId: string;
  caption: string;
  repoPath?: string;
  elementName?: string;
  scopePath?: string | null;
  handlerId?: string;
  handlerLabel?: string;
}

/** Picks the best entrypoint handler inside ElementInternals (prefers HTTP/API/email/queue/IPC). */
export function pickPrimaryHandler<
  T extends { id: string; name: string; kind?: string; summary?: string }
>(handlers: T[]): T | null {
  if (handlers.length === 0) return null;
  const score = (h: T): number => {
    const k = `${h.kind ?? ""} ${h.name} ${h.summary ?? ""}`.toLowerCase();
    let s = 0;
    if (/\b(?:http|fetch|route|endpoint|post|get|put|delete|api)\b/.test(k)) s += 30;
    if (/\b(?:email|queue|cron|ipc|command|handler)\b/.test(k)) s += 20;
    if (/\b(?:auth|login|create|sync|process|handle|main)\b/.test(k)) s += 10;
    return s;
  };
  return [...handlers].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))[0] ?? null;
}

/**
 * Builds an ordered, cycle-safe downstream Request Journey from `startNodeId`.
 * Walks primary execution edges greedily (up to `maxSteps`) so the timeline
 * reads like a coherent end-to-end request story.
 */
export function buildRequestJourney(
  nodes: JourneyInputNode[],
  edges: JourneyInputEdge[],
  startNodeId: string,
  maxSteps = 14,
  branchChoices?: Record<string, string>
): RequestJourney | null {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const startNode = nodeMap.get(startNodeId);
  if (!startNode) return null;

  const outDegree = new Map<string, number>();
  for (const e of edges) {
    outDegree.set(e.from, (outDegree.get(e.from) ?? 0) + 1);
  }

  const steps: JourneyStep[] = [];
  const edgeIds = new Set<string>();
  const nodeIds = new Set<string>();
  const visited = new Set<string>();

  let cur: JourneyInputNode | undefined = startNode;
  let incomingEdge: JourneyInputEdge | undefined;

  while (cur && !visited.has(cur.id) && steps.length < maxSteps) {
    visited.add(cur.id);
    nodeIds.add(cur.id);
    if (incomingEdge) edgeIds.add(incomingEdge.id);

    const outgoing = edges
      .filter((e) => e.from === cur!.id && !visited.has(e.to) && nodeMap.has(e.to))
      .sort(
        (a, b) =>
          edgePriority(b, nodeMap.get(b.to), outDegree) -
          edgePriority(a, nodeMap.get(a.to), outDegree)
      );

    const branchOptions = outgoing.map((e) => ({
      edgeId: e.id,
      targetId: e.to,
      targetLabel: nodeMap.get(e.to)?.label ?? e.to,
      edgeLabel: e.label,
    }));

    steps.push({
      index: steps.length,
      nodeId: cur.id,
      label: cur.label,
      subtitle: cur.subtitle,
      role: cur.role,
      zone: cur.zone,
      zoneLabel: cur.zoneLabel,
      viaEdgeId: incomingEdge?.id,
      viaEdgeLabel: incomingEdge?.label,
      caption: describeHop(cur, incomingEdge?.label, steps.length === 0),
      branchOptions,
      repoPath: cur.repoPath,
      scopePath: cur.scopePath,
      drillTarget: cur.drillTarget,
    });

    if (outgoing.length === 0) break;
    const preferredEdgeId = branchChoices?.[cur.id];
    incomingEdge = outgoing.find((e) => e.id === preferredEdgeId) ?? outgoing[0];
    cur = nodeMap.get(incomingEdge.to);
  }

  return {
    startNodeId,
    startLabel: startNode.label,
    steps,
    edgeIds,
    nodeIds,
  };
}
