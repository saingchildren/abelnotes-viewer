import type { PageData } from "../types/abelnote";
import type {
  AbelNoteDocumentBundle,
  AbelNotesDataSource,
  AbelNotesLibraryCatalog,
} from "../types/dataSource";
import {
  parseDocumentStructure,
  parseFolderDoc,
  parseNotebookMetadata,
  parsePdfSourceIndex,
} from "./metadataCodec";
import { decodePageBytes, decodePageData } from "./pageCodec";

export interface HttpDataSourceOptions {
  /** Base endpoint path, e.g. "/api/abel-notes" or "http://localhost:8080/api/abel-note" */
  baseUrl: string;
  /** Custom fetch wrapper (e.g. manage's fetchWithAuth) */
  fetcher?: typeof fetch;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function unwrapRecordPayload(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) return {};
  if (isRecord(payload.data)) {
    return payload.data;
  }
  return payload;
}

/**
 * HTTP REST implementation of AbelNotesDataSource.
 * Supports both raw JSON/ABPG page endpoints and standard API response envelopes
 * (such as `@web/manage`'s `{ success: true, data: ... }` convention).
 */
export class HttpAbelNotesDataSource implements AbelNotesDataSource {
  private readonly baseUrl: string;
  private readonly fetcher: typeof fetch;

  constructor(options: HttpDataSourceOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
  }

  async listCatalog(): Promise<AbelNotesLibraryCatalog> {
    const res = await this.fetcher(`${this.baseUrl}`);
    if (!res.ok) {
      throw new Error(`Failed to fetch AbelNotes catalog (${res.status})`);
    }
    const raw = unwrapRecordPayload(await res.json());
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items = rawItems.map((item) =>
      parseNotebookMetadata(
        item,
        typeof (item as Record<string, unknown>)?.storageFormat === "string"
          ? ((item as Record<string, unknown>).storageFormat as "loose" | "archive")
          : undefined,
      ),
    );
    const folders = parseFolderDoc(raw.folders);
    const skipped = typeof raw.skipped === "number" ? raw.skipped : 0;
    return { items, folders, skipped };
  }

  async getDocument(notebookId: string): Promise<AbelNoteDocumentBundle> {
    const res = await this.fetcher(`${this.baseUrl}/${encodeURIComponent(notebookId)}`);
    if (!res.ok) {
      throw new Error(`Failed to fetch AbelNote document ${notebookId} (${res.status})`);
    }
    const raw = unwrapRecordPayload(await res.json());
    const notebook = parseNotebookMetadata(raw.notebook);
    const document =
      raw.document && typeof raw.document === "object"
        ? parseDocumentStructure(raw.document)
        : parseDocumentStructure({
            notebookId: notebook.id,
            formatVersion: notebook.formatVersion,
            pages: raw.pages,
          });
    const pdfSources = Array.isArray(raw.pdfSources)
      ? raw.pdfSources
          .map(parsePdfSourceIndex)
          .filter((item): item is NonNullable<typeof item> => item !== null)
      : undefined;

    return { notebook, document, pdfSources };
  }

  async getPage(notebookId: string, pageNumber: number): Promise<PageData> {
    const res = await this.fetcher(
      `${this.baseUrl}/${encodeURIComponent(notebookId)}/pages/${pageNumber}`,
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch page ${pageNumber} of ${notebookId} (${res.status})`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/octet-stream")) {
      const buf = await res.arrayBuffer();
      return decodePageBytes(buf);
    }
    const json = unwrapRecordPayload(await res.json());
    // Also tolerate legacy manage backend format ({ background, strokes, images })
    if (!("layers" in json) && "background" in json) {
      const strokes = Array.isArray(json.strokes) ? json.strokes : [];
      const images = Array.isArray(json.images) ? json.images : [];
      return decodePageData({
        ...json,
        layers: {
          background: json.background,
          content: [...strokes, ...images],
        },
      });
    }
    return decodePageData(json);
  }

  async getAsset(notebookId: string, assetPath: string): Promise<Blob> {
    const query = new URLSearchParams({ path: assetPath });
    const res = await this.fetcher(
      `${this.baseUrl}/${encodeURIComponent(notebookId)}/asset?${query.toString()}`,
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch asset ${assetPath} (${res.status})`);
    }
    return res.blob();
  }

  async getPdfSource(notebookId: string, pdfFileName: string): Promise<ArrayBuffer> {
    const query = new URLSearchParams({ file: pdfFileName });
    const res = await this.fetcher(
      `${this.baseUrl}/${encodeURIComponent(notebookId)}/pdf-source?${query.toString()}`,
    );
    if (!res.ok) {
      throw new Error(`Failed to fetch PDF source ${pdfFileName} (${res.status})`);
    }
    return res.arrayBuffer();
  }
}

/**
 * Merges a primary data source (e.g. HTTP server) with an overlay data source
 * (e.g. locally dropped .abelnote / .ncnote files).
 */
export class CompositeAbelNotesDataSource implements AbelNotesDataSource {
  private readonly primary: AbelNotesDataSource;
  private readonly overlay: AbelNotesDataSource;
  private readonly overlayIds = new Set<string>();

  constructor(primary: AbelNotesDataSource, overlay: AbelNotesDataSource) {
    this.primary = primary;
    this.overlay = overlay;
  }

  registerOverlayId(id: string): void {
    this.overlayIds.add(id);
  }

  async listCatalog(): Promise<AbelNotesLibraryCatalog> {
    const [primaryCat, overlayCat] = await Promise.all([
      this.primary.listCatalog(),
      this.overlay.listCatalog(),
    ]);
    this.overlayIds.clear();
    const byId = new Map(primaryCat.items.map((n) => [n.id, n]));
    for (const item of overlayCat.items) {
      this.overlayIds.add(item.id);
      byId.set(item.id, item);
    }
    const items = Array.from(byId.values()).sort(
      (a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt),
    );
    const folderMap = new Map(primaryCat.folders.folders.map((f) => [f.id, f]));
    for (const folder of overlayCat.folders.folders) {
      folderMap.set(folder.id, folder);
    }
    const mergedFolders = Array.from(folderMap.values()).sort((a, b) => {
      const diff = a.createdAt - b.createdAt;
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
    return {
      items,
      folders: {
        version: Math.max(primaryCat.folders.version, overlayCat.folders.version),
        folders: mergedFolders,
        assignments: {
          ...primaryCat.folders.assignments,
          ...overlayCat.folders.assignments,
        },
      },
      skipped: primaryCat.skipped + overlayCat.skipped,
    };
  }

  private pickSource(notebookId: string): AbelNotesDataSource {
    return this.overlayIds.has(notebookId) ? this.overlay : this.primary;
  }

  getDocument(notebookId: string): Promise<AbelNoteDocumentBundle> {
    return this.pickSource(notebookId).getDocument(notebookId);
  }

  getPage(notebookId: string, pageNumber: number): Promise<PageData> {
    return this.pickSource(notebookId).getPage(notebookId, pageNumber);
  }

  getAsset(notebookId: string, assetPath: string): Promise<Blob> {
    return this.pickSource(notebookId).getAsset(notebookId, assetPath);
  }

  getPdfSource(notebookId: string, pdfFileName: string): Promise<ArrayBuffer> {
    const src = this.pickSource(notebookId);
    if (!src.getPdfSource) {
      return Promise.reject(new Error("PDF source loading not supported"));
    }
    return src.getPdfSource(notebookId, pdfFileName);
  }
}
