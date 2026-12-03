// ═══════════════════════════════════════════════════════════════════════════
//  AbelNotes Native Storage & Rendering Types
//  Mirrors /abelnotes/lib/shared/models/ncnote_format.dart & folder_doc.dart
// ═══════════════════════════════════════════════════════════════════════════

export const INFINITE_PAPER_TYPE = "infinite" as const;
export const SCRATCH_PAGE_SIZE = 6000.0;
export const DEFAULT_PAGE_WIDTH = 595.0; // A4 @ 72 DPI
export const DEFAULT_PAGE_HEIGHT = 842.0;

export const TECHNICAL_TOOLS = new Set([
  "technical",
  "technical_body",
  "technical_fill",
]);

export function isTechnicalTool(toolType: string): boolean {
  return TECHNICAL_TOOLS.has(toolType);
}

export function isInfiniteSketch(meta: Pick<NotebookMetadata, "paperType">): boolean {
  return meta.paperType === INFINITE_PAPER_TYPE;
}

export interface Chapter {
  id: string;
  title: string;
  pageIds: string[];
}

export type CoverStyleKey =
  | "default"
  | "plain"
  | "pinstripe"
  | "diagonal"
  | "polka"
  | "gingham"
  | "waves"
  | "label"
  | "two_tone"
  | "sheen"
  | (string & {});

export type PaperTypeKey =
  | "blank"
  | "lined"
  | "lined_wide"
  | "lined_narrow"
  | "grid"
  | "dotted"
  | "cornell"
  | "isometric"
  | "music"
  | "infinite"
  | (string & {});

export interface NotebookMetadata {
  id: string;
  title: string;
  formatVersion: number;
  createdAt: string;
  modifiedAt: string;
  coverStyle: CoverStyleKey;
  coverColor: number;
  paperType: PaperTypeKey;
  paperColor: number;
  pageCount: number;
  tags: string[];
  chapters: Chapter[];
  author: string | null;
  description: string | null;
  /** Optional storage origin info when scanned from loose store vs archive */
  storageFormat?: "loose" | "archive";
}

export interface PageEntry {
  pageId: string;
  pageNumber: number;
  fileName: string;
  width: number;
  height: number;
  thumbnailFile: string | null;
  chapterId: string | null;
  lastModified: string | null;
}

export interface DocumentStructure {
  notebookId: string;
  formatVersion: number;
  pages: PageEntry[];
}

export interface BackgroundLayer {
  type: PaperTypeKey;
  color: number;
  lineSpacing: number;
  lineColor: number;
  pdfAsset: string | null;
  pdfPage: number;
}

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number; // 0.0 - 1.0 (default 0.5)
  tilt: number; // radians (default 0.0)
  timestamp: number; // ms (default 0)
}

export type CompactPointTuple =
  | [x: number, y: number]
  | [x: number, y: number, pressure: number]
  | [x: number, y: number, pressure: number, tilt: number]
  | [x: number, y: number, pressure: number, tilt: number, timestamp: number];

export interface StrokeData {
  points: StrokePoint[];
  toolType: string; // pen, ballpoint, brush, highlighter, calligraphy, technical*
  color: number;
  baseWidth: number;
  isHighlighter: boolean;
  opacity: number;
  timestamp: string | number | null;
}

export interface TextSpanData {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: number | null;
  fontSize: number | null;
  fontFamily: string | null;
}

export interface TextData {
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
  fontFamily: string;
  fontSize: number;
  color: number;
  bold: boolean;
  italic: boolean;
  alignment: "left" | "center" | "right" | (string & {});
  spans: TextSpanData[];
}

export interface MathData {
  x: number;
  y: number;
  width: number;
  height: number;
  latex: string;
  displayMode: boolean;
  color: number;
  fontSize: number;
}

export interface ImageData {
  x: number;
  y: number;
  width: number;
  height: number;
  assetPath: string;
  /** Rotation in RADIANS around image center */
  rotation: number;
  opacity: number;
  locked: boolean;
  flipHorizontal: boolean;
  comment: string | null;
  pdfWidthPt: number | null;
  pdfHeightPt: number | null;
}

export interface ShapeData {
  shapeType:
    | "rectangle"
    | "circle"
    | "line"
    | "arrow"
    | "triangle"
    | "rhombus"
    | "xy_plane"
    | (string & {});
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  strokeColor: number;
  strokeWidth: number;
  isHighlighter: boolean;
  fillColor: number | null;
  /** Rotation in RADIANS around shape bounding-box center */
  rotation: number;
  /** Explicit 6-coord vertices [ax, ay, b1x, b1y, b2x, b2y] for oblique triangles */
  vertices: number[];
}

export interface StrokeElement {
  type: "stroke";
  id: string;
  zIndex: number;
  data: StrokeData;
}

export interface TextElement {
  type: "text";
  id: string;
  zIndex: number;
  data: TextData;
}

export interface ImageElement {
  type: "image";
  id: string;
  zIndex: number;
  data: ImageData;
}

export interface ShapeElement {
  type: "shape";
  id: string;
  zIndex: number;
  data: ShapeData;
}

export interface MathElement {
  type: "math";
  id: string;
  zIndex: number;
  data: MathData;
}

export interface UnknownElement {
  type: "unknown";
  id: string;
  zIndex: number;
  raw: Record<string, unknown>;
}

export type ContentElement =
  | StrokeElement
  | TextElement
  | ImageElement
  | ShapeElement
  | MathElement
  | UnknownElement;

export interface PdfCharBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfTextRun {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  chars: PdfCharBox[];
}

export interface PdfTextLayer {
  sourceAssetPath: string;
  source: "embedded" | "ocr" | (string & {});
  confidence: number | null;
  runs: PdfTextRun[];
}

export interface RenderingLayers {
  background: BackgroundLayer;
  content: ContentElement[];
}

export interface PageData {
  pageId: string;
  pageNumber: number;
  width: number;
  height: number;
  layers: RenderingLayers;
  assetReferences: string[];
  createdAt: string | null;
  modifiedAt: string | null;
  pdfTextLayer: PdfTextLayer | null;
}

// ── Library Folders (folders.json) ──

export interface FolderItem {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface LibraryFolders {
  version: number;
  /** Live (non-deleted) folders sorted by createdAt */
  folders: FolderItem[];
  /** notebookId -> live folderId */
  assignments: Record<string, string>;
}

// ── Sharp PDF Sources (sources/<importId>.json) ──

export interface PdfSourceIndex {
  v: number;
  pdf: string;
  /** assetPath -> 1-based or 0-based page index in sources/<pdf> */
  pages: Record<string, number>;
}
