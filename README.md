# Friendslop 3D

Friendslop is a first-person playground for friends. Meet in the Summit gallery and head left to the basketball court, right to the firing range or straight ahead to the physics lab. All three rooms share one equipment slot and voice session.

- [Play guide and multiplayer rules](docs/first-person-games.md)
- [Engine refit, measurements and device checklist](docs/retro-fps-engine-plan.md)
- [Deployment guide](DEPLOYMENT.md)

## Local development

Use Node 24 to match CI. With nvm installed, run these commands from the repository root.

```sh
nvm use
npm ci
npm run dev
```

Vite serves the game over HTTPS and proxies signaling requests to the local PartyKit process. Use the URL printed by Vite. Local play uses the proxy without a production environment file. Microphone access is optional.

## Checks

| Command                 | Purpose                                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run validate`      | Type-check the app, build config and signaling service, lint, check formatting, run Knip and run Vitest |
| `npm test -- src/input` | Run just the input tests                                                                                |
| `npm run build`         | Produce a production build in `dist/`                                                                   |
| `npm run prettify`      | Format the repository                                                                                   |

Pull requests run validation and the Pages build. Pushes to main validate before deployment. Follow [AGENTS.md](AGENTS.md) and use CLI tests only. Separate claims about simulated inputs or peers from observations on real hardware.

## Summit frame benchmark

The 120 FPS target gives each frame 8.33 ms. Use the same Node 24 environment as the app. After `npm ci`, install the native WebGL and canvas bindings once for that checkout. They live in `node_modules/.benchmark` and stay out of the browser bundle and app lockfile.

```sh
npm run benchmark:setup
npm run benchmark
BENCH_CHECK=1 BENCH_FRAMES=720 npm run benchmark
```

The CLI renders at 2560 × 1440 on the local GPU via ANGLE. Check the renderer name in the output before comparing machines. It warms up for 24 frames in each view and records 240 more per view by default. The camera moves through the atrium, court, window view and firing range on a fixed 120 Hz simulation clock. Both modes use the game scene, lighting, physics and post-processing with a scripted sky. They skip live controls, peers, voice and score downloads.

- Each run writes raw frames, settings, draw counts and per-view summaries to `bench/results/`. Set `BENCH_OUT` to choose a filename. `BENCH_FRAMES` sets the recorded frames **per view**.
- `BENCH_CHECK=1` makes the test fail if **any** view exceeds 8.33 ms at p99. The performance check is opt-in because hardware and background activity vary. Alternate several baseline and changed runs on the same machine with matching settings.
- For diagnosis, try `BENCH_DISABLE=ao npm run benchmark`. The supported switches are `ao` (ambient occlusion), `panels` (area lights), `shadows`, `shadowCache` (redraw shadows every frame), `clouds` and `post` (all post-processing including AO, CRT and dithering). Separate multiple switches with commas.
- The first CLI pass measures serialized latency. Each `frameMs` runs from simulation through GPU completion, including a forced synchronization. `submitMs` measures CPU time including driver calls. GPU timer queries provide `gpuMs` where supported. The measurements can overlap.
- The second CLI pass measures uncapped throughput with the same route and frame count. Set `BENCH_UNCAPPED=0` to run only the latency test.

Choose **Game menu → Graphics → Run benchmark** for a two-pass test. A new tab plays the four views at 1440p with your saved graphics settings and the window's aspect ratio. Keep that tab visible and its size fixed. The report shows results by view and offers **Save JSON**. Close the tab to see the latest completed summary in **Graphics**. You can also append `?benchmark` to the game URL to run it without joining a lobby.

1. **Frame delivery** records animation frame intervals, including browser scheduling and refresh limits, without forcing GPU synchronization. Use a 120 Hz or faster display to check the 120 FPS target. Compare `longFrames` (over 12.5 ms) with `overBudget` to distinguish larger delays from small timestamp variations. Where supported, GPU timers sample every eighth frame and are read after the pass ends.
2. **Uncapped rendering** runs the camera path again independently of display refresh. FPS is the number of frames rendered divided by elapsed wall time. The clock runs continuously from the first measured frame through GPU completion of the last frame, including scheduling delays and the GPU wait at each view boundary. The simulation still advances in fixed 1/120 second steps. Mean headroom is the fraction of the 8.33 ms budget left after subtracting the average render time. Negative values mean average throughput fell below 120 FPS.

Use uncapped FPS to compare rendering capacity and delivery p95 and p99 to check for stutters. The JSON keeps elapsed times, frame counts and submission samples under `uncapped`, separate from the first pass.

## Code map

| Directory         | Responsibility                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| `src/input/`      | Keyboard, mouse, touch, gamepad and DualSense adapters, bindings, motion and aim                      |
| `src/targeting/`  | Reticle projection, candidate ranking, occlusion and assistance                                       |
| `src/engine/`     | Headless Miniplex worlds, fixed-step systems and the Rapier bridge                                    |
| `src/gameplay/`   | Shared equipment lifecycle, held pose and ownership                                                   |
| `src/games/`      | Basketball, firing range and physics lab                                                              |
| `src/level/`      | Summit floor plan, colliders, batched architecture, materials, mountain landscape and day/night cycle |
| `src/components/` | React UI, React Three Fiber scenes and Rapier integration                                             |
| `src/sync/`       | P2P presence, Yjs room records, checkpoints and WebRTC integration                                    |
| `src/audio/`      | Spatial audio and voice                                                                               |
| `party/`          | PartyKit signaling service                                                                            |

## Interface

Use `tk-design-system` components for menus, forms and overlays. [The pinned package](vendor/tk-design-system/README.md) installs with `npm ci`. [The app entry point](src/main.tsx) loads Bureau at document scope so dialogs and device pickers inherit the same theme. Keep high-frequency updates such as audio levels outside the React render loop.

## Multiplayer

The current game uses a cooperative trust model. Players simulate the equipment they own. Peers exchange motion, checkpoints and session records over WebRTC. Keep network IDs stable and isolate incompatible protocol versions. The PartyKit service helps peers discover each other. It does not provide a TURN relay or persist a game after every peer leaves.

Set `VITE_PARTYKIT_HOST` to the signaling hostname for hosted builds. See [.env.example](.env.example) for the format. The GitHub Pages workflow reads the matching repository variable.
