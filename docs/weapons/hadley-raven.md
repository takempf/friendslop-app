# Hadley Match Raven

The **Raven** is the eight-round pistol in the Firing Range and Physics Lab. Its [game definition](../../src/gameplay/equipment/weapons.ts) retains the identifier `falcon9` for compatibility.

![Raven in profile with a polished slide, gunmetal frame and black rubber grip](../../art/weapons/raven-detail.webp)

## Club order, 2036

In this proposed history, [Hadley Match](manufacturers/hadley-match.md) is an American maker of competition pistols. Its Worcester shop made one-handed grips to fit individual shooters. For a club that lends equipment to visiting teams, Hadley kept the deep palm swell and shaped the waist to fit either hand. The club asked for polished slides for the presentation table.

## Model and finish

The [profile study](../../art/weapons/raven-study.webp) compares the previous pistol and the Raven from the same angle. In the supplied concept the long chrome side, swept rubber grip and compact silver hammer carry the silhouette. The Raven omits both sights by request.

- **Slide.** Each upper corner has a radius of one quarter of the slide width. The crown curves gently between the shoulders. A satin channel runs along each polished side and stops short of the recessed silver insert on the right. Two circular depressions flank the hammer on the raked rear face. A half-millimetre bevel catches the light around the perimeter.
- **Hammer.** A shallow scoop rises to a solid thumb paddle. Nine fine ribs fade into its rounded sides. The broad rear face tapers to a narrow neck, leaving a 0.65 mm gap on each side where the hammer meets the fixed silver insert. During recoil the slide passes over the insert and the sloping back plate stays with the frame.
- **Frame and grip.** Two narrow grooves and three brass marks per side break up the dark frame. The guard follows the curved trigger and rises towards the grip. Fine grain follows the rubber around the backstrap and ends at a recessed heel seam.

![Rear view of the ribbed silver hammer between the two circular recesses](../../art/weapons/raven-hammer.webp)

The [Blender source](../../art/weapons/Raven.blend) includes a packed copy of the [runtime finish](../../src/games/firingRange/weapons/ravenFinish.ts). Red carries surface relief and contact shading, green roughness and blue metalness. The grip uses three adjoining strips for its grain. The [GLB](../../src/assets/models/weapons/Raven.glb) supplies the base colours and UVs.

## In play

The Raven starts with eight rounds loaded and unlimited spares. Each press fires once, at least 120 ms apart. Alternate fire performs a pistol whip. The HUD shows the loaded count and the reticle provides the aim point.

The [ready hold](../../src/gameplay/equipment/weapons.ts) starts at (147, −164, −398) mm in view space with zero cant. Narrow views bring the hand inward and lift the magazine change clear of the bottom row of touch buttons. The [handgun motion](../../src/games/firingRange/weapons/handgunMotion.ts) lets the grip lead the muzzle through a stride and a magazine change. The slide reaches full travel at the 16 ms case release, returns to battery at 94 ms and settles after a short rebound by 117 ms.

The [held pose](../../src/games/firingRange/weapons/gunPose.ts) dips and returns during a reload. The [seating sound](../../src/games/firingRange/weapons/useGunBehavior.ts) comes 58% through the motion. Empty and partial reloads transfer only the missing rounds at the end of 1.15 seconds. Dropping the pistol interrupts the reload.

## Review

- Keep the analytic crown and the recessed slide channels. Check the guide shroud around its full circumference and follow the narrow roll around the hammer cap under a moving light. The planar slide and hammer caps use shorter diagonals, and the narrow frame cheeks, joint and heel use fewer bevel segments. The palm loft has 31 stations with extra columns at the front and back rolls. The end rings return to the original web and heel. Use the two `Grip • upper roll` references for the rubber just under the slide. Inspect that transition with a low strip light. Keep the palm’s fairing radius and fixed triangulation when checking the front strap under a moving highlight.
- Check the grip from directly behind and from the front under the guard. The overmould rolls through the flat centres of both straps. Stop the 8 mm smoothing radius before the narrow heel return. Leave those stations automatic and inspect the web where the grip meets the frame.
- The [game mesh](../../art/weapons/raven.webp) uses 19,998 triangles in three draws up close. The distant assembly uses 2,174 triangles in one draw. It keeps the solid hammer and curved crown and omits the fine recesses and ribbing. The rounded heel meets the [stand](../../art/weapons/raven-rack.webp).
- The [player views](../../art/weapons/raven-pose.webp) show ready, recoil, reload and recovery at 50°, 65° and 100°. These images document the earlier, higher hold. The trigger and magazine heel remain fixed to the frame.
- Scrub frames 1–27 at 240 fps to inspect [hammer travel](../../art/weapons/raven-motion.webp). The [export tests](../../src/games/firingRange/weapons/ravenSlide.test.ts) check mesh closure, the bare curved top, rear bevel, slide recesses, fixed insert, paddle ribbing and clearance, finishes, port and movement. A separate Blender check sampled 153 positions across the stroke and found no intersections between the moving parts or with the frame. The hidden eight-round fit study uses approximate volumes for the game’s magazine count.
