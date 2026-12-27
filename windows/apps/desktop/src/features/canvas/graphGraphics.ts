/**
 * Shared Unreal-inspired HiDPI Canvas 2D graphics, spline, port-pin, and spring-camera primitives.
 * Pure TypeScript with zero external dependencies.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface Camera2D {
  x: number;
  y: number;
  zoom: number;
}

export interface Bounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface BlueprintStageTheme {
  isLight: boolean;
  accent: string;
  bgBase: string;
  cardBgTop: string;
  cardBgBottom: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
}

const RGBA_CACHE = new Map<string, [number, number, number]>();

/** Parses `#rgb` or `#rrggbb` into `[r, g, b]`. Falls back to indigo if invalid. */
export function parseHexRgb(hex: string): [number, number, number] {
  const cached = RGBA_CACHE.get(hex);
  if (cached) return cached;

  const clean = hex.trim().replace(/^#/, "");
  let rgb: [number, number, number] = [129, 140, 248];
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      rgb = [r, g, b];
    }
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      rgb = [r, g, b];
    }
  }
  RGBA_CACHE.set(hex, rgb);
  return rgb;
}

export function hexAlpha(color: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  if (color.startsWith("rgb")) {
    const m = color.match(/[\d.]+/g);
    if (m && m.length >= 3) {
      return `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${a.toFixed(3)})`;
    }
  }
  const [r, g, b] = parseHexRgb(color);
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

/** Frame-rate independent exponential damping toward target. */
export function dampValue(current: number, target: number, lambda: number, dtSeconds: number): number {
  const dt = Math.min(0.1, Math.max(0, dtSeconds));
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/** Zooms a 2D camera toward a screen-space cursor position `(cursorX, cursorY)`. */
export function zoomCameraAtPoint(
  cam: Camera2D,
  nextZoom: number,
  cursorX: number,
  cursorY: number,
  minZoom = 0.2,
  maxZoom = 4.0
): Camera2D {
  const clamped = Math.max(minZoom, Math.min(maxZoom, nextZoom));
  if (Math.abs(clamped - cam.zoom) < 1e-6) return cam;
  const worldX = (cursorX - cam.x) / cam.zoom;
  const worldY = (cursorY - cam.y) / cam.zoom;
  return {
    zoom: clamped,
    x: cursorX - worldX * clamped,
    y: cursorY - worldY * clamped,
  };
}

/** Computes a camera transform that comfortably frames `bounds` inside `(viewW, viewH)`. */
export function computeFitCamera(
  bounds: Bounds2D,
  viewW: number,
  viewH: number,
  padding = 56,
  minZoom = 0.25,
  maxZoom = 1.45
): Camera2D {
  const bw = Math.max(1, bounds.maxX - bounds.minX);
  const bh = Math.max(1, bounds.maxY - bounds.minY);
  const availW = Math.max(40, viewW - padding * 2);
  const availH = Math.max(40, viewH - padding * 2);
  const zoom = Math.max(minZoom, Math.min(maxZoom, Math.min(availW / bw, availH / bh)));
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  return {
    zoom,
    x: viewW * 0.5 - cx * zoom,
    y: viewH * 0.5 - cy * zoom,
  };
}

/** Evaluates a cubic Bezier curve `B(t)` for `t in [0, 1]`. */
export function evalCubicBezier(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number
): Point2D {
  const u = 1 - t;
  const uu = u * u;
  const tt = t * t;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
    y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
  };
}

/** Evaluates the tangent vector `B'(t)` of a cubic Bezier curve. */
export function evalCubicBezierTangent(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number
): Point2D {
  const u = 1 - t;
  return {
    x: 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y),
  };
}

/** Samples a point & angle along an arbitrary polyline by normalized arc-length `t in [0, 1]`. */
export function samplePolylineAt(
  points: ReadonlyArray<readonly [number, number]>,
  t: number
): { x: number; y: number; angle: number } | null {
  if (points.length === 0) return null;
  if (points.length === 1) return { x: points[0][0], y: points[0][1], angle: 0 };

  const clamped = Math.max(0, Math.min(1, t));
  const segLengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    const len = Math.hypot(dx, dy);
    segLengths.push(len);
    total += len;
  }

  if (total < 1e-4) {
    return { x: points[0][0], y: points[0][1], angle: 0 };
  }

  let target = clamped * total;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (target <= segLen || i === segLengths.length - 1) {
      const localT = segLen > 1e-5 ? target / segLen : 0;
      const a = points[i];
      const b = points[i + 1];
      return {
        x: a[0] + (b[0] - a[0]) * localT,
        y: a[1] + (b[1] - a[1]) * localT,
        angle: Math.atan2(b[1] - a[1], b[0] - a[0]),
      };
    }
    target -= segLen;
  }
  const last = points[points.length - 1];
  const prev = points[points.length - 2];
  return {
    x: last[0],
    y: last[1],
    angle: Math.atan2(last[1] - prev[1], last[0] - prev[0]),
  };
}

/**
 * Draws a two-tier Unreal Blueprint drafting grid + soft radial observatory spotlight.
 */
export function drawBlueprintGrid(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  camera: Camera2D,
  isLight: boolean,
  accent: string
) {
  ctx.save();

  // Subtle radial stage illumination behind the graph canvas
  const spot = ctx.createRadialGradient(
    cssW * 0.5,
    cssH * 0.44,
    Math.min(cssW, cssH) * 0.05,
    cssW * 0.5,
    cssH * 0.5,
    Math.max(cssW, cssH) * 0.72
  );
  if (isLight) {
    spot.addColorStop(0, hexAlpha(accent, 0.055));
    spot.addColorStop(1, "rgba(15, 23, 42, 0.03)");
  } else {
    spot.addColorStop(0, hexAlpha(accent, 0.095));
    spot.addColorStop(0.55, hexAlpha(accent, 0.025));
    spot.addColorStop(1, "rgba(2, 6, 16, 0.28)");
  }
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, cssW, cssH);

  // Two-tier Blueprint grid (minor 28px, major 140px = 5 * 28px)
  const minor = 28 * camera.zoom;
  const major = minor * 5;

  if (minor >= 11) {
    const minorAlpha = Math.min(1, (minor - 11) / 14) * (isLight ? 0.055 : 0.055);
    ctx.strokeStyle = isLight
      ? `rgba(15, 23, 42, ${minorAlpha.toFixed(3)})`
      : `rgba(148, 163, 184, ${minorAlpha.toFixed(3)})`;
    ctx.lineWidth = 1;
    const ox = ((camera.x % minor) + minor) % minor;
    const oy = ((camera.y % minor) + minor) % minor;
    ctx.beginPath();
    for (let x = ox; x < cssW; x += minor) {
      const px = Math.round(x) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, cssH);
    }
    for (let y = oy; y < cssH; y += minor) {
      const py = Math.round(y) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(cssW, py);
    }
    ctx.stroke();
  }

  if (major >= 24) {
    const majorAlpha = isLight ? 0.11 : 0.125;
    ctx.strokeStyle = hexAlpha(accent, majorAlpha);
    ctx.lineWidth = 1;
    const ox = ((camera.x % major) + major) % major;
    const oy = ((camera.y % major) + major) % major;
    ctx.beginPath();
    for (let x = ox; x < cssW; x += major) {
      const px = Math.round(x) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, cssH);
    }
    for (let y = oy; y < cssH; y += major) {
      const py = Math.round(y) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(cssW, py);
    }
    ctx.stroke();

    // Crisp drafting crosshairs at major intersections
    if (major >= 48) {
      ctx.strokeStyle = hexAlpha(accent, isLight ? 0.24 : 0.26);
      ctx.beginPath();
      for (let x = ox; x < cssW; x += major) {
        for (let y = oy; y < cssH; y += major) {
          const px = Math.round(x) + 0.5;
          const py = Math.round(y) + 0.5;
          ctx.moveTo(px - 3.5, py);
          ctx.lineTo(px + 3.5, py);
          ctx.moveTo(px, py - 3.5);
          ctx.lineTo(px, py + 3.5);
        }
      }
      ctx.stroke();
    }
  }

  ctx.restore();
}

export interface GlassCardStyle {
  x: number;
  y: number;
  w: number;
  h: number;
  radius?: number;
  headerHeight?: number;
  tint: string;
  isLight: boolean;
  selected?: boolean;
  hovered?: boolean;
  activePulse?: number; // 0..1
  dimmed?: boolean;
  /** Optional custom path drawer (e.g. diamond/cylinder/pill) instead of roundRect. */
  customPath?: () => void;
}

/**
 * Renders an Unreal-style smoked-glass Blueprint card with:
 * - ambient drop shadow & active/hover bloom
 * - vertical glass gradient body
 * - tinted Blueprint header wash (clipped cleanly inside the card)
 * - 1px inner top specular rim highlight
 */
export function drawGlassCard(ctx: CanvasRenderingContext2D, opts: GlassCardStyle) {
  const {
    x,
    y,
    w,
    h,
    radius = 10,
    headerHeight = 22,
    tint,
    isLight,
    selected = false,
    hovered = false,
    activePulse = 0,
    dimmed = false,
    customPath,
  } = opts;

  const tracePath = () => {
    if (customPath) {
      customPath();
    } else {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
    }
  };

  ctx.save();
  if (dimmed) {
    ctx.globalAlpha *= 0.24;
  }

  // Outer energy aura when selected, hovered, or pulsing
  const auraStrength = Math.max(selected ? 0.85 : 0, hovered ? 0.65 : 0, activePulse);
  if (auraStrength > 0.04) {
    ctx.save();
    tracePath();
    ctx.strokeStyle = hexAlpha(tint, 0.22 * auraStrength);
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = hexAlpha(tint, 0.36 * auraStrength);
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();
  }

  // Lightweight layered contact shadow (avoids expensive software shadowBlur during pan/zoom).
  ctx.save();
  ctx.translate(0, selected || hovered ? 6 : 3);
  tracePath();
  ctx.fillStyle = isLight ? "rgba(15, 23, 42, 0.10)" : "rgba(2, 6, 18, 0.45)";
  ctx.fill();
  ctx.restore();

  // Body glass gradient
  ctx.save();
  const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
  if (isLight) {
    bodyGrad.addColorStop(0, "rgba(255, 255, 255, 0.96)");
    bodyGrad.addColorStop(1, "rgba(241, 245, 249, 0.94)");
  } else {
    bodyGrad.addColorStop(0, hovered || selected ? "rgba(26, 35, 58, 0.95)" : "rgba(19, 27, 46, 0.93)");
    bodyGrad.addColorStop(1, "rgba(10, 15, 28, 0.96)");
  }
  tracePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.restore();

  // Clip inside card for Unreal tinted header wash & subtle specular sheen
  if (headerHeight > 0) {
    ctx.save();
    tracePath();
    ctx.clip();

    const headerGrad = ctx.createLinearGradient(x, y, x + w, y + headerHeight);
    headerGrad.addColorStop(0, hexAlpha(tint, isLight ? 0.18 : 0.32));
    headerGrad.addColorStop(0.65, hexAlpha(tint, isLight ? 0.09 : 0.16));
    headerGrad.addColorStop(1, hexAlpha(tint, isLight ? 0.04 : 0.06));
    ctx.fillStyle = headerGrad;
    ctx.fillRect(x, y, w, headerHeight);

    // Thin divider under header
    ctx.fillStyle = hexAlpha(tint, isLight ? 0.22 : 0.28);
    ctx.fillRect(x, y + headerHeight - 1, w, 1);

    // Top-edge luminous accent filament
    const topFilament = ctx.createLinearGradient(x, y, x + w, y);
    topFilament.addColorStop(0, hexAlpha(tint, 0.95));
    topFilament.addColorStop(0.7, hexAlpha(tint, 0.55));
    topFilament.addColorStop(1, hexAlpha(tint, 0.15));
    ctx.fillStyle = topFilament;
    ctx.fillRect(x, y, w, 2.5);

    ctx.restore();
  }

  // Crisp outer rim stroke
  tracePath();
  ctx.strokeStyle = selected
    ? tint
    : hovered
    ? hexAlpha(tint, 0.92)
    : hexAlpha(tint, isLight ? 0.45 : 0.5);
  ctx.lineWidth = selected ? 2.1 : hovered ? 1.8 : 1.3;
  ctx.stroke();

  // 1px inner specular highlight (only for standard rounded rects)
  if (!customPath && w > 8 && h > 8) {
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, h - 2, Math.max(2, radius - 1));
    ctx.strokeStyle = isLight ? "rgba(255, 255, 255, 0.75)" : "rgba(255, 255, 255, 0.075)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws an Unreal Blueprint port pin/socket on a node border.
 */
export function drawPortPin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  connected: boolean,
  active: boolean,
  isLight: boolean
) {
  ctx.save();
  if (active) {
    ctx.beginPath();
    ctx.arc(x, y, radius * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = hexAlpha(color, 0.28);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = connected
    ? active
      ? "#fef08a"
      : color
    : isLight
    ? "#ffffff"
    : "#0f172a";
  ctx.fill();
  ctx.strokeStyle = active ? "#fde047" : color;
  ctx.lineWidth = Math.max(1.1, radius * 0.42);
  ctx.stroke();

  if (connected) {
    ctx.beginPath();
    ctx.arc(x - radius * 0.25, y - radius * 0.25, radius * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws a tapered, glowing signal comet locked to a cubic Bezier curve at `t in [0, 1]`.
 */
export function drawBezierComet(
  ctx: CanvasRenderingContext2D,
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t: number,
  color: string,
  headRadius = 3.2,
  tailSpan = 0.14
) {
  const segments = 6;
  ctx.save();
  for (let i = segments; i >= 1; i--) {
    const frac = i / segments;
    const sampleT = Math.max(0, t - frac * tailSpan);
    const pt = evalCubicBezier(p0, p1, p2, p3, sampleT);
    const alpha = (1 - frac) * 0.52;
    const r = headRadius * (0.28 + 0.65 * (1 - frac));
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fillStyle = hexAlpha(color, alpha);
    ctx.fill();
  }

  const head = evalCubicBezier(p0, p1, p2, p3, t);
  ctx.beginPath();
  ctx.arc(head.x, head.y, headRadius * 2.1, 0, Math.PI * 2);
  ctx.fillStyle = hexAlpha(color, 0.26);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(head.x, head.y, headRadius, 0, Math.PI * 2);
  ctx.fillStyle = "#fef9c3";
  ctx.fill();
  ctx.restore();
}

/**
 * Draws a tapered glowing signal comet locked along a multi-point polyline by arc length.
 */
export function drawPolylineComet(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<readonly [number, number]>,
  t: number,
  color: string,
  headRadius = 3.0,
  tailSpan = 0.14
) {
  if (points.length < 2) return;
  const segments = 6;
  ctx.save();
  for (let i = segments; i >= 1; i--) {
    const frac = i / segments;
    const sampleT = Math.max(0, t - frac * tailSpan);
    const pt = samplePolylineAt(points, sampleT);
    if (!pt) continue;
    const alpha = (1 - frac) * 0.5;
    const r = headRadius * (0.28 + 0.65 * (1 - frac));
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fillStyle = hexAlpha(color, alpha);
    ctx.fill();
  }

  const head = samplePolylineAt(points, t);
  if (head) {
    ctx.beginPath();
    ctx.arc(head.x, head.y, headRadius * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = hexAlpha(color, 0.26);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(head.x, head.y, headRadius, 0, Math.PI * 2);
    ctx.fillStyle = "#fef9c3";
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Traces a smooth rounded-corner path for a polyline (gives Blueprint edges fluid bends).
 */
export function traceRoundedPolyline(
  ctx: CanvasRenderingContext2D,
  points: ReadonlyArray<readonly [number, number]>,
  cornerRadius = 14
) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  if (points.length === 2) {
    const [x1, y1] = points[0];
    const [x2, y2] = points[1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    // Use an organic S-curve if the segment spans both axes significantly
    if (Math.abs(dx) > 18 && Math.abs(dy) > 18) {
      if (Math.abs(dy) >= Math.abs(dx)) {
        const my = (y1 + y2) * 0.5;
        ctx.bezierCurveTo(x1, my, x2, my, x2, y2);
      } else {
        const mx = (x1 + x2) * 0.5;
        ctx.bezierCurveTo(mx, y1, mx, y2, x2, y2);
      }
    } else {
      ctx.lineTo(x2, y2);
    }
    return;
  }

  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [cx, cy] = points[i];
    const [nx, ny] = points[i + 1];
    const d1 = Math.hypot(cx - px, cy - py);
    const d2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(cornerRadius, d1 * 0.45, d2 * 0.45);
    if (r < 1) {
      ctx.lineTo(cx, cy);
    } else {
      ctx.arcTo(cx, cy, nx, ny, r);
    }
  }
  const last = points[points.length - 1];
  ctx.lineTo(last[0], last[1]);
}

/** Draws a crisp directional arrowhead at `(tipX, tipY)` oriented along `angle`. */
export function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  angle: number,
  color: string,
  size = 8
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(angle - 0.42), tipY - size * Math.sin(angle - 0.42));
  ctx.lineTo(tipX - size * 0.65 * Math.cos(angle), tipY - size * 0.65 * Math.sin(angle));
  ctx.lineTo(tipX - size * Math.cos(angle + 0.42), tipY - size * Math.sin(angle + 0.42));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Draws a pill-backed label at `(x, y)` so labels stay legible over wires and grids. */
export function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  borderColor: string,
  isLight: boolean,
  font = "600 9.5px 'JetBrains Mono', Consolas, monospace"
) {
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width + 12;
  const th = 16;
  ctx.fillStyle = isLight ? "rgba(255, 255, 255, 0.92)" : "rgba(11, 16, 30, 0.9)";
  ctx.beginPath();
  ctx.roundRect(x - tw * 0.5, y - th * 0.5, tw, th, 5);
  ctx.fill();
  ctx.strokeStyle = hexAlpha(borderColor, isLight ? 0.42 : 0.55);
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = isLight ? "#1e293b" : "#e2e8f0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

export interface EdgeRoutableNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes crisp orthogonal polyline waypoints connecting the nearest facing borders
 * of two nodes so dragged C4 elements keep all arrows, port pins, and labels attached.
 */
export function computeOrthogonalEdgePoints(
  src: EdgeRoutableNode,
  dst: EdgeRoutableNode
): Array<[number, number]> {
  const scx = src.x + src.width * 0.5;
  const scy = src.y + src.height * 0.5;
  const dcx = dst.x + dst.width * 0.5;
  const dcy = dst.y + dst.height * 0.5;
  const dx = dcx - scx;
  const dy = dcy - scy;

  if (Math.abs(dx) >= Math.abs(dy)) {
    const goRight = dx >= 0;
    const x1 = goRight ? src.x + src.width : src.x;
    const x2 = goRight ? dst.x : dst.x + dst.width;
    const midX = (x1 + x2) * 0.5;
    if (Math.abs(scy - dcy) < 2) {
      return [
        [x1, scy],
        [x2, dcy],
      ];
    }
    return [
      [x1, scy],
      [midX, scy],
      [midX, dcy],
      [x2, dcy],
    ];
  }

  const goDown = dy >= 0;
  const y1 = goDown ? src.y + src.height : src.y;
  const y2 = goDown ? dst.y : dst.y + dst.height;
  const midY = (y1 + y2) * 0.5;
  if (Math.abs(scx - dcx) < 2) {
    return [
      [scx, y1],
      [dcx, y2],
    ];
  }
  return [
    [scx, y1],
    [scx, midY],
    [dcx, midY],
    [dcx, y2],
  ];
}

/** Re-routes every edge connected to `movedNodeId` using updated node positions. */
export function rerouteEdgesForNode<
  E extends { sourceId: string; targetId: string; points: Array<[number, number]> }
>(edges: E[], nodes: EdgeRoutableNode[], movedNodeId: string): E[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  return edges.map((edge) => {
    if (edge.sourceId !== movedNodeId && edge.targetId !== movedNodeId) {
      return edge;
    }
    const src = nodeMap.get(edge.sourceId);
    const dst = nodeMap.get(edge.targetId);
    if (!src || !dst) return edge;
    return {
      ...edge,
      points: computeOrthogonalEdgePoints(src, dst),
    };
  });
}
