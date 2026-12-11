/**
 * IRON VECTOR (`krunked-ftl`) — Monotonic `1x` Raster Atlas Loader & Integer Blitter.
 *
 * All rendering hooks gate strictly on `hasSprite(key)` capability checks.
 * Enforces base-first key registration (variants may never overwrite base keys),
 * `imageSmoothingEnabled = false`, `Math.round()` integer pixel snapping, and
 * strictly integer scaling (`1x` for gameplay sprites; `1x` or `2x` for vistas).
 */

import type { Point2 } from '../contracts';
import type { SpriteCategory } from '../contracts/spriteSlots';

export interface AtlasFileEntry {
  readonly file: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly bitDepth: number;
  readonly colorType: number;
  readonly filter: string;
}

export interface SpriteManifestEntry {
  readonly atlas: string;
  readonly category: SpriteCategory;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly frames: number;
  readonly stripCols: number;
  readonly stripRows: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly fps: number;
  readonly integerScale: 1 | 2;
  readonly outlinePx: 0 | 1 | 2;
  readonly facing: 'right' | 'left';
  readonly isVariant: boolean;
  readonly derivedFrom: string | null;
  readonly mountAnchor?: Point2;
  readonly muzzleAnchor?: Point2;
  readonly readyLightAnchor?: Point2;
}

export interface GoldenRulerMeta {
  readonly referenceKey: string;
  readonly sourceHeightPx: number;
  readonly targetHeightPx: number;
  readonly scale: number;
}

export interface AtlasManifest {
  readonly version: number;
  readonly hiScale: 1;
  readonly pixelFormat: 'RGBA8';
  readonly pngFilter: 'none';
  readonly binaryAlpha: boolean;
  readonly goldenRuler: GoldenRulerMeta;
  readonly baseKeyCount: number;
  readonly totalKeyCount: number;
  readonly atlases: Readonly<Record<string, AtlasFileEntry>>;
  readonly sprites: Readonly<Record<string, SpriteManifestEntry>>;
}

export interface AtlasImageLike {
  readonly width: number;
  readonly height: number;
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
}

export interface LoadedSprite extends SpriteManifestEntry {
  readonly key: string;
  readonly image: AtlasImageLike;
}

export interface DrawSprite1xOptions {
  /** Frame index inside `[0, frames - 1]` (wrapped if negative or `>= frames`). */
  readonly frame?: number;
  /** Flip horizontally around the anchor (or frame center when `useAnchor === false`). */
  readonly flipX?: boolean;
  /** Flip vertically around the anchor (or frame center when `useAnchor === false`). */
  readonly flipY?: boolean;
  /** Subtract manifest `anchorX`/`anchorY` from `(x, y)`. Defaults to `true`. */
  readonly useAnchor?: boolean;
  /** Strict positive integer scale override. Defaults to `sprite.integerScale`. */
  readonly scale?: number;
}

export interface AtlasLoadResult {
  readonly loaded: boolean;
  readonly stale: boolean;
  readonly atlasCount: number;
  readonly spriteCount: number;
  readonly failedAtlases: readonly string[];
}

export type DrawImageContextLike = Pick<
  CanvasRenderingContext2D,
  'imageSmoothingEnabled' | 'save' | 'restore' | 'translate' | 'scale' | 'drawImage'
>;

let activeGeneration = 0;
let activeManifest: AtlasManifest | null = null;
const spriteRegistry = new Map<string, LoadedSprite>();
const baseKeyRegistry = new Set<string>();

function resolveAssetUrl(baseUrl: string, relPath: string): string {
  const trimmedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const trimmedRel = relPath.startsWith('/') ? relPath.slice(1) : relPath;
  return `${trimmedBase}${trimmedRel}`;
}

function defaultBaseUrl(): string {
  const metaEnv = (import.meta as { readonly env?: { readonly BASE_URL?: string } }).env;
  return typeof metaEnv?.BASE_URL === 'string' && metaEnv.BASE_URL.length > 0 ? metaEnv.BASE_URL : './';
}

function getImageDims(img: AtlasImageLike): { width: number; height: number } {
  return {
    width: img.naturalWidth ?? img.width,
    height: img.naturalHeight ?? img.height,
  };
}

function isRectValidInImage(entry: SpriteManifestEntry, imgW: number, imgH: number): boolean {
  if (
    !Number.isInteger(entry.x) ||
    !Number.isInteger(entry.y) ||
    !Number.isInteger(entry.w) ||
    !Number.isInteger(entry.h) ||
    !Number.isInteger(entry.frameWidth) ||
    !Number.isInteger(entry.frameHeight) ||
    !Number.isInteger(entry.frames) ||
    !Number.isInteger(entry.stripCols) ||
    !Number.isInteger(entry.stripRows)
  ) {
    return false;
  }
  if (entry.frameWidth <= 0 || entry.frameHeight <= 0 || entry.frames <= 0) return false;
  if (entry.w !== entry.frameWidth * entry.stripCols) return false;
  if (entry.h !== entry.frameHeight * entry.stripRows) return false;
  if (entry.frames > entry.stripCols * entry.stripRows) return false;
  if (entry.integerScale !== 1 && entry.integerScale !== 2) return false;
  if (entry.x < 0 || entry.y < 0 || entry.x + entry.w > imgW || entry.y + entry.h > imgH) return false;
  return true;
}

/**
 * Commit decoded atlas images into the capability registry in strict base-first order
 * so variant or derived entries can never overwrite a base sprite key.
 */
export function registerManifestSprites(
  manifest: AtlasManifest,
  images: ReadonlyMap<string, AtlasImageLike>,
  generation?: number,
): number {
  if (generation !== undefined && generation !== activeGeneration) {
    return spriteRegistry.size;
  }
  const nextSprites = new Map<string, LoadedSprite>();
  const nextBases = new Set<string>();
  const entries = Object.entries(manifest.sprites);

  const insertEntry = (key: string, spec: SpriteManifestEntry, allowVariant: boolean): void => {
    if (Boolean(spec.isVariant) !== allowVariant) return;
    if (allowVariant && (nextBases.has(key) || nextSprites.has(key))) return;
    if (!allowVariant && nextSprites.has(key)) return;
    const image = images.get(spec.atlas);
    if (!image) return;
    const dims = getImageDims(image);
    if (dims.width <= 0 || dims.height <= 0) return;
    if (!isRectValidInImage(spec, dims.width, dims.height)) return;
    if (!allowVariant) {
      nextBases.add(key);
    }
    nextSprites.set(key, { ...spec, key, image });
  };

  // Phase 1: register all base keys first.
  for (const [key, spec] of entries) {
    insertEntry(key, spec, false);
  }
  // Phase 2: register derived/variant keys without ever overwriting a base key.
  for (const [key, spec] of entries) {
    insertEntry(key, spec, true);
  }

  spriteRegistry.clear();
  baseKeyRegistry.clear();
  for (const baseKey of nextBases) {
    baseKeyRegistry.add(baseKey);
  }
  for (const [key, loaded] of nextSprites) {
    spriteRegistry.set(key, loaded);
  }
  activeManifest = manifest;
  return spriteRegistry.size;
}

/**
 * Attempt to register a single sprite entry safely (variants can never overwrite base keys).
 */
export function registerSpriteEntry(key: string, spec: SpriteManifestEntry, image: AtlasImageLike): boolean {
  if (spec.isVariant && baseKeyRegistry.has(key)) {
    return false;
  }
  if (!spec.isVariant && spriteRegistry.has(key) && baseKeyRegistry.has(key)) {
    return false;
  }
  const dims = getImageDims(image);
  if (!isRectValidInImage(spec, dims.width, dims.height)) {
    return false;
  }
  if (!spec.isVariant) {
    baseKeyRegistry.add(key);
  }
  spriteRegistry.set(key, { ...spec, key, image });
  return true;
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error(`Decoded empty atlas image: ${url}`));
      }
    };
    img.onerror = () => reject(new Error(`Failed to load atlas image: ${url}`));
    img.src = url;
  });
}

/**
 * Fetch `art/manifest.json` and decode all referenced RGBA8 atlas PNGs.
 * Uses a monotonic generation token so overlapping calls cannot commit stale data.
 */
export async function loadAtlases(baseUrl: string = defaultBaseUrl()): Promise<AtlasLoadResult> {
  const generation = ++activeGeneration;
  const manifestUrl = resolveAssetUrl(baseUrl, 'art/manifest.json');

  let manifest: AtlasManifest;
  try {
    const response = await fetch(manifestUrl, { cache: 'no-cache' });
    if (!response.ok) {
      return { loaded: false, stale: generation !== activeGeneration, atlasCount: 0, spriteCount: 0, failedAtlases: ['manifest.json'] };
    }
    manifest = (await response.json()) as AtlasManifest;
  } catch {
    return { loaded: false, stale: generation !== activeGeneration, atlasCount: 0, spriteCount: 0, failedAtlases: ['manifest.json'] };
  }

  if (generation !== activeGeneration) {
    return { loaded: false, stale: true, atlasCount: 0, spriteCount: spriteRegistry.size, failedAtlases: [] };
  }

  const atlasEntries = Object.entries(manifest.atlases);
  const decoded = new Map<string, AtlasImageLike>();
  const failedAtlases: string[] = [];

  await Promise.all(
    atlasEntries.map(async ([atlasId, meta]) => {
      const url = resolveAssetUrl(baseUrl, meta.file);
      try {
        const img = await loadHtmlImage(url);
        if (img.naturalWidth === meta.width && img.naturalHeight === meta.height) {
          decoded.set(atlasId, img);
        } else {
          failedAtlases.push(atlasId);
        }
      } catch {
        failedAtlases.push(atlasId);
      }
    }),
  );

  if (generation !== activeGeneration) {
    return { loaded: false, stale: true, atlasCount: decoded.size, spriteCount: spriteRegistry.size, failedAtlases };
  }

  const spriteCount = registerManifestSprites(manifest, decoded, generation);
  return {
    loaded: failedAtlases.length === 0 && spriteCount > 0,
    stale: false,
    atlasCount: decoded.size,
    spriteCount,
    failedAtlases,
  };
}

export function hasSprite(key: string): boolean {
  return spriteRegistry.has(key);
}

export function getSprite(key: string): LoadedSprite | undefined {
  return spriteRegistry.get(key);
}

export function getAtlasManifest(): AtlasManifest | null {
  return activeManifest;
}

export function getLoadedSpriteCount(): number {
  return spriteRegistry.size;
}

export function resetAtlases(): void {
  activeGeneration += 1;
  activeManifest = null;
  spriteRegistry.clear();
  baseKeyRegistry.clear();
}

/**
 * Draw a single raster frame snapped strictly to integer framebuffer pixels with
 * `imageSmoothingEnabled = false` and zero fractional scaling.
 */
export function drawSprite1x(
  ctx: DrawImageContextLike,
  key: string,
  x: number,
  y: number,
  opts: DrawSprite1xOptions = {},
): boolean {
  const sprite = spriteRegistry.get(key);
  if (!sprite) return false;

  const scale = opts.scale ?? sprite.integerScale;
  if (!Number.isInteger(scale) || scale < 1) {
    throw new RangeError(`drawSprite1x requires a positive integer scale, received ${String(scale)} for "${key}"`);
  }

  const rawFrame = Math.trunc(opts.frame ?? 0);
  const frameIndex = ((rawFrame % sprite.frames) + sprite.frames) % sprite.frames;
  const col = frameIndex % sprite.stripCols;
  const row = Math.floor(frameIndex / sprite.stripCols);

  const sx = sprite.x + col * sprite.frameWidth;
  const sy = sprite.y + row * sprite.frameHeight;
  const sw = sprite.frameWidth;
  const sh = sprite.frameHeight;
  const dw = sw * scale;
  const dh = sh * scale;

  const rx = Math.round(x) || 0;
  const ry = Math.round(y) || 0;
  const useAnchor = opts.useAnchor !== false;
  const flipX = opts.flipX === true;
  const flipY = opts.flipY === true;

  ctx.imageSmoothingEnabled = false;
  const source = sprite.image as CanvasImageSource;

  if (!flipX && !flipY) {
    const dx = useAnchor ? rx - sprite.anchorX * scale : rx;
    const dy = useAnchor ? ry - sprite.anchorY * scale : ry;
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
    return true;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (useAnchor) {
    ctx.translate(rx, ry);
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.drawImage(source, sx, sy, sw, sh, -sprite.anchorX * scale, -sprite.anchorY * scale, dw, dh);
  } else {
    const tx = flipX ? rx + dw : rx;
    const ty = flipY ? ry + dh : ry;
    ctx.translate(tx, ty);
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  }
  ctx.restore();
  return true;
}
