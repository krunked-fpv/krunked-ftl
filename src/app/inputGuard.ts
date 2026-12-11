/**
 * IRON VECTOR (`krunked-ftl`) — Input Mode Guardrail & Gamepad Resting-Drift Filter.
 *
 * Guarantees:
 * 1. Idle or slightly drifting connected gamepads are baselined and deadzoned so resting
 *    axis offsets can NEVER hijack input mode away from live mouse targeting or lock aim.
 * 2. Closing `F9` or pressing `Escape` immediately releases overlay/drag/pointer capture
 *    and restores active mouse targeting on frame 1.
 */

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

export function recordMousePointerMove(
  guard: InputGuardState,
  logicalX: number,
  logicalY: number,
  drawerVisible: boolean,
): void {
  guard.pointerX = Math.max(0, Math.min(639, Math.round(logicalX)));
  guard.pointerY = Math.max(0, Math.min(359, Math.round(logicalY)));
  guard.pointerInside = true;
  guard.pointerMoveCount += 1;
  guard.inputMode = 'mouse';
  guard.drawerCaptured = drawerVisible;
  guard.targetingActive = !drawerVisible;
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

    let baseline = guard.restingAxesByPad.get(pad.index);
    if (!baseline || baseline.length !== pad.axes.length) {
      baseline = pad.axes.map((v) => (Number.isFinite(v) ? v : 0));
      guard.restingAxesByPad.set(pad.index, baseline);
      if (baseline.some((v) => Math.abs(v) > 0.01)) {
        guard.suppressedDriftSamples += 1;
      }
      continue;
    }

    const rawX = Number.isFinite(pad.axes[0] ?? 0) ? (pad.axes[0] ?? 0) : 0;
    const rawY = Number.isFinite(pad.axes[1] ?? 0) ? (pad.axes[1] ?? 0) : 0;
    const baseX = baseline[0] ?? 0;
    const baseY = baseline[1] ?? 0;
    const deltaX = rawX - baseX;
    const deltaY = rawY - baseY;

    const xActive = Math.abs(rawX) >= GAMEPAD_AXIS_DEADZONE && Math.abs(deltaX) >= GAMEPAD_AXIS_DELTA_THRESHOLD;
    const yActive = Math.abs(rawY) >= GAMEPAD_AXIS_DEADZONE && Math.abs(deltaY) >= GAMEPAD_AXIS_DELTA_THRESHOLD;
    const buttonActive = pad.buttons.some((b) => b.pressed && b.value >= GAMEPAD_BUTTON_THRESHOLD);

    if (xActive || yActive || buttonActive) {
      active = true;
      outDx += xActive ? rawX : 0;
      outDy += yActive ? rawY : 0;
    } else if (Math.abs(rawX) > 0.01 || Math.abs(rawY) > 0.01) {
      // Gently track tiny resting thermal drift while strictly staying inside mouse mode
      guard.suppressedDriftSamples += 1;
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
