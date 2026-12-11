/**
 * IRON VECTOR (`krunked-ftl`) — Non-Intrusive Guided First-Jump Tutorial & Calm Onboarding Preferences.
 *
 * Pure state machine with optional `Storage`-backed toggles for:
 * - `TUTORIAL: ON / OFF` (defaults ON for first-time players)
 * - `AUTO-PAUSE ON ENEMY` (defaults OFF outside Tutorial Step 4, toggleable in Quick Controls)
 */

export interface OnboardingStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const TUTORIAL_STORAGE_KEY = 'iron_vector_tutorial_enabled';
export const AUTO_PAUSE_ENEMY_STORAGE_KEY = 'iron_vector_auto_pause_enemy';

export type TutorialStepId = 1 | 2 | 3 | 4 | 5;
export type TutorialPhase = 'idle' | 'active' | 'awaiting_combat' | 'done' | 'skipped';

export type TutorialHighlightKind =
  | 'systems_panel'
  | 'crew_card'
  | 'crew_dest_room'
  | 'jump_button'
  | 'sector_beacon'
  | 'weapon_slot_0'
  | 'enemy_target_room'
  | 'pause_button'
  | 'airlocks_and_ship'
  | 'none';

export interface TutorialControllerState {
  readonly enabled: boolean;
  readonly autoPauseOnEnemy: boolean;
  readonly phase: TutorialPhase;
  readonly step: TutorialStepId | null;
  /** Tracks sub-hints within Step 2 (crew selection before move) and Step 4 (arm -> lock -> unpause). */
  readonly crewSelectedInStep2: boolean;
  readonly weaponTargetedInStep4: boolean;
}

export interface TutorialViewState {
  readonly enabled: boolean;
  readonly phase: TutorialPhase;
  readonly step: TutorialStepId | null;
  readonly title: string;
  readonly body: string;
  readonly actionLabel: string;
  readonly highlight: TutorialHighlightKind;
  readonly placement: 'top_playfield' | 'bottom_playfield' | 'below_map';
}

export interface TutorialStepCopy {
  readonly step: TutorialStepId;
  readonly title: string;
  readonly body: string;
}

export const TUTORIAL_STEP_COPY: Readonly<Record<TutorialStepId, TutorialStepCopy>> = {
  1: {
    step: 1,
    title: 'REACTOR POWER',
    body: 'LEFT-CLICK A SYSTEM BAR TO ADD POWER, RIGHT-CLICK TO PULL POWER. POWER YOUR WEAPONS & SHIELDS.',
  },
  2: {
    step: 2,
    title: 'CREW ORDERS',
    body: 'CLICK A CREW MEMBER, THEN RIGHT-CLICK (OR CLICK) A ROOM TO MOVE THEM. MANNING BOOSTS SHIP STATS.',
  },
  3: {
    step: 3,
    title: 'FIRST JUMP',
    body: 'PRESS [J] OR CLICK JUMP TO OPEN THE SECTOR MAP AND PICK A GLOWING ADJACENT BEACON.',
  },
  4: {
    step: 4,
    title: 'FIRST COMBAT - PAUSED',
    body: 'SPACE PAUSES ANYTIME. PRESS [1] (OR CLICK WPN 1), CLICK ENEMY SHIELDS OR WEAPONS, THEN SPACE TO FIRE.',
  },
  5: {
    step: 5,
    title: 'COMMAND BRIEF',
    body: 'VENT FIRES VIA OUTER AIRLOCKS, SPEND SCRAP AT STORES OR [U] UPGRADES, AND STAY AHEAD OF THE RED PURSUIT FLEET. GOOD HUNTING, CAPTAIN.',
  },
};

function readBoolPref(storage: OnboardingStorageLike | null, key: string, fallback: boolean): boolean {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // Ignore restricted browser storage environments.
  }
  return fallback;
}

function writeBoolPref(storage: OnboardingStorageLike | null, key: string, value: boolean): void {
  if (!storage) return;
  try {
    storage.setItem(key, value ? '1' : '0');
  } catch {
    // Ignore restricted browser storage environments.
  }
}

export function createTutorialState(storage: OnboardingStorageLike | null): TutorialControllerState {
  return {
    enabled: readBoolPref(storage, TUTORIAL_STORAGE_KEY, true),
    autoPauseOnEnemy: readBoolPref(storage, AUTO_PAUSE_ENEMY_STORAGE_KEY, false),
    phase: 'idle',
    step: null,
    crewSelectedInStep2: false,
    weaponTargetedInStep4: false,
  };
}

export function setTutorialEnabled(
  current: TutorialControllerState,
  enabled: boolean,
  storage: OnboardingStorageLike | null,
): TutorialControllerState {
  writeBoolPref(storage, TUTORIAL_STORAGE_KEY, enabled);
  if (!enabled && (current.phase === 'active' || current.phase === 'awaiting_combat')) {
    return { ...current, enabled: false, phase: 'skipped', step: null };
  }
  return { ...current, enabled };
}

export function setAutoPauseOnEnemy(
  current: TutorialControllerState,
  autoPauseOnEnemy: boolean,
  storage: OnboardingStorageLike | null,
): TutorialControllerState {
  writeBoolPref(storage, AUTO_PAUSE_ENEMY_STORAGE_KEY, autoPauseOnEnemy);
  return { ...current, autoPauseOnEnemy };
}

export function beginTutorialForNewVoyage(current: TutorialControllerState): TutorialControllerState {
  if (!current.enabled) {
    return {
      ...current,
      phase: 'idle',
      step: null,
      crewSelectedInStep2: false,
      weaponTargetedInStep4: false,
    };
  }
  return {
    ...current,
    phase: 'active',
    step: 1,
    crewSelectedInStep2: false,
    weaponTargetedInStep4: false,
  };
}

export function skipTutorial(
  current: TutorialControllerState,
  storage: OnboardingStorageLike | null,
): TutorialControllerState {
  writeBoolPref(storage, TUTORIAL_STORAGE_KEY, false);
  return {
    ...current,
    enabled: false,
    phase: 'skipped',
    step: null,
    crewSelectedInStep2: false,
    weaponTargetedInStep4: false,
  };
}

export function advanceTutorialStep(current: TutorialControllerState): TutorialControllerState {
  if (current.phase !== 'active' || current.step === null) return current;
  if (current.step === 1) {
    return { ...current, step: 2, crewSelectedInStep2: false };
  }
  if (current.step === 2) {
    return { ...current, step: 3 };
  }
  if (current.step === 3) {
    return { ...current, phase: 'awaiting_combat', step: null };
  }
  if (current.step === 4) {
    return { ...current, step: 5 };
  }
  return { ...current, phase: 'done', step: null };
}

export function notifyTutorialPowerAdjusted(current: TutorialControllerState): TutorialControllerState {
  if (current.phase === 'active' && current.step === 1) {
    return advanceTutorialStep(current);
  }
  return current;
}

export function notifyTutorialCrewSelected(current: TutorialControllerState): TutorialControllerState {
  if (current.phase === 'active' && current.step === 2 && !current.crewSelectedInStep2) {
    return { ...current, crewSelectedInStep2: true };
  }
  return current;
}

export function notifyTutorialCrewOrdered(current: TutorialControllerState): TutorialControllerState {
  if (current.phase === 'active' && current.step === 2) {
    return advanceTutorialStep(current);
  }
  return current;
}

export function notifyTutorialJumpInitiated(current: TutorialControllerState): TutorialControllerState {
  if (current.phase === 'active' && (current.step === 1 || current.step === 2 || current.step === 3)) {
    return { ...current, phase: 'awaiting_combat', step: null };
  }
  if (current.phase === 'active' && current.step === 5) {
    return { ...current, phase: 'done', step: null };
  }
  return current;
}

export function notifyTutorialEnemyArrived(current: TutorialControllerState): {
  readonly next: TutorialControllerState;
  readonly shouldAutoPause: boolean;
  readonly enteredStep4: boolean;
} {
  if (current.enabled && (current.phase === 'awaiting_combat' || (current.phase === 'active' && current.step !== null && current.step <= 3))) {
    return {
      next: {
        ...current,
        phase: 'active',
        step: 4,
        weaponTargetedInStep4: false,
      },
      shouldAutoPause: true,
      enteredStep4: true,
    };
  }
  return {
    next: current,
    shouldAutoPause: current.autoPauseOnEnemy,
    enteredStep4: false,
  };
}

export function notifyTutorialWeaponTargeted(current: TutorialControllerState): TutorialControllerState {
  if (current.phase === 'active' && current.step === 4 && !current.weaponTargetedInStep4) {
    return { ...current, weaponTargetedInStep4: true };
  }
  return current;
}

export function notifyTutorialUnpausedInCombat(current: TutorialControllerState): TutorialControllerState {
  if (current.phase === 'active' && current.step === 4 && current.weaponTargetedInStep4) {
    return { ...current, step: 5 };
  }
  return current;
}

export function buildTutorialViewState(
  current: TutorialControllerState,
  ctx: {
    readonly screenMode: string;
    readonly hasLiveEnemy: boolean;
    readonly hasSelectedWeapon: boolean;
    readonly hasTargetedWeapon: boolean;
    readonly isPaused: boolean;
    readonly overlayBlocking: boolean;
  },
): TutorialViewState | null {
  if (current.phase !== 'active' || current.step === null || ctx.overlayBlocking) {
    return null;
  }
  if (current.step === 3 && ctx.screenMode === 'sector_map') {
    return {
      enabled: current.enabled,
      phase: current.phase,
      step: 3,
      title: 'FIRST JUMP - PICK BEACON',
      body: 'CLICK ANY GLOWING CONNECTED BEACON NODE TO ENGAGE HYPERDRIVE.',
      actionLabel: 'NEXT',
      highlight: 'sector_beacon',
      placement: 'below_map',
    };
  }
  if (ctx.screenMode !== 'combat') {
    return null;
  }
  const copy = TUTORIAL_STEP_COPY[current.step];
  if (current.step === 1) {
    return {
      enabled: current.enabled,
      phase: current.phase,
      step: 1,
      title: copy.title,
      body: copy.body,
      actionLabel: 'NEXT',
      highlight: 'systems_panel',
      placement: 'top_playfield',
    };
  }
  if (current.step === 2) {
    return {
      enabled: current.enabled,
      phase: current.phase,
      step: 2,
      title: copy.title,
      body: current.crewSelectedInStep2
        ? 'CREW SELECTED! NOW RIGHT-CLICK (OR CLICK) A SYSTEM ROOM LIKE SHIELDS TO SEND THEM THERE.'
        : copy.body,
      actionLabel: 'NEXT',
      highlight: current.crewSelectedInStep2 ? 'crew_dest_room' : 'crew_card',
      placement: 'top_playfield',
    };
  }
  if (current.step === 3) {
    return {
      enabled: current.enabled,
      phase: current.phase,
      step: 3,
      title: copy.title,
      body: copy.body,
      actionLabel: 'NEXT',
      highlight: 'jump_button',
      placement: 'bottom_playfield',
    };
  }
  if (current.step === 4) {
    if (!ctx.hasLiveEnemy) return null;
    const locked = current.weaponTargetedInStep4 || ctx.hasTargetedWeapon;
    const highlight: TutorialHighlightKind = locked
      ? ctx.isPaused
        ? 'pause_button'
        : 'none'
      : ctx.hasSelectedWeapon
        ? 'enemy_target_room'
        : 'weapon_slot_0';
    const body = locked
      ? 'TARGET LOCKED! PRESS [SPACE] (OR CLICK PLAY) TO RESUME AND CHARGE WEAPONS.'
      : ctx.hasSelectedWeapon
        ? 'WEAPON ARMED! NOW CLICK ENEMY SHIELDS OR WEAPONS ROOM ON THE RIGHT TO LOCK TARGET.'
        : copy.body;
    return {
      enabled: current.enabled,
      phase: current.phase,
      step: 4,
      title: copy.title,
      body,
      actionLabel: 'NEXT',
      highlight,
      placement: 'top_playfield',
    };
  }
  return {
    enabled: current.enabled,
    phase: current.phase,
    step: 5,
    title: copy.title,
    body: copy.body,
    actionLabel: 'DONE',
    highlight: 'airlocks_and_ship',
    placement: 'bottom_playfield',
  };
}
