import { Mesh, Raycaster, Vector3, type BufferGeometry } from "three";
import { expect, it } from "vitest";
import { ravenFinish } from "./ravenFinish";
import { gunModel, hammerAngle, hammerPivot } from "./gunModels";

// The draw batch duplicates vertices for hard edges and different finishes.
// Every geometric edge should still have two oppositely wound neighbours.
function checkSkin(g: BufferGeometry) {
  const { position, normal } = (g.index ? g.toNonIndexed() : g).attributes;
  const edges = new Map<string, number>();
  const key = (v: Vector3) =>
    v
      .toArray()
      .map((n) => Math.round(n * 1e7))
      .join(",");
  let minArea = Infinity,
    minNormal = Infinity;
  for (let i = 0; i < position.count; i += 3) {
    const p = [0, 1, 2].map((j) =>
      new Vector3().fromBufferAttribute(position, i + j),
    );
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
    minArea = Math.min(minArea, n.length());
    n.normalize();
    for (let j = 0; j < 3; j++) {
      const v = new Vector3().fromBufferAttribute(normal, i + j);
      minNormal = Math.min(minNormal, n.dot(v));
      const edge = key(p[j]) + " -> " + key(p[(j + 1) % 3]);
      edges.set(edge, (edges.get(edge) ?? 0) + 1);
    }
  }
  expect(minArea).toBeGreaterThan(1e-12);
  const unmatched = [...edges].filter(
    ([e, count]) =>
      count !== 1 || !edges.has(e.split(" -> ").reverse().join(" -> ")),
  );
  expect(unmatched.slice(0, 6)).toEqual([]);
  expect(minNormal).toBeGreaterThan(0);
}

it("keeps the frame, hammer and distant assembly closed with outward-facing normals", () => {
  const model = gunModel("falcon9");
  checkSkin(model.body);
  checkSkin(model.hammer!);
  checkSkin(model.distant);
});

it("leaves the curved top of the Raven clear at both levels of detail", () => {
  const model = gunModel("falcon9");
  for (const geometry of [model.slide!, model.distant]) {
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.max.y).toBeCloseTo(0.03, 6);
    const mesh = new Mesh(geometry);
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (const z of [-0.13, -0.12, 0.043, 0.056]) {
      for (const x of [-0.006, 0, 0.006]) {
        ray.ray.origin.set(x, 0.05, z);
        const height = ray.intersectObject(mesh)[0].point.y;
        expect(height).toBeCloseTo(x === 0 ? 0.03 : 0.02935, 4);
      }
    }
  }
});

it("seats two shallow dimples in the flat, bevelled rear face", () => {
  const slide = new Mesh(gunModel("falcon9").slide);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  const setback = (y: number, x = 0) => {
    ray.ray.origin.set(x, y, 0.15);
    const plane = 0.069 - 0.235 * y;
    return plane - ray.intersectObject(slide)[0].point.z;
  };
  for (const y of [0.008, 0.018, 0.0294]) {
    expect(setback(y)).toBeCloseTo(0, 6);
  }
  for (const x of [-0.0094, 0.0094]) {
    expect(setback(0.01925, x)).toBeCloseTo(0.00052, 4);
    expect(setback(0.022, x)).toBeCloseTo(0, 6);
  }
  expect(setback(0.02998)).toBeGreaterThan(0.0001);
  expect(setback(0.02998)).toBeLessThan(0.0005);
});

it("returns both recessed channels to the polished slide before the ends", () => {
  const slide = new Mesh(gunModel("falcon9").slide);
  for (const side of [-1, 1]) {
    const ray = new Raycaster(new Vector3(), new Vector3(-side, 0, 0));
    const flank = (z: number) => {
      ray.ray.origin.set(side * 0.05, 0.01855, z);
      return side * ray.intersectObject(slide)[0].point.x;
    };
    expect(flank(-0.132)).toBeCloseTo(0.0136, 5);
    expect(flank(-0.08)).toBeCloseTo(0.01338, 5);
    expect(flank(0.03)).toBeCloseTo(0.01338, 5);
    expect(flank(0.057)).toBeCloseTo(0.0136, 5);
  }
});

it("keeps the lower silver insert fixed while the slide travels over it", () => {
  const model = gunModel("falcon9");
  const slide = new Mesh(model.slide);
  const frame = new Mesh(model.body);
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  const back = (mesh: Mesh, x: number, y: number) => {
    ray.ray.origin.set(x, y, 0.15);
    return ray.intersectObject(mesh)[0].point.z;
  };
  for (const side of [-1, 1]) {
    // Probe either side of the hammer, away from its centre slot.
    const x = side * 0.006;
    const insert = back(frame, x, 0.004);
    expect(insert).toBeCloseTo(0.068, 4);
    for (const travel of [0, 0.019, 0.038]) {
      slide.position.z = travel;
      slide.updateMatrixWorld();
      expect(back(slide, x, 0.004)).toBeLessThan(insert);
      expect(back(slide, x, 0.008)).toBeCloseTo(0.06712 + travel, 4);
      expect(back(slide, side * 0.01, 0.004)).toBeCloseTo(0.06806 + travel, 4);
    }
  }
});

it("keeps the paddle solid, scooped at the top and tapered below the thumb", () => {
  const model = gunModel("falcon9");
  const hammer = new Mesh(model.hammer);
  hammer.position.set(...hammerPivot);
  hammer.updateMatrixWorld();
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  for (const mesh of [hammer, new Mesh(model.distant)]) {
    for (const x of [-0.003, 0, 0.003]) {
      const rear = (y: number) => {
        ray.ray.origin.set(x, y, 0.1);
        return ray.intersectObject(mesh)[0].point.z;
      };
      expect(rear(0.015)).toBeCloseTo(0.0746, 3);
      expect(rear(0.02)).toBeLessThan(rear(0.015));
      expect(rear(0.005)).toBeLessThan(rear(0.015) - 0.003);
    }
    ray.ray.direction.set(-1, 0, 0);
    for (let mm = 67; mm <= 73; mm++) {
      ray.ray.origin.set(0.05, 0.016, mm / 1000);
      expect(ray.intersectObject(mesh)[0].point.x).toBeCloseTo(0.004, 3);
    }
    ray.ray.direction.set(0, 0, -1);
  }
});

it("leaves a narrow gap on both sides of the ribbed paddle", () => {
  const model = gunModel("falcon9");
  const frame = new Mesh(model.body);
  const hammer = new Mesh(model.hammer);
  hammer.position.set(...hammerPivot);
  hammer.updateMatrixWorld();
  const ray = new Raycaster();
  for (const side of [-1, 1]) {
    ray.set(new Vector3(0, 0.004, 0.065), new Vector3(side, 0, 0));
    const slot = ray.intersectObject(frame)[0].point.x;
    ray.set(new Vector3(side * 0.05, 0.004, 0.07), new Vector3(-side, 0, 0));
    const edge = ray.intersectObject(hammer)[0].point.x;
    expect(side * (slot - edge)).toBeCloseTo(0.00065, 4);
  }
  // Compare the grooves with the local slope so the curved back alone cannot pass.
  ray.ray.direction.set(0, 0, -1);
  const depth = (y: number) => {
    ray.ray.origin.set(0, y, 0.1);
    return ray.intersectObject(hammer)[0].distance;
  };
  for (const y of [0.00798, 0.00955, 0.01112]) {
    const surface = (depth(y - 0.00065) + depth(y + 0.00065)) / 2;
    expect(depth(y) - surface).toBeCloseTo(0.00012, 4);
  }
});

it("keeps the slide polished, the frame satin and the grip nonmetallic", () => {
  const model = gunModel("falcon9");
  const map = ravenFinish();
  const { width, height, data } = map.image;
  const sample = (geometry: BufferGeometry, y: number, z: number) => {
    const ray = new Raycaster(new Vector3(0.1, y, z), new Vector3(-1, 0, 0));
    const uv = ray.intersectObject(new Mesh(geometry))[0].uv!;
    const i =
      4 * (Math.floor(uv.y * height) * width + Math.floor(uv.x * width));
    return { roughness: data![i + 1] / 255, metalness: data![i + 2] / 255 };
  };
  for (const far of [false, true]) {
    const slide = sample(far ? model.distant : model.slide!, 0.01, -0.08);
    const frame = sample(far ? model.distant : model.body, -0.01, 0);
    const rubber = sample(far ? model.distant : model.body, -0.08, 0.055);
    const port = sample(far ? model.distant : model.body, 0.016, -0.029);
    expect(slide.metalness).toBeGreaterThan(0.9);
    expect(frame.metalness).toBeGreaterThan(0.7);
    expect(rubber.metalness).toBeLessThan(0.05);
    expect(slide.roughness).toBeLessThan(frame.roughness);
    expect(port.roughness).toBeGreaterThan(slide.roughness);
    expect(frame.roughness).toBeLessThan(rubber.roughness);
  }
  map.dispose();
});

it("clears the back plate as the solid hammer swings below the slide", () => {
  const model = gunModel("falcon9");
  const slide = new Mesh(model.slide);
  const hammer = new Mesh(model.hammer);
  hammer.position.set(...hammerPivot);
  const rear = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  const front = new Raycaster(new Vector3(), new Vector3(0, 0, 1));
  for (let mm = 0; mm <= 38; mm++) {
    slide.position.z = mm / 1000;
    hammer.rotation.x = hammerAngle(slide.position.z);
    slide.updateMatrixWorld();
    hammer.updateMatrixWorld();
    for (const y of [0.0005, 0.004, 0.009, 0.013, 0.018]) {
      for (const x of [-0.0033, 0, 0.0033]) {
        rear.ray.origin.set(x, y, 0.15);
        front.ray.origin.set(x, y, 0.04);
        const spur = front.intersectObject(hammer)[0];
        if (!spur) continue;
        const plate = rear.intersectObject(slide)[0];
        const gap = spur.point.z - plate.point.z;
        expect(gap, `travel ${mm} mm`).toBeGreaterThan(0.0005);
      }
    }
  }
});

it("keeps the exported slide walls, port and muzzle continuous through the stroke", () => {
  const d = {
    nose: -138,
    bore: 16,
    barrelRadius: 9.3,
    halfWidth: 13.6,
    sill: 12.5,
    shoulder: 23.2,
    front: -46,
    rear: -12,
    portCenter: -29,
    wall: 0.45,
    clearance: 0.28,
    stroke: 38,
  };
  const model = gunModel("falcon9");
  const shell = new Mesh(model.slide);
  const fixed = new Mesh(model.body);
  checkSkin(shell.geometry);
  const ray = new Raycaster();
  const sideHit = (mesh: Mesh, y: number, z: number) => {
    ray.set(new Vector3(0.05, y / 1000, z / 1000), new Vector3(-1, 0, 0));
    return ray.intersectObject(mesh)[0];
  };
  const flank = (mesh: Mesh, y: number, z: number) =>
    sideHit(mesh, y, z).point.x * 1000;
  const middle = (d.sill + d.shoulder) / 2;
  expect(flank(fixed, middle, d.portCenter)).toBeCloseTo(
    d.halfWidth - d.wall - d.clearance,
    4,
  );
  // The window must not leave a vertical highlight on the uncut
  // metal below the sill or across the opposite side of the crown.
  const crown = (z: number) => {
    ray.set(
      new Vector3(-d.halfWidth / 2000, 0.05, z / 1000),
      new Vector3(0, -1, 0),
    );
    return ray.intersectObject(shell)[0].normal!;
  };
  const reference = crown(d.front - 1);
  for (const z of [
    d.front - 1,
    d.front + 1,
    d.portCenter,
    d.rear - 1,
    d.rear + 1,
  ]) {
    const wall = sideHit(shell, d.sill - 1, z);
    expect(wall.point.x * 1000).toBeCloseTo(d.halfWidth, 4);
    expect(wall.normal!.x).toBeCloseTo(1, 5);
    // Blender packs split normals. Keep the variation below 0.01 degrees.
    expect(crown(z).distanceTo(reference)).toBeLessThan(0.00017);
    expect(flank(shell, middle, z)).toBeCloseTo(
      z > d.front && z < d.rear ? -d.halfWidth + d.wall : d.halfWidth,
      4,
    );
  }
  for (const travel of [0, d.stroke / 2, d.stroke]) {
    shell.position.z = travel / 1000;
    shell.updateMatrixWorld();
    ray.set(new Vector3(0, d.bore / 1000, -0.25), new Vector3(0, 0, 1));
    expect(ray.intersectObject(shell)[0].point.z).toBeGreaterThan(0);
    expect(ray.intersectObject(fixed)[0].point.z).toBeCloseTo(
      (d.front - 0.5) / 1000,
      5,
    );
    ray.set(
      new Vector3((d.barrelRadius + 1) / 1000, d.bore / 1000, -0.25),
      new Vector3(0, 0, 1),
    );
    expect(ray.intersectObject(shell)[0].point.z).toBeCloseTo(
      (d.nose + travel) / 1000,
      5,
    );
  }
});
