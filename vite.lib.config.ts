import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    emptyOutDir: false,
    lib: {
      entry: {
        "lib/index": path.resolve(__dirname, "src/lib/index.ts"),
        "server/index": path.resolve(__dirname, "src/server/index.ts"),
      },
      formats: ["es", "cjs"],
    },
    rollupOptions: {
      external: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "reicon-react",
        "reicon-react/createIcon",
        "katex",
        "pdfjs-dist",
        "pdfjs-dist/build/pdf.worker.min.mjs?url",
        "fflate",
        "clsx",
        "tailwind-merge",
        "node:fs",
        "node:path",
        "fs",
        "path",
      ],
    },
  },
});
