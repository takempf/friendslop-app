# Hadley Match Kestrel .44 Magnum

## Who built it?

In the proposed [Hadley Match](manufacturers/hadley-match.md) history, the Worcester shop built this six-shot revolver for the travelling club that lent out the Raven. The continuous rubber grip follows the same palm pattern. Hadley gave the longer upper flats a dark satin oxide finish so a reflection across the top would leave the sight dots easy to pick out.

## Why did this model exist?

The league added a slow-fire event across the hall. The visitors wanted a steadier first shot on the long plates and a way to follow the cylinder between shots. The Kestrel trades the Raven’s eight shots for six and a longer pause between them.

## When and where does it belong?

The club still lends out this set in 2036. Its inventory number sits on the lower rail where a steward could read it at the bench. The grip and thumb controls show more use than the long barrel flats. A little soot survives at the front of the cylinder and around the muzzle after a morning on the range.

## How does it work in play?

The [six-shot Kestrel](../../src/gameplay/equipment/weapons.ts) fires once per press with at least 350 ms between shots. Standard aim, no alternate fire. Resting spread is 2.4 mm at one metre against the Raven’s 3.5 mm. Recoil impulse rises from 1.82 to 4.9. The 1.23 kg revolver launches a game projectile at 295 m/s with a 10.6 N·s prop impulse, between the Raven and the B-36. Plate scoring is standard. Spare ammunition is unlimited.

Press R or tap fire on empty. The hand drops, jerks left, then reverses to swing out the cylinder. The crane hits its stop at 0.50 s. Spent cases leave together at 0.867 s. With no spent brass, the hand goes straight to loading and saves 26 ticks (0.433 s).

- From empty, the speedloader lines up, pushes home, twists free and withdraws. All six rounds transfer together at the release (1.867 s with spent brass). Ready at 3.733 s.
- With live rounds left, each missing round takes 0.60 s and seats 0.40 s into its stroke. The cylinder turns to present the next empty chamber at the same spot. With extraction, add 2.50 s for the other beats. Two loose rounds take 3.70 s in total.
- Tap fire to finish the stroke in progress, close and return without spinning. With live rounds left, a press during opening can leave spent cases in place. An empty gun ignores the trigger until the speedloader is on its way, so it never closes unloaded. Once a round or loader is on the way, that insertion completes. If the drum is already spinning, it comes into alignment during the lift. Press again to shoot.
- The HUD counts seated live rounds only. The [action](../../src/gameplay/equipment/revolver.ts) tracks the next chamber, the continuous run of live rounds from it and the spent cases immediately behind it. The intervening chambers are empty. The [rig](../../src/games/firingRange/weapons/kestrel.ts) reads the same counts, phase, start time and seating flag on each peer. [Dropping the gun](../../src/games/firingRange/weapons/useGunBehavior.ts) cancels the motion and removes loose rounds. A new holder inherits the seated rounds, spent cases, chamber index and remaining firing delay.

Two range copies sit between the Dragon and Machine Pistol. A third sits beyond the B-36 in the lab. Equipment IDs 29–31 use the last gap before the challenge balls. The new stands are static. Equipment capacity stays at 59 and the base lab prop count stays at 239. Room version `world-v12` isolates clients with different equipment registries and stand colliders.

## Design studies

The supplied R8 views informed how the light moves over the flutes and how the brass contrasts with the dark centre of the cylinder. The Plasma studies suggested long upper planes and a swept heel. Pure keeps the frame, barrel facets, guard and square tail continuous. The H3 drum has six soft lobes and open flutes. The .44 has a stronger silhouette beside the frame than the smaller study. The C.I.P. .44 Rem. Mag. drawing informed the visible cartridge proportions only. All dimensions here describe the game art.

Both metal flanks taper from the recoil shield towards the tang and from the front of the frame towards the muzzle. The upper and lower lands draw in around the window. At a section 18 mm behind the grip origin, the metal narrows from 29.36 mm at cylinder height (+4 mm) to 26.97 mm at +12 mm and 23.20 mm at +24 mm, before the shoulder bevel. Check the slope from behind and in the portrait ready pose. The lower bevel returns to the original rubber seat. Preserve the bore, sight seats, swing axis and the inside of the hammer slot when editing the outer planes.

| Section                   | Station relative to the grip origin | Width in mm |
| ------------------------- | ----------------------------------- | ----------: |
| Frame below the window    | 31 mm forward                       |       29.53 |
| Strap above the window    | 31 mm forward                       |       23.93 |
| Shield through the middle | 4 mm back                           |       32.22 |
| Rear frame                | 42 mm back                          |       26.13 |
| Lower lug                 | 128 mm forward                      |       24.49 |
| Barrel near the muzzle    | 196 mm forward                      |       28.11 |
| Rubber palm swell         | Widest point                        |       42.98 |

The strap and the upper edge of the shield continue the slope of the rear cheeks on both meshes. Check from straight behind the sight for a projecting lip, then check the inside of the shield through a full index. The width at the cylinder axis and the rubber stock stay unchanged.

R14 carries the two R13 barrel flutes through the muzzle. The round rear ends stay clear of the window. From there the 8.24 mm wide, 1.55 mm deep section follows each tapered flat to the last 0.75 mm of the barrel. A polished edge break follows the scallop around the front face. The shortest distance on that face from a flute to the crown recess is 3.66 mm on either side. The bore, recess, front sight, closed top tracks, lug and lettering stay in place. The distant mesh repeats the outline with a simpler curve. The upper right atlas strip grades the polish over the lip and increases occlusion in the floor. The speedloader carrier and collar keep 48 samples around each exposed ring.

The lower mouth of the hammer slot has a short chamfer about 1 mm wide. It ends below the anti-glare grooves. A centred thumb relief gives the spur room as it comes back. It starts 9.56 mm wide against the 9.08 mm slot, reaches a depth of 0.92 mm measured normal to the rear sweep and fades out about 13 mm along that sweep from the slot. The lip and floor use a separate patch of the colour and ORM maps. The floor keeps the base oxide colour. Check the blind return with the hammer at 0 and −0.37 radians and through the arc. The relief stays inside the silhouette, so only the close mesh needs it.

These are visual changes. The game keeps its 1.23 kg mass, collision and pickup shapes, hold, recoil, stamina and reload timing. The closed near metal meshes total 313.62 cm³ for R13 and 313.28 cm³ for R14. That difference represents about 2.6 g at an assumed 7.85 g/cm³. This comparison excludes the stock, ammunition and loader, counts fitted parts separately and treats the art as solid steel. The model omits internal cavities.

The fluted cylinder stays 44.62 mm across in the closed pose and sweeps a 47.40 mm diameter. At 20 mm into the cylinder, the six chamber centres are 14.45 mm apart and the openings measure 11.794 mm across. That leaves 2.66 mm between openings and 3.35 mm along the radius towards a full lobe. The rim and round remain 13.06 mm wide and 40.89 mm long respectively.

The left side is the side facing the player. The milled crescent behind the cylinder reveals two case heads in the landscape ready pose while the opposite shoulder stays solid. The upper primer goes dark after one shot. The lower follows after the second. A third rim passes through view partway through indexing. This cue tells the player that the cylinder moved. The HUD gives the total.

The [ready hold](../../src/gameplay/equipment/weapons.ts) places the grip origin at (142, −137, −323) mm in view space before bore correction, with a clockwise 5° cant. On narrow screens the hand moves inward and slightly up. The cant stays at 5° at rest. At 1080 × 1945 the visible brass sits just left of the default Mode button. Depending on aspect and field of view, the frame can hide part of each case head. The [pose solver](../../src/games/firingRange/weapons/gunPose.ts) zeros the bore at target depth, compensates for drop and checks cover. Manual aim keeps the normal field of view.

The [hand](../../src/games/firingRange/weapons/handgunMotion.ts) drives back 31 mm in 11 ms. The wrist rolls and the muzzle arcs to the right. The hammer falls in 14 ms. Indexing begins at 31 ms and the cylinder settles against the stop at 154 ms.

The [return](../../src/games/firingRange/weapons/kestrelRecovery.ts) changes with each shot. The shot number varies the peak, the hold before descent (84–112 ms from ignition), the sideways hook and the final catch. The wrist starts correcting at 75 ms. The forearm follows 26 ms later with its own lateral sweep. The slower components run at 4.3, 4.85, 5.6 and 6.7 Hz, with a lighter tremor at 9.2 Hz. They build towards mid-recovery and fade with zero slope. Shot age sets the phase directly. Rendering an extra frame draws nothing from the kick or spread streams.

In six isolated shots at 65° vertical field of view with a 10 m target, the front sight climbs 231–244 px at 1920 × 1080 and 419–445 px at 1080 × 1945, including camera motion. The sight stays within 5% of the peak for at least two frames at 30 fps. In the 1080p view it remains 12–18 px high at 350 ms, dips 6–11 px below rest at 429–440 ms and settles within one pixel by 464 ms.

The [local view](../../src/engine/rendering/displayCamera.ts) tilts 1.38° up and rolls 0.29° clockwise, peaking at 18 ms and returning at 190 ms. The impulse is relative to the latest look direction on every frame. It never enters touch input, aiming, the projectile or network state. Both Reduce camera motion and the system reduced motion preference disable it.

At standard strength a shot costs 33% of the [arm reserve](../../src/games/firingRange/weapons/recoil.ts). Refill begins after 180 ms and restores 14.2 percentage points by the next legal press. The reserve just before firing determines the duration of that shot’s arc. A rested wrist recovers in 470 ms. For each quarter of the reserve missing, add 6% to that time. The tremor multiplier at ignition is (1 + 1.65 × missing fraction) divided by the square root of arm strength, capped at 3. Stronger arms also spend less reserve and absorb more of the initial impulse. The added corrections fade out by 500 ms even when the underlying tired-arm recovery lasts longer. Neither swapping weapons nor starting a reload resets stamina.

A fast follow-up inherits the remaining angle and hand movement of the previous shot, including its corrections. The [solver](../../src/games/firingRange/weapons/gunPose.ts) applies that motion to the zeroed grip before sampling the launch pose. Each new arc starts with zero displacement and velocity. The ring follows the centre of the cone at the zeroing depth. Pulling down moves the aim line underneath both arcs. The owner sends the held transform and the round’s muzzle position and velocity to peers. The tracer and projectile share that launch.

In a fixed 25 m test at standard strength, six shots 350 ms apart without compensation put the second shot an average of 0.81 m from centre and the sixth 2.65 m away. This averages 256 starting shot numbers with the same seeded kick and spread for each string. With 500, 700 or 1,000 ms between shots the six impact positions match the smooth recovery.

Both reloads start from the same low carry as the other guns. At 65° the hand drops 22 mm from ready at the original 323 mm reach. The wrist turns the open cylinder towards the eye on the left, keeping the work below the reticle. Even the eject stroke stays below ready. Loose rounds and the speedloader approach from the lower left, line up with the chamber mouths and push straight in. The wrist varies the reach, seat and index by chamber, without consuming gameplay randomness. After latching, a flick turns the closed cylinder once through six slowing detents. The visual rotation also carries the extractor and cases. The firing chamber never changes during reload.

The [SWING table](../../src/gameplay/equipment/revolver.ts) drives the hand, moving parts, transfer ticks, sounds and ready deadline. All times below are local to each phase at 60 ticks per second.

| Phase             | Duration | Marks in ticks                                                                   |
| ----------------- | -------: | -------------------------------------------------------------------------------- |
| Drop and open     |       38 | Drop 14, wind 21, swing starts 24, wrist snaps 27, pop 30, rebound 31            |
| Extract if spent  |       26 | Tilt and punch 10, cases clear 14, spring back 20                                |
| Each single round |       36 | Reach 8, align 15, push 19, seat 24, index 27–33                                 |
| Speedloader       |       74 | Present 13, align 25, drive 31, home 37, twist 42, release 48, pull 53, clear 61 |
| Close             |       22 | Wind 7, swing starts 10, snap 13, latch 15, frame jolt 16                        |
| Spin              |       48 | Flick 6–9, clicks 11, 15, 20, 26, 34 and 44                                      |
| Lift              |       16 | Follow through to ready                                                          |

The owner samples simulation time plus the frame preview. Peers use the existing phase and start fields. During an interrupted spin, `swingAt` dates the press and `reloadAt` dates the original spin so a peer can reconstruct the remaining turn. Neither timestamp survives a handoff.

### Spent brass

The star follows the rims for its 12 mm stroke on a full unload. On a partial unload it stays seated with the live rounds. In either case the spent cases travel 34 mm along the chamber axes. At the eject tick the [rig](../../src/games/firingRange/weapons/kestrel.ts) hands the same meshes to the [casing batch](../../src/games/firingRange/weapons/casings.ts) at 0.84 m/s. They travel another 15.12 mm straight back before the drum can index or the cases can tip.

The first nine simulation ticks (150 ms) follow the drawn gun. Over 30 ms the axial slide turns into a common drift towards the open side and a small outward speed (0.075–0.225 m/s) seeded by event ID and slot. The two upper chambers in the rolled pose use 43% of that outward speed and proportionally less tip rotation so even the highest case crests near release. Gravity starts 22 ms before detachment and continues through it. Adjacent chambers start 14.45 mm apart with 13.06 mm rims. Each case gains half its outward travel along the line joining the two centres. Until a case gains its full half-length, its maximum sideways tip displacement stays within that gain. Gravity and the common sideways motion move all six together. This keeps the initial 1.39 mm gap even during a turn.

At 1.017 s into the reload the brass leaves the gun with the tangent of each moving case centre plus its extraction velocity. The cases continue in world space under gravity and bounce off surfaces. The incoming tool and rounds start farther left and forward to clear the slower brass. If the gun swings back, a display-only clearance check keeps returning cases outside the gun and pushes grazing cases off the near side of the loader. Free cases do not collide with one another. The reload beats are unchanged.

All five guns use [BrassMotion](../../src/games/firingRange/weapons/brassMotion.ts) to combine player travel, eye rotation, hand motion relative to the eye and rotation about the grip at the port. It samples fixed steps after pickup and clearance. The turn window spans four ticks (67 ms). For the Kestrel the final two hand intervals give the tangent as the eject stroke settles. Cuts, missing ticks and changes of holder clear the history. Turn speed stops at 720°/s, hand and turn travel at 6 m/s, and total carry at 22 m/s including player motion. Cases inherit 55% of the angular velocity in addition to the seeded tumble.

The world-v12 shot and eject cues carry point velocity in `shooterVelocity` and optional world `angularVelocity`. A silent `firing-range-brass:v1` cue supplies the Kestrel’s actual grip transform and velocities nine ticks later because the player can turn during extraction. Its ID and transport sender match the eject cue. A receiver can predict from the initial cue and correct a late release before a bounce. Older clients ignore the new cue. No weapon state or gameplay depends on it.

## Grip fit

The stock keeps its full 107.7 mm height. A wrap around its upper section 37 mm below the origin measures about 144 mm. Around the 43 × 59 mm palm swell it measures 173 mm and near the heel it returns to 153 mm. The backstrap curves from 52 mm behind the origin under the tang to 81 mm at the heel swell, easing back to 77 mm near the butt.

For a scale check, the posed study uses one adult from the [ANSUR II public measurements](https://github.com/hkair/anthropometric-stats/tree/HEAD/data/ansur) with a 190 × 88 mm hand and 112 mm palm. The web sits about 34 mm below the bore and the straight reach from the top of the stock to the resting trigger face is about 72 mm. The guard opening is about 23 mm high at 25 mm forward. The middle finger wraps below the guard, leaving room for the other two fingers on the front strap. The game uses a held transform. The study hand is a separate visual reference and its finger poses are approximate.

## Finish and markings

The [manufacturing notes](../weapon-manufacturing.md) guide the placement of detail. The same slotted drive appears wherever a screw is visible. The small fasteners, witness marks and inspection stamp use the surface maps. None needs a separate draw.

| Location             | Job and surface treatment                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crane and lower rail | A flush screw retains the crane pivot. A small oil recess and two matching witness cuts pick out the moving joint.                                                                |
| Lockwork             | A slotted hammer pivot retainer and a plain trigger pin end sit on their respective axes. The release has a polished centre and darker knurl valleys.                             |
| Rear sight           | The recessed screw locks the sight to its seat. The five graduations give a centre reference. Fine horizontal grooves quiet the rear face around the sight dots.                  |
| Hammer channel       | Each shoulder has eight V grooves at 2.4 mm pitch along the curve. Crossed grooves leave a plain border on the thumb pad. The 4.68 mm tang seat is 0.27 mm deep.                  |
| Brass                | The same small recessed headstamp surrounds both primer types. The rims use 36 segments, the cups 28. The spent cup keeps the strike.                                             |
| Extractor            | A dark joint separates the moving star from the drum. Six raised ratchet ramps travel with it. Each rear chamber lip has 32 segments and a shallow 0.23 mm step.                  |
| Cylinder             | Short ticks index the chambers. Dark floors define the stops against the lightly polished turn line. Faint powder residue softens the highlights at the gap and crown.            |
| Grip and controls    | A recessed screw fixes the rubber stock to its core. The stipple falls away at the screw seat. The trigger and hammer spur catch narrower highlights at finger and thumb contact. |
| Identification       | The .44 MAGNUM legend has 2 mm capitals. The K 04271 serial uses 1.6 mm capitals beside a plain hollow inspection diamond. A soft brush runs along the milled flats.              |

## Blender source and export

Edit [Kestrel.blend](../../art/weapons/Kestrel.blend) at metre scale. The source is Pure .44 R14. Frame 1 is the closed export pose. Scrub 4–13 for indexing, 29–45 for swing, 54–84 for extraction and 150 for closure. The later frames show the mount fit study. These poses illustrate the game meshes. The action clock controls play. The carrier moves the spindle. The extractor follows the cylinder and lifts during full extraction. On partial reloads only the spent cases move. The spare cases, loader, stock, cutters and linked fit copies remain in their own collections.

The export objects retain the R14 outline and finish B. On `Contour • Pure billet`, follow the named vertex groups from the shoulder and underlug to the window, rocker, shield and guard. Both long flutes use ruled sections at the 154 mm station and follow the original trim paths at their ends. Match the three rows of fifteen points around each rounded flute stop. Carry the lug reference through the narrow underside return on both sides. Keep the upper shoulder fair across the taper. The side grids end at the original hard trims. Keep the seat, window interior, bore and mating surfaces fixed. Keep the paired muzzle setback faces on a common mirrored datum. Keep the two-segment round between the barrel side and lower land. Its width tapers from about 1 mm into the setback and crane return. Follow the swept return at the crane, the two support rows over the latch and the split shoulder above the grip. The guard follows a separate eight-point section through its bend. The frame contains 3,066 quads, 184 n-gons and 1,277 triangles, including the cut ends, inside faces and transitions between charts. The grip uses periodic cross sections and a separate heel return. Keep the UV boundaries and inspect both the support loops and the solved normals after moving a loop.

Check the heel from low behind the grip. Follow the highlight across the inner curve of the crane. The outer yoke has a marked break between its two machined flats.

On `H3 • Open flute`, six joined 60° sectors repeat around local Y. Each sector contributes 299 quads and 180 triangles. The stop collar separates the rim turn from the straight flute walls. Select the numbered flute groups to edit corresponding rings. Check the radial profile across the stop shoulders. Preserve the hard notch walls and chamber surfaces. Adjacent sectors share edge vertices and have individual UVs. Keep the master charts when propagating an edit. Both meshes have a final Triangulate modifier with fixed alternate diagonals. Leave it unapplied so the game triangles agree with the bake while the quad strips stay editable.

Run the [shared exporter](../../art/README.md#export-the-glbs) for `weapons/Kestrel`. It writes [Kestrel.glb](../../src/assets/models/weapons/Kestrel.glb) and copies the three packed lossless WebPs alongside it. Repack changed images under their existing names before exporting. The GLB takes 474,648 bytes and the maps take 661,976 bytes, for a combined 1,136,624 bytes. The three RGBA8 textures with full mip chains use about 32 MiB combined.

| Map    | Dimensions  | Contents                                                                                                                                                                           |
| ------ | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour | 1024 × 1024 | sRGB base reflectance and lettering. Use white vertex tint for oxide and steel. Rounding dark linear vertex colours to eight bits previously shifted the tail toward teal.         |
| Normal | 2048 × 2048 | Linear tangent normals. The grip shares its mould pattern across both sides with a separate patch opposite the screw. The calibre and serial have dedicated space for their edges. |
| ORM    | 1024 × 1024 | Linear occlusion, roughness, metalness and specular intensity in RGBA order. Preserve alpha as data. The rubber uses 0.48 specular intensity and the metal uses 1.                 |

All parts share the [material](../../src/games/firingRange/weapons/kestrelFinish.ts). Keep the normal map at full size for the moulded dimples and recessed slots. Its lettering has about 19–20 texels per mm of cap height, the drum about 7 and the sight 15–17. The case heads and hammer pad use about 16–18 normal texels per mm and the tang screw uses 23. The grooves, checkering, headstamp and screw slot are baked. The counterbore, ratchet and chamber seats are mesh detail. Keep the top bevel of the hammer lightly cut to limit flashing in motion. The two smaller maps use half that density on each axis. Mipmaps and 4× anisotropy filter the grooves at an angle.

## Measured metal finishes

[The metal table](../../src/assets/models/weapons/metals.ts) supplies linear sRGB reflectance at normal incidence to both the texture generator and runtime alloy lookup. These are optical inputs, not the final colour of a pixel. Integrate the spectral reflectance `((n−1)²+k²)/((n+1)²+k²)` against D65 and the CIE 1931 2° observer. Interpolate n and k to 1 nm samples from 380 to 780 nm, normalise to a white diffuser with Y = 1 and convert XYZ to linear sRGB. Values below are rounded. The underlying measurements are available from the [refractiveindex.info database](https://github.com/polyanskiy/refractiveindex.info-database).

| Surface                | Linear R, G, B   | Basis                                                                                                                                                              |
| ---------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Iron                   | .530, .513, .494 | [Johnson & Christy, 1974](https://doi.org/10.1103/PhysRevB.9.5056). Proxy for bare carbon steel.                                                                   |
| Austenitic stainless   | .669, .639, .598 | [Karlsson & Ribbing, 1982](https://doi.org/10.1063/1.331503). Digitised Avesta 832 MV, close to 316.                                                               |
| Cartridge brass        | .910, .778, .423 | [Querry, 1985, 70% Cu and 30% Zn](https://refractiveindex.info/?shelf=other&book=Cu-Zn&page=Querry-Cu70Zn30).                                                      |
| Light tarnish on brass | .900, .616, .164 | Modelled from the brass measurement and [SOPRA cuprite data](https://github.com/qpv-research-group/solcore5/blob/develop/solcore/material_data/SOPRA_DB/CU2O.MAT). |
| Nickel                 | .697, .641, .563 | [Johnson & Christy, 1974](https://doi.org/10.1103/PhysRevB.9.5056). Primer plating.                                                                                |
| Copper                 | .932, .623, .522 | [Johnson & Christy, 1972](https://doi.org/10.1103/PhysRevB.6.4370). Jacket.                                                                                        |
| Bulk magnetite         | .165, .162, .169 | [Querry, 1985, Fe₃O₄](https://refractiveindex.info/?shelf=main&book=Fe3O4&page=Querry).                                                                            |
| Blue oxide on iron     | .166, .184, .235 | Modelled from the iron and magnetite data above.                                                                                                                   |

Bluing is an absorbing film. For complex indices N = n + ik, the interface amplitudes are a = (1−Nfilm)/(1+Nfilm) and b = (Nfilm−Niron)/(Nfilm+Niron). Integrate the same way using |(a+bq)/(1+abq)|² with q = exp(4πi Nfilm d/λ). Average reflectance over a Gaussian distribution of d, here 460 ± 40 nm in 5 nm steps to four standard deviations. This chosen thickness produces one blue finish. Actual bluing varies with thickness, porosity and oil. A fixed RGB conductor approximates this stack without simulating angle-dependent interference.

For the brass, use the same film equation with Querry’s 70/30 brass as the substrate and SOPRA Cu₂O as the coating. Use one effective thickness of 6 nm. This is a finish choice for lightly aged brass. [Oxidation studies](https://pmc.ncbi.nlm.nih.gov/articles/PMC3587402/) show both zinc oxide and copper oxide on brass. Actual films are mixed and fresh oxide can be much thinner. Set `kestrelSurfaces.brass.finish` to `brass` to compare clean metal. The cool panels and ACES highlight compression can make clean brass look almost silver during loading.

Choose A, B or C when baking. The game ships B, satin graphite at perceptual roughness .32 with 68% dark oxide coverage over iron. A is polished blue at .149. C is satin stainless at .305. The satin stainless cylinder starts at .32 on the walls and .43 on the turned rear face. The drawn brass walls use .215, burnished heads .168, nickel .235 and copper .245. Roughness, edge polish, heat tint and oxide coverage are finish controls. Keep metalness at one through the wear gradient and zero on rubber and paint. Filtered boundaries can mix the two. Keep the direction of brushing in the master charts. Blend wear towards bare steel in linear light and encode colour once to sRGB.

The [generator](../../scripts/kestrel-finish.py) reads the packed Master images, which preserve the original wear, lathe, stamp and stock masks. To regenerate, use Node 26 and a Python 3 interpreter with NumPy and Pillow. Set PYTHON to its path if needed. Run these commands from the project root with Blender on PATH. The first command overwrites the three working images packed into the source. Only one finish ships.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/kestrel-finish.py -- B
blender -b --factory-startup --python-exit-code 1 --python scripts/export-models.py -- weapons/Kestrel
```

At load, resolve the existing GLB colour IDs to alloy F0 once, including the loader and distant mesh. The case-head chart is white under that tint. Its stamped relief and the slight roll at the rim live in normals, occlusion and roughness. The spent cup retains the recessed strike. Its case mouth alone samples the darker heat band. Ejected and seated cases share geometry, the three textures and the same physical material recipe.

Use the [reference nets](../weapon-modeling.md#control-reflections-before-export) in the hidden construction collection to fair the barrel shoulder, window, heel and lug. Each recoil shield takes a single gradient field across the entire face, including the centre. The hammer flanks have planar references. Keep the ejector floor separate and let the edge strips carry each turn. Check both sides under a moving strip, then check the rear chamfer in ready and aim. Keep the inscription, serial, thumb pad and satin graphite wear registered on the existing charts. Check the bullet nose, case rim and loader grip separately under a moving light during a reload. The cylinder face, extractor fingers, star and ratchet lands share a turned finish. Project the rear faces into the same chart at four texels/mm about (616, 632), with +X right and +Y up. A radial change in tangent normals sweeps the reflection around the axle. Broad bands of roughness soften it. The star’s parting line follows the mesh profile on both sides of the joint. Its occlusion attenuates bounce and its wider specular lobe breaks up direct panel reflections. Keep the two surfaces registered when editing the star. The inward-facing window, yoke and chamber walls use the recessed swatch with occlusion 60/255. Keep the surrounding steel exposed. Three applies specular occlusion to the indirect light. Direct panel highlights can still reach a recess.

Keep seven texels of padding around the stamped head at colour-map scale and twice that in the normal map. The bake folds local normal variance into roughness before filtering, with a floor on the roughness of polished edges. The tiny swatch for the drawn wall is smooth. Radial vertex normals carry the highlight through all twenty wall segments. The glancing reflections of the rim use a separate normal transition. Check small camera shifts at actual resolution. A sharp gap in the mesh can still flicker even with well-filtered maps.

The [indirect probe](../../src/world/summit/materials/metalProbe.ts) and area lights share the lighting work. At the firing line, the long diffuser already contributes directly through Three’s LTC area lights at 1.15. The static probe omits that direct footprint. It approximates the side strips, opening, wall wash and the reflection of the panels on the floor. Continuous angular falloffs replace abrupt boundaries at the counter, walls and floor. The floor picks up more light behind the player from the wider atrium. The indirect illumination stays close to neutral because the room tint and cooler direct lights are applied separately. These levels approximate the reference captures.

Three filters the linear 256 × 128 RGBA16F maps into world-aligned PMREMs with 64 px cube faces. One indoor map approximates the halls with their local lamp tint and live lights. A second map supplies outdoor sky and ground. It does not track the weather or time of day. The gun chooses by position. The instanced casing batch chooses by observer. Each source takes 256 KiB and each PMREM about 672 KiB when resident. There are no environment downloads or capture passes. Kestrel environment intensity is one. Other materials keep their original probe and calibration. Review both facing the panels and looking away using the same tone mapping.

### Phone budget since a54a55c

These are estimates for a phone. The CPU samples below are warm medians on an arm64 Mac under Node 26, excluding rendering, network, audio and the cost of contacts. Measure frame times on a handset before treating them as device timings.

| Work                                           | Frequency                             | CPU sample |
| ---------------------------------------------- | ------------------------------------- | ---------: |
| Record held transform in the four-slot history | Once per 60 Hz simulation step        |   0.022 µs |
| Compute the point velocity and spin            | On a shot, ejection or release        |    0.24 µs |
| Guide six cases and write instance matrices    | Per frame during the first nine ticks |     1.1 µs |
| Interpolate six free cases with gun clearance  | Per frame between physics steps       |     1.3 µs |
| Six free cases including one range sweep each  | One 60 Hz step plus draw preparation  |     4.2 µs |
| Full 48-case pool including one sweep each     | One 60 Hz step plus draw preparation  |      35 µs |

At 30 fps budget two swept intervals per frame for airborne brass. At 144 fps intermediate frames reuse the swept interval. Resting cases skip casts. The new history, guidance, clearance and projection math reuse fixed storage. Events allocate payloads and cases. Existing Rapier queries create temporary vector wrappers, contacts can allocate hit data and expiry removes entries. This is a code audit, not a whole-frame allocation profile.

The three texture sizes are unchanged at about 32 MiB with mips. Allow up to 1.81 MiB more GPU storage for both probe sources and filtered maps, plus transient filtering space. The two source arrays also occupy 512 KiB in JS. The gun keeps its physical shader and gains an indoor tint uniform, a mix and two RGB products in the room-light path. The instanced cases now use that same physical material and its colour, normal and packed ORM lookups instead of plain standard shading. The normal and occlusion detail is baked. There is no additional draw or live environment capture.

Burnishing follows exposed convex edges on the muzzle, front sight, strap, frame, guard, crane and cylinder window. The flute shoulders and turn line, latch, hammer and trigger have local contact polish. The [source](../../art/weapons/Kestrel.blend) uses the last four swatches in the existing atlas for graded oxide, bevel, spur and trigger finishes. The UVs select a grade along V. The tail uses palette slot 4 for a continuous falloff across both radii. On charted surfaces, distance to a convex edge and local contact determine the width and strength of the band. Lower roughness narrows the reflection. Loss of oxide coverage raises reflectance towards steel where contact is strongest. The lighter band remains visible when it reflects the dark horizon. Check against the dark horizon as well as the overhead lights. The broad flats, grip and protected recesses retain their finishes.

The [muzzle flash](../../src/games/firingRange/weapons/muzzleFlash.ts) peaks at 38, between the Raven’s 24 and the B-36’s 56, and fades over 44 ms. The room receives the full pulse. The [weapon material](../../src/games/firingRange/weapons/muzzleOcclusion.ts) projects the barrel and lower frame from the light to shade the cylinder, hammer channel and guard. The tapered muzzle projects a half-width of 13.9 mm at the muzzle plane. The blocker uses 13 mm to leave the outer bevel exposed. The front sight and crown catch a softer reflection. With the cylinder open, the narrow strip along the far side of the window shows the background through the frame.

The near asset contains 19,998 triangles across all unique parts. Straight runs of the cylinder share longer triangles to leave room for the new curves. With the repeated ammunition the model draws 21,426 triangles loaded, 21,690 with six spent cases and 22,370 with the loader and six fresh rounds. The 2,496-triangle distant assembly drops the fine lettering and moving parts. A slightly lighter oxide swatch on the distant frame compensates for the loss of small highlights at the switch. The local holder keeps full detail. Other copies switch out at seven metres and return inside six. The visible length of 278.83 mm centres the model on its stand. The effective length for inertia stays at 261 mm and mass at 1.23 kg, while `trackingDelayScale: 2` doubles the aim tracking delay to 105 ms.

Use the [export tests](../../src/games/firingRange/weapons/kestrel.test.ts) for winding, UVs, material channels, sockets, chamber state, visible primers and framing. Check the finish from the ready camera and at grazing angles. For a shimmer check, render 25 portrait frames at 1080 × 1945, translating the projection by 0.125 and 0.1 pixel per frame. Align the crops before measuring temporal variation in the shoulder cuts and hammer pad. Check the bright top bevel separately. The [input replays](../../src/games/firingRange/weapons/weaponReplay.test.tsx) cover movement, interrupted reloads, drops and transfers.

## Attachment proposal

The export includes two empty seats with named anchors in GLB root space. Each points local −Z toward the muzzle and +Y away from its seat. The lower anchor rolls 180° about the bore. The paired tracks and lock pockets are part of the frame. The fit dummies stay in the source file.

| Slot         | Anchor position in mm | Possible game accessory                                                         |
| ------------ | --------------------- | ------------------------------------------------------------------------------- |
| `MountTop`   | (0, 37.05, −94.70)    | A 1× dot for contrast or a short optic using the existing magnification control |
| `MountUnder` | (0, −9.95, −129.28)   | A balance weight or a training pointer                                          |

Check the swing, extraction, loader path, hand poses and sight picture again with any proposed accessory pair.

For a future selector, allow one option or none per slot while the gun is idle on its rack. Start bare. Have the equipment owner validate a requested pair against a per-slot allowlist, then checkpoint those two IDs together in the existing item game data. Keep the pair through drops and handoffs. Use bare slots for unknown values and reset. Store an optional versioned local preference to preselect the next request, never to overwrite the shared item. Review room compatibility when those IDs affect play. There are no accessory meshes, selection controls, saved settings or attachment effects in this version.
