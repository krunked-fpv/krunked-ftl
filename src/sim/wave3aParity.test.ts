import { describe, expect, it } from 'vitest';
import {
  ACTIVE_SYSTEM_TIMINGS,
  HAZARD_TIMING_SPECS,
  ORACLE_WEAPONS,
  SECTOR_ECONOMY_SPEC,
} from '../contracts';
import {
  DRONE_CATALOG,
  computeShipDodgePct,
  createInitialSimState,
  createRng,
  generateStoreInventory,
  generateSurrenderOffer,
  getWeaponBlueprint,
  hashSimState,
  stepSim,
  type SimState,
} from './index';

function withEnginesAndCrew(
  base: SimState,
  enginePower: number,
  xpLevel: number,
  cloakedSec: number,
  manEngines: boolean = true,
  pilotDamage: number = 0,
): SimState {
  const ship = base.player;
  const engSys = ship.systems.find((s) => s.id === 'engines')!;
  const pltSys = ship.systems.find((s) => s.id === 'piloting')!;
  const crew = ship.crew.map((c) => {
    if (c.roomId === pltSys.roomId) {
      return { ...c, xp: { ...c.xp, piloting: xpLevel } };
    }
    if (c.roomId === engSys.roomId) {
      return manEngines
        ? { ...c, xp: { ...c.xp, engines: xpLevel } }
        : { ...c, roomId: 6 };
    }
    return c;
  });
  const engCrew = manEngines ? crew.find((c) => c.roomId === engSys.roomId) : undefined;
  const pltCrew = pilotDamage < pltSys.level ? crew.find((c) => c.roomId === pltSys.roomId) : undefined;
  const systems = ship.systems.map((s) => {
    if (s.id === 'engines') {
      return {
        ...s,
        level: Math.max(s.level, enginePower),
        reactorPower: enginePower,
        damage: 0,
        mannedByCrewId: engCrew?.id ?? null,
      };
    }
    if (s.id === 'piloting') {
      return {
        ...s,
        damage: pilotDamage,
        mannedByCrewId: pltCrew?.id ?? null,
      };
    }
    return s;
  });
  return {
    ...base,
    player: { ...ship, systems, crew, cloakedSec },
  };
}

describe('Wave 3A — Retail Parity Audit & Tuning Locks', () => {
  it('binds twin_bolt_1, cutter_beam_1, phase_charge_1, and anvil_cannon_1 cleanly to oracle parity specs', () => {
    const laser07 = ORACLE_WEAPONS.find((w) => w.code === 'laser_07')!;
    const beam04 = ORACLE_WEAPONS.find((w) => w.code === 'beam_04')!;

    const twin = getWeaponBlueprint('twin_bolt_1');
    expect(twin.scrapCost).toBe(laser07.scrapCost);
    expect(twin.rarity).toBe(laser07.rarity);

    const cutter = getWeaponBlueprint('cutter_beam_1');
    expect(cutter.beamLengthPx).toBe(Math.round(((beam04.beamLengthPxRef35 ?? 45) * 24) / 35));
    expect(cutter.scrapCost).toBe(beam04.scrapCost);
    expect(cutter.rarity).toBe(beam04.rarity);

    expect(getWeaponBlueprint('phase_charge_1').shieldPierce).toBe(5);
    expect(getWeaponBlueprint('anvil_cannon_1').stunSec).toBe(3);
  });

  it('matches exact starting scrap per difficulty and references only valid catalog drone IDs in stores', () => {
    expect(createInitialSimState(1, 'recruit').scrap).toBe(SECTOR_ECONOMY_SPEC.startingScrapByDifficulty.recruit);
    expect(createInitialSimState(1, 'standard').scrap).toBe(SECTOR_ECONOMY_SPEC.startingScrapByDifficulty.standard);
    expect(createInitialSimState(1, 'veteran').scrap).toBe(SECTOR_ECONOMY_SPEC.startingScrapByDifficulty.veteran);

    const validDroneIds = new Set(DRONE_CATALOG.map((d) => d.id));
    for (let seed = 1; seed <= 25; seed += 1) {
      const { store } = generateStoreInventory('b0', seed % 8, createRng(seed));
      for (const offer of store.drones ?? []) {
        expect(validDroneIds.has(offer.droneId), `invalid store drone ${offer.droneId}`).toBe(true);
      }
    }
  });

  it('enforces L5 Engine + Cloak 90%/95%/99%/105% evasion curve and zeroes evade when Piloting is destroyed', () => {
    const base = createInitialSimState(77, 'standard', 'vanguard_a', 'combat');
    expect(computeShipDodgePct(withEnginesAndCrew(base, 5, 0, 5, false).player)).toBe(90);
    expect(computeShipDodgePct(withEnginesAndCrew(base, 5, 0, 5, true).player)).toBe(95);
    expect(computeShipDodgePct(withEnginesAndCrew(base, 5, 15, 5, true).player)).toBe(99);
    expect(computeShipDodgePct(withEnginesAndCrew(base, 5, 30, 5, true).player)).toBe(105);
    expect(computeShipDodgePct(withEnginesAndCrew(base, 5, 30, 5, true, 1).player)).toBe(0);
    expect(computeShipDodgePct(withEnginesAndCrew(base, 0, 30, 0, true).player)).toBe(0);
  });

  it('pauses ASB countdown while cloaked and keeps asteroid breach chance aligned to HAZARD_TIMING_SPECS', () => {
    let state = createInitialSimState(88, 'standard', 'vanguard_a', 'combat');
    state = stepSim(
      state,
      [
        { type: 'debug_grant_all_systems' },
        { type: 'debug_trigger_hazard', hazard: 'anti_ship_battery', primed: true },
        { type: 'debug_trigger_cloak_test' },
      ],
      false,
    ).state;
    const before = state.hazardTimerSec;
    const after = stepSim(state, [{ type: 'debug', action: { type: 'step_ticks', count: 30 } }], false).state;
    expect(after.hazardTimerSec).toBeCloseTo(before, 5);

    const astState = stepSim(
      createInitialSimState(89, 'standard', 'vanguard_a', 'combat'),
      [{ type: 'debug_spawn_asteroid', targetSide: 'player' }],
      false,
    ).state;
    expect(astState.projectiles[0]?.breachChancePct).toBe(HAZARD_TIMING_SPECS.asteroids.breachChancePct);
  });

  it('keeps standard surrender scrap at low tier and returns player boarders when accepting surrender', () => {
    const samples: number[] = [];
    for (let i = 1; i <= 20; i += 1) {
      samples.push(generateSurrenderOffer('Corsair', 0, 'standard', false, createRng(i)).offer.scrap);
    }
    const lowMid = SECTOR_ECONOMY_SPEC.scrapMidBySector.low[0]!;
    for (const val of samples) {
      expect(val).toBeGreaterThanOrEqual(lowMid - 3);
      expect(val).toBeLessThanOrEqual(lowMid + 3);
    }

    let state = createInitialSimState(91, 'standard', 'vanguard_a', 'combat');
    const boarder = { ...state.player.crew[0]!, aboardShip: 'enemy' as const, roomId: 0 };
    state = {
      ...state,
      player: { ...state.player, crew: state.player.crew.slice(1) },
      enemy: { ...state.enemy!, crew: [...state.enemy!.crew, boarder] },
      surrenderOffered: true,
      surrenderOffer: generateSurrenderOffer('Corsair', 0, 'standard', false, createRng(91)).offer,
    };
    const accepted = stepSim(state, [{ type: 'respond_surrender', choice: 'accept' }], false).state;
    const claimed = stepSim(accepted, [{ type: 'claim_victory_reward' }], false).state;
    expect(claimed.player.crew.some((c) => c.id === boarder.id)).toBe(true);
  });

  it('sets Phase 2 drone overload surge duration to 8.0s on the exact orbit radius and preserves determinism', () => {
    const run = (): SimState => {
      const base = createInitialSimState(92, 'standard', 'vanguard_a', 'combat');
      return stepSim(
        base,
        [{ type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' }],
        false,
      ).state;
    };
    const a = run();
    const b = run();
    expect(a.flagship.surgeDroneExpireSec).toBe(8.0);
    expect(hashSimState(a)).toBe(hashSimState(b));

    const pe = a.player.boundary.shieldEllipse;
    const surge = a.activeDrones.filter((d) => d.isSurgeDrone);
    for (const d of surge) {
      expect(d.pos.x).toBeCloseTo(pe.cx + Math.cos(d.angleRad) * (pe.rx + 6), 4);
      expect(d.pos.y).toBeCloseTo(pe.cy + Math.sin(d.angleRad) * (pe.ry + 5), 4);
    }
    expect(ACTIVE_SYSTEM_TIMINGS.cloaking.durationSecByLevel).toEqual([0, 5, 10, 15]);
  });
});
