/**
 * Framed layout for the 3D System view: cards sit inside the frame they belong to, frames can hold
 * other frames, and connected things are placed next to each other in the order of the connections.
 */
import { FLOW_CARD_H, FLOW_CARD_W, findBackEdges, rankNodes } from "./flowLayout";

export interface MapGroup {
  id: string;
  label: string;
  parentId?: string;
  color: string;
}

export interface MapNodeInput {
  id: string;
  groupId?: string;
}

/** Ends can be a card or a whole frame. */
export interface MapEdgeInput {
  id: string;
  from: string;
  to: string;
}

export interface MapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MapFrame extends MapRect {
  id: string;
  label: string;
  color: string;
  /** 0 for a frame that is in no other frame. */
  depth: number;
}

export interface SystemMap {
  /** Card centers, and how many frames each card is in. */
  pos: Map<string, { x: number; y: number; depth: number }>;
  /** Outer frames come before the frames inside them. */
  frames: MapFrame[];
  w: number;
  h: number;
}

const COLUMN_GAP = 46;
const ROW_GAP = 44;
const PAD = 26;
const PAD_TOP = 78;

interface Block {
  w: number;
  h: number;
  /** Top left corner of each direct child. */
  at: Map<string, { x: number; y: number }>;
}

interface Line {
  ids: string[];
  /** Size along and across the reading direction. */
  main: number;
  cross: number;
}

type Sizes = Map<string, { w: number; h: number }>;

/** Splits every rank into lines of about `stack` cards. */
function wrapRanks(ranks: string[][], sizes: Sizes, down: boolean, stack: number): Line[] {
  const gap = down ? COLUMN_GAP : ROW_GAP;
  const card = down ? FLOW_CARD_W : FLOW_CARD_H;
  const limit = stack * (card + gap) - gap;
  const lines: Line[] = [];
  for (const rank of ranks) {
    let line: Line | null = null;
    for (const id of rank) {
      const s = sizes.get(id)!;
      const [main, cross] = down ? [s.h, s.w] : [s.w, s.h];
      if (!line || line.cross + gap + cross > limit) {
        line = { ids: [id], main, cross };
        lines.push(line);
      } else {
        line.ids.push(id);
        line.main = Math.max(line.main, main);
        line.cross += gap + cross;
      }
    }
  }
  return lines;
}

/** Places the lines behind each other on the given number of shelves. */
function packLines(lines: Line[], sizes: Sizes, down: boolean, shelfCount: number): Block {
  const mainGap = down ? ROW_GAP : COLUMN_GAP;
  const crossGap = down ? COLUMN_GAP : ROW_GAP;
  const total = lines.reduce((a, l) => a + l.main + mainGap, 0);
  const longest = Math.max(...lines.map((l) => l.main));
  const limit = Math.max(longest, (total / shelfCount) * 1.08);
  const shelves: Line[][] = [];
  let used = 0;
  for (const line of lines) {
    if (shelves.length === 0 || used + line.main > limit) {
      shelves.push([]);
      used = 0;
    }
    shelves[shelves.length - 1].push(line);
    used += line.main + mainGap;
  }
  const at: Block["at"] = new Map();
  let across = 0;
  let mainSize = 0;
  for (const shelf of shelves) {
    const cross = Math.max(...shelf.map((l) => l.cross));
    let along = 0;
    for (const line of shelf) {
      let c = across + (cross - line.cross) / 2;
      for (const id of line.ids) {
        const s = sizes.get(id)!;
        const m = along + (line.main - (down ? s.h : s.w)) / 2;
        at.set(id, down ? { x: c, y: m } : { x: m, y: c });
        c += (down ? s.w : s.h) + crossGap;
      }
      along += line.main + mainGap;
    }
    mainSize = Math.max(mainSize, along - mainGap);
    across += cross + crossGap;
  }
  const crossSize = Math.max(0, across - crossGap);
  return down ? { w: crossSize, h: mainSize, at } : { w: mainSize, h: crossSize, at };
}

export function layoutSystemMap(
  nodes: MapNodeInput[],
  allGroups: MapGroup[],
  edges: MapEdgeInput[],
  /** Width over height of the space to fill. */
  aspect = 1.6
): SystemMap {
  const groups = new Map(allGroups.map((g) => [g.id, g]));
  const parentOf = new Map<string, string | null>();
  const parentGroup = (g: MapGroup): string | null => {
    // A frame that ends up inside itself is treated as an outer frame.
    const seen = new Set([g.id]);
    for (let p = g.parentId; p !== undefined; p = groups.get(p)?.parentId) {
      if (seen.has(p) || !groups.has(p)) return null;
      seen.add(p);
    }
    return g.parentId ?? null;
  };
  for (const g of groups.values()) parentOf.set(g.id, parentGroup(g));
  const cards = nodes.filter((n) => !groups.has(n.id));
  if (cards.length === 0) return { pos: new Map(), frames: [], w: 0, h: 0 };
  for (const n of cards) parentOf.set(n.id, n.groupId && groups.has(n.groupId) ? n.groupId : null);

  const children = new Map<string | null, string[]>();
  const used = new Set<string>();
  const add = (id: string) => {
    if (used.has(id)) return;
    used.add(id);
    const parent = parentOf.get(id) ?? null;
    children.set(parent, [...(children.get(parent) ?? []), id]);
    if (parent) add(parent);
  };
  cards.forEach((n) => add(n.id));

  /** The child of `level` that holds `id`, or `id` itself. */
  const childAt = (id: string, level: string | null): string | null => {
    let cur: string | null | undefined = used.has(id) ? id : null;
    while (cur && (parentOf.get(cur) ?? null) !== level) cur = parentOf.get(cur);
    return cur ?? null;
  };

  const blocks = new Map<string | null, Block>();
  const sizeOf = (id: string) => {
    const b = blocks.get(id);
    return b ? { w: b.w, h: b.h } : { w: FLOW_CARD_W, h: FLOW_CARD_H };
  };

  const arrange = (level: string | null, target: number): Block => {
    const items = children.get(level) ?? [];
    for (const id of items) if (groups.has(id)) blocks.set(id, arrange(id, 1.5));

    const links: MapEdgeInput[] = [];
    for (const e of edges) {
      const from = childAt(e.from, level);
      const to = childAt(e.to, level);
      if (from && to && from !== to) links.push({ id: e.id, from, to });
    }
    const back = findBackEdges(items, links);
    const forward = links.map((e) => (back.has(e.id) ? { e, from: e.to, to: e.from } : { e, from: e.from, to: e.to }));
    const rank = rankNodes(items, forward);
    const linked = new Set(links.flatMap((e) => [e.from, e.to]));
    const lastRank = Math.max(-1, ...items.filter((id) => linked.has(id)).map((id) => rank.get(id)!));
    const byRank: string[][] = [];
    // Cards without connections on this level go last.
    for (const id of items) (byRank[linked.has(id) ? rank.get(id)! : lastRank + 1] ??= []).push(id);
    const ranks = byRank.filter((r) => r?.length);

    // Put connected cards next to each other.
    const order = new Map<string, number>();
    const number = () => ranks.forEach((r) => r.forEach((id, i) => order.set(id, i - (r.length - 1) / 2)));
    number();
    for (let pass = 0; pass < 6; pass++) {
      for (const r of pass % 2 ? [...ranks].reverse() : ranks) {
        const pull = new Map(
          r.map((id) => {
            const near = links.flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : []));
            const sum = near.reduce((a, n) => a + order.get(n)!, 0);
            return [id, near.length ? sum / near.length : order.get(id)!];
          })
        );
        r.sort((a, b) => pull.get(a)! - pull.get(b)!);
      }
      number();
    }

    const padX = level === null ? 0 : PAD;
    const padTop = level === null ? 0 : PAD_TOP;
    const sizes = new Map(items.map((id) => [id, sizeOf(id)]));
    let best: { cost: number; block: Block } | null = null;
    // Try reading to the right and reading down, with every wrapping; keep what fits the space best.
    for (const down of [false, true]) {
      for (let stack = 1; stack <= Math.max(1, items.length); stack++) {
        const lines = wrapRanks(ranks, sizes, down, stack);
        for (let shelves = 1; shelves <= Math.min(4, lines.length); shelves++) {
          const block = packLines(lines, sizes, down, shelves);
          const w = block.w + padX * 2;
          const h = block.h + padTop + (level === null ? 0 : PAD);
          // Prefer the order of the connections when a wrapped version is only slightly smaller.
          const cost = Math.max(w, h * target) * (1 + 0.04 * (shelves - 1));
          if (best && cost >= best.cost - 1) continue;
          for (const p of block.at.values()) {
            p.x += padX;
            p.y += padTop;
          }
          best = { cost, block: { w, h, at: block.at } };
        }
      }
    }
    return best!.block;
  };

  const root = arrange(null, aspect);
  const map: SystemMap = { pos: new Map(), frames: [], w: root.w, h: root.h };
  const place = (block: Block, x: number, y: number, depth: number) => {
    const inner: Array<() => void> = [];
    for (const [id, p] of block.at) {
      const b = blocks.get(id);
      if (!b) {
        map.pos.set(id, { x: x + p.x + FLOW_CARD_W / 2, y: y + p.y + FLOW_CARD_H / 2, depth });
        continue;
      }
      const g = groups.get(id)!;
      map.frames.push({ id, label: g.label, color: g.color, depth, x: x + p.x, y: y + p.y, w: b.w, h: b.h });
      inner.push(() => place(b, x + p.x, y + p.y, depth + 1));
    }
    inner.forEach((f) => f());
  };
  place(root, 0, 0, 0);
  return map;
}
