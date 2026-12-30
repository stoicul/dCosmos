import { describe, expect, it } from "vitest";
import { FLOW_CARD_H, FLOW_CARD_W } from "./flowLayout";
import { parseMermaidTopology } from "./mermaidTopology";
import { layoutSystemMap, type MapRect } from "./systemMap";

const DIAGRAM = [
  "```mermaid",
  "flowchart LR",
  '  user["Household member"]',
  '  subgraph vps["Production VPS"]',
  '    proxy["Caddy"]',
  '    subgraph compose["Docker Compose"]',
  '      api["API"]',
  '      pg[("PostgreSQL")]',
  "    end",
  '    backup[("Dumps")]',
  "  end",
  '  subgraph external["External services"]',
  '    mail["Email"]',
  '    maps["Maps"]',
  "  end",
  "  user --> proxy --> api",
  "  proxy --> api",
  "  api --> pg",
  "  pg --> backup",
  "  api --> mail",
  "  ci -.-> compose",
  "```",
].join("\n");

const inside = (a: MapRect, b: MapRect) =>
  a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
const apart = (a: MapRect, b: MapRect) =>
  a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

describe("system map", () => {
  const { nodes, edges, groups } = parseMermaidTopology(DIAGRAM);

  it("reads nested frames and arrows that point at a frame", () => {
    expect(groups.map((g) => [g.id, g.parentId])).toEqual([
      ["vps", undefined],
      ["compose", "vps"],
      ["external", undefined],
    ]);
    const node = (id: string) => nodes.find((n) => n.id === id)!;
    expect(node("backup").subgraphId).toBe("vps");
    expect(node("pg").subgraphId).toBe("compose");
    expect(node("compose")).toMatchObject({ label: "Docker Compose", isGroup: true, subgraphId: "vps" });
  });

  it("does not draw an error reporting service as a failure", () => {
    const t = parseMermaidTopology('```mermaid\nflowchart LR\n  api -->|"Error reporting"| s["Sentry · error reporting"]\n```');
    expect(t.nodes[1].role).toBe("cloud");
    expect(t.edges[0].kind).toBe("flow");
  });

  it("is empty while a project is loading", () => {
    expect(layoutSystemMap([], [{ id: "g", label: "G", color: "#fff" }], []).pos.size).toBe(0);
  });

  it("keeps cards inside their own frame and apart from everything else", () => {
    const map = layoutSystemMap(
      nodes.map((n) => ({ id: n.id, groupId: n.subgraphId })),
      groups.map((g) => ({ ...g, color: "#fff" })),
      edges
    );
    expect(map.frames.map((f) => [f.id, f.depth])).toEqual([
      ["vps", 0],
      ["external", 0],
      ["compose", 1],
    ]);
    expect(map.pos.has("compose")).toBe(false);
    const frame = (id: string) => map.frames.find((f) => f.id === id)!;
    const card = (id: string): MapRect => {
      const p = map.pos.get(id)!;
      return { x: p.x - FLOW_CARD_W / 2, y: p.y - FLOW_CARD_H / 2, w: FLOW_CARD_W, h: FLOW_CARD_H };
    };
    expect(inside(frame("compose"), frame("vps"))).toBe(true);
    expect(inside(card("pg"), frame("compose"))).toBe(true);
    expect(inside(card("backup"), frame("vps"))).toBe(true);
    expect(apart(card("backup"), frame("compose"))).toBe(true);
    expect(apart(card("user"), frame("vps"))).toBe(true);
    expect(apart(frame("external"), frame("vps"))).toBe(true);
    const ids = [...map.pos.keys()];
    ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => expect(apart(card(a), card(b))).toBe(true)));
    // The order of the connections is kept: to the right or down.
    const before = (a: MapRect, b: MapRect) => a.x + a.w <= b.x || a.y + a.h <= b.y;
    expect(before(card("user"), frame("vps"))).toBe(true);
    expect(before(frame("vps"), frame("external"))).toBe(true);
  });
});
