/**
 * IRON VECTOR (`krunked-ftl`) — Independent Music / SFX volume & mute preferences.
 */

export type AudioChannel = 'music' | 'sfx';
export type AudioLevel = 0 | 1 | 2 | 3 | 4 | 5;
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface AudioSettings {
  readonly musicLevel: AudioLevel;
  readonly sfxLevel: AudioLevel;
  readonly musicMuted: boolean;
  readonly sfxMuted: boolean;
  /** `M` hotkey: silences everything without forgetting either channel's own mute choice. */
  readonly masterMuted: boolean;
}

export const AUDIO_LEVEL_MAX = 5;
export const AUDIO_SETTINGS_STORAGE_KEY = 'iron_vector_audio';
/** Saves without this number predate the 10% music mix and are migrated on load. */
const AUDIO_SETTINGS_SCHEMA = 2;

/** Volume step -> percent. Music gets a first-class 10% stop; SFX steps evenly. */
const LEVEL_PERCENT: Readonly<Record<AudioChannel, readonly number[]>> = {
  music: [0, 10, 25, 50, 75, 100],
  sfx: [0, 20, 40, 60, 80, 100],
};

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  musicLevel: 1,
  sfxLevel: 3,
  musicMuted: false,
  sfxMuted: false,
  masterMuted: false,
};

/** Schema 1 SFX steps 0..4 (power curve) -> the schema 2 step closest in loudness. */
const LEGACY_SFX_LEVEL: readonly AudioLevel[] = [0, 1, 2, 3, 5];

function readLevel(v: unknown, fallback: AudioLevel): AudioLevel {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= AUDIO_LEVEL_MAX ? (v as AudioLevel) : fallback;
}

function readFlag(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function loadAudioSettings(storage: StorageLike | null): AudioSettings {
  const d = DEFAULT_AUDIO_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(AUDIO_SETTINGS_STORAGE_KEY) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return d;
    const raw = parsed as Partial<Record<keyof AudioSettings | 'schema', unknown>>;
    const current = raw.schema === AUDIO_SETTINGS_SCHEMA;
    const settings: AudioSettings = {
      // Every schema 1 loudness drops to the new 10% default; only "off" is carried over
      musicLevel: current ? readLevel(raw.musicLevel, d.musicLevel) : raw.musicLevel === 0 ? 0 : d.musicLevel,
      sfxLevel: current ? readLevel(raw.sfxLevel, d.sfxLevel) : (LEGACY_SFX_LEVEL[raw.sfxLevel as number] ?? d.sfxLevel),
      musicMuted: readFlag(raw.musicMuted, d.musicMuted),
      sfxMuted: readFlag(raw.sfxMuted, d.sfxMuted),
      masterMuted: readFlag(raw.masterMuted, d.masterMuted),
    };
    if (!current) saveAudioSettings(storage, settings);
    return settings;
  } catch {
    return d;
  }
}

export function saveAudioSettings(storage: StorageLike | null, settings: AudioSettings): void {
  try {
    storage?.setItem(AUDIO_SETTINGS_STORAGE_KEY, JSON.stringify({ schema: AUDIO_SETTINGS_SCHEMA, ...settings }));
  } catch {
    // Ignore restricted or full storage contexts; preferences simply last for this session.
  }
}

export function isChannelMuted(s: AudioSettings, ch: AudioChannel): boolean {
  return s.masterMuted || (ch === 'music' ? s.musicMuted : s.sfxMuted);
}

/** Chosen volume in percent, ignoring mutes. */
export function channelPercent(s: AudioSettings, ch: AudioChannel): number {
  return LEVEL_PERCENT[ch][ch === 'music' ? s.musicLevel : s.sfxLevel]!;
}

/** Linear gain for one channel (`10%` is exactly `0.10`); `0` when that channel or the master is muted. */
export function channelGain(s: AudioSettings, ch: AudioChannel): number {
  return isChannelMuted(s, ch) ? 0 : channelPercent(s, ch) / 100;
}

/** Toggling a channel chip while master-muted lifts the master mute and un-mutes that channel. */
export function withMuteToggled(s: AudioSettings, ch: AudioChannel): AudioSettings {
  const key = ch === 'music' ? 'musicMuted' : 'sfxMuted';
  return { ...s, masterMuted: false, [key]: s.masterMuted ? false : !s[key] };
}

/** Picking an explicit level always makes that channel audible again. */
export function withLevel(s: AudioSettings, ch: AudioChannel, level: AudioLevel): AudioSettings {
  return ch === 'music'
    ? { ...s, masterMuted: false, musicMuted: false, musicLevel: level }
    : { ...s, masterMuted: false, sfxMuted: false, sfxLevel: level };
}
