import {
  isTechnicalTool,
  type BackgroundLayer,
  type ContentElement,
  type ImageData,
  type MathData,
  type PageData,
  type ShapeData,
  type StrokeData,
  type StrokePoint,
  type TextData,
  type TextSpanData,
} from "../types/abelnote";
import { argbToCss, highlighterInkCss } from "./color";
import {
  ballpointWidthFactor,
  catmullRomAdaptiveWithWidth,
  catmullRomInterpolate,
  clamp,
  computeCalligraphyWidths,
  computeFountainPenWidths,
  type InterpolatedWidthPoint,
  type RectBox,
} from "./geometry";

export type CanvasImageSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

export interface PaintPageOptions {
  page: PageData;
  /** Viewport width in CSS pixels */
  viewportWidth: number;
  /** Viewport height in CSS pixels */
  viewportHeight: number;
  /** Device pixel ratio (e.g. window.devicePixelRatio || 1) */
  dpr: number;
  /** Logical zoom multiplier */
  zoom: number;
  /** Pan offset in CSS pixels: screenPt = pan + pagePt * scale */
  panX: number;
  panY: number;
  /** True for infinite sketch mode (boundless background, no sheet border/shadow) */
  infiniteCanvas: boolean;
  /** Fast polyline mode for small thumbnails */
  previewStrokes?: boolean;
  /** Decoded image/PDF-raster map keyed by assetPath */
  imageMap?: ReadonlyMap<string, CanvasImageSource>;
  /** Asset paths that failed to load */
  failedAssets?: ReadonlySet<string>;
  /** Optional rendered PDF page for BackgroundLayer.pdfAsset */
  backgroundPdfCanvas?: CanvasImageSource | null;
  /** When true, MathData is rendered by the synchronized KaTeX overlay instead of Canvas */
  skipMathOnCanvas?: boolean;
  /** Optional search hit highlight boxes in page coordinates */
  searchHighlights?: RectBox[];
  /** Active search hit index within searchHighlights */
  activeHighlightIndex?: number;
}

interface PathRun {
  path: Path2D;
  width: number;
}

interface BrushLayerCache {
  alpha: number;
  runs: Path2D[];
  widths: number[];
}

const penRunCache = new WeakMap<StrokeData, { zoomBucket: number; runs: PathRun[] }>();
const brushRunCache = new WeakMap<StrokeData, { zoomBucket: number; layers: BrushLayerCache[] }>();
const technicalPathCache = new WeakMap<StrokeData, Path2D>();
const sortedContentCache = new WeakMap<ContentElement[], ContentElement[]>();

function getSortedContent(content: ContentElement[]): ContentElement[] {
  const cached = sortedContentCache.get(content);
  if (cached) return cached;
  const sorted = [...content].sort((a, b) => a.zIndex - b.zIndex);
  sortedContentCache.set(content, sorted);
  return sorted;
}

function centredMarks(extent: number, spacing: number): number[] {
  const count = Math.ceil(extent / spacing) - 1;
  if (count < 1) return [];
  const start = (extent - (count - 1) * spacing) / 2;
  const out = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    out[i] = start + i * spacing;
  }
  return out;
}

function snapDown(val: number, step: number): number {
  return Math.floor(val / step) * step;
}

/**
 * Main single-pass Canvas 2D page painter mirroring Flutter's CanvasRenderEngine.
 */
export function paintPageToCanvas(
  ctx: CanvasRenderingContext2D,
  options: PaintPageOptions,
): void {
  const {
    page,
    viewportWidth,
    viewportHeight,
    dpr,
    zoom,
    panX,
    panY,
    infiniteCanvas,
    previewStrokes = false,
    imageMap,
    failedAssets,
    backgroundPdfCanvas,
    skipMathOnCanvas = false,
    searchHighlights,
    activeHighlightIndex = -1,
  } = options;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewportWidth, viewportHeight);

  if (zoom <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    ctx.restore();
    return;
  }

  // Transform to page-logical coordinates: screenCss = pan + pagePt * zoom
  ctx.translate(panX, panY);
  ctx.scale(zoom, zoom);

  const devicePixelInPageUnits = 1 / (zoom * Math.max(1, dpr));

  if (infiniteCanvas) {
    paintInfiniteBackground(ctx, page.layers.background, viewportWidth, viewportHeight, panX, panY, zoom);
  } else {
    // 0. Sheet drop shadow (3 layered rects matching render_engine.dart)
    ctx.fillStyle = "rgba(0, 0, 0, 0.078)";
    ctx.fillRect(5, 5, page.width, page.height);
    ctx.fillStyle = "rgba(0, 0, 0, 0.122)";
    ctx.fillRect(3.5, 3.5, page.width, page.height);
    ctx.fillStyle = "rgba(0, 0, 0, 0.161)";
    ctx.fillRect(2, 2, page.width, page.height);

    // 1. Sheet paper + pattern + optional PDF background
    paintSheetBackground(ctx, page, zoom, backgroundPdfCanvas);

    // 2. Sheet border
    ctx.strokeStyle = "#D0D0D0";
    ctx.lineWidth = Math.max(1.0, devicePixelInPageUnits);
    ctx.strokeRect(0, 0, page.width, page.height);
  }

  // 3. Content elements in zIndex order
  const sorted = getSortedContent(page.layers.content);
  for (let i = 0; i < sorted.length; i += 1) {
    const element = sorted[i];
    switch (element.type) {
      case "stroke":
        if (previewStrokes) {
          paintStrokePreview(ctx, element.data, devicePixelInPageUnits);
        } else {
          paintStroke(ctx, element.data, zoom, devicePixelInPageUnits);
        }
        break;
      case "shape":
        paintShape(ctx, element.data);
        break;
      case "image":
        paintImage(ctx, element.data, imageMap, failedAssets);
        break;
      case "text":
        paintText(ctx, element.data);
        break;
      case "math":
        if (!skipMathOnCanvas) {
          paintMathFallback(ctx, element.data);
        }
        break;
      case "unknown":
        break;
    }
  }

  // 4. Optional search highlights
  if (searchHighlights && searchHighlights.length > 0) {
    ctx.save();
    for (let i = 0; i < searchHighlights.length; i += 1) {
      const box = searchHighlights[i];
      const isCurrent = i === activeHighlightIndex;
      ctx.fillStyle = isCurrent ? "rgba(245, 158, 11, 0.38)" : "rgba(250, 204, 21, 0.28)";
      ctx.strokeStyle = isCurrent ? "rgba(217, 119, 6, 0.9)" : "rgba(202, 138, 4, 0.55)";
      ctx.lineWidth = Math.max(1.2, 1.5 / zoom);
      ctx.beginPath();
      ctx.roundRect(box.x - 2, box.y - 2, box.width + 4, box.height + 4, 3);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

function paintInfiniteBackground(
  ctx: CanvasRenderingContext2D,
  bg: BackgroundLayer,
  viewportW: number,
  viewportH: number,
  panX: number,
  panY: number,
  zoom: number,
): void {
  const left = -panX / zoom;
  const top = -panY / zoom;
  const right = (viewportW - panX) / zoom;
  const bottom = (viewportH - panY) / zoom;

  ctx.fillStyle = argbToCss(bg.color);
  ctx.fillRect(left - 2, top - 2, right - left + 4, bottom - top + 4);

  const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 25.0;
  if (spacing * zoom < 2.5) return;

  const lineColor = argbToCss(bg.lineColor);
  const lineWidth = Math.max(0.8, 0.6 / zoom);

  switch (bg.type) {
    case "grid": {
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (let x = snapDown(left, spacing); x <= right; x += spacing) {
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
      }
      for (let y = snapDown(top, spacing); y <= bottom; y += spacing) {
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      }
      ctx.stroke();
      break;
    }
    case "dotted": {
      const dotRadius = Math.max(3.0, 1.4 / zoom) / 2;
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      for (let y = snapDown(top, spacing); y <= bottom; y += spacing) {
        for (let x = snapDown(left, spacing); x <= right; x += spacing) {
          ctx.moveTo(x + dotRadius, y);
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        }
      }
      ctx.fill();
      break;
    }
    case "lined":
    case "lined_wide":
    case "lined_narrow": {
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (let y = snapDown(top, spacing); y <= bottom; y += spacing) {
        ctx.moveTo(left, y);
        ctx.lineTo(right, y);
      }
      ctx.stroke();
      break;
    }
    default:
      break;
  }
}

function paintSheetBackground(
  ctx: CanvasRenderingContext2D,
  page: PageData,
  zoom: number,
  backgroundPdfCanvas?: CanvasImageSource | null,
): void {
  const bg = page.layers.background;
  const w = page.width;
  const h = page.height;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  ctx.fillStyle = argbToCss(bg.color);
  ctx.fillRect(0, 0, w, h);

  if (backgroundPdfCanvas) {
    ctx.drawImage(backgroundPdfCanvas, 0, 0, w, h);
    ctx.restore();
    return;
  }

  const rawSpacing = bg.lineSpacing > 0 ? bg.lineSpacing : 25.0;
  if (rawSpacing * zoom < 3.0) {
    ctx.restore();
    return;
  }

  const lineColor = argbToCss(bg.lineColor);
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 0.8;

  switch (bg.type) {
    case "lined":
    case "lined_wide": {
      const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 35.0;
      ctx.beginPath();
      for (let y = spacing; y < h; y += spacing) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      ctx.strokeStyle = "#E8B4B8";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(60, 0);
      ctx.lineTo(60, h);
      ctx.stroke();
      break;
    }
    case "lined_narrow": {
      const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 20.0;
      ctx.beginPath();
      for (let y = spacing; y < h; y += spacing) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
      break;
    }
    case "grid": {
      const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 25.0;
      ctx.beginPath();
      for (const y of centredMarks(h, spacing)) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      for (const x of centredMarks(w, spacing)) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      ctx.stroke();
      break;
    }
    case "dotted": {
      const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 25.0;
      const xs = centredMarks(w, spacing);
      const ys = centredMarks(h, spacing);
      ctx.fillStyle = lineColor;
      ctx.beginPath();
      for (let yi = 0; yi < ys.length; yi += 1) {
        const y = ys[yi];
        for (let xi = 0; xi < xs.length; xi += 1) {
          const x = xs[xi];
          ctx.moveTo(x + 1.5, y);
          ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        }
      }
      ctx.fill();
      break;
    }
    case "cornell": {
      const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 25.0;
      const cueWidth = 120.0;
      const summaryHeight = 140.0;

      ctx.beginPath();
      for (let y = spacing + 50; y < h - summaryHeight; y += spacing) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      ctx.strokeStyle = "#E8B4B8";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cueWidth, 0);
      ctx.lineTo(cueWidth, h - summaryHeight);
      ctx.moveTo(0, h - summaryHeight);
      ctx.lineTo(w, h - summaryHeight);
      ctx.stroke();

      ctx.strokeStyle = "#B0B0B0";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(0, 50);
      ctx.lineTo(w, 50);
      ctx.stroke();
      break;
    }
    case "isometric": {
      const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 30.0;
      const isoHeight = (spacing * Math.sqrt(3)) / 2;
      const tan60 = Math.tan(Math.PI / 3);
      ctx.beginPath();
      for (let y = 0; y < h + isoHeight; y += isoHeight) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      for (let x = -h; x < w + spacing; x += spacing) {
        ctx.moveTo(x, h);
        ctx.lineTo(x + h / tan60, 0);
      }
      for (let x = 0; x < w + h; x += spacing) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x - h / tan60, h);
      }
      ctx.stroke();
      break;
    }
    case "music": {
      const spacing = bg.lineSpacing > 0 ? bg.lineSpacing : 8.0;
      const staffLines = 5;
      const staffGap = spacing * 4;
      let y = 60;
      ctx.beginPath();
      while (y + staffLines * spacing < h - 40) {
        for (let i = 0; i < staffLines; i += 1) {
          ctx.moveTo(30, y + i * spacing);
          ctx.lineTo(w - 30, y + i * spacing);
        }
        y += staffLines * spacing + staffGap;
      }
      ctx.stroke();
      break;
    }
    default:
      break;
  }

  ctx.restore();
}

// ── Stroke Rendering (Pen, Ballpoint, Brush, Calligraphy, Highlighter, Technical) ──

function paintTechnicalStroke(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeData,
  devicePixel: number,
): void {
  const pts = stroke.points;
  if (pts.length < 2) return;

  let path = technicalPathCache.get(stroke);
  if (!path) {
    path = new Path2D();
    path.moveTo(pts[0].x, pts[0].y);
    let last = pts[0];
    for (let i = 1; i < pts.length; i += 1) {
      const cur = pts[i];
      if (i + 1 < pts.length) {
        const next = pts[i + 1];
        const cross =
          (cur.x - last.x) * (next.y - cur.y) -
          (cur.y - last.y) * (next.x - cur.x);
        const dot =
          (cur.x - last.x) * (next.x - cur.x) +
          (cur.y - last.y) * (next.y - cur.y);
        if (Math.abs(cross) < 1e-6 && dot > 0) continue;
      }
      path.lineTo(cur.x, cur.y);
      last = cur;
    }
    const gap = Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].y - pts[0].y);
    if (gap < 1e-6) path.closePath();
    technicalPathCache.set(stroke, path);
  }

  const colorCss = argbToCss(stroke.color, stroke.opacity);
  ctx.save();
  if (stroke.toolType === "technical_fill") {
    ctx.fillStyle = colorCss;
    ctx.fill(path);
  }
  const isBody = stroke.toolType === "technical_body";
  ctx.strokeStyle = colorCss;
  ctx.lineWidth = Math.max(stroke.baseWidth, isBody ? 2 * devicePixel : devicePixel);
  ctx.lineCap = isBody ? "butt" : "square";
  ctx.lineJoin = "miter";
  ctx.miterLimit = 2;
  ctx.stroke(path);
  ctx.restore();
}

function paintVariableWidthRibbon(
  ctx: CanvasRenderingContext2D,
  interp: InterpolatedWidthPoint[],
  fillColorCss: string,
): void {
  const count = interp.length;
  if (count < 2) return;

  const nxArr = new Array<number>(count).fill(0);
  const nyArr = new Array<number>(count).fill(0);

  for (let i = 0; i < count; i += 1) {
    let dx: number;
    let dy: number;
    if (i === 0) {
      dx = interp[1].x - interp[0].x;
      dy = interp[1].y - interp[0].y;
    } else if (i === count - 1) {
      dx = interp[i].x - interp[i - 1].x;
      dy = interp[i].y - interp[i - 1].y;
    } else {
      dx = interp[i + 1].x - interp[i - 1].x;
      dy = interp[i + 1].y - interp[i - 1].y;
    }
    const len = Math.hypot(dx, dy);
    if (len > 0.0001) {
      nxArr[i] = -dy / len;
      nyArr[i] = dx / len;
    } else if (i > 0) {
      nxArr[i] = nxArr[i - 1];
      nyArr[i] = nyArr[i - 1];
    }
  }

  ctx.save();
  ctx.fillStyle = fillColorCss;
  ctx.beginPath();
  const hw0 = clamp(interp[0].w * 0.5, 0.2, 999.0);
  ctx.moveTo(interp[0].x + nxArr[0] * hw0, interp[0].y + nyArr[0] * hw0);
  for (let i = 1; i < count; i += 1) {
    const hw = clamp(interp[i].w * 0.5, 0.2, 999.0);
    ctx.lineTo(interp[i].x + nxArr[i] * hw, interp[i].y + nyArr[i] * hw);
  }
  for (let i = count - 1; i >= 0; i -= 1) {
    const hw = clamp(interp[i].w * 0.5, 0.2, 999.0);
    ctx.lineTo(interp[i].x - nxArr[i] * hw, interp[i].y - nyArr[i] * hw);
  }
  ctx.closePath();
  ctx.fill();

  // Round start & end caps
  ctx.beginPath();
  ctx.arc(interp[0].x, interp[0].y, hw0, 0, Math.PI * 2);
  const lastHw = clamp(interp[count - 1].w * 0.5, 0.2, 999.0);
  ctx.moveTo(interp[count - 1].x + lastHw, interp[count - 1].y);
  ctx.arc(interp[count - 1].x, interp[count - 1].y, lastHw, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function bucketPointsToPathRuns(
  pts: StrokePoint[],
  widthFn: (p0: StrokePoint, p1: StrokePoint) => number,
): PathRun[] {
  const n = pts.length;
  if (n < 2) return [];
  const quantum = 0.25;
  const runs: PathRun[] = [];
  let currentPath: Path2D | null = null;
  let currentBucket = NaN;

  for (let i = 0; i < n - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const w = clamp(widthFn(p0, p1), 0.4, 999.0);
    const bucket = Math.round(w / quantum) * quantum;
    if (bucket !== currentBucket) {
      if (currentPath !== null) {
        runs.push({ path: currentPath, width: currentBucket });
      }
      currentPath = new Path2D();
      currentPath.moveTo(p0.x, p0.y);
      currentBucket = bucket;
    }
    currentPath!.lineTo(p1.x, p1.y);
  }
  if (currentPath !== null) {
    runs.push({ path: currentPath, width: currentBucket });
  }
  return runs;
}

function paintStrokePreview(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeData,
  devicePixel: number,
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;
  if (stroke.isHighlighter || pts.length < 2 || isTechnicalTool(stroke.toolType)) {
    paintStroke(ctx, stroke, 1.0, devicePixel);
    return;
  }
  ctx.save();
  ctx.strokeStyle = argbToCss(stroke.color, stroke.opacity);
  ctx.lineWidth = stroke.toolType === "brush" ? stroke.baseWidth * 1.5 : stroke.baseWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.stroke();
  ctx.restore();
}

function paintStroke(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeData,
  zoom: number,
  devicePixel: number,
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  // Single-point quick tap dot
  if (pts.length === 1) {
    const p = pts[0];
    ctx.save();
    if (stroke.isHighlighter) {
      ctx.globalCompositeOperation = "darken";
      ctx.fillStyle = highlighterInkCss(stroke.color);
    } else {
      ctx.fillStyle = argbToCss(stroke.color, stroke.opacity);
    }
    let radius = stroke.baseWidth * 0.75;
    if (stroke.toolType === "brush") radius *= 1.4;
    if (stroke.toolType === "highlighter") radius = stroke.baseWidth * 0.6;
    const pf = 0.6 + p.pressure * 0.4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, clamp(radius * pf, 0.5, 50.0), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (isTechnicalTool(stroke.toolType)) {
    paintTechnicalStroke(ctx, stroke, devicePixel);
    return;
  }

  if (stroke.isHighlighter || stroke.toolType === "highlighter") {
    ctx.save();
    ctx.globalCompositeOperation = "darken";
    ctx.strokeStyle = highlighterInkCss(stroke.color);
    ctx.lineWidth = stroke.baseWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  const zoomBucket = clamp(Math.round(zoom / 0.5), 1, 12);

  if (stroke.toolType === "ballpoint") {
    let cached = penRunCache.get(stroke);
    if (!cached || cached.zoomBucket !== zoomBucket) {
      const interp = catmullRomInterpolate(pts, zoom);
      const runs = bucketPointsToPathRuns(
        interp,
        (p0, p1) => stroke.baseWidth * ballpointWidthFactor((p0.pressure + p1.pressure) / 2),
      );
      cached = { zoomBucket, runs };
      penRunCache.set(stroke, cached);
    }
    ctx.save();
    ctx.strokeStyle = argbToCss(stroke.color, stroke.opacity);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 0; i < cached.runs.length; i += 1) {
      ctx.lineWidth = cached.runs[i].width;
      ctx.stroke(cached.runs[i].path);
    }
    ctx.restore();
    return;
  }

  if (stroke.toolType === "brush") {
    let cached = brushRunCache.get(stroke);
    if (!cached || cached.zoomBucket !== zoomBucket) {
      const interp = catmullRomInterpolate(pts, zoom);
      const layers: BrushLayerCache[] = [];
      for (let layer = 0; layer < 3; layer += 1) {
        const alpha = clamp(stroke.opacity * (0.3 - layer * 0.08), 0.05, 1.0);
        const widthMul = 1.0 + layer * 0.6;
        const pathRuns = bucketPointsToPathRuns(
          interp,
          (p0, p1) =>
            stroke.baseWidth * widthMul * (0.2 + ((p0.pressure + p1.pressure) / 2) * 0.8),
        );
        layers.push({
          alpha,
          runs: pathRuns.map((r) => r.path),
          widths: pathRuns.map((r) => r.width),
        });
      }
      cached = { zoomBucket, layers };
      brushRunCache.set(stroke, cached);
    }
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let l = 0; l < cached.layers.length; l += 1) {
      const layer = cached.layers[l];
      ctx.strokeStyle = argbToCss(stroke.color, layer.alpha);
      for (let r = 0; r < layer.runs.length; r += 1) {
        ctx.lineWidth = layer.widths[r];
        ctx.stroke(layer.runs[r]);
      }
    }
    ctx.restore();
    return;
  }

  if (stroke.toolType === "calligraphy") {
    const widths = computeCalligraphyWidths(pts, stroke.baseWidth);
    const interp = catmullRomAdaptiveWithWidth(pts, widths, zoom);
    paintVariableWidthRibbon(ctx, interp, argbToCss(stroke.color, stroke.opacity));
    return;
  }

  // Default fountain pen ("pen")
  let cached = penRunCache.get(stroke);
  if (!cached || cached.zoomBucket !== zoomBucket) {
    const rawWidths = computeFountainPenWidths(pts, stroke.baseWidth);
    const interp = catmullRomAdaptiveWithWidth(pts, rawWidths, zoom);
    const quantum = 0.25;
    const runs: PathRun[] = [];
    let currentPath: Path2D | null = null;
    let currentBucket = NaN;

    for (let i = 0; i < interp.length - 1; i += 1) {
      const p0 = interp[i];
      const p1 = interp[i + 1];
      const w = clamp((p0.w + p1.w) * 0.5, 0.4, 999.0);
      const bucket = Math.round(w / quantum) * quantum;
      if (bucket !== currentBucket) {
        if (currentPath !== null) {
          runs.push({ path: currentPath, width: currentBucket });
        }
        currentPath = new Path2D();
        currentPath.moveTo(p0.x, p0.y);
        currentBucket = bucket;
      }
      currentPath!.lineTo(p1.x, p1.y);
    }
    if (currentPath !== null) {
      runs.push({ path: currentPath, width: currentBucket });
    }
    cached = { zoomBucket, runs };
    penRunCache.set(stroke, cached);
  }

  ctx.save();
  ctx.strokeStyle = argbToCss(stroke.color, stroke.opacity);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < cached.runs.length; i += 1) {
    ctx.lineWidth = cached.runs[i].width;
    ctx.stroke(cached.runs[i].path);
  }
  ctx.restore();
}

// ── Shape Rendering (Rectangle, Circle/Ellipse, Line, Arrow, Triangle, Rhombus, XY Plane) ──

function paintArrowHead(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  len: number,
  spread: number,
): void {
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - len * Math.cos(angle - spread), toY - len * Math.sin(angle - spread));
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - len * Math.cos(angle + spread), toY - len * Math.sin(angle + spread));
  ctx.stroke();
}

function paintShape(ctx: CanvasRenderingContext2D, shape: ShapeData): void {
  ctx.save();

  const halfPi = Math.PI / 2;
  const rem = ((shape.rotation % halfPi) + halfPi) % halfPi;
  const isCardinalTriangle =
    shape.shapeType === "triangle" &&
    (Math.abs(rem) < 1e-3 || Math.abs(rem - halfPi) < 1e-3);
  const isVertexTriangle =
    shape.shapeType === "triangle" && shape.vertices.length === 6;

  if (shape.rotation !== 0 && !isCardinalTriangle && !isVertexTriangle) {
    const cx = (shape.x1 + shape.x2) / 2;
    const cy = (shape.y1 + shape.y2) / 2;
    ctx.translate(cx, cy);
    ctx.rotate(shape.rotation);
    ctx.translate(-cx, -cy);
  }

  const fillShapePath = (buildPath: () => void) => {
    if (shape.fillColor !== null) {
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = argbToCss(shape.fillColor);
      buildPath();
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    if (shape.isHighlighter) {
      ctx.globalCompositeOperation = "darken";
      ctx.strokeStyle = highlighterInkCss(shape.strokeColor);
    } else {
      ctx.strokeStyle = argbToCss(shape.strokeColor);
    }
    ctx.lineWidth = shape.strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    buildPath();
    ctx.stroke();
    ctx.restore();
  };

  const left = Math.min(shape.x1, shape.x2);
  const right = Math.max(shape.x1, shape.x2);
  const top = Math.min(shape.y1, shape.y2);
  const bottom = Math.max(shape.y1, shape.y2);
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;

  switch (shape.shapeType) {
    case "rectangle":
      fillShapePath(() => {
        ctx.beginPath();
        ctx.rect(left, top, right - left, bottom - top);
      });
      break;
    case "circle":
      fillShapePath(() => {
        ctx.beginPath();
        ctx.ellipse(cx, cy, (right - left) / 2, (bottom - top) / 2, 0, 0, Math.PI * 2);
      });
      break;
    case "line":
      fillShapePath(() => {
        ctx.beginPath();
        ctx.moveTo(shape.x1, shape.y1);
        ctx.lineTo(shape.x2, shape.y2);
      });
      break;
    case "arrow":
      if (shape.isHighlighter) {
        ctx.globalCompositeOperation = "darken";
        ctx.strokeStyle = highlighterInkCss(shape.strokeColor);
      } else {
        ctx.strokeStyle = argbToCss(shape.strokeColor);
      }
      ctx.lineWidth = shape.strokeWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(shape.x1, shape.y1);
      ctx.lineTo(shape.x2, shape.y2);
      ctx.stroke();
      paintArrowHead(ctx, shape.x1, shape.y1, shape.x2, shape.y2, 15.0, 0.5);
      break;
    case "triangle":
      fillShapePath(() => {
        ctx.beginPath();
        if (shape.vertices.length === 6) {
          const v = shape.vertices;
          ctx.moveTo(v[0], v[1]);
          ctx.lineTo(v[2], v[3]);
          ctx.lineTo(v[4], v[5]);
          ctx.closePath();
          return;
        }
        if (isCardinalTriangle) {
          let q = Math.round(shape.rotation / halfPi) % 4;
          if (q < 0) q += 4;
          if (q === 0) {
            ctx.moveTo(cx, top);
            ctx.lineTo(left, bottom);
            ctx.lineTo(right, bottom);
          } else if (q === 1) {
            ctx.moveTo(right, cy);
            ctx.lineTo(left, top);
            ctx.lineTo(left, bottom);
          } else if (q === 2) {
            ctx.moveTo(cx, bottom);
            ctx.lineTo(right, top);
            ctx.lineTo(left, top);
          } else {
            ctx.moveTo(left, cy);
            ctx.lineTo(right, bottom);
            ctx.lineTo(right, top);
          }
          ctx.closePath();
          return;
        }
        ctx.moveTo(cx, top);
        ctx.lineTo(left, bottom);
        ctx.lineTo(right, bottom);
        ctx.closePath();
      });
      break;
    case "rhombus":
      fillShapePath(() => {
        ctx.beginPath();
        ctx.moveTo(cx, top);
        ctx.lineTo(right, cy);
        ctx.lineTo(cx, bottom);
        ctx.lineTo(left, cy);
        ctx.closePath();
      });
      break;
    case "xy_plane": {
      const ox = shape.x1;
      const oy = shape.y2;
      const ex = shape.x2;
      const ey = shape.y1;
      const w = ex - ox;
      const h = oy - ey;
      const arrowSz = clamp(Math.min(Math.abs(w), Math.abs(h)) * 0.06, 6.0, 16.0);
      ctx.strokeStyle = argbToCss(shape.strokeColor);
      ctx.lineWidth = shape.strokeWidth;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ex, oy);
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox, ey);
      ctx.stroke();
      paintArrowHead(ctx, ex - arrowSz * 2, oy, ex, oy, arrowSz, 0.5);
      paintArrowHead(ctx, ox, ey + arrowSz * 2, ox, ey, arrowSz, 0.5);

      ctx.strokeStyle = argbToCss(shape.strokeColor, 0.4);
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      const numTicks = 5;
      for (let i = 1; i <= numTicks; i += 1) {
        const tx = ox + (i * w) / (numTicks + 1);
        ctx.moveTo(tx, oy - 4);
        ctx.lineTo(tx, oy + 4);
        const ty = oy - (i * h) / (numTicks + 1);
        ctx.moveTo(ox - 4, ty);
        ctx.lineTo(ox + 4, ty);
      }
      ctx.stroke();
      break;
    }
    default:
      fillShapePath(() => {
        ctx.beginPath();
        ctx.rect(left, top, right - left, bottom - top);
      });
      break;
  }

  ctx.restore();
}

// ── Image Rendering (Rotation in Radians, Horizontal Flip, Opacity) ──

function paintImage(
  ctx: CanvasRenderingContext2D,
  imageData: ImageData,
  imageMap?: ReadonlyMap<string, CanvasImageSource>,
  failedAssets?: ReadonlySet<string>,
): void {
  ctx.save();
  const cx = imageData.x + imageData.width / 2;
  const cy = imageData.y + imageData.height / 2;

  if (imageData.rotation !== 0) {
    ctx.translate(cx, cy);
    ctx.rotate(imageData.rotation);
    ctx.translate(-cx, -cy);
  }
  if (imageData.flipHorizontal) {
    ctx.translate(cx, cy);
    ctx.scale(-1, 1);
    ctx.translate(-cx, -cy);
  }

  const img = imageMap?.get(imageData.assetPath);
  if (img) {
    ctx.globalAlpha *= imageData.opacity;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, imageData.x, imageData.y, imageData.width, imageData.height);
  } else {
    const failed = failedAssets?.has(imageData.assetPath) ?? false;
    ctx.fillStyle = failed ? "#FAFAFA" : "#F5F5F5";
    ctx.strokeStyle = failed ? "#D4D4D4" : "#E5E5E5";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(imageData.x, imageData.y, imageData.width, imageData.height, 4);
    ctx.fill();
    ctx.stroke();

    const iconSize = Math.min(imageData.width, imageData.height) * 0.22;
    if (iconSize >= 8) {
      ctx.strokeStyle = "#A3A3A3";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx - iconSize * 0.2, cy - iconSize * 0.2, iconSize * 0.2, 0, Math.PI * 2);
      ctx.moveTo(cx - iconSize * 0.5, cy + iconSize * 0.35);
      ctx.lineTo(cx - iconSize * 0.12, cy - iconSize * 0.05);
      ctx.lineTo(cx + iconSize * 0.12, cy + iconSize * 0.18);
      ctx.lineTo(cx + iconSize * 0.32, cy - iconSize * 0.15);
      ctx.lineTo(cx + iconSize * 0.55, cy + iconSize * 0.35);
      ctx.stroke();
    }
  }

  ctx.restore();
}

// ── Rich Text Paragraph Rendering (Spans, Links, Wrapping, Alignment) ──

const URL_REGEX = /((https?:\/\/)|(www\.))[^\s]+/gi;

interface StyledToken {
  text: string;
  font: string;
  fontSize: number;
  colorCss: string;
  underline: boolean;
  strikethrough: boolean;
  isNewline: boolean;
}

function resolveFontFamily(family: string): string {
  const lower = family.toLowerCase();
  if (lower.includes("mono") || lower.includes("code")) {
    return '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  }
  if (lower.includes("serif") && !lower.includes("sans")) {
    return 'ui-serif, Georgia, "Noto Serif CJK TC", serif';
  }
  return '"Geist Variable", "Geist", system-ui, -apple-system, "Noto Sans TC", sans-serif';
}

function tokenizeRichText(textData: TextData): StyledToken[] {
  const runs: Array<{ text: string; span: TextSpanData | null; asLink: boolean }> = [];
  const sourceSpans: Array<TextSpanData | null> =
    textData.spans.length > 0 ? textData.spans : [null];

  for (const span of sourceSpans) {
    const rawText = span ? span.text : textData.content;
    let last = 0;
    URL_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = URL_REGEX.exec(rawText)) !== null) {
      if (match.index > last) {
        runs.push({ text: rawText.slice(last, match.index), span, asLink: false });
      }
      runs.push({ text: match[0], span, asLink: true });
      last = match.index + match[0].length;
    }
    if (last < rawText.length) {
      runs.push({ text: rawText.slice(last), span, asLink: false });
    }
  }

  const tokens: StyledToken[] = [];
  for (const run of runs) {
    const bold = (run.span?.bold ?? false) || textData.bold;
    const italic = (run.span?.italic ?? false) || textData.italic;
    const underline = (run.span?.underline ?? false) || run.asLink;
    const strikethrough = run.span?.strikethrough ?? false;
    const fontSize = run.span?.fontSize ?? textData.fontSize;
    const family = resolveFontFamily(run.span?.fontFamily ?? textData.fontFamily);
    const colorCss = run.asLink
      ? "#1565C0"
      : argbToCss(run.span?.color ?? textData.color);
    const font = `${italic ? "italic " : ""}${bold ? "700 " : "400 "}${fontSize}px ${family}`;

    // Split into newline, whitespace, ASCII words, and individual CJK chars for accurate wrapping
    const parts = run.text.match(/\n|\s+|[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F]|[^\s\n\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F]+/g);
    if (!parts) continue;
    for (const part of parts) {
      tokens.push({
        text: part,
        font,
        fontSize,
        colorCss,
        underline,
        strikethrough,
        isNewline: part === "\n",
      });
    }
  }
  return tokens;
}

function paintText(ctx: CanvasRenderingContext2D, textData: TextData): void {
  if (!textData.content && textData.spans.length === 0) return;

  const tokens = tokenizeRichText(textData);
  if (tokens.length === 0) return;

  const maxWidth = Math.max(16, textData.width);
  interface PositionedToken extends StyledToken {
    width: number;
  }
  interface LineLayout {
    items: PositionedToken[];
    width: number;
    maxFontSize: number;
  }

  const lines: LineLayout[] = [];
  let currentLine: LineLayout = {
    items: [],
    width: 0,
    maxFontSize: textData.fontSize,
  };

  for (const tok of tokens) {
    if (tok.isNewline) {
      lines.push(currentLine);
      currentLine = { items: [], width: 0, maxFontSize: textData.fontSize };
      continue;
    }
    ctx.font = tok.font;
    const w = ctx.measureText(tok.text).width;
    if (currentLine.items.length > 0 && currentLine.width + w > maxWidth && tok.text.trim().length > 0) {
      lines.push(currentLine);
      currentLine = { items: [], width: 0, maxFontSize: tok.fontSize };
    }
    currentLine.items.push({ ...tok, width: w });
    currentLine.width += w;
    if (tok.fontSize > currentLine.maxFontSize) {
      currentLine.maxFontSize = tok.fontSize;
    }
  }
  lines.push(currentLine);

  ctx.save();
  ctx.textBaseline = "alphabetic";
  let cursorY = textData.y;

  for (const line of lines) {
    const lineHeight = line.maxFontSize * 1.32;
    const baselineY = cursorY + line.maxFontSize * 1.02;
    let cursorX = textData.x;
    if (textData.alignment === "center") {
      cursorX = textData.x + (maxWidth - line.width) / 2;
    } else if (textData.alignment === "right") {
      cursorX = textData.x + maxWidth - line.width;
    }

    for (const item of line.items) {
      ctx.font = item.font;
      ctx.fillStyle = item.colorCss;
      ctx.fillText(item.text, cursorX, baselineY);

      if (item.underline) {
        ctx.strokeStyle = item.colorCss;
        ctx.lineWidth = Math.max(1, item.fontSize * 0.06);
        ctx.beginPath();
        ctx.moveTo(cursorX, baselineY + item.fontSize * 0.12);
        ctx.lineTo(cursorX + item.width, baselineY + item.fontSize * 0.12);
        ctx.stroke();
      }
      if (item.strikethrough) {
        ctx.strokeStyle = item.colorCss;
        ctx.lineWidth = Math.max(1, item.fontSize * 0.06);
        ctx.beginPath();
        ctx.moveTo(cursorX, baselineY - item.fontSize * 0.3);
        ctx.lineTo(cursorX + item.width, baselineY - item.fontSize * 0.3);
        ctx.stroke();
      }
      cursorX += item.width;
    }
    cursorY += lineHeight;
  }

  ctx.restore();
}

function paintMathFallback(ctx: CanvasRenderingContext2D, math: MathData): void {
  ctx.save();
  ctx.fillStyle = "rgba(21, 101, 192, 0.04)";
  ctx.beginPath();
  ctx.roundRect(math.x, math.y, math.width, math.height, 3);
  ctx.fill();

  ctx.fillStyle = argbToCss(math.color);
  const fs = clamp(math.fontSize * 0.65, 9, 20);
  ctx.font = `italic ${fs}px ui-serif, Georgia, serif`;
  ctx.textBaseline = "middle";
  ctx.fillText(math.latex, math.x + 4, math.y + math.height / 2, Math.max(12, math.width - 8));
  ctx.restore();
}
