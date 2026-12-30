import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Maximize2, RefreshCw, Search } from "lucide-react";
import { dcosmosBridge } from "../../bridge/dcosmosBridge";
import type { DataFlow, DiffScope, RepoChangeSummary, SystemInventory } from "../../bridge/types";
import {
  buildFlowModel,
  changedFileIndexes,
  layoutCity,
  layoutRiver,
  highlightShown,
  mergeSmall,
  reachOfChanges,
  rippleFrom,
  summarizeImpact,
  traceNode,
  type Box,
  type FlowModel,
  type FlowNode,
} from "./dataFlow";
import { blockHeights, drawCity, drawRiver, hitCity, impactColor, projectColor, type CityHit, type FlowHighlight, type FlowScene } from "./dataFlowRenderer";
import { createProjection, DEFAULT_ORBIT, MAX_PITCH, MIN_PITCH, type Orbit } from "./systemMapRenderer";

interface Props {
  repoPaths: string[];
  /** Changes when the code was read again. */
  revision: unknown;
  inventory: SystemInventory | null;
  mode: "2d" | "3d";
  isLight: boolean;
}

type Scope = "off" | DiffScope;
const SCOPES: Array<{ id: Scope; label: string; title: string }> = [
  { id: "off", label: "Off", title: "Show the data flow without changes" },
  { id: "wip", label: "Uncommitted", title: "Everything not committed yet" },
  { id: "head", label: "Last commit", title: "What the latest commit changed" },
  { id: "branch", label: "Branch", title: "Committed changes since this branch left main" },
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shortFile = (path: string) => path.split("/").slice(-2).join("/");
const START_ORBIT: Orbit = { ...DEFAULT_ORBIT, yaw: -0.24, pitch: 0.9, panY: 34 };
/** Space for the legend below the picture. */
const LEGEND_H = 50;
const MAX_KEPT = 26;

/** Shows which screen calls which endpoint, where the data goes, and what a change can affect. */
export const DataFlowView: React.FC<Props> = ({ repoPaths, revision, inventory, mode, isLight }) => {
  const [flow, setFlow] = useState<DataFlow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>("off");
  const [changes, setChanges] = useState<RepoChangeSummary[] | null>(null);
  const [changesError, setChangesError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** One changed area whose impact is shown alone. */
  const [onlyChange, setOnlyChange] = useState<number | null>(null);
  const [whatIf, setWhatIf] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const [onlyLit, setOnlyLit] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [size, setSize] = useState({ w: 0, h: 0 });

  const pathsKey = repoPaths.join("|");
  const loadedKey = useRef("");
  useEffect(() => {
    let cancelled = false;
    if (loadedKey.current !== pathsKey) {
      setFlow(null);
      setSelected(null);
      setExpanded(new Set());
    }
    const timer = window.setTimeout(
      () => {
        dcosmosBridge
          .scanDataFlow(pathsKey.split("|").filter(Boolean))
          .then((next) => {
            if (cancelled) return;
            loadedKey.current = pathsKey;
            setError(next ? null : "The data flow is read from your files, which needs the desktop app.");
            setFlow((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
          })
          .catch((e) => !cancelled && setError(String(e)));
      },
      loadedKey.current === pathsKey ? 800 : 0
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pathsKey, revision]);

  useEffect(() => {
    if (scope === "off" || !flow) return;
    let cancelled = false;
    setChanges(null);
    setOnlyChange(null);
    setChangesError(null);
    dcosmosBridge
      .listRepoChanges(flow.projects.map((p) => p.path), scope)
      .then((c) => !cancelled && setChanges(c))
      .catch((e) => !cancelled && setChangesError(String(e)));
    return () => {
      cancelled = true;
    };
  }, [scope, flow]);

  const model = useMemo(() => (flow ? buildFlowModel(flow, inventory) : null), [flow, inventory]);
  const nodeById = useMemo(() => new Map(model?.nodes.map((n) => [n.id, n])), [model]);
  const node = selected ? nodeById.get(selected) ?? null : null;

  const changed = useMemo(() => (flow && changes && scope !== "off" ? changedFileIndexes(flow, changes) : null), [flow, changes, scope]);
  // The impact of the files in Git, or of the selected node when asked for.
  const reach = useMemo(() => (flow && changed ? reachOfChanges(flow, changed.files) : []), [flow, changed]);
  const gitFiles = reach.find((c) => c.area === onlyChange)?.files ?? changed?.files ?? null;
  const startFiles = node ? (whatIf ? node.files : null) : gitFiles;
  const impactKey = startFiles?.join(",");
  const impact = useMemo(
    () => (model && startFiles && startFiles.length > 0 ? summarizeImpact(model, rippleFrom(model.flow, startFiles)) : null),
    [model, impactKey]
  );
  const highlight = useMemo((): FlowHighlight | null => {
    if (impact) return { kind: "impact", nodes: impact.nodes, links: impact.links };
    if (!model || !node) return null;
    return { kind: "trace", ...traceNode(model.links, node.id) };
  }, [impact, model, node]);

  const picture = useMemo(() => {
    if (!model) return null;
    // When most of the system is affected, only the start of it stays apart.
    const isWide = (highlight?.nodes.size ?? 0) > MAX_KEPT;
    const keep = new Set([...(highlight?.nodes ?? [])].flatMap(([id, step]) => (isWide && !onlyLit && step !== 0 ? [] : [id])));
    if (onlyLit && highlight) {
      return {
        nodes: model.nodes.filter((n) => keep.has(n.id)),
        links: model.links.filter((l) => highlight.links.has(l.id)),
        shownAs: new Map([...keep].map((id) => [id, id])),
      };
    }
    return mergeSmall(model, keep, expanded, mode === "3d" ? 15 : 10);
  }, [model, highlight, onlyLit, expanded, mode]);
  const shownHighlight = useMemo(
    () => (model && picture && highlight ? highlightShown(highlight, model.links, picture.shownAs) : null),
    [model, picture, highlight]
  );
  const river = useMemo(() => (model && picture ? layoutRiver(model, picture.nodes, picture.links) : null), [model, picture]);
  const city = useMemo(() => (model && picture ? layoutCity(model, picture.nodes, picture.links) : null), [model, picture]);

  // --- Canvas ---
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const camera = useRef({ x: 0, y: 0, zoom: 1 });
  const orbit = useRef<Orbit>(START_ORBIT);
  const shownBoxes = useRef<Map<string, Box>>(new Map());
  const shownHeights = useRef<Map<string, number>>(new Map());
  const hits = useRef<CityHit[]>([]);
  const drag = useRef<{ x: number; y: number; moved: boolean; pans: boolean } | null>(null);
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const watch = new ResizeObserver(() => setSize({ w: host.clientWidth, h: host.clientHeight }));
    watch.observe(host);
    return () => watch.disconnect();
  }, []);

  const fit = useCallback(() => {
    orbit.current = START_ORBIT;
    if (river && size.w > 0) {
      const zoom = Math.min(1.25, (size.w - 64) / Math.max(1, river.w), (size.h - 24 - LEGEND_H) / Math.max(1, river.h));
      camera.current = { zoom, x: (size.w - river.w * zoom) / 2, y: (size.h + 24 - LEGEND_H - river.h * zoom) / 2 };
    }
    redraw.current();
  }, [river, size]);
  useEffect(fit, [mode, river, size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const layout = mode === "2d" ? river : city;
    if (!canvas || !ctx || !picture || !layout || size.w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scene: FlowScene = { picture, highlight: shownHighlight, selected, hovered, isLight, time: null };
    const goal = blockHeights(scene);
    const isFlowing = !calm && Boolean(highlight || hovered);
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      frame = 0;
      const k = calm ? 1 : 1 - Math.exp(-(now - last) / 90);
      last = now;
      let moving = false;
      const ease = (a: number, b: number) => {
        if (Math.abs(b - a) < 0.4) return b;
        moving = true;
        return a + (b - a) * k;
      };
      shownBoxes.current = new Map(
        [...layout.boxes].map(([id, b]) => {
          const a = shownBoxes.current.get(id) ?? b;
          return [id, { x: ease(a.x, b.x), y: ease(a.y, b.y), w: b.w, h: ease(a.h, b.h) }];
        })
      );
      shownHeights.current = new Map([...goal].map(([id, h]) => [id, ease(shownHeights.current.get(id) ?? 0, h)]));
      scene.time = isFlowing ? now / 1000 : null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size.w, size.h);
      if (mode === "2d" && river) {
        const c = camera.current;
        ctx.translate(c.x, c.y);
        ctx.scale(c.zoom, c.zoom);
        drawRiver(ctx, scene, river, shownBoxes.current, c.zoom);
      } else if (city) {
        hits.current = drawCity(ctx, scene, city, shownBoxes.current, shownHeights.current, createProjection(city, orbit.current, size.w, size.h - LEGEND_H, START_ORBIT));
      }
      if (moving || isFlowing) frame = requestAnimationFrame(step);
    };
    redraw.current = () => {
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(step);
      }
    };
    redraw.current();
    return () => {
      cancelAnimationFrame(frame);
      redraw.current = () => {};
    };
  }, [picture, river, city, shownHighlight, selected, hovered, isLight, mode, size]);
  // The two views place nodes differently: do not slide from one to the other.
  useMemo(() => {
    shownBoxes.current = new Map();
    shownHeights.current = new Map();
  }, [mode]);

  const hit = (e: { clientX: number; clientY: number }): string | null => {
    const r = canvasRef.current!.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    if (mode === "3d") return hitCity(hits.current, x, y);
    const c = camera.current;
    const [wx, wy] = [(x - c.x) / c.zoom, (y - c.y) / c.zoom];
    for (const [id, b] of shownBoxes.current) if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h) return id;
    return null;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const [x, y] = [e.clientX - r.left, e.clientY - r.top];
      const by = Math.exp(-e.deltaY * 0.0014);
      if (mode === "3d") {
        const o = orbit.current;
        const zoom = Math.max(0.5, Math.min(6, o.zoom * by));
        const k = zoom / o.zoom;
        const [cx, cy] = [size.w / 2, (size.h - LEGEND_H) / 2 - 16];
        orbit.current = { ...o, zoom, panX: x - cx - (x - cx - o.panX) * k, panY: y - cy - (y - cy - o.panY) * k };
      } else {
        const c = camera.current;
        const zoom = Math.max(0.15, Math.min(4, c.zoom * by));
        const k = zoom / c.zoom;
        camera.current = { zoom, x: x - (x - c.x) * k, y: y - (y - c.y) * k };
      }
      redraw.current();
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [mode, size]);

  const select = (id: string | null) => {
    if (id?.startsWith("more:")) {
      setExpanded((e) => new Set([...e, id]));
      return;
    }
    setSelected(id);
    setWhatIf(false);
    if (!id) setOnlyLit(false);
  };

  return (
    <div
      className="flow-view"
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected) {
          e.stopPropagation();
          select(null);
        }
      }}
    >
      <div className="flow-canvas" ref={hostRef}>
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label="Data flow between screens, APIs and data. The same information is listed in the panel."
          style={{ width: size.w, height: size.h, cursor: hovered ? "pointer" : "grab" }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, moved: false, pans: mode === "2d" || e.shiftKey || e.button === 1 };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) {
              const id = hit(e);
              if (id !== hovered) setHovered(id);
              return;
            }
            const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
            if (!d.moved && Math.hypot(dx, dy) < 4) return;
            Object.assign(d, { x: e.clientX, y: e.clientY, moved: true });
            const o = orbit.current;
            if (mode === "2d") camera.current = { ...camera.current, x: camera.current.x + dx, y: camera.current.y + dy };
            else if (d.pans) orbit.current = { ...o, panX: o.panX + dx, panY: o.panY + dy };
            else orbit.current = { ...o, yaw: o.yaw + dx * 0.006, pitch: Math.max(MIN_PITCH, Math.min(MAX_PITCH, o.pitch + dy * 0.005)) };
            redraw.current();
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (d && !d.moved && e.button === 0) select(hit(e));
          }}
          onPointerLeave={() => !drag.current && setHovered(null)}
        />
        {!model && (
          <div className="flow-note" role="status">
            {error ?? (
              <>
                <RefreshCw size={13} className="spin" /> Reading calls, endpoints and tables…
              </>
            )}
          </div>
        )}
        {model && model.nodes.length === 0 && (
          <div className="flow-note" role="status">
            No calls between screens, endpoints or tables were found in this workspace.
          </div>
        )}
        {model && model.nodes.length > 0 && (
          <div className="flow-legend">
            {highlight?.kind === "impact" ? (
              ["Changed", "1 step away", "2 steps", "3 or more"].map((t, i) => (
                <span key={t}>
                  <i style={{ background: impactColor(i) }} /> {t}
                </span>
              ))
            ) : (
              <span>
                {mode === "2d"
                  ? "Thicker lines carry more calls"
                  : highlight
                  ? "Taller blocks are closer to the selected one"
                  : "Taller blocks have more traffic"}
              </span>
            )}
            <span>{mode === "3d" ? "Drag to turn · Shift-drag to move" : "Drag to move · wheel to zoom"}</span>
            <button className="orbit-btn" onClick={fit}>
              <Maximize2 size={10} /> Fit
            </button>
          </div>
        )}
      </div>

      {model && model.nodes.length > 0 && (
        <aside className="flow-panel" aria-label="Data flow details">
          {node ? (
            <NodeDetails model={model} node={node} whatIf={whatIf} onWhatIf={setWhatIf} onSelect={select} />
          ) : (
            <>
              <FlowSearch model={model} query={query} onQuery={setQuery} onSelect={select} />
              {!query && (
                <>
                  <section>
                    <h3>Impact of changes</h3>
                    <div className="paths-scope" role="group" aria-label="Which changes to show">
                      {SCOPES.map((x) => (
                        <button key={x.id} title={x.title} aria-pressed={scope === x.id} className={scope === x.id ? "active" : ""} onClick={() => setScope(x.id)}>
                          {x.label}
                        </button>
                      ))}
                    </div>
                    {scope !== "off" && changesError && <p className="inline-error">Could not read changes: {changesError}</p>}
                    {scope !== "off" && !changes && !changesError && <p>Reading changes…</p>}
                    {changed && changed.files.length === 0 && (
                      <p>{changed.unknown > 0 ? `${plural(changed.unknown, "changed file")}, none of them code that data flows through.` : "No changes here."}</p>
                    )}
                    {changed && impact && changed.unknown > 0 && (
                      <p>{plural(changed.unknown, "more changed file is", "more changed files are")} not code, or a test.</p>
                    )}
                  </section>
                  {scope !== "off" && impact ? (
                    <>
                      <ChangeList model={model} changes={reach} only={onlyChange} onOnly={setOnlyChange} />
                      <ImpactList model={model} impact={impact} onSelect={select} />
                    </>
                  ) : <Overview model={model} onSelect={select} />}
                </>
              )}
            </>
          )}
          {highlight && (
            <label className="flow-only">
              <input type="checkbox" checked={onlyLit} onChange={(e) => setOnlyLit(e.target.checked)} /> Hide everything else
            </label>
          )}
          {node && whatIf && impact && <ImpactList model={model} impact={impact} onSelect={select} />}
        </aside>
      )}
    </div>
  );
};

const Row: React.FC<{ color: string; name: React.ReactNode; sub?: React.ReactNode; tag?: React.ReactNode; title?: string; onClick?: () => void }> = (p) => {
  const body = (
    <>
      <i style={{ background: p.color }} />
      <span className="paths-item-main">
        <span className="paths-item-name">{p.name}</span>
        {p.sub && <span className="paths-item-sub">{p.sub}</span>}
      </span>
      {p.tag !== undefined && <span className="flow-tag">{p.tag}</span>}
    </>
  );
  return p.onClick ? (
    <button className="flow-row" title={p.title} onClick={p.onClick}>
      {body}
    </button>
  ) : (
    <div className="flow-row" title={p.title}>
      {body}
    </div>
  );
};

const nameOf = (model: FlowModel, n: FlowNode) => (n.project < 0 ? n.name : `${model.flow.projects[n.project].name} · ${n.name}`);

const FlowSearch: React.FC<{ model: FlowModel; query: string; onQuery: (q: string) => void; onSelect: (id: string) => void }> = (p) => {
  const q = p.query.trim().toLowerCase();
  const { flow } = p.model;
  const nodes = q ? p.model.nodes.filter((n) => `${nameOf(p.model, n)} ${n.items.join(" ")}`.toLowerCase().includes(q)).slice(0, 12) : [];
  const endpoints = q ? flow.endpoints.filter((e) => `${e.method} ${e.path} ${e.handler}`.toLowerCase().includes(q)).slice(0, 30) : [];
  return (
    <section>
      <div className="flow-search">
        <Search size={12} />
        <input value={p.query} placeholder="Find a screen, endpoint or table" aria-label="Find a screen, endpoint or table" onChange={(e) => p.onQuery(e.target.value)} />
      </div>
      {q && nodes.length + endpoints.length === 0 && <p>Nothing found.</p>}
      {nodes.map((n) => (
        <Row key={n.id} color={projectColor(n.project)} name={nameOf(p.model, n)} onClick={() => p.onSelect(n.id)} />
      ))}
      {endpoints.map((e, i) => {
        const id = p.model.nodeOfFile.get(e.file);
        return (
          <Row
            key={i}
            color={projectColor(flow.areas[flow.files[e.file].area].project)}
            name={<code>{`${e.method} ${e.path}`}</code>}
            sub={`${shortFile(flow.files[e.file].path)}:${e.line}`}
            onClick={id ? () => p.onSelect(id) : undefined}
          />
        );
      })}
    </section>
  );
};

const Overview: React.FC<{ model: FlowModel; onSelect: (id: string) => void }> = ({ model, onSelect }) => {
  const { flow } = model;
  const pairs = new Map<string, { from: number; to: number; count: number }>();
  for (const c of flow.calls) {
    const [from, to] = [c.file, flow.endpoints[c.endpoint].file].map((f) => flow.areas[flow.files[f].area].project);
    const p = pairs.get(`${from}>${to}`) ?? { from, to, count: 0 };
    p.count++;
    pairs.set(`${from}>${to}`, p);
  }
  const between = [...pairs.values()].filter((p) => p.from !== p.to).sort((a, b) => b.count - a.count);
  const busiest = model.nodes.filter((n) => n.column === 2 && n.kind === "area").sort((a, b) => b.weight - a.weight).slice(0, 6);
  return (
    <>
      <section>
        <h3>At a glance</h3>
        <p>
          {plural(flow.calls.length, "call")} in the code reach {plural(flow.endpoints.length - model.uncalled, "endpoint")}.
          {model.uncalled > 0 && ` ${plural(model.uncalled, "endpoint has", "endpoints have")} no caller in this workspace.`}
        </p>
        {between.map((p) => (
          <Row
            key={`${p.from}>${p.to}`}
            color={projectColor(p.from)}
            name={`${flow.projects[p.from].name} → ${flow.projects[p.to].name}`}
            tag={plural(p.count, "call")}
          />
        ))}
        {flow.truncated && <p>This workspace is very large, so not every file was read.</p>}
      </section>
      {busiest.length > 0 && (
        <section>
          <h3>Most used parts of the API</h3>
          {busiest.map((n) => (
            <Row key={n.id} color={projectColor(n.project)} name={nameOf(model, n)} tag={plural(Math.round(n.weight), "call")} onClick={() => onSelect(n.id)} />
          ))}
        </section>
      )}
    </>
  );
};

const NodeDetails: React.FC<{ model: FlowModel; node: FlowNode; whatIf: boolean; onWhatIf: (v: boolean) => void; onSelect: (id: string | null) => void }> = ({
  model,
  node,
  whatIf,
  onWhatIf,
  onSelect,
}) => {
  const { flow } = model;
  const byId = new Map(model.nodes.map((n) => [n.id, n]));
  const callsOut = flow.calls.filter((c) => model.nodeOfFile.get(c.file) === node.id);
  const callsIn = flow.calls.filter((c) => model.nodeOfFile.get(flow.endpoints[c.endpoint].file) === node.id && model.nodeOfFile.get(c.file) !== node.id);
  const own = flow.endpoints.flatMap((e, i) => (model.nodeOfFile.get(e.file) === node.id ? [i] : []));
  const callersOf = (i: number) => callsIn.filter((c) => c.endpoint === i);
  const linked = (end: "from" | "to", kinds: string[]) =>
    model.links.filter((l) => l[end === "from" ? "to" : "from"] === node.id && kinds.includes(l.kind)).sort((a, b) => b.count - a.count);
  const others = (title: string, end: "from" | "to", kinds: string[], unit: string) => {
    const list = linked(end, kinds);
    return (
      list.length > 0 && (
        <section>
          <h3>{title}</h3>
          {list.map((l) => {
            const n = byId.get(l[end])!;
            return <Row key={l.id} color={projectColor(n.project)} name={nameOf(model, n)} tag={unit && plural(l.count, unit)} onClick={() => onSelect(n.id)} />;
          })}
        </section>
      )
    );
  };
  return (
    <>
      <section>
        <button className="paths-link flow-back" onClick={() => onSelect(null)}>
          <ArrowLeft size={12} /> Whole system
        </button>
        <h2>{node.name}</h2>
        <p>{node.project < 0 ? "Database or service" : `${flow.projects[node.project].name} · ${plural(node.files.length, "file")}`}</p>
        {node.files.length > 0 && (
          <button className={`flow-whatif${whatIf ? " active" : ""}`} aria-pressed={whatIf} onClick={() => onWhatIf(!whatIf)}>
            {whatIf ? "Back to its data flow" : "What if I change this?"}
          </button>
        )}
      </section>
      {!whatIf && (
        <>
          {others("Data comes from", "from", ["call"], "call")}
          {others("Used by", "from", ["data", "uses", "package"], "")}
          {others("Data goes to", "to", ["call", "data", "uses"], "")}
          {others("Shared packages it uses", "to", ["package"], "")}
          {node.items.length > 0 && (
            <section>
              <h3>Tables</h3>
              {node.items.map((t) => (
                <Row key={t} color={projectColor(-1)} name={<code>{t}</code>} />
              ))}
            </section>
          )}
          {callsOut.length > 0 && (
            <section>
              <h3>Calls it makes</h3>
              {callsOut.map((c, i) => {
                const e = flow.endpoints[c.endpoint];
                return (
                  <Row
                    key={i}
                    color={projectColor(flow.areas[flow.files[e.file].area].project)}
                    name={<code>{`${e.method} ${e.path}`}</code>}
                    sub={`from ${shortFile(flow.files[c.file].path)}:${c.line}`}
                    title={`Handled by ${flow.files[e.file].path}:${e.line}`}
                    onClick={() => onSelect(model.nodeOfFile.get(e.file) ?? null)}
                  />
                );
              })}
            </section>
          )}
          {own.length > 0 && (
            <section>
              <h3>Its endpoints</h3>
              {own
                .sort((a, b) => callersOf(b).length - callersOf(a).length)
                .map((i) => {
                  const e = flow.endpoints[i];
                  const list = callersOf(i);
                  return (
                    <Row
                      key={i}
                      color={projectColor(node.project)}
                      name={<code>{`${e.method} ${e.path}`}</code>}
                      sub={list.length === 0 ? "no caller found" : list.map((c) => `${shortFile(flow.files[c.file].path)}:${c.line}`).join(", ")}
                      title={`${flow.files[e.file].path}:${e.line}`}
                    />
                  );
                })}
            </section>
          )}
        </>
      )}
    </>
  );
};

/** Every change with how far it reaches; choosing one shows only that impact. */
const ChangeList: React.FC<{ model: FlowModel; changes: ReturnType<typeof reachOfChanges>; only: number | null; onOnly: (area: number | null) => void }> = ({
  model,
  changes,
  only,
  onOnly,
}) => {
  const { flow } = model;
  return (
    <section>
      <h3>{changes.length > 1 ? "Changes, widest reach first. Choose one to see only its impact." : "Change"}</h3>
      {changes.map((c) => (
        <button
          key={c.area}
          className={`flow-row${only === c.area ? " active" : ""}`}
          aria-pressed={only === c.area}
          title={c.files.map((f) => flow.files[f].path).join("\n")}
          onClick={() => onOnly(only === c.area ? null : c.area)}
        >
          <i style={{ background: impactColor(0) }} />
          <span className="paths-item-main">
            <span className="paths-item-name">{`${flow.projects[flow.areas[c.area].project].name} · ${flow.areas[c.area].name}`}</span>
            <span className="paths-item-sub">
              {shortFile(flow.files[c.files[0]].path)}
              {c.files.length > 1 && ` and ${c.files.length - 1} more`}
            </span>
          </span>
          <span className="flow-tag">{c.reach === 0 ? "nothing else" : `reaches ${c.reach}`}</span>
        </button>
      ))}
    </section>
  );
};

const LISTED = 40;

const ImpactList: React.FC<{ model: FlowModel; impact: NonNullable<ReturnType<typeof summarizeImpact>>; onSelect: (id: string) => void }> = ({ model, impact, onSelect }) => {
  const { flow } = model;
  const projectOf = (area: number) => flow.areas[area].project;
  const reached = impact.areas.filter((a) => a.impact.distance > 0);
  const projects = new Set(reached.map((a) => projectOf(a.area)));
  const reason = (a: (typeof reached)[number]) => {
    const { how, ref, via } = a.impact;
    const where = shortFile(flow.files[a.file].path);
    if (how === "calls") {
      const c = flow.calls[ref!];
      const e = flow.endpoints[c.endpoint];
      return `${where}:${c.line} calls ${e.method} ${e.path}`;
    }
    if (how === "reads") return `${where} reads the table ${flow.tables[flow.tableUses[ref!].table]}`;
    return `${where} uses ${shortFile(flow.files[via!].path)}`;
  };
  return (
    <>
      <section>
        <p className="flow-verdict" role="status">
          {reached.length === 0 ? (
            "Nothing else in this workspace depends on it."
          ) : (
            <>
              <strong>{plural(reached.length, "part")}</strong> of {plural(projects.size, "project")} can be affected
              {impact.calls.length > 0 && <>, through {plural(new Set(impact.calls.map((i) => flow.calls[i].endpoint)).size, "endpoint")}</>}.
            </>
          )}
        </p>
      </section>
      {reached.length > 0 && (
        <section>
          <h3>Can be affected, closest first</h3>
          {reached.slice(0, LISTED).map((a) => (
            <Row
              key={a.area}
              color={impactColor(a.impact.distance)}
              name={`${flow.projects[projectOf(a.area)].name} · ${flow.areas[a.area].name}`}
              sub={reason(a)}
              tag={plural(a.impact.distance, "step")}
              title={flow.files[a.file].path}
              onClick={a.nodeId ? () => onSelect(a.nodeId!) : undefined}
            />
          ))}
          {reached.length > LISTED && <p>and {reached.length - LISTED} more</p>}
        </section>
      )}
    </>
  );
};
