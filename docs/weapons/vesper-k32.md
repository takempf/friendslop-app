# Vesper K32

The [existing artwork](../../art/vesper-32/Vesper-K32.webp) and game establish the model and its behaviour. The commission, setting and ownership below are a proposed backstory for this example.

## Who built it?

[Vesper](manufacturers/vesper.md) signs the stock. In the proposed history, the Finnish scoring equipment maker brought the curved covers and service markings of its portable consoles to a line of club weapons. The K32 repeats the split-wing symbol in the palm tread.

## Why did this model exist?

**Proposed commission.** A league needed loaners for moving-target events. Clubs had been issuing full-length rifles to newcomers who struggled to follow a target while learning the scoring system. Vesper offered a shorter automatic model with an optional tracking mode. The league accepted a bulkier profile than a sidearm in exchange for a shoulder contact and a large, easy-to-recognise sight picture. The open brace keeps the outline light on the rack.

## When and where does it belong?

**Proposed setting.** Near-future indoor sport. Electronic tracking is commonplace, but clubs still maintain their own equipment. The K32 is a newly issued loaner. The cover should look freshly brushed, the rubber matte and the cheek pad clean. On a veteran example, expect local polish at hand contacts and handling marks near the magazine base before broad damage to the housing.

## How does it work in play?

- **Game definition.** The [machine pistol](../../src/gameplay/equipment/weapons.ts) uses ID `cmp150`. It starts with 32 rounds loaded and unlimited spares. The HUD shows the loaded count. Holding the trigger fires automatically. Each shot consumes one round. The [rig](../../src/games/firingRange/weapons/automaticRig.ts) animates the trigger and bolt group.
- **Tracking.** [Follow lock-on](../../src/games/firingRange/weapons/useGunBehavior.ts) is a secondary mode. With aim assistance enabled in the bay, the player can acquire a target with the manual reticle. The physical model has no selector or active lock display.
- **Reload.** The player can request a partial reload or try to fire on empty. The 1.45-second sequence lowers and tilts the weapon, withdraws the magazine from the grip and seats it again. The seating sound occurs about 58% through the sequence. The magazine fills at completion. Dropping the weapon interrupts the reload and preserves the loaded count.

## What should survive in each view?

The [current model](../weapon-modeling.md#3-vesper-k32) predates this brief. These observations guide a future pass.

- **Rack.** Keep the open space behind the grip legible in silhouette. Compare changes to the angle of the brace and the depth of the housing with the lettering hidden.
- **Grip and brace.** Inspect the rear strap, heel and lower bend of the brace from behind and below. Keep the bends continuous between sections at both levels. The grip ribs and the corners of the bolt have their own edges.
- **Ready.** The rear service cover occupies much of the visible weapon. Test its rolled highlight, the shadow beneath its lip and the two cyan rear references before spending detail on the side panels.
- **Reload.** In the [held pose](../../src/games/firingRange/weapons/gunPose.ts) the fully withdrawn magazine falls below the frame at the default field of view. Judge whether the visible tilt, seating motion and sound communicate the reload. Check the magazine travel separately from a bystander's view.
