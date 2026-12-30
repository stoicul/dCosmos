import { describe, expect, it } from "vitest";
import type { DataFlow } from "../../bridge/types";
import { buildFlowModel, changedFileIndexes, layoutCity, highlightShown, layoutRiver, mergeSmall, reachOfChanges, rippleFrom, summarizeImpact, traceNode } from "./dataFlow";

/** web page -> api orders -> table; mobile uses the same endpoint; `math` is a package both sides share. */
const flow: DataFlow = {
  projects: [
    { name: "web", path: "D:/r/web", kind: "web", runtime: "" },
    { name: "api", path: "D:/r/api", kind: "api", runtime: "" },
    { name: "mobile", path: "D:/r/mobile", kind: "mobile", runtime: "" },
    { name: "math", path: "D:/r/math", kind: "library", runtime: "" },
  ],
  areas: [
    { project: 0, name: "checkout" },
    { project: 1, name: "orders" },
    { project: 2, name: "cart" },
    { project: 3, name: "math" },
    { project: 1, name: "unused" },
    { project: 0, name: "about" },
  ],
  files: [
    { path: "D:/r/web/checkout.tsx", area: 0 },
    { path: "D:/r/api/orders.controller.ts", area: 1 },
    { path: "D:/r/api/orders.service.ts", area: 1 },
    { path: "D:/r/mobile/cart.ts", area: 2 },
    { path: "D:/r/math/index.ts", area: 3 },
    { path: "D:/r/api/unused.ts", area: 4 },
    { path: "D:/r/web/about.tsx", area: 5 },
  ],
  imports: [[1, 2], [2, 4]],
  endpoints: [
    { file: 1, line: 10, method: "GET", path: "/orders", handler: "list" },
    { file: 5, line: 3, method: "GET", path: "/unused", handler: "" },
  ],
  calls: [
    { file: 0, line: 5, endpoint: 0 },
    { file: 3, line: 7, endpoint: 0 },
  ],
  tables: ["orders"],
  tableUses: [{ file: 2, line: 4, table: 0, writes: true }],
  truncated: false,
};
const model = buildFlowModel(flow, null);
const id = (name: string) => model.nodes.find((n) => n.name === name)!.id;

describe("data flow", () => {
  it("orders the system from screens to data and leaves out unrelated areas", () => {
    expect(model.nodes.map((n) => [n.name, n.column])).toEqual([
      ["checkout", 0], ["orders", 2], ["cart", 0], ["math", 1], ["unused", 2], ["Database tables", 3],
    ]);
    expect(model.uncalled).toBe(1);
  });

  it("follows data both ways from a node", () => {
    const r = traceNode(model.links, id("orders"));
    expect([r.nodes.get(id("checkout")), r.nodes.get(id("cart")), r.nodes.get("s:tables")]).toEqual([-1, -1, 1]);
    expect(r.nodes.has(id("math"))).toBe(false);
    // Another screen of the same endpoint is not on the way of this one.
    expect(traceNode(model.links, id("cart")).nodes.has(id("checkout"))).toBe(false);
  });

  it("carries a change in a shared package to the screens of every project", () => {
    const { files, unknown } = changedFileIndexes(flow, [{ repoPath: "d:\\r\\math", files: [{ path: "index.ts" }, { path: "README.md" }] }]);
    expect([files, unknown]).toEqual([[4], 1]);
    const impact = rippleFrom(flow, files);
    expect([...impact].map(([f, i]) => [f, i.distance, i.how])).toEqual([
      [4, 0, "changed"], [2, 1, "imports"], [1, 2, "imports"], [0, 3, "calls"], [3, 3, "calls"],
    ]);
    const s = summarizeImpact(model, impact);
    expect(s.areas.map((a) => [flow.areas[a.area].name, a.impact.distance])).toEqual([["math", 0], ["orders", 1], ["checkout", 3], ["cart", 3]]);
    expect(s.calls).toEqual([0, 1]);
    expect(s.links.size).toBe(3);
    expect(reachOfChanges(flow, [0, 4]).map((c) => [c.area, c.reach])).toEqual([[3, 3], [0, 0]]);
  });

  it("does not affect what the changed code depends on", () => {
    expect([...rippleFrom(flow, [0]).keys()]).toEqual([0]);
  });

  it("merges the least connected nodes and keeps every link", () => {
    const many: DataFlow = {
      ...flow,
      areas: [{ project: 1, name: "orders" }, ...Array.from({ length: 30 }, (_, i) => ({ project: 0, name: `p${i}` }))],
      files: [{ path: "D:/r/api/o.ts", area: 0 }, ...Array.from({ length: 30 }, (_, i) => ({ path: `D:/r/web/p${i}.ts`, area: i + 1 }))],
      imports: [],
      endpoints: [{ file: 0, line: 1, method: "GET", path: "/orders", handler: "" }],
      calls: Array.from({ length: 30 }, (_, i) => ({ file: i + 1, line: 1, endpoint: 0 })),
      tableUses: [],
    };
    const m = buildFlowModel(many, null);
    const kept = m.nodes.find((n) => n.name === "p29")!.id;
    const p = mergeSmall(m, new Set([kept]), new Set());
    expect(p.nodes.length).toBeLessThan(15);
    expect(p.shownAs.get(kept)).toBe(kept);
    expect(p.links.reduce((s, l) => s + l.count, 0)).toBe(30);
    const lit = highlightShown({ nodes: new Map(m.nodes.map((n) => [n.id, n.column])), links: new Set(m.links.map((l) => l.id)) }, m.links, p.shownAs);
    expect(lit.nodes.size).toBe(p.nodes.length);
    expect([...lit.links].sort()).toEqual(p.links.map((l) => l.id).sort());
    expect(mergeSmall(m, new Set(), new Set(["more:0:0"])).nodes).toHaveLength(31);
  });

  it("gives every node its own place in both views", () => {
    const p = mergeSmall(model, new Set(), new Set());
    for (const boxes of [layoutRiver(model, p.nodes, p.links).boxes, layoutCity(model, p.nodes, p.links).boxes]) {
      const all = [...boxes.values()];
      expect(all).toHaveLength(p.nodes.length);
      all.forEach((a, i) =>
        all.slice(i + 1).forEach((b) => {
          expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
        })
      );
    }
    expect(layoutRiver(model, [], []).boxes.size).toBe(0);
  });
});
