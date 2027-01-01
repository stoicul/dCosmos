import { drawArrowHead, drawBezierComet, drawPillLabel, hexAlpha } from "../canvas/graphGraphics";
import { drawServiceIcon, type ServiceIconKind } from "./serviceIcons";
import { FLOW_CARD_H, FLOW_CARD_W, pointOnSegment, segmentControls, type FlowLayout, type FlowPoint } from "./flowLayout";
import type { ChangeMark } from "./codePaths";

export const CHANGE_COLOR = { modified: "#fbbf24", added: "#34d399" } as const;
export const DOWNSTREAM_COLOR = "#fb923c";
const PATH_COLOR = "#a5b4fc";
const FONT = "Inter, 'Segoe UI', sans-serif";
const MONO = "'JetBrains Mono', Consolas, monospace";

export interface FlowCardNode {
  id: string;
  label: string;
  subtitle: string;
  role: string;
  /** Short kind above the name, e.g. "QUEUE". */
  tag?: string;
  color: string;
  icon?: ServiceIconKind;
  canOpen: boolean;
}

export interface FlowEdgeStyle {
  id: string;
  from: string;
  to: string;
  label?: string;
  color: string;
  dashed: boolean;
  /** Stays inside one frame, so lines between frames stand out. */
  quiet?: boolean;
}

/** What is selected, highlighted and moving; the same for the 2D and the 3D drawing. */
export interface FlowSceneState {
  isLight: boolean;
  selectedId: string | null;
  hoveredId: string | null;
  /** Edges next to the hovered or selected card. */
  nearEdges: Set<string>;
  nearNodes: Set<string>;
  /** Highlighted path or trace, when there is one. */
  pathNodes: Set<string> | null;
  pathEdges: Set<string> | null;
  /** Step number by card, only for a real path. */
  stepNumbers: Map<string, number>;
  currentStepId: string | null;
  changes: Map<string, ChangeMark>;
  downstream: Set<string>;
  onlyChanges: boolean;
  filterMatches: Set<string> | null;
  /** Seconds; null when nothing should move. */
  animateAt: number | null;
  /** Animate every edge, not only the highlighted path. */
  animateAll: boolean;
}

export interface FlowScene extends FlowSceneState {
  nodes: FlowCardNode[];
  edges: FlowEdgeStyle[];
  layout: FlowLayout;
  offsets: Record<string, FlowPoint>;
}

/** Color and strength of an edge for the current selection. */
export function edgeLook(e: FlowEdgeStyle, s: FlowSceneState) {
  const onPath = s.pathEdges?.has(e.id) ?? false;
  const near = !s.pathEdges && s.nearEdges.has(e.id);
  const inChange =
    (s.changes.has(e.from) || s.downstream.has(e.from)) && (s.changes.has(e.to) || s.downstream.has(e.to));
  const dimmed = Boolean(
    (s.pathEdges && !onPath) ||
      (s.onlyChanges && !s.pathEdges && !inChange) ||
      (s.hoveredId && !s.pathEdges && !near) ||
      (s.filterMatches && !(s.filterMatches.has(e.from) && s.filterMatches.has(e.to)))
  );
  return {
    onPath,
    near,
    dimmed,
    strong: onPath || near,
    color: onPath ? PATH_COLOR : inChange && s.onlyChanges ? DOWNSTREAM_COLOR : e.color,
    alpha: dimmed ? 0.12 : onPath || near ? 1 : e.quiet ? 0.3 : 0.65,
  };
}

const ellipsisCache = new Map<string, string>();

export function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  const key = `${ctx.font}|${maxW}|${text}`;
  const hit = ellipsisCache.get(key);
  if (hit !== undefined) return hit;
  let out = text;
  if (ctx.measureText(text).width > maxW) {
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(`${text.slice(0, mid).trimEnd()}…`).width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    out = `${text.slice(0, lo).trimEnd()}…`;
  }
  if (ellipsisCache.size > 2000) ellipsisCache.clear();
  ellipsisCache.set(key, out);
  return out;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  right: number,
  cy: number,
  color: string
) {
  ctx.font = `700 10px ${MONO}`;
  const w = ctx.measureText(text).width + 12;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(right - w, cy - 8.5, w, 17, 8.5);
  ctx.fill();
  ctx.fillStyle = "#1c1405";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, right - w / 2, cy + 0.5);
}

/** Change badge for the 3D and lane layouts, which draw their own cards. */
export function drawChangeBadge(
  ctx: CanvasRenderingContext2D,
  mark: ChangeMark,
  rightX: number,
  topY: number
) {
  ctx.save();
  drawPill(ctx, mark.badge, rightX + 6, topY, CHANGE_COLOR[mark.state]);
  ctx.restore();
}

const CYLINDER_CAP = 7;
const HEX_CUT = 16;

/** Outline by role: stores are cylinders, messaging is a hexagon, people and apps are rounded. */
function traceCard(ctx: CanvasRenderingContext2D, role: string, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  if (role === "database") {
    const [cx, rx] = [x + w / 2, w / 2];
    ctx.ellipse(cx, y + CYLINDER_CAP, rx, CYLINDER_CAP, 0, Math.PI, Math.PI * 2);
    ctx.ellipse(cx, y + h - CYLINDER_CAP, rx, CYLINDER_CAP, 0, 0, Math.PI);
    ctx.closePath();
  } else if (role === "queue") {
    ctx.moveTo(x + HEX_CUT, y);
    ctx.lineTo(x + w - HEX_CUT, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - HEX_CUT, y + h);
    ctx.lineTo(x + HEX_CUT, y + h);
    ctx.lineTo(x, y + h / 2);
    ctx.closePath();
  } else {
    ctx.roundRect(x, y, w, h, role === "client" ? h / 2 : role === "cloud" ? 22 : 10);
  }
}

/** Outline, state and fill of a card. The caller restores the canvas. */
function drawCardShell(ctx: CanvasRenderingContext2D, n: FlowCardNode, p: FlowPoint, s: FlowSceneState) {
  const x = p.x - FLOW_CARD_W / 2;
  const y = p.y - FLOW_CARD_H / 2;
  const mark = s.changes.get(n.id);
  const isCurrent = n.id === s.currentStepId;
  const isSelected = n.id === s.selectedId;
  const isDownstream = s.downstream.has(n.id);

  const dimmed =
    (s.pathNodes && !s.pathNodes.has(n.id)) ||
    (s.filterMatches && !s.filterMatches.has(n.id)) ||
    (s.onlyChanges && !s.pathNodes && !mark && !isDownstream) ||
    (s.hoveredId && !s.pathNodes && !s.nearNodes.has(n.id));

  ctx.save();
  if (dimmed) ctx.globalAlpha = 0.2;

  if (isCurrent || isSelected) {
    traceCard(ctx, n.role, x - 4, y - 4, FLOW_CARD_W + 8, FLOW_CARD_H + 8);
    ctx.fillStyle = hexAlpha(isCurrent ? PATH_COLOR : n.color, 0.3);
    ctx.fill();
  }

  traceCard(ctx, n.role, x, y, FLOW_CARD_W, FLOW_CARD_H);
  ctx.fillStyle = s.isLight ? "#ffffff" : "#141b2e";
  ctx.fill();
  ctx.fillStyle = hexAlpha(n.color, s.isLight ? 0.07 : 0.1);
  ctx.fill();
  if (mark) {
    ctx.fillStyle = hexAlpha(CHANGE_COLOR[mark.state], 0.12);
    ctx.fill();
  }
  if (isDownstream && !mark) ctx.setLineDash([5, 4]);
  ctx.strokeStyle = mark
    ? CHANGE_COLOR[mark.state]
    : isDownstream
    ? DOWNSTREAM_COLOR
    : isCurrent || isSelected
    ? PATH_COLOR
    : hexAlpha(n.color, n.id === s.hoveredId ? 0.95 : 0.5);
  ctx.lineWidth = mark || isCurrent || isSelected ? 2 : 1.3;
  ctx.stroke();
  ctx.setLineDash([]);
  if (n.role === "database") {
    // Front rim of the lid.
    ctx.beginPath();
    ctx.ellipse(p.x, y + CYLINDER_CAP, FLOW_CARD_W / 2, CYLINDER_CAP, 0, 0, Math.PI);
    ctx.stroke();
  }

}

export function drawCard(ctx: CanvasRenderingContext2D, n: FlowCardNode, p: FlowPoint, s: FlowSceneState) {
  const x = p.x - FLOW_CARD_W / 2;
  const y = p.y - FLOW_CARD_H / 2;
  const mark = s.changes.get(n.id);
  const step = s.stepNumbers.get(n.id);
  const isCurrent = n.id === s.currentStepId;
  drawCardShell(ctx, n, p, s);

  const inset = n.role === "queue" || n.role === "client" ? 6 : 0;
  const iconX = x + 23 + inset;
  ctx.beginPath();
  ctx.roundRect(iconX - 13, p.y - 13, 26, 26, 7);
  ctx.fillStyle = hexAlpha(n.color, s.isLight ? 0.16 : 0.2);
  ctx.fill();
  if (n.role === "decision" || n.role === "error" || n.role === "output" || n.role === "trigger") {
    ctx.fillStyle = n.color;
    ctx.font = `700 15px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const glyph = { decision: "?", error: "!", output: "✓", trigger: "▶" }[n.role];
    ctx.fillText(glyph, iconX, p.y + 1);
  } else if (n.icon) {
    drawServiceIcon(ctx, n.icon, iconX, p.y, 15, n.color);
  }

  const textX = x + 44 + inset;
  const textW = FLOW_CARD_W - 44 - inset - (n.canOpen ? 24 : 12 + inset);
  // The tag takes the first line, so the name and subtitle move down.
  const down = n.tag ? (n.role === "database" ? 9 : 7) : 0;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  if (n.tag) {
    ctx.fillStyle = s.isLight ? "#334155" : n.color;
    ctx.font = `700 9.5px ${MONO}`;
    ctx.fillText(ellipsize(ctx, n.tag, textW), textX, p.y - 17 + down);
  }
  ctx.fillStyle = s.isLight ? "#0f172a" : "#f8fafc";
  ctx.font = `600 13px ${FONT}`;
  ctx.fillText(ellipsize(ctx, n.label, textW), textX, (n.subtitle ? p.y - 2 : p.y + 5) + down);
  if (n.subtitle) {
    ctx.fillStyle = s.isLight ? "#475569" : "#a3b1c9";
    ctx.font = `10.5px ${FONT}`;
    ctx.fillText(ellipsize(ctx, n.subtitle, textW), textX, p.y + 14 + down);
  }
  if (n.canOpen) {
    ctx.strokeStyle = s.isLight ? "#64748b" : "#94a3b8";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    const cx = x + FLOW_CARD_W - 14;
    ctx.moveTo(cx - 2.5, p.y - 5);
    ctx.lineTo(cx + 2.5, p.y);
    ctx.lineTo(cx - 2.5, p.y + 5);
    ctx.stroke();
  }

  if (mark) drawPill(ctx, mark.badge, x + FLOW_CARD_W - 8, y, CHANGE_COLOR[mark.state]);

  if (step !== undefined) {
    ctx.beginPath();
    ctx.arc(x + 4, y + 2, 11, 0, Math.PI * 2);
    ctx.fillStyle = isCurrent ? "#c7d2fe" : "#4f46e5";
    ctx.fill();
    ctx.fillStyle = isCurrent ? "#1e1b4b" : "#ffffff";
    ctx.font = `700 11px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(step), x + 4, y + 2.5);
  }
  ctx.restore();
}

/** Splits a name into at most `max` lines that fit; the last one may be cut. */
function wrapName(ctx: CanvasRenderingContext2D, text: string, maxW: number, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  const words = text.split(/\s+/);
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (!line || ctx.measureText(next).width <= maxW) {
      line = next;
    } else if (lines.length === max - 1) {
      line = [line, ...words.slice(i)].join(" ");
      break;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  return [...lines, line].map((l) => ellipsize(ctx, l, maxW));
}

/** Card around the origin for small scales: only the icon and the name, in larger text. */
export function drawCompactCard(ctx: CanvasRenderingContext2D, n: FlowCardNode, s: FlowSceneState, scale: number) {
  drawCardShell(ctx, n, { x: 0, y: 0 }, s);
  const inset = n.role === "queue" || n.role === "client" ? 8 : 0;
  const left = -FLOW_CARD_W / 2 + 10 + inset;
  const middle = n.role === "database" ? 5 : 0;
  if (n.icon) drawServiceIcon(ctx, n.icon, left + 13, middle, 24, n.color);
  const size = Math.max(14, Math.min(21, 10.5 / scale));
  ctx.font = `600 ${size.toFixed(1)}px ${FONT}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = s.isLight ? "#0f172a" : "#f8fafc";
  // "Caddy · reverse proxy": the first part is the name.
  const lines = wrapName(ctx, n.label.split(" · ")[0], FLOW_CARD_W - 46 - inset * 2, size > 19 ? 2 : 3);
  lines.forEach((line, i) => {
    ctx.fillText(line, left + 32, middle + (i - (lines.length - 1) / 2) * size * 1.12);
  });
  const mark = s.changes.get(n.id);
  if (mark) drawPill(ctx, mark.badge, FLOW_CARD_W / 2 - 8, -FLOW_CARD_H / 2, CHANGE_COLOR[mark.state]);
  ctx.restore();
}

/** Draws the left-to-right flow. Returns hit rectangles in world coordinates. */
export function drawFlowScene(ctx: CanvasRenderingContext2D, s: FlowScene) {
  const at = (id: string): FlowPoint => {
    const p = s.layout.pos.get(id)!;
    const o = s.offsets[id];
    return o ? { x: p.x + o.x, y: p.y + o.y } : p;
  };
  const focusLabels: Array<() => void> = [];

  for (const f of s.layout.frames ?? []) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(f.minX, f.minY, f.maxX - f.minX, f.maxY - f.minY, 18);
    ctx.fillStyle = hexAlpha(f.color, s.isLight ? 0.08 : 0.06);
    ctx.fill();
    ctx.strokeStyle = hexAlpha(f.color, s.isLight ? 0.9 : 0.55);
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = s.isLight ? "#1e293b" : "#e2e8f0";
    ctx.font = `700 17px ${FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(ellipsize(ctx, f.label, f.maxX - f.minX - 48), f.minX + 26, f.minY + 40);
    ctx.restore();
  }

  const frame = s.layout.frame;
  if (frame) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(frame.minX, frame.minY, frame.maxX - frame.minX, frame.maxY - frame.minY, 18);
    ctx.fillStyle = hexAlpha(PATH_COLOR, 0.05);
    ctx.fill();
    ctx.strokeStyle = hexAlpha(s.isLight ? "#4f46e5" : PATH_COLOR, 0.6);
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = s.isLight ? "#1e293b" : "#e2e8f0";
    ctx.font = `700 14px ${FONT}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(ellipsize(ctx, frame.label, frame.maxX - frame.minX - 36), frame.minX + 18, frame.minY + 24);
    ctx.restore();
  }

  // Focused edges go last so nothing crosses over them.
  const ordered = [...s.edges].sort(
    (a, b) => Number(edgeLook(a, s).strong) - Number(edgeLook(b, s).strong)
  );

  ordered.forEach((e, idx) => {
    const base = s.layout.routes.get(e.id);
    if (!base) return;
    const direction = s.layout.sideEdges?.has(e.id) ? "lr" : s.layout.direction;
    const from = s.offsets[e.from];
    const to = s.offsets[e.to];
    const pts = base.map((p, i) => {
      const o = i === 0 ? from : i === base.length - 1 ? to : undefined;
      return o ? { x: p.x + o.x, y: p.y + o.y } : p;
    });
    const { onPath, near, dimmed, color, alpha } = edgeLook(e, s);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [c1, c2] = segmentControls(pts[i], pts[i + 1], direction);
      ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, pts[i + 1].x, pts[i + 1].y);
    }
    if (onPath) {
      ctx.strokeStyle = hexAlpha(color, 0.28);
      ctx.lineWidth = 8;
      ctx.stroke();
    }
    if (e.dashed) ctx.setLineDash([6, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = onPath ? 3 : near ? 2.6 : 1.8;
    ctx.stroke();
    ctx.setLineDash([]);
    const tip = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const angle = direction === "lr" ? (tip.x >= prev.x ? 0 : Math.PI) : ((tip.y >= prev.y ? 1 : -1) * Math.PI) / 2;
    drawArrowHead(ctx, tip.x, tip.y, angle, color, onPath ? 13 : 11);

    if (s.animateAt !== null && (onPath || near || s.animateAll)) {
      const seg = (s.animateAt * 0.7 + idx * 0.13) % (pts.length - 1);
      const i = Math.floor(seg);
      const [a, b] = [pts[i], pts[i + 1]];
      const [c1, c2] = segmentControls(a, b, direction);
      drawBezierComet(ctx, a, c1, c2, b, seg - i, "#fde68a", 3);
    }

    const label = s.layout.labels.get(e.id);
    if (label && !dimmed && (!label.crowded || onPath || near)) {
      // A dragged card moves its edges, so the precomputed spot no longer applies.
      const pos = from || to ? pointOnSegment(pts[0], pts[1], 0.5, direction) : label;
      const draw = () => {
        ctx.save();
        drawPillLabel(ctx, label.text, pos.x, pos.y, color, s.isLight, `600 10px ${MONO}`);
        ctx.restore();
      };
      focusLabels.push(draw);
    }
    ctx.restore();
  });

  const rects: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
  for (const n of s.nodes) {
    if (!s.layout.pos.has(n.id)) continue;
    const p = at(n.id);
    drawCard(ctx, n, p, s);
    rects.push({
      id: n.id,
      x: p.x - FLOW_CARD_W / 2,
      y: p.y - FLOW_CARD_H / 2,
      w: FLOW_CARD_W,
      h: FLOW_CARD_H,
    });
  }
  focusLabels.forEach((draw) => draw());
  return rects;
}
