/**
 * IRON VECTOR (`krunked-ftl`) — Rich Contextual `1x` Pixel Hover Tooltip Resolver & Renderer.
 *
 * Renders crisp, edge-clamped `0px-2px` beveled tooltips with thick `2px #000` ink outlines
 * (zero Tailwind cards, zero browser-antialiased text) explaining what every hovered control
 * does AND its exact mouse / hotkey bindings.
 */

import type { AudioHudState } from '../audio/gameAudio';
import { channelPercent, isChannelMuted } from '../audio/settings';
import {
  ACTIVE_SYSTEM_TIMINGS,
  ATMOSPHERE_SPEC,
  ENGINE_DODGE_PCT_BY_POWER,
  HUD_LAYOUT,
  MANNED_STATION_BONUSES,
  PALETTE,
  SPECIES_SPECS,
  SYSTEM_PARITY_TABLE,
  computeViewportShipShifts,
  type CrewEntityState,
  type CrewSkillId,
  type HudLayoutSpec,
  type PixelRect,
  type ShipRenderSnapshot,
  type SystemId,
  type SystemSlotState,
} from '../contracts';
import {
  canPlayerOpenJumpMap,
  getDroneBlueprint,
  getEffectiveDoorLevel,
  getEffectiveSystemPower,
  getHullBlueprint,
  getOperationalCap,
  getPlayerHullMeta,
  getRoomRectPx,
  getSkillRank,
  getWeaponBlueprint,
  type SimState,
} from '../sim';
import {
  getActiveSystemColumnRects,
  getAirlockControlRects,
  getAllOwnedPlayerCrew,
  getAudioControlChips,
  getBatteryButtonRect,
  getCrewCardRects,
  getCrewStationButtonRects,
  getDroneTrayRects,
  getFpsCapChipRect,
  getHangarHeaderExtras,
  getHangarHoverRects,
  getHangarScreenLayout,
  getJumpButtonRect,
  getPrismLockdownBannerRect,
  getSpeedChipRects,
  getSubsystemColumnRects,
  getTopBarHelpButtonRect,
  getTopBarScrapClickRect,
  getTopBarSettingsButtonRect,
  getTopBarShipButtonRect,
  getWeaponTrayRects,
  hitTestPlayerCrewOnDeck,
  pointInRect,
} from './hitTest';
import { PIXEL_FONT_LINE_HEIGHT, drawPixelText, measurePixelText } from './pixelFont';

export interface TooltipLine {
  readonly text: string;
  readonly color: string;
}

export interface HoverTooltipSpec {
  /** Stable identifier used to emit edge-triggered `onUiHover` transition audio hooks. */
  readonly id: string;
  readonly title: string;
  readonly badge?: string;
  readonly accent: string;
  readonly anchor: PixelRect;
  readonly lines: readonly TooltipLine[];
}

const SPECIES_SHORT_PASSIVE: Readonly<Record<string, string>> = {
  terran: 'ADAPTABLE: +15% FASTER SKILL XP',
  vexil: 'SYNTH: 2X REPAIR SPEED, 0.5X MELEE',
  chitin: 'BOARDER: 1.5X MELEE, 1.2X MOVE, 0.5X REP',
  basalt: 'HEAVY: 150 HP, FIRE IMMUNE, 0.5X MOVE',
  aether: 'VOLTAIC: +1 ION-IMMUNE PWR IN ROOM',
  mycel: 'TELEPATH: SENSES CREW, MC IMMUNE',
  ferric: 'VACUUM: NO SUFFOCATION, DRAINS O2',
  prism: 'WARDEN: 125 HP, STASIS LOCKDOWN [L]',
};

function describeSystemEffect(id: SystemId, ship: ShipRenderSnapshot | null, sys?: SystemSlotState): string {
  const lvl = sys?.level ?? 0;
  const eff = sys ? getEffectiveSystemPower(sys) : lvl;
  const cap = sys ? getOperationalCap(sys) : lvl;
  const manned = Boolean(sys?.mannedByCrewId && cap > 0);
  const clampedCap = Math.max(0, Math.min(3, cap));

  switch (id) {
    case 'shields': {
      const bubbles = Math.floor(eff / 2);
      const maxB = Math.floor(cap / 2);
      return `${bubbles}/${maxB} BUBBLES (2 PWR EACH)${manned ? ' - MANNED RECHG' : ''}`;
    }
    case 'engines': {
      const base = ENGINE_DODGE_PCT_BY_POWER[Math.max(0, Math.min(8, eff))] ?? 0;
      return `BASE EVADE ${base}% - CHARGES HYPERDRIVE`;
    }
    case 'weapons':
      return `${eff}/${cap} PWR FOR MOUNTED WEAPONS${manned ? ' - MANNED' : ''}`;
    case 'oxygen': {
      const rate = ATMOSPHERE_SPEC.refillPctPerSecByO2Level[Math.max(0, Math.min(3, eff))] ?? 0;
      return `REFILL +${rate.toFixed(1)}%/S (SUFFOCATION <5%)`;
    }
    case 'medbay': {
      const heal = ACTIVE_SYSTEM_TIMINGS.medbay.healHpPerSecByLevel[Math.max(0, Math.min(3, eff))] ?? 0;
      return `HEALS ALLIES IN ROOM (${heal.toFixed(1)} HP/S)`;
    }
    case 'clone_bay': {
      const sec = ACTIVE_SYSTEM_TIMINGS.cloneBay.reviveSecByLevel[Math.max(1, clampedCap)] ?? 12;
      const heal = ACTIVE_SYSTEM_TIMINGS.cloneBay.jumpHealHpByLevel[Math.max(1, clampedCap)] ?? 8;
      return `REVIVES DEAD IN ${sec}S, +${heal} HP ON JUMP`;
    }
    case 'cloaking': {
      const dur = ACTIVE_SYSTEM_TIMINGS.cloaking.durationSecByLevel[Math.max(1, Math.min(3, eff || clampedCap))] ?? 5;
      return `+60% EVADE & HALTS ENEMY CHARGE (${dur}S)`;
    }
    case 'teleporter': {
      const cd = ACTIVE_SYSTEM_TIMINGS.teleporter.cooldownSecByLevel[Math.max(1, clampedCap)] ?? 20;
      return `BEAMS UP TO 4 CREW (${cd}S COOLDOWN)`;
    }
    case 'drones':
      return `${eff}/${cap} PWR FOR AUTONOMOUS DRONES`;
    case 'hacking': {
      const dur = ACTIVE_SYSTEM_TIMINGS.hacking.durationSecByLevel[Math.max(1, clampedCap)] ?? 4;
      return `CLAMPS DOORS & DISRUPTS ROOM (${dur}S)`;
    }
    case 'mind_control': {
      const dur = ACTIVE_SYSTEM_TIMINGS.mindControl.durationSecByLevel[Math.max(1, clampedCap)] ?? 14;
      return `TURNS 1 FOE ALLY OR CLEANSES (${dur}S)`;
    }
    case 'artillery': {
      const cd = ACTIVE_SYSTEM_TIMINGS.artilleryCooldownSecByLevel[Math.max(1, Math.min(4, clampedCap))] ?? 50;
      return `AUTO-CHARGING SHIP BATTERY (${cd}S CD)`;
    }
    case 'piloting': {
      const autoPct = Math.round((MANNED_STATION_BONUSES.autopilotRetentionByLevel[clampedCap] ?? 0) * 100);
      return manned ? 'MANNED: FULL EVADE & HYPERDRIVE READY' : `UNMANNED: ${autoPct}% AUTOPILOT EVADE`;
    }
    case 'doors': {
      const effDoor = ship ? getEffectiveDoorLevel(ship) : clampedCap;
      const hp = ATMOSPHERE_SPEC.doorBreakHpByLevel[Math.max(0, Math.min(4, effDoor))] ?? 0;
      return effDoor >= 2 ? `BLAST DOORS L${effDoor} (${hp} HP VS FOES/FIRE)` : 'REMOTE DOOR CONTROL (UPG FOR BLAST)';
    }
    case 'sensors': {
      const effSns = clampedCap + (manned ? 1 : 0);
      return effSns >= 3 ? 'SHOWS ENEMY INTERIOR & WPN CHARGE' : effSns >= 2 ? 'REVEALS ENEMY ROOMS & CREW' : 'OWN SHIP INTERIOR & O2 ONLY';
    }
    case 'backup_battery': {
      const bonus = ACTIVE_SYSTEM_TIMINGS.backupBattery.bonusBarsByLevel[Math.max(1, Math.min(2, clampedCap))] ?? 2;
      return `+${bonus} TEMP PWR FOR 30S (20S COOLDOWN)`;
    }
  }
}

function buildSystemTooltip(
  id: SystemId,
  ship: ShipRenderSnapshot | null,
  sys: SystemSlotState | undefined,
  anchor: PixelRect,
  levelOverride?: number,
): HoverTooltipSpec {
  const spec = SYSTEM_PARITY_TABLE[id];
  const level = sys?.level ?? levelOverride ?? 0;
  const eff = sys ? getEffectiveSystemPower(sys) : level;
  const lines: TooltipLine[] = [{ text: describeSystemEffect(id, ship, sys), color: PALETTE.textPrimary }];
  if (sys && sys.damage > 0) {
    lines.push({ text: `DAMAGED: ${sys.damage}/${sys.level} BARS (SEND CREW)`, color: PALETTE.readyHot });
  }
  if (sys && sys.ionLockSec > 0) {
    lines.push({ text: `ION LOCKED: ${Math.ceil(sys.ionLockSec)}S`, color: PALETTE.ionAzure });
  }
  if (sys && sys.crewBonusPower > 0) {
    lines.push({ text: `AETHER BONUS: +${sys.crewBonusPower} ION-IMMUNE PWR`, color: PALETTE.overshieldLime });
  }
  const controlHint = levelOverride !== undefined
    ? spec.isSubsystem
      ? 'SUBSYSTEM - USES NO REACTOR POWER'
      : `USES REACTOR POWER (L${level}/${spec.maxPower})`
    : spec.isSubsystem
      ? id === 'backup_battery'
        ? 'CLICK BAT OR [B]: SURGE  /  [U]: UPGRADE'
        : 'SUBSYSTEM (NO REACTOR)  /  [U]: UPGRADE'
      : 'L-CLICK: +PWR  /  R-CLICK: -PWR';
  lines.push({ text: controlHint, color: PALETTE.textBlueOption });
  const badge = levelOverride !== undefined
    ? `L${level}/${spec.maxPower}`
    : spec.isSubsystem
      ? `L${level}/${spec.maxPower}`
      : `${eff}/${level} PWR`;
  return {
    id: `sys:${id}${levelOverride !== undefined ? ':hangar' : ''}`,
    title: spec.label.toUpperCase(),
    badge,
    accent: spec.isSubsystem ? PALETTE.ironHighlight : PALETTE.reactorGreen,
    anchor,
    lines,
  };
}

function formatWeaponSummary(blueprintId: string, effectiveCdSec?: number): string {
  const wbp = getWeaponBlueprint(blueprintId);
  const cd = (effectiveCdSec ?? wbp.cooldownSec).toFixed(1);
  const parts: string[] = [];
  if (wbp.family === 'beam') {
    parts.push(`BEAM ${wbp.hullDamage}/RM`);
  } else if (wbp.ionDamage > 0 && wbp.hullDamage === 0) {
    parts.push(`ION ${wbp.shots}X${wbp.ionDamage}`);
  } else {
    parts.push(`DMG ${wbp.shots}X${wbp.hullDamage}`);
  }
  parts.push(`CD ${cd}S`, `PWR ${wbp.power}`);
  if (wbp.shieldPierce > 0) parts.push(`PIERCE ${wbp.shieldPierce}`);
  if (wbp.ordnanceCost > 0) parts.push(`ORD -${wbp.ordnanceCost}`);
  return parts.join('  ');
}

function formatWeaponEffects(blueprintId: string): string | null {
  const wbp = getWeaponBlueprint(blueprintId);
  const tags: string[] = [];
  if (wbp.family === 'beam') tags.push('NEVER MISSES');
  if (wbp.family === 'bomb') tags.push('TELEPORTS PAST SHIELDS');
  if (wbp.fireChancePct > 0) tags.push(`FIRE ${wbp.fireChancePct}%`);
  if (wbp.breachChancePct > 0) tags.push(`BREACH ${wbp.breachChancePct}%`);
  if (wbp.stunChancePct > 0) tags.push(`STUN ${wbp.stunChancePct}%`);
  if (wbp.emptyRoomDoubleHull) tags.push('2X EMPTY HULL');
  return tags.length > 0 ? tags.join('  ') : null;
}

function formatCrewSkills(crew: CrewEntityState): string {
  const ids: readonly (readonly [CrewSkillId, string])[] = [
    ['piloting', 'PLT'],
    ['engines', 'ENG'],
    ['shields', 'SHD'],
    ['weapons', 'WPN'],
    ['repair', 'REP'],
    ['combat', 'CMB'],
  ];
  return ids.map(([id, tag]) => `${tag}:${getSkillRank(crew, id)}`).join(' ');
}

function buildCrewTooltip(crew: CrewEntityState, anchor: PixelRect, idPrefix: string): HoverTooltipSpec {
  const spec = SPECIES_SPECS[crew.species];
  const lines: TooltipLine[] = [
    { text: SPECIES_SHORT_PASSIVE[crew.species] ?? spec.displayName.toUpperCase(), color: PALETTE.textPrimary },
    { text: `SKILLS: ${formatCrewSkills(crew)}`, color: PALETTE.autoFireGold },
    { text: `STATE: ${crew.action.replace(/_/g, ' ').toUpperCase()}`, color: PALETTE.textMuted },
    { text: 'CLICK SELECT -> CLICK/R-CLICK ROOM MOVE', color: PALETTE.textBlueOption },
  ];
  return {
    id: `${idPrefix}:${crew.id}`,
    title: `${crew.callsign.toUpperCase()} (${spec.displayName.toUpperCase()})`,
    badge: `${Math.ceil(crew.hp)}/${crew.maxHp} HP`,
    accent: spec.accentColor,
    anchor,
    lines,
  };
}

function audioTip(channel: 'music' | 'sfx', audio: AudioHudState, anchor: PixelRect): HoverTooltipSpec {
  const off = isChannelMuted(audio, channel) || audio.status === 'unavailable';
  const label = channel === 'music' ? 'MUSIC' : 'SFX';
  return {
    id: `audio:${channel}`,
    title: `${label} VOLUME`,
    badge: audio.status === 'unavailable' ? 'N/A' : off ? 'MUTED' : `${channelPercent(audio, channel)}%`,
    accent: channel === 'music' ? PALETTE.textBlueOption : PALETTE.autoFireGold,
    anchor,
    lines: [
      { text: 'CLICK ICON TO MUTE OR BARS FOR LEVEL', color: PALETTE.textPrimary },
      { text: 'HOTKEYS: [M] MUTE ALL  [SHIFT+M] MUSIC', color: PALETTE.textBlueOption },
    ],
  };
}

export function resolveHoverTooltip(
  state: SimState,
  px: number,
  py: number,
  audio: AudioHudState,
  opts: {
    readonly pointerInside: boolean;
    readonly helpOpen: boolean;
    readonly settingsOpen?: boolean;
    readonly hoveredDoorId: number | null;
    readonly hoveredPlayerRoomId: number | null;
    readonly hoveredEnemyRoomId: number | null;
    readonly draggingCrew: boolean;
    readonly jumpActive: boolean;
    readonly layout?: HudLayoutSpec;
  },
): HoverTooltipSpec | null {
  if (!opts.pointerInside || state.playtest.visible || opts.helpOpen || opts.settingsOpen || opts.draggingCrew) {
    return null;
  }
  const layout = opts.layout ?? HUD_LAYOUT;
  const shifts = computeViewportShipShifts(layout, state.isBossEncounter);

  // Audio chips on Title / Hangar / In-run
  for (const chip of getAudioControlChips(state.mode, layout)) {
    if (pointInRect(px, py, chip.rect)) {
      return audioTip(chip.channel, audio, chip.rect);
    }
  }

  if (state.mode === 'title') {
    return null;
  }

  if (state.mode === 'hangar') {
    const hangar = getHangarScreenLayout(layout);
    const extras = getHangarHeaderExtras(layout);
    if (pointInRect(px, py, extras.titleButton)) {
      return {
        id: 'hangar:title',
        title: 'RETURN TO TITLE',
        accent: PALETTE.ironHighlight,
        anchor: extras.titleButton,
        lines: [{ text: 'BACK TO TITLE SCREEN & TUTORIAL TOGGLE', color: PALETTE.textPrimary }],
      };
    }
    if (pointInRect(px, py, extras.helpButton)) {
      return {
        id: 'hangar:help',
        title: 'QUICK CONTROLS',
        badge: '[?]',
        accent: PALETTE.textBlueOption,
        anchor: extras.helpButton,
        lines: [{ text: 'VIEW ALL KEYBINDINGS & AUTO-PAUSE OPTION', color: PALETTE.textPrimary }],
      };
    }
    if (pointInRect(px, py, extras.settingsButton)) {
      return {
        id: 'hangar:settings',
        title: 'VIDEO & AUDIO SETTINGS',
        badge: '[O]',
        accent: PALETTE.autoFireGold,
        anchor: extras.settingsButton,
        lines: [{ text: 'VIEWPORT ZOOM, SCALING, FPS CAP & AUDIO', color: PALETTE.textPrimary }],
      };
    }
    for (const tab of hangar.shipTabs) {
      if (pointInRect(px, py, tab.rect)) {
        const bp = getHullBlueprint(tab.shipId);
        const meta = getPlayerHullMeta(tab.shipId);
        return {
          id: `hangar:tab:${tab.shipId}`,
          title: bp.displayName.toUpperCase(),
          badge: meta.badge,
          accent: meta.accentColor,
          anchor: tab.rect,
          lines: [
            { text: meta.roleTag, color: meta.accentColor },
            { text: meta.summary, color: PALETTE.textPrimary },
          ],
        };
      }
    }
    const hover = getHangarHoverRects(state, layout);
    for (const pill of hover.systemPills) {
      if (pointInRect(px, py, pill.rect)) {
        return buildSystemTooltip(pill.systemId, null, undefined, pill.rect, pill.level);
      }
    }
    for (const row of hover.weaponRows) {
      if (pointInRect(px, py, row.rect)) {
        const wbp = getWeaponBlueprint(row.weaponId);
        const fx = formatWeaponEffects(row.weaponId);
        const lines: TooltipLine[] = [{ text: formatWeaponSummary(row.weaponId), color: PALETTE.autoFireGold }];
        if (fx) lines.push({ text: fx, color: PALETTE.textPrimary });
        return {
          id: `hangar:wpn:${row.weaponId}`,
          title: wbp.displayName.toUpperCase(),
          badge: wbp.family.toUpperCase(),
          accent: PALETTE.batteryAmber,
          anchor: row.rect,
          lines,
        };
      }
    }
    for (const row of hover.crewRows) {
      if (pointInRect(px, py, row.rect)) {
        const spec = SPECIES_SPECS[row.species];
        return {
          id: `hangar:crew:${row.callsign}`,
          title: `${row.callsign.toUpperCase()} (${spec.displayName.toUpperCase()})`,
          badge: `${spec.maxHp} HP`,
          accent: spec.accentColor,
          anchor: row.rect,
          lines: [{ text: SPECIES_SHORT_PASSIVE[row.species] ?? '', color: PALETTE.textPrimary }],
        };
      }
    }
    if (pointInRect(px, py, hangar.fpsButton)) {
      return {
        id: 'hangar:fps',
        title: 'FRAME RATE CAP',
        accent: PALETTE.shieldCyan,
        anchor: hangar.fpsButton,
        lines: [{ text: 'CYCLE 30 / 60 / 90 / 120 / UNCAPPED FPS', color: PALETTE.textPrimary }],
      };
    }
    return null;
  }

  // Top bar (visible in combat, map, tree, store, ship_upgrade, event, victory)
  const shipBtn = getTopBarShipButtonRect(layout);
  if (pointInRect(px, py, shipBtn)) {
    return {
      id: 'top:ship_upgrade',
      title: 'SHIP UPGRADES & CARGO',
      badge: '[U]',
      accent: PALETTE.autoFireGold,
      anchor: shipBtn,
      lines: [
        { text: 'UPGRADE REACTOR, SYSTEMS, VIEW CREW & CARGO', color: PALETTE.textPrimary },
        { text: 'CLICK OR PRESS [U] TO OPEN / CLOSE', color: PALETTE.textBlueOption },
      ],
    };
  }
  const helpBtn = getTopBarHelpButtonRect(layout);
  if (pointInRect(px, py, helpBtn)) {
    return {
      id: 'top:help',
      title: 'QUICK CONTROLS SHEET',
      badge: '[?]',
      accent: PALETTE.textBlueOption,
      anchor: helpBtn,
      lines: [
        { text: 'FULL KEYBINDING GUIDE (PAUSES COMBAT)', color: PALETTE.textPrimary },
        { text: 'CLICK OR PRESS [?] / [F1] TO TOGGLE', color: PALETTE.textBlueOption },
      ],
    };
  }
  const optBtn = getTopBarSettingsButtonRect(layout);
  if (pointInRect(px, py, optBtn)) {
    return {
      id: 'top:settings',
      title: 'VIDEO & AUDIO SETTINGS',
      badge: '[O]',
      accent: PALETTE.autoFireGold,
      anchor: optBtn,
      lines: [
        { text: 'VIEWPORT ZOOM, SCALING, FULLSCREEN & AUDIO', color: PALETTE.textPrimary },
        { text: 'CLICK OR PRESS [O] (PAUSES COMBAT)', color: PALETTE.textBlueOption },
      ],
    };
  }
  const fpsRect = getFpsCapChipRect(layout);
  if (pointInRect(px, py, fpsRect)) {
    return {
      id: 'top:fps',
      title: 'RENDER FPS CAP',
      accent: PALETTE.shieldCyan,
      anchor: fpsRect,
      lines: [{ text: 'CLICK TO CYCLE 30 / 60 / 90 / 120 / MAX', color: PALETTE.textPrimary }],
    };
  }
  for (const chip of getSpeedChipRects(layout)) {
    if (pointInRect(px, py, chip.rect)) {
      return {
        id: `top:speed:${chip.id}`,
        title: chip.id === 'pause' ? 'TACTICAL PAUSE' : `SIM SPEED ${chip.label}`,
        badge: chip.id === 'pause' ? '[SPACE]' : '[ / ]',
        accent: chip.id === 'pause' ? PALETTE.hullWarn : PALETTE.reactorGreen,
        anchor: chip.rect,
        lines: [
          {
            text:
              chip.id === 'pause'
                ? 'FREEZE TIME TO ROUTE POWER, CREW & TARGETS'
                : 'ADJUST FIXED 60HZ SIMULATION SPEED',
            color: PALETTE.textPrimary,
          },
          { text: '[SPACE]: PAUSE  /  [ AND ]: SPEED STEP', color: PALETTE.textBlueOption },
        ],
      };
    }
  }
  const jumpRect = getJumpButtonRect(layout);
  if (pointInRect(px, py, jumpRect)) {
    const ready = canPlayerOpenJumpMap(state);
    const pct = Math.round((state.warpChargeSec / Math.max(1, state.warpChargeRequiredSec)) * 100);
    return {
      id: 'top:jump',
      title: 'HYPERDRIVE JUMP MAP',
      badge: ready ? 'READY' : `${pct}%`,
      accent: ready ? PALETTE.reactorGreen : PALETTE.hullWarn,
      anchor: jumpRect,
      lines: [
        {
          text: ready
            ? 'OPEN SECTOR MAP TO JUMP TO AN ADJACENT BEACON'
            : 'DEFEAT HOSTILE OR FINISH CHARGING TO ESCAPE',
          color: PALETTE.textPrimary,
        },
        { text: 'HOTKEY: [J]  (COSTS 1 FUEL PER JUMP)', color: PALETTE.textBlueOption },
      ],
    };
  }
  const scrapRect = getTopBarScrapClickRect(layout);
  if (pointInRect(px, py, scrapRect)) {
    return {
      id: 'top:scrap',
      title: 'SCRAP SALVAGE',
      badge: String(state.scrap),
      accent: PALETTE.autoFireGold,
      anchor: scrapRect,
      lines: [
        { text: 'SPEND BETWEEN FIGHTS OR AT SECTOR STORES', color: PALETTE.textPrimary },
        { text: 'CLICK OR PRESS [U]: SHIP UPGRADES', color: PALETTE.textBlueOption },
      ],
    };
  }
  if (pointInRect(px, py, layout.topSections.hullPanel)) {
    return {
      id: 'top:hull',
      title: 'HULL INTEGRITY',
      badge: `${state.player.hull}/${state.player.maxHull}`,
      accent: PALETTE.hullGood,
      anchor: layout.topSections.hullPanel,
      lines: [{ text: 'SHIP DESTROYED AT 0. REPAIR AT STORES.', color: PALETTE.textPrimary }],
    };
  }
  if (pointInRect(px, py, layout.topSections.shieldPanel)) {
    return {
      id: 'top:shields',
      title: 'SHIELD BARRIERS',
      badge: `${state.player.shieldBubbles}/${state.player.maxShieldBubbles}`,
      accent: PALETTE.shieldCyan,
      anchor: layout.topSections.shieldPanel,
      lines: [{ text: 'BLOCKS LASERS & BEAMS. MISSILES PIERCE.', color: PALETTE.textPrimary }],
    };
  }
  if (pointInRect(px, py, layout.topSections.resourcePanel)) {
    return {
      id: 'top:resources',
      title: 'SHIP SUPPLIES & EVADE',
      accent: PALETTE.batteryAmber,
      anchor: layout.topSections.resourcePanel,
      lines: [
        { text: `FUEL: ${state.fuel}  ORDNANCE: ${state.ordnance}  DRONES: ${state.droneParts}`, color: PALETTE.textPrimary },
        { text: `EVADE: ${state.player.dodgePct}% (ROLLED AT SHIELD/BOW CROSS)`, color: PALETTE.reactorGreen },
      ],
    };
  }

  // Only show dock/world tooltips during active bridge view without blocking modals
  if (
    state.mode !== 'combat' ||
    state.victoryReward ||
    state.surrenderOffer ||
    opts.jumpActive
  ) {
    return null;
  }

  // Reactor stack panel
  if (pointInRect(px, py, layout.bottomSections.reactorPanel)) {
    const inStorm = state.hazard === 'ion_storm';
    const effTotal = inStorm ? Math.floor(state.player.reactorTotal / 2) : state.player.reactorTotal;
    return {
      id: 'bot:reactor',
      title: 'MAIN REACTOR',
      badge: `${state.player.reactorFree}/${effTotal} FREE`,
      accent: inStorm ? PALETTE.ionAzure : PALETTE.reactorGreen,
      anchor: layout.bottomSections.reactorPanel,
      lines: [
        {
          text: inStorm
            ? 'ION STORM HALVES REACTOR OUTPUT HERE!'
            : 'POWERS ALL ACTIVE SHIP SYSTEMS INSTANTLY',
          color: inStorm ? PALETTE.ionAzure : PALETTE.textPrimary,
        },
        { text: 'R-CLICK A SYSTEM TO FREE PWR  /  [U] UPG', color: PALETTE.textBlueOption },
      ],
    };
  }

  // Active system columns & floating activation chips
  for (const col of getActiveSystemColumnRects(state.player, layout)) {
    if (col.actionRect && pointInRect(px, py, col.actionRect)) {
      const chipHints: Partial<Record<SystemId, { readonly title: string; readonly key: string; readonly desc: string }>> = {
        cloaking: { title: 'ENGAGE CLOAK', key: '[C]', desc: '+60% EVADE & PAUSES ENEMY WEAPON CHARGE' },
        teleporter: { title: 'TELEPORT SEND', key: '[T]', desc: 'BEAM FRIENDLY CREW TO AN ENEMY ROOM' },
        hacking: { title: 'HACKING POD', key: '[K]', desc: 'LAUNCH POD (-1 DRN) OR PULSE LATCHED ROOM' },
        mind_control: { title: 'MIND CONTROL', key: '[N]', desc: 'CONVERT 1 ENEMY OR CLEANSE AN ALLY' },
      };
      const info = chipHints[col.systemId];
      if (info) {
        return {
          id: `act:${col.systemId}`,
          title: info.title,
          badge: info.key,
          accent: PALETTE.textBlueOption,
          anchor: col.actionRect,
          lines: [{ text: info.desc, color: PALETTE.textPrimary }],
        };
      }
    }
    if (col.secondaryActionRect && pointInRect(px, py, col.secondaryActionRect) && col.systemId === 'teleporter') {
      return {
        id: 'act:teleporter_recall',
        title: 'TELEPORT RECALL',
        badge: '[G]',
        accent: PALETTE.textBlueOption,
        anchor: col.secondaryActionRect,
        lines: [{ text: 'RETRIEVE ALLIED BOARDERS (EVEN WALKING)', color: PALETTE.textPrimary }],
      };
    }
    if (pointInRect(px, py, col.rect)) {
      const sys = state.player.systems.find((s) => s.id === col.systemId);
      return buildSystemTooltip(col.systemId, state.player, sys, col.rect);
    }
  }

  // Backup Battery floating button
  const batRect = getBatteryButtonRect(state.player, layout);
  if (batRect && pointInRect(px, py, batRect)) {
    const batSys = state.player.systems.find((s) => s.id === 'backup_battery');
    return buildSystemTooltip('backup_battery', state.player, batSys, batRect);
  }

  // Prism Lockdown banner
  const lockRect = getPrismLockdownBannerRect(state, layout);
  if (lockRect && pointInRect(px, py, lockRect)) {
    return {
      id: 'act:prism_lock',
      title: 'PRISM STASIS SEAL',
      badge: '[L]',
      accent: '#7be0ff',
      anchor: lockRect,
      lines: [
        { text: 'SEALS PRISM CREW ROOM FOR 12S (50S CD)', color: PALETTE.textPrimary },
        { text: 'BLOCKS ALL MOVEMENT & BREACH LOSS', color: PALETTE.textBlueOption },
      ],
    };
  }

  // Bottom subsystems column icons
  for (const sub of getSubsystemColumnRects(state.player, layout)) {
    if (pointInRect(px, py, sub.rect)) {
      const sys = state.player.systems.find((s) => s.id === sub.systemId);
      return buildSystemTooltip(sub.systemId, state.player, sys, sub.rect);
    }
  }

  // Weapon tray slots + AUTO / SYNC
  const wTray = getWeaponTrayRects(layout);
  for (let i = 0; i < wTray.slots.length; i += 1) {
    const slotRect = wTray.slots[i]!;
    if (!pointInRect(px, py, slotRect)) continue;
    const slot = state.player.weapons[i];
    if (!slot) {
      return {
        id: `wpn:empty:${i}`,
        title: `WEAPON BAY ${i + 1} (EMPTY)`,
        accent: PALETTE.ironLight,
        anchor: slotRect,
        lines: [{ text: 'BUY AT STORES OR MOUNT CARGO VIA [U]', color: PALETTE.textMuted }],
      };
    }
    const wbp = getWeaponBlueprint(slot.blueprintId);
    const fx = formatWeaponEffects(slot.blueprintId);
    const flags: string[] = [];
    if (slot.autoFire) flags.push('AUTO:ON');
    if (slot.volleySyncGroup !== null) flags.push(`SYNC:G${slot.volleySyncGroup}`);
    if (slot.targetRoomId !== null) flags.push('TARGET LOCKED');
    const lines: TooltipLine[] = [
      { text: formatWeaponSummary(slot.blueprintId, slot.effectiveCooldownSec), color: PALETTE.autoFireGold },
    ];
    if (fx) lines.push({ text: fx, color: PALETTE.textPrimary });
    if (flags.length > 0) lines.push({ text: flags.join('  '), color: PALETTE.volleyLinkViolet });
    lines.push({ text: `CLICK / [${i + 1}]: ARM   R-CLICK: DEPWR`, color: PALETTE.textBlueOption });
    lines.push({ text: 'CTRL+CLICK: AUTO   SHIFT+CLICK: SYNC', color: PALETTE.textBlueOption });
    return {
      id: `wpn:${i}:${slot.blueprintId}`,
      title: wbp.displayName.toUpperCase(),
      badge: slot.powered ? 'ONLINE' : 'OFF',
      accent: slot.powered ? PALETTE.batteryAmber : PALETTE.ironLight,
      anchor: slotRect,
      lines,
    };
  }
  if (pointInRect(px, py, wTray.autoButton)) {
    return {
      id: 'wpn:auto',
      title: 'GLOBAL AUTO-FIRE',
      badge: state.globalAutoFire ? 'ON [V]' : 'OFF [V]',
      accent: PALETTE.autoFireGold,
      anchor: wTray.autoButton,
      lines: [
        { text: 'KEEP FIRING LOCKED WEAPONS AUTOMATICALLY', color: PALETTE.textPrimary },
        { text: 'CTRL+CLICK A WEAPON FOR PER-SLOT AUTO', color: PALETTE.textBlueOption },
      ],
    };
  }
  if (pointInRect(px, py, wTray.syncButton)) {
    return {
      id: 'wpn:sync',
      title: 'VOLLEY-SYNC LINK',
      accent: PALETTE.volleyLinkViolet,
      anchor: wTray.syncButton,
      lines: [
        { text: 'HOLDS READY WEAPONS TO PIERCE SHIELDS AS ONE', color: PALETTE.textPrimary },
        { text: 'CLICK: LINK ALL  /  SHIFT+CLICK: PER-SLOT', color: PALETTE.textBlueOption },
      ],
    };
  }

  // Drone tray slots
  const dRects = getDroneTrayRects(layout);
  for (let i = 0; i < dRects.length; i += 1) {
    const r = dRects[i]!;
    if (!pointInRect(px, py, r)) continue;
    const slot = state.player.drones[i];
    if (!slot) {
      return {
        id: `drn:empty:${i}`,
        title: `DRONE BAY ${i + 1} (EMPTY)`,
        accent: PALETTE.ironLight,
        anchor: r,
        lines: [{ text: 'INSTALL DRONE CONTROL & SCHEMATICS AT STORES', color: PALETTE.textMuted }],
      };
    }
    const dbp = getDroneBlueprint(slot.blueprintId);
    return {
      id: `drn:${i}:${slot.blueprintId}`,
      title: dbp.displayName.toUpperCase(),
      badge: slot.powered ? 'ACTIVE' : `PWR ${dbp.power}`,
      accent: PALETTE.shieldCyan,
      anchor: r,
      lines: [
        { text: `ROLE: ${dbp.role.replace(/_/g, ' ').toUpperCase()}  (-1 DRONE PART DEPLOY)`, color: PALETTE.textPrimary },
        { text: `CLICK / [${i + 5}]: TOGGLE   R-CLICK: DEPWR`, color: PALETTE.textBlueOption },
      ],
    };
  }

  // Airlock VENT / SEAL buttons
  const airBtns = getAirlockControlRects(layout);
  if (pointInRect(px, py, airBtns.openAll)) {
    return {
      id: 'door:open_all',
      title: 'OPEN ALL & VENT',
      badge: '[Z]',
      accent: PALETTE.deckAirlock,
      anchor: airBtns.openAll,
      lines: [
        { text: 'OPENS DOORS & AIRLOCKS TO DRAIN O2 / FIRES', color: PALETTE.textPrimary },
        { text: '[Z]: INTERIOR  [SHIFT+Z]: +AIRLOCKS  [X]: SEAL', color: PALETTE.textBlueOption },
      ],
    };
  }
  if (pointInRect(px, py, airBtns.closeAll)) {
    return {
      id: 'door:close_all',
      title: 'SEAL ALL DOORS',
      badge: '[X]',
      accent: PALETTE.shieldCyan,
      anchor: airBtns.closeAll,
      lines: [
        { text: 'CLOSES ALL INTERIOR DOORS & OUTER AIRLOCKS', color: PALETTE.textPrimary },
        { text: 'RESTORES PRESSURIZED ATMOSPHERE', color: PALETTE.textBlueOption },
      ],
    };
  }

  // Left crew rail: Battle Station buttons & Crew portrait cards
  const stBtns = getCrewStationButtonRects(layout);
  if (pointInRect(px, py, stBtns.save)) {
    return {
      id: 'crew:save_stations',
      title: 'SAVE BATTLE STATIONS',
      badge: '[ENTER]',
      accent: PALETTE.reactorGreen,
      anchor: stBtns.save,
      lines: [{ text: 'MEMORIZE CURRENT CREW ROOM ASSIGNMENTS', color: PALETTE.textPrimary }],
    };
  }
  if (pointInRect(px, py, stBtns.recall)) {
    return {
      id: 'crew:recall_stations',
      title: 'RECALL BATTLE STATIONS',
      badge: '[R]',
      accent: PALETTE.shieldCyan,
      anchor: stBtns.recall,
      lines: [{ text: 'ORDER ALL CREW BACK TO SAVED POSTS', color: PALETTE.textPrimary }],
    };
  }
  const owned = getAllOwnedPlayerCrew(state);
  for (const card of getCrewCardRects(state, layout)) {
    if (pointInRect(px, py, card.rect)) {
      const crew = owned.find((c) => c.id === card.crewId);
      if (crew) return buildCrewTooltip(crew, card.rect, 'crew_card');
    }
  }

  // Hovered deck door / airlock
  if (opts.hoveredDoorId !== null) {
    const bp = getHullBlueprint(state.player.blueprintId);
    const dBp = bp.doors.find((d) => d.id === opts.hoveredDoorId);
    const dSt = state.player.doors.find((d) => d.id === opts.hoveredDoorId);
    if (dBp && dSt) {
      const status = dSt.stasisLocked ? 'STASIS' : dSt.hackLocked ? 'HACKED' : dSt.open ? 'OPEN' : 'CLOSED';
      return {
        id: `door:${dBp.id}`,
        title: dBp.isAirlock ? 'OUTER AIRLOCK' : 'INTERIOR DOOR',
        badge: status,
        accent: dBp.isAirlock ? PALETTE.deckAirlock : PALETTE.shieldCyan,
        anchor: { x: px - 6, y: py - 6, w: 12, h: 12 },
        lines: [
          {
            text: dBp.isAirlock
              ? 'VENTS ROOM O2 TO VACUUM - EXTINGUISHES FIRES'
              : `EQUALIZES O2 WHEN OPEN (DOOR LVL ${getEffectiveDoorLevel(state.player)})`,
            color: PALETTE.textPrimary,
          },
          { text: 'CLICK: TOGGLE  /  [Z] OPEN  /  [X] CLOSE', color: PALETTE.textBlueOption },
        ],
      };
    }
  }

  // Hovered player crew directly standing on deck
  const deckCrewId = hitTestPlayerCrewOnDeck(state.player, px, py, shifts.player);
  if (deckCrewId && state.selectedWeaponSlot === null) {
    const crew = state.player.crew.find((c) => c.id === deckCrewId);
    if (crew) {
      return buildCrewTooltip(
        crew,
        {
          x: Math.round(crew.pos.x + shifts.player.x) - 10,
          y: Math.round(crew.pos.y + shifts.player.y) - 22,
          w: 20,
          h: 24,
        },
        'crew_deck',
      );
    }
  }

  // Hovered player room
  if (opts.hoveredPlayerRoomId !== null) {
    const bp = getHullBlueprint(state.player.blueprintId);
    const rBp = bp.rooms.find((r) => r.id === opts.hoveredPlayerRoomId);
    const rSt = state.player.rooms.find((r) => r.id === opts.hoveredPlayerRoomId);
    if (rBp && rSt) {
      const rect = getRoomRectPx(state.player.originX + shifts.player.x, state.player.originY + shifts.player.y, rBp);
      const sysSpec = rBp.systemId ? SYSTEM_PARITY_TABLE[rBp.systemId] : null;
      const sysSt = rBp.systemId ? state.player.systems.find((s) => s.id === rBp.systemId) : undefined;
      const hasFire = rSt.tiles.some((t) => t.fire > 0);
      const hasBreach = rSt.tiles.some((t) => t.breach > 0);
      const o2 = Math.round(rSt.oxygenPct);
      const lines: TooltipLine[] = [];
      if (sysSpec && rBp.systemId) {
        lines.push({ text: describeSystemEffect(rBp.systemId, state.player, sysSt), color: PALETTE.textPrimary });
      }
      if (hasFire || hasBreach) {
        lines.push({
          text: `${hasFire ? 'FIRE! VENT O2 OR SEND CREW ' : ''}${hasBreach ? 'BREACH! SEND CREW' : ''}`.trim(),
          color: PALETTE.fireOrange,
        });
      }
      lines.push({
        text:
          state.selectedCrewIds.length > 0
            ? 'CLICK / R-CLICK: MOVE SELECTED CREW HERE'
            : 'SELECT A CREW MEMBER FIRST TO MOVE HERE',
        color: PALETTE.textBlueOption,
      });
      return {
        id: `room:p:${rBp.id}`,
        title: sysSpec ? `${sysSpec.label.toUpperCase()} ROOM` : 'DECK CORRIDOR',
        badge: `O2 ${o2}%`,
        accent: hasFire ? PALETTE.fireOrange : o2 < 25 ? PALETTE.o2LowTint : PALETTE.ironHighlight,
        anchor: rect,
        lines,
      };
    }
  }

  // Hovered enemy room
  if (opts.hoveredEnemyRoomId !== null && state.enemy) {
    const bp = getHullBlueprint(state.enemy.blueprintId);
    const rBp = bp.rooms.find((r) => r.id === opts.hoveredEnemyRoomId);
    const rSt = state.enemy.rooms.find((r) => r.id === opts.hoveredEnemyRoomId);
    if (rBp && rSt) {
      const rect = getRoomRectPx(state.enemy.originX + shifts.enemy.x, state.enemy.originY + shifts.enemy.y, rBp);
      const sysSpec = rBp.systemId ? SYSTEM_PARITY_TABLE[rBp.systemId] : null;
      const sysSt = rBp.systemId ? state.enemy.systems.find((s) => s.id === rBp.systemId) : undefined;
      const lines: TooltipLine[] = [];
      if (rSt.visibleToPlayer && sysSpec && sysSt) {
        lines.push({
          text: `SYSTEM LVL ${sysSt.level - sysSt.damage}/${sysSt.level}  O2 ${Math.round(rSt.oxygenPct)}%`,
          color: PALETTE.textPrimary,
        });
      } else if (!rSt.visibleToPlayer) {
        lines.push({ text: 'INTERIOR HIDDEN (UPGRADE SENSORS TO L2)', color: PALETTE.textMuted });
      }
      lines.push({
        text:
          state.selectedWeaponSlot !== null
            ? `CLICK: LOCK WEAPON ${state.selectedWeaponSlot + 1} ON THIS ROOM`
            : 'PRESS [1-4] OR CLICK TO TARGET ROOM',
        color: PALETTE.readyHot,
      });
      return {
        id: `room:e:${rBp.id}`,
        title: sysSpec ? `ENEMY ${sysSpec.label.toUpperCase()}` : 'ENEMY COMPARTMENT',
        accent: PALETTE.readyHot,
        anchor: rect,
        lines,
      };
    }
  }

  return null;
}

export function drawHoverTooltip(
  ctx: CanvasRenderingContext2D,
  tip: HoverTooltipSpec,
  layout: HudLayoutSpec = HUD_LAYOUT,
): void {
  const W = layout.viewport.w;
  const H = layout.viewport.h;
  const padX = 7;
  const padY = 6;
  const lineH = PIXEL_FONT_LINE_HEIGHT;
  const titleW = measurePixelText(tip.title);
  const badgeW = tip.badge ? measurePixelText(tip.badge) + 10 : 0;
  let contentW = titleW + badgeW;
  for (const line of tip.lines) {
    contentW = Math.max(contentW, measurePixelText(line.text));
  }
  const w = Math.min(W - 6, Math.max(92, contentW + padX * 2));
  const h = padY * 2 + 8 + tip.lines.length * lineH + 1;

  const anchorCx = tip.anchor.x + Math.floor(tip.anchor.w / 2);
  let x = Math.round(anchorCx - w / 2);
  x = Math.max(3, Math.min(W - w - 3, x));

  // Prefer sitting above anchor for bottom controls, below anchor for top controls
  const preferBelow = tip.anchor.y < 96;
  let y = preferBelow ? tip.anchor.y + tip.anchor.h + 5 : tip.anchor.y - h - 5;
  if (y < 3) {
    y = tip.anchor.y + tip.anchor.h + 5;
  }
  if (y + h > H - 3) {
    y = tip.anchor.y - h - 5;
  }
  y = Math.max(3, Math.min(H - h - 3, y));

  // Crisp hard pixel drop shadow + 2px #000 ink border + 1px beveled iron interior
  ctx.fillStyle = PALETTE.ink;
  ctx.fillRect(x + 2, y + 2, w, h);
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#121925';
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  ctx.fillStyle = tip.accent;
  ctx.fillRect(x + 2, y + 2, w - 4, 1);
  ctx.fillStyle = PALETTE.ironLight;
  ctx.fillRect(x + 2, y + 3, 1, h - 5);
  ctx.fillStyle = PALETTE.ironDark;
  ctx.fillRect(x + 2, y + h - 3, w - 4, 1);
  ctx.fillRect(x + w - 3, y + 3, 1, h - 5);

  drawPixelText(ctx, tip.title, x + padX, y + padY, PALETTE.textPrimary, true);
  if (tip.badge) {
    const bw = measurePixelText(tip.badge);
    drawPixelText(ctx, tip.badge, x + w - padX - bw, y + padY, tip.accent, true);
  }
  ctx.fillStyle = '#243042';
  ctx.fillRect(x + padX, y + padY + 7, w - padX * 2, 1);

  tip.lines.forEach((line, idx) => {
    drawPixelText(ctx, line.text, x + padX, y + padY + 10 + idx * lineH, line.color, true);
  });
}
