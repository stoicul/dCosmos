/** Turns the calls, imports and tables found in code into a map of how data moves between projects. */
import type { DataFlow, SystemInventory } from "../../bridge/types";
import { normPath } from "./codePaths";

export const COLUMN_TITLES = ["Screens", "Shared code", "API", "Data & services"] as const;

export interface FlowNode {
  id: string;
  kind: "area" | "store" | "more";
  name: string;
  /** Index in `DataFlow.projects`; -1 for stores. */
  project: number;
  column: 0 | 1 | 2 | 3;
  files: number[];
  endpoints: number;
  /** Calls that go in or out. */
  weight: number;
  /** Tables of a store, or the names inside a "more" node. */
  items: string[];
}

export interface FlowLink {
  id: string;
  from: string;
  to: string;
  /** "package": uses a package that projects share. It matters for a change, but no data moves over it. */
  kind: "call" | "data" | "uses" | "package";
  count: number;
}

export interface FlowModel {
  flow: DataFlow;
  nodes: FlowNode[];
  links: FlowLink[];
  nodeOfFile: Map<number, string>;
  /** Endpoints that nothing in the workspace calls. */
  uncalled: number;
}

const isClientKind = (kind: string) => ["web", "mobile", "desktop", "cli"].includes(kind);

export function buildFlowModel(flow: DataFlow, inventory: SystemInventory | null): FlowModel {
  const areaOf = (file: number) => flow.files[file].area;
  const projectOf = (area: number) => flow.areas[area].project;
  const links = new Map<string, FlowLink>();
  const link = (from: string, to: string, kind: FlowLink["kind"], count = 1) => {
    if (from === to) return;
    const id = `${from}>${to}`;
    const l = links.get(id);
    if (l) l.count += count;
    else links.set(id, { id, from, to, kind, count });
  };
  const areaId = (a: number) => `a${a}`;

  const endpoints = new Map<number, number>();
  for (const e of flow.endpoints) endpoints.set(areaOf(e.file), (endpoints.get(areaOf(e.file)) ?? 0) + 1);
  const callers = new Set<number>();
  for (const c of flow.calls) {
    const from = areaOf(c.file);
    const to = areaOf(flow.endpoints[c.endpoint].file);
    if (from === to) continue;
    callers.add(from);
    link(areaId(from), areaId(to), "call");
  }

  // Screens that only reach the API through code they share.
  const importers = new Map<number, Set<number>>();
  for (const [a, b] of flow.imports) {
    const [from, to] = [areaOf(a), areaOf(b)];
    const project = projectOf(from);
    if (from === to || project !== projectOf(to) || !isClientKind(flow.projects[project].kind)) continue;
    if (!callers.has(to) && !endpoints.has(to)) continue;
    if (!importers.has(to)) importers.set(to, new Set());
    importers.get(to)!.add(from);
  }
  const shared = new Set<number>();
  for (const [to, from] of importers) {
    if (endpoints.has(to) || from.size >= 3) shared.add(to);
    for (const f of from) if (!callers.has(f) && !endpoints.has(f)) link(areaId(f), areaId(to), "uses");
  }

  const packages = new Set<number>();
  for (const [a, b] of flow.imports) {
    const [from, to] = [areaOf(a), areaOf(b)];
    if (projectOf(from) === projectOf(to) || flow.projects[projectOf(to)].kind !== "library") continue;
    packages.add(to);
    link(areaId(from), areaId(to), "package");
  }

  const stores = new Map<string, FlowNode>();
  const store = (id: string, name: string) => {
    if (!stores.has(id)) {
      stores.set(id, { id, kind: "store", name, project: -1, column: 3, files: [], endpoints: 0, weight: 0, items: [] });
    }
    return stores.get(id)!;
  };
  const components = (inventory?.components ?? []).filter((c) => c.kind !== "ci" && c.kind !== "secrets");
  const fileByPath = new Map(flow.files.map((f, i) => [normPath(f.path), i]));
  for (const c of components) {
    const areas = new Set(
      c.evidence.flatMap((e) => {
        const file = fileByPath.get(normPath(`${e.repoPath}/${e.file}`));
        return file === undefined ? [] : [areaOf(file)];
      })
    );
    for (const a of areas) {
      store(`s:${c.id}`, c.name);
      link(areaId(a), `s:${c.id}`, "data");
    }
  }
  for (const u of flow.tableUses) {
    const table = flow.tables[u.table];
    const owner = components.find((c) => c.items.includes(table));
    const s = owner ? store(`s:${owner.id}`, owner.name) : store("s:tables", "Database tables");
    if (!s.items.includes(table)) s.items.push(table);
    link(areaId(areaOf(u.file)), s.id, "data");
  }

  const filesOf = new Map<number, number[]>();
  flow.files.forEach((f, i) => (filesOf.get(f.area) ?? filesOf.set(f.area, []).get(f.area)!).push(i));
  const weight = new Map<string, number>();
  for (const l of links.values()) {
    if (l.kind === "package") continue;
    const w = l.kind === "uses" ? 0.25 : l.count;
    weight.set(l.from, (weight.get(l.from) ?? 0) + w);
    weight.set(l.to, (weight.get(l.to) ?? 0) + w);
  }
  const nodes: FlowNode[] = [];
  flow.areas.forEach((a, i) => {
    const id = areaId(i);
    if (!weight.has(id) && !endpoints.has(i) && !packages.has(i)) return;
    const isClient = isClientKind(flow.projects[a.project].kind);
    // The shell of a desktop app answers its window like a server.
    const isShell = isClient && endpoints.has(i) && !callers.has(i);
    nodes.push({
      id,
      kind: "area",
      name: a.name,
      project: a.project,
      column: packages.has(i) && !endpoints.has(i) ? 1 : !isClient || (isShell && flow.projects[a.project].kind === "desktop") ? 2 : endpoints.has(i) || shared.has(i) ? 1 : 0,
      files: filesOf.get(i) ?? [],
      endpoints: endpoints.get(i) ?? 0,
      weight: weight.get(id) ?? 0,
      items: [],
    });
  });
  for (const s of stores.values()) nodes.push({ ...s, weight: weight.get(s.id) ?? 0 });

  const nodeOfFile = new Map<number, string>();
  for (const n of nodes) for (const f of n.files) nodeOfFile.set(f, n.id);
  const isShown = new Set(nodes.map((n) => n.id));
  const called = new Set(flow.calls.map((c) => c.endpoint));
  return { flow, nodes, links: [...links.values()].filter((l) => isShown.has(l.from) && isShown.has(l.to)), nodeOfFile, uncalled: flow.endpoints.length - called.size };
}

// --- Following the data --------------------------------------------------------------------------

export interface Reach {
  /** Steps from the selected node: negative towards the start of the data, positive towards the end. */
  nodes: Map<string, number>;
  links: Set<string>;
}

/** Everything that data passes on its way to a node and from it. */
export function traceNode(links: FlowLink[], id: string): Reach {
  const nodes = new Map([[id, 0]]);
  const used = new Set<string>();
  for (const dir of [-1, 1]) {
    let front = [id];
    for (let step = 1; front.length > 0; step++) {
      const next: string[] = [];
      for (const l of links) {
        const [near, far] = dir < 0 ? [l.to, l.from] : [l.from, l.to];
        if (!front.includes(near) || l.kind === "package") continue;
        used.add(l.id);
        if (!nodes.has(far)) {
          nodes.set(far, dir * step);
          next.push(far);
        }
      }
      front = next;
    }
  }
  return { nodes, links: used };
}

// --- Impact of a change --------------------------------------------------------------------------

export interface FileImpact {
  /** 0 for a changed file. */
  distance: number;
  /** The affected file this one depends on. */
  via: number | null;
  how: "changed" | "imports" | "calls" | "reads";
  /** Index in `DataFlow.calls` or `tableUses`. */
  ref: number | null;
}

/** Follows a change to everything that depends on it: importing files, callers in any project, readers of a table. */
export function rippleFrom(flow: DataFlow, changed: number[]): Map<number, FileImpact> {
  const importers = new Map<number, number[]>();
  for (const [from, to] of flow.imports) (importers.get(to) ?? importers.set(to, []).get(to)!).push(from);
  const callsTo = new Map<number, number[]>();
  flow.calls.forEach((c, i) => {
    const f = flow.endpoints[c.endpoint].file;
    (callsTo.get(f) ?? callsTo.set(f, []).get(f)!).push(i);
  });
  const projectOf = (file: number) => flow.areas[flow.files[file].area].project;

  const out = new Map<number, FileImpact>(changed.map((f) => [f, { distance: 0, via: null, how: "changed", ref: null }]));
  const queue = [...out.keys()];
  for (let i = 0; i < queue.length; i++) {
    const file = queue[i];
    const { distance } = out.get(file)!;
    const reach = (to: number, how: FileImpact["how"], ref: number | null) => {
      if (out.has(to)) return;
      out.set(to, { distance: distance + 1, via: file, how, ref });
      queue.push(to);
    };
    for (const c of callsTo.get(file) ?? []) reach(flow.calls[c].file, "calls", c);
    for (const f of importers.get(file) ?? []) reach(f, "imports", null);
    if (distance === 0) {
      // Projects that share a table depend on each other without a call.
      const written = new Set(flow.tableUses.filter((u) => u.file === file && u.writes).map((u) => u.table));
      flow.tableUses.forEach((u, j) => {
        if (written.has(u.table) && !u.writes && projectOf(u.file) !== projectOf(file)) reach(u.file, "reads", j);
      });
    }
  }
  return out;
}

export function changedFileIndexes(flow: DataFlow, changes: Array<{ repoPath: string; files: Array<{ path: string }> }>) {
  const byPath = new Map(flow.files.map((f, i) => [normPath(f.path), i]));
  const found = new Set<number>();
  let unknown = 0;
  for (const r of changes) {
    for (const f of r.files) {
      const i = byPath.get(normPath(`${r.repoPath}/${f.path}`));
      if (i === undefined) unknown++;
      else found.add(i);
    }
  }
  return { files: [...found], unknown };
}

export interface ImpactSummary {
  /** Smallest distance per node. */
  nodes: Map<string, number>;
  links: Set<string>;
  /** Areas that are affected, nearest first, with the file that shows why. */
  areas: Array<{ area: number; nodeId: string | null; file: number; impact: FileImpact; changed: number }>;
  /** Endpoints in affected files that another part of the workspace calls. */
  calls: number[];
}

export function summarizeImpact(model: FlowModel, impact: Map<number, FileImpact>): ImpactSummary {
  const { flow } = model;
  const byArea = new Map<number, ImpactSummary["areas"][number]>();
  for (const [file, i] of impact) {
    const area = flow.files[file].area;
    const known = byArea.get(area) ?? { area, nodeId: model.nodeOfFile.get(file) ?? null, file, impact: i, changed: 0 };
    byArea.set(area, known);
    if (i.distance === 0) known.changed++;
    if (i.distance < known.impact.distance) Object.assign(known, { file, impact: i });
  }
  const areas = [...byArea.values()].sort((a, b) => a.impact.distance - b.impact.distance || b.changed - a.changed);
  const nodes = new Map(areas.flatMap((a) => (a.nodeId ? [[a.nodeId, a.impact.distance] as const] : [])));
  const calls = flow.calls.flatMap((c, i) => (impact.has(flow.endpoints[c.endpoint].file) && impact.has(c.file) ? [i] : []));
  const pairs = new Set(calls.map((i) => {
    const c = flow.calls[i];
    return `${model.nodeOfFile.get(c.file)}>${model.nodeOfFile.get(flow.endpoints[c.endpoint].file)}`;
  }));
  const links = new Set(
    model.links.filter((l) => pairs.has(l.id) || (l.kind !== "call" && l.kind !== "data" && nodes.has(l.from) && nodes.has(l.to))).map((l) => l.id)
  );
  return { nodes, links, areas, calls };
}

/** The changed files by area, with how many other areas each of them can reach, widest first. */
export function reachOfChanges(flow: DataFlow, changed: number[]) {
  const byArea = new Map<number, number[]>();
  for (const f of changed) (byArea.get(flow.files[f].area) ?? byArea.set(flow.files[f].area, []).get(flow.files[f].area)!).push(f);
  return [...byArea]
    .map(([area, files]) => {
      const areas = new Set([...rippleFrom(flow, files).keys()].map((f) => flow.files[f].area));
      return { area, files, reach: areas.size - 1 };
    })
    .sort((a, b) => b.reach - a.reach);
}

/** Moves a highlight to the nodes that stand for merged ones. */
export function highlightShown<T extends { nodes: Map<string, number>; links: Set<string> }>(h: T, links: FlowLink[], shownAs: Map<string, string>): T {
  const nodes = new Map<string, number>();
  for (const [id, step] of h.nodes) {
    const to = shownAs.get(id);
    if (!to) continue;
    const known = nodes.get(to);
    if (known === undefined || Math.abs(step) < Math.abs(known)) nodes.set(to, step);
  }
  const lit = links.filter((l) => h.links.has(l.id)).map((l) => `${shownAs.get(l.from)}>${shownAs.get(l.to)}`);
  return { ...h, nodes, links: new Set(lit) };
}

// --- Merging small nodes -------------------------------------------------------------------------


export interface FlowPicture {
  nodes: FlowNode[];
  links: FlowLink[];
  /** Shown node of every node, also of the merged ones. */
  shownAs: Map<string, string>;
}

/** Merges the least connected nodes of each project, except the ones in `keep` and in expanded groups. */
export function mergeSmall(model: FlowModel, keep: ReadonlySet<string>, expanded: ReadonlySet<string>, maxPerGroup = 10): FlowPicture {
  const groups = new Map<string, FlowNode[]>();
  for (const n of model.nodes) {
    const key = `${n.column}:${n.project}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(n);
  }
  const nodes: FlowNode[] = [];
  const shownAs = new Map<string, string>();
  for (const [key, all] of groups) {
    all.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
    const id = `more:${key}`;
    const linked = all.filter((n) => n.weight > 0);
    const limit = linked.length > maxPerGroup + 1 ? maxPerGroup : linked.length;
    const small = expanded.has(id) ? [] : all.filter((n, i) => (n.weight === 0 || i >= limit) && !keep.has(n.id));
    const merged = small.length > 1 ? small : [];
    for (const n of all) {
      if (merged.includes(n)) shownAs.set(n.id, id);
      else {
        shownAs.set(n.id, n.id);
        nodes.push(n);
      }
    }
    if (merged.length > 0) {
      nodes.push({
        ...merged[0],
        id,
        kind: "more",
        name: `${merged.length} more`,
        files: merged.flatMap((n) => n.files),
        endpoints: merged.reduce((s, n) => s + n.endpoints, 0),
        weight: merged.reduce((s, n) => s + n.weight, 0),
        items: merged.map((n) => n.name),
      });
    }
  }
  const links = new Map<string, FlowLink>();
  for (const l of model.links) {
    const [from, to] = [shownAs.get(l.from)!, shownAs.get(l.to)!];
    if (from === to) continue;
    const id = `${from}>${to}`;
    const known = links.get(id);
    if (known) known.count += l.count;
    else links.set(id, { ...l, id, from, to });
  }
  return { nodes, links: [...links.values()], shownAs };
}

// --- Layouts -------------------------------------------------------------------------------------

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FlowGroup extends Box {
  id: string;
  label: string;
  project: number;
  column: number;
}

const groupLabel = (model: FlowModel, project: number) => (project < 0 ? "Databases and services" : model.flow.projects[project].name);

/** Nodes of one project in one column, ordered so that linked nodes face each other. */
function orderGroups(nodes: FlowNode[], links: FlowLink[]) {
  const columns = [0, 1, 2, 3].map((c) => {
    const groups = new Map<number, FlowNode[]>();
    for (const n of nodes) if (n.column === c) (groups.get(n.project) ?? groups.set(n.project, []).get(n.project)!).push(n);
    const size = (g: FlowNode[]) => g.reduce((s, n) => s + n.weight, 0);
    return [...groups.values()].sort((a, b) => size(b) - size(a));
  });
  const near = new Map<string, Array<[string, number]>>();
  for (const l of links) {
    for (const [a, b] of [[l.from, l.to], [l.to, l.from]]) (near.get(a) ?? near.set(a, []).get(a)!).push([b, l.count]);
  }
  const place = new Map<string, number>();
  const number = () => {
    for (const col of columns) {
      const flat = col.flat();
      flat.forEach((n, i) => place.set(n.id, (i + 0.5) / flat.length));
    }
  };
  number();
  const pull = (n: FlowNode) => {
    if (n.kind === "more") return 2;
    const ns = near.get(n.id) ?? [];
    const total = ns.reduce((s, [, w]) => s + w, 0);
    return total ? ns.reduce((s, [id, w]) => s + place.get(id)! * w, 0) / total : 1;
  };
  for (let pass = 0; pass < 8; pass++) {
    for (const col of pass % 2 ? [...columns].reverse() : columns) {
      for (const g of col) {
        const at = new Map(g.map((n) => [n.id, pull(n)]));
        g.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
      }
      const at = new Map(col.map((g) => [g, g.reduce((s, n) => s + Math.min(1, pull(n)), 0) / g.length]));
      col.sort((a, b) => at.get(a)! - at.get(b)!);
      number();
    }
  }
  return columns;
}

export interface Ribbon {
  link: FlowLink;
  /** Center of each end, and the thickness. */
  y0: number;
  y1: number;
  x0: number;
  x1: number;
  size: number;
}

export interface RiverLayout {
  w: number;
  h: number;
  boxes: Map<string, Box>;
  groups: FlowGroup[];
  ribbons: Ribbon[];
  columns: Array<{ title: string; x: number }>;
}

export const RIVER_NODE_W = 190;
const RIVER_GAP_X = 210;
const ROW_H = 26;
const PER_CALL = 1.3;

/** Columns from screens to data; ribbons are as thick as the number of calls. */
export function layoutRiver(model: FlowModel, nodes: FlowNode[], links: FlowLink[]): RiverLayout {
  const thickness = (l: FlowLink) => (l.kind === "package" ? 0.8 : l.kind === "uses" ? 1.5 : 1.5 + Math.min(60, l.count) * PER_CALL);
  const side = (id: string, end: "from" | "to") => links.filter((l) => l[end] === id).reduce((s, l) => s + thickness(l), 0);
  const height = new Map(nodes.map((n) => [n.id, Math.max(ROW_H, side(n.id, "from") + 6, side(n.id, "to") + 6)]));
  const columns = orderGroups(nodes, links);
  const used = columns.map((c, i) => ({ c, i })).filter(({ c }) => c.length > 0);
  const colHeight = (c: FlowNode[][]) =>
    c.reduce((s, g) => s + 30 + g.reduce((t, n) => t + height.get(n.id)! + 5, 0) + 22, -22);
  const h = Math.max(0, ...used.map(({ c }) => colHeight(c)));
  const boxes = new Map<string, Box>();
  const groups: FlowGroup[] = [];
  used.forEach(({ c, i }, k) => {
    const x = k * (RIVER_NODE_W + RIVER_GAP_X);
    let y = 44 + (h - colHeight(c)) / 2;
    for (const g of c) {
      const top = y;
      y += 30;
      for (const n of g) {
        boxes.set(n.id, { x, y, w: RIVER_NODE_W, h: height.get(n.id)! });
        y += height.get(n.id)! + 5;
      }
      groups.push({
        id: `${i}:${g[0].project}`,
        label: groupLabel(model, g[0].project),
        project: g[0].project,
        column: i,
        x: x - 10,
        y: top,
        w: RIVER_NODE_W + 20,
        h: y - top + 5,
      });
      y += 22;
    }
  });

  const ends = new Map<string, number>();
  const take = (list: FlowLink[], end: "from" | "to") => {
    const other = end === "from" ? "to" : "from";
    for (const n of nodes) {
      const mine = list.filter((l) => l[end] === n.id).sort((a, b) => boxes.get(a[other])!.y - boxes.get(b[other])!.y);
      const box = boxes.get(n.id)!;
      let y = box.y + (box.h - mine.reduce((s, l) => s + thickness(l), 0)) / 2;
      for (const l of mine) {
        ends.set(`${end}:${l.id}`, y + thickness(l) / 2);
        y += thickness(l);
      }
    }
  };
  take(links, "from");
  take(links, "to");
  const ribbons = links.map((l) => {
    const [a, b] = [boxes.get(l.from)!, boxes.get(l.to)!];
    // A link inside a column leaves and arrives on the right.
    const [x0, x1] = a.x < b.x ? [a.x + a.w, b.x] : a.x > b.x ? [a.x, b.x + b.w] : [a.x + a.w, b.x + b.w];
    return { link: l, x0, x1, y0: ends.get(`from:${l.id}`)!, y1: ends.get(`to:${l.id}`)!, size: thickness(l) };
  });
  return {
    w: Math.max(0, used.length * (RIVER_NODE_W + RIVER_GAP_X) - RIVER_GAP_X),
    h: h + 44,
    boxes,
    groups,
    ribbons,
    columns: used.map(({ i }, k) => ({ title: COLUMN_TITLES[i], x: k * (RIVER_NODE_W + RIVER_GAP_X) })),
  };
}

export interface CityLayout {
  w: number;
  h: number;
  boxes: Map<string, Box>;
  groups: FlowGroup[];
}

const BLOCK_W = 118;
const BLOCK_D = 66;
const BLOCK_GAP = 26;
const PLATFORM_PAD = 26;
const PLATFORM_TOP = 62;

/** One platform per project and role, in the same left-to-right order as the river. */
export function layoutCity(model: FlowModel, nodes: FlowNode[], links: FlowLink[]): CityLayout {
  const boxes = new Map<string, Box>();
  const groups: FlowGroup[] = [];
  let x = 0;
  const columns = orderGroups(nodes, links).filter((c) => c.length > 0);
  const target = Math.max(3, Math.ceil(Math.sqrt(nodes.length) * 0.95));
  const heights: Array<{ from: number; h: number }> = [];
  for (const col of columns) {
    let y = 0;
    let widest = 0;
    const from = groups.length;
    const total = col.reduce((s, g) => s + g.length, 0);
    const across = Math.max(1, Math.min(5, Math.ceil(total / target)));
    for (const g of col) {
      const cols = Math.min(across, g.length);
      const rows = Math.ceil(g.length / cols);
      const w = PLATFORM_PAD * 2 + cols * (BLOCK_W + BLOCK_GAP) - BLOCK_GAP;
      const h = PLATFORM_TOP + PLATFORM_PAD + rows * (BLOCK_D + BLOCK_GAP) - BLOCK_GAP;
      g.forEach((n, i) => {
        boxes.set(n.id, {
          x: x + PLATFORM_PAD + (i % cols) * (BLOCK_W + BLOCK_GAP),
          y: y + PLATFORM_TOP + Math.floor(i / cols) * (BLOCK_D + BLOCK_GAP),
          w: BLOCK_W,
          h: BLOCK_D,
        });
      });
      groups.push({ id: `${g[0].column}:${g[0].project}`, label: groupLabel(model, g[0].project), project: g[0].project, column: g[0].column, x, y, w, h });
      widest = Math.max(widest, w);
      y += h + 46;
    }
    heights.push({ from, h: y - 46 });
    x += widest + 130;
  }
  const h = Math.max(0, ...heights.map((c) => c.h));
  heights.forEach((c, i) => {
    const dy = (h - c.h) / 2;
    for (const g of groups.slice(c.from, heights[i + 1]?.from)) {
      for (const n of nodes) {
        const b = boxes.get(n.id)!;
        if (n.project === g.project && n.column === g.column) b.y += dy;
      }
      g.y += dy;
    }
  });
  return { w: Math.max(0, x - 130), h, boxes, groups };
}
