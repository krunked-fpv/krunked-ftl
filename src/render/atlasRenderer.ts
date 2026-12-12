/**
 * IRON VECTOR (`krunked-ftl`) — Stateless Locked `640x360` (`hiScale = 1`) Atlas Renderer.
 *
 * Enforces:
 * - Zero procedural stick-figure crew or boxy placeholder consoles (strict `hasSprite` / `drawSprite1x`).
 * - Manifest `facing` contract: right-facing sprites flip horizontally for left-facing hostiles
 *   (`wpn_boss_artillery` is already `facing: "left"` and never double-flips).
 * - Clean room-to-hull framing via `source-atop` interior armor matting (preserves outer wings,
 *   thrusters, and 2px `#000` ink outline while hiding baked illustrative interior rooms).
 * - Subtle `1px` recessed dark mounting border around every `console_stations` tile.
 * - Sharp `0px-2px` pixel-beveled gunmetal/iron chrome, thick `2px #000` outlines, and hard
 *   `0 3px 0 #000` drop shadows on interactive HUD/modal buttons.
 * - Zero browser-antialiased `fillText` / `strokeText`, zero SVG, `imageSmoothingEnabled = false`.
 */

import { IDLE_TRANSITION_RENDER_STATE, type TransitionRenderState } from '../app/transitions';
import type { TutorialViewState } from '../app/tutorial';
import { DEFAULT_VIDEO_SETTINGS, type VideoSettings } from '../app/videoSettings';
import { drawSprite1x, getSprite, hasSprite } from '../assets/atlasLoader';
import {
  ACTIVE_SYSTEM_TIMINGS,
  CLASSIC_HUD_LAYOUT,
  CONSUMABLE_PRICES,
  CREW_SKILL_XP_THRESHOLDS,
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  PALETTE,
  POWER_JUGGLING_INVARIANTS,
  REACTOR_SPEC,
  SIM_CLOCK,
  SPECIES_SPECS,
  SYSTEM_IDS,
  SYSTEM_PARITY_TABLE,
  computeViewportShipShifts,
  interpolateCoord,
  type CrewActionState,
  type CrewSkillId,
  type FpsCapOption,
  type HudLayoutSpec,
  type PixelRect,
  type Point2,
  type ProjectileEntityState,
  type RoomBlueprint,
  type ShipRenderSnapshot,
  type ShipSide,
  type SpeciesId,
  type SystemId,
  type ViewportShipShifts,
  type WeaponSlotState,
} from '../contracts';
import { CREW_SHEET_LAYOUT } from '../contracts/spriteSlots';
import {
  FLAGSHIP_BAY_SHORT_LABEL,
  PLAYER_HULL_POOL,
  SECTOR_MAP_BOUNDS,
  canPlayerOpenJumpMap,
  getAugmentSpec,
  getDoorAnchorPx,
  getDroneBlueprint,
  getEffectiveDoorLevel,
  getEffectiveSystemPower,
  getFlagshipBayForRoomId,
  getFlagshipPhaseFromBlueprintId,
  getHardpointMountPx,
  getHardpointMuzzlePx,
  getHullBlueprint,
  getOperationalCap,
  getPlayerHullMeta,
  getPreviewNextJumpHazard,
  getRoomCenterPx,
  getRoomRectPx,
  getWeaponBlueprint,
  hasLongRangeScanner,
  hasUsableFuelStore,
  isBeaconIntelVisible,
  isFlagshipBlueprintId,
  isNebulaHazard,
  segmentIntersectsRectClosed,
  type ActiveDroneEntity,
  type HackingLinkState,
  type SimState,
  type VisualEffectState,
} from '../sim';
import type { AudioHudState } from '../audio/gameAudio';
import { channelPercent, isChannelMuted, type AudioChannel } from '../audio/settings';
import {
  getActiveSystemColumnRects,
  getAirlockControlRects,
  getAllOwnedPlayerCrew,
  getAudioControlChips,
  getBatteryButtonRect,
  getCrewCardRects,
  getCrewStationButtonRects,
  getDefeatModalRects,
  getDroneTrayRects,
  getEventModalLayout,
  getFpsCapChipRect,
  getHangarHeaderExtras,
  getHangarScreenLayout,
  getJumpButtonRect,
  getPlaytestDrawerLayout,
  getPrismLockdownBannerRect,
  getRunVictoryLayout,
  getSectorMapModalRects,
  getSectorTreeModalLayout,
  getSpeedChipRects,
  getStoreModalLayout,
  getSubsystemColumnRects,
  getSurrenderModalLayout,
  getTopBarHelpButtonRect,
  getTopBarSettingsButtonRect,
  getTopBarShipButtonRect,
  getVictoryModalRects,
  getWeaponTrayRects,
  hitTestSectorTreeNode,
  pointInRect,
  type ShipUpgradeTabId,
} from './hitTest';
import {
  drawBeaconBriefingCard,
  drawBlackoutVeil,
  drawHullBreakupOverlay,
  drawHyperdriveEngineFlare,
  drawPerfCornerBadge,
  drawQuickControlsModal,
  drawSettingsModal,
  drawShipUpgradeModal,
  drawTitleScreen,
  drawTutorialOverlay,
  drawWarpStreaksOverlay,
} from './overlays';
import { drawHoverTooltip, type HoverTooltipSpec } from './tooltips';
import {
  drawActiveBeamHoney,
  drawBossSurgeTelegraphBars,
  drawDoorLockFramePulse,
  drawFlagshipShearedWingSparks,
  drawFlagshipSuperShieldLattice,
  drawImpactBurstHoney,
  drawLingeringBeamScorches,
  drawLowO2AndAirflow,
  drawProjectileTracer,
  drawRoomFloorLighting,
  drawShieldHexImpactRipple,
  drawSpaceParallaxAndHazardRim,
  drawThrusterFlicker,
  drawVolleySyncConnectors,
  drawWeaponMuzzleAndReadyPulse,
  type AirflowDoorHint,
} from './honeyVfx';
import { drawPixelText, drawPixelTextOutlined, measurePixelText, truncatePixelText } from './pixelFont';

const CREW_SKILL_ORDER: readonly CrewSkillId[] = ['piloting', 'engines', 'shields', 'weapons', 'repair', 'combat'];

export interface RenderUiOverlayState {
  readonly pointerX: number;
  readonly pointerY: number;
  readonly pointerInside: boolean;
  readonly hoveredEnemyRoomId: number | null;
  readonly hoveredPlayerRoomId: number | null;
  readonly hoveredDoorId: number | null;
  readonly draggingCrewIds: readonly string[];
  readonly beamDragStart: Point2 | null;
  readonly renderFps: number;
  readonly simHz: number;
  readonly fpsCap: FpsCapOption;
  readonly inputMode: 'mouse' | 'gamepad';
  readonly audio: AudioHudState;
  readonly visualTimeSec?: number;
  readonly transition?: TransitionRenderState;
  readonly tutorial?: TutorialViewState | null;
  readonly hoverTooltip?: HoverTooltipSpec | null;
  readonly helpOpen?: boolean;
  readonly settingsOpen?: boolean;
  readonly briefingVisible?: boolean;
  readonly tutorialEnabled?: boolean;
  readonly autoPauseOnEnemy?: boolean;
  readonly shipUpgradeTab?: ShipUpgradeTabId;
  readonly layout?: HudLayoutSpec;
  readonly video?: VideoSettings;
  readonly scaleLabel?: string;
  readonly isFullscreen?: boolean;
  readonly fullscreenSupported?: boolean;
}

export interface InterpolatedPointSample {
  readonly rawX: number;
  readonly rawY: number;
  readonly x: number;
  readonly y: number;
}

export interface InterpolatedRenderFrameSample {
  readonly tick: number;
  readonly alpha: number;
  readonly screenShake: InterpolatedPointSample;
  readonly hullRecoil: Readonly<Record<ShipSide, { readonly rawX: number; readonly x: number }>>;
  readonly projectiles: readonly (InterpolatedPointSample & {
    readonly id: number;
    readonly family: string;
    readonly cosmeticOnly: boolean;
  })[];
  readonly beams: readonly {
    readonly id: number;
    readonly progress: number;
    readonly tipRawX: number;
    readonly tipRawY: number;
    readonly tipX: number;
    readonly tipY: number;
  }[];
  readonly drones: readonly (InterpolatedPointSample & {
    readonly id: number;
    readonly kind: ActiveDroneEntity['kind'];
    readonly angleRad: number;
  })[];
  readonly hackingPods: readonly (InterpolatedPointSample & {
    readonly side: ShipSide;
    readonly phase: HackingLinkState['phase'];
  })[];
  readonly crew: readonly (InterpolatedPointSample & {
    readonly id: string;
    readonly side: ShipSide;
    readonly action: CrewActionState;
  })[];
  readonly effects: readonly {
    readonly id: number;
    readonly kind: VisualEffectState['kind'];
    readonly rawX: number;
    readonly rawY: number;
    readonly screenX: number;
    readonly screenY: number;
    readonly w: number;
    readonly h: number;
    readonly ageSec: number;
    readonly textAlpha: number;
    readonly outlineAlpha: number;
  }[];
}

/**
 * Quantizes continuous interpolated world positions strictly onto the locked
 * native `640x360` (`hiScale = 1`) integer pixel grid so zero mixels or
 * antialiased sprite edges are produced. Fast actors (`>= 4 px` per `60 Hz` tick)
 * advance on every quarter-tick render frame in integer FBO pixels, while slower
 * actors transition across each `k + 0.5` pixel boundary on the exact sub-tick
 * render frame where interpolation crosses it instead of stalling on `60 Hz` edges.
 */
export function quantizeToGrid(value: number): number {
  return Math.round(value) || 0;
}

export function interpolateAngleRad(prev: number, curr: number, alpha: number): number {
  const clamped = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const tau = Math.PI * 2;
  let delta = (curr - prev) % tau;
  if (delta > Math.PI) delta -= tau;
  if (delta < -Math.PI) delta += tau;
  return prev + delta * clamped;
}

function formatFpsCapShort(cap: FpsCapOption): string {
  return cap === 'uncapped' ? 'MAX' : String(cap);
}

export function getInterpolatedScreenShake(state: SimState, alpha: number): InterpolatedPointSample {
  const prev = state.prevScreenShake ?? state.screenShake;
  const rawX = interpolateCoord(prev.x, state.screenShake.x, alpha);
  const rawY = interpolateCoord(prev.y, state.screenShake.y, alpha);
  return { rawX, rawY, x: quantizeToGrid(rawX), y: quantizeToGrid(rawY) };
}

export function getInterpolatedHullRecoilX(
  state: SimState,
  side: ShipSide,
  alpha: number,
): { readonly rawX: number; readonly x: number } {
  const entry = state.hullRecoil?.[side];
  if (!entry) return { rawX: 0, x: 0 };
  const rawX = interpolateCoord(entry.prevX, entry.x, alpha);
  return { rawX, x: quantizeToGrid(rawX) };
}

function getInterpolatedWeaponRecoilShift(
  state: SimState,
  ship: ShipRenderSnapshot,
  slot: WeaponSlotState,
  facing: 1 | -1,
  alpha: number,
): number {
  const prevRecoil = state.weaponPrevRecoil?.[ship.side]?.[slot.slotIndex] ?? slot.recoilFrame;
  const interpRecoil = interpolateCoord(prevRecoil, slot.recoilFrame, alpha);
  if (interpRecoil <= 0.05) return 0;
  const kick = interpRecoil >= 9 ? 4 + (interpRecoil - 9) / 3 : interpRecoil / 2.3;
  return quantizeToGrid(-facing * kick);
}

function shiftShipSnapshot(ship: ShipRenderSnapshot, shift: Point2): ShipRenderSnapshot {
  if (shift.x === 0 && shift.y === 0) return ship;
  return {
    ...ship,
    originX: ship.originX + shift.x,
    originY: ship.originY + shift.y,
    boundary: {
      ...ship.boundary,
      shieldEllipse: {
        ...ship.boundary.shieldEllipse,
        cx: ship.boundary.shieldEllipse.cx + shift.x,
        cy: ship.boundary.shieldEllipse.cy + shift.y,
      },
      shieldHitPlaneX: ship.boundary.shieldHitPlaneX + shift.x,
      hullHitPlaneX: ship.boundary.hullHitPlaneX + shift.x,
    },
    crew: ship.crew.map((c) => ({
      ...c,
      pos: {
        prevX: c.pos.prevX + shift.x,
        prevY: c.pos.prevY + shift.y,
        x: c.pos.x + shift.x,
        y: c.pos.y + shift.y,
      },
    })),
  };
}

function projectCrossShipPoint(
  rawX: number,
  rawY: number,
  sourceSide: ShipSide,
  targetSide: ShipSide,
  shifts: ViewportShipShifts,
  isBoss: boolean,
): { readonly x: number; readonly y: number } {
  const srcShift = sourceSide === 'player' ? shifts.player : shifts.enemy;
  const dstShift = targetSide === 'player' ? shifts.player : shifts.enemy;
  if (srcShift.x === dstShift.x && srcShift.y === dstShift.y) {
    return { x: rawX + dstShift.x, y: rawY + dstShift.y };
  }
  const baseMode = isBoss ? CLASSIC_HUD_LAYOUT.combatModes.boss : CLASSIC_HUD_LAYOUT.combatModes.standard;
  const pCx = baseMode.playerPane.x + Math.floor(baseMode.playerPane.w / 2);
  const eCx = baseMode.enemyPane.x + Math.floor(baseMode.enemyPane.w / 2);
  const t = Math.max(0, Math.min(1, (rawX - pCx) / Math.max(1, eCx - pCx)));
  return {
    x: rawX + shifts.player.x + (shifts.enemy.x - shifts.player.x) * t,
    y: rawY + shifts.player.y + (shifts.enemy.y - shifts.player.y) * t,
  };
}

function projectProjectilePoint(
  proj: ProjectileEntityState,
  rawX: number,
  rawY: number,
  shifts: ViewportShipShifts,
  isBoss: boolean,
): { readonly x: number; readonly y: number } {
  if (proj.sourceSide === proj.targetSide) {
    const sh = proj.targetSide === 'player' ? shifts.player : shifts.enemy;
    return { x: rawX + sh.x, y: rawY + sh.y };
  }
  return projectCrossShipPoint(rawX, rawY, proj.sourceSide, proj.targetSide, shifts, isBoss);
}

function projectEffectPoint(
  rawX: number,
  rawY: number,
  shifts: ViewportShipShifts,
  isBoss: boolean,
): { readonly x: number; readonly y: number } {
  if (shifts.player.x === 0 && shifts.player.y === 0 && shifts.enemy.x === 0 && shifts.enemy.y === 0) {
    return { x: rawX, y: rawY };
  }
  const baseMode = isBoss ? CLASSIC_HUD_LAYOUT.combatModes.boss : CLASSIC_HUD_LAYOUT.combatModes.standard;
  const splitX = baseMode.transitGutter.x + Math.floor(baseMode.transitGutter.w / 2);
  const sh = rawX >= splitX ? shifts.enemy : shifts.player;
  return { x: rawX + sh.x, y: rawY + sh.y };
}

const BACKDROP_VOID_TONE: Readonly<Record<string, string>> = {
  bg_vista_deep_space: '#0b0e1a',
  bg_vista_citadel_sector8: '#140c17',
  bg_nebula_lowfreq_plate: '#140f1f',
  bg_sector_map_plate: '#0a0d17',
};

const wideBackdropBlendCache = new Map<string, HTMLCanvasElement>();

function hashBackdropU32(n: number): number {
  let x = n >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function getWideBackdropBorderMask(voidTone: string, logicalW: number, logicalH: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const cacheKey = `${voidTone}:${logicalW}x${logicalH}`;
  const cached = wideBackdropBlendCache.get(cacheKey);
  if (cached) return cached;

  const off = document.createElement('canvas');
  off.width = logicalW;
  off.height = logicalH;
  const octx = off.getContext('2d');
  if (!octx) return null;
  octx.imageSmoothingEnabled = false;

  const plateW = DISPLAY_CONTRACT.backdropWidth;
  const plateH = DISPLAY_CONTRACT.backdropHeight;
  const ox = Math.floor((logicalW - plateW) / 2);
  const oy = Math.floor((logicalH - plateH) / 2);
  const featherX = 56;
  const featherY = 44;

  // Ordered 4x4 Bayer matrix (0..15) for silky 16-step pixel-art edge dissolve with zero hard rectangle seam
  const bayer4 = [
    0, 8, 2, 10,
    12, 4, 14, 6,
    3, 11, 1, 9,
    15, 7, 13, 5,
  ] as const;

  // Seamless 4x4 Bayer-dithered soft perimeter blend into biome void tone (100% void at plate edge -> 0% interior)
  octx.fillStyle = voidTone;
  for (let y = oy; y < oy + plateH; y += 1) {
    const dyEdge = Math.min(y - oy, oy + plateH - 1 - y);
    const waveX = Math.sin(y * 0.045) * 4 + Math.cos(y * 0.11) * 2;
    for (let x = ox; x < ox + plateW; x += 1) {
      const dxEdge = Math.min(x - ox, ox + plateW - 1 - x);
      const waveY = Math.sin(x * 0.035) * 4 + Math.cos(x * 0.09) * 2;
      const effDx = Math.max(0, dxEdge + waveX);
      const effDy = Math.max(0, dyEdge + waveY);
      if (effDx >= featherX && effDy >= featherY) continue;
      // Guarantee 100% void on the outermost 2px of the 640x360 plate so zero bright pixels leak at the boundary
      if (dxEdge <= 1 || dyEdge <= 1) {
        octx.fillRect(x, y, 1, 1);
        continue;
      }
      const fx = Math.max(0, 1 - effDx / featherX);
      const fy = Math.max(0, 1 - effDy / featherY);
      // Smooth corner combination (elliptical union of edge fades)
      const edgeFade = Math.min(1, Math.hypot(fx, fy));
      const density = Math.round(Math.pow(edgeFade, 1.35) * 16);
      if (density <= 0) continue;
      const threshold = bayer4[((y & 3) << 2) | (x & 3)]!;
      if (threshold < density) {
        octx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Deterministic 1x pixel starfield flecks in the outer margin & feathered rim so the sky feels continuous
  const starPalette =
    voidTone === '#140c17'
      ? ['#57373c', '#9e674d', '#e8be90']
      : voidTone === '#140f1f'
        ? ['#4d3c70', '#8c69b5', '#74b8d1']
        : ['#2e3d5c', '#5c749c', '#afc6e3'];
  for (let i = 0; i < 210; i += 1) {
    const h1 = hashBackdropU32(9103 + i * 733);
    const h2 = hashBackdropU32(4217 + i * 389);
    const sx = h1 % logicalW;
    const sy = h2 % logicalH;
    if (sx >= ox + 36 && sx < ox + plateW - 36 && sy >= oy + 28 && sy < oy + plateH - 28) continue;
    octx.fillStyle = starPalette[i % starPalette.length]!;
    octx.fillRect(sx, sy, 1, 1);
  }

  wideBackdropBlendCache.set(cacheKey, off);
  return off;
}

/**
 * Renders packed `640x360` (or `2x` `320x180`) raster space vistas at strict `1:1` native pixels.
 * In `768x432` Wide mode, centers the crisp `640x360` plate over a biome-matched deep-space void
 * with a `2x2` Bayer-dithered perimeter blend and outer `1x` stars (ZERO blur-stretching).
 */
function drawBackdrop1x(
  ctx: CanvasRenderingContext2D,
  key: string,
  layout: HudLayoutSpec,
  opts: { readonly scale?: 1 | 2; readonly frame?: number } = {},
): void {
  const W = layout.viewport.w;
  const H = layout.viewport.h;
  const voidTone = BACKDROP_VOID_TONE[key] ?? PALETTE.voidBg;
  if (!hasSprite(key)) {
    ctx.fillStyle = voidTone;
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const plateW = DISPLAY_CONTRACT.backdropWidth;
  const plateH = DISPLAY_CONTRACT.backdropHeight;
  const ox = Math.floor((W - plateW) / 2);
  const oy = Math.floor((H - plateH) / 2);
  if (ox === 0 && oy === 0) {
    drawSprite1x(ctx, key, 0, 0, {
      useAnchor: false,
      scale: opts.scale ?? 1,
      frame: opts.frame ?? 0,
    });
    return;
  }
  ctx.fillStyle = voidTone;
  ctx.fillRect(0, 0, W, H);
  drawSprite1x(ctx, key, ox, oy, {
    useAnchor: false,
    scale: opts.scale ?? 1,
    frame: opts.frame ?? 0,
  });
  const mask = getWideBackdropBorderMask(voidTone, W, H);
  if (mask) {
    ctx.drawImage(mask, 0, 0);
  } else {
    // Headless fallback: emit crisp integer edge-blend strips without DOM canvas
    ctx.fillStyle = voidTone;
    for (let y = oy; y < oy + plateH; y += 2) {
      ctx.fillRect(ox, y, 2, 1);
      ctx.fillRect(ox + plateW - 2, y, 2, 1);
    }
    for (let x = ox; x < ox + plateW; x += 2) {
      ctx.fillRect(x, oy, 1, 2);
      ctx.fillRect(x, oy + plateH - 2, 1, 2);
    }
  }
}

function getInterpolatedDronePose(
  state: SimState,
  drone: ActiveDroneEntity,
  alpha: number,
  shifts: ViewportShipShifts,
  layout: HudLayoutSpec,
): InterpolatedPointSample & { readonly angleRad: number } {
  const minOrbX = layout.combatField.x + 10;
  const maxOrbX = layout.viewport.w - 16;
  if (drone.kind === 'orbital') {
    const host = drone.orbitTargetShip === 'player' ? state.player : state.enemy;
    const hostShift = drone.orbitTargetShip === 'player' ? shifts.player : shifts.enemy;
    const recoilDx = host ? getInterpolatedHullRecoilX(state, host.side, alpha).rawX : 0;
    if (host && drone.prevAngleRad !== undefined && Math.abs(drone.angleRad - drone.prevAngleRad) > 1e-6) {
      const dbp = getDroneBlueprint(drone.blueprintId);
      const e = host.boundary.shieldEllipse;
      const offensive = dbp.role === 'combat';
      const rx = e.rx + (offensive ? 6 : 5);
      const ry = e.ry + (offensive ? 5 : 4);
      const angleRad = interpolateAngleRad(drone.prevAngleRad, drone.angleRad, alpha);
      const rawX = Math.max(minOrbX, Math.min(maxOrbX, e.cx + hostShift.x + recoilDx + Math.cos(angleRad) * rx));
      const rawY = e.cy + hostShift.y + Math.sin(angleRad) * ry;
      return { rawX, rawY, x: quantizeToGrid(rawX), y: quantizeToGrid(rawY), angleRad };
    }
    const rawX = Math.max(minOrbX, Math.min(maxOrbX, interpolateCoord(drone.pos.prevX, drone.pos.x, alpha) + hostShift.x + recoilDx));
    const rawY = interpolateCoord(drone.pos.prevY, drone.pos.y, alpha) + hostShift.y;
    return { rawX, rawY, x: quantizeToGrid(rawX), y: quantizeToGrid(rawY), angleRad: drone.angleRad };
  }
  if (drone.kind === 'interior') {
    const shift = drone.aboardShip === 'player' ? shifts.player : shifts.enemy;
    const recoil = getInterpolatedHullRecoilX(state, drone.aboardShip, alpha);
    const localRawX = interpolateCoord(drone.pos.prevX, drone.pos.x, alpha) + shift.x;
    const rawY = interpolateCoord(drone.pos.prevY, drone.pos.y, alpha) + shift.y;
    return {
      rawX: localRawX + recoil.rawX,
      rawY,
      x: quantizeToGrid(localRawX) + recoil.x,
      y: quantizeToGrid(rawY),
      angleRad: drone.angleRad,
    };
  }
  const baseRawX = interpolateCoord(drone.pos.prevX, drone.pos.x, alpha);
  const baseRawY = interpolateCoord(drone.pos.prevY, drone.pos.y, alpha);
  const proj = projectCrossShipPoint(baseRawX, baseRawY, drone.owner, drone.orbitTargetShip, shifts, state.isBossEncounter);
  return { rawX: proj.x, rawY: proj.y, x: quantizeToGrid(proj.x), y: quantizeToGrid(proj.y), angleRad: drone.angleRad };
}

export function computeClampedCalloutRect(
  rawCenterX: number,
  rawTopY: number,
  labelW: number,
  labelH: number,
  isBossEncounter: boolean,
  shakeX: number = 0,
  shakeY: number = 0,
  layout: HudLayoutSpec = HUD_LAYOUT,
): {
  readonly x: number;
  readonly y: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly w: number;
  readonly h: number;
} {
  const pane = isBossEncounter ? layout.combatModes.boss : layout.combatModes.standard;
  const padX = 6;
  const minScreenX = layout.combatField.x + padX;
  const maxScreenX = Math.max(minScreenX, layout.viewport.w - padX - labelW);
  const desiredScreenLeft = quantizeToGrid(rawCenterX - Math.floor(labelW / 2)) + shakeX;
  const screenX = Math.max(minScreenX, Math.min(maxScreenX, desiredScreenLeft));

  const overlapsEnemyHeader =
    screenX + labelW > pane.enemyHeader.x && screenX < pane.enemyHeader.x + pane.enemyHeader.w;
  const minScreenY = overlapsEnemyHeader
    ? pane.enemyHeader.y + pane.enemyHeader.h + 4
    : layout.combatField.y + 6;
  const maxScreenY = Math.max(minScreenY, layout.bottomBar.y - 6 - labelH);
  const desiredScreenTop = quantizeToGrid(rawTopY) + shakeY;
  const screenY = Math.max(minScreenY, Math.min(maxScreenY, desiredScreenTop));

  return {
    x: screenX - shakeX,
    y: screenY - shakeY,
    screenX,
    screenY,
    w: labelW,
    h: labelH,
  };
}

/**
 * Keeps world-space callout labels crisp while readable, then eases the drop-shadow
 * outline down into the `0.35..0.50` band before fading smoothly to zero with zero pop.
 */
export function computeCalloutAlphas(progressRatio: number): {
  readonly textAlpha: number;
  readonly outlineAlpha: number;
  readonly shadowRelativeAlpha: number;
} {
  const r = Math.max(0, Math.min(1, progressRatio));
  if (r <= 0.55) {
    return { textAlpha: 1, outlineAlpha: 1, shadowRelativeAlpha: 1 };
  }
  if (r <= 0.70) {
    const k = (r - 0.55) / 0.15;
    const textAlpha = 1 - 0.10 * k;
    const outlineAlpha = 1 - 0.58 * k;
    return { textAlpha, outlineAlpha, shadowRelativeAlpha: outlineAlpha / textAlpha };
  }
  const rem = (1 - r) / 0.30;
  const textAlpha = 0.90 * rem;
  const outlineAlpha = 0.42 * rem;
  return {
    textAlpha,
    outlineAlpha,
    shadowRelativeAlpha: textAlpha > 0.001 ? outlineAlpha / textAlpha : 0,
  };
}

export function sampleInterpolatedRenderState(
  state: SimState,
  alpha: number,
  layout: HudLayoutSpec = HUD_LAYOUT,
): InterpolatedRenderFrameSample {
  const clamped = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const shifts = computeViewportShipShifts(layout, state.isBossEncounter);
  const screenShake = getInterpolatedScreenShake(state, clamped);
  const playerRecoil = getInterpolatedHullRecoilX(state, 'player', clamped);
  const enemyRecoil = getInterpolatedHullRecoilX(state, 'enemy', clamped);
  const projectiles = state.projectiles.map((p) => {
    const baseRawX = interpolateCoord(p.pos.prevX, p.pos.x, clamped);
    const baseRawY = interpolateCoord(p.pos.prevY, p.pos.y, clamped);
    const projected = projectProjectilePoint(p, baseRawX, baseRawY, shifts, state.isBossEncounter);
    return {
      id: p.id,
      family: p.family,
      cosmeticOnly: p.cosmeticOnly,
      rawX: projected.x,
      rawY: projected.y,
      x: quantizeToGrid(projected.x),
      y: quantizeToGrid(projected.y),
    };
  });
  const beams = state.beams.map((b) => {
    const prevProg = state.beamPrevProgressById?.[b.id] ?? b.progress;
    const progress = interpolateCoord(prevProg, b.progress, clamped);
    const targetRecoil = b.targetSide === 'player' ? playerRecoil.x : enemyRecoil.x;
    const targetShift = b.targetSide === 'player' ? shifts.player : shifts.enemy;
    const tipRawX = targetShift.x + targetRecoil + b.startPoint.x + (b.endPoint.x - b.startPoint.x) * progress;
    const tipRawY = targetShift.y + b.startPoint.y + (b.endPoint.y - b.startPoint.y) * progress;
    return {
      id: b.id,
      progress,
      tipRawX,
      tipRawY,
      tipX: quantizeToGrid(tipRawX),
      tipY: quantizeToGrid(tipRawY),
    };
  });
  const drones = state.activeDrones.map((d) => {
    const pose = getInterpolatedDronePose(state, d, clamped, shifts, layout);
    return {
      id: d.id,
      kind: d.kind,
      rawX: pose.rawX,
      rawY: pose.rawY,
      x: pose.x,
      y: pose.y,
      angleRad: pose.angleRad,
    };
  });
  const hackingPods: (InterpolatedPointSample & {
    readonly side: ShipSide;
    readonly phase: HackingLinkState['phase'];
  })[] = [];
  for (const side of ['player', 'enemy'] as const) {
    const link = state.hackingState[side];
    if (!link) continue;
    const targetSide: ShipSide = side === 'player' ? 'enemy' : 'player';
    const baseRawX = interpolateCoord(link.pos.prevX, link.pos.x, clamped);
    const baseRawY = interpolateCoord(link.pos.prevY, link.pos.y, clamped);
    const projected =
      link.phase === 'in_flight'
        ? projectCrossShipPoint(baseRawX, baseRawY, side, targetSide, shifts, state.isBossEncounter)
        : {
            x: baseRawX + (targetSide === 'player' ? shifts.player.x : shifts.enemy.x),
            y: baseRawY + (targetSide === 'player' ? shifts.player.y : shifts.enemy.y),
          };
    hackingPods.push({ side, phase: link.phase, rawX: projected.x, rawY: projected.y, x: quantizeToGrid(projected.x), y: quantizeToGrid(projected.y) });
  }
  const crew: (InterpolatedPointSample & {
    readonly id: string;
    readonly side: ShipSide;
    readonly action: CrewActionState;
  })[] = [];
  for (const ship of [state.player, state.enemy]) {
    if (!ship) continue;
    const recoil = ship.side === 'player' ? playerRecoil : enemyRecoil;
    const shift = ship.side === 'player' ? shifts.player : shifts.enemy;
    for (const c of ship.crew) {
      if (c.hp <= 0) continue;
      const localRawX = interpolateCoord(c.pos.prevX, c.pos.x, clamped) + shift.x;
      const rawY = interpolateCoord(c.pos.prevY, c.pos.y, clamped) + shift.y;
      crew.push({
        id: c.id,
        side: ship.side,
        action: c.action,
        rawX: localRawX + recoil.rawX,
        rawY,
        x: quantizeToGrid(localRawX) + recoil.x,
        y: quantizeToGrid(rawY),
      });
    }
  }
  const effects = state.effects.map((fx) => {
    const baseRawX = interpolateCoord(fx.prevX ?? fx.x, fx.x, clamped);
    const baseRawY = interpolateCoord(fx.prevY ?? fx.y, fx.y, clamped);
    const projected = projectEffectPoint(baseRawX, baseRawY, shifts, state.isBossEncounter);
    const rawX = projected.x;
    const rawY = projected.y;
    const ageSec = interpolateCoord(fx.prevAgeSec ?? fx.ageSec, fx.ageSec, clamped);
    const ratio = Math.max(0, Math.min(0.999, ageSec / Math.max(0.01, fx.durationSec)));
    const isCallout = fx.kind === 'miss' || fx.text.length > 0;
    const missSprite = fx.kind === 'miss' ? getSprite('vfx_miss_callout') : undefined;
    const labelW = missSprite ? missSprite.frameWidth : fx.text.length > 0 ? measurePixelText(fx.text) + 1 : 0;
    const labelH = missSprite ? missSprite.frameHeight : fx.text.length > 0 ? 6 : 0;
    const rect = isCallout
      ? computeClampedCalloutRect(rawX, rawY, labelW, labelH, state.isBossEncounter, screenShake.x, screenShake.y, layout)
      : {
          x: quantizeToGrid(rawX),
          y: quantizeToGrid(rawY),
          screenX: quantizeToGrid(rawX) + screenShake.x,
          screenY: quantizeToGrid(rawY) + screenShake.y,
          w: labelW,
          h: labelH,
        };
    const alphas = isCallout ? computeCalloutAlphas(ratio) : { textAlpha: 1, outlineAlpha: 1, shadowRelativeAlpha: 1 };
    return {
      id: fx.id,
      kind: fx.kind,
      rawX,
      rawY,
      screenX: rect.screenX,
      screenY: rect.screenY,
      w: rect.w,
      h: rect.h,
      ageSec,
      textAlpha: alphas.textAlpha,
      outlineAlpha: alphas.outlineAlpha,
    };
  });
  return {
    tick: state.tick,
    alpha: clamped,
    screenShake,
    hullRecoil: { player: playerRecoil, enemy: enemyRecoil },
    projectiles,
    beams,
    drones,
    hackingPods,
    crew,
    effects,
  };
}

const SYSTEM_INDEX_MAP: Readonly<Record<SystemId, number>> = Object.fromEntries(
  SYSTEM_IDS.map((id, idx) => [id, idx]),
) as Readonly<Record<SystemId, number>>;

const CREW_ANIM_MAP = Object.fromEntries(
  CREW_SHEET_LAYOUT.animations.map((anim) => [anim.name, anim]),
);

interface HullMatteProfile {
  readonly baseFill: string;
  readonly ribHighlight: string;
  readonly ribShadow: string;
  readonly seamStep: number;
  readonly rects: readonly PixelRect[];
}

/**
 * Pixel-exact interior cutout matte masks (in native right-facing frame-0 coordinates).
 * Composited with `source-atop` so outer wings, thrusters, and `2px #000` silhouettes stay intact
 * while baked illustrative room floors inside deck notches are cleanly armored over.
 */
const HULL_MATTE_PROFILES: Readonly<Record<string, HullMatteProfile>> = {
  hull_player_vanguard_a: {
    baseFill: '#3b4754',
    ribHighlight: '#4e5d6e',
    ribShadow: '#262f3a',
    seamStep: 12,
    rects: [
      { x: 56, y: 12, w: 68, h: 168 },
      { x: 26, y: 50, w: 238, h: 92 },
      { x: 118, y: 38, w: 96, h: 116 },
    ],
  },
  hull_player_bastion_a: {
    baseFill: '#4e3932',
    ribHighlight: '#664b42',
    ribShadow: '#30221e',
    seamStep: 12,
    rects: [
      { x: 26, y: 80, w: 178, h: 48 },
      { x: 56, y: 52, w: 58, h: 104 },
      { x: 108, y: 66, w: 68, h: 76 },
    ],
  },
  hull_player_fang_a: {
    baseFill: '#4a2528',
    ribHighlight: '#633236',
    ribShadow: '#2e1618',
    seamStep: 12,
    rects: [
      { x: 40, y: 76, w: 186, h: 56 },
      { x: 70, y: 46, w: 52, h: 116 },
      { x: 120, y: 60, w: 78, h: 88 },
    ],
  },
  hull_player_wraith_a: {
    baseFill: '#2c3542',
    ribHighlight: '#3d4a5c',
    ribShadow: '#1b212a',
    seamStep: 12,
    rects: [
      { x: 60, y: 72, w: 162, h: 40 },
      { x: 88, y: 44, w: 32, h: 96 },
      { x: 116, y: 58, w: 34, h: 68 },
    ],
  },
  // NOTE: `hull_player_carrier_a`, `hull_player_cutter_a`, `hull_player_psion_a`, and
  // `hull_boss_phase_1..3` are intentionally omitted — Wave 2A baked clean recessed ribbed armor
  // sub-decks directly into their PNGs.
  hull_enemy_fighter: {
    baseFill: '#472529',
    ribHighlight: '#5e3136',
    ribShadow: '#2d1619',
    seamStep: 10,
    rects: [
      { x: 26, y: 40, w: 136, h: 76 },
      { x: 50, y: 24, w: 48, h: 108 },
    ],
  },
  hull_enemy_scout: {
    baseFill: '#46262a',
    ribHighlight: '#5c3338',
    ribShadow: '#2b1619',
    seamStep: 10,
    rects: [
      { x: 22, y: 34, w: 118, h: 68 },
      { x: 42, y: 22, w: 46, h: 92 },
    ],
  },
  hull_enemy_cruiser: {
    baseFill: '#442428',
    ribHighlight: '#5a3035',
    ribShadow: '#2a1518',
    seamStep: 12,
    rects: [
      { x: 18, y: 40, w: 168, h: 112 },
      { x: 58, y: 24, w: 58, h: 144 },
    ],
  },
};

const PLAYER_THRUSTER_OFFSETS: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  hull_player_vanguard_a: [
    [-141, -56],
    [-124, 0],
    [-141, 56],
  ],
  hull_player_bastion_a: [
    [-108, -56],
    [-102, 0],
    [-108, 56],
  ],
  hull_player_fang_a: [
    [-72, -56],
    [-108, 0],
    [-72, 56],
  ],
  hull_player_wraith_a: [[-88, 0]],
  hull_player_carrier_a: [
    [-106, -18],
    [-108, 0],
    [-106, 18],
  ],
  hull_player_cutter_a: [
    [-116, -34],
    [-104, 0],
    [-116, 34],
  ],
  hull_player_psion_a: [[-116, 0]],
};

const mattedHullCache = new Map<string, HTMLCanvasElement>();

export function getHullMatteProfileKeys(): readonly string[] {
  return Object.keys(HULL_MATTE_PROFILES);
}

function getMattedHullCanvas(key: string): HTMLCanvasElement | null {
  const existing = mattedHullCache.get(key);
  if (existing) return existing;
  const sprite = getSprite(key);
  if (!sprite) return null;

  if (typeof document === 'undefined') return null;
  const off = document.createElement('canvas');
  off.width = sprite.frameWidth;
  off.height = sprite.frameHeight;
  const octx = off.getContext('2d');
  if (!octx) return null;
  octx.imageSmoothingEnabled = false;
  octx.drawImage(
    sprite.image as CanvasImageSource,
    sprite.x,
    sprite.y,
    sprite.frameWidth,
    sprite.frameHeight,
    0,
    0,
    sprite.frameWidth,
    sprite.frameHeight,
  );

  const profile = HULL_MATTE_PROFILES[key];
  if (profile) {
    octx.save();
    octx.globalCompositeOperation = 'source-atop';
    for (const r of profile.rects) {
      octx.fillStyle = profile.baseFill;
      octx.fillRect(r.x, r.y, r.w, r.h);
      for (let x = r.x; x < r.x + r.w; x += profile.seamStep) {
        octx.fillStyle = profile.ribShadow;
        octx.fillRect(x, r.y, 1, r.h);
        if (x + 1 < r.x + r.w) {
          octx.fillStyle = profile.ribHighlight;
          octx.fillRect(x + 1, r.y, 1, r.h);
        }
      }
      // Subtle horizontal structural bulkhead spine lines
      octx.fillStyle = profile.ribShadow;
      octx.fillRect(r.x, Math.floor(sprite.frameHeight / 2) - 1, r.w, 1);
      octx.fillStyle = profile.ribHighlight;
      octx.fillRect(r.x, Math.floor(sprite.frameHeight / 2), r.w, 1);
      // Corner rivets
      octx.fillStyle = profile.ribHighlight;
      for (let y = r.y + 4; y < r.y + r.h - 2; y += 16) {
        for (let x = r.x + 3; x < r.x + r.w - 2; x += profile.seamStep) {
          octx.fillRect(x, y, 1, 1);
        }
      }
    }
    octx.restore();
  }

  mattedHullCache.set(key, off);
  return off;
}

export function shouldFlipXForFacing(spriteKey: string, desiredFacing: 'right' | 'left'): boolean {
  const sprite = getSprite(spriteKey);
  if (!sprite) return desiredFacing === 'left';
  return sprite.facing !== desiredFacing;
}

function animFrame(tick: number, fps: number, count: number, startFrame: number = 0): number {
  if (fps <= 0 || count <= 1) return startFrame;
  const elapsed = Math.floor((tick * fps) / SIM_CLOCK.tickHz);
  return startFrame + (elapsed % count);
}

function crewAnimNameForState(action: CrewActionState, facing: 'n' | 's' | 'e' | 'w'): string {
  switch (action) {
    case 'walking':
      return `walk_${facing}`;
    case 'manning':
      return 'console_work';
    case 'repairing':
      return 'repair';
    case 'extinguishing':
      return 'extinguish';
    case 'fighting':
      return 'combat';
    case 'stunned':
      return 'stunned';
    case 'teleporting_out':
    case 'teleporting_in':
      return 'teleport';
    case 'cloning':
      return 'clone_reform';
    default:
      return 'idle';
  }
}

function weaponFrameForSlot(slot: WeaponSlotState, totalFrames: number): number {
  if (!slot.powered) return 0;
  if (slot.recoilFrame > 6) return Math.max(0, totalFrames - 2);
  if (slot.recoilFrame > 0) return Math.max(0, totalFrames - 1);
  const ratio = slot.effectiveCooldownSec > 0 ? slot.chargeSec / slot.effectiveCooldownSec : 1;
  const readyIdx = Math.max(1, totalFrames - 3);
  if (ratio >= 0.999) return readyIdx;
  if (totalFrames <= 3) return Math.floor(ratio * readyIdx);
  return 1 + Math.floor(ratio * (readyIdx - 1));
}

function drawPixelLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  thickness: number = 1,
): void {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;
  const off = Math.floor(thickness / 2);
  ctx.fillStyle = color;

  let guard = 0;
  while (guard < 900) {
    guard += 1;
    ctx.fillRect(ix0 - off, iy0 - off, thickness, thickness);
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

function drawDashedPixelLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  dashOn: number = 3,
  dashOff: number = 3,
): void {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;
  const period = dashOn + dashOff;
  ctx.fillStyle = color;

  let step = 0;
  while (step < 900) {
    if (step % period < dashOn) {
      ctx.fillRect(ix0, iy0, 1, 1);
    }
    if (ix0 === ix1 && iy0 === iy1) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
    step += 1;
  }
}

function drawPixelCircleDashed(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  clipRect?: PixelRect,
): void {
  ctx.fillStyle = color;
  const steps = Math.max(48, Math.round(radius * 3));
  for (let i = 0; i < steps; i += 1) {
    if ((i % 6) >= 3) continue;
    const ang = (i / steps) * Math.PI * 2;
    const px = Math.round(cx + Math.cos(ang) * radius);
    const py = Math.round(cy + Math.sin(ang) * radius);
    if (clipRect && !pointInRect(px, py, clipRect)) continue;
    ctx.fillRect(px, py, 1, 1);
  }
}

function drawBevelPanel(
  ctx: CanvasRenderingContext2D,
  r: PixelRect,
  fill: string = PALETTE.ironPanel,
  topEdge: string = PALETTE.ironLight,
  bottomEdge: string = PALETTE.ironDark,
): void {
  if (r.w < 4 || r.h < 4) return;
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

/** Tactile retro arcade button with crisp 2px #000 outline and hard `0 3px 0 #000` bottom shadow. */
function drawRetroButton(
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
  const shadow = opts.shadowPx ?? 3;
  const out = opts.outlinePx ?? 1;
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(r.x, r.y + r.h, r.w, shadow);
  ctx.fillRect(r.x, r.y, r.w, r.h);
  if (r.w <= out * 2 || r.h <= out * 2) return;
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

function drawMonitorFrame(ctx: CanvasRenderingContext2D, r: PixelRect, tintFill: string): void {
  ctx.fillStyle = tintFill;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(r.x, r.y, r.w, 2);
  ctx.fillRect(r.x, r.y + r.h - 2, r.w, 2);
  ctx.fillRect(r.x, r.y, 2, r.h);
  ctx.fillRect(r.x + r.w - 2, r.y, 2, r.h);
  ctx.fillStyle = PALETTE.ironLight;
  ctx.fillRect(r.x + 2, r.y + 2, r.w - 4, 1);
  ctx.fillRect(r.x + 2, r.y + 2, 1, r.h - 4);
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(r.x + 2, r.y + r.h - 3, r.w - 4, 1);
  ctx.fillRect(r.x + r.w - 3, r.y + 2, 1, r.h - 4);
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
  }
}

function drawShieldLayers(
  ctx: CanvasRenderingContext2D,
  ship: ShipRenderSnapshot,
  tick: number,
  maxOvershieldHp: number = 0,
  chargeSweepT: number = 1,
): void {
  if (chargeSweepT <= 0.01) return;
  const maxAngle = chargeSweepT >= 0.999 ? 360 : Math.max(8, Math.round(360 * chargeSweepT));
  const { cx, cy, rx, ry } = ship.boundary.shieldEllipse;
  const pulse = (Math.floor(tick / 12) & 1) === 0;

  if (ship.overshieldHp > 0) {
    const isBoss = isFlagshipBlueprintId(ship.blueprintId);
    const orx = rx + 4;
    const ory = ry + 4;
    if (isBoss) {
      drawFlagshipSuperShieldLattice(ctx, cx, cy, rx, ry, ship.overshieldHp, maxOvershieldHp || 12, tick);
      ctx.fillStyle = '#2d8a3e';
      for (let a = 0; a < 360; a += 1) {
        const rad = (a * Math.PI) / 180;
        ctx.fillRect(Math.round(cx + Math.cos(rad) * (orx + 1)), Math.round(cy + Math.sin(rad) * (ory + 1)), 1, 1);
      }
    }
    ctx.fillStyle = isBoss ? (pulse ? '#ffe878' : '#7ae868') : pulse ? '#b2ff9e' : PALETTE.overshieldLime;
    for (let a = 0; a < 360; a += isBoss ? 1 : 2) {
      if (!isBoss && a % 10 >= 7) continue;
      if (isBoss && a % 12 === 11) continue;
      const rad = (a * Math.PI) / 180;
      const px = Math.round(cx + Math.cos(rad) * orx);
      const py = Math.round(cy + Math.sin(rad) * ory);
      ctx.fillRect(px, py, isBoss ? 2 : 1, 1);
    }
  }

  if (ship.shieldBubbles <= 0) return;

  for (let layer = 0; layer < ship.shieldBubbles; layer += 1) {
    const lrx = rx - layer * 3;
    const lry = ry - layer * 3;
    const isOuter = layer === 0;

    // Soft dithered hex-rim sheen strictly near outer edge (1px crisp native steps)
    if (isOuter) {
      ctx.fillStyle = 'rgba(73, 198, 242, 0.14)';
      for (let a = 0; a < maxAngle; a += 3) {
        const rad = (a * Math.PI) / 180;
        const px = Math.round(cx + Math.cos(rad) * (lrx - 3));
        const py = Math.round(cy + Math.sin(rad) * (lry - 3));
        if (((px >> 1) + (py >> 1)) % 3 === 0) {
          ctx.fillRect(px, py, 2, 2);
        }
      }
    }

    ctx.fillStyle = isOuter ? PALETTE.shieldDeep : 'rgba(29, 105, 150, 0.65)';
    for (let a = 0; a < maxAngle; a += 2) {
      const rad = (a * Math.PI) / 180;
      const px = Math.round(cx + Math.cos(rad) * (lrx - 1));
      const py = Math.round(cy + Math.sin(rad) * (lry - 1));
      if (((px + py) & 1) === 0) {
        ctx.fillRect(px, py, 1, 1);
      }
    }

    ctx.fillStyle = isOuter ? (pulse ? '#7ae0ff' : PALETTE.shieldCyan) : '#3da8d4';
    for (let a = 0; a < maxAngle; a += 1) {
      const rad = (a * Math.PI) / 180;
      const px = Math.round(cx + Math.cos(rad) * lrx);
      const py = Math.round(cy + Math.sin(rad) * lry);
      if (isOuter ? a % 8 !== 7 : a % 4 < 3) {
        ctx.fillRect(px, py, 1, 1);
      }
    }
    if (isOuter && maxAngle < 360) {
      const leadRad = (maxAngle * Math.PI) / 180;
      const lx = Math.round(cx + Math.cos(leadRad) * lrx);
      const ly = Math.round(cy + Math.sin(leadRad) * lry);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(lx - 1, ly - 1, 3, 3);
    }
  }
}

function drawRoomSystemGlyph(
  ctx: CanvasRenderingContext2D,
  room: RoomBlueprint,
  rxPx: number,
  ryPx: number,
  sysId: SystemId,
  damage: number,
  level: number,
  ionLockSec: number,
  powered: boolean,
): void {
  if (!hasSprite('icons_system_room')) return;
  const tile = DISPLAY_CONTRACT.deckTilePx;
  // Prefer an open non-console tile when room has >= 2 tiles so glyph never obscures the terminal
  const total = room.cols * room.rows;
  let glyphTile = 0;
  if (total > 1) {
    glyphTile = room.consoleTileIndex === 0 ? 1 : 0;
  }
  const gx = glyphTile % room.cols;
  const gy = Math.floor(glyphTile / room.cols);
  const cx = rxPx + gx * tile + 12;
  const cy = ryPx + gy * tile + 12;

  ctx.save();
  ctx.globalAlpha = 0.72;
  drawSprite1x(ctx, 'icons_system_room', cx, cy, { frame: SYSTEM_INDEX_MAP[sysId] });
  ctx.restore();

  // Subtle status pip in top-right of glyph when damaged, ionized, or unpowered
  if (damage >= level) {
    ctx.fillStyle = PALETTE.damageRed;
    ctx.fillRect(cx + 4, cy - 7, 3, 3);
  } else if (damage > 0) {
    ctx.fillStyle = PALETTE.hullWarn;
    ctx.fillRect(cx + 4, cy - 7, 3, 3);
  } else if (ionLockSec > 0) {
    ctx.fillStyle = PALETTE.ionAzure;
    ctx.fillRect(cx + 4, cy - 7, 3, 3);
  } else if (!powered && !SYSTEM_PARITY_TABLE[sysId].isSubsystem) {
    ctx.fillStyle = PALETTE.ironLight;
    ctx.fillRect(cx + 4, cy - 7, 2, 2);
  }
}

function drawShip(
  ctx: CanvasRenderingContext2D,
  ship: ShipRenderSnapshot,
  state: SimState,
  ui: RenderUiOverlayState,
  alpha: number,
  shieldChargeSweepT: number = 1,
): void {
  const bp = getHullBlueprint(ship.blueprintId);
  const tile = DISPLAY_CONTRACT.deckTilePx;
  const deckW = bp.gridCols * tile;
  const deckH = bp.gridRows * tile;
  const ox = ship.originX;
  const oy = ship.originY;
  const hullCx = ox + Math.floor(deckW / 2);
  const hullCy = oy + Math.floor(deckH / 2);
  const desiredFacing: 'right' | 'left' = ship.side === 'player' ? 'right' : 'left';
  const hullFlipX = shouldFlipXForFacing(bp.spriteSlotId, desiredFacing);
  const hullRecoilDx = getInterpolatedHullRecoilX(state, ship.side, alpha).x;
  ctx.save();
  if (hullRecoilDx !== 0) {
    ctx.translate(hullRecoilDx, 0);
  }

  // Layer 2A: Thruster plumes + crisp pixel-stepped flicker tongues & trailing exhaust sparks
  const engines = ship.systems.find((s) => s.id === 'engines');
  const enginePower = engines ? getEffectiveSystemPower(engines) : 0;
  const enginesRunning = enginePower > 0;
  if (enginesRunning && hasSprite('vfx_thruster_plume')) {
    const tf = animFrame(state.tick + (ship.side === 'enemy' ? 5 : 0), 12, 4);
    const plumeFlip = shouldFlipXForFacing('vfx_thruster_plume', desiredFacing);
    const shipFacing: 1 | -1 = ship.side === 'player' ? 1 : -1;
    if (ship.side === 'player') {
      const nozzles = PLAYER_THRUSTER_OFFSETS[bp.spriteSlotId] ?? [[-(Math.floor(deckW / 2) + 8), 0]];
      nozzles.forEach(([ndx, ndy], idx) => {
        const nx = hullCx + ndx;
        const ny = hullCy + ndy;
        drawSprite1x(ctx, 'vfx_thruster_plume', nx, ny, {
          frame: (tf + idx * 2) % 4,
          flipX: plumeFlip,
        });
        drawThrusterFlicker(ctx, nx, ny, shipFacing, state.tick, idx * 3, enginePower);
      });
    } else if (bp.role === 'boss') {
      const bossNozzles: readonly (readonly [number, number])[] = [
        [hullCx + 79, hullCy - 28],
        [hullCx + 86, hullCy],
        [hullCx + 79, hullCy + 28],
      ];
      bossNozzles.forEach(([nx, ny], idx) => {
        drawSprite1x(ctx, 'vfx_thruster_plume', nx, ny, { frame: (tf + idx) % 4, flipX: plumeFlip });
        drawThrusterFlicker(ctx, nx, ny, shipFacing, state.tick, 11 + idx * 4, Math.max(4, enginePower));
      });
    } else {
      const aftOffset = bp.spriteSlotId === 'hull_enemy_scout' ? 60 : bp.spriteSlotId === 'hull_enemy_cruiser' ? 84 : 70;
      const nx = hullCx + aftOffset;
      drawSprite1x(ctx, 'vfx_thruster_plume', nx, hullCy, { frame: tf, flipX: plumeFlip });
      drawThrusterFlicker(ctx, nx, hullCy, shipFacing, state.tick, 7, enginePower);
    }
  }

  // Layer 2B: Hull exterior armor (only legacy hulls listed in `HULL_MATTE_PROFILES` receive cutout matting)
  if (hasSprite(bp.spriteSlotId)) {
    const spriteFrames = getSprite(bp.spriteSlotId)?.frames ?? 1;
    if (ship.cloakedSec > 0 && spriteFrames > 1) {
      drawSprite1x(ctx, bp.spriteSlotId, hullCx, hullCy, { frame: 1, flipX: hullFlipX });
    } else if (HULL_MATTE_PROFILES[bp.spriteSlotId]) {
      const matted = getMattedHullCanvas(bp.spriteSlotId);
      const sprite = getSprite(bp.spriteSlotId);
      if (matted && sprite) {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        if (hullFlipX) {
          ctx.translate(hullCx, hullCy);
          ctx.scale(-1, 1);
          ctx.drawImage(matted, -sprite.anchorX, -sprite.anchorY);
        } else {
          ctx.drawImage(matted, hullCx - sprite.anchorX, hullCy - sprite.anchorY);
        }
        ctx.restore();
      } else {
        drawSprite1x(ctx, bp.spriteSlotId, hullCx, hullCy, { frame: 0, flipX: hullFlipX });
      }
    } else {
      drawSprite1x(ctx, bp.spriteSlotId, hullCx, hullCy, { frame: 0, flipX: hullFlipX });
    }
  }

  // Clean recessed bulkhead collar right behind every active room deck tile so notches frame tightly
  const collarOuter = PALETTE.ink;
  const collarTrim = ship.side === 'player' ? '#252d38' : '#2e181b';
  for (const room of bp.rooms) {
    const r = getRoomRectPx(ox, oy, room);
    ctx.fillStyle = collarOuter;
    ctx.fillRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
  }
  for (const room of bp.rooms) {
    const r = getRoomRectPx(ox, oy, room);
    ctx.fillStyle = collarTrim;
    ctx.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
  }

  // Layer 3: Native 24x24 Deck Floors, inlays, room system silhouettes & O2 hazard hatching
  const hasFloor = hasSprite('tile_deck_floor');
  const hasConsole = hasSprite('console_stations');
  const hasHazardStripe = hasSprite('tile_o2_hazard_stripe');
  const medSys = ship.systems.find((s) => s.id === 'medbay');
  const medPowered = medSys ? getEffectiveSystemPower(medSys) > 0 : false;
  const tlpSys = ship.systems.find((s) => s.id === 'teleporter');
  const tlpPowered = tlpSys ? getEffectiveSystemPower(tlpSys) > 0 : false;
  const playerSensors = state.player.systems.find((s) => s.id === 'sensors');
  const pSensBase =
    playerSensors && state.hazard !== 'nebula' && state.hazard !== 'ion_storm'
      ? getEffectiveSystemPower(playerSensors)
      : 0;
  const pSensEff = pSensBase > 0 && playerSensors?.mannedByCrewId ? pSensBase + 1 : pSensBase;
  const hasMycelTelepathy =
    ship.side === 'enemy' &&
    pSensEff < 2 &&
    state.player.crew.some(
      (c) => c.hp > 0 && c.owner === 'player' && c.mindControlledSec <= 0 && SPECIES_SPECS[c.species].telepathicCrewSense,
    );
  const airlockRoomIds = new Set<number>();
  for (const d of bp.doors) {
    if (!d.isAirlock) continue;
    if (d.roomA >= 0) airlockRoomIds.add(d.roomA);
    if (d.roomB >= 0) airlockRoomIds.add(d.roomB);
  }

  const roomStateMap = new Map(ship.rooms.map((r) => [r.id, r]));
  const sysByRoom = new Map(ship.systems.map((s) => [s.roomId, s]));
  const doorStateMap = new Map(ship.doors.map((d) => [d.id, d]));

  for (const room of bp.rooms) {
    const rmState = roomStateMap.get(room.id);
    const sys = sysByRoom.get(room.id);
    const rxPx = ox + room.gridX * tile;
    const ryPx = oy + room.gridY * tile;
    const isAirlockBay = airlockRoomIds.has(room.id);
    const isEngineBay = room.systemId === 'engines';

    for (let gy = 0; gy < room.rows; gy += 1) {
      for (let gx = 0; gx < room.cols; gx += 1) {
        const tx = rxPx + gx * tile;
        const ty = ryPx + gy * tile;
        if (hasFloor) {
          const floorFrame =
            ship.side === 'enemy'
              ? (gx + gy) % 2 === 0
                ? 4
                : 5
              : isAirlockBay
                ? 3
                : isEngineBay
                  ? 2
                  : (gx + gy) % 2;
          drawSprite1x(ctx, 'tile_deck_floor', tx, ty, { frame: floorFrame, useAnchor: false });
        }
      }
    }

    // 2x2 Medbay nanite emitter inlay
    if (sys?.id === 'medbay' && room.cols === 2 && room.rows === 2 && hasSprite('room_emitter_medbay_2x2')) {
      drawSprite1x(ctx, 'room_emitter_medbay_2x2', rxPx, ryPx, {
        frame: medPowered ? animFrame(state.tick, 4, 4) : 0,
        useAnchor: false,
      });
      if (medPowered) {
        ctx.fillStyle = sys.hackedTimerSec > 0 ? 'rgba(217, 65, 65, 0.22)' : 'rgba(99, 226, 107, 0.14)';
        ctx.fillRect(rxPx + 2, ryPx + 2, room.cols * tile - 4, room.rows * tile - 4);
      }
    }

    // 2x2 Teleporter phase pad inlay
    if (sys?.id === 'teleporter' && room.cols === 2 && room.rows === 2 && hasSprite('room_pad_teleporter_2x2')) {
      drawSprite1x(ctx, 'room_pad_teleporter_2x2', rxPx, ryPx, {
        frame: tlpPowered && sys.cooldownTimerSec <= 0 ? animFrame(state.tick, 6, 4) : 0,
        useAnchor: false,
      });
      if (tlpPowered) {
        ctx.fillStyle = sys.cooldownTimerSec > 0 ? 'rgba(90, 169, 255, 0.12)' : 'rgba(73, 198, 242, 0.16)';
        ctx.fillRect(rxPx + 2, ryPx + 2, room.cols * tile - 4, room.rows * tile - 4);
      }
    }

    // Layer 4A: Consoles with subtle `1px` recessed dark mounting border
    const sysForConsole = sys?.id ?? null;
    const isFullInlay =
      (sysForConsole === 'medbay' || sysForConsole === 'teleporter') && room.cols === 2 && room.rows === 2;
    const consoleIdx = room.consoleTileIndex ?? (sysForConsole && !isFullInlay ? 0 : null);
    if (sysForConsole && consoleIdx !== null && hasConsole) {
      const cGx = consoleIdx % room.cols;
      const cGy = Math.floor(consoleIdx / room.cols);
      const cx = rxPx + cGx * tile;
      const cy = ryPx + cGy * tile;
      drawSprite1x(ctx, 'console_stations', cx, cy, {
        frame: SYSTEM_INDEX_MAP[sysForConsole],
        useAnchor: false,
      });
      // Subtle 1px recessed dark mounting collar so console tile seats cleanly inside multi-tile room
      ctx.fillStyle = 'rgba(12, 16, 22, 0.88)';
      ctx.fillRect(cx, cy, tile, 1);
      ctx.fillRect(cx, cy, 1, tile);
      ctx.fillStyle = 'rgba(24, 31, 42, 0.78)';
      ctx.fillRect(cx, cy + tile - 1, tile, 1);
      ctx.fillRect(cx + tile - 1, cy, 1, tile);
    }

    // Crisp stepped cyan/mint floor bounce under active Medbay, Clone Bay, Teleporter & Shield consoles
    const roomVisible = ship.side === 'player' || Boolean(rmState?.visibleToPlayer);
    if (sys && roomVisible && getEffectiveSystemPower(sys) > 0 && sys.damage < sys.level) {
      const glowKind =
        sys.id === 'medbay'
          ? sys.hackedTimerSec > 0
            ? 'medbay_hacked'
            : 'medbay'
          : sys.id === 'clone_bay'
            ? 'clone_bay'
            : sys.id === 'teleporter'
              ? 'teleporter'
              : sys.id === 'shields'
                ? 'shields'
                : null;
      if (glowKind) {
        if (isFullInlay) {
          drawRoomFloorLighting(ctx, rxPx, ryPx, room.cols * tile, room.rows * tile, glowKind, state.tick, room.id);
        } else if (consoleIdx !== null) {
          const cGx = consoleIdx % room.cols;
          const cGy = Math.floor(consoleIdx / room.cols);
          drawRoomFloorLighting(ctx, rxPx + cGx * tile, ryPx + cGy * tile, tile, tile, glowKind, state.tick, room.id);
        }
      }
    }

    // Hard-edged stepped warm-amber floor light bounce beneath active room fires (clamped inside room walls)
    if (rmState && roomVisible) {
      const innerRoomRect: PixelRect = {
        x: rxPx + 1,
        y: ryPx + 1,
        w: room.cols * tile - 2,
        h: room.rows * tile - 2,
      };
      for (const t of rmState.tiles) {
        if (t.fire <= 0) continue;
        const fgx = t.tileIndex % room.cols;
        const fgy = Math.floor(t.tileIndex / room.cols);
        drawRoomFloorLighting(
          ctx,
          rxPx + fgx * tile,
          ryPx + fgy * tile,
          tile,
          tile,
          'fire',
          state.tick,
          room.id * 7 + t.tileIndex,
          innerRoomRect,
        );
      }
    }

    // System silhouette glyph for instant room identification
    if (sys && !isFullInlay) {
      drawRoomSystemGlyph(
        ctx,
        room,
        rxPx,
        ryPx,
        sys.id,
        sys.damage,
        sys.level,
        sys.ionLockSec,
        getEffectiveSystemPower(sys) > 0,
      );
    }

    // Low-O2 tint + diagonal hazard hatching
    const o2 = rmState?.oxygenPct ?? 100;
    if (o2 < 65) {
      const pinkAlpha = o2 < 5 ? 0.34 : o2 < 25 ? 0.24 : ((65 - o2) / 40) * 0.16;
      ctx.fillStyle = `rgba(201, 73, 87, ${pinkAlpha.toFixed(2)})`;
      ctx.fillRect(rxPx + 1, ryPx + 1, room.cols * tile - 2, room.rows * tile - 2);
    }
    if (o2 < 25 && hasHazardStripe) {
      const hf = o2 < 5 ? animFrame(state.tick, 4, 2) : 0;
      ctx.save();
      ctx.globalAlpha = o2 < 5 ? 0.8 : 0.52;
      for (let gy = 0; gy < room.rows; gy += 1) {
        for (let gx = 0; gx < room.cols; gx += 1) {
          drawSprite1x(ctx, 'tile_o2_hazard_stripe', rxPx + gx * tile, ryPx + gy * tile, {
            frame: hf,
            useAnchor: false,
          });
        }
      }
      ctx.restore();
    }

    // Bayer-dithered low-O2 hazard stripe pulse (<25%) & directional 1px vacuum/airflow streaks
    const o2Doors: AirflowDoorHint[] = [];
    const rCx = rxPx + (room.cols * tile) / 2;
    const rCy = ryPx + (room.rows * tile) / 2;
    for (const dBp of bp.doors) {
      if (dBp.roomA !== room.id && dBp.roomB !== room.id) continue;
      const ds = doorStateMap.get(dBp.id);
      if (!ds || (!ds.open && ds.forcedOpenSec <= 0)) continue;
      const anchor = getDoorAnchorPx(ox, oy, dBp);
      const otherId = dBp.roomA === room.id ? dBp.roomB : dBp.roomA;
      const otherO2 = otherId < 0 ? 0 : (roomStateMap.get(otherId)?.oxygenPct ?? 100);
      const outDirX = dBp.orientation === 'vertical' ? (anchor.x >= rCx ? 1 : -1) : 0;
      const outDirY = dBp.orientation === 'horizontal' ? (anchor.y >= rCy ? 1 : -1) : 0;
      o2Doors.push({
        anchorX: anchor.x,
        anchorY: anchor.y,
        isAirlock: dBp.isAirlock,
        orientation: dBp.orientation,
        outDirX,
        outDirY,
        deltaO2: o2 - otherO2,
      });
    }
    if (roomVisible) {
      drawLowO2AndAirflow(ctx, ox, oy, room, o2, rmState, o2Doors, state.tick);
    }

    // Subtle tile damage tint if system fully destroyed
    if (sys && sys.damage >= sys.level) {
      ctx.fillStyle = 'rgba(217, 65, 65, 0.22)';
      ctx.fillRect(rxPx + 1, ryPx + 1, room.cols * tile - 2, room.rows * tile - 2);
    }

    // Enemy sensor fog-of-war veil (rooms hidden without L2+ sensors, boarders, hacking, or Mycel telepathy)
    if (ship.side === 'enemy' && rmState && !rmState.visibleToPlayer) {
      ctx.fillStyle = 'rgba(8, 12, 20, 0.44)';
      ctx.fillRect(rxPx + 1, ryPx + 1, room.cols * tile - 2, room.rows * tile - 2);
    } else if (hasMycelTelepathy && rmState?.crewVisibleToPlayer && !rmState.hackingDroneAttached) {
      ctx.fillStyle = 'rgba(217, 139, 230, 0.12)';
      ctx.fillRect(rxPx + 1, ryPx + 1, room.cols * tile - 2, room.rows * tile - 2);
      ctx.fillStyle = '#d98be6';
      ctx.fillRect(rxPx + 2, ryPx + 2, 3, 1);
      ctx.fillRect(rxPx + 2, ryPx + 2, 1, 3);
      ctx.fillRect(rxPx + room.cols * tile - 5, ryPx + 2, 3, 1);
      ctx.fillRect(rxPx + room.cols * tile - 3, ryPx + 2, 1, 3);
    }

    // Active Clone Bay revival / DNA power-loss grace gauge inside room
    if (sys?.id === 'clone_bay') {
      const q = state.cloneQueue[ship.side];
      const head = q[0];
      if (head) {
        const lossSec = state.clonePowerLossSec[ship.side];
        const w = room.cols * tile - 6;
        const frac = lossSec > 0
          ? 1 - Math.min(1, lossSec / POWER_JUGGLING_INVARIANTS.cloneBayPowerLossBufferSec)
          : Math.min(1, head.progressSec / Math.max(0.1, head.durationSec));
        ctx.fillStyle = lossSec > 0 ? 'rgba(217, 65, 65, 0.26)' : 'rgba(99, 226, 107, 0.18)';
        ctx.fillRect(rxPx + 1, ryPx + 1, room.cols * tile - 2, room.rows * tile - 2);
        ctx.fillStyle = PALETTE.ink;
        ctx.fillRect(rxPx + 3, ryPx + 3, w, 4);
        ctx.fillStyle = lossSec > 0 ? PALETTE.readyHot : PALETTE.reactorGreen;
        ctx.fillRect(rxPx + 4, ryPx + 4, Math.max(1, Math.round((w - 2) * frac)), 2);
      }
    }

    // Active Hacking latched/pulsing room perimeter
    if (rmState?.hackingDroneAttached) {
      const pulsing = Boolean(sys && sys.hackedTimerSec > 0);
      ctx.fillStyle = pulsing ? 'rgba(180, 122, 255, 0.26)' : 'rgba(180, 122, 255, 0.10)';
      ctx.fillRect(rxPx + 1, ryPx + 1, room.cols * tile - 2, room.rows * tile - 2);
    }

    // Active Prism crystalline Room Lockdown perimeter
    if (rmState && rmState.stasisLockSec > 0) {
      ctx.fillStyle = 'rgba(123, 224, 255, 0.22)';
      ctx.fillRect(rxPx + 1, ryPx + 1, room.cols * tile - 2, room.rows * tile - 2);
      ctx.fillStyle = '#7be0ff';
      ctx.fillRect(rxPx + 2, ryPx + 2, room.cols * tile - 4, 1);
      ctx.fillRect(rxPx + 2, ryPx + room.rows * tile - 3, room.cols * tile - 4, 1);
      ctx.fillRect(rxPx + 2, ryPx + 2, 1, room.rows * tile - 4);
      ctx.fillRect(rxPx + room.cols * tile - 3, ryPx + 2, 1, room.rows * tile - 4);
      const secTag = `LCK ${Math.ceil(rmState.stasisLockSec)}S`;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.84)';
      ctx.fillRect(rxPx + 3, ryPx + 3, measurePixelText(secTag) + 2, 7);
      drawPixelText(ctx, secTag, rxPx + 4, ryPx + 4, '#7be0ff', false);
    }

    // Layer 4B: Bulkhead 4-bit autotile walls
    for (let gy = 0; gy < room.rows; gy += 1) {
      for (let gx = 0; gx < room.cols; gx += 1) {
        drawWallAutotile(ctx, rxPx + gx * tile, ryPx + gy * tile, gx, gy, room.cols, room.rows);
      }
    }

    // Crisp isolated artillery bay badge + bar pips on Sovereign Dreadnought turret rooms
    if (bp.role === 'boss' && sys?.id === 'artillery') {
      const bayId = getFlagshipBayForRoomId(room.id);
      if (bayId) {
        const bayLbl = FLAGSHIP_BAY_SHORT_LABEL[bayId];
        const destroyed = sys.damage >= sys.level;
        const bayColor = destroyed
          ? '#69707d'
          : bayId === 'tri_ion'
            ? PALETTE.ionAzure
            : bayId === 'tri_pulse'
              ? PALETTE.readyHot
              : bayId === 'salvo_torpedo'
                ? PALETTE.fireOrange
                : PALETTE.autoFireGold;
        ctx.fillStyle = destroyed ? '#4d1f24' : '#733036';
        ctx.fillRect(rxPx, ryPx, tile, 1);
        ctx.fillRect(rxPx, ryPx + tile - 1, tile, 1);
        ctx.fillRect(rxPx, ryPx, 1, tile);
        ctx.fillRect(rxPx + tile - 1, ryPx, 1, tile);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.86)';
        ctx.fillRect(rxPx + 2, ryPx + 2, 13, 7);
        drawPixelText(ctx, bayLbl, rxPx + 3, ryPx + 3, bayColor, false);
        const cap = getOperationalCap(sys);
        for (let bi = 0; bi < sys.level; bi += 1) {
          const px = rxPx + 3 + bi * 5;
          const py = ryPx + tile - 5;
          ctx.fillStyle = PALETTE.ink;
          ctx.fillRect(px, py, 4, 3);
          ctx.fillStyle = bi < cap ? (sys.ionLockSec > 0 && bi >= cap - sys.ionLockedBars ? PALETTE.ionAzure : bayColor) : PALETTE.damageRed;
          ctx.fillRect(px + 1, py + 1, 2, 1);
        }
      }
    }

    // Compact numeric O2 tag when visibly draining/vented or when toggled in F9 (inset clear of horizontal doors)
    if (state.playtest.showOxygenNumbers || o2 < 60) {
      const label = `${Math.round(o2)}%`;
      const tagW = measurePixelText(label) + 2;
      const tagX = rxPx + 4;
      const tagY = ryPx + room.rows * tile - 12;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
      ctx.fillRect(tagX, tagY, tagW, 7);
      drawPixelText(ctx, label, tagX + 1, tagY + 1, o2 < 5 ? '#ff6b78' : o2 < 25 ? PALETTE.hullWarn : PALETTE.textPrimary, false);
    }

    // System repair / sabotage progress strip along top interior edge
    if (sys && Math.abs(sys.repairProgress) > 0.01) {
      const w = room.cols * tile - 8;
      const frac = Math.min(1, Math.abs(sys.repairProgress));
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(rxPx + 4, ryPx + 3, w, 4);
      ctx.fillStyle = sys.repairProgress > 0 ? PALETTE.batteryAmber : PALETTE.damageRed;
      ctx.fillRect(rxPx + 5, ryPx + 4, Math.max(1, Math.round((w - 2) * frac)), 2);
    }

    // Hover outline for player crew destination or enemy tactical / weapon lock preview
    const isHoveredPlayer =
      ship.side === 'player' &&
      ui.hoveredPlayerRoomId === room.id &&
      (state.selectedCrewIds.length > 0 || ui.draggingCrewIds.length > 0) &&
      state.selectedWeaponSlot === null &&
      state.activeTargetMode === 'none';
    const isHoveredEnemy =
      ship.side === 'enemy' &&
      ui.hoveredEnemyRoomId === room.id &&
      state.mode === 'combat' &&
      !state.playtest.visible;

    if (isHoveredPlayer) {
      const rw = room.cols * tile;
      const rh = room.rows * tile;
      ctx.fillStyle = 'rgba(99, 226, 107, 0.12)';
      ctx.fillRect(rxPx + 1, ryPx + 1, rw - 2, rh - 2);
      ctx.fillStyle = PALETTE.reactorGreen;
      ctx.fillRect(rxPx + 1, ryPx + 1, rw - 2, 1);
      ctx.fillRect(rxPx + 1, ryPx + rh - 2, rw - 2, 1);
      ctx.fillRect(rxPx + 1, ryPx + 1, 1, rh - 2);
      ctx.fillRect(rxPx + rw - 2, ryPx + 1, 1, rh - 2);
      ctx.fillRect(rxPx + 2, ryPx + 2, 3, 1);
      ctx.fillRect(rxPx + rw - 5, ryPx + 2, 3, 1);
      ctx.fillRect(rxPx + 2, ryPx + rh - 3, 3, 1);
      ctx.fillRect(rxPx + rw - 5, ryPx + rh - 3, 3, 1);
    } else if (isHoveredEnemy) {
      const rw = room.cols * tile;
      const rh = room.rows * tile;
      const col =
        state.activeTargetMode === 'hacking'
          ? PALETTE.volleyLinkViolet
          : state.activeTargetMode === 'mind_control'
            ? '#d98be6'
            : state.activeTargetMode === 'teleporter_send'
              ? PALETTE.shieldCyan
              : state.activeTargetMode === 'teleporter_recall'
                ? PALETTE.reactorGreen
                : state.selectedWeaponSlot !== null
                  ? PALETTE.readyHot
                  : PALETTE.autoFireGold;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(rxPx + 1, ryPx + 1, rw - 2, rh - 2);
      ctx.fillStyle = col;
      ctx.fillRect(rxPx + 1, ryPx + 1, rw - 2, 1);
      ctx.fillRect(rxPx + 1, ryPx + rh - 2, rw - 2, 1);
      ctx.fillRect(rxPx + 1, ryPx + 1, 1, rh - 2);
      ctx.fillRect(rxPx + rw - 2, ryPx + 1, 1, rh - 2);
      ctx.fillRect(rxPx + 2, ryPx + 2, 3, 1);
      ctx.fillRect(rxPx + rw - 5, ryPx + 2, 3, 1);
      ctx.fillRect(rxPx + 2, ryPx + rh - 3, 3, 1);
      ctx.fillRect(rxPx + rw - 5, ryPx + rh - 3, 3, 1);
    }
  }

  // Layer 4C: Blast doors & outer airlocks
  const doorTierRow = Math.max(0, Math.min(3, getEffectiveDoorLevel(ship) - 1));
  const hasDoorH = hasSprite('door_horizontal');
  const hasDoorV = hasSprite('door_vertical');

  for (const doorBp of bp.doors) {
    const ds = doorStateMap.get(doorBp.id);
    const isOpen = Boolean(ds && (ds.open || ds.forcedOpenSec > 0));
    const isDamaged = Boolean(ds && ds.maxHp > 0 && ds.hp < ds.maxHp);
    const row = doorBp.isAirlock ? Math.max(1, doorTierRow) : doorTierRow;
    const col = isDamaged && !isOpen ? 3 : isOpen ? 2 : 0;
    const frame = row * 4 + col;
    const anchor = getDoorAnchorPx(ox, oy, doorBp);
    const hovered = ship.side === 'player' && ui.hoveredDoorId === doorBp.id;

    if (hovered && ui.hoverTooltip === undefined) {
      ctx.fillStyle = PALETTE.autoFireGold;
      if (doorBp.orientation === 'vertical') {
        ctx.fillRect(anchor.x - 4, anchor.y - 9, 8, 18);
      } else {
        ctx.fillRect(anchor.x - 9, anchor.y - 4, 18, 8);
      }
    }
    if (doorBp.orientation === 'vertical' && hasDoorV) {
      drawSprite1x(ctx, 'door_vertical', anchor.x, anchor.y, { frame });
    } else if (doorBp.orientation === 'horizontal' && hasDoorH) {
      drawSprite1x(ctx, 'door_horizontal', anchor.x, anchor.y, { frame });
    }
    // High-visibility amber airlock chevron pixels when sealed so outer vents read clearly
    if (doorBp.isAirlock && ship.side === 'player' && !isOpen) {
      ctx.fillStyle = PALETTE.deckAirlock;
      if (doorBp.orientation === 'vertical') {
        ctx.fillRect(anchor.x - 3, anchor.y - 1, 1, 2);
      } else {
        ctx.fillRect(anchor.x - 1, anchor.y - 3, 2, 1);
      }
    }
    // Hacking violet clamps (frames 0..1) and Prism crystalline stasis bars (frames 2..3)
    if (ds && (ds.hackLocked || ds.stasisLocked) && hasSprite('door_lock_overlay')) {
      const lockBase = ds.stasisLocked ? 2 : 0;
      const lockFrame = animFrame(state.tick, 4, 2, lockBase);
      if (doorBp.orientation === 'vertical') {
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(Math.round(anchor.x), Math.round(anchor.y));
        ctx.rotate(Math.PI / 2);
        drawSprite1x(ctx, 'door_lock_overlay', 0, 0, { frame: lockFrame });
        ctx.restore();
      } else {
        drawSprite1x(ctx, 'door_lock_overlay', anchor.x, anchor.y, { frame: lockFrame });
      }
      drawDoorLockFramePulse(ctx, anchor.x, anchor.y, doorBp.orientation, ds.hackLocked, ds.stasisLocked, state.tick);
    }
  }

  // Layer 5A: Crew (`20x24` calibrated species sheets, sorted by interpolated Y for clean foot overlap)
  const sortedCrew = [...ship.crew].sort(
    (a, b) => interpolateCoord(a.pos.prevY, a.pos.y, alpha) - interpolateCoord(b.pos.prevY, b.pos.y, alpha),
  );
  const selectedSet = new Set(state.selectedCrewIds);
  for (const member of sortedCrew) {
    if (member.hp <= 0) continue;
    if (ship.side === 'enemy' && member.owner === 'enemy' && member.mindControlledSec <= 0) {
      const rm = roomStateMap.get(member.roomId);
      if (rm && !rm.crewVisibleToPlayer) continue;
    }
    const key = `crew_${member.species}_sheet`;
    const cx = quantizeToGrid(interpolateCoord(member.pos.prevX, member.pos.x, alpha));
    const cy = quantizeToGrid(interpolateCoord(member.pos.prevY, member.pos.y, alpha));
    const isSelected = member.owner === 'player' && selectedSet.has(member.id);
    const isMindControlled = member.mindControlledSec > 0;
    const isHostileMarker = isMindControlled || (member.owner === 'enemy' && ship.side === 'player');
    const isFriendlyBoarder = member.owner === 'player' && ship.side === 'enemy';

    if (isSelected) {
      ctx.fillStyle = PALETTE.reactorGreen;
      ctx.fillRect(cx - 8, cy - 1, 16, 2);
      ctx.fillRect(cx - 9, cy - 20, 3, 1);
      ctx.fillRect(cx - 9, cy - 20, 1, 3);
      ctx.fillRect(cx + 6, cy - 20, 3, 1);
      ctx.fillRect(cx + 8, cy - 20, 1, 3);
    } else if (isFriendlyBoarder) {
      ctx.fillStyle = PALETTE.shieldCyan;
      ctx.fillRect(cx - 8, cy - 1, 16, 2);
    } else if (isMindControlled) {
      ctx.fillStyle = '#d98be6';
      ctx.fillRect(cx - 8, cy - 1, 16, 2);
    } else if (isHostileMarker) {
      ctx.fillStyle = PALETTE.damageRed;
      ctx.fillRect(cx - 8, cy - 1, 16, 2);
    }

    if (SPECIES_SPECS[member.species].bonusSystemPower > 0 && member.owner === 'player') {
      ctx.fillStyle = '#b8f25c';
      ctx.fillRect(cx - 7, cy - 18, 2, 1);
      ctx.fillRect(cx + 5, cy - 18, 2, 1);
    }

    if (hasSprite(key)) {
      const animKey = crewAnimNameForState(member.action, member.facing);
      const range = CREW_ANIM_MAP[animKey] ?? CREW_SHEET_LAYOUT.animations[0]!;
      const frame =
        member.action === 'idle'
          ? animFrame(state.tick, 2, 2, 0)
          : animFrame(state.tick, range.fps, range.count, range.startFrame);
      const desiredCrewFacing: 'right' | 'left' = member.facing === 'w' ? 'left' : 'right';
      const flipX = member.action === 'walking' ? false : shouldFlipXForFacing(key, desiredCrewFacing);
      drawSprite1x(ctx, key, cx, cy, { frame, flipX });
    }

    if (isMindControlled) {
      const mcX = cx - 4;
      const mcY = cy - 29;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(mcX - 1, mcY - 1, 9, 7);
      drawPixelText(ctx, 'MC', mcX, mcY, '#d98be6', false);
    }

    // Crisp pixel health bar over injured, selected, fighting, mind-controlled, or hostile crew
    if (member.hp < member.maxHp || isSelected || isFriendlyBoarder || isMindControlled || member.owner === 'enemy') {
      const ratio = Math.max(0, Math.min(1, member.hp / member.maxHp));
      const bw = 14;
      const bx = cx - 7;
      const by = cy - 23;
      const fillW = Math.max(1, Math.round((bw - 2) * ratio));
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(bx, by, bw, 3);
      ctx.fillStyle = '#141921';
      ctx.fillRect(bx + 1, by + 1, bw - 2, 1);
      ctx.fillStyle = isMindControlled
        ? '#e39ef0'
        : member.owner === 'enemy'
          ? PALETTE.readyHot
          : ratio > 0.5
            ? PALETTE.reactorGreen
            : ratio > 0.25
              ? PALETTE.hullWarn
              : PALETTE.damageRed;
      ctx.fillRect(bx + 1, by + 1, fillW, 1);
      if (fillW >= 3 && ratio > 0.25 && member.owner === 'player') {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
        ctx.fillRect(bx + 1, by + 1, 2, 1);
      }
    }
  }

  // Layer 5A-2: Interior drones (System Repair Bot & Boarding Drone via `drone_interior_strip`)
  if (hasSprite('drone_interior_strip')) {
    for (const drone of state.activeDrones) {
      if (drone.kind !== 'interior' || drone.aboardShip !== ship.side || drone.hp <= 0) continue;
      const dbp = getDroneBlueprint(drone.blueprintId);
      const dx = quantizeToGrid(interpolateCoord(drone.pos.prevX, drone.pos.x, alpha));
      const dy = quantizeToGrid(interpolateCoord(drone.pos.prevY, drone.pos.y, alpha));
      const frame =
        drone.action === 'idle'
          ? dbp.interiorRow * 4
          : animFrame(state.tick + drone.id * 3, 6, 4, dbp.interiorRow * 4);
      const flipX = shouldFlipXForFacing('drone_interior_strip', drone.facing === 'w' ? 'left' : 'right');
      drawSprite1x(ctx, 'drone_interior_strip', dx, dy, { frame, flipX });
      const ratio = Math.max(0, Math.min(1, drone.hp / drone.maxHp));
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(dx - 7, dy - 18, 14, 3);
      ctx.fillStyle = drone.owner === 'player' ? PALETTE.shieldCyan : PALETTE.readyHot;
      ctx.fillRect(dx - 6, dy - 17, Math.max(1, Math.round(12 * ratio)), 1);
    }
  }

  // Layer 5B: Active tile fires & hull breaches
  const hasFire = hasSprite('vfx_fire_tile');
  const hasBreach = hasSprite('vfx_breach_tile');
  for (const room of bp.rooms) {
    const rmState = roomStateMap.get(room.id);
    if (!rmState) continue;
    const rxPx = ox + room.gridX * tile;
    const ryPx = oy + room.gridY * tile;
    for (const t of rmState.tiles) {
      const gx = t.tileIndex % room.cols;
      const gy = Math.floor(t.tileIndex / room.cols);
      const tx = rxPx + gx * tile;
      const ty = ryPx + gy * tile;
      if (t.breach > 0 && hasBreach) {
        drawSprite1x(ctx, 'vfx_breach_tile', tx, ty, {
          frame: animFrame(state.tick + room.id * 3, 4, 4),
          useAnchor: false,
        });
        if (t.breach < 99.5) {
          const sealedFrac = Math.max(0, Math.min(1, (100 - t.breach) / 100));
          ctx.fillStyle = PALETTE.ink;
          ctx.fillRect(tx + 4, ty + 3, tile - 8, 3);
          ctx.fillStyle = PALETTE.batteryAmber;
          ctx.fillRect(tx + 5, ty + 4, Math.max(1, Math.round((tile - 10) * sealedFrac)), 1);
        }
      }
      if (t.fire > 0 && hasFire) {
        drawSprite1x(ctx, 'vfx_fire_tile', tx, ty, {
          frame: animFrame(state.tick + room.id * 5 + t.tileIndex * 2, 10, 6),
          useAnchor: false,
        });
      }
    }
  }

  // Layer 5C: Short-lived glowing beam ember scorches left across recently sliced deck seams
  const activeBeamIds = new Set(state.beams.map((b) => b.id));
  drawLingeringBeamScorches(ctx, state.tick, state.mode, ship.side, 0, activeBeamIds);

  // Layer 5D: Stepped ember sparks & electrical short-circuits from sheared Dreadnought wings (Phase 2 & 3)
  if (bp.role === 'boss') {
    const bossPhase = getFlagshipPhaseFromBlueprintId(ship.blueprintId);
    if (bossPhase === 2 || bossPhase === 3) {
      drawFlagshipShearedWingSparks(ctx, bossPhase, ox, oy, state.tick);
    }
  }

  // Layer 6: Hull Weapons / Turrets (respecting manifest `facing` + crisp charge-ready LED pip)
  for (const slot of ship.weapons) {
    const wbp = getWeaponBlueprint(slot.blueprintId);
    const sprite = getSprite(wbp.spriteSlotId);
    if (!sprite || !hasSprite(wbp.spriteSlotId)) continue;
    const mnt = getHardpointMountPx(bp, ox, oy, slot.slotIndex);
    const flipX = shouldFlipXForFacing(wbp.spriteSlotId, desiredFacing);
    const recoilShift = getInterpolatedWeaponRecoilShift(state, ship, slot, bp.facing, alpha);
    const drawX = quantizeToGrid(mnt.x + recoilShift);
    const drawY = quantizeToGrid(mnt.y);
    const frame = weaponFrameForSlot(slot, sprite.frames);

    // Armored pylon strut connecting turret mount base toward hull centerline (boss artillery bolts flush horizontally)
    if (wbp.spriteSlotId !== 'wpn_boss_artillery') {
      const strutDir = drawY < hullCy ? 1 : -1;
      const strutLen = 9;
      const strutX = Math.round(mnt.x) - 3;
      const strutY = strutDir > 0 ? drawY : drawY - strutLen;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(strutX, strutY, 6, strutLen);
      ctx.fillStyle = ship.side === 'player' ? '#3b4754' : '#472529';
      ctx.fillRect(strutX + 1, strutY + 1, 4, strutLen - 2);
      ctx.fillStyle = ship.side === 'player' ? '#56647a' : '#66363c';
      ctx.fillRect(strutX + 1, strutY + 1, 1, strutLen - 2);
    }

    drawSprite1x(ctx, wbp.spriteSlotId, drawX, drawY, {
      frame,
      flipX,
      flipY: mnt.mirrorY,
    });

    // High-contrast ready-light LED pip anchored via manifest `readyLightAnchor`
    const anchor = sprite.readyLightAnchor ?? { x: Math.floor(sprite.frameWidth / 2), y: 4 };
    const offX = anchor.x - sprite.anchorX;
    const offY = anchor.y - sprite.anchorY;
    const lx = drawX + (flipX ? -offX : offX);
    const ly = drawY + (mnt.mirrorY ? -offY : offY);
    const pipColor =
      slot.readyLight === 'firing'
        ? '#ffffff'
        : slot.readyLight === 'ready'
          ? ship.side === 'player'
            ? PALETTE.readyFriendly
            : PALETTE.readyHot
          : slot.readyLight === 'almost_ready'
            ? PALETTE.readyWarn
            : slot.readyLight === 'ionized'
              ? PALETTE.ionAzure
              : slot.readyLight === 'charging'
                ? '#4c7ea8'
                : PALETTE.readyOff;

    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(lx - 2, ly - 2, 5, 4);
    ctx.fillStyle = pipColor;
    ctx.fillRect(lx - 1, ly - 1, 3, 2);

    const mAnchor = sprite.muzzleAnchor ?? { x: sprite.facing === 'left' ? 2 : sprite.frameWidth - 2, y: Math.floor(sprite.frameHeight / 2) };
    const mOffX = mAnchor.x - sprite.anchorX;
    const mOffY = mAnchor.y - sprite.anchorY;
    const mx = drawX + (flipX ? -mOffX : mOffX);
    const my = drawY + (mnt.mirrorY ? -mOffY : mOffY);
    const prevRecoil = state.weaponPrevRecoil?.[ship.side]?.[slot.slotIndex] ?? slot.recoilFrame;
    drawWeaponMuzzleAndReadyPulse(ctx, mx, my, lx, ly, bp.facing, slot, wbp.family, ship.side, state.tick, alpha, prevRecoil);
  }

  // Targeted enemy room locked weapon reticles (rendered inside enemy pane so players see volley locks)
  if (ship.side === 'enemy') {
    for (const pw of state.player.weapons) {
      if (!pw.powered || pw.targetRoomId === null) continue;
      const room = bp.rooms.find((r) => r.id === pw.targetRoomId);
      if (!room) continue;
      const wbp = getWeaponBlueprint(pw.blueprintId);
      const lockColor = pw.autoFire || state.globalAutoFire ? PALETTE.autoFireGold : PALETTE.readyHot;

      if (wbp.family === 'beam' && pw.targetPoint && pw.beamEndPoint) {
        drawDashedPixelLine(ctx, pw.targetPoint.x, pw.targetPoint.y, pw.beamEndPoint.x, pw.beamEndPoint.y, lockColor, 3, 2);
        ctx.fillStyle = lockColor;
        ctx.fillRect(Math.round(pw.targetPoint.x) - 2, Math.round(pw.targetPoint.y) - 2, 5, 5);
        ctx.fillRect(Math.round(pw.beamEndPoint.x) - 1, Math.round(pw.beamEndPoint.y) - 1, 3, 3);
      } else {
        const center = getRoomCenterPx(ox, oy, room);
        const shift = (pw.slotIndex - 0.5) * 6;
        const rx = Math.round(center.x + shift);
        const ry = Math.round(center.y);
        ctx.fillStyle = PALETTE.ink;
        ctx.fillRect(rx - 6, ry - 6, 13, 13);
        ctx.fillStyle = lockColor;
        ctx.fillRect(rx - 5, ry - 5, 11, 1);
        ctx.fillRect(rx - 5, ry + 5, 11, 1);
        ctx.fillRect(rx - 5, ry - 5, 1, 11);
        ctx.fillRect(rx + 5, ry - 5, 1, 11);
        ctx.fillStyle = 'rgba(0,0,0,0.8)';
        ctx.fillRect(rx - 4, ry - 4, 9, 9);
        drawPixelText(ctx, `${pw.slotIndex + 1}`, rx - 1, ry - 2, lockColor, false);
      }
    }
  }

  // Layer 7: Pixel-stepped concentric shield bubbles & Dreadnought Phase 3 Super-Shield lattice
  drawShieldLayers(ctx, ship, state.tick, isFlagshipBlueprintId(ship.blueprintId) ? state.flagship.maxOvershieldHp : 0, shieldChargeSweepT);

  // Optional `hitPlaneX` tactical boundary guide (toggled via F9 or H)
  if (state.playtest.showHitPlanes) {
    const mode = state.isBossEncounter ? HUD_LAYOUT.combatModes.boss : HUD_LAYOUT.combatModes.standard;
    const pane = ship.side === 'player' ? mode.playerPane : mode.enemyPane;
    const planeX = ship.boundary.hullHitPlaneX;
    const col = ship.side === 'player' ? PALETTE.shieldCyan : PALETTE.readyHot;
    for (let y = pane.y + 8; y < pane.y + pane.h - 8; y += 5) {
      ctx.fillStyle = col;
      ctx.fillRect(planeX, y, 1, 2);
    }
    drawPixelText(ctx, 'HITX', ship.side === 'player' ? planeX - 18 : planeX + 3, pane.y + 6, col);
  }
  ctx.restore();
}

function drawOrbitalDronesAndHackingPods(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  alpha: number,
  shifts: ViewportShipShifts,
  layout: HudLayoutSpec,
): void {
  // Orbital drones & in-flight boarding pods
  for (const drone of state.activeDrones) {
    if (drone.kind === 'interior') continue;
    const pose = getInterpolatedDronePose(state, drone, alpha, shifts, layout);
    const dx = pose.x;
    const dy = pose.y;
    const dbp = getDroneBlueprint(drone.blueprintId);
    const desired: 'right' | 'left' = drone.facing === 'w' ? 'left' : 'right';
    if (drone.kind === 'boarding_pod') {
      if (hasSprite('drone_interior_strip')) {
        drawSprite1x(ctx, 'drone_interior_strip', dx, dy, {
          frame: 8,
          flipX: shouldFlipXForFacing('drone_interior_strip', desired),
        });
      }
      continue;
    }
    const ownerShip = drone.owner === 'player' ? state.player : state.enemy;
    const powered = Boolean(drone.isSurgeDrone || (drone.slotIndex >= 0 && ownerShip?.drones[drone.slotIndex]?.powered));
    const slotKey = hasSprite(dbp.spriteSlotId) ? dbp.spriteSlotId : 'drone_orbital_strip';
    if (!hasSprite(slotKey)) continue;
    const thrusterOn = powered && (drone.fireFlashSec > 0 || (Math.floor((state.tick + drone.id * 5) / 6) & 1) === 1);
    const frame = dbp.orbitalFramePair * 2 + (thrusterOn ? 1 : 0);
    const flipX = shouldFlipXForFacing(slotKey, desired);
    if (!powered) {
      ctx.save();
      ctx.globalAlpha = 0.52;
      drawSprite1x(ctx, slotKey, dx, dy, { frame: dbp.orbitalFramePair * 2, flipX });
      ctx.restore();
    } else {
      if (drone.isSurgeDrone) {
        ctx.fillStyle = (Math.floor(state.tick / 6) & 1) === 0 ? 'rgba(255, 120, 44, 0.36)' : 'rgba(255, 64, 64, 0.24)';
        ctx.fillRect(dx - 10, dy - 8, 20, 16);
      }
      drawSprite1x(ctx, slotKey, dx, dy, { frame, flipX });
    }
    const tag = drone.isSurgeDrone ? 'SRG' : dbp.shortCode;
    const tw = measurePixelText(tag);
    const tagX = Math.max(layout.combatField.x + 6, Math.min(layout.viewport.w - 6 - tw, dx - Math.floor(tw / 2)));
    const tagY = Math.max(layout.combatField.y + 5, Math.min(layout.bottomBar.y - 12, dy + 8));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
    ctx.fillRect(tagX - 1, tagY, tw + 2, 7);
    drawPixelText(
      ctx,
      tag,
      tagX,
      tagY + 1,
      drone.isSurgeDrone ? PALETTE.autoFireGold : drone.owner === 'player' ? PALETTE.shieldCyan : PALETTE.readyHot,
      false,
    );
  }

  // Hacking pods (`drone_hacking_pod` — flight cone, latched arms, pulsing arc)
  const drawHackPod = (side: ShipSide, link: HackingLinkState | null, flipX: boolean): void => {
    if (!link || !hasSprite('drone_hacking_pod')) return;
    const targetSide: ShipSide = side === 'player' ? 'enemy' : 'player';
    const baseRawX = interpolateCoord(link.pos.prevX, link.pos.x, alpha);
    const baseRawY = interpolateCoord(link.pos.prevY, link.pos.y, alpha);
    const projected =
      link.phase === 'in_flight'
        ? projectCrossShipPoint(baseRawX, baseRawY, side, targetSide, shifts, state.isBossEncounter)
        : {
            x: baseRawX + (targetSide === 'player' ? shifts.player.x : shifts.enemy.x),
            y: baseRawY + (targetSide === 'player' ? shifts.player.y : shifts.enemy.y),
          };
    const hx = quantizeToGrid(projected.x);
    const hy = quantizeToGrid(projected.y);
    const frame =
      link.phase === 'in_flight'
        ? 0
        : link.phase === 'pulsing'
          ? animFrame(state.tick, 8, 2, 2)
          : 1;
    if (link.phase === 'pulsing') {
      ctx.fillStyle = 'rgba(180, 122, 255, 0.35)';
      ctx.fillRect(hx - 10, hy - 9, 20, 18);
    }
    drawSprite1x(ctx, 'drone_hacking_pod', hx, hy, { frame, flipX });
    if (link.phase === 'pulsing' || link.phase === 'latched') {
      const lbl = link.phase === 'pulsing' ? 'HACK!' : 'LOCK';
      const lw = measurePixelText(lbl);
      const lx = Math.max(layout.combatField.x + 6, Math.min(layout.viewport.w - 6 - lw, hx - Math.floor(lw / 2)));
      const ly = Math.max(layout.combatField.y + 5, hy - 14);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.fillRect(lx - 1, ly, lw + 2, 7);
      drawPixelText(ctx, lbl, lx, ly + 1, PALETTE.volleyLinkViolet, false);
    }
  };
  drawHackPod('player', state.hackingState.player, false);
  drawHackPod('enemy', state.hackingState.enemy, true);
}

function drawProjectilesBeamsAndEffects(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  alpha: number,
  shakeX: number,
  shakeY: number,
  shifts: ViewportShipShifts,
  layout: HudLayoutSpec,
): void {
  drawOrbitalDronesAndHackingPods(ctx, state, alpha, shifts, layout);

  // Active beam sweeps (sub-tick interpolated tip progress + coupled hull/turret recoil)
  for (const beam of state.beams) {
    const attacker = beam.sourceSide === 'player' ? state.player : state.enemy;
    const attackerShift = beam.sourceSide === 'player' ? shifts.player : shifts.enemy;
    const targetShift = beam.targetSide === 'player' ? shifts.player : shifts.enemy;
    const attackerBp = attacker ? getHullBlueprint(attacker.blueprintId) : null;
    const beamSlotIdx = attacker
      ? Math.max(0, attacker.weapons.findIndex((w) => getWeaponBlueprint(w.blueprintId).family === 'beam'))
      : 0;
    const beamSlot = attacker?.weapons[beamSlotIdx];
    const attackerRecoilX = attacker ? getInterpolatedHullRecoilX(state, attacker.side, alpha).x : 0;
    const turretRecoilX =
      attacker && attackerBp && beamSlot
        ? getInterpolatedWeaponRecoilShift(state, attacker, beamSlot, attackerBp.facing, alpha)
        : 0;
    const rawMuzzle: Point2 =
      attacker && attackerBp
        ? getHardpointMuzzlePx(attackerBp, attacker.originX + attackerShift.x, attacker.originY + attackerShift.y, beamSlotIdx)
        : { x: (beam.sourceSide === 'player' ? 320 : 440) + attackerShift.x, y: 150 + attackerShift.y };
    const muzzleX = quantizeToGrid(rawMuzzle.x + attackerRecoilX + turretRecoilX);
    const muzzleY = quantizeToGrid(rawMuzzle.y);
    const targetRecoilX = getInterpolatedHullRecoilX(state, beam.targetSide, alpha).x;
    const prevProg = state.beamPrevProgressById?.[beam.id] ?? beam.progress;
    const interpProg = interpolateCoord(prevProg, beam.progress, alpha);
    const startX = beam.startPoint.x + targetShift.x + targetRecoilX;
    const startY = beam.startPoint.y + targetShift.y;
    const tipX = startX + (beam.endPoint.x - beam.startPoint.x) * interpProg;
    const tipY = startY + (beam.endPoint.y - beam.startPoint.y) * interpProg;

    // Drawn path scar along swept segment
    drawPixelLine(ctx, startX, startY, tipX, tipY, '#47120e', 3);
    drawPixelLine(ctx, startX, startY, tipX, tipY, '#ff6838', 1);
    // Emitter beam ribbon from hull muzzle to active cutting tip
    drawPixelLine(ctx, muzzleX, muzzleY, tipX, tipY, '#d93626', 5);
    drawPixelLine(ctx, muzzleX, muzzleY, tipX, tipY, '#ff9d3b', 3);
    drawPixelLine(ctx, muzzleX, muzzleY, tipX, tipY, '#fff6c7', 1);
    const targetShip = beam.targetSide === 'player' ? state.player : state.enemy;
    const targetBp = targetShip ? getHullBlueprint(targetShip.blueprintId) : null;
    drawActiveBeamHoney(
      ctx,
      beam.id,
      beam.targetSide,
      targetBp,
      (targetShip?.originX ?? 0) + targetShift.x,
      (targetShip?.originY ?? 0) + targetShift.y,
      muzzleX,
      muzzleY,
      startX,
      startY,
      tipX,
      tipY,
      targetRecoilX,
      state.tick,
    );
    // Cutting flash square (exact 5x5 #ffffff at quantized cutting tip)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(quantizeToGrid(tipX) - 2, quantizeToGrid(tipY) - 2, 5, 5);
  }

  // Teleporting bomb fuses
  for (const bomb of state.bombs) {
    if (hasSprite('proj_bomb_core')) {
      const targetRecoilX = getInterpolatedHullRecoilX(state, bomb.targetSide, alpha).x;
      const targetShift = bomb.targetSide === 'player' ? shifts.player : shifts.enemy;
      const ratio = 1 - bomb.fuseSec / Math.max(0.01, bomb.maxFuseSec);
      const frame = Math.min(5, Math.floor(ratio * 6));
      drawSprite1x(ctx, 'proj_bomb_core', bomb.x + targetShift.x + targetRecoilX, bomb.y + targetShift.y, { frame });
    }
  }

  // In-flight projectiles snapped strictly to integer framebuffer coordinates
  for (const proj of state.projectiles) {
    const baseRawX = interpolateCoord(proj.pos.prevX, proj.pos.x, alpha);
    const baseRawY = interpolateCoord(proj.pos.prevY, proj.pos.y, alpha);
    const projected = projectProjectilePoint(proj, baseRawX, baseRawY, shifts, state.isBossEncounter);
    const px = quantizeToGrid(projected.x);
    const py = quantizeToGrid(projected.y);
    if (!hasSprite(proj.spriteSlotId)) continue;
    const desired: 'right' | 'left' = proj.vx >= 0 ? 'right' : 'left';
    const flipX = shouldFlipXForFacing(proj.spriteSlotId, desired);
    const frame =
      proj.spriteSlotId === 'proj_laser_bolt'
        ? proj.sourceSide === 'player'
          ? 1
          : 0
        : animFrame(state.tick + proj.id * 2, 12, getSprite(proj.spriteSlotId)?.frames ?? 1);

    drawProjectileTracer(ctx, px, py, proj.vx, proj.vy, proj.family, proj.sourceSide, proj.dodged, state.tick, proj.id);

    if (proj.dodged) {
      ctx.save();
      ctx.globalAlpha = 0.42;
      drawSprite1x(ctx, proj.spriteSlotId, px, py, { frame, flipX });
      ctx.restore();
    } else {
      drawSprite1x(ctx, proj.spriteSlotId, px, py, { frame, flipX });
    }
  }

  // Timed explosions, shield hex ripples, ion sparks & clamped floating pixel callouts
  for (const fx of state.effects) {
    drawEffect(ctx, fx, alpha, state, shakeX, shakeY, shifts, layout);
  }
}

function drawEffect(
  ctx: CanvasRenderingContext2D,
  fx: VisualEffectState,
  alpha: number,
  state: SimState,
  shakeX: number,
  shakeY: number,
  shifts: ViewportShipShifts,
  layout: HudLayoutSpec,
): void {
  const isBossEncounter = state.isBossEncounter;
  const iAge = interpolateCoord(fx.prevAgeSec ?? fx.ageSec, fx.ageSec, alpha);
  const ratio = Math.max(0, Math.min(0.999, iAge / Math.max(0.01, fx.durationSec)));
  const baseRawX = interpolateCoord(fx.prevX ?? fx.x, fx.x, alpha);
  const baseRawY = interpolateCoord(fx.prevY ?? fx.y, fx.y, alpha);
  const projected = projectEffectPoint(baseRawX, baseRawY, shifts, isBossEncounter);
  const rawX = projected.x;
  const rawY = projected.y;
  const x = quantizeToGrid(rawX);
  const y = quantizeToGrid(rawY);
  if (fx.kind === 'shield_ripple') {
    const pCenter = state.player.boundary.shieldEllipse.cx;
    const eShip = state.enemy;
    const hitIsEnemy =
      eShip !== null && Math.abs(baseRawX - eShip.boundary.shieldEllipse.cx) < Math.abs(baseRawX - pCenter);
    const hitShip = hitIsEnemy
      ? shiftShipSnapshot(eShip!, shifts.enemy)
      : shiftShipSnapshot(state.player, shifts.player);
    drawShieldHexImpactRipple(ctx, fx, ratio, x, y, hitShip);
    if (hasSprite('vfx_shield_ripple')) {
      drawSprite1x(ctx, 'vfx_shield_ripple', x, y, { frame: Math.floor(ratio * 4), flipX: fx.flipX });
    }
    return;
  }
  if (fx.kind === 'explosion') {
    drawImpactBurstHoney(ctx, 'explosion', x, y, ratio, fx.color, fx.id);
    if (hasSprite('vfx_explosion_small')) {
      drawSprite1x(ctx, 'vfx_explosion_small', x, y, { frame: Math.floor(ratio * 5) });
    }
    return;
  }
  if (fx.kind === 'ion_spark') {
    if (hasSprite('vfx_ion_spark')) {
      drawSprite1x(ctx, 'vfx_ion_spark', x, y, { frame: Math.floor(ratio * 4) });
    }
    drawImpactBurstHoney(ctx, 'ion_spark', x, y, ratio, fx.color, fx.id);
    return;
  }
  if (fx.kind === 'teleport_column' && hasSprite('vfx_teleport_column')) {
    drawSprite1x(ctx, 'vfx_teleport_column', x, y, { frame: Math.floor(ratio * 6) });
    return;
  }
  if (fx.kind === 'intercept_beam' && fx.endX !== undefined && fx.endY !== undefined) {
    const endProj = projectEffectPoint(fx.endX, fx.endY, shifts, isBossEncounter);
    drawPixelLine(ctx, x, y, endProj.x, endProj.y, '#1f6e38', 3);
    drawPixelLine(ctx, x, y, endProj.x, endProj.y, fx.color, 1);
    return;
  }
  if (fx.kind === 'miss' && hasSprite('vfx_miss_callout')) {
    const sp = getSprite('vfx_miss_callout')!;
    const rect = computeClampedCalloutRect(rawX, rawY, sp.frameWidth, sp.frameHeight, isBossEncounter, shakeX, shakeY, layout);
    const { textAlpha } = computeCalloutAlphas(ratio);
    if (textAlpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = textAlpha;
    drawSprite1x(ctx, 'vfx_miss_callout', rect.x, rect.y, { frame: 0, useAnchor: false });
    ctx.restore();
    return;
  }
  if (fx.text.length > 0) {
    const tw = measurePixelText(fx.text);
    const rect = computeClampedCalloutRect(rawX, rawY, tw + 1, 6, isBossEncounter, shakeX, shakeY, layout);
    const { textAlpha, shadowRelativeAlpha } = computeCalloutAlphas(ratio);
    if (textAlpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = textAlpha;
    drawPixelTextOutlined(ctx, fx.text, rect.x, rect.y, fx.color, shadowRelativeAlpha);
    ctx.restore();
  }
}

function drawTopBar(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, layout: HudLayoutSpec): void {
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(0, 0, layout.topBar.w, layout.topBar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(0, layout.topBar.h - 2, layout.topBar.w, 2);

  const s = layout.topSections;
  const p = state.player;
  const hullRatio = p.hull / Math.max(1, p.maxHull);
  const hullColor = hullRatio > 0.55 ? PALETTE.hullGood : hullRatio > 0.28 ? PALETTE.hullWarn : PALETTE.hullCrit;

  drawBevelPanel(ctx, s.hullPanel);
  drawPixelText(ctx, 'HULL', s.hullPanel.x + 5, s.hullPanel.y + 5, PALETTE.textMuted);
  if (state.playtest.godMode) {
    drawPixelText(ctx, 'GOD', s.hullPanel.x + 28, s.hullPanel.y + 5, PALETTE.autoFireGold);
  }
  const shipChip = getTopBarShipButtonRect(layout);
  const shipActive = state.mode === 'ship_upgrade';
  drawRetroButton(ctx, shipChip, {
    fill: shipActive ? '#3f3518' : '#242c3a',
    topEdge: shipActive ? PALETTE.autoFireGold : '#9c864e',
    hovered: ui.pointerInside && pointInRect(ui.pointerX, ui.pointerY, shipChip),
    shadowPx: 1,
    outlinePx: 1,
  });
  const shipLbl = shipChip.w >= 42 ? 'SHIP[U]' : 'SHIP';
  drawPixelText(
    ctx,
    shipLbl,
    shipChip.x + Math.floor((shipChip.w - measurePixelText(shipLbl)) / 2),
    shipChip.y + 3,
    shipActive ? PALETTE.autoFireGold : '#e6d39c',
    false,
  );

  const helpChip = getTopBarHelpButtonRect(layout);
  const helpActive = Boolean(ui.helpOpen);
  drawRetroButton(ctx, helpChip, {
    fill: helpActive ? '#1b3d4f' : '#212b38',
    topEdge: helpActive ? PALETTE.textBlueOption : PALETTE.shieldCyan,
    hovered: ui.pointerInside && pointInRect(ui.pointerX, ui.pointerY, helpChip),
    shadowPx: 1,
    outlinePx: 1,
  });
  const helpLbl = helpChip.w >= 42 ? '[?]HELP' : 'HELP';
  drawPixelText(
    ctx,
    helpLbl,
    helpChip.x + Math.floor((helpChip.w - measurePixelText(helpLbl)) / 2),
    helpChip.y + 3,
    PALETTE.textBlueOption,
    false,
  );

  const optChip = getTopBarSettingsButtonRect(layout);
  const optActive = Boolean(ui.settingsOpen);
  drawRetroButton(ctx, optChip, {
    fill: optActive ? '#473618' : '#232938',
    topEdge: optActive ? PALETTE.autoFireGold : '#a88d48',
    hovered: ui.pointerInside && pointInRect(ui.pointerX, ui.pointerY, optChip),
    shadowPx: 1,
    outlinePx: 1,
  });
  const optLbl = optChip.w >= 38 ? '[O]OPT' : 'OPT';
  drawPixelText(
    ctx,
    optLbl,
    optChip.x + Math.floor((optChip.w - measurePixelText(optLbl)) / 2),
    optChip.y + 3,
    PALETTE.autoFireGold,
    false,
  );

  const hullStr = `${String(p.hull).padStart(2, '0')}/${p.maxHull}`;
  drawPixelText(ctx, hullStr, s.hullPanel.x + s.hullPanel.w - measurePixelText(hullStr) - 5, s.hullPanel.y + 5, hullColor);
  const isWideHull = s.hullPanel.w >= 216;
  const hullPipStep = isWideHull ? 6 : 5;
  const hullPipW = isWideHull ? 5 : 4;
  const totalHullTrack = p.maxHull * hullPipStep + Math.floor((p.maxHull - 1) / 5) * 4;
  const hullStartX = s.hullPanel.x + Math.floor((s.hullPanel.w - totalHullTrack) / 2);
  for (let i = 0; i < p.maxHull; i += 1) {
    const groupGap = Math.floor(i / 5) * 4;
    const px = hullStartX + i * hullPipStep + groupGap;
    const py = s.hullPanel.y + 14;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(px, py, hullPipW, 10);
    ctx.fillStyle = i < p.hull ? hullColor : PALETTE.ironDark;
    ctx.fillRect(px + 1, py + 1, hullPipW - 2, 8);
  }

  // Shields panel (cyan bubbles + lime overshield pips when Shield Overcharger is active)
  drawBevelPanel(ctx, s.shieldPanel);
  drawPixelText(ctx, p.overshieldHp > 0 ? `SHD+${p.overshieldHp}` : 'SHIELD', s.shieldPanel.x + 5, s.shieldPanel.y + 5, p.overshieldHp > 0 ? PALETTE.overshieldLime : PALETTE.textMuted);
  const shdStep = s.shieldPanel.w >= 94 ? 22 : 19;
  const shdW = s.shieldPanel.w >= 94 ? 18 : 16;
  const shdStartX = s.shieldPanel.x + Math.floor((s.shieldPanel.w - (4 * shdStep - (shdStep - shdW))) / 2);
  for (let b = 0; b < 4; b += 1) {
    const bx = shdStartX + b * shdStep;
    const by = s.shieldPanel.y + 13;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, by, shdW, 10);
    const active = b < p.shieldBubbles;
    const charging = b === p.shieldBubbles && b < p.maxShieldBubbles;
    const capped = b < p.maxShieldBubbles;
    ctx.fillStyle = active ? PALETTE.shieldCyan : capped ? '#192a38' : '#12161d';
    ctx.fillRect(bx + 1, by + 1, shdW - 2, 8);
    if (active) {
      ctx.fillStyle = '#c5f2ff';
      ctx.fillRect(bx + 2, by + 2, 5, 2);
    } else if (charging) {
      ctx.fillStyle = '#3c96c7';
      ctx.fillRect(bx + 1, by + 1, Math.round((shdW - 2) * p.shieldRechargeRatio), 8);
    }
  }

  // Resources & live evade readout
  drawBevelPanel(ctx, s.resourcePanel);
  const hasMicro = hasSprite('icons_hud_micro');
  const resCol2X = s.resourcePanel.x + Math.floor(s.resourcePanel.w / 2) + 4;
  if (hasMicro) {
    drawSprite1x(ctx, 'icons_hud_micro', s.resourcePanel.x + 11, s.resourcePanel.y + 9, { frame: 16 });
    drawSprite1x(ctx, 'icons_hud_micro', s.resourcePanel.x + 11, s.resourcePanel.y + 21, { frame: 17 });
    drawSprite1x(ctx, 'icons_hud_micro', resCol2X, s.resourcePanel.y + 9, { frame: 18 });
    drawSprite1x(ctx, 'icons_hud_micro', resCol2X, s.resourcePanel.y + 21, { frame: 21 });
  }
  drawPixelText(ctx, String(state.fuel).padStart(2, '0'), s.resourcePanel.x + 21, s.resourcePanel.y + 7, state.fuel <= 2 ? PALETTE.damageRed : PALETTE.textPrimary);
  drawPixelText(ctx, String(state.ordnance).padStart(2, '0'), s.resourcePanel.x + 21, s.resourcePanel.y + 19, PALETTE.batteryAmber);
  drawPixelText(ctx, String(state.droneParts).padStart(2, '0'), resCol2X + 10, s.resourcePanel.y + 7, PALETTE.shieldCyan);
  drawPixelText(ctx, `${p.dodgePct}%`, resCol2X + 10, s.resourcePanel.y + 19, p.cloakedSec > 0 ? PALETTE.textBlueOption : PALETTE.reactorGreen);

  // Scrap counter
  drawBevelPanel(ctx, s.scrapPanel);
  const compactScrap = s.scrapPanel.w < 78;
  drawPixelText(ctx, 'SCRAP', s.scrapPanel.x + (compactScrap ? 5 : 6), s.scrapPanel.y + 5, PALETTE.textMuted);
  const scrapStr = compactScrap ? String(state.scrap).padStart(3, '0') : String(state.scrap).padStart(4, '0');
  if (hasMicro) {
    drawSprite1x(ctx, 'icons_hud_micro', s.scrapPanel.x + (compactScrap ? 9 : 12), s.scrapPanel.y + 19, { frame: 19 });
    drawPixelText(ctx, scrapStr, s.scrapPanel.x + (compactScrap ? 16 : 21), s.scrapPanel.y + 17, PALETTE.autoFireGold);
  } else {
    drawPixelText(ctx, scrapStr, s.scrapPanel.x + 6, s.scrapPanel.y + 17, PALETTE.autoFireGold);
  }

  // Speed, FPS cap cycle (`30/60/90/120/MAX`), & tactical pause buttons
  drawBevelPanel(ctx, s.speedPanel);
  const modeLabel = state.paused ? 'PAUSED' : state.activeSpeed === 0.5 ? '.5X RUN' : `${state.activeSpeed}X RUN`;
  drawPixelText(ctx, modeLabel, s.speedPanel.x + 5, s.speedPanel.y + 5, state.paused ? PALETTE.hullWarn : PALETTE.reactorGreen);
  const fpsRect = getFpsCapChipRect(layout);
  const fpsHovered = pointInRect(ui.pointerX, ui.pointerY, fpsRect);
  const isHighCap = ui.fpsCap === 'uncapped' || ui.fpsCap >= 90;
  drawRetroButton(ctx, fpsRect, {
    fill: isHighCap ? '#1b3545' : '#252d3a',
    topEdge: isHighCap ? PALETTE.shieldCyan : PALETTE.ironLight,
    hovered: fpsHovered,
    shadowPx: 1,
    outlinePx: 1,
  });
  const fpsLbl = `FPS:${formatFpsCapShort(ui.fpsCap)}`;
  drawPixelText(
    ctx,
    fpsLbl,
    fpsRect.x + Math.floor((fpsRect.w - measurePixelText(fpsLbl)) / 2),
    fpsRect.y + 2,
    isHighCap ? PALETTE.textBlueOption : PALETTE.textPrimary,
    false,
  );
  for (const chip of getSpeedChipRects(layout)) {
    const active =
      (chip.id === 'pause' && state.paused) ||
      (chip.id !== 'pause' && !state.paused && state.activeSpeed === chip.id);
    const hovered = pointInRect(ui.pointerX, ui.pointerY, chip.rect);
    drawRetroButton(ctx, chip.rect, {
      fill: active ? PALETTE.ironHighlight : PALETTE.ironMid,
      hovered,
      shadowPx: 2,
      outlinePx: 1,
    });
    const tw = measurePixelText(chip.label);
    drawPixelText(
      ctx,
      chip.label,
      chip.rect.x + Math.floor((chip.rect.w - tw) / 2),
      chip.rect.y + 3,
      active ? PALETTE.ink : PALETTE.textPrimary,
      !active,
    );
  }

  // Jump button with live Hyperdrive charge bar during combat (enables escaping ASB at L6+ Engines)
  const jumpRect = getJumpButtonRect(layout);
  const canJump = canPlayerOpenJumpMap(state);
  const inCombatEscape = canJump && Boolean(state.enemy && state.enemy.hull > 0) && state.mode === 'combat';
  const chargeRatio = Math.max(0, Math.min(1, state.warpChargeSec / Math.max(1, state.warpChargeRequiredSec)));
  const jumpHovered = pointInRect(ui.pointerX, ui.pointerY, jumpRect);
  const beaconZeroPulse =
    canJump && !state.enemy && state.mode === 'combat' && state.encounterIndex === 0 && Math.floor((ui.visualTimeSec ?? 0) * 2.6) % 2 === 0;
  drawRetroButton(ctx, { ...jumpRect, h: jumpRect.h - 2 }, {
    fill: state.mode === 'sector_map' ? '#2c5a4f' : inCombatEscape ? '#204f5c' : beaconZeroPulse ? '#2d614e' : canJump ? '#23473c' : '#262430',
    topEdge: inCombatEscape ? PALETTE.shieldCyan : beaconZeroPulse ? '#a8f7ae' : canJump ? '#56b597' : PALETTE.ironLight,
    bottomEdge: canJump ? '#112620' : PALETTE.ironDark,
    hovered: jumpHovered && canJump,
    shadowPx: 2,
    outlinePx: 2,
  });
  drawPixelText(ctx, `SEC ${state.sectorIndex + 1}/8`, jumpRect.x + 6, jumpRect.y + 5, PALETTE.textMuted);
  if (state.mode === 'sector_map') {
    drawPixelText(ctx, 'CLOSE MAP', jumpRect.x + 6, jumpRect.y + 15, PALETTE.reactorGreen);
  } else if (state.mode === 'sector_tree') {
    drawPixelText(ctx, 'SEC TREE', jumpRect.x + 6, jumpRect.y + 15, PALETTE.autoFireGold);
  } else if (inCombatEscape) {
    drawPixelText(ctx, 'JUMP ESC', jumpRect.x + 6, jumpRect.y + 15, PALETTE.shieldCyan);
  } else if (canJump) {
    drawPixelText(ctx, 'JUMP [J]', jumpRect.x + 6, jumpRect.y + 15, beaconZeroPulse ? '#c8ffcb' : PALETTE.reactorGreen);
  } else {
    const pct = Math.round(chargeRatio * 100);
    drawPixelText(ctx, `JMP ${String(pct).padStart(2, '0')}%`, jumpRect.x + 6, jumpRect.y + 13, PALETTE.hullWarn, false);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(jumpRect.x + 5, jumpRect.y + 20, jumpRect.w - 10, 4);
    ctx.fillStyle = '#332919';
    ctx.fillRect(jumpRect.x + 6, jumpRect.y + 21, jumpRect.w - 12, 2);
    const fillW = Math.round((jumpRect.w - 12) * chargeRatio);
    if (fillW > 0) {
      ctx.fillStyle = PALETTE.batteryAmber;
      ctx.fillRect(jumpRect.x + 6, jumpRect.y + 21, fillW, 2);
    }
  }
}

function drawCrewRail(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, layout: HudLayoutSpec): void {
  const rail = layout.crewRail;
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(rail.x, rail.y, rail.w, rail.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(rail.x + rail.w - 2, rail.y, 2, rail.h);

  const stBtns = getCrewStationButtonRects(layout);
  drawRetroButton(ctx, stBtns.save, {
    fill: PALETTE.ironMid,
    hovered: pointInRect(ui.pointerX, ui.pointerY, stBtns.save),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    'SAVE',
    stBtns.save.x + Math.floor((stBtns.save.w - measurePixelText('SAVE')) / 2),
    stBtns.save.y + 5,
    PALETTE.textPrimary,
  );

  drawRetroButton(ctx, stBtns.recall, {
    fill: PALETTE.ironMid,
    hovered: pointInRect(ui.pointerX, ui.pointerY, stBtns.recall),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    'CALL',
    stBtns.recall.x + Math.floor((stBtns.recall.w - measurePixelText('CALL')) / 2),
    stBtns.recall.y + 5,
    PALETTE.shieldCyan,
  );

  const selectedSet = new Set(state.selectedCrewIds);
  const cards = getCrewCardRects(state, layout);
  const ownedRoster = getAllOwnedPlayerCrew(state);
  const crewById = new Map(ownedRoster.map((c) => [c.id, c]));

  for (const card of cards) {
    const member = crewById.get(card.crewId);
    if (!member) continue;
    const spec = SPECIES_SPECS[member.species];
    const selected = selectedSet.has(member.id);
    const hovered = pointInRect(ui.pointerX, ui.pointerY, card.rect);
    const isBoarding = member.aboardShip === 'enemy';
    const lowHp = member.hp < member.maxHp * 0.35;
    const lowHpPulse = lowHp && (Math.floor(state.tick / 10) & 1) === 0;
    drawBevelPanel(
      ctx,
      card.rect,
      selected ? '#294538' : lowHpPulse ? '#421d23' : isBoarding ? '#352538' : hovered ? '#3c4759' : PALETTE.ironPanel,
      selected ? PALETTE.reactorGreen : lowHp ? PALETTE.readyHot : isBoarding ? PALETTE.shieldCyan : PALETTE.ironLight,
      PALETTE.ironDark,
    );
    const portraitKey = `portrait_${member.species}`;
    const pyOff = Math.floor((card.rect.h - 16) / 2);
    if (hasSprite(portraitKey)) {
      drawSprite1x(ctx, portraitKey, card.rect.x + 4, card.rect.y + pyOff, {
        frame: lowHp ? 1 : 0,
        useAnchor: false,
      });
    }
    const nameMaxW = card.abilityRect ? card.abilityRect.x - (card.rect.x + 24) : card.rect.w - 26;
    drawPixelText(
      ctx,
      truncatePixelText(member.callsign, nameMaxW, ''),
      card.rect.x + 23,
      card.rect.y + 4,
      member.mindControlledSec > 0 ? '#d98be6' : PALETTE.textPrimary,
      false,
    );
    if (card.abilityRect) {
      const ready = member.abilityCooldownSec <= 0 && member.stunSec <= 0;
      const aHover = pointInRect(ui.pointerX, ui.pointerY, card.abilityRect);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(card.abilityRect.x, card.abilityRect.y, card.abilityRect.w, card.abilityRect.h);
      ctx.fillStyle = ready ? (aHover ? '#3d8ea8' : '#1f5366') : '#1c222b';
      ctx.fillRect(card.abilityRect.x + 1, card.abilityRect.y + 1, card.abilityRect.w - 2, card.abilityRect.h - 2);
      const aLbl = ready ? 'LCK' : `${Math.ceil(member.abilityCooldownSec)}`;
      drawPixelText(
        ctx,
        aLbl,
        card.abilityRect.x + Math.floor((card.abilityRect.w - measurePixelText(aLbl)) / 2),
        card.abilityRect.y + 2,
        ready ? '#7be0ff' : PALETTE.textMuted,
        false,
      );
    }
    const actTag =
      member.mindControlledSec > 0
        ? 'MIND!'
        : isBoarding
          ? member.action === 'fighting'
            ? 'RAID!'
            : 'BOARD'
          : member.action === 'fighting'
            ? 'FIGHT'
            : member.action === 'repairing'
              ? 'REPAIR'
              : member.action === 'extinguishing'
                ? 'FIRE!'
                : member.action === 'walking'
                  ? 'MOVE'
                  : member.action === 'manning'
                    ? 'MANNED'
                    : spec.displayName;
    drawPixelText(
      ctx,
      truncatePixelText(actTag, card.rect.w - 26, ''),
      card.rect.x + 23,
      card.rect.y + 12,
      member.mindControlledSec > 0
        ? '#d98be6'
        : member.action === 'fighting' || member.action === 'extinguishing'
          ? PALETTE.hullWarn
          : spec.accentColor,
      false,
    );
    const hpRatio = Math.max(0, Math.min(1, member.hp / member.maxHp));
    const showSkillPips = card.rect.h >= 27;
    const barY = card.rect.y + card.rect.h - (showSkillPips ? 10 : 8);
    const barTrackW = card.rect.w - 28;
    const fillW = Math.max(1, Math.round((barTrackW - 2) * hpRatio));
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(card.rect.x + 23, barY, barTrackW, 5);
    ctx.fillStyle = '#141921';
    ctx.fillRect(card.rect.x + 24, barY + 1, barTrackW - 2, 3);
    ctx.fillStyle = hpRatio > 0.5 ? PALETTE.reactorGreen : hpRatio > 0.25 ? PALETTE.hullWarn : PALETTE.damageRed;
    ctx.fillRect(card.rect.x + 24, barY + 1, fillW, 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.fillRect(card.rect.x + 24, barY + 1, fillW, 1);

    // Compact 6-skill mastery rank pips (PLT, ENG, SHD, WPN, REP, CMB: dark=0, green=vet, gold=master)
    if (showSkillPips) {
      const pipY = barY + 6;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(card.rect.x + 23, pipY - 1, barTrackW, 3);
      const mult = spec.xpThresholdMult;
      const pipPitch = Math.floor((barTrackW - 2) / CREW_SKILL_ORDER.length);
      for (let si = 0; si < CREW_SKILL_ORDER.length; si += 1) {
        const skillId = CREW_SKILL_ORDER[si]!;
        const [t1, t2] = CREW_SKILL_XP_THRESHOLDS[skillId];
        const xpVal = member.xp[skillId] ?? 0;
        const px = card.rect.x + 24 + si * pipPitch;
        ctx.fillStyle = xpVal >= t2 * mult ? PALETTE.autoFireGold : xpVal >= t1 * mult ? PALETTE.reactorGreen : '#26303d';
        ctx.fillRect(px, pipY, Math.max(3, pipPitch - 2), 1);
      }
    }
  }

  // Cloning indicator strip if Clone Bay is regenerating fallen crew
  const cloneHead = state.cloneQueue.player[0];
  const lastCardBottom = cards.length > 0 ? cards[cards.length - 1]!.rect.y + cards[cards.length - 1]!.rect.h : layout.crewSlotMetrics.startY;
  if (cloneHead && lastCardBottom + 24 < rail.y + rail.h - 20) {
    const cy = lastCardBottom + 3;
    const lossSec = state.clonePowerLossSec.player;
    const box: PixelRect = { x: 4, y: cy, w: layout.crewSlotMetrics.w, h: 18 };
    drawBevelPanel(ctx, box, lossSec > 0 ? '#3d1c20' : '#1b3026', lossSec > 0 ? PALETTE.readyHot : PALETTE.reactorGreen, PALETTE.ink);
    drawPixelText(
      ctx,
      lossSec > 0 ? `DNA ${Math.ceil(POWER_JUGGLING_INVARIANTS.cloneBayPowerLossBufferSec - lossSec)}S` : `CLN ${cloneHead.crew.callsign.slice(0, 4)}`,
      box.x + 5,
      box.y + 4,
      lossSec > 0 ? PALETTE.readyHot : PALETTE.reactorGreen,
      false,
    );
    const frac = Math.min(1, cloneHead.progressSec / Math.max(0.1, cloneHead.durationSec));
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(box.x + 4, box.y + 11, box.w - 8, 4);
    ctx.fillStyle = lossSec > 0 ? PALETTE.hullWarn : PALETTE.reactorGreen;
    ctx.fillRect(box.x + 5, box.y + 12, Math.max(1, Math.round((box.w - 10) * frac)), 2);
  }

  // Average ship O2 readout at foot of crew rail (always fits in 768x432; suppressed at 8 cards in 640x360)
  if (cards.length < 8 || rail.h >= 300) {
    const avgO2 =
      state.player.rooms.length > 0
        ? Math.round(state.player.rooms.reduce((s, r) => s + r.oxygenPct, 0) / state.player.rooms.length)
        : 100;
    drawPixelText(ctx, `O2 ${avgO2}%`, rail.x + 6, rail.y + rail.h - 19, avgO2 < 35 ? PALETTE.damageRed : PALETTE.shieldCyan);
    drawPixelText(ctx, '[F9] DEV', rail.x + 6, rail.y + rail.h - 10, PALETTE.textMuted);
  }
}

function drawBottomBar(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, layout: HudLayoutSpec): void {
  const bar = layout.bottomBar;
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(bar.x, bar.y, bar.w, bar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(bar.x, bar.y, bar.w, 2);

  const b = layout.bottomSections;
  const p = state.player;
  const hasMicro = hasSprite('icons_hud_micro');

  // Reactor stack panel (green reactor bars + amber Backup Battery bonus indicator + Ion Storm halving cue)
  const inIonStorm = state.hazard === 'ion_storm';
  drawBevelPanel(
    ctx,
    b.reactorPanel,
    inIonStorm ? '#211c33' : PALETTE.ironPanel,
    inIonStorm ? PALETTE.ionAzure : PALETTE.ironLight,
    PALETTE.ironDark,
  );
  const batSys = p.systems.find((s) => s.id === 'backup_battery');
  const batTotal =
    batSys && batSys.activeTimerSec > 0
      ? (ACTIVE_SYSTEM_TIMINGS.backupBattery.bonusBarsByLevel[Math.min(2, getOperationalCap(batSys))] ?? 0)
      : 0;
  const effReactor = inIonStorm ? Math.floor(p.reactorTotal / 2) : p.reactorTotal;
  const reactorLabel = batTotal > 0 ? `+${p.batteryBonusFree}` : String(p.reactorFree).padStart(2, '0');
  drawPixelText(
    ctx,
    reactorLabel,
    b.reactorPanel.x + Math.floor((b.reactorPanel.w - measurePixelText(reactorLabel)) / 2),
    b.reactorPanel.y + 4,
    batTotal > 0 ? PALETTE.batteryAmber : p.reactorFree > 0 ? PALETTE.reactorGreen : PALETTE.textMuted,
  );
  if (inIonStorm) {
    const hLbl = '1/2';
    drawPixelText(
      ctx,
      hLbl,
      b.reactorPanel.x + Math.floor((b.reactorPanel.w - measurePixelText(hLbl)) / 2),
      b.reactorPanel.y + b.reactorPanel.h - 8,
      PALETTE.ionAzure,
      false,
    );
  }
  const totalSlots = effReactor + batTotal;
  const cols = totalSlots > 10 ? 2 : 1;
  const rows = Math.max(1, Math.ceil(totalSlots / cols));
  const stepY = rows > 10 ? 2 : rows > 8 ? 3 : 4;
  const pipH = rows > 8 ? 2 : 3;
  const pipW = cols === 2 ? Math.floor((b.reactorPanel.w - 14) / 2) : b.reactorPanel.w - 14;
  const colStep = pipW + 3;
  const gridW = cols === 2 ? pipW * 2 + 5 : pipW + 2;
  const gridStartX = b.reactorPanel.x + Math.floor((b.reactorPanel.w - gridW) / 2);
  for (let i = 0; i < totalSlots; i += 1) {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const rx = gridStartX + col * colStep;
    const ry = b.reactorPanel.y + b.reactorPanel.h - 7 - row * stepY;
    const isBat = i >= effReactor;
    const batIdx = i - effReactor;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(rx, ry, pipW + 2, pipH + 1);
    ctx.fillStyle = isBat
      ? batIdx < p.batteryBonusFree
        ? PALETTE.batteryAmber
        : '#3d2d12'
      : i < p.reactorFree
        ? PALETTE.reactorGreen
        : PALETTE.reactorEmpty;
    ctx.fillRect(rx + 1, ry + 1, pipW, Math.max(1, pipH - 1));
  }

  // Interactive active systems bar (LMB +1 / RMB -1 instant zero-charge power; lime=Aether, green=reactor, amber=battery)
  drawBevelPanel(ctx, b.systemsPanel);
  const sysCols = getActiveSystemColumnRects(p, layout);
  const drawChip = (
    rect: PixelRect,
    label: string,
    fill: string,
    edge: string,
    textColor: string,
    enabled: boolean,
  ): void => {
    drawRetroButton(ctx, rect, {
      fill,
      topEdge: edge,
      hovered: enabled && pointInRect(ui.pointerX, ui.pointerY, rect),
      shadowPx: 2,
      outlinePx: 1,
    });
    const lw = measurePixelText(label);
    drawPixelText(ctx, label, rect.x + Math.floor((rect.w - lw) / 2), rect.y + 4, textColor, false);
  };
  for (const col of sysCols) {
    const sys = p.systems.find((s) => s.id === col.systemId);
    if (!sys) continue;
    const hovered = pointInRect(ui.pointerX, ui.pointerY, col.rect);
    if (hovered && ui.hoverTooltip === undefined) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fillRect(col.rect.x, col.rect.y, col.rect.w, col.rect.h);
    }
    const barW = Math.min(16, Math.max(10, col.rect.w - 4));
    const bx = col.rect.x + Math.floor((col.rect.w - barW) / 2);
    const cap = getOperationalCap(sys);
    const eff = getEffectiveSystemPower(sys);
    const step = sys.level > 5 ? 4 : 5;
    const bh = sys.level > 5 ? 3 : 4;
    const baseY = b.systemsPanel.y + b.systemsPanel.h - 24;

    for (let i = 0; i < sys.level; i += 1) {
      const py = baseY - i * step;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(bx, py, barW, bh);
      let fill: string = PALETTE.ironDark;
      if (i >= cap) {
        fill = PALETTE.damageRed;
      } else if (i < eff) {
        if (i < sys.crewBonusPower) {
          fill = '#b8f25c';
        } else if (sys.activeTimerSec > 0) {
          fill = PALETTE.textBlueOption;
        } else if (sys.cooldownTimerSec > 0) {
          fill = i >= sys.crewBonusPower + sys.reactorPower ? '#d49d3a' : PALETTE.ionAzure;
        } else if (i >= sys.crewBonusPower + sys.reactorPower) {
          fill = PALETTE.batteryAmber;
        } else {
          fill = PALETTE.reactorGreen;
        }
      } else if (sys.ionLockSec > 0 && i >= cap - sys.ionLockedBars) {
        fill = '#24466e';
      }
      ctx.fillStyle = fill;
      ctx.fillRect(bx + 1, py + 1, barW - 2, Math.max(1, bh - 2));
      if (i < eff && bh >= 4) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.fillRect(bx + 1, py + 1, barW - 2, 1);
      }
    }
    if (hasMicro) {
      drawSprite1x(ctx, 'icons_hud_micro', bx + Math.floor(barW / 2), b.systemsPanel.y + b.systemsPanel.h - 15, {
        frame: SYSTEM_INDEX_MAP[sys.id],
      });
    }
    const code = SYSTEM_PARITY_TABLE[sys.id].shortCode;
    const cw = measurePixelText(code);
    drawPixelText(
      ctx,
      code,
      col.rect.x + Math.floor((col.rect.w - cw) / 2),
      b.systemsPanel.y + b.systemsPanel.h - 8,
      sys.hackedTimerSec > 0
        ? PALETTE.volleyLinkViolet
        : sys.crewBonusPower > 0
          ? '#b8f25c'
          : sys.mannedByCrewId
            ? PALETTE.reactorGreen
            : PALETTE.textMuted,
      false,
    );

    if (col.actionRect && sys.id === 'cloaking') {
      const ready = eff > 0 && sys.activeTimerSec <= 0 && sys.cooldownTimerSec <= 0 && sys.ionLockSec <= 0;
      const lbl = sys.activeTimerSec > 0 ? `${Math.ceil(sys.activeTimerSec)}S` : sys.cooldownTimerSec > 0 ? `CD${Math.ceil(sys.cooldownTimerSec)}` : 'CLK[C]';
      drawChip(col.actionRect, lbl, sys.activeTimerSec > 0 ? '#1d5e7a' : ready ? '#234c5e' : PALETTE.ironDark, ready ? PALETTE.textBlueOption : PALETTE.ironLight, ready || sys.activeTimerSec > 0 ? PALETTE.textBlueOption : PALETTE.textMuted, ready);
    } else if (col.actionRect && sys.id === 'teleporter') {
      const enemyCloaked = Boolean(state.enemy && state.enemy.cloakedSec > 0);
      const ready = eff > 0 && sys.cooldownTimerSec <= 0 && sys.ionLockSec <= 0 && !enemyCloaked;
      const sendArmed = state.activeTargetMode === 'teleporter_send';
      const sendLbl = sys.cooldownTimerSec > 0 ? `CD${Math.ceil(sys.cooldownTimerSec)}` : 'SND[T]';
      drawChip(col.actionRect, sendLbl, sendArmed ? '#296b85' : ready ? '#204557' : PALETTE.ironDark, sendArmed || ready ? PALETTE.shieldCyan : PALETTE.ironLight, ready ? PALETTE.shieldCyan : PALETTE.textMuted, ready);
      if (col.secondaryActionRect) {
        const recArmed = state.activeTargetMode === 'teleporter_recall';
        const hasBoarders = Boolean(state.enemy?.crew.some((c) => c.owner === 'player' && c.hp > 0));
        const recReady = ready && hasBoarders;
        drawChip(col.secondaryActionRect, 'RET[G]', recArmed ? '#256b46' : recReady ? '#1e4a35' : PALETTE.ironDark, recArmed || recReady ? PALETTE.reactorGreen : PALETTE.ironLight, recReady ? PALETTE.reactorGreen : PALETTE.textMuted, recReady);
      }
    } else if (col.actionRect && sys.id === 'hacking') {
      const link = state.hackingState.player;
      const armed = state.activeTargetMode === 'hacking';
      const inFlight = link?.phase === 'in_flight';
      const latched = link?.phase === 'latched';
      const ready = eff > 0 && !inFlight && sys.activeTimerSec <= 0 && sys.cooldownTimerSec <= 0 && sys.ionLockSec <= 0 && (latched || state.droneParts > 0);
      const lbl =
        sys.activeTimerSec > 0
          ? `${Math.ceil(sys.activeTimerSec)}S`
          : sys.cooldownTimerSec > 0
            ? `CD${Math.ceil(sys.cooldownTimerSec)}`
            : inFlight
              ? 'FLY'
              : latched
                ? 'PLS[K]'
                : 'HCK[K]';
      drawChip(col.actionRect, lbl, sys.activeTimerSec > 0 || armed ? '#572f82' : ready ? '#3b2459' : PALETTE.ironDark, armed || ready ? PALETTE.volleyLinkViolet : PALETTE.ironLight, ready || sys.activeTimerSec > 0 ? PALETTE.volleyLinkViolet : PALETTE.textMuted, ready);
    } else if (col.actionRect && sys.id === 'mind_control') {
      const armed = state.activeTargetMode === 'mind_control';
      const ready = eff > 0 && sys.activeTimerSec <= 0 && sys.cooldownTimerSec <= 0 && sys.ionLockSec <= 0;
      const lbl = sys.activeTimerSec > 0 ? `${Math.ceil(sys.activeTimerSec)}S` : sys.cooldownTimerSec > 0 ? `CD${Math.ceil(sys.cooldownTimerSec)}` : 'MND[N]';
      drawChip(col.actionRect, lbl, sys.activeTimerSec > 0 || armed ? '#6b2a73' : ready ? '#47214d' : PALETTE.ironDark, armed || ready ? '#d98be6' : PALETTE.ironLight, ready || sys.activeTimerSec > 0 ? '#d98be6' : PALETTE.textMuted, ready);
    }
  }

  // Weapon tray (`1-4` target arm, LMB select/power, RMB depower, Ctrl+Click autofire, Shift+Click Volley-Sync)
  drawBevelPanel(ctx, b.weaponTray);
  const wTray = getWeaponTrayRects(layout);
  for (let i = 0; i < wTray.slots.length; i += 1) {
    const rect = wTray.slots[i]!;
    const slot = p.weapons[i];
    const hovered = pointInRect(ui.pointerX, ui.pointerY, rect);
    const armed = state.selectedWeaponSlot === i;

    if (!slot) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      ctx.fillStyle = '#141921';
      ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
      drawPixelText(ctx, `${i + 1}`, rect.x + 3, rect.y + 3, '#3b4656', false);
      continue;
    }

    const wbp = getWeaponBlueprint(slot.blueprintId);
    const ratio = slot.effectiveCooldownSec > 0 ? Math.min(1, slot.chargeSec / slot.effectiveCooldownSec) : 1;
    const isReady = slot.powered && ratio >= 0.999;

    const readyBlink = isReady && (Math.floor((state.tick + i * 3) / 9) & 1) === 0;
    drawRetroButton(ctx, rect, {
      fill: armed ? '#57272d' : isReady ? (readyBlink ? '#274a3b' : '#203d31') : slot.powered ? '#253242' : '#161b24',
      topEdge: armed ? PALETTE.readyHot : isReady ? (readyBlink ? '#a6ffad' : PALETTE.reactorGreen) : slot.targetRoomId !== null ? PALETTE.autoFireGold : PALETTE.ironLight,
      hovered,
      shadowPx: 2,
      outlinePx: 1,
    });
    if (isReady && !armed) {
      ctx.fillStyle = readyBlink ? '#d6ffdb' : PALETTE.reactorGreen;
      ctx.fillRect(rect.x + 1, rect.y + 1, 3, 1);
      ctx.fillRect(rect.x + rect.w - 4, rect.y + 1, 3, 1);
      ctx.fillRect(rect.x + 1, rect.y + rect.h - 2, 3, 1);
      ctx.fillRect(rect.x + rect.w - 4, rect.y + rect.h - 2, 3, 1);
    }

    drawPixelText(ctx, `${i + 1}`, rect.x + 3, rect.y + 3, armed ? PALETTE.readyHot : slot.powered ? PALETTE.textPrimary : PALETTE.textMuted, false);
    // Power cost pips in top bar
    for (let pp = 0; pp < wbp.power; pp += 1) {
      const pipX = rect.x + 9 + pp * 4;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(pipX - 1, rect.y + 3, 4, 5);
      ctx.fillStyle = slot.powered ? PALETTE.reactorGreen : '#2a3340';
      ctx.fillRect(pipX, rect.y + 4, 2, 3);
      if (slot.powered) {
        ctx.fillStyle = '#c4ffca';
        ctx.fillRect(pipX, rect.y + 4, 2, 1);
      }
    }
    if (slot.autoFire) {
      const ax = rect.x + rect.w - 14;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(ax, rect.y + 2, 6, 7);
      drawPixelText(ctx, 'A', ax + 1, rect.y + 3, PALETTE.autoFireGold, false);
    }
    if (slot.volleySyncGroup !== null) {
      const vx = rect.x + rect.w - 7;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(vx, rect.y + 2, 6, 7);
      drawPixelText(ctx, 'V', vx + 1, rect.y + 3, '#d7adff', false);
    }

    if (hasSprite(wbp.spriteSlotId)) {
      const sp = getSprite(wbp.spriteSlotId)!;
      const dx = rect.x + Math.floor((rect.w - sp.frameWidth) / 2);
      drawSprite1x(ctx, wbp.spriteSlotId, dx, rect.y + 11, {
        frame: weaponFrameForSlot(slot, sp.frames),
        useAnchor: false,
      });
    }

    const shortLabel = truncatePixelText(wbp.displayName.split(' ')[0]!, rect.w - 6, '');
    drawPixelText(ctx, shortLabel, rect.x + 3, rect.y + rect.h - 17, isReady ? '#e8ffeb' : slot.powered ? PALETTE.textPrimary : PALETTE.textMuted, false);

    // High-contrast recessed charge meter with 25/50/75% tick marks and bright leading-edge cursor
    const barW = rect.w - 8;
    const fillW = Math.round(barW * ratio);
    const meterY = rect.y + rect.h - 9;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(rect.x + 3, meterY, rect.w - 6, 5);
    ctx.fillStyle = '#0d121a';
    ctx.fillRect(rect.x + 4, meterY + 1, barW, 3);
    if (fillW > 0) {
      ctx.fillStyle = isReady
        ? readyBlink
          ? '#82ff8b'
          : PALETTE.reactorGreen
        : slot.volleySyncGroup !== null
          ? PALETTE.volleyLinkViolet
          : ratio >= 0.85
            ? '#ffd04f'
            : PALETTE.batteryAmber;
      ctx.fillRect(rect.x + 4, meterY + 1, fillW, 3);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fillRect(rect.x + 4, meterY + 1, fillW, 1);
      if (fillW < barW) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(rect.x + 4 + fillW - 1, meterY + 1, 1, 3);
      }
    }
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(rect.x + 4 + Math.floor(barW * 0.25), meterY + 1, 1, 3);
    ctx.fillRect(rect.x + 4 + Math.floor(barW * 0.5), meterY + 1, 1, 3);
    ctx.fillRect(rect.x + 4 + Math.floor(barW * 0.75), meterY + 1, 1, 3);
  }
  drawVolleySyncConnectors(ctx, wTray.slots, p.weapons, state.tick);

  // Global AUTO & Volley-SYNC buttons
  drawRetroButton(ctx, wTray.autoButton, {
    fill: state.globalAutoFire ? '#634f1b' : '#2a2b34',
    topEdge: state.globalAutoFire ? PALETTE.autoFireGold : PALETTE.ironLight,
    hovered: pointInRect(ui.pointerX, ui.pointerY, wTray.autoButton),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    'AUTO',
    wTray.autoButton.x + Math.floor((wTray.autoButton.w - measurePixelText('AUTO')) / 2),
    wTray.autoButton.y + Math.floor((wTray.autoButton.h - 5) / 2),
    state.globalAutoFire ? PALETTE.autoFireGold : PALETTE.textMuted,
    false,
  );

  const anySynced = p.weapons.some((w) => w.volleySyncGroup !== null);
  drawRetroButton(ctx, wTray.syncButton, {
    fill: anySynced ? '#462c69' : '#2a2b34',
    topEdge: anySynced ? PALETTE.volleyLinkViolet : PALETTE.ironLight,
    hovered: pointInRect(ui.pointerX, ui.pointerY, wTray.syncButton),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    'SYNC',
    wTray.syncButton.x + Math.floor((wTray.syncButton.w - measurePixelText('SYNC')) / 2),
    wTray.syncButton.y + Math.floor((wTray.syncButton.h - 5) / 2),
    anySynced ? PALETTE.volleyLinkViolet : PALETTE.textMuted,
    false,
  );

  // Interactive Drone Control tray (renders real drone slots via atlas_weapons_drones sprites when installed)
  drawBevelPanel(ctx, b.droneTray);
  const hasDroneBay = p.systems.some((s) => s.id === 'drones') || p.drones.length > 0;
  if (hasDroneBay) {
    const dRects = getDroneTrayRects(layout);
    for (let i = 0; i < dRects.length; i += 1) {
      const rect = dRects[i]!;
      const slot = p.drones[i];
      if (!slot) {
        ctx.fillStyle = PALETTE.ink;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.fillStyle = '#141921';
        ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
        drawPixelText(ctx, `D${i + 1}`, rect.x + 3, rect.y + 3, '#3b4656', false);
        continue;
      }
      const dbp = getDroneBlueprint(slot.blueprintId);
      const hovered = pointInRect(ui.pointerX, ui.pointerY, rect);
      drawRetroButton(ctx, rect, {
        fill: slot.powered ? '#1f3e4d' : slot.deployed ? '#26303d' : '#181e28',
        topEdge: slot.powered ? PALETTE.shieldCyan : slot.deployed ? PALETTE.batteryAmber : PALETTE.ironLight,
        hovered,
        shadowPx: 2,
        outlinePx: 1,
      });
      for (let pp = 0; pp < dbp.power; pp += 1) {
        ctx.fillStyle = slot.powered ? PALETTE.shieldCyan : PALETTE.ironMid;
        ctx.fillRect(rect.x + 3 + pp * 4, rect.y + 3, 3, 3);
      }
      const slotKey = hasSprite(dbp.spriteSlotId) ? dbp.spriteSlotId : 'drone_orbital_strip';
      if (hasSprite(slotKey)) {
        const frame = dbp.isInterior ? dbp.interiorRow * 4 : dbp.orbitalFramePair * 2 + (slot.powered ? 1 : 0);
        const cx = rect.x + Math.floor(rect.w / 2);
        const cy = dbp.isInterior ? rect.y + 27 : rect.y + 19;
        drawSprite1x(ctx, slotKey, cx, cy, { frame });
      }
      const lw = measurePixelText(dbp.shortCode);
      drawPixelText(ctx, dbp.shortCode, rect.x + Math.floor((rect.w - lw) / 2), rect.y + rect.h - 16, slot.powered ? PALETTE.textPrimary : PALETTE.textMuted, false);
      const stLbl = slot.destroyedCooldownSec > 0 ? `${Math.ceil(slot.destroyedCooldownSec)}S` : slot.powered ? 'ON' : slot.deployed ? 'STB' : `[${i + 5}]`;
      const sw = measurePixelText(stLbl);
      drawPixelText(ctx, stLbl, rect.x + Math.floor((rect.w - sw) / 2), rect.y + rect.h - 8, slot.powered ? PALETTE.reactorGreen : slot.destroyedCooldownSec > 0 ? PALETTE.readyHot : PALETTE.textMuted, false);
    }
  } else {
    const maxHintW = b.droneTray.w - 10;
    drawPixelText(ctx, truncatePixelText('TACTICAL CTRL', maxHintW), b.droneTray.x + 5, b.droneTray.y + 6, PALETTE.textMuted);
    drawPixelText(ctx, truncatePixelText('[SPC] PAUSE', maxHintW), b.droneTray.x + 5, b.droneTray.y + 15, PALETTE.textPrimary, false);
    drawPixelText(ctx, truncatePixelText('[1-4] ARM WPN', maxHintW), b.droneTray.x + 5, b.droneTray.y + 23, PALETTE.textPrimary, false);
    drawPixelText(ctx, truncatePixelText('CTRL:AUTO SHF:V', maxHintW), b.droneTray.x + 5, b.droneTray.y + 31, PALETTE.autoFireGold, false);
    drawPixelText(ctx, truncatePixelText('[Z/X] VENT/SEAL', maxHintW), b.droneTray.x + 5, b.droneTray.y + 39, PALETTE.deckAirlock, false);
    drawPixelText(ctx, truncatePixelText('L:+PWR R:-PWR', maxHintW), b.droneTray.x + 5, b.droneTray.y + 47, PALETTE.reactorGreen, false);
  }

  // Subsystems, airlock vent/seal buttons & optional Backup Battery column + trigger
  drawBevelPanel(ctx, b.subsystemsPanel);
  const airBtns = getAirlockControlRects(layout);
  drawRetroButton(ctx, airBtns.openAll, {
    fill: '#4d3618',
    topEdge: PALETTE.deckAirlock,
    hovered: pointInRect(ui.pointerX, ui.pointerY, airBtns.openAll),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    'VENT',
    airBtns.openAll.x + Math.floor((airBtns.openAll.w - measurePixelText('VENT')) / 2),
    airBtns.openAll.y + 4,
    PALETTE.deckAirlock,
    false,
  );

  drawRetroButton(ctx, airBtns.closeAll, {
    fill: '#263847',
    topEdge: PALETTE.shieldCyan,
    hovered: pointInRect(ui.pointerX, ui.pointerY, airBtns.closeAll),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    'SEAL',
    airBtns.closeAll.x + Math.floor((airBtns.closeAll.w - measurePixelText('SEAL')) / 2),
    airBtns.closeAll.y + 4,
    PALETTE.shieldCyan,
    false,
  );

  const subCols = getSubsystemColumnRects(p, layout);
  for (const subCol of subCols) {
    const sysId = subCol.systemId;
    const sys = p.systems.find((s) => s.id === sysId);
    const sx = subCol.rect.x;
    const subBarW = subCol.rect.w;
    const lvl = sys?.level ?? 0;
    const cap = sys ? getOperationalCap(sys) : 0;
    const manned = Boolean(sys?.mannedByCrewId && cap > 0);
    for (let barIdx = 0; barIdx < lvl; barIdx += 1) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(sx, b.subsystemsPanel.y + b.subsystemsPanel.h - 27 - barIdx * 4, subBarW, 4);
      ctx.fillStyle =
        barIdx >= cap
          ? PALETTE.damageRed
          : sysId === 'backup_battery'
            ? sys && sys.activeTimerSec > 0
              ? PALETTE.batteryAmber
              : sys && sys.cooldownTimerSec > 0
                ? PALETTE.ionAzure
                : '#b58d3e'
            : manned
              ? PALETTE.reactorGreen
              : PALETTE.ironHighlight;
      ctx.fillRect(sx + 1, b.subsystemsPanel.y + b.subsystemsPanel.h - 26 - barIdx * 4, subBarW - 2, 2);
    }
    if (hasMicro) {
      drawSprite1x(ctx, 'icons_hud_micro', sx + Math.floor(subBarW / 2), b.subsystemsPanel.y + b.subsystemsPanel.h - 14, {
        frame: SYSTEM_INDEX_MAP[sysId],
      });
    }
  }

  const batRect = getBatteryButtonRect(p, layout);
  if (batRect && batSys) {
    const cap = Math.min(2, getOperationalCap(batSys));
    const bonus = ACTIVE_SYSTEM_TIMINGS.backupBattery.bonusBarsByLevel[cap] ?? 2;
    const ready = cap > 0 && batSys.activeTimerSec <= 0 && batSys.cooldownTimerSec <= 0 && batSys.ionLockSec <= 0;
    const lbl =
      batSys.activeTimerSec > 0
        ? `BAT+${bonus} ${Math.ceil(batSys.activeTimerSec)}S`
        : batSys.cooldownTimerSec > 0
          ? `BAT CD${Math.ceil(batSys.cooldownTimerSec)}`
          : `BAT +${bonus} [B]`;
    drawChip(
      batRect,
      lbl,
      batSys.activeTimerSec > 0 ? '#6e4e18' : ready ? '#473414' : PALETTE.ironDark,
      batSys.activeTimerSec > 0 || ready ? PALETTE.batteryAmber : PALETTE.ironLight,
      batSys.activeTimerSec > 0 || ready ? PALETTE.batteryAmber : PALETTE.textMuted,
      ready,
    );
  }
}

function wrapPixelLines(text: string, maxChars: number): readonly string[] {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line.length === 0 ? w : `${line} ${w}`;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      if (line.length > 0) lines.push(line);
      line = w.slice(0, maxChars);
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

function drawHazardBackdropFX(ctx: CanvasRenderingContext2D, state: SimState, layout: HudLayoutSpec): void {
  const h = state.hazard;
  if (h === 'none' || h === 'nebula') return;
  const W = layout.viewport.w;
  const cf = layout.combatField;
  const gutterCx = layout.combatModes.standard.transitGutter.x + Math.floor(layout.combatModes.standard.transitGutter.w / 2);
  const fieldCy = cf.y + Math.floor(cf.h / 2);
  const blink = (Math.floor(state.tick / 8) & 1) === 0;
  if (h === 'solar_flare') {
    const warn = state.hazardWarningRatio;
    const baseAlpha = 0.16 + warn * 0.22;
    ctx.fillStyle = `rgba(242, 110, 28, ${baseAlpha.toFixed(2)})`;
    ctx.fillRect(0, cf.y, W, 22);
    ctx.fillStyle = `rgba(255, 168, 52, ${(baseAlpha * 0.72).toFixed(2)})`;
    for (let y = cf.y + 22; y < cf.y + 80; y += 4) {
      const hStrip = y < cf.y + 46 ? 2 : 1;
      ctx.fillRect(0, y, W, hStrip);
    }
    // Crisp stepped pixel sun arc peaking along top-left gutter
    ctx.fillStyle = blink && warn > 0 ? '#ffe184' : '#f29a2c';
    for (let dx = -38; dx <= 38; dx += 2) {
      const dy = Math.round(Math.sqrt(Math.max(0, 38 * 38 - dx * dx)) * 0.36);
      ctx.fillRect(gutterCx + dx, cf.y, 2, dy);
    }
    ctx.fillStyle = '#fff5cc';
    for (let dx = -22; dx <= 22; dx += 2) {
      const dy = Math.round(Math.sqrt(Math.max(0, 22 * 22 - dx * dx)) * 0.28);
      ctx.fillRect(gutterCx + dx, cf.y, 2, dy);
    }
  } else if (h === 'pulsar') {
    const warn = state.hazardWarningRatio;
    const cx = gutterCx;
    const cy = fieldCy;
    ctx.fillStyle = `rgba(48, 128, 232, ${(0.08 + warn * 0.16).toFixed(2)})`;
    ctx.fillRect(cf.x, cf.y, cf.w, cf.h);
    // Magnetar core glint inside central transit column
    ctx.fillStyle = '#6be3ff';
    ctx.fillRect(cx - 1, cy - 10, 3, 21);
    ctx.fillRect(cx - 10, cy - 1, 21, 3);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 2, cy - 2, 5, 5);
    const ringR = warn > 0 ? 18 + Math.round((1 - warn) * 110) : 24 + ((state.tick >> 1) % 36);
    drawPixelCircleDashed(ctx, cx, cy, ringR, blink ? '#9ef0ff' : PALETTE.ionAzure, cf);
    if (warn > 0.35) {
      drawPixelCircleDashed(ctx, cx, cy, Math.max(10, ringR - 22), '#ffffff', cf);
    }
  } else if (h === 'ion_storm') {
    ctx.fillStyle = 'rgba(34, 20, 68, 0.34)';
    ctx.fillRect(0, cf.y, W, cf.h);
    // Deterministic crisp pixel lightning arcs cracking across deep nebula sky
    const phase = Math.floor(state.tick / 14) % 4;
    if (state.tick % 28 < 12) {
      const sx = cf.x + 52 + phase * Math.floor((cf.w - 104) / 4);
      const pts: readonly (readonly [number, number])[] = [
        [sx, cf.y + 2],
        [sx - 12, cf.y + 36],
        [sx + 8, cf.y + 68],
        [sx - 16, cf.y + 108],
        [sx + 6, cf.y + 150],
      ];
      for (let i = 0; i < pts.length - 1; i += 1) {
        drawPixelLine(ctx, pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], '#9ad4ff', 1);
      }
    }
  } else if (h === 'anti_ship_battery') {
    ctx.fillStyle = `rgba(170, 26, 38, ${(0.08 + state.hazardWarningRatio * 0.14).toFixed(2)})`;
    ctx.fillRect(cf.x, cf.y, cf.w, cf.h);
  }
}

function drawHazardForegroundOverlay(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  shifts: ViewportShipShifts,
  layout: HudLayoutSpec,
): void {
  const h = state.hazard;
  if (state.mode !== 'combat' || h === 'none') return;
  const cf = layout.combatField;
  const gutterCx = layout.combatModes.standard.transitGutter.x + Math.floor(layout.combatModes.standard.transitGutter.w / 2);
  const fieldCy = cf.y + Math.floor(cf.h / 2);
  const blink = (Math.floor(state.tick / 8) & 1) === 0;

  // ASB locked target reticle on targeted player room during warning telegraph
  if (h === 'anti_ship_battery' && state.asbTargetRoomId !== null) {
    const bp = getHullBlueprint(state.player.blueprintId);
    const room = bp.rooms.find((r) => r.id === state.asbTargetRoomId);
    if (room) {
      const rr = getRoomRectPx(state.player.originX + shifts.player.x, state.player.originY + shifts.player.y, room);
      ctx.fillStyle = blink ? 'rgba(255, 58, 58, 0.30)' : 'rgba(217, 65, 65, 0.16)';
      ctx.fillRect(rr.x + 1, rr.y + 1, rr.w - 2, rr.h - 2);
      const col = blink ? '#ff4f4f' : '#ff9c5a';
      ctx.fillStyle = col;
      ctx.fillRect(rr.x - 1, rr.y - 1, 8, 2);
      ctx.fillRect(rr.x - 1, rr.y - 1, 2, 8);
      ctx.fillRect(rr.x + rr.w - 7, rr.y - 1, 8, 2);
      ctx.fillRect(rr.x + rr.w - 1, rr.y - 1, 2, 8);
      ctx.fillRect(rr.x - 1, rr.y + rr.h - 1, 8, 2);
      ctx.fillRect(rr.x - 1, rr.y + rr.h - 7, 2, 8);
      ctx.fillRect(rr.x + rr.w - 7, rr.y + rr.h - 1, 8, 2);
      ctx.fillRect(rr.x + rr.w - 1, rr.y + rr.h - 7, 2, 8);
      const cx = rr.x + Math.floor(rr.w / 2);
      const cy = rr.y + Math.floor(rr.h / 2);
      ctx.fillRect(cx - 5, cy, 11, 1);
      ctx.fillRect(cx, cy - 5, 1, 11);
      const tag = 'ASB LOCK';
      const tw = measurePixelText(tag);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(cx - Math.floor(tw / 2) - 2, rr.y - 10, tw + 4, 8);
      drawPixelText(ctx, tag, cx - Math.floor(tw / 2), rr.y - 9, col, false);
    }
  }

  // Discharge pulse wash
  if (state.hazardFlashSec > 0) {
    const a = Math.min(0.45, state.hazardFlashSec * 0.52);
    if (h === 'solar_flare') {
      ctx.fillStyle = `rgba(255, 162, 58, ${a.toFixed(2)})`;
      ctx.fillRect(cf.x, cf.y, cf.w, cf.h);
    } else if (h === 'pulsar') {
      ctx.fillStyle = `rgba(107, 227, 255, ${a.toFixed(2)})`;
      ctx.fillRect(cf.x, cf.y, cf.w, cf.h);
      const waveR = Math.round((1 - state.hazardFlashSec / 0.8) * 310);
      drawPixelCircleDashed(ctx, gutterCx, fieldCy, waveR, '#ffffff', cf);
    } else if (h === 'anti_ship_battery') {
      ctx.fillStyle = `rgba(255, 79, 79, ${(a * 0.55).toFixed(2)})`;
      ctx.fillRect(cf.x, cf.y, cf.w, cf.h);
    }
  }

  // Crisp top-pane hazard indicator / telegraph warning banner (inside player pane top right-of-nameplate)
  const warn = state.hazardWarningRatio;
  const secs = Math.max(0.1, state.hazardTimerSec).toFixed(1);
  let label = '';
  let accent: string = PALETTE.hullWarn;
  let fill = '#2b2116';
  let meterRatio = 0;

  if (h === 'asteroids') {
    label = `HAZARD: ASTEROID FIELD (${secs}S)`;
    accent = '#e0be94';
    fill = '#2a241d';
  } else if (h === 'solar_flare') {
    label = warn > 0 ? `WARNING: SOLAR FLARE ${secs}S - RAISE SHD` : `HAZARD: SOLAR FLARE (${Math.ceil(state.hazardTimerSec)}S)`;
    accent = warn > 0 && blink ? '#fff0a6' : PALETTE.fireOrange;
    fill = warn > 0 ? '#572210' : '#301a11';
    meterRatio = warn;
  } else if (h === 'pulsar') {
    label = warn > 0 ? `WARNING: PULSAR ${secs}S - DROP SHD!` : `HAZARD: PULSAR (${Math.ceil(state.hazardTimerSec)}S)`;
    accent = warn > 0 && blink ? '#ffffff' : PALETTE.textBlueOption;
    fill = warn > 0 ? '#163552' : '#142436';
    meterRatio = warn;
  } else if (h === 'ion_storm') {
    label = 'ION STORM: REACTOR 1/2 // BATTERY FULL';
    accent = '#c084fc';
    fill = '#261a3d';
  } else if (h === 'anti_ship_battery') {
    label = warn > 0 ? `ASB ARTILLERY LOCK ${secs}S - 3DMG BREACH` : `ASB BATTERY ZONE (${Math.ceil(state.hazardTimerSec)}S)`;
    accent = warn > 0 && blink ? '#ffe0e0' : PALETTE.readyHot;
    fill = warn > 0 ? '#59161c' : '#331518';
    meterRatio = warn;
  } else if (h === 'nebula') {
    label = 'NEBULA: SENSORS JAMMED // 0.5X PURSUIT';
    accent = '#c084fc';
    fill = '#241a38';
  }

  if (label.length > 0) {
    const pane = state.isBossEncounter ? layout.combatModes.boss : layout.combatModes.standard;
    const maxW = Math.max(160, pane.playerPane.w - 8);
    const clampedLabel = truncatePixelText(label, maxW - 12);
    const bw = Math.min(maxW, measurePixelText(clampedLabel) + 12);
    const bx = cf.x + 4;
    const by = cf.y + 14;
    const bh = meterRatio > 0 ? 15 : 11;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = accent;
    ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
    ctx.fillStyle = fill;
    ctx.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
    drawPixelText(ctx, clampedLabel, bx + 6, by + 3, accent, false);
    if (meterRatio > 0) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(bx + 5, by + 10, bw - 10, 3);
      ctx.fillStyle = accent;
      ctx.fillRect(bx + 5, by + 10, Math.max(2, Math.round((bw - 10) * meterRatio)), 3);
    }
  }
}

function drawBossSurgeOverlay(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  shifts: ViewportShipShifts,
  layout: HudLayoutSpec,
): void {
  if (state.mode !== 'combat' || !state.isBossEncounter || !state.enemy) return;
  const fg = state.flagship;
  const cf = layout.combatField;
  const blink = (Math.floor(state.tick / 7) & 1) === 0;

  if (fg.surgeFlashSec > 0) {
    const a = Math.min(0.32, fg.surgeFlashSec * 0.42);
    const isShieldFlash = fg.activeSurgeLabel.includes('SUPER-SHIELD');
    ctx.fillStyle = isShieldFlash ? `rgba(122, 232, 104, ${a.toFixed(2)})` : `rgba(255, 92, 46, ${a.toFixed(2)})`;
    ctx.fillRect(cf.x, cf.y, cf.w, cf.h);
  }

  drawBossSurgeTelegraphBars(
    ctx,
    layout.combatModes.boss.enemyHeader,
    fg.pendingSurgeKind,
    fg.surgeWarningRatio,
    fg.activeSurgeTimerSec,
    fg.activeSurgeLabel,
    state.enemy.originX + shifts.enemy.x,
    state.enemy.originY + shifts.enemy.y,
    state.tick,
    layout,
  );

  const maxBannerW = layout.combatModes.boss.playerPane.w - 10;
  if (fg.surgeWarningRatio > 0 && fg.pendingSurgeKind !== 'none') {
    const secs = Math.max(0.1, fg.surgeTimerSec).toFixed(1);
    const kindText =
      fg.pendingSurgeKind === 'drone_overload'
        ? 'DRONE POWER SURGE'
        : fg.pendingSurgeKind === 'laser_volley'
          ? 'LASER VOLLEY SURGE'
          : 'SUPER-SHIELD SURGE';
    const label = truncatePixelText(`WARNING: ${kindText} IN ${secs}S!`, maxBannerW - 16);
    const isShield = fg.pendingSurgeKind === 'super_shield';
    const accent = isShield ? (blink ? '#c9ffba' : PALETTE.overshieldLime) : blink ? '#ffe89e' : PALETTE.readyHot;
    const fill = isShield ? '#183d21' : '#5a161c';
    const bw = Math.min(maxBannerW, measurePixelText(label) + 16);
    const bx = cf.x + 6;
    const by = cf.y + 14;
    drawBevelPanel(ctx, { x: bx, y: by, w: bw, h: 17 }, fill, accent, PALETTE.ink);
    drawPixelText(ctx, label, bx + 8, by + 4, accent, false);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx + 6, by + 11, bw - 12, 3);
    ctx.fillStyle = accent;
    ctx.fillRect(bx + 6, by + 11, Math.max(2, Math.round((bw - 12) * fg.surgeWarningRatio)), 3);
  } else if (fg.activeSurgeTimerSec > 0 && fg.activeSurgeLabel.length > 0) {
    const isShield = fg.activeSurgeLabel.includes('SUPER-SHIELD');
    const suffix = fg.surgeDroneExpireSec > 0 ? ` (${fg.surgeDroneExpireSec.toFixed(1)}S)` : '';
    const label = truncatePixelText(`POWER SURGE // ${fg.activeSurgeLabel}${suffix}`, maxBannerW - 14);
    const accent = isShield ? PALETTE.overshieldLime : blink ? PALETTE.autoFireGold : PALETTE.fireOrange;
    const fill = isShield ? '#173820' : '#4f1e14';
    const bw = Math.min(maxBannerW, measurePixelText(label) + 14);
    const bx = cf.x + 6;
    const by = cf.y + 14;
    drawBevelPanel(ctx, { x: bx, y: by, w: bw, h: 14 }, fill, accent, PALETTE.ink);
    drawPixelText(ctx, label, bx + 7, by + 4, accent, false);
  }
}

function drawEventModal(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const ev = state.activeEvent;
  if (!ev) return;
  ctx.fillStyle = 'rgba(5, 8, 14, 0.72)';
  ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.combatField.h);
  const layout = getEventModalLayout(ev.choices.length, hudLayout);
  const { panel, choiceRects, continueButton } = layout;

  const catColor =
    ev.category === 'hostile'
      ? PALETTE.readyHot
      : ev.category === 'nebula'
        ? '#c084fc'
        : ev.category === 'distress'
          ? PALETTE.fireOrange
          : ev.category === 'quest'
            ? PALETTE.autoFireGold
            : ev.category === 'friendly'
              ? PALETTE.reactorGreen
              : PALETTE.textBlueOption;

  drawBevelPanel(ctx, panel, '#161d29', catColor, PALETTE.ink);
  // Header band
  ctx.fillStyle = '#1f293a';
  ctx.fillRect(panel.x + 2, panel.y + 2, panel.w - 4, 20);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(panel.x + 2, panel.y + 22, panel.w - 4, 2);
  const catTag = `[${ev.category.toUpperCase()}]`;
  drawPixelText(ctx, catTag, panel.x + 12, panel.y + 9, catColor);
  drawPixelText(ctx, ev.title, panel.x + 18 + measurePixelText(catTag), panel.y + 9, PALETTE.textPrimary);
  const secTag = `SEC ${state.sectorIndex + 1}/8`;
  drawPixelText(ctx, secTag, panel.x + panel.w - measurePixelText(secTag) - 12, panel.y + 9, PALETTE.textMuted, false);

  // Narrative readout well
  const bodyBox: PixelRect = { x: panel.x + 14, y: panel.y + 30, w: panel.w - 28, h: 42 };
  drawBevelPanel(ctx, bodyBox, '#0f141e', PALETTE.ironMid, PALETTE.ink);
  ev.body.slice(0, 3).forEach((line, i) => {
    drawPixelText(ctx, line.slice(0, 108), bodyBox.x + 10, bodyBox.y + 8 + i * 11, PALETTE.textPrimary, false);
  });

  if (ev.resolvedText === null) {
    ev.choices.slice(0, choiceRects.length).forEach((ch, i) => {
      const r = choiceRects[i]!;
      const hovered = ch.eligible && pointInRect(ui.pointerX, ui.pointerY, r);
      const isUnlockedBlue = ch.isBlue && ch.eligible;
      const isLockedBlue = ch.isBlue && !ch.eligible;
      drawRetroButton(ctx, r, {
        fill: isUnlockedBlue ? (hovered ? '#1c4d66' : '#14374a') : isLockedBlue ? '#171b24' : hovered ? '#314056' : '#232e3f',
        topEdge: isUnlockedBlue ? PALETTE.textBlueOption : isLockedBlue ? '#333c4d' : PALETTE.ironLight,
        bottomEdge: PALETTE.ink,
        hovered,
        disabled: !ch.eligible,
        shadowPx: 2,
        outlinePx: isUnlockedBlue ? 2 : 1,
      });
      if (isUnlockedBlue) {
        ctx.fillStyle = PALETTE.textBlueOption;
        ctx.fillRect(r.x + 3, r.y + 3, 2, r.h - 6);
      }
      const prefix = isUnlockedBlue
        ? `${i + 1}. (${ch.badgeText}) `
        : ch.badgeText
          ? `${i + 1}. [${ch.eligible ? ch.badgeText : `REQ: ${ch.badgeText}`}] `
          : `${i + 1}. `;
      const maxChars = Math.floor((r.w - 16) / 4);
      const full = `${prefix}${ch.label}`.slice(0, maxChars);
      drawPixelText(
        ctx,
        full,
        r.x + 8,
        r.y + 7,
        isUnlockedBlue ? PALETTE.textBlueOption : ch.eligible ? PALETTE.textPrimary : '#7b889c',
        false,
      );
    });
  } else {
    const resBox: PixelRect = { x: panel.x + 14, y: panel.y + 86, w: panel.w - 28, h: 92 };
    drawBevelPanel(ctx, resBox, '#111a24', PALETTE.shieldCyan, PALETTE.ink);
    drawPixelText(ctx, 'OUTCOME LOG', resBox.x + 12, resBox.y + 10, PALETTE.shieldCyan);
    const wrapped = wrapPixelLines(ev.resolvedText, 102);
    wrapped.slice(0, 4).forEach((ln, i) => {
      drawPixelText(ctx, ln, resBox.x + 12, resBox.y + 26 + i * 11, PALETTE.textPrimary, false);
    });
    if (ev.rewardSummary) {
      drawPixelText(ctx, ev.rewardSummary.slice(0, 102), resBox.x + 12, resBox.y + 72, PALETTE.autoFireGold);
    }
    drawRetroButton(ctx, continueButton, {
      fill: ev.pendingCombat ? '#542329' : '#234c3f',
      topEdge: ev.pendingCombat ? PALETTE.readyHot : PALETTE.reactorGreen,
      bottomEdge: PALETTE.ink,
      hovered: pointInRect(ui.pointerX, ui.pointerY, continueButton),
      shadowPx: 3,
      outlinePx: 2,
    });
    const cta = ev.pendingCombat
      ? 'BATTLE STATIONS! [ENTER]'
      : ev.pendingStore
        ? 'OPEN TRADING POST [ENTER]'
        : 'CONTINUE [ENTER]';
    drawPixelText(
      ctx,
      cta,
      continueButton.x + Math.floor((continueButton.w - measurePixelText(cta)) / 2),
      continueButton.y + 8,
      PALETTE.textPrimary,
    );
  }
}

function drawSurrenderModal(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const offer = state.surrenderOffer;
  if (!offer) return;
  ctx.fillStyle = 'rgba(5, 8, 14, 0.68)';
  ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.combatField.h);
  const layout = getSurrenderModalLayout(offer.isSlaver, hudLayout);
  const { panel, acceptButton, ransomButton, refuseButton } = layout;

  drawBevelPanel(ctx, panel, '#1c202b', offer.isSlaver ? PALETTE.fireOrange : PALETTE.autoFireGold, PALETTE.ink);
  const title = offer.isSlaver ? 'INCOMING HAIL // SLAVER DILEMMA' : 'INCOMING HAIL // SURRENDER OFFER';
  drawPixelText(ctx, title, panel.x + Math.floor((panel.w - measurePixelText(title)) / 2), panel.y + 11, offer.isSlaver ? PALETTE.fireOrange : PALETTE.autoFireGold);

  const hailBox: PixelRect = { x: panel.x + 16, y: panel.y + 26, w: panel.w - 32, h: 42 };
  drawBevelPanel(ctx, hailBox, '#111620', PALETTE.ironMid, PALETTE.ink);
  offer.hailLines.forEach((line, i) => {
    drawPixelText(ctx, line.slice(0, 90), hailBox.x + 10, hailBox.y + 8 + i * 11, PALETTE.textPrimary, false);
  });

  const lootBox: PixelRect = { x: panel.x + 16, y: panel.y + 74, w: panel.w - 32, h: 26 };
  drawBevelPanel(ctx, lootBox, '#141e27', PALETTE.shieldCyan, PALETTE.ink);
  let lx = lootBox.x + 10;
  if (offer.isSlaver && offer.captiveSpecies) {
    const pKey = `portrait_${offer.captiveSpecies}`;
    if (hasSprite(pKey)) {
      drawSprite1x(ctx, pKey, lx, lootBox.y + 5, { frame: 0, useAnchor: false });
      lx += 22;
    }
    const spSpec = SPECIES_SPECS[offer.captiveSpecies];
    drawPixelText(
      ctx,
      `CAPTIVE: ${offer.captiveCallsign?.toUpperCase()} (${spSpec.displayName.toUpperCase()})  |  +${offer.scrap} SCRAP  +${offer.fuel} FUEL`,
      lx,
      lootBox.y + 10,
      spSpec.accentColor,
      false,
    );
  } else {
    const extra = offer.bonusWeaponId
      ? `  +${getWeaponBlueprint(offer.bonusWeaponId).displayName.toUpperCase()}`
      : offer.bonusDroneId
        ? `  +${getDroneBlueprint(offer.bonusDroneId).displayName.toUpperCase()}`
        : offer.bonusAugmentId
          ? `  +${getAugmentSpec(offer.bonusAugmentId).shortCode} AUG`
          : '';
    drawPixelText(
      ctx,
      `OFFER: +${offer.scrap} SCRAP  +${offer.fuel} FUEL  +${offer.ordnance} ORD  +${offer.droneParts} DRN${extra}`,
      lx,
      lootBox.y + 10,
      PALETTE.autoFireGold,
      false,
    );
  }

  drawRetroButton(ctx, acceptButton, {
    fill: '#20493b',
    topEdge: PALETTE.reactorGreen,
    hovered: pointInRect(ui.pointerX, ui.pointerY, acceptButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const accLbl =
    offer.isSlaver && offer.captiveSpecies
      ? `1. ACCEPT CEASEFIRE — FREE ${offer.captiveCallsign?.toUpperCase()} (+${offer.scrap} SCRAP)`
      : `1. ACCEPT SURRENDER & CLAIM SUPPLIES`;
  drawPixelText(ctx, accLbl, acceptButton.x + 12, acceptButton.y + 8, PALETTE.textPrimary);

  if (ransomButton) {
    drawRetroButton(ctx, ransomButton, {
      fill: '#3d331b',
      topEdge: PALETTE.autoFireGold,
      hovered: pointInRect(ui.pointerX, ui.pointerY, ransomButton),
      shadowPx: 3,
      outlinePx: 2,
    });
    drawPixelText(
      ctx,
      `2. DEMAND HEAVY RANSOM (+${offer.ransomScrap} SCRAP +${offer.fuel} FUEL +${offer.ordnance} ORD)`,
      ransomButton.x + 12,
      ransomButton.y + 8,
      PALETTE.autoFireGold,
    );
  }

  drawRetroButton(ctx, refuseButton, {
    fill: '#4d2329',
    topEdge: PALETTE.readyHot,
    hovered: pointInRect(ui.pointerX, ui.pointerY, refuseButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const refNum = ransomButton ? '3' : '2';
  drawPixelText(
    ctx,
    `${refNum}. REJECT HAIL — CONTINUE ASSAULT (CREW-KILL BONUS!)`,
    refuseButton.x + 12,
    refuseButton.y + 8,
    '#ffb8b8',
  );
}

function drawSectorTreeModal(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const { panel, backButton } = getSectorTreeModalLayout(hudLayout);
  const off = computeViewportShipShifts(hudLayout, false).mapOffset;
  drawBackdrop1x(ctx, 'bg_sector_map_plate', hudLayout, { scale: 1 });
  ctx.fillStyle = 'rgba(7, 10, 16, 0.42)';
  ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.viewport.h - hudLayout.topBar.h);
  drawMonitorFrame(ctx, panel, 'rgba(10, 15, 24, 0.62)');

  const headerBar: PixelRect = { x: panel.x + 2, y: panel.y + 2, w: panel.w - 4, h: 22 };
  ctx.fillStyle = '#19212e';
  ctx.fillRect(headerBar.x, headerBar.y, headerBar.w, headerBar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(headerBar.x, headerBar.y + headerBar.h - 1, headerBar.w, 1);
  drawPixelText(ctx, `SECTOR TREE [1-8]  //  CURRENT: SECTOR ${state.sectorIndex + 1}`, panel.x + 10, panel.y + 9, PALETTE.autoFireGold);

  // Category legend chips
  ctx.fillStyle = PALETTE.reactorGreen;
  ctx.fillRect(panel.x + 286, panel.y + 9, 6, 6);
  drawPixelText(ctx, 'FRIENDLY', panel.x + 295, panel.y + 10, PALETTE.reactorGreen, false);
  ctx.fillStyle = PALETTE.damageRed;
  ctx.fillRect(panel.x + 340, panel.y + 9, 6, 6);
  drawPixelText(ctx, 'HOSTILE', panel.x + 349, panel.y + 10, '#ff8080', false);
  ctx.fillStyle = '#b47aff';
  ctx.fillRect(panel.x + 390, panel.y + 9, 6, 6);
  drawPixelText(ctx, 'NEBULA', panel.x + 399, panel.y + 10, '#c799ff', false);

  drawRetroButton(ctx, backButton, {
    fill: PALETTE.ironMid,
    hovered: pointInRect(ui.pointerX, ui.pointerY, backButton),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(ctx, 'MAP', backButton.x + 18, backButton.y + 4, PALETTE.textPrimary, false);

  const tree = state.sectorTree;
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const current = byId.get(tree.currentNodeId);
  const hoveredId = hitTestSectorTreeNode(state, ui.pointerX, ui.pointerY, hudLayout);
  const hovered = hoveredId ? byId.get(hoveredId) : null;

  // Vertical column guides S1..S8
  for (let col = 0; col < 8; col += 1) {
    const cx = 96 + off.x + col * 64;
    ctx.fillStyle = col === state.sectorIndex ? 'rgba(99, 226, 107, 0.14)' : 'rgba(86, 100, 122, 0.12)';
    ctx.fillRect(cx, panel.y + 38, 1, panel.h - 68);
    const lbl = `S${col + 1}`;
    drawPixelText(ctx, lbl, cx - 3, panel.y + 30, col === state.sectorIndex ? PALETTE.reactorGreen : col === 7 ? PALETTE.autoFireGold : PALETTE.textMuted, false);
  }

  // Forward edges
  for (const node of tree.nodes) {
    for (const nid of node.nextIds) {
      const dst = byId.get(nid);
      if (!dst) continue;
      const isChoice = node.id === current?.id;
      const isTraversed = node.visited && dst.visited;
      if (isChoice) {
        drawPixelLine(ctx, node.x + off.x, node.y + off.y, dst.x + off.x, dst.y + off.y, PALETTE.reactorGreen, 2);
      } else if (isTraversed) {
        drawPixelLine(ctx, node.x + off.x, node.y + off.y, dst.x + off.x, dst.y + off.y, PALETTE.autoFireGold, 1);
      } else {
        drawDashedPixelLine(ctx, node.x + off.x, node.y + off.y, dst.x + off.x, dst.y + off.y, 'rgba(131, 147, 171, 0.36)', 3, 3);
      }
    }
  }

  // Nodes
  for (const node of tree.nodes) {
    const nx = node.x + off.x;
    const ny = node.y + off.y;
    const isCur = node.id === current?.id;
    const isNext = Boolean(current?.nextIds.includes(node.id));
    const isHov = node.id === hovered?.id;
    const r = isCur || node.col === 7 ? 9 : isNext ? 8 : 6;
    const fill =
      node.category === 'friendly' ? '#2c7d42' : node.category === 'nebula' ? '#6a3fa8' : '#9c2d35';
    const bright =
      node.category === 'friendly' ? PALETTE.reactorGreen : node.category === 'nebula' ? '#c799ff' : PALETTE.readyHot;

    if (isNext || (isHov && isNext)) {
      ctx.fillStyle = isHov ? '#ffffff' : PALETTE.autoFireGold;
      ctx.fillRect(nx - r - 3, ny - r - 3, (r + 3) * 2 + 1, (r + 3) * 2 + 1);
    }
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(nx - r - 1, ny - r - 1, (r + 1) * 2 + 1, (r + 1) * 2 + 1);
    ctx.fillStyle = isCur ? PALETTE.textPrimary : isNext || node.visited ? bright : fill;
    ctx.fillRect(nx - r, ny - r, r * 2 + 1, r * 2 + 1);
    ctx.fillStyle = fill;
    ctx.fillRect(nx - r + 2, ny - r + 2, (r - 2) * 2 + 1, (r - 2) * 2 + 1);

    const shortTag = isCur ? 'YOU' : node.col === 7 ? 'CITADEL' : node.displayName.split(' ')[0]!.slice(0, 11);
    const tw = measurePixelText(shortTag);
    drawPixelText(ctx, shortTag, nx - Math.floor(tw / 2), ny + r + 4, isNext ? PALETTE.autoFireGold : isCur ? PALETTE.reactorGreen : PALETTE.textMuted, false);
    if (isNext) {
      drawPixelText(ctx, 'GO', nx - Math.floor(measurePixelText('GO') / 2), ny - 2, '#ffffff', false);
    }
  }

  // Footer
  const footY = panel.y + panel.h - 17;
  ctx.fillStyle = '#151c27';
  ctx.fillRect(panel.x + 2, footY - 3, panel.w - 4, 18);
  const foot = hovered
    ? `SECTOR ${hovered.col + 1}: ${hovered.displayName} [${hovered.category.toUpperCase()}] - ${current?.nextIds.includes(hovered.id) ? 'CLICK TO WARP INTO SECTOR' : hovered.id === current?.id ? 'CURRENT SECTOR' : 'LINKED LATER ON ROUTE'}`
    : `CHOOSE A HIGHLIGHTED SECTOR ${Math.min(8, state.sectorIndex + 2)} ROUTE TO WARP FORWARD (GREEN=FRIENDLY RED=HOSTILE VIOLET=NEBULA)`;
  drawPixelText(ctx, foot, panel.x + 10, footY + 3, hovered && current?.nextIds.includes(hovered.id) ? PALETTE.reactorGreen : PALETTE.textPrimary, false);
}

function drawVictoryScreen(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  drawBackdrop1x(ctx, 'bg_vista_citadel_sector8', hudLayout, { scale: 1 });
  ctx.fillStyle = 'rgba(5, 10, 16, 0.56)';
  ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.viewport.h - hudLayout.topBar.h);

  const { panel, statsBox, crewBox, playAgainButton, hangarButton } = getRunVictoryLayout(hudLayout);
  drawBevelPanel(ctx, panel, '#121d26', PALETTE.autoFireGold, PALETTE.ink);

  // Header celebration band
  ctx.fillStyle = '#1b2e3b';
  ctx.fillRect(panel.x + 2, panel.y + 2, panel.w - 4, 42);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(panel.x + 2, panel.y + 44, panel.w - 4, 2);

  const title = 'VICTORY // SOVEREIGN DREADNOUGHT DESTROYED';
  drawPixelText(ctx, title, panel.x + Math.floor((panel.w - measurePixelText(title)) / 2), panel.y + 10, PALETTE.autoFireGold);
  const sub = `${state.player.displayName.toUpperCase()} SAVED THE CITADEL ANCHOR — ALL 3 PHASES NEUTRALIZED`;
  drawPixelText(ctx, sub, panel.x + Math.floor((panel.w - measurePixelText(sub)) / 2), panel.y + 22, PALETTE.reactorGreen, false);
  const scoreBanner = `FINAL SCORE: ${state.runStats.victoryScore}   //   DIFFICULTY: ${state.difficulty.toUpperCase()}`;
  drawPixelText(ctx, scoreBanner, panel.x + Math.floor((panel.w - measurePixelText(scoreBanner)) / 2), panel.y + 33, PALETTE.textBlueOption, false);

  // Left box: Run Summary Telemetry
  drawBevelPanel(ctx, statsBox, '#0d141c', PALETTE.shieldCyan, PALETTE.ink);
  drawPixelText(ctx, 'MISSION SUMMARY', statsBox.x + 10, statsBox.y + 8, PALETTE.shieldCyan);
  ctx.fillStyle = PALETTE.ironMid;
  ctx.fillRect(statsBox.x + 8, statsBox.y + 17, statsBox.w - 16, 1);

  const statsRows: readonly { readonly label: string; readonly value: string; readonly color: string }[] = [
    { label: 'FINAL SCORE', value: String(state.runStats.victoryScore), color: PALETTE.autoFireGold },
    { label: 'SECTORS CLEARED', value: `${state.runStats.sectorsCleared} / 8`, color: PALETTE.reactorGreen },
    { label: 'SHIPS DEFEATED', value: String(state.runStats.shipsDefeated), color: PALETTE.textPrimary },
    { label: 'SCRAP COLLECTED', value: String(state.runStats.scrapCollected), color: PALETTE.autoFireGold },
    { label: 'BEACONS EXPLORED', value: String(state.runStats.beaconsExplored), color: PALETTE.textPrimary },
    { label: 'HULL INTEGRITY', value: `${state.player.hull} / ${state.player.maxHull}`, color: state.player.hull > 10 ? PALETTE.hullGood : PALETTE.hullWarn },
    { label: 'CREW CASUALTIES', value: String(state.runStats.crewLost), color: state.runStats.crewLost > 0 ? PALETTE.hullWarn : PALETTE.reactorGreen },
    { label: 'DREADNOUGHT AI', value: state.flagship.aiFallbackActive ? 'TRIGGERED' : 'SUPPRESSED', color: state.flagship.aiFallbackActive ? PALETTE.ionAzure : PALETTE.textMuted },
  ];
  statsRows.forEach((row, i) => {
    const ry = statsBox.y + 24 + i * 14;
    ctx.fillStyle = i % 2 === 0 ? '#121c27' : '#0f1721';
    ctx.fillRect(statsBox.x + 8, ry - 2, statsBox.w - 16, 12);
    drawPixelText(ctx, row.label, statsBox.x + 12, ry + 1, PALETTE.textMuted, false);
    drawPixelText(ctx, row.value, statsBox.x + statsBox.w - measurePixelText(row.value) - 12, ry + 1, row.color, false);
  });

  // Right box: Crew Roster & Fallen Boarder Sacrifice Honors
  drawBevelPanel(ctx, crewBox, '#0d141c', PALETTE.reactorGreen, PALETTE.ink);
  const survivors = state.player.crew.filter((c) => c.owner === 'player' && c.hp > 0);
  const fallenBoarders = state.runStats.fallenBoardersOnVictory;
  const rosterEntries: readonly {
    readonly callsign: string;
    readonly species: SpeciesId;
    readonly status: 'ACTIVE' | 'SACRIFICE';
  }[] = [
    ...survivors.map((c) => ({ callsign: c.callsign, species: c.species, status: 'ACTIVE' as const })),
    ...fallenBoarders.map((f) => ({ callsign: f.callsign, species: f.species, status: 'SACRIFICE' as const })),
  ];
  drawPixelText(
    ctx,
    `CREW ROSTER (${survivors.length} ALIVE${fallenBoarders.length > 0 ? ` / ${fallenBoarders.length} KIA` : ''})`,
    crewBox.x + 10,
    crewBox.y + 8,
    PALETTE.reactorGreen,
  );
  ctx.fillStyle = PALETTE.ironMid;
  ctx.fillRect(crewBox.x + 8, crewBox.y + 17, crewBox.w - 16, 1);

  if (rosterEntries.length === 0) {
    drawPixelText(ctx, 'ALL HANDS GAVE THEIR LIVES', crewBox.x + 28, crewBox.y + 62, PALETTE.autoFireGold, false);
    drawPixelText(ctx, 'THE CITADEL STANDS FOREVER.', crewBox.x + 26, crewBox.y + 76, PALETTE.textPrimary, false);
  } else {
    const compact = rosterEntries.length > 6;
    const rowH = compact ? 15 : 19;
    rosterEntries.slice(0, 8).forEach((entry, i) => {
      const cy = crewBox.y + 22 + i * rowH;
      const spec = SPECIES_SPECS[entry.species];
      ctx.fillStyle = entry.status === 'SACRIFICE' ? '#2b191d' : '#15202b';
      ctx.fillRect(crewBox.x + 8, cy, crewBox.w - 16, rowH - 2);
      const pKey = `portrait_${entry.species}`;
      if (hasSprite(pKey) && !compact) {
        ctx.save();
        if (entry.status === 'SACRIFICE') ctx.globalAlpha = 0.65;
        drawSprite1x(ctx, pKey, crewBox.x + 10, cy + 1, { frame: entry.status === 'SACRIFICE' ? 1 : 0, useAnchor: false });
        ctx.restore();
      }
      const tx = compact ? crewBox.x + 12 : crewBox.x + 30;
      const ty = compact ? cy + 4 : cy + 6;
      drawPixelText(ctx, `${entry.callsign.toUpperCase()} (${spec.displayName.toUpperCase()})`, tx, ty, spec.accentColor, false);
      const badge = entry.status === 'SACRIFICE' ? 'KIA HONOR' : 'SURVIVED';
      drawPixelText(
        ctx,
        badge,
        crewBox.x + crewBox.w - measurePixelText(badge) - 12,
        ty,
        entry.status === 'SACRIFICE' ? PALETTE.autoFireGold : PALETTE.reactorGreen,
        false,
      );
    });
  }

  drawRetroButton(ctx, playAgainButton, {
    fill: '#235941',
    topEdge: PALETTE.reactorGreen,
    bottomEdge: '#0f291e',
    hovered: pointInRect(ui.pointerX, ui.pointerY, playAgainButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const playLbl = 'PLAY AGAIN';
  drawPixelText(ctx, playLbl, playAgainButton.x + Math.floor((playAgainButton.w - measurePixelText(playLbl)) / 2), playAgainButton.y + 8, PALETTE.textPrimary);

  drawRetroButton(ctx, hangarButton, {
    fill: '#223a4f',
    topEdge: PALETTE.shieldCyan,
    bottomEdge: '#101d28',
    hovered: pointInRect(ui.pointerX, ui.pointerY, hangarButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const hangLbl = 'RETURN TO HANGAR';
  drawPixelText(ctx, hangLbl, hangarButton.x + Math.floor((hangarButton.w - measurePixelText(hangLbl)) / 2), hangarButton.y + 8, PALETTE.textPrimary);
}

function drawVictoryModal(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const reward = state.victoryReward;
  if (!reward) return;
  ctx.fillStyle = 'rgba(5, 7, 12, 0.56)';
  ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.combatField.h);
  const { panel, claimButton } = getVictoryModalRects(hudLayout);
  drawBevelPanel(ctx, panel, '#1c2430', reward.reason === 'crew_eliminated' ? PALETTE.textBlueOption : PALETTE.autoFireGold, PALETTE.ink);
  const heading =
    reward.reason === 'flagship_phase_cleared'
      ? 'DREADNOUGHT RETREATING — WING SHEARED!'
      : reward.reason === 'distress_salvage'
        ? 'SALVAGE RECOVERED'
        : reward.reason === 'surrender_accepted'
          ? 'CEASEFIRE TERMS ACCEPTED'
          : reward.reason === 'crew_eliminated'
            ? 'CREW NEUTRALIZED // INTACT HULL'
            : 'HOSTILE VESSEL DESTROYED';
  drawPixelText(ctx, heading, panel.x + Math.floor((panel.w - measurePixelText(heading)) / 2), panel.y + 12, reward.reason === 'crew_eliminated' ? PALETTE.textBlueOption : PALETTE.reactorGreen);
  drawPixelText(ctx, reward.enemyName, panel.x + Math.floor((panel.w - measurePixelText(reward.enemyName)) / 2), panel.y + 23, PALETTE.textMuted);

  const rowBox: PixelRect = { x: panel.x + 16, y: panel.y + 38, w: panel.w - 32, h: 66 };
  drawBevelPanel(ctx, rowBox, '#121821', PALETTE.ironMid, PALETTE.ink);
  drawPixelText(ctx, `SCRAP REWARD:  +${reward.scrap}`, rowBox.x + 14, rowBox.y + 8, PALETTE.autoFireGold);
  drawPixelText(ctx, `FUEL CELLS:    +${reward.fuel}`, rowBox.x + 14, rowBox.y + 19, PALETTE.textPrimary);
  drawPixelText(ctx, `ORDNANCE:      +${reward.ordnance}`, rowBox.x + 14, rowBox.y + 30, PALETTE.batteryAmber);
  drawPixelText(ctx, `DRONE PARTS:   +${reward.droneParts}`, rowBox.x + 14, rowBox.y + 41, PALETTE.shieldCyan);
  if (reward.bonusNote) {
    const maxNoteW = rowBox.w - 20;
    let noteText = reward.bonusNote;
    if (measurePixelText(noteText) > maxNoteW) {
      const ellipsis = '...';
      let cut = noteText.length;
      while (cut > 1 && measurePixelText(noteText.slice(0, cut) + ellipsis) > maxNoteW) {
        cut -= 1;
      }
      noteText = `${noteText.slice(0, cut).trimEnd()}${ellipsis}`;
    }
    drawPixelText(ctx, noteText, rowBox.x + 14, rowBox.y + 54, PALETTE.textBlueOption, false);
  }

  drawRetroButton(ctx, claimButton, {
    fill: '#234c3f',
    topEdge: PALETTE.reactorGreen,
    bottomEdge: '#10241e',
    hovered: pointInRect(ui.pointerX, ui.pointerY, claimButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const btnLabel =
    reward.reason === 'flagship_phase_cleared' && reward.nextFlagshipPhase
      ? `PURSUE PHASE ${reward.nextFlagshipPhase} [CITADEL MAP]`
      : 'COLLECT & OPEN JUMP MAP';
  drawPixelText(
    ctx,
    btnLabel,
    claimButton.x + Math.floor((claimButton.w - measurePixelText(btnLabel)) / 2),
    claimButton.y + 7,
    PALETTE.textPrimary,
  );
}

function drawDefeatModal(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  ctx.fillStyle = 'rgba(10, 4, 6, 0.72)';
  ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.combatField.h);
  const { panel, restartButton, hangarButton } = getDefeatModalRects(hudLayout);
  drawBevelPanel(ctx, panel, '#24171a', PALETTE.damageRed, PALETTE.ink);
  const title =
    state.runStats.defeatReason === 'citadel_destroyed'
      ? 'CITADEL ANCHOR LOST'
      : `${state.player.displayName.toUpperCase()} LOST`;
  drawPixelText(ctx, title, panel.x + Math.floor((panel.w - measurePixelText(title)) / 2), panel.y + 18, PALETTE.readyHot);
  const sub =
    state.runStats.defeatReason === 'citadel_destroyed'
      ? 'THE SOVEREIGN DREADNOUGHT DESTROYED HEADQUARTERS'
      : state.runStats.defeatReason === 'crew'
        ? 'ALL CREW MEMBERS LOST IN ACTION'
        : 'HULL INTEGRITY FAILED IN DEEP SPACE';
  drawPixelText(ctx, sub, panel.x + Math.floor((panel.w - measurePixelText(sub)) / 2), panel.y + 40, PALETTE.textMuted, false);
  const statLine = `SEC ${state.sectorIndex + 1}/8   SHIPS: ${state.runStats.shipsDefeated}   SCRAP: ${state.runStats.scrapCollected}`;
  drawPixelText(ctx, statLine, panel.x + Math.floor((panel.w - measurePixelText(statLine)) / 2), panel.y + 62, PALETTE.textPrimary, false);
  drawRetroButton(ctx, restartButton, {
    fill: '#4d2329',
    topEdge: PALETTE.readyHot,
    hovered: pointInRect(ui.pointerX, ui.pointerY, restartButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const label = 'PLAY AGAIN';
  drawPixelText(ctx, label, restartButton.x + Math.floor((restartButton.w - measurePixelText(label)) / 2), restartButton.y + 7, PALETTE.textPrimary);
  drawRetroButton(ctx, hangarButton, {
    fill: '#223347',
    topEdge: PALETTE.shieldCyan,
    hovered: pointInRect(ui.pointerX, ui.pointerY, hangarButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const hLabel = 'HANGAR BAY';
  drawPixelText(ctx, hLabel, hangarButton.x + Math.floor((hangarButton.w - measurePixelText(hLabel)) / 2), hangarButton.y + 7, PALETTE.textPrimary);
}

function drawSectorMapModal(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const { panel, closeButton, distressButton, nextSectorButton } = getSectorMapModalRects(hudLayout);
  const off = computeViewportShipShifts(hudLayout, false).mapOffset;
  const isSector8 = state.sectorIndex >= 7;
  if (isSector8 && hasSprite('bg_vista_citadel_sector8')) {
    drawBackdrop1x(ctx, 'bg_vista_citadel_sector8', hudLayout, { scale: 1 });
    ctx.fillStyle = 'rgba(10, 8, 16, 0.36)';
    ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.viewport.h - hudLayout.topBar.h);
  } else if (hasSprite('bg_sector_map_plate')) {
    drawBackdrop1x(ctx, 'bg_sector_map_plate', hudLayout, { scale: 1 });
    ctx.fillStyle = 'rgba(7, 10, 16, 0.34)';
    ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.viewport.h - hudLayout.topBar.h);
  } else {
    ctx.fillStyle = 'rgba(7, 10, 16, 0.9)';
    ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.viewport.h - hudLayout.topBar.h);
  }

  drawMonitorFrame(ctx, panel, 'rgba(10, 15, 24, 0.54)');
  const map = state.sectorMap;
  const lrsActive = hasLongRangeScanner(state);
  const headerBar: PixelRect = { x: panel.x + 2, y: panel.y + 2, w: panel.w - 4, h: 22 };
  ctx.fillStyle = '#19212e';
  ctx.fillRect(headerBar.x, headerBar.y, headerBar.w, headerBar.h);
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(headerBar.x, headerBar.y + headerBar.h - 1, headerBar.w, 1);

  const catColor =
    state.sectorCategory === 'friendly'
      ? PALETTE.reactorGreen
      : state.sectorCategory === 'nebula'
        ? '#c799ff'
        : '#ff8080';
  drawPixelText(ctx, isSector8 ? 'S8/8: CITADEL DEFENSE' : `S${map.sectorIndex + 1}/8: ${map.displayName}`, panel.x + 10, panel.y + 9, isSector8 ? PALETTE.autoFireGold : catColor);
  if (isSector8 && state.flagship.baseBeaconId) {
    const fg = state.flagship;
    const underSiege = fg.baseAssaultCountdown !== null;
    const bossBlink = (Math.floor(state.tick / 10) & 1) === 0;
    const cdText = underSiege
      ? `BASE SIEGE: ${fg.baseAssaultCountdown}J LEFT!`
      : `BOSS P${fg.phase} -> BASE: ${fg.jumpsToBase}J`;
    const badgeW = measurePixelText(cdText) + 10;
    ctx.fillStyle = underSiege ? '#59161c' : '#3a1d20';
    ctx.fillRect(panel.x + 150, panel.y + 6, badgeW, 13);
    ctx.fillStyle = underSiege && bossBlink ? PALETTE.autoFireGold : PALETTE.readyHot;
    ctx.fillRect(panel.x + 150, panel.y + 6, badgeW, 1);
    ctx.fillRect(panel.x + 150, panel.y + 18, badgeW, 1);
    drawPixelText(ctx, cdText, panel.x + 155, panel.y + 10, underSiege && bossBlink ? PALETTE.autoFireGold : '#ff8c8c', false);
    // Phase 1 / 2 / 3 tracking pips
    ([1, 2, 3] as const).forEach((ph, idx) => {
      const cleared = fg.defeatedPhases.includes(ph);
      const active = fg.phase === ph && !cleared;
      const px = panel.x + 158 + badgeW + idx * 17;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(px, panel.y + 7, 15, 11);
      ctx.fillStyle = cleared ? '#214f36' : active ? '#6e2028' : '#1b222e';
      ctx.fillRect(px + 1, panel.y + 8, 13, 9);
      drawPixelText(ctx, `P${ph}`, px + 3, panel.y + 10, cleared ? PALETTE.reactorGreen : active ? PALETTE.autoFireGold : PALETTE.textMuted, false);
    });
  } else {
    const pursuitStr = `STEP:${state.pursuitJumpCount} EXIT:${map.pursuit.exitOvertakenInJumps}J`;
    drawPixelText(ctx, pursuitStr, panel.x + 216, panel.y + 9, map.pursuit.exitOvertakenInJumps <= 2 ? PALETTE.readyHot : PALETTE.hullWarn);
  }
  if (lrsActive) {
    const lrsBox: PixelRect = { x: panel.x + 318, y: panel.y + 6, w: 72, h: 13 };
    ctx.fillStyle = '#103445';
    ctx.fillRect(lrsBox.x, lrsBox.y, lrsBox.w, lrsBox.h);
    ctx.fillStyle = PALETTE.textBlueOption;
    ctx.fillRect(lrsBox.x, lrsBox.y, lrsBox.w, 1);
    ctx.fillRect(lrsBox.x, lrsBox.y + lrsBox.h - 1, lrsBox.w, 1);
    drawPixelText(ctx, 'LRS SCAN: ON', lrsBox.x + 10, lrsBox.y + 4, PALETTE.textBlueOption, false);
  }

  const nodeById = new Map(map.nodes.map((n) => [n.id, n]));
  const current = nodeById.get(map.currentBeaconId);
  const hovered = map.hoveredBeaconId ? nodeById.get(map.hoveredBeaconId) : null;

  const needsDistressWait = state.fuel <= 0 && !hasUsableFuelStore(state);
  const atExitReady = Boolean(current?.isExit && canPlayerOpenJumpMap(state));
  if (atExitReady) {
    drawRetroButton(ctx, nextSectorButton, {
      fill: '#235941',
      topEdge: PALETTE.autoFireGold,
      bottomEdge: '#0f291e',
      hovered: pointInRect(ui.pointerX, ui.pointerY, nextSectorButton),
      shadowPx: 2,
      outlinePx: 1,
    });
    const exitLbl = state.sectorIndex >= 7 ? 'CITADEL GATE' : 'NEXT SECTOR>';
    drawPixelText(ctx, exitLbl, nextSectorButton.x + 14, nextSectorButton.y + 4, PALETTE.autoFireGold, false);
  } else if (needsDistressWait) {
    drawRetroButton(ctx, distressButton, {
      fill: '#5c3318',
      topEdge: PALETTE.fireOrange,
      bottomEdge: '#291508',
      hovered: pointInRect(ui.pointerX, ui.pointerY, distressButton),
      shadowPx: 2,
      outlinePx: 1,
    });
    drawPixelText(ctx, 'DISTRESS WAIT', distressButton.x + 8, distressButton.y + 4, PALETTE.autoFireGold, false);
  }

  drawRetroButton(ctx, closeButton, {
    fill: PALETTE.ironMid,
    hovered: pointInRect(ui.pointerX, ui.pointerY, closeButton),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(ctx, 'BACK', closeButton.x + 16, closeButton.y + 4, PALETTE.textPrimary, false);

  const mapArea: PixelRect = { x: SECTOR_MAP_BOUNDS.x + off.x - 16, y: SECTOR_MAP_BOUNDS.y + off.y - 4, w: SECTOR_MAP_BOUNDS.w + 32, h: SECTOR_MAP_BOUNDS.h + 16 };
  const frontX = Math.max(mapArea.x, Math.min(mapArea.x + mapArea.w, Math.round(map.pursuit.currentFrontX + off.x)));
  if (frontX > mapArea.x) {
    ctx.fillStyle = 'rgba(190, 42, 52, 0.28)';
    ctx.fillRect(mapArea.x, mapArea.y, frontX - mapArea.x, mapArea.h);
    ctx.fillStyle = PALETTE.readyHot;
    ctx.fillRect(frontX - 1, mapArea.y, 2, mapArea.h);
  }
  // Projected fleet pursuit step bands (+1, +2, +3 jumps)
  const isHalfSpeedNextJump = isNebulaHazard(getPreviewNextJumpHazard(map, needsDistressWait));
  map.pursuit.projectedFrontXByJumps.slice(0, 3).forEach((projX, idx) => {
    const px = Math.round(projX + off.x);
    if (px <= mapArea.x || px >= mapArea.x + mapArea.w) return;
    const isHalfBand = idx === 0 && isHalfSpeedNextJump;
    const col = isHalfBand ? '#c799ff' : idx === 0 ? '#f2742c' : idx === 1 ? '#a8513e' : '#6c3832';
    drawDashedPixelLine(ctx, px, mapArea.y, px, mapArea.y + mapArea.h, col, isHalfBand ? 2 : 3, isHalfBand ? 2 : 4);
    drawPixelText(ctx, isHalfBand ? '+1 0.5X' : `+${idx + 1}`, px + 2, mapArea.y + 4, col, false);
  });

  // Native jump-radius ring around current (and preview ring around hovered) beacon
  if (current) {
    drawPixelCircleDashed(ctx, current.x + off.x, current.y + off.y, map.jumpRadiusPx, 'rgba(99, 226, 107, 0.58)', mapArea);
  }
  if (hovered && hovered.id !== current?.id) {
    drawPixelCircleDashed(ctx, hovered.x + off.x, hovered.y + off.y, map.jumpRadiusPx, 'rgba(73, 198, 242, 0.45)', mapArea);
  }

  // Faint web links
  const drawn = new Set<string>();
  for (const node of map.nodes) {
    for (const nid of node.neighborIds) {
      const pairKey = node.id < nid ? `${node.id}:${nid}` : `${nid}:${node.id}`;
      if (drawn.has(pairKey)) continue;
      drawn.add(pairKey);
      const other = nodeById.get(nid);
      if (!other) continue;
      const isFromCurrent = node.id === current?.id || other.id === current?.id;
      const isFromHover = hovered !== null && hovered !== undefined && (node.id === hovered.id || other.id === hovered.id);
      if (isFromCurrent) {
        drawDashedPixelLine(ctx, node.x + off.x, node.y + off.y, other.x + off.x, other.y + off.y, PALETTE.reactorGreen, 4, 2);
      } else if (isFromHover) {
        drawDashedPixelLine(ctx, node.x + off.x, node.y + off.y, other.x + off.x, other.y + off.y, PALETTE.shieldCyan, 3, 3);
      } else {
        drawDashedPixelLine(ctx, node.x + off.x, node.y + off.y, other.x + off.x, other.y + off.y, 'rgba(131, 147, 171, 0.24)', 1, 5);
      }
    }
  }

  // Sector 8 Sovereign Dreadnought predicted advance route toward Citadel Base
  if (isSector8 && state.flagship.routeBeaconIds.length >= 2 && !state.flagship.defeatedPhases.includes(3)) {
    const route = state.flagship.routeBeaconIds;
    for (let i = 0; i < route.length - 1; i += 1) {
      const a = nodeById.get(route[i]!);
      const b = nodeById.get(route[i + 1]!);
      if (a && b) {
        drawPixelLine(ctx, a.x + off.x, a.y + off.y, b.x + off.x, b.y + off.y, 'rgba(255, 79, 79, 0.72)', 2);
      }
    }
  }

  // Beacons
  const nextJumpDanger = new Set(map.pursuit.overtakenNodeIdsNextJump);
  for (const node of map.nodes) {
    const nx = node.x + off.x;
    const ny = node.y + off.y;
    const isCurrent = node.id === current?.id;
    const isReachable = Boolean(current?.neighborIds.includes(node.id));
    const isHovered = node.id === hovered?.id;
    const r = isCurrent || node.isExit ? 6 : 4;

    if (isNebulaHazard(node.hazard)) {
      ctx.fillStyle = node.hazard === 'ion_storm' ? 'rgba(148, 86, 232, 0.44)' : 'rgba(130, 86, 204, 0.32)';
      ctx.fillRect(nx - 13, ny - 11, 26, 22);
    }
    if (isHovered && (isReachable || (isCurrent && node.isExit))) {
      ctx.fillStyle = PALETTE.autoFireGold;
      ctx.fillRect(nx - r - 3, ny - r - 3, (r + 3) * 2 + 1, (r + 3) * 2 + 1);
    }
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(nx - r - 1, ny - r - 1, (r + 1) * 2 + 1, (r + 1) * 2 + 1);
    ctx.fillStyle = isCurrent
      ? PALETTE.reactorGreen
      : node.overtaken
        ? PALETTE.damageRed
        : node.hasStore
          ? PALETTE.shieldCyan
          : node.hasRepairStation
            ? '#6be3ff'
            : node.isExit
              ? PALETTE.autoFireGold
              : node.hasQuest
                ? PALETTE.overshieldLime
                : node.hasDistress
                  ? PALETTE.fireOrange
                  : node.visited
                    ? PALETTE.ironHighlight
                    : isReachable
                      ? PALETTE.textPrimary
                      : PALETTE.ironLight;
    ctx.fillRect(nx - r, ny - r, r * 2 + 1, r * 2 + 1);

    if (node.hasStore) {
      drawPixelText(ctx, 'STORE', nx - Math.floor(measurePixelText('STORE') / 2), ny - 13, PALETTE.shieldCyan);
    } else if (node.hasRepairStation) {
      drawPixelText(ctx, 'REPAIR', nx - Math.floor(measurePixelText('REPAIR') / 2), ny - 13, '#6be3ff');
    } else if (node.isExit) {
      const exitTag = isSector8 ? 'BASE' : node.overtaken ? 'EXIT!' : 'EXIT';
      drawPixelText(ctx, exitTag, nx - Math.floor(measurePixelText(exitTag) / 2), ny - 15, node.overtaken ? PALETTE.readyHot : PALETTE.autoFireGold);
    } else if (node.hasQuest && !node.visited) {
      drawPixelText(ctx, 'QUEST', nx - Math.floor(measurePixelText('QUEST') / 2), ny - 13, PALETTE.overshieldLime);
    } else if (node.hasDistress && !node.visited) {
      drawPixelText(ctx, 'SOS', nx - Math.floor(measurePixelText('SOS') / 2), ny - 12, PALETTE.fireOrange);
    } else if (isCurrent) {
      drawPixelText(ctx, 'YOU', nx - Math.floor(measurePixelText('YOU') / 2), ny - 14, PALETTE.reactorGreen);
    }
    if (nextJumpDanger.has(node.id) && !node.overtaken) {
      drawPixelText(ctx, '!', nx + r + 3, ny - r - 1, PALETTE.readyHot);
    }

    // Pulsing crimson Sovereign Dreadnought pursuit badge on Sector 8 Citadel map
    if (isSector8 && state.flagship.beaconId === node.id && !state.flagship.defeatedPhases.includes(3)) {
      const pulse = (Math.floor(state.tick / 10) & 1) === 0;
      const bossTag = `BOSS P${state.flagship.phase}`;
      const bw = measurePixelText(bossTag) + 6;
      const bx = nx - Math.floor(bw / 2);
      const by = ny - 25;
      ctx.fillStyle = pulse ? PALETTE.autoFireGold : PALETTE.readyHot;
      ctx.fillRect(nx - r - 3, ny - r - 3, (r + 3) * 2 + 1, 2);
      ctx.fillRect(nx - r - 3, ny + r + 2, (r + 3) * 2 + 1, 2);
      ctx.fillRect(nx - r - 3, ny - r - 3, 2, (r + 3) * 2 + 1);
      ctx.fillRect(nx + r + 2, ny - r - 3, 2, (r + 3) * 2 + 1);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(bx, by, bw, 9);
      ctx.fillStyle = pulse ? '#8c1d24' : '#5e141a';
      ctx.fillRect(bx + 1, by + 1, bw - 2, 7);
      drawPixelText(ctx, bossTag, bx + 3, by + 2, pulse ? '#fff0a6' : '#ff9494', false);
    }

    // Long-Range Scanner adjacent beacon intel pills (enemy ship + hazard badge)
    const intel = state.beaconIntelById[node.id];
    const showIntel = isBeaconIntelVisible(state, node.id) && !isCurrent;
    if (showIntel && (intel?.hasShip || node.hazard !== 'none' || node.overtaken)) {
      const hzCode = node.overtaken
        ? 'ASB'
        : node.hazard === 'asteroids'
          ? 'AST'
          : node.hazard === 'solar_flare'
            ? 'SUN'
            : node.hazard === 'pulsar'
              ? 'PLS'
              : node.hazard === 'ion_storm'
                ? 'ION'
                : node.hazard === 'nebula'
                  ? 'NEB'
                  : '';
      const shipPart = intel?.hasShip && !node.visited ? 'SHIP' : '';
      const combined = shipPart && hzCode ? `${shipPart} ${hzCode}` : shipPart || hzCode;
      if (combined.length > 0) {
        const bw = measurePixelText(combined) + 4;
        const bx = nx - Math.floor(bw / 2);
        const by = ny + r + 2;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.88)';
        ctx.fillRect(bx, by, bw, 7);
        const hzCol =
          hzCode === 'ASB'
            ? PALETTE.readyHot
            : hzCode === 'SUN'
              ? PALETTE.fireOrange
              : hzCode === 'PLS'
                ? PALETTE.textBlueOption
                : hzCode === 'ION' || hzCode === 'NEB'
                  ? '#c799ff'
                  : '#e0be94';
        if (shipPart) {
          drawPixelText(ctx, shipPart, bx + 2, by + 1, '#ff646e', false);
          if (hzCode) {
            drawPixelText(ctx, hzCode, bx + 2 + measurePixelText('SHIP '), by + 1, hzCol, false);
          }
        } else {
          drawPixelText(ctx, hzCode, bx + 2, by + 1, hzCol, false);
        }
      }
    }
  }

  // Footer legend + hover tooltip
  const footY = panel.y + panel.h - 17;
  ctx.fillStyle = '#151c27';
  ctx.fillRect(panel.x + 2, footY - 3, panel.w - 4, 18);
  const hoveredIntel = hovered ? state.beaconIntelById[hovered.id] : undefined;
  const hoveredRevealed = hovered ? isBeaconIntelVisible(state, hovered.id) : false;
  const hoveredHazTag = hovered
    ? hovered.overtaken
      ? ' [ASB ARTILLERY!]'
      : hoveredRevealed && hovered.hazard !== 'none'
        ? ` [${hovered.hazard.replace(/_/g, ' ').toUpperCase()}${isNebulaHazard(hovered.hazard) ? ' 0.5X' : ''}]`
        : isNebulaHazard(hovered.hazard)
          ? ' [NEBULA 0.5X PURSUIT]'
          : ''
    : '';
  const hoveredShipTag =
    hovered && hoveredRevealed && hoveredIntel?.hasShip && !hovered.visited ? ' [SHIP DETECTED]' : '';
  const info =
    state.fuel <= 0
      ? needsDistressWait
        ? 'NO FUEL - CLICK DISTRESS WAIT OR A LINKED BEACON FOR EMERGENCY FUEL (+1 PURSUIT)'
        : 'NO FUEL - CLICK BACK TO BUY FUEL AT THE DOCKED STORE'
      : hovered
        ? `${isSector8 && hovered.id === state.flagship.beaconId ? `SOVEREIGN DREADNOUGHT PHASE ${state.flagship.phase}!` : hovered.hasStore ? 'OUTPOST STORE' : hovered.hasRepairStation ? 'CITADEL REPAIR BAY (+10 HULL)' : hovered.isExit ? (isSector8 ? 'CITADEL ANCHOR BASE' : 'SECTOR EXIT GATE') : hovered.hasQuest && !hovered.visited ? 'QUEST BEACON' : hovered.hasDistress && !hovered.visited ? 'DISTRESS SIGNAL' : hovered.overtaken ? 'OVERTAKEN ZONE' : hovered.visited ? 'CLEARED BEACON' : 'UNEXPLORED CONTACT'}${hoveredShipTag}${hoveredHazTag} - ${current?.neighborIds.includes(hovered.id) ? 'CLICK TO JUMP' : hovered.id === current?.id && hovered.isExit ? (isSector8 ? 'CLICK TO DEFEND BASE' : 'CLICK TO ADVANCE SECTOR') : hovered.id === current?.id ? 'CURRENT' : 'OUT OF RANGE'}`
        : isSector8
          ? `CITADEL DEFENSE: INTERCEPT BOSS P${state.flagship.phase} BEFORE BASE FALLS  |  3 REPAIR BAYS  |  FUEL: ${state.fuel}`
          : `JUMP RADIUS: ${map.jumpRadiusPx}PX  |  FUEL: ${state.fuel}  |  ${lrsActive ? 'LRS ACTIVE: ADJACENT SHIPS & HAZARDS REVEALED' : 'INSTALL LONG-RANGE SCANNER TO SCAN ADJACENT BEACONS'}`;
  drawPixelText(
    ctx,
    info,
    panel.x + 10,
    footY + 3,
    state.fuel <= 0
      ? PALETTE.autoFireGold
      : hovered && current?.neighborIds.includes(hovered.id)
        ? PALETTE.reactorGreen
        : PALETTE.textPrimary,
    false,
  );
}

function drawStoreModal(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const store = state.store;
  if (!store) return;
  ctx.fillStyle = 'rgba(6, 9, 15, 0.72)';
  ctx.fillRect(0, hudLayout.topBar.h, hudLayout.viewport.w, hudLayout.combatField.h);
  const layout = getStoreModalLayout(state, hudLayout);
  const { panel, leaveButton } = layout;
  drawBevelPanel(ctx, panel, '#1b222e', PALETTE.shieldCyan, PALETTE.ink);
  drawPixelText(ctx, `OUTPOST STORE S${state.sectorIndex + 1} // SCRAP: ${state.scrap}`, panel.x + 14, panel.y + 11, PALETTE.autoFireGold);

  for (const tab of layout.pageTabs) {
    const active = state.storePage === tab.page;
    drawRetroButton(ctx, tab.rect, {
      fill: active ? '#28455c' : '#1b2330',
      topEdge: active ? PALETTE.textBlueOption : PALETTE.ironLight,
      hovered: pointInRect(ui.pointerX, ui.pointerY, tab.rect),
      shadowPx: 2,
      outlinePx: 1,
    });
    const tw = measurePixelText(tab.label);
    drawPixelText(ctx, tab.label, tab.rect.x + Math.floor((tab.rect.w - tw) / 2), tab.rect.y + 5, active ? PALETTE.textBlueOption : PALETTE.textMuted, false);
  }

  drawRetroButton(ctx, leaveButton, {
    fill: '#23473c',
    topEdge: PALETTE.reactorGreen,
    hovered: pointInRect(ui.pointerX, ui.pointerY, leaveButton),
    shadowPx: 2,
    outlinePx: 1,
  });
  drawPixelText(ctx, 'JUMP MAP', leaveButton.x + 24, leaveButton.y + 5, PALETTE.textPrimary, false);

  if (state.storePage === 1) {
    drawPixelText(ctx, 'DRONE SCHEMATICS', panel.x + 14, panel.y + 38, PALETTE.shieldCyan);
    drawPixelText(ctx, 'SHIP AUGMENTS', panel.x + 191, panel.y + 38, PALETTE.textBlueOption);
    drawPixelText(ctx, 'HIREABLE CREW', panel.x + 368, panel.y + 38, PALETTE.reactorGreen);

    const hullBp = getHullBlueprint(state.player.blueprintId);
    layout.drones.forEach((btn, i) => {
      const offer = store.drones?.[i];
      if (!offer) return;
      const dbp = getDroneBlueprint(offer.droneId);
      const canBuy = !offer.sold && state.scrap >= offer.cost && state.player.drones.length < hullBp.droneSlots;
      drawRetroButton(ctx, btn.rect, {
        fill: '#223240',
        hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
        disabled: !canBuy,
        shadowPx: 3,
        outlinePx: 1,
      });
      drawPixelText(ctx, dbp.displayName.toUpperCase().slice(0, 20), btn.rect.x + 8, btn.rect.y + 7, canBuy ? PALETTE.textPrimary : PALETTE.textMuted, false);
      drawPixelText(ctx, `PWR ${dbp.power} // ${dbp.role.toUpperCase()}`, btn.rect.x + 8, btn.rect.y + 17, PALETTE.textMuted, false);
      const tag = offer.sold ? 'SOLD' : `${offer.cost} SCRAP`;
      drawPixelText(ctx, tag, btn.rect.x + 8, btn.rect.y + 28, offer.sold ? PALETTE.reactorGreen : canBuy ? PALETTE.autoFireGold : PALETTE.damageRed, false);
    });

    layout.augments.forEach((btn, i) => {
      const offer = store.augments?.[i];
      if (!offer) return;
      const aug = getAugmentSpec(offer.augmentId);
      const owned = state.installedAugmentIds.includes(aug.id);
      const canBuy = !offer.sold && !owned && state.scrap >= offer.cost && state.installedAugmentIds.length < 3;
      drawRetroButton(ctx, btn.rect, {
        fill: '#1c3244',
        topEdge: canBuy ? PALETTE.textBlueOption : PALETTE.ironLight,
        hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
        disabled: !canBuy,
        shadowPx: 3,
        outlinePx: 1,
      });
      drawPixelText(ctx, `[${aug.shortCode}] ${aug.displayName.toUpperCase().slice(0, 18)}`, btn.rect.x + 8, btn.rect.y + 7, canBuy ? PALETTE.textBlueOption : PALETTE.textMuted, false);
      drawPixelText(ctx, aug.summary.slice(0, 36), btn.rect.x + 8, btn.rect.y + 17, PALETTE.textPrimary, false);
      const tag = owned || offer.sold ? 'INSTALLED' : `${offer.cost} SCRAP`;
      drawPixelText(ctx, tag, btn.rect.x + 8, btn.rect.y + 28, owned || offer.sold ? PALETTE.reactorGreen : canBuy ? PALETTE.autoFireGold : PALETTE.damageRed, false);
    });

    layout.crew.forEach((btn, i) => {
      const offer = store.crew?.[i];
      if (!offer) return;
      const spec = SPECIES_SPECS[offer.species];
      const canBuy = !offer.sold && state.scrap >= offer.cost && getAllOwnedPlayerCrew(state).length < 8;
      drawRetroButton(ctx, btn.rect, {
        fill: '#23352e',
        hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
        disabled: !canBuy,
        shadowPx: 3,
        outlinePx: 1,
      });
      const pKey = `portrait_${offer.species}`;
      if (hasSprite(pKey)) {
        drawSprite1x(ctx, pKey, btn.rect.x + 6, btn.rect.y + 11, { frame: 0, useAnchor: false });
      }
      drawPixelText(ctx, `${offer.callsign.toUpperCase()} (${spec.displayName.toUpperCase()})`, btn.rect.x + 28, btn.rect.y + 7, spec.accentColor, false);
      drawPixelText(ctx, SPECIES_TRAIT_BLURB[offer.species].slice(0, 28), btn.rect.x + 28, btn.rect.y + 17, PALETTE.textPrimary, false);
      const tag = offer.sold ? 'HIRED' : `${offer.cost} SCRAP`;
      drawPixelText(ctx, tag, btn.rect.x + 28, btn.rect.y + 28, offer.sold ? PALETTE.reactorGreen : canBuy ? PALETTE.autoFireGold : PALETTE.damageRed, false);
    });

    const augBar: PixelRect = { x: panel.x + 14, y: panel.y + 180, w: panel.w - 28, h: 44 };
    drawBevelPanel(ctx, augBar, '#121822', PALETTE.ironMid, PALETTE.ink);
    const augText =
      state.installedAugmentIds.length > 0
        ? state.installedAugmentIds.map((id) => getAugmentSpec(id).displayName.toUpperCase()).join('  |  ')
        : 'NONE INSTALLED (BUY LONG-RANGE SCANNER TO REVEAL ADJACENT SHIPS & HAZARDS)';
    drawPixelText(ctx, `INSTALLED AUGMENTS [${state.installedAugmentIds.length}/3]:`, augBar.x + 10, augBar.y + 10, PALETTE.textMuted, false);
    drawPixelText(ctx, augText, augBar.x + 10, augBar.y + 24, state.installedAugmentIds.length > 0 ? PALETTE.textBlueOption : PALETTE.textPrimary, false);
    return;
  }

  // Column headings
  drawPixelText(ctx, 'REPAIRS & SUPPLIES', panel.x + 14, panel.y + 38, PALETTE.shieldCyan);
  drawPixelText(ctx, 'WEAPONS & SYSTEMS', panel.x + 186, panel.y + 38, PALETTE.batteryAmber);
  drawPixelText(ctx, 'SHIP UPGRADES', panel.x + 376, panel.y + 38, PALETTE.reactorGreen);

  const missingHull = state.player.maxHull - state.player.hull;
  const repairAllCost = Math.min(missingHull, Math.floor(state.scrap / store.hullRepairCost)) * store.hullRepairCost;
  const supplyMeta: readonly { readonly label: string; readonly cost: number; readonly enabled: boolean }[] = [
    { label: `REPAIR 1 HULL (${state.player.hull}/${state.player.maxHull})`, cost: store.hullRepairCost, enabled: missingHull > 0 && state.scrap >= store.hullRepairCost },
    { label: `REPAIR ALL (+${Math.min(missingHull, Math.floor(state.scrap / store.hullRepairCost))})`, cost: repairAllCost || missingHull * store.hullRepairCost, enabled: repairAllCost > 0 },
    { label: `FUEL CELL [${store.fuelStock}]`, cost: CONSUMABLE_PRICES.fuel, enabled: store.fuelStock > 0 && state.scrap >= CONSUMABLE_PRICES.fuel },
    { label: `ORDNANCE [${store.ordnanceStock}]`, cost: CONSUMABLE_PRICES.ordnance, enabled: store.ordnanceStock > 0 && state.scrap >= CONSUMABLE_PRICES.ordnance },
    { label: `DRONE PART [${store.dronePartStock}]`, cost: CONSUMABLE_PRICES.droneParts, enabled: store.dronePartStock > 0 && state.scrap >= CONSUMABLE_PRICES.droneParts },
  ];
  layout.supplies.forEach((btn, i) => {
    const meta = supplyMeta[i]!;
    drawRetroButton(ctx, btn.rect, {
      fill: '#263242',
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      disabled: !meta.enabled,
      shadowPx: 3,
      outlinePx: 1,
    });
    drawPixelText(ctx, meta.label, btn.rect.x + 6, btn.rect.y + 8, meta.enabled ? PALETTE.textPrimary : PALETTE.textMuted, false);
    const price = `${meta.cost}`;
    drawPixelText(ctx, price, btn.rect.x + btn.rect.w - measurePixelText(price) - 6, btn.rect.y + 8, meta.enabled ? PALETTE.autoFireGold : '#585f6b', false);
  });

  // Weapon offers
  const playerHullBp = getHullBlueprint(state.player.blueprintId);
  layout.weapons.forEach((btn, i) => {
    const offer = store.weapons[i];
    if (!offer) return;
    const wbp = getWeaponBlueprint(offer.weaponId);
    const canBuy = !offer.sold && state.scrap >= offer.cost && state.player.weapons.length < playerHullBp.weaponSlots;
    drawRetroButton(ctx, btn.rect, {
      fill: '#283344',
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      disabled: !canBuy,
      shadowPx: 3,
      outlinePx: 1,
    });
    if (hasSprite(wbp.spriteSlotId)) {
      drawSprite1x(ctx, wbp.spriteSlotId, btn.rect.x + 4, btn.rect.y + 9, { frame: 5, useAnchor: false });
    }
    drawPixelText(ctx, wbp.displayName.slice(0, 16), btn.rect.x + 42, btn.rect.y + 6, canBuy ? PALETTE.textPrimary : PALETTE.textMuted, false);
    const dmgStat = wbp.ionDamage > 0 && wbp.hullDamage === 0 ? `ION ${wbp.ionDamage}` : `DMG ${wbp.hullDamage}`;
    drawPixelText(
      ctx,
      `PWR ${wbp.power}  ${dmgStat}  CD ${wbp.cooldownSec}S`,
      btn.rect.x + 42,
      btn.rect.y + 15,
      PALETTE.textMuted,
      false,
    );
    const rightTag = offer.sold ? 'SOLD' : `${offer.cost} SCRAP`;
    drawPixelText(ctx, rightTag, btn.rect.x + 42, btn.rect.y + 24, offer.sold ? PALETTE.reactorGreen : canBuy ? PALETTE.autoFireGold : PALETTE.damageRed, false);
  });

  // System offers
  layout.systems.forEach((btn, i) => {
    const offer = store.systems[i];
    if (!offer) return;
    const spec = SYSTEM_PARITY_TABLE[offer.systemId];
    const owned = state.player.systems.some((s) => s.id === offer.systemId);
    const exclOwned = Boolean(
      spec.mutuallyExclusiveWith && state.player.systems.some((s) => s.id === spec.mutuallyExclusiveWith),
    );
    const canBuy = !offer.sold && !owned && !exclOwned && state.scrap >= offer.cost;
    drawRetroButton(ctx, btn.rect, {
      fill: '#213646',
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      disabled: !canBuy,
      shadowPx: 3,
      outlinePx: 1,
    });
    if (hasSprite('icons_hud_micro')) {
      drawSprite1x(ctx, 'icons_hud_micro', btn.rect.x + 14, btn.rect.y + 15, { frame: SYSTEM_INDEX_MAP[offer.systemId] });
    }
    drawPixelText(ctx, `${spec.label.toUpperCase()} SYS`, btn.rect.x + 28, btn.rect.y + 7, canBuy ? PALETTE.textBlueOption : PALETTE.textMuted, false);
    const tag = owned || offer.sold ? 'INSTALLED' : exclOwned ? 'LOCKED' : `${offer.cost} SCRAP`;
    drawPixelText(ctx, tag, btn.rect.x + 28, btn.rect.y + 18, owned || offer.sold ? PALETTE.reactorGreen : canBuy ? PALETTE.autoFireGold : PALETTE.damageRed, false);
  });

  // Reactor & core system upgrades
  for (const btn of layout.upgrades) {
    let label = '';
    let cost: number | null = null;
    let missingSys = false;
    if (btn.item.kind === 'upgrade_reactor') {
      cost = REACTOR_SPEC.costForNextBar(state.player.reactorTotal);
      label = `REACTOR ${state.player.reactorTotal}->${state.player.reactorTotal + 1}`;
    } else if (btn.item.kind === 'upgrade_system') {
      const targetSysId = btn.item.systemId;
      const sys = state.player.systems.find((s) => s.id === targetSysId);
      const spec = SYSTEM_PARITY_TABLE[targetSysId];
      if (!sys) {
        missingSys = true;
        label = `${spec.shortCode} NOT INST`;
      } else if (sys.level < spec.maxPower) {
        cost = spec.stepUpgradeCosts[sys.level - 1] ?? null;
        label = `${spec.shortCode} L${sys.level}->L${sys.level + 1}`;
      } else {
        label = `${spec.shortCode} MAX`;
      }
    }
    const enabled = cost !== null && state.scrap >= cost;
    drawRetroButton(ctx, btn.rect, {
      fill: '#22362d',
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      disabled: !enabled,
      shadowPx: 2,
      outlinePx: 1,
    });
    drawPixelText(ctx, label, btn.rect.x + 6, btn.rect.y + 7, enabled ? PALETTE.textPrimary : PALETTE.textMuted, false);
    const price = cost !== null ? `${cost}` : missingSys ? '---' : 'MAX';
    drawPixelText(ctx, price, btn.rect.x + btn.rect.w - measurePixelText(price) - 6, btn.rect.y + 7, enabled ? PALETTE.autoFireGold : PALETTE.textMuted, false);
  }
}

const SPECIES_TRAIT_BLURB: Readonly<Record<SpeciesId, string>> = {
  terran: '100HP / +15% XP GAIN',
  vexil: '100HP / 2X REPAIR / 0.5X ATK',
  chitin: '100HP / 1.5X ATK / 1.2X SPD',
  basalt: '150HP / FIRE IMMUNE / 0.5X SPD',
  aether: '70HP / +1 RM PWR / BURST DEATH',
  mycel: '100HP / TELEPATH / NO MIND CTRL',
  ferric: '100HP / NO SUFFOC / DRNS O2',
  prism: '125HP / 0.5X SUFF / STASIS [L]',
};

/** 1x bitmap rows, MSB left. */
const AUDIO_ICONS: Readonly<Record<AudioChannel, { readonly w: number; readonly rows: readonly number[] }>> = {
  // Beamed eighth notes
  music: { w: 5, rows: [0b01111, 0b01001, 0b01001, 0b11011, 0b11011] },
  // Speaker cone with one sound wave
  sfx: { w: 5, rows: [0b00100, 0b01101, 0b11101, 0b01101, 0b00100] },
};

function audioLevelLabel(audio: AudioHudState, channel: AudioChannel): string {
  if (audio.status === 'unavailable') return 'N/A';
  if (isChannelMuted(audio, channel)) return 'OFF';
  return `${channelPercent(audio, channel)}%`;
}

function drawAudioControls(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const { audio } = ui;
  for (const chip of getAudioControlChips(state.mode, hudLayout)) {
    const off = isChannelMuted(audio, chip.channel) || audio.status === 'unavailable';
    const level = chip.channel === 'music' ? audio.musicLevel : audio.sfxLevel;
    const accent = chip.channel === 'music' ? PALETTE.textBlueOption : PALETTE.autoFireGold;
    const hovered = ui.pointerInside && pointInRect(ui.pointerX, ui.pointerY, chip.rect);
    const { x, y, w, h } = chip.rect;
    drawRetroButton(ctx, chip.rect, { fill: off ? '#2a1a20' : '#1d2836', topEdge: PALETTE.ironLight, hovered, shadowPx: 1, outlinePx: 1 });

    const icon = AUDIO_ICONS[chip.channel];
    ctx.fillStyle = off ? PALETTE.ironLight : accent;
    icon.rows.forEach((bits, ry) => {
      for (let rx = 0; rx < icon.w; rx += 1) {
        if (bits & (1 << (icon.w - 1 - rx))) ctx.fillRect(x + 2 + rx, y + 3 + ry, 1, 1);
      }
    });
    if (off) {
      ctx.fillStyle = PALETTE.damageRed;
      for (let i = 0; i < 6; i += 1) ctx.fillRect(x + 2 + i, y + 8 - i, 1, 1);
    }
    for (const pip of chip.pips) {
      const barH = pip.level + 1;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(pip.rect.x, y + 2, 2, h - 4);
      ctx.fillStyle = pip.level > level ? PALETTE.ironMid : off ? PALETTE.ironLight : accent;
      ctx.fillRect(pip.rect.x, y + h - 2 - barH, 2, barH);
    }
    if (hovered && ui.hoverTooltip === undefined) {
      const name = chip.channel === 'music' ? 'MUSIC' : 'SFX';
      const key = chip.channel === 'music' ? '[M] ALL [SHIFT+M] MUSIC' : '[M] ALL';
      const tip = `${name} ${audioLevelLabel(audio, chip.channel)}  MUTE ${key}`;
      const tw = measurePixelText(tip) + 8;
      const tx = Math.max(2, Math.min(hudLayout.viewport.w - tw - 2, x + Math.floor(w / 2) - Math.floor(tw / 2)));
      const ty = state.mode === 'hangar' ? y + h + 3 : hudLayout.topBar.h + 2;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(tx, ty, tw, 11);
      ctx.fillStyle = '#18202c';
      ctx.fillRect(tx + 1, ty + 1, tw - 2, 9);
      drawPixelText(ctx, tip, tx + 4, ty + 3, accent, false);
    }
  }
}

function drawHangarScreen(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const layout = getHangarScreenLayout(hudLayout);
  const bp = getHullBlueprint(state.hangarShipId);
  const meta = getPlayerHullMeta(bp.id);
  const W = hudLayout.viewport.w;
  const H = hudLayout.viewport.h;

  // Subtle dark iron deck wash over deep-space vista
  ctx.fillStyle = 'rgba(8, 12, 20, 0.56)';
  ctx.fillRect(0, 0, W, H);

  // Top header chrome
  drawBevelPanel(ctx, layout.headerBar, '#18202c', PALETTE.ironLight, PALETTE.ink);
  drawPixelText(ctx, 'IRON VECTOR // ORBITAL CRUISER HANGAR', 12, 10, PALETTE.textPrimary);
  const hExtras = getHangarHeaderExtras(hudLayout);
  drawRetroButton(ctx, hExtras.titleButton, {
    fill: PALETTE.ironMid,
    topEdge: PALETTE.ironLight,
    hovered: ui.pointerInside && pointInRect(ui.pointerX, ui.pointerY, hExtras.titleButton),
    shadowPx: 1,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    '< TITLE',
    hExtras.titleButton.x + Math.floor((hExtras.titleButton.w - measurePixelText('< TITLE')) / 2),
    hExtras.titleButton.y + 3,
    PALETTE.textPrimary,
    false,
  );
  drawRetroButton(ctx, hExtras.helpButton, {
    fill: '#1d2d3d',
    topEdge: PALETTE.shieldCyan,
    hovered: ui.pointerInside && pointInRect(ui.pointerX, ui.pointerY, hExtras.helpButton),
    shadowPx: 1,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    '[?]HELP',
    hExtras.helpButton.x + Math.floor((hExtras.helpButton.w - measurePixelText('[?]HELP')) / 2),
    hExtras.helpButton.y + 3,
    PALETTE.textBlueOption,
    false,
  );
  drawRetroButton(ctx, hExtras.settingsButton, {
    fill: '#2b281e',
    topEdge: PALETTE.autoFireGold,
    hovered: ui.pointerInside && pointInRect(ui.pointerX, ui.pointerY, hExtras.settingsButton),
    shadowPx: 1,
    outlinePx: 1,
  });
  drawPixelText(
    ctx,
    '[O]OPT',
    hExtras.settingsButton.x + Math.floor((hExtras.settingsButton.w - measurePixelText('[O]OPT')) / 2),
    hExtras.settingsButton.y + 3,
    PALETTE.autoFireGold,
    false,
  );
  const countStr = `${PLAYER_HULL_POOL.findIndex((h) => h.id === bp.id) + 1}/${PLAYER_HULL_POOL.length} HULLS  [1-7]`;
  drawPixelText(ctx, countStr, W - 12 - measurePixelText(countStr), 10, PALETTE.shieldCyan, false);

  // 7-ship selector strip
  layout.shipTabs.forEach((tab, idx) => {
    const active = tab.shipId === bp.id;
    const tMeta = getPlayerHullMeta(tab.shipId);
    const hovered = pointInRect(ui.pointerX, ui.pointerY, tab.rect);
    drawRetroButton(ctx, tab.rect, {
      fill: active ? '#28394c' : '#1b222e',
      topEdge: active ? tMeta.accentColor : PALETTE.ironLight,
      bottomEdge: PALETTE.ink,
      hovered,
      shadowPx: 2,
      outlinePx: active ? 2 : 1,
    });
    ctx.fillStyle = tMeta.accentColor;
    ctx.fillRect(tab.rect.x + 3, tab.rect.y + 3, 2, tab.rect.h - 6);
    drawPixelText(ctx, `${idx + 1}.${tab.label}`, tab.rect.x + 9, tab.rect.y + 6, active ? PALETTE.textPrimary : PALETTE.textMuted, false);
    drawPixelText(ctx, tMeta.badge.slice(0, 10), tab.rect.x + 9, tab.rect.y + 14, tMeta.accentColor, false);
  });

  // Left live native 1x hull bay monitor
  drawMonitorFrame(ctx, layout.previewPane, 'rgba(9, 13, 22, 0.72)');
  // Crisp orthographic gantry tick lines inside bay
  ctx.fillStyle = 'rgba(86, 100, 122, 0.16)';
  for (let gx = layout.previewPane.x + 18; gx < layout.previewPane.x + layout.previewPane.w - 6; gx += 24) {
    ctx.fillRect(gx, layout.previewPane.y + 22, 1, layout.previewPane.h - 38);
  }
  for (let gy = layout.previewPane.y + 24; gy < layout.previewPane.y + layout.previewPane.h - 14; gy += 24) {
    ctx.fillRect(layout.previewPane.x + 6, gy, layout.previewPane.w - 12, 1);
  }
  // Crisp gantry bay corner calibration brackets & subtle pulsing docking beacons
  const pp = layout.previewPane;
  ctx.fillStyle = meta.accentColor;
  ctx.fillRect(pp.x + 5, pp.y + 18, 7, 1);
  ctx.fillRect(pp.x + 5, pp.y + 18, 1, 7);
  ctx.fillRect(pp.x + pp.w - 12, pp.y + 18, 7, 1);
  ctx.fillRect(pp.x + pp.w - 6, pp.y + 18, 1, 7);
  ctx.fillRect(pp.x + 5, pp.y + pp.h - 19, 7, 1);
  ctx.fillRect(pp.x + 5, pp.y + pp.h - 25, 1, 7);
  ctx.fillRect(pp.x + pp.w - 12, pp.y + pp.h - 19, 7, 1);
  ctx.fillRect(pp.x + pp.w - 6, pp.y + pp.h - 25, 1, 7);
  const beaconStep = Math.floor(state.tick / 14) % 4;
  for (let bi = 0; bi < 4; bi += 1) {
    const by = pp.y + 52 + bi * 44;
    ctx.fillStyle = bi === beaconStep ? meta.accentColor : '#2c394a';
    ctx.fillRect(pp.x + 5, by, 2, 2);
    ctx.fillRect(pp.x + pp.w - 7, by, 2, 2);
  }
  const deckW = bp.gridCols * DISPLAY_CONTRACT.deckTilePx;
  const deckH = bp.gridRows * DISPLAY_CONTRACT.deckTilePx;
  const previewOriginX = layout.previewPane.x + Math.floor((layout.previewPane.w - deckW) / 2);
  const previewOriginY = layout.previewPane.y + Math.floor((layout.previewPane.h - deckH) / 2) + 4;
  const dxShift = previewOriginX - state.player.originX;
  const dyShift = previewOriginY - state.player.originY;
  const shiftedPlayer: ShipRenderSnapshot = {
    ...state.player,
    originX: previewOriginX,
    originY: previewOriginY,
    shieldBubbles: bp.startSystemLevels.shields ? state.player.shieldBubbles : 0,
    boundary: {
      ...state.player.boundary,
      shieldEllipse: {
        ...state.player.boundary.shieldEllipse,
        cx: state.player.boundary.shieldEllipse.cx + dxShift,
        cy: state.player.boundary.shieldEllipse.cy + dyShift,
      },
      shieldHitPlaneX: state.player.boundary.shieldHitPlaneX + dxShift,
      hullHitPlaneX: state.player.boundary.hullHitPlaneX + dxShift,
    },
    crew: state.player.crew.map((c) => ({
      ...c,
      pos: { prevX: c.pos.x + dxShift, prevY: c.pos.y + dyShift, x: c.pos.x + dxShift, y: c.pos.y + dyShift },
    })),
  };
  const emptyUi: RenderUiOverlayState = { ...ui, hoveredPlayerRoomId: null, hoveredEnemyRoomId: null, hoveredDoorId: null };
  drawShip(ctx, shiftedPlayer, { ...state, selectedCrewIds: [], activeDrones: [], hullRecoil: undefined, weaponPrevRecoil: undefined }, emptyUi, 1);

  drawPixelText(ctx, `BAY 0${PLAYER_HULL_POOL.findIndex((h) => h.id === bp.id) + 1} // ${bp.displayName.toUpperCase()}`, layout.previewPane.x + 10, layout.previewPane.y + 8, meta.accentColor);
  const gridTag = `${bp.gridCols}X${bp.gridRows} DECK  ${bp.rooms.length} ROOMS  ${bp.weaponSlots}W/${bp.droneSlots}D`;
  drawPixelText(ctx, gridTag, layout.previewPane.x + layout.previewPane.w - measurePixelText(gridTag) - 10, layout.previewPane.y + 8, PALETTE.textMuted, false);
  drawPixelText(ctx, meta.summary, layout.previewPane.x + 10, layout.previewPane.y + layout.previewPane.h - 13, PALETTE.textPrimary, false);

  // Right cruiser specification readout panel
  const ip = layout.infoPane;
  drawBevelPanel(ctx, ip, '#18202c', meta.accentColor, PALETTE.ink);
  drawPixelText(ctx, bp.displayName.toUpperCase(), ip.x + 10, ip.y + 9, PALETTE.textPrimary);
  drawPixelText(ctx, meta.roleTag, ip.x + 10, ip.y + 18, meta.accentColor, false);

  // Hull / reactor / consumables strip
  const statRow: PixelRect = { x: ip.x + 8, y: ip.y + 28, w: ip.w - 16, h: 16 };
  drawBevelPanel(ctx, statRow, '#111722', PALETTE.ironMid, PALETTE.ink);
  drawPixelText(ctx, `HULL:${bp.maxHull}`, statRow.x + 6, statRow.y + 5, PALETTE.hullGood, false);
  drawPixelText(ctx, `PWR:${bp.startReactor}`, statRow.x + 50, statRow.y + 5, PALETTE.reactorGreen, false);
  drawPixelText(ctx, `FUEL:${bp.startFuel}`, statRow.x + 90, statRow.y + 5, PALETTE.textPrimary, false);
  drawPixelText(ctx, `ORD:${bp.startOrdnance}`, statRow.x + 134, statRow.y + 5, PALETTE.batteryAmber, false);
  drawPixelText(ctx, `DRN:${bp.startDroneParts}`, statRow.x + 174, statRow.y + 5, PALETTE.shieldCyan, false);

  // Installed Systems pills
  drawPixelText(ctx, 'STARTING SYSTEMS', ip.x + 10, ip.y + 50, PALETTE.textMuted, false);
  const sysList = state.player.systems;
  const hasMicro = hasSprite('icons_hud_micro');
  const pillW = Math.floor((ip.w - 22) / 4);
  const pillPitch = pillW + 2;
  sysList.slice(0, 12).forEach((sys, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const sx = ip.x + 8 + col * pillPitch;
    const sy = ip.y + 58 + row * 14;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(sx, sy, pillW, 12);
    ctx.fillStyle = '#202a38';
    ctx.fillRect(sx + 1, sy + 1, pillW - 2, 10);
    if (hasMicro) {
      drawSprite1x(ctx, 'icons_hud_micro', sx + 7, sy + 6, { frame: SYSTEM_INDEX_MAP[sys.id] });
    }
    const spec = SYSTEM_PARITY_TABLE[sys.id];
    drawPixelText(ctx, `${spec.shortCode}:${sys.level}`, sx + 15, sy + 4, spec.isSubsystem ? PALETTE.ironHighlight : PALETTE.reactorGreen, false);
  });
  if (!bp.startSystemLevels.shields) {
    drawPixelText(ctx, 'NO INITIAL SHIELDS!', ip.x + 114, ip.y + 50, PALETTE.readyHot, false);
  } else if (!bp.startSystemLevels.sensors) {
    drawPixelText(ctx, 'NO SENSORS (MYCEL)', ip.x + 116, ip.y + 50, '#d98be6', false);
  }

  // Starting Weapons & Drones
  const gearY = ip.y + 104;
  drawPixelText(ctx, 'WEAPONS & DRONES', ip.x + 10, gearY, PALETTE.textMuted, false);
  let rowY = gearY + 8;
  for (const wId of bp.startWeaponIds.slice(0, 3)) {
    const wbp = getWeaponBlueprint(wId);
    ctx.fillStyle = '#121822';
    ctx.fillRect(ip.x + 8, rowY, ip.w - 16, 13);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(ip.x + 8, rowY + 12, ip.w - 16, 1);
    drawPixelText(ctx, wbp.displayName.toUpperCase().slice(0, 19), ip.x + 12, rowY + 4, PALETTE.textPrimary, false);
    const dmgTag =
      wbp.family === 'beam'
        ? `BM${wbp.hullDamage}`
        : wbp.ionDamage > 0 && wbp.hullDamage === 0
          ? `ION${wbp.ionDamage}`
          : `${wbp.shots}X${wbp.hullDamage}`;
    const tag = `${dmgTag} ${wbp.cooldownSec}S P${wbp.power}`;
    drawPixelText(ctx, tag, ip.x + ip.w - measurePixelText(tag) - 12, rowY + 4, PALETTE.batteryAmber, false);
    rowY += 13;
  }
  if (bp.startDroneIds.length > 0) {
    const dLine = bp.startDroneIds.map((id) => getDroneBlueprint(id).shortCode).join(' / ');
    ctx.fillStyle = '#14232e';
    ctx.fillRect(ip.x + 8, rowY, ip.w - 16, 12);
    drawPixelText(ctx, `DRONES: ${dLine}`, ip.x + 12, rowY + 3, PALETTE.shieldCyan, false);
  }

  // Starting Crew roster with 16x16 portraits and trait tags
  const crewY = ip.y + 157;
  drawPixelText(ctx, `STARTING CREW (${bp.startCrew.length})`, ip.x + 10, crewY, PALETTE.textMuted, false);
  bp.startCrew.slice(0, 4).forEach((entry, i) => {
    const spec = SPECIES_SPECS[entry.species];
    const cy = crewY + 8 + i * 18;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(ip.x + 8, cy, ip.w - 16, 17);
    ctx.fillStyle = '#1e2736';
    ctx.fillRect(ip.x + 9, cy + 1, ip.w - 18, 15);
    const pKey = `portrait_${entry.species}`;
    if (hasSprite(pKey)) {
      drawSprite1x(ctx, pKey, ip.x + 10, cy + 1, { frame: 0, useAnchor: false });
    }
    drawPixelText(ctx, `${entry.callsign.toUpperCase()} (${spec.displayName.toUpperCase()})`, ip.x + 30, cy + 3, spec.accentColor, false);
    drawPixelText(ctx, SPECIES_TRAIT_BLURB[entry.species], ip.x + 30, cy + 10, PALETTE.textPrimary, false);
  });

  // Footer navigation & Launch CTA
  drawBevelPanel(ctx, layout.footerBar, '#18202c', PALETTE.ironLight, PALETTE.ink);
  drawRetroButton(ctx, layout.prevButton, {
    fill: PALETTE.ironMid,
    hovered: pointInRect(ui.pointerX, ui.pointerY, layout.prevButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  drawPixelText(ctx, '< PREV [A]', layout.prevButton.x + 16, layout.prevButton.y + 8, PALETTE.textPrimary);

  drawRetroButton(ctx, layout.nextButton, {
    fill: PALETTE.ironMid,
    hovered: pointInRect(ui.pointerX, ui.pointerY, layout.nextButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  drawPixelText(ctx, 'NEXT [D] >', layout.nextButton.x + 16, layout.nextButton.y + 8, PALETTE.textPrimary);

  const midTip = 'SAFE BEACON 0 START // HOVER ANY ICON';
  const midAvailX = layout.nextButton.x + layout.nextButton.w + 8;
  const midAvailW = layout.fpsButton.x - midAvailX - 8;
  const midText = truncatePixelText(midTip, midAvailW);
  drawPixelText(ctx, midText, midAvailX + Math.max(0, Math.floor((midAvailW - measurePixelText(midText)) / 2)), layout.footerBar.y + 19, PALETTE.textMuted, false);

  const hangarHighCap = ui.fpsCap === 'uncapped' || ui.fpsCap >= 90;
  drawRetroButton(ctx, layout.fpsButton, {
    fill: hangarHighCap ? '#1a3547' : PALETTE.ironMid,
    topEdge: hangarHighCap ? PALETTE.shieldCyan : PALETTE.ironLight,
    bottomEdge: '#0f1c26',
    hovered: pointInRect(ui.pointerX, ui.pointerY, layout.fpsButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const hangarFpsLbl = ui.fpsCap === 'uncapped' ? 'FPS: UNCAPPED' : `FPS: ${ui.fpsCap} CAP`;
  drawPixelText(
    ctx,
    hangarFpsLbl,
    layout.fpsButton.x + Math.floor((layout.fpsButton.w - measurePixelText(hangarFpsLbl)) / 2),
    layout.fpsButton.y + 8,
    hangarHighCap ? PALETTE.textBlueOption : PALETTE.textPrimary,
  );

  drawRetroButton(ctx, layout.launchButton, {
    fill: '#235941',
    topEdge: PALETTE.reactorGreen,
    bottomEdge: '#0f291e',
    hovered: pointInRect(ui.pointerX, ui.pointerY, layout.launchButton),
    shadowPx: 3,
    outlinePx: 2,
  });
  const launchLbl = 'LAUNCH VOYAGE [ENTER]';
  drawPixelText(
    ctx,
    launchLbl,
    layout.launchButton.x + Math.floor((layout.launchButton.w - measurePixelText(launchLbl)) / 2),
    layout.launchButton.y + 10,
    PALETTE.textPrimary,
  );
}

function drawPlaytestDrawer(ctx: CanvasRenderingContext2D, state: SimState, ui: RenderUiOverlayState, hudLayout: HudLayoutSpec): void {
  const layout = getPlaytestDrawerLayout(hudLayout);
  const { panel, closeButton, fpsCapButton, hangarButton, shipButtons, speciesButtons, bossButtons, hazardButtons, eventButtons, tacticalButtons, sandboxButtons, audioButtons } = layout;
  drawBevelPanel(ctx, panel, '#101620', PALETTE.shieldCyan, PALETTE.ink);
  ctx.fillStyle = '#1b2636';
  ctx.fillRect(panel.x + 2, panel.y + 2, panel.w - 4, 13);
  drawPixelText(ctx, `PLAYTEST [F9] // SEC ${state.sectorIndex + 1}/8`, panel.x + 7, panel.y + 6, PALETTE.shieldCyan);

  drawRetroButton(ctx, closeButton, {
    fill: '#4d2329',
    topEdge: PALETTE.readyHot,
    hovered: pointInRect(ui.pointerX, ui.pointerY, closeButton),
    shadowPx: 1,
    outlinePx: 1,
  });
  drawPixelText(ctx, 'X', closeButton.x + 5, closeButton.y + 3, PALETTE.textPrimary, false);

  // Live telemetry row + FPS cap cycle + open Hangar button
  const modeShort = ui.inputMode === 'mouse' ? 'MSE' : 'PAD';
  drawPixelText(ctx, `${ui.renderFps}FPS ${ui.simHz}HZ T:${state.tick} ${modeShort}`, panel.x + 8, panel.y + 19, PALETTE.reactorGreen, false);
  const drawerHighCap = ui.fpsCap === 'uncapped' || ui.fpsCap >= 90;
  drawRetroButton(ctx, fpsCapButton, {
    fill: drawerHighCap ? '#1b3d4f' : '#252e3c',
    topEdge: drawerHighCap ? PALETTE.textBlueOption : PALETTE.ironLight,
    hovered: pointInRect(ui.pointerX, ui.pointerY, fpsCapButton),
    shadowPx: 1,
    outlinePx: 1,
  });
  const drawerFpsLbl = `CAP:${formatFpsCapShort(ui.fpsCap)}`;
  drawPixelText(
    ctx,
    drawerFpsLbl,
    fpsCapButton.x + Math.floor((fpsCapButton.w - measurePixelText(drawerFpsLbl)) / 2),
    fpsCapButton.y + 3,
    drawerHighCap ? PALETTE.textBlueOption : PALETTE.textPrimary,
    false,
  );
  drawRetroButton(ctx, hangarButton, {
    fill: '#263a4f',
    topEdge: PALETTE.shieldCyan,
    hovered: pointInRect(ui.pointerX, ui.pointerY, hangarButton),
    shadowPx: 1,
    outlinePx: 1,
  });
  drawPixelText(ctx, 'HANGAR BAY', hangarButton.x + 6, hangarButton.y + 3, PALETTE.textPrimary, false);

  // 7 live hangar cruiser switchers
  drawPixelText(ctx, 'SWITCH CRUISER (7)', panel.x + 8, panel.y + 28, PALETTE.textMuted, false);
  for (const btn of shipButtons) {
    const active = state.player.blueprintId === btn.shipId;
    const meta = getPlayerHullMeta(btn.shipId);
    drawRetroButton(ctx, btn.rect, {
      fill: active ? '#294054' : '#1e2736',
      topEdge: active ? meta.accentColor : PALETTE.ironLight,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    const lw = measurePixelText(btn.label);
    drawPixelText(ctx, btn.label, btn.rect.x + Math.floor((btn.rect.w - lw) / 2), btn.rect.y + 3, active ? meta.accentColor : PALETTE.textPrimary, false);
  }

  // 8 clean-room species spawners
  drawPixelText(ctx, 'SPAWN SPECIES (8)', panel.x + 8, panel.y + 46, PALETTE.textMuted, false);
  for (const btn of speciesButtons) {
    const spec = SPECIES_SPECS[btn.species];
    drawRetroButton(ctx, btn.rect, {
      fill: '#1e2736',
      topEdge: spec.accentColor,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    const lw = measurePixelText(btn.label);
    drawPixelText(ctx, btn.label, btn.rect.x + Math.floor((btn.rect.w - lw) / 2), btn.rect.y + 3, spec.accentColor, false);
  }

  // Wave 2D Flagship Phases, Surges, AI Fallback & Victory Summary
  drawPixelText(ctx, 'WAVE 2D FLAGSHIP & VICTORY', panel.x + 8, panel.y + 76, PALETTE.readyHot, false);
  const activeBossPhase = state.enemy ? getFlagshipPhaseFromBlueprintId(state.enemy.blueprintId) : null;
  for (const btn of bossButtons) {
    const active =
      (btn.id === 'boss_sec8_map' && state.sectorIndex >= 7 && state.mode === 'sector_map') ||
      (btn.id === 'boss_phase_1' && activeBossPhase === 1) ||
      (btn.id === 'boss_phase_2' && activeBossPhase === 2) ||
      (btn.id === 'boss_phase_3' && activeBossPhase === 3) ||
      (btn.id === 'boss_kill_crew' && Boolean(state.enemy?.aiFallbackActive)) ||
      (btn.id === 'boss_victory' && state.mode === 'victory');
    const isVictoryBtn = btn.id === 'boss_victory';
    drawRetroButton(ctx, btn.rect, {
      fill: active ? '#6e2028' : isVictoryBtn ? '#214734' : '#3a1d24',
      topEdge: active ? PALETTE.autoFireGold : isVictoryBtn ? PALETTE.reactorGreen : PALETTE.readyHot,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    const lw = measurePixelText(btn.label);
    drawPixelText(ctx, btn.label, btn.rect.x + Math.floor((btn.rect.w - lw) / 2), btn.rect.y + 3, active ? PALETTE.autoFireGold : PALETTE.textPrimary, false);
  }

  // Wave 2C Hazards, Blue-Option Event, Scanner, Surrender & Sector Tree/Advance
  drawPixelText(ctx, 'WAVE 2C HAZARDS, EVENTS & SECTORS', panel.x + 8, panel.y + 106, PALETTE.autoFireGold, false);
  const hzActiveMap: Readonly<Record<string, boolean>> = {
    hazard_asteroids: state.hazard === 'asteroids',
    hazard_solar_flare: state.hazard === 'solar_flare',
    hazard_pulsar: state.hazard === 'pulsar',
    hazard_ion_storm: state.hazard === 'ion_storm',
    hazard_asb: state.hazard === 'anti_ship_battery',
  };
  for (const btn of hazardButtons) {
    const active = Boolean(hzActiveMap[btn.id]);
    drawRetroButton(ctx, btn.rect, {
      fill: active ? '#5c2d19' : '#2c2220',
      topEdge: active ? PALETTE.autoFireGold : btn.id === 'hazard_clear' ? PALETTE.ironLight : PALETTE.fireOrange,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    const lw = measurePixelText(btn.label);
    drawPixelText(ctx, btn.label, btn.rect.x + Math.floor((btn.rect.w - lw) / 2), btn.rect.y + 3, active ? PALETTE.autoFireGold : PALETTE.textPrimary, false);
  }
  const lrsOn = hasLongRangeScanner(state);
  for (const btn of eventButtons) {
    const active = btn.id === 'grant_scanner' && lrsOn;
    drawRetroButton(ctx, btn.rect, {
      fill: active ? '#1b4a5e' : '#1b2c3d',
      topEdge: active ? PALETTE.textBlueOption : PALETTE.shieldCyan,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    const lw = measurePixelText(btn.label);
    drawPixelText(ctx, btn.label, btn.rect.x + Math.floor((btn.rect.w - lw) / 2), btn.rect.y + 3, active ? PALETTE.textBlueOption : PALETTE.textPrimary, false);
  }

  // Wave 2B tactical test scenarios
  drawPixelText(ctx, 'WAVE 2B SYSTEMS & TESTS', panel.x + 8, panel.y + 136, PALETTE.textMuted, false);
  for (const btn of tacticalButtons) {
    drawRetroButton(ctx, btn.rect, {
      fill: '#203344',
      topEdge: PALETTE.shieldCyan,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    const lw = measurePixelText(btn.label);
    drawPixelText(ctx, btn.label, btn.rect.x + Math.floor((btn.rect.w - lw) / 2), btn.rect.y + 3, PALETTE.textPrimary, false);
  }

  // Sandbox toggles & navigation
  drawPixelText(ctx, 'SANDBOX', panel.x + 8, panel.y + 166, PALETTE.textMuted, false);
  for (const btn of sandboxButtons) {
    const active =
      (btn.id === 'god_mode' && state.playtest.godMode) ||
      (btn.id === 'hit_planes' && state.playtest.showHitPlanes);
    drawRetroButton(ctx, btn.rect, {
      fill: active ? '#28523c' : '#242e3e',
      topEdge: active ? PALETTE.reactorGreen : PALETTE.ironLight,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    const suffix = active ? ':ON' : '';
    drawPixelText(ctx, `${btn.label}${suffix}`, btn.rect.x + 5, btn.rect.y + 3, active ? PALETTE.reactorGreen : PALETTE.textPrimary, false);
  }

  // Wave 4 audio mixer state & audition triggers
  drawPixelText(ctx, `AUDIO ${ui.audio.debugLine}`, panel.x + 8, panel.y + 228, PALETTE.textBlueOption, false);
  const audioLabels: Readonly<Record<string, string>> = {
    audio_music: `MUS:${audioLevelLabel(ui.audio, 'music')}`,
    audio_sfx: `SFX:${audioLevelLabel(ui.audio, 'sfx')}`,
    audio_scene: ui.audio.sceneLabel === 'AUTO' ? 'SCENE' : ui.audio.sceneLabel,
    audio_mood: ui.audio.moodLabel === 'AUTO' ? 'MOOD' : ui.audio.moodLabel,
    audio_hazard: ui.audio.hazardLabel === 'OFF' ? 'HAZARD' : ui.audio.hazardLabel,
  };
  for (const btn of audioButtons) {
    const label = audioLabels[btn.id] ?? btn.label;
    const forced =
      (btn.id === 'audio_scene' && ui.audio.sceneLabel !== 'AUTO') ||
      (btn.id === 'audio_mood' && ui.audio.moodLabel !== 'AUTO') ||
      (btn.id === 'audio_hazard' && ui.audio.hazardLabel !== 'OFF');
    drawRetroButton(ctx, btn.rect, {
      fill: forced ? '#1b4a5e' : '#1b2c3d',
      topEdge: forced ? PALETTE.textBlueOption : PALETTE.shieldCyan,
      hovered: pointInRect(ui.pointerX, ui.pointerY, btn.rect),
      shadowPx: 1,
      outlinePx: 1,
    });
    drawPixelText(
      ctx,
      label,
      btn.rect.x + Math.floor((btn.rect.w - measurePixelText(label)) / 2),
      btn.rect.y + 3,
      forced ? PALETTE.textBlueOption : PALETTE.textPrimary,
      false,
    );
  }
  drawPixelText(ctx, '[ESC/F9] CLOSE & RESUME AIM', panel.x + 8, panel.y + panel.h - 10, PALETTE.textMuted, false);
}

function drawPointerReticle(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  ui: RenderUiOverlayState,
  alpha: number,
  shifts: ViewportShipShifts,
  hudLayout: HudLayoutSpec,
): void {
  if (!ui.pointerInside || state.mode !== 'combat' || state.playtest.visible || state.victoryReward || ui.helpOpen || ui.settingsOpen) return;

  // Crew drag line feedback anchored to interpolated crew position
  if (ui.draggingCrewIds.length > 0) {
    const lead = state.player.crew.find((c) => c.id === ui.draggingCrewIds[0]);
    if (lead) {
      const recoilDx = getInterpolatedHullRecoilX(state, 'player', alpha).x;
      const lx = quantizeToGrid(interpolateCoord(lead.pos.prevX, lead.pos.x, alpha) + shifts.player.x) + recoilDx;
      const ly = quantizeToGrid(interpolateCoord(lead.pos.prevY, lead.pos.y, alpha) + shifts.player.y) - 10;
      drawDashedPixelLine(ctx, lx, ly, ui.pointerX, ui.pointerY, PALETTE.reactorGreen, 3, 2);
      ctx.fillStyle = PALETTE.reactorGreen;
      ctx.fillRect(Math.round(ui.pointerX) - 2, Math.round(ui.pointerY) - 2, 5, 5);
    }
    return;
  }

  // Armed tactical system targeting crosshair (Teleporter / Hacking / Mind Control)
  if (state.activeTargetMode !== 'none') {
    const px = Math.round(ui.pointerX);
    const py = Math.round(ui.pointerY);
    const col =
      state.activeTargetMode === 'hacking'
        ? PALETTE.volleyLinkViolet
        : state.activeTargetMode === 'mind_control'
          ? '#d98be6'
          : state.activeTargetMode === 'teleporter_send'
            ? PALETTE.shieldCyan
            : PALETTE.reactorGreen;
    ctx.fillStyle = col;
    ctx.fillRect(px - 6, py, 4, 1);
    ctx.fillRect(px + 3, py, 4, 1);
    ctx.fillRect(px, py - 6, 1, 4);
    ctx.fillRect(px, py + 3, 1, 4);
    ctx.fillRect(px - 4, py - 4, 9, 1);
    ctx.fillRect(px - 4, py + 4, 9, 1);
    return;
  }

  // Armed weapon targeting crosshair (and drag beam preview)
  if (state.selectedWeaponSlot !== null) {
    const slot = state.player.weapons[state.selectedWeaponSlot];
    const wbp = slot ? getWeaponBlueprint(slot.blueprintId) : null;
    const px = Math.round(ui.pointerX);
    const py = Math.round(ui.pointerY);
    if (wbp?.family === 'beam' && ui.beamDragStart) {
      const dx = px - ui.beamDragStart.x;
      const dy = py - ui.beamDragStart.y;
      const len = Math.hypot(dx, dy) || 1;
      const clamped = Math.min(len, wbp.beamLengthPx);
      const ex = ui.beamDragStart.x + (dx / len) * clamped;
      const ey = ui.beamDragStart.y + (dy / len) * clamped;
      if (state.enemy) {
        const enemyBp = getHullBlueprint(state.enemy.blueprintId);
        const enemyRecoilX = getInterpolatedHullRecoilX(state, 'enemy', alpha).x;
        for (const room of enemyBp.rooms) {
          const rect = getRoomRectPx(state.enemy.originX + shifts.enemy.x + enemyRecoilX, state.enemy.originY + shifts.enemy.y, room);
          if (segmentIntersectsRectClosed(ui.beamDragStart.x, ui.beamDragStart.y, ex, ey, rect)) {
            ctx.fillStyle = 'rgba(255, 79, 79, 0.22)';
            ctx.fillRect(rect.x + 1, rect.y + 1, rect.w - 2, rect.h - 2);
          }
        }
      }
      drawPixelLine(ctx, ui.beamDragStart.x, ui.beamDragStart.y, ex, ey, PALETTE.readyHot, 2);
      drawPixelLine(ctx, ui.beamDragStart.x, ui.beamDragStart.y, ex, ey, '#fff6c7', 1);
      ctx.fillStyle = PALETTE.readyHot;
      ctx.fillRect(quantizeToGrid(ui.beamDragStart.x) - 2, quantizeToGrid(ui.beamDragStart.y) - 2, 5, 5);
      ctx.fillRect(quantizeToGrid(ex) - 1, quantizeToGrid(ey) - 1, 3, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(quantizeToGrid(ui.beamDragStart.x), quantizeToGrid(ui.beamDragStart.y), 1, 1);
    } else if (wbp?.family === 'flak_burst' && wbp.scatterRadiusPx > 0 && state.enemy) {
      const paneLayout = state.isBossEncounter ? hudLayout.combatModes.boss : hudLayout.combatModes.standard;
      if (pointInRect(px, py, paneLayout.enemyPane)) {
        drawPixelCircleDashed(ctx, px, py, wbp.scatterRadiusPx, PALETTE.autoFireGold, paneLayout.enemyPane);
      }
    }
    const col = ui.hoveredEnemyRoomId !== null ? PALETTE.readyHot : PALETTE.autoFireGold;
    ctx.fillStyle = col;
    ctx.fillRect(px - 6, py, 4, 1);
    ctx.fillRect(px + 3, py, 4, 1);
    ctx.fillRect(px, py - 6, 1, 4);
    ctx.fillRect(px, py + 3, 1, 4);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(px, py, 1, 1);
  }
}

export function renderGameFrame(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  ui: RenderUiOverlayState,
  alpha: number,
): void {
  ctx.imageSmoothingEnabled = false;
  const hudLayout = ui.layout ?? HUD_LAYOUT;
  const shifts = computeViewportShipShifts(hudLayout, state.isBossEncounter);
  const video = ui.video ?? DEFAULT_VIDEO_SETTINGS;
  const W = hudLayout.viewport.w;
  const H = hudLayout.viewport.h;

  // Layer 1: Native 1x deep-space / Citadel Sector 8 vista or 2x Bayer nebula plate (centered + Bayer-blended in 768x432)
  if (isNebulaHazard(state.hazard) && hasSprite('bg_nebula_lowfreq_plate')) {
    drawBackdrop1x(ctx, 'bg_nebula_lowfreq_plate', hudLayout, {
      scale: 2,
      frame: (state.sectorIndex + (state.hazard === 'ion_storm' ? 2 : 0)) % 4,
    });
  } else if (state.sectorIndex >= 7 && hasSprite('bg_vista_citadel_sector8')) {
    drawBackdrop1x(ctx, 'bg_vista_citadel_sector8', hudLayout, { scale: 1 });
  } else if (hasSprite('bg_vista_deep_space')) {
    drawBackdrop1x(ctx, 'bg_vista_deep_space', hudLayout, { scale: 1 });
  } else {
    ctx.fillStyle = PALETTE.voidBg;
    ctx.fillRect(0, 0, W, H);
  }
  const tr = ui.transition ?? IDLE_TRANSITION_RENDER_STATE;
  const visualTimeSec = ui.visualTimeSec ?? state.tick / SIM_CLOCK.tickHz;
  const animTick = state.mode === 'title' || state.mode === 'hangar' ? Math.floor(visualTimeSec * 24) : state.tick;

  drawHazardBackdropFX(ctx, state, hudLayout);
  drawSpaceParallaxAndHazardRim(ctx, animTick, state.hazard, state.sectorIndex, state.hazardWarningRatio, state.mode, hudLayout);

  const drawSettingsIfOpen = (pausedNotice: boolean): void => {
    if (!ui.settingsOpen) return;
    drawSettingsModal(ctx, {
      pointerX: ui.pointerX,
      pointerY: ui.pointerY,
      pointerInside: ui.pointerInside,
      video,
      fpsCap: ui.fpsCap,
      audio: ui.audio,
      autoPauseOnEnemy: ui.autoPauseOnEnemy ?? false,
      isFullscreen: ui.isFullscreen ?? false,
      fullscreenSupported: ui.fullscreenSupported ?? false,
      pausedNotice,
      modalOffsetY: tr.modalOffsetY,
      modalRevealT: tr.modalRevealT,
      layout: hudLayout,
    });
  };

  const drawPerfIfEnabled = (aboveBottomBar: boolean): void => {
    if (!video.showPerfBadge) return;
    drawPerfCornerBadge(ctx, {
      scaleLabel: ui.scaleLabel ?? (video.scaleMode === 'fit' ? 'FIT' : '1X'),
      renderFps: ui.renderFps,
      layout: hudLayout,
      aboveBottomBar,
    });
  };

  if (state.mode === 'title') {
    drawTitleScreen(ctx, {
      visualTimeSec,
      pointerX: ui.pointerX,
      pointerY: ui.pointerY,
      pointerInside: ui.pointerInside,
      tutorialEnabled: ui.tutorialEnabled ?? true,
      layout: hudLayout,
    });
    drawAudioControls(ctx, state, ui, hudLayout);
    drawPerfIfEnabled(false);
    if (ui.helpOpen) {
      drawQuickControlsModal(ctx, {
        pointerX: ui.pointerX,
        pointerY: ui.pointerY,
        pointerInside: ui.pointerInside,
        autoPauseOnEnemy: ui.autoPauseOnEnemy ?? false,
        tutorialEnabled: ui.tutorialEnabled ?? true,
        pausedNotice: false,
        modalOffsetY: tr.modalOffsetY,
        modalRevealT: tr.modalRevealT,
        layout: hudLayout,
      });
    }
    drawSettingsIfOpen(false);
    drawBlackoutVeil(ctx, tr.blackoutAlpha, hudLayout);
    if (state.playtest.visible) {
      drawPlaytestDrawer(ctx, state, ui, hudLayout);
    }
    if (ui.hoverTooltip) {
      drawHoverTooltip(ctx, ui.hoverTooltip, hudLayout);
    }
    return;
  }

  if (state.mode === 'hangar') {
    drawHangarScreen(ctx, state, ui, hudLayout);
    drawAudioControls(ctx, state, ui, hudLayout);
    drawPerfIfEnabled(false);
    if (ui.helpOpen) {
      drawQuickControlsModal(ctx, {
        pointerX: ui.pointerX,
        pointerY: ui.pointerY,
        pointerInside: ui.pointerInside,
        autoPauseOnEnemy: ui.autoPauseOnEnemy ?? false,
        tutorialEnabled: ui.tutorialEnabled ?? true,
        pausedNotice: false,
        modalOffsetY: tr.modalOffsetY,
        modalRevealT: tr.modalRevealT,
        layout: hudLayout,
      });
    }
    drawSettingsIfOpen(false);
    drawBlackoutVeil(ctx, tr.blackoutAlpha, hudLayout);
    if (state.playtest.visible) {
      drawPlaytestDrawer(ctx, state, ui, hudLayout);
    }
    if (ui.hoverTooltip) {
      drawHoverTooltip(ctx, ui.hoverTooltip, hudLayout);
    }
    return;
  }

  drawWarpStreaksOverlay(ctx, tr, hudLayout);

  const paneLayout = state.isBossEncounter ? hudLayout.combatModes.boss : hudLayout.combatModes.standard;

  const shake = getInterpolatedScreenShake(state, alpha);
  ctx.save();
  ctx.translate(shake.x, shake.y);

  // Player nameplate + active cloak badge + quick Prism Lockdown button when Prism crew is aboard
  const nameColor = state.player.cloakedSec > 0 ? PALETTE.textBlueOption : PALETTE.textPrimary;
  const plateLabel =
    state.player.cloakedSec > 0
      ? `${state.player.displayName.toUpperCase()} [CLOAK ${Math.ceil(state.player.cloakedSec)}S]`
      : state.player.displayName.toUpperCase();
  drawPixelText(ctx, plateLabel, paneLayout.playerPane.x + 6, paneLayout.playerPane.y + 3, nameColor);
  const lockRect = getPrismLockdownBannerRect(state, hudLayout);
  if (lockRect && state.mode === 'combat') {
    const readyPrism = getAllOwnedPlayerCrew(state).find(
      (c) => SPECIES_SPECS[c.species].hasStasisSealAbility && c.abilityCooldownSec <= 0 && c.stunSec <= 0,
    );
    const anyPrism = getAllOwnedPlayerCrew(state).find((c) => SPECIES_SPECS[c.species].hasStasisSealAbility);
    drawRetroButton(ctx, lockRect, {
      fill: readyPrism ? '#1f5366' : PALETTE.ironDark,
      topEdge: readyPrism ? '#7be0ff' : PALETTE.ironLight,
      hovered: Boolean(readyPrism) && pointInRect(ui.pointerX, ui.pointerY, lockRect),
      shadowPx: 2,
      outlinePx: 1,
    });
    const lTxt = readyPrism ? 'LOCKDOWN [L]' : `LCK CD ${Math.ceil(anyPrism?.abilityCooldownSec ?? 0)}S`;
    drawPixelText(ctx, lTxt, lockRect.x + Math.floor((lockRect.w - measurePixelText(lTxt)) / 2), lockRect.y + 4, readyPrism ? '#7be0ff' : PALETTE.textMuted, false);
  }

  // Enemy target monitor frame & header (slides smoothly inward on combat arrival)
  const header = paneLayout.enemyHeader;
  const enemy = tr.suppressVictoryModal || tr.jumpPhase === 'spool' || tr.jumpPhase === 'warp' || tr.jumpPhase === 'breath' ? null : state.enemy;
  if (enemy) {
    ctx.save();
    if (tr.enemyOffsetX !== 0) {
      ctx.beginPath();
      ctx.rect(header.x - 2, hudLayout.topBar.h, W - header.x + 2, hudLayout.combatField.h);
      ctx.clip();
      ctx.translate(tr.enemyOffsetX, 0);
    }
    const bossPhase = getFlagshipPhaseFromBlueprintId(enemy.blueprintId);
    const isBoss = bossPhase !== null;
    drawBevelPanel(
      ctx,
      header,
      isBoss ? '#351b21' : '#2f2025',
      isBoss ? (enemy.aiFallbackActive ? PALETTE.textBlueOption : PALETTE.autoFireGold) : '#7d4c55',
      '#170f12',
    );
    const titleStr = isBoss ? `BOSS P${bossPhase}/3: DREADNOUGHT` : `HOSTILE: ${enemy.displayName.toUpperCase()}`;
    drawPixelText(ctx, titleStr, header.x + 6, header.y + 5, isBoss ? PALETTE.autoFireGold : '#ffb8b8');
    if (isBoss) {
      const aliveBossCrew =
        enemy.crew.filter((c) => c.owner === 'enemy' && c.hp > 0).length +
        state.player.crew.filter((c) => c.owner === 'enemy' && c.hp > 0).length;
      const rightTop = enemy.aiFallbackActive ? '[AI AUTO MODE]' : `CREW:${String(aliveBossCrew).padStart(2, '0')}`;
      drawPixelText(
        ctx,
        rightTop,
        header.x + header.w - measurePixelText(rightTop) - 6,
        header.y + 5,
        enemy.aiFallbackActive ? PALETTE.textBlueOption : '#ffb8b8',
        false,
      );
    }
    const ssPart = enemy.overshieldHp > 0 ? `SS:${enemy.overshieldHp} ` : '';
    const shdStr = `${ssPart}SHD:${enemy.shieldBubbles} EVD:${enemy.dodgePct}%`;
    const maxHullTrackW = Math.max(40, header.w - 16 - measurePixelText(shdStr));
    const maxStep = Math.floor(maxHullTrackW / Math.max(1, enemy.maxHull));
    const pipStep = isBoss ? Math.min(6, Math.max(3, maxStep)) : Math.max(3, Math.min(9, maxStep));
    const pipW = isBoss ? Math.min(5, Math.max(2, pipStep - 1)) : Math.max(2, Math.min(8, pipStep - 1));
    for (let i = 0; i < enemy.maxHull; i += 1) {
      const px = header.x + 6 + i * pipStep;
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(px, header.y + 15, pipW, 7);
      ctx.fillStyle = i < enemy.hull ? PALETTE.hullCrit : '#1b1114';
      ctx.fillRect(px + 1, header.y + 16, Math.max(1, pipW - 2), 5);
    }
    drawPixelText(
      ctx,
      shdStr,
      header.x + header.w - measurePixelText(shdStr) - 6,
      header.y + 16,
      enemy.overshieldHp > 0 ? PALETTE.overshieldLime : PALETTE.shieldCyan,
      false,
    );
    drawMonitorFrame(ctx, paneLayout.enemyPane, 'rgba(10, 14, 24, 0.42)');
    if (isBoss && bossPhase === 3 && state.flagship.maxOvershieldHp > 0) {
      const maxSs = state.flagship.maxOvershieldHp;
      const barY = paneLayout.enemyPane.y + 4;
      const barX = paneLayout.enemyPane.x + 6;
      const ssLbl = 'SUPER-SHD';
      drawPixelText(ctx, ssLbl, barX, barY + 1, enemy.overshieldHp > 0 ? PALETTE.overshieldLime : PALETTE.textMuted, false);
      const cellStartX = barX + measurePixelText(ssLbl) + 6;
      for (let i = 0; i < maxSs; i += 1) {
        const cx = cellStartX + i * 8;
        ctx.fillStyle = PALETTE.ink;
        ctx.fillRect(cx, barY, 7, 6);
        ctx.fillStyle = i < enemy.overshieldHp ? PALETTE.overshieldLime : '#192b1d';
        ctx.fillRect(cx + 1, barY + 1, 5, 4);
      }
      const ssCnt = `${enemy.overshieldHp}/${maxSs}`;
      drawPixelText(ctx, ssCnt, cellStartX + maxSs * 8 + 4, barY + 1, enemy.overshieldHp > 0 ? PALETTE.overshieldLime : PALETTE.damageRed, false);
    }
    ctx.restore();
  } else if (tr.hullBreakup) {
    drawMonitorFrame(ctx, paneLayout.enemyPane, 'rgba(10, 14, 24, 0.34)');
  } else if (state.mode === 'combat' && !state.victoryReward && tr.jumpPhase === 'none') {
    if (ui.briefingVisible) {
      drawBeaconBriefingCard(ctx, state, {
        visualTimeSec,
        pointerX: ui.pointerX,
        pointerY: ui.pointerY,
        pointerInside: ui.pointerInside,
        layout: hudLayout,
      });
    } else {
      drawMonitorFrame(ctx, paneLayout.enemyPane, 'rgba(10, 14, 24, 0.25)');
      const clr = 'BEACON CLEAR';
      const tip = 'PRESS [J] TO JUMP  /  [U] REFIT';
      const cy = paneLayout.enemyPane.y + Math.floor(paneLayout.enemyPane.h / 2);
      drawPixelText(ctx, clr, paneLayout.enemyPane.x + Math.floor((paneLayout.enemyPane.w - measurePixelText(clr)) / 2), cy - 8, PALETTE.reactorGreen);
      drawPixelText(ctx, tip, paneLayout.enemyPane.x + Math.floor((paneLayout.enemyPane.w - measurePixelText(tip)) / 2), cy + 6, PALETTE.textMuted);
    }
  }

  // Ships (Layers 2..7 inside drawShip) projected strictly by integer viewport shifts with zero sprite scaling
  const playerHullBp = getHullBlueprint(state.player.blueprintId);
  drawHyperdriveEngineFlare(ctx, state, tr, PLAYER_THRUSTER_OFFSETS[playerHullBp.spriteSlotId], shifts.player);
  const shiftedPlayer = shiftShipSnapshot(state.player, shifts.player);
  ctx.save();
  if (tr.playerOffsetX !== 0) {
    ctx.translate(tr.playerOffsetX, 0);
  }
  drawShip(ctx, shiftedPlayer, state, ui, alpha);
  ctx.restore();
  if (enemy) {
    const shiftedEnemy = shiftShipSnapshot(enemy, shifts.enemy);
    ctx.save();
    if (tr.enemyOffsetX !== 0) {
      ctx.beginPath();
      ctx.rect(header.x - 10, hudLayout.topBar.h, W - header.x + 10, hudLayout.combatField.h);
      ctx.clip();
      ctx.translate(tr.enemyOffsetX, 0);
    }
    drawShip(ctx, shiftedEnemy, state, ui, alpha, tr.enemyShieldChargeT);
    ctx.restore();
  } else if (tr.hullBreakup) {
    drawHullBreakupOverlay(ctx, tr.hullBreakup, shifts.enemy);
  }

  // Layer 8: Projectiles, beams, explosions, hex ripples & floating callouts
  drawProjectilesBeamsAndEffects(ctx, state, alpha, shake.x, shake.y, shifts, hudLayout);

  // Layer 8B: Foreground environmental hazard reticle, flash wave & telegraph banner + Boss Power Surges
  drawHazardForegroundOverlay(ctx, state, shifts, hudLayout);
  drawBossSurgeOverlay(ctx, state, shifts, hudLayout);

  ctx.restore();

  // Slim contextual targeting / status banner above bottom console (kept clear above top of floating system chips when needed)
  const targetPrompt =
    state.activeTargetMode === 'teleporter_send'
      ? 'TELEPORT SEND: CLICK AN ENEMY ROOM TO BEAM UP TO 4 CREW [RMB CANCEL]'
      : state.activeTargetMode === 'teleporter_recall'
        ? 'TELEPORT RECALL: CLICK AN ENEMY ROOM TO RETRIEVE BOARDERS [RMB CANCEL]'
        : state.activeTargetMode === 'hacking'
          ? 'HACKING POD: CLICK AN ENEMY ROOM TO LOCK DOORS (-1 DRONE PART)'
          : state.activeTargetMode === 'mind_control'
            ? 'MIND CONTROL: CLICK VISIBLE HOSTILE OR MIND-CONTROLLED ALLY'
            : null;
  if (targetPrompt && state.mode === 'combat') {
    const bx = hudLayout.combatField.x + 4;
    const by = hudLayout.combatField.y + 22;
    const maxW = W - bx - 4;
    const txt = truncatePixelText(targetPrompt, maxW - 10);
    const bw = Math.min(maxW, measurePixelText(txt) + 10);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, by, bw, 11);
    ctx.fillStyle = '#241c38';
    ctx.fillRect(bx + 1, by + 1, bw - 2, 9);
    drawPixelText(ctx, txt, bx + 5, by + 3, PALETTE.textBlueOption, false);
  } else if (
    state.statusBannerTimerSec > 0 &&
    state.statusBanner.length > 0 &&
    state.mode === 'combat' &&
    ui.tutorial?.placement !== 'bottom_playfield'
  ) {
    const hasChips = state.player.systems.some(
      (s) => s.id === 'cloaking' || s.id === 'teleporter' || s.id === 'hacking' || s.id === 'mind_control',
    );
    const hasBossSurgeBanner =
      state.isBossEncounter &&
      ((state.flagship.surgeWarningRatio > 0 && state.flagship.pendingSurgeKind !== 'none') ||
        (state.flagship.activeSurgeTimerSec > 0 && state.flagship.activeSurgeLabel.length > 0));
    const bx = hudLayout.combatField.x + 4;
    const by = hasChips
      ? (state.hazard !== 'none' || hasBossSurgeBanner ? hudLayout.combatField.y + 33 : hudLayout.combatField.y + 17)
      : hudLayout.bottomBar.y - 14;
    const maxBannerW = state.enemy
      ? paneLayout.enemyHeader.x - bx - 4
      : W - bx - 4;
    const bannerText = truncatePixelText(state.statusBanner, maxBannerW - 10, '...');
    const bw = Math.min(maxBannerW, measurePixelText(bannerText) + 10);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, by, bw, 11);
    ctx.fillStyle = '#18202c';
    ctx.fillRect(bx + 1, by + 1, bw - 2, 9);
    drawPixelText(ctx, bannerText, bx + 5, by + 3, PALETTE.textPrimary, false);
  } else if (
    state.paused &&
    state.mode === 'combat' &&
    !state.victoryReward &&
    ui.tutorial?.placement !== 'bottom_playfield'
  ) {
    const hasChips = state.player.systems.some(
      (s) => s.id === 'cloaking' || s.id === 'teleporter' || s.id === 'hacking' || s.id === 'mind_control',
    );
    const hasBossSurgeBanner =
      state.isBossEncounter &&
      ((state.flagship.surgeWarningRatio > 0 && state.flagship.pendingSurgeKind !== 'none') ||
        (state.flagship.activeSurgeTimerSec > 0 && state.flagship.activeSurgeLabel.length > 0));
    const bx = hudLayout.combatField.x + 4;
    const maxPauseW = state.enemy ? paneLayout.enemyHeader.x - bx - 4 : W - bx - 4;
    const pauseMsg = truncatePixelText('TACTICAL PAUSE - ASSIGN POWER, DOORS, CREW & TARGETS [SPACE]', maxPauseW - 10);
    const bw = Math.min(maxPauseW, measurePixelText(pauseMsg) + 10);
    const by = hasChips
      ? (state.hazard !== 'none' || hasBossSurgeBanner ? hudLayout.combatField.y + 33 : hudLayout.combatField.y + 17)
      : hudLayout.bottomBar.y - 14;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(bx, by, bw, 11);
    ctx.fillStyle = '#332814';
    ctx.fillRect(bx + 1, by + 1, bw - 2, 9);
    drawPixelText(ctx, pauseMsg, bx + 5, by + 3, PALETTE.hullWarn, false);
  }

  // Deep-space breath veil across playfield behind persistent HUD rails during jump crossfade
  if (tr.blackoutAlpha > 0.01) {
    ctx.fillStyle = `rgba(5, 8, 15, ${Math.min(1, tr.blackoutAlpha).toFixed(2)})`;
    ctx.fillRect(0, 0, W, H);
  }

  const drawSteppedModal = (drawFn: () => void): void => {
    if (tr.modalRevealT >= 0.999 && tr.modalOffsetY === 0) {
      drawFn();
      return;
    }
    ctx.save();
    ctx.globalAlpha = Math.max(0.2, tr.modalRevealT);
    ctx.translate(0, tr.modalOffsetY);
    drawFn();
    ctx.restore();
  };

  // Layer 9: Crisp 1x Retro HUD docks & active campaign modals
  const hasBottomBar =
    tr.suppressDestinationModal ||
    (state.mode !== 'sector_map' && state.mode !== 'sector_tree' && state.mode !== 'victory');
  if (tr.suppressDestinationModal) {
    drawTopBar(ctx, state, ui, hudLayout);
    drawCrewRail(ctx, state, ui, hudLayout);
    drawBottomBar(ctx, state, ui, hudLayout);
  } else if (state.mode === 'sector_map') {
    drawSteppedModal(() => drawSectorMapModal(ctx, state, ui, hudLayout));
    drawTopBar(ctx, state, ui, hudLayout);
  } else if (state.mode === 'sector_tree') {
    drawSteppedModal(() => drawSectorTreeModal(ctx, state, ui, hudLayout));
    drawTopBar(ctx, state, ui, hudLayout);
  } else if (state.mode === 'victory') {
    drawSteppedModal(() => drawVictoryScreen(ctx, state, ui, hudLayout));
    drawTopBar(ctx, state, ui, hudLayout);
  } else {
    drawTopBar(ctx, state, ui, hudLayout);
    drawCrewRail(ctx, state, ui, hudLayout);
    drawBottomBar(ctx, state, ui, hudLayout);
    if (state.mode === 'ship_upgrade') {
      drawShipUpgradeModal(ctx, state, ui.shipUpgradeTab ?? 'systems', {
        pointerX: ui.pointerX,
        pointerY: ui.pointerY,
        pointerInside: ui.pointerInside,
        modalOffsetY: tr.modalOffsetY,
        modalRevealT: tr.modalRevealT,
        layout: hudLayout,
      });
    } else if (state.mode === 'event' && state.activeEvent) {
      drawSteppedModal(() => drawEventModal(ctx, state, ui, hudLayout));
    } else if (state.surrenderOffer) {
      drawSteppedModal(() => drawSurrenderModal(ctx, state, ui, hudLayout));
    } else if (state.victoryReward && !tr.suppressVictoryModal) {
      drawSteppedModal(() => drawVictoryModal(ctx, state, ui, hudLayout));
    } else if (state.mode === 'store') {
      drawSteppedModal(() => drawStoreModal(ctx, state, ui, hudLayout));
    } else if (state.mode === 'defeat') {
      drawSteppedModal(() => drawDefeatModal(ctx, state, ui, hudLayout));
    }
  }

  drawAudioControls(ctx, state, ui, hudLayout);
  drawPerfIfEnabled(hasBottomBar);

  // Subtle hyperdrive status pill during active jump sequence
  if (tr.jumpPhase === 'spool' || tr.jumpPhase === 'warp' || tr.jumpPhase === 'arrive') {
    const jumpStatus =
      tr.jumpPhase === 'spool'
        ? 'HYPERDRIVE SPOOLING...'
        : tr.jumpPhase === 'warp'
          ? 'HYPERDRIVE ENGAGED'
          : 'DECELERATING AT BEACON...';
    const jw = measurePixelText(jumpStatus) + 12;
    const jx = Math.floor((W - jw) / 2);
    const jy = 46;
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(jx, jy, jw, 12);
    ctx.fillStyle = '#122436';
    ctx.fillRect(jx + 1, jy + 1, jw - 2, 10);
    drawPixelText(ctx, jumpStatus, jx + 6, jy + 3, PALETTE.textBlueOption, false);
  }

  // Non-blocking Guided First-Jump Tutorial strip & pulsing target highlight box
  if (
    ui.tutorial &&
    !state.playtest.visible &&
    !ui.helpOpen &&
    !ui.settingsOpen &&
    tr.jumpPhase === 'none' &&
    !tr.hullBreakup &&
    tr.enemyOffsetX === 0 &&
    tr.enemyShieldChargeT >= 1
  ) {
    drawTutorialOverlay(ctx, state, ui.tutorial, {
      visualTimeSec,
      pointerX: ui.pointerX,
      pointerY: ui.pointerY,
      pointerInside: ui.pointerInside,
      layout: hudLayout,
    });
  }

  // Quick Controls / `[?] HELP` 1-screen sheet
  if (ui.helpOpen) {
    drawQuickControlsModal(ctx, {
      pointerX: ui.pointerX,
      pointerY: ui.pointerY,
      pointerInside: ui.pointerInside,
      autoPauseOnEnemy: ui.autoPauseOnEnemy ?? false,
      tutorialEnabled: ui.tutorialEnabled ?? true,
      pausedNotice: state.mode === 'combat' && state.paused,
      modalOffsetY: tr.modalOffsetY,
      modalRevealT: tr.modalRevealT,
      layout: hudLayout,
    });
  }

  // Video & Audio Settings modal (`SETTINGS [O]`)
  drawSettingsIfOpen(state.mode === 'combat' && state.paused);

  // Layer 10: Collapsible F9 Playtest Drawer, contextual 1x hover tooltip & crisp targeting reticle
  if (state.playtest.visible) {
    drawPlaytestDrawer(ctx, state, ui, hudLayout);
  }
  if (ui.hoverTooltip) {
    drawHoverTooltip(ctx, ui.hoverTooltip, hudLayout);
  }
  drawPointerReticle(ctx, state, ui, alpha, shifts, hudLayout);
}
