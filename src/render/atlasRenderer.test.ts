import { afterEach, describe, expect, it } from 'vitest';
import {
  getSprite,
  registerManifestSprites,
  resetAtlases,
  type AtlasImageLike,
  type AtlasManifest,
} from '../assets/atlasLoader';
import { DEFAULT_AUDIO_SETTINGS } from '../audio/settings';
import {
  CLASSIC_HUD_LAYOUT,
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  SPECIES_IDS,
  WIDE_HUD_LAYOUT,
  computeViewportShipShifts,
} from '../contracts';
import { createInitialSimState, stepSim } from '../sim';
import {
  computeCalloutAlphas,
  computeClampedCalloutRect,
  getHullMatteProfileKeys,
  interpolateAngleRad,
  renderGameFrame,
  sampleInterpolatedRenderState,
  type RenderUiOverlayState,
} from './atlasRenderer';
import {
  getActiveSystemColumnRects,
  getAudioControlChips,
  getFpsCapChipRect,
  getHangarHeaderExtras,
  getHangarScreenLayout,
  getPlaytestDrawerLayout,
  getSettingsModalLayout,
  getSpeedChipRects,
  getStoreModalLayout,
  getTitleScreenLayout,
  getTopBarHelpButtonRect,
  getTopBarSettingsButtonRect,
  getTopBarShipButtonRect,
  hitTestAudioControl,
} from './hitTest';
import { resolveHoverTooltip } from './tooltips';
import { bayer2x2, resetHoneyVfxCache } from './honeyVfx';

describe('Wave 2B — Renderer Matting & HUD Layout Bounds', () => {
  it('applies HULL_MATTE_PROFILES strictly to legacy player hulls and excludes Wave 2A baked hulls', () => {
    const keys = getHullMatteProfileKeys();
    expect(keys).toContain('hull_player_vanguard_a');
    expect(keys).toContain('hull_player_bastion_a');
    expect(keys).toContain('hull_player_fang_a');
    expect(keys).toContain('hull_player_wraith_a');
    expect(keys).not.toContain('hull_player_carrier_a');
    expect(keys).not.toContain('hull_player_cutter_a');
    expect(keys).not.toContain('hull_player_psion_a');
    expect(keys).not.toContain('hull_boss_phase_1');
    expect(keys).not.toContain('hull_boss_phase_2');
    expect(keys).not.toContain('hull_boss_phase_3');
  });

  it('keeps 7-ship Hangar tabs, F9 drawer controls, and all 10 active system columns inside 640x360 bounds', () => {
    const hangar = getHangarScreenLayout();
    expect(hangar.shipTabs).toHaveLength(7);
    for (const tab of hangar.shipTabs) {
      expect(tab.rect.x).toBeGreaterThanOrEqual(0);
      expect(tab.rect.x + tab.rect.w).toBeLessThanOrEqual(DISPLAY_CONTRACT.logicalWidth);
    }

    const drawer = getPlaytestDrawerLayout();
    expect(drawer.shipButtons).toHaveLength(7);
    expect(drawer.speciesButtons).toHaveLength(SPECIES_IDS.length);
    expect(drawer.bossButtons).toHaveLength(8);
    for (const btn of drawer.buttons) {
      expect(btn.rect.x).toBeGreaterThanOrEqual(drawer.panel.x + 2);
      expect(btn.rect.x + btn.rect.w).toBeLessThanOrEqual(drawer.panel.x + drawer.panel.w - 2);
      expect(btn.rect.y + btn.rect.h).toBeLessThanOrEqual(drawer.panel.y + drawer.panel.h - 2);
    }
    expect(drawer.panel.x + drawer.panel.w).toBeLessThanOrEqual(DISPLAY_CONTRACT.logicalWidth);
    expect(drawer.panel.y + drawer.panel.h).toBeLessThanOrEqual(HUD_LAYOUT.bottomBar.y);

    const granted = stepSim(createInitialSimState(99), [{ type: 'debug_grant_all_systems' }], false).state;
    const cols = getActiveSystemColumnRects(granted.player);
    expect(cols.length).toBeGreaterThanOrEqual(10);
    const panel = HUD_LAYOUT.bottomSections.systemsPanel;
    for (const col of cols) {
      expect(col.rect.x).toBeGreaterThanOrEqual(panel.x + 2);
      expect(col.rect.x + col.rect.w).toBeLessThanOrEqual(panel.x + panel.w - 2);
    }

    // Wave 3A: FPS cap controls fit cleanly inside top HUD speed panel, Hangar footer, and F9 drawer without overlap
    const sp = HUD_LAYOUT.topSections.speedPanel;
    const fpsChip = getFpsCapChipRect();
    expect(fpsChip.x).toBeGreaterThanOrEqual(sp.x + 2);
    expect(fpsChip.x + fpsChip.w).toBeLessThanOrEqual(sp.x + sp.w - 2);
    expect(fpsChip.y).toBeGreaterThanOrEqual(sp.y + 2);
    for (const sc of getSpeedChipRects()) {
      expect(fpsChip.y + fpsChip.h).toBeLessThanOrEqual(sc.rect.y);
    }
    expect(hangar.fpsButton.x).toBeGreaterThan(hangar.nextButton.x + hangar.nextButton.w);
    expect(hangar.fpsButton.x + hangar.fpsButton.w).toBeLessThan(hangar.launchButton.x);
    expect(drawer.fpsCapButton.x + drawer.fpsCapButton.w).toBeLessThan(drawer.hangarButton.x);
  });

  it('advances interpolated render state monotonically across 4 sub-tick alphas quantized to integer 1x pixels', () => {
    let state = createInitialSimState(424242, 'standard', 'vanguard_a', 'combat');
    const walkerId = state.player.crew[0]!.id;
    state = stepSim(
      state,
      [
        { type: 'debug_grant_all_systems' },
        { type: 'debug_trigger_drone_test' },
        { type: 'debug_instant_charge' },
        { type: 'target_weapon', slotIndex: 0, roomId: 0 },
        { type: 'order_crew_move', crewIds: [walkerId], targetRoomId: 2 },
        { type: 'debug', action: { type: 'step_ticks', count: 4 } },
      ],
      false,
    ).state;
    state = {
      ...state,
      prevScreenShake: { x: -2, y: 1.5 },
      screenShake: { x: 2, y: -1.5 },
      hullRecoil: { player: { prevX: -2.4, x: -0.4 }, enemy: { prevX: 0, x: 2.0 } },
      beams: [
        {
          id: 9001,
          sourceSide: 'player',
          targetSide: 'enemy',
          startPoint: { x: 430, y: 120 },
          endPoint: { x: 486, y: 150 },
          progress: 0.4,
          hullDamage: 2,
          shieldPierce: 0,
          crewDamageHp: 30,
          fireChancePct: 0,
          emptyRoomDoubleHull: false,
          struckRoomIds: [],
        },
      ],
      beamPrevProgressById: { 9001: 0.25 },
      effects: [
        {
          id: 9002,
          kind: 'text',
          prevX: 460,
          prevY: 140,
          x: 460,
          y: 136,
          vy: -16,
          flipX: false,
          text: '-2',
          color: '#ff4f4f',
          prevAgeSec: 0.1,
          ageSec: 0.14,
          durationSec: 0.9,
        },
      ],
    };

    const alphas = [0.125, 0.375, 0.625, 0.875] as const;
    const samples = alphas.map((a) => sampleInterpolatedRenderState(state, a));
    expect(samples[0]!.projectiles.length).toBeGreaterThan(0);
    expect(samples[0]!.drones.length).toBeGreaterThan(0);

    for (let i = 1; i < samples.length; i += 1) {
      const prev = samples[i - 1]!;
      const curr = samples[i]!;
      expect(curr.projectiles[0]!.rawX).toBeGreaterThan(prev.projectiles[0]!.rawX);
      expect(curr.projectiles[0]!.x).toBeGreaterThan(prev.projectiles[0]!.x);
      expect(Number.isInteger(curr.projectiles[0]!.x)).toBe(true);
      expect(curr.beams[0]!.tipRawX).toBeGreaterThan(prev.beams[0]!.tipRawX);
      expect(curr.drones[0]!.angleRad).not.toBe(prev.drones[0]!.angleRad);
      expect(curr.screenShake.rawX).toBeGreaterThan(prev.screenShake.rawX);
      expect(curr.hullRecoil.player.rawX).toBeGreaterThan(prev.hullRecoil.player.rawX);
      expect(curr.effects[0]!.rawY).toBeLessThan(prev.effects[0]!.rawY);
    }
    const walkerXs = samples.map((s) => s.crew.find((c) => c.id === walkerId)!.rawX);
    expect(new Set(walkerXs).size).toBe(4);

    // Shortest-arc wrap interpolation across 2*pi -> 0
    const wrapped = interpolateAngleRad(Math.PI * 1.98, Math.PI * 0.02, 0.5);
    expect(Math.cos(wrapped)).toBeCloseTo(1, 3);
  });

  it('clamps world-space floating callouts inside active viewport margins and ramps late-fade outline alpha smoothly', () => {
    const leftEdge = computeClampedCalloutRect(10, 150, 28, 6, false, 0, 0);
    expect(leftEdge.screenX).toBeGreaterThanOrEqual(HUD_LAYOUT.combatField.x + 6);

    const rightEdge = computeClampedCalloutRect(650, 150, 36, 6, false, 2, 0);
    expect(rightEdge.screenX + rightEdge.w).toBeLessThanOrEqual(DISPLAY_CONTRACT.logicalWidth - 6);

    const topEnemy = computeClampedCalloutRect(510, 12, 30, 6, false, 0, -2);
    expect(topEnemy.screenY).toBeGreaterThanOrEqual(HUD_LAYOUT.combatModes.standard.enemyHeader.y + HUD_LAYOUT.combatModes.standard.enemyHeader.h + 4);

    const topPlayer = computeClampedCalloutRect(190, 10, 30, 6, true, 0, -2);
    expect(topPlayer.screenY).toBeGreaterThanOrEqual(HUD_LAYOUT.combatField.y + 6);

    const bottom = computeClampedCalloutRect(260, 340, 24, 6, false, 0, 2);
    expect(bottom.screenY + bottom.h).toBeLessThanOrEqual(HUD_LAYOUT.bottomBar.y - 6);

    const mid = computeCalloutAlphas(0.4);
    expect(mid.textAlpha).toBe(1);
    expect(mid.outlineAlpha).toBe(1);

    const onset = computeCalloutAlphas(0.70);
    expect(onset.outlineAlpha).toBeGreaterThanOrEqual(0.35);
    expect(onset.outlineAlpha).toBeLessThanOrEqual(0.50);
    expect(onset.shadowRelativeAlpha).toBeGreaterThanOrEqual(0.35);
    expect(onset.shadowRelativeAlpha).toBeLessThanOrEqual(0.50);

    const late = computeCalloutAlphas(0.85);
    const end = computeCalloutAlphas(1.0);
    expect(late.textAlpha).toBeLessThan(onset.textAlpha);
    expect(late.outlineAlpha).toBeLessThan(onset.outlineAlpha);
    expect(late.shadowRelativeAlpha).toBeGreaterThanOrEqual(0.35);
    expect(late.shadowRelativeAlpha).toBeLessThanOrEqual(0.50);
    expect(end.textAlpha).toBe(0);
    expect(end.outlineAlpha).toBe(0);
  });
});

interface RecordedDrawImage {
  readonly atlasId: string;
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly leftX: number;
  readonly topY: number;
  readonly dw: number;
  readonly dh: number;
  readonly smoothing: boolean;
}

interface RecordedFillRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly fillStyle: string;
}

async function loadTestManifest(): Promise<AtlasManifest> {
  const loadNodeBuiltin = <T>(specifier: string): Promise<T> =>
    import(/* @vite-ignore */ specifier) as Promise<T>;
  const fsMod = await loadNodeBuiltin<{ readFileSync(p: string, enc: 'utf8'): string }>('node:fs');
  const pathMod = await loadNodeBuiltin<{ dirname(p: string): string; resolve(...parts: string[]): string }>('node:path');
  const urlMod = await loadNodeBuiltin<{ fileURLToPath(u: string): string }>('node:url');
  const dir = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
  return JSON.parse(fsMod.readFileSync(pathMod.resolve(dir, '..', '..', 'public', 'art', 'manifest.json'), 'utf8')) as AtlasManifest;
}

function createRecordingCtx() {
  const draws: RecordedDrawImage[] = [];
  const rects: RecordedFillRect[] = [];
  const stack: { tx: number; ty: number; sx: number; sy: number; rotated: boolean }[] = [];
  let tx = 0;
  let ty = 0;
  let scaleX = 1;
  let scaleY = 1;
  let rotated = false;

  const ctx = {
    imageSmoothingEnabled: false,
    fillStyle: '#000000',
    globalAlpha: 1,
    save() {
      stack.push({ tx, ty, sx: scaleX, sy: scaleY, rotated });
    },
    restore() {
      const prev = stack.pop();
      if (!prev) return;
      tx = prev.tx;
      ty = prev.ty;
      scaleX = prev.sx;
      scaleY = prev.sy;
      rotated = prev.rotated;
    },
    translate(x: number, y: number) {
      tx += x * scaleX;
      ty += y * scaleY;
    },
    scale(x: number, y: number) {
      scaleX *= x;
      scaleY *= y;
    },
    rotate(_rad: number) {
      rotated = true;
    },
    drawImage(
      img: AtlasImageLike & { readonly atlasId: string },
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
    ) {
      const p1x = tx + dx * scaleX;
      const p2x = tx + (dx + dw) * scaleX;
      const p1y = ty + dy * scaleY;
      const p2y = ty + (dy + dh) * scaleY;
      draws.push({
        atlasId: img.atlasId,
        sx,
        sy,
        sw,
        sh,
        pivotX: rotated ? tx : scaleX < 0 ? tx : p1x,
        pivotY: rotated ? ty : scaleY < 0 ? ty : p1y,
        leftX: Math.min(p1x, p2x),
        topY: Math.min(p1y, p2y),
        dw,
        dh,
        smoothing: ctx.imageSmoothingEnabled,
      });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({
        x: tx + x * scaleX,
        y: ty + y * scaleY,
        w,
        h,
        fillStyle: String(ctx.fillStyle),
      });
    },
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, draws, rects };
}

function makeBaseUi(): RenderUiOverlayState {
  return {
    pointerX: 320,
    pointerY: 180,
    pointerInside: false,
    hoveredEnemyRoomId: null,
    hoveredPlayerRoomId: null,
    hoveredDoorId: null,
    draggingCrewIds: [],
    beamDragStart: null,
    renderFps: 120,
    simHz: 60,
    fpsCap: 'uncapped',
    inputMode: 'mouse',
    audio: {
      ...DEFAULT_AUDIO_SETTINGS,
      status: 'running',
      debugLine: 'RUNNING EXPLORE CIVILIAN',
      sceneLabel: 'AUTO',
      moodLabel: 'AUTO',
      hazardLabel: 'OFF',
    },
  };
}

describe('Wave 3A — Actual Drawn 1x Sub-Tick Coordinates in renderGameFrame', () => {
  afterEach(() => {
    resetAtlases();
  });

  it('matches emitted drawImage and beam-tip rects to quantized samples with zero mixels across 4 sub-tick alphas', async () => {
    const manifest = await loadTestManifest();
    const fakeImages = new Map<string, AtlasImageLike & { readonly atlasId: string }>(
      Object.entries(manifest.atlases).map(([id, meta]) => [
        id,
        { atlasId: id, width: meta.width, height: meta.height, naturalWidth: meta.width, naturalHeight: meta.height },
      ]),
    );
    registerManifestSprites(manifest, fakeImages);

    let state = createInitialSimState(424242, 'standard', 'vanguard_a', 'combat');
    const walkerId = state.player.crew[0]!.id;
    state = stepSim(
      state,
      [
        { type: 'debug_grant_all_systems' },
        { type: 'debug_trigger_drone_test' },
        { type: 'debug_instant_charge' },
        { type: 'target_weapon', slotIndex: 0, roomId: 0 },
        { type: 'debug', action: { type: 'step_ticks', count: 4 } },
      ],
      false,
    ).state;

    // Position the tracked crew member with a sub-pixel crossing from 140.2 -> 140.8 plus fractional hull recoil
    // so double-rounding discrepancies between renderGameFrame and sampleInterpolatedRenderState would immediately fail.
    state = {
      ...state,
      prevScreenShake: { x: -1.6, y: 0.4 },
      screenShake: { x: 1.6, y: -0.4 },
      hullRecoil: { player: { prevX: -1.4, x: -0.2 }, enemy: { prevX: 0, x: 1.4 } },
      player: {
        ...state.player,
        crew: state.player.crew.map((c) =>
          c.id === walkerId ? { ...c, action: 'walking' as const, facing: 'e' as const, pos: { prevX: 140.4, prevY: 160, x: 141.0, y: 160 } } : c,
        ),
      },
      beams: [
        {
          id: 9001,
          sourceSide: 'player',
          targetSide: 'enemy',
          startPoint: { x: 430, y: 120 },
          endPoint: { x: 486, y: 150 },
          progress: 0.4,
          hullDamage: 2,
          shieldPierce: 0,
          crewDamageHp: 30,
          fireChancePct: 0,
          emptyRoomDoubleHull: false,
          struckRoomIds: [],
        },
      ],
      beamPrevProgressById: { 9001: 0.25 },
    };

    const projSpec = getSprite(state.projectiles[0]!.spriteSlotId)!;
    const crewSpec = getSprite('crew_terran_sheet')!;
    const alphas = [0.125, 0.375, 0.625, 0.875] as const;
    const drawnProjXs: number[] = [];
    const drawnBeamTipXs: number[] = [];

    for (const alpha of alphas) {
      const sample = sampleInterpolatedRenderState(state, alpha);
      const { ctx, draws, rects } = createRecordingCtx();
      renderGameFrame(ctx, state, makeBaseUi(), alpha);

      for (const d of draws) {
        expect(d.smoothing).toBe(false);
        expect(Number.isInteger(d.leftX), `fractional drawImage x: ${d.leftX}`).toBe(true);
        expect(Number.isInteger(d.topY), `fractional drawImage y: ${d.topY}`).toBe(true);
        expect(Number.isInteger(d.dw) && Number.isInteger(d.dh)).toBe(true);
      }

      const expectedProjLeft = sample.projectiles[0]!.x + sample.screenShake.x - projSpec.anchorX;
      const expectedProjTop = sample.projectiles[0]!.y + sample.screenShake.y - projSpec.anchorY;
      const projDraw = draws.find(
        (d) =>
          d.atlasId === projSpec.atlas &&
          d.sw === projSpec.frameWidth &&
          d.sh === projSpec.frameHeight &&
          d.leftX === expectedProjLeft &&
          d.topY === expectedProjTop,
      );
      expect(projDraw, `missing projectile draw at (${expectedProjLeft}, ${expectedProjTop}) for alpha=${alpha}`).toBeDefined();
      drawnProjXs.push(sample.projectiles[0]!.x);

      const expectedTipLeft = sample.beams[0]!.tipX + sample.screenShake.x - 2;
      const expectedTipTop = sample.beams[0]!.tipY + sample.screenShake.y - 2;
      const tipRect = rects.find(
        (r) => r.fillStyle === '#ffffff' && r.w === 5 && r.h === 5 && r.x === expectedTipLeft && r.y === expectedTipTop,
      );
      expect(tipRect, `missing beam tip flash at (${expectedTipLeft}, ${expectedTipTop}) for alpha=${alpha}`).toBeDefined();
      drawnBeamTipXs.push(sample.beams[0]!.tipX);

      const walkerSample = sample.crew.find((c) => c.id === walkerId)!;
      const expectedCrewLeft = walkerSample.x + sample.screenShake.x - crewSpec.anchorX;
      const expectedCrewTop = walkerSample.y + sample.screenShake.y - crewSpec.anchorY;
      const crewDraw = draws.find(
        (d) =>
          d.atlasId === crewSpec.atlas &&
          d.sw === crewSpec.frameWidth &&
          d.sh === crewSpec.frameHeight &&
          d.leftX === expectedCrewLeft &&
          d.topY === expectedCrewTop,
      );
      expect(crewDraw, `crew draw mismatched sample at (${expectedCrewLeft}, ${expectedCrewTop}) for alpha=${alpha}`).toBeDefined();

      for (const drone of sample.drones) {
        const expectedLeft = drone.x + sample.screenShake.x;
        const expectedTop = drone.y + sample.screenShake.y;
        const matched = draws.some((d) => expectedLeft >= d.leftX && expectedLeft <= d.leftX + d.dw && expectedTop >= d.topY && expectedTop <= d.topY + d.dh);
        expect(matched, `missing drone draw around (${expectedLeft}, ${expectedTop}) for alpha=${alpha}`).toBe(true);
      }
    }

    // Fast actors (>= 4 native px per 60 Hz tick) advance strictly on every drawn 1x quarter-tick frame.
    for (let i = 1; i < alphas.length; i += 1) {
      expect(drawnProjXs[i]!).toBeGreaterThan(drawnProjXs[i - 1]!);
      expect(drawnBeamTipXs[i]!).toBeGreaterThan(drawnBeamTipXs[i - 1]!);
    }

    // Slower sub-pixel actors cross native 1x pixel boundaries mid-tick rather than freezing until the next 60 Hz tick.
    const staticShakeState = {
      ...state,
      prevScreenShake: { x: 0, y: 0 },
      screenShake: { x: 0, y: 0 },
      hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
      player: {
        ...state.player,
        crew: state.player.crew.map((c) =>
          c.id === walkerId ? { ...c, action: 'walking' as const, facing: 'e' as const, pos: { prevX: 140.2, prevY: 160, x: 140.8, y: 160 } } : c,
        ),
      },
    };
    const shiftPlayer = computeViewportShipShifts(HUD_LAYOUT, false).player;
    const crewDrawnXs = alphas.map((alpha) => {
      const { ctx, draws } = createRecordingCtx();
      renderGameFrame(ctx, staticShakeState, makeBaseUi(), alpha);
      const match = draws.find(
        (d) =>
          d.atlasId === crewSpec.atlas &&
          d.sw === crewSpec.frameWidth &&
          d.sh === crewSpec.frameHeight &&
          d.topY === 160 + shiftPlayer.y - crewSpec.anchorY &&
          Math.abs(d.leftX - (140 + shiftPlayer.x - crewSpec.anchorX)) <= 2,
      );
      expect(match).toBeDefined();
      return match!.leftX + crewSpec.anchorX - shiftPlayer.x;
    });
    expect(crewDrawnXs).toEqual([140, 140, 141, 141]);
  });
});

describe('Wave 3B — Pixel-Stepped Visual Honey Invariants', () => {
  afterEach(() => {
    resetHoneyVfxCache();
    resetAtlases();
  });

  it('produces strictly integer 1x fillRects and preserves sprites across combat, interior hazards, telegraphs, and flagship phases', async () => {
    expect([bayer2x2(0, 0), bayer2x2(1, 0), bayer2x2(0, 1), bayer2x2(1, 1)]).toEqual([0, 2, 3, 1]);

    const manifest = await loadTestManifest();
    const fakeImages = new Map<string, AtlasImageLike & { readonly atlasId: string }>(
      Object.entries(manifest.atlases).map(([id, meta]) => [
        id,
        { atlasId: id, width: meta.width, height: meta.height, naturalWidth: meta.width, naturalHeight: meta.height },
      ]),
    );
    registerManifestSprites(manifest, fakeImages);

    const assertIntegerFrame = (label: string, state: ReturnType<typeof createInitialSimState>, alpha = 0.5) => {
      const { ctx, draws, rects } = createRecordingCtx();
      renderGameFrame(ctx, state, makeBaseUi(), alpha);
      expect(draws.length, `${label}: expected sprite blits`).toBeGreaterThan(0);
      expect(rects.length, `${label}: expected pixel rects`).toBeGreaterThan(0);
      for (const d of draws) {
        expect(d.smoothing, `${label}: smoothing must stay false`).toBe(false);
        expect(Number.isInteger(d.leftX) && Number.isInteger(d.topY), `${label}: fractional drawImage`).toBe(true);
      }
      for (const r of rects) {
        expect(
          Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w) && Number.isInteger(r.h),
          `${label}: fractional fillRect (${r.x}, ${r.y}, ${r.w}, ${r.h})`,
        ).toBe(true);
      }
      return { draws, rects };
    };

    // 1. Mid-volley shields collapse + beam + muzzle recoil + Volley-Sync rail + explosion + outlined text
    let volley = createInitialSimState(424242, 'standard', 'vanguard_a', 'combat');
    volley = stepSim(
      volley,
      [
        { type: 'debug_max_ship' },
        { type: 'toggle_weapon_volley_sync', slotIndex: 0, group: 1 },
        { type: 'toggle_weapon_volley_sync', slotIndex: 1, group: 1 },
        { type: 'toggle_weapon_autofire', slotIndex: 0 },
        { type: 'debug_instant_charge' },
      ],
      false,
    ).state;
    const e = volley.enemy!;
    volley = {
      ...volley,
      tick: 30,
      player: {
        ...volley.player,
        weapons: volley.player.weapons.map((w, i) => (i === 0 ? { ...w, recoilFrame: 11, readyLight: 'firing' as const } : w)),
      },
      enemy: { ...e, shieldBubbles: 0 },
      beams: [
        {
          id: 77,
          sourceSide: 'player',
          targetSide: 'enemy',
          startPoint: { x: e.originX + 10, y: e.originY + 24 },
          endPoint: { x: e.originX + 60, y: e.originY + 52 },
          progress: 0.7,
          hullDamage: 2,
          shieldPierce: 0,
          crewDamageHp: 30,
          fireChancePct: 0,
          emptyRoomDoubleHull: false,
          struckRoomIds: [0],
        },
      ],
      effects: [
        { id: 1, kind: 'shield_ripple', x: e.originX - 4, y: e.originY + 36, vy: 0, flipX: true, text: '', color: '#49c6f2', ageSec: 0.1, durationSec: 0.34 },
        { id: 2, kind: 'explosion', x: e.originX + 20, y: e.originY + 36, vy: 0, flipX: false, text: '', color: '#f2742c', ageSec: 0.12, durationSec: 0.36 },
        { id: 3, kind: 'ion_spark', x: e.originX + 34, y: e.originY + 36, vy: 0, flipX: false, text: '', color: '#5aa9ff', ageSec: 0.12, durationSec: 0.45 },
        { id: 4, kind: 'text', x: e.originX + 20, y: e.originY + 20, vy: -12, flipX: false, text: '-2', color: '#ff4f4f', ageSec: 0.1, durationSec: 0.9 },
      ],
    };
    const volleyFrame = assertIntegerFrame('combat-volley', volley);
    // Outlined text emits `#000000` ink framing rects and Volley-Sync emits `#b47aff` or `#f2e0ff`/`#c994ff` rail rects
    expect(volleyFrame.rects.some((r) => r.fillStyle === '#b47aff' || r.fillStyle === '#c994ff' || r.fillStyle === '#f2e0ff')).toBe(true);

    // Lingering beam scorch emits charred `#241312` trail pixels on subsequent tick after beam despawns
    const afterBeam = { ...volley, tick: 42, beams: [], effects: [] };
    const lingerFrame = assertIntegerFrame('beam-linger', afterBeam, 1);
    expect(lingerFrame.rects.some((r) => r.fillStyle === '#241312')).toBe(true);

    // Tick regression clears cached beam scorches deterministically
    const rewoundFrame = assertIntegerFrame('beam-rewound', { ...afterBeam, tick: 5 }, 1);
    expect(rewoundFrame.rects.some((r) => r.fillStyle === '#241312')).toBe(false);

    // 2. Vented interior + fire bounce + breach streaks + locked doors
    let hazards = createInitialSimState(202602, 'standard', 'vanguard_a', 'combat');
    hazards = stepSim(
      hazards,
      [
        { type: 'debug_grant_all_systems' },
        { type: 'debug_trigger_hack_test' },
        { type: 'debug_trigger_lockdown' },
        { type: 'debug', action: { type: 'ignite_room', side: 'player', roomId: 11 } },
        { type: 'debug', action: { type: 'breach_room', side: 'player', roomId: 12 } },
        { type: 'set_all_doors', open: true, includeAirlocks: true },
        { type: 'debug', action: { type: 'step_ticks', count: 160 } },
      ],
      false,
    ).state;
    assertIntegerFrame('interior-hazards', hazards, 1);

    // 3. Solar Flare & Pulsar telegraphs
    const flare = stepSim(
      createInitialSimState(303, 'standard', 'vanguard_a', 'combat'),
      [{ type: 'debug_trigger_hazard', hazard: 'solar_flare', primed: true }, { type: 'debug', action: { type: 'step_ticks', count: 40 } }],
      false,
    ).state;
    assertIntegerFrame('solar-flare', flare, 1);

    const pulsar = stepSim(
      createInitialSimState(707, 'standard', 'vanguard_a', 'combat'),
      [{ type: 'debug_trigger_hazard', hazard: 'pulsar', primed: true }, { type: 'debug', action: { type: 'step_ticks', count: 40 } }],
      false,
    ).state;
    assertIntegerFrame('pulsar', pulsar, 1);

    // 4. Flagship Phase 2 surge & Phase 3 gold/cyan Super-Shield lattice
    const p2 = stepSim(
      createInitialSimState(404, 'standard', 'vanguard_a', 'combat'),
      [{ type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' }],
      false,
    ).state;
    assertIntegerFrame('boss-p2-surge', p2, 1);

    const p3 = stepSim(
      createInitialSimState(505, 'standard', 'vanguard_a', 'combat'),
      [{ type: 'debug_trigger_boss_surge', phase: 3, surgeKind: 'laser_volley' }],
      false,
    ).state;
    const p3Frame = assertIntegerFrame('boss-p3-supershield', p3, 1);
    expect(p3Frame.rects.some((r) => r.fillStyle === '#ffe066' || r.fillStyle === '#ffd84d')).toBe(true);

    // 5. Hangar preview
    assertIntegerFrame('hangar', createInitialSimState(1337, 'standard', 'vanguard_a', 'hangar'), 1);
  });
});

describe('Wave 4 — HUD Audio Controls & F9 Audio Triggers', () => {
  afterEach(() => {
    resetAtlases();
  });

  it('tucks the Music/SFX chips inside the scrap panel without touching the scrap readout, and inside the hangar header', () => {
    const scrap = HUD_LAYOUT.topSections.scrapPanel;
    const chips = getAudioControlChips('combat');
    expect(chips.map((c) => c.channel)).toEqual(['music', 'sfx']);
    for (const c of chips) {
      expect(c.rect.x).toBeGreaterThan(scrap.x + 37); // right edge of the 4-digit scrap counter
      expect(c.rect.x + c.rect.w).toBeLessThanOrEqual(scrap.x + scrap.w - 2);
      expect(c.rect.y).toBeGreaterThanOrEqual(scrap.y + 2);
      expect(c.rect.y + c.rect.h).toBeLessThanOrEqual(scrap.y + scrap.h - 2);
    }
    expect(chips[0]!.rect.y + chips[0]!.rect.h).toBeLessThanOrEqual(chips[1]!.rect.y);

    const header = getHangarScreenLayout().headerBar;
    for (const c of getAudioControlChips('hangar')) {
      expect(c.rect.y).toBeGreaterThanOrEqual(header.y + 2);
      expect(c.rect.y + c.rect.h).toBeLessThanOrEqual(header.y + header.h - 2);
    }
  });

  it('resolves every chip pixel to a mute toggle or a volume level 1..5', () => {
    for (const mode of ['combat', 'hangar', 'store'] as const) {
      for (const chip of getAudioControlChips(mode)) {
        const seen = new Set<string>();
        for (let x = chip.rect.x; x < chip.rect.x + chip.rect.w; x += 1) {
          const hit = hitTestAudioControl(mode, x, chip.rect.y + 5);
          expect(hit?.channel).toBe(chip.channel);
          seen.add(hit!.level === null ? 'mute' : String(hit!.level));
        }
        expect([...seen]).toEqual(['mute', '1', '2', '3', '4', '5']);
      }
    }
    expect(hitTestAudioControl('combat', 320, 180)).toBeNull();
  });

  it('reads the default music volume out as 10% on the chip tooltip, in every screen that shows the chip', () => {
    const opts = {
      pointerInside: true,
      helpOpen: false,
      hoveredDoorId: null,
      hoveredPlayerRoomId: null,
      hoveredEnemyRoomId: null,
      draggingCrew: false,
      jumpActive: false,
    };
    for (const mode of ['title', 'hangar', 'combat'] as const) {
      const state = createInitialSimState(7, 'standard', 'vanguard_a', mode);
      const [music, sfx] = getAudioControlChips(mode);
      const badge = (r: { readonly x: number; readonly y: number }, audio = makeBaseUi().audio) =>
        resolveHoverTooltip(state, r.x + 2, r.y + 2, audio, opts)?.badge;
      expect(badge(music!.rect)).toBe('10%');
      expect(badge(sfx!.rect)).toBe('60%');
      expect(badge(music!.rect, { ...makeBaseUi().audio, musicMuted: true })).toBe('MUTED');
    }
  });

  it('gives the F9 drawer six audio triggers that overlap no other control', () => {
    const drawer = getPlaytestDrawerLayout();
    expect(drawer.audioButtons.map((b) => b.id)).toEqual([
      'audio_music',
      'audio_sfx',
      'audio_scene',
      'audio_mood',
      'audio_next_sfx',
      'audio_hazard',
    ]);
    for (const a of drawer.audioButtons) {
      expect(drawer.buttons).toContainEqual(a);
      expect(a.rect.y + a.rect.h).toBeLessThanOrEqual(drawer.panel.y + drawer.panel.h - 11); // above the close hint
    }
    for (const a of drawer.buttons) {
      for (const b of drawer.buttons) {
        if (a.id === b.id) continue;
        const overlaps =
          a.rect.x < b.rect.x + b.rect.w && b.rect.x < a.rect.x + a.rect.w && a.rect.y < b.rect.y + b.rect.h && b.rect.y < a.rect.y + a.rect.h;
        expect(overlaps, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('draws the chips in hangar and combat, and shows a mute visibly', () => {
    for (const mode of ['hangar', 'combat'] as const) {
      const state = createInitialSimState(7, 'standard', 'vanguard_a', mode);
      const ui = makeBaseUi();
      const chipRects = (u: RenderUiOverlayState): string[] => {
        const rec = createRecordingCtx();
        renderGameFrame(rec.ctx, state, u, 1);
        const r = getAudioControlChips(mode)[0]!.rect;
        return rec.rects
          .filter((q) => q.x >= r.x && q.x + q.w <= r.x + r.w && q.y >= r.y && q.y + q.h <= r.y + r.h)
          .map((q) => `${q.x},${q.y},${q.w},${q.h},${q.fillStyle}`);
      };
      const on = chipRects(ui);
      const muted = chipRects({ ...ui, audio: { ...ui.audio, musicMuted: true } });
      expect(on.length).toBeGreaterThan(8);
      expect(muted).not.toEqual(on);
    }
  });

  it('exposes both Store P1 system offers inside panel bounds with zero weapon-card overlap (Wraith A Shields + second system)', () => {
    let s = createInitialSimState(202601, 'standard', 'wraith_a', 'combat', true);
    s = stepSim(s, [{ type: 'open_sector_map' }, { type: 'jump_to_beacon', beaconId: 's0_b1' }], false).state;
    expect(s.mode).toBe('store');
    expect(s.store?.systems).toHaveLength(2);
    expect(s.store?.systems[0]?.systemId).toBe('shields');

    const layout = getStoreModalLayout(s);
    expect(layout.systems).toHaveLength(2);
    const p = layout.panel;
    const allCenter = [...layout.weapons, ...layout.systems];
    for (const entry of allCenter) {
      expect(entry.rect.x).toBeGreaterThanOrEqual(p.x + 2);
      expect(entry.rect.x + entry.rect.w).toBeLessThanOrEqual(p.x + p.w - 2);
      expect(entry.rect.y).toBeGreaterThanOrEqual(p.y + 40);
      expect(entry.rect.y + entry.rect.h).toBeLessThanOrEqual(p.y + p.h - 4);
    }
    for (let i = 0; i < allCenter.length - 1; i += 1) {
      const a = allCenter[i]!.rect;
      const b = allCenter[i + 1]!.rect;
      expect(a.y + a.h).toBeLessThan(b.y);
    }
    // Render Store P1 cleanly without throwing
    const rec = createRecordingCtx();
    renderGameFrame(rec.ctx, s, makeBaseUi(), 1);
    expect(rec.rects.length).toBeGreaterThan(20);
  });

  it('clamps long Flagship Phase 3 status banners left of enemyHeader so they never overlap the boss hull bar', () => {
    let s = createInitialSimState(310000, 'standard', 'vanguard_a', 'combat', false);
    s = stepSim(
      s,
      [
        { type: 'debug_grant_all_systems' },
        { type: 'debug_warp_sector8_citadel' },
        { type: 'debug_trigger_boss_surge', phase: 3, surgeKind: 'super_shield' },
      ],
      false,
    ).state;
    // Set an extra-long top-aligned boss status banner with active chips (y=55, directly alongside enemyHeader at x=378).
    s = {
      ...s,
      flagship: {
        ...s.flagship,
        activeSurgeTimerSec: 0,
        surgeWarningRatio: 0,
        pendingSurgeKind: 'none',
      },
      statusBanner:
        'BOSS PHASE 3/3: SOVEREIGN DREADNOUGHT - CORE POD // SUPER-SHIELD ACTIVE + LASER SURGE + MIND CONTROL',
      statusBannerTimerSec: 5,
    };

    for (const layout of [WIDE_HUD_LAYOUT, CLASSIC_HUD_LAYOUT]) {
      const rec = createRecordingCtx();
      renderGameFrame(rec.ctx, s, { ...makeBaseUi(), layout }, 1);
      const bossEnemyHeader = layout.combatModes.boss.enemyHeader;
      const expectedBannerX = layout.combatField.x + 5;
      const bannerBackplates = rec.rects.filter(
        (r) => r.x === expectedBannerX && r.y === 56 && r.h === 9 && r.fillStyle === '#18202c',
      );
      expect(bannerBackplates).toHaveLength(1);
      expect(bannerBackplates[0]!.x + bannerBackplates[0]!.w).toBeLessThanOrEqual(bossEnemyHeader.x - 4);
    }
  });

  it('hides the Phase 3 SUPER-SHD bar while Phase 2 is breaking up even after flagship state pre-stages Phase 3 maxOvershieldHp', () => {
    let s = createInitialSimState(310001, 'standard', 'vanguard_a', 'combat', false);
    s = stepSim(
      s,
      [
        { type: 'debug_warp_sector8_citadel' },
        { type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } },
      ],
      false,
    ).state;
    s = { ...s, enemy: { ...s.enemy!, hull: 0 } };
    s = stepSim(s, [], true).state;

    // Phase 2 is defeated and flagship.maxOvershieldHp is now pre-staged to 12 for upcoming Phase 3,
    // while state.enemy is still the Phase 2 hull behind the victory modal.
    expect(s.enemy?.blueprintId).toBe('flagship_phase_2');
    expect(s.flagship.maxOvershieldHp).toBe(12);

    const recP2 = createRecordingCtx();
    renderGameFrame(recP2.ctx, s, makeBaseUi(), 1);
    const bossPane = HUD_LAYOUT.combatModes.boss.enemyPane;
    const p2SuperBarBoxes = recP2.rects.filter(
      (r) => r.y === bossPane.y + 4 && r.w === 7 && r.h === 6 && r.fillStyle === '#000000',
    );
    expect(p2SuperBarBoxes).toHaveLength(0);

    // Phase 3 itself MUST still render all 12 SUPER-SHD bar pips cleanly.
    const p3 = stepSim(
      s,
      [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 3 } }],
      false,
    ).state;
    const recP3 = createRecordingCtx();
    renderGameFrame(recP3.ctx, p3, makeBaseUi(), 1);
    const p3SuperBarBoxes = recP3.rects.filter(
      (r) => r.y === bossPane.y + 4 && r.w === 7 && r.h === 6 && r.fillStyle === '#000000',
    );
    expect(p3SuperBarBoxes).toHaveLength(12);
  });

  it('renders strict 1:1 backdrop centered at (64,36) in 768x432, keeps Settings modal non-overlapping, and hides perf badge by default', async () => {
    const manifest = await loadTestManifest();
    const fakeImages = new Map<string, AtlasImageLike & { readonly atlasId: string }>(
      Object.entries(manifest.atlases).map(([id, meta]) => [
        id,
        { atlasId: id, width: meta.width, height: meta.height, naturalWidth: meta.width, naturalHeight: meta.height },
      ]),
    );
    registerManifestSprites(manifest, fakeImages);

    try {
      // 1. Strict 1:1 backdrop blit at (64, 36) in Wide 768x432 (zero blur-stretch!)
      const titleState = createInitialSimState(777, 'standard', 'vanguard_a', 'title');
      const recWide = createRecordingCtx();
      renderGameFrame(recWide.ctx, titleState, { ...makeBaseUi(), layout: WIDE_HUD_LAYOUT }, 1);
      const wideBg = recWide.draws.find((d) => d.sw === 640 && d.sh === 360);
      expect(wideBg).toBeDefined();
      expect(wideBg!.dw).toBe(640);
      expect(wideBg!.dh).toBe(360);
      expect(wideBg!.leftX).toBe(64);
      expect(wideBg!.topY).toBe(36);
      // Every single sprite draw in Wide mode keeps strict integer 1:1 scale (dw === sw && dh === sh or exact integer multiple)
      for (const d of recWide.draws) {
        expect(Number.isInteger(d.dw) && Number.isInteger(d.dh)).toBe(true);
        expect(d.dw % d.sw).toBe(0);
        expect(d.dh % d.sh).toBe(0);
      }

      // 2. Perf corner badge is hidden when showPerfBadge=false and drawn when showPerfBadge=true
      const recBadgeOff = createRecordingCtx();
      renderGameFrame(
        recBadgeOff.ctx,
        titleState,
        { ...makeBaseUi(), layout: WIDE_HUD_LAYOUT, video: { viewportPreset: 'wide', scaleMode: 'fit', showPerfBadge: false } },
        1,
      );
      const badgeBoxOff = recBadgeOff.rects.filter(
        (r) => r.y === WIDE_HUD_LAYOUT.viewport.h - 14 && r.h === 9 && r.fillStyle === 'rgba(16, 22, 34, 0.88)',
      );
      expect(badgeBoxOff).toHaveLength(0);

      const recBadgeOn = createRecordingCtx();
      renderGameFrame(
        recBadgeOn.ctx,
        titleState,
        { ...makeBaseUi(), layout: WIDE_HUD_LAYOUT, video: { viewportPreset: 'wide', scaleMode: 'fit', showPerfBadge: true }, scaleLabel: 'FIT' },
        1,
      );
      const badgeBoxOn = recBadgeOn.rects.filter(
        (r) => r.y === WIDE_HUD_LAYOUT.viewport.h - 14 && r.h === 9 && r.fillStyle === 'rgba(16, 22, 34, 0.88)',
      );
      expect(badgeBoxOn).toHaveLength(1);

      // 3. Settings modal, Title buttons, Hangar extras, and Top Bar [O]OPT buttons fit with zero overlap in both presets
      for (const layout of [WIDE_HUD_LAYOUT, CLASSIC_HUD_LAYOUT]) {
        const sLayout = getSettingsModalLayout(layout);
        expect(sLayout.panel.x).toBeGreaterThanOrEqual(0);
        expect(sLayout.panel.y).toBeGreaterThanOrEqual(0);
        expect(sLayout.panel.x + sLayout.panel.w).toBeLessThanOrEqual(layout.viewport.w);
        expect(sLayout.panel.y + sLayout.panel.h).toBeLessThanOrEqual(layout.viewport.h);
        expect(sLayout.viewportWideButton.x + sLayout.viewportWideButton.w).toBeLessThan(sLayout.viewportClassicButton.x);
        expect(sLayout.scaleFitButton.x + sLayout.scaleFitButton.w).toBeLessThan(sLayout.scaleIntegerButton.x);
        expect(sLayout.perfBadgeOffButton.x + sLayout.perfBadgeOffButton.w).toBeLessThan(sLayout.perfBadgeOnButton.x);
        expect(sLayout.autoPauseButton.y + sLayout.autoPauseButton.h).toBeLessThanOrEqual(sLayout.panel.y + sLayout.panel.h - 4);

        const tLayout = getTitleScreenLayout(layout);
        expect(tLayout.tutorialToggleButton.y + tLayout.tutorialToggleButton.h).toBeLessThan(tLayout.settingsButton.y);
        expect(tLayout.settingsButton.y + tLayout.settingsButton.h).toBeLessThan(tLayout.controlsButton.y);

        const shipBtn = getTopBarShipButtonRect(layout);
        const helpBtn = getTopBarHelpButtonRect(layout);
        const optBtn = getTopBarSettingsButtonRect(layout);
        expect(shipBtn.x + shipBtn.w).toBeLessThan(helpBtn.x);
        expect(helpBtn.x + helpBtn.w).toBeLessThan(optBtn.x);
        expect(optBtn.x + optBtn.w).toBeLessThan(layout.topSections.hullPanel.x + layout.topSections.hullPanel.w - 28);

        const hExtras = getHangarHeaderExtras(layout);
        expect(hExtras.helpButton.x + hExtras.helpButton.w).toBeLessThan(hExtras.settingsButton.x);

        // Rendering the open Settings modal emits crisp integer rects only
        const recSettings = createRecordingCtx();
        renderGameFrame(recSettings.ctx, titleState, { ...makeBaseUi(), layout, settingsOpen: true }, 1);
        expect(recSettings.rects.length).toBeGreaterThan(50);
        for (const r of recSettings.rects) {
          expect(Number.isInteger(r.x) && Number.isInteger(r.y) && Number.isInteger(r.w) && Number.isInteger(r.h)).toBe(true);
        }
      }
    } finally {
      resetAtlases();
    }
  });
});
