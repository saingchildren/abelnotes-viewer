import { useCallback, useMemo, useState } from "react";
import { ArchiveCollectionDataSource } from "../codec/archiveDataSource";
import { CompositeAbelNotesDataSource } from "../codec/httpDataSource";
import type { NotebookMetadata } from "../types/abelnote";
import type { AbelNotesDataSource } from "../types/dataSource";
import { AbelNoteReader } from "./AbelNoteReader";
import { AbelNotesLibrary } from "./AbelNotesLibrary";

export interface AbelNotesViewerProps {
  /** Data source providing catalog, documents, pages & assets */
  dataSource: AbelNotesDataSource;
  /** Controlled active notebook ID (omit for internal state navigation) */
  selectedNotebookId?: string | null;
  /** Callback when user opens or closes a notebook */
  onSelectedNotebookIdChange?: (notebookId: string | null) => void;
  /** Allow drag-and-drop / file picker preview of .abelnote / .ncnote archives */
  enableFileImport?: boolean;
  /** Optional extra control element in the library header */
  libraryHeaderActions?: React.ReactNode;
  className?: string;
}

/**
 * Complete self-contained App-like AbelNotes read-only viewer:
 * switches seamlessly between the Library (Folders, Sketches shelf, Notebooks cover wall)
 * and the interactive Canvas Reader.
 */
export function AbelNotesViewer({
  dataSource,
  selectedNotebookId,
  onSelectedNotebookIdChange,
  enableFileImport = true,
  libraryHeaderActions,
  className = "h-full w-full",
}: AbelNotesViewerProps) {
  const [internalNotebookId, setInternalNotebookId] = useState<string | null>(null);
  const [, setImportRevision] = useState(0);

  const archiveOverlay = useMemo(() => new ArchiveCollectionDataSource(), []);
  const effectiveSource = useMemo(
    () =>
      enableFileImport
        ? new CompositeAbelNotesDataSource(dataSource, archiveOverlay)
        : dataSource,
    [archiveOverlay, dataSource, enableFileImport],
  );

  const activeId =
    selectedNotebookId !== undefined ? selectedNotebookId : internalNotebookId;

  const setActiveId = useCallback(
    (nextId: string | null) => {
      if (selectedNotebookId === undefined) {
        setInternalNotebookId(nextId);
      }
      onSelectedNotebookIdChange?.(nextId);
    },
    [onSelectedNotebookIdChange, selectedNotebookId],
  );

  const handleImportFiles = useCallback(
    async (files: File[]) => {
      let lastImported: NotebookMetadata | null = null;
      for (const f of files) {
        lastImported = await archiveOverlay.addFile(f);
        if (effectiveSource instanceof CompositeAbelNotesDataSource && lastImported) {
          effectiveSource.registerOverlayId(lastImported.id);
        }
      }
      setImportRevision((r) => r + 1);
      if (files.length === 1 && lastImported) {
        setActiveId(lastImported.id);
      }
    },
    [archiveOverlay, effectiveSource, setActiveId],
  );

  if (activeId) {
    return (
      <AbelNoteReader
        dataSource={effectiveSource}
        notebookId={activeId}
        onBack={() => setActiveId(null)}
        className={className}
      />
    );
  }

  return (
    <AbelNotesLibrary
      dataSource={effectiveSource}
      onSelectNotebook={(nb) => setActiveId(nb.id)}
      onImportFiles={enableFileImport ? handleImportFiles : undefined}
      headerActions={libraryHeaderActions}
      className={className}
    />
  );
}
