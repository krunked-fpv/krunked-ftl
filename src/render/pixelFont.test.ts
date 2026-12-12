import { describe, expect, it } from 'vitest';
import {
  PIXEL_FONT_HEIGHT,
  PIXEL_FONT_LINE_HEIGHT,
  drawPixelText,
  getPixelGlyph,
  measurePixelText,
  truncatePixelText,
  wrapPixelText,
} from './pixelFont';

function glyphHasPixel(ch: string, x: number, y: number): boolean {
  const g = getPixelGlyph(ch)!;
  const row = g.rows[y] ?? 0;
  return ((row >> (g.width - 1 - x)) & 1) === 1;
}

describe('Crisp 1x Bitmap Font (`pixelFont.ts`)', () => {
  it('renders crisp true-diagonal N, distinct 5px M/W, and open counters on R/A/G/D/O/Q/0/S/K', () => {
    expect(PIXEL_FONT_HEIGHT).toBe(5);
    expect(PIXEL_FONT_LINE_HEIGHT).toBe(8);

    // True diagonal N (5x5): left stem, right stem, diagonal stepping (1,1) -> (2,2) -> (3,3), NOT flat top bar!
    const nGlyph = getPixelGlyph('N')!;
    expect(nGlyph.width).toBe(5);
    expect(glyphHasPixel('N', 2, 0)).toBe(false); // top center open (not boxy arch)
    expect(glyphHasPixel('N', 1, 1)).toBe(true);
    expect(glyphHasPixel('N', 2, 2)).toBe(true);
    expect(glyphHasPixel('N', 3, 3)).toBe(true);

    // Distinct 5x5 M & W with clean center peaks/valleys
    expect(getPixelGlyph('M')!.width).toBe(5);
    expect(glyphHasPixel('M', 2, 0)).toBe(false);
    expect(glyphHasPixel('M', 2, 2)).toBe(true);
    expect(glyphHasPixel('M', 2, 4)).toBe(false);

    expect(getPixelGlyph('W')!.width).toBe(5);
    expect(glyphHasPixel('W', 2, 0)).toBe(false);
    expect(glyphHasPixel('W', 2, 2)).toBe(true);
    expect(glyphHasPixel('W', 2, 4)).toBe(false);

    // Open interior counters on R, A, G, D, O, Q, 0, S, K
    expect(glyphHasPixel('O', 1, 2)).toBe(false);
    expect(glyphHasPixel('O', 2, 2)).toBe(false);
    expect(glyphHasPixel('D', 1, 2)).toBe(false);
    expect(glyphHasPixel('D', 2, 2)).toBe(false);
    expect(glyphHasPixel('A', 1, 1)).toBe(false);
    expect(glyphHasPixel('A', 2, 1)).toBe(false);
    expect(glyphHasPixel('R', 1, 1)).toBe(false);
    expect(glyphHasPixel('R', 2, 1)).toBe(false);
    expect(glyphHasPixel('G', 1, 2)).toBe(false);
    expect(glyphHasPixel('Q', 1, 1)).toBe(false);
    expect(glyphHasPixel('Q', 2, 1)).toBe(false);
    expect(glyphHasPixel('0', 1, 1)).toBe(false);
    expect(glyphHasPixel('0', 2, 2)).toBe(false);
    expect(glyphHasPixel('S', 2, 1)).toBe(false);
    expect(glyphHasPixel('S', 1, 3)).toBe(false);
    expect(glyphHasPixel('K', 1, 0)).toBe(false);
    expect(glyphHasPixel('K', 1, 4)).toBe(false);
  });

  it('draws strictly integer rects with crisp (+1,+1) #000000 drop shadows and measures/wraps accurately', () => {
    const rects: { x: number; y: number; w: number; h: number; fillStyle: string }[] = [];
    const mock = {
      fillStyle: '#000000',
      fillRect(x: number, y: number, w: number, h: number) {
        rects.push({ x, y, w, h, fillStyle: mock.fillStyle });
      },
    };
    const ctx = mock as unknown as CanvasRenderingContext2D;

    drawPixelText(ctx, 'NEW VOYAGE', 10.4, 20.6, '#ffffff', true);
    expect(rects.length).toBeGreaterThan(20);
    for (const r of rects) {
      expect(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w) && Number.isInteger(r.h)).toBe(true);
    }
    const shadows = rects.filter((r) => r.fillStyle === '#000000');
    const glyphs = rects.filter((r) => r.fillStyle === '#ffffff');
    expect(shadows.length).toBe(glyphs.length);
    expect(shadows[0]!.x).toBe(glyphs[0]!.x + 1);
    expect(shadows[0]!.y).toBe(glyphs[0]!.y + 1);

    expect(measurePixelText('NEW VOYAGE')).toBeGreaterThan(measurePixelText('NEW'));
    expect(truncatePixelText('VERY LONG TITLE LABEL', 32).endsWith('..')).toBe(true);
    const wrapped = wrapPixelText('SPACE PAUSES ANYTIME HOVER ANY ICON FOR TIPS', 120);
    expect(wrapped.length).toBeGreaterThanOrEqual(2);
    for (const line of wrapped) {
      expect(measurePixelText(line)).toBeLessThanOrEqual(120);
    }
  });
});
