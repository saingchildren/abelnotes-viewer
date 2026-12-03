export interface RgbaComponents {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function unpackArgb(argb: number): RgbaComponents {
  const u = argb >>> 0;
  return {
    a: ((u >>> 24) & 0xff) / 255,
    r: (u >>> 16) & 0xff,
    g: (u >>> 8) & 0xff,
    b: u & 0xff,
  };
}

export function argbToCss(argb: number, opacityMultiplier = 1): string {
  const { r, g, b, a } = unpackArgb(argb);
  const finalAlpha = Math.max(0, Math.min(1, a * opacityMultiplier));
  return `rgba(${r}, ${g}, ${b}, ${Number(finalAlpha.toFixed(4))})`;
}

/**
 * Mirrors CanvasRenderEngine.highlighterInk(Color c):
 * 35% tint premixed onto white (#FFFFFF), drawn with globalCompositeOperation = "darken"
 * so crossing strokes of one color read as a single uniform highlighter mark.
 */
export function highlighterInkCss(argb: number): string {
  const { r, g, b } = unpackArgb(argb);
  const alpha = 0.35;
  const outR = Math.round(r * alpha + 255 * (1 - alpha));
  const outG = Math.round(g * alpha + 255 * (1 - alpha));
  const outB = Math.round(b * alpha + 255 * (1 - alpha));
  return `rgb(${outR}, ${outG}, ${outB})`;
}

export function relativeLuminance(argb: number): number {
  const { r, g, b } = unpackArgb(argb);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
