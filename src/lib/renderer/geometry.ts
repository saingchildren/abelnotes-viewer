import type {
  ContentElement,
  ImageData,
  PageData,
  ShapeData,
  StrokePoint,
} from "../types/abelnote";

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface InterpolatedWidthPoint {
  x: number;
  y: number;
  pressure: number;
  w: number;
}

export function clamp(val: number, minVal: number, maxVal: number): number {
  return Math.max(minVal, Math.min(maxVal, val));
}

/** Fountain pen pressure -> width multiplier: 0.35x .. 1.5x */
export function penWidthFactor(pressure: number): number {
  return 0.35 + Math.sqrt(clamp(pressure, 0.0, 1.0)) * 1.15;
}

/** Ballpoint pressure -> width multiplier: 0.6x .. 1.0x */
export function ballpointWidthFactor(pressure: number): number {
  return 0.6 + clamp(pressure, 0.0, 1.0) * 0.4;
}

/**
 * Exact port of triangleCorners(ShapeData sh) from render_engine.dart.
 */
export function triangleCorners(sh: ShapeData): [number, number][] {
  if (sh.vertices.length === 6) {
    const v = sh.vertices;
    return [
      [v[0], v[1]],
      [v[2], v[3]],
      [v[4], v[5]],
    ];
  }
  const l = Math.min(sh.x1, sh.x2);
  const r = Math.max(sh.x1, sh.x2);
  const t = Math.min(sh.y1, sh.y2);
  const b = Math.max(sh.y1, sh.y2);
  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const halfPi = Math.PI / 2;
  const rem = ((sh.rotation % halfPi) + halfPi) % halfPi;
  if (Math.abs(rem) < 1e-3 || Math.abs(rem - halfPi) < 1e-3) {
    let q = Math.round(sh.rotation / halfPi) % 4;
    if (q < 0) q += 4;
    switch (q) {
      case 1:
        return [
          [r, cy],
          [l, t],
          [l, b],
        ];
      case 2:
        return [
          [cx, b],
          [r, t],
          [l, t],
        ];
      case 3:
        return [
          [l, cy],
          [r, b],
          [r, t],
        ];
      default:
        return [
          [cx, t],
          [l, b],
          [r, b],
        ];
    }
  }
  const ca = Math.cos(sh.rotation);
  const sa = Math.sin(sh.rotation);
  const rot = (px: number, py: number): [number, number] => {
    const dx = px - cx;
    const dy = py - cy;
    return [cx + dx * ca - dy * sa, cy + dx * sa + dy * ca];
  };
  return [rot(cx, t), rot(l, b), rot(r, b)];
}

export function rotatedRectCorners(
  x: number,
  y: number,
  width: number,
  height: number,
  rotationRad: number,
): [number, number][] {
  if (rotationRad === 0) {
    return [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ];
  }
  const cx = x + width / 2;
  const cy = y + height / 2;
  const ca = Math.cos(rotationRad);
  const sa = Math.sin(rotationRad);
  return (
    [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ] as [number, number][]
  ).map(([px, py]) => {
    const dx = px - cx;
    const dy = py - cy;
    return [cx + dx * ca - dy * sa, cy + dx * sa + dy * ca];
  });
}

export function getElementBounds(element: ContentElement): RectBox | null {
  switch (element.type) {
    case "stroke": {
      const pts = element.data.points;
      if (pts.length === 0) return null;
      let minX = pts[0].x;
      let maxX = pts[0].x;
      let minY = pts[0].y;
      let maxY = pts[0].y;
      for (let i = 1; i < pts.length; i += 1) {
        const p = pts[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = Math.max(2, element.data.baseWidth * 1.5);
      return {
        x: minX - pad,
        y: minY - pad,
        width: Math.max(1, maxX - minX + pad * 2),
        height: Math.max(1, maxY - minY + pad * 2),
      };
    }
    case "image": {
      const img: ImageData = element.data;
      const corners = rotatedRectCorners(img.x, img.y, img.width, img.height, img.rotation);
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      return {
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
      };
    }
    case "text": {
      const t = element.data;
      return {
        x: t.x,
        y: t.y,
        width: Math.max(1, t.width),
        height: Math.max(1, t.height),
      };
    }
    case "math": {
      const m = element.data;
      return {
        x: m.x,
        y: m.y,
        width: Math.max(1, m.width),
        height: Math.max(1, m.height),
      };
    }
    case "shape": {
      const s = element.data;
      if (s.shapeType === "triangle" && s.vertices.length === 6) {
        const corners = triangleCorners(s);
        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        return {
          x: minX - s.strokeWidth,
          y: minY - s.strokeWidth,
          width: Math.max(1, maxX - minX + s.strokeWidth * 2),
          height: Math.max(1, maxY - minY + s.strokeWidth * 2),
        };
      }
      const l = Math.min(s.x1, s.x2);
      const t = Math.min(s.y1, s.y2);
      const w = Math.abs(s.x2 - s.x1);
      const h = Math.abs(s.y2 - s.y1);
      const corners = rotatedRectCorners(l, t, w, h, s.rotation);
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      const minX = Math.min(...xs) - s.strokeWidth;
      const maxX = Math.max(...xs) + s.strokeWidth;
      const minY = Math.min(...ys) - s.strokeWidth;
      const maxY = Math.max(...ys) + s.strokeWidth;
      return {
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
      };
    }
    default:
      return null;
  }
}

/**
 * Computes tight bounding box around all drawable content on a page,
 * or null if the page is blank.
 */
export function computePageContentBounds(page: PageData): RectBox | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of page.layers.content) {
    const b = getElementBounds(el);
    if (!b) continue;
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return null;
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

// ── Adaptive Catmull-Rom Spline & Stroke Width Curves (render_engine.dart) ──

export function catmullRomInterpolate(points: StrokePoint[], zoom: number): StrokePoint[] {
  if (points.length < 4) return points;
  const result: StrokePoint[] = [];

  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = i > 0 ? points[i - 1] : points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = i + 2 < points.length ? points[i + 2] : points[i + 1];

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy);
    const segments = Math.max(2, Math.min(24, Math.ceil((dist * zoom) / 3.0)));

    for (let j = 0; j < segments; j += 1) {
      const t = j / segments;
      const t2 = t * t;
      const t3 = t2 * t;

      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      const pressure = p1.pressure + (p2.pressure - p1.pressure) * t;

      result.push({ x, y, pressure, tilt: 0, timestamp: 0 });
    }
  }
  result.push(points[points.length - 1]);
  return result;
}

export function catmullRomAdaptiveWithWidth(
  points: StrokePoint[],
  widths: number[],
  zoom: number,
): InterpolatedWidthPoint[] {
  if (points.length < 4) {
    return points.map((p, i) => ({
      x: p.x,
      y: p.y,
      pressure: p.pressure,
      w: widths[i] ?? widths[0] ?? 1.5,
    }));
  }

  const result: InterpolatedWidthPoint[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = i > 0 ? points[i - 1] : points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = i + 2 < points.length ? points[i + 2] : points[i + 1];
    const w1 = widths[i];
    const w2 = widths[i + 1];

    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const segments = Math.max(2, Math.min(24, Math.ceil((dist * zoom) / 3.0)));

    for (let j = 0; j < segments; j += 1) {
      const t = j / segments;
      const t2 = t * t;
      const t3 = t2 * t;

      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      const pressure = p1.pressure + (p2.pressure - p1.pressure) * t;
      const w = w1 + (w2 - w1) * t;
      result.push({ x, y, pressure, w });
    }
  }

  const lastIdx = points.length - 1;
  result.push({
    x: points[lastIdx].x,
    y: points[lastIdx].y,
    pressure: points[lastIdx].pressure,
    w: widths[lastIdx],
  });
  return result;
}

export function computeFountainPenWidths(points: StrokePoint[], baseWidth: number): number[] {
  const n = points.length;
  const velocities = new Array<number>(n).fill(0);

  for (let i = 1; i < n; i += 1) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    const dt = points[i].timestamp - points[i - 1].timestamp;
    const dtMs = dt < 1 ? 1 : dt;
    velocities[i] = (Math.hypot(dx, dy) * 1000.0) / dtMs;
  }
  if (n > 1) velocities[0] = velocities[1];

  // 1-2-1 velocity smoothing pass
  for (let i = 1; i < n - 1; i += 1) {
    velocities[i] = (velocities[i - 1] + velocities[i] * 2 + velocities[i + 1]) / 4;
  }

  const rawWidths = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    const excessV = clamp(velocities[i] - 800.0, 0.0, 4000.0);
    const velocityFactor = 1.0 - (excessV / 4000.0) * 0.15;
    rawWidths[i] = baseWidth * penWidthFactor(points[i].pressure) * velocityFactor;
  }

  // Two 1-2-1 smoothing passes on widths
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 1; i < n - 1; i += 1) {
      rawWidths[i] = (rawWidths[i - 1] + rawWidths[i] * 2 + rawWidths[i + 1]) / 4;
    }
  }

  return rawWidths;
}

export function computeCalligraphyWidths(points: StrokePoint[], baseWidth: number): number[] {
  const n = points.length;
  const nibAngle = -Math.PI / 4;
  const nibDx = Math.cos(nibAngle);
  const nibDy = Math.sin(nibAngle);

  const velocities = new Array<number>(n).fill(0);
  const angleFactors = new Array<number>(n).fill(1.0);

  for (let i = 1; i < n; i += 1) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    const len = Math.hypot(dx, dy);
    velocities[i] = len;
    if (len > 0.001) {
      const cosTheta = Math.abs((dx * nibDx + dy * nibDy) / len);
      angleFactors[i] = 1.5 - 1.3 * cosTheta;
    }
  }
  if (n > 1) {
    velocities[0] = velocities[1];
    angleFactors[0] = angleFactors[1];
  }

  const widths = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    const vF = 2.2 - clamp(velocities[i] / 10.0, 0.0, 1.95);
    const pF = 0.4 + points[i].pressure * 0.6;
    widths[i] = baseWidth * pF * vF * angleFactors[i];
  }

  // 4 smoothing passes for smooth ribbon edges
  for (let pass = 0; pass < 4; pass += 1) {
    for (let i = 1; i < n - 1; i += 1) {
      widths[i] = (widths[i - 1] + widths[i] * 2 + widths[i + 1]) / 4;
    }
  }

  return widths;
}
