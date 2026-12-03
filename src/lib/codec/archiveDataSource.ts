import { unzipSync } from "fflate";
import type {
  DocumentStructure,
  NotebookMetadata,
  PageData,
  PdfSourceIndex,
} from "../types/abelnote";
import type {
  AbelNoteDocumentBundle,
  AbelNotesDataSource,
  AbelNotesLibraryCatalog,
} from "../types/dataSource";
import {
  parseDocumentStructure,
  parseNotebookMetadata,
  parsePdfSourceIndex,
} from "./metadataCodec";
import { decodePageBytes } from "./pageCodec";

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
};

function guessMimeType(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return "application/octet-stream";
  return MIME_BY_EXT[filePath.slice(dot).toLowerCase()] ?? "application/octet-stream";
}

function normalizeEntryKey(entryName: string): string {
  return entryName.replace(/\\/g, "/").replace(/^\/+/, "");
}

export interface ParsedAbelNoteArchive {
  notebook: NotebookMetadata;
  document: DocumentStructure;
  pdfSources: PdfSourceIndex[];
  readPage(pageNumber: number): PageData;
  readAsset(assetPath: string): Blob;
  readPdfSource(pdfFileName: string): ArrayBuffer;
}

/**
 * Unpacks a single .abelnote / .ncnote ZIP archive in memory (browser or Node).
 */
export function parseAbelNoteArchiveBytes(zipBytes: Uint8Array): ParsedAbelNoteArchive {
  const entries = unzipSync(zipBytes);
  const normalized = new Map<string, Uint8Array>();

  // Detect optional single top-level wrapper folder if someone re-zipped a loose directory
  const rawKeys = Object.keys(entries).map(normalizeEntryKey).filter((k) => !k.endsWith("/"));
  let stripPrefix = "";
  if (!rawKeys.includes("metadata.json")) {
    const metaKey = rawKeys.find((k) => k.endsWith("/metadata.json"));
    if (metaKey) {
      stripPrefix = metaKey.slice(0, metaKey.length - "metadata.json".length);
    }
  }

  for (const [rawName, content] of Object.entries(entries)) {
    let key = normalizeEntryKey(rawName);
    if (stripPrefix && key.startsWith(stripPrefix)) {
      key = key.slice(stripPrefix.length);
    }
    if (key && !key.endsWith("/")) {
      normalized.set(key, content);
    }
  }

  const decoder = new TextDecoder("utf-8");
  const metaBytes = normalized.get("metadata.json");
  if (!metaBytes) {
    throw new Error("Invalid .abelnote/.ncnote archive: missing metadata.json");
  }
  const notebook = parseNotebookMetadata(JSON.parse(decoder.decode(metaBytes)), "archive");

  const docBytes = normalized.get("document.json");
  let document: DocumentStructure;
  if (docBytes) {
    document = parseDocumentStructure(JSON.parse(decoder.decode(docBytes)));
  } else {
    // Fallback: synthesize page list from pages/*.json entries
    const pageFiles = Array.from(normalized.keys())
      .filter((k) => k.startsWith("pages/") && k.endsWith(".json"))
      .sort();
    document = {
      notebookId: notebook.id,
      formatVersion: notebook.formatVersion,
      pages: pageFiles.map((k, idx) => {
        const page = decodePageBytes(normalized.get(k)!);
        return {
          pageId: page.pageId,
          pageNumber: page.pageNumber || idx + 1,
          fileName: k.slice("pages/".length),
          width: page.width,
          height: page.height,
          thumbnailFile: null,
          chapterId: null,
          lastModified: page.modifiedAt,
        };
      }),
    };
  }

  const pdfSources: PdfSourceIndex[] = [];
  for (const [key, bytes] of normalized.entries()) {
    if (key.startsWith("sources/") && key.endsWith(".json")) {
      try {
        const parsed = parsePdfSourceIndex(JSON.parse(decoder.decode(bytes)));
        if (parsed) pdfSources.push(parsed);
      } catch {
        // Ignore malformed optional sharp-zoom index
      }
    }
  }

  return {
    notebook: {
      ...notebook,
      pageCount: document.pages.length || notebook.pageCount,
    },
    document,
    pdfSources,
    readPage(pageNumber: number): PageData {
      const entry = document.pages.find((p) => p.pageNumber === pageNumber);
      if (!entry) {
        throw new Error(`Page ${pageNumber} not found in archive ${notebook.id}`);
      }
      const cleanName = normalizeEntryKey(entry.fileName);
      const bytes = normalized.get(`pages/${cleanName}`) ?? normalized.get(cleanName);
      if (!bytes) {
        throw new Error(`Page file ${entry.fileName} missing in archive ${notebook.id}`);
      }
      return decodePageBytes(bytes);
    },
    readAsset(assetPath: string): Blob {
      const clean = normalizeEntryKey(assetPath);
      const bytes =
        normalized.get(`assets/${clean}`) ??
        normalized.get(clean);
      if (!bytes) {
        throw new Error(`Asset ${assetPath} not found in archive ${notebook.id}`);
      }
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return new Blob([copy], { type: guessMimeType(clean) });
    },
    readPdfSource(pdfFileName: string): ArrayBuffer {
      const clean = normalizeEntryKey(pdfFileName);
      const bytes =
        normalized.get(`sources/${clean}`) ??
        normalized.get(clean);
      if (!bytes) {
        throw new Error(`PDF source ${pdfFileName} not found in archive ${notebook.id}`);
      }
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return copy.buffer;
    },
  };
}

/**
 * In-memory DataSource holding one or more imported .abelnote / .ncnote archives.
 */
export class ArchiveCollectionDataSource implements AbelNotesDataSource {
  private readonly archives = new Map<string, ParsedAbelNoteArchive>();

  constructor(initial: ParsedAbelNoteArchive[] = []) {
    for (const item of initial) {
      this.archives.set(item.notebook.id, item);
    }
  }

  addArchiveBytes(bytes: Uint8Array): NotebookMetadata {
    const parsed = parseAbelNoteArchiveBytes(bytes);
    this.archives.set(parsed.notebook.id, parsed);
    return parsed.notebook;
  }

  async addFile(file: File): Promise<NotebookMetadata> {
    const buffer = await file.arrayBuffer();
    return this.addArchiveBytes(new Uint8Array(buffer));
  }

  hasNotebook(notebookId: string): boolean {
    return this.archives.has(notebookId);
  }

  get size(): number {
    return this.archives.size;
  }

  async listCatalog(): Promise<AbelNotesLibraryCatalog> {
    const items = Array.from(this.archives.values())
      .map((a) => a.notebook)
      .sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt));
    return {
      items,
      folders: { version: 1, folders: [], assignments: {} },
      skipped: 0,
    };
  }

  async getDocument(notebookId: string): Promise<AbelNoteDocumentBundle> {
    const archive = this.archives.get(notebookId);
    if (!archive) throw new Error(`Notebook ${notebookId} not found in archive collection`);
    return {
      notebook: archive.notebook,
      document: archive.document,
      pdfSources: archive.pdfSources,
    };
  }

  async getPage(notebookId: string, pageNumber: number): Promise<PageData> {
    const archive = this.archives.get(notebookId);
    if (!archive) throw new Error(`Notebook ${notebookId} not found in archive collection`);
    return archive.readPage(pageNumber);
  }

  async getAsset(notebookId: string, assetPath: string): Promise<Blob> {
    const archive = this.archives.get(notebookId);
    if (!archive) throw new Error(`Notebook ${notebookId} not found in archive collection`);
    return archive.readAsset(assetPath);
  }

  async getPdfSource(notebookId: string, pdfFileName: string): Promise<ArrayBuffer> {
    const archive = this.archives.get(notebookId);
    if (!archive) throw new Error(`Notebook ${notebookId} not found in archive collection`);
    return archive.readPdfSource(pdfFileName);
  }
}
