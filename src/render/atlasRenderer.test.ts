import { describe, expect, it } from 'vitest';
import { DISPLAY_CONTRACT, HUD_LAYOUT, SPECIES_IDS } from '../contracts';
import { createInitialSimState, stepSim } from '../sim';
import { getHullMatteProfileKeys } from './atlasRenderer';
import {
  getActiveSystemColumnRects,
  getHangarScreenLayout,
  getPlaytestDrawerLayout,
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
  });
});
