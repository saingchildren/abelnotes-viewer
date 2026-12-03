import { useEffect, useMemo, useState } from "react";
import {
  AbelNotesViewer,
  CompositeAbelNotesDataSource,
  HttpAbelNotesDataSource,
} from "../lib";
import { ShowcaseAbelNotesDataSource } from "./showcaseDataSource";

type SourceMode = "local" | "combined" | "showcase";

function readInitialMode(): SourceMode {
  const m = new URLSearchParams(window.location.search).get("mode");
  if (m === "combined" || m === "showcase" || m === "local") return m;
  return "local";
}

function readInitialNote(): string | null {
  return new URLSearchParams(window.location.search).get("note") || null;
}

export default function App() {
  const [sourceMode, setSourceMode] = useState<SourceMode>(readInitialMode);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(readInitialNote);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (sourceMode === "local") {
      url.searchParams.delete("mode");
    } else {
      url.searchParams.set("mode", sourceMode);
    }
    if (selectedNoteId) {
      url.searchParams.set("note", selectedNoteId);
    } else {
      url.searchParams.delete("note");
    }
    window.history.replaceState(null, "", url.toString());
  }, [selectedNoteId, sourceMode]);

  const localSource = useMemo(
    () => new HttpAbelNotesDataSource({ baseUrl: "/api/abel-notes" }),
    [],
  );
  const showcaseSource = useMemo(() => new ShowcaseAbelNotesDataSource(), []);
  const combinedSource = useMemo(
    () => new CompositeAbelNotesDataSource(showcaseSource, localSource),
    [localSource, showcaseSource],
  );

  const activeSource =
    sourceMode === "local"
      ? localSource
      : sourceMode === "showcase"
        ? showcaseSource
        : combinedSource;

  const modeSwitcher = (
    <div
      role="group"
      aria-label="資料來源切換"
      className="inline-flex h-10 items-center rounded-[12px] bg-[#F5F5F5] p-1"
    >
      {(
        [
          { key: "local", label: "本地筆記" },
          { key: "showcase", label: "展示範例" },
          { key: "combined", label: "全部" },
        ] as const
      ).map((opt) => {
        const active = sourceMode === opt.key;
        return (
          <button
            key={opt.key}
            type="button"
            aria-pressed={active}
            onClick={() => {
              setSelectedNoteId(null);
              setSourceMode(opt.key);
            }}
            className={`h-8 rounded-[8px] px-3 text-[14px] transition-colors ${
              active
                ? "bg-white font-medium text-[#181818]"
                : "font-normal text-[#6A6A6A] hover:text-[#181818]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="h-screen w-screen overflow-y-auto bg-white">
      <AbelNotesViewer
        key={sourceMode}
        dataSource={activeSource}
        selectedNotebookId={selectedNoteId}
        onSelectedNotebookIdChange={setSelectedNoteId}
        libraryHeaderActions={modeSwitcher}
        className="min-h-full w-full"
      />
    </div>
  );
}
