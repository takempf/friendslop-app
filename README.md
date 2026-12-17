# Friendslop 3D

Friendslop is a first-person playground for friends. Meet in the glass atrium at Summit, walk onto the basketball court or try the shooting range. Both games share one equipment slot and voice session.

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

## Code map

| Directory         | Responsibility                                                                                        |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| `src/input/`      | Keyboard, mouse, touch, gamepad and DualSense adapters, bindings, motion and aim                      |
| `src/targeting/`  | Reticle projection, candidate ranking, occlusion and assistance                                       |
| `src/engine/`     | Headless Miniplex worlds, fixed-step systems and the Rapier bridge                                    |
| `src/gameplay/`   | Shared equipment lifecycle, held pose and ownership                                                   |
| `src/games/`      | Basketball and firing range rules                                                                     |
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
