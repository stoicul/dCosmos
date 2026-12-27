import { describe, expect, it } from "vitest";
import {
  computeFitCamera,
  dampValue,
  evalCubicBezier,
  evalCubicBezierTangent,
  hexAlpha,
  samplePolylineAt,
  zoomCameraAtPoint,
} from "./graphGraphics";

describe("graphGraphics", () => {
  it("evaluates cubic Bezier endpoints and midpoint accurately", () => {
    const p0 = { x: 0, y: 0 };
    const p1 = { x: 50, y: 0 };
    const p2 = { x: 50, y: 100 };
    const p3 = { x: 100, y: 100 };

    expect(evalCubicBezier(p0, p1, p2, p3, 0)).toEqual(p0);
    expect(evalCubicBezier(p0, p1, p2, p3, 1)).toEqual(p3);
    expect(evalCubicBezier(p0, p1, p2, p3, 0.5)).toEqual({ x: 50, y: 50 });

    const midTan = evalCubicBezierTangent(p0, p1, p2, p3, 0.5);
    expect(midTan.x).toBeGreaterThan(0);
    expect(midTan.y).toBeGreaterThan(0);
  });

  it("samples polylines by normalized arc length", () => {
    const pts: Array<[number, number]> = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const start = samplePolylineAt(pts, 0);
    const corner = samplePolylineAt(pts, 0.5);
    const end = samplePolylineAt(pts, 1);

    expect(start?.x).toBeCloseTo(0);
    expect(start?.y).toBeCloseTo(0);
    expect(corner?.x).toBeCloseTo(100);
    expect(corner?.y).toBeCloseTo(0);
    expect(end?.x).toBeCloseTo(100);
    expect(end?.y).toBeCloseTo(100);
  });

  it("zooms camera around the cursor point without drifting the world anchor", () => {
    const cam = { x: 40, y: 20, zoom: 1 };
    const cursorX = 240;
    const cursorY = 120;
    const worldBeforeX = (cursorX - cam.x) / cam.zoom;
    const worldBeforeY = (cursorY - cam.y) / cam.zoom;

    const next = zoomCameraAtPoint(cam, 1.5, cursorX, cursorY);
    const worldAfterX = (cursorX - next.x) / next.zoom;
    const worldAfterY = (cursorY - next.y) / next.zoom;

    expect(worldAfterX).toBeCloseTo(worldBeforeX, 5);
    expect(worldAfterY).toBeCloseTo(worldBeforeY, 5);
  });

  it("computes fit camera centered inside viewport with padding", () => {
    const cam = computeFitCamera(
      { minX: 0, minY: 0, maxX: 400, maxY: 200 },
      1000,
      600,
      100
    );
    expect(cam.zoom).toBeCloseTo(1.45, 2);
    const centerScreenX = 200 * cam.zoom + cam.x;
    const centerScreenY = 100 * cam.zoom + cam.y;
    expect(centerScreenX).toBeCloseTo(500, 3);
    expect(centerScreenY).toBeCloseTo(300, 3);
  });

  it("damps smoothly and formats hexAlpha", () => {
    const next = dampValue(0, 100, 12, 0.016);
    expect(next).toBeGreaterThan(10);
    expect(next).toBeLessThan(30);
    expect(hexAlpha("#818cf8", 0.5)).toBe("rgba(129, 140, 248, 0.500)");
  });
});
