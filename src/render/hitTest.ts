/**
 * IRON VECTOR (`krunked-ftl`) — Shared Native `640x360` HUD & World Hit-Test Rects.
 *
 * Single source of truth consumed by both `atlasRenderer.ts` and `main.ts` so visual
 * button bounds and pointer interaction regions stay pixel-locked.
 */

import {
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  SPECIES_IDS,
  SPECIES_SPECS,
  SYSTEM_PARITY_TABLE,
  type ActiveSimSpeed,
  type CrewEntityState,
  type PixelRect,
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

export function getHangarScreenLayout(): HangarScreenLayout {
  const tabW = 85;
  const tabGap = 4;
  const totalW = PLAYER_HULL_POOL.length * tabW + (PLAYER_HULL_POOL.length - 1) * tabGap;
  const startX = Math.floor((DISPLAY_CONTRACT.logicalWidth - totalW) / 2);
  const shipTabs = PLAYER_HULL_POOL.map((bp, idx) => ({
    shipId: bp.id,
    label: getPlayerHullMeta(bp.id).shortLabel,
    rect: { x: startX + idx * (tabW + tabGap), y: 34, w: tabW, h: 24 },
  }));
  return {
    headerBar: { x: 0, y: 0, w: 640, h: 28 },
    shipTabs,
    previewPane: { x: 10, y: 64, w: 374, h: 238 },
    infoPane: { x: 390, y: 64, w: 240, h: 238 },
    footerBar: { x: 10, y: 308, w: 620, h: 44 },
    prevButton: { x: 18, y: 318, w: 86, h: 22 },
    nextButton: { x: 110, y: 318, w: 86, h: 22 },
    fpsButton: { x: 368, y: 318, w: 92, h: 22 },
    launchButton: { x: 468, y: 315, w: 152, h: 26 },
  };
}

export function getFpsCapChipRect(): PixelRect {
  const sp = HUD_LAYOUT.topSections.speedPanel;
  return { x: sp.x + 41, y: sp.y + 3, w: 37, h: 9 };
}

export function getSpeedChipRects(): readonly { readonly id: 'pause' | ActiveSimSpeed; readonly label: string; readonly rect: PixelRect }[] {
  const sp = HUD_LAYOUT.topSections.speedPanel;
  const defs: readonly { readonly id: 'pause' | ActiveSimSpeed; readonly label: string }[] = [
    { id: 'pause', label: '||' },
    { id: 0.5, label: '.5' },
    { id: 1, label: '1X' },
    { id: 2, label: '2X' },
  ];
  return defs.map((d, idx) => ({
    id: d.id,
    label: d.label,
    rect: { x: sp.x + 5 + idx * 18, y: sp.y + 13, w: 17, h: 12 },
  }));
}

export interface AudioControlChip {
  readonly channel: AudioChannel;
  readonly rect: PixelRect;
  /** One column per volume level 1..4; everything left of them is the mute icon. */
  readonly pips: readonly { readonly level: AudioLevel; readonly rect: PixelRect }[];
}

/** Music / SFX chips: stacked beside the scrap counter in-run, side by side in the hangar header. */
export function getAudioControlChips(mode: SimState['mode']): readonly AudioControlChip[] {
  const w = 25;
  const h = 11;
  const pipPitch = 4;
  const iconW = w - 4 * pipPitch - 1;
  const sp = HUD_LAYOUT.topSections.scrapPanel;
  const at = (channel: AudioChannel, x: number, y: number): AudioControlChip => ({
    channel,
    rect: { x, y, w, h },
    pips: ([1, 2, 3, 4] as const).map((level, i) => ({ level, rect: { x: x + iconW + i * pipPitch, y, w: pipPitch, h } })),
  });
  return mode === 'hangar'
    ? [at('music', 438, 8), at('sfx', 467, 8)]
    : [at('music', sp.x + 38, sp.y + 3), at('sfx', sp.x + 38, sp.y + 16)];
}

/** `level === null` means the mute icon. */
export function hitTestAudioControl(
  mode: SimState['mode'],
  px: number,
  py: number,
): { readonly channel: AudioChannel; readonly level: AudioLevel | null } | null {
  for (const chip of getAudioControlChips(mode)) {
    if (!pointInRect(px, py, chip.rect)) continue;
    // The 1px right bevel belongs to the last pip
    const pip = [...chip.pips].reverse().find((p) => px >= p.rect.x);
    return { channel: chip.channel, level: pip?.level ?? null };
  }
  return null;
}

export function getJumpButtonRect(): PixelRect {
  return HUD_LAYOUT.topSections.jumpButton;
}

export function getCrewStationButtonRects(): { readonly save: PixelRect; readonly recall: PixelRect } {
  const sc = HUD_LAYOUT.crewStationControls;
  return {
    save: { x: sc.x, y: sc.y, w: 31, h: sc.h - 2 },
    recall: { x: sc.x + 33, y: sc.y, w: 31, h: sc.h - 2 },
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

export function getCrewCardRects(state: SimState): readonly CrewCardRectEntry[] {
  const m = HUD_LAYOUT.crewSlotMetrics;
  const roster = getAllOwnedPlayerCrew(state).slice(0, m.maxVisible);
  const compact = roster.length >= 7;
  const cardH = compact ? 25 : m.h;
  return roster.map((c, idx) => {
    const rect: PixelRect = { x: m.x, y: m.startY + idx * (cardH + m.gapY), w: m.w, h: cardH };
    if (SPECIES_SPECS[c.species].hasStasisSealAbility) {
      return {
        crewId: c.id,
        aboardShip: c.aboardShip,
        rect,
        abilityRect: { x: rect.x + rect.w - 19, y: rect.y + 3, w: 16, h: 8 },
      };
    }
    return { crewId: c.id, aboardShip: c.aboardShip, rect };
  });
}

export function getPrismLockdownBannerRect(state: SimState): PixelRect | null {
  const hasPrism = getAllOwnedPlayerCrew(state).some((c) => SPECIES_SPECS[c.species].hasStasisSealAbility);
  if (!hasPrism) return null;
  const pane = state.isBossEncounter ? HUD_LAYOUT.combatModes.boss.playerPane : HUD_LAYOUT.combatModes.standard.playerPane;
  return { x: pane.x + pane.w - 76, y: pane.y + 2, w: 72, h: 14 };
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
): readonly ActiveSystemColumnRect[] {
  const panel = HUD_LAYOUT.bottomSections.systemsPanel;
  const installed = ACTIVE_SYSTEM_DISPLAY_ORDER.filter((id) =>
    player.systems.some((s) => s.id === id && !SYSTEM_PARITY_TABLE[id].isSubsystem),
  );
  const n = installed.length;
  const innerW = panel.w - 10;
  const gap = n <= 5 ? 6 : n === 6 ? 4 : n === 7 ? 3 : 2;
  const colW = n <= 5 ? 34 : Math.max(18, Math.floor((innerW - (n - 1) * gap) / Math.max(1, n)));
  const totalW = n * colW + Math.max(0, n - 1) * gap;
  const startX = panel.x + Math.floor((panel.w - totalW) / 2);

  const chipW = n >= 9 ? 28 : n >= 7 ? 30 : 34;
  let lastChipRight = 40;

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
    const chipX = Math.min(422, Math.max(lastChipRight + 2, desiredX));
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

export function getWeaponTrayRects(): {
  readonly slots: readonly PixelRect[];
  readonly autoButton: PixelRect;
  readonly syncButton: PixelRect;
} {
  const tray = HUD_LAYOUT.bottomSections.weaponTray;
  const slots: PixelRect[] = [];
  for (let i = 0; i < HUD_LAYOUT.weaponSlotCount; i += 1) {
    slots.push({ x: tray.x + 4 + i * 41, y: tray.y + 4, w: 39, h: 46 });
  }
  const rx = tray.x + 170;
  return {
    slots,
    autoButton: { x: rx, y: tray.y + 4, w: 22, h: 21 },
    syncButton: { x: rx, y: tray.y + 28, w: 22, h: 21 },
  };
}

export function getDroneTrayRects(): readonly PixelRect[] {
  const tray = HUD_LAYOUT.bottomSections.droneTray;
  const slots: PixelRect[] = [];
  for (let i = 0; i < HUD_LAYOUT.droneSlotCount; i += 1) {
    slots.push({ x: tray.x + 4 + i * 33, y: tray.y + 4, w: 30, h: 46 });
  }
  return slots;
}

export function getAirlockControlRects(): { readonly openAll: PixelRect; readonly closeAll: PixelRect } {
  const sub = HUD_LAYOUT.bottomSections.subsystemsPanel;
  return {
    openAll: { x: sub.x + 4, y: sub.y + 4, w: 30, h: 14 },
    closeAll: { x: sub.x + 36, y: sub.y + 4, w: 30, h: 14 },
  };
}

export function getBatteryButtonRect(player: ShipRenderSnapshot): PixelRect | null {
  if (!player.systems.some((s) => s.id === 'backup_battery')) return null;
  const sub = HUD_LAYOUT.bottomSections.subsystemsPanel;
  return { x: sub.x + 2, y: sub.y - 17, w: sub.w - 4, h: 14 };
}

export function getDoorHitRect(ship: ShipRenderSnapshot, doorId: number): PixelRect | null {
  const bp = getHullBlueprint(ship.blueprintId);
  const door = bp.doors.find((d) => d.id === doorId);
  if (!door) return null;
  const anchor = getDoorAnchorPx(ship.originX, ship.originY, door);
  if (door.orientation === 'vertical') {
    return { x: anchor.x - 5, y: anchor.y - 9, w: 10, h: 18 };
  }
  return { x: anchor.x - 9, y: anchor.y - 5, w: 18, h: 10 };
}

export function hitTestDoor(ship: ShipRenderSnapshot, px: number, py: number): number | null {
  const bp = getHullBlueprint(ship.blueprintId);
  for (const door of bp.doors) {
    const r = getDoorHitRect(ship, door.id);
    if (r && pointInRect(px, py, r)) return door.id;
  }
  return null;
}

export function hitTestRoom(ship: ShipRenderSnapshot, px: number, py: number): number | null {
  const bp = getHullBlueprint(ship.blueprintId);
  for (const room of bp.rooms) {
    const r = getRoomRectPx(ship.originX, ship.originY, room);
    if (pointInRect(px, py, r)) return room.id;
  }
  return null;
}

export function hitTestPlayerCrewOnDeck(ship: ShipRenderSnapshot, px: number, py: number): string | null {
  for (let i = ship.crew.length - 1; i >= 0; i -= 1) {
    const c = ship.crew[i]!;
    if (c.owner !== 'player' || c.hp <= 0) continue;
    const rect: PixelRect = {
      x: Math.round(c.pos.x) - 10,
      y: Math.round(c.pos.y) - 22,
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
): string | null {
  const ships: readonly (ShipRenderSnapshot | null)[] = [state.player, state.enemy];
  for (const ship of ships) {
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
        x: Math.round(c.pos.x) - 11,
        y: Math.round(c.pos.y) - 23,
        w: 22,
        h: 26,
      };
      if (pointInRect(px, py, rect)) return c.id;
    }
  }
  for (const ship of ships) {
    if (!ship) continue;
    const roomId = hitTestRoom(ship, px, py);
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

export function getVictoryModalRects(): { readonly panel: PixelRect; readonly claimButton: PixelRect } {
  const panel: PixelRect = { x: 184, y: 98, w: 272, h: 150 };
  const claimButton: PixelRect = { x: panel.x + 32, y: panel.y + panel.h - 30, w: panel.w - 64, h: 20 };
  return { panel, claimButton };
}

export function getDefeatModalRects(): {
  readonly panel: PixelRect;
  readonly restartButton: PixelRect;
  readonly hangarButton: PixelRect;
} {
  const panel: PixelRect = { x: 186, y: 108, w: 268, h: 126 };
  const restartButton: PixelRect = { x: panel.x + 16, y: panel.y + panel.h - 32, w: 112, h: 20 };
  const hangarButton: PixelRect = { x: panel.x + panel.w - 128, y: panel.y + panel.h - 32, w: 112, h: 20 };
  return { panel, restartButton, hangarButton };
}

export function getRunVictoryLayout(): {
  readonly panel: PixelRect;
  readonly statsBox: PixelRect;
  readonly crewBox: PixelRect;
  readonly playAgainButton: PixelRect;
  readonly hangarButton: PixelRect;
} {
  const panel: PixelRect = { x: 76, y: 46, w: 488, h: 242 };
  const statsBox: PixelRect = { x: panel.x + 14, y: panel.y + 52, w: 224, h: 146 };
  const crewBox: PixelRect = { x: panel.x + 248, y: panel.y + 52, w: 226, h: 146 };
  const playAgainButton: PixelRect = { x: panel.x + 92, y: panel.y + panel.h - 32, w: 144, h: 22 };
  const hangarButton: PixelRect = { x: panel.x + 252, y: panel.y + panel.h - 32, w: 144, h: 22 };
  return { panel, statsBox, crewBox, playAgainButton, hangarButton };
}

export function getEventModalLayout(choiceCount: number): {
  readonly panel: PixelRect;
  readonly choiceRects: readonly PixelRect[];
  readonly continueButton: PixelRect;
} {
  const panel: PixelRect = { x: 80, y: 50, w: 480, h: 234 };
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
    x: panel.x + 140,
    y: panel.y + panel.h - 34,
    w: 200,
    h: 22,
  };
  return { panel, choiceRects, continueButton };
}

export function getSurrenderModalLayout(isSlaver: boolean): {
  readonly panel: PixelRect;
  readonly acceptButton: PixelRect;
  readonly ransomButton: PixelRect | null;
  readonly refuseButton: PixelRect;
} {
  const panel: PixelRect = { x: 114, y: 68, w: 412, h: 200 };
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

export function getSectorTreeModalLayout(): {
  readonly panel: PixelRect;
  readonly backButton: PixelRect;
} {
  const panel: PixelRect = { x: 40, y: 40, w: 560, h: 276 };
  const backButton: PixelRect = { x: panel.x + panel.w - 58, y: panel.y + 6, w: 50, h: 14 };
  return { panel, backButton };
}

export function hitTestSectorTreeNode(state: SimState, px: number, py: number): string | null {
  let bestId: string | null = null;
  let bestDist = 15;
  for (const node of state.sectorTree.nodes) {
    const d = Math.hypot(px - node.x, py - node.y);
    if (d <= bestDist) {
      bestDist = d;
      bestId = node.id;
    }
  }
  return bestId;
}

export function getSectorMapModalRects(): {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly distressButton: PixelRect;
  readonly nextSectorButton: PixelRect;
} {
  const panel: PixelRect = { x: 40, y: 40, w: 560, h: 276 };
  const closeButton: PixelRect = { x: panel.x + panel.w - 58, y: panel.y + 6, w: 50, h: 14 };
  const distressButton: PixelRect = { x: panel.x + panel.w - 154, y: panel.y + 6, w: 90, h: 14 };
  const nextSectorButton: PixelRect = { x: panel.x + panel.w - 154, y: panel.y + 6, w: 90, h: 14 };
  return { panel, closeButton, distressButton, nextSectorButton };
}

export function hitTestSectorBeacon(state: SimState, px: number, py: number): string | null {
  let bestId: string | null = null;
  let bestDist = 14;
  for (const node of state.sectorMap.nodes) {
    const d = Math.hypot(px - node.x, py - node.y);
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

export function getStoreModalLayout(state: SimState): {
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
  const panel: PixelRect = { x: 48, y: 44, w: 544, h: 248 };
  const leaveButton: PixelRect = { x: panel.x + panel.w - 92, y: panel.y + 7, w: 84, h: 15 };
  const pageTabs: readonly { readonly page: 0 | 1; readonly label: string; readonly rect: PixelRect }[] = [
    { page: 0, label: 'P1: GEAR & REFIT', rect: { x: panel.x + 250, y: panel.y + 7, w: 92, h: 15 } },
    { page: 1, label: 'P2: DRN / AUG / CREW', rect: { x: panel.x + 346, y: panel.y + 7, w: 100, h: 15 } },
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
      rect: { x: panel.x + 186, y: panel.y + 52 + i * 44, w: 168, h: 36 },
    });
  }

  const systems: StoreButtonEntry[] = (state.store?.systems ?? []).slice(0, 1).map((_, i) => ({
    item: { kind: 'system', index: i },
    rect: { x: panel.x + 186, y: panel.y + 196 + i * 36, w: 168, h: 32 },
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

export function getPlaytestDrawerLayout(): {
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
  const panel: PixelRect = { x: 354, y: 40, w: 282, h: 256 };
  const closeButton: PixelRect = { x: panel.x + panel.w - 18, y: panel.y + 3, w: 13, h: 10 };
  const fpsCapButton: PixelRect = { x: panel.x + panel.w - 118, y: panel.y + 16, w: 51, h: 10 };
  const hangarButton: PixelRect = { x: panel.x + panel.w - 64, y: panel.y + 16, w: 56, h: 10 };

  // 7 live hangar cruiser switcher buttons
  const shipW = 36;
  const shipGap = 2;
  const shipButtons = PLAYER_HULL_POOL.map((bp, i) => ({
    id: `ship:${bp.id}` as const,
    shipId: bp.id,
    label: getPlayerHullMeta(bp.id).shortLabel,
    rect: { x: panel.x + 8 + i * (shipW + shipGap), y: panel.y + 34, w: shipW, h: 10 },
  }));

  // 8 clean-room species spawners (2x4 grid)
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

  // Wave 2D: Sector 8 Citadel Map, 3-Phase Sovereign Dreadnought, Surges, AI Fallback & Victory (2x4 grid)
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

  // Wave 2C: All 5 Environmental Hazards + Clear (1x6 row)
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

  // Wave 2C: Blue-Option Event, Long-Range Scanner, Surrender, Sector Tree, Advance Sector (1x5 row)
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

  // Wave 2B tactical system & species ability test triggers (2x4 compact grid)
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

  // Core sandbox toggles & scenario shortcuts (5x2 grid)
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

  // Wave 4: Music/SFX volume, forced scene & biome mood, SFX audition, hazard loop audition (1x6 row)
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
