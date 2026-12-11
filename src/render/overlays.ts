/**
 * IRON VECTOR (`krunked-ftl`) — Crisp `1x` Pixel Overlays, Title Screen, Tutorial Strip,
 * Ship Upgrade / Cargo Modal, Quick Controls Sheet & Atmospheric Transition FX.
 *
 * Strictly native `640x360` (`hiScale = 1`), integer coordinates, zero `fillText`/`strokeText`,
 * zero SVG, zero rounded CSS cards.
 */

import type { HullBreakupSnapshot, TransitionRenderState } from '../app/transitions';
import type { TutorialViewState } from '../app/tutorial';
import { drawSprite1x, hasSprite } from '../assets/atlasLoader';
import {
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  PALETTE,
  REACTOR_SPEC,
  SPECIES_SPECS,
  SYSTEM_PARITY_TABLE,
  type CrewSkillId,
  type PixelRect,
  type SystemId,
} from '../contracts';
import {
  getAugmentSpec,
  getDroneBlueprint,
  getHullBlueprint,
  getRoomRectPx,
  getSkillRank,
  getWeaponBlueprint,
  type SimState,
} from '../sim';
import {
  getAirlockControlRects,
  getAllOwnedPlayerCrew,
  getBeaconBriefingLayout,
  getCrewCardRects,
  getHelpModalLayout,
  getJumpButtonRect,
  getShipUpgradeModalLayout,
  getSpeedChipRects,
  getTitleScreenLayout,
  getTopBarShipButtonRect,
  getTutorialStripLayout,
  getWeaponTrayRects,
  pointInRect,
  type ShipUpgradeTabId,
} from './hitTest';
import { drawThrusterFlicker } from './honeyVfx';
import { drawPixelText, drawPixelTextOutlined, measurePixelText } from './pixelFont';

const CREW_SKILL_SHORT: readonly (readonly [CrewSkillId, string])[] = [
  ['piloting', 'PLT'],
  ['engines', 'ENG'],
  ['shields', 'SHD'],
  ['weapons', 'WPN'],
  ['repair', 'REP'],
  ['combat', 'CMB'],
];

const SYSTEM_ICON_INDEX: Readonly<Record<SystemId, number>> = {
  shields: 0,
  engines: 1,
  weapons: 2,
  oxygen: 3,
  medbay: 4,
  clone_bay: 5,
  cloaking: 6,
  teleporter: 7,
  drones: 8,
  hacking: 9,
  mind_control: 10,
  artillery: 11,
  piloting: 12,
  doors: 13,
  sensors: 14,
  backup_battery: 15,
};

const TITLE_GLYPHS: Readonly<Record<string, readonly [number, number, number, number, number]>> = {
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  O: [0b010, 0b101, 0b101, 0b101, 0b010],
  N: [0b110, 0b101, 0b101, 0b101, 0b101],
  V: [0b101, 0b101, 0b101, 0b101, 0b010],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  ' ': [0b000, 0b000, 0b000, 0b000, 0b000],
};

function hashU32(n: number): number {
  let x = n >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function drawPanel(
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

function drawBtn(
  ctx: CanvasRenderingContext2D,
  r: PixelRect,
  opts: {
    readonly fill: string;
    readonly topEdge?: string;
    readonly bottomEdge?: string;
    readonly hovered?: boolean;
    readonly disabled?: boolean;
    readonly shadowPx?: 1 | 2 | 3;
    readonly outlinePx?: 1 | 2;
  },
): void {
  const shadow = opts.shadowPx ?? 2;
  const out = opts.outlinePx ?? 1;
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(r.x, r.y + r.h, r.w, shadow);
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = opts.disabled ? '#1a1f28' : opts.fill;
  ctx.fillRect(r.x + out, r.y + out, r.w - out * 2, r.h - out * 2);
  ctx.fillStyle = opts.disabled
    ? '#2b323e'
    : opts.hovered
      ? PALETTE.textPrimary
      : (opts.topEdge ?? PALETTE.ironHighlight);
  ctx.fillRect(r.x + out, r.y + out, r.w - out * 2, 1);
  ctx.fillRect(r.x + out, r.y + out, 1, r.h - out * 2);
  ctx.fillStyle = opts.bottomEdge ?? PALETTE.ironDark;
  ctx.fillRect(r.x + out, r.y + r.h - out - 1, r.w - out * 2, 1);
  ctx.fillRect(r.x + r.w - out - 1, r.y + out, 1, r.h - out * 2);
}

function drawCentered(ctx: CanvasRenderingContext2D, text: string, rect: PixelRect, color: string, shadow = true, dy = 0): void {
  const tw = measurePixelText(text);
  const tx = rect.x + Math.floor((rect.w - tw) / 2);
  const ty = rect.y + Math.floor((rect.h - 5) / 2) + dy;
  drawPixelText(ctx, text, tx, ty, color, shadow);
}

function wrapText(text: string, maxChars: number): readonly string[] {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur.length === 0 ? w : `${cur} ${w}`;
    if (candidate.length <= maxChars) {
      cur = candidate;
    } else {
      if (cur.length > 0) out.push(cur);
      cur = w;
    }
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

function drawScaledWordmark(ctx: CanvasRenderingContext2D, text: string, centerX: number, topY: number, scale: number): void {
  const totalW = (text.length * 4 - 1) * scale;
  const startX = Math.floor(centerX - totalW / 2);
  const upper = text.toUpperCase();

  // Thick integer pixel ink outline + hard offset drop shadow
  ctx.fillStyle = PALETTE.ink;
  for (let i = 0; i < upper.length; i += 1) {
    const rows = TITLE_GLYPHS[upper.charAt(i)];
    if (!rows) continue;
    const gx = startX + i * 4 * scale;
    for (let r = 0; r < 5; r += 1) {
      const mask = rows[r] ?? 0;
      for (let c = 0; c < 3; c += 1) {
        if ((mask & (0b100 >> c)) === 0) continue;
        const px = gx + c * scale;
        const py = topY + r * scale;
        ctx.fillRect(px - 2, py - 2, scale + 4, scale + 4);
        ctx.fillRect(px, py + 4, scale, scale);
      }
    }
  }

  // Two-tone stepped metallic/ice pixel shading per glyph row
  const rowColors = ['#eef6ff', '#cfe4f7', '#9cc4e4', '#6f9ec4', '#507aa1'] as const;
  for (let i = 0; i < upper.length; i += 1) {
    const rows = TITLE_GLYPHS[upper.charAt(i)];
    if (!rows) continue;
    const gx = startX + i * 4 * scale;
    const isAccentWord = i >= 5;
    for (let r = 0; r < 5; r += 1) {
      const mask = rows[r] ?? 0;
      ctx.fillStyle = isAccentWord && r <= 1 ? '#8be6ff' : isAccentWord && r === 2 ? PALETTE.shieldCyan : rowColors[r]!;
      for (let c = 0; c < 3; c += 1) {
        if ((mask & (0b100 >> c)) === 0) continue;
        const px = gx + c * scale;
        const py = topY + r * scale;
        ctx.fillRect(px, py, scale, scale);
        if (r === 0) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(px, py, scale, 1);
          ctx.fillStyle = isAccentWord ? '#8be6ff' : rowColors[r]!;
        }
      }
    }
  }
}

/** 1. Serene deep-space Title Screen with slow parallax stars & drifting Vanguard Cruiser. */
export function drawTitleScreen(
  ctx: CanvasRenderingContext2D,
  opts: {
    readonly visualTimeSec: number;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerInside: boolean;
    readonly tutorialEnabled: boolean;
  },
): void {
  const t = opts.visualTimeSec;
  const W = DISPLAY_CONTRACT.logicalWidth;
  const H = DISPLAY_CONTRACT.logicalHeight;

  // Calm deep twilight tint band so wordmark & silhouette breathe cleanly
  ctx.fillStyle = 'rgba(6, 10, 18, 0.34)';
  ctx.fillRect(0, 0, W, H);

  // Three slow integer-stepped parallax star layers drifting serenely leftward
  const layers = [
    { count: 44, speed: 3.5, colorA: '#4a5c78', colorB: '#7389ab', size: 1, seed: 101 },
    { count: 24, speed: 7.5, colorA: '#8da6c8', colorB: '#c8dcf4', size: 1, seed: 202 },
    { count: 8, speed: 12.0, colorA: '#a5e4ff', colorB: '#fff0cc', size: 2, seed: 303 },
  ] as const;
  for (const layer of layers) {
    for (let i = 0; i < layer.count; i += 1) {
      const h1 = hashU32(layer.seed * 997 + i * 37);
      const h2 = hashU32(layer.seed * 613 + i * 89);
      const baseX = h1 % W;
      const y = h2 % H;
      const x = ((Math.floor(baseX - t * layer.speed) % W) + W) % W;
      const twinkle = Math.floor(t * 2.2 + i) % 5 === 0;
      ctx.fillStyle = twinkle ? layer.colorB : layer.colorA;
      ctx.fillRect(x, y, layer.size, layer.size);
    }
  }

  // Subtle horizontal horizon rule accent flanking the cruising ship lane
  ctx.fillStyle = 'rgba(73, 198, 242, 0.16)';
  ctx.fillRect(36, 152, 118, 1);
  ctx.fillRect(486, 152, 118, 1);

  // Gently drifting Vanguard Mk.I silhouette (1x native sprite) with 3 nozzle-locked thruster plumes
  const shipX = Math.round(W / 2 + Math.sin(t * 0.28) * 10);
  const shipY = Math.round(152 + Math.sin(t * 0.65) * 2);
  const fakeTick = Math.floor(t * 36);
  const nozzlePairs: readonly (readonly [number, number])[] = [
    [shipX - 141, shipY - 56],
    [shipX - 124, shipY],
    [shipX - 141, shipY + 56],
  ];
  for (let i = 0; i < nozzlePairs.length; i += 1) {
    const [nx, ny] = nozzlePairs[i]!;
    if (hasSprite('vfx_thruster_plume')) {
      drawSprite1x(ctx, 'vfx_thruster_plume', nx, ny, { frame: (Math.floor(t * 8) + i * 2) % 4 });
    }
    drawThrusterFlicker(ctx, nx, ny, 1, fakeTick, i * 4, 2);
  }
  if (hasSprite('hull_player_vanguard_a')) {
    drawSprite1x(ctx, 'hull_player_vanguard_a', shipX, shipY, { frame: 0 });
  } else {
    // Graceful silhouette fallback if atlas is still decoding on first frame
    ctx.fillStyle = PALETTE.ironMid;
    ctx.fillRect(shipX - 88, shipY - 22, 176, 44);
    ctx.fillStyle = PALETTE.shieldCyan;
    ctx.fillRect(shipX + 58, shipY - 8, 22, 16);
  }
  // Quiet stepped wingtip navigation beacon pulse
  const strobeOn = Math.floor(t * 1.6) % 4 === 0;
  if (strobeOn) {
    ctx.fillStyle = PALETTE.shieldCyan;
    ctx.fillRect(shipX + 18, shipY - 62, 2, 2);
    ctx.fillStyle = PALETTE.reactorGreen;
    ctx.fillRect(shipX + 18, shipY + 60, 2, 2);
  }

  // Crisp integer bitmap wordmark & mission tagline anchored clearly above the hull span
  const eyebrow = 'CONCORD DEEP-SPACE COMMAND';
  drawPixelTextOutlined(ctx, eyebrow, Math.floor((W - measurePixelText(eyebrow)) / 2), 11, PALETTE.textBlueOption);
  drawScaledWordmark(ctx, 'IRON VECTOR', W / 2, 21, 4);
  const sub = 'DELIVER INTEL ACROSS 8 SECTORS TO THE CITADEL';
  drawPixelTextOutlined(ctx, sub, Math.floor((W - measurePixelText(sub)) / 2), 51, PALETTE.textPrimary);

  // Subtle decorative divider strip beneath title (clean deep-space gap above upper nacelle)
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(212, 60, 216, 3);
  ctx.fillStyle = PALETTE.shieldCyan;
  ctx.fillRect(213, 61, 214, 1);

  // Primary crisp 1x retro menu controls
  const layout = getTitleScreenLayout();
  const hoverNew = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.newVoyageButton);
  const hoverTut = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.tutorialToggleButton);
  const hoverCtrl = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.controlsButton);
  const pulseNew = Math.floor(t * 2.4) % 2 === 0;

  drawBtn(ctx, layout.newVoyageButton, {
    fill: '#1e523c',
    topEdge: pulseNew ? '#98f59f' : PALETTE.reactorGreen,
    bottomEdge: '#0d261c',
    hovered: hoverNew,
    shadowPx: 3,
    outlinePx: 2,
  });
  drawCentered(ctx, 'NEW VOYAGE  [ENTER]', layout.newVoyageButton, PALETTE.textPrimary, true);

  drawBtn(ctx, layout.tutorialToggleButton, {
    fill: opts.tutorialEnabled ? '#1a3648' : '#232834',
    topEdge: opts.tutorialEnabled ? PALETTE.shieldCyan : PALETTE.ironLight,
    bottomEdge: '#0e1720',
    hovered: hoverTut,
    shadowPx: 2,
    outlinePx: 2,
  });
  drawCentered(
    ctx,
    `TUTORIAL: ${opts.tutorialEnabled ? 'ON  (GUIDED)' : 'OFF (VETERAN)'}`,
    layout.tutorialToggleButton,
    opts.tutorialEnabled ? PALETTE.textBlueOption : PALETTE.textMuted,
    false,
  );

  drawBtn(ctx, layout.controlsButton, {
    fill: PALETTE.ironMid,
    topEdge: PALETTE.ironHighlight,
    bottomEdge: PALETTE.ironDark,
    hovered: hoverCtrl,
    shadowPx: 2,
    outlinePx: 2,
  });
  drawCentered(ctx, 'QUICK CONTROLS  [?]', layout.controlsButton, PALETTE.textPrimary, false);

  // Serene grounded footer note
  const foot = 'SPACE PAUSES ANYTIME   //   HOVER ANY ICON FOR TIPS   //   1X 640X360';
  drawPixelTextOutlined(ctx, foot, Math.floor((W - measurePixelText(foot)) / 2), 344, '#9ab0cf');
}

/** 2. Calm Sector 1 Beacon 0 Mission Briefing card nestled cleanly in the right monitor pane. */
export function drawBeaconBriefingCard(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  opts: {
    readonly visualTimeSec: number;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerInside: boolean;
  },
): void {
  const layout = getBeaconBriefingLayout();
  const p = layout.panel;
  drawPanel(ctx, p, 'rgba(18, 25, 37, 0.94)', PALETTE.shieldCyan, PALETTE.ink);

  // Header strip
  ctx.fillStyle = '#16303d';
  ctx.fillRect(p.x + 3, p.y + 3, p.w - 6, 18);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(p.x + 2, p.y + 21, p.w - 4, 1);
  drawPixelText(ctx, 'MISSION BRIEFING', p.x + 10, p.y + 9, PALETTE.textBlueOption);
  const tag = 'BEACON 0 // SAFE';
  drawPixelText(ctx, tag, p.x + p.w - measurePixelText(tag) - 10, p.y + 9, PALETTE.reactorGreen, false);

  // Core directive
  let y = p.y + 31;
  const mainLines = wrapText(
    'DELIVER INTEL ACROSS 8 SECTORS TO THE CITADEL BEFORE THE PURSUIT FLEET CLOSES IN.',
    50,
  );
  for (const line of mainLines) {
    drawPixelText(ctx, line, p.x + 12, y, PALETTE.textPrimary, false);
    y += 9;
  }

  y += 6;
  const calmLines = wrapText(
    'NO HOSTILES ON SCANNERS. TAKE A BREATH TO CHECK POWER, POSITION CREW, AND HOVER ANY CONTROL FOR TIPS.',
    50,
  );
  for (const line of calmLines) {
    drawPixelText(ctx, line, p.x + 12, y, PALETTE.textMuted, false);
    y += 8;
  }

  // Ship readiness ledger
  const ledger: PixelRect = { x: p.x + 12, y: y + 8, w: p.w - 24, h: 48 };
  drawPanel(ctx, ledger, '#111824', '#314257', PALETTE.ink);
  const hasShields = state.player.systems.some((s) => s.id === 'shields');
  drawPixelText(ctx, `VESSEL:  ${state.player.displayName.toUpperCase()}`, ledger.x + 8, ledger.y + 8, PALETTE.textPrimary, false);
  drawPixelText(
    ctx,
    `HULL: ${state.player.hull}/${state.player.maxHull}   SHD: ${hasShields ? `${state.player.shieldBubbles} BUBBLE` : 'CLOAK HULL'}`,
    ledger.x + 8,
    ledger.y + 19,
    hasShields ? PALETTE.shieldCyan : '#4fd1a5',
    false,
  );
  drawPixelText(
    ctx,
    `REACTOR: ${state.player.reactorFree} FREE / ${state.player.reactorTotal} TOTAL   SCRAP: ${state.scrap}`,
    ledger.x + 8,
    ledger.y + 29,
    PALETTE.autoFireGold,
    false,
  );
  drawPixelText(ctx, 'HYPERDRIVE: CHARGED & READY', ledger.x + 8, ledger.y + 39, PALETTE.reactorGreen, false);

  // Subtle stepped pulsing Jump CTA
  const pulse = Math.floor(opts.visualTimeSec * 2.6) % 2 === 0;
  const hoverJump = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.jumpButton);
  drawBtn(ctx, layout.jumpButton, {
    fill: pulse ? '#245d45' : '#1d4c38',
    topEdge: pulse ? '#a2f7a8' : PALETTE.reactorGreen,
    bottomEdge: '#0e261c',
    hovered: hoverJump,
    shadowPx: 2,
    outlinePx: 2,
  });
  drawCentered(ctx, 'JUMP [J] - OPEN SECTOR MAP', layout.jumpButton, PALETTE.textPrimary, true);

  const hoverUpg = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.upgradeButton);
  drawBtn(ctx, layout.upgradeButton, {
    fill: '#2c3444',
    topEdge: PALETTE.autoFireGold,
    bottomEdge: '#141922',
    hovered: hoverUpg,
    shadowPx: 2,
    outlinePx: 1,
  });
  drawCentered(ctx, 'SHIP UPGRADES [U]', layout.upgradeButton, PALETTE.autoFireGold, false);

  const hoverDismiss = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.dismissButton);
  drawBtn(ctx, layout.dismissButton, {
    fill: PALETTE.ironMid,
    topEdge: PALETTE.ironLight,
    bottomEdge: PALETTE.ironDark,
    hovered: hoverDismiss,
    shadowPx: 2,
    outlinePx: 1,
  });
  drawCentered(ctx, 'DISMISS', layout.dismissButton, PALETTE.textMuted, false);
}

function resolveTutorialHighlightRect(state: SimState, tutorial: TutorialViewState): PixelRect | null {
  switch (tutorial.highlight) {
    case 'systems_panel':
      return HUD_LAYOUT.bottomSections.systemsPanel;
    case 'crew_card': {
      const first = getCrewCardRects(state)[0];
      return first ? first.rect : HUD_LAYOUT.crewRail;
    }
    case 'crew_dest_room': {
      const bp = getHullBlueprint(state.player.blueprintId);
      const room =
        bp.rooms.find((r) => r.systemId === 'shields' && !state.player.systems.find((s) => s.id === 'shields')?.mannedByCrewId) ??
        bp.rooms.find((r) => r.systemId === 'sensors') ??
        bp.rooms.find((r) => r.systemId === 'doors') ??
        bp.rooms[0];
      return room ? getRoomRectPx(state.player.originX, state.player.originY, room) : null;
    }
    case 'jump_button':
      return getJumpButtonRect();
    case 'sector_beacon': {
      const cur = state.sectorMap.nodes.find((n) => n.id === state.sectorMap.currentBeaconId);
      const firstNeighborId = cur?.neighborIds[0];
      const node = firstNeighborId ? state.sectorMap.nodes.find((n) => n.id === firstNeighborId) : undefined;
      return node ? { x: Math.round(node.x) - 12, y: Math.round(node.y) - 12, w: 24, h: 24 } : null;
    }
    case 'weapon_slot_0':
      return getWeaponTrayRects().slots[0] ?? HUD_LAYOUT.bottomSections.weaponTray;
    case 'enemy_target_room': {
      if (!state.enemy) return null;
      const bp = getHullBlueprint(state.enemy.blueprintId);
      const room =
        bp.rooms.find((r) => r.systemId === 'shields') ??
        bp.rooms.find((r) => r.systemId === 'weapons') ??
        bp.rooms[0];
      return room ? getRoomRectPx(state.enemy.originX, state.enemy.originY, room) : null;
    }
    case 'pause_button':
      return getSpeedChipRects()[0]?.rect ?? HUD_LAYOUT.topSections.speedPanel;
    case 'airlocks_and_ship': {
      const air = getAirlockControlRects().openAll;
      const close = getAirlockControlRects().closeAll;
      return { x: air.x - 1, y: air.y - 1, w: close.x + close.w - air.x + 2, h: air.h + 2 };
    }
    case 'none':
      return null;
  }
}

function drawGlowingHighlightBox(ctx: CanvasRenderingContext2D, r: PixelRect, visualTimeSec: number, color: string): void {
  const step = Math.floor(visualTimeSec * 4) % 4;
  const pad = step === 0 || step === 3 ? 2 : 3;
  const x = Math.max(1, r.x - pad);
  const y = Math.max(1, r.y - pad);
  const w = Math.min(DISPLAY_CONTRACT.logicalWidth - x - 1, r.w + pad * 2);
  const h = Math.min(DISPLAY_CONTRACT.logicalHeight - y - 1, r.h + pad * 2);
  const corner = Math.min(8, Math.floor(Math.min(w, h) / 2));
  const bright = step < 2;

  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(x - 1, y - 1, w + 2, 3);
  ctx.fillRect(x - 1, y + h - 2, w + 2, 3);
  ctx.fillRect(x - 1, y, 3, h);
  ctx.fillRect(x + w - 2, y, 3, h);

  ctx.fillStyle = bright ? '#ffffff' : color;
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x, y, 1, h);
  ctx.fillRect(x + w - 1, y, 1, h);

  // Thick bright retro corner reticles
  ctx.fillStyle = color;
  ctx.fillRect(x, y, corner, 2);
  ctx.fillRect(x, y, 2, corner);
  ctx.fillRect(x + w - corner, y, corner, 2);
  ctx.fillRect(x + w - 2, y, 2, corner);
  ctx.fillRect(x, y + h - 2, corner, 2);
  ctx.fillRect(x, y + h - corner, 2, corner);
  ctx.fillRect(x + w - corner, y + h - 2, corner, 2);
  ctx.fillRect(x + w - 2, y + h - corner, 2, corner);
}

/** 3. Slim non-blocking Guided First-Jump Tutorial strip + glowing target highlight box. */
export function drawTutorialOverlay(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  tutorial: TutorialViewState,
  opts: {
    readonly visualTimeSec: number;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerInside: boolean;
  },
): void {
  const accent = tutorial.step === 4 ? PALETTE.autoFireGold : PALETTE.textBlueOption;
  const targetRect = resolveTutorialHighlightRect(state, tutorial);
  if (targetRect) {
    drawGlowingHighlightBox(ctx, targetRect, opts.visualTimeSec, accent);
  }
  if (tutorial.highlight === 'airlocks_and_ship') {
    drawGlowingHighlightBox(ctx, getTopBarShipButtonRect(), opts.visualTimeSec, PALETTE.autoFireGold);
  }

  const layout = getTutorialStripLayout(tutorial.placement);
  const p = layout.panel;
  drawPanel(ctx, p, 'rgba(14, 23, 36, 0.95)', accent, PALETTE.ink);
  ctx.fillStyle = accent;
  ctx.fillRect(p.x + 2, p.y + 2, 3, p.h - 4);

  if (tutorial.placement === 'below_map') {
    const label = `GUIDE ${tutorial.step}/5: ${tutorial.body}`;
    drawPixelText(ctx, label, p.x + 10, p.y + 8, PALETTE.textPrimary, false);
  } else {
    drawPixelText(ctx, `GUIDE ${tutorial.step}/5 // ${tutorial.title}`, p.x + 9, p.y + 5, accent, false);
    ctx.fillStyle = '#24384e';
    ctx.fillRect(p.x + 8, p.y + 14, p.w - 14, 1);
    const lines = wrapText(tutorial.body, 74).slice(0, 3);
    lines.forEach((line, i) => {
      drawPixelText(ctx, line, p.x + 9, p.y + 17 + i * 7, PALETTE.textPrimary, false);
    });
  }

  const hoverNext = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.nextButton);
  drawBtn(ctx, layout.nextButton, {
    fill: '#1e4a3b',
    topEdge: PALETTE.reactorGreen,
    hovered: hoverNext,
    shadowPx: 1,
    outlinePx: 1,
  });
  drawCentered(ctx, tutorial.actionLabel, layout.nextButton, PALETTE.reactorGreen, false);

  const hoverSkip = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.skipButton);
  drawBtn(ctx, layout.skipButton, {
    fill: '#2a222b',
    topEdge: '#9b7b85',
    hovered: hoverSkip,
    shadowPx: 1,
    outlinePx: 1,
  });
  drawCentered(ctx, 'SKIP TUTORIAL', layout.skipButton, '#d9bcc4', false);
}

/** 4. Dedicated `SHIP` Upgrades, Gear/Cargo & Crew modal (`U`). */
export function drawShipUpgradeModal(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  activeTab: ShipUpgradeTabId,
  opts: {
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerInside: boolean;
    readonly modalOffsetY: number;
    readonly modalRevealT: number;
  },
): void {
  const layout = getShipUpgradeModalLayout(state);
  const p = layout.panel;
  const inCombat = Boolean(state.enemy && state.enemy.hull > 0);
  const hasMicro = hasSprite('icons_hud_micro');

  ctx.fillStyle = `rgba(4, 7, 13, ${(0.62 * opts.modalRevealT).toFixed(2)})`;
  ctx.fillRect(0, 0, DISPLAY_CONTRACT.logicalWidth, DISPLAY_CONTRACT.logicalHeight);

  ctx.save();
  ctx.globalAlpha = Math.max(0.2, opts.modalRevealT);
  ctx.translate(0, opts.modalOffsetY);

  drawPanel(ctx, p, '#171f2c', PALETTE.autoFireGold, PALETTE.ink);
  ctx.fillStyle = '#202b3c';
  ctx.fillRect(p.x + 3, p.y + 3, p.w - 6, 19);
  drawPixelText(ctx, `SHIP REFIT // ${state.player.displayName.toUpperCase()}`, p.x + 12, p.y + 10, PALETTE.textPrimary);
  const scrapStr = `SCRAP: ${state.scrap}`;
  drawPixelText(ctx, scrapStr, p.x + p.w - 78 - measurePixelText(scrapStr), p.y + 10, PALETTE.autoFireGold);

  const hoverClose = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.closeButton);
  drawBtn(ctx, layout.closeButton, { fill: PALETTE.ironMid, topEdge: PALETTE.ironHighlight, hovered: hoverClose, shadowPx: 1, outlinePx: 1 });
  drawCentered(ctx, 'CLOSE [U]', layout.closeButton, PALETTE.textPrimary, false);

  for (const tab of layout.tabs) {
    const selected = tab.id === activeTab;
    const hovered = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, tab.rect);
    drawBtn(ctx, tab.rect, {
      fill: selected ? '#2a3d52' : '#1b2330',
      topEdge: selected ? PALETTE.shieldCyan : PALETTE.ironLight,
      hovered,
      shadowPx: 1,
      outlinePx: 1,
    });
    drawCentered(ctx, tab.label, tab.rect, selected ? PALETTE.textBlueOption : PALETTE.textMuted, false);
  }
  const statusStr = inCombat ? 'IN COMBAT - CLEAR HOSTILE TO SPEND SCRAP' : 'SAFE BEACON - CLICK ANY BAR TO UPGRADE';
  drawPixelText(
    ctx,
    statusStr,
    p.x + p.w - measurePixelText(statusStr) - 12,
    p.y + 31,
    inCombat ? PALETTE.hullWarn : PALETTE.reactorGreen,
    false,
  );

  if (activeTab === 'systems') {
    // Reactor bar panel
    const rBox: PixelRect = { x: p.x + 12, y: p.y + 45, w: p.w - 24, h: 27 };
    drawPanel(ctx, rBox, '#111824', PALETTE.reactorGreen, PALETTE.ink);
    drawPixelText(ctx, `MAIN REACTOR  ${state.player.reactorTotal}/${REACTOR_SPEC.maxBars}`, rBox.x + 8, rBox.y + 6, PALETTE.reactorGreen, false);
    for (let i = 0; i < REACTOR_SPEC.maxBars; i += 1) {
      const bx = rBox.x + 8 + i * 16;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(bx, rBox.y + 15, 14, 7);
      ctx.fillStyle = i < state.player.reactorTotal ? PALETTE.reactorGreen : '#1a2720';
      ctx.fillRect(bx + 1, rBox.y + 16, 12, 5);
    }
    const rCost = REACTOR_SPEC.costForNextBar(state.player.reactorTotal);
    const canBuyReactor = !inCombat && rCost !== null && state.scrap >= rCost;
    drawBtn(ctx, layout.reactorButton, {
      fill: '#1f4d36',
      topEdge: PALETTE.reactorGreen,
      hovered: canBuyReactor && opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.reactorButton),
      disabled: !canBuyReactor,
      shadowPx: 2,
      outlinePx: 1,
    });
    drawCentered(
      ctx,
      rCost !== null ? `+1 PWR (${rCost} SCR)` : 'REACTOR MAX',
      layout.reactorButton,
      canBuyReactor ? PALETTE.textPrimary : PALETTE.textMuted,
      false,
    );

    drawPixelText(ctx, 'ACTIVE SYSTEMS (USES REACTOR)', p.x + 12, p.y + 76, PALETTE.textMuted, false);
    drawPixelText(ctx, 'SUBSYSTEMS (PASSIVE)', p.x + 372, p.y + 76, PALETTE.textMuted, false);

    for (const entry of layout.systemButtons) {
      const sys = state.player.systems.find((s) => s.id === entry.systemId);
      if (!sys) continue;
      const spec = SYSTEM_PARITY_TABLE[entry.systemId];
      const cost = sys.level < spec.maxPower ? (spec.stepUpgradeCosts[sys.level - 1] ?? null) : null;
      const canBuy = !inCombat && cost !== null && state.scrap >= cost;
      const hovered = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, entry.rect);
      drawBtn(ctx, entry.rect, {
        fill: canBuy ? '#203242' : '#18202c',
        topEdge: canBuy ? (entry.isSubsystem ? PALETTE.shieldCyan : PALETTE.reactorGreen) : PALETTE.ironMid,
        hovered: canBuy && hovered,
        disabled: !canBuy,
        shadowPx: 1,
        outlinePx: 1,
      });
      if (hasMicro) {
        drawSprite1x(ctx, 'icons_hud_micro', entry.rect.x + 9, entry.rect.y + Math.floor(entry.rect.h / 2), {
          frame: SYSTEM_ICON_INDEX[entry.systemId],
        });
      }
      const nameX = entry.rect.x + 18;
      const compact = entry.rect.w < 160;
      drawPixelText(
        ctx,
        (compact ? spec.shortCode : spec.label.toUpperCase()),
        nameX,
        entry.rect.y + 4,
        PALETTE.textPrimary,
        false,
      );
      const pipStartX = nameX;
      const pipY = entry.rect.y + entry.rect.h - 8;
      const pipW = compact ? 7 : 11;
      for (let k = 0; k < spec.maxPower; k += 1) {
        ctx.fillStyle = PALETTE.ink;
        ctx.fillRect(pipStartX + k * (pipW + 1), pipY, pipW, 4);
        ctx.fillStyle = k < sys.level ? (entry.isSubsystem ? PALETTE.shieldCyan : PALETTE.reactorGreen) : '#19222d';
        ctx.fillRect(pipStartX + k * (pipW + 1) + 1, pipY + 1, pipW - 2, 2);
      }
      const priceStr = cost !== null ? `L${sys.level}->${sys.level + 1}: ${cost}` : 'MAX';
      drawPixelText(
        ctx,
        priceStr,
        entry.rect.x + entry.rect.w - measurePixelText(priceStr) - 6,
        entry.rect.y + Math.floor((entry.rect.h - 5) / 2),
        cost === null ? PALETTE.textMuted : canBuy ? PALETTE.autoFireGold : '#7c6b45',
        false,
      );
    }
  } else if (activeTab === 'gear') {
    const bp = getHullBlueprint(state.player.blueprintId);
    // Left column: Mounted weapons + Cargo weapons
    drawPixelText(ctx, `MOUNTED WEAPONS (${state.player.weapons.length}/${bp.weaponSlots})`, p.x + 12, p.y + 48, PALETTE.batteryAmber, false);
    for (let i = 0; i < bp.weaponSlots; i += 1) {
      const slot = state.player.weapons[i];
      const ry = p.y + 57 + i * 22;
      drawPanel(ctx, { x: p.x + 12, y: ry, w: 262, h: 19 }, '#121925', slot ? PALETTE.batteryAmber : PALETTE.ironMid, PALETTE.ink);
      if (slot) {
        const wbp = getWeaponBlueprint(slot.blueprintId);
        drawPixelText(ctx, `[${i + 1}] ${wbp.displayName.toUpperCase()}`, p.x + 18, ry + 4, PALETTE.textPrimary, false);
        const stat = `P${wbp.power}  DMG ${wbp.shots}X${wbp.hullDamage}  CD ${wbp.cooldownSec}S`;
        drawPixelText(ctx, stat, p.x + 18, ry + 11, PALETTE.autoFireGold, false);
        drawPixelText(ctx, slot.powered ? 'ON' : 'OFF', p.x + 254, ry + 7, slot.powered ? PALETTE.reactorGreen : PALETTE.textMuted, false);
      } else {
        drawPixelText(ctx, `[${i + 1}] EMPTY HARDPOINT`, p.x + 18, ry + 7, PALETTE.textMuted, false);
      }
    }

    drawPixelText(ctx, `WEAPON CARGO (${state.cargoWeaponIds.length})`, p.x + 12, p.y + 151, PALETTE.textMuted, false);
    if (state.cargoWeaponIds.length === 0) {
      drawPixelText(ctx, 'NO UNMOUNTED WEAPONS IN CARGO HOLD.', p.x + 14, p.y + 165, '#6d7c94', false);
    } else {
      layout.cargoWeaponButtons.forEach((btn) => {
        const wbp = getWeaponBlueprint(state.cargoWeaponIds[btn.cargoIndex]!);
        drawPixelText(ctx, wbp.displayName.toUpperCase().slice(0, 26), p.x + 14, btn.rect.y + 5, PALETTE.textPrimary, false);
        const canEquip = !inCombat;
        drawBtn(ctx, btn.rect, {
          fill: '#23473c',
          topEdge: PALETTE.reactorGreen,
          hovered: canEquip && opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, btn.rect),
          disabled: !canEquip,
          shadowPx: 1,
          outlinePx: 1,
        });
        const lbl = state.player.weapons.length < bp.weaponSlots ? 'MOUNT' : 'SWAP LAST';
        drawCentered(ctx, lbl, btn.rect, canEquip ? PALETTE.textPrimary : PALETTE.textMuted, false);
      });
    }

    // Right column: Drones + Drone Cargo + Augments
    drawPixelText(ctx, `EQUIPPED DRONES (${state.player.drones.length}/${bp.droneSlots})`, p.x + 286, p.y + 48, PALETTE.shieldCyan, false);
    for (let i = 0; i < Math.max(1, bp.droneSlots); i += 1) {
      const slot = state.player.drones[i];
      const ry = p.y + 57 + i * 21;
      if (i >= bp.droneSlots) {
        drawPixelText(ctx, 'NO DRONE HARDPOINTS ON THIS HULL.', p.x + 288, ry + 6, '#6d7c94', false);
        break;
      }
      drawPanel(ctx, { x: p.x + 286, y: ry, w: 258, h: 18 }, '#121925', slot ? PALETTE.shieldCyan : PALETTE.ironMid, PALETTE.ink);
      if (slot) {
        const dbp = getDroneBlueprint(slot.blueprintId);
        drawPixelText(ctx, `${dbp.displayName.toUpperCase()}  (P${dbp.power})`, p.x + 292, ry + 6, PALETTE.textPrimary, false);
      } else {
        drawPixelText(ctx, `BAY ${i + 1}: EMPTY`, p.x + 292, ry + 6, PALETTE.textMuted, false);
      }
    }

    drawPixelText(ctx, `DRONE CARGO (${state.cargoDroneIds.length})`, p.x + 286, p.y + 122, PALETTE.textMuted, false);
    if (state.cargoDroneIds.length === 0) {
      drawPixelText(ctx, 'NO SPARE DRONE SCHEMATICS IN CARGO.', p.x + 288, p.y + 135, '#6d7c94', false);
    } else {
      layout.cargoDroneButtons.forEach((btn) => {
        const dbp = getDroneBlueprint(state.cargoDroneIds[btn.cargoIndex]!);
        drawPixelText(ctx, dbp.displayName.toUpperCase().slice(0, 24), p.x + 288, btn.rect.y + 4, PALETTE.textPrimary, false);
        const canEquip = !inCombat && bp.droneSlots > 0;
        drawBtn(ctx, btn.rect, {
          fill: '#1e3e4d',
          topEdge: PALETTE.shieldCyan,
          hovered: canEquip && opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, btn.rect),
          disabled: !canEquip,
          shadowPx: 1,
          outlinePx: 1,
        });
        drawCentered(ctx, 'EQUIP', btn.rect, canEquip ? PALETTE.textPrimary : PALETTE.textMuted, false);
      });
    }

    drawPixelText(ctx, `INSTALLED AUGMENTS (${state.installedAugmentIds.length}/3)`, p.x + 286, p.y + 188, PALETTE.textBlueOption, false);
    if (state.installedAugmentIds.length === 0) {
      drawPixelText(ctx, 'NONE INSTALLED (ACQUIRE AT STORES OR EVENTS).', p.x + 288, p.y + 200, '#6d7c94', false);
    } else {
      state.installedAugmentIds.slice(0, 3).forEach((augId, i) => {
        const aug = getAugmentSpec(augId);
        const ay = p.y + 198 + i * 15;
        drawPixelText(ctx, `[${aug.shortCode}] ${aug.displayName.toUpperCase()}`, p.x + 288, ay, PALETTE.textPrimary, false);
        drawPixelText(ctx, aug.summary.slice(0, 56), p.x + 288, ay + 7, PALETTE.textMuted, false);
      });
    }
  } else {
    // Crew Roster tab (2x4 grid)
    const crewList = getAllOwnedPlayerCrew(state);
    drawPixelText(ctx, `ACTIVE CREW ROSTER (${crewList.length}/8)  -  MAN STATIONS TO EARN RANK BONUSES`, p.x + 12, p.y + 48, PALETTE.textMuted, false);
    crewList.slice(0, 8).forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const card: PixelRect = { x: p.x + 12 + col * 268, y: p.y + 59 + row * 45, w: 262, h: 41 };
      const spec = SPECIES_SPECS[c.species];
      drawPanel(ctx, card, '#121925', spec.accentColor, PALETTE.ink);
      const pKey = `portrait_${c.species}`;
      if (hasSprite(pKey)) {
        drawSprite1x(ctx, pKey, card.x + 6, card.y + 6, { frame: 0, useAnchor: false });
      }
      drawPixelText(ctx, `${c.callsign.toUpperCase()} // ${spec.displayName.toUpperCase()}`, card.x + 26, card.y + 6, spec.accentColor, false);
      const hpStr = `${Math.ceil(c.hp)}/${c.maxHp} HP`;
      drawPixelText(ctx, hpStr, card.x + card.w - measurePixelText(hpStr) - 7, card.y + 6, PALETTE.hullGood, false);
      drawPixelText(ctx, `STATUS: ${c.action.replace(/_/g, ' ').toUpperCase()}`, card.x + 26, card.y + 14, PALETTE.textMuted, false);

      CREW_SKILL_SHORT.forEach(([skillId, tag], si) => {
        const sx = card.x + 8 + si * 41;
        const sy = card.y + 27;
        const rank = getSkillRank(c, skillId);
        drawPixelText(ctx, tag, sx, sy, rank > 0 ? PALETTE.autoFireGold : '#7c8ba3', false);
        for (let pip = 0; pip < 2; pip += 1) {
          ctx.fillStyle = PALETTE.ink;
          ctx.fillRect(sx + 14 + pip * 6, sy, 5, 5);
          ctx.fillStyle = pip < rank ? (rank === 2 ? PALETTE.reactorGreen : PALETTE.autoFireGold) : '#1d2633';
          ctx.fillRect(sx + 15 + pip * 6, sy + 1, 3, 3);
        }
      });
    });
  }

  ctx.restore();
}

/** 5. Always-available 1-screen Quick Controls / `[?] HELP` reference sheet (auto-pauses combat). */
export function drawQuickControlsModal(
  ctx: CanvasRenderingContext2D,
  opts: {
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerInside: boolean;
    readonly autoPauseOnEnemy: boolean;
    readonly tutorialEnabled: boolean;
    readonly pausedNotice: boolean;
    readonly modalOffsetY: number;
    readonly modalRevealT: number;
  },
): void {
  const layout = getHelpModalLayout();
  const p = layout.panel;

  ctx.fillStyle = `rgba(3, 6, 12, ${(0.76 * opts.modalRevealT).toFixed(2)})`;
  ctx.fillRect(0, 0, DISPLAY_CONTRACT.logicalWidth, DISPLAY_CONTRACT.logicalHeight);

  ctx.save();
  ctx.globalAlpha = Math.max(0.2, opts.modalRevealT);
  ctx.translate(0, opts.modalOffsetY);

  drawPanel(ctx, p, '#141c28', PALETTE.shieldCyan, PALETTE.ink);
  ctx.fillStyle = '#1b2b3d';
  ctx.fillRect(p.x + 3, p.y + 3, p.w - 6, 20);
  drawPixelText(ctx, 'IRON VECTOR // QUICK CONTROLS & COMMAND SHEET', p.x + 12, p.y + 10, PALETTE.textBlueOption);
  if (opts.pausedNotice) {
    drawPixelText(ctx, 'COMBAT PAUSED', p.x + p.w - 134, p.y + 10, PALETTE.hullWarn, false);
  }
  const hoverClose = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.closeButton);
  drawBtn(ctx, layout.closeButton, { fill: PALETTE.ironMid, topEdge: PALETTE.ironHighlight, hovered: hoverClose, shadowPx: 1, outlinePx: 1 });
  drawCentered(ctx, 'CLOSE [ESC]', layout.closeButton, PALETTE.textPrimary, false);

  const sections: readonly {
    readonly title: string;
    readonly color: string;
    readonly x: number;
    readonly y: number;
    readonly rows: readonly (readonly [string, string])[];
  }[] = [
    {
      title: 'REACTOR & ACTIVE SYSTEMS',
      color: PALETTE.reactorGreen,
      x: p.x + 14,
      y: p.y + 32,
      rows: [
        ['L-CLICK SYS', 'ADD +1 REACTOR POWER BAR'],
        ['R-CLICK SYS', 'PULL -1 REACTOR POWER BAR'],
        ['[C]', 'ACTIVATE CLOAKING (+60% EVADE)'],
        ['[T] / [G]', 'TELEPORT SEND / RECALL BOARDERS'],
        ['[K]', 'LAUNCH HACKING POD / PULSE ROOM'],
        ['[N]', 'MIND CONTROL FOE (OR CLEANSE ALLY)'],
        ['[B]', 'TRIGGER BACKUP BATTERY SURGE'],
        ['[L]', 'PRISM CREW STASIS ROOM LOCKDOWN'],
      ],
    },
    {
      title: 'WEAPONS & DRONES',
      color: PALETTE.batteryAmber,
      x: p.x + 292,
      y: p.y + 32,
      rows: [
        ['[1-4] / LMB', 'ARM WEAPON SLOT (POWERS IF OFF)'],
        ['CLICK ENEMY', 'LOCK TARGET (DRAG FOR BEAMS)'],
        ['R-CLICK WPN', 'DEPOWER WEAPON / CANCEL AIM'],
        ['CTRL+CLICK', 'TOGGLE PER-WEAPON AUTO-FIRE'],
        ['SHIFT+CLICK', 'CYCLE VOLLEY-SYNC LINK GROUP'],
        ['[V]', 'TOGGLE GLOBAL AUTO-FIRE'],
        ['[5-7] / LMB', 'TOGGLE / DEPLOY DRONE SLOTS'],
        ['TIP', 'SYNC LASERS TO BREAK SHIELDS!'],
      ],
    },
    {
      title: 'CREW & ATMOSPHERE',
      color: '#4fd1a5',
      x: p.x + 14,
      y: p.y + 146,
      rows: [
        ['CLICK CREW', 'SELECT CREW (SHIFT: MULTI-SELECT)'],
        ['CLICK / RMB', 'SEND SELECTED CREW TO ROOM'],
        ['DRAG CREW', 'DRAG DIRECTLY INTO TARGET ROOM'],
        ['[ENTER]', 'SAVE CURRENT BATTLE STATIONS'],
        ['[R]', 'RECALL CREW TO SAVED STATIONS'],
        ['CLICK DOOR', 'TOGGLE INTERIOR DOOR / AIRLOCK'],
        ['[Z] / SHF+Z', 'OPEN INTERIOR / +VENT AIRLOCKS'],
        ['[X]', 'CLOSE & SEAL ALL SHIP DOORS'],
      ],
    },
    {
      title: 'NAVIGATION, AUDIO & DEBUG',
      color: PALETTE.textBlueOption,
      x: p.x + 292,
      y: p.y + 146,
      rows: [
        ['[SPACE]', 'PAUSE / RESUME (ISSUE ORDERS!)'],
        ['[ ] OR -/+', 'SIM SPEED: 0.5X / 1X / 2X'],
        ['[J]', 'OPEN / CLOSE SECTOR JUMP MAP'],
        ['[U]', 'OPEN SHIP UPGRADES, GEAR & CREW'],
        ['[M]', 'MUTE / UNMUTE ALL AUDIO'],
        ['[SHIFT+M]', 'MUTE / UNMUTE MUSIC ONLY'],
        ['[?] / [F1]', 'TOGGLE THIS QUICK CONTROLS SHEET'],
        ['[ESC] / [F9]', 'CLOSE MODAL / PLAYTEST DRAWER'],
      ],
    },
  ];

  for (const sec of sections) {
    drawPanel(ctx, { x: sec.x, y: sec.y, w: 262, h: 106 }, '#101722', sec.color, PALETTE.ink);
    drawPixelText(ctx, sec.title, sec.x + 8, sec.y + 7, sec.color, false);
    ctx.fillStyle = '#223144';
    ctx.fillRect(sec.x + 7, sec.y + 14, 248, 1);
    sec.rows.forEach(([key, desc], i) => {
      const ry = sec.y + 19 + i * 10;
      drawPixelText(ctx, key, sec.x + 8, ry, PALETTE.autoFireGold, false);
      drawPixelText(ctx, desc, sec.x + 64, ry, PALETTE.textPrimary, false);
    });
  }

  // Calm onboarding preference toggles
  const hoverAuto = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.autoPauseToggleButton);
  drawBtn(ctx, layout.autoPauseToggleButton, {
    fill: opts.autoPauseOnEnemy ? '#1d4939' : '#212836',
    topEdge: opts.autoPauseOnEnemy ? PALETTE.reactorGreen : PALETTE.ironLight,
    hovered: hoverAuto,
    shadowPx: 2,
    outlinePx: 1,
  });
  drawCentered(
    ctx,
    `AUTO-PAUSE ON ENEMY: ${opts.autoPauseOnEnemy ? 'ON' : 'OFF'}`,
    layout.autoPauseToggleButton,
    opts.autoPauseOnEnemy ? PALETTE.reactorGreen : PALETTE.textMuted,
    false,
  );

  const hoverTut = opts.pointerInside && pointInRect(opts.pointerX, opts.pointerY, layout.tutorialToggleButton);
  drawBtn(ctx, layout.tutorialToggleButton, {
    fill: opts.tutorialEnabled ? '#1a384a' : '#212836',
    topEdge: opts.tutorialEnabled ? PALETTE.shieldCyan : PALETTE.ironLight,
    hovered: hoverTut,
    shadowPx: 2,
    outlinePx: 1,
  });
  drawCentered(
    ctx,
    `GUIDED TUTORIAL: ${opts.tutorialEnabled ? 'ON' : 'OFF'}`,
    layout.tutorialToggleButton,
    opts.tutorialEnabled ? PALETTE.textBlueOption : PALETTE.textMuted,
    false,
  );

  const tip = 'HOVER ANY HUD ICON FOR LIVE DETAILS';
  drawPixelText(ctx, tip, p.x + p.w - measurePixelText(tip) - 14, p.y + p.h - 21, PALETTE.textMuted, false);

  ctx.restore();
}

/** 6A. Crisp `1x` horizontal pixel star-streak lines during Hyperdrive spool / warp / arrive. */
export function drawWarpStreaksOverlay(ctx: CanvasRenderingContext2D, tr: TransitionRenderState): void {
  if (tr.warpStreakIntensity <= 0.01) return;
  const W = DISPLAY_CONTRACT.logicalWidth;
  const H = DISPLAY_CONTRACT.logicalHeight;
  const intensity = tr.warpStreakIntensity;
  const count = Math.round(28 + intensity * 64);
  const t = tr.visualTimeSec;

  for (let i = 0; i < count; i += 1) {
    const h1 = hashU32(4111 + i * 73);
    const h2 = hashU32(9203 + i * 131);
    const y = (h1 % (H - 8)) + 4;
    const speed = 180 + (h2 % 460) * (0.4 + intensity * 1.4);
    const len = Math.max(4, Math.round((8 + (h1 % 62)) * intensity * intensity + 4 * intensity));
    const headX = W - (Math.floor(t * speed + (h2 % W)) % (W + len));
    const thickness = i % 9 === 0 && intensity > 0.55 ? 2 : 1;
    const color =
      i % 7 === 0
        ? '#ffe7b3'
        : i % 3 === 0
          ? '#6ee2ff'
          : i % 2 === 0
            ? '#d9f2ff'
            : '#5c8cb8';
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(headX), y, len, thickness);
    if (intensity > 0.45 && len >= 18) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(headX), y, 4, thickness);
    }
  }
}

/** 6B. Extra stepped cyan/amber hyperdrive engine warmup & acceleration flare behind exact player aft nozzles. */
export function drawHyperdriveEngineFlare(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  tr: TransitionRenderState,
  nozzleOffsets?: readonly (readonly [number, number])[],
): void {
  if (tr.playerThrusterBoost <= 0.02) return;
  const bp = getHullBlueprint(state.player.blueprintId);
  const deckW = bp.gridCols * DISPLAY_CONTRACT.deckTilePx;
  const deckH = bp.gridRows * DISPLAY_CONTRACT.deckTilePx;
  const hullCx = state.player.originX + tr.playerOffsetX + Math.floor(deckW / 2);
  const hullCy = state.player.originY + Math.floor(deckH / 2);
  const boost = tr.playerThrusterBoost;
  const stepPulse = Math.floor(tr.visualTimeSec * 18) % 3;
  const baseLen = Math.round((20 + boost * 94 + stepPulse * 8) * (tr.jumpPhase === 'arrive' ? 0.48 : 1));
  const nozzles = nozzleOffsets ?? [[-(Math.floor(deckW / 2) + 8), 0]];

  for (let i = 0; i < nozzles.length; i += 1) {
    const [ndx, ndy] = nozzles[i]!;
    const aftX = hullCx + ndx;
    const ny = hullCy + ndy;
    const len = ndy === 0 ? baseLen + 14 : baseLen;
    // Soft stepped halo border
    ctx.fillStyle = 'rgba(73, 198, 242, 0.32)';
    ctx.fillRect(aftX - len - 8, ny - 4, len + 8, 9);
    // Outer cyan hyperdrive plasma lance
    ctx.fillStyle = tr.jumpPhase === 'spool' ? '#3eb6e8' : '#7ae8ff';
    ctx.fillRect(aftX - len, ny - 3, len, 7);
    // Warm amber ignition sheath during spool & braking
    ctx.fillStyle = tr.jumpPhase === 'warp' ? '#d4f7ff' : '#ffbe4f';
    ctx.fillRect(aftX - Math.round(len * 0.62), ny - 2, Math.round(len * 0.62), 5);
    // White-hot stepped core spike
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(aftX - Math.round(len * 0.34), ny - 1, Math.round(len * 0.34), 3);
    // Spool condensation pulse rings
    if (tr.jumpPhase === 'spool') {
      const ringR = Math.max(2, Math.round((1 - (tr.visualTimeSec * 4.2) % 1) * 14));
      ctx.fillStyle = '#92ecff';
      ctx.fillRect(aftX - ringR, ny - ringR, 1, ringR * 2);
      ctx.fillRect(aftX + 2, ny - Math.floor(ringR / 2), 2, ringR);
    }
  }
}

/** 6C. Slow-motion pixel-stepped enemy hull breakup & drifting metallic debris (`1.20s`). */
export function drawHullBreakupOverlay(
  ctx: CanvasRenderingContext2D,
  breakup: { readonly snapshot: HullBreakupSnapshot; readonly progress: number },
): void {
  const { snapshot, progress } = breakup;
  const deckW = snapshot.gridCols * DISPLAY_CONTRACT.deckTilePx;
  const deckH = snapshot.gridRows * DISPLAY_CONTRACT.deckTilePx;
  const cx = snapshot.originX + Math.floor(deckW / 2);
  const cy = snapshot.originY + Math.floor(deckH / 2);
  const ease = 1 - Math.pow(1 - progress, 2);
  const alpha = progress > 0.72 ? Math.max(0, Math.round(((1 - progress) / 0.28) * 5) / 5) : 1;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Fragmented chunky pixel armor hulls drifting slowly outward along radial vectors
  const chunkCount = snapshot.isBoss ? 12 : 8;
  const armorColors = ['#665359', '#4c3e45', '#876469', '#383038', '#a07268'] as const;
  for (let i = 0; i < chunkCount; i += 1) {
    const h = hashU32(snapshot.seed + i * 271);
    const angle = (i / chunkCount) * Math.PI * 2 + ((h % 40) - 20) * 0.015;
    const dist = (8 + (h % 36)) * ease;
    const baseOffX = ((i % 3) - 1) * Math.floor(deckW * 0.22);
    const baseOffY = (Math.floor(i / 3) - 1) * Math.floor(deckH * 0.2);
    const px = Math.round(cx + baseOffX + Math.cos(angle) * dist);
    const py = Math.round(cy + baseOffY + Math.sin(angle) * dist);
    const cw = 12 + (h % 16);
    const ch = 8 + ((h >>> 5) % 12);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(px - Math.floor(cw / 2) - 1, py - Math.floor(ch / 2) - 1, cw + 2, ch + 2);
    ctx.fillStyle = armorColors[i % armorColors.length]!;
    ctx.fillRect(px - Math.floor(cw / 2), py - Math.floor(ch / 2), cw, ch);
    ctx.fillStyle = '#c89b8d';
    ctx.fillRect(px - Math.floor(cw / 2), py - Math.floor(ch / 2), cw, 2);
    // Glowing fractured edge
    ctx.fillStyle = progress < 0.65 ? '#ff9b3d' : '#7a3b28';
    ctx.fillRect(px + Math.floor(cw / 2) - 2, py - Math.floor(ch / 2) + 1, 2, ch - 2);
  }

  // Drifting pixel sparks & debris flecks
  const sparkCount = snapshot.isBoss ? 44 : 28;
  for (let i = 0; i < sparkCount; i += 1) {
    const h = hashU32(snapshot.seed + 7001 + i * 193);
    const angle = ((h % 360) * Math.PI) / 180;
    const speed = 22 + ((h >>> 9) % 72);
    const sx = Math.round(cx + Math.cos(angle) * speed * ease);
    const sy = Math.round(cy + Math.sin(angle) * speed * ease);
    const sz = i % 5 === 0 ? 3 : i % 2 === 0 ? 2 : 1;
    ctx.fillStyle = i % 4 === 0 ? '#fff2b2' : i % 3 === 0 ? PALETTE.fireOrange : i % 2 === 0 ? '#d94545' : '#96a2b5';
    ctx.fillRect(sx, sy, sz, sz);
  }

  // Three staggered crisp stepped expanding thermal shock rings / burst puffs
  const burstWindows: readonly (readonly [number, number, number, number])[] = [
    [0.0, 0.55, -12, -6],
    [0.18, 0.78, 16, 8],
    [0.36, 0.96, -2, 2],
  ];
  for (let b = 0; b < burstWindows.length; b += 1) {
    const [start, end, ox, oy] = burstWindows[b]!;
    if (progress < start || progress > end) continue;
    const bt = (progress - start) / (end - start);
    const bx = cx + ox;
    const by = cy + oy;
    const rad = Math.round(6 + bt * (snapshot.isBoss ? 52 : 34));
    ctx.fillStyle = bt < 0.35 ? '#fff7cf' : bt < 0.7 ? '#ff9d3b' : '#b83c2a';
    for (let a = 0; a < 360; a += 6) {
      const ar = (a * Math.PI) / 180;
      ctx.fillRect(Math.round(bx + Math.cos(ar) * rad), Math.round(by + Math.sin(ar) * rad), 2, 2);
    }
    if (bt < 0.55) {
      const coreR = Math.max(2, Math.round((1 - bt / 0.55) * 14));
      ctx.fillStyle = bt < 0.25 ? '#ffffff' : '#ffd257';
      ctx.fillRect(bx - coreR, by - coreR, coreR * 2, coreR * 2);
    }
  }

  ctx.restore();
}

/** 6D. Stepped dark deep-space crossfade veil used between screens and mid-jump breath. */
export function drawBlackoutVeil(ctx: CanvasRenderingContext2D, alpha: number): void {
  if (alpha <= 0.01) return;
  ctx.fillStyle = `rgba(5, 8, 15, ${Math.min(1, alpha).toFixed(2)})`;
  ctx.fillRect(0, 0, DISPLAY_CONTRACT.logicalWidth, DISPLAY_CONTRACT.logicalHeight);
}
