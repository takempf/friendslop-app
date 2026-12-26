# How weapon parts are made

A visual reference for modeling props that look manufactured. Every process leaves evidence in the shape, the edges and the surface. Decide how a part was made before shaping it, and most of the small decisions follow.

This guide covers appearance for game art. Sizes are starting points for a life-size prop, chosen for how they read on screen. They are not engineering or production specifications.

## Write a parts plan first

Do this after the [brief](weapons/brief-template.md) and before the blockout. A short table is enough.

| Question                        | What to record                                                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Which parts exist?              | Only pieces that must be separate because they move, wear out, use another material, or could not be made in one piece |
| What is each made from?         | Material, and why this maker would pay for it                                                                          |
| What was the starting stock?    | Billet, bar, forging, casting, sheet, extrusion, mold or blank                                                         |
| Which operation made each face? | For example face milled, turned, drilled, stamped or molded                                                            |
| How does it join its neighbour? | Pin, screw, dovetail, thread, press fit, weld, overmold or bond                                                        |
| What finish came last?          | Blast, brush, polish, oxide, anodise, paint, or bare                                                                   |

Then hold the model to it.

- **Every seam is a real joint** between two parts in the plan. If a line separates nothing, remove it.
- **Every fastener holds something.** Name both parts it joins. Align it with the form and give it a countersink, counterbore or boss.
- **Every surface could be reached** by the tool, mold or die that made it.

## Unified forms before added parts

Start with a few main masses, such as body, grip and cylinder. Make the body one continuous form wherever the real object could be one piece. Then earn detail by shaping or removing material:

- insets, pockets and reliefs
- flutes and scallops
- a subtle swell, pinch, taper or crowned face
- a crease or chamfer that starts sharp and fades along the form
- skin that tightens over what is inside, such as a barrel, rod or chamber

Ask of each feature: **is it cut into a main form, or sitting on top?** Plates, braces, trim strips, raised blocks and label panels placed over finished geometry look tacked on, however well they are modeled. Integrate the function or remove it. An attachment mount can be grooves cut into the body, which look like fluting when empty.

There are three ways to get this wrong. Check for all of them.

| Failure   | What it looks like                                                            | Correction                                                                          |
| --------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Tacked on | Layers of panels, contrasting trim, scattered screws                          | Fold each function into its parent form                                             |
| Melted    | Every edge equally round, like soap. Metal and rubber share the same softness | Restore true flats and tight, deliberate edges                                      |
| Anemic    | Thin neck, tail or frame. Large blank faces with nothing between big and tiny | Add mass at load paths and hand contacts, then one or two purposeful mid-scale cuts |

Richness should come from proportion, precise edges and the way light travels. When a design looks plain, try a better section or a longer highlight before another feature.

## Metal

### Milled from solid

A rotating cutter removes material from a block. This suits heavy, strong, premium parts.

- **Flats are flat.** Faces are planar, or crowned on purpose. Long highlights should be straight and even.
- **Inside corners are round** where the cutter turned. Pocket walls, windows and slots take the cutter's radius, often 1.5–4 mm at this scale. A sharp inside corner suggests broaching or electrical discharge machining, so use it rarely and for a reason.
- **Outside edges are crisp**, then broken with a small chamfer. Try 0.3–0.5 mm in general and 0.8–1.5 mm where a hand, holster or loader touches. Keep the width constant along an edge unless it is a design feature.
- **Pocket floors are flat** with a small radius at the wall. Slots have full-round ends as wide as the cutter. Flutes end in the cutter's shape, either a scooped run-out or a clean radius.
- **Contoured transitions** come from a ball-nose cutter following a path. The surface is smooth, with very faint parallel tracks along the tool's direction.
- **Reach matters.** The tool needs a straight way in. Undercuts are limited to what a T-slot or dovetail cutter can enter from an open end.
- **Tool marks** follow the path: parallel lines on contours, overlapping arcs on faced flats. On a finished product they are nearly gone. Show them only in raking light.

### Turned

The part spins against a fixed tool. Use it for barrels, pins, knobs, bushings and muzzle crowns.

- The section is perfectly round about one axis. Steps, grooves and tapers run all the way around.
- Fine concentric rings show on end faces. Highlights on the outside run as straight lines along the axis.
- Knurling is rolled or cut around the circumference and stops at a clean groove or chamfer.
- A flat or slot on a turned part needs a second, milled operation. Let the round form show through beside it.

### Drilled, bored and reamed

Holes are truly round and follow a sensible axis. A blind hole ends in a shallow cone. Openings have a small chamfer. Through holes line up on both sides. A bore needs visible wall thickness and a protected, recessed crown.

### Forged

Hot or cold metal is pressed between dies, then machined where precision matters. Unmachined areas have generous radii, slight draft and a gently uneven satin skin. A faint parting line may survive on hidden edges. The contrast between soft forged skin and crisp machined faces is the identifying feature.

### Cast

Molten metal fills a mold. Investment casting gives fine detail, soft edges and a slight texture. Die casting gives thin walls, ribs, draft, and small ejector marks inside. Expect rounded corners inside and out and no perfectly sharp edges. Bearing faces, holes and threads are machined afterwards and look brighter and flatter. Small, complex parts such as triggers and hammers may be sintered from powder, with uniform matte surfaces and tiny gate marks.

### Stamped and folded sheet

Thickness is constant everywhere. Bends have an inside radius of about one sheet thickness, and the outside radius is larger by that thickness. Stiffness comes from ribs, dimples, flanges and folded edges. Corners have relief cuts where bends meet. Sheared edges have one slightly rolled side and one crisper side. Parts join with spot welds, rivets, tabs or seam welds. Show the sheet's thickness at every opening.

### Extruded

One cross section runs the full length. Grooves and rails are continuous, and faint lines run along the axis. End faces are sawn or milled. Any change along the length is a later cut. This suits aluminium rails, tubes and housings.

### Welded and brazed

Use a weld where two pieces of structural metal meet and nobody expected to separate them. A bead is even, follows the joint and slightly fills the corner. Premium work is ground flush and refinished, leaving only a subtle change in texture. Heat tint belongs on bare steel, stainless and titanium, close to the joint.

### Printed

Layer lines follow the build direction and show most on shallow curves. Internal channels, lattices and organic reinforcement become possible. Mating faces are machined. Reserve it for periods and makers that would use it.

## Polymers, rubber and composites

| Process              | Shape evidence                                                                                                         | Surface evidence                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Injection molded     | Even walls of roughly 2–4 mm, ribs behind thin faces, draft on walls that face the mold's pull, rounded inside corners | Texture molded into chosen zones with a clear boundary, a fine parting line, soft highlights |
| Overmolded rubber    | Soft material wraps a rigid core and stops in a shallow groove or shut line                                            | Matte and grippy, with checkering or stipple molded in. It polishes where hands rub          |
| Compression molded   | Thick, simple forms with generous radii                                                                                | Slightly mottled, dense and uniform                                                          |
| Laid-up composite    | Thin shells, large radii, bonded or bolted inserts at loads                                                            | Weave follows the curvature and is cut cleanly at trimmed edges                              |
| Laminated grip panel | Flat back, contoured outside, machined from a sheet                                                                    | Layer contours appear like a map wherever the surface curves                                 |

Molded parts need softer edges than machined ones. That contrast tells the player which is which before colour does.

A rubber grip still needs design. Give it a tightened neck, a palm swell that peaks and tapers, side planes that catch a highlight, a finished base and a deliberate boundary around the texture.

## Wood, leather and textiles

- **Wood** is sawn, carved or routed, then sanded and sealed. Grain runs along the length for strength and shows end grain where cut across. Edges are eased, and thin points are avoided because they split. Let the metal inlet sit slightly below or level with the wood. Checkering is cut in a bordered field.
- **Leather** has a cut edge, stitching set back from it, and folds where it bends. It darkens and polishes at contact points.
- **Webbing and cord** have a woven direction, sewn ends and slight sag. They crush at buckles.

## Glass, optics and electronics

- Lenses are ground discs held by a ring or bezel. Show edge thickness, a slight recess and a restrained coating colour.
- Windows sit in a seal with an even gap. Displays sit behind the glass, not on it.
- Housings need a real way in: a cover, a seal line and a few matching screws.
- Lamps and dots need a recess and a source. Drive any live indicator from game state.

## Small parts

- **Springs** are round wire at constant pitch, with closed or ground ends. Flat springs are thin, evenly curved strip.
- **Pins** are turned, with chamfered or domed ends, and sit flush or slightly below the surface.
- **Screws** share one drive type and finish across a product. Heads sit in a countersink or counterbore. Vary slot angles only if the maker would.
- **Triggers and hammers** are thick enough to look strong, with a smooth contact face and crisp sides.
- **Cartridge cases** are drawn brass with thin, even walls and a turned rim. Bullets have a drawn jacket with a visible material break. Match the game's established round.

## Materials and what they imply

Choose the material for the job, then let it affect the section.

| Material                 | Typical use                          | Effect on shape                              | How it reads                                       |
| ------------------------ | ------------------------------------ | -------------------------------------------- | -------------------------------------------------- |
| Alloy steel              | Frames, barrels, cylinders, pins     | Strong enough for slim parts, but heavy      | Neutral grey under its finish. Tight highlights    |
| Stainless steel          | Exposed barrels, cylinders, controls | As above. Often left bare                    | Slightly warm, bright, commonly brushed or blasted |
| Aluminium                | Receivers, rails, housings           | Thicker sections and larger radii than steel | Pale when bare. Usually anodised                   |
| Titanium                 | Light premium parts                  | Between aluminium and steel                  | Darker, warm grey                                  |
| Brass, bronze and copper | Cases, bushings, small accents       | Soft, so avoid thin loaded edges             | Warm. Dulls and darkens when handled               |
| Glass-filled polymer     | Frames, guards, magazines            | Even walls with ribs                         | Dielectric, broad soft highlights                  |
| Rubber                   | Grips, pads, seals                   | Thick, backed by something rigid             | Very rough and dark, never pure black              |

For strength, put material around the bore, chambers, hinges and locking surfaces. Carry load through smooth transitions, since sharp notches look as though they would crack. A heavy part should show thickness at every opening. Avoid fins and knife edges, especially at the tail and trigger guard.

Bare metals use metalness 1 with coloured reflectance. As starting points in linear values, try iron and steel near (0.56, 0.57, 0.58), aluminium near (0.91, 0.92, 0.92), titanium near (0.54, 0.50, 0.45) and copper near (0.95, 0.64, 0.54). Paint, rubber, polymer, wood and heavy oxide or dirt use metalness 0. Adjust against the game's lighting.

## Finishes and wear

| Finish                   | Appearance                                                      | How it wears                                  |
| ------------------------ | --------------------------------------------------------------- | --------------------------------------------- |
| Bead blasted             | Even satin with no direction. Softens tiny edges                | Contact spots turn smoother and shinier       |
| Brushed or ground        | Fine lines in one direction per face, changing at edges         | Scratches cross the grain                     |
| Polished                 | Sharp reflections that reveal every wave in the surface         | Fine swirls and fingerprints                  |
| Blued or black oxide     | Thin, dark and slightly blue. The machining beneath still shows | Thins gradually to grey steel on high edges   |
| Phosphate                | Matte, dark grey and slightly crystalline                       | Rubs smooth and shiny before steel shows      |
| Anodised aluminium       | Even colour, satin                                              | Chips and scratches show pale metal           |
| Plated                   | Bright and continuous over every edge                           | Wears through to a different metal at corners |
| Sprayed coating or paint | Slight thickness softens edges and fills fine engraving         | Chips with a visible edge                     |

Order matters. Engraving cut before the finish shares its colour. Engraving cut after it shows bright metal. Chamfers cut after blasting stay slightly brighter.

Place wear where contact happens: holster edges, muzzle, controls, the cylinder's stop track and the palm. Keep it out of recesses, where dust and oil collect instead. A new or cared-for example may show almost none.

Separate related parts by small shifts in roughness and value. A satin body, slightly finer cylinder, matte recesses and dark rubber are enough. The player should feel the difference without noticing a colour scheme.

## Turn it into a mesh

1. **Follow the order of manufacture.** Build the stock shape, cut the large profiles, then pockets and holes, then chamfers. Keep live cutters and modifiers in the source so the order stays editable.
2. **Prefer one surface for one part.** If deleting old pieces leaves patches, remodel the body with clean topology.
3. **Match edges to the process.** Set bevel width per operation. A single global bevel makes every material look the same.
4. **Protect the flats.** Use weighted or custom normals so chamfers catch light and flat faces stay flat. Prevent subdivision from rounding everything.
5. **Choose what to bake.** Model silhouettes, openings, main chamfers, flutes and anything with parallax. Bake tool marks, shallow engraving, grip texture and small screw heads into normal and roughness maps. Check engraving at close range for doubled or smeared letters.
6. **Check motion.** Moving parts need an even, believable gap all the way through their travel. A wide or uneven gap looks loose. A tiny one flickers or clips.

## Review checklist

- [ ] Each visible part appears in the parts plan with a material, process and joint.
- [ ] The main masses read first, in silhouette and in plain clay.
- [ ] Nothing sits on top of a finished form without a reason.
- [ ] Inside corners, outside edges, slots and holes match their process.
- [ ] Machined, cast and molded parts have visibly different edges.
- [ ] Sections look strong around loads, with no accidental thin fins.
- [ ] Tool marks follow the operation and fade at normal viewing distance.
- [ ] Wear follows contact and suits the finish.
- [ ] Materials are distinct in grey values as well as colour.
- [ ] The rear and top hold up in first person.
