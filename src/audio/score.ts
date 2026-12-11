/**
 * IRON VECTOR (`krunked-ftl`) — Original clean-room score data on a 16-step bar.
 *
 * Each biome holds two deliberately unrelated halves around one tonal center:
 *  - `idle`: open-fifth / suspended pad voicings with no thirds, so nothing ever reads as a tune.
 *  - `battle`: minor-key tension chords over a muted ostinato.
 */

export const STEPS_PER_BAR = 16;
export const STEPS_PER_BEAT = 4;
/** One idle phrase: a single pad swell, then silence. */
export const IDLE_PHRASE_BARS = 4;
/** One battle chord. */
export const BATTLE_CHORD_BARS = 2;

export type BiomeMood = 'civilian' | 'nebula' | 'hostile' | 'citadel';

export interface IdlePhrase {
  /** Pad voicing, low to high (MIDI): root, fifth and suspensions only. */
  readonly pad: readonly number[];
  /** The phrase's one distant sonar ping (MIDI). */
  readonly shimmer: number;
}

export interface BattleChord {
  /** Ostinato root (MIDI). */
  readonly root: number;
  /** Brooding sustained voicing (MIDI); always carries the minor third. */
  readonly tension: readonly number[];
}

export interface PercussionPattern {
  /** Soft sub thud. */
  readonly thud: string;
  /** Crisp muted tick. */
  readonly tick: string;
}

export interface BiomeScore {
  readonly bpm: number;
  readonly padCutoffHz: number;
  readonly idle: readonly IdlePhrase[];
  readonly battle: readonly BattleChord[];
  /** Semitone offsets from the chord root per 16th step (`null` = rest). */
  readonly ostinato: readonly (number | null)[];
  readonly percussion: PercussionPattern;
}

const _ = null;

/** Civilian / deep space — D, wide and weightless; D minor under fire. */
const CIVILIAN: BiomeScore = {
  bpm: 84,
  padCutoffHz: 620,
  idle: [
    { pad: [38, 45, 52, 57], shimmer: 69 },
    { pad: [43, 50, 57, 60], shimmer: 67 },
    { pad: [45, 52, 57, 62], shimmer: 64 },
    { pad: [38, 45, 50, 55], shimmer: 69 },
  ],
  battle: [
    { root: 38, tension: [50, 53, 57] },
    { root: 38, tension: [50, 53, 58] },
    { root: 43, tension: [50, 55, 58] },
    { root: 33, tension: [48, 52, 57] },
  ],
  ostinato: [0, _, 0, _, 0, _, _, 3, 0, _, 0, _, 0, _, -2, _],
  percussion: { thud: 'x.......x.......', tick: '..x...x...x...x.' },
};

/** Nebula — E, darker and slower; sparse E minor pulse. */
const NEBULA: BiomeScore = {
  bpm: 76,
  padCutoffHz: 480,
  idle: [
    { pad: [40, 47, 54, 59], shimmer: 66 },
    { pad: [36, 43, 50, 55], shimmer: 67 },
    { pad: [45, 52, 57, 62], shimmer: 64 },
    { pad: [40, 47, 52, 57], shimmer: 71 },
  ],
  battle: [
    { root: 40, tension: [52, 55, 59] },
    { root: 40, tension: [52, 55, 60] },
    { root: 45, tension: [52, 57, 60] },
    { root: 40, tension: [52, 54, 55] },
  ],
  ostinato: [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, _, -2, _],
  percussion: { thud: 'x.........x.....', tick: '....x.......x...' },
};

/** Hostile / pirate space — G, cold; pressing G minor. */
const HOSTILE: BiomeScore = {
  bpm: 92,
  padCutoffHz: 560,
  idle: [
    { pad: [43, 50, 55, 60], shimmer: 67 },
    { pad: [39, 46, 53, 58], shimmer: 65 },
    { pad: [41, 48, 55, 60], shimmer: 67 },
    { pad: [43, 50, 57, 62], shimmer: 62 },
  ],
  battle: [
    { root: 31, tension: [50, 55, 58] },
    { root: 31, tension: [51, 55, 58] },
    { root: 36, tension: [51, 55, 60] },
    { root: 38, tension: [50, 53, 57] },
  ],
  ostinato: [0, _, 0, 0, _, 0, 0, _, 0, _, 0, 0, _, 0, 3, 1],
  percussion: { thud: 'x.....x.x.......', tick: '..x.x.x...x.x.x.' },
};

/** Sector 8 Citadel — D, the lowest and heaviest; relentless D minor. */
const CITADEL: BiomeScore = {
  bpm: 100,
  padCutoffHz: 520,
  idle: [
    { pad: [38, 45, 50, 55], shimmer: 62 },
    { pad: [34, 41, 48, 53], shimmer: 65 },
    { pad: [36, 43, 50, 55], shimmer: 67 },
    { pad: [33, 45, 52, 57], shimmer: 64 },
  ],
  battle: [
    { root: 38, tension: [50, 53, 57] },
    { root: 38, tension: [50, 53, 58] },
    { root: 31, tension: [50, 55, 58] },
    { root: 33, tension: [48, 52, 57] },
  ],
  ostinato: [0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 3, _, -2, _],
  percussion: { thud: 'x...x...x...x...', tick: '..x...x...x...x.' },
};

export const BIOME_SCORES: Readonly<Record<BiomeMood, BiomeScore>> = {
  civilian: CIVILIAN,
  nebula: NEBULA,
  hostile: HOSTILE,
  citadel: CITADEL,
};

export interface BossPulse extends PercussionPattern {
  readonly ostinato: readonly (number | null)[];
  /** Steps on which the low brass swells. */
  readonly brass: readonly number[];
}

/** Sovereign Dreadnought per Flagship Phase: steady march -> driving -> relentless. */
export const BOSS_PULSE: Readonly<Record<1 | 2 | 3, BossPulse>> = {
  1: {
    ostinato: [0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 3, _, -2, _],
    thud: 'x...x...x...x...',
    tick: '..x...x...x...x.',
    brass: [0],
  },
  2: {
    ostinato: [0, _, 0, 0, 0, _, 0, 0, 0, _, 0, 0, 3, _, 1, -2],
    thud: 'x...x..xx...x...',
    tick: 'x.x.x.x.x.x.x.x.',
    brass: [0, 8],
  },
  3: {
    ostinato: [0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 1, 0, 3, -2],
    thud: 'x..xx..xx..xx.x.',
    tick: 'x.xxx.xxx.xxx.xx',
    brass: [0, 6, 12],
  },
};

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}
