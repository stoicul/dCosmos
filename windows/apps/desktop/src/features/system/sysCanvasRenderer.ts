import type { ExecutionZone, DeployTarget, InfraComponent } from "../../bridge/types";
import { drawGlassCard, hexAlpha } from "../canvas/graphGraphics";
import { drawServiceIcon, inferServiceIcon, type ServiceIconKind } from "./serviceIcons";

export type SysRole =
  | "client"
  | "service"
  | "cli"
  | "database"
  | "queue"
  | "cloud"
  | "docs"
  | "trigger"
  | "decision"
  | "step"
  | "io"
  | "error"
  | "output";

export interface SysNode {
  id: string;
  label: string;
  subtitle: string;
  layer: 0 | 1 | 2;
  role: SysRole;
  zone?: ExecutionZone;
  zoneLabel?: string;
  subgraphId?: string;
  subgraphLabel?: string;
  /** Stands for a whole frame of the diagram that an arrow points at. */
  isGroup?: boolean;
  /** Id in the system diagram, set on cards shown around an opened project. */
  outsideId?: string;
  boundPath?: string;
  icon?: ServiceIconKind;
  color: string;
  /** Kind shown on the card when it is more specific than the role, e.g. "CACHE". */
  tag?: string;
  /** Set on cards for detected databases, queues and services. */
  infra?: InfraComponent;
  /** Cloud, company or device it runs on, in the Clouds layout. */
  place?: { id: string; label: string; color: string };
  /** Platforms this project is deployed to. */
  deployments?: DeployTarget[];
  repoPath?: string;
  scopePath?: string | null;
  filePath?: string | null;
  lineStart?: number | null;
  lineEnd?: number | null;
  codeSnippet?: string | null;
  bindings?: string[];
  drillTarget?: string | null;
  conditionExpr?: string | null;
  transformHint?: string | null;
  diffState?: "added" | "modified" | "removed";
  diffBadge?: string;
}

/** A frame of the diagram; frames can be nested. */
export interface SysGroup {
  id: string;
  label: string;
  parentId?: string;
  zone: ExecutionZone;
}

export interface SysEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: string;
}

export const ROLE_META: Record<SysRole, { label: string; color: string; bg: string }> = {
  client: { label: "CLIENT", color: "#facc15", bg: "#1f1d10" },
  service: { label: "SERVICE", color: "#818cf8", bg: "#131b32" },
  cli: { label: "CLI / TOOL", color: "#22d3ee", bg: "#0d2228" },
  database: { label: "DATA", color: "#34d399", bg: "#0d241f" },
  queue: { label: "QUEUE", color: "#fb923c", bg: "#27180d" },
  cloud: { label: "CLOUD", color: "#38bdf8", bg: "#0c2033" },
  docs: { label: "DOCS", color: "#c084fc", bg: "#1e1633" },
  trigger: { label: "TRIGGER", color: "#facc15", bg: "#241f0d" },
  decision: { label: "DECISION", color: "#c084fc", bg: "#231438" },
  step: { label: "LOGIC", color: "#818cf8", bg: "#131b32" },
  io: { label: "I/O", color: "#34d399", bg: "#0d241f" },
  error: { label: "ERROR", color: "#fb7185", bg: "#2b111a" },
  output: { label: "OUTPUT", color: "#38bdf8", bg: "#0c2233" },
};

export function displayRoleLabel(node: Pick<SysNode, "role" | "zone" | "icon" | "tag">): string {
  if (node.tag) return node.tag;
  if (node.role === "queue") {
    return node.zone === "local" ? "LOCAL BUS" : "QUEUE";
  }
  if (node.role === "database") {
    if (node.icon === "kv") return "CACHE";
    if (node.icon === "storage") return "STORAGE";
    return "DATA";
  }
  if (node.role === "service") {
    if (node.icon === "worker") return "COMPUTE";
    if (node.icon === "api") return "API";
    if (node.icon === "auth") return "AUTH";
    if (node.icon === "mail") return "MAIL";
    if (node.icon === "ai") return "AI";
    if (node.icon === "cron") return "CRON";
  }
  if (node.role === "cli") return "CI / IAC";
  return ROLE_META[node.role].label;
}

export function edgeColorForKind(kind: string | undefined, active: boolean): string {
  if (kind === "error") return active ? "#fb7185" : "rgba(251, 113, 133, 0.52)";
  if (kind === "branch_true") return active ? "#34d399" : "rgba(52, 211, 153, 0.55)";
  if (kind === "branch_false") return active ? "#fbbf24" : "rgba(251, 191, 36, 0.5)";
  if (kind === "io") return active ? "#38bdf8" : "rgba(56, 189, 248, 0.55)";
  if (kind === "async") return active ? "#fb923c" : "rgba(251, 146, 60, 0.65)";
  return active ? "#a5b4fc" : "rgba(129, 140, 248, 0.46)";
}

export function drawRoleNode(
  ctx: CanvasRenderingContext2D,
  node: SysNode,
  cx: number,
  cy: number,
  w: number,
  h: number,
  scale: number,
  selected: boolean,
  activeInTrace: boolean,
  dimmed: boolean,
  hovered = false,
  pulseAmt = 0,
  isLight = false
) {
  const meta = ROLE_META[node.role];
  const stroke = activeInTrace ? "#fde047" : selected ? "#fde047" : node.color || meta.color;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = Math.min(h / 2, 10 * scale);
  const clampedScale = Math.min(1.4, Math.max(0.6, scale));

  const traceNodeShape = () => {
    if (node.role === "client" || node.role === "trigger" || node.role === "output") {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h / 2);
    } else if (node.role === "decision") {
      const dx = w * 0.54;
      const dy = h * 0.62;
      ctx.beginPath();
      ctx.moveTo(cx, cy - dy);
      ctx.lineTo(cx + dx, cy);
      ctx.lineTo(cx, cy + dy);
      ctx.lineTo(cx - dx, cy);
      ctx.closePath();
    } else if (node.role === "queue" || node.role === "error") {
      const cut = Math.min(16 * scale, w * 0.16);
      ctx.beginPath();
      ctx.moveTo(x + cut, y);
      ctx.lineTo(x + w - cut, y);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(x + w - cut, y + h);
      ctx.lineTo(x + cut, y + h);
      ctx.lineTo(x, cy);
      ctx.closePath();
    } else if (node.role === "docs") {
      const fold = Math.min(12 * scale, w * 0.12);
      ctx.beginPath();
      ctx.moveTo(x + 4 * scale, y);
      ctx.lineTo(x + w - fold, y);
      ctx.lineTo(x + w, y + fold);
      ctx.lineTo(x + w, y + h - 4 * scale);
      ctx.quadraticCurveTo(x + w, y + h, x + w - 4 * scale, y + h);
      ctx.lineTo(x + 4 * scale, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - 4 * scale);
      ctx.lineTo(x, y + 4 * scale);
      ctx.quadraticCurveTo(x, y, x + 4 * scale, y);
      ctx.closePath();
    } else if (node.role === "cloud") {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, h * 0.42);
    } else {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    }
  };

  ctx.save();
  if (dimmed) {
    ctx.globalAlpha = 0.24;
  }

  if (node.role === "database" || node.role === "io") {
    const cap = Math.max(4, h * 0.17);
    const traceCylinder = () => {
      ctx.beginPath();
      ctx.ellipse(cx, y + cap, w / 2, cap, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(x + w, y + h - cap);
      ctx.ellipse(cx, y + h - cap, w / 2, cap, 0, 0, Math.PI);
      ctx.closePath();
    };
    drawGlassCard(ctx, {
      x,
      y,
      w,
      h,
      radius: r,
      headerHeight: 0,
      tint: stroke,
      isLight,
      selected,
      hovered,
      activePulse: activeInTrace ? 1 : pulseAmt,
      dimmed: false,
      customPath: traceCylinder,
    });
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, y + cap, w / 2, cap, 0, 0, Math.PI * 2);
    ctx.fillStyle = hexAlpha(stroke, isLight ? 0.2 : 0.26);
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (activeInTrace || selected ? 2 : 1.4) * clampedScale;
    ctx.stroke();
    ctx.restore();
  } else {
    const useCustom = node.role !== "service" && node.role !== "step";
    if (node.role === "cloud") {
      ctx.setLineDash([5 * scale, 3 * scale]);
    }
    drawGlassCard(ctx, {
      x,
      y,
      w,
      h,
      radius: r,
      headerHeight: useCustom ? 0 : Math.max(14, 18 * scale),
      tint: stroke,
      isLight,
      selected,
      hovered,
      activePulse: activeInTrace ? 1 : pulseAmt,
      dimmed: false,
      customPath: useCustom ? traceNodeShape : undefined,
    });
    ctx.setLineDash([]);

    if (node.role === "docs") {
      const fold = Math.min(12 * scale, w * 0.12);
      ctx.beginPath();
      ctx.moveTo(x + w - fold, y);
      ctx.lineTo(x + w - fold, y + fold);
      ctx.lineTo(x + w, y + fold);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.2 * clampedScale;
      ctx.stroke();
    }
  }

  if (scale >= 0.52) {
    ctx.font = `700 ${Math.max(6.5, 7.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.textAlign = node.role === "decision" ? "center" : "left";
    ctx.fillStyle = stroke;
    const baseTagX =
      node.role === "decision"
        ? cx
        : node.role === "queue" ||
          node.role === "client" ||
          node.role === "trigger" ||
          node.role === "error" ||
          node.role === "output"
        ? x + 16 * scale
        : x + 9 * scale;
    const tagY = node.role === "decision" ? cy - 11 * scale : y + 12 * scale;
    if (node.role !== "decision") {
      const iconKind = node.icon ?? inferServiceIcon(node.label, node.subtitle, node.role);
      const iconSize = Math.max(7, 9.5 * scale);
      drawServiceIcon(ctx, iconKind, baseTagX + iconSize * 0.45, tagY - 2.6 * scale, iconSize, stroke);
      ctx.fillText(displayRoleLabel(node), baseTagX + iconSize + 4 * scale, tagY);
    } else {
      ctx.fillText(displayRoleLabel(node), baseTagX, tagY);
    }

    if (node.drillTarget && node.role !== "decision") {
      ctx.textAlign = "right";
      ctx.fillStyle = "#fde047";
      ctx.fillText("↳ DRILL", x + w - 9 * scale, y + 12 * scale);
    }
  }

  ctx.textAlign = "center";
  ctx.fillStyle = isLight ? "#0f172a" : "#f8fafc";
  ctx.font = `600 ${Math.max(8, 10.5 * scale).toFixed(1)}px Inter, 'Segoe UI', sans-serif`;
  ctx.fillText(node.label.slice(0, 26), cx, cy + 3 * scale);

  if (scale >= 0.44) {
    ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
    ctx.font = `${Math.max(7, 8.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.fillText(node.subtitle.slice(0, 32), cx, cy + 15 * scale);
  }

  // Highlight modified/added nodes with a subtle diff ring and `+added/-removed` pill.
  if (node.diffState === "added" || node.diffState === "modified") {
    const diffColor = node.diffState === "added" ? "#34d399" : "#fbbf24";
    ctx.save();
    ctx.strokeStyle = hexAlpha(diffColor, 0.9);
    ctx.lineWidth = Math.max(1.4, 2 * clampedScale);
    ctx.setLineDash([4 * scale, 3 * scale]);
    traceNodeShape();
    ctx.stroke();
    ctx.setLineDash([]);
    if (node.diffBadge && scale >= 0.5) {
      ctx.font = `700 ${Math.max(6.5, 7.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
      const tw = ctx.measureText(node.diffBadge).width + 8 * scale;
      const th = 12 * scale;
      const bx = x + w - tw + 4 * scale;
      const by = y - th * 0.55;
      ctx.fillStyle = node.diffState === "added" ? "rgba(6, 78, 59, 0.94)" : "rgba(120, 53, 15, 0.94)";
      ctx.strokeStyle = diffColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, th, th / 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = node.diffState === "added" ? "#6ee7b7" : "#fde68a";
      ctx.textAlign = "center";
      ctx.fillText(node.diffBadge, bx + tw / 2, by + th * 0.72);
    }
    ctx.restore();
  }

  ctx.restore();
}

/** Computes a clean left-to-right topological DAG layout for 2D flow views. */
export function computeLogicFlowLayout2D(
  nodes: SysNode[],
  edges: SysEdge[],
  cssW: number,
  cssH: number
): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return pos;

  const outgoing = new Map<string, SysEdge[]>();
  const inDegree = new Map<string, number>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    inDegree.set(n.id, 0);
  }
  for (const e of edges) {
    outgoing.get(e.from)?.push(e);
    inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);
  }

  const colOf = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0 || n.role === "trigger" || n.role === "client") {
      if (!colOf.has(n.id)) {
        colOf.set(n.id, 0);
        queue.push(n.id);
      }
    }
  }
  if (queue.length === 0) {
    colOf.set(nodes[0].id, 0);
    queue.push(nodes[0].id);
  }

  let guard = 0;
  while (queue.length > 0 && guard < 400) {
    guard++;
    const cur = queue.shift()!;
    const c = colOf.get(cur) ?? 0;
    for (const e of outgoing.get(cur) ?? []) {
      const nextCol = c + 1;
      if (!colOf.has(e.to) || (colOf.get(e.to) ?? 0) < nextCol) {
        if (nextCol <= nodes.length) {
          colOf.set(e.to, nextCol);
          queue.push(e.to);
        }
      }
    }
  }

  const cols = new Map<number, SysNode[]>();
  for (const n of nodes) {
    const c = colOf.get(n.id) ?? 0;
    const list = cols.get(c) ?? [];
    list.push(n);
    cols.set(c, list);
  }

  const colKeys = Array.from(cols.keys()).sort((a, b) => a - b);
  const colSpacing = Math.max(
    215,
    Math.min(270, (cssW - 140) / Math.max(1, colKeys.length - 1 || 1))
  );
  const startX =
    colKeys.length <= 3 ? Math.max(130, (cssW - (colKeys.length - 1) * colSpacing) / 2) : 130;

  colKeys.forEach((ck, ci) => {
    const group = (cols.get(ck) ?? []).sort((a, b) => {
      const score = (r: SysRole) => (r === "error" ? 2 : r === "output" ? 1 : 0);
      return score(a.role) - score(b.role);
    });
    const x = startX + ci * colSpacing;
    const rowSpacing = 112;
    const totalH = (group.length - 1) * rowSpacing;
    const baseY = cssH * 0.48 - totalH / 2;
    group.forEach((n, ri) => {
      const errShift = group.length === 1 && n.role === "error" ? 95 : 0;
      pos.set(n.id, { x, y: baseY + ri * rowSpacing + errShift });
    });
  });

  return pos;
}
