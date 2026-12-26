import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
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
  X,
} from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { BlueprintGraph, BlueprintNode, DiagramLens, DiffState } from "../../bridge/types";
import { CanvasContextMenu, type ContextMenuItem } from "../../components/CanvasContextMenu";
import { orbitLensForZoom, useAppStore } from "../../stores/appStore";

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

export const BlueprintCanvas: React.FC<{ pane?: BlueprintCanvasPaneProps }> = ({ pane }) => {
  const storeGraph = useAppStore((s) => s.graph);
  const storeSelectedNodeId = useAppStore((s) => s.selectedNodeId);
  const storeSelectNode = useAppStore((s) => s.selectNode);
  const storePinNode = useAppStore((s) => s.pinNodePosition);
  const themeId = useAppStore((s) => s.settings.themeId);
  const accentOverride = useAppStore((s) => s.settings.accentColor);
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
  const [camera, setCamera] = useState({ x: 32, y: 24, zoom: 1 });
  const [viewport, setViewport] = useState({ width: 0, height: 0, dpr: 1 });
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; nodeId: string | null } | null>(
    null
  );
  const dragRef = useRef<{
    mode: "pan" | "node";
    nodeId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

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

  // Dirty-flag HiDPI 2D Canvas render: 0% CPU when stationary!
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const raf = window.requestAnimationFrame(() => {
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

      const scaleX = targetW / cssW;
      const scaleY = targetH / cssH;
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      const isLight = themeId === "starlight-daylight" || themeId === "classic-paper";
      const accent = accentOverride || (isLight ? "#4f46e5" : "#818cf8");
      ctx.clearRect(0, 0, cssW, cssH);

      // Subtle dot grid
      ctx.save();
      const gridStep = 28 * camera.zoom;
      if (gridStep >= 10) {
        ctx.fillStyle = isLight ? "rgba(15,23,42,0.09)" : "rgba(148,163,184,0.12)";
        const ox = ((camera.x % gridStep) + gridStep) % gridStep;
        const oy = ((camera.y % gridStep) + gridStep) % gridStep;
        for (let gx = ox; gx < cssW; gx += gridStep) {
          for (let gy = oy; gy < cssH; gy += gridStep) {
            ctx.fillRect(gx, gy, 1.5, 1.5);
          }
        }
      }
      ctx.restore();

      if (!graph) return;

      ctx.save();
      ctx.translate(camera.x, camera.y);
      ctx.scale(camera.zoom, camera.zoom);

      const blast = computeBlastRadius(graph, selectedNodeId, blastMode);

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
          ctx.strokeStyle = diffStrokeColor(step.diffState, false, false, accent);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();

          ctx.fillStyle = isLight ? "#0f172a" : "#e2e8f0";
          ctx.font = "11px 'JetBrains Mono', monospace";
          ctx.textAlign = "center";
          ctx.fillText(`${step.index}. ${step.message}`, (x1 + x2) * 0.5, y - 6);
        });
      } else {
        // Edges
        for (const edge of graph.edges) {
          if (edge.points.length < 2) continue;
          const isBlastImpacted = blast.active && blast.impactedEdgeIds.has(edge.id);
          const color = isBlastImpacted
            ? "#fb923c"
            : diffStrokeColor(
                edge.diffState,
                false,
                Boolean(edge.violatesRuleId),
                isLight ? "#64748b" : "#475569"
              );
          ctx.save();
          if (blast.active && !isBlastImpacted) {
            ctx.globalAlpha = 0.16;
          }
          ctx.strokeStyle = color;
          ctx.lineWidth = isBlastImpacted
            ? 2.6
            : edge.violatesRuleId || edge.diffState !== "unchanged"
            ? 2.2
            : 1.6;
          if (edge.diffState === "removed") {
            ctx.setLineDash([6, 4]);
          }
          ctx.beginPath();
          ctx.moveTo(edge.points[0][0], edge.points[0][1]);
          for (let i = 1; i < edge.points.length; i++) {
            ctx.lineTo(edge.points[i][0], edge.points[i][1]);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          // Arrowhead
          const last = edge.points[edge.points.length - 1];
          const prev = edge.points[edge.points.length - 2];
          const angle = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.moveTo(last[0], last[1]);
          ctx.lineTo(last[0] - 8 * Math.cos(angle - 0.45), last[1] - 8 * Math.sin(angle - 0.45));
          ctx.lineTo(last[0] - 8 * Math.cos(angle + 0.45), last[1] - 8 * Math.sin(angle + 0.45));
          ctx.closePath();
          ctx.fill();

          if (edge.label && camera.zoom >= 0.55) {
            const mx = (prev[0] + last[0]) * 0.5;
            const my = (prev[1] + last[1]) * 0.5 - 5;
            ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
            ctx.font = "10px 'JetBrains Mono', monospace";
            ctx.textAlign = "center";
            ctx.fillText(edge.violatesRuleId ? `! ${edge.violatesRuleId}` : edge.label, mx, my);
          }
          ctx.restore();
        }
      }

      // Nodes
      for (const n of graph.nodes) {
        const hasAgent = n.activeAgentIds.length > 0;
        const selected = n.id === selectedNodeId;
        const isSeed = blast.active && blast.seedIds.has(n.id);
        const isUp = blast.active && blast.upstreamIds.has(n.id);
        const isDown = blast.active && blast.downstreamIds.has(n.id);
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
              selected ? accent : isLight ? "rgba(79,70,229,0.45)" : "rgba(129,140,248,0.45)"
            );

        ctx.save();
        if (blast.active && !isSeed && !isUp && !isDown) {
          ctx.globalAlpha = 0.2;
        }

        // Blast radius or Starlight Gold agent halo
        if (isSeed || isUp || isDown) {
          ctx.save();
          ctx.strokeStyle = isSeed
            ? "rgba(244, 63, 94, 0.35)"
            : isUp
            ? "rgba(245, 158, 11, 0.32)"
            : "rgba(56, 189, 248, 0.32)";
          ctx.lineWidth = 6;
          roundRect(ctx, n.x - 3, n.y - 3, n.width + 6, n.height + 6, 11);
          ctx.stroke();
          ctx.restore();
        } else if (hasAgent) {
          ctx.save();
          ctx.strokeStyle = "rgba(250, 204, 21, 0.35)";
          ctx.lineWidth = 6;
          roundRect(ctx, n.x - 3, n.y - 3, n.width + 6, n.height + 6, 11);
          ctx.stroke();
          ctx.restore();
        }

        ctx.fillStyle = isLight ? "#ffffff" : "#151d30";
        ctx.strokeStyle = stroke;
        ctx.lineWidth = selected ? 2.4 : 1.5;
        roundRect(ctx, n.x, n.y, n.width, n.height, 9);
        ctx.fill();
        ctx.stroke();

        // Top color bar indicating kind
        ctx.fillStyle = stroke;
        roundRect(ctx, n.x + 1, n.y + 1, n.width - 2, 4, 3);
        ctx.fill();

        ctx.textAlign = "left";
        ctx.fillStyle = isLight ? "#0f172a" : "#f8fafc";
        ctx.font = "600 12.5px Inter, 'Segoe UI', system-ui, sans-serif";
        ctx.fillText(truncate(n.label, 28), n.x + 12, n.y + 26);

        if (n.subtitle && camera.zoom >= 0.45) {
          ctx.fillStyle = isLight ? "#475569" : "#94a3b8";
          ctx.font = "10.5px 'JetBrains Mono', Consolas, monospace";
          ctx.fillText(truncate(n.subtitle, 30), n.x + 12, n.y + 44);
        }

        // ER Columns inside card
        const cols = graph.erColumns[n.id];
        if (graph.lens === "entityRelation" && cols && cols.length > 0) {
          let cy = n.y + 58;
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
          roundRect(ctx, bx, n.y - 9, bw, 15, 4);
          ctx.fill();
          ctx.fillStyle = b.fg;
          ctx.fillText(b.text, bx + bw - 4, n.y + 2);
          bx -= 4;
        }
        ctx.restore();
      }

      ctx.restore();
    });

    return () => window.cancelAnimationFrame(raf);
  }, [graph, camera, selectedNodeId, themeId, accentOverride, viewport, blastMode]);

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    setCtxMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wx = (sx - camera.x) / camera.zoom;
    const wy = (sy - camera.y) / camera.zoom;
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
      selectNode(null);
      dragRef.current = {
        mode: "pan",
        startX: sx,
        startY: sy,
        origX: camera.x,
        origY: camera.y,
      };
    }
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (drag.mode === "pan") {
      setCamera((c) => ({ ...c, x: drag.origX + (sx - drag.startX), y: drag.origY + (sy - drag.startY) }));
    } else if (drag.nodeId) {
      const nx = drag.origX + (sx - drag.startX) / camera.zoom;
      const ny = drag.origY + (sy - drag.startY) / camera.zoom;
      void pinNodePosition(drag.nodeId, nx, ny);
    }
  };

  const onMouseUp = () => {
    dragRef.current = null;
  };

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setCamera((c) => {
      const nextZoom = Math.min(2.6, Math.max(0.25, c.zoom * factor));
      if (e.ctrlKey && lens.startsWith("c4")) {
        const target = orbitLensForZoom(nextZoom);
        if (target !== lens) void setLens(target);
      }
      return { ...c, zoom: nextZoom };
    });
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
      {
        id: "reset-cam",
        label: "Reset View",
        icon: <RotateCcw size={13} />,
        onSelect: () => setCamera({ x: 32, y: 24, zoom: 1 }),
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
        <canvas
          ref={canvasRef}
          className="blueprint-canvas"
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={onMouseUp}
          onWheel={onWheel}
          onContextMenu={(e) => {
            e.preventDefault();
            const stage = e.currentTarget.parentElement;
            if (!stage) return;
            const stageRect = stage.getBoundingClientRect();
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = e.clientX - rect.left;
            const sy = e.clientY - rect.top;
            const wx = (sx - camera.x) / camera.zoom;
            const wy = (sy - camera.y) / camera.zoom;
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
          <span>{Math.round(camera.zoom * 100)}%</span>
          <button className="hud-btn" onClick={() => setCamera({ x: 32, y: 24, zoom: 1 })}>
            Reset View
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
            <div className="node-card-title">{selectedNode.label}</div>
            <div className="node-card-sub">
              {selectedNode.kind} · {selectedNode.diffState}
              {selectedNode.pinned ? " · pinned" : ""}
            </div>
            {selectedNode.contractDeltaSummary && (
              <div className="node-card-delta">{selectedNode.contractDeltaSummary}</div>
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

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
