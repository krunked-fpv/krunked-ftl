/**
 * IRON VECTOR (`krunked-ftl`) — Tempo-locked multi-stem procedural soundtrack.
 *
 * Idle and Battle are two separate worlds that share no stem: slow dark pads with long silences, against a
 * muted minor-key pulse. One transport runs forever. Scene and boss-phase changes land on the next beat, biome
 * changes on the next bar, and both only ramp stem gains, so nothing ever cuts.
 */

import { createNoiseBuffer } from './buffers';
import { MUSIC_TONE_MUFFLED_HZ, MUSIC_TONE_OPEN_HZ, type AudioGraph } from './graph';
import {
  BATTLE_CHORD_BARS,
  BIOME_SCORES,
  BOSS_PULSE,
  IDLE_PHRASE_BARS,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  midiToHz,
  type BiomeMood,
  type BiomeScore,
  type BossPulse,
} from './score';

export type MusicScene = 'explore' | 'battle';
export type BossPhase = 0 | 1 | 2 | 3;

export interface MusicDirective {
  readonly scene: MusicScene;
  readonly mood: BiomeMood;
  readonly bossPhase: BossPhase;
  /** Tactical pause: low-pass the score without stopping it. */
  readonly muffled: boolean;
}

/** Idle: `pad`, `shimmer`. Battle: `bass`, `percussion`, `tension`, plus `brass` for the Flagship. */
export const STEM_IDS = ['pad', 'shimmer', 'bass', 'percussion', 'tension', 'brass'] as const;
export type StemId = (typeof STEM_IDS)[number];
export type StemLevels = Readonly<Record<StemId, number>>;

export interface MusicSnapshot {
  readonly scene: MusicScene;
  readonly mood: BiomeMood;
  readonly bossPhase: BossPhase;
  readonly muffled: boolean;
  readonly bpm: number;
  readonly stepIndex: number;
  readonly transportOriginSec: number;
  readonly sceneChangeStep: number | null;
  readonly moodChangeStep: number | null;
  /** Audible stem levels, tactical-pause softening included. */
  readonly stemGains: StemLevels;
}

const LOOKAHEAD_SEC = 0.22;
/** Longer gaps than this are skipped on-grid rather than replayed as a burst of late notes. */
const STALL_SEC = 0.3;
const BATTLE_FADE_BEATS = 3;
const EXPLORE_FADE_SEC = 3;
/** Pad swell: breathe in, hang, breathe out. The rest of the phrase is silence. */
const SWELL_MAX_SEC = 6.5;
const SWELL_PHRASE_RATIO = 0.6;
/** Tactical pause softens the rhythm as well as muffling it. */
const PAUSE_TRIM: Readonly<Partial<Record<StemId, number>>> = { percussion: 0.2, bass: 0.6 };
const SILENT = 0.0005;

const SILENCE: StemLevels = { pad: 0, shimmer: 0, bass: 0, percussion: 0, tension: 0, brass: 0 };
const EXPLORE_MIX: StemLevels = { ...SILENCE, pad: 0.9, shimmer: 0.5 };
const BATTLE_MIX: StemLevels = { ...SILENCE, bass: 0.85, percussion: 0.55, tension: 0.6 };
const BATTLE_MOOD_MIX: Readonly<Record<BiomeMood, Partial<StemLevels>>> = {
  civilian: {},
  nebula: { bass: 0.75, percussion: 0.45 },
  hostile: { bass: 0.9, percussion: 0.65 },
  citadel: { bass: 0.9, percussion: 0.65 },
};
const BOSS_MIX: Readonly<Record<1 | 2 | 3, Partial<StemLevels>>> = {
  1: { bass: 0.9, percussion: 0.7, brass: 0.4 },
  2: { bass: 0.95, percussion: 0.85, brass: 0.65 },
  3: { bass: 1, percussion: 1, brass: 0.9 },
};

export function computeStemTargets(scene: MusicScene, mood: BiomeMood, bossPhase: BossPhase): StemLevels {
  if (scene === 'explore') return EXPLORE_MIX;
  return { ...BATTLE_MIX, ...BATTLE_MOOD_MIX[mood], ...(bossPhase > 0 ? BOSS_MIX[bossPhase as 1 | 2 | 3] : {}) };
}

/** Click-free gain ramp that can be redirected mid-fade. */
class StemFader {
  private from = 0;
  private to = 0;
  private t0 = 0;
  private t1 = 0;

  public constructor(private readonly param: AudioParam) {
    param.value = 0;
  }

  public valueAt(t: number): number {
    if (t >= this.t1) return this.to;
    if (t <= this.t0) return this.from;
    return this.from + (this.to - this.from) * ((t - this.t0) / (this.t1 - this.t0));
  }

  public rampTo(target: number, t: number, seconds: number): void {
    if (target === this.to) return;
    const midFade = t > this.t0 && t < this.t1;
    const held = this.valueAt(t);
    this.param.cancelScheduledValues(t);
    // Cancelling drops the in-flight ramp's endpoint; re-ramp to the held value so the slope up to `t` survives.
    if (midFade) this.param.linearRampToValueAtTime(held, t);
    else this.param.setValueAtTime(held, t);
    this.param.linearRampToValueAtTime(target, t + seconds);
    this.from = held;
    this.to = target;
    this.t0 = t;
    this.t1 = t + seconds;
  }

  public isAudibleAt(t: number): boolean {
    return this.to > SILENT || this.valueAt(t) > SILENT;
  }
}

interface Stem {
  /** Voices connect here (pre-fader, through the stem's tone filter). */
  readonly input: AudioNode;
  readonly tone: BiquadFilterNode;
  readonly fader: StemFader;
  /** Post-fader tactical-pause softening. */
  readonly trim: GainNode;
}

interface StemRouting {
  readonly cutoffHz: number;
  readonly q?: number;
  readonly reverb?: number;
  readonly echo?: number;
}

const STEM_ROUTING: Readonly<Record<StemId, StemRouting>> = {
  pad: { cutoffHz: 620, reverb: 0.7 },
  shimmer: { cutoffHz: 1100, reverb: 0.9, echo: 0.3 },
  bass: { cutoffHz: 640, q: 2 },
  percussion: { cutoffHz: 5200, reverb: 0.05 },
  tension: { cutoffHz: 620, reverb: 0.3 },
  brass: { cutoffHz: 760, reverb: 0.25 },
};

export class MusicEngine {
  private readonly stems: Readonly<Record<StemId, Stem>>;
  private readonly noise: AudioBuffer;
  private desired: MusicDirective = { scene: 'explore', mood: 'civilian', bossPhase: 0, muffled: false };
  private scene: MusicScene = 'explore';
  private mood: BiomeMood = 'civilian';
  private bossPhase: BossPhase = 0;
  private muffled = false;
  private started = false;
  private stepIndex = 0;
  private nextStepSec = 0;
  private transportOriginSec = 0;
  private sceneChangeStep: number | null = null;
  private moodChangeStep: number | null = null;
  /** Each scene's phrases count from the beat it was last entered, so its first note never waits for a bar. */
  private readonly phraseOrigin: Record<MusicScene, number> = { explore: 0, battle: 0 };

  public constructor(
    private readonly ctx: BaseAudioContext,
    private readonly graph: AudioGraph,
  ) {
    this.noise = createNoiseBuffer(ctx);
    this.stems = Object.fromEntries(STEM_IDS.map((id) => [id, this.createStem(STEM_ROUTING[id])])) as Record<StemId, Stem>;
  }

  private get score(): BiomeScore {
    return BIOME_SCORES[this.mood];
  }

  private get stepSec(): number {
    return 60 / this.score.bpm / STEPS_PER_BEAT;
  }

  public setDirective(d: MusicDirective): void {
    this.desired = d;
    if (d.muffled !== this.muffled) {
      this.muffled = d.muffled;
      const hz = d.muffled ? MUSIC_TONE_MUFFLED_HZ : MUSIC_TONE_OPEN_HZ;
      this.graph.musicTone.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.12);
      for (const id of STEM_IDS) this.stems[id].trim.gain.setTargetAtTime(this.trimOf(id), this.ctx.currentTime, 0.12);
    }
  }

  public start(): void {
    if (this.started) return;
    this.started = true;
    this.scene = this.desired.scene;
    this.mood = this.desired.mood;
    this.bossPhase = this.desired.bossPhase;
    this.nextStepSec = this.ctx.currentTime + 0.08;
    this.transportOriginSec = this.nextStepSec;
    this.applyMoodTone(this.nextStepSec);
    this.rampStems(this.nextStepSec, 2);

    // Slow analog-style drift on the pad filter
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const depth = this.ctx.createGain();
    depth.gain.value = 120;
    lfo.connect(depth);
    depth.connect(this.stems.pad.tone.frequency);
    lfo.start(this.ctx.currentTime);
  }

  /** Schedules every step that falls inside the lookahead window; call from a coarse timer. */
  public pump(): void {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    if (now - this.nextStepSec > STALL_SEC) {
      const missed = Math.ceil((now - this.nextStepSec) / this.stepSec);
      this.stepIndex += missed;
      this.nextStepSec += missed * this.stepSec;
    }
    while (this.nextStepSec < now + LOOKAHEAD_SEC) {
      this.applyPendingDirective(this.nextStepSec);
      this.playStep(this.nextStepSec);
      this.nextStepSec += this.stepSec;
      this.stepIndex += 1;
    }
  }

  public getSnapshot(): MusicSnapshot {
    const now = this.ctx.currentTime;
    return {
      scene: this.scene,
      mood: this.mood,
      bossPhase: this.bossPhase,
      muffled: this.muffled,
      bpm: this.score.bpm,
      stepIndex: this.stepIndex,
      transportOriginSec: this.transportOriginSec,
      sceneChangeStep: this.sceneChangeStep,
      moodChangeStep: this.moodChangeStep,
      stemGains: Object.fromEntries(STEM_IDS.map((id) => [id, this.stems[id].fader.valueAt(now) * this.trimOf(id)])) as Record<StemId, number>,
    };
  }

  private createStem(routing: StemRouting): Stem {
    const tone = this.ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = routing.cutoffHz;
    tone.Q.value = routing.q ?? 0.5;
    const fade = this.ctx.createGain();
    tone.connect(fade);
    const out = this.ctx.createGain();
    fade.connect(out);
    out.connect(this.graph.musicInput);
    const send = (dest: AudioNode, amount: number | undefined): void => {
      if (!amount) return;
      const g = this.ctx.createGain();
      g.gain.value = amount;
      out.connect(g);
      g.connect(dest);
    };
    send(this.graph.musicReverb, routing.reverb);
    send(this.graph.musicEcho, routing.echo);
    return { input: tone, tone, fader: new StemFader(fade.gain), trim: out };
  }

  private trimOf(id: StemId): number {
    return this.muffled ? (PAUSE_TRIM[id] ?? 1) : 1;
  }

  private applyPendingDirective(t: number): void {
    if (this.stepIndex % STEPS_PER_BEAT !== 0) return;
    let changed = false;
    if (this.stepIndex % STEPS_PER_BAR === 0 && this.desired.mood !== this.mood) {
      this.mood = this.desired.mood;
      this.moodChangeStep = this.stepIndex;
      this.applyMoodTone(t);
      changed = true;
    }
    if (this.desired.scene !== this.scene || this.desired.bossPhase !== this.bossPhase) {
      if (this.desired.scene !== this.scene) {
        this.sceneChangeStep = this.stepIndex;
        this.phraseOrigin[this.desired.scene] = this.stepIndex;
      }
      this.scene = this.desired.scene;
      this.bossPhase = this.desired.bossPhase;
      changed = true;
    }
    if (changed) {
      this.rampStems(t, this.scene === 'battle' ? BATTLE_FADE_BEATS * STEPS_PER_BEAT * this.stepSec : EXPLORE_FADE_SEC);
    }
  }

  private rampStems(t: number, seconds: number): void {
    const targets = computeStemTargets(this.scene, this.mood, this.bossPhase);
    for (const id of STEM_IDS) this.stems[id].fader.rampTo(targets[id], t, seconds);
  }

  private applyMoodTone(t: number): void {
    this.stems.pad.tone.frequency.setTargetAtTime(this.score.padCutoffHz, t, 0.6);
    // Dotted-8th echo follows the biome tempo
    this.graph.musicEchoDelay.delayTime.setTargetAtTime(Math.min(1.4, this.stepSec * 3), t, 0.2);
  }

  private playStep(t: number): void {
    const audible = (id: StemId): boolean => this.stems[id].fader.isAudibleAt(t);
    if (audible('pad')) this.playIdle(this.stepIndex - this.phraseOrigin.explore, t);
    if (audible('bass')) this.playBattle(this.stepIndex - this.phraseOrigin.battle, t);
  }

  /** One long dark swell, then silence, with a single far-off sonar ping somewhere in the quiet. */
  private playIdle(step: number, t: number): void {
    const phraseSteps = IDLE_PHRASE_BARS * STEPS_PER_BAR;
    const phrase = this.score.idle[Math.floor(step / phraseSteps) % this.score.idle.length]!;
    const at = step % phraseSteps;
    if (at === 0) {
      const swell = Math.min(SWELL_MAX_SEC, SWELL_PHRASE_RATIO * phraseSteps * this.stepSec);
      const attack = swell * 0.42;
      const release = swell * 0.46;
      for (const midi of phrase.pad) {
        const hz = midiToHz(midi);
        this.voice('pad', 'sawtooth', hz, t, swell - release, 0.042, attack, release, -5);
        this.voice('pad', 'sawtooth', hz, t, swell - release, 0.042, attack, release, 5);
        this.voice('pad', 'triangle', hz, t, swell - release, 0.05, attack, release);
      }
    } else if (at === phraseSteps - STEPS_PER_BAR) {
      const hz = midiToHz(phrase.shimmer);
      this.voice('shimmer', 'sine', hz, t, 0.1, 0.16, 0.09, 2.4);
    }
  }

  private playBattle(step: number, t: number): void {
    const boss: BossPulse | null = this.bossPhase > 0 ? BOSS_PULSE[this.bossPhase as 1 | 2 | 3] : null;
    const chordSteps = BATTLE_CHORD_BARS * STEPS_PER_BAR;
    const chord = this.score.battle[Math.floor(step / chordSteps) % this.score.battle.length]!;
    const inBar = step % STEPS_PER_BAR;
    const accent = step % STEPS_PER_BEAT === 0 ? 1 : 0.72;

    const offset = (boss ?? this.score).ostinato[inBar];
    if (offset !== null && offset !== undefined) {
      const hz = midiToHz(chord.root + offset);
      this.voice('bass', 'sawtooth', hz, t, this.stepSec * 0.6, 0.25 * accent, 0.006, 0.06);
      this.voice('bass', 'triangle', hz, t, this.stepSec * 0.6, 0.18 * accent, 0.006, 0.06);
      // Final form: the pulse gains an octave of growl
      if (this.bossPhase === 3) this.voice('bass', 'sawtooth', hz * 2, t, this.stepSec * 0.45, 0.07 * accent, 0.006, 0.05);
    }

    if (step % chordSteps === 0) {
      const hold = this.stepSec * (chordSteps - 4);
      for (const midi of chord.tension) {
        const hz = midiToHz(midi);
        this.voice('tension', 'sawtooth', hz, t, hold, 0.075, 1.1, 0.9, -8);
        this.voice('tension', 'sawtooth', hz, t, hold, 0.075, 1.1, 0.9, 8);
      }
    }

    const { thud, tick } = boss ?? this.score.percussion;
    if (thud[inBar] === 'x') this.thud(t, 0.42 * accent);
    if (tick[inBar] === 'x') this.tick(t, 0.9 * accent);

    if (boss?.brass.includes(inBar)) {
      for (const interval of [0, 7, 12]) {
        const hz = midiToHz(chord.root + interval);
        this.voice('brass', 'sawtooth', hz, t, this.stepSec * 4, 0.1, 0.14, 0.4, -6);
        this.voice('brass', 'sawtooth', hz, t, this.stepSec * 4, 0.1, 0.14, 0.4, 6);
      }
    }
  }

  /** Sustained voice: linear attack, hold, linear release. */
  private voice(
    stem: StemId,
    wave: OscillatorType,
    hz: number,
    t: number,
    hold: number,
    peak: number,
    attack: number,
    release: number,
    detune: number = 0,
  ): void {
    const g = this.ctx.createGain();
    const holdEnd = t + Math.max(attack + 0.005, hold);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, holdEnd);
    g.gain.linearRampToValueAtTime(0, holdEnd + release);
    this.oscillate(stem, wave, hz, t, holdEnd + release + 0.02, g, detune);
  }

  /** Soft sub thud: a fast pitch drop with no click. */
  private thud(t: number, peak: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.2);
    const osc = this.oscillate('percussion', 'sine', 98, t, t + 0.22, g, 0);
    osc.frequency.setValueAtTime(98, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + 0.09);
  }

  private oscillate(stem: StemId, wave: OscillatorType, hz: number, t: number, stopAt: number, g: GainNode, detune: number): OscillatorNode {
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.value = hz;
    osc.detune.value = detune;
    osc.connect(g);
    g.connect(this.stems[stem].input);
    osc.start(t);
    osc.stop(stopAt);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    return osc;
  }

  /** Restrained electronic tick: a few milliseconds of band-passed air. */
  private tick(t: number, peak: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2400;
    f.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.035);
    src.connect(f);
    f.connect(g);
    g.connect(this.stems.percussion.input);
    src.start(t, (this.stepIndex * 0.137) % 1.2);
    src.stop(t + 0.06);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
  }
}
