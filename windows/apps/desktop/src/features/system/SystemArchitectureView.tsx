import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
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
  SkipBack,
  SkipForward,
  Sparkles,
  Zap,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type {
  ElementInternals,
  LocalAiCli,
  LogicFlowEdge,
  LogicFlowGraph,
  LogicFlowNode,
  LogicNodeRole,
} from "../../bridge/types";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { CanvasContextMenu, type ContextMenuItem } from "../../components/CanvasContextMenu";
import { buildThemeCssVars, resolveEffectiveAppearance } from "../settings/themes";
import { DocReaderView } from "../docs-studio/DocReaderView";
import { getActiveWorkspaceProjects, useAppStore } from "../../stores/appStore";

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
  color: string;
  repoPath?: string;
  scopePath?: string | null;
  filePath?: string | null;
  lineStart?: number | null;
  lineEnd?: number | null;
  codeSnippet?: string | null;
  bindings?: string[];
  drillTarget?: string | null;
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
      color: meta.color,
      filePath: n.filePath,
      lineStart: n.lineStart,
      lineEnd: n.lineEnd,
      codeSnippet: n.codeSnippet,
      bindings: n.bindings,
      drillTarget: n.drillTarget,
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
  dimmed: boolean
) {
  const meta = ROLE_META[node.role];
  const stroke = activeInTrace ? "#fde047" : selected ? "#fde047" : node.color || meta.color;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = Math.min(h / 2, 10 * scale);

  ctx.save();
  if (dimmed) {
    ctx.globalAlpha = 0.28;
  }
  ctx.shadowColor =
    activeInTrace || selected ? "rgba(253, 224, 71, 0.55)" : `${stroke}55`;
  ctx.shadowBlur = (activeInTrace ? 20 : selected ? 16 : 9) * Math.min(1.4, scale);
  ctx.fillStyle = meta.bg;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = (activeInTrace || selected ? 2.5 : 1.6) * Math.min(1.3, Math.max(0.75, scale));

  if (node.role === "client" || node.role === "trigger" || node.role === "output") {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
    ctx.stroke();
  } else if (node.role === "decision") {
    // Crisp diamond silhouette for conditional logic branches
    const dx = w * 0.54;
    const dy = h * 0.62;
    ctx.beginPath();
    ctx.moveTo(cx, cy - dy);
    ctx.lineTo(cx + dx, cy);
    ctx.lineTo(cx, cy + dy);
    ctx.lineTo(cx - dx, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (node.role === "database" || node.role === "io") {
    const cap = Math.max(4, h * 0.16);
    ctx.beginPath();
    ctx.ellipse(cx, y + cap, w / 2, cap, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(x + w, y + h - cap);
    ctx.ellipse(cx, y + h - cap, w / 2, cap, 0, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, y + cap, w / 2, cap, 0, 0, Math.PI * 2);
    ctx.fillStyle = `${stroke}26`;
    ctx.fill();
    ctx.stroke();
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
    ctx.fill();
    ctx.stroke();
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
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + w - fold, y);
    ctx.lineTo(x + w - fold, y + fold);
    ctx.lineTo(x + w, y + fold);
    ctx.stroke();
  } else if (node.role === "cloud") {
    ctx.setLineDash([5 * scale, 3 * scale]);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h * 0.42);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, Math.max(2.5, 4 * scale), 3 * scale);
    ctx.fill();
  }

  ctx.shadowBlur = 0;

  if (scale >= 0.55) {
    ctx.font = `700 ${Math.max(6.5, 7.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.textAlign = node.role === "decision" ? "center" : "left";
    ctx.fillStyle = stroke;
    const tagX =
      node.role === "decision"
        ? cx
        : node.role === "queue" || node.role === "client" || node.role === "trigger" || node.role === "error" || node.role === "output"
        ? x + 16 * scale
        : x + 9 * scale;
    const tagY = node.role === "decision" ? cy - 11 * scale : y + 12 * scale;
    ctx.fillText(meta.label, tagX, tagY);

    if (node.drillTarget && node.role !== "decision") {
      ctx.textAlign = "right";
      ctx.fillStyle = "#fde047";
      ctx.fillText("↳ DRILL", x + w - 9 * scale, y + 12 * scale);
    }
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#f8fafc";
  ctx.font = `600 ${Math.max(8, 10.5 * scale).toFixed(1)}px Inter, 'Segoe UI', sans-serif`;
  ctx.fillText(node.label.slice(0, 21), cx, cy + 2 * scale);

  if (scale >= 0.45) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = `${Math.max(7, 8.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.fillText(node.subtitle.slice(0, 23), cx, cy + 14 * scale);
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

  const nodeMap = new Map<string, SysNode>();
  const edges: SysEdge[] = [];

  const ensureNode = (rawId: string, rawLabel?: string, shape = ""): string => {
    const id = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
    if (!id) return "";
    if (!nodeMap.has(id)) {
      const label = (rawLabel ?? id).replace(/^["']|["']$/g, "").trim() || id;
      const { role, layer } = classifyRole(label, shape);
      const meta = ROLE_META[role];
      nodeMap.set(id, {
        id,
        label,
        subtitle: role === "client" ? "entry" : role === "service" ? "service" : meta.label.toLowerCase(),
        layer,
        role,
        color: meta.color,
      });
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
      trimmed.startsWith("graph") ||
      trimmed.startsWith("subgraph") ||
      trimmed === "end"
    ) {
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

/** Computes BFS execution trace from a starting node. */
function computeExecutionTrace(
  startNodeId: string,
  edges: SysEdge[]
): { order: string[]; edgeIds: Set<string>; nodeSet: Set<string> } {
  const order: string[] = [];
  const edgeIds = new Set<string>();
  const nodeSet = new Set<string>();
  const visited = new Set<string>([startNodeId]);
  const queue: string[] = [startNodeId];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    order.push(cur);
    nodeSet.add(cur);
    for (const e of edges) {
      if (e.from === cur) {
        edgeIds.add(e.id);
        if (!visited.has(e.to)) {
          visited.add(e.to);
          queue.push(e.to);
        }
      }
    }
  }

  return { order, edgeIds, nodeSet };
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
  const showToast = useAppStore((s) => s.showToast);
  const drillStack = useAppStore((s) => s.systemDrillStack);
  const setDrillStack = useAppStore((s) => s.setSystemDrillStack);

  const [renderMode, setRenderMode] = useState<"2d" | "3d">("3d");
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clis, setClis] = useState<LocalAiCli[]>([]);
  const [selectedCli, setSelectedCli] = useState<string>("");
  const [generating, setGenerating] = useState(false);
  const [archRaw, setArchRaw] = useState<string>("");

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

  // Camera & selection state
  const [orbit, setOrbit] = useState({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  const [camera2D, setCamera2D] = useState({ x: 0, y: 0, zoom: 1 });
  const [nodeOffsets, setNodeOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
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
    if (!activeRepo || !sysDoc) {
      setArchRaw("");
      return;
    }
    void dcosmosBridge
      .readDocFile(activeRepo, sysDoc.relPath)
      .then(setArchRaw)
      .catch(() => setArchRaw(""));
  }, [activeRepo, sysDoc]);

  // Load AI flow markdown when available at deeper levels
  const activeAiDocPath =
    currentCrumb.kind === "logic"
      ? logicData?.aiFlowDocPath ?? null
      : currentCrumb.kind === "internals"
      ? internalsData?.aiFlowDocPath ?? null
      : sysDoc?.relPath ?? null;

  const activeDrillRepo =
    currentCrumb.kind === "system" ? activeRepo : currentCrumb.repoPath;

  useEffect(() => {
    if (currentCrumb.kind === "system" || !activeDrillRepo || !activeAiDocPath) {
      setAiFlowRaw("");
      setUseAiFlowOverlay(false);
      return;
    }
    void dcosmosBridge
      .readDocFile(activeDrillRepo, activeAiDocPath)
      .then(setAiFlowRaw)
      .catch(() => setAiFlowRaw(""));
  }, [currentCrumb.kind, activeDrillRepo, activeAiDocPath]);

  const systemTopology = useMemo(() => {
    const parsed = archRaw ? parseMermaidTopology(archRaw) : { nodes: [], edges: [] };
    if (parsed.nodes.length >= 2) {
      const linkedNodes = parsed.nodes.map((n) => {
        const lowLabel = n.label.toLowerCase();
        const match = workspaces.find((ws) => lowLabel.includes(ws.name.toLowerCase()));
        return match ? { ...n, repoPath: match.path } : n;
      });
      return { nodes: linkedNodes, edges: parsed.edges, source: "architecture.md" as const };
    }
    const nodes: SysNode[] = [
      { id: "users", label: "Users / Developers", subtitle: "edge", layer: 0, role: "client", color: ROLE_META.client.color },
      ...workspaces.slice(0, 12).map((ws) => ({
        id: `ws_${ws.name.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
        label: ws.name,
        subtitle: ws.branch ? `${ws.branch} · ${ws.docFramework ?? "repo"}` : ws.docFramework ?? "repo",
        layer: 1 as const,
        role: "service" as const,
        color: ws.activeAgentCount > 0 ? "#fb923c" : ROLE_META.service.color,
        repoPath: ws.path,
      })),
      { id: "docs_store", label: "Docs & Mermaid IR", subtitle: "markdown / mdx", layer: 2, role: "docs", color: ROLE_META.docs.color },
      { id: "git_mcp", label: "Git & MCP Bus", subtitle: "local contracts", layer: 2, role: "queue", color: ROLE_META.queue.color },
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
    return { nodes, edges, source: "auto-baseline" as const };
  }, [archRaw, workspaces]);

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
    const connected = new Set<string>([focusNodeId]);
    const edges = activeTopology.edges.filter((e) => {
      if (e.from === focusNodeId || e.to === focusNodeId) {
        connected.add(e.from);
        connected.add(e.to);
        return true;
      }
      return false;
    });
    const nodes = activeTopology.nodes.filter((n) => connected.has(n.id));
    return { ...activeTopology, nodes, edges };
  }, [activeTopology, focusNodeId, currentCrumb.kind]);

  // Execution path trace derived from traceSeedId
  const activeTrace = useMemo(() => {
    if (!traceSeedId) return null;
    if (!visibleTopology.nodes.some((n) => n.id === traceSeedId)) return null;
    return computeExecutionTrace(traceSeedId, visibleTopology.edges);
  }, [traceSeedId, visibleTopology]);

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
    setCamera2D({ x: 0, y: 0, zoom: 1 });
    setNodeOffsets({});
    setSelectedNodeId(null);
    setFocusNodeId(null);
    setTraceSeedId(null);
    setTraceStepIdx(0);
    setTracePlaying(false);
    setShowMarkdown(false);
    setUseAiFlowOverlay(false);
  }, []);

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
    (nodeId?: string) => {
      const seed =
        nodeId ??
        selectedNodeId ??
        visibleTopology.nodes.find((n) => n.role === "trigger" || n.role === "client")?.id ??
        visibleTopology.nodes[0]?.id ??
        null;
      if (!seed) return;
      setTraceSeedId(seed);
      setTraceStepIdx(0);
      setSelectedNodeId(seed);
      setTracePlaying(true);
    },
    [selectedNodeId, visibleTopology.nodes]
  );

  // 2D & 3D canvas render loop (paused automatically when window hidden or in MD view).
  useEffect(() => {
    if (showMarkdown) return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let rafId = 0;
    const startMs = performance.now();

    const draw = (nowMs: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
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
      const layers: SysNode[][] = [
        visibleTopology.nodes.filter((n) => n.layer === 0),
        visibleTopology.nodes.filter((n) => n.layer === 1),
        visibleTopology.nodes.filter((n) => n.layer === 2),
      ];
      const layerNames = visibleTopology.layerNames;

      if (renderMode === "2d") {
        const pos = new Map<string, { x: number; y: number }>();
        const rects: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

        ctx.save();
        ctx.translate(camera2D.x, camera2D.y);
        ctx.scale(camera2D.zoom, camera2D.zoom);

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
          layers.forEach((group, li) => {
            const y = yBands[li];
            ctx.fillStyle = "rgba(148, 163, 184, 0.05)";
            ctx.fillRect(24, y - 48, cssW - 48, 96);
            ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
            ctx.strokeRect(24, y - 48, cssW - 48, 96);
            ctx.fillStyle = "#94a3b8";
            ctx.font = "600 10px Inter, 'Segoe UI', sans-serif";
            ctx.textAlign = "left";
            ctx.fillText(layerNames[li].toUpperCase(), 34, y - 32);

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
          const isDimmed = Boolean(activeTrace && !isTraced);

          ctx.save();
          if (isDimmed) ctx.globalAlpha = 0.2;
          ctx.strokeStyle = edgeColorForKind(e.kind, isTraced);
          ctx.lineWidth = isTraced ? 2.6 : 1.6;
          ctx.beginPath();

          let mx = (a.x + b.x) / 2;
          let my = (a.y + b.y) / 2;
          if (visibleTopology.isFlowchart2D) {
            const sx = a.x + 76;
            const sy = a.y;
            const tx = b.x - 76;
            const ty = b.y;
            ctx.moveTo(sx, sy);
            ctx.bezierCurveTo((sx + tx) / 2, sy, (sx + tx) / 2, ty, tx, ty);
            ctx.stroke();
            mx = (sx + tx) / 2;
            my = (sy + ty) / 2;

            // Arrowhead
            const angle = Math.atan2(ty - sy, Math.max(12, tx - sx));
            ctx.fillStyle = edgeColorForKind(e.kind, isTraced);
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(tx - 7 * Math.cos(angle - 0.45), ty - 7 * Math.sin(angle - 0.45));
            ctx.lineTo(tx - 7 * Math.cos(angle + 0.45), ty - 7 * Math.sin(angle + 0.45));
            ctx.closePath();
            ctx.fill();

            const speed = isTraced ? 0.85 : 0.42;
            const p = (t * speed + idx * 0.11) % 1;
            const px = sx + (tx - sx) * p;
            const py = sy + (ty - sy) * p;
            ctx.fillStyle = isTraced ? "#fde047" : "#facc15";
            ctx.beginPath();
            ctx.arc(px, py, isTraced ? 3.4 : 2.3, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.moveTo(a.x, a.y + 18);
            ctx.bezierCurveTo(a.x, (a.y + b.y) / 2, b.x, (a.y + b.y) / 2, b.x, b.y - 18);
            ctx.stroke();

            const speed = isTraced ? 0.85 : 0.45;
            const p = (t * speed + idx * 0.11) % 1;
            const px = a.x + (b.x - a.x) * p;
            const py = a.y + 18 + (b.y - 18 - (a.y + 18)) * p;
            ctx.fillStyle = isTraced ? "#fde047" : "#facc15";
            ctx.beginPath();
            ctx.arc(px, py, isTraced ? 3.4 : 2.5, 0, Math.PI * 2);
            ctx.fill();
          }

          if (e.label) {
            ctx.font = "600 9px 'JetBrains Mono', monospace";
            const tw = ctx.measureText(e.label).width + 10;
            ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
            ctx.beginPath();
            ctx.roundRect(mx - tw / 2, my - 9, tw, 16, 5);
            ctx.fill();
            ctx.strokeStyle = edgeColorForKind(e.kind, isTraced);
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = "#e2e8f0";
            ctx.textAlign = "center";
            ctx.fillText(e.label, mx, my + 2.5);
          }
          ctx.restore();
        });

        for (const n of visibleTopology.nodes) {
          const p = pos.get(n.id);
          if (!p) continue;
          const w = n.role === "decision" ? 158 : 168;
          const h = n.role === "decision" ? 64 : 54;
          const isSelected = n.id === selectedNodeId;
          const isCurrentTrace = n.id === activeTraceNodeId;
          const isDimmed = Boolean(activeTrace && !activeTrace.nodeSet.has(n.id));
          rects.push({ id: n.id, x: p.x - w / 2, y: p.y - h / 2, w, h });
          drawRoleNode(ctx, n, p.x, p.y, w, h, 1, isSelected, isCurrentTrace, isDimmed);
        }

        ctx.restore();
        nodeRects2DRef.current = rects;
        rafId = window.requestAnimationFrame(draw);
        return;
      }

      // 3D layered perspective projection (works at System, Internals, AND Logic Flow depths!)
      const cx = cssW / 2;
      const cy = cssH / 2 + 10;
      const layerY = [-145, 0, 145];
      const planeW = 310;
      const planeD = 185;

      [2, 1, 0].forEach((li) => {
        const y = layerY[li];
        const corners = [
          project3D(-planeW, y, -planeD, orbit.yaw, orbit.pitch, orbit.zoom, cx, cy),
          project3D(planeW, y, -planeD, orbit.yaw, orbit.pitch, orbit.zoom, cx, cy),
          project3D(planeW, y, planeD, orbit.yaw, orbit.pitch, orbit.zoom, cx, cy),
          project3D(-planeW, y, planeD, orbit.yaw, orbit.pitch, orbit.zoom, cx, cy),
        ];
        ctx.beginPath();
        ctx.moveTo(corners[0].sx, corners[0].sy);
        for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
        ctx.closePath();
        ctx.fillStyle =
          li === 0
            ? "rgba(250, 204, 21, 0.06)"
            : li === 1
            ? "rgba(129, 140, 248, 0.08)"
            : "rgba(52, 211, 153, 0.06)";
        ctx.fill();
        ctx.strokeStyle =
          li === 0
            ? "rgba(250, 204, 21, 0.28)"
            : li === 1
            ? "rgba(129, 140, 248, 0.34)"
            : "rgba(52, 211, 153, 0.28)";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = "rgba(226, 232, 240, 0.72)";
        ctx.font = "700 10px Inter, 'Segoe UI', sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(layerNames[li].toUpperCase(), corners[0].sx + 8, corners[0].sy + 14);
      });

      const nodePos3D = new Map<string, { sx: number; sy: number; depth: number; scale: number; node: SysNode }>();
      layers.forEach((group, li) => {
        const y = layerY[li];
        const cols = Math.max(1, Math.min(4, group.length));
        const rows = Math.max(1, Math.ceil(group.length / cols));
        group.forEach((node, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          const x = cols === 1 ? 0 : -225 + (450 * c) / (cols - 1);
          const z = rows === 1 ? 0 : -110 + (220 * r) / (rows - 1);
          const p = project3D(x, y, z, orbit.yaw, orbit.pitch, orbit.zoom, cx, cy);
          nodePos3D.set(node.id, { ...p, node });
        });
      });

      visibleTopology.edges.forEach((e, idx) => {
        const a = nodePos3D.get(e.from);
        const b = nodePos3D.get(e.to);
        if (!a || !b) return;
        const isTraced = activeTrace ? activeTrace.edgeIds.has(e.id) : false;
        const isDimmed = Boolean(activeTrace && !isTraced);

        ctx.save();
        if (isDimmed) ctx.globalAlpha = 0.2;
        ctx.strokeStyle = edgeColorForKind(e.kind, isTraced);
        ctx.lineWidth = isTraced ? 2.4 : 1.4;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();

        const speed = isTraced ? 0.85 : 0.42;
        const p = (t * speed + idx * 0.13) % 1;
        const px = a.sx + (b.sx - a.sx) * p;
        const py = a.sy + (b.sy - a.sy) * p;
        ctx.fillStyle = isTraced ? "#fde047" : "#facc15";
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.8, (isTraced ? 3.8 : 2.8) * ((a.scale + b.scale) * 0.5)), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      const sorted = Array.from(nodePos3D.values()).sort((a, b) => b.depth - a.depth);
      const rects3D: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
      for (const item of sorted) {
        const w = (item.node.role === "decision" ? 138 : 146) * item.scale;
        const h = (item.node.role === "decision" ? 54 : 48) * item.scale;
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
          item.node.id === activeTraceNodeId,
          Boolean(activeTrace && !activeTrace.nodeSet.has(item.node.id))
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
        rafId = window.requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [renderMode, showMarkdown, visibleTopology, orbit, camera2D, nodeOffsets, selectedNodeId, activeTrace, activeTraceNodeId]);

  const handleGenerate = async () => {
    const { setDebugConsoleOpen, appendDebugLog } = useAppStore.getState();
    setDebugConsoleOpen(true);
    const targetRepo = activeDrillRepo ?? activeRepo;
    if (!targetRepo) {
      const msg = "Select a project first to store architecture / logic docs";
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
    setGenerating(true);
    try {
      if (currentCrumb.kind === "system") {
        showToast(`Running ${selectedCli} — see Debug Console for live output`);
        await dcosmosBridge.generateSystemMapWithCli(targetRepo, selectedCli);
        await refreshActiveRepo();
        showToast("Updated docs/architecture.md via " + selectedCli);
      } else {
        const elName = currentCrumb.elementName;
        const scope = currentCrumb.kind === "internals" ? currentCrumb.scopePath : null;
        showToast(`Explaining ${elName} logic via ${selectedCli}…`);
        const relDoc = await dcosmosBridge.generateElementLogicWithCli(
          targetRepo,
          elName,
          scope,
          selectedCli
        );
        const raw = await dcosmosBridge.readDocFile(targetRepo, relDoc);
        setAiFlowRaw(raw);
        setUseAiFlowOverlay(true);
        showToast(`Generated ${relDoc} via ${selectedCli}`);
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
    const wx = (clientX - rect.left - camera2D.x) / camera2D.zoom;
    const wy = (clientY - rect.top - camera2D.y) / camera2D.zoom;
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
      setCamera2D({ x: 0, y: 0, zoom: 1 });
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
            setCamera2D({ x: 0, y: 0, zoom: 1 });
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
        onSelect: () => startTraceFrom(ctxNode.id),
      });

      if (activeDrillRepo && currentCrumb.kind !== "system") {
        items.push({
          id: "open-c4-subject",
          label: "Open Subject in C4",
          icon: <Boxes size={13} />,
          onSelect: () => void openRepo(activeDrillRepo, "c4Context"),
        });
      }

      if (availableClis.length > 0 && (activeDrillRepo ?? activeRepo)) {
        items.push({
          id: "ai-explain",
          label: currentCrumb.kind === "system" ? "Analyze System with AI" : "Explain Logic with AI",
          icon: <Sparkles size={13} />,
          dividerBefore: true,
          onSelect: () => void handleGenerate(),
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
          } else {
            startTraceFrom();
          }
        },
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
            setOrbit({ yaw: -0.45, pitch: 0.48, zoom: 1 });
          } else {
            setCamera2D({ x: 0, y: 0, zoom: 1 });
            setNodeOffsets({});
          }
        },
      },
    ];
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
    activeTrace,
    renderMode,
    drillStack,
    isFullscreen,
    enterElementInternals,
    enterHandlerLogic,
    openRepo,
    startTraceFrom,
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
                startTraceFrom();
              }
            }}
          >
            {tracePlaying ? <Pause size={10} /> : <Play size={10} />}
            {activeTrace ? (tracePlaying ? "Pause" : "Play") : "Trace"}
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
                }}
              >
                ×
              </button>
            </>
          )}
        </div>

        <div className="view-mode-actions">
          {availableClis.length > 0 ? (
            <>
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
                {generating
                  ? "Analyzing…"
                  : currentCrumb.kind === "system"
                  ? "Analyze System"
                  : "Explain Logic"}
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

      {showMarkdown && activeDrillRepo && activeAiDocPath ? (
        <div className="parallel-pane">
          <DocReaderView
            repoPath={activeDrillRepo}
            docRelPath={activeAiDocPath}
            onBack={() => setShowMarkdown(false)}
            onPopOut={() => void dcosmosBridge.openDocWindow(activeDrillRepo, activeAiDocPath)}
          />
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`canvas-wrapper${isFullscreen ? " is-fullscreen" : ""}`}
        >
          <canvas
            ref={canvasRef}
            className="blueprint-canvas"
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
                  yaw: orbit.yaw,
                  pitch: orbit.pitch,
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
                  cx: camera2D.x,
                  cy: camera2D.y,
                };
              }
            }}
            onMouseMove={(e) => {
              const d = dragRef.current;
              if (!d) return;
              if (d.mode === "orbit") {
                setOrbit((o) => ({
                  ...o,
                  yaw: d.yaw + (e.clientX - d.x) * 0.008,
                  pitch: Math.max(-1.3, Math.min(1.3, d.pitch + (e.clientY - d.y) * 0.006)),
                }));
              } else if (d.mode === "pan2d") {
                setCamera2D((c) => ({
                  ...c,
                  x: d.cx + (e.clientX - d.x),
                  y: d.cy + (e.clientY - d.y),
                }));
              } else if (d.mode === "node2d") {
                const dx = (e.clientX - d.x) / camera2D.zoom;
                const dy = (e.clientY - d.y) / camera2D.zoom;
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
              if (renderMode === "3d") {
                setOrbit((o) => ({
                  ...o,
                  zoom: Math.max(0.15, Math.min(8.0, o.zoom * (e.deltaY < 0 ? 1.12 : 0.89))),
                }));
              } else {
                setCamera2D((c) => ({
                  ...c,
                  zoom: Math.max(0.15, Math.min(8.0, c.zoom * (e.deltaY < 0 ? 1.12 : 0.89))),
                }));
              }
            }}
          />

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
                      setCamera2D({ x: 0, y: 0, zoom: 1 });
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
                  setOrbit({ yaw: -0.45, pitch: 0.48, zoom: 1 });
                } else {
                  setCamera2D({ x: 0, y: 0, zoom: 1 });
                  setNodeOffsets({});
                }
              }}
            >
              {renderMode === "3d" ? "Reset 3D" : "Reset 2D"}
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
