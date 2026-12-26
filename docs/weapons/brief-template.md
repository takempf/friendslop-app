# Weapon brief

Use the model name as the title and save the answers in `docs/weapons/<model>.md`. Link the maker and any existing game or art sources. Mark which answers are established and which are proposed. Complete the four sections below **before drawing silhouettes or building a mesh**. See the [K32 example](vesper-k32.md).

## Who built it?

- What is the manufacturer's name, nationality or fictional place of origin? Where and when did it start? What did it make first? Which event, customer or past failure shaped the company that built this model?
- What would carry over from its earlier products? Which shape, material, production method, marking or other habit would identify it without a logo? What breaks with tradition here?
- Keep the shared answers in [the manufacturer's Markdown record](manufacturers/), following the [Vesper example](manufacturers/vesper.md). Link to the relevant period in that history. For a one-off or found object, describe its creator or provenance.

## Why did this model exist?

- Who commissioned it, who uses it, and in what circumstances? What was wrong with the previous option? What changed to make this design worth building?
- What did the designer prioritise, and what did the buyer give up? Name a visible consequence. How should the player experience that choice relative to the rest of the lineup?

## When and where does it belong?

- Place it in a period and setting. Is it historical, modern, speculative, fantastical or part of an alternate timeline? Which technologies, materials and visual conventions belong there? What would feel out of place?
- When was this particular example made? Who has used or maintained it since? Describe its condition and the evidence that would remain on its surfaces.

## How does it work in play?

- What does one use consume? How many rounds or charges are loaded, how many are in reserve, and where does the player see the supply? If it has no ammunition, describe what limits use.
- Walk through ready, primary and secondary actions, depletion, reload or recovery, and return to ready. What does the player do? What visibly changes, moves or makes a sound? How do empty, partial and interrupted reloads differ? When does the game update the count?
- Identify the source of each gameplay constraint. For an existing weapon check the [definition](../../src/gameplay/equipment/weapons.ts), [behaviour](../../src/games/firingRange/weapons/useGunBehavior.ts) and [poses](../../src/games/firingRange/weapons/gunPose.ts). For a new idea, label proposed behaviour and distinguish it from the current implementation.

## Design studies

List the main parts with their material, production method, joints and finish, following the [manufacturing guide](../weapon-manufacturing.md#write-a-parts-plan-first). Explain how those choices fit the maker, period and price, and which visible shapes result from them.

Which marks, if any, need to be on the object? Give the location, finish and [physical size](../weapon-modeling.md#marking-scale) of each. Record capital heights for lettering and overall dimensions for logos and decals. Keep identification for players on the rack sign or HUD.

After answering the questions, capture the chosen direction as the concept develops. Keep references with the observation each supports, contrasting silhouettes and the reason for the choice, a material study, and the intended reads from the rack and player camera. Note what must be visible during an action and what can be inferred. Carry those decisions into [modeling](../weapon-modeling.md).
