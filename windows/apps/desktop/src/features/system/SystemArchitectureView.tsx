import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BookOpen,
  Box,
  Boxes,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  GitBranch,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  Sparkles,
  Zap,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type {
  ElementInternals,
  ExecutionZone,
  ExplainMode,
  ImpactedArtifactReport,
  LocalAiCli,
  LogicFlowEdge,
  LogicFlowGraph,
  LogicFlowNode,
  LogicNodeRole,
  ScreenMemoryNote,
} from "../../bridge/types";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { CanvasContextMenu, type ContextMenuItem } from "../../components/CanvasContextMenu";
import { buildThemeCssVars, resolveEffectiveAppearance, resolveTheme } from "../settings/themes";
import { DocReaderView } from "../docs-studio/DocReaderView";
import {
  getActiveWorkspaceProjects,
  resolveDocsRepoConfig,
  useAppStore,
} from "../../stores/appStore";
import {
  dampValue,
  drawArrowHead,
  drawBezierComet,
  drawBlueprintGrid,
  drawGlassCard,
  drawPillLabel,
  drawPortPin,
  hexAlpha,
  zoomCameraAtPoint,
} from "../canvas/graphGraphics";
import {
  drawServiceIcon,
  inferServiceIcon,
  parseIconDirectives,
  type ServiceIconKind,
} from "./serviceIcons";
import {
  computeSystemSlice,
  inferExecutionZone,
  normalizeZoneKind,
  parseZoneDirectives,
  ZONE_STYLE,
} from "./systemTopology";
import { parseParamValue, simulateLogicTrace } from "./traceSimulator";

type SysRole =
  | "client"
  | "service"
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

interface SysNode {
  id: string;
  label: string;
  subtitle: string;
  layer: 0 | 1 | 2;
  role: SysRole;
  zone?: ExecutionZone;
  zoneLabel?: string;
  icon?: ServiceIconKind;
  color: string;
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
}

interface SysEdge {
  id: string;
  from: string;
  to: string;
  label?: string;
  kind?: string;
}

const ROLE_META: Record<SysRole, { label: string; color: string; bg: string }> = {
  client: { label: "CLIENT", color: "#facc15", bg: "#1f1d10" },
  service: { label: "SERVICE", color: "#818cf8", bg: "#131b32" },
  database: { label: "DATA", color: "#34d399", bg: "#0d241f" },
  queue: { label: "BUS", color: "#fb923c", bg: "#27180d" },
  cloud: { label: "CLOUD", color: "#38bdf8", bg: "#0c2033" },
  docs: { label: "DOCS", color: "#c084fc", bg: "#1e1633" },
  trigger: { label: "TRIGGER", color: "#facc15", bg: "#241f0d" },
  decision: { label: "DECISION", color: "#c084fc", bg: "#231438" },
  step: { label: "LOGIC", color: "#818cf8", bg: "#131b32" },
  io: { label: "I/O", color: "#34d399", bg: "#0d241f" },
  error: { label: "ERROR", color: "#fb7185", bg: "#2b111a" },
  output: { label: "OUTPUT", color: "#38bdf8", bg: "#0c2233" },
};

function classifyRole(label: string, shape: string): { role: SysRole; layer: 0 | 1 | 2 } {
  const low = label.toLowerCase();
  if (shape.startsWith("{")) {
    return { role: "decision", layer: 0 };
  }
  if (
    low.includes("user") ||
    low.includes("client") ||
    low.includes("browser") ||
    low.includes("edge") ||
    low.includes("trigger") ||
    low.includes("incoming") ||
    shape.startsWith("([")
  ) {
    return { role: "client", layer: 0 };
  }
  if (low.includes("error") || low.includes("reject") || low.includes("fail") || low.includes("catch")) {
    return { role: "error", layer: 2 };
  }
  if (
    low.includes("db") ||
    low.includes("database") ||
    low.includes("postgres") ||
    low.includes("mysql") ||
    low.includes("sqlite") ||
    low.includes("redis") ||
    low.includes("mongo") ||
    low.includes("cache") ||
    low.includes("kv") ||
    low.includes("d1") ||
    low.includes("r2") ||
    shape.startsWith("[(")
  ) {
    return { role: "database", layer: 2 };
  }
  if (
    low.includes("queue") ||
    low.includes("kafka") ||
    low.includes("bus") ||
    low.includes("mcp") ||
    low.includes("event") ||
    low.includes("git")
  ) {
    return { role: "queue", layer: 2 };
  }
  if (low.includes("doc") || low.includes("markdown") || low.includes("mermaid") || low.includes("wiki")) {
    return { role: "docs", layer: 2 };
  }
  if (
    low.includes("cloud") ||
    low.includes("aws") ||
    low.includes("azure") ||
    low.includes("gcp") ||
    low.includes("external") ||
    (low.includes("api") && (low.includes("3rd") || low.includes("ext")))
  ) {
    return { role: "cloud", layer: 2 };
  }
  return { role: "service", layer: 1 };
}

function logicRoleToSysRole(role: LogicNodeRole): SysRole {
  switch (role) {
    case "trigger":
      return "trigger";
    case "decision":
      return "decision";
    case "step":
      return "step";
    case "io":
      return "io";
    case "error":
      return "error";
    case "output":
      return "output";
  }
}

function clampLayer(layer: number): 0 | 1 | 2 {
  if (layer <= 0) return 0;
  if (layer === 1) return 1;
  return 2;
}

function mapLogicNodes(nodes: LogicFlowNode[]): SysNode[] {
  return nodes.map((n) => {
    const role = logicRoleToSysRole(n.role);
    const meta = ROLE_META[role];
    return {
      id: n.id,
      label: n.label,
      subtitle: n.detail,
      layer: clampLayer(n.layer),
      role,
      icon: inferServiceIcon(n.label, n.detail, role),
      color: meta.color,
      filePath: n.filePath,
      lineStart: n.lineStart,
      lineEnd: n.lineEnd,
      codeSnippet: n.codeSnippet,
      bindings: n.bindings,
      drillTarget: n.drillTarget,
      conditionExpr: n.conditionExpr,
      transformHint: n.transformHint,
    };
  });
}

function mapLogicEdges(edges: LogicFlowEdge[]): SysEdge[] {
  return edges.map((e) => ({
    id: e.id,
    from: e.from,
    to: e.to,
    label: e.label ?? undefined,
    kind: e.kind,
  }));
}

function edgeColorForKind(kind: string | undefined, active: boolean): string {
  if (kind === "error") return active ? "#fb7185" : "rgba(251, 113, 133, 0.52)";
  if (kind === "branch_true") return active ? "#34d399" : "rgba(52, 211, 153, 0.55)";
  if (kind === "branch_false") return active ? "#fbbf24" : "rgba(251, 191, 36, 0.5)";
  if (kind === "io") return active ? "#38bdf8" : "rgba(56, 189, 248, 0.55)";
  return active ? "#a5b4fc" : "rgba(129, 140, 248, 0.46)";
}

function drawRoleNode(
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
      ctx.fillText(meta.label, baseTagX + iconSize + 4 * scale, tagY);
    } else {
      ctx.fillText(meta.label, baseTagX, tagY);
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
  ctx.fillText(node.label.slice(0, 21), cx, cy + 3 * scale);

  if (scale >= 0.44) {
    ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
    ctx.font = `${Math.max(7, 8.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.fillText(node.subtitle.slice(0, 23), cx, cy + 15 * scale);
  }

  ctx.restore();
}

function parseMermaidTopology(rawMd: string): { nodes: SysNode[]; edges: SysEdge[] } {
  const start = rawMd.indexOf("```mermaid");
  if (start === -1) return { nodes: [], edges: [] };
  const after = rawMd.indexOf("\n", start);
  const end = rawMd.indexOf("```", after);
  if (after === -1 || end === -1) return { nodes: [], edges: [] };
  const block = rawMd.slice(after + 1, end);
  const iconOverrides = parseIconDirectives(block);
  const zoneOverrides = parseZoneDirectives(block);

  const nodeMap = new Map<string, SysNode>();
  const edges: SysEdge[] = [];
  let activeSubgraph: { id: string; kind: ExecutionZone; label: string } | null = null;

  const ensureNode = (rawId: string, rawLabel?: string, shape = ""): string => {
    const id = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id) return "";
    if (!nodeMap.has(id)) {
      const label = (rawLabel ?? id).replace(/^["']|["']$/g, "").trim() || id;
      const { role, layer } = classifyRole(label, shape);
      const meta = ROLE_META[role];
      const subtitle = role === "client" ? "entry" : role === "service" ? "service" : meta.label.toLowerCase();
      const zone = activeSubgraph?.kind ?? inferExecutionZone(label, subtitle, role);
      const zoneLabel = activeSubgraph?.label ?? ZONE_STYLE[zone].label;
      nodeMap.set(id, {
        id,
        label,
        subtitle,
        layer,
        role,
        zone,
        zoneLabel,
        icon: iconOverrides.get(id) ?? inferServiceIcon(label, subtitle, role),
        color: meta.color,
      });
    } else if (activeSubgraph) {
      const existing = nodeMap.get(id)!;
      existing.zone = activeSubgraph.kind;
      existing.zoneLabel = activeSubgraph.label;
    }
    return id;
  };

  let edgeIdx = 0;
  for (const line of block.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith("%%") ||
      trimmed.startsWith("flowchart") ||
      trimmed.startsWith("graph")
    ) {
      continue;
    }
    if (trimmed.startsWith("subgraph ")) {
      const rest = trimmed.slice("subgraph ".length).trim();
      const sgMatch = /^([a-zA-Z0-9_-]+)(?:\s*\["?([^"\]]*)"?\])?/.exec(rest);
      if (sgMatch) {
        const sgId = sgMatch[1];
        const rawLabel = sgMatch[2]?.trim();
        const ov = zoneOverrides.get(sgId);
        const kind =
          ov?.kind ??
          normalizeZoneKind(rawLabel ?? "") ??
          normalizeZoneKind(sgId) ??
          inferExecutionZone(rawLabel ?? sgId);
        activeSubgraph = {
          id: sgId,
          kind,
          label: ov?.label ?? rawLabel ?? ZONE_STYLE[kind].label,
        };
      }
      continue;
    }
    if (trimmed === "end") {
      activeSubgraph = null;
      continue;
    }
    const edgeMatch =
      /^([a-zA-Z0-9_-]+)(?:\s*(\[\([^\]]*\)\]|\(\[[^\]]*\]\)|\{[^}]*\}|\[[^\]]*\]|\([^)]*\)))?\s*(?:-->|-.->|==>)(?:\|([^|]*)\|)?\s*([a-zA-Z0-9_-]+)(?:\s*(\[\([^\]]*\)\]|\(\[[^\]]*\]\)|\{[^}]*\}|\[[^\]]*\]|\([^)]*\)))?/.exec(
        trimmed
      );
    if (edgeMatch) {
      const [, aId, aShape = "", eLabel, bId, bShape = ""] = edgeMatch;
      const cleanLabel = (s: string) =>
        s
          .replace(/^\[\(/, "")
          .replace(/\)\]$/, "")
          .replace(/^\(\[/, "")
          .replace(/\]\)$/, "")
          .replace(/^\{/, "")
          .replace(/\}$/, "")
          .replace(/^\[/, "")
          .replace(/\]$/, "")
          .replace(/^\(/, "")
          .replace(/\)$/, "");
      const from = ensureNode(aId, aShape ? cleanLabel(aShape) : undefined, aShape);
      const to = ensureNode(bId, bShape ? cleanLabel(bShape) : undefined, bShape);
      if (from && to) {
        const lbl = eLabel?.trim() || undefined;
        const lowLbl = lbl?.toLowerCase() ?? "";
        const kind =
          lowLbl.includes("err") || lowLbl.includes("reject")
            ? "error"
            : lowLbl === "yes" || lowLbl === "true"
            ? "branch_true"
            : lowLbl === "no" || lowLbl === "false"
            ? "branch_false"
            : "flow";
        edges.push({ id: `m_${edgeIdx++}_${from}_${to}`, from, to, label: lbl, kind });
      }
    }
  }

  return { nodes: Array.from(nodeMap.values()), edges };
}

function project3D(
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  zoom: number,
  cx: number,
  cy: number
): { sx: number; sy: number; depth: number; scale: number } {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const rx = x * cosY - z * sinY;
  const rz = x * sinY + z * cosY;
  const ry = y * cosP - rz * sinP;
  const rz2 = y * sinP + rz * cosP;

  const fov = 760;
  const dist = fov + rz2 + 420;
  const scale = (fov / Math.max(120, dist)) * zoom;
  return {
    sx: cx + rx * scale,
    sy: cy + ry * scale,
    depth: rz2,
    scale,
  };
}

/** Computes a clean left-to-right topological DAG layout for 2D Logic Flow views. */
function computeLogicFlowLayout2D(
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
    if ((inDegree.get(n.id) ?? 0) === 0 || n.role === "trigger") {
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

  while (queue.length > 0) {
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

  // Group into columns; put error branches lower in their column so happy path stays horizontal
  const cols = new Map<number, SysNode[]>();
  for (const n of nodes) {
    const c = colOf.get(n.id) ?? 0;
    const list = cols.get(c) ?? [];
    list.push(n);
    cols.set(c, list);
  }

  const colKeys = Array.from(cols.keys()).sort((a, b) => a - b);
  const colSpacing = Math.max(215, Math.min(270, (cssW - 140) / Math.max(1, colKeys.length - 1 || 1)));
  const startX = colKeys.length <= 3 ? Math.max(130, (cssW - (colKeys.length - 1) * colSpacing) / 2) : 130;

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

export const SystemArchitectureView: React.FC = () => {
  const allWorkspaces = useAppStore((s) => s.workspaces);
  const settings = useAppStore((s) => s.settings);
  const activeGroup = (settings.workspaceGroups ?? []).find(
    (g) => g.id === settings.activeWorkspaceId
  );
  const workspaces = useMemo(
    () => getActiveWorkspaceProjects(allWorkspaces, settings),
    [allWorkspaces, settings]
  );
  const activeRepo = useAppStore((s) => s.activeRepo);
  const docs = useAppStore((s) => s.docs);
  const openRepo = useAppStore((s) => s.openRepo);
  const refreshActiveRepo = useAppStore((s) => s.refreshActiveRepo);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const showToast = useAppStore((s) => s.showToast);
  const drillStack = useAppStore((s) => s.systemDrillStack);
  const setDrillStack = useAppStore((s) => s.setSystemDrillStack);

  const docsStorage = useMemo(
    () => resolveDocsRepoConfig(settings, workspaces, activeRepo),
    [settings, workspaces, activeRepo]
  );
  const systemDocsRepo = docsStorage.docsRepoPath;
  const pinnedElementDocsRepo = docsStorage.isPinned ? docsStorage.docsRepoPath : null;

  const [renderMode, setRenderMode] = useState<"2d" | "3d">("3d");
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clis, setClis] = useState<LocalAiCli[]>([]);
  const [selectedCli, setSelectedCli] = useState<string>("");
  const [explainMode, setExplainMode] = useState<ExplainMode>("summary");
  const [generating, setGenerating] = useState(false);
  const [archRaw, setArchRaw] = useState<string>("");

  // Screen Memory Notes (.dcosmos/notes/<slug>.md with blake3 staleness detection)
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryNote, setMemoryNote] = useState<ScreenMemoryNote | null>(null);
  const [memoryDraft, setMemoryDraft] = useState("");
  const [memoryEditing, setMemoryEditing] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);

  // Multi-depth drill-down data (stack lives in appStore so view switches preserve context)
  const [internalsData, setInternalsData] = useState<ElementInternals | null>(null);
  const [logicData, setLogicData] = useState<LogicFlowGraph | null>(null);
  const [loadingDrill, setLoadingDrill] = useState(false);
  const [aiFlowRaw, setAiFlowRaw] = useState<string>("");
  const [useAiFlowOverlay, setUseAiFlowOverlay] = useState(false);

  // Interactive path tracing & step-through state
  const [traceSeedId, setTraceSeedId] = useState<string | null>(null);
  const [traceStepIdx, setTraceStepIdx] = useState<number>(0);
  const [tracePlaying, setTracePlaying] = useState<boolean>(false);
  const [traceInputsOpen, setTraceInputsOpen] = useState<boolean>(false);
  const [paramDrafts, setParamDrafts] = useState<Record<string, string>>({});
  const [activeTraceInputs, setActiveTraceInputs] = useState<Record<string, unknown> | null>(null);

  // Camera, orbit & interactive hover/flow state
  const [orbit, setOrbit] = useState({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  const [camera2D, setCamera2D] = useState({ x: 0, y: 0, zoom: 1 });
  const [liveFlow, setLiveFlow] = useState(true);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const orbitRef = useRef({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  const targetOrbitRef = useRef({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  const camera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const targetCamera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const hoveredNodeIdRef = useRef<string | null>(null);

  const syncOrbit = useCallback((next: { yaw: number; pitch: number; zoom: number }, immediate = false) => {
    targetOrbitRef.current = next;
    if (immediate) orbitRef.current = next;
    setOrbit(next);
  }, []);

  const syncCamera2D = useCallback((next: { x: number; y: number; zoom: number }, immediate = false) => {
    targetCamera2DRef.current = next;
    if (immediate) camera2DRef.current = next;
    setCamera2D(next);
  }, []);

  const [nodeOffsets, setNodeOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const [sliceHops, setSliceHops] = useState<1 | 2 | "full">(2);
  const [groupMode, setGroupMode] = useState<"zones" | "roles">("roles");
  const [quickFilter, setQuickFilter] = useState<string>("");
  const [commitDrift, setCommitDrift] = useState<ImpactedArtifactReport | null>(null);
  const [syncingDrift, setSyncingDrift] = useState<boolean>(false);
  const [driftBannerDismissed, setDriftBannerDismissed] = useState<boolean>(false);
  const [forceShowArchDoc, setForceShowArchDoc] = useState<boolean>(false);
  const quickFilterRef = useRef<HTMLInputElement | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; nodeId: string | null } | null>(
    null
  );

  const currentCrumb = drillStack[drillStack.length - 1] ?? { kind: "system", label: "System" };

  // Rehydrate internals/logic data if the component remounted after switching to C4/Sequence/etc.
  useEffect(() => {
    if (currentCrumb.kind === "internals") {
      if (
        !internalsData ||
        internalsData.elementName !== currentCrumb.elementName ||
        internalsData.repoRoot !== currentCrumb.repoPath
      ) {
        void dcosmosBridge
          .inspectElementInternals(
            currentCrumb.repoPath,
            currentCrumb.elementName,
            currentCrumb.scopePath
          )
          .then(setInternalsData)
          .catch((err) => showToast(String(err)));
      }
    } else if (currentCrumb.kind === "logic") {
      if (
        !logicData ||
        logicData.handlerId !== currentCrumb.handlerId ||
        logicData.repoRoot !== currentCrumb.repoPath
      ) {
        setRenderMode("2d");
        void dcosmosBridge
          .inspectElementLogic(
            currentCrumb.repoPath,
            currentCrumb.elementName,
            currentCrumb.handlerId
          )
          .then(setLogicData)
          .catch((err) => showToast(String(err)));
      }
    }
  }, [currentCrumb, internalsData, logicData, showToast]);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen]);

  // Press `/` inside System View to jump straight into Quick Filter (no blind exploration)
  useEffect(() => {
    const onSlash = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        quickFilterRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onSlash);
    return () => window.removeEventListener("keydown", onSlash);
  }, []);

  // Fast zero-spawn commit drift check across active workspace projects
  useEffect(() => {
    const paths = workspaces.map((w) => w.path);
    if (paths.length === 0 && activeRepo) paths.push(activeRepo);
    if (paths.length === 0) return;
    let cancelled = false;
    void dcosmosBridge
      .getWorkspaceCommitDrift(paths, systemDocsRepo)
      .then((rep) => {
        if (!cancelled) setCommitDrift(rep);
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, [workspaces, activeRepo, systemDocsRepo, archRaw, memoryNote]);

  const handleSyncImpacted = async (withAi = false) => {
    const paths = workspaces.map((w) => w.path);
    if (paths.length === 0 && activeRepo) paths.push(activeRepo);
    if (paths.length === 0) return;
    if (withAi) {
      useAppStore.getState().setDebugConsoleOpen(true);
    }
    setSyncingDrift(true);
    try {
      const cliToUse = withAi ? selectedCli || null : null;
      if (withAi && cliToUse) {
        showToast(`Updating impacted docs via ${cliToUse} delta prompt…`);
      }
      const rep = await dcosmosBridge.syncImpactedArtifacts(paths, systemDocsRepo, cliToUse);
      setCommitDrift(rep);
      setDriftBannerDismissed(false);
      showToast(rep.message);
      await refreshActiveRepo();
    } catch (err) {
      showToast(String(err));
    } finally {
      setSyncingDrift(false);
    }
  };

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<
    | { mode: "orbit"; x: number; y: number; yaw: number; pitch: number }
    | { mode: "pan2d"; x: number; y: number; cx: number; cy: number }
    | { mode: "node2d"; nodeId: string; x: number; y: number; ox: number; oy: number }
    | null
  >(null);
  const nodeRects2DRef = useRef<Array<{ id: string; x: number; y: number; w: number; h: number }>>([]);
  const nodeRects3DRef = useRef<Array<{ id: string; x: number; y: number; w: number; h: number }>>([]);

  const sysDoc = useMemo(
    () =>
      docs.find((d) => {
        const p = d.relPath.toLowerCase();
        return (
          p === "docs/architecture.md" ||
          p === "docs/system-map.md" ||
          p.endsWith("/architecture.md") ||
          p.endsWith("/system-map.md")
        );
      }) ?? null,
    [docs]
  );

  useEffect(() => {
    void dcosmosBridge.detectLocalAiClis().then((list) => {
      setClis(list);
      const firstAvail = list.find((c) => c.available);
      if (firstAvail) setSelectedCli(firstAvail.id);
    });
  }, []);

  useEffect(() => {
    const archTargetRepo = systemDocsRepo ?? activeRepo;
    if (!archTargetRepo) {
      setArchRaw("");
      return;
    }
    const relPath =
      archTargetRepo === activeRepo && sysDoc ? sysDoc.relPath : "docs/architecture.md";
    let cancelled = false;
    void dcosmosBridge
      .readDocFile(archTargetRepo, relPath)
      .then((raw) => {
        if (!cancelled) setArchRaw(raw);
      })
      .catch(() => {
        if (!cancelled) setArchRaw("");
      });
    return () => {
      cancelled = true;
    };
  }, [systemDocsRepo, activeRepo, sysDoc]);

  // Load AI flow markdown when available at deeper levels
  const activeAiDocPath =
    currentCrumb.kind === "logic"
      ? logicData?.aiFlowDocPath ?? null
      : currentCrumb.kind === "internals"
      ? internalsData?.aiFlowDocPath ?? null
      : archRaw
      ? sysDoc?.relPath ?? "docs/architecture.md"
      : sysDoc?.relPath ?? null;

  const activeDrillRepo =
    currentCrumb.kind === "system" ? activeRepo : currentCrumb.repoPath;
  const effectiveDocsRepo =
    currentCrumb.kind === "system"
      ? systemDocsRepo ?? activeRepo
      : pinnedElementDocsRepo ?? activeDrillRepo;

  const currentScreenKey = useMemo(() => {
    if (currentCrumb.kind === "system") {
      return activeGroup ? `system:${activeGroup.name}` : "system:workspace";
    }
    if (currentCrumb.kind === "internals") {
      return `internals:${currentCrumb.elementName}`;
    }
    return `logic:${currentCrumb.elementName}::${currentCrumb.handlerId}`;
  }, [currentCrumb, activeGroup]);

  const currentSourceFiles = useMemo(() => {
    const files = new Set<string>();
    if (currentCrumb.kind === "logic" && logicData?.filePath) {
      files.add(logicData.filePath);
    } else if (currentCrumb.kind === "internals" && internalsData) {
      for (const h of internalsData.handlers.slice(0, 8)) files.add(h.filePath);
      for (const b of internalsData.bindings.slice(0, 6)) {
        if (b.sourcePath) files.add(b.sourcePath);
      }
    } else if (sysDoc) {
      files.add(sysDoc.relPath);
    }
    return Array.from(files);
  }, [currentCrumb.kind, logicData, internalsData, sysDoc]);

  useEffect(() => {
    const repo = activeDrillRepo ?? activeRepo;
    if (!repo) {
      setMemoryNote(null);
      setMemoryDraft("");
      setMemoryEditing(false);
      return;
    }
    let cancelled = false;
    void dcosmosBridge
      .loadScreenMemory(repo, currentScreenKey, currentSourceFiles, effectiveDocsRepo)
      .then((note) => {
        if (cancelled) return;
        setMemoryNote(note);
        setMemoryDraft(note?.body ?? "");
        setMemoryEditing(false);
      })
      .catch(() => {
        if (!cancelled) {
          setMemoryNote(null);
          setMemoryDraft("");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeDrillRepo, activeRepo, effectiveDocsRepo, currentScreenKey, currentSourceFiles]);

  useEffect(() => {
    if (currentCrumb.kind === "system" || !effectiveDocsRepo || !activeAiDocPath) {
      setAiFlowRaw("");
      setUseAiFlowOverlay(false);
      return;
    }
    void dcosmosBridge
      .readDocFile(effectiveDocsRepo, activeAiDocPath)
      .then(setAiFlowRaw)
      .catch(() => setAiFlowRaw(""));
  }, [currentCrumb.kind, effectiveDocsRepo, activeAiDocPath]);

  const systemTopology = useMemo(() => {
    const parsed = archRaw ? parseMermaidTopology(archRaw) : { nodes: [], edges: [] };
    let skippedSingleProjectDoc = false;
    if (parsed.nodes.length >= 2) {
      const matchedPaths = new Set<string>();
      const linkedNodes = parsed.nodes.map((n) => {
        const lowLabel = n.label.toLowerCase();
        const match = workspaces.find((ws) => lowLabel.includes(ws.name.toLowerCase()));
        if (match) matchedPaths.add(match.path);
        return match ? { ...n, repoPath: match.path } : n;
      });
      // In a multi-project workspace (e.g. familyOS), don't let a single subproject's
      // local docs/architecture.md hijack the full workspace System overview unless requested.
      const isWorkspaceWideMap =
        forceShowArchDoc || !activeGroup || workspaces.length <= 1 || matchedPaths.size >= 2;
      if (isWorkspaceWideMap) {
        return {
          nodes: linkedNodes,
          edges: parsed.edges,
          source: "architecture.md" as const,
          skippedSingleProjectDoc: false,
        };
      }
      skippedSingleProjectDoc = true;
    }
    const nodes: SysNode[] = [
      { id: "users", label: "Users / Developers", subtitle: "client entry", layer: 0, role: "client", zone: "local", zoneLabel: ZONE_STYLE.local.label, color: ROLE_META.client.color },
      ...workspaces.slice(0, 12).map((ws) => {
        const sub = ws.branch ? `${ws.branch} · ${ws.docFramework ?? "repo"}` : ws.docFramework ?? "repo";
        const z = inferExecutionZone(ws.name, sub, "service");
        return {
          id: `ws_${ws.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
          label: ws.name,
          subtitle: sub,
          layer: 1 as const,
          role: "service" as const,
          zone: z,
          zoneLabel: ZONE_STYLE[z].label,
          icon: inferServiceIcon(ws.name, sub, "service"),
          color: ws.activeAgentCount > 0 ? "#fb923c" : ROLE_META.service.color,
          repoPath: ws.path,
        };
      }),
      { id: "docs_store", label: "Docs & Mermaid IR", subtitle: "markdown / mdx", layer: 2, role: "docs", zone: "local", zoneLabel: ZONE_STYLE.local.label, icon: "docs", color: ROLE_META.docs.color },
      { id: "git_mcp", label: "Git & MCP Bus", subtitle: "local contracts", layer: 2, role: "queue", zone: "local", zoneLabel: ZONE_STYLE.local.label, icon: "git", color: ROLE_META.queue.color },
    ];
    const edges: SysEdge[] = [];
    let idx = 0;
    for (const n of nodes) {
      if (n.layer === 1) {
        edges.push({ id: `b_${idx++}`, from: "users", to: n.id });
        edges.push({ id: `b_${idx++}`, from: n.id, to: "docs_store" });
        edges.push({ id: `b_${idx++}`, from: n.id, to: "git_mcp" });
      }
    }
    return {
      nodes,
      edges,
      source: "auto-baseline" as const,
      skippedSingleProjectDoc,
    };
  }, [archRaw, workspaces, activeGroup, forceShowArchDoc]);

  const activeTopology = useMemo(() => {
    if (currentCrumb.kind === "system") {
      return {
        nodes: systemTopology.nodes,
        edges: systemTopology.edges,
        layerNames: ["Edge & Clients", "Projects & Services", "Data, Docs & Cloud"] as [string, string, string],
        badge: systemTopology.source === "architecture.md" ? "AI / docs/architecture.md" : "Auto baseline",
        isFlowchart2D: false,
      };
    }

    if (useAiFlowOverlay && aiFlowRaw) {
      const parsed = parseMermaidTopology(aiFlowRaw);
      if (parsed.nodes.length >= 2) {
        return {
          nodes: parsed.nodes,
          edges: parsed.edges,
          layerNames: ["Triggers & Decisions", "Processing & Logic", "I/O, Errors & Outcomes"] as [string, string, string],
          badge: `AI Logic · ${activeAiDocPath}`,
          isFlowchart2D: true,
        };
      }
    }

    if (currentCrumb.kind === "internals" && internalsData) {
      return {
        nodes: mapLogicNodes(internalsData.nodes),
        edges: mapLogicEdges(internalsData.edges),
        layerNames: ["Triggers & Entrypoints", "Handlers & Modules", "Bindings & External I/O"] as [string, string, string],
        badge: `${internalsData.runtimeKind} · ${internalsData.handlers.length} handlers`,
        isFlowchart2D: false,
      };
    }

    if (currentCrumb.kind === "logic" && logicData) {
      return {
        nodes: mapLogicNodes(logicData.nodes),
        edges: mapLogicEdges(logicData.edges),
        layerNames: ["Trigger & Decisions", "Processing & Helpers", "External I/O, Errors & Outcomes"] as [string, string, string],
        badge: logicData.summary,
        isFlowchart2D: true,
      };
    }

    return {
      nodes: [] as SysNode[],
      edges: [] as SysEdge[],
      layerNames: ["Layer 0", "Layer 1", "Layer 2"] as [string, string, string],
      badge: "Loading…",
      isFlowchart2D: false,
    };
  }, [currentCrumb, systemTopology, internalsData, logicData, useAiFlowOverlay, aiFlowRaw, activeAiDocPath]);

  const visibleTopology = useMemo(() => {
    if (!focusNodeId || currentCrumb.kind !== "system") return activeTopology;
    const sliced = computeSystemSlice([focusNodeId], activeTopology.edges, sliceHops);
    const nodes = activeTopology.nodes.filter((n) => sliced.nodeIds.has(n.id));
    const edges = activeTopology.edges.filter((e) => sliced.edgeIds.has(e.id));
    return { ...activeTopology, nodes, edges };
  }, [activeTopology, focusNodeId, sliceHops, currentCrumb.kind]);

  const filterQueryLow = quickFilter.trim().toLowerCase();
  const filterMatches = useMemo(() => {
    if (!filterQueryLow) return null;
    const set = new Set<string>();
    for (const n of visibleTopology.nodes) {
      const hay = `${n.label} ${n.subtitle} ${n.zone ?? ""} ${n.zoneLabel ?? ""} ${(n.bindings ?? []).join(" ")}`.toLowerCase();
      if (hay.includes(filterQueryLow)) set.add(n.id);
    }
    return set;
  }, [filterQueryLow, visibleTopology.nodes]);

  const sliceSummary = useMemo(() => {
    if (!focusNodeId || currentCrumb.kind !== "system") return null;
    const zones = Array.from(
      new Set(visibleTopology.nodes.map((n) => n.zoneLabel ?? ZONE_STYLE[n.zone ?? "cloud"].label))
    );
    const crossZoneEdges = visibleTopology.edges.filter((e) => {
      const a = visibleTopology.nodes.find((n) => n.id === e.from);
      const b = visibleTopology.nodes.find((n) => n.id === e.to);
      return a && b && a.zone && b.zone && a.zone !== b.zone;
    }).length;
    return { zones, crossZoneEdges, nodes: visibleTopology.nodes.length, edges: visibleTopology.edges.length };
  }, [focusNodeId, currentCrumb.kind, visibleTopology]);

  // Execution path trace derived from traceSeedId + optional populated inputs
  const activeTrace = useMemo(() => {
    if (!traceSeedId) return null;
    if (!visibleTopology.nodes.some((n) => n.id === traceSeedId)) return null;
    return simulateLogicTrace(
      visibleTopology.nodes,
      visibleTopology.edges,
      traceSeedId,
      activeTraceInputs
    );
  }, [traceSeedId, visibleTopology, activeTraceInputs]);

  // Pre-populate parameter drafts whenever logicData changes
  useEffect(() => {
    if (!logicData) return;
    const next: Record<string, string> = {};
    for (const p of logicData.params ?? []) {
      next[p.name] = p.defaultSample;
    }
    setParamDrafts(next);
  }, [logicData]);

  const activeTraceNodeId =
    activeTrace && activeTrace.order.length > 0
      ? activeTrace.order[Math.min(traceStepIdx, activeTrace.order.length - 1)]
      : null;

  // Auto-step timer when tracePlaying is enabled
  useEffect(() => {
    if (!tracePlaying || !activeTrace || activeTrace.order.length <= 1) return;
    const timer = window.setInterval(() => {
      setTraceStepIdx((prev) => {
        const next = (prev + 1) % activeTrace.order.length;
        setSelectedNodeId(activeTrace.order[next]);
        return next;
      });
    }, 1150);
    return () => window.clearInterval(timer);
  }, [tracePlaying, activeTrace]);

  const resetViewForDrill = useCallback(() => {
    syncCamera2D({ x: 0, y: 0, zoom: 1 });
    setNodeOffsets({});
    setSelectedNodeId(null);
    setFocusNodeId(null);
    setTraceSeedId(null);
    setTraceStepIdx(0);
    setTracePlaying(false);
    setTraceInputsOpen(false);
    setActiveTraceInputs(null);
    setShowMarkdown(false);
    setUseAiFlowOverlay(false);
  }, [syncCamera2D]);

  const enterElementInternals = useCallback(
    async (repoPath: string, elementName: string, scopePath: string | null = null) => {
      setLoadingDrill(true);
      try {
        const res = await dcosmosBridge.inspectElementInternals(repoPath, elementName, scopePath);
        setInternalsData(res);
        setLogicData(null);
        setDrillStack([
          { kind: "system", label: "System" },
          { kind: "internals", label: elementName, repoPath, elementName, scopePath },
        ]);
        resetViewForDrill();
        // Keep activeRepo synced with the inspected subject so switching to C4/Sequence/etc. stays in context.
        if (!activeRepo || activeRepo.toLowerCase() !== repoPath.toLowerCase()) {
          void openRepo(repoPath, undefined, undefined, { preserveSurface: true });
        }
      } catch (err) {
        showToast(String(err));
      } finally {
        setLoadingDrill(false);
      }
    },
    [activeRepo, openRepo, resetViewForDrill, setDrillStack, showToast]
  );

  const enterHandlerLogic = useCallback(
    async (repoPath: string, elementName: string, handlerId: string, handlerLabel: string) => {
      setLoadingDrill(true);
      try {
        const res = await dcosmosBridge.inspectElementLogic(repoPath, elementName, handlerId);
        setLogicData(res);
        const cur = useAppStore.getState().systemDrillStack;
        setDrillStack([
          ...cur,
          { kind: "logic", label: `${handlerLabel}()`, repoPath, elementName, handlerId },
        ]);
        resetViewForDrill();
        // Default to crisp 2D flowchart when entering step-by-step logic, while still allowing 3D toggle!
        setRenderMode("2d");
      } catch (err) {
        showToast(String(err));
      } finally {
        setLoadingDrill(false);
      }
    },
    [resetViewForDrill, setDrillStack, showToast]
  );

  const jumpToCrumb = useCallback(
    async (idx: number) => {
      const target = drillStack[idx];
      if (!target || idx === drillStack.length - 1) return;
      const nextStack = drillStack.slice(0, idx + 1);
      setDrillStack(nextStack);
      resetViewForDrill();
      if (target.kind === "system") {
        setInternalsData(null);
        setLogicData(null);
      } else if (target.kind === "internals") {
        setLogicData(null);
        const res = await dcosmosBridge.inspectElementInternals(
          target.repoPath,
          target.elementName,
          target.scopePath
        );
        setInternalsData(res);
      } else if (target.kind === "logic") {
        const res = await dcosmosBridge.inspectElementLogic(
          target.repoPath,
          target.elementName,
          target.handlerId
        );
        setLogicData(res);
      }
    },
    [drillStack, resetViewForDrill]
  );

  const startTraceFrom = useCallback(
    (nodeId?: string, withInputs: Record<string, unknown> | null = activeTraceInputs) => {
      const seed =
        nodeId ??
        selectedNodeId ??
        visibleTopology.nodes.find((n) => n.role === "trigger" || n.role === "client")?.id ??
        visibleTopology.nodes[0]?.id ??
        null;
      if (!seed) return;
      setActiveTraceInputs(withInputs);
      setTraceSeedId(seed);
      setTraceStepIdx(0);
      setSelectedNodeId(seed);
      setTracePlaying(true);
    },
    [activeTraceInputs, selectedNodeId, visibleTopology.nodes]
  );

  const openInputsForTrace = useCallback(
    (nodeId?: string) => {
      if (nodeId) setSelectedNodeId(nodeId);
      if (Object.keys(paramDrafts).length === 0 && logicData?.params) {
        const next: Record<string, string> = {};
        for (const p of logicData.params) {
          next[p.name] = p.defaultSample;
        }
        setParamDrafts(next);
      }
      setTraceInputsOpen(true);
    },
    [logicData, paramDrafts]
  );

  const runTraceWithDraftInputs = useCallback(
    (seedOverride?: string) => {
      const parsed: Record<string, unknown> = {};
      for (const [k, raw] of Object.entries(paramDrafts)) {
        if (!k.trim()) continue;
        parsed[k.trim()] = parseParamValue(raw);
      }
      const triggerOrSelected =
        seedOverride ??
        selectedNodeId ??
        visibleTopology.nodes.find((n) => n.role === "trigger" || n.role === "client")?.id ??
        visibleTopology.nodes[0]?.id;
      startTraceFrom(triggerOrSelected, parsed);
    },
    [paramDrafts, selectedNodeId, startTraceFrom, visibleTopology.nodes]
  );

  // 2D & 3D Unreal-grade canvas render loop (paused automatically when hidden or in MD view).
  useEffect(() => {
    if (showMarkdown) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const theme = resolveTheme(settings.themeId);
    const isLight = Boolean(theme.isLight);
    const accent = settings.accentColor || theme.accentPrimary;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let lastMs = 0;
    const startMs = performance.now();

    const draw = (nowMs: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = lastMs > 0 ? Math.min(0.05, (nowMs - lastMs) / 1000) : 0.016;
      lastMs = nowMs;

      // Spring-damp 2D camera & 3D orbit smoothly
      const c2 = camera2DRef.current;
      const tc2 = targetCamera2DRef.current;
      if (!reducedMotion) {
        c2.x = dampValue(c2.x, tc2.x, 15, dt);
        c2.y = dampValue(c2.y, tc2.y, 15, dt);
        c2.zoom = dampValue(c2.zoom, tc2.zoom, 15, dt);

        const o3 = orbitRef.current;
        const to3 = targetOrbitRef.current;
        o3.yaw = dampValue(o3.yaw, to3.yaw, 14, dt);
        o3.pitch = dampValue(o3.pitch, to3.pitch, 14, dt);
        o3.zoom = dampValue(o3.zoom, to3.zoom, 14, dt);
      } else {
        camera2DRef.current = { ...tc2 };
        orbitRef.current = { ...targetOrbitRef.current };
      }

      const rect = container.getBoundingClientRect();
      const cssW = Math.max(1, rect.width);
      const cssH = Math.max(1, rect.height);
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round(cssW * dpr));
      const targetH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.setTransform(targetW / cssW, 0, 0, targetH / cssH, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const t = (nowMs - startMs) / 1000;
      const curHovered = hoveredNodeIdRef.current;
      const hoverAnchor = !activeTrace ? curHovered ?? selectedNodeId : null;
      const hoverNeighbors = new Set<string>();
      const hoverEdgeIds = new Set<string>();
      if (hoverAnchor) {
        hoverNeighbors.add(hoverAnchor);
        for (const e of visibleTopology.edges) {
          if (e.from === hoverAnchor || e.to === hoverAnchor) {
            hoverEdgeIds.add(e.id);
            hoverNeighbors.add(e.from);
            hoverNeighbors.add(e.to);
          }
        }
      }

      const useZonePlanes = groupMode === "zones" && currentCrumb.kind === "system";
      const planeBucket = (n: SysNode): 0 | 1 | 2 => {
        if (!useZonePlanes) return n.layer;
        const z = n.zone ?? inferExecutionZone(n.label, n.subtitle, n.role);
        return ZONE_STYLE[z].plane;
      };
      const layers: SysNode[][] = [
        visibleTopology.nodes.filter((n) => planeBucket(n) === 0),
        visibleTopology.nodes.filter((n) => planeBucket(n) === 1),
        visibleTopology.nodes.filter((n) => planeBucket(n) === 2),
      ];
      const layerNames: [string, string, string] = useZonePlanes
        ? ["Local Clients & Dev", "Edge, Cloud & CI Services", "Data Stores & External SaaS"]
        : visibleTopology.layerNames;

      if (renderMode === "2d") {
        drawBlueprintGrid(ctx, cssW, cssH, camera2DRef.current, isLight, accent);

        const pos = new Map<string, { x: number; y: number }>();
        const rects: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

        ctx.save();
        ctx.translate(camera2DRef.current.x, camera2DRef.current.y);
        ctx.scale(camera2DRef.current.zoom, camera2DRef.current.zoom);

        if (visibleTopology.isFlowchart2D) {
          const dagPos = computeLogicFlowLayout2D(
            visibleTopology.nodes,
            visibleTopology.edges,
            cssW,
            cssH
          );
          for (const n of visibleTopology.nodes) {
            const base = dagPos.get(n.id) ?? { x: cssW / 2, y: cssH / 2 };
            const off = nodeOffsets[n.id];
            pos.set(n.id, { x: base.x + (off?.x ?? 0), y: base.y + (off?.y ?? 0) });
          }
        } else {
          const yBands = [cssH * 0.18, cssH * 0.5, cssH * 0.82];
          const bandColors = ["#facc15", accent, "#34d399"];
          layers.forEach((group, li) => {
            const y = yBands[li];
            const bandTint = bandColors[li];
            ctx.save();
            const bandGrad = ctx.createLinearGradient(24, y - 50, cssW - 24, y + 50);
            bandGrad.addColorStop(0, hexAlpha(bandTint, isLight ? 0.06 : 0.075));
            bandGrad.addColorStop(1, hexAlpha(bandTint, isLight ? 0.02 : 0.02));
            ctx.fillStyle = bandGrad;
            ctx.beginPath();
            ctx.roundRect(24, y - 50, cssW - 48, 100, 12);
            ctx.fill();
            ctx.strokeStyle = hexAlpha(bandTint, isLight ? 0.22 : 0.22);
            ctx.lineWidth = 1;
            ctx.stroke();

            // Swimlane header tab
            ctx.fillStyle = isLight ? "#475569" : hexAlpha(bandTint, 0.9);
            ctx.font = "700 9.5px 'JetBrains Mono', Inter, sans-serif";
            ctx.textAlign = "left";
            ctx.fillText(layerNames[li].toUpperCase(), 38, y - 33);
            ctx.restore();

            const count = Math.max(1, group.length);
            const span = cssW - 140;
            group.forEach((n, idx) => {
              const baseX = count === 1 ? cssW / 2 : 70 + (span * idx) / (count - 1);
              const off = nodeOffsets[n.id];
              pos.set(n.id, { x: baseX + (off?.x ?? 0), y: y + (off?.y ?? 0) });
            });
          });
        }

        visibleTopology.edges.forEach((e, idx) => {
          const a = pos.get(e.from);
          const b = pos.get(e.to);
          if (!a || !b) return;
          const isTraced = activeTrace ? activeTrace.edgeIds.has(e.id) : false;
          const isHoverEdge = hoverEdgeIds.has(e.id);
          const isDimmed =
            Boolean(activeTrace && !isTraced) ||
            Boolean(curHovered && !activeTrace && !isHoverEdge);

          const baseColor = edgeColorForKind(e.kind, isTraced || isHoverEdge);
          ctx.save();
          if (isDimmed) ctx.globalAlpha = 0.18;

          let p0: { x: number; y: number };
          let p1: { x: number; y: number };
          let p2: { x: number; y: number };
          let p3: { x: number; y: number };
          if (visibleTopology.isFlowchart2D) {
            p0 = { x: a.x + 82, y: a.y };
            p3 = { x: b.x - 82, y: b.y };
            const spanX = Math.max(48, Math.abs(p3.x - p0.x) * 0.5);
            p1 = { x: p0.x + spanX, y: p0.y };
            p2 = { x: p3.x - spanX, y: p3.y };
          } else {
            p0 = { x: a.x, y: a.y + 26 };
            p3 = { x: b.x, y: b.y - 26 };
            const midY = (p0.y + p3.y) * 0.5;
            p1 = { x: p0.x, y: midY };
            p2 = { x: p3.x, y: midY };
          }

          // Outer conduit bloom pass
          if (isTraced || isHoverEdge) {
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
            ctx.strokeStyle = hexAlpha(baseColor, isTraced ? 0.32 : 0.25);
            ctx.lineWidth = isTraced ? 7 : 5.5;
            ctx.stroke();
          }

          // Core spline filament
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.bezierCurveTo(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y);
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = isTraced ? 2.6 : isHoverEdge ? 2.2 : 1.6;
          ctx.stroke();

          // Docked port sockets & arrowhead
          drawPortPin(ctx, p0.x, p0.y, 3.1, baseColor, true, isTraced || isHoverEdge, isLight);
          drawPortPin(ctx, p3.x, p3.y, 3.1, baseColor, true, isTraced || isHoverEdge, isLight);
          const endAngle = visibleTopology.isFlowchart2D
            ? Math.atan2(p3.y - p2.y, Math.max(8, p3.x - p2.x))
            : Math.atan2(p3.y - p2.y, p3.x - p2.x);
          drawArrowHead(ctx, p3.x, p3.y, endAngle, baseColor, isTraced ? 8.5 : 7);

          // Curve-locked comet pulse evaluated along the true cubic Bezier B(t)!
          if (!reducedMotion && (isTraced || liveFlow || isHoverEdge)) {
            const speed = isTraced ? 0.85 : isHoverEdge ? 0.65 : 0.34;
            const phase = (t * speed + idx * 0.13) % 1;
            drawBezierComet(
              ctx,
              p0,
              p1,
              p2,
              p3,
              phase,
              isTraced ? "#fde047" : isHoverEdge ? "#fef08a" : "#facc15",
              isTraced ? 3.5 : isHoverEdge ? 3.0 : 2.3
            );
          }

          const mx = (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8;
          const my = (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8;
          if (e.label) {
            drawPillLabel(ctx, e.label, mx, my, baseColor, isLight, "600 9px 'JetBrains Mono', monospace");
          } else if (useZonePlanes) {
            const na = visibleTopology.nodes.find((n) => n.id === e.from);
            const nb = visibleTopology.nodes.find((n) => n.id === e.to);
            if (na?.zone && nb?.zone && na.zone !== nb.zone) {
              drawPillLabel(
                ctx,
                `${na.zone.toUpperCase()} → ${nb.zone.toUpperCase()}`,
                mx,
                my,
                "#38bdf8",
                isLight,
                "600 8px 'JetBrains Mono', monospace"
              );
            }
          }
          ctx.restore();
        });

        for (const n of visibleTopology.nodes) {
          const p = pos.get(n.id);
          if (!p) continue;
          const w = n.role === "decision" ? 158 : 168;
          const h = n.role === "decision" ? 64 : 54;
          const isSelected = n.id === selectedNodeId;
          const isHovered = n.id === curHovered;
          const isCurrentTrace = n.id === activeTraceNodeId;
          const isDimmed =
            Boolean(activeTrace && !activeTrace.nodeSet.has(n.id)) ||
            Boolean(filterMatches && !filterMatches.has(n.id)) ||
            Boolean(curHovered && !activeTrace && !hoverNeighbors.has(n.id));
          rects.push({ id: n.id, x: p.x - w / 2, y: p.y - h / 2, w, h });
          drawRoleNode(
            ctx,
            n,
            p.x,
            p.y,
            w,
            h,
            1,
            isSelected,
            isCurrentTrace,
            isDimmed,
            isHovered,
            isCurrentTrace ? 0.6 + 0.4 * Math.sin(t * 4) : 0,
            isLight
          );
        }

        ctx.restore();
        nodeRects2DRef.current = rects;
        rafId = window.requestAnimationFrame(draw);
        return;
      }

      // 3D Observatory Hologram Table (works at System, Internals, AND Logic Flow depths!)
      drawBlueprintGrid(ctx, cssW, cssH, { x: cssW * 0.5, y: cssH * 0.5, zoom: 0.75 }, isLight, accent);

      const curOrbit = orbitRef.current;
      const cx = cssW / 2;
      const cy = cssH / 2 + 10;
      const layerY = [-145, 0, 145];
      const planeW = 315;
      const planeD = 190;
      const planeColors = ["#facc15", accent, "#34d399"];

      [2, 1, 0].forEach((li) => {
        const y = layerY[li];
        const pColor = planeColors[li];
        const corners = [
          project3D(-planeW, y, -planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
          project3D(planeW, y, -planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
          project3D(planeW, y, planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
          project3D(-planeW, y, planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy),
        ];

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(corners[0].sx, corners[0].sy);
        for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
        ctx.closePath();

        const planeGrad = ctx.createLinearGradient(corners[0].sx, corners[0].sy, corners[2].sx, corners[2].sy);
        planeGrad.addColorStop(0, hexAlpha(pColor, isLight ? 0.08 : 0.095));
        planeGrad.addColorStop(1, hexAlpha(pColor, isLight ? 0.02 : 0.025));
        ctx.fillStyle = planeGrad;
        ctx.fill();

        // Perspective grid subdivisions across the 3D hologram plane
        ctx.strokeStyle = hexAlpha(pColor, isLight ? 0.14 : 0.14);
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (let gx = -2; gx <= 2; gx++) {
          const xVal = (gx / 3) * planeW;
          const a = project3D(xVal, y, -planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          const b = project3D(xVal, y, planeD, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
        }
        for (let gz = -1; gz <= 1; gz++) {
          const zVal = (gz / 2) * planeD;
          const a = project3D(-planeW, y, zVal, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          const b = project3D(planeW, y, zVal, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
        }
        ctx.stroke();

        // Luminous plane border
        ctx.beginPath();
        ctx.moveTo(corners[0].sx, corners[0].sy);
        for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
        ctx.closePath();
        ctx.strokeStyle = hexAlpha(pColor, isLight ? 0.42 : 0.36);
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.fillStyle = isLight ? "#334155" : "rgba(226, 232, 240, 0.82)";
        ctx.font = "700 10px 'JetBrains Mono', Inter, 'Segoe UI', sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(layerNames[li].toUpperCase(), corners[0].sx + 10, corners[0].sy + 15);
        ctx.restore();
      });

      const nodePos3D = new Map<
        string,
        { x3: number; y3: number; z3: number; sx: number; sy: number; depth: number; scale: number; node: SysNode }
      >();
      layers.forEach((group, li) => {
        const y = layerY[li];
        const cols = Math.max(1, Math.min(4, group.length));
        const rows = Math.max(1, Math.ceil(group.length / cols));
        group.forEach((node, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          const x = cols === 1 ? 0 : -225 + (450 * c) / (cols - 1);
          const z = rows === 1 ? 0 : -110 + (220 * r) / (rows - 1);
          const p = project3D(x, y, z, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
          nodePos3D.set(node.id, { x3: x, y3: y, z3: z, ...p, node });
        });
      });

      // 3D Arcing Bezier Conduits with curve-locked comets
      visibleTopology.edges.forEach((e, idx) => {
        const a = nodePos3D.get(e.from);
        const b = nodePos3D.get(e.to);
        if (!a || !b) return;
        const isTraced = activeTrace ? activeTrace.edgeIds.has(e.id) : false;
        const isHoverEdge = hoverEdgeIds.has(e.id);
        const isDimmed =
          Boolean(activeTrace && !isTraced) ||
          Boolean(curHovered && !activeTrace && !isHoverEdge);
        const baseColor = edgeColorForKind(e.kind, isTraced || isHoverEdge);

        // Build smooth 3D quadratic arc between (a.x3, a.y3, a.z3) and (b.x3, b.y3, b.z3)
        const sameLayer = Math.abs(a.y3 - b.y3) < 1;
        const midX = (a.x3 + b.x3) * 0.5;
        const midY = (a.y3 + b.y3) * 0.5 - (sameLayer ? 48 : 26);
        const midZ = (a.z3 + b.z3) * 0.5 + (sameLayer ? 18 : 0);

        const evalArc = (u: number) => {
          const inv = 1 - u;
          const wx = inv * inv * a.x3 + 2 * inv * u * midX + u * u * b.x3;
          const wy = inv * inv * a.y3 + 2 * inv * u * midY + u * u * b.y3;
          const wz = inv * inv * a.z3 + 2 * inv * u * midZ + u * u * b.z3;
          return project3D(wx, wy, wz, curOrbit.yaw, curOrbit.pitch, curOrbit.zoom, cx, cy);
        };

        const steps = 14;
        const arcPts: Array<{ sx: number; sy: number; scale: number }> = [];
        for (let s = 0; s <= steps; s++) {
          arcPts.push(evalArc(s / steps));
        }

        ctx.save();
        if (isDimmed) ctx.globalAlpha = 0.16;

        if (isTraced || isHoverEdge) {
          ctx.beginPath();
          ctx.moveTo(arcPts[0].sx, arcPts[0].sy);
          for (let s = 1; s < arcPts.length; s++) ctx.lineTo(arcPts[s].sx, arcPts[s].sy);
          ctx.strokeStyle = hexAlpha(baseColor, isTraced ? 0.34 : 0.26);
          ctx.lineWidth = isTraced ? 6 : 4.5;
          ctx.stroke();
        }

        ctx.beginPath();
        ctx.moveTo(arcPts[0].sx, arcPts[0].sy);
        for (let s = 1; s < arcPts.length; s++) ctx.lineTo(arcPts[s].sx, arcPts[s].sy);
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = isTraced ? 2.4 : isHoverEdge ? 2.0 : 1.4;
        ctx.stroke();

        // Curve-locked 3D comet trail
        if (!reducedMotion && (isTraced || liveFlow || isHoverEdge)) {
          const speed = isTraced ? 0.85 : isHoverEdge ? 0.65 : 0.34;
          const phase = (t * speed + idx * 0.13) % 1;
          const cometColor = isTraced ? "#fde047" : isHoverEdge ? "#fef08a" : "#facc15";
          for (let seg = 5; seg >= 1; seg--) {
            const u = Math.max(0, phase - seg * 0.025);
            const pt = evalArc(u);
            ctx.beginPath();
            ctx.arc(pt.sx, pt.sy, Math.max(1.2, (isTraced ? 3.2 : 2.3) * pt.scale * (1 - seg * 0.13)), 0, Math.PI * 2);
            ctx.fillStyle = hexAlpha(cometColor, 0.45 * (1 - seg / 6));
            ctx.fill();
          }
          const head = evalArc(phase);
          const hr = Math.max(1.8, (isTraced ? 3.6 : 2.7) * head.scale);
          ctx.beginPath();
          ctx.arc(head.sx, head.sy, hr * 2.1, 0, Math.PI * 2);
          ctx.fillStyle = hexAlpha(cometColor, 0.26);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(head.sx, head.sy, hr, 0, Math.PI * 2);
          ctx.fillStyle = "#fef9c3";
          ctx.fill();
        }
        ctx.restore();
      });

      const sorted = Array.from(nodePos3D.values()).sort((a, b) => b.depth - a.depth);
      const rects3D: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
      for (const item of sorted) {
        const w = (item.node.role === "decision" ? 138 : 146) * item.scale;
        const h = (item.node.role === "decision" ? 54 : 48) * item.scale;
        const isCurrentTrace = item.node.id === activeTraceNodeId;
        const isHovered = item.node.id === curHovered;
        const isDimmed =
          Boolean(activeTrace && !activeTrace.nodeSet.has(item.node.id)) ||
          Boolean(filterMatches && !filterMatches.has(item.node.id)) ||
          Boolean(curHovered && !activeTrace && !hoverNeighbors.has(item.node.id));
        rects3D.push({ id: item.node.id, x: item.sx - w / 2, y: item.sy - h / 2, w, h });
        drawRoleNode(
          ctx,
          item.node,
          item.sx,
          item.sy,
          w,
          h,
          item.scale,
          item.node.id === selectedNodeId,
          isCurrentTrace,
          isDimmed,
          isHovered,
          isCurrentTrace ? 0.6 + 0.4 * Math.sin(t * 4) : 0,
          isLight
        );
      }
      nodeRects3DRef.current = rects3D;

      rafId = window.requestAnimationFrame(draw);
    };

    if (!document.hidden) {
      rafId = window.requestAnimationFrame(draw);
    }
    const onVisibility = () => {
      if (!document.hidden && !rafId) {
        lastMs = 0;
        rafId = window.requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    renderMode,
    showMarkdown,
    visibleTopology,
    nodeOffsets,
    selectedNodeId,
    activeTrace,
    activeTraceNodeId,
    groupMode,
    currentCrumb.kind,
    filterMatches,
    liveFlow,
    settings.themeId,
    settings.accentColor,
  ]);

  const handleSaveMemory = async () => {
    const targetRepo = activeDrillRepo ?? activeRepo;
    if (!targetRepo) return;
    setMemorySaving(true);
    try {
      const saved = await dcosmosBridge.saveScreenMemory(
        targetRepo,
        currentScreenKey,
        currentCrumb.label,
        memoryNote?.mode ?? "manual",
        currentSourceFiles,
        memoryDraft,
        effectiveDocsRepo
      );
      setMemoryNote(saved);
      setMemoryEditing(false);
      showToast(`Saved memory note to ${saved.relPath}`);
    } catch (err) {
      showToast(String(err));
    } finally {
      setMemorySaving(false);
    }
  };

  const handleGenerate = async (modeOverride?: ExplainMode) => {
    const { setDebugConsoleOpen, appendDebugLog } = useAppStore.getState();
    setDebugConsoleOpen(true);
    const codeTargetRepo = activeDrillRepo ?? activeRepo;
    const docsTargetRepo = effectiveDocsRepo ?? codeTargetRepo;
    if (!docsTargetRepo) {
      const msg = "Select a project or configure a Docs Repository in Settings first";
      appendDebugLog("agent", "warn", msg);
      showToast(msg);
      return;
    }
    if (!selectedCli) {
      const msg = "No supported AI CLI (codex, claude, gemini, agy) found in PATH";
      appendDebugLog("agent", "error", msg);
      showToast(msg);
      return;
    }
    const useMode = modeOverride ?? explainMode;
    setGenerating(true);
    try {
      if (currentCrumb.kind === "system" && !modeOverride && useMode === "logic-flow") {
        showToast(`Running ${selectedCli} — see Debug Console for live output`);
        await dcosmosBridge.generateSystemMapWithCli(
          docsTargetRepo,
          selectedCli,
          workspaces.map((w) => w.path)
        );
        const raw = await dcosmosBridge
          .readDocFile(docsTargetRepo, "docs/architecture.md")
          .catch(() => "");
        if (raw) setArchRaw(raw);
        await refreshActiveRepo();
        showToast("Updated docs/architecture.md via " + selectedCli);
      } else if (currentCrumb.kind === "system" && !modeOverride && useMode === "summary" && !archRaw) {
        showToast(`Running ${selectedCli} — generating system map & icons…`);
        await dcosmosBridge.generateSystemMapWithCli(
          docsTargetRepo,
          selectedCli,
          workspaces.map((w) => w.path)
        );
        const raw = await dcosmosBridge
          .readDocFile(docsTargetRepo, "docs/architecture.md")
          .catch(() => "");
        if (raw) setArchRaw(raw);
        await refreshActiveRepo();
        showToast("Updated docs/architecture.md via " + selectedCli);
      } else if (currentCrumb.kind !== "system" && useMode === "logic-flow") {
        const elName = currentCrumb.elementName;
        const scope = currentCrumb.kind === "internals" ? currentCrumb.scopePath : null;
        showToast(`Generating visual logic flow for ${elName} via ${selectedCli}…`);
        const relDoc = await dcosmosBridge.generateElementLogicWithCli(
          codeTargetRepo ?? docsTargetRepo,
          elName,
          scope,
          selectedCli,
          pinnedElementDocsRepo
        );
        const raw = await dcosmosBridge.readDocFile(pinnedElementDocsRepo ?? codeTargetRepo ?? docsTargetRepo, relDoc);
        setAiFlowRaw(raw);
        setUseAiFlowOverlay(true);
        showToast(`Generated ${relDoc} via ${selectedCli}`);
      } else {
        const elName =
          currentCrumb.kind === "system" ? currentCrumb.label : currentCrumb.elementName;
        const scope = currentCrumb.kind === "internals" ? currentCrumb.scopePath : null;
        showToast(`Explaining ${elName} (${useMode}) via ${selectedCli}…`);
        const note = await dcosmosBridge.explainScreenWithCli(
          codeTargetRepo ?? docsTargetRepo,
          currentScreenKey,
          elName,
          scope,
          useMode,
          currentSourceFiles,
          selectedCli,
          effectiveDocsRepo
        );
        setMemoryNote(note);
        setMemoryDraft(note.body);
        setMemoryEditing(false);
        setMemoryOpen(true);
        showToast(`Saved ${useMode} memory to ${note.relPath}`);
      }
    } catch (err) {
      appendDebugLog("agent", "error", String(err));
      showToast(String(err));
    } finally {
      setGenerating(false);
    }
  };

  const hitTest2D = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cam = camera2DRef.current;
    const wx = (clientX - rect.left - cam.x) / cam.zoom;
    const wy = (clientY - rect.top - cam.y) / cam.zoom;
    const list = nodeRects2DRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) {
        return r.id;
      }
    }
    return null;
  };

  const hitTest3D = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const list = nodeRects3DRef.current;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return r.id;
      }
    }
    return null;
  };

  const drillIntoNode = (node: SysNode) => {
    if (currentCrumb.kind === "system") {
      const targetRepo = node.repoPath ?? (node.layer === 1 ? activeRepo : null);
      if (targetRepo) {
        void enterElementInternals(targetRepo, node.label, node.scopePath ?? null);
        return;
      }
      setFocusNodeId(node.id);
      setSelectedNodeId(node.id);
      syncCamera2D({ x: 0, y: 0, zoom: 1 });
      return;
    }

    if (node.drillTarget && activeDrillRepo) {
      const elName = currentCrumb.elementName;
      void enterHandlerLogic(activeDrillRepo, elName, node.drillTarget, node.label);
      return;
    }

    // Otherwise start tracing execution from this node!
    startTraceFrom(node.id);
  };

  const selectedSysNode =
    visibleTopology.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const focusedSysNode =
    focusNodeId ? visibleTopology.nodes.find((n) => n.id === focusNodeId) ?? null : null;

  const availableClis = clis.filter((c) => c.available);
  const legendRoles: SysRole[] =
    currentCrumb.kind === "system"
      ? ["client", "service", "database", "queue", "cloud", "docs"]
      : ["trigger", "decision", "step", "io", "error", "output"];

  const ctxNode = ctxMenu?.nodeId
    ? visibleTopology.nodes.find((n) => n.id === ctxMenu.nodeId) ?? null
    : null;

  const ctxItems: ContextMenuItem[] = useMemo(() => {
    if (!ctxMenu) return [];
    const copyText = (text: string, what: string) => {
      void navigator.clipboard?.writeText(text);
      showToast(`Copied ${what}`);
    };

    if (ctxNode) {
      const items: ContextMenuItem[] = [];
      if (currentCrumb.kind === "system") {
        const targetRepo = ctxNode.repoPath ?? (ctxNode.layer === 1 ? activeRepo : null);
        if (targetRepo) {
          items.push({
            id: "inspect-internals",
            label: "Inspect Internals",
            hint: "2×Click",
            icon: <GitBranch size={13} />,
            onSelect: () => void enterElementInternals(targetRepo, ctxNode.label, ctxNode.scopePath ?? null),
          });
          items.push({
            id: "open-c4",
            label: "Open in C4 Context",
            icon: <Boxes size={13} />,
            onSelect: () => void openRepo(targetRepo, "c4Context"),
          });
        }
        items.push({
          id: "focus-layer",
          label: focusNodeId === ctxNode.id ? "Show All Nodes" : "Focus Connections",
          icon: <Layers size={13} />,
          onSelect: () => {
            setFocusNodeId(focusNodeId === ctxNode.id ? null : ctxNode.id);
            syncCamera2D({ x: 0, y: 0, zoom: 1 });
          },
        });
      } else if (ctxNode.drillTarget && activeDrillRepo) {
        items.push({
          id: "drill-logic",
          label: currentCrumb.kind === "internals" ? "Inspect Logic Flow" : "Drill into Helper",
          hint: "2×Click",
          icon: <GitBranch size={13} />,
          onSelect: () =>
            void enterHandlerLogic(activeDrillRepo, currentCrumb.elementName, ctxNode.drillTarget!, ctxNode.label),
        });
      }

      items.push({
        id: "trace-here",
        label: "Trace Execution from Here",
        icon: <Play size={13} />,
        onSelect: () => startTraceFrom(ctxNode.id, null),
      });
      items.push({
        id: "trace-with-inputs",
        label: "Trace Execution with Inputs...",
        icon: <Code2 size={13} />,
        onSelect: () => openInputsForTrace(ctxNode.id),
      });

      if (activeDrillRepo && currentCrumb.kind !== "system") {
        items.push({
          id: "open-c4-subject",
          label: "Open Subject in C4",
          icon: <Boxes size={13} />,
          onSelect: () => void openRepo(activeDrillRepo, "c4Context"),
        });
      }

      if (memoryNote) {
        items.push({
          id: "view-memory",
          label: `View Explanation (${memoryNote.mode})`,
          hint: memoryNote.isStale ? "Stale" : "Fresh",
          icon: <BookOpen size={13} />,
          dividerBefore: true,
          onSelect: () => setMemoryOpen(true),
        });
      }

      if (availableClis.length > 0 && (activeDrillRepo ?? activeRepo)) {
        const aiModes: Array<{ mode: ExplainMode; label: string }> = [
          { mode: "summary", label: "AI: Executive Summary" },
          { mode: "logic-flow", label: "AI: Visual Logic Flow" },
          { mode: "audit", label: "AI: Failure & Edge-Case Audit" },
          { mode: "contracts", label: "AI: Data & Contracts Map" },
          { mode: "walkthrough", label: "AI: Onboarding Walkthrough" },
        ];
        aiModes.forEach((m, idx) => {
          items.push({
            id: `ai-explain-${m.mode}`,
            label: m.label,
            icon: <Sparkles size={13} />,
            dividerBefore: idx === 0 && !memoryNote,
            onSelect: () => {
              setExplainMode(m.mode);
              void handleGenerate(m.mode);
            },
          });
        });
      }

      const openTarget =
        ctxNode.repoPath ??
        (ctxNode.filePath && activeDrillRepo
          ? `${activeDrillRepo.replace(/[\\/]+$/, "")}\\${ctxNode.filePath.replace(/\//g, "\\")}`
          : null);
      if (openTarget) {
        items.push({
          id: "open-folder",
          label: ctxNode.filePath ? "Reveal File in Explorer" : "Open Folder in Explorer",
          icon: <FolderOpen size={13} />,
          onSelect: () => void dcosmosBridge.openExternalApp(openTarget, "explorer"),
        });
      }

      const loc = ctxNode.filePath
        ? `${ctxNode.filePath}${ctxNode.lineStart ? `:${ctxNode.lineStart}` : ""}`
        : ctxNode.repoPath ?? ctxNode.label;
      items.push({
        id: "copy-ref",
        label: ctxNode.filePath ? "Copy File Location" : "Copy Name / Path",
        icon: <Copy size={13} />,
        dividerBefore: !openTarget && availableClis.length === 0,
        onSelect: () => copyText(loc, ctxNode.filePath ? "file location" : "name"),
      });

      return items;
    }

    // Empty canvas context menu
    const bgItems: ContextMenuItem[] = [
      {
        id: "trace-entry",
        label: activeTrace ? "Stop Trace" : "Trace from Entry",
        icon: activeTrace ? <Pause size={13} /> : <Play size={13} />,
        onSelect: () => {
          if (activeTrace) {
            setTraceSeedId(null);
            setTracePlaying(false);
            setTraceStepIdx(0);
            setActiveTraceInputs(null);
          } else {
            startTraceFrom(undefined, null);
          }
        },
      },
      {
        id: "trace-entry-inputs",
        label: "Trace Execution with Inputs...",
        icon: <Code2 size={13} />,
        onSelect: () => openInputsForTrace(),
      },
      {
        id: "toggle-mode",
        label: renderMode === "3d" ? "Switch to 2D View" : "Switch to 3D View",
        icon: renderMode === "3d" ? <Layers size={13} /> : <Box size={13} />,
        onSelect: () => {
          setShowMarkdown(false);
          setRenderMode(renderMode === "3d" ? "2d" : "3d");
        },
      },
      {
        id: "reset-view",
        label: "Reset Camera & Layout",
        icon: <RotateCcw size={13} />,
        onSelect: () => {
          if (renderMode === "3d") {
            syncOrbit({ yaw: -0.45, pitch: 0.48, zoom: 1 });
          } else {
            syncCamera2D({ x: 0, y: 0, zoom: 1 });
            setNodeOffsets({});
          }
        },
      },
    ];
    if (memoryNote) {
      bgItems.push({
        id: "bg-view-memory",
        label: `View Explanation (${memoryNote.mode})`,
        hint: memoryNote.isStale ? "Stale" : "Fresh",
        icon: <BookOpen size={13} />,
        dividerBefore: true,
        onSelect: () => setMemoryOpen(true),
      });
    }
    if (availableClis.length > 0 && (activeDrillRepo ?? activeRepo)) {
      const aiModes: Array<{ mode: ExplainMode; label: string }> = [
        { mode: "summary", label: "AI: Executive Summary" },
        { mode: "logic-flow", label: "AI: Visual Logic Flow" },
        { mode: "audit", label: "AI: Failure & Edge-Case Audit" },
        { mode: "contracts", label: "AI: Data & Contracts Map" },
        { mode: "walkthrough", label: "AI: Onboarding Walkthrough" },
      ];
      aiModes.forEach((m, idx) => {
        bgItems.push({
          id: `bg-ai-${m.mode}`,
          label: m.label,
          icon: <Sparkles size={13} />,
          dividerBefore: idx === 0 && !memoryNote,
          onSelect: () => {
            setExplainMode(m.mode);
            void handleGenerate(m.mode);
          },
        });
      });
    }
    if (drillStack.length > 1) {
      bgItems.push({
        id: "up-level",
        label: `Up to ${drillStack[drillStack.length - 2].label}`,
        dividerBefore: true,
        icon: <ChevronRight size={13} style={{ transform: "rotate(180deg)" }} />,
        onSelect: () => void jumpToCrumb(drillStack.length - 2),
      });
    }
    bgItems.push({
      id: "fullscreen",
      label: isFullscreen ? "Exit Full Screen" : "Full Screen",
      dividerBefore: drillStack.length <= 1,
      icon: isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />,
      onSelect: () => setIsFullscreen((v) => !v),
    });
    return bgItems;
  }, [
    ctxMenu,
    ctxNode,
    currentCrumb,
    activeRepo,
    activeDrillRepo,
    focusNodeId,
    availableClis.length,
    memoryNote,
    activeTrace,
    renderMode,
    drillStack,
    isFullscreen,
    enterElementInternals,
    enterHandlerLogic,
    openRepo,
    startTraceFrom,
    openInputsForTrace,
    jumpToCrumb,
    showToast,
  ]);

  return (
    <div className="canvas-stack">
      <div className="system-projects-strip">
        <div className="sys-breadcrumbs" aria-label="System depth navigation">
          {drillStack.map((crumb, idx) => {
            const isLast = idx === drillStack.length - 1;
            return (
              <React.Fragment key={`${crumb.kind}_${idx}_${crumb.label}`}>
                {idx > 0 && <ChevronRight size={12} className="sys-crumb-sep" />}
                <button
                  className={`sys-crumb-btn${isLast ? " active" : ""}`}
                  onClick={() => void jumpToCrumb(idx)}
                  disabled={isLast}
                >
                  {idx === 0 && activeGroup ? `System · ${activeGroup.name}` : crumb.label}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <span className="template-badge">
          {loadingDrill ? "Inspecting…" : activeTopology.badge}
        </span>

        {systemDocsRepo && (
          <button
            className="ghost-btn"
            style={{ padding: "2px 8px", fontSize: 10.5 }}
            title={`Docs & Notes Root: ${systemDocsRepo} (${
              docsStorage.mode === "separateRepo"
                ? "Separate Docs Project"
                : docsStorage.isPinned
                ? "Pinned Host Repo"
                : "Follows Active Project"
            }) — Click to configure in Settings`}
            onClick={() => setSettingsOpen(true, "docs")}
          >
            <BookOpen size={10} />
            <span>
              {docsStorage.mode === "separateRepo" ? "Docs Repo: " : "Docs: "}
              {systemDocsRepo.split(/[\\/]/).filter(Boolean).pop() ?? systemDocsRepo}
            </span>
          </button>
        )}

        {currentCrumb.kind !== "system" && aiFlowRaw && (
          <div className="orbit-switcher">
            <button
              className={`orbit-btn ${!useAiFlowOverlay ? "active" : ""}`}
              onClick={() => setUseAiFlowOverlay(false)}
            >
              <Code2 size={10} /> Live Code
            </button>
            <button
              className={`orbit-btn ${useAiFlowOverlay ? "active" : ""}`}
              onClick={() => setUseAiFlowOverlay(true)}
            >
              <Sparkles size={10} /> AI Flow
            </button>
          </div>
        )}

        <div className="orbit-switcher">
          <button
            className={`orbit-btn ${renderMode === "2d" && !showMarkdown ? "active" : ""}`}
            onClick={() => {
              setShowMarkdown(false);
              setRenderMode("2d");
            }}
          >
            <Layers size={10} /> 2D
          </button>
          <button
            className={`orbit-btn ${renderMode === "3d" && !showMarkdown ? "active" : ""}`}
            onClick={() => {
              setShowMarkdown(false);
              setRenderMode("3d");
            }}
          >
            <Box size={10} /> 3D
          </button>
          {activeAiDocPath && (
            <button
              className={`orbit-btn ${showMarkdown ? "active" : ""}`}
              onClick={() => setShowMarkdown(true)}
            >
              <FileText size={10} /> MD
            </button>
          )}
        </div>

        {/* Interactive execution path tracer */}
        <div className="orbit-switcher">
          <button
            className={`orbit-btn ${activeTrace ? "active" : ""}`}
            title="Trace and animate execution path from Trigger or selected node"
            onClick={() => {
              if (activeTrace) {
                setTracePlaying((p) => !p);
              } else {
                startTraceFrom(undefined, activeTraceInputs);
              }
            }}
          >
            {tracePlaying ? <Pause size={10} /> : <Play size={10} />}
            {activeTrace ? (tracePlaying ? "Pause" : "Play") : "Trace"}
          </button>
          <button
            className={`orbit-btn ${traceInputsOpen ? "active" : ""}`}
            title="Populate function parameters and trace downstream data transformations"
            onClick={() => setTraceInputsOpen((v) => !v)}
          >
            <Code2 size={10} /> Inputs
          </button>
          {activeTrace && (
            <>
              <button
                className="orbit-btn"
                title="Previous step"
                onClick={() => {
                  setTracePlaying(false);
                  const prev = (traceStepIdx - 1 + activeTrace.order.length) % activeTrace.order.length;
                  setTraceStepIdx(prev);
                  setSelectedNodeId(activeTrace.order[prev]);
                }}
              >
                <SkipBack size={10} />
              </button>
              <button
                className="orbit-btn"
                title="Next step"
                onClick={() => {
                  setTracePlaying(false);
                  const next = (traceStepIdx + 1) % activeTrace.order.length;
                  setTraceStepIdx(next);
                  setSelectedNodeId(activeTrace.order[next]);
                }}
              >
                <SkipForward size={10} />
              </button>
              <button
                className="orbit-btn"
                title="Clear trace highlight"
                onClick={() => {
                  setTraceSeedId(null);
                  setTracePlaying(false);
                  setTraceStepIdx(0);
                  setActiveTraceInputs(null);
                }}
              >
                ×
              </button>
            </>
          )}
        </div>

        <div className="view-mode-actions">
          {currentCrumb.kind === "system" && (
            <div className="orbit-switcher" title="Group planes by Execution Zone (Edge/Cloud/Local) or Role">
              <button
                className={`orbit-btn ${groupMode === "zones" ? "active" : ""}`}
                onClick={() => setGroupMode("zones")}
              >
                Zones
              </button>
              <button
                className={`orbit-btn ${groupMode === "roles" ? "active" : ""}`}
                onClick={() => setGroupMode("roles")}
              >
                Roles
              </button>
            </div>
          )}
          <input
            ref={quickFilterRef}
            className="sys-quick-filter"
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value)}
            placeholder="/ Filter nodes, KV, zones…"
            aria-label="Filter system nodes"
          />
          {commitDrift && (
            <button
              className={`ghost-btn commit-drift-pill ${
                commitDrift.totalImpactedArtifacts > 0
                  ? "is-stale"
                  : commitDrift.totalCommitsAhead > 0
                  ? "is-ahead"
                  : "is-fresh"
              }`}
              disabled={syncingDrift}
              title={commitDrift.message}
              onClick={() => void handleSyncImpacted()}
            >
              <RefreshCw size={11} className={syncingDrift ? "spin" : ""} />
              <span>
                {syncingDrift
                  ? "Syncing…"
                  : commitDrift.totalImpactedArtifacts > 0
                  ? `Sync Impacted (${commitDrift.totalImpactedArtifacts})`
                  : commitDrift.totalCommitsAhead > 0
                  ? `${commitDrift.totalCommitsAhead} ahead · Sync`
                  : "Synced"}
              </span>
            </button>
          )}
          <button
            className={`ghost-btn ${memoryOpen ? "active" : ""}${memoryNote ? " has-memory" : ""}`}
            title={
              memoryNote
                ? memoryNote.isStale
                  ? `View Explanation (${memoryNote.relPath}) — Stale: code changed`
                  : `View Explanation (${memoryNote.relPath}) — Fresh`
                : "Open Screen Memory & Explanations (.dcosmos/notes/)"
            }
            onClick={() => setMemoryOpen((v) => !v)}
          >
            <BookOpen size={12} />
            <span>{memoryNote ? "Explanation" : "Memory"}</span>
            {memoryNote && (
              <span
                className={`memory-status-dot ${memoryNote.isStale ? "stale" : "fresh"}`}
              />
            )}
          </button>
          {availableClis.length > 0 ? (
            <>
              <select
                className="canvas-pane-select"
                value={explainMode}
                onChange={(e) => setExplainMode(e.target.value as ExplainMode)}
                aria-label="AI Explanation Mode"
                title="Choose how AI explains this screen"
              >
                <option value="summary">Summary</option>
                <option value="logic-flow">Logic Flow</option>
                <option value="audit">Failure Audit</option>
                <option value="contracts">Data &amp; Contracts</option>
                <option value="walkthrough">Walkthrough</option>
              </select>
              <select
                className="canvas-pane-select"
                value={selectedCli}
                onChange={(e) => setSelectedCli(e.target.value)}
                aria-label="Subscription AI CLI"
              >
                {availableClis.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                className="primary-sm"
                disabled={generating || !(activeDrillRepo ?? activeRepo)}
                onClick={() => void handleGenerate()}
              >
                {generating ? <RefreshCw size={12} className="spin" /> : <Sparkles size={12} />}
                {generating ? "Analyzing…" : "Explain"}
              </button>
            </>
          ) : (
            <span className="muted-sm">No local CLI detected</span>
          )}
          <button
            className="ghost-btn"
            title="Pop out System Architecture into a detached window"
            onClick={() => void dcosmosBridge.openSystemWindow(activeDrillRepo ?? activeRepo)}
          >
            <ExternalLink size={12} /> Pop Out
          </button>
          <button
            className="ghost-btn"
            title={isFullscreen ? "Exit Full Screen (Esc)" : "Full Screen System Architecture"}
            onClick={() => setIsFullscreen((v) => !v)}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            {isFullscreen ? "Exit" : "Full Screen"}
          </button>
        </div>
      </div>

      {/* Contextual commit-drift / schema status banner with 1-click AI doc update */}
      {!driftBannerDismissed &&
        currentCrumb.kind === "system" &&
        (() => {
          const movedProjects = (commitDrift?.projects ?? []).filter(
            (p) => p.commitsAhead > 0 || p.dirtyCount > 0 || p.staleNotes.length > 0 || p.topologyImpacted
          );
          const hasDrift =
            Boolean(commitDrift) &&
            (commitDrift!.totalCommitsAhead > 0 ||
              commitDrift!.totalImpactedArtifacts > 0 ||
              movedProjects.some((p) => p.dirtyCount > 0));
          const showSchemaNotice =
            systemTopology.source === "auto-baseline" || forceShowArchDoc;
          if (!hasDrift && !showSchemaNotice) return null;

          return (
            <div className={`sys-drift-banner${hasDrift ? " has-drift" : ""}`}>
              <div className="sys-drift-banner-text">
                {hasDrift ? (
                  <>
                    <Sparkles size={13} className="sys-drift-icon" />
                    <span>
                      <strong>Code changed since last anchored doc:</strong>{" "}
                      {movedProjects
                        .slice(0, 3)
                        .map((p) =>
                          p.commitsAhead > 0
                            ? `${p.name} (+${p.commitsAhead} commit${p.commitsAhead === 1 ? "" : "s"})`
                            : `${p.name} (${p.dirtyCount} uncommitted)`
                        )
                        .join(", ")}
                      {movedProjects.length > 3 ? ` +${movedProjects.length - 3} more` : ""}
                      {commitDrift && commitDrift.totalImpactedArtifacts > 0
                        ? ` · ${commitDrift.totalImpactedArtifacts} doc(s) impacted`
                        : ""}
                    </span>
                  </>
                ) : systemTopology.skippedSingleProjectDoc ? (
                  <>
                    <FileText size={13} className="sys-drift-icon" />
                    <span>
                      Loaded <code>docs/architecture.md</code> only covers one subproject, so showing
                      the full workspace overview. Generate a unified workspace schema or preview
                      the existing file.
                    </span>
                  </>
                ) : forceShowArchDoc ? (
                  <>
                    <FileText size={13} className="sys-drift-icon" />
                    <span>
                      Viewing single-project <code>docs/architecture.md</code> inside{" "}
                      <strong>{activeGroup?.name ?? "workspace"}</strong>.
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles size={13} className="sys-drift-icon" />
                    <span>
                      Showing auto-generated baseline (no saved <code>docs/architecture.md</code>{" "}
                      schema yet). Generate a zone-aware schema with AI to anchor commits and track
                      drift.
                    </span>
                  </>
                )}
              </div>
              <div className="sys-drift-banner-actions">
                {systemTopology.skippedSingleProjectDoc && (
                  <button className="ghost-btn" onClick={() => setForceShowArchDoc(true)}>
                    View Existing Schema
                  </button>
                )}
                {forceShowArchDoc && (
                  <button className="ghost-btn" onClick={() => setForceShowArchDoc(false)}>
                    Back to Full Workspace
                  </button>
                )}
                {hasDrift && (
                  <button
                    className="ghost-btn"
                    disabled={syncingDrift}
                    onClick={() => void handleSyncImpacted(false)}
                  >
                    <RefreshCw size={11} className={syncingDrift ? "spin" : ""} /> Sync Anchors
                  </button>
                )}
                {availableClis.length > 0 && (
                  <button
                    className="primary-sm"
                    disabled={syncingDrift || generating}
                    onClick={() =>
                      hasDrift ? void handleSyncImpacted(true) : void handleGenerate("logic-flow")
                    }
                  >
                    <Sparkles size={11} />
                    {syncingDrift || generating
                      ? "Updating…"
                      : hasDrift
                      ? `Update Docs with AI (${selectedCli})`
                      : `Generate Schema with AI (${selectedCli})`}
                  </button>
                )}
                <button
                  className="icon-btn"
                  title="Dismiss"
                  onClick={() => setDriftBannerDismissed(true)}
                >
                  ×
                </button>
              </div>
            </div>
          );
        })()}

      {/* Quick handler & bindings bar at Element Internals depth */}
      {currentCrumb.kind === "internals" && internalsData && (
        <div className="sys-internals-bar">
          <span className="sys-bar-label">
            <Zap size={11} /> Handlers:
          </span>
          {internalsData.handlers.length === 0 ? (
            <span className="muted-sm">No entrypoints detected yet — try Explain Logic</span>
          ) : (
            internalsData.handlers.slice(0, 8).map((h) => (
              <button
                key={h.id}
                className="sys-pill-btn"
                title={`${h.filePath}:${h.lineStart} — ${h.summary}`}
                onClick={() =>
                  void enterHandlerLogic(
                    internalsData.repoRoot,
                    internalsData.elementName,
                    h.id,
                    h.name
                  )
                }
              >
                <GitBranch size={10} /> {h.name}()
              </button>
            ))
          )}
          {internalsData.bindings.length > 0 && (
            <>
              <span className="sys-bar-sep">|</span>
              <span className="sys-bar-label">Bindings:</span>
              {internalsData.bindings.slice(0, 6).map((b) => (
                <span key={b.name} className="sys-binding-chip" title={b.detail}>
                  {b.kind.toUpperCase()}: {b.name}
                </span>
              ))}
            </>
          )}
        </div>
      )}

      {showMarkdown && effectiveDocsRepo && activeAiDocPath ? (
        <div className="parallel-pane">
          <DocReaderView
            repoPath={effectiveDocsRepo}
            docRelPath={activeAiDocPath}
            onBack={() => setShowMarkdown(false)}
            onPopOut={() => void dcosmosBridge.openDocWindow(effectiveDocsRepo, activeAiDocPath)}
          />
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`canvas-wrapper${isFullscreen ? " is-fullscreen" : ""}`}
        >
          <canvas
            ref={canvasRef}
            className={`blueprint-canvas${hoveredNodeId ? " is-hovering-node" : ""}`}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              setCtxMenu(null);
              if (renderMode === "3d") {
                const hitId = hitTest3D(e.clientX, e.clientY);
                setSelectedNodeId(hitId);
                dragRef.current = {
                  mode: "orbit",
                  x: e.clientX,
                  y: e.clientY,
                  yaw: targetOrbitRef.current.yaw,
                  pitch: targetOrbitRef.current.pitch,
                };
                return;
              }
              const hitId = hitTest2D(e.clientX, e.clientY);
              if (hitId) {
                setSelectedNodeId(hitId);
                const cur = nodeOffsets[hitId] ?? { x: 0, y: 0 };
                dragRef.current = {
                  mode: "node2d",
                  nodeId: hitId,
                  x: e.clientX,
                  y: e.clientY,
                  ox: cur.x,
                  oy: cur.y,
                };
              } else {
                setSelectedNodeId(null);
                dragRef.current = {
                  mode: "pan2d",
                  x: e.clientX,
                  y: e.clientY,
                  cx: targetCamera2DRef.current.x,
                  cy: targetCamera2DRef.current.y,
                };
              }
            }}
            onMouseMove={(e) => {
              const d = dragRef.current;
              if (!d) {
                const hitId =
                  renderMode === "3d"
                    ? hitTest3D(e.clientX, e.clientY)
                    : hitTest2D(e.clientX, e.clientY);
                if (hoveredNodeIdRef.current !== hitId) {
                  hoveredNodeIdRef.current = hitId;
                  setHoveredNodeId(hitId);
                }
                return;
              }
              if (d.mode === "orbit") {
                syncOrbit({
                  ...targetOrbitRef.current,
                  yaw: d.yaw + (e.clientX - d.x) * 0.008,
                  pitch: Math.max(-1.3, Math.min(1.3, d.pitch + (e.clientY - d.y) * 0.006)),
                });
              } else if (d.mode === "pan2d") {
                syncCamera2D(
                  {
                    ...targetCamera2DRef.current,
                    x: d.cx + (e.clientX - d.x),
                    y: d.cy + (e.clientY - d.y),
                  },
                  true
                );
              } else if (d.mode === "node2d") {
                const zoom = Math.max(0.1, camera2DRef.current.zoom);
                const dx = (e.clientX - d.x) / zoom;
                const dy = (e.clientY - d.y) / zoom;
                setNodeOffsets((prev) => ({
                  ...prev,
                  [d.nodeId]: { x: d.ox + dx, y: d.oy + dy },
                }));
              }
            }}
            onMouseUp={() => {
              dragRef.current = null;
            }}
            onMouseLeave={() => {
              dragRef.current = null;
              if (hoveredNodeIdRef.current !== null) {
                hoveredNodeIdRef.current = null;
                setHoveredNodeId(null);
              }
            }}
            onDoubleClick={(e) => {
              const hitId =
                renderMode === "3d"
                  ? hitTest3D(e.clientX, e.clientY)
                  : hitTest2D(e.clientX, e.clientY);
              if (!hitId) return;
              const node = visibleTopology.nodes.find((n) => n.id === hitId);
              if (node) drillIntoNode(node);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const container = containerRef.current;
              if (!container) return;
              const rect = container.getBoundingClientRect();
              const hitId =
                renderMode === "3d"
                  ? hitTest3D(e.clientX, e.clientY)
                  : hitTest2D(e.clientX, e.clientY);
              if (hitId) {
                setSelectedNodeId(hitId);
              }
              setCtxMenu({
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
                nodeId: hitId,
              });
            }}
            onWheel={(e) => {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.12 : 0.89;
              if (renderMode === "3d") {
                syncOrbit({
                  ...targetOrbitRef.current,
                  zoom: Math.max(0.25, Math.min(4.5, targetOrbitRef.current.zoom * factor)),
                });
              } else {
                const rect = e.currentTarget.getBoundingClientRect();
                const sx = e.clientX - rect.left;
                const sy = e.clientY - rect.top;
                syncCamera2D(
                  zoomCameraAtPoint(
                    targetCamera2DRef.current,
                    targetCamera2DRef.current.zoom * factor,
                    sx,
                    sy,
                    0.2,
                    4.5
                  )
                );
              }
            }}
          />

          {traceInputsOpen && (
            <div className="trace-inputs-panel">
              <div className="trace-inputs-header">
                <span className="trace-inputs-title">
                  <Code2 size={12} /> Trace Inputs
                  {logicData ? ` · ${logicData.handlerName}()` : ""}
                </span>
                <button
                  className="icon-btn"
                  onClick={() => setTraceInputsOpen(false)}
                  title="Close Inputs Panel"
                >
                  ×
                </button>
              </div>
              <div className="trace-inputs-body">
                {Object.keys(paramDrafts).length === 0 ? (
                  <div className="muted-sm">
                    No typed parameters detected; add custom input keys below to test branches.
                  </div>
                ) : (
                  Object.entries(paramDrafts).map(([name, val]) => {
                    const spec = logicData?.params?.find((p) => p.name === name);
                    return (
                      <label key={name} className="trace-param-row">
                        <span className="trace-param-label">
                          <span>{name}</span>
                          {spec?.typeHint && (
                            <span className="trace-param-type">{spec.typeHint}</span>
                          )}
                        </span>
                        <input
                          className="trace-param-input"
                          value={val}
                          onChange={(e) =>
                            setParamDrafts((prev) => ({ ...prev, [name]: e.target.value }))
                          }
                          placeholder="JSON, boolean, number, or string"
                        />
                      </label>
                    );
                  })
                )}
              </div>
              <div className="trace-inputs-actions">
                <button
                  className="ghost-btn"
                  onClick={() => {
                    const key = window.prompt("Parameter or variable name (e.g. allowed, score):");
                    if (key?.trim()) {
                      setParamDrafts((prev) => ({ ...prev, [key.trim()]: "true" }));
                    }
                  }}
                >
                  + Param
                </button>
                <button
                  className="primary-sm"
                  onClick={() => runTraceWithDraftInputs()}
                >
                  <Play size={11} /> Run Trace with Inputs
                </button>
              </div>
            </div>
          )}

          {!traceInputsOpen && (memoryNote || aiFlowRaw) && (
            <button
              className={`canvas-explanation-pill${memoryOpen ? " active" : ""}${
                memoryNote?.isStale ? " is-stale" : ""
              }`}
              title={
                memoryNote
                  ? `Open ${memoryNote.mode} explanation (${memoryNote.relPath})`
                  : `Open AI Logic doc (${activeAiDocPath})`
              }
              onClick={() => {
                if (memoryNote) {
                  setMemoryOpen((v) => !v);
                } else if (activeAiDocPath) {
                  setShowMarkdown(true);
                }
              }}
            >
              <span className="canvas-exp-icon">
                <BookOpen size={14} />
              </span>
              <span className="canvas-exp-text">
                <strong>{memoryOpen ? "Hide Explanation" : "View Explanation"}</strong>
                <small>
                  {memoryNote
                    ? `${memoryNote.mode.toUpperCase()} · ${memoryNote.isStale ? "Stale" : "Fresh"}`
                    : "AI LOGIC FLOW"}
                </small>
              </span>
            </button>
          )}

          {memoryOpen && (
            <aside className="screen-memory-drawer" aria-label="Screen Memory Notes">
              <div className="memory-drawer-header">
                <div className="memory-drawer-title">
                  <BookOpen size={13} />
                  <span>Memory · {currentCrumb.label}</span>
                </div>
                <button
                  className="icon-btn"
                  onClick={() => setMemoryOpen(false)}
                  title="Close Memory Drawer"
                >
                  ×
                </button>
              </div>
              <div className="memory-drawer-meta">
                {memoryNote ? (
                  <>
                    <span className={`memory-badge ${memoryNote.isStale ? "stale" : "fresh"}`}>
                      {memoryNote.isStale ? "Stale (code changed)" : "Fresh"}
                    </span>
                    <span className="memory-mode-pill">{memoryNote.mode}</span>
                    <span className="memory-path" title={memoryNote.relPath}>
                      {memoryNote.relPath}
                    </span>
                  </>
                ) : (
                  <span className="muted-sm">
                    No memory saved for this screen yet (.dcosmos/notes/)
                  </span>
                )}
              </div>
              <div className="memory-drawer-body">
                {memoryEditing || !memoryNote ? (
                  <textarea
                    className="memory-textarea"
                    value={memoryDraft}
                    onChange={(e) => setMemoryDraft(e.target.value)}
                    placeholder="Write notes for this screen, or click Explain with AI to generate a Summary, Audit, Contract Map, or Walkthrough..."
                  />
                ) : (
                  <div className="memory-rendered">
                    {memoryNote.body.split(/\r?\n/).map((line, i) => {
                      const t = line.trim();
                      if (!t) return <div key={i} className="memory-md-spacer" />;
                      if (t.startsWith("### ")) {
                        return (
                          <h4 key={i} className="memory-md-h4">
                            {t.slice(4)}
                          </h4>
                        );
                      }
                      if (t.startsWith("## ")) {
                        return (
                          <h3 key={i} className="memory-md-h3">
                            {t.slice(3)}
                          </h3>
                        );
                      }
                      if (t.startsWith("# ")) {
                        return (
                          <h2 key={i} className="memory-md-h2">
                            {t.slice(2)}
                          </h2>
                        );
                      }
                      if (t.startsWith("- ") || t.startsWith("* ")) {
                        return (
                          <div key={i} className="memory-md-li">
                            • {t.slice(2).replace(/\*\*/g, "")}
                          </div>
                        );
                      }
                      return (
                        <p key={i} className="memory-md-p">
                          {t.replace(/\*\*/g, "")}
                        </p>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="memory-drawer-actions">
                {memoryEditing || !memoryNote ? (
                  <button
                    className="primary-sm"
                    disabled={memorySaving || !memoryDraft.trim()}
                    onClick={() => void handleSaveMemory()}
                  >
                    <Save size={11} /> {memorySaving ? "Saving…" : "Save Note"}
                  </button>
                ) : (
                  <button className="ghost-btn" onClick={() => setMemoryEditing(true)}>
                    Edit Note
                  </button>
                )}
                {availableClis.length > 0 && (
                  <button
                    className="ghost-btn"
                    disabled={generating}
                    onClick={() => void handleGenerate(explainMode)}
                  >
                    <Sparkles size={11} /> {memoryNote ? "Refresh with AI" : "Generate with AI"}
                  </button>
                )}
              </div>
            </aside>
          )}

          {sliceSummary && focusedSysNode && (
            <div className="slice-brief-card">
              <div className="slice-brief-header">
                <strong>Slice: {focusedSysNode.label}</strong>
                <button
                  className="icon-btn"
                  onClick={() => {
                    setFocusNodeId(null);
                    syncCamera2D({ x: 0, y: 0, zoom: 1 });
                  }}
                  title="Exit System Slice"
                >
                  ×
                </button>
              </div>
              <div className="slice-brief-meta">
                {sliceSummary.nodes} nodes · {sliceSummary.edges} edges · {sliceSummary.crossZoneEdges} cross-zone
              </div>
              <div className="slice-zones-row">
                {sliceSummary.zones.map((z) => (
                  <span key={z} className="sys-binding-chip">
                    {z}
                  </span>
                ))}
              </div>
              <div className="orbit-switcher" style={{ marginTop: 6 }}>
                {([1, 2, "full"] as const).map((h) => (
                  <button
                    key={String(h)}
                    className={`orbit-btn ${sliceHops === h ? "active" : ""}`}
                    onClick={() => setSliceHops(h)}
                  >
                    {h === "full" ? "Full Chain" : `${h} hop${h === 1 ? "" : "s"}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedSysNode && (
            <div className="node-floating-card logic-inspector-card">
              <div className="logic-card-header">
                <span
                  className="logic-role-pill"
                  style={{
                    color: ROLE_META[selectedSysNode.role].color,
                    borderColor: `${ROLE_META[selectedSysNode.role].color}66`,
                  }}
                >
                  {ROLE_META[selectedSysNode.role].label}
                </span>
                {selectedSysNode.filePath && (
                  <span className="logic-file-loc">
                    {selectedSysNode.filePath}
                    {selectedSysNode.lineStart ? `:${selectedSysNode.lineStart}` : ""}
                  </span>
                )}
              </div>
              <div className="node-card-title">{selectedSysNode.label}</div>
              <div className="node-card-sub">{selectedSysNode.subtitle}</div>

              {selectedSysNode.bindings && selectedSysNode.bindings.length > 0 && (
                <div className="logic-bindings-row">
                  {selectedSysNode.bindings.map((b) => (
                    <span key={b} className="sys-binding-chip">
                      {b}
                    </span>
                  ))}
                </div>
              )}

              {selectedSysNode.codeSnippet && (
                <pre className="logic-code-peek">{selectedSysNode.codeSnippet}</pre>
              )}

              {activeTrace?.stepStates?.[selectedSysNode.id] && (
                <div className="trace-state-box">
                  <div className="trace-state-delta">
                    {activeTrace.stepStates[selectedSysNode.id].deltaSummary}
                  </div>
                  <pre className="trace-state-json">
                    {JSON.stringify(
                      activeTrace.stepStates[selectedSysNode.id].outputSnapshot,
                      null,
                      2
                    )}
                  </pre>
                </div>
              )}

              <div className="btn-row" style={{ marginTop: 8, flexWrap: "wrap" }}>
                {currentCrumb.kind === "system" ? (
                  <>
                    <button
                      className="primary-sm"
                      onClick={() => drillIntoNode(selectedSysNode)}
                    >
                      {selectedSysNode.repoPath || (selectedSysNode.layer === 1 && activeRepo)
                        ? "Inspect Internals →"
                        : "Focus Layer →"}
                    </button>
                    {(selectedSysNode.repoPath || activeRepo) && (
                      <button
                        className="ghost-btn"
                        onClick={() =>
                          void openRepo(selectedSysNode.repoPath ?? activeRepo!, "c4Context")
                        }
                      >
                        Open in C4 →
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    {selectedSysNode.drillTarget && (
                      <button
                        className="primary-sm"
                        onClick={() => drillIntoNode(selectedSysNode)}
                      >
                        {currentCrumb.kind === "internals" ? "Logic Flow →" : "Drill Helper →"}
                      </button>
                    )}
                    <button
                      className="ghost-btn"
                      onClick={() => startTraceFrom(selectedSysNode.id)}
                    >
                      <Play size={11} /> Trace from here
                    </button>
                    {activeDrillRepo && (
                      <button
                        className="ghost-btn"
                        onClick={() => void openRepo(activeDrillRepo, "c4Context")}
                      >
                        C4 →
                      </button>
                    )}
                  </>
                )}
                {focusedSysNode && currentCrumb.kind === "system" && (
                  <button
                    className="ghost-btn"
                    onClick={() => {
                      setFocusNodeId(null);
                      syncCamera2D({ x: 0, y: 0, zoom: 1 });
                    }}
                  >
                    ↑ Back to All
                  </button>
                )}
              </div>
            </div>
          )}

          {ctxMenu && (
            <CanvasContextMenu
              x={ctxMenu.x}
              y={ctxMenu.y}
              header={ctxNode ? ctxNode.label : currentCrumb.label}
              subHeader={ctxNode ? ROLE_META[ctxNode.role].label : `${visibleTopology.nodes.length} nodes`}
              items={ctxItems}
              onClose={() => setCtxMenu(null)}
            />
          )}

          <div className="sys-legend" aria-label="Architecture node legend">
            {legendRoles.map((role) => (
              <span key={role} className="sys-legend-item">
                <span
                  className="sys-legend-dot"
                  style={{ background: ROLE_META[role].color }}
                />
                <span>{ROLE_META[role].label}</span>
              </span>
            ))}
          </div>

          <div className="canvas-hud">
            <span>
              {Math.round((renderMode === "3d" ? orbit.zoom : camera2D.zoom) * 100)}%
            </span>
            <span>
              {currentCrumb.kind === "system"
                ? renderMode === "3d"
                  ? "Drag to orbit · Double-click element to inspect internals"
                  : "Drag nodes or canvas · Double-click element to inspect internals"
                : currentCrumb.kind === "internals"
                ? "Double-click handler for Logic Flow · Click Trace to animate"
                : activeTrace
                ? `Tracing step ${traceStepIdx + 1}/${activeTrace.order.length}`
                : "Click any step to peek code · Double-click ↳ DRILL helpers"}
            </span>
            {drillStack.length > 1 && (
              <button
                className="hud-btn"
                onClick={() => void jumpToCrumb(drillStack.length - 2)}
              >
                ↑ Up ({drillStack[drillStack.length - 2].label})
              </button>
            )}
            <button
              className="hud-btn"
              onClick={() => {
                if (renderMode === "3d") {
                  syncOrbit({ yaw: -0.45, pitch: 0.48, zoom: 1 });
                } else {
                  syncCamera2D({ x: 0, y: 0, zoom: 1 });
                  setNodeOffsets({});
                }
              }}
            >
              {renderMode === "3d" ? "Reset 3D" : "Reset 2D"}
            </button>
            <button
              className={`hud-btn hud-btn-icon${liveFlow ? " is-active" : ""}`}
              onClick={() => setLiveFlow((v) => !v)}
              title="Toggle continuous dataflow signal pulses"
            >
              <Activity size={12} />
              <span>Flow</span>
            </button>
            <button
              className="hud-btn hud-btn-icon"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? "Exit Full Screen (Esc)" : "Full Screen"}
            >
              {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              <span>{isFullscreen ? "Exit" : "Full Screen"}</span>
            </button>
            <span className="hud-meta">
              {visibleTopology.nodes.length} nodes · {visibleTopology.edges.length} flows
            </span>
            {currentCrumb.kind === "system" &&
              workspaces.slice(0, 3).map((ws) => (
                <button
                  key={ws.path}
                  className="hud-btn"
                  title={`Inspect ${ws.name} internals`}
                  onClick={() => void enterElementInternals(ws.path, ws.name)}
                >
                  {ws.name}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  );
};

export const DetachedSystemApp: React.FC<{ repoPath?: string | null }> = ({ repoPath }) => {
  const settings = useAppStore((s) => s.settings);
  const bootstrap = useAppStore((s) => s.bootstrap);

  useEffect(() => {
    void bootstrap().then(() => {
      if (repoPath) {
        void useAppStore.getState().openRepo(repoPath);
      }
    });
  }, [bootstrap, repoPath]);

  const appearance = resolveEffectiveAppearance(settings, repoPath ?? null);
  const cssVars = buildThemeCssVars(
    appearance,
    settings.translucentChrome ?? true,
    settings.monoFontSize ?? 12
  );

  return (
    <div
      className={`app-shell detached-shell${appearance.isWinter ? " theme-winter" : ""}${
        appearance.theme.isLight ? " theme-light" : ""
      }`}
      style={cssVars}
    >
      <AmbientEffectOverlay
        mode={appearance.ambientEffect}
        intensity={appearance.ambientEffectIntensity}
      />
      <header className="topbar detached-topbar">
        <div className="brand-group">
          <BrandLogo size={22} withCard />
          <span className="repo-name">System Architecture</span>
        </div>
      </header>
      <main className="detached-body">
        <SystemArchitectureView />
      </main>
    </div>
  );
};
