/**
 * IRON VECTOR (`krunked-ftl`) — Wave 1B Playable Dual-Ship Vertical Slice Entrypoint.
 *
 * Locks the logical framebuffer permanently at `640x360` (`hiScale = 1`) with integer CSS
 * display scaling `1x..6x`, `imageSmoothingEnabled = false`, a fixed `60 Hz` deterministic
 * simulation step (`SIM_CLOCK`), live pointer & keyboard controls, resting gamepad drift
 * suppression, immediate post-`F9`/`Esc` targeting recovery, and a debug inspection hook.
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
import { getLoadedSpriteCount, loadAtlases } from './assets/atlasLoader';
import { GameAudio, type AudioSnapshot } from './audio/gameAudio';
import { AUDIO_LEVEL_MAX, type AudioLevel } from './audio/settings';
import {
  DISPLAY_CONTRACT,
  PLAYTEST_DRAWER_HOTKEY,
  SIM_CLOCK,
  SPECIES_SPECS,
  computeIntegerScale,
  interpolateCoord,
  type ActiveSimSpeed,
  type FpsCapOption,
  type Point2,
  type SpeciesId,
} from './contracts';
import {
  renderGameFrame,
  sampleInterpolatedRenderState,
  type InterpolatedRenderFrameSample,
  type RenderUiOverlayState,
} from './render/atlasRenderer';
import {
  getActiveSystemColumnRects,
  getAirlockControlRects,
  getAllOwnedPlayerCrew,
  getBatteryButtonRect,
  getCrewCardRects,
  getCrewStationButtonRects,
  getDefeatModalRects,
  getDroneTrayRects,
  getEventModalLayout,
  getFpsCapChipRect,
  getHangarScreenLayout,
  getJumpButtonRect,
  getPlaytestDrawerLayout,
  getPrismLockdownBannerRect,
  getRunVictoryLayout,
  getSectorMapModalRects,
  getSectorTreeModalLayout,
  getSpeedChipRects,
  getStoreModalLayout,
  getSurrenderModalLayout,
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
} from './render/hitTest';
import {
  PLAYER_HULL_POOL,
  canPlayerOpenJumpMap,
  createInitialSimState,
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
    readonly hiScale: number;
    readonly fpsCap: FpsCapOption;
    readonly lastAlpha: number;
    readonly renderFrameCount: number;
    readonly renderFrame: InterpolatedRenderFrameSample;
    readonly audio: AudioSnapshot;
  };
  dispatch(command: Wave1Command): void;
  setFpsCap(cap: FpsCapOption): void;
  stepTicks(count: number): void;
  pollGamepads(): { readonly dx: number; readonly dy: number; readonly active: boolean };
}

declare global {
  interface Window {
    __IRON_VECTOR__?: IronVectorDebugHandle;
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

  let currentScale = computeIntegerScale(window.innerWidth, window.innerHeight);
  const applyScale = (): void => {
    currentScale = computeIntegerScale(window.innerWidth, window.innerHeight);
    canvas.style.width = `${currentScale.cssWidth}px`;
    canvas.style.height = `${currentScale.cssHeight}px`;
    canvas.dataset.integerScale = String(currentScale.scale);
  };
  applyScale();
  window.addEventListener('resize', applyScale);

  let state: SimState = createInitialSimState(0x51a7f00d, 'standard', 'vanguard_a', 'hangar');
  let atlasLoaded = false;
  const guard = createInputGuard();
  let pendingCrewDragId: string | null = null;
  let pendingDragOrigin: Point2 | null = null;
  let draggingCrewIds: readonly string[] = [];
  let beamDragStart: Point2 | null = null;
  let hoveredEnemyRoomId: number | null = null;
  let hoveredPlayerRoomId: number | null = null;
  let hoveredDoorId: number | null = null;
  let renderFps = 60;
  let simHz: number = SIM_CLOCK.tickHz;
  let fpsCap: FpsCapOption = loadInitialFpsCap();
  const framePacer = createFramePacer();
  let framesInWindow = 0;
  let ticksInWindow = 0;
  let renderFrameCount = 0;
  let telemetryStartMs = performance.now();
  let lastAlpha = 1;
  let uiDirty = true;
  let lastRenderSample: InterpolatedRenderFrameSample = sampleInterpolatedRenderState(state, 1);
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

  const getUiState = (): RenderUiOverlayState => ({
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
  });

  /** Advances the sim and lets the audio director hear exactly what changed. */
  const advanceSim = (commands: readonly Wave1Command[], advance: boolean): void => {
    const prev = state;
    const result = stepSim(prev, commands, advance);
    state = result.state;
    audio.onSimStep(prev, state, result.events, commands);
  };

  const refreshHoverTargets = (): void => {
    if (state.playtest.visible || !guard.pointerInside) {
      hoveredEnemyRoomId = null;
      hoveredPlayerRoomId = null;
      hoveredDoorId = null;
      return;
    }
    if (state.mode === 'sector_map') {
      hoveredEnemyRoomId = null;
      hoveredPlayerRoomId = null;
      hoveredDoorId = null;
      const beaconId = hitTestSectorBeacon(state, guard.pointerX, guard.pointerY);
      if (beaconId !== state.sectorMap.hoveredBeaconId) {
        state = stepSim(state, [{ type: 'hover_beacon', beaconId }], false).state;
      }
      return;
    }
    if (state.mode !== 'combat' || state.victoryReward) {
      hoveredEnemyRoomId = null;
      hoveredPlayerRoomId = null;
      hoveredDoorId = null;
      return;
    }
    hoveredEnemyRoomId = state.enemy ? hitTestRoom(state.enemy, guard.pointerX, guard.pointerY) : null;
    hoveredDoorId =
      state.selectedWeaponSlot === null && state.activeTargetMode === 'none'
        ? hitTestDoor(state.player, guard.pointerX, guard.pointerY)
        : null;
    hoveredPlayerRoomId = hoveredDoorId === null ? hitTestRoom(state.player, guard.pointerX, guard.pointerY) : null;
  };

  const applyCursorStyle = (): void => {
    if (state.playtest.visible) {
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
            pointInRect(guard.pointerX, guard.pointerY, getSectorMapModalRects().distressButton))))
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

  const dispatchImmediate = (cmd: Wave1Command): void => {
    if (cmd.type === 'debug' && cmd.action.type === 'set_fps_cap') {
      setFpsCap(cmd.action.cap);
      return;
    }
    const wasDrawerVisible = state.playtest.visible;
    advanceSim([cmd], false);
    flushDrawerTransition(wasDrawerVisible);
    refreshHoverTargets();
    applyCursorStyle();
    uiDirty = true;
  };

  const clientToLogical = (clientX: number, clientY: number): Point2 => {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : DISPLAY_CONTRACT.logicalWidth;
    const h = rect.height > 0 ? rect.height : DISPLAY_CONTRACT.logicalHeight;
    const lx = ((clientX - rect.left) / w) * DISPLAY_CONTRACT.logicalWidth;
    const ly = ((clientY - rect.top) / h) * DISPLAY_CONTRACT.logicalHeight;
    return {
      x: Math.max(0, Math.min(DISPLAY_CONTRACT.logicalWidth - 1, Math.floor(lx))),
      y: Math.max(0, Math.min(DISPLAY_CONTRACT.logicalHeight - 1, Math.floor(ly))),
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
    uiDirty = true;
    if (id.startsWith('ship:')) {
      dispatchImmediate({ type: 'debug_switch_ship', shipId: id.slice(5) });
      return;
    }
    if (id.startsWith('species:')) {
      dispatchImmediate({ type: 'debug_spawn_species', species: id.slice(8) as SpeciesId });
      return;
    }
    switch (id) {
      case 'open_hangar':
        dispatchImmediate({ type: 'open_hangar' });
        break;
      case 'fps_cap':
        setFpsCap(cycleFpsCap(fpsCap));
        break;
      case 'boss_sec8_map':
        dispatchImmediate({ type: 'debug_warp_sector8_citadel' });
        break;
      case 'boss_phase_1':
        dispatchImmediate({ type: 'debug', action: { type: 'jump_flagship_phase', phase: 1 } });
        break;
      case 'boss_phase_2':
        dispatchImmediate({ type: 'debug', action: { type: 'jump_flagship_phase', phase: 2 } });
        break;
      case 'boss_p2_surge':
        dispatchImmediate({ type: 'debug_trigger_boss_surge', phase: 2, surgeKind: 'drone_overload' });
        break;
      case 'boss_phase_3':
        dispatchImmediate({ type: 'debug', action: { type: 'jump_flagship_phase', phase: 3 } });
        break;
      case 'boss_p3_surge':
        dispatchImmediate({ type: 'debug_trigger_boss_surge', phase: 3 });
        break;
      case 'boss_kill_crew':
        dispatchImmediate({ type: 'debug_kill_all_boss_crew' });
        break;
      case 'boss_victory':
        dispatchImmediate({ type: 'debug_instant_victory' });
        break;
      case 'grant_all_systems':
        dispatchImmediate({ type: 'debug_grant_all_systems' });
        break;
      case 'drone_test':
        dispatchImmediate({ type: 'debug_trigger_drone_test' });
        break;
      case 'cloak_test':
        dispatchImmediate({ type: 'debug_trigger_cloak_test' });
        break;
      case 'hack_test':
        dispatchImmediate({ type: 'debug_trigger_hack_test' });
        break;
      case 'teleporter_test':
        dispatchImmediate({ type: 'debug_trigger_teleporter_test' });
        break;
      case 'mind_control_test':
        dispatchImmediate({ type: 'debug_trigger_mind_control_test' });
        break;
      case 'lockdown_test':
        dispatchImmediate({ type: 'debug_trigger_lockdown' });
        break;
      case 'battery_test':
        dispatchImmediate({ type: 'debug_trigger_battery_test' });
        break;
      case 'hazard_asteroids':
        dispatchImmediate({ type: 'debug_trigger_hazard', hazard: 'asteroids', primed: true });
        break;
      case 'hazard_solar_flare':
        dispatchImmediate({ type: 'debug_trigger_hazard', hazard: 'solar_flare', primed: true });
        break;
      case 'hazard_pulsar':
        dispatchImmediate({ type: 'debug_trigger_hazard', hazard: 'pulsar', primed: true });
        break;
      case 'hazard_ion_storm':
        dispatchImmediate({ type: 'debug_trigger_hazard', hazard: 'ion_storm', primed: true });
        break;
      case 'hazard_asb':
        dispatchImmediate({ type: 'debug_trigger_hazard', hazard: 'anti_ship_battery', primed: true });
        break;
      case 'hazard_clear':
        dispatchImmediate({ type: 'debug', action: { type: 'set_hazard', hazard: 'none' } });
        break;
      case 'open_blue_event':
        dispatchImmediate({ type: 'debug_open_blue_event' });
        break;
      case 'grant_scanner':
        dispatchImmediate({ type: 'debug_grant_scanner', toggle: true });
        break;
      case 'trigger_surrender':
        dispatchImmediate({ type: 'debug_trigger_surrender', isSlaver: true });
        break;
      case 'open_sector_tree':
        dispatchImmediate({ type: 'open_sector_tree' });
        break;
      case 'advance_sector':
        dispatchImmediate({ type: 'debug_advance_sector' });
        break;
      case 'god_mode':
        dispatchImmediate({ type: 'debug', action: { type: 'toggle_flag', flag: 'godMode' } });
        break;
      case 'max_ship':
        dispatchImmediate({ type: 'debug_max_ship' });
        break;
      case 'grant_scrap':
        dispatchImmediate({ type: 'debug', action: { type: 'grant_scrap', amount: 500 } });
        break;
      case 'instant_charge':
        dispatchImmediate({ type: 'debug_instant_charge' });
        break;
      case 'spawn_boarder':
        dispatchImmediate({ type: 'debug', action: { type: 'spawn_boarder', species: 'chitin', roomId: 2 } });
        break;
      case 'ignite_fire':
        dispatchImmediate({ type: 'debug', action: { type: 'ignite_room', side: 'player', roomId: 11 } });
        break;
      case 'hull_breach':
        dispatchImmediate({ type: 'debug', action: { type: 'breach_room', side: 'player', roomId: 12 } });
        break;
      case 'next_battle':
        dispatchImmediate({ type: 'debug_jump_next_battle' });
        break;
      case 'open_store':
        dispatchImmediate({ type: 'debug_jump_store' });
        break;
      case 'hit_planes':
        dispatchImmediate({ type: 'debug', action: { type: 'toggle_flag', flag: 'showHitPlanes' } });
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
    recordMousePointerMove(guard, pt.x, pt.y, state.playtest.visible);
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
    uiDirty = true;
  });

  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
  });

  canvas.addEventListener('pointerdown', (ev) => {
    const pt = clientToLogical(ev.clientX, ev.clientY);
    recordMousePointerMove(guard, pt.x, pt.y, state.playtest.visible);
    const isRight = ev.button === 2;

    // 1. Playtest drawer intercepts clicks inside its panel
    if (state.playtest.visible) {
      const drawer = getPlaytestDrawerLayout();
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

    // 1A. Music / SFX chips (hangar header or top bar)
    const audioHit = isRight ? null : hitTestAudioControl(state.mode, pt.x, pt.y);
    if (audioHit) {
      if (audioHit.level === null) audio.toggleMute(audioHit.channel);
      else audio.setLevel(audioHit.channel, audioHit.level);
      if (audioHit.channel === 'sfx') audio.play('power_up');
      uiDirty = true;
      return;
    }

    // 1B. Pre-run 7-ship Hangar select screen
    if (state.mode === 'hangar') {
      if (isRight) return;
      const hangar = getHangarScreenLayout();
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

    // 2. Top bar speed, FPS cap cycle & jump buttons (always accessible)
    if (!isRight) {
      if (pointInRect(pt.x, pt.y, getFpsCapChipRect())) {
        setFpsCap(cycleFpsCap(fpsCap));
        return;
      }
      for (const chip of getSpeedChipRects()) {
        if (pointInRect(pt.x, pt.y, chip.rect)) {
          dispatchImmediate(chip.id === 'pause' ? { type: 'toggle_pause' } : { type: 'set_speed', speed: chip.id });
          return;
        }
      }
      if (pointInRect(pt.x, pt.y, getJumpButtonRect())) {
        dispatchImmediate({ type: 'open_sector_map' });
        return;
      }
    }

    // 3. Overlay screens (Sector Map, Sector Tree, Event, Surrender, Store, Victory Reward, Victory, Defeat)
    if (state.mode === 'sector_map') {
      if (isRight) return;
      const modal = getSectorMapModalRects();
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
      const beaconId = hitTestSectorBeacon(state, pt.x, pt.y);
      if (beaconId) {
        dispatchImmediate({ type: 'jump_to_beacon', beaconId });
      }
      return;
    }

    if (state.mode === 'sector_tree') {
      if (isRight) return;
      const layout = getSectorTreeModalLayout();
      if (pointInRect(pt.x, pt.y, layout.backButton)) {
        dispatchImmediate({ type: 'close_overlay_screen' });
        return;
      }
      const nodeId = hitTestSectorTreeNode(state, pt.x, pt.y);
      if (nodeId) {
        dispatchImmediate({ type: 'select_next_sector', nodeId });
      }
      return;
    }

    if (state.mode === 'event' && state.activeEvent) {
      if (isRight) return;
      const layout = getEventModalLayout(state.activeEvent.choices.length);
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
      const layout = getSurrenderModalLayout(state.surrenderOffer.isSlaver);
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
      if (!isRight && pointInRect(pt.x, pt.y, getVictoryModalRects().claimButton)) {
        dispatchImmediate({ type: 'claim_victory_reward' });
      }
      return;
    }

    if (state.mode === 'victory') {
      if (isRight) return;
      const vic = getRunVictoryLayout();
      if (pointInRect(pt.x, pt.y, vic.playAgainButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'combat' });
      } else if (pointInRect(pt.x, pt.y, vic.hangarButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'hangar' });
      }
      return;
    }

    if (state.mode === 'defeat') {
      if (isRight) return;
      const def = getDefeatModalRects();
      if (pointInRect(pt.x, pt.y, def.restartButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'combat' });
      } else if (pointInRect(pt.x, pt.y, def.hangarButton)) {
        dispatchImmediate({ type: 'restart_run', startMode: 'hangar' });
      }
      return;
    }

    if (state.mode === 'store') {
      if (isRight) return;
      const storeLayout = getStoreModalLayout(state);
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
    const lockRect = getPrismLockdownBannerRect(state);
    if (!isRight && lockRect && pointInRect(pt.x, pt.y, lockRect)) {
      triggerSelectedPrismLockdown();
      return;
    }

    // 5. Left crew rail (Save/Recall + Crew Cards across both ships + Prism inline LCK trigger)
    const stBtns = getCrewStationButtonRects();
    if (!isRight && pointInRect(pt.x, pt.y, stBtns.save)) {
      dispatchImmediate({ type: 'save_battle_stations' });
      return;
    }
    if (!isRight && pointInRect(pt.x, pt.y, stBtns.recall)) {
      dispatchImmediate({ type: 'recall_battle_stations' });
      return;
    }
    for (const card of getCrewCardRects(state)) {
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
    for (const col of getActiveSystemColumnRects(state.player)) {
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
    const wTray = getWeaponTrayRects();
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
      const dRects = getDroneTrayRects();
      for (let i = 0; i < dRects.length; i += 1) {
        if (!pointInRect(pt.x, pt.y, dRects[i]!)) continue;
        const slot = state.player.drones[i];
        if (!slot) return;
        dispatchImmediate({ type: 'set_drone_power', slotIndex: i, powered: isRight ? false : !slot.powered });
        return;
      }
    }

    // 8. Subsystems airlock open/close buttons & Backup Battery trigger
    const batRect = getBatteryButtonRect(state.player);
    if (!isRight && batRect && pointInRect(pt.x, pt.y, batRect)) {
      dispatchImmediate({ type: 'activate_battery' });
      return;
    }
    const airBtns = getAirlockControlRects();
    if (!isRight && pointInRect(pt.x, pt.y, airBtns.openAll)) {
      dispatchImmediate({ type: 'set_all_doors', open: true, includeAirlocks: true });
      return;
    }
    if (!isRight && pointInRect(pt.x, pt.y, airBtns.closeAll)) {
      dispatchImmediate({ type: 'set_all_doors', open: false, includeAirlocks: true });
      return;
    }

    // 8B. Active tactical target mode resolution (Teleporter Send/Recall, Hacking Pod, Mind Control)
    if (!isRight && state.activeTargetMode !== 'none') {
      if (state.activeTargetMode === 'mind_control') {
        const targetCrewId = hitTestMindControlTarget(state, pt.x, pt.y);
        if (targetCrewId) {
          dispatchImmediate({ type: 'activate_mind_control', targetCrewId });
        }
        return;
      }
      if (state.enemy) {
        const enemyRoomId = hitTestRoom(state.enemy, pt.x, pt.y);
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
      const enemyRoomId = hitTestRoom(state.enemy, pt.x, pt.y);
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
        const boarderId = hitTestPlayerCrewOnDeck(state.enemy, pt.x, pt.y);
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
      const doorId = hitTestDoor(state.player, pt.x, pt.y);
      if (doorId !== null) {
        dispatchImmediate({ type: 'toggle_door', doorId });
        return;
      }
    }

    // 11. Player crew click/drag & move orders
    const playerRoomId = hitTestRoom(state.player, pt.x, pt.y);
    if (!isRight) {
      const crewId = hitTestPlayerCrewOnDeck(state.player, pt.x, pt.y);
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
    if (draggingCrewIds.length > 0) {
      const dropRoom = hitTestRoom(state.player, pt.x, pt.y);
      if (dropRoom !== null) {
        dispatchImmediate({ type: 'order_crew_move', crewIds: draggingCrewIds, targetRoomId: dropRoom });
      }
    }
    if (beamDragStart && state.enemy && state.selectedWeaponSlot !== null) {
      const startRoom = hitTestRoom(state.enemy, beamDragStart.x, beamDragStart.y);
      if (startRoom !== null) {
        const draggedFar = Math.hypot(pt.x - beamDragStart.x, pt.y - beamDragStart.y) >= 8;
        dispatchImmediate({
          type: 'target_weapon',
          slotIndex: state.selectedWeaponSlot,
          roomId: startRoom,
          point: draggedFar ? beamDragStart : undefined,
          beamEnd: draggedFar ? pt : undefined,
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
        uiDirty = true;
      }
      return;
    }
    if (state.mode === 'hangar' && !state.playtest.visible) {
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
      dispatchImmediate({ type: 'open_sector_map' });
    } else if (lower === 'h') {
      dispatchImmediate({ type: 'debug', action: { type: 'toggle_flag', flag: 'showHitPlanes' } });
    }
  });

  const render = (alpha: number): void => {
    // Preserve full continuous sub-tick alpha inside [0, 1] while sprites quantize strictly to 640x360
    lastAlpha = interpolateCoord(0, 1, alpha);
    lastRenderSample = sampleInterpolatedRenderState(state, lastAlpha);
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
      hiScale: DISPLAY_CONTRACT.hiScale,
      fpsCap,
      lastAlpha,
      renderFrameCount,
      renderFrame: lastRenderSample,
      audio: audio.getSnapshot(),
    }),
    dispatch: (command: Wave1Command) => {
      dispatchImmediate(command);
      render(state.paused ? 1 : accumulator / SIM_CLOCK.fixedDtSec);
    },
    setFpsCap: (cap: FpsCapOption) => {
      setFpsCap(cap);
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
      guard.pointerX = Math.max(0, Math.min(DISPLAY_CONTRACT.logicalWidth - 1, Math.round(guard.pointerX + padMove.dx * 220 * rawDelta)));
      guard.pointerY = Math.max(0, Math.min(DISPLAY_CONTRACT.logicalHeight - 1, Math.round(guard.pointerY + padMove.dy * 220 * rawDelta)));
      guard.pointerInside = true;
      refreshHoverTargets();
      uiDirty = true;
    }

    const speed = state.paused ? 0 : state.activeSpeed;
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
