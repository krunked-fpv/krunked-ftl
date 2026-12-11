import { describe, expect, it } from 'vitest';
import { SIM_CLOCK } from '../contracts';
import {
  canPlayerOpenJumpMap,
  createInitialSimState,
  getHullBlueprint,
  stepSim,
  type SimState,
  type Wave1Command,
} from './index';

function runCmds(initial: SimState, cmds: readonly Wave1Command[]): SimState {
  let state = initial;
  for (const cmd of cmds) {
    state = stepSim(state, [cmd], false).state;
  }
  return state;
}

function runTicks(initial: SimState, ticks: number): SimState {
  let state = initial;
  for (let i = 0; i < ticks; i += 1) {
    state = stepSim(state, [], true).state;
  }
  return state;
}

describe('Sprint 1 Playtest Swarm Regressions (Locked Failing Seeds)', () => {
  it('P0 ORPHANED_ACTIVE_EVENT (seed 2654451805, vanguard_a): blocks modal switches while an event is open', () => {
    let s = createInitialSimState(2654451805, 'standard', 'vanguard_a', 'hangar', true);
    s = runCmds(s, [
      { type: 'launch_hangar_ship' },
      { type: 'debug_open_blue_event' },
    ]);
    expect(s.mode).toBe('event');
    expect(s.activeEvent).not.toBeNull();
    const eventId = s.activeEvent!.eventId;

    // Mashing SHIP [U], Sector Map [J], Sector Tree, and Esc must NEVER orphan activeEvent
    for (const cmd of [
      { type: 'open_ship_upgrade' },
      { type: 'open_sector_map' },
      { type: 'open_sector_tree' },
      { type: 'close_overlay_screen' },
      { type: 'jump_to_beacon', beaconId: s.sectorMap.nodes[1]!.id },
    ] as const) {
      s = stepSim(s, [cmd], false).state;
      expect(s.mode, `after ${cmd.type}`).toBe('event');
      expect(s.activeEvent?.eventId, `after ${cmd.type}`).toBe(eventId);
    }
    expect(canPlayerOpenJumpMap(s)).toBe(false);

    // Resolving and continuing the event still exits cleanly
    const eligIdx = s.activeEvent!.choices.findIndex((c) => c.eligible);
    expect(eligIdx).toBeGreaterThanOrEqual(0);
    s = runCmds(s, [
      { type: 'select_event_choice', choiceIndex: eligIdx },
      { type: 'continue_event' },
    ]);
    expect(s.activeEvent).toBeNull();
    expect(s.mode).not.toBe('event');
  });

  it('P0 ESCAPED_DEFEAT_SCREEN & ZOMBIE_ZERO_HULL_PLAY (seeds 2654449131 & 3041728722): locks terminal defeat/victory screens until restart', () => {
    for (const [seed, hullId] of [
      [2654449131, 'vanguard_a'],
      [3041728722, 'cutter_a'],
    ] as const) {
      let s = createInitialSimState(seed, 'standard', hullId, 'combat', false);
      s = stepSim(s, [{ type: 'debug', action: { type: 'set_hull', side: 'player', value: 0 } }], false).state;
      s = runTicks(s, 1);
      expect(s.mode).toBe('defeat');
      expect(s.paused).toBe(true);
      expect(s.speed).toBe(0);
      expect(s.player.hull).toBe(0);
      expect(canPlayerOpenJumpMap(s)).toBe(false);

      // Every non-restart navigation/time command must stay locked on defeat
      for (const cmd of [
        { type: 'open_sector_map' },
        { type: 'open_ship_upgrade' },
        { type: 'open_sector_tree' },
        { type: 'close_overlay_screen' },
        { type: 'toggle_pause' },
        { type: 'set_paused', paused: false },
        { type: 'set_speed', speed: 2 },
        { type: 'jump_to_beacon', beaconId: s.sectorMap.nodes[1]!.id },
      ] as const) {
        s = stepSim(s, [cmd], false).state;
        expect(s.mode, `seed ${seed} after ${cmd.type}`).toBe('defeat');
        expect(s.paused, `seed ${seed} paused after ${cmd.type}`).toBe(true);
        expect(s.speed, `seed ${seed} speed after ${cmd.type}`).toBe(0);
      }

      // Clean restart recovers a full-hull fresh voyage
      const restarted = stepSim(
        s,
        [{ type: 'restart_run', seed: seed ^ 7, shipId: hullId, startMode: 'combat', peaceful: true }],
        false,
      ).state;
      expect(restarted.mode).toBe('combat');
      expect(restarted.player.hull).toBe(restarted.player.maxHull);
      expect(restarted.runStats.defeatReason).toBeNull();
    }

    // Victory screen is equally terminal until restart_run / open_title / open_hangar
    let won = createInitialSimState(2654449131, 'standard', 'vanguard_a', 'combat', false);
    won = stepSim(won, [{ type: 'debug_instant_victory' }], false).state;
    expect(won.mode).toBe('victory');
    expect(canPlayerOpenJumpMap(won)).toBe(false);
    won = runCmds(won, [
      { type: 'open_sector_map' },
      { type: 'open_ship_upgrade' },
      { type: 'open_sector_tree' },
      { type: 'close_overlay_screen' },
      { type: 'toggle_pause' },
      { type: 'set_speed', speed: 2 },
    ]);
    expect(won.mode).toBe('victory');
    expect(won.paused).toBe(true);
  });

  it('P1 SHIP_UPGRADE_OPENED_OVER_SURRENDER (seed 2654450468, vanguard_a): blocks SHIP [U] and map switches while surrender hail is open', () => {
    let s = createInitialSimState(2654450468, 'standard', 'vanguard_a', 'combat', false);
    s = stepSim(s, [{ type: 'debug_trigger_surrender', isSlaver: true }], false).state;
    expect(s.surrenderOffer).not.toBeNull();

    for (const cmd of [
      { type: 'open_ship_upgrade' },
      { type: 'open_sector_map' },
      { type: 'open_sector_tree' },
    ] as const) {
      s = stepSim(s, [cmd], false).state;
      expect(s.mode, `after ${cmd.type}`).toBe('combat');
      expect(s.surrenderOffer, `after ${cmd.type}`).not.toBeNull();
    }
    expect(canPlayerOpenJumpMap(s)).toBe(false);

    // Refusing resumes combat cleanly and restores SHIP [U] access
    s = stepSim(s, [{ type: 'respond_surrender', choice: 'refuse' }], false).state;
    expect(s.surrenderOffer).toBeNull();
    s = stepSim(s, [{ type: 'open_ship_upgrade' }], false).state;
    expect(s.mode).toBe('ship_upgrade');
  });

  it('P1 SAVE_STATIONS_MID_WALK_OOB_TILE_INDEX (seeds 2027823159 wraith_a & 3041727385 cutter_a): saves strictly in-bounds station tiles mid-walk', () => {
    for (const [seed, hullId] of [
      [2027823159, 'wraith_a'],
      [3041727385, 'cutter_a'],
    ] as const) {
      let s = createInitialSimState(seed, 'standard', hullId, 'combat', true);
      const bp = getHullBlueprint(s.player.blueprintId);
      const bigRoom = bp.rooms.find((r) => r.cols * r.rows >= 4)!;
      const allIds = s.player.crew.filter((c) => c.owner === 'player').map((c) => c.id);

      // Order all crew into a 2x2 room and immediately save battle stations while still in 1x2 source rooms
      s = runCmds(s, [
        { type: 'order_crew_move', crewIds: allIds, targetRoomId: bigRoom.id },
        { type: 'save_battle_stations' },
      ]);

      expect(s.battleStations.bindings).toHaveLength(allIds.length);
      for (const b of s.battleStations.bindings) {
        const rm = bp.rooms.find((r) => r.id === b.roomId);
        expect(rm, `hull ${hullId} room ${b.roomId} must exist`).toBeDefined();
        expect(b.tileIndex).toBeGreaterThanOrEqual(0);
        expect(b.tileIndex, `hull ${hullId} room ${b.roomId} (${rm!.cols}x${rm!.rows})`).toBeLessThan(rm!.cols * rm!.rows);
        expect(b.roomId).toBe(bigRoom.id);
      }

      // Recall sends everyone cleanly into the saved room even with interior doors closed
      const smallRoom = bp.rooms.find((r) => r.id !== bigRoom.id)!;
      s = runCmds(s, [
        { type: 'set_all_doors', open: false, includeAirlocks: true },
        { type: 'order_crew_move', crewIds: allIds, targetRoomId: smallRoom.id },
        { type: 'recall_battle_stations' },
      ]);
      s = runTicks(s, 10 * SIM_CLOCK.tickHz);
      for (const c of s.player.crew.filter((x) => x.owner === 'player')) {
        expect(c.roomId).toBe(bigRoom.id);
      }
    }
  });

  it('P1 Backlog #7 (seeds 2654451805 vanguard_a & 1013920270 bastion_a): crew traverse closed interior doors without opening airlocks or bypassing locks', () => {
    for (const [seed, hullId] of [
      [2654451805, 'vanguard_a'],
      [1013920270, 'bastion_a'],
    ] as const) {
      let s = createInitialSimState(seed, 'standard', hullId, 'combat', true);
      const bp = getHullBlueprint(s.player.blueprintId);
      const airlockIds = new Set(bp.doors.filter((d) => d.isAirlock).map((d) => d.id));
      const crew0 = s.player.crew[0]!;
      const destRoom = s.player.rooms.find((r) => r.id !== crew0.roomId)!;

      s = runCmds(s, [
        { type: 'set_all_doors', open: false, includeAirlocks: true },
        { type: 'select_crew', crewIds: [crew0.id] },
        { type: 'order_crew_move', crewIds: [crew0.id], targetRoomId: destRoom.id },
      ]);
      expect(s.statusBanner).not.toContain('PATH BLOCKED');
      expect(s.player.crew[0]!.pathWaypoints.length).toBeGreaterThan(0);

      for (let i = 0; i < 6 * SIM_CLOCK.tickHz; i += 1) {
        s = stepSim(s, [], true).state;
        for (const d of s.player.doors) {
          if (airlockIds.has(d.id)) {
            expect(d.open).toBe(false);
            expect(d.forcedOpenSec).toBe(0);
          }
        }
      }
      expect(s.player.crew.find((c) => c.id === crew0.id)?.roomId).toBe(destRoom.id);
      // All interior doors auto-closed back to sealed once crew finished crossing
      for (const d of s.player.doors) {
        expect(d.open).toBe(false);
        expect(d.forcedOpenSec).toBe(0);
      }
    }
  });

  it('prevents a dry missile slot in Volley-Sync from deadlocking a synced ammo-free laser', () => {
    let s = createInitialSimState(505, 'standard', 'vanguard_a', 'combat', false);
    s = {
      ...s,
      ordnance: 0,
      enemy: { ...s.enemy!, weapons: [] },
    };
    s = runCmds(s, [
      { type: 'toggle_weapon_volley_sync', slotIndex: 0, group: 1 },
      { type: 'toggle_weapon_volley_sync', slotIndex: 1, group: 1 },
      { type: 'target_weapon', slotIndex: 0, roomId: 0 },
      { type: 'target_weapon', slotIndex: 1, roomId: 1 },
    ]);
    // Slot 0 is Pulse Repeater II (0 ordnance); Slot 1 is Breacher Torpedo (1 ordnance, ammo=0)
    const after = runTicks(s, 15 * SIM_CLOCK.tickHz);
    expect(after.shotsFiredPlayer).toBeGreaterThan(0);
  });
});
