import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  ExternalLink,
  FileText,
  Layers,
  Maximize2,
  Minimize2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { LocalAiCli } from "../../bridge/types";
import { AmbientEffectOverlay } from "../../components/AmbientEffectOverlay";
import { BrandLogo } from "../../components/BrandLogo";
import { buildThemeCssVars, resolveEffectiveAppearance } from "../settings/themes";
import { DocReaderView } from "../docs-studio/DocReaderView";
import { getActiveWorkspaceProjects, useAppStore } from "../../stores/appStore";

type SysRole = "client" | "service" | "database" | "queue" | "cloud" | "docs";

interface SysNode {
  id: string;
  label: string;
  subtitle: string;
  layer: 0 | 1 | 2; // 0 = Edge/Clients, 1 = Projects/Services, 2 = Data/Docs/Cloud
  role: SysRole;
  color: string;
  repoPath?: string;
}

const ROLE_META: Record<SysRole, { label: string; color: string; bg: string }> = {
  client: { label: "CLIENT", color: "#facc15", bg: "#1f1d10" },
  service: { label: "SERVICE", color: "#818cf8", bg: "#131b32" },
  database: { label: "DATA", color: "#34d399", bg: "#0d241f" },
  queue: { label: "BUS", color: "#fb923c", bg: "#27180d" },
  cloud: { label: "CLOUD", color: "#38bdf8", bg: "#0c2033" },
  docs: { label: "DOCS", color: "#c084fc", bg: "#1e1633" },
};

function classifyRole(label: string, shape: string): { role: SysRole; layer: 0 | 1 | 2 } {
  const low = label.toLowerCase();
  if (
    low.includes("user") ||
    low.includes("client") ||
    low.includes("browser") ||
    low.includes("edge") ||
    shape.startsWith("([")
  ) {
    return { role: "client", layer: 0 };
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
    low.includes("api") && (low.includes("3rd") || low.includes("ext"))
  ) {
    return { role: "cloud", layer: 2 };
  }
  return { role: "service", layer: 1 };
}

function drawRoleNode(
  ctx: CanvasRenderingContext2D,
  node: SysNode,
  cx: number,
  cy: number,
  w: number,
  h: number,
  scale: number,
  selected: boolean
) {
  const meta = ROLE_META[node.role];
  const stroke = selected ? "#fde047" : node.color || meta.color;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = Math.min(h / 2, 10 * scale);

  ctx.save();
  ctx.shadowColor = selected ? "rgba(253, 224, 71, 0.45)" : `${stroke}55`;
  ctx.shadowBlur = (selected ? 16 : 9) * Math.min(1.4, scale);
  ctx.fillStyle = meta.bg;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = (selected ? 2.4 : 1.6) * Math.min(1.3, Math.max(0.75, scale));

  if (node.role === "client") {
    // Pill silhouette for Users / Clients / Edge
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
    ctx.stroke();
  } else if (node.role === "database") {
    // Cylindrical database silhouette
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
  } else if (node.role === "queue") {
    // Hexagonal message bus / queue silhouette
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
    // Folded-corner document silhouette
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
    // Dashed rounded cloud / external service boundary
    ctx.setLineDash([5 * scale, 3 * scale]);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h * 0.42);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Service / Project card with strong colored top accent stripe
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

  // Compact role pill inside top-left when zoomed enough
  if (scale >= 0.55) {
    ctx.font = `700 ${Math.max(6.5, 7.5 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.textAlign = "left";
    ctx.fillStyle = stroke;
    const tagX = node.role === "queue" || node.role === "client" ? x + 16 * scale : x + 9 * scale;
    ctx.fillText(meta.label, tagX, y + 12 * scale);
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#f8fafc";
  ctx.font = `600 ${Math.max(8, 11 * scale).toFixed(1)}px Inter, 'Segoe UI', sans-serif`;
  ctx.fillText(node.label.slice(0, 19), cx, cy + 1 * scale);

  if (scale >= 0.45) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = `${Math.max(7, 9 * scale).toFixed(1)}px 'JetBrains Mono', monospace`;
    ctx.fillText(node.subtitle.slice(0, 21), cx, cy + 13 * scale);
  }

  ctx.restore();
}

interface SysEdge {
  from: string;
  to: string;
  label?: string;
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
      /^([a-zA-Z0-9_-]+)(?:\s*(\[\([^\]]*\)\]|\(\[[^\]]*\]\)|\[[^\]]*\]|\([^)]*\)))?\s*(?:-->|-.->|==>)(?:\|([^|]*)\|)?\s*([a-zA-Z0-9_-]+)(?:\s*(\[\([^\]]*\)\]|\(\[[^\]]*\]\)|\[[^\]]*\]|\([^)]*\)))?/.exec(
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
          .replace(/^\[/, "")
          .replace(/\]$/, "")
          .replace(/^\(/, "")
          .replace(/\)$/, "");
      const from = ensureNode(aId, aShape ? cleanLabel(aShape) : undefined, aShape);
      const to = ensureNode(bId, bShape ? cleanLabel(bShape) : undefined, bShape);
      if (from && to) {
        edges.push({ from, to, label: eLabel?.trim() || undefined });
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

  const [renderMode, setRenderMode] = useState<"2d" | "3d">("3d");
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clis, setClis] = useState<LocalAiCli[]>([]);
  const [selectedCli, setSelectedCli] = useState<string>("");
  const [generating, setGenerating] = useState(false);
  const [archRaw, setArchRaw] = useState<string>("");
  const [orbit, setOrbit] = useState({ yaw: -0.45, pitch: 0.48, zoom: 1 });
  const [camera2D, setCamera2D] = useState({ x: 0, y: 0, zoom: 1 });
  const [nodeOffsets, setNodeOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);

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

  const topology = useMemo(() => {
    const parsed = archRaw ? parseMermaidTopology(archRaw) : { nodes: [], edges: [] };
    if (parsed.nodes.length >= 2) {
      // Link Mermaid nodes whose label matches a workspace project so drilling down enters that repo's C4.
      const linkedNodes = parsed.nodes.map((n) => {
        const lowLabel = n.label.toLowerCase();
        const match = workspaces.find((ws) => lowLabel.includes(ws.name.toLowerCase()));
        return match ? { ...n, repoPath: match.path } : n;
      });
      return { nodes: linkedNodes, edges: parsed.edges, source: "architecture.md" as const };
    }
    // Automatic baseline from all discovered workspace projects (zero AI needed).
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
    for (const n of nodes) {
      if (n.layer === 1) {
        edges.push({ from: "users", to: n.id });
        edges.push({ from: n.id, to: "docs_store" });
        edges.push({ from: n.id, to: "git_mcp" });
      }
    }
    return { nodes, edges, source: "auto-baseline" as const };
  }, [archRaw, workspaces]);

  const visibleTopology = useMemo(() => {
    if (!focusNodeId) return topology;
    const connected = new Set<string>([focusNodeId]);
    const edges = topology.edges.filter((e) => {
      if (e.from === focusNodeId || e.to === focusNodeId) {
        connected.add(e.from);
        connected.add(e.to);
        return true;
      }
      return false;
    });
    const nodes = topology.nodes.filter((n) => connected.has(n.id));
    return { ...topology, nodes, edges };
  }, [topology, focusNodeId]);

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
      const layerNames = ["Edge & Clients", "Projects & Services", "Data, Docs & Cloud"];

      if (renderMode === "2d") {
        const yBands = [cssH * 0.18, cssH * 0.5, cssH * 0.82];
        const pos = new Map<string, { x: number; y: number }>();
        const rects: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

        ctx.save();
        ctx.translate(camera2D.x, camera2D.y);
        ctx.scale(camera2D.zoom, camera2D.zoom);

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

        visibleTopology.edges.forEach((e, idx) => {
          const a = pos.get(e.from);
          const b = pos.get(e.to);
          if (!a || !b) return;
          ctx.strokeStyle = "rgba(129, 140, 248, 0.46)";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y + 18);
          ctx.bezierCurveTo(a.x, (a.y + b.y) / 2, b.x, (a.y + b.y) / 2, b.x, b.y - 18);
          ctx.stroke();

          // Animated flow pulse along the edge
          const p = (t * 0.45 + idx * 0.11) % 1;
          const px = a.x + (b.x - a.x) * p;
          const py = a.y + 18 + (b.y - 18 - (a.y + 18)) * p;
          ctx.fillStyle = "#facc15";
          ctx.beginPath();
          ctx.arc(px, py, 2.5, 0, Math.PI * 2);
          ctx.fill();
        });

        for (const n of visibleTopology.nodes) {
          const p = pos.get(n.id);
          if (!p) continue;
          const w = 166;
          const h = 54;
          const isSelected = n.id === selectedNodeId;
          rects.push({ id: n.id, x: p.x - w / 2, y: p.y - h / 2, w, h });
          drawRoleNode(ctx, n, p.x, p.y, w, h, 1, isSelected);
        }

        ctx.restore();
        nodeRects2DRef.current = rects;
        rafId = window.requestAnimationFrame(draw);
        return;
      }

      // 3D layered perspective projection
      const cx = cssW / 2;
      const cy = cssH / 2 + 10;
      const layerY = [-145, 0, 145];
      const planeW = 300;
      const planeD = 180;

      // Draw translucent stacked planes from bottom to top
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
          const x = cols === 1 ? 0 : -220 + (440 * c) / (cols - 1);
          const z = rows === 1 ? 0 : -110 + (220 * r) / (rows - 1);
          const p = project3D(x, y, z, orbit.yaw, orbit.pitch, orbit.zoom, cx, cy);
          nodePos3D.set(node.id, { ...p, node });
        });
      });

      // Draw edges with animated data-flow pulses
      visibleTopology.edges.forEach((e, idx) => {
        const a = nodePos3D.get(e.from);
        const b = nodePos3D.get(e.to);
        if (!a || !b) return;
        ctx.strokeStyle = "rgba(129, 140, 248, 0.48)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();

        const p = (t * 0.42 + idx * 0.13) % 1;
        const px = a.sx + (b.sx - a.sx) * p;
        const py = a.sy + (b.sy - a.sy) * p;
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.8, 2.8 * ((a.scale + b.scale) * 0.5)), 0, Math.PI * 2);
        ctx.fill();
      });

      // Depth-sorted nodes (store projected rects so 3D click & double-click hit-test accurately)
      const sorted = Array.from(nodePos3D.values()).sort((a, b) => b.depth - a.depth);
      const rects3D: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
      for (const item of sorted) {
        const w = 144 * item.scale;
        const h = 48 * item.scale;
        rects3D.push({ id: item.node.id, x: item.sx - w / 2, y: item.sy - h / 2, w, h });
        drawRoleNode(
          ctx,
          item.node,
          item.sx,
          item.sy,
          w,
          h,
          item.scale,
          item.node.id === selectedNodeId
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
  }, [renderMode, showMarkdown, visibleTopology, orbit, camera2D, nodeOffsets, selectedNodeId]);

  const handleGenerate = async () => {
    const { setDebugConsoleOpen, appendDebugLog } = useAppStore.getState();
    setDebugConsoleOpen(true);
    if (!activeRepo) {
      const msg = "Select a project first to store docs/architecture.md";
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
      showToast(`Running ${selectedCli} — see Debug Console for live output`);
      await dcosmosBridge.generateSystemMapWithCli(activeRepo, selectedCli);
      await refreshActiveRepo();
      showToast("Updated docs/architecture.md via " + selectedCli);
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
    // Reverse order hits the closest/frontmost projected node first.
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return r.id;
      }
    }
    return null;
  };

  const drillIntoNode = (node: SysNode) => {
    if (node.repoPath) {
      void openRepo(node.repoPath, "c4Context");
      return;
    }
    if (node.layer === 1 && activeRepo) {
      void openRepo(activeRepo, "c4Context");
      return;
    }
    setFocusNodeId(node.id);
    setSelectedNodeId(node.id);
    setCamera2D({ x: 0, y: 0, zoom: 1 });
  };

  const selectedSysNode =
    visibleTopology.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const focusedSysNode =
    focusNodeId ? topology.nodes.find((n) => n.id === focusNodeId) ?? null : null;

  const availableClis = clis.filter((c) => c.available);

  return (
    <div className="canvas-stack">
      <div className="system-projects-strip">
        <span className="view-mode-label">
          {activeGroup ? `Workspace: ${activeGroup.name}` : "All Projects"}
        </span>
        <span className="template-badge">
          {topology.source === "architecture.md" ? "AI / docs/architecture.md" : "Auto baseline"}
        </span>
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
          <button
            className={`orbit-btn ${showMarkdown ? "active" : ""}`}
            onClick={() => setShowMarkdown(true)}
          >
            <FileText size={10} /> MD
          </button>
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
                disabled={generating || !activeRepo}
                onClick={() => void handleGenerate()}
              >
                {generating ? <RefreshCw size={12} className="spin" /> : <Sparkles size={12} />}
                {generating ? "Analyzing…" : "Analyze with Agent"}
              </button>
            </>
          ) : (
            <span className="muted-sm">No local CLI (codex/claude/gemini/agy) detected</span>
          )}
          <button
            className="ghost-btn"
            title="Pop out System Architecture into a detached window"
            onClick={() => void dcosmosBridge.openSystemWindow(activeRepo)}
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
          {sysDoc && activeRepo && (
            <button
              className="ghost-btn"
              onClick={() => void dcosmosBridge.openDocWindow(activeRepo, sysDoc.relPath)}
            >
              <ExternalLink size={12} /> Pop Out MD
            </button>
          )}
        </div>
      </div>

      {showMarkdown && activeRepo && sysDoc ? (
        <div className="parallel-pane">
          <DocReaderView
            repoPath={activeRepo}
            docRelPath={sysDoc.relPath}
            onBack={() => setShowMarkdown(false)}
            onPopOut={() => void dcosmosBridge.openDocWindow(activeRepo, sysDoc.relPath)}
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
            <div className="node-floating-card">
              <div className="node-card-title">{selectedSysNode.label}</div>
              <div className="node-card-sub">{selectedSysNode.subtitle}</div>
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button
                  className="primary-sm"
                  onClick={() => drillIntoNode(selectedSysNode)}
                >
                  {selectedSysNode.repoPath || (selectedSysNode.layer === 1 && activeRepo)
                    ? "Open in C4 →"
                    : "Focus Layer →"}
                </button>
                {activeRepo && !selectedSysNode.repoPath && selectedSysNode.layer !== 1 && (
                  <button
                    className="ghost-btn"
                    onClick={() => void openRepo(activeRepo, "c4Context")}
                  >
                    C4 Context →
                  </button>
                )}
                {focusedSysNode && (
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
          <div className="sys-legend" aria-label="Architecture node legend">
            {(["client", "service", "database", "queue", "cloud", "docs"] as SysRole[]).map((role) => (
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
              {renderMode === "3d"
                ? "Drag to orbit · Scroll to zoom · Double-click node for C4"
                : "Drag nodes or canvas · Double-click node for C4"}
            </span>
            {focusedSysNode && (
              <button
                className="hud-btn"
                onClick={() => {
                  setFocusNodeId(null);
                  setCamera2D({ x: 0, y: 0, zoom: 1 });
                }}
              >
                ↑ System ({focusedSysNode.label})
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
              <span>{isFullscreen ? "Exit Full Screen" : "Full Screen"}</span>
            </button>
            <button
              className="hud-btn hud-btn-icon"
              onClick={() => void dcosmosBridge.openSystemWindow(activeRepo)}
              title="Pop out System Architecture into its own window"
            >
              <ExternalLink size={12} />
              <span>Pop Out</span>
            </button>
            <span className="hud-meta">
              {workspaces.length} project{workspaces.length === 1 ? "" : "s"} · {topology.nodes.length} nodes · {topology.edges.length} flows
            </span>
            {workspaces.slice(0, 4).map((ws) => (
              <button
                key={ws.path}
                className="hud-btn"
                onClick={() => void openRepo(ws.path)}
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
