import { describe, expect, it, vi } from 'vitest';
import { createInitialSimState, stepSim, type SimEvent, type SimState, type Wave1Command } from '../sim';
import { createRoomToneBuffer } from './buffers';
import { deriveHazardLevels, deriveMusicDirective, deriveSfxCues } from './director';
import { GameAudio, type AudioTransitionHookName, type GameAudioOptions } from './gameAudio';
import { createAudioGraph } from './graph';
import { MockAudioContext, MockAudioNode, MockAudioParam, MockEffectNode, asAudioContext } from './mockAudioContext';
import { MusicEngine, STEM_IDS, computeStemTargets, type MusicDirective } from './musicEngine';
import { BIOME_SCORES, STEPS_PER_BAR, type BiomeMood } from './score';
import { GLOBAL_VOICE_CAP, SFX_IDS, SFX_SPECS, SfxEngine, type SfxId } from './sfxEngine';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  channelGain,
  channelPercent,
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

/** Whether audio from `from` can flow into `to`. */
function reaches(from: MockAudioNode, to: MockAudioNode): boolean {
  return from === to || from.outputs.some((o) => o instanceof MockAudioNode && reaches(o, to));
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

describe('Audio settings — 10% default mix, schema migration & persistence', () => {
  const stored = (raw: object): MemoryStorage => memoryStorage({ [AUDIO_SETTINGS_STORAGE_KEY]: JSON.stringify(raw) });
  /** What every pre-5B build wrote to disk: no schema field, levels on a 0..4 scale, loud music by default. */
  const LEGACY = { musicLevel: 3, sfxLevel: 3, musicMuted: false, sfxMuted: false, masterMuted: false };

  it('starts a fresh player at 10% music tucked behind 60% SFX', () => {
    const s = loadAudioSettings(null);
    expect(channelGain(s, 'music')).toBeCloseTo(0.1, 10);
    expect(channelGain(s, 'sfx')).toBeCloseTo(0.6, 10);
    expect(channelPercent(s, 'music')).toBe(10);
    expect(channelPercent(s, 'sfx')).toBe(60);
  });

  it('steps music through 0 / 10 / 25 / 50 / 75 / 100 percent', () => {
    const percents = ([0, 1, 2, 3, 4, 5] as const).map((musicLevel) => channelPercent({ ...DEFAULT_AUDIO_SETTINGS, musicLevel }, 'music'));
    expect(percents).toEqual([0, 10, 25, 50, 75, 100]);
  });

  it('migrates loud pre-5B music down to 10% and records the new schema', () => {
    for (const musicLevel of [1, 2, 3, 4]) {
      const storage = stored({ ...LEGACY, musicLevel });
      expect(channelPercent(loadAudioSettings(storage), 'music'), `old music level ${musicLevel}`).toBe(10);
      expect(JSON.parse(storage.data.get(AUDIO_SETTINGS_STORAGE_KEY)!)).toMatchObject({ schema: 2, musicLevel: 1 });
    }
  });

  it('never un-silences a player who had music off, and keeps their mutes and SFX loudness', () => {
    expect(channelPercent(loadAudioSettings(stored({ ...LEGACY, musicLevel: 0 })), 'music')).toBe(0);
    expect(loadAudioSettings(stored({ ...LEGACY, musicMuted: true, masterMuted: true }))).toMatchObject({
      musicMuted: true,
      sfxMuted: false,
      masterMuted: true,
    });
    const sfx = [0, 1, 2, 3, 4].map((sfxLevel) => channelPercent(loadAudioSettings(stored({ ...LEGACY, sfxLevel })), 'sfx'));
    expect(sfx).toEqual([0, 20, 40, 60, 100]);
  });

  it('migrates once: a volume chosen after the update survives every later load', () => {
    const storage = stored(LEGACY);
    saveAudioSettings(storage, { ...loadAudioSettings(storage), musicLevel: 4 });
    expect(channelPercent(loadAudioSettings(storage), 'music')).toBe(75);
    expect(channelPercent(loadAudioSettings(storage), 'music')).toBe(75);
  });

  it('round-trips independent channel levels and mutes through storage', () => {
    const storage = memoryStorage();
    saveAudioSettings(storage, { ...DEFAULT_AUDIO_SETTINGS, musicLevel: 2, sfxLevel: 5, musicMuted: true });
    expect(loadAudioSettings(storage)).toEqual({ ...DEFAULT_AUDIO_SETTINGS, musicLevel: 2, sfxLevel: 5, musicMuted: true });
  });

  it('falls back to defaults for corrupt, out-of-range, or throwing storage', () => {
    expect(loadAudioSettings(memoryStorage({ [AUDIO_SETTINGS_STORAGE_KEY]: '{nope' }))).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(loadAudioSettings(memoryStorage({ [AUDIO_SETTINGS_STORAGE_KEY]: 'null' }))).toEqual(DEFAULT_AUDIO_SETTINGS);
    for (const schema of [undefined, 2]) {
      expect(loadAudioSettings(stored({ schema, musicLevel: 99, sfxLevel: 'x', sfxMuted: 1 }))).toEqual(DEFAULT_AUDIO_SETTINGS);
    }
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
    const readOnly: StorageLike = { getItem: () => JSON.stringify(LEGACY), setItem: throwing.setItem };
    expect(channelPercent(loadAudioSettings(readOnly), 'music'), 'a full disk must not block the migration').toBe(10);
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

interface HeardVoice {
  readonly hz: number;
  readonly start: number;
  readonly stop: number;
  /** Cutoff of the stem low-pass the voice plays through. */
  readonly ceilingHz: number;
}

/** Every pitched note the score scheduled (sub-audio LFOs excluded), with the filter it is heard through. */
function heardVoices(ctx: MockAudioContext): readonly HeardVoice[] {
  return ctx.sources
    .filter((s) => s.nodeKind === 'oscillator' && s.frequency.value >= 20)
    .map((s) => {
      let node: MockAudioNode = s;
      while (!(node instanceof MockEffectNode)) node = node.outputs[0] as MockAudioNode;
      return { hz: s.frequency.value, start: s.startedAt!, stop: s.stoppedAt!, ceilingHz: node.frequency.target };
    });
}

function onsets(voices: readonly HeardVoice[]): readonly number[] {
  return [...new Set(voices.map((v) => v.start))].sort((a, b) => a - b);
}

const ALL_MOODS: readonly BiomeMood[] = ['civilian', 'nebula', 'hostile', 'citadel'];

describe('Music engine — Idle: deep-space ASMR ambience', () => {
  it.each(ALL_MOODS)('%s: breathes 4-8s dark pads with real silence between phrases, never a busy tune', (mood) => {
    const { ctx, music } = makeMusic({ ...EXPLORE, mood });
    runMusic(ctx, music, 60);
    const voices = heardVoices(ctx);
    const starts = onsets(voices);
    expect(starts.length).toBeGreaterThanOrEqual(8);
    expect(starts.length, 'at most ~1 event every 4 seconds').toBeLessThanOrEqual(15);

    const pads = onsets(voices.filter((v) => v.stop - v.start >= 4));
    expect(pads.length).toBeGreaterThanOrEqual(4);
    pads.forEach((start, i) => {
      const swell = voices.filter((v) => v.start === start);
      const stop = Math.max(...swell.map((v) => v.stop));
      expect(stop - start).toBeLessThanOrEqual(8);
      for (const v of swell) expect(v.ceilingHz).toBeLessThan(900);
      if (i + 1 < pads.length) expect(pads[i + 1]! - stop, 'silence between phrases').toBeGreaterThan(2.5);
    });

    // Distant shimmer: at most one muted ping every two bars, nothing bright
    const bar = (60 / BIOME_SCORES[mood].bpm) * 4;
    const pings = starts.filter((t) => !pads.includes(t));
    pings.forEach((t, i) => {
      if (i > 0) expect(t - pings[i - 1]!).toBeGreaterThanOrEqual(bar * 2 - 1e-6);
    });
    for (const v of voices) {
      expect(v.hz).toBeLessThan(700);
      expect(v.ceilingHz).toBeLessThanOrEqual(1200);
    }
  });

  it('schedules no percussion while peacefully exploring', () => {
    const { ctx, music } = makeMusic(EXPLORE);
    runMusic(ctx, music, 12);
    expect(ctx.sources.some((s) => s.nodeKind === 'bufferSource')).toBe(false);
  });

  it('voices idle in open fifths and suspensions (no major or minor third above the root)', () => {
    for (const mood of ALL_MOODS) {
      for (const { pad } of BIOME_SCORES[mood].idle) {
        const intervals = pad.map((m) => (m - pad[0]!) % 12);
        expect(intervals, `${mood} ${pad}`).toContain(7);
        expect(intervals, `${mood} ${pad}`).not.toContain(3);
        expect(intervals, `${mood} ${pad}`).not.toContain(4);
      }
    }
  });
});

describe('Music engine — Battle: tactical pulse', () => {
  it.each(ALL_MOODS)('%s: drives a dense low-mid ostinato with percussion and nothing bright', (mood) => {
    const { ctx, music } = makeMusic({ ...BATTLE, mood });
    runMusic(ctx, music, 20);
    const voices = heardVoices(ctx);
    expect(onsets(voices).length / 20, 'note onsets per second').toBeGreaterThan(1.5);
    for (const v of voices) {
      expect(v.hz).toBeLessThan(440);
      if (v.hz > 100) expect(v.ceilingHz).toBeLessThanOrEqual(900);
    }
    expect(ctx.sources.filter((s) => s.nodeKind === 'bufferSource').length).toBeGreaterThan(8);
  });

  it('is grounded in minor: every chord has a minor third and never a major one', () => {
    for (const mood of ALL_MOODS) {
      for (const { root, tension } of BIOME_SCORES[mood].battle) {
        const intervals = tension.map((m) => (m - root + 120) % 12);
        expect(intervals, `${mood} root ${root}`).toContain(3);
        expect(intervals, `${mood} root ${root}`).not.toContain(4);
      }
    }
  });

  it('shares not one audible stem with idle, in any biome or Flagship Phase', () => {
    for (const mood of ALL_MOODS) {
      for (const phase of [0, 1, 2, 3] as const) {
        const idle = computeStemTargets('explore', mood, phase);
        const battle = computeStemTargets('battle', mood, phase);
        for (const id of STEM_IDS) expect(idle[id] > 0 && battle[id] > 0, `${mood} P${phase} ${id}`).toBe(false);
      }
    }
  });

  it('escalates Flagship Phases 1 -> 2 -> 3 in loudness, weight and rhythmic density', () => {
    const weight = ([1, 2, 3] as const).map((p) => {
      const t = computeStemTargets('battle', 'citadel', p);
      return t.brass + t.percussion + t.bass;
    });
    expect(weight[0]!).toBeLessThan(weight[1]!);
    expect(weight[1]!).toBeLessThan(weight[2]!);
    for (const mood of ALL_MOODS) expect(computeStemTargets('battle', mood, 0).brass, 'brass is reserved for the Flagship').toBe(0);

    const density = ([1, 2, 3] as const).map((bossPhase) => {
      const { ctx, music } = makeMusic({ scene: 'battle', mood: 'citadel', bossPhase, muffled: false });
      runMusic(ctx, music, 12);
      for (const v of heardVoices(ctx)) expect(v.hz, `P${bossPhase} stays low`).toBeLessThan(440);
      return ctx.sources.length;
    });
    expect(density[0]!).toBeLessThan(density[1]!);
    expect(density[1]!).toBeLessThan(density[2]!);
  });
});

describe('Music engine — transitions', () => {
  /** Seconds from the engine accepting a scene change until `bass` settles at `target`. */
  function settleSeconds(ctx: MockAudioContext, music: MusicEngine, to: MusicDirective, target: number): number {
    music.setDirective(to);
    let changedAt: number | null = null;
    for (let i = 0; i < 300; i += 1) {
      runMusic(ctx, music, 0.02);
      const snap = music.getSnapshot();
      if (changedAt === null && snap.scene === to.scene) changedAt = ctx.currentTime;
      if (changedAt !== null && Math.abs(snap.stemGains.bass - target) < 1e-6) return ctx.currentTime - changedAt;
    }
    throw new Error('bass never settled');
  }

  it('moves into battle over 2-3 beats on a beat, and releases to calm over ~3 seconds, on one unbroken transport', () => {
    const { ctx, music } = makeMusic(EXPLORE);
    runMusic(ctx, music, 3.3);
    const before = music.getSnapshot();
    expect(before.stemGains.pad).toBeGreaterThan(0.3);
    expect(before.stemGains.bass).toBe(0);
    expect(before.stemGains.percussion).toBe(0);

    const beat = 60 / before.bpm;
    // The fade is scheduled up to one 0.22s lookahead before it is heard
    const inSec = settleSeconds(ctx, music, BATTLE, computeStemTargets('battle', 'civilian', 0).bass);
    expect(inSec).toBeGreaterThanOrEqual(beat * 2);
    expect(inSec).toBeLessThanOrEqual(beat * 3 + 0.3);
    const battle = music.getSnapshot();
    expect(battle.sceneChangeStep! % 4, 'scene swap must land on a beat').toBe(0);
    expect(battle.stemGains.pad).toBe(0);
    expect(battle.stemGains.percussion).toBeGreaterThan(0.2);
    expect(battle.stemGains.tension).toBeGreaterThan(0.2);
    expect(battle.transportOriginSec).toBe(before.transportOriginSec);
    expect(battle.bpm).toBe(before.bpm);

    const outSec = settleSeconds(ctx, music, EXPLORE, 0);
    expect(outSec).toBeGreaterThanOrEqual(2.7);
    expect(outSec).toBeLessThanOrEqual(3.5);
    const after = music.getSnapshot();
    expect(after.sceneChangeStep! % 4).toBe(0);
    expect(after.stepIndex).toBeGreaterThan(battle.stepIndex);
    expect(after.transportOriginSec).toBe(before.transportOriginSec);
  });

  it('brings a calm pad in straight after a fight instead of leaving up to a whole phrase of dead air', () => {
    for (const fightSec of [5, 7.3, 9.1]) {
      const { ctx, music } = makeMusic(BATTLE);
      runMusic(ctx, music, fightSec);
      const over = ctx.currentTime;
      music.setDirective(EXPLORE);
      runMusic(ctx, music, 1.5);
      expect(heardVoices(ctx).some((v) => v.start >= over && v.stop - v.start >= 4), `after ${fightSec}s`).toBe(true);
    }
  });

  it('fades gradually rather than snapping, even when combat flickers mid-fade', () => {
    const { ctx, music } = makeMusic(EXPLORE);
    runMusic(ctx, music, 3);
    let prev = music.getSnapshot().stemGains.bass;
    let biggestJump = 0;
    for (let i = 0; i < 160; i += 1) {
      music.setDirective(Math.floor(i / 25) % 2 === 0 ? BATTLE : EXPLORE);
      runMusic(ctx, music, 0.05);
      const cur = music.getSnapshot().stemGains.bass;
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
  });

  it('sweeps to a ~400 Hz time-freeze and softens the pulse on tactical pause, then opens back up', () => {
    const ctx = new MockAudioContext();
    const graph = createAudioGraph(asAudioContext(ctx));
    const music = new MusicEngine(asAudioContext(ctx), graph);
    music.setDirective(BATTLE);
    music.start();
    runMusic(ctx, music, 4);
    const open = param(graph.musicTone.frequency).target;
    const live = music.getSnapshot();
    expect(open).toBeGreaterThan(3000);

    music.setDirective({ ...BATTLE, muffled: true });
    runMusic(ctx, music, 1);
    const paused = music.getSnapshot();
    expect(param(graph.musicTone.frequency).target).toBeGreaterThanOrEqual(350);
    expect(param(graph.musicTone.frequency).target).toBeLessThanOrEqual(450);
    expect(paused.stemGains.percussion).toBeLessThan(live.stemGains.percussion * 0.4);
    expect(paused.stemGains.bass).toBeLessThan(live.stemGains.bass);
    expect(paused.stemGains.bass, 'the pulse softens, it does not stop').toBeGreaterThan(0);
    expect(paused.scene).toBe('battle');
    expect(paused.stepIndex).toBeGreaterThan(live.stepIndex);

    music.setDirective(BATTLE);
    runMusic(ctx, music, 1);
    expect(param(graph.musicTone.frequency).target).toBe(open);
    expect(music.getSnapshot().stemGains).toEqual(live.stemGains);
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
});

describe('Room tone — the ship is always quietly alive', () => {
  it('hums under idle, recedes under battle, and belongs to the SFX bus so 10% music never buries it', () => {
    const { ctx, audio } = makeAudio();
    audio.unlock();
    const loops = ctx.sources.filter((s) => s.loop);
    expect(loops, 'one continuous hum, started with the first gesture').toHaveLength(1);
    expect(reaches(loops[0]!, audio.graph!.sfxInput as unknown as MockAudioNode)).toBe(true);
    expect(reaches(loops[0]!, audio.graph!.musicInput as unknown as MockAudioNode)).toBe(false);

    audio.onFrame(createInitialSimState(7, 'standard', 'vanguard_a', 'hangar'));
    const idle = audio.getSnapshot().roomTone;
    expect(idle).toBeGreaterThan(0);
    audio.onFrame(combat());
    const battle = audio.getSnapshot().roomTone;
    expect(battle).toBeGreaterThan(0);
    expect(battle).toBeLessThan(idle * 0.7);
    expect(ctx.sources.filter((s) => s.loop), 'retuned, never restarted').toHaveLength(1);
  });

  it('seams its noise loop without a click', () => {
    const buffer = createRoomToneBuffer(asAudioContext(new MockAudioContext()), 2);
    const data = buffer.getChannelData(0);
    let biggestStep = 0;
    for (let i = 1; i < data.length; i += 1) biggestStep = Math.max(biggestStep, Math.abs(data[i]! - data[i - 1]!));
    expect(biggestStep).toBeGreaterThan(0);
    expect(Math.abs(data[0]! - data[data.length - 1]!)).toBeLessThanOrEqual(biggestStep);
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

  it('muffles only a tactical combat pause or mid-fight Ship Refit overlay', () => {
    const s = combat();
    expect(deriveMusicDirective({ ...s, paused: true }).muffled).toBe(true);
    expect(deriveMusicDirective({ ...s, paused: false }).muffled).toBe(false);
    expect(deriveMusicDirective({ ...s, mode: 'hangar', paused: true }).muffled).toBe(false);

    // Backlog #8: opening SHIP [U] during active combat keeps battle music active and low-pass muffled
    const refitMidFight = stepSim({ ...s, paused: false }, [{ type: 'open_ship_upgrade' }], false).state;
    expect(refitMidFight.mode).toBe('ship_upgrade');
    expect(deriveMusicDirective(refitMidFight)).toMatchObject({ scene: 'battle', muffled: true });

    // Boss combat keeps flagship phase and muffled battle score while inspecting SHIP [U]
    const boss = stepSim(s, [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } }], false).state;
    const bossRefit = stepSim(boss, [{ type: 'open_ship_upgrade' }], false).state;
    expect(deriveMusicDirective(bossRefit)).toEqual({ scene: 'battle', mood: 'citadel', bossPhase: 2, muffled: true });

    // Peaceful / post-combat SHIP [U] stays in calm unmuffled explore ambience
    const peacefulRefit = stepSim({ ...s, enemy: null }, [{ type: 'open_ship_upgrade' }], false).state;
    expect(deriveMusicDirective(peacefulRefit)).toMatchObject({ scene: 'explore', bossPhase: 0, muffled: false });

    // MusicEngine snapshot exposes live muffled flag through GameAudio
    const { audio } = makeAudio();
    audio.unlock();
    audio.onFrame(refitMidFight);
    expect(audio.getSnapshot().music?.muffled).toBe(true);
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

  it('leaves jumps and hull breakups to the transition hooks, so neither is ever heard twice', () => {
    const hangar = createInitialSimState(7, 'standard', 'vanguard_a', 'hangar');
    expect(step(hangar, [{ type: 'launch_hangar_ship' }]).cues).toEqual([]);

    const s = combat();
    const there = { ...s, sectorMap: { ...s.sectorMap, currentBeaconId: 'elsewhere' } };
    expect(deriveSfxCues(s, there, [], [])).toEqual([]);

    const wrecked = { ...s, enemy: { ...s.enemy!, hull: 0 }, victoryReward: { reason: 'hull_destroyed' } } as unknown as SimState;
    expect(deriveSfxCues(s, wrecked, [], []).map((c) => c.id)).not.toContain('hull_breakup');
  });

  it('still hears the final Flagship break up, where the run ends before any breakup animation', () => {
    const boss = stepSim(combat(), [{ type: 'debug', action: { type: 'jump_flagship_phase', phase: 3 } }], false).state;
    const ended = stepSim({ ...boss, paused: false, enemy: { ...boss.enemy!, hull: 0 } }, [], true).state;
    expect(ended.mode).toBe('victory');
    expect(ended.victoryReward).toBeNull();
    expect(deriveSfxCues(boss, ended, [], []).map((c) => c.id)).toContain('hull_breakup');
  });

  it('holds the victory resolve until the 1.20s hull breakup has played out', () => {
    const s = combat();
    const won = (reason: string): SimState => ({ ...s, victoryReward: { reason } }) as unknown as SimState;
    expect(deriveSfxCues(s, won('hull_destroyed'), [], [])).toEqual([{ id: 'battle_won', delaySec: 1.2 }]);
    expect(deriveSfxCues(s, won('crew_eliminated'), [], [])).toEqual([{ id: 'battle_won' }]);
  });

  it('plays purchase, blue-option, victory and defeat stingers', () => {
    const shop = stepSim(combat(), [{ type: 'debug_jump_store' }], false).state;
    const buyFuel: Wave1Command = { type: 'buy_store_item', item: { kind: 'fuel' } };
    expect(step({ ...shop, scrap: 500 }, [buyFuel]).cues).toEqual(['store_purchase']);
    expect(step({ ...shop, scrap: 0 }, [buyFuel]).cues).toEqual([]);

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
    audio.onSimStep(hangar, res.state, res.events, cmds);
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

describe('Transition foley — built-in ASMR on all 8 Pass 5A hooks', () => {
  const fire: Readonly<Record<AudioTransitionHookName, (a: GameAudio) => void>> = {
    onJumpSpool: (a) => a.emitTransition('onJumpSpool', { fromBeaconId: 's0_b0', toBeaconId: 's0_b1', sectorIndex: 0 }),
    onJumpWarp: (a) => a.emitTransition('onJumpWarp', { sectorIndex: 0 }),
    onJumpArrive: (a) => a.emitTransition('onJumpArrive', { beaconId: 's0_b1', sectorIndex: 0, hazard: 'none' }),
    onEnemyArrive: (a) => a.emitTransition('onEnemyArrive', { blueprintId: 'x', displayName: 'X', isBoss: false }),
    onHullBreakup: (a) => a.emitTransition('onHullBreakup', { blueprintId: 'x', displayName: 'X', isBoss: false }),
    onUiHover: (a) => a.emitTransition('onUiHover', { targetId: 'wpn:auto' }),
    onModalOpen: (a) => a.emitTransition('onModalOpen', { modalId: 'sector_map' }),
    onTutorialStep: (a) => a.emitTransition('onTutorialStep', { step: 1, title: 'REACTOR POWER' }),
  };
  const HOOKS = Object.keys(fire) as AudioTransitionHookName[];

  function unlocked(): { ctx: MockAudioContext; audio: GameAudio } {
    const made = makeAudio();
    made.audio.unlock();
    made.ctx.currentTime = 10;
    return made;
  }

  /** Sources started by `fn`, as start offsets from now. */
  function startsOf(ctx: MockAudioContext, fn: () => void): readonly number[] {
    const base = ctx.sources.length;
    fn();
    return ctx.sources.slice(base).map((s) => s.startedAt! - ctx.currentTime);
  }

  it.each([
    ['onJumpSpool', 'jump_spool', 0.5],
    ['onJumpWarp', 'jump_warp', 0.5],
    ['onJumpArrive', 'jump_arrive', 0.55],
    ['onEnemyArrive', 'enemy_arrive', 1],
    ['onHullBreakup', 'hull_breakup', 1.2],
    ['onUiHover', 'ui_hover', null],
    ['onModalOpen', 'modal_open', null],
    ['onTutorialStep', 'tutorial_step', null],
  ] as const)('%s plays %s, spanning its animation, with no observer attached', (hook, sfx, animSec) => {
    const { ctx, audio } = unlocked();
    const base = ctx.sources.length;
    fire[hook](audio);
    expect(audio.getSnapshot().lastSfx).toBe(sfx);
    expect(audio.getSnapshot().lastError).toBeNull();
    const voices = ctx.sources.slice(base);
    expect(voices.length).toBeGreaterThan(0);
    expect(Math.min(...voices.map((v) => v.startedAt!))).toBe(10);
    if (animSec !== null) {
      const tail = Math.max(...voices.map((v) => v.stoppedAt!)) - 10;
      expect(tail).toBeGreaterThanOrEqual(animSec);
      expect(tail, 'settles soon after the visuals do').toBeLessThanOrEqual(animSec + 0.5);
    }
  });

  it.each(HOOKS)('%s still reaches an external observer, and a throwing observer cannot silence the foley', (hook) => {
    const { ctx, audio } = unlocked();
    const seen = vi.fn();
    audio.setTransitionHooks({ [hook]: seen });
    fire[hook](audio);
    expect(seen).toHaveBeenCalledTimes(1);

    audio.setTransitionHooks({
      [hook]: () => {
        throw new Error('observer bug');
      },
    });
    ctx.currentTime += 5;
    const base = ctx.sources.length;
    expect(() => fire[hook](audio)).not.toThrow();
    expect(ctx.sources.length).toBeGreaterThan(base);
  });

  it('stays silent but keeps notifying observers before the first gesture', () => {
    const { ctx, audio } = makeAudio();
    const seen = vi.fn();
    audio.setTransitionHooks({ onModalOpen: seen });
    for (const hook of HOOKS) fire[hook](audio);
    expect(ctx.sources).toHaveLength(0);
    expect(audio.getSnapshot().lastSfx).toBeNull();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('throttles a mouse sweep to a few hover ticks, then answers the next deliberate hover', () => {
    const { ctx, audio } = unlocked();
    let ticks = 0;
    for (let i = 0; i < 50; i += 1) {
      if (startsOf(ctx, () => fire.onUiHover(audio)).length > 0) ticks += 1;
      ctx.currentTime += 0.02;
    }
    expect(ticks, 'one second of frantic sweeping').toBeGreaterThanOrEqual(3);
    expect(ticks).toBeLessThanOrEqual(9);
    ctx.currentTime += 0.3;
    expect(startsOf(ctx, () => fire.onUiHover(audio)).length).toBeGreaterThan(0);
  });

  it('waits for the spool before the arrival thrum when the Hangar launch fires both hooks at once', () => {
    const { ctx, audio } = unlocked();
    fire.onJumpSpool(audio);
    expect(Math.min(...startsOf(ctx, () => fire.onJumpArrive(audio)))).toBeCloseTo(0.5, 5);
  });

  it('arrives immediately on a full jump, where the spool is long finished', () => {
    const { ctx, audio } = unlocked();
    fire.onJumpSpool(audio);
    ctx.currentTime += 0.5;
    fire.onJumpWarp(audio);
    ctx.currentTime += 0.75;
    expect(Math.min(...startsOf(ctx, () => fire.onJumpArrive(audio)))).toBeCloseTo(0, 5);
  });

  it('holds the radar lock until the hostile actually slides in when jumping into a fight', () => {
    const { ctx, audio } = unlocked();
    fire.onJumpWarp(audio);
    // The sim spawns the hostile mid-blackout: warp 0.50 + half the 0.25 breath. The slide starts at 1.30.
    ctx.currentTime += 0.625;
    expect(Math.min(...startsOf(ctx, () => fire.onEnemyArrive(audio)))).toBeCloseTo(0.675, 5);
    ctx.currentTime += 60;
    expect(Math.min(...startsOf(ctx, () => fire.onEnemyArrive(audio))), 'no jump in progress').toBeCloseTo(0, 5);
  });

  it('keeps interface cues low and soft', () => {
    for (const id of ['ui_hover', 'modal_open', 'tutorial_step', 'power_up', 'power_down', 'pause_on', 'pause_off'] as const) {
      const { ctx, sfx } = makeSfx();
      sfx.play(id);
      for (const s of ctx.sources.filter((v) => v.nodeKind === 'oscillator')) {
        for (const ev of s.frequency.automation) expect(ev.value, id).toBeLessThanOrEqual(900);
      }
    }
  });
});
