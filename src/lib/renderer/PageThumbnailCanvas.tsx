import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PageData } from "../types/abelnote";
import type { AbelNotesDataSource } from "../types/dataSource";
import { paintPageToCanvas, type CanvasImageSource } from "../renderer/canvasPainter";
import { argbToCss } from "../renderer/color";
import { computePageContentBounds } from "../renderer/geometry";
import { renderPdfPageToCanvas } from "../renderer/pdfHelper";

export interface PageThumbnailCanvasProps {
  dataSource: AbelNotesDataSource;
  notebookId: string;
  pageNumber: number;
  /** Pre-loaded page data if already available */
  initialPage?: PageData | null;
  /** Framing mode: "content" frames tight around strokes/elements (for Sketches); "sheet" fits full page */
  framing: "content" | "sheet";
  className?: string;
  style?: CSSProperties;
}

/**
 * Lazy-loaded Canvas 2D thumbnail for Sketch cards and Reader page sidebars.
 */
export function PageThumbnailCanvas({
  dataSource,
  notebookId,
  pageNumber,
  initialPage = null,
  framing,
  className = "",
  style,
}: PageThumbnailCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(false);
  const [page, setPage] = useState<PageData | null>(initialPage);
  const [imageMap, setImageMap] = useState<Map<string, CanvasImageSource>>(() => new Map());
  const [bgPdf, setBgPdf] = useState<CanvasImageSource | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    if (initialPage) {
      setPage(initialPage);
    }
  }, [initialPage]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || initialPage) return;
    let active = true;
    dataSource
      .getPage(notebookId, pageNumber)
      .then((loaded) => {
        if (active) setPage(loaded);
      })
      .catch(() => {
        // Silent thumbnail fallback
      });
    return () => {
      active = false;
    };
  }, [dataSource, initialPage, notebookId, pageNumber, visible]);

  // Load images & PDF background for thumbnail if present
  useEffect(() => {
    if (!page || !visible) return;
    let active = true;
    const objectUrls: string[] = [];

    const imageAssets = new Set<string>();
    for (const el of page.layers.content) {
      if (el.type === "image" && el.data.assetPath) {
        imageAssets.add(el.data.assetPath);
      }
    }

    if (imageAssets.size > 0) {
      Promise.allSettled(
        Array.from(imageAssets).map(async (assetPath) => {
          const blob = await dataSource.getAsset(notebookId, assetPath);
          const url = URL.createObjectURL(blob);
          objectUrls.push(url);
          const img = new Image();
          img.decoding = "async";
          img.src = url;
          await img.decode();
          return [assetPath, img] as const;
        }),
      ).then((results) => {
        if (!active) return;
        const nextMap = new Map<string, CanvasImageSource>();
        for (const r of results) {
          if (r.status === "fulfilled") {
            nextMap.set(r.value[0], r.value[1]);
          }
        }
        setImageMap(nextMap);
      });
    } else {
      setImageMap(new Map());
    }

    const pdfAsset = page.layers.background.pdfAsset;
    if (pdfAsset) {
      renderPdfPageToCanvas({
        cacheKey: `asset:${notebookId}:${pdfAsset}`,
        getBuffer: () => dataSource.getAsset(notebookId, pdfAsset).then((b) => b.arrayBuffer()),
        pageIndexZeroBased: page.layers.background.pdfPage,
        targetWidthPx: 400,
      })
        .then((canvas) => {
          if (active) setBgPdf(canvas);
        })
        .catch(() => {
          if (active) setBgPdf(null);
        });
    } else {
      setBgPdf(null);
    }

    return () => {
      active = false;
      for (const u of objectUrls) URL.revokeObjectURL(u);
    };
  }, [dataSource, notebookId, page, visible]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !page || size.w <= 0 || size.h <= 0) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(size.w * dpr));
    canvas.height = Math.max(1, Math.round(size.h * dpr));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const isSketch = framing === "content";
    let zoom = 1;
    let panX = 0;
    let panY = 0;

    if (isSketch) {
      const bounds = computePageContentBounds(page);
      if (bounds) {
        const pad = Math.max(32, Math.max(bounds.width, bounds.height) * 0.14);
        const boxW = bounds.width + pad * 2;
        const boxH = bounds.height + pad * 2;
        zoom = clampZoom(Math.min(size.w / boxW, size.h / boxH), 0.04, 2.2);
        const cx = bounds.x + bounds.width / 2;
        const cy = bounds.y + bounds.height / 2;
        panX = size.w / 2 - cx * zoom;
        panY = size.h / 2 - cy * zoom;
      } else {
        zoom = 0.75;
        panX = size.w / 2 - (page.width / 2) * zoom;
        panY = size.h / 2 - (page.height / 2) * zoom;
      }
    } else {
      zoom = Math.min(size.w / page.width, size.h / page.height);
      panX = (size.w - page.width * zoom) / 2;
      panY = (size.h - page.height * zoom) / 2;
    }

    paintPageToCanvas(ctx, {
      page,
      viewportWidth: size.w,
      viewportHeight: size.h,
      dpr,
      zoom,
      panX,
      panY,
      infiniteCanvas: isSketch,
      previewStrokes: true,
      imageMap,
      backgroundPdfCanvas: bgPdf,
      skipMathOnCanvas: false,
    });
  }, [bgPdf, framing, imageMap, page, size]);

  const bgCss = page ? argbToCss(page.layers.background.color) : "#FAFAFA";

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden ${className}`}
      style={{ backgroundColor: bgCss, ...style }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}

function clampZoom(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
