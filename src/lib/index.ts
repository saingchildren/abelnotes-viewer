// Types & Data Source Interfaces
export * from "./types/abelnote";
export * from "./types/dataSource";

// Codecs & Pluggable Data Sources
export {
  parseDocumentStructure,
  parseFolderDoc,
  parseNotebookMetadata,
  parsePdfSourceIndex,
} from "./codec/metadataCodec";
export {
  decodePageBytes,
  decodePageData,
  decodeStrokePoints,
  encodeBinaryPageBytes,
  isBinaryPage,
  PageFormatTooNewError,
} from "./codec/pageCodec";
export {
  ArchiveCollectionDataSource,
  parseAbelNoteArchiveBytes,
  type ParsedAbelNoteArchive,
} from "./codec/archiveDataSource";
export {
  BrowserBundleDataSource,
  extractFilesFromDataTransfer,
  type IngestSummary,
} from "./codec/browserBundleDataSource";
export {
  CompositeAbelNotesDataSource,
  HttpAbelNotesDataSource,
  type HttpDataSourceOptions,
} from "./codec/httpDataSource";

// Low-level Canvas Renderer & Primitives
export {
  argbToCss,
  highlighterInkCss,
  relativeLuminance,
  unpackArgb,
} from "./renderer/color";
export {
  ballpointWidthFactor,
  catmullRomAdaptiveWithWidth,
  catmullRomInterpolate,
  computeCalligraphyWidths,
  computeFountainPenWidths,
  computePageContentBounds,
  getElementBounds,
  penWidthFactor,
  triangleCorners,
  type RectBox,
} from "./renderer/geometry";
export {
  paintPageToCanvas,
  type CanvasImageSource,
  type PaintPageOptions,
} from "./renderer/canvasPainter";
export { CoverArt, type CoverArtProps } from "./renderer/CoverArt";
export {
  PageThumbnailCanvas,
  type PageThumbnailCanvasProps,
} from "./renderer/PageThumbnailCanvas";

// High-level React Viewer Components
export {
  AbelNotesLibrary,
  type AbelNotesLibraryProps,
  type LibrarySortKey,
  type LibraryViewMode,
} from "./components/AbelNotesLibrary";
export {
  AbelNoteReader,
  type AbelNoteReaderProps,
} from "./components/AbelNoteReader";
export {
  PageStage,
  type PageStageHandle,
  type PageStageProps,
  type ViewportTransform,
} from "./components/PageStage";
export {
  AbelNotesViewer,
  type AbelNotesViewerProps,
} from "./components/AbelNotesViewer";
