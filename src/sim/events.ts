/**
 * IRON VECTOR (`krunked-ftl`) — Clean-Room Augments, Event Catalog, Blue-Option Evaluator
 * & Mid-Fight Surrender / Slaver Dilemma Generator.
 *
 * 100% original sci-fi prose and identifiers. Strictly headless pure TS (imports only
 * `../contracts` and sibling `src/sim/*`).
 */

import {
  SECTOR_ECONOMY_SPEC,
  SPECIES_SPECS,
  matchBlueOption,
  type BlueOptionMatchResult,
  type BlueOptionQuerySubject,
  type BlueOptionRequirement,
  type DifficultyId,
  type HazardKind,
  type ShipRenderSnapshot,
  type SimRngState,
  type SpeciesId,
} from '../contracts';
import { getDroneBlueprint, getWeaponBlueprint } from './blueprints';
import { nextInt } from './rng';

export const LONG_RANGE_SCANNER_ID = 'long_range_scanner' as const;

export interface AugmentSpec {
  readonly id: string;
  readonly displayName: string;
  readonly shortCode: string;
  readonly scrapCost: number;
  readonly summary: string;
}

export const AUGMENT_CATALOG: readonly AugmentSpec[] = [
  {
    id: LONG_RANGE_SCANNER_ID,
    displayName: 'Long-Range Scanner',
    shortCode: 'LRS',
    scrapCost: 30,
    summary: 'REVEALS SHIPS & HAZARDS ON ADJACENT BEACONS',
  },
  {
    id: 'salvage_arm',
    displayName: 'Salvage Grapple Arm',
    shortCode: 'SLV',
    scrapCost: 50,
    summary: '+10% SCRAP FROM COMBAT VICTORIES',
  },
  {
    id: 'autoload_bus',
    displayName: 'Autoloader Relay',
    shortCode: 'RLY',
    scrapCost: 40,
    summary: 'AUXILIARY WEAPON CAPACITOR LINK',
  },
  {
    id: 'capacitor_cell',
    displayName: 'Shield Capacitor',
    shortCode: 'CAP',
    scrapCost: 45,
    summary: 'REINFORCED BARRIER REGULATOR BANK',
  },
  {
    id: 'bulkhead_plate',
    displayName: 'Composite Plating',
    shortCode: 'PLT',
    scrapCost: 55,
    summary: 'ABLATIVE INNER-HULL BRACING',
  },
];

const AUGMENT_BY_ID: ReadonlyMap<string, AugmentSpec> = new Map(
  AUGMENT_CATALOG.map((a) => [a.id, a]),
);

export function getAugmentSpec(id: string): AugmentSpec {
  return AUGMENT_BY_ID.get(id) ?? AUGMENT_CATALOG[0]!;
}

export type EventCategory = 'friendly' | 'hostile' | 'nebula' | 'distress' | 'quest' | 'special';
export type RewardTier = 'none' | 'low' | 'medium' | 'high';

export interface EventRewardGrant {
  readonly scrapTier?: RewardTier;
  readonly scrapDelta?: number;
  readonly fuelDelta?: number;
  readonly ordnanceDelta?: number;
  readonly dronePartsDelta?: number;
  readonly hullDelta?: number;
  readonly grantWeaponId?: string;
  readonly grantDroneId?: string;
  readonly grantAugmentId?: string;
  readonly grantCrewSpecies?: SpeciesId;
  readonly markQuest?: boolean;
  readonly delayPursuitJumps?: number;
}

export interface EventCombatTrigger {
  readonly hullId: string;
  readonly hazardOverride?: HazardKind;
  readonly isSlaver?: boolean;
  readonly enemyStartShieldPenalty?: boolean;
  readonly enemyStartHullPenalty?: number;
}

export interface EventChoiceOutcome {
  readonly resultText: string;
  readonly reward?: EventRewardGrant;
  readonly combat?: EventCombatTrigger;
  readonly openStore?: boolean;
  readonly openSectorTree?: boolean;
  readonly triggerVictoryPreview?: boolean;
}

export interface EventChoiceSpec {
  readonly id: string;
  readonly label: string;
  readonly requirement?: BlueOptionRequirement;
  readonly outcome: EventChoiceOutcome;
}

export interface EventNodeSpec {
  readonly id: string;
  readonly category: EventCategory;
  readonly title: string;
  readonly body: readonly string[];
  readonly hasShipContact: boolean;
  readonly choices: readonly EventChoiceSpec[];
}

export interface ResolvedEventChoice {
  readonly index: number;
  readonly id: string;
  readonly label: string;
  readonly isBlue: boolean;
  readonly eligible: boolean;
  readonly badgeText: string | null;
}

export interface ActiveEventState {
  readonly eventId: string;
  readonly category: EventCategory;
  readonly title: string;
  readonly body: readonly string[];
  readonly choices: readonly ResolvedEventChoice[];
  readonly resolvedText: string | null;
  readonly rewardSummary: string | null;
  readonly pendingCombat: EventCombatTrigger | null;
  readonly pendingStore: boolean;
  readonly pendingSectorTree: boolean;
  readonly pendingVictoryPreview: boolean;
}

export interface SurrenderOfferState {
  readonly enemyName: string;
  readonly isSlaver: boolean;
  readonly hailLines: readonly string[];
  readonly scrap: number;
  readonly fuel: number;
  readonly ordnance: number;
  readonly droneParts: number;
  readonly bonusWeaponId: string | null;
  readonly bonusDroneId: string | null;
  readonly bonusAugmentId: string | null;
  readonly captiveSpecies: SpeciesId | null;
  readonly captiveCallsign: string | null;
  readonly ransomScrap: number;
}

export const BLUE_OPTION_SHOWCASE_EVENT_ID = 'blue_option_showcase' as const;
export const SECTOR_8_EXIT_HOOK_EVENT_ID = 'citadel_exit_wave2d_hook' as const;

export const EVENT_CATALOG: readonly EventNodeSpec[] = [
  // ---- Special showcase & Wave 2D Citadel Exit Hook ----
  {
    id: BLUE_OPTION_SHOWCASE_EVENT_ID,
    category: 'special',
    title: 'DERELICT RELAY CITADEL',
    body: [
      'A CONCORD ARCHIVE RING DRIFTS SILENTLY INSIDE A DEBRIS CORONA.',
      'SEALED SUPPLY VAULTS PULSE BEHIND JAMMED CLAMPS AND STATIC.',
      'SPECIALIZED CREW, SYSTEMS, OR INSTALLED GEAR UNLOCK SAFE LINES.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'blue_vexil',
        label: 'SEND ARTISAN SYNTH TO BRIDGE THE LOCKED VAULT CONDUIT.',
        requirement: { kind: 'crew_species', species: 'vexil' },
        outcome: {
          resultText: 'YOUR VEXIL BYPASSES THREE FUSED RELAYS AND RECOVERS FULL ARCHIVE CRATES.',
          reward: { scrapTier: 'high', dronePartsDelta: 2, fuelDelta: 2 },
        },
      },
      {
        id: 'blue_sensors',
        label: 'SWEEP SHIELDED TELEMETRY BAY FOR HIDDEN CACHE CORRIDORS.',
        requirement: { kind: 'system_level', systemId: 'sensors', minLevel: 2 },
        outcome: {
          resultText: 'LEVEL-2 SENSORS PINPOINT AN INTACT ARMORY LOCKER AND MARK A QUEST BEACON.',
          reward: { scrapTier: 'high', ordnanceDelta: 2, markQuest: true },
        },
      },
      {
        id: 'blue_laser',
        label: 'PULSE-CUT THE FROZEN DOCKING COLLAR WITH MOUNTED LASER.',
        requirement: { kind: 'weapon_tag', tag: 'laser' },
        outcome: {
          resultText: 'A PRECISION BURST SHEARS THE LATCH CLEANLY WITHOUT DETONATING FUEL PODS.',
          reward: { scrapTier: 'medium', fuelDelta: 3, hullDelta: 2 },
        },
      },
      {
        id: 'blue_drone',
        label: 'ORBIT DEFENSE DRONE TO DEFLECT SHRAPNEL DURING SALVAGE.',
        requirement: { kind: 'drone_role', role: 'defense' },
        outcome: {
          resultText: 'POINT-DEFENSE SHREDS DRIFTING FRAGMENTS WHILE CREW HAULS REACTOR ALLOY.',
          reward: { scrapTier: 'high', fuelDelta: 1, grantWeaponId: 'anvil_cannon_1' },
        },
      },
      {
        id: 'blue_lrs',
        label: 'DECRYPT ENCRYPTED FLEET CORRIDOR KEYS FOR DELAYED PURSUIT.',
        requirement: { kind: 'augment_id', augmentId: LONG_RANGE_SCANNER_ID },
        outcome: {
          resultText: 'SPOOFED TRANSPONDER SIGNALS STALL THE DIRECTORATE VANGUARD BY ONE JUMP.',
          reward: { scrapTier: 'medium', delayPursuitJumps: 1, dronePartsDelta: 1 },
        },
      },
      {
        id: 'std_dock',
        label: 'PULL LOOSE OUTER PLATING AND LEAVE BEFORE DRIFT CLOSES.',
        outcome: {
          resultText: 'YOUR CREW STRIPS MODEST SALVAGE FROM THE EXTERNAL TRUSS AND BREAKS FREE.',
          reward: { scrapTier: 'low', fuelDelta: 1 },
        },
      },
    ],
  },
  {
    id: SECTOR_8_EXIT_HOOK_EVENT_ID,
    category: 'special',
    title: 'CITADEL ANCHOR // DEFENSE PERIMETER',
    body: [
      'YOUR CRUISER LOCKS ONTO THE FINAL SECTOR 8 CITADEL HEADQUARTERS.',
      'THE SOVEREIGN DREADNOUGHT BREAKS THROUGH THE OUTER RING ON AN ATTACK VECTOR.',
      'DESTROY ALL THREE PHASES BEFORE THE CITADEL ANCHOR FALLS.',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'engage_flagship_phase_1',
        label: 'INTERCEPT THE SOVEREIGN DREADNOUGHT [ENGAGE PHASE 1].',
        outcome: {
          resultText: 'WEAPONS HOT. ALL BATTERIES LOCKING ONTO SOVEREIGN DREADNOUGHT PHASE 1.',
          combat: { hullId: 'flagship_phase_1' },
        },
      },
      {
        id: 'hold_sector8',
        label: 'HOLD POSITION AND CONTINUE PATROLLING SECTOR 8 BEACONS.',
        outcome: {
          resultText: 'HELM HOLDS STATION ALONG THE OUTER CITADEL RING.',
        },
      },
    ],
  },

  // ---- FRIENDLY (4) ----
  {
    id: 'friendly_relay_outpost',
    category: 'friendly',
    title: 'CONCORD RELAY OUTPOST',
    body: [
      'AN AUTOMATED LISTENING POST BROADCASTS A FRACTURED CHECKSUM.',
      'CIVILIAN ENGINEERS WAVE FROM A LIT SERVICE GANTRY.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'vexil_patch',
        label: 'REBUILD THE RELAY MATRIX USING VEXIL DIAGNOSTICS.',
        requirement: { kind: 'crew_species', species: 'vexil' },
        outcome: {
          resultText: 'SIGNAL CLARITY HITS 100%. THE WARDENS TRANSFER EXTRA SCRAP AND CHARTS.',
          reward: { scrapTier: 'high', fuelDelta: 2, markQuest: true },
        },
      },
      {
        id: 'sensors_align',
        label: 'CALIBRATE SUBSPACE DISHES WITH IMPROVED SENSORS.',
        requirement: { kind: 'system_level', systemId: 'sensors', minLevel: 2 },
        outcome: {
          resultText: 'YOUR SENSOR ARRAY LOCKS THE CARRIER WAVE. THEY GIFT LONG-RANGE INTEL.',
          reward: { scrapTier: 'medium', dronePartsDelta: 1, hullDelta: 3 },
        },
      },
      {
        id: 'trade_fuel',
        label: 'DONATE 2 FUEL CELLS TO RESTART THEIR GENERATOR.',
        requirement: { kind: 'min_resource', resource: 'fuel', amount: 2 },
        outcome: {
          resultText: 'BACKUP TURBINES ROAR ONLINE. GRATEFUL CREW PAYS WELL IN SCRAP.',
          reward: { fuelDelta: -2, scrapTier: 'high', ordnanceDelta: 1 },
        },
      },
      {
        id: 'move_on',
        label: 'EXCHANGE ROUTINE GREETINGS AND CHARGE JUMP COILS.',
        outcome: {
          resultText: 'THE OUTPOST HANDS OVER A SPARE FUEL CANISTER FOR THE ROAD.',
          reward: { fuelDelta: 1, scrapTier: 'low' },
        },
      },
    ],
  },
  {
    id: 'friendly_research_ark',
    category: 'friendly',
    title: 'DRIFTING BIO-SURVEY ARK',
    body: [
      'A GLASS-DOMED CONCORD VESSEL REQUESTS QUARANTINE ASSISTANCE.',
      'HALF ITS STAFF IS FEVERISH AFTER CATALOGING FRONTIER SPORES.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'medbay_cure',
        label: 'SYNTHESIZE BROAD-SPECTRUM ANTISERUM IN UPGRADED MEDBAY.',
        requirement: { kind: 'system_level', systemId: 'medbay', minLevel: 2 },
        outcome: {
          resultText: 'YOUR MEDBAY STABILIZES THE WARD. A GRATEFUL SPECIALIST SIGNS ON.',
          reward: { scrapTier: 'medium', grantCrewSpecies: 'mycel', fuelDelta: 1 },
        },
      },
      {
        id: 'aether_sterilize',
        label: 'STERILIZE AIR DUCTS WITH AN AETHER VOLTAIC PULSE.',
        requirement: { kind: 'crew_species', species: 'aether' },
        outcome: {
          resultText: 'CONTROLLED ARC SWEEPS NEUTRALIZE THE PATHOGEN IN SECONDS.',
          reward: { scrapTier: 'high', hullDelta: 4 },
        },
      },
      {
        id: 'drop_supplies',
        label: 'JETTISON SEALED RATIONS AND STANDBY AT SAFE RANGE.',
        outcome: {
          resultText: 'THE MEDIC THANKS YOU OVER COMMS AND SENDS MODEST SALVAGE CREDIT.',
          reward: { scrapTier: 'low', fuelDelta: 1 },
        },
      },
    ],
  },
  {
    id: 'friendly_freighter_convoy',
    category: 'friendly',
    title: 'GUILD ORE CONVOY',
    body: [
      'THREE BULK HAULERS HOLD SHORT OF A GRAVITY SHEAR CORRIDOR.',
      'THEIR CONVOY MASTER SEEKS AN ESCORT VECTOR THROUGH THE BELT.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'pilot_lead',
        label: 'THREAD THE SHEAR LANE AT POINT WITH UPGRADED PILOTING.',
        requirement: { kind: 'system_level', systemId: 'piloting', minLevel: 2 },
        outcome: {
          resultText: 'FLAWLESS BURNS CLEAR EVERY BARGE. THE GUILD SHARES TOP-GRADE ALLOY.',
          reward: { scrapTier: 'high', fuelDelta: 2, ordnanceDelta: 1 },
        },
      },
      {
        id: 'lrs_route',
        label: 'PLOT A LOW-DENSITY ARC USING LONG-RANGE SCANNERS.',
        requirement: { kind: 'augment_id', augmentId: LONG_RANGE_SCANNER_ID },
        outcome: {
          resultText: 'YOU BYPASS THE GRAVITY WELL ENTIRELY AND RECEIVE A BONUS SCHEMATIC.',
          reward: { scrapTier: 'medium', grantDroneId: 'defense_1' },
        },
      },
      {
        id: 'open_barter',
        label: 'REQUEST ACCESS TO THEIR QUARTERMASTER HOLD.',
        outcome: {
          resultText: 'THE LEAD FREIGHTER CRACKS ITS TRADING AIRLOCK FOR YOUR CRUISER.',
          openStore: true,
        },
      },
    ],
  },
  {
    id: 'friendly_shipyard_cache',
    category: 'friendly',
    title: 'MOTH-BALLED DRYDOCK',
    body: [
      'A RUSTING CONCORD CRADLE HANGS ANCHORED TO A COLD ASTEROID.',
      'ARMORED WELDING ARMS WAIT BEHIND AN ENCRYPTED LOCKOUT.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'hack_dock',
        label: 'OVERRIDE AUTHENTICATION BUS WITH HACKING SUITE.',
        requirement: { kind: 'system_level', systemId: 'hacking', minLevel: 2 },
        outcome: {
          resultText: 'GANTRIES CYCLE TO LIFE, PATCHING YOUR HULL AND OPENING ORDNANCE RACKS.',
          reward: { hullDelta: 6, scrapTier: 'medium', ordnanceDelta: 2 },
        },
      },
      {
        id: 'repair_drone',
        label: 'LINK REPAIR BOT TO SALVAGE SERVO ACTUATORS.',
        requirement: { kind: 'drone_role', role: 'repair' },
        outcome: {
          resultText: 'YOUR BOT STRIPS SERVICED PLATING AND DRONE CORES FROM THE BAY.',
          reward: { hullDelta: 5, dronePartsDelta: 2, scrapTier: 'low' },
        },
      },
      {
        id: 'pay_refit',
        label: 'FEED 20 SCRAP INTO THE AUTOMATED REPAIR FEEDER.',
        requirement: { kind: 'min_resource', resource: 'scrap', amount: 20 },
        outcome: {
          resultText: 'WELDING ARMS SEAL EIGHT POINTS OF HULL DAMAGE WITH PRECISION.',
          reward: { scrapDelta: -20, hullDelta: 8 },
        },
      },
      {
        id: 'leave_dock',
        label: 'LOG THE COORDINATES AND CONTINUE.',
        outcome: {
          resultText: 'YOU CLAIM A LOOSE REPAIR CRATE AND PLOT THE NEXT JUMP.',
          reward: { hullDelta: 2, scrapTier: 'low' },
        },
      },
    ],
  },

  // ---- HOSTILE (4) ----
  {
    id: 'hostile_slaver_checkpoint',
    category: 'hostile',
    title: 'CORSAIR SLAVER INTERCEPT',
    body: [
      'A SCARRED RAIDER CUTS ACROSS YOUR BOW WITH WEAPONS HOT.',
      '\"PAY THIRTY SCRAP TOLL OR WE CLAIM YOUR DECK HANDS!\"',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'tp_rescue',
        label: 'BEAM CAPTIVES DIRECTLY OUT OF THEIR BRIG MID-HAIL.',
        requirement: { kind: 'system_level', systemId: 'teleporter', minLevel: 2 },
        outcome: {
          resultText: 'SHACKLED PRISONERS MATERIALIZE ON YOUR PAD BEFORE THEIR SHIELDS PEAK!',
          reward: { grantCrewSpecies: 'chitin', scrapTier: 'low' },
          combat: { hullId: 'corsair_raider', isSlaver: true },
        },
      },
      {
        id: 'chitin_bluff',
        label: 'BROADCAST A CHITIN APEX CHALLENGE ON OPEN BAND.',
        requirement: { kind: 'crew_species', species: 'chitin' },
        outcome: {
          resultText: 'THEIR HELMSMAN BLINKS, JETTISONS A CAPTIVE POD, AND BURNS AWAY!',
          reward: { grantCrewSpecies: 'vexil', scrapTier: 'medium', fuelDelta: 1 },
        },
      },
      {
        id: 'fight_slaver',
        label: 'POWER WEAPONS AND LIBERATE THEIR HOLD BY FORCE.',
        outcome: {
          resultText: 'ALARM KLAXONS SOUND AS THE SLAVER ROLLS INTO ATTACK POSITION!',
          combat: { hullId: 'corsair_raider', isSlaver: true },
        },
      },
      {
        id: 'pay_toll',
        label: 'WIRE 30 SCRAP TO AVOID AN ENGAGEMENT.',
        requirement: { kind: 'min_resource', resource: 'scrap', amount: 30 },
        outcome: {
          resultText: 'THE RAIDER SCOOPS THE TRANSFER POD AND SLIPS BEHIND THE MOON.',
          reward: { scrapDelta: -30 },
        },
      },
    ],
  },
  {
    id: 'hostile_raider_ambush',
    category: 'hostile',
    title: 'RAIDER DEBRIS AMBUSH',
    body: [
      'THERMAL SPIKES BLOSSOM BEHIND A SPLIT CARGO BULKHEAD.',
      'A CORSAIR GUNSHIP POWERS UP TO BLOCK YOUR JUMP LANE.',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'lrs_evade',
        label: 'SPOT THE TRAP EARLY WITH LONG-RANGE SCANNERS AND SLIP PAST.',
        requirement: { kind: 'augment_id', augmentId: LONG_RANGE_SCANNER_ID },
        outcome: {
          resultText: 'YOU SKIRT THEIR BLIND CONE AND SCOOP AN UNGUARDED STASH CACHE.',
          reward: { scrapTier: 'medium', fuelDelta: 2 },
        },
      },
      {
        id: 'ion_ambush',
        label: 'FIRE AN OPENING ION DISCHARGE INTO THEIR CAPACITOR RING.',
        requirement: { kind: 'weapon_tag', tag: 'ion' },
        outcome: {
          resultText: 'ARCS RIPPLE OVER THEIR BOW — ENEMY ENTERS COMBAT WITH SHIELDS DOWN!',
          combat: { hullId: 'corsair_raider', enemyStartShieldPenalty: true },
        },
      },
      {
        id: 'engage_raider',
        label: 'ROLL SHIELDS FORWARD AND RETURN FIRE.',
        outcome: {
          resultText: 'BATTLE STATIONS! HOSTILE LOCK CONFIRMED.',
          combat: { hullId: 'corsair_raider' },
        },
      },
    ],
  },
  {
    id: 'hostile_directorate_picket',
    category: 'hostile',
    title: 'DIRECTORATE RECON PICKET',
    body: [
      'A CRIMSON-STRIPED SCOUT SWEEPS THE BEACON FOR CONCORD SIGNATURES.',
      'ITS FORWARD TURRETS TRACK STRAIGHT ONTO YOUR TRANSPONDER.',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'hack_beacon',
        label: 'INJECT FALSE FLEET CREDENTIALS VIA HACKING SUITE.',
        requirement: { kind: 'system_level', systemId: 'hacking', minLevel: 2 },
        outcome: {
          resultText: 'THE PICKET CONFIRMS FRIENDLY STATUS AND DELAYS FLEET TRACKING!',
          reward: { delayPursuitJumps: 1, scrapTier: 'medium' },
        },
      },
      {
        id: 'cloak_slip',
        label: 'ENGAGE CLOAKING FIELD AND DRIFT SILENTLY PAST.',
        requirement: { kind: 'system_level', systemId: 'cloaking', minLevel: 1 },
        outcome: {
          resultText: 'PHASE SHROUD HOLDS. THE PICKET COMPLETES ITS SWEEP BLIND.',
          reward: { fuelDelta: 1 },
        },
      },
      {
        id: 'fight_picket',
        label: 'SILENCE THE SCOUT BEFORE IT REPORTS YOUR VECTOR.',
        outcome: {
          resultText: 'THE DIRECTORATE PICKET SCRAMBLES INTERCEPT SYSTEMS!',
          combat: { hullId: 'directorate_scout' },
        },
      },
    ],
  },
  {
    id: 'hostile_belt_extortion',
    category: 'hostile',
    title: 'IRONCLAD BELT TOLL',
    body: [
      'A HEAVY CORSAIR CRUISER HOLDS THE CLEAR LANE INSIDE DENSE ROCK.',
      'TUMBLING SILICATE SHARDS SPARK OFF ITS OUTER DEFLECTORS.',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'def_drone_break',
        label: 'RUN THE BELT UNDER DEFENSE DRONE COVER.',
        requirement: { kind: 'drone_role', role: 'defense' },
        outcome: {
          resultText: 'YOUR DRONE CARVES A CLEAN CHANNEL, LEAVING THE CRUISER IN YOUR WAKE.',
          reward: { scrapTier: 'low', fuelDelta: 2, ordnanceDelta: 1 },
        },
      },
      {
        id: 'pilot_flank',
        label: 'SLINGSHOT PAST A BOULDER TO CATCH THEM BROADSIDE.',
        requirement: { kind: 'system_level', systemId: 'piloting', minLevel: 2 },
        outcome: {
          resultText: 'A FALLING ROCK CLIPS THEIR STERN BEFORE WEAPONS ENGAGE (-3 HULL)!',
          combat: { hullId: 'corsair_cruiser', hazardOverride: 'asteroids', enemyStartHullPenalty: 3 },
        },
      },
      {
        id: 'fight_belt',
        label: 'BREACH THE ASTEROID RING AND FIGHT.',
        outcome: {
          resultText: 'PROXIMITY ALERTS RING OUT AS ROCKS AND GUNFIRE CONVERGE!',
          combat: { hullId: 'corsair_cruiser', hazardOverride: 'asteroids' },
        },
      },
    ],
  },

  // ---- NEBULA (4) ----
  {
    id: 'nebula_ion_derelict',
    category: 'nebula',
    title: 'ION-SHROUDED HULK',
    body: [
      'LIGHTNING CRACKLES ACROSS A DEAD CRUISER BURIED IN PLUM GAS.',
      'REACTOR OUTPUT DIPS AS STATIC BUILDS ALONG YOUR ANTENNAE.',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'aether_tap',
        label: 'SEND AETHER CREW TO STABILIZE THE SALVAGE BUS.',
        requirement: { kind: 'crew_species', species: 'aether' },
        outcome: {
          resultText: 'UNFAZED BY VOLTAIC ARCS, YOUR AETHER RECOVERS AN INTACT REACTOR CACHE.',
          reward: { scrapTier: 'high', fuelDelta: 2, dronePartsDelta: 1 },
        },
      },
      {
        id: 'sensors_probe',
        label: 'PIERCE THE STATIC ENVELOPE WITH LEVEL-2 SENSORS.',
        requirement: { kind: 'system_level', systemId: 'sensors', minLevel: 2 },
        outcome: {
          resultText: 'YOU SPOT A LURKING RAIDER POWERED DOWN INSIDE AND AVOID ITS ARC.',
          reward: { scrapTier: 'medium', markQuest: true },
        },
      },
      {
        id: 'board_blind',
        label: 'APPROACH CLOSE TO STRIP THE OUTER HULL.',
        outcome: {
          resultText: 'TRAP! AN AMBUSH SHIP IGNITES INSIDE THE ION STORM!',
          combat: { hullId: 'directorate_scout', hazardOverride: 'ion_storm' },
        },
      },
      {
        id: 'skirt_cloud',
        label: 'BACK THRUSTERS AWAY FROM THE STORM CELL.',
        outcome: {
          resultText: 'YOU DRIFT OUT OF STATIC RANGE WITHOUT INCIDENT.',
        },
      },
    ],
  },
  {
    id: 'nebula_spore_signal',
    category: 'nebula',
    title: 'VEIL WHISPER RELAY',
    body: [
      'CHIMING HARMONICS ECHO THROUGH THE NEBULA INTERCOM CHANNELS.',
      'A MYCEL LISTENING BARGE MATERIALIZES OUT OF VIOLET HAZE.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'mycel_commune',
        label: 'ANSWER THE TELEPATHIC GREETING WITH MYCEL CREW.',
        requirement: { kind: 'crew_species', species: 'mycel' },
        outcome: {
          resultText: 'THE VEIL SHARES SECRET JUMP ROUTES AND AN AUGMENT MODULE.',
          reward: { scrapTier: 'high', grantAugmentId: LONG_RANGE_SCANNER_ID },
        },
      },
      {
        id: 'lrs_echo',
        label: 'MAP THE SIGNAL SOURCE WITH LONG-RANGE SCANNERS.',
        requirement: { kind: 'augment_id', augmentId: LONG_RANGE_SCANNER_ID },
        outcome: {
          resultText: 'YOU TRACE THE BEACON TO A HIDDEN SUPPLY STASH AHEAD.',
          reward: { scrapTier: 'medium', markQuest: true, fuelDelta: 2 },
        },
      },
      {
        id: 'trade_veil',
        label: 'DOCK CAUTIOUSLY WITH THE TRADING BARGE.',
        outcome: {
          resultText: 'QUIET MERCHANTS OPEN A GLOWING EXCHANGE LOCK.',
          openStore: true,
        },
      },
    ],
  },
  {
    id: 'nebula_storm_refueler',
    category: 'nebula',
    title: 'STORMBOUND TANKER',
    body: [
      'A CIVILIAN FUEL BARGE LISTS INSIDE A SWIRLING ION EDDY.',
      'MAGNETIC CLAMPS HAVE LOCKED ITS RESERVE TANKS SHUT.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'beam_cut',
        label: 'CARVE THE SEIZED CLAMP PINS WITH MOUNTED BEAM.',
        requirement: { kind: 'weapon_tag', tag: 'beam' },
        outcome: {
          resultText: 'SURGICAL BEAM HEAT FREES FOUR FULL FUEL CELLS AND A BONUS PAYOUT.',
          reward: { fuelDelta: 4, scrapTier: 'medium' },
        },
      },
      {
        id: 'vexil_valve',
        label: 'REWIRE THE PRESSURE MANIFOLD WITH VEXIL CREW.',
        requirement: { kind: 'crew_species', species: 'vexil' },
        outcome: {
          resultText: 'TANK PRESSURE EQUALIZES CLEANLY — FULL REFUELING BONUS GRANTED.',
          reward: { fuelDelta: 3, scrapTier: 'high' },
        },
      },
      {
        id: 'siphon_one',
        label: 'SIPHON WHAT FUEL REMAINS IN THE OUTER HOSE.',
        outcome: {
          resultText: 'YOU RECOVER TWO FUEL CELLS BEFORE THE STATIC SPIKES.',
          reward: { fuelDelta: 2, scrapTier: 'low' },
        },
      },
    ],
  },
  {
    id: 'nebula_pulsar_probe',
    category: 'nebula',
    title: 'PULSAR SHRINE PROBE',
    body: [
      'A SPINNING MAGNETAR CASTS ELECTRIC RINGS ACROSS AN ANCIENT BUOY.',
      'A HOSTILE SCAVENGER MOVES TO CLAIM ITS DATA CORE.',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'prism_shield',
        label: 'SEAL THE DATA CORE IN PRISM STASIS FOR SAFE EXTRACTION.',
        requirement: { kind: 'crew_species', species: 'prism' },
        outcome: {
          resultText: 'YOUR PRISM WARDEN SNATCHES THE CORE CLEANLY BEFORE THE NEXT WAVE.',
          reward: { scrapTier: 'high', grantWeaponId: 'arc_disruptor_2' },
        },
      },
      {
        id: 'pilot_dodge_wave',
        label: 'TIME THE MAGNETAR ROTATION WITH UPGRADED PILOTING.',
        requirement: { kind: 'system_level', systemId: 'piloting', minLevel: 2 },
        outcome: {
          resultText: 'YOU RIDE THE PULSE SHADOW, GRABBING SALVAGE WITHOUT FIGHTING.',
          reward: { scrapTier: 'medium', dronePartsDelta: 2 },
        },
      },
      {
        id: 'contest_pulsar',
        label: 'CONTEST THE BUOY UNDER ACTIVE PULSAR SURGES.',
        outcome: {
          resultText: 'MAGNETIC WARNING! DROP SHIELDS BEFORE EACH PULSAR WAVE!',
          combat: { hullId: 'corsair_raider', hazardOverride: 'pulsar' },
        },
      },
    ],
  },

  // ---- DISTRESS (4) ----
  {
    id: 'distress_burning_habitat',
    category: 'distress',
    title: 'SOS // BURNING HABITAT',
    body: [
      'PLASMA FIRES SWEEP ACROSS A FRONTIER REFINERY PLATFORM.',
      'SURVIVORS HUDDLE INSIDE A SEALED CORE MODULE CALLING FOR HELP.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'basalt_rescue',
        label: 'SEND FIRE-IMMUNE BASALT CREW THROUGH THE BLAZE.',
        requirement: { kind: 'crew_species', species: 'basalt' },
        outcome: {
          resultText: 'YOUR BASALT CARRIES EVERY WORKER OUT UNSCATHED AND RECOVERS BULLION.',
          reward: { scrapTier: 'high', hullDelta: 3, grantCrewSpecies: 'terran' },
        },
      },
      {
        id: 'tp_evac',
        label: 'LOCK TELEPORTER DIRECTLY ONTO THE CORE TRANSPONDERS.',
        requirement: { kind: 'system_level', systemId: 'teleporter', minLevel: 2 },
        outcome: {
          resultText: 'ALL SURVIVORS BEAM CLEAR JUST BEFORE THE REFINERY VENT IGNITES.',
          reward: { scrapTier: 'high', fuelDelta: 2, ordnanceDelta: 2 },
        },
      },
      {
        id: 'medbay_triage',
        label: 'PREPARE UPGRADED MEDBAY FOR SMOKE-INHALATION EVAC.',
        requirement: { kind: 'system_level', systemId: 'medbay', minLevel: 2 },
        outcome: {
          resultText: 'RAPID TRIAGE SAVES THE FOREMAN, WHO SHARES A HIDDEN VAULT BEACON.',
          reward: { scrapTier: 'medium', markQuest: true, fuelDelta: 2 },
        },
      },
      {
        id: 'risky_dock',
        label: 'DOCK BRIEFLY AT THE SCORCHED OUTER RING.',
        outcome: {
          resultText: 'THERMAL BACKDRAFT SCORCHES YOUR BOW (-2 HULL), BUT YOU GRAB SALVAGE.',
          reward: { hullDelta: -2, scrapTier: 'medium', fuelDelta: 1 },
        },
      },
    ],
  },
  {
    id: 'distress_vacuum_tug',
    category: 'distress',
    title: 'SOS // BREACHED COLONY TUG',
    body: [
      'A DEPRESSURIZED ESCORT TUG VENTED ITS MAIN CORRIDOR TO SPACE.',
      'ICE PLUMES STREAM FROM A CRACKED REACTOR COOLANT LINE.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'ferric_seal',
        label: 'SEND VACUUM-PROOF FERRIC CREW TO WELD THE BREACH.',
        requirement: { kind: 'crew_species', species: 'ferric' },
        outcome: {
          resultText: 'REQUIRING ZERO OXYGEN, YOUR FERRIC SEALS THE TEAR IN RECORD TIME.',
          reward: { scrapTier: 'high', fuelDelta: 2, hullDelta: 4 },
        },
      },
      {
        id: 'bot_patch',
        label: 'DEPLOY REPAIR BOT ACROSS THE EXPOSED HULL.',
        requirement: { kind: 'drone_role', role: 'repair' },
        outcome: {
          resultText: 'THE DRONE CLAMPS THE COOLANT PIPE AND RETURNS WITH SPARE PARTS.',
          reward: { scrapTier: 'medium', dronePartsDelta: 2, fuelDelta: 1 },
        },
      },
      {
        id: 'tow_clear',
        label: 'TOW THEIR LIFEBOAT TO THE BEACON BUOY.',
        outcome: {
          resultText: 'THE CREW REWARDS YOUR ESCORT WITH SPARE FUEL AND SCRAP.',
          reward: { scrapTier: 'low', fuelDelta: 2 },
        },
      },
    ],
  },
  {
    id: 'distress_solar_meltdown',
    category: 'distress',
    title: 'SOS // CORONA OBSERVATORY',
    body: [
      'AN OUTPOST SKIMS DANGEROUSLY CLOSE TO A FLARING RED GIANT.',
      'A HOSTILE SCAVENGER IS LOOTING ITS EVACUATION BAYS.',
    ],
    hasShipContact: true,
    choices: [
      {
        id: 'basalt_coolant',
        label: 'DROP BASALT TEAM TO PURGE THE HEAT SINKS FIRST.',
        requirement: { kind: 'crew_species', species: 'basalt' },
        outcome: {
          resultText: 'SHIELDED SHUTTLES BREAK FREE — OBSERVATORY TRANSFERS HIGH SCRAP.',
          reward: { scrapTier: 'high', fuelDelta: 2, hullDelta: 2 },
        },
      },
      {
        id: 'shields_cover',
        label: 'USE 2+ SHIELD LAYERS TO SCREEN THE SHUTTLE LAUNCH.',
        requirement: { kind: 'system_level', systemId: 'shields', minLevel: 4 },
        outcome: {
          resultText: 'YOUR DEFLECTORS SOAK THE PROMINENCE WAVE CLEANLY.',
          reward: { scrapTier: 'high', ordnanceDelta: 2 },
        },
      },
      {
        id: 'fight_solar',
        label: 'DRIVE OFF THE SCAVENGER UNDER SOLAR FLARES.',
        outcome: {
          resultText: 'CORONAL WARNING! KEEP SHIELD LAYERS UP TO MITIGATE FIRES!',
          combat: { hullId: 'corsair_raider', hazardOverride: 'solar_flare' },
        },
      },
    ],
  },
  {
    id: 'distress_trapped_sloop',
    category: 'distress',
    title: 'SOS // SNARED SCIENCE SLOOP',
    body: [
      'A TINY COURIER HULL IS PINNED INSIDE A COLLAPSED MINEFIELD.',
      'CONTACT SPHERES BLINK AMBER METERS FROM ITS THRUSTERS.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'missile_detonate',
        label: 'CLEAR A SAFE LANE WITH A MOUNTED MISSILE WARHEAD.',
        requirement: { kind: 'weapon_tag', tag: 'missile' },
        outcome: {
          resultText: 'CHAIN DETONATIONS OPEN THE CORRIDOR. THE SLOOP SHARES ITS GEAR.',
          reward: { scrapTier: 'high', grantWeaponId: 'shrapnel_flak_1' },
        },
      },
      {
        id: 'hack_mines',
        label: 'BROADCAST A DISARM KEY USING HACKING.',
        requirement: { kind: 'system_level', systemId: 'hacking', minLevel: 2 },
        outcome: {
          resultText: 'EVERY MINE POWERS DOWN. YOU HARVEST WARHEADS AND SCRAP.',
          reward: { scrapTier: 'high', ordnanceDelta: 4 },
        },
      },
      {
        id: 'lrs_guide',
        label: 'GUIDE THE PILOT OUT THROUGH LONG-RANGE SCANNER READINGS.',
        requirement: { kind: 'augment_id', augmentId: LONG_RANGE_SCANNER_ID },
        outcome: {
          resultText: 'INCH BY INCH THE SLOOP CLEARS THE FIELD AND MARKS A QUEST CACHE.',
          reward: { scrapTier: 'medium', fuelDelta: 2, markQuest: true },
        },
      },
      {
        id: 'cautious_abort',
        label: 'RELAY A SALVAGE BEACON AND KEEP CLEAR OF THE MINES.',
        outcome: {
          resultText: 'YOU LEAVE A DRIFT MARKER AND RECOVER ONE SPARE FUEL POD.',
          reward: { fuelDelta: 1 },
        },
      },
    ],
  },

  // ---- QUEST (2) ----
  {
    id: 'quest_hidden_vault',
    category: 'quest',
    title: 'QUEST // CONCORD STASH VAULT',
    body: [
      'THE DECRYPTED COORDINATES LEAD TO A CAMOUFLAGED SUPPLY POD.',
      'ITS ARMORED SEAL HUMS WITH STANDBY CONCORD POWER.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'quest_hack_bonus',
        label: 'UNLOCK THE SECONDARY CLASSIFIED DRAWER WITH HACKING.',
        requirement: { kind: 'system_level', systemId: 'hacking', minLevel: 2 },
        outcome: {
          resultText: 'JACKPOT! HEAVY SCRAP, REPAIRS, AND A CLEAVER BEAM EMITTER!',
          reward: { scrapTier: 'high', scrapDelta: 20, hullDelta: 5, fuelDelta: 2, grantWeaponId: 'cleaver_beam' },
        },
      },
      {
        id: 'quest_open_std',
        label: 'TRANSMIT THE RECOVERY CIPHER AND CLAIM THE CACHE.',
        outcome: {
          resultText: 'CLAMPS RETRACT REVEALING RESERVE SCRAP, FUEL, AND ORDNANCE.',
          reward: { scrapTier: 'high', hullDelta: 4, fuelDelta: 3, ordnanceDelta: 2, dronePartsDelta: 1 },
        },
      },
    ],
  },
  {
    id: 'quest_freed_rendezvous',
    category: 'quest',
    title: 'QUEST // SAFEHOUSE RENDEZVOUS',
    body: [
      'A HIDDEN CONCORD CELL GREETS YOUR CRUISER WITH DOCKING FLARES.',
      'MECHANICS STAND READY WITH FRESH ARMOR PLATING AND A VOLUNTEER.',
    ],
    hasShipContact: false,
    choices: [
      {
        id: 'quest_claim_aid',
        label: 'ACCEPT HULL REPAIRS, SCRAP, AND A NEW CREW RECRUIT.',
        outcome: {
          resultText: 'A BASALT SPECIALIST BOARDS WHILE TECHS PATCH YOUR SUPERSTRUCTURE.',
          reward: { scrapTier: 'high', hullDelta: 6, fuelDelta: 2, grantCrewSpecies: 'basalt' },
        },
      },
    ],
  },
];

const EVENT_BY_ID: ReadonlyMap<string, EventNodeSpec> = new Map(
  EVENT_CATALOG.map((e) => [e.id, e]),
);

export function getEventSpec(eventId: string): EventNodeSpec {
  return EVENT_BY_ID.get(eventId) ?? EVENT_CATALOG[0]!;
}

export function getEventsByCategory(category: EventCategory): readonly EventNodeSpec[] {
  return EVENT_CATALOG.filter((e) => e.category === category);
}

/**
 * Builds the frozen `BlueOptionQuerySubject` from live player state.
 * - Uses installed system `level` (unpowered systems still qualify).
 * - Uses mounted weapons and equipped drones (unpowered gear still qualifies; unmounted cargo is strictly excluded).
 */
export function buildBlueOptionSubject(params: {
  readonly player: ShipRenderSnapshot;
  readonly enemy: ShipRenderSnapshot | null;
  readonly installedAugmentIds: readonly string[];
  readonly scrap: number;
  readonly fuel: number;
  readonly ordnance: number;
  readonly droneParts: number;
}): BlueOptionQuerySubject {
  const systemLevels: Partial<Record<ShipRenderSnapshot['systems'][number]['id'], number>> = {};
  for (const sys of params.player.systems) {
    systemLevels[sys.id] = sys.level;
  }
  const speciesSet = new Set<SpeciesId>();
  for (const c of params.player.crew) {
    if (c.owner === 'player' && c.hp > 0) speciesSet.add(c.species);
  }
  if (params.enemy) {
    for (const c of params.enemy.crew) {
      if (c.owner === 'player' && c.hp > 0) speciesSet.add(c.species);
    }
  }
  const mountedWeapons = params.player.weapons.map((w) => {
    const bp = getWeaponBlueprint(w.blueprintId);
    return { id: bp.id, tags: bp.tags };
  });
  const equippedDrones = params.player.drones.map((d) => {
    const bp = getDroneBlueprint(d.blueprintId);
    return { id: bp.id, role: bp.role };
  });
  return {
    systemLevels,
    livingCrewSpecies: Array.from(speciesSet),
    mountedWeapons,
    equippedDrones,
    installedAugmentIds: [...params.installedAugmentIds],
    resources: {
      scrap: params.scrap,
      fuel: params.fuel,
      ordnance: params.ordnance,
      droneParts: params.droneParts,
    },
  };
}

export function formatBlueBadge(req: BlueOptionRequirement, match: BlueOptionMatchResult): string {
  if (req.kind === 'augment_id') {
    return getAugmentSpec(req.augmentId).displayName.toUpperCase();
  }
  if (req.kind === 'weapon_id') {
    return getWeaponBlueprint(req.weaponId).displayName.toUpperCase();
  }
  if (req.kind === 'drone_id') {
    return getDroneBlueprint(req.droneId).displayName.toUpperCase();
  }
  return match.badgeText.toUpperCase();
}

export function instantiateActiveEvent(
  eventId: string,
  subject: BlueOptionQuerySubject,
): ActiveEventState {
  const spec = getEventSpec(eventId);
  const choices: ResolvedEventChoice[] = spec.choices.map((ch, index) => {
    if (!ch.requirement) {
      return {
        index,
        id: ch.id,
        label: ch.label,
        isBlue: false,
        eligible: true,
        badgeText: null,
      };
    }
    const match = matchBlueOption(ch.requirement, subject);
    return {
      index,
      id: ch.id,
      label: ch.label,
      isBlue: ch.requirement.kind !== 'min_resource',
      eligible: match.eligible,
      badgeText: formatBlueBadge(ch.requirement, match),
    };
  });
  return {
    eventId: spec.id,
    category: spec.category,
    title: spec.title,
    body: spec.body,
    choices,
    resolvedText: null,
    rewardSummary: null,
    pendingCombat: null,
    pendingStore: false,
    pendingSectorTree: false,
    pendingVictoryPreview: false,
  };
}

export function computeScaledScrap(
  tier: RewardTier,
  sectorIndex: number,
  difficulty: DifficultyId,
  rng: SimRngState,
): { readonly scrap: number; readonly rng: SimRngState } {
  if (tier === 'none') return { scrap: 0, rng };
  const idx = Math.max(0, Math.min(7, sectorIndex));
  const mid = SECTOR_ECONOMY_SPEC.scrapMidBySector[tier][idx] ?? 18;
  const jitter = nextInt(rng, -2, 5);
  const mult = SECTOR_ECONOMY_SPEC.difficultyScrapMultiplier[difficulty];
  return {
    scrap: Math.max(6, Math.round((mid + jitter.value) * mult)),
    rng: jitter.rng,
  };
}

const CAPTIVE_SPECIES_POOL: readonly SpeciesId[] = ['vexil', 'chitin', 'basalt', 'aether', 'mycel', 'ferric', 'terran'];
const CLEAN_CAPTIVE_CALLSIGNS: readonly string[] = ['Kael', 'Nori', 'Tarek', 'Bram', 'Lyra', 'Orin', 'Sable', 'Voss', 'Dax', 'Mina'];
const DROP_WEAPON_POOL: readonly string[] = ['pulse_repeater_1', 'anvil_cannon_1', 'shrapnel_flak_1', 'arc_disruptor_2', 'phase_charge_1', 'cleaver_beam'];
const DROP_DRONE_POOL: readonly string[] = ['combat_1', 'defense_1', 'sys_repair', 'beam_1', 'shield_1'];

export function pickCaptiveCallsign(rng: SimRngState): { readonly callsign: string; readonly rng: SimRngState } {
  const r = nextInt(rng, 0, CLEAN_CAPTIVE_CALLSIGNS.length - 1);
  return { callsign: CLEAN_CAPTIVE_CALLSIGNS[r.value] ?? 'Nori', rng: r.rng };
}

export function pickBonusGearDrop(rng: SimRngState): {
  readonly weaponId: string | null;
  readonly droneId: string | null;
  readonly augmentId: string | null;
  readonly rng: SimRngState;
} {
  const kindRoll = nextInt(rng, 0, 99);
  if (kindRoll.value < 50) {
    const w = nextInt(kindRoll.rng, 0, DROP_WEAPON_POOL.length - 1);
    return { weaponId: DROP_WEAPON_POOL[w.value] ?? 'pulse_repeater_1', droneId: null, augmentId: null, rng: w.rng };
  }
  if (kindRoll.value < 82) {
    const d = nextInt(kindRoll.rng, 0, DROP_DRONE_POOL.length - 1);
    return { weaponId: null, droneId: DROP_DRONE_POOL[d.value] ?? 'defense_1', augmentId: null, rng: d.rng };
  }
  const a = nextInt(kindRoll.rng, 0, AUGMENT_CATALOG.length - 1);
  return { weaponId: null, droneId: null, augmentId: AUGMENT_CATALOG[a.value]!.id, rng: a.rng };
}

export function generateSurrenderOffer(
  enemyName: string,
  sectorIndex: number,
  difficulty: DifficultyId,
  isSlaver: boolean,
  initialRng: SimRngState,
): { readonly offer: SurrenderOfferState; readonly rng: SimRngState } {
  let rng = initialRng;
  const sc = computeScaledScrap(isSlaver ? 'low' : 'medium', sectorIndex, difficulty, rng);
  rng = sc.rng;
  const ransom = computeScaledScrap('high', sectorIndex, difficulty, rng);
  rng = ransom.rng;
  const fuel = nextInt(rng, 1, 3);
  rng = fuel.rng;
  const ord = nextInt(rng, 1, 3);
  rng = ord.rng;
  const dp = nextInt(rng, 0, 2);
  rng = dp.rng;

  let bonusWeaponId: string | null = null;
  let bonusDroneId: string | null = null;
  let bonusAugmentId: string | null = null;
  let captiveSpecies: SpeciesId | null = null;
  let captiveCallsign: string | null = null;

  if (isSlaver) {
    const sp = nextInt(rng, 0, CAPTIVE_SPECIES_POOL.length - 1);
    rng = sp.rng;
    captiveSpecies = CAPTIVE_SPECIES_POOL[sp.value] ?? 'vexil';
    const cs = pickCaptiveCallsign(rng);
    rng = cs.rng;
    captiveCallsign = cs.callsign;
  } else {
    const gearRoll = nextInt(rng, 0, 99);
    rng = gearRoll.rng;
    if (gearRoll.value < 25) {
      const drop = pickBonusGearDrop(rng);
      rng = drop.rng;
      bonusWeaponId = drop.weaponId;
      bonusDroneId = drop.droneId;
      bonusAugmentId = drop.augmentId;
    }
  }

  const spName = captiveSpecies ? SPECIES_SPECS[captiveSpecies].displayName.toUpperCase() : '';
  const hailLines = isSlaver
    ? [
        `${enemyName.toUpperCase()} DROPS JAMMING ON EMERGENCY BAND:`,
        `\"CEASE FIRE! TAKE OUR ${spName} CAPTIVE (${captiveCallsign}) AND SPARE US!\"`,
        'ACCEPT THE LIBERATED CREW, DEMAND HEAVY RANSOM, OR PRESS THE ATTACK.',
      ]
    : [
        `${enemyName.toUpperCase()} TRANSMITS A CRACKLING SURRENDER HAIL:`,
        '\"OUR BULKHEADS ARE FAILING! TAKE OUR CARGO HOLD AND LET US DRIFT!\"',
        'WEIGH GUARANTEED SUPPLIES NOW AGAINST FULL DESTRUCTION OR CREW-KILL.',
      ];

  return {
    offer: {
      enemyName: enemyName.toUpperCase(),
      isSlaver,
      hailLines,
      scrap: sc.scrap,
      fuel: fuel.value,
      ordnance: ord.value,
      droneParts: dp.value,
      bonusWeaponId,
      bonusDroneId,
      bonusAugmentId,
      captiveSpecies,
      captiveCallsign,
      ransomScrap: ransom.scrap + 6,
    },
    rng,
  };
}
