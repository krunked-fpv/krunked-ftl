/**
 * IRON VECTOR (`krunked-ftl`) — Tempo-locked multi-stem procedural soundtrack.
 *
 * One transport runs forever. Scene and boss-phase changes land on the next beat, biome changes on the next
 * bar, and both only ramp stem gains, so combat never restarts or cuts the music.
 */

import { createNoiseBuffer } from './buffers';
import { MUSIC_TONE_MUFFLED_HZ, MUSIC_TONE_OPEN_HZ, type AudioGraph } from './graph';
import {
  BIOME_SCORES,
  BOSS_DRUMS,
  OSTINATO_CONTOUR,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  midiToHz,
  type BarScore,
  type BiomeMood,
  type BiomeScore,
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

export const STEM_IDS = ['pad', 'bell', 'sub', 'bass', 'drums', 'lead', 'pulse'] as const;
export type StemId = (typeof STEM_IDS)[number];
export type StemLevels = Readonly<Record<StemId, number>>;

export interface MusicSnapshot {
  readonly scene: MusicScene;
  readonly mood: BiomeMood;
  readonly bossPhase: BossPhase;
  readonly bpm: number;
  readonly stepIndex: number;
  readonly transportOriginSec: number;
  readonly sceneChangeStep: number | null;
  readonly moodChangeStep: number | null;
  readonly stemGains: StemLevels;
}

const LOOKAHEAD_SEC = 0.22;
/** Longer gaps than this are skipped on-grid rather than replayed as a burst of late notes. */
const STALL_SEC = 0.3;
const BATTLE_FADE_BEATS = 4;
const EXPLORE_FADE_BEATS = 8;
const SILENT = 0.0005;

const EXPLORE_MIX: StemLevels = { pad: 0.9, bell: 0.6, sub: 0.45, bass: 0, drums: 0, lead: 0, pulse: 0 };
const BATTLE_MIX: StemLevels = { pad: 0.55, bell: 0.3, sub: 0.35, bass: 0.8, drums: 0.8, lead: 0.6, pulse: 0 };
const BATTLE_MOOD_MIX: Readonly<Record<BiomeMood, Partial<StemLevels>>> = {
  civilian: {},
  nebula: { bell: 0.5, drums: 0.6, lead: 0.55 },
  hostile: { bell: 0.2, drums: 0.85, bass: 0.9 },
  citadel: { bell: 0.15, pulse: 0.25 },
};
const BOSS_MIX: Readonly<Record<1 | 2 | 3, Partial<StemLevels>>> = {
  1: { pulse: 0.4, drums: 0.8, lead: 0.6 },
  2: { pulse: 0.6, drums: 0.9, lead: 0.7 },
  3: { pulse: 0.8, drums: 1, lead: 0.8 },
};

export function computeStemTargets(scene: MusicScene, mood: BiomeMood, bossPhase: BossPhase): StemLevels {
  if (scene === 'explore') return EXPLORE_MIX;
  return { ...BATTLE_MIX, ...BATTLE_MOOD_MIX[mood], ...(mood === 'citadel' && bossPhase > 0 ? BOSS_MIX[bossPhase as 1 | 2 | 3] : {}) };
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
}

interface StemRouting {
  readonly cutoffHz: number;
  readonly q?: number;
  readonly reverb?: number;
  readonly echo?: number;
}

const STEM_ROUTING: Readonly<Record<StemId, StemRouting>> = {
  pad: { cutoffHz: 1100, q: 0.7, reverb: 0.6 },
  bell: { cutoffHz: 6500, reverb: 0.5, echo: 0.4 },
  sub: { cutoffHz: 220 },
  bass: { cutoffHz: 900, q: 1.6 },
  drums: { cutoffHz: 12000, reverb: 0.06 },
  lead: { cutoffHz: 3400, q: 0.8, reverb: 0.3, echo: 0.24 },
  pulse: { cutoffHz: 2200, q: 1.2, reverb: 0.16 },
};

type VoiceWave = OscillatorType | PeriodicWave;

export class MusicEngine {
  private readonly stems: Readonly<Record<StemId, Stem>>;
  private readonly noise: AudioBuffer;
  /** Rounded, harmonically tapered pulse: chiptune flavor with none of a raw square's fizz. */
  private readonly chipWave: PeriodicWave;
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

  public constructor(
    private readonly ctx: BaseAudioContext,
    private readonly graph: AudioGraph,
  ) {
    this.noise = createNoiseBuffer(ctx);
    this.chipWave = ctx.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.12, 0.26, 0.04, 0.1, 0, 0.03]));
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
    depth.gain.value = 220;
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
      bpm: this.score.bpm,
      stepIndex: this.stepIndex,
      transportOriginSec: this.transportOriginSec,
      sceneChangeStep: this.sceneChangeStep,
      moodChangeStep: this.moodChangeStep,
      stemGains: Object.fromEntries(STEM_IDS.map((id) => [id, this.stems[id].fader.valueAt(now)])) as Record<StemId, number>,
    };
  }

  private createStem(routing: StemRouting): Stem {
    const tone = this.ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = routing.cutoffHz;
    tone.Q.value = routing.q ?? 0.5;
    const out = this.ctx.createGain();
    tone.connect(out);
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
    return { input: tone, tone, fader: new StemFader(out.gain) };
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
      if (this.desired.scene !== this.scene) this.sceneChangeStep = this.stepIndex;
      this.scene = this.desired.scene;
      this.bossPhase = this.desired.bossPhase;
      changed = true;
    }
    if (changed) {
      const beats = this.scene === 'battle' ? BATTLE_FADE_BEATS : EXPLORE_FADE_BEATS;
      this.rampStems(t, beats * STEPS_PER_BEAT * this.stepSec);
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
    const step = this.stepIndex % STEPS_PER_BAR;
    const barIndex = Math.floor(this.stepIndex / STEPS_PER_BAR);
    const bar = this.score.bars[barIndex % this.score.bars.length]!;
    const audible = (id: StemId): boolean => this.stems[id].fader.isAudibleAt(t);

    if (step === 0) {
      if (audible('pad')) this.playPad(bar, t);
      if (audible('sub')) this.voice('sub', 'sine', midiToHz(bar.root), t, this.stepSec * 15, 0.2, 0.12, 0.3);
    }
    if (audible('bell')) this.playBells(bar, barIndex, step, t);
    if (audible('bass')) this.playBass(bar, step, t);
    if (audible('drums')) this.playDrums(barIndex, step, t);
    if (audible('lead')) this.playLead(bar, step, t);
    if (audible('pulse')) this.playPulse(bar, barIndex, step, t);
  }

  private playPad(bar: BarScore, t: number): void {
    const hold = this.stepSec * STEPS_PER_BAR;
    const attack = Math.min(1.1, hold * 0.4);
    for (const midi of bar.pad) {
      const hz = midiToHz(midi);
      this.voice('pad', 'sawtooth', hz, t, hold, 0.044, attack, 1.1, -7);
      this.voice('pad', 'sawtooth', hz, t, hold, 0.044, attack, 1.1, 7);
      this.voice('pad', 'triangle', hz / 2, t, hold, 0.022, attack, 1.1);
    }
  }

  /** Explore: sparse bells quoting the biome theme. Battle: the same stem becomes a soft 8th-note arpeggio. */
  private playBells(bar: BarScore, barIndex: number, step: number, t: number): void {
    const tone = (midi: number, vel: number): void => {
      const hz = midiToHz(midi);
      this.pluck('bell', 'sine', hz, t, 1.9, 0.26 * vel);
      this.pluck('bell', 'sine', hz * 2, t, 1.1, 0.09 * vel);
      this.pluck('bell', 'sine', hz * 3.01, t, 0.5, 0.05 * vel);
    };
    const chord = (i: number): number => bar.pad[i % bar.pad.length]!;

    if (this.scene === 'battle') {
      if (step % 2 === 0) tone(chord(step / 2) + 12, 0.45);
      return;
    }
    const phraseBar = barIndex % 4;
    const oddPass = Math.floor(barIndex / this.score.bars.length) % 2 === 1;
    if (phraseBar === 0) {
      // Theme fragment: the first two melody notes of the bar, so explore and battle share a memory
      const motif = bar.lead.slice(0, 2).find(([s]) => s === step);
      if (motif) tone(motif[1], 0.9);
    } else if (phraseBar === 1 && oddPass) {
      if (step % 2 === 0 && step < 12) tone(chord(step / 2) + 12, 0.4);
    } else if (phraseBar === 2) {
      if (step === 4) tone(chord(oddPass ? 3 : 1) + 12, 0.7);
      if (step === 12) tone(chord(oddPass ? 1 : 3) + 12, 0.6);
    }
  }

  private playBass(bar: BarScore, step: number, t: number): void {
    const offset = this.score.bass[step];
    if (offset === null || offset === undefined) return;
    const hz = midiToHz(bar.root + offset);
    const accent = step % 4 === 0 ? 1 : 0.8;
    this.voice('bass', 'sawtooth', hz, t, this.stepSec * 0.85, 0.15 * accent, 0.006, 0.07);
    this.voice('bass', 'triangle', hz, t, this.stepSec * 0.85, 0.17 * accent, 0.006, 0.07);
  }

  private playLead(bar: BarScore, step: number, t: number): void {
    for (const [s, midi, len] of bar.lead) {
      if (s !== step) continue;
      const hz = midiToHz(midi);
      const hold = this.stepSec * (len - 0.4);
      switch (this.score.leadVoice) {
        case 'glass':
          this.voice('lead', 'sine', hz, t, hold, 0.22, 0.09, 0.4);
          this.voice('lead', 'triangle', hz, t, hold, 0.1, 0.12, 0.4, 5);
          break;
        case 'chip':
          this.voice('lead', this.chipWave, hz, t, hold, 0.17, 0.014, 0.16);
          this.voice('lead', 'triangle', hz, t, hold, 0.11, 0.02, 0.16, 6);
          break;
        case 'brass':
          this.voice('lead', 'sawtooth', hz, t, hold, 0.11, 0.035, 0.14, -6);
          this.voice('lead', 'sawtooth', hz, t, hold, 0.11, 0.035, 0.14, 6);
          this.voice('lead', 'triangle', hz, t, hold, 0.08, 0.03, 0.14);
          break;
      }
      // Final form: the theme gains a low octave of brass underneath
      if (this.bossPhase === 3) this.voice('lead', 'sawtooth', hz / 2, t, hold, 0.11, 0.03, 0.14);
    }
  }

  /** Citadel ostinato: 8ths, then 16ths in Phase 2, then 16ths with octave leaps and brass stabs in Phase 3. */
  private playPulse(bar: BarScore, barIndex: number, step: number, t: number): void {
    const sixteenths = this.bossPhase >= 2;
    if (sixteenths || step % 2 === 0) {
      const contour = OSTINATO_CONTOUR[(sixteenths ? step : step / 2) % OSTINATO_CONTOUR.length]!;
      const leap = this.bossPhase === 3 && step % 4 === 2 ? 12 : 0;
      const hz = midiToHz(bar.pad[contour % bar.pad.length]! + leap);
      this.voice('pulse', 'sawtooth', hz, t, this.stepSec * 0.55, step % 4 === 0 ? 0.13 : 0.09, 0.006, 0.06, -5);
      this.voice('pulse', 'triangle', hz, t, this.stepSec * 0.55, 0.09, 0.006, 0.06, 5);
    }
    if (this.bossPhase === 3 && barIndex % 2 === 0 && (step === 0 || step === 6)) {
      for (const interval of [12, 19, 24]) {
        this.voice('pulse', 'sawtooth', midiToHz(bar.root + interval), t, 0.22, 0.1, 0.02, 0.2);
      }
    }
  }

  private playDrums(barIndex: number, step: number, t: number): void {
    const boss = this.mood === 'citadel' && this.bossPhase > 0 ? (this.bossPhase as 1 | 2 | 3) : null;
    const p = boss ? BOSS_DRUMS[boss] : this.score.drums;
    const accent = step % 4 === 0 ? 1 : 0.65;
    if (p.kick[step] === 'x') {
      this.pluck('drums', 'sine', 138, t, 0.24, 0.5 * (step % 4 === 0 ? 1 : 0.8), 44);
      this.noiseHit(t, 0.012, 0.12, 'lowpass', 2400);
    }
    if (p.snare[step] === 'x') {
      const vel = step % 8 === 4 ? 1 : 0.5;
      this.noiseHit(t, 0.17, 0.55 * vel, 'bandpass', 1900, 0.6);
      this.pluck('drums', 'triangle', 205, t, 0.11, 0.24 * vel, 150);
    }
    if (p.hat[step] === 'x') {
      this.noiseHit(t, step % 4 === 2 ? 0.065 : 0.035, 0.26 * accent, 'highpass', 6200);
    }
    if (boss && boss >= 2) {
      if (step === 0 && barIndex % 4 === 0) this.noiseHit(t, 1.3, 0.2, 'highpass', 3600);
      // Tom fill turning the corner of each four-bar phrase
      if (barIndex % 4 === 3 && step >= 12) this.pluck('drums', 'sine', 220 - (step - 12) * 34, t, 0.24, 0.4, 70);
    }
  }

  /** Sustained voice: linear attack, hold, linear release. */
  private voice(
    stem: StemId,
    wave: VoiceWave,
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

  /** Struck voice: instant attack, exponential decay, optional pitch drop. */
  private pluck(stem: StemId, wave: VoiceWave, hz: number, t: number, decay: number, peak: number, dropToHz?: number): void {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
    const osc = this.oscillate(stem, wave, hz, t, t + decay + 0.02, g, 0);
    if (dropToHz !== undefined) {
      osc.frequency.setValueAtTime(hz, t);
      osc.frequency.exponentialRampToValueAtTime(dropToHz, t + decay * 0.45);
    }
  }

  private oscillate(stem: StemId, wave: VoiceWave, hz: number, t: number, stopAt: number, g: GainNode, detune: number): OscillatorNode {
    const osc = this.ctx.createOscillator();
    if (typeof wave === 'string') osc.type = wave as OscillatorType; // PeriodicWave is structurally empty, so narrowing alone widens to string
    else osc.setPeriodicWave(wave);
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

  private noiseHit(t: number, decay: number, peak: number, type: BiquadFilterType, hz: number, q: number = 0.5): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + Math.max(0.01, decay));
    src.connect(f);
    f.connect(g);
    g.connect(this.stems.drums.input);
    src.start(t, (this.stepIndex * 0.137) % 1.2);
    src.stop(t + decay + 0.03);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
  }
}
