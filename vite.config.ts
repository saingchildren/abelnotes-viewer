import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { FileSystemAbelNotesStore } from "./src/server/fsNoteStore";

function abelNotesDevApiPlugin(dataRoot: string): Plugin {
  const store = new FileSystemAbelNotesStore(dataRoot);

  return {
    name: "abelnotes-dev-api",
    configureServer(server) {
      server.middlewares.use("/api/abel-notes", async (req, res, next) => {
        if (req.method !== "GET" || !req.url) {
          next();
          return;
        }

        try {
          const parsedUrl = new URL(req.url, "http://localhost");
          const segments = parsedUrl.pathname
            .split("/")
            .filter(Boolean)
            .map((s) => decodeURIComponent(s));

          // GET /api/abel-notes
          if (segments.length === 0) {
            const catalog = await store.listCatalog();
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ success: true, data: catalog, rootPath: store.getRootPath() }));
            return;
          }

          // GET /api/abel-notes/:notebookId
          if (segments.length === 1) {
            const bundle = await store.getDocument(segments[0]);
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ success: true, data: bundle }));
            return;
          }

          // GET /api/abel-notes/:notebookId/asset?path=...
          if (segments.length === 2 && segments[1] === "asset") {
            const assetPath = parsedUrl.searchParams.get("path") ?? "";
            if (!assetPath) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, message: "Missing asset path" }));
              return;
            }
            const { bytes, mimeType } = await store.getAssetBytes(segments[0], assetPath);
            res.setHeader("Content-Type", mimeType);
            res.setHeader("Cache-Control", "public, max-age=3600");
            res.end(Buffer.from(bytes));
            return;
          }

          // GET /api/abel-notes/:notebookId/pdf-source?file=...
          if (segments.length === 2 && segments[1] === "pdf-source") {
            const pdfFile = parsedUrl.searchParams.get("file") ?? "";
            if (!pdfFile) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, message: "Missing file query" }));
              return;
            }
            const bytes = await store.getPdfSourceBytes(segments[0], pdfFile);
            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Cache-Control", "public, max-age=3600");
            res.end(Buffer.from(bytes));
            return;
          }

          // GET /api/abel-notes/:notebookId/pages/:pageNumber
          if (segments.length === 3 && segments[1] === "pages") {
            const pageNumber = Number(segments[2]);
            if (!Number.isInteger(pageNumber) || pageNumber < 1) {
              res.statusCode = 400;
              res.end(JSON.stringify({ success: false, message: "Invalid pageNumber" }));
              return;
            }
            const page = await store.getPage(segments[0], pageNumber);
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ success: true, data: page }));
            return;
          }

          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ success: false, message: "Not found" }));
        } catch (err) {
          const message = err instanceof Error ? err.message : "Internal error";
          res.statusCode = message.includes("not found") || message.includes("Not found") ? 404 : 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ success: false, message }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const dataRoot =
    process.env.ABELNOTES_ROOT ||
    env.ABELNOTES_ROOT ||
    path.resolve(__dirname, "AbelNotes");

  return {
    base: "./",
    plugins: [react(), tailwindcss(), abelNotesDevApiPlugin(dataRoot)],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      outDir: "dist-demo",
    },
  };
});
