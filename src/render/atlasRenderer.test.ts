import { describe, expect, it } from 'vitest';
import { DISPLAY_CONTRACT, HUD_LAYOUT, SPECIES_IDS } from '../contracts';
import { createInitialSimState, stepSim } from '../sim';
import {
  computeCalloutAlphas,
  computeClampedCalloutRect,
  getHullMatteProfileKeys,
  interpolateAngleRad,
  sampleInterpolatedRenderState,
} from './atlasRenderer';
import {
  getActiveSystemColumnRects,
  getFpsCapChipRect,
  getHangarScreenLayout,
  getPlaytestDrawerLayout,
  getSpeedChipRects,
} from './hitTest';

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
