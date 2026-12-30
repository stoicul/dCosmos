import { describe, expect, it } from "vitest";
import { addOutside, computeFlowLayout } from "./flowLayout";
import { parseMermaidTopology } from "./mermaidTopology";
import { layoutSystemMap } from "./systemMap";
import { frameNodes, systemAround } from "./systemScene";

const system = parseMermaidTopology(
  [
    "```mermaid",
    "flowchart LR",
    '  proxy["Caddy"] -->|"REST"| api',
    '  subgraph vps["VPS"]',
    '    api["Backend"]',
    '    pg[("PostgreSQL")]',
    "  end",
    '  api -->|"SQL"| pg',
    '  pg --> dump["Dumps"]',
    "```",
  ].join("\n")
);
const names: [string, string, string] = ["a", "b", "c"];

describe("system around an opened project", () => {
  const out = systemAround(system, { label: "Backend", repoPath: "D:\\f\\backend", scopePath: null })!;
  const inner = { id: "handler", label: "handler" };

  it("keeps the rest of the system and turns the project into a frame", () => {
    expect(out.nodes.map((n) => n.outsideId)).toEqual(["proxy", "pg", "dump"]);
    expect(out.connected.map((n) => n.outsideId)).toEqual(["proxy", "pg"]);
    const framed = frameNodes(out, "flow", names, "#fff");
    const map = layoutSystemMap(
      [...out.nodes.map((n) => ({ id: n.id, groupId: framed.groupOf.get(n.id) })), { id: inner.id, groupId: out.frame.id }],
      framed.groups,
      out.edges
    );
    expect(map.frames.map((f) => [f.label, f.depth])).toEqual([["VPS", 0], ["Backend", 1]]);
    expect(map.pos.size).toBe(4);
  });

  it("places callers left and used services right of the opened project in 2D", () => {
    const flow = addOutside(computeFlowLayout([inner], []), out.frame, out.connected.map((n) => n.id), out.edges);
    expect(flow.pos.get("out:proxy")!.x).toBeLessThan(flow.frame!.minX);
    expect(flow.pos.get("out:pg")!.x).toBeGreaterThan(flow.frame!.maxX);
    const [start, end] = flow.routes.get(out.edges.find((e) => e.to === "out:pg")!.id)!;
    expect(start.x).toBe(flow.frame!.maxX);
    expect(end.x).toBeGreaterThan(start.x);
  });

  it("is empty when the diagram has no card for the project", () => {
    expect(systemAround(system, { label: "Other", repoPath: "D:\\other", scopePath: null })).toBeNull();
  });
});
