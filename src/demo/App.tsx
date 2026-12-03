import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type InputHTMLAttributes,
} from "react";
import {
  AbelNotesViewer,
  BrowserBundleDataSource,
  HttpAbelNotesDataSource,
} from "../lib";
import {
  BookOpenIcon,
  CloseIcon,
  FolderOpenIcon,
  UploadIcon,
} from "../lib/components/icons";
import { ShowcaseAbelNotesDataSource } from "./showcaseDataSource";

type DemoMode = "bundle" | "showcase" | "local";

const DIRECTORY_INPUT_ATTRS = {
  webkitdirectory: "",
  directory: "",
} as unknown as InputHTMLAttributes<HTMLInputElement>;

export default function App() {
  const bundleSource = useMemo(() => new BrowserBundleDataSource(), []);
  const showcaseSource = useMemo(() => new ShowcaseAbelNotesDataSource(), []);
  const localDevSource = useMemo(
    () => new HttpAbelNotesDataSource({ baseUrl: "/api/abel-notes" }),
    [],
  );

  const [mode, setMode] = useState<DemoMode>(() => {
    const m = new URLSearchParams(window.location.search).get("mode");
    if (m === "showcase") return "showcase";
    if (m === "local" && import.meta.env.DEV) return "local";
    return "bundle";
  });
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(
    () => new URLSearchParams(window.location.search).get("note") || null,
  );
  const [bundleRevision, setBundleRevision] = useState(0);
  const [bundleCount, setBundleCount] = useState(0);
  const [isParsing, setIsParsing] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const folderInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleIngestResult = useCallback(
    async (ingestFn: () => Promise<{ totalNotebooks: number; addedNotebooks: number }>) => {
      setIsParsing(true);
      setNotice(null);
      try {
        const result = await ingestFn();
        setBundleCount(result.totalNotebooks);
        setBundleRevision((r) => r + 1);
        if (result.totalNotebooks === 0) {
          setNotice("未在檔案中找到有效的 AbelNotes 筆記（metadata.json / .abelnote / .ncnote）。");
        } else {
          setMode("bundle");
          if (result.totalNotebooks === 1 && result.addedNotebooks === 1) {
            const cat = await bundleSource.listCatalog();
            if (cat.items.length === 1) {
              setSelectedNoteId(cat.items[0].id);
            }
          }
        }
      } catch (err) {
        setNotice(err instanceof Error ? err.message : "檔案解析失敗，請確認格式是否正確。");
      } finally {
        setIsParsing(false);
      }
    },
    [bundleSource],
  );

  const handleDrop = useCallback(
    async (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragOver(false);
      await handleIngestResult(() => bundleSource.addDataTransfer(e.dataTransfer));
    },
    [bundleSource, handleIngestResult],
  );

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  };

  const handleClearBundle = () => {
    bundleSource.clear();
    setBundleCount(0);
    setSelectedNoteId(null);
    setBundleRevision((r) => r + 1);
    setNotice(null);
    setMode("bundle");
  };

  const hiddenInputs = (
    <>
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...DIRECTORY_INPUT_ATTRS}
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            void handleIngestResult(() => bundleSource.addFileList(files));
          }
          e.target.value = "";
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".zip,.abelnote,.ncnote"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            void handleIngestResult(() => bundleSource.addFileList(files));
          }
          e.target.value = "";
        }}
      />
    </>
  );

  const showLanding = mode === "bundle" && bundleCount === 0;

  if (showLanding) {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="flex min-h-screen w-full flex-col items-center justify-center bg-white px-6 py-12 text-[#181818]"
      >
        {hiddenInputs}

        <div className="w-full max-w-2xl">
          <div className="mb-10 flex items-baseline justify-between">
            <h1 className="text-[18px] font-bold tracking-tight text-[#181818]">
              AbelNotes Viewer
            </h1>
            <div className="flex items-center gap-4">
              <a
                href="https://www.npmjs.com/package/abelnotes-viewer"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[14px] font-normal text-[#6A6A6A] transition-colors hover:text-[#181818]"
              >
                npm
              </a>
              <a
                href="https://github.com/saingchildren/abelnotes-viewer"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[14px] font-normal text-[#6A6A6A] transition-colors hover:text-[#181818]"
              >
                GitHub
              </a>
            </div>
          </div>

          {/* Primary Dropzone */}
          <div
            className={`flex flex-col items-center justify-center rounded-[28px] border-2 border-dashed px-8 py-16 text-center transition-colors sm:px-12 sm:py-20 ${
              isDragOver
                ? "border-[#181818] bg-[#F5F5F5]"
                : "border-[#D4D4D4] bg-[#FAFAFA]"
            }`}
          >
            <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-[16px] bg-white text-[#181818] ring-1 ring-black/8">
              <UploadIcon />
            </div>

            <p className="text-[18px] font-semibold tracking-tight text-[#181818]">
              {isParsing ? "正在解析筆記…" : "拖放筆記資料夾、ZIP 或 .abelnote 至此"}
            </p>
            <p className="mt-2 text-[14px] text-[#6A6A6A]">
              支援完整 AbelNotes 目錄（含 _delta、folders.json）、匯出之 .zip 與單本 .abelnote / .ncnote
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                disabled={isParsing}
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex h-11 items-center gap-2 rounded-[14px] bg-[#181818] px-5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                <FolderOpenIcon />
                <span>選擇資料夾</span>
              </button>

              <button
                type="button"
                disabled={isParsing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-11 items-center gap-2 rounded-[14px] bg-white px-5 text-[14px] font-medium text-[#181818] ring-1 ring-black/12 transition-colors hover:bg-[#F5F5F5] disabled:opacity-40"
              >
                <UploadIcon />
                <span>選擇 ZIP / 筆記檔</span>
              </button>

              <button
                type="button"
                disabled={isParsing}
                onClick={() => {
                  setNotice(null);
                  setSelectedNoteId(null);
                  setMode("showcase");
                }}
                className="inline-flex h-11 items-center gap-2 rounded-[14px] px-4 text-[14px] font-medium text-[#6A6A6A] transition-colors hover:bg-[#EFEFEF] hover:text-[#181818] disabled:opacity-40"
              >
                <BookOpenIcon />
                <span>試看展示範例</span>
              </button>

              {import.meta.env.DEV && (
                <button
                  type="button"
                  disabled={isParsing}
                  onClick={() => {
                    setNotice(null);
                    setSelectedNoteId(null);
                    setMode("local");
                  }}
                  className="inline-flex h-11 items-center rounded-[14px] px-4 text-[14px] font-normal text-[#6A6A6A] transition-colors hover:bg-[#EFEFEF] hover:text-[#181818]"
                >
                  讀取本地開發目錄
                </button>
              )}
            </div>

            {notice && (
              <p className="mt-6 text-[14px] font-medium text-[#B42318]" role="alert">
                {notice}
              </p>
            )}
          </div>

          <p className="mt-8 text-center text-[14px] text-[#6A6A6A]">
            所有解析與渲染皆於瀏覽器本地端完成，筆記不會上傳至任何伺服器。
          </p>
        </div>
      </div>
    );
  }

  const activeDataSource =
    mode === "showcase"
      ? showcaseSource
      : mode === "local"
        ? localDevSource
        : bundleSource;

  const headerActions = (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => folderInputRef.current?.click()}
        className="inline-flex h-10 items-center gap-1.5 rounded-[12px] px-3 text-[14px] font-medium text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818]"
      >
        <FolderOpenIcon />
        <span className="hidden sm:inline">開啟資料夾</span>
      </button>

      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="inline-flex h-10 items-center gap-1.5 rounded-[12px] px-3 text-[14px] font-medium text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818]"
      >
        <UploadIcon />
        <span className="hidden sm:inline">開啟 ZIP</span>
      </button>

      {mode === "showcase" ? (
        <button
          type="button"
          onClick={() => {
            setSelectedNoteId(null);
            setMode("bundle");
          }}
          className="inline-flex h-10 items-center gap-1.5 rounded-[12px] bg-[#F5F5F5] px-3 text-[14px] font-medium text-[#181818] transition-colors hover:bg-[#EAEAEA]"
        >
          <span>{bundleCount > 0 ? "返回已匯入筆記" : "返回上傳"}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClearBundle}
          aria-label="清空並重新選擇"
          className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] text-[#6A6A6A] transition-colors hover:bg-[#F5F5F5] hover:text-[#181818]"
        >
          <CloseIcon />
        </button>
      )}
    </div>
  );

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-screen w-screen overflow-y-auto bg-white"
    >
      {hiddenInputs}

      {isDragOver && (
        <div className="pointer-events-none fixed inset-6 z-50 flex items-center justify-center rounded-[32px] bg-white/92 ring-2 ring-[#181818]">
          <div className="flex items-center gap-3 text-[18px] font-semibold text-[#181818]">
            <UploadIcon />
            <span>放開以匯入資料夾、ZIP 或 .abelnote</span>
          </div>
        </div>
      )}

      <AbelNotesViewer
        key={`${mode}-${bundleRevision}`}
        dataSource={activeDataSource}
        selectedNotebookId={selectedNoteId}
        onSelectedNotebookIdChange={setSelectedNoteId}
        enableFileImport={false}
        libraryHeaderActions={headerActions}
        className="min-h-full w-full"
      />
    </div>
  );
}
