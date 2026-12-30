import { hexAlpha } from "../canvas/graphGraphics";
import type { Box, CityLayout, FlowGroup, FlowLink, FlowNode, FlowPicture, RiverLayout } from "./dataFlow";
import { RIVER_NODE_W } from "./dataFlow";
import { ellipsize } from "./flowCanvasRenderer";
import type { Project } from "./systemMapRenderer";

const FONT = "Inter, 'Segoe UI', sans-serif";
/** Warm colors are kept for impact, so projects never use them. */
const PROJECT_COLORS = ["#60a5fa", "#a78bfa", "#2dd4bf", "#f472b6", "#a3e635", "#22d3ee", "#c084fc", "#94a3b8"];
export const STORE_COLOR = "#34d399";
export const IMPACT_COLORS = ["#f43f5e", "#fb7a3c", "#fbbf24", "#d9b95b"];

export const projectColor = (project: number) => (project < 0 ? STORE_COLOR : PROJECT_COLORS[project % PROJECT_COLORS.length]);
export const impactColor = (distance: number) => IMPACT_COLORS[Math.min(distance, IMPACT_COLORS.length - 1)];

export interface FlowHighlight {
  kind: "trace" | "impact";
  /** Steps from the selected node, or from the change. */
  nodes: Map<string, number>;
  links: Set<string>;
}

export interface FlowScene {
  picture: FlowPicture;
  highlight: FlowHighlight | null;
  selected: string | null;
  hovered: string | null;
  isLight: boolean;
  /** Seconds, or null when nothing should move. */
  time: number | null;
}

const ink = (s: FlowScene) => (s.isLight ? "#0f172a" : "#f1f5f9");
const softInk = (s: FlowScene) => (s.isLight ? "#475569" : "#94a3b8");
const paper = (s: FlowScene) => (s.isLight ? "#ffffff" : "#111a2e");

function nodeColor(n: FlowNode, s: FlowScene) {
  const step = s.highlight?.kind === "impact" ? s.highlight.nodes.get(n.id) : undefined;
  return step === undefined ? projectColor(n.project) : impactColor(step);
}

const isLit = (id: string, s: FlowScene) => !s.highlight || s.highlight.nodes.has(id);

/** Lines from a hovered node light up on their own, so a glance does not need a click. */
function linkState(l: FlowLink, s: FlowScene): "strong" | "normal" | "faint" | "hidden" {
  const isMine = s.hovered !== null && (l.from === s.hovered || l.to === s.hovered);
  if (l.kind === "package" && !s.highlight?.links.has(l.id) && !(isMine && !s.highlight)) return "hidden";
  if (s.highlight) return s.highlight.links.has(l.id) ? "strong" : "faint";
  if (s.hovered) return isMine ? "strong" : "faint";
  return "normal";
}

const order = { hidden: 0, faint: 1, normal: 2, strong: 3 };

// --- River ---------------------------------------------------------------------------------------

export function drawRiver(ctx: CanvasRenderingContext2D, s: FlowScene, layout: RiverLayout, boxes: Map<string, Box>, zoom: number) {
  const byId = new Map(s.picture.nodes.map((n) => [n.id, n]));
  for (const c of layout.columns) {
    ctx.font = `700 14px ${FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = softInk(s);
    ctx.fillText(c.title, c.x, 14);
  }
  for (const g of layout.groups) {
    const color = projectColor(g.project);
    ctx.beginPath();
    ctx.roundRect(g.x, g.y, g.w, g.h, 12);
    ctx.fillStyle = hexAlpha(color, s.isLight ? 0.07 : 0.06);
    ctx.fill();
    ctx.strokeStyle = hexAlpha(color, 0.35);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.font = `700 12.5px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(ellipsize(ctx, g.label, g.w - 20), g.x + 11, g.y + 15);
  }

  const ribbons = layout.ribbons.map((r) => ({ r, state: linkState(r.link, s) })).sort((a, b) => order[a.state] - order[b.state]);
  for (const { r, state } of ribbons) {
    const [a, b] = [boxes.get(r.link.from), boxes.get(r.link.to)];
    const [la, lb] = [layout.boxes.get(r.link.from)!, layout.boxes.get(r.link.to)!];
    const [na, nb] = [byId.get(r.link.from), byId.get(r.link.to)];
    if (!a || !b || !na || !nb || state === "hidden") continue;
    // Follow the boxes while they move to a new place.
    const [y0, y1] = [r.y0 + a.y - la.y, r.y1 + b.y - lb.y];
    const isInside = r.x0 === r.x1;
    const bend = isInside ? 90 : (r.x1 - r.x0) * 0.5;
    const [c0, c1] = isInside ? [r.x0 + bend, r.x1 + bend] : [r.x0 + bend, r.x1 - bend];
    ctx.beginPath();
    ctx.moveTo(r.x0, y0);
    ctx.bezierCurveTo(c0, y0, c1, y1, r.x1, y1);
    const paint = ctx.createLinearGradient(r.x0, 0, isInside ? r.x0 + 1 : r.x1, 0);
    const alpha = state === "strong" ? 0.62 : state === "normal" ? (r.link.kind === "uses" ? 0.16 : 0.3) : 0.05;
    paint.addColorStop(0, hexAlpha(nodeColor(na, s), alpha));
    paint.addColorStop(1, hexAlpha(nodeColor(nb, s), alpha));
    ctx.strokeStyle = paint;
    ctx.lineWidth = Math.max(1.5, r.size);
    if (r.link.kind === "uses" || r.link.kind === "package") ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (state === "strong" && s.time !== null) {
      const dots = Math.min(4, 1 + Math.floor(r.link.count / 6));
      for (let i = 0; i < dots; i++) {
        let u = (s.time * 0.35 + i / dots + ((r.y0 * 7) % 10) / 10) % 1;
        // A change travels against the calls: from the API back to its callers.
        if (s.highlight?.kind === "impact") u = 1 - u;
        const v = 1 - u;
        const x = v * v * v * r.x0 + 3 * v * v * u * c0 + 3 * v * u * u * c1 + u * u * u * r.x1;
        const y = v * v * v * y0 + 3 * v * v * u * y0 + 3 * v * u * u * y1 + u * u * u * y1;
        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = s.isLight ? "#0f172a" : "#ffffff";
        ctx.fill();
      }
    }
  }

  for (const n of s.picture.nodes) {
    const b = boxes.get(n.id);
    if (!b) continue;
    const color = nodeColor(n, s);
    const [lit, active] = [isLit(n.id, s), n.id === s.selected || n.id === s.hovered];
    ctx.save();
    ctx.globalAlpha = lit ? 1 : 0.26;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 7);
    ctx.fillStyle = paper(s);
    ctx.fill();
    ctx.fillStyle = hexAlpha(color, s.highlight && lit ? 0.3 : 0.15);
    ctx.fill();
    ctx.strokeStyle = active ? ink(s) : hexAlpha(color, 0.75);
    ctx.lineWidth = n.id === s.selected ? 2.4 / Math.min(1, zoom) : 1.1;
    if (n.kind === "more") ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, 4, b.h, [7, 0, 0, 7]);
    ctx.fill();
    const tag = nodeTag(n, s);
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = softInk(s);
    ctx.fillText(tag, b.x + RIVER_NODE_W - 9, b.y + b.h / 2 + 0.5);
    const tagW = ctx.measureText(tag).width;
    ctx.textAlign = "left";
    ctx.font = `600 13px ${FONT}`;
    ctx.fillStyle = ink(s);
    ctx.fillText(ellipsize(ctx, n.name, b.w - tagW - 32), b.x + 13, b.y + b.h / 2 + 0.5);
    ctx.restore();
  }
}

function nodeTag(n: FlowNode, s: FlowScene) {
  const step = s.highlight?.nodes.get(n.id);
  if (s.highlight?.kind === "impact" && step !== undefined) return step === 0 ? "changed" : `${step} step${step === 1 ? "" : "s"}`;
  if (n.kind === "store") return n.items.length > 0 ? `${n.items.length} tables` : "";
  return n.weight >= 1 ? String(Math.round(n.weight)) : "";
}

// --- City ----------------------------------------------------------------------------------------

type Pt = { x: number; y: number };

export interface CityHit {
  id: string;
  faces: Pt[][];
}

const GROUND = 16;

/** How tall a block is: its traffic, or how close it is to what is selected or changed. */
export function blockHeights(s: FlowScene): Map<string, number> {
  const most = Math.max(1, ...s.picture.nodes.map((n) => n.weight));
  return new Map(
    s.picture.nodes.map((n) => {
      const step = s.highlight?.nodes.get(n.id);
      if (!s.highlight) return [n.id, 12 + 150 * Math.sqrt(n.weight / most)];
      return [n.id, step === undefined ? 5 : Math.max(40, 170 - 38 * Math.abs(step))];
    })
  );
}

function face(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

const shade = (hex: string, by: number, isLight: boolean) => {
  const to = isLight ? 255 : 12;
  const part = (i: number) => Math.round(parseInt(hex.slice(i, i + 2), 16) * by + to * (1 - by));
  return `rgb(${part(1)}, ${part(3)}, ${part(5)})`;
};

export function drawCity(
  ctx: CanvasRenderingContext2D,
  s: FlowScene,
  layout: CityLayout,
  boxes: Map<string, Box>,
  heights: Map<string, number>,
  at: Project
): CityHit[] {
  const plate = (g: FlowGroup, up: number) =>
    [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]].map(([x, y]) => at(x, y, up));
  const isFacing = (q: Pt[]) =>
    (q[1].x - q[0].x) * (q[2].y - q[1].y) - (q[1].y - q[0].y) * (q[2].x - q[1].x) > 0;

  ctx.lineJoin = "round";
  for (const g of layout.groups) {
    const color = projectColor(g.project);
    const [top, bottom] = [plate(g, GROUND), plate(g, 0)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(ctx, [top[i], top[j], bottom[j], bottom[i]]);
      ctx.fillStyle = shade(color, 0.26, s.isLight);
      ctx.fill();
    }
    face(ctx, top);
    ctx.fillStyle = s.isLight ? "#f8fafc" : "#0f172a";
    ctx.fill();
    ctx.fillStyle = hexAlpha(color, 0.08);
    ctx.fill();
    ctx.strokeStyle = hexAlpha(color, 0.6);
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  const topOf = (id: string) => {
    const b = boxes.get(id);
    return b && { x: b.x + b.w / 2, y: b.y + b.h / 2, up: GROUND + (heights.get(id) ?? 0) };
  };
  const byId = new Map(s.picture.nodes.map((n) => [n.id, n]));

  const blocks = s.picture.nodes
    .flatMap((n) => {
      const b = boxes.get(n.id);
      return b ? [{ n, b, depth: at(b.x + b.w / 2, b.y + b.h / 2, GROUND).depth }] : [];
    })
    .sort((a, b) => b.depth - a.depth);

  const hits: CityHit[] = [];
  const drawBlock = ({ n, b }: (typeof blocks)[number]) => {
    const up = GROUND + (heights.get(n.id) ?? 0);
    const ring = (z: number) =>
      [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]].map(([x, y]) => at(x, y, z));
    const [top, bottom] = [ring(up), ring(GROUND)];
    const color = nodeColor(n, s);
    const lit = isLit(n.id, s);
    const active = n.id === s.selected || n.id === s.hovered;
    const faces: Pt[][] = [];
    ctx.save();
    ctx.globalAlpha = lit ? 1 : 0.5;
    const strength = lit ? 1 : 0.35;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const side = [top[j], top[i], bottom[i], bottom[j]];
      if (!isFacing(side)) continue;
      const paint = ctx.createLinearGradient(0, Math.min(top[i].y, top[j].y), 0, Math.max(bottom[i].y, bottom[j].y));
      const by = i % 2 ? 0.42 : 0.56;
      paint.addColorStop(0, shade(color, by * strength + 0.06, s.isLight));
      paint.addColorStop(1, shade(color, by * strength * 0.45, s.isLight));
      face(ctx, side);
      ctx.fillStyle = paint;
      ctx.fill();
      faces.push(side);
    }
    face(ctx, top);
    ctx.fillStyle = shade(color, 0.86 * strength, s.isLight);
    ctx.fill();
    ctx.strokeStyle = active ? ink(s) : hexAlpha(color, lit ? 1 : 0.4);
    ctx.lineWidth = active ? 2.4 : 1;
    ctx.stroke();
    ctx.restore();
    faces.push(top);
    hits.push({ id: n.id, faces });
  };
  blocks.forEach(drawBlock);

  // Project names stay readable from every side, so they are drawn over the blocks.
  for (const g of layout.groups) {
    const p = at(g.x + 18, g.y + 28, GROUND);
    ctx.font = `700 ${Math.max(11, Math.min(20, 25 * p.scale)).toFixed(1)}px ${FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = s.isLight ? "#ffffff" : "#0b1020";
    ctx.lineWidth = 4;
    ctx.strokeText(g.label, p.x, p.y);
    ctx.fillStyle = projectColor(g.project);
    ctx.fillText(g.label, p.x, p.y);
  }

  const arcs = s.picture.links.map((l) => ({ l, state: linkState(l, s) })).sort((a, b) => order[a.state] - order[b.state]);
  arcs.forEach(({ l, state }, i) => {
    const [a, b, na, nb] = [topOf(l.from), topOf(l.to), byId.get(l.from), byId.get(l.to)];
    if (!a || !b || !na || !nb) return;
    if (state === "hidden" || state === "faint" || (state === "normal" && l.kind === "uses")) return;
    const arch = 40 + Math.min(210, Math.hypot(b.x - a.x, b.y - a.y) * 0.22);
    const point = (u: number) =>
      at(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.up + (b.up - a.up) * u + arch * 4 * u * (1 - u));
    const pts = Array.from({ length: 29 }, (_, k) => point(k / 28));
    ctx.beginPath();
    pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    const alpha = state === "strong" ? 0.95 : 0.34;
    const paint = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[28].x, pts[28].y + 0.01);
    paint.addColorStop(0, hexAlpha(nodeColor(na, s), alpha));
    paint.addColorStop(1, hexAlpha(nodeColor(nb, s), alpha));
    const width = 1 + Math.min(6, Math.sqrt(l.count));
    if (state === "strong") {
      ctx.strokeStyle = hexAlpha(nodeColor(nb, s), 0.18);
      ctx.lineWidth = width + 7;
      ctx.stroke();
    }
    ctx.strokeStyle = paint;
    ctx.lineWidth = width * (state === "strong" ? 1 : 0.7);
    if (l.kind === "uses" || l.kind === "package") ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (s.time !== null && state === "strong") {
      for (let k = 0; k < 2; k++) {
        const u = (s.time * 0.4 + k / 2 + i * 0.137) % 1;
        const p = point(s.highlight?.kind === "impact" ? 1 - u : u);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = s.isLight ? "#0f172a" : "#ffffff";
        ctx.fill();
      }
    }
  });

  // Names, the most important first; a name that would cover another one is left out.
  const taken: Box[] = [];
  const rank = (n: FlowNode) =>
    (n.id === s.selected || n.id === s.hovered ? 1e6 : 0) + (s.highlight?.nodes.has(n.id) ? 1e4 - 100 * Math.abs(s.highlight.nodes.get(n.id)!) : 0) + n.weight;
  for (const n of [...s.picture.nodes].sort((a, b) => rank(b) - rank(a))) {
    const t = topOf(n.id);
    if (!t || (s.highlight && !isLit(n.id, s) && n.id !== s.hovered)) continue;
    const p = at(t.x, t.y, t.up);
    const size = Math.max(10.5, Math.min(15, 19 * p.scale));
    ctx.font = `600 ${size.toFixed(1)}px ${FONT}`;
    const text = ellipsize(ctx, n.name, 150);
    const w = ctx.measureText(text).width + 12;
    const box = { x: p.x - w / 2, y: p.y - size * 0.85, w, h: size * 1.7 };
    const isMain = n.id === s.selected || n.id === s.hovered;
    if (!isMain && taken.some((o) => box.x < o.x + o.w && o.x < box.x + box.w && box.y < o.y + o.h && o.y < box.y + box.h)) continue;
    taken.push(box);
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, box.h / 2);
    ctx.fillStyle = hexAlpha(paper(s), 0.88);
    ctx.fill();
    ctx.strokeStyle = hexAlpha(nodeColor(n, s), isMain ? 1 : 0.55);
    ctx.lineWidth = isMain ? 1.8 : 1;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = ink(s);
    ctx.fillText(text, p.x, p.y + 0.5);
  }
  return hits.reverse();
}

export function hitCity(hits: CityHit[], x: number, y: number): string | null {
  const inside = (q: Pt[]) =>
    q.reduce((odd, a, i) => {
      const b = q[(i + 1) % q.length];
      return a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x ? !odd : odd;
    }, false);
  return hits.find((h) => h.faces.some(inside))?.id ?? null;
}
