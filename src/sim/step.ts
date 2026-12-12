/**
 * IRON VECTOR (`krunked-ftl`) — Pure Fixed-60-Hz Deterministic Simulation Reducer.
 *
 * Headless purity: imports strictly from `../contracts` and sibling `src/sim/*`.
 * Contains zero DOM, canvas, audio, network, or non-deterministic clock/RNG references.
 */

import {
  ACTIVE_SYSTEM_TIMINGS,
  ATMOSPHERE_SPEC,
  BOARDING_INVARIANTS,
  CONSUMABLE_PRICES,
  CREW_SKILL_XP_THRESHOLDS,
  DISPLAY_CONTRACT,
  ENGINE_DODGE_PCT_BY_POWER,
  FLAGSHIP_ARTILLERY_BAYS,
  FLAGSHIP_SPEC,
  HAZARD_TIMING_SPECS,
  HIT_RESOLUTION_INVARIANTS,
  MANNED_STATION_BONUSES,
  POWER_JUGGLING_INVARIANTS,
  REACTOR_SPEC,
  SECTOR_ECONOMY_SPEC,
  SIM_CLOCK,
  SPECIES_SPECS,
  SYSTEM_IDS,
  SYSTEM_PARITY_TABLE,
  VANGUARD_A_BLUEPRINT,
  type BattleStationBinding,
  type BeamSweepState,
  type CrewActionState,
  type CrewEntityState,
  type CrewSkillId,
  type DifficultyId,
  type DoorState,
  type DroneSlotState,
  type GameScreenMode,
  type HazardKind,
  type PixelRect,
  type Point2,
  type ProjectileEntityState,
  type RoomBlueprint,
  type RoomState,
  type SectorMapState,
  type ShipHullBlueprint,
  type ShipRenderSnapshot,
  type ShipSide,
  type SimRngState,
  type SpeciesId,
  type SystemId,
  type SystemSlotState,
  type TileHazardState,
  type WeaponReadyLightState,
  type WeaponSlotState,
} from '../contracts';
import {
  CORSAIR_RAIDER_BLUEPRINT,
  ENEMY_HULL_POOL,
  FLAGSHIP_BAY_ROOM_ID,
  FLAGSHIP_PHASE_IDS,
  computeHitBoundary,
  computeShipLayoutOrigin,
  getDroneBlueprint,
  getFlagshipBayForRoomId,
  getFlagshipBayForWeaponId,
  getFlagshipPhaseFromBlueprintId,
  getHardpointMuzzlePx,
  getHullBlueprint,
  getPlayerHullMeta,
  getRoomCenterPx,
  getRoomRectPx,
  getTileFootPointPx,
  getWeaponBlueprint,
  isFlagshipBlueprintId,
} from './blueprints';
import {
  buildCrewWaypoints,
  findConnectingDoor,
  findRoomAtPoint,
  findRoomPath,
  pickFreeTileInRoom,
  type DoorStepInfo,
} from './pathfinding';
import {
  BLUE_OPTION_SHOWCASE_EVENT_ID,
  LONG_RANGE_SCANNER_ID,
  SECTOR_8_EXIT_HOOK_EVENT_ID,
  buildBlueOptionSubject,
  computeScaledScrap,
  generateSurrenderOffer,
  getAugmentSpec,
  getEventSpec,
  getEventsByCategory,
  instantiateActiveEvent,
  pickBonusGearDrop,
  pickCaptiveCallsign,
  type EventRewardGrant,
} from './events';
import {
  SECTOR_MAP_BOUNDS,
  computeFleetPursuitPreview,
  generateSectorMap,
  generateSectorTree,
  generateStoreInventory,
  getPreviewNextJumpHazard,
  getPursuitAdvancePx,
  type SectorTreeNode,
} from './sectorMap';
import { createRng, nextFloat, nextInt, rollPercent } from './rng';
import type {
  ActiveDroneEntity,
  BombFuseEntity,
  CloneQueueEntry,
  FallenBoarderHonor,
  FlagshipCampaignState,
  FlagshipSurgeKind,
  HackingLinkState,
  MindControlBonus,
  PendingVolleyShot,
  PersistedBossCrewEntry,
  RunStatsState,
  ShipRuntimeMeta,
  SimEvent,
  SimState,
  StorePurchaseKind,
  VictoryRewardModal,
  VisualEffectKind,
  VisualEffectState,
  Wave1Command,
} from './state';

const DT = SIM_CLOCK.fixedDtSec;
const VOLLEY_STAGGER_TICKS = 11;
const BEAM_SWEEP_DURATION_SEC = 0.72;
const BOMB_FUSE_DURATION_SEC = 0.8;
const EPS = 1e-9;

export const WARP_CHARGE_GOAL_SEC = 40;
/**
 * Indexed by effective Engines power bars `0..8`.
 * With L6 Engines (`2.1`) + manned Piloting + manned Engines (`1.15x..1.28x`),
 * Hyperdrive completes in `14.9s..16.6s` — strictly before the minimum `18.0s`
 * ASB artillery firing cadence from `HAZARD_TIMING_SPECS`.
 */
const WARP_RATE_BY_ENGINE_POWER = [0, 0.95, 1.2, 1.45, 1.7, 1.9, 2.1, 2.55, 3.0] as const;
const WARP_MANNED_ENG_MULT_BY_RANK = [1.15, 1.21, 1.28] as const;

export function computeWarpChargeRatePerSec(ship: ShipRenderSnapshot): number {
  const piloting = findSystem(ship, 'piloting');
  const engines = findSystem(ship, 'engines');
  if (!piloting || !engines) return 0;
  if (piloting.hackedTimerSec > 0 || engines.hackedTimerSec > 0) return 0;
  if (getEffectiveSystemPower(piloting) <= 0 || !piloting.mannedByCrewId) return 0;
  const engPower = clamp(getEffectiveSystemPower(engines), 0, WARP_RATE_BY_ENGINE_POWER.length - 1);
  if (engPower <= 0) return 0;
  const baseRate = WARP_RATE_BY_ENGINE_POWER[engPower] ?? 0;
  const engCrew = engines.mannedByCrewId
    ? ship.crew.find((c) => c.id === engines.mannedByCrewId && c.hp > 0)
    : undefined;
  const rankMult = engCrew ? WARP_MANNED_ENG_MULT_BY_RANK[getSkillRank(engCrew, 'engines')] : 1.0;
  return baseRate * rankMult;
}

function isTerminalScreenMode(mode: GameScreenMode): boolean {
  return mode === 'title' || mode === 'hangar' || mode === 'victory' || mode === 'defeat';
}

function isPlayerDefeatedState(state: SimState): boolean {
  return !state.playtest.godMode && (state.player.hull <= 0 || state.runStats.defeatReason !== null);
}

function hasStoreAtCurrentBeacon(state: SimState): boolean {
  return (
    state.store !== null &&
    (state.store.beaconId === state.sectorMap.currentBeaconId ||
      state.store.beaconId.startsWith('debug_store_'))
  );
}

function allocateUniqueCrewId(
  state: SimState,
  prefix: 'player_crew' | 'boarder',
): { readonly id: string; readonly nextEntityId: number } {
  const used = new Set<string>();
  for (const c of state.player.crew) used.add(c.id);
  if (state.enemy) {
    for (const c of state.enemy.crew) used.add(c.id);
  }
  for (const entry of state.cloneQueue.player) used.add(entry.crew.id);
  for (const entry of state.cloneQueue.enemy) used.add(entry.crew.id);
  for (const b of state.battleStations.bindings) used.add(b.crewId);
  let candidate = Math.max(1, state.nextEntityId);
  while (used.has(`${prefix}_${candidate}`)) {
    candidate += 1;
  }
  return { id: `${prefix}_${candidate}`, nextEntityId: candidate + 1 };
}

function hasOfflineCloneQueueBlockingJump(state: SimState): boolean {
  if (state.cloneQueue.player.length === 0) return false;
  if (isCloneBayPowered(findSystem(state.player, 'clone_bay'))) return false;
  const livingOnShip = state.player.crew.filter((c) => c.owner === 'player' && c.hp > 0).length;
  return livingOnShip === 0 && !state.playtest.godMode;
}

export function canPlayerOpenJumpMap(state: SimState): boolean {
  if (
    isTerminalScreenMode(state.mode) ||
    state.mode === 'event' ||
    state.activeEvent !== null ||
    state.surrenderOffer !== null ||
    isPlayerDefeatedState(state)
  ) {
    return false;
  }
  if (hasOfflineCloneQueueBlockingJump(state)) {
    return false;
  }
  if (state.mode === 'sector_map' || state.mode === 'store') return true;
  if (!state.enemy || state.enemy.hull <= 0) return true;
  return state.warpChargeSec >= state.warpChargeRequiredSec - EPS;
}

export function hasLongRangeScanner(state: SimState): boolean {
  return state.installedAugmentIds.includes(LONG_RANGE_SCANNER_ID);
}

export function isBeaconIntelVisible(state: SimState, beaconId: string): boolean {
  const map = state.sectorMap;
  const node = map.nodes.find((n) => n.id === beaconId);
  if (!node) return false;
  if (node.id === map.currentBeaconId || node.visited || node.overtaken) return true;
  if (!hasLongRangeScanner(state)) return false;
  const current = map.nodes.find((n) => n.id === map.currentBeaconId);
  return Boolean(current?.neighborIds.includes(beaconId));
}

function initHazardCycle(
  hazard: HazardKind,
  initialRng: SimRngState,
  player: ShipRenderSnapshot,
  primed: boolean = false,
): {
  readonly timerSec: number;
  readonly intervalSec: number;
  readonly warningRatio: number;
  readonly asbTargetRoomId: number | null;
  readonly rng: SimRngState;
} {
  if (hazard === 'none' || hazard === 'nebula' || hazard === 'ion_storm') {
    return { timerSec: 0, intervalSec: 0, warningRatio: 0, asbTargetRoomId: null, rng: initialRng };
  }
  const spec = HAZARD_TIMING_SPECS[hazard];
  const minTenths = Math.max(1, Math.round(spec.intervalMinSec * 10));
  const maxTenths = Math.max(minTenths, Math.round(spec.intervalMaxSec * 10));
  const rolled = nextInt(initialRng, minTenths, maxTenths);
  const intervalSec = rolled.value / 10;
  let timerSec = intervalSec;
  let asbTargetRoomId: number | null = null;
  if (primed) {
    if (hazard === 'asteroids') timerSec = 1.6;
    else if (hazard === 'solar_flare') timerSec = Math.min(intervalSec, Math.max(0.8, spec.warningSec * 0.62));
    else if (hazard === 'pulsar') timerSec = Math.min(intervalSec, Math.max(0.8, spec.warningSec * 0.68));
    else if (hazard === 'anti_ship_battery') {
      timerSec = Math.min(intervalSec, Math.max(0.8, spec.warningSec * 0.72));
      const preferred =
        player.systems.find((s) => s.id === 'shields')?.roomId ??
        player.systems.find((s) => s.id === 'weapons')?.roomId ??
        player.rooms[0]?.id ??
        0;
      asbTargetRoomId = preferred;
    }
  }
  const warningRatio =
    spec.warningSec > 0 && timerSec <= spec.warningSec
      ? clamp((spec.warningSec - timerSec) / spec.warningSec, 0, 1)
      : 0;
  return { timerSec, intervalSec, warningRatio, asbTargetRoomId, rng: rolled.rng };
}

function grantItemToPlayer(
  state: SimState,
  item: {
    readonly weaponId?: string | null;
    readonly droneId?: string | null;
    readonly augmentId?: string | null;
    readonly crewSpecies?: SpeciesId | null;
    readonly crewCallsign?: string | null;
  },
): { readonly state: SimState; readonly notes: readonly string[] } {
  let cur = state;
  const notes: string[] = [];
  const hullBp = getHullBlueprint(cur.player.blueprintId);

  if (item.weaponId) {
    const wbp = getWeaponBlueprint(item.weaponId);
    if (cur.player.weapons.length < hullBp.weaponSlots) {
      const slot: WeaponSlotState = {
        slotIndex: cur.player.weapons.length,
        blueprintId: wbp.id,
        powered: false,
        chargeSec: 0,
        effectiveCooldownSec: wbp.cooldownSec,
        storedChargeLevels: 0,
        chainStacks: 0,
        autoFire: false,
        volleySyncGroup: null,
        targetRoomId: null,
        targetPoint: null,
        beamEndPoint: null,
        readyLight: 'off',
        recoilFrame: 0,
      };
      cur = {
        ...cur,
        player: reconcileShipDerived({ ...cur.player, weapons: [...cur.player.weapons, slot] }, cur.hazard, false),
      };
      notes.push(`+${wbp.displayName.toUpperCase()}`);
    } else {
      cur = { ...cur, cargoWeaponIds: [...cur.cargoWeaponIds, wbp.id] };
      notes.push(`CARGO: ${wbp.displayName.toUpperCase()}`);
    }
  }

  if (item.droneId) {
    const dbp = getDroneBlueprint(item.droneId);
    if (cur.player.drones.length < hullBp.droneSlots) {
      const slot: DroneSlotState = {
        slotIndex: cur.player.drones.length,
        blueprintId: dbp.id,
        powered: false,
        deployed: false,
        destroyedCooldownSec: 0,
      };
      cur = {
        ...cur,
        player: reconcileShipDerived({ ...cur.player, drones: [...cur.player.drones, slot] }, cur.hazard, false),
      };
      notes.push(`+${dbp.displayName.toUpperCase()}`);
    } else {
      cur = { ...cur, cargoDroneIds: [...cur.cargoDroneIds, dbp.id] };
      notes.push(`CARGO: ${dbp.displayName.toUpperCase()}`);
    }
  }

  if (item.augmentId) {
    const aug = getAugmentSpec(item.augmentId);
    if (!cur.installedAugmentIds.includes(aug.id) && cur.installedAugmentIds.length < 3) {
      cur = { ...cur, installedAugmentIds: [...cur.installedAugmentIds, aug.id] };
      notes.push(`AUG: ${aug.shortCode}`);
    } else {
      const refund = Math.round(aug.scrapCost * CONSUMABLE_PRICES.storeSellRatio);
      cur = { ...cur, scrap: cur.scrap + refund };
      notes.push(`+${refund} SCRAP (DUP ${aug.shortCode})`);
    }
  }

  if (item.crewSpecies) {
    const totalOwned =
      cur.player.crew.filter((c) => c.owner === 'player' && c.hp > 0).length +
      (cur.enemy ? cur.enemy.crew.filter((c) => c.owner === 'player' && c.hp > 0).length : 0);
    if (totalOwned < 8) {
      let callsign = item.crewCallsign ?? null;
      if (!callsign) {
        const cs = pickCaptiveCallsign(cur.rng);
        cur = { ...cur, rng: cs.rng };
        callsign = cs.callsign;
      }
      const spec = SPECIES_SPECS[item.crewSpecies];
      const room = hullBp.rooms[0]!;
      const used = cur.player.crew.filter((c) => c.roomId === room.id).map((c) => c.tileIndex);
      const tileIndex = pickFreeTileInRoom(room, used, false);
      const pt = getTileFootPointPx(cur.player.originX, cur.player.originY, room, tileIndex);
      const alloc = allocateUniqueCrewId(cur, 'player_crew');
      const recruit: CrewEntityState = {
        id: alloc.id,
        callsign,
        species: item.crewSpecies,
        owner: 'player',
        aboardShip: 'player',
        mindControlledSec: 0,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        roomId: room.id,
        tileIndex,
        pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
        facing: 'e',
        action: 'idle',
        pathWaypoints: [],
        stunSec: 0,
        abilityCooldownSec: 0,
        xp: { piloting: 0, engines: 0, shields: 0, weapons: 0, repair: 0, combat: 0 },
      };
      cur = {
        ...cur,
        nextEntityId: alloc.nextEntityId,
        player: reconcileShipDerived({ ...cur.player, crew: [...cur.player.crew, recruit] }, cur.hazard, false),
      };
      notes.push(`CREW: ${callsign.toUpperCase()} (${spec.displayName.toUpperCase()})`);
    } else {
      cur = { ...cur, scrap: cur.scrap + 20 };
      notes.push('+20 SCRAP (CREW FULL)');
    }
  }

  return { state: cur, notes };
}

function markForwardQuestBeacon(state: SimState): { readonly state: SimState; readonly marked: boolean } {
  const map = state.sectorMap;
  const curNode = map.nodes.find((n) => n.id === map.currentBeaconId);
  const minX = curNode ? curNode.x : 0;
  const candidate =
    map.nodes.find((n) => !n.visited && !n.isExit && !n.hasStore && !n.hasQuest && !n.overtaken && n.x > minX + 40) ??
    map.nodes.find((n) => !n.visited && !n.isExit && !n.hasStore && !n.hasQuest && !n.overtaken);
  if (!candidate) return { state, marked: false };
  const questEvents = getEventsByCategory('quest');
  const pick = nextInt(state.rng, 0, Math.max(0, questEvents.length - 1));
  const ev = questEvents[pick.value]!;
  const nodes = map.nodes.map((n) => (n.id === candidate.id ? { ...n, hasQuest: true } : n));
  return {
    state: {
      ...state,
      rng: pick.rng,
      sectorMap: { ...map, nodes },
      beaconIntelById: {
        ...state.beaconIntelById,
        [candidate.id]: { hasShip: ev.hasShipContact, encounterKind: 'quest', eventId: ev.id },
      },
    },
    marked: true,
  };
}

function delayFleetPursuit(state: SimState, jumps: number): SimState {
  const map = state.sectorMap;
  const delta = Math.max(0, jumps) * map.pursuit.advancePerJumpPx;
  const nextFrontX = Math.max(SECTOR_MAP_BOUNDS.x - 90, map.pursuit.currentFrontX - delta);
  const updatedNodes = map.nodes.map((n) => ({
    ...n,
    overtaken: n.x <= nextFrontX,
  }));
  const nextJumpHazard = getPreviewNextJumpHazard(
    { nodes: updatedNodes, currentBeaconId: map.currentBeaconId, hoveredBeaconId: map.hoveredBeaconId },
    isOutOfFuelForPursuit(state),
  );
  return {
    ...state,
    sectorMap: {
      ...map,
      nodes: updatedNodes,
      pursuit: computeFleetPursuitPreview(updatedNodes, nextFrontX, map.pursuit.advancePerJumpPx, nextJumpHazard),
    },
  };
}

const BASELINE_CREW_REPAIR_RATE_PER_SEC = 0.18;
const FLAGSHIP_BASE_SIEGE_JUMPS = 3;
const FLAGSHIP_SURGE_DRONE_DURATION_SEC = 8.0;
const FLAGSHIP_PHASE3_LASER_SURGE_SHOTS = 7;

export function createInactiveFlagshipState(): FlagshipCampaignState {
  return {
    phase: 1,
    defeatedPhases: [],
    beaconId: null,
    baseBeaconId: null,
    routeBeaconIds: [],
    jumpsToBase: 0,
    baseAssaultCountdown: null,
    crewInitialized: false,
    survivingCrew: [],
    aiFallbackActive: false,
    surgeTimerSec: 0,
    surgeIntervalSec: 0,
    surgeWarningRatio: 0,
    surgeFlashSec: 0,
    pendingSurgeKind: 'none',
    nextPhase3Surge: 'laser_volley',
    activeSurgeLabel: '',
    activeSurgeTimerSec: 0,
    surgeDroneExpireSec: 0,
    maxOvershieldHp: 0,
  };
}

function clearTransientFlagshipCombatState(flagship: FlagshipCampaignState): FlagshipCampaignState {
  return {
    ...flagship,
    surgeTimerSec: 0,
    surgeIntervalSec: 0,
    surgeWarningRatio: 0,
    surgeFlashSec: 0,
    pendingSurgeKind: 'none',
    activeSurgeLabel: '',
    activeSurgeTimerSec: 0,
    surgeDroneExpireSec: 0,
  };
}

export function createInitialRunStats(startingScrap: number): RunStatsState {
  return {
    sectorsCleared: 0,
    shipsDefeated: 0,
    scrapCollected: startingScrap,
    beaconsExplored: 1,
    crewLost: 0,
    fallenBoardersOnVictory: [],
    victoryScore: 0,
    defeatReason: null,
  };
}

export function computeVictoryScore(stats: RunStatsState, difficulty: DifficultyId): number {
  const diffMult = difficulty === 'veteran' ? 1.5 : difficulty === 'standard' ? 1.25 : 1.0;
  const raw =
    stats.scrapCollected +
    stats.beaconsExplored * 10 +
    stats.shipsDefeated * 25 +
    stats.sectorsCleared * 100 +
    500;
  return Math.max(500, Math.round(raw * diffMult));
}

function findBeaconShortestPath(map: SectorMapState, startId: string, goalId: string): readonly string[] {
  if (startId === goalId) return [startId];
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const queue: string[] = [startId];
  const parent = new Map<string, string | null>([[startId, null]]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === goalId) break;
    const node = byId.get(cur);
    if (!node) continue;
    for (const nb of node.neighborIds) {
      if (!parent.has(nb)) {
        parent.set(nb, cur);
        queue.push(nb);
      }
    }
  }
  if (!parent.has(goalId)) return [startId, goalId];
  const path: string[] = [];
  let cursor: string | null = goalId;
  while (cursor !== null) {
    path.unshift(cursor);
    cursor = parent.get(cursor) ?? null;
  }
  return path;
}

function initFlagshipForSector8(map: SectorMapState): FlagshipCampaignState {
  const baseNode = map.nodes.find((n) => n.isExit) ?? map.nodes[map.nodes.length - 1]!;
  const preferredStart =
    map.nodes.find((n) => n.id.endsWith('_b4') && !n.hasRepairStation && !n.hasStore && !n.isStart && !n.isExit) ??
    map.nodes.find((n) => n.x >= 240 && n.x <= 320 && !n.hasRepairStation && !n.hasStore) ??
    map.nodes.find((n) => !n.isStart && !n.isExit) ??
    baseNode;
  const routeBeaconIds = findBeaconShortestPath(map, preferredStart.id, baseNode.id);
  const startId = routeBeaconIds[0] ?? baseNode.id;
  const jumpsToBase = Math.max(0, routeBeaconIds.length - 1);
  return {
    ...createInactiveFlagshipState(),
    phase: 1,
    beaconId: startId,
    baseBeaconId: baseNode.id,
    routeBeaconIds,
    jumpsToBase,
    baseAssaultCountdown: startId === baseNode.id ? FLAGSHIP_BASE_SIEGE_JUMPS : null,
  };
}

function advanceFlagshipOnSector8Jump(
  flagship: FlagshipCampaignState,
): { readonly flagship: FlagshipCampaignState; readonly baseDestroyed: boolean } {
  if (!flagship.beaconId || !flagship.baseBeaconId || flagship.defeatedPhases.includes(3)) {
    return { flagship, baseDestroyed: false };
  }
  if (flagship.beaconId === flagship.baseBeaconId) {
    const nextCd = (flagship.baseAssaultCountdown ?? FLAGSHIP_BASE_SIEGE_JUMPS) - 1;
    if (nextCd <= 0) {
      return {
        flagship: { ...flagship, jumpsToBase: 0, baseAssaultCountdown: 0 },
        baseDestroyed: true,
      };
    }
    return {
      flagship: { ...flagship, jumpsToBase: 0, baseAssaultCountdown: nextCd },
      baseDestroyed: false,
    };
  }
  const route = flagship.routeBeaconIds;
  const curIdx = route.indexOf(flagship.beaconId);
  const nextIdx = curIdx >= 0 ? Math.min(route.length - 1, curIdx + 1) : route.length - 1;
  const nextBeaconId = route[nextIdx] ?? flagship.baseBeaconId;
  const arrivedAtBase = nextBeaconId === flagship.baseBeaconId;
  const jumpsToBase = arrivedAtBase ? 0 : Math.max(1, route.length - 1 - nextIdx);
  return {
    flagship: {
      ...flagship,
      beaconId: nextBeaconId,
      jumpsToBase,
      baseAssaultCountdown: arrivedAtBase ? FLAGSHIP_BASE_SIEGE_JUMPS : null,
    },
    baseDestroyed: false,
  };
}

function relocateFlagshipAfterPhaseDefeat(
  map: SectorMapState,
  flagship: FlagshipCampaignState,
  nextPhase: 2 | 3,
): FlagshipCampaignState {
  const baseId = flagship.baseBeaconId ?? map.nodes.find((n) => n.isExit)?.id ?? map.nodes[map.nodes.length - 1]!.id;
  const curId = map.currentBeaconId;
  const baseNode = map.nodes.find((n) => n.id === baseId);
  const routeFromCur = flagship.routeBeaconIds.includes(curId)
    ? flagship.routeBeaconIds
    : findBeaconShortestPath(map, curId, baseId);
  const curIdx = routeFromCur.indexOf(curId);
  let targetId = baseId;
  if (curId !== baseId && curIdx >= 0 && curIdx + 1 < routeFromCur.length) {
    targetId = routeFromCur[curIdx + 1]!;
  } else if (curId === baseId && baseNode) {
    // Bounce 1 hop off the Citadel Base so the player gets a clean pursuit jump (or quick repair detour)
    targetId =
      baseNode.neighborIds.find((id) => !map.nodes.find((n) => n.id === id)?.hasRepairStation && id !== map.currentBeaconId) ??
      baseNode.neighborIds.find((id) => id !== map.currentBeaconId) ??
      baseNode.neighborIds[0] ??
      baseId;
  }
  const routeBeaconIds = findBeaconShortestPath(map, targetId, baseId);
  const atBase = targetId === baseId;
  return {
    ...flagship,
    phase: nextPhase,
    beaconId: targetId,
    baseBeaconId: baseId,
    routeBeaconIds,
    jumpsToBase: atBase ? 0 : Math.max(1, routeBeaconIds.length - 1),
    baseAssaultCountdown: atBase ? (flagship.baseAssaultCountdown ?? FLAGSHIP_BASE_SIEGE_JUMPS) : null,
    surgeTimerSec: 0,
    surgeIntervalSec: 0,
    surgeWarningRatio: 0,
    surgeFlashSec: 0,
    pendingSurgeKind: 'none',
    activeSurgeLabel: '',
    activeSurgeTimerSec: 0,
    surgeDroneExpireSec: 0,
    maxOvershieldHp: FLAGSHIP_SPEC.phases[nextPhase - 1]!.overshieldHp,
  };
}

function initFlagshipSurgeCycle(
  phase: 1 | 2 | 3,
  nextPhase3Surge: 'laser_volley' | 'super_shield',
  initialRng: SimRngState,
): {
  readonly timerSec: number;
  readonly intervalSec: number;
  readonly warningRatio: number;
  readonly pendingSurgeKind: FlagshipSurgeKind;
  readonly rng: SimRngState;
} {
  const spec = FLAGSHIP_SPEC.phases[phase - 1]!;
  if (spec.surgeKind === 'none' || !spec.surgeIntervalSec) {
    return { timerSec: 0, intervalSec: 0, warningRatio: 0, pendingSurgeKind: 'none', rng: initialRng };
  }
  const [minS, maxS] = spec.surgeIntervalSec;
  const rolled = nextInt(initialRng, Math.round(minS * 10), Math.round(maxS * 10));
  const intervalSec = rolled.value / 10;
  const pendingSurgeKind: FlagshipSurgeKind =
    spec.surgeKind === 'drone_overload' ? 'drone_overload' : nextPhase3Surge;
  return {
    timerSec: intervalSec,
    intervalSec,
    warningRatio: 0,
    pendingSurgeKind,
    rng: rolled.rng,
  };
}

function repositionShipForMode(ship: ShipRenderSnapshot, isBoss: boolean): ShipRenderSnapshot {
  const bp = getHullBlueprint(ship.blueprintId);
  const nextOrigin = computeShipLayoutOrigin(ship.side, bp, isBoss);
  const dx = nextOrigin.x - ship.originX;
  const dy = nextOrigin.y - ship.originY;
  const boundary = computeHitBoundary(ship.side, bp, nextOrigin.x, nextOrigin.y, isBoss);
  if (dx === 0 && dy === 0) {
    return { ...ship, boundary };
  }
  return {
    ...ship,
    originX: nextOrigin.x,
    originY: nextOrigin.y,
    boundary,
    crew: ship.crew.map((c) => ({
      ...c,
      pos: {
        prevX: c.pos.x + dx,
        prevY: c.pos.y + dy,
        x: c.pos.x + dx,
        y: c.pos.y + dy,
      },
      pathWaypoints: c.pathWaypoints.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
    })),
  };
}

function snapshotSurvivingBossCrew(
  state: SimState,
  nextPhase: 2 | 3,
): readonly PersistedBossCrewEntry[] {
  const nextBp = getHullBlueprint(FLAGSHIP_PHASE_IDS[nextPhase]);
  const validRoomIds = new Set(nextBp.rooms.map((r) => r.id));
  const livingAboardEnemy = state.enemy
    ? state.enemy.crew.filter((c) => c.owner === 'enemy' && c.hp > 0)
    : [];
  const livingBoardingPlayer = state.player.crew.filter((c) => c.owner === 'enemy' && c.hp > 0);
  const combined: PersistedBossCrewEntry[] = [];
  for (const c of livingAboardEnemy) {
    // Crew isolated inside a sheared-off wing bay are lost with the detached section
    if ((nextPhase === 2 && c.roomId === FLAGSHIP_BAY_ROOM_ID.tri_ion) || (nextPhase === 3 && c.roomId === FLAGSHIP_BAY_ROOM_ID.lance_beam)) {
      continue;
    }
    const mappedRoom = nextPhase === 3 && c.roomId === 2 ? 1 : validRoomIds.has(c.roomId) ? c.roomId : 3;
    combined.push({ id: c.id, callsign: c.callsign, species: c.species, roomId: mappedRoom });
  }
  for (const c of livingBoardingPlayer) {
    combined.push({ id: c.id, callsign: c.callsign, species: c.species, roomId: validRoomIds.has(3) ? 3 : 0 });
  }
  return combined;
}

function getBossArtillerySystemForWeapon(
  ship: ShipRenderSnapshot,
  weaponBlueprintId: string,
): SystemSlotState | undefined {
  const bayId = getFlagshipBayForWeaponId(weaponBlueprintId);
  if (!bayId) return undefined;
  const roomId = FLAGSHIP_BAY_ROOM_ID[bayId];
  return ship.systems.find((s) => s.roomId === roomId);
}

function countAliveEnemyCrew(state: SimState, enemy: ShipRenderSnapshot | null): number {
  if (!enemy) return 0;
  return (
    enemy.crew.filter((c) => c.owner === 'enemy' && c.hp > 0).length +
    state.player.crew.filter((c) => c.owner === 'enemy' && c.hp > 0).length +
    state.cloneQueue.enemy.length
  );
}

function syncFlagshipAiFallback(state: SimState, events: SimEvent[]): SimState {
  const enemy = state.enemy;
  if (!enemy || enemy.hull <= 0 || !isFlagshipBlueprintId(enemy.blueprintId)) return state;
  const alive = countAliveEnemyCrew(state, enemy);
  if (alive > 0 || enemy.aiFallbackActive) return state;
  const updatedEnemy = reconcileShipDerived({ ...enemy, aiFallbackActive: true }, state.hazard, false);
  const phase = getFlagshipPhaseFromBlueprintId(enemy.blueprintId) ?? state.flagship.phase;
  const center = updatedEnemy.boundary.shieldEllipse;
  let next: SimState = {
    ...state,
    enemy: updatedEnemy,
    flagship: { ...state.flagship, aiFallbackActive: true, crewInitialized: true, survivingCrew: [] },
  };
  next = withEffect(next, 'ion_spark', center.cx, center.cy - 16, '', '#5aa9ff', 0.65);
  next = withEffect(next, 'text', center.cx - 18, center.cy - 48, 'AI PROTOCOL ONLINE', '#6be3ff', 1.6);
  events.push({ tick: next.tick, kind: 'flagship_ai_fallback', detail: `phase${phase}:engaged` });
  return setBanner(next, 'BOSS CREW ELIMINATED — AUTOMATED AI MODE ENGAGED (AUTO-REPAIR + EVADE)', 4.2);
}

function sanitizePlayerAfterCombatEnd(
  state: SimState,
  opts: { readonly stripEnemyBoarders: boolean; readonly clearStasis: boolean },
): ShipRenderSnapshot {
  const bonusesMut: Record<string, MindControlBonus> = { ...state.mindControlBonusByCrewId };
  const crew = state.player.crew
    .filter((c) => (!opts.stripEnemyBoarders || c.owner === 'player') && c.hp > 0)
    .map((c) => (c.mindControlledSec > 0 ? restoreExpiredMindControl(c, bonusesMut) : c));
  const rooms = state.player.rooms.map((r) => ({
    ...r,
    hackingDroneAttached: false,
    stasisLockSec: opts.clearStasis ? 0 : r.stasisLockSec,
  }));
  const doors = state.player.doors.map((d) => ({
    ...d,
    hackLocked: false,
    stasisLocked: opts.clearStasis ? false : d.stasisLocked,
  }));
  const systems = state.player.systems.map((s) => (s.hackedTimerSec > 0 ? { ...s, hackedTimerSec: 0 } : s));
  return reconcileShipDerived(
    {
      ...state.player,
      crew,
      rooms,
      doors,
      systems,
    },
    state.hazard,
    false,
  );
}

function finalizeRunDefeat(
  state: SimState,
  defeatReason: 'hull' | 'crew' | 'citadel_destroyed',
  events: SimEvent[],
): SimState {
  events.push({ tick: state.tick, kind: 'defeat', detail: defeatReason });
  const cleanedPlayer = repositionShipForMode(
    sanitizePlayerAfterCombatEnd(state, { stripEnemyBoarders: false, clearStasis: true }),
    false,
  );
  return {
    ...state,
    mode: 'defeat',
    isBossEncounter: false,
    paused: true,
    speed: 0,
    prevScreenShake: { x: 0, y: 0 },
    screenShake: { x: 0, y: 0 },
    screenShakeTimerSec: 0,
    hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
    enemy: null,
    victoryReward: null,
    surrenderOffer: null,
    activeEvent: null,
    activeDrones: [],
    hackingState: { player: null, enemy: null },
    mindControlBonusByCrewId: {},
    projectiles: [],
    bombs: [],
    beams: [],
    pendingVolleyShots: [],
    selectedCrewIds: [],
    selectedWeaponSlot: null,
    activeTargetMode: 'none',
    player: cleanedPlayer,
    flagship: clearTransientFlagshipCombatState(state.flagship),
    runStats: { ...state.runStats, defeatReason },
  };
}

function finalizeRunVictory(state: SimState, events: SimEvent[], detail: string, bonusScrap: number = 100): SimState {
  const fallenBoarders: FallenBoarderHonor[] = state.enemy
    ? state.enemy.crew
        .filter((c) => c.owner === 'player' && c.hp > 0)
        .map((c) => ({ callsign: c.callsign, species: c.species }))
    : [];
  const nextScrap = state.scrap + bonusScrap;
  const baseStats: RunStatsState = {
    ...state.runStats,
    sectorsCleared: SECTOR_ECONOMY_SPEC.totalSectors,
    shipsDefeated: state.runStats.shipsDefeated + 1,
    scrapCollected: state.runStats.scrapCollected + bonusScrap,
    crewLost: state.runStats.crewLost + fallenBoarders.length,
    fallenBoardersOnVictory: fallenBoarders,
    defeatReason: null,
  };
  const runStats: RunStatsState = {
    ...baseStats,
    victoryScore: computeVictoryScore(baseStats, state.difficulty),
  };
  const defeatedPhases = Array.from(new Set([...state.flagship.defeatedPhases, 1, 2, 3] as const)).sort() as (1 | 2 | 3)[];
  const cleanedPlayer = repositionShipForMode(
    sanitizePlayerAfterCombatEnd(state, { stripEnemyBoarders: true, clearStasis: true }),
    false,
  );
  events.push({ tick: state.tick, kind: 'campaign_victory', detail: `${detail}:score=${runStats.victoryScore}:sacrifice=${fallenBoarders.length}` });
  return setBanner(
    {
      ...state,
      sectorIndex: SECTOR_ECONOMY_SPEC.totalSectors - 1,
      mode: 'victory',
      isBossEncounter: false,
      paused: true,
      speed: 0,
      prevScreenShake: { x: 0, y: 0 },
      screenShake: { x: 0, y: 0 },
      screenShakeTimerSec: 0,
      hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
      scrap: nextScrap,
      enemy: null,
      victoryReward: null,
      surrenderOffer: null,
      activeEvent: null,
      activeDrones: [],
      hackingState: { player: null, enemy: null },
      cloneQueue: { player: [], enemy: [] },
      clonePowerLossSec: { player: 0, enemy: 0 },
      mindControlBonusByCrewId: {},
      projectiles: [],
      bombs: [],
      beams: [],
      pendingVolleyShots: [],
      selectedCrewIds: [],
      selectedWeaponSlot: null,
      activeTargetMode: 'none',
      player: cleanedPlayer,
      flagship: {
        ...clearTransientFlagshipCombatState(state.flagship),
        phase: 3,
        defeatedPhases,
      },
      runStats,
    },
    'VICTORY — SOVEREIGN DREADNOUGHT DESTROYED!',
    6.0,
  );
}

export function spawnFlagshipPhase(
  state: SimState,
  phase: 1 | 2 | 3,
  opts?: { readonly preserveCrew?: boolean; readonly applyCloneJumpHeal?: boolean },
  events: SimEvent[] = [],
): SimState {
  const sec8Index = SECTOR_ECONOMY_SPEC.totalSectors - 1;
  let working = state;
  if (working.sectorIndex !== sec8Index || !working.flagship.baseBeaconId) {
    const sec8Node = working.sectorTree.nodes.find((n) => n.col === sec8Index) ?? {
      id: 'sec_7_0',
      col: sec8Index,
      row: 0,
      x: 544,
      y: 178,
      category: 'hostile' as const,
      faction: 'directorate' as const,
      displayName: 'CITADEL CORE',
      visited: true,
      nextIds: [],
    };
    const gen = generateSectorMap(sec8Index, working.rng, sec8Node);
    const updatedTree = working.sectorTree.nodes.map((n) => ({
      ...n,
      visited: n.visited || n.id === sec8Node.id,
    }));
    const initBoss = initFlagshipForSector8(gen.map);
    working = {
      ...working,
      sectorIndex: sec8Index,
      sectorCategory: gen.category,
      sectorTree: { currentNodeId: sec8Node.id, nodes: updatedTree },
      sectorMap: gen.map,
      beaconIntelById: gen.intelById,
      rng: gen.rng,
      flagship: initBoss,
    };
  }

  const base = resetPlayerForNewBeacon(
    { ...working, sectorIndex: sec8Index, hazard: 'none', store: null, isBossEncounter: true },
    opts?.applyCloneJumpHeal ?? false,
  );
  const player = repositionShipForMode(base.player, true);
  const phaseSpec = FLAGSHIP_SPEC.phases[phase - 1]!;
  const bossBp = getHullBlueprint(FLAGSHIP_PHASE_IDS[phase]);
  const shieldLevel = base.difficulty === 'recruit' ? phaseSpec.shieldsRecruit : phaseSpec.shieldsStandard;
  const rawBoss = buildShipFromBlueprint('enemy', bossBp, true);

  // Override shield cap for Recruit difficulty and optionally restore persisted surviving crew across phases
  const systems = rawBoss.systems.map((s) =>
    s.id === 'shields'
      ? { ...s, level: shieldLevel, reactorPower: shieldLevel }
      : s,
  );

  let crew = rawBoss.crew;
  let aiFallbackActive = false;
  if (opts?.preserveCrew && working.flagship.crewInitialized) {
    aiFallbackActive = working.flagship.aiFallbackActive || working.flagship.survivingCrew.length === 0;
    const occupied = new Map<number, number[]>();
    crew = working.flagship.survivingCrew.map((entry) => {
      const room = bossBp.rooms.find((r) => r.id === entry.roomId) ?? bossBp.rooms[0]!;
      const used = occupied.get(room.id) ?? [];
      const tileIndex = pickFreeTileInRoom(room, used, true);
      used.push(tileIndex);
      occupied.set(room.id, used);
      const pt = getTileFootPointPx(rawBoss.originX, rawBoss.originY, room, tileIndex);
      const spec = SPECIES_SPECS[entry.species];
      return {
        id: entry.id,
        callsign: entry.callsign,
        species: entry.species,
        owner: 'enemy',
        aboardShip: 'enemy',
        mindControlledSec: 0,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        roomId: room.id,
        tileIndex,
        pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
        facing: 'w',
        action: 'idle',
        pathWaypoints: [],
        stunSec: 0,
        abilityCooldownSec: 0,
        xp: { piloting: 0, engines: 0, shields: 0, weapons: 0, repair: 0, combat: 0 },
      };
    });
  }

  const startBubbles = Math.floor(shieldLevel / ACTIVE_SYSTEM_TIMINGS.shields.barsPerBubble);
  const boss = reconcileShipDerived(
    {
      ...rawBoss,
      systems,
      crew,
      shieldBubbles: startBubbles,
      maxShieldBubbles: startBubbles,
      overshieldHp: phaseSpec.overshieldHp,
      aiFallbackActive,
    },
    'none',
    true,
  );

  const nextP3Surge: 'laser_volley' | 'super_shield' = 'laser_volley';
  const surgeCycle = initFlagshipSurgeCycle(phase, nextP3Surge, base.rng);
  const defeatedPhases = (phase === 1 ? [] : phase === 2 ? [1] : [1, 2]) as (1 | 2 | 3)[];
  const battleBeaconId = base.sectorMap.currentBeaconId;
  const baseBeaconId =
    working.flagship.baseBeaconId ??
    base.sectorMap.nodes.find((n) => n.isExit)?.id ??
    base.sectorMap.nodes[base.sectorMap.nodes.length - 1]?.id ??
    battleBeaconId;
  const syncedRoute =
    working.flagship.beaconId === battleBeaconId
      ? working.flagship.routeBeaconIds
      : findBeaconShortestPath(base.sectorMap, battleBeaconId, baseBeaconId);
  const atBaseBeacon = battleBeaconId === baseBeaconId;
  const syncedJumpsToBase =
    working.flagship.beaconId === battleBeaconId
      ? working.flagship.jumpsToBase
      : atBaseBeacon
        ? 0
        : Math.max(1, syncedRoute.length - 1);
  const syncedBaseCountdown =
    working.flagship.beaconId === battleBeaconId
      ? working.flagship.baseAssaultCountdown
      : atBaseBeacon
        ? (working.flagship.baseAssaultCountdown ?? FLAGSHIP_BASE_SIEGE_JUMPS)
        : null;

  let next: SimState = {
    ...base,
    player,
    enemy: boss,
    isBossEncounter: true,
    mode: 'combat',
    paused: false,
    speed: base.activeSpeed,
    surrenderOffered: true, // Flagship never offers surrender
    surrenderOffer: null,
    rng: surgeCycle.rng,
    flagship: {
      ...working.flagship,
      phase,
      beaconId: battleBeaconId,
      baseBeaconId,
      routeBeaconIds: syncedRoute,
      jumpsToBase: syncedJumpsToBase,
      baseAssaultCountdown: syncedBaseCountdown,
      defeatedPhases: opts?.preserveCrew ? working.flagship.defeatedPhases : defeatedPhases,
      crewInitialized: true,
      survivingCrew: crew.map((c) => ({ id: c.id, callsign: c.callsign, species: c.species, roomId: c.roomId })),
      aiFallbackActive,
      surgeTimerSec: surgeCycle.timerSec,
      surgeIntervalSec: surgeCycle.intervalSec,
      surgeWarningRatio: 0,
      surgeFlashSec: 0,
      pendingSurgeKind: surgeCycle.pendingSurgeKind,
      nextPhase3Surge: nextP3Surge,
      activeSurgeLabel: '',
      activeSurgeTimerSec: 0,
      surgeDroneExpireSec: 0,
      maxOvershieldHp: phaseSpec.overshieldHp,
    },
  };

  // Phase 2 immediately deploys its Boarding + Combat + Defense drone suite
  if (phase === 2 && next.enemy) {
    for (const dSlot of next.enemy.drones) {
      next = setDroneSlotPower(next, 'enemy', dSlot.slotIndex, true, events);
    }
  }

  const phaseTag =
    phase === 1
      ? '4 ARTILLERY BAYS // CLOAK + HACK'
      : phase === 2
        ? 'UPPER WING SHEARED // DRONE OVERLOAD'
        : 'CORE POD // 12HP SUPER-SHIELD + TELEPORT + MC';
  events.push({ tick: next.tick, kind: 'flagship_engage', detail: `phase${phase}:crew=${crew.length}:ai=${aiFallbackActive ? 1 : 0}` });
  return setBanner(
    recomputeRoomVisibility(next),
    `BOSS PHASE ${phase}/3: SOVEREIGN DREADNOUGHT — ${phaseTag}`,
    4.5,
  );
}

function triggerFlagshipSurgeNow(
  state: SimState,
  forcedKind?: 'drone_overload' | 'laser_volley' | 'super_shield',
  events: SimEvent[] = [],
): SimState {
  const enemy = state.enemy;
  if (!enemy || enemy.hull <= 0 || !isFlagshipBlueprintId(enemy.blueprintId)) return state;
  const phase = getFlagshipPhaseFromBlueprintId(enemy.blueprintId);
  if (!phase || phase === 1) return state;

  const surgeKind: 'drone_overload' | 'laser_volley' | 'super_shield' =
    forcedKind ?? (phase === 2 ? 'drone_overload' : state.flagship.nextPhase3Surge);
  const center = enemy.boundary.shieldEllipse;
  let cur = state;

  if (surgeKind === 'drone_overload') {
    const surgeLoadout = ['combat_1', 'beam_1', 'combat_2', 'beam_1'] as const;
    const keptDrones = cur.activeDrones.filter((d) => !d.isSurgeDrone);
    const spawned: ActiveDroneEntity[] = [];
    let nextId = cur.nextEntityId;
    const pe = cur.player.boundary.shieldEllipse;
    surgeLoadout.forEach((bpId, idx) => {
      const ang = (idx / surgeLoadout.length) * Math.PI * 2 + 0.45;
      const rx = pe.rx + 6;
      const ry = pe.ry + 5;
      const x = pe.cx + Math.cos(ang) * rx;
      const y = pe.cy + Math.sin(ang) * ry;
      spawned.push({
        id: nextId,
        owner: 'enemy',
        slotIndex: -1,
        blueprintId: bpId,
        kind: 'orbital',
        orbitTargetShip: 'player',
        prevAngleRad: ang,
        angleRad: ang,
        aboardShip: 'enemy',
        roomId: 0,
        tileIndex: 0,
        pathWaypoints: [],
        hp: 40,
        maxHp: 40,
        action: 'orbit',
        pos: { prevX: x, prevY: y, x, y },
        targetPoint: null,
        vx: 0,
        vy: 0,
        cooldownSec: 0.45 + idx * 0.22,
        fireFlashSec: 0.35,
        hullRepairsRemaining: 0,
        facing: Math.sin(ang) >= 0 ? 'w' : 'e',
        isSurgeDrone: true,
      });
      nextId += 1;
    });
    const nextCycle = initFlagshipSurgeCycle(2, cur.flagship.nextPhase3Surge, cur.rng);
    cur = {
      ...cur,
      rng: nextCycle.rng,
      nextEntityId: nextId,
      activeDrones: [...keptDrones, ...spawned],
      screenShakeTimerSec: Math.max(cur.screenShakeTimerSec, 0.35),
      flagship: {
        ...cur.flagship,
        surgeTimerSec: nextCycle.timerSec,
        surgeIntervalSec: nextCycle.intervalSec,
        surgeWarningRatio: 0,
        surgeFlashSec: 0.72,
        pendingSurgeKind: 'drone_overload',
        activeSurgeLabel: 'DRONE POWER SURGE ACTIVE',
        activeSurgeTimerSec: FLAGSHIP_SURGE_DRONE_DURATION_SEC,
        surgeDroneExpireSec: FLAGSHIP_SURGE_DRONE_DURATION_SEC,
      },
    };
    cur = withEffect(cur, 'text', center.cx - 18, center.cy - 68, 'DRONE SURGE!', '#ff7b3b', 1.4);
    events.push({ tick: cur.tick, kind: 'flagship_surge', detail: `phase2:drone_overload:${spawned.length}` });
    return setBanner(cur, `POWER SURGE: ${spawned.length} OVERLOAD DRONES DEPLOYED FOR ${FLAGSHIP_SURGE_DRONE_DURATION_SEC}S!`, 3.6);
  }

  if (surgeKind === 'laser_volley') {
    const playerBp = getHullBlueprint(cur.player.blueprintId);
    const rooms = playerBp.rooms;
    let rng = cur.rng;
    let nextId = cur.nextEntityId;
    const projectiles = [...cur.projectiles];
    const pending = [...cur.pendingVolleyShots];
    for (let i = 0; i < FLAGSHIP_PHASE3_LASER_SURGE_SHOTS; i += 1) {
      const pick = nextInt(rng, 0, Math.max(0, rooms.length - 1));
      rng = pick.rng;
      const room = rooms[pick.value] ?? rooms[0]!;
      const targetPt = getRoomCenterPx(cur.player.originX, cur.player.originY, room);
      const originX = enemy.originX + 16 - (i % 3) * 14;
      const originY = center.cy + (i - 3) * 16;
      if (i < 3) {
        const dx = targetPt.x - originX;
        const dy = targetPt.y - originY;
        const dist = Math.hypot(dx, dy) || 1;
        const speed = 250;
        projectiles.push({
          id: nextId,
          sourceSide: 'enemy',
          targetSide: 'player',
          family: 'laser',
          spriteSlotId: 'proj_laser_bolt',
          cosmeticOnly: false,
          pos: { prevX: originX, prevY: originY, x: originX, y: originY },
          vx: (dx / dist) * speed,
          vy: (dy / dist) * speed,
          targetRoomId: room.id,
          targetPoint: targetPt,
          shieldPierce: 0,
          hullDamage: 1,
          systemDamage: 1,
          ionDamage: 0,
          crewDamageHp: 15,
          fireChancePct: 10,
          breachChancePct: 0,
          stunChancePct: 0,
          stunSec: 0,
          emptyRoomDoubleHull: false,
          interceptable: false,
          crossedHitPlane: false,
          dodged: false,
        });
        nextId += 1;
      } else {
        pending.push({
          fireAtTick: cur.tick + (i - 2) * 5,
          sourceSide: 'enemy',
          targetSide: 'player',
          slotIndex: i % Math.max(1, enemy.weapons.length),
          blueprintId: 'boss_tri_pulse',
          targetRoomId: room.id,
          targetPoint: targetPt,
          cosmeticOnly: false,
        });
      }
    }
    const nextPhase3Surge: 'laser_volley' | 'super_shield' = 'super_shield';
    const nextCycle = initFlagshipSurgeCycle(3, nextPhase3Surge, rng);
    cur = {
      ...cur,
      rng: nextCycle.rng,
      nextEntityId: nextId,
      projectiles,
      pendingVolleyShots: pending,
      screenShakeTimerSec: Math.max(cur.screenShakeTimerSec, 0.35),
      flagship: {
        ...cur.flagship,
        surgeTimerSec: nextCycle.timerSec,
        surgeIntervalSec: nextCycle.intervalSec,
        surgeWarningRatio: 0,
        surgeFlashSec: 0.68,
        pendingSurgeKind: nextCycle.pendingSurgeKind,
        nextPhase3Surge,
        activeSurgeLabel: `LASER VOLLEY SURGE (${FLAGSHIP_PHASE3_LASER_SURGE_SHOTS}X)!`,
        activeSurgeTimerSec: 3.6,
      },
    };
    cur = withEffect(cur, 'text', center.cx - 18, center.cy - 68, 'LASER SURGE 7X!', '#ff4f4f', 1.4);
    events.push({ tick: cur.tick, kind: 'flagship_surge', detail: `phase3:laser_volley:${FLAGSHIP_PHASE3_LASER_SURGE_SHOTS}` });
    return setBanner(cur, 'POWER SURGE: 7-BOLT LASER VOLLEY INBOUND — CLOAK OR BRACE!', 3.6);
  }

  // Phase 3 Super-Shield Barrier regeneration surge
  const maxSs = FLAGSHIP_SPEC.phases[2]!.overshieldHp;
  const restored = Math.max(0, maxSs - enemy.overshieldHp);
  const nextPhase3Surge: 'laser_volley' | 'super_shield' = 'laser_volley';
  const nextCycle = initFlagshipSurgeCycle(3, nextPhase3Surge, cur.rng);
  cur = {
    ...cur,
    rng: nextCycle.rng,
    enemy: { ...enemy, overshieldHp: maxSs },
    screenShakeTimerSec: Math.max(cur.screenShakeTimerSec, 0.22),
    flagship: {
      ...cur.flagship,
      surgeTimerSec: nextCycle.timerSec,
      surgeIntervalSec: nextCycle.intervalSec,
      surgeWarningRatio: 0,
      surgeFlashSec: 0.7,
      pendingSurgeKind: nextCycle.pendingSurgeKind,
      nextPhase3Surge,
      activeSurgeLabel: `SUPER-SHIELD RECHARGED (${maxSs}/${maxSs})`,
      activeSurgeTimerSec: 3.6,
      maxOvershieldHp: maxSs,
    },
  };
  cur = withEffect(cur, 'shield_ripple', center.cx - 18, center.cy, '', '#7ae868', 0.55, { flipX: true });
  cur = withEffect(cur, 'shield_ripple', center.cx + 18, center.cy, '', '#7ae868', 0.55, { flipX: false });
  cur = withEffect(cur, 'text', center.cx - 18, center.cy - 68, restored > 0 ? `SUPER-SHIELD +${restored}` : 'SUPER-SHIELD FULL', '#7ae868', 1.4);
  events.push({ tick: cur.tick, kind: 'flagship_surge', detail: `phase3:super_shield:${maxSs}` });
  return setBanner(cur, `POWER SURGE: SOVEREIGN SUPER-SHIELD RESTORED (${maxSs}/${maxSs})!`, 3.6);
}

function tickFlagshipSurge(state: SimState, events: SimEvent[]): SimState {
  const enemy = state.enemy;
  if (!enemy || enemy.hull <= 0 || !isFlagshipBlueprintId(enemy.blueprintId)) {
    return state;
  }
  const phase = getFlagshipPhaseFromBlueprintId(enemy.blueprintId);
  if (!phase || phase === 1) return state;

  const spec = FLAGSHIP_SPEC.phases[phase - 1]!;
  let fg = state.flagship;
  let activeDrones = state.activeDrones;

  const surgeFlashSec = Math.max(0, fg.surgeFlashSec - DT);
  const activeSurgeTimerSec = Math.max(0, fg.activeSurgeTimerSec - DT);
  let activeSurgeLabel = activeSurgeTimerSec > 0 ? fg.activeSurgeLabel : '';
  let surgeDroneExpireSec = fg.surgeDroneExpireSec;
  if (surgeDroneExpireSec > 0) {
    surgeDroneExpireSec = Math.max(0, surgeDroneExpireSec - DT);
    if (surgeDroneExpireSec <= 0) {
      activeDrones = activeDrones.filter((d) => !d.isSurgeDrone);
      if (fg.pendingSurgeKind === 'drone_overload') activeSurgeLabel = '';
    }
  }

  let rng = state.rng;
  let surgeTimerSec = fg.surgeTimerSec;
  let surgeIntervalSec = fg.surgeIntervalSec;
  let pendingSurgeKind = fg.pendingSurgeKind;
  if (surgeIntervalSec <= 0 || pendingSurgeKind === 'none') {
    const cyc = initFlagshipSurgeCycle(phase, fg.nextPhase3Surge, rng);
    rng = cyc.rng;
    surgeTimerSec = cyc.timerSec;
    surgeIntervalSec = cyc.intervalSec;
    pendingSurgeKind = cyc.pendingSurgeKind;
  }

  surgeTimerSec -= DT;
  if (surgeTimerSec <= 0) {
    const pre: SimState = {
      ...state,
      rng,
      activeDrones,
      flagship: {
        ...fg,
        surgeTimerSec: 0,
        surgeIntervalSec,
        surgeWarningRatio: 1,
        surgeFlashSec,
        pendingSurgeKind,
        activeSurgeLabel,
        activeSurgeTimerSec,
        surgeDroneExpireSec,
      },
    };
    const kind = pendingSurgeKind === 'none' ? (phase === 2 ? 'drone_overload' : fg.nextPhase3Surge) : pendingSurgeKind;
    return triggerFlagshipSurgeNow(pre, kind, events);
  }

  const surgeWarningRatio =
    spec.surgeWarningSec > 0 && surgeTimerSec <= spec.surgeWarningSec
      ? clamp((spec.surgeWarningSec - surgeTimerSec) / spec.surgeWarningSec, 0, 1)
      : 0;
  fg = {
    ...fg,
    surgeTimerSec,
    surgeIntervalSec,
    surgeWarningRatio,
    surgeFlashSec,
    pendingSurgeKind,
    activeSurgeLabel,
    activeSurgeTimerSec,
    surgeDroneExpireSec,
  };
  return { ...state, rng, activeDrones, flagship: fg };
}

function enterSectorNode(state: SimState, targetNode: SectorTreeNode, fuelCost: number): SimState {
  const generated = generateSectorMap(targetNode.col, state.rng, targetNode);
  const updatedTreeNodes = state.sectorTree.nodes.map((n) => ({
    ...n,
    visited: n.visited || n.id === targetNode.id,
  }));
  const isSector8 = targetNode.col >= SECTOR_ECONOMY_SPEC.totalSectors - 1;
  const flagship = isSector8 ? initFlagshipForSector8(generated.map) : createInactiveFlagshipState();
  const sectorsCleared = Math.max(state.runStats.sectorsCleared, targetNode.col);
  const clean = resetPlayerForNewBeacon(
    {
      ...state,
      isBossEncounter: false,
      fuel: Math.max(0, state.fuel - fuelCost),
      sectorIndex: targetNode.col,
      sectorCategory: generated.category,
      pursuitJumpCount: 0,
      hazard: 'none',
      enemy: null,
      store: null,
      activeEvent: null,
      surrenderOffer: null,
      sectorTree: { currentNodeId: targetNode.id, nodes: updatedTreeNodes },
      sectorMap: generated.map,
      beaconIntelById: generated.intelById,
      flagship,
      runStats: { ...state.runStats, sectorsCleared },
      rng: generated.rng,
    },
    true,
  );
  return setBanner(
    {
      ...clean,
      player: repositionShipForMode(clean.player, false),
      mode: 'sector_map',
    },
    isSector8
      ? `SECTOR 8 CITADEL: INTERCEPT SOVEREIGN DREADNOUGHT (${flagship.jumpsToBase}J TO BASE)!`
      : `ENTERED SECTOR ${targetNode.col + 1}: ${targetNode.displayName} [${targetNode.category.toUpperCase()}]`,
    3.6,
  );
}

function openEventModal(state: SimState, eventId: string): SimState {
  const subject = buildBlueOptionSubject({
    player: state.player,
    enemy: state.enemy,
    installedAugmentIds: state.installedAugmentIds,
    scrap: state.scrap,
    fuel: state.fuel,
    ordnance: state.ordnance,
    droneParts: state.droneParts,
  });
  return {
    ...state,
    mode: 'event',
    paused: true,
    speed: 0,
    activeEvent: instantiateActiveEvent(eventId, subject),
    selectedWeaponSlot: null,
    activeTargetMode: 'none',
  };
}

function spawnHazardAsteroidProjectile(state: SimState, targetSide: ShipSide): SimState {
  const defender = targetSide === 'player' ? state.player : state.enemy;
  if (!defender || defender.hull <= 0) return state;
  const bp = getHullBlueprint(defender.blueprintId);
  const pick = nextInt(state.rng, 0, Math.max(0, bp.rooms.length - 1));
  const yOff = nextInt(pick.rng, -34, 34);
  const room = bp.rooms[pick.value] ?? bp.rooms[0]!;
  const targetPt = getRoomCenterPx(defender.originX, defender.originY, room);
  const e = defender.boundary.shieldEllipse;
  const startX =
    targetSide === 'player'
      ? Math.min(626, e.cx + e.rx + 46)
      : Math.max(78, e.cx - e.rx - 46);
  const startY = clamp(targetPt.y + yOff.value, 54, 282);
  const dx = targetPt.x - startX;
  const dy = targetPt.y - startY;
  const dist = Math.hypot(dx, dy) || 1;
  const speed = 122;
  const rock: ProjectileEntityState = {
    id: state.nextEntityId,
    sourceSide: oppositeSide(targetSide),
    targetSide,
    family: 'flak_burst',
    spriteSlotId: 'proj_asteroid',
    cosmeticOnly: false,
    pos: { prevX: startX, prevY: startY, x: startX, y: startY },
    vx: (dx / dist) * speed,
    vy: (dy / dist) * speed,
    targetRoomId: room.id,
    targetPoint: targetPt,
    shieldPierce: HAZARD_TIMING_SPECS.asteroids.shieldPierce,
    hullDamage: HAZARD_TIMING_SPECS.asteroids.hullDamage,
    systemDamage: 1,
    ionDamage: 0,
    crewDamageHp: 15,
    fireChancePct: 10,
    breachChancePct: HAZARD_TIMING_SPECS.asteroids.breachChancePct,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    interceptable: true,
    crossedHitPlane: false,
    dodged: false,
  };
  return {
    ...state,
    rng: yOff.rng,
    nextEntityId: state.nextEntityId + 1,
    projectiles: [...state.projectiles, rock],
  };
}

function spawnAsbArtilleryProjectile(state: SimState, roomId: number): SimState {
  const defender = state.player;
  const bp = getHullBlueprint(defender.blueprintId);
  const room = bp.rooms.find((r) => r.id === roomId) ?? bp.rooms[0]!;
  const targetPt = getRoomCenterPx(defender.originX, defender.originY, room);
  const spec = HAZARD_TIMING_SPECS.anti_ship_battery;
  const startX = 636;
  const startY = clamp(targetPt.y + 38, 60, 288);
  const dx = targetPt.x - startX;
  const dy = targetPt.y - startY;
  const dist = Math.hypot(dx, dy) || 1;
  const speed = 290;
  const round: ProjectileEntityState = {
    id: state.nextEntityId,
    sourceSide: 'enemy',
    targetSide: 'player',
    family: 'missile',
    spriteSlotId: 'proj_asb_slug',
    cosmeticOnly: false,
    pos: { prevX: startX, prevY: startY, x: startX, y: startY },
    vx: (dx / dist) * speed,
    vy: (dy / dist) * speed,
    targetRoomId: room.id,
    targetPoint: targetPt,
    shieldPierce: spec.shieldPierce,
    hullDamage: spec.hullDamage,
    systemDamage: spec.hullDamage,
    ionDamage: 0,
    crewDamageHp: 45,
    fireChancePct: 20,
    breachChancePct: spec.breachChancePct,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    interceptable: false,
    crossedHitPlane: false,
    dodged: false,
  };
  return {
    ...state,
    nextEntityId: state.nextEntityId + 1,
    projectiles: [...state.projectiles, round],
  };
}

function applySolarFlareToShip(
  state: SimState,
  side: ShipSide,
  events: SimEvent[],
): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  if (!ship || ship.hull <= 0) return state;
  let rng = state.rng;
  const bp = getHullBlueprint(ship.blueprintId);
  const bubbles = ship.shieldBubbles;
  const firesToStart = Math.max(0, 3 - bubbles);
  const hullDmg = bubbles === 0 ? HAZARD_TIMING_SPECS.solar_flare.hullDamage : 0;
  const minHull = side === 'player' && state.playtest.godMode ? 1 : 0;
  const nextHull = Math.max(minHull, ship.hull - hullDmg);
  const nextBubbles = bubbles > 0 ? bubbles - 1 : 0;

  const eligibleRoomIds = ship.rooms
    .filter((r) => r.oxygenPct >= ATMOSPHERE_SPEC.fireExtinguishO2Pct)
    .map((r) => r.id);
  const chosenRooms = new Set<number>();
  const pool = [...eligibleRoomIds];
  while (chosenRooms.size < firesToStart && pool.length > 0) {
    const pick = nextInt(rng, 0, pool.length - 1);
    rng = pick.rng;
    chosenRooms.add(pool.splice(pick.value, 1)[0]!);
  }

  let ignitedCount = 0;
  const rooms = ship.rooms.map((rm) => {
    if (!chosenRooms.has(rm.id)) return rm;
    const tIdx = nextInt(rng, 0, Math.max(0, rm.tiles.length - 1));
    rng = tIdx.rng;
    const tiles = rm.tiles.map((t, i) => {
      if (i !== tIdx.value || t.breach > 0) return t;
      ignitedCount += 1;
      return { ...t, fire: Math.max(t.fire, 78) };
    });
    return { ...rm, tiles };
  });

  const updated = reconcileShipDerived(
    { ...ship, hull: nextHull, shieldBubbles: nextBubbles, rooms },
    state.hazard,
    false,
  );
  let next: SimState = {
    ...state,
    rng,
    player: side === 'player' ? updated : state.player,
    enemy: side === 'enemy' ? updated : state.enemy,
  };
  const center = { x: ship.boundary.shieldEllipse.cx, y: ship.boundary.shieldEllipse.cy };
  if (bubbles > 0) {
    next = withEffect(next, 'shield_ripple', center.x, center.y, '', '#f0b23a', 0.42, { flipX: side === 'enemy' });
  }
  const msg =
    ignitedCount === 0 && hullDmg === 0
      ? 'FLARE MITIGATED'
      : hullDmg > 0
        ? `FLARE -${hullDmg} (${ignitedCount} FIRE)`
        : `SHD DAMP (${ignitedCount} FIRE)`;
  next = withEffect(next, 'text', center.x, center.y - 18, msg, '#f2742c', 1.15);
  for (const rid of chosenRooms) {
    const rbp = bp.rooms.find((r) => r.id === rid);
    if (rbp) {
      const pt = getRoomCenterPx(ship.originX, ship.originY, rbp);
      next = withEffect(next, 'explosion', pt.x, pt.y, '', '#f2742c', 0.36);
    }
  }
  events.push({ tick: next.tick, kind: 'hazard_solar_flare', detail: `${side}:shd=${bubbles}:hull=${hullDmg}:fires=${ignitedCount}` });
  return next;
}

function applyPulsarToShip(
  state: SimState,
  side: ShipSide,
  events: SimEvent[],
): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  if (!ship || ship.hull <= 0) return state;
  let rng = state.rng;
  const center = { x: ship.boundary.shieldEllipse.cx, y: ship.boundary.shieldEllipse.cy };
  const shieldsUp = ship.shieldBubbles > 0;
  const bp = getHullBlueprint(ship.blueprintId);
  const spec = HAZARD_TIMING_SPECS.pulsar;

  // Depowering shields right before pulse avoids shield ion-lock and unlocks an evasion roll
  if (!shieldsUp) {
    const dodgeRoll = rollPercent(rng, ship.dodgePct);
    rng = dodgeRoll.rng;
    if (dodgeRoll.hit) {
      let next = withEffect({ ...state, rng }, 'miss', center.x, center.y - 12, 'MISS', '#6be3ff', 0.95);
      next = withEffect(next, 'text', center.x, center.y - 22, 'PULSE EVADED', '#6be3ff', 1.0);
      events.push({ tick: next.tick, kind: 'hazard_pulsar', detail: `${side}:evaded` });
      return next;
    }
  }

  const nonShieldCandidates = ship.systems.filter(
    (s) => s.id !== 'shields' && !SYSTEM_PARITY_TABLE[s.id].isSubsystem && getOperationalCap(s) > 0,
  );
  const poweredNonShield = nonShieldCandidates.filter((s) => s.reactorPower + s.batteryPower > 0);
  const pool = poweredNonShield.length > 0 ? poweredNonShield : nonShieldCandidates;
  let bonusTargetId: SystemId | null = null;
  if (pool.length > 0) {
    const pick = nextInt(rng, 0, pool.length - 1);
    rng = pick.rng;
    bonusTargetId = pool[pick.value]!.id;
  }

  const systems = ship.systems.map((s) => {
    if (shieldsUp && s.id === 'shields') {
      return applyIonDamageToSystem(s, spec.ionDamage);
    }
    if (bonusTargetId && s.id === bonusTargetId) {
      return applyIonDamageToSystem(s, 1);
    }
    return s;
  });

  const updated = reconcileShipDerived(
    { ...ship, shieldBubbles: shieldsUp ? 0 : ship.shieldBubbles, systems },
    state.hazard,
    false,
  );
  let next: SimState = {
    ...state,
    rng,
    player: side === 'player' ? updated : state.player,
    enemy: side === 'enemy' ? updated : state.enemy,
  };
  if (shieldsUp) {
    const shdSys = updated.systems.find((s) => s.id === 'shields');
    const shdRoom = shdSys ? bp.rooms.find((r) => r.id === shdSys.roomId) : undefined;
    const pt = shdRoom ? getRoomCenterPx(ship.originX, ship.originY, shdRoom) : center;
    next = withEffect(next, 'ion_spark', pt.x, pt.y, '', '#5aa9ff', 0.45);
    next = withEffect(next, 'text', center.x, center.y - 20, 'SHD ION-LOCK', '#5aa9ff', 1.15);
  } else {
    next = withEffect(next, 'text', center.x, center.y - 20, bonusTargetId ? `ION ${SYSTEM_PARITY_TABLE[bonusTargetId].shortCode}` : 'SHD SPARED', '#6be3ff', 1.1);
  }
  if (bonusTargetId) {
    const bSys = updated.systems.find((s) => s.id === bonusTargetId);
    const bRoom = bSys ? bp.rooms.find((r) => r.id === bSys.roomId) : undefined;
    if (bRoom) {
      const pt = getRoomCenterPx(ship.originX, ship.originY, bRoom);
      next = withEffect(next, 'ion_spark', pt.x, pt.y, '', '#5aa9ff', 0.45);
    }
  }
  events.push({
    tick: next.tick,
    kind: 'hazard_pulsar',
    detail: `${side}:shdLocked=${shieldsUp ? 1 : 0}:extra=${bonusTargetId ?? 'none'}`,
  });
  return next;
}

function tickEnvironmentalHazard(state: SimState, events: SimEvent[]): SimState {
  const hazard = state.hazard;
  const flashNext = Math.max(0, state.hazardFlashSec - DT);
  if (hazard === 'none' || hazard === 'nebula' || hazard === 'ion_storm') {
    if (flashNext === state.hazardFlashSec && state.hazardWarningRatio === 0 && state.asbTargetRoomId === null) {
      return state;
    }
    return { ...state, hazardFlashSec: flashNext, hazardWarningRatio: 0, asbTargetRoomId: null };
  }

  let cur: SimState = { ...state, hazardFlashSec: flashNext };
  const spec = HAZARD_TIMING_SPECS[hazard];
  if (cur.hazardIntervalSec <= 0) {
    const cyc = initHazardCycle(hazard, cur.rng, cur.player, false);
    cur = {
      ...cur,
      rng: cyc.rng,
      hazardTimerSec: cyc.timerSec,
      hazardIntervalSec: cyc.intervalSec,
      hazardWarningRatio: cyc.warningRatio,
      asbTargetRoomId: cyc.asbTargetRoomId,
    };
  }

  // Cloaking pauses Anti-Ship Battery lock-on and firing countdown
  if (hazard === 'anti_ship_battery' && cur.player.cloakedSec > 0) {
    return cur;
  }

  const nextTimer = cur.hazardTimerSec - DT;

  // Lock onto a player room once the ASB warning window opens
  let asbRoom = cur.asbTargetRoomId;
  if (hazard === 'anti_ship_battery' && asbRoom === null && nextTimer <= spec.warningSec && nextTimer > 0) {
    const pick = nextInt(cur.rng, 0, Math.max(0, cur.player.rooms.length - 1));
    cur = { ...cur, rng: pick.rng };
    asbRoom = cur.player.rooms[pick.value]?.id ?? 0;
  }

  if (nextTimer > 0) {
    const warningRatio =
      spec.warningSec > 0 && nextTimer <= spec.warningSec
        ? clamp((spec.warningSec - nextTimer) / spec.warningSec, 0, 1)
        : 0;
    return {
      ...cur,
      hazardTimerSec: nextTimer,
      hazardWarningRatio: warningRatio,
      asbTargetRoomId: asbRoom,
    };
  }

  // Discharge active hazard!
  if (hazard === 'asteroids') {
    const targetSide: ShipSide = cur.enemy && cur.enemy.hull > 0 ? cur.hazardNextTargetSide : 'player';
    cur = spawnHazardAsteroidProjectile(cur, targetSide);
    cur = { ...cur, hazardNextTargetSide: oppositeSide(targetSide) };
    events.push({ tick: cur.tick, kind: 'hazard_asteroid_spawn', detail: targetSide });
  } else if (hazard === 'solar_flare') {
    cur = applySolarFlareToShip(cur, 'player', events);
    if (cur.enemy && cur.enemy.hull > 0) {
      cur = applySolarFlareToShip(cur, 'enemy', events);
    }
    cur = { ...cur, hazardFlashSec: 0.85, screenShakeTimerSec: Math.max(cur.screenShakeTimerSec, 0.28) };
    cur = setBanner(cur, 'SOLAR FLARE WAVE IMPACT!', 2.2);
  } else if (hazard === 'pulsar') {
    cur = applyPulsarToShip(cur, 'player', events);
    if (cur.enemy && cur.enemy.hull > 0) {
      cur = applyPulsarToShip(cur, 'enemy', events);
    }
    cur = { ...cur, hazardFlashSec: 0.8, screenShakeTimerSec: Math.max(cur.screenShakeTimerSec, 0.24) };
    cur = setBanner(cur, 'PULSAR ION SURGE DISCHARGED!', 2.2);
  } else if (hazard === 'anti_ship_battery') {
    const lockRoom = asbRoom ?? cur.player.rooms[0]?.id ?? 0;
    cur = spawnAsbArtilleryProjectile(cur, lockRoom);
    cur = { ...cur, hazardFlashSec: 0.5, screenShakeTimerSec: Math.max(cur.screenShakeTimerSec, 0.22) };
    cur = setBanner(cur, 'ASB ARTILLERY FIRED — EVADE OR JUMP!', 2.4);
    events.push({ tick: cur.tick, kind: 'hazard_asb_fire', detail: `player:r${lockRoom}` });
  }

  const nextCycle = initHazardCycle(hazard, cur.rng, cur.player, false);
  return {
    ...cur,
    rng: nextCycle.rng,
    hazardTimerSec: nextCycle.timerSec,
    hazardIntervalSec: nextCycle.intervalSec,
    hazardWarningRatio: 0,
    asbTargetRoomId: null,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function getSkillRank(crew: CrewEntityState, skill: CrewSkillId): 0 | 1 | 2 {
  const spec = SPECIES_SPECS[crew.species];
  const [t1, t2] = CREW_SKILL_XP_THRESHOLDS[skill];
  const val = crew.xp[skill];
  if (val >= t2 * spec.xpThresholdMult) return 2;
  if (val >= t1 * spec.xpThresholdMult) return 1;
  return 0;
}

export function getCrewXpGainMult(species: SpeciesId): number {
  return species === 'terran' ? 1.15 : 1.0;
}

export function getCrewCombatDamageMult(species: SpeciesId): number {
  return species === 'ferric' ? 1.1 : SPECIES_SPECS[species].combatDamageMult;
}

function addCrewXp(crew: CrewEntityState, skill: CrewSkillId, amount: number): CrewEntityState {
  if (amount <= 0) return crew;
  const scaled = Math.round(amount * getCrewXpGainMult(crew.species) * 1000) / 1000;
  return {
    ...crew,
    xp: {
      ...crew.xp,
      [skill]: crew.xp[skill] + scaled,
    },
  };
}

function oppositeSide(side: ShipSide): ShipSide {
  return side === 'player' ? 'enemy' : 'player';
}

function getEffectiveCrewOwner(crew: CrewEntityState): ShipSide {
  return crew.mindControlledSec > 0 ? oppositeSide(crew.owner) : crew.owner;
}

function isSystemCooldownLocked(sys: SystemSlotState): boolean {
  return sys.activeTimerSec > 0 || sys.cooldownTimerSec > 0 || sys.ionLockSec > 0;
}

function getActiveBatteryCapacity(ship: ShipRenderSnapshot): number {
  const bat = ship.systems.find((s) => s.id === 'backup_battery');
  if (!bat || bat.activeTimerSec <= 0) return 0;
  const cap = clamp(getOperationalCap(bat), 0, 2);
  return ACTIVE_SYSTEM_TIMINGS.backupBattery.bonusBarsByLevel[cap] ?? 0;
}

export function getOperationalCap(sys: SystemSlotState): number {
  return Math.max(0, sys.level - sys.damage);
}

export function getEffectiveSystemPower(sys: SystemSlotState): number {
  const cap = getOperationalCap(sys);
  const spec = SYSTEM_PARITY_TABLE[sys.id];
  if (spec.isSubsystem) {
    return sys.ionLockSec > 0 ? Math.max(0, cap - sys.ionLockedBars) : cap;
  }
  const committed = sys.reactorPower + sys.batteryPower;
  const bonus = committed > 0 ? sys.crewBonusPower : 0;
  return Math.min(cap, committed + bonus);
}

function getEffectiveReactor(ship: ShipRenderSnapshot, hazard: HazardKind): number {
  return hazard === 'ion_storm' ? Math.floor(ship.reactorTotal / 2) : ship.reactorTotal;
}

function findSystem(ship: ShipRenderSnapshot, id: SystemId): SystemSlotState | undefined {
  return ship.systems.find((s) => s.id === id);
}

function isCloneBayPowered(sys: SystemSlotState | undefined): boolean {
  if (!sys || sys.hackedTimerSec > 0) return false;
  const cap = getOperationalCap(sys);
  const unlockedCap = sys.ionLockSec > 0 ? Math.max(0, cap - sys.ionLockedBars) : cap;
  if (unlockedCap <= 0) return false;
  return getEffectiveSystemPower(sys) > 0;
}

function decayCrewXpForClone(xp: CrewEntityState['xp']): CrewEntityState['xp'] {
  const decay = (v: number): number => Math.max(0, Math.round(v * 0.8 * 100) / 100);
  return {
    piloting: decay(xp.piloting),
    engines: decay(xp.engines),
    shields: decay(xp.shields),
    weapons: decay(xp.weapons),
    repair: decay(xp.repair),
    combat: decay(xp.combat),
  };
}

function buildCloneQueueEntry(
  dead: CrewEntityState,
  cloneSys: SystemSlotState,
  cloneEff: number,
): CloneQueueEntry {
  const baseMaxHp = SPECIES_SPECS[dead.species].maxHp;
  const reviveLevel = clamp(cloneEff > 0 ? cloneEff : Math.max(1, getOperationalCap(cloneSys)), 1, 3);
  const durationSec = ACTIVE_SYSTEM_TIMINGS.cloneBay.reviveSecByLevel[reviveLevel] ?? 12;
  const crew: CrewEntityState = {
    ...dead,
    aboardShip: dead.owner,
    roomId: cloneSys.roomId,
    hp: baseMaxHp,
    maxHp: baseMaxHp,
    mindControlledSec: 0,
    stunSec: 0,
    abilityCooldownSec: 0,
    pathWaypoints: [],
    action: 'cloning',
    xp: decayCrewXpForClone(dead.xp),
  };
  return { crew, progressSec: 0, durationSec };
}

function getWeaponReloadMultiplier(ship: ShipRenderSnapshot): number {
  const wpnSys = findSystem(ship, 'weapons');
  if (!wpnSys || !wpnSys.mannedByCrewId) return 1;
  const gunner = ship.crew.find((c) => c.id === wpnSys.mannedByCrewId && c.hp > 0);
  if (!gunner) return 1;
  return MANNED_STATION_BONUSES.weaponReloadMultByRank[getSkillRank(gunner, 'weapons')];
}

function getShieldRechargeMultiplier(ship: ShipRenderSnapshot): number {
  const shdSys = findSystem(ship, 'shields');
  if (!shdSys || !shdSys.mannedByCrewId) return 1;
  const officer = ship.crew.find((c) => c.id === shdSys.mannedByCrewId && c.hp > 0);
  if (!officer) return 1;
  return MANNED_STATION_BONUSES.shieldRechargeMultByRank[getSkillRank(officer, 'shields')];
}

export function getEffectiveDoorLevel(ship: ShipRenderSnapshot): number {
  const doorSys = findSystem(ship, 'doors');
  if (!doorSys) return 1;
  const base = getEffectiveSystemPower(doorSys);
  const mannedBonus = doorSys.mannedByCrewId && base > 0 ? MANNED_STATION_BONUSES.doorManningLevelBonus : 0;
  return clamp(base + mannedBonus, 0, 4);
}

function isCrewHostileToShip(crew: CrewEntityState, shipSide: ShipSide): boolean {
  const effectiveOwner: ShipSide =
    crew.mindControlledSec > 0 ? (crew.owner === 'player' ? 'enemy' : 'player') : crew.owner;
  return effectiveOwner !== shipSide;
}

function areCrewHostile(a: CrewEntityState, b: CrewEntityState): boolean {
  const ownerA: ShipSide = a.mindControlledSec > 0 ? (a.owner === 'player' ? 'enemy' : 'player') : a.owner;
  const ownerB: ShipSide = b.mindControlledSec > 0 ? (b.owner === 'player' ? 'enemy' : 'player') : b.owner;
  return ownerA !== ownerB;
}

export function computeShipDodgePct(ship: ShipRenderSnapshot): number {
  const piloting = findSystem(ship, 'piloting');
  const engines = findSystem(ship, 'engines');
  const pilotCap = piloting ? getEffectiveSystemPower(piloting) : 0;
  const engCap = engines ? getOperationalCap(engines) : 0;
  const engPower = engines ? clamp(getEffectiveSystemPower(engines), 0, ENGINE_DODGE_PCT_BY_POWER.length - 1) : 0;
  const pilotCrew =
    piloting?.mannedByCrewId ? ship.crew.find((c) => c.id === piloting.mannedByCrewId && c.hp > 0) : undefined;
  const engCrew =
    engines?.mannedByCrewId ? ship.crew.find((c) => c.id === engines.mannedByCrewId && c.hp > 0) : undefined;

  const pilotingHacked = Boolean(piloting && piloting.hackedTimerSec > 0);
  const enginesHacked = Boolean(engines && engines.hackedTimerSec > 0);
  if (pilotCap <= 0 || engCap <= 0 || pilotingHacked || enginesHacked) return 0;

  let baseDodge: number = ENGINE_DODGE_PCT_BY_POWER[engPower] ?? 0;
  if (pilotCrew && pilotCap > 0 && engPower > 0) {
    baseDodge += MANNED_STATION_BONUSES.dodgePctByRank[getSkillRank(pilotCrew, 'piloting')];
    if (engCrew) {
      baseDodge += MANNED_STATION_BONUSES.dodgePctByRank[getSkillRank(engCrew, 'engines')];
    }
  } else if (!pilotCrew && isFlagshipBlueprintId(ship.blueprintId)) {
    const retention = ship.aiFallbackActive
      ? FLAGSHIP_SPEC.aiAutoRepairWhenCrewZero.autopilotDodgeRetention
      : 0;
    baseDodge = Math.round(baseDodge * retention);
  } else if (!pilotCrew) {
    const retention = MANNED_STATION_BONUSES.autopilotRetentionByLevel[clamp(pilotCap, 0, 3)] ?? 0;
    baseDodge = Math.round(baseDodge * retention);
  }

  const cloakBonus = ship.cloakedSec > 0 ? ACTIVE_SYSTEM_TIMINGS.cloaking.dodgeBonusPct : 0;
  return baseDodge + cloakBonus;
}

function computeReadyLight(w: WeaponSlotState, wpnSys: SystemSlotState | undefined): WeaponReadyLightState {
  if (wpnSys && wpnSys.hackedTimerSec > 0) return 'hacked';
  if (wpnSys && wpnSys.ionLockSec > 0 && !w.powered) return 'ionized';
  if (!w.powered) return 'off';
  if (w.recoilFrame > 0) return 'firing';
  const ratio = w.effectiveCooldownSec > 0 ? w.chargeSec / w.effectiveCooldownSec : 1;
  if (ratio >= 1 - EPS) return 'ready';
  if (ratio >= HIT_RESOLUTION_INVARIANTS.enemyAlmostReadyThreshold) return 'almost_ready';
  return 'charging';
}

function reconcileShipDerived(
  ship: ShipRenderSnapshot,
  hazard: HazardKind,
  autoPowerWeapons: boolean = false,
): ShipRenderSnapshot {
  const effectiveReactor = getEffectiveReactor(ship, hazard);
  const batteryTotal = getActiveBatteryCapacity(ship);
  const batteryActive = batteryTotal > 0;

  // 1. Update Aether crew bonus power (ion/storm-immune), layered battery bars & reactorPower within cap
  let usedReactor = 0;
  let usedBattery = 0;
  const systemsStep1 = ship.systems.map((sys) => {
    const spec = SYSTEM_PARITY_TABLE[sys.id];
    const cap = getOperationalCap(sys);
    const aetherCount = ship.crew.filter(
      (c) =>
        c.hp > 0 &&
        !isCrewHostileToShip(c, ship.side) &&
        c.roomId === sys.roomId &&
        SPECIES_SPECS[c.species].bonusSystemPower > 0,
    ).length;
    const locked = isSystemCooldownLocked(sys);
    const unlockedCap = sys.ionLockSec > 0 ? Math.max(0, cap - sys.ionLockedBars) : cap;

    let batteryPower = 0;
    if (!spec.isSubsystem) {
      if (batteryActive) {
        batteryPower = clamp(sys.batteryPower, 0, Math.min(unlockedCap, Math.max(0, batteryTotal - usedBattery)));
      } else if (locked) {
        // Cooldown/ion-locked systems retain battery-fed bars cleanly until lock completes without crediting reactorFree.
        batteryPower = clamp(sys.batteryPower, 0, unlockedCap);
      } else {
        batteryPower = 0;
      }
    }

    const isBossHull = isFlagshipBlueprintId(ship.blueprintId);
    let reactorPower = spec.isSubsystem
      ? 0
      : isBossHull
        ? clamp(unlockedCap, 0, Math.max(0, effectiveReactor - usedReactor))
        : clamp(sys.reactorPower, 0, Math.min(Math.max(0, unlockedCap - batteryPower), Math.max(0, effectiveReactor - usedReactor)));

    const committedPower = batteryPower + reactorPower;
    let crewBonusPower = 0;
    if (!spec.isSubsystem && committedPower > 0 && aetherCount > 0) {
      // Aether only supplements already-powered rooms; retain at least 1 committed bar so power remains explicit across ticks.
      const maxBonus = locked ? Math.max(0, cap - committedPower) : Math.max(0, cap - 1);
      crewBonusPower = Math.min(maxBonus, aetherCount);
      const overflow = Math.max(0, committedPower + crewBonusPower - cap);
      if (overflow > 0) {
        const reactorDrop = Math.min(reactorPower, overflow);
        reactorPower -= reactorDrop;
        batteryPower -= Math.min(batteryPower, overflow - reactorDrop);
      }
    }

    if (!spec.isSubsystem && batteryActive) {
      usedBattery += batteryPower;
    }
    usedReactor += reactorPower;

    // Validate manning crew still present, alive, and not fighting/repairing/extinguishing
    const room = ship.rooms.find((r) => r.id === sys.roomId);
    const roomHasHazard = room ? room.tiles.some((t) => t.fire > 0 || t.breach > 0) : false;
    const roomHasHostile = ship.crew.some((c) => c.hp > 0 && c.roomId === sys.roomId && isCrewHostileToShip(c, ship.side));
    let mannedByCrewId: string | null = null;
    if (spec.mannable && cap > 0 && sys.damage === 0 && !roomHasHazard && !roomHasHostile) {
      const existing = sys.mannedByCrewId
        ? ship.crew.find(
            (c) =>
              c.id === sys.mannedByCrewId &&
              c.hp > 0 &&
              !isCrewHostileToShip(c, ship.side) &&
              c.roomId === sys.roomId &&
              c.pathWaypoints.length === 0 &&
              c.stunSec <= 0,
          )
        : undefined;
      const candidate =
        existing ??
        ship.crew.find(
          (c) =>
            c.hp > 0 &&
            !isCrewHostileToShip(c, ship.side) &&
            c.roomId === sys.roomId &&
            c.pathWaypoints.length === 0 &&
            c.stunSec <= 0,
        );
      mannedByCrewId = candidate ? candidate.id : null;
    }

    return {
      ...sys,
      crewBonusPower,
      batteryPower,
      reactorPower,
      mannedByCrewId,
    };
  });

  const reactorFree = Math.max(0, effectiveReactor - usedReactor);
  const batteryBonusFree = batteryActive ? Math.max(0, batteryTotal - usedBattery) : 0;
  const wpnSys = systemsStep1.find((s) => s.id === 'weapons');
  const wpnPower = wpnSys ? getEffectiveSystemPower(wpnSys) : 0;
  const drnSys = systemsStep1.find((s) => s.id === 'drones');
  const drnPower = drnSys ? getEffectiveSystemPower(drnSys) : 0;

  // 2. Reconcile weapon slots power budget (Flagship binds each turret independently to its isolated artillery bay)
  const isBossShip = isFlagshipBlueprintId(ship.blueprintId);
  const weaponsMut = ship.weapons.map((w) => {
    if (!isBossShip) return { ...w };
    const bayId = getFlagshipBayForWeaponId(w.blueprintId);
    const baySys = bayId ? systemsStep1.find((s) => s.roomId === FLAGSHIP_BAY_ROOM_ID[bayId]) : undefined;
    const powered = Boolean(baySys && getEffectiveSystemPower(baySys) > 0);
    return { ...w, powered };
  });
  let usedWpn = weaponsMut.reduce((sum, w) => sum + (w.powered ? getWeaponBlueprint(w.blueprintId).power : 0), 0);

  if (!isBossShip && autoPowerWeapons && usedWpn < wpnPower) {
    for (let i = 0; i < weaponsMut.length; i += 1) {
      const w = weaponsMut[i]!;
      const cost = getWeaponBlueprint(w.blueprintId).power;
      if (!w.powered && usedWpn + cost <= wpnPower) {
        weaponsMut[i] = { ...w, powered: true };
        usedWpn += cost;
      }
    }
  }
  // Shed rightmost powered slots if exceeding effective Weapons power
  for (let i = weaponsMut.length - 1; !isBossShip && i >= 0 && usedWpn > wpnPower; i -= 1) {
    const w = weaponsMut[i]!;
    if (w.powered) {
      const cost = getWeaponBlueprint(w.blueprintId).power;
      weaponsMut[i] = { ...w, powered: false };
      usedWpn -= cost;
    }
  }

  // Reconcile drone slots power budget (shed rightmost powered slots if exceeding effective Drone power)
  const dronesFinal = ship.drones.map((d) => ({ ...d }));
  let usedDrn = dronesFinal.reduce((sum, d) => sum + (d.powered ? getDroneBlueprint(d.blueprintId).power : 0), 0);
  for (let i = dronesFinal.length - 1; i >= 0 && usedDrn > drnPower; i -= 1) {
    const d = dronesFinal[i]!;
    if (d.powered) {
      dronesFinal[i] = { ...d, powered: false };
      usedDrn -= getDroneBlueprint(d.blueprintId).power;
    }
  }

  const intermediate: ShipRenderSnapshot = {
    ...ship,
    systems: systemsStep1,
    drones: dronesFinal,
    reactorFree,
    batteryBonusFree,
  };

  const reloadMult = getWeaponReloadMultiplier(intermediate);
  const weaponsFinal = weaponsMut.map((w) => {
    const bp = getWeaponBlueprint(w.blueprintId);
    const bayId = isBossShip ? getFlagshipBayForWeaponId(w.blueprintId) : null;
    const baySys = bayId ? systemsStep1.find((s) => s.roomId === FLAGSHIP_BAY_ROOM_ID[bayId]) : undefined;
    let effectiveCooldownSec = bp.cooldownSec / reloadMult;
    if (isBossShip && bayId && baySys) {
      const baySpec = FLAGSHIP_ARTILLERY_BAYS[bayId];
      const effBars = getEffectiveSystemPower(baySys);
      const damageSlowdown = effBars > 0 && effBars < baySpec.powerBars ? 1 + (baySpec.powerBars - effBars) * 0.15 : 1;
      effectiveCooldownSec = baySpec.cooldownSec * damageSlowdown;
    }
    const prevEff = w.effectiveCooldownSec;
    const preservedCharge =
      prevEff > 0 && effectiveCooldownSec > 0 && Math.abs(prevEff - effectiveCooldownSec) > EPS
        ? (w.chargeSec / prevEff) * effectiveCooldownSec
        : w.chargeSec;
    const clampedCharge = Math.min(preservedCharge, effectiveCooldownSec);
    const nextW: WeaponSlotState = {
      ...w,
      effectiveCooldownSec,
      chargeSec: clampedCharge,
    };
    return {
      ...nextW,
      readyLight: computeReadyLight(nextW, isBossShip ? baySys : wpnSys),
    };
  });

  // 3. Reconcile shield bubble cap & door maxHp
  const shdSys = systemsStep1.find((s) => s.id === 'shields');
  const shdPower = shdSys ? getEffectiveSystemPower(shdSys) : 0;
  const maxShieldBubbles = Math.floor(shdPower / ACTIVE_SYSTEM_TIMINGS.shields.barsPerBubble);
  const shieldBubbles = Math.min(ship.shieldBubbles, maxShieldBubbles);
  const shieldRechargeRatio = shieldBubbles >= maxShieldBubbles ? 0 : ship.shieldRechargeRatio;

  const effDoorLevel = getEffectiveDoorLevel(intermediate);
  const targetDoorHp = ATMOSPHERE_SPEC.doorBreakHpByLevel[effDoorLevel] ?? 0;
  const doors = ship.doors.map((d) => {
    if (d.maxHp === targetDoorHp) return d;
    const ratio = d.maxHp > 0 ? d.hp / d.maxHp : 1;
    return {
      ...d,
      maxHp: targetDoorHp,
      hp: Math.round(targetDoorHp * ratio),
    };
  });

  const cloakSys = systemsStep1.find((s) => s.id === 'cloaking');
  const cloakedSec = cloakSys ? cloakSys.activeTimerSec : 0;

  const updated: ShipRenderSnapshot = {
    ...intermediate,
    weapons: weaponsFinal,
    doors,
    shieldBubbles,
    maxShieldBubbles,
    shieldRechargeRatio,
    cloakedSec,
    dodgePct: 0,
  };
  return {
    ...updated,
    dodgePct: computeShipDodgePct(updated),
  };
}

export function buildShipFromBlueprint(
  side: ShipSide,
  blueprint: ShipHullBlueprint,
  isBoss: boolean,
  initialReactorAlloc?: Partial<Readonly<Record<SystemId, number>>>,
): ShipRenderSnapshot {
  const origin = computeShipLayoutOrigin(side, blueprint, isBoss);
  const boundary = computeHitBoundary(side, blueprint, origin.x, origin.y, isBoss);

  const rooms: RoomState[] = blueprint.rooms.map((rm) => {
    const tiles: TileHazardState[] = [];
    for (let i = 0; i < rm.cols * rm.rows; i += 1) {
      tiles.push({ tileIndex: i, fire: 0, breach: 0 });
    }
    return {
      id: rm.id,
      oxygenPct: 100,
      tiles,
      stasisLockSec: 0,
      hackingDroneAttached: false,
      visibleToPlayer: true,
      crewVisibleToPlayer: true,
    };
  });

  const systems: SystemSlotState[] = [];
  let remainingReactor = blueprint.startReactor;
  const allocationOrder: readonly SystemId[] = [
    'shields',
    'weapons',
    'drones',
    'engines',
    'oxygen',
    'medbay',
    'clone_bay',
    'cloaking',
    'teleporter',
    'hacking',
    'mind_control',
    'artillery',
    'piloting',
    'sensors',
    'doors',
    'backup_battery',
  ];

  for (const sysId of allocationOrder) {
    if (sysId === 'artillery' && blueprint.role === 'boss') {
      const artRooms = blueprint.rooms.filter((r) => r.systemId === 'artillery');
      for (const artRoom of artRooms) {
        const bayId = getFlagshipBayForRoomId(artRoom.id);
        const bayLevel = bayId ? FLAGSHIP_ARTILLERY_BAYS[bayId].powerBars : (blueprint.startSystemLevels.artillery ?? 3);
        const reactorPower = clamp(bayLevel, 0, remainingReactor);
        remainingReactor -= reactorPower;
        systems.push({
          id: 'artillery',
          roomId: artRoom.id,
          level: bayLevel,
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
        });
      }
      continue;
    }
    const level = blueprint.startSystemLevels[sysId];
    if (!level || level <= 0) continue;
    const room = blueprint.rooms.find((r) => r.systemId === sysId);
    if (!room) continue;
    const spec = SYSTEM_PARITY_TABLE[sysId];
    let reactorPower = 0;
    if (!spec.isSubsystem) {
      const desired =
        initialReactorAlloc && initialReactorAlloc[sysId] !== undefined
          ? initialReactorAlloc[sysId]!
          : sysId === 'medbay' && blueprint.role !== 'boss'
            ? 0
            : level;
      reactorPower = clamp(desired, 0, Math.min(level, remainingReactor));
      remainingReactor -= reactorPower;
    }
    systems.push({
      id: sysId,
      roomId: room.id,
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
    });
  }

  const doors: DoorState[] = blueprint.doors.map((d) => ({
    id: d.id,
    open: false,
    hp: 0,
    maxHp: 0,
    hackLocked: false,
    stasisLocked: false,
    forcedOpenSec: 0,
  }));

  const occupiedByRoom = new Map<number, number[]>();
  const crew: CrewEntityState[] = blueprint.startCrew.map((entry, idx) => {
    const room = blueprint.rooms.find((r) => r.id === entry.roomId) ?? blueprint.rooms[0]!;
    const used = occupiedByRoom.get(room.id) ?? [];
    const tileIndex = pickFreeTileInRoom(room, used, true);
    used.push(tileIndex);
    occupiedByRoom.set(room.id, used);
    const pt = getTileFootPointPx(origin.x, origin.y, room, tileIndex);
    const spec = SPECIES_SPECS[entry.species];
    return {
      id: `${side}_crew_${idx}`,
      callsign: entry.callsign,
      species: entry.species,
      owner: side,
      aboardShip: side,
      mindControlledSec: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      roomId: room.id,
      tileIndex,
      pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
      facing: side === 'player' ? 'e' : 'w',
      action: 'idle',
      pathWaypoints: [],
      stunSec: 0,
      abilityCooldownSec: 0,
      xp: { piloting: 0, engines: 0, shields: 0, weapons: 0, repair: 0, combat: 0 },
    };
  });

  const weapons: WeaponSlotState[] = blueprint.startWeaponIds.map((bpId, slotIndex) => {
    const bp = getWeaponBlueprint(bpId);
    return {
      slotIndex,
      blueprintId: bp.id,
      powered: false,
      chargeSec: 0,
      effectiveCooldownSec: bp.cooldownSec,
      storedChargeLevels: 0,
      chainStacks: 0,
      autoFire: side === 'enemy',
      volleySyncGroup: null,
      targetRoomId: null,
      targetPoint: null,
      beamEndPoint: null,
      readyLight: 'off',
      recoilFrame: 0,
    };
  });

  const drones: DroneSlotState[] = blueprint.startDroneIds.slice(0, blueprint.droneSlots).map((bpId, slotIndex) => ({
    slotIndex,
    blueprintId: getDroneBlueprint(bpId).id,
    powered: false,
    deployed: false,
    destroyedCooldownSec: 0,
  }));

  const shdSys = systems.find((s) => s.id === 'shields');
  const startBubbles = shdSys ? Math.floor(shdSys.reactorPower / 2) : 0;

  const baseShip: ShipRenderSnapshot = {
    side,
    blueprintId: blueprint.id,
    displayName: blueprint.displayName,
    hull: blueprint.maxHull,
    maxHull: blueprint.maxHull,
    shieldBubbles: startBubbles,
    maxShieldBubbles: startBubbles,
    shieldRechargeRatio: 0,
    overshieldHp: 0,
    dodgePct: 0,
    cloakedSec: 0,
    reactorTotal: blueprint.startReactor,
    reactorFree: remainingReactor,
    batteryBonusFree: 0,
    originX: origin.x,
    originY: origin.y,
    boundary,
    rooms,
    doors,
    systems,
    weapons,
    drones,
    crew,
    aiFallbackActive: false,
  };

  return reconcileShipDerived(baseShip, 'none', true);
}

function recomputeRoomVisibility(state: SimState): SimState {
  const playerRooms = state.player.rooms.map((r) =>
    r.visibleToPlayer && r.crewVisibleToPlayer ? r : { ...r, visibleToPlayer: true, crewVisibleToPlayer: true },
  );
  const player = { ...state.player, rooms: playerRooms };
  if (!state.enemy) {
    return { ...state, player };
  }
  const enemy = state.enemy;
  const enemyBp = getHullBlueprint(enemy.blueprintId);
  const sensors = findSystem(player, 'sensors');
  const sensorJammed = state.hazard === 'nebula' || state.hazard === 'ion_storm';
  const baseSensors = sensors && !sensorJammed ? getEffectiveSystemPower(sensors) : 0;
  const effSensors =
    baseSensors > 0 && sensors?.mannedByCrewId
      ? baseSensors + MANNED_STATION_BONUSES.sensorManningLevelBonus
      : baseSensors;
  const fullVision = effSensors >= 2;

  const visibleSet = new Set<number>();
  const crewVisibleSet = new Set<number>();
  const addAdjacent = (roomId: number, into: Set<number>): void => {
    for (const d of enemyBp.doors) {
      if (d.isAirlock) continue;
      if (d.roomA === roomId && d.roomB >= 0) into.add(d.roomB);
      if (d.roomB === roomId && d.roomA >= 0) into.add(d.roomA);
    }
  };

  if (fullVision) {
    for (const r of enemy.rooms) {
      visibleSet.add(r.id);
      crewVisibleSet.add(r.id);
    }
  }

  for (const r of enemy.rooms) {
    if (r.hackingDroneAttached) {
      visibleSet.add(r.id);
      crewVisibleSet.add(r.id);
    }
  }

  // Friendly boarders and player-controlled enemy crew aboard the enemy hull grant room vision
  for (const c of enemy.crew) {
    if (c.hp <= 0) continue;
    if (getEffectiveCrewOwner(c) === 'player') {
      visibleSet.add(c.roomId);
      crewVisibleSet.add(c.roomId);
      if (c.owner === 'player' && SPECIES_SPECS[c.species].telepathicCrewSense) {
        addAdjacent(c.roomId, visibleSet);
        addAdjacent(c.roomId, crewVisibleSet);
      }
    }
  }

  // Player interior boarding drone reveals its room
  for (const drone of state.activeDrones) {
    if (drone.owner === 'player' && drone.kind === 'interior' && drone.aboardShip === 'enemy' && drone.hp > 0) {
      visibleSet.add(drone.roomId);
      crewVisibleSet.add(drone.roomId);
    }
  }

  // Living player Mycel crew aboard the player ship telepathically reveals enemy crew rooms and adjacent rooms even without Sensors
  const hasAboardMycel = player.crew.some(
    (c) => c.hp > 0 && c.owner === 'player' && c.mindControlledSec <= 0 && SPECIES_SPECS[c.species].telepathicCrewSense,
  );
  if (hasAboardMycel) {
    for (const ec of enemy.crew) {
      if (ec.hp <= 0) continue;
      visibleSet.add(ec.roomId);
      crewVisibleSet.add(ec.roomId);
      addAdjacent(ec.roomId, visibleSet);
      addAdjacent(ec.roomId, crewVisibleSet);
    }
  }

  const enemyRooms = enemy.rooms.map((r) => ({
    ...r,
    visibleToPlayer: visibleSet.has(r.id),
    crewVisibleToPlayer: crewVisibleSet.has(r.id),
  }));

  return { ...state, player, enemy: { ...enemy, rooms: enemyRooms } };
}

function syncDoorLocksForShip(
  ship: ShipRenderSnapshot,
  incomingHack: HackingLinkState | null,
): ShipRenderSnapshot {
  const bp = getHullBlueprint(ship.blueprintId);
  const hackLatchedRoom =
    incomingHack && (incomingHack.phase === 'latched' || incomingHack.phase === 'pulsing')
      ? incomingHack.targetRoomId
      : null;
  const rooms = ship.rooms.map((r) => {
    const attached = hackLatchedRoom === r.id;
    return r.hackingDroneAttached === attached ? r : { ...r, hackingDroneAttached: attached };
  });
  const stasisRooms = new Set(rooms.filter((r) => r.stasisLockSec > 0).map((r) => r.id));
  const doors = ship.doors.map((d) => {
    const dbp = bp.doors.find((x) => x.id === d.id);
    if (!dbp) return d;
    const touchesStasis = stasisRooms.has(dbp.roomA) || stasisRooms.has(dbp.roomB);
    const touchesHack =
      !dbp.isAirlock &&
      hackLatchedRoom !== null &&
      (dbp.roomA === hackLatchedRoom || dbp.roomB === hackLatchedRoom);
    const newlyLocked = (touchesStasis && !d.stasisLocked) || (touchesHack && !d.hackLocked);
    if (d.stasisLocked === touchesStasis && d.hackLocked === touchesHack && !newlyLocked) {
      return d;
    }
    return {
      ...d,
      stasisLocked: touchesStasis,
      hackLocked: touchesHack,
      open: newlyLocked ? false : d.open,
      forcedOpenSec: newlyLocked ? 0 : d.forcedOpenSec,
    };
  });
  return { ...ship, rooms, doors };
}

function emptyMeta(): ShipRuntimeMeta {
  return {
    fireSpreadTimerSec: ATMOSPHERE_SPEC.fireSpreadCheckSec,
    fireDamageAccumByRoom: {},
    aiDecisionTimerSec: 0.6,
  };
}

function pickEnemyBlueprintForEncounter(encounterIndex: number, sectorIndex: number): ShipHullBlueprint {
  if (encounterIndex === 0) return CORSAIR_RAIDER_BLUEPRINT;
  const idx = (encounterIndex + sectorIndex) % ENEMY_HULL_POOL.length;
  return ENEMY_HULL_POOL[idx] ?? CORSAIR_RAIDER_BLUEPRINT;
}

export function createInitialSimState(
  seed: number = 0x51a7f00d,
  difficulty: DifficultyId = 'standard',
  shipId: string = VANGUARD_A_BLUEPRINT.id,
  startMode: 'combat' | 'hangar' | 'title' = 'combat',
  peaceful: boolean = false,
): SimState {
  const rng0 = createRng(seed);
  const { tree: sectorTree, rng: rngTree } = generateSectorTree(rng0);
  const startTreeNode = sectorTree.nodes[0]!;
  const { map: sectorMap, intelById: beaconIntelById, category: sectorCategory, rng: rng1 } = generateSectorMap(0, rngTree, startTreeNode);
  const playerBp = getHullBlueprint(shipId);
  const meta = getPlayerHullMeta(playerBp.id);
  const player = buildShipFromBlueprint('player', playerBp, false, meta.initialReactorAlloc);
  const spawnInitialEnemy = startMode === 'combat' && !peaceful;
  const enemy = spawnInitialEnemy ? buildShipFromBlueprint('enemy', CORSAIR_RAIDER_BLUEPRINT, false) : null;

  // Pre-seed starting battle stations from spawn positions so Recall works immediately
  const initialBindings: BattleStationBinding[] = player.crew.map((c) => ({
    crewId: c.id,
    roomId: c.roomId,
    tileIndex: c.tileIndex,
  }));

  const raw: SimState = {
    tick: 0,
    mode: startMode,
    difficulty,
    isBossEncounter: false,
    paused: false,
    speed: 1,
    activeSpeed: 1,
    sectorIndex: 0,
    sectorCategory,
    encounterIndex: 0,
    pursuitJumpCount: 0,
    scrap: SECTOR_ECONOMY_SPEC.startingScrapByDifficulty[difficulty],
    fuel: playerBp.startFuel,
    ordnance: playerBp.startOrdnance,
    droneParts: playerBp.startDroneParts,
    globalAutoFire: false,
    hazard: 'none',
    hazardWarningRatio: 0,
    hazardTimerSec: 0,
    hazardIntervalSec: 0,
    hazardFlashSec: 0,
    hazardNextTargetSide: 'player',
    asbTargetRoomId: null,
    warpChargeSec: spawnInitialEnemy ? 0 : WARP_CHARGE_GOAL_SEC,
    warpChargeRequiredSec: WARP_CHARGE_GOAL_SEC,
    installedAugmentIds: [...playerBp.startAugmentIds],
    cargoWeaponIds: [],
    cargoDroneIds: [],
    player,
    enemy,
    playerMeta: emptyMeta(),
    enemyMeta: emptyMeta(),
    projectiles: [],
    bombs: [],
    beams: [],
    pendingVolleyShots: [],
    effects: [],
    battleStations: {
      bindings: initialBindings,
      saveHotkey: 'Enter',
      recallHotkey: 'KeyR',
    },
    playtest: {
      visible: false,
      godMode: false,
      showHitPlanes: false,
      showTileGrid: false,
      showOxygenNumbers: false,
      showDoorIds: false,
      showFpsCounter: true,
    },
    prevScreenShake: { x: 0, y: 0 },
    screenShake: { x: 0, y: 0 },
    screenShakeTimerSec: 0,
    beamPrevProgressById: {},
    weaponPrevRecoil: {
      player: player.weapons.map((w) => w.recoilFrame),
      enemy: enemy ? enemy.weapons.map((w) => w.recoilFrame) : [],
    },
    hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
    selectedCrewIds: player.crew[0] ? [player.crew[0].id] : [],
    selectedWeaponSlot: null,
    hangarShipId: playerBp.id,
    activeTargetMode: 'none',
    activeDrones: [],
    hackingState: { player: null, enemy: null },
    cloneQueue: { player: [], enemy: [] },
    clonePowerLossSec: { player: 0, enemy: 0 },
    mindControlBonusByCrewId: {},
    victoryReward: null,
    activeEvent: null,
    surrenderOffer: null,
    surrenderOffered: false,
    enemyIsSlaver: false,
    sectorTree,
    sectorMap,
    beaconIntelById,
    store: null,
    storePage: 0,
    statusBanner: `CONTACT: CORSAIR RAIDER - SELECT WEAPON [1-${Math.max(1, player.weapons.length)}] TO TARGET`,
    statusBannerTimerSec: 4.5,
    rng: rng1,
    nextEntityId: Math.max(1, player.crew.length),
    shotsFiredPlayer: 0,
    shotsHitPlayer: 0,
    shotsDodgedPlayer: 0,
    shotsDodgedEnemy: 0,
    flagship: createInactiveFlagshipState(),
    runStats: createInitialRunStats(SECTOR_ECONOMY_SPEC.startingScrapByDifficulty[difficulty]),
  };
  return recomputeRoomVisibility(raw);
}

function withEffect(
  state: SimState,
  kind: VisualEffectKind,
  x: number,
  y: number,
  text: string,
  color: string,
  durationSec: number,
  opts?: { readonly vy?: number; readonly flipX?: boolean; readonly endX?: number; readonly endY?: number },
): SimState {
  const fx: VisualEffectState = {
    id: state.nextEntityId,
    kind,
    prevX: x,
    prevY: y,
    x,
    y,
    endX: opts?.endX,
    endY: opts?.endY,
    vy: opts?.vy ?? (kind === 'text' || kind === 'miss' ? -16 : 0),
    flipX: opts?.flipX ?? false,
    text,
    color,
    prevAgeSec: 0,
    ageSec: 0,
    durationSec,
  };
  return {
    ...state,
    nextEntityId: state.nextEntityId + 1,
    effects: [...state.effects, fx],
  };
}

function setBanner(state: SimState, text: string, durationSec: number = 2.6): SimState {
  return { ...state, statusBanner: text, statusBannerTimerSec: durationSec };
}

function adjustSystemPower(state: SimState, systemId: SystemId, delta: 1 | -1): SimState {
  const sys = findSystem(state.player, systemId);
  if (!sys) return state;
  const spec = SYSTEM_PARITY_TABLE[systemId];
  if (spec.isSubsystem) return state;

  const cap = getOperationalCap(sys);
  let nextReactor = sys.reactorPower;
  let nextBattery = sys.batteryPower;
  const committed = sys.reactorPower + sys.batteryPower;

  if (delta === 1) {
    if (sys.cooldownTimerSec > 0 || sys.activeTimerSec > 0 || sys.ionLockSec > 0) return state;
    if (committed + sys.crewBonusPower >= cap) return state;
    if (state.player.reactorFree > 0) {
      nextReactor += 1;
    } else if (state.player.batteryBonusFree > 0) {
      nextBattery += 1;
    } else {
      return state;
    }
  } else {
    if (sys.cooldownTimerSec > 0 || sys.activeTimerSec > 0 || sys.ionLockSec > 0) return state;
    // Release permanent green reactor bar first so amber Backup Battery bars can remain loaded onto cooldown systems
    if (sys.reactorPower > 0) {
      nextReactor -= 1;
    } else if (sys.batteryPower > 0) {
      nextBattery -= 1;
    } else {
      return state;
    }
  }

  const systems = state.player.systems.map((s) =>
    s.id === systemId ? { ...s, reactorPower: nextReactor, batteryPower: nextBattery } : s,
  );
  const player = reconcileShipDerived(
    { ...state.player, systems },
    state.hazard,
    systemId === 'weapons' && delta === 1,
  );
  return { ...state, player };
}

function addPowerToSystem(
  sys: SystemSlotState,
  amount: number,
  reactorFree: number,
  batteryBonusFree: number,
): SystemSlotState {
  const fromReactor = Math.min(amount, reactorFree);
  const fromBattery = Math.min(amount - fromReactor, batteryBonusFree);
  return {
    ...sys,
    reactorPower: sys.reactorPower + fromReactor,
    batteryPower: sys.batteryPower + fromBattery,
  };
}

function removePowerFromSystem(sys: SystemSlotState, amount: number): SystemSlotState {
  const freeReactor = Math.min(sys.reactorPower, amount);
  const freeBattery = Math.min(sys.batteryPower, amount - freeReactor);
  return {
    ...sys,
    reactorPower: sys.reactorPower - freeReactor,
    batteryPower: sys.batteryPower - freeBattery,
  };
}

function setPlayerWeaponPower(state: SimState, slotIndex: number, desiredPowered: boolean): SimState {
  const slot = state.player.weapons[slotIndex];
  const wpnSys = findSystem(state.player, 'weapons');
  if (!slot || !wpnSys) return state;
  if (slot.powered === desiredPowered) return state;
  const bp = getWeaponBlueprint(slot.blueprintId);
  const usedWpn = state.player.weapons.reduce(
    (sum, w) => sum + (w.powered ? getWeaponBlueprint(w.blueprintId).power : 0),
    0,
  );

  if (!desiredPowered) {
    const weapons = state.player.weapons.map((w, i) =>
      i === slotIndex ? { ...w, powered: false, targetRoomId: null, targetPoint: null, beamEndPoint: null } : w,
    );
    const systems =
      wpnSys.ionLockSec > 0
        ? state.player.systems
        : state.player.systems.map((s) => (s.id === 'weapons' ? removePowerFromSystem(s, bp.power) : s));
    const player = reconcileShipDerived({ ...state.player, systems, weapons }, state.hazard, false);
    return {
      ...state,
      player,
      selectedWeaponSlot: state.selectedWeaponSlot === slotIndex ? null : state.selectedWeaponSlot,
    };
  }

  const neededTotal = usedWpn + bp.power;
  const cap = getOperationalCap(wpnSys);
  if (neededTotal > cap) {
    return setBanner(state, `${bp.displayName.toUpperCase()} NEEDS WPN L${neededTotal}`, 2.0);
  }
  const currentEff = getEffectiveSystemPower(wpnSys);
  const deficit = Math.max(0, neededTotal - currentEff);
  if (deficit > 0 && wpnSys.ionLockSec > 0) {
    return setBanner(state, 'WEAPONS ION-LOCKED', 1.8);
  }
  if (deficit > state.player.reactorFree + state.player.batteryBonusFree) {
    return setBanner(state, `NEED ${deficit} FREE REACTOR PWR`, 2.0);
  }
  const systems = state.player.systems.map((s) =>
    s.id === 'weapons'
      ? addPowerToSystem(s, deficit, state.player.reactorFree, state.player.batteryBonusFree)
      : s,
  );
  const weapons = state.player.weapons.map((w, i) => (i === slotIndex ? { ...w, powered: true } : w));
  const player = reconcileShipDerived({ ...state.player, systems, weapons }, state.hazard, false);
  return { ...state, player };
}

function defaultBeamSweep(
  blueprint: ShipHullBlueprint,
  originX: number,
  originY: number,
  targetRoom: RoomBlueprint,
  beamLengthPx: number,
  customStart?: Point2,
  customEnd?: Point2,
): { readonly start: Point2; readonly end: Point2 } {
  const start = customStart ?? {
    x: getRoomRectPx(originX, originY, targetRoom).x + 6,
    y: getRoomRectPx(originX, originY, targetRoom).y + 10,
  };
  let dx = 1;
  let dy = 0.45;
  if (customEnd) {
    dx = customEnd.x - start.x;
    dy = customEnd.y - start.y;
  } else {
    // Pick nearest adjacent distinct room center so default click cleanly grazes a second room
    let bestRoom: RoomBlueprint | null = null;
    let bestDist = Infinity;
    for (const candidate of blueprint.rooms) {
      if (candidate.id === targetRoom.id) continue;
      const c = getRoomCenterPx(originX, originY, candidate);
      const d = Math.hypot(c.x - start.x, c.y - start.y);
      if (d < bestDist) {
        bestDist = d;
        bestRoom = candidate;
      }
    }
    if (bestRoom) {
      const c = getRoomCenterPx(originX, originY, bestRoom);
      dx = c.x - start.x;
      dy = c.y - start.y;
    }
  }
  const len = Math.hypot(dx, dy) || 1;
  const clampedLen = customEnd ? Math.min(len, beamLengthPx) : beamLengthPx;
  return {
    start,
    end: {
      x: start.x + (dx / len) * clampedLen,
      y: start.y + (dy / len) * clampedLen,
    },
  };
}

function resolveTileIndexInRoom(
  originX: number,
  originY: number,
  room: RoomBlueprint,
  px: number,
  py: number,
): number {
  const tile = DISPLAY_CONTRACT.deckTilePx;
  const rx = originX + room.gridX * tile;
  const ry = originY + room.gridY * tile;
  const gx = clamp(Math.floor((px - rx) / tile), 0, room.cols - 1);
  const gy = clamp(Math.floor((py - ry) / tile), 0, room.rows - 1);
  return gy * room.cols + gx;
}

function issueCrewMove(
  ship: ShipRenderSnapshot,
  crewIds: readonly string[],
  targetRoomId: number,
  ownerFilter: ShipSide,
  hackingByOppositeActive: boolean = false,
): ShipRenderSnapshot {
  const bp = getHullBlueprint(ship.blueprintId);
  const targetRoom = bp.rooms.find((r) => r.id === targetRoomId);
  if (!targetRoom) return ship;

  const tilePx = DISPLAY_CONTRACT.deckTilePx;
  const movingSet = new Set(crewIds);
  const claimedTiles: number[] = [];
  for (const c of ship.crew) {
    if (c.hp <= 0 || c.owner !== ownerFilter || movingSet.has(c.id)) continue;
    if (c.pathWaypoints.length > 0) {
      const lastWp = c.pathWaypoints[c.pathWaypoints.length - 1]!;
      const destRm = findRoomAtPoint(bp, ship.originX, ship.originY, lastWp.x, lastWp.y - 6, tilePx);
      if (destRm && destRm.id === targetRoomId) {
        claimedTiles.push(resolveTileIndexInRoom(ship.originX, ship.originY, destRm, lastWp.x, lastWp.y - 6));
      }
    } else if (c.roomId === targetRoomId) {
      claimedTiles.push(c.tileIndex);
    }
  }

  const crew = ship.crew.map((member) => {
    if (!movingSet.has(member.id) || member.hp <= 0 || member.owner !== ownerFilter) return member;
    if (member.mindControlledSec > 0) return member;
    const hostileToShip = isCrewHostileToShip(member, ship.side);
    const canBypassHack = hostileToShip && hackingByOppositeActive;
    const destTileIndex = pickFreeTileInRoom(targetRoom, claimedTiles, true);
    claimedTiles.push(destTileIndex);
    const waypoints = buildCrewWaypoints(
      bp,
      ship.doors,
      ship.originX,
      ship.originY,
      member.roomId,
      targetRoomId,
      destTileIndex,
      hostileToShip,
      canBypassHack,
      !hostileToShip,
    );
    if (waypoints.length === 0) return member;
    const curRoom = bp.rooms.find((r) => r.id === member.roomId);
    const safeCurrentTile = curRoom ? clamp(member.tileIndex, 0, curRoom.cols * curRoom.rows - 1) : 0;
    return {
      ...member,
      tileIndex: member.roomId === targetRoomId ? destTileIndex : safeCurrentTile,
      pathWaypoints: waypoints,
      action: 'walking' as CrewActionState,
    };
  });

  return { ...ship, crew };
}

function isHackLatched(link: HackingLinkState | null): boolean {
  return link !== null && (link.phase === 'latched' || link.phase === 'pulsing');
}

function processFallenCrew(
  state: SimState,
  shipSide: ShipSide,
  initialSurvivors: CrewEntityState[],
  initialFallen: CrewEntityState[],
  events: SimEvent[],
): { readonly state: SimState; readonly survivors: CrewEntityState[] } {
  if (initialFallen.length === 0) {
    return { state, survivors: initialSurvivors };
  }
  let cur = state;
  let survivors = initialSurvivors.map((c) => ({ ...c }));
  let activeDrones = cur.activeDrones.map((d) => ({ ...d }));
  const mcBonuses: Record<string, MindControlBonus> = { ...cur.mindControlBonusByCrewId };
  const playerQueue: CloneQueueEntry[] = [...cur.cloneQueue.player];
  const enemyQueue: CloneQueueEntry[] = [...cur.cloneQueue.enemy];
  const queueToProcess: CrewEntityState[] = [...initialFallen];

  while (queueToProcess.length > 0) {
    const dead = queueToProcess.shift()!;
    const spec = SPECIES_SPECS[dead.species];
    const deadEffOwner = getEffectiveCrewOwner(dead);
    delete mcBonuses[dead.id];

    // Aether area death burst damage to hostile crew & hostile interior drones in the same room
    if (spec.deathBurstDamage > 0) {
      const burst = spec.deathBurstDamage;
      const nextSurvivors: CrewEntityState[] = [];
      for (const other of survivors) {
        if (other.roomId === dead.roomId && getEffectiveCrewOwner(other) !== deadEffOwner) {
          const minHp = cur.playtest.godMode && other.owner === 'player' ? 1 : 0;
          const nextHp = Math.max(minHp, other.hp - burst);
          if (nextHp <= 0) {
            queueToProcess.push({ ...other, hp: 0 });
          } else {
            nextSurvivors.push({ ...other, hp: nextHp });
          }
        } else {
          nextSurvivors.push(other);
        }
      }
      survivors = nextSurvivors;
      const killedDroneSlots: { readonly side: ShipSide; readonly slotIndex: number }[] = [];
      activeDrones = activeDrones.filter((d) => {
        if (d.kind === 'interior' && d.aboardShip === shipSide && d.roomId === dead.roomId && d.owner !== deadEffOwner) {
          d.hp -= burst;
          if (d.hp <= 0) {
            if (!d.isSurgeDrone && d.slotIndex >= 0) {
              killedDroneSlots.push({ side: d.owner, slotIndex: d.slotIndex });
            }
            return false;
          }
          return true;
        }
        return true;
      });
      for (const ks of killedDroneSlots) {
        const clearSlot = (ship: ShipRenderSnapshot): ShipRenderSnapshot =>
          reconcileShipDerived(
            {
              ...ship,
              drones: ship.drones.map((sl, idx) =>
                idx === ks.slotIndex ? { ...sl, powered: false, deployed: false, destroyedCooldownSec: 10 } : sl,
              ),
            },
            cur.hazard,
            false,
          );
        if (ks.side === 'player') {
          cur = { ...cur, player: clearSlot(cur.player) };
        } else if (cur.enemy) {
          cur = { ...cur, enemy: clearSlot(cur.enemy) };
        }
      }
      events.push({ tick: cur.tick, kind: 'aether_death_burst', detail: `${dead.id}:r${dead.roomId}:${burst}` });
      cur = withEffect(cur, 'ion_spark', dead.pos.x, dead.pos.y - 10, '', '#b8f25c', 0.45);
      cur = withEffect(cur, 'text', dead.pos.x, dead.pos.y - 18, `BURST -${burst}`, '#b8f25c', 1.0);
    }

    // Clone Bay automatic revival queue with 20% skill XP decay; offline bays still queue into the DNA power-loss grace buffer
    const ownerShip = dead.owner === 'player' ? cur.player : cur.enemy;
    const cloneSys = ownerShip ? findSystem(ownerShip, 'clone_bay') : undefined;
    const cloneEff = cloneSys && isCloneBayPowered(cloneSys) ? getEffectiveSystemPower(cloneSys) : 0;
    if (ownerShip && cloneSys && cloneSys.level > 0) {
      const entry = buildCloneQueueEntry(dead, cloneSys, cloneEff);
      const reviveSec = entry.durationSec;
      if (dead.owner === 'player') {
        playerQueue.push(entry);
        cur = setBanner(
          cur,
          cloneEff > 0
            ? `CLONING ${dead.callsign.toUpperCase()} (${reviveSec}S)`
            : `CLONE BAY OFFLINE - POWER TO SAVE ${dead.callsign.toUpperCase()}!`,
          2.4,
        );
      } else {
        enemyQueue.push(entry);
      }
      events.push({ tick: cur.tick, kind: 'clone_queued', detail: `${dead.owner}:${dead.id}:${reviveSec}s` });
    } else if (dead.owner === 'player') {
      cur = { ...cur, runStats: { ...cur.runStats, crewLost: cur.runStats.crewLost + 1 } };
    }
  }

  return {
    state: {
      ...cur,
      activeDrones,
      mindControlBonusByCrewId: mcBonuses,
      cloneQueue: { player: playerQueue, enemy: enemyQueue },
    },
    survivors,
  };
}

function restoreExpiredMindControl(
  crew: CrewEntityState,
  bonuses: Record<string, MindControlBonus>,
): CrewEntityState {
  const entry = bonuses[crew.id];
  if (!entry) return { ...crew, mindControlledSec: 0 };
  delete bonuses[crew.id];
  const baseMax = Math.max(SPECIES_SPECS[crew.species].maxHp, crew.maxHp - entry.bonusHp);
  return {
    ...crew,
    mindControlledSec: 0,
    maxHp: baseMax,
    hp: Math.min(baseMax, crew.hp),
  };
}

function activateBackupBattery(state: SimState, side: ShipSide, events: SimEvent[]): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  if (!ship) return state;
  const bat = findSystem(ship, 'backup_battery');
  if (!bat || bat.activeTimerSec > 0 || bat.cooldownTimerSec > 0 || bat.ionLockSec > 0) return state;
  const cap = clamp(getOperationalCap(bat), 0, 2);
  if (cap <= 0) return state;
  const bonus = ACTIVE_SYSTEM_TIMINGS.backupBattery.bonusBarsByLevel[cap] ?? 2;
  const dur = ACTIVE_SYSTEM_TIMINGS.backupBattery.activeDurationSec;
  const systems = ship.systems.map((s) =>
    s.id === 'backup_battery' ? { ...s, activeTimerSec: dur } : s,
  );
  const updated = reconcileShipDerived({ ...ship, systems }, state.hazard, false);
  events.push({ tick: state.tick, kind: 'battery_on', detail: `${side}:+${bonus}:${dur}s` });
  const next: SimState = side === 'player' ? { ...state, player: updated } : { ...state, enemy: updated };
  return side === 'player' ? setBanner(next, `BACKUP BATTERY ONLINE [+${bonus} PWR / ${dur}S]`, 2.2) : next;
}

function activateCloakForSide(state: SimState, side: ShipSide, events: SimEvent[]): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  if (!ship) return state;
  const cloak = findSystem(ship, 'cloaking');
  if (!cloak || cloak.activeTimerSec > 0 || cloak.cooldownTimerSec > 0 || cloak.ionLockSec > 0 || cloak.hackedTimerSec > 0) {
    return state;
  }
  const pwr = getEffectiveSystemPower(cloak);
  if (pwr <= 0) {
    return side === 'player' ? setBanner(state, 'POWER CLOAKING TO ACTIVATE', 1.8) : state;
  }
  const dur = ACTIVE_SYSTEM_TIMINGS.cloaking.durationSecByLevel[clamp(pwr, 0, 3)] ?? 5;
  const systems = ship.systems.map((s) => (s.id === 'cloaking' ? { ...s, activeTimerSec: dur } : s));
  const updated = reconcileShipDerived({ ...ship, systems }, state.hazard, false);
  events.push({ tick: state.tick, kind: 'cloak_on', detail: `${side}:${dur}s` });
  const next: SimState = side === 'player' ? { ...state, player: updated } : { ...state, enemy: updated };
  return side === 'player' ? setBanner(next, `CLOAK ENGAGED [+60% EVADE / ${dur}S]`, 2.0) : next;
}

export function executeTeleport(
  state: SimState,
  side: ShipSide,
  mode: 'send' | 'recall',
  sourceRoomId: number,
  targetRoomId: number,
  events: SimEvent[],
): SimState {
  const ownShip = side === 'player' ? state.player : state.enemy;
  const oppSide = oppositeSide(side);
  const oppShip = oppSide === 'player' ? state.player : state.enemy;
  if (!ownShip || !oppShip || oppShip.hull <= 0) return state;

  const tlp = findSystem(ownShip, 'teleporter');
  if (!tlp || tlp.cooldownTimerSec > 0 || tlp.ionLockSec > 0 || tlp.hackedTimerSec > 0) return state;
  const eff = getEffectiveSystemPower(tlp);
  if (eff <= 0) {
    return side === 'player' ? setBanner(state, 'POWER TELEPORTER TO ENGAGE', 1.8) : state;
  }

  // Cloaking blocks enemy teleporter send AND retrieval while cloaked
  if (oppShip.cloakedSec > 0) {
    events.push({ tick: state.tick, kind: 'teleport_blocked_cloak', detail: `${side}:${mode}` });
    return side === 'player'
      ? setBanner({ ...state, activeTargetMode: 'none' }, 'TELEPORT BLOCKED - TARGET CLOAKED', 2.0)
      : state;
  }
  // Active Overshield / Super-Shield blocks offensive teleporter sends (recall stays open)
  if (mode === 'send' && oppShip.overshieldHp > 0) {
    events.push({ tick: state.tick, kind: 'teleport_blocked_supershield', detail: `${side}` });
    return side === 'player'
      ? setBanner({ ...state, activeTargetMode: 'none' }, 'TELEPORT BLOCKED - BREAK SUPER-SHIELD FIRST', 2.2)
      : state;
  }

  const sourceShip = mode === 'send' ? ownShip : oppShip;
  const destShip = mode === 'send' ? oppShip : ownShip;
  const sourceBp = getHullBlueprint(sourceShip.blueprintId);
  const destBp = getHullBlueprint(destShip.blueprintId);
  const actualSourceRoomId = mode === 'send' ? (sourceRoomId >= 0 ? sourceRoomId : tlp.roomId) : sourceRoomId;
  const actualTargetRoomId = mode === 'recall' ? (targetRoomId >= 0 ? targetRoomId : tlp.roomId) : targetRoomId;
  const destRoom = destBp.rooms.find((r) => r.id === actualTargetRoomId);
  if (!destRoom) return state;

  // Capture up to 4 living owned non-mind-controlled crew — INCLUDING crew actively walking through the room
  const tilePx = DISPLAY_CONTRACT.deckTilePx;
  const travelers = sourceShip.crew
    .filter((c) => {
      if (c.hp <= 0 || c.owner !== side || c.mindControlledSec > 0) return false;
      if (c.roomId === actualSourceRoomId) return true;
      const atPt = findRoomAtPoint(sourceBp, sourceShip.originX, sourceShip.originY, c.pos.x, c.pos.y - 6, tilePx);
      return atPt?.id === actualSourceRoomId;
    })
    .slice(0, 4);

  if (travelers.length === 0) {
    return side === 'player'
      ? setBanner({ ...state, activeTargetMode: 'none' }, mode === 'send' ? 'NO CREW IN TELEPORTER ROOM' : 'NO ALLIED BOARDERS IN TARGET ROOM', 2.0)
      : state;
  }

  const travelerIds = new Set(travelers.map((c) => c.id));
  const usedTiles = destShip.crew.filter((c) => c.hp > 0 && c.roomId === destRoom.id).map((c) => c.tileIndex);
  const departPts: Point2[] = travelers.map((c) => ({ x: c.pos.x, y: c.pos.y }));
  const arrivePts: Point2[] = [];

  const movedCrew: CrewEntityState[] = travelers.map((c) => {
    const tileIndex = pickFreeTileInRoom(destRoom, usedTiles, false);
    usedTiles.push(tileIndex);
    const pt = getTileFootPointPx(destShip.originX, destShip.originY, destRoom, tileIndex);
    arrivePts.push(pt);
    return {
      ...c,
      aboardShip: destShip.side,
      roomId: destRoom.id,
      tileIndex,
      pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
      pathWaypoints: [],
      action: 'idle',
    };
  });

  const cd = ACTIVE_SYSTEM_TIMINGS.teleporter.cooldownSecByLevel[clamp(eff, 1, 3)] ?? 20;
  const applyCooldown = (ship: ShipRenderSnapshot): ShipRenderSnapshot =>
    ship.side === side
      ? {
          ...ship,
          systems: ship.systems.map((s) => (s.id === 'teleporter' ? { ...s, cooldownTimerSec: cd } : s)),
        }
      : ship;

  const nextSource = reconcileShipDerived(
    applyCooldown({ ...sourceShip, crew: sourceShip.crew.filter((c) => !travelerIds.has(c.id)) }),
    state.hazard,
    false,
  );
  const nextDest = reconcileShipDerived(
    applyCooldown({ ...destShip, crew: [...destShip.crew, ...movedCrew] }),
    state.hazard,
    false,
  );

  let next: SimState = {
    ...state,
    player: nextSource.side === 'player' ? nextSource : nextDest,
    enemy: nextSource.side === 'enemy' ? nextSource : nextDest,
    activeTargetMode: side === 'player' ? 'none' : state.activeTargetMode,
  };
  for (const pt of departPts) {
    next = withEffect(next, 'teleport_column', pt.x, pt.y, '', '#49c6f2', 0.55);
  }
  for (const pt of arrivePts) {
    next = withEffect(next, 'teleport_column', pt.x, pt.y, '', '#7be0ff', 0.55);
  }
  events.push({
    tick: state.tick,
    kind: mode === 'send' ? 'teleport_send' : 'teleport_recall',
    detail: `${side}:${travelers.length}:r${actualSourceRoomId}->r${actualTargetRoomId}`,
  });
  next = recomputeRoomVisibility(next);
  return side === 'player'
    ? setBanner(next, `${mode === 'send' ? 'BEAMED' : 'RECALLED'} ${travelers.length} CREW [CD ${cd}S]`, 2.2)
    : next;
}

function createDroneEntity(
  id: number,
  owner: ShipSide,
  slotIndex: number,
  blueprintId: string,
  ownerShip: ShipRenderSnapshot,
  oppShip: ShipRenderSnapshot | null,
  rng: SimRngState,
): { readonly entity: ActiveDroneEntity; readonly rng: SimRngState } {
  const dbp = getDroneBlueprint(blueprintId);
  const oppSide = oppositeSide(owner);
  if (dbp.subRole === 'sys_repair') {
    const bp = getHullBlueprint(ownerShip.blueprintId);
    const drnSys = findSystem(ownerShip, 'drones');
    const homeRoom = bp.rooms.find((r) => r.id === drnSys?.roomId) ?? bp.rooms[0]!;
    const pt = getTileFootPointPx(ownerShip.originX, ownerShip.originY, homeRoom, 0);
    return {
      entity: {
        id,
        owner,
        slotIndex,
        blueprintId: dbp.id,
        kind: 'interior',
        orbitTargetShip: owner,
        angleRad: 0,
        aboardShip: owner,
        roomId: homeRoom.id,
        tileIndex: 0,
        pathWaypoints: [],
        hp: 80,
        maxHp: 80,
        action: 'idle',
        pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
        targetPoint: null,
        vx: 0,
        vy: 0,
        cooldownSec: 0,
        fireFlashSec: 0,
        hullRepairsRemaining: 0,
        facing: owner === 'player' ? 'e' : 'w',
      },
      rng,
    };
  }
  if (dbp.subRole === 'boarding' && oppShip) {
    const oppBp = getHullBlueprint(oppShip.blueprintId);
    const pick = nextInt(rng, 0, Math.max(0, oppBp.rooms.length - 1));
    const targetRoom = oppBp.rooms[pick.value] ?? oppBp.rooms[0]!;
    const dest = getTileFootPointPx(oppShip.originX, oppShip.originY, targetRoom, 0);
    const startX = owner === 'player' ? ownerShip.boundary.hullHitPlaneX : ownerShip.boundary.hullHitPlaneX;
    const startY = ownerShip.boundary.shieldEllipse.cy + (slotIndex - 1) * 18;
    const dx = dest.x - startX;
    const dy = dest.y - startY;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = 195;
    return {
      entity: {
        id,
        owner,
        slotIndex,
        blueprintId: dbp.id,
        kind: 'boarding_pod',
        orbitTargetShip: oppSide,
        angleRad: 0,
        aboardShip: oppSide,
        roomId: targetRoom.id,
        tileIndex: 0,
        pathWaypoints: [],
        hp: 150,
        maxHp: 150,
        action: 'orbit',
        pos: { prevX: startX, prevY: startY, x: startX, y: startY },
        targetPoint: dest,
        vx: (dx / dist) * speed,
        vy: (dy / dist) * speed,
        cooldownSec: 0,
        fireFlashSec: 0,
        hullRepairsRemaining: 0,
        facing: owner === 'player' ? 'e' : 'w',
      },
      rng: pick.rng,
    };
  }
  const offensive = dbp.role === 'combat';
  const orbitTargetShip: ShipSide = offensive && oppShip ? oppSide : owner;
  const host = orbitTargetShip === owner ? ownerShip : oppShip!;
  const angleRad = slotIndex * 2.1 + (owner === 'player' ? -0.6 : 2.5);
  const rx = host.boundary.shieldEllipse.rx + (offensive ? 6 : 5);
  const ry = host.boundary.shieldEllipse.ry + (offensive ? 5 : 4);
  const x = host.boundary.shieldEllipse.cx + Math.cos(angleRad) * rx;
  const y = host.boundary.shieldEllipse.cy + Math.sin(angleRad) * ry;
  return {
    entity: {
      id,
      owner,
      slotIndex,
      blueprintId: dbp.id,
      kind: 'orbital',
      orbitTargetShip,
      prevAngleRad: angleRad,
      angleRad,
      aboardShip: owner,
      roomId: 0,
      tileIndex: 0,
      pathWaypoints: [],
      hp: 60,
      maxHp: 60,
      action: 'orbit',
      pos: { prevX: x, prevY: y, x, y },
      targetPoint: null,
      vx: 0,
      vy: 0,
      cooldownSec: Math.max(0.4, (dbp.cooldownMs || 2500) / 1000 * 0.5),
      fireFlashSec: 0,
      hullRepairsRemaining: dbp.subRole === 'hull_repair' ? 4 : 0,
      facing: Math.sin(angleRad) >= 0 ? 'w' : 'e',
    },
    rng,
  };
}

function setDroneSlotPower(
  state: SimState,
  side: ShipSide,
  slotIndex: number,
  desiredPowered: boolean,
  events: SimEvent[],
): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  const oppShip = side === 'player' ? state.enemy : state.player;
  if (!ship) return state;
  const slot = ship.drones[slotIndex];
  const drnSys = findSystem(ship, 'drones');
  if (!slot || !drnSys) return state;
  if (slot.powered === desiredPowered) return state;
  const dbp = getDroneBlueprint(slot.blueprintId);

  if (!desiredPowered) {
    const drones = ship.drones.map((d, i) => (i === slotIndex ? { ...d, powered: false } : d));
    const systems =
      drnSys.ionLockSec > 0
        ? ship.systems
        : ship.systems.map((s) => (s.id === 'drones' ? removePowerFromSystem(s, dbp.power) : s));
    const updated = reconcileShipDerived({ ...ship, systems, drones }, state.hazard, false);
    return side === 'player' ? { ...state, player: updated } : { ...state, enemy: updated };
  }

  if (slot.destroyedCooldownSec > 0) {
    return side === 'player' ? setBanner(state, `DRONE REBUILDING (${Math.ceil(slot.destroyedCooldownSec)}S)`, 1.6) : state;
  }
  const usedDrn = ship.drones.reduce((sum, d) => sum + (d.powered ? getDroneBlueprint(d.blueprintId).power : 0), 0);
  const needed = usedDrn + dbp.power;
  const cap = getOperationalCap(drnSys);
  if (needed > cap) {
    return side === 'player' ? setBanner(state, `${dbp.displayName.toUpperCase()} NEEDS DRN L${needed}`, 2.0) : state;
  }
  const deficit = Math.max(0, needed - getEffectiveSystemPower(drnSys));
  if (deficit > 0 && drnSys.ionLockSec > 0) {
    return side === 'player' ? setBanner(state, 'DRONE CONTROL ION-LOCKED', 1.8) : state;
  }
  if (deficit > ship.reactorFree + ship.batteryBonusFree) {
    return side === 'player' ? setBanner(state, `NEED ${deficit} FREE PWR FOR DRONE`, 2.0) : state;
  }
  if ((dbp.role === 'combat' || dbp.subRole === 'boarding') && (!oppShip || oppShip.hull <= 0) && !slot.deployed) {
    return side === 'player' ? setBanner(state, 'NO HOSTILE TARGET IN RANGE', 1.8) : state;
  }

  let droneParts = state.droneParts;
  let activeDrones = [...state.activeDrones];
  let nextEntityId = state.nextEntityId;
  let rng = state.rng;
  let deployed = slot.deployed;

  if (!deployed) {
    if (side === 'player') {
      if (droneParts <= 0) {
        return setBanner(state, 'NO DRONE PARTS REMAINING', 1.8);
      }
      droneParts -= 1;
    }
    const created = createDroneEntity(nextEntityId, side, slotIndex, dbp.id, ship, oppShip, rng);
    activeDrones.push(created.entity);
    nextEntityId += 1;
    rng = created.rng;
    deployed = true;
    events.push({ tick: state.tick, kind: 'drone_deploy', detail: `${side}:${dbp.id}` });
  }

  const systems = ship.systems.map((s) =>
    s.id === 'drones' ? addPowerToSystem(s, deficit, ship.reactorFree, ship.batteryBonusFree) : s,
  );
  const drones = ship.drones.map((d, i) => (i === slotIndex ? { ...d, powered: true, deployed } : d));
  const updated = reconcileShipDerived({ ...ship, systems, drones }, state.hazard, false);
  const next: SimState = {
    ...state,
    droneParts,
    activeDrones,
    nextEntityId,
    rng,
    player: side === 'player' ? updated : state.player,
    enemy: side === 'enemy' ? updated : state.enemy,
  };
  return side === 'player' ? setBanner(next, `${dbp.displayName.toUpperCase()} ONLINE`, 1.8) : next;
}

function activateHackingForSide(
  state: SimState,
  side: ShipSide,
  targetRoomId: number | undefined,
  events: SimEvent[],
): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  const oppSide = oppositeSide(side);
  const oppShip = oppSide === 'player' ? state.player : state.enemy;
  if (!ship || !oppShip || oppShip.hull <= 0) return state;

  const hck = findSystem(ship, 'hacking');
  if (!hck || hck.ionLockSec > 0 || hck.hackedTimerSec > 0) return state;
  const eff = getEffectiveSystemPower(hck);
  if (eff <= 0) {
    return side === 'player' ? setBanner(state, 'POWER HACKING TO ENGAGE', 1.8) : state;
  }

  const existing = state.hackingState[side];
  if (!existing) {
    if (targetRoomId === undefined) return state;
    if (oppShip.overshieldHp > 0) {
      events.push({ tick: state.tick, kind: 'hack_blocked_supershield', detail: `${side}` });
      return side === 'player'
        ? setBanner({ ...state, activeTargetMode: 'none' }, 'HACK BLOCKED - BREAK SUPER-SHIELD FIRST', 2.2)
        : state;
    }
    const oppBp = getHullBlueprint(oppShip.blueprintId);
    const room = oppBp.rooms.find((r) => r.id === targetRoomId);
    if (!room) return state;
    if (side === 'player' && state.droneParts < ACTIVE_SYSTEM_TIMINGS.hacking.dronePartCost) {
      return setBanner({ ...state, activeTargetMode: 'none' }, 'NEED 1 DRONE PART FOR HACK POD', 2.0);
    }
    const center = getRoomCenterPx(oppShip.originX, oppShip.originY, room);
    const targetPoint: Point2 = { x: center.x, y: center.y - 8 };
    const startX = ship.boundary.hullHitPlaneX;
    const startY = ship.boundary.shieldEllipse.cy - 20;
    const dx = targetPoint.x - startX;
    const dy = targetPoint.y - startY;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = 220;
    const targetSys = oppShip.systems.find((s) => s.roomId === room.id)?.id ?? null;
    const link: HackingLinkState = {
      phase: 'in_flight',
      targetRoomId: room.id,
      targetSystemId: targetSys,
      pos: { prevX: startX, prevY: startY, x: startX, y: startY },
      targetPoint,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      pulseAccumSec: 0,
    };
    events.push({ tick: state.tick, kind: 'hack_launch', detail: `${side}:r${room.id}` });
    const next: SimState = {
      ...state,
      droneParts: side === 'player' ? state.droneParts - ACTIVE_SYSTEM_TIMINGS.hacking.dronePartCost : state.droneParts,
      hackingState: { ...state.hackingState, [side]: link },
      activeTargetMode: side === 'player' ? 'none' : state.activeTargetMode,
    };
    return side === 'player' ? setBanner(next, `HACKING POD LAUNCHED -> ROOM ${room.id}`, 2.0) : next;
  }

  if (existing.phase !== 'latched' || hck.activeTimerSec > 0 || hck.cooldownTimerSec > 0) {
    return state;
  }
  const dur = ACTIVE_SYSTEM_TIMINGS.hacking.durationSecByLevel[clamp(eff, 1, 3)] ?? 4;
  const systems = ship.systems.map((s) => (s.id === 'hacking' ? { ...s, activeTimerSec: dur } : s));
  let updatedOwn = reconcileShipDerived({ ...ship, systems }, state.hazard, false);
  const oppSystems = oppShip.systems.map((s) =>
    s.roomId === existing.targetRoomId ? { ...s, hackedTimerSec: dur } : s,
  );
  let updatedOpp = reconcileShipDerived({ ...oppShip, systems: oppSystems }, state.hazard, false);

  // Instant disrupt effects on pulse onset
  const targetSysId = existing.targetSystemId;
  let nextMcBonuses = state.mindControlBonusByCrewId;
  if (targetSysId === 'cloaking') {
    updatedOpp = reconcileShipDerived(
      {
        ...updatedOpp,
        systems: updatedOpp.systems.map((s) =>
          s.id === 'cloaking' && s.activeTimerSec > 0
            ? { ...s, activeTimerSec: 0, cooldownTimerSec: ACTIVE_SYSTEM_TIMINGS.cloaking.cooldownSec }
            : s,
        ),
      },
      state.hazard,
      false,
    );
  } else if (targetSysId === 'mind_control') {
    const bonusesMut: Record<string, MindControlBonus> = { ...state.mindControlBonusByCrewId };
    updatedOwn = {
      ...updatedOwn,
      crew: updatedOwn.crew.map((c) => (c.owner === side && c.mindControlledSec > 0 ? restoreExpiredMindControl(c, bonusesMut) : c)),
    };
    updatedOpp = {
      ...updatedOpp,
      crew: updatedOpp.crew.map((c) => (c.owner === side && c.mindControlledSec > 0 ? restoreExpiredMindControl(c, bonusesMut) : c)),
    };
    nextMcBonuses = bonusesMut;
  }

  const pulsedLink: HackingLinkState = { ...existing, phase: 'pulsing', pulseAccumSec: 1.2 };
  events.push({ tick: state.tick, kind: 'hack_pulse', detail: `${side}:${targetSysId ?? 'empty'}:${dur}s` });
  let next: SimState = {
    ...state,
    player: side === 'player' ? updatedOwn : updatedOpp,
    enemy: side === 'enemy' ? updatedOwn : updatedOpp,
    hackingState: { ...state.hackingState, [side]: pulsedLink },
    mindControlBonusByCrewId: nextMcBonuses,
  };
  next = withEffect(next, 'ion_spark', existing.targetPoint.x, existing.targetPoint.y, '', '#b47aff', 0.45);
  return side === 'player'
    ? setBanner(next, `HACK PULSE ACTIVE [${(targetSysId ?? 'DECK').toUpperCase()} / ${dur}S]`, 2.2)
    : next;
}

function activateMindControlForSide(
  state: SimState,
  side: ShipSide,
  targetCrewId: string,
  events: SimEvent[],
): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  if (!ship) return state;
  const mc = findSystem(ship, 'mind_control');
  if (!mc || mc.activeTimerSec > 0 || mc.cooldownTimerSec > 0 || mc.ionLockSec > 0 || mc.hackedTimerSec > 0) {
    return state;
  }
  const eff = getEffectiveSystemPower(mc);
  if (eff <= 0) {
    return side === 'player' ? setBanner(state, 'POWER MIND CONTROL TO ACTIVATE', 1.8) : state;
  }

  const findOnShip = (s: ShipRenderSnapshot | null): CrewEntityState | undefined =>
    s?.crew.find((c) => c.id === targetCrewId && c.hp > 0);
  const inPlayer = findOnShip(state.player);
  const inEnemy = findOnShip(state.enemy);
  const target = inPlayer ?? inEnemy;
  const hostSide: ShipSide | null = inPlayer ? 'player' : inEnemy ? 'enemy' : null;
  if (!target || !hostSide) return state;

  const hostShip = hostSide === 'player' ? state.player : state.enemy;
  if (target.owner !== side && hostSide !== side && hostShip && hostShip.overshieldHp > 0) {
    events.push({ tick: state.tick, kind: 'mind_control_blocked_supershield', detail: `${side}` });
    return side === 'player'
      ? setBanner({ ...state, activeTargetMode: 'none' }, 'MIND CTRL BLOCKED - BREAK SUPER-SHIELD FIRST', 2.2)
      : state;
  }

  const bonusesMut: Record<string, MindControlBonus> = { ...state.mindControlBonusByCrewId };

  // Counter-play: targeting your own mind-controlled crew member immediately cleanses it!
  if (target.owner === side && target.mindControlledSec > 0) {
    const cleansed = restoreExpiredMindControl(target, bonusesMut);
    const cd = ACTIVE_SYSTEM_TIMINGS.mindControl.cooldownSec;
    const updateCrew = (s: ShipRenderSnapshot): ShipRenderSnapshot =>
      s.side === hostSide ? { ...s, crew: s.crew.map((c) => (c.id === target.id ? cleansed : c)) } : s;
    const applyCd = (s: ShipRenderSnapshot): ShipRenderSnapshot =>
      s.side === side
        ? { ...s, systems: s.systems.map((sys) => (sys.id === 'mind_control' ? { ...sys, cooldownTimerSec: cd } : sys)) }
        : s;
    let next: SimState = {
      ...state,
      player: reconcileShipDerived(applyCd(updateCrew(state.player)), state.hazard, false),
      enemy: state.enemy ? reconcileShipDerived(applyCd(updateCrew(state.enemy)), state.hazard, false) : null,
      mindControlBonusByCrewId: bonusesMut,
      activeTargetMode: side === 'player' ? 'none' : state.activeTargetMode,
    };
    next = withEffect(next, 'text', target.pos.x, target.pos.y - 20, 'CLEANSED', '#6be3ff', 1.2);
    events.push({ tick: state.tick, kind: 'mind_control_cleanse', detail: `${side}:${target.id}` });
    return side === 'player' ? setBanner(next, `COUNTERED MIND CONTROL ON ${target.callsign.toUpperCase()}`, 2.2) : next;
  }

  if (target.owner === side || target.mindControlledSec > 0) return state;

  // Mycel immunity check
  if (SPECIES_SPECS[target.species].mindControlImmune) {
    events.push({ tick: state.tick, kind: 'mind_control_immune', detail: `${target.id}` });
    return side === 'player'
      ? setBanner({ ...state, activeTargetMode: 'none' }, `${target.callsign.toUpperCase()} (MYCEL) IS IMMUNE!`, 2.2)
      : state;
  }

  // Player needs room crew vision to cast Mind Control onto enemy hull
  if (side === 'player' && hostSide === 'enemy' && state.enemy) {
    const rm = state.enemy.rooms.find((r) => r.id === target.roomId);
    if (rm && !rm.crewVisibleToPlayer) {
      return setBanner({ ...state, activeTargetMode: 'none' }, 'NO SENSOR / TELEPATHIC LOCK ON TARGET', 2.0);
    }
  }

  const tier = clamp(eff, 1, 3);
  const dur = ACTIVE_SYSTEM_TIMINGS.mindControl.durationSecByLevel[tier] ?? 14;
  const bonusHp = ACTIVE_SYSTEM_TIMINGS.mindControl.bonusHpByLevel[tier] ?? 0;
  const damageMult = ACTIVE_SYSTEM_TIMINGS.mindControl.damageMultByLevel[tier] ?? 1.0;
  bonusesMut[target.id] = { bonusHp, damageMult };

  const flipped: CrewEntityState = {
    ...target,
    mindControlledSec: dur,
    maxHp: target.maxHp + bonusHp,
    hp: target.hp + bonusHp,
    pathWaypoints: [],
    action: 'idle',
  };
  const updateCrew = (s: ShipRenderSnapshot): ShipRenderSnapshot =>
    s.side === hostSide ? { ...s, crew: s.crew.map((c) => (c.id === target.id ? flipped : c)) } : s;
  const applyActive = (s: ShipRenderSnapshot): ShipRenderSnapshot =>
    s.side === side
      ? { ...s, systems: s.systems.map((sys) => (sys.id === 'mind_control' ? { ...sys, activeTimerSec: dur } : sys)) }
      : s;

  let next: SimState = {
    ...state,
    player: reconcileShipDerived(applyActive(updateCrew(state.player)), state.hazard, false),
    enemy: state.enemy ? reconcileShipDerived(applyActive(updateCrew(state.enemy)), state.hazard, false) : null,
    mindControlBonusByCrewId: bonusesMut,
    activeTargetMode: side === 'player' ? 'none' : state.activeTargetMode,
  };
  next = withEffect(next, 'text', target.pos.x, target.pos.y - 20, 'MIND CTRL', '#d98be6', 1.2);
  events.push({ tick: state.tick, kind: 'mind_control_on', detail: `${side}:${target.id}:${dur}s` });
  next = recomputeRoomVisibility(next);
  return side === 'player'
    ? setBanner(next, `MIND CONTROLLED ${target.callsign.toUpperCase()} [${dur}S]`, 2.2)
    : next;
}

function activatePrismLockdown(state: SimState, crewId: string, events: SimEvent[]): SimState {
  const onPlayer = state.player.crew.find((c) => c.id === crewId && c.hp > 0);
  const onEnemy = state.enemy?.crew.find((c) => c.id === crewId && c.hp > 0);
  const member = onPlayer ?? onEnemy;
  const hostSide: ShipSide | null = onPlayer ? 'player' : onEnemy ? 'enemy' : null;
  if (!member || !hostSide) return state;
  if (!SPECIES_SPECS[member.species].hasStasisSealAbility) return state;
  if (member.stunSec > 0 || member.abilityCooldownSec > 0) {
    return member.owner === 'player'
      ? setBanner(state, `LOCKDOWN COOLDOWN (${Math.ceil(member.abilityCooldownSec)}S)`, 1.6)
      : state;
  }
  const hostShip = hostSide === 'player' ? state.player : state.enemy!;
  const dur = BOARDING_INVARIANTS.prismStasisDurationSec;
  const cd = BOARDING_INVARIANTS.prismStasisCooldownSec;
  const rooms = hostShip.rooms.map((r) => (r.id === member.roomId ? { ...r, stasisLockSec: dur } : r));
  const crew = hostShip.crew.map((c) => (c.id === member.id ? { ...c, abilityCooldownSec: cd } : c));
  const incomingHack = state.hackingState[oppositeSide(hostSide)];
  const lockedShip = syncDoorLocksForShip({ ...hostShip, rooms, crew }, incomingHack);
  events.push({ tick: state.tick, kind: 'prism_lockdown', detail: `${hostSide}:r${member.roomId}:${dur}s` });
  let next: SimState = {
    ...state,
    player: hostSide === 'player' ? lockedShip : state.player,
    enemy: hostSide === 'enemy' ? lockedShip : state.enemy,
  };
  next = withEffect(next, 'text', member.pos.x, member.pos.y - 20, 'LOCKDOWN!', '#7be0ff', 1.3);
  return member.owner === 'player'
    ? setBanner(next, `PRISM ROOM LOCKDOWN ENGAGED [${dur}S]`, 2.2)
    : next;
}

function findFreeRoomForSystem(ship: ShipRenderSnapshot, sysId: SystemId): number | null {
  const bp = getHullBlueprint(ship.blueprintId);
  const preferred = bp.rooms.find((r) => r.systemId === sysId && !ship.systems.some((s) => s.roomId === r.id));
  if (preferred) return preferred.id;
  const used = new Set(ship.systems.map((s) => s.roomId));
  const empty = bp.rooms.find((r) => !used.has(r.id));
  if (empty) return empty.id;
  // Fallback strictly for compact hulls when installing every tactical system via debug drawer
  return bp.rooms[bp.rooms.length - 1]?.id ?? null;
}

function ensureSystemInstalled(
  ship: ShipRenderSnapshot,
  sysId: SystemId,
  minLevel: number,
  desiredPower: number,
): ShipRenderSnapshot {
  const spec = SYSTEM_PARITY_TABLE[sysId];
  const existing = ship.systems.find((s) => s.id === sysId);
  if (existing) {
    const level = Math.min(spec.maxPower, Math.max(existing.level, minLevel));
    const reactorPower = spec.isSubsystem ? 0 : Math.min(level, Math.max(existing.reactorPower, desiredPower));
    return {
      ...ship,
      systems: ship.systems.map((s) =>
        s.id === sysId ? { ...s, level, damage: 0, ionLockSec: 0, ionLockedBars: 0, reactorPower } : s,
      ),
    };
  }
  const roomId = findFreeRoomForSystem(ship, sysId);
  if (roomId === null) return ship;
  const level = Math.min(spec.maxPower, Math.max(spec.startPowerWhenInstalled, minLevel));
  const added: SystemSlotState = {
    id: sysId,
    roomId,
    level,
    damage: 0,
    reactorPower: spec.isSubsystem ? 0 : Math.min(level, desiredPower),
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
  return { ...ship, systems: [...ship.systems, added] };
}

function switchPlayerShip(state: SimState, shipId: string, keepMode: boolean = true): SimState {
  const bp = getHullBlueprint(shipId);
  const meta = getPlayerHullMeta(bp.id);
  const player = buildShipFromBlueprint('player', bp, state.isBossEncounter, meta.initialReactorAlloc);
  const bindings: BattleStationBinding[] = player.crew.map((c) => ({
    crewId: c.id,
    roomId: c.roomId,
    tileIndex: c.tileIndex,
  }));
  const cleanEnemy = state.enemy
    ? syncDoorLocksForShip(
        {
          ...state.enemy,
          crew: state.enemy.crew.filter((c) => c.owner === 'enemy'),
          rooms: state.enemy.rooms.map((r) => ({ ...r, hackingDroneAttached: false, stasisLockSec: 0 })),
        },
        null,
      )
    : null;
  const next: SimState = {
    ...state,
    mode: keepMode ? state.mode : 'combat',
    hangarShipId: bp.id,
    fuel: bp.startFuel,
    ordnance: bp.startOrdnance,
    droneParts: bp.startDroneParts,
    installedAugmentIds: [...bp.startAugmentIds],
    cargoWeaponIds: [],
    cargoDroneIds: [],
    player,
    enemy: cleanEnemy,
    playerMeta: emptyMeta(),
    activeDrones: [],
    hackingState: { player: null, enemy: null },
    cloneQueue: { player: [], enemy: [] },
    clonePowerLossSec: { player: 0, enemy: 0 },
    mindControlBonusByCrewId: {},
    projectiles: [],
    bombs: [],
    beams: [],
    pendingVolleyShots: [],
    effects: [],
    activeTargetMode: 'none',
    selectedWeaponSlot: null,
    selectedCrewIds: player.crew[0] ? [player.crew[0].id] : [],
    battleStations: { ...state.battleStations, bindings },
  };
  return setBanner(recomputeRoomVisibility(next), `ACTIVE CRUISER: ${bp.displayName.toUpperCase()}`, 2.4);
}

function spawnPlayerSpecies(state: SimState, species: SpeciesId, roomId?: number): SimState {
  const bp = getHullBlueprint(state.player.blueprintId);
  const room =
    (roomId !== undefined ? bp.rooms.find((r) => r.id === roomId) : undefined) ??
    bp.rooms.find((r) => r.systemId === 'shields') ??
    bp.rooms[0]!;
  let baseCrew = [...state.player.crew];
  const playerOwnedCount =
    baseCrew.filter((c) => c.owner === 'player').length +
    (state.enemy?.crew.filter((c) => c.owner === 'player').length ?? 0);
  if (playerOwnedCount >= 8) {
    const selectedSet = new Set(state.selectedCrewIds);
    const counts = new Map<SpeciesId, number>();
    for (const c of baseCrew) {
      if (c.owner === 'player') counts.set(c.species, (counts.get(c.species) ?? 0) + 1);
    }
    const dupIdx = baseCrew.findIndex(
      (c) => c.owner === 'player' && !selectedSet.has(c.id) && (counts.get(c.species) ?? 0) > 1,
    );
    const dropIdx =
      dupIdx >= 0
        ? dupIdx
        : baseCrew.findIndex((c) => c.owner === 'player' && !selectedSet.has(c.id));
    if (dropIdx >= 0) {
      baseCrew.splice(dropIdx, 1);
    }
  }
  const used = baseCrew.filter((c) => c.roomId === room.id).map((c) => c.tileIndex);
  const tileIndex = pickFreeTileInRoom(room, used, false);
  const pt = getTileFootPointPx(state.player.originX, state.player.originY, room, tileIndex);
  const spec = SPECIES_SPECS[species];
  const alloc = allocateUniqueCrewId(state, 'player_crew');
  const member: CrewEntityState = {
    id: alloc.id,
    callsign: spec.displayName.slice(0, 6).toUpperCase(),
    species,
    owner: 'player',
    aboardShip: 'player',
    mindControlledSec: 0,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    roomId: room.id,
    tileIndex,
    pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
    facing: 'e',
    action: 'idle',
    pathWaypoints: [],
    stunSec: 0,
    abilityCooldownSec: 0,
    xp: { piloting: 0, engines: 0, shields: 0, weapons: 0, repair: 0, combat: 0 },
  };
  const next: SimState = {
    ...state,
    nextEntityId: alloc.nextEntityId,
    selectedCrewIds: [member.id],
    player: reconcileShipDerived({ ...state.player, crew: [...baseCrew, member] }, state.hazard, false),
  };
  return setBanner(recomputeRoomVisibility(next), `RECRUITED ${spec.displayName.toUpperCase()} CREW`, 2.0);
}

function applyGrantAllSystems(state: SimState): SimState {
  let ship: ShipRenderSnapshot = { ...state.player, reactorTotal: REACTOR_SPEC.maxBars, hull: state.player.maxHull };
  const hasMed = ship.systems.some((s) => s.id === 'medbay');
  const desired: readonly (readonly [SystemId, number, number])[] = [
    ['piloting', 3, 0],
    ['sensors', 3, 0],
    ['doors', 3, 0],
    ['backup_battery', 2, 0],
    ['shields', 4, 4],
    ['engines', 4, 3],
    ['weapons', 4, 3],
    ['oxygen', 2, 1],
    [hasMed ? 'medbay' : 'clone_bay', 2, 1],
    ['cloaking', 2, 2],
    ['drones', 6, 4],
    ['teleporter', 2, 2],
    ['hacking', 2, 2],
    ['mind_control', 2, 2],
  ];
  for (const [id, lvl, pwr] of desired) {
    ship = ensureSystemInstalled(ship, id, lvl, pwr);
  }
  const defaultDrones = ['combat_1', 'defense_1', 'boarding'];
  const drones: DroneSlotState[] = [...ship.drones];
  for (const dId of defaultDrones) {
    if (drones.length >= 3) break;
    if (!drones.some((d) => d.blueprintId === dId)) {
      drones.push({ slotIndex: drones.length, blueprintId: dId, powered: false, deployed: false, destroyedCooldownSec: 0 });
    }
  }
  ship = reconcileShipDerived({ ...ship, drones, shieldBubbles: Math.max(ship.shieldBubbles, 2) }, state.hazard, true);
  return setBanner(
    recomputeRoomVisibility({
      ...state,
      droneParts: Math.max(state.droneParts, 20),
      ordnance: Math.max(state.ordnance, 20),
      fuel: Math.max(state.fuel, 20),
      player: ship,
    }),
    'DEBUG: ALL SYSTEMS, DRONES & +20 DRONE PARTS',
    2.4,
  );
}

function resetPlayerForNewBeacon(state: SimState, applyCloneJumpHeal: boolean = false): SimState {
  const bp = getHullBlueprint(state.player.blueprintId);
  const origClonePowered = isCloneBayPowered(findSystem(state.player, 'clone_bay'));
  const systems = state.player.systems.map((s) => ({
    ...s,
    batteryPower: 0,
    ionLockSec: 0,
    ionLockedBars: 0,
    activeTimerSec: 0,
    cooldownTimerSec: 0,
    hackedTimerSec: 0,
  }));
  const weapons = state.player.weapons.map((w) => ({
    ...w,
    chargeSec: 0,
    targetRoomId: null,
    targetPoint: null,
    beamEndPoint: null,
    recoilFrame: 0,
  }));
  const drones = state.player.drones.map((d) => ({
    ...d,
    powered: false,
    deployed: false,
    destroyedCooldownSec: 0,
  }));
  const bonusesMut: Record<string, MindControlBonus> = { ...state.mindControlBonusByCrewId };
  let crew = state.player.crew
    .filter((c) => c.owner === 'player' && c.hp > 0)
    .map((c) => (c.mindControlledSec > 0 ? restoreExpiredMindControl(c, bonusesMut) : c));

  // Finalize active Clone Bay revivals on safe jump ONLY when Clone Bay was powered & unhacked;
  // unpowered/damaged/ionized/hacked bays cannot revive queued DNA across a jump.
  const cloneSys = systems.find((s) => s.id === 'clone_bay');
  const cloneCap = cloneSys ? clamp(getOperationalCap(cloneSys), 0, 3) : 0;
  let droppedUnpoweredClones = 0;
  if (state.cloneQueue.player.length > 0) {
    if (cloneSys && origClonePowered) {
      const cloneRoom = bp.rooms.find((r) => r.id === cloneSys.roomId) ?? bp.rooms[0]!;
      const used = crew.filter((c) => c.roomId === cloneRoom.id).map((c) => c.tileIndex);
      for (const entry of state.cloneQueue.player) {
        const tileIndex = pickFreeTileInRoom(cloneRoom, used, false);
        used.push(tileIndex);
        const pt = getTileFootPointPx(state.player.originX, state.player.originY, cloneRoom, tileIndex);
        crew.push({
          ...entry.crew,
          aboardShip: 'player',
          roomId: cloneRoom.id,
          tileIndex,
          hp: entry.crew.maxHp,
          pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
          pathWaypoints: [],
          action: 'idle',
        });
      }
    } else {
      droppedUnpoweredClones = state.cloneQueue.player.length;
    }
  }

  // Clone Bay jump heal heals living crew on beacon jump EVEN WHEN UNPOWERED
  if (applyCloneJumpHeal && cloneCap > 0) {
    const healAmt = ACTIVE_SYSTEM_TIMINGS.cloneBay.jumpHealHpByLevel[cloneCap] ?? 8;
    crew = crew.map((c) => ({ ...c, hp: Math.min(c.maxHp, c.hp + healAmt) }));
  }

  const rooms = state.player.rooms.map((r) => ({ ...r, stasisLockSec: 0, hackingDroneAttached: false }));
  const doors = state.player.doors.map((d) => ({ ...d, stasisLocked: false, hackLocked: false }));
  const shdSys = systems.find((s) => s.id === 'shields');
  const maxBubbles = shdSys ? Math.floor(getEffectiveSystemPower(shdSys) / 2) : 0;
  const player = repositionShipForMode(
    reconcileShipDerived(
      {
        ...state.player,
        blueprintId: bp.id,
        rooms,
        doors,
        systems,
        weapons,
        drones,
        crew,
        shieldBubbles: maxBubbles,
        shieldRechargeRatio: 0,
        overshieldHp: 0,
        cloakedSec: 0,
      },
      state.hazard,
      false,
    ),
    state.isBossEncounter,
  );
  return {
    ...state,
    player,
    playerMeta: emptyMeta(),
    enemyMeta: emptyMeta(),
    activeDrones: [],
    hackingState: { player: null, enemy: null },
    cloneQueue: { player: [], enemy: [] },
    clonePowerLossSec: { player: 0, enemy: 0 },
    runStats:
      droppedUnpoweredClones > 0
        ? { ...state.runStats, crewLost: state.runStats.crewLost + droppedUnpoweredClones }
        : state.runStats,
    mindControlBonusByCrewId: {},
    activeTargetMode: 'none',
    projectiles: [],
    bombs: [],
    beams: [],
    pendingVolleyShots: [],
    effects: [],
    victoryReward: null,
    activeEvent: null,
    surrenderOffer: null,
    surrenderOffered: false,
    enemyIsSlaver: false,
    warpChargeSec: 0,
    hazardFlashSec: 0,
    hazardWarningRatio: 0,
    hazardTimerSec: 0,
    hazardIntervalSec: 0,
    asbTargetRoomId: null,
    selectedWeaponSlot: null,
    flagship: clearTransientFlagshipCombatState(state.flagship),
  };
}

function spawnBattle(
  state: SimState,
  hullId: string,
  sectorIndex: number,
  hazard: HazardKind = 'none',
  applyCloneJumpHeal: boolean = false,
  opts?: {
    readonly isSlaver?: boolean;
    readonly enemyStartShieldPenalty?: boolean;
    readonly enemyStartHullPenalty?: number;
    readonly primedHazard?: boolean;
  },
): SimState {
  const bossPhase = getFlagshipPhaseFromBlueprintId(hullId);
  if (bossPhase !== null) {
    return spawnFlagshipPhase(state, bossPhase, {
      preserveCrew: state.flagship.crewInitialized,
      applyCloneJumpHeal,
    });
  }
  const base = resetPlayerForNewBeacon({ ...state, sectorIndex, hazard, store: null, isBossEncounter: false }, applyCloneJumpHeal);
  const player = repositionShipForMode(base.player, false);
  const enemyBp = getHullBlueprint(hullId);
  const rawEnemy = buildShipFromBlueprint('enemy', enemyBp, false);
  const hullScale = Math.min(8, sectorIndex * 2);
  const maxHull = rawEnemy.maxHull + hullScale;
  const startHull = Math.max(2, maxHull - (opts?.enemyStartHullPenalty ?? 0));
  const enemy: ShipRenderSnapshot = reconcileShipDerived(
    {
      ...rawEnemy,
      hull: startHull,
      maxHull,
      shieldBubbles: opts?.enemyStartShieldPenalty ? 0 : rawEnemy.shieldBubbles,
    },
    hazard,
    false,
  );
  const cyc = initHazardCycle(hazard, base.rng, base.player, opts?.primedHazard ?? false);
  const hazardTag = hazard === 'none' ? '' : ` // ${hazard.replace(/_/g, ' ').toUpperCase()}`;
  return setBanner(
    recomputeRoomVisibility({
      ...base,
      player,
      rng: cyc.rng,
      hazardTimerSec: cyc.timerSec,
      hazardIntervalSec: cyc.intervalSec,
      hazardWarningRatio: cyc.warningRatio,
      asbTargetRoomId: cyc.asbTargetRoomId,
      enemyIsSlaver: opts?.isSlaver ?? false,
      surrenderOffered: false,
      surrenderOffer: null,
      mode: 'combat',
      paused: false,
      speed: base.activeSpeed,
      enemy,
    }),
    `ENGAGING ${enemy.displayName.toUpperCase()} [SEC ${sectorIndex + 1}]${hazardTag}`,
    3.5,
  );
}

function openStoreForBeacon(
  state: SimState,
  beaconId: string,
  hazard: HazardKind = 'none',
  applyCloneJumpHeal: boolean = false,
): SimState {
  const base = resetPlayerForNewBeacon({ ...state, hazard, enemy: null, isBossEncounter: false }, applyCloneJumpHeal);
  const ownedSystemIds = base.player.systems.map((s) => s.id);
  const inv = generateStoreInventory(beaconId, base.sectorIndex, base.rng, ownedSystemIds);
  return setBanner(
    {
      ...base,
      player: repositionShipForMode(base.player, false),
      mode: 'store',
      store: inv.store,
      storePage: 0,
      rng: inv.rng,
    },
    'DOCKED AT OUTPOST TRADING POST',
    3.0,
  );
}

export function hasUsableFuelStore(state: SimState): boolean {
  return (
    state.store !== null &&
    state.store.beaconId === state.sectorMap.currentBeaconId &&
    state.store.fuelStock > 0 &&
    state.scrap >= CONSUMABLE_PRICES.fuel
  );
}

function isOutOfFuelForPursuit(state: SimState): boolean {
  return state.fuel <= 0 && !hasUsableFuelStore(state);
}

function syncSectorPursuitPreview(map: SectorMapState, outOfFuel: boolean): SectorMapState {
  const nextJumpHazard = getPreviewNextJumpHazard(map, outOfFuel);
  return {
    ...map,
    pursuit: computeFleetPursuitPreview(
      map.nodes,
      map.pursuit.currentFrontX,
      map.pursuit.advancePerJumpPx,
      nextJumpHazard,
    ),
  };
}

function advanceSectorPursuit(
  map: SectorMapState,
  hazard: HazardKind,
  destId?: string,
  outOfFuelAfter: boolean = false,
): SectorMapState {
  const advance = getPursuitAdvancePx(map.pursuit.advancePerJumpPx, hazard);
  const nextFrontX = map.pursuit.currentFrontX + advance;
  const currentBeaconId = destId ?? map.currentBeaconId;
  const updatedNodes = map.nodes.map((n) => ({
    ...n,
    visited: n.visited || (destId !== undefined && n.id === destId),
    overtaken: n.overtaken || n.x <= nextFrontX,
  }));
  const nextJumpHazard = getPreviewNextJumpHazard(
    { nodes: updatedNodes, currentBeaconId, hoveredBeaconId: null },
    outOfFuelAfter,
  );
  return {
    ...map,
    currentBeaconId,
    hoveredBeaconId: null,
    nodes: updatedNodes,
    pursuit: computeFleetPursuitPreview(updatedNodes, nextFrontX, map.pursuit.advancePerJumpPx, nextJumpHazard),
  };
}

function applyEmergencyDistressWait(state: SimState): SimState {
  if (state.fuel > 0 || state.victoryReward || (state.enemy && state.enemy.hull > 0)) {
    return state;
  }
  if (hasOfflineCloneQueueBlockingJump(state)) {
    return setBanner(state, 'CLONE BAY OFFLINE - POWER BAY TO REVIVE CREW!', 2.4);
  }
  const current = state.sectorMap.nodes.find((n) => n.id === state.sectorMap.currentBeaconId);
  if (!current) return state;
  if (hasUsableFuelStore(state)) {
    return setBanner({ ...state, mode: 'store' }, 'NO FUEL - BUY FUEL AT DOCKED STORE', 2.4);
  }

  const updatedMap = advanceSectorPursuit(state.sectorMap, current.hazard, undefined, true);
  const updatedCurrent = updatedMap.nodes.find((n) => n.id === current.id);
  const progressed: SimState = {
    ...state,
    sectorMap: updatedMap,
  };

  if (updatedCurrent?.overtaken) {
    const nextEncounter = progressed.encounterIndex + 1;
    return setBanner(
      spawnBattle(
        { ...progressed, encounterIndex: nextEncounter },
        'corsair_cruiser',
        progressed.sectorIndex,
        current.hazard,
      ),
      'DISTRESS INTERCEPTED BY PURSUIT PATROL',
      3.2,
    );
  }

  const fuelRoll = nextInt(progressed.rng, 1, 2);
  const clean = resetPlayerForNewBeacon({
    ...progressed,
    isBossEncounter: false,
    hazard: current.hazard,
    enemy: null,
    rng: fuelRoll.rng,
  });
  return setBanner(
    {
      ...clean,
      mode: 'combat',
      paused: true,
      speed: 0,
      victoryReward: {
        enemyName: 'EMERGENCY DISTRESS BEACON',
        reason: 'distress_salvage',
        scrap: 0,
        fuel: fuelRoll.value,
        ordnance: 0,
        droneParts: 0,
      },
    },
    `DISTRESS ANSWERED: +${fuelRoll.value} EMERGENCY FUEL`,
    3.0,
  );
}

function resolveSector8ExitInteraction(
  state: SimState,
  exitId: string,
  holdingMode: 'combat' | 'sector_map' | 'keep',
  applyCloneJumpHeal: boolean,
): SimState {
  if (!state.flagship.defeatedPhases.includes(3) && state.flagship.beaconId === exitId) {
    if (state.flagship.defeatedPhases.length === 0) {
      const clean = resetPlayerForNewBeacon(
        { ...state, isBossEncounter: false, hazard: 'none', enemy: null, store: null },
        applyCloneJumpHeal,
      );
      return openEventModal(clean, SECTOR_8_EXIT_HOOK_EVENT_ID);
    }
    return spawnFlagshipPhase(state, state.flagship.phase, {
      preserveCrew: state.flagship.crewInitialized,
      applyCloneJumpHeal,
    });
  }
  const base: SimState =
    holdingMode === 'keep'
      ? state
      : holdingMode === 'sector_map'
        ? { ...state, mode: 'sector_map', paused: true, speed: 0 }
        : { ...state, mode: 'combat' };
  const banner = state.flagship.defeatedPhases.includes(3)
    ? 'CITADEL ANCHOR SECURED'
    : `CITADEL ANCHOR HOLDING — PURSUE DREADNOUGHT PHASE ${state.flagship.phase} (${state.flagship.jumpsToBase}J TO BASE)!`;
  return setBanner(base, banner, 3.5);
}

function applyJumpToBeacon(state: SimState, beaconId: string): SimState {
  const map = state.sectorMap;
  const current = map.nodes.find((n) => n.id === map.currentBeaconId);
  const dest = map.nodes.find((n) => n.id === beaconId);
  if (!current || !dest) return state;

  // Clicking the current exit beacon once clear (or with full warp charge) launches the sector transition.
  // Keep active encounter/hazard intact until the player actually commits to the next sector so pressing Esc
  // from sector_tree cannot despawn an active overtaken-exit ASB encounter for free.
  if (dest.id === current.id) {
    if (current.isExit && canPlayerOpenJumpMap(state)) {
      if (state.sectorIndex >= SECTOR_ECONOMY_SPEC.totalSectors - 1) {
        return resolveSector8ExitInteraction(state, current.id, 'keep', false);
      }
      return {
        ...state,
        mode: 'sector_tree',
        paused: true,
        speed: 0,
        selectedWeaponSlot: null,
        activeTargetMode: 'none',
      };
    }
    return state;
  }

  if (!canPlayerOpenJumpMap(state)) {
    if (hasOfflineCloneQueueBlockingJump(state)) {
      return setBanner(state, 'CLONE BAY OFFLINE - POWER BAY TO REVIVE CREW!', 2.4);
    }
    return setBanner(state, 'CHARGE JUMP DRIVE OR DEFEAT HOSTILE FIRST', 2.0);
  }
  if (!current.neighborIds.includes(dest.id)) {
    return setBanner(state, 'OUTSIDE JUMP RADIUS', 2.0);
  }
  if (state.fuel <= 0) {
    return applyEmergencyDistressWait(state);
  }

  const remainingFuel = state.fuel - 1;
  const wasUnvisited = !dest.visited;
  const updatedMap = advanceSectorPursuit(map, dest.hazard, dest.id, remainingFuel <= 0 && !dest.hasStore);
  const updatedDest = updatedMap.nodes.find((n) => n.id === dest.id) ?? dest;
  const isSector8 = state.sectorIndex >= SECTOR_ECONOMY_SPEC.totalSectors - 1;
  const jumpingOntoBossBeforeMove = isSector8 && state.flagship.beaconId === dest.id && !state.flagship.defeatedPhases.includes(3);
  const bossAdvance =
    isSector8 && !jumpingOntoBossBeforeMove && state.flagship.beaconId !== null
      ? advanceFlagshipOnSector8Jump(state.flagship)
      : { flagship: state.flagship, baseDestroyed: false };
  const afterFuel: SimState = {
    ...state,
    fuel: remainingFuel,
    pursuitJumpCount: state.pursuitJumpCount + 1,
    store: null,
    sectorMap: updatedMap,
    flagship: bossAdvance.flagship,
    runStats: wasUnvisited
      ? { ...state.runStats, beaconsExplored: state.runStats.beaconsExplored + 1 }
      : state.runStats,
  };

  if (bossAdvance.baseDestroyed && !state.playtest.godMode) {
    const clean = resetPlayerForNewBeacon(
      { ...afterFuel, hazard: 'none', enemy: null, store: null, isBossEncounter: false },
      false,
    );
    return setBanner(
      {
        ...clean,
        mode: 'defeat',
        paused: true,
        speed: 0,
        runStats: { ...clean.runStats, defeatReason: 'citadel_destroyed' },
      },
      'CITADEL ANCHOR DESTROYED BY SOVEREIGN DREADNOUGHT!',
      5.0,
    );
  }

  // Intercepting the Sovereign Dreadnought in Sector 8 launches its active phase (1 -> 2 -> 3)
  if (
    isSector8 &&
    !afterFuel.flagship.defeatedPhases.includes(3) &&
    afterFuel.flagship.beaconId === dest.id
  ) {
    if (dest.isExit && afterFuel.flagship.defeatedPhases.length === 0) {
      return resolveSector8ExitInteraction(afterFuel, dest.id, 'combat', true);
    }
    return spawnFlagshipPhase(afterFuel, afterFuel.flagship.phase, {
      preserveCrew: afterFuel.flagship.crewInitialized,
      applyCloneJumpHeal: true,
    });
  }

  // Overtaken beacon / overtaken exit forces Directorate patrol under ASB Artillery lock
  if (dest.overtaken || (dest.isExit && updatedDest.overtaken)) {
    const nextEncounter = state.encounterIndex + 1;
    return setBanner(
      spawnBattle(
        { ...afterFuel, encounterIndex: nextEncounter },
        'corsair_cruiser',
        state.sectorIndex,
        'anti_ship_battery',
        true,
      ),
      dest.isExit
        ? 'OVERTAKEN EXIT! ASB ARTILLERY LOCK — CHARGE JUMP DRIVE!'
        : 'OVERTAKEN ZONE! ASB ARTILLERY BATTERY TARGETING HULL!',
      4.0,
    );
  }

  // Exit beacon opens Sector 1-8 branching tree (or Sector 8 Citadel Defense event / Flagship Phase 2-3)
  if (dest.isExit) {
    const clean = resetPlayerForNewBeacon(
      { ...afterFuel, isBossEncounter: false, hazard: 'none', enemy: null, store: null },
      true,
    );
    if (state.sectorIndex >= SECTOR_ECONOMY_SPEC.totalSectors - 1) {
      return resolveSector8ExitInteraction(clean, dest.id, 'combat', false);
    }
    return setBanner(
      {
        ...clean,
        mode: 'sector_tree',
        paused: true,
        speed: 0,
      },
      `EXIT GATE REACHED — CHOOSE SECTOR ${state.sectorIndex + 2} ROUTE`,
      3.5,
    );
  }

  if (dest.hasStore) {
    return openStoreForBeacon(afterFuel, dest.id, dest.hazard, true);
  }

  if (dest.hasRepairStation && !dest.visited) {
    const clean = resetPlayerForNewBeacon(
      { ...afterFuel, isBossEncounter: false, hazard: 'none', enemy: null },
      true,
    );
    const healed = Math.min(clean.player.maxHull, clean.player.hull + 10);
    return {
      ...clean,
      player: { ...clean.player, hull: healed },
      mode: 'combat',
      paused: true,
      speed: 0,
      victoryReward: {
        enemyName: 'CITADEL REPAIR STATION',
        reason: 'distress_salvage',
        scrap: 24,
        fuel: 2,
        ordnance: 2,
        droneParts: 2,
        bonusNote: `REPAIRED +${healed - clean.player.hull} HULL PLATES`,
      },
    };
  }

  if (dest.visited) {
    const clean = resetPlayerForNewBeacon(
      { ...afterFuel, isBossEncounter: false, hazard: dest.hazard, enemy: null },
      true,
    );
    return setBanner({ ...clean, mode: 'combat' }, 'BEACON CLEAR - READY TO JUMP', 2.5);
  }

  const intel = state.beaconIntelById[dest.id];
  if (intel?.eventId) {
    const clean = resetPlayerForNewBeacon(
      { ...afterFuel, isBossEncounter: false, hazard: dest.hazard, enemy: null, store: null },
      true,
    );
    return openEventModal(clean, intel.eventId);
  }

  const nextEncounter = state.encounterIndex + 1;
  const enemyBp = pickEnemyBlueprintForEncounter(nextEncounter, state.sectorIndex);
  return spawnBattle(
    { ...afterFuel, encounterIndex: nextEncounter },
    enemyBp.id,
    state.sectorIndex,
    dest.hazard,
    true,
  );
}

function applyStorePurchase(state: SimState, item: StorePurchaseKind): SimState {
  const store = state.store;
  if (!store) return state;

  switch (item.kind) {
    case 'repair_one': {
      if (state.player.hull >= state.player.maxHull || state.scrap < store.hullRepairCost) return state;
      return setBanner(
        {
          ...state,
          scrap: state.scrap - store.hullRepairCost,
          player: { ...state.player, hull: state.player.hull + 1 },
        },
        'REPAIRED +1 HULL PLATE',
        1.6,
      );
    }
    case 'repair_all': {
      const missing = state.player.maxHull - state.player.hull;
      if (missing <= 0) return state;
      const affordable = Math.min(missing, Math.floor(state.scrap / store.hullRepairCost));
      if (affordable <= 0) return state;
      return setBanner(
        {
          ...state,
          scrap: state.scrap - affordable * store.hullRepairCost,
          player: { ...state.player, hull: state.player.hull + affordable },
        },
        `REPAIRED +${affordable} HULL PLATES`,
        1.8,
      );
    }
    case 'fuel': {
      if (store.fuelStock <= 0 || state.scrap < CONSUMABLE_PRICES.fuel) return state;
      return setBanner(
        {
          ...state,
          scrap: state.scrap - CONSUMABLE_PRICES.fuel,
          fuel: state.fuel + 1,
          store: { ...store, fuelStock: store.fuelStock - 1 },
        },
        'PURCHASED +1 FUEL CELL',
        1.5,
      );
    }
    case 'ordnance': {
      if (store.ordnanceStock <= 0 || state.scrap < CONSUMABLE_PRICES.ordnance) return state;
      return setBanner(
        {
          ...state,
          scrap: state.scrap - CONSUMABLE_PRICES.ordnance,
          ordnance: state.ordnance + 1,
          store: { ...store, ordnanceStock: store.ordnanceStock - 1 },
        },
        'PURCHASED +1 ORDNANCE',
        1.5,
      );
    }
    case 'drone_part': {
      if (store.dronePartStock <= 0 || state.scrap < CONSUMABLE_PRICES.droneParts) return state;
      return setBanner(
        {
          ...state,
          scrap: state.scrap - CONSUMABLE_PRICES.droneParts,
          droneParts: state.droneParts + 1,
          store: { ...store, dronePartStock: store.dronePartStock - 1 },
        },
        'PURCHASED +1 DRONE PART',
        1.5,
      );
    }
    case 'weapon': {
      const offer = store.weapons[item.index];
      const hullBp = getHullBlueprint(state.player.blueprintId);
      if (!offer || offer.sold || state.scrap < offer.cost) return state;
      if (state.player.weapons.length >= hullBp.weaponSlots) {
        return setBanner(state, `WEAPON BAYS FULL [${hullBp.weaponSlots}/${hullBp.weaponSlots}]`, 2.0);
      }
      const wbp = getWeaponBlueprint(offer.weaponId);
      const newSlot: WeaponSlotState = {
        slotIndex: state.player.weapons.length,
        blueprintId: wbp.id,
        powered: false,
        chargeSec: 0,
        effectiveCooldownSec: wbp.cooldownSec,
        storedChargeLevels: 0,
        chainStacks: 0,
        autoFire: false,
        volleySyncGroup: null,
        targetRoomId: null,
        targetPoint: null,
        beamEndPoint: null,
        readyLight: 'off',
        recoilFrame: 0,
      };
      const player = reconcileShipDerived(
        { ...state.player, weapons: [...state.player.weapons, newSlot] },
        state.hazard,
        true,
      );
      const weapons = store.weapons.map((w, i) => (i === item.index ? { ...w, sold: true } : w));
      return setBanner(
        {
          ...state,
          scrap: state.scrap - offer.cost,
          player,
          store: { ...store, weapons },
        },
        `MOUNTED ${wbp.displayName.toUpperCase()}`,
        2.2,
      );
    }
    case 'drone': {
      const dronesList = store.drones ?? [];
      const offer = dronesList[item.index];
      const hullBp = getHullBlueprint(state.player.blueprintId);
      if (!offer || offer.sold || state.scrap < offer.cost) return state;
      if (state.player.drones.length >= hullBp.droneSlots) {
        return setBanner(state, `DRONE BAYS FULL [${hullBp.droneSlots}/${hullBp.droneSlots}]`, 2.0);
      }
      const dbp = getDroneBlueprint(offer.droneId);
      const newSlot: DroneSlotState = {
        slotIndex: state.player.drones.length,
        blueprintId: dbp.id,
        powered: false,
        deployed: false,
        destroyedCooldownSec: 0,
      };
      const player = reconcileShipDerived(
        { ...state.player, drones: [...state.player.drones, newSlot] },
        state.hazard,
        false,
      );
      const drones = dronesList.map((d, i) => (i === item.index ? { ...d, sold: true } : d));
      return setBanner(
        { ...state, scrap: state.scrap - offer.cost, player, store: { ...store, drones } },
        `EQUIPPED ${dbp.displayName.toUpperCase()}`,
        2.2,
      );
    }
    case 'augment': {
      const augList = store.augments ?? [];
      const offer = augList[item.index];
      if (!offer || offer.sold || state.scrap < offer.cost) return state;
      if (state.installedAugmentIds.includes(offer.augmentId)) {
        return setBanner(state, 'AUGMENT ALREADY INSTALLED', 2.0);
      }
      if (state.installedAugmentIds.length >= 3) {
        return setBanner(state, 'AUGMENT SLOTS FULL [3/3]', 2.0);
      }
      const aug = getAugmentSpec(offer.augmentId);
      const augments = augList.map((a, i) => (i === item.index ? { ...a, sold: true } : a));
      return setBanner(
        {
          ...state,
          scrap: state.scrap - offer.cost,
          installedAugmentIds: [...state.installedAugmentIds, aug.id],
          store: { ...store, augments },
        },
        `INSTALLED ${aug.displayName.toUpperCase()}`,
        2.4,
      );
    }
    case 'crew': {
      const crewList = store.crew ?? [];
      const offer = crewList[item.index];
      if (!offer || offer.sold || state.scrap < offer.cost) return state;
      const ownedCount = state.player.crew.filter((c) => c.owner === 'player' && c.hp > 0).length;
      if (ownedCount >= 8) {
        return setBanner(state, 'CREW QUARTERS FULL [8/8]', 2.0);
      }
      const granted = grantItemToPlayer(state, { crewSpecies: offer.species, crewCallsign: offer.callsign });
      const crew = crewList.map((c, i) => (i === item.index ? { ...c, sold: true } : c));
      return setBanner(
        {
          ...granted.state,
          scrap: granted.state.scrap - offer.cost,
          store: { ...store, crew },
        },
        `HIRED ${offer.callsign.toUpperCase()} (${SPECIES_SPECS[offer.species].displayName.toUpperCase()})`,
        2.2,
      );
    }
    case 'system': {
      const offer = store.systems[item.index];
      if (!offer || offer.sold || state.scrap < offer.cost) return state;
      if (findSystem(state.player, offer.systemId)) return state;
      const spec = SYSTEM_PARITY_TABLE[offer.systemId];
      if (spec.mutuallyExclusiveWith && findSystem(state.player, spec.mutuallyExclusiveWith)) return state;
      const hullBp = getHullBlueprint(state.player.blueprintId);
      const usedRooms = new Set(state.player.systems.map((s) => s.roomId));
      const emptyRoom = hullBp.rooms.find((r) => !usedRooms.has(r.id) && r.id === 6) ?? hullBp.rooms.find((r) => !usedRooms.has(r.id));
      if (!emptyRoom) return state;
      const added: SystemSlotState = {
        id: offer.systemId,
        roomId: emptyRoom.id,
        level: spec.startPowerWhenInstalled,
        damage: 0,
        reactorPower: 0,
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
      const player = reconcileShipDerived(
        { ...state.player, systems: [...state.player.systems, added] },
        state.hazard,
        false,
      );
      const systems = store.systems.map((s, i) => (i === item.index ? { ...s, sold: true } : s));
      return setBanner(
        {
          ...state,
          scrap: state.scrap - offer.cost,
          player,
          store: { ...store, systems },
        },
        `INSTALLED ${spec.label.toUpperCase()}`,
        2.2,
      );
    }
    case 'upgrade_reactor':
      return applyReactorUpgrade(state);
    case 'upgrade_system':
      return applySystemUpgrade(state, item.systemId);
  }
}

function applyReactorUpgrade(state: SimState): SimState {
  const cost = REACTOR_SPEC.costForNextBar(state.player.reactorTotal);
  if (cost === null || state.scrap < cost) return state;
  const player = reconcileShipDerived(
    { ...state.player, reactorTotal: state.player.reactorTotal + 1 },
    state.hazard,
    false,
  );
  return setBanner(
    { ...state, scrap: state.scrap - cost, player },
    `REACTOR UPGRADED TO ${player.reactorTotal}`,
    1.8,
  );
}

function applySystemUpgrade(state: SimState, systemId: SystemId): SimState {
  const sys = findSystem(state.player, systemId);
  if (!sys) return state;
  const spec = SYSTEM_PARITY_TABLE[systemId];
  if (sys.level >= spec.maxPower) return state;
  const cost = spec.stepUpgradeCosts[sys.level - 1];
  if (cost === undefined || state.scrap < cost) return state;
  const systems = state.player.systems.map((s) =>
    s.id === systemId ? { ...s, level: s.level + 1 } : s,
  );
  const player = reconcileShipDerived({ ...state.player, systems }, state.hazard, false);
  return setBanner(
    { ...state, scrap: state.scrap - cost, player },
    `${spec.label.toUpperCase()} UPGRADED TO L${sys.level + 1}`,
    1.8,
  );
}

function applyEquipCargoWeapon(state: SimState, cargoIndex: number, slotIndex?: number): SimState {
  if (state.enemy && state.enemy.hull > 0) {
    return setBanner(state, 'CLEAR HOSTILE BEFORE SWAPPING WEAPONS', 2.0);
  }
  const weaponId = state.cargoWeaponIds[cargoIndex];
  if (!weaponId) return state;
  const hullBp = getHullBlueprint(state.player.blueprintId);
  const wbp = getWeaponBlueprint(weaponId);
  const newSlot: WeaponSlotState = {
    slotIndex: state.player.weapons.length,
    blueprintId: wbp.id,
    powered: false,
    chargeSec: 0,
    effectiveCooldownSec: wbp.cooldownSec,
    storedChargeLevels: 0,
    chainStacks: 0,
    autoFire: false,
    volleySyncGroup: null,
    targetRoomId: null,
    targetPoint: null,
    beamEndPoint: null,
    readyLight: 'off',
    recoilFrame: 0,
  };
  let weapons: WeaponSlotState[];
  let cargoWeaponIds: string[];
  if (state.player.weapons.length < hullBp.weaponSlots) {
    weapons = [...state.player.weapons, newSlot];
    cargoWeaponIds = state.cargoWeaponIds.filter((_, i) => i !== cargoIndex);
  } else {
    const targetIdx = clamp(slotIndex ?? state.player.weapons.length - 1, 0, Math.max(0, state.player.weapons.length - 1));
    const replaced = state.player.weapons[targetIdx];
    if (!replaced) return state;
    weapons = state.player.weapons.map((w, i) => (i === targetIdx ? { ...newSlot, slotIndex: targetIdx } : w));
    cargoWeaponIds = state.cargoWeaponIds.map((id, i) => (i === cargoIndex ? replaced.blueprintId : id));
  }
  const player = reconcileShipDerived({ ...state.player, weapons }, state.hazard, false);
  return setBanner({ ...state, player, cargoWeaponIds }, `MOUNTED ${wbp.displayName.toUpperCase()}`, 1.8);
}

function applyEquipCargoDrone(state: SimState, cargoIndex: number, slotIndex?: number): SimState {
  if (state.enemy && state.enemy.hull > 0) {
    return setBanner(state, 'CLEAR HOSTILE BEFORE SWAPPING DRONES', 2.0);
  }
  const droneId = state.cargoDroneIds[cargoIndex];
  if (!droneId) return state;
  const hullBp = getHullBlueprint(state.player.blueprintId);
  if (hullBp.droneSlots <= 0) return state;
  const dbp = getDroneBlueprint(droneId);
  const newSlot: DroneSlotState = {
    slotIndex: state.player.drones.length,
    blueprintId: dbp.id,
    powered: false,
    deployed: false,
    destroyedCooldownSec: 0,
  };
  let drones: DroneSlotState[];
  let cargoDroneIds: string[];
  if (state.player.drones.length < hullBp.droneSlots) {
    drones = [...state.player.drones, newSlot];
    cargoDroneIds = state.cargoDroneIds.filter((_, i) => i !== cargoIndex);
  } else {
    const targetIdx = clamp(slotIndex ?? state.player.drones.length - 1, 0, Math.max(0, state.player.drones.length - 1));
    const replaced = state.player.drones[targetIdx];
    if (!replaced) return state;
    drones = state.player.drones.map((d, i) => (i === targetIdx ? { ...newSlot, slotIndex: targetIdx } : d));
    cargoDroneIds = state.cargoDroneIds.map((id, i) => (i === cargoIndex ? replaced.blueprintId : id));
  }
  const player = reconcileShipDerived({ ...state.player, drones }, state.hazard, false);
  return setBanner({ ...state, player, cargoDroneIds }, `EQUIPPED ${dbp.displayName.toUpperCase()}`, 1.8);
}

function spawnBoarderInRoom(state: SimState, species: SpeciesId, roomId: number): SimState {
  const bp = getHullBlueprint(state.player.blueprintId);
  const room = bp.rooms.find((r) => r.id === roomId) ?? bp.rooms.find((r) => r.systemId === 'shields') ?? bp.rooms[0]!;
  const used = state.player.crew.filter((c) => c.roomId === room.id).map((c) => c.tileIndex);
  const tileIndex = pickFreeTileInRoom(room, used, false);
  const pt = getTileFootPointPx(state.player.originX, state.player.originY, room, tileIndex);
  const spec = SPECIES_SPECS[species];
  const alloc = allocateUniqueCrewId(state, 'boarder');
  const boarder: CrewEntityState = {
    id: alloc.id,
    callsign: 'RAIDER',
    species,
    owner: 'enemy',
    aboardShip: 'player',
    mindControlledSec: 0,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    roomId: room.id,
    tileIndex,
    pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
    facing: 'w',
    action: 'idle',
    pathWaypoints: [],
    stunSec: 0,
    abilityCooldownSec: 0,
    xp: { piloting: 0, engines: 0, shields: 0, weapons: 0, repair: 0, combat: 0 },
  };
  const player = reconcileShipDerived(
    { ...state.player, crew: [...state.player.crew, boarder] },
    state.hazard,
    false,
  );
  return setBanner(
    { ...state, nextEntityId: alloc.nextEntityId, player },
    `ALERT: ${spec.displayName.toUpperCase()} BOARDER DETECTED`,
    2.8,
  );
}

function mutateRoomHazard(
  state: SimState,
  side: ShipSide,
  roomId: number,
  kind: 'fire' | 'breach',
): SimState {
  const ship = side === 'player' ? state.player : state.enemy;
  if (!ship) return state;
  const rooms = ship.rooms.map((rm) => {
    if (rm.id !== roomId) return rm;
    const targetTile = rm.tiles.find((t) => (kind === 'fire' ? t.fire < 60 : t.breach < 60)) ?? rm.tiles[0];
    if (!targetTile) return rm;
    const tiles = rm.tiles.map((t) =>
      t.tileIndex === targetTile.tileIndex
        ? kind === 'fire'
          ? { ...t, fire: 80 }
          : { ...t, breach: 100 }
        : t,
    );
    return { ...rm, tiles };
  });
  const nextShip = reconcileShipDerived({ ...ship, rooms }, state.hazard, false);
  const updated = side === 'player' ? { ...state, player: nextShip } : { ...state, enemy: nextShip };
  return setBanner(
    updated,
    `${side.toUpperCase()} ROOM ${roomId}: ${kind === 'fire' ? 'FIRE IGNITED' : 'HULL BREACHED'}`,
    2.4,
  );
}

function applyMaxShipDebug(state: SimState): SimState {
  const hullBp = getHullBlueprint(state.player.blueprintId);
  const allocBySys: Partial<Readonly<Record<SystemId, number>>> = {
    shields: 8,
    engines: 8,
    weapons: 6,
    oxygen: 1,
    medbay: 1,
    clone_bay: 1,
    cloaking: 1,
  };
  let systems = state.player.systems.map((s) => {
    const maxL = SYSTEM_PARITY_TABLE[s.id].maxPower;
    return {
      ...s,
      level: maxL,
      damage: 0,
      ionLockSec: 0,
      ionLockedBars: 0,
      reactorPower: SYSTEM_PARITY_TABLE[s.id].isSubsystem ? 0 : (allocBySys[s.id] ?? 0),
    };
  });
  if (!systems.some((s) => s.id === 'cloaking')) {
    const emptyRoom = hullBp.rooms.find((r) => r.id === 6);
    if (emptyRoom) {
      systems = [
        ...systems,
        {
          id: 'cloaking',
          roomId: emptyRoom.id,
          level: 3,
          damage: 0,
          reactorPower: 1,
          batteryPower: 0,
          crewBonusPower: 0,
          ionLockSec: 0,
          ionLockedBars: 0,
          activeTimerSec: 0,
          cooldownTimerSec: 0,
          mannedByCrewId: null,
          hackedTimerSec: 0,
          repairProgress: 0,
        },
      ];
    }
  }
  let weapons = [...state.player.weapons];
  for (const extraId of ['cleaver_beam', 'arc_disruptor_2']) {
    if (weapons.length >= hullBp.weaponSlots) break;
    if (!weapons.some((w) => w.blueprintId === extraId)) {
      const bp = getWeaponBlueprint(extraId);
      weapons.push({
        slotIndex: weapons.length,
        blueprintId: bp.id,
        powered: false,
        chargeSec: bp.cooldownSec,
        effectiveCooldownSec: bp.cooldownSec,
        storedChargeLevels: 0,
        chainStacks: 0,
        autoFire: false,
        volleySyncGroup: null,
        targetRoomId: null,
        targetPoint: null,
        beamEndPoint: null,
        readyLight: 'ready',
        recoilFrame: 0,
      });
    }
  }
  const crew = state.player.crew.map((c) => (isCrewHostileToShip(c, 'player') ? c : { ...c, hp: c.maxHp }));
  const raw: SimState = {
    ...state,
    ordnance: Math.max(state.ordnance, 25),
    fuel: Math.max(state.fuel, 25),
    droneParts: Math.max(state.droneParts, 10),
    player: {
      ...state.player,
      hull: state.player.maxHull,
      reactorTotal: REACTOR_SPEC.maxBars,
      systems,
      weapons,
      crew,
      shieldBubbles: 4,
    },
  };
  return setBanner(
    { ...raw, player: reconcileShipDerived(raw.player, raw.hazard, true) },
    'DEBUG: MAX REACTOR, SYSTEMS & ARSENAL',
    2.4,
  );
}

function exitToMenuScreen(state: SimState, mode: 'title' | 'hangar'): SimState {
  const cleanedPlayer = repositionShipForMode(
    sanitizePlayerAfterCombatEnd(
      { ...state, hazard: 'none' },
      { stripEnemyBoarders: true, clearStasis: true },
    ),
    false,
  );
  return {
    ...state,
    mode,
    isBossEncounter: false,
    paused: true,
    speed: 0,
    hazard: 'none',
    hazardWarningRatio: 0,
    hazardTimerSec: 0,
    hazardIntervalSec: 0,
    hazardFlashSec: 0,
    asbTargetRoomId: null,
    enemy: null,
    store: null,
    activeEvent: null,
    surrenderOffer: null,
    victoryReward: null,
    activeDrones: [],
    hackingState: { player: null, enemy: null },
    cloneQueue: { player: [], enemy: [] },
    clonePowerLossSec: { player: 0, enemy: 0 },
    mindControlBonusByCrewId: {},
    projectiles: [],
    bombs: [],
    beams: [],
    pendingVolleyShots: [],
    effects: [],
    prevScreenShake: { x: 0, y: 0 },
    screenShake: { x: 0, y: 0 },
    screenShakeTimerSec: 0,
    hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
    activeTargetMode: 'none',
    selectedCrewIds: cleanedPlayer.crew[0] ? [cleanedPlayer.crew[0].id] : [],
    selectedWeaponSlot: null,
    player: cleanedPlayer,
    flagship: createInactiveFlagshipState(),
    playtest: { ...state.playtest, visible: false },
  };
}

function applySingleCommand(state: SimState, cmd: Wave1Command, events: SimEvent[]): SimState {
  switch (cmd.type) {
    case 'select_hangar_ship':
      return switchPlayerShip(state, cmd.shipId, true);
    case 'launch_hangar_ship': {
      const launched = createInitialSimState(state.rng.seed, state.difficulty, state.hangarShipId, 'combat', true);
      return setBanner(launched, 'SECTOR 1 BEACON 0 - SYSTEMS NOMINAL. JUMP [J] WHEN READY.', 4.5);
    }
    case 'open_title':
      return exitToMenuScreen(state, 'title');
    case 'open_hangar':
      return exitToMenuScreen(state, 'hangar');
    case 'open_ship_upgrade': {
      if (
        isTerminalScreenMode(state.mode) ||
        state.mode === 'event' ||
        state.mode === 'sector_tree' ||
        state.activeEvent !== null ||
        state.surrenderOffer !== null ||
        state.victoryReward !== null ||
        isPlayerDefeatedState(state)
      ) {
        return state;
      }
      if (state.mode === 'ship_upgrade') {
        return { ...state, mode: hasStoreAtCurrentBeacon(state) ? 'store' : 'combat' };
      }
      return {
        ...state,
        mode: 'ship_upgrade',
        selectedWeaponSlot: null,
        activeTargetMode: 'none',
      };
    }
    case 'upgrade_player_reactor':
      if (state.enemy && state.enemy.hull > 0) {
        return setBanner(state, 'CLEAR HOSTILE BEFORE UPGRADING SHIP', 2.0);
      }
      return applyReactorUpgrade(state);
    case 'upgrade_player_system':
      if (state.enemy && state.enemy.hull > 0) {
        return setBanner(state, 'CLEAR HOSTILE BEFORE UPGRADING SHIP', 2.0);
      }
      return applySystemUpgrade(state, cmd.systemId);
    case 'equip_cargo_weapon':
      return applyEquipCargoWeapon(state, cmd.cargoIndex, cmd.slotIndex);
    case 'equip_cargo_drone':
      return applyEquipCargoDrone(state, cmd.cargoIndex, cmd.slotIndex);
    case 'set_paused':
      if (isTerminalScreenMode(state.mode)) return state;
      return { ...state, paused: cmd.paused, speed: cmd.paused ? 0 : state.activeSpeed };
    case 'set_target_mode':
      return {
        ...state,
        activeTargetMode: state.activeTargetMode === cmd.mode ? 'none' : cmd.mode,
        selectedWeaponSlot: cmd.mode === 'none' ? state.selectedWeaponSlot : null,
      };
    case 'toggle_pause': {
      if (isTerminalScreenMode(state.mode)) return state;
      const paused = !state.paused;
      return { ...state, paused, speed: paused ? 0 : state.activeSpeed };
    }
    case 'set_speed': {
      if (isTerminalScreenMode(state.mode)) return state;
      return { ...state, activeSpeed: cmd.speed, paused: false, speed: cmd.speed };
    }
    case 'adjust_system_power':
      return adjustSystemPower(state, cmd.systemId, cmd.delta);
    case 'activate_battery':
      return activateBackupBattery(state, 'player', events);
    case 'activate_cloak':
      return activateCloakForSide(state, 'player', events);
    case 'activate_teleporter':
      return executeTeleport(state, 'player', cmd.mode, cmd.sourceRoomId, cmd.targetRoomId, events);
    case 'activate_hacking':
      return activateHackingForSide(state, 'player', cmd.targetRoomId, events);
    case 'activate_mind_control':
      return activateMindControlForSide(state, 'player', cmd.targetCrewId, events);
    case 'set_drone_power':
      return setDroneSlotPower(state, 'player', cmd.slotIndex, cmd.powered, events);
    case 'activate_crew_ability':
      return activatePrismLockdown(state, cmd.crewId, events);
    case 'toggle_door': {
      const doors = state.player.doors.map((d) => {
        if (d.id !== cmd.doorId || d.hackLocked || d.stasisLocked) return d;
        return { ...d, open: !d.open, forcedOpenSec: 0 };
      });
      return { ...state, player: { ...state.player, doors } };
    }
    case 'set_all_doors': {
      const bp = getHullBlueprint(state.player.blueprintId);
      const airlockIds = new Set(bp.doors.filter((d) => d.isAirlock).map((d) => d.id));
      const allInteriorAlreadyOpen =
        cmd.open &&
        state.player.doors.filter((d) => !airlockIds.has(d.id)).every((d) => d.open);
      const doors = state.player.doors.map((d) => {
        if (d.hackLocked || d.stasisLocked) return d;
        if (!cmd.open) return { ...d, open: false, forcedOpenSec: 0 };
        if (cmd.includeAirlocks || allInteriorAlreadyOpen || !airlockIds.has(d.id)) {
          return { ...d, open: true, forcedOpenSec: 0 };
        }
        return d;
      });
      const label = !cmd.open
        ? 'ALL BULKHEADS & AIRLOCKS SEALED'
        : cmd.includeAirlocks || allInteriorAlreadyOpen
          ? 'ALL AIRLOCKS & DOORS OPEN - VENTING'
          : 'ALL INTERIOR DOORS OPEN';
      return setBanner({ ...state, player: { ...state.player, doors } }, label, 2.0);
    }
    case 'set_weapon_power':
      return setPlayerWeaponPower(state, cmd.slotIndex, cmd.powered);
    case 'select_weapon': {
      if (cmd.slotIndex === null) return { ...state, selectedWeaponSlot: null };
      const slot = state.player.weapons[cmd.slotIndex];
      if (!slot) return state;
      let next = state;
      if (!slot.powered) {
        next = setPlayerWeaponPower(state, cmd.slotIndex, true);
        if (!next.player.weapons[cmd.slotIndex]?.powered) return next;
      }
      const toggled = next.selectedWeaponSlot === cmd.slotIndex ? null : cmd.slotIndex;
      return { ...next, selectedWeaponSlot: toggled, activeTargetMode: 'none' };
    }
    case 'target_weapon': {
      const slot = state.player.weapons[cmd.slotIndex];
      if (!slot || !slot.powered) return state;
      if (cmd.roomId === null || !state.enemy) {
        const weapons = state.player.weapons.map((w, i) =>
          i === cmd.slotIndex ? { ...w, targetRoomId: null, targetPoint: null, beamEndPoint: null } : w,
        );
        return { ...state, player: { ...state.player, weapons }, selectedWeaponSlot: null };
      }
      const enemyBp = getHullBlueprint(state.enemy.blueprintId);
      const room = enemyBp.rooms.find((r) => r.id === cmd.roomId);
      if (!room) return state;
      const wbp = getWeaponBlueprint(slot.blueprintId);
      let targetPoint = cmd.point ?? getRoomCenterPx(state.enemy.originX, state.enemy.originY, room);
      let beamEndPoint: Point2 | null = null;
      if (wbp.family === 'beam') {
        const sweep = defaultBeamSweep(
          enemyBp,
          state.enemy.originX,
          state.enemy.originY,
          room,
          wbp.beamLengthPx,
          cmd.point,
          cmd.beamEnd,
        );
        targetPoint = sweep.start;
        beamEndPoint = sweep.end;
      }
      const weapons = state.player.weapons.map((w, i) =>
        i === cmd.slotIndex ? { ...w, targetRoomId: room.id, targetPoint, beamEndPoint } : w,
      );
      return {
        ...state,
        player: { ...state.player, weapons },
        selectedWeaponSlot: null,
      };
    }
    case 'toggle_weapon_autofire': {
      const weapons = state.player.weapons.map((w, i) =>
        i === cmd.slotIndex ? { ...w, autoFire: !w.autoFire } : w,
      );
      return { ...state, player: { ...state.player, weapons } };
    }
    case 'toggle_global_autofire':
      return setBanner(
        { ...state, globalAutoFire: !state.globalAutoFire },
        !state.globalAutoFire ? 'GLOBAL AUTO-FIRE ENABLED' : 'GLOBAL AUTO-FIRE OFF',
        1.6,
      );
    case 'toggle_weapon_volley_sync': {
      const weapons = state.player.weapons.map((w, i) =>
        i === cmd.slotIndex ? { ...w, volleySyncGroup: cmd.group } : w,
      );
      return { ...state, player: { ...state.player, weapons } };
    }
    case 'cycle_weapon_volley_sync': {
      const slot = state.player.weapons[cmd.slotIndex];
      if (!slot) return state;
      const nextGroup = slot.volleySyncGroup === null ? 1 : null;
      const weapons = state.player.weapons.map((w, i) =>
        i === cmd.slotIndex ? { ...w, volleySyncGroup: nextGroup } : w,
      );
      return setBanner(
        { ...state, player: { ...state.player, weapons } },
        nextGroup ? `SLOT ${cmd.slotIndex + 1} LINKED TO VOLLEY SYNC [V1]` : `SLOT ${cmd.slotIndex + 1} UNLINKED`,
        1.8,
      );
    }
    case 'select_crew':
      return { ...state, selectedCrewIds: [...cmd.crewIds], selectedWeaponSlot: null };
    case 'order_boarder_move': {
      if (!state.enemy) return state;
      const ids = cmd.crewIds.length > 0 ? cmd.crewIds : state.selectedCrewIds;
      if (ids.length === 0) return state;
      const enemy = issueCrewMove(
        state.enemy,
        ids,
        cmd.targetRoomId,
        'player',
        isHackLatched(state.hackingState.player),
      );
      return { ...state, enemy };
    }
    case 'order_crew_move': {
      const ids = cmd.crewIds.length > 0 ? cmd.crewIds : state.selectedCrewIds;
      if (ids.length === 0) return state;
      const idSet = new Set(ids);
      const prevById = new Map(state.player.crew.map((c) => [c.id, c]));
      const player = issueCrewMove(state.player, ids, cmd.targetRoomId, 'player', false);
      let eligibleCrossRoom = 0;
      let assignedAny = false;
      for (const member of player.crew) {
        if (!idSet.has(member.id) || member.hp <= 0 || member.owner !== 'player' || member.mindControlledSec > 0) {
          continue;
        }
        const prev = prevById.get(member.id);
        if (prev && member !== prev) {
          assignedAny = true;
        } else if (member.roomId !== cmd.targetRoomId) {
          eligibleCrossRoom += 1;
        }
      }
      if (!assignedAny && eligibleCrossRoom > 0) {
        return setBanner({ ...state, player }, 'PATH BLOCKED - DOORS LOCKED', 2.0);
      }
      return { ...state, player };
    }
    case 'save_battle_stations': {
      const bp = getHullBlueprint(state.player.blueprintId);
      const tilePx = DISPLAY_CONTRACT.deckTilePx;
      const usedByRoom = new Map<number, number[]>();
      const bindings: BattleStationBinding[] = state.player.crew
        .filter((c) => c.hp > 0 && c.owner === 'player')
        .map((c) => {
          const lastWp = c.pathWaypoints.length > 0 ? c.pathWaypoints[c.pathWaypoints.length - 1] : undefined;
          const destRoom = lastWp
            ? findRoomAtPoint(bp, state.player.originX, state.player.originY, lastWp.x, lastWp.y - 6, tilePx)
            : null;
          const stationRoom = destRoom ?? bp.rooms.find((r) => r.id === c.roomId) ?? bp.rooms[0]!;
          const maxTiles = stationRoom.cols * stationRoom.rows;
          const taken = usedByRoom.get(stationRoom.id) ?? [];
          let tileIndex =
            destRoom && lastWp
              ? resolveTileIndexInRoom(state.player.originX, state.player.originY, stationRoom, lastWp.x, lastWp.y - 6)
              : c.tileIndex;
          if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= maxTiles || taken.includes(tileIndex)) {
            tileIndex = pickFreeTileInRoom(stationRoom, taken, true);
          }
          taken.push(tileIndex);
          usedByRoom.set(stationRoom.id, taken);
          return { crewId: c.id, roomId: stationRoom.id, tileIndex };
        });
      let next: SimState = {
        ...state,
        battleStations: { ...state.battleStations, bindings },
      };
      next = withEffect(next, 'text', next.player.originX + 120, next.player.originY + 12, 'STATIONS SAVED', '#63e26b', 1.3);
      return setBanner(next, 'BATTLE STATIONS SAVED [R TO RECALL]', 2.0);
    }
    case 'recall_battle_stations': {
      let player = state.player;
      const bp = getHullBlueprint(player.blueprintId);
      let movedCount = 0;
      let blockedCount = 0;
      const crew = player.crew.map((member) => {
        if (member.hp <= 0 || member.owner !== 'player' || member.mindControlledSec > 0) return member;
        const binding = state.battleStations.bindings.find((b) => b.crewId === member.id);
        if (!binding) return member;
        const targetRoom = bp.rooms.find((r) => r.id === binding.roomId);
        if (!targetRoom) return member;
        const safeTileIndex = clamp(binding.tileIndex, 0, targetRoom.cols * targetRoom.rows - 1);
        const waypoints = buildCrewWaypoints(
          bp,
          player.doors,
          player.originX,
          player.originY,
          member.roomId,
          binding.roomId,
          safeTileIndex,
          false,
          false,
          true,
        );
        if (waypoints.length === 0) {
          if (member.roomId !== binding.roomId) blockedCount += 1;
          return member;
        }
        movedCount += 1;
        const curRoom = bp.rooms.find((r) => r.id === member.roomId);
        const safeCurrentTile = curRoom ? clamp(member.tileIndex, 0, curRoom.cols * curRoom.rows - 1) : 0;
        return {
          ...member,
          tileIndex: member.roomId === binding.roomId ? safeTileIndex : safeCurrentTile,
          pathWaypoints: waypoints,
          action: 'walking' as CrewActionState,
        };
      });
      player = { ...player, crew };
      let next: SimState = { ...state, player };
      if (movedCount === 0 && blockedCount > 0) {
        return setBanner(next, 'RECALL BLOCKED - DOORS LOCKED', 2.0);
      }
      next = withEffect(next, 'text', player.originX + 120, player.originY + 12, 'ALL HANDS RECALL', '#49c6f2', 1.3);
      return setBanner(next, 'CREW RECALLED TO BATTLE STATIONS', 2.0);
    }
    case 'claim_victory_reward': {
      const reward = state.victoryReward;
      if (!reward) return state;
      // Safely beam back any living player boarders from a neutralized enemy hull
      const playerBp = getHullBlueprint(state.player.blueprintId);
      const tlpSys = findSystem(state.player, 'teleporter');
      const homeRoom = playerBp.rooms.find((r) => r.id === tlpSys?.roomId) ?? playerBp.rooms[0]!;
      const used = state.player.crew.filter((c) => c.roomId === homeRoom.id).map((c) => c.tileIndex);
      const returnedBoarders: CrewEntityState[] =
        (reward.reason === 'crew_eliminated' ||
          reward.reason === 'flagship_phase_cleared' ||
          reward.reason === 'surrender_accepted') &&
        state.enemy
          ? state.enemy.crew
              .filter((c) => c.owner === 'player' && c.hp > 0)
              .map((c) => {
                const tileIndex = pickFreeTileInRoom(homeRoom, used, false);
                used.push(tileIndex);
                const pt = getTileFootPointPx(state.player.originX, state.player.originY, homeRoom, tileIndex);
                return {
                  ...c,
                  aboardShip: 'player' as ShipSide,
                  roomId: homeRoom.id,
                  tileIndex,
                  pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
                  pathWaypoints: [],
                  action: 'idle' as CrewActionState,
                };
              })
          : [];
      const cloneSysClaim = findSystem(state.player, 'clone_bay');
      const clonePowered = isCloneBayPowered(cloneSysClaim);
      const cloneCap = cloneSysClaim ? getOperationalCap(cloneSysClaim) : 0;
      const cloneRoomClaim =
        (cloneSysClaim ? playerBp.rooms.find((r) => r.id === cloneSysClaim.roomId) : undefined) ?? homeRoom;
      const usedClone = [...state.player.crew, ...returnedBoarders]
        .filter((c) => c.roomId === cloneRoomClaim.id)
        .map((c) => c.tileIndex);
      const boardersLostOnHullBreakup: CrewEntityState[] =
        reward.reason === 'hull_destroyed' && state.enemy
          ? state.enemy.crew.filter((c) => c.owner === 'player' && c.hp > 0)
          : [];
      const livingOnShipAfterReturn = [...state.player.crew, ...returnedBoarders].filter(
        (c) => c.owner === 'player' && c.hp > 0,
      ).length;
      const hasPendingClones = state.cloneQueue.player.length > 0 || boardersLostOnHullBreakup.length > 0;
      // Offline Clone Bays (unpowered, ionized, hacked, or damaged with living crew aboard) must NEVER
      // instantly revive crew on victory claim; queue lost boarders and stay on the post-combat ship so
      // normal cloning timers and the 3s DNA-loss grace window run honestly.
      const preserveOfflineCloneQueue = Boolean(
        !clonePowered &&
          hasPendingClones &&
          cloneSysClaim &&
          cloneSysClaim.level > 0 &&
          (cloneCap > 0 || livingOnShipAfterReturn > 0),
      );
      const clonedFromHullBreakup: CrewEntityState[] =
        clonePowered && boardersLostOnHullBreakup.length > 0
          ? boardersLostOnHullBreakup.map((c) => {
              const tileIndex = pickFreeTileInRoom(cloneRoomClaim, usedClone, false);
              usedClone.push(tileIndex);
              const pt = getTileFootPointPx(state.player.originX, state.player.originY, cloneRoomClaim, tileIndex);
              const baseMaxHp = SPECIES_SPECS[c.species].maxHp;
              events.push({ tick: state.tick, kind: 'clone_revived', detail: `player:${c.id}` });
              return {
                ...c,
                aboardShip: 'player' as ShipSide,
                roomId: cloneRoomClaim.id,
                tileIndex,
                hp: baseMaxHp,
                maxHp: baseMaxHp,
                mindControlledSec: 0,
                stunSec: 0,
                abilityCooldownSec: 0,
                pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
                pathWaypoints: [],
                action: 'idle' as CrewActionState,
                xp: decayCrewXpForClone(c.xp),
              };
            })
          : [];
      const revivedOnVictory: CrewEntityState[] = clonePowered
        ? state.cloneQueue.player.map((entry) => {
            const tileIndex = pickFreeTileInRoom(cloneRoomClaim, usedClone, false);
            usedClone.push(tileIndex);
            const pt = getTileFootPointPx(state.player.originX, state.player.originY, cloneRoomClaim, tileIndex);
            events.push({ tick: state.tick, kind: 'clone_revived', detail: `player:${entry.crew.id}` });
            return {
              ...entry.crew,
              aboardShip: 'player' as ShipSide,
              roomId: cloneRoomClaim.id,
              tileIndex,
              hp: entry.crew.maxHp,
              pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
              pathWaypoints: [],
              action: 'idle' as CrewActionState,
            };
          })
        : [];
      const queuedFromHullBreakup: CloneQueueEntry[] =
        preserveOfflineCloneQueue && cloneSysClaim && boardersLostOnHullBreakup.length > 0
          ? boardersLostOnHullBreakup.map((c) => {
              const entry = buildCloneQueueEntry(c, cloneSysClaim, 0);
              events.push({
                tick: state.tick,
                kind: 'clone_queued',
                detail: `player:${c.id}:${entry.durationSec}s`,
              });
              return entry;
            })
          : [];
      const nextPlayerCloneQueue: readonly CloneQueueEntry[] = preserveOfflineCloneQueue
        ? [...state.cloneQueue.player, ...queuedFromHullBreakup]
        : [];
      const nextPlayerClonePowerLossSec = preserveOfflineCloneQueue ? state.clonePowerLossSec.player : 0;
      if (!clonePowered && !preserveOfflineCloneQueue) {
        for (const lostEntry of state.cloneQueue.player) {
          events.push({ tick: state.tick, kind: 'clone_dna_lost', detail: `player:${lostEntry.crew.id}` });
        }
      }
      const extraCrewLost =
        clonePowered || preserveOfflineCloneQueue
          ? 0
          : boardersLostOnHullBreakup.length + state.cloneQueue.player.length;
      const bonusesMut: Record<string, MindControlBonus> = { ...state.mindControlBonusByCrewId };
      const clearedPlayerCrew = state.player.crew.map((c) =>
        c.mindControlledSec > 0 ? restoreExpiredMindControl(c, bonusesMut) : c,
      );
      const clearedReturnedBoarders = returnedBoarders.map((c) =>
        c.mindControlledSec > 0 ? restoreExpiredMindControl(c, bonusesMut) : c,
      );
      const clearedPlayerRooms = state.player.rooms.map((r) =>
        r.hackingDroneAttached ? { ...r, hackingDroneAttached: false } : r,
      );
      const clearedPlayerDoors = state.player.doors.map((d) =>
        d.hackLocked ? { ...d, hackLocked: false } : d,
      );
      const clearedPlayerSystems = state.player.systems.map((s) =>
        s.hackedTimerSec > 0 ? { ...s, hackedTimerSec: 0 } : s,
      );
      const player = reconcileShipDerived(
        {
          ...state.player,
          rooms: clearedPlayerRooms,
          doors: clearedPlayerDoors,
          systems: clearedPlayerSystems,
          crew: [...clearedPlayerCrew, ...clearedReturnedBoarders, ...clonedFromHullBreakup, ...revivedOnVictory],
        },
        state.hazard,
        false,
      );
      const nextScrap = state.scrap + reward.scrap;
      const nextFuel = state.fuel + reward.fuel;
      const countsAsKill =
        reward.reason === 'hull_destroyed' ||
        reward.reason === 'crew_eliminated' ||
        reward.reason === 'surrender_accepted';
      const nextRunStats: RunStatsState = {
        ...state.runStats,
        scrapCollected: state.runStats.scrapCollected + Math.max(0, reward.scrap),
        shipsDefeated: state.runStats.shipsDefeated + (countsAsKill ? 1 : 0),
        crewLost: state.runStats.crewLost + extraCrewLost,
      };
      const survivingPlayerCrew = player.crew.filter((c) => c.owner === 'player' && c.hp > 0);
      if (survivingPlayerCrew.length === 0 && nextPlayerCloneQueue.length === 0 && !state.playtest.godMode) {
        events.push({ tick: state.tick, kind: 'defeat', detail: 'crew' });
        return setBanner(
          {
            ...state,
            isBossEncounter: false,
            player: repositionShipForMode(player, false),
            mode: 'defeat',
            paused: true,
            speed: 0,
            victoryReward: null,
            enemy: null,
            activeDrones: [],
            hackingState: { player: null, enemy: null },
            cloneQueue: { player: [], enemy: [] },
            clonePowerLossSec: { player: 0, enemy: 0 },
            mindControlBonusByCrewId: {},
            activeTargetMode: 'none',
            selectedCrewIds: [],
            selectedWeaponSlot: null,
            projectiles: [],
            bombs: [],
            beams: [],
            pendingVolleyShots: [],
            flagship: clearTransientFlagshipCombatState(state.flagship),
            runStats: { ...nextRunStats, defeatReason: 'crew' },
          },
          'ALL CREW LOST — SHIP ADRIFT',
          4.0,
        );
      }
      const afterBase: SimState = {
        ...state,
        isBossEncounter: false,
        player: repositionShipForMode(player, false),
        scrap: nextScrap,
        fuel: nextFuel,
        ordnance: state.ordnance + reward.ordnance,
        droneParts: state.droneParts + reward.droneParts,
        runStats: nextRunStats,
        victoryReward: null,
        enemy: null,
        activeDrones: [],
        hackingState: { player: null, enemy: null },
        cloneQueue: { player: nextPlayerCloneQueue, enemy: [] },
        clonePowerLossSec: { player: nextPlayerClonePowerLossSec, enemy: 0 },
        mindControlBonusByCrewId: {},
        activeTargetMode: 'none',
        selectedCrewIds:
          state.selectedCrewIds.filter((id) => survivingPlayerCrew.some((c) => c.id === id)).length > 0
            ? state.selectedCrewIds.filter((id) => survivingPlayerCrew.some((c) => c.id === id))
            : survivingPlayerCrew[0]
              ? [survivingPlayerCrew[0].id]
              : [],
        mode: preserveOfflineCloneQueue ? 'combat' : 'sector_map',
        sectorMap: syncSectorPursuitPreview(
          state.sectorMap,
          isOutOfFuelForPursuit({ ...state, scrap: nextScrap, fuel: nextFuel }),
        ),
        projectiles: [],
        bombs: [],
        beams: [],
        pendingVolleyShots: [],
        flagship: clearTransientFlagshipCombatState(state.flagship),
      };
      const withBonus = grantItemToPlayer(afterBase, {
        weaponId: reward.grantWeaponId,
        droneId: reward.grantDroneId,
        augmentId: reward.grantAugmentId,
        crewSpecies: reward.grantCrewSpecies,
        crewCallsign: reward.grantCrewCallsign,
      });
      const bonusSuffix = withBonus.notes.length > 0 ? ` // ${withBonus.notes.join(' ')}` : '';
      const bannerText = preserveOfflineCloneQueue
        ? `CLONE BAY OFFLINE - POWER TO SAVE ${nextPlayerCloneQueue[0]!.crew.callsign.toUpperCase()}!`
        : reward.scrap === 0 && reward.fuel > 0
          ? `COLLECTED +${reward.fuel} FUEL - SELECT NEXT BEACON`
          : `COLLECTED +${reward.scrap} SCRAP${bonusSuffix}`;
      return setBanner(withBonus.state, bannerText, 3.2);
    }
    case 'select_event_choice': {
      const ev = state.activeEvent;
      if (!ev || ev.resolvedText !== null) return state;
      const resolved = ev.choices[cmd.choiceIndex];
      if (!resolved || !resolved.eligible) return state;
      const spec = getEventSpec(ev.eventId);
      const chSpec = spec.choices[cmd.choiceIndex];
      if (!chSpec) return state;
      const outcome = chSpec.outcome;
      let cur = state;
      const summaryParts: string[] = [];

      const rw: EventRewardGrant | undefined = outcome.reward;
      if (rw) {
        if (rw.scrapTier && rw.scrapTier !== 'none') {
          const rolled = computeScaledScrap(rw.scrapTier, cur.sectorIndex, cur.difficulty, cur.rng);
          cur = {
            ...cur,
            rng: rolled.rng,
            scrap: cur.scrap + rolled.scrap,
            runStats: { ...cur.runStats, scrapCollected: cur.runStats.scrapCollected + rolled.scrap },
          };
          summaryParts.push(`+${rolled.scrap} SCRAP`);
        }
        if (rw.scrapDelta && rw.scrapDelta !== 0) {
          cur = {
            ...cur,
            scrap: Math.max(0, cur.scrap + rw.scrapDelta),
            runStats:
              rw.scrapDelta > 0
                ? { ...cur.runStats, scrapCollected: cur.runStats.scrapCollected + rw.scrapDelta }
                : cur.runStats,
          };
          summaryParts.push(`${rw.scrapDelta > 0 ? '+' : ''}${rw.scrapDelta} SCRAP`);
        }
        if (rw.fuelDelta && rw.fuelDelta !== 0) {
          cur = { ...cur, fuel: Math.max(0, cur.fuel + rw.fuelDelta) };
          summaryParts.push(`${rw.fuelDelta > 0 ? '+' : ''}${rw.fuelDelta} FUEL`);
        }
        if (rw.ordnanceDelta && rw.ordnanceDelta !== 0) {
          cur = { ...cur, ordnance: Math.max(0, cur.ordnance + rw.ordnanceDelta) };
          summaryParts.push(`${rw.ordnanceDelta > 0 ? '+' : ''}${rw.ordnanceDelta} ORD`);
        }
        if (rw.dronePartsDelta && rw.dronePartsDelta !== 0) {
          cur = { ...cur, droneParts: Math.max(0, cur.droneParts + rw.dronePartsDelta) };
          summaryParts.push(`${rw.dronePartsDelta > 0 ? '+' : ''}${rw.dronePartsDelta} DRN`);
        }
        if (rw.hullDelta && rw.hullDelta !== 0) {
          const minHull = cur.playtest.godMode ? 1 : 0;
          const nextHull = clamp(cur.player.hull + rw.hullDelta, minHull, cur.player.maxHull);
          const diff = nextHull - cur.player.hull;
          cur = { ...cur, player: { ...cur.player, hull: nextHull } };
          if (diff !== 0) summaryParts.push(`${diff > 0 ? '+' : ''}${diff} HULL`);
        }
        const gear = grantItemToPlayer(cur, {
          weaponId: rw.grantWeaponId,
          droneId: rw.grantDroneId,
          augmentId: rw.grantAugmentId,
          crewSpecies: rw.grantCrewSpecies,
        });
        cur = gear.state;
        summaryParts.push(...gear.notes);
        if (rw.markQuest) {
          const q = markForwardQuestBeacon(cur);
          cur = q.state;
          if (q.marked) summaryParts.push('QUEST MARKED');
        }
        if (rw.delayPursuitJumps && rw.delayPursuitJumps > 0) {
          cur = delayFleetPursuit(cur, rw.delayPursuitJumps);
          summaryParts.push(`PURSUIT -${rw.delayPursuitJumps}`);
        }
      }

      events.push({ tick: cur.tick, kind: 'event_choice', detail: `${ev.eventId}:${chSpec.id}` });
      return {
        ...cur,
        activeEvent: {
          ...ev,
          resolvedText: outcome.resultText,
          rewardSummary: summaryParts.length > 0 ? summaryParts.join('  |  ') : null,
          pendingCombat: outcome.combat ?? null,
          pendingStore: Boolean(outcome.openStore),
          pendingSectorTree: Boolean(outcome.openSectorTree),
          pendingVictoryPreview: Boolean(outcome.triggerVictoryPreview),
        },
      };
    }
    case 'continue_event': {
      const ev = state.activeEvent;
      if (!ev || ev.resolvedText === null) return state;
      const cleared: SimState = { ...state, activeEvent: null };
      if (cleared.player.hull <= 0 && !cleared.playtest.godMode) {
        return finalizeRunDefeat(cleared, 'hull', events);
      }
      if (ev.pendingVictoryPreview) {
        return finalizeRunVictory(cleared, events, 'citadel_event');
      }
      if (ev.pendingSectorTree) {
        return { ...cleared, mode: 'sector_tree', paused: true, speed: 0 };
      }
      if (ev.pendingStore) {
        return openStoreForBeacon(cleared, cleared.sectorMap.currentBeaconId, cleared.hazard, false);
      }
      if (ev.pendingCombat) {
        const nextEncounter = cleared.encounterIndex + 1;
        const hazard = ev.pendingCombat.hazardOverride ?? cleared.hazard;
        return spawnBattle(
          { ...cleared, encounterIndex: nextEncounter },
          ev.pendingCombat.hullId,
          cleared.sectorIndex,
          hazard,
          false,
          {
            isSlaver: ev.pendingCombat.isSlaver,
            enemyStartShieldPenalty: ev.pendingCombat.enemyStartShieldPenalty,
            enemyStartHullPenalty: ev.pendingCombat.enemyStartHullPenalty,
          },
        );
      }
      return setBanner(
        { ...cleared, mode: cleared.enemy ? 'combat' : 'sector_map' },
        cleared.enemy ? 'RETURNING TO BRIDGE' : 'EVENT COMPLETE — SELECT NEXT BEACON',
        2.4,
      );
    }
    case 'respond_surrender': {
      const offer = state.surrenderOffer;
      if (!offer) return state;
      if (cmd.choice === 'refuse') {
        events.push({ tick: state.tick, kind: 'surrender_refused', detail: offer.enemyName });
        return setBanner(
          { ...state, surrenderOffer: null, paused: false, speed: state.activeSpeed },
          'SURRENDER REJECTED — CONTINUE FIRE!',
          2.2,
        );
      }
      const chooseRansom = offer.isSlaver && cmd.choice === 'ransom';
      const reward: VictoryRewardModal = {
        enemyName: offer.enemyName,
        reason: 'surrender_accepted',
        scrap: chooseRansom ? offer.ransomScrap : offer.scrap,
        fuel: offer.fuel,
        ordnance: chooseRansom ? offer.ordnance : offer.isSlaver ? 0 : offer.ordnance,
        droneParts: chooseRansom ? 0 : offer.droneParts,
        bonusNote:
          offer.isSlaver && !chooseRansom && offer.captiveSpecies
            ? `CAPTIVE FREED: ${offer.captiveCallsign?.toUpperCase()} (${SPECIES_SPECS[offer.captiveSpecies].displayName.toUpperCase()})`
            : offer.bonusWeaponId
              ? `SURRENDER GEAR: ${getWeaponBlueprint(offer.bonusWeaponId).displayName.toUpperCase()}`
              : offer.bonusDroneId
                ? `SURRENDER DRONE: ${getDroneBlueprint(offer.bonusDroneId).displayName.toUpperCase()}`
                : offer.bonusAugmentId
                  ? `SURRENDER AUG: ${getAugmentSpec(offer.bonusAugmentId).displayName.toUpperCase()}`
                  : 'CEASEFIRE ACCEPTED',
        grantWeaponId: offer.isSlaver ? null : offer.bonusWeaponId,
        grantDroneId: offer.isSlaver ? null : offer.bonusDroneId,
        grantAugmentId: offer.isSlaver ? null : offer.bonusAugmentId,
        grantCrewSpecies: offer.isSlaver && !chooseRansom ? offer.captiveSpecies : null,
        grantCrewCallsign: offer.isSlaver && !chooseRansom ? offer.captiveCallsign : null,
      };
      events.push({ tick: state.tick, kind: 'surrender_accepted', detail: `${offer.enemyName}:${cmd.choice}` });
      return applySingleCommand(
        {
          ...state,
          surrenderOffer: null,
          victoryReward: reward,
        },
        { type: 'claim_victory_reward' },
        events,
      );
    }
    case 'open_sector_tree': {
      if (
        isTerminalScreenMode(state.mode) ||
        state.mode === 'event' ||
        state.activeEvent !== null ||
        state.surrenderOffer !== null ||
        state.victoryReward !== null ||
        isPlayerDefeatedState(state)
      ) {
        return state;
      }
      if (state.sectorIndex >= SECTOR_ECONOMY_SPEC.totalSectors - 1) {
        const curBeacon = state.sectorMap.nodes.find((n) => n.id === state.sectorMap.currentBeaconId);
        if (curBeacon?.isExit && canPlayerOpenJumpMap(state)) {
          return resolveSector8ExitInteraction(state, curBeacon.id, 'sector_map', false);
        }
        return setBanner(
          { ...state, mode: 'sector_map', paused: true, speed: 0 },
          `PURSUE SOVEREIGN DREADNOUGHT PHASE ${state.flagship.phase} ON THE CITADEL MAP!`,
          3.2,
        );
      }
      return { ...state, mode: 'sector_tree', paused: true, speed: 0 };
    }
    case 'select_next_sector': {
      if (
        isTerminalScreenMode(state.mode) ||
        state.mode === 'event' ||
        state.activeEvent !== null ||
        state.surrenderOffer !== null ||
        isPlayerDefeatedState(state)
      ) {
        return state;
      }
      if (hasOfflineCloneQueueBlockingJump(state)) {
        return setBanner(state, 'CLONE BAY OFFLINE - POWER BAY TO REVIVE CREW!', 2.4);
      }
      const curNode = state.sectorTree.nodes.find((n) => n.id === state.sectorTree.currentNodeId);
      const nextNode = state.sectorTree.nodes.find((n) => n.id === cmd.nodeId);
      if (!curNode || !nextNode) return state;
      if (!curNode.nextIds.includes(nextNode.id)) return state;
      events.push({ tick: state.tick, kind: 'sector_advance', detail: `${nextNode.col + 1}:${nextNode.displayName}` });
      return enterSectorNode(state, nextNode, 0);
    }
    case 'set_store_page':
      return { ...state, storePage: cmd.page };
    case 'open_sector_map': {
      if (
        isTerminalScreenMode(state.mode) ||
        state.mode === 'event' ||
        state.activeEvent !== null ||
        state.surrenderOffer !== null ||
        isPlayerDefeatedState(state)
      ) {
        return state;
      }
      if (state.mode === 'sector_map') {
        return { ...state, mode: hasStoreAtCurrentBeacon(state) ? 'store' : 'combat' };
      }
      if (state.victoryReward) {
        return applySingleCommand(state, { type: 'claim_victory_reward' }, events);
      }
      if (!canPlayerOpenJumpMap(state)) {
        if (hasOfflineCloneQueueBlockingJump(state)) {
          return setBanner(state, 'CLONE BAY OFFLINE - POWER BAY TO REVIVE CREW!', 2.4);
        }
        const pct = Math.round((state.warpChargeSec / Math.max(1, state.warpChargeRequiredSec)) * 100);
        return setBanner(state, `JUMP DRIVE CHARGING (${pct}%) - MAN HELM & ENGINES`, 2.0);
      }
      return {
        ...state,
        mode: 'sector_map',
        selectedWeaponSlot: null,
        sectorMap: syncSectorPursuitPreview(state.sectorMap, isOutOfFuelForPursuit(state)),
      };
    }
    case 'close_overlay_screen': {
      if (state.playtest.visible) {
        return { ...state, playtest: { ...state.playtest, visible: false } };
      }
      if (isTerminalScreenMode(state.mode) || state.mode === 'event') {
        return state;
      }
      if (state.mode === 'sector_map' || state.mode === 'ship_upgrade') {
        return { ...state, mode: hasStoreAtCurrentBeacon(state) ? 'store' : 'combat' };
      }
      if (state.mode === 'sector_tree') {
        return { ...state, mode: 'sector_map' };
      }
      if (state.mode === 'store') {
        return {
          ...state,
          mode: 'sector_map',
          sectorMap: syncSectorPursuitPreview(state.sectorMap, isOutOfFuelForPursuit(state)),
        };
      }
      return { ...state, selectedWeaponSlot: null, activeTargetMode: 'none' };
    }
    case 'hover_beacon': {
      if (state.sectorMap.hoveredBeaconId === cmd.beaconId) return state;
      const nextMap: SectorMapState = { ...state.sectorMap, hoveredBeaconId: cmd.beaconId };
      return {
        ...state,
        sectorMap: syncSectorPursuitPreview(nextMap, isOutOfFuelForPursuit(state)),
      };
    }
    case 'jump_to_beacon':
      if (
        isTerminalScreenMode(state.mode) ||
        state.mode === 'event' ||
        state.activeEvent !== null ||
        state.surrenderOffer !== null ||
        isPlayerDefeatedState(state)
      ) {
        return state;
      }
      return applyJumpToBeacon(state, cmd.beaconId);
    case 'wait_distress_fuel':
      if (
        isTerminalScreenMode(state.mode) ||
        state.mode === 'event' ||
        state.activeEvent !== null ||
        state.surrenderOffer !== null ||
        isPlayerDefeatedState(state)
      ) {
        return state;
      }
      return applyEmergencyDistressWait(state);
    case 'buy_store_item':
      if (isTerminalScreenMode(state.mode) || state.mode === 'event' || state.activeEvent !== null) {
        return state;
      }
      return applyStorePurchase(state, cmd.item);
    case 'debug_switch_ship':
      return switchPlayerShip(state, cmd.shipId, state.mode !== 'hangar' ? true : false);
    case 'debug_grant_all_systems':
      return applyGrantAllSystems(state);
    case 'debug_spawn_species':
      return spawnPlayerSpecies(state, cmd.species, cmd.roomId);
    case 'debug_trigger_lockdown': {
      let cur = state;
      let prism =
        cur.player.crew.find((c) => c.owner === 'player' && c.species === 'prism' && c.hp > 0) ??
        cur.enemy?.crew.find((c) => c.owner === 'player' && c.species === 'prism' && c.hp > 0);
      if (!prism) {
        cur = spawnPlayerSpecies(cur, 'prism');
        prism = cur.player.crew.find((c) => c.owner === 'player' && c.species === 'prism' && c.hp > 0);
      }
      if (!prism) return cur;
      const resetCd = (s: ShipRenderSnapshot): ShipRenderSnapshot => ({
        ...s,
        crew: s.crew.map((c) => (c.id === prism!.id ? { ...c, abilityCooldownSec: 0, stunSec: 0 } : c)),
      });
      cur = {
        ...cur,
        selectedCrewIds: [prism.id],
        player: resetCd(cur.player),
        enemy: cur.enemy ? resetCd(cur.enemy) : null,
      };
      return activatePrismLockdown(cur, prism.id, events);
    }
    case 'debug_trigger_cloak_test': {
      let cur = state;
      let ship: ShipRenderSnapshot = { ...cur.player, reactorTotal: Math.max(cur.player.reactorTotal, 14) };
      ship = ensureSystemInstalled(ship, 'cloaking', 2, 2);
      ship = {
        ...ship,
        systems: ship.systems.map((s) =>
          s.id === 'cloaking' ? { ...s, activeTimerSec: 0, cooldownTimerSec: 0, ionLockSec: 0 } : s,
        ),
      };
      cur = { ...cur, player: reconcileShipDerived(ship, cur.hazard, false) };
      cur = activateCloakForSide(cur, 'player', events);
      const planeX = cur.player.boundary.hullHitPlaneX;
      const cy = cur.player.boundary.shieldEllipse.cy;
      const targetX = cur.player.originX + 120;
      const volley: ProjectileEntityState[] = [
        {
          id: cur.nextEntityId,
          sourceSide: 'enemy',
          targetSide: 'player',
          family: 'laser',
          spriteSlotId: 'proj_laser_bolt',
          cosmeticOnly: false,
          pos: { prevX: planeX + 26, prevY: cy - 26, x: planeX + 26, y: cy - 26 },
          vx: -175,
          vy: 14,
          targetRoomId: 0,
          targetPoint: { x: targetX, y: cy - 12 },
          shieldPierce: 0,
          hullDamage: 1,
          systemDamage: 1,
          ionDamage: 0,
          crewDamageHp: 15,
          fireChancePct: 0,
          breachChancePct: 0,
          stunChancePct: 0,
          stunSec: 0,
          emptyRoomDoubleHull: false,
          interceptable: false,
          crossedHitPlane: false,
          dodged: false,
        },
        {
          id: cur.nextEntityId + 1,
          sourceSide: 'enemy',
          targetSide: 'player',
          family: 'missile',
          spriteSlotId: 'proj_missile',
          cosmeticOnly: false,
          pos: { prevX: planeX + 40, prevY: cy + 2, x: planeX + 40, y: cy + 2 },
          vx: -165,
          vy: 0,
          targetRoomId: 1,
          targetPoint: { x: targetX, y: cy + 2 },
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
        },
        {
          id: cur.nextEntityId + 2,
          sourceSide: 'enemy',
          targetSide: 'player',
          family: 'laser',
          spriteSlotId: 'proj_heavy_bolt',
          cosmeticOnly: false,
          pos: { prevX: planeX + 18, prevY: cy + 28, x: planeX + 18, y: cy + 28 },
          vx: -180,
          vy: -12,
          targetRoomId: 2,
          targetPoint: { x: targetX, y: cy + 14 },
          shieldPierce: 0,
          hullDamage: 2,
          systemDamage: 2,
          ionDamage: 0,
          crewDamageHp: 30,
          fireChancePct: 0,
          breachChancePct: 0,
          stunChancePct: 0,
          stunSec: 0,
          emptyRoomDoubleHull: false,
          interceptable: false,
          crossedHitPlane: false,
          dodged: false,
        },
      ];
      cur = withEffect(cur, 'miss', planeX - 18, cy - 30, 'MISS', '#e6edf5', 1.4, { vy: -4 });
      return setBanner(
        {
          ...cur,
          nextEntityId: cur.nextEntityId + 3,
          projectiles: [...cur.projectiles, ...volley],
        },
        `DEBUG: CLOAK +60% MID-VOLLEY [${cur.player.dodgePct}% EVD]`,
        2.6,
      );
    }
    case 'debug_trigger_hack_test': {
      let cur = state;
      if (!cur.enemy) {
        cur = spawnBattle(cur, CORSAIR_RAIDER_BLUEPRINT.id, cur.sectorIndex, cur.hazard);
      }
      const enemy = cur.enemy!;
      const enemyBp = getHullBlueprint(enemy.blueprintId);
      const targetRoom =
        (cmd.targetRoomId !== undefined ? enemyBp.rooms.find((r) => r.id === cmd.targetRoomId) : undefined) ??
        enemyBp.rooms.find((r) => r.systemId === 'shields') ??
        enemyBp.rooms[0]!;
      let ship: ShipRenderSnapshot = { ...cur.player, reactorTotal: Math.max(cur.player.reactorTotal, 14) };
      ship = ensureSystemInstalled(ship, 'hacking', 2, 2);
      ship = {
        ...ship,
        systems: ship.systems.map((s) =>
          s.id === 'hacking' ? { ...s, activeTimerSec: 0, cooldownTimerSec: 0, ionLockSec: 0 } : s,
        ),
      };
      const center = getRoomCenterPx(enemy.originX, enemy.originY, targetRoom);
      const latched: HackingLinkState = {
        phase: 'latched',
        targetRoomId: targetRoom.id,
        targetSystemId: enemy.systems.find((s) => s.roomId === targetRoom.id)?.id ?? null,
        pos: { prevX: center.x, prevY: center.y - 8, x: center.x, y: center.y - 8 },
        targetPoint: { x: center.x, y: center.y - 8 },
        vx: 0,
        vy: 0,
        pulseAccumSec: 0,
      };
      cur = {
        ...cur,
        player: reconcileShipDerived(ship, cur.hazard, false),
        enemy: syncDoorLocksForShip(enemy, latched),
        hackingState: { ...cur.hackingState, player: latched },
      };
      return recomputeRoomVisibility(activateHackingForSide(cur, 'player', targetRoom.id, events));
    }
    case 'debug_trigger_teleporter_test': {
      let cur = state;
      if (!cur.enemy) {
        cur = spawnBattle(cur, CORSAIR_RAIDER_BLUEPRINT.id, cur.sectorIndex, cur.hazard);
      }
      let ship: ShipRenderSnapshot = { ...cur.player, reactorTotal: Math.max(cur.player.reactorTotal, 14) };
      ship = ensureSystemInstalled(ship, 'teleporter', 2, 2);
      ship = {
        ...ship,
        systems: ship.systems.map((s) =>
          s.id === 'teleporter' ? { ...s, cooldownTimerSec: 0, ionLockSec: 0 } : s,
        ),
      };
      const tlp = findSystem(ship, 'teleporter')!;
      const pBp = getHullBlueprint(ship.blueprintId);
      const tlpRoom = pBp.rooms.find((r) => r.id === tlp.roomId) ?? pBp.rooms[0]!;
      const alreadyInside = ship.crew.filter((c) => c.owner === 'player' && c.hp > 0 && c.roomId === tlpRoom.id);
      if (alreadyInside.length < 2) {
        const candidates = [...ship.crew]
          .filter((c) => c.owner === 'player' && c.hp > 0 && c.roomId !== tlpRoom.id)
          .sort((a, b) => (a.species === 'chitin' ? -1 : b.species === 'chitin' ? 1 : 0))
          .slice(0, 2 - alreadyInside.length);
        const moveSet = new Set(candidates.map((c) => c.id));
        const used = alreadyInside.map((c) => c.tileIndex);
        ship = {
          ...ship,
          crew: ship.crew.map((c) => {
            if (!moveSet.has(c.id)) return c;
            const ti = pickFreeTileInRoom(tlpRoom, used, false);
            used.push(ti);
            const pt = getTileFootPointPx(ship.originX, ship.originY, tlpRoom, ti);
            return { ...c, roomId: tlpRoom.id, tileIndex: ti, pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y }, pathWaypoints: [] };
          }),
        };
      }
      const enemyBp = getHullBlueprint(cur.enemy!.blueprintId);
      const destRoom = enemyBp.rooms.find((r) => r.systemId === 'weapons') ?? enemyBp.rooms[0]!;
      cur = { ...cur, player: reconcileShipDerived(ship, cur.hazard, false) };
      return executeTeleport(cur, 'player', 'send', tlpRoom.id, destRoom.id, events);
    }
    case 'debug_trigger_drone_test': {
      let cur = state;
      if (!cur.enemy) {
        cur = spawnBattle(cur, CORSAIR_RAIDER_BLUEPRINT.id, cur.sectorIndex, cur.hazard);
      }
      let ship: ShipRenderSnapshot = { ...cur.player, reactorTotal: Math.max(cur.player.reactorTotal, 18) };
      ship = ensureSystemInstalled(ship, 'drones', 6, 6);
      const loadout = ['combat_1', 'beam_1', 'defense_1'];
      const drones: DroneSlotState[] = loadout.map((id, slotIndex) => ({
        slotIndex,
        blueprintId: id,
        powered: false,
        deployed: false,
        destroyedCooldownSec: 0,
      }));
      cur = {
        ...cur,
        droneParts: Math.max(cur.droneParts, 15),
        activeDrones: cur.activeDrones.filter((d) => d.owner !== 'player'),
        player: reconcileShipDerived({ ...ship, drones }, cur.hazard, false),
      };
      for (let i = 0; i < drones.length; i += 1) {
        cur = setDroneSlotPower(cur, 'player', i, true, events);
      }
      return setBanner(cur, 'DEBUG: ORBITAL DRONE WING DEPLOYED', 2.4);
    }
    case 'debug_trigger_mind_control_test': {
      let cur = state;
      if (!cur.enemy) return cur;
      let ship: ShipRenderSnapshot = { ...cur.player, reactorTotal: Math.max(cur.player.reactorTotal, 14) };
      ship = ensureSystemInstalled(ship, 'mind_control', 2, 2);
      const hasTelepath = ship.crew.some(
        (c) => c.hp > 0 && c.owner === 'player' && SPECIES_SPECS[c.species].telepathicCrewSense,
      );
      if (!hasTelepath) {
        ship = ensureSystemInstalled(ship, 'sensors', 2, 0);
      }
      ship = {
        ...ship,
        systems: ship.systems.map((s) =>
          s.id === 'mind_control' ? { ...s, activeTimerSec: 0, cooldownTimerSec: 0, ionLockSec: 0 } : s,
        ),
      };
      cur = recomputeRoomVisibility({ ...cur, player: reconcileShipDerived(ship, cur.hazard, false) });
      const victim = cur.enemy!.crew.find(
        (c) => c.hp > 0 && c.owner === 'enemy' && c.mindControlledSec <= 0 && !SPECIES_SPECS[c.species].mindControlImmune,
      );
      if (!victim) return setBanner(cur, 'NO ELIGIBLE MIND CONTROL TARGET', 1.8);
      return activateMindControlForSide(cur, 'player', victim.id, events);
    }
    case 'debug_trigger_battery_test': {
      let ship = ensureSystemInstalled(state.player, 'backup_battery', 2, 0);
      ship = {
        ...ship,
        systems: ship.systems.map((s) =>
          s.id === 'backup_battery' ? { ...s, activeTimerSec: 0, cooldownTimerSec: 0, ionLockSec: 0 } : s,
        ),
      };
      return activateBackupBattery({ ...state, player: reconcileShipDerived(ship, state.hazard, false) }, 'player', events);
    }
    case 'debug_grant_drone': {
      const dbp = getDroneBlueprint(cmd.droneId);
      const drones = [...state.player.drones];
      if (drones.length < 3) {
        drones.push({ slotIndex: drones.length, blueprintId: dbp.id, powered: false, deployed: false, destroyedCooldownSec: 0 });
      } else {
        drones[2] = { slotIndex: 2, blueprintId: dbp.id, powered: false, deployed: false, destroyedCooldownSec: 0 };
      }
      return {
        ...state,
        activeDrones: state.activeDrones.filter((d) => !(d.owner === 'player' && d.slotIndex === Math.min(2, drones.length - 1))),
        player: reconcileShipDerived({ ...state.player, drones }, state.hazard, false),
      };
    }
    case 'debug_spawn_asteroid': {
      const targetSide = cmd.targetSide ?? 'player';
      const defender = targetSide === 'player' ? state.player : state.enemy;
      if (!defender) return state;
      const e = defender.boundary.shieldEllipse;
      const startX = targetSide === 'player' ? e.cx + e.rx + 42 : e.cx - e.rx - 42;
      const startY = e.cy - 18;
      const rock: ProjectileEntityState = {
        id: state.nextEntityId,
        sourceSide: oppositeSide(targetSide),
        targetSide,
        family: 'flak_burst',
        spriteSlotId: 'proj_asteroid',
        cosmeticOnly: false,
        pos: { prevX: startX, prevY: startY, x: startX, y: startY },
        vx: targetSide === 'player' ? -130 : 130,
        vy: 10,
        targetRoomId: defender.rooms[0]?.id ?? 0,
        targetPoint: { x: e.cx, y: e.cy },
        shieldPierce: HAZARD_TIMING_SPECS.asteroids.shieldPierce,
        hullDamage: HAZARD_TIMING_SPECS.asteroids.hullDamage,
        systemDamage: 1,
        ionDamage: 0,
        crewDamageHp: 15,
        fireChancePct: 0,
        breachChancePct: HAZARD_TIMING_SPECS.asteroids.breachChancePct,
        stunChancePct: 0,
        stunSec: 0,
        emptyRoomDoubleHull: false,
        interceptable: true,
        crossedHitPlane: false,
        dodged: false,
      };
      return {
        ...state,
        nextEntityId: state.nextEntityId + 1,
        projectiles: [...state.projectiles, rock],
      };
    }
    case 'debug_trigger_hazard': {
      let cur: SimState = state;
      if (cur.mode !== 'combat' || !cur.enemy || cur.enemy.hull <= 0) {
        cur = spawnBattle(cur, CORSAIR_RAIDER_BLUEPRINT.id, cur.sectorIndex, cmd.hazard, false, {
          primedHazard: cmd.primed ?? true,
        });
      } else {
        const cyc = initHazardCycle(cmd.hazard, cur.rng, cur.player, cmd.primed ?? true);
        cur = recomputeRoomVisibility({
          ...cur,
          rng: cyc.rng,
          hazard: cmd.hazard,
          hazardTimerSec: cyc.timerSec,
          hazardIntervalSec: cyc.intervalSec,
          hazardWarningRatio: cyc.warningRatio,
          asbTargetRoomId: cyc.asbTargetRoomId,
          hazardFlashSec: 0,
          activeEvent: null,
          surrenderOffer: null,
          mode: 'combat',
          paused: false,
          speed: cur.activeSpeed,
          player: reconcileShipDerived(cur.player, cmd.hazard, false),
          enemy: reconcileShipDerived(cur.enemy, cmd.hazard, false),
        });
      }
      if (cmd.hazard === 'asteroids' && (cmd.primed ?? true)) {
        cur = spawnHazardAsteroidProjectile(cur, 'player');
        if (cur.enemy) cur = spawnHazardAsteroidProjectile(cur, 'enemy');
      }
      return setBanner(cur, `HAZARD ACTIVE: ${cmd.hazard.replace(/_/g, ' ').toUpperCase()}`, 3.0);
    }
    case 'debug_open_blue_event': {
      return openEventModal(state, cmd.eventId ?? BLUE_OPTION_SHOWCASE_EVENT_ID);
    }
    case 'debug_grant_scanner': {
      const has = state.installedAugmentIds.includes(LONG_RANGE_SCANNER_ID);
      if (has && cmd.toggle) {
        return setBanner(
          { ...state, installedAugmentIds: state.installedAugmentIds.filter((id) => id !== LONG_RANGE_SCANNER_ID) },
          'DEBUG: LONG-RANGE SCANNER REMOVED',
          2.0,
        );
      }
      if (has) return setBanner(state, 'LONG-RANGE SCANNER ALREADY ACTIVE', 2.0);
      return setBanner(
        { ...state, installedAugmentIds: [...state.installedAugmentIds, LONG_RANGE_SCANNER_ID] },
        'GRANTED: LONG-RANGE SCANNER (ADJACENT INTEL ON)',
        2.6,
      );
    }
    case 'debug_advance_sector': {
      const targetCol =
        cmd.targetSectorIndex !== undefined
          ? clamp(Math.trunc(cmd.targetSectorIndex), 0, SECTOR_ECONOMY_SPEC.totalSectors - 1)
          : (state.sectorIndex + 1) % SECTOR_ECONOMY_SPEC.totalSectors;
      const curNode = state.sectorTree.nodes.find((n) => n.id === state.sectorTree.currentNodeId);
      const linked = curNode
        ? state.sectorTree.nodes.find((n) => curNode.nextIds.includes(n.id) && n.col === targetCol)
        : undefined;
      const targetNode =
        linked ?? state.sectorTree.nodes.find((n) => n.col === targetCol) ?? state.sectorTree.nodes[0]!;
      return enterSectorNode(state, targetNode, 0);
    }
    case 'debug_trigger_surrender': {
      let cur = state;
      if (!cur.enemy || cur.enemy.hull <= 0) {
        cur = spawnBattle(cur, CORSAIR_RAIDER_BLUEPRINT.id, cur.sectorIndex, cur.hazard, false, {
          isSlaver: cmd.isSlaver ?? true,
        });
      }
      const gen = generateSurrenderOffer(
        cur.enemy!.displayName,
        cur.sectorIndex,
        cur.difficulty,
        cmd.isSlaver ?? cur.enemyIsSlaver,
        cur.rng,
      );
      return {
        ...cur,
        rng: gen.rng,
        mode: 'combat',
        paused: true,
        speed: 0,
        surrenderOffered: true,
        surrenderOffer: gen.offer,
      };
    }
    case 'debug_add_cargo': {
      return {
        ...state,
        cargoWeaponIds: cmd.weaponId ? [...state.cargoWeaponIds, cmd.weaponId] : state.cargoWeaponIds,
        cargoDroneIds: cmd.droneId ? [...state.cargoDroneIds, cmd.droneId] : state.cargoDroneIds,
      };
    }
    case 'debug_max_ship':
      return applyMaxShipDebug(state);
    case 'debug_instant_charge': {
      const weapons = state.player.weapons.map((w) =>
        w.powered ? { ...w, chargeSec: w.effectiveCooldownSec, readyLight: 'ready' as WeaponReadyLightState } : w,
      );
      return setBanner(
        { ...state, player: { ...state.player, weapons } },
        'DEBUG: ALL POWERED WEAPONS CHARGED',
        1.8,
      );
    }
    case 'debug_jump_next_battle': {
      const nextEncounter = state.encounterIndex + 1;
      const bp = pickEnemyBlueprintForEncounter(nextEncounter, state.sectorIndex);
      return spawnBattle({ ...state, encounterIndex: nextEncounter }, bp.id, state.sectorIndex, 'none');
    }
    case 'debug_jump_store': {
      return openStoreForBeacon(state, `debug_store_${state.tick}`, 'none');
    }
    case 'debug_warp_sector8_citadel': {
      const sec8Index = SECTOR_ECONOMY_SPEC.totalSectors - 1;
      const sec8Node = state.sectorTree.nodes.find((n) => n.col === sec8Index) ?? state.sectorTree.nodes[state.sectorTree.nodes.length - 1]!;
      return enterSectorNode(state, sec8Node, 0);
    }
    case 'debug_trigger_boss_surge': {
      const targetPhase: 2 | 3 =
        cmd.phase ??
        (state.enemy && getFlagshipPhaseFromBlueprintId(state.enemy.blueprintId) === 3 ? 3 : 2);
      const alreadyInPhase =
        state.mode === 'combat' &&
        state.enemy !== null &&
        state.enemy.hull > 0 &&
        getFlagshipPhaseFromBlueprintId(state.enemy.blueprintId) === targetPhase;
      const base = alreadyInPhase ? state : spawnFlagshipPhase(state, targetPhase, { preserveCrew: false }, events);
      return triggerFlagshipSurgeNow(base, cmd.surgeKind, events);
    }
    case 'debug_kill_all_boss_crew': {
      const base =
        state.enemy && isFlagshipBlueprintId(state.enemy.blueprintId)
          ? state
          : spawnFlagshipPhase(state, 1, { preserveCrew: false }, events);
      if (!base.enemy) return base;
      const strippedEnemy = reconcileShipDerived(
        { ...base.enemy, crew: base.enemy.crew.filter((c) => c.owner === 'player') },
        base.hazard,
        false,
      );
      const strippedPlayer = reconcileShipDerived(
        { ...base.player, crew: base.player.crew.filter((c) => c.owner === 'player') },
        base.hazard,
        false,
      );
      return syncFlagshipAiFallback(
        {
          ...base,
          player: strippedPlayer,
          enemy: strippedEnemy,
          cloneQueue: { ...base.cloneQueue, enemy: [] },
        },
        events,
      );
    }
    case 'debug_instant_victory': {
      return finalizeRunVictory(state, events, 'debug_instant_victory');
    }
    case 'restart_run':
      return createInitialSimState(
        cmd.seed ?? state.rng.seed,
        state.difficulty,
        cmd.shipId ?? state.hangarShipId,
        cmd.startMode ?? 'combat',
        cmd.peaceful ?? false,
      );
    case 'debug': {
      const action = cmd.action;
      switch (action.type) {
        case 'toggle_drawer':
          return { ...state, playtest: { ...state.playtest, visible: !state.playtest.visible } };
        case 'toggle_flag':
          return {
            ...state,
            playtest: { ...state.playtest, [action.flag]: !state.playtest[action.flag] },
          };
        case 'grant_scrap':
          return setBanner(
            { ...state, scrap: Math.max(0, state.scrap + action.amount) },
            `DEBUG: +${action.amount} SCRAP`,
            1.8,
          );
        case 'grant_resources':
          return {
            ...state,
            fuel: Math.max(0, state.fuel + (action.fuel ?? 0)),
            ordnance: Math.max(0, state.ordnance + (action.ordnance ?? 0)),
            droneParts: Math.max(0, state.droneParts + (action.droneParts ?? 0)),
          };
        case 'set_hull': {
          if (action.side === 'player') {
            return { ...state, player: { ...state.player, hull: clamp(action.value, 0, state.player.maxHull) } };
          }
          if (!state.enemy) return state;
          return { ...state, enemy: { ...state.enemy, hull: clamp(action.value, 0, state.enemy.maxHull) } };
        }
        case 'spawn_enemy':
          return spawnBattle(state, action.hullId, action.sectorIndex, state.hazard);
        case 'jump_flagship_phase':
          return spawnFlagshipPhase(state, action.phase, { preserveCrew: false }, events);
        case 'set_hazard': {
          const cyc = initHazardCycle(action.hazard, state.rng, state.player, false);
          return recomputeRoomVisibility({
            ...state,
            rng: cyc.rng,
            hazard: action.hazard,
            hazardTimerSec: cyc.timerSec,
            hazardIntervalSec: cyc.intervalSec,
            hazardWarningRatio: cyc.warningRatio,
            asbTargetRoomId: cyc.asbTargetRoomId,
            player: reconcileShipDerived(state.player, action.hazard, false),
            enemy: state.enemy ? reconcileShipDerived(state.enemy, action.hazard, false) : null,
          });
        }
        case 'spawn_boarder':
          return spawnBoarderInRoom(state, action.species, action.roomId);
        case 'ignite_room':
          return mutateRoomHazard(state, action.side, action.roomId, 'fire');
        case 'breach_room':
          return mutateRoomHazard(state, action.side, action.roomId, 'breach');
        case 'grant_weapon': {
          const hullBp = getHullBlueprint(state.player.blueprintId);
          if (state.player.weapons.length >= hullBp.weaponSlots) return state;
          const wbp = getWeaponBlueprint(action.weaponId);
          const slot: WeaponSlotState = {
            slotIndex: state.player.weapons.length,
            blueprintId: wbp.id,
            powered: false,
            chargeSec: 0,
            effectiveCooldownSec: wbp.cooldownSec,
            storedChargeLevels: 0,
            chainStacks: 0,
            autoFire: false,
            volleySyncGroup: null,
            targetRoomId: null,
            targetPoint: null,
            beamEndPoint: null,
            readyLight: 'off',
            recoilFrame: 0,
          };
          const player = reconcileShipDerived(
            { ...state.player, weapons: [...state.player.weapons, slot] },
            state.hazard,
            false,
          );
          return { ...state, player };
        }
        case 'add_crew':
          return spawnPlayerSpecies(state, action.species);
        case 'step_ticks': {
          let cur = state;
          const count = clamp(Math.trunc(action.count), 0, 600);
          for (let i = 0; i < count; i += 1) {
            cur = advanceOneTick(cur, events);
          }
          return cur;
        }
        case 'reset_seed':
          return createInitialSimState(action.seed, state.difficulty);
        default:
          return state;
      }
    }
    default:
      return state;
  }
}

function awardStationXp(ship: ShipRenderSnapshot, systemId: SystemId, skill: CrewSkillId, amount: number): ShipRenderSnapshot {
  const sys = findSystem(ship, systemId);
  if (!sys?.mannedByCrewId) return ship;
  const crew = ship.crew.map((c) => (c.id === sys.mannedByCrewId ? addCrewXp(c, skill, amount) : c));
  return { ...ship, crew };
}

function isHackingPoweredAndLatched(state: SimState, hackerSide: ShipSide): HackingLinkState | null {
  const link = state.hackingState[hackerSide];
  if (!isHackLatched(link)) return null;
  const hackerShip = hackerSide === 'player' ? state.player : state.enemy;
  if (!hackerShip) return null;
  const hck = findSystem(hackerShip, 'hacking');
  if (!hck || getEffectiveSystemPower(hck) <= 0 || hck.hackedTimerSec > 0) return null;
  return link;
}

function tickShipSystemsAndShields(
  ship: ShipRenderSnapshot,
  hazard: HazardKind,
): ShipRenderSnapshot {
  let nextShip = ship;
  const systems = ship.systems.map((sys) => {
    const ionLockSec = Math.max(0, sys.ionLockSec - DT);
    const ionLockedBars = ionLockSec <= 0 ? 0 : sys.ionLockedBars;
    const hackedTimerSec = Math.max(0, sys.hackedTimerSec - DT);
    let activeTimerSec = sys.activeTimerSec;
    let cooldownTimerSec = sys.cooldownTimerSec;
    if (activeTimerSec > 0) {
      activeTimerSec = Math.max(0, activeTimerSec - DT);
      if (activeTimerSec <= 0) {
        if (sys.id === 'cloaking') {
          cooldownTimerSec = ACTIVE_SYSTEM_TIMINGS.cloaking.cooldownSec;
        } else if (sys.id === 'hacking') {
          cooldownTimerSec = ACTIVE_SYSTEM_TIMINGS.hacking.cooldownSec;
        } else if (sys.id === 'mind_control') {
          cooldownTimerSec = ACTIVE_SYSTEM_TIMINGS.mindControl.cooldownSec;
        } else if (sys.id === 'backup_battery') {
          cooldownTimerSec = ACTIVE_SYSTEM_TIMINGS.backupBattery.cooldownSec;
        }
      }
    } else if (cooldownTimerSec > 0) {
      cooldownTimerSec = Math.max(0, cooldownTimerSec - DT);
    }
    let damage = sys.damage;
    let repairProgress = sys.repairProgress;
    // Automated AI fallback (when 100% of Sovereign Dreadnought crew are killed): slow auto-repair
    // of damaged, unbreached, uncontested systems at 0.45x baseline crew repair rate.
    if (ship.aiFallbackActive && FLAGSHIP_SPEC.aiAutoRepairWhenCrewZero.enabled && damage > 0) {
      const room = ship.rooms.find((r) => r.id === sys.roomId);
      const breached =
        FLAGSHIP_SPEC.aiAutoRepairWhenCrewZero.cannotRepairBreachedRooms &&
        Boolean(room?.tiles.some((t) => t.breach > 0));
      const contested = ship.crew.some((c) => c.hp > 0 && c.roomId === sys.roomId && isCrewHostileToShip(c, ship.side));
      if (!breached && !contested) {
        const aiRate = BASELINE_CREW_REPAIR_RATE_PER_SEC * FLAGSHIP_SPEC.aiAutoRepairWhenCrewZero.repairRateMultiplier;
        repairProgress = Math.max(0, repairProgress) + aiRate * DT;
        if (repairProgress >= 1 - EPS) {
          repairProgress = 0;
          damage = Math.max(0, damage - 1);
        }
      }
    }
    return { ...sys, damage, repairProgress, ionLockSec, ionLockedBars, hackedTimerSec, activeTimerSec, cooldownTimerSec };
  });
  const drones = ship.drones.map((d) =>
    d.destroyedCooldownSec > 0 ? { ...d, destroyedCooldownSec: Math.max(0, d.destroyedCooldownSec - DT) } : d,
  );
  nextShip = { ...nextShip, systems, drones };

  // Shield recharge (suppressed while Shields is actively hacked)
  const shdSys = findSystem(nextShip, 'shields');
  const shieldsHacked = Boolean(shdSys && shdSys.hackedTimerSec > 0);
  if (!shieldsHacked && nextShip.shieldBubbles < nextShip.maxShieldBubbles) {
    const targetBubble = clamp(nextShip.shieldBubbles + 1, 1, ACTIVE_SYSTEM_TIMINGS.shields.maxPlayerBubbles);
    const baseSec = ACTIVE_SYSTEM_TIMINGS.shields.rechargeSecByTargetBubble[targetBubble] ?? 2.0;
    const mult = getShieldRechargeMultiplier(nextShip);
    const ratio = nextShip.shieldRechargeRatio + (DT * mult) / baseSec;
    if (ratio >= 1 - EPS) {
      nextShip = {
        ...nextShip,
        shieldBubbles: nextShip.shieldBubbles + 1,
        shieldRechargeRatio: 0,
      };
      nextShip = awardStationXp(nextShip, 'shields', 'shields', 1);
    } else {
      nextShip = { ...nextShip, shieldRechargeRatio: ratio };
    }
  }

  return reconcileShipDerived(nextShip, hazard, false);
}

function tickAtmosphereAndFires(
  ship: ShipRenderSnapshot,
  meta: ShipRuntimeMeta,
  incomingHack: HackingLinkState | null,
  initialRng: SimRngState,
  godMode: boolean = false,
): { readonly ship: ShipRenderSnapshot; readonly meta: ShipRuntimeMeta; readonly rng: SimRngState } {
  const bp = getHullBlueprint(ship.blueprintId);
  let rng = initialRng;
  const o2Sys = findSystem(ship, 'oxygen');
  const o2Hacked = Boolean(o2Sys && o2Sys.hackedTimerSec > 0);
  const o2Level = o2Sys && !o2Hacked ? clamp(getEffectiveSystemPower(o2Sys), 0, 3) : 0;
  const o2Refill = o2Hacked ? -6.0 : (ATMOSPHERE_SPEC.refillPctPerSecByO2Level[o2Level] ?? 0);

  // Tick door forced-open cooldowns
  const doors = ship.doors.map((d) =>
    d.forcedOpenSec > 0 ? { ...d, forcedOpenSec: Math.max(0, d.forcedOpenSec - DT) } : d,
  );

  // Per-room O2 delta & Prism stasis room-lock countdown
  const o2Values = new Map<number, number>();
  for (const room of ship.rooms) {
    let deltaPerSec = o2Refill - ATMOSPHERE_SPEC.passiveDrainPctPerSec;
    for (const doorBp of bp.doors) {
      if (!doorBp.isAirlock) continue;
      if (doorBp.roomA !== room.id && doorBp.roomB !== room.id) continue;
      const ds = doors.find((d) => d.id === doorBp.id);
      if (ds?.open) {
        deltaPerSec -= ATMOSPHERE_SPEC.airlockVentPctPerSec;
      }
    }
    for (const tile of room.tiles) {
      if (tile.breach > 0) deltaPerSec -= ATMOSPHERE_SPEC.breachDrainPctPerSec;
      if (tile.fire > 0) deltaPerSec -= ATMOSPHERE_SPEC.fireO2DrainPctPerSecPerTile;
    }
    const ferricCount = ship.crew.filter((c) => c.hp > 0 && c.roomId === room.id && c.species === 'ferric').length;
    deltaPerSec -= ferricCount * ATMOSPHERE_SPEC.ferricPassiveDrainPctPerSec;
    o2Values.set(room.id, clamp(room.oxygenPct + deltaPerSec * DT, 0, 100));
  }

  // Open interior door pressure equalization
  const equalized = new Map<number, number>(o2Values);
  const eqFactor = Math.min(0.45, ATMOSPHERE_SPEC.equalizationRatePerOpenDoor * DT);
  for (const doorBp of bp.doors) {
    if (doorBp.isAirlock || doorBp.roomA < 0 || doorBp.roomB < 0) continue;
    const ds = doors.find((d) => d.id === doorBp.id);
    if (!ds || (!ds.open && ds.forcedOpenSec <= 0)) continue;
    const oa = o2Values.get(doorBp.roomA) ?? 100;
    const ob = o2Values.get(doorBp.roomB) ?? 100;
    const shift = (ob - oa) * eqFactor;
    equalized.set(doorBp.roomA, clamp((equalized.get(doorBp.roomA) ?? oa) + shift, 0, 100));
    equalized.set(doorBp.roomB, clamp((equalized.get(doorBp.roomB) ?? ob) - shift, 0, 100));
  }

  // Fire extinguish in low oxygen & system burn damage
  const fireDamageAccum: Record<number, number> = { ...meta.fireDamageAccumByRoom };
  const systems = [...ship.systems];
  let hull = ship.hull;

  let rooms = ship.rooms.map((rm) => {
    const oxygenPct = equalized.get(rm.id) ?? rm.oxygenPct;
    const stasisLockSec = rm.stasisLockSec > 0 ? Math.max(0, rm.stasisLockSec - DT) : 0;
    const tiles = rm.tiles.map((t) => {
      if (t.fire <= 0) return t;
      if (oxygenPct < ATMOSPHERE_SPEC.fireExtinguishO2Pct) {
        return { ...t, fire: Math.max(0, t.fire - 36 * DT) };
      }
      return { ...t, fire: Math.min(100, t.fire + 2.5 * DT) };
    });

    const burningTiles = tiles.filter((t) => t.fire > 0).length;
    if (burningTiles > 0) {
      const sysIdx = systems.findIndex((s) => s.roomId === rm.id);
      if (sysIdx >= 0) {
        const sys = systems[sysIdx]!;
        if (sys.damage < sys.level) {
          const nextAcc = (fireDamageAccum[rm.id] ?? 0) + ATMOSPHERE_SPEC.fireSystemDamageHpPerSec * DT;
          if (nextAcc >= 1) {
            fireDamageAccum[rm.id] = nextAcc - 1;
            const nextDmg = Math.min(sys.level, sys.damage + 1);
            systems[sysIdx] = { ...sys, damage: nextDmg, repairProgress: 0 };
            if (nextDmg === sys.level) {
              hull = Math.max(godMode ? 1 : 0, hull - 1);
            }
          } else {
            fireDamageAccum[rm.id] = nextAcc;
          }
        }
      }
    }
    return { ...rm, oxygenPct, stasisLockSec, tiles };
  });

  // Periodic fire spread check
  let fireSpreadTimerSec = meta.fireSpreadTimerSec - DT;
  if (fireSpreadTimerSec <= 0) {
    fireSpreadTimerSec = ATMOSPHERE_SPEC.fireSpreadCheckSec;
    const nextRooms = rooms.map((r) => ({ ...r, tiles: r.tiles.map((t) => ({ ...t })) }));
    for (const rm of rooms) {
      if (rm.oxygenPct < 20) continue;
      if (!rm.tiles.some((t) => t.fire >= 55)) continue;
      const spread = rollPercent(rng, 25);
      rng = spread.rng;
      if (!spread.hit) continue;
      const targetRm = nextRooms.find((r) => r.id === rm.id);
      const dryTile = targetRm?.tiles.find((t) => t.fire <= 0 && t.breach <= 0);
      if (dryTile) {
        dryTile.fire = 35;
      }
    }
    rooms = nextRooms;
  }

  const syncedShip = syncDoorLocksForShip({ ...ship, hull, doors, rooms, systems }, incomingHack);
  return {
    ship: syncedShip,
    meta: { ...meta, fireSpreadTimerSec, fireDamageAccumByRoom: fireDamageAccum },
    rng,
  };
}

function tickCrewForSide(
  state: SimState,
  shipSide: ShipSide,
  godModeProtect: boolean,
  events: SimEvent[],
): SimState {
  const ship = shipSide === 'player' ? state.player : state.enemy;
  if (!ship) return state;
  const bp = getHullBlueprint(ship.blueprintId);
  const tilePx = DISPLAY_CONTRACT.deckTilePx;
  const hackingByOppositeActive = isHackingPoweredAndLatched(state, oppositeSide(shipSide)) !== null;
  const doors = ship.doors.map((d) => ({ ...d }));
  const rooms = ship.rooms.map((r) => ({ ...r, tiles: r.tiles.map((t) => ({ ...t })) }));
  const systems = ship.systems.map((s) => ({ ...s }));
  const mcBonuses: Record<string, MindControlBonus> = { ...state.mindControlBonusByCrewId };
  const dronesMut = state.activeDrones.map((d) => ({ ...d }));
  const crew = ship.crew.map((c) => ({
    ...c,
    pos: { prevX: c.pos.x, prevY: c.pos.y, x: c.pos.x, y: c.pos.y },
    pathWaypoints: [...c.pathWaypoints],
  }));

  const medSys = systems.find((s) => s.id === 'medbay');
  const medHacked = Boolean(medSys && medSys.hackedTimerSec > 0);
  const medPwr = medSys ? clamp(getEffectiveSystemPower(medSys), 0, 3) : 0;
  const medHeal = ACTIVE_SYSTEM_TIMINGS.medbay.healHpPerSecByLevel[medPwr] ?? 0;

  // 1. Movement & door passage / bashing
  for (let i = 0; i < crew.length; i += 1) {
    let member = crew[i]!;
    if (member.hp <= 0) continue;
    const spec = SPECIES_SPECS[member.species];
    if (member.abilityCooldownSec > 0) {
      member.abilityCooldownSec = Math.max(0, member.abilityCooldownSec - DT);
    }
    if (member.mindControlledSec > 0) {
      const nextMc = Math.max(0, member.mindControlledSec - DT);
      if (nextMc <= 0) {
        const restored = restoreExpiredMindControl(member, mcBonuses);
        member = { ...restored, pos: member.pos, pathWaypoints: [] };
        crew[i] = member;
      } else {
        member.mindControlledSec = nextMc;
      }
    }
    if (member.stunSec > 0) {
      member.stunSec = Math.max(0, member.stunSec - DT);
      member.action = 'stunned';
      continue;
    }

    const effOwner = getEffectiveCrewOwner(member);
    const hostileToShip = isCrewHostileToShip(member, ship.side);
    const canBypassHack = hostileToShip && hackingByOppositeActive && member.owner === oppositeSide(ship.side);
    const speciesMeleeMult = getCrewCombatDamageMult(member.species);
    const mcDmgMult = member.mindControlledSec > 0 ? (mcBonuses[member.id]?.damageMult ?? 1) : 1;
    const hasOpponentCrew = crew.some((other) => other.hp > 0 && other.roomId === member.roomId && areCrewHostile(member, other));
    const hasOpponentDrone = dronesMut.some(
      (d) => d.kind === 'interior' && d.aboardShip === ship.side && d.roomId === member.roomId && d.hp > 0 && d.owner !== effOwner,
    );
    const hasOpponentInRoom = hasOpponentCrew || hasOpponentDrone;

    // Boarder AI (and mind-controlled crew): seek target system room if idle and uncontested
    const autoSeekHostile =
      hostileToShip &&
      (member.owner === 'enemy' || member.mindControlledSec > 0) &&
      member.pathWaypoints.length === 0 &&
      !hasOpponentInRoom;
    if (autoSeekHostile) {
      const curSys = systems.find((s) => s.roomId === member.roomId && s.damage < s.level);
      if (!curSys) {
        const targetSys =
          systems.find((s) => s.id === 'weapons' && s.damage < s.level) ??
          systems.find((s) => s.id === 'shields' && s.damage < s.level) ??
          systems.find((s) => s.damage < s.level);
        if (targetSys && targetSys.roomId !== member.roomId) {
          const targetRoom = bp.rooms.find((r) => r.id === targetSys.roomId);
          if (targetRoom) {
            const pts = buildCrewWaypoints(
              bp,
              doors,
              ship.originX,
              ship.originY,
              member.roomId,
              targetRoom.id,
              0,
              true,
              canBypassHack,
            );
            if (pts.length > 0) {
              member.pathWaypoints = [...pts];
            }
          }
        }
      }
    }

    if (member.pathWaypoints.length > 0 && !(hostileToShip && hasOpponentInRoom && (member.owner === 'enemy' || member.mindControlledSec > 0))) {
      const target = member.pathWaypoints[0]!;
      const dx = target.x - member.pos.x;
      const dy = target.y - member.pos.y;
      const dist = Math.hypot(dx, dy);
      const step = spec.moveSpeedPxPerSec * DT;
      const nx = dist <= step ? target.x : member.pos.x + (dx / dist) * step;
      const ny = dist <= step ? target.y : member.pos.y + (dy / dist) * step;

      if (Math.abs(dx) >= Math.abs(dy)) {
        member.facing = dx >= 0 ? 'e' : 'w';
      } else {
        member.facing = dy >= 0 ? 's' : 'n';
      }

      const nextRoom = findRoomAtPoint(bp, ship.originX, ship.originY, nx, ny - 6, tilePx);
      if (nextRoom && nextRoom.id !== member.roomId) {
        const rerouteOrStop = (): void => {
          const lastWp = member.pathWaypoints[member.pathWaypoints.length - 1];
          const destRoom = lastWp
            ? findRoomAtPoint(bp, ship.originX, ship.originY, lastWp.x, lastWp.y - 6, tilePx)
            : null;
          const rerouted =
            destRoom && destRoom.id !== member.roomId
              ? buildCrewWaypoints(
                  bp,
                  doors,
                  ship.originX,
                  ship.originY,
                  member.roomId,
                  destRoom.id,
                  lastWp
                    ? resolveTileIndexInRoom(ship.originX, ship.originY, destRoom, lastWp.x, lastWp.y - 6)
                    : clamp(member.tileIndex, 0, destRoom.cols * destRoom.rows - 1),
                  hostileToShip,
                  canBypassHack,
                  !hostileToShip,
                )
              : [];
          if (rerouted.length > 0) {
            member.pathWaypoints = [...rerouted];
            member.action = 'walking';
          } else {
            const curRm = bp.rooms.find((r) => r.id === member.roomId);
            if (curRm && (member.tileIndex < 0 || member.tileIndex >= curRm.cols * curRm.rows)) {
              member.tileIndex = clamp(member.tileIndex, 0, curRm.cols * curRm.rows - 1);
            }
            member.pathWaypoints = [];
            member.action = 'idle';
          }
        };
        const doorBp = findConnectingDoor(bp, member.roomId, nextRoom.id);
        if (!doorBp) {
          rerouteOrStop();
          continue;
        }
        const ds = doors.find((d) => d.id === doorBp.id);
        if (ds && (ds.stasisLocked || (ds.hackLocked && !canBypassHack))) {
          rerouteOrStop();
          continue;
        }
        const bypassedHack = Boolean(ds && ds.hackLocked && canBypassHack);
        if (ds && !bypassedHack && !ds.open) {
          if (hostileToShip) {
            if (ds.forcedOpenSec <= 0) {
              if (ds.hp > 0) {
                member.action = 'fighting';
                ds.hp = Math.max(0, ds.hp - 12 * speciesMeleeMult * mcDmgMult * DT);
                if (ds.hp <= 0) {
                  ds.open = true;
                  ds.forcedOpenSec = 2.0;
                }
                continue;
              }
              ds.forcedOpenSec = 0.7;
            }
          } else {
            // Friendly crew automatically open unlocked interior doors as they cross and let them auto-close behind them.
            ds.forcedOpenSec = Math.max(ds.forcedOpenSec, 0.75);
          }
        }
        member.roomId = nextRoom.id;
        member.tileIndex = resolveTileIndexInRoom(ship.originX, ship.originY, nextRoom, nx, ny - 6);
      }

      member.pos = { ...member.pos, x: nx, y: ny };
      member.action = 'walking';
      if (dist <= step) {
        member.pathWaypoints.shift();
        if (member.pathWaypoints.length === 0) {
          const finalRoom = findRoomAtPoint(bp, ship.originX, ship.originY, nx, ny - 6, tilePx);
          if (finalRoom) {
            member.roomId = finalRoom.id;
            member.tileIndex = resolveTileIndexInRoom(ship.originX, ship.originY, finalRoom, nx, ny - 6);
          }
        }
      }
      continue;
    }

    // 2. Stationary room actions
    const room = rooms.find((r) => r.id === member.roomId);
    const opponents = crew.filter((other) => other.hp > 0 && other.roomId === member.roomId && areCrewHostile(member, other));
    if (opponents.length > 0) {
      member.action = 'fighting';
      const victim = opponents[0]!;
      const combatMult = 1 + getSkillRank(member, 'combat') * 0.1;
      const dmg = 6.5 * speciesMeleeMult * mcDmgMult * combatMult * DT;
      const prevHp = victim.hp;
      victim.hp = Math.max(godModeProtect && victim.owner === 'player' ? 1 : 0, victim.hp - dmg);
      if (prevHp > 0 && victim.hp <= 0) {
        crew[i] = { ...addCrewXp(member, 'combat', 1), pathWaypoints: member.pathWaypoints };
      }
      continue;
    }
    const enemyDrone = dronesMut.find(
      (d) => d.kind === 'interior' && d.aboardShip === ship.side && d.roomId === member.roomId && d.hp > 0 && d.owner !== effOwner,
    );
    if (enemyDrone) {
      member.action = 'fighting';
      const combatMult = 1 + getSkillRank(member, 'combat') * 0.1;
      enemyDrone.hp = Math.max(0, enemyDrone.hp - 6.5 * speciesMeleeMult * mcDmgMult * combatMult * DT);
      continue;
    }

    if (hostileToShip) {
      // Sabotage intact uncontested system room
      const sys = systems.find((s) => s.roomId === member.roomId && s.damage < s.level);
      if (sys) {
        member.action = 'fighting';
        sys.repairProgress -= 0.14 * speciesMeleeMult * mcDmgMult * DT;
        if (sys.repairProgress <= -1) {
          sys.repairProgress = 0;
          sys.damage = Math.min(sys.level, sys.damage + 1);
          crew[i] = { ...addCrewXp(member, 'combat', 1), pathWaypoints: member.pathWaypoints };
        }
      } else {
        member.action = 'idle';
      }
      continue;
    }

    // Allied auto-tasks: extinguish fire -> patch breach -> repair system -> man console
    const fireTile = room?.tiles.find((t) => t.fire > 0);
    if (fireTile) {
      member.action = 'extinguishing';
      fireTile.fire = Math.max(0, fireTile.fire - 18 * spec.repairRateMult * DT);
      continue;
    }
    const breachTile = room?.tiles.find((t) => t.breach > 0);
    if (breachTile) {
      member.action = 'repairing';
      breachTile.breach = Math.max(0, breachTile.breach - 16 * spec.repairRateMult * DT);
      continue;
    }
    const sys = systems.find((s) => s.roomId === member.roomId);
    if (sys && sys.damage > 0) {
      member.action = 'repairing';
      const repMult = 1 + getSkillRank(member, 'repair') * 0.1;
      sys.repairProgress = Math.max(0, sys.repairProgress) + 0.18 * spec.repairRateMult * repMult * DT;
      if (sys.repairProgress >= 1 - EPS) {
        sys.repairProgress = 0;
        sys.damage = Math.max(0, sys.damage - 1);
        crew[i] = { ...addCrewXp(member, 'repair', 1), pathWaypoints: member.pathWaypoints };
      }
      continue;
    }
    if (sys && sys.mannedByCrewId === member.id && getOperationalCap(sys) > 0) {
      member.action = 'manning';
      continue;
    }
    member.action = 'idle';
  }

  // 3. Environmental damage & Medbay healing (reversed while Medbay is actively hacked)
  for (const member of crew) {
    if (member.hp <= 0) continue;
    const spec = SPECIES_SPECS[member.species];
    const room = rooms.find((r) => r.id === member.roomId);
    if (room) {
      if (room.oxygenPct < POWER_JUGGLING_INVARIANTS.oxygenSuffocationFloorPct) {
        member.hp -= ATMOSPHERE_SPEC.suffocationDamageHpPerSec * spec.suffocationDamageMult * DT;
      }
      if (!spec.fireImmune && room.tiles.some((t) => t.fire > 0)) {
        member.hp -= ATMOSPHERE_SPEC.fireCrewDamageHpPerSec * DT;
      }
    }
    if (medSys && !isCrewHostileToShip(member, ship.side) && member.roomId === medSys.roomId) {
      if (medHacked) {
        member.hp -= Math.max(6.4, medHeal) * DT;
      } else if (medHeal > 0) {
        member.hp = Math.min(member.maxHp, member.hp + medHeal * DT);
      }
    }
    if (godModeProtect && member.owner === 'player') {
      member.hp = Math.max(1, member.hp);
    }
  }

  const initialSurvivors = crew.filter((c) => c.hp > 0);
  const initialFallen = crew.filter((c) => c.hp <= 0);
  let nextState: SimState = {
    ...state,
    activeDrones: dronesMut,
    mindControlBonusByCrewId: mcBonuses,
  };
  const resolved = processFallenCrew(nextState, shipSide, initialSurvivors, initialFallen, events);
  nextState = resolved.state;

  const latestSideShip = shipSide === 'player' ? nextState.player : nextState.enemy;
  const updatedShip = reconcileShipDerived(
    { ...ship, drones: latestSideShip?.drones ?? ship.drones, doors, rooms, systems, crew: resolved.survivors },
    nextState.hazard,
    false,
  );
  return shipSide === 'player'
    ? { ...nextState, player: updatedShip }
    : { ...nextState, enemy: updatedShip };
}

function tickHackingLinks(state: SimState, events: SimEvent[]): SimState {
  let cur = state;
  const sides: readonly ShipSide[] = ['player', 'enemy'];
  for (const side of sides) {
    const link = cur.hackingState[side];
    if (!link) continue;
    const ownShip = side === 'player' ? cur.player : cur.enemy;
    const oppSide = oppositeSide(side);
    const oppShip = oppSide === 'player' ? cur.player : cur.enemy;
    if (!ownShip || !oppShip || oppShip.hull <= 0) {
      cur = { ...cur, hackingState: { ...cur.hackingState, [side]: null } };
      continue;
    }
    const hck = findSystem(ownShip, 'hacking');
    if (link.phase === 'in_flight') {
      const prevX = link.pos.x;
      const prevY = link.pos.y;
      const dx = link.targetPoint.x - prevX;
      const dy = link.targetPoint.y - prevY;
      const dist = Math.hypot(dx, dy);
      const step = Math.hypot(link.vx, link.vy) * DT;
      if (dist <= step) {
        const latched: HackingLinkState = {
          ...link,
          phase: 'latched',
          pos: {
            prevX: link.targetPoint.x,
            prevY: link.targetPoint.y,
            x: link.targetPoint.x,
            y: link.targetPoint.y,
          },
          vx: 0,
          vy: 0,
          pulseAccumSec: 0,
        };
        const hckEff = hck ? getEffectiveSystemPower(hck) : 0;
        const lockedOpp = syncDoorLocksForShip(oppShip, hckEff > 0 ? latched : null);
        cur = {
          ...cur,
          hackingState: { ...cur.hackingState, [side]: latched },
          player: oppSide === 'player' ? lockedOpp : cur.player,
          enemy: oppSide === 'enemy' ? lockedOpp : cur.enemy,
        };
        cur = withEffect(cur, 'ion_spark', link.targetPoint.x, link.targetPoint.y, '', '#b47aff', 0.42);
        events.push({ tick: cur.tick, kind: 'hack_latch', detail: `${side}:r${link.targetRoomId}` });
        if (side === 'player') {
          cur = setBanner(cur, `HACK POD LATCHED - ROOM ${link.targetRoomId} DOORS LOCKED`, 2.2);
        }
        cur = recomputeRoomVisibility(cur);
      } else {
        const nx = prevX + link.vx * DT;
        const ny = prevY + link.vy * DT;
        cur = {
          ...cur,
          hackingState: {
            ...cur.hackingState,
            [side]: { ...link, pos: { prevX, prevY, x: nx, y: ny } },
          },
        };
      }
      continue;
    }

    // Keep latched and pulsing hacking pods anchored cleanly without stale flight interpolation deltas
    if (link.pos.prevX !== link.pos.x || link.pos.prevY !== link.pos.y) {
      const snappedLink: HackingLinkState = {
        ...link,
        pos: { prevX: link.pos.x, prevY: link.pos.y, x: link.pos.x, y: link.pos.y },
      };
      cur = { ...cur, hackingState: { ...cur.hackingState, [side]: snappedLink } };
    }

    if (link.phase === 'pulsing') {
      const activeLink = cur.hackingState[side] ?? link;
      const hckEff = hck ? getEffectiveSystemPower(hck) : 0;
      if (!hck || hck.activeTimerSec <= 0 || hckEff <= 0 || hck.hackedTimerSec > 0) {
        const cooled: HackingLinkState = { ...activeLink, phase: 'latched', pulseAccumSec: 0 };
        const clearedOwn: ShipRenderSnapshot =
          hck && hck.activeTimerSec > 0
            ? reconcileShipDerived(
                {
                  ...ownShip,
                  systems: ownShip.systems.map((s) =>
                    s.id === 'hacking'
                      ? {
                          ...s,
                          activeTimerSec: 0,
                          cooldownTimerSec:
                            s.cooldownTimerSec > 0 || s.ionLockSec > 0
                              ? s.cooldownTimerSec
                              : ACTIVE_SYSTEM_TIMINGS.hacking.cooldownSec,
                        }
                      : s,
                  ),
                },
                cur.hazard,
                false,
              )
            : ownShip;
        const clearedOpp: ShipRenderSnapshot = syncDoorLocksForShip(
          reconcileShipDerived(
            {
              ...oppShip,
              systems: oppShip.systems.map((s) => (s.roomId === link.targetRoomId ? { ...s, hackedTimerSec: 0 } : s)),
            },
            cur.hazard,
            false,
          ),
          hckEff > 0 ? cooled : null,
        );
        cur = {
          ...cur,
          hackingState: { ...cur.hackingState, [side]: cooled },
          player: side === 'player' ? clearedOwn : clearedOpp,
          enemy: side === 'enemy' ? clearedOwn : clearedOpp,
        };
        continue;
      }
      const nextAccum = activeLink.pulseAccumSec + DT;
      const shouldPulseTick = nextAccum >= 1.4;
      const updatedLink: HackingLinkState = { ...activeLink, pulseAccumSec: shouldPulseTick ? nextAccum - 1.4 : nextAccum };
      let nextOpp = oppShip;
      let nextOwn = ownShip;
      if (link.targetSystemId === 'shields') {
        if (shouldPulseTick && nextOpp.shieldBubbles > 0) {
          nextOpp = { ...nextOpp, shieldBubbles: Math.max(0, nextOpp.shieldBubbles - 1), shieldRechargeRatio: 0 };
          cur = withEffect(cur, 'text', link.targetPoint.x, link.targetPoint.y - 8, 'SHD DRAIN', '#b47aff', 0.85);
        } else {
          nextOpp = { ...nextOpp, shieldRechargeRatio: Math.max(0, nextOpp.shieldRechargeRatio - DT * 0.7) };
        }
      } else if (link.targetSystemId === 'teleporter' && shouldPulseTick) {
        const boarders = nextOwn.crew.filter((c) => c.owner === oppSide && c.hp > 0);
        if (boarders.length > 0) {
          const oppBp = getHullBlueprint(nextOpp.blueprintId);
          const oppTlp = findSystem(nextOpp, 'teleporter');
          const retRoom = oppBp.rooms.find((r) => r.id === oppTlp?.roomId) ?? oppBp.rooms[0]!;
          const moved = boarders.map((c, idx) => {
            const tileIndex = idx % (retRoom.cols * retRoom.rows);
            const pt = getTileFootPointPx(nextOpp.originX, nextOpp.originY, retRoom, tileIndex);
            return { ...c, aboardShip: oppSide, roomId: retRoom.id, tileIndex, pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y }, pathWaypoints: [] };
          });
          const ids = new Set(boarders.map((c) => c.id));
          nextOwn = reconcileShipDerived({ ...nextOwn, crew: nextOwn.crew.filter((c) => !ids.has(c.id)) }, cur.hazard, false);
          nextOpp = reconcileShipDerived({ ...nextOpp, crew: [...nextOpp.crew, ...moved] }, cur.hazard, false);
        }
      }
      if (shouldPulseTick) {
        cur = withEffect(cur, 'ion_spark', link.targetPoint.x, link.targetPoint.y, '', '#b47aff', 0.38);
      }
      cur = {
        ...cur,
        hackingState: { ...cur.hackingState, [side]: updatedLink },
        player: side === 'player' ? nextOwn : nextOpp,
        enemy: side === 'enemy' ? nextOwn : nextOpp,
      };
    }
  }
  return cur;
}

function tickCloneBay(state: SimState, events: SimEvent[]): SimState {
  let cur = state;
  const sides: readonly ShipSide[] = ['player', 'enemy'];
  for (const side of sides) {
    const queue = cur.cloneQueue[side];
    if (queue.length === 0) {
      if (cur.clonePowerLossSec[side] > 0) {
        cur = { ...cur, clonePowerLossSec: { ...cur.clonePowerLossSec, [side]: 0 } };
      }
      continue;
    }
    const ship = side === 'player' ? cur.player : cur.enemy;
    if (!ship) continue;
    const cloneSys = findSystem(ship, 'clone_bay');
    const cloneEff = cloneSys && isCloneBayPowered(cloneSys) ? getEffectiveSystemPower(cloneSys) : 0;
    const head = queue[0]!;
    if (cloneSys && cloneEff > 0) {
      const durationSec = ACTIVE_SYSTEM_TIMINGS.cloneBay.reviveSecByLevel[clamp(cloneEff, 1, 3)] ?? head.durationSec;
      const nextProgress = head.progressSec + DT;
      if (nextProgress >= durationSec - EPS) {
        const bp = getHullBlueprint(ship.blueprintId);
        const room = bp.rooms.find((r) => r.id === cloneSys.roomId) ?? bp.rooms[0]!;
        const used = ship.crew.filter((c) => c.roomId === room.id).map((c) => c.tileIndex);
        const tileIndex = pickFreeTileInRoom(room, used, false);
        const pt = getTileFootPointPx(ship.originX, ship.originY, room, tileIndex);
        const revived: CrewEntityState = {
          ...head.crew,
          aboardShip: side,
          roomId: room.id,
          tileIndex,
          hp: head.crew.maxHp,
          pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
          pathWaypoints: [],
          action: 'idle',
        };
        const updatedShip = reconcileShipDerived({ ...ship, crew: [...ship.crew, revived] }, cur.hazard, false);
        cur = {
          ...cur,
          player: side === 'player' ? updatedShip : cur.player,
          enemy: side === 'enemy' ? updatedShip : cur.enemy,
          cloneQueue: { ...cur.cloneQueue, [side]: queue.slice(1) },
          clonePowerLossSec: { ...cur.clonePowerLossSec, [side]: 0 },
          selectedCrewIds: side === 'player' && cur.selectedCrewIds.length === 0 ? [revived.id] : cur.selectedCrewIds,
        };
        cur = withEffect(cur, 'teleport_column', pt.x, pt.y, '', '#63e26b', 0.55);
        cur = withEffect(cur, 'text', pt.x, pt.y - 20, 'CLONED!', '#63e26b', 1.2);
        events.push({ tick: cur.tick, kind: 'clone_revived', detail: `${side}:${revived.id}` });
        if (side === 'player') {
          cur = setBanner(cur, `${revived.callsign.toUpperCase()} REVIVED IN CLONE BAY`, 2.2);
        }
      } else {
        const nextQueue = [{ ...head, progressSec: nextProgress, durationSec }, ...queue.slice(1)];
        cur = {
          ...cur,
          cloneQueue: { ...cur.cloneQueue, [side]: nextQueue },
          clonePowerLossSec: { ...cur.clonePowerLossSec, [side]: 0 },
        };
      }
    } else {
      const nextLoss = cur.clonePowerLossSec[side] + DT;
      if (nextLoss >= POWER_JUGGLING_INVARIANTS.cloneBayPowerLossBufferSec - EPS) {
        cur = {
          ...cur,
          cloneQueue: { ...cur.cloneQueue, [side]: queue.slice(1) },
          clonePowerLossSec: { ...cur.clonePowerLossSec, [side]: 0 },
          runStats:
            side === 'player'
              ? { ...cur.runStats, crewLost: cur.runStats.crewLost + 1 }
              : cur.runStats,
        };
        events.push({ tick: cur.tick, kind: 'clone_dna_lost', detail: `${side}:${head.crew.id}` });
        if (side === 'player') {
          cur = setBanner(cur, `CLONE BAY POWER LOST - ${head.crew.callsign.toUpperCase()} LOST!`, 2.6);
        }
      } else {
        cur = {
          ...cur,
          clonePowerLossSec: { ...cur.clonePowerLossSec, [side]: nextLoss },
        };
      }
    }
  }
  return cur;
}

function tickDrones(state: SimState, events: SimEvent[]): SimState {
  if (state.activeDrones.length === 0) return state;
  let cur = state;
  const tilePx = DISPLAY_CONTRACT.deckTilePx;
  const survivors: ActiveDroneEntity[] = [];
  const destroyedSlots: { readonly side: ShipSide; readonly slotIndex: number; readonly cooldown: number }[] = [];
  const removedPodIds = new Set<number>();

  for (const origRaw of state.activeDrones) {
    if (removedPodIds.has(origRaw.id)) continue;
    const liveRaw = cur.activeDrones.find((x) => x.id === origRaw.id);
    if (!liveRaw) continue;
    const raw = liveRaw.hp !== origRaw.hp ? { ...origRaw, hp: liveRaw.hp } : origRaw;
    if (raw.hp <= 0) {
      if (!raw.isSurgeDrone && raw.slotIndex >= 0) {
        destroyedSlots.push({ side: raw.owner, slotIndex: raw.slotIndex, cooldown: 10 });
      }
      continue;
    }
    const ownerShip = raw.owner === 'player' ? cur.player : cur.enemy;
    const oppSide = oppositeSide(raw.owner);
    const oppShip = oppSide === 'player' ? cur.player : cur.enemy;
    if (!ownerShip) continue;
    const drnSys = findSystem(ownerShip, 'drones');
    const slot = raw.slotIndex >= 0 ? ownerShip.drones[raw.slotIndex] : undefined;
    const powered = Boolean(
      raw.isSurgeDrone ||
        (slot && slot.powered && drnSys && getEffectiveSystemPower(drnSys) > 0 && drnSys.hackedTimerSec <= 0),
    );
    const dbp = getDroneBlueprint(raw.blueprintId);
    let d: ActiveDroneEntity = {
      ...raw,
      prevAngleRad: raw.angleRad,
      pos: { prevX: raw.pos.x, prevY: raw.pos.y, x: raw.pos.x, y: raw.pos.y },
      fireFlashSec: Math.max(0, raw.fireFlashSec - DT),
    };
    if (!powered) {
      survivors.push({ ...d, action: d.kind === 'orbital' ? 'orbit' : 'idle' });
      continue;
    }

    if (d.kind === 'boarding_pod') {
      if (!oppShip || oppShip.hull <= 0 || !d.targetPoint) continue;
      const dx = d.targetPoint.x - d.pos.x;
      const dy = d.targetPoint.y - d.pos.y;
      const dist = Math.hypot(dx, dy);
      const step = Math.hypot(d.vx, d.vy) * DT;
      if (dist <= step) {
        const rooms = oppShip.rooms.map((rm) =>
          rm.id === d.roomId
            ? { ...rm, tiles: rm.tiles.map((t, i) => (i === 0 ? { ...t, breach: 100 } : t)) }
            : rm,
        );
        const updatedOpp = { ...oppShip, rooms };
        cur = {
          ...cur,
          player: oppSide === 'player' ? updatedOpp : cur.player,
          enemy: oppSide === 'enemy' ? updatedOpp : cur.enemy,
        };
        cur = withEffect(cur, 'explosion', d.targetPoint.x, d.targetPoint.y, '', '#f2742c', 0.42);
        cur = withEffect(cur, 'text', d.targetPoint.x, d.targetPoint.y - 12, 'BREACH!', '#b47aff', 1.1);
        events.push({ tick: cur.tick, kind: 'boarding_drone_landed', detail: `${d.owner}:r${d.roomId}` });
        survivors.push({
          ...d,
          kind: 'interior',
          aboardShip: oppSide,
          pos: {
            prevX: d.targetPoint.x,
            prevY: d.targetPoint.y,
            x: d.targetPoint.x,
            y: d.targetPoint.y,
          },
          targetPoint: null,
          vx: 0,
          vy: 0,
          action: 'idle',
        });
        cur = recomputeRoomVisibility(cur);
      } else {
        survivors.push({
          ...d,
          pos: { prevX: d.pos.x, prevY: d.pos.y, x: d.pos.x + d.vx * DT, y: d.pos.y + d.vy * DT },
        });
      }
      continue;
    }

    if (d.kind === 'orbital') {
      const host = d.orbitTargetShip === 'player' ? cur.player : cur.enemy;
      if (!host) {
        survivors.push(d);
        continue;
      }
      const e = host.boundary.shieldEllipse;
      const offensive = dbp.role === 'combat';
      const rx = e.rx + (offensive ? 6 : 5);
      const ry = e.ry + (offensive ? 5 : 4);
      const nextAngle = (d.angleRad + dbp.orbitSpeedRadPerSec * DT) % (Math.PI * 2);
      const nx = e.cx + Math.cos(nextAngle) * rx;
      const ny = e.cy + Math.sin(nextAngle) * ry;
      let cooldownSec = Math.max(0, d.cooldownSec - DT);
      let fireFlashSec = d.fireFlashSec;
      let hullRepairsRemaining = d.hullRepairsRemaining;
      const facing: 'e' | 'w' = Math.sin(nextAngle) >= 0 ? 'w' : 'e';

      if (cooldownSec <= 0) {
        if (dbp.subRole === 'laser' && oppShip && oppShip.hull > 0 && oppShip.cloakedSec <= 0) {
          const oppBp = getHullBlueprint(oppShip.blueprintId);
          const pick = nextInt(cur.rng, 0, Math.max(0, oppBp.rooms.length - 1));
          const room = oppBp.rooms[pick.value] ?? oppBp.rooms[0]!;
          const targetPt = getRoomCenterPx(oppShip.originX, oppShip.originY, room);
          const dx = targetPt.x - nx;
          const dy = targetPt.y - ny;
          const dist = Math.hypot(dx, dy) || 1;
          const speed = 265;
          const bolt: ProjectileEntityState = {
            id: cur.nextEntityId,
            sourceSide: d.owner,
            targetSide: oppSide,
            family: 'laser',
            spriteSlotId: 'proj_laser_bolt',
            cosmeticOnly: false,
            pos: { prevX: nx, prevY: ny, x: nx, y: ny },
            vx: (dx / dist) * speed,
            vy: (dy / dist) * speed,
            targetRoomId: room.id,
            targetPoint: targetPt,
            shieldPierce: 0,
            hullDamage: 1,
            systemDamage: 1,
            ionDamage: 0,
            crewDamageHp: 15,
            fireChancePct: 10,
            breachChancePct: 0,
            stunChancePct: 0,
            stunSec: 0,
            emptyRoomDoubleHull: false,
            interceptable: false,
            crossedHitPlane: false,
            dodged: false,
          };
          cur = {
            ...cur,
            rng: pick.rng,
            nextEntityId: cur.nextEntityId + 1,
            projectiles: [...cur.projectiles, bolt],
          };
          cooldownSec = (dbp.cooldownMs || 3200) / 1000;
          fireFlashSec = 0.22;
          events.push({ tick: cur.tick, kind: 'drone_fire', detail: `${d.owner}:${dbp.id}` });
        } else if (dbp.subRole === 'beam' && oppShip && oppShip.hull > 0 && oppShip.cloakedSec <= 0) {
          const oppBp = getHullBlueprint(oppShip.blueprintId);
          const pick = nextInt(cur.rng, 0, Math.max(0, oppBp.rooms.length - 1));
          const room = oppBp.rooms[pick.value] ?? oppBp.rooms[0]!;
          const sweep = defaultBeamSweep(oppBp, oppShip.originX, oppShip.originY, room, 36);
          const beam: BeamSweepState = {
            id: cur.nextEntityId,
            sourceSide: d.owner,
            targetSide: oppSide,
            startPoint: sweep.start,
            endPoint: sweep.end,
            progress: 0,
            hullDamage: 1,
            shieldPierce: 0,
            crewDamageHp: 15,
            fireChancePct: 10,
            emptyRoomDoubleHull: false,
            struckRoomIds: [],
          };
          cur = {
            ...cur,
            rng: pick.rng,
            nextEntityId: cur.nextEntityId + 1,
            beams: [...cur.beams, beam],
            beamPrevProgressById: { ...(cur.beamPrevProgressById ?? {}), [beam.id]: 0 },
          };
          cooldownSec = (dbp.cooldownMs || 4200) / 1000;
          fireFlashSec = 0.26;
          events.push({ tick: cur.tick, kind: 'drone_beam', detail: `${d.owner}:${dbp.id}` });
        } else if (dbp.subRole === 'defense') {
          const range = e.rx + 98;
          const targetIdx = cur.projectiles.findIndex(
            (p) =>
              p.targetSide === d.owner &&
              !p.dodged &&
              !p.cosmeticOnly &&
              (p.interceptable || (dbp.interceptsLasers && (p.family === 'laser' || p.family === 'ion'))) &&
              Math.hypot(p.pos.x - e.cx, p.pos.y - e.cy) <= range,
          );
          if (targetIdx >= 0) {
            const shot = cur.projectiles[targetIdx]!;
            const nextProj = cur.projectiles.filter((_, i) => i !== targetIdx);
            cur = { ...cur, projectiles: nextProj };
            cur = withEffect(cur, 'intercept_beam', nx, ny, '', '#63e26b', 0.22, { endX: shot.pos.x, endY: shot.pos.y });
            cur = withEffect(cur, 'explosion', shot.pos.x, shot.pos.y, '', '#f2742c', 0.34);
            cur = withEffect(cur, 'text', shot.pos.x, shot.pos.y - 8, 'INTRCPT', '#63e26b', 0.8);
            cooldownSec = (dbp.cooldownMs || 1000) / 1000;
            fireFlashSec = 0.22;
            events.push({ tick: cur.tick, kind: 'drone_intercept', detail: `${d.owner}:${dbp.id}:p${shot.id}` });
          } else {
            const enemyHack = cur.hackingState[oppSide];
            if (
              enemyHack &&
              enemyHack.phase === 'in_flight' &&
              Math.hypot(enemyHack.pos.x - e.cx, enemyHack.pos.y - e.cy) <= e.rx + 84
            ) {
              cur = { ...cur, hackingState: { ...cur.hackingState, [oppSide]: null } };
              cur = withEffect(cur, 'intercept_beam', nx, ny, '', '#63e26b', 0.24, { endX: enemyHack.pos.x, endY: enemyHack.pos.y });
              cur = withEffect(cur, 'explosion', enemyHack.pos.x, enemyHack.pos.y, '', '#b47aff', 0.36);
              cooldownSec = (dbp.cooldownMs || 1000) / 1000;
              fireFlashSec = 0.22;
              events.push({ tick: cur.tick, kind: 'drone_intercept_hack', detail: `${d.owner}:${dbp.id}` });
            } else {
              const pod = state.activeDrones.find(
                (other) =>
                  other.owner === oppSide &&
                  other.kind === 'boarding_pod' &&
                  !removedPodIds.has(other.id) &&
                  Math.hypot(other.pos.x - e.cx, other.pos.y - e.cy) <= e.rx + 84,
              );
              if (pod) {
                removedPodIds.add(pod.id);
                destroyedSlots.push({ side: pod.owner, slotIndex: pod.slotIndex, cooldown: 10 });
                cur = withEffect(cur, 'intercept_beam', nx, ny, '', '#63e26b', 0.24, { endX: pod.pos.x, endY: pod.pos.y });
                cur = withEffect(cur, 'explosion', pod.pos.x, pod.pos.y, '', '#f2742c', 0.36);
                cooldownSec = (dbp.cooldownMs || 1000) / 1000;
                fireFlashSec = 0.22;
                events.push({ tick: cur.tick, kind: 'drone_intercept_pod', detail: `${d.owner}:${dbp.id}` });
              }
            }
          }
        } else if (dbp.subRole === 'shield' && ownerShip.overshieldHp < 5) {
          const updatedOwn = { ...ownerShip, overshieldHp: ownerShip.overshieldHp + 1 };
          cur = {
            ...cur,
            player: d.owner === 'player' ? updatedOwn : cur.player,
            enemy: d.owner === 'enemy' ? updatedOwn : cur.enemy,
          };
          cur = withEffect(cur, 'text', nx, ny - 10, 'OVSHLD +1', '#7ae868', 0.95);
          cooldownSec = (dbp.cooldownMs || 15000) / 1000;
          fireFlashSec = 0.26;
          events.push({ tick: cur.tick, kind: 'drone_overshield', detail: `${d.owner}:${updatedOwn.overshieldHp}` });
        } else if (dbp.subRole === 'hull_repair' && ownerShip.hull < ownerShip.maxHull && hullRepairsRemaining > 0) {
          const updatedOwn = { ...ownerShip, hull: Math.min(ownerShip.maxHull, ownerShip.hull + 1) };
          hullRepairsRemaining -= 1;
          cur = {
            ...cur,
            player: d.owner === 'player' ? updatedOwn : cur.player,
            enemy: d.owner === 'enemy' ? updatedOwn : cur.enemy,
          };
          cur = withEffect(cur, 'text', nx, ny - 10, 'HULL +1', '#63e26b', 0.95);
          cooldownSec = (dbp.cooldownMs || 2400) / 1000;
          fireFlashSec = 0.26;
          events.push({ tick: cur.tick, kind: 'drone_hull_repair', detail: `${d.owner}:${updatedOwn.hull}` });
          if (hullRepairsRemaining <= 0) {
            destroyedSlots.push({ side: d.owner, slotIndex: d.slotIndex, cooldown: 0 });
            continue;
          }
        }
      }

      survivors.push({
        ...d,
        angleRad: nextAngle,
        pos: { prevX: d.pos.x, prevY: d.pos.y, x: nx, y: ny },
        cooldownSec,
        fireFlashSec,
        hullRepairsRemaining,
        facing,
        action: fireFlashSec > 0 ? 'firing' : 'orbit',
      });
      continue;
    }

    // Interior drones (`sys_repair` on own ship, `boarding` on hostile ship)
    const hostShip = d.aboardShip === 'player' ? cur.player : cur.enemy;
    if (!hostShip || hostShip.hull <= 0) continue;
    const hostBp = getHullBlueprint(hostShip.blueprintId);
    const isHostile = d.owner !== hostShip.side;
    const canBypassHack = isHostile && isHackingPoweredAndLatched(cur, d.owner) !== null;
    const rooms = hostShip.rooms.map((r) => ({ ...r, tiles: r.tiles.map((t) => ({ ...t })) }));
    const systems = hostShip.systems.map((s) => ({ ...s }));
    const doors = hostShip.doors.map((dr) => ({ ...dr }));
    const crew = hostShip.crew.map((c) => ({ ...c }));
    let waypoints = [...d.pathWaypoints];
    let roomId = d.roomId;
    let action: ActiveDroneEntity['action'] = 'idle';
    let facing = d.facing;

    const currentRoom = rooms.find((r) => r.id === roomId);
    const opponentsInRoom = isHostile
      ? crew.filter((c) => c.hp > 0 && c.roomId === roomId && getEffectiveCrewOwner(c) !== d.owner)
      : [];

    if (!isHostile && waypoints.length === 0) {
      const curNeedsFix =
        currentRoom &&
        (currentRoom.tiles.some((t) => t.fire > 0 || t.breach > 0) ||
          systems.some((s) => s.roomId === roomId && s.damage > 0));
      if (!curNeedsFix) {
        const targetRm = rooms.find(
          (r) => r.tiles.some((t) => t.fire > 0 || t.breach > 0) || systems.some((s) => s.roomId === r.id && s.damage > 0),
        );
        if (targetRm && targetRm.id !== roomId) {
          waypoints = [...buildCrewWaypoints(hostBp, doors, hostShip.originX, hostShip.originY, roomId, targetRm.id, 0, false, false, true)];
        }
      }
    } else if (isHostile && waypoints.length === 0 && opponentsInRoom.length === 0) {
      const curSys = systems.find((s) => s.roomId === roomId && s.damage < s.level);
      if (!curSys) {
        const targetSys =
          systems.find((s) => s.id === 'weapons' && s.damage < s.level) ??
          systems.find((s) => s.id === 'shields' && s.damage < s.level) ??
          systems.find((s) => s.damage < s.level);
        if (targetSys && targetSys.roomId !== roomId) {
          waypoints = [...buildCrewWaypoints(hostBp, doors, hostShip.originX, hostShip.originY, roomId, targetSys.roomId, 0, true, canBypassHack, false)];
        }
      }
    }

    let nx = d.pos.x;
    let ny = d.pos.y;
    let moved = false;
    if (waypoints.length > 0 && opponentsInRoom.length === 0) {
      const wp = waypoints[0]!;
      const dx = wp.x - nx;
      const dy = wp.y - ny;
      const dist = Math.hypot(dx, dy);
      const speed = isHostile ? 26 : 32;
      const step = speed * DT;
      const candX = dist <= step ? wp.x : nx + (dx / dist) * step;
      const candY = dist <= step ? wp.y : ny + (dy / dist) * step;
      facing = dx >= 0 ? 'e' : 'w';
      const nextRm = findRoomAtPoint(hostBp, hostShip.originX, hostShip.originY, candX, candY - 6, tilePx);
      let blocked = false;
      if (nextRm && nextRm.id !== roomId) {
        const doorBp = findConnectingDoor(hostBp, roomId, nextRm.id);
        const ds = doorBp ? doors.find((x) => x.id === doorBp.id) : undefined;
        if (!doorBp || (ds && (ds.stasisLocked || (ds.hackLocked && !canBypassHack)))) {
          waypoints = [];
          blocked = true;
        } else if (ds && isHostile && !(ds.hackLocked && canBypassHack) && !ds.open && ds.forcedOpenSec <= 0) {
          if (ds.hp > 0) {
            ds.hp = Math.max(0, ds.hp - 14 * DT);
            if (ds.hp <= 0) {
              ds.open = true;
              ds.forcedOpenSec = 2.0;
            }
            action = 'fighting';
            blocked = true;
          } else {
            ds.forcedOpenSec = 0.7;
          }
        } else if (ds && !isHostile && !ds.open) {
          ds.forcedOpenSec = Math.max(ds.forcedOpenSec, 0.8);
        }
        if (!blocked) roomId = nextRm.id;
      }
      if (!blocked) {
        nx = candX;
        ny = candY;
        action = 'walking';
        moved = true;
        if (dist <= step) {
          waypoints.shift();
        }
      }
    }

    if (!moved && action !== 'fighting') {
      if (isHostile) {
        if (opponentsInRoom.length > 0) {
          action = 'fighting';
          const victim = opponentsInRoom[0]!;
          const minHp = cur.playtest.godMode && victim.owner === 'player' ? 1 : 0;
          victim.hp = Math.max(minHp, victim.hp - 7.8 * DT);
        } else {
          const sys = systems.find((s) => s.roomId === roomId && s.damage < s.level);
          if (sys) {
            action = 'fighting';
            sys.repairProgress -= 0.17 * DT;
            if (sys.repairProgress <= -1) {
              sys.repairProgress = 0;
              sys.damage = Math.min(sys.level, sys.damage + 1);
            }
          }
        }
      } else {
        const rm = rooms.find((r) => r.id === roomId);
        const fireTile = rm?.tiles.find((t) => t.fire > 0);
        const breachTile = rm?.tiles.find((t) => t.breach > 0);
        const sys = systems.find((s) => s.roomId === roomId);
        if (fireTile) {
          action = 'extinguishing';
          fireTile.fire = Math.max(0, fireTile.fire - 20 * DT);
        } else if (breachTile) {
          action = 'repairing';
          breachTile.breach = Math.max(0, breachTile.breach - 18 * DT);
        } else if (sys && sys.damage > 0) {
          action = 'repairing';
          sys.repairProgress = Math.max(0, sys.repairProgress) + 0.2 * DT;
          if (sys.repairProgress >= 1 - EPS) {
            sys.repairProgress = 0;
            sys.damage = Math.max(0, sys.damage - 1);
          }
        }
      }
    }

    const aliveCrew = crew.filter((c) => c.hp > 0);
    const deadCrew = crew.filter((c) => c.hp <= 0);
    const resolved = processFallenCrew(cur, hostShip.side, aliveCrew, deadCrew, events);
    cur = resolved.state;
    const latestHost = hostShip.side === 'player' ? cur.player : cur.enemy;
    const updatedHost = reconcileShipDerived(
      { ...hostShip, drones: latestHost?.drones ?? hostShip.drones, rooms, systems, doors, crew: resolved.survivors },
      cur.hazard,
      false,
    );
    cur = {
      ...cur,
      player: hostShip.side === 'player' ? updatedHost : cur.player,
      enemy: hostShip.side === 'enemy' ? updatedHost : cur.enemy,
    };
    let nextSelfHp = d.hp;
    if (deadCrew.length > 0) {
      const postBurstById = new Map(cur.activeDrones.map((x) => [x.id, x]));
      for (let si = survivors.length - 1; si >= 0; si -= 1) {
        const surv = survivors[si]!;
        const postSurv = postBurstById.get(surv.id);
        if (!postSurv || postSurv.hp <= 0) {
          survivors.splice(si, 1);
        } else if (postSurv.hp !== surv.hp) {
          survivors[si] = { ...surv, hp: postSurv.hp };
        }
      }
      const postSelf = postBurstById.get(d.id);
      if (!postSelf || postSelf.hp <= 0) {
        continue;
      }
      nextSelfHp = postSelf.hp;
    }
    survivors.push({
      ...d,
      hp: nextSelfHp,
      roomId,
      pathWaypoints: waypoints,
      pos: { prevX: d.pos.x, prevY: d.pos.y, x: nx, y: ny },
      action,
      facing,
    });
  }

  let player = cur.player;
  let enemy = cur.enemy;
  for (const ds of destroyedSlots) {
    const clearSlot = (ship: ShipRenderSnapshot): ShipRenderSnapshot =>
      reconcileShipDerived(
        {
          ...ship,
          drones: ship.drones.map((sl, idx) =>
            idx === ds.slotIndex ? { ...sl, powered: false, deployed: false, destroyedCooldownSec: ds.cooldown } : sl,
          ),
        },
        cur.hazard,
        false,
      );
    if (ds.side === 'player') player = clearSlot(player);
    else if (enemy) enemy = clearSlot(enemy);
  }

  return {
    ...cur,
    player,
    enemy,
    activeDrones: survivors.filter((d) => !removedPodIds.has(d.id)),
  };
}

function areSyncedPeersReady(weapons: readonly WeaponSlotState[], group: number, availableOrdnance: number): boolean {
  let neededOrdnance = 0;
  for (const peer of weapons) {
    if (!peer.powered || peer.volleySyncGroup !== group) continue;
    const cost = getWeaponBlueprint(peer.blueprintId).ordnanceCost;
    // A dry missile/bomb peer cannot fire at all and must not permanently deadlock ammo-free synced peers.
    if (cost > availableOrdnance) continue;
    if (peer.chargeSec < peer.effectiveCooldownSec - EPS && peer.storedChargeLevels < 1) return false;
    neededOrdnance += cost;
  }
  return neededOrdnance <= availableOrdnance;
}

function tickWeaponsAndLaunch(
  state: SimState,
  side: ShipSide,
  events: SimEvent[],
): SimState {
  let attacker = side === 'player' ? state.player : state.enemy;
  const defender = side === 'player' ? state.enemy : state.player;
  if (!attacker) return state;

  const pauseChargeForCloak =
    Boolean(defender && defender.cloakedSec > 0) && ACTIVE_SYSTEM_TIMINGS.cloaking.pausesEnemyWeaponCharge;
  const wpnSys = findSystem(attacker, 'weapons');
  const weaponsHacked = Boolean(wpnSys && wpnSys.hackedTimerSec > 0);
  const attackerBp = getHullBlueprint(attacker.blueprintId);
  const isBossAttacker = attackerBp.role === 'boss';
  const sysForWeapon = (w: WeaponSlotState): SystemSlotState | undefined =>
    isBossAttacker ? getBossArtillerySystemForWeapon(attacker!, w.blueprintId) : wpnSys;

  // Advance charge & recoil (drains while weapon/artillery bay is actively hacked; pauses while target is cloaked)
  const charged = attacker.weapons.map((w) => {
    const recoilFrame = w.recoilFrame > 0 ? Math.max(0, w.recoilFrame - 1) : 0;
    const linkedSys = sysForWeapon(w);
    const slotHacked = Boolean(linkedSys && linkedSys.hackedTimerSec > 0) || (!isBossAttacker && weaponsHacked);
    if (!w.powered) {
      const decayed = Math.max(0, w.chargeSec - DT * 2.0);
      return { ...w, chargeSec: decayed, recoilFrame };
    }
    if (slotHacked) {
      return { ...w, chargeSec: Math.max(0, w.chargeSec - DT), recoilFrame };
    }
    const nextCharge = pauseChargeForCloak
      ? w.chargeSec
      : Math.min(w.effectiveCooldownSec, w.chargeSec + DT);
    return { ...w, chargeSec: nextCharge, recoilFrame };
  });

  if (!defender || defender.hull <= 0) {
    const finalized = charged.map((w) => ({ ...w, readyLight: computeReadyLight(w, sysForWeapon(w)) }));
    const nextAttacker = { ...attacker, weapons: finalized };
    return side === 'player' ? { ...state, player: nextAttacker } : { ...state, enemy: nextAttacker };
  }

  let ordnance = side === 'player' ? state.ordnance : 99;
  const pending: PendingVolleyShot[] = [...state.pendingVolleyShots];
  const beams: BeamSweepState[] = [...state.beams];
  const bombs: BombFuseEntity[] = [...state.bombs];
  let nextEntityId = state.nextEntityId;
  let shotsFiredPlayer = state.shotsFiredPlayer;
  let firedWeaponCount = 0;
  let firedProjectileWeaponCount = 0;
  const beamPrevProgress: Record<number, number> = { ...(state.beamPrevProgressById ?? {}) };
  let rng = state.rng;

  // Evaluate launch readiness BEFORE mutating any chargeSec so synced peers launch on the exact same tick!
  const readyToFireMask = charged.map((w) => {
    const linkedSys = sysForWeapon(w);
    const slotHacked = Boolean(linkedSys && linkedSys.hackedTimerSec > 0) || (!isBossAttacker && weaponsHacked);
    if (slotHacked || pauseChargeForCloak) return false;
    if (!w.powered || w.targetRoomId === null || !w.targetPoint) return false;
    if (w.chargeSec < w.effectiveCooldownSec - EPS && w.storedChargeLevels < 1) return false;
    if (w.volleySyncGroup !== null && !areSyncedPeersReady(charged, w.volleySyncGroup, ordnance)) return false;
    return true;
  });

  const defenderBp = getHullBlueprint(defender.blueprintId);
  const targetSide: ShipSide = side === 'player' ? 'enemy' : 'player';

  const afterLaunch = charged.map((w, idx) => {
    const linkedSys = sysForWeapon(w);
    if (!readyToFireMask[idx] || w.targetRoomId === null || !w.targetPoint) {
      return { ...w, readyLight: computeReadyLight(w, linkedSys) };
    }
    const bp = getWeaponBlueprint(w.blueprintId);
    if (bp.ordnanceCost > ordnance) {
      return { ...w, readyLight: computeReadyLight(w, linkedSys) };
    }
    ordnance -= bp.ordnanceCost;
    firedWeaponCount += 1;
    if (bp.family !== 'beam' && bp.family !== 'bomb') {
      firedProjectileWeaponCount += 1;
    }

    if (bp.family === 'beam') {
      const targetRoom = defenderBp.rooms.find((r) => r.id === w.targetRoomId) ?? defenderBp.rooms[0]!;
      const sweep = defaultBeamSweep(
        defenderBp,
        defender.originX,
        defender.originY,
        targetRoom,
        bp.beamLengthPx,
        w.targetPoint,
        w.beamEndPoint ?? undefined,
      );
      beams.push({
        id: nextEntityId,
        sourceSide: side,
        targetSide,
        startPoint: sweep.start,
        endPoint: sweep.end,
        progress: 0,
        hullDamage: bp.hullDamage,
        shieldPierce: bp.shieldPierce,
        crewDamageHp: bp.crewDamageHp,
        fireChancePct: bp.fireChancePct,
        emptyRoomDoubleHull: bp.emptyRoomDoubleHull,
        struckRoomIds: [],
      });
      beamPrevProgress[nextEntityId] = 0;
      nextEntityId += 1;
      if (side === 'player') shotsFiredPlayer += 1;
      events.push({ tick: state.tick, kind: 'beam_fire', detail: `${side}:${bp.id}` });
    } else if (bp.family === 'bomb') {
      bombs.push({
        id: nextEntityId,
        sourceSide: side,
        targetSide,
        targetRoomId: w.targetRoomId,
        x: w.targetPoint.x,
        y: w.targetPoint.y,
        fuseSec: BOMB_FUSE_DURATION_SEC,
        maxFuseSec: BOMB_FUSE_DURATION_SEC,
        systemDamage: bp.systemDamage,
        ionDamage: bp.ionDamage,
        crewDamageHp: bp.crewDamageHp,
        fireChancePct: bp.fireChancePct,
        breachChancePct: bp.breachChancePct,
        stunChancePct: bp.stunChancePct,
        stunSec: bp.stunSec,
      });
      nextEntityId += 1;
      if (side === 'player') shotsFiredPlayer += 1;
    } else {
      const totalShots = bp.shots + bp.cosmeticDebrisShots;
      for (let s = 0; s < totalShots; s += 1) {
        let pt = w.targetPoint;
        let resolvedRoomId = w.targetRoomId;
        if (bp.family === 'flak_burst') {
          const ang = nextFloat(rng);
          rng = ang.rng;
          const rad = nextFloat(rng);
          rng = rad.rng;
          const rPx = Math.sqrt(rad.value) * bp.scatterRadiusPx;
          pt = {
            x: w.targetPoint.x + Math.cos(ang.value * Math.PI * 2) * rPx,
            y: w.targetPoint.y + Math.sin(ang.value * Math.PI * 2) * rPx,
          };
          if (s < bp.shots) {
            const struckRoom = defenderBp.rooms.find((rm) => {
              const rect = getRoomRectPx(defender.originX, defender.originY, rm);
              return pt.x >= rect.x && pt.x < rect.x + rect.w && pt.y >= rect.y && pt.y < rect.y + rect.h;
            });
            resolvedRoomId = struckRoom ? struckRoom.id : -1;
          }
        }
        pending.push({
          fireAtTick: bp.family === 'flak_burst' ? state.tick + s * 2 : state.tick + s * VOLLEY_STAGGER_TICKS,
          sourceSide: side,
          targetSide,
          slotIndex: w.slotIndex,
          blueprintId: bp.id,
          targetRoomId: resolvedRoomId,
          targetPoint: pt,
          cosmeticOnly: s >= bp.shots,
        });
      }
      events.push({ tick: state.tick, kind: 'volley_launch', detail: `${side}:${bp.id}` });
    }

    const keepTarget = side === 'enemy' || w.autoFire || state.globalAutoFire;
    const resetW: WeaponSlotState = {
      ...w,
      chargeSec: 0,
      recoilFrame: 12,
      targetRoomId: keepTarget ? w.targetRoomId : null,
      targetPoint: keepTarget ? w.targetPoint : null,
      beamEndPoint: keepTarget ? w.beamEndPoint : null,
    };
    return { ...resetW, readyLight: computeReadyLight(resetW, linkedSys) };
  });

  // Deduct 1s cloak penalty per projectile weapon fired while cloaked and refresh cloakedSec/dodge immediately
  let systems = attacker.systems;
  let cloakedSec = attacker.cloakedSec;
  if (firedProjectileWeaponCount > 0 && attacker.cloakedSec > 0) {
    const totalPenalty = firedProjectileWeaponCount * ACTIVE_SYSTEM_TIMINGS.cloaking.weaponFireDurationPenaltySec;
    systems = attacker.systems.map((s) => {
      if (s.id !== 'cloaking' || s.activeTimerSec <= 0) return s;
      const remaining = Math.max(0, s.activeTimerSec - totalPenalty);
      cloakedSec = remaining;
      return {
        ...s,
        activeTimerSec: remaining,
        cooldownTimerSec: remaining <= 0 ? ACTIVE_SYSTEM_TIMINGS.cloaking.cooldownSec : s.cooldownTimerSec,
      };
    });
  }

  attacker = { ...attacker, blueprintId: attackerBp.id, systems, weapons: afterLaunch, cloakedSec };
  attacker = { ...attacker, dodgePct: computeShipDodgePct(attacker) };
  if (firedWeaponCount > 0) {
    attacker = awardStationXp(attacker, 'weapons', 'weapons', firedWeaponCount);
  }
  const prevRecoilMap = state.hullRecoil ?? { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } };
  const sideRecoil = prevRecoilMap[side];
  const nextHullRecoil =
    firedWeaponCount > 0
      ? {
          ...prevRecoilMap,
          [side]: { prevX: sideRecoil.prevX, x: clamp(sideRecoil.x - attackerBp.facing * 1.1, -2.5, 2.5) },
        }
      : prevRecoilMap;

  return {
    ...state,
    ordnance: side === 'player' ? ordnance : state.ordnance,
    player: side === 'player' ? attacker : state.player,
    enemy: side === 'enemy' ? attacker : state.enemy,
    pendingVolleyShots: pending,
    beams,
    beamPrevProgressById: beamPrevProgress,
    hullRecoil: nextHullRecoil,
    bombs,
    nextEntityId,
    shotsFiredPlayer,
    rng,
  };
}

function emitDuePendingShots(state: SimState): SimState {
  if (state.pendingVolleyShots.length === 0) return state;
  const remaining: PendingVolleyShot[] = [];
  const projectiles: ProjectileEntityState[] = [...state.projectiles];
  let nextEntityId = state.nextEntityId;
  let shotsFiredPlayer = state.shotsFiredPlayer;
  let playerWeapons = [...state.player.weapons];
  let enemyWeapons = state.enemy ? [...state.enemy.weapons] : [];

  for (const shot of state.pendingVolleyShots) {
    if (shot.fireAtTick > state.tick) {
      remaining.push(shot);
      continue;
    }
    const attacker = shot.sourceSide === 'player' ? state.player : state.enemy;
    const defender = shot.targetSide === 'player' ? state.player : state.enemy;
    if (!attacker || attacker.hull <= 0 || !defender || defender.hull <= 0) continue;
    const attackerBp = getHullBlueprint(attacker.blueprintId);
    const wbp = getWeaponBlueprint(shot.blueprintId);
    if (wbp.family === 'beam') continue;
    const muzzle = getHardpointMuzzlePx(attackerBp, attacker.originX, attacker.originY, shot.slotIndex);
    const dx = shot.targetPoint.x - muzzle.x;
    const dy = shot.targetPoint.y - muzzle.y;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = wbp.projectileSpeedPxPerSec || 240;

    // Zero evasion roll at weapon launch — strictly deferred to shield / hullHitPlaneX crossing
    projectiles.push({
      id: nextEntityId,
      sourceSide: shot.sourceSide,
      targetSide: shot.targetSide,
      family: wbp.family,
      spriteSlotId: wbp.projectileSlotId ?? 'proj_laser_bolt',
      cosmeticOnly: shot.cosmeticOnly,
      pos: { prevX: muzzle.x, prevY: muzzle.y, x: muzzle.x, y: muzzle.y },
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      targetRoomId: shot.targetRoomId,
      targetPoint: shot.targetPoint,
      shieldPierce: wbp.shieldPierce,
      hullDamage: shot.cosmeticOnly ? 0 : wbp.hullDamage,
      systemDamage: shot.cosmeticOnly ? 0 : wbp.systemDamage,
      ionDamage: shot.cosmeticOnly ? 0 : wbp.ionDamage,
      crewDamageHp: shot.cosmeticOnly ? 0 : wbp.crewDamageHp,
      fireChancePct: shot.cosmeticOnly ? 0 : wbp.fireChancePct,
      breachChancePct: shot.cosmeticOnly ? 0 : wbp.breachChancePct,
      stunChancePct: shot.cosmeticOnly ? 0 : wbp.stunChancePct,
      stunSec: wbp.stunSec,
      emptyRoomDoubleHull: wbp.emptyRoomDoubleHull,
      interceptable: wbp.interceptableByDefenseDrone,
      crossedHitPlane: false,
      dodged: false,
    });
    nextEntityId += 1;
    if (shot.sourceSide === 'player' && !shot.cosmeticOnly) {
      shotsFiredPlayer += 1;
    }
    if (shot.sourceSide === 'player' && playerWeapons[shot.slotIndex]) {
      const prevSlot = playerWeapons[shot.slotIndex]!;
      playerWeapons[shot.slotIndex] = { ...prevSlot, recoilFrame: Math.max(prevSlot.recoilFrame, 8) };
    }
    if (shot.sourceSide === 'enemy' && enemyWeapons[shot.slotIndex]) {
      const prevSlot = enemyWeapons[shot.slotIndex]!;
      enemyWeapons[shot.slotIndex] = { ...prevSlot, recoilFrame: Math.max(prevSlot.recoilFrame, 8) };
    }
  }

  return {
    ...state,
    player: { ...state.player, weapons: playerWeapons },
    enemy: state.enemy ? { ...state.enemy, weapons: enemyWeapons } : null,
    projectiles,
    pendingVolleyShots: remaining,
    nextEntityId,
    shotsFiredPlayer,
  };
}

function applyIonDamageToSystem(sys: SystemSlotState, ionDamage: number): SystemSlotState {
  if (ionDamage <= 0) return sys;
  const addedSec = ionDamage * ACTIVE_SYSTEM_TIMINGS.shields.ionLockSecPerPoint;
  const ionLockSec = Math.min(ACTIVE_SYSTEM_TIMINGS.shields.ionMaxStackSec, sys.ionLockSec + addedSec);
  const cap = getOperationalCap(sys);
  const ionLockedBars = Math.min(cap, sys.ionLockedBars + ionDamage);
  const maxCommitted = Math.max(0, cap - ionLockedBars);
  const reactorPower = Math.min(sys.reactorPower, maxCommitted);
  const batteryPower = Math.min(sys.batteryPower, Math.max(0, maxCommitted - reactorPower));
  return { ...sys, ionLockSec, ionLockedBars, reactorPower, batteryPower };
}

function applyRoomImpact(
  state: SimState,
  targetSide: ShipSide,
  roomId: number,
  impactX: number,
  impactY: number,
  payload: {
    readonly hullDamage: number;
    readonly systemDamage: number;
    readonly ionDamage: number;
    readonly crewDamageHp: number;
    readonly fireChancePct: number;
    readonly breachChancePct: number;
    readonly stunChancePct: number;
    readonly stunSec: number;
    readonly emptyRoomDoubleHull: boolean;
  },
  events: SimEvent[],
): SimState {
  let ship = targetSide === 'player' ? state.player : state.enemy;
  if (!ship) return state;
  let rng = state.rng;
  let next = state;

  const sysIdx = ship.systems.findIndex((s) => s.roomId === roomId);
  const isEmptyRoom = sysIdx < 0;
  const hullDmg = payload.emptyRoomDoubleHull && isEmptyRoom ? payload.hullDamage * 2 : payload.hullDamage;
  const minHull = targetSide === 'player' && state.playtest.godMode ? 1 : 0;
  const hull = Math.max(minHull, ship.hull - hullDmg);

  const systems = ship.systems.map((s, idx) => {
    if (idx !== sysIdx) return s;
    let updated = s;
    if (payload.systemDamage > 0) {
      updated = {
        ...updated,
        damage: Math.min(updated.level, updated.damage + payload.systemDamage),
        repairProgress: 0,
      };
    }
    if (payload.ionDamage > 0) {
      updated = applyIonDamageToSystem(updated, payload.ionDamage);
    }
    return updated;
  });

  let spawnedFire = false;
  let spawnedBreach = false;
  const rooms = ship.rooms.map((rm) => {
    if (rm.id !== roomId) return rm;
    const pickIdx = nextInt(rng, 0, Math.max(0, rm.tiles.length - 1));
    rng = pickIdx.rng;
    const fireRoll = rollPercent(rng, payload.fireChancePct);
    rng = fireRoll.rng;
    const breachRoll = rollPercent(rng, payload.breachChancePct);
    rng = breachRoll.rng;
    const tiles = rm.tiles.map((t, i) => {
      if (i !== pickIdx.value) return t;
      let fire = t.fire;
      let breach = t.breach;
      if (breachRoll.hit) {
        breach = 100;
        spawnedBreach = true;
      }
      if (fireRoll.hit && breach <= 0 && rm.oxygenPct >= ATMOSPHERE_SPEC.fireExtinguishO2Pct) {
        fire = Math.max(fire, 70);
        spawnedFire = true;
      }
      return { ...t, fire, breach };
    });
    return { ...rm, tiles };
  });

  const damagedCrew = ship.crew.map((c) => {
    if (c.roomId !== roomId) return c;
    const minHp = targetSide === 'player' && state.playtest.godMode && c.owner === 'player' ? 1 : 0;
    let stunSec = c.stunSec;
    if (payload.stunChancePct > 0) {
      const stunRoll = rollPercent(rng, payload.stunChancePct);
      rng = stunRoll.rng;
      if (stunRoll.hit) {
        stunSec = Math.max(stunSec, payload.stunSec || 3);
      }
    } else if (payload.stunSec > 0) {
      stunSec = Math.max(stunSec, payload.stunSec);
    }
    return { ...c, hp: Math.max(minHp, c.hp - payload.crewDamageHp), stunSec };
  });
  const aliveCrew = damagedCrew.filter((c) => c.hp > 0);
  const fallenCrew = damagedCrew.filter((c) => c.hp <= 0);
  const resolvedCrew = processFallenCrew({ ...next, rng }, targetSide, aliveCrew, fallenCrew, events);
  next = resolvedCrew.state;

  const latestTargetShip = targetSide === 'player' ? next.player : next.enemy;
  ship = reconcileShipDerived(
    { ...ship, drones: latestTargetShip?.drones ?? ship.drones, hull, systems, rooms, crew: resolvedCrew.survivors },
    state.hazard,
    false,
  );
  const prevImpactRecoil = next.hullRecoil ?? { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } };
  const targetFacing = getHullBlueprint(ship.blueprintId).facing;
  const targetRecoil = prevImpactRecoil[targetSide];
  const nextImpactRecoil =
    hullDmg > 0
      ? {
          ...prevImpactRecoil,
          [targetSide]: {
            prevX: targetRecoil.prevX,
            x: clamp(targetRecoil.x - targetFacing * Math.min(2.25, 0.9 + hullDmg * 0.45), -2.5, 2.5),
          },
        }
      : prevImpactRecoil;
  next = {
    ...next,
    player: targetSide === 'player' ? ship : next.player,
    enemy: targetSide === 'enemy' ? ship : next.enemy,
    hullRecoil: nextImpactRecoil,
    shotsHitPlayer: targetSide === 'enemy' ? next.shotsHitPlayer + 1 : next.shotsHitPlayer,
    screenShakeTimerSec: hullDmg > 0 ? Math.max(next.screenShakeTimerSec, 0.16) : next.screenShakeTimerSec,
  };

  if (payload.ionDamage > 0) {
    next = withEffect(next, 'ion_spark', impactX, impactY, '', '#5aa9ff', 0.36);
    next = withEffect(next, 'text', impactX, impactY - 8, `ION ${payload.ionDamage}`, '#5aa9ff', 0.9);
  } else {
    next = withEffect(next, 'explosion', impactX, impactY, '', '#f2742c', 0.36);
    if (hullDmg > 0) {
      next = withEffect(next, 'text', impactX, impactY - 8, `-${hullDmg}`, '#ff6363', 0.9);
    } else if (payload.systemDamage > 0) {
      next = withEffect(next, 'text', impactX, impactY - 8, `SYS-${payload.systemDamage}`, '#f0b23a', 0.9);
    }
  }
  if (spawnedFire) {
    next = withEffect(next, 'text', impactX + 6, impactY - 16, 'FIRE', '#f2742c', 0.95);
  }
  if (spawnedBreach) {
    next = withEffect(next, 'text', impactX - 6, impactY - 16, 'BREACH', '#b47aff', 0.95);
  }
  return next;
}

export function segmentIntersectsRectClosed(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rect: PixelRect,
): boolean {
  const minX = rect.x;
  const maxX = rect.x + rect.w;
  const minY = rect.y;
  const maxY = rect.y + rect.h;
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;

  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  return (
    clip(-dx, x0 - minX) &&
    clip(dx, maxX - x0) &&
    clip(-dy, y0 - minY) &&
    clip(dy, maxY - y0) &&
    t0 <= t1
  );
}

function tickProjectiles(state: SimState, events: SimEvent[]): SimState {
  if (state.projectiles.length === 0) return state;
  let cur = state;
  const survivors: ProjectileEntityState[] = [];

  for (const raw of state.projectiles) {
    const prevX = raw.pos.x;
    const prevY = raw.pos.y;
    const x = prevX + raw.vx * DT;
    const y = prevY + raw.vy * DT;
    let proj: ProjectileEntityState = {
      ...raw,
      pos: { prevX, prevY, x, y },
    };

    if (x < 52 || x > 656 || y < 24 || y > 316) {
      continue;
    }

    const defender = proj.targetSide === 'player' ? cur.player : cur.enemy;
    if (!defender || defender.hull <= 0) continue;

    if (proj.cosmeticOnly) {
      const movingRight = proj.vx >= 0;
      const pastTarget = movingRight ? x >= proj.targetPoint.x : x <= proj.targetPoint.x;
      if (!pastTarget) survivors.push(proj);
      continue;
    }

    const boundary = defender.boundary;
    const hasOvershield = defender.overshieldHp > 0;
    const shielded = hasOvershield || (proj.shieldPierce < defender.shieldBubbles && defender.shieldBubbles > 0);
    const movingRight = proj.vx >= 0;

    if (!proj.crossedHitPlane && shielded) {
      const e = boundary.shieldEllipse;
      const nx = (x - e.cx) / e.rx;
      const ny = (y - e.cy) / e.ry;
      const insideEllipse = nx * nx + ny * ny <= 1;
      const crossedShieldPlane = movingRight
        ? prevX < boundary.shieldHitPlaneX && x >= boundary.shieldHitPlaneX
        : prevX > boundary.shieldHitPlaneX && x <= boundary.shieldHitPlaneX;

      if (insideEllipse || crossedShieldPlane) {
        const dodgeRoll = rollPercent(cur.rng, defender.dodgePct);
        cur = { ...cur, rng: dodgeRoll.rng };
        if (dodgeRoll.hit) {
          proj = { ...proj, crossedHitPlane: true, dodged: true };
          let nextDef = awardStationXp(defender, 'piloting', 'piloting', 1);
          nextDef = awardStationXp(nextDef, 'engines', 'engines', 1);
          cur = {
            ...cur,
            player: proj.targetSide === 'player' ? nextDef : cur.player,
            enemy: proj.targetSide === 'enemy' ? nextDef : cur.enemy,
            shotsDodgedPlayer: proj.targetSide === 'player' ? cur.shotsDodgedPlayer + 1 : cur.shotsDodgedPlayer,
            shotsDodgedEnemy: proj.targetSide === 'enemy' ? cur.shotsDodgedEnemy + 1 : cur.shotsDodgedEnemy,
          };
          cur = withEffect(cur, 'miss', x, y - 6, 'MISS', '#e6edf5', 0.85);
          events.push({ tick: cur.tick, kind: 'dodge_shield', detail: `${proj.targetSide}:${proj.id}` });
          survivors.push(proj);
          continue;
        }
        // Overshield absorbs any hit first (including piercing missiles)
        if (hasOvershield) {
          const absorbDmg = Math.max(1, proj.ionDamage > 0 ? proj.ionDamage * 2 : proj.hullDamage);
          const nextDef = { ...defender, overshieldHp: Math.max(0, defender.overshieldHp - absorbDmg) };
          cur = {
            ...cur,
            player: proj.targetSide === 'player' ? nextDef : cur.player,
            enemy: proj.targetSide === 'enemy' ? nextDef : cur.enemy,
          };
          cur = withEffect(cur, 'shield_ripple', x, y, '', '#7ae868', 0.34, { flipX: proj.targetSide === 'enemy' });
          cur = withEffect(cur, 'text', x, y - 10, 'OVSHLD', '#7ae868', 0.75);
          events.push({ tick: cur.tick, kind: 'overshield_absorb', detail: `${proj.targetSide}:${proj.id}` });
          continue;
        }
        // Shield absorbs impact
        let systems = defender.systems;
        if (proj.ionDamage > 0) {
          systems = defender.systems.map((s) =>
            s.id === 'shields' ? applyIonDamageToSystem(s, proj.ionDamage) : s,
          );
        }
        const nextDef = reconcileShipDerived(
          {
            ...defender,
            shieldBubbles: Math.max(0, defender.shieldBubbles - 1),
            systems,
          },
          cur.hazard,
          false,
        );
        cur = {
          ...cur,
          player: proj.targetSide === 'player' ? nextDef : cur.player,
          enemy: proj.targetSide === 'enemy' ? nextDef : cur.enemy,
        };
        cur = withEffect(cur, 'shield_ripple', x, y, '', '#49c6f2', 0.34, { flipX: proj.targetSide === 'enemy' });
        if (proj.ionDamage > 0) {
          cur = withEffect(cur, 'text', x, y - 10, `ION ${proj.ionDamage}`, '#5aa9ff', 0.85);
        }
        events.push({ tick: cur.tick, kind: 'shield_absorb', detail: `${proj.targetSide}:${proj.id}` });
        continue;
      }
    }

    if (!proj.crossedHitPlane && !shielded) {
      const crossedBow = movingRight
        ? prevX <= boundary.hullHitPlaneX && x >= boundary.hullHitPlaneX
        : prevX >= boundary.hullHitPlaneX && x <= boundary.hullHitPlaneX;
      if (crossedBow) {
        const dodgeRoll = rollPercent(cur.rng, defender.dodgePct);
        cur = { ...cur, rng: dodgeRoll.rng };
        if (dodgeRoll.hit) {
          proj = { ...proj, crossedHitPlane: true, dodged: true };
          let nextDef = awardStationXp(defender, 'piloting', 'piloting', 1);
          nextDef = awardStationXp(nextDef, 'engines', 'engines', 1);
          cur = {
            ...cur,
            player: proj.targetSide === 'player' ? nextDef : cur.player,
            enemy: proj.targetSide === 'enemy' ? nextDef : cur.enemy,
            shotsDodgedPlayer: proj.targetSide === 'player' ? cur.shotsDodgedPlayer + 1 : cur.shotsDodgedPlayer,
            shotsDodgedEnemy: proj.targetSide === 'enemy' ? cur.shotsDodgedEnemy + 1 : cur.shotsDodgedEnemy,
          };
          cur = withEffect(cur, 'miss', x, y - 6, 'MISS', '#e6edf5', 0.85);
          events.push({ tick: cur.tick, kind: 'dodge_hull', detail: `${proj.targetSide}:${proj.id}` });
          survivors.push(proj);
          continue;
        }
        proj = { ...proj, crossedHitPlane: true, dodged: false };
      }
    }

    if (proj.dodged) {
      survivors.push(proj);
      continue;
    }

    const reachedTarget = movingRight ? x >= proj.targetPoint.x : x <= proj.targetPoint.x;
    if (reachedTarget) {
      // Fallback bow dodge check if a projectile was injected directly past hitPlaneX
      if (!proj.crossedHitPlane) {
        const dodgeRoll = rollPercent(cur.rng, defender.dodgePct);
        cur = { ...cur, rng: dodgeRoll.rng };
        if (dodgeRoll.hit) {
          let nextDef = awardStationXp(defender, 'piloting', 'piloting', 1);
          nextDef = awardStationXp(nextDef, 'engines', 'engines', 1);
          cur = {
            ...cur,
            player: proj.targetSide === 'player' ? nextDef : cur.player,
            enemy: proj.targetSide === 'enemy' ? nextDef : cur.enemy,
            shotsDodgedPlayer: proj.targetSide === 'player' ? cur.shotsDodgedPlayer + 1 : cur.shotsDodgedPlayer,
            shotsDodgedEnemy: proj.targetSide === 'enemy' ? cur.shotsDodgedEnemy + 1 : cur.shotsDodgedEnemy,
          };
          cur = withEffect(cur, 'miss', x, y - 6, 'MISS', '#e6edf5', 0.85);
          events.push({ tick: cur.tick, kind: 'dodge_hull', detail: `${proj.targetSide}:${proj.id}` });
          survivors.push({ ...proj, crossedHitPlane: true, dodged: true });
          continue;
        }
      }
      if (proj.targetRoomId < 0) {
        cur = withEffect(cur, 'miss', x, y - 6, 'MISS', '#9aa8bd', 0.65);
        continue;
      }
      cur = applyRoomImpact(cur, proj.targetSide, proj.targetRoomId, proj.targetPoint.x, proj.targetPoint.y, proj, events);
      events.push({ tick: cur.tick, kind: 'hull_hit', detail: `${proj.targetSide}:r${proj.targetRoomId}` });
      continue;
    }

    survivors.push(proj);
  }

  return { ...cur, projectiles: survivors };
}

function tickBombs(state: SimState, events: SimEvent[]): SimState {
  if (state.bombs.length === 0) return state;
  let cur = state;
  const remaining: BombFuseEntity[] = [];
  for (const bomb of state.bombs) {
    const fuseSec = bomb.fuseSec - DT;
    if (fuseSec > 0) {
      remaining.push({ ...bomb, fuseSec });
      continue;
    }
    const defender = bomb.targetSide === 'player' ? cur.player : cur.enemy;
    if (!defender || defender.hull <= 0) continue;
    const dodgeRoll = rollPercent(cur.rng, defender.dodgePct);
    cur = { ...cur, rng: dodgeRoll.rng };
    if (dodgeRoll.hit) {
      let nextDef = awardStationXp(defender, 'piloting', 'piloting', 1);
      nextDef = awardStationXp(nextDef, 'engines', 'engines', 1);
      cur = {
        ...cur,
        player: bomb.targetSide === 'player' ? nextDef : cur.player,
        enemy: bomb.targetSide === 'enemy' ? nextDef : cur.enemy,
        shotsDodgedPlayer: bomb.targetSide === 'player' ? cur.shotsDodgedPlayer + 1 : cur.shotsDodgedPlayer,
        shotsDodgedEnemy: bomb.targetSide === 'enemy' ? cur.shotsDodgedEnemy + 1 : cur.shotsDodgedEnemy,
      };
      cur = withEffect(cur, 'miss', bomb.x, bomb.y - 6, 'MISS', '#e6edf5', 0.85);
      events.push({ tick: cur.tick, kind: 'dodge_hull', detail: `${bomb.targetSide}:bomb_${bomb.id}` });
      continue;
    }
    if (defender.overshieldHp > 0) {
      const absorbDmg = Math.max(1, bomb.systemDamage + bomb.ionDamage);
      const nextDef = { ...defender, overshieldHp: Math.max(0, defender.overshieldHp - absorbDmg) };
      cur = {
        ...cur,
        player: bomb.targetSide === 'player' ? nextDef : cur.player,
        enemy: bomb.targetSide === 'enemy' ? nextDef : cur.enemy,
      };
      cur = withEffect(cur, 'shield_ripple', bomb.x, bomb.y, '', '#7ae868', 0.34, { flipX: bomb.targetSide === 'enemy' });
      cur = withEffect(cur, 'text', bomb.x, bomb.y - 10, 'OVSHLD', '#7ae868', 0.75);
      continue;
    }
    cur = applyRoomImpact(cur, bomb.targetSide, bomb.targetRoomId, bomb.x, bomb.y, {
      hullDamage: 0,
      systemDamage: bomb.systemDamage,
      ionDamage: bomb.ionDamage,
      crewDamageHp: bomb.crewDamageHp,
      fireChancePct: bomb.fireChancePct,
      breachChancePct: bomb.breachChancePct,
      stunChancePct: bomb.stunChancePct,
      stunSec: bomb.stunSec,
      emptyRoomDoubleHull: false,
    }, events);
  }
  return { ...cur, bombs: remaining };
}

function tickBeams(state: SimState, events: SimEvent[]): SimState {
  if (state.beams.length === 0) {
    return state.beamPrevProgressById && Object.keys(state.beamPrevProgressById).length > 0
      ? { ...state, beamPrevProgressById: {} }
      : state;
  }
  let cur = state;
  const active: BeamSweepState[] = [];
  const beamPrevProgressById: Record<number, number> = {};

  for (const beam of state.beams) {
    const defender = beam.targetSide === 'player' ? cur.player : cur.enemy;
    if (!defender || defender.hull <= 0) continue;
    const prevProgress = beam.progress;
    const nextProgress = Math.min(1, prevProgress + DT / BEAM_SWEEP_DURATION_SEC);
    const sx = beam.startPoint.x + (beam.endPoint.x - beam.startPoint.x) * prevProgress;
    const sy = beam.startPoint.y + (beam.endPoint.y - beam.startPoint.y) * prevProgress;
    const ex = beam.startPoint.x + (beam.endPoint.x - beam.startPoint.x) * nextProgress;
    const ey = beam.startPoint.y + (beam.endPoint.y - beam.startPoint.y) * nextProgress;

    const effectiveShields = Math.max(0, defender.shieldBubbles - beam.shieldPierce);
    const effectiveDmg = Math.max(0, beam.hullDamage - effectiveShields);
    const struck = new Set<number>(beam.struckRoomIds);
    const bp = getHullBlueprint(defender.blueprintId);

    for (const room of bp.rooms) {
      if (struck.has(room.id)) continue;
      const rect = getRoomRectPx(defender.originX, defender.originY, room);
      if (segmentIntersectsRectClosed(sx, sy, ex, ey, rect)) {
        struck.add(room.id);
        const curDef = beam.targetSide === 'player' ? cur.player : cur.enemy;
        if (curDef && curDef.overshieldHp > 0) {
          const nextDef = { ...curDef, overshieldHp: Math.max(0, curDef.overshieldHp - Math.max(1, beam.hullDamage)) };
          cur = {
            ...cur,
            player: beam.targetSide === 'player' ? nextDef : cur.player,
            enemy: beam.targetSide === 'enemy' ? nextDef : cur.enemy,
          };
          cur = withEffect(cur, 'shield_ripple', ex, ey, '', '#7ae868', 0.25, { flipX: beam.targetSide === 'enemy' });
        } else if (effectiveDmg > 0 || (effectiveShields === 0 && (beam.fireChancePct > 0 || beam.crewDamageHp > 0))) {
          const center = getRoomCenterPx(defender.originX, defender.originY, room);
          const scaledCrewDmg =
            beam.hullDamage > 0 ? Math.round((beam.crewDamageHp * effectiveDmg) / beam.hullDamage) : beam.crewDamageHp;
          cur = applyRoomImpact(cur, beam.targetSide, room.id, center.x, center.y, {
            hullDamage: effectiveDmg,
            systemDamage: effectiveDmg,
            ionDamage: 0,
            crewDamageHp: scaledCrewDmg,
            fireChancePct: beam.fireChancePct,
            breachChancePct: 0,
            stunChancePct: 0,
            stunSec: 0,
            emptyRoomDoubleHull: beam.emptyRoomDoubleHull,
          }, events);
          events.push({ tick: cur.tick, kind: 'beam_room_hit', detail: `${beam.targetSide}:r${room.id}` });
        } else {
          cur = withEffect(cur, 'shield_ripple', ex, ey, '', '#49c6f2', 0.25, { flipX: beam.targetSide === 'enemy' });
        }
      }
    }

    if (nextProgress < 1) {
      beamPrevProgressById[beam.id] = prevProgress;
      active.push({ ...beam, progress: nextProgress, struckRoomIds: Array.from(struck) });
    }
  }

  return { ...cur, beams: active, beamPrevProgressById };
}

function tickEnemyAi(state: SimState, events: SimEvent[]): SimState {
  const enemy = state.enemy;
  if (!enemy || enemy.hull <= 0) return state;
  const timer = state.enemyMeta.aiDecisionTimerSec - DT;
  if (timer > 0) {
    return { ...state, enemyMeta: { ...state.enemyMeta, aiDecisionTimerSec: timer } };
  }

  let rng = state.rng;
  const playerBp = getHullBlueprint(state.player.blueprintId);
  const priorityRooms = playerBp.rooms.filter(
    (r) => r.systemId === 'shields' || r.systemId === 'weapons' || r.systemId === 'engines' || r.systemId === 'piloting' || r.systemId === 'oxygen',
  );
  const pool = priorityRooms.length > 0 ? priorityRooms : playerBp.rooms;

  const weapons = enemy.weapons.map((w) => {
    if (!w.powered || w.targetRoomId !== null) return w;
    const pick = nextInt(rng, 0, pool.length - 1);
    rng = pick.rng;
    const room = pool[pick.value]!;
    const center = getRoomCenterPx(state.player.originX, state.player.originY, room);
    const wbp = getWeaponBlueprint(w.blueprintId);
    if (wbp.family === 'beam') {
      const sweep = defaultBeamSweep(playerBp, state.player.originX, state.player.originY, room, wbp.beamLengthPx);
      return { ...w, targetRoomId: room.id, targetPoint: sweep.start, beamEndPoint: sweep.end };
    }
    return { ...w, targetRoomId: room.id, targetPoint: center, beamEndPoint: null };
  });

  // Repair & anti-boarder routing for idle enemy crew (respecting mind-control & locked doors)
  let updatedEnemy: ShipRenderSnapshot = { ...enemy, weapons };
  const enemyBp = getHullBlueprint(enemy.blueprintId);
  const boarderRoom = enemy.rooms.find((r) =>
    enemy.crew.some((c) => c.hp > 0 && c.roomId === r.id && isCrewHostileToShip(c, 'enemy')),
  );
  const urgentRoom =
    boarderRoom ??
    enemy.rooms.find((r) => {
      const sys = enemy.systems.find((s) => s.roomId === r.id);
      return r.tiles.some((t) => t.fire > 0 || t.breach > 0) || (sys !== undefined && sys.damage > 0);
    });
  if (urgentRoom) {
    const unlockedOpenDoors = enemy.doors.map((d) =>
      d.hackLocked || d.stasisLocked ? d : { ...d, open: true },
    );
    let chosenPath: readonly DoorStepInfo[] = [];
    const responder = enemy.crew.find((c) => {
      if (
        c.hp <= 25 ||
        c.owner !== 'enemy' ||
        c.mindControlledSec > 0 ||
        c.pathWaypoints.length > 0 ||
        c.roomId === urgentRoom.id ||
        c.action === 'fighting' ||
        c.action === 'repairing' ||
        c.action === 'extinguishing'
      ) {
        return false;
      }
      const openPath = findRoomPath(enemyBp, enemy.doors, c.roomId, urgentRoom.id, false, false, false);
      if (openPath.length > 0) {
        chosenPath = openPath;
        return true;
      }
      const planned = findRoomPath(enemyBp, unlockedOpenDoors, c.roomId, urgentRoom.id, false, false, true);
      if (planned.length > 0) {
        chosenPath = planned;
        return true;
      }
      return false;
    });
    if (responder) {
      const doorIdsToOpen = new Set(chosenPath.map((s) => s.doorId));
      const openedDoors = enemy.doors.map((d) =>
        doorIdsToOpen.has(d.id) && !d.hackLocked && !d.stasisLocked ? { ...d, open: true } : d,
      );
      updatedEnemy = issueCrewMove({ ...updatedEnemy, doors: openedDoors }, [responder.id], urgentRoom.id, 'enemy');
    }
  }

  let next: SimState = {
    ...state,
    rng,
    enemy: updatedEnemy,
    enemyMeta: { ...state.enemyMeta, aiDecisionTimerSec: 1.2 },
  };

  // Optional enemy active tactical system usage when installed on hostile hulls
  const eBat = findSystem(updatedEnemy, 'backup_battery');
  if (eBat && eBat.activeTimerSec <= 0 && eBat.cooldownTimerSec <= 0 && getOperationalCap(eBat) > 0) {
    next = activateBackupBattery(next, 'enemy', events);
  }
  const eCloak = findSystem(updatedEnemy, 'cloaking');
  const incomingToEnemy = next.projectiles.some((p) => p.targetSide === 'enemy' && !p.dodged && !p.crossedHitPlane);
  const playerNearlyReady =
    enemyBp.role === 'boss' &&
    next.player.weapons.some((w) => w.powered && w.effectiveCooldownSec > 0 && w.chargeSec / w.effectiveCooldownSec >= 0.8);
  if (eCloak && (incomingToEnemy || playerNearlyReady) && getEffectiveSystemPower(eCloak) > 0 && eCloak.activeTimerSec <= 0 && eCloak.cooldownTimerSec <= 0) {
    next = activateCloakForSide(next, 'enemy', events);
  }
  const eHck = findSystem(updatedEnemy, 'hacking');
  if (eHck && getEffectiveSystemPower(eHck) > 0 && eHck.activeTimerSec <= 0 && eHck.cooldownTimerSec <= 0) {
    const link = next.hackingState.enemy;
    if (!link && pool.length > 0) {
      next = activateHackingForSide(next, 'enemy', pool[0]!.id, events);
    } else if (link && link.phase === 'latched') {
      next = activateHackingForSide(next, 'enemy', undefined, events);
    }
  }
  const eMc = findSystem(updatedEnemy, 'mind_control');
  if (eMc && getEffectiveSystemPower(eMc) > 0 && eMc.activeTimerSec <= 0 && eMc.cooldownTimerSec <= 0) {
    const victim = next.player.crew.find(
      (c) => c.hp > 0 && c.owner === 'player' && c.mindControlledSec <= 0 && !SPECIES_SPECS[c.species].mindControlImmune,
    );
    if (victim) {
      next = activateMindControlForSide(next, 'enemy', victim.id, events);
    }
  }
  const curEnemy = next.enemy;
  const eTlp = curEnemy ? findSystem(curEnemy, 'teleporter') : undefined;
  if (
    curEnemy &&
    eTlp &&
    getEffectiveSystemPower(eTlp) > 0 &&
    eTlp.cooldownTimerSec <= 0 &&
    eTlp.ionLockSec <= 0 &&
    eTlp.hackedTimerSec <= 0
  ) {
    const isLowHpBoarder = (c: CrewEntityState): boolean => c.hp <= Math.max(25, c.maxHp * 0.3);
    const enemyBoarders = next.player.crew.filter(
      (c) => c.hp > 0 && c.owner === 'enemy' && c.mindControlledSec <= 0,
    );
    const woundedBoarder = enemyBoarders.find(isLowHpBoarder);
    if (woundedBoarder) {
      next = executeTeleport(next, 'enemy', 'recall', woundedBoarder.roomId, eTlp.roomId, events);
    } else if (enemyBoarders.length === 0 && !boarderRoom && pool.length > 0) {
      const ownedAboard = curEnemy.crew.filter(
        (c) => c.hp > 0 && c.owner === 'enemy' && c.mindControlledSec <= 0,
      );
      const tilePx = DISPLAY_CONTRACT.deckTilePx;
      const enRouteToPad = ownedAboard.filter((c) => {
        if (c.roomId === eTlp.roomId || c.pathWaypoints.length === 0) return false;
        const dest = c.pathWaypoints[c.pathWaypoints.length - 1]!;
        return findRoomAtPoint(enemyBp, curEnemy.originX, curEnemy.originY, dest.x, dest.y - 6, tilePx)?.id === eTlp.roomId;
      });
      const readyInPad = ownedAboard.filter(
        (c) =>
          c.roomId === eTlp.roomId &&
          !isLowHpBoarder(c) &&
          c.pathWaypoints.length === 0 &&
          c.stunSec <= 0 &&
          c.action !== 'fighting' &&
          c.action !== 'repairing' &&
          c.action !== 'extinguishing',
      );
      if (readyInPad.length > 0 && enRouteToPad.length === 0) {
        const targetPick = nextInt(next.rng, 0, pool.length - 1);
        const targetRoom = pool[targetPick.value]!;
        next = executeTeleport({ ...next, rng: targetPick.rng }, 'enemy', 'send', eTlp.roomId, targetRoom.id, events);
      } else if (readyInPad.length === 0 && enRouteToPad.length === 0 && !urgentRoom && next.player.cloakedSec <= 0) {
        const padRoom = enemyBp.rooms.find((r) => r.id === eTlp.roomId);
        const pilotingRoomId = findSystem(curEnemy, 'piloting')?.roomId ?? -1;
        const desiredSquad = padRoom ? Math.min(2, padRoom.cols * padRoom.rows, ownedAboard.length - 1) : 0;
        if (desiredSquad > 0) {
          const unlockedOpenDoors = curEnemy.doors.map((d) =>
            d.hackLocked || d.stasisLocked ? d : { ...d, open: true },
          );
          const candidates = ownedAboard
            .filter(
              (c) =>
                c.roomId !== eTlp.roomId &&
                !isLowHpBoarder(c) &&
                c.pathWaypoints.length === 0 &&
                c.stunSec <= 0 &&
                c.action !== 'fighting' &&
                c.action !== 'repairing' &&
                c.action !== 'extinguishing',
            )
            .sort((a, b) => {
              const aPilot = a.roomId === pilotingRoomId ? 1 : 0;
              const bPilot = b.roomId === pilotingRoomId ? 1 : 0;
              if (aPilot !== bPilot) return aPilot - bPilot;
              return getCrewCombatDamageMult(b.species) - getCrewCombatDamageMult(a.species);
            });
          const dispatchIds: string[] = [];
          const doorIdsToOpen = new Set<number>();
          for (const candidate of candidates) {
            if (dispatchIds.length >= desiredSquad) break;
            const openPath = findRoomPath(enemyBp, curEnemy.doors, candidate.roomId, eTlp.roomId, false, false, false);
            const path =
              openPath.length > 0 ? openPath : findRoomPath(enemyBp, unlockedOpenDoors, candidate.roomId, eTlp.roomId, false, false, true);
            if (path.length === 0) continue;
            dispatchIds.push(candidate.id);
            for (const step of path) {
              doorIdsToOpen.add(step.doorId);
            }
          }
          if (dispatchIds.length > 0) {
            const openedDoors = curEnemy.doors.map((d) =>
              doorIdsToOpen.has(d.id) && !d.hackLocked && !d.stasisLocked ? { ...d, open: true } : d,
            );
            next = {
              ...next,
              enemy: issueCrewMove({ ...curEnemy, doors: openedDoors }, dispatchIds, eTlp.roomId, 'enemy'),
            };
          }
        }
      }
    }
  }
  for (const dSlot of next.enemy?.drones ?? []) {
    if (!dSlot.powered && dSlot.destroyedCooldownSec <= 0) {
      next = setDroneSlotPower(next, 'enemy', dSlot.slotIndex, true, events);
    }
  }

  return next;
}

function tickEffectsAndOutcome(state: SimState, events: SimEvent[]): SimState {
  const effects = state.effects
    .map((fx) => ({
      ...fx,
      prevX: fx.x,
      prevY: fx.y,
      y: fx.y + fx.vy * DT,
      prevAgeSec: fx.ageSec,
      ageSec: fx.ageSec + DT,
    }))
    .filter((fx) => fx.ageSec < fx.durationSec);

  let rng = state.rng;
  const prevScreenShake: Point2 = state.screenShake;
  const screenShakeTimerSec = Math.max(0, state.screenShakeTimerSec - DT);
  let screenShake: Point2 = { x: 0, y: 0 };
  if (screenShakeTimerSec > 0) {
    const envelope = Math.min(1, screenShakeTimerSec / 0.16);
    const sx = nextInt(rng, -2, 2);
    rng = sx.rng;
    const sy = nextInt(rng, -2, 2);
    rng = sy.rng;
    screenShake = { x: sx.value * envelope, y: sy.value * envelope };
  }

  const statusBannerTimerSec = Math.max(0, state.statusBannerTimerSec - DT);
  let next: SimState = {
    ...state,
    rng,
    effects,
    prevScreenShake,
    screenShake,
    screenShakeTimerSec,
    statusBannerTimerSec,
  };

  if (next.mode === 'combat' && !next.victoryReward) {
    const enemy = next.enemy;
    const bossPhase = enemy ? getFlagshipPhaseFromBlueprintId(enemy.blueprintId) : null;

    // Sovereign Dreadnought Phase 3 destruction ALWAYS secures Campaign Victory — even if the player's
    // final boarders perish aboard the exploding Flagship on the decisive volley.
    if (enemy && bossPhase === 3 && enemy.hull <= 0) {
      return finalizeRunVictory(next, events, 'flagship_phase_3_destroyed');
    }

    const playerAliveCrew =
      next.player.crew.filter((c) => c.owner === 'player' && c.hp > 0).length +
      (enemy ? enemy.crew.filter((c) => c.owner === 'player' && c.hp > 0).length : 0) +
      next.cloneQueue.player.length;
    if ((next.player.hull <= 0 || playerAliveCrew === 0) && !next.playtest.godMode) {
      const defeatReason: 'hull' | 'crew' = next.player.hull <= 0 ? 'hull' : 'crew';
      return finalizeRunDefeat(next, defeatReason, events);
    }

    // Authentic Flagship rule: killing 100% of boss crew enables Automated AI Mode instead of crew-kill victory
    if (enemy && bossPhase !== null && enemy.hull > 0) {
      next = syncFlagshipAiFallback(next, events);
    }

    const currentEnemy = next.enemy;
    const enemyAliveCrew = countAliveEnemyCrew(next, currentEnemy);

    // Sovereign Dreadnought Phase 1 -> 2 and Phase 2 -> 3 retreat jumps inside Sector 8 Citadel chase
    if (currentEnemy && bossPhase !== null && bossPhase < 3 && currentEnemy.hull <= 0) {
      const nextPhase = (bossPhase + 1) as 2 | 3;
      const survivingCrew = snapshotSurvivingBossCrew(next, nextPhase);
      const aiActive = currentEnemy.aiFallbackActive || survivingCrew.length === 0;
      const defeatedPhases = Array.from(new Set([...next.flagship.defeatedPhases, bossPhase])).sort() as (1 | 2 | 3)[];
      const relocated = relocateFlagshipAfterPhaseDefeat(
        next.sectorMap,
        {
          ...next.flagship,
          defeatedPhases,
          crewInitialized: true,
          survivingCrew,
          aiFallbackActive: aiActive,
        },
        nextPhase,
      );
      const scrap = bossPhase === 1 ? 68 : 84;
      events.push({ tick: next.tick, kind: 'flagship_phase_cleared', detail: `phase${bossPhase}->phase${nextPhase}:crew=${survivingCrew.length}:ai=${aiActive ? 1 : 0}` });
      return {
        ...next,
        paused: true,
        speed: 0,
        prevScreenShake: { x: 0, y: 0 },
        screenShake: { x: 0, y: 0 },
        screenShakeTimerSec: 0,
        hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
        flagship: relocated,
        activeDrones: [],
        projectiles: [],
        bombs: [],
        beams: [],
        pendingVolleyShots: [],
        victoryReward: {
          enemyName: `${FLAGSHIP_SPEC.name.toUpperCase()} — PHASE ${bossPhase} BROKEN`,
          reason: 'flagship_phase_cleared',
          nextFlagshipPhase: nextPhase,
          scrap,
          fuel: 3,
          ordnance: 4,
          droneParts: 3,
          bonusNote:
            nextPhase === 2
              ? `UPPER WING SHEARED! PURSUE PHASE 2 (${relocated.baseAssaultCountdown !== null ? `BASE SIEGE ${relocated.baseAssaultCountdown}J` : `${relocated.jumpsToBase}J TO BASE`})`
              : `BOTH WINGS SHEARED! PURSUE PHASE 3 (${relocated.baseAssaultCountdown !== null ? `BASE SIEGE ${relocated.baseAssaultCountdown}J` : `${relocated.jumpsToBase}J TO BASE`})`,
        },
      };
    }

    // Trigger mid-fight surrender / slaver dilemma once when standard hostile hull drops <= 32%
    if (
      currentEnemy &&
      bossPhase === null &&
      currentEnemy.hull > 0 &&
      enemyAliveCrew > 0 &&
      !currentEnemy.aiFallbackActive &&
      !next.surrenderOffered &&
      !next.surrenderOffer &&
      currentEnemy.hull <= Math.max(2, Math.floor(currentEnemy.maxHull * 0.32))
    ) {
      const gen = generateSurrenderOffer(
        currentEnemy.displayName,
        next.sectorIndex,
        next.difficulty,
        next.enemyIsSlaver,
        next.rng,
      );
      events.push({ tick: next.tick, kind: 'surrender_offer', detail: `${currentEnemy.displayName}:slaver=${next.enemyIsSlaver ? 1 : 0}` });
      return {
        ...next,
        rng: gen.rng,
        paused: true,
        speed: 0,
        prevScreenShake: { x: 0, y: 0 },
        screenShake: { x: 0, y: 0 },
        screenShakeTimerSec: 0,
        hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
        surrenderOffered: true,
        surrenderOffer: gen.offer,
      };
    }
    if (currentEnemy && bossPhase === null && (currentEnemy.hull <= 0 || enemyAliveCrew === 0)) {
      const reason = currentEnemy.hull <= 0 ? 'hull_destroyed' : 'crew_eliminated';
      const tier = reason === 'crew_eliminated' ? 'high' : 'medium';
      const baseScrap = SECTOR_ECONOMY_SPEC.scrapMidBySector[tier][Math.min(7, next.sectorIndex)] ?? 18;
      const mult =
        SECTOR_ECONOMY_SPEC.difficultyScrapMultiplier[next.difficulty] *
        (next.installedAugmentIds.includes('salvage_arm') ? 1.1 : 1.0) *
        (reason === 'crew_eliminated' ? 1.25 : 1.0);
      const jitter = nextInt(next.rng, -3, 3);
      const fuelRoll = nextInt(jitter.rng, reason === 'crew_eliminated' ? 2 : 1, reason === 'crew_eliminated' ? 4 : 3);
      const ordRoll = nextInt(fuelRoll.rng, reason === 'crew_eliminated' ? 1 : 0, reason === 'crew_eliminated' ? 3 : 2);
      const dpRoll = nextInt(ordRoll.rng, reason === 'crew_eliminated' ? 1 : 0, reason === 'crew_eliminated' ? 2 : 0);
      let rngAfter = dpRoll.rng;
      let grantWeaponId: string | null = null;
      let grantDroneId: string | null = null;
      let grantAugmentId: string | null = null;
      let grantCrewSpecies: SpeciesId | null = null;
      let grantCrewCallsign: string | null = null;
      let bonusNote: string | undefined;

      // Intact-hull crew-kill yields high bonus gear/crew recovery odds (60% vs 8% hull destruction)
      const dropChance = reason === 'crew_eliminated' ? 60 : 8;
      const dropRoll = nextInt(rngAfter, 0, 99);
      rngAfter = dropRoll.rng;
      if (dropRoll.value < dropChance) {
        if (reason === 'crew_eliminated' && (next.enemyIsSlaver || dropRoll.value < 20)) {
          const spPool: readonly SpeciesId[] = ['vexil', 'chitin', 'basalt', 'aether', 'mycel', 'ferric'];
          const spPick = nextInt(rngAfter, 0, spPool.length - 1);
          const csPick = pickCaptiveCallsign(spPick.rng);
          rngAfter = csPick.rng;
          grantCrewSpecies = spPool[spPick.value] ?? 'vexil';
          grantCrewCallsign = csPick.callsign;
          bonusNote = `INTACT HULL BONUS: +${csPick.callsign.toUpperCase()} (${SPECIES_SPECS[grantCrewSpecies].displayName.toUpperCase()})`;
        } else {
          const drop = pickBonusGearDrop(rngAfter);
          rngAfter = drop.rng;
          grantWeaponId = drop.weaponId;
          grantDroneId = drop.droneId;
          grantAugmentId = drop.augmentId;
          const itemName = grantWeaponId
            ? getWeaponBlueprint(grantWeaponId).displayName
            : grantDroneId
              ? getDroneBlueprint(grantDroneId).displayName
              : grantAugmentId
                ? getAugmentSpec(grantAugmentId).displayName
                : '';
          bonusNote = `${reason === 'crew_eliminated' ? 'INTACT HULL' : 'SALVAGE'} DROP: +${itemName.toUpperCase()}`;
        }
      } else if (reason === 'crew_eliminated') {
        bonusNote = 'INTACT HULL BONUS: +25% HIGH-TIER SCRAP';
      }

      const scrap = Math.max(10, Math.round((baseScrap + jitter.value) * mult));
      events.push({ tick: next.tick, kind: 'victory', detail: `${currentEnemy.displayName}:${reason}:${scrap}` });
      next = {
        ...next,
        rng: rngAfter,
        paused: true,
        speed: 0,
        prevScreenShake: { x: 0, y: 0 },
        screenShake: { x: 0, y: 0 },
        screenShakeTimerSec: 0,
        hullRecoil: { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } },
        victoryReward: {
          enemyName: currentEnemy.displayName.toUpperCase(),
          reason,
          scrap,
          fuel: fuelRoll.value,
          ordnance: ordRoll.value,
          droneParts: dpRoll.value,
          bonusNote,
          grantWeaponId,
          grantDroneId,
          grantAugmentId,
          grantCrewSpecies,
          grantCrewCallsign,
        },
      };
    }
  }

  return next;
}

function advanceOneTick(state: SimState, events: SimEvent[]): SimState {
  if (state.mode !== 'combat' || state.victoryReward || state.surrenderOffer) {
    return tickEffectsAndOutcome(state, events);
  }

  const warpRate = state.enemy && state.enemy.hull > 0 ? computeWarpChargeRatePerSec(state.player) : 0;
  const warpChargeSec =
    !state.enemy || state.enemy.hull <= 0
      ? state.warpChargeRequiredSec
      : Math.min(state.warpChargeRequiredSec, state.warpChargeSec + warpRate * DT);
  const prevHullRecoil = state.hullRecoil ?? { player: { prevX: 0, x: 0 }, enemy: { prevX: 0, x: 0 } };
  const decayRecoil = (v: number): number => (Math.abs(v) < 0.08 ? 0 : v * 0.72);
  let cur: SimState = {
    ...state,
    tick: state.tick + 1,
    warpChargeSec,
    weaponPrevRecoil: {
      player: state.player.weapons.map((w) => w.recoilFrame),
      enemy: state.enemy ? state.enemy.weapons.map((w) => w.recoilFrame) : [],
    },
    hullRecoil: {
      player: { prevX: prevHullRecoil.player.x, x: decayRecoil(prevHullRecoil.player.x) },
      enemy: { prevX: prevHullRecoil.enemy.x, x: decayRecoil(prevHullRecoil.enemy.x) },
    },
  };

  // 1. Systems, ion timers, cloaking timers & shields recharge
  cur = {
    ...cur,
    player: tickShipSystemsAndShields(cur.player, cur.hazard),
    enemy: cur.enemy ? tickShipSystemsAndShields(cur.enemy, cur.hazard) : null,
  };

  // 2. Atmosphere, venting, open-door equalization, stasis timers, fires & breaches
  const pAtmo = tickAtmosphereAndFires(cur.player, cur.playerMeta, isHackingPoweredAndLatched(cur, 'enemy'), cur.rng, cur.playtest.godMode);
  cur = { ...cur, player: pAtmo.ship, playerMeta: pAtmo.meta, rng: pAtmo.rng };
  if (cur.enemy) {
    const eAtmo = tickAtmosphereAndFires(cur.enemy, cur.enemyMeta, isHackingPoweredAndLatched(cur, 'player'), cur.rng);
    cur = { ...cur, enemy: eAtmo.ship, enemyMeta: eAtmo.meta, rng: eAtmo.rng };
  }

  // 2B. Hacking pod flight & targeted system pulse disruption
  cur = tickHackingLinks(cur, events);

  // 3. Crew pathfinding, traits, combat, death bursts, fire suppression, breach patching, repair & Medbay
  cur = tickCrewForSide(cur, 'player', cur.playtest.godMode, events);
  if (cur.enemy) {
    cur = tickCrewForSide(cur, 'enemy', false, events);
  }

  // 3B. Clone Bay auto-revival queue & 3s power-loss DNA grace buffer
  cur = tickCloneBay(cur, events);

  // 3C. Orbital & interior drones (combat, beam, defense I/II intercept, overshield, hull/sys repair, boarding)
  cur = tickDrones(cur, events);

  // 3D. Sync Mycel telepathic & sensor/boarder/hacking room visibility
  cur = recomputeRoomVisibility(cur);

  // 4. Enemy tactical AI
  cur = tickEnemyAi(cur, events);

  // 5. Weapons charging, Volley-Sync launch & staggered shots emission
  cur = tickWeaponsAndLaunch(cur, 'player', events);
  cur = tickWeaponsAndLaunch(cur, 'enemy', events);
  cur = emitDuePendingShots(cur);

  // 6. Projectiles (overshield, shield ellipse & hullHitPlaneX bow-crossing dodge), bombs & beams
  cur = tickProjectiles(cur, events);
  cur = tickBombs(cur, events);
  cur = tickBeams(cur, events);

  // 6B. Active environmental hazards & Sovereign Dreadnought Phase 2/3 Power Surges
  cur = tickEnvironmentalHazard(cur, events);
  cur = tickFlagshipSurge(cur, events);

  // 7. Timed VFX, shake & victory/defeat check
  cur = tickEffectsAndOutcome(cur, events);
  return cur;
}

export function stepSim(
  state: SimState,
  commands: readonly Wave1Command[],
  advanceTick: boolean = !state.paused,
): { readonly state: SimState; readonly events: readonly SimEvent[] } {
  const events: SimEvent[] = [];
  let cur = state;
  for (const cmd of commands) {
    cur = applySingleCommand(cur, cmd, events);
  }
  // Ensure `SYSTEM_IDS` binding stays referenced cleanly for contract order parity
  if (advanceTick && !cur.paused && SYSTEM_IDS.length > 0) {
    cur = advanceOneTick(cur, events);
  }
  return { state: cur, events };
}
