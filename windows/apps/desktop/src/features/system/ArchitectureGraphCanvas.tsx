import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Box, Layers, LocateFixed } from "lucide-react";
import {
  dampValue,
  drawBezierComet,
  drawBlueprintGrid,
  zoomCameraAtPoint,
} from "../canvas/graphGraphics";
import { resolveTheme } from "../settings/themes";
import {
  computeLogicFlowLayout2D,
  drawRoleNode,
  edgeColorForKind,
  type SysEdge,
  type SysNode,
} from "./sysCanvasRenderer";

export interface ArchitectureGraphCanvasProps {
  nodes: SysNode[];
  edges: SysEdge[];
  themeId: string;
  accentColor?: string | null;
  highlightNodeIds?: Set<string> | null;
  highlightEdgeIds?: Set<string> | null;
  activeNodeId?: string | null;
  selectedNodeId?: string | null;
  previewBranchEdgeId?: string | null;
  previewTargetNodeId?: string | null;
  initialMode?: "2d" | "3d";
  autoFrameTrigger?: number;
  onSelectNode?: (nodeId: string | null) => void;
  onDrillNode?: (node: SysNode) => void;
  showControls?: boolean;
}

/**
 * Shared 2D / 3D blueprint `<canvas>` used by the dedicated Request Journey Studio
 * (reusing the exact same grid, glass cards, icons, spring camera, and signal pulses
 * as SystemArchitectureView).
 */
export const ArchitectureGraphCanvas: React.FC<ArchitectureGraphCanvasProps> = ({
  nodes,
  edges,
  themeId,
  accentColor,
  highlightNodeIds = null,
  highlightEdgeIds = null,
  activeNodeId = null,
  selectedNodeId = null,
  previewBranchEdgeId = null,
  previewTargetNodeId = null,
  initialMode = "2d",
  autoFrameTrigger = 0,
  onSelectNode,
  onDrillNode,
  showControls = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomHudRef = useRef<HTMLSpanElement | null>(null);

  const [renderMode, setRenderMode] = useState<"2d" | "3d">(initialMode);
  const [liveFlow, setLiveFlow] = useState(true);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [nodeOffsets, setNodeOffsets] = useState<Record<string, { x: number; y: number }>>({});

  const camera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const targetCamera2DRef = useRef({ x: 0, y: 0, zoom: 1 });
  const orbitRef = useRef({ yaw: -0.42, pitch: 0.46, zoom: 1 });
  const targetOrbitRef = useRef({ yaw: -0.42, pitch: 0.46, zoom: 1 });
  const viewportSizeRef = useRef({ w: 800, h: 520 });
  const hoveredNodeIdRef = useRef<string | null>(null);
  const nodeRects2DRef = useRef<Array<{ id: string; x: number; y: number; w: number; h: number }>>([]);
  const nodeRects3DRef = useRef<Array<{ id: string; x: number; y: number; w: number; h: number }>>([]);
  const dragRef = useRef<
    | { mode: "orbit"; x: number; y: number; yaw: number; pitch: number }
    | { mode: "pan2d"; x: number; y: number; cx: number; cy: number }
    | { mode: "node2d"; nodeId: string; x: number; y: number; ox: number; oy: number }
    | null
  >(null);
  const scheduleDrawRef = useRef<() => void>(() => {});
  const manualPanUntilRef = useRef<number>(0);

  const syncCamera2D = useCallback((next: { x: number; y: number; zoom: number }, immediate = false) => {
    targetCamera2DRef.current = next;
    if (immediate) camera2DRef.current = next;
    scheduleDrawRef.current();
  }, []);

  const syncOrbit = useCallback((next: { yaw: number; pitch: number; zoom: number }, immediate = false) => {
    targetOrbitRef.current = next;
    if (immediate) orbitRef.current = next;
    scheduleDrawRef.current();
  }, []);

  const centerOnActiveNode = useCallback(
    (force = false) => {
      if (!force && performance.now() < manualPanUntilRef.current) return;
      if (renderMode === "3d") {
        if (force) syncOrbit({ yaw: -0.42, pitch: 0.46, zoom: 1 });
        return;
      }
      if (!activeNodeId || nodes.length === 0) {
        if (force) syncCamera2D({ x: 0, y: 0, zoom: 1 });
        return;
      }
      const { w: cssW, h: cssH } = viewportSizeRef.current;
      const posMap = computeLogicFlowLayout2D(nodes, edges, cssW, cssH);
      const base = posMap.get(activeNodeId);
      if (!base) return;
      const off = nodeOffsets[activeNodeId] ?? { x: 0, y: 0 };
      const nx = base.x + off.x;
      const ny = base.y + off.y;
      const zoom = force ? 1 : targetCamera2DRef.current.zoom;
      syncCamera2D({
        x: cssW * 0.5 - nx * zoom,
        y: cssH * 0.5 - ny * zoom,
        zoom,
      });
    },
    [activeNodeId, edges, nodeOffsets, nodes, renderMode, syncCamera2D, syncOrbit]
  );

  // Auto-frame smoothly whenever activeNodeId or explicit trigger changes.
  useEffect(() => {
    centerOnActiveNode(false);
  }, [activeNodeId, autoFrameTrigger, centerOnActiveNode]);

  // Reset offsets when the graph changes completely.
  const graphSignature = nodes.map((n) => n.id).join(",");
  useEffect(() => {
    setNodeOffsets({});
    syncCamera2D({ x: 0, y: 0, zoom: 1 }, true);
  }, [graphSignature, syncCamera2D]);

  // Track container size cleanly with ResizeObserver.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      viewportSizeRef.current = {
        w: Math.max(1, el.clientWidth),
        h: Math.max(1, el.clientHeight),
      };
      scheduleDrawRef.current();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Main 2D & 3D render loop (0.0% idle CPU when settled and flow is off).
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const theme = resolveTheme(themeId);
    const isLight = Boolean(theme.isLight);
    const accent = accentColor || theme.accentPrimary;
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

      const c2 = camera2DRef.current;
      const tc2 = targetCamera2DRef.current;
      const o3 = orbitRef.current;
      const to3 = targetOrbitRef.current;
      let moving = false;
      if (!reducedMotion) {
        c2.x = dampValue(c2.x, tc2.x, 15, dt);
        c2.y = dampValue(c2.y, tc2.y, 15, dt);
        c2.zoom = dampValue(c2.zoom, tc2.zoom, 15, dt);
        o3.yaw = dampValue(o3.yaw, to3.yaw, 14, dt);
        o3.pitch = dampValue(o3.pitch, to3.pitch, 14, dt);
        o3.zoom = dampValue(o3.zoom, to3.zoom, 14, dt);
        moving =
          Math.abs(tc2.x - c2.x) > 0.2 ||
          Math.abs(tc2.y - c2.y) > 0.2 ||
          Math.abs(tc2.zoom - c2.zoom) > 0.002 ||
          Math.abs(to3.yaw - o3.yaw) > 0.002 ||
          Math.abs(to3.pitch - o3.pitch) > 0.002 ||
          Math.abs(to3.zoom - o3.zoom) > 0.002;
        if (!moving) {
          c2.x = tc2.x;
          c2.y = tc2.y;
          c2.zoom = tc2.zoom;
          o3.yaw = to3.yaw;
          o3.pitch = to3.pitch;
          o3.zoom = to3.zoom;
        }
      } else {
        camera2DRef.current = { ...tc2 };
        orbitRef.current = { ...to3 };
      }

      if (zoomHudRef.current) {
        const pct = `${Math.round((renderMode === "3d" ? o3.zoom : c2.zoom) * 100)}%`;
        if (zoomHudRef.current.textContent !== pct) {
          zoomHudRef.current.textContent = pct;
        }
      }

      const cssW = Math.max(1, viewportSizeRef.current.w);
      const cssH = Math.max(1, viewportSizeRef.current.h);
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.max(1, Math.round(cssW * dpr));
      const targetH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const t = (nowMs - startMs) * 0.001;
      const curHovered = hoveredNodeIdRef.current;

      if (renderMode === "2d") {
        drawBlueprintGrid(ctx, cssW, cssH, c2, isLight, accent);
        ctx.save();
        ctx.translate(c2.x, c2.y);
        ctx.scale(c2.zoom, c2.zoom);

        const basePos = computeLogicFlowLayout2D(nodes, edges, cssW, cssH);
        const pos = new Map<string, { x: number; y: number }>();
        for (const n of nodes) {
          const b = basePos.get(n.id) ?? { x: cssW / 2, y: cssH / 2 };
          const off = nodeOffsets[n.id] ?? { x: 0, y: 0 };
          pos.set(n.id, { x: b.x + off.x, y: b.y + off.y });
        }

        // Draw edges
        for (const e of edges) {
          const a = pos.get(e.from);
          const b = pos.get(e.to);
          if (!a || !b) continue;
          const isHighlighted = highlightEdgeIds ? highlightEdgeIds.has(e.id) : false;
          const isPreview = previewBranchEdgeId === e.id;
          const isDimmed = Boolean(highlightEdgeIds && !isHighlighted && !isPreview);

          const x1 = a.x + 84;
          const y1 = a.y;
          const x2 = b.x - 84;
          const y2 = b.y;
          const mx = (x1 + x2) / 2;

          ctx.save();
          if (isDimmed) ctx.globalAlpha = 0.2;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.bezierCurveTo(mx, y1, mx, y2, x2, y2);
          if (isPreview) {
            ctx.strokeStyle = "#facc15";
            ctx.lineWidth = 2.6;
            ctx.setLineDash([7, 5]);
          } else {
            ctx.strokeStyle = isHighlighted ? accent : edgeColorForKind(e.kind, false);
            ctx.lineWidth = isHighlighted ? 2.5 : 1.5;
          }
          ctx.stroke();
          ctx.setLineDash([]);

          if (liveFlow && !reducedMotion && (isHighlighted || isPreview)) {
            drawBezierComet(
              ctx,
              { x: x1, y: y1 },
              { x: mx, y: y1 },
              { x: mx, y: y2 },
              { x: x2, y: y2 },
              (t * (isPreview ? 0.9 : 0.65)) % 1,
              isPreview ? "#fde047" : accent,
              isLight ? 3.5 : 4.0
            );
          }

          if (e.label) {
            ctx.font = `600 9.5px 'JetBrains Mono', monospace`;
            ctx.textAlign = "center";
            ctx.fillStyle = isPreview
              ? "#fde047"
              : isHighlighted
              ? isLight
                ? "#0f172a"
                : "#f8fafc"
              : isLight
              ? "#475569"
              : "#94a3b8";
            ctx.fillText(e.label, mx, (y1 + y2) / 2 - 7);
          }
          ctx.restore();
        }

        // Draw nodes
        const rects: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
        for (const n of nodes) {
          const p = pos.get(n.id);
          if (!p) continue;
          const w = n.role === "decision" ? 158 : 168;
          const h = n.role === "decision" ? 64 : 54;
          const isActive = n.id === activeNodeId;
          const isSel = n.id === selectedNodeId || n.id === previewTargetNodeId;
          const isDimmed = Boolean(
            highlightNodeIds && !highlightNodeIds.has(n.id) && n.id !== previewTargetNodeId
          );
          drawRoleNode(
            ctx,
            n,
            p.x,
            p.y,
            w,
            h,
            1,
            isSel,
            isActive,
            isDimmed,
            n.id === curHovered,
            isActive ? 0.65 + 0.35 * Math.sin(t * 4) : 0,
            isLight
          );
          rects.push({ id: n.id, x: p.x - w / 2, y: p.y - h / 2, w, h });
        }

        ctx.restore();
        nodeRects2DRef.current = rects;
        if (moving || (liveFlow && !reducedMotion)) {
          rafId = window.requestAnimationFrame(draw);
        } else {
          rafId = 0;
        }
        return;
      }

      // 3D Observatory Hologram Table (matching SystemArchitectureView)
      drawBlueprintGrid(
        ctx,
        cssW,
        cssH,
        { x: cssW * 0.5, y: cssH * 0.5, zoom: 0.75 },
        isLight,
        accent
      );

      const cosY = Math.cos(o3.yaw);
      const sinY = Math.sin(o3.yaw);
      const cosP = Math.cos(o3.pitch);
      const sinP = Math.sin(o3.pitch);
      const fov = 760 * o3.zoom;

      const project = (wx: number, wy: number, wz: number) => {
        const rx = wx * cosY - wz * sinY;
        const rz = wx * sinY + wz * cosY;
        const ry = wy * cosP - rz * sinP;
        const pz = wy * sinP + rz * cosP + 640;
        const s = fov / Math.max(120, pz);
        return { x: cssW * 0.5 + rx * s, y: cssH * 0.5 + ry * s, scale: s, depth: pz };
      };

      const layout2D = computeLogicFlowLayout2D(nodes, edges, cssW, cssH);
      const projMap = new Map<string, { x: number; y: number; scale: number; depth: number }>();
      for (const n of nodes) {
        const b = layout2D.get(n.id) ?? { x: cssW / 2, y: cssH / 2 };
        const wx = (b.x - cssW * 0.5) * 0.95;
        const wy = n.layer === 0 ? -95 : n.layer === 2 ? 95 : 0;
        const wz = (b.y - cssH * 0.5) * 0.95;
        projMap.set(n.id, project(wx, wy, wz));
      }

      for (const e of edges) {
        const a = projMap.get(e.from);
        const b = projMap.get(e.to);
        if (!a || !b) continue;
        const isHighlighted = highlightEdgeIds ? highlightEdgeIds.has(e.id) : false;
        const isPreview = previewBranchEdgeId === e.id;
        ctx.save();
        if (highlightEdgeIds && !isHighlighted && !isPreview) ctx.globalAlpha = 0.18;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        if (isPreview) {
          ctx.strokeStyle = "#facc15";
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 4]);
        } else {
          ctx.strokeStyle = isHighlighted ? accent : edgeColorForKind(e.kind, false);
          ctx.lineWidth = isHighlighted ? 2.4 : 1.3;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      const sorted = nodes
        .map((node) => ({ node, p: projMap.get(node.id)! }))
        .filter((x) => Boolean(x.p))
        .sort((a, b) => b.p.depth - a.p.depth);

      const rects3D: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];
      for (const { node, p } of sorted) {
        const w = (node.role === "decision" ? 138 : 146) * p.scale;
        const h = (node.role === "decision" ? 54 : 48) * p.scale;
        const isActive = node.id === activeNodeId;
        const isSel = node.id === selectedNodeId || node.id === previewTargetNodeId;
        const isDimmed = Boolean(
          highlightNodeIds && !highlightNodeIds.has(node.id) && node.id !== previewTargetNodeId
        );
        drawRoleNode(
          ctx,
          node,
          p.x,
          p.y,
          w,
          h,
          p.scale,
          isSel,
          isActive,
          isDimmed,
          node.id === curHovered,
          isActive ? 0.65 + 0.35 * Math.sin(t * 4) : 0,
          isLight
        );
        rects3D.push({ id: node.id, x: p.x - w / 2, y: p.y - h / 2, w, h });
      }
      nodeRects3DRef.current = rects3D;

      if (moving || (liveFlow && !reducedMotion)) {
        rafId = window.requestAnimationFrame(draw);
      } else {
        rafId = 0;
      }
    };

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(draw);
    };
    scheduleDrawRef.current = schedule;
    schedule();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scheduleDrawRef.current = () => {};
    };
  }, [
    themeId,
    accentColor,
    renderMode,
    nodes,
    edges,
    nodeOffsets,
    highlightNodeIds,
    highlightEdgeIds,
    activeNodeId,
    selectedNodeId,
    previewBranchEdgeId,
    previewTargetNodeId,
    liveFlow,
  ]);

  const hitTest2D = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cam = camera2DRef.current;
    const wx = (clientX - rect.left - cam.x) / Math.max(0.1, cam.zoom);
    const wy = (clientY - rect.top - cam.y) / Math.max(0.1, cam.zoom);
    for (let i = nodeRects2DRef.current.length - 1; i >= 0; i--) {
      const r = nodeRects2DRef.current[i];
      if (wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) return r.id;
    }
    return null;
  };

  const hitTest3D = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    for (let i = nodeRects3DRef.current.length - 1; i >= 0; i--) {
      const r = nodeRects3DRef.current[i];
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) return r.id;
    }
    return null;
  };

  return (
    <div ref={containerRef} className="canvas-wrapper arch-shared-canvas">
      <canvas
        ref={canvasRef}
        className={`blueprint-canvas${hoveredNodeId ? " is-hovering-node" : ""}`}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          const hitId =
            renderMode === "3d" ? hitTest3D(e.clientX, e.clientY) : hitTest2D(e.clientX, e.clientY);
          if (hitId) onSelectNode?.(hitId);
          if (renderMode === "3d") {
            manualPanUntilRef.current = performance.now() + 4000;
            dragRef.current = {
              mode: "orbit",
              x: e.clientX,
              y: e.clientY,
              yaw: targetOrbitRef.current.yaw,
              pitch: targetOrbitRef.current.pitch,
            };
            return;
          }
          if (hitId) {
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
            manualPanUntilRef.current = performance.now() + 4000;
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
              scheduleDrawRef.current();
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
            setNodeOffsets((prev) => ({
              ...prev,
              [d.nodeId]: { x: d.ox + (e.clientX - d.x) / zoom, y: d.oy + (e.clientY - d.y) / zoom },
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
            scheduleDrawRef.current();
          }
        }}
        onDoubleClick={(e) => {
          const hitId =
            renderMode === "3d" ? hitTest3D(e.clientX, e.clientY) : hitTest2D(e.clientX, e.clientY);
          if (!hitId) return;
          const node = nodes.find((n) => n.id === hitId);
          if (node) onDrillNode?.(node);
        }}
        onWheel={(e) => {
          e.preventDefault();
          manualPanUntilRef.current = performance.now() + 4000;
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          if (renderMode === "3d") {
            syncOrbit({
              ...targetOrbitRef.current,
              zoom: Math.max(0.25, Math.min(4.5, targetOrbitRef.current.zoom * factor)),
            });
          } else {
            const rect = e.currentTarget.getBoundingClientRect();
            syncCamera2D(
              zoomCameraAtPoint(
                targetCamera2DRef.current,
                targetCamera2DRef.current.zoom * factor,
                e.clientX - rect.left,
                e.clientY - rect.top,
                0.2,
                4.5
              )
            );
          }
        }}
      />

      {showControls && (
        <div className="canvas-hud">
          <span ref={zoomHudRef}>100%</span>
          <div className="orbit-switcher">
            <button
              className={`orbit-btn ${renderMode === "2d" ? "active" : ""}`}
              onClick={() => setRenderMode("2d")}
            >
              <Layers size={10} /> 2D
            </button>
            <button
              className={`orbit-btn ${renderMode === "3d" ? "active" : ""}`}
              onClick={() => setRenderMode("3d")}
            >
              <Box size={10} /> 3D
            </button>
          </div>
          <button
            className="hud-btn hud-btn-icon"
            title="Center active hop (F)"
            onClick={() => centerOnActiveNode(true)}
          >
            <LocateFixed size={11} />
            <span>Center</span>
          </button>
          <button
            className={`hud-btn hud-btn-icon${liveFlow ? " is-active" : ""}`}
            onClick={() => setLiveFlow((v) => !v)}
            title="Toggle signal flow pulses"
          >
            <Activity size={11} />
            <span>Flow</span>
          </button>
          <span className="hud-meta">
            {nodes.length} nodes · {edges.length} flows
          </span>
        </div>
      )}
    </div>
  );
};
