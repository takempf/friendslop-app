import {
  MathUtils,
  Vector3,
  type InstancedMesh,
  type Mesh,
  type Scene,
} from "three";
import { impactBay, impactPanels } from "@/constants/range";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { WEAPONS } from "@/gameplay/equipment/weapons";
import {
  sprayMaterial,
  type ImpactParticles,
} from "@/gameplay/impacts/ImpactParticles";
import type { SummitProps } from "@/world/summit/props";
import { isStone } from "@/gameplay/impacts/impactSurface";

type Panel = (typeof impactPanels)[number];

export const concreteEdge = impactPanels[0].z + impactBay.width / 2;

// A previous miss can also leave a wrapped mark elsewhere in the facility.
// Require fracture vertices on the return of this specific slab.
export function hasEdgeFracture(scene: Scene) {
  const mesh = scene.getObjectByName("props:wrapped-breaks") as Mesh;
  if (!mesh.visible) return false;
  const { position, stonePatch } = mesh.geometry.attributes;
  for (let i = 0; i < mesh.geometry.drawRange.count; i++) {
    const depth = position.getX(i) - impactBay.face;
    if (
      stonePatch.getX(i) >= 0 &&
      depth > 0.001 &&
      depth < 0.2 &&
      Math.abs(position.getZ(i) - concreteEdge) < 0.001 &&
      Math.abs(position.getY(i) - impactBay.y) < 0.25
    )
      return true;
  }
  return false;
}

// Four identical bursts fit in a single magazine. The last plume has time
// to settle before the next sample enters the measurement.
export const materialBurst = {
  rounds: 7,
  start: 36,
  spacing: Math.round(WEAPONS.dragon.interval / PHYSICS_STEP),
  seconds: 4,
};
// Four physics ticks past the last shot, the short glass sprays from the
// final three rounds are still in flight.
export const burstTime =
  (materialBurst.start +
    (materialBurst.rounds - 1) * materialBurst.spacing +
    4) *
  PHYSICS_STEP;

export function materialView(
  panel: Panel,
  time: number,
  eye: Vector3,
  focus: Vector3,
) {
  const sweep = MathUtils.smoothstep(time, 0.5, 1.27);
  const close = MathUtils.smoothstep(time, 1.05, 1.9);
  const side = MathUtils.smoothstep(time, 1.25, 3.6);
  eye.set(
    impactBay.face - 2.1 + 0.95 * close,
    1.83,
    panel.z - 1.25 + 1.95 * side,
  );
  focus.set(
    impactBay.face,
    impactBay.y + 0.12 * Math.sin(sweep * 2 * Math.PI),
    panel.z - 0.39 + 0.78 * sweep - 0.39 * side,
  );
}

function onFace(panel: Panel, p: Vector3) {
  return (
    Math.abs(p.x - impactBay.face) < 0.01 &&
    Math.abs(p.z - panel.z) < impactBay.width / 2 &&
    Math.abs(p.y - impactBay.y) < impactBay.height / 2
  );
}

// Inspect submitted particle and decal instances in the actual game scene.
// Ignore damage carried over from earlier stations, even on the same wall.
export function panelEffects(
  scene: Scene,
  panel: Panel,
  marks: SummitProps["marks"],
) {
  const point = new Vector3();
  let hits = 0;
  for (const mark of marks.values()) {
    if (
      mark.prop === undefined &&
      mark.surface === panel.surface &&
      onFace(panel, mark.point)
    )
      hits++;
  }
  const batch = scene.getObjectByName("range:particles") as ImpactParticles;
  const { pointAge, reflectionMaterial } = batch.geometry.attributes;
  let sprays = 0;
  for (let i = 0; batch.visible && i < batch.geometry.instanceCount; i++) {
    if (
      onFace(panel, point.fromBufferAttribute(pointAge, i)) &&
      reflectionMaterial.getW(i) === sprayMaterial[panel.surface]
    )
      sprays++;
  }
  function decals(name: string) {
    const mesh = scene.getObjectByName(name) as InstancedMesh;
    let count = 0;
    const patch = mesh.geometry.attributes.stonePatch;
    for (let i = 0; mesh.visible && i < mesh.count; i++) {
      point.fromArray(mesh.instanceMatrix.array, i * 16 + 12);
      if (!onFace(panel, point)) continue;
      if (
        patch &&
        isStone(panel.surface) &&
        patch.getY(i) !== Number(panel.surface === "obsidian")
      )
        continue;
      count++;
    }
    return count;
  }
  return {
    hits,
    sprays,
    holes: decals(
      panel.surface === "glass" ? "props:glass-marks" : "props:bullet-holes",
    ),
    breaks: decals("props:stone-breaks"),
  };
}

export type PanelResult = {
  burst: ReturnType<typeof panelEffects>;
  settled: ReturnType<typeof panelEffects>;
};

export function checkPanel(panel: Panel, { burst, settled }: PanelResult) {
  const expected = materialBurst.rounds;
  const marked = (s: PanelResult["burst"]) =>
    s.hits === expected &&
    s.holes === expected &&
    s.breaks === (isStone(panel.surface) ? expected : 0);
  return (
    burst.sprays === (panel.surface === "glass" ? 3 : expected) &&
    settled.sprays === 0 &&
    marked(burst) &&
    marked(settled)
  );
}
