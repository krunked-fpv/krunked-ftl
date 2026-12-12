# IRON VECTOR (`krunked-ftl`)

Clean-room `1x` pixel-art tactical starship roguelike built with TypeScript, HTML5 Canvas 2D, Vite, Vitest, and Playwright.

> **IP Firewall & Single-Document Policy:** All lore, species, factions, ship classes, weapons, prose, and art slots are 100% original. Only anonymized numeric balance curves, anonymized door-graph topologies, and state-machine timings were derived read-only from the local v1.6.14 reference archive (`reference_archive`). Zero retail binaries, PNGs, audio, XMLs, names, or text are copied or tracked. Because the Foundry IP-firewall `.gitignore` intentionally ignores all `*.md` except `!README.md` (and ignores `.krunked-ftl-assets/`), this tracked `README.md` is the **single canonical portable specification**—consolidating all architecture purity boundaries, Wave 0–4 behavioral specs, testable acceptance criteria, and complete anonymized parity tables (mirrored in typed form inside `src/contracts/parityCatalog.ts`) so any fresh worktree can cold-boot and audit cleanly from Git alone.

---

## Quick Start

```bash
npm install
npm run dev        # Vite dev server (ephemeral port if overriding)
npm run typecheck  # tsc --noEmit
npm test           # vitest run (13 suites, 207 tests: contracts, purity, IP firewall, sim, atlas, render, audio, app)
npm run build      # vite build -> dist/
```

### Live Controls & Hotkeys (`src/main.ts`)

| Context | Input | Action |
| --- | --- | --- |
| **Title Screen** | `Enter` / `Space` | Open Orbital Cruiser Hangar |
| **Hangar** | `ArrowLeft` / `A`, `ArrowRight` / `D` | Cycle player cruiser hulls |
| **Hangar** | `1`–`7` | Select cruiser hull directly |
| **Hangar** | `Enter` / `Space` | Launch Voyage onto peaceful Sector 1 Beacon 0 |
| **Hangar** | `Esc` | Return to Title Screen |
| **Time & Pause** | `Space` | Pause / resume fixed `60 Hz` sim (all tactical orders stay instant; skips hull breakup after `0.35s`) |
| **Time & Pause** | `[` / `-` and `]` / `=` / `+` | Step simulation speed down / up (`0.5x` / `1x` / `2x`) |
| **Reactor & Systems** | `L-Click` / `R-Click` system bar | Add `+1` / pull `-1` reactor power bar instantly |
| **Active Systems** | `C` | Activate Cloaking (`+60%` evade, pauses enemy weapon charge) |
| **Active Systems** | `T` / `G` | Teleporter target mode: send / recall boarders |
| **Active Systems** | `K` | Launch Hacking pod (`-1` drone part) or pulse latched room |
| **Active Systems** | `N` | Mind Control target mode (convert foe or cleanse mind-controlled ally) |
| **Active Systems** | `B` | Activate Backup Battery temporary power surge |
| **Active Systems** | `L` | Activate Prism crew room stasis lockdown |
| **Weapons** | `1`–`4` (or `L-Click` slot) | Arm weapon slot (powers on if unpowered); click enemy room (drag for beams) |
| **Weapons** | `Ctrl+1`–`4` (or `Ctrl+Click` slot) | Toggle per-weapon auto-fire independently of global `AUTO` |
| **Weapons** | `Shift+1`–`4` (or `Shift+Click` slot) | Cycle per-weapon Volley-Sync link group |
| **Weapons** | `R-Click` weapon slot / canvas | Depower weapon slot / cancel armed weapon or system target mode |
| **Weapons** | `V` | Toggle global auto-fire |
| **Drones** | `5`–`7` (or `L-Click` / `R-Click` slot) | Toggle deploy / depower drone slots `1`–`3` |
| **Crew** | `L-Click` portrait or deck sprite | Select crew (`Shift+Click` to multi-select) |
| **Crew** | `L-Click` / `R-Click` room (or drag) | Move selected crew to target room (right-click enemy room for boarders) |
| **Crew** | `Enter` / `R` | Save / recall battle stations (during live bridge view) |
| **Doors & Airlocks** | `L-Click` door or airlock | Toggle individual interior door or exterior airlock |
| **Doors & Airlocks** | `Z` / `Shift+Z` | Open all interior doors / open all doors including outer airlocks (vent) |
| **Doors & Airlocks** | `X` | Close and seal all interior doors and outer airlocks |
| **Navigation & Modals** | `J` | Open / close Sector Jump Map (when clear or hyperdrive charged) |
| **Navigation & Modals** | `U` | Open / close Ship Upgrades, Gear/Cargo & Crew modal (`ship_upgrade`) |
| **Events & Hails** | `1`–`6`, `Enter` / `Space` | Pick event option (`1`–`6`), continue resolved event (`Enter` / `Space`) |
| **Surrender Hail** | `1` / `2` (`3` vs slaver) | Accept surrender / ransom captive (slaver) / refuse hail |
| **Help & Overlay** | `O` | Open / close retro Video & Audio Settings modal (viewport `768x432`/`640x360`, scaling, fullscreen, FPS cap, corner badge, audio & auto-pause; auto-pauses combat while open) |
| **Help & Overlay** | `?` / `F1` | Toggle 1-screen Quick Controls sheet (auto-pauses combat while open) |
| **Help & Overlay** | `Esc` | Close active drawer / overlay or cancel targeting |
| **Audio** | `M` / `Shift+M` | Mute / unmute all audio / mute music only (hazard SFX stay audible) |
| **Audio Chips** | Title / Hangar / Top-bar chips | Click icon to mute or pip bars to set volume: music `10 / 25 / 50 / 75 / 100%` (default `10%`), SFX `20 / 40 / 60 / 80 / 100%` (default `60%`); persisted in `localStorage` |
| **QA / Debug** | `H` | Toggle `hitPlaneX` bow-crossing boundary overlay |
| **QA / Debug** | `F9` | Toggle Playtest Drawer overlay (instant warps & sandbox triggers) |

---

## Repository Layout

| Path | Role | Tracked |
| --- | --- | --- |
| `README.md` | Canonical cold-boot doc: visual medium lock, architecture purity boundaries, power/hit pipelines, render z-order, Wave 0–4 behavioral spec, acceptance criteria, IP checklist, and complete anonymized parity tables | Yes |
| `src/contracts/index.ts` | Frozen display lock, HUD rectangles, clock/interpolation, system/economy/hazard/flagship specs, tactical invariants, starter `VANGUARD_A_BLUEPRINT`, blue-option matcher, command bus & `F9` drawer contracts (re-exports `parityCatalog.ts`) | Yes |
| `src/contracts/parityCatalog.ts` | Complete typed anonymized reference dataset (68 weapons, 21 drones, 29 player ship topologies + door graphs, enemy envelope + caps, 3-tier flagship phases, 21 sector archetypes, crew pricing, 211 blue-option counts, hazard refs, auto-rewards) | Yes |
| `src/contracts/spriteSlots.ts` | Frozen `1x` native raster slot catalog (hulls, 8 species sheets, tiles, consoles, doors, mounted weapons w/ `readyLightAnchor`, drones, projectiles, VFX, backdrops, HUD chrome) | Yes |
| `src/contracts/contracts.test.ts` | Vitest contract tests for layout geometry, `VANGUARD_A_BLUEPRINT` connectivity, system parity tables, blue-option matcher rules, and atlas invariants | Yes |
| `src/contracts/gateAudit.test.ts` | Vitest gate enforcement for `.krunked-gate.json` schema, `.gitignore` / tracked-file audit, `README.md` cold-boot completeness, `src/contracts/` & `src/sim/` purity boundaries, visual medium DOM guards, clean-room IP-firewall scan, and full `parityCatalog.ts` validation | Yes |
| `public/art/` | 9 off-repo-packed lossless `RGBA8` (`filter: none`, binary alpha) sprite/vista PNGs + `manifest.json` (`72` base + `8` variant = `80` keys, `< 700 KB`/sheet) | Yes |
| `src/assets/` | Monotonic generation-tokenized `1x` atlas loader, base-first registry, `hasSprite()` capability gate, integer `drawSprite1x()` blitter & `atlas.test.ts` | Yes |
| `src/sim/` | Pure headless `60 Hz` deterministic tactical sim: `rng.ts`, `pathfinding.ts`, `blueprints.ts` (7 player hulls, 3 enemy hulls, 3 flagship phases, 14 weapons, 9 drones), `events.ts` (20 events, 43 blue options, 5 augments), `sectorMap.ts`, `state.ts`, `step.ts` & wave unit tests | Yes |
| `src/render/` | Stateless Canvas 2D `640x360` (`hiScale = 1`) renderer: `atlasRenderer.ts` (incl. `HULL_MATTE_PROFILES`), `honeyVfx.ts` (`2x2` Bayer integer VFX), `overlays.ts`, `tooltips.ts`, `hitTest.ts`, zero-AA `3x5` `pixelFont.ts` & `atlasRenderer.test.ts` | Yes |
| `src/audio/` | Procedural WebAudio soundtrack (`10%` default music, stem-disjoint Idle ASMR vs. minor-key Battle pulse), SFX-bus `88/142 Hz` hull room tone, `8`-hook transition foley, `46` capped SFX & hazard loops, schema-v2 persisted volume settings, `mockAudioContext.ts` & `audio.test.ts` | Yes |
| `src/app/` | Pure shell controllers: `framePacer.ts` (`30/60/90/120/uncapped`), `inputGuard.ts` (gamepad drift suppression & post-`F9` mouse restore), `transitions.ts` (`1.80s` jump, `1.00s` intro, `1.20s` breakup), `tutorial.ts` (5-step guided onboarding) & tests | Yes |
| `src/main.ts` | `640x360` (`hiScale = 1`, `1x..6x` integer CSS scale) browser entrypoint, fixed `60 Hz` accumulator loop, keyboard/pointer/gamepad wiring & `window.__IRON_VECTOR__` debug hook | Yes |
| `.krunked-gate.json` | Gate-Watch verification config (`npmScripts`: `typecheck`, `test`, `build`; strictly no `version` key) | Yes |
| `.gitignore` | Foundry IP-firewall ignores (`*.md` except `!README.md`, `.*-assets/`, raw archives/binaries, QA artifacts, secrets) | Yes |

> Any local untracked scratch notes (`*.md`) or raw local oracle extracts under `.krunked-ftl-assets/` are gitignored and non-canonical; nothing required to build, test, audit, or implement Waves 1–4 is omitted from tracked files.

---

## Locked Visual Medium Spec (Permanent)

- **Logical FBO:** Locked `1x` native pixel-grid presets (`768x432` Wide default +20%, `640x360` Classic; `hiScale = 1` permanently — NEVER bump to `1280x720`).
- **Display Scaling:** `PIXEL-SHARP FIT` (default — fills browser/fullscreen 16:9 cleanly via CSS `image-rendering: pixelated`) or `STRICT INTEGER LOCK` (`1x..6x` via `computeIntegerScale()`), with context `imageSmoothingEnabled = false`. Zero fractional sprite scaling; zero hi-bit mixels.
- **Deck & Crew Scale:** `24x24` native deck tiles; `20x24` chunky pixel alien crew frames (`2px` lateral margin inside each tile).
- **HUD Chrome:** Iron/charcoal pixel-beveled panels with `2px #000000` ink outlines and `0–2px` hard pixel corners. Strictly NO Tailwind/SaaS rounded cards, NO browser-antialiased `ctx.fillText()` / `ctx.strokeText()`, and NO SVG world or sector maps.
- **Space Vistas:** Native `640x360` (`integerScale: 1`) or half-res `320x180` (`integerScale: 2`) 4×4 Bayer-dithered raster backdrops only; in `768x432` Wide mode, the `640x360` vista is centered at strict `1:1` (`(64, 36)`) with a `2x2` Bayer-dithered perimeter blend and `1x` outer starfield (zero blur-stretch).
- **Playfield Grid Budgets (at native `24x24`, zero downscaling):**
  - Top bar `640x38` (`y: 0..37`) | Left crew rail `72x258` (`x: 0..71`) | Bottom console `640x64` (`y: 296..359`).
  - Standard combat: Player pane `312x250` (max `11x7` = `264x168`), gutter `14px`, Enemy header `236x28` + pane `236x222` (max `8x7` = `192x168`).
  - Boss combat: Player pane `294x250` (max `11x7`), gutter `10px`, Boss header `258x28` + pane `258x222` (max `10x8` = `240x192`).
- **Simulation Clock:** Fixed `60 Hz` deterministic accumulator (`SIM_CLOCK.fixedDtSec = 1/60`, speeds `0 / 0.5 / 1 / 2`) publishing `prevX` / `prevY` snapshots ready for `30 / 60 / 90 / 120 / uncapped` FPS presentation.

---

## Architecture Overview & Module Boundaries

Strict module layering isolates deterministic simulation from rendering, audio, and DOM I/O:

1. `src/contracts/` (frozen) — shared immutable types, integer HUD layout geometry, numeric parity tables (`parityCatalog.ts`), starter hull blueprints, `SPRITE_SLOTS`, and pure query helpers (`computeIntegerScale`, `interpolateCoord`, `matchBlueOption`).
2. `src/sim/` (pure headless TS, zero DOM imports) — immutable `Mulberry32` PRNG + FNV-1a `hashSimState()`, fixed `60 Hz` reducer consuming commands, instant 4-pool reactor/battery/ion/Aether power allocator, atmosphere/venting/door/fire/breach solver, crew room-graph BFS movement & boarding/teleporter/MC state machine, weapon charge/volley-sync/beam corner-slicer, bow-crossing `hitPlaneX` projectile resolver, hazards, enemy AI, 3-phase Sovereign Dreadnought controller, sector map + pursuit projector, blue-option event engine, store/upgrades.
3. `src/render/` (stateless Canvas 2D) — consumes immutable `CombatRenderSnapshot` + `alpha`, blits `1x` integer raster sprites via `hasSprite()` / `drawSprite1x()`, applies cached `source-atop` `HULL_MATTE_PROFILES` to legacy hulls while blitting pre-matted hulls directly, renders pixel-stepped `2x2` Bayer `honeyVfx.ts`, native pixel sector map (jump-radius ring + multi-jump pursuit preview), beveled chrome, visible enemy ready-lights, `39`-branch contextual hover tooltips, `SHIP [U]` refit / `[?]` help modals, and `F9` Playtest Drawer.
4. `src/audio/` — 100% procedural WebAudio, zero audio files. The pure `director.ts` maps consecutive sim states + events to a music directive, hazard levels, and SFX cues; `musicEngine.ts` is the tempo-locked sequencer over `score.ts`, crossfading two worlds that share no stem (Idle: dark open-fifth pads and silence; Battle: a muted minor-key pulse); `roomTone.ts` is the continuous hull hum on the SFX bus; `foley.ts` maps the 8 `AudioTransitionHooks` onto built-in foley; `sfxEngine.ts` holds `46` SFX recipes, polyphony caps, and hazard loops; `gameAudio.ts` is the gesture-unlocked facade. Audio never feeds back into the simulation.
5. `src/app/` & `src/main.ts` — phase-preserving `framePacer.ts`, gamepad drift & post-drawer `inputGuard.ts`, quantized `transitions.ts`, 5-step guided `tutorial.ts`, `requestAnimationFrame` loop, and keyboard/pointer/gamepad input adapter.

### 1. Strict Purity Boundary (Gate-Enforced)

- `src/contracts/` may import only sibling modules inside `src/contracts/` and must contain zero browser, DOM, canvas, audio, network, or non-deterministic clock/RNG calls (enforced by `src/contracts/gateAudit.test.ts`).
- `src/sim/` MUST import only from `src/contracts/` and sibling modules inside `src/sim/`. Zero references to `window`, `document`, `localStorage`, `sessionStorage`, `navigator`, `performance.now()`, `Date.now()`, `Math.random()`, `CanvasRenderingContext2D`, `HTMLCanvasElement`, `HTMLElement`, `AudioContext`, `requestAnimationFrame`, `fetch`, or `WebSocket` (automatically enforced on every non-test `.ts` file under `src/sim/` via `src/contracts/gateAudit.test.ts`).
- Every state transition runs as `stepSim(state, commandsForTick) -> { state, events }` at fixed `dt = 1 / 60`.
- Before applying movement velocity each tick, every moving actor (`CrewEntityState`, `ProjectileEntityState`, orbital drones) copies `prevX = x; prevY = y` so rendering can present smoothly at `30 / 60 / 90 / 120 / uncapped` FPS via `alpha = accumulator / fixedDtSec`.

### 2. Layered Power Allocator Model

Every ship computes effective power for each installed `SystemSlotState` via four orthogonal pools so instant zero-latency juggling while paused can never duplicate or strand bars:

1. `crewBonusPower` — count of living allied `aether` crew physically standing inside `roomId` (immune to ion lock and Ion Storm halving; clamped to `operationalCap = level - damage`).
2. `batteryPower` — temporary bonus bars sourced from active Backup Battery (`+2` at L1, `+4` at L2, `30s` active / `20s` cooldown). Eligible to feed cooldown-locked active systems (`cloaking`, `mind_control`, `hacking`, `teleporter`). On battery expiry, unlock and strip non-ion-locked battery bars first, then shed battery-fed cooldown bars cleanly on cooldown completion without reclaiming permanent reactor capacity twice.
3. `reactorPower` — drawn from `effectiveReactor = inIonStorm ? Math.floor(reactorTotal / 2) : reactorTotal`.
4. `ionLockSec` / `ionLockedBars` — prevents raising or lowering non-Aether committed bars; decrements strictly during unpaused simulation ticks (`dt * speed`). Each ion point adds `+5.0s`, capped at `25.0s`.

### 3. Bow-Crossing Hit Resolution Pipeline

1. **Launch:** Weapon checks power, target selection, ordnance availability (`ordnance >= ordnanceCost`), and `volleySyncGroup` readiness (if linked, every powered sibling sharing the same non-null `volleySyncGroup` must be `>= 100%` charged or hold `>= 1` stored charge). Zero evasion roll occurs at launch.
2. **Transit:** Projectiles advance horizontally/diagonally from attacker muzzle across `transitGutter` toward defender `targetPoint`. Defense drones target only `interceptable === true` projectiles inside their intercept arc.
3. **Shield Boundary (non-piercing & `shieldBubbles > 0`):** On the tick a projectile enters `defender.boundary.shieldEllipse` (or crosses `shieldHitPlaneX`), roll evasion once using current defender dodge (`engineDodge + mannedHelm + mannedEng`, scaled by autopilot retention if the helm is unmanned, `+60%` if cloaked — engine + master crew peaks at `55%` uncloaked and exceeds `100%` while cloaked).
   - Hit: consume `1` shield bubble (and apply ion damage + lock timer to Shields if `ionDamage > 0`).
   - Miss: flag `dodged = true` (projectile ghosts visually past the hull and despawns off-pane with floating `MISS` pixel callout).
4. **Hull Bow Boundary (`hullHitPlaneX` — unshielded or `shieldPierce >= shieldBubbles`):** On crossing `defender.boundary.hullHitPlaneX`, roll evasion once against *current* dodge (so pausing one tick before `hullHitPlaneX` to shift O2 -> Engines or trigger Cloak immediately changes hit odds).
5. **Impact / Beam Corner-Slicing:** Undodged projectiles apply hull/system/ion/crew damage plus `10%`-step fire/breach/stun rolls at `targetRoomId`. Beams skip evasion completely, advance `progress: 0 -> 1` from `startPoint` to `endPoint` clipped to `beamLengthPx`, test exact closed-segment intersection against each room AABB (including corner grazes via `<=` boundary inequality), record struck IDs in `struckRoomIds` so each room takes damage at most once, and apply `Math.max(0, hullDamage - Math.max(0, shieldBubbles - shieldPierce))`.

### 4. Core Tactical & QoL Guarantees

- **Bow-crossing `hitPlaneX` evasion:** Shielded non-piercing impacts check dodge at the shield ellipse boundary; unshielded and shield-piercing shots roll dodge strictly upon crossing `hullHitPlaneX` (never at launch).
- **Zero-charge instant power juggling:** Zero latency even while paused; O2 suffocation starts strictly below `5%`; Clone Bay retains a `3s` power-loss grace buffer; Backup Battery bonus bars can feed cooldown-locked systems; Aether crew bonus bars are ion-immune.
- **Boarding & atmosphere:** Send/recall walking crew mid-stride; Hacking locks hostile passage through clamped room doors (hacker passes freely); Mind Control on a mind-controlled ally cancels it immediately; Prism crew active stasis seal (`12s` / `50s` CD).
- **Weapon rules & QoL:** Per-weapon autofire (`Ctrl+Click`), global `AUTO`, optional Volley-Sync links, shields-down ion & pulsar dodging, solar flare shield mitigation, never-miss corner-slicing beams, and visible enemy hull-mount ready-lights (amber at `>=85%`, crimson at `100%`).
- **Blue-option matcher:** Evaluates installed system capacity (even unpowered), living crew species, mounted weapons (unpowered ok; cargo excluded), equipped drones, installed augments, and resource minimums.
- **Original QoL:** Crew Battle-Station Save/Recall hotkeys, native canvas sector map hover jump-radius + projected fleet pursuit arcs, and Wave 1 `F9` Playtest Drawer.

### 5. Render Layer Z-Order (`640x360`, `hiScale = 1`)

1. Space vista (`640x360` @ `1x` or `320x180` Bayer nebula plate @ `2x`) + hazard ambiance glow.
2. Defender & attacker exterior thruster plumes, mounted weapon strips (with `readyLightAnchor` LED overlay), hull armor (`2px #000` outline).
3. `24x24` deck floor tiles, scorch decals, O2 low/vacuum diagonal hatch, system room silhouette glyphs (`16x16`), consoles & 2×2 inlays (`48x48`).
4. Interior/airlock doors + Hacking violet clamp / Prism stasis bars.
5. Tile hazards: hull breaches (`vfx_breach_tile`), fires (`vfx_fire_tile`).
6. Crew (`20x24` `crew_<species>_sheet`), interior drones (`18x18`), selection outline & pixel health/action bars.
7. Shield & overshield pixel-stepped ellipse contours + `vfx_shield_ripple`.
8. Orbital drones, projectiles (interpolated & snapped with `Math.round()`), beam ribbons, explosions, floating bitmap combat numbers (`-2`, `MISS`, `ION`).
9. Pixel-beveled iron/charcoal HUD chrome (`topBar`, `crewRail`, `enemyHeader`, `bottomBar`).
10. Active modal drawn purely on canvas (`sector_map`, `sector_tree`, `event`, `store`, `ship_upgrade`, or `F9` Playtest Drawer).

---

## Wave 0–4 Behavioral Spec & Acceptance Criteria

### Vertical Slice & Milestone Targets

- **Wave 0 (Frozen Foundation — Complete):** Clean-room oracle extraction, TypeScript/Vite/Vitest/Playwright scaffold, `.krunked-gate.json`, IP-firewall `.gitignore`, frozen `index.ts` + `parityCatalog.ts` + `spriteSlots.ts`, canonical tracked `README.md`, compiling `640x360` renderer + HUD proof, baseline contract + purity + IP-firewall gate tests.
- **Wave 1 (Core Combat Sandbox + `F9` Drawer — Complete):** Full `src/sim/` loop for `vanguard_a` vs enemy AI hulls; layered power juggling; `hitPlaneX` bow-crossing resolution; Volley-Sync + `Ctrl+Click` per-weapon autofire; corner-slicing beams; O2/venting/doors/fire/breach; crew pathing, manning XP, Battle-Station Save/Recall; visible enemy ready-lights; working `F9` Playtest Drawer.
- **Wave 2 (Advanced Systems, Boarding, Hazards, Campaign & Flagship — Complete):** Cloaking, Teleporter (mid-stride teleport/recall), Hacking (clamped doors + disruption modes), Mind Control (plus ally counter-cleanse), Clone Bay (`3s` power-loss buffer), Backup Battery feeding cooldown locks, orbital/interior drones (`9` runtime drones), `7` playable cruiser hulls (`vanguard_a`, `bastion_a`, `fang_a`, `wraith_a`, `carrier_a`, `cutter_a`, `psion_a`), all `8` alien species passives + Prism stasis ability, `nebula` + all `5` active hazards (Asteroids, Solar Flare w/ shield mitigation, Pulsar w/ shields-down dodge, Ion Storm, Anti-Ship Battery), Sector 1–8 branching map with hover jump-radius & multi-jump fleet pursuit preview, `20` clean-room events (`43` blue-option choices via `matchBlueOption()`), stores & scrap economy parity, and the 3-phase Sovereign Dreadnought including Veteran inner-bay corridor links, Phase 2/3 power surges, and 0-crew AI auto-repair fallback.
- **Wave 3 (Parity Tuning, High-Refresh Pacing & Visual Honey — Complete):** Retail parity tuning, phase-preserving `framePacer.ts` + `1x` sub-tick interpolation (`30/60/90/120/uncapped`), `inputGuard.ts` gamepad drift suppression + post-`F9` mouse restoration, and zero-blur `2x2` Bayer pixel-stepped `honeyVfx.ts`.
- **Wave 4 & Pass 5A/5B (Art, Procedural Audio & Calm Onboarding — Complete, v1.0 Playtest-Ready):** `9` off-repo-packed lossless `RGBA8` atlases (`public/art/`, `80` sprite keys) with `hasSprite()` capability gates; procedural WebAudio (`10%` default music splitting Idle open-fifth ASMR pads and minor-key Battle pulse, `9500 -> 400 Hz` pause sweep, SFX-bus `88/142 Hz` hull room tone, `46` capped SFX + `8`-hook transition foley); serene Title -> Hangar -> peaceful Sector 1 Beacon 0 onboarding, 5-step guided tutorial with auto-paused first combat, `39`-branch `1x` hover tooltips, `SHIP [U]` Refit modal, `[?] / F1` Quick Controls, and quantized jump/entry/breakup/modal choreography. *(Deferred post-v1.0: mid-run save/resume serialization; audio, FPS cap, and tutorial toggles already persist in `localStorage`.)*

### Testable Acceptance Criteria

| # | Criterion | Enforced By |
| :---: | --- | --- |
| 1 | `canvas.width === 640 && canvas.height === 360` across every viewport resize; rendered CSS width/height are exact integer multiples (`1..6`) with `image-rendering: pixelated` and `imageSmoothingEnabled = false`. | Wave 0 contract/static tests (`contracts.test.ts`, `gateAudit.test.ts`) + Wave 4 Playwright resize check |
| 2 | Zero `<svg>` elements in DOM (and zero `fillText` / `strokeText` / CSS rounded card rules) during gameplay, combat, or sector map inspection. | Wave 0 static scan (`gateAudit.test.ts`) + Wave 3/4 Playwright check |
| 3 | `src/contracts/` and `src/sim/` maintain strict headless purity (no DOM, canvas, audio, network, or non-deterministic clock/RNG references). | Wave 0+ automated AST/source scan (`gateAudit.test.ts`) |
| 4 | Toggling `Space` freezes simulation tick count while permitting instant reactor reassignment (`0s` latency), door toggles, weapon targeting, autofire/volley-sync linking, and crew move orders. | Wave 0 clock/power contract locks + Wave 1 `src/sim/` unit tests |
| 5 | Dropping O2 to `0` power drains oxygen at `1.2%/s`; crew sustain `0` suffocation HP loss while `oxygenPct >= 5.0` and `6.4 HP/s` (`* species.suffocationDamageMult`) strictly below `5.0%`. | Wave 0 `ATMOSPHERE_SPEC` test + Wave 1 atmosphere sim test |
| 6 | Activating Cloak (`+60%` dodge) or shifting power into Engines `1` tick *before* an unshielded torpedo crosses `hullHitPlaneX` alters dodge probability immediately (never evaluated at launch). | Wave 0 `HIT_RESOLUTION_INVARIANTS` test + Wave 1/2 ballistic sim test |
| 7 | Linking Weapon 0 (`10s` CD) and Weapon 1 (`17s` CD) to `volleySyncGroup = 1` holds Weapon 0 at `100%` ready until tick `17 * 60` (adjusted by weapon manning multiplier), firing both on the exact same tick. | Wave 1 weapon scheduler sim test |
| 8 | `Ctrl+Click` toggles `WeaponSlotState.autoFire` independently per weapon without flipping `globalAutoFire`. | Wave 1 input/command bus sim test |
| 9 | Dropping Shields before a Pulsar wave or incoming Ion orb permits evasion checks via `ENGINE_DODGE_PCT_BY_POWER` + manned bonuses; Solar Flares are mitigated by active shield bubbles. | Wave 0 hazard/hit invariant tests + Wave 2 combat sim test |
| 10 | Blue options unlock when a matching system meets required installed capacity with `0` reactor bars assigned, or when a matching weapon/drone is mounted/equipped unpowered; unmounted cargo MUST NOT unlock blue options. | Wave 0 `matchBlueOption()` tests (`contracts.test.ts`, `gateAudit.test.ts`) + Wave 3 event engine test |
| 11 | Killing all `11` Sovereign Dreadnought crew toggles `aiFallbackActive = true`, repairing damaged unbreached systems at `0.45x` baseline rate while retaining `50%` autopilot dodge. | Wave 0 `FLAGSHIP_SPEC` test + Wave 3 boss sim test |

### Clean-Room IP Firewall Checklist

- Zero files copied from external retail install directories.
- Zero retail faction, ship, species, weapon, NPC, title, or studio proper nouns inside tracked source, HTML, config, typed parity tables, filenames, comments, or docs (checked on every `npm test` run via `src/contracts/gateAudit.test.ts`).
- Temporary unpacking scripts live solely under `%TEMP%\krunked-ftl-recon\` (never inside the repository).
- Playwright verification screenshots live solely under `%TEMP%\krunked-qa-ftl-w0\` (never tracked in Git).

---

## Extracted Clean-Room Parity Tables

Provenance legend: **`reference_archive`** = parsed directly read-only in-memory from local archive version `1.6.14` (`3,219` archive entries; `189` `data/` entries). **`engine_constant_spec`** = runtime engine constants not serialized in archive XML. The full machine-readable dataset is committed in `src/contracts/parityCatalog.ts` and re-exported from `src/contracts/index.ts`.

### 1. Systems (`reference_archive`)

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

### 2. Reactor, Dodge, Atmosphere & Active System Curves (`engine_constant_spec`)

- **Reactor (max 25 bars):** bars `1..10` (`1..9 -> +1`): `20` | `11..15`: `25` | `16..20`: `30` | `21..25`: `35` scrap.
- **Engine Dodge (`0..8` power):** `0%, 5%, 10%, 15%, 20%, 25%, 28%, 31%, 35%`.
- **Manned Bonuses (untrained / veteran / master):** Helm & Engines `+5 / +7 / +10%` dodge each; Shields `1.10x / 1.20x / 1.29x` recharge; Weapons `1.10x / 1.15x / 1.20x` reload; Doors & Sensors `+1` effective level.
- **Autopilot Retention (Piloting L0/L1/L2/L3 unmanned):** `0% / 0% / 50% / 80%`.
- **Shield Recharge:** `2` bars/bubble (max `4` player bubbles); bubbles 1–4 take `2.00s / 2.00s / 1.72s / 1.33s` (`0s` extra delay after depletion); ion lock `5s/pt` (max stack `25s`).
- **Active Cooldowns / Durations:** Cloak `5/10/15s` active (`+60%` dodge, `20s` CD, `-1s` per uncloaked shot, pauses enemy weapon charge & lock-on); Battery `+2/+4` bars for `30s` (`20s` CD, feeds locked cooldown systems); Teleporter `20/15/10s` CD; Hacking `4/7/10s` (`20s` CD, `1` drone part, locks target doors); Mind Control `14/20/28s` (`20s` CD, `+0/+15/+30` HP, `1.0/1.25/2.0x` dmg, cancels enemy MC); Medbay `6.4/9.6/19.2` HP/s; Clone Bay `12/9/7s` revive (`8/16/25` jump heal, `3s` power-loss grace buffer); Artillery `50/40/30/20s` CD.
- **Atmosphere & Doors:** passive drain `1.2%/s`; O2 refill L0–L3 `0 / 2.4 / 7.2 / 10.8%/s`; suffocation threshold `<5.0%` at `6.4 HP/s`; single airlock vent `18%/s`; hull breach drain `9%/s`; fire O2 drain `1.5%/s` per tile (extinguishes `<10%`); door break HP by effective level L0–L4 `0 / 0 / 32 / 64 / 96`.

### 3. Weapons, Drones & Augments (`reference_archive` — 68 Weapons, 21 Drones, 32 Augments)

Archive weapon breakdown (`68` total across `5` raw XML classes, splitting laser/ion `28` by damage type): **`19` laser**, **`9` ion**, **`14` missile**, **`12` beam**, **`9` bomb**, **`5` flak_burst**; **`21` drones** (`30..85` scrap, `1..4` pwr); **`32` augments** (`30..120` scrap, `6` stackable). `fireChancePct` / `breachChancePct` / `stunChancePct` step in `10%` increments (`0..100%`).

#### Core Clean-Room Starter Benchmarks (`CORE_WEAPON_ARCHETYPES`)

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

#### Complete Anonymized Weapon Parity Table (68 Definitions, `reference_archive`)

Legend: `Boss/Art` = boss or artillery-only blueprint; `Shots` shows `N` (or `N+F` when cosmetic debris shards `F > 0`); `Dmg (H/S/I/C)` lists hull damage, explicit system override (or `=` when matching hull), ion damage, and crew damage (`units × 15 HP`, or `=` when matching default); `F/B/St` = fire / breach / stun chance in `10%` steps; `Ord` = ordnance consumed; `Spd` = ref projectile speed; `Len/Rad` = ref `35px` beam length or flak scatter radius; `Flags` = `D` (double hull on empty rooms), `L` (room door lockdown), `T` (drone-targetable), `Chg:N` (max charge stacks), `Chn:cd/dmg(delta×max)` (chain boost).

| Code | Family | Boss/Art | Pwr | CD (s) | Shots | Dmg (H/S/I/C) | SP | F/B/St (%) | Stun (s) | Ord | Spd | Len/Rad (35px) | Flags | Cost | Rar |
| --- | --- | :---: | ---: | ---: | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| `laser_01` | laser | — | 0 | 0 | 1 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | — | 0 | 0 |
| `laser_02` | laser | — | 0 | 0 | 1 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | 120 | — | — | 0 | 0 |
| `laser_03` | laser | — | 1 | 5.5 | 1 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | — | — | Chg:2 | 30 | 0 |
| `laser_04` | laser | — | 1 | 9 | 1 | `2/=/0/=` | 0 | `30/30/20` | 0 | 0 | — | — | — | 50 | 2 |
| `laser_05` | laser | — | 1 | 9 | 1 | `3/=/0/=` | 5 | `0/100/0` | 0 | 0 | 20 | — | — | 55 | 0 |
| `laser_06` | laser | — | 1 | 10 | 1 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | — | 20 | 0 |
| `laser_07` | laser | — | 1 | 10 | 2 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | — | 25 | 0 |
| `laser_08` | laser | — | 2 | 6 | 1 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | — | — | Chg:2 | 55 | 3 |
| `laser_09` | laser | — | 2 | 10 | 1 | `2/=/0/=` | 1 | `30/30/0` | 0 | 0 | — | — | — | 55 | 0 |
| `laser_10` | laser | — | 2 | 11 | 2 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | — | 50 | 1 |
| `laser_11` | laser | — | 2 | 12 | 3 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | — | 80 | 4 |
| `laser_12` | laser | — | 2 | 14 | 2 | `1/=/0/=` | 0 | `0/20/0` | 0 | 0 | 75 | — | D | 55 | 2 |
| `laser_13` | laser | — | 2 | 16 | 2 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | Chn:cd(3×3) | 65 | 3 |
| `laser_14` | laser | — | 3 | 5 | 1 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | Chg:4 | 70 | 3 |
| `laser_15` | laser | — | 3 | 13 | 2 | `2/=/0/=` | 0 | `30/30/20` | 0 | 0 | — | — | — | 65 | 4 |
| `laser_16` | laser | — | 3 | 15 | 3 | `1/=/0/=` | 0 | `10/30/0` | 0 | 0 | 90 | — | D | 75 | 3 |
| `laser_17` | laser | — | 4 | 11.1 | 1 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | — | — | Chn:cd(2×5) | 95 | 5 |
| `laser_18` | laser | — | 4 | 19 | 5 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | — | — | — | 95 | 4 |
| `laser_19` | laser | Y | 1 | 20 | 3 | `1/=/0/=` | 0 | `10/10/0` | 0 | 0 | — | — | — | 55 | 0 |
| `ion_01` | ion | — | 0 | 0 | 1 | `0/=/1/=` | 0 | `0/0/0` | 0 | 0 | 30 | — | — | 0 | 0 |
| `ion_02` | ion | — | 0 | 0 | 1 | `0/=/1/=` | 0 | `0/0/0` | 0 | 0 | 90 | — | — | 0 | 0 |
| `ion_03` | ion | — | 1 | 8 | 1 | `0/=/1/=` | 0 | `0/0/10` | 0 | 0 | 30 | — | — | 30 | 3 |
| `ion_04` | ion | — | 1 | 10 | 1 | `0/=/1/=` | 0 | `0/0/0` | 5 | 0 | 30 | — | — | 35 | 4 |
| `ion_05` | ion | — | 2 | 6 | 1 | `0/=/1/=` | 0 | `0/0/0` | 0 | 0 | 30 | — | Chg:3 | 50 | 3 |
| `ion_06` | ion | — | 2 | 13 | 1 | `0/=/2/=` | 0 | `0/0/20` | 0 | 0 | 40 | — | — | 45 | 3 |
| `ion_07` | ion | — | 3 | 4 | 1 | `0/=/1/=` | 0 | `0/0/10` | 0 | 0 | 30 | — | — | 70 | 4 |
| `ion_08` | ion | — | 3 | 14 | 1 | `0/=/1/=` | 0 | `0/0/0` | 0 | 0 | 30 | — | Chn:dmg(1×3) | 55 | 4 |
| `ion_09` | ion | Y | 1 | 28 | 3 | `0/=/1/=` | 0 | `0/0/0` | 0 | 0 | 40 | — | — | 40 | 0 |
| `missile_01` | missile | — | 0 | 0 | 1 | `1/=/0/=` | 5 | `10/10/0` | 0 | 0 | — | — | — | 0 | 0 |
| `missile_02` | missile | — | 1 | 9 | 1 | `1/=/0/=` | 5 | `0/10/20` | 0 | 0 | — | — | — | 20 | 0 |
| `missile_03` | missile | — | 1 | 9 | 1 | `1/=/0/=` | 5 | `10/10/10` | 0 | 1 | — | — | — | 20 | 0 |
| `missile_04` | missile | — | 1 | 11 | 1 | `2/=/0/=` | 5 | `10/10/10` | 0 | 1 | — | — | — | 38 | 0 |
| `missile_05` | missile | — | 1 | 13 | 1 | `2/=/0/=` | 1 | `0/10/20` | 0 | 0 | 50 | — | — | 20 | 0 |
| `missile_06` | missile | — | 2 | 10 | 1 | `2/=/0/=` | 5 | `10/10/10` | 0 | 1 | — | — | — | 38 | 0 |
| `missile_07` | missile | — | 2 | 15 | 2 | `1/=/0/=` | 1 | `0/10/10` | 0 | 0 | 50 | — | — | 20 | 0 |
| `missile_08` | missile | — | 2 | 17 | 1 | `2/=/0/=` | 5 | `10/30/10` | 0 | 1 | — | — | D | 65 | 3 |
| `missile_09` | missile | — | 3 | 14 | 1 | `3/=/0/=` | 5 | `30/20/10` | 0 | 1 | — | — | — | 45 | 2 |
| `missile_10` | missile | — | 3 | 17 | 3 | `1/=/0/=` | 1 | `0/10/10` | 0 | 0 | 50 | — | — | 20 | 0 |
| `missile_11` | missile | — | 3 | 19 | 1 | `4/=/0/=` | 1 | `0/100/20` | 0 | 0 | 50 | — | — | 20 | 0 |
| `missile_12` | missile | — | 3 | 20 | 2 | `2/=/0/=` | 5 | `30/20/10` | 0 | 1 | — | — | — | 60 | 3 |
| `missile_13` | missile | — | 3 | 22 | 1 | `4/=/0/=` | 5 | `30/80/10` | 0 | 1 | — | — | — | 65 | 3 |
| `missile_14` | missile | Y | 1 | 23 | 3 | `1/=/0/=` | 5 | `30/20/0` | 0 | 0 | — | — | — | 80 | 0 |
| `beam_01` | beam | — | 0 | 0 | 0 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | 3 | L20 | — | 0 | 0 |
| `beam_02` | beam | — | 0 | 0 | 0 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | 8 | L40 | — | 0 | 0 |
| `beam_03` | beam | — | 0 | 0 | 0 | `0/=/0/=` | 0 | `90/0/0` | 0 | 0 | 2 | L10 | — | 0 | 0 |
| `beam_04` | beam | — | 1 | 12 | 0 | `1/=/0/=` | 0 | `10/0/0` | 0 | 0 | 3 | L45 | — | 20 | 0 |
| `beam_05` | beam | — | 2 | 14 | 0 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | — | L100 | D | 70 | 3 |
| `beam_06` | beam | — | 2 | 16 | 0 | `0/=/0/60` | 0 | `0/0/0` | 0 | 0 | 13 | L140 | — | 50 | 5 |
| `beam_07` | beam | — | 2 | 16 | 0 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | 13 | L170 | — | 55 | 2 |
| `beam_08` | beam | — | 2 | 20 | 0 | `0/=/0/=` | 0 | `80/0/0` | 0 | 0 | — | L140 | — | 50 | 3 |
| `beam_09` | beam | — | 3 | 17 | 0 | `2/=/0/=` | 0 | `0/0/0` | 0 | 0 | — | L80 | — | 65 | 2 |
| `beam_10` | beam | — | 4 | 25 | 0 | `3/=/0/=` | 0 | `0/0/0` | 0 | 0 | — | L80 | — | 95 | 5 |
| `beam_11` | beam | Y | 1 | 26 | 0 | `2/=/0/=` | 0 | `0/0/0` | 0 | 0 | — | L100 | — | 70 | 0 |
| `beam_12` | beam | Y | 1 | 40 | 0 | `1/=/0/=` | 5 | `10/0/0` | 0 | 0 | 13 | L500 | — | 0 | 0 |
| `bomb_01` | bomb | — | 1 | 9 | 1 | `0/1/0/30` | 0 | `0/100/0` | 0 | 1 | — | — | — | 50 | 0 |
| `bomb_02` | bomb | — | 1 | 13 | 1 | `0/2/0/30` | 0 | `10/0/0` | 0 | 1 | — | — | — | 45 | 1 |
| `bomb_03` | bomb | — | 1 | 14 | 1 | `0/-8/0/0` | 0 | `0/0/0` | 0 | 1 | — | — | — | 40 | 3 |
| `bomb_04` | bomb | — | 1 | 15 | 1 | `0/0/0/0` | 0 | `0/0/0` | 0 | 1 | — | — | L | 45 | 0 |
| `bomb_05` | bomb | — | 1 | 17 | 1 | `0/0/1/0` | 0 | `0/0/0` | 15 | 1 | — | — | — | 45 | 2 |
| `bomb_06` | bomb | — | 1 | 18 | 1 | `0/0/0/-150` | 0 | `0/0/0` | 0 | 1 | — | — | — | 40 | 3 |
| `bomb_07` | bomb | — | 1 | 22 | 1 | `0/=/4/=` | 0 | `0/0/20` | 0 | 1 | — | — | — | 55 | 3 |
| `bomb_08` | bomb | — | 2 | 15 | 1 | `0/0/0/30` | 0 | `100/0/0` | 0 | 1 | — | — | — | 50 | 2 |
| `bomb_09` | bomb | — | 2 | 17 | 1 | `0/3/0/45` | 0 | `0/100/0` | 0 | 1 | — | — | — | 60 | 4 |
| `flak_burst_01` | flak_burst | — | 1 | 8 | 3+3 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | 26 | R40 | T1 | 60 | 0 |
| `flak_burst_02` | flak_burst | — | 2 | 7 | 1 | `1/=/0/=` | 5 | `10/10/0` | 0 | 1 | 45 | R31 | T1, Chg:3 | 65 | 4 |
| `flak_burst_03` | flak_burst | — | 2 | 10 | 3+3 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | 26 | R42 | T1 | 65 | 1 |
| `flak_burst_04` | flak_burst | — | 3 | 21 | 7+6 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | 26 | R55 | T1 | 80 | 4 |
| `flak_burst_05` | flak_burst | Y | 3 | 40 | 7+7 | `1/=/0/=` | 0 | `0/0/0` | 0 | 0 | 26 | R35 | T1 | 75 | 0 |

#### Complete Anonymized Drone Parity Table (21 Definitions, `reference_archive`)

| Code | Role | Tier | Intercept | Pwr | CD (ms) | Speed (ref) | Cost | Rar |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| `drone_01` | battle | 1 | — | 2 | — | — | 35 | 2 |
| `drone_02` | boarder | 1 | — | 2 | — | 18 | 70 | 0 |
| `drone_03` | boarder | 1 | — | 3 | — | 18 | 65 | 4 |
| `drone_04` | boarder | 1 | — | 3 | — | 18 | 70 | 4 |
| `drone_05` | combat | 1 | — | 2 | 1000 | 5 | 50 | 0 |
| `drone_06` | combat | 1 | — | 2 | 1000 | 5 | 50 | 0 |
| `drone_07` | combat | 1 | — | 2 | 1000 | 15 | 50 | 2 |
| `drone_08` | combat | 1 | — | 2 | 1000 | 15 | 50 | 3 |
| `drone_09` | combat | 1 | — | 3 | 1000 | 12 | 50 | 4 |
| `drone_10` | combat | 1 | — | 3 | 1000 | 11 | 60 | 5 |
| `drone_11` | combat | 1 | — | 4 | 1000 | 28 | 75 | 5 |
| `drone_12` | defense | 1 | drones | 1 | 7000 | 5 | 35 | 1 |
| `drone_13` | defense | 1 | — | 2 | 1000 | 5 | 50 | 1 |
| `drone_14` | defense | 2 | — | 2 | 750 | 7 | 75 | 0 |
| `drone_15` | defense | 1 | lasers | 3 | 880 | 7 | 70 | 3 |
| `drone_16` | defense | 1 | lasers | 3 | 880 | 7 | 70 | 0 |
| `drone_17` | hacking | 1 | — | 1 | — | 28 | 70 | 0 |
| `drone_18` | repair | 1 | — | 1 | — | — | 30 | 1 |
| `drone_19` | shield | 1 | — | 2 | 15000 | 5 | 60 | 0 |
| `drone_20` | shield | 1 | — | 3 | 15000 | 5 | 60 | 4 |
| `drone_21` | ship_repair | 1 | — | 2 | 1000 | 20 | 85 | 4 |

### 4. Ship Topologies, Door Graphs & Starting Configurations (`reference_archive`)

- **Player ships (`29` non-tutorial defs):** `14–20` rooms, `32–56` tiles, ref `35px` span X `8–15` / Y `6–10`, `0–14` airlocks, `30` max hull, `2–11` start reactor, `1–4` start crew, `3–4` weapon slots, `2–3` drone slots. Room rectangles across all player layouts are strictly `2x1` (184), `2x2` (155), and `1x2` (132).
- **Enemy ships (`59` defs):** `5–21` rooms, `10–54` tiles, `5–30` hull, `6–44` reactor, `0–2` airlocks; system caps reach `10` for Shields/Weapons in late sectors.
- **Reference scaling insight:** Reference uses `35x35` tiles inside `1280x720` (spans up to `15x10`). Clean-room `krunked-ftl` keeps chunky `24x24` tiles at `640x360`, so `VANGUARD_A_BLUEPRINT` packs `13` rooms / `44` tiles / `16` interior doors / `4` airlocks into a symmetric `10x6` (`240x144` px) footprint.

#### Complete Anonymized Player Ship Configurations (29 Non-Tutorial Hulls, `reference_archive`)

| Hull | Rooms | Tiles | Span (35px) | Int Doors | Airlocks | Max Hull | Reactor | W/D Slots | Start W/Ord/D/DP/Aug | Crew (Groups) | Starting Systems |
| --- | ---: | ---: | :---: | ---: | ---: | ---: | ---: | :---: | :---: | :---: | --- |
| `H01` | 16 | 42 | `8x8` | 18 | 8 | 30 | 8 | `4/2` | `2/3/0/9/1` | `3 [1+2]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:1 SHD:2 WPN:3 CLN:1 HCK:1` |
| `H02` | 18 | 50 | `9x10` | 20 | 14 | 30 | 8 | `4/2` | `1/0/0/0/1` | `3 [1+2]` | `PLT:1 DOR:1 O2:1 ENG:1 SHD:2 WPN:1 CLN:1 TLP:1 MND:1` |
| `H03` | 16 | 42 | `9x7` | 18 | 4 | 30 | 10 | `3/3` | `1/0/1/15/1` | `3 [1+2]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:3 DRN:3 MED:1` |
| `H04` | 14 | 32 | `9x7` | 17 | 4 | 30 | 9 | `3/3` | `2/0/3/6/1` | `1 [1]` | `PLT:1 DOR:1 O2:1 ENG:1 SHD:2 WPN:3 DRN:3 MED:1` |
| `H05` | 17 | 40 | `9x7` | 18 | 5 | 30 | 9 | `3/3` | `1/0/1/25/1` | `3 [1+2]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:1 DRN:2 CLN:1 HCK:1` |
| `H06` | 19 | 54 | `15x8` | 23 | 8 | 30 | 8 | `4/2` | `2/0/0/0/1` | `4 [2+2]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:3 MED:1` |
| `H07` | 16 | 46 | `14x8` | 16 | 4 | 30 | 8 | `4/2` | `0/0/0/0/1` | `3 [3]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:1 MED:1 TLP:1 CLK:1` |
| `H08` | 17 | 48 | `15x6` | 20 | 6 | 30 | 8 | `4/2` | `2/8/0/0/0` | `3 [3]` | `PLT:1 DOR:1 SNS:1 MED:1 O2:1 SHD:2 ENG:2 WPN:3` |
| `H09` | 18 | 46 | `13x7` | 21 | 6 | 30 | 5 | `4/2` | `2/12/0/2/1` | `3 [3]` | `PLT:1 DOR:2 SNS:1 O2:1 ENG:1 SHD:2 WPN:3 MED:1` |
| `H10` | 15 | 40 | `12x6` | 18 | 5 | 30 | 5 | `4/2` | `3/0/0/2/1` | `3 [3]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:1 WPN:4 MED:1` |
| `H11` | 18 | 46 | `13x7` | 22 | 6 | 30 | 2 | `4/2` | `1/2/1/15/1` | `4 [4]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:2 DRN:3 CLN:1 BAT:2` |
| `H12` | 18 | 46 | `15x8` | 20 | 6 | 30 | 8 | `4/2` | `1/5/0/2/0` | `4 [1+1+1+1]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:2 MED:1 ART:1` |
| `H13` | 18 | 44 | `13x9` | 18 | 8 | 30 | 9 | `4/2` | `2/9/0/0/0` | `3 [1+1+1]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:2 MED:1 ART:2` |
| `H14` | 19 | 46 | `15x8` | 21 | 12 | 30 | 7 | `4/2` | `0/5/0/0/1` | `4 [1+2+1]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:1 CLN:2 TLP:1 ART:1` |
| `H15` | 17 | 48 | `15x6` | 20 | 6 | 30 | 8 | `4/2` | `2/8/0/2/0` | `3 [3]` | `PLT:1 DOR:1 SNS:1 MED:1 O2:1 SHD:2 ENG:2 WPN:3` |
| `H16` | 15 | 42 | `14x7` | 19 | 12 | 30 | 8 | `4/2` | `4/5/0/0/0` | `4 [2+1+1]` | `PLT:1 DOR:1 SNS:1 MED:1 O2:1 SHD:2 ENG:2 WPN:4` |
| `H17` | 18 | 46 | `15x6` | 26 | 6 | 30 | 7 | `4/2` | `2/4/0/3/0` | `3 [1+1+1]` | `PLT:1 DOR:1 SNS:2 CLN:1 O2:1 SHD:2 ENG:2 WPN:2` |
| `H18` | 15 | 40 | `8x8` | 16 | 4 | 30 | 8 | `4/2` | `3/15/0/0/1` | `2 [2]` | `PLT:1 DOR:2 O2:1 ENG:2 SHD:2 WPN:3 MED:1` |
| `H19` | 20 | 54 | `12x10` | 22 | 10 | 30 | 7 | `4/2` | `2/25/0/0/1` | `3 [3]` | `PLT:1 DOR:2 O2:1 ENG:2 SHD:2 WPN:2 TLP:1` |
| `H20` | 16 | 42 | `8x8` | 20 | 8 | 30 | 9 | `4/2` | `1/1/0/15/1` | `3 [3]` | `PLT:1 DOR:2 O2:1 ENG:2 SHD:2 WPN:2 CLN:1 MND:1 HCK:1` |
| `H21` | 18 | 54 | `12x10` | 19 | 6 | 30 | 7 | `3/2` | `2/16/0/0/1` | `4 [3+1]` | `PLT:1 DOR:1 O2:1 SHD:2 ENG:2 WPN:1 MED:1 TLP:1` |
| `H22` | 17 | 46 | `11x10` | 21 | 8 | 30 | 11 | `3/2` | `0/0/2/15/1` | `2 [2]` | `PLT:1 DOR:1 SNS:1 O2:1 SHD:4 ENG:1 WPN:1 DRN:3 MED:1 TLP:1` |
| `H23` | 18 | 56 | `12x10` | 20 | 14 | 30 | 8 | `3/2` | `2/20/0/0/1` | `3 [1+1+1]` | `PLT:1 DOR:1 SNS:1 O2:1 SHD:2 ENG:2 WPN:2 CLN:2 TLP:1` |
| `H24` | 18 | 48 | `9x6` | 26 | 4 | 30 | 8 | `4/2` | `2/28/0/0/1` | `3 [3]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:3 MED:1` |
| `H25` | 16 | 44 | `9x7` | 21 | 0 | 30 | 8 | `4/2` | `3/18/0/0/1` | `4 [4]` | `PLT:1 SNS:1 O2:2 ENG:2 SHD:2 WPN:3 MED:1` |
| `H26` | 17 | 40 | `9x6` | 19 | 12 | 30 | 8 | `4/2` | `2/15/0/0/1` | `3 [2+1]` | `PLT:1 DOR:1 SNS:1 O2:1 ENG:2 SHD:2 WPN:3 CLN:1` |
| `H27` | 15 | 40 | `13x6` | 17 | 4 | 30 | 8 | `3/2` | `2/0/0/0/2` | `3 [3]` | `PLT:1 DOR:1 SNS:2 O2:1 ENG:4 WPN:2 MED:1 CLK:1` |
| `H28` | 15 | 38 | `12x7` | 17 | 3 | 30 | 7 | `3/2` | `1/0/0/0/1` | `3 [2+1]` | `PLT:1 DOR:1 SNS:2 O2:1 ENG:2 WPN:4 MED:1 CLK:2` |
| `H29` | 14 | 40 | `13x6` | 15 | 8 | 30 | 7 | `3/3` | `2/0/2/16/1` | `3 [1+1+1]` | `PLT:1 DOR:1 O2:1 ENG:3 WPN:2 DRN:2 CLN:1` |

#### Complete Anonymized Player Ship Door Graphs (`H01`–`H29`, Zero-Indexed Room Pairs)

Duplicate room pairs indicate two distinct parallel doors separating adjacent multi-tile rooms. All 29 graphs are verified connected with zero self-loops in `src/contracts/gateAudit.test.ts`.

| Hull | Interior Edges (`u-v`) |
| --- | --- |
| `H01` | `0-1, 0-4, 1-2, 2-3, 3-5, 3-6, 4-5, 5-7, 6-8, 7-9, 8-10, 9-12, 9-13, 10-13, 11-12, 11-14, 13-15, 14-15` |
| `H02` | `0-1, 0-3, 1-4, 2-3, 2-5, 3-5, 4-6, 4-7, 7-8, 7-9, 8-10, 9-10, 10-13, 11-12, 11-15, 12-15, 13-14, 13-17, 15-16, 16-17` |
| `H03` | `0-1, 1-2, 1-15, 2-3, 3-5, 4-5, 4-6, 6-7, 6-9, 7-8, 7-9, 9-10, 9-11, 11-12, 12-14, 13-14, 13-14, 14-15` |
| `H04` | `0-1, 0-5, 1-2, 2-3, 3-6, 4-5, 4-5, 5-7, 6-9, 6-12, 7-8, 8-9, 8-10, 8-10, 9-11, 9-11, 12-13` |
| `H05` | `0-1, 1-2, 1-7, 2-3, 2-7, 3-4, 4-5, 5-6, 6-9, 7-11, 8-9, 8-11, 10-12, 11-12, 12-13, 13-15, 14-16, 15-16` |
| `H06` | `0-1, 1-2, 1-4, 2-3, 2-7, 2-8, 4-5, 5-6, 5-6, 6-7, 6-9, 7-10, 9-10, 10-11, 11-12, 12-13, 13-14, 13-18, 14-15, 14-16, 14-18, 16-17, 16-17` |
| `H07` | `0-1, 0-1, 0-3, 2-3, 3-9, 4-5, 4-11, 5-6, 6-7, 8-9, 9-10, 9-12, 10-11, 12-13, 13-14, 14-15` |
| `H08` | `0-1, 1-2, 1-3, 2-4, 3-5, 4-5, 4-7, 5-8, 6-7, 7-10, 8-9, 8-10, 10-11, 10-12, 11-13, 12-15, 13-14, 14-15, 14-16, 14-16` |
| `H09` | `0-1, 1-2, 1-5, 3-4, 3-7, 4-8, 5-6, 5-9, 6-7, 7-10, 8-10, 8-12, 9-15, 11-12, 12-17, 13-14, 13-14, 14-15, 14-15, 15-16, 15-16` |
| `H10` | `0-1, 0-6, 1-2, 1-5, 1-5, 2-7, 3-9, 4-10, 5-11, 5-11, 6-10, 6-11, 6-14, 7-11, 8-9, 9-10, 9-12, 10-13` |
| `H11` | `0-1, 1-4, 2-3, 2-5, 2-7, 3-6, 4-5, 5-7, 6-10, 7-9, 7-14, 7-14, 8-10, 9-10, 9-15, 10-15, 11-12, 11-16, 12-13, 13-14, 14-17, 16-17` |
| `H12` | `0-1, 1-2, 2-3, 2-8, 3-4, 3-5, 5-6, 5-9, 6-7, 8-10, 9-10, 10-11, 11-12, 12-13, 12-14, 13-15, 14-16, 15-16, 15-17, 16-17` |
| `H13` | `0-1, 1-3, 2-3, 3-5, 3-7, 4-6, 5-8, 6-10, 7-11, 8-9, 8-12, 9-10, 10-13, 11-12, 11-15, 11-16, 13-14, 16-17` |
| `H14` | `0-1, 1-2, 1-5, 2-7, 3-4, 3-10, 4-11, 5-6, 5-15, 7-8, 7-12, 7-16, 8-9, 9-10, 9-12, 9-13, 11-17, 13-14, 14-17, 15-16, 15-18` |
| `H15` | `0-1, 1-2, 1-3, 2-4, 3-5, 4-5, 4-7, 5-8, 6-7, 7-10, 8-9, 8-10, 10-11, 10-12, 11-13, 12-15, 13-14, 14-15, 14-16, 14-16` |
| `H16` | `0-1, 0-2, 0-4, 1-3, 2-5, 3-4, 3-6, 3-6, 5-10, 6-7, 6-12, 6-12, 7-8, 8-9, 10-13, 11-12, 11-13, 12-14, 13-14` |
| `H17` | `0-3, 0-3, 1-5, 1-6, 2-3, 2-6, 3-4, 3-7, 4-8, 5-14, 6-12, 6-14, 7-15, 8-9, 8-9, 8-16, 9-10, 9-13, 10-11, 10-13, 10-13, 11-13, 12-15, 15-16, 15-17, 15-17` |
| `H18` | `0-1, 1-2, 1-5, 2-3, 3-4, 3-5, 3-7, 5-6, 5-9, 7-8, 7-10, 9-13, 10-11, 10-14, 12-13, 13-14` |
| `H19` | `0-2, 1-3, 2-3, 3-9, 4-5, 4-8, 5-9, 5-12, 6-7, 6-11, 7-13, 8-14, 9-10, 9-12, 9-15, 10-11, 11-16, 12-14, 13-16, 15-17, 15-18, 18-19` |
| `H20` | `0-1, 0-3, 0-5, 1-2, 2-3, 2-4, 4-9, 5-6, 6-7, 6-7, 6-10, 7-8, 7-8, 9-11, 10-12, 11-14, 12-13, 12-15, 13-14, 14-15` |
| `H21` | `0-2, 1-4, 2-3, 3-4, 3-5, 5-6, 5-8, 6-7, 7-8, 7-9, 9-10, 10-11, 10-11, 10-12, 10-15, 12-13, 12-14, 15-16, 15-17` |
| `H22` | `0-1, 0-1, 1-2, 2-3, 3-4, 3-9, 4-5, 5-6, 5-8, 6-7, 6-10, 7-11, 8-13, 9-12, 9-14, 10-11, 10-13, 12-13, 14-15, 15-16, 15-16` |
| `H23` | `0-1, 1-2, 2-4, 3-5, 3-6, 4-7, 4-8, 5-9, 5-11, 6-12, 7-14, 8-9, 8-10, 8-14, 10-11, 11-15, 12-15, 13-14, 13-17, 16-17` |
| `H24` | `0-1, 0-1, 1-6, 2-7, 2-7, 3-8, 3-8, 4-5, 4-5, 4-9, 6-7, 6-10, 6-13, 7-8, 8-9, 9-11, 9-16, 10-11, 10-14, 10-14, 11-15, 11-15, 12-13, 12-13, 16-17, 16-17` |
| `H25` | `0-1, 0-1, 1-5, 1-5, 2-3, 2-3, 2-6, 4-5, 4-7, 6-7, 7-8, 7-10, 7-11, 9-10, 9-13, 9-13, 11-14, 12-13, 12-13, 14-15, 14-15` |
| `H26` | `0-1, 0-8, 1-2, 1-5, 2-3, 2-6, 3-4, 3-7, 5-9, 6-10, 7-11, 8-12, 9-14, 10-15, 11-16, 12-14, 13-16, 14-15, 15-16` |
| `H27` | `0-1, 1-2, 1-3, 3-5, 4-5, 4-7, 5-6, 6-8, 7-9, 7-10, 7-13, 8-9, 8-10, 8-14, 9-10, 10-11, 11-12` |
| `H28` | `0-1, 1-2, 1-3, 1-6, 2-4, 2-7, 3-5, 4-8, 5-10, 6-11, 7-12, 8-9, 8-13, 10-11, 11-12, 11-14, 12-13` |
| `H29` | `0-1, 0-5, 1-2, 2-3, 2-10, 3-6, 4-5, 5-9, 5-12, 6-7, 6-11, 7-8, 10-11, 10-13, 12-13` |

#### Enemy Hull System Level Caps (59 Blueprints, `reference_archive`)

Room rectangle mix: `1x2` (189), `2x1` (188), `2x2` (128). Spans (ref `35px`): X `3–12`, Y `3–10`; reactor `6–44`; airlocks `0–2`.

| System | Min Start | Max Cap |
| --- | ---: | ---: |
| `ART` (`artillery`) | 1 | 4 |
| `CLK` (`cloaking`) | 1 | 3 |
| `CLN` (`clone_bay`) | 1 | 3 |
| `DOR` (`doors`) | 1 | 3 |
| `DRN` (`drones`) | 1 | 8 |
| `ENG` (`engines`) | 1 | 8 |
| `HCK` (`hacking`) | 1 | 3 |
| `MED` (`medbay`) | 1 | 3 |
| `MND` (`mind_control`) | 1 | 2 |
| `O2` (`oxygen`) | 1 | 3 |
| `PLT` (`piloting`) | 1 | 3 |
| `SNS` (`sensors`) | 2 | 2 |
| `SHD` (`shields`) | 2 | 10 |
| `TLP` (`teleporter`) | 1 | 3 |
| `WPN` (`weapons`) | 0 | 10 |

### 5. Original Alien Species (`SPECIES_SPECS`) & Archive Crew Pricing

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

#### Crew Store Pricing Table (10 Archive Archetypes, `reference_archive`)

Playable cost range: `45–60` scrap (archive entries #1–#10 sorted anonymously).

| Index | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cost | 45 | 45 | 50 | 50 | 50 | 50 | 55 | 55 | 60 | 60 |
| Rarity | 0 | 1 | 0 | 0 | 0 | 2 | 2 | 3 | 0 | 5 |

### 6. Sector 1–8 Economy, Crew XP, Hazards, Sectors & Blue Options

- **Consumables (`reference_archive`):** Fuel `3` (rarity `1`), Ordnance `6` (rarity `3`), Drone Parts `8` (rarity `3`) scrap; store sell ratio `50%` (`engine_constant_spec`).
- **Hull repair / HP (`engine_constant_spec`, Sectors 1–8):** `[2, 2, 3, 3, 3, 4, 4, 4]` scrap.
- **Base scrap midpoints (`engine_constant_spec`, Sectors 1–8):**
  - Low: `[12, 15, 18, 22, 27, 32, 38, 45]`
  - Medium: `[18, 22, 27, 33, 40, 48, 56, 65]`
  - High: `[24, 30, 38, 46, 55, 65, 76, 88]`
  - Difficulty multipliers: Recruit `1.25x` (start `30`), Standard `1.00x` (start `10`), Veteran `0.85x` (start `10`).
- **Crew XP thresholds (`engine_constant_spec`, Tier 1 / Tier 2):** Piloting `15/30`, Engines `15/30`, Shields `55/110`, Weapons `65/130`, Repair `18/36`, Combat `8/16` (Terran `0.9x`).
- **Hazards (`reference_archive` refs / `engine_constant_spec` timings):** Nebula (`42` refs, blinds sensors, slows fleet pursuit `0.5x`), Anti-Ship Battery (`16` refs, `18–26s`, `4s` warn, `3` dmg, SP `5`, `100%` breach, dodgeable), Asteroids (`15` refs, `2.2–4.8s`, `1` dmg, shield/dodgeable), Ion Storm (`8` refs, halves reactor rounded down; Battery & Aether unaffected), Solar Flare (`7` refs, `25–38s`, `5s` warn, `1` base dmg + `2` fires per unshielded bubble, mitigated by shields), Pulsar (`4` refs, `14–20s`, `3.5s` warn, `2` shield ion + `1` system ion lock, dodgeable with shields down).

#### Anonymized Sector Archetype Beacon Budgets (21 Archetypes, `reference_archive`)

| Index | Min Sector | Unique | Beacon Budgets (`min..max`) |
| :---: | ---: | :---: | --- |
| `S01` | 1 | N | `distress:1..2, empty:1..2, hostile:6..8, items:1..1, nebula:0..4, neutral:2..4, quest:1..1, store:1..2` |
| `S02` | 8 | Y | `hostile:6..6, neutral:7..10, repair_station:3..3, store:1..1` |
| `S03` | 1 | N | `distress:1..2, empty:1..2, hostile:6..8, items:2..3, nebula:0..8, neutral:2..4, quest:0..2, store:2..3` |
| `S04` | 1 | N | `distress:1..3, empty:1..2, hostile:5..7, items:5..5, neutral:4..6, quest:1..1, store:2..3` |
| `S05` | 3 | Y | `distress:1..3, empty:1..2, hostile:5..7, items:5..5, neutral:5..7, quest:1..1, special:1..1, store:2..3` |
| `S06` | 1 | N | `distress:1..2, empty:1..2, hostile:7..9, items:1..2, nebula:0..5, neutral:5..6, quest:0..1, store:1..2` |
| `S07` | 5 | Y | `distress:1..2, empty:1..2, hostile:7..9, items:1..2, nebula:0..5, neutral:5..6, quest:0..2, special:1..1, store:1..2` |
| `S08` | 1 | N | `distress:1..2, empty:1..2, hostile:7..9, items:1..2, nebula:0..5, neutral:5..6, quest:0..2, store:1..2` |
| `S09` | 1 | N | `distress:1..3, empty:2..3, hostile:7..9, items:1..2, neutral:6..7, store:1..2` |
| `S10` | 3 | Y | `distress:1..3, empty:2..3, hostile:7..9, items:1..2, neutral:6..7, special:1..1, store:1..2` |
| `S11` | 1 | N | `distress:1..3, hostile:5..6, items:1..3, nebula:4..4, neutral:7..8, store:1..2` |
| `S12` | 4 | Y | `distress:3..4, empty:0..2, hostile:6..9, ion_storm:1..3, items:0..2, nebula:3..5, neutral:4..7, store:2..3` |
| `S13` | 4 | N | `distress:3..4, empty:0..2, hostile:6..9, ion_storm:1..3, items:0..2, nebula:2..4, neutral:4..7, store:2..3` |
| `S14` | 1 | N | `store:2..4` |
| `S15` | 1 | N | `store:2..4` |
| `S16` | 2 | N | `distress:1..2, empty:1..2, hostile:7..10, items:1..2, nebula:2..6, neutral:5..6, quest:0..1, special:1..1, store:2..2` |
| `S17` | 3 | Y | `distress:1..2, empty:1..2, hostile:7..10, items:1..2, nebula:2..6, neutral:5..6, quest:1..2, special:1..1, store:2..2` |
| `S18` | 2 | N | `distress:1..2, empty:2..3, hostile:7..10, items:1..2, neutral:7..8, quest:0..1, store:2..2` |
| `S19` | 5 | Y | `distress:1..2, empty:2..3, hostile:7..10, items:1..2, neutral:7..8, quest:0..1, special:2..2, store:2..2` |
| `S20` | 1 | Y | `empty:2..2, hostile:7..12, items:2..2, neutral:12..12, store:2..3` |
| `S21` | 2 | N | `distress:1..2, empty:1..2, hostile:7..10, items:2..4, neutral:5..6, quest:0..1, store:2..2` |

#### Blue-Option Trigger Breakdown (211 Total Choices, `reference_archive`)

| Category | Choices | Unique Keys |
| --- | ---: | ---: |
| `crew_species` | 50 | 8 |
| `system_installed` | 40 | 6 |
| `system_min_lvl_2` | 39 | 10 |
| `system_min_lvl_3` | 22 | 7 |
| `augment_installed` | 20 | 9 |
| `drone_specific` | 11 | 4 |
| `equipment_tag_list` | 9 | 7 |
| `weapon_specific` | 8 | 5 |
| `system_min_lvl_6` | 6 | 2 |
| `system_min_lvl_4` | 3 | 1 |
| `system_min_lvl_5` | 2 | 1 |
| `system_min_lvl_7` | 1 | 1 |

By exact `system>=level`: `cloaking>=1` (8), `cloaking>=2` (2), `cloaking>=3` (1), `clone_bay>=1` (2), `clone_bay>=2` (3), `doors>=2` (2), `engines>=3` (1), `engines>=4` (3), `engines>=5` (2), `engines>=6` (2), `engines>=7` (1), `hacking>=1` (14), `hacking>=2` (2), `hacking>=3` (3), `medbay>=2` (9), `medbay>=3` (4), `mind_control>=1` (6), `mind_control>=2` (1), `mind_control>=3` (1), `oxygen>=2` (1), `piloting>=2` (7), `piloting>=3` (1), `sensors>=1` (1), `sensors>=2` (10), `sensors>=3` (11), `teleporter>=1` (9), `teleporter>=2` (2), `weapons>=6` (4).

Top-20 auto-reward tier/kind counts (`reference_archive`): `med:standard` (131), `high:standard` (85), `low:standard` (60), `low:scrap_only` (40), `med:scrap_only` (27), `high:scrap_only` (21), `med:stuff` (19), `low:weapon` (17), `random:stuff` (16), `med:fuel` (15), `high:fuel` (13), `med:weapon` (11), `random:standard` (10), `low:stuff` (9), `high:weapon` (8), `low:drone` (7), `high:stuff` (7), `med:fuel_only` (7), `med:drone` (6), `med:missiles` (4).

### 7. Sovereign Dreadnought — 3-Phase Flagship (`reference_archive` + `engine_constant_spec`)

| Phase | Hull | Shields (Rec/Std runtime) | Engines | Active Artillery Bays | Signature Systems / Power Surge |
| :---: | ---: | :---: | ---: | --- | --- |
| I | 20 | `6 / 8` | 2 | Tri-Ion (28s), Tri-Pulse (20s), Salvo Torpedo (23s), Lance Beam (26s) | Cloak L2, Hacking L3, Doors L3, Medbay L3 |
| II | 22 | `6 / 8` | 3 | Tri-Pulse, Salvo Torpedo, Lance Beam | Drone Control L8 (4 drones) + Drone Overload Surge (`20–30s`, `4s` warn, `8s` burst; `4 / 6 / 6` drones for Rec/Std/Vet) |
| III | 20 | `6 / 8` | 6 | Tri-Pulse, Salvo Torpedo | `12`-HP Aegis Overshield, Teleporter L2, Mind Control L3 + alternating `7`-shot Laser Barrage / Overshield Rebuild (`20–30s`, `4s` warn) |

- **Crew & AI auto-repair fallback (`engine_constant_spec`):** `11` total starting crew (`1` per weapon bay + `7` core deck crew). Eliminating all `11` crew triggers emergency ship AI (`0.45x` passive self-repair on damaged unbreached rooms + `50%` autopilot dodge floor).

#### Sovereign Dreadnought Blueprint Matrix by Tier (`reference_archive`)

> Note: In the v1.6.14 archive XML blueprints, `recruit_ae` and `standard_ae` serialize identical `SHD:8` (`4` bubbles) headers while Recruit runtime scales shields down to `6` bars (`3` bubbles, reflected in `FLAGSHIP_SPEC.phases[*].shieldsRecruit = 6`). `veteran_ae` connects the inner `laser` (room 9) and `missile` (room 10) bays to the main deck (`+2` rooms, `+4` tiles, isolated pods `2 -> 1 -> 0`).

| Tier | Phase | Hull | Reactor | Rooms | Tiles | Int / Airlock | Isolated Bays | Systems | Active Drones |
| --- | :---: | ---: | ---: | ---: | ---: | :---: | :---: | --- | --- |
| `recruit_ae` | 1 | 20 | 42 | 19 | 50 | `15 / 0` | 4 | `PLT:3 SHD:8 DOR:3 CLK:2 MED:3 ENG:2 O2:2 HCK:3` | — |
| `recruit_ae` | 2 | 22 | 44 | 15 | 40 | `12 / 1` | 3 | `PLT:3 SHD:8 MED:3 ENG:3 O2:2 DRN:8` | defense T1(2p), combat T1(2p), combat T1(2p), boarder T1(2p) |
| `recruit_ae` | 3 | 20 | 32 | 11 | 30 | `9 / 2` | 2 | `PLT:3 SHD:8 TLP:2 MED:3 ENG:6 O2:2 MND:3` | — |
| `standard_ae` | 1 | 20 | 42 | 19 | 50 | `15 / 0` | 4 | `PLT:3 SHD:8 DOR:3 CLK:2 MED:3 ENG:2 O2:2 HCK:3` | — |
| `standard_ae` | 2 | 22 | 44 | 15 | 40 | `12 / 1` | 3 | `PLT:3 SHD:8 MED:3 ENG:3 O2:2 DRN:8` | defense T1(2p), combat T1(2p), combat T1(2p), boarder T1(2p) |
| `standard_ae` | 3 | 20 | 32 | 11 | 30 | `9 / 2` | 2 | `PLT:3 SHD:8 TLP:2 MED:3 ENG:6 O2:2 MND:3` | — |
| `veteran_ae` | 1 | 20 | 42 | 21 | 54 | `19 / 0` | 2 | `PLT:3 SHD:8 DOR:3 CLK:2 MED:3 ENG:2 O2:2 HCK:3` | — |
| `veteran_ae` | 2 | 22 | 44 | 17 | 44 | `16 / 1` | 1 | `PLT:3 SHD:8 MED:3 ENG:3 O2:2 DRN:8` | defense T1(2p), combat T1(2p), combat T1(2p), boarder T1(2p) |
| `veteran_ae` | 3 | 20 | 32 | 13 | 34 | `13 / 2` | 0 | `PLT:3 SHD:8 TLP:2 MED:3 ENG:6 O2:2 MND:3` | — |

Artillery bay stats (`reference_archive`, rooms `9 / 10 / 14 / 18`):

| Room | Family | Pwr | CD (s) | Shots | Hull / Ion / SP | Fire / Breach (%) | Ref Beam Len (35px) | Isolated (Std / Vet) |
| ---: | --- | ---: | ---: | ---: | :---: | :---: | ---: | :---: |
| 9 | laser | 4 | 20 | 3 | `1 / 0 / 0` | `10% / 10%` | — | Yes / No |
| 10 | missile | 4 | 23 | 3 | `1 / 0 / 5` | `30% / 20%` | — | Yes / No |
| 14 | beam | 3 | 26 | 0 | `2 / 0 / 0` | `0% / 0%` | 100 | Yes / Yes |
| 18 | ion | 3 | 28 | 3 | `0 / 1 / 0` | `0% / 0%` | — | Yes / Yes |

---

## Frozen `spriteSlots.ts` Dimensions Snapshot

| Category | Representative Slot IDs | Native Frame (px) | Scale |
| --- | --- | --- | :---: |
| Player hulls (×7) | `hull_player_vanguard_a`, `bastion_a`, `fang_a`, `wraith_a`, `carrier_a`, `cutter_a`, `psion_a` | `288x192`, `240x208`, `264x208`, `288x184`, `240x208`, `280x184`, `276x192` | `1x` |
| Enemy hulls (×4) | `hull_enemy_auto_drone`, `scout`, `fighter`, `cruiser` | `144x120`, `160x136`, `184x156`, `216x192` | `1x` |
| Flagship hulls (×3) | `hull_boss_phase_1`, `phase_2`, `phase_3` (spine-aligned) | `184x220`, `184x220`, `184x220` | `1x` |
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
