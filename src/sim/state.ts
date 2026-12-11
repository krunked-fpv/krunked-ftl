/**
 * IRON VECTOR (`krunked-ftl`) — Complete Headless Simulation State & Command Types.
 */

import type {
  ActiveSimSpeed,
  BattleStationPreset,
  BeamSweepState,
  CombatRenderSnapshot,
  DifficultyId,
  GameScreenMode,
  HazardKind,
  PlaytestOverlayFlags,
  Point2,
  ProjectileEntityState,
  SectorMapState,
  ShipRenderSnapshot,
  ShipSide,
  SimCommand,
  SimRngState,
  SimSpeed,
  SystemId,
} from '../contracts';
import { fnv1a32 } from './rng';
import type { StoreState } from './sectorMap';

export interface PendingVolleyShot {
  readonly fireAtTick: number;
  readonly sourceSide: ShipSide;
  readonly targetSide: ShipSide;
  readonly slotIndex: number;
  readonly blueprintId: string;
  readonly targetRoomId: number;
  readonly targetPoint: Point2;
  readonly cosmeticOnly: boolean;
}

export interface BombFuseEntity {
  readonly id: number;
  readonly sourceSide: ShipSide;
  readonly targetSide: ShipSide;
  readonly targetRoomId: number;
  readonly x: number;
  readonly y: number;
  readonly fuseSec: number;
  readonly maxFuseSec: number;
  readonly systemDamage: number;
  readonly ionDamage: number;
  readonly crewDamageHp: number;
  readonly fireChancePct: number;
  readonly breachChancePct: number;
  readonly stunChancePct: number;
  readonly stunSec: number;
}

export type VisualEffectKind = 'shield_ripple' | 'explosion' | 'ion_spark' | 'miss' | 'text';

export interface VisualEffectState {
  readonly id: number;
  readonly kind: VisualEffectKind;
  readonly x: number;
  readonly y: number;
  readonly vy: number;
  readonly flipX: boolean;
  readonly text: string;
  readonly color: string;
  readonly ageSec: number;
  readonly durationSec: number;
}

export interface VictoryRewardModal {
  readonly enemyName: string;
  readonly reason: 'hull_destroyed' | 'crew_eliminated' | 'distress_salvage';
  readonly scrap: number;
  readonly fuel: number;
  readonly ordnance: number;
  readonly droneParts: number;
}

export interface ShipRuntimeMeta {
  readonly fireSpreadTimerSec: number;
  readonly fireDamageAccumByRoom: Readonly<Record<number, number>>;
  readonly aiDecisionTimerSec: number;
}

export type StorePurchaseKind =
  | { readonly kind: 'repair_one' }
  | { readonly kind: 'repair_all' }
  | { readonly kind: 'fuel' }
  | { readonly kind: 'ordnance' }
  | { readonly kind: 'drone_part' }
  | { readonly kind: 'weapon'; readonly index: number }
  | { readonly kind: 'system'; readonly index: number }
  | { readonly kind: 'upgrade_reactor' }
  | { readonly kind: 'upgrade_system'; readonly systemId: SystemId };

export type Wave1Command =
  | SimCommand
  | { readonly type: 'select_crew'; readonly crewIds: readonly string[] }
  | { readonly type: 'select_weapon'; readonly slotIndex: number | null }
  | { readonly type: 'cycle_weapon_volley_sync'; readonly slotIndex: number }
  | { readonly type: 'claim_victory_reward' }
  | { readonly type: 'open_sector_map' }
  | { readonly type: 'close_overlay_screen' }
  | { readonly type: 'hover_beacon'; readonly beaconId: string | null }
  | { readonly type: 'wait_distress_fuel' }
  | { readonly type: 'buy_store_item'; readonly item: StorePurchaseKind }
  | { readonly type: 'debug_max_ship' }
  | { readonly type: 'debug_instant_charge' }
  | { readonly type: 'debug_jump_next_battle' }
  | { readonly type: 'debug_jump_store' }
  | { readonly type: 'restart_run'; readonly seed?: number };

export interface SimEvent {
  readonly tick: number;
  readonly kind: string;
  readonly detail: string;
}

export interface SimState {
  readonly tick: number;
  readonly mode: GameScreenMode;
  readonly difficulty: DifficultyId;
  readonly isBossEncounter: boolean;
  readonly paused: boolean;
  readonly speed: SimSpeed;
  readonly activeSpeed: ActiveSimSpeed;
  readonly sectorIndex: number;
  readonly encounterIndex: number;
  readonly scrap: number;
  readonly fuel: number;
  readonly ordnance: number;
  readonly droneParts: number;
  readonly globalAutoFire: boolean;
  readonly hazard: HazardKind;
  readonly hazardWarningRatio: number;
  readonly player: ShipRenderSnapshot;
  readonly enemy: ShipRenderSnapshot | null;
  readonly playerMeta: ShipRuntimeMeta;
  readonly enemyMeta: ShipRuntimeMeta;
  readonly projectiles: readonly ProjectileEntityState[];
  readonly bombs: readonly BombFuseEntity[];
  readonly beams: readonly BeamSweepState[];
  readonly pendingVolleyShots: readonly PendingVolleyShot[];
  readonly effects: readonly VisualEffectState[];
  readonly battleStations: BattleStationPreset;
  readonly playtest: PlaytestOverlayFlags;
  readonly screenShake: Point2;
  readonly screenShakeTimerSec: number;
  readonly selectedCrewIds: readonly string[];
  readonly selectedWeaponSlot: number | null;
  readonly victoryReward: VictoryRewardModal | null;
  readonly sectorMap: SectorMapState;
  readonly store: StoreState | null;
  readonly statusBanner: string;
  readonly statusBannerTimerSec: number;
  readonly rng: SimRngState;
  readonly nextEntityId: number;
  readonly shotsFiredPlayer: number;
  readonly shotsHitPlayer: number;
  readonly shotsDodgedPlayer: number;
  readonly shotsDodgedEnemy: number;
}

export function toRenderSnapshot(state: SimState, alpha: number): CombatRenderSnapshot {
  return {
    tick: state.tick,
    alpha,
    mode: state.mode,
    isBossEncounter: state.isBossEncounter,
    paused: state.paused,
    speed: state.speed,
    activeSpeed: state.activeSpeed,
    sectorIndex: state.sectorIndex,
    scrap: state.scrap,
    fuel: state.fuel,
    ordnance: state.ordnance,
    droneParts: state.droneParts,
    globalAutoFire: state.globalAutoFire,
    hazard: state.hazard,
    hazardWarningRatio: state.hazardWarningRatio,
    player: state.player,
    enemy: state.enemy,
    projectiles: state.projectiles,
    beams: state.beams,
    battleStations: state.battleStations,
    playtest: state.playtest,
    screenShake: state.screenShake,
  };
}

export function hashSimState(state: SimState): string {
  const summarizeShip = (s: ShipRenderSnapshot | null): string => {
    if (!s) return 'none';
    const sys = s.systems.map((x) => `${x.id}:${x.level}/${x.damage}/${x.reactorPower}/${x.ionLockSec.toFixed(2)}`).join(',');
    const wpns = s.weapons.map((w) => `${w.blueprintId}:${w.powered ? 1 : 0}:${w.chargeSec.toFixed(3)}:${w.targetRoomId ?? -1}`).join(',');
    const rms = s.rooms.map((r) => `${r.id}:${r.oxygenPct.toFixed(2)}:${r.tiles.map((t) => `${t.fire.toFixed(1)}/${t.breach.toFixed(1)}`).join('.')}`).join(',');
    const drs = s.doors.map((d) => `${d.id}:${d.open ? 1 : 0}:${d.hp.toFixed(1)}`).join(',');
    const crw = s.crew.map((c) => `${c.id}:${c.roomId}:${c.hp.toFixed(2)}:${c.pos.x.toFixed(1)},${c.pos.y.toFixed(1)}:${c.action}`).join(',');
    return `${s.blueprintId}|h=${s.hull}|sh=${s.shieldBubbles}|sr=${s.shieldRechargeRatio.toFixed(3)}|ev=${s.dodgePct}|rf=${s.reactorFree}|${sys}|${wpns}|${rms}|${drs}|${crw}`;
  };
  const proj = state.projectiles
    .map((p) => `${p.id}:${p.pos.x.toFixed(1)},${p.pos.y.toFixed(1)}:${p.crossedHitPlane ? 1 : 0}:${p.dodged ? 1 : 0}`)
    .join(',');
  const bms = state.beams
    .map((b) => `${b.id}:${b.progress.toFixed(3)}:${b.struckRoomIds.join('.')}`)
    .join(',');
  const payload = [
    `t=${state.tick}`,
    `m=${state.mode}`,
    `sc=${state.scrap}`,
    `f=${state.fuel}`,
    `o=${state.ordnance}`,
    `rng=${state.rng.state}/${state.rng.calls}`,
    `P[${summarizeShip(state.player)}]`,
    `E[${summarizeShip(state.enemy)}]`,
    `PR[${proj}]`,
    `BM[${bms}]`,
  ].join('#');
  return fnv1a32(payload);
}
