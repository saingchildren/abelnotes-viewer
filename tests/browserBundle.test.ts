import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { BrowserBundleDataSource } from "../src/lib";

describe("BrowserBundleDataSource (Client-side ZIP & Folder Ingestion)", () => {
  it("parses a full library .zip containing folders.json, loose _delta sketch, and .abelnote archive", async () => {
    const sketchId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const nbId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

    const innerArchive = zipSync({
      "metadata.json": strToU8(
        JSON.stringify({
          id: nbId,
          title: "Packed Notebook",
          formatVersion: 1,
          createdAt: "2026-10-01T00:00:00Z",
          modifiedAt: "2026-10-05T00:00:00Z",
          coverStyle: "pinstripe",
          coverColor: 0xff1565c0,
          paperType: "lined",
          paperColor: 0xffffffff,
          pageCount: 1,
        }),
      ),
      "document.json": strToU8(
        JSON.stringify({
          notebookId: nbId,
          formatVersion: 1,
          pages: [
            {
              pageId: "nb-p1",
              pageNumber: 1,
              fileName: "page_001.json",
              width: 595,
              height: 842,
              lastModified: "2026-10-05T00:00:00Z",
            },
          ],
        }),
      ),
      "pages/page_001.json": strToU8(
        JSON.stringify({
          pageId: "nb-p1",
          pageNumber: 1,
          width: 595,
          height: 842,
          layers: {
            background: { type: "lined", color: 0xffffffff, lineSpacing: 30, lineColor: 0xffcccccc },
            content: [],
          },
        }),
      ),
    });

    const libraryZip = zipSync({
      "AbelNotes/folders.json": strToU8(
        JSON.stringify({
          version: 1,
          folders: {
            "f-work": { name: "Work", createdAt: 1, updatedAt: 1 },
          },
          assignments: {
            [sketchId]: { folderId: "f-work", updatedAt: 2 },
            [nbId]: { folderId: "f-work", updatedAt: 2 },
          },
        }),
      ),
      [`AbelNotes/_delta/${sketchId}/metadata.json`]: strToU8(
        JSON.stringify({
          id: sketchId,
          title: "Whiteboard Sketch",
          formatVersion: 1,
          createdAt: "2026-10-01T00:00:00Z",
          modifiedAt: "2026-10-06T00:00:00Z",
          coverStyle: "default",
          coverColor: 0xff6d7d70,
          paperType: "infinite",
          paperColor: 0xffffffff,
          pageCount: 1,
        }),
      ),
      [`AbelNotes/_delta/${sketchId}/document.json`]: strToU8(
        JSON.stringify({
          notebookId: sketchId,
          formatVersion: 1,
          pages: [
            {
              pageId: "sk-p1",
              pageNumber: 1,
              fileName: "page_001.json",
              width: 6000,
              height: 6000,
              lastModified: "2026-10-06T00:00:00Z",
            },
          ],
        }),
      ),
      [`AbelNotes/_delta/${sketchId}/pages/page_001.json`]: strToU8(
        JSON.stringify({
          pageId: "sk-p1",
          pageNumber: 1,
          width: 6000,
          height: 6000,
          layers: {
            background: { type: "dotted", color: 0xffffffff, lineSpacing: 30, lineColor: 0xffcccccc },
            content: [],
          },
        }),
      ),
      [`AbelNotes/_delta/${sketchId}/assets/img.png`]: new Uint8Array([137, 80, 78, 71]),
      "AbelNotes/packed_notebook.abelnote": innerArchive,
    });

    const ds = new BrowserBundleDataSource();
    const summary = await ds.addZipBytes(libraryZip, "AbelNotes.zip");

    expect(summary.totalNotebooks).toBe(2);
    expect(summary.folderCount).toBe(1);

    const catalog = await ds.listCatalog();
    expect(catalog.items.map((i) => i.title)).toEqual([
      "Whiteboard Sketch",
      "Packed Notebook",
    ]);
    expect(catalog.folders.folders[0].name).toBe("Work");
    expect(catalog.folders.assignments[sketchId]).toBe("f-work");
    expect(catalog.folders.assignments[nbId]).toBe("f-work");

    const sketchPage = await ds.getPage(sketchId, 1);
    expect(sketchPage.width).toBe(6000);

    const nbPage = await ds.getPage(nbId, 1);
    expect(nbPage.width).toBe(595);

    const asset = await ds.getAsset(sketchId, "img.png");
    expect(asset.type).toBe("image/png");
    expect(asset.size).toBe(4);
  });
});
