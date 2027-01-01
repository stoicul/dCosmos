/**
 * Layered layout for the System view.
 *
 * Every arrow reads in one direction, left to right or top to bottom, whichever
 * shows the graph larger. Long edges get their own lane between cards instead of
 * passing behind them, and cards are ordered to keep crossings low.
 */

/** `lr` reads left to right, `tb` reads top to bottom. */
export type FlowDirection = "lr" | "tb";

export interface FlowNodeInput {
  id: string;
}

export interface FlowEdgeInput {
  id: string;
  from: string;
  to: string;
  label?: string;
}

export interface FlowPoint {
  x: number;
  y: number;
}

export interface FlowLabel {
  x: number;
  y: number;
  text: string;
  /** No free spot was found: draw it only when the edge is focused. */
  crowded: boolean;
}

export interface FlowBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface FlowLayout {
  direction: FlowDirection;
  /** Card centers. */
  pos: Map<string, FlowPoint>;
  /** Edge polyline from the source card border to the target card border. */
  routes: Map<string, FlowPoint[]>;
  labels: Map<string, FlowLabel>;
  /** Edges that point back to an earlier step (loops). */
  backEdges: Set<string>;
  bounds: FlowBounds;
  /** Frame around the opened project, when the cards it is connected to are shown beside it. */
  frame?: FlowBounds & { label: string };
  /** Frames of a layout that groups its cards. */
  frames?: Array<FlowBounds & { label: string; color: string }>;
  /** Edges between the frame and those cards; they always run sideways. */
  sideEdges?: Set<string>;
}

export const FLOW_CARD_W = 208;
export const FLOW_CARD_H = 72;
const LANE = 10;
const MAX_LABEL_CHARS = 22;
const LABEL_CHAR_W = 6.1;
export const FLOW_LABEL_H = 16;

/** Card size and gaps along the reading direction (`main`) and across it. */
const METRICS = {
  lr: { main: FLOW_CARD_W, cross: FLOW_CARD_H, gap: 64, labeledGap: 142, crossGap: 28 },
  tb: { main: FLOW_CARD_H, cross: FLOW_CARD_W, gap: 52, labeledGap: 60, crossGap: 30 },
} as const;
type Metrics = (typeof METRICS)[FlowDirection];

interface Slot {
  key: string;
  isLane: boolean;
}

export interface Segment {
  from: string;
  to: string;
}

export function truncateLabel(text: string, max = MAX_LABEL_CHARS): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export function flowLabelWidth(text: string): number {
  return text.length * LABEL_CHAR_W + 12;
}

/** Finds edges that close a cycle, so ranking can ignore their direction. */
export function findBackEdges(nodeIds: string[], edges: FlowEdgeInput[]): Set<string> {
  const out = new Map<string, FlowEdgeInput[]>(nodeIds.map((id) => [id, []]));
  const inDegree = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  for (const e of edges) {
    out.get(e.from)!.push(e);
    inDegree.set(e.to, inDegree.get(e.to)! + 1);
  }
  const back = new Set<string>();
  const state = new Map<string, 1 | 2>();
  const roots = [...nodeIds].sort(
    (a, b) => Number(inDegree.get(a)! > 0) - Number(inDegree.get(b)! > 0)
  );
  for (const root of roots) {
    if (state.has(root)) continue;
    const stack: Array<{ id: string; next: number }> = [{ id: root, next: 0 }];
    state.set(root, 1);
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const e = out.get(top.id)![top.next++];
      if (!e) {
        state.set(top.id, 2);
        stack.pop();
      } else if (state.get(e.to) === 1) {
        back.add(e.id);
      } else if (!state.has(e.to)) {
        state.set(e.to, 1);
        stack.push({ id: e.to, next: 0 });
      }
    }
  }
  return back;
}

/** Longest-path ranks over the acyclic direction of every edge. */
export function rankNodes(nodeIds: string[], segments: Segment[]): Map<string, number> {
  const rank = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  const inDegree = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  const out = new Map<string, string[]>(nodeIds.map((id) => [id, []]));
  for (const s of segments) {
    out.get(s.from)!.push(s.to);
    inDegree.set(s.to, inDegree.get(s.to)! + 1);
  }
  const queue = nodeIds.filter((id) => inDegree.get(id) === 0);
  for (let i = 0; i < queue.length; i++) {
    for (const to of out.get(queue[i])!) {
      rank.set(to, Math.max(rank.get(to)!, rank.get(queue[i])! + 1));
      inDegree.set(to, inDegree.get(to)! - 1);
      if (inDegree.get(to) === 0) queue.push(to);
    }
  }
  return rank;
}

function countCrossings(layers: Slot[][], down: Map<string, string[]>): number {
  let total = 0;
  for (let li = 0; li + 1 < layers.length; li++) {
    const idx = new Map(layers[li + 1].map((s, i) => [s.key, i]));
    const ends: number[] = [];
    for (const s of layers[li]) {
      const targets = (down.get(s.key) ?? []).map((t) => idx.get(t)!).sort((a, b) => a - b);
      for (const t of targets) {
        for (const prev of ends) if (prev > t) total++;
      }
      ends.push(...targets);
    }
  }
  return total;
}

function orderLayers(
  layers: Slot[][],
  down: Map<string, string[]>,
  up: Map<string, string[]>
): Slot[][] {
  let best = layers.map((l) => [...l]);
  let bestScore = countCrossings(best, down);
  const cur = layers.map((l) => [...l]);
  for (let sweep = 0; sweep < 12 && bestScore > 0; sweep++) {
    const forward = sweep % 2 === 0;
    const adj = forward ? up : down;
    for (let step = 1; step < cur.length; step++) {
      const li = forward ? step : cur.length - 1 - step;
      const ref = new Map(cur[forward ? li - 1 : li + 1].map((s, i) => [s.key, i]));
      const weight = new Map(
        cur[li].map((s, i) => {
          const ns = adj.get(s.key) ?? [];
          return [s.key, ns.length ? ns.reduce((a, n) => a + ref.get(n)!, 0) / ns.length : i];
        })
      );
      cur[li].sort((a, b) => weight.get(a.key)! - weight.get(b.key)!);
    }
    const score = countCrossings(cur, down);
    if (score < bestScore) {
      bestScore = score;
      best = cur.map((l) => [...l]);
    }
  }
  return best;
}

function slotGap(a: Slot, b: Slot, m: Metrics): number {
  const size = (s: Slot) => (s.isLane ? LANE : m.cross);
  return (size(a) + size(b)) / 2 + (a.isLane && b.isLane ? 8 : m.crossGap);
}

/** Moves a layer as close as possible to `desired` while keeping order and gaps. */
function fitLayer(layer: Slot[], desired: number[], m: Metrics): number[] {
  const offsets: number[] = [0];
  for (let i = 1; i < layer.length; i++) {
    offsets.push(offsets[i - 1] + slotGap(layer[i - 1], layer[i], m));
  }
  // Isotonic regression on the gap-free positions (pool adjacent violators).
  const pools: Array<{ sum: number; n: number }> = [];
  for (let i = 0; i < layer.length; i++) {
    let pool = { sum: desired[i] - offsets[i], n: 1 };
    while (pools.length > 0) {
      const prev = pools[pools.length - 1];
      if (prev.sum / prev.n <= pool.sum / pool.n) break;
      pools.pop();
      pool = { sum: prev.sum + pool.sum, n: prev.n + pool.n };
    }
    pools.push(pool);
  }
  return pools
    .flatMap((p) => Array<number>(p.n).fill(p.sum / p.n))
    .map((v, i) => v + offsets[i]);
}

const overlaps = (a: FlowBounds, b: FlowBounds) =>
  a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

/** Point at `t` on the drawn curve between two route points. */
export function pointOnSegment(
  a: FlowPoint,
  b: FlowPoint,
  t: number,
  direction: FlowDirection
): FlowPoint {
  const [c1, c2] = segmentControls(a, b, direction);
  const u = 1 - t;
  const at = (p0: number, p1: number, p2: number, p3: number) =>
    u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
  return { x: at(a.x, c1.x, c2.x, b.x), y: at(a.y, c1.y, c2.y, b.y) };
}

/** Bezier control points that leave and enter cards along the reading direction. */
export function segmentControls(
  a: FlowPoint,
  b: FlowPoint,
  direction: FlowDirection
): [FlowPoint, FlowPoint] {
  if (direction === "lr") {
    const mid = (a.x + b.x) / 2;
    return [{ x: mid, y: a.y }, { x: mid, y: b.y }];
  }
  const mid = (a.y + b.y) / 2;
  return [{ x: a.x, y: mid }, { x: b.x, y: mid }];
}

function placeLabels(
  edges: FlowEdgeInput[],
  routes: Map<string, FlowPoint[]>,
  pos: Map<string, FlowPoint>,
  direction: FlowDirection
): Map<string, FlowLabel> {
  const taken: FlowBounds[] = Array.from(pos.values(), (p) => ({
    minX: p.x - FLOW_CARD_W / 2,
    maxX: p.x + FLOW_CARD_W / 2,
    minY: p.y - FLOW_CARD_H / 2,
    maxY: p.y + FLOW_CARD_H / 2,
  }));
  const labels = new Map<string, FlowLabel>();
  for (const e of edges) {
    const route = routes.get(e.id);
    if (!e.label?.trim() || !route) continue;
    const text = truncateLabel(e.label);
    const w = flowLabelWidth(text);
    let spot: FlowPoint | null = null;
    search: for (const t of [0.5, 0.36, 0.64, 0.24, 0.76]) {
      for (let i = 0; i + 1 < route.length; i++) {
        const p = pointOnSegment(route[i], route[i + 1], t, direction);
        const box = {
          minX: p.x - w / 2,
          maxX: p.x + w / 2,
          minY: p.y - FLOW_LABEL_H / 2 - 1,
          maxY: p.y + FLOW_LABEL_H / 2 + 1,
        };
        if (!taken.some((b) => overlaps(b, box))) {
          taken.push(box);
          spot = p;
          break search;
        }
      }
    }
    const at = spot ?? pointOnSegment(route[0], route[1], 0.5, direction);
    labels.set(e.id, { ...at, text, crowded: !spot });
  }
  return labels;
}

export function computeFlowLayout(
  nodes: FlowNodeInput[],
  allEdges: FlowEdgeInput[],
  direction: FlowDirection = "lr"
): FlowLayout {
  const m = METRICS[direction];
  const nodeIds = Array.from(new Set(nodes.map((n) => n.id)));
  const known = new Set(nodeIds);
  const edges = allEdges.filter((e) => e.from !== e.to && known.has(e.from) && known.has(e.to));
  const backEdges = findBackEdges(nodeIds, edges);
  // Loops are flipped so that every edge runs in the reading direction.
  const oriented = edges.map((e) =>
    backEdges.has(e.id) ? { e, from: e.to, to: e.from } : { e, from: e.from, to: e.to }
  );
  const rank = rankNodes(nodeIds, oriented);

  const layerCount = nodeIds.reduce((m, id) => Math.max(m, rank.get(id)! + 1), 0);
  const initial: Slot[][] = Array.from({ length: layerCount }, () => []);
  for (const id of nodeIds) initial[rank.get(id)!].push({ key: id, isLane: false });

  const down = new Map<string, string[]>();
  const up = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    down.set(a, [...(down.get(a) ?? []), b]);
    up.set(b, [...(up.get(b) ?? []), a]);
  };
  const chains = new Map<string, string[]>();
  for (const o of oriented) {
    const chain = [o.from];
    for (let r = rank.get(o.from)! + 1; r < rank.get(o.to)!; r++) {
      const key = `lane:${o.e.id}:${r}`;
      initial[r].push({ key, isLane: true });
      chain.push(key);
    }
    chain.push(o.to);
    for (let i = 0; i + 1 < chain.length; i++) link(chain[i], chain[i + 1]);
    chains.set(o.e.id, chain);
  }

  const layers = orderLayers(initial, down, up);

  // Across the reading direction: start centered, then pull toward neighbours.
  const cross = new Map<string, number>();
  for (const layer of layers) {
    const placed = fitLayer(layer, layer.map(() => 0), m);
    layer.forEach((s, i) => cross.set(s.key, placed[i]));
  }
  for (let pass = 0; pass < 10; pass++) {
    const order = pass % 2 === 0 ? layers : [...layers].reverse();
    for (const layer of order) {
      const desired = layer.map((s) => {
        const ns = [...(up.get(s.key) ?? []), ...(down.get(s.key) ?? [])];
        return ns.length ? ns.reduce((a, n) => a + cross.get(n)!, 0) / ns.length : cross.get(s.key)!;
      });
      const placed = fitLayer(layer, desired, m);
      layer.forEach((s, i) => cross.set(s.key, placed[i]));
    }
  }

  // Along it: widen a gap only where a label has to fit into it.
  const wideGap = Array<boolean>(layerCount).fill(false);
  for (const o of oriented) {
    if ((o.e.label?.trim().length ?? 0) > (direction === "lr" ? 6 : 0)) {
      wideGap[rank.get(o.from)!] = true;
    }
  }
  const layerAt: number[] = [];
  for (let i = 0; i < layerCount; i++) {
    layerAt.push(
      i === 0 ? 0 : layerAt[i - 1] + m.main + (wideGap[i - 1] ? m.labeledGap : m.gap)
    );
  }
  const point = (main: number, across: number): FlowPoint =>
    direction === "lr" ? { x: main, y: across } : { x: across, y: main };

  const pos = new Map<string, FlowPoint>();
  for (const id of nodeIds) pos.set(id, point(layerAt[rank.get(id)!], cross.get(id)!));

  // Ports: spread edges along the card side, ordered by where they are heading.
  const ports = new Map<string, number>();
  const spread = (side: "out" | "in") => {
    const groups = new Map<string, Array<{ edgeId: string; other: number }>>();
    for (const o of oriented) {
      const chain = chains.get(o.e.id)!;
      const anchor = side === "out" ? o.from : o.to;
      const next = side === "out" ? chain[1] : chain[chain.length - 2];
      const list = groups.get(anchor) ?? [];
      list.push({ edgeId: o.e.id, other: cross.get(next)! });
      groups.set(anchor, list);
    }
    for (const [anchor, list] of groups) {
      list.sort((a, b) => a.other - b.other);
      const maxStep = direction === "lr" ? 11 : 30;
      const step = Math.min(maxStep, (m.cross - 18) / Math.max(1, list.length - 1));
      list.forEach((item, i) => {
        ports.set(`${side}:${item.edgeId}`, cross.get(anchor)! + (i - (list.length - 1) / 2) * step);
      });
    }
  };
  spread("out");
  spread("in");

  const routes = new Map<string, FlowPoint[]>();
  const half = m.main / 2;
  for (const o of oriented) {
    const chain = chains.get(o.e.id)!;
    const first = rank.get(o.from)!;
    const pts = [point(layerAt[first] + half, ports.get(`out:${o.e.id}`)!)];
    for (let i = 1; i < chain.length - 1; i++) {
      const at = layerAt[first + i];
      const lane = cross.get(chain[i])!;
      pts.push(point(at - half, lane), point(at + half, lane));
    }
    pts.push(point(layerAt[rank.get(o.to)!] - half, ports.get(`in:${o.e.id}`)!));
    routes.set(o.e.id, backEdges.has(o.e.id) ? pts.reverse() : pts);
  }

  return {
    direction,
    pos,
    routes,
    labels: placeLabels(edges, routes, pos, direction),
    backEdges,
    bounds: boundsOf(pos, nodeIds),
  };
}

/** Lays the graph out in the direction that shows it larger in the given view. */
export function computeBestFlowLayout(
  nodes: FlowNodeInput[],
  edges: FlowEdgeInput[],
  viewW: number,
  viewH: number
): FlowLayout {
  const scale = (l: FlowLayout) =>
    Math.min(
      1,
      viewW / Math.max(1, l.bounds.maxX - l.bounds.minX),
      viewH / Math.max(1, l.bounds.maxY - l.bounds.minY)
    );
  const lr = computeFlowLayout(nodes, edges, "lr");
  if (scale(lr) >= 0.9) return lr;
  const tb = computeFlowLayout(nodes, edges, "tb");
  return scale(tb) > scale(lr) * 1.1 ? tb : lr;
}

const OUTSIDE_GAP = 150;
const OUTSIDE_STEP = FLOW_CARD_H + 26;

/**
 * Frames the layout of an opened project and places the cards it is connected to around it:
 * what calls it on the left, what it uses on the right.
 */
export function addOutside(
  inner: FlowLayout,
  frame: { id: string; label: string },
  cardIds: string[],
  edges: FlowEdgeInput[]
): FlowLayout {
  if (cardIds.length === 0) return inner;
  const box = {
    minX: inner.bounds.minX - 36,
    maxX: inner.bounds.maxX + 36,
    minY: inner.bounds.minY - 58,
    maxY: inner.bounds.maxY + 34,
  };
  const pos = new Map(inner.pos);
  const routes = new Map(inner.routes);
  const labels = new Map(inner.labels);
  const sideEdges = new Set<string>();
  const callers = cardIds.filter((id) => edges.some((e) => e.from === id && e.to === frame.id));
  const midY = (box.minY + box.maxY) / 2;
  for (const left of [true, false]) {
    const ids = left ? callers : cardIds.filter((id) => !callers.includes(id));
    const edgeX = left ? box.minX : box.maxX;
    const cardX = left ? edgeX - OUTSIDE_GAP - FLOW_CARD_W / 2 : edgeX + OUTSIDE_GAP + FLOW_CARD_W / 2;
    const near = left ? cardX + FLOW_CARD_W / 2 : cardX - FLOW_CARD_W / 2;
    ids.forEach((id, i) => {
      const y = midY + (i - (ids.length - 1) / 2) * OUTSIDE_STEP;
      pos.set(id, { x: cardX, y });
      const own = edges.filter((e) => (e.from === id && e.to === frame.id) || (e.to === id && e.from === frame.id));
      own.forEach((e, k) => {
        const at = y + (k - (own.length - 1) / 2) * 26;
        const atFrame = Math.max(box.minY + 16, Math.min(box.maxY - 16, at));
        const pts = [{ x: near, y: at }, { x: edgeX, y: atFrame }];
        routes.set(e.id, e.from === id ? pts : pts.reverse());
        sideEdges.add(e.id);
        if (e.label) {
          labels.set(e.id, { x: (near + edgeX) / 2, y: (at + atFrame) / 2, text: truncateLabel(e.label.trim()), crowded: false });
        }
      });
    });
  }
  const outer = boundsOf(pos, pos.keys());
  return {
    ...inner,
    pos,
    routes,
    labels,
    sideEdges,
    frame: { ...box, label: frame.label },
    bounds: {
      minX: Math.min(outer.minX, box.minX),
      maxX: Math.max(outer.maxX, box.maxX),
      minY: Math.min(outer.minY, box.minY),
      maxY: Math.max(outer.maxY, box.maxY),
    },
  };
}

const CARD_LANE = 22; // Half of the space between two cards in a frame.

/** Ways to draw an arrow between two cards: straight, or through the lanes between the cards. */
function framedRoutes(a: FlowPoint, b: FlowPoint): Array<{ points: FlowPoint[]; direction: FlowDirection }> {
  const [sx, sy] = [Math.sign(b.x - a.x) || 1, Math.sign(b.y - a.y) || 1];
  const [halfW, halfH] = [FLOW_CARD_W / 2, FLOW_CARD_H / 2];
  const sides = [{ x: a.x + sx * halfW, y: a.y }, { x: b.x - sx * halfW, y: b.y }];
  const ends = [{ x: a.x, y: a.y + sy * halfH }, { x: b.x, y: b.y - sy * halfH }];
  const across = (y: number) => ({
    direction: "lr" as const,
    points: [sides[0], { x: sides[0].x + sx * CARD_LANE, y }, { x: sides[1].x - sx * CARD_LANE, y }, sides[1]],
  });
  const along = (x: number) => ({
    direction: "tb" as const,
    points: [ends[0], { x, y: ends[0].y + sy * CARD_LANE }, { x, y: ends[1].y - sy * CARD_LANE }, ends[1]],
  });
  const lane = halfW + CARD_LANE;
  const sideways = Math.abs(b.x - a.x) > FLOW_CARD_W;
  const apart = Math.abs(b.y - a.y) > FLOW_CARD_H;
  const straight = [{ direction: "lr" as const, points: sides }, { direction: "tb" as const, points: ends }];
  return [
    ...(sideways ? [straight[0]] : []),
    ...(apart ? [straight[1]] : []),
    ...(sideways ? [a.y + sy * (halfH + CARD_LANE), b.y - sy * (halfH + CARD_LANE), a.y - sy * (halfH + CARD_LANE), b.y + sy * (halfH + CARD_LANE)].map(across) : []),
    ...(apart ? [b.x - sx * lane, a.x + sx * lane, a.x - sx * lane, b.x + sx * lane].map(along) : []),
  ];
}

interface FramedCards {
  pos: Map<string, FlowPoint>;
  frames: Array<{ x: number; y: number; w: number; h: number; label: string; color: string }>;
  w: number;
  h: number;
}

/** Turns cards that are already placed in frames into a flow, with an arrow from border to border for every edge. */
export function framedFlowLayout(map: FramedCards, edges: FlowEdgeInput[]): FlowLayout {
  const routes: FlowLayout["routes"] = new Map();
  const labels: FlowLayout["labels"] = new Map();
  const sideEdges = new Set<string>();
  for (const e of edges) {
    const [a, b] = [map.pos.get(e.from), map.pos.get(e.to)];
    if (!a || !b || e.from === e.to) continue;
    const others = [...map.pos].filter(([id]) => id !== e.from && id !== e.to).map(([, p]) => p);
    const covered = (p: FlowPoint, padX = 0, padY = 0) =>
      others.some((c) => Math.abs(p.x - c.x) < FLOW_CARD_W / 2 + padX && Math.abs(p.y - c.y) < FLOW_CARD_H / 2 + padY);
    // The first way that runs behind the fewest cards.
    let best: { points: FlowPoint[]; direction: FlowDirection; samples: FlowPoint[]; hits: number } | null = null;
    for (const way of framedRoutes(a, b)) {
      const samples = way.points.slice(1).flatMap((to, i) => {
        const steps = Math.max(8, Math.ceil(Math.hypot(to.x - way.points[i].x, to.y - way.points[i].y) / 20));
        return Array.from({ length: steps }, (_, k) => pointOnSegment(way.points[i], to, k / steps, way.direction));
      });
      const hits = samples.filter((p) => covered(p)).length;
      if (!best || hits < best.hits) best = { ...way, samples, hits };
      if (!hits) break;
    }
    if (!best) continue;
    routes.set(e.id, best.points);
    if (best.direction === "lr") sideEdges.add(e.id);
    if (e.label?.trim()) {
      const text = truncateLabel(e.label.trim());
      const { samples } = best;
      const middle = (samples.length - 1) / 2;
      const spots = samples.map((p, i) => ({ p, off: Math.abs(i - middle) })).sort((p, q) => p.off - q.off);
      const at = (spots.find(({ p }) => !covered(p, flowLabelWidth(text) / 2, FLOW_LABEL_H / 2)) ?? spots[0]).p;
      // The lines are close together, so a label shows when its card or line is chosen.
      labels.set(e.id, { ...at, text, crowded: true });
    }
  }
  return {
    direction: "tb",
    pos: new Map(map.pos),
    routes,
    labels,
    backEdges: new Set(),
    bounds: { minX: 0, minY: 0, maxX: map.w, maxY: map.h },
    sideEdges,
    frames: map.frames.map((f) => ({ minX: f.x, minY: f.y, maxX: f.x + f.w, maxY: f.y + f.h, label: f.label, color: f.color })),
  };
}

/** Bounding box of the given cards. */
export function boundsOf(pos: Map<string, FlowPoint>, ids: Iterable<string>): FlowBounds {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const id of ids) {
    const p = pos.get(id);
    if (!p) continue;
    b.minX = Math.min(b.minX, p.x - FLOW_CARD_W / 2);
    b.maxX = Math.max(b.maxX, p.x + FLOW_CARD_W / 2);
    b.minY = Math.min(b.minY, p.y - FLOW_CARD_H / 2);
    b.maxY = Math.max(b.maxY, p.y + FLOW_CARD_H / 2);
  }
  return Number.isFinite(b.minX) ? b : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

export interface FitPadding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Camera that shows `bounds` inside the viewport. When the content cannot fit at
 * a readable size, it stays readable and starts at the top left, where paths begin.
 */
export function fitCamera(
  bounds: FlowBounds,
  viewW: number,
  viewH: number,
  pad: FitPadding,
  minZoom = 0.6,
  maxZoom = 1.1
): { x: number; y: number; zoom: number } {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxY - bounds.minY);
  const availW = Math.max(80, viewW - pad.left - pad.right);
  const availH = Math.max(80, viewH - pad.top - pad.bottom);
  const zoom = Math.max(minZoom, Math.min(maxZoom, availW / w, availH / h));
  const spareX = Math.max(0, availW - w * zoom);
  const spareY = Math.max(0, availH - h * zoom);
  return {
    zoom,
    x: pad.left + spareX / 2 - bounds.minX * zoom,
    y: pad.top + spareY / 2 - bounds.minY * zoom,
  };
}
