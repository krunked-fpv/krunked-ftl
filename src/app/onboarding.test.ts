import { describe, expect, it } from 'vitest';
import { GameAudio, type AudioTransitionHookName } from '../audio/gameAudio';
import { resolveHoverTooltip } from '../render/tooltips';
import { DEFAULT_AUDIO_SETTINGS } from '../audio/settings';
import { getActiveSystemColumnRects, getWeaponTrayRects } from '../render/hitTest';
import { canPlayerOpenJumpMap, createInitialSimState, stepSim } from '../sim';
import { TRANSITION_TIMINGS, TransitionController } from './transitions';
import {
  TUTORIAL_STORAGE_KEY,
  advanceTutorialStep,
  beginTutorialForNewVoyage,
  createTutorialState,
  notifyTutorialCrewOrdered,
  notifyTutorialCrewSelected,
  notifyTutorialEnemyArrived,
  notifyTutorialJumpInitiated,
  notifyTutorialPowerAdjusted,
  notifyTutorialUnpausedInCombat,
  notifyTutorialWeaponTargeted,
  setTutorialEnabled,
  skipTutorial,
  type OnboardingStorageLike,
} from './tutorial';

function memoryStorage(): OnboardingStorageLike & { readonly map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe('Pass 5A — Calm Flow & Ship Upgrade Sim Commands', () => {
  it('launches from Hangar onto a peaceful enemy-free Sector 1 Beacon 0 ready to jump', () => {
    const title = createInitialSimState(42, 'standard', 'vanguard_a', 'title');
    expect(title.mode).toBe('title');
    expect(title.enemy).toBeNull();

    const hangar = stepSim(title, [{ type: 'open_hangar' }], false).state;
    expect(hangar.mode).toBe('hangar');

    const launched = stepSim(hangar, [{ type: 'launch_hangar_ship' }], false).state;
    expect(launched.mode).toBe('combat');
    expect(launched.sectorIndex).toBe(0);
    expect(launched.encounterIndex).toBe(0);
    expect(launched.enemy).toBeNull();
    expect(launched.hazard).toBe('none');
    expect(canPlayerOpenJumpMap(launched)).toBe(true);
  });

  it('allows reactor, system, and cargo management via Ship Upgrades when safe and blocks spending mid-combat', () => {
    const safe = {
      ...createInitialSimState(7, 'standard', 'vanguard_a', 'combat', true),
      scrap: 200,
      cargoWeaponIds: ['anvil_cannon_1'],
    };
    const opened = stepSim(safe, [{ type: 'open_ship_upgrade' }], false).state;
    expect(opened.mode).toBe('ship_upgrade');

    const baseReactor = opened.player.reactorTotal;
    const upgReactor = stepSim(opened, [{ type: 'upgrade_player_reactor' }], false).state;
    expect(upgReactor.player.reactorTotal).toBe(baseReactor + 1);
    expect(upgReactor.scrap).toBeLessThan(opened.scrap);

    const baseEngines = upgReactor.player.systems.find((s) => s.id === 'engines')!.level;
    const upgEngines = stepSim(upgReactor, [{ type: 'upgrade_player_system', systemId: 'engines' }], false).state;
    expect(upgEngines.player.systems.find((s) => s.id === 'engines')!.level).toBe(baseEngines + 1);

    const mounted = stepSim(upgEngines, [{ type: 'equip_cargo_weapon', cargoIndex: 0 }], false).state;
    expect(mounted.cargoWeaponIds).toHaveLength(0);
    expect(mounted.player.weapons.some((w) => w.blueprintId === 'anvil_cannon_1')).toBe(true);

    // Blocked while facing a live hostile
    const fighting = { ...createInitialSimState(7, 'standard', 'vanguard_a', 'combat'), scrap: 200 };
    const blocked = stepSim(fighting, [{ type: 'upgrade_player_reactor' }], false).state;
    expect(blocked.player.reactorTotal).toBe(fighting.player.reactorTotal);
    expect(blocked.scrap).toBe(200);
  });
});

describe('Pass 5A — Guided First-Jump Tutorial State Machine', () => {
  it('defaults ON for first run, progresses through steps 1-5 with first-combat auto-pause, and persists skip', () => {
    const store = memoryStorage();
    let t = createTutorialState(store);
    expect(t.enabled).toBe(true);

    t = beginTutorialForNewVoyage(t);
    expect(t.step).toBe(1);

    t = notifyTutorialPowerAdjusted(t);
    expect(t.step).toBe(2);

    t = notifyTutorialCrewSelected(t);
    expect(t.crewSelectedInStep2).toBe(true);
    t = notifyTutorialCrewOrdered(t);
    expect(t.step).toBe(3);

    t = notifyTutorialJumpInitiated(t);
    expect(t.phase).toBe('awaiting_combat');
    expect(t.step).toBeNull();

    const arrived = notifyTutorialEnemyArrived(t);
    expect(arrived.shouldAutoPause).toBe(true);
    expect(arrived.enteredStep4).toBe(true);
    t = arrived.next;
    expect(t.step).toBe(4);

    // Unpausing before targeting stays on Step 4
    expect(notifyTutorialUnpausedInCombat(t).step).toBe(4);
    t = notifyTutorialWeaponTargeted(t);
    t = notifyTutorialUnpausedInCombat(t);
    expect(t.step).toBe(5);

    t = advanceTutorialStep(t);
    expect(t.phase).toBe('done');

    const skipped = skipTutorial(beginTutorialForNewVoyage(setTutorialEnabled(t, true, store)), store);
    expect(skipped.enabled).toBe(false);
    expect(skipped.phase).toBe('skipped');
    expect(store.map.get(TUTORIAL_STORAGE_KEY)).toBe('0');
  });
});

describe('Pass 5A — Transition Timings, Tooltips & Audio Transition Hooks', () => {
  it('runs the full 1.80s jump sequence across spool, warp, breath commit, and arrival glide', () => {
    expect(TRANSITION_TIMINGS.jumpTotalSec).toBeCloseTo(1.8, 5);
    const tc = new TransitionController();
    const seenPhases = new Set<string>();
    const emitted: string[] = [];

    tc.startFullJump(0);
    for (let i = 0; i < 40; i += 1) {
      seenPhases.add(tc.getRenderState().jumpPhase);
      for (const ev of tc.advance(0.05)) {
        emitted.push(ev.type);
      }
    }
    expect(Array.from(seenPhases)).toEqual(expect.arrayContaining(['spool', 'warp', 'breath', 'arrive']));
    expect(emitted).toEqual(['jump_warp', 'commit_jump', 'jump_arrive']);
    expect(tc.isJumpActive).toBe(false);
  });

  it('freezes combat during 1.00s enemy arrival intro and supports hull breakup + instant cancel', () => {
    const stepBy = (tc: TransitionController, sec: number): string[] => {
      const out: string[] = [];
      const steps = Math.round(sec / 0.05);
      for (let i = 0; i < steps; i += 1) {
        for (const ev of tc.advance(0.05)) out.push(ev.type);
      }
      return out;
    };
    const tc = new TransitionController();
    tc.startEnemyIntro();
    expect(tc.shouldFreezeCombatClock).toBe(true);
    stepBy(tc, 0.4);
    expect(tc.getRenderState().enemyOffsetX).toBeGreaterThan(0);
    expect(tc.getRenderState().enemyShieldChargeT).toBe(0);
    stepBy(tc, 0.4);
    expect(tc.getRenderState().enemyOffsetX).toBe(0);
    expect(tc.getRenderState().enemyShieldChargeT).toBeGreaterThan(0);
    expect(tc.getRenderState().enemyShieldChargeT).toBeLessThan(1);
    const doneEvents = stepBy(tc, 0.25);
    expect(doneEvents).toContain('enemy_intro_done');
    expect(tc.shouldFreezeCombatClock).toBe(false);

    const s = createInitialSimState(9, 'standard', 'vanguard_a', 'combat');
    tc.startHullBreakup(s.enemy!, 'hull_enemy_fighter', 6, 5, false, 10);
    expect(tc.isHullBreakupActive).toBe(true);
    expect(tc.skipHullBreakupIfPastMin(0.35)).toBe(false);
    stepBy(tc, 0.4);
    expect(tc.skipHullBreakupIfPastMin(0.35)).toBe(true);

    tc.startFullJump(1);
    tc.cancelAll();
    expect(tc.isJumpActive).toBe(false);
  });

  it('resolves contextual hover tooltips for systems and weapon cards', () => {
    const state = createInitialSimState(5, 'standard', 'vanguard_a', 'combat');
    const audioHud = {
      ...DEFAULT_AUDIO_SETTINGS,
      status: 'locked' as const,
      debugLine: 'LOCKED',
      sceneLabel: 'AUTO',
      moodLabel: 'AUTO',
      hazardLabel: 'OFF',
    };
    const baseOpts = {
      pointerInside: true,
      helpOpen: false,
      hoveredDoorId: null,
      hoveredPlayerRoomId: null,
      hoveredEnemyRoomId: null,
      draggingCrew: false,
      jumpActive: false,
    };
    const shd = getActiveSystemColumnRects(state.player)[0]!;
    const sysTip = resolveHoverTooltip(state, shd.rect.x + 4, shd.rect.y + 4, audioHud, baseOpts);
    expect(sysTip?.title).toBe('SHIELDS');
    expect(sysTip?.lines.some((l) => l.text.includes('L-CLICK'))).toBe(true);

    const w0 = getWeaponTrayRects().slots[0]!;
    const wTip = resolveHoverTooltip(state, w0.x + 4, w0.y + 4, audioHud, baseOpts);
    expect(wTip?.title).toContain('PULSE REPEATER');
    expect(wTip?.lines.some((l) => l.text.includes('CTRL+CLICK'))).toBe(true);
  });

  it('emits all 8 transition audio hooks safely', () => {
    const audio = new GameAudio({ createContext: () => null, storage: null });
    const fired: AudioTransitionHookName[] = [];
    audio.setTransitionHooks({
      onJumpSpool: () => fired.push('onJumpSpool'),
      onJumpWarp: () => fired.push('onJumpWarp'),
      onJumpArrive: () => fired.push('onJumpArrive'),
      onEnemyArrive: () => fired.push('onEnemyArrive'),
      onHullBreakup: () => fired.push('onHullBreakup'),
      onUiHover: () => fired.push('onUiHover'),
      onModalOpen: () => fired.push('onModalOpen'),
      onTutorialStep: () => fired.push('onTutorialStep'),
    });
    audio.emitTransition('onJumpSpool', { fromBeaconId: 's0_b0', toBeaconId: 's0_b1', sectorIndex: 0 });
    audio.emitTransition('onJumpWarp', { sectorIndex: 0 });
    audio.emitTransition('onJumpArrive', { beaconId: 's0_b1', sectorIndex: 0, hazard: 'none' });
    audio.emitTransition('onEnemyArrive', { blueprintId: 'corsair_raider', displayName: 'Corsair Raider', isBoss: false });
    audio.emitTransition('onHullBreakup', { blueprintId: 'corsair_raider', displayName: 'Corsair Raider', isBoss: false });
    audio.emitTransition('onUiHover', { targetId: 'sys:shields' });
    audio.emitTransition('onModalOpen', { modalId: 'sector_map' });
    audio.emitTransition('onTutorialStep', { step: 1, title: 'REACTOR POWER' });

    expect(fired).toEqual([
      'onJumpSpool',
      'onJumpWarp',
      'onJumpArrive',
      'onEnemyArrive',
      'onHullBreakup',
      'onUiHover',
      'onModalOpen',
      'onTutorialStep',
    ]);
    expect(audio.getSnapshot().lastTransitionHook).toBe('onTutorialStep');
  });
});
