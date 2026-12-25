import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2 } from "lucide-react";
import type { BlueprintNode, DiffState } from "../../bridge/types";
import { orbitLensForZoom, useAppStore } from "../../stores/appStore";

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

export const BlueprintCanvas: React.FC = () => {
  const graph = useAppStore((s) => s.graph);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const selectNode = useAppStore((s) => s.selectNode);
  const pinNodePosition = useAppStore((s) => s.pinNodePosition);
  const themeId = useAppStore((s) => s.settings.themeId);
  const accentOverride = useAppStore((s) => s.settings.accentColor);
  const lens = useAppStore((s) => s.lens);
  const setLens = useAppStore((s) => s.setLens);
  const zenZoom = useAppStore((s) => s.zenZoom);
  const toggleZenZoom = useAppStore((s) => s.toggleZenZoom);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [camera, setCamera] = useState({ x: 32, y: 24, zoom: 1 });
  const [viewport, setViewport] = useState({ width: 0, height: 0, dpr: 1 });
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
  }, [zenZoom]);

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
          const color = diffStrokeColor(
            edge.diffState,
            false,
            Boolean(edge.violatesRuleId),
            isLight ? "#64748b" : "#475569"
          );
          ctx.strokeStyle = color;
          ctx.lineWidth = edge.violatesRuleId || edge.diffState !== "unchanged" ? 2.2 : 1.6;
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
        }
      }

      // Nodes
      for (const n of graph.nodes) {
        const hasAgent = n.activeAgentIds.length > 0;
        const selected = n.id === selectedNodeId;
        const stroke = diffStrokeColor(
          n.diffState,
          hasAgent,
          false,
          selected ? accent : isLight ? "rgba(79,70,229,0.45)" : "rgba(129,140,248,0.45)"
        );

        // Starlight Gold agent halo
        if (hasAgent) {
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

        // Badges (diff, pinned, runtime port)
        const badges: Array<{ text: string; bg: string; fg: string }> = [];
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
      }

      ctx.restore();
    });

    return () => window.cancelAnimationFrame(raf);
  }, [graph, camera, selectedNodeId, themeId, accentOverride, viewport]);

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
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

  return (
    <div
      ref={containerRef}
      className={`canvas-wrapper${zenZoom ? " is-fullscreen" : ""}`}
    >
      <canvas
        ref={canvasRef}
        className="blueprint-canvas"
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
        onWheel={onWheel}
      />

      <div className="canvas-hud">
        <span>{Math.round(camera.zoom * 100)}%</span>
        <button className="hud-btn" onClick={() => setCamera({ x: 32, y: 24, zoom: 1 })}>
          Reset View
        </button>
        <button
          className="hud-btn hud-btn-icon"
          onClick={toggleZenZoom}
          title={zenZoom ? "Exit Full Screen (Esc / Ctrl+Shift+Z)" : "Full Screen Canvas (Ctrl+Shift+Z)"}
        >
          {zenZoom ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          <span>{zenZoom ? "Exit Full Screen" : "Full Screen"}</span>
        </button>
        {graph && (
          <span className="hud-meta">
            {graph.nodes.length} nodes · {graph.edges.length} edges · {graph.computeDurationMs.toFixed(1)} ms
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
