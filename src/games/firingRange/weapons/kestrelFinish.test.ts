import sharp from "sharp";
import {
  Color,
  DataTexture,
  Matrix3,
  Mesh,
  ShaderLib,
  type WebGLRenderer,
  DataUtils,
  HalfFloatType,
  NoColorSpace,
  Texture,
  Vector3,
} from "three";
import { expect, it, vi } from "vitest";
import { kestrel } from "@/assets/models/sceneModels";
import { metalProbe } from "@/world/summit/materials/metalProbe";
import { applyWindowLight } from "@/world/summit/lighting/windowLight";
import { createRoomLights } from "@/world/summit/lighting/roomLights";
import { kestrelSurfaces, metalF0 } from "@/assets/models/weapons/metals";
import { kestrelFinish, kestrelMaterial } from "./kestrelFinish";

it("decodes conductor F0, rubber, edge polish and rolled brass from the shipped WebPs", async () => {
  const path = "src/assets/models/weapons/Kestrel-";
  const [rgb, orm] = await Promise.all(
    ["color", "orm"].map((key) =>
      sharp(path + key + ".webp")
        .ensureAlpha()
        .raw()
        .toBuffer(),
    ),
  );
  let metals = 0,
    insulators = 0;
  for (let i = 2; i < orm.length; i += 4) {
    if (orm[i] === 255) metals++;
    if (orm[i] === 0) insulators++;
  }
  expect(metals + insulators).toBe(1024 * 1024);
  expect(insulators).toBeGreaterThan(300000);
  expect(metals).toBeGreaterThan(650000);
  function texel(
    x: number,
    y: number,
    f0: readonly number[],
    roughness: number,
  ) {
    const start = (1024 * y + x) * 4;
    expect(orm[start + 2]).toBe(255);
    expect(orm[start + 1] / 255).toBeCloseTo(roughness, 1);
    for (let k = 0; k < 3; k++) {
      const v = rgb[start + k] / 255;
      expect(Math.abs(((v + 0.055) / 1.055) ** 2.4 - f0[k])).toBeLessThan(
        0.005,
      );
    }
  }
  // The shipped frame is finish B, satin graphite.
  const { substrate, film, coverage, roughness } = kestrelSurfaces.B;
  const graphite = metalF0[substrate].map(
    (bare, k) => bare + (metalF0[film][k] - bare) * coverage,
  );
  texel(537, 904, graphite, roughness);
  texel(637, 904, metalF0.stainless, kestrelSurfaces.drum.roughness);
  texel(658, 396, metalF0.stainless, kestrelSurfaces.drum.roughness);
  texel(687, 904, [1, 1, 1], kestrelSurfaces.brass.roughness);
  texel(985, 594, [1, 1, 1], kestrelSurfaces.brass.headRoughness);
  texel(954, 594, [1, 1, 1], kestrelSurfaces.nickel.roughness);
  texel(
    687,
    923,
    kestrelSurfaces.brass.mouthTransmission,
    kestrelSurfaces.brass.roughness + 0.24,
  );
  const flat = 4 * (904 * 1024 + 537),
    edge = 4 * (1000 * 1024 + 787);
  expect(rgb[edge]).toBeGreaterThan(rgb[flat]);
  expect(orm[edge + 1]).toBeLessThan(orm[flat + 1]);
  expect(orm[(800 * 1024 + 134) * 4 + 2]).toBe(0);
});

it("keeps linear HDR probes local to the palette, with lit walls above the sight line and no second overhead bank", () => {
  const owner = new Texture();
  const finish = kestrelFinish(new Texture(), new Texture(), new Texture());
  const { material, locate } = kestrelMaterial(finish, owner);
  const inside = material.envMap as DataTexture;
  expect(inside).not.toBe(owner);
  expect(inside.type).toBe(HalfFloatType);
  expect(inside.colorSpace).toBe(NoColorSpace);
  expect(inside.image.data!.byteLength).toBe(256 * 128 * 8);
  expect(material.envMapIntensity).toBe(1);
  expect(material.emissive.getHex()).toBe(0);
  const light = (x: number, y: number) =>
    DataUtils.fromHalfFloat(inside.image.data![4 * (256 * y + x) + 1]);
  expect(light(128, 64)).toBeLessThan(0.12);
  expect(light(136, 70)).toBeGreaterThan(0.22);
  expect(light(128, 127)).toBeLessThan(0.02);
  expect(light(171, 76)).toBeGreaterThan(1);
  // No step at the floor, backstop or wall crossing the weapon's flanks.
  let jump = 0;
  for (let y = 1; y <= 65; y++)
    for (let x = 0; x < 256; x++)
      jump = Math.max(
        jump,
        Math.abs(light(x, y) - light(x, y - 1)),
        Math.abs(light(x, y) - light((x + 1) % 256, y)),
      );
  expect(jump).toBeLessThan(0.13);
  // Exercise the actual hook order used by the shadow cache. A lamp edit
  // should affect both IBL terms without multiplying the direct light.
  const lights = createRoomLights();
  const mesh = new Mesh(undefined, material);
  applyWindowLight(mesh, lights.tints);
  const shader = { ...ShaderLib.physical, uniforms: {} } as Parameters<
    typeof material.onBeforeCompile
  >[0];
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  expect(shader.fragmentShader).toMatch(
    /#define ROOM_LAMP_TINT[\s\S]+#include <lights_fragment_maps>[\s\S]+radiance \*= tint;[\s\S]+iblIrradiance \*= tint;/,
  );
  lights.range.set({ ...lights.range.settings, on: false });
  expect(shader.uniforms.roomTints.value[2].getHex()).toBe(0);
  const point = new Vector3();
  locate(point.set(60, 3, 80));
  expect(shader.uniforms.indoorProbe.value).toBe(0);
  const sky = material.envMap!;
  expect(sky).not.toBe(inside);
  for (const [x, z] of [
    [6, -42],
    [6, -20],
    [-20, -20],
    [0, 0],
  ]) {
    locate(point.set(x, 1.6, z));
    expect(material.envMap).toBe(inside);
    expect(shader.uniforms.indoorProbe.value).toBe(1);
  }
  const release = vi.fn();
  for (const probe of [inside, sky]) probe.addEventListener("dispose", release);
  mesh.geometry.dispose();
  material.dispose();
  expect(release).not.toHaveBeenCalled();
  owner.dispose();
  expect(release).toHaveBeenCalledTimes(2);
});

it("extrudes a seven-texel gutter around the die on all three charts", async () => {
  for (const name of ["orm", "normal", "color"]) {
    const {
      data,
      info: { width },
    } = await sharp("src/assets/models/weapons/Kestrel-" + name + ".webp")
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const scale = width / 1024;
    const pixel = (x: number, y: number) =>
      data.readUInt32LE(4 * (x + width * y));
    let leaks = 0;
    const size = 120 * scale,
      pad = 7 * scale;
    const clamp = (n: number) => Math.max(pad, Math.min(size - 1 - pad, n));
    const head = (x: number, y: number) =>
      pixel(894 * scale + x, 535 * scale + y);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (head(x, y) !== head(clamp(x), clamp(y))) leaks++;
      }
    expect(leaks, name).toBe(0);
  }
});

it("occludes the inside of the yoke and the cylinder window", async () => {
  const orm = await sharp("src/assets/models/weapons/Kestrel-orm.webp")
    .raw()
    .toBuffer();
  for (const part of [kestrel.Body, kestrel.Crane]) {
    const { position, normal, uv } = part.attributes;
    let samples = 0;
    for (let i = 0; i < position.count; i++) {
      const { x, y, z } = new Vector3()
        .fromBufferAttribute(position, i)
        .multiplyScalar(1000);
      const inside =
        part === kestrel.Body
          ? Math.abs(x) < 10 &&
            z > -54 &&
            z < -8 &&
            y > 19 &&
            y < 29 &&
            normal.getY(i) < -0.92
          : z > -14 && y > 3 && y < 23 && normal.getX(i) > 0.9;
      if (!inside) continue;
      const offset =
        Math.floor(uv.getX(i) * 1024) + 1024 * Math.floor(uv.getY(i) * 1024);
      expect(orm[4 * offset]).toBeLessThan(85);
      samples++;
    }
    expect(samples).toBeGreaterThan(0);
  }
});

it("interpolates radial normals around both drawn case walls, including the seam", () => {
  for (const part of [kestrel.Round, kestrel.Case]) {
    const { position, normal } = part.attributes;
    const p = new Vector3(),
      n = new Vector3();
    const angles = new Set<number>();
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      n.fromBufferAttribute(normal, i);
      // Exclude the inside wall, mouth and shoulder planes.
      if (
        Math.abs(Math.hypot(p.x, p.y) - 0.0058) > 0.00002 ||
        Math.abs(n.z) > 0.1
      )
        continue;
      angles.add(Math.atan2(p.y, p.x));
      p.z = 0;
      expect(n.dot(p.normalize())).toBeGreaterThan(0.9999);
    }
    expect(angles.size).toBeGreaterThanOrEqual(20);
  }
});

// Same display transform as Three's ACESFilmicToneMapping at unit exposure.
function display(linear: Vector3) {
  const v = linear
    .divideScalar(0.6)
    .applyMatrix3(
      new Matrix3().set(
        0.59719,
        0.35458,
        0.04823,
        0.076,
        0.90834,
        0.01566,
        0.0284,
        0.13383,
        0.83777,
      ),
    );
  const fit = (x: number) =>
    (x * (x + 0.0245786) - 0.000090537) /
    (x * (0.983729 * x + 0.432951) + 0.238081);
  v.set(fit(v.x), fit(v.y), fit(v.z)).applyMatrix3(
    new Matrix3().set(
      1.60475,
      -0.53108,
      -0.07367,
      -0.10208,
      1.10813,
      -0.00605,
      -0.00327,
      -0.07276,
      1.07602,
    ),
  );
  return new Color(v.x, v.y, v.z).convertLinearToSRGB();
}

it.each([
  ["ready", 176, 49, 0],
  ["loaded", 185, 77, 0.48],
] as const)(
  "keeps the %s head gold through the display curve",
  (_, x, y, panel) => {
    // Representative reflected directions and panel solid-angle weights
    // from the two range views. A swatch check, not a second renderer.
    const probe = metalProbe();
    const radiance = (channel: number) =>
      DataUtils.fromHalfFloat(probe.image.data![4 * (y * 256 + x) + channel]);
    const incident = new Vector3(radiance(0), radiance(1), radiance(2));
    probe.dispose();
    incident.addScaledVector(
      new Vector3().setFromColor(new Color(0xf8fbff)),
      1.15 * panel,
    );
    const { color, uv } = kestrel.Round.attributes;
    let head = 0;
    while (
      head < uv.count &&
      (uv.getX(head) < 0.87 || uv.getY(head) > 0.65 || color.getX(head) < 0.8)
    )
      head++;
    expect(head).toBeLessThan(uv.count);
    const { r, g, b } = display(
      incident.multiply(new Vector3().fromBufferAttribute(color, head)),
    );
    expect(r - g).toBeGreaterThan(0.05);
    expect(r - b).toBeGreaterThan(0.3);
    const hue = (60 * (g - b)) / (r - b);
    expect(hue).toBeGreaterThan(36);
    expect(hue).toBeLessThan(49);
  },
);
