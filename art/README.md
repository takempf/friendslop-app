# Game models

Edit the Blender sources here. The lazy game scene loads the compact runtime meshes from [src/assets/models](../src/assets/models/). Each model uses metres, +Y up and −Z forward in the game. Blender uses +Z up. The exporter converts axes and writes each mesh relative to its pivot.

| Source                                     | Runtime parts                                                                                               | Review                                                                                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Raven](weapons/Raven.blend)               | Frame, slide and hammer, plus a single distant assembly                                                     | [Brief](../docs/weapons/hadley-raven.md) · [Sides](weapons/raven.webp) · [Held](weapons/raven-pose.webp) · [Hammer](weapons/raven-hammer.webp)    |
| [Kestrel](weapons/Kestrel.blend)           | Body, hammer, trigger, crane, cylinder, extractor, live round, spent case, speedloader and distant assembly | [Brief and pivot checks](../docs/weapons/hadley-kestrel.md#blender-source-and-export)                                                             |
| [Dragon](weapons/Dragon.blend)             | Body, bolt, trigger and magazine, plus a single distant assembly                                            | [Brief](../docs/weapons/brasa-dragon.md) · [Sides](weapons/dragon.webp) · [Held](weapons/dragon-pose.webp) · [Reload](weapons/dragon-reload.webp) |
| [Drahov B-36](weapons/Drahov.blend)        | Body, bolt, trigger, clip, shared round and a single distant assembly                                       | [Brief](../docs/weapons/drahov-b36.md) · [Sides](weapons/drahov.webp) · [Held](weapons/drahov-pose.webp) · [Reload](weapons/drahov-reload.webp)   |
| [Courier](characters/Courier.blend)        | Player-tinted shell and fixed trim. The game adds the emoji screen.                                         | [Assembly](characters/assembly.webp)                                                                                                              |
| [Dummy](characters/Dummy.blend)            | Seven parts instanced around the ragdoll joints. Linked opposite limbs preview the stance.                  | [Assembly](characters/assembly.webp)                                                                                                              |
| [Screen mount](fixtures/ScreenMount.blend) | Shared ring, fork, shaft and swivel halves with a simplified ring for distance and physics                  | [Assembly](fixtures/screen-mount.webp) · [Lab and range](fixtures/screen-mount-fit.webp)                                                          |
| [Vesper](vesper-32/Vesper-K32.blend)       | Separate rig with a sliding bolt, trigger and magazine                                                      | [Export and fit checks](../docs/weapon-modeling.md)                                                                                               |

The side views compare detailed geometry with the distant version. Held views read left to right through ready, recoil or bolt travel, reload and recovery. Rows use 50°, 65° and 100° vertical fields of view. The [B-36 firing preview](weapons/drahov-recoil.webp) also shows the rearward kick and automatic bolt cycle.

## Export the GLBs

Run from the repository root after installing the project dependencies. The exporter uses Blender's bundled glTF add-on and the local gltfpack CLI. The screen mount, Raven, Kestrel, Dragon and Drahov B-36 were exported with Blender 5.3.1. The other assets were exported with Blender 4.3.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/export-models.py
npm test -- models.test ravenSlide.test kestrel.test revolver.test dragon.test drahov.test rifleReload.test Guns.test avatar.test experiment.test
```

To export just the screen mount, append `-- fixtures/ScreenMount` to the Blender command. The saved pose fits the range counter. Rotate pivots 20 and 80 about local X for tilt and pivot 50 about local Z for swivel. The game keeps the 630 mm rings and hardware at their authored size and extends the straight shafts for the taller lab mounts.

- Follow the [surface and reflection checks](../docs/weapon-modeling.md#control-reflections-before-export) when editing a weapon. Both exporters derive corner normals from the evaluated geometry. Use `--surfaces` to save the proposed patches in the master.
- Parent each surface to the empty with the appropriate `part` property. Keep animation origins in sync with the game. Empty part names mark preview copies.
- For the Kestrel, append `-- weapons/Kestrel` to export ten meshes and two empty nodes marked `socket`. Keep the sockets in root space. Repack the lossless WebPs in the source before export. Keep the 2048² normal, 1024² colour and 1024² [packed surface map](../docs/weapons/hadley-kestrel.md#blender-source-and-export) with specular intensity in alpha. The exporter copies the three images beside the GLB. The fit study and construction stock stay in Blender.
- Give the mesh object a `purpose`. Use the active linear vertex colour layer and keep UVs within the intended area of each weapon’s finish atlas. The [B-36](../docs/weapons/drahov-b36.md#model-and-camera-checks) has a dedicated atlas. In Blender, the first strip is at the top. The glTF exporter flips V. Check the exported roughness and metalness on the actual mesh.
- The [Raven](../docs/weapons/hadley-raven.md#model-and-finish), Kestrel, Dragon and B-36 each use an authored `Distant` assembly. Keep the rigid root in the resting pose. The exporter rounds weapon normals to steps of 1/32,768 before lossless meshopt compression. Positions, sockets, UVs and vertex colours retain their input precision. Inspect the assembled result from both sides. Held copies always keep the detailed mesh. Other copies switch to the simpler mesh at seven metres and back inside six.
- The [Dragon](../docs/weapons/brasa-dragon.md#finish-and-markings) has its own UV layout. Keep both packed WebP images in sync with the files beside the GLB. The mesh exporter skips materials. If you repaint the images, save the updated WebPs and repack them in Blender. Check the [size of markings](../docs/weapon-modeling.md#marking-scale) on the export.
- Commit the source and the compressed GLB together. Review the exported mesh with the game materials. The tests cover joint movement, bounds, normals, opacity and triangle budgets.

Keep dynamic surfaces such as torn plywood, basketball seams, scoreboard text and player emoji in their feature modules. They depend on gameplay state, scale or shader parameters.
