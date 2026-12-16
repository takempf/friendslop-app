# Friendslop engine plan and implementation prompt

**First milestone — play every existing activity comfortably with a mouse and keyboard, a controller or two thumbs.** Keep 2–8 friends together in the same P2P world. Use the journey from the gym to Pine Six and the range to decide which systems belong in a reusable retro first-person engine.

## Recommendations in priority order

1. **Fix timing before moving code.** Capture short taps, keep the camera responsive between physics steps and move gameplay decisions onto the fixed simulation clock. These changes benefit all three games immediately.
2. **Design the phone interaction first.** A player needs to move with one thumb while the other aims, starts charging, tilts a disc and releases it. Solve that sequence before finalizing the action API. Use the same actions for keyboard, controller, touch and recorded input.
3. **Introduce ECS through one shared object.** Take a disc from pickup through scoring and recovery with two peers. That exercises the real boundaries between game rules, physics, rendering and networking. Migrate more systems once the slice works.
4. **Keep cooperative ownership and improve delivery.** Preserve immediate local control, ownership arbitration, sleeping checkpoints and late joins. Separate time-sensitive motion from records that must survive a late join. Measure with voice enabled.
5. **Prove extensibility by adding something small.** A new activity should need game code, content and registration. If it requires changes to input sampling, replication internals or the player controller, examine the missing extension point.

### Baseline before implementation

| Observation                                                                                                                                                                                                                        | Consequence for the plan                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| A CLI probe sent E down and up between two samples of [KeyboardMouseSource](../src/input/sources/KeyboardMouseSource.ts) and [InputManager](../src/input/InputManager.ts). Neither edge was reported.                              | Preserve ordered press and release events independently of the final held state.                                                 |
| [RemotePlayers](../src/components/3d/RemotePlayers/RemotePlayers.tsx) moves 20% of the remaining distance each frame. Against a stationary target, 90% takes 11 frames, about 367 ms at 30 FPS and 92 ms at 120 FPS.               | Make smoothing depend on elapsed time. Measure actual packet age separately. The calculation isolates the interpolation formula. |
| [BasketballHoop](../src/components/3d/BasketballHoop/BasketballHoop.tsx) applies an impulse and checks scoring per render frame. [Discs](../src/games/discGolf/Discs.tsx) already uses Rapier step callbacks.                      | Follow the disc example. Preserve the current 60 FPS feel as a reference when retuning impulses.                                 |
| [EquipmentSync](../src/gameplay/EquipmentSync.tsx) and [SyncTicker](../src/components/3d/SyncTicker/SyncTicker.tsx) independently gate work at 50 ms. Recovery restores linear velocity but omits the snapshot's angular velocity. | Give snapshots one schedule and test owner loss with a spinning disc in flight.                                                  |
| [SharedWorld](../src/sync/SharedWorld.ts) supports scoped records, but subscriptions cover every scope. [RangeSession](../src/games/firingRange/RangeSession.ts) writes short-lived effects into those records.                    | Keep effects transient and make subscriptions selective so unrelated HUDs can stay idle.                                         |
| [PartyKit](../party/index.ts) handles signaling topics. The [WebRTC adapter](../src/sync/YjsWebRtcAdapter.ts) has no TURN configuration.                                                                                           | Verify connectivity on different networks. Treat relay coverage as a separate deployment decision.                               |

## Where to start

**1A is implemented.** The [input tests](../src/input/InputTransitions.test.ts) cover complete taps, aliases, focus and menu changes. The [equipment tests](../src/gameplay/EquipmentController.test.tsx) drive the controller with Rapier bodies and simulated render rates from 30 to 240 FPS. Physical device checks are still pending. The controller currently consumes the ordered input list once per rendered frame.

For the next implementation pass, start with this prompt.

> Read `docs/retro-fps-engine-plan.md` and implement pass 1B. First capture the existing movement and charge behavior in CLI tests. Bridge ordered input into Rapier's fixed steps without dropping events on frames with no steps or repeating them on catch-up steps. Keep local look responsive and preserve held pose on release. Give network snapshots one schedule and make remote smoothing time-based. Preserve P2P compatibility and report before and after measurements.

| Pass | Playable change                                                          | Acceptance check                                                                                                                                                              |
| ---- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1A   | Preserve short taps and ordered actions.                                 | Two quick interactions are processed twice in order. A menu interruption never releases a charged throw.                                                                      |
| 1B   | Separate simulation, presentation and sending.                           | The same input trace produces the same jump, charge and score at different frame rates. A remote avatar closes a fixed gap in the same elapsed time within one display frame. |
| 1C   | Add two-thumb play through the shared actions.                           | Move while tilting and releasing a disc, then repeat with a cancellation. No third finger or pointer lock is required.                                                        |
| 1D   | Complete controller navigation, remapping, prompts and device switching. | Play the full route below, including settings and resume, without reaching for another device after any platform-required startup gesture.                                    |

## Reusable implementation prompt

### Mission

Evolve Friendslop into a modular TypeScript retro FPS engine for small cooperative P2P rooms. Preserve the shared gym, Pine Six, range, one held slot, scoring, chat, spatial voice and existing visual identity. Keep React, React Three Fiber, Three.js, Rapier and the working WebRTC path during migration. Keep the game playable at the end of each change.

Read [the current game contract](first-person-games.md), `AGENTS.md` and relevant tests. Trace one real action from device input through presentation and replication before editing. State the behavior to preserve, the failure to fix and the measurement that will decide success. Implement a small end-to-end change, run the checks and report what changed. Work through the selected pass only. Treat each milestone's exit test as the check for its final pass.

### Milestone 1 — Make all existing games feel right

**Start with a reproducible input test.** Add a failing test for a complete E tap between samples. Then test two taps in order, key repeat, a render frame with no simulation step and a frame that runs several steps. Each observed action must happen once, in order. A held action stays held. Cancellation must never cause a throw.

Build on `src/input`. Capture timestamped transitions from event-based devices and the transitions actually observed while polling gamepads. Keep held buttons, ordered transitions, analog move axes, accumulated look deltas and stick rates distinct. Feed one command per simulation tick. Consume each delta once, integrate rates over time once and retain unconsumed input between frames. Use a bounded queue with an explicit reset policy. A recorder should be able to feed the same command stream back into the game.

Move sampling out of the camera component. Give one input router responsibility for play, menus, chat, rebinding and interrupted play. Resolve conflicting actions once. For example, interacting with a world control while holding an item must leave the item in hand. Keep device-specific code in adapters. Change prompts on meaningful activity, ignore drift and allow mixed controls. Derive hints from current bindings and held-item context.

| Device             | Required experience                                                                                                                                                                                                                                                                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyboard and mouse | Relative mouse motion independent of frame rate, configurable sensitivity and inversion, remapping with conflict feedback, predictable pointer-lock loss and return. Eliminate global debug keys that also trigger gameplay.                                                                                                                      |
| Controller         | Preserve analog walking, radial dead zones, response curves, optional aim slowdown and DualSense gyro. Prevent duplicate HID and Gamepad input. Support reconnect, hold or toggle preferences, menu navigation, confirm, back and resume.                                                                                                         |
| Phone              | Start and resume without pointer lock. Use a floating left movement stick and right drag to look. A thumb can press a contextual action, drag on that same contact to adjust aim or disc tilt, then lift to release. Provide an explicit cancel gesture with visible feedback. Support left-handed layout, safe areas, size and opacity controls. |

Track each touch by pointer ID and retain its role even when it crosses zones. Keep gestures off the menu and chat. Handle lost capture, pointer cancellation, orientation change, blur, controller removal and app backgrounding. Clear pending gameplay on interruption, suppress stale held actions until released and require fresh input on resume. Persist versioned settings with reset-to-defaults.

**Separate three clocks.** Keep one 60 Hz simulation synchronized with Rapier. Initially use its existing before/after-step hooks. Avoid a second accumulator or physics step. Keep rendering independent and start network publishing at 20 Hz. Define a bounded catch-up policy and resynchronize on return from a suspended tab.

1. At each tick, accept validated remote updates and consume local commands. Resolve locomotion, interaction priority, possession and charge state. Apply forces before physics.
2. After physics, resolve crossings, scores and lifecycle transitions. Queue events and sample completed state for replication. Preserve the authored pose for held equipment. Define the player's body position, view angles and stance independently so camera effects cannot move a remote collider. Preserve the current wire representation until a versioned change.
3. At display rate, show the latest local look immediately, interpolate world motion and present held items after Rapier interpolation. Keep a single accounting of pending look so the next tick cannot apply it twice. Include the final wrist movement in the release pose. Drive presentation effects, audio and HUD from state or events.

Tune movement with a repeatable route covering diagonal movement, stops, short and full jumps, stairs or thresholds, sprint and crouch. Separate camera lean and FOV from movement direction. Establish current movement numbers before changing acceleration or adding jump buffering. Keep assist adjustable per device and offer reduced camera motion.

**Exit test.** From the start screen, enter play, score a basket, throw a tilted disc, complete a range trial, use chat, change a setting and resume. Repeat on all input families. On touch, keep moving while charging and adjusting a disc with two contacts. Cancel without adding a stroke. Include a second peer observing the same outcomes. Script the commands in CLI tests and list physical checks separately.

### Milestone 2 — Extract an ECS that can run without rendering

Use a small typed ECS. Evaluate an existing TypeScript implementation against typed queries, safe entity reuse, predictable iteration, deferred structural changes, disposal and testability. Record the choice and its cost. Avoid building a general ECS framework as a prerequisite.

- **Engine** owns the world lifecycle, fixed system order, commands, events, entity identity and the contracts for physics and replication. Run a world in Vitest without React, WebGL, a live network or DOM globals. Inject time, IDs and randomness.
- **Game modules** register components, prefabs, systems, actions, interaction providers, versioned replication schemas and optional presentation. They own tuning, rules, authored levels and scoring. Keep concrete game names out of shared systems.
- **Adapters** map entity handles to Rapier bodies, Three objects, audio sources and network identities. Keep render objects and transport handles out of replicated data. Keep React for composition, menus and subscriptions to changes. Dispose resources on despawn, room change and remount.

Start with the disc lifecycle. Suggested components include `NetIdentity`, `Authority`, `Grabbable`, `HeldBy`, `DiscFlight` and `ThrowCredit`. Separate transient ECS handles from stable wire IDs in [the equipment registry](../src/gameplay/equipment.ts). Preserve existing IDs. Introduce a spawn generation for reusable dynamic IDs. Map each field to one writer. While held, the authored pose drives the body. Once released, the owner's physics body drives motion. A remote view cannot award points.

For example, a disc flight system queries `DiscFlight` and locally owned bodies without `HeldBy`. Before the step it applies the existing flight model. After the step a basket system compares the previous and current positions and emits a crossing event. The scoring system checks the throw ID and round before crediting the player. The HUD and audio observe the result. Only the disc golf module knows what a basket means.

Bridge the old equipment context with read-only projections as each field moves. Use the current flight and scoring functions. Replay pickup, charge, tilt, release, basket crossing, sleep, reset and disconnect using the production systems. Compare the result against existing fixtures before removing the old path. Then migrate basketball and range rules in separate changes.

**Exit test.** Run two isolated worlds in one CLI process. They must agree on the disc owner and score after contention, late join and recovery. Despawning and recreating the disc must leave no stale body, subscription or accepted packet from a prior lifetime.

### Milestone 3 — Improve P2P delivery for 2–8 friends

Keep player movement local and responsive. The current owner simulates each shared body. Preserve ownership epochs, deterministic peer tie breaks, sequence rejection, reset generations and the discovery grace period. Define how a losing claim cancels local interaction. For a future mode requiring tightly coupled physics, allow one peer to own the whole interaction. Document the cooperative trust model and how partitions reconcile.

| Traffic                                         | Policy                                                                                                                                                                                                                      |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Room membership, shared results and checkpoints | Retain Yjs for room state and infrequent changes. Keep join snapshots, scope subscriptions and bound history. Document what disappears when the last peer leaves.                                                           |
| Ownership, resets and scoring                   | Use versioned, reliably delivered state or idempotent operations with unique IDs. Preserve the original player's credit through handoff. Reject stale rounds, duplicate outcomes and malformed data.                        |
| Motion                                          | Give players and equipment one send schedule. Coalesce changes, suppress sleeping and unchanged state, send periodic recovery snapshots and drop superseded motion under backpressure. Start with self-contained snapshots. |
| Short effects and voice                         | Use expiring, deduplicated cues for sound and visual effects. Keep media on its own path. Voice permission failure must leave gameplay usable.                                                                              |

First measure current awareness traffic including forwarding, per-peer upload, message sizes, queue age and voice cost. Process changed peers only. Compare with a direct, unordered WebRTC motion channel with limited or zero retransmissions if stale queues or bandwidth justify it. Keep reliable control separate. Avoid depending on private provider fields for new transport work. Preserve the working path as a fallback during rollout. Isolate incompatible clients with a new protocol version.

Use timestamped snapshots with a short interpolation buffer adjusted from observed jitter. Bound extrapolation, reset history on teleports and ownership changes, and keep visual smoothing out of physics decisions. Use authority-relative ticks and clock-offset estimates for timed activities. Do not compare unsynchronized device wall clocks. On owner loss, restore pose, linear and angular velocity and game metadata. Drop held objects safely. Handle a returning former owner.

**Exit test.** Use a seeded in-memory transport with 2, 4 and 8 peers. Exercise clean links, 100 ms round-trip latency with ±20 ms jitter and 2% motion loss, duplication, reordering, a brief partition, reconnection and a late join. Require eventual agreement after recovery, one credited score, no revived old rounds and bounded queues. Measure time to convergence and worst correction. Test real cross-network connectivity separately, including a relay path if provisioned.

### Milestone 4 — Profile, scale visual quality and prove reuse

Start collecting baselines in milestone 1. Use the same gym-to-course route, room sizes, camera path and active objects for comparisons. Record the build, device, quality preset and voice state. Collect median, p95 and p99 frame intervals, simulation cost, draw calls, memory trend, input-to-tick delay, snapshot age and bytes per second per peer. Compare before and after each optimization.

Provisional targets are 60 FPS on the reference desktop and phone with a stable 30 FPS phone fallback. Choose named devices before claiming success. Budget 16.7 ms and 33.3 ms per frame respectively. Check a sustained ten-minute run for thermal slowdown. Keep simulation, input sensitivity, collision and scores identical across presets.

Profile repeated course meshes, shadow passes, cloud rendering, CRT and dither passes, full-scene audio occlusion queries and per-frame allocations. Prioritize the measured limit. Try instancing repeated scenery, spatially limiting queries and scaling shadows, clouds and internal resolution independently. Keep silhouettes, palette, reticle alignment and readable native-resolution UI intact. Prevent quality oscillation.

**Exit test.** Add a small cooperative relay as a sample module. Friends pass a shared baton through ordered checkpoints and earn one team time. Support joining mid-run, dropping the baton and recovering from a disconnect. Add it through registration, content and tests without changing the engine, device adapters or transport. Document how to create the next activity.

### Verification for every pass

Use terminal commands and CLI suites only. Follow the workspace prohibition on browser automation. Run targeted Vitest tests, `npm run validate` and `npm run build`. Replay the same command timeline at 30, 60, 120, 144 and 240 FPS with occasional stalls. Assert exact action counts and results, and state tolerances for physical trajectories. Avoid assuming cross-device bitwise physics determinism.

Report changed behavior, regression coverage, measurement conditions, remaining risks and rollback steps. Distinguish CLI evidence from pending device playtests. Never claim that a simulated transport or headless benchmark established physical input latency, GPU performance or real WebRTC connectivity.
