# abelnotes-viewer

[![npm version](https://img.shields.io/npm/v/abelnotes-viewer.svg)](https://www.npmjs.com/package/abelnotes-viewer)
[![Live Demo](https://img.shields.io/badge/demo-GitHub_Pages-181818)](https://saingchildren.github.io/abelnotes-viewer/)

> **非官方第三方專案**：獨立開發的唯讀筆記檢視器，與官方 [AbelNotes](https://abelnotes.app) 專案或原作者 Joy 無關，亦未受其背書。`"AbelNotes"` 為 Joy (© 2026) 之商標。

用於瀏覽 `.abelnote` / `.ncnote` 與 Loose Store 數位筆記的 React + TypeScript 元件庫與純前端檢視器。

- **線上體驗**（純瀏覽器本地解析，不上傳筆記）：[https://saingchildren.github.io/abelnotes-viewer/](https://saingchildren.github.io/abelnotes-viewer/)
- **npm 套件**：[https://www.npmjs.com/package/abelnotes-viewer](https://www.npmjs.com/package/abelnotes-viewer)

## 功能

- **完整格式支援**：Loose Store（`_delta/`、`.sync/`、`notebooks/`）、`.abelnote`/`.ncnote`、整庫 `.zip`、Compact JSON、`ABPG` v1 二進位頁、`folders.json` 與章節。
- **高擬真畫布渲染**：無限畫布速寫、壓感鋼筆／書法筆／畫筆／螢光筆／電路技術線、形狀、富文本、KaTeX 公式、圖片、PDF 底圖與可選取文字層、全套紙張與封面紋理。
- **完整檢視體驗**：資料夾篩選、速寫專區、封面牆、章節縮圖側欄、跨頁搜尋、PNG 匯出與演示模式。

## 安裝

```bash
npm install abelnotes-viewer
```

在專案 CSS 入口加入 KaTeX 與 Tailwind v4 掃描路徑：

```css
@import "tailwindcss";
@import "katex/dist/katex.min.css";
@source "../node_modules/abelnotes-viewer/dist/lib";
```

## 使用方式

### 前端（連接 API 或純瀏覽器拖放）

```tsx
import {
  AbelNotesViewer,
  HttpAbelNotesDataSource,
  // 或純前端不需後端：BrowserBundleDataSource
} from "abelnotes-viewer";

const dataSource = new HttpAbelNotesDataSource({ baseUrl: "/api/abel-notes" });

export default function App() {
  return <AbelNotesViewer dataSource={dataSource} />;
}
```

### 後端（Node.js，支援 ESM / CommonJS）

```ts
import { FileSystemAbelNotesStore } from "abelnotes-viewer/server";

const store = new FileSystemAbelNotesStore("/path/to/AbelNotes");
const catalog = await store.listCatalog();
const page = await store.getPage(notebookId, 1);
```

## 本地開發

```bash
npm install
npm run dev
```

透過 `.env.local` 設定 `ABELNOTES_ROOT=/path/to/AbelNotes` 即可於開發模式載入本地目錄。

## 致謝與商標聲明

格式與渲染規格參考自開源專案 [AbelNotes](https://abelnotes.app)（AGPL-3.0）。`"AbelNotes"` 名稱與 Logo 為原作者 Joy (© 2026) 之商標，本專案未使用官方 Logo。
