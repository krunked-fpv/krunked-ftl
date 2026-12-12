/**
 * IRON VECTOR (`krunked-ftl`) — Frozen Core Engine, Visual Medium & Tactical Parity Contracts.
 *
 * Clean-room sci-fi specification derived strictly from numeric curves and state-machine
 * mechanics extracted read-only from the local v1.6.14 reference archive and mirrored in
 * tracked `src/contracts/parityCatalog.ts`.
 * Contains ZERO copied assets, prose, or copyrighted third-party identifiers.
 */

// ---------------------------------------------------------------------------
// 1. Locked Native 1x Pixel Framebuffer & HUD Geometry Invariants (PERMANENT)
// ---------------------------------------------------------------------------

export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

export type ViewportPresetId = 'wide' | 'classic';
export type DisplayScaleMode = 'fit' | 'integer';

export interface ViewportPresetSpec {
  readonly id: ViewportPresetId;
  readonly label: string;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
}

export const VIEWPORT_PRESETS: Readonly<Record<ViewportPresetId, ViewportPresetSpec>> = {
  wide: {
    id: 'wide',
    label: 'WIDE 768X432 (+20%)',
    logicalWidth: 768,
    logicalHeight: 432,
  },
  classic: {
    id: 'classic',
    label: 'CLASSIC 640X360',
    logicalWidth: 640,
    logicalHeight: 360,
  },
} as const;

export const DEFAULT_VIEWPORT_PRESET: ViewportPresetId = 'wide';

export interface IntegerScaleResult {
  readonly scale: number;
  readonly cssWidth: number;
  readonly cssHeight: number;
}

export interface DisplayScaleResult extends IntegerScaleResult {
  readonly mode: DisplayScaleMode;
  readonly label: string;
}

export const DISPLAY_CONTRACT = {
  logicalWidth: 768,
  logicalHeight: 432,
  classicWidth: 640,
  classicHeight: 360,
  backdropWidth: 640,
  backdropHeight: 360,
  allowedViewports: [
    { id: 'wide' as ViewportPresetId, width: 768, height: 432 },
    { id: 'classic' as ViewportPresetId, width: 640, height: 360 },
  ] as const,
  /** Permanent lock: NEVER bump internal FBO to hi-res (1280x720) — strict 1x native pixels only. */
  hiScale: 1,
  minIntegerScale: 1,
  maxIntegerScale: 6,
  imageSmoothingEnabled: false,
  allowFractionalSpriteScale: false,
  allowHiBitMixels: false,
  allowSvgWorldOrMap: false,
  allowRoundedSaasCards: false,
  deckTilePx: 24,
  crewSlotPx: { width: 20, height: 24 },
  hudOutlinePx: 2,
  hudBevelPx: 1,
  hudMaxChamferPx: 2,
} as const;

export function isAllowedViewport(width: number, height: number): boolean {
  return DISPLAY_CONTRACT.allowedViewports.some((v) => v.width === width && v.height === height);
}

export const PALETTE = {
  voidBg: '#07090d',
  spaceDeep: '#0d121c',
  spaceMid: '#182233',
  starDim: '#5b6c88',
  starBright: '#dce7f5',
  ink: '#000000',
  ironDark: '#1b2029',
  ironMid: '#2b3340',
  ironPanel: '#343e4e',
  ironLight: '#56647a',
  ironHighlight: '#8393ab',
  deckFloor: '#c9c2b2',
  deckFloorAlt: '#bdb5a4',
  deckGridLine: '#8d8678',
  deckWall: '#3b424f',
  deckAirlock: '#e2a336',
  hullGood: '#52c45a',
  hullWarn: '#e0a938',
  hullCrit: '#d94545',
  shieldCyan: '#49c6f2',
  shieldDeep: '#1d6996',
  overshieldLime: '#7ae868',
  reactorGreen: '#63e26b',
  reactorEmpty: '#1b2b20',
  batteryAmber: '#f0b23a',
  ionAzure: '#5aa9ff',
  damageRed: '#d94141',
  fireOrange: '#f2742c',
  breachIndigo: '#6f4bd8',
  o2LowTint: '#c94957',
  autoFireGold: '#f0c441',
  volleyLinkViolet: '#b47aff',
  readyOff: '#2e3540',
  readyWarn: '#f0b23a',
  readyHot: '#ff4f4f',
  readyFriendly: '#63e26b',
  textPrimary: '#e6edf5',
  textMuted: '#9aa8bd',
  textBlueOption: '#6be3ff',
} as const;

export const MAX_GRID_SPANS = {
  /** Fits comfortably inside 312x250 standard & 294x250 boss panes at native 24x24. */
  player: { cols: 11, rows: 7 },
  /** Fits comfortably inside 236x222 standard target pane at native 24x24. */
  enemy: { cols: 8, rows: 7 },
  /** Fits inside 258x222 widened boss target pane at native 24x24 (zero downscaling). */
  boss: { cols: 10, rows: 8 },
} as const;

export interface CombatPaneLayout {
  readonly playerPane: PixelRect;
  readonly transitGutter: PixelRect;
  readonly enemyHeader: PixelRect;
  readonly enemyPane: PixelRect;
  readonly defaultPlayerHitPlaneX: number;
  readonly defaultEnemyHitPlaneX: number;
}

export interface HudLayoutSpec {
  readonly preset: ViewportPresetId;
  readonly viewport: PixelRect;
  readonly topBar: PixelRect;
  readonly topSections: {
    readonly hullPanel: PixelRect;
    readonly shieldPanel: PixelRect;
    readonly resourcePanel: PixelRect;
    readonly scrapPanel: PixelRect;
    readonly speedPanel: PixelRect;
    readonly jumpButton: PixelRect;
  };
  readonly crewRail: PixelRect;
  readonly crewStationControls: PixelRect;
  readonly crewSlotMetrics: {
    readonly x: number;
    readonly startY: number;
    readonly w: number;
    readonly h: number;
    readonly gapY: number;
    readonly maxVisible: number;
  };
  readonly combatField: PixelRect;
  readonly combatModes: {
    readonly standard: CombatPaneLayout;
    readonly boss: CombatPaneLayout;
  };
  readonly bottomBar: PixelRect;
  readonly bottomSections: {
    readonly reactorPanel: PixelRect;
    readonly systemsPanel: PixelRect;
    readonly weaponTray: PixelRect;
    readonly droneTray: PixelRect;
    readonly subsystemsPanel: PixelRect;
  };
  readonly weaponSlotCount: 4;
  readonly droneSlotCount: 3;
}

export function computeHudLayout(
  logicalWidth: number = DISPLAY_CONTRACT.logicalWidth,
  logicalHeight: number = DISPLAY_CONTRACT.logicalHeight,
): HudLayoutSpec {
  if (logicalWidth === 640 && logicalHeight === 360) {
    return {
      preset: 'classic',
      viewport: { x: 0, y: 0, w: 640, h: 360 },
      topBar: { x: 0, y: 0, w: 640, h: 38 },
      topSections: {
        hullPanel: { x: 4, y: 4, w: 186, h: 30 },
        shieldPanel: { x: 194, y: 4, w: 86, h: 30 },
        resourcePanel: { x: 284, y: 4, w: 118, h: 30 },
        scrapPanel: { x: 406, y: 4, w: 66, h: 30 },
        speedPanel: { x: 476, y: 4, w: 82, h: 30 },
        jumpButton: { x: 562, y: 4, w: 74, h: 30 },
      },
      crewRail: { x: 0, y: 38, w: 72, h: 258 },
      crewStationControls: { x: 4, y: 42, w: 64, h: 18 },
      crewSlotMetrics: {
        x: 4,
        startY: 63,
        w: 64,
        h: 28,
        gapY: 1,
        maxVisible: 8,
      },
      combatField: { x: 72, y: 38, w: 568, h: 258 },
      combatModes: {
        standard: {
          playerPane: { x: 74, y: 42, w: 312, h: 250 },
          transitGutter: { x: 386, y: 42, w: 14, h: 250 },
          enemyHeader: { x: 400, y: 42, w: 236, h: 28 },
          enemyPane: { x: 400, y: 70, w: 236, h: 222 },
          defaultPlayerHitPlaneX: 358,
          defaultEnemyHitPlaneX: 426,
        },
        boss: {
          playerPane: { x: 74, y: 42, w: 294, h: 250 },
          transitGutter: { x: 368, y: 42, w: 10, h: 250 },
          enemyHeader: { x: 378, y: 42, w: 258, h: 28 },
          enemyPane: { x: 378, y: 70, w: 258, h: 222 },
          defaultPlayerHitPlaneX: 346,
          defaultEnemyHitPlaneX: 396,
        },
      },
      bottomBar: { x: 0, y: 296, w: 640, h: 64 },
      bottomSections: {
        reactorPanel: { x: 4, y: 300, w: 34, h: 56 },
        systemsPanel: { x: 42, y: 300, w: 212, h: 56 },
        weaponTray: { x: 258, y: 300, w: 196, h: 56 },
        droneTray: { x: 458, y: 300, w: 104, h: 56 },
        subsystemsPanel: { x: 566, y: 300, w: 70, h: 56 },
      },
      weaponSlotCount: 4,
      droneSlotCount: 3,
    };
  }
  if (logicalWidth === 768 && logicalHeight === 432) {
    return {
      preset: 'wide',
      viewport: { x: 0, y: 0, w: 768, h: 432 },
      topBar: { x: 0, y: 0, w: 768, h: 38 },
      topSections: {
        hullPanel: { x: 4, y: 4, w: 226, h: 30 },
        shieldPanel: { x: 234, y: 4, w: 98, h: 30 },
        resourcePanel: { x: 336, y: 4, w: 138, h: 30 },
        scrapPanel: { x: 478, y: 4, w: 86, h: 30 },
        speedPanel: { x: 568, y: 4, w: 102, h: 30 },
        jumpButton: { x: 674, y: 4, w: 90, h: 30 },
      },
      crewRail: { x: 0, y: 38, w: 84, h: 326 },
      crewStationControls: { x: 4, y: 42, w: 76, h: 18 },
      crewSlotMetrics: {
        x: 4,
        startY: 64,
        w: 76,
        h: 32,
        gapY: 2,
        maxVisible: 8,
      },
      combatField: { x: 84, y: 38, w: 684, h: 326 },
      combatModes: {
        standard: {
          playerPane: { x: 88, y: 42, w: 362, h: 318 },
          transitGutter: { x: 450, y: 42, w: 24, h: 318 },
          enemyHeader: { x: 474, y: 42, w: 290, h: 28 },
          enemyPane: { x: 474, y: 70, w: 290, h: 290 },
          defaultPlayerHitPlaneX: 422,
          defaultEnemyHitPlaneX: 500,
        },
        boss: {
          playerPane: { x: 88, y: 42, w: 342, h: 318 },
          transitGutter: { x: 430, y: 42, w: 18, h: 318 },
          enemyHeader: { x: 448, y: 42, w: 316, h: 28 },
          enemyPane: { x: 448, y: 70, w: 316, h: 290 },
          defaultPlayerHitPlaneX: 406,
          defaultEnemyHitPlaneX: 468,
        },
      },
      bottomBar: { x: 0, y: 364, w: 768, h: 68 },
      bottomSections: {
        reactorPanel: { x: 4, y: 368, w: 40, h: 60 },
        systemsPanel: { x: 48, y: 368, w: 254, h: 60 },
        weaponTray: { x: 306, y: 368, w: 244, h: 60 },
        droneTray: { x: 554, y: 368, w: 124, h: 60 },
        subsystemsPanel: { x: 682, y: 368, w: 82, h: 60 },
      },
      weaponSlotCount: 4,
      droneSlotCount: 3,
    };
  }
  throw new RangeError(
    `Unsupported logical viewport ${logicalWidth}x${logicalHeight}; only locked 1x presets 768x432 (wide) and 640x360 (classic) are allowed.`,
  );
}

export const CLASSIC_HUD_LAYOUT: HudLayoutSpec = computeHudLayout(640, 360);
export const WIDE_HUD_LAYOUT: HudLayoutSpec = computeHudLayout(768, 432);
export const HUD_LAYOUT: HudLayoutSpec = WIDE_HUD_LAYOUT;

export function getHudLayoutForPreset(preset: ViewportPresetId): HudLayoutSpec {
  return preset === 'classic' ? CLASSIC_HUD_LAYOUT : WIDE_HUD_LAYOUT;
}

export interface ViewportShipShifts {
  readonly player: Point2;
  readonly enemy: Point2;
  readonly mapOffset: Point2;
}

/**
 * Pure integer offset mapping canonical deterministic sim ship/map coordinates (`640x360`
 * baseline) onto the active locked `1x` viewport (`768x432` or `640x360`) with zero sprite scaling.
 */
export function computeViewportShipShifts(layout: HudLayoutSpec, isBoss: boolean): ViewportShipShifts {
  const baseMode = isBoss ? CLASSIC_HUD_LAYOUT.combatModes.boss : CLASSIC_HUD_LAYOUT.combatModes.standard;
  const activeMode = isBoss ? layout.combatModes.boss : layout.combatModes.standard;
  return {
    player: {
      x:
        activeMode.playerPane.x +
        Math.floor(activeMode.playerPane.w / 2) -
        (baseMode.playerPane.x + Math.floor(baseMode.playerPane.w / 2)),
      y:
        activeMode.playerPane.y +
        Math.floor(activeMode.playerPane.h / 2) -
        (baseMode.playerPane.y + Math.floor(baseMode.playerPane.h / 2)),
    },
    enemy: {
      x:
        activeMode.enemyPane.x +
        Math.floor(activeMode.enemyPane.w / 2) -
        (baseMode.enemyPane.x + Math.floor(baseMode.enemyPane.w / 2)),
      y:
        activeMode.enemyPane.y +
        Math.floor(activeMode.enemyPane.h / 2) -
        (baseMode.enemyPane.y + Math.floor(baseMode.enemyPane.h / 2)),
    },
    mapOffset: {
      x: Math.floor((layout.viewport.w - CLASSIC_HUD_LAYOUT.viewport.w) / 2),
      y: Math.floor((layout.viewport.h - CLASSIC_HUD_LAYOUT.viewport.h) / 2),
    },
  };
}

export function computeIntegerScale(
  viewportWidth: number,
  viewportHeight: number,
  logicalWidth: number = DISPLAY_CONTRACT.logicalWidth,
  logicalHeight: number = DISPLAY_CONTRACT.logicalHeight,
): IntegerScaleResult {
  const fitX = Math.floor(viewportWidth / logicalWidth);
  const fitY = Math.floor(viewportHeight / logicalHeight);
  const scale = Math.max(
    DISPLAY_CONTRACT.minIntegerScale,
    Math.min(DISPLAY_CONTRACT.maxIntegerScale, Math.min(fitX, fitY)),
  );
  return {
    scale,
    cssWidth: logicalWidth * scale,
    cssHeight: logicalHeight * scale,
  };
}

export function computeDisplayScale(
  viewportWidth: number,
  viewportHeight: number,
  logicalWidth: number = DISPLAY_CONTRACT.logicalWidth,
  logicalHeight: number = DISPLAY_CONTRACT.logicalHeight,
  mode: DisplayScaleMode = 'fit',
): DisplayScaleResult {
  if (mode === 'integer') {
    const res = computeIntegerScale(viewportWidth, viewportHeight, logicalWidth, logicalHeight);
    return { ...res, mode: 'integer', label: `${res.scale}X` };
  }
  const safeW = Math.max(1, viewportWidth);
  const safeH = Math.max(1, viewportHeight);
  const factor = Math.min(safeW / logicalWidth, safeH / logicalHeight);
  const cssWidth = Math.max(1, Math.floor(logicalWidth * factor));
  const cssHeight = Math.max(1, Math.floor(logicalHeight * factor));
  const approxScale = Math.max(1, Math.floor(factor));
  return {
    scale: approxScale,
    cssWidth,
    cssHeight,
    mode: 'fit',
    label: 'FIT',
  };
}

// ---------------------------------------------------------------------------
// 2. Fixed 60 Hz Deterministic Simulation & Interpolation Contracts
// ---------------------------------------------------------------------------

export const SIM_CLOCK = {
  tickHz: 60,
  fixedDtSec: 1 / 60,
  maxFrameDeltaSec: 0.25,
  allowedSpeeds: [0, 0.5, 1, 2] as const,
  allowedFpsCaps: [30, 60, 90, 120, 'uncapped'] as const,
  pauseHotkey: 'Space',
} as const;

export type SimSpeed = (typeof SIM_CLOCK.allowedSpeeds)[number];
export type ActiveSimSpeed = Exclude<SimSpeed, 0>;
export type FpsCapOption = (typeof SIM_CLOCK.allowedFpsCaps)[number];
export type ShipSide = 'player' | 'enemy';
export type DifficultyId = 'recruit' | 'standard' | 'veteran';
export type GameScreenMode =
  | 'title'
  | 'hangar'
  | 'combat'
  | 'event'
  | 'sector_map'
  | 'sector_tree'
  | 'store'
  | 'ship_upgrade'
  | 'victory'
  | 'defeat';

export interface SimRngState {
  readonly seed: number;
  readonly state: number;
  readonly calls: number;
}

export interface InterpolatedVec2 {
  readonly prevX: number;
  readonly prevY: number;
  readonly x: number;
  readonly y: number;
}

export interface Point2 {
  readonly x: number;
  readonly y: number;
}

export function interpolateCoord(prev: number, curr: number, alpha: number): number {
  const clamped = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  return prev + (curr - prev) * clamped;
}

// ---------------------------------------------------------------------------
// 3. Systems, Instant Power Juggling & Oracle-Extracted Upgrade Curves
// ---------------------------------------------------------------------------

export const SYSTEM_IDS = [
  'shields',
  'engines',
  'weapons',
  'oxygen',
  'medbay',
  'clone_bay',
  'cloaking',
  'teleporter',
  'drones',
  'hacking',
  'mind_control',
  'artillery',
  'piloting',
  'doors',
  'sensors',
  'backup_battery',
] as const;

export type SystemId = (typeof SYSTEM_IDS)[number];

export type SubsystemId = 'piloting' | 'doors' | 'sensors' | 'backup_battery';

export interface SystemParitySpec {
  readonly id: SystemId;
  readonly label: string;
  readonly shortCode: string;
  readonly isSubsystem: boolean;
  readonly startPowerWhenInstalled: number;
  readonly maxPower: number;
  readonly storeInstallCost: number;
  readonly rarity: number;
  /** Index `level - 1` is the scrap cost to upgrade from `level` to `level + 1`. */
  readonly stepUpgradeCosts: readonly number[];
  readonly mutuallyExclusiveWith?: SystemId;
  readonly mannable: boolean;
}

/** Exact install and upgrade tiers extracted from the v1.6.14 reference archive (`reference_archive`). */
export const SYSTEM_PARITY_TABLE: Readonly<Record<SystemId, SystemParitySpec>> = {
  shields: {
    id: 'shields',
    label: 'Shields',
    shortCode: 'SHD',
    isSubsystem: false,
    startPowerWhenInstalled: 2,
    maxPower: 8,
    storeInstallCost: 125,
    rarity: 1,
    stepUpgradeCosts: [100, 20, 30, 40, 60, 80, 100],
    mannable: true,
  },
  engines: {
    id: 'engines',
    label: 'Engines',
    shortCode: 'ENG',
    isSubsystem: false,
    startPowerWhenInstalled: 2,
    maxPower: 8,
    storeInstallCost: 1,
    rarity: 1,
    stepUpgradeCosts: [10, 15, 30, 40, 60, 80, 120],
    mannable: true,
  },
  weapons: {
    id: 'weapons',
    label: 'Weapons',
    shortCode: 'WPN',
    isSubsystem: false,
    startPowerWhenInstalled: 4,
    maxPower: 8,
    storeInstallCost: 20,
    rarity: 1,
    stepUpgradeCosts: [40, 25, 35, 50, 75, 90, 100],
    mannable: true,
  },
  oxygen: {
    id: 'oxygen',
    label: 'Life Support',
    shortCode: 'O2',
    isSubsystem: false,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 0,
    rarity: 1,
    stepUpgradeCosts: [25, 50],
    mannable: false,
  },
  medbay: {
    id: 'medbay',
    label: 'Medbay',
    shortCode: 'MED',
    isSubsystem: false,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 50,
    rarity: 1,
    stepUpgradeCosts: [35, 45],
    mutuallyExclusiveWith: 'clone_bay',
    mannable: false,
  },
  clone_bay: {
    id: 'clone_bay',
    label: 'Clone Bay',
    shortCode: 'CLN',
    isSubsystem: false,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 50,
    rarity: 1,
    stepUpgradeCosts: [35, 45],
    mutuallyExclusiveWith: 'medbay',
    mannable: false,
  },
  cloaking: {
    id: 'cloaking',
    label: 'Cloaking',
    shortCode: 'CLK',
    isSubsystem: false,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 150,
    rarity: 1,
    stepUpgradeCosts: [30, 50],
    mannable: false,
  },
  teleporter: {
    id: 'teleporter',
    label: 'Teleporter',
    shortCode: 'TLP',
    isSubsystem: false,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 90,
    rarity: 1,
    stepUpgradeCosts: [30, 60],
    mannable: false,
  },
  drones: {
    id: 'drones',
    label: 'Drone Control',
    shortCode: 'DRN',
    isSubsystem: false,
    startPowerWhenInstalled: 2,
    maxPower: 8,
    storeInstallCost: 60,
    rarity: 1,
    stepUpgradeCosts: [10, 20, 30, 45, 60, 80, 100],
    mannable: false,
  },
  hacking: {
    id: 'hacking',
    label: 'Hacking',
    shortCode: 'HCK',
    isSubsystem: false,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 80,
    rarity: 1,
    stepUpgradeCosts: [35, 60],
    mannable: false,
  },
  mind_control: {
    id: 'mind_control',
    label: 'Mind Control',
    shortCode: 'MND',
    isSubsystem: false,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 75,
    rarity: 1,
    stepUpgradeCosts: [30, 60],
    mannable: false,
  },
  artillery: {
    id: 'artillery',
    label: 'Artillery',
    shortCode: 'ART',
    isSubsystem: false,
    startPowerWhenInstalled: 2,
    maxPower: 4,
    storeInstallCost: 150,
    rarity: 0,
    stepUpgradeCosts: [30, 50, 80],
    mannable: false,
  },
  piloting: {
    id: 'piloting',
    label: 'Piloting',
    shortCode: 'PLT',
    isSubsystem: true,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 1,
    rarity: 1,
    stepUpgradeCosts: [20, 50],
    mannable: true,
  },
  doors: {
    id: 'doors',
    label: 'Doors',
    shortCode: 'DOR',
    isSubsystem: true,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 60,
    rarity: 1,
    stepUpgradeCosts: [35, 50],
    mannable: true,
  },
  sensors: {
    id: 'sensors',
    label: 'Sensors',
    shortCode: 'SNS',
    isSubsystem: true,
    startPowerWhenInstalled: 1,
    maxPower: 3,
    storeInstallCost: 40,
    rarity: 1,
    stepUpgradeCosts: [25, 40],
    mannable: true,
  },
  backup_battery: {
    id: 'backup_battery',
    label: 'Backup Battery',
    shortCode: 'BAT',
    isSubsystem: true,
    startPowerWhenInstalled: 1,
    maxPower: 2,
    storeInstallCost: 35,
    rarity: 1,
    stepUpgradeCosts: [50],
    mannable: false,
  },
};

export const REACTOR_SPEC = {
  maxBars: 25,
  costForNextBar(currentBars: number): number | null {
    if (currentBars < 1 || currentBars >= 25) return null;
    if (currentBars < 10) return 20;
    if (currentBars < 15) return 25;
    if (currentBars < 20) return 30;
    return 35;
  },
} as const;

/** Indexed by effective engine power bars `0..8`. */
export const ENGINE_DODGE_PCT_BY_POWER = [0, 5, 10, 15, 20, 25, 28, 31, 35] as const;

export const MANNED_STATION_BONUSES = {
  dodgePctByRank: [5, 7, 10] as const,
  shieldRechargeMultByRank: [1.1, 1.2, 1.29] as const,
  weaponReloadMultByRank: [1.1, 1.15, 1.2] as const,
  /** Indexed by operational Piloting level `0..3` when helm is unmanned. */
  autopilotRetentionByLevel: [0, 0, 0.5, 0.8] as const,
  doorManningLevelBonus: 1,
  sensorManningLevelBonus: 1,
} as const;

export const POWER_JUGGLING_INVARIANTS = {
  /** Zero transition latency; player can move reactor bars freely during tactical pause. */
  instantTransferSec: 0,
  allowedWhilePaused: true,
  /** Removing O2 drops nothing instantaneously; suffocation begins strictly below 5%. */
  oxygenSuffocationFloorPct: 5.0,
  /** Backup Battery temporary bars can absorb cooldown lock on Cloak/Mind Control/Hacking/Teleporter. */
  batteryCanFeedCooldownLocks: true,
  /** Aether symbiote bonus bar inside a system room bypasses ion lock and ion storm halving. */
  aetherPowerIonImmune: true,
  /** Active cooldown-locked systems hold their committed bars as ionized until timer hits 0. */
  cooldownLocksCommittedBars: true,
  /** Clone Bay power loss starts a grace timer before losing the currently cloning crew member. */
  cloneBayPowerLossBufferSec: 3.0,
} as const;

export const ACTIVE_SYSTEM_TIMINGS = {
  cloaking: {
    durationSecByLevel: [0, 5, 10, 15] as const,
    cooldownSec: 20,
    dodgeBonusPct: 60,
    weaponFireDurationPenaltySec: 1.0,
    pausesEnemyWeaponCharge: true,
  },
  shields: {
    barsPerBubble: 2,
    maxPlayerBubbles: 4,
    rechargeSecByTargetBubble: [0, 2.0, 2.0, 1.72, 1.33] as const,
    ionLockSecPerPoint: 5.0,
    ionMaxStackSec: 25.0,
  },
  backupBattery: {
    bonusBarsByLevel: [0, 2, 4] as const,
    activeDurationSec: 30.0,
    cooldownSec: 20.0,
  },
  teleporter: {
    cooldownSecByLevel: [0, 20, 15, 10] as const,
  },
  hacking: {
    durationSecByLevel: [0, 4, 7, 10] as const,
    cooldownSec: 20.0,
    dronePartCost: 1,
    locksTargetDoors: true,
  },
  mindControl: {
    durationSecByLevel: [0, 14, 20, 28] as const,
    cooldownSec: 20.0,
    bonusHpByLevel: [0, 0, 15, 30] as const,
    damageMultByLevel: [1, 1, 1.25, 2.0] as const,
    cancelsEnemyMindControl: true,
  },
  medbay: {
    healHpPerSecByLevel: [0, 6.4, 9.6, 19.2] as const,
  },
  cloneBay: {
    reviveSecByLevel: [0, 12, 9, 7] as const,
    jumpHealHpByLevel: [0, 8, 16, 25] as const,
  },
  artilleryCooldownSecByLevel: [0, 50, 40, 30, 20] as const,
} as const;

export interface SystemSlotState {
  readonly id: SystemId;
  readonly roomId: number;
  readonly level: number;
  readonly damage: number;
  readonly reactorPower: number;
  readonly batteryPower: number;
  readonly crewBonusPower: number;
  readonly ionLockSec: number;
  readonly ionLockedBars: number;
  readonly activeTimerSec: number;
  readonly cooldownTimerSec: number;
  readonly mannedByCrewId: string | null;
  readonly hackedTimerSec: number;
  readonly repairProgress: number;
}

// ---------------------------------------------------------------------------
// 4. Atmosphere, Doors, Fire, Breach, Boarding & Battle Stations
// ---------------------------------------------------------------------------

export const ATMOSPHERE_SPEC = {
  passiveDrainPctPerSec: 1.2,
  refillPctPerSecByO2Level: [0, 2.4, 7.2, 10.8] as const,
  suffocationThresholdPct: 5.0,
  suffocationDamageHpPerSec: 6.4,
  airlockVentPctPerSec: 18.0,
  equalizationRatePerOpenDoor: 0.35,
  breachDrainPctPerSec: 9.0,
  fireO2DrainPctPerSecPerTile: 1.5,
  fireExtinguishO2Pct: 10.0,
  fireSpreadCheckSec: 3.5,
  fireSystemDamageHpPerSec: 0.14,
  fireCrewDamageHpPerSec: 3.8,
  /** Indexed by effective Doors level `0..4` (L3 + manned bonus = L4). */
  doorBreakHpByLevel: [0, 0, 32, 64, 96] as const,
  ferricPassiveDrainPctPerSec: 6.0,
} as const;

export const BOARDING_INVARIANTS = {
  /** Friendly boarders can be sent or recalled mid-stride while traversing tiles. */
  canTeleportWhileWalking: true,
  /** Casting Mind Control on a mind-controlled ally immediately cleanses the effect. */
  mindControlCounterPlayEnabled: true,
  /** Enemy crew cannot pass Hacking-clamped or Stasis-sealed doors until breached or expired. */
  hackingClampsTargetRoomDoors: true,
  /** Friendly crew pass freely through their own Hacking-clamped enemy room doors. */
  hackerOwnsClampedDoors: true,
  prismStasisDurationSec: 12.0,
  prismStasisCooldownSec: 50.0,
} as const;

export type RoomSizeClass = '1x1' | '2x1' | '1x2' | '2x2';
export type DoorOrientation = 'horizontal' | 'vertical';

export interface RoomBlueprint {
  readonly id: number;
  readonly gridX: number;
  readonly gridY: number;
  readonly cols: 1 | 2;
  readonly rows: 1 | 2;
  readonly sizeClass: RoomSizeClass;
  readonly systemId: SystemId | null;
  readonly consoleTileIndex: number | null;
}

export interface DoorBlueprint {
  readonly id: number;
  readonly gridX: number;
  readonly gridY: number;
  readonly orientation: DoorOrientation;
  /** `-1` denotes exterior vacuum (airlock). */
  readonly roomA: number;
  readonly roomB: number;
  readonly isAirlock: boolean;
}

export interface TileHazardState {
  readonly tileIndex: number;
  /** `0..100` intensity; `0` means no fire. */
  readonly fire: number;
  /** `0..100` tear severity; `0` means sealed hull. */
  readonly breach: number;
}

export interface RoomState {
  readonly id: number;
  readonly oxygenPct: number;
  readonly tiles: readonly TileHazardState[];
  readonly stasisLockSec: number;
  readonly hackingDroneAttached: boolean;
  readonly visibleToPlayer: boolean;
  readonly crewVisibleToPlayer: boolean;
}

export interface DoorState {
  readonly id: number;
  readonly open: boolean;
  readonly hp: number;
  readonly maxHp: number;
  readonly hackLocked: boolean;
  readonly stasisLocked: boolean;
  readonly forcedOpenSec: number;
}

export interface BattleStationBinding {
  readonly crewId: string;
  readonly roomId: number;
  readonly tileIndex: number;
}

export interface BattleStationPreset {
  readonly bindings: readonly BattleStationBinding[];
  readonly saveHotkey: string;
  readonly recallHotkey: string;
}

// ---------------------------------------------------------------------------
// 5. Original Clean-Room Alien Species (8 Species) & Crew Skill XP
// ---------------------------------------------------------------------------

export const SPECIES_IDS = [
  'terran',
  'vexil',
  'chitin',
  'basalt',
  'aether',
  'mycel',
  'ferric',
  'prism',
] as const;

export type SpeciesId = (typeof SPECIES_IDS)[number];

export type CrewSkillId = 'piloting' | 'engines' | 'shields' | 'weapons' | 'repair' | 'combat';

export const CREW_SKILL_XP_THRESHOLDS: Readonly<Record<CrewSkillId, readonly [number, number]>> = {
  piloting: [15, 30],
  engines: [15, 30],
  shields: [55, 110],
  weapons: [65, 130],
  repair: [18, 36],
  combat: [8, 16],
};

export interface SpeciesSpec {
  readonly id: SpeciesId;
  readonly displayName: string;
  readonly archetypeTag: string;
  readonly maxHp: number;
  readonly moveSpeedPxPerSec: number;
  readonly repairRateMult: number;
  readonly combatDamageMult: number;
  readonly xpThresholdMult: number;
  readonly suffocationDamageMult: number;
  readonly fireImmune: boolean;
  readonly mindControlImmune: boolean;
  readonly bonusSystemPower: number;
  readonly deathBurstDamage: number;
  readonly passiveO2DrainPctPerSec: number;
  readonly telepathicCrewSense: boolean;
  readonly hasStasisSealAbility: boolean;
  readonly storeCost: number;
  readonly rarity: number;
  readonly accentColor: string;
}

export const SPECIES_SPECS: Readonly<Record<SpeciesId, SpeciesSpec>> = {
  terran: {
    id: 'terran',
    displayName: 'Terran',
    archetypeTag: 'adaptable',
    maxHp: 100,
    moveSpeedPxPerSec: 34,
    repairRateMult: 1.0,
    combatDamageMult: 1.0,
    xpThresholdMult: 0.9,
    suffocationDamageMult: 1.0,
    fireImmune: false,
    mindControlImmune: false,
    bonusSystemPower: 0,
    deathBurstDamage: 0,
    passiveO2DrainPctPerSec: 0,
    telepathicCrewSense: false,
    hasStasisSealAbility: false,
    storeCost: 45,
    rarity: 1,
    accentColor: '#e2be96',
  },
  vexil: {
    id: 'vexil',
    displayName: 'Vexil',
    archetypeTag: 'artisan_synth',
    maxHp: 100,
    moveSpeedPxPerSec: 34,
    repairRateMult: 2.0,
    combatDamageMult: 0.5,
    xpThresholdMult: 1.0,
    suffocationDamageMult: 1.0,
    fireImmune: false,
    mindControlImmune: false,
    bonusSystemPower: 0,
    deathBurstDamage: 0,
    passiveO2DrainPctPerSec: 0,
    telepathicCrewSense: false,
    hasStasisSealAbility: false,
    storeCost: 50,
    rarity: 2,
    accentColor: '#67d1c4',
  },
  chitin: {
    id: 'chitin',
    displayName: 'Chitin',
    archetypeTag: 'apex_boarder',
    maxHp: 100,
    moveSpeedPxPerSec: 41,
    repairRateMult: 0.5,
    combatDamageMult: 1.5,
    xpThresholdMult: 1.0,
    suffocationDamageMult: 1.0,
    fireImmune: false,
    mindControlImmune: false,
    bonusSystemPower: 0,
    deathBurstDamage: 0,
    passiveO2DrainPctPerSec: 0,
    telepathicCrewSense: false,
    hasStasisSealAbility: false,
    storeCost: 55,
    rarity: 2,
    accentColor: '#6dc950',
  },
  basalt: {
    id: 'basalt',
    displayName: 'Basalt',
    archetypeTag: 'lithic_heavy',
    maxHp: 150,
    moveSpeedPxPerSec: 17,
    repairRateMult: 1.0,
    combatDamageMult: 1.0,
    xpThresholdMult: 1.0,
    suffocationDamageMult: 1.0,
    fireImmune: true,
    mindControlImmune: false,
    bonusSystemPower: 0,
    deathBurstDamage: 0,
    passiveO2DrainPctPerSec: 0,
    telepathicCrewSense: false,
    hasStasisSealAbility: false,
    storeCost: 55,
    rarity: 2,
    accentColor: '#b8704a',
  },
  aether: {
    id: 'aether',
    displayName: 'Aether',
    archetypeTag: 'voltaic_symbiote',
    maxHp: 70,
    moveSpeedPxPerSec: 34,
    repairRateMult: 1.0,
    combatDamageMult: 1.0,
    xpThresholdMult: 1.0,
    suffocationDamageMult: 1.0,
    fireImmune: false,
    mindControlImmune: false,
    bonusSystemPower: 1,
    deathBurstDamage: 15,
    passiveO2DrainPctPerSec: 0,
    telepathicCrewSense: false,
    hasStasisSealAbility: false,
    storeCost: 60,
    rarity: 3,
    accentColor: '#b8f25c',
  },
  mycel: {
    id: 'mycel',
    displayName: 'Mycel',
    archetypeTag: 'spore_telepath',
    maxHp: 100,
    moveSpeedPxPerSec: 34,
    repairRateMult: 1.0,
    combatDamageMult: 1.0,
    xpThresholdMult: 1.0,
    suffocationDamageMult: 1.0,
    fireImmune: false,
    mindControlImmune: true,
    bonusSystemPower: 0,
    deathBurstDamage: 0,
    passiveO2DrainPctPerSec: 0,
    telepathicCrewSense: true,
    hasStasisSealAbility: false,
    storeCost: 45,
    rarity: 3,
    accentColor: '#d98be6',
  },
  ferric: {
    id: 'ferric',
    displayName: 'Ferric',
    archetypeTag: 'vacuum_scavenger',
    maxHp: 100,
    moveSpeedPxPerSec: 29,
    repairRateMult: 1.0,
    combatDamageMult: 1.0,
    xpThresholdMult: 1.0,
    suffocationDamageMult: 0.0,
    fireImmune: false,
    mindControlImmune: false,
    bonusSystemPower: 0,
    deathBurstDamage: 0,
    passiveO2DrainPctPerSec: 6.0,
    telepathicCrewSense: false,
    hasStasisSealAbility: false,
    storeCost: 50,
    rarity: 3,
    accentColor: '#9fb4c7',
  },
  prism: {
    id: 'prism',
    displayName: 'Prism',
    archetypeTag: 'stasis_warden',
    maxHp: 125,
    moveSpeedPxPerSec: 27,
    repairRateMult: 1.0,
    combatDamageMult: 1.0,
    xpThresholdMult: 1.0,
    suffocationDamageMult: 0.5,
    fireImmune: false,
    mindControlImmune: false,
    bonusSystemPower: 0,
    deathBurstDamage: 0,
    passiveO2DrainPctPerSec: 0,
    telepathicCrewSense: false,
    hasStasisSealAbility: true,
    storeCost: 60,
    rarity: 5,
    accentColor: '#7be0ff',
  },
};

export type CrewActionState =
  | 'idle'
  | 'walking'
  | 'manning'
  | 'repairing'
  | 'extinguishing'
  | 'fighting'
  | 'stunned'
  | 'teleporting_out'
  | 'teleporting_in'
  | 'cloning';

export interface CrewEntityState {
  readonly id: string;
  readonly callsign: string;
  readonly species: SpeciesId;
  readonly owner: ShipSide;
  readonly aboardShip: ShipSide;
  readonly mindControlledSec: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly roomId: number;
  readonly tileIndex: number;
  readonly pos: InterpolatedVec2;
  readonly facing: 'n' | 's' | 'e' | 'w';
  readonly action: CrewActionState;
  readonly pathWaypoints: readonly Point2[];
  readonly stunSec: number;
  readonly abilityCooldownSec: number;
  readonly xp: Readonly<Record<CrewSkillId, number>>;
}

// ---------------------------------------------------------------------------
// 6. Weapons, Hit Resolution Boundary (hitPlaneX), Drones & Ready-Lights
// ---------------------------------------------------------------------------

export type WeaponFamily = 'laser' | 'ion' | 'missile' | 'bomb' | 'beam' | 'flak_burst';
export type WeaponTag = 'laser' | 'heavy' | 'ion' | 'missile' | 'bomb' | 'beam' | 'fire' | 'breach' | 'flak' | 'stun';

export interface WeaponChainSpec {
  readonly kind: 'cooldown' | 'damage';
  readonly deltaPerShot: number;
  readonly maxStacks: number;
}

export interface WeaponBlueprint {
  readonly id: string;
  readonly displayName: string;
  readonly family: WeaponFamily;
  readonly tags: readonly WeaponTag[];
  readonly spriteSlotId: string;
  readonly projectileSlotId: string | null;
  readonly power: number;
  readonly cooldownSec: number;
  readonly shots: number;
  readonly cosmeticDebrisShots: number;
  readonly hullDamage: number;
  readonly systemDamage: number;
  readonly ionDamage: number;
  readonly crewDamageHp: number;
  readonly shieldPierce: number;
  /** Integer percentage `0..100`. */
  readonly fireChancePct: number;
  readonly breachChancePct: number;
  readonly stunChancePct: number;
  readonly stunSec: number;
  readonly emptyRoomDoubleHull: boolean;
  readonly ordnanceCost: number;
  readonly projectileSpeedPxPerSec: number;
  /** Sweep length in locked 1x logical pixels (scaled ~24/35 from reference 35px tile). */
  readonly beamLengthPx: number;
  /** Scatter disc radius in locked 1x logical pixels for flak bursts. */
  readonly scatterRadiusPx: number;
  readonly interceptableByDefenseDrone: boolean;
  readonly maxChargeLevels: number;
  readonly chainBoost: WeaponChainSpec | null;
  readonly scrapCost: number;
  readonly rarity: number;
}

/** Starter & benchmark clean-room arsenal directly matching extracted `reference_archive` math. */
export const CORE_WEAPON_ARCHETYPES: readonly WeaponBlueprint[] = [
  {
    id: 'pulse_repeater_1',
    displayName: 'Pulse Repeater I',
    family: 'laser',
    tags: ['laser'],
    spriteSlotId: 'wpn_laser_compact',
    projectileSlotId: 'proj_laser_bolt',
    power: 2,
    cooldownSec: 11,
    shots: 2,
    cosmeticDebrisShots: 0,
    hullDamage: 1,
    systemDamage: 1,
    ionDamage: 0,
    crewDamageHp: 15,
    shieldPierce: 0,
    fireChancePct: 10,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 260,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 50,
    rarity: 1,
  },
  {
    id: 'pulse_repeater_2',
    displayName: 'Pulse Repeater II',
    family: 'laser',
    tags: ['laser'],
    spriteSlotId: 'wpn_laser_heavy',
    projectileSlotId: 'proj_laser_bolt',
    power: 2,
    cooldownSec: 12,
    shots: 3,
    cosmeticDebrisShots: 0,
    hullDamage: 1,
    systemDamage: 1,
    ionDamage: 0,
    crewDamageHp: 15,
    shieldPierce: 0,
    fireChancePct: 10,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 260,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 80,
    rarity: 4,
  },
  {
    id: 'anvil_cannon_1',
    displayName: 'Anvil Cannon I',
    family: 'laser',
    tags: ['laser', 'heavy', 'fire', 'breach'],
    spriteSlotId: 'wpn_laser_heavy',
    projectileSlotId: 'proj_heavy_bolt',
    power: 1,
    cooldownSec: 9,
    shots: 1,
    cosmeticDebrisShots: 0,
    hullDamage: 2,
    systemDamage: 2,
    ionDamage: 0,
    crewDamageHp: 30,
    shieldPierce: 0,
    fireChancePct: 30,
    breachChancePct: 30,
    stunChancePct: 20,
    stunSec: 3,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 240,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 50,
    rarity: 2,
  },
  {
    id: 'arc_disruptor_2',
    displayName: 'Arc Disruptor II',
    family: 'ion',
    tags: ['ion'],
    spriteSlotId: 'wpn_ion_cannon',
    projectileSlotId: 'proj_ion_orb',
    power: 3,
    cooldownSec: 4,
    shots: 1,
    cosmeticDebrisShots: 0,
    hullDamage: 0,
    systemDamage: 0,
    ionDamage: 1,
    crewDamageHp: 0,
    shieldPierce: 0,
    fireChancePct: 0,
    breachChancePct: 0,
    stunChancePct: 10,
    stunSec: 3,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 150,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 70,
    rarity: 4,
  },
  {
    id: 'breacher_torpedo_1',
    displayName: 'Breacher Torpedo',
    family: 'missile',
    tags: ['missile'],
    spriteSlotId: 'wpn_missile_pod',
    projectileSlotId: 'proj_missile',
    power: 1,
    cooldownSec: 11,
    shots: 1,
    cosmeticDebrisShots: 0,
    hullDamage: 2,
    systemDamage: 2,
    ionDamage: 0,
    crewDamageHp: 30,
    shieldPierce: 5,
    fireChancePct: 10,
    breachChancePct: 10,
    stunChancePct: 10,
    stunSec: 3,
    emptyRoomDoubleHull: false,
    ordnanceCost: 1,
    projectileSpeedPxPerSec: 185,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: true,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 38,
    rarity: 2,
  },
  {
    id: 'phase_charge_1',
    displayName: 'Phase Charge I',
    family: 'bomb',
    tags: ['bomb'],
    spriteSlotId: 'wpn_bomb_launcher',
    projectileSlotId: 'proj_bomb_core',
    power: 1,
    cooldownSec: 13,
    shots: 1,
    cosmeticDebrisShots: 0,
    hullDamage: 0,
    systemDamage: 2,
    ionDamage: 0,
    crewDamageHp: 30,
    shieldPierce: 5,
    fireChancePct: 10,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 1,
    projectileSpeedPxPerSec: 0,
    beamLengthPx: 0,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 45,
    rarity: 1,
  },
  {
    id: 'cleaver_beam',
    displayName: 'Cleaver Beam',
    family: 'beam',
    tags: ['beam'],
    spriteSlotId: 'wpn_beam_emitter',
    projectileSlotId: null,
    power: 3,
    cooldownSec: 17,
    shots: 1,
    cosmeticDebrisShots: 0,
    hullDamage: 2,
    systemDamage: 2,
    ionDamage: 0,
    crewDamageHp: 30,
    shieldPierce: 0,
    fireChancePct: 0,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 120,
    beamLengthPx: 56,
    scatterRadiusPx: 0,
    interceptableByDefenseDrone: false,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 65,
    rarity: 2,
  },
  {
    id: 'shrapnel_flak_1',
    displayName: 'Shrapnel Scatter I',
    family: 'flak_burst',
    tags: ['flak'],
    spriteSlotId: 'wpn_flak_mortar',
    projectileSlotId: 'proj_flak_chunk',
    power: 2,
    cooldownSec: 10,
    shots: 3,
    cosmeticDebrisShots: 3,
    hullDamage: 1,
    systemDamage: 1,
    ionDamage: 0,
    crewDamageHp: 15,
    shieldPierce: 0,
    fireChancePct: 0,
    breachChancePct: 0,
    stunChancePct: 0,
    stunSec: 0,
    emptyRoomDoubleHull: false,
    ordnanceCost: 0,
    projectileSpeedPxPerSec: 140,
    beamLengthPx: 0,
    scatterRadiusPx: 29,
    interceptableByDefenseDrone: true,
    maxChargeLevels: 1,
    chainBoost: null,
    scrapCost: 65,
    rarity: 1,
  },
];

export type WeaponReadyLightState = 'off' | 'charging' | 'almost_ready' | 'ready' | 'firing' | 'ionized' | 'hacked';

export interface WeaponSlotState {
  readonly slotIndex: number;
  readonly blueprintId: string;
  readonly powered: boolean;
  readonly chargeSec: number;
  readonly effectiveCooldownSec: number;
  readonly storedChargeLevels: number;
  readonly chainStacks: number;
  /** Per-weapon auto-fire toggled with `Ctrl+Click` on the slot. */
  readonly autoFire: boolean;
  /** Optional Volley-Sync link group (e.g., `1`); ready synced weapons hold fire until peers hit 100%. */
  readonly volleySyncGroup: number | null;
  readonly targetRoomId: number | null;
  readonly targetPoint: Point2 | null;
  readonly beamEndPoint: Point2 | null;
  readonly readyLight: WeaponReadyLightState;
  readonly recoilFrame: number;
}

export interface HitResolutionBoundary {
  readonly side: ShipSide;
  readonly facing: 1 | -1;
  readonly shieldEllipse: { readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number };
  /** Shield-ring crossing X coordinate for non-piercing impacts when bubbles >= 1. */
  readonly shieldHitPlaneX: number;
  /** Bow-crossing hit resolution boundary for unshielded / piercing last-frame Cloak & Engine dodges. */
  readonly hullHitPlaneX: number;
}

export const HIT_RESOLUTION_INVARIANTS = {
  /** Dodge is evaluated strictly at boundary crossing (never at weapon launch) to reward last-frame Cloak/Engine swaps. */
  evaluateDodgeAtLaunch: false,
  evaluateShieldedAtShieldBoundary: true,
  evaluateUnshieldedAtHitPlaneX: true,
  /** Beams never roll evasion and may slice diagonally across adjacent room corners once per sweep. */
  beamsNeverMiss: true,
  beamsAllowCornerSlicing: true,
  ionChecksDodgeWhenShieldsDown: true,
  pulsarChecksDodgeWhenShieldsDown: true,
  solarFlareMitigatedByShieldBubbles: true,
  /** Enemy weapon mount LED shifts amber at 85% charge and bright red at 100% ready. */
  enemyAlmostReadyThreshold: 0.85,
  perWeaponAutofireModifier: 'Ctrl+Click',
} as const;

export interface ProjectileEntityState {
  readonly id: number;
  readonly sourceSide: ShipSide;
  readonly targetSide: ShipSide;
  readonly family: Exclude<WeaponFamily, 'beam'>;
  readonly spriteSlotId: string;
  readonly cosmeticOnly: boolean;
  readonly pos: InterpolatedVec2;
  readonly vx: number;
  readonly vy: number;
  readonly targetRoomId: number;
  readonly targetPoint: Point2;
  readonly shieldPierce: number;
  readonly hullDamage: number;
  readonly systemDamage: number;
  readonly ionDamage: number;
  readonly crewDamageHp: number;
  readonly fireChancePct: number;
  readonly breachChancePct: number;
  readonly stunChancePct: number;
  readonly stunSec: number;
  readonly emptyRoomDoubleHull: boolean;
  readonly interceptable: boolean;
  readonly crossedHitPlane: boolean;
  readonly dodged: boolean;
}

export interface BeamSweepState {
  readonly id: number;
  readonly sourceSide: ShipSide;
  readonly targetSide: ShipSide;
  readonly startPoint: Point2;
  readonly endPoint: Point2;
  readonly progress: number;
  readonly hullDamage: number;
  readonly shieldPierce: number;
  readonly crewDamageHp: number;
  readonly fireChancePct: number;
  readonly emptyRoomDoubleHull: boolean;
  readonly struckRoomIds: readonly number[];
}

export type DroneRole = 'combat' | 'defense' | 'boarder' | 'battle' | 'repair' | 'ship_repair' | 'shield' | 'hacking';

export interface DroneBlueprint {
  readonly id: string;
  readonly displayName: string;
  readonly role: DroneRole;
  readonly tier: 1 | 2;
  readonly spriteSlotId: string;
  readonly power: number;
  readonly cooldownMs: number;
  readonly scrapCost: number;
  readonly rarity: number;
}

export interface DroneSlotState {
  readonly slotIndex: number;
  readonly blueprintId: string;
  readonly powered: boolean;
  readonly deployed: boolean;
  readonly destroyedCooldownSec: number;
}

// ---------------------------------------------------------------------------
// 7. Economy, Hazards, Blue-Option Matcher, Sector Map & 3-Phase Flagship
// ---------------------------------------------------------------------------

export const CONSUMABLE_PRICES = {
  fuel: 3,
  ordnance: 6,
  droneParts: 8,
  storeSellRatio: 0.5,
} as const;

export const SECTOR_ECONOMY_SPEC = {
  totalSectors: 8,
  /** Indexed by sector `0..7` (Sectors 1–8). */
  hullRepairCostBySector: [2, 2, 3, 3, 3, 4, 4, 4] as const,
  scrapMidBySector: {
    low: [12, 15, 18, 22, 27, 32, 38, 45] as const,
    medium: [18, 22, 27, 33, 40, 48, 56, 65] as const,
    high: [24, 30, 38, 46, 55, 65, 76, 88] as const,
  },
  difficultyScrapMultiplier: {
    recruit: 1.25,
    standard: 1.0,
    veteran: 0.85,
  } as Readonly<Record<DifficultyId, number>>,
  startingScrapByDifficulty: {
    recruit: 30,
    standard: 10,
    veteran: 10,
  } as Readonly<Record<DifficultyId, number>>,
} as const;

export type HazardKind = 'none' | 'nebula' | 'asteroids' | 'solar_flare' | 'pulsar' | 'ion_storm' | 'anti_ship_battery';

export interface HazardTimingSpec {
  readonly kind: Exclude<HazardKind, 'none' | 'nebula'>;
  readonly intervalMinSec: number;
  readonly intervalMaxSec: number;
  readonly warningSec: number;
  readonly hullDamage: number;
  readonly ionDamage: number;
  readonly shieldPierce: number;
  readonly breachChancePct: number;
  readonly dodgeable: boolean;
  readonly shieldMitigated: boolean;
  readonly halvesReactor: boolean;
}

export const HAZARD_TIMING_SPECS: Readonly<Record<HazardTimingSpec['kind'], HazardTimingSpec>> = {
  asteroids: {
    kind: 'asteroids',
    intervalMinSec: 2.2,
    intervalMaxSec: 4.8,
    warningSec: 0,
    hullDamage: 1,
    ionDamage: 0,
    shieldPierce: 0,
    breachChancePct: 0,
    dodgeable: true,
    shieldMitigated: true,
    halvesReactor: false,
  },
  solar_flare: {
    kind: 'solar_flare',
    intervalMinSec: 25,
    intervalMaxSec: 38,
    warningSec: 5,
    hullDamage: 1,
    ionDamage: 0,
    shieldPierce: 0,
    breachChancePct: 0,
    dodgeable: false,
    shieldMitigated: true,
    halvesReactor: false,
  },
  pulsar: {
    kind: 'pulsar',
    intervalMinSec: 14,
    intervalMaxSec: 20,
    warningSec: 3.5,
    hullDamage: 0,
    ionDamage: 2,
    shieldPierce: 0,
    breachChancePct: 0,
    dodgeable: true,
    shieldMitigated: false,
    halvesReactor: false,
  },
  ion_storm: {
    kind: 'ion_storm',
    intervalMinSec: 0,
    intervalMaxSec: 0,
    warningSec: 0,
    hullDamage: 0,
    ionDamage: 0,
    shieldPierce: 0,
    breachChancePct: 0,
    dodgeable: false,
    shieldMitigated: false,
    halvesReactor: true,
  },
  anti_ship_battery: {
    kind: 'anti_ship_battery',
    intervalMinSec: 18,
    intervalMaxSec: 26,
    warningSec: 4,
    hullDamage: 3,
    ionDamage: 0,
    shieldPierce: 5,
    breachChancePct: 100,
    dodgeable: true,
    shieldMitigated: false,
    halvesReactor: false,
  },
};

export interface FlagshipArtilleryBaySpec {
  readonly id: 'tri_pulse' | 'salvo_torpedo' | 'lance_beam' | 'tri_ion';
  readonly family: WeaponFamily;
  readonly powerBars: number;
  readonly cooldownSec: number;
  readonly shots: number;
  readonly hullDamage: number;
  readonly ionDamage: number;
  readonly shieldPierce: number;
  readonly fireChancePct: number;
  readonly breachChancePct: number;
  readonly beamLengthPx: number;
  readonly isolatedStandard: boolean;
  readonly isolatedVeteran: boolean;
}

export interface FlagshipPhaseSpec {
  readonly phase: 1 | 2 | 3;
  readonly hull: number;
  readonly shieldsStandard: number;
  readonly shieldsRecruit: number;
  readonly engines: number;
  readonly overshieldHp: number;
  readonly specialSystems: readonly { readonly id: SystemId; readonly level: number }[];
  readonly activeBays: readonly FlagshipArtilleryBaySpec['id'][];
  readonly surgeKind: 'none' | 'drone_overload' | 'barrage_or_overshield';
  readonly surgeIntervalSec: readonly [number, number] | null;
  readonly surgeWarningSec: number;
}

export const FLAGSHIP_ARTILLERY_BAYS: Readonly<Record<FlagshipArtilleryBaySpec['id'], FlagshipArtilleryBaySpec>> = {
  tri_pulse: {
    id: 'tri_pulse',
    family: 'laser',
    powerBars: 4,
    cooldownSec: 20,
    shots: 3,
    hullDamage: 1,
    ionDamage: 0,
    shieldPierce: 0,
    fireChancePct: 10,
    breachChancePct: 10,
    beamLengthPx: 0,
    isolatedStandard: true,
    isolatedVeteran: false,
  },
  salvo_torpedo: {
    id: 'salvo_torpedo',
    family: 'missile',
    powerBars: 4,
    cooldownSec: 23,
    shots: 3,
    hullDamage: 1,
    ionDamage: 0,
    shieldPierce: 5,
    fireChancePct: 30,
    breachChancePct: 20,
    beamLengthPx: 0,
    isolatedStandard: true,
    isolatedVeteran: false,
  },
  lance_beam: {
    id: 'lance_beam',
    family: 'beam',
    powerBars: 3,
    cooldownSec: 26,
    shots: 1,
    hullDamage: 2,
    ionDamage: 0,
    shieldPierce: 0,
    fireChancePct: 0,
    breachChancePct: 0,
    beamLengthPx: 68,
    isolatedStandard: true,
    isolatedVeteran: true,
  },
  tri_ion: {
    id: 'tri_ion',
    family: 'ion',
    powerBars: 3,
    cooldownSec: 28,
    shots: 3,
    hullDamage: 0,
    ionDamage: 1,
    shieldPierce: 0,
    fireChancePct: 0,
    breachChancePct: 0,
    beamLengthPx: 0,
    isolatedStandard: true,
    isolatedVeteran: true,
  },
};

export const FLAGSHIP_SPEC = {
  name: 'Sovereign Dreadnought',
  startingCrewTotal: 11,
  crewPerBay: 1,
  coreDeckCrew: 7,
  aiAutoRepairWhenCrewZero: {
    enabled: true,
    repairRateMultiplier: 0.45,
    cannotRepairBreachedRooms: true,
    autopilotDodgeRetention: 0.5,
  },
  phases: [
    {
      phase: 1,
      hull: 20,
      shieldsStandard: 8,
      shieldsRecruit: 6,
      engines: 2,
      overshieldHp: 0,
      specialSystems: [
        { id: 'cloaking', level: 2 },
        { id: 'hacking', level: 3 },
        { id: 'medbay', level: 3 },
        { id: 'doors', level: 3 },
      ],
      activeBays: ['tri_ion', 'tri_pulse', 'salvo_torpedo', 'lance_beam'],
      surgeKind: 'none',
      surgeIntervalSec: null,
      surgeWarningSec: 0,
    },
    {
      phase: 2,
      hull: 22,
      shieldsStandard: 8,
      shieldsRecruit: 6,
      engines: 3,
      overshieldHp: 0,
      specialSystems: [
        { id: 'drones', level: 8 },
        { id: 'medbay', level: 3 },
      ],
      activeBays: ['tri_pulse', 'salvo_torpedo', 'lance_beam'],
      surgeKind: 'drone_overload',
      surgeIntervalSec: [20, 30],
      surgeWarningSec: 4,
    },
    {
      phase: 3,
      hull: 20,
      shieldsStandard: 8,
      shieldsRecruit: 6,
      engines: 6,
      overshieldHp: 12,
      specialSystems: [
        { id: 'teleporter', level: 2 },
        { id: 'mind_control', level: 3 },
        { id: 'medbay', level: 3 },
      ],
      activeBays: ['tri_pulse', 'salvo_torpedo'],
      surgeKind: 'barrage_or_overshield',
      surgeIntervalSec: [20, 30],
      surgeWarningSec: 4,
    },
  ] as readonly FlagshipPhaseSpec[],
} as const;

export type BlueOptionRequirement =
  | { readonly kind: 'system_level'; readonly systemId: SystemId; readonly minLevel: number }
  | { readonly kind: 'crew_species'; readonly species: SpeciesId }
  | { readonly kind: 'weapon_id'; readonly weaponId: string }
  | { readonly kind: 'weapon_tag'; readonly tag: WeaponTag }
  | { readonly kind: 'drone_id'; readonly droneId: string }
  | { readonly kind: 'drone_role'; readonly role: DroneRole }
  | { readonly kind: 'augment_id'; readonly augmentId: string }
  | { readonly kind: 'min_resource'; readonly resource: 'scrap' | 'fuel' | 'ordnance' | 'droneParts'; readonly amount: number };

export interface BlueOptionQuerySubject {
  /** Installed capacity levels (unpowered systems still qualify!). */
  readonly systemLevels: Partial<Readonly<Record<SystemId, number>>>;
  readonly livingCrewSpecies: readonly SpeciesId[];
  /** Mounted weapons qualify even while unpowered; cargo items are excluded. */
  readonly mountedWeapons: readonly Pick<WeaponBlueprint, 'id' | 'tags'>[];
  /** Equipped drone schematics qualify even while unpowered. */
  readonly equippedDrones: readonly Pick<DroneBlueprint, 'id' | 'role'>[];
  readonly installedAugmentIds: readonly string[];
  readonly resources: { readonly scrap: number; readonly fuel: number; readonly ordnance: number; readonly droneParts: number };
}

export interface BlueOptionMatchResult {
  readonly eligible: boolean;
  readonly badgeText: string;
}

export function matchBlueOption(req: BlueOptionRequirement, subject: BlueOptionQuerySubject): BlueOptionMatchResult {
  switch (req.kind) {
    case 'system_level': {
      const level = subject.systemLevels[req.systemId] ?? 0;
      const spec = SYSTEM_PARITY_TABLE[req.systemId];
      return {
        eligible: level >= req.minLevel,
        badgeText: req.minLevel > 1 ? `${spec.label} L${req.minLevel}` : spec.label,
      };
    }
    case 'crew_species': {
      const spec = SPECIES_SPECS[req.species];
      return {
        eligible: subject.livingCrewSpecies.includes(req.species),
        badgeText: `${spec.displayName} Crew`,
      };
    }
    case 'weapon_id':
      return {
        eligible: subject.mountedWeapons.some((w) => w.id === req.weaponId),
        badgeText: `Weapon`,
      };
    case 'weapon_tag':
      return {
        eligible: subject.mountedWeapons.some((w) => w.tags.includes(req.tag)),
        badgeText: `${req.tag.toUpperCase()} Weapon`,
      };
    case 'drone_id':
      return {
        eligible: subject.equippedDrones.some((d) => d.id === req.droneId),
        badgeText: `Drone`,
      };
    case 'drone_role':
      return {
        eligible: subject.equippedDrones.some((d) => d.role === req.role),
        badgeText: `${req.role.toUpperCase()} Drone`,
      };
    case 'augment_id':
      return {
        eligible: subject.installedAugmentIds.includes(req.augmentId),
        badgeText: `Augment`,
      };
    case 'min_resource':
      return {
        eligible: subject.resources[req.resource] >= req.amount,
        badgeText: `${req.amount} ${req.resource}`,
      };
  }
}

export type SectorFactionId =
  | 'concord'
  | 'directorate'
  | 'corsair'
  | 'guild_vexil'
  | 'brood_chitin'
  | 'conclave_basalt'
  | 'synod_aether'
  | 'veil_mycel'
  | 'salvage_ferric';

export interface SectorBeaconNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly visited: boolean;
  readonly isStart: boolean;
  readonly isExit: boolean;
  readonly hasStore: boolean;
  readonly hasDistress: boolean;
  readonly hasQuest: boolean;
  readonly hasRepairStation: boolean;
  readonly hazard: HazardKind;
  readonly overtaken: boolean;
  readonly neighborIds: readonly string[];
}

export interface FleetPursuitPreview {
  readonly currentFrontX: number;
  readonly advancePerJumpPx: number;
  readonly nebulaAdvanceMultiplier: 0.5;
  readonly projectedFrontXByJumps: readonly number[];
  readonly overtakenNodeIdsNextJump: readonly string[];
  readonly exitOvertakenInJumps: number;
}

export interface SectorMapState {
  readonly sectorIndex: number;
  readonly faction: SectorFactionId;
  readonly displayName: string;
  readonly jumpRadiusPx: number;
  readonly currentBeaconId: string;
  readonly hoveredBeaconId: string | null;
  readonly nodes: readonly SectorBeaconNode[];
  readonly pursuit: FleetPursuitPreview;
}

// ---------------------------------------------------------------------------
// 8. Ship Blueprint & Starter Vanguard Mk.I Topology (Native 24x24 Grid)
// ---------------------------------------------------------------------------

export interface WeaponHardpoint {
  readonly slotIndex: number;
  /** Offset in 1x pixels relative to ship deck grid top-left `(0, 0)`. */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly mirrorY: boolean;
}

export interface ShipHullBlueprint {
  readonly id: string;
  readonly displayName: string;
  readonly faction: SectorFactionId | 'automaton';
  readonly role: 'player' | 'enemy' | 'boss';
  readonly spriteSlotId: string;
  readonly facing: 1 | -1;
  readonly gridCols: number;
  readonly gridRows: number;
  readonly maxHull: number;
  readonly startReactor: number;
  readonly weaponSlots: number;
  readonly droneSlots: number;
  readonly startOrdnance: number;
  readonly startDroneParts: number;
  readonly startFuel: number;
  readonly startWeaponIds: readonly string[];
  readonly startDroneIds: readonly string[];
  readonly startAugmentIds: readonly string[];
  readonly startCrew: readonly { readonly species: SpeciesId; readonly callsign: string; readonly roomId: number }[];
  readonly startSystemLevels: Partial<Readonly<Record<SystemId, number>>>;
  readonly rooms: readonly RoomBlueprint[];
  readonly doors: readonly DoorBlueprint[];
  readonly hardpoints: readonly WeaponHardpoint[];
}

/**
 * Clean-room starter patrol frigate laid out specifically for crisp 24x24 tiles inside 640x360.
 * Symmetric grid span: 10 cols x 6 rows (240x144 px), 13 rooms, 44 deck tiles, 16 interior doors, 4 airlocks.
 */
export const VANGUARD_A_BLUEPRINT: ShipHullBlueprint = {
  id: 'vanguard_a',
  displayName: 'Vanguard Mk.I',
  faction: 'concord',
  role: 'player',
  spriteSlotId: 'hull_player_vanguard_a',
  facing: 1,
  gridCols: 10,
  gridRows: 6,
  maxHull: 30,
  startReactor: 8,
  weaponSlots: 4,
  droneSlots: 2,
  startOrdnance: 8,
  startDroneParts: 2,
  startFuel: 16,
  startWeaponIds: ['pulse_repeater_2', 'breacher_torpedo_1'],
  startDroneIds: [],
  startAugmentIds: [],
  startCrew: [
    { species: 'terran', callsign: 'Vega', roomId: 0 },
    { species: 'terran', callsign: 'Okafor', roomId: 4 },
    { species: 'terran', callsign: 'Sato', roomId: 10 },
  ],
  startSystemLevels: {
    piloting: 1,
    sensors: 1,
    doors: 1,
    weapons: 3,
    shields: 2,
    engines: 2,
    oxygen: 1,
    medbay: 1,
  },
  rooms: [
    { id: 0, gridX: 8, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'piloting', consoleTileIndex: 1 },
    { id: 1, gridX: 6, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'sensors', consoleTileIndex: 0 },
    { id: 2, gridX: 6, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'shields', consoleTileIndex: 0 },
    { id: 3, gridX: 6, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'doors', consoleTileIndex: 0 },
    { id: 4, gridX: 4, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'weapons', consoleTileIndex: 1 },
    { id: 5, gridX: 4, gridY: 0, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'medbay', consoleTileIndex: null },
    { id: 6, gridX: 4, gridY: 4, cols: 2, rows: 2, sizeClass: '2x2', systemId: null, consoleTileIndex: null },
    { id: 7, gridX: 2, gridY: 1, cols: 2, rows: 1, sizeClass: '2x1', systemId: 'oxygen', consoleTileIndex: 0 },
    { id: 8, gridX: 2, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: null, consoleTileIndex: null },
    { id: 9, gridX: 2, gridY: 4, cols: 2, rows: 1, sizeClass: '2x1', systemId: null, consoleTileIndex: null },
    { id: 10, gridX: 0, gridY: 2, cols: 2, rows: 2, sizeClass: '2x2', systemId: 'engines', consoleTileIndex: 2 },
    { id: 11, gridX: 0, gridY: 0, cols: 2, rows: 2, sizeClass: '2x2', systemId: null, consoleTileIndex: null },
    { id: 12, gridX: 0, gridY: 4, cols: 2, rows: 2, sizeClass: '2x2', systemId: null, consoleTileIndex: null },
  ],
  doors: [
    // Interior links
    { id: 0, gridX: 8, gridY: 2, orientation: 'vertical', roomA: 2, roomB: 0, isAirlock: false },
    { id: 1, gridX: 6, gridY: 2, orientation: 'horizontal', roomA: 1, roomB: 2, isAirlock: false },
    { id: 2, gridX: 6, gridY: 4, orientation: 'horizontal', roomA: 2, roomB: 3, isAirlock: false },
    { id: 3, gridX: 6, gridY: 2, orientation: 'vertical', roomA: 4, roomB: 2, isAirlock: false },
    { id: 4, gridX: 6, gridY: 1, orientation: 'vertical', roomA: 5, roomB: 1, isAirlock: false },
    { id: 5, gridX: 6, gridY: 4, orientation: 'vertical', roomA: 6, roomB: 3, isAirlock: false },
    { id: 6, gridX: 4, gridY: 2, orientation: 'horizontal', roomA: 5, roomB: 4, isAirlock: false },
    { id: 7, gridX: 4, gridY: 4, orientation: 'horizontal', roomA: 4, roomB: 6, isAirlock: false },
    { id: 8, gridX: 4, gridY: 1, orientation: 'vertical', roomA: 7, roomB: 5, isAirlock: false },
    { id: 9, gridX: 4, gridY: 2, orientation: 'vertical', roomA: 8, roomB: 4, isAirlock: false },
    { id: 10, gridX: 4, gridY: 4, orientation: 'vertical', roomA: 9, roomB: 6, isAirlock: false },
    { id: 11, gridX: 2, gridY: 2, orientation: 'horizontal', roomA: 7, roomB: 8, isAirlock: false },
    { id: 12, gridX: 2, gridY: 4, orientation: 'horizontal', roomA: 8, roomB: 9, isAirlock: false },
    { id: 13, gridX: 2, gridY: 2, orientation: 'vertical', roomA: 10, roomB: 8, isAirlock: false },
    { id: 14, gridX: 0, gridY: 2, orientation: 'horizontal', roomA: 11, roomB: 10, isAirlock: false },
    { id: 15, gridX: 0, gridY: 4, orientation: 'horizontal', roomA: 10, roomB: 12, isAirlock: false },
    // Symmetric aft airlocks
    { id: 16, gridX: 0, gridY: 0, orientation: 'horizontal', roomA: -1, roomB: 11, isAirlock: true },
    { id: 17, gridX: 0, gridY: 0, orientation: 'vertical', roomA: -1, roomB: 11, isAirlock: true },
    { id: 18, gridX: 0, gridY: 6, orientation: 'horizontal', roomA: 12, roomB: -1, isAirlock: true },
    { id: 19, gridX: 0, gridY: 5, orientation: 'vertical', roomA: -1, roomB: 12, isAirlock: true },
  ],
  hardpoints: [
    { slotIndex: 0, offsetX: 164, offsetY: 14, mirrorY: false },
    { slotIndex: 1, offsetX: 164, offsetY: 130, mirrorY: true },
    { slotIndex: 2, offsetX: 118, offsetY: -6, mirrorY: false },
    { slotIndex: 3, offsetX: 118, offsetY: 150, mirrorY: true },
  ],
};

// ---------------------------------------------------------------------------
// 9. Wave 1 `F9` Playtest Drawer & Command Bus Contracts
// ---------------------------------------------------------------------------

export const PLAYTEST_DRAWER_HOTKEY = 'F9' as const;

export interface PlaytestOverlayFlags {
  readonly visible: boolean;
  readonly godMode: boolean;
  readonly showHitPlanes: boolean;
  readonly showTileGrid: boolean;
  readonly showOxygenNumbers: boolean;
  readonly showDoorIds: boolean;
  readonly showFpsCounter: boolean;
}

export type PlaytestDebugAction =
  | { readonly type: 'toggle_drawer' }
  | { readonly type: 'toggle_flag'; readonly flag: Exclude<keyof PlaytestOverlayFlags, 'visible'> }
  | { readonly type: 'grant_scrap'; readonly amount: number }
  | { readonly type: 'grant_resources'; readonly fuel?: number; readonly ordnance?: number; readonly droneParts?: number }
  | { readonly type: 'set_hull'; readonly side: ShipSide; readonly value: number }
  | { readonly type: 'spawn_enemy'; readonly hullId: string; readonly sectorIndex: number }
  | { readonly type: 'jump_flagship_phase'; readonly phase: 1 | 2 | 3 }
  | { readonly type: 'set_hazard'; readonly hazard: HazardKind }
  | { readonly type: 'spawn_boarder'; readonly species: SpeciesId; readonly roomId: number }
  | { readonly type: 'ignite_room'; readonly side: ShipSide; readonly roomId: number }
  | { readonly type: 'breach_room'; readonly side: ShipSide; readonly roomId: number }
  | { readonly type: 'grant_weapon'; readonly weaponId: string }
  | { readonly type: 'add_crew'; readonly species: SpeciesId }
  | { readonly type: 'set_fps_cap'; readonly cap: FpsCapOption }
  | { readonly type: 'step_ticks'; readonly count: number }
  | { readonly type: 'reset_seed'; readonly seed: number };

export type SimCommand =
  | { readonly type: 'toggle_pause' }
  | { readonly type: 'set_speed'; readonly speed: ActiveSimSpeed }
  | { readonly type: 'adjust_system_power'; readonly systemId: SystemId; readonly delta: 1 | -1 }
  | { readonly type: 'activate_battery' }
  | { readonly type: 'activate_cloak' }
  | { readonly type: 'activate_hacking'; readonly targetRoomId?: number }
  | { readonly type: 'activate_mind_control'; readonly targetCrewId: string }
  | { readonly type: 'activate_teleporter'; readonly mode: 'send' | 'recall'; readonly sourceRoomId: number; readonly targetRoomId: number }
  | { readonly type: 'toggle_door'; readonly doorId: number }
  | { readonly type: 'set_all_doors'; readonly open: boolean; readonly includeAirlocks: boolean }
  | { readonly type: 'set_weapon_power'; readonly slotIndex: number; readonly powered: boolean }
  | { readonly type: 'target_weapon'; readonly slotIndex: number; readonly roomId: number | null; readonly point?: Point2; readonly beamEnd?: Point2 }
  | { readonly type: 'toggle_weapon_autofire'; readonly slotIndex: number }
  | { readonly type: 'toggle_global_autofire' }
  | { readonly type: 'toggle_weapon_volley_sync'; readonly slotIndex: number; readonly group: number | null }
  | { readonly type: 'set_drone_power'; readonly slotIndex: number; readonly powered: boolean }
  | { readonly type: 'order_crew_move'; readonly crewIds: readonly string[]; readonly targetRoomId: number }
  | { readonly type: 'save_battle_stations' }
  | { readonly type: 'recall_battle_stations' }
  | { readonly type: 'activate_crew_ability'; readonly crewId: string }
  | { readonly type: 'jump_to_beacon'; readonly beaconId: string }
  | { readonly type: 'select_event_choice'; readonly choiceIndex: number }
  | { readonly type: 'debug'; readonly action: PlaytestDebugAction };

export interface ShipRenderSnapshot {
  readonly side: ShipSide;
  readonly blueprintId: string;
  readonly displayName: string;
  readonly hull: number;
  readonly maxHull: number;
  readonly shieldBubbles: number;
  readonly maxShieldBubbles: number;
  readonly shieldRechargeRatio: number;
  readonly overshieldHp: number;
  readonly dodgePct: number;
  readonly cloakedSec: number;
  readonly reactorTotal: number;
  readonly reactorFree: number;
  readonly batteryBonusFree: number;
  readonly originX: number;
  readonly originY: number;
  readonly boundary: HitResolutionBoundary;
  readonly rooms: readonly RoomState[];
  readonly doors: readonly DoorState[];
  readonly systems: readonly SystemSlotState[];
  readonly weapons: readonly WeaponSlotState[];
  readonly drones: readonly DroneSlotState[];
  readonly crew: readonly CrewEntityState[];
  readonly aiFallbackActive: boolean;
}

export interface CombatRenderSnapshot {
  readonly tick: number;
  readonly alpha: number;
  readonly mode: GameScreenMode;
  readonly isBossEncounter: boolean;
  readonly paused: boolean;
  readonly speed: SimSpeed;
  readonly activeSpeed: ActiveSimSpeed;
  readonly sectorIndex: number;
  readonly scrap: number;
  readonly fuel: number;
  readonly ordnance: number;
  readonly droneParts: number;
  readonly globalAutoFire: boolean;
  readonly hazard: HazardKind;
  readonly hazardWarningRatio: number;
  readonly player: ShipRenderSnapshot;
  readonly enemy: ShipRenderSnapshot | null;
  readonly projectiles: readonly ProjectileEntityState[];
  readonly beams: readonly BeamSweepState[];
  readonly battleStations: BattleStationPreset;
  readonly playtest: PlaytestOverlayFlags;
  readonly screenShake: Point2;
}

export * from './parityCatalog';
