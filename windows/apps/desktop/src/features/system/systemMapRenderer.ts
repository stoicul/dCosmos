import { drawArrowHead, drawPillLabel, hexAlpha } from "../canvas/graphGraphics";
import { FLOW_CARD_H, FLOW_CARD_W } from "./flowLayout";
import { drawCard, drawCompactCard, ellipsize, edgeLook, type FlowEdgeStyle, type FlowSceneState } from "./flowCanvasRenderer";
import type { FlowCardNode } from "./flowCanvasRenderer";
import type { MapFrame, SystemMap } from "./systemMap";

export interface Orbit {
  yaw: number;
  pitch: number;
  /** 1 shows the whole map. */
  zoom: number;
  panX: number;
  panY: number;
}

export const DEFAULT_ORBIT: Orbit = { yaw: -0.12, pitch: 1.02, zoom: 1, panX: 0, panY: 0 };
export const MIN_PITCH = 0.3;
export const MAX_PITCH = 1.5;

/** World size of the longer side of the map; keeps the perspective the same for every system. */
const WORLD = 900;
const CAMERA = 1500;
/** Height of a frame above the one it is in, and of a card above its frame, in layout units. */
const FRAME_LIFT = 26;
const CARD_LIFT = 34;
/** Below this size only the icon and the name of a card are readable. */
const COMPACT_BELOW = 0.72;
const FONT = "Inter, 'Segoe UI', sans-serif";

interface Projected {
  x: number;
  y: number;
  depth: number;
  scale: number;
}

function rotate(x: number, up: number, z: number, o: Pick<Orbit, "yaw" | "pitch">): Projected {
  const rx = x * Math.cos(o.yaw) - z * Math.sin(o.yaw);
  const rz = x * Math.sin(o.yaw) + z * Math.cos(o.yaw);
  const depth = rz * Math.cos(o.pitch) - up * Math.sin(o.pitch);
  const scale = CAMERA / Math.max(200, CAMERA + depth);
  return { x: rx * scale, y: -(rz * Math.sin(o.pitch) + up * Math.cos(o.pitch)) * scale, depth, scale };
}

export type Project = (x: number, y: number, up: number) => Projected;

/** Projection of layout coordinates to the screen. The whole map is in view at the `home` orbit. */
export function createProjection(map: Pick<SystemMap, "w" | "h">, orbit: Orbit, viewW: number, viewH: number, home: Orbit = DEFAULT_ORBIT): Project {
  const unit = WORLD / Math.max(1, map.w, map.h);
  const raw = (x: number, y: number, up: number, o: Pick<Orbit, "yaw" | "pitch">) =>
    rotate((x - map.w / 2) * unit, up * unit, (map.h / 2 - y) * unit, o);
  const corners = [0, map.w].flatMap((x) => [0, map.h].map((y) => raw(x, y, 0, home)));
  const [minX, maxX] = [Math.min(...corners.map((c) => c.x)), Math.max(...corners.map((c) => c.x))];
  const [minY, maxY] = [Math.min(...corners.map((c) => c.y)), Math.max(...corners.map((c) => c.y))];
  const cardUnit = FLOW_CARD_H * unit;
  const fit = Math.min(
    Math.max(80, viewW - 48) / (maxX - minX + cardUnit),
    Math.max(80, viewH - 96) / (maxY - minY + cardUnit * 1.4),
    // A small system is not blown up beyond the size its cards have in 2D.
    1.15 / unit
  );
  const s = fit * orbit.zoom;
  return (x, y, up) => {
    const p = raw(x, y, up, orbit);
    return {
      x: viewW / 2 + orbit.panX + (p.x - (minX + maxX) / 2) * s,
      y: viewH / 2 - 16 + orbit.panY + (p.y - (minY + maxY) / 2) * s,
      depth: p.depth,
      scale: p.scale * unit * s,
    };
  };
}

export interface SystemMapScene extends FlowSceneState {
  map: SystemMap;
  nodes: FlowCardNode[];
  edges: FlowEdgeStyle[];
  /** Frame of the project that is open, drawn stronger than the others. */
  openFrameId: string | null;
}

/** Draws the framed system as a tilted model. Returns hit rectangles on the screen. */
export function drawSystemMap(ctx: CanvasRenderingContext2D, s: SystemMapScene, at: Project) {
  const { map } = s;
  const frameById = new Map(map.frames.map((f) => [f.id, f]));
  const topOf = (f: MapFrame) => (f.depth + 1) * FRAME_LIFT;

  const outline = (pts: Projected[]) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  };
  const titles: Array<() => void> = [];
  for (const f of map.frames) {
    const corners = (up: number) =>
      [[f.x, f.y], [f.x + f.w, f.y], [f.x + f.w, f.y + f.h], [f.x, f.y + f.h]].map(([x, y]) => at(x, y, up));
    const top = corners(topOf(f));
    const bottom = corners(topOf(f) - FRAME_LIFT * 0.7);
    const isOpen = f.id === s.openFrameId;
    ctx.save();
    ctx.lineJoin = "round";
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      outline([top[i], top[j], bottom[j], bottom[i]]);
      ctx.fillStyle = s.isLight ? "#dbe3ef" : "#0b1020";
      ctx.fill();
      ctx.fillStyle = hexAlpha(f.color, 0.22);
      ctx.fill();
    }
    outline(top);
    ctx.fillStyle = s.isLight ? "#f8fafc" : "#10172a";
    ctx.fill();
    ctx.fillStyle = hexAlpha(f.color, isOpen ? 0.14 : 0.07);
    ctx.fill();
    ctx.strokeStyle = hexAlpha(f.color, isOpen ? 1 : 0.6);
    ctx.lineWidth = isOpen ? 2.4 : 1.4;
    ctx.stroke();
    ctx.restore();

    const p = at(f.x + 18, f.y + 26, topOf(f));
    const right = at(f.x + f.w - 10, f.y + 26, topOf(f));
    titles.push(() => {
      ctx.save();
      ctx.font = `700 ${Math.max(10, Math.min(20, 19 * p.scale)).toFixed(1)}px ${FONT}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = s.isLight ? "#1e293b" : "#e2e8f0";
      ctx.fillText(ellipsize(ctx, f.label, Math.max(24, right.x - p.x)), p.x, p.y);
      ctx.restore();
    });
  }
  titles.forEach((draw) => draw());

  const cards = s.nodes.flatMap((node) => {
    const p = map.pos.get(node.id);
    if (!p) return [];
    const c = at(p.x, p.y, p.depth * FRAME_LIFT + CARD_LIFT);
    const [w, h] = [FLOW_CARD_W * c.scale, FLOW_CARD_H * c.scale];
    return [{ node, c, rect: { id: node.id, x: c.x - w / 2, y: c.y - h / 2, w, h } }];
  });
  const rectOf = new Map(cards.map((c) => [c.node.id, c.rect]));

  /** Where an edge touches a card or a frame, in layout coordinates. */
  const endOf = (id: string, toward: string) => {
    const p = map.pos.get(id);
    if (p) return { x: p.x, y: p.y, up: p.depth * FRAME_LIFT + CARD_LIFT };
    const f = frameById.get(id);
    if (!f) return null;
    const t = map.pos.get(toward);
    const tf = frameById.get(toward);
    const o = t ?? (tf ? { x: tf.x + tf.w / 2, y: tf.y + tf.h / 2 } : null);
    if (!o) return null;
    const x = Math.max(f.x, Math.min(f.x + f.w, o.x));
    const y = Math.max(f.y, Math.min(f.y + f.h, o.y));
    if (x !== o.x || y !== o.y) return { x, y, up: topOf(f) };
    // The other end is inside this frame: leave through the nearest side.
    return { x: o.x - f.x < f.x + f.w - o.x ? f.x : f.x + f.w, y: o.y, up: topOf(f) };
  };

  const labels: Array<() => void> = [];
  const looks = s.edges.map((e) => ({ e, look: edgeLook(e, s) }));
  looks.sort((a, b) => Number(a.look.strong) - Number(b.look.strong));
  looks.forEach(({ e, look }, idx) => {
    const a = endOf(e.from, e.to);
    const b = endOf(e.to, e.from);
    if (!a || !b) return;
    const arch = Math.min(150, Math.hypot(b.x - a.x, b.y - a.y) * 0.2);
    const point = (u: number) =>
      at(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.up + (b.up - a.up) * u + arch * 4 * u * (1 - u));
    const pts = Array.from({ length: 33 }, (_, i) => point(i / 32));
    // Stop at the border of the card, so the arrow is visible.
    const goal = rectOf.get(e.to);
    let last = pts.length - 1;
    const hidden = (p: Projected) =>
      goal && p.x > goal.x - 2 && p.x < goal.x + goal.w + 2 && p.y > goal.y - 2 && p.y < goal.y + goal.h + 2;
    while (last > 1 && hidden(pts[last])) last--;

    ctx.save();
    ctx.globalAlpha = look.alpha;
    ctx.beginPath();
    pts.slice(0, last + 1).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (look.strong) {
      ctx.strokeStyle = hexAlpha(look.color, 0.25);
      ctx.lineWidth = 7;
      ctx.stroke();
    }
    if (e.dashed) ctx.setLineDash([6, 4]);
    ctx.strokeStyle = look.color;
    ctx.lineWidth = look.strong ? 2.6 : 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
    const [tip, prev] = [pts[last], pts[Math.max(0, last - 2)]];
    drawArrowHead(ctx, tip.x, tip.y, Math.atan2(tip.y - prev.y, tip.x - prev.x), look.color, look.strong ? 11 : 8);
    if (s.animateAt !== null && (look.strong || s.animateAll)) {
      const p = point((s.animateAt * 0.5 + idx * 0.13) % 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fillStyle = "#fde68a";
      ctx.fill();
    }
    ctx.restore();
    if (e.label && look.strong) {
      const m = pts[16];
      labels.push(() => {
        ctx.save();
        drawPillLabel(ctx, e.label!.length > 44 ? `${e.label!.slice(0, 43)}…` : e.label!, m.x, m.y, look.color, s.isLight, `600 11px ${FONT}`);
        ctx.restore();
      });
    }
  });

  cards.sort((a, b) => b.c.depth - a.c.depth);
  for (const { node, c } of cards) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.scale, c.scale);
    if (c.scale < COMPACT_BELOW) drawCompactCard(ctx, node, s, c.scale);
    else drawCard(ctx, node, { x: 0, y: 0 }, s);
    ctx.restore();
  }
  labels.forEach((draw) => draw());
  return cards.map((c) => c.rect);
}
