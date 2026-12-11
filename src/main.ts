/**
 * IRON VECTOR (`krunked-ftl`) — Wave 1A Live `640x360` Raster Art Verification Stage.
 *
 * Enforces the locked native `640x360` (`hiScale = 1`) integer-scaled pixel viewport,
 * crisp 2px `#000` beveled iron/charcoal HUD chrome, native `24x24` deck tiles,
 * `20x24` Golden-Ruler-calibrated alien crew sheets, hull-mounted right-facing
 * (and mirrored left-facing hostile) weapons with visible ready-lights, drones,
 * projectiles, and combat VFX — every raster draw gated strictly on `hasSprite(...)`.
 */

import {
  drawSprite1x,
  getLoadedSpriteCount,
  hasSprite,
  loadAtlases,
} from './assets/atlasLoader';
import {
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  PALETTE,
  PLAYTEST_DRAWER_HOTKEY,
  SIM_CLOCK,
  SPECIES_SPECS,
  SYSTEM_IDS,
  SYSTEM_PARITY_TABLE,
  VANGUARD_A_BLUEPRINT,
  computeIntegerScale,
  interpolateCoord,
  type ActiveSimSpeed,
  type PixelRect,
  type SpeciesId,
  type SystemId,
} from './contracts';
import { CREW_SHEET_LAYOUT } from './contracts/spriteSlots';
import { drawPixelText, measurePixelText } from './render/pixelFont';

interface StageState {
  tick: number;
  paused: boolean;
  activeSpeed: ActiveSimSpeed;
  bossPreview: boolean;
  showPlaytestDrawer: boolean;
  biomePlateIndex: number;
  atlasReady: boolean;
  boltPrevX: number;
  boltX: number;
  ionPrevX: number;
  ionX: number;
  mslPrevX: number;
  mslX: number;
  enemyChargeRatio: number;
}

interface DemoEnemyRoom {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly systemId: SystemId;
  readonly consoleTile: number;
}

interface StageCrewActor {
  readonly species: SpeciesId;
  readonly callsign: string;
  readonly gridX: number;
  readonly gridY: number;
  readonly animName: (typeof CREW_SHEET_LAYOUT.animations)[number]['name'];
  readonly flipX?: boolean;
}

const SYSTEM_INDEX_MAP: Readonly<Record<SystemId, number>> = Object.fromEntries(
  SYSTEM_IDS.map((id, index) => [id, index]),
) as Readonly<Record<SystemId, number>>;

const CREW_ANIM_MAP = Object.fromEntries(
  CREW_SHEET_LAYOUT.animations.map((anim) => [anim.name, anim]),
);

const BAYER_4X4: readonly (readonly [number, number, number, number])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** All 6 base alien crew species arrayed clearly across Vanguard deck rooms. */
const STAGE_PLAYER_CREW: readonly StageCrewActor[] = [
  { species: 'terran', callsign: 'Vega', gridX: 8, gridY: 2, animName: 'idle' },
  { species: 'basalt', callsign: 'Krag', gridX: 7, gridY: 2, animName: 'idle' },
  { species: 'vexil', callsign: 'Nox-7', gridX: 6, gridY: 3, animName: 'repair' },
  { species: 'chitin', callsign: 'Skrix', gridX: 4, gridY: 2, animName: 'combat' },
  { species: 'aether', callsign: 'Lumen', gridX: 3, gridY: 2, animName: 'walk_e' },
  { species: 'mycel', callsign: 'Spore', gridX: 3, gridY: 3, animName: 'ability' },
];

const STAGE_ENEMY_CREW: readonly StageCrewActor[] = [
  { species: 'chitin', callsign: 'Rdr-1', gridX: 1, gridY: 2, animName: 'combat', flipX: true },
  { species: 'basalt', callsign: 'Rdr-2', gridX: 3, gridY: 1, animName: 'idle', flipX: true },
];

const DEMO_ENEMY_ROOMS: readonly DemoEnemyRoom[] = [
  { id: 0, x: 0, y: 2, w: 2, h: 1, systemId: 'piloting', consoleTile: 0 },
  { id: 1, x: 2, y: 1, w: 2, h: 1, systemId: 'weapons', consoleTile: 0 },
  { id: 2, x: 2, y: 2, w: 2, h: 1, systemId: 'shields', consoleTile: 0 },
  { id: 3, x: 2, y: 3, w: 2, h: 1, systemId: 'oxygen', consoleTile: 0 },
  { id: 4, x: 4, y: 1, w: 2, h: 1, systemId: 'medbay', consoleTile: 1 },
  { id: 5, x: 4, y: 2, w: 2, h: 1, systemId: 'engines', consoleTile: 1 },
  { id: 6, x: 4, y: 3, w: 2, h: 1, systemId: 'doors', consoleTile: 1 },
];

const DEMO_ENEMY_DOORS: readonly { readonly x: number; readonly y: number; readonly orientation: 'horizontal' | 'vertical'; readonly state: number }[] = [
  { x: 2, y: 2, orientation: 'vertical', state: 0 },
  { x: 2, y: 2, orientation: 'horizontal', state: 0 },
  { x: 2, y: 3, orientation: 'horizontal', state: 1 },
  { x: 4, y: 1, orientation: 'vertical', state: 0 },
  { x: 4, y: 2, orientation: 'vertical', state: 2 },
  { x: 4, y: 3, orientation: 'vertical', state: 0 },
  { x: 4, y: 2, orientation: 'horizontal', state: 0 },
  { x: 4, y: 3, orientation: 'horizontal', state: 0 },
];

function animFrame(tick: number, fps: number, count: number, startFrame: number = 0): number {
  if (fps <= 0 || count <= 1) return startFrame;
  const elapsed = Math.floor((tick * fps) / SIM_CLOCK.tickHz);
  return startFrame + (elapsed % count);
}

function crewAnimFrame(tick: number, name: StageCrewActor['animName']): number {
  const range = CREW_ANIM_MAP[name];
  if (!range) return 0;
  return animFrame(tick, range.fps, range.count, range.startFrame);
}

function buildFallbackBackdropCanvas(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = DISPLAY_CONTRACT.logicalWidth;
  off.height = DISPLAY_CONTRACT.logicalHeight;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = PALETTE.voidBg;
  ctx.fillRect(0, 0, off.width, off.height);

  for (let y = 38; y < 296; y += 2) {
    const ny = (y - 38) / 258;
    const bRow = BAYER_4X4[(y >> 1) & 3]!;
    for (let x = 72; x < 640; x += 2) {
      const nx = (x - 72) / 568;
      const dist = Math.hypot((nx - 0.36) * 1.4, (ny - 0.48) * 1.8);
      const band = Math.max(0, 1 - dist * 1.15);
      const threshold = (bRow[(x >> 1) & 3]! + 0.5) / 16;
      if (band > threshold * 0.95) {
        ctx.fillStyle = band > threshold * 1.45 ? PALETTE.spaceMid : PALETTE.spaceDeep;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  return off;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, fallback: HTMLCanvasElement, biomePlateIndex: number): void {
  if (biomePlateIndex === 0 && hasSprite('bg_vista_deep_space')) {
    drawSprite1x(ctx, 'bg_vista_deep_space', 0, 0, { useAnchor: false, scale: 1 });
    return;
  }
  if (biomePlateIndex > 0 && hasSprite('bg_nebula_lowfreq_plate')) {
    drawSprite1x(ctx, 'bg_nebula_lowfreq_plate', 0, 0, {
      useAnchor: false,
      scale: 2,
      frame: (biomePlateIndex - 1) % 4,
    });
    return;
  }
  ctx.drawImage(fallback, 0, 0);
}

function drawBevelPanel(
  ctx: CanvasRenderingContext2D,
  r: PixelRect,
  fill: string = PALETTE.ironPanel,
  topEdge: string = PALETTE.ironLight,
  bottomEdge: string = PALETTE.ironDark,
): void {
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = fill;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
  ctx.fillStyle = topEdge;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, 1);
  ctx.fillRect(r.x + 2, r.y + 2, 1, r.h - 4);
  ctx.fillStyle = bottomEdge;
  ctx.fillRect(r.x + 2, r.y + r.h - 3, r.w - 4, 1);
  ctx.fillRect(r.x + r.w - 3, r.y + 2, 1, r.h - 4);
}

function drawMonitorFrame(
  ctx: CanvasRenderingContext2D,
  r: PixelRect,
  tintFill: string,
  topEdge: string = PALETTE.ironLight,
  bottomEdge: string = PALETTE.ironDark,
): void {
  // Translucent dark monitor glass preserving Bayer-dithered nebula backdrop underneath
  ctx.fillStyle = tintFill;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
  // 2px #000 perimeter ink border ring (no solid interior wipe)
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(r.x, r.y, r.w, 2);
  ctx.fillRect(r.x, r.y + r.h - 2, r.w, 2);
  ctx.fillRect(r.x, r.y, 2, r.h);
  ctx.fillRect(r.x + r.w - 2, r.y, 2, r.h);
  // 1px metallic pixel bevel inset
  ctx.fillStyle = topEdge;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, 1);
  ctx.fillRect(r.x + 2, r.y + 2, 1, r.h - 4);
  ctx.fillStyle = bottomEdge;
  ctx.fillRect(r.x + 2, r.y + r.h - 3, r.w - 4, 1);
  ctx.fillRect(r.x + r.w - 3, r.y + 2, 1, r.h - 4);
}

function drawShieldEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  outerColor: string,
  innerColor: string,
): void {
  ctx.fillStyle = innerColor;
  for (let a = 0; a < 360; a += 2) {
    const rad = (a * Math.PI) / 180;
    const px = Math.round(cx + Math.cos(rad) * (rx - 1));
    const py = Math.round(cy + Math.sin(rad) * (ry - 1));
    if (((px + py) & 1) === 0) {
      ctx.fillRect(px, py, 1, 1);
    }
  }
  ctx.fillStyle = outerColor;
  for (let a = 0; a < 360; a += 1) {
    const rad = (a * Math.PI) / 180;
    const px = Math.round(cx + Math.cos(rad) * rx);
    const py = Math.round(cy + Math.sin(rad) * ry);
    if ((a % 4) !== 3) {
      ctx.fillRect(px, py, 1, 1);
    }
  }
}

function drawWallAutotile(
  ctx: CanvasRenderingContext2D,
  tx: number,
  ty: number,
  gx: number,
  gy: number,
  cols: number,
  rows: number,
): void {
  let mask = 0;
  if (gy === 0) mask |= 1;
  if (gx === cols - 1) mask |= 2;
  if (gy === rows - 1) mask |= 4;
  if (gx === 0) mask |= 8;
  if (mask === 0) return;

  if (hasSprite('tile_deck_wall_mask')) {
    drawSprite1x(ctx, 'tile_deck_wall_mask', tx, ty, { frame: mask, useAnchor: false });
    return;
  }
  ctx.fillStyle = PALETTE.ink;
  if (mask & 1) ctx.fillRect(tx, ty, 24, 1);
  if (mask & 4) ctx.fillRect(tx, ty + 23, 24, 1);
  if (mask & 8) ctx.fillRect(tx, ty, 1, 24);
  if (mask & 2) ctx.fillRect(tx + 23, ty, 1, 24);
}

function drawTopBar(ctx: CanvasRenderingContext2D, state: StageState): void {
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(0, 0, HUD_LAYOUT.topBar.w, HUD_LAYOUT.topBar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(0, HUD_LAYOUT.topBar.h - 2, HUD_LAYOUT.topBar.w, 2);

  const s = HUD_LAYOUT.topSections;

  drawBevelPanel(ctx, s.hullPanel);
  drawPixelText(ctx, 'HULL', s.hullPanel.x + 5, s.hullPanel.y + 5, PALETTE.textMuted);
  drawPixelText(ctx, '27/30', s.hullPanel.x + s.hullPanel.w - 25, s.hullPanel.y + 5, PALETTE.hullGood);
  for (let i = 0; i < 30; i += 1) {
    const px = s.hullPanel.x + 6 + i * 5;
    const py = s.hullPanel.y + 14;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(px, py, 4, 10);
    ctx.fillStyle = i < 27 ? PALETTE.hullGood : PALETTE.ironDark;
    ctx.fillRect(px + 1, py + 1, 2, 8);
  }

  drawBevelPanel(ctx, s.shieldPanel);
  drawPixelText(ctx, 'SHIELD', s.shieldPanel.x + 5, s.shieldPanel.y + 5, PALETTE.textMuted);
  for (let b = 0; b < 4; b += 1) {
    const bx = s.shieldPanel.x + 6 + b * 19;
    const by = s.shieldPanel.y + 13;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, by, 16, 11);
    ctx.fillStyle = b < 2 ? PALETTE.shieldCyan : PALETTE.ironDark;
    ctx.fillRect(bx + 1, by + 1, 14, 9);
    if (b < 2) {
      ctx.fillStyle = '#c5f2ff';
      ctx.fillRect(bx + 2, by + 2, 5, 2);
    }
  }

  drawBevelPanel(ctx, s.resourcePanel);
  const hasMicro = hasSprite('icons_hud_micro');
  if (hasMicro) {
    drawSprite1x(ctx, 'icons_hud_micro', s.resourcePanel.x + 10, s.resourcePanel.y + 9, { frame: 16 });
    drawSprite1x(ctx, 'icons_hud_micro', s.resourcePanel.x + 10, s.resourcePanel.y + 21, { frame: 17 });
    drawSprite1x(ctx, 'icons_hud_micro', s.resourcePanel.x + 66, s.resourcePanel.y + 9, { frame: 18 });
    drawSprite1x(ctx, 'icons_hud_micro', s.resourcePanel.x + 66, s.resourcePanel.y + 21, { frame: 21 });
    drawPixelText(ctx, '16', s.resourcePanel.x + 20, s.resourcePanel.y + 7, PALETTE.textPrimary);
    drawPixelText(ctx, '08', s.resourcePanel.x + 20, s.resourcePanel.y + 19, PALETTE.batteryAmber);
    drawPixelText(ctx, '04', s.resourcePanel.x + 76, s.resourcePanel.y + 7, PALETTE.shieldCyan);
    drawPixelText(ctx, '30%', s.resourcePanel.x + 76, s.resourcePanel.y + 19, PALETTE.reactorGreen);
  } else {
    drawPixelText(ctx, 'FUEL 16', s.resourcePanel.x + 6, s.resourcePanel.y + 6, PALETTE.textPrimary);
    drawPixelText(ctx, 'MSL  08', s.resourcePanel.x + 6, s.resourcePanel.y + 18, PALETTE.batteryAmber);
    drawPixelText(ctx, 'DRN 04', s.resourcePanel.x + 68, s.resourcePanel.y + 6, PALETTE.shieldCyan);
    drawPixelText(ctx, 'EVD 30%', s.resourcePanel.x + 68, s.resourcePanel.y + 18, PALETTE.reactorGreen);
  }

  drawBevelPanel(ctx, s.scrapPanel);
  drawPixelText(ctx, 'SCRAP', s.scrapPanel.x + 6, s.scrapPanel.y + 5, PALETTE.textMuted);
  if (hasMicro) {
    drawSprite1x(ctx, 'icons_hud_micro', s.scrapPanel.x + 12, s.scrapPanel.y + 19, { frame: 19 });
    drawPixelText(ctx, '0125', s.scrapPanel.x + 21, s.scrapPanel.y + 17, PALETTE.autoFireGold);
  } else {
    drawPixelText(ctx, '0125', s.scrapPanel.x + 6, s.scrapPanel.y + 16, PALETTE.autoFireGold);
  }

  drawBevelPanel(ctx, s.speedPanel);
  const modeLabel = state.paused ? 'PAUSED' : `${state.activeSpeed}X RUN`;
  drawPixelText(ctx, modeLabel, s.speedPanel.x + 6, s.speedPanel.y + 5, state.paused ? PALETTE.hullWarn : PALETTE.reactorGreen);
  const chips = ['||', '0.5', '1X', '2X'];
  chips.forEach((chip, idx) => {
    const cx = s.speedPanel.x + 5 + idx * 18;
    const active =
      (idx === 0 && state.paused) ||
      (idx === 1 && !state.paused && state.activeSpeed === 0.5) ||
      (idx === 2 && !state.paused && state.activeSpeed === 1) ||
      (idx === 3 && !state.paused && state.activeSpeed === 2);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(cx, s.speedPanel.y + 14, 17, 11);
    ctx.fillStyle = active ? PALETTE.ironHighlight : PALETTE.ironMid;
    ctx.fillRect(cx + 1, s.speedPanel.y + 15, 15, 9);
    drawPixelText(ctx, chip, cx + 3, s.speedPanel.y + 17, active ? PALETTE.ink : PALETTE.textPrimary, !active);
  });

  drawBevelPanel(ctx, s.jumpButton, '#23423a', '#4fa389', '#12241f');
  drawPixelText(ctx, 'SEC 1/8', s.jumpButton.x + 6, s.jumpButton.y + 6, PALETTE.textMuted);
  drawPixelText(ctx, 'JUMP RDY', s.jumpButton.x + 6, s.jumpButton.y + 17, PALETTE.reactorGreen);
}

function drawCrewRail(ctx: CanvasRenderingContext2D): void {
  const rail = HUD_LAYOUT.crewRail;
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(rail.x, rail.y, rail.w, rail.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(rail.x + rail.w - 2, rail.y, 2, rail.h);

  const sc = HUD_LAYOUT.crewStationControls;
  drawBevelPanel(ctx, { x: sc.x, y: sc.y, w: 31, h: sc.h }, PALETTE.ironMid);
  drawPixelText(ctx, 'SAVE', sc.x + 7, sc.y + 6, PALETTE.textPrimary);
  drawBevelPanel(ctx, { x: sc.x + 33, y: sc.y, w: 31, h: sc.h }, PALETTE.ironMid);
  drawPixelText(ctx, 'CALL', sc.x + 40, sc.y + 6, PALETTE.shieldCyan);

  const m = HUD_LAYOUT.crewSlotMetrics;
  STAGE_PLAYER_CREW.forEach((member, idx) => {
    const sy = m.startY + idx * (m.h + m.gapY);
    drawBevelPanel(ctx, { x: m.x, y: sy, w: m.w, h: m.h });
    const spec = SPECIES_SPECS[member.species];
    const portraitKey = `portrait_${member.species}`;
    if (hasSprite(portraitKey)) {
      drawSprite1x(ctx, portraitKey, m.x + 4, sy + 6, { frame: 0, useAnchor: false });
    } else {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(m.x + 4, sy + 6, 16, 16);
      ctx.fillStyle = spec.accentColor;
      ctx.fillRect(m.x + 8, sy + 9, 8, 6);
    }
    drawPixelText(ctx, member.callsign.slice(0, 6), m.x + 23, sy + 6, PALETTE.textPrimary);
    drawPixelText(ctx, spec.displayName.slice(0, 6), m.x + 23, sy + 12, spec.accentColor, false);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(m.x + 23, sy + 19, 36, 5);
    ctx.fillStyle = PALETTE.reactorGreen;
    ctx.fillRect(m.x + 24, sy + 20, 34, 3);
  });

  // Compact atlas capability readout at base of crew rail
  const count = getLoadedSpriteCount();
  drawPixelText(ctx, `ART:${count}`, rail.x + 6, rail.y + rail.h - 14, count > 0 ? PALETTE.reactorGreen : PALETTE.hullWarn);
}

function drawPlayerShip(ctx: CanvasRenderingContext2D, pane: PixelRect, hitPlaneX: number, state: StageState): void {
  const tile = DISPLAY_CONTRACT.deckTilePx;
  const deckW = VANGUARD_A_BLUEPRINT.gridCols * tile;
  const deckH = VANGUARD_A_BLUEPRINT.gridRows * tile;
  const ox = pane.x + Math.floor((pane.w - deckW) / 2);
  const oy = pane.y + Math.floor((pane.h - deckH) / 2);
  const hullCx = ox + Math.floor(deckW / 2);
  const hullCy = oy + Math.floor(deckH / 2);

  // Exterior animated thruster plumes welded cleanly to aft nozzles
  if (hasSprite('vfx_thruster_plume')) {
    const tf = animFrame(state.tick, 12, 4);
    drawSprite1x(ctx, 'vfx_thruster_plume', ox - 12, oy + 14, { frame: tf });
    drawSprite1x(ctx, 'vfx_thruster_plume', ox - 2, hullCy, { frame: (tf + 2) % 4 });
    drawSprite1x(ctx, 'vfx_thruster_plume', ox - 12, oy + deckH - 14, { frame: (tf + 1) % 4 });
  }

  // Painted Vanguard Mk.I hull exterior armor frame
  if (hasSprite('hull_player_vanguard_a')) {
    drawSprite1x(ctx, 'hull_player_vanguard_a', hullCx, hullCy, { frame: 0 });
  } else {
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(ox - 10, oy + 18, deckW + 28, deckH - 36);
    ctx.fillStyle = '#475264';
    ctx.fillRect(ox - 8, oy + 20, deckW + 24, deckH - 40);
  }

  // Mounted right-facing weapons bolted directly onto hull armor shoulders
  const mounts: readonly { readonly key: string; readonly x: number; readonly y: number; readonly frame: number; readonly mirrorY: boolean }[] = [
    { key: 'wpn_laser_heavy', x: ox + 172, y: oy + 20, frame: animFrame(state.tick, 4, 10), mirrorY: false },
    { key: 'wpn_missile_pod', x: ox + 172, y: oy + deckH - 20, frame: animFrame(state.tick + 18, 3, 8), mirrorY: true },
    { key: 'wpn_ion_cannon', x: ox + 104, y: oy - 4, frame: animFrame(state.tick + 30, 3, 8), mirrorY: false },
    { key: 'wpn_beam_emitter', x: ox + 104, y: oy + deckH + 4, frame: animFrame(state.tick + 9, 3, 10), mirrorY: true },
  ];
  for (const mnt of mounts) {
    if (hasSprite(mnt.key)) {
      drawSprite1x(ctx, mnt.key, mnt.x, mnt.y, { frame: mnt.frame, flipY: mnt.mirrorY });
    }
  }

  // Native 24x24 deck tiles, inlays, consoles, and 4-bit autotile bulkhead walls
  const hasFloor = hasSprite('tile_deck_floor');
  const hasConsole = hasSprite('console_stations');
  const hasRoomIcon = hasSprite('icons_system_room');

  for (const room of VANGUARD_A_BLUEPRINT.rooms) {
    const rxPx = ox + room.gridX * tile;
    const ryPx = oy + room.gridY * tile;
    const isAirlockBay = room.id === 11 || room.id === 12;
    const isEngineBay = room.systemId === 'engines';

    for (let gy = 0; gy < room.rows; gy += 1) {
      for (let gx = 0; gx < room.cols; gx += 1) {
        const tx = rxPx + gx * tile;
        const ty = ryPx + gy * tile;
        if (hasFloor) {
          const floorFrame = isAirlockBay ? 3 : isEngineBay ? 2 : (gx + gy) % 2;
          drawSprite1x(ctx, 'tile_deck_floor', tx, ty, { frame: floorFrame, useAnchor: false });
        } else {
          ctx.fillStyle = (gx + gy) % 2 === 0 ? PALETTE.deckFloor : PALETTE.deckFloorAlt;
          ctx.fillRect(tx, ty, tile, tile);
        }
      }
    }

    // 2x2 teleporter phase deck inlay in lower mid bay (room 6)
    if (room.id === 6 && hasSprite('room_pad_teleporter_2x2')) {
      drawSprite1x(ctx, 'room_pad_teleporter_2x2', rxPx, ryPx, {
        frame: animFrame(state.tick, 6, 4),
        useAnchor: false,
      });
    }

    // 2x2 medbay nanite emitter inlay in Medbay (room 5)
    if (room.systemId === 'medbay' && hasSprite('room_emitter_medbay_2x2')) {
      drawSprite1x(ctx, 'room_emitter_medbay_2x2', rxPx, ryPx, {
        frame: animFrame(state.tick, 4, 4),
        useAnchor: false,
      });
    }

    // System station console prop inside designated room tile
    if (room.systemId && room.consoleTileIndex !== null && hasConsole) {
      const cGx = room.consoleTileIndex % room.cols;
      const cGy = Math.floor(room.consoleTileIndex / room.cols);
      drawSprite1x(ctx, 'console_stations', rxPx + cGx * tile, ryPx + cGy * tile, {
        frame: SYSTEM_INDEX_MAP[room.systemId],
        useAnchor: false,
      });
    } else if (room.systemId && !hasConsole) {
      const code = SYSTEM_PARITY_TABLE[room.systemId].shortCode;
      const tw = measurePixelText(code);
      drawPixelText(ctx, code, rxPx + room.cols * tile - tw - 4, ryPx + room.rows * tile - 9, '#2b3340', false);
    }

    // Compact room glyph for sensors/oxygen/engines on adjacent open floor tile
    if (room.systemId === 'engines' && hasRoomIcon) {
      drawSprite1x(ctx, 'icons_system_room', rxPx + 36, ryPx + 12, { frame: SYSTEM_INDEX_MAP.engines });
    }

    // Low-O2 diagonal warning hatch on breached aft bay (room 12)
    if (room.id === 12 && hasSprite('tile_o2_hazard_stripe')) {
      const hf = animFrame(state.tick, 2, 2);
      for (let gy = 0; gy < room.rows; gy += 1) {
        for (let gx = 0; gx < room.cols; gx += 1) {
          drawSprite1x(ctx, 'tile_o2_hazard_stripe', rxPx + gx * tile, ryPx + gy * tile, {
            frame: hf,
            useAnchor: false,
          });
        }
      }
    }

    for (let gy = 0; gy < room.rows; gy += 1) {
      for (let gx = 0; gx < room.cols; gx += 1) {
        drawWallAutotile(ctx, rxPx + gx * tile, ryPx + gy * tile, gx, gy, room.cols, room.rows);
      }
    }
  }

  // Interior & airlock doors drawn from blast-tier strips
  const hasDoorH = hasSprite('door_horizontal');
  const hasDoorV = hasSprite('door_vertical');
  for (const door of VANGUARD_A_BLUEPRINT.doors) {
    const tierRow = door.isAirlock ? 1 : 0;
    const stateCol = door.id === 9 || door.id === 0 ? 2 : door.id === 3 ? 1 : 0;
    const frame = tierRow * 4 + stateCol;
    if (door.orientation === 'vertical') {
      const dx = ox + door.gridX * tile;
      const dy = oy + door.gridY * tile + 12;
      if (hasDoorV) {
        drawSprite1x(ctx, 'door_vertical', dx, dy, { frame });
      }
    } else {
      const dx = ox + door.gridX * tile + 12;
      const dy = oy + door.gridY * tile;
      if (hasDoorH) {
        drawSprite1x(ctx, 'door_horizontal', dx, dy, { frame });
      }
    }
  }
  // Demonstrate Prism stasis lock bar on horizontal door between Shields and Doors rooms
  if (hasSprite('door_lock_overlay')) {
    drawSprite1x(ctx, 'door_lock_overlay', ox + 6 * tile + 12, oy + 4 * tile, {
      frame: animFrame(state.tick, 4, 2, 2),
    });
  }

  // Tile hazards: active flames in lower corridor (room 9) & hull breach in lower aft bay (room 12)
  if (hasSprite('vfx_fire_tile')) {
    drawSprite1x(ctx, 'vfx_fire_tile', ox + 3 * tile, oy + 4 * tile, {
      frame: animFrame(state.tick, 10, 6),
      useAnchor: false,
    });
  }
  if (hasSprite('vfx_breach_tile')) {
    drawSprite1x(ctx, 'vfx_breach_tile', ox + 1 * tile, oy + 5 * tile, {
      frame: animFrame(state.tick, 4, 4),
      useAnchor: false,
    });
  }

  // Interior repair drone patrolling aft-mid deck bay (room 8 top-left)
  if (hasSprite('drone_interior_strip')) {
    drawSprite1x(ctx, 'drone_interior_strip', ox + 2 * tile + 12, oy + 2 * tile + 21, {
      frame: animFrame(state.tick, 6, 4),
    });
  }

  // Teleport transfer shimmer enclosed cleanly inside top-right Teleporter pad (room 6)
  if (hasSprite('vfx_teleport_column')) {
    drawSprite1x(ctx, 'vfx_teleport_column', ox + 5 * tile + 12, oy + 5 * tile + 12, {
      frame: animFrame(state.tick, 10, 6),
    });
  }

  // All 6 approved base alien crew species calibrated on the Golden Ruler
  for (const member of STAGE_PLAYER_CREW) {
    const key = `crew_${member.species}_sheet`;
    const cx = ox + member.gridX * tile + (member.species === 'basalt' ? 11 : 12);
    const cy = oy + member.gridY * tile + 22;
    if (hasSprite(key)) {
      drawSprite1x(ctx, key, cx, cy, {
        frame: crewAnimFrame(state.tick, member.animName),
        flipX: member.flipX,
      });
    }
  }

  // Orbital player defense & overshield drones
  if (hasSprite('drone_orbital_strip')) {
    const bob = Math.round(Math.sin(state.tick * 0.08) * 2);
    const thr = animFrame(state.tick, 8, 2);
    drawSprite1x(ctx, 'drone_orbital_strip', ox + deckW + 18, oy + 22 + bob, { frame: 4 + thr });
    drawSprite1x(ctx, 'drone_orbital_strip', ox + deckW + 14, oy + deckH - 18 - bob, { frame: 8 + thr });
  }

  // Shield ellipse contour around Vanguard Mk.I
  drawShieldEllipse(ctx, hullCx, hullCy, Math.floor(deckW / 2) + 27, Math.floor(deckH / 2) + 25, PALETTE.shieldCyan, PALETTE.shieldDeep);

  for (let y = pane.y + 8; y < pane.y + pane.h - 8; y += 6) {
    ctx.fillStyle = PALETTE.shieldCyan;
    ctx.fillRect(hitPlaneX, y, 1, 2);
  }
  drawPixelText(ctx, 'VANGUARD MK.I', pane.x + 6, pane.y + 4, PALETTE.textPrimary);
  drawPixelText(ctx, 'HITPLANEX', hitPlaneX - 36, pane.y + 4, PALETTE.shieldCyan);
}

function drawEnemyMonitor(
  ctx: CanvasRenderingContext2D,
  header: PixelRect,
  pane: PixelRect,
  hitPlaneX: number,
  state: StageState,
): void {
  drawBevelPanel(ctx, header, '#2f2328', '#7d4c55', '#170f12');
  const title = state.bossPreview ? 'SOVEREIGN DREADNOUGHT P1' : 'HOSTILE: CRIMSON RAIDER';
  drawPixelText(ctx, title, header.x + 6, header.y + 6, '#ffb8b8');
  drawPixelText(ctx, state.bossPreview ? 'HULL 20  SHD 4' : 'HULL 09  SHD 1', header.x + 6, header.y + 16, PALETTE.textMuted);

  drawMonitorFrame(ctx, pane, 'rgba(10,14,24,0.44)', PALETTE.ironLight, PALETTE.ironDark);
  const tile = DISPLAY_CONTRACT.deckTilePx;

  if (state.bossPreview) {
    const cx = pane.x + Math.floor(pane.w / 2);
    const cy = pane.y + Math.floor(pane.h / 2);
    if (hasSprite('hull_boss_phase_1')) {
      drawSprite1x(ctx, 'hull_boss_phase_1', cx, cy, { frame: 0, flipX: true });
    }
    if (hasSprite('wpn_boss_artillery')) {
      const bf = animFrame(state.tick, 4, 10);
      drawSprite1x(ctx, 'wpn_boss_artillery', cx + 12, cy - 62, { frame: bf });
      drawSprite1x(ctx, 'wpn_boss_artillery', cx - 60, cy - 30, { frame: (bf + 3) % 10 });
      drawSprite1x(ctx, 'wpn_boss_artillery', cx - 60, cy + 30, { frame: (bf + 6) % 10 });
      drawSprite1x(ctx, 'wpn_boss_artillery', cx + 12, cy + 62, { frame: (bf + 8) % 10 });
    }
    drawPixelText(ctx, '10X8 BOSS PANE [248X204 @ 1X]', pane.x + 8, pane.y + 16, PALETTE.batteryAmber);
  } else {
    const gridW = 6 * tile;
    const gridH = 5 * tile;
    const ox = pane.x + Math.floor((pane.w - gridW) / 2) + 2;
    const oy = pane.y + Math.floor((pane.h - gridH) / 2) + 2;
    const hullCx = ox + Math.floor(gridW / 2);
    const hullCy = oy + Math.floor(gridH / 2);

    // Aft enemy thruster flame bolted cleanly into right rear nozzle
    if (hasSprite('vfx_thruster_plume')) {
      const tf = animFrame(state.tick + 5, 12, 4);
      drawSprite1x(ctx, 'vfx_thruster_plume', hullCx + 70, hullCy, { frame: tf, flipX: true });
    }

    // Enemy Raider hull (normalized right-facing in atlas, mirrored left toward player)
    if (hasSprite('hull_enemy_fighter')) {
      drawSprite1x(ctx, 'hull_enemy_fighter', hullCx, hullCy, { frame: 0, flipX: true });
    } else {
      ctx.fillStyle = '#57363a';
      ctx.fillRect(ox - 6, oy + 16, gridW + 14, gridH - 32);
    }

    // Mounted left-facing hostile weapons bolted directly onto red wing shoulders
    const readyFrame = state.enemyChargeRatio >= 0.96 ? 6 : state.enemyChargeRatio >= 0.85 ? 5 : Math.floor(state.enemyChargeRatio * 5);
    if (hasSprite('wpn_laser_compact')) {
      drawSprite1x(ctx, 'wpn_laser_compact', ox + 36, oy + 32, { frame: readyFrame, flipX: true });
    }
    if (hasSprite('wpn_flak_mortar')) {
      drawSprite1x(ctx, 'wpn_flak_mortar', ox + 36, oy + gridH - 32, { frame: readyFrame, flipX: true, flipY: true });
    }

    // Native 24x24 hostile deck tiles & system consoles
    const hasFloor = hasSprite('tile_deck_floor');
    const hasConsole = hasSprite('console_stations');
    for (const rm of DEMO_ENEMY_ROOMS) {
      const rx = ox + rm.x * tile;
      const ry = oy + rm.y * tile;
      for (let gy = 0; gy < rm.h; gy += 1) {
        for (let gx = 0; gx < rm.w; gx += 1) {
          if (hasFloor) {
            drawSprite1x(ctx, 'tile_deck_floor', rx + gx * tile, ry + gy * tile, {
              frame: (gx + gy) % 2 === 0 ? 4 : 5,
              useAnchor: false,
            });
          } else {
            ctx.fillStyle = PALETTE.deckFloor;
            ctx.fillRect(rx + gx * tile, ry + gy * tile, tile, tile);
          }
        }
      }
      if (hasConsole) {
        const cx = rm.consoleTile % rm.w;
        const cy = Math.floor(rm.consoleTile / rm.w);
        drawSprite1x(ctx, 'console_stations', rx + cx * tile, ry + cy * tile, {
          frame: SYSTEM_INDEX_MAP[rm.systemId],
          useAnchor: false,
        });
      }
      for (let gy = 0; gy < rm.h; gy += 1) {
        for (let gx = 0; gx < rm.w; gx += 1) {
          drawWallAutotile(ctx, rx + gx * tile, ry + gy * tile, gx, gy, rm.w, rm.h);
        }
      }
    }

    // Hostile interior blast doors + hacking violet clamp on Shields room
    for (const door of DEMO_ENEMY_DOORS) {
      if (door.orientation === 'vertical' && hasSprite('door_vertical')) {
        drawSprite1x(ctx, 'door_vertical', ox + door.x * tile, oy + door.y * tile + 12, { frame: door.state });
      } else if (door.orientation === 'horizontal' && hasSprite('door_horizontal')) {
        drawSprite1x(ctx, 'door_horizontal', ox + door.x * tile + 12, oy + door.y * tile, { frame: door.state });
      }
    }
    if (hasSprite('door_lock_overlay')) {
      drawSprite1x(ctx, 'door_lock_overlay', ox + 2 * tile + 12, oy + 2 * tile, {
        frame: animFrame(state.tick, 4, 2),
      });
    }

    // Hazards & impact VFX on enemy rooms
    if (hasSprite('vfx_fire_tile')) {
      drawSprite1x(ctx, 'vfx_fire_tile', ox + 4 * tile, oy + 1 * tile, {
        frame: animFrame(state.tick + 11, 10, 6),
        useAnchor: false,
      });
    }
    if (hasSprite('vfx_breach_tile')) {
      drawSprite1x(ctx, 'vfx_breach_tile', ox + 4 * tile, oy + 2 * tile, {
        frame: animFrame(state.tick + 7, 4, 4),
        useAnchor: false,
      });
    }
    if (hasSprite('vfx_ion_spark')) {
      drawSprite1x(ctx, 'vfx_ion_spark', ox + 3 * tile + 12, oy + 2 * tile + 12, {
        frame: animFrame(state.tick, 12, 4),
      });
    }

    // Hostile crew
    for (const enemyCrew of STAGE_ENEMY_CREW) {
      const key = `crew_${enemyCrew.species}_sheet`;
      if (hasSprite(key)) {
        drawSprite1x(ctx, key, ox + enemyCrew.gridX * tile + 12, oy + enemyCrew.gridY * tile + 22, {
          frame: crewAnimFrame(state.tick, enemyCrew.animName),
          flipX: enemyCrew.flipX,
        });
      }
    }

    // Latched hacking pod bolted to upper bulkhead edge + orbiting combat attack drone
    if (hasSprite('drone_hacking_pod')) {
      drawSprite1x(ctx, 'drone_hacking_pod', hullCx - 6, hullCy - 42, {
        frame: animFrame(state.tick, 6, 4),
      });
    }
    if (hasSprite('drone_orbital_strip')) {
      const bob = Math.round(Math.cos(state.tick * 0.09) * 2);
      const thr = animFrame(state.tick, 8, 2);
      drawSprite1x(ctx, 'drone_orbital_strip', ox - 20, oy + 18 + bob, { frame: thr });
    }

    // Enemy shield ellipse + impact ripple tangent on leading edge + starburst explosion
    const shRx = Math.floor(gridW / 2) + 28;
    const shRy = Math.floor(gridH / 2) + 26;
    drawShieldEllipse(ctx, hullCx, hullCy, shRx, shRy, PALETTE.shieldCyan, PALETTE.shieldDeep);
    if (hasSprite('vfx_shield_ripple')) {
      drawSprite1x(ctx, 'vfx_shield_ripple', hullCx - shRx + 4, hullCy - 18, {
        frame: animFrame(state.tick, 8, 3),
        flipX: true,
      });
    }
    if (hasSprite('vfx_explosion_small')) {
      drawSprite1x(ctx, 'vfx_explosion_small', ox + 3 * tile + 12, oy + 3 * tile + 12, {
        frame: animFrame(state.tick, 7, 4, 1),
      });
    }

    // Explicit high-contrast ready telegraph pip indicator beside top hostile turret
    const readyColor =
      state.enemyChargeRatio >= 0.96
        ? PALETTE.readyHot
        : state.enemyChargeRatio >= 0.85
          ? PALETTE.readyWarn
          : PALETTE.readyOff;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(ox + 26, oy + 20, 5, 4);
    ctx.fillStyle = readyColor;
    ctx.fillRect(ox + 27, oy + 21, 3, 2);
  }

  for (let y = pane.y + 8; y < pane.y + pane.h - 8; y += 6) {
    ctx.fillStyle = PALETTE.readyHot;
    ctx.fillRect(hitPlaneX, y, 1, 2);
  }
  drawPixelText(ctx, 'HITPLANEX', hitPlaneX + 3, pane.y + 4, PALETTE.readyHot);
}

function drawTransitProjectiles(ctx: CanvasRenderingContext2D, state: StageState, alpha: number): void {
  const bx = Math.round(interpolateCoord(state.boltPrevX, state.boltX, alpha));
  const ix = Math.round(interpolateCoord(state.ionPrevX, state.ionX, alpha));
  const mx = Math.round(interpolateCoord(state.mslPrevX, state.mslX, alpha));

  if (hasSprite('proj_heavy_bolt')) {
    drawSprite1x(ctx, 'proj_heavy_bolt', bx, 128, { frame: animFrame(state.tick, 10, 2) });
  } else {
    ctx.fillStyle = PALETTE.readyHot;
    ctx.fillRect(bx - 6, 127, 12, 2);
  }

  if (hasSprite('proj_laser_bolt')) {
    drawSprite1x(ctx, 'proj_laser_bolt', bx - 22, 138, { frame: 1 });
  }

  if (hasSprite('proj_ion_orb')) {
    drawSprite1x(ctx, 'proj_ion_orb', ix, 166, { frame: animFrame(state.tick, 12, 4) });
  }

  if (hasSprite('proj_missile')) {
    drawSprite1x(ctx, 'proj_missile', mx, 212, { frame: animFrame(state.tick, 12, 2) });
  }
}

function drawBottomBar(ctx: CanvasRenderingContext2D): void {
  const bar = HUD_LAYOUT.bottomBar;
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(bar.x, bar.y, bar.w, 2);

  const b = HUD_LAYOUT.bottomSections;

  drawBevelPanel(ctx, b.reactorPanel);
  drawPixelText(ctx, 'PWR', b.reactorPanel.x + 11, b.reactorPanel.y + 4, PALETTE.textMuted);
  for (let i = 0; i < 8; i += 1) {
    const ry = b.reactorPanel.y + b.reactorPanel.h - 8 - i * 5;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(b.reactorPanel.x + 6, ry, 22, 4);
    ctx.fillStyle = i < 2 ? PALETTE.reactorGreen : PALETTE.reactorEmpty;
    ctx.fillRect(b.reactorPanel.x + 7, ry + 1, 20, 2);
  }

  drawBevelPanel(ctx, b.systemsPanel);
  const shownSystems: readonly { readonly id: SystemId; readonly level: number; readonly power: number }[] = [
    { id: 'shields', level: 4, power: 4 },
    { id: 'engines', level: 3, power: 3 },
    { id: 'oxygen', level: 1, power: 1 },
    { id: 'medbay', level: 1, power: 1 },
    { id: 'weapons', level: 4, power: 4 },
    { id: 'drones', level: 3, power: 3 },
    { id: 'teleporter', level: 1, power: 1 },
  ];
  const hasMicro = hasSprite('icons_hud_micro');
  shownSystems.forEach((sys, idx) => {
    const sx = b.systemsPanel.x + 8 + idx * 28;
    const baseY = b.systemsPanel.y + 29;
    for (let p = 0; p < sys.level; p += 1) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(sx, baseY - p * 6, 16, 5);
      ctx.fillStyle = p < sys.power ? PALETTE.reactorGreen : PALETTE.ironDark;
      ctx.fillRect(sx + 1, baseY - p * 6 + 1, 14, 3);
    }
    if (hasMicro) {
      drawSprite1x(ctx, 'icons_hud_micro', sx + 8, b.systemsPanel.y + 41, {
        frame: SYSTEM_INDEX_MAP[sys.id],
      });
    } else {
      drawPixelText(ctx, SYSTEM_PARITY_TABLE[sys.id].shortCode, sx + 2, b.systemsPanel.y + 46, PALETTE.textPrimary);
    }
  });

  drawBevelPanel(ctx, b.weaponTray);
  const trayWeapons: readonly { readonly label: string; readonly key: string; readonly ready: boolean }[] = [
    { label: 'PULSE', key: 'wpn_laser_heavy', ready: true },
    { label: 'TORP', key: 'wpn_missile_pod', ready: true },
    { label: 'ION', key: 'wpn_ion_cannon', ready: true },
    { label: 'BEAM', key: 'wpn_beam_emitter', ready: false },
  ];
  for (let slot = 0; slot < HUD_LAYOUT.weaponSlotCount; slot += 1) {
    const wx = b.weaponTray.x + 4 + slot * 41;
    const wy = b.weaponTray.y + 4;
    const item = trayWeapons[slot]!;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(wx, wy, 39, 48);
    ctx.fillStyle = item.ready ? '#283645' : PALETTE.ironDark;
    ctx.fillRect(wx + 1, wy + 1, 37, 46);
    drawPixelText(ctx, `${slot + 1}`, wx + 3, wy + 3, PALETTE.textMuted);
    if (slot === 0) {
      drawPixelText(ctx, 'A', wx + 25, wy + 3, PALETTE.autoFireGold);
      drawPixelText(ctx, 'V', wx + 32, wy + 3, PALETTE.volleyLinkViolet);
    }
    if (hasSprite(item.key)) {
      drawSprite1x(ctx, item.key, wx + 1, wy + 11, { frame: item.ready ? 5 : 2, useAnchor: false });
    }
    drawPixelText(ctx, item.label, wx + 3, wy + 31, item.ready ? PALETTE.textPrimary : PALETTE.textMuted);
    ctx.fillStyle = item.ready ? PALETTE.reactorGreen : PALETTE.batteryAmber;
    ctx.fillRect(wx + 3, wy + 40, item.ready ? 33 : 20, 4);
  }
  const rx = b.weaponTray.x + 170;
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(rx, b.weaponTray.y + 4, 22, 23);
  ctx.fillStyle = '#473c1f';
  ctx.fillRect(rx + 1, b.weaponTray.y + 5, 20, 21);
  drawPixelText(ctx, 'AUTO', rx + 3, b.weaponTray.y + 13, PALETTE.autoFireGold);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(rx, b.weaponTray.y + 29, 22, 23);
  ctx.fillStyle = '#38294f';
  ctx.fillRect(rx + 1, b.weaponTray.y + 30, 20, 21);
  drawPixelText(ctx, 'SYNC', rx + 3, b.weaponTray.y + 38, PALETTE.volleyLinkViolet);

  drawBevelPanel(ctx, b.droneTray);
  const trayDrones: readonly { readonly tag: string; readonly key: string; readonly frame: number }[] = [
    { tag: 'DEF', key: 'drone_orbital_strip', frame: 4 },
    { tag: 'SHD', key: 'drone_orbital_strip', frame: 8 },
    { tag: 'REP', key: 'drone_interior_strip', frame: 0 },
  ];
  for (let d = 0; d < HUD_LAYOUT.droneSlotCount; d += 1) {
    const dx = b.droneTray.x + 4 + d * 32;
    const item = trayDrones[d]!;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(dx, b.droneTray.y + 4, 30, 48);
    ctx.fillStyle = '#243140';
    ctx.fillRect(dx + 1, b.droneTray.y + 5, 28, 46);
    drawPixelText(ctx, item.tag, dx + 3, b.droneTray.y + 8, PALETTE.shieldCyan);
    if (hasSprite(item.key)) {
      drawSprite1x(ctx, item.key, dx + 6, b.droneTray.y + 20, { frame: item.frame, useAnchor: false });
    }
    ctx.fillStyle = PALETTE.reactorGreen;
    ctx.fillRect(dx + 3, b.droneTray.y + 44, 24, 4);
  }

  drawBevelPanel(ctx, b.subsystemsPanel);
  const subs: readonly SystemId[] = ['piloting', 'sensors', 'doors'];
  subs.forEach((sysId, i) => {
    const sx = b.subsystemsPanel.x + 6 + i * 20;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(sx, b.subsystemsPanel.y + 24, 16, 6);
    ctx.fillStyle = PALETTE.ironHighlight;
    ctx.fillRect(sx + 1, b.subsystemsPanel.y + 25, 14, 4);
    if (hasMicro) {
      drawSprite1x(ctx, 'icons_hud_micro', sx + 8, b.subsystemsPanel.y + 41, { frame: SYSTEM_INDEX_MAP[sysId] });
    } else {
      drawPixelText(ctx, SYSTEM_PARITY_TABLE[sysId].shortCode, sx + 2, b.subsystemsPanel.y + 44, PALETTE.textPrimary);
    }
  });
  drawPixelText(ctx, 'VENT ALL', b.subsystemsPanel.x + 19, b.subsystemsPanel.y + 8, PALETTE.deckAirlock);
}

function drawPlaytestDrawer(ctx: CanvasRenderingContext2D, state: StageState): void {
  const box: PixelRect = { x: 462, y: 44, w: 172, h: 120 };
  drawBevelPanel(ctx, box, '#141923', PALETTE.shieldCyan, PALETTE.ink);
  drawPixelText(ctx, 'PLAYTEST DRAWER [F9]', box.x + 6, box.y + 6, PALETTE.shieldCyan);
  drawPixelText(ctx, `FBO: 640X360 HISCALE=${DISPLAY_CONTRACT.hiScale}`, box.x + 6, box.y + 20, PALETTE.textPrimary);
  drawPixelText(ctx, `SPRITES LOADED: ${getLoadedSpriteCount()}`, box.x + 6, box.y + 32, PALETTE.reactorGreen);
  drawPixelText(ctx, `TICK: ${state.tick} @ ${SIM_CLOCK.tickHz}HZ`, box.x + 6, box.y + 44, PALETTE.textPrimary);
  drawPixelText(ctx, '[SPACE] PAUSE / RESUME', box.x + 6, box.y + 62, PALETTE.textMuted);
  drawPixelText(ctx, '[1/2/3] 0.5X / 1X / 2X', box.x + 6, box.y + 74, PALETTE.textMuted);
  drawPixelText(ctx, `[B] MODE: ${state.bossPreview ? 'BOSS 10X8' : 'STD RAIDER'}`, box.x + 6, box.y + 86, PALETTE.autoFireGold);
  drawPixelText(ctx, `[N] VISTA PLATE: ${state.biomePlateIndex}`, box.x + 6, box.y + 98, PALETTE.textBlueOption);
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  canvas.width = DISPLAY_CONTRACT.logicalWidth;
  canvas.height = DISPLAY_CONTRACT.logicalHeight;
  canvas.dataset.atlasLoaded = 'false';
  canvas.dataset.spriteCount = '0';

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = DISPLAY_CONTRACT.imageSmoothingEnabled;

  const applyScale = (): void => {
    const fitted = computeIntegerScale(window.innerWidth, window.innerHeight);
    canvas.style.width = `${fitted.cssWidth}px`;
    canvas.style.height = `${fitted.cssHeight}px`;
  };
  applyScale();
  window.addEventListener('resize', applyScale);

  const fallbackBackdrop = buildFallbackBackdropCanvas();
  const state: StageState = {
    tick: 0,
    paused: false,
    activeSpeed: 1,
    bossPreview: false,
    showPlaytestDrawer: false,
    biomePlateIndex: 0,
    atlasReady: false,
    boltPrevX: 382,
    boltX: 382,
    ionPrevX: 390,
    ionX: 390,
    mslPrevX: 376,
    mslX: 376,
    enemyChargeRatio: 0.88,
  };

  window.addEventListener('keydown', (ev) => {
    if (ev.code === 'Space') {
      ev.preventDefault();
      state.paused = !state.paused;
    } else if (ev.key === '1') {
      state.activeSpeed = 0.5;
      state.paused = false;
    } else if (ev.key === '2') {
      state.activeSpeed = 1;
      state.paused = false;
    } else if (ev.key === '3') {
      state.activeSpeed = 2;
      state.paused = false;
    } else if (ev.key === 'b' || ev.key === 'B') {
      state.bossPreview = !state.bossPreview;
    } else if (ev.key === 'n' || ev.key === 'N') {
      state.biomePlateIndex = (state.biomePlateIndex + 1) % 5;
    } else if (ev.key === PLAYTEST_DRAWER_HOTKEY) {
      ev.preventDefault();
      state.showPlaytestDrawer = !state.showPlaytestDrawer;
    }
  });

  const advanceProj = (cur: number, speed: number, minX: number, maxX: number): { prev: number; next: number } => {
    const next = cur + speed;
    if (next > maxX) return { prev: minX, next: minX };
    return { prev: cur, next };
  };

  const stepSim = (): void => {
    state.tick += 1;
    const b = advanceProj(state.boltX, 1.4, 344, 424);
    state.boltPrevX = b.prev;
    state.boltX = b.next;
    const i = advanceProj(state.ionX, 1.0, 354, 422);
    state.ionPrevX = i.prev;
    state.ionX = i.next;
    const m = advanceProj(state.mslX, 1.2, 348, 426);
    state.mslPrevX = m.prev;
    state.mslX = m.next;
    state.enemyChargeRatio = (state.enemyChargeRatio + SIM_CLOCK.fixedDtSec * 0.14) % 1;
  };

  const render = (alpha: number): void => {
    ctx.imageSmoothingEnabled = false;
    drawBackdrop(ctx, fallbackBackdrop, state.biomePlateIndex);

    const mode = state.bossPreview ? HUD_LAYOUT.combatModes.boss : HUD_LAYOUT.combatModes.standard;
    drawPlayerShip(ctx, mode.playerPane, mode.defaultPlayerHitPlaneX, state);
    drawEnemyMonitor(ctx, mode.enemyHeader, mode.enemyPane, mode.defaultEnemyHitPlaneX, state);
    drawTransitProjectiles(ctx, state, alpha);

    drawTopBar(ctx, state);
    drawCrewRail(ctx);
    drawBottomBar(ctx);
    if (state.showPlaytestDrawer) {
      drawPlaytestDrawer(ctx, state);
    }

    const caption = 'IRON VECTOR // WAVE 1A RASTER ATLAS STAGE [B/N/F9]';
    ctx.fillStyle = PALETTE.voidBg;
    ctx.fillRect(76, 284, measurePixelText(caption) + 6, 9);
    drawPixelText(ctx, caption, 79, 286, PALETTE.textMuted);
  };

  void loadAtlases().then((result) => {
    if (result.stale) return;
    state.atlasReady = result.loaded;
    canvas.dataset.atlasLoaded = result.loaded ? 'true' : 'false';
    canvas.dataset.spriteCount = String(result.spriteCount);
    render(1);
  });

  let lastMs = performance.now();
  let accumulator = 0;

  const frame = (nowMs: number): void => {
    const rawDelta = Math.min(SIM_CLOCK.maxFrameDeltaSec, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    const speed = state.paused ? 0 : state.activeSpeed;
    accumulator += rawDelta * speed;
    while (accumulator >= SIM_CLOCK.fixedDtSec) {
      stepSim();
      accumulator -= SIM_CLOCK.fixedDtSec;
    }
    render(speed === 0 ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    requestAnimationFrame(frame);
  };

  render(1);
  requestAnimationFrame(frame);
}

bootstrap();
