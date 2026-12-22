# Weather at Summit

Face the lake from the basketball court. The weather screen sits on the second pane from the left, opposite the time slider. Use the usual screen interaction to focus, then click, tap or press the trigger on a condition. The orange outline marks the active choice. **Auto** resumes the room's forecast. A manual choice holds until someone changes it. Both panels operate independently.

## Forecast and shared state

[Weather.ts](../src/world/environment/weather/Weather.ts) uses the same epoch in milliseconds as daylight, before any adjustment by the solar clock. Moving the sun leaves the forecast, cloud positions and lunar phase alone. As with daylight, peers rely on their devices agreeing on wall time.

- Auto uses 211-second blocks. Each group of sixteen includes four clear, four partly cloudy, two overcast, one foggy, two rainy, one stormy and two snowy periods. The shared seed shuffles six groups. A full forecast lasts 5 hours, 37 minutes and 36 seconds.
- A front takes 70 seconds. The cloud base lowers and the far shore fades before precipitation begins. Wind and rain build before a storm. Wetness, low mist and settled snow fade more slowly than the falling rain or snow. Each change resolves within one block, so the current and previous blocks determine the ground state.
- Manual changes take five seconds, with extra time for snow to settle or melt. The room stores one `weather` record at key zero including the source conditions, wind travel, timestamp and target. A new selection while the sky is changing starts from the current blend. Joining mid-transition, resuming a suspended tab or switching presets requires no replay of past frames.
- The integral of wind speed determines cloud and particle displacement. A table of cumulative wind travel gives direct access to any block. Positions wrap at whole repeats of the textures and particle volumes.

## Rendering and settings

Storm lightning reaches full brightness immediately, holds for 16 ms and fades over 144 ms. The cloud pass refreshes as the flash changes, even with the camera stationary.

Weather is cosmetic. The directional light, sky, existing low-resolution cloud pass, stars and glass horizon share the same state. Exterior distance haze and the low lake layer affect land, trees and water. The interior fog density stays fixed. Slope and grain control the temporary coating on [Broken Crescent](terrain.md). Snow and wetness are shader effects with no change to collision or traction.

Rain and flakes use a shared instanced quad buffer, with at most one draw for each visible bank of windows. A zero-instance submission prepares the program on the first exterior view. Only seeds for active precipitation enter the draw. The buffer keeps the original order and changes only when rain or snow starts or stops, or the quality setting changes. Motion runs in the vertex shader. The particles fade before crossing the glass and render after the cloud composite, before glazing. No exterior draws run when both windows are hidden.

Visible rain uses four drop diameters from 2 to 5 mm. The [Atlas terminal velocity fit](https://journals.ametsoc.org/view/journals/atot/39/3/JTECH-D-21-0049.1.xml) gives still-air speeds of 6.55, 7.95, 8.72 and 9.14 m/s. The renderer wraps vertical travel every 64 m using real elapsed seconds. Changing the solar clock leaves the fall speed unchanged. Wind adds horizontal drift.

Two thirds of the rain seeds stay within 8 m of the glass in a 16 m tall volume centered on the windows. Drops here cross more of the screen each frame, making their speed easier to see. Each streak shows about 1/48 second of travel, with a translucent core and a narrow highlight. Daylight computes the light color and strength once per frame from the sun or moon, lunar phase and cloud cover. The angle between the viewer, drop and light determines the highlight position and brightness.

[Rain sheets](../src/world/environment/weather/rainSheets.ts) start about 100 m beyond the court glass. Two curtains at radii of 110 m and 275 m share one instanced draw and a small repeating texture. Mipmaps blend the fine distant streaks into patches of rain so their slow apparent motion doesn't dominate the view. Wind tilts the streaks and moves patches of heavier rain across the lake. Rain and snow appear only where the sight line from the camera to the precipitation crosses a window. Depth testing keeps them behind nearby trees and walls. They fade into the lake and cloud deck.

| Local setting               | Result                                                                                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Effects off                 | No particles, rain sheets or lightning. The sky, light, mist and ground still change.                                                                    |
| Low / Medium / High effects | 4,800 / 10,400 / 16,800 seeds per visible bank, shared between rain and snow. Low uses one sheet. Medium and High use two and add grain to settled snow. |
| Cloud quality off           | Diffuse sky, reduced sun and moon visibility, haze and light convey cover without the volume pass. Battery uses this and Low effects.                    |
| Storm lightning off         | Suppresses the occasional distant glow for this player.                                                                                                  |

## CLI verification

Run with Node 26. Native rendering requires the optional dependencies from `npm run benchmark:setup` and GPU access.

```sh
npm run validate
npm run benchmark -- bench/rain.bench.ts
BENCH_ENVIRONMENT=1 npm run benchmark -- bench/render.bench.tsx
WEATHER_REVIEW=1 BENCH_WINDOWS=1 BENCH_UNCAPPED=0 npm run benchmark -- bench/terrain.bench.tsx bench/render.bench.tsx
```

The rain benchmark measures how far each drop size falls in one second in both particle volumes. It also compares the change in rendered rain after one frame at 60 FPS with the change after a quarter second. This catches oversized distant streaks that make rain look slow from midcourt, the court window or the atrium.

The [standard benchmark](../README.md#summit-frame-benchmark) includes eight environment scenes in both timing passes. `BENCH_ENVIRONMENT=1` runs just those scenes. Check `gameplay.environment` and `uncapped.gameplay.environment` in the JSON for the observed conditions. A disabled lightning effect must stay off for the replay to pass. The six-second storm scene holds the camera still through the front and the flash. The time-of-day scene uses the shared clock controls to advance from 15:00 to 23:00 and then 09:00.

The review writes to `media/weather/`. The terrain sheets show six views at noon, evening and night for every condition. The game replay captures the mounted control, a clear-to-storm sequence and the facility with postprocessing. `rain-light.webp` compares the court and atrium at noon, sunset and moonlight. The terrain test compares the range doorway with and without precipitation to catch leaks beyond the glass. The replay checks that the range hides the exterior and that repeated weather and effects changes keep renderer resource counts stable after warmup.

```sh
BENCH_WINDOWS=1 BENCH_FRAMES=720 BENCH_UNCAPPED=0 BENCH_WEATHER=storm npm run benchmark -- bench/render.bench.tsx
BENCH_WINDOWS=1 BENCH_UNCAPPED=0 BENCH_WEATHER=transition npm run benchmark -- bench/render.bench.tsx
```

Weather and time overrides apply to the gameplay and window views. The eight environment scenes keep their own schedule. Use `BENCH_WEATHER=auto|clear|partly|overcast|fog|rain|storm|snow|transition`. The transition case covers six seconds from clear to storm. Set `BENCH_TIME_MS` for the starting epoch and `BENCH_WEATHER_SEED` for a repeatable schedule. The defaults are 172800 ms and 8846. Use 240000 ms for noon and 720000 ms for midnight.

`BENCH_WINDOWS=1` isolates the moving court window shot and skips unrelated gameplay assertions. Compare 1440p against `BENCH_PRESET=Performance` or `BENCH_DISABLE=clouds`. The report includes frame, submission and GPU timings where available, draw count and renderer resource counts. `BENCH_CHECK=1` enforces the 8.33 ms p99 budget.
