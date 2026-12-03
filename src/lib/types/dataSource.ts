import type {
  DocumentStructure,
  LibraryFolders,
  NotebookMetadata,
  PageData,
  PdfSourceIndex,
} from "./abelnote";

export interface AbelNotesLibraryCatalog {
  items: NotebookMetadata[];
  folders: LibraryFolders;
  skipped: number;
}

export interface AbelNoteDocumentBundle {
  notebook: NotebookMetadata;
  document: DocumentStructure;
  /** Optional sharp-zoom PDF source mappings (sources/*.json) */
  pdfSources?: PdfSourceIndex[];
}

/**
 * Pluggable read-only data source for AbelNotes Viewer.
 * Can be backed by:
 * - Backend REST API (Express / Nextcloud / custom server)
 * - Vite / Node local filesystem store
 * - In-browser .abelnote / .ncnote ZIP archives
 * - In-memory demo showcase or composite data source
 */
export interface AbelNotesDataSource {
  /** List all notebooks & sketches plus folder assignments */
  listCatalog(): Promise<AbelNotesLibraryCatalog>;

  /** Load metadata + page index for a single notebook/sketch */
  getDocument(notebookId: string): Promise<AbelNoteDocumentBundle>;

  /** Load and decode a single page (by 1-based pageNumber) */
  getPage(notebookId: string, pageNumber: number): Promise<PageData>;

  /** Load binary asset (PNG/JPEG/PDF in assets/) as Blob */
  getAsset(notebookId: string, assetPath: string): Promise<Blob>;

  /** Optional: Load imported PDF source from sources/<pdfName> as ArrayBuffer */
  getPdfSource?(notebookId: string, pdfFileName: string): Promise<ArrayBuffer>;
}
