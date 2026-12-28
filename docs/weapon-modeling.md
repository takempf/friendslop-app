# Modeling a first- and third-person weapon

## From backstory to blockout

Start a new design or redesign with [weapon concepting](../.agents/skills/game-weapon-concepting/SKILL.md). Complete the [weapon brief](weapons/brief-template.md) before sketching. Carry the maker's history, the user's problem, the era and the way the weapon works into the studies. For an existing design, use its brief and revisit decisions affected by the change.

1. **Compare alternatives.** Put several black silhouettes at the same scale beside the game's other weapons. Vary mass, length and the shapes of openings around the grip, brace or housing. Compare from the side, top and rear with all markings hidden. Explain which option best serves the user and what it sacrifices.
2. **Compose the player's view.** Before detailing, project the chosen blockout using the [held poses](../src/games/firingRange/weapons/gunPose.ts) and [field of view settings](../src/engine/rendering/settings.ts). Compare the full frame at ready, during the main action, at maximum reload travel and on return. Check the default and both FOV limits. Identify the dominant surfaces, what changed on screen and which cues remain visible at game resolution. If the important motion leaves the frame, revise the pose or demonstrate how another cue communicates it.
3. **Check the assembly in grey.** Review primary masses and empty space first. Then inspect the secondary forms that join them. At an important junction, follow a shell around a corner, see what supports it and find the edge where it seats. Look for thickness, a change in depth and a believable shadow. If the assembly depends on outlined panels or tiny fasteners to look connected, revisit that junction before adding fine detail. Prefer [one unified form](weapon-manufacturing.md#unified-forms-before-added-parts) with detail cut into it.
4. **Plan how it was made and finished.** Write the [parts plan](weapon-manufacturing.md#write-a-parts-plan-first) and use it to choose edges, corners, seams and wall thickness. Place the major material samples under the same light. For each, identify the substrate, manufacturing process, finish, condition and likely contact areas. Mark where detail should cluster and where a broad uninterrupted surface helps the eye. Verify the composition with and without colour.

For examples from the [reference collection](https://www.artstation.com/takempf/collections/3457063), compare the openings in [RAILTECH MASS-7](https://www.artstation.com/artwork/rAAGQ6) and [AGMP](https://www.artstation.com/artwork/kNaz9A). Study the nested edges in [R-4 Hyena](https://www.artstation.com/artwork/La2kzk), the contrast between smooth and stippled surfaces on the [M&P9](https://www.artstation.com/artwork/2836Ba), and the rear and action views on the [Burya sheet](https://www.artstation.com/artwork/q9YvqP).

## 1. Make the shape believable

Apply the checks that fit the chosen concept. For a different supply or recovery system, use its visible storage, handling and state changes in place of the magazine checks.

1. **Set scale and axes.** Block out the dominant silhouette against the avatar, the other weapons and the pickup stand. Mark the viewing end, muzzle, centreline and hand positions. In the game +Y is up, −Z points forward and one world unit is a metre. Check scale and axes again after export.
2. **Establish the major masses.** Draw the upper housing, supporting lower frame, muzzle surround, grip, guard and magazine as a side silhouette. Include a fore-end and stock when the design calls for them. Check the widths from above and the amount of screen occupied from behind. A side profile alone can hide a flat grip or a massive stock.
3. **Start at the palm.** Shape a rounded rectangle in cross section with a narrower neck below the rear overhang, a thumb recess, a gentle palm swell and a small flare at the heel. Sweep the backstrap along the wrist angle. Leave room for the knuckles under the guard. Fit surface panels to the changing width. Wrap the finger tread around the corners. Put finer stipple against the palm and leave the thumb saddle smooth.
4. **Place the trigger relative to the index finger.** It should hang from the frame just ahead of the grip, centred across the weapon. Curve the face toward the fingertip. Leave visible daylight ahead of and below the tip, including at full pull. Give the guard a continuous inner wall and enough thickness to read from either side.
5. **Account for the other hand.** Give the support hand a distinct textured landing area behind the muzzle. Keep it clear of the controls, moving parts and magazine path. If there is a stock, connect it visibly to the frame and turn the pad toward the shoulder. Check the cheek and camera have space above it.
6. **Prove the magazine has room.** Check the game’s loaded count and whether it defines a complete cartridge. An ejected case alone gives only a partial reference. Record any assumptions. Use one simple volume per round in a hidden collection, check containment in two views and test the magazine against the surrounding geometry throughout a reload. Account for how far it extends above the grip.
7. **Resolve the magazine and controls.** Choose a single magazine location. Match the well, protruding body and floorplate angles. Check the empty opening, removal path and return pose. Place the release beside the well. If the design has a selector, check thumb reach. Give the moving handle a clear track and check the ejection opening on the opposite side.
8. **Check the front and rear views.** Centre the muzzle effect on a recessed opening with a readable rim. Align the front post through the rear notch or window and keep the channel clear of rails, controls and the stock. Check this axis separately from the offset gameplay camera.
9. **Show how surfaces meet.** Use large radii on molded shells, tighter highlights on machined edges and softer breaks on rubber. Terminate seams at actual panel boundaries. Put hardware at attachments. Inspect back faces, undersides, silhouettes and moving joints for gaps, floating parts, coplanar flicker and paper-thin edges.
10. **Check the identity at three distances.** At a distance, recognise the class and silhouette. At arm's length, recognise the maker and see where the main assemblies meet. Up close, find evidence of manufacture and use. Save the smallest details for places that reward inspection.

### What makes it recognisable?

1. **Use the maker's history.** Take a decision from the [manufacturer record](weapons/manufacturers/) and show how this particular model inherits or breaks with it. A rolled shoulder might reappear in a smaller control surround. A company that switched from cast housings to folded sheet might retain the old profile with a different edge and seam.
2. **Shape the highlights.** Move a long light across the bare model. If a broad face goes from dull to white all at once, test a shallow crown or a changing edge radius. Watch the profile, hand contacts and sight picture while adjusting it. Keep lighting changes that need to survive distance in the geometry.
3. **Separate the markings by audience.** Give the rack sign or HUD the model name and any information players need at a glance. Put service marks on the relevant cover and control labels near the hand using them. Check direction and mirroring from the reader's viewpoint. Only label modes the design actually has.
4. **Show how each surface was made and used.** Build broad variations in slope or polish, then local roughness changes and fine grain. Follow the brush direction on metal and mold pattern on rubber. Compare the clean finish with the object's history. A handled pad may polish while the sheltered recess beside it stays matte. Avoid uniform damage across unrelated materials. Look for harsh noise, repeating patterns and sparkle as the camera moves.

### Metal finishes

Start metals from the [measured linear reflectance table](../src/assets/models/weapons/metals.ts) and its [sources and calibration notes](./weapons/hadley-kestrel.md#measured-metal-finishes). Name the substrate and any film. Keep metalness at one on conductors, zero on rubber and paint. Mix exposed and oxidised reflectance in linear light. Cut brushing, stamps and contact polish into normals and roughness. Share alloy values across both mesh distances, live rounds and ejected cases. Verify the decoded maps times vertex tint. Compare the same pose turned toward the light and away, including the game’s tone mapping. Count direct area lights once when building an HDR reflection probe.

### Marking scale

Start with a bare surface or a single small manufacturer's stamp. These are art targets for a life-size game prop. Measure the visible ink, engraving or relief on the final mesh after scaling. For words, measure the height of a flat-topped capital such as H. Font point size and texture padding give misleading measurements.

| Mark on the weapon                                            | Target size                                   |
| ------------------------------------------------------------- | --------------------------------------------- |
| Control legend, warning, serial, service label or other words | 1–2 mm capital height                         |
| Maker's name or short inventory code                          | 2–3 mm capital height                         |
| Logo, symbol or inspection seal                               | 3–5 mm on the longest side                    |
| Small printed decal or adhesive label                         | About 6 × 15 mm overall, with 1–2 mm capitals |

For example, a 2.4 mm stamp measures 0.0024 game units. On a panel spanning 100 mm in 500 texture pixels, that gives 12 pixels of capital height. Check the actual UV scale on the marked face. Keep strokes restrained in contrast and let the underlying finish show through. Record a specific reason in the brief for larger graphics.

Inspect the export close up for reversed letters, clipping and floating edges. At ready, during reload and on the rack, the mark can be too small to read. Let it fade through filtering or omit it from the distant mesh if it sparkles. Keep functional sight cues and live indicators clear at their intended viewing distances.

### Does each part have a job in the game world?

Review groups of parts before adding detail and again before export. Start with a plain silhouette, then restore one group at a time. Ask these questions on both sides of the prop and from the player's camera.

- **Who uses it, and when?** Name the hand contact, attachment, protection, movement, maker identity or story detail it provides. Point to the surface it touches or the action it supports. A convincing reason should explain the placement, shape and material.
- **What changes if it disappears?** Hide the part and compare the same pose at gameplay size. If another part already does that job, try combining them. If the object loses character, try a quieter version. If nothing changes at any intended viewing distance, remove the part and its associated seams, hardware and labels.
- **Does the visible detail tell the truth?** Trace a seam to a joint, a fastener to a mount and a control to an action in the fiction. A static control can explain a character's gesture. A light that promises live feedback needs a state to follow.
- **Who needs to read this mark?** Identify the message, viewing distance and reason for its contrast. Keep markings that meet the brief. A repeated logo, unreadable warning or decorative scale needs a specific justification.
- **Did the edit leave anything behind?** Look for empty recesses, floating hardware, hidden indicators and coincident faces in grazing light. Check the simplified mesh and replay the actions that reveal covered surfaces.

## 2. Make it work in the game

1. **Establish budgets with the target scene.** Count triangles after bevels and triangulation, vertex splits, material passes, texture bytes, shadows and simultaneous copies. Set separate near and distant targets before detailing. Spend near triangles on the rear, top, openings and moving silhouettes. Remove subpixel fasteners and grooves first.
2. **Plan the rig.** Keep one root at the held pose. Batch fixed parts. Give each independent motion a named mesh or bone, a local pivot, a rest transform and travel limits. Mark both hand contacts for a hand rig, plus muzzle flash, casing, sound and attachment origins. Keep the mesh scale and pivot identical across levels of detail.
3. **Build and clean the mesh.** Model actual openings and surfaces exposed during animation. Check winding, zero-area faces, normal lengths and hard edges. Keep designed planar areas free of accidental shading gradients. Carry smooth normals across intentional crowns. Use bevels where a highlight has to survive motion. Inspect the simplified silhouette against the detailed one from the front, rear and both sides.
4. **Choose the surface workflow.** Separate coated metal, exposed metal, polymer, rubber and paint through colour, roughness and metalness. Keep base colour in sRGB and data maps linear. Make aiming and state cues distinguishable from decorative colour. Check values in shadow, in direct light and at grazing angles. Anchor grain to the moving part. Compare the exported finish with the authoring scene and check the result as detail levels change.
5. **Prepare UVs and normals.** Keep texel density consistent on visible faces. Pad atlas islands and check seams at grazing angles. For baked tangent-space normals, triangulate before baking, match the runtime tangent basis, check the green channel and inspect mip levels. For procedural finishes, use modest height relief for grain and model larger grooves. Avoid applying the same relief twice.
6. **Time the actions.** Pose pickup, ready, aim, locomotion, sprint, fire, recovery, reload and drop. Check the shortest firing interval. Match flash, recoil, cycling, ejection, magazine seating, sound and ammunition updates to the simulation. Test interrupted actions, empty and partial reloads, ownership changes, late packets and different frame rates.
7. **Review both cameras.** In first person check the near plane, reticle clearance, dominant rear surfaces, aspect ratios and FOV extremes through each action. In third person check hand contact where hands exist, shoulder clearance, lighting, shadow, recognisability and the timing of remote effects. Inspect the rack and a dropped prop too.
8. **Integrate and verify.** Use simple collision bounds around the resting assembly. Test the floor, rack, wall clearance, pickup outline and effect origins. Share immutable geometry and textures, keep transforms per instance, avoid per-frame allocations and dispose resources on teardown. Render the actual asset, record the counts and keep regression tests for geometry and timing.

### Control reflections before export

A tiny bevel can bend the reflection across a whole flat panel. Pinning the panel alone can leave a bright seam on the next face. Treat the **two borders of a bevel separately**. Each rail takes its own neighbour’s normal. Check that the highlight travels steadily across the strip and stays straight along a straight run. A flat machined chamfer has its own normal. A loft that flows into a plane shares the plane tangent at the join.

The [shared pass](../scripts/weapon_surfaces.py) starts from evaluated geometry each time. It finds flat patches, circular walls, surfaces of revolution and repeated sections. A flat needs real boundaries all around to be an independent plane. If the section bends away smoothly, continue the loft through the flat and share the tangent across the border, including across UV seams. Keep the support rows along the turn. Use `fair_radius` in millimetres only for local averaging on unreferenced lofts.

**Look one section farther in both directions.** A flat quad can be a station on a curve, even when it covers a large area. If the sections on either side keep turning the same way, carry the highlight through it. Keep the tangent fixed only where the curve ends in a real land. Where two lands meet below 20°, mark a deliberate machined break with Blender’s Mark Sharp or give the turn a strip. Leave a moulded roll smooth. Set `surface_roll` to 35° or more on soft shoulders that continue the section across narrower bands.

For a compound skin, fit a smooth reference to the accepted shape away from slots and edge strips. See **Construction • fairing references** in Kestrel. Each hidden mesh is a cubic B-spline control net. Edit local X only. Keep a regular Y,Z grid in vertex order with Z varying fastest, at least one spare row around the sample area and no parent. The reference object's `columns` gives the Z count and `side` gives the outward sign (±1). On the game object, point `reference_1` at the first net and set the integer face attribute `surface_ref` to 1 there. Continue numbering for other regions. Leave strips at zero. Use one net across a smooth opening surround. Export samples its gradient in part space before combining meshes, so changing a diagonal cannot change the reference tangent at a corner.

Run either command from the project root. Adding `--surfaces` **saves the Blender master** with updated proposals. Omit that flag for a normal export. New faces get proposals automatically.

```sh
blender -b --factory-startup --python-exit-code 1 --python scripts/export-models.py -- --surfaces weapons/Raven
blender -b --factory-startup --python-exit-code 1 --python scripts/export-vesper.py -- --surfaces
```

Inspect the reported faces in Blender’s Spreadsheet. Select by `surface_patch` within the mesh. This ID can change when you edit. Check `surface_kind` and set `surface_override` only where needed. Use 0 for automatic, 1 for a plane, 2 for a circular wall, 3 for a straight extrusion and 4 for a free loft or bevel. Use 4 to protect a shallow crown. The solver also assigns 5 for a flat tangent within a loft and 6 for a turned taper. Resolve conflicting constraints before exporting.

A tapered cartridge can look like twelve flat panels if each facet wins its own plane normal. Follow parallel chords around both ends of the band. Matching arcs share a tangent around the axis. Blend adjacent profile slopes through a smooth nose and keep actual shoulders distinct. For a rounded transition such as a rubber pad, add support rows and set the face integer `surface_roll` to the maximum turn in degrees the strip should bridge. Zero uses the default of about 29°. Higher values allow the strip to reach its neighbours while preserving locked tangents. Use a loft override on a strip that would otherwise lock as a separate plane.

For a constant section such as a guard bow, set the integer face attribute `surface_sweep` along the straight direction in Blender part space (1 for X, 2 for Y, 3 for Z, 0 for automatic). The solver takes the normal from the cross section, preserves locked rails and excludes end caps. Use `surface_ref` instead when the section changes. The edge integer `profile_break` identifies reviewed features. Read the matching `profile_<number>` property on the object for the reason. These labels have no effect on shading or tests.

Review turns above 20°, aspect ratios above 20:1 and alternate diagonal crossings that change an interpolated normal by more than 1° independently. Lock the better diagonal before baking. At 1080p aim for contour error within half a pixel on sights, drum, slide, hammer and muzzle, one pixel elsewhere. Check portrait and distance transitions too. On the assembled gun, compare two wide stripe directions with maps off, then sweep a broad light across the mapped finish in ready, aim and reload. Keep the turned rear drum effect.

### Check both levels after export

Run `npm test -- weaponTopology` on the shipped meshes. The [test](../src/games/firingRange/weapons/weaponTopology.test.ts) welds positions to 1 µm for edge pairing and checks the actual corner normals. It flags triangles below 0.00001 mm², repeated directed edges, unexpected boundaries and normals more than 72° from a face. For triangles longer than 30 times their altitude it also flags normal changes above 45° on every edge at least half the longest. This distinguishes a fold from a long straight bevel. Inspect the remaining curves with a reflected stripe and the game finish.

The test reconstructs broad lands and regular straight circular walls from decoded positions at both levels. Plane error and export drift each have a 0.1° limit for GLBs and 0.40° for Vesper’s signed bytes. Wall inclination and drift must stay within 1°. On three consecutive regular sectors, check both rims for equal spacing, even when their radii differ. Adjacent normals must agree within 1° and stay perpendicular to the circumferential tangent within 1°. The ring check starts above six sectors per revolution to preserve hex sockets. Verify export drift separately by matching oriented triangle corners against evaluated normals. Inspect interrupted arcs, short bevels and shallow crowns visually. Isolate small moving parts under two light angles, then inspect them in reload poses. Check the distant assembly at the switch distance. Keep packed image paths relative to the master.

Check **paint registration** before welding. A single corner from another UV chart can pull an unrelated stamp across a whole face. Transfer UVs per loop within the original chart. Keep separate corners on both sides of every seam, even where normals agree. Split a face in the master if a seam passes through it. On a smooth edge with one extra point for a seam, set the integer edge attribute `surface_subdivision` to 1 on both halves to interpolate the original endpoint normals. Clear it before bending or sharpening that edge. Raven’s chassis and Dragon’s pad keep their editable bevels in **Construction • before atlas seams**.

The topology test checks all three decoded UVs against the atlas regions and repeating finish strips at both levels, including the drum and flute wraps. Update those boundaries when repacking. A complete face can still land in the wrong chart. Compare visible points against the accepted export on the same six axis grids. Flag UV shifts above 0.004 and compare the texels they read. At a flagged seam check which part the ray hit. Review the assembled Finish B views at full size from all six directions plus low front and low rear. Enlarge any suspicious patch and trace its corners in the master.

Check the **borders** in the same test. For a turn up to 20° with at least 0.5 mm² on each side, either endpoint fails if the normals jump more than the larger of 6° and 1.5 times the turn plus 3°. At 4 mm² or larger a triangle must stay within 15° of its face direction unless two corner normals span the tilt and their bisector is within 15° of the face. This is a proxy for a turning strip. Inspect the rail directions and any abrupt tone change at full resolution in the mapped views, especially near the sights and the edges of the frame. A chart boundary can show up even with correct normals.

Check gentle turns even when the normal jump is smaller than the geometric turn. The test pairs opposite borders with enough surface beyond both rails to continue the bend. A split over 1° along the whole border fails on a gentle bend. Where both turns exceed 2°, a station with every corner within 0.5° of its own face can also reveal a locked flat. Inspect isolated ends at three-way joins separately.

**Review the assembled export at full size beside the previous release.** Use plain clay with a distinct highlight. Show rear, rear high, rear low, top, bottom, front three-quarter, left and right. Frame the front and stock halves of long guns separately. Repeat rear and rear high with the game finish. Look down each grip strap and across the comb and underside. A rectangular highlight can disappear entirely in profile.

Compare the underside, low front and low rear in clay and the game finish. For each part at both levels, project both releases onto the same grid from all six axis directions. Compare the residuals after fitting a quadratic to each small window of normals. Trace each increase to the actual geometry, including overlapping parts. Inspect the entire highlight along every long flat for slow twist that a local fit can miss. At a narrow curved edge, check that each diagonal joins adjacent stations without folding the strip.

Check the normals between stations as well as at the corners. One test casts parallel rays across the Kestrel barrel transition, both palm swells and the two rifle stocks. It compares the change in unit normal per millimetre on successive spans, in degrees/mm for small turns. Test each smooth run separately from any hard break. A straight bevel can pass a triangle check and still pull a zigzag highlight across a flat side.

For Kestrel, the test also samples each side of the near body on a 0.25 mm grid. It removes a quadratic trend in 6 mm windows ahead of the cylinder and around the shield, skipping depth steps and real folds. Keep the mean residual in each region at or below 0.15°. Compare both sides with the previous finish at full size. Check the rear chamfer again from the player camera.

When reworking a loft, fit its longitudinal curves and cross sections before sampling new rings. Derive normals from the two tangents and retain the chosen quad diagonals through export. Use the same chart for each new corner. Inspect the UV seams, projected outlines and contact faces at both ends of the run. Compare identical reflected stripes on the decoded meshes. A cleaner edit cage alone cannot demonstrate smoother shading.

| Weapon      | Near triangles | Near vertices | Distant triangles | Distant vertices | Mesh bytes |
| ----------- | -------------: | ------------: | ----------------: | ---------------: | ---------: |
| Kestrel     |         19,998 |        21,250 |             2,496 |            3,485 |    474,648 |
| Raven       |         19,998 |        16,606 |             2,174 |            2,392 |    392,736 |
| Drahov B-36 |         19,291 |        18,835 |             2,320 |            3,034 |    456,108 |
| Dragon      |         19,394 |        23,087 |             2,448 |            4,170 |    581,620 |
| Vesper K32  |         15,646 |        18,382 |             3,158 |            3,132 |    328,204 |

Each column counts unique exported parts, including spare ammunition and loading tools once each. Mesh bytes include both levels and exclude separate texture files. A repeated part can cost several draws in play.

## 3. Vesper K32

[Model brief](weapons/vesper-k32.md) · [Manufacturer history](weapons/manufacturers/vesper.md)

[Editable Blender source](../art/vesper-32/Vesper-K32.blend) · [Form and finish](../art/vesper-32/Vesper-K32.webp) · [Finish and markings](../art/vesper-32/details.webp) · [Magazine cutaway](../art/vesper-32/magazine-fit.webp)

The Vesper occupies the existing Machine Pistol slot (`cmp150`) in the range and lab. Its flat graphite sides meet a shallow transverse crown over the receiver and sight bridge. The open brace and the grip’s narrow neck and palm swell give the lower half its silhouette.

### Design review

Select a visible mesh in Blender and open **Object Properties → Custom Properties → purpose** to see its role. These notes cover both function and visual identity. Only the trigger, bolt group and magazine move independently in the game.

| Area                   | In-world purpose                                                                                                  | Design decision                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Housing and cheek rest | Vesper signs the stock. The front shell identifies the model and series.                                          | One split-wing V echoes the palm chevrons and the tapered teal inlay. The broad side panels stay quiet.                                                      |
| Sight bridge and cover | The bridge carries the front sight. The curved service cover closes the rear housing.                             | The crown rolls a reflection across the top in first person. The service legend faces the rear screws. Bright cyan distinguishes the three sight references. |
| Sliding cover          | Its movement exposes the opening beside the casing effect.                                                        | The cheek pad ends before the opening. EJECT remains on the fixed frame. Orange paint travels with the handle on the opposite side.                          |
| Hand contacts          | The support hand rests on the rubber fore-end. Rounded ribs and side chevrons give the fingers and palm purchase. | The contact surfaces have stronger grain than the metal. The palm stays clear of hardware.                                                                   |
| Magazine and controls  | The recessed thumb button identifies the release. Pinch pads separate the exposed shoe from the grip.             | MAG sits above the button. The K32 has no mode selector, so there is no mode legend.                                                                         |
| Shoulder and brace     | The cheek and shoulder pads cushion contact. A gusset reinforces the bend in the open brace.                      | A change to blue steel picks out the reinforcement without another graphic.                                                                                  |

### Check the grip in Blender

The [weapon definition](../src/gameplay/equipment/weapons.ts) specifies 32 rounds. The [flight model](../src/games/firingRange/ballistics/ballistics.ts) has no cartridge dimensions. I used the widest part of the [brass effect](../src/games/firingRange/weapons/casings.ts) as a visual reference for the guide diameter (9.9 mm) and assumed a 27 mm overall length for the fictional game round. The 32 guides occupy two columns of 16. This is a visual volume check. The shape leaves out internal operating parts.

- At frame 1, enable the **Fit study** collection in the Outliner and use X-ray to see the guides inside the grip and lower receiver. Only the magazine base projects below the grip.
- Scrub to frame 3 for the trigger and bolt motion. The reload starts at frame 30, clears the grip at frame 87 and seats at frame 131. The timeline runs at 120 fps.
- The grip and magazine retain live Boolean cutouts. The backing cutters give the control frame and shoe a separate inner surface. Keep the primary clearance guides intact. The 24 tread strips and two traction inlays have 764 intentional perimeter edges over a closed grip. The screw barrels shade smoothly with a hard boundary at the head. Keep the **Construction** collection available for those modifiers. The hand and effect anchors are empties in **Actions**.

### Export and test

Blender uses broad bump variation, directional grain on brushed metal, fine stipple on rubber and local variation in roughness. The game approximates this with a shared texture generated from the exported swatches. Red stores height, green stores roughness and blue stores metalness. An oblique projection in the rest pose keeps grain attached during movement. The texture uses mipmaps. The cover arch, grip ribs and palm chevrons are geometry.

First person keeps the detailed mesh. Other copies switch to a static assembly beyond 7 m and return to full detail within 6 m. The distant assembly retains the crown and drops the tiny markings.

| View                          | Triangles | Mesh draws per copy | Motion                                 |
| ----------------------------- | --------: | ------------------: | -------------------------------------- |
| First person and nearby world |    15,646 |                   4 | Fixed body, magazine, trigger and bolt |
| Distant world                 |     3,158 |                   1 | Rigid assembly                         |

The counts exclude shadows and effects. Moving pieces use the shot clock and a shared reload timestamp. Only the seated assembly contributes to the pickup collider.

Run from the repository root with Blender on the command path. The exporter reads the saved source and replaces `src/assets/models/weapons/vesper.bin`. It checks for missing purpose notes, checks the guides, samples each frame of magazine withdrawal and leaves the source unchanged. Mesh custom properties select the rigid part (`part`) and visibility (`lod` of 0 for Blender only, 1 for close views or 2 for both levels). The game uses matching trigger and magazine transforms in [automaticRig.ts](../src/games/firingRange/weapons/automaticRig.ts).

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/export-vesper.py
npm test -- src/games/firingRange src/gameplay/equipment/HeldClearance.test.ts src/gameplay/physicsPresentation.test.tsx
```
