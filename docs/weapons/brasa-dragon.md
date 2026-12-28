# Talleres Brasa Dragón

**Brief.** A modern, affordable Mexican take on the AK-47. The game calls it **Dragon**. The only lettering on the rifle is a small **TALLERES BRASA** stamp. The commission and dates are proposed fiction. The actions and ammunition below come from the game.

> “We used to strip No. 12 for parts. Now it’s the first one signed out.”
>
> — Club clerk, [range and lab stands](../../art/weapons/dragon-rack.webp)

![Brasa Dragón with the original stock, brighter replacement handguard and a small factory stamp](../../art/weapons/dragon-detail.webp)

## Who built it?

[Talleres Brasa](manufacturers/brasa.md#the-second-price) of Saltillo, Mexico. The shop's old enamel oven had a bad door seal. At the end of a shift a long orange tongue would flick out over the floor. Everyone called it _el Dragón_. When the first rifle came through with the two pressed ribs of a Brasa lunch box, the name came with it.

## Why did this model exist?

On paper, the club had twelve lanes and twelve rifles. Every time a loaner broke, the clerk took another piece off number twelve. By the end of the season, what was left of it fit in a coffee tin. On Saturday mornings one person in every class had to wait for a turn.

In 2034 the club invited three firms to bid. Two salesmen brought sample rifles. Brasa’s rep took the tin home.

She brought it back on Monday with a price list for individual spares tucked under the lid. Brasa would supply twelve rifles and a box of replacement furniture for less than the cost of eleven imports. The price on every spare would hold for five years.

Brasa kept the familiar sweep of the magazine, tall front sight and rounded steel cover. The savings show in the fixed stock, plain iron sights and a short run of identical moulded ribs where the second hand lands. Brasa already bought blue-grey rubber in bulk for the handles on its bus depot tool cases. The same compound went over the synthetic stock and grips. A club could buy a single replacement fore-end off the shelf. Matching the shade cost extra. Nobody ever paid for it.

## When and where does it belong?

Saltillo, 2036. Two seasons in, the clerk sent Brasa a photograph of all twelve rifles laid out on the counter. Number twelve had a fresh handguard, a shade lighter and greener than the stock. The coffee tin was in the corner, full of pencils.

Brasa put the photo on its next catalogue. The clerk kept the number in the checkout book. Anyone working the counter could pick out twelve by its mismatched greens. The proximity effect belongs to the range's electronic scoring system, which explains how the same rifle can blow up and turn up on the rack again.

## How does it work in play?

- **Ready and fire.** The [`dragon` definition](../../src/gameplay/equipment/weapons.ts) loads 30 rounds with unlimited spares. The HUD shows the loaded count. Manual aim gives 2× magnification. Holding primary spends one round every 0.1 seconds. The report, flash, recoil and ejected brass mark each shot.
- **Reload.** Request a top-up or fire on empty. The [Dragon dips](../../art/weapons/dragon-reload.webp) in 0.18 seconds, leaving the front sight and grey-green fore-end low in the frame. A short tug marks the release. The rifle nudges up on the seating click, 58% through the reload. The sights settle back on aim as the HUD updates the loaded count at 1.25 seconds. Dropping cancels the reload.
- **Secondary.** Select PROXIMITY SELF-DESTRUCT and fire with at least one round loaded. The [action](../../src/games/firingRange/weapons/useGunBehavior.ts) throws the whole rifle and empties the magazine. It pulses orange, arms after 0.8 seconds and [detonates](../../src/games/firingRange/ballistics/projectiles.ts) near a target or at eight seconds. Recover the empty rifle from the rack.

## Design studies

[Silhouette sheet](../../art/weapons/dragon-study.webp) · [Both sides and distance comparison](../../art/weapons/dragon.webp) · [Player camera](../../art/weapons/dragon-pose.webp)

The AK-47 reference sets the long step above the barrel, the separate front tower and the sweep under the receiver. The old Dragon already had that sweep. Its open stock echoed the Vesper's brace. In study A a long jacket swallowed the step. C made the opening behind the grip even more pronounced. **B** keeps the nose light and trades the old triangle for a broad, plain stock with a pierced sling slot. The fixed shoulder gives up adjustment to keep the price down.

The other reference is a domed steel lunch box. Trace the two pressed ribs over the crown and the tight shadow where the rolled lip meets the flat side. The two ribs are what the player sees at ready. The cream rear dots and the orange front insert remain clear against the dark metal.

## Finish and markings

![Close views of the shop stamp, replacement fore-end, original stock and magazine](../../art/weapons/dragon-finish.webp)

- **Pressed steel.** Fine lines run along the cover. Handling has rubbed the dark finish off the crowns of the ribs and the edges of the magazine. The folds below the lip and the rings around the rivets stay dark.
- **Rubberised furniture.** The fixed stock and pistol grip have a muted blue-green rubber coating over a rigid synthetic core. A tapered field of stippling breaks up the stock. The cheek rest and the bars under the palm have worn smoother. The newer handguard has lighter grey-green rubber and darker ribs. The shoulder pad stays charcoal.
- **Maker.** A single low-contrast TALLERES BRASA stamp sits under the rolled lip on the left receiver wall. Its visible letters span 23.4 × 2.4 mm. The [marking scale guide](../weapon-modeling.md#marking-scale) treats it as an inspection detail. The rack sign carries the name, origin and clerk's story.

At 50°, 65° and 100° the bolt is mostly hidden from the player. Flash and setback carry the shot. The [held pose](../../src/games/firingRange/weapons/gunPose.ts) keeps the magazine exchange below the player's view, including at 2× magnification. A nearby observer sees the old magazine tumble away as the replacement sweeps up. Both instances share one mesh and finish. Neither creates a loose pickup.

## Source and checks

- [Dragon.blend](../../art/weapons/Dragon.blend) uses a 120 fps timeline. Inspect the resting pose at frame 1 and the action at 3. The slower magazine study for the observer view starts at 30. The old magazine leaves at 84, the replacement starts up at 115 and seats around 155. The linked copy in the released magazine collection is for the Blender preview only. The [shared automatic rig](../../src/games/firingRange/weapons/automaticRig.ts) uses the game clock for the faster exchange.
- Enable **Fit study** in the Outliner for two rows of 15 guides. The game defines only a [case effect](../../src/games/firingRange/weapons/casings.ts). The guides use its 9.9 mm diameter and an assumed 44 mm length for a fictional round. They are visual checks and stay out of the export.
- The fixed shoulder includes the rolled bevel and welded sling opening in the editable mesh. The comb and toe use closely spaced sections at changes of taper. Keep both support loops on the upper roll, the support loop on the lower roll and the slight change of section as the stock leaves the receiver. A rectangular first section can put a hard line at the root. Keep the normal tangent to the width profile on each broad side and return to a plane around the sling opening. Keep the separate rubber pad. Preserve the extra sections on its crown and toe and the three-segment bevel at the front. Check the roll into the broad side with the grain map on.
- Edit the resting mesh in `Distance   /   resting assembly`. Its pieces carry the original object name under `source`. Update this assembly explicitly after silhouette changes. Automatic reduction would discard the corrected corner normals. Keep the heel tread bevel below half the tread thickness so the opposite edges stay separate.
- Keep the grip’s eight section tangents through the palm and the two end rolls. Preserve the narrow taper where the stock meets the broad side panel. Check the handguard lands and shoulders separately under a strip light.
- Look down the comb from high behind the pad and check the matching roll under the stock from below. The central strips and their shoulders form one moulded curve. Keep the pad return soft. Keep the two support loops at the tapers of the lower handguard. Inspect the upper shell and both magazine corners as the light moves.
- The [runtime model](../../src/assets/models/weapons/Dragon.glb) has 19,394 triangles across body, bolt, trigger and one magazine. The seated distance mesh uses 2,448 triangles and one draw. It keeps the sling opening and the flat receiver wall. The fine grip bars and rivet heads drop away beyond seven metres. Both versions share [two maps](../../src/games/firingRange/weapons/dragonFinish.ts). The stamp is part of the wall texture and fades with distance.
- The Blender file packs the same 1536 × 1024 images as the game. In Material Preview, the [sRGB colour map](../../src/assets/models/weapons/Dragon-color.webp) multiplies the linear vertex colours. The [linear finish map](../../src/assets/models/weapons/Dragon-finish.webp) stores height in red, roughness in green and metalness in blue. The stamp occupies a small area on the lower right of both images, rotated clockwise at 10 pixels per millimetre.
- Follow the [GLB export steps](../../art/README.md). Compare the [export](../../art/weapons/dragon.webp) with the packed source. The review sheets use the game’s daylight and metal reflection map. The [Dragon tests](../../src/games/firingRange/weapons/dragon.test.ts) check the stamp scale, material channels, openings, effect alignment and observer animation. The [rifle reload tests](../../src/games/firingRange/weapons/rifleReload.test.ts) check framing and recovery at different fields of view and aspect ratios. [Guns tests](../../src/games/firingRange/weapons/Guns.test.tsx) cover pickup, timing, drop and the thrown rifle's pulse.
