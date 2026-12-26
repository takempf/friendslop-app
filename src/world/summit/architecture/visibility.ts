import {
  Box3,
  Frustum,
  Matrix4,
  Plane,
  Sphere,
  Vector3,
  type Camera,
} from "three";
import { COURT } from "@/constants/basketball";
import { inLab } from "@/constants/lab";
import { inRange } from "@/constants/range";
import { gates } from "@/world/summit/fixtures/fixtures";
import { rooms, type Zone } from "@/world/summit/layout";

type Wing = keyof typeof gates;
const wings: Wing[] = ["lab", "court", "range"];

// Doorway clipping is valid only for an eye inside the building. Include
// the recessed pool and use the stepped lab footprint, not its overall bounds.
const interiors = rooms.flatMap((room) =>
  room.slabs.map(
    ({ center: [x, y, z], size: [w, h, d] }) =>
      new Box3(
        new Vector3(x - w / 2, y + h / 2, z - d / 2),
        new Vector3(x + w / 2, room.ceiling, z + d / 2),
      ),
  ),
);

function opening(key: Wing) {
  const {
    center: [x, , z],
    clearance,
    width,
  } = gates[key];
  // Include the bevels and both faces of the jamb.
  return new Box3().setFromCenterAndSize(
    new Vector3(x, clearance / 2, z),
    key === "lab"
      ? new Vector3(0.6, clearance + 0.1, width + 0.1)
      : new Vector3(width + 0.1, clearance + 0.1, 0.6),
  );
}
const doors = {
  lab: opening("lab"),
  range: opening("range"),
  court: opening("court"),
};
export const windows = rooms.flatMap((room) =>
  room.pieces.flatMap((piece) =>
    // The glass impact sample is backed by steel inside the range.
    "bays" in piece && room.zone !== "range"
      ? [
          {
            zone: room.zone,
            box: new Box3().setFromCenterAndSize(
              new Vector3(...piece.center),
              new Vector3(...piece.size),
            ),
          },
        ]
      : [],
  ),
);
export const glazing = windows.map(({ box }) => box);

// The wide end of the lab extends alongside both the range and court.
// Z alone cannot distinguish props in the blast bay from court equipment.
function inCourt(p: Vector3) {
  return (
    p.z >= COURT.entryZ &&
    p.z <= COURT.z + COURT.halfWidth &&
    Math.abs(p.x - COURT.x) <= COURT.halfLength
  );
}

// The three wings all open into the atrium. A ray between two wings
// must cross the exit and the destination door, in that order.
function inside(p: Vector3): Zone {
  if (inRange(p)) return "range";
  if (inLab(p)) return "lab";
  if (inCourt(p)) return "court";
  return "atrium";
}

// Use the doorway's centre plane away from the threshold. At a threshold
// the eye can lie between the two faces, so keep both sides conservatively.
class Portal {
  private planes = [new Plane(), new Plane(), new Plane(), new Plane()];
  private corners = [
    new Vector3(),
    new Vector3(),
    new Vector3(),
    new Vector3(),
  ];
  private center = new Vector3();
  private vertex = new Vector3();
  active = false;

  update(wing: Wing, eye: Vector3) {
    const box = doors[wing];
    box.getCenter(this.center);
    const axis = wing === "lab" ? "x" : "z";
    this.active = Math.abs(eye[axis] - this.center[axis]) > 0.5;
    if (!this.active) return;
    const [a, b, c, d] = this.corners;
    a.copy(box.min);
    b.copy(box.min).setY(box.max.y);
    c.copy(box.max);
    d.copy(box.max).setY(box.min.y);
    for (const corner of this.corners) corner[axis] = this.center[axis];
    for (let i = 0; i < 4; i++) {
      const plane = this.planes[i].setFromCoplanarPoints(
        eye,
        this.corners[i],
        this.corners[(i + 1) % 4],
      );
      if (plane.distanceToPoint(this.center) < 0) plane.negate();
    }
  }

  intersects(box: Box3) {
    if (!this.active) return true;
    for (const plane of this.planes) {
      const n = plane.normal;
      this.vertex.set(
        n.x > 0 ? box.max.x : box.min.x,
        n.y > 0 ? box.max.y : box.min.y,
        n.z > 0 ? box.max.z : box.min.z,
      );
      if (plane.distanceToPoint(this.vertex) < -0.001) return false;
    }
    return true;
  }

  intersectsSphere(sphere: Sphere) {
    if (!this.active) return true;
    for (const plane of this.planes)
      if (plane.distanceToPoint(sphere.center) < -sphere.radius - 0.001)
        return false;
    return true;
  }
}

// Only clip objects fully behind the partition. A moving prop or trim
// that straddles the opening can be visible outside its projected edges.
function beyond(wing: Wing, minZ: number, maxZ: number, maxX: number) {
  if (wing === "lab") return maxX < doors.lab.min.x;
  if (wing === "range") return maxZ < doors.range.min.z;
  return minZ > doors.court.max.z;
}

export class FacilityView {
  readonly frustum = new Frustum();
  readonly rooms = { atrium: true, court: true, lab: true, range: true };
  private readonly exit = new Portal();
  private readonly entries = {
    lab: new Portal(),
    court: new Portal(),
    range: new Portal(),
  };
  private readonly clip = new Matrix4();
  private readonly previous = new Matrix4();
  private readonly eye = new Vector3();
  zone: Zone = "atrium";
  revision = 0;
  exterior = true;
  // Detail thresholds are calibrated at a fixed 70° vertical field of view.
  distanceScale = 1;

  update(camera: Camera) {
    camera.updateMatrixWorld();
    this.clip.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    if (this.previous.equals(this.clip)) return this;
    this.previous.copy(this.clip);
    this.revision++;
    this.frustum.setFromProjectionMatrix(this.clip);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.distanceScale =
      1 /
      (Math.tan((35 * Math.PI) / 180) * camera.projectionMatrix.elements[5]);
    this.zone = inside(this.eye);
    this.exit.active = false;
    if (!interiors.some((bounds) => bounds.containsPoint(this.eye))) {
      this.exterior = this.rooms.atrium = true;
      for (const wing of wings) {
        this.rooms[wing] = true;
        this.entries[wing].active = false;
      }
      return this;
    }
    if (this.zone !== "atrium") this.exit.update(this.zone, this.eye);
    this.rooms.atrium =
      this.zone === "atrium" ||
      !this.exit.active ||
      this.frustum.intersectsBox(doors[this.zone]);
    for (const wing of wings) {
      const door = doors[wing];
      this.rooms[wing] =
        wing === this.zone ||
        (this.rooms.atrium &&
          (door.distanceToPoint(this.eye) < 0.5 ||
            (this.frustum.intersectsBox(door) && this.exit.intersects(door))));
      if (this.rooms[wing] && wing !== this.zone)
        this.entries[wing].update(wing, this.eye);
    }
    this.exterior = windows.some(({ zone, box }) => this.seesBox(zone, box));
    return this;
  }

  detailDistance(point: Vector3) {
    return this.eye.distanceTo(point) * this.distanceScale;
  }

  seesBox(zone: Zone, box: Box3) {
    if (!this.rooms[zone] || !this.frustum.intersectsBox(box)) return false;
    if (zone === this.zone) return true;
    if (!this.exit.intersects(box)) return false;
    return (
      zone === "atrium" ||
      !beyond(zone, box.min.z, box.max.z, box.max.x) ||
      this.entries[zone].intersects(box)
    );
  }

  // Moving props can cross the doors. Only reject a whole sphere on
  // the far side of a closed portal, never by its original spawn room.
  seesSphere(sphere: Sphere) {
    if (!this.frustum.intersectsSphere(sphere)) return false;
    const { center: p, radius: r } = sphere;
    const zone = inside(p);
    if (
      zone === this.zone ||
      zone === "atrium" ||
      !beyond(zone, p.z - r, p.z + r, p.x + r)
    )
      return true;
    return (
      this.rooms[zone] &&
      this.exit.intersectsSphere(sphere) &&
      this.entries[zone].intersectsSphere(sphere)
    );
  }
}

const views = new WeakMap<Camera, FacilityView>();
export function facilityView(camera: Camera) {
  let view = views.get(camera);
  if (!view) views.set(camera, (view = new FacilityView()));
  return view.update(camera);
}

export function exteriorVisible(camera: Camera) {
  return facilityView(camera).exterior;
}
