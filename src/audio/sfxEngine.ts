/**
 * IRON VECTOR (`krunked-ftl`) — Procedural weapon, tactical, foley & hazard SFX with polyphony caps and dedup.
 */

import { createCrackleBuffer, createNoiseBuffer } from './buffers';
import type { AudioGraph } from './graph';

export const SFX_IDS = [
  // Weapon signatures
  'laser_burst',
  'laser_heavy',
  'ion_zap',
  'missile_launch',
  'flak_scatter',
  'beam_sweep',
  'bomb_warp',
  'bomb_detonate',
  'asb_cannon',
  'asteroid_rumble',
  // Impacts
  'shield_absorb',
  'shield_down',
  'hull_hit',
  'miss_whoosh',
  // Transition & interface foley
  'jump_spool',
  'jump_warp',
  'jump_arrive',
  'enemy_arrive',
  'hull_breakup',
  'ui_hover',
  'modal_open',
  'tutorial_step',
  // Systems
  'cloak_on',
  'cloak_off',
  'teleport',
  'hack_launch',
  'hack_latch',
  'hack_pulse',
  'mind_control',
  'power_up',
  'power_down',
  'pause_on',
  'pause_off',
  'store_purchase',
  'blue_option',
  // Stingers
  'battle_won',
  'victory_fanfare',
  'defeat_sting',
  // Hazard alerts
  'alert_missile',
  'alert_low_hull',
  'alert_hazard',
  'alert_boss_surge',
  'boss_surge',
  'hazard_wave',
  'low_o2',
  'crew_low',
] as const;

export type SfxId = (typeof SFX_IDS)[number];

export interface SfxPlayOptions {
  /** Which ship it belongs to: pans left (player) / right (enemy); hostile weapons also sit lower in pitch. */
  readonly side?: 'player' | 'enemy';
  /** `0..1` strength. */
  readonly intensity?: number;
  readonly semitones?: number;
  /** Schedules the sound this far ahead, to land on an animation beat. */
  readonly delaySec?: number;
}

export interface SfxSpec {
  readonly maxVoices: number;
  readonly dedupMs: number;
  /** Audible length, used for polyphony accounting. */
  readonly durSec: number;
  readonly gain: number;
  /** Critical alerts may use the reserved headroom above `GLOBAL_VOICE_CAP`. */
  readonly critical: boolean;
}

export interface HazardLevels {
  readonly fire: number;
  readonly breach: number;
  readonly lowO2: number;
  readonly crewLow: number;
  /** Tactical pause / frozen sim: soften loops, hold the beeps. */
  readonly ducked: boolean;
}

export const GLOBAL_VOICE_CAP = 18;
const CRITICAL_VOICE_HEADROOM = 6;

const spec = (durSec: number, gain: number, maxVoices: number = 2, critical: boolean = false, dedupMs: number = 30): SfxSpec => ({
  durSec,
  gain,
  maxVoices,
  critical,
  dedupMs,
});

export const SFX_SPECS: Readonly<Record<SfxId, SfxSpec>> = {
  laser_burst: spec(0.16, 0.5, 5),
  laser_heavy: spec(0.36, 0.6, 3),
  ion_zap: spec(0.45, 0.65, 3),
  missile_launch: spec(0.75, 0.55, 3),
  flak_scatter: spec(0.34, 0.5, 3, false, 40),
  beam_sweep: spec(0.82, 0.5, 2),
  bomb_warp: spec(0.34, 0.5, 2),
  bomb_detonate: spec(0.65, 0.6, 2),
  asb_cannon: spec(1, 0.7, 1),
  asteroid_rumble: spec(0.7, 0.45, 2, false, 40),
  shield_absorb: spec(0.34, 0.42, 4),
  shield_down: spec(0.62, 0.5, 2),
  hull_hit: spec(0.4, 0.65, 4, false, 35),
  miss_whoosh: spec(0.3, 0.6, 3),
  jump_spool: spec(0.6, 0.3, 1),
  jump_warp: spec(0.7, 0.5, 1),
  jump_arrive: spec(0.95, 0.36, 1),
  enemy_arrive: spec(1.35, 0.42, 1),
  hull_breakup: spec(1.6, 0.56, 1),
  ui_hover: spec(0.05, 0.4, 2),
  modal_open: spec(0.3, 0.4, 2),
  tutorial_step: spec(1.2, 0.26, 1),
  cloak_on: spec(0.95, 0.4, 1),
  cloak_off: spec(0.7, 0.38, 1),
  teleport: spec(0.75, 0.42, 2),
  hack_launch: spec(0.4, 0.65, 2),
  hack_latch: spec(0.4, 0.45, 2),
  hack_pulse: spec(0.75, 0.4, 2),
  mind_control: spec(1.3, 0.38, 2),
  power_up: spec(0.09, 0.55, 4, false, 25),
  power_down: spec(0.11, 0.55, 4, false, 25),
  pause_on: spec(0.5, 0.45, 1),
  pause_off: spec(0.35, 0.4, 1),
  store_purchase: spec(0.5, 0.4, 2),
  blue_option: spec(1.1, 0.28, 1),
  battle_won: spec(2, 0.3, 1, false, 40),
  victory_fanfare: spec(3.6, 0.55, 1, false, 40),
  defeat_sting: spec(2.4, 0.55, 1, false, 40),
  alert_missile: spec(0.3, 0.5, 1, true, 40),
  alert_low_hull: spec(0.75, 0.5, 1, true, 40),
  alert_hazard: spec(0.6, 0.48, 1, true, 40),
  alert_boss_surge: spec(1.1, 0.5, 1, true, 40),
  boss_surge: spec(1, 0.6, 1, true, 40),
  hazard_wave: spec(1.2, 0.55, 1, false, 40),
  low_o2: spec(0.5, 0.6, 1, true, 40),
  crew_low: spec(0.26, 0.4, 1, true, 40),
};

const HAZARD_LOOP_GAIN = { fire: 0.75, breach: 0.16 } as const;
const HAZARD_DUCK = 0.3;
const CREW_BEEP_INTERVAL_SEC = 3;

type HazardLoopId = keyof typeof HAZARD_LOOP_GAIN;

interface HazardLoop {
  readonly gain: GainNode;
  target: number;
}

interface ToneOptions {
  /** One or more frequencies, swept exponentially and evenly across `dur`. */
  readonly hz: readonly number[];
  readonly dur: number;
  readonly peak: number;
  readonly wave?: OscillatorType;
  readonly at?: number;
  readonly attack?: number;
  /** Optional low-pass ceiling. */
  readonly lowpass?: number;
  readonly vibratoHz?: number;
  readonly vibratoDepth?: number;
  readonly sustain?: boolean;
}

interface NoiseOptions {
  readonly filter: BiquadFilterType;
  readonly hz: readonly number[];
  readonly dur: number;
  readonly peak: number;
  readonly at?: number;
  readonly attack?: number;
  readonly q?: number;
}

/** Small recipe toolkit bound to one SFX instance (its output bus, start time and pitch). */
class VoiceKit {
  public constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly noiseBuffer: AudioBuffer,
    private readonly t0: number,
    private readonly pitch: number,
    public readonly intensity: number,
  ) {}

  public tone(o: ToneOptions): void {
    const t = this.t0 + (o.at ?? 0);
    const end = t + o.dur;
    const osc = this.ctx.createOscillator();
    osc.type = o.wave ?? 'sine';
    this.sweep(osc.frequency, o.hz.map((h) => h * this.pitch), t, o.dur);
    const g = this.envelope(t, o.dur, o.peak, o.attack ?? 0.004, o.sustain ?? false);
    const nodes: AudioNode[] = [osc, g];
    if (o.lowpass !== undefined) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      osc.connect(f);
      f.connect(g);
      nodes.push(f);
    } else {
      osc.connect(g);
    }
    if (o.vibratoHz !== undefined) {
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = o.vibratoHz;
      const depth = this.ctx.createGain();
      depth.gain.value = o.vibratoDepth ?? 10;
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(t);
      lfo.stop(end + 0.03);
      nodes.push(lfo, depth);
    }
    this.run(osc, t, end, nodes);
  }

  public noise(o: NoiseOptions): void {
    const t = this.t0 + (o.at ?? 0);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = false;
    const f = this.ctx.createBiquadFilter();
    f.type = o.filter;
    f.Q.value = o.q ?? 0.8;
    this.sweep(f.frequency, o.hz, t, o.dur);
    const g = this.envelope(t, o.dur, o.peak, o.attack ?? 0.003, false);
    src.connect(f);
    f.connect(g);
    this.run(src, t, t + o.dur, [src, f, g]);
  }

  private envelope(t: number, dur: number, peak: number, attack: number, sustain: boolean): GainNode {
    const g = this.ctx.createGain();
    const a = Math.min(attack, dur * 0.8);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (sustain) g.gain.setValueAtTime(peak, t + Math.max(a, dur * 0.7));
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    g.connect(this.out);
    return g;
  }

  private sweep(param: AudioParam, points: readonly number[], t: number, dur: number): void {
    param.setValueAtTime(points[0]!, t);
    for (let i = 1; i < points.length; i += 1) {
      param.exponentialRampToValueAtTime(points[i]!, t + (dur * i) / (points.length - 1));
    }
  }

  private run(src: OscillatorNode | AudioBufferSourceNode, t: number, end: number, nodes: readonly AudioNode[]): void {
    src.start(t);
    src.stop(end + 0.03);
    src.onended = () => {
      for (const n of nodes) n.disconnect();
    };
  }
}

type Recipe = (v: VoiceKit) => void;

/** Rounded horn used by fanfares: low-passed saw plus triangle body. */
function horn(v: VoiceKit, hz: number, at: number, dur: number, peak: number): void {
  v.tone({ wave: 'sawtooth', hz: [hz], at, dur, peak: peak * 0.55, attack: 0.03, lowpass: 1700, sustain: true });
  v.tone({ wave: 'triangle', hz: [hz * 1.004], at, dur, peak, attack: 0.03, sustain: true });
}

const RECIPES: Readonly<Record<SfxId, Recipe>> = {
  // ---- Weapon signatures -------------------------------------------------------------------------------
  laser_burst: (v) => {
    v.tone({ wave: 'triangle', hz: [1650, 620, 380], dur: 0.14, peak: 0.5 });
    v.tone({ wave: 'sawtooth', hz: [1650, 520], dur: 0.08, peak: 0.12, lowpass: 2800 });
    v.noise({ filter: 'bandpass', hz: [4200], q: 1.2, dur: 0.02, peak: 0.16 });
  },
  laser_heavy: (v) => {
    v.tone({ hz: [190, 52], dur: 0.34, peak: 0.85 });
    v.tone({ wave: 'sawtooth', hz: [460, 92], dur: 0.26, peak: 0.36, lowpass: 950 });
    v.tone({ wave: 'triangle', hz: [900, 240], dur: 0.12, peak: 0.26 });
    v.noise({ filter: 'lowpass', hz: [1800, 260], dur: 0.16, peak: 0.4 });
  },
  ion_zap: (v) => {
    v.tone({ wave: 'sawtooth', hz: [210, 340, 170], dur: 0.36, peak: 0.24, lowpass: 1500, vibratoHz: 31, vibratoDepth: 90 });
    [0, 0.06, 0.11, 0.18, 0.24].forEach((at, i) => {
      v.tone({ hz: [420 + i * 130, 940 + i * 150], at, dur: 0.075, peak: 0.3 });
    });
    v.noise({ filter: 'bandpass', hz: [900, 3200, 1100], q: 7, dur: 0.4, peak: 0.4 });
  },
  missile_launch: (v) => {
    v.tone({ hz: [125, 46], dur: 0.26, peak: 0.75 });
    v.noise({ filter: 'bandpass', hz: [380, 2100, 1300, 700], q: 1.1, dur: 0.72, peak: 0.75, attack: 0.07 });
  },
  flak_scatter: (v) => {
    v.tone({ hz: [165, 58], dur: 0.16, peak: 0.6 });
    const shards: readonly (readonly [number, number])[] = [[0, 2300], [0.028, 3400], [0.061, 1750], [0.085, 4100], [0.13, 2800], [0.176, 1400]];
    for (const [at, hz] of shards) {
      v.noise({ filter: 'bandpass', hz: [hz, hz * 0.7], q: 5, at, dur: 0.075, peak: 0.85 });
      v.tone({ wave: 'triangle', hz: [hz * 0.41], at, dur: 0.05, peak: 0.12 });
    }
  },
  beam_sweep: (v) => {
    v.tone({ wave: 'sawtooth', hz: [148, 176], dur: 0.8, peak: 0.28, attack: 0.07, lowpass: 900, sustain: true });
    v.tone({ wave: 'sawtooth', hz: [149.6, 178], dur: 0.8, peak: 0.28, attack: 0.07, lowpass: 900, sustain: true });
    v.tone({ hz: [592, 704], dur: 0.8, peak: 0.14, attack: 0.07, vibratoHz: 17, vibratoDepth: 14, sustain: true });
    v.noise({ filter: 'bandpass', hz: [3600, 5200], q: 1.4, dur: 0.78, peak: 0.2, attack: 0.09 });
  },
  bomb_warp: (v) => {
    v.tone({ hz: [240, 2500], dur: 0.2, peak: 0.36, attack: 0.1 });
    v.tone({ wave: 'triangle', hz: [2400, 180], at: 0.19, dur: 0.11, peak: 0.45 });
    v.noise({ filter: 'highpass', hz: [2600], at: 0.19, dur: 0.06, peak: 0.4 });
  },
  bomb_detonate: (v) => {
    v.tone({ hz: [135, 34], dur: 0.6, peak: 0.95 });
    v.noise({ filter: 'lowpass', hz: [2600, 180], dur: 0.55, peak: 0.75 });
  },
  asb_cannon: (v) => {
    v.tone({ hz: [110, 28], dur: 0.95, peak: 1 });
    v.tone({ wave: 'sawtooth', hz: [320, 60], dur: 0.4, peak: 0.3, lowpass: 700 });
    v.noise({ filter: 'lowpass', hz: [1500, 110], dur: 0.85, peak: 0.7 });
  },
  asteroid_rumble: (v) => {
    v.noise({ filter: 'lowpass', hz: [160, 420, 190], dur: 0.68, peak: 0.95, attack: 0.16 });
    v.tone({ hz: [62, 44], dur: 0.6, peak: 0.4, attack: 0.1 });
  },

  // ---- Impacts -----------------------------------------------------------------------------------------
  shield_absorb: (v) => {
    v.tone({ hz: [1180, 1040], dur: 0.32, peak: 0.5 });
    v.tone({ hz: [1770, 1600], dur: 0.2, peak: 0.24 });
    v.tone({ wave: 'triangle', hz: [392, 350], dur: 0.16, peak: 0.36 });
  },
  shield_down: (v) => {
    v.tone({ wave: 'sawtooth', hz: [760, 420, 74], dur: 0.58, peak: 0.4, lowpass: 1300 });
    v.tone({ wave: 'triangle', hz: [1140, 560, 98], dur: 0.58, peak: 0.45 });
  },
  hull_hit: (v) => {
    v.tone({ hz: [120, 38], dur: 0.36, peak: 0.9 });
    v.noise({ filter: 'lowpass', hz: [1900, 220], dur: 0.3, peak: 0.8 * v.intensity });
    v.noise({ filter: 'bandpass', hz: [880, 520], q: 3.5, at: 0.02, dur: 0.14, peak: 0.6 });
  },
  miss_whoosh: (v) => {
    v.noise({ filter: 'bandpass', hz: [700, 2300, 520], q: 1.3, dur: 0.29, peak: 0.9, attack: 0.1 });
  },
  // ---- Transition & interface foley ---------------------------------------------------------------------
  // Everything here is low-passed velvet: slow attacks, no bare noise above ~1.2 kHz, nothing that startles.
  jump_spool: (v) => {
    // Deep turbine winding up, with a faint harmonic charge opening above it
    v.tone({ wave: 'triangle', hz: [55, 82, 123], dur: 0.56, peak: 0.6, attack: 0.28, lowpass: 600, sustain: true });
    v.tone({ wave: 'sawtooth', hz: [55.3, 82.6, 124], dur: 0.56, peak: 0.2, attack: 0.3, lowpass: 420, sustain: true });
    v.tone({ hz: [165, 247], dur: 0.56, peak: 0.14, attack: 0.36, sustain: true });
    v.tone({ hz: [220, 330], dur: 0.56, peak: 0.08, attack: 0.42, sustain: true });
  },
  jump_warp: (v) => {
    // Velvet wind rushing past over a falling Doppler glide
    v.noise({ filter: 'lowpass', hz: [260, 1100, 300], dur: 0.66, peak: 0.5, attack: 0.22, q: 0.6 });
    v.noise({ filter: 'bandpass', hz: [360, 820, 240], dur: 0.62, peak: 0.28, attack: 0.2, q: 0.9 });
    v.tone({ hz: [132, 58], dur: 0.64, peak: 0.5, attack: 0.1 });
  },
  jump_arrive: (v) => {
    // Engines spooling down into the ship's own hum
    v.tone({ hz: [104, 52], dur: 0.9, peak: 0.6, attack: 0.12 });
    v.tone({ wave: 'triangle', hz: [156, 78], dur: 0.7, peak: 0.2, attack: 0.12, lowpass: 400 });
    v.noise({ filter: 'lowpass', hz: [420, 110], dur: 0.8, peak: 0.35, attack: 0.14, q: 0.5 });
  },
  enemy_arrive: (v) => {
    // Two distant radar returns across the slide-in...
    v.tone({ hz: [311], dur: 0.3, peak: 0.26, attack: 0.04, lowpass: 900 });
    v.tone({ hz: [311, 294], at: 0.33, dur: 0.34, peak: 0.26, attack: 0.04, lowpass: 900 });
    // ...then their shields hum up, over the 0.35s sweep that follows it
    v.tone({ wave: 'triangle', hz: [98, 147], at: 0.6, dur: 0.72, peak: 0.45, attack: 0.36, lowpass: 520 });
    v.tone({ hz: [196, 294], at: 0.62, dur: 0.7, peak: 0.16, attack: 0.38, vibratoHz: 5, vibratoDepth: 3 });
  },
  hull_breakup: (v) => {
    // Heard through your own hull: all low end, no bang
    v.tone({ hz: [74, 28], dur: 1.45, peak: 0.85, attack: 0.05 });
    v.noise({ filter: 'lowpass', hz: [340, 160, 65], dur: 1.5, peak: 1, attack: 0.06, q: 0.5 });
    const debris: readonly (readonly [number, number, number])[] = [[0.2, 1900, 0.3], [0.46, 2600, 0.2], [0.63, 1500, 0.28], [0.91, 2200, 0.18], [1.14, 1700, 0.14]];
    for (const [at, hz, peak] of debris) {
      v.noise({ filter: 'bandpass', hz: [hz, hz * 0.8], q: 7, at, dur: 0.06, peak });
      v.tone({ wave: 'triangle', hz: [hz * 0.34], at, dur: 0.09, peak: peak * 0.12 });
    }
  },
  ui_hover: (v) => {
    // A felt-damped relay, a few milliseconds long
    v.tone({ hz: [250, 190], dur: 0.04, peak: 0.4 });
    v.noise({ filter: 'bandpass', hz: [950], q: 2, dur: 0.014, peak: 0.4 });
  },
  modal_open: (v) => {
    // Pneumatic panel easing open onto a soft stop
    v.noise({ filter: 'lowpass', hz: [280, 760, 220], dur: 0.24, peak: 0.4, attack: 0.09, q: 0.6 });
    v.tone({ hz: [118, 76], at: 0.12, dur: 0.16, peak: 0.45, attack: 0.02 });
  },
  tutorial_step: (v) => {
    // One calm open fifth
    v.tone({ hz: [294], dur: 1, peak: 0.36, attack: 0.04, lowpass: 900 });
    v.tone({ hz: [440], at: 0.11, dur: 1.05, peak: 0.28, attack: 0.05, lowpass: 900 });
  },

  // ---- Systems -----------------------------------------------------------------------------------------
  cloak_on: (v) => {
    [392, 523, 659, 988].forEach((hz, i) => {
      v.tone({ hz: [hz, hz * 1.5], at: i * 0.06, dur: 0.7, peak: 0.24, attack: 0.22, vibratoHz: 9, vibratoDepth: 12 });
    });
    v.noise({ filter: 'bandpass', hz: [900, 5200], q: 2, dur: 0.85, peak: 0.16, attack: 0.4 });
  },
  cloak_off: (v) => {
    [988, 659, 440].forEach((hz, i) => {
      v.tone({ hz: [hz, hz * 0.62], at: i * 0.05, dur: 0.5, peak: 0.28, attack: 0.04, vibratoHz: 8, vibratoDepth: 9 });
    });
  },
  teleport: (v) => {
    v.tone({ hz: [220, 440, 660], dur: 0.55, peak: 0.34, attack: 0.2, vibratoHz: 11, vibratoDepth: 9 });
    v.tone({ hz: [331, 660, 990], dur: 0.5, peak: 0.16, attack: 0.22 });
    v.noise({ filter: 'bandpass', hz: [500, 2400, 800], q: 2, dur: 0.7, peak: 0.36, attack: 0.26 });
  },
  hack_launch: (v) => {
    v.noise({ filter: 'bandpass', hz: [500, 1600, 900], q: 1.4, dur: 0.36, peak: 0.6, attack: 0.05 });
    v.tone({ wave: 'triangle', hz: [300, 520], dur: 0.16, peak: 0.3 });
  },
  hack_latch: (v) => {
    v.noise({ filter: 'bandpass', hz: [1500], q: 4, dur: 0.06, peak: 0.9 });
    v.tone({ hz: [180, 90], dur: 0.12, peak: 0.6 });
    v.tone({ wave: 'sawtooth', hz: [98], at: 0.1, dur: 0.26, peak: 0.3, lowpass: 700, vibratoHz: 22, vibratoDepth: 24 });
  },
  hack_pulse: (v) => {
    v.tone({ wave: 'sawtooth', hz: [92, 98], dur: 0.72, peak: 0.34, lowpass: 820, vibratoHz: 15, vibratoDepth: 34, sustain: true });
    [0, 0.15, 0.3, 0.45].forEach((at) => v.tone({ hz: [740, 620], at, dur: 0.07, peak: 0.2 }));
  },
  mind_control: (v) => {
    [311, 440, 466, 622].forEach((hz, i) => {
      v.tone({ hz: [hz, hz * 1.02, hz * 0.985], at: i * 0.05, dur: 1.15, peak: 0.26, attack: 0.28, vibratoHz: 4.4, vibratoDepth: 7 });
    });
  },
  power_up: (v) => {
    v.noise({ filter: 'bandpass', hz: [1300], q: 3, dur: 0.018, peak: 0.5 });
    v.tone({ hz: [270, 300], dur: 0.075, peak: 0.45, lowpass: 900 });
  },
  power_down: (v) => {
    v.noise({ filter: 'bandpass', hz: [900], q: 3, dur: 0.02, peak: 0.5 });
    v.tone({ hz: [220, 170], dur: 0.095, peak: 0.45, lowpass: 800 });
  },
  pause_on: (v) => {
    // Breath out
    v.tone({ hz: [220, 147], dur: 0.46, peak: 0.4, attack: 0.06, lowpass: 500 });
    v.noise({ filter: 'lowpass', hz: [520, 150], dur: 0.46, peak: 0.28, attack: 0.1, q: 0.5 });
  },
  pause_off: (v) => {
    // Breath in
    v.tone({ hz: [147, 220], dur: 0.3, peak: 0.36, attack: 0.14, lowpass: 600 });
    v.noise({ filter: 'lowpass', hz: [160, 520], dur: 0.3, peak: 0.2, attack: 0.16, q: 0.5 });
  },
  store_purchase: (v) => {
    v.noise({ filter: 'bandpass', hz: [1100], q: 3, dur: 0.02, peak: 0.5 });
    v.tone({ hz: [294], dur: 0.2, peak: 0.36, attack: 0.01, lowpass: 900 });
    v.tone({ hz: [440], at: 0.07, dur: 0.4, peak: 0.36, attack: 0.015, lowpass: 900 });
  },
  blue_option: (v) => {
    v.tone({ hz: [330], dur: 0.9, peak: 0.34, attack: 0.04, lowpass: 900 });
    v.tone({ hz: [494], at: 0.13, dur: 0.95, peak: 0.28, attack: 0.05, lowpass: 900 });
  },

  // ---- Stingers ----------------------------------------------------------------------------------------
  battle_won: (v) => {
    // A long exhale on an open fifth
    for (const [hz, peak] of [[147, 0.4], [220, 0.28], [294, 0.18]] as const) {
      v.tone({ wave: 'triangle', hz: [hz], dur: 1.9, peak, attack: 0.45, lowpass: 700 });
    }
  },
  victory_fanfare: (v) => {
    const melody: readonly (readonly [number, number, number])[] = [
      [440, 0, 0.16], [587, 0.16, 0.16], [740, 0.32, 0.3], [659, 0.64, 0.16], [740, 0.8, 0.16], [880, 0.96, 0.5],
      [988, 1.5, 0.2], [880, 1.7, 0.2], [1175, 1.94, 1.55],
    ];
    for (const [hz, at, dur] of melody) horn(v, hz, at, dur, 0.3);
    for (const hz of [294, 440, 587, 740]) horn(v, hz, 1.94, 1.55, 0.16);
    for (const [hz, at] of [[147, 0], [165, 0.96], [147, 1.94]] as const) v.tone({ wave: 'triangle', hz: [hz], at, dur: 0.9, peak: 0.4 });
  },
  defeat_sting: (v) => {
    const notes: readonly (readonly [number, number, number])[] = [[392, 0, 0.5], [349, 0.42, 0.5], [311, 0.84, 0.5], [233, 1.26, 1.1]];
    for (const [hz, at, dur] of notes) horn(v, hz, at, dur, 0.32);
    v.tone({ hz: [116, 58], at: 1.26, dur: 1.1, peak: 0.6 });
  },

  // ---- Hazard alerts -----------------------------------------------------------------------------------
  alert_missile: (v) => {
    [0, 0.14].forEach((at) => {
      v.tone({ wave: 'triangle', hz: [988], at, dur: 0.07, peak: 0.5 });
      v.tone({ wave: 'triangle', hz: [740], at: at + 0.065, dur: 0.07, peak: 0.5 });
    });
  },
  alert_low_hull: (v) => {
    [0, 0.36].forEach((at) => v.tone({ wave: 'sawtooth', hz: [587, 392], at, dur: 0.34, peak: 0.5, attack: 0.02, lowpass: 1500, sustain: true }));
  },
  alert_hazard: (v) => {
    [0, 0.2, 0.4].forEach((at) => v.tone({ wave: 'triangle', hz: [523, 554], at, dur: 0.15, peak: 0.5, attack: 0.02 }));
  },
  alert_boss_surge: (v) => {
    [0, 0.52].forEach((at) => {
      v.tone({ wave: 'sawtooth', hz: [196, 415], at, dur: 0.5, peak: 0.5, attack: 0.05, lowpass: 1300, sustain: true });
      v.tone({ wave: 'triangle', hz: [294, 622], at, dur: 0.5, peak: 0.35, attack: 0.05, sustain: true });
    });
  },
  boss_surge: (v) => {
    v.tone({ hz: [72, 30], dur: 0.95, peak: 0.95 });
    v.tone({ wave: 'sawtooth', hz: [130, 780], dur: 0.45, peak: 0.36, lowpass: 1600 });
    v.noise({ filter: 'lowpass', hz: [300, 3600, 200], dur: 0.9, peak: 0.6, attack: 0.12 });
  },
  hazard_wave: (v) => {
    v.noise({ filter: 'bandpass', hz: [240, 1800, 320], q: 0.9, dur: 1.15, peak: 0.85, attack: 0.25 });
    v.tone({ hz: [88, 150, 50], dur: 1.1, peak: 0.6, attack: 0.12 });
  },
  low_o2: (v) => {
    // Triangle overtones keep the thump audible on speakers with no sub-bass
    v.tone({ wave: 'triangle', hz: [124, 58], dur: 0.16, peak: 0.85 });
    v.tone({ wave: 'triangle', hz: [108, 52], at: 0.19, dur: 0.2, peak: 0.7 });
    v.tone({ wave: 'triangle', hz: [659], at: 0.34, dur: 0.12, peak: 0.4 });
  },
  crew_low: (v) => {
    [0, 0.12].forEach((at) => v.tone({ hz: [1397], at, dur: 0.085, peak: 0.5 }));
  },
};

interface ActiveVoice {
  readonly id: SfxId;
  readonly endsAt: number;
}

export class SfxEngine {
  private readonly noise: AudioBuffer;
  private readonly lastPlayedAt = new Map<SfxId, number>();
  private readonly loops = new Map<HazardLoopId, HazardLoop>();
  private active: ActiveVoice[] = [];
  private nextO2BeatAt = 0;
  private nextCrewBeepAt = 0;

  public constructor(
    private readonly ctx: BaseAudioContext,
    private readonly graph: AudioGraph,
  ) {
    this.noise = createNoiseBuffer(ctx);
  }

  public activeVoiceCount(): number {
    const now = this.ctx.currentTime;
    this.active = this.active.filter((v) => v.endsAt > now);
    return this.active.length;
  }

  /** Returns `false` when dropped by the dedup window or a polyphony cap. */
  public play(id: SfxId, opts: SfxPlayOptions = {}): boolean {
    const now = this.ctx.currentTime;
    const s = SFX_SPECS[id];
    const last = this.lastPlayedAt.get(id);
    if (last !== undefined && now - last < s.dedupMs / 1000) return false;
    if (this.activeVoiceCount() >= GLOBAL_VOICE_CAP + (s.critical ? CRITICAL_VOICE_HEADROOM : 0)) return false;
    if (this.active.filter((v) => v.id === id).length >= s.maxVoices) return false;

    this.lastPlayedAt.set(id, now);
    const startAt = now + (opts.delaySec ?? 0);
    this.active.push({ id, endsAt: startAt + s.durSec });

    const intensity = Math.max(0, Math.min(1, opts.intensity ?? 1));
    const out = this.ctx.createGain();
    out.gain.value = s.gain * (0.55 + 0.45 * intensity);
    const bus = this.pannedBus(opts.side);
    out.connect(bus);
    const pitch = Math.pow(2, (opts.semitones ?? 0) / 12) * (opts.side === 'enemy' ? 0.86 : 1);
    RECIPES[id](new VoiceKit(this.ctx, out, this.noise, startAt, pitch, intensity));
    return true;
  }

  /** Called every frame: retunes the sustained loops and paces the repeating warning beeps. */
  public setHazards(h: HazardLevels): void {
    const duck = h.ducked ? HAZARD_DUCK : 1;
    this.setLoop('fire', h.fire * HAZARD_LOOP_GAIN.fire * duck);
    this.setLoop('breach', h.breach * HAZARD_LOOP_GAIN.breach * duck);
    if (h.ducked) return;

    const now = this.ctx.currentTime;
    if (h.lowO2 > 0 && now >= this.nextO2BeatAt) {
      this.play('low_o2', { intensity: h.lowO2 });
      this.nextO2BeatAt = now + 1.6 - 0.8 * h.lowO2;
    }
    if (h.crewLow > 0 && now >= this.nextCrewBeepAt) {
      this.play('crew_low');
      this.nextCrewBeepAt = now + CREW_BEEP_INTERVAL_SEC;
    }
  }

  public getHazardGains(): { readonly fire: number; readonly breach: number } {
    return { fire: this.loops.get('fire')?.target ?? 0, breach: this.loops.get('breach')?.target ?? 0 };
  }

  private pannedBus(side: SfxPlayOptions['side']): AudioNode {
    const bus = this.ctx.createGain();
    bus.connect(this.graph.sfxReverb);
    if (side !== undefined && typeof this.ctx.createStereoPanner === 'function') {
      const pan = this.ctx.createStereoPanner();
      pan.pan.value = side === 'player' ? -0.28 : 0.34;
      bus.connect(pan);
      pan.connect(this.graph.sfxInput);
    } else {
      bus.connect(this.graph.sfxInput);
    }
    return bus;
  }

  private setLoop(id: HazardLoopId, target: number): void {
    let loop = this.loops.get(id);
    if (!loop) {
      if (target <= 0) return;
      loop = this.createLoop(id);
      this.loops.set(id, loop);
    }
    if (loop.target === target) return;
    loop.target = target;
    loop.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.18);
  }

  private createLoop(id: HazardLoopId): HazardLoop {
    const src = this.ctx.createBufferSource();
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const tone = this.ctx.createBiquadFilter();
    if (id === 'fire') {
      src.buffer = createCrackleBuffer(this.ctx);
      tone.type = 'lowpass';
      tone.frequency.value = 5200;
    } else {
      src.buffer = this.noise;
      tone.type = 'bandpass';
      tone.frequency.value = 4300;
      tone.Q.value = 0.7;
      // Slow flutter keeps escaping air from reading as plain static
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 0.6;
      const depth = this.ctx.createGain();
      depth.gain.value = 900;
      lfo.connect(depth);
      depth.connect(tone.frequency);
      lfo.start(this.ctx.currentTime);
    }
    src.connect(tone);
    tone.connect(gain);
    gain.connect(this.graph.sfxInput);
    src.start(this.ctx.currentTime);
    return { gain, target: 0 };
  }
}
