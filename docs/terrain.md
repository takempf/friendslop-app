# Summit caldera studies

## Selected terrain · 09 Broken Crescent

The game uses run **09**, seed **8846**. The simulation produced a 1,008 × 1,020 m main island, a 318 × 378 m secondary island and a 78 m gap between the nearest dry cell centres. The court faces south over the cove, 68 m above the lake. The channel remains open. The environment is scenery and adds no walkable surfaces or collision bodies.

The game reads [broken-crescent.bin](../src/world/environment/terrain/broken-crescent.bin). To regenerate it after changing the simulation, use Node 26 with project dependencies installed.

```sh
node scripts/terrain/simulate.mjs 09
node scripts/terrain/bake.mjs
npm test -- src/world/environment/terrain src/world/summit
```

The exporter filters the eroded surface to match the [rendering grid](../src/world/environment/terrain/grid.ts). It grades the building footprint, clears the lab tank, steepens the first few metres of the court cliff and adds eight foreground pines around the windows. Elsewhere the simulated canopy guides placement on the final triangles. Terrain colors use slope, loose sediment, drainage and vegetation. The lake uses depth and an approximate reflection mask calculated from the court window. The ripples move, while the reflection mask stays fixed to that viewpoint.

Terrain stays in a single indexed draw. The renderer culls tiles and simplifies the distant slopes while preserving tree anchors. The export contains 31,376 terrain vertices and 7,372 trees. Together these use 101,464 triangles before culling, against the 110,000 budget. The triangles for the lake plane are separate.

Run `npm run benchmark -- bench/terrain.bench.tsx` with the native benchmark dependencies and GPU access to render the court, cliff and atrium at noon and in the evening. The two contact sheets are saved to `media/caldera/broken-crescent-{noon,evening}.webp`. They use the game landscape and facility geometry without gameplay overlays or final postprocessing.

## Comparing the ten experiments

Run from the project root with Node 26. Simulation and checks use the standard library. The review script uses the same native Canvas package as the benchmarks.

```sh
node scripts/terrain/simulate.mjs
node scripts/terrain/check.mjs
# Only needed once if node_modules/.benchmark is missing
npm run benchmark:setup
node scripts/terrain/review.mjs
```

The outputs live under `media/caldera/`, which Git ignores. Open `basins.png` for all ten basins at one scale, `choices.png` for the island pairs and court panoramas, or `compare.html` to inspect two runs side by side. The page embeds all its data. Changing stages updates the maps. The lower strips always show the final view.

To regenerate a single scenario use e.g. `node scripts/terrain/simulate.mjs 05`. The verifier and review sheet need all ten runs on disk. Each entry in [cases.mjs](../scripts/terrain/cases.mjs) fixes the seed, orientation, basin stretch, platform growth, cove width, vent location and size, rainfall, relative erosion time and forest density.

## What controls the landscape

The model explores plausible shapes at game scale. The eruption history, erosion rates and water budget are uncalibrated.

**The rim.** The [USGS relief and bathymetry map](https://pubs.usgs.gov/sim/3223/sim3223.pdf) shows long, uneven arcs, broad shoulders and locally steep inner walls. We extracted 720 pairs of shoreline distance and high ground elevation from the [USGS 3DEP 1/3 arc-second elevation data](https://data.usgs.gov/datacatalog/data/USGS%3A3a81321b-c153-416f-98b7-cc8e5f0e17c3). These measurements set the broad shape of failure. The model smooths them around the basin, scales the shoreline radius by 0.304 and uses 30% of the measured relief plus a design offset to constrain where the old summit survives. Each run rotates and stretches this reference. Shorter features come from inherited relief, variable rock strength, debris, lava and erosion.

**The islands.** At Crater Lake, [Wizard Island grew after collapse and the central platform stayed submerged](https://www.usgs.gov/volcanoes/crater-lake/science/post-caldera-volcanism-and-crater-lake). Summit combines that smaller cone with the uplifted, tilted island concept seen at [Samosir in Lake Toba, figure 4](https://www.frontiersin.org/journals/earth-science/articles/10.3389/feart.2015.00025/full). The large island, resistant court bench, local cliff failure and separation of the vents are deliberate design inputs. Water level, post-erosion shores and the measured crossing follow from the model.

## Sequence

1. **Foundation and volcano.** Start from inclined bedrock with spatially correlated variations in elevation and strength. Superimpose a broad shield and two younger centres. Route runoff and move sediment for three passes before collapse.
2. **Destruction.** Lower the roof inside an irregular ring fault, vary the width of wall retreat, deposit loose debris and let steep slopes fail. The parameterization draws on [Lipman's collapse geometries](https://pubs.usgs.gov/publication/70019313) and [Crater Lake mass wasting](https://www.usgs.gov/publications/morphology-volcanism-and-mass-wasting-crater-lake). It prescribes displacement and debris thickness without solving eruption dynamics.
3. **Resurgence and new vents.** Uplift a tilted platform, spread overlapping lava pulses and open a cove below the court. Choose the second vent's offset from the initial shoreline, add the cone and apron, then relax the slopes. The pulse rule borrows the residual-thickness idea from [MOLASSES](https://gscommunitycodes.usf.edu/geoscicommunitycodes/public/molasses/molasses.php). Each cell retains a layer and distributes excess to lower neighbours in proportion to the height difference.
4. **Lake and erosion.** Estimate an initial lake. Route exposed runoff to that water or the outer boundary using [Priority-Flood](https://www.sciencedirect.com/science/article/pii/S0098300413001337) on a temporary surface. Follow the steepest of eight neighbours and use the flood parent across flats. Accumulate rainfall-weighted contributing area upstream to downstream. Stream power scales with slope times the square root of that area. Transport capacity controls incision and deposition. Loose cover is easier to move than strong bedrock. This simplified model draws on [SPACE](https://doi.org/10.5194/gmd-10-4577-2017) and [its open-source Landlab implementation](https://landlab.csdms.io/tutorials/landscape_evolution/space/SPACE_large_scale_eroder_user_guide_and_examples.html). Lake cells collect incoming sediment. Material reaching the outer boundary leaves the grid. Between runoff passes, local downhill transfers model creep and faster slope failure.
5. **Final waterline.** Recompute the basin's lowest spill elevation and flooded area in 0.25 m elevation bins. Raise the lake until estimated rainfall and runoff balance evaporation and elevation-dependent leakage, capped by the spill point. Flood only cells connected to the basin by a shared edge. Recompute actual volume from water depth. The interval between the initial and final solves uses a fixed water mask.
6. **Evergreens.** Estimate carrying capacity from drainage, loose soil, aspect, shelter, slope, elevation and shoreline distance. Spread seeds between neighbouring cells over 15 cohorts. Reserve the facility clearing. This yields a canopy fraction per cell for an evergreen-only biome. Individual trees, species and canopy heights remain art decisions.

## Scale and checks

The grid has 769 × 769 cell centres at 6 m spacing. The origin marks the projected centre of the court window. East is +X and south is +Z. North is up on maps. The 110° cylindrical sightline looks south from 1.83 m above the local bench, so east appears on the left. The footprint and canopy heights are approximate. These diagrams show sightlines without game lighting, window frames or a terrain mesh.

Each `runs/NN/result.json` records the settings and measurements. Raw row-major Float32 grids contain elevations in metres relative to a common design datum (`base`, `volcano`, `collapse`, `vents`, `eroded`), loose thickness (`soil`), cumulative fluvial removal (`cut`), runoff proxy (`flow`) and evergreen fraction (`forest`). The connected lake mask is `lake.u8`.

The verifier checks finite grids, one connected lake, exactly two islands separated even diagonally from one another and the mainland, canopy limits, lake volume and post-vent terrain volume including sediment export. It also checks the width and depth of the main island against its 900–1,100 m target, a steep drop south of the court, a 24–115 m crossing and a rim higher than the main island. Rim heights sample the highest ground along 360 bearings. The court drop measures bench to lake level. The crossing joins the closest pair of dry shore cell centres. Bridge length, slopes and approaches need a finer survey once a run is chosen.

## Rebuilding the reference table

[mazama.csv](../art/terrain/mazama.csv) is sufficient for all runs. To repeat the source extraction with GDAL, use the USGS tile `n43w123`. The live tile can change. The raw Float32 crop used here has SHA-256 `43a7d3ef7ca99ca781a94a533f46133456f2f78d282a6ac46119e7cf1b20a86e`.

```sh
mkdir -p media/caldera
gdalwarp --config GDAL_DISABLE_READDIR_ON_OPEN EMPTY_DIR \
  --config CPL_VSIL_CURL_ALLOWED_EXTENSIONS .tif -t_srs EPSG:32610 \
  -te 566375 4748365 579185 4761175 -ts 1281 1281 -r bilinear -ot Float32 -of GTiff \
  /vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/n43w123/USGS_13_n43w123.tif media/caldera/mazama.tif
gdal_translate -of EHdr media/caldera/mazama.tif media/caldera/relief.flt
node scripts/terrain/import-relief.mjs
```

The crop is centred at E 572780, N 4754770 in UTM zone 10N. The importer rounds to 0.25 m relative to the raster lake elevation of 1,880.51 m. Every half degree clockwise from east it traces inward from a radius of 6,050 m to the first lake water, avoiding Wizard Island. The highest point encountered is a proxy for the ridge elevation along that bearing. It may include a summit beyond the immediate rim.
