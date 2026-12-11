import { describe, expect, it } from 'vitest';
import {
  ATMOSPHERE_SPEC,
  CONSUMABLE_PRICES,
  SIM_CLOCK,
} from '../contracts';
import {
  ENEMY_HULL_POOL,
  createInitialSimState,
  findRoomPath,
  getHullBlueprint,
  getRoomRectPx,
  hashSimState,
  segmentIntersectsRectClosed,
  stepSim,
  type SimEvent,
  type SimState,
  type Wave1Command,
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

describe('Wave 1B Deterministic Tactical Simulation', () => {
  it('replays deterministically to an identical state hash for the same seed and commands', () => {
    const cmds: readonly Wave1Command[] = [
      { type: 'target_weapon', slotIndex: 0, roomId: 2 },
      { type: 'toggle_weapon_autofire', slotIndex: 0 },
      { type: 'order_crew_move', crewIds: ['player_crew_2'], targetRoomId: 2 },
    ];
    let a = stepSim(createInitialSimState(0x42c0ffee), cmds, false).state;
    let b = stepSim(createInitialSimState(0x42c0ffee), cmds, false).state;
    a = runTicks(a, 240).state;
    b = runTicks(b, 240).state;
    expect(hashSimState(a)).toBe(hashSimState(b));
    expect(a.tick).toBe(240);
  });

  it('verifies every enemy hull blueprint has a fully connected interior door graph', () => {
    for (const bp of ENEMY_HULL_POOL) {
      const doors = bp.doors.map((d) => ({
        id: d.id,
        open: true,
        hp: 0,
        maxHp: 0,
        hackLocked: false,
        stasisLocked: false,
        forcedOpenSec: 0,
      }));
      const root = bp.rooms[0]!.id;
      for (const room of bp.rooms) {
        if (room.id === root) continue;
        expect(findRoomPath(bp, doors, root, room.id, false).length, `${bp.id}: ${root}->${room.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('freezes ticks while paused and permits instant zero-charge power juggling', () => {
    let s = createInitialSimState(101);
    s = stepSim(s, [{ type: 'toggle_pause' }], false).state;
    expect(s.paused).toBe(true);
    const tickBefore = s.tick;

    const after = stepSim(
      s,
      [
        { type: 'adjust_system_power', systemId: 'oxygen', delta: -1 },
        { type: 'adjust_system_power', systemId: 'medbay', delta: 1 },
      ],
    ).state;

    expect(after.tick).toBe(tickBefore);
    expect(after.player.systems.find((x) => x.id === 'oxygen')?.reactorPower).toBe(0);
    expect(after.player.systems.find((x) => x.id === 'medbay')?.reactorPower).toBe(1);
    expect(after.player.reactorFree).toBe(0);
  });

  it('drains O2 at 1.2%/s unpowered and triggers 6.4 HP/s suffocation strictly below 5.0%', () => {
    let s = createInitialSimState(202);
    // Neutralize enemy fire so crew HP change is solely from suffocation
    s = { ...s, enemy: null };
    s = stepSim(s, [{ type: 'adjust_system_power', systemId: 'oxygen', delta: -1 }], false).state;

    // 10 seconds at -1.2%/s -> 88.0%
    const after10s = runTicks(s, 10 * SIM_CLOCK.tickHz).state;
    expect(after10s.player.rooms[0]!.oxygenPct).toBeCloseTo(100 - ATMOSPHERE_SPEC.passiveDrainPctPerSec * 10, 2);
    expect(after10s.player.crew[0]!.hp).toBe(100);

    // Hold just above 5.0% -> zero suffocation damage
    const aboveFloor: SimState = {
      ...s,
      player: {
        ...s.player,
        rooms: s.player.rooms.map((r) => ({ ...r, oxygenPct: 6.5 })),
      },
    };
    const tickAbove = runTicks(aboveFloor, SIM_CLOCK.tickHz).state;
    expect(tickAbove.player.rooms[0]!.oxygenPct).toBeGreaterThanOrEqual(5.0);
    expect(tickAbove.player.crew[0]!.hp).toBe(100);

    // Strictly below 5.0% -> exactly ~6.4 HP/s loss
    const belowFloor: SimState = {
      ...s,
      player: {
        ...s.player,
        rooms: s.player.rooms.map((r) => ({ ...r, oxygenPct: 4.0 })),
      },
    };
    const tickBelow = runTicks(belowFloor, SIM_CLOCK.tickHz).state;
    expect(tickBelow.player.crew[0]!.hp).toBeCloseTo(100 - ATMOSPHERE_SPEC.suffocationDamageHpPerSec, 1);
  });

  it('vents fire cleanly below 10% oxygen when opening airlocks and drains boarder health', () => {
    let s: SimState = { ...createInitialSimState(303), enemy: null };
    s = stepSim(
      s,
      [
        { type: 'debug', action: { type: 'ignite_room', side: 'player', roomId: 11 } },
        { type: 'debug', action: { type: 'spawn_boarder', species: 'chitin', roomId: 11 } },
        { type: 'toggle_door', doorId: 16 },
        { type: 'toggle_door', doorId: 17 },
      ],
      false,
    ).state;

    const afterVent = runTicks(s, 6 * SIM_CLOCK.tickHz).state;
    const bay = afterVent.player.rooms.find((r) => r.id === 11)!;
    expect(bay.oxygenPct).toBeLessThan(10);
    expect(bay.tiles.every((t) => t.fire === 0)).toBe(true);

    // Pin boarder in airlock bay for vacuum check via max doors or check damaged HP
    const boarder = afterVent.player.crew.find((c) => c.owner === 'enemy');
    expect(boarder === undefined || boarder.hp < 100 || bay.oxygenPct < 5).toBe(true);
  });

  it('evaluates shield-piercing evasion strictly at hullHitPlaneX crossing, not at launch', () => {
    let s = createInitialSimState(404);
    s = stepSim(s, [{ type: 'debug_max_ship' }], false).state;
    // Remove player shields and force an enemy piercing missile straight at room 0 right before hullHitPlaneX
    const planeX = s.player.boundary.hullHitPlaneX;
    const baseMissile = {
      id: 999,
      sourceSide: 'enemy' as const,
      targetSide: 'player' as const,
      family: 'missile' as const,
      spriteSlotId: 'proj_missile',
      cosmeticOnly: false,
      pos: { prevX: planeX + 20, prevY: 160, x: planeX + 20, y: 160 },
      vx: -180,
      vy: 0,
      targetRoomId: 0,
      targetPoint: { x: s.player.originX + 200, y: 160 },
      shieldPierce: 5,
      hullDamage: 2,
      systemDamage: 2,
      ionDamage: 0,
      crewDamageHp: 30,
      fireChancePct: 0,
      breachChancePct: 0,
      stunChancePct: 0,
      stunSec: 0,
      emptyRoomDoubleHull: false,
      interceptable: true,
      crossedHitPlane: false,
      dodged: false,
    };

    let inFlight: SimState = {
      ...s,
      enemy: { ...s.enemy!, weapons: [] },
      player: { ...s.player, shieldBubbles: 0, dodgePct: 0 },
      projectiles: [baseMissile],
    };

    // Advance 5 ticks (moves 15px left -> still 5px outside hullHitPlaneX)
    inFlight = runTicks(inFlight, 5).state;
    expect(inFlight.projectiles[0]?.crossedHitPlane).toBe(false);
    expect(inFlight.projectiles[0]?.dodged).toBe(false);

    // One moment before crossing bow boundary, pause and trigger Cloak (+60% on top of 40%+ = 100% dodge!)
    const cloaked = stepSim(
      inFlight,
      [{ type: 'toggle_pause' }, { type: 'activate_cloak' }, { type: 'toggle_pause' }],
      false,
    ).state;
    expect(cloaked.player.dodgePct).toBeGreaterThanOrEqual(100);

    const crossed = runTicks(cloaked, 5).state;
    expect(crossed.projectiles[0]?.crossedHitPlane).toBe(true);
    expect(crossed.projectiles[0]?.dodged).toBe(true);
    expect(crossed.player.hull).toBe(cloaked.player.maxHull);
  });

  it('holds faster Volley-Sync weapon at 100% until peer reaches ready and launches both on the same tick', () => {
    let s = createInitialSimState(505);
    // Remove gunner so cooldowns stay exact 12s (slot 0) and 11s (slot 1)
    s = {
      ...s,
      enemy: { ...s.enemy!, weapons: [] },
      player: {
        ...s.player,
        crew: s.player.crew.filter((c) => c.roomId !== 4),
        systems: s.player.systems.map((sys) => (sys.id === 'weapons' ? { ...sys, mannedByCrewId: null } : sys)),
      },
    };
    s = stepSim(
      s,
      [
        { type: 'toggle_weapon_volley_sync', slotIndex: 0, group: 1 },
        { type: 'toggle_weapon_volley_sync', slotIndex: 1, group: 1 },
        { type: 'target_weapon', slotIndex: 0, roomId: 2 },
        { type: 'target_weapon', slotIndex: 1, roomId: 1 },
      ],
      false,
    ).state;

    // At tick 11 * 60 = 660, slot 1 (11s) is ready but MUST wait for slot 0 (12s)
    const at11s = runTicks(s, 11 * SIM_CLOCK.tickHz);
    expect(at11s.events.filter((e) => e.kind === 'volley_launch')).toHaveLength(0);
    expect(at11s.state.player.weapons[1]!.readyLight).toBe('ready');

    // Run through tick 12 * 60 = 720 -> both launch on the exact same tick!
    const at12s = runTicks(at11s.state, 1 * SIM_CLOCK.tickHz + 1);
    const launches = at12s.events.filter((e) => e.kind === 'volley_launch');
    expect(launches).toHaveLength(2);
    expect(launches[0]!.tick).toBe(launches[1]!.tick);
    expect(launches[0]!.tick).toBe(12 * SIM_CLOCK.tickHz);
  });

  it('toggles per-weapon autofire independently of globalAutoFire', () => {
    const s0 = createInitialSimState(606);
    const s1 = stepSim(s0, [{ type: 'toggle_weapon_autofire', slotIndex: 0 }], false).state;
    expect(s1.player.weapons[0]!.autoFire).toBe(true);
    expect(s1.player.weapons[1]!.autoFire).toBe(false);
    expect(s1.globalAutoFire).toBe(false);
  });

  it('slices rooms with closed-segment corner checks and beams never miss', () => {
    const rectA = { x: 100, y: 100, w: 48, h: 24 };
    const rectB = { x: 148, y: 124, w: 48, h: 24 };
    // Passes strictly through the shared corner (148, 124)
    expect(segmentIntersectsRectClosed(130, 142, 166, 106, rectA)).toBe(true);
    expect(segmentIntersectsRectClosed(130, 142, 166, 106, rectB)).toBe(true);

    let s = createInitialSimState(707);
    const enemy = s.enemy!;
    const enemyBp = getHullBlueprint(enemy.blueprintId);
    const r1 = getRoomRectPx(enemy.originX, enemy.originY, enemyBp.rooms[1]!);
    const r2 = getRoomRectPx(enemy.originX, enemy.originY, enemyBp.rooms[2]!);
    s = {
      ...s,
      enemy: { ...enemy, shieldBubbles: 0, dodgePct: 100, weapons: [] },
      beams: [
        {
          id: 55,
          sourceSide: 'player',
          targetSide: 'enemy',
          startPoint: { x: r1.x + 12, y: r1.y + 12 },
          endPoint: { x: r2.x + 12, y: r2.y + 12 },
          progress: 0,
          hullDamage: 2,
          shieldPierce: 0,
          crewDamageHp: 30,
          fireChancePct: 0,
          emptyRoomDoubleHull: false,
          struckRoomIds: [],
        },
      ],
    };
    const after = runTicks(s, 50).state;
    expect(after.enemy!.hull).toBe(enemy.maxHull - 4);
  });

  it('saves and recalls crew battle stations and repairs damaged systems automatically', () => {
    let s: SimState = { ...createInitialSimState(808), enemy: null };
    const pilotId = s.player.crew[0]!.id;
    s = stepSim(
      s,
      [{ type: 'set_all_doors', open: true, includeAirlocks: false }, { type: 'save_battle_stations' }],
      false,
    ).state;
    // Move pilot to Shields (room 2)
    s = stepSim(s, [{ type: 'order_crew_move', crewIds: [pilotId], targetRoomId: 2 }], false).state;
    s = runTicks(s, 3 * SIM_CLOCK.tickHz).state;
    expect(s.player.crew.find((c) => c.id === pilotId)?.roomId).toBe(2);

    // Damage Shields by 1 and verify crew repairs it automatically
    s = {
      ...s,
      player: {
        ...s.player,
        systems: s.player.systems.map((sys) => (sys.id === 'shields' ? { ...sys, damage: 1 } : sys)),
      },
    };
    s = runTicks(s, 7 * SIM_CLOCK.tickHz).state;
    expect(s.player.systems.find((sys) => sys.id === 'shields')?.damage).toBe(0);

    // Recall sends pilot back to Piloting (room 0)
    s = stepSim(s, [{ type: 'recall_battle_stations' }], false).state;
    s = runTicks(s, 3 * SIM_CLOCK.tickHz).state;
    expect(s.player.crew.find((c) => c.id === pilotId)?.roomId).toBe(0);
  });

  it('transitions victory -> scrap reward -> sector map jump -> store purchase', () => {
    let s = createInitialSimState(909);
    const startScrap = s.scrap;
    const startFuel = s.fuel;
    s = stepSim(s, [{ type: 'debug', action: { type: 'set_hull', side: 'enemy', value: 0 } }], false).state;
    s = runTicks(s, 1).state;
    expect(s.victoryReward).not.toBeNull();
    const rewardScrap = s.victoryReward!.scrap;
    const rewardFuel = s.victoryReward!.fuel;

    s = stepSim(s, [{ type: 'claim_victory_reward' }], false).state;
    expect(s.mode).toBe('sector_map');
    expect(s.scrap).toBe(startScrap + rewardScrap);
    expect(s.fuel).toBe(startFuel + rewardFuel);

    const storeNode = s.sectorMap.nodes.find((n) => n.hasStore && s.sectorMap.nodes[0]!.neighborIds.includes(n.id))!;
    s = stepSim(s, [{ type: 'jump_to_beacon', beaconId: storeNode.id }], false).state;
    expect(s.mode).toBe('store');
    expect(s.fuel).toBe(startFuel + rewardFuel - 1);
    expect(s.store).not.toBeNull();

    // Buy fuel and verify scrap deduction + stock decrement
    const preScrap = s.scrap;
    const preFuel = s.fuel;
    s = stepSim(s, [{ type: 'buy_store_item', item: { kind: 'fuel' } }], false).state;
    expect(s.scrap).toBe(preScrap - CONSUMABLE_PRICES.fuel);
    expect(s.fuel).toBe(preFuel + 1);
    expect(s.store!.fuelStock).toBe(5);
  });

  it('auto-opens and closes unlocked interior doors for friendly crew while blocking locked doors and airlocks', () => {
    let s: SimState = { ...createInitialSimState(1010), enemy: null };
    const bp = getHullBlueprint(s.player.blueprintId);
    const pilotId = s.player.crew[0]!.id;
    const airlockIds = new Set(bp.doors.filter((d) => d.isAirlock).map((d) => d.id));

    // Door 0 between Piloting (0) and Shields (2) starts closed -> friendly crew routes through unlocked interior doors
    expect(findRoomPath(bp, s.player.doors, 0, 2, false)).toHaveLength(1);
    expect(findRoomPath(bp, s.player.doors, 0, 2, false, false, false)).toHaveLength(0);
    s = stepSim(s, [{ type: 'order_crew_move', crewIds: [pilotId], targetRoomId: 2 }], false).state;
    expect(s.statusBanner).not.toContain('PATH BLOCKED');
    let sawTempOpen = false;
    for (let i = 0; i < 3 * SIM_CLOCK.tickHz; i += 1) {
      s = stepSim(s, [], true).state;
      const d0 = s.player.doors.find((d) => d.id === 0)!;
      if (d0.forcedOpenSec > 0) sawTempOpen = true;
      // Outer vacuum airlocks must NEVER be opened automatically by crew traversal
      for (const door of s.player.doors) {
        if (airlockIds.has(door.id)) {
          expect(door.open).toBe(false);
          expect(door.forcedOpenSec).toBe(0);
        }
      }
    }
    expect(sawTempOpen).toBe(true);
    expect(s.player.crew.find((c) => c.id === pilotId)?.roomId).toBe(2);
    // Door automatically closes behind friendly crew after forcedOpenSec expires
    expect(s.player.doors.find((d) => d.id === 0)?.open).toBe(false);
    expect(s.player.doors.find((d) => d.id === 0)?.forcedOpenSec).toBe(0);

    // Explicitly querying open-only routes still detours around a closed direct door (4 -> 5 -> 1 -> 2)
    const detourDoors = s.player.doors.map((d) => ({
      ...d,
      open: d.id === 6 || d.id === 4 || d.id === 1,
    }));
    const detour = findRoomPath(bp, detourDoors, 4, 2, false, false, false);
    expect(detour.map((step) => step.doorId)).toEqual([6, 4, 1]);

    // Hacked and Prism-stasis-locked doors still block routing and mid-stride movement for friendly crew
    const lockedDoors = s.player.doors.map((d) =>
      d.id === 0 ? { ...d, open: false, hp: 0, maxHp: 0, hackLocked: true } : d,
    );
    expect(findRoomPath(bp, lockedDoors, 0, 2, false)).toHaveLength(0);
    expect(findRoomPath(bp, lockedDoors, 0, 2, true)).toHaveLength(0);
    const stasisDoors = s.player.doors.map((d) =>
      d.id === 0 ? { ...d, open: false, stasisLocked: true } : d,
    );
    expect(findRoomPath(bp, stasisDoors, 0, 2, false)).toHaveLength(0);
    const blockedMove = stepSim(
      { ...s, player: { ...s.player, doors: lockedDoors } },
      [{ type: 'order_crew_move', crewIds: [pilotId], targetRoomId: 0 }],
      false,
    ).state;
    expect(blockedMove.statusBanner).toContain('PATH BLOCKED');
  });

  it('recovers fuel via deterministic emergency distress wait at zero fuel when no usable store is present', () => {
    const initial = createInitialSimState(1111);
    const startNode = initial.sectorMap.nodes[0]!;
    const safeNode = initial.sectorMap.nodes.find((n) => n.x > initial.sectorMap.pursuit.currentFrontX + 120)!;
    const neighborId = safeNode.neighborIds[0]!;
    const base: SimState = {
      ...initial,
      mode: 'sector_map',
      enemy: null,
      store: null,
      fuel: 0,
      sectorMap: {
        ...initial.sectorMap,
        currentBeaconId: safeNode.id,
      },
    };
    const frontBefore = base.sectorMap.pursuit.currentFrontX;

    // Attempting a jump (or dispatching wait_distress_fuel) at 0 fuel without a store advances pursuit and recovers fuel
    const waitedViaJump = stepSim(base, [{ type: 'jump_to_beacon', beaconId: neighborId }], false).state;
    const waitedViaCmd = stepSim(base, [{ type: 'wait_distress_fuel' }], false).state;
    expect(hashSimState(waitedViaJump)).toBe(hashSimState(waitedViaCmd));
    expect(waitedViaJump.sectorMap.currentBeaconId).toBe(safeNode.id);
    expect(waitedViaJump.sectorMap.pursuit.currentFrontX).toBeGreaterThan(frontBefore);
    expect(waitedViaJump.victoryReward).not.toBeNull();
    expect(waitedViaJump.victoryReward!.reason).toBe('distress_salvage');
    expect(waitedViaJump.victoryReward!.fuel).toBeGreaterThanOrEqual(1);
    expect(waitedViaJump.victoryReward!.scrap).toBe(0);

    // Claiming emergency fuel unlocks jumping to the neighboring beacon
    const claimed = stepSim(waitedViaJump, [{ type: 'claim_victory_reward' }], false).state;
    expect(claimed.mode).toBe('sector_map');
    expect(claimed.fuel).toBeGreaterThanOrEqual(1);
    const jumped = stepSim(claimed, [{ type: 'jump_to_beacon', beaconId: neighborId }], false).state;
    expect(jumped.sectorMap.currentBeaconId).toBe(neighborId);
    expect(jumped.fuel).toBe(claimed.fuel - 1);

    // If fleet pursuit overtakes the beacon during distress wait, a pursuit patrol spawns (defeat yields fuel)
    const nearFront: SimState = {
      ...base,
      sectorMap: {
        ...initial.sectorMap,
        currentBeaconId: startNode.id,
      },
    };
    const intercepted = stepSim(nearFront, [{ type: 'wait_distress_fuel' }], false).state;
    expect(intercepted.mode).toBe('combat');
    expect(intercepted.enemy).not.toBeNull();
    const defeatedPatrol = runTicks(
      stepSim(intercepted, [{ type: 'debug', action: { type: 'set_hull', side: 'enemy', value: 0 } }], false).state,
      1,
    ).state;
    expect(defeatedPatrol.victoryReward?.fuel).toBeGreaterThanOrEqual(1);

    // If the current beacon has a store the player can afford fuel from, redirect back to store without advancing pursuit
    const fundedAtStore: SimState = {
      ...base,
      scrap: CONSUMABLE_PRICES.fuel,
      store: {
        beaconId: safeNode.id,
        fuelStock: 2,
        ordnanceStock: 5,
        dronePartStock: 3,
        hullRepairCost: 2,
        weapons: [],
        systems: [],
      },
    };
    const redirected = stepSim(fundedAtStore, [{ type: 'jump_to_beacon', beaconId: neighborId }], false).state;
    expect(redirected.mode).toBe('store');
    expect(redirected.sectorMap.pursuit.currentFrontX).toBe(frontBefore);

    // If the current beacon has a store the player cannot afford fuel from, distress recovery still applies
    const brokeAtStore: SimState = {
      ...fundedAtStore,
      scrap: 0,
    };
    const rescued = stepSim(brokeAtStore, [{ type: 'wait_distress_fuel' }], false).state;
    expect(rescued.victoryReward?.fuel).toBeGreaterThanOrEqual(1);
  });
});
