/**
 * IRON VECTOR (`krunked-ftl`) — Deterministic Sector Jump Map & Store Inventory Generator.
 */

import {
  SECTOR_ECONOMY_SPEC,
  SYSTEM_PARITY_TABLE,
  type FleetPursuitPreview,
  type HazardKind,
  type SectorBeaconNode,
  type SectorFactionId,
  type SectorMapState,
  type SimRngState,
  type SystemId,
} from '../contracts';
import { getWeaponBlueprint } from './blueprints';
import { nextInt } from './rng';

export const SECTOR_MAP_BOUNDS = {
  x: 68,
  y: 72,
  w: 504,
  h: 212,
  jumpRadiusPx: 112,
  advancePerJumpPx: 54,
} as const;

const SECTOR_NAMES: readonly { readonly name: string; readonly faction: SectorFactionId }[] = [
  { name: 'CONCORD FRONTIER', faction: 'concord' },
  { name: 'CORSAIR MARCHES', faction: 'corsair' },
  { name: 'VEXIL RELAY BELT', faction: 'guild_vexil' },
  { name: 'VEIL NEBULA DRIFT', faction: 'veil_mycel' },
  { name: 'BASALT FOUNDRY RIM', faction: 'conclave_basalt' },
  { name: 'SYNOD ARC CORRIDOR', faction: 'synod_aether' },
  { name: 'DIRECTORATE APPROACH', faction: 'directorate' },
  { name: 'CITADEL CORE', faction: 'directorate' },
];

export interface StoreWeaponOffer {
  readonly weaponId: string;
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
}

export function computeFleetPursuitPreview(
  nodes: readonly SectorBeaconNode[],
  currentFrontX: number,
  advancePerJumpPx: number,
): FleetPursuitPreview {
  const projectedFrontXByJumps = [
    currentFrontX + advancePerJumpPx,
    currentFrontX + advancePerJumpPx * 2,
    currentFrontX + advancePerJumpPx * 3,
  ];
  const nextX = projectedFrontXByJumps[0]!;
  const overtakenNodeIdsNextJump = nodes
    .filter((n) => !n.overtaken && n.x <= nextX)
    .map((n) => n.id);
  const exitNode = nodes.find((n) => n.isExit);
  const exitX = exitNode ? exitNode.x : SECTOR_MAP_BOUNDS.x + SECTOR_MAP_BOUNDS.w - 30;
  const exitOvertakenInJumps =
    currentFrontX >= exitX ? 0 : Math.ceil((exitX - currentFrontX) / Math.max(1, advancePerJumpPx));
  return {
    currentFrontX,
    advancePerJumpPx,
    nebulaAdvanceMultiplier: 0.5,
    projectedFrontXByJumps,
    overtakenNodeIdsNextJump,
    exitOvertakenInJumps,
  };
}

export function generateSectorMap(
  sectorIndex: number,
  initialRng: SimRngState,
): { readonly map: SectorMapState; readonly rng: SimRngState } {
  let rng = initialRng;
  const meta = SECTOR_NAMES[sectorIndex % SECTOR_NAMES.length]!;
  const jumpRadius = SECTOR_MAP_BOUNDS.jumpRadiusPx;

  // Deterministic 5-column tactical web guaranteed reachable from start to exit
  const anchors: readonly { readonly x: number; readonly y: number; readonly col: number }[] = [
    { x: 108, y: 176, col: 0 }, // b0 start
    { x: 186, y: 118, col: 1 }, // b1 store
    { x: 194, y: 182, col: 1 }, // b2 combat
    { x: 182, y: 242, col: 1 }, // b3 nebula / combat
    { x: 274, y: 108, col: 2 }, // b4 combat
    { x: 282, y: 168, col: 2 }, // b5 distress
    { x: 270, y: 234, col: 2 }, // b6 combat
    { x: 364, y: 118, col: 3 }, // b7 store / nebula
    { x: 372, y: 184, col: 3 }, // b8 combat
    { x: 358, y: 244, col: 3 }, // b9 distress
    { x: 454, y: 146, col: 4 }, // b10 combat
    { x: 450, y: 218, col: 4 }, // b11 combat
    { x: 532, y: 178, col: 5 }, // b12 exit
  ];

  const rawCoords: { readonly id: string; readonly x: number; readonly y: number; readonly col: number }[] = [];
  for (let i = 0; i < anchors.length; i += 1) {
    const a = anchors[i]!;
    let jitterX = 0;
    let jitterY = 0;
    if (i > 0 && i < anchors.length - 1) {
      const jx = nextInt(rng, -10, 10);
      rng = jx.rng;
      const jy = nextInt(rng, -9, 9);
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

  const startFrontX = SECTOR_MAP_BOUNDS.x - 10;
  const nodes: SectorBeaconNode[] = rawCoords.map((c, idx) => {
    const isStart = idx === 0;
    const isExit = idx === rawCoords.length - 1;
    const hasStore = idx === 1 || idx === 7;
    const hasDistress = idx === 5 || idx === 9;
    const hazard: HazardKind = idx === 3 || idx === 7 ? 'nebula' : 'none';
    return {
      id: c.id,
      x: c.x,
      y: c.y,
      visited: isStart,
      isStart,
      isExit,
      hasStore,
      hasDistress,
      hasQuest: false,
      hasRepairStation: false,
      hazard,
      overtaken: false,
      neighborIds: Array.from(neighborSets.get(c.id)!).sort(),
    };
  });

  return {
    map: {
      sectorIndex,
      faction: meta.faction,
      displayName: meta.name,
      jumpRadiusPx: jumpRadius,
      currentBeaconId: nodes[0]!.id,
      hoveredBeaconId: null,
      nodes,
      pursuit: computeFleetPursuitPreview(nodes, startFrontX, SECTOR_MAP_BOUNDS.advancePerJumpPx),
    },
    rng,
  };
}

export function generateStoreInventory(
  beaconId: string,
  sectorIndex: number,
  initialRng: SimRngState,
): { readonly store: StoreState; readonly rng: SimRngState } {
  const rng = initialRng;
  const pool = ['cleaver_beam', 'anvil_cannon_1', 'shrapnel_flak_1', 'arc_disruptor_2', 'pulse_repeater_1', 'phase_charge_1'];
  const offset = nextInt(rng, 0, pool.length - 1);
  // Always ensure Cleaver Beam is prominent in slot 0 or 1 so players can test beams readily
  const picks: string[] = ['cleaver_beam'];
  for (let i = 0; i < pool.length && picks.length < 3; i += 1) {
    const candidate = pool[(offset.value + i) % pool.length]!;
    if (!picks.includes(candidate)) picks.push(candidate);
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
      systems: [
        {
          systemId: 'cloaking',
          cost: SYSTEM_PARITY_TABLE.cloaking.storeInstallCost,
          sold: false,
        },
      ],
    },
    rng: offset.rng,
  };
}
