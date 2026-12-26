---
name: game-weapon-concepting
description: Develop original weapon concepts for this game. Use for backstories, manufacturer history, design briefs, reference studies, silhouette exploration and first-person art direction before modeling a new weapon or redesigning one.
---

## Establish the backstory first

Before sketching or blocking out a new design, answer all four questions in the [weapon brief](../../../docs/weapons/brief-template.md). Who built it and where did they come from? Why did this particular user need it? What era and world made it possible? How does it work in play, including capacity and reload?

- Look for an existing brief in `docs/weapons/` and reuse the [manufacturer record](../../../docs/weapons/manufacturers/) across models. Check the user's direction, existing art, [game definitions](../../../src/gameplay/equipment/weapons.ts) and [weapon actions](../../../src/games/firingRange/weapons/useGunBehavior.ts). Distinguish game behaviour, established fiction and proposals. Flag contradictions before relying on either version.
- If important choices still belong to the user, ask for the missing answers in one short message. If the user leaves the invention to you, supply concrete working answers and label them as proposals. An unanswered question or a mood adjective alone is insufficient. For a review of existing work, report gaps without inventing history.
- For ongoing projects, keep one Markdown file per maker in `docs/weapons/manufacturers/` and one per model in `docs/weapons/`. Link them both ways. Keep nationality, origins, significant events and recurring design choices with the maker. Keep the commission, era, operation and exceptions with the model. Keep draft history separate from established facts so later designs do not inherit assumptions as canon. See [Vesper](../../../docs/weapons/manufacturers/vesper.md) and the [K32](../../../docs/weapons/vesper-k32.md).

## Turn the story into choices

- For each important claim, identify a visible consequence and a tradeoff. A fleet buyer might want replaceable outer panels, leaving obvious joins even on a new example. Explain the maker's choices through its experience and customer, avoiding national stereotypes.
- Compare references by question. Study what frames an opening, where one material gives way to another, or how an action reads from behind. Extract principles for an original design. Look outside weapons when the maker's history suggests a relevant product.
- Explore several genuinely different silhouettes for a new direction. Change proportions, distribution of mass and the shapes of the empty spaces. Compare black thumbnails at the same scale beside the existing lineup. Sketch the top and rear as well. Explain why the selected option fits the brief better than the others.
- Plan the main forms, the smaller assemblies that connect them and the areas of concentrated detail. Decide how much colour, graphics and ornament belong to this maker. Study the major materials together under the same light and choose the object's condition and history of use.
- Plan [marking sizes](../../../docs/weapon-modeling.md#marking-scale) in millimetres. Start with one discreet maker's mark or leave the surface bare. Allow 1–2 mm capitals for labels and other words, 2–3 mm for the maker, 3–5 mm across a logo and about 6 × 15 mm for a small decal. Put names and stories for players on the stand or HUD. Identify the reason for any larger graphic in the brief.
- Compose the ready view and key action poses early. Identify what the player should recognise in hand, on the rack and during reload. Choose a visible cue for each important change of state. Record what can happen offscreen.

## Choose how it would be made

Pick production methods and materials that suit the maker, era, price and purpose, using the [manufacturing guide](../../../docs/weapon-manufacturing.md). The choice should be visible in the silhouette. Milling from solid steel suggests heavy sections, true flats and crisp chamfers. Folded sheet suggests constant thickness, ribs and flanges. A molded frame suggests even walls, soft edges and textured zones.

- List the real parts and why each is separate. Fewer, larger parts usually look stronger and more expensive.
- Build the identity from a few main masses, one defining line and one repeated kind of cut. Integrate mounts, controls and markings into those masses.
- Give references a role, such as proportion, edge quality or surface flow. Measure key ratios against them, including grip depth at the frame, rear mass and the height of the body around the action. A narrow grip junction or tail makes the whole object look weak.
- Present alternatives that differ in form at normal viewing size. Offer finish and detail level as separate choices so they can be combined.

## Design for a high-quality model

Judge the proposal in the views where the model has to work. On a redesign, save the existing profile and held view for a same-camera comparison. Identify what to preserve and which specific weakness the new shapes should fix.

- **Preserve the chosen design.** When the user supplies a concept, record the silhouette landmarks, negative space, material breaks and any requested departures. Check the side and player views against those landmarks. A familiar class or era can suggest details that would erase the features the user picked.
- **Draw through the form.** Pair the profile with cross sections at changes of width, material or direction. Resolve how the top rolls into the sides, how a contact surface wraps the body and where the return edge of an opening ends. Flag any join that only works from one angle.
- **Give the eye a hierarchy.** Pick a defining contour, a repeated construction detail and a place to leave quiet. Check the contour in silhouette, the construction under plain grey light and the finish at arm’s length. If removing a logo or a texture erases the identity, revisit the forms.
- **Budget by visibility.** Decide which shapes need depth, parallax or a moving highlight, which belong in the finish and which disappear at game size. Show the most exposed junction from a second angle and in its widest open pose. Pass these views and the intended light response to the modeler.

For a concept request, deliver the brief and the requested design studies. When modeling is in scope, pass the chosen direction, alternatives considered, parts plan, material study, camera views and open assumptions to [game-weapon-modeling](../game-weapon-modeling/SKILL.md).
