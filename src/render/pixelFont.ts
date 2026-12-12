/**
 * Zero-antialiasing crisp proportional bitmap pixel font (`5px` cap height, `1..5px` glyph widths,
 * `+1px` horizontal character tracking) for native `1x` (`768x432` Wide / `640x360` Classic) rendering.
 * Keeps every glyph strictly pixel-locked (`Math.round`) with zero browser subpixel mixels.
 */

export interface PixelGlyph {
  readonly width: number;
  readonly rows: readonly [number, number, number, number, number];
}

export const PIXEL_FONT_HEIGHT = 5;
export const PIXEL_FONT_TRACKING = 1;
export const PIXEL_FONT_LINE_HEIGHT = 8;

const GLYPHS: Readonly<Record<string, PixelGlyph>> = {
  A: { width: 4, rows: [0b0110, 0b1001, 0b1111, 0b1001, 0b1001] },
  B: { width: 4, rows: [0b1110, 0b1001, 0b1110, 0b1001, 0b1110] },
  C: { width: 4, rows: [0b0111, 0b1000, 0b1000, 0b1000, 0b0111] },
  D: { width: 4, rows: [0b1110, 0b1001, 0b1001, 0b1001, 0b1110] },
  E: { width: 4, rows: [0b1111, 0b1000, 0b1110, 0b1000, 0b1111] },
  F: { width: 4, rows: [0b1111, 0b1000, 0b1110, 0b1000, 0b1000] },
  G: { width: 4, rows: [0b0111, 0b1000, 0b1011, 0b1001, 0b0111] },
  H: { width: 4, rows: [0b1001, 0b1001, 0b1111, 0b1001, 0b1001] },
  I: { width: 3, rows: [0b111, 0b010, 0b010, 0b010, 0b111] },
  J: { width: 4, rows: [0b0011, 0b0001, 0b0001, 0b1001, 0b0110] },
  K: { width: 4, rows: [0b1001, 0b1010, 0b1100, 0b1010, 0b1001] },
  L: { width: 4, rows: [0b1000, 0b1000, 0b1000, 0b1000, 0b1111] },
  M: { width: 5, rows: [0b10001, 0b11011, 0b10101, 0b10001, 0b10001] },
  N: { width: 5, rows: [0b10001, 0b11001, 0b10101, 0b10011, 0b10001] },
  O: { width: 4, rows: [0b0110, 0b1001, 0b1001, 0b1001, 0b0110] },
  P: { width: 4, rows: [0b1110, 0b1001, 0b1110, 0b1000, 0b1000] },
  Q: { width: 5, rows: [0b01100, 0b10010, 0b10010, 0b10110, 0b01101] },
  R: { width: 4, rows: [0b1110, 0b1001, 0b1110, 0b1010, 0b1001] },
  S: { width: 4, rows: [0b0111, 0b1000, 0b0110, 0b0001, 0b1110] },
  T: { width: 3, rows: [0b111, 0b010, 0b010, 0b010, 0b010] },
  U: { width: 4, rows: [0b1001, 0b1001, 0b1001, 0b1001, 0b0110] },
  V: { width: 5, rows: [0b10001, 0b10001, 0b01010, 0b01010, 0b00100] },
  W: { width: 5, rows: [0b10001, 0b10001, 0b10101, 0b11011, 0b10001] },
  X: { width: 5, rows: [0b10001, 0b01010, 0b00100, 0b01010, 0b10001] },
  Y: { width: 5, rows: [0b10001, 0b01010, 0b00100, 0b00100, 0b00100] },
  Z: { width: 4, rows: [0b1111, 0b0010, 0b0100, 0b1000, 0b1111] },
  '0': { width: 4, rows: [0b1111, 0b1001, 0b1001, 0b1001, 0b1111] },
  '1': { width: 3, rows: [0b010, 0b110, 0b010, 0b010, 0b111] },
  '2': { width: 4, rows: [0b0110, 0b1001, 0b0010, 0b0100, 0b1111] },
  '3': { width: 4, rows: [0b1110, 0b0001, 0b0110, 0b0001, 0b1110] },
  '4': { width: 4, rows: [0b1001, 0b1001, 0b1111, 0b0001, 0b0001] },
  '5': { width: 4, rows: [0b1111, 0b1000, 0b1110, 0b0001, 0b1110] },
  '6': { width: 4, rows: [0b0111, 0b1000, 0b1110, 0b1001, 0b0110] },
  '7': { width: 4, rows: [0b1111, 0b0001, 0b0010, 0b0100, 0b0100] },
  '8': { width: 4, rows: [0b0110, 0b1001, 0b0110, 0b1001, 0b0110] },
  '9': { width: 4, rows: [0b0110, 0b1001, 0b0111, 0b0001, 0b1110] },
  '/': { width: 3, rows: [0b001, 0b001, 0b010, 0b100, 0b100] },
  ':': { width: 1, rows: [0b0, 0b1, 0b0, 0b1, 0b0] },
  '.': { width: 1, rows: [0b0, 0b0, 0b0, 0b0, 0b1] },
  '-': { width: 3, rows: [0b000, 0b000, 0b111, 0b000, 0b000] },
  '+': { width: 3, rows: [0b000, 0b010, 0b111, 0b010, 0b000] },
  '=': { width: 3, rows: [0b000, 0b111, 0b000, 0b111, 0b000] },
  '@': { width: 5, rows: [0b01110, 0b10001, 0b10111, 0b10000, 0b01110] },
  '|': { width: 1, rows: [0b1, 0b1, 0b1, 0b1, 0b1] },
  '[': { width: 2, rows: [0b11, 0b10, 0b10, 0b10, 0b11] },
  ']': { width: 2, rows: [0b11, 0b01, 0b01, 0b01, 0b11] },
  '%': { width: 5, rows: [0b10001, 0b00010, 0b00100, 0b01000, 0b10001] },
  '!': { width: 1, rows: [0b1, 0b1, 0b1, 0b0, 0b1] },
  '?': { width: 4, rows: [0b0110, 0b1001, 0b0010, 0b0000, 0b0010] },
  ',': { width: 2, rows: [0b00, 0b00, 0b00, 0b01, 0b10] },
  '(': { width: 2, rows: [0b01, 0b10, 0b10, 0b10, 0b01] },
  ')': { width: 2, rows: [0b10, 0b01, 0b01, 0b01, 0b10] },
  '>': { width: 3, rows: [0b100, 0b010, 0b001, 0b010, 0b100] },
  '<': { width: 3, rows: [0b001, 0b010, 0b100, 0b010, 0b001] },
  '#': { width: 5, rows: [0b01010, 0b11111, 0b01010, 0b11111, 0b01010] },
  '*': { width: 3, rows: [0b101, 0b010, 0b111, 0b010, 0b101] },
  '&': { width: 4, rows: [0b0110, 0b1001, 0b0110, 0b1010, 0b0101] },
  "'": { width: 1, rows: [0b1, 0b1, 0b0, 0b0, 0b0] },
  '"': { width: 3, rows: [0b101, 0b101, 0b000, 0b000, 0b000] },
  ';': { width: 2, rows: [0b00, 0b01, 0b00, 0b01, 0b10] },
  '_': { width: 3, rows: [0b000, 0b000, 0b000, 0b000, 0b111] },
  '—': { width: 3, rows: [0b000, 0b000, 0b111, 0b000, 0b000] },
  ' ': { width: 3, rows: [0b000, 0b000, 0b000, 0b000, 0b000] },
};

const FALLBACK_GLYPH: PixelGlyph = GLYPHS[' ']!;

export function getPixelGlyph(ch: string): PixelGlyph | undefined {
  return GLYPHS[ch.toUpperCase()];
}

export function measurePixelText(text: string): number {
  if (text.length === 0) return 0;
  const upper = text.toUpperCase();
  let total = 0;
  for (let i = 0; i < upper.length; i += 1) {
    const glyph = GLYPHS[upper.charAt(i)] ?? FALLBACK_GLYPH;
    total += glyph.width;
    if (i < upper.length - 1) total += PIXEL_FONT_TRACKING;
  }
  return total;
}

export function truncatePixelText(text: string, maxWidthPx: number, ellipsis = '..'): string {
  if (measurePixelText(text) <= maxWidthPx) return text;
  const ellW = ellipsis.length > 0 ? measurePixelText(ellipsis) : 0;
  let cut = text.length;
  while (cut > 0 && measurePixelText(text.slice(0, cut)) + (ellW > 0 ? ellW + PIXEL_FONT_TRACKING : 0) > maxWidthPx) {
    cut -= 1;
  }
  return cut > 0 ? `${text.slice(0, cut).trimEnd()}${ellipsis}` : ellipsis.slice(0, 1);
}

export function wrapPixelText(text: string, maxWidthPx: number): readonly string[] {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur.length === 0 ? w : `${cur} ${w}`;
    if (measurePixelText(candidate) <= maxWidthPx) {
      cur = candidate;
    } else {
      if (cur.length > 0) out.push(cur);
      cur = measurePixelText(w) <= maxWidthPx ? w : truncatePixelText(w, maxWidthPx, '');
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  shadow = true,
  shadowAlpha = 1,
): void {
  const ox = Math.round(x);
  const oy = Math.round(y);
  const upper = text.toUpperCase();

  if (shadow && shadowAlpha > 0) {
    const clampedShadow = shadowAlpha >= 1 ? 1 : shadowAlpha;
    const prevAlpha = ctx.globalAlpha;
    if (clampedShadow < 1) {
      ctx.globalAlpha = prevAlpha * clampedShadow;
    }
    ctx.fillStyle = '#000000';
    let cursor = ox;
    for (let i = 0; i < upper.length; i += 1) {
      const glyph = GLYPHS[upper.charAt(i)] ?? FALLBACK_GLYPH;
      const w = glyph.width;
      const topBit = 1 << (w - 1);
      for (let r = 0; r < PIXEL_FONT_HEIGHT; r += 1) {
        const mask = glyph.rows[r] ?? 0;
        if (mask === 0) continue;
        for (let b = 0; b < w; b += 1) {
          if (mask & (topBit >> b)) {
            ctx.fillRect(cursor + b + 1, oy + r + 1, 1, 1);
          }
        }
      }
      cursor += w + PIXEL_FONT_TRACKING;
    }
    if (clampedShadow < 1) {
      ctx.globalAlpha = prevAlpha;
    }
  }

  ctx.fillStyle = color;
  let cursor = ox;
  for (let i = 0; i < upper.length; i += 1) {
    const glyph = GLYPHS[upper.charAt(i)] ?? FALLBACK_GLYPH;
    const w = glyph.width;
    const topBit = 1 << (w - 1);
    for (let r = 0; r < PIXEL_FONT_HEIGHT; r += 1) {
      const mask = glyph.rows[r] ?? 0;
      if (mask === 0) continue;
      for (let b = 0; b < w; b += 1) {
        if (mask & (topBit >> b)) {
          ctx.fillRect(cursor + b, oy + r, 1, 1);
        }
      }
    }
    cursor += w + PIXEL_FONT_TRACKING;
  }
}

/**
 * Draws zero-antialiasing bitmap glyphs ringed by a crisp 1px cardinal ink outline
 * plus drop-shadow pixel so world-space combat callouts stay legible over bright beams,
 * shields, and hull highlights. Respects caller `outlineRelativeAlpha` for pop-free fades.
 */
export function drawPixelTextOutlined(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  outlineRelativeAlpha = 1,
): void {
  const ox = Math.round(x);
  const oy = Math.round(y);
  const upper = text.toUpperCase();

  if (outlineRelativeAlpha > 0) {
    const clampedOutline = outlineRelativeAlpha >= 1 ? 1 : outlineRelativeAlpha;
    const prevAlpha = ctx.globalAlpha;
    if (clampedOutline < 1) {
      ctx.globalAlpha = prevAlpha * clampedOutline;
    }
    ctx.fillStyle = '#000000';
    let cursor = ox;
    for (let i = 0; i < upper.length; i += 1) {
      const glyph = GLYPHS[upper.charAt(i)] ?? FALLBACK_GLYPH;
      const w = glyph.width;
      const topBit = 1 << (w - 1);
      for (let r = 0; r < PIXEL_FONT_HEIGHT; r += 1) {
        const mask = glyph.rows[r] ?? 0;
        if (mask === 0) continue;
        for (let b = 0; b < w; b += 1) {
          if ((mask & (topBit >> b)) === 0) continue;
          const px = cursor + b;
          const py = oy + r;
          ctx.fillRect(px - 1, py, 1, 1);
          ctx.fillRect(px + 1, py, 1, 1);
          ctx.fillRect(px, py - 1, 1, 1);
          ctx.fillRect(px, py + 1, 1, 1);
          ctx.fillRect(px + 1, py + 1, 1, 1);
        }
      }
      cursor += w + PIXEL_FONT_TRACKING;
    }
    if (clampedOutline < 1) {
      ctx.globalAlpha = prevAlpha;
    }
  }

  drawPixelText(ctx, upper, ox, oy, color, false);
}
