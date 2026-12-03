# abelnotes-viewer

> **非官方第三方專案（Unofficial Project）**：本專案為獨立開發的唯讀檢視器，用於檢視 `.abelnote` / `.ncnote` 與 Loose Store 筆記檔案，與官方 [AbelNotes](https://abelnotes.app) 專案或原作者 Joy 無任何從屬、合作或背書關係。`"AbelNotes"` 為 Joy (© 2026) 之商標。

專為 **AbelNotes** 筆記格式打造的唯讀數位筆記與速寫檢視器（React + TypeScript 元件庫與獨立預覽環境），可直接嵌入任何 React Web 專案或管理後台使用。

## 支援特性

- **完整儲存容器與編碼相容**
  - Loose Store 目錄（`_delta/`、`.sync/`、`notebooks/`）
  - 單檔壓縮包（`.abelnote` / `.ncnote` ZIP 封裝，支援瀏覽器拖放直接開啟與 Node 端自動 fallback）
  - 頁面格式：Compact JSON（`[x, y, pressure?, tilt?, timestamp?]`）、舊版 Map JSON、以及 `ABPG` v1 二進位編碼（含 Zigzag Varint 差分解碼與版本保護）
  - 書庫資料夾索引（`folders.json`）與筆記章節（`metadata.chapters`）
- **100% 忠實還原 AbelNotes 原生畫布渲染（Canvas 2D + 同步覆蓋層）**
  - **速寫（`paperType: "infinite"`）**：6000×6000 無邊界平鋪畫布、開啟時自動聚焦筆跡範圍、平移離開畫面時浮現「返回內容」膠囊按鈕、書庫橫向速寫卡片即時預覽
  - **筆跡（`stroke`）**：鋼筆（压感曲線 + 速度調變 + Catmull-Rom 自適應平滑 + 0.25px 寬度分桶快取）、書法筆（-45° 筆尖角度與速度變化多邊形筆帶）、水彩畫筆（三層柔和疊色）、圓珠筆、螢光筆（35% 預混色 + `darken` 混色不遮字）、電路技術線（`technical` / `technical_body` / `technical_fill`）與單點輕觸圓點
  - **形狀（`shape`）**：矩形、圓／橢圓、直線、箭頭、三角形（含顯式頂點與四向正交頂點）、菱形、XY 座標平面，支援 `multiply` 填色與螢光筆邊框
  - **富文本（`text`）**：支援 `spans` 局部粗斜體、底線、刪除線、色彩、字級、對齊與可點擊連結
  - **數學公式（`math`）**：透過 KaTeX 即時向量渲染 LaTeX 公式
  - **圖片與 PDF（`image` / `background.pdfAsset` / `sources/*.pdf` / `pdfTextLayer`）**：支援圖片弧度（radians）旋轉、水平翻轉、PDF 底圖與高倍縮放清晰重繪、以及可選取複製的 `pdfTextLayer` 透明文字層
  - **紙張與封面**：空白、寬／窄橫線、方格、點陣、康乃爾筆記、等角網格、五線譜；以及全套原生封面紋理（`default`、`plain`、`pinstripe`、`diagonal`、`polka`、`gingham`、`waves`、`label`、`two_tone`、`sheen`）

## 快速啟動（本地預覽環境）

```bash
npm install
npm run dev
```

可透過環境變數 `ABELNOTES_ROOT=/path/to/AbelNotes`（或在 `.env.local` 中設定）指定本地筆記資料夾，未設定時預設讀取 `./AbelNotes`。啟動後可在右上角切換「本地筆記 / 展示範例 / 全部」，或直接將 `.abelnote` / `.ncnote` 檔案拖入視窗檢視。

## 整合至既有專案

### 1. Backend（Node / Express）

可直接使用 `abelnotes-viewer/server` 的 `FileSystemAbelNotesStore` 讀取本地或同步目錄：

```ts
import { FileSystemAbelNotesStore } from "abelnotes-viewer/server";

const store = new FileSystemAbelNotesStore("/path/to/AbelNotes");
const catalog = await store.listCatalog();       // 含速寫、筆記本、.ncnote/.abelnote 與 folders.json
const doc = await store.getDocument(notebookId); // 含 notebook, document, pdfSources
const page = await store.getPage(notebookId, 1); // 自動解碼 Compact JSON 或 ABPG 二進位頁
```

### 2. Frontend（React 18 / 19）

整頁掛載（含書庫與閱讀器）：

```tsx
import { AbelNotesViewer, HttpAbelNotesDataSource } from "abelnotes-viewer";

const dataSource = new HttpAbelNotesDataSource({
  baseUrl: "/api/abel-notes",
});

export default function AbelNotesPage() {
  return <AbelNotesViewer dataSource={dataSource} enableFileImport />;
}
```

或依路由拆分為 `<AbelNotesLibrary />` 與 `<AbelNoteReader />` 分別對應列表頁與單篇閱讀頁。

## 致謝與商標聲明（Acknowledgments & Trademark Notice）

- 本專案之檔案格式解析與畫布渲染規格參考自開源專案 **[AbelNotes](https://abelnotes.app)**（原版採用 AGPL-3.0 授權）。
- **"AbelNotes"** 名稱、字標與 Logo 皆為原作者 **Joy (© 2026)** 之商標。本專案為社群獨立維護之非官方第三方唯讀檢視工具，未使用官方 Logo，亦不代表官方專案立場。
