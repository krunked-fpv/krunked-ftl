import { describe, expect, it } from 'vitest';
import {
  BOARDING_INVARIANTS,
  CLASSIC_HUD_LAYOUT,
  CONSUMABLE_PRICES,
  CORE_WEAPON_ARCHETYPES,
  CREW_SKILL_XP_THRESHOLDS,
  DEFAULT_VIEWPORT_PRESET,
  DISPLAY_CONTRACT,
  ENGINE_DODGE_PCT_BY_POWER,
  FLAGSHIP_SPEC,
  HIT_RESOLUTION_INVARIANTS,
  HUD_LAYOUT,
  MAX_GRID_SPANS,
  POWER_JUGGLING_INVARIANTS,
  REACTOR_SPEC,
  SECTOR_ECONOMY_SPEC,
  SIM_CLOCK,
  SPECIES_IDS,
  SPECIES_SPECS,
  SYSTEM_IDS,
  SYSTEM_PARITY_TABLE,
  VANGUARD_A_BLUEPRINT,
  VIEWPORT_PRESETS,
  WIDE_HUD_LAYOUT,
  computeDisplayScale,
  computeHudLayout,
  computeIntegerScale,
  computeViewportShipShifts,
  getHudLayoutForPreset,
  interpolateCoord,
  isAllowedViewport,
  matchBlueOption,
  type BlueOptionQuerySubject,
  type PixelRect,
} from './index';
import { CREW_SHEET_LAYOUT, SPRITE_SLOTS, SPRITE_SLOT_MAP, WEAPON_SPRITE_SLOTS } from './spriteSlots';

function rectsOverlap(a: PixelRect, b: PixelRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function rectInside(inner: PixelRect, outer: PixelRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

describe('Display & Native 1x Pixel Invariants', () => {
  it('locks logical FBO to legal 1x presets (768x432 default, 640x360 classic), hiScale=1, and rejects 1280x720', () => {
    expect(DEFAULT_VIEWPORT_PRESET).toBe('wide');
    expect(DISPLAY_CONTRACT.logicalWidth).toBe(768);
    expect(DISPLAY_CONTRACT.logicalHeight).toBe(432);
    expect(DISPLAY_CONTRACT.classicWidth).toBe(640);
    expect(DISPLAY_CONTRACT.classicHeight).toBe(360);
    expect(DISPLAY_CONTRACT.backdropWidth).toBe(640);
    expect(DISPLAY_CONTRACT.backdropHeight).toBe(360);
    expect(DISPLAY_CONTRACT.hiScale).toBe(1);
    expect(DISPLAY_CONTRACT.imageSmoothingEnabled).toBe(false);
    expect(DISPLAY_CONTRACT.allowFractionalSpriteScale).toBe(false);
    expect(DISPLAY_CONTRACT.allowSvgWorldOrMap).toBe(false);
    expect(DISPLAY_CONTRACT.deckTilePx).toBe(24);
    expect(DISPLAY_CONTRACT.crewSlotPx).toEqual({ width: 20, height: 24 });
    expect(DISPLAY_CONTRACT.hudOutlinePx).toBe(2);

    // Strictly allows 768x432 and 640x360; strictly rejects 1280x720 or arbitrary sizes
    expect(isAllowedViewport(768, 432)).toBe(true);
    expect(isAllowedViewport(640, 360)).toBe(true);
    expect(isAllowedViewport(1280, 720)).toBe(false);
    expect(isAllowedViewport(1920, 1080)).toBe(false);
    expect(isAllowedViewport(800, 450)).toBe(false);
    expect(VIEWPORT_PRESETS.wide).toMatchObject({ logicalWidth: 768, logicalHeight: 432 });
    expect(VIEWPORT_PRESETS.classic).toMatchObject({ logicalWidth: 640, logicalHeight: 360 });
  });

  it('computes clamped integer display scale in 1x..6x and pixel-sharp 16:9 fit scale for both presets', () => {
    // Classic 640x360 integer ladder
    expect(computeIntegerScale(320, 180, 640, 360)).toEqual({ scale: 1, cssWidth: 640, cssHeight: 360 });
    expect(computeIntegerScale(1279, 719, 640, 360)).toEqual({ scale: 1, cssWidth: 640, cssHeight: 360 });
    expect(computeIntegerScale(1280, 720, 640, 360)).toEqual({ scale: 2, cssWidth: 1280, cssHeight: 720 });
    expect(computeIntegerScale(1920, 1080, 640, 360)).toEqual({ scale: 3, cssWidth: 1920, cssHeight: 1080 });
    expect(computeIntegerScale(2560, 1440, 640, 360)).toEqual({ scale: 4, cssWidth: 2560, cssHeight: 1440 });
    expect(computeIntegerScale(5120, 2880, 640, 360)).toEqual({ scale: 6, cssWidth: 3840, cssHeight: 2160 });

    // Wide 768x432 default integer ladder
    expect(computeIntegerScale(768, 432)).toEqual({ scale: 1, cssWidth: 768, cssHeight: 432 });
    expect(computeIntegerScale(1280, 720)).toEqual({ scale: 1, cssWidth: 768, cssHeight: 432 });
    expect(computeIntegerScale(1536, 864)).toEqual({ scale: 2, cssWidth: 1536, cssHeight: 864 });
    expect(computeIntegerScale(2304, 1296)).toEqual({ scale: 3, cssWidth: 2304, cssHeight: 1296 });

    // Pixel-sharp fit mode fills 16:9 cleanly without trapping the player in a 1x box
    const fit1280 = computeDisplayScale(1280, 720, 768, 432, 'fit');
    expect(fit1280.mode).toBe('fit');
    expect(fit1280.cssWidth).toBe(1280);
    expect(fit1280.cssHeight).toBe(720);

    const int1280 = computeDisplayScale(1280, 720, 768, 432, 'integer');
    expect(int1280).toEqual({ mode: 'integer', scale: 1, cssWidth: 768, cssHeight: 432, label: '1X' });
  });

  it('partitions both 768x432 Wide and 640x360 Classic HUD layouts cleanly with integer coords and zero overlaps', () => {
    const layouts = [
      computeHudLayout(768, 432),
      computeHudLayout(640, 360),
      getHudLayoutForPreset('wide'),
      getHudLayoutForPreset('classic'),
      WIDE_HUD_LAYOUT,
      CLASSIC_HUD_LAYOUT,
    ];
    for (const layout of layouts) {
      const groups: readonly (readonly [PixelRect, readonly PixelRect[]])[] = [
        [layout.viewport, [layout.topBar, layout.crewRail, layout.combatField, layout.bottomBar]],
        [layout.topBar, Object.values(layout.topSections)],
        [layout.bottomBar, Object.values(layout.bottomSections)],
        [
          layout.combatField,
          [
            layout.combatModes.standard.playerPane,
            layout.combatModes.standard.transitGutter,
            layout.combatModes.standard.enemyHeader,
            layout.combatModes.standard.enemyPane,
          ],
        ],
        [
          layout.combatField,
          [
            layout.combatModes.boss.playerPane,
            layout.combatModes.boss.transitGutter,
            layout.combatModes.boss.enemyHeader,
            layout.combatModes.boss.enemyPane,
          ],
        ],
      ];

      for (const [parent, children] of groups) {
        for (let i = 0; i < children.length; i += 1) {
          const a = children[i]!;
          expect(Number.isInteger(a.x) && Number.isInteger(a.y) && Number.isInteger(a.w) && Number.isInteger(a.h)).toBe(true);
          expect(rectInside(a, parent)).toBe(true);
          for (let j = i + 1; j < children.length; j += 1) {
            expect(rectsOverlap(a, children[j]!)).toBe(false);
          }
        }
      }

      const m = layout.crewSlotMetrics;
      const lastBottom = m.startY + (m.maxVisible - 1) * (m.h + m.gapY) + m.h;
      expect(lastBottom).toBeLessThanOrEqual(layout.crewRail.y + layout.crewRail.h);

      const stdShift = computeViewportShipShifts(layout, false);
      const bossShift = computeViewportShipShifts(layout, true);
      expect(Number.isInteger(stdShift.player.x) && Number.isInteger(stdShift.player.y)).toBe(true);
      expect(Number.isInteger(stdShift.enemy.x) && Number.isInteger(stdShift.enemy.y)).toBe(true);
      expect(Number.isInteger(bossShift.player.x) && Number.isInteger(bossShift.player.y)).toBe(true);
      expect(Number.isInteger(bossShift.enemy.x) && Number.isInteger(bossShift.enemy.y)).toBe(true);
    }

    // Classic shifts are strictly zero (canonical sim coordinates)
    expect(computeViewportShipShifts(CLASSIC_HUD_LAYOUT, false)).toEqual({
      player: { x: 0, y: 0 },
      enemy: { x: 0, y: 0 },
      mapOffset: { x: 0, y: 0 },
    });
    expect(computeViewportShipShifts(CLASSIC_HUD_LAYOUT, true)).toEqual({
      player: { x: 0, y: 0 },
      enemy: { x: 0, y: 0 },
      mapOffset: { x: 0, y: 0 },
    });
  });

  it('fits max player, enemy, and flagship room grids at native 24x24 without downscaling in both presets', () => {
    const t = DISPLAY_CONTRACT.deckTilePx;
    for (const layout of [WIDE_HUD_LAYOUT, CLASSIC_HUD_LAYOUT]) {
      const std = layout.combatModes.standard;
      const boss = layout.combatModes.boss;

      expect(MAX_GRID_SPANS.player.cols * t).toBeLessThanOrEqual(std.playerPane.w);
      expect(MAX_GRID_SPANS.player.rows * t).toBeLessThanOrEqual(std.playerPane.h);
      expect(MAX_GRID_SPANS.player.cols * t).toBeLessThanOrEqual(boss.playerPane.w);
      expect(MAX_GRID_SPANS.player.rows * t).toBeLessThanOrEqual(boss.playerPane.h);
      expect(MAX_GRID_SPANS.enemy.cols * t).toBeLessThanOrEqual(std.enemyPane.w);
      expect(MAX_GRID_SPANS.enemy.rows * t).toBeLessThanOrEqual(std.enemyPane.h);
      expect(MAX_GRID_SPANS.boss.cols * t).toBeLessThanOrEqual(boss.enemyPane.w);
      expect(MAX_GRID_SPANS.boss.rows * t).toBeLessThanOrEqual(boss.enemyPane.h);
    }
  });
});

describe('Simulation Clock & Tactical Invariants', () => {
  it('locks fixed 60 Hz clock and clamps coordinate interpolation', () => {
    expect(SIM_CLOCK.tickHz).toBe(60);
    expect(SIM_CLOCK.fixedDtSec).toBeCloseTo(1 / 60, 10);
    expect(SIM_CLOCK.allowedSpeeds).toEqual([0, 0.5, 1, 2]);
    expect(SIM_CLOCK.allowedFpsCaps).toEqual([30, 60, 90, 120, 'uncapped']);
    expect(interpolateCoord(100, 140, 0.25)).toBe(110);
    expect(interpolateCoord(100, 140, -1)).toBe(100);
    expect(interpolateCoord(100, 140, 2)).toBe(140);
  });

  it('preserves required hit-resolution, power-juggling, and boarding invariants', () => {
    expect(HIT_RESOLUTION_INVARIANTS.evaluateDodgeAtLaunch).toBe(false);
    expect(HIT_RESOLUTION_INVARIANTS.evaluateUnshieldedAtHitPlaneX).toBe(true);
    expect(HIT_RESOLUTION_INVARIANTS.beamsNeverMiss).toBe(true);
    expect(HIT_RESOLUTION_INVARIANTS.ionChecksDodgeWhenShieldsDown).toBe(true);
    expect(HIT_RESOLUTION_INVARIANTS.pulsarChecksDodgeWhenShieldsDown).toBe(true);
    expect(HIT_RESOLUTION_INVARIANTS.solarFlareMitigatedByShieldBubbles).toBe(true);
    expect(POWER_JUGGLING_INVARIANTS.instantTransferSec).toBe(0);
    expect(POWER_JUGGLING_INVARIANTS.oxygenSuffocationFloorPct).toBe(5);
    expect(POWER_JUGGLING_INVARIANTS.batteryCanFeedCooldownLocks).toBe(true);
    expect(BOARDING_INVARIANTS.canTeleportWhileWalking).toBe(true);
    expect(BOARDING_INVARIANTS.mindControlCounterPlayEnabled).toBe(true);
  });
});

describe('Oracle-Extracted Balance & Progression Parity Tables', () => {
  it('matches extracted upgrade tier curves for all 16 systems and reactor bars', () => {
    expect(SYSTEM_IDS).toHaveLength(16);
    for (const id of SYSTEM_IDS) {
      const spec = SYSTEM_PARITY_TABLE[id];
      expect(spec.stepUpgradeCosts).toHaveLength(spec.maxPower - 1);
      for (const cost of spec.stepUpgradeCosts) {
        expect(cost).toBeGreaterThan(0);
      }
    }
    expect(SYSTEM_PARITY_TABLE.shields.stepUpgradeCosts).toEqual([100, 20, 30, 40, 60, 80, 100]);
    expect(SYSTEM_PARITY_TABLE.engines.stepUpgradeCosts).toEqual([10, 15, 30, 40, 60, 80, 120]);
    expect(SYSTEM_PARITY_TABLE.weapons.stepUpgradeCosts).toEqual([40, 25, 35, 50, 75, 90, 100]);
    expect(ENGINE_DODGE_PCT_BY_POWER).toEqual([0, 5, 10, 15, 20, 25, 28, 31, 35]);
    expect(REACTOR_SPEC.costForNextBar(8)).toBe(20);
    expect(REACTOR_SPEC.costForNextBar(10)).toBe(25);
    expect(REACTOR_SPEC.costForNextBar(15)).toBe(30);
    expect(REACTOR_SPEC.costForNextBar(24)).toBe(35);
    expect(REACTOR_SPEC.costForNextBar(25)).toBeNull();
    expect(CONSUMABLE_PRICES).toEqual({ fuel: 3, ordnance: 6, droneParts: 8, storeSellRatio: 0.5 });
    expect(SECTOR_ECONOMY_SPEC.hullRepairCostBySector).toHaveLength(8);
    expect(CREW_SKILL_XP_THRESHOLDS.weapons).toEqual([65, 130]);
  });

  it('defines 3 Sovereign Dreadnought phases with 62 total hull and AI fallback', () => {
    const totalHull = FLAGSHIP_SPEC.phases.reduce((sum, p) => sum + p.hull, 0);
    expect(totalHull).toBe(62);
    expect(FLAGSHIP_SPEC.phases.map((p) => p.activeBays.length)).toEqual([4, 3, 2]);
    expect(FLAGSHIP_SPEC.phases[2]?.overshieldHp).toBe(12);
    expect(FLAGSHIP_SPEC.aiAutoRepairWhenCrewZero.enabled).toBe(true);
  });

  it('evaluates blue-option matcher against unpowered installed gear, systems, and crew', () => {
    const subject: BlueOptionQuerySubject = {
      systemLevels: { medbay: 2, sensors: 2, piloting: 1 },
      livingCrewSpecies: ['terran', 'vexil'],
      mountedWeapons: [{ id: 'arc_disruptor_2', tags: ['ion'] }],
      equippedDrones: [{ id: 'd_repair', role: 'repair' }],
      installedAugmentIds: ['long_range_array'],
      resources: { scrap: 35, fuel: 10, ordnance: 4, droneParts: 1 },
    };
    expect(matchBlueOption({ kind: 'system_level', systemId: 'medbay', minLevel: 2 }, subject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'system_level', systemId: 'piloting', minLevel: 2 }, subject).eligible).toBe(false);
    expect(matchBlueOption({ kind: 'crew_species', species: 'vexil' }, subject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'crew_species', species: 'mycel' }, subject).eligible).toBe(false);
    expect(matchBlueOption({ kind: 'weapon_tag', tag: 'ion' }, subject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'drone_role', role: 'repair' }, subject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'augment_id', augmentId: 'long_range_array' }, subject).eligible).toBe(true);
    expect(matchBlueOption({ kind: 'min_resource', resource: 'scrap', amount: 40 }, subject).eligible).toBe(false);
  });
});

describe('Starter Hull Blueprint & Frozen 1x Sprite Slot Contracts', () => {
  it('validates Vanguard Mk.I deck topology has no overlapping tiles and is fully connected', () => {
    const bp = VANGUARD_A_BLUEPRINT;
    expect(bp.gridCols).toBeLessThanOrEqual(MAX_GRID_SPANS.player.cols);
    expect(bp.gridRows).toBeLessThanOrEqual(MAX_GRID_SPANS.player.rows);
    expect(bp.hardpoints).toHaveLength(bp.weaponSlots);
    expect(SPRITE_SLOT_MAP[bp.spriteSlotId]).toBeDefined();

    const occupied = new Set<string>();
    const roomIds = new Set<number>();
    for (const r of bp.rooms) {
      roomIds.add(r.id);
      expect(r.gridX).toBeGreaterThanOrEqual(0);
      expect(r.gridY).toBeGreaterThanOrEqual(0);
      expect(r.gridX + r.cols).toBeLessThanOrEqual(bp.gridCols);
      expect(r.gridY + r.rows).toBeLessThanOrEqual(bp.gridRows);
      for (let dy = 0; dy < r.rows; dy += 1) {
        for (let dx = 0; dx < r.cols; dx += 1) {
          const key = `${r.gridX + dx},${r.gridY + dy}`;
          expect(occupied.has(key)).toBe(false);
          occupied.add(key);
        }
      }
    }
    expect(occupied.size).toBe(44);

    // BFS connectivity across interior doors
    const adj = new Map<number, number[]>();
    for (const id of roomIds) adj.set(id, []);
    let airlocks = 0;
    for (const d of bp.doors) {
      if (d.isAirlock) {
        airlocks += 1;
        expect(d.roomA === -1 || d.roomB === -1).toBe(true);
      } else {
        expect(roomIds.has(d.roomA) && roomIds.has(d.roomB)).toBe(true);
        adj.get(d.roomA)!.push(d.roomB);
        adj.get(d.roomB)!.push(d.roomA);
      }
    }
    expect(airlocks).toBe(4);

    const visited = new Set<number>([0]);
    const queue = [0];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nb of adj.get(cur)!) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    expect(visited.size).toBe(bp.rooms.length);

    for (const crew of bp.startCrew) {
      expect(roomIds.has(crew.roomId)).toBe(true);
    }
  });

  it('freezes valid 1x sprite slot records, 8 original crew sheets, and weapon anchor refs', () => {
    expect(SPECIES_IDS).toHaveLength(8);
    expect(Object.keys(SPECIES_SPECS)).toHaveLength(8);

    const seen = new Set<string>();
    for (const slot of SPRITE_SLOTS) {
      expect(seen.has(slot.id)).toBe(false);
      seen.add(slot.id);
      expect(slot.frameWidth).toBeGreaterThan(0);
      expect(slot.frameHeight).toBeGreaterThan(0);
      expect(slot.frames).toBeGreaterThan(0);
      expect(slot.frames).toBeLessThanOrEqual(slot.stripCols * slot.stripRows);
      expect(slot.anchorX).toBeGreaterThanOrEqual(0);
      expect(slot.anchorX).toBeLessThanOrEqual(slot.frameWidth);
      expect(slot.anchorY).toBeGreaterThanOrEqual(0);
      expect(slot.anchorY).toBeLessThanOrEqual(slot.frameHeight);

      if (slot.category === 'backdrop') {
        expect(slot.frameWidth * slot.integerScale).toBe(DISPLAY_CONTRACT.backdropWidth);
        expect(slot.frameHeight * slot.integerScale).toBe(DISPLAY_CONTRACT.backdropHeight);
      } else {
        expect(slot.integerScale).toBe(1);
      }

      if (slot.category === 'hull_player') {
        expect(slot.frameWidth).toBeLessThanOrEqual(HUD_LAYOUT.combatModes.boss.playerPane.w);
        expect(slot.frameHeight).toBeLessThanOrEqual(HUD_LAYOUT.combatModes.boss.playerPane.h);
      } else if (slot.category === 'hull_enemy') {
        expect(slot.frameWidth).toBeLessThanOrEqual(HUD_LAYOUT.combatModes.standard.enemyPane.w);
        expect(slot.frameHeight).toBeLessThanOrEqual(HUD_LAYOUT.combatModes.standard.enemyPane.h);
      } else if (slot.category === 'hull_boss') {
        expect(slot.frameWidth).toBeLessThanOrEqual(HUD_LAYOUT.combatModes.boss.enemyPane.w);
        expect(slot.frameHeight).toBeLessThanOrEqual(HUD_LAYOUT.combatModes.boss.enemyPane.h);
      }
    }

    for (const species of SPECIES_IDS) {
      const sheet = SPRITE_SLOT_MAP[`crew_${species}_sheet`];
      const portrait = SPRITE_SLOT_MAP[`portrait_${species}`];
      expect(sheet?.frameWidth).toBe(20);
      expect(sheet?.frameHeight).toBe(24);
      expect(portrait?.frameWidth).toBe(16);
      expect(portrait?.frameHeight).toBe(16);
    }

    // Contiguous crew sheet frames 0..48
    let cursor = 0;
    for (const anim of CREW_SHEET_LAYOUT.animations) {
      expect(anim.startFrame).toBe(cursor);
      cursor += anim.count;
    }
    expect(cursor).toBe(CREW_SHEET_LAYOUT.totalFrames);

    // Weapon sprite anchors inside frame bounds
    for (const ws of WEAPON_SPRITE_SLOTS) {
      for (const pt of [ws.mountAnchor, ws.muzzleAnchor, ws.readyLightAnchor]) {
        expect(pt.x).toBeGreaterThanOrEqual(0);
        expect(pt.x).toBeLessThan(ws.frameWidth);
        expect(pt.y).toBeGreaterThanOrEqual(0);
        expect(pt.y).toBeLessThan(ws.frameHeight);
      }
    }

    // Core weapon archetype sprite cross-references
    for (const wpn of CORE_WEAPON_ARCHETYPES) {
      expect(SPRITE_SLOT_MAP[wpn.spriteSlotId]).toBeDefined();
      if (wpn.projectileSlotId !== null) {
        expect(SPRITE_SLOT_MAP[wpn.projectileSlotId]).toBeDefined();
      }
    }
  });
});
