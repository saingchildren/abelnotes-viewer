import {
  DEFAULT_PAGE_HEIGHT,
  DEFAULT_PAGE_WIDTH,
  type Chapter,
  type DocumentStructure,
  type FolderItem,
  type LibraryFolders,
  type NotebookMetadata,
  type PageEntry,
  type PdfSourceIndex,
} from "../types/abelnote";

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function asString(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : fallback;
}

function asNullableString(val: unknown): string | null {
  return typeof val === "string" && val.length > 0 ? val : null;
}

function asNumber(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function parseChapter(raw: unknown): Chapter | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id);
  if (!id) return null;
  const title = asString(raw.title, "Chapter");
  const pageIds = Array.isArray(raw.pageIds)
    ? raw.pageIds.filter((item): item is string => typeof item === "string")
    : [];
  return { id, title, pageIds };
}

export function parseNotebookMetadata(
  raw: unknown,
  storageFormat?: "loose" | "archive",
): NotebookMetadata {
  if (!isRecord(raw)) {
    throw new Error("Invalid metadata.json: root is not an object");
  }
  const id = asString(raw.id).trim();
  if (!id) {
    throw new Error("Invalid metadata.json: missing id");
  }
  const title = asString(raw.title).trim() || "未命名";
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === "string")
    : [];
  const chapters = Array.isArray(raw.chapters)
    ? raw.chapters.map(parseChapter).filter((c): c is Chapter => c !== null)
    : [];

  return {
    id,
    title,
    formatVersion: Math.trunc(asNumber(raw.formatVersion, 1)),
    createdAt: asString(raw.createdAt, new Date(0).toISOString()),
    modifiedAt: asString(raw.modifiedAt, asString(raw.createdAt, new Date(0).toISOString())),
    coverStyle: asString(raw.coverStyle, "default"),
    coverColor: Math.trunc(asNumber(raw.coverColor, 0xff1565c0)),
    paperType: asString(raw.paperType, "lined"),
    paperColor: Math.trunc(asNumber(raw.paperColor, 0xffffffff)),
    pageCount: Math.max(0, Math.trunc(asNumber(raw.pageCount, 0))),
    tags,
    chapters,
    author: asNullableString(raw.author),
    description: asNullableString(raw.description),
    ...(storageFormat ? { storageFormat } : {}),
  };
}

function parsePageEntry(raw: unknown, index: number): PageEntry | null {
  if (!isRecord(raw)) return null;
  const fileName = asString(raw.fileName).trim();
  if (!fileName) return null;
  const pageNumber = Math.max(1, Math.trunc(asNumber(raw.pageNumber, index + 1)));
  const pageId = asString(raw.pageId, `page-${pageNumber}`);
  return {
    pageId,
    pageNumber,
    fileName,
    width: asNumber(raw.width, DEFAULT_PAGE_WIDTH),
    height: asNumber(raw.height, DEFAULT_PAGE_HEIGHT),
    thumbnailFile: asNullableString(raw.thumbnailFile),
    chapterId: asNullableString(raw.chapterId),
    lastModified: asNullableString(raw.lastModified),
  };
}

export function parseDocumentStructure(raw: unknown): DocumentStructure {
  if (!isRecord(raw)) {
    throw new Error("Invalid document.json: root is not an object");
  }
  const notebookId = asString(raw.notebookId).trim();
  if (!notebookId) {
    throw new Error("Invalid document.json: missing notebookId");
  }
  const rawPages = Array.isArray(raw.pages) ? raw.pages : [];
  const pages = rawPages
    .map((entry, idx) => parsePageEntry(entry, idx))
    .filter((entry): entry is PageEntry => entry !== null);

  return {
    notebookId,
    formatVersion: Math.trunc(asNumber(raw.formatVersion, 1)),
    pages,
  };
}

export function parseFolderDoc(raw: unknown): LibraryFolders {
  if (!isRecord(raw)) {
    return { version: 1, folders: [], assignments: {} };
  }
  const version = Math.trunc(asNumber(raw.version, 1));
  const liveMap = new Map<string, FolderItem>();

  if (Array.isArray(raw.folders)) {
    // Already-normalized LibraryFolders.folders (FolderItem[])
    for (const entry of raw.folders) {
      if (!isRecord(entry) || entry.deleted === true) continue;
      const id = asString(entry.id).trim();
      const name = asString(entry.name).trim();
      if (!id || !name) continue;
      const updatedAt = Math.trunc(asNumber(entry.updatedAt, 0));
      const createdAt = Math.trunc(asNumber(entry.createdAt, updatedAt));
      liveMap.set(id, { id, name, createdAt, updatedAt });
    }
  } else if (isRecord(raw.folders)) {
    // Raw folders.json format (Record<folderId, FolderEntry>)
    for (const [id, entry] of Object.entries(raw.folders)) {
      if (!isRecord(entry) || entry.deleted === true) continue;
      const updatedAt = Math.trunc(asNumber(entry.updatedAt, 0));
      const createdAt = Math.trunc(asNumber(entry.createdAt, updatedAt));
      const name = asString(entry.name).trim();
      if (!name) continue;
      liveMap.set(id, { id, name, createdAt, updatedAt });
    }
  }

  const folders = Array.from(liveMap.values()).sort((a, b) => {
    const diff = a.createdAt - b.createdAt;
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  const assignments: Record<string, string> = {};
  if (isRecord(raw.assignments)) {
    for (const [notebookId, entry] of Object.entries(raw.assignments)) {
      const folderId =
        typeof entry === "string"
          ? asNullableString(entry)
          : isRecord(entry)
            ? asNullableString(entry.folderId)
            : null;
      if (folderId && liveMap.has(folderId)) {
        assignments[notebookId] = folderId;
      }
    }
  }

  return { version, folders, assignments };
}

export function parsePdfSourceIndex(raw: unknown): PdfSourceIndex | null {
  if (!isRecord(raw)) return null;
  const pdf = asString(raw.pdf).trim();
  if (!pdf || !isRecord(raw.pages)) return null;
  const pages: Record<string, number> = {};
  for (const [assetKey, pageIdx] of Object.entries(raw.pages)) {
    if (typeof pageIdx === "number" && Number.isFinite(pageIdx)) {
      pages[assetKey] = Math.trunc(pageIdx);
    }
  }
  return {
    v: Math.trunc(asNumber(raw.v, 1)),
    pdf,
    pages,
  };
}
