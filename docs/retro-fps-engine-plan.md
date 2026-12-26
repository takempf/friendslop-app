# Friendslop retro FPS engine plan

**First playable milestone** — Two friends join the same room, score a basket, run a firing-range trial, chat, change a setting and resume. Each player can complete the route with keyboard and mouse, a controller or two thumbs after any platform-required startup gesture. A room supports 2–8 friends, primarily playing cooperatively.

**Refit status** — The code paths below are implemented. The remaining acceptance work needs physical devices, real WebRTC links or measurements from those sessions. Use the [play guide](first-person-games.md) for controls, the room contract and module registration.

| Pass     | Delivered and checked in the CLI                                                                               | Still to verify                                      |
| -------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| 1A, 1B.1 | One canvas, TK menus, ordered input, cancellation, fixed-step player commands                                  | Real Firefox and mobile GPU recovery                 |
| 1B.2     | Range lifecycle, mines, releases and scoring on Rapier ticks                                                   | Aim and motion feel in the actual levels             |
| 1B.3     | One 20 Hz publisher, reliable checkpoints, time-based remote motion                                            | Actual WebRTC packet age and backpressure            |
| 1C, 1D   | Two-contact touch, controller navigation and chat, remapping and live prompts                                  | Complete physical route on each input family         |
| 2        | Miniplex systems for basketball and guns with isolated headless worlds                                         | Extended play sessions with real disconnects         |
| 3        | Versioned P2P state, scoped updates and seeded rooms of 2, 4 and 8 peers                                       | Real cross-network joins, voice, relay need and cost |
| 4        | Five graphics presets, dynamic resolution, low-rate diagnostics, delayed graph loading and the Summit facility | Device budgets, thermal runs and visual review       |

## Later completion checklist

Record build, hardware, OS, browser, input device, preset, voice state, room size and results for each run. The workspace permits terminal tests only. The checks below require manual sessions or infrastructure outside the CLI fixture.

- [ ] **Two-player route.** On keyboard and mouse, a standard pad, DualSense and a phone, join after any required user gesture, score a basket, clear a timed lane, chat, change a setting and resume. Compare the observer's results. Test denied microphone permission, pointer lock, focus loss, rotation, app backgrounding, reconnect and cancelling a two-thumb throw. Check reach, handedness, safe areas, drift, gyro and readable prompts.
- [ ] **Summit visuals.** Check the atrium, court and range on a phone and desktop through a full 16-minute cycle, with shadows and clouds both on and off. Check frame times and sign readability. Look for low-contrast markings, shimmering glass and seams in floor reflections. Shoot a suspended target and join from a second device while the target is broken. Check that it reappears on both devices.
- [ ] **Graphics recovery.** In Firefox and on mobile, repeat Play, settings and chat with the graph both off and on. Identify the lost canvas, if any. Check real GPU restoration, post-processing, cloud targets, latest room state, explicit Play and failed-restore reload. Record renderer-info and depth-filter warnings separately.
- [ ] **Performance.** Select named desktop and phone models. Record cold and warm startup, then replay the same camera route for ten minutes per preset. Capture median, p95 and p99 frames, simulation cost, memory trend, draw calls, input delay, packet age and visible corrections. Compare 16.7 ms and 33.3 ms frame budgets. Profile repeated scenery, shadows, clouds, post-processing and audio before tuning batching or the dynamic resolution thresholds.
- [ ] **Real rooms.** Run 2, 4 and 8 peers across networks. Measure join failures separately from RTT, jitter, loss, queue age, forwarded awareness bytes and voice bandwidth. Drop a host with a spinning ball, repeat with a held gun, then rejoin. Compare an unordered motion channel only if these measurements show stale queues or upload pressure. Keep the current WebRTC path available. Decide on TURN after measuring failures and agreeing on provisioning and cost.

## CLI evidence and limits

- [Equipment replay](../src/gameplay/equipmentReplay.test.tsx) uses a real Rapier body. It scripts the crossing after release to isolate scoring from trajectory tuning. Two crossings yield one replicated three-pointer. A controller poll one microsecond after the boundary releases on tick 33. Timestamped keyboard and touch input release on tick 32. The same 30 charge ticks give 6.6 m/s.
- [Weapon replay](../src/games/firingRange/weapons/weaponReplay.test.tsx) places the shooter in the bay and starts a trial with a controlled time remaining. Mouse, two-dimensional touch input and controller trigger traces each cleared the Stationary challenge with ten bullseyes. The [touch tests](../src/engine/input/deviceRoute.test.ts) separately cover simultaneous movement and aim, cancellation and neutral rearming. The [canvas](../src/app/canvasLifecycle.test.tsx), [menu](../src/ui/menu/GameMenu.test.tsx) and [chat](../src/ui/chat/ChatOverlay.test.tsx) fixtures exercise the UI without a GPU. These are separate fixtures. A continuous walkthrough of the rendered level remains on the device checklist.
- [Range target tests](../src/games/firingRange/targets/Targets.test.tsx) cover shared target damage, ceramic fragments and their cleanup.
- [Room simulation](../src/engine/networking/rooms.test.ts) merges real Yjs documents and runs the same headless scoring system. Its clean links converge in the same simulated instant. The seeded adverse run uses 50 ± 20 ms each way, 2% motion loss, delayed duplicates, out-of-order delivery, a partition, reconnection and a late join for larger rooms. It sends a synthetic moving ball at 20 Hz. The JSON payload alone averages 2.18 kB/s before fan-out, awareness headers, voice and retransmission. Reproduce with `VITE_ROOM_REPORT=1 npx vitest run src/engine/networking/rooms.test.ts --disableConsoleIntercept`.

| Peers | Agreement after final reconnect or join | Peak in-flight packets across the fixture | Largest accepted motion step including joins |
| ----- | --------------------------------------- | ----------------------------------------- | -------------------------------------------- |
| 2     | 50 ms                                   | 6                                         | 1.2 m                                        |
| 4     | 60 ms                                   | 21                                        | 1.4 m                                        |
| 8     | 40 ms                                   | 76                                        | 1.4 m                                        |

These figures describe a single deterministic simulation with reliable document exchange every 100 ms. The largest step includes the first position after missing updates. It does not measure visible interpolation error or the provider's internal queues. [Adapter tests](../src/engine/networking/YjsWebRtcAdapter.test.ts) use a stand-in awareness provider to check a 16-cue cap, expiration, duplicate suppression and late join behavior.

**Build baseline.** The Pages build has approximately 74 kB of gzipped JavaScript for the entry and its preloads, 1.41 MB more when joining and 80 kB loaded separately for the optional performance graph. These are per-file gzip sums excluding CSS, fonts and images. Three.js and the Fiber/Rapier bundle still exceed Vite's 500 kB chunk threshold. Use the `friendslop-lobby`, `friendslop-join`, `friendslop-scene` and `friendslop-play` performance marks on a physical device. The Play mark records intent. Measure the first controllable frame separately.

**Rollback.** Graphics presets and the performance displays can be changed independently in Settings. A protocol rollback requires redeploying the previous complete client, including its lockfile and room suffix, for every participant. Let players finish first. The v7 room suffix separates this layout from the earlier builds. There is no durable cross-version score migration.

## Keep the game playable through every pass

### Session and renderer lifetime

Keep one game session, one gameplay canvas and one physics world alive as the player opens settings, chats, switches devices and resumes. The menu controls local input. Other players and the shared simulation continue. Keep Strict Mode enabled.

- **Startup.** The lobby owns the user gesture for audio and the lazy module load. The scene owns async physics and asset loading. Only a ready scene can enter play. Denied microphone access must still allow joining. Give failed loads an actionable TK retry or reload screen.
- **Regression coverage.** Extend the existing lifecycle test to cover repeated Play → menu → Play cycles, chat, a second delayed asset and diagnostics on/off. Advance past Fiber's delayed cleanup. Expect the same gameplay canvas, no forced context loss and no duplicate session listeners. A real exit releases the renderer once.
- **If context loss recurs.** Identify the canvas first. The optional performance graph owns a second canvas. Record canvas identity, session phase, mount and cleanup times, and context loss and restoration events locally. Compare with the graph disabled. Keep Firefox's renderer-info and depth-filtering warnings visible and investigate them separately.
- **Genuine context loss.** Include this recovery case with the interruption work in 1C. Interrupt local input, cancel any charge and keep the room connected while rendering is unavailable. After restoration, rebuild invalid render targets, reconcile the latest room state and offer explicit resume. If restoration fails, show a reload action. Simulate the state transitions in CLI tests and keep actual GPU recovery as a separate device check.

### Interface and input ownership

Use TK controls, document-scoped Bureau tokens and the existing responsive layouts. Keep high-frequency meters, reticles and aim previews outside React's render loop. A game module supplies actions, prompts and HUD data. The shared interface chooses how to present them.

| Context                   | Who receives input                        | Example check                                                                                                                        |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Lobby or loading          | Join, retry and settings controls         | Repeated activation starts one session. Play stays disabled while the initial scene is pending.                                      |
| Playing                   | Device adapters feed the action router    | E activates a targeted range terminal while the weapon stays in hand. One trigger press produces the action for the held item.       |
| Menu, picker or rebinding | The focused TK control or binding capture | Escape dismisses an open picker without resuming. Space activates a switch once. Confirming Play requests pointer lock at most once. |
| Chat                      | Text entry and composition                | Enter submits once. Escape respects composition. Typing never fires a weapon.                                                        |
| Interrupted               | The router clears pending gameplay input  | Blur, lost capture or a disconnect during a charge produces no throw. A held trigger must return to neutral before reuse.            |

## Milestone 1 — Make all existing games feel right

### 1B.1 Carry input across physics steps

**Live for movement and equipment.** [InputTimeline](../src/gameplay/player/InputTimeline.ts) receives copied samples through [InputManager.observe](../src/engine/input/InputManager.ts). One local player owns the timeline for the session, including during menu and chat. The display attaches the selected target or release direction to an input edge. Gameplay processes that edge once on its assigned tick.

- The first sample and its render delta establish the physics clock's origin in milliseconds on the input clock. [PlayerController](../src/gameplay/player/PlayerController.tsx) calls `consume()` once per Rapier before-step callback. Movement and equipment receive that same command. The first deadline at 60 Hz is 16.667 ms after the origin. Equal timestamps keep capture order. A poll reveals only the state observed at that instant.
- Buttons and movement axes persist. [InputFrame](../src/engine/input/actions.ts) supplies angular deltas that apply once. Explicit angular rates in radians per second integrate over their active portion of the step. The menu stays on the local UI path.
- Handle `cancelled` before any new actions in the same command. A reset or overflow of the 256 pending observations clears holds, rates and unconsumed input without synthesizing releases. For a frame longer than Rapier's 500 ms cap, discard stale input and shift deadlines by the skipped duration. [Unit tests](../src/gameplay/player/InputTimeline.test.ts) cover these cases.

**First fixture.** Press E at 2 ms and release it at 7 ms. Directly reading the frame buffer in each physics step lost both edges with renders at 4, 9 and 35 ms, and doubled both with only a 35 ms render. The [Rapier replay](../src/gameplay/player/inputReplay.test.tsx) now delivers press then release on tick 1 and neither on tick 2 in both schedules. Opening the menu at 10 ms clears both steps.

**Recorded route.** All 66 commands matched across 30, 60, 120, 144 and 240 FPS on fresh sessions with and without two stalls. The largest gap from an observed button time to its assigned tick deadline was 14.667 ms. Actual display latency also depends on when the frame runs. The trace preserves observation times, so it cannot recover taps between controller polls.

| Tick      | Expected command                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------- |
| 1–30      | Move forward at full input.                                                                       |
| 3 and 4   | Press and release jump on tick 3, then deliver two complete interactions on tick 4.               |
| 7–36      | Hold the first charge. Apply the first aim adjustment on tick 13.                                 |
| 37        | Include the final adjustment and release. Total yaw and pitch deltas are +0.12 and −0.04 radians. |
| 41 and 44 | Interact again, then begin the second charge.                                                     |
| 61        | Cancel the queued release. No second throw command reaches gameplay.                              |

**60 FPS tuning reference.** The [player fixture](../src/gameplay/physicsPresentation.test.tsx) measures a 2.5 m walk in 0.5 s and a basketball launch at 6.6 m/s after a 0.5 s charge. Just before the first dynamic step, the ball's eye-relative position is approximately `[0.000789, -0.153793, -0.789700]` m and its XYZW quaternion is `[0.987688, 0, 0, -0.156434]`.

### 1B.2 Move gameplay onto the simulation clock

Use Rapier's existing accumulator and before/after-step hooks. Make the order explicit in [frameOrder](../src/engine/physics/frameOrder.ts). Migrate movement first, then equipment, then game rules. Keep a single writer for each action during the transition.

| Phase         | Responsibility                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Before a step | Accept validated ownership changes, consume one local command, resolve interactions and possession, advance movement and charge, and apply forces.                                   |
| After a step  | Detect crossings, update scores and lifecycle state, queue effects and capture completed state for publication.                                                                      |
| Display frame | Preview pending look immediately, interpolate remote motion, update held items after Rapier interpolation and draw the HUD. Retire each preview as its input reaches the simulation. |

**Movement implemented.** [PlayerMovement](../src/gameplay/player/playerMovement.ts) resolves walk, sprint, crouch and jump once per step. Movement keys carry event times. Keyboard changes include the last observed stick position. A new stick poll only applies from the time of that poll. Manual aim resolves before the display records its heading. Earlier catch-up steps keep the earlier heading. The eye interpolates completed positions between ticks. Controls → Reduce camera motion disables strafe lean, sprint FOV changes and the Kestrel view impulse while retaining optical zoom. Both direct and postprocessed draws use the [display camera](../src/engine/rendering/displayCamera.ts). The aim ring and health bars use its projection. Input, picking and fixed-step poses keep the player camera.

**Movement evidence.** The [three-second Rapier replay](../src/gameplay/player/playerMovement.test.tsx) compares all 180 positions to a 60 FPS reference at 30, 60, 120, 144 and 240 FPS with and without stalls. The largest recorded difference dropped from 0.663 m to zero in the CLI fixture. The test allows 0.0001 m. The short and full jumps rose about 0.181 m and 0.977 m above the settled floor position. Separate cases cover immediate look, menu cancellation and eye interpolation. The replay tests use timestamped observations and a flat floor. Actual device latency and controller feel still need physical checks.

**Equipment implemented.** [The equipment controller](../src/gameplay/equipment/EquipmentController.tsx) applies ordered interactions, ownership transfers, drops, charge ticks and releases before physics. Aim and held presentation update every display frame. Incoming ownership is resolved before physics and outgoing snapshots follow the held pose update. Publication now uses the single schedule in 1B.3. Existing ball and gun IDs are unchanged. Keep slots 8–15 retired.

**Equipment evidence.** A half-second hold across 200 ms and 300 ms frames previously accumulated 4% charge. It now accumulates 30 ticks, or 20%. The [Rapier replay](../src/gameplay/equipmentReplay.test.tsx) includes two stalls at 30, 60, 120, 144 and 240 FPS. At every rate the ball launches once on tick 32 at 6.6 m/s. The fixture compares speed and quaternion components to five decimal places. A second in-memory Yjs document receives one held checkpoint and one release under the same ownership version. The first release frame previously jumped about 9.5 cm along the shot direction in the 60 FPS fixture. Interpolation now starts at the handoff pose and reaches the midpoint halfway through the first dynamic tick. [Controller tests](../src/gameplay/equipment/EquipmentController.test.tsx) cover short taps, queued targets, aim, cancellation, aliased triggers and catch-up. Live WebRTC and physical devices still need playtesting.

**Weapon timing implemented.** [Held weapons](../src/games/firingRange/weapons/useGunBehavior.ts) use the player's tick for fire intervals, recoil, reloads and melee cooldown. Extra actions on a tick keep their input order and receive zero additional elapsed time. A trigger press keeps the displayed aim ray. Automatic fire uses the latest view available at its tick. The HUD reads the result once per display frame. Existing trial and peer timestamps remain in epoch seconds. The player converts each monotonic command deadline once using the local performance time origin. The same value timestamps the countdown, impacts and effects during catch-up.

**Weapon evidence.** In the [Rapier and Yjs replay](../src/games/firingRange/weapons/weaponReplay.test.tsx), a one-second machine pistol burst originally produced 14 shots at steady 60 FPS and 8–9 with stalls. The same trace now produces 14 shots from tick 2 to tick 61 at 30, 60, 120, 144 and 240 FPS with and without stalls. The reload starts on tick 64 and finishes on tick 151 with all 32 rounds loaded. A second in-memory session receives 14 distinct transient cues with timestamps within 1 ms of their expected ticks. The fixture also checks pistol taps, a 36-tick melee cooldown, a single rifle launch, ammunition after pickup and presses across the countdown boundary. A held trigger no longer accumulates shots during a reload.

**Range and basketball rules implemented.** Expiring the trial on a display frame originally lost a ten-point shot when a stall spanned the last eligible tick. A target in Moving mode crossed a mine's three-metre radius between two display samples. [Range rules](../src/games/firingRange/useRangeRules.ts) now check eligibility before actions. [Projectiles](../src/games/firingRange/ballistics/projectiles.ts) check the completed step. The replay awards tick 59, excludes tick 60 and detonates once at tick 57 across 30, 60, 120, 144 and 240 FPS. It also checks restarts and late spectators. [Basketball](../src/games/basketball/scoring.ts) tests the interpolated downward rim crossing, consumes the original shot identity and clears credit on recovery to the rack.

### 1B.3 Publish completed state once

[EquipmentSync](../src/gameplay/equipment/EquipmentSync.tsx) publishes the latest pose and equipment state at most once per three completed ticks. The two independent 50 ms timers are gone. Overdue slots collapse to a single update. Reliable checkpoints capture ownership, possession and rule changes even between sends. This also fixes a stationary mine that remained armed on a peer after the owner detonated it. Idle presence refreshes once per second.

[Remote players](../src/gameplay/player/remote/RemotePlayers.tsx) used to close 90% of a gap in 11 frames, about 367 ms at 30 FPS and 92 ms at 120 FPS. The new blend uses `1 - 0.8 ** (60 * dtSeconds)`. [Motion tests](../src/engine/networking/motion.test.ts) check translation and rotation after half a second at five frame rates, with tolerances of 0.00000001 m and 0.000001 radians. A short buffer adjusts to jitter and freezes at the newest sample during loss. Player collision targets use the latest received pose independently of the visual blend.

### 1C and 1D — Complete the device experience

[Game](../src/app/Game.tsx) owns menu, gameplay and chat routing. [TouchSource](../src/engine/input/sources/TouchSource.ts) keeps contact roles until release or cancellation. [Preferences](../src/engine/input/preferences.ts) provide the live controls table, conflict checks and HUD hints. [Controller navigation](../src/engine/input/navigation.ts) gives binding capture and open pickers priority. Graphics loss and focus interruptions cancel local input and require explicit resume.

| Device             | Required experience                                                                                                                                                                                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Keyboard and mouse | Relative mouse motion independent of frame rate, configurable sensitivity and inversion, remapping with conflict feedback, predictable pointer-lock loss and return. Eliminate global debug keys that also trigger gameplay.                                                                                                         |
| Controller         | Preserve analog walking, radial dead zones, response curves, optional aim slowdown and DualSense gyro. Prevent duplicate HID and Gamepad input. Support reconnect, hold or toggle preferences, menu navigation, confirm, back and resume.                                                                                            |
| Phone              | Start and resume without pointer lock. Use a floating left movement stick and right drag to look. A thumb can press a contextual action, drag on that same contact to adjust aim, then lift to release. Provide an explicit cancel gesture with visible feedback. Support left-handed layout, safe areas, size and opacity controls. |

Track each touch by pointer ID and retain its role even when it crosses zones. Keep gestures off the menu and chat. Handle lost capture, pointer cancellation, orientation change, blur, controller removal and app backgrounding. Test that an open TK picker consumes Back before the game menu does. After a rebind, verify both the controls table and the in-game prompt change together.

**Exit test.** From the start screen, enter play, score a basket, complete a range trial, use chat, change a setting and resume. Repeat on all input families. On touch, keep moving while charging and aiming with two contacts. Cancel without releasing the ball. Include a second peer observing the same outcomes. Script the commands in CLI tests and list physical checks separately.

## Milestone 2 — Extract an ECS that can run without rendering

**Implemented with Miniplex 2.0.0.** Its typed object entities and live queries work in Node and leave tick ordering and wire identities under application control. The package adds five installed packages including transitive dependencies. [Simulation](../src/engine/simulation/Simulation.ts) provides generation checks, deferred structural changes, ordered module systems and teardown. [The bridge](../src/engine/simulation/SimulationBridge.tsx) samples bodies around each Rapier step. It passes plain data to systems and applies their resulting game data and respawns. The current engine keeps live input, possession and rigid body ownership in the existing player and equipment adapters. The [headless suite](../src/engine/simulation/Simulation.test.ts) covers contention, spin recovery, stale generations, reset, handoff and disposal.

- **Engine** owns the world lifecycle, fixed system order, commands, events, entity identity and the contracts for physics and replication. Run a world in Vitest without React, WebGL, a live network or DOM globals. Inject time, IDs and randomness.
- **Game modules** register components, prefabs, systems, actions, interaction providers, versioned replication schemas and optional presentation. They own tuning, rules, authored levels and scoring. Keep concrete game names out of shared systems.
- **Adapters** map entity handles to Rapier bodies, Three objects, audio sources and network identities. Keep render objects and transport handles out of replicated data. Keep React for composition, menus and subscriptions to changes. Dispose resources on despawn, room change and remount.

Use the 1B replay as a compatibility test. Keep a module's TK settings, HUD and input hints optional so headless tests can run the same rules. Give each module a teardown function and check that registering it twice across two sessions leaves one set of systems and listeners.

The registry has eight basketballs and six guns. Runtime objects have independent lifetimes from the numeric wire IDs. The camera authors held poses. Shot metadata travels with the released ball and contains the grounded point value, shooter, ownership version and score round. Recovery restores free-flight position, rotation, velocity, spin and metadata. A disconnected grip drops at rest. A remote observer cannot award points. The [play guide](first-person-games.md) explains how to register another activity.

## Milestone 3 — Improve P2P delivery for 2–8 friends

Keep player movement local and responsive. The current owner simulates each shared body. Preserve ownership epochs, deterministic peer tie breaks, sequence rejection, reset generations and the discovery grace period. Define how a losing claim cancels local interaction. For a future mode requiring tightly coupled physics, allow one peer to own the whole interaction. Document the cooperative trust model and how partitions reconcile.

| Traffic                                         | Policy                                                                                                                                                                                                                      |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Room membership, shared results and checkpoints | Retain Yjs for room state and infrequent changes. Keep join snapshots, scope subscriptions and bound history. Document what disappears when the last peer leaves.                                                           |
| Ownership, resets and scoring                   | Use versioned, reliably delivered state or idempotent operations with unique IDs. Preserve the original player's credit through handoff. Reject stale rounds, duplicate outcomes and malformed data.                        |
| Motion                                          | Give players and equipment one send schedule. Coalesce changes, suppress sleeping and unchanged state, send periodic recovery snapshots and drop superseded motion under backpressure. Start with self-contained snapshots. |
| Short effects and voice                         | Use expiring, deduplicated cues for sound and visual effects. Keep media on its own path. Voice permission failure must leave gameplay usable.                                                                              |

[SharedWorld](../src/engine/networking/SharedWorld.ts) scopes subscriptions and stores score awards by round and shot identity. A shot effect bypasses the document. The [adapter](../src/engine/networking/YjsWebRtcAdapter.ts) processes changed peers and carries expiring cues on the next presence update. The Summit map uses `:world-v12` so clients with incompatible geometry and equipment stay in separate rooms. The application coalesces pending motion and limits cue history. Provider-level backpressure and forwarding remain measurement tasks.

Measure current awareness traffic including forwarding, per-peer upload, message sizes, queue age and voice cost. Process changed peers only. Compare with a direct, unordered WebRTC motion channel with limited or zero retransmissions if stale queues or bandwidth justify it. Keep reliable control separate. Avoid depending on private provider fields for new transport work. Preserve the working path as a fallback during rollout. Isolate incompatible clients with a new protocol version.

[PeerClock](../src/engine/networking/motion.ts) uses echoed send and receive times to estimate offsets, preferring short round trips. The first sample uses an arrival estimate until a round trip completes. Owner-local ticks decide scores. Spectators convert trial timestamps to local time. Teleports discard old visual samples and equipment handoffs begin on a physics step.

A [Cloudflare Worker](../signaling/index.ts) provides signaling. The current [WebRTC adapter](../src/engine/networking/YjsWebRtcAdapter.ts) has no TURN configuration. Track actual cross-network join failures separately from packet quality once connected. Decide on relay provisioning and cost using those results.

**Exit test.** Use a seeded in-memory transport with 2, 4 and 8 peers. Exercise clean links, 100 ms round-trip latency with ±20 ms jitter and 2% motion loss, duplication, reordering, a brief partition, reconnection and a late join. Require eventual agreement after recovery, one credited score, no revived old rounds and bounded queues. Measure time to convergence and worst correction. Test real cross-network connectivity separately, including a relay path if provisioned.

## Milestone 4 — Profile, scale visual quality and prove reuse

**Implemented.** Graphics offers Battery, Performance, Balanced, High and Ultra presets, dynamic or manual resolution, separate image and CRT controls, and independent quality settings for clouds, effects, reflections and shadows. [Diagnostics](../src/app/Diagnostics.tsx) samples a bounded window and updates a TK panel once per second. Spatial audio tests use Rapier's collision query instead of traversing all rendered triangles. The [Summit layout](../src/world/summit/layout.ts) supplies the player spawn, room geometry and fixed colliders. The renderer batches static meshes by room and finish. The [day/night cycle](../src/world/environment/sky/Daylight.ts) updates sky, lighting, clouds and fog together. The [level tests](../src/world/summit/level.test.ts) check capsule routes, window and roof collisions, the shooting lane, equipment supports, terrain and the solar cycle. They also check the open lanes, ceiling light coverage and sightlines to moving targets throughout each timed run.

**Summit landscape.** The [terrain](../src/world/environment/terrain/terrain.ts) concentrates vertices near the windows and along the skyline. Across the lake, a wooded ridge about a kilometre away gives way to two higher ranges. The game camera draws out to 2.6 km, beyond the outermost ridge at 1.8 km. [Distance fog](../src/world/environment/terrain/terrainFinish.ts) stays active throughout the day and night, with a denser layer over the lake even when clouds are disabled. The [pine forest](../src/world/environment/terrain/pines.ts) instances four crown profiles at two detail levels based on distance from the facility windows. Tapered trunks and curved boughs carry shaded needle sprays up close. Each distant tree uses a four-triangle silhouette generated from the same [branch patterns](../src/world/environment/terrain/pineAtlas.ts). The [cloud shader](../src/world/environment/sky/cloudField.ts) samples a 512 KiB repeating volume for shape and erosion, traces light through the low cloud bank and adds two thin upper layers. Technical references include [SpeedTree foliage](https://docs.unity.com/en-us/speedtree-modeler/10/leaf-generator-properties) and [Guerrilla's Nubis](https://www.guerrilla-games.com/read/nubis-evolved). All landscape meshes and textures are generated locally.

**Summit art direction.** The atrium, court and range share [entrance frames and modular lighting](../src/world/summit/fixtures/fixtures.ts). The vermilion gate opens at the midpoint of the [full court](../src/world/summit/fixtures/court.ts) sideline. Maple flooring extends four metres beyond the 94 × 50 ft playing area. Four banks of square lights span the high concrete ceiling between two fluted end walls and glazed sidelines. [Rectangular area lights](../src/world/summit/lighting/panelLights.ts) match the diffuser faces. Six lights cover the nearest banks across the facility, fading out before reassignment. All banks retain their baked spill. The markings, hoops and scoring share [basketball dimensions](../src/constants/basketball.ts). Opposite the court, the cobalt gate leads to a [120 × 28 m concrete range](../src/world/summit/fixtures/range.ts) with a single 114 m rectangular light centered along the 12 m ceiling. The diffuser shader draws the panel seams across one face. The [target layout](../src/constants/range.ts) defines the waves, distances and shared radius for the circular scoring faces and shot tests. The [materials](../src/world/summit/materials/materials.ts) use world-space texture scales, baked contact shading and [vertex lighting](../src/world/summit/lighting/lighting.ts) for diffuse colour spill. [Floor reflections](../src/world/summit/materials/floors.ts) project a small atlas of the ceiling and four walls. Moving bodies and the live sky are outside the atlas.

Track startup separately. The current Pages build loads about 74 kB of gzipped JavaScript before Join, excluding CSS, fonts and images. Record the initial script and preload sizes from the production build along with the deferred payload. Measure cold and warm time to lobby, Join to scene readiness and Play to first controllable frame separately. If Join feels slow, compare prefetching on intent against the current deferred loading policy.

Provisional targets are 60 FPS on the reference desktop and phone with a stable 30 FPS phone fallback. Choose named devices before claiming success. Budget 16.7 ms and 33.3 ms per frame respectively. Check a sustained ten-minute run for thermal slowdown. Keep simulation, input sensitivity, collision and scores identical across presets.

Profile repeated gym and range meshes, shadow passes, cloud rendering, CRT and dither passes, full-scene audio occlusion queries and per-frame allocations. Prioritize the measured limit. Try instancing repeated scenery, spatially limiting queries and scaling shadows, clouds and internal resolution independently. Keep silhouettes, palette, reticle alignment and readable native-resolution UI intact. Prevent quality oscillation.

Keep a lightweight diagnostics view available through TK. Compare measurements with the optional WebGL performance graph on and off. A low-cost view can sample the existing renderer's counters and frame timings at a low rate. Show unsupported GPU timings as unavailable. Only replace the existing graph if the measurements warrant it.

**Exit test.** Walk from the atrium to the court and range on each preset. Repeat at noon, dusk and night. Check the court markings and scoreboard, glare on the glazing, visibility of the firing targets and the view down the mountainside. Verify that changing graphics settings preserves the player pose, current equipment and score.

## Verification and handoff

Follow [AGENTS.md](../AGENTS.md) and use CLI tests only. Run the focused tests for the changed path, then run the same validation and Pages build as CI.

```sh
npm run validate
npm run build -- --base=/friendslop-app/
```

For timing work, replay the same trace across the frame rates in 1B.1. For session changes, include the [lobby](../src/app/App.test.tsx), [canvas lifecycle](../src/app/canvasLifecycle.test.tsx), menu and chat tests. For network changes, preserve the current room protocol until incompatible peers can be isolated.

Report the changed behavior, regression test, before and after measurements, conditions, remaining risks and rollback path. Keep CLI results distinct from physical-device evidence. Actual Firefox rendering, phone thermals, controller feel and cross-network voice remain open until observed on devices.

## Reusable implementation prompt

> Read `AGENTS.md`, `docs/first-person-games.md`, this roadmap and the tests for the selected pass. Preserve the Summit atrium, court, range, one equipment slot, spatial voice, chat, scoring and P2P ownership. Keep TypeScript, React, TK, React Three Fiber, Three.js, Rapier and the working WebRTC path during migration. Trace one action from input through presentation and replication. Capture the failure or baseline before editing. Implement only the selected pass, keep the game playable and report its acceptance checks. Leave unrelated changes intact.

### Next verification prompt

> Read the later completion checklist and the play guide. Collect manual device evidence for the two-player route and cross-network checks. Record measurements for each build and device, reproduce any mismatch in a CLI test and update the checklist. Keep the shared session alive and preserve room version isolation.
