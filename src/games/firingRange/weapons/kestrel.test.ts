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
  for (let i = 0; i < 6; i++) {
    const t = (i * Math.PI) / 3;
    const origin = new Vector3(
      0.01445 * Math.sin(t),
      0.01445 * Math.cos(t),
      0.01,
    );
    expect(new Raycaster(origin, axis).intersectObject(drum)).toHaveLength(0);
    const ray = new Raycaster(origin, new Vector3(Math.sin(t), Math.cos(t), 0));
    ray.ray.origin.z = -0.02;
    expect(ray.intersectObject(drum)[0].distance).toBeCloseTo(0.005897, 6);
    ray.ray.origin.z = -0.04;
    expect(ray.intersectObject(drum)[0].distance).toBeCloseTo(0.005553, 6);
  }
  const muzzle = new Raycaster(
    new Vector3(0, 0.01805, -0.08),
    new Vector3(1, 0, 0),
  );
  expect(muzzle.intersectObject(body)[0].distance).toBeCloseTo(0.00545, 5);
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
      const interrupt = tick === 54;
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
        expect(live).toHaveLength(state.ammo);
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
  // Include the loader and every live round at the handover frame.
  expect(triangles()).toBeLessThan(20000);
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
    expect(swing("open", 0.08)).toBe(0);
    expect(swing("open", 0.2)).toBeGreaterThan(1.5);
    const out = swing("open", SWING.eject);
    expect(swing("close", 8 / 60)).toBeCloseTo(out);
    let last = out;
    for (let ms = 99; ms > 0; ms--) {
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
    swingPhase: "open",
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
  const brass = 0xc95a11;
  expect(tints("Round")).toContain(brass);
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
