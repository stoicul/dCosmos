import React, { useId, useMemo, useState } from "react";
import { Code2, Maximize2, Shapes, X } from "lucide-react";
import { computeFlowLayout, FLOW_CARD_H, FLOW_CARD_W, type FlowPoint } from "../system/flowLayout";
import { layoutSystemMap } from "../system/systemMap";
import { parseDiagram, wrapLabel, type FlowDiagram, type NodeShape, type SequenceDiagram } from "./mermaidParse";

const MARGIN = 20;

interface Drawing {
  w: number;
  h: number;
  body: React.ReactNode;
}

const Lines: React.FC<{ lines: string[]; x: number; y: number; step: number; className: string }> = ({
  lines,
  x,
  y,
  step,
  className,
}) => (
  <text x={x} y={y - ((lines.length - 1) * step) / 2} className={className} textAnchor="middle" dominantBaseline="central">
    {lines.map((l, i) => (
      <tspan key={i} x={x} dy={i ? step : 0}>
        {l}
      </tspan>
    ))}
  </text>
);

const Shape: React.FC<{ x: number; y: number; shape: NodeShape }> = ({ x, y, shape }) => {
  const [w, h] = [FLOW_CARD_W, FLOW_CARD_H];
  const [l, t] = [x - w / 2, y - h / 2];
  if (shape === "store") {
    const r = 8;
    return (
      <>
        <path
          className="dg-node dg-store"
          d={`M${l},${t + r} a${w / 2},${r} 0 0 1 ${w},0 v${h - 2 * r} a${w / 2},${r} 0 0 1 ${-w},0 z`}
        />
        <path className="dg-store-lid" d={`M${l},${t + r} a${w / 2},${r} 0 0 0 ${w},0`} />
      </>
    );
  }
  if (shape === "decision") {
    const c = 18;
    return (
      <path
        className="dg-node dg-decision"
        d={`M${l + c},${t} h${w - 2 * c} l${c},${h / 2} l${-c},${h / 2} h${-(w - 2 * c)} l${-c},${-h / 2} z`}
      />
    );
  }
  return <rect className="dg-node" x={l} y={t} width={w} height={h} rx={shape === "round" ? h / 2 : 9} />;
};

/** Where the line from the middle of a box to `to` leaves the box. */
function borderPoint(box: { x: number; y: number; w: number; h: number }, to: FlowPoint): FlowPoint {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const [dx, dy] = [to.x - cx, to.y - cy];
  const k = Math.min(box.w / 2 / Math.max(1e-6, Math.abs(dx)), box.h / 2 / Math.max(1e-6, Math.abs(dy)));
  return { x: cx + dx * k, y: cy + dy * k };
}

function smooth(points: FlowPoint[], sideways: boolean): string {
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const c1 = sideways ? { x: (a.x + b.x) / 2, y: a.y } : { x: a.x, y: (a.y + b.y) / 2 };
    const c2 = sideways ? { x: (a.x + b.x) / 2, y: b.y } : { x: b.x, y: (a.y + b.y) / 2 };
    d += ` C${c1.x},${c1.y} ${c2.x},${c2.y} ${b.x},${b.y}`;
  }
  return d;
}

function drawFlow(d: FlowDiagram, arrowId: string): Drawing {
  const label = (x: number, y: number, text: string, key: string) => {
    const short = text.replace(/\n/g, " ");
    const shown = short.length > 30 ? `${short.slice(0, 29)}…` : short;
    const w = shown.length * 6.2 + 12;
    return (
      <g key={key}>
        <title>{short}</title>
        <rect className="dg-label-bg" x={x - w / 2} y={y - 9} width={w} height={18} rx={5} />
        <text className="dg-label" x={x} y={y} textAnchor="middle" dominantBaseline="central">
          {shown}
        </text>
      </g>
    );
  };
  const nodes = (at: (id: string) => FlowPoint) =>
    d.nodes.map((n) => {
      const p = at(n.id);
      return (
        <g key={n.id}>
          <title>{n.label}</title>
          <Shape x={p.x} y={p.y} shape={n.shape} />
          <Lines lines={wrapLabel(n.label, 27, 3)} x={p.x} y={p.y + (n.shape === "store" ? 4 : 0)} step={16} className="dg-text" />
        </g>
      );
    });
  const edge = (e: FlowDiagram["edges"][number], path: string) => (
    <path
      key={e.id}
      className={`dg-edge${e.dashed ? " is-dashed" : ""}`}
      d={path}
      markerEnd={e.arrow ? `url(#${arrowId})` : undefined}
    />
  );

  if (!d.groups.length) {
    const layout = computeFlowLayout(d.nodes, d.edges, d.direction);
    const xs: number[] = [layout.bounds.minX, layout.bounds.maxX];
    const ys: number[] = [layout.bounds.minY, layout.bounds.maxY];
    for (const r of layout.routes.values()) for (const p of r) xs.push(p.x), ys.push(p.y);
    for (const l of layout.labels.values()) xs.push(l.x - 90, l.x + 90);
    const [minX, minY] = [Math.min(...xs) - MARGIN, Math.min(...ys) - MARGIN];
    return {
      w: Math.max(...xs) + MARGIN - minX,
      h: Math.max(...ys) + MARGIN - minY,
      body: (
        <g transform={`translate(${-minX},${-minY})`}>
          {d.edges.map((e) => {
            const route = layout.routes.get(e.id);
            if (route) return edge(e, smooth(route, d.direction === "lr"));
            const p = layout.pos.get(e.from)!;
            // A step that goes back to itself.
            const [x, y] = [p.x + FLOW_CARD_W / 2, p.y];
            return edge(e, `M${x - 30},${y - FLOW_CARD_H / 2} c0,-30 50,-20 30,24`);
          })}
          {nodes((id) => layout.pos.get(id)!)}
          {d.edges.map((e) => {
            const l = layout.labels.get(e.id);
            return e.label && l ? label(l.x, l.y, e.label, e.id) : null;
          })}
        </g>
      ),
    };
  }

  const map = layoutSystemMap(
    d.nodes.map((n) => ({ id: n.id, groupId: n.group })),
    d.groups.map((g) => ({ ...g, color: "" })),
    d.edges,
    d.direction === "lr" ? 2.2 : 1.2
  );
  const box = (id: string) => {
    const p = map.pos.get(id);
    return p
      ? { x: p.x - FLOW_CARD_W / 2, y: p.y - FLOW_CARD_H / 2, w: FLOW_CARD_W, h: FLOW_CARD_H }
      : map.frames.find((f) => f.id === id) ?? null;
  };
  const lines = d.edges.flatMap((e) => {
    const [a, b] = [box(e.from), box(e.to)];
    if (!a || !b || a === b) return [];
    const mid = (r: typeof a) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
    return [{ e, from: borderPoint(a, mid(b)), to: borderPoint(b, mid(a)) }];
  });
  return {
    w: map.w + MARGIN * 2,
    h: map.h + MARGIN * 2,
    body: (
      <g transform={`translate(${MARGIN},${MARGIN})`}>
        {map.frames.map((f) => (
          <g key={f.id}>
            <rect className="dg-frame" x={f.x} y={f.y} width={f.w} height={f.h} rx={12} />
            <text className="dg-frame-label" x={f.x + 18} y={f.y + 30}>
              {f.label.replace(/\n/g, " ")}
            </text>
          </g>
        ))}
        {lines.map(({ e, from, to }) => edge(e, `M${from.x},${from.y} L${to.x},${to.y}`))}
        {nodes((id) => map.pos.get(id)!)}
        {lines.map(({ e, from, to }) => (e.label ? label((from.x + to.x) / 2, (from.y + to.y) / 2, e.label, e.id) : null))}
      </g>
    ),
  };
}

function drawSequence(d: SequenceDiagram, arrowId: string): Drawing {
  const column = Math.max(
    170,
    Math.min(280, ...[Math.max(0, ...d.items.map((i) => (i.kind === "message" ? i.text.length * 6 + 30 : 0)))])
  );
  const head = 46;
  const x = new Map(d.actors.map((a, i) => [a.id, MARGIN + column / 2 + i * column]));
  const width = MARGIN * 2 + column * d.actors.length;
  let y = MARGIN + head + 18;
  const rows = d.items.map((item, i) => {
    if (item.kind === "divider") {
      y += 32;
      return (
        <g key={i}>
          <line className="dg-divider" x1={MARGIN} x2={width - MARGIN} y1={y} y2={y} />
          <rect className="dg-label-bg" x={MARGIN} y={y - 9} width={item.text.length * 6.4 + 14} height={18} rx={5} />
          <text className="dg-label" x={MARGIN + 7} y={y} dominantBaseline="central">
            {item.text}
          </text>
        </g>
      );
    }
    if (item.kind === "note") {
      const at = item.over.map((id) => x.get(id)!);
      const lines = wrapLabel(item.text, Math.max(26, Math.round((Math.max(...at) - Math.min(...at) + column - 20) / 6.4)), 5);
      const h = lines.length * 15 + 12;
      const left = Math.min(...at) - column / 2 + 10;
      const w = Math.max(...at) - Math.min(...at) + column - 20;
      const top = y + 14;
      y = top + h;
      return (
        <g key={i}>
          <rect className="dg-note" x={left} y={top} width={w} height={h} rx={6} />
          <Lines lines={lines} x={left + w / 2} y={top + h / 2} step={15} className="dg-label" />
        </g>
      );
    }
    const [a, b] = [x.get(item.from)!, x.get(item.to)!];
    const lines = wrapLabel(item.text, Math.round((Math.max(column, Math.abs(a - b)) - 24) / 6), 3);
    y += 24 + lines.length * 14;
    const path = a === b ? `M${a},${y - 8} h34 v16 h-32` : `M${a},${y} L${b},${y}`;
    return (
      <g key={i}>
        <path className={`dg-edge${item.dashed ? " is-dashed" : ""}`} d={path} markerEnd={`url(#${arrowId})`} />
        <Lines lines={lines} x={a === b ? a + 44 : (a + b) / 2} y={y - 9 - ((lines.length - 1) * 14) / 2 - (a === b ? 8 : 0)} step={14} className="dg-label" />
      </g>
    );
  });
  const bottom = y + 26;
  return {
    w: width,
    h: bottom + MARGIN,
    body: (
      <>
        {d.actors.map((a) => (
          <g key={a.id}>
            <title>{a.label}</title>
            <line className="dg-lifeline" x1={x.get(a.id)} x2={x.get(a.id)} y1={MARGIN + head} y2={bottom} />
            <rect className="dg-node" x={x.get(a.id)! - column / 2 + 10} y={MARGIN} width={column - 20} height={head} rx={9} />
            <Lines lines={wrapLabel(a.label, Math.round((column - 30) / 7), 2)} x={x.get(a.id)!} y={MARGIN + head / 2} step={15} className="dg-text" />
          </g>
        ))}
        {rows}
      </>
    ),
  };
}

export const DocDiagram: React.FC<{ source: string }> = ({ source }) => {
  const arrowId = `dg-arrow-${useId().replace(/:/g, "")}`;
  const [showSource, setShowSource] = useState(false);
  const [large, setLarge] = useState(false);
  const drawing = useMemo(() => {
    try {
      const d = parseDiagram(source);
      return d && (d.kind === "flow" ? drawFlow(d, arrowId) : drawSequence(d, arrowId));
    } catch {
      return null;
    }
  }, [source, arrowId]);

  const svg = drawing && (
    <svg
      viewBox={`0 0 ${drawing.w} ${drawing.h}`}
      style={{ width: drawing.w, minWidth: large ? drawing.w : Math.min(drawing.w, 420) }}
      role="img"
      aria-label="Diagram"
    >
      <defs>
        <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path className="dg-arrow" d="M0,0 L10,5 L0,10 z" />
        </marker>
      </defs>
      {drawing.body}
    </svg>
  );

  return (
    <div
      className={`doc-diagram${large ? " is-large" : ""}`}
      onKeyDown={(e) => {
        if (large && e.key === "Escape") {
          e.stopPropagation();
          setLarge(false);
        }
      }}
    >
      <div className="doc-code-head">
        <span>{drawing ? "Diagram" : "Diagram source"}</span>
        {drawing && (
          <span className="doc-code-actions">
            <button onClick={() => setShowSource((v) => !v)}>
              {showSource ? <Shapes size={12} /> : <Code2 size={12} />} {showSource ? "Diagram" : "Source"}
            </button>
            <button autoFocus={large} onClick={() => setLarge((v) => !v)}>
              {large ? <X size={12} /> : <Maximize2 size={12} />} {large ? "Close" : "Enlarge"}
            </button>
          </span>
        )}
      </div>
      {svg && !showSource ? <div className="doc-diagram-canvas">{svg}</div> : <pre>{source}</pre>}
    </div>
  );
};
