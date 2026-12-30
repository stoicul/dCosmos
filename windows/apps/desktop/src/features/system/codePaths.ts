import type { ImpactedJourneySummary, RepoChangeSummary } from "../../bridge/types";

export interface PathNode {
  id: string;
  label: string;
  role: string;
}

export interface PathEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: string;
}

/** One route from an entry point to where it ends. */
export interface CodePath {
  id: string;
  nodeIds: string[];
  /** `edgeIds[i]` leads from `nodeIds[i]` to `nodeIds[i + 1]`. */
  edgeIds: string[];
  /** The step this path returns to, when it ends in a loop. */
  loopsTo?: string;
}

const isError = (e: PathEdge, roles: Map<string, string>) =>
  e.kind === "error" || roles.get(e.to) === "error";

/** Clients, triggers and anything nothing else calls. */
export function findEntryIds(nodes: PathNode[], edges: PathEdge[]): string[] {
  const hasIncoming = new Set(edges.filter((e) => e.from !== e.to).map((e) => e.to));
  const hasOutgoing = new Set(edges.map((e) => e.from));
  const entries = nodes.filter(
    (n) =>
      hasOutgoing.has(n.id) &&
      (!hasIncoming.has(n.id) || n.role === "trigger" || n.role === "client")
  );
  if (entries.length > 0) return entries.map((n) => n.id);
  const first = nodes.find((n) => hasOutgoing.has(n.id));
  return first ? [first.id] : [];
}

/**
 * Lists the paths a reader needs to see: every connection appears in at least
 * one path, so no branch is hidden, without listing every combination of
 * branches (which doubles with each `if`).
 */
export function listCodePaths(
  nodes: PathNode[],
  edges: PathEdge[],
  opts: { through?: string | null; limit?: number } = {}
): CodePath[] {
  const limit = opts.limit ?? 80;
  const roles = new Map(nodes.map((n) => [n.id, n.role]));
  const out = new Map<string, PathEdge[]>(nodes.map((n) => [n.id, []]));
  const valid = edges.filter((e) => e.from !== e.to && roles.has(e.from) && roles.has(e.to));
  for (const e of valid) out.get(e.from)!.push(e);
  // Normal flow first, failures after it.
  for (const list of out.values()) {
    list.sort((a, b) => Number(isError(a, roles)) - Number(isError(b, roles)));
  }

  const covered = new Set<string>();
  const paths: CodePath[] = [];
  const seen = new Set<string>();

  const extend = (prefix: PathEdge[], start: string): void => {
    const nodeIds = [start, ...prefix.map((e) => e.to)];
    const edgeIds = prefix.map((e) => e.id);
    const visited = new Set(nodeIds);
    let loopsTo: string | undefined;
    for (;;) {
      const choices = out.get(nodeIds[nodeIds.length - 1])!;
      const next =
        choices.find((e) => !covered.has(e.id) && !visited.has(e.to)) ??
        choices.find((e) => !visited.has(e.to));
      if (!next) {
        const loop = choices.find((e) => visited.has(e.to));
        if (loop) {
          loopsTo = loop.to;
          covered.add(loop.id);
        }
        break;
      }
      nodeIds.push(next.to);
      edgeIds.push(next.id);
      visited.add(next.to);
    }
    edgeIds.forEach((id) => covered.add(id));
    if (edgeIds.length === 0) return;
    const id = edgeIds.join(">");
    if (seen.has(id)) return;
    seen.add(id);
    paths.push({ id, nodeIds, edgeIds, ...(loopsTo ? { loopsTo } : {}) });
  };

  const prefixesFrom = (entry: string): Map<string, PathEdge[]> => {
    const reach = new Map<string, PathEdge[]>([[entry, []]]);
    const queue = [entry];
    for (let i = 0; i < queue.length; i++) {
      for (const e of out.get(queue[i])!) {
        if (reach.has(e.to)) continue;
        reach.set(e.to, [...reach.get(queue[i])!, e]);
        queue.push(e.to);
      }
    }
    return reach;
  };

  const walk = (entry: string, prefix: PathEdge[], from: string) => {
    const before = paths.length;
    const onPrefix = new Set([entry, ...prefix.map((e) => e.to)]);
    const reach = prefixesFrom(from);
    extend(prefix, entry);
    for (const [nodeId, lead] of reach) {
      for (const e of out.get(nodeId)!) {
        if (paths.length >= limit) return;
        if (covered.has(e.id)) continue;
        const full = [...prefix, ...lead];
        const visited = new Set([...onPrefix, ...lead.map((l) => l.to)]);
        // The shared lead would repeat a step: this branch cannot be shown from here.
        if (visited.size !== full.length + 1) continue;
        if (visited.has(e.to)) {
          covered.add(e.id);
          const id = [...full, e].map((x) => x.id).join(">");
          paths.push({
            id,
            nodeIds: [entry, ...full.map((x) => x.to)],
            edgeIds: full.map((x) => x.id),
            loopsTo: e.to,
          });
          continue;
        }
        extend([...full, e], entry);
      }
    }
    if (paths.length === before && prefix.length > 0) {
      const id = prefix.map((e) => e.id).join(">");
      if (!seen.has(id)) {
        seen.add(id);
        paths.push({ id, nodeIds: [entry, ...prefix.map((e) => e.to)], edgeIds: prefix.map((e) => e.id) });
      }
    }
  };

  const entries = findEntryIds(nodes, valid);

  if (opts.through) {
    if (!roles.has(opts.through)) return [];
    let reached = false;
    for (const entry of entries) {
      const lead = prefixesFrom(entry).get(opts.through);
      if (!lead) continue;
      reached = true;
      covered.clear();
      walk(entry, lead, opts.through);
    }
    if (!reached) walk(opts.through, [], opts.through);
    return paths.slice(0, limit);
  }

  for (const entry of entries) walk(entry, [], entry);
  // Closed loops that no entry reaches still deserve a path.
  for (const e of valid) {
    if (paths.length >= limit) break;
    if (!covered.has(e.id)) walk(e.from, [], e.from);
  }
  return paths.slice(0, limit);
}

/** The path that visits the most of `targetIds`; the shortest one wins a tie. */
export function bestPathFor(paths: CodePath[], targetIds: Iterable<string>): CodePath | null {
  const targets = new Set(targetIds);
  let best: CodePath | null = null;
  let bestHits = 0;
  for (const p of paths) {
    const hits = p.nodeIds.filter((id) => targets.has(id)).length;
    if (hits > bestHits || (hits > 0 && hits === bestHits && p.nodeIds.length < best!.nodeIds.length)) {
      best = p;
      bestHits = hits;
    }
  }
  return best;
}

/** Everything that runs after the given steps, without the steps themselves. */
export function downstreamOf(seedIds: Iterable<string>, edges: PathEdge[]): Set<string> {
  const seeds = new Set(seedIds);
  const out = new Map<string, string[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  const found = new Set<string>();
  const queue = [...seeds];
  for (let i = 0; i < queue.length; i++) {
    for (const to of out.get(queue[i]) ?? []) {
      if (seeds.has(to) || found.has(to)) continue;
      found.add(to);
      queue.push(to);
    }
  }
  return found;
}

export interface ChangeMark {
  state: "added" | "modified";
  /** Short text on the card, for example `+8 −2` or `3 files`. */
  badge: string;
  /** Full sentence for the details card. */
  detail: string;
  patch?: string;
}

export const normPath = (p: string) =>
  p.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

export const lineDelta = (added: number, removed: number) => `+${added} −${removed}`;

export interface SystemChangeNode {
  id: string;
  repoPath?: string;
  boundPath?: string;
}

/** Folder inside the repository that a `@dcosmos-bind path="repo/folder"` names. */
function boundFolder(node: SystemChangeNode): string {
  if (!node.repoPath || !node.boundPath) return "";
  const repoName = normPath(node.repoPath).split("/").pop()!;
  const bound = normPath(node.boundPath);
  return bound.startsWith(`${repoName}/`) ? bound.slice(repoName.length + 1) : "";
}

/**
 * Marks system cards whose code changed. A card bound to a folder only takes
 * files from that folder; other cards of the repository take the rest. When
 * several cards share a repository, the wording says the match is repo-wide.
 */
export function markSystemChanges(
  nodes: SystemChangeNode[],
  repos: RepoChangeSummary[]
): Map<string, ChangeMark> {
  const marks = new Map<string, ChangeMark>();
  for (const repo of repos) {
    const key = normPath(repo.repoPath);
    const cards = nodes
      .filter((n) => n.repoPath && normPath(n.repoPath) === key)
      .map((n) => ({ id: n.id, folder: boundFolder(n) }));
    if (cards.length === 0) continue;
    const perCard = new Map<string, RepoChangeSummary["files"]>();
    for (const f of repo.files) {
      const path = normPath(f.path);
      const deepest = cards
        .filter((c) => c.folder && (path === c.folder || path.startsWith(`${c.folder}/`)))
        .reduce((max, c) => Math.max(max, c.folder.length), 0);
      for (const c of cards) {
        const owns = deepest > 0 ? c.folder.length === deepest && path.startsWith(c.folder) : !c.folder;
        if (owns) perCard.set(c.id, [...(perCard.get(c.id) ?? []), f]);
      }
    }
    const repoWide = cards.filter((c) => !c.folder).length > 1;
    for (const c of cards) {
      const files = perCard.get(c.id);
      if (!files?.length) continue;
      const count = `${files.length} file${files.length === 1 ? "" : "s"}`;
      const added = files.reduce((a, f) => a + f.added, 0);
      const removed = files.reduce((a, f) => a + f.removed, 0);
      marks.set(c.id, {
        state: "modified",
        badge: !c.folder && repoWide ? `${files.length} in repo` : count,
        detail:
          !c.folder && repoWide
            ? `${count} changed somewhere in this repository (${lineDelta(added, removed)})`
            : `${count} changed here (${lineDelta(added, removed)})`,
      });
    }
  }
  return marks;
}

/** Marks handlers on the internals level. */
export function markHandlerChanges(
  nodes: Array<{ id: string; drillTarget?: string | null }>,
  impacted: ImpactedJourneySummary[],
  repoPath: string
): Map<string, ChangeMark> {
  const marks = new Map<string, ChangeMark>();
  for (const n of nodes) {
    if (!n.drillTarget) continue;
    const hit = impacted.find(
      (i) => i.handlerId === n.drillTarget && normPath(i.repoPath) === normPath(repoPath)
    );
    if (!hit) continue;
    const delta = lineDelta(hit.totalAdded, hit.totalRemoved);
    marks.set(n.id, { state: "modified", badge: delta, detail: describeImpact(hit) });
  }
  return marks;
}

/** Marks the exact steps inside one handler. */
export function markLogicChanges(
  impacted: ImpactedJourneySummary[],
  repoPath: string,
  handlerId: string
): Map<string, ChangeMark> {
  const marks = new Map<string, ChangeMark>();
  for (const i of impacted) {
    if (i.handlerId !== handlerId || normPath(i.repoPath) !== normPath(repoPath)) continue;
    for (const hit of i.modifiedNodes) {
      const viaHelper = hit.attribution === "imported-helper";
      marks.set(hit.nodeId, {
        state: hit.state === "added" ? "added" : "modified",
        badge: lineDelta(hit.addedLines, hit.removedLines),
        detail: viaHelper
          ? `Changed in an imported file: ${i.changedFiles.join(", ")}`
          : hit.state === "added"
          ? "New code in this step"
          : "Edited in this step",
        patch: hit.patchSnippet || undefined,
      });
    }
  }
  return marks;
}

/** True when the function's own lines changed, not only a file it imports. */
export function isDirectImpact(i: ImpactedJourneySummary): boolean {
  return i.changedFiles.some((f) => normPath(f) === normPath(i.filePath));
}

export function describeImpact(i: ImpactedJourneySummary): string {
  return isDirectImpact(i)
    ? `Edited in ${i.filePath}`
    : `Uses changed file ${i.changedFiles.join(", ")}`;
}

/** Changed files that no listed code path accounts for. */
export function filesOffPaths(
  repos: RepoChangeSummary[],
  impacted: ImpactedJourneySummary[]
): Array<{ repoPath: string; path: string; added: number; removed: number }> {
  const onPath = new Set(
    impacted.flatMap((i) => i.changedFiles.map((f) => `${normPath(i.repoPath)}|${normPath(f)}`))
  );
  return repos.flatMap((r) =>
    r.files
      .filter((f) => !onPath.has(`${normPath(r.repoPath)}|${normPath(f.path)}`))
      .map((f) => ({ repoPath: r.repoPath, ...f }))
  );
}

/** `src/api/cart.ts` as `cart.ts · src/api`, so a cut-off line keeps the file name. */
export function fileFirst(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? path : `${path.slice(cut + 1)} · ${path.slice(0, cut)}`;
}
