import { metalF0 } from "@/assets/models/weapons/metals";
import { readFileSync } from "node:fs";
import {
  Box3,
  Color,
  Euler,
  LinearSRGBColorSpace,
  Mesh,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  SRGBColorSpace,
  NoColorSpace,
  Texture,
  Vector2,
  Vector3,
} from "three";
import { expect, it, onTestFinished } from "vitest";
import { kestrel } from "@/assets/models/sceneModels";
import {
  advanceWeapon,
  freshWeapon,
  reloadWeapon,
  WEAPONS,
} from "@/gameplay/equipment/weapons";
import { SWING } from "@/gameplay/equipment/revolver";
import { RangeSession } from "../RangeSession";
import { checkSkin } from "./checkSkin";
import { kestrelFinish } from "./kestrelFinish";
import { kestrelRig } from "./kestrel";
import { GunPose, ShotSpread } from "./gunPose";

function rig() {
  const map = new Texture(),
    normalMap = new Texture(),
    orm = new Texture();
  const model = kestrelRig(kestrelFinish(map, normalMap, orm));
  onTestFinished(() => {
    model.dispose();
    map.dispose();
    normalMap.dispose();
    orm.dispose();
  });
  return model;
}

it("keeps every Kestrel part closed and outward facing, including the empty drum and far copy", () => {
  for (const geometry of Object.values(kestrel)) checkSkin(geometry);
});

it("preserves area in the finish UVs, including channel walls and small bevels", () => {
  const a = new Vector2(),
    b = new Vector2(),
    c = new Vector2();
  for (const geometry of Object.values(kestrel)) {
    const { uv } = geometry.attributes;
    const indices = geometry.index!.array;
    const read = (point: Vector2, index: number) =>
      point.set(uv.getX(index), uv.getY(index));
    let minArea = Infinity;
    for (let i = 0; i < indices.length; i += 3) {
      read(a, indices[i]);
      read(b, indices[i + 1]).sub(a);
      read(c, indices[i + 2]).sub(a);
      minArea = Math.min(minArea, Math.abs(b.cross(c)));
    }
    expect(minArea).toBeGreaterThan(0);
  }
});

it("exports both sockets with -Z forward and +Y facing away from the seating surface", () => {
  const bytes = readFileSync("src/assets/models/weapons/Kestrel.glb");
  const { nodes } = JSON.parse(
    bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)),
  );
  for (const [top, name] of [
    [true, "MountTop"],
    [false, "MountUnder"],
  ] as const) {
    const node = nodes.find((n: { name: string }) => n.name === name);
    const q = node.rotation
      ? new Quaternion().fromArray(node.rotation)
      : new Quaternion();
    const normal = new Vector3(0, 1, 0).applyQuaternion(q);
    expect(normal.y).toBeCloseTo(top ? 1 : -1);
    expect(new Vector3(0, 0, -1).applyQuaternion(q).z).toBeCloseTo(-1);
    const pos = new Vector3().fromArray(node.translation);
    expect(pos.z).toBeCloseTo(top ? -0.0947 : -0.12928, 6);
    const ray = new Raycaster(
      pos.clone().addScaledVector(normal, 0.01),
      normal.clone().negate(),
    );
    const body = new Mesh(kestrel.Body);
    expect(ray.intersectObject(body)[0].distance).toBeGreaterThan(0.0105);
    ray.ray.origin.x = 0.003;
    expect(ray.intersectObject(body)[0].distance).toBeCloseTo(0.01, 6);
  }
});

// Rays start outside the cylinder envelope. Measurements are in model mm.
function halfWidth(mesh: Mesh, side: number, forward: number, up: number) {
  const ray = new Raycaster(
    new Vector3(50 * side, up, -forward).multiplyScalar(0.001),
    new Vector3(-side, 0, 0),
  );
  return ray.intersectObject(mesh)[0].point.x * side * 1000;
}

it.each(["Body", "Distant"] as const)(
  "tapers both flanks of the %s without thinning the grip",
  (part) => {
    const mesh = new Mesh(kestrel[part]);
    // Probe from both sides in model millimetres. The cylinder stands proud,
    // so the metal samples flank the window or sit above it.
    function checkWidth(forward: number, up: number, width: number) {
      for (const side of [-1, 1]) {
        const half = halfWidth(mesh, side, forward, up);
        expect(Math.abs(half - width / 2)).toBeLessThan(0.4);
      }
    }
    checkWidth(196, 17, 27.55);
    checkWidth(95, 17, 29.42);
    checkWidth(31, -30, 29.53);
    // Follow the crown across the shield, strap and barrel root. A wider
    // front section used to project past the cheeks in the rear view.
    checkWidth(0, 32, 21.8);
    checkWidth(14, 32, 22.6);
    checkWidth(31, 32, 23.3);
    checkWidth(55, 32, 23.7);
    if (part === "Body") {
      // Across the hammer slot the waist stays full while both cheeks
      // slope in continuously, well before the shoulder bevel starts.
      checkWidth(-18, 4, 29.4);
      checkWidth(-18, 12, 27);
      checkWidth(-18, 20, 24.4);
      checkWidth(-18, 24, 23.2);
    }
    checkWidth(-42, -6, 26.05);
    checkWidth(-27, -37, 32.95);
    checkWidth(-45, -73, 42.86);
    checkWidth(-50, -100, 37.84);
  },
);

it("recesses the tang retainer and keeps the full palm depth", () => {
  const mesh = new Mesh(kestrel.Body);
  const rear = (x: number, up: number) => {
    const ray = new Raycaster(
      new Vector3(x, up, 100).multiplyScalar(0.001),
      new Vector3(0, 0, -1),
    );
    return ray.intersectObject(mesh)[0].point.z * 1000;
  };
  expect(rear(2.5, -8.65) - rear(0, -8.65)).toBeCloseTo(0.27, 2);
  expect(rear(2, -8.65)).toBeCloseTo(rear(0, -8.65), 2);
  expect(rear(0, -37)).toBeCloseTo(54.08, 1);
  expect(rear(0, -73)).toBeCloseTo(75.9, 1);
  expect(rear(0, -100)).toBeCloseTo(80.14, 1);
});

// Ignore UV seams and count unique angles around a turned surface.
function ringSegments(
  part: "Round" | "Case" | "Loader",
  radius: number,
  depth: number,
) {
  const { position } = kestrel[part].attributes;
  const points = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i);
    if (
      Math.abs(1000 * Math.hypot(x, y) - radius) < 0.001 &&
      Math.abs(position.getZ(i) * 1000 + depth) < 0.001
    )
      points.add(Math.atan2(y, x));
  }
  return points.size;
}

it.each(["Round", "Case"] as const)(
  "keeps a round rim and primer on the %s in the close reload view",
  (part) => {
    expect(ringSegments(part, 6.53, 0.24)).toBeGreaterThanOrEqual(36);
    expect(ringSegments(part, 2.51, 0.025)).toBeGreaterThanOrEqual(28);
  },
);

it("rounds both the carrier and the raised speedloader collar", () => {
  expect(ringSegments("Loader", 21.3382, -9)).toBeGreaterThanOrEqual(48);
  expect(ringSegments("Loader", 21.6212, -6)).toBeGreaterThanOrEqual(48);
});

it("carries both barrel flutes through the muzzle chamfer and the distant silhouette", () => {
  const body = new Mesh(kestrel.Body);
  const distant = new Mesh(kestrel.Distant);
  const { muzzleZ, boreY } = WEAPONS.kestrel;
  const face = -1000 * muzzleZ - 0.001;
  for (const side of [-1, 1]) {
    // The rear run-out ends at 96 mm. The floor follows the barrel taper
    // until the edge break, even where the old pocket used to turn up.
    const floor = (forward: number) => halfWidth(body, side, forward, 28.35);
    expect(floor(90) - floor(102)).toBeGreaterThan(1.5);
    for (const forward of [102, 132, 171, 189, 197.2]) {
      expect(floor(forward)).toBeCloseTo(10.14 - 0.00765 * (forward - 132), 2);
    }
    expect(floor(face)).toBeCloseTo(8.95, 2);
    expect(halfWidth(distant, side, face, 28.35)).toBeCloseTo(9, 0);

    // Trace from the flash axis and from outside at the narrowest part
    // of each scallop. The crown recess and the exit lip must stay apart.
    const axis = new Vector3(0, boreY, -face / 1000);
    const radial = new Vector3(side, 0.7, 0).normalize();
    const inside = new Raycaster(axis, radial).intersectObject(body)[0];
    const outside = new Raycaster(
      axis.clone().addScaledVector(radial, 0.03),
      radial.clone().negate(),
    ).intersectObject(body)[0];
    expect(inside.distance * 1000).toBeCloseTo(9.06, 2);
    expect(outside.point.distanceTo(inside.point) * 1000).toBeCloseTo(3.66, 2);
  }
});

it("breaks the hammer slot on both sides and blends the relief out above the tang", () => {
  const body = new Mesh(kestrel.Body);
  for (const side of [-1, 1]) {
    const slot = (back: number) =>
      new Raycaster(
        new Vector3(0, 0.013, back / 1000),
        new Vector3(side, 0, 0),
      ).intersectObject(body)[0].distance * 1000;
    expect(slot(26)).toBeCloseTo(4.54, 2);
    expect(slot(27.5)).toBeCloseTo(4.81, 2);
    expect(slot(27.9)).toBeCloseTo(5.33, 2);
    expect(halfWidth(body, side, -27.9, 13) - slot(27.9)).toBeGreaterThan(3.8);
  }
  // Rear-facing rays hit the blind slot, then the channel and the plain land.
  const rear = (x: number, up: number) =>
    new Raycaster(
      new Vector3(x, up, 100).multiplyScalar(0.001),
      new Vector3(0, 0, -1),
    ).intersectObject(body)[0].point.z * 1000;
  expect(rear(0, 13)).toBeCloseTo(6.77, 2);
  for (const side of [-1, 1]) {
    const inset = (up: number) => rear(side * 4.75, up) - rear(0, up);
    expect(inset(9)).toBeCloseTo(1, 1);
    expect(inset(6)).toBeCloseTo(0.7, 1);
    expect(inset(4)).toBeCloseTo(0.26, 1);
  }
  expect(rear(0, -0.1)).toBeCloseTo(40.95, 2);
});

it("keeps all six raised ratchet teeth on the moving extractor", () => {
  const mesh = new Mesh(kestrel.Extractor);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  function height(angle: number) {
    ray.ray.origin.set(
      0.0045 * Math.cos(angle),
      0.0045 * Math.sin(angle),
      0.01,
    );
    return ray.intersectObject(mesh)[0].point.z * 1000;
  }
  for (let i = 0; i < 6; i++) {
    const start = (i * Math.PI) / 3;
    const crest = height(start + Math.PI / 4);
    const valley = height(start + Math.PI / 72);
    expect(crest - valley).toBeCloseTo(0.24, 2);
  }
});

it("aligns six full-depth chambers and the bore to the rimmed game round", () => {
  const axis = new Vector3(0, 0, -1);
  const drum = new Mesh(kestrel.Cylinder);
  const body = new Mesh(kestrel.Body);
  const mm = (part: keyof typeof kestrel) =>
    new Box3()
      .setFromObject(new Mesh(kestrel[part]), true)
      .getSize(new Vector3())
      .multiplyScalar(1000);
  expect(mm("Round").z).toBeCloseTo(40.89, 2);
  expect(mm("Case").z).toBeCloseTo(32.64, 2);
  expect(mm("Round").x).toBeCloseTo(13.06);
  expect(mm("Cylinder").x).toBeCloseTo(44.62, 2);
  expect(mm("Cylinder").y).toBeCloseTo(47.4, 2);
  for (let i = 0; i < 6; i++) {
    const t = (i * Math.PI) / 3;
    const origin = new Vector3(
      0.01445 * Math.sin(t),
      0.01445 * Math.cos(t),
      0.01,
    );
    expect(new Raycaster(origin, axis).intersectObject(drum)).toHaveLength(0);
    const ray = new Raycaster(origin, new Vector3(Math.sin(t), Math.cos(t), 0));
    // Probe the wide step just inside the chamber mouth.
    ray.ray.origin.z = -0.001;
    expect(ray.intersectObject(drum)[0].distance).toBeGreaterThan(0.00653);
    ray.ray.origin.z = -0.02;
    expect(ray.intersectObject(drum)[0].distance).toBeCloseTo(0.005897, 6);
    ray.ray.origin.z = -0.04;
    expect(ray.intersectObject(drum)[0].distance).toBeCloseTo(0.005553, 6);
  }
  const muzzle = new Raycaster(
    new Vector3(0, 0.01805, -0.08),
    new Vector3(1, 0, 0),
  );
  // The taper must leave both ends and the intermediate sections concentric.
  for (const forward of [0.06, 0.08, 0.125, 0.19]) {
    muzzle.ray.origin.z = -forward;
    for (const side of [-1, 1]) {
      muzzle.ray.direction.x = side;
      expect(muzzle.intersectObject(body)[0].distance).toBeCloseTo(0.00545, 5);
    }
  }
  expect(
    new Raycaster(new Vector3(0, 0.01805, -0.0556), axis).intersectObject(body),
  ).toHaveLength(0);
  expect(
    new Raycaster(new Vector3(0, 0.041, 0), axis).intersectObject(body)[0]
      .distance,
  ).toBeGreaterThan(0.16);
});

it.each([1, 3, 6])(
  "draws exactly the seated ammunition after %i shots through extraction, insertion, interruption and a drop",
  (shots) => {
    const m = rig(),
      eye = new Vector3();
    const state = freshWeapon("kestrel"),
      r = state.revolver!;
    for (let i = 0; i < shots; i++)
      advanceWeapon(state, "kestrel", 0.35 * i, true, true);
    reloadWeapon(state, "kestrel", 3);
    for (let tick = 0; tick <= 180; tick++) {
      const time = 3 + tick / 60;
      const interrupt = tick === 79;
      advanceWeapon(state, "kestrel", time, interrupt, interrupt);
      const data = {
        ammo: state.ammo,
        spent: r.spent,
        chamber: r.head,
        swingPhase: r.phase,
        swingAt: r.since,
        seated: r.seated,
      };
      for (const held of [true, false]) {
        m.update(eye, false, held, time - state.lastShot, time, data);
        const live = m.rounds.filter(
          (o) =>
            o.visible &&
            o.geometry === kestrel.Round &&
            Math.abs(o.position.z - m.drum.position.z - 0.0015) < 0.00001,
        );
        // Between push and twist the loader still owns all six. Dropping
        // the gun must remove them even though they meet the chamber faces.
        const inLoader =
          held && r.phase === "loader" && time - r.since + 1e-8 >= SWING.home;
        expect(live).toHaveLength(inLoader ? 6 : state.ammo);
        expect(
          m.rounds.filter((o) => o.visible && o.geometry === kestrel.Case),
        ).toHaveLength(r.spent);
        expect(m.loader.visible).toBe(held && r.phase === "loader");
        if (!held) expect(m.crane.rotation.z).toBe(0);
      }
    }
    expect(state.ammo).toBe(shots === 6 ? 6 : 7 - shots);
  },
);

it("keeps the open chambers in view across the full FOV range and budgets all copies of the ammunition", () => {
  const m = rig(),
    eye = new Vector3();
  const def = WEAPONS.kestrel;
  const pose = new GunPose(),
    range = new RangeSession();
  const state = freshWeapon("kestrel"),
    forward = new Vector3(0, 0, -1);
  state.ammo = 0;
  reloadWeapon(state, "kestrel", 0);
  const gun = {
    state,
    spread: new ShotSpread(def, forward),
    sprint: 0,
    sprinting: false,
    id: 29,
    ownerVersion: 1,
    reset: 0,
    movementLag: new Vector3(),
    bob: 0,
    lock: -1,
    whipUntil: 0,
    time: SWING.open + SWING.release,
  };
  m.update(eye, true, true, 10, SWING.open + SWING.release, {
    swingPhase: "loader",
    swingAt: SWING.open,
    ammo: 6,
    seated: true,
  });
  const triangles = () =>
    m.pieces.reduce(
      (n, p) => n + (p.visible ? p.geometry.index!.count / 3 : 0),
      0,
    );
  // Count the loader and all six detailed heads at handover. The separate
  // 20k limit for unique parts in models.test.ts counts each mesh once.
  expect(triangles()).toBeLessThan(22_500);
  for (const fov of [50, 65, 100])
    for (const aspect of [16 / 9, 9 / 16]) {
      const camera = new PerspectiveCamera(fov, aspect, 0.1, 200);
      pose.solve(def, gun, camera, forward, range, () => 20);
      for (const o of [m.drum, m.loader, ...m.rounds]) {
        const p = o.position
          .clone()
          .applyQuaternion(pose.rotation)
          .add(pose.position)
          .project(camera);
        expect(Math.abs(p.x)).toBeLessThan(0.95);
        expect(p.y).toBeGreaterThan(-0.95);
        expect(p.y).toBeLessThan(0);
        expect(Math.abs(p.z)).toBeLessThan(1);
      }
    }
  eye.z = 8;
  m.update(eye, false, false, 1, 1);
  expect(triangles()).toEqual(kestrel.Distant.index!.count / 3);
  expect(triangles()).toBeLessThan(2500);
  eye.z = 6.5;
  m.update(eye, false, false, 1, 1);
  expect(m.drum.visible).toBe(false);
  m.update(eye, true, true, 1, 1);
  expect(m.drum.visible).toBe(true);
});

it.each([true, false])(
  "shows the two camera-side primers in firing order (local %s)",
  (local) => {
    const model = rig(),
      state = freshWeapon("kestrel"),
      def = WEAPONS.kestrel;
    const pose = new GunPose(),
      camera = new PerspectiveCamera(65, 16 / 9, 0.01, 200);
    const forward = new Vector3(0, 0, -1),
      range = new RangeSession();
    const gun = {
      state,
      spread: new ShotSpread(def, forward),
      sprint: 0,
      sprinting: false,
      id: 29,
      ownerVersion: 1,
      reset: 0,
      movementLag: new Vector3(),
      bob: 0,
      lock: -1,
      whipUntil: 0,
      time: 0,
    };
    for (let shots = 0; shots <= 6; shots++) {
      if (shots) advanceWeapon(state, "kestrel", shots - 0.5, true, true);
      gun.time = shots;
      const action = state.revolver!;
      pose.solve(def, gun, camera, forward, range, () => undefined);
      model.group.position.copy(pose.position);
      model.group.quaternion.copy(pose.rotation);
      model.update(camera.position, local, true, 0.5, gun.time, {
        chamber: action.head,
        spent: action.spent,
        ammo: state.ammo,
      });
      model.group.updateMatrixWorld();
      const pieces = model.pieces.filter((p) => p.visible);
      const visible = model.rounds.filter((o) => {
        const dir = o.getWorldPosition(new Vector3()).normalize();
        return (
          new Raycaster(camera.position, dir).intersectObjects(pieces)[0]
            ?.object === o
        );
      });
      const upper = model.rounds[(action.head + 5) % 6];
      const lower = model.rounds[(action.head + 4) % 6];
      expect(visible).toHaveLength(2);
      expect(visible.includes(upper) && visible.includes(lower)).toBe(true);
      expect(upper.geometry).toBe(shots ? kestrel.Case : kestrel.Round);
      expect(lower.geometry).toBe(shots > 1 ? kestrel.Case : kestrel.Round);
      expect(
        new Raycaster(camera.position, forward).intersectObjects(pieces),
      ).toHaveLength(0);
    }
  },
);

it("lags the closing wrist then stops at the latch for both viewers", () => {
  const m = rig(),
    eye = new Vector3();
  for (const local of [true, false]) {
    function swing(swingPhase: "open" | "close", t: number) {
      m.update(eye, local, true, 2, 1 + t, { swingPhase, swingAt: 1 });
      return m.crane.rotation.z;
    }
    expect(swing("open", SWING.swing)).toBe(0);
    expect(swing("open", SWING.pop)).toBeGreaterThan(1.5);
    const out = swing("open", SWING.open);
    expect(swing("open", SWING.rebound)).toBeLessThan(out);
    expect(swing("close", 8 / 60)).toBeCloseTo(out);
    let last = out;
    for (let ms = 83; ms > 0; ms--) {
      const a = swing("close", SWING.latch - ms / 1000);
      expect(a).toBeLessThan(last);
      expect(a).toBeGreaterThan(0);
      last = a;
    }
    expect(last).toBeGreaterThan(0.01);
    expect(swing("close", SWING.latch)).toBeCloseTo(0, 8);
    // A checkpoint can arrive before a rounded remote clock reaches the latch.
    m.update(eye, local, true, 2, 1 + SWING.latch - 0.001, {
      swingPhase: "close",
      swingAt: 1,
      seated: true,
    });
    expect(m.crane.rotation.z).toBe(0);
  }
});

it("lifts the star for the six-case extraction and resets it on drop and pickup", () => {
  const m = rig(),
    eye = new Vector3();
  const data = {
    chamber: 0,
    spent: 6,
    ammo: 0,
    swingPhase: "eject",
    swingAt: 1,
  };
  m.update(eye, true, true, 1, 1 + SWING.eject - 0.01, data);
  expect(m.extractor.position.z).toBeGreaterThan(m.drum.position.z);
  expect(m.extractor.rotation.z).toBe(m.drum.rotation.z);
  expect(
    m.rounds.every(
      (o) =>
        o.geometry === kestrel.Case && o.position.z > m.extractor.position.z,
    ),
  ).toBe(true);
  m.update(eye, false, false, 1, 1.5, data);
  expect(m.extractor.position.equals(m.drum.position)).toBe(true);
  m.update(eye, true, true, 2, 3, { ...data, swingPhase: "ready", spent: 0 });
  expect(m.rounds.some((o) => o.visible)).toBe(false);
  expect(m.extractor.position.equals(m.drum.position)).toBe(true);
});
it("uses one tangent normal and one linear packed surface map for the whole assembly", () => {
  const { pieces, drum } = rig();
  const finish = drum.material;
  expect(pieces.every((piece) => piece.material === finish)).toBe(true);
  expect(finish.map?.colorSpace).toBe(SRGBColorSpace);
  expect(finish.normalMap?.colorSpace).toBe(NoColorSpace);
  expect(finish.roughnessMap?.colorSpace).toBe(NoColorSpace);
  expect(finish.metalnessMap).toBe(finish.roughnessMap);
  expect(finish.aoMap).toBe(finish.roughnessMap);
  expect(finish.specularIntensityMap).toBe(finish.roughnessMap);
  expect(finish.bumpMap).toBeNull();
  for (const tex of [finish.map, finish.normalMap, finish.roughnessMap]) {
    expect(tex?.flipY).toBe(false);
    expect(tex?.anisotropy).toBeGreaterThanOrEqual(4);
  }
  for (const part of Object.values(kestrel)) {
    const uv = part.attributes.uv;
    let lo = 1,
      hi = 0;
    for (let i = 0; i < uv.count; i++) {
      lo = Math.min(lo, uv.getX(i), uv.getY(i));
      hi = Math.max(hi, uv.getX(i), uv.getY(i));
    }
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeLessThanOrEqual(1);
  }
});

it("leaves the steel and oxide at full texture value on both detail levels", () => {
  // The distant drum, extractor and loader collar share one steel swatch.
  // Multiplying it by the old vertex pigment darkens it a second time.
  const tints = (part: keyof typeof kestrel) => {
    const { color } = kestrel[part].attributes;
    const values = new Set<number>();
    const tint = new Color();
    for (let i = 0; i < color.count; i++) {
      values.add(
        tint.fromBufferAttribute(color, i).getHex(LinearSRGBColorSpace),
      );
    }
    return values;
  };
  for (const part of ["Body", "Cylinder", "Extractor", "Hammer"] as const) {
    expect(tints(part)).toEqual(new Set([0xffffff]));
  }
  // Only brass is tinted on the resting assembly and the loader.
  const tint = (rgb: readonly [number, number, number]) =>
    new Color(...rgb).getHex(LinearSRGBColorSpace);
  const brass = tint(metalF0.agedBrass);
  const nickel = tint(metalF0.nickel);
  expect(tints("Round")).toEqual(
    new Set([brass, nickel, tint(metalF0.copper)]),
  );
  expect(tints("Case")).toEqual(new Set([brass, nickel]));
  expect(tints("Distant")).toEqual(new Set([0xffffff, brass]));
  expect(tints("Loader")).toEqual(new Set([0xffffff, brass]));
});

it("ships lossless Kestrel maps with grip reflectivity in the packed alpha channel", () => {
  const path = "src/assets/models/weapons/Kestrel";
  let bytes = readFileSync(`${path}.glb`).length;
  for (const map of ["color", "normal", "orm"]) {
    const image = readFileSync(`${path}-${map}.webp`);
    bytes += image.length;
    // The simple lossless WebP header packs two 14-bit dimensions and an alpha flag.
    expect(image.toString("ascii", 8, 16)).toBe("WEBPVP8L");
    const flags = image.readUInt32LE(21);
    const size = map === "normal" ? 2048 : 1024;
    expect((flags & 0x3fff) + 1).toBe(size);
    expect(((flags >>> 14) & 0x3fff) + 1).toBe(size);
    expect(Boolean(flags & (1 << 28))).toBe(map === "orm");
  }
  expect(bytes).toBeLessThanOrEqual(1_200_000);
});

it("keeps the five-degree grip anchored and the reticle clear, with both primers visible in landscape", () => {
  const m = rig(),
    range = new RangeSession(),
    pose = new GunPose();
  const dir = new Vector3(0, 0, -1),
    ray = new Raycaster(),
    point = new Vector3();
  m.update(new Vector3(), true, true, 1, 1);
  const visible = m.pieces.filter((piece) => piece.visible);
  for (const fov of [50, 65, 100])
    for (const aspect of [16 / 9, 1945 / 1080, 1, 1080 / 1945, 9 / 20]) {
      const camera = new PerspectiveCamera(fov, aspect, 0.01, 200);
      pose.solve(WEAPONS.kestrel, null, camera, dir, range, () => 10);
      m.group.position.copy(pose.position);
      m.group.quaternion.copy(pose.rotation);
      m.group.updateMatrixWorld();
      let top = -Infinity,
        bottom = Infinity,
        right = -Infinity;
      for (const mesh of visible) {
        const a = mesh.geometry.attributes.position;
        for (let i = 0; i < a.count; i++) {
          point
            .fromBufferAttribute(a, i)
            .applyMatrix4(mesh.matrixWorld)
            .project(camera);
          if (Math.abs(point.x) < 1) bottom = Math.min(bottom, point.y);
          if (point.y >= -1) right = Math.max(right, point.x);
          top = Math.max(top, point.y);
        }
      }
      const label = fov + " / " + aspect;
      expect(top, label).toBeLessThan(-0.17);
      expect(bottom, label).toBeLessThan(-1.02);
      expect(right, label).toBeLessThan(1);
      const cant = new Euler().setFromQuaternion(pose.rotation, "YXZ").z;
      expect((cant * 180) / Math.PI, label).toBeCloseTo(-5, 4);
      if (aspect < 1.5) continue;
      for (const round of [m.rounds[4], m.rounds[5]]) {
        const center = round.getWorldPosition(point);
        ray.set(camera.position, center.clone().normalize());
        expect(ray.intersectObjects(visible)[0]?.object === round, label).toBe(
          true,
        );
        center.project(camera);
        expect(
          Math.max(Math.abs(center.x), Math.abs(center.y)),
          label,
        ).toBeLessThan(0.96);
      }
    }
});

it("keeps the kicked frame inside a narrow phone without sweeping over the reticle", () => {
  const pose = new GunPose(),
    range = new RangeSession();
  const camera = new PerspectiveCamera(50, 9 / 20, 0.01, 150);
  const forward = new Vector3(0, 0, -1),
    p = new Vector3();
  const def = WEAPONS.kestrel,
    state = freshWeapon("kestrel");
  const gun = {
    id: 29,
    ownerVersion: 1,
    reset: 0,
    lock: -1,
    whipUntil: 0,
    state,
    time: 0,
    movementLag: new Vector3(),
    spread: new ShotSpread(def, forward),
    sprint: 0,
    sprinting: false,
    bob: 0,
  };
  const positions = kestrel.Body.attributes.position;
  for (let i = 0; i < 6; i++) {
    const t = i * def.interval;
    advanceWeapon(state, "kestrel", t, true, true);
    for (const age of [0.016, 0.033, 0.054, 0.075, 0.1, 0.15]) {
      gun.time = t + age;
      pose.solve(def, gun, camera, forward, range, () => 10);
      let right = 0,
        gap = 1,
        bottom = 1;
      for (let j = 0; j < positions.count; j++) {
        p.fromBufferAttribute(positions, j)
          .applyQuaternion(pose.rotation)
          .add(pose.position)
          .project(camera);
        if (p.y > -1) right = Math.max(right, p.x);
        if (Math.abs(p.x) < 1) bottom = Math.min(bottom, p.y);
        gap = Math.min(gap, Math.hypot(p.x * camera.aspect, p.y));
      }
      expect(right).toBeLessThan(1);
      expect(bottom).toBeLessThan(-1);
      expect(gap * 540).toBeGreaterThan(20);
    }
  }
});

it("spins once through the audible detents without changing any chamber", () => {
  const m = rig(),
    eye = new Vector3();
  for (let head = 0; head < 6; head++)
    for (let ammo = 0; ammo <= 6; ammo++) {
      const state = freshWeapon("kestrel"),
        r = state.revolver!;
      state.ammo = ammo;
      r.head = head;
      r.spent = Math.min(2, 6 - ammo);
      r.phase = "spin";
      r.since = 1;
      const data = {
        chamber: head,
        ammo,
        spent: r.spent,
        swingPhase: r.phase,
        swingAt: 101,
      };
      const step = Math.PI / 3;
      m.update(eye, true, true, Infinity, 1, undefined, state);
      const original = m.rounds.map((o) => o.position.clone());
      let previous = 0;
      for (let tick = 0; tick <= 48; tick++) {
        const t = tick / 60;
        m.update(eye, true, true, Infinity, 1 + t, undefined, state);
        const angle = m.drum.rotation.z;
        const advance =
          angle / step - head + (tick >= 44 && angle / step - head < 1 ? 6 : 0);
        expect(advance).toBeGreaterThanOrEqual(previous - 1e-8);
        previous = advance;
        const click = SWING.clicks.findIndex(
          (mark) => Math.round(60 * mark) === tick,
        );
        if (click >= 0) expect(advance).toBeCloseTo(click + 1, 7);
        m.update(eye, false, true, Infinity, 1 + t, data, undefined, -100000);
        expect(Math.cos(m.drum.rotation.z - angle)).toBeCloseTo(1, 9);
      }
      expect(m.drum.rotation.z).toBeCloseTo(head * step, 10);
      m.rounds.forEach((o, i) => {
        const slot = (i - head + 6) % 6;
        const fired = slot >= 6 - r.spent;
        expect(o.visible).toBe(slot < ammo || fired);
        if (!o.visible) return;
        expect(o.position.distanceTo(original[i])).toBeLessThan(1e-9);
        expect(o.geometry).toBe(fired ? kestrel.Case : kestrel.Round);
      });
    }
});

it("preserves the drum angle at interruption and lands in the original detent during the lift", () => {
  const m = rig(),
    eye = new Vector3();
  for (let tick = 1; tick < 48; tick++) {
    const state = freshWeapon("kestrel"),
      r = state.revolver!;
    r.head = 2;
    r.phase = "spin";
    r.since = 1;
    state.reloadUntil = 1 + SWING.spin + SWING.raise;
    const now = 1 + tick / 60;
    const sample = (t: number) => {
      m.update(eye, true, true, Infinity, t, undefined, state);
      return m.drum.rotation.z;
    };
    const a = sample(now);
    advanceWeapon(state, "kestrel", now, true, true);
    expect(sample(now)).toBeCloseTo(a, 9);
    const data = {
      chamber: r.head,
      swingPhase: r.phase,
      swingAt: now + 20,
      reloadAt: 21,
    };
    for (let i = 1; i <= 16; i++) {
      const t = now + i / 60;
      const b = sample(t);
      m.update(eye, false, true, Infinity, t, data, undefined, -20000);
      expect(Math.cos(m.drum.rotation.z - b)).toBeCloseTo(1, 9);
      if (i === 16 || tick <= 6) expect(b).toBeCloseTo((2 * Math.PI) / 3, 9);
    }
  }
});

it("presents successive empty chambers at the same loading port and homes before closing", () => {
  const m = rig(),
    eye = new Vector3();
  const state = freshWeapon("kestrel"),
    r = state.revolver!;
  r.head = 5;
  r.spent = 5;
  state.ammo = 1;
  reloadWeapon(state, "kestrel", 0);
  const port = new Vector3();
  let count = 0;
  for (let i = 0; state.reloadUntil; i++) {
    const t = i / 60;
    advanceWeapon(state, "kestrel", t, false, false);
    m.update(eye, true, true, Infinity, t, undefined, state);
    if (r.cue === "single") {
      const inserted = m.rounds[(r.head + state.ammo - 1) % 6];
      expect(inserted.visible).toBe(true);
      if (!count) port.copy(inserted.position);
      expect(port.distanceTo(inserted.position)).toBeLessThan(1e-8);
      count++;
    }
    if (r.phase === "close")
      expect(m.drum.rotation.z - m.crane.rotation.z).toBeCloseTo(
        (5 * Math.PI) / 3,
      );
  }
  expect(count).toBe(5);
});
