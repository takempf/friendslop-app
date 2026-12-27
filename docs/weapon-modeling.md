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
- The grip and magazine retain live Boolean cutouts. Keep the **Construction** collection available for those modifiers. The hand and effect anchors are empties in **Actions**.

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
