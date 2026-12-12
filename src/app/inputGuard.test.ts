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

  it('tracks progressive idle stick drift and relaxation without hijacking mouse mode', () => {
    const guard = createInputGuard();
    recordMousePointerMove(guard, 420, 150, false);

    // Slowly creep well beyond both deadzone (0.28) and delta threshold (0.16) relative to initial 0.0
    for (const x of [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.62]) {
      const sample: GamepadLike = {
        index: 0,
        connected: true,
        axes: [x, 0.0],
        buttons: [{ pressed: false, value: 0 }],
      };
      const res = filterGamepadMove(guard, [sample]);
      expect(res.active).toBe(false);
      expect(res.dx).toBe(0);
      expect(guard.inputMode).toBe('mouse');
    }

    // Relaxing back toward center from a high resting offset must also stay suppressed
    const relaxed = filterGamepadMove(guard, [
      { index: 0, connected: true, axes: [0.32, 0.0], buttons: [{ pressed: false, value: 0 }] },
    ]);
    expect(relaxed.active).toBe(false);
    expect(guard.inputMode).toBe('mouse');
  });

  it('re-baselines drifted gamepad axes after closing F9 drawer and after mouse movement', () => {
    const guard = createInputGuard();
    const initial: GamepadLike = {
      index: 0,
      connected: true,
      axes: [0.0, 0.0],
      buttons: [{ pressed: false, value: 0 }],
    };
    expect(filterGamepadMove(guard, [initial]).active).toBe(false);

    // Stick drifts past thresholds while F9 drawer is open
    syncDrawerCapture(guard, true);
    const driftedWhileOpen: GamepadLike = {
      index: 0,
      connected: true,
      axes: [0.68, -0.45],
      buttons: [{ pressed: false, value: 0 }],
    };
    expect(filterGamepadMove(guard, [driftedWhileOpen]).active).toBe(false);

    // Even if drift shifts further right before frame 1 after closing F9, frame 1 re-baselines cleanly
    syncDrawerCapture(guard, false);
    const driftedAfterClose: GamepadLike = {
      index: 0,
      connected: true,
      axes: [0.74, -0.52],
      buttons: [{ pressed: false, value: 0 }],
    };
    expect(filterGamepadMove(guard, [driftedAfterClose]).active).toBe(false);
    expect(guard.inputMode).toBe('mouse');
    expect(guard.targetingActive).toBe(true);

    // After reclaiming input via mouse move, a still-deflected resting stick does not hijack back
    const stuckDeflected: GamepadLike = {
      index: 0,
      connected: true,
      axes: [-0.9, 0.0],
      buttons: [{ pressed: false, value: 0 }],
    };
    expect(filterGamepadMove(guard, [stuckDeflected]).active).toBe(true);
    expect(guard.inputMode).toBe('gamepad');

    recordMousePointerMove(guard, 460, 170, false);
    expect(guard.inputMode).toBe('mouse');
    expect(filterGamepadMove(guard, [stuckDeflected]).active).toBe(false);
    expect(guard.inputMode).toBe('mouse');
  });

  it('clamps mouse pointer coordinates to active viewport dimensions (768x432 Wide and 640x360 Classic)', () => {
    const guard = createInputGuard();
    recordMousePointerMove(guard, 740, 412, false, 768, 432);
    expect(guard.pointerX).toBe(740);
    expect(guard.pointerY).toBe(412);

    recordMousePointerMove(guard, 999, 999, false, 768, 432);
    expect(guard.pointerX).toBe(767);
    expect(guard.pointerY).toBe(431);

    recordMousePointerMove(guard, 740, 412, false, 640, 360);
    expect(guard.pointerX).toBe(639);
    expect(guard.pointerY).toBe(359);
  });
});
