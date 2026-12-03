import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

interface PdfDocLike {
  numPages: number;
  getPage(pageNumber: number): Promise<{
    getViewport(params: { scale: number }): { width: number; height: number };
    render(params: {
      canvasContext: CanvasRenderingContext2D;
      viewport: { width: number; height: number };
      canvas: HTMLCanvasElement;
    }): { promise: Promise<void> };
  }>;
}

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

async function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((mod) => {
      if (mod.GlobalWorkerOptions && !mod.GlobalWorkerOptions.workerSrc) {
        mod.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      }
      return mod;
    });
  }
  return pdfjsPromise;
}

const docCache = new Map<string, Promise<PdfDocLike>>();
const pageCanvasCache = new Map<string, HTMLCanvasElement>();

/**
 * Renders a 0-based or 1-based page from a PDF ArrayBuffer onto an offscreen canvas.
 */
export async function renderPdfPageToCanvas(options: {
  cacheKey: string;
  getBuffer: () => Promise<ArrayBuffer>;
  /** 0-based page index (matches BackgroundLayer.pdfPage & sources/*.json) */
  pageIndexZeroBased: number;
  targetWidthPx: number;
}): Promise<HTMLCanvasElement> {
  const { cacheKey, getBuffer, pageIndexZeroBased, targetWidthPx } = options;
  const clampedTargetW = Math.max(256, Math.min(3200, Math.ceil(targetWidthPx / 256) * 256));
  const rasterKey = `${cacheKey}#p${pageIndexZeroBased}@w${clampedTargetW}`;
  const existing = pageCanvasCache.get(rasterKey);
  if (existing) return existing;

  let docTask = docCache.get(cacheKey);
  if (!docTask) {
    docTask = (async () => {
      const [pdfjs, buffer] = await Promise.all([loadPdfJs(), getBuffer()]);
      const copy = buffer.slice(0);
      const loadingTask = pdfjs.getDocument({ data: new Uint8Array(copy) });
      return (await loadingTask.promise) as unknown as PdfDocLike;
    })();
    docCache.set(cacheKey, docTask);
  }

  const doc = await docTask;
  const oneBased = Math.max(1, Math.min(doc.numPages, pageIndexZeroBased + 1));
  const pdfPage = await doc.getPage(oneBased);
  const baseViewport = pdfPage.getViewport({ scale: 1 });
  const scale = clampedTargetW / Math.max(1, baseViewport.width);
  const viewport = pdfPage.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to get 2D context for PDF page");

  await pdfPage.render({ canvasContext: ctx, viewport, canvas }).promise;

  // Keep cache bounded to 36 pages
  if (pageCanvasCache.size >= 36) {
    const oldestKey = pageCanvasCache.keys().next().value;
    if (oldestKey) pageCanvasCache.delete(oldestKey);
  }
  pageCanvasCache.set(rasterKey, canvas);
  return canvas;
}
