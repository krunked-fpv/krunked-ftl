/**
 * IRON VECTOR (`krunked-ftl`) — Phase-Preserving High-Refresh Render Frame Pacer.
 *
 * Accumulates fractional vblank credit across `requestAnimationFrame` callbacks so
 * non-divisor framerate caps maintain their true average cadence instead of collapsing
 * to integer sub-multiples of the panel refresh rate (e.g. 90 FPS on 120 Hz stays
 * 90 FPS rather than dropping to 60 FPS; 120 FPS on 144 Hz stays 120 FPS rather than 72).
 */

import type { FpsCapOption } from '../contracts';

export interface FramePacerState {
  budgetMs: number;
  primed: boolean;
}

/** Small tolerance for sub-millisecond vsync jitter; early-render debt is retained. */
const VSYNC_JITTER_TOLERANCE_MS = 0.5;

export function createFramePacer(): FramePacerState {
  return { budgetMs: 0, primed: false };
}

export function resetFramePacer(pacer: FramePacerState): void {
  pacer.budgetMs = 0;
  pacer.primed = false;
}

export function consumeRenderBudget(
  pacer: FramePacerState,
  deltaMs: number,
  fpsCap: FpsCapOption,
  forceRender: boolean,
): boolean {
  if (fpsCap === 'uncapped') {
    pacer.budgetMs = 0;
    pacer.primed = true;
    return true;
  }

  const intervalMs = 1000 / fpsCap;
  const safeDelta = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;

  if (!pacer.primed) {
    pacer.primed = true;
    pacer.budgetMs = 0;
    return true;
  }

  pacer.budgetMs = Math.min(intervalMs * 2, pacer.budgetMs + safeDelta);

  if (pacer.budgetMs + VSYNC_JITTER_TOLERANCE_MS >= intervalMs) {
    // Drop surplus after long frame stalls so recovery does not burst back-to-back renders.
    pacer.budgetMs =
      safeDelta >= intervalMs * 1.5 ? 0 : Math.min(intervalMs - 0.001, pacer.budgetMs - intervalMs);
    return true;
  }

  if (forceRender) {
    pacer.budgetMs = 0;
    return true;
  }

  return false;
}
