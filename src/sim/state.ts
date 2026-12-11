/**
 * IRON VECTOR (`krunked-ftl`) — Complete Headless Simulation State & Command Types.
 */

import type {
  ActiveSimSpeed,
  BattleStationPreset,
  BeamSweepState,
  CombatRenderSnapshot,
  CrewEntityState,
  DifficultyId,
  GameScreenMode,
  HazardKind,
  InterpolatedVec2,
  PlaytestOverlayFlags,
  Point2,
  ProjectileEntityState,
  SectorMapState,
  ShipRenderSnapshot,
  ShipSide,
  SimCommand,
  SimRngState,
  SimSpeed,
  SpeciesId,
  SystemId,
} from '../contracts';
import type { ActiveEventState, SurrenderOfferState } from './events';
import { fnv1a32 } from './rng';
import type { BeaconIntel, SectorCategory, SectorTreeState, StoreState } from './sectorMap';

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

export type ActiveTargetMode = 'none' | 'teleporter_send' | 'teleporter_recall' | 'hacking' | 'mind_control';

export interface ActiveDroneEntity {
  readonly id: number;
  readonly owner: ShipSide;
  readonly slotIndex: number;
  readonly blueprintId: string;
  readonly kind: 'orbital' | 'interior' | 'boarding_pod';
  readonly orbitTargetShip: ShipSide;
  readonly prevAngleRad?: number;
  readonly angleRad: number;
  readonly aboardShip: ShipSide;
  readonly roomId: number;
  readonly tileIndex: number;
  readonly pathWaypoints: readonly Point2[];
  readonly hp: number;
  readonly maxHp: number;
  readonly action: 'orbit' | 'idle' | 'walking' | 'fighting' | 'repairing' | 'extinguishing' | 'firing';
  readonly pos: InterpolatedVec2;
  readonly targetPoint: Point2 | null;
  readonly vx: number;
  readonly vy: number;
  readonly cooldownSec: number;
  readonly fireFlashSec: number;
  readonly hullRepairsRemaining: number;
  readonly facing: 'e' | 'w';
  /** Temporary overload drone launched by Sovereign Dreadnought Phase 2 Power Surge. */
  readonly isSurgeDrone?: boolean;
}

export type FlagshipSurgeKind = 'none' | 'drone_overload' | 'laser_volley' | 'super_shield';

export interface PersistedBossCrewEntry {
  readonly id: string;
  readonly callsign: string;
  readonly species: SpeciesId;
  readonly roomId: number;
}

export interface FlagshipCampaignState {
  readonly phase: 1 | 2 | 3;
  readonly defeatedPhases: readonly (1 | 2 | 3)[];
  readonly beaconId: string | null;
  readonly baseBeaconId: string | null;
  readonly routeBeaconIds: readonly string[];
  readonly jumpsToBase: number;
  readonly baseAssaultCountdown: number | null;
  readonly crewInitialized: boolean;
  readonly survivingCrew: readonly PersistedBossCrewEntry[];
  readonly aiFallbackActive: boolean;
  readonly surgeTimerSec: number;
  readonly surgeIntervalSec: number;
  readonly surgeWarningRatio: number;
  readonly surgeFlashSec: number;
  readonly pendingSurgeKind: FlagshipSurgeKind;
  readonly nextPhase3Surge: 'laser_volley' | 'super_shield';
  readonly activeSurgeLabel: string;
  readonly activeSurgeTimerSec: number;
  readonly surgeDroneExpireSec: number;
  readonly maxOvershieldHp: number;
}

export interface FallenBoarderHonor {
  readonly callsign: string;
  readonly species: SpeciesId;
}

export interface RunStatsState {
  readonly sectorsCleared: number;
  readonly shipsDefeated: number;
  readonly scrapCollected: number;
  readonly beaconsExplored: number;
  readonly crewLost: number;
  readonly fallenBoardersOnVictory: readonly FallenBoarderHonor[];
  readonly victoryScore: number;
  readonly defeatReason: 'hull' | 'crew' | 'citadel_destroyed' | null;
}

export interface HackingLinkState {
  readonly phase: 'in_flight' | 'latched' | 'pulsing';
  readonly targetRoomId: number;
  readonly targetSystemId: SystemId | null;
  readonly pos: InterpolatedVec2;
  readonly targetPoint: Point2;
  readonly vx: number;
  readonly vy: number;
  readonly pulseAccumSec: number;
}

export interface CloneQueueEntry {
  readonly crew: CrewEntityState;
  readonly progressSec: number;
  readonly durationSec: number;
}

export interface MindControlBonus {
  readonly bonusHp: number;
  readonly damageMult: number;
}

export type VisualEffectKind =
  | 'shield_ripple'
  | 'explosion'
  | 'ion_spark'
  | 'teleport_column'
  | 'intercept_beam'
  | 'miss'
  | 'text';

export interface VisualEffectState {
  readonly id: number;
  readonly kind: VisualEffectKind;
  readonly prevX?: number;
  readonly prevY?: number;
  readonly x: number;
  readonly y: number;
  readonly endX?: number;
  readonly endY?: number;
  readonly vy: number;
  readonly flipX: boolean;
  readonly text: string;
  readonly color: string;
  readonly prevAgeSec?: number;
  readonly ageSec: number;
  readonly durationSec: number;
}

export interface VictoryRewardModal {
  readonly enemyName: string;
  readonly reason: 'hull_destroyed' | 'crew_eliminated' | 'distress_salvage' | 'surrender_accepted' | 'flagship_phase_cleared';
  readonly scrap: number;
  readonly fuel: number;
  readonly ordnance: number;
  readonly droneParts: number;
  readonly bonusNote?: string;
  readonly nextFlagshipPhase?: 2 | 3 | null;
  readonly grantWeaponId?: string | null;
  readonly grantDroneId?: string | null;
  readonly grantAugmentId?: string | null;
  readonly grantCrewSpecies?: SpeciesId | null;
  readonly grantCrewCallsign?: string | null;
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
  | { readonly kind: 'drone'; readonly index: number }
  | { readonly kind: 'augment'; readonly index: number }
  | { readonly kind: 'crew'; readonly index: number }
  | { readonly kind: 'system'; readonly index: number }
  | { readonly kind: 'upgrade_reactor' }
  | { readonly kind: 'upgrade_system'; readonly systemId: SystemId };

export type Wave1Command =
  | SimCommand
  | { readonly type: 'select_hangar_ship'; readonly shipId: string }
  | { readonly type: 'launch_hangar_ship' }
  | { readonly type: 'open_title' }
  | { readonly type: 'open_hangar' }
  | { readonly type: 'open_ship_upgrade' }
  | { readonly type: 'upgrade_player_reactor' }
  | { readonly type: 'upgrade_player_system'; readonly systemId: SystemId }
  | { readonly type: 'equip_cargo_weapon'; readonly cargoIndex: number; readonly slotIndex?: number }
  | { readonly type: 'equip_cargo_drone'; readonly cargoIndex: number; readonly slotIndex?: number }
  | { readonly type: 'set_paused'; readonly paused: boolean }
  | { readonly type: 'set_target_mode'; readonly mode: ActiveTargetMode }
  | { readonly type: 'order_boarder_move'; readonly crewIds: readonly string[]; readonly targetRoomId: number }
  | { readonly type: 'select_crew'; readonly crewIds: readonly string[] }
  | { readonly type: 'select_weapon'; readonly slotIndex: number | null }
  | { readonly type: 'cycle_weapon_volley_sync'; readonly slotIndex: number }
  | { readonly type: 'claim_victory_reward' }
  | { readonly type: 'continue_event' }
  | { readonly type: 'respond_surrender'; readonly choice: 'accept' | 'ransom' | 'refuse' }
  | { readonly type: 'open_sector_map' }
  | { readonly type: 'open_sector_tree' }
  | { readonly type: 'select_next_sector'; readonly nodeId: string }
  | { readonly type: 'set_store_page'; readonly page: 0 | 1 }
  | { readonly type: 'close_overlay_screen' }
  | { readonly type: 'hover_beacon'; readonly beaconId: string | null }
  | { readonly type: 'wait_distress_fuel' }
  | { readonly type: 'buy_store_item'; readonly item: StorePurchaseKind }
  | { readonly type: 'debug_switch_ship'; readonly shipId: string }
  | { readonly type: 'debug_grant_all_systems' }
  | { readonly type: 'debug_spawn_species'; readonly species: SpeciesId; readonly roomId?: number }
  | { readonly type: 'debug_trigger_lockdown' }
  | { readonly type: 'debug_trigger_cloak_test' }
  | { readonly type: 'debug_trigger_hack_test'; readonly targetRoomId?: number }
  | { readonly type: 'debug_trigger_teleporter_test' }
  | { readonly type: 'debug_trigger_drone_test' }
  | { readonly type: 'debug_trigger_mind_control_test' }
  | { readonly type: 'debug_trigger_battery_test' }
  | { readonly type: 'debug_grant_drone'; readonly droneId: string }
  | { readonly type: 'debug_spawn_asteroid'; readonly targetSide?: ShipSide }
  | { readonly type: 'debug_trigger_hazard'; readonly hazard: HazardKind; readonly primed?: boolean }
  | { readonly type: 'debug_open_blue_event'; readonly eventId?: string }
  | { readonly type: 'debug_grant_scanner'; readonly toggle?: boolean }
  | { readonly type: 'debug_advance_sector'; readonly targetSectorIndex?: number }
  | { readonly type: 'debug_trigger_surrender'; readonly isSlaver?: boolean }
  | { readonly type: 'debug_add_cargo'; readonly weaponId?: string; readonly droneId?: string }
  | { readonly type: 'debug_max_ship' }
  | { readonly type: 'debug_instant_charge' }
  | { readonly type: 'debug_jump_next_battle' }
  | { readonly type: 'debug_jump_store' }
  | { readonly type: 'debug_warp_sector8_citadel' }
  | { readonly type: 'debug_trigger_boss_surge'; readonly phase?: 2 | 3; readonly surgeKind?: 'drone_overload' | 'laser_volley' | 'super_shield' }
  | { readonly type: 'debug_kill_all_boss_crew' }
  | { readonly type: 'debug_instant_victory' }
  | { readonly type: 'restart_run'; readonly seed?: number; readonly shipId?: string; readonly startMode?: 'combat' | 'hangar' | 'title'; readonly peaceful?: boolean };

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
  readonly sectorCategory: SectorCategory;
  readonly encounterIndex: number;
  readonly pursuitJumpCount: number;
  readonly scrap: number;
  readonly fuel: number;
  readonly ordnance: number;
  readonly droneParts: number;
  readonly globalAutoFire: boolean;
  readonly hazard: HazardKind;
  readonly hazardWarningRatio: number;
  readonly hazardTimerSec: number;
  readonly hazardIntervalSec: number;
  readonly hazardFlashSec: number;
  readonly hazardNextTargetSide: ShipSide;
  readonly asbTargetRoomId: number | null;
  readonly warpChargeSec: number;
  readonly warpChargeRequiredSec: number;
  readonly installedAugmentIds: readonly string[];
  readonly cargoWeaponIds: readonly string[];
  readonly cargoDroneIds: readonly string[];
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
  readonly prevScreenShake?: Point2;
  readonly screenShake: Point2;
  readonly screenShakeTimerSec: number;
  readonly beamPrevProgressById?: Readonly<Record<number, number>>;
  readonly weaponPrevRecoil?: Readonly<Record<ShipSide, readonly number[]>>;
  readonly hullRecoil?: Readonly<Record<ShipSide, { readonly prevX: number; readonly x: number }>>;
  readonly selectedCrewIds: readonly string[];
  readonly selectedWeaponSlot: number | null;
  readonly hangarShipId: string;
  readonly activeTargetMode: ActiveTargetMode;
  readonly activeDrones: readonly ActiveDroneEntity[];
  readonly hackingState: Readonly<Record<ShipSide, HackingLinkState | null>>;
  readonly cloneQueue: Readonly<Record<ShipSide, readonly CloneQueueEntry[]>>;
  readonly clonePowerLossSec: Readonly<Record<ShipSide, number>>;
  readonly mindControlBonusByCrewId: Readonly<Record<string, MindControlBonus>>;
  readonly victoryReward: VictoryRewardModal | null;
  readonly activeEvent: ActiveEventState | null;
  readonly surrenderOffer: SurrenderOfferState | null;
  readonly surrenderOffered: boolean;
  readonly enemyIsSlaver: boolean;
  readonly sectorTree: SectorTreeState;
  readonly sectorMap: SectorMapState;
  readonly beaconIntelById: Readonly<Record<string, BeaconIntel>>;
  readonly store: StoreState | null;
  readonly storePage: 0 | 1;
  readonly statusBanner: string;
  readonly statusBannerTimerSec: number;
  readonly rng: SimRngState;
  readonly nextEntityId: number;
  readonly shotsFiredPlayer: number;
  readonly shotsHitPlayer: number;
  readonly shotsDodgedPlayer: number;
  readonly shotsDodgedEnemy: number;
  readonly flagship: FlagshipCampaignState;
  readonly runStats: RunStatsState;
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
    const sys = s.systems
      .map((x) => `${x.id}:${x.level}/${x.damage}/${x.reactorPower}+${x.batteryPower}+${x.crewBonusPower}/${x.ionLockSec.toFixed(2)}/${x.activeTimerSec.toFixed(2)}/${x.cooldownTimerSec.toFixed(2)}`)
      .join(',');
    const wpns = s.weapons.map((w) => `${w.blueprintId}:${w.powered ? 1 : 0}:${w.chargeSec.toFixed(3)}:${w.targetRoomId ?? -1}`).join(',');
    const rms = s.rooms
      .map((r) => `${r.id}:${r.oxygenPct.toFixed(2)}:${r.stasisLockSec.toFixed(2)}:${r.hackingDroneAttached ? 1 : 0}:${r.tiles.map((t) => `${t.fire.toFixed(1)}/${t.breach.toFixed(1)}`).join('.')}`)
      .join(',');
    const drs = s.doors.map((d) => `${d.id}:${d.open ? 1 : 0}:${d.hackLocked ? 1 : 0}:${d.stasisLocked ? 1 : 0}:${d.hp.toFixed(1)}`).join(',');
    const crw = s.crew
      .map((c) => `${c.id}:${c.roomId}:${c.hp.toFixed(2)}:${c.mindControlledSec.toFixed(2)}:${c.pos.x.toFixed(1)},${c.pos.y.toFixed(1)}:${c.action}`)
      .join(',');
    return `${s.blueprintId}|h=${s.hull}|sh=${s.shieldBubbles}|ov=${s.overshieldHp}|sr=${s.shieldRechargeRatio.toFixed(3)}|ev=${s.dodgePct}|rf=${s.reactorFree}|bf=${s.batteryBonusFree}|${sys}|${wpns}|${rms}|${drs}|${crw}`;
  };
  const proj = state.projectiles
    .map((p) => `${p.id}:${p.pos.x.toFixed(1)},${p.pos.y.toFixed(1)}:${p.crossedHitPlane ? 1 : 0}:${p.dodged ? 1 : 0}`)
    .join(',');
  const bms = state.beams
    .map((b) => `${b.id}:${b.progress.toFixed(3)}:${b.struckRoomIds.join('.')}`)
    .join(',');
  const drn = state.activeDrones
    .map((d) => `${d.id}:${d.owner}:${d.blueprintId}:${d.kind}:${d.pos.x.toFixed(1)},${d.pos.y.toFixed(1)}:${d.hp.toFixed(1)}`)
    .join(',');
  const hck = `${state.hackingState.player?.phase ?? 'none'}:${state.hackingState.player?.targetRoomId ?? -1}/${state.hackingState.enemy?.phase ?? 'none'}:${state.hackingState.enemy?.targetRoomId ?? -1}`;
  const cln = `${state.cloneQueue.player.map((c) => `${c.crew.id}:${c.progressSec.toFixed(2)}`).join(',')}|${state.clonePowerLossSec.player.toFixed(2)}`;
  const hz = `${state.hazard}:${state.hazardTimerSec.toFixed(2)}:${state.asbTargetRoomId ?? -1}:${state.warpChargeSec.toFixed(2)}`;
  const ev = `${state.activeEvent?.eventId ?? 'none'}:${state.activeEvent?.resolvedText ? 1 : 0}|${state.surrenderOffer ? 1 : 0}|${state.installedAugmentIds.join(',')}`;
  const payload = [
    `t=${state.tick}`,
    `m=${state.mode}`,
    `s=${state.sectorIndex}`,
    `hs=${state.hangarShipId}`,
    `sc=${state.scrap}`,
    `f=${state.fuel}`,
    `o=${state.ordnance}`,
    `dp=${state.droneParts}`,
    `hz=${hz}`,
    `ev=${ev}`,
    `boss=${state.flagship.phase}:${state.flagship.beaconId ?? 'none'}:${state.flagship.baseAssaultCountdown ?? -1}:${state.flagship.aiFallbackActive ? 1 : 0}:${state.flagship.pendingSurgeKind}:${state.flagship.surgeTimerSec.toFixed(2)}`,
    `rng=${state.rng.state}/${state.rng.calls}`,
    `P[${summarizeShip(state.player)}]`,
    `E[${summarizeShip(state.enemy)}]`,
    `PR[${proj}]`,
    `BM[${bms}]`,
    `DR[${drn}]`,
    `HK[${hck}]`,
    `CL[${cln}]`,
  ].join('#');
  return fnv1a32(payload);
}
