import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PageFormatTooNewError } from "../codec/pageCodec";
import { PageThumbnailCanvas } from "../renderer/PageThumbnailCanvas";
import type { RectBox } from "../renderer/geometry";
import {
  isInfiniteSketch,
  type Chapter,
  type PageData,
  type PageEntry,
} from "../types/abelnote";
import type {
  AbelNoteDocumentBundle,
  AbelNotesDataSource,
} from "../types/dataSource";
import { cn } from "./cn";
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  DownloadIcon,
  ExpandIcon,
  FocusIcon,
  MinimizeIcon,
  MinusIcon,
  PlusIcon,
  SearchIcon,
  SidebarLeftIcon,
} from "./icons";
import { PageStage, type PageStageHandle } from "./PageStage";

export interface AbelNoteReaderProps {
  dataSource: AbelNotesDataSource;
  notebookId: string;
  initialPageNumber?: number;
  onBack?: () => void;
  className?: string;
}

interface SearchMatch {
  pageNumber: number;
  box: RectBox;
  snippet: string;
}

function collectPageSearchMatches(page: PageData, queryLower: string): RectBox[] {
  if (!queryLower) return [];
  const boxes: RectBox[] = [];

  for (const el of page.layers.content) {
    if (el.type === "text" && el.data.content.toLocaleLowerCase("zh-TW").includes(queryLower)) {
      boxes.push({
        x: el.data.x,
        y: el.data.y,
        width: el.data.width,
        height: Math.max(el.data.height, el.data.fontSize * 1.4),
      });
    } else if (el.type === "math" && el.data.latex.toLowerCase().includes(queryLower)) {
      boxes.push({
        x: el.data.x,
        y: el.data.y,
        width: el.data.width,
        height: el.data.height,
      });
    }
  }

  if (page.pdfTextLayer) {
    for (const run of page.pdfTextLayer.runs) {
      if (run.text.toLocaleLowerCase("zh-TW").includes(queryLower)) {
        boxes.push({
          x: run.x,
          y: run.y,
          width: run.width,
          height: run.height,
        });
      }
    }
  }

  return boxes;
}

export function AbelNoteReader({
  dataSource,
  notebookId,
  initialPageNumber = 1,
  onBack,
  className = "",
}: AbelNoteReaderProps) {
  const stageRef = useRef<PageStageHandle>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [bundle, setBundle] = useState<AbelNoteDocumentBundle | null>(null);
  const [currentPageNumber, setCurrentPageNumber] = useState<number>(initialPageNumber);
  const [pageCache, setPageCache] = useState<Map<number, PageData>>(() => new Map());
  const [docLoading, setDocLoading] = useState(true);
  const [pageLoading, setPageLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [presentationMode, setPresentationMode] = useState(false);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [fitMode, setFitMode] = useState<"page" | "content" | "custom">("page");

  // Find bar state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [searchingAllPages, setSearchingAllPages] = useState(false);

  // Load document metadata & page index
  const loadDocument = useCallback(async () => {
    setDocLoading(true);
    setErrorMessage(null);
    setPageCache(new Map());
    try {
      const docBundle = await dataSource.getDocument(notebookId);
      setBundle(docBundle);
      const pages = docBundle.document.pages;
      if (pages.length > 0) {
        const requested = pages.find((p) => p.pageNumber === initialPageNumber);
        setCurrentPageNumber(requested ? requested.pageNumber : pages[0].pageNumber);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "無法開啟筆記");
    } finally {
      setDocLoading(false);
    }
  }, [dataSource, initialPageNumber, notebookId]);

  useEffect(() => {
    void loadDocument();
  }, [loadDocument]);

  // Load current page + prefetch adjacent pages
  useEffect(() => {
    if (!bundle) return;
    const pages = bundle.document.pages;
    if (pages.length === 0) return;

    let active = true;
    const ensurePage = async (pageNum: number, isPrimary: boolean) => {
      if (pageCache.has(pageNum)) return;
      if (isPrimary) setPageLoading(true);
      try {
        const loaded = await dataSource.getPage(notebookId, pageNum);
        if (!active) return;
        setPageCache((prev) => {
          const next = new Map(prev);
          next.set(pageNum, loaded);
          return next;
        });
      } catch (err) {
        if (!active || !isPrimary) return;
        if (err instanceof PageFormatTooNewError) {
          setErrorMessage(`此頁面使用了較新的格式（v${err.version}）`);
        } else {
          setErrorMessage(err instanceof Error ? err.message : "無法讀取頁面");
        }
      } finally {
        if (active && isPrimary) setPageLoading(false);
      }
    };

    void ensurePage(currentPageNumber, true);

    // Prefetch adjacent pages quietly
    const idx = pages.findIndex((p) => p.pageNumber === currentPageNumber);
    if (idx > 0) void ensurePage(pages[idx - 1].pageNumber, false);
    if (idx >= 0 && idx + 1 < pages.length) void ensurePage(pages[idx + 1].pageNumber, false);

    return () => {
      active = false;
    };
  }, [bundle, currentPageNumber, dataSource, notebookId, pageCache]);

  const pages = useMemo(() => bundle?.document.pages ?? [], [bundle]);
  const currentIndex = useMemo(
    () => pages.findIndex((p) => p.pageNumber === currentPageNumber),
    [currentPageNumber, pages],
  );
  const currentPage = pageCache.get(currentPageNumber) ?? null;
  const isSketch = bundle ? isInfiniteSketch(bundle.notebook) : false;
  const hasMultiplePages = pages.length > 1;

  // Group pages by chapters if chapters exist
  const chapterGroups = useMemo(() => {
    if (!bundle) return [];
    const chapters: Chapter[] = bundle.notebook.chapters;
    if (chapters.length === 0) {
      return [{ id: "__all__", title: "", pages }];
    }

    const pageById = new Map<string, PageEntry>(pages.map((p) => [p.pageId, p]));
    const assignedIds = new Set<string>();
    const groups: Array<{ id: string; title: string; pages: PageEntry[] }> = [];

    for (const ch of chapters) {
      const chPages: PageEntry[] = [];
      // Match both chapter.pageIds and pageEntry.chapterId
      for (const pid of ch.pageIds) {
        const p = pageById.get(pid);
        if (p && !assignedIds.has(p.pageId)) {
          chPages.push(p);
          assignedIds.add(p.pageId);
        }
      }
      for (const p of pages) {
        if (p.chapterId === ch.id && !assignedIds.has(p.pageId)) {
          chPages.push(p);
          assignedIds.add(p.pageId);
        }
      }
      if (chPages.length > 0) {
        groups.push({ id: ch.id, title: ch.title, pages: chPages });
      }
    }

    const unassigned = pages.filter((p) => !assignedIds.has(p.pageId));
    if (unassigned.length > 0) {
      groups.push({
        id: "__unassigned__",
        title: groups.length > 0 ? "其他頁面" : "",
        pages: unassigned,
      });
    }

    return groups;
  }, [bundle, pages]);

  const activeChapterTitle = useMemo(() => {
    if (!bundle || bundle.notebook.chapters.length === 0 || currentIndex < 0) return null;
    const entry = pages[currentIndex];
    for (const grp of chapterGroups) {
      if (grp.title && grp.pages.some((p) => p.pageId === entry.pageId)) {
        return grp.title;
      }
    }
    return null;
  }, [bundle, chapterGroups, currentIndex, pages]);

  // Run cross-page search when findQuery changes
  useEffect(() => {
    const trimmed = findQuery.trim().toLocaleLowerCase("zh-TW");
    if (!findOpen || trimmed.length === 0 || !bundle) {
      setSearchMatches([]);
      setActiveMatchIdx(0);
      return;
    }

    let cancelled = false;
    setSearchingAllPages(true);

    (async () => {
      const allMatches: SearchMatch[] = [];
      for (const entry of bundle.document.pages) {
        let p = pageCache.get(entry.pageNumber);
        if (!p) {
          try {
            p = await dataSource.getPage(notebookId, entry.pageNumber);
            if (!cancelled && p) {
              const loadedPage = p;
              setPageCache((prev) => new Map(prev).set(entry.pageNumber, loadedPage));
            }
          } catch {
            continue;
          }
        }
        if (!p) continue;
        const boxes = collectPageSearchMatches(p, trimmed);
        for (const box of boxes) {
          allMatches.push({
            pageNumber: entry.pageNumber,
            box,
            snippet: `第 ${entry.pageNumber} 頁`,
          });
        }
      }
      if (!cancelled) {
        setSearchMatches(allMatches);
        setActiveMatchIdx(0);
        setSearchingAllPages(false);
        if (allMatches.length > 0) {
          setCurrentPageNumber(allMatches[0].pageNumber);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle, dataSource, findOpen, findQuery, notebookId]);

  const jumpToMatch = useCallback(
    (nextIdx: number) => {
      if (searchMatches.length === 0) return;
      const wrapped = ((nextIdx % searchMatches.length) + searchMatches.length) % searchMatches.length;
      setActiveMatchIdx(wrapped);
      const target = searchMatches[wrapped];
      if (target.pageNumber !== currentPageNumber) {
        setCurrentPageNumber(target.pageNumber);
      } else {
        stageRef.current?.focusRect(target.box);
      }
    },
    [currentPageNumber, searchMatches],
  );

  // Page-local search highlights
  const currentPageHighlights = useMemo(() => {
    const boxes: RectBox[] = [];
    let activeLocalIndex = -1;
    searchMatches.forEach((m, globalIdx) => {
      if (m.pageNumber === currentPageNumber) {
        if (globalIdx === activeMatchIdx) {
          activeLocalIndex = boxes.length;
        }
        boxes.push(m.box);
      }
    });
    return { boxes, activeLocalIndex };
  }, [activeMatchIdx, currentPageNumber, searchMatches]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
        return;
      }

      if (e.key === "Escape") {
        if (presentationMode) {
          setPresentationMode(false);
          return;
        }
        if (findOpen) {
          setFindOpen(false);
          setFindQuery("");
          return;
        }
        if (sidebarOpen) {
          setSidebarOpen(false);
          return;
        }
      }

      if (inInput) return;

      if (e.key === "ArrowLeft" || e.key === "PageUp") {
        if (currentIndex > 0) {
          e.preventDefault();
          setCurrentPageNumber(pages[currentIndex - 1].pageNumber);
        }
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        if (currentIndex >= 0 && currentIndex + 1 < pages.length) {
          e.preventDefault();
          setCurrentPageNumber(pages[currentIndex + 1].pageNumber);
        }
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        stageRef.current?.zoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        stageRef.current?.zoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        if (isSketch) {
          stageRef.current?.fitContent();
        } else {
          stageRef.current?.fitPage();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [currentIndex, findOpen, isSketch, pages, presentationMode, sidebarOpen]);

  if (docLoading) {
    return (
      <div className={cn("flex h-full min-h-[480px] items-center justify-center bg-white", className)}>
        <span className="text-[14px] text-[#6A6A6A]">載入筆記中…</span>
      </div>
    );
  }

  if (errorMessage || !bundle || pages.length === 0) {
    return (
      <div
        className={cn(
          "flex h-full min-h-[480px] flex-col items-center justify-center gap-4 bg-white px-6",
          className,
        )}
      >
        <p className="text-[16px] font-medium text-[#181818]">
          {errorMessage ?? "筆記內沒有可顯示的頁面"}
        </p>
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="h-10 rounded-[12px] bg-[#F5F5F5] px-4 text-[14px] font-medium text-[#181818] hover:bg-[#EAEAEA]"
            >
              返回列表
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadDocument()}
            className="h-10 rounded-[12px] bg-[#181818] px-5 text-[14px] font-medium text-white hover:opacity-90"
          >
            重試
          </button>
        </div>
      </div>
    );
  }

  const prevPage = currentIndex > 0 ? pages[currentIndex - 1] : null;
  const nextPage = currentIndex >= 0 && currentIndex + 1 < pages.length ? pages[currentIndex + 1] : null;

  return (
    <div className={cn("relative flex h-full min-h-0 w-full flex-col bg-white text-[#181818]", className)}>
      {/* Minimalist Top Bar (hidden in presentation mode) */}
      {!presentationMode && (
        <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-2 bg-white px-4 ring-1 ring-black/6 sm:px-6">
          {/* Left: Back + Sidebar Toggle + Title */}
          <div className="flex min-w-0 items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="返回書庫"
                className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-[#181818] transition-colors hover:bg-[#F5F5F5]"
              >
                <ArrowLeftIcon />
              </button>
            )}

            {hasMultiplePages && (
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-label="切換頁面縮圖側欄"
                aria-pressed={sidebarOpen}
                className={cn(
                  "inline-flex h-10 w-10 items-center justify-center rounded-[10px] transition-colors",
                  sidebarOpen
                    ? "bg-[#181818] text-white"
                    : "text-[#6A6A6A] hover:bg-[#F5F5F5] hover:text-[#181818]",
                )}
              >
                <SidebarLeftIcon />
              </button>
            )}

            <div className="ml-1 flex min-w-0 items-baseline gap-3">
              <h1 className="truncate text-[18px] font-semibold tracking-tight text-[#181818]">
                {bundle.notebook.title}
              </h1>
              {activeChapterTitle && activeChapterTitle !== "Chapter 1" && (
                <span className="hidden truncate text-[14px] font-normal text-[#6A6A6A] lg:inline">
                  {activeChapterTitle}
                </span>
              )}
            </div>
          </div>

          {/* Center: Multi-page Stepper */}
          {hasMultiplePages && (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={!prevPage}
                onClick={() => prevPage && setCurrentPageNumber(prevPage.pageNumber)}
                aria-label="上一頁"
                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] text-[#181818] transition-colors hover:bg-[#F5F5F5] disabled:opacity-30"
              >
                <ChevronLeftIcon />
              </button>
              <span className="min-w-[60px] text-center text-[14px] font-medium tabular-nums text-[#181818]">
                {currentIndex + 1} / {pages.length}
              </span>
              <button
                type="button"
                disabled={!nextPage}
                onClick={() => nextPage && setCurrentPageNumber(nextPage.pageNumber)}
                aria-label="下一頁"
                className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] text-[#181818] transition-colors hover:bg-[#F5F5F5] disabled:opacity-30"
              >
                <ChevronRightIcon />
              </button>
            </div>
          )}

          {/* Right: Zoom & Intent Actions */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => stageRef.current?.zoomOut()}
              aria-label="縮小"
              className="hidden h-9 w-9 items-center justify-center rounded-[10px] text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818] sm:inline-flex"
            >
              <MinusIcon />
            </button>

            <button
              type="button"
              onClick={() => {
                if (isSketch || fitMode === "page") {
                  stageRef.current?.fitContent();
                } else {
                  stageRef.current?.fitPage();
                }
              }}
              title="點擊切換適合頁面 / 聚焦內容"
              className="hidden h-9 min-w-[56px] items-center justify-center rounded-[10px] px-2 text-[14px] font-medium tabular-nums text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818] sm:inline-flex"
            >
              {zoomPercent}%
            </button>

            <button
              type="button"
              onClick={() => stageRef.current?.zoomIn()}
              aria-label="放大"
              className="hidden h-9 w-9 items-center justify-center rounded-[10px] text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818] sm:inline-flex"
            >
              <PlusIcon />
            </button>

            <button
              type="button"
              onClick={() => {
                if (isSketch) {
                  stageRef.current?.fitContent();
                } else if (fitMode === "content") {
                  stageRef.current?.fitPage();
                } else {
                  stageRef.current?.fitContent();
                }
              }}
              aria-label="聚焦內容"
              className={cn(
                "inline-flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors",
                fitMode === "content"
                  ? "bg-[#F5F5F5] text-[#181818]"
                  : "text-[#6A6A6A] hover:bg-[#F5F5F5] hover:text-[#181818]",
              )}
            >
              <FocusIcon />
            </button>

            <button
              type="button"
              onClick={() => {
                setFindOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    window.setTimeout(() => searchInputRef.current?.focus(), 20);
                  } else {
                    setFindQuery("");
                  }
                  return next;
                });
              }}
              aria-label="搜尋內文"
              aria-pressed={findOpen}
              className={cn(
                "inline-flex h-9 w-9 items-center justify-center rounded-[10px] transition-colors",
                findOpen
                  ? "bg-[#181818] text-white"
                  : "text-[#6A6A6A] hover:bg-[#F5F5F5] hover:text-[#181818]",
              )}
            >
              <SearchIcon />
            </button>

            <button
              type="button"
              onClick={() =>
                stageRef.current?.exportPng(
                  `${bundle.notebook.title.replace(/[\\/:*?"<>|]+/g, "_")}-p${currentPageNumber}.png`,
                )
              }
              aria-label="匯出 PNG"
              className="hidden h-9 w-9 items-center justify-center rounded-[10px] text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818] md:inline-flex"
            >
              <DownloadIcon />
            </button>

            <button
              type="button"
              onClick={() => setPresentationMode(true)}
              aria-label="演示模式"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818]"
            >
              <ExpandIcon />
            </button>
          </div>
        </header>
      )}

      {/* Floating Exit Button in Presentation Mode (intent-shown on hover/focus) */}
      {presentationMode && (
        <div className="group fixed top-4 right-4 z-40">
          <button
            type="button"
            onClick={() => setPresentationMode(false)}
            aria-label="結束演示模式"
            className="inline-flex h-10 items-center gap-2 rounded-[20px] bg-[#181818]/75 px-4 text-[14px] font-medium text-white opacity-40 backdrop-blur-sm transition-opacity hover:opacity-100 focus:opacity-100"
          >
            <MinimizeIcon />
            <span>結束演示</span>
          </button>
        </div>
      )}

      {/* Floating In-Notebook Find Bar */}
      {findOpen && !presentationMode && (
        <div className="absolute top-18 right-4 z-30 flex items-center gap-2 rounded-[16px] bg-white px-3 py-2 ring-1 ring-black/10 sm:right-6">
          <SearchIcon className="text-[#6A6A6A]" />
          <input
            ref={searchInputRef}
            type="search"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                jumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
              }
            }}
            placeholder="搜尋文字或公式"
            className="h-8 w-40 bg-transparent text-[14px] text-[#181818] placeholder:text-[#6A6A6A] focus:outline-none sm:w-52"
          />
          {findQuery.trim().length > 0 && (
            <span className="text-[14px] tabular-nums text-[#6A6A6A]">
              {searchingAllPages
                ? "…"
                : searchMatches.length === 0
                  ? "0"
                  : `${activeMatchIdx + 1}/${searchMatches.length}`}
            </span>
          )}
          <button
            type="button"
            disabled={searchMatches.length === 0}
            onClick={() => jumpToMatch(activeMatchIdx - 1)}
            aria-label="上一個符合項目"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[#6A6A6A] hover:bg-[#F5F5F5] hover:text-[#181818] disabled:opacity-30"
          >
            <ChevronUpIcon />
          </button>
          <button
            type="button"
            disabled={searchMatches.length === 0}
            onClick={() => jumpToMatch(activeMatchIdx + 1)}
            aria-label="下一個符合項目"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[#6A6A6A] hover:bg-[#F5F5F5] hover:text-[#181818] disabled:opacity-30"
          >
            <ChevronDownIcon />
          </button>
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              setFindQuery("");
            }}
            aria-label="關閉搜尋"
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-[#6A6A6A] hover:bg-[#F5F5F5] hover:text-[#181818]"
          >
            <CloseIcon />
          </button>
        </div>
      )}

      {/* Body: Optional Chapters/Pages Sidebar + Main Canvas Stage */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {sidebarOpen && !presentationMode && hasMultiplePages && (
          <>
            {/* Mobile backdrop */}
            <div
              className="fixed inset-0 z-20 bg-black/20 md:hidden"
              onClick={() => setSidebarOpen(false)}
            />
            <aside
              aria-label="章節與頁面列表"
              className="absolute inset-y-0 left-0 z-30 w-64 shrink-0 overflow-y-auto bg-white px-4 py-6 ring-1 ring-black/6 md:static"
            >
              <div className="space-y-8">
                {chapterGroups.map((group) => (
                  <div key={group.id}>
                    {group.title && (
                      <h3 className="mb-4 px-2 text-[14px] font-semibold text-[#181818]">
                        {group.title}
                      </h3>
                    )}
                    <div className="space-y-4">
                      {group.pages.map((entry) => {
                        const isActive = entry.pageNumber === currentPageNumber;
                        return (
                          <button
                            key={entry.pageId}
                            type="button"
                            onClick={() => {
                              setCurrentPageNumber(entry.pageNumber);
                              if (window.innerWidth < 768) {
                                setSidebarOpen(false);
                              }
                            }}
                            className="group flex w-full flex-col items-center text-left focus-visible:outline-none"
                          >
                            <PageThumbnailCanvas
                              dataSource={dataSource}
                              notebookId={notebookId}
                              pageNumber={entry.pageNumber}
                              initialPage={pageCache.get(entry.pageNumber) ?? null}
                              framing={isSketch ? "content" : "sheet"}
                              style={{
                                aspectRatio: isSketch
                                  ? "16 / 10"
                                  : `${entry.width} / ${entry.height}`,
                              }}
                              className={cn(
                                "w-40 rounded-[10px] transition-all",
                                isActive
                                  ? "ring-2 ring-[#181818]"
                                  : "ring-1 ring-black/10 group-hover:ring-black/30",
                              )}
                            />
                            <span
                              className={cn(
                                "mt-2 text-[14px] tabular-nums",
                                isActive
                                  ? "font-semibold text-[#181818]"
                                  : "font-normal text-[#6A6A6A]",
                              )}
                            >
                              {entry.pageNumber}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </aside>
          </>
        )}

        {/* Main Canvas Viewport */}
        <main className="relative min-h-0 flex-1 overflow-hidden">
          {currentPage ? (
            <PageStage
              ref={stageRef}
              dataSource={dataSource}
              notebookId={notebookId}
              page={currentPage}
              infiniteCanvas={isSketch}
              pdfSources={bundle.pdfSources}
              searchHighlights={currentPageHighlights.boxes}
              activeHighlightIndex={currentPageHighlights.activeLocalIndex}
              onZoomChange={(pct, mode) => {
                setZoomPercent(pct);
                setFitMode(mode);
              }}
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-[#F5F5F5]">
              <span className="text-[14px] text-[#6A6A6A]">
                {pageLoading ? "讀取頁面中…" : "無法顯示頁面"}
              </span>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
