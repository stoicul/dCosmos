/** Which cards and frames the System view draws, for the whole system and for an opened project. */
import type { MapGroup } from "./systemMap";
import { inferExecutionZone, ZONE_STYLE } from "./systemTopology";
import type { SysEdge, SysGroup, SysNode } from "./sysCanvasRenderer";

export type GroupMode = "flow" | "projects" | "clouds" | "zones" | "roles";

interface Topology {
  nodes: SysNode[];
  edges: SysEdge[];
  groups: SysGroup[];
}

export interface FramedNodes {
  groups: MapGroup[];
  groupOf: Map<string, string>;
}

const LAYER_COLORS = ["#facc15", "#818cf8", "#34d399"];

/** Frame of every card: the groups of the diagram, or projects, clouds, zones or roles when asked for. */
export function frameNodes(
  topology: Topology,
  mode: GroupMode,
  layerNames: [string, string, string],
  accent: string
): FramedNodes {
  // A frame of the diagram that an arrow points at is a card of its own when the cards are grouped by cloud.
  const cards = topology.nodes.filter((n) => !n.isGroup || mode === "clouds");
  if (mode === "flow" && cards.some((n) => n.subgraphId)) {
    const known = new Map(topology.groups.map((g) => [g.id, g]));
    for (const n of cards) {
      if (n.subgraphId && !known.has(n.subgraphId)) {
        known.set(n.subgraphId, { id: n.subgraphId, label: n.subgraphLabel ?? n.subgraphId, zone: n.zone ?? "cloud" });
      }
    }
    return {
      groups: [...known.values()].map((g) => ({
        id: g.id,
        label: g.label,
        parentId: g.parentId,
        color: ZONE_STYLE[g.zone].color,
      })),
      groupOf: new Map(cards.flatMap((n) => (n.subgraphId ? [[n.id, n.subgraphId] as const] : []))),
    };
  }
  const groups = new Map<string, MapGroup>();
  const groupOf = new Map<string, string>();
  for (const n of cards) {
    const zone = n.zone ?? inferExecutionZone(n.label, n.subtitle, n.role);
    const g: MapGroup =
      mode === "clouds" && n.place
        ? { id: `place:${n.place.id}`, label: n.place.label, color: n.place.color }
        : mode === "roles"
        ? { id: `layer:${n.layer}`, label: layerNames[n.layer], color: LAYER_COLORS[n.layer] }
        : mode !== "zones" && n.repoPath
        ? { id: `project:${n.repoPath.toLowerCase()}`, label: n.repoPath.split(/[\\/]/).filter(Boolean).pop() ?? n.repoPath, color: accent }
        : { id: `zone:${zone}`, label: ZONE_STYLE[zone].label, color: ZONE_STYLE[zone].color };
    if (!groups.has(g.id)) groups.set(g.id, g);
    groupOf.set(n.id, g.id);
  }
  return { groups: [...groups.values()], groupOf };
}

const OUT = "out:";
const normPath = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

export interface Outside extends Topology {
  /** Frame that stands for the opened project; edges of the system point at it. */
  frame: { id: string; label: string };
  /** Cards with a direct connection to the opened project. */
  connected: SysNode[];
}

/** The system around an opened project. Null when the diagram has no card for that project. */
export function systemAround(
  system: Topology,
  opened: { label: string; repoPath: string; scopePath: string | null }
): Outside | null {
  const samePath = (n: SysNode) => n.repoPath !== undefined && normPath(n.repoPath) === normPath(opened.repoPath);
  const cards = system.nodes.filter((n) => !n.isGroup);
  const inRepo = cards.filter(samePath);
  const card =
    inRepo.find((n) => n.label === opened.label) ??
    cards.find((n) => n.label === opened.label) ??
    (inRepo.length === 1 ? inRepo[0] : inRepo.find((n) => (n.scopePath ?? null) === opened.scopePath));
  if (!card) return null;
  const nodes = system.nodes
    .filter((n) => n.id !== card.id)
    .map((n): SysNode => ({
      ...n,
      id: OUT + n.id,
      outsideId: n.id,
      subgraphId: n.subgraphId && OUT + n.subgraphId,
    }));
  const edges = system.edges
    .filter((e) => e.from !== e.to)
    .map((e) => ({ ...e, id: OUT + e.id, from: OUT + e.from, to: OUT + e.to }));
  const frame = { id: OUT + card.id, label: card.label };
  const near = new Set(edges.flatMap((e) => (e.from === frame.id ? [e.to] : e.to === frame.id ? [e.from] : [])));
  return {
    nodes,
    edges,
    groups: [
      ...system.groups.map((g) => ({ ...g, id: OUT + g.id, parentId: g.parentId && OUT + g.parentId })),
      {
        id: frame.id,
        label: frame.label,
        parentId: card.subgraphId && OUT + card.subgraphId,
        zone: card.zone ?? "cloud",
      },
    ],
    frame,
    connected: nodes.filter((n) => near.has(n.id)),
  };
}
