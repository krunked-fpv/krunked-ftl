/**
 * IRON VECTOR (`krunked-ftl`) — Shared Native `1x` (`768x432` Wide / `640x360` Classic) HUD & World Hit-Test Rects.
 *
 * Single source of truth consumed by `atlasRenderer.ts`, `overlays.ts`, `tooltips.ts`, and `main.ts`
 * so visual button bounds and pointer interaction regions stay pixel-locked across both viewport presets.
 */

import {
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  SIM_CLOCK,
  SPECIES_IDS,
  SPECIES_SPECS,
  SYSTEM_PARITY_TABLE,
  computeViewportShipShifts,
  type ActiveSimSpeed,
  type CrewEntityState,
  type FpsCapOption,
  type HudLayoutSpec,
  type PixelRect,
  type Point2,
  type ShipRenderSnapshot,
  type ShipSide,
  type SpeciesId,
  type SystemId,
} from '../contracts';
import type { AudioChannel, AudioLevel } from '../audio/settings';
import {
  PLAYER_HULL_POOL,
  getDoorAnchorPx,
  getHullBlueprint,
  getPlayerHullMeta,
  getRoomRectPx,
  type SimState,
  type StorePurchaseKind,
} from '../sim';

const ZERO_SHIFT: Point2 = { x: 0, y: 0 };

export interface LabeledButtonRect<T = string> {
  readonly id: T;
  readonly label: string;
  readonly rect: PixelRect;
}

export function pointInRect(px: number, py: number, r: PixelRect): boolean {
  return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
}

export interface HangarScreenLayout {
  readonly headerBar: PixelRect;
  readonly shipTabs: readonly { readonly shipId: string; readonly label: string; readonly rect: PixelRect }[];
  readonly previewPane: PixelRect;
  readonly infoPane: PixelRect;
  readonly footerBar: PixelRect;
  readonly prevButton: PixelRect;
  readonly nextButton: PixelRect;
  readonly fpsButton: PixelRect;
  readonly launchButton: PixelRect;
}

export function getHangarScreenLayout(layout: HudLayoutSpec = HUD_LAYOUT): HangarScreenLayout {
  const W = layout.viewport.w;
  const H = layout.viewport.h;
  const isWide = W >= 768;
  const tabW = isWide ? 102 : 85;
  const tabGap = isWide ? 6 : 4;
  const totalW = PLAYER_HULL_POOL.length * tabW + (PLAYER_HULL_POOL.length - 1) * tabGap;
  const startX = Math.floor((W - totalW) / 2);
  const shipTabs = PLAYER_HULL_POOL.map((bp, idx) => ({
    shipId: bp.id,
    label: getPlayerHullMeta(bp.id).shortLabel,
    rect: { x: startX + idx * (tabW + tabGap), y: 34, w: tabW, h: 24 },
  }));
  const infoW = isWide ? 276 : 240;
  const footerY = H - 52;
  const paneH = footerY - 70;
  const launchX = W - 172;
  return {
    headerBar: { x: 0, y: 0, w: W, h: 28 },
    shipTabs,
    previewPane: { x: 10, y: 64, w: W - 26 - infoW, h: paneH },
    infoPane: { x: W - 10 - infoW, y: 64, w: infoW, h: paneH },
    footerBar: { x: 10, y: footerY, w: W - 20, h: 44 },
    prevButton: { x: 18, y: footerY + 10, w: 86, h: 22 },
    nextButton: { x: 110, y: footerY + 10, w: 86, h: 22 },
    fpsButton: { x: launchX - 100, y: footerY + 10, w: 92, h: 22 },
    launchButton: { x: launchX, y: footerY + 7, w: 152, h: 26 },
  };
}

export function getFpsCapChipRect(layout: HudLayoutSpec = HUD_LAYOUT): PixelRect {
  const sp = layout.topSections.speedPanel;
  const w = sp.w >= 96 ? 46 : 42;
  return { x: sp.x + sp.w - w - 3, y: sp.y + 3, w, h: 9 };
}

export function getSpeedChipRects(
  layout: HudLayoutSpec = HUD_LAYOUT,
): readonly { readonly id: 'pause' | ActiveSimSpeed; readonly label: string; readonly rect: PixelRect }[] {
  const sp = layout.topSections.speedPanel;
  const defs: readonly { readonly id: 'pause' | ActiveSimSpeed; readonly label: string }[] = [
    { id: 'pause', label: '||' },
    { id: 0.5, label: '.5' },
    { id: 1, label: '1X' },
    { id: 2, label: '2X' },
  ];
  const chipW = sp.w >= 96 ? 21 : 17;
  const gap = sp.w >= 96 ? 2 : 1;
  const totalW = defs.length * chipW + (defs.length - 1) * gap;
  const startX = sp.x + Math.floor((sp.w - totalW) / 2);
  return defs.map((d, idx) => ({
    id: d.id,
    label: d.label,
    rect: { x: startX + idx * (chipW + gap), y: sp.y + 13, w: chipW, h: 12 },
  }));
}

export interface AudioControlChip {
  readonly channel: AudioChannel;
  readonly rect: PixelRect;
  /** One column per volume level 1..5; everything left of them is the mute icon. */
  readonly pips: readonly { readonly level: AudioLevel; readonly rect: PixelRect }[];
}

/** Music / SFX chips: stacked beside the scrap counter in-run, side by side in the title/hangar header. */
export function getAudioControlChips(
  mode: SimState['mode'],
  layout: HudLayoutSpec = HUD_LAYOUT,
): readonly AudioControlChip[] {
  const w = 25;
  const h = 11;
  const pipPitch = 3;
  const iconW = w - 5 * pipPitch - 1;
  const sp = layout.topSections.scrapPanel;
  const W = layout.viewport.w;
  const at = (channel: AudioChannel, x: number, y: number): AudioControlChip => ({
    channel,
    rect: { x, y, w, h },
    pips: ([1, 2, 3, 4, 5] as const).map((level, i) => ({ level, rect: { x: x + iconW + i * pipPitch, y, w: pipPitch, h } })),
  });
  return mode === 'title'
    ? [at('music', W - 66, 8), at('sfx', W - 37, 8)]
    : mode === 'hangar'
      ? [at('music', W - 154, 8), at('sfx', W - 125, 8)]
      : [at('music', sp.x + sp.w - 28, sp.y + 3), at('sfx', sp.x + sp.w - 28, sp.y + 16)];
}

/** `level === null` means the mute icon. */
export function hitTestAudioControl(
  mode: SimState['mode'],
  px: number,
  py: number,
  layout: HudLayoutSpec = HUD_LAYOUT,
): { readonly channel: AudioChannel; readonly level: AudioLevel | null } | null {
  for (const chip of getAudioControlChips(mode, layout)) {
    if (!pointInRect(px, py, chip.rect)) continue;
    // The 1px right bevel belongs to the last pip
    const pip = [...chip.pips].reverse().find((p) => px >= p.rect.x);
    return { channel: chip.channel, level: pip?.level ?? null };
  }
  return null;
}

export function getJumpButtonRect(layout: HudLayoutSpec = HUD_LAYOUT): PixelRect {
  return layout.topSections.jumpButton;
}

export function getTopBarShipButtonRect(layout: HudLayoutSpec = HUD_LAYOUT): PixelRect {
  const hp = layout.topSections.hullPanel;
  if (hp.w >= 216) {
    return { x: hp.x + 48, y: hp.y + 2, w: 46, h: 10 };
  }
  return { x: hp.x + 44, y: hp.y + 2, w: 34, h: 10 };
}

export function getTopBarHelpButtonRect(layout: HudLayoutSpec = HUD_LAYOUT): PixelRect {
  const hp = layout.topSections.hullPanel;
  if (hp.w >= 216) {
    return { x: hp.x + 97, y: hp.y + 2, w: 46, h: 10 };
  }
  return { x: hp.x + 80, y: hp.y + 2, w: 34, h: 10 };
}

export function getTopBarSettingsButtonRect(layout: HudLayoutSpec = HUD_LAYOUT): PixelRect {
  const hp = layout.topSections.hullPanel;
  if (hp.w >= 216) {
    return { x: hp.x + 146, y: hp.y + 2, w: 42, h: 10 };
  }
  return { x: hp.x + 116, y: hp.y + 2, w: 30, h: 10 };
}

export function getTopBarScrapClickRect(layout: HudLayoutSpec = HUD_LAYOUT): PixelRect {
  const sp = layout.topSections.scrapPanel;
  return { x: sp.x, y: sp.y, w: sp.w - 29, h: sp.h };
}

export function getTitleScreenLayout(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly newVoyageButton: PixelRect;
  readonly tutorialToggleButton: PixelRect;
  readonly settingsButton: PixelRect;
  readonly controlsButton: PixelRect;
} {
  const W = layout.viewport.w;
  const isWide = W >= 768;
  const btnW = isWide ? 228 : 204;
  const bx = Math.floor((W - btnW) / 2);
  if (isWide) {
    return {
      newVoyageButton: { x: bx, y: 278, w: btnW, h: 26 },
      tutorialToggleButton: { x: bx, y: 311, w: btnW, h: 21 },
      settingsButton: { x: bx, y: 338, w: btnW, h: 21 },
      controlsButton: { x: bx, y: 365, w: btnW, h: 21 },
    };
  }
  return {
    newVoyageButton: { x: bx, y: 230, w: btnW, h: 24 },
    tutorialToggleButton: { x: bx, y: 260, w: btnW, h: 19 },
    settingsButton: { x: bx, y: 285, w: btnW, h: 19 },
    controlsButton: { x: bx, y: 310, w: btnW, h: 19 },
  };
}

export function getHangarHeaderExtras(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly titleButton: PixelRect;
  readonly helpButton: PixelRect;
  readonly settingsButton: PixelRect;
} {
  const W = layout.viewport.w;
  return {
    titleButton: { x: W - 304, y: 8, w: 46, h: 11 },
    helpButton: { x: W - 254, y: 8, w: 46, h: 11 },
    settingsButton: { x: W - 204, y: 8, w: 42, h: 11 },
  };
}

export function getHangarHoverRects(
  state: SimState,
  layout: HudLayoutSpec = HUD_LAYOUT,
): {
  readonly systemPills: readonly { readonly systemId: SystemId; readonly level: number; readonly rect: PixelRect }[];
  readonly weaponRows: readonly { readonly weaponId: string; readonly rect: PixelRect }[];
  readonly crewRows: readonly { readonly callsign: string; readonly species: SpeciesId; readonly rect: PixelRect }[];
} {
  const ip = getHangarScreenLayout(layout).infoPane;
  const bp = getHullBlueprint(state.hangarShipId);
  const pillW = Math.floor((ip.w - 22) / 4);
  const pillPitch = pillW + 2;
  const systemPills = state.player.systems.slice(0, 12).map((sys, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    return {
      systemId: sys.id,
      level: sys.level,
      rect: { x: ip.x + 8 + col * pillPitch, y: ip.y + 58 + row * 14, w: pillW, h: 12 },
    };
  });
  const gearY = ip.y + 104;
  const weaponRows = bp.startWeaponIds.slice(0, 3).map((weaponId, i) => ({
    weaponId,
    rect: { x: ip.x + 8, y: gearY + 8 + i * 13, w: ip.w - 16, h: 13 },
  }));
  const crewY = ip.y + 157;
  const crewRows = bp.startCrew.slice(0, 4).map((entry, i) => ({
    callsign: entry.callsign,
    species: entry.species,
    rect: { x: ip.x + 8, y: crewY + 8 + i * 18, w: ip.w - 16, h: 17 },
  }));
  return { systemPills, weaponRows, crewRows };
}

export function getSubsystemColumnRects(
  player: ShipRenderSnapshot,
  layout: HudLayoutSpec = HUD_LAYOUT,
): readonly { readonly systemId: SystemId; readonly rect: PixelRect }[] {
  const b = layout.bottomSections.subsystemsPanel;
  const hasBat = player.systems.some((s) => s.id === 'backup_battery');
  const subs: readonly SystemId[] = hasBat
    ? ['piloting', 'sensors', 'doors', 'backup_battery']
    : ['piloting', 'sensors', 'doors'];
  const innerW = b.w - 10;
  const subStep = Math.floor(innerW / subs.length);
  const subBarW = Math.max(12, subStep - 3);
  const totalW = subs.length * subStep - (subStep - subBarW);
  const startX = b.x + Math.floor((b.w - totalW) / 2);
  return subs.map((systemId, i) => ({
    systemId,
    rect: { x: startX + i * subStep, y: b.y + 20, w: subBarW, h: b.h - 24 },
  }));
}

export function getBeaconBriefingLayout(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly panel: PixelRect;
  readonly jumpButton: PixelRect;
  readonly upgradeButton: PixelRect;
  readonly dismissButton: PixelRect;
} {
  const pane = layout.combatModes.standard;
  const panel: PixelRect = {
    x: pane.enemyHeader.x,
    y: pane.enemyHeader.y + 2,
    w: pane.enemyHeader.w,
    h: pane.enemyHeader.h + pane.enemyPane.h - 4,
  };
  const upgW = Math.floor((panel.w - 34) * 0.58);
  return {
    panel,
    jumpButton: { x: panel.x + 14, y: panel.y + panel.h - 62, w: panel.w - 28, h: 24 },
    upgradeButton: { x: panel.x + 14, y: panel.y + panel.h - 31, w: upgW, h: 20 },
    dismissButton: { x: panel.x + 14 + upgW + 6, y: panel.y + panel.h - 31, w: panel.w - 34 - upgW, h: 20 },
  };
}

export function getTutorialStripLayout(
  placement: 'top_playfield' | 'bottom_playfield' | 'below_map',
  layout: HudLayoutSpec = HUD_LAYOUT,
): {
  readonly panel: PixelRect;
  readonly nextButton: PixelRect;
  readonly skipButton: PixelRect;
} {
  const W = layout.viewport.w;
  if (placement === 'below_map') {
    const pw = Math.min(W - 48, 592);
    const mapBottom = getSectorMapModalRects(layout).panel.y + getSectorMapModalRects(layout).panel.h;
    const panel: PixelRect = { x: Math.floor((W - pw) / 2), y: Math.min(layout.viewport.h - 25, mapBottom + 3), w: pw, h: 22 };
    return {
      panel,
      skipButton: { x: panel.x + panel.w - 78, y: panel.y + 5, w: 72, h: 12 },
      nextButton: { x: panel.x + panel.w - 118, y: panel.y + 5, w: 36, h: 12 },
    };
  }
  const pw = layout.viewport.w >= 768 ? 356 : 318;
  const px = layout.combatField.x + 4;
  const panel: PixelRect =
    placement === 'bottom_playfield'
      ? { x: px, y: layout.bottomBar.y - 39, w: pw, h: 35 }
      : { x: px, y: layout.combatField.y + 13, w: pw, h: 35 };
  return {
    panel,
    skipButton: { x: panel.x + panel.w - 76, y: panel.y + 3, w: 72, h: 10 },
    nextButton: { x: panel.x + panel.w - 115, y: panel.y + 3, w: 36, h: 10 },
  };
}

export function getHelpModalLayout(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly autoPauseToggleButton: PixelRect;
  readonly tutorialToggleButton: PixelRect;
} {
  const pw = layout.viewport.w >= 768 ? 620 : 576;
  const ph = layout.viewport.h >= 432 ? 316 : 298;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor((layout.viewport.h - ph) / 2),
    w: pw,
    h: ph,
  };
  return {
    panel,
    closeButton: { x: panel.x + panel.w - 76, y: panel.y + 7, w: 68, h: 14 },
    autoPauseToggleButton: { x: panel.x + 14, y: panel.y + panel.h - 28, w: 196, h: 18 },
    tutorialToggleButton: { x: panel.x + 216, y: panel.y + panel.h - 28, w: 170, h: 18 },
  };
}

export interface SettingsModalLayout {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly viewportWideButton: PixelRect;
  readonly viewportClassicButton: PixelRect;
  readonly scaleFitButton: PixelRect;
  readonly scaleIntegerButton: PixelRect;
  readonly fullscreenButton: PixelRect;
  readonly fpsCapButtons: readonly { readonly cap: FpsCapOption; readonly label: string; readonly rect: PixelRect }[];
  readonly perfBadgeOffButton: PixelRect;
  readonly perfBadgeOnButton: PixelRect;
  readonly masterMuteButton: PixelRect;
  readonly musicMuteButton: PixelRect;
  readonly musicDownButton: PixelRect;
  readonly musicPipButtons: readonly { readonly level: AudioLevel; readonly rect: PixelRect }[];
  readonly musicUpButton: PixelRect;
  readonly sfxMuteButton: PixelRect;
  readonly sfxDownButton: PixelRect;
  readonly sfxPipButtons: readonly { readonly level: AudioLevel; readonly rect: PixelRect }[];
  readonly sfxUpButton: PixelRect;
  readonly autoPauseButton: PixelRect;
  readonly rowYs: {
    readonly videoHeading: number;
    readonly viewport: number;
    readonly scaling: number;
    readonly fullscreen: number;
    readonly fpsCap: number;
    readonly perfBadge: number;
    readonly audioHeading: number;
    readonly master: number;
    readonly music: number;
    readonly sfx: number;
    readonly autoPause: number;
  };
  readonly controlX: number;
}

export function getSettingsModalLayout(layout: HudLayoutSpec = HUD_LAYOUT): SettingsModalLayout {
  const isWide = layout.viewport.w >= 768;
  const pw = isWide ? 568 : 536;
  const ph = isWide ? 298 : 284;
  const px = Math.floor((layout.viewport.w - pw) / 2);
  const py = Math.floor((layout.viewport.h - ph) / 2);
  const controlX = px + (isWide ? 186 : 172);
  const rowStep = isWide ? 24 : 23;
  const rowH = 18;

  const videoHeading = py + 28;
  const yViewport = videoHeading + 11;
  const yScaling = yViewport + rowStep;
  const yFullscreen = yScaling + rowStep;
  const yFps = yFullscreen + rowStep;
  const yBadge = yFps + rowStep;

  const audioHeading = yBadge + rowStep + 5;
  const yMaster = audioHeading + 11;
  const yMusic = yMaster + rowStep;
  const ySfx = yMusic + rowStep;
  const yAutoPause = ySfx + rowStep;

  const fpsCapButtons = SIM_CLOCK.allowedFpsCaps.map((cap, idx) => {
    const isUncapped = cap === 'uncapped';
    const w = isUncapped ? 84 : 46;
    const x = controlX + idx * 52;
    return {
      cap,
      label: isUncapped ? 'UNCAPPED' : String(cap),
      rect: { x, y: yFps, w, h: rowH },
    };
  });

  const makeAudioPips = (y: number) =>
    ([1, 2, 3, 4, 5] as const).map((level, i) => ({
      level,
      rect: { x: controlX + 94 + i * 24, y, w: 20, h: rowH },
    }));

  return {
    panel: { x: px, y: py, w: pw, h: ph },
    closeButton: { x: px + pw - 78, y: py + 6, w: 70, h: 14 },
    viewportWideButton: { x: controlX, y: yViewport, w: 176, h: rowH },
    viewportClassicButton: { x: controlX + 182, y: yViewport, w: 156, h: rowH },
    scaleFitButton: { x: controlX, y: yScaling, w: 162, h: rowH },
    scaleIntegerButton: { x: controlX + 168, y: yScaling, w: 170, h: rowH },
    fullscreenButton: { x: controlX, y: yFullscreen, w: 196, h: rowH },
    fpsCapButtons,
    perfBadgeOffButton: { x: controlX, y: yBadge, w: 116, h: rowH },
    perfBadgeOnButton: { x: controlX + 122, y: yBadge, w: 142, h: rowH },
    masterMuteButton: { x: controlX, y: yMaster, w: 162, h: rowH },
    musicMuteButton: { x: controlX, y: yMusic, w: 60, h: rowH },
    musicDownButton: { x: controlX + 66, y: yMusic, w: 22, h: rowH },
    musicPipButtons: makeAudioPips(yMusic),
    musicUpButton: { x: controlX + 218, y: yMusic, w: 22, h: rowH },
    sfxMuteButton: { x: controlX, y: ySfx, w: 60, h: rowH },
    sfxDownButton: { x: controlX + 66, y: ySfx, w: 22, h: rowH },
    sfxPipButtons: makeAudioPips(ySfx),
    sfxUpButton: { x: controlX + 218, y: ySfx, w: 22, h: rowH },
    autoPauseButton: { x: controlX, y: yAutoPause, w: 162, h: rowH },
    rowYs: {
      videoHeading,
      viewport: yViewport,
      scaling: yScaling,
      fullscreen: yFullscreen,
      fpsCap: yFps,
      perfBadge: yBadge,
      audioHeading,
      master: yMaster,
      music: yMusic,
      sfx: ySfx,
      autoPause: yAutoPause,
    },
    controlX,
  };
}

export type ShipUpgradeTabId = 'systems' | 'gear' | 'crew';

export function getShipUpgradeModalLayout(
  state: SimState,
  layout: HudLayoutSpec = HUD_LAYOUT,
): {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly tabs: readonly { readonly id: ShipUpgradeTabId; readonly label: string; readonly rect: PixelRect }[];
  readonly reactorButton: PixelRect;
  readonly systemButtons: readonly { readonly systemId: SystemId; readonly isSubsystem: boolean; readonly rect: PixelRect }[];
  readonly cargoWeaponButtons: readonly { readonly cargoIndex: number; readonly rect: PixelRect }[];
  readonly cargoDroneButtons: readonly { readonly cargoIndex: number; readonly rect: PixelRect }[];
} {
  const pw = 556;
  const ph = 250;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor((layout.combatField.y + layout.combatField.h / 2) - ph / 2),
    w: pw,
    h: ph,
  };
  const closeButton: PixelRect = { x: panel.x + panel.w - 70, y: panel.y + 6, w: 62, h: 15 };
  const tabs: readonly { readonly id: ShipUpgradeTabId; readonly label: string; readonly rect: PixelRect }[] = [
    { id: 'systems', label: 'SYSTEMS', rect: { x: panel.x + 12, y: panel.y + 26, w: 88, h: 15 } },
    { id: 'gear', label: 'GEAR & CARGO', rect: { x: panel.x + 104, y: panel.y + 26, w: 102, h: 15 } },
    { id: 'crew', label: 'CREW ROSTER', rect: { x: panel.x + 210, y: panel.y + 26, w: 96, h: 15 } },
  ];
  const reactorButton: PixelRect = { x: panel.x + panel.w - 122, y: panel.y + 49, w: 110, h: 19 };

  const activeSystems = state.player.systems.filter((s) => !SYSTEM_PARITY_TABLE[s.id].isSubsystem);
  const subSystems = state.player.systems.filter((s) => SYSTEM_PARITY_TABLE[s.id].isSubsystem);
  const systemButtons: { readonly systemId: SystemId; readonly isSubsystem: boolean; readonly rect: PixelRect }[] = [];

  const twoColActive = activeSystems.length > 6;
  activeSystems.forEach((sys, i) => {
    const col = twoColActive ? i % 2 : 0;
    const row = twoColActive ? Math.floor(i / 2) : i;
    const cardW = twoColActive ? 174 : 344;
    const cardH = 22;
    systemButtons.push({
      systemId: sys.id,
      isSubsystem: false,
      rect: { x: panel.x + 12 + col * (cardW + 6), y: panel.y + 84 + row * (cardH + 3), w: cardW, h: cardH },
    });
  });

  subSystems.forEach((sys, i) => {
    systemButtons.push({
      systemId: sys.id,
      isSubsystem: true,
      rect: { x: panel.x + 372, y: panel.y + 84 + i * 28, w: 172, h: 24 },
    });
  });

  const cargoWeaponButtons = state.cargoWeaponIds.slice(0, 4).map((_, cargoIndex) => ({
    cargoIndex,
    rect: { x: panel.x + 196, y: panel.y + 162 + cargoIndex * 20, w: 72, h: 15 },
  }));

  const cargoDroneButtons = state.cargoDroneIds.slice(0, 3).map((_, cargoIndex) => ({
    cargoIndex,
    rect: { x: panel.x + 470, y: panel.y + 132 + cargoIndex * 18, w: 70, h: 14 },
  }));

  return {
    panel,
    closeButton,
    tabs,
    reactorButton,
    systemButtons,
    cargoWeaponButtons,
    cargoDroneButtons,
  };
}

export function getCrewStationButtonRects(
  layout: HudLayoutSpec = HUD_LAYOUT,
): { readonly save: PixelRect; readonly recall: PixelRect } {
  const sc = layout.crewStationControls;
  const btnW = Math.floor((sc.w - 2) / 2);
  return {
    save: { x: sc.x, y: sc.y, w: btnW, h: sc.h - 2 },
    recall: { x: sc.x + btnW + 2, y: sc.y, w: sc.w - btnW - 2, h: sc.h - 2 },
  };
}

export interface CrewCardRectEntry {
  readonly crewId: string;
  readonly aboardShip: ShipSide;
  readonly rect: PixelRect;
  readonly abilityRect?: PixelRect;
}

export function getAllOwnedPlayerCrew(state: SimState): readonly CrewEntityState[] {
  const own = state.player.crew.filter((c) => c.owner === 'player' && c.hp > 0);
  const boarding = state.enemy ? state.enemy.crew.filter((c) => c.owner === 'player' && c.hp > 0) : [];
  return [...own, ...boarding];
}

export function getCrewCardRects(
  state: SimState,
  layout: HudLayoutSpec = HUD_LAYOUT,
): readonly CrewCardRectEntry[] {
  const m = layout.crewSlotMetrics;
  const roster = getAllOwnedPlayerCrew(state).slice(0, m.maxVisible);
  const compact = roster.length >= 7 && layout.crewRail.h < 300;
  const cardH = compact ? 25 : m.h;
  return roster.map((c, idx) => {
    const rect: PixelRect = { x: m.x, y: m.startY + idx * (cardH + m.gapY), w: m.w, h: cardH };
    if (SPECIES_SPECS[c.species].hasStasisSealAbility) {
      return {
        crewId: c.id,
        aboardShip: c.aboardShip,
        rect,
        abilityRect: { x: rect.x + rect.w - 21, y: rect.y + 3, w: 18, h: 8 },
      };
    }
    return { crewId: c.id, aboardShip: c.aboardShip, rect };
  });
}

export function getPrismLockdownBannerRect(
  state: SimState,
  layout: HudLayoutSpec = HUD_LAYOUT,
): PixelRect | null {
  const hasPrism = getAllOwnedPlayerCrew(state).some((c) => SPECIES_SPECS[c.species].hasStasisSealAbility);
  if (!hasPrism) return null;
  const pane = state.isBossEncounter ? layout.combatModes.boss.playerPane : layout.combatModes.standard.playerPane;
  return { x: pane.x + pane.w - 82, y: pane.y + 2, w: 78, h: 14 };
}

const ACTIVE_SYSTEM_DISPLAY_ORDER: readonly SystemId[] = [
  'shields',
  'engines',
  'weapons',
  'oxygen',
  'medbay',
  'clone_bay',
  'cloaking',
  'drones',
  'teleporter',
  'hacking',
  'mind_control',
];

export interface ActiveSystemColumnRect {
  readonly systemId: SystemId;
  readonly rect: PixelRect;
  readonly actionRect?: PixelRect;
  readonly secondaryActionRect?: PixelRect;
}

export function getActiveSystemColumnRects(
  player: ShipRenderSnapshot,
  layout: HudLayoutSpec = HUD_LAYOUT,
): readonly ActiveSystemColumnRect[] {
  const panel = layout.bottomSections.systemsPanel;
  const installed = ACTIVE_SYSTEM_DISPLAY_ORDER.filter((id) =>
    player.systems.some((s) => s.id === id && !SYSTEM_PARITY_TABLE[id].isSubsystem),
  );
  const n = installed.length;
  const innerW = panel.w - 10;
  const gap = n <= 5 ? 6 : n === 6 ? 4 : n === 7 ? 3 : 2;
  const colW = n <= 5 ? 36 : Math.max(18, Math.floor((innerW - (n - 1) * gap) / Math.max(1, n)));
  const totalW = n * colW + Math.max(0, n - 1) * gap;
  const startX = panel.x + Math.floor((panel.w - totalW) / 2);

  const chipW = n >= 9 ? 32 : n >= 7 ? 34 : 38;
  let lastChipRight = panel.x - 2;
  const maxChipRight = panel.x + panel.w + 140;

  return installed.map((systemId, idx) => {
    const x = startX + idx * (colW + gap);
    const rect: PixelRect = { x, y: panel.y + 4, w: colW, h: panel.h - 8 };
    const needsChip =
      systemId === 'cloaking' ||
      systemId === 'teleporter' ||
      systemId === 'hacking' ||
      systemId === 'mind_control';
    if (!needsChip) {
      return { systemId, rect };
    }
    const desiredX = x + Math.floor((colW - chipW) / 2);
    const chipX = Math.min(maxChipRight - chipW, Math.max(lastChipRight + 2, desiredX));
    lastChipRight = chipX + chipW;
    const actionRect: PixelRect = { x: chipX, y: panel.y - 17, w: chipW, h: 14 };
    if (systemId === 'teleporter') {
      return {
        systemId,
        rect,
        actionRect,
        secondaryActionRect: { x: chipX, y: panel.y - 34, w: chipW, h: 14 },
      };
    }
    return { systemId, rect, actionRect };
  });
}

export function getWeaponTrayRects(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly slots: readonly PixelRect[];
  readonly autoButton: PixelRect;
  readonly syncButton: PixelRect;
} {
  const tray = layout.bottomSections.weaponTray;
  const btnW = tray.w >= 230 ? 30 : 22;
  const slotGap = 2;
  const slotAreaW = tray.w - btnW - 10;
  const slotW = Math.floor((slotAreaW - (layout.weaponSlotCount - 1) * slotGap) / layout.weaponSlotCount);
  const slotH = tray.h - 10;
  const slots: PixelRect[] = [];
  for (let i = 0; i < layout.weaponSlotCount; i += 1) {
    slots.push({ x: tray.x + 4 + i * (slotW + slotGap), y: tray.y + 4, w: slotW, h: slotH });
  }
  const rx = tray.x + tray.w - btnW - 4;
  const halfBtnH = Math.floor((slotH - 3) / 2);
  return {
    slots,
    autoButton: { x: rx, y: tray.y + 4, w: btnW, h: halfBtnH },
    syncButton: { x: rx, y: tray.y + 4 + halfBtnH + 3, w: btnW, h: slotH - halfBtnH - 3 },
  };
}

export function getDroneTrayRects(layout: HudLayoutSpec = HUD_LAYOUT): readonly PixelRect[] {
  const tray = layout.bottomSections.droneTray;
  const slotGap = 3;
  const slotW = Math.floor((tray.w - 8 - (layout.droneSlotCount - 1) * slotGap) / layout.droneSlotCount);
  const slotH = tray.h - 10;
  const slots: PixelRect[] = [];
  for (let i = 0; i < layout.droneSlotCount; i += 1) {
    slots.push({ x: tray.x + 4 + i * (slotW + slotGap), y: tray.y + 4, w: slotW, h: slotH });
  }
  return slots;
}

export function getAirlockControlRects(
  layout: HudLayoutSpec = HUD_LAYOUT,
): { readonly openAll: PixelRect; readonly closeAll: PixelRect } {
  const sub = layout.bottomSections.subsystemsPanel;
  const btnW = Math.floor((sub.w - 10) / 2);
  return {
    openAll: { x: sub.x + 4, y: sub.y + 4, w: btnW, h: 14 },
    closeAll: { x: sub.x + 6 + btnW, y: sub.y + 4, w: sub.w - 10 - btnW, h: 14 },
  };
}

export function getBatteryButtonRect(
  player: ShipRenderSnapshot,
  layout: HudLayoutSpec = HUD_LAYOUT,
): PixelRect | null {
  if (!player.systems.some((s) => s.id === 'backup_battery')) return null;
  const sub = layout.bottomSections.subsystemsPanel;
  return { x: sub.x + 2, y: sub.y - 17, w: sub.w - 4, h: 14 };
}

export function getDoorHitRect(
  ship: ShipRenderSnapshot,
  doorId: number,
  shift: Point2 = ZERO_SHIFT,
): PixelRect | null {
  const bp = getHullBlueprint(ship.blueprintId);
  const door = bp.doors.find((d) => d.id === doorId);
  if (!door) return null;
  const anchor = getDoorAnchorPx(ship.originX + shift.x, ship.originY + shift.y, door);
  if (door.orientation === 'vertical') {
    return { x: anchor.x - 5, y: anchor.y - 9, w: 10, h: 18 };
  }
  return { x: anchor.x - 9, y: anchor.y - 5, w: 18, h: 10 };
}

export function hitTestDoor(
  ship: ShipRenderSnapshot,
  px: number,
  py: number,
  shift: Point2 = ZERO_SHIFT,
): number | null {
  const bp = getHullBlueprint(ship.blueprintId);
  for (const door of bp.doors) {
    const r = getDoorHitRect(ship, door.id, shift);
    if (r && pointInRect(px, py, r)) return door.id;
  }
  return null;
}

export function hitTestRoom(
  ship: ShipRenderSnapshot,
  px: number,
  py: number,
  shift: Point2 = ZERO_SHIFT,
): number | null {
  const bp = getHullBlueprint(ship.blueprintId);
  for (const room of bp.rooms) {
    const r = getRoomRectPx(ship.originX + shift.x, ship.originY + shift.y, room);
    if (pointInRect(px, py, r)) return room.id;
  }
  return null;
}

export function hitTestPlayerCrewOnDeck(
  ship: ShipRenderSnapshot,
  px: number,
  py: number,
  shift: Point2 = ZERO_SHIFT,
): string | null {
  for (let i = ship.crew.length - 1; i >= 0; i -= 1) {
    const c = ship.crew[i]!;
    if (c.owner !== 'player' || c.hp <= 0) continue;
    const rect: PixelRect = {
      x: Math.round(c.pos.x + shift.x) - 10,
      y: Math.round(c.pos.y + shift.y) - 22,
      w: DISPLAY_CONTRACT.crewSlotPx.width,
      h: DISPLAY_CONTRACT.crewSlotPx.height,
    };
    if (pointInRect(px, py, rect)) return c.id;
  }
  return null;
}

export function hitTestMindControlTarget(
  state: SimState,
  px: number,
  py: number,
  layout: HudLayoutSpec = HUD_LAYOUT,
): string | null {
  const shifts = computeViewportShipShifts(layout, state.isBossEncounter);
  const ships: readonly (readonly [ShipRenderSnapshot | null, Point2])[] = [
    [state.player, shifts.player],
    [state.enemy, shifts.enemy],
  ];
  for (const [ship, shift] of ships) {
    if (!ship) continue;
    for (const c of ship.crew) {
      if (c.hp <= 0) continue;
      const isCounterTarget = c.owner === 'player' && c.mindControlledSec > 0;
      const isHostileTarget = c.owner === 'enemy' && c.mindControlledSec <= 0;
      if (!isCounterTarget && !isHostileTarget) continue;
      if (ship.side === 'enemy') {
        const rm = ship.rooms.find((r) => r.id === c.roomId);
        if (rm && !rm.crewVisibleToPlayer) continue;
      }
      const rect: PixelRect = {
        x: Math.round(c.pos.x + shift.x) - 11,
        y: Math.round(c.pos.y + shift.y) - 23,
        w: 22,
        h: 26,
      };
      if (pointInRect(px, py, rect)) return c.id;
    }
  }
  for (const [ship, shift] of ships) {
    if (!ship) continue;
    const roomId = hitTestRoom(ship, px, py, shift);
    if (roomId === null) continue;
    if (ship.side === 'enemy') {
      const rm = ship.rooms.find((r) => r.id === roomId);
      if (rm && !rm.crewVisibleToPlayer) continue;
    }
    const candidate =
      ship.crew.find((c) => c.hp > 0 && c.roomId === roomId && c.owner === 'player' && c.mindControlledSec > 0) ??
      ship.crew.find((c) => c.hp > 0 && c.roomId === roomId && c.owner === 'enemy' && c.mindControlledSec <= 0);
    if (candidate) return candidate.id;
  }
  return null;
}

export function getVictoryModalRects(layout: HudLayoutSpec = HUD_LAYOUT): { readonly panel: PixelRect; readonly claimButton: PixelRect } {
  const pw = 296;
  const ph = 154;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor(layout.combatField.y + (layout.combatField.h - ph) / 2),
    w: pw,
    h: ph,
  };
  const claimButton: PixelRect = { x: panel.x + 32, y: panel.y + panel.h - 30, w: panel.w - 64, h: 20 };
  return { panel, claimButton };
}

export function getDefeatModalRects(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly panel: PixelRect;
  readonly restartButton: PixelRect;
  readonly hangarButton: PixelRect;
} {
  const pw = 292;
  const ph = 130;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor(layout.combatField.y + (layout.combatField.h - ph) / 2),
    w: pw,
    h: ph,
  };
  const restartButton: PixelRect = { x: panel.x + 16, y: panel.y + panel.h - 32, w: 122, h: 20 };
  const hangarButton: PixelRect = { x: panel.x + panel.w - 138, y: panel.y + panel.h - 32, w: 122, h: 20 };
  return { panel, restartButton, hangarButton };
}

export function getRunVictoryLayout(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly panel: PixelRect;
  readonly statsBox: PixelRect;
  readonly crewBox: PixelRect;
  readonly playAgainButton: PixelRect;
  readonly hangarButton: PixelRect;
} {
  const pw = 488;
  const ph = 242;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor(layout.topBar.h + (layout.viewport.h - layout.topBar.h - ph) / 2),
    w: pw,
    h: ph,
  };
  const statsBox: PixelRect = { x: panel.x + 14, y: panel.y + 52, w: 224, h: 146 };
  const crewBox: PixelRect = { x: panel.x + 248, y: panel.y + 52, w: 226, h: 146 };
  const playAgainButton: PixelRect = { x: panel.x + 92, y: panel.y + panel.h - 32, w: 144, h: 22 };
  const hangarButton: PixelRect = { x: panel.x + 252, y: panel.y + panel.h - 32, w: 144, h: 22 };
  return { panel, statsBox, crewBox, playAgainButton, hangarButton };
}

export function getEventModalLayout(
  choiceCount: number,
  layout: HudLayoutSpec = HUD_LAYOUT,
): {
  readonly panel: PixelRect;
  readonly choiceRects: readonly PixelRect[];
  readonly continueButton: PixelRect;
} {
  const pw = layout.viewport.w >= 768 ? 520 : 480;
  const ph = 234;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor(layout.combatField.y + (layout.combatField.h - ph) / 2),
    w: pw,
    h: ph,
  };
  const choiceRects: PixelRect[] = [];
  const count = Math.min(6, Math.max(0, choiceCount));
  for (let i = 0; i < count; i += 1) {
    choiceRects.push({
      x: panel.x + 14,
      y: panel.y + 80 + i * 24,
      w: panel.w - 28,
      h: 20,
    });
  }
  const continueButton: PixelRect = {
    x: panel.x + Math.floor((panel.w - 200) / 2),
    y: panel.y + panel.h - 34,
    w: 200,
    h: 22,
  };
  return { panel, choiceRects, continueButton };
}

export function getSurrenderModalLayout(
  isSlaver: boolean,
  layout: HudLayoutSpec = HUD_LAYOUT,
): {
  readonly panel: PixelRect;
  readonly acceptButton: PixelRect;
  readonly ransomButton: PixelRect | null;
  readonly refuseButton: PixelRect;
} {
  const pw = 424;
  const ph = 200;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor(layout.combatField.y + (layout.combatField.h - ph) / 2),
    w: pw,
    h: ph,
  };
  if (isSlaver) {
    return {
      panel,
      acceptButton: { x: panel.x + 18, y: panel.y + 108, w: panel.w - 36, h: 22 },
      ransomButton: { x: panel.x + 18, y: panel.y + 136, w: panel.w - 36, h: 22 },
      refuseButton: { x: panel.x + 18, y: panel.y + 164, w: panel.w - 36, h: 22 },
    };
  }
  return {
    panel,
    acceptButton: { x: panel.x + 18, y: panel.y + 126, w: panel.w - 36, h: 24 },
    ransomButton: null,
    refuseButton: { x: panel.x + 18, y: panel.y + 158, w: panel.w - 36, h: 24 },
  };
}

export function getSectorTreeModalLayout(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly panel: PixelRect;
  readonly backButton: PixelRect;
} {
  const off = computeViewportShipShifts(layout, false).mapOffset;
  const panel: PixelRect = { x: 40 + off.x, y: 40 + off.y, w: 560, h: 276 };
  const backButton: PixelRect = { x: panel.x + panel.w - 58, y: panel.y + 6, w: 50, h: 14 };
  return { panel, backButton };
}

export function hitTestSectorTreeNode(
  state: SimState,
  px: number,
  py: number,
  layout: HudLayoutSpec = HUD_LAYOUT,
): string | null {
  const off = computeViewportShipShifts(layout, false).mapOffset;
  let bestId: string | null = null;
  let bestDist = 15;
  for (const node of state.sectorTree.nodes) {
    const d = Math.hypot(px - (node.x + off.x), py - (node.y + off.y));
    if (d <= bestDist) {
      bestDist = d;
      bestId = node.id;
    }
  }
  return bestId;
}

export function getSectorMapModalRects(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly distressButton: PixelRect;
  readonly nextSectorButton: PixelRect;
} {
  const off = computeViewportShipShifts(layout, false).mapOffset;
  const panel: PixelRect = { x: 40 + off.x, y: 40 + off.y, w: 560, h: 276 };
  const closeButton: PixelRect = { x: panel.x + panel.w - 58, y: panel.y + 6, w: 50, h: 14 };
  const distressButton: PixelRect = { x: panel.x + panel.w - 154, y: panel.y + 6, w: 90, h: 14 };
  const nextSectorButton: PixelRect = { x: panel.x + panel.w - 154, y: panel.y + 6, w: 90, h: 14 };
  return { panel, closeButton, distressButton, nextSectorButton };
}

export function hitTestSectorBeacon(
  state: SimState,
  px: number,
  py: number,
  layout: HudLayoutSpec = HUD_LAYOUT,
): string | null {
  const off = computeViewportShipShifts(layout, false).mapOffset;
  let bestId: string | null = null;
  let bestDist = 14;
  for (const node of state.sectorMap.nodes) {
    const d = Math.hypot(px - (node.x + off.x), py - (node.y + off.y));
    if (d <= bestDist) {
      bestDist = d;
      bestId = node.id;
    }
  }
  return bestId;
}

export interface StoreButtonEntry {
  readonly item: StorePurchaseKind;
  readonly rect: PixelRect;
}

export function getStoreModalLayout(
  state: SimState,
  layout: HudLayoutSpec = HUD_LAYOUT,
): {
  readonly panel: PixelRect;
  readonly leaveButton: PixelRect;
  readonly pageTabs: readonly { readonly page: 0 | 1; readonly label: string; readonly rect: PixelRect }[];
  readonly supplies: readonly StoreButtonEntry[];
  readonly weapons: readonly StoreButtonEntry[];
  readonly systems: readonly StoreButtonEntry[];
  readonly drones: readonly StoreButtonEntry[];
  readonly augments: readonly StoreButtonEntry[];
  readonly crew: readonly StoreButtonEntry[];
  readonly upgrades: readonly StoreButtonEntry[];
} {
  const pw = 544;
  const ph = 248;
  const panel: PixelRect = {
    x: Math.floor((layout.viewport.w - pw) / 2),
    y: Math.floor(layout.combatField.y + (layout.combatField.h - ph) / 2),
    w: pw,
    h: ph,
  };
  const leaveButton: PixelRect = { x: panel.x + panel.w - 92, y: panel.y + 7, w: 84, h: 15 };
  const pageTabs: readonly { readonly page: 0 | 1; readonly label: string; readonly rect: PixelRect }[] = [
    { page: 0, label: 'P1: GEAR & REFIT', rect: { x: panel.x + 236, y: panel.y + 7, w: 100, h: 15 } },
    { page: 1, label: 'P2: DRN / AUG / CREW', rect: { x: panel.x + 340, y: panel.y + 7, w: 108, h: 15 } },
  ];

  const supplies: StoreButtonEntry[] = [
    { item: { kind: 'repair_one' }, rect: { x: panel.x + 14, y: panel.y + 52, w: 150, h: 22 } },
    { item: { kind: 'repair_all' }, rect: { x: panel.x + 14, y: panel.y + 80, w: 150, h: 22 } },
    { item: { kind: 'fuel' }, rect: { x: panel.x + 14, y: panel.y + 112, w: 150, h: 22 } },
    { item: { kind: 'ordnance' }, rect: { x: panel.x + 14, y: panel.y + 140, w: 150, h: 22 } },
    { item: { kind: 'drone_part' }, rect: { x: panel.x + 14, y: panel.y + 168, w: 150, h: 22 } },
  ];

  const weaponCount = state.store?.weapons.length ?? 0;
  const weapons: StoreButtonEntry[] = [];
  for (let i = 0; i < weaponCount; i += 1) {
    weapons.push({
      item: { kind: 'weapon', index: i },
      rect: { x: panel.x + 186, y: panel.y + 49 + i * 39, w: 168, h: 35 },
    });
  }

  const systems: StoreButtonEntry[] = (state.store?.systems ?? []).slice(0, 2).map((_, i) => ({
    item: { kind: 'system', index: i },
    rect: { x: panel.x + 186, y: panel.y + 170 + i * 35, w: 168, h: 31 },
  }));

  const drones: StoreButtonEntry[] = (state.store?.drones ?? []).map((_, i) => ({
    item: { kind: 'drone', index: i },
    rect: { x: panel.x + 14, y: panel.y + 54 + i * 48, w: 162, h: 40 },
  }));

  const augments: StoreButtonEntry[] = (state.store?.augments ?? []).map((_, i) => ({
    item: { kind: 'augment', index: i },
    rect: { x: panel.x + 191, y: panel.y + 54 + i * 48, w: 162, h: 40 },
  }));

  const crew: StoreButtonEntry[] = (state.store?.crew ?? []).map((_, i) => ({
    item: { kind: 'crew', index: i },
    rect: { x: panel.x + 368, y: panel.y + 54 + i * 48, w: 162, h: 40 },
  }));

  const upgradeTargets: readonly SystemId[] = ['shields', 'engines', 'weapons', 'oxygen', 'sensors'];
  const upgrades: StoreButtonEntry[] = [
    { item: { kind: 'upgrade_reactor' }, rect: { x: panel.x + 376, y: panel.y + 52, w: 152, h: 22 } },
    ...upgradeTargets.map((systemId, i) => ({
      item: { kind: 'upgrade_system' as const, systemId },
      rect: { x: panel.x + 376, y: panel.y + 82 + i * 26, w: 152, h: 20 },
    })),
  ];

  return { panel, leaveButton, pageTabs, supplies, weapons, systems, drones, augments, crew, upgrades };
}

export type PlaytestDrawerButtonId =
  | 'open_hangar'
  | 'fps_cap'
  | 'boss_sec8_map'
  | 'boss_phase_1'
  | 'boss_phase_2'
  | 'boss_p2_surge'
  | 'boss_phase_3'
  | 'boss_p3_surge'
  | 'boss_kill_crew'
  | 'boss_victory'
  | 'grant_all_systems'
  | 'drone_test'
  | 'cloak_test'
  | 'hack_test'
  | 'teleporter_test'
  | 'mind_control_test'
  | 'lockdown_test'
  | 'battery_test'
  | 'hazard_asteroids'
  | 'hazard_solar_flare'
  | 'hazard_pulsar'
  | 'hazard_ion_storm'
  | 'hazard_asb'
  | 'hazard_clear'
  | 'open_blue_event'
  | 'grant_scanner'
  | 'trigger_surrender'
  | 'advance_sector'
  | 'open_sector_tree'
  | 'god_mode'
  | 'max_ship'
  | 'grant_scrap'
  | 'instant_charge'
  | 'spawn_boarder'
  | 'ignite_fire'
  | 'hull_breach'
  | 'next_battle'
  | 'open_store'
  | 'hit_planes'
  | 'audio_music'
  | 'audio_sfx'
  | 'audio_scene'
  | 'audio_mood'
  | 'audio_next_sfx'
  | 'audio_hazard'
  | 'close'
  | `ship:${string}`
  | `species:${SpeciesId}`;

export function getPlaytestDrawerLayout(layout: HudLayoutSpec = HUD_LAYOUT): {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly fpsCapButton: PixelRect;
  readonly hangarButton: PixelRect;
  readonly shipButtons: readonly { readonly id: `ship:${string}`; readonly shipId: string; readonly label: string; readonly rect: PixelRect }[];
  readonly speciesButtons: readonly { readonly id: `species:${SpeciesId}`; readonly species: SpeciesId; readonly label: string; readonly rect: PixelRect }[];
  readonly bossButtons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
  readonly hazardButtons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
  readonly eventButtons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
  readonly tacticalButtons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
  readonly sandboxButtons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
  readonly audioButtons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
  readonly buttons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
} {
  const panel: PixelRect = { x: layout.viewport.w - 286, y: 40, w: 282, h: 256 };
  const closeButton: PixelRect = { x: panel.x + panel.w - 18, y: panel.y + 3, w: 13, h: 10 };
  const fpsCapButton: PixelRect = { x: panel.x + panel.w - 118, y: panel.y + 16, w: 51, h: 10 };
  const hangarButton: PixelRect = { x: panel.x + panel.w - 64, y: panel.y + 16, w: 56, h: 10 };

  const shipW = 36;
  const shipGap = 2;
  const shipButtons = PLAYER_HULL_POOL.map((bp, i) => ({
    id: `ship:${bp.id}` as const,
    shipId: bp.id,
    label: getPlayerHullMeta(bp.id).shortLabel,
    rect: { x: panel.x + 8 + i * (shipW + shipGap), y: panel.y + 34, w: shipW, h: 10 },
  }));

  const spW = 64;
  const spGap = 3;
  const speciesButtons = SPECIES_IDS.map((species, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    return {
      id: `species:${species}` as const,
      species,
      label: SPECIES_SPECS[species].displayName.toUpperCase(),
      rect: { x: panel.x + 8 + col * (spW + spGap), y: panel.y + 52 + row * 11, w: spW, h: 10 },
    };
  });

  const bossSpecs: readonly { readonly id: PlaytestDrawerButtonId; readonly label: string }[] = [
    { id: 'boss_sec8_map', label: 'SEC 8 MAP' },
    { id: 'boss_phase_1', label: 'BOSS P1' },
    { id: 'boss_phase_2', label: 'BOSS P2' },
    { id: 'boss_p2_surge', label: 'P2+SURGE' },
    { id: 'boss_phase_3', label: 'BOSS P3' },
    { id: 'boss_p3_surge', label: 'P3+SURGE' },
    { id: 'boss_kill_crew', label: '0 BOSS CRW' },
    { id: 'boss_victory', label: 'VICTORY' },
  ];
  const bossButtons = bossSpecs.map((s, i) => ({
    id: s.id,
    label: s.label,
    rect: {
      x: panel.x + 8 + (i % 4) * (spW + spGap),
      y: panel.y + 82 + Math.floor(i / 4) * 11,
      w: spW,
      h: 10,
    },
  }));

  const hzSpecs: readonly { readonly id: PlaytestDrawerButtonId; readonly label: string }[] = [
    { id: 'hazard_asteroids', label: 'ASTRD' },
    { id: 'hazard_solar_flare', label: 'FLARE' },
    { id: 'hazard_pulsar', label: 'PULSR' },
    { id: 'hazard_ion_storm', label: 'STORM' },
    { id: 'hazard_asb', label: 'ASB' },
    { id: 'hazard_clear', label: 'CLEAR' },
  ];
  const hzW = 42;
  const hzGap = 2;
  const hazardButtons = hzSpecs.map((s, i) => ({
    id: s.id,
    label: s.label,
    rect: { x: panel.x + 8 + i * (hzW + hzGap), y: panel.y + 112, w: hzW, h: 10 },
  }));

  const evSpecs: readonly { readonly id: PlaytestDrawerButtonId; readonly label: string }[] = [
    { id: 'open_blue_event', label: 'BLUE EV' },
    { id: 'grant_scanner', label: 'SCANNER' },
    { id: 'trigger_surrender', label: 'SURREND' },
    { id: 'open_sector_tree', label: 'SECTREE' },
    { id: 'advance_sector', label: 'SEC +1' },
  ];
  const evW = 51;
  const evGap = 2;
  const eventButtons = evSpecs.map((s, i) => ({
    id: s.id,
    label: s.label,
    rect: { x: panel.x + 8 + i * (evW + evGap), y: panel.y + 123, w: evW, h: 10 },
  }));

  const tacticalSpecs: readonly { readonly id: PlaytestDrawerButtonId; readonly label: string }[] = [
    { id: 'grant_all_systems', label: 'ALL SYS' },
    { id: 'drone_test', label: 'DRONES' },
    { id: 'cloak_test', label: 'CLOAK' },
    { id: 'hack_test', label: 'HACK SHD' },
    { id: 'teleporter_test', label: 'TELEPORT' },
    { id: 'mind_control_test', label: 'MIND CTRL' },
    { id: 'lockdown_test', label: 'LOCKDOWN' },
    { id: 'battery_test', label: 'BATT +4' },
  ];
  const tacticalButtons = tacticalSpecs.map((s, i) => ({
    id: s.id,
    label: s.label,
    rect: {
      x: panel.x + 8 + (i % 4) * (spW + spGap),
      y: panel.y + 142 + Math.floor(i / 4) * 11,
      w: spW,
      h: 10,
    },
  }));

  const halfW = 130;
  const sandboxSpecs: readonly { readonly id: PlaytestDrawerButtonId; readonly label: string }[] = [
    { id: 'god_mode', label: 'GOD MODE' },
    { id: 'max_ship', label: 'MAX REACTOR' },
    { id: 'grant_scrap', label: '+500 SCRAP' },
    { id: 'instant_charge', label: 'INST CHARGE' },
    { id: 'spawn_boarder', label: 'SPAWN BOARDER' },
    { id: 'ignite_fire', label: 'IGNITE FIRE' },
    { id: 'hull_breach', label: 'HULL BREACH' },
    { id: 'hit_planes', label: 'HITPLANES' },
    { id: 'next_battle', label: 'NEXT BATTLE' },
    { id: 'open_store', label: 'OPEN STORE' },
  ];
  const sandboxButtons = sandboxSpecs.map((s, i) => ({
    id: s.id,
    label: s.label,
    rect: {
      x: panel.x + 8 + (i % 2) * (halfW + 6),
      y: panel.y + 172 + Math.floor(i / 2) * 11,
      w: halfW,
      h: 10,
    },
  }));

  const audioSpecs: readonly { readonly id: PlaytestDrawerButtonId; readonly label: string }[] = [
    { id: 'audio_music', label: 'MUSIC' },
    { id: 'audio_sfx', label: 'SFX' },
    { id: 'audio_scene', label: 'SCENE' },
    { id: 'audio_mood', label: 'MOOD' },
    { id: 'audio_next_sfx', label: 'NEXT SFX' },
    { id: 'audio_hazard', label: 'HAZARD' },
  ];
  const audioButtons = audioSpecs.map((s, i) => ({
    id: s.id,
    label: s.label,
    rect: { x: panel.x + 8 + i * (hzW + hzGap), y: panel.y + 234, w: hzW, h: 10 },
  }));

  const buttons: LabeledButtonRect<PlaytestDrawerButtonId>[] = [
    { id: 'fps_cap', label: 'CAP:MAX', rect: fpsCapButton },
    { id: 'open_hangar', label: 'HANGAR', rect: hangarButton },
    ...shipButtons,
    ...speciesButtons,
    ...bossButtons,
    ...hazardButtons,
    ...eventButtons,
    ...tacticalButtons,
    ...sandboxButtons,
    ...audioButtons,
  ];
  return {
    panel,
    closeButton,
    fpsCapButton,
    hangarButton,
    shipButtons,
    speciesButtons,
    bossButtons,
    hazardButtons,
    eventButtons,
    tacticalButtons,
    sandboxButtons,
    audioButtons,
    buttons,
  };
}
