/**
 * IRON VECTOR (`krunked-ftl`) — Maps Pass 5A's `AudioTransitionHooks` onto built-in ASMR foley.
 *
 * Hooks fire when the app *decides* something; foley has to land when the player *sees* it. This holds just
 * enough timing state to bridge the two, and to keep a mouse sweep from machine-gunning hover ticks.
 */

import { TRANSITION_TIMINGS, type AudioTransitionHooks } from '../app/transitions';
import type { SfxCue } from './director';
import type { SfxId } from './sfxEngine';

export type AudioTransitionHookName = keyof AudioTransitionHooks;
export type AudioTransitionDetail<K extends AudioTransitionHookName> = Parameters<NonNullable<AudioTransitionHooks[K]>>[0];

const HOOK_SFX: Readonly<Record<AudioTransitionHookName, SfxId>> = {
  onJumpSpool: 'jump_spool',
  onJumpWarp: 'jump_warp',
  onJumpArrive: 'jump_arrive',
  onEnemyArrive: 'enemy_arrive',
  onHullBreakup: 'hull_breakup',
  onUiHover: 'ui_hover',
  onModalOpen: 'modal_open',
  onTutorialStep: 'tutorial_step',
};

const HOVER_THROTTLE_SEC = 0.14;
const BOSS_SEMITONES = -4;

export class TransitionFoley {
  /** When the current spool-up finishes sounding. */
  private spoolEndsAt = 0;
  /** When the current jump's arrival glide ends, i.e. when a hostile at the destination starts sliding in. */
  private jumpEndsAt = 0;
  private nextHoverAt = 0;

  /** Resolves a hook fired at audio time `now`, or `null` when throttled. */
  public cueFor<K extends AudioTransitionHookName>(hook: K, detail: AudioTransitionDetail<K>, now: number): SfxCue | null {
    const id = HOOK_SFX[hook];
    switch (hook) {
      case 'onJumpSpool':
        this.spoolEndsAt = now + TRANSITION_TIMINGS.jumpSpoolSec;
        return { id };
      case 'onJumpWarp':
        this.jumpEndsAt = now + TRANSITION_TIMINGS.jumpTotalSec - TRANSITION_TIMINGS.jumpSpoolSec;
        return { id };
      case 'onJumpArrive':
        // The Hangar launch fires spool and arrival on the same frame
        return { id, delaySec: Math.max(0, this.spoolEndsAt - now) };
      case 'onEnemyArrive':
        return {
          id,
          side: 'enemy',
          delaySec: Math.max(0, this.jumpEndsAt - now),
          semitones: (detail as AudioTransitionDetail<'onEnemyArrive'>).isBoss ? BOSS_SEMITONES : 0,
        };
      case 'onHullBreakup':
        return { id, side: 'enemy', semitones: (detail as AudioTransitionDetail<'onHullBreakup'>).isBoss ? BOSS_SEMITONES : 0 };
      case 'onUiHover': {
        if (now < this.nextHoverAt) return null;
        this.nextHoverAt = now + HOVER_THROTTLE_SEC;
        // Crossing the deck is incidental; pointing at a control is deliberate
        const onDeck = /^(room|door):\w+/.test((detail as AudioTransitionDetail<'onUiHover'>).targetId);
        return { id, intensity: onDeck ? 0 : 1 };
      }
      default:
        return { id };
    }
  }
}
