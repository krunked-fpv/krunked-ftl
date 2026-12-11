import { describe, expect, it } from 'vitest';
import {
  ACTIVE_SYSTEM_TIMINGS,
  ATMOSPHERE_SPEC,
  BOARDING_INVARIANTS,
  MAX_GRID_SPANS,
  POWER_JUGGLING_INVARIANTS,
  SIM_CLOCK,
  SPECIES_SPECS,
  type CrewEntityState,
  type ProjectileEntityState,
  type ShipRenderSnapshot,
  type SpeciesId,
  type SystemId,
  type SystemSlotState,
} from '../contracts';
import {
  DRONE_CATALOG,
  PLAYER_HULL_POOL,
  createInitialSimState,
  executeTeleport,
  findRoomPath,
  getCrewCombatDamageMult,
  getCrewXpGainMult,
  getEffectiveSystemPower,
  getHullBlueprint,
  getTileFootPointPx,
  stepSim,
  type SimEvent,
  type SimState,
} from './index';

function runTicks(initial: SimState, ticks: number): { state: SimState; events: SimEvent[] } {
  let state = initial;
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i += 1) {
    const res = stepSim(state, [], true);
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

function makeCrew(
  id: string,
  species: SpeciesId,
  owner: 'player' | 'enemy',
  ship: ShipRenderSnapshot,
  roomId: number,
  tileIndex: number = 0,
): CrewEntityState {
  const bp = getHullBlueprint(ship.blueprintId);
  const room = bp.rooms.find((r) => r.id === roomId) ?? bp.rooms[0]!;
  const pt = getTileFootPointPx(ship.originX, ship.originY, room, tileIndex);
  const spec = SPECIES_SPECS[species];
  return {
    id,
    callsign: id,
    species,
    owner,
    aboardShip: ship.side,
    mindControlledSec: 0,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    roomId: room.id,
    tileIndex,
    pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
    facing: owner === 'player' ? 'e' : 'w',
    action: 'idle',
    pathWaypoints: [],
    stunSec: 0,
    abilityCooldownSec: 0,
    xp: { piloting: 0, engines: 0, shields: 0, weapons: 0, repair: 0, combat: 0 },
  };
}

function makeSystem(id: SystemId, roomId: number, level: number, reactorPower: number): SystemSlotState {
  return {
    id,
    roomId,
    level,
    damage: 0,
    reactorPower,
    batteryPower: 0,
    crewBonusPower: 0,
    ionLockSec: 0,
    ionLockedBars: 0,
    activeTimerSec: 0,
    cooldownTimerSec: 0,
    mannedByCrewId: null,
    hackedTimerSec: 0,
    repairProgress: 0,
  };
}

function makeIncomingProj(
  id: number,
  defender: ShipRenderSnapshot,
  overrides: Partial<ProjectileEntityState> = {},
): ProjectileEntityState {
  const e = defender.boundary.shieldEllipse;
  const startX = e.cx + e.rx + 46;
  const startY = e.cy;
  return {
    id,
    sourceSide: 'enemy',
    targetSide: defender.side,
    family: 'missile',
    spriteSlotId: 'proj_missile',
    cosmeticOnly: false,
    pos: { prevX: startX, prevY: startY, x: startX, y: startY },
    vx: -140,
    vy: 0,
    targetRoomId: defender.rooms[0]!.id,
    targetPoint: { x: e.cx, y: e.cy },
    shieldPierce: 5,
    hullDamage: 2,
    systemDamage: 2,
    ionDamage: 0,
    crewDamageHp: 15,
    fireChancePct: 0,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    interceptable: true,
    crossedHitPlane: false,
    dodged: false,
    ...overrides,
  };
}

describe('Wave 2B — 7-Ship Hangar & Hull Matting Contract', () => {
  it('registers all 7 player cruisers with non-overlapping connected room grids and archetype kits', () => {
    expect(PLAYER_HULL_POOL.map((b) => b.spriteSlotId)).toEqual([
      'hull_player_vanguard_a',
      'hull_player_bastion_a',
      'hull_player_fang_a',
      'hull_player_wraith_a',
      'hull_player_carrier_a',
      'hull_player_cutter_a',
      'hull_player_psion_a',
    ]);

    for (const bp of PLAYER_HULL_POOL) {
      expect(bp.gridCols, bp.id).toBeLessThanOrEqual(MAX_GRID_SPANS.player.cols);
      expect(bp.gridRows, bp.id).toBeLessThanOrEqual(MAX_GRID_SPANS.player.rows);
      const occupied = new Set<string>();
      for (const rm of bp.rooms) {
        expect(rm.gridX).toBeGreaterThanOrEqual(0);
        expect(rm.gridY).toBeGreaterThanOrEqual(0);
        expect(rm.gridX + rm.cols).toBeLessThanOrEqual(bp.gridCols);
        expect(rm.gridY + rm.rows).toBeLessThanOrEqual(bp.gridRows);
        for (let gy = 0; gy < rm.rows; gy += 1) {
          for (let gx = 0; gx < rm.cols; gx += 1) {
            const key = `${rm.gridX + gx},${rm.gridY + gy}`;
            expect(occupied.has(key), `${bp.id} overlapping tile ${key}`).toBe(false);
            occupied.add(key);
          }
        }
      }
      const openDoors = bp.doors.map((d) => ({
        id: d.id,
        open: true,
        hp: 0,
        maxHp: 0,
        hackLocked: false,
        stasisLocked: false,
        forcedOpenSec: 0,
      }));
      const root = bp.rooms[0]!.id;
      for (const rm of bp.rooms) {
        if (rm.id === root) continue;
        expect(findRoomPath(bp, openDoors, root, rm.id, false).length, `${bp.id} ${root}->${rm.id}`).toBeGreaterThan(0);
      }
      const roomIds = new Set(bp.rooms.map((r) => r.id));
      for (const crew of bp.startCrew) {
        expect(roomIds.has(crew.roomId), `${bp.id} invalid crew room ${crew.roomId}`).toBe(true);
      }
    }

    const wraith = createInitialSimState(1, 'standard', 'wraith_a', 'hangar');
    expect(wraith.mode).toBe('hangar');
    expect(wraith.player.systems.some((s) => s.id === 'cloaking')).toBe(true);
    expect(wraith.player.systems.some((s) => s.id === 'shields')).toBe(false);

    const carrier = stepSim(wraith, [{ type: 'select_hangar_ship', shipId: 'carrier_a' }], false).state;
    expect(carrier.player.systems.some((s) => s.id === 'drones')).toBe(true);
    expect(carrier.player.crew.some((c) => c.species === 'vexil')).toBe(true);

    const cutter = stepSim(carrier, [{ type: 'select_hangar_ship', shipId: 'cutter_a' }], false).state;
    expect(cutter.player.systems.some((s) => s.id === 'teleporter')).toBe(true);
    expect(cutter.player.crew.filter((c) => c.species === 'chitin').length).toBeGreaterThanOrEqual(2);

    const psion = stepSim(cutter, [{ type: 'select_hangar_ship', shipId: 'psion_a' }], false).state;
    expect(psion.player.systems.some((s) => s.id === 'mind_control')).toBe(true);
    expect(psion.player.crew.some((c) => c.species === 'mycel')).toBe(true);

    const launched = stepSim(psion, [{ type: 'launch_hangar_ship' }], false).state;
    expect(launched.mode).toBe('combat');
    expect(launched.player.blueprintId).toBe('psion_a');
  });
});

describe('Wave 2B — All 8 Clean-Room Alien Species Traits', () => {
  it('Terran gains +15% skill XP rate compared to baseline species', () => {
    expect(getCrewXpGainMult('terran')).toBeCloseTo(1.15, 4);
    expect(getCrewXpGainMult('vexil')).toBe(1.0);

    const base: SimState = { ...createInitialSimState(11), enemy: null };
    const testRepairXp = (species: SpeciesId): number => {
      const c = makeCrew('c0', species, 'player', base.player, 2, 0);
      const s: SimState = {
        ...base,
        player: {
          ...base.player,
          crew: [c],
          systems: base.player.systems.map((sys) => (sys.id === 'shields' ? { ...sys, damage: 1, repairProgress: 0.98 } : sys)),
        },
      };
      return runTicks(s, 30).state.player.crew[0]!.xp.repair;
    };
    expect(testRepairXp('terran')).toBeCloseTo(1.15, 2);
    expect(testRepairXp('basalt')).toBeCloseTo(1.0, 2);
  });

  it('Chitin deals 1.5x melee, moves ~1.2x speed, repairs at 0.5x; Vexil repairs at 2.0x and deals 0.5x melee', () => {
    expect(getCrewCombatDamageMult('chitin')).toBe(1.5);
    expect(SPECIES_SPECS.chitin.moveSpeedPxPerSec / SPECIES_SPECS.terran.moveSpeedPxPerSec).toBeCloseTo(1.2, 1);
    expect(SPECIES_SPECS.chitin.repairRateMult).toBe(0.5);
    expect(SPECIES_SPECS.vexil.repairRateMult).toBe(2.0);
    expect(getCrewCombatDamageMult('vexil')).toBe(0.5);
    expect(getCrewCombatDamageMult('ferric')).toBe(1.1);

    const base: SimState = { ...createInitialSimState(12), enemy: null };
    const duelDamageAfter1s = (attackerSpecies: SpeciesId): number => {
      const atk = makeCrew('atk', attackerSpecies, 'player', base.player, 8, 0);
      const def = makeCrew('def', 'basalt', 'enemy', base.player, 8, 1);
      const s: SimState = { ...base, player: { ...base.player, crew: [atk, def] } };
      const after = runTicks(s, SIM_CLOCK.tickHz).state;
      return def.maxHp - after.player.crew.find((c) => c.id === 'def')!.hp;
    };
    const terranDmg = duelDamageAfter1s('terran');
    const chitinDmg = duelDamageAfter1s('chitin');
    const vexilDmg = duelDamageAfter1s('vexil');
    const ferricDmg = duelDamageAfter1s('ferric');
    expect(chitinDmg / terranDmg).toBeCloseTo(1.5, 2);
    expect(vexilDmg / terranDmg).toBeCloseTo(0.5, 2);
    expect(ferricDmg / terranDmg).toBeCloseTo(1.1, 2);

    const repairProgressAfter1s = (species: SpeciesId): number => {
      const rep = makeCrew('rep', species, 'player', base.player, 2, 0);
      const s: SimState = {
        ...base,
        player: {
          ...base.player,
          crew: [rep],
          systems: base.player.systems.map((sys) => (sys.id === 'shields' ? { ...sys, damage: 2, repairProgress: 0 } : sys)),
        },
      };
      return runTicks(s, SIM_CLOCK.tickHz).state.player.systems.find((sys) => sys.id === 'shields')!.repairProgress;
    };
    const terranRep = repairProgressAfter1s('terran');
    expect(repairProgressAfter1s('vexil') / terranRep).toBeCloseTo(2.0, 2);
    expect(repairProgressAfter1s('chitin') / terranRep).toBeCloseTo(0.5, 2);
  });

  it('Basalt has 150 HP, 0.5x walk speed, and is immune to fire damage', () => {
    expect(SPECIES_SPECS.basalt.maxHp).toBe(150);
    expect(SPECIES_SPECS.basalt.moveSpeedPxPerSec).toBe(17);
    expect(SPECIES_SPECS.basalt.fireImmune).toBe(true);

    let s: SimState = { ...createInitialSimState(13), enemy: null };
    const b = makeCrew('b0', 'basalt', 'player', s.player, 8, 0);
    const t = makeCrew('t0', 'terran', 'player', s.player, 8, 1);
    s = { ...s, player: { ...s.player, crew: [b, t] } };
    s = stepSim(s, [{ type: 'debug', action: { type: 'ignite_room', side: 'player', roomId: 8 } }], false).state;
    const after = runTicks(s, 2 * SIM_CLOCK.tickHz).state;
    expect(after.player.crew.find((c) => c.id === 'b0')!.hp).toBe(150);
    expect(after.player.crew.find((c) => c.id === 't0')!.hp).toBeLessThan(100);
  });

  it('Aether has 70 HP, adds +1 bonus bar only to powered system rooms (including in ion storms), and bursts hostiles on death', () => {
    expect(SPECIES_SPECS.aether.maxHp).toBe(70);
    let s: SimState = { ...createInitialSimState(14), enemy: null };
    // Unpowered Medbay L1 (0 reactor) must NOT be activated by an Aether alone
    const aetherUnpowered = makeCrew('ae0', 'aether', 'player', s.player, 5, 0);
    s = { ...s, player: { ...s.player, crew: [aetherUnpowered, makeCrew('t0', 'terran', 'player', s.player, 0, 0)] } };
    s = stepSim(s, [{ type: 'debug', action: { type: 'set_hazard', hazard: 'ion_storm' } }], false).state;
    const med = s.player.systems.find((x) => x.id === 'medbay')!;
    expect(med.crewBonusPower).toBe(0);
    expect(getEffectiveSystemPower(med)).toBe(0);

    // Powered Shields L2 (room 2) with 1 committed bar receives +1 bonus bar even during an ion storm
    const aetherPowered = makeCrew('ae0', 'aether', 'player', s.player, 2, 0);
    let powered: SimState = {
      ...s,
      player: {
        ...s.player,
        crew: [aetherPowered, makeCrew('t0', 'terran', 'player', s.player, 0, 0)],
        systems: s.player.systems.map((x) => (x.id === 'shields' ? { ...x, reactorPower: 1 } : x)),
      },
    };
    powered = runTicks(powered, 2).state;
    const shdPartial = powered.player.systems.find((x) => x.id === 'shields')!;
    expect(shdPartial.reactorPower).toBe(1);
    expect(shdPartial.crewBonusPower).toBe(1);
    expect(getEffectiveSystemPower(shdPartial)).toBe(2);

    // Fully powered Shields L2 refunds 1 reactor bar while keeping 1 committed bar so power stays idempotent
    let fullShields: SimState = {
      ...powered,
      player: {
        ...powered.player,
        systems: powered.player.systems.map((x) => (x.id === 'shields' ? { ...x, reactorPower: 2, crewBonusPower: 0 } : x)),
      },
    };
    fullShields = runTicks(fullShields, 3).state;
    const shdFull = fullShields.player.systems.find((x) => x.id === 'shields')!;
    expect(shdFull.reactorPower).toBe(1);
    expect(shdFull.crewBonusPower).toBe(1);
    expect(getEffectiveSystemPower(shdFull)).toBe(2);

    // Removing the final committed reactor bar powers the room completely off
    const depowered = stepSim(fullShields, [{ type: 'adjust_system_power', systemId: 'shields', delta: -1 }], false).state;
    const shdOff = depowered.player.systems.find((x) => x.id === 'shields')!;
    expect(shdOff.reactorPower).toBe(0);
    expect(shdOff.crewBonusPower).toBe(0);
    expect(getEffectiveSystemPower(shdOff)).toBe(0);

    // Lethal melee duel triggers Aether area death burst (15 dmg) against hostile in the room
    const dyingAether: CrewEntityState = { ...makeCrew('ae1', 'aether', 'player', s.player, 8, 0), hp: 0.05 };
    const hostile = makeCrew('en1', 'basalt', 'enemy', s.player, 8, 1);
    const burstState: SimState = { ...s, player: { ...s.player, crew: [dyingAether, hostile, makeCrew('t1', 'terran', 'player', s.player, 0, 0)] } };
    const res = runTicks(burstState, 2);
    expect(res.events.some((e) => e.kind === 'aether_death_burst')).toBe(true);
    expect(res.state.player.crew.find((c) => c.id === 'en1')!.hp).toBeLessThanOrEqual(150 - 15);
  });

  it('Mycel telepathically reveals enemy crew rooms and adjacent rooms without Sensors and is immune to Mind Control', () => {
    const psion = createInitialSimState(15, 'standard', 'psion_a', 'combat');
    expect(psion.player.systems.some((s) => s.id === 'sensors')).toBe(false);
    // Corsair Raider has crew in rooms 0, 1, 5; room 2 is adjacent and must also be revealed
    expect(psion.enemy!.rooms.find((r) => r.id === 0)!.crewVisibleToPlayer).toBe(true);
    expect(psion.enemy!.rooms.find((r) => r.id === 2)!.crewVisibleToPlayer).toBe(true);

    // Without Mycel and with unmanned Sensors L1, enemy room 0 stays hidden
    const vanguard = createInitialSimState(15, 'standard', 'vanguard_a', 'combat');
    expect(vanguard.enemy!.rooms.find((r) => r.id === 0)!.crewVisibleToPlayer).toBe(false);

    // Enemy Mycel resists Mind Control
    const enemyMycel = makeCrew('e_myc', 'mycel', 'enemy', psion.enemy!, 0, 0);
    const targetable: SimState = { ...psion, enemy: { ...psion.enemy!, crew: [enemyMycel] } };
    const res = stepSim(targetable, [{ type: 'activate_mind_control', targetCrewId: 'e_myc' }], false);
    expect(res.events.some((e) => e.kind === 'mind_control_immune')).toBe(true);
    expect(res.state.enemy!.crew[0]!.mindControlledSec).toBe(0);
  });

  it('Ferric takes zero suffocation damage and drains room O2 while present', () => {
    let s: SimState = { ...createInitialSimState(16), enemy: null };
    const ferric = makeCrew('fe0', 'ferric', 'player', s.player, 8, 0);
    s = {
      ...s,
      player: {
        ...s.player,
        crew: [ferric],
        rooms: s.player.rooms.map((r) => (r.id === 8 ? { ...r, oxygenPct: 50 } : r)),
      },
    };
    const drained = runTicks(s, SIM_CLOCK.tickHz).state;
    // O2 L1 gives +1.2%/s net, Ferric drains -6.0%/s -> net -4.8%/s
    expect(drained.player.rooms.find((r) => r.id === 8)!.oxygenPct).toBeCloseTo(45.2, 1);

    const vacuum: SimState = {
      ...s,
      player: {
        ...s.player,
        rooms: s.player.rooms.map((r) => ({ ...r, oxygenPct: 0 })),
      },
    };
    const survived = runTicks(vacuum, 2 * SIM_CLOCK.tickHz).state;
    expect(survived.player.crew[0]!.hp).toBe(100);
  });

  it('Prism has 125 HP, half suffocation damage, and active Room Lockdown sealing doors temporarily', () => {
    expect(SPECIES_SPECS.prism.maxHp).toBe(125);
    let s: SimState = { ...createInitialSimState(17), enemy: null };
    const prism = makeCrew('pr0', 'prism', 'player', s.player, 2, 0);
    s = {
      ...s,
      player: {
        ...s.player,
        crew: [prism],
        rooms: s.player.rooms.map((r) => ({ ...r, oxygenPct: 0 })),
      },
    };
    s = stepSim(s, [{ type: 'adjust_system_power', systemId: 'oxygen', delta: -1 }], false).state;
    const suff = runTicks(s, SIM_CLOCK.tickHz).state;
    expect(suff.player.crew[0]!.hp).toBeCloseTo(125 - ATMOSPHERE_SPEC.suffocationDamageHpPerSec * 0.5, 1);

    // Trigger Prism Lockdown in Shields (room 2)
    const locked = stepSim(s, [{ type: 'activate_crew_ability', crewId: 'pr0' }], false).state;
    expect(locked.player.rooms.find((r) => r.id === 2)!.stasisLockSec).toBe(BOARDING_INVARIANTS.prismStasisDurationSec);
    expect(locked.player.crew[0]!.abilityCooldownSec).toBe(BOARDING_INVARIANTS.prismStasisCooldownSec);
    // Door 0 borders room 2 -> must be stasisLocked and sealed
    expect(locked.player.doors.find((d) => d.id === 0)!.stasisLocked).toBe(true);
    expect(locked.player.doors.find((d) => d.id === 0)!.open).toBe(false);

    // After 12.1s lockdown expires and door unlocks
    const unlocked = runTicks(
      { ...locked, player: { ...locked.player, rooms: locked.player.rooms.map((r) => ({ ...r, oxygenPct: 100 })) } },
      Math.ceil(12.2 * SIM_CLOCK.tickHz),
    ).state;
    expect(unlocked.player.doors.find((d) => d.id === 0)!.stasisLocked).toBe(false);
  });
});

describe('Wave 2B — Full 7-System Tactical Suite', () => {
  it('Cloaking grants +60% evade, pauses enemy weapon charge, blocks enemy teleport recall, and scales L1/L2/L3 durations', () => {
    for (const lvl of [1, 2, 3] as const) {
      let s = createInitialSimState(21, 'standard', 'wraith_a', 'combat');
      s = {
        ...s,
        player: {
          ...s.player,
          reactorTotal: 12,
          systems: s.player.systems.map((sys) => (sys.id === 'cloaking' ? { ...sys, level: lvl, reactorPower: lvl } : sys)),
        },
      };
      const baseDodge = s.player.dodgePct;
      const cloaked = stepSim(s, [{ type: 'activate_cloak' }], false).state;
      expect(cloaked.player.cloakedSec).toBe(ACTIVE_SYSTEM_TIMINGS.cloaking.durationSecByLevel[lvl]);
      expect(cloaked.player.dodgePct).toBe(baseDodge + 60);

      // Enemy weapon charge pauses during cloak
      const enemyChargeBefore = cloaked.enemy!.weapons[0]!.chargeSec;
      const after1s = runTicks(cloaked, SIM_CLOCK.tickHz).state;
      expect(after1s.enemy!.weapons[0]!.chargeSec).toBe(enemyChargeBefore);

      // Enemy teleporter cannot retrieve boarders from a cloaked player ship
      const boarder = makeCrew('eb0', 'chitin', 'enemy', after1s.player, 1, 0);
      const withTlp: SimState = {
        ...after1s,
        player: { ...after1s.player, crew: [...after1s.player.crew, boarder] },
        enemy: {
          ...after1s.enemy!,
          systems: [...after1s.enemy!.systems, makeSystem('teleporter', 6, 1, 1)],
        },
      };
      const evs: SimEvent[] = [];
      const blocked = executeTeleport(withTlp, 'enemy', 'recall', 1, 6, evs);
      expect(evs.some((e) => e.kind === 'teleport_blocked_cloak')).toBe(true);
      expect(blocked.player.crew.some((c) => c.id === 'eb0')).toBe(true);
    }

    // L1 cloak expires after 5s into a 20s cooldown lock
    const w = stepSim(createInitialSimState(22, 'standard', 'wraith_a', 'combat'), [{ type: 'activate_cloak' }], false).state;
    const cooled = runTicks(w, 5 * SIM_CLOCK.tickHz + 2).state;
    const clk = cooled.player.systems.find((s) => s.id === 'cloaking')!;
    expect(clk.activeTimerSec).toBe(0);
    expect(clk.cooldownTimerSec).toBeGreaterThan(19);
  });

  it('Crew Teleporter beams and recalls up to 4 crew including crew actively walking mid-stride through the room', () => {
    let s = createInitialSimState(23, 'standard', 'cutter_a', 'combat');
    s = { ...s, enemy: { ...s.enemy!, weapons: [] } };
    // Place 4 player crew in teleporter room 0, with one actively walking toward room 1
    const c0 = makeCrew('b0', 'chitin', 'player', s.player, 0, 0);
    const c1 = makeCrew('b1', 'chitin', 'player', s.player, 0, 1);
    const c2 = makeCrew('b2', 'basalt', 'player', s.player, 0, 2);
    const c3 = makeCrew('b3', 'terran', 'player', s.player, 0, 3);
    const pilot = makeCrew('p0', 'vexil', 'player', s.player, 1, 0);
    s = {
      ...s,
      player: { ...s.player, crew: [c0, c1, c2, c3, pilot] },
    };
    s = stepSim(s, [{ type: 'toggle_door', doorId: 0 }, { type: 'order_crew_move', crewIds: ['b3'], targetRoomId: 1 }], false).state;
    s = runTicks(s, 3).state;
    expect(s.player.crew.find((c) => c.id === 'b3')!.action).toBe('walking');

    const sent = stepSim(
      s,
      [{ type: 'activate_teleporter', mode: 'send', sourceRoomId: 0, targetRoomId: 2 }],
      false,
    ).state;
    expect(sent.enemy!.crew.filter((c) => c.owner === 'player')).toHaveLength(4);
    expect(sent.enemy!.crew.some((c) => c.id === 'b3')).toBe(true);

    // Clear cooldown, start one boarder walking inside enemy ship, and recall all 4 mid-stride
    const readyRecall: SimState = {
      ...sent,
      player: {
        ...sent.player,
        systems: sent.player.systems.map((sys) => (sys.id === 'teleporter' ? { ...sys, cooldownTimerSec: 0 } : sys)),
      },
      enemy: {
        ...sent.enemy!,
        doors: sent.enemy!.doors.map((d) => ({ ...d, open: true })),
      },
    };
    const walkingBack = stepSim(readyRecall, [{ type: 'order_boarder_move', crewIds: ['b3'], targetRoomId: 0 }], false).state;
    const recalled = stepSim(
      walkingBack,
      [{ type: 'activate_teleporter', mode: 'recall', sourceRoomId: 2, targetRoomId: 0 }],
      false,
    ).state;
    expect(recalled.player.crew.filter((c) => c.owner === 'player')).toHaveLength(5);
  });

  it('Enemy tactical AI routes and sends boarders via teleporter and retrieves wounded boarders unless player is cloaked', () => {
    let s = createInitialSimState(31, 'standard', 'wraith_a', 'combat');
    s = {
      ...s,
      enemyMeta: { ...s.enemyMeta, aiDecisionTimerSec: 0 },
      enemy: {
        ...s.enemy!,
        reactorTotal: s.enemy!.reactorTotal + 1,
        weapons: [],
        systems: [...s.enemy!.systems, makeSystem('teleporter', 6, 1, 1)],
      },
    };
    // Allow enemy AI to route boarders to pad room 6 and beam them aboard the player ship
    const boardRun = runTicks(s, 8 * SIM_CLOCK.tickHz);
    expect(boardRun.events.some((e) => e.kind === 'teleport_send' && e.detail.startsWith('enemy:'))).toBe(true);
    const enemyBoarders = boardRun.state.player.crew.filter((c) => c.owner === 'enemy' && c.hp > 0);
    expect(enemyBoarders.length).toBeGreaterThanOrEqual(1);
    expect(boardRun.state.enemy!.crew.filter((c) => c.owner === 'enemy' && c.hp > 0).length).toBeGreaterThanOrEqual(1);
    expect(boardRun.state.enemy!.systems.find((sys) => sys.id === 'teleporter')!.cooldownTimerSec).toBeGreaterThan(0);

    // Ready enemy teleporter, wound a boarder, and verify player cloak blocks AI retrieval
    const woundedId = enemyBoarders[0]!.id;
    let recallSetup: SimState = {
      ...boardRun.state,
      enemyMeta: { ...boardRun.state.enemyMeta, aiDecisionTimerSec: 0 },
      player: {
        ...boardRun.state.player,
        crew: [
          ...boardRun.state.player.crew.filter((c) => c.id === woundedId).map((c) => ({ ...c, hp: 20 })),
        ],
      },
      enemy: {
        ...boardRun.state.enemy!,
        systems: boardRun.state.enemy!.systems.map((sys) => (sys.id === 'teleporter' ? { ...sys, cooldownTimerSec: 0 } : sys)),
      },
    };
    // Keep player alive while testing boarder recall
    recallSetup = {
      ...recallSetup,
      player: {
        ...recallSetup.player,
        crew: [...recallSetup.player.crew, makeCrew('p_keep', 'terran', 'player', recallSetup.player, 0, 0)],
      },
    };
    const cloakedSetup = stepSim(recallSetup, [{ type: 'activate_cloak' }], false).state;
    const blockedRecall = runTicks(cloakedSetup, 2);
    expect(blockedRecall.events.some((e) => e.kind === 'teleport_blocked_cloak' && e.detail === 'enemy:recall')).toBe(true);
    expect(blockedRecall.state.player.crew.some((c) => c.id === woundedId)).toBe(true);

    // Once uncloaked, enemy AI recalls the wounded boarder back to room 6 and does not immediately re-send them while wounded
    const uncloakedRecall = runTicks(recallSetup, 2);
    expect(uncloakedRecall.events.some((e) => e.kind === 'teleport_recall' && e.detail.startsWith('enemy:'))).toBe(true);
    expect(uncloakedRecall.state.player.crew.some((c) => c.id === woundedId)).toBe(false);
    expect(uncloakedRecall.state.enemy!.crew.some((c) => c.id === woundedId && c.roomId === 6)).toBe(true);

    const onlyWoundedOnPad: SimState = {
      ...uncloakedRecall.state,
      enemyMeta: { ...uncloakedRecall.state.enemyMeta, aiDecisionTimerSec: 0 },
      enemy: {
        ...uncloakedRecall.state.enemy!,
        crew: uncloakedRecall.state.enemy!.crew.filter((c) => c.id === woundedId),
        systems: uncloakedRecall.state.enemy!.systems.map((sys) => (sys.id === 'teleporter' ? { ...sys, cooldownTimerSec: 0 } : sys)),
      },
    };
    const noResend = runTicks(onlyWoundedOnPad, 2);
    expect(noResend.events.some((e) => e.kind === 'teleport_send')).toBe(false);
  });

  it('Clone Bay revives dead crew with XP decay, heals on jump even when unpowered, and enforces 3s power-loss grace buffer', () => {
    let s = createInitialSimState(24, 'standard', 'cutter_a', 'combat');
    s = { ...s, enemy: null };
    const veteran: CrewEntityState = {
      ...makeCrew('vet', 'terran', 'player', s.player, 9, 0),
      hp: 0.1,
      xp: { piloting: 10, engines: 0, shields: 0, weapons: 0, repair: 20, combat: 10 },
    };
    s = {
      ...s,
      player: {
        ...s.player,
        crew: [makeCrew('keep', 'vexil', 'player', s.player, 1, 0), veteran],
        rooms: s.player.rooms.map((r) => (r.id === 9 ? { ...r, oxygenPct: 0 } : r)),
      },
    };
    // Tick until veteran suffocates and queues into powered Clone Bay
    const queued = runTicks(s, 3).state;
    expect(queued.cloneQueue.player).toHaveLength(1);
    expect(queued.cloneQueue.player[0]!.crew.xp.piloting).toBe(8);
    expect(queued.cloneQueue.player[0]!.crew.xp.repair).toBe(16);

    // Depower for 2.0s (< 3.0s grace buffer) -> DNA still safe!
    const depowered = stepSim(queued, [{ type: 'adjust_system_power', systemId: 'clone_bay', delta: -1 }], false).state;
    const withinGrace = runTicks(depowered, 2 * SIM_CLOCK.tickHz).state;
    expect(withinGrace.cloneQueue.player).toHaveLength(1);
    expect(withinGrace.clonePowerLossSec.player).toBeLessThan(POWER_JUGGLING_INVARIANTS.cloneBayPowerLossBufferSec);

    // Branch A: stay unpowered past 3.0s -> DNA permanently lost
    const lost = runTicks(withinGrace, Math.ceil(1.2 * SIM_CLOCK.tickHz));
    expect(lost.state.cloneQueue.player).toHaveLength(0);
    expect(lost.events.some((e) => e.kind === 'clone_dna_lost')).toBe(true);

    // Branch B: re-power before expiry -> finishes revival at full HP with decayed XP
    const repowered = stepSim(withinGrace, [{ type: 'adjust_system_power', systemId: 'clone_bay', delta: 1 }], false).state;
    const revived = runTicks(repowered, 12 * SIM_CLOCK.tickHz + 5).state;
    const back = revived.player.crew.find((c) => c.id === 'vet');
    expect(back).toBeDefined();
    expect(back!.hp).toBe(back!.maxHp);
    expect(back!.xp.repair).toBe(16);

    // Unpowered Clone Bay still heals living injured crew on beacon jump
    const hurt: SimState = {
      ...stepSim(revived, [{ type: 'adjust_system_power', systemId: 'clone_bay', delta: -1 }], false).state,
      mode: 'sector_map',
      player: {
        ...revived.player,
        systems: revived.player.systems.map((sys) => (sys.id === 'clone_bay' ? { ...sys, reactorPower: 0 } : sys)),
        crew: revived.player.crew.map((c) => ({ ...c, hp: 50 })),
      },
    };
    const neighborId = hurt.sectorMap.nodes[0]!.neighborIds[0]!;
    const jumped = stepSim(hurt, [{ type: 'jump_to_beacon', beaconId: neighborId }], false).state;
    expect(jumped.player.crew[0]!.hp).toBe(50 + ACTIVE_SYSTEM_TIMINGS.cloneBay.jumpHealHpByLevel[1]);
  });

  it('Clone Bay queues crew who die while depowered and revives them if power is restored within the grace window', () => {
    let s = createInitialSimState(32, 'standard', 'cutter_a', 'combat');
    s = { ...s, enemy: null };
    s = stepSim(s, [{ type: 'adjust_system_power', systemId: 'clone_bay', delta: -1 }], false).state;
    expect(s.player.systems.find((sys) => sys.id === 'clone_bay')!.reactorPower).toBe(0);
    const veteran: CrewEntityState = {
      ...makeCrew('vet_off', 'terran', 'player', s.player, 9, 0),
      hp: 0.1,
      xp: { piloting: 10, engines: 0, shields: 0, weapons: 0, repair: 20, combat: 10 },
    };
    s = {
      ...s,
      player: {
        ...s.player,
        crew: [makeCrew('keep_off', 'vexil', 'player', s.player, 1, 0), veteran],
        rooms: s.player.rooms.map((r) => (r.id === 9 ? { ...r, oxygenPct: 0 } : r)),
      },
    };

    const diedOffline = runTicks(s, 3);
    expect(diedOffline.events.some((e) => e.kind === 'clone_queued' && e.detail.includes('vet_off'))).toBe(true);
    expect(diedOffline.state.cloneQueue.player).toHaveLength(1);
    expect(diedOffline.state.cloneQueue.player[0]!.crew.xp.piloting).toBe(8);
    expect(diedOffline.state.cloneQueue.player[0]!.crew.xp.repair).toBe(16);

    const withinGrace = runTicks(diedOffline.state, Math.floor(1.5 * SIM_CLOCK.tickHz)).state;
    expect(withinGrace.cloneQueue.player).toHaveLength(1);
    expect(withinGrace.clonePowerLossSec.player).toBeGreaterThan(0);
    expect(withinGrace.clonePowerLossSec.player).toBeLessThan(POWER_JUGGLING_INVARIANTS.cloneBayPowerLossBufferSec);

    // Branch A: leave depowered past the 3.0s grace window -> DNA permanently lost
    const expired = runTicks(withinGrace, Math.ceil(1.7 * SIM_CLOCK.tickHz));
    expect(expired.state.cloneQueue.player).toHaveLength(0);
    expect(expired.events.some((e) => e.kind === 'clone_dna_lost' && e.detail.includes('vet_off'))).toBe(true);

    // Branch B: restore power before the grace window expires -> revives cleanly at full HP with decayed XP
    const repowered = stepSim(withinGrace, [{ type: 'adjust_system_power', systemId: 'clone_bay', delta: 1 }], false).state;
    const revived = runTicks(repowered, 12 * SIM_CLOCK.tickHz + 5).state;
    const back = revived.player.crew.find((c) => c.id === 'vet_off');
    expect(back).toBeDefined();
    expect(back!.hp).toBe(back!.maxHp);
    expect(back!.xp.repair).toBe(16);
    expect(revived.clonePowerLossSec.player).toBe(0);
  });

  it('Drone Control deploys orbital, defensive intercept, repair, boarding, shield overcharger & hull repair drones', () => {
    expect(DRONE_CATALOG.length).toBeGreaterThanOrEqual(9);

    // 1. Defense I intercepts missile & asteroid
    let s = createInitialSimState(25, 'standard', 'carrier_a', 'combat');
    s = { ...s, enemy: { ...s.enemy!, weapons: [] } };
    const startParts = s.droneParts;
    s = stepSim(s, [{ type: 'set_drone_power', slotIndex: 1, powered: true }], false).state; // defense_1
    expect(s.droneParts).toBe(startParts - 1);
    const missile = makeIncomingProj(500, s.player, { interceptable: true });
    const withMissile: SimState = {
      ...s,
      projectiles: [missile],
      activeDrones: s.activeDrones.map((d) => ({ ...d, cooldownSec: 0 })),
    };
    const intercepted = runTicks(withMissile, 2);
    expect(intercepted.events.some((e) => e.kind === 'drone_intercept')).toBe(true);
    expect(intercepted.state.projectiles).toHaveLength(0);

    // 2. Combat I & II & Beam fire offensively
    let off = stepSim(s, [{ type: 'debug_trigger_drone_test' }], false).state;
    off = { ...off, activeDrones: off.activeDrones.map((d) => ({ ...d, cooldownSec: 0 })) };
    const fired = runTicks(off, 3);
    expect(fired.events.some((e) => e.kind === 'drone_fire')).toBe(true);
    expect(fired.events.some((e) => e.kind === 'drone_beam')).toBe(true);

    // 3. Shield Overcharger adds overshield & Hull Repair heals damaged hull
    let util = createInitialSimState(26, 'standard', 'carrier_a', 'combat');
    util = {
      ...util,
      enemy: { ...util.enemy!, weapons: [] },
      player: {
        ...util.player,
        hull: 22,
        drones: [
          { slotIndex: 0, blueprintId: 'shield_overcharger', powered: false, deployed: false, destroyedCooldownSec: 0 },
          { slotIndex: 1, blueprintId: 'hull_repair', powered: false, deployed: false, destroyedCooldownSec: 0 },
          { slotIndex: 2, blueprintId: 'sys_repair', powered: false, deployed: false, destroyedCooldownSec: 0 },
        ],
        systems: util.player.systems.map((sys) =>
          sys.id === 'drones' ? { ...sys, level: 6, reactorPower: 6 } : sys.id === 'weapons' ? { ...sys, damage: 1 } : sys,
        ),
      },
    };
    util = stepSim(
      util,
      [
        { type: 'set_drone_power', slotIndex: 0, powered: true },
        { type: 'set_drone_power', slotIndex: 1, powered: true },
        { type: 'set_drone_power', slotIndex: 2, powered: true },
      ],
      false,
    ).state;
    util = { ...util, activeDrones: util.activeDrones.map((d) => ({ ...d, cooldownSec: 0 })) };
    const afterUtil = runTicks(util, 4).state;
    expect(afterUtil.player.overshieldHp).toBeGreaterThanOrEqual(1);
    expect(afterUtil.player.hull).toBeGreaterThan(22);

    // 4. Boarding drone launches pod, breaches target room, and converts to interior combat drone
    let brd = createInitialSimState(27, 'standard', 'carrier_a', 'combat');
    brd = {
      ...brd,
      enemy: { ...brd.enemy!, weapons: [], crew: [] },
      playtest: { ...brd.playtest, godMode: true },
      player: {
        ...brd.player,
        drones: [{ slotIndex: 0, blueprintId: 'boarding', powered: false, deployed: false, destroyedCooldownSec: 0 }],
      },
    };
    brd = stepSim(brd, [{ type: 'set_drone_power', slotIndex: 0, powered: true }], false).state;
    const bPod = brd.activeDrones[0]!;
    expect(bPod.kind).toBe('boarding_pod');
    // Move pod close to impact point and tick arrival
    const nearLand: SimState = {
      ...brd,
      activeDrones: [{ ...bPod, pos: { prevX: bPod.targetPoint!.x - 1, prevY: bPod.targetPoint!.y, x: bPod.targetPoint!.x - 1, y: bPod.targetPoint!.y } }],
    };
    const landed = runTicks(nearLand, 2);
    expect(landed.state.activeDrones[0]?.kind).toBe('interior');
    expect(landed.state.enemy!.rooms.find((r) => r.id === bPod.roomId)!.tiles[0]!.breach).toBe(100);
  });

  it('Hacking launches pod, clamps enemy room doors, lets friendly boarders bypass, and drains targeted system on pulse', () => {
    let s = createInitialSimState(28, 'standard', 'psion_a', 'combat');
    const partsBefore = s.droneParts;
    s = stepSim(s, [{ type: 'activate_hacking', targetRoomId: 2 }], false).state; // Enemy Shields room 2
    expect(s.droneParts).toBe(partsBefore - 1);
    expect(s.hackingState.player?.phase).toBe('in_flight');

    // Advance until latched
    const latched = runTicks(s, 180).state;
    expect(latched.hackingState.player?.phase).toBe('latched');
    const doorToShields = latched.enemy!.doors.find((d) => d.id === 0)!;
    expect(doorToShields.hackLocked).toBe(true);

    // Enemy defenders cannot path out of hacked room; friendly hacker boarders bypass freely
    const enemyBp = getHullBlueprint(latched.enemy!.blueprintId);
    expect(findRoomPath(enemyBp, latched.enemy!.doors, 2, 0, false, false)).toHaveLength(0);
    expect(findRoomPath(enemyBp, latched.enemy!.doors, 2, 0, true, true).length).toBeGreaterThan(0);

    // Pulse drains enemy shield bubble
    expect(latched.enemy!.shieldBubbles).toBe(1);
    const pulsing = stepSim(latched, [{ type: 'activate_hacking' }], false).state;
    const drained = runTicks(pulsing, 30).state;
    expect(drained.enemy!.shieldBubbles).toBe(0);
  });

  it('Mind Control flips enemy crew to fight for player and counters mind control when cast on a controlled ally', () => {
    let s = createInitialSimState(29, 'standard', 'psion_a', 'combat');
    const targetId = s.enemy!.crew[0]!.id;
    const baseMax = s.enemy!.crew[0]!.maxHp;
    const controlled = stepSim(s, [{ type: 'activate_mind_control', targetCrewId: targetId }], false).state;
    const flipped = controlled.enemy!.crew.find((c) => c.id === targetId)!;
    expect(flipped.mindControlledSec).toBe(ACTIVE_SYSTEM_TIMINGS.mindControl.durationSecByLevel[1]);
    expect(flipped.maxHp).toBe(baseMax);

    // Counter-play: cast Mind Control on your own mind-controlled ally to cleanse immediately
    const allyId = s.player.crew[0]!.id;
    const allyMc: SimState = {
      ...s,
      player: {
        ...s.player,
        crew: s.player.crew.map((c) => (c.id === allyId ? { ...c, mindControlledSec: 12 } : c)),
      },
    };
    const cleansed = stepSim(allyMc, [{ type: 'activate_mind_control', targetCrewId: allyId }], false);
    expect(cleansed.events.some((e) => e.kind === 'mind_control_cleanse')).toBe(true);
    expect(cleansed.state.player.crew.find((c) => c.id === allyId)!.mindControlledSec).toBe(0);
  });

  it('Backup Battery supplies temporary +2/+4 power during Ion Storms and safely feeds cooldown-locked systems', () => {
    let s = createInitialSimState(30, 'standard', 'bastion_a', 'combat');
    s = { ...s, enemy: { ...s.enemy!, weapons: [] } };
    s = {
      ...s,
      player: {
        ...s.player,
        systems: [...s.player.systems, makeSystem('cloaking', 7, 2, 0)],
      },
    };
    // Enter Ion Storm (halves reactor 9 -> 4) and engage Backup Battery L2 (+4 amber bars)
    s = stepSim(s, [{ type: 'debug', action: { type: 'set_hazard', hazard: 'ion_storm' } }], false).state;
    expect(s.player.reactorFree).toBe(0);
    s = stepSim(s, [{ type: 'activate_battery' }], false).state;
    expect(s.player.batteryBonusFree).toBe(4);

    // Route 2 amber battery bars straight into Cloaking and engage cloak
    s = stepSim(
      s,
      [
        { type: 'adjust_system_power', systemId: 'cloaking', delta: 1 },
        { type: 'adjust_system_power', systemId: 'cloaking', delta: 1 },
        { type: 'activate_cloak' },
      ],
      false,
    ).state;
    expect(s.player.batteryBonusFree).toBe(2);
    const clkActive = s.player.systems.find((x) => x.id === 'cloaking')!;
    expect(clkActive.batteryPower).toBe(2);
    expect(clkActive.reactorPower).toBe(0);

    // Expire battery while cloaking is locked on cooldown -> battery bar sheds only after cloak cooldown ends with zero reactor leak
    const duringCooldown: SimState = {
      ...s,
      player: {
        ...s.player,
        systems: s.player.systems.map((sys) =>
          sys.id === 'backup_battery'
            ? { ...sys, activeTimerSec: 0, cooldownTimerSec: 20 }
            : sys.id === 'cloaking'
              ? { ...sys, activeTimerSec: 0, cooldownTimerSec: 0.1 }
              : sys,
        ),
      },
    };
    const afterLock = runTicks(duringCooldown, 12).state;
    expect(afterLock.player.systems.find((x) => x.id === 'cloaking')!.batteryPower).toBe(0);
    expect(afterLock.player.reactorFree).toBe(0);
  });
});
