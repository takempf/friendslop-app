---
name: game-weapon-modeling
description: Model, refine or review this game's first- and third-person weapon props. Use for Blender and procedural meshes, assembly depth, material finish, markings, hand contact, animation, camera composition and export checks. Also covers how parts are manufactured, including milled, turned, forged, cast, stamped, molded and wooden parts, and how that shapes edges and surfaces.
---

## Start from the brief

For a new weapon or redesign, use [game-weapon-concepting](../game-weapon-concepting/SKILL.md) first. Resolve the [backstory questions](../../../docs/weapons/brief-template.md) before the first blockout and compare alternatives before committing to a silhouette. Reuse the chosen concept and manufacturer record when they exist. For a focused repair or review, keep the agreed design and flag only relevant gaps.

Read the [project checklist](../../../docs/weapon-modeling.md), actual game definition and editable asset. Keep gameplay facts separate from artistic assumptions. Match the maker, user, era and operating story to specific visible choices.

## Decide how it was made

Write a short parts plan from the [manufacturing guide](../../../docs/weapon-manufacturing.md) before the blockout. Name each real part, its material, stock, main operations, joints and finish. Read the sections for the processes this maker uses, then let them set the shapes.

- **Real parts only.** Each seam is a joint, each fastener holds two named parts, and a tool or mold could reach each surface.
- **Edges follow the process.** Milled steel has true flats, round inside corners and small crisp chamfers. Turned parts are round about one axis. Castings and moldings have softer edges and draft. Sheet has constant thickness. Rubber is softer than the metal beside it.
- **Strength shows.** Keep solid sections around the bore, chambers, hinges and hand loads. Avoid thin fins and knife edges.
- **Unify the body.** Model one part as one continuous surface. Get detail from insets, flutes, swells, tapers, fading creases and skin that tightens over internals. Do not place panels, braces, trim or label plates over finished forms.

## Review the blockout before detailing

- **Clay first.** Approve form in one plain material before cutting small features or applying finishes. Check for tacked-on parts, melted edges and thin, anemic masses. Fixing one often causes another, so check all three each round.

- **Match the reference.** Frame the blockout at the supplied angles and scale. Compare the outline, visible openings and part proportions side by side. Give any feature the user singled out its own close-up from a second angle. Preserve deliberate omissions through both levels of detail.
- **Primary forms.** Compare the outline and the openings within it from the side, above and behind. Check weight, cross sections, hand contacts and scale alongside the other weapons. Protect the selected silhouette through later passes.
- **Player view.** Use the game's camera and held poses. Compare ready, action, reload and recovery at gameplay size. Identify the dominant rear and top surfaces and how the player knows what just happened. Revise the composition if a crucial cue disappears. Check the rack and remote player too.
- **Secondary forms.** In plain grey, follow the joins around the object. Show what wraps, overlaps, seats inside a recess or exposes a supporting structure. Give openings depth and edges a return. Hide graphics and hardware. The assembly should still make sense.
- **Fine detail.** Concentrate small features where they explain touch, attachment, motion or identity. Let other surfaces rest. Defer details that have no visible effect in any intended view.

## Refine the mesh under light

- Work from the silhouette inward. Compare the previous model and the revision at equal scale and camera settings. If the proportions or empty spaces read poorly, correct those before polishing edges.
- Inspect a plain material in three-quarter and grazing views. Follow highlights across changes of section. Vary bevel width with the material and the size of the part. Spend segments where a highlight visibly steps. Fix pinching, shading waves on flats and abrupt changes of curvature at the mesh or split normals.
- Trace the perimeter of a pad, insert or trim piece around the changing section beneath it. Check the ends and corners for gaps, buried edges and paper-thin overlaps. Model recesses that cast a shadow or show parallax. Use the finish for grain and shallow relief.
- Scrub moving parts through intermediate poses. Inspect exposed interiors, clearance, pivots and contact shadows. Check the exported triangles for flipped faces, degenerates, unintended open edges and bad normals, including the simplified mesh.
- Joining triangles into quads does not rebuild a surface. Fair the section curves, route support loops around openings and keep poles off visible curves. Measure exposed quad and planar area separately from whole-mesh area. Protect contacts, compare outlines in both directions and check chart registration, triangles, split vertices and bytes.
- Use the [reflection standard](../../../docs/weapon-modeling.md#control-reflections-before-export). Review proposals and override ambiguous crowns. The `--surfaces` flag saves proposals to the master. The export derives normals from geometry each time. Pinning planes alone moves shading errors to their borders. Match each bevel rail to its own neighbour, carry the turn across the width and preserve the tangent where a loft joins a flat. Give a flat chamfer its own normal. UV cuts and shading splits are independent.
- Check every border before treating a patch as a plane. Continue a smooth bend through its flat section. Where changing the triangulation changes a highlight, fit an editable reference to the accepted surface away from openings. Store it outside the export, assign `surface_ref` on the game faces and sample the reference gradient at export. Give each smooth region one field, including the centre of the shield. Check both sides at the same scale and light angles as live. Use the 6 mm waviness check for Kestrel and compare sampled coverage. Also inspect contact shading for skinny triangles.
- Follow both rims through at least three adjacent sectors. Keep straight, tapered and curved revolved profiles smooth around their axis. Keep real profile breaks distinct. Check narrow rolls on rubber and metal under two light angles. Inspect each moving part separately, the loaded tool in first person and the distant assembly at 7 m. Recheck both sides after reducing a control net. Keep images packed with relative paths and verify them after reopening the master.
- Inspect one section beyond both borders of every flat. Continued bending in the same direction makes it a station of the curve. Release its tangent and share normals across the rails. Mark deliberate machined breaks sharp in the source. Check both levels for gentle steps and isolated flat stations. Compare the assembled export with live at full size in highlighted clay from the rear, rear high, rear low, top, bottom, front three-quarter, left and right. Frame each half of long guns separately and repeat rear and rear high in the game finish.
- Compare each exported part at both levels from all six axis directions on a shared grid. Investigate increases in local normal residuals after fitting a quadratic. Trace them to actual folds, profile breaks or overlapping parts. Inspect bottom, low front and low rear in highlighted clay and game finish. Follow the whole length of long flats for slow twist. Check that narrow strips bridge adjacent stations. Use `surface_sweep` for constant sections and an editable reference for changing sections.
- Transfer UVs per loop inside the original chart. Keep seam corners split even when their normals agree. Cut through a face if needed and interpolate the endpoint normals on smooth edges split only for UVs. Verify the decoded corners stay on one chart on both levels. Compare UVs and sampled texels at matching visible points in six axis projections. Investigate shifts over 0.004, including occlusion changes. Review Finish B at full size from both sides, top, bottom, front, rear, low front and low rear. Enlarge suspect areas and fix the master.
- Run `npm test -- weaponTopology` on both levels. Compare oriented triangle corners to evaluated normals. Inspect source loops and exported diagonals separately. Check slope changes on lofts and sensitivity to diagonal choice. Inspect the assembled gun with two wide stripe directions and a moving strip light in the mapped finish. Open ready, aim and reload views at full size. Trace each abrupt tone change to a real edge or material boundary. Check the rear chamfer, run-outs, stocks and chart seams even when the tests pass.

## Finish and verify

Start metals from the [measured linear reflectance table](../../../src/assets/models/weapons/metals.ts) and its [sources and calibration notes](../../../docs/weapons/hadley-kestrel.md#measured-metal-finishes). Name the substrate and any film. Keep metalness at one on conductors, zero on rubber and paint. Mix exposed and oxidised reflectance in linear light. Cut brushing, stamps and contact polish into normals and roughness. Share alloy values across both mesh distances, live rounds and ejected cases. Verify the decoded maps times vertex tint. Compare the same pose turned toward the light and away, including the game’s tone mapping. Count direct area lights once when building an HDR reflection probe.

Sweep a long light across the export and compare it with the source. Also check the game’s lighting and reflection map. Use the maker's material and graphic choices, from an unmarked tool to a bold commercial product. Relate roughness, grain and any wear to the substrate, process and use, following the [finish notes](../../../docs/weapon-manufacturing.md#finishes-and-wear). Separate neighbouring materials with small shifts in value and roughness before reaching for contrasting trim. Drive live indicators from actual game state.

Measure [markings](../../../docs/weapon-modeling.md#marking-scale) at final export scale. Aim for 1–2 mm capitals on labels and other words, 2–3 mm for the maker, 3–5 mm across a logo and about 6 × 15 mm for a small decal. Check actual glyphs and ink bounds up close, then check for shimmer in motion. Let tiny marks disappear at gameplay distance. Keep rack identification on the sign.

Hide questionable groups and compare the same poses. Refine details that contribute to character or function. Remove duplicate cues and misleading controls. Check both sides, undersides and surfaces revealed in motion. Compare the actual export with the source in first person, on the rack and at distance. Use offline renders and CLI tests. Compare matched crops at the detail switch and full frames at gameplay size. Fix visible jumps in contour, value or highlights and re-render the affected views. Record the triangle counts, any remaining compromises and the checks performed.

## Work in review rounds

- Save the last round, then compare every claimed fix from the same camera under the same light. Revert anything that got worse.
- Write numbered notes that name the part, what is wrong and the intended result. State what to protect. Ask for form and proportion before asking for more detail, since requests for layers or extra controls tend to produce tacked-on parts.
- When offering options, make each difference obvious at normal viewing size. If two variants or detail levels look alike in the sheet, rework them before presenting.
- Judge the rear, sights, hammer and backstrap in first person every round. Those surfaces fill the player's view.
- Report weak points plainly. Stop when a round no longer brings a visible improvement.

For the [Vesper K32](../../../docs/weapons/vesper-k32.md), follow the worked example and export notes in the checklist. When editing it, keep Blender mesh `purpose` properties current, re-export from the edited source and refresh affected previews. Report design decisions, verification and remaining assumptions.
