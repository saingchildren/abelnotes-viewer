import {
  encodeBinaryPageBytes,
  decodePageBytes,
  type AbelNoteDocumentBundle,
  type AbelNotesDataSource,
  type AbelNotesLibraryCatalog,
  type NotebookMetadata,
  type PageData,
  type StrokePoint,
} from "../lib";

function makeSineWavePoints(
  x0: number,
  y0: number,
  length: number,
  amp: number,
  count: number,
): StrokePoint[] {
  const pts: StrokePoint[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const angle = t * Math.PI * 3;
    pts.push({
      x: x0 + t * length,
      y: y0 + Math.sin(angle) * amp,
      pressure: 0.25 + 0.65 * Math.sin(t * Math.PI),
      tilt: 0.1,
      timestamp: i * 12,
    });
  }
  return pts;
}

function createSampleSvgBlob(): Blob {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
    <rect width="320" height="200" rx="12" fill="#F4F4F5"/>
    <circle cx="96" cy="100" r="44" fill="none" stroke="#181818" stroke-width="2.5"/>
    <path d="M 52 100 L 140 100 M 96 56 L 96 144" stroke="#6A6A6A" stroke-width="1.2" stroke-dasharray="4 4"/>
    <path d="M 168 140 Q 210 50 268 120" fill="none" stroke="#2563EB" stroke-width="3" stroke-linecap="round"/>
    <text x="172" y="166" font-family="sans-serif" font-size="13" fill="#181818">Embedded Raster Asset</text>
  </svg>`;
  return new Blob([svg], { type: "image/svg+xml" });
}

const DEMO_NOTEBOOKS: NotebookMetadata[] = [
  {
    id: "demo-sketch-arch",
    title: "系統架構白板速寫",
    formatVersion: 1,
    createdAt: "2026-11-28T09:00:00Z",
    modifiedAt: "2026-12-01T18:20:00Z",
    coverStyle: "default",
    coverColor: 0xff263238,
    paperType: "infinite",
    paperColor: 0xffffffff,
    pageCount: 1,
    tags: ["architecture", "sketch"],
    chapters: [],
    author: "Abel",
    description: null,
  },
  {
    id: "demo-physics-cornell",
    title: "熱力學與電磁學筆記",
    formatVersion: 1,
    createdAt: "2026-11-10T10:00:00Z",
    modifiedAt: "2026-12-01T14:30:00Z",
    coverStyle: "pinstripe",
    coverColor: 0xff1e3a5f,
    paperType: "cornell",
    paperColor: 0xffffffff,
    pageCount: 3,
    tags: ["physics", "latex", "circuit"],
    chapters: [
      { id: "ch-1", title: "第一章：高斯定律與積分", pageIds: ["phys-p1", "phys-p2"] },
      { id: "ch-2", title: "第二章：RC 電路分析", pageIds: ["phys-p3"] },
    ],
    author: "Abel",
    description: "Cornell 筆記、LaTeX 數學公式、電路技術線與 ABPG 二進位頁測試",
  },
  {
    id: "demo-calligraphy-music",
    title: "書法筆觸與樂譜手稿",
    formatVersion: 1,
    createdAt: "2026-10-18T08:30:00Z",
    modifiedAt: "2026-11-25T20:15:00Z",
    coverStyle: "label",
    coverColor: 0xff3f4e4f,
    paperType: "music",
    paperColor: 0xfffffdf8,
    pageCount: 2,
    tags: ["calligraphy", "music", "isometric"],
    chapters: [],
    author: "Abel",
    description: null,
  },
  {
    id: "demo-pdf-annotation",
    title: "論文重點批註與文字選取",
    formatVersion: 1,
    createdAt: "2026-11-02T13:00:00Z",
    modifiedAt: "2026-11-20T11:45:00Z",
    coverStyle: "two_tone",
    coverColor: 0xff5c4033,
    paperType: "lined",
    paperColor: 0xffffffff,
    pageCount: 1,
    tags: ["pdf", "annotation"],
    chapters: [],
    author: "Abel",
    description: null,
  },
];

function buildDemoPages(): Map<string, PageData[]> {
  const map = new Map<string, PageData[]>();

  // 1. Infinite Sketch (6000x6000)
  map.set("demo-sketch-arch", [
    {
      pageId: "sketch-p1",
      pageNumber: 1,
      width: 6000,
      height: 6000,
      layers: {
        background: {
          type: "dotted",
          color: 0xffffffff,
          lineSpacing: 30,
          lineColor: 0xffcbd5e1,
          pdfAsset: null,
          pdfPage: 0,
        },
        content: [
          {
            type: "shape",
            id: "sk-box-1",
            zIndex: 1,
            data: {
              shapeType: "rectangle",
              x1: 2680,
              y1: 2820,
              x2: 2900,
              y2: 2920,
              strokeColor: 0xff181818,
              strokeWidth: 2.2,
              isHighlighter: false,
              fillColor: 0x183b82f6,
              rotation: 0,
              vertices: [],
            },
          },
          {
            type: "text",
            id: "sk-txt-1",
            zIndex: 2,
            data: {
              x: 2704,
              y: 2852,
              width: 180,
              height: 36,
              content: "AbelNotes Loose Store",
              fontFamily: "sans-serif",
              fontSize: 17,
              color: 0xff181818,
              bold: true,
              italic: false,
              alignment: "center",
              spans: [],
            },
          },
          {
            type: "shape",
            id: "sk-arrow-1",
            zIndex: 3,
            data: {
              shapeType: "arrow",
              x1: 2910,
              y1: 2870,
              x2: 3050,
              y2: 2870,
              strokeColor: 0xff181818,
              strokeWidth: 2.2,
              isHighlighter: false,
              fillColor: null,
              rotation: 0,
              vertices: [],
            },
          },
          {
            type: "shape",
            id: "sk-box-2",
            zIndex: 4,
            data: {
              shapeType: "rhombus",
              x1: 3060,
              y1: 2805,
              x2: 3280,
              y2: 2935,
              strokeColor: 0xff1d4ed8,
              strokeWidth: 2.2,
              isHighlighter: false,
              fillColor: 0x1660a5fa,
              rotation: 0,
              vertices: [],
            },
          },
          {
            type: "text",
            id: "sk-txt-2",
            zIndex: 5,
            data: {
              x: 3100,
              y: 2856,
              width: 140,
              height: 32,
              content: "Canvas Engine",
              fontFamily: "sans-serif",
              fontSize: 15,
              color: 0xff1e3a8a,
              bold: true,
              italic: false,
              alignment: "center",
              spans: [],
            },
          },
          {
            type: "stroke",
            id: "sk-wave",
            zIndex: 6,
            data: {
              points: makeSineWavePoints(2700, 2990, 560, 26, 72),
              toolType: "pen",
              color: 0xff181818,
              baseWidth: 2.4,
              isHighlighter: false,
              opacity: 1,
              timestamp: null,
            },
          },
          {
            type: "stroke",
            id: "sk-hl",
            zIndex: 0,
            data: {
              points: [
                { x: 2695, y: 2870, pressure: 0.5, tilt: 0, timestamp: 0 },
                { x: 2885, y: 2870, pressure: 0.5, tilt: 0, timestamp: 20 },
              ],
              toolType: "highlighter",
              color: 0xffffeb3b,
              baseWidth: 22,
              isHighlighter: true,
              opacity: 1,
              timestamp: null,
            },
          },
        ],
      },
      assetReferences: [],
      createdAt: "2026-11-28T09:00:00Z",
      modifiedAt: "2026-12-01T18:20:00Z",
      pdfTextLayer: null,
    },
  ]);

  // 2. Physics Cornell + ABPG Binary Roundtripped Page + Circuit Technical Page
  const physPage1Raw: PageData = {
    pageId: "phys-p1",
    pageNumber: 1,
    width: 595,
    height: 842,
    layers: {
      background: {
        type: "cornell",
        color: 0xffffffff,
        lineSpacing: 28,
        lineColor: 0xffd4d4d8,
        pdfAsset: null,
        pdfPage: 0,
      },
      content: [
        {
          type: "text",
          id: "ph-title",
          zIndex: 1,
          data: {
            x: 24,
            y: 14,
            width: 520,
            height: 30,
            content: "Chapter 1: 高斯積分與馬克士威方程組",
            fontFamily: "sans-serif",
            fontSize: 20,
            color: 0xff181818,
            bold: true,
            italic: false,
            alignment: "left",
            spans: [
              {
                text: "Chapter 1: ",
                bold: true,
                italic: false,
                underline: false,
                strikethrough: false,
                color: 0xff2563eb,
                fontSize: 20,
                fontFamily: null,
              },
              {
                text: "高斯積分與馬克士威方程組",
                bold: true,
                italic: false,
                underline: false,
                strikethrough: false,
                color: 0xff181818,
                fontSize: 20,
                fontFamily: null,
              },
            ],
          },
        },
        {
          type: "math",
          id: "ph-math-1",
          zIndex: 2,
          data: {
            x: 150,
            y: 92,
            width: 360,
            height: 56,
            latex: "\\int_{-\\infty}^{\\infty} e^{-\\alpha x^2}\\,dx = \\sqrt{\\frac{\\pi}{\\alpha}}",
            displayMode: true,
            color: 0xff181818,
            fontSize: 22,
          },
        },
        {
          type: "math",
          id: "ph-math-2",
          zIndex: 3,
          data: {
            x: 150,
            y: 184,
            width: 360,
            height: 54,
            latex: "\\nabla \\cdot \\mathbf{E} = \\frac{\\rho}{\\varepsilon_0}, \\quad \\nabla \\times \\mathbf{B} = \\mu_0 \\mathbf{J} + \\mu_0 \\varepsilon_0 \\frac{\\partial \\mathbf{E}}{\\partial t}",
            displayMode: true,
            color: 0xff1e3a8a,
            fontSize: 18,
          },
        },
        {
          type: "shape",
          id: "ph-xy",
          zIndex: 4,
          data: {
            shapeType: "xy_plane",
            x1: 160,
            y1: 280,
            x2: 500,
            y2: 470,
            strokeColor: 0xff3f3f46,
            strokeWidth: 1.8,
            isHighlighter: false,
            fillColor: null,
            rotation: 0,
            vertices: [],
          },
        },
        {
          type: "stroke",
          id: "ph-curve",
          zIndex: 5,
          data: {
            points: makeSineWavePoints(175, 380, 300, 52, 64),
            toolType: "pen",
            color: 0xffdc2626,
            baseWidth: 2.2,
            isHighlighter: false,
            opacity: 1,
            timestamp: null,
          },
        },
        {
          type: "image",
          id: "ph-img",
          zIndex: 6,
          data: {
            x: 160,
            y: 510,
            width: 260,
            height: 162,
            assetPath: "images/sample_diagram.svg",
            rotation: -0.04,
            opacity: 0.96,
            locked: false,
            flipHorizontal: false,
            comment: null,
            pdfWidthPt: null,
            pdfHeightPt: null,
          },
        },
        {
          type: "text",
          id: "ph-summary",
          zIndex: 7,
          data: {
            x: 24,
            y: 724,
            width: 540,
            height: 80,
            content: "摘要：對稱性決定高斯面的選取。參考講義 https://abelnotes.app",
            fontFamily: "sans-serif",
            fontSize: 14,
            color: 0xff3f3f46,
            bold: false,
            italic: false,
            alignment: "left",
            spans: [],
          },
        },
      ],
    },
    assetReferences: ["images/sample_diagram.svg"],
    createdAt: "2026-11-10T10:00:00Z",
    modifiedAt: "2026-12-01T14:30:00Z",
    pdfTextLayer: null,
  };

  // Encode & decode through ABPG binary v1 codec so binary format is continuously verified in live UI
  const physPage1 = decodePageBytes(encodeBinaryPageBytes(physPage1Raw));

  const physPage2: PageData = {
    pageId: "phys-p2",
    pageNumber: 2,
    width: 595,
    height: 842,
    layers: {
      background: {
        type: "grid",
        color: 0xffffffff,
        lineSpacing: 25,
        lineColor: 0xffe4e4e7,
        pdfAsset: null,
        pdfPage: 0,
      },
      content: [
        {
          type: "shape",
          id: "sh-tri-cardinal",
          zIndex: 1,
          data: {
            shapeType: "triangle",
            x1: 80,
            y1: 90,
            x2: 230,
            y2: 230,
            strokeColor: 0xff181818,
            strokeWidth: 2.2,
            isHighlighter: false,
            fillColor: 0x22fde047,
            rotation: Math.PI / 2,
            vertices: [],
          },
        },
        {
          type: "shape",
          id: "sh-tri-oblique",
          zIndex: 2,
          data: {
            shapeType: "triangle",
            x1: 280,
            y1: 90,
            x2: 490,
            y2: 240,
            strokeColor: 0xff2563eb,
            strokeWidth: 2.2,
            isHighlighter: false,
            fillColor: 0x1f93c5fd,
            rotation: 0,
            vertices: [340, 88, 285, 232, 495, 210],
          },
        },
        {
          type: "shape",
          id: "sh-circle",
          zIndex: 3,
          data: {
            shapeType: "circle",
            x1: 120,
            y1: 310,
            x2: 280,
            y2: 470,
            strokeColor: 0xff059669,
            strokeWidth: 2.4,
            isHighlighter: false,
            fillColor: 0x1f6ee7b7,
            rotation: 0,
            vertices: [],
          },
        },
        {
          type: "stroke",
          id: "brush-demo",
          zIndex: 4,
          data: {
            points: makeSineWavePoints(100, 580, 390, 36, 56),
            toolType: "brush",
            color: 0xff0284c7,
            baseWidth: 6.5,
            isHighlighter: false,
            opacity: 0.85,
            timestamp: null,
          },
        },
      ],
    },
    assetReferences: [],
    createdAt: "2026-11-10T10:00:00Z",
    modifiedAt: "2026-12-01T14:30:00Z",
    pdfTextLayer: null,
  };

  const physPage3: PageData = {
    pageId: "phys-p3",
    pageNumber: 3,
    width: 595,
    height: 842,
    layers: {
      background: {
        type: "dotted",
        color: 0xffffffff,
        lineSpacing: 25,
        lineColor: 0xffd4d4d8,
        pdfAsset: null,
        pdfPage: 0,
      },
      content: [
        {
          type: "text",
          id: "ckt-label",
          zIndex: 1,
          data: {
            x: 80,
            y: 60,
            width: 420,
            height: 28,
            content: "RC 低通濾波器（Technical Circuit Strokes）",
            fontFamily: "monospace",
            fontSize: 16,
            color: 0xff181818,
            bold: true,
            italic: false,
            alignment: "left",
            spans: [],
          },
        },
        {
          type: "stroke",
          id: "ckt-wire-1",
          zIndex: 2,
          data: {
            points: [
              { x: 100, y: 180, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 190, y: 180, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 200, y: 166, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 216, y: 194, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 232, y: 166, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 248, y: 194, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 258, y: 180, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 420, y: 180, pressure: 0.5, tilt: 0, timestamp: 0 },
            ],
            toolType: "technical",
            color: 0xff181818,
            baseWidth: 2.0,
            isHighlighter: false,
            opacity: 1,
            timestamp: null,
          },
        },
        {
          type: "stroke",
          id: "ckt-cap",
          zIndex: 3,
          data: {
            points: [
              { x: 340, y: 180, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 340, y: 240, pressure: 0.5, tilt: 0, timestamp: 0 },
            ],
            toolType: "technical",
            color: 0xff181818,
            baseWidth: 2.0,
            isHighlighter: false,
            opacity: 1,
            timestamp: null,
          },
        },
        {
          type: "stroke",
          id: "ckt-cap-plate1",
          zIndex: 4,
          data: {
            points: [
              { x: 316, y: 240, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 364, y: 240, pressure: 0.5, tilt: 0, timestamp: 0 },
            ],
            toolType: "technical_body",
            color: 0xff181818,
            baseWidth: 2.8,
            isHighlighter: false,
            opacity: 1,
            timestamp: null,
          },
        },
        {
          type: "stroke",
          id: "ckt-cap-plate2",
          zIndex: 5,
          data: {
            points: [
              { x: 316, y: 254, pressure: 0.5, tilt: 0, timestamp: 0 },
              { x: 364, y: 254, pressure: 0.5, tilt: 0, timestamp: 0 },
            ],
            toolType: "technical_body",
            color: 0xff181818,
            baseWidth: 2.8,
            isHighlighter: false,
            opacity: 1,
            timestamp: null,
          },
        },
        {
          type: "math",
          id: "ckt-math",
          zIndex: 6,
          data: {
            x: 140,
            y: 320,
            width: 280,
            height: 52,
            latex: "H(j\\omega) = \\frac{1}{1 + j\\omega R C}",
            displayMode: true,
            color: 0xff181818,
            fontSize: 22,
          },
        },
      ],
    },
    assetReferences: [],
    createdAt: "2026-11-10T10:00:00Z",
    modifiedAt: "2026-12-01T14:30:00Z",
    pdfTextLayer: null,
  };

  map.set("demo-physics-cornell", [physPage1, physPage2, physPage3]);

  // 3. Calligraphy & Music / Isometric
  map.set("demo-calligraphy-music", [
    {
      pageId: "mus-p1",
      pageNumber: 1,
      width: 595,
      height: 842,
      layers: {
        background: {
          type: "music",
          color: 0xfffffdf8,
          lineSpacing: 8,
          lineColor: 0xffa8a29e,
          pdfAsset: null,
          pdfPage: 0,
        },
        content: [
          {
            type: "stroke",
            id: "callig-1",
            zIndex: 1,
            data: {
              points: makeSineWavePoints(70, 180, 440, 28, 84),
              toolType: "calligraphy",
              color: 0xff1c1917,
              baseWidth: 4.5,
              isHighlighter: false,
              opacity: 1,
              timestamp: null,
            },
          },
        ],
      },
      assetReferences: [],
      createdAt: "2026-10-18T08:30:00Z",
      modifiedAt: "2026-11-25T20:15:00Z",
      pdfTextLayer: null,
    },
    {
      pageId: "mus-p2",
      pageNumber: 2,
      width: 595,
      height: 842,
      layers: {
        background: {
          type: "isometric",
          color: 0xffffffff,
          lineSpacing: 30,
          lineColor: 0xffe5e7eb,
          pdfAsset: null,
          pdfPage: 0,
        },
        content: [
          {
            type: "stroke",
            id: "iso-ballpoint",
            zIndex: 1,
            data: {
              points: makeSineWavePoints(90, 260, 400, 48, 60),
              toolType: "ballpoint",
              color: 0xff181818,
              baseWidth: 2.0,
              isHighlighter: false,
              opacity: 1,
              timestamp: null,
            },
          },
        ],
      },
      assetReferences: [],
      createdAt: "2026-10-18T08:30:00Z",
      modifiedAt: "2026-11-25T20:15:00Z",
      pdfTextLayer: null,
    },
  ]);

  // 4. Selectable PdfTextLayer + Highlighter Annotation
  map.set("demo-pdf-annotation", [
    {
      pageId: "pdf-p1",
      pageNumber: 1,
      width: 595,
      height: 842,
      layers: {
        background: {
          type: "blank",
          color: 0xffffffff,
          lineSpacing: 25,
          lineColor: 0xffe5e5e5,
          pdfAsset: null,
          pdfPage: 0,
        },
        content: [
          {
            type: "stroke",
            id: "pdf-hl-1",
            zIndex: 0,
            data: {
              points: [
                { x: 68, y: 132, pressure: 0.5, tilt: 0, timestamp: 0 },
                { x: 420, y: 132, pressure: 0.5, tilt: 0, timestamp: 16 },
              ],
              toolType: "highlighter",
              color: 0xffffeb3b,
              baseWidth: 20,
              isHighlighter: true,
              opacity: 1,
              timestamp: null,
            },
          },
          {
            type: "text",
            id: "pdf-sim-body",
            zIndex: 1,
            data: {
              x: 72,
              y: 120,
              width: 450,
              height: 120,
              content:
                "Offline-first synchronization uses element-level three-way merge.\n使用者可直接選取並複製匯入之 PDF 文字層內容，也能透過右上角搜尋框快速定位關鍵字。",
              fontFamily: "serif",
              fontSize: 16,
              color: 0xff181818,
              bold: false,
              italic: false,
              alignment: "left",
              spans: [],
            },
          },
        ],
      },
      assetReferences: [],
      createdAt: "2026-11-02T13:00:00Z",
      modifiedAt: "2026-11-20T11:45:00Z",
      pdfTextLayer: {
        sourceAssetPath: "images/pdf_page_1.png",
        source: "embedded",
        confidence: null,
        runs: [
          {
            text: "Offline-first synchronization uses element-level three-way merge.",
            x: 72,
            y: 120,
            width: 440,
            height: 20,
            chars: [],
          },
        ],
      },
    },
  ]);

  return map;
}

export class ShowcaseAbelNotesDataSource implements AbelNotesDataSource {
  private readonly pagesMap = buildDemoPages();
  private readonly svgBlob = createSampleSvgBlob();

  async listCatalog(): Promise<AbelNotesLibraryCatalog> {
    return {
      items: DEMO_NOTEBOOKS,
      folders: {
        version: 1,
        folders: [
          { id: "fld-study", name: "理工課程", createdAt: 100, updatedAt: 100 },
          { id: "fld-creative", name: "設計與手稿", createdAt: 200, updatedAt: 200 },
        ],
        assignments: {
          "demo-physics-cornell": "fld-study",
          "demo-pdf-annotation": "fld-study",
          "demo-sketch-arch": "fld-creative",
          "demo-calligraphy-music": "fld-creative",
        },
      },
      skipped: 0,
    };
  }

  async getDocument(notebookId: string): Promise<AbelNoteDocumentBundle> {
    const notebook = DEMO_NOTEBOOKS.find((n) => n.id === notebookId);
    const pages = this.pagesMap.get(notebookId);
    if (!notebook || !pages) {
      throw new Error(`Showcase notebook not found: ${notebookId}`);
    }
    return {
      notebook,
      document: {
        notebookId: notebook.id,
        formatVersion: 1,
        pages: pages.map((p) => ({
          pageId: p.pageId,
          pageNumber: p.pageNumber,
          fileName: `page_00${p.pageNumber}.json`,
          width: p.width,
          height: p.height,
          thumbnailFile: null,
          chapterId: null,
          lastModified: p.modifiedAt,
        })),
      },
    };
  }

  async getPage(notebookId: string, pageNumber: number): Promise<PageData> {
    const pages = this.pagesMap.get(notebookId);
    const page = pages?.find((p) => p.pageNumber === pageNumber);
    if (!page) {
      throw new Error(`Showcase page ${pageNumber} not found`);
    }
    return page;
  }

  async getAsset(): Promise<Blob> {
    return this.svgBlob;
  }
}
