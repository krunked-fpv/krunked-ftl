import { describe, expect, it, vi } from 'vitest';
import {
  createInputGuard,
  filterGamepadMove,
  recordMousePointerMove,
  syncDrawerCapture,
  type GamepadLike,
} from './inputGuard';

describe('Input Guardrail & Gamepad Drift Suppression', () => {
  it('suppresses resting and stuck gamepad axis drift without hijacking mouse mode', () => {
    const guard = createInputGuard();
    recordMousePointerMove(guard, 472, 160, false);
    expect(guard.inputMode).toBe('mouse');

    // First sample baselines stuck drift even when offset exceeds deadzone
    const driftingPad: GamepadLike = {
      index: 0,
      connected: true,
      axes: [0.34, -0.19, 0.08, -0.05],
      buttons: [{ pressed: false, value: 0 }],
    };
    expect(filterGamepadMove(guard, [driftingPad]).active).toBe(false);
    expect(guard.inputMode).toBe('mouse');

    // Subsequent tiny wobble around resting baseline remains suppressed
    const wobblePad: GamepadLike = {
      index: 0,
      connected: true,
      axes: [0.39, -0.14, 0.07, -0.04],
      buttons: [{ pressed: false, value: 0 }],
    };
    expect(filterGamepadMove(guard, [wobblePad]).active).toBe(false);
    expect(guard.inputMode).toBe('mouse');
    expect(guard.suppressedDriftSamples).toBeGreaterThanOrEqual(2);

    // Intentional deflection clearly past deadzone and baseline delta engages gamepad
    const intentionalPad: GamepadLike = {
      index: 0,
      connected: true,
      axes: [-0.85, 0.0, 0, 0],
      buttons: [{ pressed: false, value: 0 }],
    };
    const res = filterGamepadMove(guard, [intentionalPad]);
    expect(res.active).toBe(true);
    expect(res.dx).toBeCloseTo(-0.85, 2);
    expect(guard.inputMode).toBe('gamepad');

    // Any subsequent mouse move immediately reclaims mouse mode
    recordMousePointerMove(guard, 480, 164, false);
    expect(guard.inputMode).toBe('mouse');
  });

  it('restores live mouse targeting and releases pointer lock immediately upon closing F9 drawer', () => {
    const guard = createInputGuard();
    const releaseLock = vi.fn();
    guard.inputMode = 'gamepad';
    syncDrawerCapture(guard, true, releaseLock);
    expect(guard.drawerCaptured).toBe(true);
    expect(guard.targetingActive).toBe(false);
    expect(releaseLock).not.toHaveBeenCalled();

    syncDrawerCapture(guard, false, releaseLock);
    expect(guard.drawerCaptured).toBe(false);
    expect(guard.targetingActive).toBe(true);
    expect(guard.inputMode).toBe('mouse');
    expect(releaseLock).toHaveBeenCalledTimes(1);
  });
});
