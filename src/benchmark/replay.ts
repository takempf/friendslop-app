import {
  PerspectiveCamera,
  Vector3,
  type Camera,
  type Scene,
  type Vector3Like,
} from "three";
import { gameConfig } from "@/config";
import { BARREL_RAMP, DROP_SLOTS, LAB, pegCenters } from "@/constants/lab";
import { impactPanels, TARGETS } from "@/constants/range";
import { HOOPS } from "@/constants/basketball";
import { EQUIPMENT, GUNS, LAB_GUNS } from "@/gameplay/equipment/equipment";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import type { InputCommand } from "@/gameplay/player/InputTimeline";
import type { EquipmentIntent } from "@/gameplay/equipment/useEquipmentInput";
import { createEmptyFrame, type ButtonAction } from "@/engine/input/actions";
import { sheetHealth } from "@/gameplay/props/crate";
import type { SummitProps } from "@/world/summit/props";
import { PLATE_SCOPE } from "@/world/summit/plates";
import type { ISharedWorld } from "@/engine/networking/ISharedWorld";
import {
  chargeStartTick,
  courtShots,
  setShot,
  type RouteFrame,
  type Segment,
} from "./route";
import { SHOT_SCOPE } from "@/gameplay/impacts/events";
import { type PracticeHit } from "@/games/firingRange/RangeTrials";
import { BULLSEYE_DAMAGE, TARGET_HP } from "@/games/firingRange/trials/trials";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import {
  burstTime,
  checkPanel,
  hasEdgeFracture,
  materialBurst,
  panelEffects,
  type PanelResult,
} from "./materials";
import { EnvironmentReplay } from "./environment";
import type { Weather } from "@/world/environment/weather/Weather";
import { timber } from "./timber";

const pistol = GUNS.find((g) => g.variant === "falcon9")!.id;
const rifle = LAB_GUNS.find((g) => g.variant === "dragon")!.id;
const fireTicks: Partial<Record<Segment, number[]>> = {
  // Four outside hits and a bullseye per pair.
  range: [0, 180, 360].flatMap((start) => [
    ...Array.from({ length: TARGET_HP }, (_, i) => start + 70 + i * 8),
    ...Array.from(
      { length: TARGET_HP / BULLSEYE_DAMAGE },
      (_, i) => start + 136 + i * 15,
    ),
  ]),
  load: [36, 56, 102, 122],
  flotation: [63],
  impact: [39],
  articulation: [39],
  pachinko: [30, 63, ...DROP_SLOTS.map((_, i) => 111 + 42 * i)],
  blast: [36, 138],
  edge: [36],
};

// The renderer supplies poses at 120 Hz. Deliver each button edge once on
// the 60 Hz physics clock, regardless of GPU stalls or display refresh.
export class Replay {
  readonly environment: EnvironmentReplay;
  constructor(weather?: Weather) {
    this.environment = new EnvironmentReplay(weather);
  }
  readonly props: { current: SummitProps | null } = { current: null };
  readonly input = createEmptyFrame();
  readonly results = {
    missed: false,
    madeTwo: false,
    madeThree: false,
    targets: 0,
    load: false,
    flotation: false,
    boxRounds: 0,
    plankRounds: 0,
    crates: 0,
    panels: 0,
    planks: 0,
    supports: 0,
    peakFragments: 0,
    impact: false,
    articulation: false,
    dummies: 0,
    barrels: 0,
    detonations: 0,
    edgeFracture: false,
    materials: {} as Record<string, PanelResult>,
  };
  private readonly previous = new Vector3();
  private readonly direction = new Vector3();
  private drums?: SummitProps["parts"];
  private poolCrate?: SummitProps["parts"][number];
  private nearRim = false;
  private tick = 0;
  private station = 0;
  private panel?: (typeof impactPanels)[number];
  private burst?: PanelResult["burst"];
  private environmentTime?: number;
  frame!: RouteFrame;
  now = () => performance.timeOrigin / 1000 + this.frame.seconds;
  epoch = () => this.frame.skyTime;
  skyTime = () => this.environmentTime ?? this.epoch();
  prepare = (camera: Camera, frame: RouteFrame) => {
    // The scripted player bypasses PlayerController's normal FOV update.
    if (camera instanceof PerspectiveCamera && camera.fov !== gameConfig.fov) {
      camera.fov = gameConfig.fov;
      camera.updateProjectionMatrix();
    }
    if (frame.progress === 0) {
      this.station = 0;
      this.panel = impactPanels.find((panel) => panel.id === frame.shot);
      this.burst = undefined;
    }
    this.frame = frame;
    this.environmentTime = this.environment.prepare(frame);
    setShot(camera, frame);
  };

  watchShots(world: ISharedWorld, player: number) {
    return world.listen(SHOT_SCOPE, ({ owner, weapon, explosion }) => {
      if (
        this.frame?.shot !== "timber" ||
        this.frame.warmup ||
        owner !== player ||
        weapon !== "dragon" ||
        explosion
      )
        return;
      if (this.frame.time < timber.wall * PHYSICS_STEP)
        this.results.boxRounds++;
      else this.results.plankRounds++;
    });
  }

  command(camera: Camera, held: number): InputCommand<EquipmentIntent> {
    const { shot, warmup } = this.frame;
    const t = this.station++;
    const tick = ++this.tick;
    const deadlineMs = tick * PHYSICS_STEP * 1000;
    const frame = this.input;
    frame.moveY =
      t && this.previous.distanceToSquared(camera.position) > 1e-7 ? 1 : 0;
    this.previous.copy(camera.position);
    const transitions: InputCommand<EquipmentIntent>["transitions"] = [];
    const edge = (
      action: ButtonAction,
      context?: EquipmentIntent,
      down = true,
    ) => transitions.push({ action, down, time: deadlineMs, context });
    const orientation = camera.quaternion;
    const interact = (grab = -1, target: string | null = null) =>
      edge("interact", {
        kind: "interact",
        target,
        grab,
        slot: -1,
        reset: false,
        holding: held,
        orientation,
      });
    const direction = camera.getWorldDirection(this.direction);
    const toss: EquipmentIntent = { kind: "throw", orientation, direction };
    frame.buttons.fire = false;
    if (!warmup) {
      if (shot === "court") {
        for (let ball = 0; ball < courtShots.length; ball++) {
          const { start, chargeTicks } = courtShots[ball];
          const age = t - Math.round(start / PHYSICS_STEP);
          if (age === 1) interact(ball);
          if (age === chargeStartTick) edge("chargeThrow");
          if (age === chargeStartTick + chargeTicks)
            edge("chargeThrow", toss, false);
        }
      }
      if (shot === "range" && t === 1) interact(pistol);
      if (shot === "range" && (t === 156 || t === 336)) edge("reload");
      if ((shot === "range" && t === 532) || (shot === "load" && t === 247))
        interact();
      if (shot === "flotation" && t === 8) {
        const hit = this.props.current!.pick(camera.position, direction);
        if (hit) {
          this.poolCrate = this.props.current!.part(hit.id);
          interact(-1, "prop:pull:" + hit.id);
        }
      }
      if ((shot === "load" || shot === "timber") && t === 1) interact(rifle);
      // Top off the same rifle after shooting the shelf, before dropping it.
      if (shot === "load" && t === 130) edge("reload");
      if (shot === "blast" && t === 154) edge("reload");
      if (shot === "edge" && t === 100) interact();
      // The standalone material run starts empty-handed.
      if (this.panel && held < 0 && t === 1) interact(rifle);
      if (shot === "timber" || this.panel) {
        const timberStart = t < timber.wall ? timber.boxes : timber.wall;
        const age = t - (this.panel ? materialBurst.start : timberStart);
        const end = this.panel
          ? materialBurst.rounds * materialBurst.spacing
          : timber.burstTicks;
        frame.buttons.fire = age >= 0 && age < end;
        if (age === 0) edge("fire");
        if (age === end) {
          edge("fire", undefined, false);
          if (shot === "timber") edge("reload");
        }
      }
      if (fireTicks[shot]?.includes(t))
        edge("fire", shot === "flotation" ? toss : undefined);
    }
    const view: EquipmentIntent =
      EQUIPMENT[held]?.kind === "basketball"
        ? toss
        : {
            kind: "tool",
            direction,
            orientation,
            origin: camera.position,
            projection: camera.projectionMatrix,
            autoAim: false,
            manual: false,
            targetIndex: -1,
          };
    return {
      frame,
      tick,
      deadlineMs,
      view,
      transitions,
      cancelled: false,
      viewYaw: camera.rotation.y,
    };
  }

  // Sample the actual outcomes, not a tally of the attempted inputs.
  observe(
    world: ISharedWorld,
    player: number,
    firstBall?: Vector3Like,
    scene?: Scene,
  ) {
    const { shot, warmup, time, last } = this.frame;
    if (warmup) return;
    const r = this.results;
    if (scene) this.environment.observe(this.frame, scene);
    if (this.panel && scene) {
      const panel = this.panel;
      if (!this.burst && time >= burstTime)
        this.burst = panelEffects(scene, panel, this.props.current!.marks);
      if (last && this.burst)
        r.materials[panel.id] = {
          burst: this.burst,
          settled: panelEffects(scene, panel, this.props.current!.marks),
        };
    }
    if (shot === "court" && firstBall && time < courtShots[1].start) {
      if (HOOPS[1].rim.distanceTo(firstBall) < 0.85) this.nearRim = true;
      if (
        !r.missed &&
        this.nearRim &&
        firstBall.y < 1 &&
        !world.scores().get(player)
      )
        r.missed = true;
    }
    // Check the running total before the third pickup so reversing the
    // two makes can't pass just because the final total is still five.
    if (shot === "court" && time === courtShots[2].start)
      r.madeTwo = world.scores().get(player) === 2;
    // Sleeping props lose their thrower, so capture the splash when it
    // happens even if BENCH_FRAMES holds this view for several more seconds.
    if (
      shot === "flotation" &&
      this.poolCrate?.model === "crate" &&
      this.poolCrate.data.thrower === player &&
      this.poolCrate.wet
    )
      r.flotation = true;
    if (shot === "pachinko" && !this.drums)
      this.drums = this.props.current!.parts.filter(
        (p) => p.model === "drum" && p.position.y > BARREL_RAMP.height,
      );
    if (shot === "timber")
      r.peakFragments = Math.max(
        r.peakFragments,
        this.props.current!.wood.movingFragments,
      );
    if (!last) return;
    const parts = this.props.current!.parts;
    switch (shot) {
      case "court":
        r.madeThree = r.madeTwo && world.scores().get(player) === 5;
        break;
      case "range": {
        const hits = world.records<PracticeHit>(PLATE_SCOPE);
        r.targets = TARGETS.filter(
          (target) => hits.get(target.plateId)?.damage === TARGET_HP,
        ).length;
        break;
      }
      case "load":
        r.load = parts.some((p) => p.model === "shelf" && p.position.y < 1.3);
        break;
      case "timber":
        for (const p of parts) {
          if (p.model === "crate") {
            const count =
              p.data.panels?.filter((panel) => panel.damage >= sheetHealth)
                .length ?? 0;
            if (count) r.crates++;
            r.panels += count;
          } else if (p.broken && p.model === "plank") r.planks++;
          else if (p.broken && (p.model === "rail" || p.model === "post"))
            r.supports++;
        }
        break;
      case "impact":
        r.impact = parts.some(
          (p) =>
            p.model === "brick" &&
            Math.abs(p.position.x - (LAB.pivot[0] - 1.45)) > 0.25,
        );
        break;
      case "articulation":
        r.articulation = parts.some(
          (p) =>
            p.model === "torso" && p.anchor === "dummy" && p.position.y < 1.7,
        );
        break;
      case "pachinko":
        r.dummies = parts.filter(
          (p) =>
            p.model === "torso" &&
            p.anchor?.startsWith("drop") &&
            p.position.y < pegCenters[0].y,
        ).length;
        r.barrels = this.drums!.filter(
          (p) => p.position.y < pegCenters[0].y,
        ).length;
        break;
      case "blast":
        r.detonations = parts.filter(
          (p) => p.model === "explosive" && p.broken,
        ).length;
        break;
      case "edge":
        r.edgeFracture = !!scene && hasEdgeFracture(scene);
        break;
    }
  }
  verifyMaterials() {
    const { materials } = this.results;
    for (const panel of impactPanels) {
      const result = materials[panel.id];
      if (!result || !checkPanel(panel, result))
        throw Error(
          `Incomplete ${panel.label} impacts. ${JSON.stringify(result) ?? "Missing panel."}`,
        );
    }
    return { materials };
  }

  // Reject incomplete passes before publishing performance numbers. A
  // failed release can otherwise make a regression look like a speedup.
  verify() {
    const r = this.results;
    const missing = Object.entries(r).flatMap(([key, value]) =>
      value === false ? [key] : [],
    );
    const exact = (label: string, actual: number, expected: number) => {
      if (actual !== expected) missing.push(`${label} (${actual}/${expected})`);
    };
    exact("targets", r.targets, TARGETS.length);
    exact("box rounds", r.boxRounds, WEAPONS.dragon.magazine);
    exact("plank rounds", r.plankRounds, WEAPONS.dragon.magazine);
    exact("crates", r.crates, 6);
    exact("dummies", r.dummies, DROP_SLOTS.length);
    exact("barrels", r.barrels, BARREL_RAMP.barrels);
    exact("detonations", r.detonations, 3);
    // Allow minor differences in how the last boards fall. Require the
    // equivalent of both faces of every box and nearly the whole wall.
    if (r.panels < 12) missing.push(`only ${r.panels} broken panels`);
    if (r.planks < 10) missing.push(`only ${r.planks} broken planks`);
    if (!r.peakFragments) missing.push("no moving wood fragments");
    if (missing.length)
      throw Error(
        `Incomplete gameplay in benchmark. Check ${missing.join(", ")}.`,
      );
    this.verifyMaterials();
    return { ...this.results, environment: this.environment.verify() };
  }
}
