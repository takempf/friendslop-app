import {
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  ShaderLib,
  Vector3,
  type Matrix3,
  type Vector4,
  type WebGLRenderer,
} from "three";
import { expect, it, onTestFinished } from "vitest";
import type { WeaponId } from "@/gameplay/equipment/weapons";
import { applyWindowLight } from "@/world/summit/lighting/windowLight";
import { createMuzzleLights, muzzleFlash } from "./muzzleFlash";

function fixture(weapon: WeaponId) {
  const group = new Group();
  const flash = muzzleFlash(weapon);
  const material = new MeshStandardMaterial();
  const part = new Mesh(undefined, material);
  group.add(flash.mesh, part);
  applyWindowLight(part);
  const key = material.customProgramCacheKey();
  flash.shadow.attach(group);
  flash.shadow.attach(group);
  expect(material.customProgramCacheKey()).toBe(key + "-muzzle-occlusion");
  const shader = {
    fragmentShader: ShaderLib.standard.fragmentShader,
    uniforms: {},
  } as Parameters<typeof material.onBeforeCompile>[0];
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  expect(shader.uniforms.roomTints).toBeDefined();
  expect(shader.fragmentShader).toContain("#define getPointLightInfo");
  const origin: Vector4 = shader.uniforms.gunFlash.value;
  const clip: Matrix3 = shader.uniforms.gunProjection.value;
  onTestFinished(() => {
    flash.mesh.material.dispose();
    material.dispose();
    part.geometry.dispose();
  });
  return { flash, group, origin, clip, material };
}

// Sample the shader's projected bounds with the actual per-shot uniforms.
// Points are in mm from the muzzle, positive Z towards the shooter.
it.each([
  ["kestrel", 13, 24, 14],
  ["falcon9", 12, 14, 12],
  ["dragon", 13, 71, 54],
  ["b36", 13, 38, 82],
  ["cmp150", 15, 46, 31],
] as const)(
  "shields the %s action while leaving a soft edge and a clear sight",
  (id, width, sight, depth) => {
    const { group, flash, origin, clip } = fixture(id);
    group.position.set(5.9, 1.65, -41);
    group.rotation.set(0.7, 2.2, -0.36);
    const lights = createMuzzleLights();
    lights.emit(flash, flash.update(1, 0), new Vector3(), true);
    const source = new Vector3().copy(origin);
    expect(source.distanceTo(lights.lights[0].position)).toBeLessThan(1e-6);
    function visible(x: number, y: number, z: number) {
      const point = flash.mesh.localToWorld(
        new Vector3(x, y, z).multiplyScalar(0.001),
      );
      const p = point.sub(source).applyMatrix3(clip);
      const edge = Math.max(Math.abs(p.x), Math.abs(p.y));
      const feather = 0.08 * p.z;
      const inside =
        1 - MathUtils.smoothstep(edge, p.z - feather, p.z + feather);
      return 1 - inside * MathUtils.smoothstep(p.z, 0.075, 0.079);
    }
    expect(visible(0, 0, 0)).toBeCloseTo(1);
    expect(visible(0, sight, depth)).toBeGreaterThan(0.9);
    expect(visible(0, 0, 85)).toBe(0);
    expect(visible(2 * width, 0, 75)).toBeCloseTo(0.5);
    expect(visible(-2.2 * width, 0, 75)).toBe(1);
    expect(visible(1.8 * width, 0, 75)).toBe(0);
    if (id === "kestrel") {
      expect(visible(-22, -14, 180)).toBe(0);
      expect(visible(0, 8, 229)).toBe(0);
      expect(visible(0, -78, 150)).toBe(0);
      expect(visible(0, -138, 224)).toBe(0);
    }
  },
);

it("keeps both lights and programs fixed through eviction, reassignment and fade", () => {
  const pool = createMuzzleLights();
  const lights = [...pool.lights];
  const guns = [fixture("kestrel"), fixture("falcon9"), fixture("b36")];
  const keys = guns.map((g) => g.material.customProgramCacheKey());
  const peaks = guns.map((g) => g.flash.update(2, 0));
  expect(peaks).toEqual([38, 24, 56]);
  const eye = new Vector3();
  function emit(i: number, held = false) {
    guns[i].group.position.x = i;
    pool.emit(guns[i].flash, peaks[i], eye, held);
  }
  function check(active: number[]) {
    expect(pool.lights).toHaveLength(2);
    pool.lights.forEach((light, i) => expect(light).toBe(lights[i]));
    expect(guns.map((g) => g.origin.w)).toEqual(active);
    expect(guns.map((g) => g.material.customProgramCacheKey())).toEqual(keys);
    for (const { origin } of guns)
      if (origin.w) {
        expect(
          lights.filter(
            (l) => l.position.distanceTo(new Vector3().copy(origin)) < 0.001,
          ),
        ).toHaveLength(1);
      }
  }
  check([0, 0, 0]);
  emit(0);
  emit(1);
  emit(2, true);
  check([1, 0, 1]);
  pool.reset();
  emit(2);
  emit(0, true);
  check([1, 0, 1]);
  pool.reset();
  check([0, 0, 0]);
  expect(lights.every((l) => l.intensity === 0 && !l.castShadow)).toBe(true);
});
