import { expect, test, vi } from "vitest";
import {
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { cacheDaylightShadows } from "@/level/shadowCache";
import { configureDaylightShadow, daylightDistance } from "@/level/windowLight";
import type { Point } from "@/level/layout";
import { offscreen } from "./native";

test("only unobstructed windows admit direct light, even without a shadow map", async () => {
  const { gl, canvas } = await offscreen(9, 9);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  const scene = new Scene();
  const light = new DirectionalLight();
  configureDaylightShadow(light);
  scene.add(light, light.target);
  const cleanup = cacheDaylightShadows(scene, light);
  const probe = new Mesh(new SphereGeometry(0.1), new MeshStandardMaterial());
  scene.add(probe);
  const camera = new PerspectiveCamera(8, 1, 0.01, 10);
  const pixel = new Uint8Array(4);
  // Face a white surface straight into the sun. Leave the walls out of the
  // shadow pass so a missing aperture check cannot pass by accident.
  function sample(position: Point, direction: Point) {
    const ray = new Vector3(...direction).normalize();
    light.position
      .copy(light.target.position)
      .addScaledVector(ray, daylightDistance);
    probe.position.fromArray(position);
    camera.position.copy(probe.position).add(ray);
    camera.lookAt(probe.position);
    renderer.render(scene, camera);
    gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return pixel[0];
  }
  try {
    for (const shadows of [false, true]) {
      renderer.shadowMap.enabled = light.castShadow = shadows;
      // Across the lab, above the doors, and behind the range partition.
      expect(sample([-58, 16, -21], [1, 0.3, 0])).toBe(0);
      expect(sample([-38, 2, -28], [1, 0.05, 0])).toBe(0);
      expect(sample([-22, 6, -20], [1, 0.05, 0])).toBe(0);
      expect(sample([14, 2, -82], [0, 0.05, 1])).toBe(0);
      // The lab and range can see through the open doors at grazing angles.
      expect(sample([-38, 2, -20], [1, 0.05, 0])).toBeGreaterThan(100);
      expect(sample([6, 1, -60], [0, 0.05, 1])).toBeGreaterThan(100);
      // Window vs ceiling in the gallery and window vs end wall in the gym.
      expect(sample([6, 2, -20], [1, 0.15, 0])).toBeGreaterThan(100);
      expect(sample([6, 2, -20], [0.01, 1, 0])).toBe(0);
      expect(sample([6, 2, 0], [0, 0.3, 1])).toBeGreaterThan(100);
      expect(sample([6, 2, 0], [1, 0.05, 0])).toBe(0);
      // Across the rear glazing the left wing is in the lab's shadow.
      expect(sample([-7, 2, 0], [0, 0.1, -1])).toBe(0);
      expect(sample([22, 2, 0], [0, 0.1, -1])).toBeGreaterThan(100);
      expect(gl.getError()).toBe(gl.NO_ERROR);
    }
    // A moving obstruction in a valid beam still casts an ordinary shadow,
    // even at the far end of the range, well outside the old depth limits.
    const caster = probe.clone();
    caster.castShadow = true;
    caster.scale.setScalar(10);
    caster.position.set(6, 3, -50);
    scene.add(caster);
    expect(sample([6, 1, -90], [0, 0.05, 1])).toBe(0);
    caster.position.x += 4;
    expect(sample([6, 1, -90], [0, 0.05, 1])).toBeGreaterThan(100);

    // The sky changes at night. The ceiling panels in the enclosed wings
    // stay on, with the outdoor contribution fading near each entrance.
    light.intensity = 0;
    const sky = new HemisphereLight(0xffffff, 0xffffff);
    scene.add(sky);
    function changeAt(position: Point) {
      sky.intensity = 1.6;
      const day = sample(position, [1, 0, 0]);
      sky.intensity = 0.35;
      return day - sample(position, [1, 0, 0]);
    }
    expect(changeAt([-38, 2, -20])).toBe(0);
    expect(changeAt([6, 2, -60])).toBe(0);
    const transition = changeAt([-5, 2, -20]);
    expect(transition).toBeGreaterThan(0);
    expect(changeAt([6, 2, -20])).toBeGreaterThan(transition);
    expect(changeAt([6, 2, 0])).toBeGreaterThan(transition);
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    cleanup();
    probe.geometry.dispose();
    probe.material.dispose();
    light.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
