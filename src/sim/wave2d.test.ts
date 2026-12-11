import { describe, expect, it } from 'vitest';
import { DISPLAY_CONTRACT, FLAGSHIP_SPEC, HUD_LAYOUT } from '../contracts';
import {
  FLAGSHIP_BAY_ROOM_ID,
  FLAGSHIP_HULL_POOL,
  FLAGSHIP_PHASE_1_BLUEPRINT,
  FLAGSHIP_PHASE_2_BLUEPRINT,
  FLAGSHIP_PHASE_3_BLUEPRINT,
  SECTOR_8_EXIT_HOOK_EVENT_ID,
  createInitialSimState,
  hashSimState,
  stepSim,
  type SimState,
} from './index';

interface FsModuleLike {
  readFileSync(filePath: string): Uint8Array;
  readFileSync(filePath: string, encoding: 'utf8'): string;
}

interface PathModuleLike {
  dirname(p: string): string;
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
}

interface UrlModuleLike {
  fileURLToPath(url: string): string;
}

interface ZlibModuleLike {
  inflateSync(buf: Uint8Array): Uint8Array;
}

const loadNodeBuiltin = <T>(specifier: string): Promise<T> =>
  import(/* @vite-ignore */ specifier) as Promise<T>;

const fs = await loadNodeBuiltin<FsModuleLike>('node:fs');
const path = await loadNodeBuiltin<PathModuleLike>('node:path');
const { fileURLToPath } = await loadNodeBuiltin<UrlModuleLike>('node:url');
const zlib = await loadNodeBuiltin<ZlibModuleLike>('node:zlib');

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..');

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) >>> 0) |
    (bytes[offset + 1]! << 16) |
    (bytes[offset + 2]! << 8) |
    bytes[offset + 3]!
  );
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function loadEnemyAtlasAlpha(): {
  readonly width: number;
  readonly raw: Uint8Array;
  readonly sprites: Record<string, { x: number; y: number; frameWidth: number; frameHeight: number; anchorX: number; anchorY: number }>;
} {
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'public/art/manifest.json'), 'utf8')) as {
    atlases: { hulls_enemy: { file: string } };
    sprites: Record<string, { x: number; y: number; frameWidth: number; frameHeight: number; anchorX: number; anchorY: number }>;
  };
  const buf = fs.readFileSync(path.join(REPO_ROOT, 'public', manifest.atlases.hulls_enemy.file));
  let off = 8;
  let width = 0;
  const idat: Uint8Array[] = [];
  while (off < buf.length) {
    const len = readUint32BE(buf, off);
    const type = String.fromCharCode(buf[off + 4]!, buf[off + 5]!, buf[off + 6]!, buf[off + 7]!);
    if (type === 'IHDR') width = readUint32BE(buf, off + 8);
    else if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  return { width, raw: zlib.inflateSync(concatBytes(idat)), sprites: manifest.sprites };
}

function advanceTicks(initial: SimState, ticks: number): { readonly state: SimState; readonly events: readonly { tick: number; kind: string; detail: string }[] } {
  let state = initial;
  const allEvents: { tick: number; kind: string; detail: string }[] = [];
  let remaining = ticks;
  while (remaining > 0) {
    const chunk = Math.min(600, remaining);
    const res = stepSim(state, [{ type: 'debug', action: { type: 'step_ticks', count: chunk } }], false);
    state = res.state;
    allEvents.push(...res.events);
    remaining -= chunk;
  }
  return { state, events: allEvents };
}

describe('Wave 2D — 3-Phase Sovereign Dreadnought Flagship & Victory Flow', () => {
  it('grounds every single 24x24 room tile of Phases 1, 2, and 3 inside 100% opaque hull pixels with zero overhang', () => {
    const atlas = loadEnemyAtlasAlpha();
    const stride = atlas.width * 4 + 1;
    const tile = DISPLAY_CONTRACT.deckTilePx;

    for (const bp of FLAGSHIP_HULL_POOL) {
      const sp = atlas.sprites[bp.spriteSlotId];
      expect(sp, `missing sprite ${bp.spriteSlotId}`).toBeDefined();
      expect(sp!.frameWidth).toBe(184);
      expect(sp!.frameHeight).toBe(220);
      expect(sp!.anchorY).toBe(110);
      expect(bp.gridCols).toBeGreaterThanOrEqual(6);
      expect(bp.gridCols).toBeLessThanOrEqual(7);

      const deckW = bp.gridCols * tile;
      const deckH = bp.gridRows * tile;
      const offsetX = sp!.anchorX - Math.floor(deckW / 2);
      const offsetY = sp!.anchorY - Math.floor(deckH / 2);

      for (const room of bp.rooms) {
        for (let py = 0; py < room.rows * tile; py += 1) {
          for (let px = 0; px < room.cols * tile; px += 1) {
            const fx = offsetX + room.gridX * tile + px;
            const fy = offsetY + room.gridY * tile + py;
            const lx = sp!.frameWidth - 1 - fx; // rendered with { flipX: true }
            const alpha = atlas.raw[(sp!.y + fy) * stride + 1 + (sp!.x + lx) * 4 + 3];
            expect(alpha, `${bp.id} room ${room.id} overhangs sprite at flipped (${fx},${fy})`).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('configures Phase 1 intact, Phase 2 upper wing sheared + drones, and Phase 3 core pod + Super-Shield + MC + Teleporter', () => {
    const base = createInitialSimState(202620);

    // Phase 1: 4 isolated artillery bays, Cloaking, Hacking, Medbay, Doors, 11 crew
    const p1 = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } }], false).state;
    expect(p1.isBossEncounter).toBe(true);
    expect(p1.sectorIndex).toBe(7);
    expect(p1.enemy!.blueprintId).toBe(FLAGSHIP_PHASE_1_BLUEPRINT.id);
    expect(p1.enemy!.maxHull).toBe(FLAGSHIP_SPEC.phases[0]!.hull);
    expect(p1.enemy!.shieldBubbles).toBe(4);
    expect(p1.enemy!.overshieldHp).toBe(0);
    expect(p1.enemy!.crew).toHaveLength(11);
    expect(p1.enemy!.weapons.map((w) => w.blueprintId)).toEqual([
      'boss_tri_ion',
      'boss_tri_pulse',
      'boss_salvo_torpedo',
      'boss_lance_beam',
    ]);
    expect(p1.enemy!.weapons.every((w) => w.powered)).toBe(true);
    expect(p1.enemy!.systems.some((s) => s.id === 'cloaking' && s.level === 2)).toBe(true);
    expect(p1.enemy!.systems.some((s) => s.id === 'hacking' && s.level === 3)).toBe(true);
    // All 4 artillery bays are strictly isolated (zero doors attached to rooms 9, 10, 11, 12)
    const bayIds = new Set<number>([9, 10, 11, 12]);
    expect(FLAGSHIP_PHASE_1_BLUEPRINT.doors.some((d) => bayIds.has(d.roomA) || bayIds.has(d.roomB))).toBe(false);
    // Boss enemy pane contains sprite cleanly
    const bossPane = HUD_LAYOUT.combatModes.boss.enemyPane;
    const hullCy = p1.enemy!.originY + Math.floor((FLAGSHIP_PHASE_1_BLUEPRINT.gridRows * 24) / 2);
    expect(hullCy - 110).toBeGreaterThanOrEqual(bossPane.y);
    expect(hullCy + 110).toBeLessThanOrEqual(bossPane.y + bossPane.h);

    // Phase 2: upper outer wing bay (tri_ion / room 11) sheared off & disabled; Boarding + Combat + Defense drones active
    const p2 = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } }], false).state;
    expect(p2.enemy!.blueprintId).toBe(FLAGSHIP_PHASE_2_BLUEPRINT.id);
    expect(p2.enemy!.maxHull).toBe(FLAGSHIP_SPEC.phases[1]!.hull);
    expect(p2.enemy!.rooms.some((r) => r.id === FLAGSHIP_BAY_ROOM_ID.tri_ion)).toBe(false);
    expect(p2.enemy!.weapons.map((w) => w.blueprintId)).toEqual([
      'boss_tri_pulse',
      'boss_salvo_torpedo',
      'boss_lance_beam',
    ]);
    expect(p2.enemy!.systems.some((s) => s.id === 'drones' && s.level === 8)).toBe(true);
    expect(p2.activeDrones.some((d) => d.owner === 'enemy' && d.blueprintId === 'boarding')).toBe(true);
    expect(p2.activeDrones.some((d) => d.owner === 'enemy' && d.blueprintId === 'combat_1')).toBe(true);
    expect(p2.activeDrones.some((d) => d.owner === 'enemy' && d.blueprintId === 'defense_1')).toBe(true);

    // Phase 3: both outer wing bays (tri_ion r11 & lance_beam r12) sheared off; 12 HP Super-Shield, MC, Teleporter
    const p3 = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 3 } }], false).state;
    expect(p3.enemy!.blueprintId).toBe(FLAGSHIP_PHASE_3_BLUEPRINT.id);
    expect(p3.enemy!.maxHull).toBe(FLAGSHIP_SPEC.phases[2]!.hull);
    expect(p3.enemy!.overshieldHp).toBe(12);
    expect(p3.enemy!.rooms.some((r) => r.id === FLAGSHIP_BAY_ROOM_ID.tri_ion)).toBe(false);
    expect(p3.enemy!.rooms.some((r) => r.id === FLAGSHIP_BAY_ROOM_ID.lance_beam)).toBe(false);
    expect(p3.enemy!.weapons.map((w) => w.blueprintId)).toEqual(['boss_tri_pulse', 'boss_salvo_torpedo']);
    expect(p3.enemy!.systems.some((s) => s.id === 'teleporter' && s.level === 2)).toBe(true);
    expect(p3.enemy!.systems.some((s) => s.id === 'mind_control' && s.level === 3)).toBe(true);

    // Destroying one isolated artillery bay disables ONLY that turret
    const damagedMissile: SimState = {
      ...p1,
      enemy: {
        ...p1.enemy!,
        systems: p1.enemy!.systems.map((s) =>
          s.roomId === FLAGSHIP_BAY_ROOM_ID.salvo_torpedo ? { ...s, damage: s.level } : s,
        ),
      },
    };
    const ticked = advanceTicks(damagedMissile, 2).state;
    const msl = ticked.enemy!.weapons.find((w) => w.blueprintId === 'boss_salvo_torpedo')!;
    const lsr = ticked.enemy!.weapons.find((w) => w.blueprintId === 'boss_tri_pulse')!;
    expect(msl.powered).toBe(false);
    expect(lsr.powered).toBe(true);

    // Recruit difficulty lowers Flagship shield capacity to 6 bars (3 bubbles)
    const recruit = createInitialSimState(202621, 'recruit');
    const rp1 = stepSim(recruit, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } }], false).state;
    expect(rp1.enemy!.shieldBubbles).toBe(3);
  });

  it('telegraphs and discharges Phase 2 Drone Overload Surge and expires surge drones deterministically', () => {
    const base = createInitialSimState(202622);
    const p2A = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } }], false).state;
    const p2B = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } }], false).state;

    // Prime right before warning window closes
    const nearWarnA: SimState = {
      ...p2A,
      playtest: { ...p2A.playtest, godMode: true },
      flagship: { ...p2A.flagship, surgeTimerSec: 2.0 },
    };
    const nearWarnB: SimState = {
      ...p2B,
      playtest: { ...p2B.playtest, godMode: true },
      flagship: { ...p2B.flagship, surgeTimerSec: 2.0 },
    };

    const warned = advanceTicks(nearWarnA, 30).state;
    expect(warned.flagship.surgeWarningRatio).toBeGreaterThan(0.5);
    expect(warned.flagship.pendingSurgeKind).toBe('drone_overload');

    const firedA = advanceTicks(warned, 120);
    expect(firedA.events.some((e) => e.kind === 'flagship_surge' && e.detail.startsWith('phase2:drone_overload'))).toBe(true);
    const surgeDrones = firedA.state.activeDrones.filter((d) => d.isSurgeDrone);
    expect(surgeDrones).toHaveLength(4);
    expect(firedA.state.flagship.surgeDroneExpireSec).toBeGreaterThan(0);

    // Exact determinism across two seeded simulations
    const firedB = advanceTicks(nearWarnB, 150).state;
    expect(hashSimState(firedA.state)).toBe(hashSimState(firedB));

    // Surge drones clear automatically after 10s duration expires
    const afterExpire = advanceTicks(firedA.state, 620).state;
    expect(afterExpire.activeDrones.filter((d) => d.isSurgeDrone)).toHaveLength(0);
  });

  it('alternates Phase 3 Laser Volley (7 shots) and Super-Shield regeneration surges and blocks boarding through Super-Shield', () => {
    let s = createInitialSimState(202623, 'standard', 'cutter_a');
    s = stepSim(s, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 3 } }], false).state;
    s = { ...s, playtest: { ...s.playtest, godMode: true } };

    // Super-Shield (12 HP) blocks offensive player teleporter send while active
    const blocked = stepSim(
      s,
      [{ type: 'activate_teleporter', mode: 'send', sourceRoomId: 0, targetRoomId: 3 }],
      false,
    );
    expect(blocked.events.some((e) => e.kind === 'teleport_blocked_supershield')).toBe(true);
    expect(blocked.state.enemy!.crew.filter((c) => c.owner === 'player')).toHaveLength(0);

    // First Phase 3 surge fires 7 laser volley bolts (3 immediate + 4 queued staggered)
    const surge1 = stepSim(s, [{ type: 'debug_trigger_boss_surge', phase: 3 }], false);
    expect(surge1.events.some((e) => e.kind === 'flagship_surge' && e.detail === 'phase3:laser_volley:7')).toBe(true);
    const enemyLasersNow = surge1.state.projectiles.filter((p) => p.sourceSide === 'enemy' && p.family === 'laser').length;
    const enemyLasersQueued = surge1.state.pendingVolleyShots.filter((p) => p.sourceSide === 'enemy').length;
    expect(enemyLasersNow + enemyLasersQueued).toBe(7);
    expect(surge1.state.flagship.nextPhase3Surge).toBe('super_shield');

    // Strip Super-Shield down to 2 HP; second alternating surge restores it back to 12/12
    const depleted: SimState = {
      ...surge1.state,
      enemy: { ...surge1.state.enemy!, overshieldHp: 2 },
    };
    const surge2 = stepSim(depleted, [{ type: 'debug_trigger_boss_surge', phase: 3 }], false);
    expect(surge2.events.some((e) => e.kind === 'flagship_surge' && e.detail === 'phase3:super_shield:12')).toBe(true);
    expect(surge2.state.enemy!.overshieldHp).toBe(12);
    expect(surge2.state.flagship.nextPhase3Surge).toBe('laser_volley');
  });

  it('prevents AI takeover when 1 boss crew survives, and engages AI auto-repair (unbreached only) + 50% dodge at 0 boss crew', () => {
    const base = createInitialSimState(202624);
    const p1 = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } }], false).state;

    // Leave strictly 1 gunner alive inside isolated Tri-Pulse bay (room 9); damage shields (r3) unbreached and engines (r8) breached
    const soleGunner = p1.enemy!.crew.find((c) => c.roomId === FLAGSHIP_BAY_ROOM_ID.tri_pulse)!;
    const oneAlive: SimState = {
      ...p1,
      playtest: { ...p1.playtest, godMode: true },
      enemy: {
        ...p1.enemy!,
        weapons: [],
        crew: [soleGunner],
        systems: p1.enemy!.systems.map((s) =>
          s.roomId === 3 || s.roomId === 8 ? { ...s, damage: 2, repairProgress: 0 } : s,
        ),
        rooms: p1.enemy!.rooms.map((r) =>
          r.id === 8 ? { ...r, tiles: r.tiles.map((t, idx) => (idx === 0 ? { ...t, breach: 100 } : t)) } : r,
        ),
      },
    };
    const afterOneAlive = advanceTicks(oneAlive, 180).state;
    expect(afterOneAlive.mode).toBe('combat');
    expect(afterOneAlive.victoryReward).toBeNull();
    expect(afterOneAlive.enemy!.aiFallbackActive).toBe(false);
    expect(afterOneAlive.enemy!.dodgePct).toBe(0);
    expect(afterOneAlive.enemy!.systems.find((s) => s.roomId === 3)!.repairProgress).toBe(0);

    // Now kill the final boss crew member -> AI fallback activates instead of crew-kill victory
    const zeroCrewRes = stepSim(afterOneAlive, [{ type: 'debug_kill_all_boss_crew' }], false);
    expect(zeroCrewRes.events.some((e) => e.kind === 'flagship_ai_fallback')).toBe(true);
    expect(zeroCrewRes.state.mode).toBe('combat');
    expect(zeroCrewRes.state.victoryReward).toBeNull();
    expect(zeroCrewRes.state.enemy!.aiFallbackActive).toBe(true);

    // Step 15 seconds (900 ticks): unbreached Shields auto-repairs >= 1 bar (0.18 * 0.45 = 0.081/s -> ~12.35s/bar);
    // breached Engines stays completely unrepaired; autopilot dodge restored to 50% retention once engines intact
    const withIntactEngines: SimState = {
      ...zeroCrewRes.state,
      enemy: {
        ...zeroCrewRes.state.enemy!,
        systems: zeroCrewRes.state.enemy!.systems.map((s) =>
          s.roomId === 8 ? { ...s, damage: 1, repairProgress: 0 } : s,
        ),
      },
    };
    const afterAi = advanceTicks(withIntactEngines, 900).state;
    const shieldsSys = afterAi.enemy!.systems.find((s) => s.roomId === 3)!;
    const enginesSys = afterAi.enemy!.systems.find((s) => s.roomId === 8)!;
    expect(shieldsSys.damage).toBeLessThan(2);
    expect(enginesSys.damage).toBe(1);
    expect(enginesSys.repairProgress).toBe(0);
    // Phase 1 Engines has 1 operational bar (5% dodge * 0.5 retention -> rounded 3% > 0%)
    expect(afterAi.enemy!.dodgePct).toBeGreaterThan(0);
  });

  it('persists surviving crew from Phase 1 -> Phase 2 and awards full Victory even when all player boarders go down aboard Phase 3', () => {
    const base = createInitialSimState(202625);
    const p1 = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } }], false).state;

    // Kill all crew except 2 core crew + the upper-wing tri_ion gunner (who is lost when upper wing shears off)
    const keptCore = p1.enemy!.crew.filter((c) => c.roomId === 0 || c.roomId === 4);
    const ionGunner = p1.enemy!.crew.find((c) => c.roomId === FLAGSHIP_BAY_ROOM_ID.tri_ion)!;
    const p1Finishing: SimState = {
      ...p1,
      enemy: {
        ...p1.enemy!,
        hull: 0,
        crew: [...keptCore, ionGunner],
      },
    };
    const p1Cleared = advanceTicks(p1Finishing, 1);
    expect(p1Cleared.state.victoryReward?.reason).toBe('flagship_phase_cleared');
    expect(p1Cleared.state.victoryReward?.nextFlagshipPhase).toBe(2);
    expect(p1Cleared.state.flagship.phase).toBe(2);
    expect(p1Cleared.state.flagship.defeatedPhases).toEqual([1]);
    expect(p1Cleared.state.flagship.survivingCrew).toHaveLength(keptCore.length);

    // Move player boarders exclusively onto the Phase 3 Flagship (0 crew remaining on player hull!) and shatter Phase 3
    const p3 = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 3 } }], false).state;
    const sacrificedBoarders = p3.player.crew.map((c) => ({ ...c, aboardShip: 'enemy' as const, roomId: 3 }));
    const p3MutualBoarderKill: SimState = {
      ...p3,
      player: { ...p3.player, crew: [] },
      enemy: { ...p3.enemy!, hull: 0, crew: [...p3.enemy!.crew, ...sacrificedBoarders] },
    };
    const victoryRes = advanceTicks(p3MutualBoarderKill, 1);
    expect(victoryRes.state.mode).toBe('victory');
    expect(victoryRes.state.runStats.sectorsCleared).toBe(8);
    expect(victoryRes.state.runStats.victoryScore).toBeGreaterThan(0);
    expect(victoryRes.state.runStats.fallenBoardersOnVictory).toHaveLength(sacrificedBoarders.length);

    // Even if 0 player crew remain anywhere on the exact tick Phase 3 hull drops to 0, Victory still wins over defeat
    const p3ZeroCrewTrade: SimState = {
      ...p3,
      player: { ...p3.player, crew: [] },
      enemy: { ...p3.enemy!, hull: 0 },
    };
    expect(advanceTicks(p3ZeroCrewTrade, 1).state.mode).toBe('victory');
  });

  it('tracks Sector 8 Citadel chase, 3 repair stations, base-defense countdown defeat, and exit launch hook', () => {
    const base = createInitialSimState(202626);
    const sec8 = stepSim(base, [{ type: 'debug_warp_sector8_citadel' }], false).state;
    expect(sec8.sectorIndex).toBe(7);
    expect(sec8.mode).toBe('sector_map');
    expect(sec8.flagship.phase).toBe(1);
    expect(sec8.flagship.beaconId).toBeTruthy();
    expect(sec8.flagship.baseBeaconId).toBeTruthy();
    expect(sec8.flagship.jumpsToBase).toBeGreaterThan(0);
    expect(sec8.sectorMap.nodes.filter((n) => n.hasRepairStation)).toHaveLength(3);

    // Jumping onto the Flagship's Sector 8 beacon engages Phase 1 directly
    const bossNode = sec8.sectorMap.nodes.find((n) => n.id === sec8.flagship.beaconId)!;
    const adjToBoss = bossNode.neighborIds.find((id) => !sec8.sectorMap.nodes.find((n) => n.id === id)!.isExit)!;
    const readyIntercept: SimState = {
      ...sec8,
      sectorMap: { ...sec8.sectorMap, currentBeaconId: adjToBoss },
    };
    const engaged = stepSim(readyIntercept, [{ type: 'jump_to_beacon', beaconId: bossNode.id }], false).state;
    expect(engaged.mode).toBe('combat');
    expect(engaged.isBossEncounter).toBe(true);
    expect(engaged.enemy!.blueprintId).toBe('flagship_phase_1');

    // When the Flagship occupies the Citadel Base with countdown = 1 and player jumps elsewhere, Citadel falls
    const startNode = sec8.sectorMap.nodes[0]!;
    const safeNeighbor = startNode.neighborIds.find((id) => id !== sec8.flagship.baseBeaconId)!;
    const finalTurn: SimState = {
      ...sec8,
      flagship: {
        ...sec8.flagship,
        beaconId: sec8.flagship.baseBeaconId,
        jumpsToBase: 0,
        baseAssaultCountdown: 1,
      },
    };
    const lostBase = stepSim(finalTurn, [{ type: 'jump_to_beacon', beaconId: safeNeighbor }], false).state;
    expect(lostBase.mode).toBe('defeat');
    expect(lostBase.runStats.defeatReason).toBe('citadel_destroyed');

    // Jumping to the Citadel exit while Phase 1 is tracked elsewhere must NOT launch the Phase 1 exit event remotely
    const exitNode = sec8.sectorMap.nodes.find((n) => n.isExit)!;
    const adjExit = exitNode.neighborIds[0]!;
    const atAdj: SimState = {
      ...sec8,
      sectorMap: { ...sec8.sectorMap, currentBeaconId: adjExit },
    };
    const atAdjBossRemote: SimState = {
      ...atAdj,
      flagship: {
        ...atAdj.flagship,
        beaconId: startNode.id,
        routeBeaconIds: [startNode.id, adjExit, exitNode.id],
        jumpsToBase: 2,
        baseAssaultCountdown: null,
      },
    };
    const visitExitBossRemote = stepSim(atAdjBossRemote, [{ type: 'jump_to_beacon', beaconId: exitNode.id }], false).state;
    expect(visitExitBossRemote.activeEvent).toBeNull();
    expect(visitExitBossRemote.isBossEncounter).toBe(false);
    expect(visitExitBossRemote.flagship.beaconId).toBe(adjExit);
    const retryCurrentExitRemote = stepSim(visitExitBossRemote, [{ type: 'jump_to_beacon', beaconId: exitNode.id }], false).state;
    expect(retryCurrentExitRemote.activeEvent).toBeNull();
    const openTreeRemote = stepSim(visitExitBossRemote, [{ type: 'open_sector_tree' }], false).state;
    expect(openTreeRemote.mode).toBe('sector_map');
    expect(openTreeRemote.activeEvent).toBeNull();

    // Once Phase 1 occupies (or advances onto) the Citadel exit, the exit hook launches Phase 1 at the exit beacon
    // and defeating it relocates Phase 2 one hop away from the exit battle location
    const atAdjBossArriving: SimState = {
      ...atAdj,
      flagship: {
        ...atAdj.flagship,
        beaconId: adjExit,
        routeBeaconIds: [adjExit, exitNode.id],
        jumpsToBase: 1,
        baseAssaultCountdown: null,
      },
    };
    const hookEv = stepSim(atAdjBossArriving, [{ type: 'jump_to_beacon', beaconId: exitNode.id }], false).state;
    expect(hookEv.activeEvent?.eventId).toBe(SECTOR_8_EXIT_HOOK_EVENT_ID);
    expect(hookEv.flagship.beaconId).toBe(exitNode.id);
    const chosen = stepSim(hookEv, [{ type: 'select_event_choice', choiceIndex: 0 }], false).state;
    const launched = stepSim(chosen, [{ type: 'continue_event' }], false).state;
    expect(launched.mode).toBe('combat');
    expect(launched.isBossEncounter).toBe(true);
    expect(launched.enemy!.blueprintId).toBe('flagship_phase_1');
    expect(launched.flagship.beaconId).toBe(exitNode.id);
    const p1DefeatedAtExit = advanceTicks(
      { ...launched, enemy: { ...launched.enemy!, hull: 0 } },
      1,
    ).state;
    expect(p1DefeatedAtExit.flagship.phase).toBe(2);
    expect(p1DefeatedAtExit.flagship.beaconId).not.toBe(exitNode.id);
    expect(exitNode.neighborIds).toContain(p1DefeatedAtExit.flagship.beaconId);
    expect(p1DefeatedAtExit.flagship.jumpsToBase).toBe(1);

    // Direct Phase 1 spawn anchors flagship tracking to the actual battle beacon before Phase 2 relocation
    const directP1 = stepSim(base, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } }], false).state;
    const battleNode = directP1.sectorMap.nodes.find((n) => n.id === directP1.sectorMap.currentBeaconId)!;
    expect(directP1.flagship.beaconId).toBe(battleNode.id);
    const directP1Cleared = advanceTicks(
      { ...directP1, enemy: { ...directP1.enemy!, hull: 0 } },
      1,
    ).state;
    expect(battleNode.neighborIds).toContain(directP1Cleared.flagship.beaconId);

    // Once Phase 1 is defeated, revisiting the Citadel exit while Phase 2 is elsewhere must NOT re-open the Phase 1 hook
    const phase2Elsewhere: SimState = {
      ...atAdj,
      flagship: {
        ...atAdj.flagship,
        phase: 2,
        defeatedPhases: [1],
        beaconId: startNode.id,
        routeBeaconIds: [startNode.id, adjExit, exitNode.id],
        jumpsToBase: 2,
      },
    };
    const visitExitAfterP1 = stepSim(phase2Elsewhere, [{ type: 'jump_to_beacon', beaconId: exitNode.id }], false).state;
    expect(visitExitAfterP1.activeEvent).toBeNull();
    expect(visitExitAfterP1.flagship.phase).toBe(2);
    const openTreeAfterP1 = stepSim(visitExitAfterP1, [{ type: 'open_sector_tree' }], false).state;
    expect(openTreeAfterP1.mode).toBe('sector_map');
    expect(openTreeAfterP1.activeEvent).toBeNull();
  });
});
