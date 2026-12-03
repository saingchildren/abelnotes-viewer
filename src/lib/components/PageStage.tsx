import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import katex from "katex";
import type {
  MathElement,
  PageData,
  PdfSourceIndex,
  TextElement,
} from "../types/abelnote";
import type { AbelNotesDataSource } from "../types/dataSource";
import { paintPageToCanvas, type CanvasImageSource } from "../renderer/canvasPainter";
import { argbToCss } from "../renderer/color";
import { clamp, computePageContentBounds, type RectBox } from "../renderer/geometry";
import { renderPdfPageToCanvas } from "../renderer/pdfHelper";

export interface ViewportTransform {
  zoom: number;
  panX: number;
  panY: number;
}

export interface PageStageHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitPage: () => void;
  fitContent: () => void;
  focusRect: (rect: RectBox) => void;
  exportPng: (fileName: string) => void;
}

export interface PageStageProps {
  dataSource: AbelNotesDataSource;
  notebookId: string;
  page: PageData;
  infiniteCanvas: boolean;
  pdfSources?: PdfSourceIndex[];
  searchHighlights?: RectBox[];
  activeHighlightIndex?: number;
  onZoomChange?: (zoomPercent: number, fitMode: "page" | "content" | "custom") => void;
}

const MIN_ZOOM_SKETCH = 0.08;
const MIN_ZOOM_SHEET = 0.2;
const MAX_ZOOM = 8.0;
const URL_EXTRACT_RE = /((https?:\/\/)|(www\.))[^\s]+/gi;

export const PageStage = forwardRef<PageStageHandle, PageStageProps>(function PageStage(
  {
    dataSource,
    notebookId,
    page,
    infiniteCanvas,
    pdfSources,
    searchHighlights,
    activeHighlightIndex = -1,
    onZoomChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [transform, setTransform] = useState<ViewportTransform>({ zoom: 1, panX: 0, panY: 0 });
  const [fitMode, setFitMode] = useState<"page" | "content" | "custom">(
    infiniteCanvas ? "content" : "page",
  );
  const [isDragging, setIsDragging] = useState(false);

  const [imageMap, setImageMap] = useState<Map<string, CanvasImageSource>>(() => new Map());
  const [failedAssets, setFailedAssets] = useState<Set<string>>(() => new Set());
  const [bgPdfCanvas, setBgPdfCanvas] = useState<CanvasImageSource | null>(null);

  const transformRef = useRef<ViewportTransform>(transform);
  transformRef.current = transform;

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    startTransform: ViewportTransform;
  } | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
  } | null>(null);

  const contentBounds = useMemo(() => computePageContentBounds(page), [page]);

  const computeFitPageTransform = useCallback(
    (vw: number, vh: number): ViewportTransform => {
      if (vw <= 0 || vh <= 0) return { zoom: 1, panX: 0, panY: 0 };
      const margin = vw < 640 ? 24 : 56;
      const availW = Math.max(80, vw - margin * 2);
      const availH = Math.max(80, vh - margin * 2);
      const zoom = clamp(
        Math.min(availW / page.width, availH / page.height),
        MIN_ZOOM_SHEET,
        MAX_ZOOM,
      );
      return {
        zoom,
        panX: (vw - page.width * zoom) / 2,
        panY: (vh - page.height * zoom) / 2,
      };
    },
    [page.height, page.width],
  );

  const computeFitContentTransform = useCallback(
    (vw: number, vh: number): ViewportTransform => {
      if (vw <= 0 || vh <= 0) return { zoom: 1, panX: 0, panY: 0 };
      if (!contentBounds) {
        if (infiniteCanvas) {
          const z = 1.0;
          return {
            zoom: z,
            panX: vw / 2 - (page.width / 2) * z,
            panY: vh / 2 - (page.height / 2) * z,
          };
        }
        return computeFitPageTransform(vw, vh);
      }

      const margin = vw < 640 ? 32 : 72;
      const availW = Math.max(80, vw - margin * 2);
      const availH = Math.max(80, vh - margin * 2);
      const pad = Math.max(24, Math.max(contentBounds.width, contentBounds.height) * 0.08);
      const targetW = contentBounds.width + pad * 2;
      const targetH = contentBounds.height + pad * 2;
      const minZ = infiniteCanvas ? MIN_ZOOM_SKETCH : MIN_ZOOM_SHEET;
      const maxAutoZoom = infiniteCanvas ? 2.2 : 2.5;
      const zoom = clamp(Math.min(availW / targetW, availH / targetH), minZ, maxAutoZoom);
      const cx = contentBounds.x + contentBounds.width / 2;
      const cy = contentBounds.y + contentBounds.height / 2;
      return {
        zoom,
        panX: vw / 2 - cx * zoom,
        panY: vh / 2 - cy * zoom,
      };
    },
    [computeFitPageTransform, contentBounds, infiniteCanvas, page.height, page.width],
  );

  // Measure viewport
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setViewport({ w: Math.round(rect.width), h: Math.round(rect.height) });

    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) {
        setViewport({ w: Math.round(r.width), h: Math.round(r.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Initial / page-change framing
  const initializedPageIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (viewport.w <= 0 || viewport.h <= 0) return;
    if (initializedPageIdRef.current === page.pageId) return;
    initializedPageIdRef.current = page.pageId;

    const nextMode = infiniteCanvas ? "content" : "page";
    const nextTransform = infiniteCanvas
      ? computeFitContentTransform(viewport.w, viewport.h)
      : computeFitPageTransform(viewport.w, viewport.h);
    setFitMode(nextMode);
    setTransform(nextTransform);
  }, [
    computeFitContentTransform,
    computeFitPageTransform,
    infiniteCanvas,
    page.pageId,
    viewport.h,
    viewport.w,
  ]);

  // Report zoom percentage upstream
  const baseScale = useMemo(() => {
    if (infiniteCanvas || viewport.w <= 0 || viewport.h <= 0) return 1;
    return computeFitPageTransform(viewport.w, viewport.h).zoom;
  }, [computeFitPageTransform, infiniteCanvas, viewport.h, viewport.w]);

  useEffect(() => {
    const pct = Math.round((transform.zoom / Math.max(0.01, baseScale)) * 100);
    onZoomChange?.(pct, fitMode);
  }, [baseScale, fitMode, onZoomChange, transform.zoom]);

  // Load page images
  useEffect(() => {
    let active = true;
    const objectUrls: string[] = [];
    const assetPaths = new Set<string>();

    for (const el of page.layers.content) {
      if (el.type === "image" && el.data.assetPath) {
        assetPaths.add(el.data.assetPath);
      }
    }

    setImageMap(new Map());
    setFailedAssets(new Set());

    if (assetPaths.size > 0) {
      for (const assetPath of assetPaths) {
        dataSource
          .getAsset(notebookId, assetPath)
          .then(async (blob) => {
            const url = URL.createObjectURL(blob);
            objectUrls.push(url);
            const img = new Image();
            img.decoding = "async";
            img.src = url;
            await img.decode();
            if (!active) return;
            setImageMap((prev) => {
              const next = new Map(prev);
              next.set(assetPath, img);
              return next;
            });
          })
          .catch(() => {
            if (!active) return;
            setFailedAssets((prev) => {
              const next = new Set(prev);
              next.add(assetPath);
              return next;
            });
          });
      }
    }

    return () => {
      active = false;
      for (const u of objectUrls) URL.revokeObjectURL(u);
    };
  }, [dataSource, notebookId, page]);

  // Load PDF background or sharp PDF source rasters on high zoom
  useEffect(() => {
    let active = true;
    const pdfAsset = page.layers.background.pdfAsset;
    if (pdfAsset) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      renderPdfPageToCanvas({
        cacheKey: `bg:${notebookId}:${pdfAsset}`,
        getBuffer: () => dataSource.getAsset(notebookId, pdfAsset).then((b) => b.arrayBuffer()),
        pageIndexZeroBased: page.layers.background.pdfPage,
        targetWidthPx: page.width * transform.zoom * dpr,
      })
        .then((canvas) => {
          if (active) setBgPdfCanvas(canvas);
        })
        .catch(() => {
          if (active) setBgPdfCanvas(null);
        });
    } else {
      setBgPdfCanvas(null);
    }

    // Sharp zoom for imported PDF page images via sources/<importId>.pdf
    if (pdfSources && pdfSources.length > 0 && dataSource.getPdfSource && transform.zoom > 1.35) {
      const timer = window.setTimeout(() => {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        for (const el of page.layers.content) {
          if (el.type !== "image") continue;
          const assetKey = el.data.assetPath;
          const strippedKey = assetKey.replace(/^images\//, "");
          for (const srcIdx of pdfSources) {
            const pageNum = srcIdx.pages[assetKey] ?? srcIdx.pages[strippedKey];
            if (pageNum === undefined) continue;
            renderPdfPageToCanvas({
              cacheKey: `sharp:${notebookId}:${srcIdx.pdf}`,
              getBuffer: () => dataSource.getPdfSource!(notebookId, srcIdx.pdf),
              pageIndexZeroBased: pageNum,
              targetWidthPx: el.data.width * transform.zoom * dpr,
            })
              .then((sharpCanvas) => {
                if (!active) return;
                setImageMap((prev) => {
                  const next = new Map(prev);
                  next.set(assetKey, sharpCanvas);
                  return next;
                });
              })
              .catch(() => {
                // Keep PNG fallback
              });
          }
        }
      }, 140);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }

    return () => {
      active = false;
    };
  }, [dataSource, notebookId, page, pdfSources, transform.zoom]);

  // Paint Canvas 2D
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewport.w <= 0 || viewport.h <= 0) return;

    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const targetW = Math.max(1, Math.round(viewport.w * dpr));
    const targetH = Math.max(1, Math.round(viewport.h * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    paintPageToCanvas(ctx, {
      page,
      viewportWidth: viewport.w,
      viewportHeight: viewport.h,
      dpr,
      zoom: transform.zoom,
      panX: transform.panX,
      panY: transform.panY,
      infiniteCanvas,
      previewStrokes: false,
      imageMap,
      failedAssets,
      backgroundPdfCanvas: bgPdfCanvas,
      skipMathOnCanvas: true,
      searchHighlights,
      activeHighlightIndex,
    });
  }, [
    activeHighlightIndex,
    bgPdfCanvas,
    failedAssets,
    imageMap,
    infiniteCanvas,
    page,
    searchHighlights,
    transform.panX,
    transform.panY,
    transform.zoom,
    viewport.h,
    viewport.w,
  ]);

  const zoomAtScreenPoint = useCallback(
    (nextZoom: number, screenX: number, screenY: number) => {
      const minZ = infiniteCanvas ? MIN_ZOOM_SKETCH : MIN_ZOOM_SHEET;
      const cur = transformRef.current;
      const clamped = clamp(nextZoom, minZ, MAX_ZOOM);
      const pageX = (screenX - cur.panX) / cur.zoom;
      const pageY = (screenY - cur.panY) / cur.zoom;
      setFitMode("custom");
      setTransform({
        zoom: clamped,
        panX: screenX - pageX * clamped,
        panY: screenY - pageY * clamped,
      });
    },
    [infiniteCanvas],
  );

  // Wheel / trackpad zoom & pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      // Trackpad pinch (ctrlKey) or mouse wheel zooms; shift+wheel or 2-axis trackpad pans when not ctrlKey
      if (e.ctrlKey || Math.abs(e.deltaX) === 0) {
        const factor = e.ctrlKey
          ? Math.exp(-e.deltaY * 0.01)
          : e.deltaY > 0
            ? 0.9
            : 1.11;
        zoomAtScreenPoint(transformRef.current.zoom * factor, sx, sy);
      } else {
        setFitMode("custom");
        setTransform((prev) => ({
          ...prev,
          panX: prev.panX - e.deltaX,
          panY: prev.panY - e.deltaY,
        }));
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAtScreenPoint]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    // Allow text selection inside selectable text runs or clickable links
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-selectable-text='true'], a")) {
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    activePointersRef.current.set(e.pointerId, { x, y });

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      pinchStateRef.current = {
        dist,
        midX,
        midY,
        startTransform: transformRef.current,
      };
      dragOriginRef.current = null;
    } else if (activePointersRef.current.size === 1) {
      dragOriginRef.current = { pointerId: e.pointerId, lastX: x, lastY: y };
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    activePointersRef.current.set(e.pointerId, { x, y });

    if (activePointersRef.current.size === 2 && pinchStateRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const { dist: startDist, midX: startMidX, midY: startMidY, startTransform } =
        pinchStateRef.current;

      const minZ = infiniteCanvas ? MIN_ZOOM_SKETCH : MIN_ZOOM_SHEET;
      const nextZoom = clamp(startTransform.zoom * (dist / startDist), minZ, MAX_ZOOM);
      const pageX = (startMidX - startTransform.panX) / startTransform.zoom;
      const pageY = (startMidY - startTransform.panY) / startTransform.zoom;

      setFitMode("custom");
      setTransform({
        zoom: nextZoom,
        panX: midX - pageX * nextZoom,
        panY: midY - pageY * nextZoom,
      });
      return;
    }

    const drag = dragOriginRef.current;
    if (drag && drag.pointerId === e.pointerId) {
      const dx = x - drag.lastX;
      const dy = y - drag.lastY;
      drag.lastX = x;
      drag.lastY = y;
      setFitMode("custom");
      setTransform((prev) => ({
        ...prev,
        panX: prev.panX + dx,
        panY: prev.panY + dy,
      }));
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (activePointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      dragOriginRef.current = null;
      setIsDragging(false);
    }
  };

  // Expose imperative actions
  useImperativeHandle(
    ref,
    () => ({
      zoomIn() {
        zoomAtScreenPoint(transformRef.current.zoom * 1.25, viewport.w / 2, viewport.h / 2);
      },
      zoomOut() {
        zoomAtScreenPoint(transformRef.current.zoom / 1.25, viewport.w / 2, viewport.h / 2);
      },
      fitPage() {
        setFitMode("page");
        setTransform(computeFitPageTransform(viewport.w, viewport.h));
      },
      fitContent() {
        setFitMode("content");
        setTransform(computeFitContentTransform(viewport.w, viewport.h));
      },
      focusRect(rect: RectBox) {
        if (viewport.w <= 0 || viewport.h <= 0) return;
        const cx = rect.x + rect.width / 2;
        const cy = rect.y + rect.height / 2;
        const targetZoom = Math.max(transformRef.current.zoom, baseScale * 1.25);
        setFitMode("custom");
        setTransform({
          zoom: targetZoom,
          panX: viewport.w / 2 - cx * targetZoom,
          panY: viewport.h / 2 - cy * targetZoom,
        });
      },
      exportPng(fileName: string) {
        const exportBounds =
          infiniteCanvas && contentBounds
            ? {
                x: Math.max(0, contentBounds.x - 40),
                y: Math.max(0, contentBounds.y - 40),
                width: contentBounds.width + 80,
                height: contentBounds.height + 80,
              }
            : { x: 0, y: 0, width: page.width, height: page.height };

        const scale = 2;
        const offscreen = document.createElement("canvas");
        offscreen.width = Math.max(1, Math.round(exportBounds.width * scale));
        offscreen.height = Math.max(1, Math.round(exportBounds.height * scale));
        const ctx = offscreen.getContext("2d");
        if (!ctx) return;

        paintPageToCanvas(ctx, {
          page,
          viewportWidth: exportBounds.width,
          viewportHeight: exportBounds.height,
          dpr: scale,
          zoom: 1,
          panX: -exportBounds.x,
          panY: -exportBounds.y,
          infiniteCanvas,
          previewStrokes: false,
          imageMap,
          failedAssets,
          backgroundPdfCanvas: bgPdfCanvas,
          skipMathOnCanvas: false,
        });

        offscreen.toBlob((blob) => {
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = fileName;
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        }, "image/png");
      },
    }),
    [
       baseScale,
      bgPdfCanvas,
      computeFitContentTransform,
      computeFitPageTransform,
      contentBounds,
      failedAssets,
      imageMap,
      infiniteCanvas,
      page,
      viewport.h,
      viewport.w,
      zoomAtScreenPoint,
    ],
  );

  // Check if content has panned completely out of view (for "返回內容" pill)
  const isContentOffscreen = useMemo(() => {
    const target = contentBounds ?? { x: 0, y: 0, width: page.width, height: page.height };
    if (viewport.w <= 0 || viewport.h <= 0) return false;
    const left = target.x * transform.zoom + transform.panX;
    const right = (target.x + target.width) * transform.zoom + transform.panX;
    const top = target.y * transform.zoom + transform.panY;
    const bottom = (target.y + target.height) * transform.zoom + transform.panY;
    const margin = 48;
    return (
      right < margin ||
      left > viewport.w - margin ||
      bottom < margin ||
      top > viewport.h - margin
    );
  }, [contentBounds, page.height, page.width, transform.panX, transform.panY, transform.zoom, viewport.h, viewport.w]);

  const mathElements = useMemo(
    () =>
      page.layers.content.filter((el): el is MathElement => el.type === "math"),
    [page.layers.content],
  );

  const linkTargets = useMemo(() => {
    const links: Array<{ id: string; href: string; x: number; y: number; width: number; height: number }> = [];
    const textEls = page.layers.content.filter((el): el is TextElement => el.type === "text");
    for (const el of textEls) {
      URL_EXTRACT_RE.lastIndex = 0;
      const m = URL_EXTRACT_RE.exec(el.data.content);
      if (m) {
        const rawUrl = m[0];
        const href = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        links.push({
          id: el.id,
          href,
          x: el.data.x,
          y: el.data.y,
          width: el.data.width,
          height: Math.max(el.data.height, el.data.fontSize * 1.4),
        });
      }
    }
    return links;
  }, [page.layers.content]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{ touchAction: "none" }}
      className={`relative h-full w-full overflow-hidden ${
        infiniteCanvas ? "bg-white" : "bg-[#F5F5F5]"
      } ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
    >
      <canvas ref={canvasRef} className="block h-full w-full select-none" />

      {/* Synchronized Page-Space Overlay for KaTeX Math, PDF Text Selection & Links */}
      <div
        className="pointer-events-none absolute top-0 left-0 origin-top-left"
        style={{
          width: page.width,
          height: page.height,
          transform: `translate3d(${transform.panX}px, ${transform.panY}px, 0) scale(${transform.zoom})`,
        }}
      >
        {/* KaTeX Rendered Equations */}
        {mathElements.map((m) => (
          <MathOverlayItem key={m.id} element={m} />
        ))}

        {/* Selectable PDF Text Layer */}
        {page.pdfTextLayer?.runs.map((run, idx) => (
          <span
            key={idx}
            data-selectable-text="true"
            className="pointer-events-auto absolute cursor-text leading-none whitespace-pre text-transparent selection:bg-[#181818]/18 selection:text-transparent"
            style={{
              left: run.x,
              top: run.y,
              width: run.width,
              height: run.height,
              fontSize: Math.max(6, run.height * 0.88),
            }}
          >
            {run.text}
          </span>
        ))}

        {/* Clickable Links in Text Elements */}
        {linkTargets.map((lnk) => (
          <a
            key={lnk.id}
            href={lnk.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`開啟連結 ${lnk.href}`}
            className="pointer-events-auto absolute cursor-pointer rounded-[4px] hover:bg-[#1565C0]/8"
            style={{
              left: lnk.x,
              top: lnk.y,
              width: lnk.width,
              height: lnk.height,
            }}
          />
        ))}
      </div>

      {/* Back to Content Pill (matches AbelNotes back_to_content_pill.dart) */}
      {isContentOffscreen && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            if (infiniteCanvas) {
              setFitMode("content");
              setTransform(computeFitContentTransform(viewport.w, viewport.h));
            } else {
              setFitMode("page");
              setTransform(computeFitPageTransform(viewport.w, viewport.h));
            }
          }}
          className="absolute bottom-6 left-1/2 z-20 -translate-x-1/2 rounded-[24px] bg-[#181818] px-5 py-2.5 text-[14px] font-medium text-white transition-opacity hover:opacity-90"
        >
          返回內容
        </button>
      )}
    </div>
  );
});

function MathOverlayItem({ element }: { element: MathElement }) {
  const { x, y, width, height, latex, displayMode, color, fontSize } = element.data;
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode,
        throwOnError: false,
        strict: "ignore",
      });
    } catch {
      return "";
    }
  }, [displayMode, latex]);

  return (
    <div
      data-selectable-text="true"
      className="pointer-events-auto absolute flex items-center select-text"
      style={{
        left: x,
        top: y,
        minWidth: width,
        minHeight: height,
        color: argbToCss(color),
        fontSize,
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
