/**
 * IRON VECTOR (`krunked-ftl`) — Audio facade used by the app shell.
 *
 * Owns the single lazily created `AudioContext` (never before a user gesture), channel volumes, and the F9
 * test overrides. Every entry point is inert until unlocked and can never throw into the frame loop.
 */

import type { AudioTransitionHooks } from '../app/transitions';
import type { SimEvent, SimState, Wave1Command } from '../sim';
import { deriveHazardLevels, deriveMusicDirective, deriveSfxCues } from './director';
import { TransitionFoley, type AudioTransitionDetail, type AudioTransitionHookName } from './foley';
import { createAudioGraph, type AudioGraph } from './graph';
import { MusicEngine, type BossPhase, type MusicDirective, type MusicScene, type MusicSnapshot } from './musicEngine';
import { RoomTone } from './roomTone';
import type { BiomeMood } from './score';
import { SFX_IDS, SfxEngine, type HazardLevels, type SfxId, type SfxPlayOptions } from './sfxEngine';
import {
  channelGain,
  loadAudioSettings,
  saveAudioSettings,
  withLevel,
  withMuteToggled,
  type AudioChannel,
  type AudioLevel,
  type AudioSettings,
  type StorageLike,
} from './settings';

export type { AudioTransitionHookName, AudioTransitionHooks };

export type AudioStatus = 'locked' | 'running' | 'suspended' | 'unavailable';

export interface AudioHudState extends AudioSettings {
  readonly status: AudioStatus;
  /** F9 drawer telemetry, e.g. `RUNNING BATTLE CITADEL P2 SFX:LASER_BURST`. */
  readonly debugLine: string;
  readonly sceneLabel: string;
  readonly moodLabel: string;
  readonly hazardLabel: string;
}

export interface AudioSnapshot {
  readonly status: AudioStatus;
  readonly settings: AudioSettings;
  readonly music: MusicSnapshot | null;
  /** Hull-hum level the ship is settling toward. */
  readonly roomTone: number;
  readonly hazardGains: { readonly fire: number; readonly breach: number };
  readonly lastSfx: SfxId | null;
  readonly sfxPlayed: number;
  readonly lastTransitionHook: AudioTransitionHookName | null;
  readonly transitionHooksFired: readonly AudioTransitionHookName[];
  readonly lastError: string | null;
}

export interface GameAudioOptions {
  readonly createContext: () => AudioContext | null;
  readonly storage: StorageLike | null;
  /** Optional external observers; the built-in foley plays with or without them. */
  readonly transitionHooks?: AudioTransitionHooks;
  /** Starts the music scheduler timer and returns its canceller. Injectable for tests. */
  readonly startTimer?: (tick: () => void, ms: number) => () => void;
}

const PUMP_INTERVAL_MS = 50;

interface MoodOverride {
  readonly label: string;
  readonly mood: BiomeMood;
  readonly bossPhase: BossPhase;
}

const SCENE_OVERRIDES: readonly (MusicScene | null)[] = [null, 'explore', 'battle'];
const MOOD_OVERRIDES: readonly (MoodOverride | null)[] = [
  null,
  { label: 'CIVIL', mood: 'civilian', bossPhase: 0 },
  { label: 'NEBULA', mood: 'nebula', bossPhase: 0 },
  { label: 'HOSTIL', mood: 'hostile', bossPhase: 0 },
  { label: 'CITADL', mood: 'citadel', bossPhase: 0 },
  { label: 'BOSSP1', mood: 'citadel', bossPhase: 1 },
  { label: 'BOSSP2', mood: 'citadel', bossPhase: 2 },
  { label: 'BOSSP3', mood: 'citadel', bossPhase: 3 },
];
const QUIET: HazardLevels = { fire: 0, breach: 0, lowO2: 0, crewLow: 0, ducked: false };
const HAZARD_OVERRIDES: readonly ({ readonly label: string; readonly levels: HazardLevels } | null)[] = [
  null,
  { label: 'FIRE', levels: { ...QUIET, fire: 0.7 } },
  { label: 'BREACH', levels: { ...QUIET, breach: 1 } },
  { label: 'LOW O2', levels: { ...QUIET, lowO2: 0.8 } },
  { label: 'CREW', levels: { ...QUIET, crewLow: 1 } },
];

interface Engines {
  readonly ctx: AudioContext;
  readonly graph: AudioGraph;
  readonly music: MusicEngine;
  readonly sfx: SfxEngine;
  readonly roomTone: RoomTone;
}

export class GameAudio {
  private settings: AudioSettings;
  private engines: Engines | null = null;
  private unavailable = false;
  private hidden = false;
  /** A resume is in flight: cues queue on the frozen clock, so the unlocking click itself is heard. */
  private resuming = false;
  private lastError: string | null = null;
  private lastSfx: SfxId | null = null;
  private sfxPlayed = 0;
  private readonly foley = new TransitionFoley();
  private transitionHooks: AudioTransitionHooks = {};
  private transitionHooksFired: AudioTransitionHookName[] = [];
  private sceneOverrideIdx = 0;
  private moodOverrideIdx = 0;
  private hazardOverrideIdx = 0;
  private nextDebugSfxIdx = 0;

  public constructor(private readonly opts: GameAudioOptions) {
    this.settings = loadAudioSettings(opts.storage);
    if (opts.transitionHooks) {
      this.transitionHooks = { ...opts.transitionHooks };
    }
  }

  /** Registers or replaces external lifecycle observers; they run alongside the built-in foley. */
  public setTransitionHooks(hooks: AudioTransitionHooks): void {
    this.transitionHooks = { ...this.transitionHooks, ...hooks };
  }

  public getTransitionHooks(): Readonly<AudioTransitionHooks> {
    return this.transitionHooks;
  }

  /** Plays a transition's built-in foley, then notifies any observer, without ever throwing into the frame loop. */
  public emitTransition<K extends AudioTransitionHookName>(
    hook: K,
    detail: AudioTransitionDetail<K>,
  ): void {
    this.transitionHooksFired.push(hook);
    if (this.transitionHooksFired.length > 32) {
      this.transitionHooksFired.shift();
    }
    if (this.audible) {
      const cue = this.foley.cueFor(hook, detail, this.engines!.ctx.currentTime);
      if (cue) this.play(cue.id, cue);
    }
    const fn = this.transitionHooks[hook] as ((arg: typeof detail) => void) | undefined;
    if (!fn) return;
    this.guard(() => fn(detail));
  }

  public get graph(): AudioGraph | null {
    return this.engines?.graph ?? null;
  }

  public get status(): AudioStatus {
    if (this.unavailable) return 'unavailable';
    if (!this.engines) return 'locked';
    return this.engines.ctx.state === 'running' ? 'running' : 'suspended';
  }

  /** Call from any trusted pointer/keyboard gesture; cheap and idempotent once running. */
  public unlock(): void {
    if (this.unavailable || this.hidden) return;
    if (!this.engines) this.createEngines();
    this.resume();
  }

  public setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (!this.engines) return;
    if (hidden) this.guard(() => this.settle(this.engines!.ctx.suspend()));
    else this.resume();
  }

  /** Music scheduler heartbeat. */
  public pump(): void {
    if (this.engines) this.guard(() => this.engines!.music.pump());
  }

  public onSimStep(prev: SimState, next: SimState, events: readonly SimEvent[], commands: readonly Wave1Command[]): void {
    if (!this.audible) return;
    this.guard(() => {
      for (const { id, ...opts } of deriveSfxCues(prev, next, events, commands)) this.play(id, opts);
    });
  }

  public onFrame(state: SimState): void {
    if (!this.engines) return;
    this.guard(() => {
      const directive = this.resolveDirective(state);
      this.engines!.music.setDirective(directive);
      this.engines!.roomTone.setScene(directive.scene);
      if (this.status === 'running') {
        this.engines!.sfx.setHazards(HAZARD_OVERRIDES[this.hazardOverrideIdx]?.levels ?? deriveHazardLevels(state));
      }
    });
  }

  public play(id: SfxId, opts?: SfxPlayOptions): void {
    if (!this.audible) return;
    this.guard(() => {
      if (!this.engines!.sfx.play(id, opts)) return;
      this.lastSfx = id;
      this.sfxPlayed += 1;
    });
  }

  public toggleMasterMute(): void {
    this.applySettings({ ...this.settings, masterMuted: !this.settings.masterMuted });
  }

  public toggleMute(channel: AudioChannel): void {
    this.applySettings(withMuteToggled(this.settings, channel));
  }

  public setLevel(channel: AudioChannel, level: AudioLevel): void {
    this.applySettings(withLevel(this.settings, channel, level));
  }

  public debugCycleScene(): void {
    this.sceneOverrideIdx = (this.sceneOverrideIdx + 1) % SCENE_OVERRIDES.length;
  }

  public debugCycleMood(): void {
    this.moodOverrideIdx = (this.moodOverrideIdx + 1) % MOOD_OVERRIDES.length;
  }

  public debugToggleHazards(): void {
    this.hazardOverrideIdx = (this.hazardOverrideIdx + 1) % HAZARD_OVERRIDES.length;
  }

  public debugPlayNextSfx(): void {
    this.play(SFX_IDS[this.nextDebugSfxIdx % SFX_IDS.length]!);
    this.nextDebugSfxIdx += 1;
  }

  public getHudState(): AudioHudState {
    const music = this.engines?.music.getSnapshot();
    const parts: string[] = [this.lastError ? 'ERROR' : this.status.toUpperCase()];
    if (music) {
      parts.push(music.scene.toUpperCase(), music.mood.toUpperCase());
      if (music.bossPhase > 0) parts.push(`P${music.bossPhase}`);
    }
    if (this.lastSfx) parts.push(`SFX:${this.lastSfx.replace(/_/g, '-').toUpperCase()}`);
    return {
      ...this.settings,
      status: this.status,
      debugLine: parts.join(' '),
      sceneLabel: SCENE_OVERRIDES[this.sceneOverrideIdx]?.toUpperCase() ?? 'AUTO',
      moodLabel: MOOD_OVERRIDES[this.moodOverrideIdx]?.label ?? 'AUTO',
      hazardLabel: HAZARD_OVERRIDES[this.hazardOverrideIdx]?.label ?? 'OFF',
    };
  }

  public getSnapshot(): AudioSnapshot {
    return {
      status: this.status,
      settings: this.settings,
      music: this.engines?.music.getSnapshot() ?? null,
      roomTone: this.engines?.roomTone.getLevel() ?? 0,
      hazardGains: this.engines?.sfx.getHazardGains() ?? { fire: 0, breach: 0 },
      lastSfx: this.lastSfx,
      sfxPlayed: this.sfxPlayed,
      lastTransitionHook: this.transitionHooksFired[this.transitionHooksFired.length - 1] ?? null,
      transitionHooksFired: [...this.transitionHooksFired],
      lastError: this.lastError,
    };
  }

  private get audible(): boolean {
    return this.status === 'running' || (this.resuming && !this.hidden);
  }

  private resolveDirective(state: SimState): MusicDirective {
    const live = deriveMusicDirective(state);
    const mood = MOOD_OVERRIDES[this.moodOverrideIdx];
    return {
      ...live,
      scene: SCENE_OVERRIDES[this.sceneOverrideIdx] ?? live.scene,
      ...(mood ? { mood: mood.mood, bossPhase: mood.bossPhase } : {}),
    };
  }

  private createEngines(): void {
    try {
      const ctx = this.opts.createContext();
      if (!ctx) {
        this.unavailable = true;
        return;
      }
      const graph = createAudioGraph(ctx);
      graph.musicVolume.gain.value = channelGain(this.settings, 'music');
      graph.sfxVolume.gain.value = channelGain(this.settings, 'sfx');
      const music = new MusicEngine(ctx, graph);
      music.start();
      this.engines = { ctx, graph, music, sfx: new SfxEngine(ctx, graph), roomTone: new RoomTone(ctx, graph) };
      const startTimer = this.opts.startTimer ?? defaultTimer;
      startTimer(() => this.pump(), PUMP_INTERVAL_MS);
    } catch (err) {
      this.unavailable = true;
      this.lastError = describe(err);
    }
  }

  private resume(): void {
    const ctx = this.engines?.ctx;
    if (!ctx || this.hidden || ctx.state === 'running' || ctx.state === 'closed') return;
    this.guard(() => {
      const pending = ctx.resume();
      this.resuming = true;
      const done = (): void => {
        this.resuming = false;
      };
      void pending?.then(done, done);
    });
  }

  private applySettings(next: AudioSettings): void {
    this.settings = next;
    saveAudioSettings(this.opts.storage, next);
    const e = this.engines;
    if (!e) return;
    this.guard(() => {
      const now = e.ctx.currentTime;
      e.graph.musicVolume.gain.setTargetAtTime(channelGain(next, 'music'), now, 0.03);
      e.graph.sfxVolume.gain.setTargetAtTime(channelGain(next, 'sfx'), now, 0.03);
    });
  }

  /** A refused resume/suspend is normal autoplay policy, not a fault: the next gesture simply retries. */
  private settle(p: Promise<void> | undefined): void {
    p?.catch(() => undefined);
  }

  /** Audio must never break gameplay; failures surface through `lastError` (F9 drawer / debug snapshot). */
  private guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.lastError = describe(err);
    }
  }
}

function defaultTimer(tick: () => void, ms: number): () => void {
  const id = setInterval(tick, ms);
  return () => clearInterval(id);
}

function describe(err: unknown): string {
  return err instanceof Error ? `${err.name}: ${err.message}` : String(err);
}
