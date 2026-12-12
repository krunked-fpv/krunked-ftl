/**
 * IRON VECTOR (`krunked-ftl`) — Clean-Room Ship & Weapon Blueprint Registry.
 *
 * Strictly binds enemy and weapon stats to frozen `src/contracts/` and
 * `src/contracts/parityCatalog.ts` (`ORACLE_WEAPONS`) numeric curves.
 */

import {
  CLASSIC_HUD_LAYOUT,
  CORE_WEAPON_ARCHETYPES,
  DISPLAY_CONTRACT,
  FLAGSHIP_ARTILLERY_BAYS,
  FLAGSHIP_SPEC,
  ORACLE_DRONES,
  ORACLE_WEAPONS,
  VANGUARD_A_BLUEPRINT,
  type DoorBlueprint,
  type DroneBlueprint,
  type FlagshipArtilleryBaySpec,
  type HitResolutionBoundary,
  type OracleDroneEntry,
  type OracleWeaponEntry,
  type PixelRect,
  type Point2,
  type RoomBlueprint,
  type ShipHullBlueprint,
  type ShipSide,
  type SystemId,
  type WeaponBlueprint,
} from '../contracts';

function findOracleWeapon(code: string): OracleWeaponEntry {
  const entry = ORACLE_WEAPONS.find((w) => w.code === code);
  if (!entry) {
    throw new Error(`Missing parity weapon entry: ${code}`);
  }
  return entry;
}

function buildWeaponFromOracle(
  base: WeaponBlueprint,
  oracleCode: string,
): WeaponBlueprint {
  const o = findOracleWeapon(oracleCode);
  return {
    ...base,
    power: o.power,
    cooldownSec: o.cooldownSec,
    shots: o.family === 'beam' ? 1 : o.shots,
    cosmeticDebrisShots: o.cosmeticDebrisShots,
    hullDamage: o.hullDamage,
    systemDamage: o.sysDamageOverride ?? o.hullDamage,
    ionDamage: o.ionDamage,
    crewDamageHp: (o.crewDamageUnits15 ?? o.hullDamage) * 15,
    shieldPierce: o.family === 'bomb' ? Math.max(base.shieldPierce, o.shieldPierce) : o.shieldPierce,
    fireChancePct: o.fireChancePct,
    breachChancePct: o.breachChancePct,
    stunChancePct: o.stunChancePct,
    stunSec: o.stunSec > 0 ? o.stunSec : base.stunSec,
    emptyRoomDoubleHull: o.emptyRoomDoubleHull,
    ordnanceCost: o.missilesUsed,
    scrapCost: o.scrapCost,
    rarity: o.rarity,
  };
}

const ORACLE_CODE_BY_CORE_ID: Readonly<Record<string, string>> = {
  pulse_repeater_1: 'laser_10',
  pulse_repeater_2: 'laser_11',
  anvil_cannon_1: 'laser_04',
  arc_disruptor_2: 'ion_07',
  breacher_torpedo_1: 'missile_04',
  phase_charge_1: 'bomb_02',
  cleaver_beam: 'beam_09',
  shrapnel_flak_1: 'flak_burst_03',
};

const LIGHT_LASER_ORACLE = findOracleWeapon('laser_07');
const SCALPEL_BEAM_ORACLE = findOracleWeapon('beam_04');

export const WEAPON_CATALOG: readonly WeaponBlueprint[] = [
  ...CORE_WEAPON_ARCHETYPES.map((w) => {
    const code = ORACLE_CODE_BY_CORE_ID[w.id];
    return code ? buildWeaponFromOracle(w, code) : w;
  }),
  {
    id: 'twin_bolt_1',
    displayName: 'Twin Bolt I',
    family: 'laser',
    tags: ['laser'],
    spriteSlotId: 'wpn_laser_compact',
    projectileSlotId: 'proj_laser_bolt',
    power: LIGHT_LASER_ORACLE.power,
    cooldownSec: LIGHT_LASER_ORACLE.cooldownSec,
    shots: LIGHT_LASER_ORACLE.shots,
    cosmeticDebrisShots: 0,
    hullDamage: LIGHT_LASER_ORACLE.hullDamage,
    systemDamage: LIGHT_LASER_ORACLE.sysDamageOverride ?? LIGHT_LASER_ORACLE.hullDamage,
    ionDamage: LIGHT_LASER_ORACLE.ionDamage,
    crewDamageHp: (LIGHT_LASER_ORACLE.crewDamageUnits15 ?? LIGHT_LASER_ORACLE.hullDamage) * 15,
    shieldPierce: LIGHT_LASER_ORACLE.shieldPierce,
    fireChancePct: LIGHT_LASER_ORACLE.fireChancePct,
    breachChancePct: LIGHT_LASER_ORACLE.breachChancePct,
    stunChancePct: LIGHT_LASER_ORACLE.stunChancePct,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 255,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: LIGHT_LASER_ORACLE.scrapCost,
    rarity: LIGHT_LASER_ORACLE.rarity,
  },
  {
    id: 'cutter_beam_1',
    displayName: 'Cutter Beam I',
    family: 'beam',
    tags: ['beam'],
    spriteSlotId: 'wpn_beam_emitter',
    projectileSlotId: null,
    power: SCALPEL_BEAM_ORACLE.power,
    cooldownSec: SCALPEL_BEAM_ORACLE.cooldownSec,
    shots: 1,
    cosmeticDebrisShots: 0,
    hullDamage: SCALPEL_BEAM_ORACLE.hullDamage,
    systemDamage: SCALPEL_BEAM_ORACLE.hullDamage,
    ionDamage: 0,
    crewDamageHp: SCALPEL_BEAM_ORACLE.hullDamage * 15,
    shieldPierce: 0,
    fireChancePct: SCALPEL_BEAM_ORACLE.fireChancePct,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 120,
    beamLengthPx: Math.round(((SCALPEL_BEAM_ORACLE.beamLengthPxRef35 ?? 45) * 24) / 35),
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: SCALPEL_BEAM_ORACLE.scrapCost,
    rarity: SCALPEL_BEAM_ORACLE.rarity,
  },
  // Sovereign Dreadnought isolated artillery turret blueprints (bound strictly to FLAGSHIP_ARTILLERY_BAYS)
  {
    id: 'boss_tri_pulse',
    displayName: 'Tri-Pulse Artillery',
    family: 'laser',
    tags: ['laser'],
    spriteSlotId: 'wpn_boss_artillery',
    projectileSlotId: 'proj_laser_bolt',
    power: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.powerBars,
    cooldownSec: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.cooldownSec,
    shots: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.shots,
    cosmeticDebrisShots: 0,
    hullDamage: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.hullDamage,
    systemDamage: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.hullDamage,
    ionDamage: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.ionDamage,
    crewDamageHp: 15,
    shieldPierce: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.shieldPierce,
    fireChancePct: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.fireChancePct,
    breachChancePct: FLAGSHIP_ARTILLERY_BAYS.tri_pulse.breachChancePct,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 250,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 0,
    rarity: 0,
  },
  {
    id: 'boss_salvo_torpedo',
    displayName: 'Salvo Torpedo Pod',
    family: 'missile',
    tags: ['missile'],
    spriteSlotId: 'wpn_boss_artillery',
    projectileSlotId: 'proj_missile',
    power: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.powerBars,
    cooldownSec: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.cooldownSec,
    shots: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.shots,
    cosmeticDebrisShots: 0,
    hullDamage: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.hullDamage,
    systemDamage: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.hullDamage,
    ionDamage: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.ionDamage,
    crewDamageHp: 15,
    shieldPierce: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.shieldPierce,
    fireChancePct: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.fireChancePct,
    breachChancePct: FLAGSHIP_ARTILLERY_BAYS.salvo_torpedo.breachChancePct,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 180,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: true,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 0,
    rarity: 0,
  },
  {
    id: 'boss_tri_ion',
    displayName: 'Tri-Ion Cannon',
    family: 'ion',
    tags: ['ion'],
    spriteSlotId: 'wpn_boss_artillery',
    projectileSlotId: 'proj_ion_orb',
    power: FLAGSHIP_ARTILLERY_BAYS.tri_ion.powerBars,
    cooldownSec: FLAGSHIP_ARTILLERY_BAYS.tri_ion.cooldownSec,
    shots: FLAGSHIP_ARTILLERY_BAYS.tri_ion.shots,
    cosmeticDebrisShots: 0,
    hullDamage: FLAGSHIP_ARTILLERY_BAYS.tri_ion.hullDamage,
    systemDamage: 0,
    ionDamage: FLAGSHIP_ARTILLERY_BAYS.tri_ion.ionDamage,
    crewDamageHp: 0,
    shieldPierce: FLAGSHIP_ARTILLERY_BAYS.tri_ion.shieldPierce,
    fireChancePct: 0,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 160,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 0,
    rarity: 0,
  },
  {
    id: 'boss_lance_beam',
    displayName: 'Lance Beam Array',
    family: 'beam',
    tags: ['beam'],
    spriteSlotId: 'wpn_boss_artillery',
    projectileSlotId: null,
    power: FLAGSHIP_ARTILLERY_BAYS.lance_beam.powerBars,
    cooldownSec: FLAGSHIP_ARTILLERY_BAYS.lance_beam.cooldownSec,
    shots: 1,
    cosmeticDebrisShots: 0,
    hullDamage: FLAGSHIP_ARTILLERY_BAYS.lance_beam.hullDamage,
    systemDamage: FLAGSHIP_ARTILLERY_BAYS.lance_beam.hullDamage,
    ionDamage: 0,
    crewDamageHp: 30,
    shieldPierce: FLAGSHIP_ARTILLERY_BAYS.lance_beam.shieldPierce,
    fireChancePct: 0,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 120,
    beamLengthPx: FLAGSHIP_ARTILLERY_BAYS.lance_beam.beamLengthPx,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 0,
    rarity: 0,
  },
];

const WEAPON_BY_ID: ReadonlyMap<string, WeaponBlueprint> = new Map(
  WEAPON_CATALOG.map((w) => [w.id, w]),
);

export function getWeaponBlueprint(id: string): WeaponBlueprint {
  return WEAPON_BY_ID.get(id) ?? WEAPON_CATALOG[0]!;
}

export interface ExtendedDroneBlueprint extends DroneBlueprint {
  readonly shortCode: string;
  readonly subRole: 'laser' | 'beam' | 'defense' | 'shield' | 'hull_repair' | 'sys_repair' | 'boarding';
  readonly isInterior: boolean;
  readonly interceptsLasers: boolean;
  /** Pair index (0..5) into `drone_orbital_strip` (or 0 for `drone_variant_combat_mk2`). */
  readonly orbitalFramePair: number;
  /** Row index (0..2) inside `drone_interior_strip`. */
  readonly interiorRow: number;
  readonly orbitSpeedRadPerSec: number;
  readonly summary: string;
}

function findOracleDrone(code: string): OracleDroneEntry {
  const entry = ORACLE_DRONES.find((d) => d.code === code);
  if (!entry) {
    throw new Error(`Missing parity drone entry: ${code}`);
  }
  return entry;
}

const D_COMBAT_1 = findOracleDrone('drone_07');
const D_COMBAT_2 = findOracleDrone('drone_11');
const D_BEAM_1 = findOracleDrone('drone_08');
const D_DEFENSE_1 = findOracleDrone('drone_13');
const D_DEFENSE_2 = findOracleDrone('drone_15');
const D_REPAIR = findOracleDrone('drone_18');
const D_BOARDER = findOracleDrone('drone_03');
const D_SHIELD = findOracleDrone('drone_19');
const D_HULL_REPAIR = findOracleDrone('drone_21');

export const DRONE_CATALOG: readonly ExtendedDroneBlueprint[] = [
  {
    id: 'combat_1',
    displayName: 'Combat Drone I',
    shortCode: 'CMB1',
    role: 'combat',
    subRole: 'laser',
    tier: 1,
    spriteSlotId: 'drone_orbital_strip',
    power: D_COMBAT_1.power,
    cooldownMs: 3600,
    scrapCost: D_COMBAT_1.scrapCost,
    rarity: D_COMBAT_1.rarity,
    isInterior: false,
    interceptsLasers: false,
    orbitalFramePair: 0,
    interiorRow: 0,
    orbitSpeedRadPerSec: 1.05,
    summary: 'ORBITS HOSTILE / FIRES LASER',
  },
  {
    id: 'combat_2',
    displayName: 'Combat Drone II',
    shortCode: 'CMB2',
    role: 'combat',
    subRole: 'laser',
    tier: 2,
    spriteSlotId: 'drone_variant_combat_mk2',
    power: D_COMBAT_2.power,
    cooldownMs: 2000,
    scrapCost: D_COMBAT_2.scrapCost,
    rarity: D_COMBAT_2.rarity,
    isInterior: false,
    interceptsLasers: false,
    orbitalFramePair: 0,
    interiorRow: 0,
    orbitSpeedRadPerSec: 1.45,
    summary: 'RAPID-FIRE ASSAULT ORBITAL',
  },
  {
    id: 'beam_1',
    displayName: 'Beam Drone I',
    shortCode: 'BEAM',
    role: 'combat',
    subRole: 'beam',
    tier: 1,
    spriteSlotId: 'drone_orbital_strip',
    power: D_BEAM_1.power,
    cooldownMs: 4200,
    scrapCost: D_BEAM_1.scrapCost,
    rarity: D_BEAM_1.rarity,
    isInterior: false,
    interceptsLasers: false,
    orbitalFramePair: 1,
    interiorRow: 0,
    orbitSpeedRadPerSec: 0.95,
    summary: 'ORBITS HOSTILE / SWEEPS BEAM',
  },
  {
    id: 'defense_1',
    displayName: 'Defense Drone I',
    shortCode: 'DEF1',
    role: 'defense',
    subRole: 'defense',
    tier: 1,
    spriteSlotId: 'drone_orbital_strip',
    power: D_DEFENSE_1.power,
    cooldownMs: D_DEFENSE_1.cooldownMs ?? 1000,
    scrapCost: D_DEFENSE_1.scrapCost,
    rarity: D_DEFENSE_1.rarity,
    isInterior: false,
    interceptsLasers: false,
    orbitalFramePair: 2,
    interiorRow: 0,
    orbitSpeedRadPerSec: 0.82,
    summary: 'INTERCEPTS MISSILES/ROCKS/PODS',
  },
  {
    id: 'defense_2',
    displayName: 'Defense Drone II',
    shortCode: 'DEF2',
    role: 'defense',
    subRole: 'defense',
    tier: 2,
    spriteSlotId: 'drone_orbital_strip',
    power: D_DEFENSE_2.power,
    cooldownMs: D_DEFENSE_2.cooldownMs ?? 880,
    scrapCost: D_DEFENSE_2.scrapCost,
    rarity: D_DEFENSE_2.rarity,
    isInterior: false,
    interceptsLasers: true,
    orbitalFramePair: 3,
    interiorRow: 0,
    orbitSpeedRadPerSec: 1.0,
    summary: 'INTERCEPTS MISSILES + LASERS',
  },
  {
    id: 'sys_repair',
    displayName: 'System Repair Bot',
    shortCode: 'REPR',
    role: 'repair',
    subRole: 'sys_repair',
    tier: 1,
    spriteSlotId: 'drone_interior_strip',
    power: D_REPAIR.power,
    cooldownMs: 0,
    scrapCost: D_REPAIR.scrapCost,
    rarity: D_REPAIR.rarity,
    isInterior: true,
    interceptsLasers: false,
    orbitalFramePair: 0,
    interiorRow: 0,
    orbitSpeedRadPerSec: 0,
    summary: 'AUTO-REPAIRS & EXTINGUISHES',
  },
  {
    id: 'boarding',
    displayName: 'Boarding Drone',
    shortCode: 'BRDR',
    role: 'boarder',
    subRole: 'boarding',
    tier: 1,
    spriteSlotId: 'drone_interior_strip',
    power: D_BOARDER.power,
    cooldownMs: 0,
    scrapCost: D_BOARDER.scrapCost,
    rarity: D_BOARDER.rarity,
    isInterior: true,
    interceptsLasers: false,
    orbitalFramePair: 0,
    interiorRow: 2,
    orbitSpeedRadPerSec: 0,
    summary: 'BREACHES HOSTILE & ASSAULTS',
  },
  {
    id: 'shield_overcharger',
    displayName: 'Shield Overcharger',
    shortCode: 'SHLD',
    role: 'shield',
    subRole: 'shield',
    tier: 1,
    spriteSlotId: 'drone_orbital_strip',
    power: D_SHIELD.power,
    cooldownMs: D_SHIELD.cooldownMs ?? 15000,
    scrapCost: D_SHIELD.scrapCost,
    rarity: D_SHIELD.rarity,
    isInterior: false,
    interceptsLasers: false,
    orbitalFramePair: 4,
    interiorRow: 0,
    orbitSpeedRadPerSec: 0.72,
    summary: 'BUILDS +1 OVERSHIELD LAYER',
  },
  {
    id: 'hull_repair',
    displayName: 'Hull Repair Drone',
    shortCode: 'HULL',
    role: 'ship_repair',
    subRole: 'hull_repair',
    tier: 1,
    spriteSlotId: 'drone_orbital_strip',
    power: D_HULL_REPAIR.power,
    cooldownMs: 2400,
    scrapCost: D_HULL_REPAIR.scrapCost,
    rarity: D_HULL_REPAIR.rarity,
    isInterior: false,
    interceptsLasers: false,
    orbitalFramePair: 5,
    interiorRow: 0,
    orbitSpeedRadPerSec: 1.15,
    summary: 'WELDS UP TO +4 HULL PLATES',
  },
];

const DRONE_BY_ID: ReadonlyMap<string, ExtendedDroneBlueprint> = new Map(
  DRONE_CATALOG.map((d) => [d.id, d]),
);

export function getDroneBlueprint(id: string): ExtendedDroneBlueprint {
  return DRONE_BY_ID.get(id) ?? DRONE_CATALOG[0]!;
}

/** 2. Bastion Mk.I — Heavy Armored Cruiser (8x6, 12 rooms, Backup Battery L2 + Doors L2 + Basalt crew). */
export const BASTION_A_BLUEPRINT: ShipHullBlueprint = {
  id: 'bastion_a',
  displayName: 'Bastion Mk.I',
  faction: 'conclave_basalt',
  role: 'player',
  spriteSlotId: 'hull_player_bastion_a',
  facing: 1,
  gridCols: 8,
  gridRows: 6,
  maxHull: 30,
  startReactor: 9,
  weaponSlots: 4,
  droneSlots: 2,
  startOrdnance: 10,
  startDroneParts: 3,
  startFuel: 16,
  startWeaponIds: ['anvil_cannon_1', 'pulse_repeater_1', 'breacher_torpedo_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'terran', callsign: 'Vance', roomId: 0 },
    { species: 'basalt', callsign: 'Krag', roomId: 2 },
    { species: 'basalt', callsign: 'Orin', roomId: 9 },
  ],
  startSystemLevels: {
    piloting: 1,
    sensors: 1,
    doors: 2,
    backup_battery: 2,
    shields: 2,
    engines: 2,
    weapons: 3,
    oxygen: 1,
    medbay: 1,
  },
  rooms: [
    { id: 0, gridX: 6, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'piloting', consoleTileIndex: 1 },
    { id: 1, gridX: 4, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'sensors', consoleTileIndex: 0 },
    { id: 2, gridX: 4, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 3, gridX: 4, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 4, gridX: 2, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'weapons', consoleTileIndex: 1 },
    { id: 5, gridX: 2, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'medbay', consoleTileIndex: 0 },
    { id: 6, gridX: 2, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'backup_battery', consoleTileIndex: 0 },
    { id: 7, gridX: 2, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 8, gridX: 2, gridY: 5, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 9, gridX: 0, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'engines', consoleTileIndex: 2 },
    { id: 10, gridX: 0, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 11, gridX: 0, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
  ],
  doors: [
    { id: 0, gridX: 6, gridY: 2, orientation: 'vertical', roomA: 2, roomB: 0, isAirlock: false },
    { id: 1, gridX: 4, gridY: 2, orientation: 'horizontal', roomA: 1, roomB: 2, isAirlock: false },
    { id: 2, gridX: 4, gridY: 4, orientation: 'horizontal', roomA: 2, roomB: 3, isAirlock: false },
    { id: 3, gridX: 4, gridY: 1, orientation: 'vertical', roomA: 5, roomB: 1, isAirlock: false },
    { id: 4, gridX: 4, gridY: 2, orientation: 'vertical', roomA: 4, roomB: 2, isAirlock: false },
    { id: 5, gridX: 4, gridY: 4, orientation: 'vertical', roomA: 6, roomB: 3, isAirlock: false },
    { id: 6, gridX: 2, gridY: 1, orientation: 'horizontal', roomA: 7, roomB: 5, isAirlock: false },
    { id: 7, gridX: 2, gridY: 2, orientation: 'horizontal', roomA: 5, roomB: 4, isAirlock: false },
    { id: 8, gridX: 2, gridY: 4, orientation: 'horizontal', roomA: 4, roomB: 6, isAirlock: false },
    { id: 9, gridX: 2, gridY: 5, orientation: 'horizontal', roomA: 6, roomB: 8, isAirlock: false },
    { id: 10, gridX: 2, gridY: 1, orientation: 'vertical', roomA: 10, roomB: 5, isAirlock: false },
    { id: 11, gridX: 2, gridY: 2, orientation: 'vertical', roomA: 9, roomB: 4, isAirlock: false },
    { id: 12, gridX: 2, gridY: 4, orientation: 'vertical', roomA: 11, roomB: 6, isAirlock: false },
    { id: 13, gridX: 0, gridY: 2, orientation: 'horizontal', roomA: 10, roomB: 9, isAirlock: false },
    { id: 14, gridX: 0, gridY: 4, orientation: 'horizontal', roomA: 9, roomB: 11, isAirlock: false },
    { id: 15, gridX: 0, gridY: 1, orientation: 'vertical', roomA: -1, roomB: 10, isAirlock: true },
    { id: 16, gridX: 0, gridY: 1, orientation: 'horizontal', roomA: -1, roomB: 10, isAirlock: true },
    { id: 17, gridX: 0, gridY: 4, orientation: 'vertical', roomA: -1, roomB: 11, isAirlock: true },
    { id: 18, gridX: 0, gridY: 5, orientation: 'horizontal', roomA: 11, roomB: -1, isAirlock: true },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 144, offsetY: 18, mirrorY: false },
    { slotIndex: 1, offsetX: 144, offsetY: 126, mirrorY: true },
    { slotIndex: 2, offsetX: 98, offsetY: -6, mirrorY: false },
    { slotIndex: 3, offsetX: 98, offsetY: 150, mirrorY: true },
  ],
};

/** 3. Fang Interceptor — Assault Interceptor (9x6, 13 rooms, heavy guns + Clone Bay + Aether power boost). */
export const FANG_A_BLUEPRINT: ShipHullBlueprint = {
  id: 'fang_a',
  displayName: 'Fang Interceptor',
  faction: 'corsair',
  role: 'player',
  spriteSlotId: 'hull_player_fang_a',
  facing: 1,
  gridCols: 9,
  gridRows: 6,
  maxHull: 30,
  startReactor: 9,
  weaponSlots: 4,
  droneSlots: 2,
  startOrdnance: 6,
  startDroneParts: 2,
  startFuel: 16,
  startWeaponIds: ['twin_bolt_1', 'pulse_repeater_1', 'anvil_cannon_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'terran', callsign: 'Kade', roomId: 0 },
    { species: 'chitin', callsign: 'Skir', roomId: 4 },
    { species: 'aether', callsign: 'Lux', roomId: 7 },
  ],
  startSystemLevels: {
    piloting: 1,
    sensors: 1,
    doors: 1,
    shields: 2,
    engines: 3,
    weapons: 4,
    oxygen: 1,
    clone_bay: 1,
  },
  rooms: [
    { id: 0, gridX: 7, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'piloting', consoleTileIndex: 1 },
    { id: 1, gridX: 5, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 2, gridX: 5, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'sensors', consoleTileIndex: 0 },
    { id: 3, gridX: 5, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 4, gridX: 3, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'weapons', consoleTileIndex: 1 },
    { id: 5, gridX: 3, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'clone_bay', consoleTileIndex: 0 },
    { id: 6, gridX: 3, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 7, gridX: 1, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'engines', consoleTileIndex: 2 },
    { id: 8, gridX: 1, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 9, gridX: 1, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 10, gridX: 0, gridY: 2, cols: 1, rows: 2, sizeClass: '1x2', systemId: null, consoleTileIndex: null },
    { id: 11, gridX: 3, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 12, gridX: 3, gridY: 5, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
  ],
  doors: [
    { id: 0, gridX: 7, gridY: 2, orientation: 'vertical', roomA: 1, roomB: 0, isAirlock: false },
    { id: 1, gridX: 5, gridY: 2, orientation: 'horizontal', roomA: 2, roomB: 1, isAirlock: false },
    { id: 2, gridX: 5, gridY: 4, orientation: 'horizontal', roomA: 1, roomB: 3, isAirlock: false },
    { id: 3, gridX: 5, gridY: 1, orientation: 'vertical', roomA: 5, roomB: 2, isAirlock: false },
    { id: 4, gridX: 5, gridY: 2, orientation: 'vertical', roomA: 4, roomB: 1, isAirlock: false },
    { id: 5, gridX: 5, gridY: 4, orientation: 'vertical', roomA: 6, roomB: 3, isAirlock: false },
    { id: 6, gridX: 3, gridY: 1, orientation: 'horizontal', roomA: 11, roomB: 5, isAirlock: false },
    { id: 7, gridX: 3, gridY: 2, orientation: 'horizontal', roomA: 5, roomB: 4, isAirlock: false },
    { id: 8, gridX: 3, gridY: 4, orientation: 'horizontal', roomA: 4, roomB: 6, isAirlock: false },
    { id: 9, gridX: 3, gridY: 5, orientation: 'horizontal', roomA: 6, roomB: 12, isAirlock: false },
    { id: 10, gridX: 3, gridY: 1, orientation: 'vertical', roomA: 8, roomB: 5, isAirlock: false },
    { id: 11, gridX: 3, gridY: 2, orientation: 'vertical', roomA: 7, roomB: 4, isAirlock: false },
    { id: 12, gridX: 3, gridY: 4, orientation: 'vertical', roomA: 9, roomB: 6, isAirlock: false },
    { id: 13, gridX: 1, gridY: 2, orientation: 'horizontal', roomA: 8, roomB: 7, isAirlock: false },
    { id: 14, gridX: 1, gridY: 4, orientation: 'horizontal', roomA: 7, roomB: 9, isAirlock: false },
    { id: 15, gridX: 1, gridY: 2, orientation: 'vertical', roomA: 10, roomB: 7, isAirlock: false },
    { id: 16, gridX: 0, gridY: 2, orientation: 'vertical', roomA: -1, roomB: 10, isAirlock: true },
    { id: 17, gridX: 1, gridY: 1, orientation: 'vertical', roomA: -1, roomB: 8, isAirlock: true },
    { id: 18, gridX: 1, gridY: 4, orientation: 'vertical', roomA: -1, roomB: 9, isAirlock: true },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 152, offsetY: 16, mirrorY: false },
    { slotIndex: 1, offsetX: 152, offsetY: 128, mirrorY: true },
    { slotIndex: 2, offsetX: 104, offsetY: -10, mirrorY: false },
    { slotIndex: 3, offsetX: 104, offsetY: 154, mirrorY: true },
  ],
};

/** 4. Wraith Needle — Stealth Infiltrator (8x4, 11 rooms, starts with Cloaking L1 and NO initial Shields). */
export const WRAITH_A_BLUEPRINT: ShipHullBlueprint = {
  id: 'wraith_a',
  displayName: 'Wraith Needle',
  faction: 'concord',
  role: 'player',
  spriteSlotId: 'hull_player_wraith_a',
  facing: 1,
  gridCols: 8,
  gridRows: 4,
  maxHull: 30,
  startReactor: 8,
  weaponSlots: 3,
  droneSlots: 2,
  startOrdnance: 0,
  startDroneParts: 4,
  startFuel: 16,
  startWeaponIds: ['twin_bolt_1', 'cutter_beam_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'terran', callsign: 'Nyx', roomId: 0 },
    { species: 'prism', callsign: 'Vael', roomId: 1 },
    { species: 'aether', callsign: 'Zeph', roomId: 5 },
  ],
  startSystemLevels: {
    piloting: 1,
    sensors: 2,
    doors: 1,
    engines: 4,
    weapons: 2,
    oxygen: 1,
    medbay: 1,
    cloaking: 1,
  },
  rooms: [
    { id: 0, gridX: 6, gridY: 1, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'piloting', consoleTileIndex: 1 },
    { id: 1, gridX: 5, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'weapons', consoleTileIndex: 0 },
    { id: 2, gridX: 4, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'medbay', consoleTileIndex: 0 },
    { id: 3, gridX: 3, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'cloaking', consoleTileIndex: 0 },
    { id: 4, gridX: 2, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 5, gridX: 1, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'engines', consoleTileIndex: 0 },
    { id: 6, gridX: 2, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'sensors', consoleTileIndex: 0 },
    { id: 7, gridX: 4, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 8, gridX: 2, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 9, gridX: 4, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 10, gridX: 0, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: null, consoleTileIndex: null },
  ],
  doors: [
    { id: 0, gridX: 6, gridY: 1, orientation: 'vertical', roomA: 1, roomB: 0, isAirlock: false },
    { id: 1, gridX: 5, gridY: 1, orientation: 'vertical', roomA: 2, roomB: 1, isAirlock: false },
    { id: 2, gridX: 4, gridY: 1, orientation: 'vertical', roomA: 3, roomB: 2, isAirlock: false },
    { id: 3, gridX: 3, gridY: 1, orientation: 'vertical', roomA: 4, roomB: 3, isAirlock: false },
    { id: 4, gridX: 2, gridY: 1, orientation: 'vertical', roomA: 5, roomB: 4, isAirlock: false },
    { id: 5, gridX: 1, gridY: 1, orientation: 'vertical', roomA: 10, roomB: 5, isAirlock: false },
    { id: 6, gridX: 3, gridY: 1, orientation: 'horizontal', roomA: 6, roomB: 3, isAirlock: false },
    { id: 7, gridX: 4, gridY: 1, orientation: 'horizontal', roomA: 7, roomB: 2, isAirlock: false },
    { id: 8, gridX: 4, gridY: 0, orientation: 'vertical', roomA: 6, roomB: 7, isAirlock: false },
    { id: 9, gridX: 3, gridY: 3, orientation: 'horizontal', roomA: 3, roomB: 8, isAirlock: false },
    { id: 10, gridX: 4, gridY: 3, orientation: 'horizontal', roomA: 2, roomB: 9, isAirlock: false },
    { id: 11, gridX: 4, gridY: 3, orientation: 'vertical', roomA: 8, roomB: 9, isAirlock: false },
    { id: 12, gridX: 0, gridY: 1, orientation: 'vertical', roomA: -1, roomB: 10, isAirlock: true },
    { id: 13, gridX: 0, gridY: 2, orientation: 'vertical', roomA: -1, roomB: 10, isAirlock: true },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 126, offsetY: -6, mirrorY: false },
    { slotIndex: 1, offsetX: 126, offsetY: 102, mirrorY: true },
    { slotIndex: 2, offsetX: 84, offsetY: -22, mirrorY: false },
  ],
};

/** 5. Vexil Carrier — Drone Carrier (8x4, 11 rooms, Drone Control L4 + Vexil crew + 3 starter drones). */
export const CARRIER_A_BLUEPRINT: ShipHullBlueprint = {
  id: 'carrier_a',
  displayName: 'Vexil Carrier',
  faction: 'guild_vexil',
  role: 'player',
  spriteSlotId: 'hull_player_carrier_a',
  facing: 1,
  gridCols: 8,
  gridRows: 4,
  maxHull: 30,
  startReactor: 10,
  weaponSlots: 3,
  droneSlots: 3,
  startOrdnance: 2,
  startDroneParts: 15,
  startFuel: 16,
  startWeaponIds: ['twin_bolt_1', 'pulse_repeater_1'],
  startDroneIds: ['combat_1', 'defense_1', 'sys_repair'],
  startAugmentIds: [],
  startCrew: [
    { species: 'terran', callsign: 'Lina', roomId: 0 },
    { species: 'vexil', callsign: 'T4-K', roomId: 3 },
    { species: 'vexil', callsign: 'M9-R', roomId: 5 },
  ],
  startSystemLevels: {
    piloting: 1,
    sensors: 1,
    doors: 1,
    shields: 2,
    engines: 2,
    weapons: 2,
    drones: 4,
    oxygen: 1,
    medbay: 1,
  },
  rooms: [
    { id: 0, gridX: 6, gridY: 1, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'piloting', consoleTileIndex: 1 },
    { id: 1, gridX: 5, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'weapons', consoleTileIndex: 0 },
    { id: 2, gridX: 4, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 3, gridX: 3, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'drones', consoleTileIndex: 0 },
    { id: 4, gridX: 2, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 5, gridX: 1, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'engines', consoleTileIndex: 0 },
    { id: 6, gridX: 2, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'sensors', consoleTileIndex: 0 },
    { id: 7, gridX: 4, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'medbay', consoleTileIndex: 0 },
    { id: 8, gridX: 2, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 9, gridX: 4, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 10, gridX: 0, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: null, consoleTileIndex: null },
  ],
  doors: [
    { id: 0, gridX: 6, gridY: 1, orientation: 'vertical', roomA: 1, roomB: 0, isAirlock: false },
    { id: 1, gridX: 5, gridY: 1, orientation: 'vertical', roomA: 2, roomB: 1, isAirlock: false },
    { id: 2, gridX: 4, gridY: 1, orientation: 'vertical', roomA: 3, roomB: 2, isAirlock: false },
    { id: 3, gridX: 3, gridY: 1, orientation: 'vertical', roomA: 4, roomB: 3, isAirlock: false },
    { id: 4, gridX: 2, gridY: 1, orientation: 'vertical', roomA: 5, roomB: 4, isAirlock: false },
    { id: 5, gridX: 1, gridY: 1, orientation: 'vertical', roomA: 10, roomB: 5, isAirlock: false },
    { id: 6, gridX: 3, gridY: 1, orientation: 'horizontal', roomA: 6, roomB: 3, isAirlock: false },
    { id: 7, gridX: 4, gridY: 1, orientation: 'horizontal', roomA: 7, roomB: 2, isAirlock: false },
    { id: 8, gridX: 4, gridY: 0, orientation: 'vertical', roomA: 6, roomB: 7, isAirlock: false },
    { id: 9, gridX: 3, gridY: 3, orientation: 'horizontal', roomA: 3, roomB: 8, isAirlock: false },
    { id: 10, gridX: 4, gridY: 3, orientation: 'horizontal', roomA: 2, roomB: 9, isAirlock: false },
    { id: 11, gridX: 4, gridY: 3, orientation: 'vertical', roomA: 8, roomB: 9, isAirlock: false },
    { id: 12, gridX: 0, gridY: 1, orientation: 'vertical', roomA: -1, roomB: 10, isAirlock: true },
    { id: 13, gridX: 0, gridY: 2, orientation: 'vertical', roomA: -1, roomB: 10, isAirlock: true },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 164, offsetY: -2, mirrorY: false },
    { slotIndex: 1, offsetX: 164, offsetY: 98, mirrorY: true },
    { slotIndex: 2, offsetX: 102, offsetY: -26, mirrorY: false },
  ],
};

/** 6. Talon Cutter — Boarding Cutter (6x4, 10 rooms, 2x2 Teleporter + Clone Bay + Chitin boarders + Ferric). */
export const CUTTER_A_BLUEPRINT: ShipHullBlueprint = {
  id: 'cutter_a',
  displayName: 'Talon Cutter',
  faction: 'brood_chitin',
  role: 'player',
  spriteSlotId: 'hull_player_cutter_a',
  facing: 1,
  gridCols: 6,
  gridRows: 4,
  maxHull: 30,
  startReactor: 9,
  weaponSlots: 3,
  droneSlots: 2,
  startOrdnance: 10,
  startDroneParts: 6,
  startFuel: 16,
  startWeaponIds: ['phase_charge_1', 'anvil_cannon_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'vexil', callsign: 'P2-D', roomId: 1 },
    { species: 'chitin', callsign: 'Krix', roomId: 0 },
    { species: 'chitin', callsign: 'Vrax', roomId: 0 },
    { species: 'ferric', callsign: 'Ferro', roomId: 6 },
  ],
  startSystemLevels: {
    piloting: 1,
    sensors: 1,
    doors: 2,
    shields: 2,
    engines: 2,
    weapons: 2,
    teleporter: 2,
    clone_bay: 1,
    oxygen: 1,
  },
  rooms: [
    { id: 0, gridX: 4, gridY: 1, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'teleporter', consoleTileIndex: null },
    { id: 1, gridX: 4, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'piloting', consoleTileIndex: 1 },
    { id: 2, gridX: 4, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 3, gridX: 2, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'weapons', consoleTileIndex: 1 },
    { id: 4, gridX: 2, gridY: 1, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 5, gridX: 2, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'clone_bay', consoleTileIndex: 0 },
    { id: 6, gridX: 1, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'engines', consoleTileIndex: 0 },
    { id: 7, gridX: 0, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'sensors', consoleTileIndex: 0 },
    { id: 8, gridX: 0, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 9, gridX: 0, gridY: 1, cols: 1, rows: 2, sizeClass: '1x2', systemId: null, consoleTileIndex: null },
  ],
  doors: [
    { id: 0, gridX: 4, gridY: 1, orientation: 'horizontal', roomA: 1, roomB: 0, isAirlock: false },
    { id: 1, gridX: 4, gridY: 3, orientation: 'horizontal', roomA: 0, roomB: 2, isAirlock: false },
    { id: 2, gridX: 4, gridY: 0, orientation: 'vertical', roomA: 3, roomB: 1, isAirlock: false },
    { id: 3, gridX: 4, gridY: 1, orientation: 'vertical', roomA: 4, roomB: 0, isAirlock: false },
    { id: 4, gridX: 4, gridY: 3, orientation: 'vertical', roomA: 5, roomB: 2, isAirlock: false },
    { id: 5, gridX: 2, gridY: 1, orientation: 'horizontal', roomA: 3, roomB: 4, isAirlock: false },
    { id: 6, gridX: 2, gridY: 3, orientation: 'horizontal', roomA: 4, roomB: 5, isAirlock: false },
    { id: 7, gridX: 2, gridY: 0, orientation: 'vertical', roomA: 7, roomB: 3, isAirlock: false },
    { id: 8, gridX: 2, gridY: 1, orientation: 'vertical', roomA: 6, roomB: 4, isAirlock: false },
    { id: 9, gridX: 2, gridY: 3, orientation: 'vertical', roomA: 8, roomB: 5, isAirlock: false },
    { id: 10, gridX: 1, gridY: 1, orientation: 'horizontal', roomA: 7, roomB: 6, isAirlock: false },
    { id: 11, gridX: 1, gridY: 3, orientation: 'horizontal', roomA: 6, roomB: 8, isAirlock: false },
    { id: 12, gridX: 1, gridY: 1, orientation: 'vertical', roomA: 9, roomB: 6, isAirlock: false },
    { id: 13, gridX: 0, gridY: 1, orientation: 'vertical', roomA: -1, roomB: 9, isAirlock: true },
    { id: 14, gridX: 0, gridY: 2, orientation: 'vertical', roomA: -1, roomB: 9, isAirlock: true },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 118, offsetY: -18, mirrorY: false },
    { slotIndex: 1, offsetX: 118, offsetY: 114, mirrorY: true },
    { slotIndex: 2, offsetX: 62, offsetY: -26, mirrorY: false },
  ],
};

/** 7. Veil Frigate — Psionic Frigate (9x6, 13 rooms, Mind Control L2 + Hacking L1 + Mycel telepaths, no Sensors). */
export const PSION_A_BLUEPRINT: ShipHullBlueprint = {
  id: 'psion_a',
  displayName: 'Veil Frigate',
  faction: 'veil_mycel',
  role: 'player',
  spriteSlotId: 'hull_player_psion_a',
  facing: 1,
  gridCols: 9,
  gridRows: 6,
  maxHull: 30,
  startReactor: 9,
  weaponSlots: 3,
  droneSlots: 2,
  startOrdnance: 4,
  startDroneParts: 8,
  startFuel: 16,
  startWeaponIds: ['pulse_repeater_1', 'cutter_beam_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'mycel', callsign: 'Spora', roomId: 0 },
    { species: 'mycel', callsign: 'Vell', roomId: 4 },
    { species: 'mycel', callsign: 'Oru', roomId: 5 },
  ],
  startSystemLevels: {
    piloting: 1,
    doors: 1,
    shields: 2,
    engines: 2,
    weapons: 3,
    mind_control: 2,
    hacking: 1,
    oxygen: 1,
    medbay: 1,
  },
  rooms: [
    { id: 0, gridX: 7, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'piloting', consoleTileIndex: 1 },
    { id: 1, gridX: 6, gridY: 2, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'mind_control', consoleTileIndex: 0 },
    { id: 2, gridX: 5, gridY: 2, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'hacking', consoleTileIndex: 0 },
    { id: 3, gridX: 4, gridY: 2, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 4, gridX: 3, gridY: 2, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'weapons', consoleTileIndex: 0 },
    { id: 5, gridX: 1, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'engines', consoleTileIndex: 2 },
    { id: 6, gridX: 0, gridY: 2, cols: 1, rows: 2, sizeClass: '1x2', systemId: null, consoleTileIndex: null },
    { id: 7, gridX: 2, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'medbay', consoleTileIndex: 0 },
    { id: 8, gridX: 2, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 9, gridX: 2, gridY: 0, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 10, gridX: 2, gridY: 5, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 11, gridX: 4, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 12, gridX: 4, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
  ],
  doors: [
    { id: 0, gridX: 7, gridY: 2, orientation: 'vertical', roomA: 1, roomB: 0, isAirlock: false },
    { id: 1, gridX: 6, gridY: 2, orientation: 'vertical', roomA: 2, roomB: 1, isAirlock: false },
    { id: 2, gridX: 5, gridY: 2, orientation: 'vertical', roomA: 3, roomB: 2, isAirlock: false },
    { id: 3, gridX: 4, gridY: 2, orientation: 'vertical', roomA: 4, roomB: 3, isAirlock: false },
    { id: 4, gridX: 3, gridY: 2, orientation: 'vertical', roomA: 5, roomB: 4, isAirlock: false },
    { id: 5, gridX: 1, gridY: 2, orientation: 'vertical', roomA: 6, roomB: 5, isAirlock: false },
    { id: 6, gridX: 2, gridY: 1, orientation: 'horizontal', roomA: 9, roomB: 7, isAirlock: false },
    { id: 7, gridX: 3, gridY: 2, orientation: 'horizontal', roomA: 7, roomB: 4, isAirlock: false },
    { id: 8, gridX: 4, gridY: 1, orientation: 'vertical', roomA: 7, roomB: 11, isAirlock: false },
    { id: 9, gridX: 4, gridY: 2, orientation: 'horizontal', roomA: 11, roomB: 3, isAirlock: false },
    { id: 10, gridX: 3, gridY: 4, orientation: 'horizontal', roomA: 4, roomB: 8, isAirlock: false },
    { id: 11, gridX: 4, gridY: 4, orientation: 'vertical', roomA: 8, roomB: 12, isAirlock: false },
    { id: 12, gridX: 4, gridY: 4, orientation: 'horizontal', roomA: 3, roomB: 12, isAirlock: false },
    { id: 13, gridX: 2, gridY: 5, orientation: 'horizontal', roomA: 8, roomB: 10, isAirlock: false },
    { id: 14, gridX: 0, gridY: 2, orientation: 'vertical', roomA: -1, roomB: 6, isAirlock: true },
    { id: 15, gridX: 0, gridY: 3, orientation: 'vertical', roomA: -1, roomB: 6, isAirlock: true },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 168, offsetY: 18, mirrorY: false },
    { slotIndex: 1, offsetX: 168, offsetY: 126, mirrorY: true },
    { slotIndex: 2, offsetX: 106, offsetY: -6, mirrorY: false },
  ],
};

export interface PlayerHullHangarMeta {
  readonly id: string;
  readonly shortLabel: string;
  readonly roleTag: string;
  readonly badge: string;
  readonly accentColor: string;
  readonly summary: string;
  readonly initialReactorAlloc: Partial<Readonly<Record<SystemId, number>>>;
}

export const PLAYER_HULL_POOL: readonly ShipHullBlueprint[] = [
  VANGUARD_A_BLUEPRINT,
  BASTION_A_BLUEPRINT,
  FANG_A_BLUEPRINT,
  WRAITH_A_BLUEPRINT,
  CARRIER_A_BLUEPRINT,
  CUTTER_A_BLUEPRINT,
  PSION_A_BLUEPRINT,
];

export const PLAYER_HULL_META: Readonly<Record<string, PlayerHullHangarMeta>> = {
  vanguard_a: {
    id: 'vanguard_a',
    shortLabel: 'VANG',
    roleTag: 'BALANCED CRUISER',
    badge: 'BALANCED',
    accentColor: '#7eb2dd',
    summary: 'VERSATILE FRIGATE WITH PULSE + TORPEDO ARSENAL.',
    initialReactorAlloc: { shields: 2, weapons: 3, engines: 2, oxygen: 1, medbay: 0 },
  },
  bastion_a: {
    id: 'bastion_a',
    shortLabel: 'BAST',
    roleTag: 'HEAVY ARMORED CRUISER',
    badge: 'ARMOR+BAT',
    accentColor: '#d9894a',
    summary: 'FIRE-IMMUNE BASALT CREW, BLAST DOORS & BATTERY.',
    initialReactorAlloc: { shields: 2, weapons: 3, engines: 2, oxygen: 1, medbay: 1 },
  },
  fang_a: {
    id: 'fang_a',
    shortLabel: 'FANG',
    roleTag: 'ASSAULT INTERCEPTOR',
    badge: 'CLONE+GUN',
    accentColor: '#d95353',
    summary: 'HIGH FIREPOWER, CLONE BAY & AETHER BONUS PWR.',
    initialReactorAlloc: { shields: 2, weapons: 4, engines: 2, oxygen: 1, clone_bay: 0 },
  },
  wraith_a: {
    id: 'wraith_a',
    shortLabel: 'WRTH',
    roleTag: 'STEALTH INFILTRATOR',
    badge: 'CLOAK/0SHD',
    accentColor: '#4fd1a5',
    summary: 'NO INITIAL SHIELDS. CLOAKING L1 + PRISM WARDEN.',
    initialReactorAlloc: { engines: 3, weapons: 2, cloaking: 1, oxygen: 1, medbay: 1 },
  },
  carrier_a: {
    id: 'carrier_a',
    shortLabel: 'CARR',
    roleTag: 'DRONE CARRIER',
    badge: 'DRONES',
    accentColor: '#49c6f2',
    summary: 'DRONE CONTROL L4, 3 BOTS & VEXIL REPAIR CREW.',
    initialReactorAlloc: { shields: 2, weapons: 1, drones: 4, engines: 2, oxygen: 1, medbay: 0 },
  },
  cutter_a: {
    id: 'cutter_a',
    shortLabel: 'CUTR',
    roleTag: 'BOARDING CUTTER',
    badge: 'TELEPORT',
    accentColor: '#f26a5a',
    summary: '4-PAD TELEPORTER, CHITIN BOARDERS & CLONE BAY.',
    initialReactorAlloc: { shields: 2, weapons: 2, teleporter: 2, engines: 1, oxygen: 1, clone_bay: 1 },
  },
  psion_a: {
    id: 'psion_a',
    shortLabel: 'PSIO',
    roleTag: 'PSIONIC FRIGATE',
    badge: 'MIND+HACK',
    accentColor: '#d98be6',
    summary: 'MYCEL TELEPATHS (NO SENSORS), MIND CTRL & HACK.',
    initialReactorAlloc: { shields: 2, weapons: 3, mind_control: 1, hacking: 1, engines: 1, oxygen: 1, medbay: 0 },
  },
};

export function getPlayerHullMeta(id: string): PlayerHullHangarMeta {
  return PLAYER_HULL_META[id] ?? PLAYER_HULL_META.vanguard_a!;
}

/** 6x5 Corsair Raider (7 connected rooms, exact `parityCatalog.ts` weapon slots). */
export const CORSAIR_RAIDER_BLUEPRINT: ShipHullBlueprint = {
  id: 'corsair_raider',
  displayName: 'Corsair Raider',
  faction: 'corsair',
  role: 'enemy',
  spriteSlotId: 'hull_enemy_fighter',
  facing: -1,
  gridCols: 6,
  gridRows: 5,
  maxHull: 10,
  startReactor: 7,
  weaponSlots: 3,
  droneSlots: 2,
  startOrdnance: 4,
  startDroneParts: 1,
  startFuel: 2,
  startWeaponIds: ['twin_bolt_1', 'anvil_cannon_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'chitin', callsign: 'Vex', roomId: 0 },
    { species: 'terran', callsign: 'Korr', roomId: 1 },
    { species: 'basalt', callsign: 'Durn', roomId: 5 },
  ],
  startSystemLevels: {
    piloting: 1,
    weapons: 2,
    shields: 2,
    oxygen: 1,
    medbay: 1,
    engines: 2,
    doors: 1,
  },
  rooms: [
    { id: 0, gridX: 0, gridY: 2, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'piloting', consoleTileIndex: 0 },
    { id: 1, gridX: 2, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'weapons', consoleTileIndex: 0 },
    { id: 2, gridX: 2, gridY: 2, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'shields', consoleTileIndex: 0 },
    { id: 3, gridX: 2, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 4, gridX: 4, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'medbay', consoleTileIndex: 1 },
    { id: 5, gridX: 4, gridY: 2, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'engines', consoleTileIndex: 1 },
    { id: 6, gridX: 4, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 1 },
  ],
  doors: [
    { id: 0, gridX: 2, gridY: 2, orientation: 'vertical', roomA: 0, roomB: 2, isAirlock: false },
    { id: 1, gridX: 2, gridY: 2, orientation: 'horizontal', roomA: 1, roomB: 2, isAirlock: false },
    { id: 2, gridX: 2, gridY: 3, orientation: 'horizontal', roomA: 2, roomB: 3, isAirlock: false },
    { id: 3, gridX: 4, gridY: 1, orientation: 'vertical', roomA: 1, roomB: 4, isAirlock: false },
    { id: 4, gridX: 4, gridY: 2, orientation: 'vertical', roomA: 2, roomB: 5, isAirlock: false },
    { id: 5, gridX: 4, gridY: 3, orientation: 'vertical', roomA: 3, roomB: 6, isAirlock: false },
    { id: 6, gridX: 4, gridY: 2, orientation: 'horizontal', roomA: 4, roomB: 5, isAirlock: false },
    { id: 7, gridX: 4, gridY: 3, orientation: 'horizontal', roomA: 5, roomB: 6, isAirlock: false },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 38, offsetY: 24, mirrorY: false },
    { slotIndex: 1, offsetX: 38, offsetY: 96, mirrorY: true },
    { slotIndex: 2, offsetX: 66, offsetY: 16, mirrorY: false },
  ],
};

/** 6x5 Directorate Scout (agile patrol hull, 6 connected rooms). */
export const DIRECTORATE_SCOUT_BLUEPRINT: ShipHullBlueprint = {
  id: 'directorate_scout',
  displayName: 'Directorate Scout',
  faction: 'directorate',
  role: 'enemy',
  spriteSlotId: 'hull_enemy_scout',
  facing: -1,
  gridCols: 6,
  gridRows: 5,
  maxHull: 9,
  startReactor: 7,
  weaponSlots: 2,
  droneSlots: 1,
  startOrdnance: 3,
  startDroneParts: 1,
  startFuel: 3,
  startWeaponIds: ['pulse_repeater_1', 'cutter_beam_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'terran', callsign: 'Hal', roomId: 0 },
    { species: 'vexil', callsign: 'Rix-2', roomId: 1 },
    { species: 'terran', callsign: 'Mora', roomId: 4 },
  ],
  startSystemLevels: {
    piloting: 1,
    weapons: 3,
    shields: 2,
    oxygen: 1,
    engines: 2,
    doors: 1,
  },
  rooms: [
    { id: 0, gridX: 0, gridY: 2, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'piloting', consoleTileIndex: 0 },
    { id: 1, gridX: 2, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'weapons', consoleTileIndex: 0 },
    { id: 2, gridX: 2, gridY: 2, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'shields', consoleTileIndex: 0 },
    { id: 3, gridX: 2, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 4, gridX: 4, gridY: 2, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'engines', consoleTileIndex: 1 },
    { id: 5, gridX: 4, gridY: 3, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 1 },
  ],
  doors: [
    { id: 0, gridX: 2, gridY: 2, orientation: 'vertical', roomA: 0, roomB: 2, isAirlock: false },
    { id: 1, gridX: 2, gridY: 2, orientation: 'horizontal', roomA: 1, roomB: 2, isAirlock: false },
    { id: 2, gridX: 2, gridY: 3, orientation: 'horizontal', roomA: 2, roomB: 3, isAirlock: false },
    { id: 3, gridX: 4, gridY: 2, orientation: 'vertical', roomA: 2, roomB: 4, isAirlock: false },
    { id: 4, gridX: 4, gridY: 3, orientation: 'vertical', roomA: 3, roomB: 5, isAirlock: false },
    { id: 5, gridX: 4, gridY: 3, orientation: 'horizontal', roomA: 4, roomB: 5, isAirlock: false },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 38, offsetY: 26, mirrorY: false },
    { slotIndex: 1, offsetX: 38, offsetY: 94, mirrorY: true },
  ],
};

/** 6x5 Corsair Enforcer (heavier mid-sector encounter with flak + laser). */
export const CORSAIR_CRUISER_BLUEPRINT: ShipHullBlueprint = {
  ...CORSAIR_RAIDER_BLUEPRINT,
  id: 'corsair_cruiser',
  displayName: 'Corsair Enforcer',
  spriteSlotId: 'hull_enemy_cruiser',
  maxHull: 13,
  startReactor: 10,
  startWeaponIds: ['shrapnel_flak_1', 'anvil_cannon_1'],
  startSystemLevels: {
    piloting: 1,
    weapons: 3,
    shields: 4,
    oxygen: 1,
    medbay: 1,
    engines: 2,
    doors: 2,
  },
  startCrew: [
    { species: 'terran', callsign: 'Brak', roomId: 0 },
    { species: 'chitin', callsign: 'Klak', roomId: 1 },
    { species: 'basalt', callsign: 'Gran', roomId: 2 },
    { species: 'vexil', callsign: 'T0-M', roomId: 5 },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 34, offsetY: 22, mirrorY: false },
    { slotIndex: 1, offsetX: 34, offsetY: 98, mirrorY: true },
    { slotIndex: 2, offsetX: 66, offsetY: 12, mirrorY: false },
  ],
};

export type FlagshipBayId = FlagshipArtilleryBaySpec['id'];

export const FLAGSHIP_PHASE_IDS: Readonly<Record<1 | 2 | 3, string>> = {
  1: 'flagship_phase_1',
  2: 'flagship_phase_2',
  3: 'flagship_phase_3',
};

export const FLAGSHIP_BAY_ROOM_ID: Readonly<Record<FlagshipBayId, number>> = {
  tri_pulse: 9,
  salvo_torpedo: 10,
  tri_ion: 11,
  lance_beam: 12,
};

export const FLAGSHIP_BAY_WEAPON_ID: Readonly<Record<FlagshipBayId, string>> = {
  tri_pulse: 'boss_tri_pulse',
  salvo_torpedo: 'boss_salvo_torpedo',
  tri_ion: 'boss_tri_ion',
  lance_beam: 'boss_lance_beam',
};

export const FLAGSHIP_BAY_SHORT_LABEL: Readonly<Record<FlagshipBayId, string>> = {
  tri_pulse: 'LSR',
  salvo_torpedo: 'MSL',
  tri_ion: 'ION',
  lance_beam: 'BEM',
};

export function getFlagshipBayForWeaponId(weaponId: string): FlagshipBayId | null {
  if (weaponId === 'boss_tri_pulse') return 'tri_pulse';
  if (weaponId === 'boss_salvo_torpedo') return 'salvo_torpedo';
  if (weaponId === 'boss_tri_ion') return 'tri_ion';
  if (weaponId === 'boss_lance_beam') return 'lance_beam';
  return null;
}

export function getFlagshipBayForRoomId(roomId: number): FlagshipBayId | null {
  if (roomId === 9) return 'tri_pulse';
  if (roomId === 10) return 'salvo_torpedo';
  if (roomId === 11) return 'tri_ion';
  if (roomId === 12) return 'lance_beam';
  return null;
}

export function isFlagshipBlueprintId(blueprintId: string): boolean {
  return (
    blueprintId === 'flagship_phase_1' ||
    blueprintId === 'flagship_phase_2' ||
    blueprintId === 'flagship_phase_3'
  );
}

export function getFlagshipPhaseFromBlueprintId(blueprintId: string): 1 | 2 | 3 | null {
  if (blueprintId === 'flagship_phase_1') return 1;
  if (blueprintId === 'flagship_phase_2') return 2;
  if (blueprintId === 'flagship_phase_3') return 3;
  return null;
}

const FLAGSHIP_PHASE_1_SPEC = FLAGSHIP_SPEC.phases[0]!;
const FLAGSHIP_PHASE_2_SPEC = FLAGSHIP_SPEC.phases[1]!;
const FLAGSHIP_PHASE_3_SPEC = FLAGSHIP_SPEC.phases[2]!;

const FLAGSHIP_CORE_DOORS_SPLIT: readonly DoorBlueprint[] = [
  { id: 0, gridX: 2, gridY: 3, orientation: 'vertical', roomA: 0, roomB: 1, isAirlock: false },
  { id: 1, gridX: 2, gridY: 4, orientation: 'vertical', roomA: 0, roomB: 2, isAirlock: false },
  { id: 2, gridX: 2, gridY: 4, orientation: 'horizontal', roomA: 1, roomB: 2, isAirlock: false },
  { id: 3, gridX: 3, gridY: 3, orientation: 'vertical', roomA: 1, roomB: 3, isAirlock: false },
  { id: 4, gridX: 3, gridY: 4, orientation: 'vertical', roomA: 2, roomB: 3, isAirlock: false },
  { id: 5, gridX: 4, gridY: 3, orientation: 'vertical', roomA: 3, roomB: 4, isAirlock: false },
  { id: 6, gridX: 4, gridY: 4, orientation: 'vertical', roomA: 3, roomB: 5, isAirlock: false },
  { id: 7, gridX: 4, gridY: 4, orientation: 'horizontal', roomA: 4, roomB: 5, isAirlock: false },
  { id: 8, gridX: 5, gridY: 3, orientation: 'vertical', roomA: 4, roomB: 6, isAirlock: false },
  { id: 9, gridX: 5, gridY: 4, orientation: 'vertical', roomA: 5, roomB: 8, isAirlock: false },
  { id: 10, gridX: 5, gridY: 4, orientation: 'horizontal', roomA: 6, roomB: 8, isAirlock: false },
];

const FLAGSHIP_CORE_DOORS_PHASE3: readonly DoorBlueprint[] = [
  { id: 0, gridX: 2, gridY: 3, orientation: 'vertical', roomA: 0, roomB: 1, isAirlock: false },
  { id: 1, gridX: 2, gridY: 4, orientation: 'vertical', roomA: 0, roomB: 1, isAirlock: false },
  { id: 3, gridX: 3, gridY: 3, orientation: 'vertical', roomA: 1, roomB: 3, isAirlock: false },
  { id: 4, gridX: 3, gridY: 4, orientation: 'vertical', roomA: 1, roomB: 3, isAirlock: false },
  { id: 5, gridX: 4, gridY: 3, orientation: 'vertical', roomA: 3, roomB: 4, isAirlock: false },
  { id: 6, gridX: 4, gridY: 4, orientation: 'vertical', roomA: 3, roomB: 5, isAirlock: false },
  { id: 7, gridX: 4, gridY: 4, orientation: 'horizontal', roomA: 4, roomB: 5, isAirlock: false },
  { id: 8, gridX: 5, gridY: 3, orientation: 'vertical', roomA: 4, roomB: 6, isAirlock: false },
  { id: 9, gridX: 5, gridY: 4, orientation: 'vertical', roomA: 5, roomB: 8, isAirlock: false },
  { id: 10, gridX: 5, gridY: 4, orientation: 'horizontal', roomA: 6, roomB: 8, isAirlock: false },
];

const FLAGSHIP_CORE_CREW: ShipHullBlueprint['startCrew'] = [
  { species: 'terran', callsign: 'Vark', roomId: 0 },
  { species: 'terran', callsign: 'Renn', roomId: 3 },
  { species: 'terran', callsign: 'Malk', roomId: 3 },
  { species: 'terran', callsign: 'Thal', roomId: 4 },
  { species: 'terran', callsign: 'Kov', roomId: 5 },
  { species: 'terran', callsign: 'Benn', roomId: 6 },
  { species: 'terran', callsign: 'Sera', roomId: 8 },
];

/**
 * Sovereign Dreadnought — Phase 1 (`hull_boss_phase_1`, 184x220 flipped left-facing).
 * 7x8 deck (168x192) centered zero-offset over spine anchor (92, 110); core rooms span gx=1..5 inside
 * the baked ribbed deck bed and isolated artillery bays mount along wing column gx=4 so every single
 * active room pixel sits 100% inside opaque armor with generous nose/tail/wingtip margin.
 */
export const FLAGSHIP_PHASE_1_BLUEPRINT: ShipHullBlueprint = {
  id: 'flagship_phase_1',
  displayName: `${FLAGSHIP_SPEC.name} I`,
  faction: 'directorate',
  role: 'boss',
  spriteSlotId: 'hull_boss_phase_1',
  facing: -1,
  gridCols: 7,
  gridRows: 8,
  maxHull: FLAGSHIP_PHASE_1_SPEC.hull,
  startReactor: 42,
  weaponSlots: 4,
  droneSlots: 0,
  startOrdnance: 99,
  startDroneParts: 99,
  startFuel: 0,
  startWeaponIds: ['boss_tri_ion', 'boss_tri_pulse', 'boss_salvo_torpedo', 'boss_lance_beam'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    ...FLAGSHIP_CORE_CREW,
    { species: 'terran', callsign: 'Sorn', roomId: FLAGSHIP_BAY_ROOM_ID.tri_ion },
    { species: 'terran', callsign: 'Kael', roomId: FLAGSHIP_BAY_ROOM_ID.tri_pulse },
    { species: 'terran', callsign: 'Drax', roomId: FLAGSHIP_BAY_ROOM_ID.salvo_torpedo },
    { species: 'terran', callsign: 'Tarn', roomId: FLAGSHIP_BAY_ROOM_ID.lance_beam },
  ],
  startSystemLevels: {
    piloting: 3,
    shields: FLAGSHIP_PHASE_1_SPEC.shieldsStandard,
    engines: FLAGSHIP_PHASE_1_SPEC.engines,
    oxygen: 2,
    cloaking: 2,
    hacking: 3,
    medbay: 3,
    doors: 3,
    artillery: 4,
  },
  rooms: [
    { id: 0, gridX: 1, gridY: 3, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'piloting', consoleTileIndex: 0 },
    { id: 1, gridX: 2, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'cloaking', consoleTileIndex: 0 },
    { id: 2, gridX: 2, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'hacking', consoleTileIndex: 0 },
    { id: 3, gridX: 3, gridY: 3, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 4, gridX: 4, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'medbay', consoleTileIndex: 0 },
    { id: 5, gridX: 4, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 6, gridX: 5, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 8, gridX: 5, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'engines', consoleTileIndex: 0 },
    // 4 isolated wing-pod & inner-shoulder artillery weapon bays (no doors connecting to core deck)
    { id: 11, gridX: 4, gridY: 0, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
    { id: 9, gridX: 4, gridY: 2, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
    { id: 10, gridX: 4, gridY: 5, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
    { id: 12, gridX: 4, gridY: 7, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
  ],
  doors: FLAGSHIP_CORE_DOORS_SPLIT,
  hardpoints: [
    { slotIndex: 0, offsetX: 98, offsetY: 12, mirrorY: false },
    { slotIndex: 1, offsetX: 98, offsetY: 60, mirrorY: false },
    { slotIndex: 2, offsetX: 98, offsetY: 132, mirrorY: true },
    { slotIndex: 3, offsetX: 98, offsetY: 180, mirrorY: true },
  ],
};

/**
 * Sovereign Dreadnought — Phase 2 (`hull_boss_phase_2`, upper outer wing sheared off).
 * Upper outer Tri-Ion bay (room 11) is detached/disabled; Drone Control L8 deploys Boarding,
 * Combat, and Defense drones alongside periodic Drone Overload Power Surges.
 */
export const FLAGSHIP_PHASE_2_BLUEPRINT: ShipHullBlueprint = {
  id: 'flagship_phase_2',
  displayName: `${FLAGSHIP_SPEC.name} II`,
  faction: 'directorate',
  role: 'boss',
  spriteSlotId: 'hull_boss_phase_2',
  facing: -1,
  gridCols: 7,
  gridRows: 8,
  maxHull: FLAGSHIP_PHASE_2_SPEC.hull,
  startReactor: 44,
  weaponSlots: 3,
  droneSlots: 3,
  startOrdnance: 99,
  startDroneParts: 99,
  startFuel: 0,
  startWeaponIds: ['boss_tri_pulse', 'boss_salvo_torpedo', 'boss_lance_beam'],
  startDroneIds: ['boarding', 'combat_1', 'defense_1'],
  startAugmentIds: [],
  startCrew: [
    ...FLAGSHIP_CORE_CREW,
    { species: 'terran', callsign: 'Kael', roomId: FLAGSHIP_BAY_ROOM_ID.tri_pulse },
    { species: 'terran', callsign: 'Drax', roomId: FLAGSHIP_BAY_ROOM_ID.salvo_torpedo },
    { species: 'terran', callsign: 'Tarn', roomId: FLAGSHIP_BAY_ROOM_ID.lance_beam },
  ],
  startSystemLevels: {
    piloting: 3,
    shields: FLAGSHIP_PHASE_2_SPEC.shieldsStandard,
    engines: FLAGSHIP_PHASE_2_SPEC.engines,
    oxygen: 2,
    drones: 8,
    medbay: 3,
    artillery: 4,
  },
  rooms: [
    { id: 0, gridX: 1, gridY: 3, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'piloting', consoleTileIndex: 0 },
    { id: 1, gridX: 2, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: null, consoleTileIndex: null },
    { id: 2, gridX: 2, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'drones', consoleTileIndex: 0 },
    { id: 3, gridX: 3, gridY: 3, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 4, gridX: 4, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'medbay', consoleTileIndex: 0 },
    { id: 5, gridX: 4, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: null, consoleTileIndex: null },
    { id: 6, gridX: 5, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 8, gridX: 5, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'engines', consoleTileIndex: 0 },
    // 3 surviving isolated artillery bays (upper outer Tri-Ion bay sheared off)
    { id: 9, gridX: 4, gridY: 2, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
    { id: 10, gridX: 4, gridY: 5, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
    { id: 12, gridX: 4, gridY: 7, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
  ],
  doors: FLAGSHIP_CORE_DOORS_SPLIT,
  hardpoints: [
    { slotIndex: 0, offsetX: 98, offsetY: 60, mirrorY: false },
    { slotIndex: 1, offsetX: 98, offsetY: 132, mirrorY: true },
    { slotIndex: 2, offsetX: 98, offsetY: 180, mirrorY: true },
  ],
};

/**
 * Sovereign Dreadnought — Phase 3 (`hull_boss_phase_3`, both outer wings sheared off).
 * Central command core pod with 2 surviving inner artillery bays (Tri-Pulse & Salvo Torpedo),
 * 12 HP regenerating Super-Shield, Teleporter L2, Mind Control L3, and alternating surges.
 */
export const FLAGSHIP_PHASE_3_BLUEPRINT: ShipHullBlueprint = {
  id: 'flagship_phase_3',
  displayName: `${FLAGSHIP_SPEC.name} III`,
  faction: 'directorate',
  role: 'boss',
  spriteSlotId: 'hull_boss_phase_3',
  facing: -1,
  gridCols: 7,
  gridRows: 8,
  maxHull: FLAGSHIP_PHASE_3_SPEC.hull,
  startReactor: 32,
  weaponSlots: 2,
  droneSlots: 0,
  startOrdnance: 99,
  startDroneParts: 99,
  startFuel: 0,
  startWeaponIds: ['boss_tri_pulse', 'boss_salvo_torpedo'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    ...FLAGSHIP_CORE_CREW,
    { species: 'terran', callsign: 'Kael', roomId: FLAGSHIP_BAY_ROOM_ID.tri_pulse },
    { species: 'terran', callsign: 'Drax', roomId: FLAGSHIP_BAY_ROOM_ID.salvo_torpedo },
  ],
  startSystemLevels: {
    piloting: 3,
    shields: FLAGSHIP_PHASE_3_SPEC.shieldsStandard,
    engines: FLAGSHIP_PHASE_3_SPEC.engines,
    oxygen: 2,
    teleporter: 2,
    mind_control: 3,
    medbay: 3,
    artillery: 4,
  },
  rooms: [
    { id: 0, gridX: 1, gridY: 3, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'piloting', consoleTileIndex: 0 },
    { id: 1, gridX: 2, gridY: 3, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'teleporter', consoleTileIndex: 0 },
    { id: 3, gridX: 3, gridY: 3, cols: 1, rows: 2, sizeClass: '1x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 4, gridX: 4, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'medbay', consoleTileIndex: 0 },
    { id: 5, gridX: 4, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'mind_control', consoleTileIndex: 0 },
    { id: 6, gridX: 5, gridY: 3, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 8, gridX: 5, gridY: 4, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'engines', consoleTileIndex: 0 },
    // 2 surviving inner isolated artillery bays (both outer wing bays sheared off)
    { id: 9, gridX: 4, gridY: 2, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
    { id: 10, gridX: 4, gridY: 5, cols: 1, rows: 1, sizeClass: '1x1', systemId: 'artillery', consoleTileIndex: 0 },
  ],
  doors: FLAGSHIP_CORE_DOORS_PHASE3,
  hardpoints: [
    { slotIndex: 0, offsetX: 98, offsetY: 60, mirrorY: false },
    { slotIndex: 1, offsetX: 98, offsetY: 132, mirrorY: true },
  ],
};

export const FLAGSHIP_HULL_POOL: readonly ShipHullBlueprint[] = [
  FLAGSHIP_PHASE_1_BLUEPRINT,
  FLAGSHIP_PHASE_2_BLUEPRINT,
  FLAGSHIP_PHASE_3_BLUEPRINT,
];

export const ENEMY_HULL_POOL: readonly ShipHullBlueprint[] = [
  CORSAIR_RAIDER_BLUEPRINT,
  DIRECTORATE_SCOUT_BLUEPRINT,
  CORSAIR_CRUISER_BLUEPRINT,
];

const HULL_BY_ID: ReadonlyMap<string, ShipHullBlueprint> = new Map([
  ...PLAYER_HULL_POOL.map((bp) => [bp.id, bp] as const),
  ...FLAGSHIP_HULL_POOL.map((bp) => [bp.id, bp] as const),
  [CORSAIR_RAIDER_BLUEPRINT.id, CORSAIR_RAIDER_BLUEPRINT],
  [DIRECTORATE_SCOUT_BLUEPRINT.id, DIRECTORATE_SCOUT_BLUEPRINT],
  [CORSAIR_CRUISER_BLUEPRINT.id, CORSAIR_CRUISER_BLUEPRINT],
]);

export function getHullBlueprint(id: string): ShipHullBlueprint {
  return HULL_BY_ID.get(id) ?? VANGUARD_A_BLUEPRINT;
}

export function computeShipLayoutOrigin(
  side: ShipSide,
  blueprint: ShipHullBlueprint,
  isBoss: boolean,
): Point2 {
  const mode = isBoss ? CLASSIC_HUD_LAYOUT.combatModes.boss : CLASSIC_HUD_LAYOUT.combatModes.standard;
  const pane = side === 'player' ? mode.playerPane : mode.enemyPane;
  const deckW = blueprint.gridCols * DISPLAY_CONTRACT.deckTilePx;
  const deckH = blueprint.gridRows * DISPLAY_CONTRACT.deckTilePx;
  const x = pane.x + Math.floor((pane.w - deckW) / 2) + (side === 'enemy' ? 2 : 0);
  const y = pane.y + Math.floor((pane.h - deckH) / 2) + (side === 'enemy' && blueprint.role !== 'boss' ? 2 : 0);
  return { x, y };
}

export function computeHitBoundary(
  side: ShipSide,
  blueprint: ShipHullBlueprint,
  originX: number,
  originY: number,
  isBoss: boolean = blueprint.role === 'boss',
): HitResolutionBoundary {
  const deckW = blueprint.gridCols * DISPLAY_CONTRACT.deckTilePx;
  const deckH = blueprint.gridRows * DISPLAY_CONTRACT.deckTilePx;
  const cx = originX + Math.floor(deckW / 2);
  const cy = originY + Math.floor(deckH / 2);
  const isBossHull = blueprint.role === 'boss';
  const rx = isBossHull ? 98 : Math.floor(deckW / 2) + 27;
  const ry = isBossHull
    ? blueprint.id === 'flagship_phase_3'
      ? 84
      : 108
    : Math.floor(deckH / 2) + 25;
  const mode = isBoss ? CLASSIC_HUD_LAYOUT.combatModes.boss : CLASSIC_HUD_LAYOUT.combatModes.standard;
  return {
    side,
    facing: blueprint.facing,
    shieldEllipse: { cx, cy, rx, ry },
    shieldHitPlaneX: side === 'player' ? cx + rx - 2 : cx - rx + 2,
    hullHitPlaneX:
      side === 'player'
        ? Math.min(originX + deckW + 8, mode.defaultPlayerHitPlaneX)
        : Math.max(originX - 8, mode.defaultEnemyHitPlaneX),
  };
}

export function getRoomRectPx(originX: number, originY: number, room: RoomBlueprint): PixelRect {
  const t = DISPLAY_CONTRACT.deckTilePx;
  return {
    x: originX + room.gridX * t,
    y: originY + room.gridY * t,
    w: room.cols * t,
    h: room.rows * t,
  };
}

export function getRoomCenterPx(originX: number, originY: number, room: RoomBlueprint): Point2 {
  const rect = getRoomRectPx(originX, originY, room);
  return {
    x: rect.x + Math.floor(rect.w / 2),
    y: rect.y + Math.floor(rect.h / 2),
  };
}

export function getTileFootPointPx(
  originX: number,
  originY: number,
  room: RoomBlueprint,
  tileIndex: number,
): Point2 {
  const t = DISPLAY_CONTRACT.deckTilePx;
  const maxTile = room.cols * room.rows - 1;
  const clamped = Math.max(0, Math.min(maxTile, tileIndex));
  const gx = clamped % room.cols;
  const gy = Math.floor(clamped / room.cols);
  return {
    x: originX + (room.gridX + gx) * t + 12,
    y: originY + (room.gridY + gy) * t + 21,
  };
}

export function getDoorAnchorPx(originX: number, originY: number, door: DoorBlueprint): Point2 {
  const t = DISPLAY_CONTRACT.deckTilePx;
  if (door.orientation === 'vertical') {
    return { x: originX + door.gridX * t, y: originY + door.gridY * t + 12 };
  }
  return { x: originX + door.gridX * t + 12, y: originY + door.gridY * t };
}

export function getHardpointMountPx(
  blueprint: ShipHullBlueprint,
  originX: number,
  originY: number,
  slotIndex: number,
): { readonly x: number; readonly y: number; readonly mirrorY: boolean } {
  const hp = blueprint.hardpoints[slotIndex] ?? {
    slotIndex,
    offsetX: blueprint.facing === 1 ? blueprint.gridCols * 16 : 36,
    offsetY: 20 + slotIndex * 28,
    mirrorY: slotIndex % 2 === 1,
  };
  return {
    x: originX + hp.offsetX,
    y: originY + hp.offsetY,
    mirrorY: hp.mirrorY,
  };
}

export function getHardpointMuzzlePx(
  blueprint: ShipHullBlueprint,
  originX: number,
  originY: number,
  slotIndex: number,
): Point2 {
  const m = getHardpointMountPx(blueprint, originX, originY, slotIndex);
  const barrelLen = blueprint.role === 'boss' ? 28 : 20;
  return {
    x: m.x + blueprint.facing * barrelLen,
    y: m.y,
  };
}
