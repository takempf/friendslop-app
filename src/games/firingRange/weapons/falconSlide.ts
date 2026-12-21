import {
  BufferGeometry,
  Float32BufferAttribute,
  ShapeUtils,
  Vector2,
  Vector3,
} from "three";
import { WeaponMesh } from "./weaponMesh";
import { WEAPONS } from "@/gameplay/equipment/weapons";

// Model space is in millimetres. All longitudinal coordinates increase
// from the muzzle towards the player.
const dimensions = {
  muzzle: WEAPONS.falcon9.muzzleZ * 1000,
  bore: 16,
  barrelRadius: 9.3,
  boreRadius: 4.8,
  guideRadius: 9.6,
  guideRecess: 4.5,
  halfWidth: 13.6,
  height: 30,
  rise: 9.2,
  heel: 69,
  rake: 0.19,
  portCenter: -29,
  portLength: 34,
  sill: 12.5,
  portRadius: 2,
  wall: 0.45,
  clearance: 0.28,
};

export function falconProfile(options: Partial<typeof dimensions> = {}) {
  const d = { ...dimensions, ...options };
  const nose = d.muzzle + 2;
  const stroke = d.portLength + 4;
  const guideEnd = nose + 34;
  const guideLip = d.guideRecess - 0.8;
  return {
    ...d,
    nose,
    stroke,
    shoulder: d.height - d.rise,
    guideEnd,
    guideLip,
    guideY: guideLip - d.clearance - d.guideRadius,
    frameFront: guideEnd - 1.5,
    front: d.portCenter - d.portLength / 2,
    rear: d.portCenter + d.portLength / 2,
    release: new Vector3(
      d.halfWidth - 2.6,
      d.sill + 8.5 - d.bore,
      d.portCenter,
    ).multiplyScalar(0.001),
  };
}

export const profile = falconProfile();
type Profile = typeof profile;

type Sample = { p: Vector3; n: Vector3 };
type Ring = Sample[];

// Join matching profile edges without capping intermediate sections.
// Smooth regions carry their own normals, independent of tessellation.
// End faces and the inside edges of the window have distinct flat normals.
class Skin {
  private positions: number[] = [];
  private normals: number[] = [];

  triangle(a: Sample, b: Sample, c: Sample, smooth = false) {
    const flat = smooth
      ? null
      : new Vector3()
          .subVectors(b.p, a.p)
          .cross(new Vector3().subVectors(c.p, a.p))
          .normalize();
    for (const { p, n } of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z);
      const v = flat ?? n;
      this.normals.push(v.x, v.y, v.z);
    }
  }

  band(a: Ring, b: Ring, first = 0, end = a.length, smooth = true) {
    for (let i = first; i < end; i++) {
      const j = (i + 1) % a.length;
      this.triangle(a[i], a[j], b[j], smooth);
      this.triangle(a[i], b[j], b[i], smooth);
    }
  }

  cap(rim: Ring, back: boolean, hole?: Ring) {
    const project = ({ p }: Sample) => new Vector2(p.x, p.y);
    const points = hole ? rim.concat(hole) : rim;
    for (const [a, b, c] of ShapeUtils.triangulateShape(
      rim.map(project),
      hole ? [hole.map(project)] : [],
    ))
      this.triangle(points[a], points[back ? b : c], points[back ? c : b]);
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    return g;
  }
}

// The vertical flank blends into a shallow cubic arch. Its end tangents
// are vertical at the shoulder and horizontal at the centreline. The
// insert and the inside wall follow the same curve at a normal offset.
function flank(d: Profile, inset: number, floor = d.sill) {
  const edge: Ring = [];
  const sample = (x: number, y: number, nx: number, ny: number) => {
    const n = new Vector3(nx, ny, 0).normalize();
    edge.push({ p: new Vector3(x, y, 0).addScaledVector(n, -inset), n });
  };
  for (let i = 0; i <= 5; i++)
    sample(
      d.halfWidth,
      floor + d.portRadius * (1 - Math.cos((i * Math.PI) / 10)),
      1,
      0,
    );
  const w = d.halfWidth,
    r = d.rise;
  const side = 0.62,
    top = 0.57;
  for (let i = 0; i <= 20; i++) {
    const t = i / 20,
      s = 1 - t;
    // Cubic control points (1,0), (1,side), (top,1), (0,1).
    const x = w * (s * s * s + 3 * s * s * t + 3 * top * s * t * t);
    const y =
      d.shoulder + r * (3 * side * s * s * t + 3 * s * t * t + t * t * t);
    const dx = -w * (2 * (1 - top) * s * t + top * t * t);
    const dy = r * (side * s * s + 2 * (1 - side) * s * t);
    sample(x, y, dy, -dx);
  }
  return edge;
}

function section(d: Profile, z: number, inset: number, base: number, rake = 0) {
  const right = flank(d, inset);
  const left = right
    .slice(0, -1)
    .reverse()
    .map(({ p, n }) => ({
      p: new Vector3(-p.x, p.y, 0),
      n: new Vector3(-n.x, n.y, 0),
    }));
  const bottom: Ring = [];
  for (const sign of [-1, 1]) {
    for (let i = 0; i <= 3; i++) {
      const a = ((sign < 0 ? i : 3 - i) * Math.PI) / 6;
      const n = new Vector3(sign * Math.cos(a), -Math.sin(a), 0);
      const p = new Vector3(
        sign * (d.halfWidth - 1),
        base + 1,
        0,
      ).addScaledVector(n, 1 - inset);
      bottom.push({ p, n });
    }
  }
  const ring = [...right, ...left, ...bottom];
  for (const { p } of ring) p.z = z - p.y * rake;
  return ring;
}

// Round the two lower corners of the window in the plane of the wall.
function portEdge(d: Profile, ring: Ring, sign: number) {
  const r = d.portRadius;
  for (const { p } of ring) {
    const dy = d.sill + r - p.y;
    if (dy <= 0) break;
    p.z += sign * (r - Math.sqrt(Math.max(0, r * r - dy * dy)));
  }
  return ring;
}

function socket(d: Profile, z: number) {
  const r = d.barrelRadius + d.clearance;
  return Array.from({ length: 48 }, (_, i) => {
    const a = (i * Math.PI) / 24;
    const n = new Vector3(-Math.cos(a), -Math.sin(a), 0);
    return { p: new Vector3(0, d.bore, z).addScaledVector(n, -r), n };
  });
}

export function slide(d = profile) {
  const kit = new WeaponMesh();
  const metal = new Skin(),
    lining = new Skin();
  const end = flank(d, 0).length - 1;
  const tip = section(d, d.nose, 0.75, d.guideRecess);
  const heel = section(d, d.heel, 0.75, 0, d.rake);
  const opening = socket(d, d.nose);
  const throat = socket(d, d.nose + 2);
  metal.cap(tip, false, opening);
  lining.band(throat, opening);
  metal.cap(heel, true);

  function sweep(skin: Skin, inside: boolean) {
    const inset = inside ? d.wall : 0;
    const start = section(d, d.nose + 2, inset, d.guideRecess);
    const front = portEdge(d, section(d, d.front, inset, 0), 1);
    const rear = portEdge(d, section(d, d.rear, inset, 0), -1);
    const back = section(d, d.heel - 2, inset, 0, d.rake);
    const rings = [
      start,
      section(d, d.guideEnd - 7, inset, d.guideRecess),
      section(d, d.guideEnd - 3, inset, d.guideLip),
      section(d, d.guideEnd, inset, 0),
      front,
      rear,
      back,
    ];
    if (inside) {
      skin.cap(start, true, throat);
      skin.cap(back, false);
      for (const ring of rings) for (const sample of ring) sample.n.negate();
      rings.reverse();
    } else {
      const lip = section(d, d.nose + 0.35, 0.18, d.guideRecess);
      const rim = section(d, d.heel - 0.35, 0.18, 0, d.rake);
      const muzzleNormal = new Vector3(0, 0, -1);
      const heelNormal = new Vector3(0, d.rake, 1).normalize();
      for (const { n } of tip) n.copy(muzzleNormal);
      for (const { n } of heel) n.copy(heelNormal);
      for (const { n } of lip) n.lerp(muzzleNormal, 0.35).normalize();
      for (const { n } of rim) n.lerp(heelNormal, 0.35).normalize();
      skin.band(tip, lip);
      skin.band(lip, start);
      skin.band(back, rim);
      skin.band(rim, heel);
    }
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1],
        b = rings[i];
      const window = inside ? a === rear : a === front;
      skin.band(a, b, window ? end : 0);
    }
    return { front, rear };
  }

  const outer = sweep(metal, false),
    inner = sweep(lining, true);
  metal.band(outer.front, inner.front, 0, end, false);
  metal.band(inner.rear, outer.rear, 0, end, false);
  metal.band(
    [inner.front[0], inner.rear[0]],
    [outer.front[0], outer.rear[0]],
    0,
    1,
    false,
  );
  metal.band(
    [outer.front[end], outer.rear[end]],
    [inner.front[end], inner.rear[end]],
    0,
    1,
    false,
  );
  kit.add("silver", metal.geometry());
  kit.add("graphite", lining.geometry());
  return kit.finish();
}

export function barrel(kit: WeaponMesh, d = profile) {
  const {
    muzzle,
    bore,
    boreRadius: inner,
    barrelRadius: outer,
    nose,
    guideEnd,
    guideY,
    guideRadius,
  } = d;
  kit.turned(
    "silver",
    bore,
    [
      [muzzle + 1, inner],
      [muzzle, inner + 0.3],
      [muzzle, outer - 0.65],
      [muzzle + 0.65, outer],
      [d.front, outer],
      [d.front, 0],
    ],
    0,
    48,
  );
  kit.turned(
    "recess",
    bore,
    [
      [d.front - 0.5, 0],
      [d.front - 0.5, inner],
      [muzzle + 1, inner],
    ],
    0,
    48,
  );
  kit.turned(
    "silver",
    guideY,
    [
      [guideEnd - 3, 6],
      [nose + 2, 6],
      [nose + 1, 7],
      [nose + 2, guideRadius],
      [guideEnd - 3, guideRadius],
      [guideEnd - 3, 6],
    ],
    0,
    48,
  );
  kit.turned(
    "satin",
    guideY,
    [
      [nose + 1.5, 0],
      [nose + 1.5, 5.6],
      [nose + 2, 5.9],
      [guideEnd + 3, 5.9],
      [guideEnd + 3, 0],
    ],
    0,
    48,
  );

  const hood = new Skin();
  const lip = (sign: number, bevel: number) => {
    const ring = flank(d, d.wall + d.clearance + bevel, d.sill + d.clearance);
    const z = sign === 1 ? d.front : d.rear;
    for (const { p } of ring) p.z = z + sign * (d.clearance + 0.45 - bevel);
    return portEdge(d, ring, sign);
  };
  const front = lip(1, 0),
    rear = lip(-1, 0);
  const first = lip(1, 0.45),
    last = lip(-1, 0.45);
  const end = front.length - 1;
  hood.band(first, front, 0, end, false);
  hood.band(front, rear, 0, end);
  hood.band(rear, last, 0, end, false);
  const underside = new Skin();
  for (const ring of [first, front, rear, last]) {
    const p = ring[0].p.clone().setX(0);
    ring.push({ p, n: new Vector3(0, -1, 0) });
  }
  underside.cap(first, false);
  underside.cap(last, true);
  underside.band(first, front, end, first.length, false);
  underside.band(front, rear, end, front.length, false);
  underside.band(rear, last, end, last.length, false);
  kit.add("chamber", hood.geometry());
  kit.add("iron", underside.geometry());

  // Dark well visible through the open port.
  kit.shell("recess", [
    [d.front, d.halfWidth - 1.5, 1, d.sill - 0.5, 1],
    [d.rear + d.stroke + 1, d.halfWidth - 1.5, 1, d.sill - 0.5, 1],
  ]);
}
