import { describe, expect, it } from 'vitest';
import type { CrewEntityState, RoomBlueprint, ShipRenderSnapshot } from '../contracts';
import {
  computeShipLayoutOrigin,
  createInitialSimState,
  getHullBlueprint,
  getTileFootPointPx,
  hashSimState,
  stepSim,
  type SimEvent,
  type SimState,
  type Wave1Command,
} from './index';

function placeCrewInRoom(
  ship: ShipRenderSnapshot,
  crew: CrewEntityState,
  room: RoomBlueprint,
  tileIndex: number,
): CrewEntityState {
  const pt = getTileFootPointPx(ship.originX, ship.originY, room, tileIndex);
  return {
    ...crew,
    roomId: room.id,
    tileIndex,
    pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
    pathWaypoints: [],
  };
}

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

function assertAllCrewTileIndexesInBounds(state: SimState, context: string): void {
  for (const ship of [state.player, state.enemy]) {
    if (!ship) continue;
    const bp = getHullBlueprint(ship.blueprintId);
    for (const c of ship.crew) {
      const room = bp.rooms.find((r) => r.id === c.roomId);
      expect(room, `${context}: crew ${c.id} has valid room ${c.roomId}`).toBeDefined();
      const maxTiles = room!.cols * room!.rows;
      expect(
        c.tileIndex >= 0 && c.tileIndex < maxTiles,
        `${context}: ${ship.side} crew ${c.id} tileIndex=${c.tileIndex} out of [0,${maxTiles - 1}] in room ${c.roomId} (${room!.cols}x${room!.rows})`,
      ).toBe(true);
    }
  }
}

describe('Sprint 3 Playtest Swarm Regressions (Locked Failing Seeds)', () => {
  it('P0 PHANTOM_ENEMY_BOARDER_AFTER_RUN_END (seeds 310000, 341676): strips enemy boarders, restores mind-controlled crew, clears surges, and records fallen player boarders cleanly on Phase 3 Victory', () => {
    for (const seed of [310000, 341676]) {
      let s = createInitialSimState(seed, 'standard', 'vanguard_a', 'combat', false);
      s = runCmds(s, [
        { type: 'debug_warp_sector8_citadel' },
        { type: 'debug_trigger_boss_surge', phase: 3, surgeKind: 'laser_volley' },
      ]);
      expect(s.isBossEncounter).toBe(true);
      expect(s.flagship.phase).toBe(3);

      const playerBp = getHullBlueprint(s.player.blueprintId);
      const standardOrigin = computeShipLayoutOrigin('player', playerBp, false);
      const targetCrew = s.player.crew[0]!;
      const boarderTemplate = s.enemy!.crew[0]!;
      const playerBoarder = s.player.crew[1]!;

      // Inject an enemy boarder onto the player ship, mind-control one player crew, and place one player boarder aboard Phase 3.
      s = {
        ...s,
        mindControlBonusByCrewId: { [targetCrew.id]: { bonusHp: 15, damageMult: 1.25 } },
        player: {
          ...s.player,
          crew: [
            ...s.player.crew
              .filter((c) => c.id !== playerBoarder.id)
              .map((c) =>
                c.id === targetCrew.id
                  ? { ...c, hp: c.maxHp + 15, maxHp: c.maxHp + 15, mindControlledSec: 12 }
                  : c,
              ),
            {
              ...boarderTemplate,
              id: `enemy_boarder_${seed}`,
              owner: 'enemy',
              aboardShip: 'player',
              roomId: s.player.rooms[0]!.id,
              tileIndex: 0,
              pathWaypoints: [],
            },
          ],
        },
        enemy: {
          ...s.enemy!,
          hull: 0,
          crew: [
            ...s.enemy!.crew,
            {
              ...playerBoarder,
              owner: 'player',
              aboardShip: 'enemy',
              roomId: s.enemy!.rooms[0]!.id,
              tileIndex: 0,
              pathWaypoints: [],
            },
          ],
        },
      };

      s = runTicks(s, 1);

      expect(s.mode).toBe('victory');
      expect(s.paused).toBe(true);
      expect(s.speed).toBe(0);
      expect(s.enemy).toBeNull();
      expect(s.isBossEncounter).toBe(false);
      expect(s.player.crew.filter((c) => c.owner === 'enemy')).toHaveLength(0);
      expect(s.player.crew.every((c) => c.mindControlledSec === 0)).toBe(true);
      expect(Object.keys(s.mindControlBonusByCrewId)).toHaveLength(0);
      expect(s.activeDrones).toHaveLength(0);
      expect(s.projectiles).toHaveLength(0);
      expect(s.flagship.activeSurgeTimerSec).toBe(0);
      expect(s.flagship.surgeDroneExpireSec).toBe(0);
      expect(s.flagship.surgeWarningRatio).toBe(0);
      expect(s.player.originX).toBe(standardOrigin.x);
      expect(s.player.originY).toBe(standardOrigin.y);
      expect(s.runStats.fallenBoardersOnVictory.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('P1 TERMINAL_MODE_BOSS_FLAG_LEAKED (seeds 333757, 389190, 444623): clears boss flag, enemy, surge drones, and layout offset on hull-0, crew-0, and citadel-destroyed defeats', () => {
    // Case A: Hull 0 defeat mid-Phase-2 Drone Overload surge (seed 333757)
    let hullDefeat = createInitialSimState(333757, 'standard', 'vanguard_a', 'combat', false);
    hullDefeat = runCmds(hullDefeat, [
      { type: 'debug_warp_sector8_citadel' },
      { type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' },
    ]);
    const vOrigin = computeShipLayoutOrigin('player', getHullBlueprint(hullDefeat.player.blueprintId), false);
    hullDefeat = {
      ...hullDefeat,
      player: { ...hullDefeat.player, hull: 0 },
    };
    hullDefeat = runTicks(hullDefeat, 1);
    expect(hullDefeat.mode).toBe('defeat');
    expect(hullDefeat.runStats.defeatReason).toBe('hull');
    expect(hullDefeat.isBossEncounter).toBe(false);
    expect(hullDefeat.enemy).toBeNull();
    expect(hullDefeat.activeDrones).toHaveLength(0);
    expect(hullDefeat.flagship.activeSurgeTimerSec).toBe(0);
    expect(hullDefeat.flagship.surgeDroneExpireSec).toBe(0);
    expect(hullDefeat.flagship.surgeWarningRatio).toBe(0);
    expect(hullDefeat.player.originX).toBe(vOrigin.x);
    expect(hullDefeat.player.originY).toBe(vOrigin.y);

    // Case B: Crew 0 defeat mid-Phase-3 surge on wraith_a (seed 389190)
    let crewDefeat = createInitialSimState(389190, 'standard', 'wraith_a', 'combat', false);
    crewDefeat = runCmds(crewDefeat, [
      { type: 'debug_warp_sector8_citadel' },
      { type: 'debug_trigger_boss_surge', phase: 3, surgeKind: 'laser_volley' },
    ]);
    const wOrigin = computeShipLayoutOrigin('player', getHullBlueprint(crewDefeat.player.blueprintId), false);
    crewDefeat = {
      ...crewDefeat,
      player: { ...crewDefeat.player, crew: [] },
    };
    crewDefeat = runTicks(crewDefeat, 1);
    expect(crewDefeat.mode).toBe('defeat');
    expect(crewDefeat.runStats.defeatReason).toBe('crew');
    expect(crewDefeat.isBossEncounter).toBe(false);
    expect(crewDefeat.enemy).toBeNull();
    expect(crewDefeat.flagship.activeSurgeTimerSec).toBe(0);
    expect(crewDefeat.player.originX).toBe(wOrigin.x);

    // Case C: Citadel Base destroyed defeat on jump away (seed 444623)
    let baseDefeat = createInitialSimState(444623, 'standard', 'fang_a', 'combat', false);
    baseDefeat = runCmds(baseDefeat, [{ type: 'debug_warp_sector8_citadel' }]);
    const fOrigin = computeShipLayoutOrigin('player', getHullBlueprint(baseDefeat.player.blueprintId), false);
    const currentNode = baseDefeat.sectorMap.nodes.find((n) => n.id === baseDefeat.sectorMap.currentBeaconId)!;
    const neighborId = currentNode.neighborIds.find((id) => id !== baseDefeat.flagship.baseBeaconId)!;
    baseDefeat = {
      ...baseDefeat,
      warpChargeSec: 120,
      flagship: {
        ...baseDefeat.flagship,
        beaconId: baseDefeat.flagship.baseBeaconId,
        baseAssaultCountdown: 1,
      },
    };
    baseDefeat = runCmds(baseDefeat, [
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: neighborId },
    ]);
    expect(baseDefeat.mode).toBe('defeat');
    expect(baseDefeat.runStats.defeatReason).toBe('citadel_destroyed');
    expect(baseDefeat.isBossEncounter).toBe(false);
    expect(baseDefeat.enemy).toBeNull();
    expect(baseDefeat.flagship.activeSurgeTimerSec).toBe(0);
    expect(baseDefeat.player.originX).toBe(fOrigin.x);
  });

  it('P1 CREW_TILE_INDEX_OOB (seeds 389190 wraith_a, 412947 psion_a, 476299): keeps tileIndex strictly within current room bounds across movement, auto-seeking boarders, battle-station recall, and hacked teleporter recall', () => {
    // Case A: Enemy boarders starting on tileIndex=3 of a 2x2 room auto-seeking through 1x2 / 2x1 rooms on wraith_a and psion_a
    for (const [seed, hullId] of [
      [389190, 'wraith_a'],
      [412947, 'psion_a'],
    ] as const) {
      let s = createInitialSimState(seed, 'standard', hullId, 'combat', false);
      const bp = getHullBlueprint(s.player.blueprintId);
      const quadRoom = bp.rooms.find((r) => r.cols * r.rows === 4)!;
      const smallRoom = bp.rooms.find((r) => r.cols * r.rows === 2 && r.id !== quadRoom.id)!;
      expect(quadRoom).toBeDefined();
      expect(smallRoom).toBeDefined();

      const boarderBase = s.enemy!.crew[0]!;
      s = {
        ...s,
        enemy: { ...s.enemy!, weapons: [] },
        player: {
          ...s.player,
          // Park all player crew in a 1x2 / 2x1 room so enemy boarder auto-seeks across narrow rooms.
          crew: [
            ...s.player.crew.map((c, idx) =>
              placeCrewInRoom(s.player, c, smallRoom, idx % (smallRoom.cols * smallRoom.rows)),
            ),
            placeCrewInRoom(
              s.player,
              {
                ...boarderBase,
                id: `boarder_${hullId}_oob`,
                owner: 'enemy',
                aboardShip: 'player',
              },
              quadRoom,
              3,
            ),
          ],
        },
      };

      for (let t = 0; t < 180; t += 1) {
        s = runTicks(s, 1);
        assertAllCrewTileIndexesInBounds(s, `${hullId} seed=${seed} tick=${t}`);
      }
    }

    // Case B: Ordering 4 player crew from 1x2 rooms into a 2x2 room + mid-walk save_battle_stations & recall_battle_stations (seed 476299)
    let moveState = createInitialSimState(476299, 'standard', 'cutter_a', 'combat', false);
    const cutterBp = getHullBlueprint(moveState.player.blueprintId);
    const cutterQuad = cutterBp.rooms.find((r) => r.cols * r.rows === 4)!;
    const cutterSmall = cutterBp.rooms.find((r) => r.cols * r.rows === 2 && r.id !== cutterQuad.id)!;
    moveState = {
      ...moveState,
      enemy: { ...moveState.enemy!, weapons: [] },
      player: {
        ...moveState.player,
        crew: moveState.player.crew.map((c, idx) =>
          placeCrewInRoom(moveState.player, c, cutterSmall, idx % (cutterSmall.cols * cutterSmall.rows)),
        ),
      },
    };
    const crewIds = moveState.player.crew.map((c) => c.id);
    moveState = runCmds(moveState, [{ type: 'order_crew_move', crewIds, targetRoomId: cutterQuad.id }]);
    // Immediately after issuing move order, crew are still in cutterSmall (2 tiles) — tileIndex MUST NOT be 2 or 3 yet!
    assertAllCrewTileIndexesInBounds(moveState, 'cutter_a immediate post-order_crew_move');

    // Save battle stations mid-walk: destination room (cutterQuad) should be stored with distinct destination tiles.
    moveState = runTicks(moveState, 6);
    assertAllCrewTileIndexesInBounds(moveState, 'cutter_a mid-walk');
    moveState = runCmds(moveState, [{ type: 'save_battle_stations' }]);
    const savedBindings = crewIds.map((id) => moveState.battleStations.bindings.find((b) => b.crewId === id)!);
    expect(savedBindings.every((b) => b.roomId === cutterQuad.id)).toBe(true);
    expect(new Set(savedBindings.map((b) => b.tileIndex)).size).toBe(crewIds.length);

    // Send everyone back to small room, then recall battle stations and walk all the way to arrival.
    moveState = runCmds(moveState, [{ type: 'order_crew_move', crewIds, targetRoomId: cutterSmall.id }]);
    assertAllCrewTileIndexesInBounds(moveState, 'cutter_a return order');
    moveState = runTicks(moveState, 12);
    moveState = runCmds(moveState, [{ type: 'recall_battle_stations' }]);
    assertAllCrewTileIndexesInBounds(moveState, 'cutter_a immediate post-recall_battle_stations');
    for (let t = 0; t < 420; t += 1) {
      moveState = runTicks(moveState, 1);
      assertAllCrewTileIndexesInBounds(moveState, `cutter_a recall tick=${t}`);
    }
    expect(moveState.player.crew.every((c) => c.roomId === cutterQuad.id)).toBe(true);
    expect(new Set(moveState.player.crew.map((c) => c.tileIndex)).size).toBe(crewIds.length);

    // Case C: Hacked enemy teleporter recalling a boarder from a 2x2 room (tileIndex=3) into a 1x2 enemy teleporter room
    let hackRecall = createInitialSimState(412947, 'standard', 'psion_a', 'combat', false);
    hackRecall = runCmds(hackRecall, [
      { type: 'debug_warp_sector8_citadel' },
      { type: 'debug_trigger_boss_surge', phase: 3, surgeKind: 'laser_volley' },
    ]);
    const bossBp = getHullBlueprint(hackRecall.enemy!.blueprintId);
    const bossTlpRoom =
      bossBp.rooms.find((r) => r.systemId === 'teleporter') ?? bossBp.rooms.find((r) => r.cols * r.rows === 2)!;
    const pBp = getHullBlueprint(hackRecall.player.blueprintId);
    const pQuad = pBp.rooms.find((r) => r.cols * r.rows === 4)!;
    hackRecall = {
      ...hackRecall,
      enemy: { ...hackRecall.enemy!, weapons: [] },
      player: {
        ...hackRecall.player,
        systems: hackRecall.player.systems.map((sys) =>
          sys.id === 'hacking' ? { ...sys, activeTimerSec: 4, reactorPower: Math.max(1, sys.reactorPower) } : sys,
        ),
        crew: [
          ...hackRecall.player.crew,
          placeCrewInRoom(
            hackRecall.player,
            {
              ...hackRecall.enemy!.crew[0]!,
              id: 'enemy_recalled_boarder',
              owner: 'enemy',
              aboardShip: 'player',
            },
            pQuad,
            3,
          ),
        ],
      },
      hackingState: {
        ...hackRecall.hackingState,
        player: {
          phase: 'pulsing',
          targetRoomId: bossTlpRoom.id,
          targetSystemId: 'teleporter',
          pos: { prevX: 450, prevY: 150, x: 450, y: 150 },
          targetPoint: { x: 450, y: 150 },
          vx: 0,
          vy: 0,
          pulseAccumSec: 1.38,
        },
      },
    };
    hackRecall = runTicks(hackRecall, 2);
    assertAllCrewTileIndexesInBounds(hackRecall, 'hacked teleporter boarder recall');
    const recalled = hackRecall.enemy!.crew.find((c) => c.id === 'enemy_recalled_boarder');
    expect(recalled).toBeDefined();
    expect(recalled!.tileIndex).toBeLessThan(bossTlpRoom.cols * bossTlpRoom.rows);
  });

  it('P1 VICTORY_REWARD_UNPAUSED + BOSS_ENCOUNTER_FLAG_LEAKED_NO_BOSS + STALE_FLAGSHIP_SURGE_STATE_OUTSIDE_BOSS (seeds 310000, 341676, 373352): pauses on Repair Station modal and strips boss flag, surge state, and boss origin on non-boss jumps', () => {
    let s = createInitialSimState(341676, 'standard', 'vanguard_a', 'combat', false);
    s = runCmds(s, [
      { type: 'debug_warp_sector8_citadel' },
      { type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' },
    ]);
    expect(s.isBossEncounter).toBe(true);
    expect(s.flagship.activeSurgeTimerSec).toBeGreaterThan(0);

    const standardOrigin = computeShipLayoutOrigin('player', getHullBlueprint(s.player.blueprintId), false);
    const repairNode = s.sectorMap.nodes.find((n) => n.hasRepairStation && !n.visited);
    expect(repairNode).toBeDefined();

    // Make repairNode directly reachable from current beacon and charge warp drive to test fleeing mid-surge.
    const currentId = s.sectorMap.currentBeaconId;
    s = {
      ...s,
      warpChargeSec: 120,
      paused: false,
      speed: 2,
      sectorMap: {
        ...s.sectorMap,
        nodes: s.sectorMap.nodes.map((n) =>
          n.id === currentId && !n.neighborIds.includes(repairNode!.id)
            ? { ...n, neighborIds: [...n.neighborIds, repairNode!.id] }
            : n,
        ),
      },
    };

    s = runCmds(s, [
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: repairNode!.id },
    ]);
    expect(s.victoryReward).not.toBeNull();
    expect(s.paused).toBe(true);
    expect(s.speed).toBe(0);
    expect(s.isBossEncounter).toBe(false);
    expect(s.enemy).toBeNull();
    expect(s.activeDrones).toHaveLength(0);
    expect(s.flagship.activeSurgeTimerSec).toBe(0);
    expect(s.flagship.surgeDroneExpireSec).toBe(0);
    expect(s.flagship.surgeWarningRatio).toBe(0);
    expect(s.player.originX).toBe(standardOrigin.x);
    expect(s.player.originY).toBe(standardOrigin.y);

    // Also test fleeing from Phase 2 surge to a visited non-boss beacon (seed 373352).
    let s2 = createInitialSimState(373352, 'standard', 'vanguard_a', 'combat', false);
    s2 = runCmds(s2, [
      { type: 'debug_warp_sector8_citadel' },
      { type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' },
    ]);
    const visitedNode = s2.sectorMap.nodes.find(
      (n) =>
        n.id !== s2.sectorMap.currentBeaconId &&
        n.id !== s2.flagship.beaconId &&
        !s2.flagship.routeBeaconIds.includes(n.id) &&
        !n.isExit &&
        !n.overtaken,
    )!;
    s2 = {
      ...s2,
      warpChargeSec: 120,
      sectorMap: {
        ...s2.sectorMap,
        nodes: s2.sectorMap.nodes.map((n) => {
          if (n.id === visitedNode.id) return { ...n, visited: true, hasRepairStation: false, hasStore: false };
          if (n.id === s2.sectorMap.currentBeaconId && !n.neighborIds.includes(visitedNode.id)) {
            return { ...n, neighborIds: [...n.neighborIds, visitedNode.id] };
          }
          return n;
        }),
      },
    };
    s2 = runCmds(s2, [
      { type: 'open_sector_map' },
      { type: 'jump_to_beacon', beaconId: visitedNode.id },
    ]);
    expect(s2.mode).toBe('combat');
    expect(s2.isBossEncounter).toBe(false);
    expect(s2.enemy).toBeNull();
    expect(s2.activeDrones).toHaveLength(0);
    expect(s2.flagship.activeSurgeTimerSec).toBe(0);
    expect(s2.flagship.surgeDroneExpireSec).toBe(0);
    expect(s2.player.originX).toBe(standardOrigin.x);
  });

  it('P1 OPEN_HANGAR_MID_BOSS_LEAKS_COMBAT_STATE (seeds 340000, 343571): strips all active boss/combat transient state on open_hangar and open_title', () => {
    const cases: readonly { readonly seed: number; readonly exitCmd: Wave1Command; readonly expectedMode: 'hangar' | 'title' }[] = [
      { seed: 340000, exitCmd: { type: 'open_hangar' }, expectedMode: 'hangar' },
      { seed: 343571, exitCmd: { type: 'open_title' }, expectedMode: 'title' },
    ];
    for (const { seed, exitCmd, expectedMode } of cases) {
      let s = createInitialSimState(seed, 'standard', 'psion_a', 'combat', false);
      s = runCmds(s, [
        { type: 'debug_warp_sector8_citadel' },
        { type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' },
        { type: 'debug_trigger_hack_test' },
      ]);
      const standardOrigin = computeShipLayoutOrigin('player', getHullBlueprint(s.player.blueprintId), false);
      s = {
        ...s,
        mindControlBonusByCrewId: { [s.player.crew[0]!.id]: { bonusHp: 15, damageMult: 1.25 } },
        player: {
          ...s.player,
          crew: [
            ...s.player.crew.map((c, idx) => (idx === 0 ? { ...c, mindControlledSec: 10 } : c)),
            {
              ...s.enemy!.crew[0]!,
              id: `phantom_hangar_${seed}`,
              owner: 'enemy',
              aboardShip: 'player',
              roomId: s.player.rooms[0]!.id,
              tileIndex: 0,
              pathWaypoints: [],
            },
          ],
        },
      };

      s = runCmds(s, [exitCmd]);
      expect(s.mode).toBe(expectedMode);
      expect(s.isBossEncounter).toBe(false);
      expect(s.enemy).toBeNull();
      expect(s.activeDrones).toHaveLength(0);
      expect(s.projectiles).toHaveLength(0);
      expect(s.beams).toHaveLength(0);
      expect(s.hackingState.player).toBeNull();
      expect(s.hackingState.enemy).toBeNull();
      expect(s.flagship.beaconId).toBeNull();
      expect(s.flagship.activeSurgeTimerSec).toBe(0);
      expect(s.flagship.surgeDroneExpireSec).toBe(0);
      expect(s.flagship.surgeWarningRatio).toBe(0);
      expect(s.player.crew.every((c) => c.owner === 'player' && c.mindControlledSec === 0)).toBe(true);
      expect(Object.keys(s.mindControlBonusByCrewId)).toHaveLength(0);
      expect(s.player.originX).toBe(standardOrigin.x);
      expect(s.hangarShipId).toBe('psion_a');
    }
  });

  it('P1 HACKING_CONTINUES_PULSING_AT_ZERO_POWER (seeds 360000, 368191): immediately halts hacking pulse and unlocks target doors when effective Hacking power drops to 0', () => {
    for (const seed of [360000, 368191]) {
      let s = createInitialSimState(seed, 'standard', 'psion_a', 'combat', false);
      const shieldRoom = s.enemy!.systems.find((sys) => sys.id === 'shields')!.roomId;
      const enemyBp = getHullBlueprint(s.enemy!.blueprintId);
      const shieldDoorIds = new Set(
        enemyBp.doors.filter((d) => d.roomA === shieldRoom || d.roomB === shieldRoom).map((d) => d.id),
      );
      s = runCmds(s, [{ type: 'activate_hacking', targetRoomId: shieldRoom }]);
      // Step until probe latches onto enemy shields, then trigger the hacking pulse.
      s = runTicks(s, 90);
      expect(s.hackingState.player?.phase).toBe('latched');
      s = runCmds(s, [{ type: 'activate_hacking' }]);
      s = runTicks(s, 2);
      expect(s.hackingState.player?.phase).toBe('pulsing');
      expect(s.enemy!.systems.find((sys) => sys.id === 'shields')!.hackedTimerSec).toBeGreaterThan(0);

      // Ion-lock player Hacking down to 0 effective power mid-pulse.
      s = {
        ...s,
        player: {
          ...s.player,
          systems: s.player.systems.map((sys) =>
            sys.id === 'hacking'
              ? { ...sys, ionLockSec: 15, ionLockedBars: sys.level, reactorPower: 0, batteryPower: 0 }
              : sys,
          ),
        },
      };
      s = runTicks(s, 1);

      expect(s.hackingState.player?.phase).toBe('latched');
      expect(s.player.systems.find((sys) => sys.id === 'hacking')!.activeTimerSec).toBe(0);
      expect(s.enemy!.systems.find((sys) => sys.id === 'shields')!.hackedTimerSec).toBe(0);
      const shieldDoors = s.enemy!.doors.filter((d) => shieldDoorIds.has(d.id));
      expect(shieldDoors.every((d) => !d.hackLocked)).toBe(true);

      // Verify Phase 2 -> 3 reward bonusNote stays concise (fits cleanly inside the reward modal without clipping).
      let p2End = createInitialSimState(seed, 'standard', 'vanguard_a', 'combat', false);
      p2End = runCmds(p2End, [
        { type: 'debug_warp_sector8_citadel' },
        { type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } },
      ]);
      p2End = { ...p2End, enemy: { ...p2End.enemy!, hull: 0 } };
      p2End = runTicks(p2End, 1);
      expect(p2End.victoryReward?.reason).toBe('flagship_phase_cleared');
      expect(p2End.victoryReward?.bonusNote).toBeDefined();
      expect(p2End.victoryReward!.bonusNote!.length).toBeLessThanOrEqual(54);
    }
  });

  it('P1 STALE_MIND_CONTROL_AFTER_COMBAT (seeds 320000, 326133): claiming victory reward clears active Mind Control, HP bonus, and residual enemy hacking locks', () => {
    for (const seed of [320000, 326133]) {
      let s = createInitialSimState(seed, 'standard', 'vanguard_a', 'combat', false);
      const victim = s.player.crew[0]!;
      const baseMaxHp = victim.maxHp;
      const hackedRoomId = s.player.rooms[0]!.id;
      const playerBp = getHullBlueprint(s.player.blueprintId);
      const hackedDoorIds = new Set(
        playerBp.doors.filter((d) => d.roomA === hackedRoomId || d.roomB === hackedRoomId).map((d) => d.id),
      );

      s = {
        ...s,
        mindControlBonusByCrewId: { [victim.id]: { bonusHp: 15, damageMult: 1.25 } },
        player: {
          ...s.player,
          crew: s.player.crew.map((c) =>
            c.id === victim.id ? { ...c, hp: baseMaxHp + 15, maxHp: baseMaxHp + 15, mindControlledSec: 14 } : c,
          ),
          rooms: s.player.rooms.map((r) => (r.id === hackedRoomId ? { ...r, hackingDroneAttached: true } : r)),
          doors: s.player.doors.map((d) => (hackedDoorIds.has(d.id) ? { ...d, hackLocked: true } : d)),
          systems: s.player.systems.map((sys) => (sys.roomId === hackedRoomId ? { ...sys, hackedTimerSec: 8 } : sys)),
        },
        enemy: { ...s.enemy!, hull: 0 },
      };

      s = runTicks(s, 1);
      expect(s.victoryReward).not.toBeNull();
      s = runCmds(s, [{ type: 'claim_victory_reward' }]);

      const restored = s.player.crew.find((c) => c.id === victim.id)!;
      expect(restored.mindControlledSec).toBe(0);
      expect(restored.maxHp).toBe(baseMaxHp);
      expect(restored.hp).toBeLessThanOrEqual(baseMaxHp);
      expect(Object.keys(s.mindControlBonusByCrewId)).toHaveLength(0);
      expect(s.player.rooms.every((r) => !r.hackingDroneAttached)).toBe(true);
      expect(s.player.doors.every((d) => !d.hackLocked)).toBe(true);
      expect(s.player.systems.every((sys) => sys.hackedTimerSec === 0)).toBe(true);
    }
  });

  it('P2 ENEMY_MC_BYPASSES_PLAYER_OVERSHIELD (seeds 320000, 326133): active player overshield symmetrically blocks enemy Mind Control, Teleporter boarding, and Hacking while allowing player Mind Control on onboard boarders', () => {
    let s = createInitialSimState(320000, 'standard', 'vanguard_a', 'combat', false);
    s = runCmds(s, [
      { type: 'debug_warp_sector8_citadel' },
      { type: 'debug_trigger_boss_surge', phase: 3, surgeKind: 'super_shield' },
    ]);

    // Give player an active overshield (4 HP) and let Flagship Phase 3 AI attempt MC / Teleporter / Hacking.
    s = {
      ...s,
      player: {
        ...s.player,
        overshieldHp: 4,
      },
      enemy: {
        ...s.enemy!,
        // Clear boss weapons so only MC/Teleporter/Hacking AI decisions run against the overshield.
        weapons: [],
        overshieldHp: 0,
      },
    };
    s = runTicks(s, 180);

    expect(s.player.overshieldHp).toBe(4);
    expect(s.player.crew.every((c) => c.mindControlledSec === 0)).toBe(true);
    expect(s.player.crew.filter((c) => c.owner === 'enemy')).toHaveLength(0);
    expect(s.hackingState.enemy).toBeNull();

    // Symmetric check: player with active overshield CAN still Mind Control an enemy boarder already inside the player hull.
    let sMc = createInitialSimState(326133, 'standard', 'vanguard_a', 'combat', false);
    sMc = runCmds(sMc, [{ type: 'debug_grant_all_systems' }]);
    const boarderRoomId = sMc.player.rooms[0]!.id;
    sMc = {
      ...sMc,
      player: {
        ...sMc.player,
        overshieldHp: 4,
        crew: [
          ...sMc.player.crew,
          {
            ...sMc.enemy!.crew[0]!,
            id: 'onboard_enemy_mc_test',
            owner: 'enemy',
            aboardShip: 'player',
            roomId: boarderRoomId,
            tileIndex: 0,
            pathWaypoints: [],
          },
        ],
      },
    };
    sMc = runCmds(sMc, [{ type: 'activate_mind_control', targetCrewId: 'onboard_enemy_mc_test' }]);
    const targetBoarder = sMc.player.crew.find((c) => c.id === 'onboard_enemy_mc_test')!;
    expect(targetBoarder.mindControlledSec).toBeGreaterThan(0);
  });

  it('debug_max_ship powers Clone Bay within reactor cap (seed 436704, fang_a) and Flagship AI-fallback honors 1-crew vs 0-crew boundary (seed 310000) deterministically', () => {
    // 1. fang_a Clone Bay allocation under debug_max_ship
    let fang = createInitialSimState(436704, 'standard', 'fang_a', 'combat', false);
    fang = runCmds(fang, [{ type: 'debug_max_ship' }]);
    const cloneBay = fang.player.systems.find((sys) => sys.id === 'clone_bay')!;
    expect(cloneBay).toBeDefined();
    expect(cloneBay.reactorPower).toBe(1);
    const totalReactorUsed = fang.player.systems.reduce((sum, sys) => sum + sys.reactorPower, 0);
    expect(totalReactorUsed + fang.player.reactorFree).toBe(fang.player.reactorTotal);

    // 2. Flagship 1-crew vs 0-crew AI-fallback invariant + deterministic replay hash
    const runAiBoundary = () => {
      let boss = createInitialSimState(310000, 'standard', 'vanguard_a', 'combat', false);
      boss = runCmds(boss, [
        { type: 'debug_warp_sector8_citadel' },
        { type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } },
      ]);
      // Leave exactly 1 crew alive on Flagship -> AI fallback MUST remain inactive.
      boss = {
        ...boss,
        enemy: {
          ...boss.enemy!,
          crew: [boss.enemy!.crew[0]!],
        },
      };
      boss = runTicks(boss, 30);
      expect(boss.flagship.aiFallbackActive).toBe(false);

      // Kill final boss crew -> AI fallback activates with auto-repair and restored evasion.
      boss = runCmds(boss, [{ type: 'debug_kill_all_boss_crew' }]);
      boss = runTicks(boss, 30);
      expect(boss.flagship.aiFallbackActive).toBe(true);
      expect(boss.enemy!.dodgePct).toBeGreaterThan(0);
      return hashSimState(boss);
    };

    const h1 = runAiBoundary();
    const h2 = runAiBoundary();
    expect(h1).toBe(h2);
  });
});
