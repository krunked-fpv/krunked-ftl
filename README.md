# IRON VECTOR (`krunked-ftl`)

Clean-room `1x` pixel-art tactical starship roguelike built with TypeScript, HTML5 Canvas 2D, Vite, Vitest, and Playwright.

> **IP Firewall:** All lore, species, factions, ship classes, weapons, prose, and art slots are 100% original. Only anonymized numeric balance curves and state-machine timings were derived read-only from the local reference archive into the gitignored oracle artifact (`.krunked-ftl-assets/oracle.json`). Zero retail binaries, PNGs, audio, XMLs, names, or text are copied or tracked.

---

## Quick Start

```bash
npm install
npm run dev        # Vite dev server (ephemeral port if overriding)
npm run typecheck  # tsc --noEmit
npm test           # vitest run
npm run build      # vite build -> dist/
```

Wave 0 skeleton hotkeys:
- `Space` — pause / resume fixed `60 Hz` loop
- `1` / `2` / `3` — `0.5x` / `1x` / `2x` simulation speed
- `B` — toggle `standard` (`8x7`) vs `boss` (`10x8`) native `24x24` target grid proof
- `F9` — toggle Wave 1 Playtest Drawer overlay contract

---

## Repository Layout

| Path | Role | Tracked |
| --- | --- | --- |
| `src/contracts/index.ts` | Frozen display lock, HUD rectangles, clock/interpolation, balance parity tables, tactical invariants, blueprints, blue-option matcher, command bus & `F9` drawer contracts | Yes |
| `src/contracts/spriteSlots.ts` | Frozen `1x` native raster slot catalog (hulls, 8 species sheets, tiles, consoles, doors, mounted weapons w/ `readyLightAnchor`, drones, projectiles, VFX, backdrops, HUD chrome) | Yes |
| `src/contracts/contracts.test.ts` | Vitest baseline assertions enforcing layout geometry, topology connectivity, parity tables, matcher rules, and atlas invariants | Yes |
| `src/render/pixelFont.ts` | Zero-antialiasing `3x5` integer bitmap HUD font | Yes |
| `src/main.ts` | Minimal Wave 0 `640x360` skeleton renderer + HUD bevel & `hitPlaneX` grid proof | Yes |
| `.krunked-gate.json` | Gate-Watch verification config (`npmScripts`: `typecheck`, `test`, `build`) | Yes |
| `.krunked-ftl-assets/oracle.json` | Full anonymized numeric extract tagged with `ftl.dat` vs `engine_constant_spec` provenance | No (gitignored) |
| `ARCHITECTURE.md` / `SPEC.md` | Local extended module design & full acceptance spec | No (gitignored via `*.md`) |

---

## Locked Visual Medium Spec (Permanent)

- **Logical FBO:** `640x360` (`hiScale = 1` — NEVER bump to `1280x720`).
- **Display Scaling:** Clamped integer scaling `1x..6x` via `computeIntegerScale()`, CSS `image-rendering: pixelated`, context `imageSmoothingEnabled = false`. Zero fractional sprite scaling; zero hi-bit mixels.
- **Deck & Crew Scale:** `24x24` native deck tiles; `20x24` chunky pixel alien crew frames (`2px` lateral margin inside each tile).
- **HUD Chrome:** Iron/charcoal pixel-beveled panels with `2px #000000` ink outlines and `0–2px` hard pixel corners. Strictly NO Tailwind/SaaS rounded cards and NO SVG world or sector maps.
- **Space Vistas:** Native `640x360` (`integerScale: 1`) or half-res `320x180` (`integerScale: 2`) 4×4 Bayer-dithered raster backdrops only.
- **Playfield Grid Budgets (at native `24x24`, zero downscaling):**
  - Top bar `640x38` (`y: 0..37`) | Left crew rail `72x258` (`x: 0..71`) | Bottom console `640x64` (`y: 296..359`).
  - Standard combat: Player pane `312x250` (max `11x7` = `264x168`), gutter `14px`, Enemy header `236x28` + pane `236x222` (max `8x7` = `192x168`).
  - Boss combat: Player pane `294x250` (max `11x7`), gutter `10px`, Boss header `258x28` + pane `258x222` (max `10x8` = `240x192`).
- **Simulation Clock:** Fixed `60 Hz` deterministic accumulator (`SIM_CLOCK.fixedDtSec = 1/60`, speeds `0 / 0.5 / 1 / 2`) publishing `prevX` / `prevY` snapshots ready for `30 / 60 / 90 / 120 / uncapped` FPS presentation.

---

## Architecture Overview

Planned Wave 1+ layering strictly isolates deterministic simulation from rendering and DOM I/O:

1. `src/contracts/` (frozen) — shared types, numeric tables, hull blueprints, atlas manifest.
2. `src/sim/` (pure headless TS, zero DOM imports) — seeded PRNG, fixed `60 Hz` reducer consuming `SimCommand`, instant reactor/battery power graph, atmosphere/venting/door/fire/breach solver, crew A* movement & boarding/teleporter/MC state machine, weapon charge/volley-sync/beam corner-slicer, bow-crossing `hitPlaneX` projectile resolver, hazards, enemy AI, 3-phase Dreadnought controller, sector map + pursuit projector, blue-option event engine, store/upgrades.
3. `src/render/` (stateless Canvas 2D) — consumes immutable `CombatRenderSnapshot` + `alpha`, blits `1x` integer raster sprites from `SPRITE_SLOTS`, renders native pixel sector map (jump-radius ring + multi-jump pursuit preview), beveled chrome, visible enemy ready-lights, and `F9` Playtest Drawer.
4. `src/audio/` — procedural chiptune/industrial SFX queue driven by emitted sim events.
5. `src/app/` — `requestAnimationFrame` loop, FPS cap limiter, keyboard/pointer adapter (`Space`, `1..4`, `Ctrl+Click` per-weapon autofire, Volley-Sync link, Battle-Station Save/Recall, `F9`).

### Core Tactical & QoL Guarantees

- **Bow-crossing `hitPlaneX` evasion:** Shielded non-piercing impacts check dodge at the shield ellipse boundary; unshielded and shield-piercing shots roll dodge strictly upon crossing `hullHitPlaneX` (never at launch), enabling last-frame Cloak/Engine swaps.
- **Zero-charge instant power juggling:** Zero latency even while paused; O2 suffocation starts strictly below `5%`; Clone Bay retains a `3s` power-loss grace buffer; Backup Battery bonus bars can feed cooldown-locked systems; Aether crew bonus bars are ion-immune.
- **Boarding & atmosphere:** Send/recall walking crew mid-stride; Hacking locks hostile passage through clamped room doors (hacker passes freely); Mind Control on a mind-controlled ally cancels it immediately; Prism crew active stasis seal (`12s` / `50s` CD).
- **Weapon rules & QoL:** Per-weapon autofire (`Ctrl+Click`), global `AUTO`, optional Volley-Sync links, shields-down ion & pulsar dodging, solar flare shield mitigation, never-miss corner-slicing beams, and visible enemy hull-mount ready-lights (amber at `>=85%`, crimson at `100%`).
- **Blue-option matcher:** Evaluates installed system capacity (even unpowered), living crew species, mounted weapons (unpowered ok; cargo excluded), equipped drones, installed augments, and resource minimums.
- **Original QoL:** Crew Battle-Station Save/Recall hotkeys, native canvas sector map hover jump-radius + projected fleet pursuit arcs, and Wave 1 `F9` Playtest Drawer.

---

## Extracted Clean-Room Parity Tables

Provenance legend: **`ftl.dat`** = parsed directly in-memory from reference version `1.6.14` (3,219 archive entries; 189 `data/` entries). **`spec`** = runtime engine constants not serialized in archive XML.

### 1. Systems (`ftl.dat`)

| System | Type | Install | Start | Max | Step Upgrade Costs (`lvl -> lvl+1`) |
| --- | --- | ---: | ---: | ---: | --- |
| Shields (`SHD`) | Active | 125 | 2 | 8 | `100, 20, 30, 40, 60, 80, 100` |
| Engines (`ENG`) | Active | 1 | 2 | 8 | `10, 15, 30, 40, 60, 80, 120` |
| Weapons (`WPN`) | Active | 20 | 4 | 8 | `40, 25, 35, 50, 75, 90, 100` |
| Drone Control (`DRN`) | Active | 60 | 2 | 8 | `10, 20, 30, 45, 60, 80, 100` |
| Life Support (`O2`) | Active | 0 | 1 | 3 | `25, 50` |
| Medbay (`MED`) | Active | 50 | 1 | 3 | `35, 45` (excl. Clone Bay) |
| Clone Bay (`CLN`) | Active | 50 | 1 | 3 | `35, 45` (excl. Medbay) |
| Cloaking (`CLK`) | Active | 150 | 1 | 3 | `30, 50` |
| Teleporter (`TLP`) | Active | 90 | 1 | 3 | `30, 60` |
| Hacking (`HCK`) | Active | 80 | 1 | 3 | `35, 60` |
| Mind Control (`MND`) | Active | 75 | 1 | 3 | `30, 60` |
| Artillery (`ART`) | Active | 150 | 2 | 4 | `30, 50, 80` |
| Piloting (`PLT`) | Sub | 1 | 1 | 3 | `20, 50` |
| Doors (`DOR`) | Sub | 60 | 1 | 3 | `35, 50` |
| Sensors (`SNS`) | Sub | 40 | 1 | 3 | `25, 40` |
| Backup Battery (`BAT`) | Sub | 35 | 1 | 2 | `50` |

### 2. Reactor, Dodge & Active System Curves (`spec`)

- **Reactor (max 25 bars):** bars `1..9 -> +1`: `20` | `10..14`: `25` | `15..19`: `30` | `20..24`: `35` scrap.
- **Engine Dodge (`0..8` power):** `0%, 5%, 10%, 15%, 20%, 25%, 28%, 31%, 35%`.
- **Manned Bonuses (untrained / veteran / master):** Helm & Engines `+5 / +7 / +10%` dodge each; Shields `1.10x / 1.20x / 1.29x` recharge; Weapons `1.10x / 1.15x / 1.20x` reload; Doors & Sensors `+1` effective level.
- **Autopilot Retention (Piloting L1/L2/L3 unmanned):** `0% / 50% / 80%`.
- **Shield Recharge:** bubbles 1–4 take `2.00s / 2.00s / 1.72s / 1.33s`; ion lock `5s/pt` (max stack `25s`).
- **Active Cooldowns / Durations:** Cloak `5/10/15s` active (`+60%` dodge, `20s` CD, `-1s` per uncloaked shot); Battery `+2/+4` bars for `30s` (`20s` CD); Teleporter `20/15/10s` CD; Hacking `4/7/10s` (`20s` CD, 1 drone part); Mind Control `14/20/28s` (`20s` CD, `+0/+15/+30` HP, `1.0/1.25/2.0x` dmg); Medbay `6.4/9.6/19.2` HP/s; Clone Bay `12/9/7s` revive (`8/16/25` jump heal).

### 3. Weapon Archetype Envelope (`ftl.dat` — 68 total definitions across 5 raw XML classes)

Archive counts: `28` Laser/Ion (`20` energy laser + `8` ion), `14` Missile, `12` Beam, `9` Bomb, `5` Flak/Burst; `21` Drones (`30..85` scrap, `1..4` pwr); `32` Augments (`30..120` scrap, `6` stackable). `fireChance`/`breachChance`/`stunChance` step in `10%` increments (`0..100%`). Core clean-room benchmarks frozen in `CORE_WEAPON_ARCHETYPES`:

| Clean-Room Weapon | Family | Pwr | CD (s) | Shots | Hull/Sys/Ion/Crew | SP | Fire / Breach / Stun | Extra | Cost |
| --- | --- | ---: | ---: | ---: | --- | ---: | --- | --- | ---: |
| Pulse Repeater I | Laser | 2 | 11 | 2 | `1 / 1 / 0 / 15` | 0 | `10% / 0% / 0%` | — | 50 |
| Pulse Repeater II | Laser | 2 | 12 | 3 | `1 / 1 / 0 / 15` | 0 | `10% / 0% / 0%` | — | 80 |
| Anvil Cannon I | Laser | 1 | 9 | 1 | `2 / 2 / 0 / 30` | 0 | `30% / 30% / 20%` | 3s stun | 50 |
| Arc Disruptor II | Ion | 3 | 4 | 1 | `0 / 0 / 1 / 0` | 0 | `0% / 0% / 10%` | 5s ion | 70 |
| Breacher Torpedo | Missile | 1 | 11 | 1 | `2 / 2 / 0 / 30` | 5 | `10% / 10% / 10%` | 1 ordnance | 38 |
| Phase Charge I | Bomb | 1 | 13 | 1 | `0 / 2 / 0 / 30` | 5 | `10% / 0% / 0%` | Teleports, 1 ord | 45 |
| Cleaver Beam | Beam | 3 | 17 | 1 | `2 / 2 / 0 / 30` | 0 | `0% / 0% / 0%` | 56px sweep (`1x`) | 65 |
| Shrapnel Scatter I | Flak | 2 | 10 | 3 (+3 fake) | `1 / 1 / 0 / 15` | 0 | `0% / 0% / 0%` | 29px radius (`1x`) | 65 |

### 4. Ship Topology Envelope (`ftl.dat`)

- **Player ships (29 non-tutorial defs):** `14–20` rooms, `32–56` tiles, `0–14` airlocks, `30` hull, `2–11` reactor, `1–4` start crew, `3–4` weapon slots, `2–3` drone slots. Room rectangles across all player layouts are strictly `2x1` (184), `2x2` (155), and `1x2` (132).
- **Enemy ships (59 defs):** `5–21` rooms, `10–54` tiles, `5–30` hull; system caps reach `10` for Shields/Weapons in late sectors.
- **Reference scaling insight:** Reference uses `35x35` tiles inside `1280x720` (spans up to `15x10`). Clean-room `krunked-ftl` keeps chunky `24x24` tiles at `640x360`, so `VANGUARD_A_BLUEPRINT` packs `13` rooms / `44` tiles / `16` interior doors / `4` airlocks into a symmetric `10x6` (`240x144` px) footprint.

### 5. Original Alien Species (`SPECIES_SPECS`)

| Species | HP | Speed (px/s) | Repair | Combat | Cost | Signature Trait |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Terran | 100 | 34 | `1.0x` | `1.0x` | 45 | `0.9x` XP threshold |
| Vexil | 100 | 34 | `2.0x` | `0.5x` | 50 | Rapid lattice repair |
| Chitin | 100 | 41 | `0.5x` | `1.5x` | 55 | Fast melee boarder |
| Basalt | 150 | 17 | `1.0x` | `1.0x` | 55 | Fire immune |
| Aether | 70 | 34 | `1.0x` | `1.0x` | 60 | `+1` ion-immune power bar; `15` dmg death burst |
| Mycel | 100 | 34 | `1.0x` | `1.0x` | 45 | Telepathic crew sense; Mind Control immune |
| Ferric | 100 | 29 | `1.0x` | `1.0x` | 50 | Vacuum immune; drains `-6%/s` room O2 |
| Prism | 125 | 27 | `1.0x` | `1.0x` | 60 | `-50%` suffocation dmg; active `12s` room stasis seal |

### 6. Sector 1–8 Economy, Crew XP, Hazards & Blue Options

- **Consumables (`ftl.dat`):** Fuel `3`, Ordnance `6`, Drone Parts `8` scrap; store sell ratio `50%` (`spec`).
- **Hull repair / HP (`spec`, Sectors 1–8):** `[2, 2, 3, 3, 3, 4, 4, 4]` scrap.
- **Base scrap midpoints (`spec`, Sectors 1–8):**
  - Low: `[12, 15, 18, 22, 27, 32, 38, 45]`
  - Medium: `[18, 22, 27, 33, 40, 48, 56, 65]`
  - High: `[24, 30, 38, 46, 55, 65, 76, 88]`
  - Difficulty multipliers: Recruit `1.25x` (start `30`), Standard `1.00x` (start `10`), Veteran `0.85x` (start `10`).
- **Crew XP thresholds (`spec`, Tier 1 / Tier 2):** Piloting `15/30`, Engines `15/30`, Shields `55/110`, Weapons `65/130`, Repair `18/36`, Combat `8/16`.
- **Hazards (`ftl.dat` refs / `spec` timings):** Nebula (42 refs, blinds sensors, slows fleet pursuit `0.5x`), Asteroids (15 refs, `2.2–4.8s`, 1 dmg, shield/dodgeable), Anti-Ship Battery (16 refs, `18–26s`, 4s warn, 3 dmg, SP 5, 100% breach, dodgeable), Ion Storm (8 refs, halves reactor rounded down; Battery & Aether unaffected), Solar Flare (7 refs, `25–38s`, 5s warn, 1 base dmg + fires, mitigated by shields), Pulsar (4 refs, `14–20s`, 3.5s warn, 2 shield ion + lock, dodgeable with shields down).
- **Blue-option trigger totals (`ftl.dat`, 211 total gated choices):** `50` crew species, `40` installed system L1, `39` system L2 (led by Sensors `10`, Medbay `9`, Piloting `7`, Clone Bay `3`), `22` system L3, `20` augment, `11` drone, `9` equipment tag list, `8` specific weapon, `12` system L4–L7 (Engines/Weapons).

### 7. Sovereign Dreadnought — 3-Phase Flagship (`ftl.dat` + `spec`)

| Phase | Hull | Shields (Rec/Std) | Engines | Active Artillery Bays | Signature Systems / Power Surge |
| :---: | ---: | :---: | ---: | --- | --- |
| I | 20 | `6 / 8` | 2 | Tri-Ion (28s), Tri-Pulse (20s), Salvo Torpedo (23s), Lance Beam (26s) | Cloak L2, Hacking L3, Doors L3, Medbay L3 |
| II | 22 | `6 / 8` | 3 | Tri-Pulse, Salvo Torpedo, Lance Beam | Drone Control L8 (4 drones) + Drone Overload Surge (`20–30s`, `4s` warn, `8s` burst) |
| III | 20 | `6 / 8` | 6 | Tri-Pulse, Salvo Torpedo | `12`-HP Aegis Overshield, Teleporter L2, Mind Control L3 + alternating 7-shot Laser Barrage / Overshield Rebuild (`20–30s`) |

- **Bay isolation topology (`ftl.dat`):** Recruit/Standard isolate all `4 -> 3 -> 2` artillery pods; Veteran/Hard links the inner Tri-Pulse and Salvo Torpedo rooms directly to the main deck (`2 -> 1 -> 0` isolated pods).
- **AI auto-repair fallback (`spec`):** Eliminating all `11` crew triggers emergency ship AI (`0.45x` passive self-repair on damaged unbreached rooms + `50%` autopilot dodge floor).

---

## Frozen `spriteSlots.ts` Dimensions Snapshot

| Category | Representative Slot IDs | Native Frame (px) | Scale |
| --- | --- | --- | :---: |
| Player hulls | `hull_player_vanguard_a`, `bastion_a`, `fang_a`, `wraith_a` | `288x192`, `240x208`, `264x208`, `288x184` | `1x` |
| Enemy hulls | `hull_enemy_auto_drone`, `scout`, `fighter`, `cruiser` | `144x120`, `160x136`, `184x156`, `216x192` | `1x` |
| Flagship hulls | `hull_boss_phase_1`, `phase_2`, `phase_3` | `248x204`, `228x204`, `196x204` | `1x` |
| Alien crew (×8) | `crew_<species>_sheet` (`8x7` = 49 frames) | `20x24` cell (`160x168` sheet) | `1x` |
| Crew portraits (×8) | `portrait_<species>` (2 frames) | `16x16` | `1x` |
| Tiles & consoles | `tile_deck_floor`, `tile_deck_wall_mask`, `console_stations` | `24x24` (2×2 pads `48x48`) | `1x` |
| Doors & icons | `door_horizontal` / `door_vertical`, room / HUD icons | `16x6` / `6x16`, `16x16` / `12x12` | `1x` |
| Mounted weapons | `wpn_laser_compact` .. `wpn_boss_artillery` | `26x14` .. `40x18` (with `readyLightAnchor`) | `1x` |
| Drones | `drone_orbital_strip`, `drone_interior_strip`, `drone_hacking_pod` | `18x14`, `18x18`, `16x14` | `1x` |
| Projectiles & beams | `proj_laser_bolt` .. `proj_asb_slug`, `beam_ribbon_segment` | `8x8` .. `26x8`, `16x8` | `1x` |
| Tile VFX | `vfx_fire_tile`, `vfx_breach_tile`, `vfx_explosion_small`, `vfx_shield_ripple` | `24x24` (`32x32` ripple, `24x32` teleport) | `1x` |
| Space vistas | `bg_vista_deep_space`, `bg_nebula_lowfreq_plate` | `640x360` (`1x`), `320x180` (`2x`) | `1x` / `2x` |
| HUD chrome & font | `ui_frame_iron_9slice`, `ui_font_5x7` | `24x24`, `5x7` glyph (96 ASCII) | `1x` |

---

## Top-5 Scope-vs-Quality Trap List

1. **`35px` vs `24px` Deck Span Overflow:** Copying raw `15x10` ship room spans from `1280x720` onto `24x24` tiles at `640x360` causes `360px + 240px = 600px` collisions and tempts agents into fractional downscaling or bumping the FBO to `1280x720`. **Guardrail:** Keep all layouts inside `MAX_GRID_SPANS` (`11x7` player, `8x7` enemy, `10x8` boss mode) enforced by unit tests.
2. **Launch-Time Dodge & Mixel Drift:** Rolling evasion when firing destroys last-frame Cloak/Engine counter-play, while mixing browser `ctx.fillText()` or CSS blur/rounded cards ruins the crisp `1x` CRT/pixel identity. **Guardrail:** Resolve dodge exclusively on shield-ellipse / `hullHitPlaneX` crossing; use bitmap pixel glyphs and `drawBevelPanel` everywhere.
3. **28-Hull Content Bloat Before Core Combat Polish:** Authoring all 28 playable ship variants and 68 weapons in Wave 1 starves the atmosphere, door-lock, beam corner-slicing, boarding, and boss state machines. **Guardrail:** Nail `vanguard_a` + `bastion_a` / `fang_a` / `wraith_a` (`4` hulls), `CORE_WEAPON_ARCHETYPES` (expandable cleanly via data), and a rock-solid 3-phase Sovereign Dreadnought first.
4. **Power-Graph Edge-Case Desyncs:** Combining instant paused bar swaps, ion locks, cooldown-locked active systems, Backup Battery expiry, Ion Storm halving, and Aether bonus bars produces negative/leaked reactor power unless derived from a single pure allocator. **Guardrail:** Treat power allocation as a prioritized layered stack (`crewBonus` -> `ionLocked` -> `battery` -> `reactor`) validated by property tests after every tick.
5. **Unreadable Late-Game Visual Clutter at `640x360`:** Simultaneous fire, breach, low-O2 tinting, shield flash, boarding melee, hacking clamps, and 6 drones can turn a `24x24` room into noise. **Guardrail:** Enforce strict draw-layer z-order, outline weight hierarchy (`2px` hulls/HUD, `1px` crew/props/projectiles, `0px` floors/glow), and unambiguous color separation (`fireOrange` vs `breachIndigo` vs `ionAzure` vs `o2LowTint`).
