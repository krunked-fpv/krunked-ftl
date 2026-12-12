/**
 * IRON VECTOR (`krunked-ftl`) — Input Mode Guardrail & Gamepad Resting-Drift Filter.
 *
 * Guarantees:
 * 1. Idle or slightly drifting connected gamepads are baselined and deadzoned so resting
 *    axis offsets can NEVER hijack input mode away from live mouse targeting or lock aim.
 * 2. Closing `F9` or pressing `Escape` immediately releases overlay/drag/pointer capture
 *    and restores active mouse targeting on frame 1.
 */

import { DISPLAY_CONTRACT } from '../contracts';

export const GAMEPAD_AXIS_DEADZONE = 0.28;
export const GAMEPAD_AXIS_DELTA_THRESHOLD = 0.16;
export const GAMEPAD_BUTTON_THRESHOLD = 0.5;

export interface GamepadLike {
  readonly index: number;
  readonly connected?: boolean;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

export interface InputGuardState {
  inputMode: 'mouse' | 'gamepad';
  pointerX: number;
  pointerY: number;
  pointerInside: boolean;
  pointerMoveCount: number;
  targetingActive: boolean;
  drawerCaptured: boolean;
  restingAxesByPad: Map<number, readonly number[]>;
  suppressedDriftSamples: number;
}

export function createInputGuard(): InputGuardState {
  return {
    inputMode: 'mouse',
    pointerX: 320,
    pointerY: 180,
    pointerInside: false,
    pointerMoveCount: 0,
    targetingActive: true,
    drawerCaptured: false,
    restingAxesByPad: new Map(),
    suppressedDriftSamples: 0,
  };
}

function snapshotAxes(axes: readonly number[]): readonly number[] {
  return axes.map((v) => (Number.isFinite(v) ? v : 0));
}

function isDeflectingFromBaseline(raw: number, base: number): boolean {
  if (Math.abs(raw) < GAMEPAD_AXIS_DEADZONE) return false;
  if (Math.abs(raw - base) < GAMEPAD_AXIS_DELTA_THRESHOLD) return false;
  return Math.sign(raw) !== Math.sign(base) || Math.abs(raw) > Math.abs(base);
}

export function recordMousePointerMove(
  guard: InputGuardState,
  logicalX: number,
  logicalY: number,
  drawerVisible: boolean,
  logicalWidth: number = DISPLAY_CONTRACT.logicalWidth,
  logicalHeight: number = DISPLAY_CONTRACT.logicalHeight,
): void {
  guard.pointerX = Math.max(0, Math.min(logicalWidth - 1, Math.round(logicalX)));
  guard.pointerY = Math.max(0, Math.min(logicalHeight - 1, Math.round(logicalY)));
  guard.pointerInside = true;
  guard.pointerMoveCount += 1;
  guard.inputMode = 'mouse';
  guard.drawerCaptured = drawerVisible;
  guard.targetingActive = !drawerVisible;
  // Re-baseline connected pads on the next poll so a resting/drifted stick cannot immediately reclaim input.
  guard.restingAxesByPad.clear();
}

export function syncDrawerCapture(
  guard: InputGuardState,
  drawerVisible: boolean,
  releasePointerLock?: () => void,
): void {
  guard.drawerCaptured = drawerVisible;
  if (!drawerVisible) {
    guard.inputMode = 'mouse';
    guard.targetingActive = true;
    // Force a fresh resting baseline on frame 1 after closing the drawer so prior drift cannot hijack aim.
    guard.restingAxesByPad.clear();
    releasePointerLock?.();
  } else {
    guard.targetingActive = false;
  }
}

export function filterGamepadMove(
  guard: InputGuardState,
  gamepads: readonly (GamepadLike | null | undefined)[],
): { readonly dx: number; readonly dy: number; readonly active: boolean } {
  const connectedIds = new Set<number>();
  let outDx = 0;
  let outDy = 0;
  let active = false;

  for (const pad of gamepads) {
    if (!pad || pad.connected === false) continue;
    connectedIds.add(pad.index);

    const currentAxes = snapshotAxes(pad.axes);
    const baseline = guard.restingAxesByPad.get(pad.index);
    if (guard.drawerCaptured || !baseline || baseline.length !== currentAxes.length) {
      guard.restingAxesByPad.set(pad.index, currentAxes);
      if (currentAxes.some((v) => Math.abs(v) > 0.01)) {
        guard.suppressedDriftSamples += 1;
      }
      continue;
    }

    const rawX = currentAxes[0] ?? 0;
    const rawY = currentAxes[1] ?? 0;
    const baseX = baseline[0] ?? 0;
    const baseY = baseline[1] ?? 0;

    const xActive = isDeflectingFromBaseline(rawX, baseX);
    const yActive = isDeflectingFromBaseline(rawY, baseY);
    const buttonActive = pad.buttons.some((b) => b.pressed && b.value >= GAMEPAD_BUTTON_THRESHOLD);

    if (xActive || yActive || buttonActive) {
      active = true;
      outDx += xActive ? rawX : 0;
      outDy += yActive ? rawY : 0;
    } else {
      // Continuously re-center the resting baseline while sub-threshold or relaxing toward zero.
      guard.restingAxesByPad.set(pad.index, currentAxes);
      if (Math.abs(rawX) > 0.01 || Math.abs(rawY) > 0.01) {
        guard.suppressedDriftSamples += 1;
      }
    }
  }

  for (const existingId of Array.from(guard.restingAxesByPad.keys())) {
    if (!connectedIds.has(existingId)) {
      guard.restingAxesByPad.delete(existingId);
    }
  }

  if (active && !guard.drawerCaptured) {
    guard.inputMode = 'gamepad';
  }
  return { dx: outDx, dy: outDy, active };
}
