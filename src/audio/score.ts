/**
 * IRON VECTOR (`krunked-ftl`) — Original clean-room score data: four 8-bar harmonic biomes on a 16-step bar.
 *
 * Explore and Battle always read the same `bars` (same chords, same melody), so a crossfade only ever changes
 * which stems are audible — never the harmony underneath them.
 */

export const STEPS_PER_BAR = 16;
export const STEPS_PER_BEAT = 4;

export const BIOME_MOODS = ['civilian', 'nebula', 'hostile', 'citadel'] as const;
export type BiomeMood = (typeof BIOME_MOODS)[number];

/** `[step 0..15, MIDI note, length in steps]` */
export type LeadNote = readonly [step: number, midi: number, len: number];

export interface BarScore {
  /** Pad voicing, low to high (MIDI). */
  readonly pad: readonly number[];
  /** Bass root (MIDI, around E1..G2). */
  readonly root: number;
  readonly lead: readonly LeadNote[];
}

export interface DrumPattern {
  readonly kick: string;
  readonly snare: string;
  readonly hat: string;
}

export interface BiomeScore {
  readonly bpm: number;
  readonly bars: readonly BarScore[];
  /** Semitone offsets from the bar root per 16th step (`null` = rest). */
  readonly bass: readonly (number | null)[];
  readonly drums: DrumPattern;
  readonly leadVoice: 'glass' | 'chip' | 'brass';
  readonly padCutoffHz: number;
}

const _ = null;

/** Civilian / deep space — hopeful D Lydian with major-7th & 9th color. */
const CIVILIAN: BiomeScore = {
  bpm: 92,
  leadVoice: 'chip',
  padCutoffHz: 1150,
  bass: [0, _, _, 0, _, _, 12, _, 0, _, _, 0, _, 7, _, _],
  drums: { kick: 'x.....x...x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  bars: [
    { pad: [57, 61, 64, 66], root: 38, lead: [[0, 78, 6], [6, 76, 2], [8, 81, 8]] },
    { pad: [56, 59, 64, 66], root: 38, lead: [[0, 80, 6], [6, 78, 2], [8, 76, 6], [14, 71, 2]] },
    { pad: [57, 59, 64, 66], root: 42, lead: [[0, 73, 4], [4, 76, 4], [8, 78, 6], [14, 80, 2]] },
    { pad: [56, 59, 61, 64], root: 33, lead: [[0, 81, 6], [6, 80, 2], [8, 76, 8]] },
    { pad: [57, 61, 62, 66], root: 35, lead: [[0, 74, 4], [4, 78, 4], [8, 83, 6], [14, 81, 2]] },
    { pad: [56, 59, 61, 64], root: 37, lead: [[0, 80, 6], [6, 76, 2], [8, 73, 8]] },
    { pad: [57, 61, 64, 66], root: 38, lead: [[0, 78, 4], [4, 81, 4], [8, 85, 4], [12, 81, 4]] },
    { pad: [56, 59, 61, 66], root: 40, lead: [[0, 83, 6], [6, 80, 2], [8, 78, 8]] },
  ],
};

/** Nebula — mysterious E minor-9th shimmer drifting through raised-4th color. */
const NEBULA: BiomeScore = {
  bpm: 80,
  leadVoice: 'glass',
  padCutoffHz: 820,
  bass: [0, _, _, _, _, _, 0, _, _, _, 12, _, _, _, 7, _],
  drums: { kick: 'x.........x.....', snare: '........x.......', hat: '..x...x...x...x.' },
  bars: [
    { pad: [55, 59, 62, 66], root: 40, lead: [[0, 71, 8], [8, 78, 8]] },
    { pad: [55, 59, 62, 66], root: 40, lead: [[0, 76, 12], [12, 74, 4]] },
    { pad: [55, 59, 64, 66], root: 36, lead: [[0, 79, 8], [8, 78, 8]] },
    { pad: [54, 59, 62, 64], root: 36, lead: [[0, 71, 16]] },
    { pad: [55, 59, 60, 64], root: 33, lead: [[0, 72, 6], [6, 76, 2], [8, 79, 8]] },
    { pad: [57, 59, 62, 64], root: 33, lead: [[0, 76, 8], [8, 71, 8]] },
    { pad: [57, 59, 60, 64], root: 41, lead: [[0, 69, 6], [6, 72, 2], [8, 76, 8]] },
    { pad: [57, 59, 64, 66], root: 35, lead: [[0, 76, 8], [8, 75, 8]] },
  ],
};

/** Hostile / pirate space — tense, driving G Dorian. */
const HOSTILE: BiomeScore = {
  bpm: 108,
  leadVoice: 'chip',
  padCutoffHz: 900,
  bass: [0, _, 0, 0, _, 0, 0, _, 0, _, 0, 0, _, 0, 7, 10],
  drums: { kick: 'x..x..x...x..x..', snare: '....x.......x..x', hat: 'x.xxx.x.x.xxx.x.' },
  bars: [
    { pad: [58, 62, 65, 69], root: 31, lead: [[0, 74, 3], [3, 77, 3], [6, 79, 6], [12, 77, 2], [14, 74, 2]] },
    { pad: [58, 62, 65, 67], root: 31, lead: [[0, 70, 6], [6, 69, 2], [8, 67, 8]] },
    { pad: [55, 58, 62, 64], root: 36, lead: [[0, 76, 3], [3, 79, 3], [6, 82, 4], [10, 81, 2], [12, 79, 4]] },
    { pad: [55, 58, 60, 64], root: 36, lead: [[0, 76, 6], [6, 74, 2], [8, 72, 8]] },
    { pad: [57, 58, 62, 65], root: 34, lead: [[0, 74, 3], [3, 77, 3], [6, 81, 6], [12, 82, 4]] },
    { pad: [57, 60, 65, 67], root: 33, lead: [[0, 81, 6], [6, 79, 2], [8, 77, 4], [12, 72, 4]] },
    { pad: [57, 60, 62, 65], root: 38, lead: [[0, 74, 4], [4, 77, 4], [8, 81, 4], [12, 79, 4]] },
    { pad: [55, 58, 60, 64], root: 36, lead: [[0, 79, 3], [3, 76, 3], [6, 77, 2], [8, 76, 4], [12, 74, 4]] },
  ],
};

/** Sector 8 Citadel — urgent, heroic D minor with a harmonic-minor turnaround. */
const CITADEL: BiomeScore = {
  bpm: 124,
  leadVoice: 'brass',
  padCutoffHz: 1300,
  bass: [0, _, 0, 0, 0, _, 0, 0, 0, _, 0, 0, 0, _, 7, 12],
  drums: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  bars: [
    { pad: [57, 62, 64, 65], root: 38, lead: [[0, 74, 4], [4, 81, 6], [10, 79, 2], [12, 77, 4]] },
    { pad: [57, 58, 62, 65], root: 34, lead: [[0, 77, 3], [3, 79, 3], [6, 81, 2], [8, 82, 8]] },
    { pad: [57, 60, 65, 69], root: 33, lead: [[0, 84, 6], [6, 81, 2], [8, 77, 8]] },
    { pad: [55, 60, 64, 67], root: 36, lead: [[0, 79, 4], [4, 76, 4], [8, 79, 4], [12, 84, 4]] },
    { pad: [58, 62, 67, 69], root: 31, lead: [[0, 86, 6], [6, 82, 2], [8, 79, 4], [12, 82, 4]] },
    { pad: [57, 62, 65, 69], root: 41, lead: [[0, 81, 8], [8, 77, 4], [12, 81, 4]] },
    { pad: [58, 62, 65, 70], root: 34, lead: [[0, 82, 3], [3, 81, 3], [6, 77, 2], [8, 74, 4], [12, 77, 4]] },
    { pad: [57, 61, 64, 69], root: 33, lead: [[0, 76, 6], [6, 73, 2], [8, 81, 8]] },
  ],
};

export const BIOME_SCORES: Readonly<Record<BiomeMood, BiomeScore>> = {
  civilian: CIVILIAN,
  nebula: NEBULA,
  hostile: HOSTILE,
  citadel: CITADEL,
};

/** Sovereign Dreadnought percussion per Flagship Phase: four-on-floor -> syncopated -> full double-time. */
export const BOSS_DRUMS: Readonly<Record<1 | 2 | 3, DrumPattern>> = {
  1: { kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  2: { kick: 'x..xx...x..xx...', snare: '....x..x....x..x', hat: 'xxxxxxxxxxxxxxxx' },
  3: { kick: 'x.xxx.x.x.xxx.x.', snare: '....x..x....x.xx', hat: 'xxxxxxxxxxxxxxxx' },
};

/** Boss ostinato contour as indices into the bar's pad voicing. */
export const OSTINATO_CONTOUR: readonly number[] = [0, 1, 2, 3, 2, 1, 3, 2];

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}
