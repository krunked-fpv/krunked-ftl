import { describe, expect, it, vi } from 'vitest';
import { createInitialSimState, stepSim, type SimEvent, type SimState, type Wave1Command } from '../sim';
import { deriveHazardLevels, deriveMusicDirective, deriveSfxCues } from './director';
import { GameAudio, type GameAudioOptions } from './gameAudio';
import { createAudioGraph } from './graph';
import { MockAudioContext, asAudioContext, type MockAudioParam } from './mockAudioContext';
import { MusicEngine, computeStemTargets, type MusicDirective } from './musicEngine';
import { BIOME_MOODS, BIOME_SCORES, STEPS_PER_BAR } from './score';
import { GLOBAL_VOICE_CAP, SFX_IDS, SFX_SPECS, SfxEngine, type SfxId } from './sfxEngine';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  channelGain,
  loadAudioSettings,
  saveAudioSettings,
  type StorageLike,
} from './settings';

type MemoryStorage = StorageLike & { readonly data: Map<string, string> };

function memoryStorage(seed: Record<string, string> = {}): MemoryStorage {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
}

function param(p: AudioParam): MockAudioParam {
  return p as unknown as MockAudioParam;
}

function makeMusic(directive: MusicDirective): { ctx: MockAudioContext; music: MusicEngine } {
  const ctx = new MockAudioContext();
  const graph = createAudioGraph(asAudioContext(ctx));
  const music = new MusicEngine(asAudioContext(ctx), graph);
  music.setDirective(directive);
  music.start();
  return { ctx, music };
}

function runMusic(ctx: MockAudioContext, music: MusicEngine, seconds: number): void {
  const end = ctx.currentTime + seconds;
  while (ctx.currentTime < end - 1e-9) {
    ctx.currentTime = Math.min(end, ctx.currentTime + 0.05);
    music.pump();
  }
}

function makeSfx(): { ctx: MockAudioContext; sfx: SfxEngine } {
  const ctx = new MockAudioContext();
  const sfx = new SfxEngine(asAudioContext(ctx), createAudioGraph(asAudioContext(ctx)));
  return { ctx, sfx };
}

function makeAudio(over: Partial<GameAudioOptions> = {}): { ctx: MockAudioContext; audio: GameAudio; storage: MemoryStorage } {
  const ctx = new MockAudioContext();
  const storage = memoryStorage();
  const audio = new GameAudio({
    createContext: () => asAudioContext(ctx),
    storage,
    startTimer: () => () => undefined,
    ...over,
  });
  return { ctx, audio, storage };
}

const EXPLORE: MusicDirective = { scene: 'explore', mood: 'civilian', bossPhase: 0, muffled: false };
const BATTLE: MusicDirective = { ...EXPLORE, scene: 'battle' };

const combat = (): SimState => createInitialSimState(7, 'standard', 'vanguard_a', 'combat');

function step(state: SimState, cmds: readonly Wave1Command[], advance = false): { next: SimState; cues: SfxId[] } {
  const res = stepSim(state, cmds, advance);
  return { next: res.state, cues: deriveSfxCues(state, res.state, res.events, cmds).map((c) => c.id) };
}

/** Runs the sim tick-by-tick (the way the frame loop does), collecting every cue id. */
function runTicks(state: SimState, ticks: number): { next: SimState; cues: SfxId[] } {
  let cur = state;
  const cues: SfxId[] = [];
  for (let i = 0; i < ticks; i += 1) {
    const r = step(cur, [], true);
    cur = r.next;
    cues.push(...r.cues);
  }
  return { next: cur, cues };
}

describe('Audio settings — independent Music/SFX volume & mute persistence', () => {
  it('round-trips independent channel levels and mutes through storage', () => {
    const storage = memoryStorage();
    saveAudioSettings(storage, { ...DEFAULT_AUDIO_SETTINGS, musicLevel: 1, sfxLevel: 4, musicMuted: true });
    expect(storage.data.has(AUDIO_SETTINGS_STORAGE_KEY)).toBe(true);
    const loaded = loadAudioSettings(storage);
    expect(loaded.musicLevel).toBe(1);
    expect(loaded.sfxLevel).toBe(4);
    expect(loaded.musicMuted).toBe(true);
    expect(loaded.sfxMuted).toBe(false);
  });

  it('falls back to defaults for corrupt, out-of-range, or throwing storage', () => {
    expect(loadAudioSettings(memoryStorage({ [AUDIO_SETTINGS_STORAGE_KEY]: '{nope' }))).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(loadAudioSettings(memoryStorage({ [AUDIO_SETTINGS_STORAGE_KEY]: 'null' }))).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(
      loadAudioSettings(memoryStorage({ [AUDIO_SETTINGS_STORAGE_KEY]: '{"musicLevel":99,"sfxLevel":"x","sfxMuted":1}' })),
    ).toEqual(DEFAULT_AUDIO_SETTINGS);
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(loadAudioSettings(throwing)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(() => saveAudioSettings(throwing, DEFAULT_AUDIO_SETTINGS)).not.toThrow();
    expect(loadAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('silences only the muted channel, and both under master mute', () => {
    const musicOff = { ...DEFAULT_AUDIO_SETTINGS, musicMuted: true };
    expect(channelGain(musicOff, 'music')).toBe(0);
    expect(channelGain(musicOff, 'sfx')).toBeGreaterThan(0);
    const all = { ...DEFAULT_AUDIO_SETTINGS, masterMuted: true };
    expect(channelGain(all, 'music')).toBe(0);
    expect(channelGain(all, 'sfx')).toBe(0);
  });
});

describe('GameAudio — safe unlock & WebAudio-unavailable hygiene', () => {
  it('creates no AudioContext until the first gesture, then resumes exactly one', () => {
    const ctx = new MockAudioContext();
    const createContext = vi.fn(() => asAudioContext(ctx));
    const { audio } = makeAudio({ createContext });
    audio.onFrame(combat());
    audio.play('laser_burst');
    expect(createContext).not.toHaveBeenCalled();
    expect(audio.getSnapshot().status).toBe('locked');

    audio.unlock();
    audio.unlock();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('running');
    expect(audio.getSnapshot().status).toBe('running');
    expect(audio.getSnapshot().lastError).toBeNull();
  });

  it('never throws when WebAudio is missing or its constructor fails', () => {
    for (const createContext of [
      (): AudioContext | null => null,
      (): AudioContext | null => {
        throw new Error('NotSupportedError');
      },
    ]) {
      const { audio } = makeAudio({ createContext });
      const s = combat();
      expect(() => {
        audio.unlock();
        audio.play('hull_hit');
        audio.onFrame(s);
        const res = stepSim(s, [{ type: 'toggle_pause' }], false);
        audio.onSimStep(s, res.state, res.events, [{ type: 'toggle_pause' }]);
        audio.toggleMasterMute();
        audio.toggleMute('music');
        audio.setLevel('sfx', 2);
        audio.setHidden(true);
        audio.setHidden(false);
        audio.debugPlayNextSfx();
        audio.debugCycleScene();
        audio.debugCycleMood();
        audio.debugToggleHazards();
      }).not.toThrow();
      expect(audio.getSnapshot().status).toBe('unavailable');
    }
  });

  it('survives a rejected resume() without an unhandled rejection and retries on the next gesture', async () => {
    const { ctx, audio } = makeAudio();
    ctx.rejectResume = true;
    audio.unlock();
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.getSnapshot().status).toBe('suspended');
    ctx.rejectResume = false;
    audio.unlock();
    expect(ctx.resumeCalls).toBe(2);
    expect(audio.getSnapshot().status).toBe('running');
  });

  it('queues the cue of the unlocking gesture itself while resume() is still pending, but not once refused', async () => {
    const { ctx, audio } = makeAudio();
    let refuse: () => void = () => undefined;
    ctx.resume = () => new Promise<void>((_, reject) => (refuse = () => reject(new Error('NotAllowedError'))));
    audio.unlock();
    audio.play('jump_spool');
    expect(audio.getSnapshot().lastSfx).toBe('jump_spool');

    refuse();
    await Promise.resolve();
    await Promise.resolve();
    audio.play('laser_burst');
    expect(audio.getSnapshot().lastSfx, 'a refused context must not pile up voices').toBe('jump_spool');
  });

  it('suspends while the tab is hidden and resumes when it returns', () => {
    const { ctx, audio } = makeAudio();
    audio.unlock();
    audio.setHidden(true);
    expect(ctx.state).toBe('suspended');
    audio.unlock();
    expect(ctx.state, 'gesture must not resume a hidden tab').toBe('suspended');
    audio.setHidden(false);
    expect(ctx.state).toBe('running');
  });

  it('applies and persists independent Music/SFX gain, with M master mute preserving both choices', () => {
    const { audio, storage } = makeAudio();
    audio.unlock();
    const graph = audio.graph!;
    expect(param(graph.musicVolume.gain).target).toBeGreaterThan(0);

    audio.toggleMute('music');
    expect(param(graph.musicVolume.gain).target).toBe(0);
    expect(param(graph.sfxVolume.gain).target, 'hazard SFX stay audible with music muted').toBeGreaterThan(0);

    audio.toggleMasterMute();
    expect(param(graph.sfxVolume.gain).target).toBe(0);
    audio.toggleMasterMute();
    expect(param(graph.sfxVolume.gain).target).toBeGreaterThan(0);
    expect(param(graph.musicVolume.gain).target, 'music choice survives master mute').toBe(0);

    audio.setLevel('music', 4);
    const loud = param(graph.musicVolume.gain).target;
    audio.setLevel('music', 1);
    expect(param(graph.musicVolume.gain).target).toBeGreaterThan(0);
    expect(param(graph.musicVolume.gain).target).toBeLessThan(loud);

    const reloaded = new GameAudio({ createContext: () => null, storage, startTimer: () => () => undefined });
    expect(reloaded.getHudState().musicLevel).toBe(1);
    expect(reloaded.getHudState().musicMuted).toBe(false);
  });

  it('touching one channel under master mute brings back only that channel preference set', () => {
    const { audio } = makeAudio();
    audio.unlock();
    audio.toggleMute('music');
    audio.toggleMasterMute();
    audio.toggleMute('sfx');
    expect(audio.getHudState()).toMatchObject({ masterMuted: false, musicMuted: true, sfxMuted: false });
  });
});

describe('Music engine — tempo-locked Explore <-> Battle crossfade', () => {
  it('crossfades into battle on a beat and back out without ever resetting the transport', () => {
    const { ctx, music } = makeMusic(EXPLORE);
    runMusic(ctx, music, 3.3);
    const before = music.getSnapshot();
    expect(before.scene).toBe('explore');
    expect(before.stemGains.pad).toBeGreaterThan(0.3);
    expect(before.stemGains.drums).toBe(0);
    expect(before.stemGains.bass).toBe(0);

    music.setDirective(BATTLE);
    runMusic(ctx, music, 6);
    const battle = music.getSnapshot();
    expect(battle.scene).toBe('battle');
    expect(battle.sceneChangeStep! % 4, 'scene swap must land on a beat').toBe(0);
    expect(battle.stepIndex).toBeGreaterThan(before.stepIndex);
    expect(battle.transportOriginSec).toBe(before.transportOriginSec);
    expect(battle.bpm).toBe(before.bpm);
    expect(battle.mood).toBe(before.mood);
    expect(battle.stemGains.drums).toBeGreaterThan(0.3);
    expect(battle.stemGains.bass).toBeGreaterThan(0.3);
    expect(battle.stemGains.lead).toBeGreaterThan(0.2);

    music.setDirective(EXPLORE);
    runMusic(ctx, music, 10);
    const after = music.getSnapshot();
    expect(after.scene).toBe('explore');
    expect(after.sceneChangeStep! % 4).toBe(0);
    expect(after.stemGains.drums).toBe(0);
    expect(after.stepIndex).toBeGreaterThan(battle.stepIndex);
    expect(after.transportOriginSec).toBe(before.transportOriginSec);
  });

  it('fades gradually rather than snapping, even when combat flickers mid-fade', () => {
    const { ctx, music } = makeMusic(EXPLORE);
    runMusic(ctx, music, 3);
    let prev = music.getSnapshot().stemGains.drums;
    let biggestJump = 0;
    for (let i = 0; i < 160; i += 1) {
      music.setDirective(Math.floor(i / 25) % 2 === 0 ? BATTLE : EXPLORE);
      runMusic(ctx, music, 0.05);
      const cur = music.getSnapshot().stemGains.drums;
      biggestJump = Math.max(biggestJump, Math.abs(cur - prev));
      prev = cur;
    }
    expect(biggestJump).toBeGreaterThan(0);
    expect(biggestJump).toBeLessThan(0.1);
  });

  it('switches biome mood only on a bar line', () => {
    const { ctx, music } = makeMusic(EXPLORE);
    runMusic(ctx, music, 1);
    music.setDirective({ ...EXPLORE, mood: 'nebula' });
    runMusic(ctx, music, 6);
    const snap = music.getSnapshot();
    expect(snap.mood).toBe('nebula');
    expect(snap.moodChangeStep! % STEPS_PER_BAR).toBe(0);
    expect(snap.bpm).toBe(BIOME_SCORES.nebula.bpm);
  });

  it('intensifies the Citadel boss theme across Flagship Phases 1 -> 2 -> 3', () => {
    const energy = ([1, 2, 3] as const).map((p) => {
      const t = computeStemTargets('battle', 'citadel', p);
      return t.pulse + t.drums + t.lead;
    });
    expect(energy[0]!).toBeLessThan(energy[1]!);
    expect(energy[1]!).toBeLessThan(energy[2]!);
    expect(computeStemTargets('battle', 'civilian', 0).pulse).toBe(0);

    const noteCounts = ([1, 2, 3] as const).map((bossPhase) => {
      const { ctx, music } = makeMusic({ scene: 'battle', mood: 'citadel', bossPhase, muffled: false });
      runMusic(ctx, music, 8);
      return ctx.sources.length;
    });
    expect(noteCounts[0]!).toBeLessThan(noteCounts[1]!);
    expect(noteCounts[1]!).toBeLessThan(noteCounts[2]!);
  });

  it('keeps the grid after a long main-thread stall instead of machine-gunning missed notes', () => {
    const { ctx, music } = makeMusic(BATTLE);
    runMusic(ctx, music, 2);
    const before = music.getSnapshot().stepIndex;
    const sourcesBefore = ctx.sources.length;
    ctx.currentTime += 30;
    music.pump();
    expect(music.getSnapshot().stepIndex - before).toBeGreaterThan(100);
    expect(ctx.sources.length - sourcesBefore).toBeLessThan(60);
  });

  it('schedules no drum voices while peacefully exploring', () => {
    const { ctx, music } = makeMusic(EXPLORE);
    runMusic(ctx, music, 12);
    expect(ctx.sources.length).toBeGreaterThan(0);
    expect(ctx.sources.some((s) => s.nodeKind === 'bufferSource')).toBe(false);
  });

  it('defines four distinct 8-bar harmonic moods with in-range original lead melodies', () => {
    expect(BIOME_MOODS).toEqual(['civilian', 'nebula', 'hostile', 'citadel']);
    expect(new Set(BIOME_MOODS.map((m) => JSON.stringify(BIOME_SCORES[m].bars.map((b) => b.pad)))).size).toBe(4);
    for (const mood of BIOME_MOODS) {
      const score = BIOME_SCORES[mood];
      expect(score.bars).toHaveLength(8);
      for (const bar of score.bars) {
        expect(bar.pad.length).toBeGreaterThanOrEqual(3);
        for (const [s, midi, len] of bar.lead) {
          expect(s).toBeGreaterThanOrEqual(0);
          expect(s + len).toBeLessThanOrEqual(STEPS_PER_BAR);
          expect(midi).toBeGreaterThanOrEqual(60);
          expect(midi).toBeLessThanOrEqual(90);
        }
      }
    }
  });
});

describe('SFX engine — catalog, polyphony & dedup safety', () => {
  it('renders every catalog recipe without illegal automation and stops every voice it starts', () => {
    for (const id of SFX_IDS) {
      const { ctx, sfx } = makeSfx();
      const base = ctx.sources.length;
      expect(sfx.play(id, { side: 'enemy', intensity: 1 }), id).toBe(true);
      const voices = ctx.sources.slice(base);
      expect(voices.length, id).toBeGreaterThan(0);
      for (const v of voices) {
        expect(v.startedAt, id).not.toBeNull();
        expect(v.stoppedAt, `${id} leaked a voice`).not.toBeNull();
        expect(v.stoppedAt!, id).toBeGreaterThan(v.startedAt!);
        expect(v.type, `${id} uses a raw square`).not.toBe('square');
      }
    }
  });

  it('drops identical SFX inside the 25-40 ms dedup window and allows them after it', () => {
    for (const id of SFX_IDS) {
      expect(SFX_SPECS[id].dedupMs, id).toBeGreaterThanOrEqual(25);
      expect(SFX_SPECS[id].dedupMs, id).toBeLessThanOrEqual(40);
    }
    const { ctx, sfx } = makeSfx();
    expect(sfx.play('laser_burst')).toBe(true);
    ctx.currentTime += 0.01;
    expect(sfx.play('laser_burst')).toBe(false);
    ctx.currentTime += 0.04;
    expect(sfx.play('laser_burst')).toBe(true);
  });

  it('caps per-effect polyphony, then frees voices as they finish', () => {
    const { ctx, sfx } = makeSfx();
    let accepted = 0;
    for (let i = 0; i < 10; i += 1) {
      ctx.currentTime += 0.041;
      if (sfx.play('beam_sweep')) accepted += 1;
    }
    expect(accepted).toBe(SFX_SPECS.beam_sweep.maxVoices);
    ctx.currentTime += 5;
    expect(sfx.play('beam_sweep')).toBe(true);
  });

  it('caps total polyphony while still reserving headroom for critical hazard alerts', () => {
    const { ctx, sfx } = makeSfx();
    for (let i = 0; i < 6; i += 1) {
      ctx.currentTime += 0.041;
      for (const id of SFX_IDS) if (!SFX_SPECS[id].critical) sfx.play(id);
    }
    expect(sfx.activeVoiceCount()).toBe(GLOBAL_VOICE_CAP);
    expect(sfx.play('alert_missile')).toBe(true);
  });

  it('drives fire and breach loops up, ducks them, and returns to silence', () => {
    const { ctx, sfx } = makeSfx();
    sfx.setHazards({ fire: 0, breach: 0, lowO2: 0, crewLow: 0, ducked: false });
    expect(ctx.sources.length, 'no loop voices until a hazard exists').toBe(0);

    sfx.setHazards({ fire: 0.5, breach: 0.8, lowO2: 0, crewLow: 0, ducked: false });
    expect(ctx.sources.filter((s) => s.loop)).toHaveLength(2);
    expect(sfx.getHazardGains().fire).toBeGreaterThan(0);
    const loud = sfx.getHazardGains().breach;
    expect(loud).toBeGreaterThan(0);
    sfx.setHazards({ fire: 0.5, breach: 0.8, lowO2: 0, crewLow: 0, ducked: true });
    expect(sfx.getHazardGains().breach).toBeLessThan(loud);
    sfx.setHazards({ fire: 0, breach: 0, lowO2: 0, crewLow: 0, ducked: false });
    expect(sfx.getHazardGains()).toEqual({ fire: 0, breach: 0 });
    sfx.setHazards({ fire: 1, breach: 1, lowO2: 0, crewLow: 0, ducked: false });
    expect(ctx.sources.filter((s) => s.loop), 'loops are reused, not re-created').toHaveLength(2);
  });

  it('repeats the low-O2 heartbeat at a readable pace and goes quiet during tactical pause', () => {
    const { ctx, sfx } = makeSfx();
    let beats = 0;
    for (let i = 0; i < 200; i += 1) {
      const before = ctx.sources.length;
      ctx.currentTime += 0.05;
      sfx.setHazards({ fire: 0, breach: 0, lowO2: 1, crewLow: 0, ducked: false });
      if (ctx.sources.length > before) beats += 1;
    }
    expect(beats).toBeGreaterThan(4);
    expect(beats).toBeLessThan(20);

    const quiet = ctx.sources.length;
    for (let i = 0; i < 100; i += 1) {
      ctx.currentTime += 0.05;
      sfx.setHazards({ fire: 0, breach: 0, lowO2: 1, crewLow: 1, ducked: true });
    }
    expect(ctx.sources.length).toBe(quiet);
  });
});

describe('Director — sim state to music scene & biome', () => {
  it('routes hangar, map, store and cleared beacons to explore, and live hostiles to battle', () => {
    const s = combat();
    expect(deriveMusicDirective(s).scene).toBe('battle');
    for (const mode of ['hangar', 'sector_map', 'store', 'event', 'victory', 'defeat'] as const) {
      expect(deriveMusicDirective({ ...s, mode }).scene, mode).toBe('explore');
    }
    expect(deriveMusicDirective({ ...s, enemy: null }).scene).toBe('explore');
    expect(deriveMusicDirective({ ...s, enemy: { ...s.enemy!, hull: 0 } }).scene).toBe('explore');
  });

  it('maps sector category and Sector 8 onto the four biome moods', () => {
    const s = combat();
    const mood = (over: Partial<SimState>): string => deriveMusicDirective({ ...s, ...over }).mood;
    expect(mood({ sectorCategory: 'friendly', sectorIndex: 0 })).toBe('civilian');
    expect(mood({ sectorCategory: 'nebula', sectorIndex: 2 })).toBe('nebula');
    expect(mood({ sectorCategory: 'hostile', sectorIndex: 3 })).toBe('hostile');
    expect(mood({ sectorCategory: 'friendly', sectorIndex: 7 })).toBe('citadel');
    expect(mood({ mode: 'hangar', sectorCategory: 'hostile', sectorIndex: 7 }), 'hangar is always calm').toBe('civilian');
  });

  it('routes Flagship Phases 1-3 from real simulated boss encounters', () => {
    for (const phase of [1, 2, 3] as const) {
      const boss = stepSim(combat(), [{ type: 'debug', action: { type: 'jump_flagship_phase', phase } }], false).state;
      expect(deriveMusicDirective(boss)).toEqual({ scene: 'battle', mood: 'citadel', bossPhase: phase, muffled: false });
    }
  });

  it('muffles only a tactical combat pause', () => {
    const s = combat();
    expect(deriveMusicDirective({ ...s, paused: true }).muffled).toBe(true);
    expect(deriveMusicDirective({ ...s, paused: false }).muffled).toBe(false);
    expect(deriveMusicDirective({ ...s, mode: 'hangar', paused: true }).muffled).toBe(false);
  });
});

describe('Director — tactical SFX cues from the real simulation', () => {
  it('gives each weapon family its own signature', () => {
    const base = combat();
    const launch = (over: object): SfxId[] => {
      const proj = {
        id: base.nextEntityId,
        sourceSide: 'player',
        targetSide: 'enemy',
        cosmeticOnly: false,
        spriteSlotId: 'proj_laser_bolt',
        family: 'laser',
        ...over,
      };
      const next = { ...base, projectiles: [proj], nextEntityId: base.nextEntityId + 1 } as unknown as SimState;
      return deriveSfxCues(base, next, [], []).map((c) => c.id);
    };
    expect(launch({})).toEqual(['laser_burst']);
    expect(launch({ spriteSlotId: 'proj_heavy_bolt' })).toEqual(['laser_heavy']);
    expect(launch({ family: 'ion', spriteSlotId: 'proj_ion_orb' })).toEqual(['ion_zap']);
    expect(launch({ family: 'missile', spriteSlotId: 'proj_missile' })).toEqual(['missile_launch']);
    expect(launch({ family: 'flak_burst', spriteSlotId: 'proj_flak_chunk' })).toEqual(['flak_scatter']);
    expect(launch({ family: 'flak_burst', spriteSlotId: 'proj_asteroid', sourceSide: 'enemy', targetSide: 'player' })).toEqual([
      'asteroid_rumble',
    ]);
    expect(launch({ cosmeticOnly: true })).toEqual([]);
    expect(launch({ family: 'missile', spriteSlotId: 'proj_missile', sourceSide: 'enemy', targetSide: 'player' })).toEqual([
      'missile_launch',
      'alert_missile',
    ]);
  });

  it('hears a real fired weapon travel from launch to impact, shield ping, or miss', () => {
    const armed = stepSim(
      combat(),
      [{ type: 'debug_instant_charge' }, { type: 'target_weapon', slotIndex: 0, roomId: 0 }],
      false,
    ).state;
    const { cues } = runTicks({ ...armed, paused: false }, 240);
    expect(cues).toContain('laser_burst');
    expect(cues.some((c) => c === 'shield_absorb' || c === 'hull_hit' || c === 'miss_whoosh')).toBe(true);
  });

  it('plays beam, bomb warp and bomb detonation from entity lifetimes', () => {
    const base = combat();
    const bomb = { id: base.nextEntityId, sourceSide: 'player', targetSide: 'enemy' };
    const armed = { ...base, bombs: [bomb], nextEntityId: base.nextEntityId + 1 } as unknown as SimState;
    expect(deriveSfxCues(base, armed, [], []).map((c) => c.id)).toEqual(['bomb_warp']);
    expect(deriveSfxCues(armed, { ...armed, bombs: [] }, [], []).map((c) => c.id)).toEqual(['bomb_detonate']);
    const dodged = [{ tick: 1, kind: 'dodge_hull', detail: `enemy:bomb_${bomb.id}` }];
    expect(deriveSfxCues(armed, { ...armed, bombs: [] }, dodged, []).map((c) => c.id)).toEqual(['miss_whoosh']);
    const beam = {
      ...base,
      beams: [{ id: base.nextEntityId, sourceSide: 'player' }],
      nextEntityId: base.nextEntityId + 1,
    } as unknown as SimState;
    expect(deriveSfxCues(base, beam, [], []).map((c) => c.id)).toEqual(['beam_sweep']);
  });

  it('distinguishes a shield absorb from the last bubble dropping', () => {
    const base = combat();
    const ev = [{ tick: 1, kind: 'shield_absorb', detail: 'player:1' }];
    const at = (shieldBubbles: number): SimState => ({ ...base, player: { ...base.player, shieldBubbles } });
    expect(deriveSfxCues(at(2), at(1), ev, []).map((c) => c.id)).toEqual(['shield_absorb']);
    expect(deriveSfxCues(at(1), at(0), ev, []).map((c) => c.id)).toEqual(['shield_absorb', 'shield_down']);
  });

  it('pitches reactor pips up when adding and down when pulling, and stays silent on a refused change', () => {
    const down = step(combat(), [{ type: 'adjust_system_power', systemId: 'engines', delta: -1 }]);
    expect(down.cues).toEqual(['power_down']);
    const up = step(down.next, [{ type: 'adjust_system_power', systemId: 'engines', delta: 1 }]);
    expect(up.cues).toEqual(['power_up']);
    let drained = up.next;
    for (let i = 0; i < 8; i += 1) {
      drained = step(drained, [{ type: 'adjust_system_power', systemId: 'engines', delta: -1 }]).next;
    }
    expect(step(drained, [{ type: 'adjust_system_power', systemId: 'engines', delta: -1 }]).cues).toEqual([]);
  });

  it('chimes tactical pause on and off', () => {
    const on = step({ ...combat(), paused: false }, [{ type: 'toggle_pause' }]);
    expect(on.cues).toEqual(['pause_on']);
    expect(step(on.next, [{ type: 'toggle_pause' }]).cues).toEqual(['pause_off']);
  });

  it('plays cloak engage/expiry from the live sim and every tactical event kind the sim emits', () => {
    const armed = stepSim(combat(), [{ type: 'debug_grant_all_systems' }], false).state;
    const first = step({ ...armed, paused: false }, [{ type: 'debug_trigger_cloak_test' }]);
    expect(first.cues).toContain('cloak_on');
    expect(runTicks({ ...first.next, paused: false }, 60 * 16).cues).toContain('cloak_off');

    const s = combat();
    const direct: readonly (readonly [string, SfxId])[] = [
      ['hack_launch', 'hack_launch'],
      ['hack_latch', 'hack_latch'],
      ['hack_pulse', 'hack_pulse'],
      ['mind_control_on', 'mind_control'],
      ['teleport_send', 'teleport'],
      ['teleport_recall', 'teleport'],
      ['flagship_surge', 'boss_surge'],
      ['hazard_solar_flare', 'hazard_wave'],
      ['hazard_pulsar', 'hazard_wave'],
    ];
    for (const [kind, id] of direct) {
      expect(deriveSfxCues(s, s, [{ tick: 1, kind, detail: 'player:x' }], []).map((c) => c.id), kind).toEqual([id]);
    }
  });

  it('warns once when the hull turns critical, a hazard charges, or a boss surge builds', () => {
    const s = combat();
    const at = (hull: number): SimState => ({ ...s, player: { ...s.player, hull } });
    const cues = (a: SimState, b: SimState): SfxId[] => deriveSfxCues(a, b, [], []).map((c) => c.id);
    expect(cues(at(12), at(9))).toContain('alert_low_hull');
    expect(cues(at(9), at(9))).toEqual([]);
    expect(cues(at(9), at(0)), 'a dead ship needs no warning').not.toContain('alert_low_hull');
    expect(cues(s, { ...s, hazardWarningRatio: 0.1 })).toEqual(['alert_hazard']);
    expect(cues({ ...s, hazardWarningRatio: 0.1 }, { ...s, hazardWarningRatio: 0.2 })).toEqual([]);
    expect(cues(s, { ...s, flagship: { ...s.flagship, surgeWarningRatio: 0.1 } })).toEqual(['alert_boss_surge']);
  });

  it('plays purchase, jump, blue-option, victory and defeat stingers', () => {
    const shop = stepSim(combat(), [{ type: 'debug_jump_store' }], false).state;
    const buyFuel: Wave1Command = { type: 'buy_store_item', item: { kind: 'fuel' } };
    expect(step({ ...shop, scrap: 500 }, [buyFuel]).cues).toEqual(['store_purchase']);
    expect(step({ ...shop, scrap: 0 }, [buyFuel]).cues).toEqual([]);

    const hangar = createInitialSimState(7, 'standard', 'vanguard_a', 'hangar');
    expect(step(hangar, [{ type: 'launch_hangar_ship' }]).cues).toContain('jump_spool');

    const blue = step(combat(), [{ type: 'debug_open_blue_event' }]);
    expect(blue.next.activeEvent!.choices.some((c) => c.isBlue && c.eligible)).toBe(true);
    expect(blue.cues).toEqual(['blue_option']);

    expect(step(combat(), [{ type: 'debug_instant_victory' }]).cues).toContain('victory_fanfare');
    const s = combat();
    expect(deriveSfxCues(s, { ...s, mode: 'defeat' }, [], []).map((c) => c.id)).toContain('defeat_sting');
  });

  it('does not emit phantom damage cues when a run restarts or the ship is swapped', () => {
    const base = combat();
    const worn = { ...base, tick: 900, player: { ...base.player, hull: 12, shieldBubbles: 1 } };
    const swapped = step(worn, [{ type: 'debug_switch_ship', shipId: 'fang_a' }]).cues;
    const restarted = step(worn, [{ type: 'restart_run' }]).cues;
    for (const id of ['hull_hit', 'alert_low_hull', 'shield_down'] as const) {
      expect(swapped).not.toContain(id);
      expect(restarted).not.toContain(id);
    }
  });
});

describe('Director — stereo placement', () => {
  it('places a Flagship surge and an incoming boarding pod on the correct ship', () => {
    const s = combat();
    const cues = (kind: string, detail: string) => deriveSfxCues(s, s, [{ kind, tick: s.tick, detail } as SimEvent], []);
    expect(cues('flagship_surge', 'phase2:drone_overload:3')).toEqual([{ id: 'boss_surge', side: 'enemy' }]);
    expect(cues('boarding_drone_landed', 'enemy:r2'), 'enemy pod hits the player hull').toEqual([{ id: 'hull_hit', side: 'player' }]);
  });
});

describe('Director — sustained hazard clues', () => {
  it('raises fire crackle, breach hiss, low-O2 and crew-low levels only in live combat space', () => {
    const base = combat();
    expect(deriveHazardLevels(base)).toEqual({ fire: 0, breach: 0, lowO2: 0, crewLow: 0, ducked: false });

    const burning = stepSim(base, [{ type: 'debug', action: { type: 'ignite_room', side: 'player', roomId: 11 } }], false).state;
    expect(deriveHazardLevels(burning).fire).toBeGreaterThan(0);
    expect(deriveHazardLevels({ ...burning, mode: 'sector_map' }).fire).toBe(0);

    const torn = stepSim(base, [{ type: 'debug', action: { type: 'breach_room', side: 'player', roomId: 12 } }], false).state;
    expect(deriveHazardLevels(torn).breach).toBeGreaterThan(0);

    const enemyFire = stepSim(base, [{ type: 'debug', action: { type: 'ignite_room', side: 'enemy', roomId: 0 } }], false).state;
    expect(deriveHazardLevels(enemyFire).fire, 'enemy fires must not mislead the player').toBe(0);

    const withAir = (oxygenPct: number): SimState => ({
      ...base,
      player: { ...base.player, rooms: base.player.rooms.map((r) => ({ ...r, oxygenPct })) },
    });
    expect(deriveHazardLevels(withAir(20)).lowO2).toBeGreaterThan(0);
    expect(deriveHazardLevels(withAir(4)).lowO2).toBeGreaterThan(deriveHazardLevels(withAir(20)).lowO2);

    const frail = {
      ...base,
      player: { ...base.player, crew: base.player.crew.map((c, i) => (i === 0 ? { ...c, hp: 15 } : c)) },
    };
    expect(deriveHazardLevels(frail).crewLow).toBe(1);
    expect(deriveHazardLevels({ ...burning, paused: true }).ducked).toBe(true);
  });

  it('hisses while an opened airlock is venting a room that still holds air', () => {
    const vented = stepSim(combat(), [{ type: 'set_all_doors', open: true, includeAirlocks: true }], false).state;
    expect(deriveHazardLevels(vented).breach).toBeGreaterThan(0);
    const empty = { ...vented, player: { ...vented.player, rooms: vented.player.rooms.map((r) => ({ ...r, oxygenPct: 0 })) } };
    expect(deriveHazardLevels(empty).breach).toBe(0);
  });
});

describe('GameAudio — end-to-end wiring', () => {
  it('turns sim steps into audible voices and follows the sim into battle', () => {
    const { ctx, audio } = makeAudio();
    const hangar = createInitialSimState(7, 'standard', 'vanguard_a', 'hangar');
    audio.unlock();
    audio.onFrame(hangar);
    audio.pump();
    expect(audio.getSnapshot().music!.scene).toBe('explore');

    const cmds: readonly Wave1Command[] = [{ type: 'launch_hangar_ship' }];
    const res = stepSim(hangar, cmds, false);
    expect(res.state.enemy).toBeNull();
    const before = ctx.sources.length;
    audio.onSimStep(hangar, res.state, res.events, cmds);
    expect(ctx.sources.length).toBeGreaterThan(before);
    for (let i = 0; i < 60; i += 1) {
      ctx.currentTime += 0.05;
      audio.onFrame(res.state);
      audio.pump();
    }
    // Peaceful Sector 1 Beacon 0 launchpad remains in calm explore music until first hostile arrives
    expect(audio.getSnapshot().music!.scene).toBe('explore');

    const engageCmds: readonly Wave1Command[] = [{ type: 'debug_jump_next_battle' }];
    const battleRes = stepSim(res.state, engageCmds, false);
    audio.onSimStep(res.state, battleRes.state, battleRes.events, engageCmds);
    for (let i = 0; i < 60; i += 1) {
      ctx.currentTime += 0.05;
      audio.onFrame(battleRes.state);
      audio.pump();
    }
    expect(audio.getSnapshot().music!.scene).toBe('battle');
    expect(audio.getSnapshot().lastError).toBeNull();
  });

  it('F9 debug triggers override the live scene and then return to it', () => {
    const { ctx, audio } = makeAudio();
    const hangar = createInitialSimState(7, 'standard', 'vanguard_a', 'hangar');
    audio.unlock();
    const run = (): void => {
      for (let i = 0; i < 80; i += 1) {
        ctx.currentTime += 0.05;
        audio.onFrame(hangar);
        audio.pump();
      }
    };
    audio.debugCycleScene();
    audio.debugCycleScene();
    run();
    expect(audio.getSnapshot().music!.scene).toBe('battle');
    audio.debugCycleScene();
    run();
    expect(audio.getSnapshot().music!.scene).toBe('explore');

    const before = ctx.sources.length;
    audio.debugPlayNextSfx();
    expect(ctx.sources.length).toBeGreaterThan(before);
    expect(SFX_IDS).toContain(audio.getSnapshot().lastSfx);
  });
});
