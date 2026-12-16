# Friendslop 3D

Friendslop is a first-person playground for friends. Walk from the basketball gym to Pine Six or the range without changing rooms, equipment slots or voice sessions.

- [Play guide and multiplayer rules](docs/first-person-games.md)
- [Engine roadmap and implementation prompts](docs/retro-fps-engine-plan.md)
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

| Directory         | Responsibility                                                            |
| ----------------- | ------------------------------------------------------------------------- |
| `src/input/`      | Keyboard, mouse, gamepad and DualSense adapters, bindings, motion and aim |
| `src/targeting/`  | Reticle projection, candidate ranking, occlusion and assistance           |
| `src/gameplay/`   | Shared equipment lifecycle, held pose and ownership                       |
| `src/games/`      | Basketball, disc golf and range rules                                     |
| `src/components/` | React UI, React Three Fiber scenes and Rapier integration                 |
| `src/sync/`       | P2P presence, Yjs room records, checkpoints and WebRTC integration        |
| `src/audio/`      | Spatial audio and voice                                                   |
| `party/`          | PartyKit signaling service                                                |

## Multiplayer

The current game uses a cooperative trust model. Players simulate the equipment they own. Peers exchange motion, checkpoints and session records over WebRTC. Keep network IDs stable and isolate incompatible protocol versions. The PartyKit service helps peers discover each other. It does not provide a TURN relay or persist a game after every peer leaves.

Set `VITE_PARTYKIT_HOST` to the signaling hostname for hosted builds. See [.env.example](.env.example) for the format. The GitHub Pages workflow reads the matching repository variable.
