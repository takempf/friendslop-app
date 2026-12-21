# Game models

Edit the Blender sources here. The lazy game scene loads the compact runtime meshes from [src/assets/models](../src/assets/models/). Each model uses metres, +Y up and −Z forward in the game. Blender uses +Z up. The exporter converts axes and writes each mesh relative to its pivot.

| Source                               | Runtime parts                                                                              | Review                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| [Falcon](weapons/Falcon.blend)       | Frame, slide and hammer, plus a single distant assembly                                    | [Sides](weapons/falcon9.webp) · [Held](weapons/falcon9-pose.webp) |
| [Dragon](weapons/Dragon.blend)       | Fixed body and a distant assembly                                                          | [Sides](weapons/dragon.webp) · [Held](weapons/dragon-pose.webp)   |
| [Courier](characters/Courier.blend)  | Player-tinted shell and fixed trim. The game adds the emoji screen.                        | [Assembly](characters/assembly.webp)                              |
| [Dummy](characters/Dummy.blend)      | Seven parts instanced around the ragdoll joints. Linked opposite limbs preview the stance. | [Assembly](characters/assembly.webp)                              |
| [Vesper](vesper-32/Vesper-K32.blend) | Separate rig with a sliding bolt, trigger and magazine                                     | [Export and fit checks](../docs/weapon-modeling.md)               |

The first four sources retain the original game's proportions and surface layouts. The side views compare detailed geometry on the left with the distant version on the right. Held views read left to right through ready, recoil, reload and recovery. Rows use 50°, 65° and 100° vertical fields of view.

## Export the four GLBs

Run from the repository root after installing the project dependencies. The exporter uses Blender's bundled glTF add-on and the local gltfpack CLI. These assets were exported with Blender 4.3.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/export-models.py
npm test -- models.test falconSlide.test Guns.test avatar.test experiment.test
```

- Parent each surface to the empty with the appropriate `part` property. Keep animation origins in sync with the game. Empty part names mark preview copies.
- Give the mesh object a `purpose`. Use the active linear vertex colour layer and keep UVs within the intended band of the [finish atlas](../src/games/firingRange/weapons/weaponMesh.ts). Preserve the band order when adding finishes.
- Set `distant` on each weapon surface that contributes to the resting silhouette. Its value is the fraction of triangles to keep. Inspect the assembled result from both sides. Held copies always keep the detailed mesh. Other copies switch to the simpler mesh at seven metres and back inside six.
- Commit the source and the compressed GLB together. Review the exported mesh with the game materials. The tests cover joint movement, bounds, normals, opacity and triangle budgets.

Keep dynamic surfaces such as torn plywood, basketball seams, scoreboard text and player emoji in their feature modules. They depend on gameplay state, scale or shader parameters.
