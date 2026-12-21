import type Rapier from "@dimforge/rapier3d-compat";
import { RANGE } from "@/constants/range";
import { PropWorld } from "@/gameplay/props/PropWorld";
import { buildExperiment } from "@/games/physicsLab/experiment";

/** Append resettable experiments last. A lab reset only replaces their
 * bodies and joints, even when other props have been carried into the lab. */
export class SummitProps extends PropWorld {
  readonly labStart: number;
  private removePivot: () => void;
  constructor(rapier: typeof Rapier, world: Rapier.World) {
    super(rapier, world);
    // Supply crates alongside the right rack, clear of the shooting lanes.
    const x = RANGE.x + RANGE.laneWidth + 1.5;
    for (const offset of [-0.4, 0.4])
      this.add("crate", x + offset, 0.382, RANGE.rackZ);
    this.labStart = this.parts.length;
    this.removePivot = buildExperiment(this);
  }
  resetLab() {
    this.removeFrom(this.labStart);
    this.removePivot();
    this.removePivot = buildExperiment(this);
  }
  dispose() {
    this.removeFrom(0);
    this.wood.dispose();
    this.removePivot();
  }
}
