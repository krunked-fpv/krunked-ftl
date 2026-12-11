import { describe, expect, it } from 'vitest';
import {
  DISPLAY_CONTRACT,
  HAZARD_TIMING_SPECS,
  HUD_LAYOUT,
  SECTOR_ECONOMY_SPEC,
  SIM_CLOCK,
} from '../contracts';
import { getPlaytestDrawerLayout } from '../render/hitTest';
import {
  BLUE_OPTION_SHOWCASE_EVENT_ID,
  EVENT_CATALOG,
  LONG_RANGE_SCANNER_ID,
  SECTOR_8_EXIT_HOOK_EVENT_ID,
  canPlayerOpenJumpMap,
  computeWarpChargeRatePerSec,
  createInitialSimState,
  generateStoreInventory,
  hasLongRangeScanner,
  isBeaconIntelVisible,
  stepSim,
  type SimEvent,
  type SimState,
} from './index';

function runTicks(initial: SimState, count: number): { readonly state: SimState; readonly events: SimEvent[] } {
  let state = initial;
  const events: SimEvent[] = [];
  for (let i = 0; i < count; i += 1) {
    const res = stepSim(state, [], true);
    state = res.state;
    events.push(...res.events);
  }
  return { state, events };
}

function countShipFires(ship: SimState['player']): number {
  let total = 0;
  for (const rm of ship.rooms) {
    for (const t of rm.tiles) {
      if (t.fire > 0) total += 1;
    }
  }
  return total;
}

describe('Wave 2C — All 5 Environmental Hazards', () => {
  it('Asteroid Field spawns periodic interceptable rocks blocked by shields and damaging unshielded enemy hull', () => {
    let s = createInitialSimState(202601);
    s = {
      ...s,
      player: { ...s.player, dodgePct: 0, weapons: [] },
      enemy: { ...s.enemy!, dodgePct: 0, weapons: [], shieldBubbles: 1 },
    };
    // Trigger unprimed asteroid field and advance past intervalMaxSec to verify deterministic periodic spawn
    s = stepSim(s, [{ type: 'debug', action: { type: 'set_hazard', hazard: 'asteroids' } }], false).state;
    const maxTicks = Math.ceil((HAZARD_TIMING_SPECS.asteroids.intervalMaxSec + 0.5) * SIM_CLOCK.tickHz);
    const spawned = runTicks(s, maxTicks);
    expect(spawned.events.filter((e) => e.kind === 'hazard_asteroid_spawn').length).toBeGreaterThanOrEqual(1);

    // Shielded impact is absorbed with zero hull damage
    let shielded = createInitialSimState(202602);
    shielded = {
      ...shielded,
      player: {
        ...shielded.player,
        shieldBubbles: 1,
        dodgePct: 0,
        systems: shielded.player.systems.map((sys) =>
          sys.id === 'engines' ? { ...sys, reactorPower: 0, mannedByCrewId: null } : sys,
        ),
        crew: shielded.player.crew.slice(0, 1).map((c) => ({ ...c, roomId: 8 })),
        weapons: [],
      },
      enemy: { ...shielded.enemy!, weapons: [] },
    };
    shielded = stepSim(shielded, [{ type: 'debug_spawn_asteroid', targetSide: 'player' }], false).state;
    const afterShieldHit = runTicks(shielded, 2 * SIM_CLOCK.tickHz);
    expect(afterShieldHit.events.some((e) => e.kind === 'shield_absorb')).toBe(true);
    expect(afterShieldHit.state.player.hull).toBe(shielded.player.maxHull);

    // Dropping enemy shields exposes enemy hull to asteroid damage
    let exposed = createInitialSimState(202603);
    exposed = {
      ...exposed,
      player: { ...exposed.player, weapons: [] },
      enemy: {
        ...exposed.enemy!,
        shieldBubbles: 0,
        maxShieldBubbles: 0,
        systems: exposed.enemy!.systems.map((sys) =>
          sys.id === 'shields' || sys.id === 'engines' ? { ...sys, reactorPower: 0, level: 0 } : sys,
        ),
        weapons: [],
      },
    };
    const startEnemyHull = exposed.enemy!.hull;
    exposed = stepSim(exposed, [{ type: 'debug_spawn_asteroid', targetSide: 'enemy' }], false).state;
    const afterEnemyHit = runTicks(exposed, 2 * SIM_CLOCK.tickHz);
    expect(afterEnemyHit.state.enemy!.hull).toBeLessThan(startEnemyHull);

    // Defense Drone I shoots down incoming asteroid
    let defended = createInitialSimState(202604, 'standard', 'carrier_a', 'combat');
    defended = { ...defended, enemy: { ...defended.enemy!, weapons: [] } };
    defended = stepSim(defended, [{ type: 'set_drone_power', slotIndex: 1, powered: true }], false).state;
    defended = runTicks(defended, SIM_CLOCK.tickHz).state;
    defended = stepSim(defended, [{ type: 'debug_spawn_asteroid', targetSide: 'player' }], false).state;
    const afterDef = runTicks(defended, 2 * SIM_CLOCK.tickHz);
    expect(afterDef.events.some((e) => e.kind === 'drone_intercept')).toBe(true);
  });

  it('Solar Flare telegraphs warning ratio and active shield bubbles monotonically mitigate fires and hull loss', () => {
    const runFlareAtBubbles = (bubbles: number) => {
      let s = createInitialSimState(202605);
      const neededBars = bubbles * 2;
      s = {
        ...s,
        hazard: 'solar_flare',
        hazardIntervalSec: 25,
        hazardTimerSec: 2.0,
        hazardWarningRatio: 0.6,
        player: {
          ...s.player,
          reactorTotal: Math.max(s.player.reactorTotal, neededBars + 2),
          shieldBubbles: bubbles,
          maxShieldBubbles: bubbles,
          systems: s.player.systems.map((sys) =>
            sys.id === 'shields' ? { ...sys, level: Math.max(sys.level, neededBars), reactorPower: neededBars } : sys,
          ),
          crew: s.player.crew.slice(0, 1).map((c) => ({ ...c, roomId: 8 })),
          weapons: [],
        },
        enemy: {
          ...s.enemy!,
          shieldBubbles: 0,
          maxShieldBubbles: 0,
          systems: s.enemy!.systems.map((sys) => (sys.id === 'shields' ? { ...sys, reactorPower: 0, level: 0 } : sys)),
          weapons: [],
          crew: s.enemy!.crew.slice(0, 1),
        },
      };
      const mid = runTicks(s, 30).state;
      expect(mid.hazardWarningRatio).toBeGreaterThan(0.6);
      const res = runTicks(mid, 100);
      expect(res.events.some((e) => e.kind === 'hazard_solar_flare')).toBe(true);
      return {
        hullLost: s.player.maxHull - res.state.player.hull,
        fires: countShipFires(res.state.player),
        enemyFires: countShipFires(res.state.enemy!),
      };
    };

    const r0 = runFlareAtBubbles(0);
    const r1 = runFlareAtBubbles(1);
    const r2 = runFlareAtBubbles(2);
    const r3 = runFlareAtBubbles(3);

    expect(r0.hullLost).toBe(1);
    expect(r0.fires).toBe(3);
    expect(r0.enemyFires).toBe(3);
    expect(r1.hullLost).toBe(0);
    expect(r1.fires).toBe(2);
    expect(r2.fires).toBe(1);
    expect(r3.fires).toBe(0);
  });

  it('Pulsar ion-locks raised shields while depowering shields before impact strictly avoids shield ion-lock', () => {
    const makePulsarState = (shieldsUp: boolean): SimState => {
      const base = createInitialSimState(202606);
      return {
        ...base,
        hazard: 'pulsar',
        hazardIntervalSec: 16,
        hazardTimerSec: 0.4,
        hazardWarningRatio: 0.88,
        player: {
          ...base.player,
          shieldBubbles: shieldsUp ? 1 : 0,
          dodgePct: 0,
          systems: base.player.systems.map((sys) => {
            if (sys.id === 'shields') return { ...sys, reactorPower: shieldsUp ? 2 : 0 };
            if (sys.id === 'engines') return { ...sys, reactorPower: 0 };
            return sys;
          }),
          crew: base.player.crew.slice(0, 1).map((c) => ({ ...c, roomId: 8 })),
          weapons: [],
        },
        enemy: { ...base.enemy!, shieldBubbles: 1, weapons: [], crew: base.enemy!.crew.slice(0, 1) },
      };
    };

    const raised = runTicks(makePulsarState(true), 40);
    const raisedShd = raised.state.player.systems.find((s) => s.id === 'shields')!;
    expect(raisedShd.ionLockSec).toBeGreaterThan(9.0);

    const dropped = runTicks(makePulsarState(false), 40);
    const droppedShd = dropped.state.player.systems.find((s) => s.id === 'shields')!;
    expect(droppedShd.ionLockSec).toBe(0);
    expect(dropped.events.some((e) => e.kind === 'hazard_pulsar' && e.detail.includes('shdLocked=0'))).toBe(true);
  });

  it('Nebula Ion Storm halves reactor power while Backup Battery stays fully usable and halves fleet pursuit', () => {
    let s = createInitialSimState(202607);
    s = stepSim(s, [{ type: 'debug_grant_all_systems' }], false).state;
    const totalReactor = s.player.reactorTotal;
    s = stepSim(s, [{ type: 'debug', action: { type: 'set_hazard', hazard: 'ion_storm' } }], false).state;
    const usedReactor = s.player.systems.reduce((sum, sys) => sum + sys.reactorPower, 0);
    expect(usedReactor + s.player.reactorFree).toBe(Math.floor(totalReactor / 2));

    // Backup Battery L2 provides all +4 temporary bars unaffected by Ion Storm halving
    s = stepSim(s, [{ type: 'debug_trigger_battery_test' }], false).state;
    expect(s.player.batteryBonusFree).toBe(4);
    s = stepSim(s, [{ type: 'adjust_system_power', systemId: 'engines', delta: 1 }], false).state;
    expect(s.player.batteryBonusFree).toBe(3);

    // Jumping into an ion_storm beacon advances pursuit at 0.5x normal jump stride
    const start = s.sectorMap.nodes[0]!;
    const targetId = start.neighborIds[1]!;
    const baseMap = {
      ...s.sectorMap,
      nodes: s.sectorMap.nodes.map((n) => (n.id === targetId ? { ...n, hasStore: false, hazard: 'ion_storm' as const } : n)),
    };
    const ready: SimState = { ...s, enemy: null, sectorMap: baseMap, mode: 'sector_map' };
    const frontBefore = ready.sectorMap.pursuit.currentFrontX;
    const afterJump = stepSim(ready, [{ type: 'jump_to_beacon', beaconId: targetId }], false).state;
    const expectedHalf = Math.round(ready.sectorMap.pursuit.advancePerJumpPx * 0.5);
    expect(afterJump.sectorMap.pursuit.currentFrontX - frontBefore).toBe(expectedHalf);
  });

  it('Overtaken exit activates ASB artillery lock and L6+ manned Engines/Piloting charges jump drive before first ASB shot', () => {
    const base = createInitialSimState(202608);
    const exitNode = base.sectorMap.nodes.find((n) => n.isExit)!;
    const prevId = exitNode.neighborIds[0]!;
    const setup: SimState = {
      ...base,
      mode: 'sector_map',
      enemy: null,
      sectorMap: {
        ...base.sectorMap,
        currentBeaconId: prevId,
        nodes: base.sectorMap.nodes.map((n) => (n.id === exitNode.id ? { ...n, overtaken: true } : n)),
      },
      player: {
        ...base.player,
        reactorTotal: 16,
        systems: base.player.systems.map((sys) =>
          sys.id === 'engines' ? { ...sys, level: 6, reactorPower: 6 } : sys,
        ),
      },
    };
    let fastShip = stepSim(setup, [{ type: 'jump_to_beacon', beaconId: exitNode.id }], false).state;
    expect(fastShip.hazard).toBe('anti_ship_battery');
    expect(fastShip.hazardTimerSec).toBeGreaterThanOrEqual(HAZARD_TIMING_SPECS.anti_ship_battery.intervalMinSec);
    // Keep enemy passive so we isolate pure ASB vs jump drive charge timing
    fastShip = { ...fastShip, enemy: { ...fastShip.enemy!, weapons: [] } };
    expect(computeWarpChargeRatePerSec(fastShip.player)).toBeGreaterThan(2.35);

    // Advance 17.5s (< 18.0s min ASB shot): jump drive is fully charged with zero ASB fired
    const fastRes = runTicks(fastShip, Math.round(17.5 * SIM_CLOCK.tickHz));
    expect(fastRes.events.some((e) => e.kind === 'hazard_asb_fire')).toBe(false);
    expect(canPlayerOpenJumpMap(fastRes.state)).toBe(true);

    // Player can jump cleanly from the overtaken exit to the Sector Tree before first ASB impact
    const jumpedOut = stepSim(fastRes.state, [{ type: 'open_sector_map' }, { type: 'jump_to_beacon', beaconId: exitNode.id }], false).state;
    expect(jumpedOut.mode).toBe('sector_tree');

    // Low-engine ship (L2) cannot finish warp charge before the first ASB artillery launch (and ASB pierces 5 shields / 3 dmg / 100% breach)
    let slowShip = stepSim(
      {
        ...setup,
        player: {
          ...base.player,
          systems: base.player.systems.map((sys) =>
            sys.id === 'engines' ? { ...sys, level: 2, reactorPower: 2 } : sys,
          ),
        },
      },
      [{ type: 'jump_to_beacon', beaconId: exitNode.id }],
      false,
    ).state;
    slowShip = { ...slowShip, enemy: { ...slowShip.enemy!, weapons: [] } };
    const maxSlowTicks = Math.ceil((HAZARD_TIMING_SPECS.anti_ship_battery.intervalMaxSec + 0.5) * SIM_CLOCK.tickHz);
    let firedState: SimState | null = null;
    let curSlow = slowShip;
    for (let t = 0; t < maxSlowTicks; t += 1) {
      const step = stepSim(curSlow, [], true);
      curSlow = step.state;
      if (step.events.some((e) => e.kind === 'hazard_asb_fire')) {
        firedState = curSlow;
        break;
      }
    }
    expect(firedState).not.toBeNull();
    const asbProj = firedState!.projectiles.find((p) => p.spriteSlotId === 'proj_asb_slug');
    expect(asbProj).toBeDefined();
    expect(asbProj!.shieldPierce).toBe(5);
    expect(asbProj!.hullDamage).toBe(3);
    expect(asbProj!.breachChancePct).toBe(100);
    expect(canPlayerOpenJumpMap(firedState!)).toBe(false);
  });
});

describe('Wave 2C — Sector 1-8 Tree, Long-Range Scanner, Store & Event Engine', () => {
  it('builds a connected 8-sector branching tree and handles Sector 8 exit Wave 2D hook', () => {
    const s0 = createInitialSimState(202609);
    const cols = new Set(s0.sectorTree.nodes.map((n) => n.col));
    expect(cols.size).toBe(8);
    const cats = new Set(s0.sectorTree.nodes.map((n) => n.category));
    expect(cats.has('friendly')).toBe(true);
    expect(cats.has('hostile')).toBe(true);
    expect(cats.has('nebula')).toBe(true);

    // Traverse from Sector 1 to Sector 8 via forward links
    let cur = s0;
    for (let c = 0; c < 7; c += 1) {
      const node = cur.sectorTree.nodes.find((n) => n.id === cur.sectorTree.currentNodeId)!;
      expect(node.nextIds.length).toBeGreaterThanOrEqual(1);
      cur = stepSim(cur, [{ type: 'select_next_sector', nodeId: node.nextIds[0]! }], false).state;
      expect(cur.sectorIndex).toBe(c + 1);
    }

    // Reaching Sector 8 exit opens the Wave 2D Sovereign Dreadnought hook event
    const exit8 = cur.sectorMap.nodes.find((n) => n.isExit)!;
    const atPrev: SimState = {
      ...cur,
      enemy: null,
      sectorMap: { ...cur.sectorMap, currentBeaconId: exit8.neighborIds[0]! },
    };
    const hook = stepSim(atPrev, [{ type: 'jump_to_beacon', beaconId: exit8.id }], false).state;
    expect(hook.mode).toBe('event');
    expect(hook.activeEvent?.eventId).toBe(SECTOR_8_EXIT_HOOK_EVENT_ID);
  });

  it('reveals adjacent enemy/hazard beacon intel strictly when Long-Range Scanner is installed', () => {
    const s0 = createInitialSimState(202610);
    const adjId = s0.sectorMap.nodes[0]!.neighborIds.find((id) => !s0.sectorMap.nodes.find((n) => n.id === id)!.visited)!;
    expect(hasLongRangeScanner(s0)).toBe(false);
    expect(isBeaconIntelVisible(s0, adjId)).toBe(false);

    const sLrs = stepSim(s0, [{ type: 'debug_grant_scanner' }], false).state;
    expect(hasLongRangeScanner(sLrs)).toBe(true);
    expect(isBeaconIntelVisible(sLrs, adjId)).toBe(true);
    // Distant non-adjacent unvisited exit remains hidden even with scanner
    const exitId = sLrs.sectorMap.nodes.find((n) => n.isExit)!.id;
    expect(isBeaconIntelVisible(sLrs, exitId)).toBe(false);
  });

  it('scales store hull repairs by sector and sells drones, augments, and crew', () => {
    let s = createInitialSimState(202611);
    s = { ...s, scrap: 900 };
    const invS1 = generateStoreInventory('b1', 0, s.rng).store;
    const invS8 = generateStoreInventory('b1', 7, s.rng).store;
    expect(invS1.hullRepairCost).toBe(SECTOR_ECONOMY_SPEC.hullRepairCostBySector[0]);
    expect(invS8.hullRepairCost).toBe(SECTOR_ECONOMY_SPEC.hullRepairCostBySector[7]);
    expect(invS8.hullRepairCost).toBeGreaterThan(invS1.hullRepairCost);

    s = stepSim(s, [{ type: 'debug_jump_store' }], false).state;
    const crewBefore = s.player.crew.length;
    const dronesBefore = s.player.drones.length;
    s = stepSim(
      s,
      [
        { type: 'buy_store_item', item: { kind: 'drone', index: 0 } },
        { type: 'buy_store_item', item: { kind: 'augment', index: 0 } },
        { type: 'buy_store_item', item: { kind: 'crew', index: 0 } },
      ],
      false,
    ).state;
    expect(s.player.drones.length).toBe(dronesBefore + 1);
    expect(s.installedAugmentIds).toContain(LONG_RANGE_SCANNER_ID);
    expect(s.player.crew.length).toBe(crewBefore + 1);
  });

  it('matches blue options for crew species, unpowered L2+ systems, unpowered mounted weapons/drones, and scanner while excluding cargo', () => {
    // Verify catalog uniqueness & coverage across friendly, hostile, nebula, distress, quest
    const ids = new Set(EVENT_CATALOG.map((e) => e.id));
    expect(ids.size).toBe(EVENT_CATALOG.length);
    for (const cat of ['friendly', 'hostile', 'nebula', 'distress', 'quest'] as const) {
      expect(EVENT_CATALOG.filter((e) => e.category === cat).length).toBeGreaterThanOrEqual(2);
    }

    // Strip laser weapon into cargo and put defense_1 in cargo -> MUST NOT unlock blue options
    let s = createInitialSimState(202612);
    s = {
      ...s,
      player: { ...s.player, weapons: [], drones: [] },
      cargoWeaponIds: ['pulse_repeater_2'],
      cargoDroneIds: ['defense_1'],
    };
    const lockedEv = stepSim(s, [{ type: 'debug_open_blue_event', eventId: BLUE_OPTION_SHOWCASE_EVENT_ID }], false).state;
    expect(lockedEv.activeEvent!.choices.filter((c) => c.isBlue && c.eligible)).toHaveLength(0);

    // Attempting to click a locked blue choice is strictly rejected
    const rejected = stepSim(lockedEv, [{ type: 'select_event_choice', choiceIndex: 0 }], false).state;
    expect(rejected.activeEvent!.resolvedText).toBeNull();

    // Now install Vexil crew, unpowered Sensors L2, unpowered mounted laser, unpowered defense drone, and Long-Range Scanner
    let unlocked = stepSim(s, [{ type: 'debug_spawn_species', species: 'vexil' }], false).state;
    unlocked = stepSim(unlocked, [{ type: 'debug', action: { type: 'grant_weapon', weaponId: 'pulse_repeater_2' } }], false).state;
    unlocked = stepSim(unlocked, [{ type: 'debug_grant_drone', droneId: 'defense_1' }], false).state;
    unlocked = stepSim(unlocked, [{ type: 'debug_grant_scanner' }], false).state;
    unlocked = {
      ...unlocked,
      player: {
        ...unlocked.player,
        weapons: unlocked.player.weapons.map((w) => ({ ...w, powered: false })),
        drones: unlocked.player.drones.map((d) => ({ ...d, powered: false })),
        systems: unlocked.player.systems.map((sys) =>
          sys.id === 'sensors' ? { ...sys, level: 2, reactorPower: 0 } : sys,
        ),
      },
    };
    const opened = stepSim(unlocked, [{ type: 'debug_open_blue_event', eventId: BLUE_OPTION_SHOWCASE_EVENT_ID }], false).state;
    const eligibleBlues = opened.activeEvent!.choices.filter((c) => c.isBlue && c.eligible);
    expect(eligibleBlues).toHaveLength(5);

    // Execute blue choice 0 (Vexil crew) and advance via continue_event
    const scrapBefore = opened.scrap;
    const picked = stepSim(opened, [{ type: 'select_event_choice', choiceIndex: 0 }], false).state;
    expect(picked.activeEvent!.resolvedText).not.toBeNull();
    expect(picked.scrap).toBeGreaterThan(scrapBefore);
    const closed = stepSim(picked, [{ type: 'continue_event' }], false).state;
    expect(closed.activeEvent).toBeNull();

    // Lethal hull loss inside an event transitions directly to defeat upon continue_event
    const lowHull: SimState = { ...s, player: { ...s.player, hull: 2 }, playtest: { ...s.playtest, godMode: false } };
    const burning = stepSim(lowHull, [{ type: 'debug_open_blue_event', eventId: 'distress_burning_habitat' }], false).state;
    const scorched = stepSim(burning, [{ type: 'select_event_choice', choiceIndex: 3 }], false).state;
    expect(scorched.player.hull).toBe(0);
    const defeated = stepSim(scorched, [{ type: 'continue_event' }], false).state;
    expect(defeated.mode).toBe('defeat');
  });

  it('triggers dynamic surrender and slaver offers at low enemy hull and supports accept, ransom, and refuse', () => {
    let s = createInitialSimState(202613);
    s = { ...s, enemyIsSlaver: true, enemy: { ...s.enemy!, hull: 2 } };
    const offered = runTicks(s, 1);
    expect(offered.state.surrenderOffer).not.toBeNull();
    expect(offered.state.surrenderOffer!.isSlaver).toBe(true);
    expect(offered.state.surrenderOffer!.captiveSpecies).not.toBeNull();

    // Refuse resumes combat and does not immediately re-offer
    const refused = stepSim(offered.state, [{ type: 'respond_surrender', choice: 'refuse' }], false).state;
    expect(refused.surrenderOffer).toBeNull();
    expect(refused.paused).toBe(false);
    expect(runTicks(refused, 1).state.surrenderOffer).toBeNull();

    // Accept on slaver dilemma frees captive into player roster and awards scrap
    const crewBefore = offered.state.player.crew.length;
    const accepted = stepSim(offered.state, [{ type: 'respond_surrender', choice: 'accept' }], false).state;
    expect(accepted.player.crew.length).toBe(crewBefore + 1);
    expect(accepted.mode).toBe('sector_map');
  });

  it('awards higher scrap and elevated bonus drop rates for intact-hull crew kills vs hull destruction', () => {
    let hullScrapSum = 0;
    let crewScrapSum = 0;
    let hullDrops = 0;
    let crewDrops = 0;

    for (let i = 0; i < 40; i += 1) {
      const base = { ...createInitialSimState(3000 + i), surrenderOffered: true };
      const hullKill = runTicks({ ...base, enemy: { ...base.enemy!, hull: 0 } }, 1).state.victoryReward!;
      const crewKill = runTicks({ ...base, enemy: { ...base.enemy!, crew: [] } }, 1).state.victoryReward!;
      expect(hullKill.reason).toBe('hull_destroyed');
      expect(crewKill.reason).toBe('crew_eliminated');
      expect(crewKill.scrap).toBeGreaterThan(hullKill.scrap);
      hullScrapSum += hullKill.scrap;
      crewScrapSum += crewKill.scrap;
      if (hullKill.grantWeaponId || hullKill.grantDroneId || hullKill.grantAugmentId || hullKill.grantCrewSpecies) hullDrops += 1;
      if (crewKill.grantWeaponId || crewKill.grantDroneId || crewKill.grantAugmentId || crewKill.grantCrewSpecies) crewDrops += 1;
    }

    expect(crewScrapSum).toBeGreaterThan(hullScrapSum * 1.4);
    expect(crewDrops).toBeGreaterThan(hullDrops);
  });

  it('keeps expanded Wave 2C F9 Playtest Drawer controls inside 640x360 and advances sectors 1..8', () => {
    const drawer = getPlaytestDrawerLayout();
    expect(drawer.hazardButtons).toHaveLength(6);
    expect(drawer.eventButtons).toHaveLength(5);
    expect(drawer.panel.x).toBeGreaterThanOrEqual(0);
    expect(drawer.panel.x + drawer.panel.w).toBeLessThanOrEqual(DISPLAY_CONTRACT.logicalWidth);
    expect(drawer.panel.y + drawer.panel.h).toBeLessThanOrEqual(HUD_LAYOUT.bottomBar.y);

    let s = createInitialSimState(202614);
    s = stepSim(s, [{ type: 'debug_trigger_hazard', hazard: 'solar_flare', primed: true }], false).state;
    expect(s.hazard).toBe('solar_flare');
    expect(s.hazardWarningRatio).toBeGreaterThan(0);

    s = stepSim(s, [{ type: 'debug_advance_sector', targetSectorIndex: 7 }], false).state;
    expect(s.sectorIndex).toBe(7);
  });
});
