/**
 * IRON VECTOR (`krunked-ftl`) — Wave 0 Skeleton Renderer & Layout Grid Proof.
 *
 * Enforces the locked native `640x360` (`hiScale = 1`) integer-scaled pixel viewport,
 * crisp 2px `#000` beveled iron/charcoal HUD chrome, native `24x24` deck tiles,
 * `20x24` crew slots, bow-crossing `hitPlaneX` boundary guides, visible enemy ready-lights,
 * and a deterministic 60 Hz accumulator with `prevX`/`prevY` interpolation.
 */

import {
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  PALETTE,
  PLAYTEST_DRAWER_HOTKEY,
  SIM_CLOCK,
  SPECIES_SPECS,
  SYSTEM_PARITY_TABLE,
  VANGUARD_A_BLUEPRINT,
  computeIntegerScale,
  interpolateCoord,
  type ActiveSimSpeed,
  type PixelRect,
  type SystemId,
} from './contracts';
import { drawPixelText, measurePixelText } from './render/pixelFont';

interface DemoState {
  tick: number;
  paused: boolean;
  activeSpeed: ActiveSimSpeed;
  bossPreview: boolean;
  showPlaytestDrawer: boolean;
  boltPrevX: number;
  boltX: number;
  enemyChargeRatio: number;
}

const BAYER_4X4: readonly (readonly [number, number, number, number])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const DEMO_ENEMY_ROOMS: readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly tag: string }[] = [
  { x: 0, y: 2, w: 2, h: 1, tag: 'PLT' },
  { x: 2, y: 1, w: 2, h: 1, tag: 'WPN' },
  { x: 2, y: 2, w: 2, h: 1, tag: 'SHD' },
  { x: 2, y: 3, w: 2, h: 1, tag: 'O2' },
  { x: 4, y: 1, w: 2, h: 1, tag: 'MED' },
  { x: 4, y: 2, w: 2, h: 1, tag: 'ENG' },
  { x: 4, y: 3, w: 2, h: 1, tag: 'DOR' },
];

function buildBackdropCanvas(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = DISPLAY_CONTRACT.logicalWidth;
  off.height = DISPLAY_CONTRACT.logicalHeight;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = PALETTE.voidBg;
  ctx.fillRect(0, 0, off.width, off.height);

  // Subtle 4x4 Bayer-dithered nebula gradient strictly on a 2x2 pixel grain (320x180 -> 2x parity)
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

  // Deterministic native 1px starfield
  let seed = 0x51a7f00d;
  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let i = 0; i < 110; i += 1) {
    const sx = 74 + Math.floor(nextRand() * 560);
    const sy = 40 + Math.floor(nextRand() * 252);
    const bright = nextRand() > 0.78;
    ctx.fillStyle = bright ? PALETTE.starBright : PALETTE.starDim;
    ctx.fillRect(sx, sy, 1, 1);
  }
  return off;
}

function drawBevelPanel(
  ctx: CanvasRenderingContext2D,
  r: PixelRect,
  fill: string = PALETTE.ironPanel,
  topEdge: string = PALETTE.ironLight,
  bottomEdge: string = PALETTE.ironDark,
): void {
  // 2px pure-black outer ink outline
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // 1px metallic pixel bevel inset inside the ink outline
  ctx.fillStyle = fill;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
  ctx.fillStyle = topEdge;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, 1);
  ctx.fillRect(r.x + 2, r.y + 2, 1, r.h - 4);
  ctx.fillStyle = bottomEdge;
  ctx.fillRect(r.x + 2, r.y + r.h - 3, r.w - 4, 1);
  ctx.fillRect(r.x + r.w - 3, r.y + 2, 1, r.h - 4);
}

function drawTopBar(ctx: CanvasRenderingContext2D, state: DemoState): void {
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(0, 0, HUD_LAYOUT.topBar.w, HUD_LAYOUT.topBar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(0, HUD_LAYOUT.topBar.h - 2, HUD_LAYOUT.topBar.w, 2);

  const s = HUD_LAYOUT.topSections;

  // Hull panel (30 native crisp pips)
  drawBevelPanel(ctx, s.hullPanel);
  drawPixelText(ctx, 'HULL', s.hullPanel.x + 5, s.hullPanel.y + 5, PALETTE.textMuted);
  drawPixelText(ctx, '30/30', s.hullPanel.x + s.hullPanel.w - 25, s.hullPanel.y + 5, PALETTE.hullGood);
  for (let i = 0; i < 30; i += 1) {
    const px = s.hullPanel.x + 6 + i * 5;
    const py = s.hullPanel.y + 14;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(px, py, 4, 10);
    ctx.fillStyle = PALETTE.hullGood;
    ctx.fillRect(px + 1, py + 1, 2, 8);
  }

  // Shield bubbles
  drawBevelPanel(ctx, s.shieldPanel);
  drawPixelText(ctx, 'SHIELD', s.shieldPanel.x + 5, s.shieldPanel.y + 5, PALETTE.textMuted);
  for (let b = 0; b < 4; b += 1) {
    const bx = s.shieldPanel.x + 6 + b * 19;
    const by = s.shieldPanel.y + 13;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, by, 16, 11);
    ctx.fillStyle = b < 1 ? PALETTE.shieldCyan : PALETTE.ironDark;
    ctx.fillRect(bx + 1, by + 1, 14, 9);
    if (b < 1) {
      ctx.fillStyle = '#c5f2ff';
      ctx.fillRect(bx + 2, by + 2, 5, 2);
    }
  }

  // Resources
  drawBevelPanel(ctx, s.resourcePanel);
  drawPixelText(ctx, 'FUEL 16', s.resourcePanel.x + 6, s.resourcePanel.y + 6, PALETTE.textPrimary);
  drawPixelText(ctx, 'MSL  08', s.resourcePanel.x + 6, s.resourcePanel.y + 18, PALETTE.batteryAmber);
  drawPixelText(ctx, 'DRN 02', s.resourcePanel.x + 68, s.resourcePanel.y + 6, PALETTE.shieldCyan);
  drawPixelText(ctx, 'EVD 25%', s.resourcePanel.x + 68, s.resourcePanel.y + 18, PALETTE.reactorGreen);

  // Scrap
  drawBevelPanel(ctx, s.scrapPanel);
  drawPixelText(ctx, 'SCRAP', s.scrapPanel.x + 6, s.scrapPanel.y + 5, PALETTE.textMuted);
  drawPixelText(ctx, '0040', s.scrapPanel.x + 6, s.scrapPanel.y + 16, PALETTE.autoFireGold);

  // Pause & Speed controls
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

  // Jump button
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

  // Battle-station Save / Recall buttons
  const sc = HUD_LAYOUT.crewStationControls;
  drawBevelPanel(ctx, { x: sc.x, y: sc.y, w: 31, h: sc.h }, PALETTE.ironMid);
  drawPixelText(ctx, 'SAVE', sc.x + 7, sc.y + 6, PALETTE.textPrimary);
  drawBevelPanel(ctx, { x: sc.x + 33, y: sc.y, w: 31, h: sc.h }, PALETTE.ironMid);
  drawPixelText(ctx, 'CALL', sc.x + 40, sc.y + 6, PALETTE.shieldCyan);

  const m = HUD_LAYOUT.crewSlotMetrics;
  VANGUARD_A_BLUEPRINT.startCrew.forEach((member, idx) => {
    const sy = m.startY + idx * (m.h + m.gapY);
    drawBevelPanel(ctx, { x: m.x, y: sy, w: m.w, h: m.h });
    const spec = SPECIES_SPECS[member.species];
    // 16x16 native portrait placeholder
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(m.x + 4, sy + 6, 16, 16);
    ctx.fillStyle = PALETTE.spaceMid;
    ctx.fillRect(m.x + 5, sy + 7, 14, 14);
    ctx.fillStyle = spec.accentColor;
    ctx.fillRect(m.x + 8, sy + 9, 8, 6);
    ctx.fillStyle = '#4e6f99';
    ctx.fillRect(m.x + 7, sy + 16, 10, 4);
    drawPixelText(ctx, member.callsign.slice(0, 6), m.x + 23, sy + 7, PALETTE.textPrimary);
    // HP bar
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(m.x + 23, sy + 16, 36, 5);
    ctx.fillStyle = PALETTE.reactorGreen;
    ctx.fillRect(m.x + 24, sy + 17, 34, 3);
  });
}

function drawPlayerShip(ctx: CanvasRenderingContext2D, pane: PixelRect, hitPlaneX: number): void {
  const tile = DISPLAY_CONTRACT.deckTilePx;
  const deckW = VANGUARD_A_BLUEPRINT.gridCols * tile;
  const deckH = VANGUARD_A_BLUEPRINT.gridRows * tile;
  const ox = pane.x + Math.floor((pane.w - deckW) / 2) - 4;
  const oy = pane.y + Math.floor((pane.h - deckH) / 2);

  // Shield ellipse (pixel-stepped contour)
  const cx = ox + Math.floor(deckW / 2) + 4;
  const cy = oy + Math.floor(deckH / 2);
  const rx = Math.floor(deckW / 2) + 22;
  const ry = Math.floor(deckH / 2) + 22;
  ctx.fillStyle = PALETTE.shieldCyan;
  for (let a = 0; a < 360; a += 2) {
    const rad = (a * Math.PI) / 180;
    const px = Math.round(cx + Math.cos(rad) * rx);
    const py = Math.round(cy + Math.sin(rad) * ry);
    if ((a >> 1) % 3 !== 0) {
      ctx.fillRect(px, py, 1, 1);
    }
  }

  // Painted placeholder armor chassis backing (2px #000 ink border)
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(ox - 10, oy + 18, deckW + 28, deckH - 36);
  ctx.fillRect(ox - 6, oy - 6, 62, deckH + 12);
  ctx.fillRect(ox + 90, oy - 8, 60, deckH + 16);
  ctx.fillStyle = '#475264';
  ctx.fillRect(ox - 8, oy + 20, deckW + 24, deckH - 40);
  ctx.fillRect(ox - 4, oy - 4, 58, deckH + 8);
  ctx.fillRect(ox + 92, oy - 6, 56, deckH + 12);

  // Mounted player weapon stubs (slot 0 + slot 1) with green ready LED
  for (let i = 0; i < 2; i += 1) {
    const hp = VANGUARD_A_BLUEPRINT.hardpoints[i]!;
    const wx = ox + hp.offsetX;
    const wy = oy + hp.offsetY - 4;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(wx, wy, 22, 8);
    ctx.fillStyle = PALETTE.ironLight;
    ctx.fillRect(wx + 1, wy + 1, 20, 6);
    ctx.fillStyle = PALETTE.readyFriendly;
    ctx.fillRect(wx + 10, wy + 2, 3, 2);
  }

  // Native 24x24 rooms
  for (const room of VANGUARD_A_BLUEPRINT.rooms) {
    const rxPx = ox + room.gridX * tile;
    const ryPx = oy + room.gridY * tile;
    const rw = room.cols * tile;
    const rh = room.rows * tile;
    ctx.fillStyle = PALETTE.deckWall;
    ctx.fillRect(rxPx, ryPx, rw, rh);
    for (let gy = 0; gy < room.rows; gy += 1) {
      for (let gx = 0; gx < room.cols; gx += 1) {
        const tx = rxPx + gx * tile;
        const ty = ryPx + gy * tile;
        ctx.fillStyle = (gx + gy) % 2 === 0 ? PALETTE.deckFloor : PALETTE.deckFloorAlt;
        ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
      }
    }
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(rxPx, ryPx, rw, 1);
    ctx.fillRect(rxPx, ryPx + rh - 1, rw, 1);
    ctx.fillRect(rxPx, ryPx, 1, rh);
    ctx.fillRect(rxPx + rw - 1, ryPx, 1, rh);
    if (room.systemId) {
      const code = SYSTEM_PARITY_TABLE[room.systemId].shortCode;
      const tw = measurePixelText(code);
      drawPixelText(ctx, code, rxPx + rw - tw - 4, ryPx + rh - 9, '#2b3340', false);
    }
  }

  // Doors & airlocks
  for (const door of VANGUARD_A_BLUEPRINT.doors) {
    const fill = door.isAirlock ? PALETTE.deckAirlock : '#8c99ad';
    if (door.orientation === 'vertical') {
      const dx = ox + door.gridX * tile - 2;
      const dy = oy + door.gridY * tile + 6;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(dx, dy, 5, 12);
      ctx.fillStyle = fill;
      ctx.fillRect(dx + 1, dy + 1, 3, 10);
    } else {
      const dx = ox + door.gridX * tile + 6;
      const dy = oy + door.gridY * tile - 2;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(dx, dy, 12, 5);
      ctx.fillStyle = fill;
      ctx.fillRect(dx + 1, dy + 1, 10, 3);
    }
  }

  // Chunky 20x24 native crew silhouettes
  for (const member of VANGUARD_A_BLUEPRINT.startCrew) {
    const room = VANGUARD_A_BLUEPRINT.rooms.find((r) => r.id === member.roomId);
    if (!room) continue;
    const cxPx = ox + room.gridX * tile + 2;
    const cyPx = oy + room.gridY * tile;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(cxPx + 4, cyPx + 3, 12, 18);
    ctx.fillStyle = SPECIES_SPECS[member.species].accentColor;
    ctx.fillRect(cxPx + 6, cyPx + 4, 8, 6);
    ctx.fillStyle = '#3b73b5';
    ctx.fillRect(cxPx + 5, cyPx + 11, 10, 6);
    ctx.fillStyle = '#253140';
    ctx.fillRect(cxPx + 5, cyPx + 17, 4, 3);
    ctx.fillRect(cxPx + 11, cyPx + 17, 4, 3);
  }

  // Bow-crossing hitPlaneX telegraph guide
  for (let y = pane.y + 8; y < pane.y + pane.h - 8; y += 6) {
    ctx.fillStyle = 'rgba(73, 198, 242, 0.45)';
    ctx.fillRect(hitPlaneX, y, 1, 3);
  }
  drawPixelText(ctx, 'HITPLANEX', hitPlaneX - 36, pane.y + 6, PALETTE.shieldCyan);
  drawPixelText(ctx, 'VANGUARD MK.I [10X6 @ 24PX]', pane.x + 6, pane.y + 6, PALETTE.textMuted);
}

function drawEnemyMonitor(
  ctx: CanvasRenderingContext2D,
  header: PixelRect,
  pane: PixelRect,
  hitPlaneX: number,
  state: DemoState,
): void {
  drawBevelPanel(ctx, header, '#2f2328', '#7d4c55', '#170f12');
  const title = state.bossPreview ? 'SOVEREIGN DREADNOUGHT P1' : 'HOSTILE: PICKET SCOUT';
  drawPixelText(ctx, title, header.x + 6, header.y + 6, '#ffb8b8');
  drawPixelText(ctx, state.bossPreview ? 'HULL 20  SHD 4' : 'HULL 09  SHD 1', header.x + 6, header.y + 16, PALETTE.textMuted);

  drawBevelPanel(ctx, pane, 'rgba(13,18,28,0.55)', PALETTE.ironLight, PALETTE.ironDark);
  const tile = DISPLAY_CONTRACT.deckTilePx;

  if (state.bossPreview) {
    const cols = 10;
    const rows = 8;
    const ox = pane.x + Math.floor((pane.w - cols * tile) / 2);
    const oy = pane.y + Math.floor((pane.h - rows * tile) / 2);
    for (let gy = 0; gy < rows; gy += 1) {
      for (let gx = 0; gx < cols; gx += 1) {
        ctx.fillStyle = (gx + gy) % 2 === 0 ? '#242b38' : '#1e2430';
        ctx.fillRect(ox + gx * tile + 1, oy + gy * tile + 1, tile - 2, tile - 2);
      }
    }
    drawPixelText(ctx, '10X8 BOSS GRID [240X192 @ 1X]', ox + 6, oy + 6, PALETTE.batteryAmber);
  } else {
    const gridW = 6 * tile;
    const gridH = 5 * tile;
    const ox = pane.x + Math.floor((pane.w - gridW) / 2) + 6;
    const oy = pane.y + Math.floor((pane.h - gridH) / 2);

    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(ox - 8, oy + 14, gridW + 18, gridH - 28);
    ctx.fillStyle = '#57363a';
    ctx.fillRect(ox - 6, oy + 16, gridW + 14, gridH - 32);

    // Visible left-facing enemy weapon mounts + animated ready-light LEDs
    const readyColor =
      state.enemyChargeRatio >= 0.98
        ? PALETTE.readyHot
        : state.enemyChargeRatio >= 0.85
          ? PALETTE.readyWarn
          : PALETTE.readyOff;
    for (const wyOff of [22, gridH - 30]) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(ox + 18, oy + wyOff, 22, 8);
      ctx.fillStyle = '#805a5e';
      ctx.fillRect(ox + 19, oy + wyOff + 1, 20, 6);
      ctx.fillStyle = readyColor;
      ctx.fillRect(ox + 26, oy + wyOff + 2, 4, 3);
    }

    for (const rm of DEMO_ENEMY_ROOMS) {
      const rx = ox + rm.x * tile;
      const ry = oy + rm.y * tile;
      const rw = rm.w * tile;
      const rh = rm.h * tile;
      ctx.fillStyle = PALETTE.deckFloor;
      ctx.fillRect(rx + 1, ry + 1, rw - 2, rh - 2);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(rx, ry, rw, 1);
      ctx.fillRect(rx, ry + rh - 1, rw, 1);
      ctx.fillRect(rx, ry, 1, rh);
      ctx.fillRect(rx + rw - 1, ry, 1, rh);
      drawPixelText(ctx, rm.tag, rx + 18, ry + 9, '#2b3340', false);
    }
  }

  for (let y = pane.y + 8; y < pane.y + pane.h - 8; y += 6) {
    ctx.fillStyle = 'rgba(255, 79, 79, 0.5)';
    ctx.fillRect(hitPlaneX, y, 1, 3);
  }
  drawPixelText(ctx, 'HITPLANEX', hitPlaneX + 3, pane.y + 6, PALETTE.readyHot);
}

function drawBottomBar(ctx: CanvasRenderingContext2D): void {
  const bar = HUD_LAYOUT.bottomBar;
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(bar.x, bar.y, bar.w, 2);

  const b = HUD_LAYOUT.bottomSections;

  // Reactor stack (8 starter bars shown inside 25-bar capacity frame)
  drawBevelPanel(ctx, b.reactorPanel);
  drawPixelText(ctx, 'PWR', b.reactorPanel.x + 11, b.reactorPanel.y + 4, PALETTE.textMuted);
  for (let i = 0; i < 8; i += 1) {
    const ry = b.reactorPanel.y + b.reactorPanel.h - 8 - i * 5;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(b.reactorPanel.x + 6, ry, 22, 4);
    ctx.fillStyle = i < 1 ? PALETTE.reactorGreen : PALETTE.reactorEmpty;
    ctx.fillRect(b.reactorPanel.x + 7, ry + 1, 20, 2);
  }

  // Systems row
  drawBevelPanel(ctx, b.systemsPanel);
  const shownSystems: readonly { id: SystemId; level: number; power: number }[] = [
    { id: 'shields', level: 2, power: 2 },
    { id: 'engines', level: 2, power: 2 },
    { id: 'oxygen', level: 1, power: 1 },
    { id: 'medbay', level: 1, power: 0 },
    { id: 'weapons', level: 3, power: 2 },
  ];
  shownSystems.forEach((sys, idx) => {
    const sx = b.systemsPanel.x + 8 + idx * 24;
    const baseY = b.systemsPanel.y + 39;
    for (let p = 0; p < sys.level; p += 1) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(sx, baseY - p * 6, 16, 5);
      ctx.fillStyle = p < sys.power ? PALETTE.reactorGreen : PALETTE.ironDark;
      ctx.fillRect(sx + 1, baseY - p * 6 + 1, 14, 3);
    }
    drawPixelText(ctx, SYSTEM_PARITY_TABLE[sys.id].shortCode, sx + 2, b.systemsPanel.y + 46, PALETTE.textPrimary);
  });
  drawPixelText(ctx, '[+3 AUX SLOTS]', b.systemsPanel.x + 140, b.systemsPanel.y + 25, PALETTE.textMuted);

  // Weapon tray (4 slots + AUTO / SYNC rails)
  drawBevelPanel(ctx, b.weaponTray);
  for (let slot = 0; slot < HUD_LAYOUT.weaponSlotCount; slot += 1) {
    const wx = b.weaponTray.x + 4 + slot * 41;
    const wy = b.weaponTray.y + 4;
    const active = slot < 2;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(wx, wy, 39, 48);
    ctx.fillStyle = active ? '#283645' : PALETTE.ironDark;
    ctx.fillRect(wx + 1, wy + 1, 37, 46);
    drawPixelText(ctx, `${slot + 1}`, wx + 3, wy + 3, PALETTE.textMuted);
    if (slot === 0) {
      drawPixelText(ctx, 'PULSE 2', wx + 3, wy + 14, PALETTE.textPrimary);
      drawPixelText(ctx, 'A', wx + 25, wy + 3, PALETTE.autoFireGold);
      drawPixelText(ctx, 'V', wx + 32, wy + 3, PALETTE.volleyLinkViolet);
      ctx.fillStyle = PALETTE.reactorGreen;
      ctx.fillRect(wx + 3, wy + 39, 31, 4);
    } else if (slot === 1) {
      drawPixelText(ctx, 'TORP 1', wx + 3, wy + 14, PALETTE.textMuted);
      ctx.fillStyle = PALETTE.ironMid;
      ctx.fillRect(wx + 3, wy + 39, 31, 4);
    }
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

  // Drone tray (3 slots)
  drawBevelPanel(ctx, b.droneTray);
  for (let d = 0; d < HUD_LAYOUT.droneSlotCount; d += 1) {
    const dx = b.droneTray.x + 4 + d * 32;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(dx, b.droneTray.y + 4, 30, 48);
    ctx.fillStyle = PALETTE.ironDark;
    ctx.fillRect(dx + 1, b.droneTray.y + 5, 28, 46);
    drawPixelText(ctx, `D${d + 1}`, dx + 3, b.droneTray.y + 8, PALETTE.textMuted);
  }

  // Subsystems
  drawBevelPanel(ctx, b.subsystemsPanel);
  const subs: readonly string[] = ['PLT', 'SNS', 'DOR'];
  subs.forEach((tag, i) => {
    const sx = b.subsystemsPanel.x + 6 + i * 20;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(sx, b.subsystemsPanel.y + 32, 16, 6);
    ctx.fillStyle = PALETTE.ironHighlight;
    ctx.fillRect(sx + 1, b.subsystemsPanel.y + 33, 14, 4);
    drawPixelText(ctx, tag, sx + 2, b.subsystemsPanel.y + 44, PALETTE.textPrimary);
  });
  drawPixelText(ctx, 'VENT ALL', b.subsystemsPanel.x + 19, b.subsystemsPanel.y + 8, PALETTE.deckAirlock);
}

function drawPlaytestDrawer(ctx: CanvasRenderingContext2D, state: DemoState): void {
  const box: PixelRect = { x: 468, y: 44, w: 166, h: 108 };
  drawBevelPanel(ctx, box, '#141923', PALETTE.shieldCyan, PALETTE.ink);
  drawPixelText(ctx, 'PLAYTEST DRAWER [F9]', box.x + 6, box.y + 6, PALETTE.shieldCyan);
  drawPixelText(ctx, `FBO: 640X360 HISCALE=${DISPLAY_CONTRACT.hiScale}`, box.x + 6, box.y + 20, PALETTE.textPrimary);
  drawPixelText(ctx, `TICK: ${state.tick} @ ${SIM_CLOCK.tickHz}HZ`, box.x + 6, box.y + 32, PALETTE.textPrimary);
  drawPixelText(ctx, `TILE: ${DISPLAY_CONTRACT.deckTilePx}PX CREW: 20X24`, box.x + 6, box.y + 44, PALETTE.textPrimary);
  drawPixelText(ctx, '[SPACE] PAUSE / RESUME', box.x + 6, box.y + 62, PALETTE.textMuted);
  drawPixelText(ctx, '[1/2/3] 0.5X / 1X / 2X', box.x + 6, box.y + 74, PALETTE.textMuted);
  drawPixelText(ctx, `[B] MODE: ${state.bossPreview ? 'BOSS 10X8' : 'STD 8X7'}`, box.x + 6, box.y + 86, PALETTE.autoFireGold);
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  canvas.width = DISPLAY_CONTRACT.logicalWidth;
  canvas.height = DISPLAY_CONTRACT.logicalHeight;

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

  const backdrop = buildBackdropCanvas();
  const state: DemoState = {
    tick: 0,
    paused: false,
    activeSpeed: 1,
    bossPreview: false,
    showPlaytestDrawer: false,
    boltPrevX: 290,
    boltX: 290,
    enemyChargeRatio: 0.72,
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
    } else if (ev.key === PLAYTEST_DRAWER_HOTKEY) {
      ev.preventDefault();
      state.showPlaytestDrawer = !state.showPlaytestDrawer;
    }
  });

  const stepSim = (): void => {
    state.tick += 1;
    state.boltPrevX = state.boltX;
    state.boltX += 2.2;
    if (state.boltX > 492) {
      state.boltPrevX = 282;
      state.boltX = 282;
    }
    state.enemyChargeRatio = (state.enemyChargeRatio + SIM_CLOCK.fixedDtSec * 0.16) % 1;
  };

  const render = (alpha: number): void => {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(backdrop, 0, 0);

    const mode = state.bossPreview ? HUD_LAYOUT.combatModes.boss : HUD_LAYOUT.combatModes.standard;
    drawPlayerShip(ctx, mode.playerPane, mode.defaultPlayerHitPlaneX);
    drawEnemyMonitor(ctx, mode.enemyHeader, mode.enemyPane, mode.defaultEnemyHitPlaneX, state);

    // Sample interpolated 1x laser bolt crossing transit gutter & hitPlaneX
    const bx = Math.round(interpolateCoord(state.boltPrevX, state.boltX, alpha));
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, 118, 12, 4);
    ctx.fillStyle = PALETTE.readyHot;
    ctx.fillRect(bx + 1, 119, 10, 2);
    ctx.fillStyle = '#ffe6a3';
    ctx.fillRect(bx + 4, 119, 5, 2);

    drawTopBar(ctx, state);
    drawCrewRail(ctx);
    drawBottomBar(ctx);
    if (state.showPlaytestDrawer) {
      drawPlaytestDrawer(ctx, state);
    }

    drawPixelText(ctx, 'IRON VECTOR // WAVE 0 CONTRACT PROOF [F9]', 78, 286, PALETTE.textMuted);
  };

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
