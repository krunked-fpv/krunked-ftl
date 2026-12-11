/**
 * IRON VECTOR (`krunked-ftl`) — Deterministic Crew Room-Graph Pathfinding.
 *
 * Performs breadth-first search over interior doors to emit ordered room/door
 * waypoints in native `640x360` coordinates.
 */

import type {
  DoorBlueprint,
  DoorState,
  Point2,
  RoomBlueprint,
  ShipHullBlueprint,
} from '../contracts';
import { getDoorAnchorPx, getTileFootPointPx } from './blueprints';

export interface DoorStepInfo {
  readonly doorId: number;
  readonly toRoomId: number;
  readonly doorPoint: Point2;
}

function isDoorOpen(ds: DoorState | undefined): boolean {
  return !ds || ds.open || ds.forcedOpenSec > 0;
}

export function findRoomPath(
  blueprint: ShipHullBlueprint,
  doorStates: readonly DoorState[],
  startRoomId: number,
  goalRoomId: number,
  isHostileToShip: boolean,
  canBypassHackLock: boolean = false,
  canOpenClosedDoors: boolean = !isHostileToShip,
): readonly DoorStepInfo[] {
  if (startRoomId === goalRoomId) return [];

  const doorStateMap = new Map<number, DoorState>();
  for (const ds of doorStates) {
    doorStateMap.set(ds.id, ds);
  }

  const adjacency = new Map<
    number,
    { readonly door: DoorBlueprint; readonly nextRoom: number; readonly cost: number }[]
  >();
  for (const room of blueprint.rooms) {
    adjacency.set(room.id, []);
  }
  for (const door of blueprint.doors) {
    if (door.isAirlock || door.roomA < 0 || door.roomB < 0) continue;
    const ds = doorStateMap.get(door.id);
    if (ds?.stasisLocked) continue;
    if (ds?.hackLocked && !canBypassHackLock) continue;
    const bypassedHack = Boolean(ds?.hackLocked && canBypassHackLock);
    const open = bypassedHack || isDoorOpen(ds);
    if (!isHostileToShip && !canOpenClosedDoors && !open) continue;
    const cost = open ? 1 : canOpenClosedDoors ? 2 : 100;
    adjacency.get(door.roomA)?.push({ door, nextRoom: door.roomB, cost });
    adjacency.get(door.roomB)?.push({ door, nextRoom: door.roomA, cost });
  }

  const dist = new Map<number, number>([[startRoomId, 0]]);
  const settled = new Set<number>();
  const parent = new Map<number, { readonly prevRoom: number; readonly door: DoorBlueprint }>();

  while (settled.size < blueprint.rooms.length) {
    let cur: number | null = null;
    let curDist = Infinity;
    for (const room of blueprint.rooms) {
      if (settled.has(room.id)) continue;
      const d = dist.get(room.id);
      if (d !== undefined && d < curDist) {
        curDist = d;
        cur = room.id;
      }
    }
    if (cur === null || cur === goalRoomId) break;
    settled.add(cur);
    const edges = adjacency.get(cur) ?? [];
    for (const edge of edges) {
      if (settled.has(edge.nextRoom)) continue;
      const alt = curDist + edge.cost;
      if (alt < (dist.get(edge.nextRoom) ?? Infinity)) {
        dist.set(edge.nextRoom, alt);
        parent.set(edge.nextRoom, { prevRoom: cur, door: edge.door });
      }
    }
  }

  if (!dist.has(goalRoomId)) return [];

  const steps: DoorStepInfo[] = [];
  let cursor = goalRoomId;
  while (cursor !== startRoomId) {
    const link = parent.get(cursor);
    if (!link) break;
    steps.push({
      doorId: link.door.id,
      toRoomId: cursor,
      doorPoint: { x: 0, y: 0 },
    });
    cursor = link.prevRoom;
  }
  steps.reverse();
  return steps;
}

export function buildCrewWaypoints(
  blueprint: ShipHullBlueprint,
  doorStates: readonly DoorState[],
  originX: number,
  originY: number,
  startRoomId: number,
  goalRoomId: number,
  goalTileIndex: number,
  isHostileToShip: boolean,
  canBypassHackLock: boolean = false,
  canOpenClosedDoors: boolean = !isHostileToShip,
): readonly Point2[] {
  const goalRoom: RoomBlueprint | undefined = blueprint.rooms.find((r) => r.id === goalRoomId);
  if (!goalRoom) return [];
  const finalPt = getTileFootPointPx(originX, originY, goalRoom, goalTileIndex);

  if (startRoomId === goalRoomId) {
    return [finalPt];
  }

  const steps = findRoomPath(
    blueprint,
    doorStates,
    startRoomId,
    goalRoomId,
    isHostileToShip,
    canBypassHackLock,
    canOpenClosedDoors,
  );
  if (steps.length === 0) return [];

  const points: Point2[] = [];
  for (const step of steps) {
    const door = blueprint.doors.find((d) => d.id === step.doorId);
    if (door) {
      const anchor = getDoorAnchorPx(originX, originY, door);
      // Offset Y slightly down so foot-anchored 20x24 crew visually pass through the frame
      points.push({ x: anchor.x, y: anchor.y + 7 });
    }
  }
  points.push(finalPt);
  return points;
}

export function findConnectingDoor(
  blueprint: ShipHullBlueprint,
  roomA: number,
  roomB: number,
): DoorBlueprint | undefined {
  return blueprint.doors.find(
    (d) => !d.isAirlock && ((d.roomA === roomA && d.roomB === roomB) || (d.roomA === roomB && d.roomB === roomA)),
  );
}

export function findRoomAtPoint(
  blueprint: ShipHullBlueprint,
  originX: number,
  originY: number,
  px: number,
  py: number,
  tilePx: number,
): RoomBlueprint | null {
  for (const room of blueprint.rooms) {
    const rx = originX + room.gridX * tilePx;
    const ry = originY + room.gridY * tilePx;
    if (px >= rx && px < rx + room.cols * tilePx && py >= ry && py < ry + room.rows * tilePx) {
      return room;
    }
  }
  return null;
}

export function pickFreeTileInRoom(
  room: RoomBlueprint,
  occupiedTileIndices: readonly number[],
  preferConsole: boolean,
): number {
  const total = room.cols * room.rows;
  const taken = new Set(occupiedTileIndices);
  if (preferConsole && room.consoleTileIndex !== null && !taken.has(room.consoleTileIndex)) {
    return room.consoleTileIndex;
  }
  for (let i = 0; i < total; i += 1) {
    if (!taken.has(i)) return i;
  }
  return room.consoleTileIndex ?? 0;
}
