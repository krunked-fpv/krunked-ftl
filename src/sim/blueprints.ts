/**
 * IRON VECTOR (`krunked-ftl`) — Clean-Room Ship & Weapon Blueprint Registry.
 *
 * Strictly binds enemy and weapon stats to frozen `src/contracts/` and
 * `src/contracts/parityCatalog.ts` (`ORACLE_WEAPONS`) numeric curves.
 */

import {
  CORE_WEAPON_ARCHETYPES,
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  ORACLE_WEAPONS,
  VANGUARD_A_BLUEPRINT,
  type DoorBlueprint,
  type HitResolutionBoundary,
  type OracleWeaponEntry,
  type PixelRect,
  type Point2,
  type RoomBlueprint,
  type ShipHullBlueprint,
  type ShipSide,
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
    shieldPierce: o.shieldPierce,
    fireChancePct: o.fireChancePct,
    breachChancePct: o.breachChancePct,
    stunChancePct: o.stunChancePct,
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
    scrapCost: 40,
    rarity: 1,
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
    beamLengthPx: Math.round(((SCALPEL_BEAM_ORACLE.beamLengthPxRef35 ?? 45) * 24) / 35) + 12,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 42,
    rarity: 1,
  },
];

const WEAPON_BY_ID: ReadonlyMap<string, WeaponBlueprint> = new Map(
  WEAPON_CATALOG.map((w) => [w.id, w]),
);

export function getWeaponBlueprint(id: string): WeaponBlueprint {
  return WEAPON_BY_ID.get(id) ?? WEAPON_CATALOG[0]!;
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

export const ENEMY_HULL_POOL: readonly ShipHullBlueprint[] = [
  CORSAIR_RAIDER_BLUEPRINT,
  DIRECTORATE_SCOUT_BLUEPRINT,
  CORSAIR_CRUISER_BLUEPRINT,
];

const HULL_BY_ID: ReadonlyMap<string, ShipHullBlueprint> = new Map([
  [VANGUARD_A_BLUEPRINT.id, VANGUARD_A_BLUEPRINT],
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
  const mode = isBoss ? HUD_LAYOUT.combatModes.boss : HUD_LAYOUT.combatModes.standard;
  const pane = side === 'player' ? mode.playerPane : mode.enemyPane;
  const deckW = blueprint.gridCols * DISPLAY_CONTRACT.deckTilePx;
  const deckH = blueprint.gridRows * DISPLAY_CONTRACT.deckTilePx;
  const x = pane.x + Math.floor((pane.w - deckW) / 2) + (side === 'enemy' ? 2 : 0);
  const y = pane.y + Math.floor((pane.h - deckH) / 2) + (side === 'enemy' ? 2 : 0);
  return { x, y };
}

export function computeHitBoundary(
  side: ShipSide,
  blueprint: ShipHullBlueprint,
  originX: number,
  originY: number,
): HitResolutionBoundary {
  const deckW = blueprint.gridCols * DISPLAY_CONTRACT.deckTilePx;
  const deckH = blueprint.gridRows * DISPLAY_CONTRACT.deckTilePx;
  const cx = originX + Math.floor(deckW / 2);
  const cy = originY + Math.floor(deckH / 2);
  const rx = Math.floor(deckW / 2) + 27;
  const ry = Math.floor(deckH / 2) + 25;
  const mode = HUD_LAYOUT.combatModes.standard;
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
  return {
    x: m.x + blueprint.facing * 20,
    y: m.y,
  };
}
