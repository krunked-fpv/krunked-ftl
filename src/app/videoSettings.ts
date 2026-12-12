/**
 * IRON VECTOR (`krunked-ftl`) — Persisted Video & Viewport Preferences.
 *
 * Strictly permits the two locked `1x` native pixel-grid presets (`wide` 768x432 default,
 * `classic` 640x360), display CSS scaling mode (`fit` pixel-sharp 16:9 default vs `integer`
 * 1x..6x lock), and optional bottom-right Resolution/FPS corner badge (default OFF).
 */

import {
  DEFAULT_VIEWPORT_PRESET,
  VIEWPORT_PRESETS,
  type DisplayScaleMode,
  type ViewportPresetId,
  type ViewportPresetSpec,
} from '../contracts';

export type VideoStorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface VideoSettings {
  readonly viewportPreset: ViewportPresetId;
  readonly scaleMode: DisplayScaleMode;
  readonly showPerfBadge: boolean;
}

export const VIDEO_SETTINGS_STORAGE_KEY = 'iron_vector_video';

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  viewportPreset: DEFAULT_VIEWPORT_PRESET,
  scaleMode: 'fit',
  showPerfBadge: false,
};

export function getViewportSpec(preset: ViewportPresetId): ViewportPresetSpec {
  return VIEWPORT_PRESETS[preset];
}

export function loadVideoSettings(storage: VideoStorageLike | null): VideoSettings {
  const d = DEFAULT_VIDEO_SETTINGS;
  try {
    const raw = storage?.getItem(VIDEO_SETTINGS_STORAGE_KEY);
    if (!raw) return d;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return d;
    const obj = parsed as Partial<Record<keyof VideoSettings, unknown>>;
    const viewportPreset: ViewportPresetId =
      obj.viewportPreset === 'classic' || obj.viewportPreset === 'wide' ? obj.viewportPreset : d.viewportPreset;
    const scaleMode: DisplayScaleMode =
      obj.scaleMode === 'integer' || obj.scaleMode === 'fit' ? obj.scaleMode : d.scaleMode;
    const showPerfBadge = typeof obj.showPerfBadge === 'boolean' ? obj.showPerfBadge : d.showPerfBadge;
    return { viewportPreset, scaleMode, showPerfBadge };
  } catch {
    return d;
  }
}

export function saveVideoSettings(storage: VideoStorageLike | null, settings: VideoSettings): void {
  try {
    storage?.setItem(VIDEO_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore restricted or full storage contexts.
  }
}
