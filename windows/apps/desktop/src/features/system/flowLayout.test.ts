import { describe, expect, it } from "vitest";
import {
  boundsOf,
  computeBestFlowLayout,
  computeFlowLayout,
  fitCamera,
  FLOW_CARD_H,
  FLOW_CARD_W,
  type FlowDirection,
} from "./flowLayout";

const n = (...ids: string[]) => ids.map((id) => ({ id }));
const e = (...pairs: string[]) =>
  pairs.map((p) => {
    const [from, to] = p.split(">");
    return { id: p, from, to };
  });

describe("computeFlowLayout", () => {
  it.each<FlowDirection>(["lr", "tb"])("points every edge along the %s direction", (dir) => {
    const edges = e("a>b", "b>c", "a>c", "c>d", "b>d");
    const { pos } = computeFlowLayout(n("a", "b", "c", "d"), edges, dir);
    const axis = dir === "lr" ? "x" : "y";
    for (const edge of edges) {
      expect(pos.get(edge.to)![axis]).toBeGreaterThan(pos.get(edge.from)![axis]);
    }
  });

  it.each<FlowDirection>(["lr", "tb"])("never overlaps cards in %s", (dir) => {
    const ids = Array.from({ length: 14 }, (_, i) => `n${i}`);
    const edges = e(...ids.slice(1).map((id, i) => `n${Math.floor(i / 3)}>${id}`), "n0>n13", "n2>n12");
    const pts = Array.from(computeFlowLayout(n(...ids), edges, dir).pos.values());
    pts.forEach((p, i) =>
      pts.slice(i + 1).forEach((q) => {
        const apart = Math.abs(p.x - q.x) >= FLOW_CARD_W || Math.abs(p.y - q.y) >= FLOW_CARD_H;
        expect(apart).toBe(true);
      })
    );
  });

  it("routes a long edge around the cards between its ends", () => {
    const { pos, routes } = computeFlowLayout(n("a", "b", "c"), e("a>b", "b>c", "a>c"));
    const lane = routes.get("a>c")!;
    expect(lane).toHaveLength(4);
    expect(Math.abs(lane[1].y - pos.get("b")!.y)).toBeGreaterThan(FLOW_CARD_H / 2);
  });

  it("handles loops, self references and unknown targets", () => {
    const layout = computeFlowLayout(n("a", "b", "c"), e("a>b", "b>c", "c>a", "b>b", "a>ghost"));
    expect(Array.from(layout.backEdges)).toEqual(["c>a"]);
    expect(layout.routes.has("b>b")).toBe(false);
    expect(layout.routes.has("a>ghost")).toBe(false);
    const back = layout.routes.get("c>a")!;
    expect(back[0].x).toBeGreaterThan(back[back.length - 1].x);
  });

  it("untangles crossings", () => {
    const { pos } = computeFlowLayout(n("a", "b", "x", "y"), e("a>y", "b>x"));
    expect(pos.get("a")!.y < pos.get("b")!.y).toBe(pos.get("y")!.y < pos.get("x")!.y);
  });

  it("returns an empty layout for an empty graph", () => {
    expect(computeFlowLayout([], []).bounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 });
  });

  it("runs a long chain top to bottom when that shows it larger", () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    const edges = e("a>b", "b>c", "c>d", "d>e", "e>f", "f>g");
    expect(computeBestFlowLayout(n(...ids), edges, 900, 700).direction).toBe("tb");
    expect(computeBestFlowLayout(n("a", "b"), e("a>b"), 900, 700).direction).toBe("lr");
  });
});

describe("fitCamera", () => {
  const pad = { left: 40, right: 40, top: 40, bottom: 40 };

  it("keeps everything inside the view when it fits", () => {
    const layout = computeFlowLayout(n("a", "b"), e("a>b"));
    const b = boundsOf(layout.pos, ["a", "b"]);
    const cam = fitCamera(b, 1000, 600, pad);
    expect(b.minX * cam.zoom + cam.x).toBeGreaterThanOrEqual(40);
    expect(b.maxX * cam.zoom + cam.x).toBeLessThanOrEqual(960);
  });

  it("starts at the top left when content is too large to read at once", () => {
    const cam = fitCamera({ minX: -100, minY: -50, maxX: 9000, maxY: 9000 }, 1000, 600, pad);
    expect(cam.zoom).toBe(0.6);
    expect(-100 * cam.zoom + cam.x).toBeCloseTo(40);
    expect(-50 * cam.zoom + cam.y).toBeCloseTo(40);
  });
});
