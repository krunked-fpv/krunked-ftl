/**
 * Zero-antialiasing 3x5 bitmap pixel font helper for native 640x360 `1x` HUD rendering.
 * Keeps every glyph pixel-locked with zero browser subpixel mixels.
 */

const GLYPHS: Readonly<Record<string, readonly [number, number, number, number, number]>> = {
  A: [0b010, 0b101, 0b111, 0b101, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  F: [0b111, 0b100, 0b110, 0b100, 0b100],
  G: [0b011, 0b100, 0b101, 0b101, 0b011],
  H: [0b101, 0b101, 0b111, 0b101, 0b101],
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  J: [0b001, 0b001, 0b001, 0b101, 0b010],
  K: [0b101, 0b101, 0b110, 0b101, 0b101],
  L: [0b100, 0b100, 0b100, 0b100, 0b111],
  M: [0b101, 0b111, 0b111, 0b101, 0b101],
  N: [0b110, 0b101, 0b101, 0b101, 0b101],
  O: [0b010, 0b101, 0b101, 0b101, 0b010],
  P: [0b110, 0b101, 0b110, 0b100, 0b100],
  Q: [0b010, 0b101, 0b101, 0b111, 0b011],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  S: [0b011, 0b100, 0b010, 0b001, 0b110],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  U: [0b101, 0b101, 0b101, 0b101, 0b111],
  V: [0b101, 0b101, 0b101, 0b101, 0b010],
  W: [0b101, 0b101, 0b111, 0b111, 0b101],
  X: [0b101, 0b101, 0b010, 0b101, 0b101],
  Y: [0b101, 0b101, 0b010, 0b010, 0b010],
  Z: [0b111, 0b001, 0b010, 0b100, 0b111],
  '0': [0b111, 0b101, 0b101, 0b101, 0b111],
  '1': [0b010, 0b110, 0b010, 0b010, 0b111],
  '2': [0b110, 0b001, 0b010, 0b100, 0b111],
  '3': [0b110, 0b001, 0b010, 0b001, 0b110],
  '4': [0b101, 0b101, 0b111, 0b001, 0b001],
  '5': [0b111, 0b100, 0b110, 0b001, 0b110],
  '6': [0b011, 0b100, 0b111, 0b101, 0b111],
  '7': [0b111, 0b001, 0b010, 0b010, 0b010],
  '8': [0b111, 0b101, 0b111, 0b101, 0b111],
  '9': [0b111, 0b101, 0b111, 0b001, 0b110],
  '/': [0b001, 0b001, 0b010, 0b100, 0b100],
  ':': [0b000, 0b010, 0b000, 0b010, 0b000],
  '.': [0b000, 0b000, 0b000, 0b000, 0b010],
  '-': [0b000, 0b000, 0b111, 0b000, 0b000],
  '+': [0b000, 0b010, 0b111, 0b010, 0b000],
  '=': [0b000, 0b111, 0b000, 0b111, 0b000],
  '@': [0b111, 0b101, 0b111, 0b100, 0b011],
  '|': [0b010, 0b010, 0b010, 0b010, 0b010],
  '[': [0b110, 0b100, 0b100, 0b100, 0b110],
  ']': [0b011, 0b001, 0b001, 0b001, 0b011],
  '%': [0b101, 0b001, 0b010, 0b100, 0b101],
  '!': [0b010, 0b010, 0b010, 0b000, 0b010],
  '?': [0b110, 0b001, 0b010, 0b000, 0b010],
  ',': [0b000, 0b000, 0b000, 0b010, 0b100],
  '(': [0b001, 0b010, 0b010, 0b010, 0b001],
  ')': [0b100, 0b010, 0b010, 0b010, 0b100],
  '>': [0b100, 0b010, 0b001, 0b010, 0b100],
  '<': [0b001, 0b010, 0b100, 0b010, 0b001],
  '#': [0b101, 0b111, 0b101, 0b111, 0b101],
  '*': [0b101, 0b010, 0b111, 0b010, 0b101],
  '&': [0b110, 0b101, 0b110, 0b101, 0b011],
  "'": [0b010, 0b010, 0b000, 0b000, 0b000],
  '"': [0b101, 0b101, 0b000, 0b000, 0b000],
  ';': [0b000, 0b010, 0b000, 0b010, 0b100],
  '—': [0b000, 0b000, 0b111, 0b000, 0b000],
  ' ': [0b000, 0b000, 0b000, 0b000, 0b000],
};

export function measurePixelText(text: string): number {
  return text.length === 0 ? 0 : text.length * 4 - 1;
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
  const ox = Math.trunc(x);
  const oy = Math.trunc(y);
  const upper = text.toUpperCase();

  if (shadow && shadowAlpha > 0) {
    const clampedShadow = shadowAlpha >= 1 ? 1 : shadowAlpha;
    const prevAlpha = ctx.globalAlpha;
    if (clampedShadow < 1) {
      ctx.globalAlpha = prevAlpha * clampedShadow;
    }
    ctx.fillStyle = '#000000';
    for (let i = 0; i < upper.length; i += 1) {
      const ch = upper.charAt(i);
      const rows = GLYPHS[ch];
      if (!rows) continue;
      const gx = ox + i * 4;
      for (let r = 0; r < 5; r += 1) {
        const mask = rows[r] ?? 0;
        if (mask & 0b100) ctx.fillRect(gx + 1, oy + r + 1, 1, 1);
        if (mask & 0b010) ctx.fillRect(gx + 2, oy + r + 1, 1, 1);
        if (mask & 0b001) ctx.fillRect(gx + 3, oy + r + 1, 1, 1);
      }
    }
    if (clampedShadow < 1) {
      ctx.globalAlpha = prevAlpha;
    }
  }

  ctx.fillStyle = color;
  for (let i = 0; i < upper.length; i += 1) {
    const ch = upper.charAt(i);
    const rows = GLYPHS[ch];
    if (!rows) continue;
    const gx = ox + i * 4;
    for (let r = 0; r < 5; r += 1) {
      const mask = rows[r] ?? 0;
      if (mask & 0b100) ctx.fillRect(gx, oy + r, 1, 1);
      if (mask & 0b010) ctx.fillRect(gx + 1, oy + r, 1, 1);
      if (mask & 0b001) ctx.fillRect(gx + 2, oy + r, 1, 1);
    }
  }
}

/**
 * Draws zero-antialiasing 3x5 bitmap glyphs ringed by a crisp 1px cardinal ink outline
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
  const ox = Math.trunc(x);
  const oy = Math.trunc(y);
  const upper = text.toUpperCase();

  if (outlineRelativeAlpha > 0) {
    const clampedOutline = outlineRelativeAlpha >= 1 ? 1 : outlineRelativeAlpha;
    const prevAlpha = ctx.globalAlpha;
    if (clampedOutline < 1) {
      ctx.globalAlpha = prevAlpha * clampedOutline;
    }
    ctx.fillStyle = '#000000';
    for (let i = 0; i < upper.length; i += 1) {
      const rows = GLYPHS[upper.charAt(i)];
      if (!rows) continue;
      const gx = ox + i * 4;
      for (let r = 0; r < 5; r += 1) {
        const mask = rows[r] ?? 0;
        if (mask === 0) continue;
        for (let b = 0; b < 3; b += 1) {
          if ((mask & (0b100 >> b)) === 0) continue;
          const px = gx + b;
          const py = oy + r;
          ctx.fillRect(px - 1, py, 1, 1);
          ctx.fillRect(px + 1, py, 1, 1);
          ctx.fillRect(px, py - 1, 1, 1);
          ctx.fillRect(px, py + 1, 1, 1);
          ctx.fillRect(px + 1, py + 1, 1, 1);
        }
      }
    }
    if (clampedOutline < 1) {
      ctx.globalAlpha = prevAlpha;
    }
  }

  drawPixelText(ctx, upper, ox, oy, color, false);
}
