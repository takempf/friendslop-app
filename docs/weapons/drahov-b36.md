# Drahov B-36

Two rifles sit on the [Firing Range stand](../../art/weapons/drahov-rack.webp) between the pistol and the Dragon. A third sits between the Raven and the Kestrel on the Physics Lab rack. With the default controls, pick one up with **E**, aim with **right mouse** or **F**, fire with **left mouse** and reload with **R**.

> “We knew it could break the first plate. We built it for the second.”
>
> — [Drahov stand placard](../../src/games/firingRange/weapons/WeaponLabels.tsx)

![The B-36 in profile with the handle down and a five-round clip entering the open action](../../art/weapons/drahov-detail.webp)

## Who built it?

[Drahov](manufacturers/drahov.md), a fictional Czech arms maker in Ostrava. Its instrument cases had one deeply clipped corner. On the B-36 that cut runs down the fore-end and widens into a bright plane over the action. A round, polished bolt knob interrupts it just above the trigger. The change in polish makes the knob easy to follow as it rises.

## Why did this model exist?

Drahov's demonstration team loved what its old rifle did to the first plate. They hated moving it to the second. The company set up a standing trial with two plates and asked for the hardest hit its shooters could still place quickly. The team gave up sustained fire. They insisted on a clean view over the rifle as soon as the shot landed.

The wide action puts most of the apparent weight between the hands. The front tapers and a slim wrist sweeps into a full, dropped butt. The player can pick up the next plate while the bolt is still moving.

## When and where does it belong?

Grounded near future, 2036. The range has the travelling demonstrator after a season of trials. The long metal faces are clean. There is a rub at the heel from the transport case and the bolt knob has gone bright with handling. Low iron sights keep the long fore-end easy to follow during the dip. No wood, glowing displays or tall optic.

## How does it work in play?

The [weapon definition](../../src/gameplay/equipment/weapons.ts) gives the rifle five rounds in a fixed internal magazine and unlimited spare rounds. The HUD shows the loaded count throughout the [bolt cycle](../../src/gameplay/equipment/boltAction.ts). The rifle uses standard aim and has no secondary mode.

- **Fire.** Each press spends one round. The [B-36 kicks straight back](../../art/weapons/drahov-recoil.webp) as the muzzle rises. The stock travels 11.5 cm in 12 milliseconds. The shoulder absorbs the kick and the stock settles forward over the next 0.21 seconds. Holding the trigger fires only once.
- **Cycle.** The handle snaps up in 90 milliseconds. The bolt accelerates back over the next stroke, which takes 95 milliseconds. Half a second after the shot, the case leaves the rifle at its current position, even if the player has turned. The bolt drives forward in 120 milliseconds. The handle clicks down at 0.9 seconds. The fifth shot leaves the bolt open and the HUD reads 0.
- **Load from empty.** Press reload or tap fire. With the bolt open, the [full reload](../../art/weapons/drahov-reload.webp) takes 2.2 seconds.
- **Top off.** A partial reload takes 0.5 seconds to open, 0.4 seconds per round and 0.4 seconds to close. Request it during extraction to use the open bolt. If the handle is already moving forward, the rifle finishes closing before it reopens.
- **Interrupt.** Tap fire during a single insert to finish that round and close. Press again to shoot. Dropping cancels any pending transfer. The next player keeps every seated round and resumes any unfinished bolt motion.

### How does the full reload move?

| Time        | First-person movement                                                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–0.20 s    | The rifle dips quickly, leaving the front sight and fore-end in view.                                                                                    |
| 0.20–0.98 s | The stripper clip swings up from the left, slows as it squares with the opening and clicks into alignment at 0.80 seconds. A brief pause follows.        |
| 0.98–1.55 s | All five rounds seat in 120 milliseconds. As the stock dips, the strip lifts about 8 cm, tips over the raised handle and falls out of view on the right. |
| 1.55–1.90 s | The bolt drives forward in 125 milliseconds, hits the stop at 1.70 seconds and pauses with the handle raised.                                            |
| 1.90–2.20 s | The handle snaps down and clicks shut at 2 seconds. The sights settle back on aim.                                                                       |

### How large are the cartridges?

The game gives the B-36 no named caliber. The [revised cartridges](../../art/weapons/drahov-clip.webp) use the [C.I.P. .308 Winchester drawing](https://bobp.cip-bobp.org/uploads/tdcc/tab-i/tabical-en-page125.pdf) as a visual reference. The overall length stays at 70.3 mm. The shoulder sits farther back and more of the copper-coloured tip shows. The slimmer strip now covers all five case heads. The spent brass still uses the game's shared [casing effect](../../src/games/firingRange/weapons/casings.ts).

### What counts as a hard hit?

Each [range plate](../../src/games/firingRange/trials/trials.ts) has four health. A B-36 bullseye breaks a fresh plate in one shot. An outer hit deals two damage. Ring scores and hit sounds still reflect placement. A perfect run earns fewer points per plate because it takes fewer hits.

The B-36 delivers twice the Dragon's push to loose props. A direct hit can break a crate panel or leave a wider fracture in stone. The debris limit stays at six chunks. [Aim tracking delay](../../src/gameplay/equipment/HeldAim.ts) is 284 ms against the Dragon’s 124 ms (via `trackingDelayScale: 2`, keeping 3.8 kg mass and 1.16 m length). The handling test for a live session is to break the 20 m plate and turn to the moving 50 m plate before the closing click.

## Design studies

The supplied **Kar98k** photograph sets the outline. Keep the long fore-end, the dip through the wrist and the full shoulder stock. The **Borg BR** concept sheet sets the way light travels over the gun. Take the contrast between broad silver planes, recessed black surfaces and a few bright edges. Leave out the separate grips, hanging box and stock rails so the silhouette still reads as a traditional rifle in shadow.

### Why profile B?

The [original drawing](../../art/weapons/drahov-b36.svg) compares three proposals with the lineup at the time of the study. The game uses profile B at 1.16 m.

- **A · Short.** The deep nose looks powerful but pulls the eye away from the bolt. In silhouette it could pass for another automatic rifle.
- **B · Solid.** Carry the stock line through the trigger guard area and let the bright face grow wider as it approaches the bolt. The scallop around the knob gives that single curve room to read. The guard is the only large opening in profile.
- **C · Open.** The split stock suggests easy handling. Its long triangular opening also repeats the strongest feature of both the Dragon and the K32.

## Model and camera checks

[Blender source](../../art/weapons/Drahov.blend) · [Game mesh](../../src/assets/models/weapons/Drahov.glb) · [Sides, ends and distant mesh](../../art/weapons/drahov.webp) · [Player camera](../../art/weapons/drahov-pose.webp)

![The round arm and the revised arm with clipped corners, shown with the bolt closed and open](../../art/weapons/drahov-handle.webp)

The bolt arm has four broad faces and four shorter corner faces, echoing the clipped corners of the casing. Narrow rounded bevels carry a highlight around the bend. The flats soften into the round 26.3 mm knob in one continuous surface. The pivot, reach and knob centre are unchanged. The distant model keeps the clipped outline and simplifies the bevels.

In Blender, open collection 04 and scrub from frame 1 through frame 31 to see the handle lift and slide past the cheek rest. It returns at frame 55. Collection 05 holds the clip and cartridge for inspection. Collection 06 holds the separate distant model. Both are hidden at rest.

The [open action](../../art/weapons/drahov-port.webp) reveals a dark, recessed chamber with a bright rim. A pair of rails flanks the magazine well. With the bolt back, the top two cartridges sit on alternate sides. The bolt guides the upper one into the chamber while the next stays below it. The game uses the rifle's current ammunition count, so the last round sits alone and the empty well shows the follower. Blender collection 07 keeps the editable cuts. Collection 08 previews the feed with linked copies of the cartridge at frames 19–46.

Keep the short support rows at the wrist band and the two-segment round along the lower stock. Follow the silver chart across the wrist. Check the butt plate from the side and along the stock under a moving light.

Use Material Preview to inspect the [finishes under changing light](../../art/weapons/drahov-light.webp). The [satin silver bolt and cocking handle](../../art/weapons/drahov-chrome.webp) soften the dark horizon line that crossed the old chrome finish. A bright highlight follows the bend of the handle as it lifts. The brushed casing catches a broader reflection along its length. The rubber at the shoulder stays matte.

The [finish comparison](../../art/weapons/drahov-finish.webp) shows how a long reflection bends slightly across the silver. Fine tool marks wrap around the collars and run lengthwise along the shaft. Paired lines follow the casing bevel. Small changes in polish break up the highlights, and the recessed fasteners darken toward their centres.

The packed image uses the same eight strips as the [game texture](../../src/games/firingRange/weapons/drahovFinish.ts). Red carries height and shades the bottoms of fine cuts, green carries roughness and blue carries metalness. Both detail levels use the fifth strip for satin silver. The mesh stores colour and contact shading separately. Moving parts carry their own shading so the open bolt leaves no baked shadow behind.

The [closer hold](../../art/weapons/drahov-hold.webp) leaves just the rear of the bolt and a narrow strip of stock at the bottom of the view. A slight cant keeps the polished handle visible against the dark recess. On narrow screens the rifle shifts inward to make room for the raised handle.

The [reload pose](../../src/games/firingRange/weapons/gunPose.ts) moves the rifle 8 cm forward as it dips. The full reload leaves room for the clip. During a top-off, the player holds the rifle a little higher to keep the port in sight as each round comes up from the left. The [motion curves](../../src/games/firingRange/weapons/drahovMotion.ts) link the stock movement to the bolt and strip. The [rig tests](../../src/games/firingRange/weapons/drahov.test.ts) check the eight faces and the shading around the bend, then follow the clip, cartridges and handle through both bolt strokes at 50°, 65° and 100°. The [rifle tests](../../src/games/firingRange/weapons/rifleReload.test.ts) check muzzle position, recoil and recovery. The [replay tests](../../src/games/firingRange/weapons/weaponReplay.test.tsx) cover multiplayer state, interrupted top-offs and frame stalls.

Keep a single outward-facing copy of each flat receiver inscription. Their combined 373 outline edges sit over a closed shell. The shoulder bevels, sling mount, trigger and sight ramp have local split normals. The handle keeps its continuous rings and clipped flats. The wrist and comb use 20-point sections with spline tangents. Keep the ferrule distinct. The two `Stock • wrist and underside` reference nets follow the slant of the stock. Each uses 17 rows of 34 points fitted separately to that side. Check the gradient at all 37 sampled positions per side before changing the resolution. Keep the upper support strip continuous under the comb. Check the pale panel behind the ferrule and follow its reflection into the lower roll. The stock has a flat cheek with separate bevel normals and two support rings toward the shoulder.

Inspect the comb and the shoe from the rear and above. The wrist and shoulder corners roll through their section changes. Keep the crown on the fore-end and the cut faces on the nose ferrule and sight mount. Check both joins to the bolt knob.

On both levels, keep the three shallow tapers on each side of `Mantle • long milled bevel` marked as planes. The exporter clears inherited plane overrides on generated bevel strips so their two borders can follow the neighbouring faces.

Keep the four clipped stations on the outside of the bolt elbow set to loft (`surface_override` 4). The adjoining shaft and collars use radial normals. Check the tapered brass and bullet under two light angles, both in isolation and in the raised clip. Run `npm test -- drahov.test weaponTopology` after changing the bend.

The [rig](../../src/games/firingRange/weapons/drahov.ts) shares geometry and one mipmapped texture across all three rifles. Each pickup animates independently. The body, bolt and trigger total 18,739 triangles in three draws. Two exposed cartridges bring that to 19,467 triangles in five draws. The clip and cartridges reuse those meshes for a peak of 20,747 triangles in nine draws. Other rifles switch to a single 2,320-triangle mesh beyond seven metres and back inside six. The local player's rifle always uses the detailed mesh.
