import {
  DEFAULT_PAGE_HEIGHT,
  DEFAULT_PAGE_WIDTH,
  type BackgroundLayer,
  type ContentElement,
  type ImageData,
  type MathData,
  type PageData,
  type PdfCharBox,
  type PdfTextLayer,
  type PdfTextRun,
  type ShapeData,
  type StrokeData,
  type StrokeElement,
  type StrokePoint,
  type TextData,
  type TextSpanData,
} from "../types/abelnote";

// Magic header "ABPG" + version 1 (from page_codec.dart)
const BIN_MAGIC = [0x41, 0x42, 0x50, 0x47] as const;
const BIN_VERSION = 1;

export class PageFormatTooNewError extends Error {
  readonly version: number;
  constructor(version: number) {
    super(`PageFormatTooNewError: page format v${version} is newer than supported v${BIN_VERSION}`);
    this.name = "PageFormatTooNewError";
    this.version = version;
  }
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function asNumber(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) ? val : fallback;
}

function asNullableNumber(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function asString(val: unknown, fallback = ""): string {
  return typeof val === "string" ? val : fallback;
}

function asNullableString(val: unknown): string | null {
  return typeof val === "string" ? val : null;
}

function asBoolean(val: unknown, fallback = false): boolean {
  return typeof val === "boolean" ? val : fallback;
}

export function isBinaryPage(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes[0] === BIN_MAGIC[0] &&
    bytes[1] === BIN_MAGIC[1] &&
    bytes[2] === BIN_MAGIC[2] &&
    bytes[3] === BIN_MAGIC[3]
  );
}

export function decodeStrokePoints(rawPoints: unknown): StrokePoint[] {
  if (!Array.isArray(rawPoints)) return [];
  const out: StrokePoint[] = [];
  for (let i = 0; i < rawPoints.length; i += 1) {
    const p = rawPoints[i];
    if (Array.isArray(p) && p.length >= 2) {
      const x = asNumber(p[0], NaN);
      const y = asNumber(p[1], NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      out.push({
        x,
        y,
        pressure: p.length > 2 ? asNumber(p[2], 0.5) : 0.5,
        tilt: p.length > 3 ? asNumber(p[3], 0.0) : 0.0,
        timestamp: p.length > 4 ? Math.trunc(asNumber(p[4], 0)) : 0,
      });
    } else if (isRecord(p)) {
      const x = asNumber(p.x, NaN);
      const y = asNumber(p.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      out.push({
        x,
        y,
        pressure: asNumber(p.pressure, 0.5),
        tilt: asNumber(p.tilt, 0.0),
        timestamp: Math.trunc(asNumber(p.timestamp, 0)),
      });
    }
  }
  return out;
}

function parseBackground(raw: unknown): BackgroundLayer {
  if (!isRecord(raw)) {
    return {
      type: "lined",
      color: 0xffffffff,
      lineSpacing: 30.0,
      lineColor: 0xffb0b8c0,
      pdfAsset: null,
      pdfPage: 0,
    };
  }
  return {
    type: asString(raw.type, "lined"),
    color: Math.trunc(asNumber(raw.color, 0xffffffff)),
    lineSpacing: asNumber(raw.lineSpacing, 30.0),
    lineColor: Math.trunc(asNumber(raw.lineColor, 0xffb0b8c0)),
    pdfAsset: asNullableString(raw.pdfAsset),
    pdfPage: Math.max(0, Math.trunc(asNumber(raw.pdfPage, 0))),
  };
}

function parseStrokeData(raw: unknown, overridePoints?: StrokePoint[]): StrokeData {
  const rec = isRecord(raw) ? raw : {};
  const ts = rec.timestamp;
  return {
    points: overridePoints ?? decodeStrokePoints(rec.points),
    toolType: asString(rec.toolType, "pen"),
    color: Math.trunc(asNumber(rec.color, 0xff000000)),
    baseWidth: asNumber(rec.baseWidth, 2.0),
    isHighlighter: asBoolean(rec.isHighlighter, false),
    opacity: Math.max(0, Math.min(1, asNumber(rec.opacity, 1.0))),
    timestamp: typeof ts === "string" || typeof ts === "number" ? ts : null,
  };
}

function parseTextSpan(raw: unknown): TextSpanData | null {
  if (!isRecord(raw) || typeof raw.text !== "string") return null;
  return {
    text: raw.text,
    bold: asBoolean(raw.bold, false),
    italic: asBoolean(raw.italic, false),
    underline: asBoolean(raw.underline, false),
    strikethrough: asBoolean(raw.strikethrough, false),
    color: raw.color !== null && raw.color !== undefined ? Math.trunc(asNumber(raw.color, 0xff000000)) : null,
    fontSize: asNullableNumber(raw.fontSize),
    fontFamily: asNullableString(raw.fontFamily),
  };
}

function parseTextData(raw: unknown): TextData {
  const rec = isRecord(raw) ? raw : {};
  const spans = Array.isArray(rec.spans)
    ? rec.spans.map(parseTextSpan).filter((s): s is TextSpanData => s !== null)
    : [];
  const content =
    typeof rec.content === "string"
      ? rec.content
      : spans.map((s) => s.text).join("");
  return {
    x: asNumber(rec.x, 0),
    y: asNumber(rec.y, 0),
    width: Math.max(1, asNumber(rec.width, 200)),
    height: Math.max(1, asNumber(rec.height, 24)),
    content,
    fontFamily: asString(rec.fontFamily, "sans-serif"),
    fontSize: Math.max(1, asNumber(rec.fontSize, 16.0)),
    color: Math.trunc(asNumber(rec.color, 0xff000000)),
    bold: asBoolean(rec.bold, false),
    italic: asBoolean(rec.italic, false),
    alignment: asString(rec.alignment, "left"),
    spans,
  };
}

function parseImageData(raw: unknown): ImageData {
  const rec = isRecord(raw) ? raw : {};
  return {
    x: asNumber(rec.x, 0),
    y: asNumber(rec.y, 0),
    width: Math.max(1, asNumber(rec.width, 100)),
    height: Math.max(1, asNumber(rec.height, 100)),
    assetPath: asString(rec.assetPath, ""),
    rotation: asNumber(rec.rotation, 0.0),
    opacity: Math.max(0, Math.min(1, asNumber(rec.opacity, 1.0))),
    locked: asBoolean(rec.locked, false),
    flipHorizontal: asBoolean(rec.flipHorizontal, false),
    comment: asNullableString(rec.comment),
    pdfWidthPt: asNullableNumber(rec.pdfWidthPt),
    pdfHeightPt: asNullableNumber(rec.pdfHeightPt),
  };
}

function parseShapeData(raw: unknown): ShapeData {
  const rec = isRecord(raw) ? raw : {};
  const vertices = Array.isArray(rec.vertices)
    ? rec.vertices.filter((v): v is number => typeof v === "number" && Number.isFinite(v))
    : [];
  return {
    shapeType: asString(rec.shapeType, "rectangle"),
    x1: asNumber(rec.x1, 0),
    y1: asNumber(rec.y1, 0),
    x2: asNumber(rec.x2, 0),
    y2: asNumber(rec.y2, 0),
    strokeColor: Math.trunc(asNumber(rec.strokeColor, 0xff000000)),
    strokeWidth: Math.max(0.2, asNumber(rec.strokeWidth, 2.0)),
    isHighlighter: asBoolean(rec.isHighlighter, false),
    fillColor:
      rec.fillColor !== null && rec.fillColor !== undefined
        ? Math.trunc(asNumber(rec.fillColor, 0))
        : null,
    rotation: asNumber(rec.rotation, 0.0),
    vertices,
  };
}

function parseMathData(raw: unknown): MathData {
  const rec = isRecord(raw) ? raw : {};
  return {
    x: asNumber(rec.x, 0),
    y: asNumber(rec.y, 0),
    width: Math.max(1, asNumber(rec.width, 120)),
    height: Math.max(1, asNumber(rec.height, 32)),
    latex: asString(rec.latex, ""),
    displayMode: asBoolean(rec.displayMode, true),
    color: Math.trunc(asNumber(rec.color, 0xff000000)),
    fontSize: Math.max(4, asNumber(rec.fontSize, 24.0)),
  };
}

function parseContentElement(
  raw: unknown,
  index: number,
  binaryStrokePoints?: StrokePoint[],
): ContentElement {
  if (!isRecord(raw)) {
    return {
      type: "unknown",
      id: `unknown#${index}`,
      zIndex: 0,
      raw: { value: raw },
    };
  }
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : `el#${index}`;
  const zIndex = Math.trunc(asNumber(raw.zIndex, index));
  const type = raw.type;

  switch (type) {
    case "stroke":
      return {
        type: "stroke",
        id,
        zIndex,
        data: parseStrokeData(raw.data, binaryStrokePoints),
      };
    case "text":
      return {
        type: "text",
        id,
        zIndex,
        data: parseTextData(raw.data),
      };
    case "image":
      return {
        type: "image",
        id,
        zIndex,
        data: parseImageData(raw.data),
      };
    case "shape":
      return {
        type: "shape",
        id,
        zIndex,
        data: parseShapeData(raw.data),
      };
    case "math":
      return {
        type: "math",
        id,
        zIndex,
        data: parseMathData(raw.data),
      };
    default:
      return {
        type: "unknown",
        id,
        zIndex,
        raw,
      };
  }
}

function parseCharBox(raw: unknown): PdfCharBox | null {
  if (!isRecord(raw)) return null;
  const x = asNumber(raw.x, NaN);
  const y = asNumber(raw.y, NaN);
  const width = asNumber(raw.width, NaN);
  const height = asNumber(raw.height, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  return { x, y, width, height };
}

function parsePdfTextRun(raw: unknown): PdfTextRun | null {
  if (!isRecord(raw) || typeof raw.text !== "string") return null;
  // Support both flat {x,y,width,height} (ncnote_format.dart) and legacy {boundingBox, charBoxes}
  const bbox = isRecord(raw.boundingBox) ? raw.boundingBox : raw;
  const x = asNumber(bbox.x, NaN);
  const y = asNumber(bbox.y, NaN);
  const width = asNumber(bbox.width, NaN);
  const height = asNumber(bbox.height, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  const rawChars = Array.isArray(raw.chars)
    ? raw.chars
    : Array.isArray(raw.charBoxes)
      ? raw.charBoxes
      : [];
  const chars = rawChars.map(parseCharBox).filter((c): c is PdfCharBox => c !== null);
  return {
    text: raw.text,
    x,
    y,
    width,
    height,
    chars,
  };
}

function parsePdfTextLayer(raw: unknown): PdfTextLayer | null {
  if (!isRecord(raw)) return null;
  const runs = Array.isArray(raw.runs)
    ? raw.runs.map(parsePdfTextRun).filter((r): r is PdfTextRun => r !== null)
    : [];
  if (runs.length === 0 && typeof raw.sourceAssetPath !== "string") return null;
  return {
    sourceAssetPath: asString(raw.sourceAssetPath, ""),
    source: asString(raw.source, "embedded"),
    confidence: asNullableNumber(raw.confidence),
    runs,
  };
}

export function decodePageData(
  raw: unknown,
  binaryPointsByContentIndex?: Map<number, StrokePoint[]>,
): PageData {
  if (!isRecord(raw)) {
    throw new Error("Invalid page JSON: root is not an object");
  }
  const pageNumber = Math.max(1, Math.trunc(asNumber(raw.pageNumber, 1)));
  const pageId = asString(raw.pageId, `page-${pageNumber}`);
  const width = Math.max(1, asNumber(raw.width, DEFAULT_PAGE_WIDTH));
  const height = Math.max(1, asNumber(raw.height, DEFAULT_PAGE_HEIGHT));

  const layersRec = isRecord(raw.layers) ? raw.layers : {};
  const background = parseBackground(layersRec.background);
  const rawContent = Array.isArray(layersRec.content) ? layersRec.content : [];
  const content = rawContent.map((entry, idx) =>
    parseContentElement(entry, idx, binaryPointsByContentIndex?.get(idx)),
  );

  const assetReferences = Array.isArray(raw.assetReferences)
    ? raw.assetReferences.filter((a): a is string => typeof a === "string")
    : [];

  return {
    pageId,
    pageNumber,
    width,
    height,
    layers: {
      background,
      content,
    },
    assetReferences,
    createdAt: asNullableString(raw.createdAt),
    modifiedAt: asNullableString(raw.modifiedAt),
    pdfTextLayer: parsePdfTextLayer(raw.pdfTextLayer),
  };
}

// ── Binary ABPG v1 Reader & Writer (Arithmetic varints safe > 32-bit) ──

class ByteReader {
  readonly b: Uint8Array;
  pos: number;

  constructor(b: Uint8Array, pos = 0) {
    this.b = b;
    this.pos = pos;
  }

  byte(): number {
    if (this.pos >= this.b.length) {
      throw new Error("binary page: truncated");
    }
    const v = this.b[this.pos];
    this.pos += 1;
    return v;
  }

  varint(): number {
    let v = 0;
    let scale = 1;
    while (true) {
      const x = this.byte();
      v += (x % 0x80) * scale;
      if (x < 0x80) return v;
      scale *= 0x80;
      if (scale > 9007199254740992) {
        throw new Error("binary page: varint too long");
      }
    }
  }

  zigzag(): number {
    const z = this.varint();
    return z % 2 === 0 ? z / 2 : -((z + 1) / 2);
  }
}

class ByteWriter {
  private buf = new Uint8Array(256);
  private len = 0;

  private ensure(extra: number): void {
    if (this.len + extra <= this.buf.length) return;
    let nextSize = this.buf.length * 2;
    while (nextSize < this.len + extra) nextSize *= 2;
    const next = new Uint8Array(nextSize);
    next.set(this.buf.subarray(0, this.len), 0);
    this.buf = next;
  }

  byte(v: number): void {
    this.ensure(1);
    this.buf[this.len] = v & 0xff;
    this.len += 1;
  }

  bytes(arr: ArrayLike<number>): void {
    this.ensure(arr.length);
    this.buf.set(arr, this.len);
    this.len += arr.length;
  }

  varint(val: number): void {
    this.ensure(10);
    let v = Math.trunc(val);
    while (v >= 0x80) {
      this.buf[this.len] = 0x80 + (v % 0x80);
      this.len += 1;
      v = Math.floor(v / 0x80);
    }
    this.buf[this.len] = v;
    this.len += 1;
  }

  zigzag(val: number): void {
    const v = Math.trunc(val);
    this.varint(v >= 0 ? v * 2 : -v * 2 - 1);
  }

  take(): Uint8Array {
    return this.buf.slice(0, this.len);
  }
}

function readPointBlock(reader: ByteReader): StrokePoint[] {
  const n = reader.varint();
  const flags = reader.byte();
  if (n * 2 > reader.b.length - reader.pos) {
    throw new Error("binary page: bad point count");
  }
  const readDeltaRun = (): number[] => {
    const out = new Array<number>(n);
    let acc = 0;
    for (let i = 0; i < n; i += 1) {
      acc += reader.zigzag();
      out[i] = acc;
    }
    return out;
  };

  const xs = readDeltaRun();
  const ys = readDeltaRun();
  const ps = (flags & 1) !== 0 ? readDeltaRun() : null;
  const ts = (flags & 2) !== 0 ? readDeltaRun() : null;
  const ms = (flags & 4) !== 0 ? readDeltaRun() : null;

  const points = new Array<StrokePoint>(n);
  for (let i = 0; i < n; i += 1) {
    points[i] = {
      x: xs[i] / 1000,
      y: ys[i] / 1000,
      pressure: ps === null ? 0.5 : ps[i] / 1000,
      tilt: ts === null ? 0.0 : ts[i] / 1000,
      timestamp: ms === null ? 0 : ms[i],
    };
  }
  return points;
}

function decodeBinaryPage(bytes: Uint8Array): PageData {
  const version = bytes[4];
  if (version > BIN_VERSION) {
    throw new PageFormatTooNewError(version);
  }
  if (version !== BIN_VERSION) {
    throw new Error(`binary page: unknown version ${version}`);
  }

  const reader = new ByteReader(bytes, 5);
  const jsonLength = reader.varint();
  const jsonEnd = reader.pos + jsonLength;
  if (jsonEnd > bytes.length) {
    throw new Error("binary page: truncated JSON payload");
  }

  const decoder = new TextDecoder("utf-8");
  const jsonText = decoder.decode(bytes.subarray(reader.pos, jsonEnd));
  const rawJson: unknown = JSON.parse(jsonText);
  reader.pos = jsonEnd;

  const strokeCount = reader.varint();
  const pointsMap = new Map<number, StrokePoint[]>();

  if (isRecord(rawJson) && isRecord(rawJson.layers) && Array.isArray(rawJson.layers.content)) {
    const content = rawJson.layers.content;
    for (let i = 0; i < content.length; i += 1) {
      const item = content[i];
      if (!isRecord(item) || item.type !== "stroke") continue;
      if (pointsMap.size === strokeCount) {
        throw new Error("binary page: missing stroke point block");
      }
      pointsMap.set(i, readPointBlock(reader));
    }
  }

  if (pointsMap.size !== strokeCount || reader.pos !== bytes.length) {
    throw new Error("binary page: stroke blocks do not match skeleton");
  }

  return decodePageData(rawJson, pointsMap);
}

/**
 * Decodes stored page bytes in either UTF-8 JSON (compact or map) or ABPG v1 binary format.
 */
export function decodePageBytes(input: Uint8Array | ArrayBuffer | string): PageData {
  if (typeof input === "string") {
    return decodePageData(JSON.parse(input) as unknown);
  }
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (isBinaryPage(bytes)) {
    return decodeBinaryPage(bytes);
  }
  const text = new TextDecoder("utf-8").decode(bytes);
  return decodePageData(JSON.parse(text) as unknown);
}

/**
 * Encodes a PageData into ABPG v1 binary format (mirrors binaryPageBytes in page_codec.dart).
 * Useful for roundtrip testing and compact transfer.
 */
export function encodeBinaryPageBytes(page: PageData): Uint8Array {
  const blocks: Uint8Array[] = [];
  const skeletonElements = page.layers.content.map((el) => {
    if (el.type !== "stroke") {
      if (el.type === "unknown") return el.raw;
      return el;
    }
    const strokeEl: StrokeElement = el;
    blocks.push(encodePointBlock(strokeEl.data.points));
    return {
      ...strokeEl,
      data: {
        ...strokeEl.data,
        points: [],
      },
    };
  });

  const skeletonObj = {
    pageId: page.pageId,
    pageNumber: page.pageNumber,
    width: page.width,
    height: page.height,
    layers: {
      background: page.layers.background,
      content: skeletonElements,
    },
    assetReferences: page.assetReferences,
    createdAt: page.createdAt,
    modifiedAt: page.modifiedAt,
    pdfTextLayer: page.pdfTextLayer,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(skeletonObj));
  const writer = new ByteWriter();
  writer.bytes(BIN_MAGIC);
  writer.byte(BIN_VERSION);
  writer.varint(jsonBytes.length);
  writer.bytes(jsonBytes);
  writer.varint(blocks.length);
  for (const block of blocks) {
    writer.bytes(block);
  }
  return writer.take();
}

function encodePointBlock(points: StrokePoint[]): Uint8Array {
  const n = points.length;
  const xs = new Array<number>(n);
  const ys = new Array<number>(n);
  const ps = new Array<number>(n);
  const ts = new Array<number>(n);
  const ms = new Array<number>(n);
  let flags = 0;

  for (let i = 0; i < n; i += 1) {
    const p = points[i];
    xs[i] = Math.round(p.x * 1000);
    ys[i] = Math.round(p.y * 1000);
    ps[i] = Math.round(p.pressure * 1000);
    ts[i] = Math.round(p.tilt * 1000);
    ms[i] = Math.trunc(p.timestamp);
    if (ps[i] !== 500) flags |= 1;
    if (ts[i] !== 0) flags |= 2;
    if (ms[i] !== 0) flags |= 4;
  }

  const writer = new ByteWriter();
  writer.varint(n);
  writer.byte(flags);

  const writeDeltaRun = (values: number[]) => {
    let prev = 0;
    for (let i = 0; i < values.length; i += 1) {
      writer.zigzag(values[i] - prev);
      prev = values[i];
    }
  };

  writeDeltaRun(xs);
  writeDeltaRun(ys);
  if ((flags & 1) !== 0) writeDeltaRun(ps);
  if ((flags & 2) !== 0) writeDeltaRun(ts);
  if ((flags & 4) !== 0) writeDeltaRun(ms);
  return writer.take();
}
