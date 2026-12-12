/**
 * IRON VECTOR (`krunked-ftl`) — Wave 3B Pixel-Stepped Visual Honey VFX Helper.
 *
 * Strictly honors the locked native `640x360` (`hiScale = 1`) raster contract:
 * - Zero smooth radial gradients, zero `shadowBlur`, zero soft alpha-blur halos.
 * - Integer `fillRect` geometry and classic `2x2` Bayer ordered dithering only.
 * - Deterministic integer hashing (zero `Math.random()`).
 * - Preserves all existing `hitTest.ts` bounds and `hasSprite(...)` sprite draws.
 */

import {
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  PALETTE,
  interpolateCoord,
  type GameScreenMode,
  type HazardKind,
  type HudLayoutSpec,
  type PixelRect,
  type RoomBlueprint,
  type RoomState,
  type ShipHullBlueprint,
  type ShipRenderSnapshot,
  type ShipSide,
  type WeaponFamily,
  type WeaponSlotState,
} from '../contracts';
import type { FlagshipSurgeKind, VisualEffectState } from '../sim';

const BAYER_2X2 = [0, 2, 3, 1] as const;

export type RoomGlowKind = 'fire' | 'medbay' | 'medbay_hacked' | 'clone_bay' | 'teleporter' | 'shields';

export interface AirflowDoorHint {
  readonly anchorX: number;
  readonly anchorY: number;
  readonly isAirlock: boolean;
  readonly orientation: 'horizontal' | 'vertical';
  readonly outDirX: number;
  readonly outDirY: number;
  readonly deltaO2: number;
}

interface CachedBeamScorch {
  readonly id: number;
  readonly targetSide: ShipSide;
  readonly startLocalX: number;
  readonly startY: number;
  readonly endLocalX: number;
  readonly endY: number;
  readonly lastActiveTick: number;
  readonly seamHits: readonly (readonly [number, number])[];
}

const BEAM_SCORCH_LINGER_TICKS = 108;
const MAX_CACHED_BEAM_SCORCHES = 16;
const beamScorchCache = new Map<number, CachedBeamScorch>();
let lastObservedTick = -1;

export function resetHoneyVfxCache(): void {
  beamScorchCache.clear();
  lastObservedTick = -1;
}

export function bayer2x2(x: number, y: number): 0 | 1 | 2 | 3 {
  return BAYER_2X2[((y & 1) << 1) | (x & 1)]!;
}

function hashInt(seed: number): number {
  let x = seed | 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}

function putPx(ctx: CanvasRenderingContext2D, x: number, y: number, w: number = 1, h: number = 1): void {
  ctx.fillRect(Math.round(x), Math.round(y), Math.trunc(w), Math.trunc(h));
}

function fillBayerBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  density: 1 | 2 | 3 | 4,
  color: string,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.trunc(w);
  const ih = Math.trunc(h);
  if (iw <= 0 || ih <= 0) return;
  ctx.fillStyle = color;
  if (density >= 4) {
    ctx.fillRect(ix, iy, iw, ih);
    return;
  }
  for (let py = iy; py < iy + ih; py += 1) {
    for (let px = ix; px < ix + iw; px += 1) {
      if (bayer2x2(px, py) < density) {
        ctx.fillRect(px, py, 1, 1);
      }
    }
  }
}

/**
 * Multi-layer `1x` integer twinkling star/dust parallax + Bayer-stepped solar/pulsar rim accents.
 */
export function drawSpaceParallaxAndHazardRim(
  ctx: CanvasRenderingContext2D,
  tick: number,
  hazard: HazardKind,
  sectorIndex: number,
  hazardWarningRatio: number,
  mode: GameScreenMode,
  layout: HudLayoutSpec = HUD_LAYOUT,
): void {
  const bounds: PixelRect =
    mode === 'hangar' || mode === 'title'
      ? layout.viewport
      : layout.combatField;
  const gutterCx = layout.combatModes.standard.transitGutter.x + Math.floor(layout.combatModes.standard.transitGutter.w / 2);
  const fieldCy = layout.combatField.y + Math.floor(layout.combatField.h / 2);
  const isCitadel = sectorIndex >= 7 && hazard === 'none';

  const palette: readonly [string, string, string] =
    hazard === 'nebula'
      ? ['#6f51a1', '#b48cf2', '#64d9e8']
      : hazard === 'ion_storm'
        ? ['#5d4ea3', '#7bc4ff', '#e0f4ff']
        : hazard === 'solar_flare'
          ? ['#a64b1c', '#f5a638', '#fff0a6']
          : hazard === 'pulsar'
            ? ['#2d6fb5', '#6be3ff', '#e6fbff']
            : hazard === 'anti_ship_battery'
              ? ['#85323b', '#e06363', '#ffd4c7']
              : isCitadel
                ? ['#7d4640', '#e08248', '#ffe1a6']
                : ['#55698a', '#9ab4d6', '#eef6ff'];

  const wideBoost = layout.viewport.w >= 768 ? 1.35 : 1;
  const layers: readonly { readonly count: number; readonly div: number; readonly color: string; readonly mote: boolean }[] = [
    { count: Math.round(28 * wideBoost), div: 26, color: palette[0], mote: false },
    { count: Math.round(18 * wideBoost), div: 13, color: palette[1], mote: false },
    { count: Math.round(9 * wideBoost), div: 6, color: palette[2], mote: true },
  ];

  layers.forEach((layer, layerIdx) => {
    const shift = Math.floor(tick / layer.div);
    ctx.fillStyle = layer.color;
    for (let i = 0; i < layer.count; i += 1) {
      const h = hashInt((layerIdx + 1) * 977 + i * 31337 + sectorIndex * 53);
      const rawX = (h % bounds.w) - (shift % bounds.w);
      const px = bounds.x + (rawX < 0 ? rawX + bounds.w : rawX);
      const py = bounds.y + ((h >>> 10) % bounds.h);
      const twinklePhase = ((tick >> 3) + (h >>> 20)) & 7;
      if (twinklePhase === 0) continue;
      if (layer.mote && twinklePhase === 4) {
        // Subtle 1x diamond glint
        ctx.fillRect(px, py, 1, 1);
        if (px > bounds.x) ctx.fillRect(px - 1, py, 1, 1);
        if (px + 1 < bounds.x + bounds.w) ctx.fillRect(px + 1, py, 1, 1);
        if (py > bounds.y) ctx.fillRect(px, py - 1, 1, 1);
        if (py + 1 < bounds.y + bounds.h) ctx.fillRect(px, py + 1, 1, 1);
      } else if (layer.mote && (hazard === 'solar_flare' || isCitadel || hazard === 'nebula')) {
        ctx.fillRect(px, py, 2, 1);
      } else {
        ctx.fillRect(px, py, 1, 1);
      }
    }
  });

  if (mode !== 'combat') return;

  // Nebula & Ion Storm drifting Bayer wisp clusters
  if (hazard === 'nebula' || hazard === 'ion_storm') {
    const wispColor = hazard === 'ion_storm' ? 'rgba(130, 178, 255, 0.14)' : 'rgba(186, 134, 255, 0.12)';
    const wShift = Math.floor(tick / 10);
    for (let i = 0; i < 6; i += 1) {
      const h = hashInt(4409 + i * 8191);
      const w = 18 + (h % 18);
      const rowH = 4 + ((h >>> 6) % 4);
      const rx = (h >>> 11) % bounds.w;
      const wx = bounds.x + ((rx - (wShift % bounds.w) + bounds.w) % bounds.w);
      const wy = bounds.y + 10 + ((h >>> 20) % Math.max(20, bounds.h - 24));
      fillBayerBand(ctx, wx, wy, Math.min(w, bounds.x + bounds.w - wx), rowH, 1, wispColor);
    }
  }

  // Solar Flare warm Bayer rim pulse + stepped corona ray spikes during telegraph
  if (hazard === 'solar_flare') {
    const warn = Math.max(0, Math.min(1, hazardWarningRatio));
    const pulseOn = (Math.floor(tick / 6) & 1) === 0;
    const sunCx = gutterCx;
    const sunTop = bounds.y;
    const rayAngles = [-0.72, -0.44, -0.18, 0.18, 0.44, 0.72] as const;
    ctx.fillStyle = pulseOn && warn > 0 ? '#fff3b8' : '#ffb84d';
    rayAngles.forEach((ang, idx) => {
      const rayLen = 14 + Math.round(warn * 18) + (((tick >> 2) + idx * 3) % 6);
      for (let s = 8; s < rayLen; s += 2) {
        const rx = Math.round(sunCx + Math.sin(ang) * s * 2.1);
        const ry = Math.round(sunTop + Math.cos(ang) * s * 0.75);
        if (bayer2x2(rx, ry) < (s < rayLen - 6 ? 3 : 2)) {
          ctx.fillRect(rx, ry, 2, 1);
        }
      }
    });
    if (warn > 0) {
      const rimDepth = 4 + Math.round(warn * 8);
      const rimCol = pulseOn ? 'rgba(255, 198, 92, 0.34)' : 'rgba(242, 110, 28, 0.24)';
      const edgeCol = pulseOn ? '#ffe184' : '#f2742c';
      fillBayerBand(ctx, bounds.x, bounds.y, bounds.w, rimDepth, pulseOn ? 2 : 1, rimCol);
      fillBayerBand(ctx, bounds.x, bounds.y + bounds.h - Math.max(3, rimDepth - 2), bounds.w, Math.max(3, rimDepth - 2), 1, rimCol);
      fillBayerBand(ctx, bounds.x, bounds.y + rimDepth, 4, bounds.h - rimDepth * 2, 1, rimCol);
      fillBayerBand(ctx, bounds.x + bounds.w - 4, bounds.y + rimDepth, 4, bounds.h - rimDepth * 2, 1, rimCol);
      ctx.fillStyle = edgeCol;
      for (let sx = bounds.x + 2; sx < bounds.x + bounds.w - 4; sx += 10) {
        ctx.fillRect(sx, bounds.y + 1, 5, 1);
        ctx.fillRect(sx + 3, bounds.y + bounds.h - 2, 5, 1);
      }
    }
  }

  // Pulsar electric-blue magnetic jets & quantized telegraph pulse ring accents
  if (hazard === 'pulsar') {
    const warn = Math.max(0, Math.min(1, hazardWarningRatio));
    const cx = gutterCx;
    const cy = fieldCy;
    const pulseOn = (Math.floor(tick / 5) & 1) === 0;
    const jetLen = 22 + Math.round(warn * 48) + ((tick >> 1) % 7);
    for (let dy = 6; dy < jetLen; dy += 2) {
      const jitter = ((hashInt(tick + dy * 17) % 3) - 1) * (dy > 28 ? 1 : 0);
      ctx.fillStyle = dy < 16 ? '#ffffff' : pulseOn ? '#8ff0ff' : PALETTE.ionAzure;
      if (cy - dy >= bounds.y) ctx.fillRect(cx + jitter, cy - dy, dy < 18 ? 2 : 1, 2);
      if (cy + dy < bounds.y + bounds.h) ctx.fillRect(cx - jitter, cy + dy, dy < 18 ? 2 : 1, 2);
    }
    if (warn > 0) {
      const outerR = 20 + Math.round((1 - warn) * 116);
      const stepDeg = 5;
      for (let a = 0; a < 360; a += stepDeg) {
        if (((a / stepDeg + (tick >> 1)) & 3) === 0) continue;
        const rad = (a * Math.PI) / 180;
        const rx = Math.round(cx + Math.cos(rad) * (outerR + 3));
        const ry = Math.round(cy + Math.sin(rad) * (outerR + 3));
        if (rx < bounds.x || rx >= bounds.x + bounds.w || ry < bounds.y || ry >= bounds.y + bounds.h) continue;
        ctx.fillStyle = a % 30 === 0 ? '#ffffff' : '#49c6f2';
        ctx.fillRect(rx, ry, a % 30 === 0 ? 2 : 1, 1);
      }
      const rimCol = pulseOn ? 'rgba(107, 227, 255, 0.24)' : 'rgba(90, 169, 255, 0.14)';
      fillBayerBand(ctx, bounds.x, bounds.y, 3, bounds.h, pulseOn ? 2 : 1, rimCol);
      fillBayerBand(ctx, bounds.x + bounds.w - 3, bounds.y, 3, bounds.h, pulseOn ? 2 : 1, rimCol);
    }
  }
}

/**
 * Crisp animated pixel thruster exhaust flicker + trailing sparks extending aft of engine bells.
 */
export function drawThrusterFlicker(
  ctx: CanvasRenderingContext2D,
  bellX: number,
  bellY: number,
  facing: 1 | -1,
  tick: number,
  phaseOffset: number,
  enginePower: number,
): void {
  const dir = -facing; // plume travels opposite nose facing
  const bx = Math.round(bellX);
  const by = Math.round(bellY);
  const step = Math.floor((tick + phaseOffset * 5) / 3);
  const tierBonus = Math.min(5, Math.floor(enginePower / 2));
  const flickerLen = 6 + tierBonus + (hashInt(step * 97 + phaseOffset * 31) % 5);

  // Outer stepped orange-amber tail
  ctx.fillStyle = '#e85d1a';
  for (let i = 0; i < flickerLen; i += 1) {
    const halfH = i < 2 ? 3 : i < Math.floor(flickerLen * 0.55) ? 2 : i < flickerLen - 2 ? 1 : 0;
    const px = bx + dir * i;
    if (halfH === 0) {
      if ((step & 1) === 0) ctx.fillRect(px, by, 1, 1);
    } else {
      ctx.fillRect(px, by - halfH, 1, halfH * 2 + 1);
    }
  }

  // Mid bright gold core tongue
  const midLen = Math.max(3, flickerLen - 3);
  ctx.fillStyle = '#ffbf3b';
  for (let i = 0; i < midLen; i += 1) {
    const halfH = i < 2 ? 2 : i < midLen - 1 ? 1 : 0;
    ctx.fillRect(bx + dir * i, by - halfH, 1, halfH * 2 + 1);
  }

  // Hot white nozzle flash collar
  ctx.fillStyle = (step & 1) === 0 ? '#ffffff' : '#fff4bf';
  ctx.fillRect(bx + (dir < 0 ? -2 : 0), by - 1, 3, 3);

  // Two crisp detaching 1x exhaust spark specks trailing aft
  for (let s = 0; s < 2; s += 1) {
    const cycle = (tick + phaseOffset * 7 + s * 9) % 16;
    const dist = flickerLen + 1 + Math.floor(cycle * 0.75);
    const spreadY = ((hashInt(phaseOffset * 53 + s * 19 + Math.floor((tick + s * 9) / 16)) % 5) - 2);
    ctx.fillStyle = cycle < 6 ? '#ffe484' : '#f2742c';
    ctx.fillRect(bx + dir * dist, by + spreadY, cycle < 4 ? 2 : 1, 1);
  }
}

/**
 * Hard-edged 2x2 Bayer-dithered floor light bounce for active fires and key powered system consoles.
 */
export function drawRoomFloorLighting(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  w: number,
  h: number,
  kind: RoomGlowKind,
  tick: number,
  phaseSeed: number,
  clampRect?: PixelRect,
): void {
  const pulse = (Math.floor((tick + phaseSeed * 7) / 9) & 1) === 0;
  const drawClamped = (bx: number, by: number, bw: number, bh: number, density: 1 | 2 | 3 | 4, color: string) => {
    if (!clampRect) {
      fillBayerBand(ctx, bx, by, bw, bh, density, color);
      return;
    }
    const x0 = Math.max(clampRect.x, bx);
    const y0 = Math.max(clampRect.y, by);
    const x1 = Math.min(clampRect.x + clampRect.w, bx + bw);
    const y1 = Math.min(clampRect.y + clampRect.h, by + bh);
    if (x1 > x0 && y1 > y0) {
      fillBayerBand(ctx, x0, y0, x1 - x0, y1 - y0, density, color);
    }
  };
  if (kind === 'fire') {
    const flick = Math.floor((tick + phaseSeed * 5) / 4) % 3;
    const coreColor = flick === 0 ? 'rgba(255, 206, 84, 0.56)' : 'rgba(252, 148, 42, 0.48)';
    const midColor = flick === 1 ? 'rgba(255, 136, 36, 0.44)' : 'rgba(242, 104, 24, 0.36)';
    const outerColor = 'rgba(235, 86, 22, 0.28)';
    const padMid = 4;
    const padOut = flick === 0 ? 9 : 7;
    drawClamped(rx + 1, ry + 1, w - 2, h - 2, 3, coreColor);
    drawClamped(rx - padMid, ry - padMid, w + padMid * 2, padMid, 2, midColor);
    drawClamped(rx - padMid, ry + h, w + padMid * 2, padMid, 2, midColor);
    drawClamped(rx - padMid, ry, padMid, h, 2, midColor);
    drawClamped(rx + w, ry, padMid, h, 2, midColor);
    const ring = padOut - padMid;
    drawClamped(rx - padOut, ry - padOut, w + padOut * 2, ring, 1, outerColor);
    drawClamped(rx - padOut, ry + h + padMid, w + padOut * 2, ring, 1, outerColor);
    drawClamped(rx - padOut, ry - padMid, ring, h + padMid * 2, 1, outerColor);
    drawClamped(rx + w + padMid, ry - padMid, ring, h + padMid * 2, 1, outerColor);
    // Warm flickering ember glint ticks seated inside lower tile corners
    ctx.fillStyle = flick === 1 ? '#fff0a6' : '#ffad3b';
    const ex = rx + 4 + (hashInt(phaseSeed * 29 + flick) % Math.max(2, w - 9));
    const ey = ry + h - 4;
    ctx.fillRect(ex, ey, 2, 1);
    return;
  }

  const colInner =
    kind === 'medbay_hacked'
      ? pulse
        ? 'rgba(255, 79, 98, 0.42)'
        : 'rgba(217, 65, 65, 0.24)'
      : kind === 'medbay'
        ? pulse
          ? 'rgba(92, 245, 212, 0.38)'
          : 'rgba(64, 212, 184, 0.22)'
        : kind === 'clone_bay'
          ? pulse
            ? 'rgba(107, 242, 198, 0.40)'
            : 'rgba(73, 214, 170, 0.22)'
          : kind === 'teleporter'
            ? pulse
              ? 'rgba(107, 227, 255, 0.42)'
              : 'rgba(73, 198, 242, 0.24)'
            : pulse
              ? 'rgba(92, 214, 255, 0.38)'
              : 'rgba(56, 168, 222, 0.22)';

  const trimCol =
    kind === 'medbay_hacked'
      ? '#ff6b7a'
      : kind === 'medbay'
        ? '#6ff7d9'
        : kind === 'clone_bay'
          ? '#7bf0be'
          : '#78e7ff';

  // Crisp inset Bayer bounce frame around the floor/console footprint
  fillBayerBand(ctx, rx + 2, ry + 2, w - 4, 3, pulse ? 2 : 1, colInner);
  fillBayerBand(ctx, rx + 2, ry + h - 5, w - 4, 3, pulse ? 2 : 1, colInner);
  fillBayerBand(ctx, rx + 2, ry + 5, 3, h - 10, pulse ? 2 : 1, colInner);
  fillBayerBand(ctx, rx + w - 5, ry + 5, 3, h - 10, pulse ? 2 : 1, colInner);

  // Subtle stepped console pulse corner pips
  if (pulse) {
    ctx.fillStyle = trimCol;
    ctx.fillRect(rx + 2, ry + 2, 2, 1);
    ctx.fillRect(rx + w - 4, ry + 2, 2, 1);
    ctx.fillRect(rx + 2, ry + h - 3, 2, 1);
    ctx.fillRect(rx + w - 4, ry + h - 3, 2, 1);
  }
}

/**
 * Bayer-dithered low-O2 floor stripe hazard pulse (<25% O2) plus directional 1px airflow
 * and vacuum-suction streaks pulling toward open airlocks, breaches, and lower-O2 doors.
 */
export function drawLowO2AndAirflow(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  room: RoomBlueprint,
  o2Pct: number,
  rmState: RoomState | undefined,
  doors: readonly AirflowDoorHint[],
  tick: number,
): void {
  const tile = DISPLAY_CONTRACT.deckTilePx;
  const rx = ox + room.gridX * tile;
  const ry = oy + room.gridY * tile;
  const rw = room.cols * tile;
  const rh = room.rows * tile;

  if (o2Pct < 25) {
    const vacuum = o2Pct < 5;
    const pulse = (Math.floor((tick + room.id * 4) / (vacuum ? 7 : 12)) & 1) === 0;
    const phase = Math.floor(tick / (vacuum ? 4 : 7)) % 6;
    ctx.fillStyle = vacuum
      ? pulse
        ? 'rgba(255, 74, 96, 0.34)'
        : 'rgba(209, 44, 66, 0.20)'
      : pulse
        ? 'rgba(235, 76, 94, 0.24)'
        : 'rgba(196, 56, 74, 0.14)';

    // Quantized diagonal Bayer-dithered hazard bands marching subtly across floor tiles
    for (let py = ry + 2; py < ry + rh - 2; py += 1) {
      for (let px = rx + 2; px < rx + rw - 2; px += 1) {
        const diag = (px + py + phase) % 8;
        if (diag < 3 && bayer2x2(px, py) < (vacuum && pulse ? 3 : 2)) {
          ctx.fillRect(px, py, 1, 1);
        }
      }
    }

    // Crisp flashing inner crimson hazard rim ticks
    ctx.fillStyle = vacuum && pulse ? '#ff6b7d' : '#d94558';
    for (let px = rx + 2; px < rx + rw - 3; px += 4) {
      if ((((px >> 2) + (pulse ? 1 : 0)) & 1) === 0) {
        ctx.fillRect(px, ry + 1, 2, 1);
        ctx.fillRect(px, ry + rh - 2, 2, 1);
      }
    }
    for (let py = ry + 2; py < ry + rh - 3; py += 4) {
      if ((((py >> 2) + (pulse ? 1 : 0)) & 1) === 0) {
        ctx.fillRect(rx + 1, py, 1, 2);
        ctx.fillRect(rx + rw - 2, py, 1, 2);
      }
    }
  }

  // Directional 1px airflow streaks pulling toward open airlocks and lower-O2 adjoining rooms
  for (let di = 0; di < doors.length; di += 1) {
    const d = doors[di]!;
    const activePull = d.isAirlock || d.deltaO2 >= 8;
    if (!activePull) continue;
    const streakCount = d.isAirlock ? 4 : 2;
    const speed = d.isAirlock ? 0.65 : 0.42;
    const colorHead = d.isAirlock ? '#ffffff' : 'rgba(232, 248, 255, 0.88)';
    const colorTail = d.isAirlock ? '#7ee0ff' : 'rgba(130, 208, 245, 0.56)';

    for (let s = 0; s < streakCount; s += 1) {
      const lateral = Math.round((s - (streakCount - 1) / 2) * 3.5);
      const cycle = (tick * speed + di * 5 + s * 4.5) % 18;
      const distFromDoor = 16 - cycle; // rushes inward toward anchor, exiting slightly past airlock
      const headX = Math.round(d.anchorX - d.outDirX * distFromDoor + (d.orientation === 'horizontal' ? lateral : 0));
      const headY = Math.round(d.anchorY - d.outDirY * distFromDoor + (d.orientation === 'vertical' ? lateral : 0));
      const tailLen = d.isAirlock ? 5 : 4;
      for (let t = 0; t < tailLen; t += 1) {
        const sx = headX - d.outDirX * t;
        const sy = headY - d.outDirY * t;
        const insideRoom = sx >= rx + 1 && sx < rx + rw - 1 && sy >= ry + 1 && sy < ry + rh - 1;
        const ventPlume =
          d.isAirlock &&
          Math.abs(sx - d.anchorX) <= 12 &&
          Math.abs(sy - d.anchorY) <= 12 &&
          (sx - d.anchorX) * d.outDirX + (sy - d.anchorY) * d.outDirY >= 0;
        if (!insideRoom && !ventPlume) continue;
        ctx.fillStyle = t <= 1 ? colorHead : colorTail;
        ctx.fillRect(sx, sy, 1, 1);
      }
    }

    // Crisp drifting frost-white puff motes escaping exterior edge of an open airlock
    if (d.isAirlock) {
      for (let m = 0; m < 2; m += 1) {
        const travel = 2 + ((Math.floor(tick / 2) + di * 3 + m * 5) % 9);
        const jitter = ((m === 0 ? -1 : 1) * (1 + (travel >> 2)));
        const mx = Math.round(d.anchorX + d.outDirX * travel + (d.orientation === 'horizontal' ? jitter : 0));
        const my = Math.round(d.anchorY + d.outDirY * travel + (d.orientation === 'vertical' ? jitter : 0));
        ctx.fillStyle = travel < 6 ? '#dcf5ff' : 'rgba(138, 210, 245, 0.55)';
        ctx.fillRect(mx, my, 1, 1);
      }
    }
  }

  // Converging 1px vacuum-suction streaks racing into each active hull breach tile
  if (!rmState) return;
  for (const tileState of rmState.tiles) {
    if (tileState.breach <= 0) continue;
    const gx = tileState.tileIndex % room.cols;
    const gy = Math.floor(tileState.tileIndex / room.cols);
    const bcx = rx + gx * tile + 12;
    const bcy = ry + gy * tile + 12;
    const dirs: readonly (readonly [number, number])[] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    dirs.forEach(([dx, dy], idx) => {
      const cycle = (Math.floor(tick * 0.55) + room.id * 3 + idx * 2) % 10;
      const dist = 12 - cycle;
      for (let seg = 0; seg < 4; seg += 1) {
        const px = bcx + dx * (dist + seg);
        const py = bcy + dy * (dist + seg);
        if (px < rx + 1 || px >= rx + rw - 1 || py < ry + 1 || py >= ry + rh - 1) continue;
        ctx.fillStyle = seg === 0 ? '#ffffff' : seg === 1 ? '#7be8ff' : '#b28cff';
        ctx.fillRect(px, py, 1, 1);
      }
    });
  }
}

/**
 * Unmistakable animated purple/crimson lock-frame pulse on Hacked or Prism-Locked doors.
 */
export function drawDoorLockFramePulse(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  anchorY: number,
  orientation: 'horizontal' | 'vertical',
  hackLocked: boolean,
  stasisLocked: boolean,
  tick: number,
): void {
  if (!hackLocked && !stasisLocked) return;
  const ax = Math.round(anchorX);
  const ay = Math.round(anchorY);
  const pulse = (Math.floor(tick / 6) & 1) === 0;
  const primary = hackLocked
    ? pulse
      ? '#d59cff'
      : '#ff4f6e'
    : pulse
      ? '#94f2ff'
      : '#ff647d';
  const accent = hackLocked ? (pulse ? '#ff5e7a' : '#b47aff') : '#ffffff';

  if (orientation === 'vertical') {
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(ax - 5, ay - 9, 1, 18);
    ctx.fillRect(ax + 4, ay - 9, 1, 18);
    ctx.fillStyle = primary;
    ctx.fillRect(ax - 4, ay - 9, 8, 1);
    ctx.fillRect(ax - 4, ay + 8, 8, 1);
    ctx.fillRect(ax - 4, ay - 8, 1, 16);
    ctx.fillRect(ax + 3, ay - 8, 1, 16);
    ctx.fillStyle = accent;
    ctx.fillRect(ax - 4, ay - 2, 1, 4);
    ctx.fillRect(ax + 3, ay - 2, 1, 4);
  } else {
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(ax - 9, ay - 5, 18, 1);
    ctx.fillRect(ax - 9, ay + 4, 18, 1);
    ctx.fillStyle = primary;
    ctx.fillRect(ax - 9, ay - 4, 1, 8);
    ctx.fillRect(ax + 8, ay - 4, 1, 8);
    ctx.fillRect(ax - 8, ay - 4, 16, 1);
    ctx.fillRect(ax - 8, ay + 3, 16, 1);
    ctx.fillStyle = accent;
    ctx.fillRect(ax - 2, ay - 4, 4, 1);
    ctx.fillRect(ax - 2, ay + 3, 4, 1);
  }
}

/**
 * Crisp pixel-stepped charge-ready LED pulses (for eyeballing last-millisecond dodges)
 * and starburst muzzle flashes with ejecting sparks when firing.
 */
export function drawWeaponMuzzleAndReadyPulse(
  ctx: CanvasRenderingContext2D,
  muzzleX: number,
  muzzleY: number,
  ledX: number,
  ledY: number,
  facing: 1 | -1,
  slot: WeaponSlotState,
  family: WeaponFamily,
  side: ShipSide,
  tick: number,
  alpha: number,
  prevRecoil: number,
): void {
  const lx = Math.round(ledX);
  const ly = Math.round(ledY);

  if (slot.readyLight === 'firing') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(lx, ly - 3, 1, 6);
    ctx.fillRect(lx - 3, ly, 7, 1);
  } else if (slot.readyLight === 'ready') {
    const fast = Math.floor((tick + slot.slotIndex * 3) / (side === 'enemy' ? 6 : 9)) & 1;
    const outerCol = side === 'enemy' ? (fast === 0 ? '#ff4f4f' : '#ffe88a') : fast === 0 ? '#63e26b' : '#d6ffdb';
    const coreCol = fast === 0 ? (side === 'enemy' ? '#ff9c9c' : '#a8ffb0') : '#ffffff';
    ctx.fillStyle = coreCol;
    ctx.fillRect(lx, ly - 1, 1, 2);
    ctx.fillStyle = outerCol;
    if (fast === 0) {
      ctx.fillRect(lx, ly - 3, 1, 1);
      ctx.fillRect(lx, ly + 2, 1, 1);
      ctx.fillRect(lx - 3, ly - 1, 1, 2);
      ctx.fillRect(lx + 3, ly - 1, 1, 2);
    } else {
      ctx.fillRect(lx - 2, ly - 3, 1, 1);
      ctx.fillRect(lx + 2, ly - 3, 1, 1);
      ctx.fillRect(lx - 2, ly + 2, 1, 1);
      ctx.fillRect(lx + 2, ly + 2, 1, 1);
      if (side === 'enemy') {
        ctx.fillRect(lx - 4, ly - 1, 1, 2);
        ctx.fillRect(lx + 4, ly - 1, 1, 2);
      }
    }
  } else if (slot.readyLight === 'almost_ready') {
    const beat = (Math.floor((tick + slot.slotIndex * 2) / 5) % 4);
    if (beat === 0 || beat === 2) {
      ctx.fillStyle = beat === 0 ? '#fff0a6' : PALETTE.readyWarn;
      ctx.fillRect(lx - 3, ly, 1, 1);
      ctx.fillRect(lx + 3, ly, 1, 1);
      if (beat === 0 && side === 'enemy') {
        ctx.fillRect(lx, ly - 3, 1, 1);
      }
    }
  }

  // Pixel-stepped starburst muzzle flash driven directly from interpolated weapon recoil
  const recoil = interpolateCoord(prevRecoil, slot.recoilFrame, alpha);
  if (recoil <= 4.5 || family === 'bomb') return;

  const stage = recoil >= 9.5 ? 0 : recoil >= 7.0 ? 1 : 2;
  const mx = Math.round(muzzleX);
  const my = Math.round(muzzleY);
  const [outerCol, midCol] =
    family === 'ion'
      ? ['#3b8ef2', '#9be7ff']
      : family === 'missile'
        ? ['#e85b22', '#ffcf5c']
        : family === 'flak_burst'
          ? ['#d97b29', '#ffea94']
          : family === 'beam'
            ? ['#e03524', '#ffa73b']
            : side === 'player'
              ? ['#39c956', '#d2ff8a']
              : ['#e83838', '#ffb85c'];

  const fwdLen = stage === 0 ? 10 : stage === 1 ? 7 : 4;
  const sideLen = stage === 0 ? 6 : stage === 1 ? 4 : 2;

  ctx.fillStyle = outerCol;
  // Forward spike
  ctx.fillRect(facing > 0 ? mx : mx - fwdLen, my - 1, fwdLen + 1, 3);
  // Vertical starburst fins
  ctx.fillRect(mx - 1, my - sideLen, 3, sideLen * 2 + 1);
  // Diagonal stepped star prongs
  const diag = stage === 0 ? 5 : stage === 1 ? 3 : 2;
  for (let d = 1; d <= diag; d += 1) {
    ctx.fillRect(mx + facing * d, my - d, 1, 1);
    ctx.fillRect(mx + facing * d, my + d, 1, 1);
    if (stage === 0 && d <= 2) {
      ctx.fillRect(mx - facing * d, my - d, 1, 1);
      ctx.fillRect(mx - facing * d, my + d, 1, 1);
    }
  }

  ctx.fillStyle = midCol;
  ctx.fillRect(facing > 0 ? mx : mx - Math.max(2, fwdLen - 3), my, Math.max(3, fwdLen - 2), 1);
  ctx.fillRect(mx, my - Math.max(1, sideLen - 2), 1, Math.max(3, (sideLen - 2) * 2 + 1));

  ctx.fillStyle = '#ffffff';
  const core = stage === 0 ? 3 : 2;
  ctx.fillRect(mx - 1, my - 1, core, core);

  // Crisp ejecting muzzle sparks
  for (let s = 0; s < 3; s += 1) {
    const dist = fwdLen + 1 + stage * 2 + (s % 2) * 2;
    const sy = (s - 1) * (stage + 2);
    ctx.fillStyle = s === 1 ? '#ffffff' : midCol;
    ctx.fillRect(mx + facing * dist, my + sy, 1, 1);
  }
}

/**
 * Subtle quantized 1x trailing pixels behind in-flight projectiles for instant vector clarity.
 */
export function drawProjectileTracer(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  vx: number,
  vy: number,
  family: WeaponFamily,
  sourceSide: ShipSide,
  dodged: boolean,
  tick: number,
  id: number,
): void {
  if (dodged) return;
  const speed = Math.hypot(vx, vy);
  if (speed < 1) return;
  const nx = -vx / speed;
  const ny = -vy / speed;

  if (family === 'missile') {
    const tailX = Math.round(px + nx * 7);
    const tailY = Math.round(py + ny * 7);
    ctx.fillStyle = ((tick + id) & 2) === 0 ? '#fff2a6' : '#ff8c2e';
    ctx.fillRect(tailX - 1, tailY - 1, 2, 2);
    for (let i = 1; i <= 3; i += 1) {
      const sx = Math.round(px + nx * (7 + i * 3));
      const sy = Math.round(py + ny * (7 + i * 3) + (((tick >> 1) + id + i) % 3) - 1);
      ctx.fillStyle = i === 1 ? '#f2742c' : i === 2 ? '#8f8984' : '#525661';
      if (i < 3 || bayer2x2(sx, sy) < 3) {
        ctx.fillRect(sx, sy, i === 1 ? 2 : 1, i === 1 ? 2 : 1);
      }
    }
  } else if (family === 'ion') {
    const ang = ((tick >> 1) + id * 3) & 7;
    const offsets: readonly (readonly [number, number])[] = [
      [5, 0],
      [4, 4],
      [0, 5],
      [-4, 4],
      [-5, 0],
      [-4, -4],
      [0, -5],
      [4, -4],
    ];
    const [ox1, oy1] = offsets[ang]!;
    const [ox2, oy2] = offsets[(ang + 4) & 7]!;
    ctx.fillStyle = '#c4ecff';
    ctx.fillRect(px + ox1, py + oy1, 1, 1);
    ctx.fillStyle = PALETTE.ionAzure;
    ctx.fillRect(px + ox2, py + oy2, 1, 1);
  } else if (family === 'flak_burst') {
    const sx = Math.round(px + nx * 5);
    const sy = Math.round(py + ny * 5);
    ctx.fillStyle = ((tick + id) & 1) === 0 ? '#f2a541' : '#736c66';
    ctx.fillRect(sx, sy, 1, 1);
  } else if (family === 'laser') {
    const colA = sourceSide === 'player' ? '#7dff7a' : '#ff6b57';
    const colB = sourceSide === 'player' ? '#2c8a3e' : '#9c2620';
    ctx.fillStyle = colA;
    putPx(ctx, px + nx * 7, py + ny * 7, 2, 1);
    ctx.fillStyle = colB;
    putPx(ctx, px + nx * 10, py + ny * 10, 1, 1);
  }
}

function collectBeamSeamHits(
  bp: ShipHullBlueprint | null,
  originX: number,
  originY: number,
  startLocalX: number,
  startY: number,
  tipLocalX: number,
  tipY: number,
): (readonly [number, number])[] {
  if (!bp) return [];
  const tile = DISPLAY_CONTRACT.deckTilePx;
  const dist = Math.hypot(tipLocalX - startLocalX, tipY - startY);
  const steps = Math.max(1, Math.min(180, Math.ceil(dist)));
  const hits: (readonly [number, number])[] = [];
  const seen = new Set<number>();

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = Math.round(startLocalX + (tipLocalX - startLocalX) * t);
    const y = Math.round(startY + (tipY - startY) * t);
    for (const room of bp.rooms) {
      const rx = originX + room.gridX * tile;
      const ry = originY + room.gridY * tile;
      const rw = room.cols * tile;
      const rh = room.rows * tile;
      if (x < rx || x > rx + rw || y < ry || y > ry + rh) continue;
      const onVert = x === rx || x === rx + rw;
      const onHorz = y === ry || y === ry + rh;
      if (onVert || onHorz) {
        const key = ((x >> 2) << 12) | (y >> 2);
        if (!seen.has(key)) {
          seen.add(key);
          hits.push([x, y]);
          if (hits.length >= 14) return hits;
        }
      }
    }
  }
  return hits;
}

/**
 * Syncs and draws fading ember scorch trails left briefly behind recent beam slices.
 */
export function drawLingeringBeamScorches(
  ctx: CanvasRenderingContext2D,
  tick: number,
  mode: GameScreenMode,
  targetSide: ShipSide,
  targetRecoilX: number,
  activeBeamIds: ReadonlySet<number>,
): void {
  if (tick < lastObservedTick || mode !== 'combat') {
    beamScorchCache.clear();
  }
  lastObservedTick = tick;

  for (const [id, entry] of beamScorchCache.entries()) {
    const age = tick - entry.lastActiveTick;
    if (age > BEAM_SCORCH_LINGER_TICKS) {
      beamScorchCache.delete(id);
      continue;
    }
    if (entry.targetSide !== targetSide || activeBeamIds.has(id)) continue;
    const ratio = age / BEAM_SCORCH_LINGER_TICKS;
    const sx = entry.startLocalX + targetRecoilX;
    const sy = entry.startY;
    const ex = entry.endLocalX + targetRecoilX;
    const ey = entry.endY;
    const steps = Math.max(1, Math.min(140, Math.ceil(Math.hypot(ex - sx, ey - sy))));
    const density: 1 | 2 | 3 | 4 = ratio < 0.25 ? 4 : ratio < 0.55 ? 3 : ratio < 0.8 ? 2 : 1;

    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const px = Math.round(sx + (ex - sx) * t);
      const py = Math.round(sy + (ey - sy) * t);
      if (bayer2x2(px, py) >= density) continue;
      ctx.fillStyle = '#241312';
      ctx.fillRect(px - 1, py - 1, 3, 3);
      if (ratio < 0.72 && ((hashInt(entry.id * 41 + i * 13 + (tick >> 3)) & 3) === 0)) {
        ctx.fillStyle = ratio < 0.35 ? '#ff9d3b' : '#cf401d';
        ctx.fillRect(px, py, 1, 1);
      }
    }

    for (let h = 0; h < entry.seamHits.length; h += 1) {
      const [hx, hy] = entry.seamHits[h]!;
      const rx = hx + targetRecoilX;
      ctx.fillStyle = '#1f0f0e';
      ctx.fillRect(rx - 1, hy - 1, 3, 3);
      if (ratio < 0.85 && (((tick >> 2) + h) & 1) === 0) {
        ctx.fillStyle = ratio < 0.4 ? '#ffe07a' : '#ff6830';
        ctx.fillRect(rx, hy, 1, 1);
      }
    }
  }
}

/**
 * Adds muzzle flare, travelling beam shimmer beads, room-seam ember scorch marks,
 * and directional cutting sparks while recording the trace for short-lived post-sweep decay.
 */
export function drawActiveBeamHoney(
  ctx: CanvasRenderingContext2D,
  beamId: number,
  targetSide: ShipSide,
  targetBp: ShipHullBlueprint | null,
  targetOriginX: number,
  targetOriginY: number,
  muzzleX: number,
  muzzleY: number,
  startX: number,
  startY: number,
  tipX: number,
  tipY: number,
  targetRecoilX: number,
  tick: number,
): void {
  const startLocalX = startX - targetRecoilX;
  const tipLocalX = tipX - targetRecoilX;
  const seamHits = collectBeamSeamHits(targetBp, targetOriginX, targetOriginY, startLocalX, startY, tipLocalX, tipY);

  beamScorchCache.set(beamId, {
    id: beamId,
    targetSide,
    startLocalX,
    startY,
    endLocalX: tipLocalX,
    endY: tipY,
    lastActiveTick: tick,
    seamHits,
  });
  if (beamScorchCache.size > MAX_CACHED_BEAM_SCORCHES) {
    const oldest = beamScorchCache.keys().next().value;
    if (oldest !== undefined) beamScorchCache.delete(oldest);
  }
  lastObservedTick = tick;

  // Dark charred soot shoulders + flickering coal flecks along swept scar
  const scarDist = Math.hypot(tipX - startX, tipY - startY);
  const scarSteps = Math.max(1, Math.min(140, Math.ceil(scarDist / 2)));
  for (let i = 0; i <= scarSteps; i += 1) {
    const t = i / scarSteps;
    const px = Math.round(startX + (tipX - startX) * t);
    const py = Math.round(startY + (tipY - startY) * t);
    const h = hashInt(beamId * 97 + i * 29);
    if ((h & 1) === 0) {
      ctx.fillStyle = '#240f0e';
      ctx.fillRect(px - 2, py - 2, 1, 1);
      ctx.fillRect(px + 2, py + 2, 1, 1);
    }
    if ((((tick >> 2) + i) % 3) === 0) {
      ctx.fillStyle = t > 0.65 ? '#fff0a6' : '#ff8c38';
      ctx.fillRect(px, py, 1, 1);
    }
  }

  // Hot glowing seam scorch marks right where the beam crosses bulkhead walls
  for (let i = 0; i < seamHits.length; i += 1) {
    const [hx, hy] = seamHits[i]!;
    const sx = hx + targetRecoilX;
    const hot = (((tick >> 1) + i) & 1) === 0;
    ctx.fillStyle = '#240e0c';
    ctx.fillRect(sx - 2, hy - 2, 5, 5);
    ctx.fillStyle = hot ? '#ff7c2e' : '#bf3019';
    ctx.fillRect(sx - 1, hy - 1, 3, 3);
    ctx.fillStyle = hot ? '#fff6bd' : '#ffb84d';
    ctx.fillRect(sx, hy, 1, 1);
  }

  // Emitter muzzle diamond collar
  const mx = Math.round(muzzleX);
  const my = Math.round(muzzleY);
  ctx.fillStyle = '#ff6f2e';
  ctx.fillRect(mx - 4, my - 1, 9, 3);
  ctx.fillRect(mx - 1, my - 4, 3, 9);
  ctx.fillStyle = '#fff8cf';
  ctx.fillRect(mx - 2, my - 2, 5, 5);

  // Quantized pulse beads racing down the emitter beam ribbon
  const beamDx = tipX - muzzleX;
  const beamDy = tipY - muzzleY;
  const phaseBase = (tick * 0.14) % 1;
  ctx.fillStyle = '#ffffff';
  for (let b = 0; b < 5; b += 1) {
    const frac = (phaseBase + b * 0.2) % 1;
    const bx = Math.round(muzzleX + beamDx * frac);
    const by = Math.round(muzzleY + beamDy * frac);
    ctx.fillRect(bx - 1, by - 1, 2, 2);
  }

  // Outer stepped orange flare + sweeping directional spark spray around cutting tip
  const itx = Math.round(tipX);
  const ity = Math.round(tipY);
  ctx.fillStyle = '#ff6a26';
  ctx.fillRect(itx - 4, ity - 1, 9, 3);
  ctx.fillRect(itx - 1, ity - 4, 3, 9);
  ctx.fillStyle = '#ffd65c';
  ctx.fillRect(itx - 3, ity - 3, 7, 1);
  ctx.fillRect(itx - 3, ity + 3, 7, 1);

  const sweepAng = Math.atan2(startY - tipY, startX - tipX);
  for (let s = 0; s < 7; s += 1) {
    const age = (tick + s * 3 + beamId) % 9;
    const fan = (s - 3) * 0.34;
    const ang = sweepAng + fan;
    const dist = 4 + age * 2;
    const spx = Math.round(itx + Math.cos(ang) * dist);
    const spy = Math.round(ity + Math.sin(ang) * dist + age * 0.35);
    ctx.fillStyle = age < 3 ? '#ffffff' : age < 6 ? '#ffd866' : '#ff6829';
    ctx.fillRect(spx, spy, age < 4 ? 2 : 1, 1);
  }
}

/**
 * Quantized cyan/gold (or lime/gold overshield) hex-arc impact ripples radiating from the exact
 * bow-crossing impact angle on a defender's shield ellipse, plus jagged collapse crackle bands
 * when the final bubble breaks.
 */
export function drawShieldHexImpactRipple(
  ctx: CanvasRenderingContext2D,
  fx: VisualEffectState,
  ratio: number,
  x: number,
  y: number,
  ship: ShipRenderSnapshot | null,
): void {
  const isOver = fx.color.toLowerCase() === PALETTE.overshieldLime;
  const isSolar = fx.color.toLowerCase() === PALETTE.batteryAmber;
  const wavePrimary = isOver ? '#9eff85' : isSolar ? '#ffe066' : '#7ae8ff';
  const waveSecondary = isOver ? '#6be3ff' : isSolar ? '#ff9d3b' : '#ffe066';
  const waveDeep = isOver ? '#2d9e48' : isSolar ? '#b85418' : '#268ec2';

  // Local quantized hex-facet diamond cells pulsing tightly around impact point
  const hexR = 4 + Math.round(ratio * 11);
  const density: 1 | 2 | 3 | 4 = ratio < 0.28 ? 4 : ratio < 0.58 ? 3 : ratio < 0.82 ? 2 : 1;
  const verts: readonly (readonly [number, number])[] = [
    [hexR, 0],
    [Math.round(hexR * 0.5), Math.round(hexR * 0.85)],
    [-Math.round(hexR * 0.5), Math.round(hexR * 0.85)],
    [-hexR, 0],
    [-Math.round(hexR * 0.5), -Math.round(hexR * 0.85)],
    [Math.round(hexR * 0.5), -Math.round(hexR * 0.85)],
  ];
  for (let v = 0; v < 6; v += 1) {
    const [x0, y0] = verts[v]!;
    const [x1, y1] = verts[(v + 1) % 6]!;
    const segSteps = Math.max(3, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    for (let s = 0; s <= segSteps; s += 1) {
      const px = Math.round(x + x0 + ((x1 - x0) * s) / segSteps);
      const py = Math.round(y + y0 + ((y1 - y0) * s) / segSteps);
      if (bayer2x2(px, py) >= density) continue;
      ctx.fillStyle = s === 0 ? '#ffffff' : (v & 1) === 0 ? wavePrimary : waveSecondary;
      ctx.fillRect(px, py, 1, 1);
    }
  }

  if (!ship) return;
  const e = ship.boundary.shieldEllipse;
  const rx = isOver ? e.rx + 4 : e.rx;
  const ry = isOver ? e.ry + 4 : e.ry;
  const impactAngle = Math.atan2((y - e.cy) / Math.max(1, ry), (x - e.cx) / Math.max(1, rx));

  // Two radiating pixel-stepped hex-sawtooth arcs travelling along the ellipse rim from impactAngle
  const arcRadii = [0.16 + ratio * 0.58, Math.max(0.06, ratio * 0.34)] as const;
  arcRadii.forEach((spanRad, ringIdx) => {
    const steps = Math.max(10, Math.round(spanRad * 46));
    const col = ringIdx === 0 ? (ratio < 0.3 ? '#ffffff' : wavePrimary) : waveSecondary;
    for (let i = -steps; i <= steps; i += 1) {
      const norm = Math.abs(i) / steps;
      if (ringIdx === 0 && norm < 0.42 && ratio > 0.2) continue;
      const a = impactAngle + (i / steps) * spanRad;
      const hexTooth = ((Math.abs(i) % 4) === 1 || (Math.abs(i) % 4) === 2) ? 2 : 0;
      const rOff = ringIdx === 0 ? hexTooth : -2 - hexTooth;
      const px = Math.round(e.cx + Math.cos(a) * (rx + rOff));
      const py = Math.round(e.cy + Math.sin(a) * (ry + rOff));
      if (bayer2x2(px, py) >= (norm > 0.78 ? Math.max(1, density - 1) : density)) continue;
      ctx.fillStyle = Math.abs(i) % 5 === 0 ? '#ffffff' : col;
      ctx.fillRect(px, py, ringIdx === 0 && ratio < 0.6 ? 2 : 1, 1);
      if (ringIdx === 0 && ratio < 0.6) {
        const ix = Math.round(e.cx + Math.cos(a) * (rx - 2));
        const iy = Math.round(e.cy + Math.sin(a) * (ry - 2));
        ctx.fillStyle = waveDeep;
        ctx.fillRect(ix, iy, 1, 1);
      }
    }
  });

  // Dramatic full-perimeter stepped crackle bands when the final bubble / overshield collapses
  const collapsed = (!isSolar && !isOver && ship.shieldBubbles === 0) || (isOver && ship.overshieldHp === 0);
  if (!collapsed) return;

  const expand = Math.round(ratio * 8);
  const crackleBands = 8;
  for (let b = 0; b < crackleBands; b += 1) {
    const baseAng = impactAngle + (b / crackleBands) * Math.PI * 2;
    const bandArc = 0.28 * (1 - ratio * 0.35);
    const segs = 10;
    for (let s = 0; s <= segs; s += 1) {
      const a = baseAng + ((s / segs) - 0.5) * bandArc;
      const jag = ((hashInt(fx.id * 71 + b * 19 + s * 7) % 5) - 2) * 2;
      const px = Math.round(e.cx + Math.cos(a) * (rx + expand + jag));
      const py = Math.round(e.cy + Math.sin(a) * (ry + expand + jag));
      if (bayer2x2(px, py) >= density) continue;
      ctx.fillStyle = (s & 1) === 0 ? '#ffffff' : (b & 1) === 0 ? wavePrimary : waveSecondary;
      ctx.fillRect(px, py, ratio < 0.4 ? 2 : 1, 1);
    }
  }
}

/**
 * Crisp directional pixel sparks and hard-edged 2x2 Bayer puff squares on hull explosions & ion hits.
 */
export function drawImpactBurstHoney(
  ctx: CanvasRenderingContext2D,
  kind: 'explosion' | 'ion_spark',
  x: number,
  y: number,
  ratio: number,
  color: string,
  seedId: number,
): void {
  const density: 1 | 2 | 3 | 4 = ratio < 0.35 ? 4 : ratio < 0.65 ? 3 : ratio < 0.85 ? 2 : 1;

  if (kind === 'explosion') {
    // Hard-edged Bayer-dithered soot puff squares expanding smoothly without soft alpha blur
    const puffDist = 3 + Math.round(ratio * 9);
    const puffSize = ratio < 0.4 ? 5 : ratio < 0.75 ? 4 : 3;
    const puffOffsets: readonly (readonly [number, number])[] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    puffOffsets.forEach(([ox, oy], idx) => {
      const jx = (hashInt(seedId * 37 + idx * 11) % 3) - 1;
      const jy = (hashInt(seedId * 53 + idx * 17) % 3) - 1;
      const px = x + ox * puffDist + jx - Math.floor(puffSize / 2);
      const py = y + oy * puffDist + jy - Math.floor(puffSize / 2);
      fillBayerBand(ctx, px, py, puffSize, puffSize, Math.max(1, density - 1) as 1 | 2 | 3, ratio < 0.35 ? '#6e452f' : '#2c282e');
    });

    // Crisp 8-direction radiating ember spark cluster
    for (let i = 0; i < 8; i += 1) {
      const h = hashInt(seedId * 131 + i * 47);
      const ang = (i / 8) * Math.PI * 2 + ((h % 11) - 5) * 0.04;
      const maxR = 11 + (h % 9);
      const dist = 3 + Math.round(ratio * maxR);
      const spx = Math.round(x + Math.cos(ang) * dist);
      const spy = Math.round(y + Math.sin(ang) * dist);
      ctx.fillStyle = ratio < 0.25 ? '#ffffff' : ratio < 0.6 ? '#ffe073' : '#f26422';
      ctx.fillRect(spx, spy, ratio < 0.45 && (i & 1) === 0 ? 2 : 1, 1);
      if (ratio < 0.55) {
        const tx = Math.round(x + Math.cos(ang) * Math.max(1, dist - 2));
        const ty = Math.round(y + Math.sin(ang) * Math.max(1, dist - 2));
        ctx.fillStyle = '#c93c1c';
        ctx.fillRect(tx, ty, 1, 1);
      }
    }
    return;
  }

  // Stepped jagged electrical branches for ion / hacking / Aether discharges
  for (let b = 0; b < 4; b += 1) {
    const baseAng = (b / 4) * Math.PI * 2 + (seedId % 5) * 0.3;
    const reach = 7 + Math.round(ratio * 10);
    for (let s = 3; s <= reach; s += 2) {
      const perp = ((hashInt(seedId * 67 + b * 23 + s) % 3) - 1) * 2;
      const ca = Math.cos(baseAng);
      const sa = Math.sin(baseAng);
      const px = Math.round(x + ca * s - sa * perp);
      const py = Math.round(y + sa * s + ca * perp);
      if (bayer2x2(px, py) >= density) continue;
      ctx.fillStyle = s < reach - 3 ? '#eefaff' : color;
      ctx.fillRect(px, py, 1, 1);
    }
  }
}

/**
 * Unmistakable pulsing gold/cyan quantized hex-cell Super-Shield lattice for Sovereign Dreadnought Phase 3.
 */
export function drawFlagshipSuperShieldLattice(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  overshieldHp: number,
  maxOvershieldHp: number,
  tick: number,
): void {
  if (overshieldHp <= 0) return;
  const orx = rx + 4;
  const ory = ry + 4;
  const sweepAng = (tick * 0.045) % (Math.PI * 2);
  const pulse = (Math.floor(tick / 8) & 1) === 0;
  const hpFrac = Math.max(0.15, overshieldHp / Math.max(1, maxOvershieldHp));

  // Analytical outer elliptical rim shell textured with crisp 8x6 quantized hex-cell lines
  const minX = Math.floor(cx - orx - 2);
  const maxX = Math.ceil(cx + orx + 2);
  const minY = Math.floor(cy - ory - 2);
  const maxY = Math.ceil(cy + ory + 2);

  for (let py = minY; py <= maxY; py += 1) {
    const ny = (py - cy) / ory;
    const ny2 = ny * ny;
    if (ny2 > 1.05) continue;
    const rowBand = ((py - minY) % 6 + 6) % 6;
    const rowTile = Math.floor((py - minY) / 6);
    for (let px = minX; px <= maxX; px += 1) {
      const nx = (px - cx) / orx;
      const d2 = nx * nx + ny2;
      if (d2 < 0.68 || d2 > 1.03) continue;
      const colOff = (rowTile & 1) * 4;
      const colBand = ((px - minX + colOff) % 8 + 8) % 8;
      const isHexEdge =
        (rowBand === 0 && colBand >= 2 && colBand <= 5) ||
        (rowBand === 3 && (colBand === 0 || colBand === 1 || colBand >= 6)) ||
        ((rowBand === 1 || rowBand === 2) && (colBand === 1 || colBand === 6)) ||
        ((rowBand === 4 || rowBand === 5) && (colBand === 2 || colBand === 5));
      if (!isHexEdge) continue;

      const ang = Math.atan2(ny, nx);
      const wave = Math.cos(ang * 2 - sweepAng);
      const innerRim = d2 < 0.84;
      if (innerRim && wave < 0.15) continue;
      if (innerRim && bayer2x2(px, py) >= 2) continue;
      ctx.fillStyle =
        wave > 0.72
          ? '#fff2a6'
          : wave > 0.12
            ? pulse
              ? '#ffd84d'
              : '#6be3ff'
            : pulse
              ? '#6be3ff'
              : '#7ae868';
      ctx.fillRect(px, py, 1, 1);
    }
  }

  // Orbiting gold/cyan vertex keystone nodes sized strictly at 2x2 around outer Super-Shield rim
  const nodeCount = 12;
  for (let i = 0; i < nodeCount; i += 1) {
    const activeNode = i / nodeCount < hpFrac;
    const ang = (i / nodeCount) * Math.PI * 2 + (Math.floor(tick / 10) * Math.PI) / 36;
    const kx = Math.round(cx + Math.cos(ang) * (orx + 1));
    const ky = Math.round(cy + Math.sin(ang) * (ory + 1));
    if (!activeNode) continue;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(kx - 1, ky - 1, 3, 3);
    ctx.fillStyle = ((i + (pulse ? 1 : 0)) & 1) === 0 ? '#ffe066' : '#6be3ff';
    ctx.fillRect(kx, ky, 1, 1);
  }
}

/**
 * Stepped ember sparks, molten seam coals, short-circuit snaps & sparse Bayer soot
 * pouring from sheared Sovereign Dreadnought wing stubs on Phases 2 and 3.
 */
export function drawFlagshipShearedWingSparks(
  ctx: CanvasRenderingContext2D,
  bossPhase: 2 | 3,
  ox: number,
  oy: number,
  tick: number,
): void {
  const stubs: (readonly [number, number, number])[] = [
    // Upper sheared wing girder edge (Phase 2 & 3)
    [ox + 104, oy + 40, -1],
    [ox + 118, oy + 28, -1],
    [ox + 131, oy + 38, -1],
  ];
  if (bossPhase >= 3) {
    // Lower sheared wing girder edge (Phase 3)
    stubs.push(
      [ox + 104, oy + 152, 1],
      [ox + 118, oy + 164, 1],
      [ox + 131, oy + 154, 1],
    );
  }

  stubs.forEach(([sx, sy, dirY], idx) => {
    const flick = Math.floor((tick + idx * 5) / 4) & 3;
    // Molten sheared-steel coal rim + Bayer hot-edge flare
    fillBayerBand(ctx, sx - 3, sy - 2, 7, 5, 2, 'rgba(255, 118, 34, 0.52)');
    ctx.fillStyle = flick === 0 ? '#fff6bd' : flick < 3 ? '#ff9436' : '#c93820';
    ctx.fillRect(sx - 2, sy, 5, 2);
    if (flick <= 1) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 1, sy, 2, 1);
    }

    // 2 sparse Bayer soot puffs drifting away from torn bulkhead
    const sootAge = (Math.floor(tick / 4) + idx * 7) % 16;
    const sootX = sx + ((sootAge * 2) >> 1) - 1;
    const sootY = sy + dirY * (2 + sootAge);
    fillBayerBand(ctx, sootX, sootY, sootAge < 8 ? 4 : 3, 3, sootAge < 8 ? 2 : 1, '#261e22');

    // 5 stepped ballistic ember sparks firing outward from exposed conduit
    for (let p = 0; p < 5; p += 1) {
      const cycle = (tick + idx * 11 + p * 5) % 20;
      const seed = hashInt(idx * 251 + p * 89 + Math.floor((tick + p * 5) / 20));
      const vx = ((seed % 9) - 4) * 0.56;
      const vy = dirY * (0.55 + ((seed >>> 4) % 6) * 0.22);
      const ex = Math.round(sx + vx * cycle);
      const ey = Math.round(sy + vy * cycle);
      ctx.fillStyle = cycle < 6 ? '#ffffff' : cycle < 13 ? '#ffdf66' : '#f25c24';
      ctx.fillRect(ex, ey, cycle < 5 ? 2 : 1, cycle < 3 ? 2 : 1);
    }

    // Intermittent crisp 1px cyan-white electrical short-circuit crackle
    if ((tick + idx * 7) % 14 < 8 && idx % 3 === 1) {
      ctx.fillStyle = ((tick + idx) & 1) === 0 ? '#ffffff' : '#7ae8ff';
      ctx.fillRect(sx - 8, sy + dirY * 2, 4, 1);
      ctx.fillRect(sx - 4, sy + dirY * 4, 3, 1);
      ctx.fillRect(sx - 1, sy + dirY * 2, 5, 1);
      ctx.fillRect(sx + 4, sy + dirY * 5, 4, 1);
    }
  });
}

/**
 * Dramatic pixel-stepped telegraph flash bars framing the viewport & Dreadnought header
 * ahead of (and accenting during) Drone Overload, Laser Volley, and Super-Shield Power Surges.
 */
export function drawBossSurgeTelegraphBars(
  ctx: CanvasRenderingContext2D,
  enemyHeader: PixelRect,
  pendingKind: FlagshipSurgeKind,
  warningRatio: number,
  activeTimerSec: number,
  activeLabel: string,
  bossOriginX: number,
  bossOriginY: number,
  tick: number,
  layout: HudLayoutSpec = HUD_LAYOUT,
): void {
  const field = layout.combatField;
  const isWarning = warningRatio > 0 && pendingKind !== 'none';
  const isActive = activeTimerSec > 0 && activeLabel.length > 0;
  if (!isWarning && !isActive) return;

  const isShield = isWarning ? pendingKind === 'super_shield' : activeLabel.includes('SUPER-SHIELD');
  const isDrone = isWarning ? pendingKind === 'drone_overload' : activeLabel.includes('DRONE');
  const blink = (Math.floor(tick / (isWarning ? 5 : 8)) & 1) === 0;
  const hotCol = isShield
    ? blink
      ? '#ffe678'
      : '#6be3ff'
    : isDrone
      ? blink
        ? '#ffe27a'
        : '#ff7d26'
      : blink
        ? '#fff0a6'
        : '#ff4242';
  const dimCol = isShield ? '#1f6c78' : isDrone ? '#7a3312' : '#75191f';

  // Left and right quantized segmented side flash rails inside combat field border
  const segCount = 12;
  const segH = 14;
  const segGap = 6;
  const totalH = segCount * segH + (segCount - 1) * segGap;
  const startY = field.y + Math.floor((field.h - totalH) / 2);
  const litHalf = isWarning ? Math.max(1, Math.ceil((segCount / 2) * warningRatio)) : segCount / 2;
  const barW = isWarning ? (blink ? 4 : 3) : 2;
  const mid = (segCount - 1) / 2;

  for (let i = 0; i < segCount; i += 1) {
    const distFromCenter = Math.abs(i - mid);
    const lit = distFromCenter <= litHalf;
    const sy = startY + i * (segH + segGap);
    const chase = ((i + (tick >> 2)) & 1) === 0;
    const col = lit ? (chase ? hotCol : dimCol) : 'rgba(20, 24, 32, 0.55)';
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(field.x, sy - 1, barW + 1, segH + 2);
    ctx.fillRect(field.x + field.w - barW - 1, sy - 1, barW + 1, segH + 2);
    ctx.fillStyle = col;
    ctx.fillRect(field.x + 1, sy, barW - 1, segH);
    ctx.fillRect(field.x + field.w - barW, sy, barW - 1, segH);
  }

  // Marching stepped hazard bezel ticks spanning enemy Dreadnought header top & bottom
  const march = Math.floor(tick / 3) % 8;
  ctx.fillStyle = hotCol;
  for (let x = enemyHeader.x + 2 + march; x < enemyHeader.x + enemyHeader.w - 5; x += 8) {
    ctx.fillRect(x, enemyHeader.y - 2, 4, 2);
    ctx.fillRect(x, enemyHeader.y + enemyHeader.h, 4, 1);
  }

  // Prow surge charge riser bars gripping left flank of the Dreadnought during buildup/active flash
  const prowX = bossOriginX + 8;
  const prowCy = bossOriginY + 96;
  const ticks = isWarning ? 5 : 3;
  for (let i = -ticks; i <= ticks; i += 1) {
    if (i === 0) continue;
    const absI = Math.abs(i);
    if (isWarning && absI / ticks > warningRatio + 0.15) continue;
    const py = prowCy + i * 11;
    const len = 3 + (ticks - absI);
    const activeTick = (((tick >> 1) + absI) % 3) === 0;
    ctx.fillStyle = activeTick ? '#ffffff' : hotCol;
    ctx.fillRect(prowX - len, py, len, 2);
  }
}

/**
 * Pixel-stepped Volley-Sync conduit rails connecting weapon cards linked to the same sync group.
 */
export function drawVolleySyncConnectors(
  ctx: CanvasRenderingContext2D,
  slotRects: readonly PixelRect[],
  weapons: readonly WeaponSlotState[],
  tick: number,
): void {
  const groups = new Map<number, number[]>();
  weapons.forEach((slot, idx) => {
    if (slot.volleySyncGroup === null || !slotRects[idx]) return;
    const list = groups.get(slot.volleySyncGroup) ?? [];
    list.push(idx);
    groups.set(slot.volleySyncGroup, list);
  });

  for (const [, indices] of groups.entries()) {
    if (indices.length < 2) continue;
    const first = slotRects[indices[0]!]!;
    const last = slotRects[indices[indices.length - 1]!]!;
    const allReady = indices.every((idx) => {
      const w = weapons[idx]!;
      const ratio = w.effectiveCooldownSec > 0 ? w.chargeSec / w.effectiveCooldownSec : 1;
      return !w.powered || ratio >= 0.999;
    });
    const anyPowered = indices.some((idx) => weapons[idx]!.powered);
    const busY = first.y + first.h + 1;
    const leftCx = first.x + Math.floor(first.w / 2);
    const rightCx = last.x + Math.floor(last.w / 2);
    const spanW = rightCx - leftCx + 1;
    const pulse = (Math.floor(tick / 6) & 1) === 0;
    const railCol = allReady && anyPowered ? (pulse ? '#f2e0ff' : '#c994ff') : anyPowered ? PALETTE.volleyLinkViolet : '#5f4685';

    // Recessed horizontal conduit bus nestled cleanly inside the 4px gutter under weapon slots
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(leftCx - 2, busY - 1, spanW + 4, 4);
    ctx.fillStyle = railCol;
    ctx.fillRect(leftCx, busY, spanW, 2);

    // Animated crisp 3px travelling synchronization pulse bead when powered
    if (anyPowered && spanW > 6) {
      const beadOff = Math.floor(tick * 0.9) % Math.max(1, spanW - 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(leftCx + beadOff, busY, 3, 1);
    }

    // Vertical lock pins plugging upward into each synced card + direct bridge across adjacent siblings
    for (let k = 0; k < indices.length; k += 1) {
      const idx = indices[k]!;
      const r = slotRects[idx]!;
      const cx = r.x + Math.floor(r.w / 2);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(cx - 2, r.y + r.h - 2, 5, 3);
      ctx.fillStyle = railCol;
      ctx.fillRect(cx - 1, r.y + r.h - 2, 3, 3);

      const nextIdx = indices[k + 1];
      if (nextIdx !== undefined && nextIdx === idx + 1) {
        const nr = slotRects[nextIdx]!;
        const gapX = r.x + r.w;
        const gapW = nr.x - gapX;
        if (gapW > 0) {
          ctx.fillStyle = PALETTE.ink;
          ctx.fillRect(gapX - 1, r.y + 4, gapW + 2, 5);
          ctx.fillStyle = railCol;
          ctx.fillRect(gapX - 1, r.y + 5, gapW + 2, 3);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(gapX, r.y + 6, gapW, 1);
        }
      }
    }
  }
}
