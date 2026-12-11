/**
 * IRON VECTOR (`krunked-ftl`) — Deterministic Sector 1–8 Branching Tree, Jump Map,
 * Hidden Beacon Intel (Long-Range Scanner) & Expanded Store Inventory Generator.
 */

import {
  SECTOR_ECONOMY_SPEC,
  SPECIES_SPECS,
  SYSTEM_PARITY_TABLE,
  type FleetPursuitPreview,
  type HazardKind,
  type SectorBeaconNode,
  type SectorFactionId,
  type SectorMapState,
  type SimRngState,
  type SpeciesId,
  type SystemId,
} from '../contracts';
import { getDroneBlueprint, getWeaponBlueprint } from './blueprints';
import {
  AUGMENT_CATALOG,
  LONG_RANGE_SCANNER_ID,
  getEventsByCategory,
  pickCaptiveCallsign,
} from './events';
import { nextInt } from './rng';

export const SECTOR_MAP_BOUNDS = {
  x: 68,
  y: 72,
  w: 504,
  h: 212,
  jumpRadiusPx: 112,
  advancePerJumpPx: 54,
} as const;

export type SectorCategory = 'friendly' | 'hostile' | 'nebula';

export interface SectorTreeNode {
  readonly id: string;
  readonly col: number; // 0..7 (Sectors 1..8)
  readonly row: number;
  readonly x: number; // pixel center inside 640x360 sector tree modal
  readonly y: number;
  readonly category: SectorCategory;
  readonly faction: SectorFactionId;
  readonly displayName: string;
  readonly visited: boolean;
  readonly nextIds: readonly string[];
}

export interface SectorTreeState {
  readonly currentNodeId: string;
  readonly nodes: readonly SectorTreeNode[];
}

export interface BeaconIntel {
  readonly hasShip: boolean;
  readonly encounterKind: 'start' | 'exit' | 'store' | 'distress' | 'quest' | 'repair' | 'friendly' | 'hostile' | 'nebula';
  readonly eventId: string | null;
}

interface SectorTemplate {
  readonly name: string;
  readonly faction: SectorFactionId;
  readonly category: SectorCategory;
}

const FRIENDLY_SECTORS: readonly SectorTemplate[] = [
  { name: 'CONCORD CORE', faction: 'concord', category: 'friendly' },
  { name: 'VEXIL RELAY BELT', faction: 'guild_vexil', category: 'friendly' },
  { name: 'SYNOD ARC CORRIDOR', faction: 'synod_aether', category: 'friendly' },
  { name: 'SANCTUARY MARCH', faction: 'concord', category: 'friendly' },
];

const HOSTILE_SECTORS: readonly SectorTemplate[] = [
  { name: 'CORSAIR MARCHES', faction: 'corsair', category: 'hostile' },
  { name: 'BROOD HUNTING ZONE', faction: 'brood_chitin', category: 'hostile' },
  { name: 'BASALT FOUNDRY RIM', faction: 'conclave_basalt', category: 'hostile' },
  { name: 'FERRIC SCRAPYARDS', faction: 'salvage_ferric', category: 'hostile' },
  { name: 'DIRECTORATE APPROACH', faction: 'directorate', category: 'hostile' },
];

const NEBULA_SECTORS: readonly SectorTemplate[] = [
  { name: 'VEIL NEBULA DRIFT', faction: 'veil_mycel', category: 'nebula' },
  { name: 'UNCHARTED ION DRIFT', faction: 'corsair', category: 'nebula' },
  { name: 'SHROUDED EXPANSE', faction: 'veil_mycel', category: 'nebula' },
];

const SECTOR_FALLBACK_NAMES: readonly SectorTemplate[] = [
  { name: 'CONCORD FRONTIER', faction: 'concord', category: 'friendly' },
  { name: 'CORSAIR MARCHES', faction: 'corsair', category: 'hostile' },
  { name: 'VEXIL RELAY BELT', faction: 'guild_vexil', category: 'friendly' },
  { name: 'VEIL NEBULA DRIFT', faction: 'veil_mycel', category: 'nebula' },
  { name: 'BASALT FOUNDRY RIM', faction: 'conclave_basalt', category: 'hostile' },
  { name: 'SYNOD ARC CORRIDOR', faction: 'synod_aether', category: 'friendly' },
  { name: 'DIRECTORATE APPROACH', faction: 'directorate', category: 'hostile' },
  { name: 'CITADEL CORE', faction: 'directorate', category: 'hostile' },
];

export function isNebulaHazard(hazard: HazardKind): boolean {
  return hazard === 'nebula' || hazard === 'ion_storm';
}

export function generateSectorTree(
  initialRng: SimRngState,
): { readonly tree: SectorTreeState; readonly rng: SimRngState } {
  let rng = initialRng;
  const colCounts = [1, 2, 3, 3, 3, 2, 2, 1] as const;
  const colStartX = 96;
  const colStepX = 64;
  const centerY = 178;
  const byCol: SectorTreeNode[][] = [];

  for (let col = 0; col < colCounts.length; col += 1) {
    const count = colCounts[col]!;
    const rowGap = count === 3 ? 52 : 66;
    const topY = centerY - Math.floor(((count - 1) * rowGap) / 2);
    const list: SectorTreeNode[] = [];
    for (let row = 0; row < count; row += 1) {
      let tpl: SectorTemplate;
      if (col === 0) {
        tpl = { name: 'CONCORD FRONTIER', faction: 'concord', category: 'friendly' };
      } else if (col === 7) {
        tpl = { name: 'CITADEL CORE', faction: 'directorate', category: 'hostile' };
      } else {
        // Ensure every multi-row column presents tactical variety across friendly / hostile / nebula
        const catCycle: readonly SectorCategory[] =
          count === 3 ? ['friendly', 'hostile', 'nebula'] : row === 0 ? ['friendly', 'hostile'] : ['hostile', 'nebula'];
        const roll = nextInt(rng, 0, catCycle.length - 1);
        rng = roll.rng;
        const cat: SectorCategory = count === 3 ? catCycle[(row + roll.value) % 3]! : catCycle[roll.value]!;
        const pool = cat === 'friendly' ? FRIENDLY_SECTORS : cat === 'nebula' ? NEBULA_SECTORS : HOSTILE_SECTORS;
        const pick = nextInt(rng, 0, pool.length - 1);
        rng = pick.rng;
        tpl = pool[(pick.value + col + row) % pool.length]!;
      }
      list.push({
        id: `sec_${col}_${row}`,
        col,
        row,
        x: colStartX + col * colStepX,
        y: topY + row * rowGap,
        category: tpl.category,
        faction: tpl.faction,
        displayName: tpl.name,
        visited: col === 0 && row === 0,
        nextIds: [],
      });
    }
    byCol.push(list);
  }

  // Wire forward edges so every node has >= 1 outgoing link and every col>0 node has >= 1 incoming link
  for (let col = 0; col < byCol.length - 1; col += 1) {
    const cur = byCol[col]!;
    const nxt = byCol[col + 1]!;
    const outMap = new Map<string, Set<string>>(cur.map((n) => [n.id, new Set<string>()]));
    const inCount = new Map<string, number>(nxt.map((n) => [n.id, 0]));
    for (let i = 0; i < cur.length; i += 1) {
      const src = cur[i]!;
      const norm = cur.length === 1 ? 0.5 : i / (cur.length - 1);
      const targetIdx = Math.round(norm * (nxt.length - 1));
      const candidates = new Set<number>([targetIdx]);
      if (targetIdx + 1 < nxt.length && (cur.length <= nxt.length || (i + col) % 2 === 0)) {
        candidates.add(targetIdx + 1);
      }
      if (targetIdx - 1 >= 0 && cur.length === 1) {
        candidates.add(targetIdx - 1);
      }
      for (const ti of candidates) {
        const dst = nxt[ti]!;
        outMap.get(src.id)!.add(dst.id);
        inCount.set(dst.id, (inCount.get(dst.id) ?? 0) + 1);
      }
    }
    for (let j = 0; j < nxt.length; j += 1) {
      const dst = nxt[j]!;
      if ((inCount.get(dst.id) ?? 0) === 0) {
        const srcIdx = Math.min(cur.length - 1, Math.round((j / Math.max(1, nxt.length - 1)) * (cur.length - 1)));
        outMap.get(cur[srcIdx]!.id)!.add(dst.id);
      }
    }
    for (let i = 0; i < cur.length; i += 1) {
      cur[i] = { ...cur[i]!, nextIds: Array.from(outMap.get(cur[i]!.id)!).sort() };
    }
  }

  const nodes = byCol.flat();
  return {
    tree: {
      currentNodeId: 'sec_0_0',
      nodes,
    },
    rng,
  };
}

export interface StoreWeaponOffer {
  readonly weaponId: string;
  readonly cost: number;
  readonly sold: boolean;
}

export interface StoreDroneOffer {
  readonly droneId: string;
  readonly cost: number;
  readonly sold: boolean;
}

export interface StoreAugmentOffer {
  readonly augmentId: string;
  readonly cost: number;
  readonly sold: boolean;
}

export interface StoreCrewOffer {
  readonly species: SpeciesId;
  readonly callsign: string;
  readonly cost: number;
  readonly sold: boolean;
}

export interface StoreSystemOffer {
  readonly systemId: SystemId;
  readonly cost: number;
  readonly sold: boolean;
}

export interface StoreState {
  readonly beaconId: string;
  readonly fuelStock: number;
  readonly ordnanceStock: number;
  readonly dronePartStock: number;
  readonly hullRepairCost: number;
  readonly weapons: readonly StoreWeaponOffer[];
  readonly systems: readonly StoreSystemOffer[];
  readonly drones?: readonly StoreDroneOffer[];
  readonly augments?: readonly StoreAugmentOffer[];
  readonly crew?: readonly StoreCrewOffer[];
}

export const NEBULA_PURSUIT_MULTIPLIER = 0.5 as const;

export function getPursuitAdvancePx(
  advancePerJumpPx: number,
  targetHazard: HazardKind = 'none',
): number {
  return isNebulaHazard(targetHazard)
    ? Math.round(advancePerJumpPx * NEBULA_PURSUIT_MULTIPLIER)
    : advancePerJumpPx;
}

export function getPreviewNextJumpHazard(
  map: Pick<SectorMapState, 'nodes' | 'currentBeaconId' | 'hoveredBeaconId'>,
  outOfFuel: boolean = false,
): HazardKind {
  const current = map.nodes.find((n) => n.id === map.currentBeaconId);
  if (!current) return 'none';
  if (outOfFuel) return current.hazard;
  if (map.hoveredBeaconId && current.neighborIds.includes(map.hoveredBeaconId)) {
    const hovered = map.nodes.find((n) => n.id === map.hoveredBeaconId);
    if (hovered) return hovered.hazard;
  }
  const neighbors = current.neighborIds
    .map((id) => map.nodes.find((n) => n.id === id))
    .filter((n): n is SectorBeaconNode => n !== undefined);
  if (neighbors.length > 0 && neighbors.every((n) => isNebulaHazard(n.hazard))) {
    return neighbors[0]!.hazard;
  }
  return 'none';
}

export function computeFleetPursuitPreview(
  nodes: readonly SectorBeaconNode[],
  currentFrontX: number,
  advancePerJumpPx: number,
  nextJumpHazard: HazardKind = 'none',
): FleetPursuitPreview {
  const firstAdvancePx = getPursuitAdvancePx(advancePerJumpPx, nextJumpHazard);
  const subsequentAdvancePx = Math.max(1, advancePerJumpPx);
  const nextX = currentFrontX + firstAdvancePx;
  const projectedFrontXByJumps = [
    nextX,
    nextX + advancePerJumpPx,
    nextX + advancePerJumpPx * 2,
  ];
  const overtakenNodeIdsNextJump = nodes
    .filter((n) => !n.overtaken && n.x <= nextX)
    .map((n) => n.id);
  const exitNode = nodes.find((n) => n.isExit);
  const exitX = exitNode ? exitNode.x : SECTOR_MAP_BOUNDS.x + SECTOR_MAP_BOUNDS.w - 30;
  const exitOvertakenInJumps =
    currentFrontX >= exitX
      ? 0
      : nextX >= exitX
        ? 1
        : 1 + Math.ceil((exitX - nextX) / subsequentAdvancePx);
  return {
    currentFrontX,
    advancePerJumpPx,
    nebulaAdvanceMultiplier: NEBULA_PURSUIT_MULTIPLIER,
    projectedFrontXByJumps,
    overtakenNodeIdsNextJump,
    exitOvertakenInJumps,
  };
}

export function generateSectorMap(
  sectorIndex: number,
  initialRng: SimRngState,
  sectorNode?: Pick<SectorTreeNode, 'displayName' | 'faction' | 'category'>,
): {
  readonly map: SectorMapState;
  readonly intelById: Readonly<Record<string, BeaconIntel>>;
  readonly category: SectorCategory;
  readonly rng: SimRngState;
} {
  let rng = initialRng;
  const fallback = SECTOR_FALLBACK_NAMES[Math.max(0, Math.min(SECTOR_FALLBACK_NAMES.length - 1, sectorIndex))]!;
  const metaName = sectorNode?.displayName ?? fallback.name;
  const metaFaction = sectorNode?.faction ?? fallback.faction;
  const category = sectorNode?.category ?? fallback.category;
  const jumpRadius = SECTOR_MAP_BOUNDS.jumpRadiusPx;

  // Deterministic 5-column tactical web guaranteed reachable from start to exit
  // with every col c -> col c+1 edge strictly inside jumpRadiusPx (112px) even under max jitter (±8, ±7).
  const anchors: readonly { readonly x: number; readonly y: number; readonly col: number }[] = [
    { x: 108, y: 176, col: 0 }, // b0 start
    { x: 186, y: 118, col: 1 }, // b1 store (always adjacent to start)
    { x: 194, y: 182, col: 1 }, // b2 contact / asteroid
    { x: 182, y: 242, col: 1 }, // b3 nebula / ion_storm
    { x: 274, y: 108, col: 2 }, // b4 solar_flare / contact
    { x: 282, y: 168, col: 2 }, // b5 distress
    { x: 270, y: 234, col: 2 }, // b6 pulsar / contact
    { x: 362, y: 118, col: 3 }, // b7 store / nebula
    { x: 370, y: 182, col: 3 }, // b8 quest / contact
    { x: 362, y: 240, col: 3 }, // b9 distress
    { x: 448, y: 144, col: 4 }, // b10 repair (sec8) / hostile hazard
    { x: 446, y: 214, col: 4 }, // b11 contact / nebula
    { x: 532, y: 178, col: 5 }, // b12 exit
  ];

  const rawCoords: { readonly id: string; readonly x: number; readonly y: number; readonly col: number }[] = [];
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i]!;
    let jitterX = 0;
    let jitterY = 0;
    if (i > 0 && i < anchors.length - 1) {
      const jx = nextInt(rng, -8, 8);
      rng = jx.rng;
      const jy = nextInt(rng, -7, 7);
      rng = jy.rng;
      jitterX = jx.value;
      jitterY = jy.value;
    }
    rawCoords.push({
      id: `s${sectorIndex}_b${i}`,
      x: a.x + jitterX,
      y: a.y + jitterY,
      col: a.col,
    });
  }

  const neighborSets = new Map<string, Set<string>>(rawCoords.map((c) => [c.id, new Set<string>()]));
  for (let i = 0; i < rawCoords.length; i += 1) {
    for (let j = i + 1; j < rawCoords.length; j += 1) {
      const a = rawCoords[i]!;
      const b = rawCoords[j]!;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist <= jumpRadius) {
        neighborSets.get(a.id)!.add(b.id);
        neighborSets.get(b.id)!.add(a.id);
      }
    }
  }

  // Guarantee start connects to column 1 and exit connects to column 4
  const linkPair = (i: number, j: number): void => {
    const a = rawCoords[i]!;
    const b = rawCoords[j]!;
    neighborSets.get(a.id)!.add(b.id);
    neighborSets.get(b.id)!.add(a.id);
  };
  linkPair(0, 1);
  linkPair(0, 2);
  linkPair(0, 3);
  linkPair(10, 12);
  linkPair(11, 12);

  const friendlyEvents = getEventsByCategory('friendly');
  const hostileEvents = getEventsByCategory('hostile');
  const nebulaEvents = getEventsByCategory('nebula');
  const distressEvents = getEventsByCategory('distress');
  const questEvents = getEventsByCategory('quest');
  const pickEv = (list: readonly { readonly id: string; readonly hasShipContact: boolean }[]) => {
    const r = nextInt(rng, 0, Math.max(0, list.length - 1));
    rng = r.rng;
    return list[r.value]!;
  };

  const isSector8 = sectorIndex >= 7;
  const startFrontX = SECTOR_MAP_BOUNDS.x - 10;
  const intelById: Record<string, BeaconIntel> = {};

  const nodes: SectorBeaconNode[] = rawCoords.map((c, idx) => {
    const isStart = idx === 0;
    const isExit = idx === rawCoords.length - 1;
    const hasStore = idx === 1 || (idx === 7 && (!isSector8 || category === 'friendly'));
    const hasRepairStation = isSector8 && (idx === 5 || idx === 7 || idx === 10);
    const hasDistress = !hasRepairStation && (idx === 5 || idx === 9);
    const hasQuest = !isSector8 && idx === 8;

    let hazard: HazardKind = 'none';
    if (!isStart && !isExit && !hasStore && !hasRepairStation) {
      if (category === 'nebula') {
        const roll = nextInt(rng, 0, 99);
        rng = roll.rng;
        hazard = idx === 3 || roll.value < 45 ? 'ion_storm' : roll.value < 80 ? 'nebula' : 'pulsar';
      } else if (idx === 2) {
        hazard = 'asteroids';
      } else if (idx === 3) {
        hazard = sectorIndex >= 1 ? 'ion_storm' : 'nebula';
      } else if (idx === 4) {
        hazard = 'solar_flare';
      } else if (idx === 6) {
        hazard = 'pulsar';
      } else if (idx === 10) {
        const hRoll = nextInt(rng, 0, 2);
        rng = hRoll.rng;
        hazard = hRoll.value === 0 ? 'asteroids' : hRoll.value === 1 ? 'solar_flare' : 'pulsar';
      } else if (idx === 11) {
        hazard = category === 'hostile' ? 'asteroids' : 'nebula';
      }
    } else if (idx === 7 && hasStore) {
      hazard = 'nebula';
    }

    if (isStart) {
      intelById[c.id] = { hasShip: false, encounterKind: 'start', eventId: null };
    } else if (isExit) {
      intelById[c.id] = { hasShip: isSector8, encounterKind: 'exit', eventId: null };
    } else if (hasStore) {
      intelById[c.id] = { hasShip: false, encounterKind: 'store', eventId: null };
    } else if (hasRepairStation) {
      intelById[c.id] = { hasShip: false, encounterKind: 'repair', eventId: null };
    } else if (hasQuest) {
      const ev = pickEv(questEvents);
      intelById[c.id] = { hasShip: ev.hasShipContact, encounterKind: 'quest', eventId: ev.id };
    } else if (hasDistress) {
      const ev = pickEv(distressEvents);
      intelById[c.id] = { hasShip: ev.hasShipContact, encounterKind: 'distress', eventId: ev.id };
    } else if (isNebulaHazard(hazard)) {
      const ev = pickEv(nebulaEvents);
      intelById[c.id] = { hasShip: ev.hasShipContact, encounterKind: 'nebula', eventId: ev.id };
    } else {
      const hostileBias = category === 'hostile' ? 72 : 45;
      const roll = nextInt(rng, 0, 99);
      rng = roll.rng;
      if (idx === 2 || roll.value < hostileBias) {
        const ev = pickEv(hostileEvents);
        intelById[c.id] = { hasShip: true, encounterKind: 'hostile', eventId: ev.id };
      } else {
        const ev = pickEv(friendlyEvents);
        intelById[c.id] = { hasShip: ev.hasShipContact, encounterKind: 'friendly', eventId: ev.id };
      }
    }

    return {
      id: c.id,
      x: c.x,
      y: c.y,
      visited: isStart,
      isStart,
      isExit,
      hasStore,
      hasDistress,
      hasQuest,
      hasRepairStation,
      hazard,
      overtaken: false,
      neighborIds: Array.from(neighborSets.get(c.id)!).sort(),
    };
  });

  return {
    map: {
      sectorIndex,
      faction: metaFaction,
      displayName: metaName,
      jumpRadiusPx: jumpRadius,
      currentBeaconId: nodes[0]!.id,
      hoveredBeaconId: null,
      nodes,
      pursuit: computeFleetPursuitPreview(
        nodes,
        startFrontX,
        SECTOR_MAP_BOUNDS.advancePerJumpPx,
        getPreviewNextJumpHazard({ nodes, currentBeaconId: nodes[0]!.id, hoveredBeaconId: null }),
      ),
    },
    intelById,
    category,
    rng,
  };
}

const STORE_SYSTEM_POOL: readonly SystemId[] = [
  'shields',
  'cloaking',
  'drones',
  'teleporter',
  'hacking',
  'mind_control',
  'backup_battery',
  'sensors',
  'doors',
];

export function generateStoreInventory(
  beaconId: string,
  sectorIndex: number,
  initialRng: SimRngState,
  ownedSystemIds?: readonly SystemId[],
): { readonly store: StoreState; readonly rng: SimRngState } {
  let rng = initialRng;
  const pool = ['cleaver_beam', 'anvil_cannon_1', 'shrapnel_flak_1', 'arc_disruptor_2', 'pulse_repeater_1', 'phase_charge_1'];
  const offset = nextInt(rng, 0, pool.length - 1);
  rng = offset.rng;
  const picks: string[] = ['cleaver_beam'];
  for (let i = 0; i < pool.length && picks.length < 3; i += 1) {
    const candidate = pool[(offset.value + i) % pool.length]!;
    if (!picks.includes(candidate)) picks.push(candidate);
  }

  const dronePool = ['defense_1', 'combat_1', 'sys_repair', 'beam_1', 'shield_overcharger', 'defense_2'];
  const dOff = nextInt(rng, 0, dronePool.length - 1);
  rng = dOff.rng;
  const dronePicks: string[] = [dronePool[dOff.value]!, dronePool[(dOff.value + 2) % dronePool.length]!];

  // Always offer Long-Range Scanner + 1 rotating augment for reliable discovery
  const otherAugs = AUGMENT_CATALOG.filter((a) => a.id !== LONG_RANGE_SCANNER_ID);
  const aPick = nextInt(rng, 0, otherAugs.length - 1);
  rng = aPick.rng;
  const augPicks = [LONG_RANGE_SCANNER_ID, otherAugs[aPick.value]!.id];

  const ownedSet = ownedSystemIds ? new Set<SystemId>(ownedSystemIds) : null;
  const eligibleSysPool = ownedSet
    ? STORE_SYSTEM_POOL.filter((id) => {
        if (ownedSet.has(id)) return false;
        const excl = SYSTEM_PARITY_TABLE[id].mutuallyExclusiveWith;
        return !excl || !ownedSet.has(excl);
      })
    : [...STORE_SYSTEM_POOL];
  const candidateSys = eligibleSysPool.length > 0 ? eligibleSysPool : [...STORE_SYSTEM_POOL];
  const sOff = nextInt(rng, 0, candidateSys.length - 1);
  rng = sOff.rng;
  const sStep = nextInt(rng, 1, Math.max(1, candidateSys.length - 1));
  rng = sStep.rng;
  const sysPicks: SystemId[] = [];
  // Hulls starting without Shields (e.g. Wraith Needle) reliably see Shields at stores alongside a rotating system.
  if (ownedSet && !ownedSet.has('shields') && candidateSys.includes('shields')) {
    sysPicks.push('shields');
  }
  for (let attempt = 0; attempt < candidateSys.length && sysPicks.length < 2; attempt += 1) {
    const idx =
      attempt === 0
        ? sOff.value
        : (sOff.value + sStep.value + attempt - 1) % candidateSys.length;
    const pick = candidateSys[idx]!;
    if (!sysPicks.includes(pick)) sysPicks.push(pick);
  }

  const speciesPool: readonly SpeciesId[] = ['vexil', 'chitin', 'basalt', 'aether', 'mycel', 'ferric', 'terran', 'prism'];
  const cOff = nextInt(rng, 0, speciesPool.length - 1);
  rng = cOff.rng;
  const crewOffers: StoreCrewOffer[] = [];
  for (let i = 0; i < 2; i += 1) {
    const species = speciesPool[(cOff.value + i * 3) % speciesPool.length]!;
    const cs = pickCaptiveCallsign(rng);
    rng = cs.rng;
    crewOffers.push({
      species,
      callsign: cs.callsign,
      cost: SPECIES_SPECS[species].storeCost,
      sold: false,
    });
  }

  const repairCosts = SECTOR_ECONOMY_SPEC.hullRepairCostBySector;
  const hullRepairCost = repairCosts[Math.min(repairCosts.length - 1, Math.max(0, sectorIndex))] ?? 2;

  return {
    store: {
      beaconId,
      fuelStock: 6,
      ordnanceStock: 5,
      dronePartStock: 3,
      hullRepairCost,
      weapons: picks.map((id) => ({
        weaponId: id,
        cost: getWeaponBlueprint(id).scrapCost,
        sold: false,
      })),
      systems: sysPicks.map((systemId) => ({
        systemId,
        cost: SYSTEM_PARITY_TABLE[systemId].storeInstallCost,
        sold: false,
      })),
      drones: dronePicks.map((droneId) => ({
        droneId,
        cost: getDroneBlueprint(droneId).scrapCost,
        sold: false,
      })),
      augments: augPicks.map((augmentId) => ({
        augmentId,
        cost: AUGMENT_CATALOG.find((a) => a.id === augmentId)!.scrapCost,
        sold: false,
      })),
      crew: crewOffers,
    },
    rng,
  };
}
