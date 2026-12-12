import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VIDEO_SETTINGS,
  VIDEO_SETTINGS_STORAGE_KEY,
  getViewportSpec,
  loadVideoSettings,
  saveVideoSettings,
  type VideoStorageLike,
} from './videoSettings';

function createMemoryStorage(): VideoStorageLike & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe('Video Settings Persistence & Viewport Presets', () => {
  it('defaults to 768x432 Wide preset, pixel-sharp fit scaling, and corner badge hidden', () => {
    expect(DEFAULT_VIDEO_SETTINGS).toEqual({
      viewportPreset: 'wide',
      scaleMode: 'fit',
      showPerfBadge: false,
    });
    expect(getViewportSpec('wide')).toMatchObject({ logicalWidth: 768, logicalHeight: 432 });
    expect(getViewportSpec('classic')).toMatchObject({ logicalWidth: 640, logicalHeight: 360 });
    expect(loadVideoSettings(null)).toEqual(DEFAULT_VIDEO_SETTINGS);
  });

  it('persists and reloads valid settings and falls back safely on corrupt storage', () => {
    const storage = createMemoryStorage();
    saveVideoSettings(storage, {
      viewportPreset: 'classic',
      scaleMode: 'integer',
      showPerfBadge: true,
    });
    expect(loadVideoSettings(storage)).toEqual({
      viewportPreset: 'classic',
      scaleMode: 'integer',
      showPerfBadge: true,
    });

    storage.setItem(VIDEO_SETTINGS_STORAGE_KEY, '{bad-json');
    expect(loadVideoSettings(storage)).toEqual(DEFAULT_VIDEO_SETTINGS);

    storage.setItem(
      VIDEO_SETTINGS_STORAGE_KEY,
      JSON.stringify({ viewportPreset: '1280x720', scaleMode: 'blur', showPerfBadge: 'yes' }),
    );
    expect(loadVideoSettings(storage)).toEqual(DEFAULT_VIDEO_SETTINGS);
  });
});
