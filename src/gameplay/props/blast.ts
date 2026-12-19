import type { Vector3 } from "three";
import { crateFaces, sheetHealth } from "./crate";
import type { PropWorld } from "./PropWorld";

export interface Blast {
  id: number;
  origin: Vector3;
  vent: Vector3;
  seed: number;
}

// Collect the whole chain before any impulse moves a drum. Each drum can
// ignite once, including when two neighbours are both inside its radius.
export function ignitionChain(
  props: PropWorld,
  impact: Vector3,
  direct?: number,
) {
  const burning = new Map<number, Vector3>();
  function igniteNear(origin: Vector3) {
    for (const p of props.parts) {
      const id = p.data.physicsProp;
      if (
        p.model === "explosive" &&
        !p.broken &&
        !burning.has(id) &&
        p.position.distanceToSquared(origin) <= 2.7 ** 2
      )
        burning.set(id, p.position.clone().sub(origin).normalize());
    }
  }
  // The puncture vents out of the damaged skin. Secondary bursts follow
  // the pressure wave away from the drum that set them off.
  if (direct !== undefined)
    burning.set(
      direct,
      impact.clone().sub(props.parts[direct].position).normalize(),
    );
  else igniteNear(impact);
  for (const id of burning.keys()) igniteNear(props.parts[id].position);
  return burning;
}

// A short destructive core inside the wider impulse. Project the pressure
// source onto each exposed sheet in its current pose, including loose lids.
// Compute contacts before the first fracture changes any body or grip IDs.
export function blastContacts(props: PropWorld, origin: Vector3) {
  const hits = [];
  for (const p of props.bodies()) {
    const panels = p.data.panels;
    if (!panels || p.broken || p.position.distanceToSquared(origin) > 9)
      continue;
    const local = origin
      .clone()
      .sub(p.position)
      .applyQuaternion(p.rotation.clone().invert());
    for (const [face, panel] of panels.entries()) {
      if (
        panel.damage >= sheetHealth ||
        (p.singleFace !== undefined && p.singleFace !== face)
      )
        continue;
      const sheet = p.board?.sheet ?? crateFaces[face];
      if (
        !sheet.solid &&
        p.singleFace === undefined &&
        local.dot(sheet.normal) < sheet.offset
      )
        continue;
      const hit = local
        .clone()
        .applyQuaternion(sheet.rotation.clone().invert());
      const limit = sheet.outline[2];
      hit.x = Math.max(-limit.x, Math.min(limit.x, hit.x));
      hit.y = Math.max(-limit.y, Math.min(limit.y, hit.y));
      hit.z = sheet.offset;
      hit.applyQuaternion(sheet.rotation);
      const direction = hit.clone().sub(local);
      if (direction.lengthSq() > 1.35 ** 2) continue;
      hits.push({
        prop: props.sourceId(p.data.physicsProp),
        face,
        hit,
        direction,
      });
    }
  }
  return hits;
}
