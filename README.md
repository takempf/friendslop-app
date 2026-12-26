# Friendslop 3D

Friendslop is a first-person playground for friends. Meet in the Summit gallery and head left to the basketball court, right to the firing range or straight ahead to the physics lab. All three rooms share one equipment slot and voice session.

- [Play guide and multiplayer rules](docs/first-person-games.md)
- [Engine refit, measurements and device checklist](docs/retro-fps-engine-plan.md)
- [Deployment guide](DEPLOYMENT.md)

## Local development

Use Node 26 to match CI. With nvm installed, run these commands from the repository root.

```sh
nvm use
npm ci
npm run dev
```

Vite serves the game over HTTPS and proxies signaling requests to the local Cloudflare Worker that Wrangler runs. Use the URL printed by Vite. Local play uses the proxy without a production environment file. Microphone access is optional.

## Checks

| Command                        | Purpose                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `npm run validate`             | Type-check the app, build config and signaling service, lint, check formatting, run Knip and run Vitest |
| `npm test -- src/engine/input` | Run just the input tests                                                                                |
| `npm run build`                | Produce a production build in `dist/`                                                                   |
| `npm run prettify`             | Format the repository                                                                                   |

Pull requests run validation and the Pages build. Pushes to main validate before deployment. Follow [AGENTS.md](AGENTS.md) and use CLI tests only. Separate claims about simulated inputs or peers from observations on real hardware.

## Local assets

See the [model sources, previews and export instructions](art/README.md) for the Blender assets and the parts that stay procedural.

The game loads the packed `src/assets/audio/range.wav` and its cue sheet. To rebuild them, place the approved court pack under `art/audio/basketball-audio/sounds/` and follow [the packing script](scripts/pack-range-sounds.py). The impact generator writes to `art/audio/impact-audio/`. These local authoring inputs live separately from disposable benchmark results. Keep recordings and comparison exports under the ignored `media/` folder.

## Voice checks

The regular tests cover microphone permissions and switching, mute, stream routing, reconnects and the diagnostics export. For a local audio test, run these commands after `npm ci`.

```sh
npm run voice:setup
npm run test:voice
```

The optional native bindings live under `node_modules/.voice`. Two local WebRTC peers exchange 400 Hz and 700 Hz tones alongside movement updates. The test checks both directions with the microphones available immediately and with either microphone joining late. It checks the received frequencies and silent 10 ms blocks after 300 ms of warmup. It needs local sockets and uses in-memory signaling, without a microphone, speakers or a public room.

The offline audio checks move a steady tone between 2 and 10 m and measure a pulse in each room at 10 m. The speech mix targets at least 18 dB less energy after the first 50 ms than during those 50 ms. Game effects keep their own reflections.

### Diagnosing a live call

On both devices, select **Game menu → Audio → Start voice check**. Speak in turns from a few metres apart, then walk through a doorway while talking. Try headphones if the problem occurs on speakers. After a dropout, select **Stop and save JSON** on each device. The file contains up to 120 one-second samples with session IDs, levels and connection measurements. The check stores no sound, names, device labels or IP addresses and sends no reports.

Compare each speaker's `localId` with the same `id` in the listener's `peers` and `playback` arrays around the incident. Allow for clock skew. Missing fields mean a metric was unavailable or needed a baseline.

- **Capture** — Check microphone mute, track state, echo cancellation and `sentLevel` on the speaker's device.
- **Delivery** — Check `lost`, `discarded`, `concealedSamples`, `jitterMs` and `bufferMs` on the listener's device. Concealment means the decoder filled gaps. Packet counts and concealed samples are changes since the previous reading.
- **Playback** — If `receivedRms` stays healthy, check the audio context clock, playback track, mute, distance and blocked line of sight. Level meters are instantaneous, so a single quiet reading can be a pause in speech.

## Camera interpolation

Run `npm run benchmark -- camera` after `npm ci`. This CLI check drives the first-person player across a flat floor with 60 Hz physics, including a startup frame before physics callbacks subscribe. It runs at 120 Hz, 144 Hz and uneven intervals with stalls. The same cases run in `npm run validate` and fail on any frozen frame between ticks or a per-frame travel error of 0.2 mm or more. The reported CPU p95 covers the headless frame with a stub renderer. It varies by machine and is informational.

To replay the frame intervals from [saved timing captures](docs/first-person-games.md#compare-input-and-frame-timing-across-browsers), pass their paths in `CAMERA_TRACES`. The player walks straight at a steady speed regardless of the original inputs. Intervals are capped at the 500 ms physics limit.

```sh
CAMERA_TRACES="$HOME/Downloads/one.json:$HOME/Downloads/two.json" npm run benchmark -- camera
```

## Summit frame benchmark

The 120 FPS target gives each frame 8.33 ms. Use the same Node 26 environment as the app. After `npm ci`, install the native WebGL and canvas bindings once for that checkout. They live in `node_modules/.benchmark` and stay out of the browser bundle and app lockfile.

```sh
npm run benchmark:setup
npm run benchmark
BENCH_CHECK=1 BENCH_FRAMES=720 npm run benchmark
BENCH_CHECK=wood npm run benchmark
BENCH_ENVIRONMENT=1 npm run benchmark -- bench/render.bench.tsx
```

The CLI renders at 2560 × 1440 on the local GPU via ANGLE. Check the renderer name in the output before comparing machines. Both the CLI and menu start a fresh local game for each pass. A scripted first-person player moves within each scene and cuts between stations. The game handles equipment, projectiles, scoring, collisions and destruction. No peers, voice or live score downloads are needed.

Each pass warms up all 24 scenes for 24 frames each, then measures 12,960 frames by default. That covers 108 seconds of gameplay at 120 Hz with 60 Hz physics. Each pass checks the outcomes before saving results. An incomplete replay fails the benchmark.

Alongside the atrium and window views, the player takes three basketball shots (a miss, a two-pointer and a three-pointer from beyond the arc), breaks all six targets in free practice, collapses a loaded shelf, tosses a crate into the pool, empties a rifle magazine into the stacked crates and another into a plank wall, releases the pendulum into a block stack, shoots the standing dummy and drops five ragdolls and nine barrels through the peg wall. The blast station uses two shots to detonate three orange barrels among plywood crates. Four material tests follow at the firing range, then a single shot checks that a fracture wraps around a concrete corner. The wood destruction test counts actual shots, broken panels, planks and supports, and the peak number of moving fragments in the physics simulation.

The last eight scenes cover broken clouds, overcast skies, lake mist, rain through the atrium windows, a clear-to-storm front with lightning, snowfall, room lighting and the day/night cycle. At midnight the court lights turn off, switch to warm white, fade to blue and return to neutral white. The last view follows the sun from afternoon through sunset, moonlight and sunrise. The replay checks the actual weather, precipitation batches, light colors and solar transitions. It respects the effects and lightning settings.

Use `BENCH_ENVIRONMENT=1` to isolate those eight scenes (2,760 measured frames per pass). They use fixed times and weather conditions in both the full and isolated routes. See [weather verification](docs/weather.md#cli-verification) for custom forecasts, times and visual checks.

- Each run saves a standalone HTML chart report alongside the raw JSON in `bench/results/`. Set `BENCH_OUT` to write only the JSON to a specific filename. `BENCH_FRAMES` sets a **minimum** frame count per scene. Short samples still run each action to completion.
- `BENCH_CHECK=1` makes the test fail if **any** view exceeds its frame budget at p99 (8.33 ms for the standard run). The performance check is opt-in because hardware and background activity vary. Alternate several baseline and changed runs on the same machine with matching settings.
- `BENCH_CHECK=wood` runs both passes and checks the wood scene. The first break must take at most 12.5 ms of CPU submission time in the first pass. The uncapped pass must reach at least 100 moving fragments and keep CPU submit p99 within 8.33 ms. The JSON records `firstBreakSubmitMs` and counts individual CPU budget misses under `uncapped.segments[].submitOverBudget`.
- For diagnosis, try `BENCH_DISABLE=ao npm run benchmark`. The supported switches are `ao` (ambient occlusion), `panels` (area lights), `shadows`, `shadowCache` (redraw shadows every frame), `clouds` and `post` (all post-processing including AO, CRT and dithering). Separate multiple switches with commas.
- The first CLI pass measures serialized latency. Each `frameMs` runs from simulation through GPU completion, including a forced synchronization. `submitMs` measures CPU time including driver calls. GPU timer queries provide `gpuMs` where supported. The measurements can overlap.
- The second CLI pass measures uncapped throughput with the same route and frame count. Set `BENCH_UNCAPPED=0` to run only the latency test.
- For startup measurements, use `BENCH_PRESET=Performance BENCH_UNCAPPED=0 npm run benchmark -- bench/render.bench.tsx` on the device being tested. This selects 1280 × 720 with the Performance preset. Omit `BENCH_PRESET` for the standard 1440p replay. The JSON includes `startup` with setup, scene mount and first completed frame timings. `firstHits` records the whole frame for each first visible impact batch. Compare separate launches on the same GPU and record the cache state when known.

### Gunshot particles and decals

Enter the firing range and turn right, opposite the control desk. The four numbered panels are concrete, glass, obsidian and wood. They use the same surfaces as the building and plywood props. The panels stay in place for repeated shots. Aim near an exposed edge to check how decals wrap. On glass, cracks stop at the edge of the sheet. Fire a tight group and move sideways to see the rims catch the light while the centers stay clear.

```sh
BENCH_MATERIALS=1 npm run benchmark -- bench/render.bench.tsx
npm run benchmark -- bench/materials.bench.ts
```

- The first command runs just the four panel views in the gameplay benchmark, 1,920 measured frames per pass. Each view follows the same seven-round rifle burst, then moves closer to show the marks. Both passes check hits on the intended surface, active sprays, particle expiry and persistent bullet holes. Only concrete and obsidian should have additional fracture decals. The JSON records both snapshots in `gameplay.materials`. The standard CLI and in-game routes include all four views.
- The second command isolates rendering at 1440p. It freezes each burst and alternates between the bare panel, decals only, particles only and both effects. Each row covers 72 timed frames after 24 warmup frames and includes a pixel comparison with the bare panel. The times include drawing the panel and exclude physics and post-processing. The test reports serialized frame times and available GPU timings in milliseconds. Set `MATERIALS_OUT` to a JSON filename to save the results.

To isolate stone impacts, run `npm run benchmark -- bench/impact-cost.bench.ts`. The test fires a sustained rifle burst at a wall and times the chunks, surface marks and particles separately at 2.5 m and 8 m. Each render timing includes the wall and waits for GPU completion. Physics, fragment creation, particle preparation and decal fitting have separate CPU timings. Set `IMPACT_OUT` to a JSON filename to save the measurements. Run `npm run benchmark -- bench/impacts.bench.ts` for the visual checks.

Use `IMPACT_STRESS=1 IMPACT_POST=adaptive npm run benchmark -- bench/impact-cost.bench.ts` to test 30 hits per second at 1 m and 2.5 m with the game's display filters and adaptive dust. Repeat with `IMPACT_POST=full` to keep dust at full resolution with the same filters. Omitting `IMPACT_POST` bypasses the filters and renders directly at full resolution. All three modes support `BENCH_PRESET=Performance`.

### In-game benchmark

Open **Game menu → Graphics → Performance & diagnostics** and choose a run. Keep the new tab visible and at a fixed size. The first pass takes about 113 seconds at 120 Hz or 226 seconds at 60 Hz if rendering keeps up.

- **Run with current settings** captures your graphics options, field of view, scene resolution and output dimensions when you open the tab. Both passes hold that scene resolution, including the current level of Auto. The first pass respects your frame limit. The performance target uses your configured FPS target or the measured display refresh rate, capped by the frame limit. Open `?benchmark=current` directly to use saved settings at the current window size. Auto starts at its maximum in a fresh tab.
- **Run standard 1440p benchmark** uses your saved graphics options at 1440p with the new tab's aspect ratio, a 120 FPS target and no frame limit. Append `?benchmark` to the game URL for the same test without joining a lobby.

Both runs use the same route and fixed 1/120 second simulation steps. The report shows results by view and offers **Save JSON**. Close the tab to see the latest completed summary in **Graphics**.

1. **Frame delivery** records animation frame intervals, including browser scheduling and refresh limits, without forcing GPU synchronization. Compare `longFrames` (over 1.5 times the frame budget) with `overBudget` to distinguish larger delays from small timestamp variations. Where supported, GPU timers sample every eighth frame.
2. **Uncapped rendering** measures throughput independently of display refresh and the game's frame limit. The clock includes scheduling delays and the wait for GPU completion at each view boundary. Headroom is the fraction of the frame budget left after subtracting average render time. Negative values mean average throughput fell below the target.

The timeline shows mean and peak times for consecutive groups of frames. Select a scene to zoom in or switch to **Uncapped CPU** to inspect submission costs. Use uncapped FPS to compare rendering capacity and delivery p95 and p99 to check for stutters. The JSON keeps elapsed times, frame counts and submission samples under `uncapped`, separate from the first pass.

To repeat the same graphics configuration in the native CLI, pass a saved benchmark report or **Save timing JSON** capture. The CLI uses the captured dimensions and timing budget. Both offscreen passes run without display pacing. Omit `BENCH_PRESET` when using a capture.

```sh
BENCH_SETTINGS=./summit-benchmark.json npm run benchmark -- bench/render.bench.tsx
```

## Code map

| Directory        | Responsibility                                                              |
| ---------------- | --------------------------------------------------------------------------- |
| `src/app/`       | Lobby, session, canvas, frame pacing and scene composition                  |
| `src/engine/`    | Simulation, physics, rendering, input, targeting, audio and networking      |
| `src/gameplay/`  | Shared player, equipment, interaction, prop and impact systems              |
| `src/games/`     | Basketball, firing range and physics lab rules, models and displays         |
| `src/world/`     | Summit architecture, fixtures, materials and lighting, plus sky and terrain |
| `src/ui/`        | Menu, HUD, touch controls and chat                                          |
| `src/assets/`    | Runtime models and the packed audio bank                                    |
| `src/benchmark/` | In-game replay, timing data and reports                                     |
| `art/`           | Editable sources, previews and local audio inputs                           |
| `bench/`         | CLI benchmarks, rendering checks and optional voice integrations            |
| `signaling/`     | Cloudflare Worker and Durable Object for WebRTC signaling                   |

Keep tests next to the module they exercise. Add a sport's rules and displays to its game directory. When two rooms share an effect, keep its implementation in gameplay and pass the room-specific data into it. Wire the activities together in [GameScene](src/app/GameScene.tsx).

## Interface

Use `tk-design-system` components for menus, forms and overlays. [The pinned package](vendor/tk-design-system/README.md) installs with `npm ci`. [The app entry point](src/main.tsx) loads Bureau at document scope so dialogs and device pickers inherit the same theme. Keep high-frequency updates such as audio levels outside the React render loop.

## Multiplayer

The current game uses a cooperative trust model. Players simulate the equipment they own. Peers exchange motion, checkpoints and session records over WebRTC. Keep network IDs stable and isolate incompatible protocol versions. The signaling Worker helps peers discover each other, with one Durable Object per room. It does not provide a TURN relay or persist a game after every peer leaves.

Set `VITE_SIGNALING_HOST` to the signaling hostname for hosted builds. See [.env.example](.env.example) for the format. The GitHub Pages workflow reads the matching repository variable.
