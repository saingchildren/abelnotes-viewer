import { promises as fs } from "node:fs";
import path from "node:path";
import { parseAbelNoteArchiveBytes, type ParsedAbelNoteArchive } from "../lib/codec/archiveDataSource";
import {
  parseDocumentStructure,
  parseFolderDoc,
  parseNotebookMetadata,
  parsePdfSourceIndex,
} from "../lib/codec/metadataCodec";
import { decodePageBytes } from "../lib/codec/pageCodec";
import type {
  LibraryFolders,
  NotebookMetadata,
  PageData,
  PdfSourceIndex,
} from "../lib/types/abelnote";
import type {
  AbelNoteDocumentBundle,
  AbelNotesLibraryCatalog,
} from "../lib/types/dataSource";

const ARCHIVE_EXTENSIONS = [".abelnote", ".ncnote"];
const LOOSE_SUBDIRS = ["_delta", ".sync", "notebooks"];

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
};

export function getMimeTypeForFile(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

async function isDirectory(dirPath: string): Promise<boolean> {
  try {
    return (await fs.stat(dirPath)).isDirectory();
  } catch {
    return false;
  }
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

function isArchiveFile(name: string): boolean {
  const lower = name.toLowerCase();
  return ARCHIVE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function resolvePathWithin(rootPath: string, relativePath: string): string | null {
  if (path.isAbsolute(relativePath) || relativePath.includes("\0")) return null;
  const resolvedRoot = path.resolve(rootPath);
  const resolvedTarget = path.resolve(resolvedRoot, relativePath);
  const expectedPrefix = `${resolvedRoot}${path.sep}`;
  return resolvedTarget.startsWith(expectedPrefix) ? resolvedTarget : null;
}

interface LooseEntryRef {
  kind: "loose";
  dirPath: string;
  notebook: NotebookMetadata;
}

interface ArchiveEntryRef {
  kind: "archive";
  filePath: string;
  mtimeMs: number;
  parsed: ParsedAbelNoteArchive;
}

type StoreEntryRef = LooseEntryRef | ArchiveEntryRef;

/**
 * Node.js read-only store scanning an AbelNotes root directory.
 * Supports:
 *  - Loose store directories under `_delta/`, `.sync/`, `notebooks/`, or root
 *  - Legacy / exported `.abelnote` and `.ncnote` ZIP archives at root or `notebooks/`
 *  - `folders.json` at root
 *  - Binary `ABPG` v1 and Compact/Map JSON pages
 *  - Sharp-zoom `sources/<id>.json` + `sources/<id>.pdf`
 */
export class FileSystemAbelNotesStore {
  private readonly rootPath: string;
  private archiveCache = new Map<string, { mtimeMs: number; parsed: ParsedAbelNoteArchive }>();

  constructor(rootPath: string) {
    this.rootPath = path.resolve(rootPath);
  }

  getRootPath(): string {
    return this.rootPath;
  }

  private async loadArchiveCached(filePath: string): Promise<ArchiveEntryRef | null> {
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) return null;
      const cached = this.archiveCache.get(filePath);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        return {
          kind: "archive",
          filePath,
          mtimeMs: stat.mtimeMs,
          parsed: cached.parsed,
        };
      }
      const bytes = await fs.readFile(filePath);
      const parsed = parseAbelNoteArchiveBytes(new Uint8Array(bytes));
      this.archiveCache.set(filePath, { mtimeMs: stat.mtimeMs, parsed });
      return {
        kind: "archive",
        filePath,
        mtimeMs: stat.mtimeMs,
        parsed,
      };
    } catch {
      return null;
    }
  }

  private async scanEntries(): Promise<{
    byId: Map<string, StoreEntryRef>;
    skipped: number;
  }> {
    if (!(await isDirectory(this.rootPath))) {
      throw new Error(`AbelNotes root directory not found: ${this.rootPath}`);
    }

    const byId = new Map<string, StoreEntryRef>();
    let skipped = 0;

    // 1. Scan loose directories in priority order (_delta -> .sync -> notebooks -> root)
    const candidateLooseParents: string[] = [];
    for (const sub of LOOSE_SUBDIRS) {
      const candidate = path.join(this.rootPath, sub);
      if (await isDirectory(candidate)) {
        candidateLooseParents.push(candidate);
      }
    }
    candidateLooseParents.push(this.rootPath);

    const reservedNames = new Set([
      ...LOOSE_SUBDIRS,
      "snapshots",
      "trash",
      "assets",
      "pages",
      "sources",
    ]);

    for (const parentDir of candidateLooseParents) {
      const entries = await fs.readdir(parentDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (parentDir === this.rootPath && (reservedNames.has(entry.name) || entry.name.startsWith("."))) {
          continue;
        }
        const notebookDir = path.join(parentDir, entry.name);
        const metaPath = path.join(notebookDir, "metadata.json");
        if (!(await isFile(metaPath))) continue;

        try {
          const rawMeta = JSON.parse(await fs.readFile(metaPath, "utf8")) as unknown;
          let notebook = parseNotebookMetadata(rawMeta, "loose");
          // Sync pageCount with document.json if available
          const docPath = path.join(notebookDir, "document.json");
          if (await isFile(docPath)) {
            try {
              const doc = parseDocumentStructure(
                JSON.parse(await fs.readFile(docPath, "utf8")) as unknown,
              );
              notebook = { ...notebook, pageCount: doc.pages.length };
            } catch {
              // Keep metadata pageCount
            }
          }
          if (!byId.has(notebook.id)) {
            byId.set(notebook.id, {
              kind: "loose",
              dirPath: notebookDir,
              notebook,
            });
          }
        } catch {
          skipped += 1;
        }
      }
    }

    // 2. Scan .abelnote / .ncnote archives in root and notebooks/ as fallback for notebooks without loose store
    const archiveDirs = [this.rootPath];
    const notebooksSub = path.join(this.rootPath, "notebooks");
    if (await isDirectory(notebooksSub)) {
      archiveDirs.push(notebooksSub);
    }

    for (const dir of archiveDirs) {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !isArchiveFile(entry.name)) continue;
        const archiveRef = await this.loadArchiveCached(path.join(dir, entry.name));
        if (!archiveRef) {
          skipped += 1;
          continue;
        }
        const id = archiveRef.parsed.notebook.id;
        // Loose store always wins when present; otherwise pick newest archive
        const existing = byId.get(id);
        if (!existing) {
          byId.set(id, archiveRef);
        } else if (
          existing.kind === "archive" &&
          Date.parse(archiveRef.parsed.notebook.modifiedAt) >
            Date.parse(existing.parsed.notebook.modifiedAt)
        ) {
          byId.set(id, archiveRef);
        }
      }
    }

    return { byId, skipped };
  }

  private async readFolders(): Promise<LibraryFolders> {
    const foldersPath = path.join(this.rootPath, "folders.json");
    if (!(await isFile(foldersPath))) {
      return { version: 1, folders: [], assignments: {} };
    }
    try {
      const raw = JSON.parse(await fs.readFile(foldersPath, "utf8")) as unknown;
      return parseFolderDoc(raw);
    } catch {
      return { version: 1, folders: [], assignments: {} };
    }
  }

  async listCatalog(): Promise<AbelNotesLibraryCatalog> {
    const [{ byId, skipped }, folders] = await Promise.all([
      this.scanEntries(),
      this.readFolders(),
    ]);

    const items = Array.from(byId.values())
      .map((ref) => (ref.kind === "loose" ? ref.notebook : ref.parsed.notebook))
      .sort((a, b) => {
        const ta = Date.parse(a.modifiedAt);
        const tb = Date.parse(b.modifiedAt);
        return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
      });

    return { items, folders, skipped };
  }

  private async getRefOrThrow(notebookId: string): Promise<StoreEntryRef> {
    const { byId } = await this.scanEntries();
    const ref = byId.get(notebookId);
    if (!ref) {
      throw new Error(`Notebook not found: ${notebookId}`);
    }
    return ref;
  }

  private async readLoosePdfSources(notebookDir: string): Promise<PdfSourceIndex[]> {
    const sourcesDir = path.join(notebookDir, "sources");
    if (!(await isDirectory(sourcesDir))) return [];
    const entries = await fs.readdir(sourcesDir, { withFileTypes: true });
    const out: PdfSourceIndex[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".json")) continue;
      try {
        const raw = JSON.parse(
          await fs.readFile(path.join(sourcesDir, entry.name), "utf8"),
        ) as unknown;
        const parsed = parsePdfSourceIndex(raw);
        if (parsed) out.push(parsed);
      } catch {
        // Ignore unreadable index
      }
    }
    return out;
  }

  async getDocument(notebookId: string): Promise<AbelNoteDocumentBundle> {
    const ref = await this.getRefOrThrow(notebookId);
    if (ref.kind === "archive") {
      return {
        notebook: ref.parsed.notebook,
        document: ref.parsed.document,
        pdfSources: ref.parsed.pdfSources,
      };
    }

    const docPath = path.join(ref.dirPath, "document.json");
    const rawDoc = JSON.parse(await fs.readFile(docPath, "utf8")) as unknown;
    const document = parseDocumentStructure(rawDoc);
    const pdfSources = await this.readLoosePdfSources(ref.dirPath);
    return {
      notebook: {
        ...ref.notebook,
        pageCount: document.pages.length,
      },
      document,
      pdfSources,
    };
  }

  async getPage(notebookId: string, pageNumber: number): Promise<PageData> {
    const ref = await this.getRefOrThrow(notebookId);
    if (ref.kind === "archive") {
      return ref.parsed.readPage(pageNumber);
    }

    const { document } = await this.getDocument(notebookId);
    const pageEntry = document.pages.find((p) => p.pageNumber === pageNumber);
    if (!pageEntry) {
      throw new Error(`Page ${pageNumber} not found in notebook ${notebookId}`);
    }
    const pagesDir = path.join(ref.dirPath, "pages");
    const safePagePath = resolvePathWithin(pagesDir, pageEntry.fileName);
    if (!safePagePath || !(await isFile(safePagePath))) {
      throw new Error(`Page file ${pageEntry.fileName} not found`);
    }
    const bytes = await fs.readFile(safePagePath);
    return decodePageBytes(new Uint8Array(bytes));
  }

  async getAssetBytes(
    notebookId: string,
    assetPath: string,
  ): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const ref = await this.getRefOrThrow(notebookId);
    if (ref.kind === "archive") {
      const blob = ref.parsed.readAsset(assetPath);
      const ab = await blob.arrayBuffer();
      return {
        bytes: new Uint8Array(ab),
        mimeType: blob.type || getMimeTypeForFile(assetPath),
      };
    }

    const assetsRoot = path.join(ref.dirPath, "assets");
    const resolved = resolvePathWithin(assetsRoot, assetPath);
    if (!resolved || !(await isFile(resolved))) {
      throw new Error(`Asset not found: ${assetPath}`);
    }
    const [realRoot, realTarget] = await Promise.all([
      fs.realpath(assetsRoot),
      fs.realpath(resolved),
    ]);
    if (!realTarget.startsWith(`${realRoot}${path.sep}`)) {
      throw new Error(`Invalid asset path: ${assetPath}`);
    }
    const buf = await fs.readFile(realTarget);
    return {
      bytes: new Uint8Array(buf),
      mimeType: getMimeTypeForFile(realTarget),
    };
  }

  async getPdfSourceBytes(notebookId: string, pdfFileName: string): Promise<Uint8Array> {
    const ref = await this.getRefOrThrow(notebookId);
    if (ref.kind === "archive") {
      const ab = ref.parsed.readPdfSource(pdfFileName);
      return new Uint8Array(ab);
    }

    const sourcesRoot = path.join(ref.dirPath, "sources");
    const resolved = resolvePathWithin(sourcesRoot, pdfFileName);
    if (!resolved || !(await isFile(resolved))) {
      throw new Error(`PDF source not found: ${pdfFileName}`);
    }
    const [realRoot, realTarget] = await Promise.all([
      fs.realpath(sourcesRoot),
      fs.realpath(resolved),
    ]);
    if (!realTarget.startsWith(`${realRoot}${path.sep}`)) {
      throw new Error(`Invalid PDF source path: ${pdfFileName}`);
    }
    const buf = await fs.readFile(realTarget);
    return new Uint8Array(buf);
  }
}
