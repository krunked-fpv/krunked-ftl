import { describe, expect, it } from 'vitest';
import type { FpsCapOption } from '../contracts';
import { consumeRenderBudget, createFramePacer, resetFramePacer } from './framePacer';

function measureSteadyFps(displayHz: number, fpsCap: FpsCapOption, seconds: number = 4): number {
  const pacer = createFramePacer();
  const dtMs = 1000 / displayHz;
  // Prime on the initial callback before counting the steady-state measurement window.
  consumeRenderBudget(pacer, dtMs, fpsCap, false);
  const totalVblanks = Math.round(displayHz * seconds);
  let rendered = 0;
  for (let i = 0; i < totalVblanks; i += 1) {
    if (consumeRenderBudget(pacer, dtMs, fpsCap, false)) {
      rendered += 1;
    }
  }
  return rendered / seconds;
}

describe('Phase-Preserving Frame Pacer', () => {
  it('holds non-divisor high-refresh caps without collapsing to half refresh rate', () => {
    expect(measureSteadyFps(120, 90)).toBeCloseTo(90, 1);
    expect(measureSteadyFps(144, 120)).toBeCloseTo(120, 1);
    expect(measureSteadyFps(144, 90)).toBeCloseTo(90, 1);
    expect(measureSteadyFps(165, 120)).toBeCloseTo(120, 1);
    expect(measureSteadyFps(240, 90)).toBeCloseTo(90, 1);
    expect(measureSteadyFps(240, 120)).toBeCloseTo(120, 1);
  });

  it('preserves exact divisor caps, uncapped cadence, and sub-refresh passthrough', () => {
    expect(measureSteadyFps(60, 30)).toBeCloseTo(30, 1);
    expect(measureSteadyFps(60, 60)).toBeCloseTo(60, 1);
    expect(measureSteadyFps(60, 120)).toBeCloseTo(60, 1);
    expect(measureSteadyFps(240, 'uncapped')).toBeCloseTo(240, 1);
  });

  it('absorbs sub-millisecond 60 Hz vsync jitter without dropping frames or exceeding the cap', () => {
    const pacer = createFramePacer();
    const base = 1000 / 60;
    consumeRenderBudget(pacer, base, 60, false);
    const offsets = [-0.35, 0.35, -0.25, 0.25];
    let rendered = 0;
    for (let i = 0; i < 240; i += 1) {
      if (consumeRenderBudget(pacer, base + offsets[i % offsets.length]!, 60, false)) {
        rendered += 1;
      }
    }
    expect(rendered).toBe(240);

    // Slightly fast clock (~60.06 Hz -> 3.996 s across 240 ticks) sheds 1 frame so long-run cadence stays <= 60 FPS.
    const fastPacer = createFramePacer();
    consumeRenderBudget(fastPacer, base, 60, false);
    const fastPattern = [16.3, 17.0, 16.4, 16.9];
    let fastRendered = 0;
    for (let i = 0; i < 240; i += 1) {
      if (consumeRenderBudget(fastPacer, fastPattern[i % fastPattern.length]!, 60, false)) {
        fastRendered += 1;
      }
    }
    expect(fastRendered).toBe(239);
  });

  it('renders immediately on dirty UI input, ignores duplicate timestamps, and clears stale state on reset', () => {
    const pacer = createFramePacer();
    expect(consumeRenderBudget(pacer, 0, 30, false)).toBe(true);
    expect(consumeRenderBudget(pacer, 0, 30, false)).toBe(false);
    expect(consumeRenderBudget(pacer, 4, 30, true)).toBe(true);
    expect(consumeRenderBudget(pacer, 16, 30, false)).toBe(false);

    // Long stall recovery renders once without queueing an immediate extra burst frame at 240 Hz.
    expect(consumeRenderBudget(pacer, 80, 90, false)).toBe(true);
    expect(consumeRenderBudget(pacer, 1000 / 240, 90, false)).toBe(false);

    resetFramePacer(pacer);
    expect(consumeRenderBudget(pacer, 1, 30, false)).toBe(true);
  });
});
