/**
 * IRON VECTOR (`krunked-ftl`) — Chill, Pixel-Stepped Atmospheric Transition Controller.
 *
 * Pure presentation timing controller (zero DOM / Canvas / WebAudio globals):
 * - Hyperdrive jump (`1.80s` total): spool (`0.50s`) -> warp (`0.50s`) -> deep-space breath (`0.25s`) -> arrival glide (`0.55s`).
 * - Enemy combat entry (`1.00s` total): smooth right-pane slide (`0.65s`) -> shield power-up sweep (`0.35s`).
 * - Slow-motion enemy hull breakup (`1.20s`) prior to gently unfolding the Victory / Scrap Reward modal.
 * - Soft stepped screen crossfades (`0.24s`) and modal unfolds (`0.22s`).
 * - Instant cancel support so `F9` Playtest Drawer warps stay snappy.
 */

import type { HazardKind, ShipRenderSnapshot } from '../contracts';

export const TRANSITION_TIMINGS = {
  jumpSpoolSec: 0.5,
  jumpWarpSec: 0.5,
  jumpBreathSec: 0.25,
  jumpArriveSec: 0.55,
  get jumpTotalSec(): number {
    return this.jumpSpoolSec + this.jumpWarpSec + this.jumpBreathSec + this.jumpArriveSec;
  },
  hangarArriveSec: 0.55,
  enemySlideSec: 0.65,
  enemyShieldSec: 0.35,
  get enemyIntroTotalSec(): number {
    return this.enemySlideSec + this.enemyShieldSec;
  },
  hullBreakupSec: 1.2,
  screenFadeSec: 0.24,
  modalRevealSec: 0.22,
} as const;

export type JumpPhase = 'none' | 'spool' | 'warp' | 'breath' | 'arrive';

export interface HullBreakupSnapshot {
  readonly blueprintId: string;
  readonly displayName: string;
  readonly spriteSlotId: string;
  readonly originX: number;
  readonly originY: number;
  readonly gridCols: number;
  readonly gridRows: number;
  readonly isBoss: boolean;
  readonly seed: number;
}

export interface TransitionRenderState {
  readonly visualTimeSec: number;
  readonly jumpPhase: JumpPhase;
  /** `0..1` normalized progress inside the active jump phase. */
  readonly jumpPhaseT: number;
  /** Integer logical X offset applied to the player vessel during warp / arrival glide. */
  readonly playerOffsetX: number;
  /** Extra thruster overdrive factor `0..1` during hyperdrive spool/warp/braking. */
  readonly playerThrusterBoost: number;
  /** Horizontal pixel star-streak intensity `0..1`. */
  readonly warpStreakIntensity: number;
  /** Stepped dark fade alpha `0..1` from deep-space breath or screen switches. */
  readonly blackoutAlpha: number;
  /** Integer logical X offset applied to the entering hostile vessel (`+260 -> 0`). */
  readonly enemyOffsetX: number;
  /** Enemy shield ellipse power-up sweep `0..1` (`1` = fully powered). */
  readonly enemyShieldChargeT: number;
  /** True while the destination event/store/tree modal should wait for ship arrival to finish. */
  readonly suppressDestinationModal: boolean;
  /** Active slow-motion enemy hull destruction breakup, if any. */
  readonly hullBreakup: {
    readonly snapshot: HullBreakupSnapshot;
    readonly progress: number;
  } | null;
  /** True while Victory reward modal waits behind the hull breakup animation. */
  readonly suppressVictoryModal: boolean;
  /** Stepped `0..1` reveal ratio for the active modal panel. */
  readonly modalRevealT: number;
  /** Integer vertical slide offset `8 -> 0` for the active modal panel. */
  readonly modalOffsetY: number;
  /** Identifier of the modal currently animated. */
  readonly activeModalId: string | null;
}

export interface AudioTransitionHooks {
  onJumpSpool?: (detail: { readonly fromBeaconId: string; readonly toBeaconId?: string; readonly sectorIndex: number }) => void;
  onJumpWarp?: (detail: { readonly sectorIndex: number }) => void;
  onJumpArrive?: (detail: { readonly beaconId: string; readonly sectorIndex: number; readonly hazard: HazardKind }) => void;
  onEnemyArrive?: (detail: { readonly blueprintId: string; readonly displayName: string; readonly isBoss: boolean }) => void;
  onHullBreakup?: (detail: { readonly blueprintId: string; readonly displayName: string; readonly isBoss: boolean }) => void;
  onUiHover?: (detail: { readonly targetId: string }) => void;
  onModalOpen?: (detail: { readonly modalId: string }) => void;
  onTutorialStep?: (detail: { readonly step: number; readonly title: string }) => void;
}

export type TransitionEvent =
  | { readonly type: 'commit_jump' }
  | { readonly type: 'jump_warp'; readonly sectorIndex: number }
  | { readonly type: 'jump_arrive' }
  | { readonly type: 'enemy_intro_done' }
  | { readonly type: 'hull_breakup_done' };

export function quantizeStep(t: number, steps: number): number {
  const clamped = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return Math.round(clamped * steps) / steps;
}

function easeInCubic(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * c;
}

function easeOutCubic(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

export class TransitionController {
  private visualTimeSec = 0;

  private jumpKind: 'none' | 'full' | 'arrive_only' = 'none';
  private jumpElapsedSec = 0;
  private jumpCommitted = false;
  private warpHookSent = false;
  private arriveHookSent = false;
  private jumpSectorIndex = 0;

  private enemyIntroElapsedSec: number | null = null;
  private enemyIntroPendingAfterJump = false;

  private breakupSnapshot: HullBreakupSnapshot | null = null;
  private breakupElapsedSec = 0;

  private screenFadeElapsedSec: number | null = null;

  private activeModalId: string | null = null;
  private modalRevealElapsedSec: number = TRANSITION_TIMINGS.modalRevealSec;

  public get isJumpActive(): boolean {
    return this.jumpKind !== 'none';
  }

  public get isEnemyIntroActive(): boolean {
    return this.enemyIntroElapsedSec !== null || this.enemyIntroPendingAfterJump;
  }

  public get isHullBreakupActive(): boolean {
    return this.breakupSnapshot !== null;
  }

  public get shouldFreezeCombatClock(): boolean {
    return this.jumpKind !== 'none' || this.enemyIntroElapsedSec !== null || this.enemyIntroPendingAfterJump;
  }

  public get isAnyMotionActive(): boolean {
    return (
      this.jumpKind !== 'none' ||
      this.enemyIntroElapsedSec !== null ||
      this.breakupSnapshot !== null ||
      this.screenFadeElapsedSec !== null ||
      this.modalRevealElapsedSec < TRANSITION_TIMINGS.modalRevealSec
    );
  }

  public startFullJump(sectorIndex: number): void {
    this.jumpKind = 'full';
    this.jumpElapsedSec = 0;
    this.jumpCommitted = false;
    this.warpHookSent = false;
    this.arriveHookSent = false;
    this.jumpSectorIndex = sectorIndex;
    this.enemyIntroElapsedSec = null;
    this.enemyIntroPendingAfterJump = false;
    this.breakupSnapshot = null;
    this.activeModalId = null;
  }

  public startArrivalGlide(sectorIndex: number): void {
    this.jumpKind = 'arrive_only';
    this.jumpElapsedSec = 0;
    this.jumpCommitted = true;
    this.warpHookSent = true;
    this.arriveHookSent = true;
    this.jumpSectorIndex = sectorIndex;
    this.screenFadeElapsedSec = 0;
  }

  public startEnemyIntro(): void {
    if (this.jumpKind !== 'none') {
      this.enemyIntroPendingAfterJump = true;
      this.enemyIntroElapsedSec = null;
      return;
    }
    this.enemyIntroPendingAfterJump = false;
    this.enemyIntroElapsedSec = 0;
  }

  public startHullBreakup(enemy: ShipRenderSnapshot, spriteSlotId: string, gridCols: number, gridRows: number, isBoss: boolean, tick: number): void {
    this.breakupSnapshot = {
      blueprintId: enemy.blueprintId,
      displayName: enemy.displayName,
      spriteSlotId,
      originX: enemy.originX,
      originY: enemy.originY,
      gridCols,
      gridRows,
      isBoss,
      seed: (tick * 2654435761) >>> 0,
    };
    this.breakupElapsedSec = 0;
    this.enemyIntroElapsedSec = null;
    this.enemyIntroPendingAfterJump = false;
  }

  public skipHullBreakupIfPastMin(minElapsedSec: number = 0.35): boolean {
    if (!this.breakupSnapshot || this.breakupElapsedSec < minElapsedSec) return false;
    this.breakupSnapshot = null;
    this.breakupElapsedSec = 0;
    this.triggerModalReveal('victory_reward');
    return true;
  }

  public startScreenFade(): void {
    this.screenFadeElapsedSec = 0;
  }

  public syncActiveModal(modalId: string | null): boolean {
    if (modalId === this.activeModalId) return false;
    this.activeModalId = modalId;
    if (modalId !== null) {
      this.modalRevealElapsedSec = 0;
      return true;
    }
    this.modalRevealElapsedSec = TRANSITION_TIMINGS.modalRevealSec;
    return false;
  }

  public triggerModalReveal(modalId: string): void {
    this.activeModalId = modalId;
    this.modalRevealElapsedSec = 0;
  }

  /** Immediately settles all ongoing transitions (used by `F9` Playtest shortcuts and instant debug dispatch). */
  public cancelAll(): void {
    this.jumpKind = 'none';
    this.jumpElapsedSec = 0;
    this.jumpCommitted = false;
    this.warpHookSent = false;
    this.arriveHookSent = false;
    this.enemyIntroElapsedSec = null;
    this.enemyIntroPendingAfterJump = false;
    this.breakupSnapshot = null;
    this.breakupElapsedSec = 0;
    this.screenFadeElapsedSec = null;
    this.modalRevealElapsedSec = TRANSITION_TIMINGS.modalRevealSec;
  }

  public advance(dtSec: number): readonly TransitionEvent[] {
    const dt = dtSec > 0 ? Math.min(0.1, dtSec) : 0;
    this.visualTimeSec += dt;
    const events: TransitionEvent[] = [];

    if (this.jumpKind === 'full') {
      this.jumpElapsedSec += dt;
      const tSpool = TRANSITION_TIMINGS.jumpSpoolSec;
      const tWarp = tSpool + TRANSITION_TIMINGS.jumpWarpSec;
      const tBreathMid = tWarp + TRANSITION_TIMINGS.jumpBreathSec * 0.5;
      const tBreath = tWarp + TRANSITION_TIMINGS.jumpBreathSec;
      const tEnd = TRANSITION_TIMINGS.jumpTotalSec;

      if (!this.warpHookSent && this.jumpElapsedSec >= tSpool) {
        this.warpHookSent = true;
        events.push({ type: 'jump_warp', sectorIndex: this.jumpSectorIndex });
      }
      if (!this.jumpCommitted && this.jumpElapsedSec >= tBreathMid) {
        this.jumpCommitted = true;
        events.push({ type: 'commit_jump' });
      }
      if (!this.arriveHookSent && this.jumpElapsedSec >= tBreath) {
        this.arriveHookSent = true;
        events.push({ type: 'jump_arrive' });
      }
      if (this.jumpElapsedSec >= tEnd) {
        this.jumpKind = 'none';
        this.jumpElapsedSec = 0;
        if (this.enemyIntroPendingAfterJump) {
          this.enemyIntroPendingAfterJump = false;
          this.enemyIntroElapsedSec = 0;
        }
      }
    } else if (this.jumpKind === 'arrive_only') {
      this.jumpElapsedSec += dt;
      if (this.jumpElapsedSec >= TRANSITION_TIMINGS.hangarArriveSec) {
        this.jumpKind = 'none';
        this.jumpElapsedSec = 0;
      }
    }

    if (this.enemyIntroElapsedSec !== null) {
      this.enemyIntroElapsedSec += dt;
      if (this.enemyIntroElapsedSec >= TRANSITION_TIMINGS.enemyIntroTotalSec) {
        this.enemyIntroElapsedSec = null;
        events.push({ type: 'enemy_intro_done' });
      }
    }

    if (this.breakupSnapshot !== null) {
      this.breakupElapsedSec += dt;
      if (this.breakupElapsedSec >= TRANSITION_TIMINGS.hullBreakupSec) {
        this.breakupSnapshot = null;
        this.breakupElapsedSec = 0;
        events.push({ type: 'hull_breakup_done' });
      }
    }

    if (this.screenFadeElapsedSec !== null) {
      this.screenFadeElapsedSec += dt;
      if (this.screenFadeElapsedSec >= TRANSITION_TIMINGS.screenFadeSec) {
        this.screenFadeElapsedSec = null;
      }
    }

    if (this.modalRevealElapsedSec < TRANSITION_TIMINGS.modalRevealSec) {
      this.modalRevealElapsedSec = Math.min(TRANSITION_TIMINGS.modalRevealSec, this.modalRevealElapsedSec + dt);
    }

    return events;
  }

  public getRenderState(): TransitionRenderState {
    let jumpPhase: JumpPhase = 'none';
    let jumpPhaseT = 0;
    let playerOffsetX = 0;
    let playerThrusterBoost = 0;
    let warpStreakIntensity = 0;
    let blackoutAlpha = 0;

    if (this.jumpKind === 'full') {
      const e = this.jumpElapsedSec;
      const dSpool = TRANSITION_TIMINGS.jumpSpoolSec;
      const dWarp = TRANSITION_TIMINGS.jumpWarpSec;
      const dBreath = TRANSITION_TIMINGS.jumpBreathSec;
      const dArrive = TRANSITION_TIMINGS.jumpArriveSec;

      if (e < dSpool) {
        jumpPhase = 'spool';
        jumpPhaseT = e / dSpool;
        playerOffsetX = -Math.round(easeOutCubic(jumpPhaseT) * 5);
        playerThrusterBoost = 0.25 + 0.6 * jumpPhaseT;
        warpStreakIntensity = 0.14 * jumpPhaseT;
      } else if (e < dSpool + dWarp) {
        jumpPhase = 'warp';
        jumpPhaseT = (e - dSpool) / dWarp;
        playerOffsetX = -5 + Math.round(easeInCubic(jumpPhaseT) * 485);
        playerThrusterBoost = 1;
        warpStreakIntensity = 0.14 + 0.86 * Math.sin(Math.min(1, jumpPhaseT * 1.15) * (Math.PI * 0.5));
        if (jumpPhaseT > 0.72) {
          blackoutAlpha = Math.max(blackoutAlpha, quantizeStep((jumpPhaseT - 0.72) / 0.28, 4) * 0.35);
        }
      } else if (e < dSpool + dWarp + dBreath) {
        jumpPhase = 'breath';
        jumpPhaseT = (e - dSpool - dWarp) / dBreath;
        playerOffsetX = jumpPhaseT < 0.5 ? 520 : -340;
        playerThrusterBoost = 0.4;
        warpStreakIntensity = 1 - Math.abs(jumpPhaseT - 0.5) * 0.7;
        const bell = 1 - Math.abs(jumpPhaseT - 0.5) * 2;
        blackoutAlpha = Math.max(blackoutAlpha, quantizeStep(0.35 + bell * 0.65, 5));
      } else {
        jumpPhase = 'arrive';
        jumpPhaseT = Math.min(1, (e - dSpool - dWarp - dBreath) / dArrive);
        playerOffsetX = -Math.round((1 - easeOutCubic(jumpPhaseT)) * 320);
        playerThrusterBoost = Math.max(0, (1 - jumpPhaseT) * 0.75);
        warpStreakIntensity = Math.max(0, (1 - easeOutCubic(jumpPhaseT)) * 0.85);
        if (jumpPhaseT < 0.28) {
          blackoutAlpha = Math.max(blackoutAlpha, quantizeStep(1 - jumpPhaseT / 0.28, 4) * 0.35);
        }
      }
    } else if (this.jumpKind === 'arrive_only') {
      jumpPhase = 'arrive';
      jumpPhaseT = Math.min(1, this.jumpElapsedSec / TRANSITION_TIMINGS.hangarArriveSec);
      playerOffsetX = -Math.round((1 - easeOutCubic(jumpPhaseT)) * 280);
      playerThrusterBoost = Math.max(0, (1 - jumpPhaseT) * 0.65);
      warpStreakIntensity = Math.max(0, (1 - easeOutCubic(jumpPhaseT)) * 0.45);
    }

    if (this.screenFadeElapsedSec !== null) {
      const fadeT = Math.min(1, this.screenFadeElapsedSec / TRANSITION_TIMINGS.screenFadeSec);
      blackoutAlpha = Math.max(blackoutAlpha, quantizeStep(1 - fadeT, 5) * 0.85);
    }

    let enemyOffsetX = 0;
    let enemyShieldChargeT = 1;
    if (this.enemyIntroPendingAfterJump) {
      enemyOffsetX = 270;
      enemyShieldChargeT = 0;
    } else if (this.enemyIntroElapsedSec !== null) {
      const ee = this.enemyIntroElapsedSec;
      if (ee < TRANSITION_TIMINGS.enemySlideSec) {
        const st = ee / TRANSITION_TIMINGS.enemySlideSec;
        enemyOffsetX = Math.round((1 - easeOutCubic(st)) * 260);
        enemyShieldChargeT = 0;
      } else {
        const shT = (ee - TRANSITION_TIMINGS.enemySlideSec) / TRANSITION_TIMINGS.enemyShieldSec;
        enemyOffsetX = 0;
        enemyShieldChargeT = quantizeStep(shT, 7);
      }
    }

    const rawModalT =
      TRANSITION_TIMINGS.modalRevealSec > 0
        ? Math.min(1, this.modalRevealElapsedSec / TRANSITION_TIMINGS.modalRevealSec)
        : 1;
    const modalRevealT = quantizeStep(rawModalT, 6);
    const modalOffsetY = Math.round((1 - modalRevealT) * 8);

    return {
      visualTimeSec: this.visualTimeSec,
      jumpPhase,
      jumpPhaseT,
      playerOffsetX,
      playerThrusterBoost,
      warpStreakIntensity,
      blackoutAlpha,
      enemyOffsetX,
      enemyShieldChargeT,
      suppressDestinationModal: this.jumpKind !== 'none' && this.jumpCommitted,
      hullBreakup: this.breakupSnapshot
        ? {
            snapshot: this.breakupSnapshot,
            progress: Math.min(1, this.breakupElapsedSec / TRANSITION_TIMINGS.hullBreakupSec),
          }
        : null,
      suppressVictoryModal: this.breakupSnapshot !== null,
      modalRevealT,
      modalOffsetY,
      activeModalId: this.activeModalId,
    };
  }
}

export const IDLE_TRANSITION_RENDER_STATE: TransitionRenderState = {
  visualTimeSec: 0,
  jumpPhase: 'none',
  jumpPhaseT: 0,
  playerOffsetX: 0,
  playerThrusterBoost: 0,
  warpStreakIntensity: 0,
  blackoutAlpha: 0,
  enemyOffsetX: 0,
  enemyShieldChargeT: 1,
  suppressDestinationModal: false,
  hullBreakup: null,
  suppressVictoryModal: false,
  modalRevealT: 1,
  modalOffsetY: 0,
  activeModalId: null,
};
