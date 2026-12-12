/**
 * IRON VECTOR (`krunked-ftl`) — Playable Dual-Ship Vertical Slice Entrypoint.
 *
 * Locks the logical framebuffer permanently to `hiScale = 1` across the two native `1x`
 * pixel-grid presets (`768x432` Wide default, `640x360` Classic) with pixel-sharp fit or
 * strict `1x..6x` integer CSS display scaling, `imageSmoothingEnabled = false`, a fixed
 * `60 Hz` deterministic simulation step (`SIM_CLOCK`), Video & Audio Settings (`O`), live
 * pointer & keyboard controls, resting gamepad drift suppression, immediate post-`F9`/`Esc`
 * targeting recovery, and a debug inspection hook.
 */

import {
  consumeRenderBudget,
  createFramePacer,
  resetFramePacer,
} from './app/framePacer';
import {
  createInputGuard,
  filterGamepadMove,
  recordMousePointerMove,
  syncDrawerCapture,
  type GamepadLike,
} from './app/inputGuard';
import {
  TransitionController,
  type AudioTransitionHooks,
  type TransitionRenderState,
} from './app/transitions';
import {
  TUTORIAL_STEP_COPY,
  advanceTutorialStep,
  beginTutorialForNewVoyage,
  buildTutorialViewState,
  createTutorialState,
  notifyTutorialCrewOrdered,
  notifyTutorialCrewSelected,
  notifyTutorialEnemyArrived,
  notifyTutorialJumpInitiated,
  notifyTutorialPowerAdjusted,
  notifyTutorialUnpausedInCombat,
  notifyTutorialWeaponTargeted,
  setAutoPauseOnEnemy,
  setTutorialEnabled,
  skipTutorial,
  type TutorialControllerState,
} from './app/tutorial';
import {
  loadVideoSettings,
  saveVideoSettings,
  type VideoSettings,
} from './app/videoSettings';
import { getLoadedSpriteCount, loadAtlases } from './assets/atlasLoader';
import { GameAudio, type AudioSnapshot } from './audio/gameAudio';
import { AUDIO_LEVEL_MAX, type AudioLevel } from './audio/settings';
import {
  DISPLAY_CONTRACT,
  PLAYTEST_DRAWER_HOTKEY,
  SIM_CLOCK,
  SPECIES_SPECS,
  computeDisplayScale,
  computeIntegerScale,
  computeViewportShipShifts,
  getHudLayoutForPreset,
  interpolateCoord,
  type ActiveSimSpeed,
  type DisplayScaleMode,
  type DisplayScaleResult,
  type FpsCapOption,
  type HudLayoutSpec,
  type Point2,
  type SpeciesId,
  type ViewportPresetId,
} from './contracts';
import {
  renderGameFrame,
  sampleInterpolatedRenderState,
  type InterpolatedRenderFrameSample,
  type RenderUiOverlayState,
} from './render/atlasRenderer';
import { resetHoneyVfxCache } from './render/honeyVfx';
import {
  getActiveSystemColumnRects,
  getAirlockControlRects,
  getAllOwnedPlayerCrew,
  getBatteryButtonRect,
  getBeaconBriefingLayout,
  getCrewCardRects,
  getCrewStationButtonRects,
  getDefeatModalRects,
  getDroneTrayRects,
  getEventModalLayout,
  getFpsCapChipRect,
  getHangarHeaderExtras,
  getHangarScreenLayout,
  getHelpModalLayout,
  getJumpButtonRect,
  getPlaytestDrawerLayout,
  getPrismLockdownBannerRect,
  getRunVictoryLayout,
  getSectorMapModalRects,
  getSectorTreeModalLayout,
  getSettingsModalLayout,
  getShipUpgradeModalLayout,
  getSpeedChipRects,
  getStoreModalLayout,
  getSurrenderModalLayout,
  getTitleScreenLayout,
  getTopBarHelpButtonRect,
  getTopBarScrapClickRect,
  getTopBarSettingsButtonRect,
  getTopBarShipButtonRect,
  getTutorialStripLayout,
  getVictoryModalRects,
  getWeaponTrayRects,
  hitTestAudioControl,
  hitTestDoor,
  hitTestMindControlTarget,
  hitTestPlayerCrewOnDeck,
  hitTestRoom,
  hitTestSectorBeacon,
  hitTestSectorTreeNode,
  pointInRect,
  type PlaytestDrawerButtonId,
  type ShipUpgradeTabId,
} from './render/hitTest';
import { resolveHoverTooltip, type HoverTooltipSpec } from './render/tooltips';
import {
  PLAYER_HULL_POOL,
  canPlayerOpenJumpMap,
  createInitialSimState,
  getFlagshipPhaseFromBlueprintId,
  getHullBlueprint,
  getWeaponBlueprint,
  hashSimState,
  hasUsableFuelStore,
  stepSim,
  type SimState,
  type Wave1Command,
} from './sim';

interface IronVectorDebugHandle {
  getSnapshot(): {
    readonly state: SimState;
    readonly hash: string;
    readonly ui: RenderUiOverlayState;
    readonly targetingActive: boolean;
    readonly pointerMoveCount: number;
    readonly suppressedDriftSamples: number;
    readonly atlasLoaded: boolean;
    readonly spriteCount: number;
    readonly canvasWidth: number;
    readonly canvasHeight: number;
    readonly cssWidth: number;
    readonly cssHeight: number;
    readonly integerScale: number;
    readonly scaleMode: DisplayScaleMode;
    readonly viewportPreset: ViewportPresetId;
    readonly showPerfBadge: boolean;
    readonly video: VideoSettings;
    readonly hiScale: number;
    readonly fpsCap: FpsCapOption;
    readonly lastAlpha: number;
    readonly renderFrameCount: number;
    readonly renderFrame: InterpolatedRenderFrameSample;
    readonly audio: AudioSnapshot;
    readonly transition: TransitionRenderState;
    readonly tutorial: TutorialControllerState;
    readonly helpOpen: boolean;
    readonly settingsOpen: boolean;
    readonly briefingVisible: boolean;
    readonly hoverTooltip: HoverTooltipSpec | null;
  };
  dispatch(command: Wave1Command): void;
  setFpsCap(cap: FpsCapOption): void;
  setVideoSettings(patch: Partial<VideoSettings>): void;
  toggleSettingsModal(): void;
  setTransitionHooks(hooks: AudioTransitionHooks): void;
  advanceTransitionMs(ms: number): void;
  stepTicks(count: number): void;
  pollGamepads(): { readonly dx: number; readonly dy: number; readonly active: boolean };
}

interface KrunkedQaTelemetry {
  readonly hp: number;
  readonly maxHp: number;
  readonly hull: number;
  readonly maxHull: number;
  readonly crewHp: number;
  readonly crewAlive: number;
  readonly enemyHull: number | null;
  readonly enemyMaxHull: number | null;
  readonly sector: number;
  readonly sectorIndex: number;
  readonly beacon: string;
  readonly encounterIndex: number;
  readonly screen: SimState['mode'];
  readonly phase: string;
  readonly activeModal: string | null;
  readonly paused: boolean;
  readonly speed: number;
  readonly tick: number;
  readonly renderFps: number;
  readonly simHz: number;
  readonly consoleErrorCount: number;
  readonly tutorialPhase: TutorialControllerState['phase'];
  readonly tutorialStep: TutorialControllerState['step'];
  readonly audioScene: string | null;
  readonly audioMuffled: boolean | null;
}

declare global {
  interface Window {
    __IRON_VECTOR__?: IronVectorDebugHandle;
    __KRUNKED_QA__?: Readonly<KrunkedQaTelemetry>;
  }
}

const SPEED_LADDER: readonly ActiveSimSpeed[] = [0.5, 1, 2];
const FPS_CAP_STORAGE_KEY = 'iron_vector_fps_cap';

function loadInitialFpsCap(): FpsCapOption {
  try {
    const raw = window.localStorage.getItem(FPS_CAP_STORAGE_KEY);
    if (raw === 'uncapped') return 'uncapped';
    if (raw !== null) {
      const parsed = Number(raw);
      if ((SIM_CLOCK.allowedFpsCaps as readonly (number | string)[]).includes(parsed)) {
        return parsed as FpsCapOption;
      }
    }
  } catch {
    // Ignore restricted storage contexts.
  }
  return 'uncapped';
}

function saveFpsCap(cap: FpsCapOption): void {
  try {
    window.localStorage.setItem(FPS_CAP_STORAGE_KEY, String(cap));
  } catch {
    // Ignore restricted storage contexts.
  }
}

function cycleFpsCap(current: FpsCapOption): FpsCapOption {
  const ladder = SIM_CLOCK.allowedFpsCaps;
  const idx = ladder.indexOf(current);
  return ladder[(idx + 1 + ladder.length) % ladder.length] ?? 'uncapped';
}

function createBrowserAudio(): GameAudio {
  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Ignore restricted storage contexts.
  }
  return new GameAudio({
    storage,
    createContext: () => {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      return Ctor ? new Ctor() : null;
    },
  });
}

/** Creates/resumes audio only from gestures the browser counts as activation, so autoplay policy never warns. */
function installAudioUnlock(audio: GameAudio): void {
  const unlock = (): void => {
    if (navigator.userActivation?.hasBeenActive === false) return;
    audio.unlock();
  };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const) {
    window.addEventListener(type, unlock, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => audio.setHidden(document.hidden));
}

function readConnectedGamepads(): readonly (GamepadLike | null)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  try {
    const pads = navigator.getGamepads();
    return pads ? Array.from(pads) : [];
  } catch {
    return [];
  }
}

function safeExitPointerLock(): void {
  if (typeof document !== 'undefined' && document.pointerLockElement && typeof document.exitPointerLock === 'function') {
    try {
      document.exitPointerLock();
    } catch {
      // Ignore user-gesture errors if pointer lock was already released.
    }
  }
}

function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.fullscreenEnabled && typeof document.documentElement?.requestFullscreen === 'function');
}

function isFullscreenActive(): boolean {
  return typeof document !== 'undefined' && Boolean(document.fullscreenElement);
}

function toggleBrowserFullscreen(): void {
  if (typeof document === 'undefined') return;
  try {
    if (document.fullscreenElement) {
      if (typeof document.exitFullscreen === 'function') {
        void document.exitFullscreen().catch(() => {});
      }
    } else if (document.fullscreenEnabled && typeof document.documentElement?.requestFullscreen === 'function') {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
  } catch {
    // Graceful fallback when fullscreen API is blocked or unsupported.
  }
}

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  canvas.width = DISPLAY_CONTRACT.logicalWidth;
  canvas.height = DISPLAY_CONTRACT.logicalHeight;
  canvas.dataset.atlasLoaded = 'false';
  canvas.dataset.spriteCount = '0';
  canvas.dataset.hiScale = String(DISPLAY_CONTRACT.hiScale);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = DISPLAY_CONTRACT.imageSmoothingEnabled;

  let storage: Storage | null = null;
  try {
    storage = window.localStorage;
  } catch {
    // Ignore restricted storage contexts.
  }
  let videoSettings: VideoSettings = loadVideoSettings(storage);
  let activeLayout: HudLayoutSpec = getHudLayoutForPreset(videoSettings.viewportPreset);

  let currentScale: DisplayScaleResult = computeDisplayScale(
    window.innerWidth,
    window.innerHeight,
    activeLayout.viewport.w,
    activeLayout.viewport.h,
    videoSettings.scaleMode,
  );
  const applyViewportAndScale = (): void => {
    activeLayout = getHudLayoutForPreset(videoSettings.viewportPreset);
    const logicalW = activeLayout.viewport.w;
    const logicalH = activeLayout.viewport.h;
    if (canvas.width !== logicalW || canvas.height !== logicalH) {
      canvas.width = logicalW;
      canvas.height = logicalH;
      ctx.imageSmoothingEnabled = DISPLAY_CONTRACT.imageSmoothingEnabled;
    }
    if (videoSettings.scaleMode === 'integer') {
      const intScale = computeIntegerScale(window.innerWidth, window.innerHeight, logicalW, logicalH);
      currentScale = {
        mode: 'integer',
        scale: intScale.scale,
        cssWidth: intScale.cssWidth,
        cssHeight: intScale.cssHeight,
        label: `${intScale.scale}X`,
      };
    } else {
      currentScale = computeDisplayScale(window.innerWidth, window.innerHeight, logicalW, logicalH, 'fit');
    }
    canvas.style.width = `${currentScale.cssWidth}px`;
    canvas.style.height = `${currentScale.cssHeight}px`;
    canvas.dataset.integerScale = String(currentScale.scale);
    canvas.dataset.scaleMode = videoSettings.scaleMode;
    canvas.dataset.viewportPreset = videoSettings.viewportPreset;
    canvas.dataset.showPerfBadge = videoSettings.showPerfBadge ? 'true' : 'false';
  };
  applyViewportAndScale();
  window.addEventListener('resize', applyViewportAndScale);
  document.addEventListener('fullscreenchange', () => {
    applyViewportAndScale();
    uiDirty = true;
  });

  let state: SimState = createInitialSimState(0x51a7f00d, 'standard', 'vanguard_a', 'title');
  let atlasLoaded = false;
  const guard = createInputGuard();
  const transitions = new TransitionController();
  let tutorial: TutorialControllerState = createTutorialState(storage);
  let helpOpen = false;
  let helpAutoPausedCombat = false;
  let settingsOpen = false;
  let settingsAutoPausedCombat = false;
  let briefingVisible = false;
  let shipUpgradeTab: ShipUpgradeTabId = 'systems';
  let pendingJumpCommand: Wave1Command | null = null;
  let currentTooltip: HoverTooltipSpec | null = null;
  let lastHoverTargetId: string | null = null;
  let pendingCrewDragId: string | null = null;
  let pendingDragOrigin: Point2 | null = null;
  let draggingCrewIds: readonly string[] = [];
  let beamDragStart: Point2 | null = null;
  let hoveredEnemyRoomId: number | null = null;
  let hoveredPlayerRoomId: number | null = null;
  let hoveredDoorId: number | null = null;
  let renderFps = 60;
  let simHz: number = SIM_CLOCK.tickHz;
  let consoleErrorCount = 0;
  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]): void => {
    consoleErrorCount += 1;
    origConsoleError(...args);
  };
  window.addEventListener('error', () => {
    consoleErrorCount += 1;
  });
  window.addEventListener('unhandledrejection', () => {
    consoleErrorCount += 1;
  });
  let fpsCap: FpsCapOption = loadInitialFpsCap();
  const framePacer = createFramePacer();
  let framesInWindow = 0;
  let ticksInWindow = 0;
  let renderFrameCount = 0;
  let telemetryStartMs = performance.now();
  let lastAlpha = 1;
  let uiDirty = true;
  let lastRenderSample: InterpolatedRenderFrameSample = sampleInterpolatedRenderState(state, 1, activeLayout);
  const commandQueue: Wave1Command[] = [];
  const audio = createBrowserAudio();
  installAudioUnlock(audio);
  canvas.dataset.fpsCap = String(fpsCap);

  const setFpsCap = (cap: FpsCapOption): void => {
    if (!(SIM_CLOCK.allowedFpsCaps as readonly (number | string)[]).includes(cap)) return;
    fpsCap = cap;
    resetFramePacer(framePacer);
    canvas.dataset.fpsCap = String(cap);
    saveFpsCap(cap);
    uiDirty = true;
  };

  const setVideoSettings = (patch: Partial<VideoSettings>): void => {
    videoSettings = { ...videoSettings, ...patch };
    saveVideoSettings(storage, videoSettings);
    applyViewportAndScale();
    guard.pointerX = Math.max(0, Math.min(activeLayout.viewport.w - 1, guard.pointerX));
    guard.pointerY = Math.max(0, Math.min(activeLayout.viewport.h - 1, guard.pointerY));
    refreshHoverTargets();
    applyCursorStyle();
    uiDirty = true;
  };

  const getActiveTutorialView = () =>
    buildTutorialViewState(tutorial, {
      screenMode: state.mode,
      hasLiveEnemy: Boolean(state.enemy && state.enemy.hull > 0),
      hasSelectedWeapon: state.selectedWeaponSlot !== null,
      hasTargetedWeapon: state.player.weapons.some((w) => w.powered && w.targetRoomId !== null),
      isPaused: state.paused,
      overlayBlocking:
        state.playtest.visible ||
        helpOpen ||
        settingsOpen ||
        Boolean(state.victoryReward) ||
        Boolean(state.surrenderOffer) ||
        transitions.isJumpActive ||
        transitions.isHullBreakupActive,
    });

  const emitTutorialStep = (prevStep: TutorialControllerState['step'], next: TutorialControllerState): void => {
    if (next.phase === 'active' && next.step !== null && next.step !== prevStep) {
      audio.emitTransition('onTutorialStep', {
        step: next.step,
        title: TUTORIAL_STEP_COPY[next.step].title,
      });
    }
  };

  const resolveActiveModalId = (): string | null => {
    if (settingsOpen) return 'settings';
    if (helpOpen) return 'help';
    if (transitions.isJumpActive) return null;
    if (state.victoryReward && !transitions.isHullBreakupActive) return 'victory_reward';
    if (state.surrenderOffer) return 'surrender';
    if (
      state.mode === 'sector_map' ||
      state.mode === 'sector_tree' ||
      state.mode === 'event' ||
      state.mode === 'store' ||
      state.mode === 'ship_upgrade' ||
      state.mode === 'victory' ||
      state.mode === 'defeat'
    ) {
      return state.mode;
    }
    return null;
  };

  const syncModalTransition = (): void => {
    const modalId = resolveActiveModalId();
    if (transitions.syncActiveModal(modalId) && modalId !== null) {
      audio.emitTransition('onModalOpen', { modalId });
    }
  };

  const toggleHelpModal = (): void => {
    if (!helpOpen) {
      const inheritedAutoPause = settingsOpen && settingsAutoPausedCombat;
      if (settingsOpen) {
        settingsOpen = false;
        settingsAutoPausedCombat = false;
      }
      if (inheritedAutoPause) {
        helpAutoPausedCombat = true;
      } else if (state.mode === 'combat' && !state.paused && !state.victoryReward && !state.surrenderOffer) {
        helpAutoPausedCombat = true;
        advanceSim([{ type: 'set_paused', paused: true }], false);
      } else {
        helpAutoPausedCombat = false;
      }
      helpOpen = true;
    } else {
      helpOpen = false;
      if (helpAutoPausedCombat && state.mode === 'combat' && state.paused && tutorial.step !== 4) {
        advanceSim([{ type: 'set_paused', paused: false }], false);
      }
      helpAutoPausedCombat = false;
    }
    syncModalTransition();
    refreshHoverTargets();
    applyCursorStyle();
    uiDirty = true;
  };

  const toggleSettingsModal = (): void => {
    if (!settingsOpen) {
      const inheritedAutoPause = helpOpen && helpAutoPausedCombat;
      if (helpOpen) {
        helpOpen = false;
        helpAutoPausedCombat = false;
      }
      if (inheritedAutoPause) {
        settingsAutoPausedCombat = true;
      } else if (state.mode === 'combat' && !state.paused && !state.victoryReward && !state.surrenderOffer) {
        settingsAutoPausedCombat = true;
        advanceSim([{ type: 'set_paused', paused: true }], false);
      } else {
        settingsAutoPausedCombat = false;
      }
      settingsOpen = true;
    } else {
      settingsOpen = false;
      if (settingsAutoPausedCombat && state.mode === 'combat' && state.paused && tutorial.step !== 4) {
        advanceSim([{ type: 'set_paused', paused: false }], false);
      }
      settingsAutoPausedCombat = false;
    }
    syncModalTransition();
    refreshHoverTargets();
    applyCursorStyle();
    uiDirty = true;
  };

  const getUiState = (): RenderUiOverlayState => {
    const tr = transitions.getRenderState();
    return {
      pointerX: guard.pointerX,
      pointerY: guard.pointerY,
      pointerInside: guard.pointerInside,
      hoveredEnemyRoomId,
      hoveredPlayerRoomId,
      hoveredDoorId,
      draggingCrewIds,
      beamDragStart,
      renderFps,
      simHz,
      fpsCap,
      inputMode: guard.inputMode,
      audio: audio.getHudState(),
      visualTimeSec: tr.visualTimeSec,
      transition: tr,
      tutorial: getActiveTutorialView(),
      hoverTooltip: currentTooltip,
      helpOpen,
      settingsOpen,
      briefingVisible: briefingVisible && state.mode === 'combat' && !state.enemy && state.sectorIndex === 0 && state.encounterIndex === 0,
      tutorialEnabled: tutorial.enabled,
      autoPauseOnEnemy: tutorial.autoPauseOnEnemy,
      shipUpgradeTab,
      layout: activeLayout,
      video: videoSettings,
      scaleLabel: currentScale.label,
      isFullscreen: isFullscreenActive(),
      fullscreenSupported: isFullscreenSupported(),
    };
  };

  /** Advances the sim and lets the audio director hear exactly what changed. */
  const advanceSim = (commands: readonly Wave1Command[], advance: boolean): void => {
    const prev = state;
    const result = stepSim(prev, commands, advance);
    state = result.state;
    audio.onSimStep(prev, state, result.events, commands);
    if (
      advance &&
      prev.enemy &&
      prev.enemy.hull > 0 &&
      !prev.victoryReward &&
      state.victoryReward &&
      (state.victoryReward.reason === 'hull_destroyed' || state.victoryReward.reason === 'flagship_phase_cleared')
    ) {
      const bp = getHullBlueprint(prev.enemy.blueprintId);
      const isBoss = getFlagshipPhaseFromBlueprintId(prev.enemy.blueprintId) !== null;
      transitions.startHullBreakup(prev.enemy, bp.spriteSlotId, bp.gridCols, bp.gridRows, isBoss, state.tick);
      audio.emitTransition('onHullBreakup', {
        blueprintId: prev.enemy.blueprintId,
        displayName: prev.enemy.displayName,
        isBoss,
      });
    }
  };

  const processTransitionEvents = (dtSec: number): void => {
    const trEvents = transitions.advance(dtSec);
    for (const ev of trEvents) {
      if (ev.type === 'jump_warp') {
        audio.emitTransition('onJumpWarp', { sectorIndex: ev.sectorIndex });
      } else if (ev.type === 'commit_jump' && pendingJumpCommand) {
        const cmd = pendingJumpCommand;
        pendingJumpCommand = null;
        const prevEnemy = state.enemy;
        const prevEnc = state.encounterIndex;
        advanceSim([cmd], false);
        briefingVisible = false;
        const spawnedHostile =
          state.mode === 'combat' &&
          state.enemy &&
          state.enemy.hull > 0 &&
          (!prevEnemy || prevEnemy.hull <= 0 || prevEnc !== state.encounterIndex);
        if (spawnedHostile && state.enemy) {
          transitions.startEnemyIntro();
          audio.emitTransition('onEnemyArrive', {
            blueprintId: state.enemy.blueprintId,
            displayName: state.enemy.displayName,
            isBoss: getFlagshipPhaseFromBlueprintId(state.enemy.blueprintId) !== null,
          });
        }
      } else if (ev.type === 'jump_arrive') {
        audio.emitTransition('onJumpArrive', {
          beaconId: state.sectorMap.currentBeaconId,
          sectorIndex: state.sectorIndex,
          hazard: state.hazard,
        });
      } else if (ev.type === 'enemy_intro_done') {
        if (state.mode === 'combat' && state.enemy && state.enemy.hull > 0) {
          const prevStep = tutorial.step;
          const res = notifyTutorialEnemyArrived(tutorial);
          tutorial = res.next;
          if (res.shouldAutoPause && !state.paused) {
            advanceSim([{ type: 'set_paused', paused: true }], false);
          }
          if (res.enteredStep4) {
            emitTutorialStep(prevStep, tutorial);
          }
        }
      } else if (ev.type === 'hull_breakup_done') {
        syncModalTransition();
      }
      uiDirty = true;
    }
    syncModalTransition();
  };

  const startSmoothJump = (cmd: Wave1Command, fromBeaconId: string, toBeaconId?: string): void => {
    pendingJumpCommand = cmd;
    briefingVisible = false;
    if (state.mode === 'sector_map' || state.mode === 'sector_tree') {
      state = { ...state, mode: 'combat', selectedWeaponSlot: null, activeTargetMode: 'none' };
    }
    const prevStep = tutorial.step;
    tutorial = notifyTutorialJumpInitiated(tutorial);
    emitTutorialStep(prevStep, tutorial);
    transitions.startFullJump(state.sectorIndex);
    audio.emitTransition('onJumpSpool', { fromBeaconId, toBeaconId, sectorIndex: state.sectorIndex });
    refreshHoverTargets();
    applyCursorStyle();
    uiDirty = true;
  };

  const refreshHoverTargets = (): void => {
    if (state.playtest.visible || helpOpen || settingsOpen || !guard.pointerInside) {
      hoveredEnemyRoomId = null;
      hoveredPlayerRoomId = null;
      hoveredDoorId = null;
      currentTooltip = null;
      lastHoverTargetId = null;
      return;
    }
    const shifts = computeViewportShipShifts(activeLayout, state.isBossEncounter);
    if (state.mode === 'sector_map' && !transitions.isJumpActive) {
      hoveredEnemyRoomId = null;
      hoveredPlayerRoomId = null;
      hoveredDoorId = null;
      const beaconId = hitTestSectorBeacon(state, guard.pointerX, guard.pointerY, activeLayout);
      if (beaconId !== state.sectorMap.hoveredBeaconId) {
        state = stepSim(state, [{ type: 'hover_beacon', beaconId }], false).state;
        if (beaconId) {
          audio.emitTransition('onUiHover', { targetId: `beacon:${beaconId}` });
        }
      }
    } else if (state.mode !== 'combat' || state.victoryReward || transitions.isJumpActive || transitions.isHullBreakupActive) {
      hoveredEnemyRoomId = null;
      hoveredPlayerRoomId = null;
      hoveredDoorId = null;
    } else {
      const briefingCoversRight =
        briefingVisible && !state.enemy && state.sectorIndex === 0 && state.encounterIndex === 0;
      hoveredEnemyRoomId =
        state.enemy && !briefingCoversRight ? hitTestRoom(state.enemy, guard.pointerX, guard.pointerY, shifts.enemy) : null;
      hoveredDoorId =
        state.selectedWeaponSlot === null && state.activeTargetMode === 'none'
          ? hitTestDoor(state.player, guard.pointerX, guard.pointerY, shifts.player)
          : null;
      hoveredPlayerRoomId =
        hoveredDoorId === null ? hitTestRoom(state.player, guard.pointerX, guard.pointerY, shifts.player) : null;
    }

    currentTooltip = resolveHoverTooltip(state, guard.pointerX, guard.pointerY, audio.getHudState(), {
      pointerInside: guard.pointerInside,
      helpOpen,
      settingsOpen,
      hoveredDoorId,
      hoveredPlayerRoomId,
      hoveredEnemyRoomId,
      draggingCrew: draggingCrewIds.length > 0,
      jumpActive: transitions.isJumpActive,
      layout: activeLayout,
    });
    const nextHoverId = currentTooltip?.id ?? null;
    if (nextHoverId !== null && nextHoverId !== lastHoverTargetId) {
      audio.emitTransition('onUiHover', { targetId: nextHoverId });
    }
    lastHoverTargetId = nextHoverId;
  };

  const applyCursorStyle = (): void => {
    if (state.playtest.visible || settingsOpen || helpOpen) {
      canvas.style.cursor = 'default';
    } else if (state.mode === 'combat' && (state.selectedWeaponSlot !== null || state.activeTargetMode !== 'none')) {
      canvas.style.cursor = 'crosshair';
    } else if (draggingCrewIds.length > 0) {
      canvas.style.cursor = 'grabbing';
    } else if (
      hoveredDoorId !== null ||
      (state.mode === 'sector_map' &&
        (state.sectorMap.hoveredBeaconId !== null ||
          (state.fuel <= 0 &&
            !hasUsableFuelStore(state) &&
            pointInRect(guard.pointerX, guard.pointerY, getSectorMapModalRects(activeLayout).distressButton))))
    ) {
      canvas.style.cursor = 'pointer';
    } else {
      canvas.style.cursor = 'default';
    }
  };

  const flushDrawerTransition = (wasVisible: boolean): void => {
    const isVisible = state.playtest.visible;
    if (wasVisible !== isVisible) {
      if (!isVisible) {
        pendingCrewDragId = null;
        pendingDragOrigin = null;
        draggingCrewIds = [];
        beamDragStart = null;
      }
      syncDrawerCapture(guard, isVisible, safeExitPointerLock);
      refreshHoverTargets();
      applyCursorStyle();
      canvas.focus?.();
    }
  };

  const dispatchImmediate = (cmd: Wave1Command, instant: boolean = false): void => {
    if (cmd.type === 'debug' && cmd.action.type === 'set_fps_cap') {
      setFpsCap(cmd.action.cap);
      return;
    }
    if (instant) {
      pendingJumpCommand = null;
      transitions.cancelAll();
    } else if (cmd.type === 'jump_to_beacon') {
      const curNode = state.sectorMap.nodes.find((n) => n.id === state.sectorMap.currentBeaconId);
      const destNode = state.sectorMap.nodes.find((n) => n.id === cmd.beaconId);
      if (
        curNode &&
        destNode &&
        destNode.id !== curNode.id &&
        curNode.neighborIds.includes(destNode.id) &&
        canPlayerOpenJumpMap(state) &&
        state.fuel > 0
      ) {
        startSmoothJump(cmd, curNode.id, destNode.id);
        return;
      }
    } else if (cmd.type === 'select_next_sector') {
      const curTree = state.sectorTree.nodes.find((n) => n.id === state.sectorTree.currentNodeId);
      const nextTree = state.sectorTree.nodes.find((n) => n.id === cmd.nodeId);
      if (curTree && nextTree && curTree.nextIds.includes(nextTree.id)) {
        startSmoothJump(cmd, state.sectorMap.currentBeaconId, nextTree.id);
        return;
      }
    }

    const prevMode = state.mode;
    const prevEnemy = state.enemy;
    const prevEnc = state.encounterIndex;
    const prevPaused = state.paused;
    const prevStep = tutorial.step;
    const wasDrawerVisible = state.playtest.visible;

    advanceSim([cmd], false);

    if (
      cmd.type === 'launch_hangar_ship' ||
      cmd.type === 'restart_run' ||
      cmd.type === 'open_title' ||
      cmd.type === 'open_hangar'
    ) {
      pendingJumpCommand = null;
      helpOpen = false;
      helpAutoPausedCombat = false;
      settingsOpen = false;
      settingsAutoPausedCombat = false;
      pendingCrewDragId = null;
      pendingDragOrigin = null;
      draggingCrewIds = [];
      beamDragStart = null;
      transitions.cancelAll();
      resetHoneyVfxCache();
    }

    if (cmd.type === 'launch_hangar_ship' || (cmd.type === 'restart_run' && cmd.peaceful)) {
      briefingVisible = true;
      shipUpgradeTab = 'systems';
      tutorial = beginTutorialForNewVoyage(tutorial);
      if (!instant) {
        transitions.startArrivalGlide(0);
        audio.emitTransition('onJumpSpool', { fromBeaconId: 'hangar', toBeaconId: state.sectorMap.currentBeaconId, sectorIndex: 0 });
        audio.emitTransition('onJumpArrive', { beaconId: state.sectorMap.currentBeaconId, sectorIndex: 0, hazard: 'none' });
      }
    } else if (cmd.type === 'restart_run') {
      briefingVisible = false;
      shipUpgradeTab = 'systems';
      if (!instant && prevMode !== state.mode) {
        transitions.startScreenFade();
      }
    } else if (cmd.type === 'open_title' || cmd.type === 'open_hangar') {
      briefingVisible = false;
      if (!instant && prevMode !== state.mode) {
        transitions.startScreenFade();
      }
    } else if (!instant && (prevMode === 'title' || prevMode === 'hangar') && state.mode !== prevMode) {
      transitions.startScreenFade();
    }

    if (cmd.type === 'open_ship_upgrade') {
      shipUpgradeTab = 'systems';
    }
    if (cmd.type === 'adjust_system_power') {
      tutorial = notifyTutorialPowerAdjusted(tutorial);
    } else if (cmd.type === 'select_crew' && cmd.crewIds.length > 0) {
      tutorial = notifyTutorialCrewSelected(tutorial);
    } else if (cmd.type === 'order_crew_move' || cmd.type === 'recall_battle_stations') {
      tutorial = notifyTutorialCrewOrdered(tutorial);
    } else if (cmd.type === 'target_weapon' && cmd.roomId !== null) {
      tutorial = notifyTutorialWeaponTargeted(tutorial);
    } else if (prevPaused && !state.paused && state.mode === 'combat' && state.enemy && state.enemy.hull > 0) {
      tutorial = notifyTutorialUnpausedInCombat(tutorial);
    }
    emitTutorialStep(prevStep, tutorial);

    const newHostileEntered =
      !instant &&
      state.mode === 'combat' &&
      state.enemy &&
      state.enemy.hull > 0 &&
      (!prevEnemy || prevEnemy.hull <= 0 || prevEnc !== state.encounterIndex);
    if (newHostileEntered && state.enemy) {
      briefingVisible = false;
      transitions.startEnemyIntro();
      audio.emitTransition('onEnemyArrive', {
        blueprintId: state.enemy.blueprintId,
        displayName: state.enemy.displayName,
        isBoss: getFlagshipPhaseFromBlueprintId(state.enemy.blueprintId) !== null,
      });
    }

    audio.onFrame(state);
    flushDrawerTransition(wasDrawerVisible);
    syncModalTransition();
    refreshHoverTargets();
    applyCursorStyle();
    uiDirty = true;
  };

  const clientToLogical = (clientX: number, clientY: number): Point2 => {
    const rect = canvas.getBoundingClientRect();
    const logicalW = activeLayout.viewport.w;
    const logicalH = activeLayout.viewport.h;
    const w = rect.width > 0 ? rect.width : logicalW;
    const h = rect.height > 0 ? rect.height : logicalH;
    const lx = ((clientX - rect.left) / w) * logicalW;
    const ly = ((clientY - rect.top) / h) * logicalH;
    return {
      x: Math.max(0, Math.min(logicalW - 1, Math.floor(lx))),
      y: Math.max(0, Math.min(logicalH - 1, Math.floor(ly))),
    };
  };

  const triggerSelectedPrismLockdown = (): void => {
    const owned = getAllOwnedPlayerCrew(state);
    const selectedPrism = owned.find(
      (c) => state.selectedCrewIds.includes(c.id) && SPECIES_SPECS[c.species].hasStasisSealAbility,
    );
    const targetPrism =
      selectedPrism ??
      owned.find((c) => SPECIES_SPECS[c.species].hasStasisSealAbility && c.abilityCooldownSec <= 0) ??
      owned.find((c) => SPECIES_SPECS[c.species].hasStasisSealAbility);
    if (targetPrism) {
      dispatchImmediate({ type: 'activate_crew_ability', crewId: targetPrism.id });
    }
  };

  const triggerHackingControl = (): void => {
    const link = state.hackingState.player;
    if (link?.phase === 'latched') {
      dispatchImmediate({ type: 'activate_hacking' });
    } else if (!link) {
      dispatchImmediate({ type: 'set_target_mode', mode: 'hacking' });
    }
  };

  const cycleHangarShip = (delta: 1 | -1): void => {
    const idx = PLAYER_HULL_POOL.findIndex((bp) => bp.id === state.hangarShipId);
    const nextIdx = (Math.max(0, idx) + delta + PLAYER_HULL_POOL.length) % PLAYER_HULL_POOL.length;
    const nextBp = PLAYER_HULL_POOL[nextIdx];
    if (nextBp) {
      dispatchImmediate({ type: 'select_hangar_ship', shipId: nextBp.id });
    }
  };

  const handlePlaytestButton = (id: PlaytestDrawerButtonId): void => {
    const dispatchDebug = (cmd: Wave1Command): void => dispatchImmediate(cmd, true);
    uiDirty = true;
    if (id.startsWith('ship:')) {
      dispatchDebug({ type: 'debug_switch_ship', shipId: id.slice(5) });
      return;
    }
    if (id.startsWith('species:')) {
      dispatchDebug({ type: 'debug_spawn_species', species: id.slice(8) as SpeciesId });
      return;
    }
    switch (id) {
      case 'open_hangar':
        dispatchDebug({ type: 'open_hangar' });
        break;
      case 'fps_cap':
        setFpsCap(cycleFpsCap(fpsCap));
        break;
      case 'boss_sec8_map':
        dispatchDebug({ type: 'debug_warp_sector8_citadel' });
        break;
      case 'boss_phase_1':
        dispatchDebug({ type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } });
        break;
      case 'boss_phase_2':
        dispatchDebug({ type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } });
        break;
      case 'boss_p2_surge':
        dispatchDebug({ type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' });
        break;
      case 'boss_phase_3':
        dispatchDebug({ type: 'debug', action: { type: 'jump_flagship_phase', phase: 3 } });
        break;
      case 'boss_p3_surge':
        dispatchDebug({ type: 'debug_trigger_boss_surge', phase: 3 });
        break;
      case 'boss_kill_crew':
        dispatchDebug({ type: 'debug_kill_all_boss_crew' });
        break;
      case 'boss_victory':
        dispatchDebug({ type: 'debug_instant_victory' });
        break;
      case 'grant_all_systems':
        dispatchDebug({ type: 'debug_grant_all_systems' });
        break;
      case 'drone_test':
        dispatchDebug({ type: 'debug_trigger_drone_test' });
        break;
      case 'cloak_test':
        dispatchDebug({ type: 'debug_trigger_cloak_test' });
        break;
      case 'hack_test':
        dispatchDebug({ type: 'debug_trigger_hack_test' });
        break;
      case 'teleporter_test':
        dispatchDebug({ type: 'debug_trigger_teleporter_test' });
        break;
      case 'mind_control_test':
        dispatchDebug({ type: 'debug_trigger_mind_control_test' });
        break;
      case 'lockdown_test':
        dispatchDebug({ type: 'debug_trigger_lockdown' });
        break;
      case 'battery_test':
        dispatchDebug({ type: 'debug_trigger_battery_test' });
        break;
      case 'hazard_asteroids':
        dispatchDebug({ type: 'debug_trigger_hazard', hazard: 'asteroids', primed: true });
        break;
      case 'hazard_solar_flare':
        dispatchDebug({ type: 'debug_trigger_hazard', hazard: 'solar_flare', primed: true });
        break;
      case 'hazard_pulsar':
        dispatchDebug({ type: 'debug_trigger_hazard', hazard: 'pulsar', primed: true });
        break;
      case 'hazard_ion_storm':
        dispatchDebug({ type: 'debug_trigger_hazard', hazard: 'ion_storm', primed: true });
        break;
      case 'hazard_asb':
        dispatchDebug({ type: 'debug_trigger_hazard', hazard: 'anti_ship_battery', primed: true });
        break;
      case 'hazard_clear':
        dispatchDebug({ type: 'debug', action: { type: 'set_hazard', hazard: 'none' } });
        break;
      case 'open_blue_event':
        dispatchDebug({ type: 'debug_open_blue_event' });
        break;
      case 'grant_scanner':
        dispatchDebug({ type: 'debug_grant_scanner', toggle: true });
        break;
      case 'trigger_surrender':
        dispatchDebug({ type: 'debug_trigger_surrender', isSlaver: true });
        break;
      case 'open_sector_tree':
        dispatchDebug({ type: 'open_sector_tree' });
        break;
      case 'advance_sector':
        dispatchDebug({ type: 'debug_advance_sector' });
        break;
      case 'god_mode':
        dispatchDebug({ type: 'debug', action: { type: 'toggle_flag', flag: 'godMode' } });
        break;
      case 'max_ship':
        dispatchDebug({ type: 'debug_max_ship' });
        break;
      case 'grant_scrap':
        dispatchDebug({ type: 'debug', action: { type: 'grant_scrap', amount: 500 } });
        break;
      case 'instant_charge':
        dispatchDebug({ type: 'debug_instant_charge' });
        break;
      case 'spawn_boarder':
        dispatchDebug({ type: 'debug', action: { type: 'spawn_boarder', species: 'chitin', roomId: 2 } });
        break;
      case 'ignite_fire':
        dispatchDebug({ type: 'debug', action: { type: 'ignite_room', side: 'player', roomId: 11 } });
        break;
      case 'hull_breach':
        dispatchDebug({ type: 'debug', action: { type: 'breach_room', side: 'player', roomId: 12 } });
        break;
      case 'next_battle':
        dispatchDebug({ type: 'debug_jump_next_battle' });
        break;
      case 'open_store':
        dispatchDebug({ type: 'debug_jump_store' });
        break;
      case 'hit_planes':
        dispatchDebug({ type: 'debug', action: { type: 'toggle_flag', flag: 'showHitPlanes' } });
        break;
      case 'audio_music':
        audio.setLevel('music', ((audio.getHudState().musicLevel + 1) % (AUDIO_LEVEL_MAX + 1)) as AudioLevel);
        break;
      case 'audio_sfx':
        audio.setLevel('sfx', ((audio.getHudState().sfxLevel + 1) % (AUDIO_LEVEL_MAX + 1)) as AudioLevel);
        audio.play('store_purchase');
        break;
      case 'audio_scene':
        audio.debugCycleScene();
        break;
      case 'audio_mood':
        audio.debugCycleMood();
        break;
      case 'audio_next_sfx':
        audio.debugPlayNextSfx();
        break;
      case 'audio_hazard':
        audio.debugToggleHazards();
        break;
      case 'close':
        dispatchImmediate({ type: 'debug', action: { type: 'toggle_drawer' } });
        break;
    }
  };

  const handlePointerMove = (clientX: number, clientY: number): void => {
    const pt = clientToLogical(clientX, clientY);
    recordMousePointerMove(guard, pt.x, pt.y, state.playtest.visible, activeLayout.viewport.w, activeLayout.viewport.h);
    if (pendingCrewDragId && pendingDragOrigin && draggingCrewIds.length === 0) {
      if (Math.hypot(pt.x - pendingDragOrigin.x, pt.y - pendingDragOrigin.y) >= 4) {
        draggingCrewIds = state.selectedCrewIds.includes(pendingCrewDragId)
          ? [...state.selectedCrewIds]
          : [pendingCrewDragId];
      }
    }
    refreshHoverTargets();
    applyCursorStyle();
    uiDirty = true;
  };

  canvas.addEventListener('pointermove', (ev) => handlePointerMove(ev.clientX, ev.clientY));
  canvas.addEventListener('mousemove', (ev) => handlePointerMove(ev.clientX, ev.clientY));
  canvas.addEventListener('pointerleave', () => {
    guard.pointerInside = false;
    hoveredEnemyRoomId = null;
    hoveredPlayerRoomId = null;
    hoveredDoorId = null;
    currentTooltip = null;
    lastHoverTargetId = null;
    uiDirty = true;
  });

  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
  });

  canvas.addEventListener('pointerdown', (ev) => {
    const pt = clientToLogical(ev.clientX, ev.clientY);
    recordMousePointerMove(guard, pt.x, pt.y, state.playtest.visible, activeLayout.viewport.w, activeLayout.viewport.h);
    const isRight = ev.button === 2;

    // 1. Playtest drawer intercepts clicks inside its panel
    if (state.playtest.visible) {
      const drawer = getPlaytestDrawerLayout(activeLayout);
      if (pointInRect(pt.x, pt.y, drawer.closeButton)) {
        handlePlaytestButton('close');
        return;
      }
      for (const btn of drawer.buttons) {
        if (pointInRect(pt.x, pt.y, btn.rect)) {
          handlePlaytestButton(btn.id);
          return;
        }
      }
      if (pointInRect(pt.x, pt.y, drawer.panel)) return;
    }

    // 1A-OPT. Retro Video & Audio Settings modal (`SETTINGS [O]`)
    if (settingsOpen) {
      if (isRight) {
        toggleSettingsModal();
        return;
      }
      const sLayout = getSettingsModalLayout(activeLayout);
      if (pointInRect(pt.x, pt.y, sLayout.closeButton) || !pointInRect(pt.x, pt.y, sLayout.panel)) {
        toggleSettingsModal();
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.viewportWideButton)) {
        setVideoSettings({ viewportPreset: 'wide' });
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.viewportClassicButton)) {
        setVideoSettings({ viewportPreset: 'classic' });
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.scaleFitButton)) {
        setVideoSettings({ scaleMode: 'fit' });
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.scaleIntegerButton)) {
        setVideoSettings({ scaleMode: 'integer' });
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.fullscreenButton)) {
        toggleBrowserFullscreen();
        uiDirty = true;
        return;
      }
      for (const btn of sLayout.fpsCapButtons) {
        if (pointInRect(pt.x, pt.y, btn.rect)) {
          setFpsCap(btn.cap);
          return;
        }
      }
      if (pointInRect(pt.x, pt.y, sLayout.perfBadgeOffButton)) {
        setVideoSettings({ showPerfBadge: false });
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.perfBadgeOnButton)) {
        setVideoSettings({ showPerfBadge: true });
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.masterMuteButton)) {
        audio.toggleMasterMute();
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.musicMuteButton)) {
        audio.toggleMute('music');
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.musicDownButton)) {
        const cur = audio.getHudState().musicLevel;
        audio.setLevel('music', Math.max(0, cur - 1) as AudioLevel);
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.musicUpButton)) {
        const cur = audio.getHudState().musicLevel;
        audio.setLevel('music', Math.min(AUDIO_LEVEL_MAX, cur + 1) as AudioLevel);
        uiDirty = true;
        return;
      }
      for (const pip of sLayout.musicPipButtons) {
        if (pointInRect(pt.x, pt.y, pip.rect)) {
          audio.setLevel('music', pip.level);
          uiDirty = true;
          return;
        }
      }
      if (pointInRect(pt.x, pt.y, sLayout.sfxMuteButton)) {
        audio.toggleMute('sfx');
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.sfxDownButton)) {
        const cur = audio.getHudState().sfxLevel;
        audio.setLevel('sfx', Math.max(0, cur - 1) as AudioLevel);
        audio.play('power_up');
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, sLayout.sfxUpButton)) {
        const cur = audio.getHudState().sfxLevel;
        audio.setLevel('sfx', Math.min(AUDIO_LEVEL_MAX, cur + 1) as AudioLevel);
        audio.play('power_up');
        uiDirty = true;
        return;
      }
      for (const pip of sLayout.sfxPipButtons) {
        if (pointInRect(pt.x, pt.y, pip.rect)) {
          audio.setLevel('sfx', pip.level);
          audio.play('power_up');
          uiDirty = true;
          return;
        }
      }
      if (pointInRect(pt.x, pt.y, sLayout.autoPauseButton)) {
        tutorial = setAutoPauseOnEnemy(tutorial, !tutorial.autoPauseOnEnemy, storage);
        uiDirty = true;
        return;
      }
      return;
    }

    // 1A. Quick Controls / `[?] HELP` overlay intercepts clicks while open
    if (helpOpen) {
      if (isRight) {
        toggleHelpModal();
        return;
      }
      const hLayout = getHelpModalLayout(activeLayout);
      if (pointInRect(pt.x, pt.y, hLayout.closeButton) || !pointInRect(pt.x, pt.y, hLayout.panel)) {
        toggleHelpModal();
        return;
      }
      if (pointInRect(pt.x, pt.y, hLayout.autoPauseToggleButton)) {
        tutorial = setAutoPauseOnEnemy(tutorial, !tutorial.autoPauseOnEnemy, storage);
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, hLayout.tutorialToggleButton)) {
        const nextOn = !tutorial.enabled;
        tutorial = setTutorialEnabled(tutorial, nextOn, storage);
        if (nextOn && state.mode === 'combat' && !state.enemy && state.encounterIndex === 0) {
          const prevStep = tutorial.step;
          tutorial = beginTutorialForNewVoyage(tutorial);
          emitTutorialStep(prevStep, tutorial);
        }
        uiDirty = true;
        return;
      }
      return;
    }

    // 1B. Music / SFX chips (title, hangar header, or top bar)
    const audioHit = isRight ? null : hitTestAudioControl(state.mode, pt.x, pt.y, activeLayout);
    if (audioHit) {
      if (audioHit.level === null) audio.toggleMute(audioHit.channel);
      else audio.setLevel(audioHit.channel, audioHit.level);
      if (audioHit.channel === 'sfx') audio.play('power_up');
      refreshHoverTargets(); // the volume readout must not wait for a sim tick, which never comes while paused
      uiDirty = true;
      return;
    }

    // 1C. Serene deep-space Title Screen
    if (state.mode === 'title') {
      if (isRight) return;
      const tLayout = getTitleScreenLayout(activeLayout);
      if (pointInRect(pt.x, pt.y, tLayout.newVoyageButton)) {
        dispatchImmediate({ type: 'open_hangar' });
        return;
      }
      if (pointInRect(pt.x, pt.y, tLayout.tutorialToggleButton)) {
        tutorial = setTutorialEnabled(tutorial, !tutorial.enabled, storage);
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, tLayout.settingsButton)) {
        toggleSettingsModal();
        return;
      }
      if (pointInRect(pt.x, pt.y, tLayout.controlsButton)) {
        toggleHelpModal();
        return;
      }
      return;
    }

    // 1D. Pre-run 7-ship Hangar select screen
    if (state.mode === 'hangar') {
      if (isRight) return;
      const hExtras = getHangarHeaderExtras(activeLayout);
      if (pointInRect(pt.x, pt.y, hExtras.titleButton)) {
        dispatchImmediate({ type: 'open_title' });
        return;
      }
      if (pointInRect(pt.x, pt.y, hExtras.helpButton)) {
        toggleHelpModal();
        return;
      }
      if (pointInRect(pt.x, pt.y, hExtras.settingsButton)) {
        toggleSettingsModal();
        return;
      }
      const hangar = getHangarScreenLayout(activeLayout);
      for (const tab of hangar.shipTabs) {
        if (pointInRect(pt.x, pt.y, tab.rect)) {
          dispatchImmediate({ type: 'select_hangar_ship', shipId: tab.shipId });
          return;
        }
      }
      if (pointInRect(pt.x, pt.y, hangar.prevButton)) {
        cycleHangarShip(-1);
        return;
      }
      if (pointInRect(pt.x, pt.y, hangar.nextButton)) {
        cycleHangarShip(1);
        return;
      }
      if (pointInRect(pt.x, pt.y, hangar.fpsButton)) {
        setFpsCap(cycleFpsCap(fpsCap));
        return;
      }
      if (pointInRect(pt.x, pt.y, hangar.launchButton)) {
        dispatchImmediate({ type: 'launch_hangar_ship' });
        return;
      }
      return;
    }

    // Swallow playfield/modal clicks during hyperdrive jump; let hull breakup skip gently after beat
    if (transitions.isJumpActive) {
      return;
    }
    if (transitions.isHullBreakupActive) {
      if (!isRight && transitions.skipHullBreakupIfPastMin(0.35)) {
        audio.emitTransition('onModalOpen', { modalId: 'victory_reward' });
        uiDirty = true;
      }
      return;
    }

    // 2. Top bar Ship Upgrades, Help, Settings, Scrap quick-link, speed, FPS cap cycle & jump buttons
    if (!isRight) {
      const terminalMode = state.mode === 'defeat' || state.mode === 'victory';
      const modalBlockingNav =
        terminalMode ||
        state.mode === 'event' ||
        state.activeEvent !== null ||
        state.surrenderOffer !== null;
      if (
        !modalBlockingNav &&
        !state.victoryReward &&
        state.mode !== 'sector_tree' &&
        (pointInRect(pt.x, pt.y, getTopBarShipButtonRect(activeLayout)) ||
          pointInRect(pt.x, pt.y, getTopBarScrapClickRect(activeLayout)))
      ) {
        dispatchImmediate({ type: 'open_ship_upgrade' });
        return;
      }
      if (pointInRect(pt.x, pt.y, getTopBarHelpButtonRect(activeLayout))) {
        toggleHelpModal();
        return;
      }
      if (pointInRect(pt.x, pt.y, getTopBarSettingsButtonRect(activeLayout))) {
        toggleSettingsModal();
        return;
      }
      if (pointInRect(pt.x, pt.y, getFpsCapChipRect(activeLayout))) {
        setFpsCap(cycleFpsCap(fpsCap));
        return;
      }
      if (!terminalMode) {
        for (const chip of getSpeedChipRects(activeLayout)) {
          if (pointInRect(pt.x, pt.y, chip.rect)) {
            dispatchImmediate(chip.id === 'pause' ? { type: 'toggle_pause' } : { type: 'set_speed', speed: chip.id });
            return;
          }
        }
      }
      if (!modalBlockingNav && pointInRect(pt.x, pt.y, getJumpButtonRect(activeLayout))) {
        dispatchImmediate({ type: 'open_sector_map' });
        return;
      }
    }

    // 2B. Guided First-Jump Tutorial strip buttons (`NEXT`/`DONE` and `SKIP TUTORIAL`)
    const tutView = getActiveTutorialView();
    if (tutView && !isRight) {
      const tutLayout = getTutorialStripLayout(tutView.placement, activeLayout);
      if (pointInRect(pt.x, pt.y, tutLayout.skipButton)) {
        tutorial = skipTutorial(tutorial, storage);
        uiDirty = true;
        return;
      }
      if (pointInRect(pt.x, pt.y, tutLayout.nextButton)) {
        const prevStep = tutorial.step;
        tutorial = advanceTutorialStep(tutorial);
        emitTutorialStep(prevStep, tutorial);
        uiDirty = true;
        return;
      }
    }

    // 2C. Ship Upgrades, Gear/Cargo & Crew modal (`U`)
    if (state.mode === 'ship_upgrade') {
      if (isRight) {
        dispatchImmediate({ type: 'close_overlay_screen' });
        return;
      }
      const uLayout = getShipUpgradeModalLayout(state, activeLayout);
      if (pointInRect(pt.x, pt.y, uLayout.closeButton)) {
        dispatchImmediate({ type: 'close_overlay_screen' });
        return;
      }
      for (const tab of uLayout.tabs) {
        if (pointInRect(pt.x, pt.y, tab.rect)) {
          shipUpgradeTab = tab.id;
          uiDirty = true;
          return;
        }
      }
      if (shipUpgradeTab === 'systems') {
        if (pointInRect(pt.x, pt.y, uLayout.reactorButton)) {
          dispatchImmediate({ type: 'upgrade_player_reactor' });
          return;
        }
        for (const sysBtn of uLayout.systemButtons) {
          if (pointInRect(pt.x, pt.y, sysBtn.rect)) {
            dispatchImmediate({ type: 'upgrade_player_system', systemId: sysBtn.systemId });
            return;
          }
        }
      } else if (shipUpgradeTab === 'gear') {
        for (const wBtn of uLayout.cargoWeaponButtons) {
          if (pointInRect(pt.x, pt.y, wBtn.rect)) {
            dispatchImmediate({ type: 'equip_cargo_weapon', cargoIndex: wBtn.cargoIndex });
            return;
          }
        }
        for (const dBtn of uLayout.cargoDroneButtons) {
          if (pointInRect(pt.x, pt.y, dBtn.rect)) {
            dispatchImmediate({ type: 'equip_cargo_drone', cargoIndex: dBtn.cargoIndex });
            return;
          }
        }
      }
      return;
    }

    // 3. Overlay screens (Sector Map, Sector Tree, Event, Surrender, Store, Victory Reward, Victory, Defeat)
    if (state.mode === 'sector_map') {
      if (isRight) return;
      const modal = getSectorMapModalRects(activeLayout);
      if (pointInRect(pt.x, pt.y, modal.closeButton)) {
        dispatchImmediate({ type: 'close_overlay_screen' });
        return;
      }
      const curBeacon = state.sectorMap.nodes.find((n) => n.id === state.sectorMap.currentBeaconId);
      if (curBeacon?.isExit && canPlayerOpenJumpMap(state) && pointInRect(pt.x, pt.y, modal.nextSectorButton)) {
        dispatchImmediate({ type: 'jump_to_beacon', beaconId: curBeacon.id });
        return;
      }
      if (state.fuel <= 0 && !hasUsableFuelStore(state) && pointInRect(pt.x, pt.y, modal.distressButton)) {
        dispatchImmediate({ type: 'wait_distress_fuel' });
        return;
      }
      const beaconId = hitTestSectorBeacon(state, pt.x, pt.y, activeLayout);
      if (beaconId) {
        dispatchImmediate({ type: 'jump_to_beacon', beaconId });
      }
      return;
    }

    if (state.mode === 'sector_tree') {
      if (isRight) return;
      const layout = getSectorTreeModalLayout(activeLayout);
      if (pointInRect(pt.x, pt.y, layout.backButton)) {
        dispatchImmediate({ type: 'close_overlay_screen' });
        return;
      }
      const nodeId = hitTestSectorTreeNode(state, pt.x, pt.y, activeLayout);
      if (nodeId) {
        dispatchImmediate({ type: 'select_next_sector', nodeId });
      }
      return;
    }

    if (state.mode === 'event' && state.activeEvent) {
      if (isRight) return;
      const layout = getEventModalLayout(state.activeEvent.choices.length, activeLayout);
      if (state.activeEvent.resolvedText !== null) {
        if (pointInRect(pt.x, pt.y, layout.continueButton)) {
          dispatchImmediate({ type: 'continue_event' });
        }
        return;
      }
      for (let i = 0; i < layout.choiceRects.length; i += 1) {
        if (pointInRect(pt.x, pt.y, layout.choiceRects[i]!)) {
          dispatchImmediate({ type: 'select_event_choice', choiceIndex: i });
          return;
        }
      }
      return;
    }

    if (state.surrenderOffer) {
      if (isRight) return;
      const layout = getSurrenderModalLayout(state.surrenderOffer.isSlaver, activeLayout);
      if (pointInRect(pt.x, pt.y, layout.acceptButton)) {
        dispatchImmediate({ type: 'respond_surrender', choice: 'accept' });
        return;
      }
      if (layout.ransomButton && pointInRect(pt.x, pt.y, layout.ransomButton)) {
        dispatchImmediate({ type: 'respond_surrender', choice: 'ransom' });
        return;
      }
      if (pointInRect(pt.x, pt.y, layout.refuseButton)) {
        dispatchImmediate({ type: 'respond_surrender', choice: 'refuse' });
        return;
      }
      return;
    }

    if (state.victoryReward) {
      if (!isRight && pointInRect(pt.x, pt.y, getVictoryModalRects(activeLayout).claimButton)) {
        dispatchImmediate({ type: 'claim_victory_reward' });
      }
      return;
    }

    if (state.mode === 'victory') {
      if (isRight) return;
      const vic = getRunVictoryLayout(activeLayout);
      if (pointInRect(pt.x, pt.y, vic.playAgainButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'combat', peaceful: true });
      } else if (pointInRect(pt.x, pt.y, vic.hangarButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'hangar' });
      }
      return;
    }

    if (state.mode === 'defeat') {
      if (isRight) return;
      const def = getDefeatModalRects(activeLayout);
      if (pointInRect(pt.x, pt.y, def.restartButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'combat', peaceful: true });
      } else if (pointInRect(pt.x, pt.y, def.hangarButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'hangar' });
      }
      return;
    }

    if (state.mode === 'store') {
      if (isRight) return;
      const storeLayout = getStoreModalLayout(state, activeLayout);
      if (pointInRect(pt.x, pt.y, storeLayout.leaveButton)) {
        dispatchImmediate({ type: 'open_sector_map' });
        return;
      }
      for (const tab of storeLayout.pageTabs) {
        if (pointInRect(pt.x, pt.y, tab.rect)) {
          dispatchImmediate({ type: 'set_store_page', page: tab.page });
          return;
        }
      }
      const activeEntries =
        state.storePage === 1
          ? [...storeLayout.drones, ...storeLayout.augments, ...storeLayout.crew]
          : [...storeLayout.supplies, ...storeLayout.weapons, ...storeLayout.systems, ...storeLayout.upgrades];
      for (const entry of activeEntries) {
        if (pointInRect(pt.x, pt.y, entry.rect)) {
          dispatchImmediate({ type: 'buy_store_item', item: entry.item });
          return;
        }
      }
      return;
    }

    // 3B. Peaceful Sector 1 Beacon 0 Mission Briefing card buttons
    if (
      !isRight &&
      briefingVisible &&
      state.mode === 'combat' &&
      !state.enemy &&
      state.sectorIndex === 0 &&
      state.encounterIndex === 0
    ) {
      const bLayout = getBeaconBriefingLayout(activeLayout);
      if (pointInRect(pt.x, pt.y, bLayout.jumpButton)) {
        dispatchImmediate({ type: 'open_sector_map' });
        return;
      }
      if (pointInRect(pt.x, pt.y, bLayout.upgradeButton)) {
        dispatchImmediate({ type: 'open_ship_upgrade' });
        return;
      }
      if (pointInRect(pt.x, pt.y, bLayout.dismissButton)) {
        briefingVisible = false;
        uiDirty = true;
        return;
      }
    }

    // 4. Right-click cancels armed tactical system / weapon targeting first
    if (isRight && state.activeTargetMode !== 'none') {
      dispatchImmediate({ type: 'set_target_mode', mode: 'none' });
      return;
    }
    if (isRight && state.selectedWeaponSlot !== null) {
      dispatchImmediate({ type: 'select_weapon', slotIndex: null });
      return;
    }

    // 4B. Prism quick Room Lockdown banner button inside player pane
    const lockRect = getPrismLockdownBannerRect(state, activeLayout);
    if (!isRight && lockRect && pointInRect(pt.x, pt.y, lockRect)) {
      triggerSelectedPrismLockdown();
      return;
    }

    // 5. Left crew rail (Save/Recall + Crew Cards across both ships + Prism inline LCK trigger)
    const stBtns = getCrewStationButtonRects(activeLayout);
    if (!isRight && pointInRect(pt.x, pt.y, stBtns.save)) {
      dispatchImmediate({ type: 'save_battle_stations' });
      return;
    }
    if (!isRight && pointInRect(pt.x, pt.y, stBtns.recall)) {
      dispatchImmediate({ type: 'recall_battle_stations' });
      return;
    }
    for (const card of getCrewCardRects(state, activeLayout)) {
      if (card.abilityRect && !isRight && pointInRect(pt.x, pt.y, card.abilityRect)) {
        dispatchImmediate({ type: 'activate_crew_ability', crewId: card.crewId });
        return;
      }
      if (pointInRect(pt.x, pt.y, card.rect)) {
        const nextIds = ev.shiftKey
          ? Array.from(new Set([...state.selectedCrewIds, card.crewId]))
          : [card.crewId];
        dispatchImmediate({ type: 'select_crew', crewIds: nextIds });
        return;
      }
    }

    // 6. Bottom active system power columns & tactical activation chips
    for (const col of getActiveSystemColumnRects(state.player, activeLayout)) {
      if (col.secondaryActionRect && !isRight && pointInRect(pt.x, pt.y, col.secondaryActionRect) && col.systemId === 'teleporter') {
        dispatchImmediate({ type: 'set_target_mode', mode: 'teleporter_recall' });
        return;
      }
      if (col.actionRect && !isRight && pointInRect(pt.x, pt.y, col.actionRect)) {
        if (col.systemId === 'cloaking') {
          dispatchImmediate({ type: 'activate_cloak' });
        } else if (col.systemId === 'teleporter') {
          dispatchImmediate({ type: 'set_target_mode', mode: 'teleporter_send' });
        } else if (col.systemId === 'hacking') {
          triggerHackingControl();
        } else if (col.systemId === 'mind_control') {
          dispatchImmediate({ type: 'set_target_mode', mode: 'mind_control' });
        }
        return;
      }
      if (pointInRect(pt.x, pt.y, col.rect)) {
        dispatchImmediate({ type: 'adjust_system_power', systemId: col.systemId, delta: isRight ? -1 : 1 });
        return;
      }
    }

    // 7. Bottom weapon tray (`Ctrl+Click` autofire, `Shift+Click` Volley-Sync, RMB depower, LMB arm)
    const wTray = getWeaponTrayRects(activeLayout);
    for (let i = 0; i < wTray.slots.length; i += 1) {
      const slotRect = wTray.slots[i]!;
      if (!pointInRect(pt.x, pt.y, slotRect)) continue;
      if (isRight) {
        dispatchImmediate({ type: 'set_weapon_power', slotIndex: i, powered: false });
      } else if (ev.ctrlKey) {
        dispatchImmediate({ type: 'toggle_weapon_autofire', slotIndex: i });
      } else if (ev.shiftKey) {
        dispatchImmediate({ type: 'cycle_weapon_volley_sync', slotIndex: i });
      } else {
        dispatchImmediate({ type: 'select_weapon', slotIndex: i });
      }
      return;
    }
    if (!isRight && pointInRect(pt.x, pt.y, wTray.autoButton)) {
      dispatchImmediate({ type: 'toggle_global_autofire' });
      return;
    }
    if (!isRight && pointInRect(pt.x, pt.y, wTray.syncButton)) {
      const anySynced = state.player.weapons.some((w) => w.volleySyncGroup !== null);
      const nextGroup = anySynced ? null : 1;
      for (const w of state.player.weapons) {
        if (w.powered || nextGroup === null) {
          dispatchImmediate({ type: 'toggle_weapon_volley_sync', slotIndex: w.slotIndex, group: nextGroup });
        }
      }
      return;
    }

    // 7B. Bottom Drone Control slots (LMB toggle power/deploy, RMB depower)
    if (state.player.systems.some((s) => s.id === 'drones') || state.player.drones.length > 0) {
      const dRects = getDroneTrayRects(activeLayout);
      for (let i = 0; i < dRects.length; i += 1) {
        if (!pointInRect(pt.x, pt.y, dRects[i]!)) continue;
        const slot = state.player.drones[i];
        if (!slot) return;
        dispatchImmediate({ type: 'set_drone_power', slotIndex: i, powered: isRight ? false : !slot.powered });
        return;
      }
    }

    // 8. Subsystems airlock open/close buttons & Backup Battery trigger
    const batRect = getBatteryButtonRect(state.player, activeLayout);
    if (!isRight && batRect && pointInRect(pt.x, pt.y, batRect)) {
      dispatchImmediate({ type: 'activate_battery' });
      return;
    }
    const airBtns = getAirlockControlRects(activeLayout);
    if (!isRight && pointInRect(pt.x, pt.y, airBtns.openAll)) {
      dispatchImmediate({ type: 'set_all_doors', open: true, includeAirlocks: true });
      return;
    }
    if (!isRight && pointInRect(pt.x, pt.y, airBtns.closeAll)) {
      dispatchImmediate({ type: 'set_all_doors', open: false, includeAirlocks: true });
      return;
    }

    const shifts = computeViewportShipShifts(activeLayout, state.isBossEncounter);

    // 8B. Active tactical target mode resolution (Teleporter Send/Recall, Hacking Pod, Mind Control)
    if (!isRight && state.activeTargetMode !== 'none') {
      if (state.activeTargetMode === 'mind_control') {
        const targetCrewId = hitTestMindControlTarget(state, pt.x, pt.y, activeLayout);
        if (targetCrewId) {
          dispatchImmediate({ type: 'activate_mind_control', targetCrewId });
        }
        return;
      }
      if (state.enemy) {
        const enemyRoomId = hitTestRoom(state.enemy, pt.x, pt.y, shifts.enemy);
        if (enemyRoomId !== null) {
          if (state.activeTargetMode === 'teleporter_send') {
            dispatchImmediate({ type: 'activate_teleporter', mode: 'send', sourceRoomId: -1, targetRoomId: enemyRoomId });
          } else if (state.activeTargetMode === 'teleporter_recall') {
            dispatchImmediate({ type: 'activate_teleporter', mode: 'recall', sourceRoomId: enemyRoomId, targetRoomId: -1 });
          } else if (state.activeTargetMode === 'hacking') {
            dispatchImmediate({ type: 'activate_hacking', targetRoomId: enemyRoomId });
          }
        }
      }
      return;
    }

    // 9. Enemy room targeting & player boarder selection/movement on hostile deck
    if (state.enemy) {
      const enemyRoomId = hitTestRoom(state.enemy, pt.x, pt.y, shifts.enemy);
      if (isRight && enemyRoomId !== null && state.selectedCrewIds.length > 0) {
        const selectedBoarders = state.selectedCrewIds.filter((id) =>
          state.enemy!.crew.some((c) => c.id === id && c.owner === 'player' && c.hp > 0),
        );
        if (selectedBoarders.length > 0) {
          dispatchImmediate({ type: 'order_boarder_move', crewIds: selectedBoarders, targetRoomId: enemyRoomId });
          return;
        }
      }
      if (!isRight && state.selectedWeaponSlot === null) {
        const boarderId = hitTestPlayerCrewOnDeck(state.enemy, pt.x, pt.y, shifts.enemy);
        if (boarderId) {
          const nextIds = ev.shiftKey
            ? Array.from(new Set([...state.selectedCrewIds, boarderId]))
            : [boarderId];
          dispatchImmediate({ type: 'select_crew', crewIds: nextIds });
          return;
        }
      }
      if (!isRight && enemyRoomId !== null) {
        let slotIdx = state.selectedWeaponSlot;
        if (slotIdx === null) {
          const untargeted = state.player.weapons.find((w) => w.powered && w.targetRoomId === null);
          slotIdx = untargeted ? untargeted.slotIndex : (state.player.weapons.find((w) => w.powered)?.slotIndex ?? null);
        }
        if (slotIdx !== null) {
          const slot = state.player.weapons[slotIdx];
          if (slot && getWeaponBlueprint(slot.blueprintId).family === 'beam') {
            beamDragStart = pt;
            state = { ...state, selectedWeaponSlot: slotIdx };
            uiDirty = true;
            return;
          }
          dispatchImmediate({ type: 'target_weapon', slotIndex: slotIdx, roomId: enemyRoomId });
        }
        return;
      }
    }

    // 10. Player door toggles (LMB click when not aiming a weapon)
    if (!isRight && state.selectedWeaponSlot === null) {
      const doorId = hitTestDoor(state.player, pt.x, pt.y, shifts.player);
      if (doorId !== null) {
        dispatchImmediate({ type: 'toggle_door', doorId });
        return;
      }
    }

    // 11. Player crew click/drag & move orders
    const playerRoomId = hitTestRoom(state.player, pt.x, pt.y, shifts.player);
    if (!isRight) {
      const crewId = hitTestPlayerCrewOnDeck(state.player, pt.x, pt.y, shifts.player);
      if (crewId) {
        const nextIds = ev.shiftKey
          ? Array.from(new Set([...state.selectedCrewIds, crewId]))
          : [crewId];
        dispatchImmediate({ type: 'select_crew', crewIds: nextIds });
        pendingCrewDragId = crewId;
        pendingDragOrigin = pt;
        return;
      }
      if (playerRoomId !== null && state.selectedCrewIds.length > 0 && state.selectedWeaponSlot === null) {
        dispatchImmediate({ type: 'order_crew_move', crewIds: state.selectedCrewIds, targetRoomId: playerRoomId });
      }
    } else if (playerRoomId !== null && state.selectedCrewIds.length > 0) {
      dispatchImmediate({ type: 'order_crew_move', crewIds: state.selectedCrewIds, targetRoomId: playerRoomId });
    }
  });

  const handlePointerUp = (clientX: number, clientY: number): void => {
    const pt = clientToLogical(clientX, clientY);
    const shifts = computeViewportShipShifts(activeLayout, state.isBossEncounter);
    if (draggingCrewIds.length > 0) {
      const dropRoom = hitTestRoom(state.player, pt.x, pt.y, shifts.player);
      if (dropRoom !== null) {
        dispatchImmediate({ type: 'order_crew_move', crewIds: draggingCrewIds, targetRoomId: dropRoom });
      }
    }
    if (beamDragStart && state.enemy && state.selectedWeaponSlot !== null) {
      const startRoom = hitTestRoom(state.enemy, beamDragStart.x, beamDragStart.y, shifts.enemy);
      if (startRoom !== null) {
        const draggedFar = Math.hypot(pt.x - beamDragStart.x, pt.y - beamDragStart.y) >= 8;
        dispatchImmediate({
          type: 'target_weapon',
          slotIndex: state.selectedWeaponSlot,
          roomId: startRoom,
          point: draggedFar ? { x: beamDragStart.x - shifts.enemy.x, y: beamDragStart.y - shifts.enemy.y } : undefined,
          beamEnd: draggedFar ? { x: pt.x - shifts.enemy.x, y: pt.y - shifts.enemy.y } : undefined,
        });
      }
    }
    pendingCrewDragId = null;
    pendingDragOrigin = null;
    draggingCrewIds = [];
    beamDragStart = null;
    applyCursorStyle();
    uiDirty = true;
  };

  window.addEventListener('pointerup', (ev) => handlePointerUp(ev.clientX, ev.clientY));

  window.addEventListener('keydown', (ev) => {
    if (ev.key === PLAYTEST_DRAWER_HOTKEY) {
      ev.preventDefault();
      dispatchImmediate({ type: 'debug', action: { type: 'toggle_drawer' } });
      return;
    }
    if (ev.key.toLowerCase() === 'm' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      if (!ev.repeat) {
        if (ev.shiftKey) audio.toggleMute('music');
        else audio.toggleMasterMute();
        refreshHoverTargets();
        uiDirty = true;
      }
      return;
    }
    if (ev.key.toLowerCase() === 'o' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      if (!ev.repeat && !state.playtest.visible) {
        ev.preventDefault();
        toggleSettingsModal();
      }
      return;
    }
    if (ev.key === '?' || ev.key === 'F1') {
      ev.preventDefault();
      if (!state.playtest.visible) {
        toggleHelpModal();
      }
      return;
    }
    if (settingsOpen) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        toggleSettingsModal();
      }
      return;
    }
    if (helpOpen) {
      if (ev.key === 'Escape' || ev.code === 'Space') {
        ev.preventDefault();
        toggleHelpModal();
      }
      return;
    }
    if (state.mode === 'title' && !state.playtest.visible) {
      if (ev.key === 'Enter' || ev.code === 'Space') {
        ev.preventDefault();
        dispatchImmediate({ type: 'open_hangar' });
      }
      return;
    }
    if (state.mode === 'hangar' && !state.playtest.visible) {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        dispatchImmediate({ type: 'open_title' });
        return;
      }
      const lowerH = ev.key.toLowerCase();
      if (ev.key === 'ArrowLeft' || lowerH === 'a') {
        ev.preventDefault();
        cycleHangarShip(-1);
        return;
      }
      if (ev.key === 'ArrowRight' || lowerH === 'd') {
        ev.preventDefault();
        cycleHangarShip(1);
        return;
      }
      if (ev.key >= '1' && ev.key <= '7') {
        const bp = PLAYER_HULL_POOL[Number(ev.key) - 1];
        if (bp) dispatchImmediate({ type: 'select_hangar_ship', shipId: bp.id });
        return;
      }
      if (ev.key === 'Enter' || ev.code === 'Space') {
        ev.preventDefault();
        dispatchImmediate({ type: 'launch_hangar_ship' });
        return;
      }
    }
    if (state.mode === 'event' && state.activeEvent && !state.playtest.visible) {
      if (state.activeEvent.resolvedText !== null && (ev.key === 'Enter' || ev.code === 'Space')) {
        ev.preventDefault();
        dispatchImmediate({ type: 'continue_event' });
        return;
      }
      if (state.activeEvent.resolvedText === null && ev.key >= '1' && ev.key <= '6') {
        ev.preventDefault();
        dispatchImmediate({ type: 'select_event_choice', choiceIndex: Number(ev.key) - 1 });
        return;
      }
    }
    if (state.surrenderOffer && !state.playtest.visible) {
      if (ev.key === '1') {
        ev.preventDefault();
        dispatchImmediate({ type: 'respond_surrender', choice: 'accept' });
        return;
      }
      if (ev.key === '2') {
        ev.preventDefault();
        dispatchImmediate({ type: 'respond_surrender', choice: state.surrenderOffer.isSlaver ? 'ransom' : 'refuse' });
        return;
      }
      if (ev.key === '3' && state.surrenderOffer.isSlaver) {
        ev.preventDefault();
        dispatchImmediate({ type: 'respond_surrender', choice: 'refuse' });
        return;
      }
    }
    if (ev.code === 'Space') {
      ev.preventDefault();
      if (state.mode === 'defeat' || state.mode === 'victory') return;
      if (transitions.isHullBreakupActive) {
        if (transitions.skipHullBreakupIfPastMin(0.35)) {
          audio.emitTransition('onModalOpen', { modalId: 'victory_reward' });
          uiDirty = true;
        }
        return;
      }
      if (transitions.isJumpActive) return;
      dispatchImmediate({ type: 'toggle_pause' });
      return;
    }
    if (ev.key === 'Escape') {
      ev.preventDefault();
      pendingCrewDragId = null;
      pendingDragOrigin = null;
      draggingCrewIds = [];
      beamDragStart = null;
      if (state.playtest.visible) {
        dispatchImmediate({ type: 'debug', action: { type: 'toggle_drawer' } });
      } else {
        dispatchImmediate({ type: 'close_overlay_screen' });
        syncDrawerCapture(guard, false, safeExitPointerLock);
        refreshHoverTargets();
        applyCursorStyle();
      }
      return;
    }
    if (state.mode === 'defeat' || state.mode === 'victory') {
      return;
    }
    if (ev.key >= '1' && ev.key <= '4') {
      const slot = Number(ev.key) - 1;
      if (ev.ctrlKey) {
        ev.preventDefault();
        dispatchImmediate({ type: 'toggle_weapon_autofire', slotIndex: slot });
      } else if (ev.shiftKey) {
        dispatchImmediate({ type: 'cycle_weapon_volley_sync', slotIndex: slot });
      } else {
        dispatchImmediate({ type: 'select_weapon', slotIndex: slot });
      }
      return;
    }
    if (ev.key >= '5' && ev.key <= '7' && state.mode === 'combat') {
      const dIdx = Number(ev.key) - 5;
      const dSlot = state.player.drones[dIdx];
      if (dSlot) {
        dispatchImmediate({ type: 'set_drone_power', slotIndex: dIdx, powered: !dSlot.powered });
      }
      return;
    }
    if (ev.key === '[' || ev.key === '-') {
      const idx = SPEED_LADDER.indexOf(state.activeSpeed);
      const nextSpd = SPEED_LADDER[Math.max(0, idx - 1)] ?? 0.5;
      dispatchImmediate({ type: 'set_speed', speed: nextSpd });
      return;
    }
    if (ev.key === ']' || ev.key === '=' || ev.key === '+') {
      const idx = SPEED_LADDER.indexOf(state.activeSpeed);
      const nextSpd = SPEED_LADDER[Math.min(SPEED_LADDER.length - 1, idx + 1)] ?? 2;
      dispatchImmediate({ type: 'set_speed', speed: nextSpd });
      return;
    }
    const lower = ev.key.toLowerCase();
    if (lower === 'z') {
      dispatchImmediate({ type: 'set_all_doors', open: true, includeAirlocks: ev.shiftKey });
    } else if (lower === 'x') {
      dispatchImmediate({ type: 'set_all_doors', open: false, includeAirlocks: true });
    } else if (ev.key === 'Enter' && state.mode === 'combat' && !state.victoryReward) {
      dispatchImmediate({ type: 'save_battle_stations' });
    } else if (lower === 'r' && state.mode === 'combat' && !state.victoryReward) {
      dispatchImmediate({ type: 'recall_battle_stations' });
    } else if (lower === 'c' && state.mode === 'combat') {
      dispatchImmediate({ type: 'activate_cloak' });
    } else if (lower === 't' && state.mode === 'combat') {
      dispatchImmediate({ type: 'set_target_mode', mode: 'teleporter_send' });
    } else if (lower === 'g' && state.mode === 'combat') {
      dispatchImmediate({ type: 'set_target_mode', mode: 'teleporter_recall' });
    } else if (lower === 'k' && state.mode === 'combat') {
      triggerHackingControl();
    } else if (lower === 'n' && state.mode === 'combat') {
      dispatchImmediate({ type: 'set_target_mode', mode: 'mind_control' });
    } else if (lower === 'b' && state.mode === 'combat') {
      dispatchImmediate({ type: 'activate_battery' });
    } else if (lower === 'l' && state.mode === 'combat') {
      triggerSelectedPrismLockdown();
    } else if (lower === 'v' && state.mode === 'combat') {
      dispatchImmediate({ type: 'toggle_global_autofire' });
    } else if (lower === 'j') {
      if (
        state.mode !== 'title' &&
        state.mode !== 'hangar' &&
        state.mode !== 'event' &&
        !state.activeEvent &&
        !state.surrenderOffer &&
        !transitions.isJumpActive &&
        !transitions.isHullBreakupActive
      ) {
        dispatchImmediate({ type: 'open_sector_map' });
      }
    } else if (lower === 'u') {
      if (
        state.mode !== 'title' &&
        state.mode !== 'hangar' &&
        state.mode !== 'event' &&
        state.mode !== 'sector_tree' &&
        !state.activeEvent &&
        !state.surrenderOffer &&
        !state.victoryReward &&
        !transitions.isJumpActive &&
        !transitions.isHullBreakupActive
      ) {
        dispatchImmediate({ type: 'open_ship_upgrade' });
      }
    } else if (lower === 'h') {
      dispatchImmediate({ type: 'debug', action: { type: 'toggle_flag', flag: 'showHitPlanes' } });
    }
  });

  const render = (alpha: number): void => {
    // Preserve full continuous sub-tick alpha inside [0, 1] while sprites quantize strictly to 1x logical grid
    lastAlpha = interpolateCoord(0, 1, alpha);
    lastRenderSample = sampleInterpolatedRenderState(state, lastAlpha, activeLayout);
    renderGameFrame(ctx, state, getUiState(), lastAlpha);
    renderFrameCount += 1;
    uiDirty = false;
  };

  window.__IRON_VECTOR__ = {
    getSnapshot: () => ({
      state,
      hash: hashSimState(state),
      ui: getUiState(),
      targetingActive: guard.targetingActive,
      pointerMoveCount: guard.pointerMoveCount,
      suppressedDriftSamples: guard.suppressedDriftSamples,
      atlasLoaded,
      spriteCount: getLoadedSpriteCount(),
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      cssWidth: currentScale.cssWidth,
      cssHeight: currentScale.cssHeight,
      integerScale: currentScale.scale,
      scaleMode: videoSettings.scaleMode,
      viewportPreset: videoSettings.viewportPreset,
      showPerfBadge: videoSettings.showPerfBadge,
      video: videoSettings,
      hiScale: DISPLAY_CONTRACT.hiScale,
      fpsCap,
      lastAlpha,
      renderFrameCount,
      renderFrame: lastRenderSample,
      audio: audio.getSnapshot(),
      transition: transitions.getRenderState(),
      tutorial,
      helpOpen,
      settingsOpen,
      briefingVisible,
      hoverTooltip: currentTooltip,
    }),
    dispatch: (command: Wave1Command) => {
      dispatchImmediate(command, true);
      render(state.paused ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    },
    setFpsCap: (cap: FpsCapOption) => {
      setFpsCap(cap);
      render(state.paused ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    },
    setVideoSettings: (patch: Partial<VideoSettings>) => {
      setVideoSettings(patch);
      render(state.paused ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    },
    toggleSettingsModal: () => {
      toggleSettingsModal();
      render(state.paused ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    },
    setTransitionHooks: (hooks: AudioTransitionHooks) => {
      audio.setTransitionHooks(hooks);
    },
    advanceTransitionMs: (ms: number) => {
      let rem = Math.max(0, ms) / 1000;
      while (rem > 0) {
        const chunk = Math.min(0.05, rem);
        processTransitionEvents(chunk);
        rem -= chunk;
      }
      refreshHoverTargets();
      render(state.paused ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    },
    stepTicks: (count: number) => {
      let remaining = Math.max(0, Math.min(7200, Math.trunc(count)));
      while (remaining > 0) {
        const chunk = Math.min(600, remaining);
        state = stepSim(state, [{ type: 'debug', action: { type: 'step_ticks', count: chunk } }], false).state;
        remaining -= chunk;
      }
      accumulator = 0;
      refreshHoverTargets();
      render(1);
    },
    pollGamepads: () => filterGamepadMove(guard, readConnectedGamepads()),
  };

  const resolveTelemetryPhase = (): string => {
    const tr = transitions.getRenderState();
    if (tr.jumpPhase !== 'none') return `jump_${tr.jumpPhase}`;
    if (transitions.isEnemyIntroActive) return 'enemy_intro';
    if (transitions.isHullBreakupActive) return 'hull_breakup';
    if (state.mode === 'combat') {
      if (state.enemy && state.enemy.hull > 0) {
        const bossPhase = getFlagshipPhaseFromBlueprintId(state.enemy.blueprintId);
        return bossPhase !== null ? `boss_phase_${bossPhase}` : 'combat_active';
      }
      return 'beacon_idle';
    }
    return state.mode;
  };

  Object.defineProperty(window, '__KRUNKED_QA__', {
    configurable: true,
    enumerable: true,
    get: (): Readonly<KrunkedQaTelemetry> => {
      const ownedCrew = getAllOwnedPlayerCrew(state);
      const crewHp = Math.round(ownedCrew.reduce((sum, c) => sum + c.hp, 0));
      const audioSnap = audio.getSnapshot();
      return Object.freeze({
        hp: state.player.hull,
        maxHp: state.player.maxHull,
        hull: state.player.hull,
        maxHull: state.player.maxHull,
        crewHp,
        crewAlive: ownedCrew.length,
        enemyHull: state.enemy ? state.enemy.hull : null,
        enemyMaxHull: state.enemy ? state.enemy.maxHull : null,
        sector: state.sectorIndex + 1,
        sectorIndex: state.sectorIndex,
        beacon: state.sectorMap.currentBeaconId,
        encounterIndex: state.encounterIndex,
        screen: state.mode,
        phase: resolveTelemetryPhase(),
        activeModal: state.playtest.visible ? 'playtest' : resolveActiveModalId(),
        paused: state.paused,
        speed: state.speed,
        tick: state.tick,
        renderFps,
        simHz,
        consoleErrorCount,
        tutorialPhase: tutorial.phase,
        tutorialStep: tutorial.step,
        audioScene: audioSnap.music?.scene ?? null,
        audioMuffled: audioSnap.music?.muffled ?? null,
      });
    },
  });

  void loadAtlases().then((result) => {
    if (result.stale) return;
    atlasLoaded = result.loaded;
    canvas.dataset.atlasLoaded = result.loaded ? 'true' : 'false';
    canvas.dataset.spriteCount = String(result.spriteCount);
    render(1);
  });

  let lastMs = performance.now();
  let accumulator = 0;

  const frame = (nowMs: number): void => {
    const rawDelta = Math.min(SIM_CLOCK.maxFrameDeltaSec, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    // Suppress idle gamepad resting axis drift; only nudge cursor on intentional movement
    const padMove = filterGamepadMove(guard, readConnectedGamepads());
    if (padMove.active && (padMove.dx !== 0 || padMove.dy !== 0) && !state.playtest.visible) {
      guard.pointerX = Math.max(0, Math.min(activeLayout.viewport.w - 1, Math.round(guard.pointerX + padMove.dx * 220 * rawDelta)));
      guard.pointerY = Math.max(0, Math.min(activeLayout.viewport.h - 1, Math.round(guard.pointerY + padMove.dy * 220 * rawDelta)));
      guard.pointerInside = true;
      refreshHoverTargets();
      uiDirty = true;
    }

    processTransitionEvents(rawDelta);

    const freezeForTransition = transitions.shouldFreezeCombatClock;
    const speed = state.paused || freezeForTransition ? 0 : state.activeSpeed;
    accumulator += rawDelta * speed;
    if (commandQueue.length > 0) {
      const batch = commandQueue.splice(0, commandQueue.length);
      const wasVisible = state.playtest.visible;
      advanceSim(batch, false);
      flushDrawerTransition(wasVisible);
      uiDirty = true;
    }
    let steppedTicks = 0;
    while (accumulator >= SIM_CLOCK.fixedDtSec) {
      advanceSim([], true);
      accumulator -= SIM_CLOCK.fixedDtSec;
      ticksInWindow += 1;
      steppedTicks += 1;
    }
    if (steppedTicks > 0) {
      refreshHoverTargets();
      applyCursorStyle();
    }
    const passiveVisualAnim =
      state.mode === 'title' ||
      state.mode === 'hangar' ||
      transitions.isAnyMotionActive ||
      tutorial.phase === 'active' ||
      (briefingVisible && state.mode === 'combat' && !state.enemy);
    if (passiveVisualAnim) {
      uiDirty = true;
    }

    audio.onFrame(state);

    const dueForRender = consumeRenderBudget(framePacer, rawDelta * 1000, fpsCap, uiDirty);
    if (dueForRender) {
      framesInWindow += 1;
      render(speed === 0 ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    }

    const elapsedMs = nowMs - telemetryStartMs;
    if (elapsedMs >= 500) {
      renderFps = Math.max(1, Math.round((framesInWindow * 1000) / elapsedMs));
      simHz = state.paused ? 0 : Math.round((ticksInWindow * 1000) / elapsedMs);
      framesInWindow = 0;
      ticksInWindow = 0;
      telemetryStartMs = nowMs;
    }

    requestAnimationFrame(frame);
  };

  canvas.setAttribute('tabindex', '0');
  render(1);
  requestAnimationFrame(frame);
}

bootstrap();
