import { expect, test, vi } from "vitest";
import {
  BackSide,
  Mesh,
  MeshDepthMaterial,
  OrthographicCamera,
  RGBADepthPacking,
  MeshNormalMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { createArchitecture } from "@/world/summit/architecture/architecture";
import { makePalette } from "@/world/summit/materials/materials";
import { gates } from "@/world/summit/fixtures/fixtures";
import { offscreen } from "./native";

test("portal and box tests leave the first visible surface intact through every entrance", async () => {
  const w = 160,
    h = 90;
  const { gl, canvas } = await offscreen(w, h);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(w, h, false);
  const camera = new PerspectiveCamera(70, w / h, 0.1, 2600);
  const scene = new Scene();
  const material = new MeshNormalMaterial();
  scene.overrideMaterial = material;
  const palette = makePalette();
  const building = createArchitecture(palette);
  for (const { mesh } of building.pieces) scene.add(mesh);
  const culled = new Uint8Array(w * h * 4);
  const full = new Uint8Array(culled.length);
  const locations = [
    [6, -20],
    [6, 1],
    [-6, -8],
    [-9, -4],
    [-10, -7],
    [5, 8],
    [-3, 5],
    [6, -15],
    [13, -26],
    [15, -43],
    [-5, -62],
    [-50, -35],
    [-12, -27],
    [-24, -5],
    [-20, -12],
    [-3, -22],
    [10, -32],
    [18, -8],
    [6, -39],
    [-34, -19],
    [-20, -31],
    [-45, -9],
  ];
  for (const gate of Object.values(gates)) {
    const [x, , z] = gate.center;
    for (const d of [-0.65, -0.1, 0.1, 0.65])
      locations.push([x + d * Math.sin(gate.yaw), z + d * Math.cos(gate.yaw)]);
  }
  function draw(buffer: Uint8Array) {
    renderer.render(scene, camera);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buffer);
  }
  let skipped = 0;
  try {
    for (const fov of [14, 115, 70]) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
      for (const [x, z] of locations)
        for (let i = 0; i < 16; i++) {
          camera.position.set(x, 1.83, z);
          const theta = (Math.PI * i) / 8;
          camera.lookAt(x + Math.sin(theta), 1.92, z + Math.cos(theta));
          building.update(camera);
          draw(culled);
          for (const { mesh } of building.pieces) {
            if (!mesh.visible) skipped++;
            mesh.visible = true;
          }
          draw(full);
          expect(
            culled.every((v, j) => v === full[j]),
            JSON.stringify({ x, z, i, fov }),
          ).toBe(true);
        }
    }
    expect(skipped).toBeGreaterThan(0);
    // From deep in the gallery, zoom in on the atrium window fasteners.
    camera.position.set(-34, 1.83, -20);
    camera.lookAt(14, 2, -20);
    building.update(camera);
    const trim = building.pieces.filter(
      (p) => p.mesh.visible && p.mesh.geometry === p.coarse,
    );
    expect(trim.length).toBeGreaterThan(0);
    for (const p of trim)
      expect(p.coarse!.index!.count).toBeLessThan(p.geometry.index!.count);
    // Even when the camera uses lower detail, compare the actual shadow
    // depth against every full-resolution caster from three sun angles.
    const original = new Scene();
    const depth = new MeshDepthMaterial({
      side: BackSide,
      depthPacking: RGBADepthPacking,
    });
    for (const { geometry, finish } of building.pieces)
      if (!["cool", "warm", "glass"].includes(finish))
        original.add(new Mesh(geometry, depth));
    expect(building.casters.children.length).toBeLessThan(
      original.children.length,
    );
    building.casters.overrideMaterial = depth;
    const sun = new OrthographicCamera(-55, 55, 35, -35, 1, 520);
    try {
      for (const x of [-90, 0, 90]) {
        sun.position.set(x, 85, 61);
        sun.lookAt(-10, 2, -20);
        renderer.render(original, sun);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, full);
        renderer.render(building.casters, sun);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, culled);
        expect(full.some((v, i) => i % 4 !== 3 && v !== 0)).toBe(true);
        expect(culled.every((v, i) => v === full[i])).toBe(true);
      }
    } finally {
      building.casters.overrideMaterial = null;
      depth.dispose();
    }
    camera.fov = 14;
    camera.updateProjectionMatrix();
    building.update(camera);
    const magnified = trim.filter((p) => p.mesh.visible);
    expect(magnified.length).toBeGreaterThan(0);
    expect(magnified.every((p) => p.mesh.geometry === p.geometry)).toBe(true);
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    building.dispose();
    palette.dispose();
    material.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
