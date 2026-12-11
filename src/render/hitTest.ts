/**
 * IRON VECTOR (`krunked-ftl`) — Shared Native `640x360` HUD & World Hit-Test Rects.
 *
 * Single source of truth consumed by both `atlasRenderer.ts` and `main.ts` so visual
 * button bounds and pointer interaction regions stay pixel-locked.
 */

import {
  DISPLAY_CONTRACT,
  HUD_LAYOUT,
  SYSTEM_PARITY_TABLE,
  type ActiveSimSpeed,
  type PixelRect,
  type ShipRenderSnapshot,
  type SystemId,
} from '../contracts';
import { getDoorAnchorPx, getHullBlueprint, getRoomRectPx, type SimState, type StorePurchaseKind } from '../sim';

export interface LabeledButtonRect<T = string> {
  readonly id: T;
  readonly label: string;
  readonly rect: PixelRect;
}

export function pointInRect(px: number, py: number, r: PixelRect): boolean {
  return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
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

export function getCrewCardRects(player: ShipRenderSnapshot): readonly { readonly crewId: string; readonly rect: PixelRect }[] {
  const m = HUD_LAYOUT.crewSlotMetrics;
  return player.crew
    .filter((c) => c.owner === 'player')
    .slice(0, m.maxVisible)
    .map((c, idx) => ({
      crewId: c.id,
      rect: { x: m.x, y: m.startY + idx * (m.h + m.gapY), w: m.w, h: m.h },
    }));
}

const ACTIVE_SYSTEM_DISPLAY_ORDER: readonly SystemId[] = [
  'shields',
  'engines',
  'weapons',
  'oxygen',
  'medbay',
  'cloaking',
  'drones',
  'teleporter',
  'hacking',
  'mind_control',
];

export function getActiveSystemColumnRects(
  player: ShipRenderSnapshot,
): readonly { readonly systemId: SystemId; readonly rect: PixelRect; readonly actionRect?: PixelRect }[] {
  const panel = HUD_LAYOUT.bottomSections.systemsPanel;
  const installed = ACTIVE_SYSTEM_DISPLAY_ORDER.filter((id) =>
    player.systems.some((s) => s.id === id && !SYSTEM_PARITY_TABLE[id].isSubsystem),
  );
  const colW = installed.length <= 5 ? 34 : 30;
  const gap = installed.length <= 5 ? 6 : 3;
  const startX = panel.x + 8;

  return installed.map((systemId, idx) => {
    const x = startX + idx * (colW + gap);
    const rect: PixelRect = { x, y: panel.y + 4, w: colW, h: panel.h - 8 };
    if (systemId === 'cloaking') {
      return {
        systemId,
        rect,
        actionRect: { x: x - 1, y: panel.y - 17, w: colW + 2, h: 14 },
      };
    }
    return { systemId, rect };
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

export function getAirlockControlRects(): { readonly openAll: PixelRect; readonly closeAll: PixelRect } {
  const sub = HUD_LAYOUT.bottomSections.subsystemsPanel;
  return {
    openAll: { x: sub.x + 4, y: sub.y + 4, w: 30, h: 14 },
    closeAll: { x: sub.x + 36, y: sub.y + 4, w: 30, h: 14 },
  };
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

export function hitTestPlayerCrewOnDeck(player: ShipRenderSnapshot, px: number, py: number): string | null {
  for (let i = player.crew.length - 1; i >= 0; i -= 1) {
    const c = player.crew[i]!;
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

export function getVictoryModalRects(): { readonly panel: PixelRect; readonly claimButton: PixelRect } {
  const panel: PixelRect = { x: 204, y: 108, w: 232, h: 132 };
  const claimButton: PixelRect = { x: panel.x + 28, y: panel.y + panel.h - 32, w: panel.w - 56, h: 20 };
  return { panel, claimButton };
}

export function getDefeatModalRects(): { readonly panel: PixelRect; readonly restartButton: PixelRect } {
  const panel: PixelRect = { x: 204, y: 112, w: 232, h: 120 };
  const restartButton: PixelRect = { x: panel.x + 42, y: panel.y + panel.h - 32, w: panel.w - 84, h: 20 };
  return { panel, restartButton };
}

export function getSectorMapModalRects(): {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly distressButton: PixelRect;
} {
  const panel: PixelRect = { x: 40, y: 40, w: 560, h: 276 };
  const closeButton: PixelRect = { x: panel.x + panel.w - 58, y: panel.y + 6, w: 50, h: 14 };
  const distressButton: PixelRect = { x: panel.x + panel.w - 154, y: panel.y + 6, w: 90, h: 14 };
  return { panel, closeButton, distressButton };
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
  readonly supplies: readonly StoreButtonEntry[];
  readonly weapons: readonly StoreButtonEntry[];
  readonly systems: readonly StoreButtonEntry[];
  readonly upgrades: readonly StoreButtonEntry[];
} {
  const panel: PixelRect = { x: 48, y: 44, w: 544, h: 248 };
  const leaveButton: PixelRect = { x: panel.x + panel.w - 92, y: panel.y + 7, w: 84, h: 15 };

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

  const systems: StoreButtonEntry[] = (state.store?.systems ?? []).map((_, i) => ({
    item: { kind: 'system', index: i },
    rect: { x: panel.x + 186, y: panel.y + 196 + i * 36, w: 168, h: 32 },
  }));

  const upgradeTargets: readonly SystemId[] = ['shields', 'engines', 'weapons', 'oxygen', 'doors'];
  const upgrades: StoreButtonEntry[] = [
    { item: { kind: 'upgrade_reactor' }, rect: { x: panel.x + 376, y: panel.y + 52, w: 152, h: 22 } },
    ...upgradeTargets.map((systemId, i) => ({
      item: { kind: 'upgrade_system' as const, systemId },
      rect: { x: panel.x + 376, y: panel.y + 82 + i * 26, w: 152, h: 20 },
    })),
  ];

  return { panel, leaveButton, supplies, weapons, systems, upgrades };
}

export type PlaytestDrawerButtonId =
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
  | 'close';

export function getPlaytestDrawerLayout(): {
  readonly panel: PixelRect;
  readonly closeButton: PixelRect;
  readonly buttons: readonly LabeledButtonRect<PlaytestDrawerButtonId>[];
} {
  const panel: PixelRect = { x: 454, y: 40, w: 182, h: 208 };
  const closeButton: PixelRect = { x: panel.x + panel.w - 18, y: panel.y + 5, w: 13, h: 11 };
  const specs: readonly { readonly id: PlaytestDrawerButtonId; readonly label: string }[] = [
    { id: 'god_mode', label: 'GOD MODE' },
    { id: 'max_ship', label: 'MAX REACTOR+SYS' },
    { id: 'grant_scrap', label: '+500 SCRAP' },
    { id: 'instant_charge', label: 'INSTANT CHARGE' },
    { id: 'spawn_boarder', label: 'SPAWN BOARDER' },
    { id: 'ignite_fire', label: 'IGNITE FIRE' },
    { id: 'hull_breach', label: 'HULL BREACH' },
    { id: 'next_battle', label: 'NEXT BATTLE' },
    { id: 'open_store', label: 'OPEN STORE' },
    { id: 'hit_planes', label: 'HITPLANES OVERLAY' },
  ];
  const buttons = specs.map((s, i) => ({
    id: s.id,
    label: s.label,
    rect: { x: panel.x + 7, y: panel.y + 52 + i * 14, w: panel.w - 14, h: 11 },
  }));
  return { panel, closeButton, buttons };
}
