import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import {
  ArchiveCollectionDataSource,
  computePageContentBounds,
  decodePageBytes,
  encodeBinaryPageBytes,
  highlighterInkCss,
  isBinaryPage,
  PageFormatTooNewError,
  parseAbelNoteArchiveBytes,
  parseFolderDoc,
  triangleCorners,
  type PageData,
} from "../src/lib";
import { FileSystemAbelNotesStore } from "../src/server";

describe("AbelNotes Page Codec (JSON & ABPG Binary v1)", () => {
  const samplePage: PageData = {
    pageId: "p-001",
    pageNumber: 1,
    width: 595,
    height: 842,
    layers: {
      background: {
        type: "grid",
        color: 0xffffffff,
        lineSpacing: 25,
        lineColor: 0xffcccccc,
        pdfAsset: null,
        pdfPage: 0,
      },
      content: [
        {
          type: "stroke",
          id: "s-1",
          zIndex: 0,
          data: {
            points: [
              { x: 100.125, y: 200.5, pressure: 0.35, tilt: 0.12, timestamp: 1789350194211 },
              { x: 108.875, y: 204.25, pressure: 0.62, tilt: -0.05, timestamp: 1789350194219 },
              { x: 120.0, y: 212.0, pressure: 0.5, tilt: 0, timestamp: 1789350194227 },
            ],
            toolType: "pen",
            color: 0xff181818,
            baseWidth: 2.0,
            isHighlighter: false,
            opacity: 1.0,
            timestamp: "2026-09-14T09:43:14Z",
          },
        },
        {
          type: "math",
          id: "m-1",
          zIndex: 1,
          data: {
            x: 60,
            y: 400,
            width: 220,
            height: 40,
            latex: "E = mc^2",
            displayMode: true,
            color: 0xff000000,
            fontSize: 20,
          },
        },
      ],
    },
    assetReferences: [],
    createdAt: "2026-09-14T09:00:00Z",
    modifiedAt: "2026-09-14T09:43:14Z",
    pdfTextLayer: null,
  };

  it("roundtrips ABPG v1 binary page bytes losslessly at 1/1000 precision", () => {
    const bin = encodeBinaryPageBytes(samplePage);
    expect(isBinaryPage(bin)).toBe(true);

    const decoded = decodePageBytes(bin);
    expect(decoded.pageId).toBe("p-001");
    expect(decoded.layers.content).toHaveLength(2);

    const stroke = decoded.layers.content[0];
    expect(stroke.type).toBe("stroke");
    if (stroke.type === "stroke") {
      expect(stroke.data.points).toHaveLength(3);
      expect(stroke.data.points[0].x).toBeCloseTo(100.125, 3);
      expect(stroke.data.points[0].pressure).toBeCloseTo(0.35, 3);
      expect(stroke.data.points[1].tilt).toBeCloseTo(-0.05, 3);
      // Epoch millisecond delta preservation (> 32-bit integer arithmetic varints)
      expect(stroke.data.points[1].timestamp - stroke.data.points[0].timestamp).toBe(8);
    }
  });

  it("throws PageFormatTooNewError when encountering future ABPG version", () => {
    const futureBytes = new Uint8Array([0x41, 0x42, 0x50, 0x47, 99, 0]);
    expect(() => decodePageBytes(futureBytes)).toThrow(PageFormatTooNewError);
  });

  it("decodes compact tuple points with omitted trailing defaults", () => {
    const compactJson = JSON.stringify({
      pageId: "p-compact",
      pageNumber: 1,
      width: 595,
      height: 842,
      layers: {
        background: { type: "blank", color: 0xffffffff, lineSpacing: 25, lineColor: 0xff000000 },
        content: [
          {
            type: "stroke",
            id: "st",
            zIndex: 0,
            data: {
              points: [
                [10, 20],
                [30, 40, 0.8],
              ],
              toolType: "pen",
              color: 0xff000000,
              baseWidth: 1.5,
            },
          },
        ],
      },
    });
    const decoded = decodePageBytes(compactJson);
    const st = decoded.layers.content[0];
    expect(st.type).toBe("stroke");
    if (st.type === "stroke") {
      expect(st.data.points[0]).toEqual({ x: 10, y: 20, pressure: 0.5, tilt: 0, timestamp: 0 });
      expect(st.data.points[1].pressure).toBe(0.8);
    }
  });
});

describe("Archive (.abelnote / .ncnote) & Folder Codecs", () => {
  it("parses .abelnote ZIP archives in memory and resolves pages & assets", async () => {
    const zipBytes = zipSync({
      "metadata.json": strToU8(
        JSON.stringify({
          id: "550e8400-e29b-41d4-a716-446655440000",
          title: "Zip Test Note",
          formatVersion: 1,
          createdAt: "2026-10-01T00:00:00Z",
          modifiedAt: "2026-10-02T00:00:00Z",
          coverStyle: "polka",
          coverColor: 0xff1565c0,
          paperType: "lined",
          paperColor: 0xffffffff,
          pageCount: 1,
          tags: ["zip"],
        }),
      ),
      "document.json": strToU8(
        JSON.stringify({
          notebookId: "550e8400-e29b-41d4-a716-446655440000",
          formatVersion: 1,
          pages: [
            {
              pageId: "pg-1",
              pageNumber: 1,
              fileName: "page_001.json",
              width: 595,
              height: 842,
              lastModified: "2026-10-02T00:00:00Z",
            },
          ],
        }),
      ),
      "pages/page_001.json": strToU8(
        JSON.stringify({
          pageId: "pg-1",
          pageNumber: 1,
          width: 595,
          height: 842,
          layers: {
            background: { type: "lined", color: 0xffffffff, lineSpacing: 30, lineColor: 0xffcccccc },
            content: [],
          },
        }),
      ),
      "assets/images/dot.png": new Uint8Array([137, 80, 78, 71]),
    });

    const parsed = parseAbelNoteArchiveBytes(zipBytes);
    expect(parsed.notebook.title).toBe("Zip Test Note");
    expect(parsed.readPage(1).pageId).toBe("pg-1");

    const ds = new ArchiveCollectionDataSource([parsed]);
    const assetBlob = await ds.getAsset("550e8400-e29b-41d4-a716-446655440000", "images/dot.png");
    expect(assetBlob.type).toBe("image/png");
    expect(assetBlob.size).toBe(4);
  });

  it("filters deleted folder tombstones in folders.json", () => {
    const doc = parseFolderDoc({
      version: 1,
      folders: {
        f1: { name: "Active", createdAt: 10, updatedAt: 10 },
        f2: { name: "Deleted", createdAt: 5, updatedAt: 20, deleted: true },
      },
      assignments: {
        nb1: { folderId: "f1", updatedAt: 12 },
        nb2: { folderId: "f2", updatedAt: 12 },
      },
    });
    expect(doc.folders).toHaveLength(1);
    expect(doc.folders[0].id).toBe("f1");
    expect(doc.assignments).toEqual({ nb1: "f1" });

    // Idempotent when parsing already-normalized LibraryFolders (e.g. from REST API)
    const reparsed = parseFolderDoc(doc);
    expect(reparsed).toEqual(doc);
  });
});

describe("Geometry & Color Helpers", () => {
  it("computes premixed highlighter ink and triangle corners accurately", () => {
    expect(highlighterInkCss(0xffffeb3b)).toBe("rgb(255, 248, 186)");
    const corners = triangleCorners({
      shapeType: "triangle",
      x1: 0,
      y1: 0,
      x2: 100,
      y2: 200,
      strokeColor: 0xff000000,
      strokeWidth: 2,
      isHighlighter: false,
      fillColor: null,
      rotation: Math.PI / 2,
      vertices: [],
    });
    // Quadrant 1 (apex right): [right, cy], [left, top], [left, bottom]
    expect(corners[0]).toEqual([100, 100]);
  });
});

describe("FileSystemAbelNotesStore Integration", () => {
  it("scans loose store, .ncnote archives, and folders.json without duplicates", async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "abelnotes-store-"));
    try {
      const sketchId = "11111111-1111-4111-8111-111111111111";
      const deltaDir = path.join(tmpRoot, "_delta", sketchId);
      await mkdir(path.join(deltaDir, "pages"), { recursive: true });
      await writeFile(
        path.join(deltaDir, "metadata.json"),
        JSON.stringify({
          id: sketchId,
          title: "Sample Infinite Sketch",
          formatVersion: 1,
          createdAt: "2026-09-10T00:00:00Z",
          modifiedAt: "2026-09-14T09:50:00Z",
          coverStyle: "default",
          coverColor: 0xff6d7d70,
          paperType: "infinite",
          paperColor: 0xffffffff,
          pageCount: 1,
          tags: ["sketch"],
        }),
      );
      await writeFile(
        path.join(deltaDir, "document.json"),
        JSON.stringify({
          notebookId: sketchId,
          formatVersion: 1,
          pages: [
            {
              pageId: "p1",
              pageNumber: 1,
              fileName: "page_001.json",
              width: 6000,
              height: 6000,
              lastModified: "2026-09-14T09:50:00Z",
            },
          ],
        }),
      );
      await writeFile(
        path.join(deltaDir, "pages", "page_001.json"),
        JSON.stringify({
          pageId: "p1",
          pageNumber: 1,
          width: 6000,
          height: 6000,
          layers: {
            background: { type: "dotted", color: 0xffffffff, lineSpacing: 30, lineColor: 0xffcccccc },
            content: [
              {
                type: "stroke",
                id: "st-1",
                zIndex: 0,
                data: {
                  points: [
                    [2600, 2700, 0.4, 0, 0],
                    [2750, 2780, 0.6, 0, 16],
                  ],
                  toolType: "pen",
                  color: 0xff000000,
                  baseWidth: 1.5,
                },
              },
            ],
          },
        }),
      );
      // Duplicate archive with same id should be deduplicated in favor of loose store
      const archiveBytes = zipSync({
        "metadata.json": strToU8(
          JSON.stringify({
            id: sketchId,
            title: "Sample Infinite Sketch (Archive)",
            formatVersion: 1,
            createdAt: "2026-09-10T00:00:00Z",
            modifiedAt: "2026-09-12T00:00:00Z",
            coverStyle: "default",
            coverColor: 0xff6d7d70,
            paperType: "infinite",
            paperColor: 0xffffffff,
            pageCount: 1,
          }),
        ),
        "document.json": strToU8(
          JSON.stringify({ notebookId: sketchId, formatVersion: 1, pages: [] }),
        ),
      });
      await writeFile(path.join(tmpRoot, `sketch_${sketchId}.ncnote`), archiveBytes);
      await writeFile(
        path.join(tmpRoot, "folders.json"),
        JSON.stringify({
          version: 1,
          folders: {
            "fld-1": { name: "Work", createdAt: 1, updatedAt: 1 },
          },
          assignments: {
            [sketchId]: { folderId: "fld-1", updatedAt: 2 },
          },
        }),
      );

      const store = new FileSystemAbelNotesStore(tmpRoot);
      const catalog = await store.listCatalog();
      expect(catalog.items).toHaveLength(1);
      expect(catalog.items[0].storageFormat).toBe("loose");
      expect(catalog.items[0].paperType).toBe("infinite");
      expect(catalog.folders.folders).toHaveLength(1);
      expect(catalog.folders.folders[0].name).toBe("Work");
      expect(parseFolderDoc(catalog.folders)).toEqual(catalog.folders);

      const page = await store.getPage(sketchId, 1);
      expect(page.width).toBe(6000);
      expect(computePageContentBounds(page)).not.toBeNull();
    } finally {
      await rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
