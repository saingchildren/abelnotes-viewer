import { unzipSync } from "fflate";
import type {
  DocumentStructure,
  LibraryFolders,
  NotebookMetadata,
  PageData,
  PdfSourceIndex,
} from "../types/abelnote";
import type {
  AbelNoteDocumentBundle,
  AbelNotesDataSource,
  AbelNotesLibraryCatalog,
} from "../types/dataSource";
import { parseAbelNoteArchiveBytes, type ParsedAbelNoteArchive } from "./archiveDataSource";
import {
  parseDocumentStructure,
  parseFolderDoc,
  parseNotebookMetadata,
  parsePdfSourceIndex,
} from "./metadataCodec";
import { decodePageBytes } from "./pageCodec";

const ARCHIVE_EXTS = [".abelnote", ".ncnote"];

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
};

function guessMime(filePath: string): string {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return "application/octet-stream";
  return MIME_BY_EXT[filePath.slice(dot).toLowerCase()] ?? "application/octet-stream";
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+/g, "/");
}

function isArchiveName(name: string): boolean {
  const lower = name.toLowerCase();
  return ARCHIVE_EXTS.some((ext) => lower.endsWith(ext));
}

function isZipName(name: string): boolean {
  return name.toLowerCase().endsWith(".zip");
}

type LazyBytes = () => Promise<Uint8Array>;

interface VirtualLooseNotebook {
  kind: "loose";
  notebook: NotebookMetadata;
  document: DocumentStructure;
  pdfSources: PdfSourceIndex[];
  prefix: string; // e.g. "_delta/<id>/" or ""
  files: Map<string, LazyBytes>;
}

interface VirtualArchiveNotebook {
  kind: "archive";
  parsed: ParsedAbelNoteArchive;
}

type VirtualNotebookEntry = VirtualLooseNotebook | VirtualArchiveNotebook;

export interface IngestSummary {
  addedNotebooks: number;
  totalNotebooks: number;
  folderCount: number;
  skipped: number;
}

// ── FileSystemEntry recursive walker for drag-and-drop folders ──

export interface FileLike {
  readonly name: string;
  readonly webkitRelativePath?: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface DataTransferItemLike {
  webkitGetAsEntry?: () => FileSystemEntryLike | null;
}

export interface DataTransferLike {
  readonly items?: ArrayLike<DataTransferItemLike>;
  readonly files?: ArrayLike<FileLike>;
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
}

interface FileSystemFileEntryLike extends FileSystemEntryLike {
  file(success: (file: FileLike) => void, error?: (err: unknown) => void): void;
}

interface FileSystemDirectoryReaderLike {
  readEntries(
    success: (entries: FileSystemEntryLike[]) => void,
    error?: (err: unknown) => void,
  ): void;
}

interface FileSystemDirectoryEntryLike extends FileSystemEntryLike {
  createReader(): FileSystemDirectoryReaderLike;
}

async function readAllDirectoryEntries(
  reader: FileSystemDirectoryReaderLike,
): Promise<FileSystemEntryLike[]> {
  const all: FileSystemEntryLike[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

async function walkEntry(
  entry: FileSystemEntryLike,
  parentPath: string,
  out: Array<{ path: string; file: FileLike }>,
): Promise<void> {
  const currentPath = parentPath ? `${parentPath}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await new Promise<FileLike>((resolve, reject) => {
      (entry as FileSystemFileEntryLike).file(resolve, reject);
    });
    out.push({ path: normalizePath(currentPath), file });
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntryLike).createReader();
    const children = await readAllDirectoryEntries(reader);
    for (const child of children) {
      await walkEntry(child, currentPath, out);
    }
  }
}

/**
 * Extracts all files (including recursively inside dropped directories) from a browser DataTransfer.
 */
export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransferLike,
): Promise<Array<{ path: string; file: FileLike }>> {
  const items = Array.from(dataTransfer.items ?? []);
  const entries: FileSystemEntryLike[] = [];

  for (const item of items) {
    if (typeof item.webkitGetAsEntry === "function") {
      const entry = item.webkitGetAsEntry();
      if (entry) entries.push(entry);
    }
  }

  if (entries.length > 0) {
    const out: Array<{ path: string; file: FileLike }> = [];
    for (const entry of entries) {
      await walkEntry(entry, "", out);
    }
    return out;
  }

  return Array.from(dataTransfer.files ?? []).map((file) => ({
    path: normalizePath(file.webkitRelativePath || file.name),
    file,
  }));
}

/**
 * Pure client-side AbelNotes DataSource capable of ingesting:
 *  - Dropped or picked directories (full AbelNotes root with `_delta/`, `folders.json`, `.abelnote`/`.ncnote`, or single unpacked notebook)
 *  - Library `.zip` archives (e.g. Export Library zip or zipped AbelNotes directory)
 *  - Single or multiple `.abelnote` / `.ncnote` archives
 */
export class BrowserBundleDataSource implements AbelNotesDataSource {
  private readonly entries = new Map<string, VirtualNotebookEntry>();
  private folders: LibraryFolders = { version: 1, folders: [], assignments: {} };
  private skippedCount = 0;

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
    this.folders = { version: 1, folders: [], assignments: {} };
    this.skippedCount = 0;
  }

  async addFileList(files: ArrayLike<FileLike>): Promise<IngestSummary> {
    const pairs = Array.from(files).map((file) => ({
      path: normalizePath(file.webkitRelativePath || file.name),
      readBytes: async () => new Uint8Array(await file.arrayBuffer()),
    }));
    return this.ingestVirtualTree(pairs);
  }

  async addDataTransfer(dataTransfer: DataTransferLike): Promise<IngestSummary> {
    const extracted = await extractFilesFromDataTransfer(dataTransfer);
    const pairs = extracted.map(({ path, file }) => ({
      path,
      readBytes: async () => new Uint8Array(await file.arrayBuffer()),
    }));
    return this.ingestVirtualTree(pairs);
  }

  async addZipBytes(zipBytes: Uint8Array, fileName = "library.zip"): Promise<IngestSummary> {
    return this.ingestVirtualTree([
      {
        path: normalizePath(fileName),
        readBytes: async () => zipBytes,
      },
    ]);
  }

  async ingestVirtualTree(
    inputs: Array<{ path: string; readBytes: LazyBytes }>,
  ): Promise<IngestSummary> {
    const beforeCount = this.entries.size;
    const decoder = new TextDecoder("utf-8");

    // 1. Expand any .zip bundles into the flat virtual file map
    const flatFiles = new Map<string, LazyBytes>();
    const archiveQueue: Array<{ path: string; readBytes: LazyBytes }> = [];

    for (const item of inputs) {
      const cleanPath = normalizePath(item.path);
      if (!cleanPath || cleanPath.endsWith("/")) continue;
      // Ignore macOS metadata artifacts
      if (cleanPath.includes("__MACOSX/") || cleanPath.endsWith(".DS_Store")) continue;

      if (isArchiveName(cleanPath)) {
        archiveQueue.push({ path: cleanPath, readBytes: item.readBytes });
      } else if (isZipName(cleanPath)) {
        try {
          const zipBytes = await item.readBytes();
          const unzipped = unzipSync(zipBytes);
          const zipKeys = Object.keys(unzipped).map(normalizePath);
          // Check if this .zip is actually a single .abelnote renamed to .zip
          const hasRootMeta =
            zipKeys.includes("metadata.json") && zipKeys.includes("document.json");
          if (hasRootMeta) {
            archiveQueue.push({ path: cleanPath, readBytes: async () => zipBytes });
          } else {
            for (const [entryName, bytes] of Object.entries(unzipped)) {
              const entryPath = normalizePath(entryName);
              if (!entryPath || entryPath.endsWith("/") || entryPath.includes("__MACOSX/")) {
                continue;
              }
              if (isArchiveName(entryPath)) {
                archiveQueue.push({ path: entryPath, readBytes: async () => bytes });
              } else {
                flatFiles.set(entryPath, async () => bytes);
              }
            }
          }
        } catch {
          this.skippedCount += 1;
        }
      } else {
        flatFiles.set(cleanPath, item.readBytes);
      }
    }

    // 2. Parse folders.json if present (pick shallowest folders.json)
    const folderCandidates = Array.from(flatFiles.keys())
      .filter((k) => k === "folders.json" || k.endsWith("/folders.json"))
      .sort((a, b) => a.split("/").length - b.split("/").length);

    if (folderCandidates.length > 0) {
      try {
        const rawBytes = await flatFiles.get(folderCandidates[0])!();
        const parsed = parseFolderDoc(JSON.parse(decoder.decode(rawBytes)) as unknown);
        this.mergeFolders(parsed);
      } catch {
        // Ignore malformed folders.json
      }
    }

    // 3. Detect all loose-store notebooks by locating metadata.json files
    const metaPaths = Array.from(flatFiles.keys())
      .filter((k) => k === "metadata.json" || k.endsWith("/metadata.json"))
      .filter((k) => !k.includes("/snapshots/") && !k.includes("/trash/"));

    for (const metaPath of metaPaths) {
      const prefix = metaPath.slice(0, metaPath.length - "metadata.json".length);
      try {
        const metaBytes = await flatFiles.get(metaPath)!();
        let notebook = parseNotebookMetadata(
          JSON.parse(decoder.decode(metaBytes)) as unknown,
          "loose",
        );

        const docKey = `${prefix}document.json`;
        let document: DocumentStructure;
        const docReader = flatFiles.get(docKey);
        if (docReader) {
          const docBytes = await docReader();
          document = parseDocumentStructure(JSON.parse(decoder.decode(docBytes)) as unknown);
        } else {
          // Synthesize document from pages/*.json
          const pageKeys = Array.from(flatFiles.keys())
            .filter((k) => k.startsWith(`${prefix}pages/`) && k.endsWith(".json"))
            .sort();
          const pages = [];
          for (let i = 0; i < pageKeys.length; i += 1) {
            const pBytes = await flatFiles.get(pageKeys[i])!();
            const p = decodePageBytes(pBytes);
            pages.push({
              pageId: p.pageId,
              pageNumber: p.pageNumber || i + 1,
              fileName: pageKeys[i].slice(`${prefix}pages/`.length),
              width: p.width,
              height: p.height,
              thumbnailFile: null,
              chapterId: null,
              lastModified: p.modifiedAt,
            });
          }
          document = {
            notebookId: notebook.id,
            formatVersion: notebook.formatVersion,
            pages,
          };
        }

        // Collect optional sources/*.json
        const pdfSources: PdfSourceIndex[] = [];
        for (const [k, reader] of flatFiles.entries()) {
          if (k.startsWith(`${prefix}sources/`) && k.endsWith(".json")) {
            try {
              const sBytes = await reader();
              const parsed = parsePdfSourceIndex(JSON.parse(decoder.decode(sBytes)) as unknown);
              if (parsed) pdfSources.push(parsed);
            } catch {
              // Ignore invalid index
            }
          }
        }

        notebook = {
          ...notebook,
          pageCount: document.pages.length || notebook.pageCount,
        };

        // Loose store always wins over archive of the same notebookId
        this.entries.set(notebook.id, {
          kind: "loose",
          notebook,
          document,
          pdfSources,
          prefix,
          files: flatFiles,
        });
      } catch {
        this.skippedCount += 1;
      }
    }

    // 4. Parse .abelnote / .ncnote archives (deduplicating against loose store)
    for (const arch of archiveQueue) {
      try {
        const bytes = await arch.readBytes();
        const parsed = parseAbelNoteArchiveBytes(bytes);
        const existing = this.entries.get(parsed.notebook.id);
        if (!existing) {
          this.entries.set(parsed.notebook.id, { kind: "archive", parsed });
        } else if (
          existing.kind === "archive" &&
          Date.parse(parsed.notebook.modifiedAt) > Date.parse(existing.parsed.notebook.modifiedAt)
        ) {
          this.entries.set(parsed.notebook.id, { kind: "archive", parsed });
        }
      } catch {
        this.skippedCount += 1;
      }
    }

    return {
      addedNotebooks: Math.max(0, this.entries.size - beforeCount),
      totalNotebooks: this.entries.size,
      folderCount: this.folders.folders.length,
      skipped: this.skippedCount,
    };
  }

  private mergeFolders(incoming: LibraryFolders): void {
    const map = new Map(this.folders.folders.map((f) => [f.id, f]));
    for (const f of incoming.folders) {
      map.set(f.id, f);
    }
    const folders = Array.from(map.values()).sort((a, b) => {
      const diff = a.createdAt - b.createdAt;
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
    this.folders = {
      version: Math.max(this.folders.version, incoming.version),
      folders,
      assignments: {
        ...this.folders.assignments,
        ...incoming.assignments,
      },
    };
  }

  async listCatalog(): Promise<AbelNotesLibraryCatalog> {
    const items = Array.from(this.entries.values())
      .map((entry) => (entry.kind === "loose" ? entry.notebook : entry.parsed.notebook))
      .sort((a, b) => {
        const ta = Date.parse(a.modifiedAt);
        const tb = Date.parse(b.modifiedAt);
        return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
      });

    return {
      items,
      folders: this.folders,
      skipped: this.skippedCount,
    };
  }

  async getDocument(notebookId: string): Promise<AbelNoteDocumentBundle> {
    const entry = this.entries.get(notebookId);
    if (!entry) throw new Error(`Notebook not found: ${notebookId}`);
    if (entry.kind === "archive") {
      return {
        notebook: entry.parsed.notebook,
        document: entry.parsed.document,
        pdfSources: entry.parsed.pdfSources,
      };
    }
    return {
      notebook: entry.notebook,
      document: entry.document,
      pdfSources: entry.pdfSources,
    };
  }

  async getPage(notebookId: string, pageNumber: number): Promise<PageData> {
    const entry = this.entries.get(notebookId);
    if (!entry) throw new Error(`Notebook not found: ${notebookId}`);
    if (entry.kind === "archive") {
      return entry.parsed.readPage(pageNumber);
    }
    const pageSummary = entry.document.pages.find((p) => p.pageNumber === pageNumber);
    if (!pageSummary) {
      throw new Error(`Page ${pageNumber} not found in notebook ${notebookId}`);
    }
    const cleanFile = normalizePath(pageSummary.fileName);
    const reader =
      entry.files.get(`${entry.prefix}pages/${cleanFile}`) ??
      entry.files.get(`${entry.prefix}${cleanFile}`);
    if (!reader) {
      throw new Error(`Page file ${cleanFile} missing`);
    }
    return decodePageBytes(await reader());
  }

  async getAsset(notebookId: string, assetPath: string): Promise<Blob> {
    const entry = this.entries.get(notebookId);
    if (!entry) throw new Error(`Notebook not found: ${notebookId}`);
    if (entry.kind === "archive") {
      return entry.parsed.readAsset(assetPath);
    }
    const clean = normalizePath(assetPath);
    const reader =
      entry.files.get(`${entry.prefix}assets/${clean}`) ??
      entry.files.get(`${entry.prefix}${clean}`);
    if (!reader) {
      throw new Error(`Asset ${assetPath} not found`);
    }
    const bytes = await reader();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Blob([copy], { type: guessMime(clean) });
  }

  async getPdfSource(notebookId: string, pdfFileName: string): Promise<ArrayBuffer> {
    const entry = this.entries.get(notebookId);
    if (!entry) throw new Error(`Notebook not found: ${notebookId}`);
    if (entry.kind === "archive") {
      return entry.parsed.readPdfSource(pdfFileName);
    }
    const clean = normalizePath(pdfFileName);
    const reader =
      entry.files.get(`${entry.prefix}sources/${clean}`) ??
      entry.files.get(`${entry.prefix}${clean}`);
    if (!reader) {
      throw new Error(`PDF source ${pdfFileName} not found`);
    }
    const bytes = await reader();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy.buffer;
  }
}
