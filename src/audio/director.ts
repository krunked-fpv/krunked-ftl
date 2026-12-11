/**
 * IRON VECTOR (`krunked-ftl`) — Pure sim -> audio director.
 *
 * Reads consecutive `SimState`s plus emitted `SimEvent`s and decides what should be heard. It never touches
 * WebAudio and never feeds back into the deterministic simulation.
 */

import { TRANSITION_TIMINGS } from '../app/transitions';
import type { ProjectileEntityState, ShipRenderSnapshot, ShipSide, SystemSlotState } from '../contracts';
import { getFlagshipPhaseFromBlueprintId, getHullBlueprint, type SimEvent, type SimState, type Wave1Command } from '../sim';
import type { MusicDirective } from './musicEngine';
import type { BiomeMood } from './score';
import type { HazardLevels, SfxId, SfxPlayOptions } from './sfxEngine';

export interface SfxCue extends SfxPlayOptions {
  readonly id: SfxId;
}

const LOW_HULL_RATIO = 0.3;
const LOW_CREW_HP_RATIO = 0.3;
const LOW_O2_PCT = 30;
/** Rooms below this have no air left worth hearing escape. */
const VENTING_MIN_O2_PCT = 1;

const SILENT_HAZARDS: HazardLevels = { fire: 0, breach: 0, lowO2: 0, crewLow: 0, ducked: false };

function isInCombatSpace(s: SimState): boolean {
  return s.mode === 'combat' && !s.victoryReward;
}

function hasLiveHostile(s: SimState): boolean {
  return (s.mode === 'combat' || s.mode === 'ship_upgrade') && !s.victoryReward && s.enemy !== null && s.enemy.hull > 0;
}

function deriveMood(s: SimState): BiomeMood {
  if (s.mode === 'hangar' || s.mode === 'title' || s.mode === 'victory') return 'civilian';
  if (s.sectorIndex >= 7) return 'citadel';
  if (s.enemy && getFlagshipPhaseFromBlueprintId(s.enemy.blueprintId) !== null) return 'citadel';
  if (s.sectorCategory === 'nebula') return 'nebula';
  return s.sectorCategory === 'hostile' ? 'hostile' : 'civilian';
}

export function deriveMusicDirective(s: SimState): MusicDirective {
  const battle = hasLiveHostile(s);
  return {
    scene: battle ? 'battle' : 'explore',
    mood: deriveMood(s),
    bossPhase: battle && s.enemy ? (getFlagshipPhaseFromBlueprintId(s.enemy.blueprintId) ?? 0) : 0,
    muffled: battle && (s.paused || s.mode === 'ship_upgrade'),
  };
}

function ventingLevel(ship: ShipRenderSnapshot): number {
  let escapingO2 = 0;
  for (const room of ship.rooms) {
    if (room.tiles.some((t) => t.breach > 0)) escapingO2 = Math.max(escapingO2, room.oxygenPct);
  }
  for (const door of getHullBlueprint(ship.blueprintId).doors) {
    if (!door.isAirlock || !ship.doors.find((d) => d.id === door.id)?.open) continue;
    const inner = door.roomA < 0 ? door.roomB : door.roomA;
    escapingO2 = Math.max(escapingO2, ship.rooms.find((r) => r.id === inner)?.oxygenPct ?? 0);
  }
  return escapingO2 > VENTING_MIN_O2_PCT ? Math.min(1, 0.4 + (0.6 * escapingO2) / 100) : 0;
}

export function deriveHazardLevels(s: SimState): HazardLevels {
  if (!isInCombatSpace(s)) return SILENT_HAZARDS;
  const ship = s.player;

  let burningTiles = 0;
  let o2Total = 0;
  for (const room of ship.rooms) {
    o2Total += room.oxygenPct;
    for (const t of room.tiles) if (t.fire > 0) burningTiles += 1;
  }
  const avgO2 = ship.rooms.length > 0 ? o2Total / ship.rooms.length : 100;
  const frail = [...ship.crew, ...(s.enemy?.crew ?? [])].some(
    (c) => c.owner === 'player' && c.hp > 0 && c.hp / c.maxHp < LOW_CREW_HP_RATIO,
  );

  return {
    fire: burningTiles === 0 ? 0 : Math.min(1, 0.45 + 0.1 * (burningTiles - 1)),
    breach: ventingLevel(ship),
    lowO2: avgO2 >= LOW_O2_PCT ? 0 : Math.min(1, (LOW_O2_PCT - avgO2) / LOW_O2_PCT),
    crewLow: frail ? 1 : 0,
    ducked: s.paused,
  };
}

/** Which ship a cue belongs to. Most event details lead with `player:` / `enemy:`. */
function sideOf(e: SimEvent): ShipSide {
  const named: ShipSide = e.detail.startsWith('enemy') ? 'enemy' : 'player';
  if (e.kind === 'flagship_surge') return 'enemy';
  // Detail names the pod's owner; the crunch belongs to the hull it struck
  if (e.kind === 'boarding_drone_landed') return named === 'enemy' ? 'player' : 'enemy';
  return named;
}

function launchCues(p: ProjectileEntityState): SfxCue[] {
  const side = p.sourceSide;
  if (p.spriteSlotId === 'proj_asteroid') return [{ id: 'asteroid_rumble', side: 'enemy' }];
  // `hazard_asb_fire` already voices the Anti-Ship Battery; it only needs the incoming alarm here.
  if (p.spriteSlotId === 'proj_asb_slug') return [{ id: 'alert_missile' }];
  switch (p.family) {
    case 'laser':
      return [{ id: p.spriteSlotId === 'proj_heavy_bolt' || p.hullDamage >= 2 ? 'laser_heavy' : 'laser_burst', side }];
    case 'ion':
      return [{ id: 'ion_zap', side }];
    case 'flak_burst':
      return [{ id: 'flak_scatter', side }];
    case 'missile':
      return p.targetSide === 'player' ? [{ id: 'missile_launch', side }, { id: 'alert_missile' }] : [{ id: 'missile_launch', side }];
    case 'bomb':
      return [];
  }
}

/** Sim events that map one-to-one onto a cue. */
const EVENT_CUES: Readonly<Record<string, SfxId>> = {
  shield_absorb: 'shield_absorb',
  overshield_absorb: 'shield_absorb',
  hull_hit: 'hull_hit',
  beam_room_hit: 'hull_hit',
  dodge_shield: 'miss_whoosh',
  dodge_hull: 'miss_whoosh',
  cloak_on: 'cloak_on',
  hack_launch: 'hack_launch',
  hack_latch: 'hack_latch',
  hack_pulse: 'hack_pulse',
  mind_control_on: 'mind_control',
  mind_control_cleanse: 'mind_control',
  teleport_send: 'teleport',
  teleport_recall: 'teleport',
  boarding_drone_landed: 'hull_hit',
  flagship_surge: 'boss_surge',
  hazard_solar_flare: 'hazard_wave',
  hazard_pulsar: 'hazard_wave',
  hazard_asb_fire: 'asb_cannon',
};

function committedBars(systems: readonly SystemSlotState[]): number {
  return systems.reduce((sum, s) => sum + s.reactorPower + s.batteryPower, 0);
}

const POWER_COMMANDS: ReadonlySet<Wave1Command['type']> = new Set([
  'adjust_system_power',
  'set_weapon_power',
  'set_drone_power',
  'select_weapon',
]);

/** Commands that replace the player ship or the whole run, so before/after stats are not comparable. */
const RESET_COMMANDS: ReadonlySet<Wave1Command['type']> = new Set(['restart_run', 'debug_switch_ship', 'launch_hangar_ship', 'open_hangar', 'debug_max_ship']);

/** Kills the app animates as a slow-motion breakup, which `onHullBreakup` voices. */
function hasBreakupAnimation(s: SimState): boolean {
  return s.victoryReward?.reason === 'hull_destroyed' || s.victoryReward?.reason === 'flagship_phase_cleared';
}

function damageCues(prev: SimState, next: SimState, alreadyHit: ReadonlySet<ShipSide>): SfxCue[] {
  const cues: SfxCue[] = [];
  const sameEnemy =
    prev.enemy && next.enemy && prev.encounterIndex === next.encounterIndex && prev.enemy.blueprintId === next.enemy.blueprintId;
  const pairs: readonly (readonly [ShipSide, ShipRenderSnapshot, ShipRenderSnapshot])[] = [
    ['player', prev.player, next.player],
    ...(sameEnemy ? [['enemy', prev.enemy!, next.enemy!] as const] : []),
  ];
  for (const [side, a, b] of pairs) {
    if (b.hull < a.hull && !alreadyHit.has(side)) cues.push({ id: 'hull_hit', side });
    if (a.shieldBubbles > 0 && b.shieldBubbles === 0) cues.push({ id: 'shield_down', side, intensity: side === 'player' ? 1 : 0.6 });
    if (a.cloakedSec > 0 && b.cloakedSec <= 0) cues.push({ id: 'cloak_off', side });
  }
  const critical = next.player.maxHull * LOW_HULL_RATIO;
  if (prev.player.hull > critical && next.player.hull <= critical && next.player.hull > 0) cues.push({ id: 'alert_low_hull' });
  return cues;
}

export function deriveSfxCues(
  prev: SimState,
  next: SimState,
  events: readonly SimEvent[],
  commands: readonly Wave1Command[],
): readonly SfxCue[] {
  if (prev === next && events.length === 0) return [];
  const cues: SfxCue[] = [];
  const comparable = prev.player.blueprintId === next.player.blueprintId && !commands.some((c) => RESET_COMMANDS.has(c.type));

  // Launches: anything whose id was minted during this step
  if (comparable) {
    for (const p of next.projectiles) {
      if (p.id >= prev.nextEntityId && !p.cosmeticOnly) cues.push(...launchCues(p));
    }
    for (const b of next.beams) if (b.id >= prev.nextEntityId) cues.push({ id: 'beam_sweep', side: b.sourceSide });
    for (const b of next.bombs) if (b.id >= prev.nextEntityId) cues.push({ id: 'bomb_warp', side: b.sourceSide });
    if (isInCombatSpace(next)) {
      for (const b of prev.bombs) {
        if (next.bombs.some((x) => x.id === b.id)) continue;
        if (!events.some((e) => e.detail === `${b.targetSide}:bomb_${b.id}`)) cues.push({ id: 'bomb_detonate', side: b.targetSide });
      }
    }
  }

  // Sim events
  const hitSides = new Set<ShipSide>();
  for (const e of events) {
    const id = EVENT_CUES[e.kind];
    if (!id) continue;
    const side = sideOf(e);
    if (id === 'hull_hit') hitSides.add(side);
    cues.push({ id, side });
  }

  if (comparable) {
    cues.push(...damageCues(prev, next, hitSides));
    if (prev.hazardWarningRatio <= 0 && next.hazardWarningRatio > 0) cues.push({ id: 'alert_hazard' });
    if (prev.flagship.surgeWarningRatio <= 0 && next.flagship.surgeWarningRatio > 0) cues.push({ id: 'alert_boss_surge' });
  }

  // Player commands
  for (const cmd of commands) {
    if (cmd.type === 'toggle_pause' && prev.paused !== next.paused && isInCombatSpace(next)) {
      cues.push({ id: next.paused ? 'pause_on' : 'pause_off' });
    } else if (
      (cmd.type === 'buy_store_item' || cmd.type === 'upgrade_player_reactor' || cmd.type === 'upgrade_player_system') &&
      next.scrap < prev.scrap
    ) {
      cues.push({ id: 'store_purchase' });
    } else if (cmd.type === 'select_event_choice' && prev.activeEvent?.choices[cmd.choiceIndex]?.isBlue && next !== prev) {
      cues.push({ id: 'blue_option' });
    } else if (POWER_COMMANDS.has(cmd.type) && comparable) {
      const before = committedBars(prev.player.systems);
      const after = committedBars(next.player.systems);
      if (after !== before) {
        const changed = next.player.systems.find((s, i) => {
          const was = prev.player.systems[i];
          return was !== undefined && (s.reactorPower !== was.reactorPower || s.batteryPower !== was.batteryPower);
        });
        const bars = changed ? changed.reactorPower + changed.batteryPower : 1;
        cues.push({ id: after > before ? 'power_up' : 'power_down', semitones: Math.min(8, bars) * 2 });
      }
    }
  }

  // Campaign moments. Jumps, hostile arrivals and hull breakups belong to the transition hooks (`foley.ts`).
  const newEvent = next.activeEvent && prev.activeEvent?.eventId !== next.activeEvent.eventId;
  if (newEvent && next.activeEvent!.choices.some((c) => c.isBlue && c.eligible)) cues.push({ id: 'blue_option' });
  if (prev.mode !== next.mode && next.mode === 'victory') {
    // The final Flagship ends the run on the spot, with no breakup animation to voice its destruction
    if (prev.enemy) cues.push({ id: 'hull_breakup', side: 'enemy' });
    cues.push({ id: 'victory_fanfare' });
  }
  if (prev.mode !== next.mode && next.mode === 'defeat') cues.push({ id: 'defeat_sting' });
  if (!prev.victoryReward && next.victoryReward) {
    cues.push({ id: 'battle_won', ...(hasBreakupAnimation(next) ? { delaySec: TRANSITION_TIMINGS.hullBreakupSec } : {}) });
  }
  return cues;
}
