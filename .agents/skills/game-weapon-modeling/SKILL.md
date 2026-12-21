---
name: game-weapon-modeling
description: Design, refine or review first- and third-person weapon props in this game. Use for Blender modeling, shape, manufacturer identity, material finish, markings, hand contact, animation clearances and the exported mesh.
---

Use the [project checklist](../../../docs/weapon-modeling.md) for the relevant modeling and integration steps. Start with the brief, the actual game definition and the editable asset. Distinguish facts in the game from assumptions made for the art.

## Give the prop a maker

- Decide what the designer wants someone to recognise at a distance, at arm’s length and during inspection. Give the manufacturer a signature such as a rolled shoulder, a particular cut or a restrained material pairing. Repeat it selectively in a smaller feature and leave quiet surfaces around it.
- Preserve the main silhouette. Examine the cross section as well as the outline. On a slab-like form, try a shallow vault, taper or changing edge radius. Sweep a long highlight across the surface to judge the curve. Model changes visible in profile or reflections.
- For a manufactured item, place a discreet maker’s mark on a plausible face. Give model identification, controls, service marks and hazard labels distinct levels of emphasis. Check orientation from the reader’s position, contrast in motion and clearance from seams and moving parts. Label only applicable controls. A live indicator needs a driving state.
- Show the process that made each surface. Mix slight broad waviness, local roughness changes and finer material-specific grain. Follow the brush direction on metal and the mold or contact pattern on rubber. A factory-new finish can have variation without grime or damage. Anchor the variation to each part and check for shimmer at a distance.

## Review both function and character

- Group meshes by purpose. Who uses the part, where does it attach, or what does it communicate about the maker? Consider touch, movement, protection, identification, visual balance and the fiction. Avoid inventing a mechanism to justify ornament.
- Hide a questionable group and compare the same poses. If removing it weakens the silhouette, material contrast or identity, try refining the detail. If it duplicates a cue or promises an absent feature, merge or remove it. Inspect both sides, the top and surfaces revealed in motion.
- Inspect joins and lettering in grazing light. Compare the editable asset with the actual export in first person, at the rack and at the distant level of detail. Verify that material variation survives export and that any small details lost at distance are expendable.

For the Vesper, use the worked example and export notes in the project checklist. Keep Blender mesh `purpose` properties current. Re-export from the edited source, refresh affected previews and run the relevant CLI tests. Report the design decisions and remaining assumptions.
