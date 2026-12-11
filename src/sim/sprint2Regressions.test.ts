import { describe, expect, it } from 'vitest';
import { SIM_CLOCK, SPECIES_SPECS } from '../contracts';
import {
  canPlayerOpenJumpMap,
  computeWarpChargeRatePerSec,
  createInitialSimState,
  createRng,
  generateSectorMap,
  generateStoreInventory,
  getHullBlueprint,
  stepSim,
  type SimEvent,
  type SimState,
  type Wave1Command,
} from './index';

function runCmds(initial: SimState, cmds: readonly Wave1Command[], evs?: SimEvent[]): SimState {
  let state = initial;
  for (const cmd of cmds) {
    const res = stepSim(state, [cmd], false);
    state = res.state;
    if (evs) evs.push(...res.events);
  }
  return state;
}

function runTicks(initial: SimState, ticks: number, evs?: SimEvent[]): SimState {
  let state = initial;
  for (let i = 0; i < ticks; i += 1) {
    const res = stepSim(state, [], true);
    state = res.state;
    if (evs) evs.push(...res.events);
  }
  return state;
}

describe('Sprint 2 Playtest Swarm Regressions (Locked Failing Seeds)', () => {
  it('P0 DUPLICATE_CREW_ID + P1 PRISM_LOCKDOWN_FAILED + P1 FERRIC_TOOK_VACUUM_DAMAGE (seeds 202601, 250561, 255633, 374418): guarantees unique crew IDs across store hire, events, and species spawns', () => {
    // 1. Pure-gameplay Jump 1 Store crew hire on wraith_a (seed 202601) and 4-crew cutter_a (seed 250561)
    for (const [seed, hullId] of [
      [202601, 'wraith_a'],
      [250561, 'cutter_a'],
    ] as const) {
      let s = createInitialSimState(seed, 'standard', hullId, 'hangar', true);
      s = runCmds(s, [
        { type: 'launch_hangar_ship' },
        { type: 'debug', action: { type: 'grant_scrap', amount: 200 } },
        { type: 'open_sector_map' },
      ]);
      const storeNode = s.sectorMap.nodes.find(
        (n) => n.hasStore && s.sectorMap.nodes[0]!.neighborIds.includes(n.id),
      )!;
      s = runCmds(s, [
        { type: 'jump_to_beacon', beaconId: storeNode.id },
        { type: 'buy_store_item', item: { kind: 'crew', index: 0 } },
        { type: 'buy_store_item', item: { kind: 'crew', index: 1 } },
      ]);
      const ids = s.player.crew.map((c) => c.id);
      expect(new Set(ids).size, `${hullId} seed ${seed}: ${ids.join(',')}`).toBe(ids.length);
    }

    // 2. Prism lockdown after spawning Prism on vanguard_a (seed 255633)
    let prismState = createInitialSimState(255633, 'standard', 'vanguard_a', 'combat', false);
    prismState = runCmds(prismState, [{ type: 'debug_spawn_species', species: 'prism' }]);
    const prismIds = prismState.player.crew.map((c) => c.id);
    expect(new Set(prismIds).size).toBe(prismIds.length);
    const prism = prismState.player.crew.find((c) => c.species === 'prism')!;
    prismState = runCmds(prismState, [{ type: 'activate_crew_ability', crewId: prism.id }]);
    expect(prismState.player.rooms.find((r) => r.id === prism.roomId)!.stasisLockSec).toBe(12);

    // 3. Ferric vacuum immunity after spawning Ferric on bastion_a (seed 374418)
    let ferricState = createInitialSimState(374418, 'standard', 'bastion_a', 'combat', false);
    ferricState = runCmds(ferricState, [{ type: 'debug_spawn_species', species: 'ferric' }]);
    const ferric = ferricState.player.crew.find((c) => c.species === 'ferric')!;
    expect(new Set(ferricState.player.crew.map((c) => c.id)).size).toBe(ferricState.player.crew.length);
    ferricState = {
      ...ferricState,
      enemy: { ...ferricState.enemy!, weapons: [] },
      player: {
        ...ferricState.player,
        rooms: ferricState.player.rooms.map((r) => (r.id === ferric.roomId ? { ...r, oxygenPct: 0 } : r)),
      },
    };
    const hpBefore = ferricState.player.crew.find((c) => c.id === ferric.id)!.hp;
    ferricState = runTicks(ferricState, 90);
    const hpAfter = ferricState.player.crew.find((c) => c.id === ferric.id)!.hp;
    expect(hpAfter).toBe(hpBefore);
  });

  it('P0 GHOST_STORE_MODAL & STALE_STORE_ACROSS_BEACONS (seed 400400, vanguard_a): clears store state when jumping to visited or repair beacons', () => {
    let s = createInitialSimState(400400, 'standard', 'vanguard_a', 'combat', true);
    const b1Store = s.sectorMap.nodes.find((n) => n.id === 's0_b1')!;
    const b4 = s.sectorMap.nodes.find((n) => n.id === 's0_b4')!;
    const b7Store = s.sectorMap.nodes.find((n) => n.id === 's0_b7')!;

    s = runCmds(s, [
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: b1Store.id },
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: b4.id },
    ]);
    if (s.mode === 'event' && s.activeEvent) {
      const idx = s.activeEvent.choices.findIndex((c) => c.eligible);
      s = runCmds(s, [
        { type: 'select_event_choice', choiceIndex: idx },
        { type: 'continue_event' },
      ]);
    }
    if (s.enemy) {
      s = { ...s, enemy: { ...s.enemy, hull: 0 } };
      s = runTicks(s, 1);
      if (s.victoryReward) s = runCmds(s, [{ type: 'claim_victory_reward' }]);
    }
    if (s.mode !== 'sector_map') s = runCmds(s, [{ type: 'open_sector_map' }]);

    // Jump to store at b7, then backtrack to visited non-store beacon b4
    s = runCmds(s, [
      { type: 'jump_to_beacon', beaconId: b7Store.id },
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: b4.id },
    ]);
    expect(s.sectorMap.currentBeaconId).toBe(b4.id);
    expect(s.store).toBeNull();

    // Opening SHIP [U] and pressing Esc must NEVER resurrect a ghost store modal from b7
    s = runCmds(s, [{ type: 'open_ship_upgrade' }, { type: 'close_overlay_screen' }]);
    expect(s.mode).toBe('combat');
    expect(s.store).toBeNull();
  });

  it('P0 ZOMBIE_ZERO_CREW_PLAY & ALL_BOARDERS_LOST_ON_HULL_KILL (seed 123857): clones boarders when Clone Bay operational and defeats cleanly when 0 crew survive', () => {
    // Scenario A: cutter_a with intact Clone Bay L1 destroys enemy hull while all 4 crew are aboard enemy
    let cutter = createInitialSimState(123857, 'standard', 'cutter_a', 'combat', false);
    const cutterBp = getHullBlueprint(cutter.player.blueprintId);
    const tlpRoom = cutterBp.rooms.find((r) => r.systemId === 'teleporter')!;
    cutter = {
      ...cutter,
      player: { ...cutter.player, crew: cutter.player.crew.map((c) => ({ ...c, roomId: tlpRoom.id })) },
      enemy: { ...cutter.enemy!, hull: 1, weapons: [] },
    };
    const evsA: SimEvent[] = [];
    cutter = runCmds(
      cutter,
      [{ type: 'activate_teleporter', mode: 'send', sourceRoomId: tlpRoom.id, targetRoomId: 2 }],
      evsA,
    );
    expect(cutter.player.crew).toHaveLength(0);
    cutter = { ...cutter, enemy: { ...cutter.enemy!, hull: 0 } };
    cutter = runTicks(cutter, 1, evsA);
    cutter = runCmds(cutter, [{ type: 'claim_victory_reward' }], evsA);
    expect(cutter.mode).toBe('sector_map');
    expect(cutter.player.crew).toHaveLength(4);
    expect(evsA.filter((e) => e.kind === 'clone_revived')).toHaveLength(4);

    // Scenario B: cutter_a with Clone Bay damaged to 0 cap and 0 living crew -> defeat ('crew') on claim
    let brokenClone = createInitialSimState(123857, 'standard', 'cutter_a', 'combat', false);
    const queuedCrew = brokenClone.player.crew[0]!;
    brokenClone = {
      ...brokenClone,
      player: {
        ...brokenClone.player,
        crew: [],
        systems: brokenClone.player.systems.map((sys) =>
          sys.id === 'clone_bay' ? { ...sys, damage: sys.level } : sys,
        ),
      },
      cloneQueue: {
        player: [{ crew: queuedCrew, progressSec: 2, durationSec: 12 }],
        enemy: [],
      },
      enemy: { ...brokenClone.enemy!, hull: 0 },
    };
    brokenClone = runTicks(brokenClone, 1);
    expect(brokenClone.victoryReward).not.toBeNull();
    brokenClone = runCmds(brokenClone, [{ type: 'claim_victory_reward' }]);
    expect(brokenClone.mode).toBe('defeat');
    expect(brokenClone.paused).toBe(true);
    expect(brokenClone.runStats.defeatReason).toBe('crew');
    expect(brokenClone.runStats.crewLost).toBeGreaterThanOrEqual(1);

    // Scenario C: hull without Clone Bay (vanguard_a with Medbay + debug teleporter) loses all boarders on hull kill -> defeat ('crew')
    let noClone = createInitialSimState(123857, 'standard', 'vanguard_a', 'combat', false);
    noClone = runCmds(noClone, [{ type: 'debug_grant_all_systems' }]);
    const vBp = getHullBlueprint(noClone.player.blueprintId);
    const vTlp = noClone.player.systems.find((sys) => sys.id === 'teleporter')!;
    const vTlpRoom = vBp.rooms.find((r) => r.id === vTlp.roomId)!;
    noClone = {
      ...noClone,
      player: { ...noClone.player, crew: noClone.player.crew.map((c) => ({ ...c, roomId: vTlpRoom.id })) },
      enemy: { ...noClone.enemy!, hull: 1, weapons: [] },
    };
    noClone = runCmds(noClone, [
      { type: 'activate_teleporter', mode: 'send', sourceRoomId: vTlpRoom.id, targetRoomId: 2 },
    ]);
    noClone = { ...noClone, enemy: { ...noClone.enemy!, hull: 0 } };
    noClone = runTicks(noClone, 1);
    noClone = runCmds(noClone, [{ type: 'claim_victory_reward' }]);
    expect(noClone.mode).toBe('defeat');
    expect(noClone.runStats.defeatReason).toBe('crew');
    expect(noClone.runStats.crewLost).toBe(3);
  });

  it('P1 STORE_SYSTEMS (seeds 202601 & 400400): Wraith Needle sees and installs Shields, Psion Frigate sees Sensors, and 3-slot weapon full banner shows [3/3]', () => {
    // 1. Wraith A visiting Sector 1 Store is reliably offered Shields + a second unowned system (NOT owned Cloaking)
    let wraith = createInitialSimState(202601, 'standard', 'wraith_a', 'combat', true);
    wraith = runCmds(wraith, [
      { type: 'debug', action: { type: 'grant_scrap', amount: 600 } },
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: 's0_b1' },
    ]);
    expect(wraith.mode).toBe('store');
    const offeredIds = wraith.store!.systems.map((x) => x.systemId);
    expect(offeredIds).toHaveLength(2);
    expect(offeredIds[0]).toBe('shields');
    expect(offeredIds).not.toContain('cloaking');

    // Buying Shields installs Shields L2 on Wraith A cleanly
    wraith = runCmds(wraith, [{ type: 'buy_store_item', item: { kind: 'system', index: 0 } }]);
    expect(wraith.player.systems.some((sys) => sys.id === 'shields' && sys.level === 2)).toBe(true);

    // 2. 3-slot hull weapon full banner reports [3/3] instead of [4/4]
    wraith = runCmds(wraith, [
      { type: 'buy_store_item', item: { kind: 'weapon', index: 0 } },
      { type: 'buy_store_item', item: { kind: 'weapon', index: 1 } },
    ]);
    expect(wraith.player.weapons).toHaveLength(3);
    expect(wraith.statusBanner).toBe('WEAPON BAYS FULL [3/3]');

    // 3. Across 50 generated stores: shields, sensors, and rotating systems appear (cloaking not hardcoded in slot 0)
    const seenDefault = new Set<string>();
    const seenSlot0 = new Set<string>();
    const seenPsion = new Set<string>();
    const psionOwned = createInitialSimState(400400, 'standard', 'psion_a', 'combat', true).player.systems.map(
      (s) => s.id,
    );
    for (let k = 0; k < 50; k += 1) {
      const inv = generateStoreInventory(`s${k % 7}_b1`, k % 7, createRng(99000 + k)).store;
      inv.systems.forEach((sys) => seenDefault.add(sys.systemId));
      seenSlot0.add(inv.systems[0]!.systemId);
      const pInv = generateStoreInventory(`s${k % 7}_b1`, k % 7, createRng(99000 + k), psionOwned).store;
      pInv.systems.forEach((sys) => seenPsion.add(sys.systemId));
    }
    expect(seenDefault.has('shields')).toBe(true);
    expect(seenDefault.has('sensors')).toBe(true);
    expect(seenSlot0.size).toBeGreaterThan(1);
    expect(seenPsion.has('sensors')).toBe(true);
    expect(seenPsion.has('shields')).toBe(false);
  });

  it('P1 AETHER_DEATH_BURST_DROPPED_ON_BOARDING_DRONE (seed 115938): boarding drone absorbs full Aether death burst and enters rebuild cooldown if destroyed', () => {
    const setupBurst = (droneHp: number) => {
      let ds = createInitialSimState(115938, 'standard', 'carrier_a', 'combat', false);
      const ae = { ...ds.enemy!.crew[0]!, id: 'enemy_ae', species: 'aether' as const, hp: 0.2, maxHp: 70, roomId: 2 };
      const keep = { ...ds.enemy!.crew[1]!, roomId: 0, hp: 100 };
      ds = {
        ...ds,
        enemy: { ...ds.enemy!, weapons: [], crew: [ae, keep] },
        player: {
          ...ds.player,
          drones: [{ slotIndex: 0, blueprintId: 'boarding', powered: false, deployed: false, destroyedCooldownSec: 0 }],
        },
      };
      ds = runCmds(ds, [{ type: 'set_drone_power', slotIndex: 0, powered: true }]);
      const pod = ds.activeDrones[0]!;
      ds = {
        ...ds,
        activeDrones: [
          { ...pod, kind: 'interior', aboardShip: 'enemy', roomId: 2, hp: droneHp, maxHp: 150, targetPoint: null, vx: 0, vy: 0 },
        ],
      };
      const evs: SimEvent[] = [];
      ds = runTicks(ds, 10, evs);
      return { ds, podId: pod.id, evs };
    };

    // Surviving boarding drone loses full 15 Aether burst damage
    const survive = setupBurst(150);
    expect(survive.evs.some((e) => e.kind === 'aether_death_burst')).toBe(true);
    const remainingHp = survive.ds.activeDrones.find((d) => d.id === survive.podId)!.hp;
    expect(remainingHp).toBeLessThanOrEqual(150 - SPECIES_SPECS.aether.deathBurstDamage);

    // Low-HP boarding drone killed by Aether burst is removed and enters 10s rebuild cooldown
    const lethal = setupBurst(10);
    expect(lethal.evs.some((e) => e.kind === 'aether_death_burst')).toBe(true);
    expect(lethal.ds.activeDrones.find((d) => d.id === lethal.podId)).toBeUndefined();
    expect(lethal.ds.player.drones[0]!.deployed).toBe(false);
    expect(lethal.ds.player.drones[0]!.powered).toBe(false);
    expect(lethal.ds.player.drones[0]!.destroyedCooldownSec).toBeGreaterThan(9);
  });

  it('P2 regressions (seeds 131776, 331976, 408319, 500631): Clone DNA loss increments crewLost, cancelling overtaken-exit tree keeps ASB combat, J from SHIP [U] opens map, and 0 dead-end sector beacons', () => {
    // 1. CLONE_DNA_LOSS_NOT_COUNTED_IN_CREW_LOST (seed 131776)
    let dna = createInitialSimState(131776, 'standard', 'cutter_a', 'combat', false);
    dna = {
      ...dna,
      enemy: null,
      player: {
        ...dna.player,
        systems: dna.player.systems.map((sys) => (sys.id === 'clone_bay' ? { ...sys, reactorPower: 0 } : sys)),
        crew: dna.player.crew.map((c, idx) => (idx === 0 ? { ...c, roomId: 9, hp: 0.1 } : c)),
        rooms: dna.player.rooms.map((r) => (r.id === 9 ? { ...r, oxygenPct: 0 } : r)),
      },
    };
    const dnaEvs: SimEvent[] = [];
    dna = runTicks(dna, Math.ceil(3.5 * SIM_CLOCK.tickHz), dnaEvs);
    expect(dnaEvs.some((e) => e.kind === 'clone_dna_lost')).toBe(true);
    expect(dna.runStats.crewLost).toBe(1);

    // 2. OVERTAKEN_EXIT_CANCEL_TREE_DESPAWNS_ASB_ENEMY (seed 331976)
    let asb = createInitialSimState(331976, 'standard', 'carrier_a', 'combat', false);
    const exitNode = asb.sectorMap.nodes.find((n) => n.isExit)!;
    const prevId = exitNode.neighborIds[0]!;
    const pilotRoom = asb.player.systems.find((x) => x.id === 'piloting')!.roomId;
    const engRoom = asb.player.systems.find((x) => x.id === 'engines')!.roomId;
    asb = {
      ...asb,
      mode: 'sector_map',
      enemy: null,
      sectorMap: {
        ...asb.sectorMap,
        currentBeaconId: prevId,
        nodes: asb.sectorMap.nodes.map((n) => (n.id === exitNode.id ? { ...n, overtaken: true } : n)),
      },
      player: {
        ...asb.player,
        reactorTotal: 18,
        systems: asb.player.systems.map((sys) => (sys.id === 'engines' ? { ...sys, level: 6, reactorPower: 6 } : sys)),
        crew: asb.player.crew.map((c, idx) =>
          idx === 0 ? { ...c, roomId: pilotRoom } : idx === 1 ? { ...c, roomId: engRoom } : c,
        ),
      },
    };
    asb = runCmds(asb, [{ type: 'jump_to_beacon', beaconId: exitNode.id }]);
    asb = { ...asb, enemy: { ...asb.enemy!, weapons: [] } };
    expect(computeWarpChargeRatePerSec(asb.player)).toBeGreaterThan(2.0);
    asb = runTicks(asb, Math.round(17.5 * SIM_CLOCK.tickHz));
    expect(canPlayerOpenJumpMap(asb)).toBe(true);
    const tree = runCmds(asb, [
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: exitNode.id },
    ]);
    expect(tree.mode).toBe('sector_tree');
    // Backing out via Esc twice must preserve the live ASB hazard and hostile ship
    const cancelled = runCmds(tree, [{ type: 'close_overlay_screen' }, { type: 'close_overlay_screen' }]);
    expect(cancelled.mode).toBe('combat');
    expect(cancelled.enemy).not.toBeNull();
    expect(cancelled.hazard).toBe('anti_ship_battery');

    // 3. J_FROM_SHIP_UPGRADE_CLOSES_INSTEAD_OF_OPENING_MAP (seed 408319)
    let up = createInitialSimState(408319, 'standard', 'bastion_a', 'combat', true);
    up = runCmds(up, [{ type: 'open_ship_upgrade' }, { type: 'open_sector_map' }]);
    expect(up.mode).toBe('sector_map');

    // 4. SECTOR_MAP_DEAD_END_BEACON (seed 500631 + 2,000 generated maps): zero dead ends and all edges within jumpRadiusPx
    for (let i = 0; i < 2000; i += 1) {
      const seed = i === 0 ? 500631 : 500631 + i * 31;
      const gen = generateSectorMap(i % 8, createRng(seed));
      const nodes = gen.map.nodes;
      const byId = new Map(nodes.map((n) => [n.id, n]));
      for (const n of nodes) {
        for (const nbId of n.neighborIds) {
          const nb = byId.get(nbId)!;
          expect(Math.hypot(nb.x - n.x, nb.y - n.y)).toBeLessThanOrEqual(gen.map.jumpRadiusPx + 1e-6);
        }
        if (!n.isStart && !n.isExit) {
          const forward = n.neighborIds.filter((nbId) => byId.get(nbId)!.x > n.x + 25);
          expect(forward.length, `seed ${seed} node ${n.id}`).toBeGreaterThanOrEqual(1);
        }
      }
    }
  });
});
