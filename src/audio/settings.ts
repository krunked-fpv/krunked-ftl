/**
 * IRON VECTOR (`krunked-ftl`) — Independent Music / SFX volume & mute preferences.
 */

export type AudioChannel = 'music' | 'sfx';
export type AudioLevel = 0 | 1 | 2 | 3 | 4;
export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface AudioSettings {
  readonly musicLevel: AudioLevel;
  readonly sfxLevel: AudioLevel;
  readonly musicMuted: boolean;
  readonly sfxMuted: boolean;
  /** `M` hotkey: silences everything without forgetting either channel's own mute choice. */
  readonly masterMuted: boolean;
}

export const AUDIO_LEVEL_MAX = 4;
export const AUDIO_SETTINGS_STORAGE_KEY = 'iron_vector_audio';

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  musicLevel: 3,
  sfxLevel: 3,
  musicMuted: false,
  sfxMuted: false,
  masterMuted: false,
};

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
    const raw = parsed as Partial<Record<keyof AudioSettings, unknown>>;
    return {
      musicLevel: readLevel(raw.musicLevel, d.musicLevel),
      sfxLevel: readLevel(raw.sfxLevel, d.sfxLevel),
      musicMuted: readFlag(raw.musicMuted, d.musicMuted),
      sfxMuted: readFlag(raw.sfxMuted, d.sfxMuted),
      masterMuted: readFlag(raw.masterMuted, d.masterMuted),
    };
  } catch {
    return d;
  }
}

export function saveAudioSettings(storage: StorageLike | null, settings: AudioSettings): void {
  try {
    storage?.setItem(AUDIO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore restricted or full storage contexts; preferences simply last for this session.
  }
}

export function isChannelMuted(s: AudioSettings, ch: AudioChannel): boolean {
  return s.masterMuted || (ch === 'music' ? s.musicMuted : s.sfxMuted);
}

/** Perceptual (power-curve) gain for one channel; `0` when that channel or the master is muted. */
export function channelGain(s: AudioSettings, ch: AudioChannel): number {
  if (isChannelMuted(s, ch)) return 0;
  return Math.pow((ch === 'music' ? s.musicLevel : s.sfxLevel) / AUDIO_LEVEL_MAX, 1.6);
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
