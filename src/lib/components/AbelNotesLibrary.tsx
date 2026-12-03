import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  isInfiniteSketch,
  type LibraryFolders,
  type NotebookMetadata,
} from "../types/abelnote";
import type { AbelNotesDataSource } from "../types/dataSource";
import { CoverArt } from "../renderer/CoverArt";
import { PageThumbnailCanvas } from "../renderer/PageThumbnailCanvas";
import { cn } from "./cn";
import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  FolderIcon,
  GridIcon,
  ListIcon,
  NotebookIcon,
  RefreshIcon,
  SearchIcon,
  UploadIcon,
} from "./icons";

export type LibrarySortKey = "modified_desc" | "modified_asc" | "title_asc" | "created_desc";
export type LibraryViewMode = "grid" | "list";

export interface AbelNotesLibraryProps {
  dataSource: AbelNotesDataSource;
  onSelectNotebook: (notebook: NotebookMetadata) => void;
  /** Optional handler to import .abelnote / .ncnote files dropped or selected by user */
  onImportFiles?: (files: File[]) => Promise<void>;
  /** Optional extra control node in the top-right toolbar */
  headerActions?: React.ReactNode;
  className?: string;
}

const dateFormatter = new Intl.DateTimeFormat("zh-TW", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin >= 0 && diffMin < 1) return "剛剛";
  if (diffMin >= 1 && diffMin < 60) return `${diffMin} 分鐘前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr >= 1 && diffHr < 24) return `${diffHr} 小時前`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay >= 1 && diffDay < 7) return `${diffDay} 天前`;
  return dateFormatter.format(d);
}

const SORT_LABELS: Record<LibrarySortKey, string> = {
  modified_desc: "最近修改",
  modified_asc: "最早修改",
  title_asc: "標題排序",
  created_desc: "最新建立",
};

export function AbelNotesLibrary({
  dataSource,
  onSelectNotebook,
  onImportFiles,
  headerActions,
  className = "",
}: AbelNotesLibraryProps) {
  const [items, setItems] = useState<NotebookMetadata[]>([]);
  const [folders, setFolders] = useState<LibraryFolders>({
    version: 1,
    folders: [],
    assignments: {},
  });
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<LibrarySortKey>("modified_desc");
  const [viewMode, setViewMode] = useState<LibraryViewMode>("grid");
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [showAllSketches, setShowAllSketches] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cat = await dataSource.listCatalog();
      setItems(cat.items);
      setFolders(cat.folders);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法讀取筆記目錄");
    } finally {
      setLoading(false);
    }
  }, [dataSource]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  // Reset invalid folder selection if folders changed
  useEffect(() => {
    if (selectedFolderId && !folders.folders.some((f) => f.id === selectedFolderId)) {
      setSelectedFolderId(null);
    }
  }, [folders.folders, selectedFolderId]);

  // Close sort dropdown on outside click
  useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [sortMenuOpen]);

  const filteredItems = useMemo(() => {
    const trimmed = query.trim().toLocaleLowerCase("zh-TW");
    const list = items.filter((item) => {
      if (selectedFolderId !== null) {
        const assigned = folders.assignments[item.id] ?? null;
        if (assigned !== selectedFolderId) return false;
      }
      if (!trimmed) return true;
      const haystacks = [
        item.title,
        item.author ?? "",
        item.description ?? "",
        ...item.tags,
        ...item.chapters.map((c) => c.title),
      ];
      return haystacks.some((h) => h.toLocaleLowerCase("zh-TW").includes(trimmed));
    });

    list.sort((a, b) => {
      switch (sortKey) {
        case "modified_asc":
          return Date.parse(a.modifiedAt) - Date.parse(b.modifiedAt);
        case "title_asc":
          return a.title.localeCompare(b.title, "zh-TW");
        case "created_desc":
          return Date.parse(b.createdAt) - Date.parse(a.createdAt);
        case "modified_desc":
        default:
          return Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt);
      }
    });

    return list;
  }, [folders.assignments, items, query, selectedFolderId, sortKey]);

  const sketches = useMemo(
    () => filteredItems.filter((item) => isInfiniteSketch(item)),
    [filteredItems],
  );
  const notebooks = useMemo(
    () => filteredItems.filter((item) => !isInfiniteSketch(item)),
    [filteredItems],
  );

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!onImportFiles) return;
    e.preventDefault();
    setDraggingOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!onImportFiles) return;
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDraggingOver(false);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    if (!onImportFiles) return;
    e.preventDefault();
    setDraggingOver(false);
    const files = Array.from(e.dataTransfer.files).filter((f) => {
      const lower = f.name.toLowerCase();
      return lower.endsWith(".abelnote") || lower.endsWith(".ncnote");
    });
    if (files.length > 0) {
      await onImportFiles(files);
      await loadCatalog();
    }
  };

  const visibleSketches = showAllSketches ? sketches : sketches.slice(0, 6);

  return (
    <div
      className={cn(
        "relative min-h-full w-full bg-white text-[#181818]",
        className,
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag-and-drop overlay */}
      {draggingOver && (
        <div className="pointer-events-none fixed inset-6 z-50 flex items-center justify-center rounded-[32px] bg-white/92 ring-2 ring-[#181818]">
          <div className="flex items-center gap-3 text-[18px] font-semibold text-[#181818]">
            <UploadIcon />
            <span>放開以開啟 .abelnote / .ncnote</span>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-[1440px] px-6 py-10 sm:px-12 sm:py-14">
        {/* Top Header & Controls */}
        <header className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-baseline gap-4">
            <h1 className="text-[18px] font-bold tracking-tight text-[#181818]">
              AbelNotes
            </h1>
            {!loading && !error && (
              <span className="text-[14px] font-normal tabular-nums text-[#6A6A6A]">
                {filteredItems.length}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Search input */}
            <div className="relative min-w-[200px] flex-1 sm:w-64 sm:flex-initial">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[#6A6A6A]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜尋筆記"
                aria-label="搜尋筆記"
                className="h-10 w-full rounded-[12px] bg-[#F5F5F5] pr-9 pl-10 text-[14px] font-normal text-[#181818] placeholder:text-[#6A6A6A] focus:bg-[#EFEFEF] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="清除搜尋"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[8px] p-1 text-[#6A6A6A] hover:text-[#181818]"
                >
                  <CloseIcon />
                </button>
              )}
            </div>

            {/* Sort menu */}
            <div ref={sortMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setSortMenuOpen((prev) => !prev)}
                className="inline-flex h-10 items-center gap-1 rounded-[12px] px-3 text-[14px] font-medium text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818]"
              >
                <span>{SORT_LABELS[sortKey]}</span>
                <ChevronDownIcon />
              </button>

              {sortMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-2 w-40 rounded-[16px] bg-white p-2 ring-1 ring-black/8"
                >
                  {(Object.keys(SORT_LABELS) as LibrarySortKey[]).map((key) => {
                    const active = key === sortKey;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setSortKey(key);
                          setSortMenuOpen(false);
                        }}
                        className={cn(
                          "flex h-9 w-full items-center justify-between rounded-[10px] px-3 text-[14px] transition-colors",
                          active
                            ? "bg-[#F5F5F5] font-medium text-[#181818]"
                            : "font-normal text-[#6A6A6A] hover:bg-[#FAFAFA] hover:text-[#181818]",
                        )}
                      >
                        <span>{SORT_LABELS[key]}</span>
                        {active && <CheckIcon />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* View mode toggle */}
            <div className="inline-flex h-10 items-center rounded-[12px] bg-[#F5F5F5] p-1">
              <button
                type="button"
                aria-label="網格檢視"
                aria-pressed={viewMode === "grid"}
                onClick={() => setViewMode("grid")}
                className={cn(
                  "inline-flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors",
                  viewMode === "grid"
                    ? "bg-white text-[#181818]"
                    : "text-[#6A6A6A] hover:text-[#181818]",
                )}
              >
                <GridIcon />
              </button>
              <button
                type="button"
                aria-label="列表檢視"
                aria-pressed={viewMode === "list"}
                onClick={() => setViewMode("list")}
                className={cn(
                  "inline-flex h-8 w-8 items-center justify-center rounded-[8px] transition-colors",
                  viewMode === "list"
                    ? "bg-white text-[#181818]"
                    : "text-[#6A6A6A] hover:text-[#181818]",
                )}
              >
                <ListIcon />
              </button>
            </div>

            {/* Optional Import .abelnote */}
            {onImportFiles && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".abelnote,.ncnote"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    const files = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (files.length > 0) {
                      await onImportFiles(files);
                      await loadCatalog();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[12px] px-3 text-[14px] font-medium text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818]"
                >
                  <UploadIcon />
                  <span className="hidden sm:inline">開啟檔案</span>
                </button>
              </>
            )}

            {/* Reload */}
            <button
              type="button"
              onClick={() => void loadCatalog()}
              disabled={loading}
              aria-label="重新載入"
              className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818] disabled:opacity-40"
            >
              <RefreshIcon className={loading ? "animate-spin" : ""} />
            </button>

            {headerActions}
          </div>
        </header>

        {/* Folder pills (shown when folders exist in folders.json) */}
        {folders.folders.length > 0 && (
          <nav
            aria-label="筆記資料夾"
            className="mt-8 flex items-center gap-2 overflow-x-auto pb-1"
          >
            <button
              type="button"
              onClick={() => setSelectedFolderId(null)}
              className={cn(
                "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[20px] px-4 text-[14px] transition-colors",
                selectedFolderId === null
                  ? "bg-[#181818] font-medium text-white"
                  : "bg-[#F5F5F5] font-normal text-[#6A6A6A] hover:text-[#181818]",
              )}
            >
              <span>全部</span>
            </button>
            {folders.folders.map((folder) => {
              const active = selectedFolderId === folder.id;
              return (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => setSelectedFolderId(folder.id)}
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[20px] px-4 text-[14px] transition-colors",
                    active
                      ? "bg-[#181818] font-medium text-white"
                      : "bg-[#F5F5F5] font-normal text-[#6A6A6A] hover:text-[#181818]",
                  )}
                >
                  <FolderIcon />
                  <span>{folder.name}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Loading / Error / Empty / Content */}
        {loading ? (
          <div className="flex min-h-[360px] items-center justify-center">
            <span className="text-[14px] text-[#6A6A6A]">載入中…</span>
          </div>
        ) : error ? (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-4">
            <p className="text-[16px] font-medium text-[#181818]">{error}</p>
            <button
              type="button"
              onClick={() => void loadCatalog()}
              className="h-10 rounded-[12px] bg-[#181818] px-5 text-[14px] font-medium text-white transition-opacity hover:opacity-90"
            >
              重試
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-3">
            <NotebookIcon className="text-[#6A6A6A]" />
            <p className="text-[16px] font-normal text-[#6A6A6A]">
              {query ? "沒有符合的筆記" : "尚無筆記"}
            </p>
          </div>
        ) : viewMode === "list" ? (
          <section className="mt-12">
            <div className="flex flex-col gap-1">
              {filteredItems.map((note) => {
                const sketch = isInfiniteSketch(note);
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onSelectNotebook(note)}
                    className="group flex w-full items-center gap-4 rounded-[16px] px-4 py-3 text-left transition-colors hover:bg-[#F7F7F7] focus-visible:bg-[#F7F7F7] focus-visible:outline-none"
                  >
                    {sketch ? (
                      <PageThumbnailCanvas
                        dataSource={dataSource}
                        notebookId={note.id}
                        pageNumber={1}
                        framing="content"
                        className="h-12 w-16 shrink-0 rounded-[8px] ring-1 ring-black/8"
                      />
                    ) : (
                      <CoverArt
                        title={note.title}
                        coverColor={note.coverColor}
                        coverStyle={note.coverStyle}
                        paperType={note.paperType}
                        compact
                        className="h-12 w-9 shrink-0 rounded-[6px] ring-1 ring-black/10"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16px] font-medium text-[#181818]">
                        {note.title}
                      </p>
                      {note.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-2">
                          {note.tags.slice(0, 4).map((tag) => (
                            <span key={tag} className="text-[14px] text-[#6A6A6A]">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="hidden w-20 text-right text-[14px] tabular-nums text-[#6A6A6A] sm:block">
                      {sketch ? "速寫" : `${note.pageCount} 頁`}
                    </span>
                    <span className="w-28 text-right text-[14px] tabular-nums text-[#6A6A6A]">
                      {formatShortDate(note.modifiedAt)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          <div className="mt-12 space-y-16">
            {/* 1. Sketches (Infinite Canvas) Shelf */}
            {sketches.length > 0 && (
              <section aria-label="速寫">
                <div className="mb-6 flex items-baseline justify-between">
                  <div className="flex items-baseline gap-3">
                    <h2 className="text-[18px] font-semibold text-[#181818]">速寫</h2>
                    <span className="text-[14px] tabular-nums text-[#6A6A6A]">
                      {sketches.length}
                    </span>
                  </div>
                  {sketches.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSketches((prev) => !prev)}
                      className="text-[14px] font-medium text-[#6A6A6A] transition-colors hover:text-[#181818]"
                    >
                      {showAllSketches ? "收起" : "顯示全部"}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleSketches.map((sketch) => (
                    <button
                      key={sketch.id}
                      type="button"
                      onClick={() => onSelectNotebook(sketch)}
                      className="group flex flex-col text-left focus-visible:outline-none"
                    >
                      <PageThumbnailCanvas
                        dataSource={dataSource}
                        notebookId={sketch.id}
                        pageNumber={1}
                        framing="content"
                        className="aspect-[16/10] w-full rounded-[16px] ring-1 ring-black/8 transition-transform duration-200 group-hover:-translate-y-1 group-focus-visible:ring-2 group-focus-visible:ring-[#181818]"
                      />
                      <div className="mt-3 flex items-baseline justify-between gap-3 px-1">
                        <span className="truncate text-[16px] font-medium text-[#181818]">
                          {sketch.title}
                        </span>
                        <span className="shrink-0 text-[14px] tabular-nums text-[#6A6A6A]">
                          {formatShortDate(sketch.modifiedAt)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* 2. Notebooks Cover Wall */}
            {notebooks.length > 0 && (
              <section aria-label="筆記本">
                <div className="mb-6 flex items-baseline gap-3">
                  <h2 className="text-[18px] font-semibold text-[#181818]">筆記本</h2>
                  <span className="text-[14px] tabular-nums text-[#6A6A6A]">
                    {notebooks.length}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {notebooks.map((nb) => (
                    <button
                      key={nb.id}
                      type="button"
                      onClick={() => onSelectNotebook(nb)}
                      className="group flex flex-col text-left focus-visible:outline-none"
                    >
                      <CoverArt
                        title={nb.title}
                        coverColor={nb.coverColor}
                        coverStyle={nb.coverStyle}
                        paperType={nb.paperType}
                        className="aspect-[595/842] w-full rounded-r-[14px] rounded-l-[6px] ring-1 ring-black/10 transition-transform duration-200 group-hover:-translate-y-1 group-focus-visible:ring-2 group-focus-visible:ring-[#181818]"
                      />
                      <div className="mt-3 px-1">
                        <p className="truncate text-[14px] font-medium text-[#181818]">
                          {nb.title}
                        </p>
                        <p className="mt-1 text-[14px] tabular-nums text-[#6A6A6A]">
                          {nb.pageCount} 頁 · {formatShortDate(nb.modifiedAt)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
