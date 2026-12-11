/**
 * IRON VECTOR (`krunked-ftl`) — Pure Fixed-60-Hz Deterministic Simulation Reducer.
 *
 * Headless purity: imports strictly from `../contracts` and sibling `src/sim/*`.
 * Contains zero DOM, canvas, audio, network, or non-deterministic clock/RNG references.
 */

import {
  ACTIVE_SYSTEM_TIMINGS,
  ATMOSPHERE_SPEC,
  CONSUMABLE_PRICES,
  CREW_SKILL_XP_THRESHOLDS,
  DISPLAY_CONTRACT,
  ENGINE_DODGE_PCT_BY_POWER,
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
  computeHitBoundary,
  computeShipLayoutOrigin,
  getHardpointMuzzlePx,
  getHullBlueprint,
  getRoomCenterPx,
  getRoomRectPx,
  getTileFootPointPx,
  getWeaponBlueprint,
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
  SECTOR_MAP_BOUNDS,
  computeFleetPursuitPreview,
  generateSectorMap,
  generateStoreInventory,
} from './sectorMap';
import { createRng, nextFloat, nextInt, rollPercent } from './rng';
import type {
  BombFuseEntity,
  PendingVolleyShot,
  ShipRuntimeMeta,
  SimEvent,
  SimState,
  StorePurchaseKind,
  VisualEffectKind,
  VisualEffectState,
  Wave1Command,
} from './state';

const DT = SIM_CLOCK.fixedDtSec;
const VOLLEY_STAGGER_TICKS = 11;
const BEAM_SWEEP_DURATION_SEC = 0.72;
const BOMB_FUSE_DURATION_SEC = 0.8;
const EPS = 1e-9;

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

function addCrewXp(crew: CrewEntityState, skill: CrewSkillId, amount: number): CrewEntityState {
  if (amount <= 0) return crew;
  return {
    ...crew,
    xp: {
      ...crew.xp,
      [skill]: crew.xp[skill] + amount,
    },
  };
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
  const base = sys.reactorPower + sys.batteryPower + sys.crewBonusPower;
  return Math.min(cap, Math.max(sys.crewBonusPower, base));
}

function getEffectiveReactor(ship: ShipRenderSnapshot, hazard: HazardKind): number {
  return hazard === 'ion_storm' ? Math.floor(ship.reactorTotal / 2) : ship.reactorTotal;
}

function findSystem(ship: ShipRenderSnapshot, id: SystemId): SystemSlotState | undefined {
  return ship.systems.find((s) => s.id === id);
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
  const engPower = engines ? clamp(getEffectiveSystemPower(engines), 0, ENGINE_DODGE_PCT_BY_POWER.length - 1) : 0;
  const pilotCrew =
    piloting?.mannedByCrewId ? ship.crew.find((c) => c.id === piloting.mannedByCrewId && c.hp > 0) : undefined;
  const engCrew =
    engines?.mannedByCrewId ? ship.crew.find((c) => c.id === engines.mannedByCrewId && c.hp > 0) : undefined;

  let baseDodge: number = ENGINE_DODGE_PCT_BY_POWER[engPower] ?? 0;
  if (pilotCrew && pilotCap > 0) {
    baseDodge += MANNED_STATION_BONUSES.dodgePctByRank[getSkillRank(pilotCrew, 'piloting')];
    if (engCrew && engPower > 0) {
      baseDodge += MANNED_STATION_BONUSES.dodgePctByRank[getSkillRank(engCrew, 'engines')];
    }
  } else {
    const retention = MANNED_STATION_BONUSES.autopilotRetentionByLevel[clamp(pilotCap, 0, 3)] ?? 0;
    baseDodge = Math.round(baseDodge * retention);
  }

  const cloakBonus = ship.cloakedSec > 0 ? ACTIVE_SYSTEM_TIMINGS.cloaking.dodgeBonusPct : 0;
  if (pilotCap <= 0 && ship.cloakedSec <= 0) return 0;
  return baseDodge + cloakBonus;
}

function computeReadyLight(w: WeaponSlotState, wpnSys: SystemSlotState | undefined): WeaponReadyLightState {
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

  // 1. Update Aether crew bonus power & clamp reactorPower within operationalCap
  let usedReactor = 0;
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
    const crewBonusPower = spec.isSubsystem ? 0 : Math.min(cap, aetherCount);
    let reactorPower = spec.isSubsystem ? 0 : clamp(sys.reactorPower, 0, Math.max(0, cap - crewBonusPower));
    if (usedReactor + reactorPower > effectiveReactor) {
      reactorPower = Math.max(0, effectiveReactor - usedReactor);
    }
    usedReactor += reactorPower;

    // Validate manning crew still present, alive, and not fighting/repairing/extinguishing
    const room = ship.rooms.find((r) => r.id === sys.roomId);
    const roomHasHazard = room ? room.tiles.some((t) => t.fire > 0 || t.breach > 0) : false;
    const roomHasHostile = ship.crew.some((c) => c.hp > 0 && c.roomId === sys.roomId && isCrewHostileToShip(c, ship.side));
    let mannedByCrewId: string | null = null;
    if (spec.mannable && cap > 0 && !roomHasHazard && !roomHasHostile) {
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
      reactorPower,
      mannedByCrewId,
    };
  });

  const reactorFree = Math.max(0, effectiveReactor - usedReactor);
  const wpnSys = systemsStep1.find((s) => s.id === 'weapons');
  const wpnPower = wpnSys ? getEffectiveSystemPower(wpnSys) : 0;

  // 2. Reconcile weapon slots power budget
  const weaponsMut = ship.weapons.map((w) => ({ ...w }));
  let usedWpn = weaponsMut.reduce((sum, w) => sum + (w.powered ? getWeaponBlueprint(w.blueprintId).power : 0), 0);

  if (autoPowerWeapons && usedWpn < wpnPower) {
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
  for (let i = weaponsMut.length - 1; i >= 0 && usedWpn > wpnPower; i -= 1) {
    const w = weaponsMut[i]!;
    if (w.powered) {
      const cost = getWeaponBlueprint(w.blueprintId).power;
      weaponsMut[i] = { ...w, powered: false };
      usedWpn -= cost;
    }
  }

  const intermediate: ShipRenderSnapshot = {
    ...ship,
    systems: systemsStep1,
    reactorFree,
  };

  const reloadMult = getWeaponReloadMultiplier(intermediate);
  const weaponsFinal = weaponsMut.map((w) => {
    const bp = getWeaponBlueprint(w.blueprintId);
    const effectiveCooldownSec = bp.cooldownSec / reloadMult;
    const clampedCharge = Math.min(w.chargeSec, effectiveCooldownSec);
    const nextW: WeaponSlotState = {
      ...w,
      effectiveCooldownSec,
      chargeSec: clampedCharge,
    };
    return {
      ...nextW,
      readyLight: computeReadyLight(nextW, wpnSys),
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
  const boundary = computeHitBoundary(side, blueprint, origin.x, origin.y);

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
    'engines',
    'oxygen',
    'medbay',
    'cloaking',
    'drones',
    'piloting',
    'sensors',
    'doors',
    'backup_battery',
  ];

  for (const sysId of allocationOrder) {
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
          : sysId === 'medbay'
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
    drones: [],
    crew,
    aiFallbackActive: false,
  };

  return reconcileShipDerived(baseShip, 'none', true);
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

export function createInitialSimState(seed: number = 0x51a7f00d, difficulty: DifficultyId = 'standard'): SimState {
  const rng0 = createRng(seed);
  const { map: sectorMap, rng: rng1 } = generateSectorMap(0, rng0);

  // Start Vanguard Mk.I with 8/8 reactor allocated: SHD 2, WPN 3 (both weapons armed), ENG 2, O2 1
  const player = buildShipFromBlueprint('player', VANGUARD_A_BLUEPRINT, false, {
    shields: 2,
    weapons: 3,
    engines: 2,
    oxygen: 1,
    medbay: 0,
  });
  const enemy = buildShipFromBlueprint('enemy', CORSAIR_RAIDER_BLUEPRINT, false);

  // Pre-seed starting battle stations from spawn positions so Recall works immediately
  const initialBindings: BattleStationBinding[] = player.crew.map((c) => ({
    crewId: c.id,
    roomId: c.roomId,
    tileIndex: c.tileIndex,
  }));

  return {
    tick: 0,
    mode: 'combat',
    difficulty,
    isBossEncounter: false,
    paused: false,
    speed: 1,
    activeSpeed: 1,
    sectorIndex: 0,
    encounterIndex: 0,
    scrap: SECTOR_ECONOMY_SPEC.startingScrapByDifficulty[difficulty] + 25,
    fuel: VANGUARD_A_BLUEPRINT.startFuel,
    ordnance: VANGUARD_A_BLUEPRINT.startOrdnance,
    droneParts: VANGUARD_A_BLUEPRINT.startDroneParts,
    globalAutoFire: false,
    hazard: 'none',
    hazardWarningRatio: 0,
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
    screenShake: { x: 0, y: 0 },
    screenShakeTimerSec: 0,
    selectedCrewIds: player.crew[0] ? [player.crew[0].id] : [],
    selectedWeaponSlot: null,
    victoryReward: null,
    sectorMap,
    store: null,
    statusBanner: 'CONTACT: CORSAIR RAIDER - SELECT WEAPON [1-2] TO TARGET',
    statusBannerTimerSec: 4.5,
    rng: rng1,
    nextEntityId: 1,
    shotsFiredPlayer: 0,
    shotsHitPlayer: 0,
    shotsDodgedPlayer: 0,
    shotsDodgedEnemy: 0,
  };
}

function withEffect(
  state: SimState,
  kind: VisualEffectKind,
  x: number,
  y: number,
  text: string,
  color: string,
  durationSec: number,
  opts?: { readonly vy?: number; readonly flipX?: boolean },
): SimState {
  const fx: VisualEffectState = {
    id: state.nextEntityId,
    kind,
    x,
    y,
    vy: opts?.vy ?? (kind === 'text' || kind === 'miss' ? -16 : 0),
    flipX: opts?.flipX ?? false,
    text,
    color,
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

  if (delta === 1) {
    if (sys.cooldownTimerSec > 0 || sys.activeTimerSec > 0) return state;
    if (sys.ionLockSec > 0 && sys.reactorPower >= Math.max(0, cap - sys.ionLockedBars)) return state;
    if (sys.reactorPower + sys.batteryPower + sys.crewBonusPower >= cap) return state;
    if (state.player.reactorFree <= 0) return state;
    nextReactor += 1;
  } else {
    if (sys.cooldownTimerSec > 0 || sys.activeTimerSec > 0) return state;
    if (sys.ionLockSec > 0 && sys.reactorPower <= sys.ionLockedBars) return state;
    if (sys.reactorPower <= 0) return state;
    nextReactor -= 1;
  }

  const systems = state.player.systems.map((s) =>
    s.id === systemId ? { ...s, reactorPower: nextReactor } : s,
  );
  const player = reconcileShipDerived(
    { ...state.player, systems },
    state.hazard,
    systemId === 'weapons' && delta === 1,
  );
  return { ...state, player };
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
    const freed = Math.min(wpnSys.reactorPower, bp.power);
    const systems =
      wpnSys.ionLockSec > 0
        ? state.player.systems
        : state.player.systems.map((s) =>
            s.id === 'weapons' ? { ...s, reactorPower: Math.max(0, s.reactorPower - freed) } : s,
          );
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
  if (deficit > state.player.reactorFree) {
    return setBanner(state, `NEED ${deficit} FREE REACTOR PWR`, 2.0);
  }
  const systems = state.player.systems.map((s) =>
    s.id === 'weapons' ? { ...s, reactorPower: s.reactorPower + deficit } : s,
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

function issueCrewMove(
  ship: ShipRenderSnapshot,
  crewIds: readonly string[],
  targetRoomId: number,
  ownerFilter: ShipSide,
): ShipRenderSnapshot {
  const bp = getHullBlueprint(ship.blueprintId);
  const targetRoom = bp.rooms.find((r) => r.id === targetRoomId);
  if (!targetRoom) return ship;

  const movingSet = new Set(crewIds);
  const claimedTiles: number[] = ship.crew
    .filter((c) => c.hp > 0 && c.owner === ownerFilter && !movingSet.has(c.id) && c.roomId === targetRoomId)
    .map((c) => c.tileIndex);

  const crew = ship.crew.map((member) => {
    if (!movingSet.has(member.id) || member.hp <= 0 || member.owner !== ownerFilter) return member;
    if (member.mindControlledSec > 0) return member;
    const hostileToShip = isCrewHostileToShip(member, ship.side);
    const tileIndex = pickFreeTileInRoom(targetRoom, claimedTiles, true);
    claimedTiles.push(tileIndex);
    const waypoints = buildCrewWaypoints(
      bp,
      ship.doors,
      ship.originX,
      ship.originY,
      member.roomId,
      targetRoomId,
      tileIndex,
      hostileToShip,
    );
    if (waypoints.length === 0) return member;
    return {
      ...member,
      tileIndex,
      pathWaypoints: waypoints,
      action: 'walking' as CrewActionState,
    };
  });

  return { ...ship, crew };
}

function resetPlayerForNewBeacon(state: SimState): SimState {
  const bp = getHullBlueprint(state.player.blueprintId);
  const systems = state.player.systems.map((s) => ({
    ...s,
    ionLockSec: 0,
    ionLockedBars: 0,
    activeTimerSec: 0,
    cooldownTimerSec: 0,
  }));
  const weapons = state.player.weapons.map((w) => ({
    ...w,
    chargeSec: 0,
    targetRoomId: null,
    targetPoint: null,
    beamEndPoint: null,
    recoilFrame: 0,
  }));
  const crew = state.player.crew.filter((c) => !isCrewHostileToShip(c, 'player') && c.hp > 0);
  const shdSys = systems.find((s) => s.id === 'shields');
  const maxBubbles = shdSys ? Math.floor(getEffectiveSystemPower(shdSys) / 2) : 0;
  const player = reconcileShipDerived(
    {
      ...state.player,
      blueprintId: bp.id,
      systems,
      weapons,
      crew,
      shieldBubbles: maxBubbles,
      shieldRechargeRatio: 0,
      cloakedSec: 0,
    },
    state.hazard,
    false,
  );
  return {
    ...state,
    player,
    playerMeta: emptyMeta(),
    enemyMeta: emptyMeta(),
    projectiles: [],
    bombs: [],
    beams: [],
    pendingVolleyShots: [],
    effects: [],
    victoryReward: null,
    selectedWeaponSlot: null,
  };
}

function spawnBattle(state: SimState, hullId: string, sectorIndex: number, hazard: HazardKind = 'none'): SimState {
  const base = resetPlayerForNewBeacon({ ...state, sectorIndex, hazard, store: null });
  const enemyBp = getHullBlueprint(hullId);
  const rawEnemy = buildShipFromBlueprint('enemy', enemyBp, false);
  const hullScale = Math.min(8, sectorIndex * 2);
  const enemy: ShipRenderSnapshot = {
    ...rawEnemy,
    hull: rawEnemy.maxHull + hullScale,
    maxHull: rawEnemy.maxHull + hullScale,
  };
  return setBanner(
    {
      ...base,
      mode: 'combat',
      paused: false,
      speed: base.activeSpeed,
      enemy,
    },
    `ENGAGING ${enemy.displayName.toUpperCase()} [SECTOR ${sectorIndex + 1}]`,
    3.5,
  );
}

function openStoreForBeacon(state: SimState, beaconId: string, hazard: HazardKind = 'none'): SimState {
  const base = resetPlayerForNewBeacon({ ...state, hazard, enemy: null });
  const inv = generateStoreInventory(beaconId, base.sectorIndex, base.rng);
  return setBanner(
    {
      ...base,
      mode: 'store',
      store: inv.store,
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

function advanceSectorPursuit(
  map: SectorMapState,
  hazard: HazardKind,
  destId?: string,
): SectorMapState {
  const advance =
    hazard === 'nebula'
      ? Math.round(map.pursuit.advancePerJumpPx * map.pursuit.nebulaAdvanceMultiplier)
      : map.pursuit.advancePerJumpPx;
  const nextFrontX = map.pursuit.currentFrontX + advance;
  const updatedNodes = map.nodes.map((n) => ({
    ...n,
    visited: n.visited || (destId !== undefined && n.id === destId),
    overtaken: n.overtaken || n.x <= nextFrontX,
  }));
  return {
    ...map,
    currentBeaconId: destId ?? map.currentBeaconId,
    hoveredBeaconId: null,
    nodes: updatedNodes,
    pursuit: computeFleetPursuitPreview(updatedNodes, nextFrontX, SECTOR_MAP_BOUNDS.advancePerJumpPx),
  };
}

function applyEmergencyDistressWait(state: SimState): SimState {
  if (state.fuel > 0 || state.victoryReward || (state.enemy && state.enemy.hull > 0)) {
    return state;
  }
  const current = state.sectorMap.nodes.find((n) => n.id === state.sectorMap.currentBeaconId);
  if (!current) return state;
  if (hasUsableFuelStore(state)) {
    return setBanner({ ...state, mode: 'store' }, 'NO FUEL - BUY FUEL AT DOCKED STORE', 2.4);
  }

  const updatedMap = advanceSectorPursuit(state.sectorMap, current.hazard);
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

function applyJumpToBeacon(state: SimState, beaconId: string): SimState {
  const map = state.sectorMap;
  const current = map.nodes.find((n) => n.id === map.currentBeaconId);
  const dest = map.nodes.find((n) => n.id === beaconId);
  if (!current || !dest || dest.id === current.id) return state;
  if (!current.neighborIds.includes(dest.id)) {
    return setBanner(state, 'OUTSIDE JUMP RADIUS', 2.0);
  }
  if (state.fuel <= 0) {
    return applyEmergencyDistressWait(state);
  }

  // Exit beacon advances to next sector
  if (dest.isExit) {
    const nextSector = state.sectorIndex + 1;
    const generated = generateSectorMap(nextSector, state.rng);
    const nextEncounter = state.encounterIndex + 1;
    const nextBp = pickEnemyBlueprintForEncounter(nextEncounter, nextSector);
    return spawnBattle(
      {
        ...state,
        fuel: state.fuel - 1,
        sectorIndex: nextSector,
        encounterIndex: nextEncounter,
        sectorMap: generated.map,
        rng: generated.rng,
      },
      nextBp.id,
      nextSector,
      'none',
    );
  }

  const updatedMap = advanceSectorPursuit(map, dest.hazard, dest.id);

  const afterFuel: SimState = {
    ...state,
    fuel: state.fuel - 1,
    sectorMap: updatedMap,
  };

  if (dest.hasStore && !dest.visited) {
    return openStoreForBeacon(afterFuel, dest.id, dest.hazard);
  }
  if (dest.hasStore && dest.visited) {
    return openStoreForBeacon(afterFuel, dest.id, dest.hazard);
  }
  if (dest.hasDistress && !dest.visited) {
    const scrapMid = SECTOR_ECONOMY_SPEC.scrapMidBySector.medium[Math.min(7, state.sectorIndex)] ?? 18;
    const bonusRoll = nextInt(afterFuel.rng, -3, 8);
    const clean = resetPlayerForNewBeacon({ ...afterFuel, hazard: dest.hazard, enemy: null, rng: bonusRoll.rng });
    return {
      ...clean,
      mode: 'combat',
      victoryReward: {
        enemyName: 'DRIFTING BEACON',
        reason: 'distress_salvage',
        scrap: scrapMid + bonusRoll.value,
        fuel: 2,
        ordnance: 1,
        droneParts: 0,
      },
    };
  }
  if (dest.visited && !dest.overtaken) {
    const clean = resetPlayerForNewBeacon({ ...afterFuel, hazard: dest.hazard, enemy: null });
    return setBanner({ ...clean, mode: 'combat' }, 'BEACON CLEAR - READY TO JUMP', 2.5);
  }

  const nextEncounter = state.encounterIndex + 1;
  const enemyBp = dest.overtaken
    ? getHullBlueprint('corsair_cruiser')
    : pickEnemyBlueprintForEncounter(nextEncounter, state.sectorIndex);
  return spawnBattle(
    { ...afterFuel, encounterIndex: nextEncounter },
    enemyBp.id,
    state.sectorIndex,
    dest.hazard,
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
        return setBanner(state, 'WEAPON BAYS FULL [4/4]', 2.0);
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
    case 'system': {
      const offer = store.systems[item.index];
      if (!offer || offer.sold || state.scrap < offer.cost) return state;
      if (findSystem(state.player, offer.systemId)) return state;
      const hullBp = getHullBlueprint(state.player.blueprintId);
      const usedRooms = new Set(state.player.systems.map((s) => s.roomId));
      const emptyRoom = hullBp.rooms.find((r) => !usedRooms.has(r.id) && r.id === 6) ?? hullBp.rooms.find((r) => !usedRooms.has(r.id));
      if (!emptyRoom) return state;
      const spec = SYSTEM_PARITY_TABLE[offer.systemId];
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
    case 'upgrade_reactor': {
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
    case 'upgrade_system': {
      const sys = findSystem(state.player, item.systemId);
      if (!sys) return state;
      const spec = SYSTEM_PARITY_TABLE[item.systemId];
      if (sys.level >= spec.maxPower) return state;
      const cost = spec.stepUpgradeCosts[sys.level - 1];
      if (cost === undefined || state.scrap < cost) return state;
      const systems = state.player.systems.map((s) =>
        s.id === item.systemId ? { ...s, level: s.level + 1 } : s,
      );
      const player = reconcileShipDerived({ ...state.player, systems }, state.hazard, false);
      return setBanner(
        { ...state, scrap: state.scrap - cost, player },
        `${spec.label.toUpperCase()} UPGRADED TO L${sys.level + 1}`,
        1.8,
      );
    }
  }
}

function spawnBoarderInRoom(state: SimState, species: SpeciesId, roomId: number): SimState {
  const bp = getHullBlueprint(state.player.blueprintId);
  const room = bp.rooms.find((r) => r.id === roomId) ?? bp.rooms.find((r) => r.systemId === 'shields') ?? bp.rooms[0]!;
  const used = state.player.crew.filter((c) => c.roomId === room.id).map((c) => c.tileIndex);
  const tileIndex = pickFreeTileInRoom(room, used, false);
  const pt = getTileFootPointPx(state.player.originX, state.player.originY, room, tileIndex);
  const spec = SPECIES_SPECS[species];
  const boarder: CrewEntityState = {
    id: `boarder_${state.nextEntityId}`,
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
    { ...state, nextEntityId: state.nextEntityId + 1, player },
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

function applySingleCommand(state: SimState, cmd: Wave1Command, events: SimEvent[]): SimState {
  switch (cmd.type) {
    case 'toggle_pause': {
      const paused = !state.paused;
      return { ...state, paused, speed: paused ? 0 : state.activeSpeed };
    }
    case 'set_speed': {
      return { ...state, activeSpeed: cmd.speed, paused: false, speed: cmd.speed };
    }
    case 'adjust_system_power':
      return adjustSystemPower(state, cmd.systemId, cmd.delta);
    case 'activate_cloak': {
      const cloak = findSystem(state.player, 'cloaking');
      if (!cloak || cloak.activeTimerSec > 0 || cloak.cooldownTimerSec > 0 || cloak.ionLockSec > 0) return state;
      const pwr = getEffectiveSystemPower(cloak);
      if (pwr <= 0) return setBanner(state, 'POWER CLOAKING TO ACTIVATE', 1.8);
      const dur = ACTIVE_SYSTEM_TIMINGS.cloaking.durationSecByLevel[clamp(pwr, 0, 3)] ?? 5;
      const systems = state.player.systems.map((s) =>
        s.id === 'cloaking' ? { ...s, activeTimerSec: dur } : s,
      );
      const player = reconcileShipDerived({ ...state.player, systems }, state.hazard, false);
      events.push({ tick: state.tick, kind: 'cloak_on', detail: `${dur}s` });
      return setBanner({ ...state, player }, `CLOAK ENGAGED [+60% EVADE / ${dur}S]`, 2.0);
    }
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
      return { ...next, selectedWeaponSlot: toggled };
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
    case 'order_crew_move': {
      const ids = cmd.crewIds.length > 0 ? cmd.crewIds : state.selectedCrewIds;
      if (ids.length === 0) return state;
      const idSet = new Set(ids);
      const prevById = new Map(state.player.crew.map((c) => [c.id, c]));
      const player = issueCrewMove(state.player, ids, cmd.targetRoomId, 'player');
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
        return setBanner({ ...state, player }, 'PATH BLOCKED - OPEN DOORS', 2.0);
      }
      return { ...state, player };
    }
    case 'save_battle_stations': {
      const bindings: BattleStationBinding[] = state.player.crew
        .filter((c) => c.hp > 0 && c.owner === 'player')
        .map((c) => ({ crewId: c.id, roomId: c.roomId, tileIndex: c.tileIndex }));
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
        const waypoints = buildCrewWaypoints(
          bp,
          player.doors,
          player.originX,
          player.originY,
          member.roomId,
          binding.roomId,
          binding.tileIndex,
          false,
        );
        if (waypoints.length === 0) {
          if (member.roomId !== binding.roomId) blockedCount += 1;
          return member;
        }
        movedCount += 1;
        return {
          ...member,
          tileIndex: binding.tileIndex,
          pathWaypoints: waypoints,
          action: 'walking' as CrewActionState,
        };
      });
      player = { ...player, crew };
      let next: SimState = { ...state, player };
      if (movedCount === 0 && blockedCount > 0) {
        return setBanner(next, 'RECALL BLOCKED - OPEN DOORS', 2.0);
      }
      next = withEffect(next, 'text', player.originX + 120, player.originY + 12, 'ALL HANDS RECALL', '#49c6f2', 1.3);
      return setBanner(next, 'CREW RECALLED TO BATTLE STATIONS', 2.0);
    }
    case 'claim_victory_reward': {
      const reward = state.victoryReward;
      if (!reward) return state;
      return setBanner(
        {
          ...state,
          scrap: state.scrap + reward.scrap,
          fuel: state.fuel + reward.fuel,
          ordnance: state.ordnance + reward.ordnance,
          droneParts: state.droneParts + reward.droneParts,
          victoryReward: null,
          enemy: null,
          mode: 'sector_map',
          projectiles: [],
          bombs: [],
          beams: [],
          pendingVolleyShots: [],
        },
        reward.scrap === 0 && reward.fuel > 0
          ? `COLLECTED +${reward.fuel} FUEL - SELECT NEXT BEACON`
          : `COLLECTED +${reward.scrap} SCRAP - SELECT NEXT BEACON`,
        3.0,
      );
    }
    case 'open_sector_map': {
      if (state.mode === 'sector_map') {
        return { ...state, mode: state.store ? 'store' : 'combat' };
      }
      if (state.victoryReward) {
        return applySingleCommand(state, { type: 'claim_victory_reward' }, events);
      }
      if (state.enemy && state.enemy.hull > 0) {
        return setBanner(state, 'DEFEAT HOSTILE BEFORE JUMPING', 2.0);
      }
      return { ...state, mode: 'sector_map', selectedWeaponSlot: null };
    }
    case 'close_overlay_screen': {
      if (state.playtest.visible) {
        return { ...state, playtest: { ...state.playtest, visible: false } };
      }
      if (state.mode === 'sector_map') {
        return { ...state, mode: state.store ? 'store' : 'combat' };
      }
      if (state.mode === 'store') {
        return { ...state, mode: 'sector_map' };
      }
      return { ...state, selectedWeaponSlot: null };
    }
    case 'hover_beacon': {
      if (state.sectorMap.hoveredBeaconId === cmd.beaconId) return state;
      return {
        ...state,
        sectorMap: { ...state.sectorMap, hoveredBeaconId: cmd.beaconId },
      };
    }
    case 'jump_to_beacon':
      return applyJumpToBeacon(state, cmd.beaconId);
    case 'wait_distress_fuel':
      return applyEmergencyDistressWait(state);
    case 'buy_store_item':
      return applyStorePurchase(state, cmd.item);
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
    case 'restart_run':
      return createInitialSimState(cmd.seed ?? state.rng.seed, state.difficulty);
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
        case 'set_hazard':
          return {
            ...state,
            hazard: action.hazard,
            player: reconcileShipDerived(state.player, action.hazard, false),
            enemy: state.enemy ? reconcileShipDerived(state.enemy, action.hazard, false) : null,
          };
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
        case 'add_crew': {
          if (state.player.crew.filter((c) => c.owner === 'player').length >= 8) return state;
          const bp = getHullBlueprint(state.player.blueprintId);
          const room = bp.rooms[2] ?? bp.rooms[0]!;
          const pt = getTileFootPointPx(state.player.originX, state.player.originY, room, 1);
          const spec = SPECIES_SPECS[action.species];
          const member: CrewEntityState = {
            id: `player_crew_${state.nextEntityId}`,
            callsign: spec.displayName.slice(0, 6).toUpperCase(),
            species: action.species,
            owner: 'player',
            aboardShip: 'player',
            mindControlledSec: 0,
            hp: spec.maxHp,
            maxHp: spec.maxHp,
            roomId: room.id,
            tileIndex: 1,
            pos: { prevX: pt.x, prevY: pt.y, x: pt.x, y: pt.y },
            facing: 'e',
            action: 'idle',
            pathWaypoints: [],
            stunSec: 0,
            abilityCooldownSec: 0,
            xp: { piloting: 0, engines: 0, shields: 0, weapons: 0, repair: 0, combat: 0 },
          };
          return {
            ...state,
            nextEntityId: state.nextEntityId + 1,
            player: reconcileShipDerived({ ...state.player, crew: [...state.player.crew, member] }, state.hazard, false),
          };
        }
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

function tickShipSystemsAndShields(
  ship: ShipRenderSnapshot,
  hazard: HazardKind,
): ShipRenderSnapshot {
  let nextShip = ship;
  const systems = ship.systems.map((sys) => {
    let ionLockSec = Math.max(0, sys.ionLockSec - DT);
    let ionLockedBars = ionLockSec <= 0 ? 0 : sys.ionLockedBars;
    let activeTimerSec = sys.activeTimerSec;
    let cooldownTimerSec = sys.cooldownTimerSec;
    if (activeTimerSec > 0) {
      activeTimerSec = Math.max(0, activeTimerSec - DT);
      if (activeTimerSec <= 0 && sys.id === 'cloaking') {
        cooldownTimerSec = ACTIVE_SYSTEM_TIMINGS.cloaking.cooldownSec;
      }
    } else if (cooldownTimerSec > 0) {
      cooldownTimerSec = Math.max(0, cooldownTimerSec - DT);
    }
    return { ...sys, ionLockSec, ionLockedBars, activeTimerSec, cooldownTimerSec };
  });
  nextShip = { ...nextShip, systems };

  // Shield recharge
  if (nextShip.shieldBubbles < nextShip.maxShieldBubbles) {
    const targetBubble = clamp(nextShip.shieldBubbles + 1, 1, ACTIVE_SYSTEM_TIMINGS.shields.maxPlayerBubbles);
    const baseSec = ACTIVE_SYSTEM_TIMINGS.shields.rechargeSecByTargetBubble[targetBubble] ?? 2.0;
    const mult = getShieldRechargeMultiplier(nextShip);
    let ratio = nextShip.shieldRechargeRatio + (DT * mult) / baseSec;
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
  initialRng: SimRngState,
): { readonly ship: ShipRenderSnapshot; readonly meta: ShipRuntimeMeta; readonly rng: SimRngState } {
  const bp = getHullBlueprint(ship.blueprintId);
  let rng = initialRng;
  const o2Sys = findSystem(ship, 'oxygen');
  const o2Level = o2Sys ? clamp(getEffectiveSystemPower(o2Sys), 0, 3) : 0;
  const o2Refill = ATMOSPHERE_SPEC.refillPctPerSecByO2Level[o2Level] ?? 0;

  // Tick door forced-open cooldowns
  const doors = ship.doors.map((d) =>
    d.forcedOpenSec > 0 ? { ...d, forcedOpenSec: Math.max(0, d.forcedOpenSec - DT) } : d,
  );

  // Per-room O2 delta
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
  const eqFactor = Math.min(0.45, ATMOSPHERE_SPEC.equalizationRatePerOpenDoor * 5.0 * DT);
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
  let systems = [...ship.systems];
  let hull = ship.hull;

  let rooms = ship.rooms.map((rm) => {
    const oxygenPct = equalized.get(rm.id) ?? rm.oxygenPct;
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
              hull = Math.max(0, hull - 1);
            }
          } else {
            fireDamageAccum[rm.id] = nextAcc;
          }
        }
      }
    }
    return { ...rm, oxygenPct, tiles };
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

  return {
    ship: { ...ship, hull, doors, rooms, systems },
    meta: { ...meta, fireSpreadTimerSec, fireDamageAccumByRoom: fireDamageAccum },
    rng,
  };
}

function tickCrew(
  ship: ShipRenderSnapshot,
  godModeProtect: boolean,
): ShipRenderSnapshot {
  const bp = getHullBlueprint(ship.blueprintId);
  const tilePx = DISPLAY_CONTRACT.deckTilePx;
  const doors = ship.doors.map((d) => ({ ...d }));
  const rooms = ship.rooms.map((r) => ({ ...r, tiles: r.tiles.map((t) => ({ ...t })) }));
  const systems = ship.systems.map((s) => ({ ...s }));
  const crew = ship.crew.map((c) => ({
    ...c,
    pos: { prevX: c.pos.x, prevY: c.pos.y, x: c.pos.x, y: c.pos.y },
    pathWaypoints: [...c.pathWaypoints],
  }));

  const medSys = systems.find((s) => s.id === 'medbay');
  const medPwr = medSys ? clamp(getEffectiveSystemPower(medSys), 0, 3) : 0;
  const medHeal = ACTIVE_SYSTEM_TIMINGS.medbay.healHpPerSecByLevel[medPwr] ?? 0;

  // 1. Movement & door passage / bashing
  for (let i = 0; i < crew.length; i += 1) {
    const member = crew[i]!;
    if (member.hp <= 0) continue;
    const spec = SPECIES_SPECS[member.species];
    if (member.mindControlledSec > 0) {
      member.mindControlledSec = Math.max(0, member.mindControlledSec - DT);
    }
    if (member.stunSec > 0) {
      member.stunSec = Math.max(0, member.stunSec - DT);
      member.action = 'stunned';
      continue;
    }

    const hostileToShip = isCrewHostileToShip(member, ship.side);
    const hasOpponentInRoom = crew.some((other) => other.hp > 0 && other.roomId === member.roomId && areCrewHostile(member, other));

    // Boarder AI: seek target system room if idle and uncontested
    if (hostileToShip && member.pathWaypoints.length === 0 && !hasOpponentInRoom) {
      const curSys = systems.find((s) => s.roomId === member.roomId && s.damage < s.level);
      if (!curSys) {
        const targetSys =
          systems.find((s) => s.id === 'weapons' && s.damage < s.level) ??
          systems.find((s) => s.id === 'shields' && s.damage < s.level) ??
          systems.find((s) => s.damage < s.level);
        if (targetSys && targetSys.roomId !== member.roomId) {
          const targetRoom = bp.rooms.find((r) => r.id === targetSys.roomId);
          if (targetRoom) {
            const pts = buildCrewWaypoints(bp, doors, ship.originX, ship.originY, member.roomId, targetRoom.id, 0, true);
            if (pts.length > 0) {
              member.pathWaypoints = [...pts];
            }
          }
        }
      }
    }

    if (member.pathWaypoints.length > 0 && !(hostileToShip && hasOpponentInRoom)) {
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
                  member.tileIndex,
                  hostileToShip,
                )
              : [];
          if (rerouted.length > 0) {
            member.pathWaypoints = [...rerouted];
            member.action = 'walking';
          } else {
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
        if (ds && (ds.hackLocked || ds.stasisLocked)) {
          rerouteOrStop();
          continue;
        }
        if (ds && !ds.open && ds.forcedOpenSec <= 0) {
          if (hostileToShip) {
            if (ds.hp > 0) {
              member.action = 'fighting';
              ds.hp = Math.max(0, ds.hp - 12 * spec.combatDamageMult * DT);
              if (ds.hp <= 0) {
                ds.open = true;
                ds.forcedOpenSec = 2.0;
              }
              continue;
            }
            ds.forcedOpenSec = 0.7;
          } else {
            rerouteOrStop();
            continue;
          }
        }
        member.roomId = nextRoom.id;
      }

      member.pos = { ...member.pos, x: nx, y: ny };
      member.action = 'walking';
      if (dist <= step) {
        member.pathWaypoints.shift();
        if (member.pathWaypoints.length === 0) {
          const finalRoom = findRoomAtPoint(bp, ship.originX, ship.originY, nx, ny - 6, tilePx);
          if (finalRoom) {
            member.roomId = finalRoom.id;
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
      const dmg = 6.5 * spec.combatDamageMult * combatMult * DT;
      const prevHp = victim.hp;
      victim.hp = Math.max(godModeProtect && victim.owner === 'player' ? 1 : 0, victim.hp - dmg);
      if (prevHp > 0 && victim.hp <= 0) {
        crew[i] = { ...addCrewXp(member, 'combat', 1), pathWaypoints: member.pathWaypoints };
      }
      continue;
    }

    if (hostileToShip) {
      // Sabotage intact uncontested system room
      const sys = systems.find((s) => s.roomId === member.roomId && s.damage < s.level);
      if (sys) {
        member.action = 'fighting';
        sys.repairProgress -= 0.14 * spec.combatDamageMult * DT;
        if (sys.repairProgress <= -1) {
          sys.repairProgress = 0;
          sys.damage = Math.min(sys.level, sys.damage + 1);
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

  // 3. Environmental damage & Medbay healing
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
    if (medSys && medHeal > 0 && !isCrewHostileToShip(member, ship.side) && member.roomId === medSys.roomId) {
      member.hp = Math.min(member.maxHp, member.hp + medHeal * DT);
    }
    if (godModeProtect && member.owner === 'player') {
      member.hp = Math.max(1, member.hp);
    }
  }

  const survivors = crew.filter((c) => c.hp > 0);
  return {
    ...ship,
    doors,
    rooms,
    systems,
    crew: survivors,
  };
}

function areSyncedPeersReady(weapons: readonly WeaponSlotState[], group: number): boolean {
  for (const peer of weapons) {
    if (!peer.powered || peer.volleySyncGroup !== group) continue;
    if (peer.chargeSec < peer.effectiveCooldownSec - EPS) return false;
  }
  return true;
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
    side === 'enemy' && state.player.cloakedSec > 0 && ACTIVE_SYSTEM_TIMINGS.cloaking.pausesEnemyWeaponCharge;
  const wpnSys = findSystem(attacker, 'weapons');
  const attackerBp = getHullBlueprint(attacker.blueprintId);

  // Advance charge & recoil
  const charged = attacker.weapons.map((w) => {
    const recoilFrame = w.recoilFrame > 0 ? Math.max(0, w.recoilFrame - 1) : 0;
    if (!w.powered) {
      const decayed = Math.max(0, w.chargeSec - DT * 2.0);
      return { ...w, chargeSec: decayed, recoilFrame };
    }
    const nextCharge = pauseChargeForCloak
      ? w.chargeSec
      : Math.min(w.effectiveCooldownSec, w.chargeSec + DT);
    return { ...w, chargeSec: nextCharge, recoilFrame };
  });

  if (!defender || defender.hull <= 0) {
    const finalized = charged.map((w) => ({ ...w, readyLight: computeReadyLight(w, wpnSys) }));
    const nextAttacker = { ...attacker, weapons: finalized };
    return side === 'player' ? { ...state, player: nextAttacker } : { ...state, enemy: nextAttacker };
  }

  let ordnance = side === 'player' ? state.ordnance : 99;
  const pending: PendingVolleyShot[] = [...state.pendingVolleyShots];
  const beams: BeamSweepState[] = [...state.beams];
  const bombs: BombFuseEntity[] = [...state.bombs];
  let nextEntityId = state.nextEntityId;
  let shotsFiredPlayer = state.shotsFiredPlayer;
  let firedAny = false;
  let rng = state.rng;

  // Evaluate launch readiness BEFORE mutating any chargeSec so synced peers launch on the exact same tick!
  const readyToFireMask = charged.map((w) => {
    if (!w.powered || w.targetRoomId === null || !w.targetPoint) return false;
    if (w.chargeSec < w.effectiveCooldownSec - EPS) return false;
    if (w.volleySyncGroup !== null && !areSyncedPeersReady(charged, w.volleySyncGroup)) return false;
    return true;
  });

  const defenderBp = getHullBlueprint(defender.blueprintId);
  const targetSide: ShipSide = side === 'player' ? 'enemy' : 'player';

  const afterLaunch = charged.map((w, idx) => {
    if (!readyToFireMask[idx] || w.targetRoomId === null || !w.targetPoint) {
      return { ...w, readyLight: computeReadyLight(w, wpnSys) };
    }
    const bp = getWeaponBlueprint(w.blueprintId);
    if (bp.ordnanceCost > ordnance) {
      return { ...w, readyLight: computeReadyLight(w, wpnSys) };
    }
    ordnance -= bp.ordnanceCost;
    firedAny = true;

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
        }
        pending.push({
          fireAtTick: bp.family === 'flak_burst' ? state.tick + s * 2 : state.tick + s * VOLLEY_STAGGER_TICKS,
          sourceSide: side,
          targetSide,
          slotIndex: w.slotIndex,
          blueprintId: bp.id,
          targetRoomId: w.targetRoomId,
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
    return { ...resetW, readyLight: computeReadyLight(resetW, wpnSys) };
  });

  // Deduct 1s cloak penalty when firing while cloaked
  let systems = attacker.systems;
  if (firedAny && attacker.cloakedSec > 0) {
    systems = attacker.systems.map((s) =>
      s.id === 'cloaking' && s.activeTimerSec > 0
        ? { ...s, activeTimerSec: Math.max(0, s.activeTimerSec - ACTIVE_SYSTEM_TIMINGS.cloaking.weaponFireDurationPenaltySec) }
        : s,
    );
  }

  attacker = { ...attacker, blueprintId: attackerBp.id, systems, weapons: afterLaunch };
  if (firedAny) {
    attacker = awardStationXp(attacker, 'weapons', 'weapons', 1);
  }

  return {
    ...state,
    ordnance: side === 'player' ? ordnance : state.ordnance,
    player: side === 'player' ? attacker : state.player,
    enemy: side === 'enemy' ? attacker : state.enemy,
    pendingVolleyShots: pending,
    beams,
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
    if (!attacker || !defender || defender.hull <= 0) continue;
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
      playerWeapons[shot.slotIndex] = { ...playerWeapons[shot.slotIndex]!, recoilFrame: 8 };
    }
    if (shot.sourceSide === 'enemy' && enemyWeapons[shot.slotIndex]) {
      enemyWeapons[shot.slotIndex] = { ...enemyWeapons[shot.slotIndex]!, recoilFrame: 8 };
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
  const reactorPower = Math.min(sys.reactorPower, Math.max(0, cap - ionLockedBars));
  return { ...sys, ionLockSec, ionLockedBars, reactorPower };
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
      if (fireRoll.hit && breach <= 0 && rm.oxygenPct >= 10) {
        fire = Math.max(fire, 70);
        spawnedFire = true;
      }
      if (breachRoll.hit) {
        breach = 100;
        spawnedBreach = true;
      }
      return { ...t, fire, breach };
    });
    return { ...rm, tiles };
  });

  const crew = ship.crew
    .map((c) => {
      if (c.roomId !== roomId) return c;
      const minHp = targetSide === 'player' && state.playtest.godMode && c.owner === 'player' ? 1 : 0;
      let stunSec = c.stunSec;
      if (payload.stunChancePct > 0) {
        const stunRoll = rollPercent(rng, payload.stunChancePct);
        rng = stunRoll.rng;
        if (stunRoll.hit) {
          stunSec = Math.max(stunSec, payload.stunSec || 3);
        }
      }
      return { ...c, hp: Math.max(minHp, c.hp - payload.crewDamageHp), stunSec };
    })
    .filter((c) => c.hp > 0);

  ship = reconcileShipDerived({ ...ship, hull, systems, rooms, crew }, state.hazard, false);
  next = {
    ...next,
    rng,
    player: targetSide === 'player' ? ship : next.player,
    enemy: targetSide === 'enemy' ? ship : next.enemy,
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
    const shielded = proj.shieldPierce < defender.shieldBubbles && defender.shieldBubbles > 0;
    const movingRight = proj.sourceSide === 'player';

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
        ? prevX < boundary.hullHitPlaneX && x >= boundary.hullHitPlaneX
        : prevX > boundary.hullHitPlaneX && x <= boundary.hullHitPlaneX;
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
          cur = withEffect(cur, 'miss', x, y - 6, 'MISS', '#e6edf5', 0.85);
          survivors.push({ ...proj, crossedHitPlane: true, dodged: true });
          continue;
        }
      }
      cur = applyRoomImpact(cur, proj.targetSide, proj.targetRoomId, proj.targetPoint.x, proj.targetPoint.y, proj);
      events.push({ tick: cur.tick, kind: 'hull_hit', detail: `${proj.targetSide}:r${proj.targetRoomId}` });
      continue;
    }

    survivors.push(proj);
  }

  return { ...cur, projectiles: survivors };
}

function tickBombs(state: SimState): SimState {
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
      cur = withEffect(cur, 'miss', bomb.x, bomb.y - 6, 'MISS', '#e6edf5', 0.85);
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
    });
  }
  return { ...cur, bombs: remaining };
}

function tickBeams(state: SimState, events: SimEvent[]): SimState {
  if (state.beams.length === 0) return state;
  let cur = state;
  const active: BeamSweepState[] = [];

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
        if (effectiveDmg > 0 || (effectiveShields === 0 && (beam.fireChancePct > 0 || beam.crewDamageHp > 0))) {
          const center = getRoomCenterPx(defender.originX, defender.originY, room);
          cur = applyRoomImpact(cur, beam.targetSide, room.id, center.x, center.y, {
            hullDamage: effectiveDmg,
            systemDamage: effectiveDmg,
            ionDamage: 0,
            crewDamageHp: effectiveDmg > 0 ? beam.crewDamageHp : 0,
            fireChancePct: effectiveDmg > 0 ? beam.fireChancePct : 0,
            breachChancePct: 0,
            stunChancePct: 0,
            stunSec: 0,
            emptyRoomDoubleHull: beam.emptyRoomDoubleHull,
          });
          events.push({ tick: cur.tick, kind: 'beam_room_hit', detail: `${beam.targetSide}:r${room.id}` });
        } else {
          cur = withEffect(cur, 'shield_ripple', ex, ey, '', '#49c6f2', 0.25, { flipX: beam.targetSide === 'enemy' });
        }
      }
    }

    if (nextProgress < 1) {
      active.push({ ...beam, progress: nextProgress, struckRoomIds: Array.from(struck) });
    }
  }

  return { ...cur, beams: active };
}

function tickEnemyAi(state: SimState): SimState {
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

  // Simple repair routing for idle enemy crew
  let updatedEnemy: ShipRenderSnapshot = { ...enemy, weapons };
  const enemyBp = getHullBlueprint(enemy.blueprintId);
  const urgentRoom = enemy.rooms.find((r) => {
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
        c.pathWaypoints.length > 0 ||
        c.roomId === urgentRoom.id ||
        c.action === 'repairing' ||
        c.action === 'extinguishing'
      ) {
        return false;
      }
      const openPath = findRoomPath(enemyBp, enemy.doors, c.roomId, urgentRoom.id, false);
      if (openPath.length > 0) {
        chosenPath = openPath;
        return true;
      }
      const planned = findRoomPath(enemyBp, unlockedOpenDoors, c.roomId, urgentRoom.id, false);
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

  return {
    ...state,
    rng,
    enemy: updatedEnemy,
    enemyMeta: { ...state.enemyMeta, aiDecisionTimerSec: 1.2 },
  };
}

function tickEffectsAndOutcome(state: SimState, events: SimEvent[]): SimState {
  const effects = state.effects
    .map((fx) => ({
      ...fx,
      y: fx.y + fx.vy * DT,
      ageSec: fx.ageSec + DT,
    }))
    .filter((fx) => fx.ageSec < fx.durationSec);

  let rng = state.rng;
  let screenShakeTimerSec = Math.max(0, state.screenShakeTimerSec - DT);
  let screenShake: Point2 = { x: 0, y: 0 };
  if (screenShakeTimerSec > 0) {
    const sx = nextInt(rng, -2, 2);
    rng = sx.rng;
    const sy = nextInt(rng, -2, 2);
    rng = sy.rng;
    screenShake = { x: sx.value, y: sy.value };
  }

  const statusBannerTimerSec = Math.max(0, state.statusBannerTimerSec - DT);
  let next: SimState = {
    ...state,
    rng,
    effects,
    screenShake,
    screenShakeTimerSec,
    statusBannerTimerSec,
  };

  if (next.mode === 'combat' && !next.victoryReward) {
    const enemy = next.enemy;
    const playerAliveCrew = next.player.crew.filter((c) => c.owner === 'player' && c.hp > 0).length;
    if ((next.player.hull <= 0 || playerAliveCrew === 0) && !next.playtest.godMode) {
      events.push({ tick: next.tick, kind: 'defeat', detail: next.player.hull <= 0 ? 'hull' : 'crew' });
      return { ...next, mode: 'defeat', paused: true, speed: 0 };
    }
    if (enemy && (enemy.hull <= 0 || enemy.crew.filter((c) => c.owner === 'enemy' && c.hp > 0).length === 0)) {
      const reason = enemy.hull <= 0 ? 'hull_destroyed' : 'crew_eliminated';
      const tier = reason === 'crew_eliminated' ? 'high' : 'medium';
      const baseScrap = SECTOR_ECONOMY_SPEC.scrapMidBySector[tier][Math.min(7, next.sectorIndex)] ?? 18;
      const mult = SECTOR_ECONOMY_SPEC.difficultyScrapMultiplier[next.difficulty];
      const jitter = nextInt(next.rng, -2, 6);
      const fuelRoll = nextInt(jitter.rng, 1, 3);
      const ordRoll = nextInt(fuelRoll.rng, 0, 2);
      const scrap = Math.max(10, Math.round((baseScrap + jitter.value) * mult));
      events.push({ tick: next.tick, kind: 'victory', detail: `${enemy.displayName}:${scrap}` });
      next = {
        ...next,
        rng: ordRoll.rng,
        paused: true,
        speed: 0,
        victoryReward: {
          enemyName: enemy.displayName.toUpperCase(),
          reason,
          scrap,
          fuel: fuelRoll.value,
          ordnance: ordRoll.value,
          droneParts: reason === 'crew_eliminated' ? 1 : 0,
        },
      };
    }
  }

  return next;
}

function advanceOneTick(state: SimState, events: SimEvent[]): SimState {
  if (state.mode !== 'combat' || state.victoryReward) {
    return tickEffectsAndOutcome(state, events);
  }

  let cur: SimState = { ...state, tick: state.tick + 1 };

  // 1. Systems, ion timers, cloaking timers & shields recharge
  cur = {
    ...cur,
    player: tickShipSystemsAndShields(cur.player, cur.hazard),
    enemy: cur.enemy ? tickShipSystemsAndShields(cur.enemy, cur.hazard) : null,
  };

  // 2. Atmosphere, venting, open-door equalization, fires & breaches
  const pAtmo = tickAtmosphereAndFires(cur.player, cur.playerMeta, cur.rng);
  cur = { ...cur, player: pAtmo.ship, playerMeta: pAtmo.meta, rng: pAtmo.rng };
  if (cur.enemy) {
    const eAtmo = tickAtmosphereAndFires(cur.enemy, cur.enemyMeta, cur.rng);
    cur = { ...cur, enemy: eAtmo.ship, enemyMeta: eAtmo.meta, rng: eAtmo.rng };
  }

  // 3. Crew pathfinding, combat, fire suppression, breach patching, repair & Medbay
  cur = {
    ...cur,
    player: reconcileShipDerived(tickCrew(cur.player, cur.playtest.godMode), cur.hazard, false),
    enemy: cur.enemy ? reconcileShipDerived(tickCrew(cur.enemy, false), cur.hazard, false) : null,
  };

  // 4. Enemy tactical AI
  cur = tickEnemyAi(cur);

  // 5. Weapons charging, Volley-Sync launch & staggered shots emission
  cur = tickWeaponsAndLaunch(cur, 'player', events);
  cur = tickWeaponsAndLaunch(cur, 'enemy', events);
  cur = emitDuePendingShots(cur);

  // 6. Projectiles (shield ellipse & hullHitPlaneX bow-crossing dodge), bombs & beams
  cur = tickProjectiles(cur, events);
  cur = tickBombs(cur);
  cur = tickBeams(cur, events);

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
