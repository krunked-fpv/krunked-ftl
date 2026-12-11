import { beforeEach, describe, expect, it } from 'vitest';
import { SPRITE_SLOTS, WEAPON_SPRITE_SLOTS } from '../contracts/spriteSlots';
import {
  drawSprite1x,
  getSprite,
  hasSprite,
  registerManifestSprites,
  registerSpriteEntry,
  resetAtlases,
  type AtlasImageLike,
  type AtlasManifest,
  type DrawImageContextLike,
  type SpriteManifestEntry,
} from './atlasLoader';

interface FsModuleLike {
  existsSync(filePath: string): boolean;
  readFileSync(filePath: string): Uint8Array;
  readFileSync(filePath: string, encoding: 'utf8'): string;
  statSync(filePath: string): { readonly size: number };
}

interface PathModuleLike {
  dirname(p: string): string;
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
}

interface UrlModuleLike {
  fileURLToPath(url: string): string;
}

interface ZlibModuleLike {
  inflateSync(buf: Uint8Array): Uint8Array;
}

const loadNodeBuiltin = <T>(specifier: string): Promise<T> =>
  import(/* @vite-ignore */ specifier) as Promise<T>;

const fsMod = await loadNodeBuiltin<FsModuleLike>('node:fs');
const pathMod = await loadNodeBuiltin<PathModuleLike>('node:path');
const urlMod = await loadNodeBuiltin<UrlModuleLike>('node:url');
const zlibMod = await loadNodeBuiltin<ZlibModuleLike>('node:zlib');

const THIS_DIR = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
const PUBLIC_DIR = pathMod.resolve(THIS_DIR, '..', '..', 'public');
const MANIFEST_PATH = pathMod.join(PUBLIC_DIR, 'art', 'manifest.json');
const MAX_ATLAS_BYTES = 700 * 1024;
const BASE_CREW_SPECIES = ['terran', 'vexil', 'chitin', 'basalt', 'aether', 'mycel', 'ferric', 'prism'] as const;

interface DecodedPng {
  readonly width: number;
  readonly height: number;
  readonly bitDepth: number;
  readonly colorType: number;
  readonly compression: number;
  readonly filterMethod: number;
  readonly interlace: number;
  readonly nonZeroFilterRows: number;
  readonly rgba: Uint8Array;
}

function readU32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset]! << 24) >>> 0) +
    (buf[offset + 1]! << 16) +
    (buf[offset + 2]! << 8) +
    buf[offset + 3]!
  );
}

function decodePngStrict(bytes: Uint8Array): DecodedPng {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i += 1) {
    expect(bytes[i]).toBe(sig[i]);
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let compression = 0;
  let filterMethod = 0;
  let interlace = 0;
  const idatParts: Uint8Array[] = [];

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = readU32BE(bytes, offset);
    const tag = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (tag === 'IHDR') {
      width = readU32BE(bytes, dataStart);
      height = readU32BE(bytes, dataStart + 4);
      bitDepth = bytes[dataStart + 8]!;
      colorType = bytes[dataStart + 9]!;
      compression = bytes[dataStart + 10]!;
      filterMethod = bytes[dataStart + 11]!;
      interlace = bytes[dataStart + 12]!;
    } else if (tag === 'IDAT') {
      idatParts.push(bytes.subarray(dataStart, dataEnd));
    } else if (tag === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  const totalIdat = idatParts.reduce((sum, part) => sum + part.byteLength, 0);
  const combined = new Uint8Array(totalIdat);
  let cursor = 0;
  for (const part of idatParts) {
    combined.set(part, cursor);
    cursor += part.byteLength;
  }

  const inflated = zlibMod.inflateSync(combined);
  const stride = width * 4;
  expect(inflated.byteLength).toBe(height * (stride + 1));

  const rgba = new Uint8Array(height * stride);
  let nonZeroFilterRows = 0;
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    if (inflated[rowStart] !== 0) {
      nonZeroFilterRows += 1;
    }
    rgba.set(inflated.subarray(rowStart + 1, rowStart + 1 + stride), y * stride);
  }

  return { width, height, bitDepth, colorType, compression, filterMethod, interlace, nonZeroFilterRows, rgba };
}

const manifest = JSON.parse(fsMod.readFileSync(MANIFEST_PATH, 'utf8')) as AtlasManifest;
const decodedAtlases = new Map<string, DecodedPng>();
for (const [atlasId, entry] of Object.entries(manifest.atlases)) {
  const absPath = pathMod.join(PUBLIC_DIR, entry.file);
  expect(fsMod.existsSync(absPath), `missing atlas PNG: ${entry.file}`).toBe(true);
  decodedAtlases.set(atlasId, decodePngStrict(fsMod.readFileSync(absPath)));
}

describe('Packed RGBA8 1x Raster Atlases & Manifest Completeness', () => {
  it('records locked hiScale=1 RGBA8 filter-none header and Golden Ruler metadata', () => {
    expect(manifest.version).toBe(1);
    expect(manifest.hiScale).toBe(1);
    expect(manifest.pixelFormat).toBe('RGBA8');
    expect(manifest.pngFilter).toBe('none');
    expect(manifest.binaryAlpha).toBe(true);
    expect(manifest.goldenRuler.referenceKey).toBe('crew_terran_sheet');
    expect(manifest.goldenRuler.sourceHeightPx).toBeGreaterThan(0);
    expect(manifest.goldenRuler.targetHeightPx).toBe(19);
    expect(manifest.totalKeyCount).toBe(Object.keys(manifest.sprites).length);
    expect(manifest.baseKeyCount).toBeGreaterThanOrEqual(SPRITE_SLOTS.length - 8);
  });

  it('covers every single frozen slot in SPRITE_SLOTS with exact dimensions, frames, and anchors', () => {
    for (const slot of SPRITE_SLOTS) {
      const entry = manifest.sprites[slot.id];
      expect(entry, `manifest missing SPRITE_SLOTS entry "${slot.id}"`).toBeDefined();
      if (!entry) continue;

      expect(entry.category, slot.id).toBe(slot.category);
      expect(entry.frameWidth, slot.id).toBe(slot.frameWidth);
      expect(entry.frameHeight, slot.id).toBe(slot.frameHeight);
      expect(entry.frames, slot.id).toBe(slot.frames);
      expect(entry.stripCols, slot.id).toBe(slot.stripCols);
      expect(entry.stripRows, slot.id).toBe(slot.stripRows);
      expect(entry.w, slot.id).toBe(slot.frameWidth * slot.stripCols);
      expect(entry.h, slot.id).toBe(slot.frameHeight * slot.stripRows);
      expect(entry.anchorX, slot.id).toBe(slot.anchorX);
      expect(entry.anchorY, slot.id).toBe(slot.anchorY);
      expect(entry.fps, slot.id).toBe(slot.fps);
      expect(entry.integerScale, slot.id).toBe(slot.integerScale);
      expect(entry.outlinePx, slot.id).toBe(slot.outlinePx);
      expect(manifest.atlases[entry.atlas], `${slot.id} references unknown atlas "${entry.atlas}"`).toBeDefined();
    }

    for (const ws of WEAPON_SPRITE_SLOTS) {
      const entry = manifest.sprites[ws.id]!;
      expect(entry.mountAnchor, ws.id).toEqual(ws.mountAnchor);
      expect(entry.muzzleAnchor, ws.id).toEqual(ws.muzzleAnchor);
      expect(entry.readyLightAnchor, ws.id).toEqual(ws.readyLightAnchor);
      expect(entry.facing, ws.id).toBe(ws.id === 'wpn_boss_artillery' ? 'left' : 'right');
    }
  });

  it('enforces lossless RGBA8 (bitDepth=8, colorType=6), filter=none, strict binary alpha, and < 700 KB budget', () => {
    for (const [atlasId, meta] of Object.entries(manifest.atlases)) {
      const absPath = pathMod.join(PUBLIC_DIR, meta.file);
      const sizeBytes = fsMod.statSync(absPath).size;
      expect(sizeBytes, `${meta.file} byte mismatch`).toBe(meta.bytes);
      expect(sizeBytes, `${meta.file} exceeded 700 KB budget`).toBeLessThan(MAX_ATLAS_BYTES);

      const png = decodedAtlases.get(atlasId)!;
      expect(Number.isInteger(png.width) && png.width > 0, atlasId).toBe(true);
      expect(Number.isInteger(png.height) && png.height > 0, atlasId).toBe(true);
      expect(png.width, atlasId).toBe(meta.width);
      expect(png.height, atlasId).toBe(meta.height);
      expect(png.bitDepth, atlasId).toBe(8);
      expect(png.colorType, atlasId).toBe(6);
      expect(png.compression, atlasId).toBe(0);
      expect(png.filterMethod, atlasId).toBe(0);
      expect(png.interlace, atlasId).toBe(0);
      expect(png.nonZeroFilterRows, `${meta.file} must use PNG filter none`).toBe(0);

      let semiTransparent = 0;
      let dirtyTransparentRgb = 0;
      const rgba = png.rgba;
      for (let i = 0; i < rgba.length; i += 4) {
        const a = rgba[i + 3]!;
        if (a !== 0 && a !== 255) {
          semiTransparent += 1;
        } else if (a === 0 && (rgba[i]! !== 0 || rgba[i + 1]! !== 0 || rgba[i + 2]! !== 0)) {
          dirtyTransparentRgb += 1;
        }
      }
      expect(semiTransparent, `${meta.file} has semi-transparent pixels`).toBe(0);
      expect(dirtyTransparentRgb, `${meta.file} has non-zero RGB under alpha=0`).toBe(0);
    }
  });

  it('packs integer, non-overlapping, non-empty sprite rects inside each atlas', () => {
    const byAtlas = new Map<string, readonly { readonly key: string; readonly entry: SpriteManifestEntry }[]>();
    for (const [key, entry] of Object.entries(manifest.sprites)) {
      const png = decodedAtlases.get(entry.atlas)!;
      expect(Number.isInteger(entry.x) && Number.isInteger(entry.y), key).toBe(true);
      expect(entry.x).toBeGreaterThanOrEqual(0);
      expect(entry.y).toBeGreaterThanOrEqual(0);
      expect(entry.x + entry.w, key).toBeLessThanOrEqual(png.width);
      expect(entry.y + entry.h, key).toBeLessThanOrEqual(png.height);

      // Verify opaque raster coverage (frame 0 for normal sprites; full strip for bitmask-0 / ASCII-32 space sheets)
      const zeroFrameBlank = key === 'tile_deck_wall_mask' || key === 'ui_font_5x7';
      const checkW = zeroFrameBlank ? entry.w : entry.frameWidth;
      const checkH = zeroFrameBlank ? entry.h : entry.frameHeight;
      let opaqueCount = 0;
      for (let py = entry.y; py < entry.y + checkH; py += 1) {
        for (let px = entry.x; px < entry.x + checkW; px += 1) {
          if (png.rgba[(py * png.width + px) * 4 + 3] === 255) {
            opaqueCount += 1;
          }
        }
      }
      expect(opaqueCount, `sprite "${key}" contains no opaque pixels`).toBeGreaterThan(0);

      const list = [...(byAtlas.get(entry.atlas) ?? []), { key, entry }];
      byAtlas.set(entry.atlas, list);
    }

    for (const [atlasId, items] of byAtlas) {
      for (let i = 0; i < items.length; i += 1) {
        const a = items[i]!;
        for (let j = i + 1; j < items.length; j += 1) {
          const b = items[j]!;
          const overlaps =
            a.entry.x < b.entry.x + b.entry.w &&
            a.entry.x + a.entry.w > b.entry.x &&
            a.entry.y < b.entry.y + b.entry.h &&
            a.entry.y + a.entry.h > b.entry.y;
          expect(overlaps, `overlap in ${atlasId}: ${a.key} vs ${b.key}`).toBe(false);
        }
      }
    }
  });

  it('registers all 8 base alien crew species calibrated on the Golden Ruler baseline', () => {
    const crewPng = decodedAtlases.get('crew')!;
    for (const sp of BASE_CREW_SPECIES) {
      const key = `crew_${sp}_sheet`;
      const entry = manifest.sprites[key]!;
      expect(entry.isVariant, key).toBe(false);
      expect(entry.facing, key).toBe('right');

      let minY = entry.frameHeight;
      let maxY = -1;
      for (let fy = 0; fy < entry.frameHeight; fy += 1) {
        for (let fx = 0; fx < entry.frameWidth; fx += 1) {
          const a = crewPng.rgba[((entry.y + fy) * crewPng.width + (entry.x + fx)) * 4 + 3];
          if (a === 255) {
            if (fy < minY) minY = fy;
            if (fy > maxY) maxY = fy;
          }
        }
      }
      const height = maxY - minY + 1;
      expect(height, `${key} calibrated height`).toBeGreaterThanOrEqual(15);
      expect(height, `${key} calibrated height`).toBeLessThanOrEqual(21);
      expect(maxY, `${key} feet baseline alignment`).toBe(22);
    }
  });

  it('registers dedicated 3-phase flagship and 3 extra player hangar cruiser base slots right-facing before variants', () => {
    const keys = Object.keys(manifest.sprites);
    let seenVariant = false;
    for (const key of keys) {
      const entry = manifest.sprites[key]!;
      if (entry.isVariant) {
        seenVariant = true;
      } else {
        expect(seenVariant, `base key "${key}" appears after a variant key`).toBe(false);
      }
    }
    for (const key of [
      'hull_boss_phase_1',
      'hull_boss_phase_2',
      'hull_boss_phase_3',
      'hull_player_carrier_a',
      'hull_player_cutter_a',
      'hull_player_psion_a',
      'portrait_ferric',
      'portrait_prism',
    ]) {
      const entry = manifest.sprites[key];
      expect(entry, `missing base slot "${key}"`).toBeDefined();
      expect(entry?.isVariant, `${key} should be a base slot`).toBe(false);
      expect(entry?.derivedFrom, `${key} should not be derived`).toBeNull();
      expect(entry?.facing, `${key} facing contract`).toBe('right');
    }
  });
});

describe('atlasLoader capability checks, base-first protection, and strict 1x rounding', () => {
  beforeEach(() => {
    resetAtlases();
  });

  function makeMockCtx() {
    const calls: readonly unknown[][] = [];
    const mutableCalls: unknown[][] = calls as unknown[][];
    const ctx: DrawImageContextLike = {
      imageSmoothingEnabled: true,
      save() {
        mutableCalls.push(['save']);
      },
      restore() {
        mutableCalls.push(['restore']);
      },
      translate(x: number, y: number) {
        mutableCalls.push(['translate', x, y]);
      },
      scale(x: number, y: number) {
        mutableCalls.push(['scale', x, y]);
      },
      drawImage(...args: unknown[]) {
        mutableCalls.push(['drawImage', ...args.slice(1)]);
      },
    };
    return { ctx, calls };
  }

  it('prevents variant keys from overwriting base sprite registrations', () => {
    const imgA: AtlasImageLike = { width: 64, height: 64, naturalWidth: 64, naturalHeight: 64 };
    const imgB: AtlasImageLike = { width: 64, height: 64, naturalWidth: 64, naturalHeight: 64 };
    const baseSpec: SpriteManifestEntry = {
      atlas: 'a',
      category: 'crew',
      x: 0,
      y: 0,
      w: 20,
      h: 24,
      frameWidth: 20,
      frameHeight: 24,
      frames: 1,
      stripCols: 1,
      stripRows: 1,
      anchorX: 10,
      anchorY: 22,
      fps: 0,
      integerScale: 1,
      outlinePx: 1,
      facing: 'right',
      isVariant: false,
      derivedFrom: null,
    };

    expect(hasSprite('crew_terran_sheet')).toBe(false);
    expect(registerSpriteEntry('crew_terran_sheet', baseSpec, imgA)).toBe(true);
    expect(hasSprite('crew_terran_sheet')).toBe(true);
    expect(registerSpriteEntry('crew_terran_sheet', { ...baseSpec, isVariant: true, derivedFrom: 'x' }, imgB)).toBe(false);
    expect(getSprite('crew_terran_sheet')?.image).toBe(imgA);
    expect(getSprite('crew_terran_sheet')?.isVariant).toBe(false);
  });

  it('snaps coordinates with Math.round, disables smoothing, supports flipX, and rejects fractional scale', () => {
    const fakeImages = new Map<string, AtlasImageLike>(
      Object.entries(manifest.atlases).map(([id, a]) => [id, { width: a.width, height: a.height, naturalWidth: a.width, naturalHeight: a.height }]),
    );
    const count = registerManifestSprites(manifest, fakeImages);
    expect(count).toBe(manifest.totalKeyCount);
    expect(hasSprite('hull_player_vanguard_a')).toBe(true);
    expect(hasSprite('nonexistent_slot')).toBe(false);

    const { ctx, calls } = makeMockCtx();
    const terran = getSprite('crew_terran_sheet')!;
    expect(drawSprite1x(ctx, 'crew_terran_sheet', 100.6, 55.2, { frame: 10 })).toBe(true);
    expect(ctx.imageSmoothingEnabled).toBe(false);
    // frame 10 in 8-col strip -> col 2, row 1; rounded pivot (101, 55) minus anchor (10, 22) = (91, 33)
    expect(calls[0]).toEqual(['drawImage', terran.x + 40, terran.y + 24, 20, 24, 91, 33, 20, 24]);

    expect(drawSprite1x(ctx, 'bg_nebula_lowfreq_plate', 0.4, -0.4, { frame: 1, useAnchor: false })).toBe(true);
    expect(calls[1]).toEqual(['drawImage', 320, 0, 320, 180, 0, 0, 640, 360]);

    const { ctx: flipCtx, calls: flipCalls } = makeMockCtx();
    expect(drawSprite1x(flipCtx, 'hull_enemy_fighter', 512.4, 180.7, { flipX: true })).toBe(true);
    expect(flipCalls[0]).toEqual(['save']);
    expect(flipCalls[1]).toEqual(['translate', 512, 181]);
    expect(flipCalls[2]).toEqual(['scale', -1, 1]);
    expect(flipCalls[4]).toEqual(['restore']);

    expect(() => drawSprite1x(ctx, 'crew_terran_sheet', 10, 10, { scale: 1.5 })).toThrow(RangeError);
    expect(drawSprite1x(ctx, 'missing_sprite', 0, 0)).toBe(false);
  });

  it('ignores stale manifest registration generations during async races', () => {
    const fakeImages = new Map<string, AtlasImageLike>(
      Object.entries(manifest.atlases).map(([id, a]) => [id, { width: a.width, height: a.height, naturalWidth: a.width, naturalHeight: a.height }]),
    );
    const ignored = registerManifestSprites(manifest, fakeImages, -1);
    expect(ignored).toBe(0);
    expect(hasSprite('hull_player_vanguard_a')).toBe(false);
  });
});
