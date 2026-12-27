import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Columns2,
  Copy,
  ExternalLink,
  Flame,
  FolderOpen,
  GitBranch,
  Maximize2,
  Minimize2,
  Network,
  RotateCcw,
  Scan,
  X,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { BlueprintGraph, BlueprintNode, DiagramLens, DiffState, NodeKind } from "../../bridge/types";
import { CanvasContextMenu, type ContextMenuItem } from "../../components/CanvasContextMenu";
import { LoadingBar, LoaderPill } from "../../components/Preloader";
import { TechBadgeRow } from "../../components/TechBadge";
import { detectTechnologies } from "../learn/techGlossary";
import { orbitLensForZoom, useAppStore } from "../../stores/appStore";
import { resolveTheme } from "../settings/themes";
import {
  type Camera2D,
  computeFitCamera,
  dampValue,
  drawArrowHead,
  drawBlueprintGrid,
  drawGlassCard,
  drawPillLabel,
  drawPolylineComet,
  drawPortPin,
  hexAlpha,
  traceRoundedPolyline,
  zoomCameraAtPoint,
} from "./graphGraphics";

export interface BlastRadiusResult {
  active: boolean;
  seedIds: Set<string>;
  upstreamIds: Set<string>;
  downstreamIds: Set<string>;
  impactedEdgeIds: Set<string>;
}

export function computeBlastRadius(
  graph: BlueprintGraph | null,
  selectedNodeId: string | null,
  forceActive = false
): BlastRadiusResult {
  const seedIds = new Set<string>();
  const upstreamIds = new Set<string>();
  const downstreamIds = new Set<string>();
  const impactedEdgeIds = new Set<string>();

  if (!graph || (!forceActive && graph.lens !== "blastRadius")) {
    return { active: false, seedIds, upstreamIds, downstreamIds, impactedEdgeIds };
  }

  if (selectedNodeId && graph.nodes.some((n) => n.id === selectedNodeId)) {
    seedIds.add(selectedNodeId);
  } else {
    for (const n of graph.nodes) {
      if (n.diffState !== "unchanged" || n.activeAgentIds.length > 0) {
        seedIds.add(n.id);
      }
    }
  }

  if (seedIds.size === 0) {
    return { active: false, seedIds, upstreamIds, downstreamIds, impactedEdgeIds };
  }

  const incoming = new Map<string, Array<{ nodeId: string; edgeId: string }>>();
  const outgoing = new Map<string, Array<{ nodeId: string; edgeId: string }>>();
  for (const e of graph.edges) {
    const outList = outgoing.get(e.sourceId) ?? [];
    outList.push({ nodeId: e.targetId, edgeId: e.id });
    outgoing.set(e.sourceId, outList);

    const inList = incoming.get(e.targetId) ?? [];
    inList.push({ nodeId: e.sourceId, edgeId: e.id });
    incoming.set(e.targetId, inList);
  }

  const downQueue = Array.from(seedIds);
  const visitedDown = new Set<string>(seedIds);
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const next of outgoing.get(cur) ?? []) {
      impactedEdgeIds.add(next.edgeId);
      if (!visitedDown.has(next.nodeId)) {
        visitedDown.add(next.nodeId);
        if (!seedIds.has(next.nodeId)) downstreamIds.add(next.nodeId);
        downQueue.push(next.nodeId);
      }
    }
  }

  const upQueue = Array.from(seedIds);
  const visitedUp = new Set<string>(seedIds);
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for (const prev of incoming.get(cur) ?? []) {
      impactedEdgeIds.add(prev.edgeId);
      if (!visitedUp.has(prev.nodeId)) {
        visitedUp.add(prev.nodeId);
        if (!seedIds.has(prev.nodeId)) upstreamIds.add(prev.nodeId);
        upQueue.push(prev.nodeId);
      }
    }
  }

  return { active: true, seedIds, upstreamIds, downstreamIds, impactedEdgeIds };
}

const LENS_OPTIONS: Array<{ id: DiagramLens; label: string }> = [
  { id: "c4Context", label: "C4 Context" },
  { id: "c4Container", label: "C4 Container" },
  { id: "c4Component", label: "C4 Component" },
  { id: "c4Code", label: "C4 Code" },
  { id: "sequence", label: "Sequence" },
  { id: "entityRelation", label: "Entity Relation" },
  { id: "stateMachine", label: "State Machine" },
  { id: "dataflow", label: "Dataflow" },
  { id: "blastRadius", label: "Blast Radius" },
  { id: "runtime", label: "Runtime Ports" },
];

export interface BlueprintCanvasPaneProps {
  id: string;
  lens: DiagramLens;
  scope: string | null;
  graph: BlueprintGraph | null;
  selectedNodeId: string | null;
  loading?: boolean;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onSelectNode: (nodeId: string | null) => void;
  onPinNode: (nodeId: string, x: number, y: number) => Promise<void>;
  onChangeLens: (lens: DiagramLens) => Promise<void>;
  onClose?: () => void;
  onPopOut?: () => void;
  showHeader?: boolean;
}

function diffStrokeColor(state: DiffState, activeAgent: boolean, violates: boolean, fallback: string): string {
  if (violates) return "#f43f5e";
  if (activeAgent) return "#facc15";
  switch (state) {
    case "added":
      return "#34d399";
    case "modified":
      return "#facc15";
    case "removed":
      return "#fb7185";
    default:
      return fallback;
  }
}

function nodeKindShortLabel(kind: NodeKind): string {
  switch (kind) {
    case "actor":
      return "ACTOR";
    case "externalSystem":
      return "EXT";
    case "container":
      return "CONTAINER";
    case "crateOrPackage":
      return "CRATE";
    case "module":
      return "MODULE";
    case "routeOrEndpoint":
      return "ROUTE";
    case "ipcCommand":
      return "IPC";
    case "dbTable":
      return "TABLE";
    case "stateNode":
      return "STATE";
    case "queueOrTopic":
      return "QUEUE";
  }
}

export const BlueprintCanvas: React.FC<{ pane?: BlueprintCanvasPaneProps }> = ({ pane }) => {
  const storeGraph = useAppStore((s) => s.graph);
  const storeLoading = useAppStore((s) => s.loading);
  const storeSelectedNodeId = useAppStore((s) => s.selectedNodeId);
  const storeSelectNode = useAppStore((s) => s.selectNode);
  const storePinNode = useAppStore((s) => s.pinNodePosition);
  const themeId = useAppStore((s) => s.settings.themeId);
  const accentOverride = useAppStore((s) => s.settings.accentColor);
  const showTechBadges = useAppStore((s) => s.settings.showTechBadges ?? true);
  const storeLens = useAppStore((s) => s.lens);
  const storeSetLens = useAppStore((s) => s.setLens);
  const storeZenZoom = useAppStore((s) => s.zenZoom);
  const storeToggleZenZoom = useAppStore((s) => s.toggleZenZoom);
  const storePopOut = useAppStore((s) => s.popOutCanvas);
  const blastMode = useAppStore((s) => s.blastMode);
  const toggleBlastMode = useAppStore((s) => s.toggleBlastMode);
  const activeRepo = useAppStore((s) => s.activeRepo);
  const addSplitPane = useAppStore((s) => s.addSplitPane);
  const setWorkspaceSurface = useAppStore((s) => s.setWorkspaceSurface);
  const setSystemDrillStack = useAppStore((s) => s.setSystemDrillStack);
  const showToast = useAppStore((s) => s.showToast);

  const graph = pane ? pane.graph : storeGraph;
  const isLoading = pane ? Boolean(pane.loading) : storeLoading;
  const selectedNodeId = pane ? pane.selectedNodeId : storeSelectedNodeId;
  const selectNode = pane ? pane.onSelectNode : storeSelectNode;
  const pinNodePosition = pane ? pane.onPinNode : storePinNode;
  const lens = pane ? pane.lens : storeLens;
  const setLens = pane ? pane.onChangeLens : storeSetLens;
  const isFullscreen = pane ? Boolean(pane.isFullscreen) : storeZenZoom;
  const toggleFullscreen = pane?.onToggleFullscreen ?? storeToggleZenZoom;
  const onPopOut = pane ? pane.onPopOut : () => void storePopOut(storeLens);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hudZoom, setHudZoom] = useState(100);
  const [liveFlow, setLiveFlow] = useState(true);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0, dpr: 1 });
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; nodeId: string | null } | null>(
    null
  );

  // Spring-damped camera refs + hover blend map for smooth 60fps interaction and 0% idle CPU.
  const cameraRef = useRef<Camera2D>({ x: 32, y: 24, zoom: 1 });
  const targetCameraRef = useRef<Camera2D>({ x: 32, y: 24, zoom: 1 });
  const hoverBlendRef = useRef<Map<string, number>>(new Map());
  const hoveredNodeIdRef = useRef<string | null>(null);
  const scheduleDrawRef = useRef<() => void>(() => {});

  const dragRef = useRef<{
    mode: "pan" | "node";
    nodeId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const syncTargetCamera = useCallback((next: Camera2D, immediate = false) => {
    targetCameraRef.current = next;
    if (immediate) {
      cameraRef.current = next;
    }
    const pct = Math.round(next.zoom * 100);
    setHudZoom((prev) => (prev === pct ? prev : pct));
    scheduleDrawRef.current();
  }, []);

  const fitGraphToView = useCallback(() => {
    if (!graph || graph.nodes.length === 0) {
      syncTargetCamera({ x: 32, y: 24, zoom: 1 });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of graph.nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    const rect = containerRef.current?.getBoundingClientRect();
    const w = Math.max(320, rect?.width ?? viewport.width ?? 900);
    const h = Math.max(240, rect?.height ?? viewport.height ?? 600);
    syncTargetCamera(computeFitCamera({ minX, minY, maxX, maxY }, w, h, 54));
  }, [graph, syncTargetCamera, viewport.height, viewport.width]);

  const hitTestNode = useCallback(
    (worldX: number, worldY: number): BlueprintNode | null => {
      if (!graph) return null;
      for (let i = graph.nodes.length - 1; i >= 0; i--) {
        const n = graph.nodes[i];
        if (worldX >= n.x && worldX <= n.x + n.width && worldY >= n.y && worldY <= n.y + n.height) {
          return n;
        }
      }
      return null;
    },
    [graph]
  );

  // Keep HiDPI backing buffer synchronized with container size so canvas/text never stretches.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const sync = () => {
      const rect = container.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      setViewport((prev) =>
        prev.width === width && prev.height === height && prev.dpr === dpr
          ? prev
          : { width, height, dpr }
      );
    };

    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(container);
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [isFullscreen]);

  // Smart HiDPI 2D Canvas renderer: 60fps during motion/pulses, 0% CPU when completely idle.
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const theme = resolveTheme(themeId);
    const isLight = Boolean(theme.isLight);
    const accent = accentOverride || theme.accentPrimary;

    let rafId = 0;
    let lastMs = 0;
    const startMs = performance.now();

    const drawFrame = (nowMs: number) => {
      rafId = 0;
      if (document.hidden) return;

      const dt = lastMs > 0 ? Math.min(0.05, (nowMs - lastMs) / 1000) : 0.016;
      lastMs = nowMs;
      const t = (nowMs - startMs) / 1000;

      // Smoothly damp camera toward targetCameraRef
      const cam = cameraRef.current;
      const tgt = targetCameraRef.current;
      const dxCam = Math.abs(tgt.x - cam.x);
      const dyCam = Math.abs(tgt.y - cam.y);
      const dzCam = Math.abs(tgt.zoom - cam.zoom);
      const cameraMoving = dxCam > 0.15 || dyCam > 0.15 || dzCam > 0.001;
      if (cameraMoving && !reducedMotion) {
        cam.x = dampValue(cam.x, tgt.x, 15, dt);
        cam.y = dampValue(cam.y, tgt.y, 15, dt);
        cam.zoom = dampValue(cam.zoom, tgt.zoom, 15, dt);
      } else {
        cam.x = tgt.x;
        cam.y = tgt.y;
        cam.zoom = tgt.zoom;
      }

      // Smoothly damp per-node hover intensities
      let hoverAnimating = false;
      const curHovered = hoveredNodeIdRef.current;
      if (graph) {
        for (const n of graph.nodes) {
          const targetVal = n.id === curHovered ? 1 : 0;
          const prevVal = hoverBlendRef.current.get(n.id) ?? 0;
          if (Math.abs(targetVal - prevVal) > 0.01 && !reducedMotion) {
            hoverBlendRef.current.set(n.id, dampValue(prevVal, targetVal, 16, dt));
            hoverAnimating = true;
          } else {
            hoverBlendRef.current.set(n.id, targetVal);
          }
        }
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

      // Two-tier Unreal drafting grid + radial observatory spotlight
      drawBlueprintGrid(ctx, cssW, cssH, cam, isLight, accent);

      if (!graph) {
        if (cameraMoving) rafId = window.requestAnimationFrame(drawFrame);
        return;
      }

      ctx.save();
      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      const blast = computeBlastRadius(graph, selectedNodeId, blastMode);
      const focusAnchorId = !blast.active ? curHovered ?? selectedNodeId : null;
      const neighborNodeIds = new Set<string>();
      const neighborEdgeIds = new Set<string>();
      if (focusAnchorId) {
        neighborNodeIds.add(focusAnchorId);
        for (const edge of graph.edges) {
          if (edge.sourceId === focusAnchorId || edge.targetId === focusAnchorId) {
            neighborEdgeIds.add(edge.id);
            neighborNodeIds.add(edge.sourceId);
            neighborNodeIds.add(edge.targetId);
          }
        }
      }

      // Only animate continuously when Live Flow is active for dynamic lenses, blast mode, or active MCP agents.
      // Static node selection no longer spins a permanent 60 FPS idle loop.
      const hasMcpAgents = graph.nodes.some((n) =>
        n.activeAgentIds.some((id) => id.startsWith("mcp:"))
      );
      const isDynamicLens = graph.lens === "dataflow" || graph.lens === "runtime";
      const shouldPulse =
        liveFlow && !reducedMotion && (blast.active || hasMcpAgents || isDynamicLens);

      // Sequence lens lifelines
      if (graph.lens === "sequence") {
        const bottomY = 120 + Math.max(1, graph.sequenceSteps.length) * 58;
        ctx.strokeStyle = isLight ? "rgba(15,23,42,0.22)" : "rgba(148,163,184,0.28)";
        ctx.setLineDash([5, 5]);
        for (const n of graph.nodes) {
          const cx = n.x + n.width * 0.5;
          ctx.beginPath();
          ctx.moveTo(cx, n.y + n.height);
          ctx.lineTo(cx, bottomY);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        graph.sequenceSteps.forEach((step, idx) => {
          const from = graph.nodes.find((n) => n.id === step.fromNodeId);
          const to = graph.nodes.find((n) => n.id === step.toNodeId);
          if (!from || !to) return;
          const y = 148 + idx * 54;
          const x1 = from.x + from.width * 0.5;
          const x2 = to.x + to.width * 0.5;
          const stroke = diffStrokeColor(step.diffState, false, false, accent);

          ctx.save();
          ctx.strokeStyle = hexAlpha(stroke, 0.25);
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();

          ctx.strokeStyle = stroke;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();

          const angle = x2 >= x1 ? 0 : Math.PI;
          drawArrowHead(ctx, x2, y, angle, stroke, 7);
          drawPortPin(ctx, x1, y, 3.2, stroke, true, false, isLight);
          drawPortPin(ctx, x2, y, 3.2, stroke, true, false, isLight);
          drawPillLabel(ctx, `${step.index}. ${step.message}`, (x1 + x2) * 0.5, y - 12, stroke, isLight);
          ctx.restore();
        });
      } else {
        // Blueprint Edges with dual-pass bloom, rounded routing, port pins & curve-locked comets
        const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
        graph.edges.forEach((edge, idx) => {
          if (edge.points.length < 2) return;
          const srcNode = nodeMap.get(edge.sourceId);
          const dstNode = nodeMap.get(edge.targetId);
          const isBlastImpacted = blast.active && blast.impactedEdgeIds.has(edge.id);
          const isNeighborEdge = Boolean(focusAnchorId && neighborEdgeIds.has(edge.id));
          const isAgentEdge = Boolean(
            (srcNode && srcNode.activeAgentIds.length > 0) ||
              (dstNode && dstNode.activeAgentIds.length > 0)
          );
          const baseColor = isBlastImpacted
            ? "#fb923c"
            : isAgentEdge
            ? "#facc15"
            : diffStrokeColor(
                edge.diffState,
                false,
                Boolean(edge.violatesRuleId),
                isNeighborEdge ? accent : isLight ? "#64748b" : "#5b6b88"
              );

          const isHighlighted =
            isBlastImpacted ||
            isNeighborEdge ||
            isAgentEdge ||
            Boolean(edge.violatesRuleId) ||
            edge.diffState !== "unchanged";

          ctx.save();
          if (blast.active && !isBlastImpacted) {
            ctx.globalAlpha = 0.14;
          } else if (focusAnchorId && !isNeighborEdge) {
            ctx.globalAlpha = curHovered ? 0.28 : 0.62;
          }

          // Outer conduit bloom pass
          if (isHighlighted) {
            traceRoundedPolyline(ctx, edge.points, 14);
            ctx.strokeStyle = hexAlpha(baseColor, isBlastImpacted || isNeighborEdge ? 0.28 : 0.18);
            ctx.lineWidth = isBlastImpacted || isNeighborEdge ? 6.5 : 5;
            ctx.stroke();
          }

          // Core wire filament
          traceRoundedPolyline(ctx, edge.points, 14);
          ctx.strokeStyle = baseColor;
          ctx.lineWidth = isBlastImpacted || isNeighborEdge ? 2.4 : isHighlighted ? 2.0 : 1.5;
          if (edge.diffState === "removed") {
            ctx.setLineDash([6, 4]);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          // Port sockets & arrowhead
          const first = edge.points[0];
          const last = edge.points[edge.points.length - 1];
          const prev = edge.points[edge.points.length - 2];
          const angle = Math.atan2(last[1] - prev[1], last[0] - prev[0]);

          drawPortPin(
            ctx,
            first[0],
            first[1],
            3.1,
            baseColor,
            true,
            isBlastImpacted || isNeighborEdge,
            isLight
          );
          drawArrowHead(ctx, last[0], last[1], angle, baseColor, isHighlighted ? 8.5 : 7.5);

          // Curve-locked comet pulse for active conduits
          const edgeShouldPulse =
            shouldPulse &&
            (isBlastImpacted ||
              isAgentEdge ||
              (focusAnchorId && isNeighborEdge) ||
              (isDynamicLens && !focusAnchorId));
          if (edgeShouldPulse) {
            const speed = isBlastImpacted ? 0.72 : isAgentEdge ? 0.62 : 0.45;
            const phase = (t * speed + idx * 0.17) % 1;
            drawPolylineComet(
              ctx,
              edge.points,
              phase,
              isBlastImpacted ? "#fb923c" : isAgentEdge ? "#fde047" : accent,
              isBlastImpacted || isNeighborEdge ? 3.3 : 2.6
            );
          }

          if (edge.label && cam.zoom >= 0.52) {
            const midPt = edge.points[Math.floor(edge.points.length / 2)];
            const prevMid = edge.points[Math.max(0, Math.floor(edge.points.length / 2) - 1)];
            const mx = (prevMid[0] + midPt[0]) * 0.5;
            const my = (prevMid[1] + midPt[1]) * 0.5;
            drawPillLabel(
              ctx,
              edge.violatesRuleId ? `! ${edge.violatesRuleId}` : edge.label,
              mx,
              my,
              baseColor,
              isLight
            );
          }
          ctx.restore();
        });
      }

      // Smoked-Glass Unreal Blueprint Nodes
      for (const n of graph.nodes) {
        const hasAgent = n.activeAgentIds.length > 0;
        const selected = n.id === selectedNodeId;
        const hoverAmt = hoverBlendRef.current.get(n.id) ?? 0;
        const isRemoved = n.diffState === "removed";
        const isSeed = blast.active && blast.seedIds.has(n.id);
        const isUp = blast.active && blast.upstreamIds.has(n.id);
        const isDown = blast.active && blast.downstreamIds.has(n.id);
        const isNeighbor = Boolean(focusAnchorId && neighborNodeIds.has(n.id));
        const dimmed =
          isRemoved ||
          (blast.active && !isSeed && !isUp && !isDown) ||
          (Boolean(focusAnchorId) && !isNeighbor && curHovered !== null);

        const stroke = isSeed
          ? "#f43f5e"
          : isUp
          ? "#f59e0b"
          : isDown
          ? "#38bdf8"
          : diffStrokeColor(
              n.diffState,
              hasAgent,
              false,
              selected || hoverAmt > 0.25 ? accent : isLight ? "#4f46e5" : "#818cf8"
            );

        const pulseStrength =
          isSeed || hasAgent
            ? 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(t * 3.4))
            : isUp || isDown
            ? 0.55
            : 0;

        drawGlassCard(ctx, {
          x: n.x,
          y: n.y,
          w: n.width,
          h: n.height,
          radius: 10,
          headerHeight: 22,
          tint: stroke,
          isLight,
          selected,
          hovered: hoverAmt > 0.15,
          activePulse: Math.max(pulseStrength, hoverAmt * 0.7),
          dimmed,
        });

        ctx.save();
        if (dimmed) {
          ctx.globalAlpha = 0.24;
        }

        // Kind micro-tag + WIP diff pill inside Blueprint header bar
        if (cam.zoom >= 0.45) {
          ctx.font = "700 8.5px 'JetBrains Mono', Consolas, monospace";
          ctx.textAlign = "left";
          ctx.fillStyle = isLight ? stroke : hexAlpha(stroke, 0.95);
          ctx.fillText(nodeKindShortLabel(n.kind), n.x + 11, n.y + 14.5);
          if (n.diffState !== "unchanged") {
            const diffBadge =
              n.diffState === "added"
                ? "+ NEW"
                : n.diffState === "removed"
                ? "- REMOVED"
                : "~ WIP";
            ctx.textAlign = "right";
            ctx.fillStyle =
              n.diffState === "added"
                ? "#34d399"
                : n.diffState === "removed"
                ? "#fb7185"
                : "#fbbf24";
            ctx.fillText(diffBadge, n.x + n.width - 10, n.y + 14.5);
            ctx.textAlign = "left";
          }
        }

        // Title + Subtitle
        ctx.textAlign = "left";
        ctx.fillStyle = isLight ? "#0f172a" : "#f8fafc";
        ctx.font = "600 12.5px Inter, 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(truncate(n.label, 27), n.x + 12, n.y + 39);

        if (n.subtitle && cam.zoom >= 0.45) {
          ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
          ctx.font = "10.5px 'JetBrains Mono', Consolas, monospace";
          ctx.fillText(truncate(n.subtitle, 29), n.x + 12, n.y + 56);
        }

        // ER Columns inside card
        const cols = graph.erColumns[n.id];
        if (graph.lens === "entityRelation" && cols && cols.length > 0) {
          let cy = n.y + 70;
          ctx.font = "10px 'JetBrains Mono', monospace";
          for (const c of cols) {
            ctx.fillStyle = c.isPrimary ? "#facc15" : c.isForeignKey ? "#38bdf8" : isLight ? "#334155" : "#cbd5e1";
            const badge = c.isPrimary ? "PK " : c.isForeignKey ? "FK " : "   ";
            ctx.fillText(`${badge}${c.name}: ${c.colType}`, n.x + 12, cy);
            cy += 18;
          }
        }

        // Badges (blast, diff, pinned, runtime port)
        const badges: Array<{ text: string; bg: string; fg: string }> = [];
        if (isSeed) badges.push({ text: "BLAST", bg: "#881337", fg: "#fda4af" });
        else if (isUp) badges.push({ text: "UP", bg: "#78350f", fg: "#fde68a" });
        else if (isDown) badges.push({ text: "DOWN", bg: "#0c4a6e", fg: "#7dd3fc" });
        if (n.diffState === "added") badges.push({ text: "+NEW", bg: "#065f46", fg: "#6ee7b7" });
        if (n.diffState === "modified") badges.push({ text: "~MOD", bg: "#713f12", fg: "#fde047" });
        if (n.pinned) badges.push({ text: "PIN", bg: "#312e81", fg: "#c7d2fe" });
        if (n.activeRuntimePort) {
          badges.push({ text: `:${n.activeRuntimePort}`, bg: "#064e3b", fg: "#34d399" });
        }
        let bx = n.x + n.width - 8;
        ctx.font = "bold 9px 'JetBrains Mono', monospace";
        ctx.textAlign = "right";
        for (const b of badges) {
          const bw = ctx.measureText(b.text).width + 8;
          bx -= bw;
          ctx.fillStyle = b.bg;
          ctx.beginPath();
          ctx.roundRect(bx, n.y - 8, bw, 15, 4);
          ctx.fill();
          ctx.fillStyle = b.fg;
          ctx.fillText(b.text, bx + bw - 4, n.y + 2.5);
          bx -= 4;
        }
        ctx.restore();
      }

      ctx.restore();

      if (cameraMoving || hoverAnimating || shouldPulse) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const scheduleDraw = () => {
      if (!rafId && !document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };
    scheduleDrawRef.current = scheduleDraw;
    scheduleDraw();

    const onVisibility = () => {
      if (!document.hidden) {
        lastMs = 0;
        scheduleDraw();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [graph, selectedNodeId, themeId, accentOverride, viewport, blastMode, liveFlow, hoveredNodeId]);

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    setCtxMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = cameraRef.current;
    const wx = (sx - cam.x) / cam.zoom;
    const wy = (sy - cam.y) / cam.zoom;
    const hit = hitTestNode(wx, wy);
    if (hit) {
      selectNode(hit.id);
      dragRef.current = {
        mode: "node",
        nodeId: hit.id,
        startX: sx,
        startY: sy,
        origX: hit.x,
        origY: hit.y,
      };
    } else {
      dragRef.current = {
        mode: "pan",
        startX: sx,
        startY: sy,
        origX: cam.x,
        origY: cam.y,
      };
    }
  };

  useEffect(() => {
    if (!selectedNodeId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector(".modal-backdrop")) return;
      const st = useAppStore.getState();
      if (st.fullscreenPaneId || st.zenZoom) return;
      e.preventDefault();
      selectNode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedNodeId, selectNode]);

  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = cameraRef.current;
    const wx = (sx - cam.x) / cam.zoom;
    const wy = (sy - cam.y) / cam.zoom;
    if (!hitTestNode(wx, wy) && selectedNodeId) {
      selectNode(null);
    }
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const cam = cameraRef.current;

    const drag = dragRef.current;
    if (!drag) {
      const wx = (sx - cam.x) / cam.zoom;
      const wy = (sy - cam.y) / cam.zoom;
      const hit = hitTestNode(wx, wy);
      const nextHover = hit?.id ?? null;
      if (hoveredNodeIdRef.current !== nextHover) {
        hoveredNodeIdRef.current = nextHover;
        setHoveredNodeId(nextHover);
        scheduleDrawRef.current();
      }
      return;
    }

    if (drag.mode === "pan") {
      const nextCam = {
        ...cam,
        x: drag.origX + (sx - drag.startX),
        y: drag.origY + (sy - drag.startY),
      };
      syncTargetCamera(nextCam, true);
    } else if (drag.nodeId) {
      const nx = drag.origX + (sx - drag.startX) / cam.zoom;
      const ny = drag.origY + (sy - drag.startY) / cam.zoom;
      void pinNodePosition(drag.nodeId, nx, ny);
    }
  };

  const onMouseUp = () => {
    dragRef.current = null;
  };

  const onMouseLeave = () => {
    dragRef.current = null;
    if (hoveredNodeIdRef.current !== null) {
      hoveredNodeIdRef.current = null;
      setHoveredNodeId(null);
      scheduleDrawRef.current();
    }
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.13 : 0.885;
    const nextCam = zoomCameraAtPoint(
      targetCameraRef.current,
      targetCameraRef.current.zoom * factor,
      sx,
      sy,
      0.22,
      3.0
    );
    if (e.ctrlKey && lens.startsWith("c4")) {
      const target = orbitLensForZoom(nextCam.zoom);
      if (target !== lens) void setLens(target);
    }
    syncTargetCamera(nextCam);
  };

  const selectedNode = graph?.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const blastSummary =
    blastMode || graph?.lens === "blastRadius"
      ? computeBlastRadius(graph, selectedNodeId, blastMode)
      : null;

  const ctxNode = ctxMenu?.nodeId ? graph?.nodes.find((n) => n.id === ctxMenu.nodeId) ?? null : null;

  const ctxItems: ContextMenuItem[] = useMemo(() => {
    if (!ctxMenu) return [];
    if (ctxNode) {
      const items: ContextMenuItem[] = [];
      const firstPath = ctxNode.boundPaths[0] ?? null;

      if (activeRepo) {
        const elName =
          activeRepo.split(/[\\/]/).filter(Boolean).pop() || ctxNode.label;
        items.push({
          id: "inspect-internals",
          label: "Inspect Logic & Internals",
          icon: <GitBranch size={13} />,
          onSelect: () => {
            setSystemDrillStack([
              { kind: "system", label: "System" },
              {
                kind: "internals",
                label: firstPath ? `${elName} (${ctxNode.label})` : elName,
                repoPath: activeRepo,
                elementName: elName,
                scopePath: firstPath,
              },
            ]);
            setWorkspaceSurface("system");
          },
        });
      }

      if (firstPath) {
        items.push({
          id: "split-scope",
          label: "Open Scope in Split Pane",
          icon: <Columns2 size={13} />,
          onSelect: () => void addSplitPane(lens, firstPath),
        });
        if (activeRepo) {
          items.push({
            id: "popout-scope",
            label: "Pop Out Scoped Window",
            icon: <ExternalLink size={13} />,
            onSelect: () => void dcosmosBridge.openCanvasWindow(activeRepo, lens, firstPath, ctxNode.label),
          });
        }
      }

      items.push({
        id: "blast-node",
        label: blastMode ? "Disable Blast Radius" : "Highlight Blast Radius",
        icon: <Flame size={13} />,
        dividerBefore: true,
        onSelect: () => toggleBlastMode(),
      });

      if (lens === "c4Context" || lens === "c4Container" || lens === "c4Component") {
        const nextLens: DiagramLens =
          lens === "c4Context"
            ? "c4Container"
            : lens === "c4Container"
            ? "c4Component"
            : "c4Code";
        const nextLabel =
          nextLens === "c4Container"
            ? "C4 Container"
            : nextLens === "c4Component"
            ? "C4 Component"
            : "C4 Code";
        items.push({
          id: "drill-c4",
          label: `Drill to ${nextLabel}`,
          icon: <Network size={13} />,
          onSelect: () => void setLens(nextLens),
        });
      }

      if (firstPath && activeRepo) {
        const fullTarget = `${activeRepo.replace(/[\\/]+$/, "")}\\${firstPath.replace(/\//g, "\\")}`;
        items.push({
          id: "reveal-explorer",
          label: "Reveal in Explorer",
          icon: <FolderOpen size={13} />,
          dividerBefore: true,
          onSelect: () => void dcosmosBridge.openExternalApp(fullTarget, "explorer"),
        });
      }

      items.push({
        id: "copy-info",
        label: firstPath ? "Copy Label & Path" : "Copy Label",
        icon: <Copy size={13} />,
        onSelect: () => {
          const text = firstPath ? `${ctxNode.label} (${firstPath})` : ctxNode.label;
          void navigator.clipboard?.writeText(text);
          showToast("Copied to clipboard");
        },
      });

      return items;
    }

    return [
      ...(selectedNodeId
        ? [
            {
              id: "clear-sel",
              label: "Clear Selection (Esc)",
              icon: <X size={13} />,
              onSelect: () => selectNode(null),
            },
          ]
        : []),
      {
        id: "reset-cam",
        label: "Reset View",
        icon: <RotateCcw size={13} />,
        onSelect: () => syncTargetCamera({ x: 32, y: 24, zoom: 1 }),
      },
      {
        id: "fit-cam",
        label: "Fit Graph to View",
        icon: <Scan size={13} />,
        onSelect: () => fitGraphToView(),
      },
      {
        id: "toggle-blast",
        label: blastMode ? "Disable Blast Radius" : "Enable Blast Radius",
        icon: <Flame size={13} />,
        onSelect: () => toggleBlastMode(),
      },
      {
        id: "open-system",
        label: "Switch to System View",
        icon: <Network size={13} />,
        dividerBefore: true,
        onSelect: () => setWorkspaceSurface("system"),
      },
      {
        id: "fullscreen",
        label: isFullscreen ? "Exit Full Screen" : "Full Screen",
        icon: isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />,
        onSelect: () => toggleFullscreen(),
      },
    ];
  }, [
    ctxMenu,
    ctxNode,
    selectedNodeId,
    selectNode,
    activeRepo,
    lens,
    blastMode,
    isFullscreen,
    addSplitPane,
    setLens,
    setSystemDrillStack,
    setWorkspaceSurface,
    toggleBlastMode,
    toggleFullscreen,
    showToast,
  ]);

  return (
    <div
      ref={containerRef}
      className={`canvas-wrapper${isFullscreen ? " is-fullscreen" : ""}`}
    >
      {pane?.showHeader && (
        <div className="canvas-pane-bar">
          <select
            className="canvas-pane-select"
            value={lens}
            onChange={(e) => void setLens(e.target.value as DiagramLens)}
            aria-label="Canvas lens"
          >
            {LENS_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          {pane.scope && <span className="template-badge">{pane.scope}</span>}
          <div className="canvas-pane-actions">
            {onPopOut && (
              <button className="icon-btn" title="Pop out into native window" onClick={onPopOut}>
                <ExternalLink size={12} />
              </button>
            )}
            {pane.onClose && (
              <button className="icon-btn" title="Close pane" onClick={pane.onClose}>
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="canvas-stage">
        {isLoading && (
          <>
            <LoadingBar label="Loading diagram" />
            <LoaderPill
              message={graph ? "Updating diagram…" : "Loading diagram…"}
              className={graph ? undefined : "is-centered"}
            />
          </>
        )}
        <canvas
          ref={canvasRef}
          className={`blueprint-canvas${hoveredNodeId ? " is-hovering-node" : ""}`}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={onMouseLeave}
          onDoubleClick={onDoubleClick}
          onWheel={onWheel}
          onContextMenu={(e) => {
            e.preventDefault();
            const stage = e.currentTarget.parentElement;
            if (!stage) return;
            const stageRect = stage.getBoundingClientRect();
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            const cam = cameraRef.current;
            const wx = (sx - cam.x) / cam.zoom;
            const wy = (sy - cam.y) / cam.zoom;
            const hit = hitTestNode(wx, wy);
            if (hit) {
              selectNode(hit.id);
            }
            setCtxMenu({
              x: e.clientX - stageRect.left,
              y: e.clientY - stageRect.top,
              nodeId: hit?.id ?? null,
            });
          }}
        />

        {ctxMenu && (
          <CanvasContextMenu
            x={ctxMenu.x}
            y={ctxMenu.y}
            header={ctxNode ? ctxNode.label : lens}
            subHeader={ctxNode ? `${ctxNode.kind} · ${ctxNode.diffState}` : `${graph?.nodes.length ?? 0} nodes`}
            items={ctxItems}
            onClose={() => setCtxMenu(null)}
          />
        )}

        <div className="canvas-hud">
          <span>{hudZoom}%</span>
          <button className="hud-btn" onClick={fitGraphToView} title="Fit all nodes in view">
            Fit
          </button>
          <button
            className="hud-btn"
            onClick={() => syncTargetCamera({ x: 32, y: 24, zoom: 1 })}
          >
            Reset
          </button>
          <button
            className={`hud-btn hud-btn-icon${liveFlow ? " is-active" : ""}`}
            onClick={() => setLiveFlow((v) => !v)}
            title="Toggle dynamic signal pulses on active, hovered, and blast-radius conduits"
          >
            <Activity size={12} />
            <span>Flow</span>
          </button>
          <button
            className="hud-btn hud-btn-icon"
            onClick={toggleFullscreen}
            title={isFullscreen ? "Exit Full Screen (Esc / Ctrl+Shift+Z)" : "Full Screen Canvas (Ctrl+Shift+Z)"}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            <span>{isFullscreen ? "Exit Full Screen" : "Full Screen"}</span>
          </button>
          {onPopOut && !pane?.showHeader && (
            <button
              className="hud-btn hud-btn-icon"
              onClick={onPopOut}
              title="Pop out this canvas into a separate window"
            >
              <ExternalLink size={12} />
              <span>Pop Out</span>
            </button>
          )}
          {graph && (
            <span className="hud-meta">
              {graph.nodes.length} nodes · {graph.edges.length} edges · {graph.computeDurationMs.toFixed(1)} ms
            </span>
          )}
          {blastSummary && (
            <span className="hud-meta">
              {blastSummary.active
                ? `Blast: ${blastSummary.seedIds.size} seed · ${blastSummary.upstreamIds.size} up · ${blastSummary.downstreamIds.size} down`
                : "Click a node to inspect blast radius"}
            </span>
          )}
        </div>

        {selectedNode && (
          <div className="node-floating-card">
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
              <div className="node-card-title">{selectedNode.label}</div>
              <button
                type="button"
                className="icon-btn"
                style={{ width: 20, height: 20, flexShrink: 0 }}
                title="Clear selection (Esc)"
                aria-label="Clear selection"
                onClick={() => selectNode(null)}
              >
                <X size={12} />
              </button>
            </div>
            <div className="node-card-sub">
              {selectedNode.kind} · {selectedNode.diffState}
              {selectedNode.pinned ? " · pinned" : ""}
              {selectedNode.subtitle ? ` · ${selectedNode.subtitle}` : ""}
            </div>
            {selectedNode.contractDeltaSummary && (
              <div className="node-card-delta">{selectedNode.contractDeltaSummary}</div>
            )}
            {showTechBadges && (
              <TechBadgeRow
                entries={detectTechnologies({
                  label: selectedNode.label,
                  subtitle: selectedNode.subtitle,
                  kind: selectedNode.kind,
                  paths: selectedNode.boundPaths,
                  delta: selectedNode.contractDeltaSummary,
                  limit: 5,
                })}
                compact
              />
            )}
            {selectedNode.boundPaths.length > 0 && (
              <div className="node-card-paths">
                {selectedNode.boundPaths.slice(0, 3).map((p) => (
                  <div key={p}>{p}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
