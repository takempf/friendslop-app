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
import {
  COURT,
  GOAL_BAY_PITCH,
  RACK_CENTERS,
  RACK_DEPTH,
} from "@/constants/basketball";
import { batchRoom } from "@/world/summit/architecture/geometry";
import { cacheDaylightShadows } from "@/world/summit/lighting/shadowCache";
import {
  applyWindowLight,
  configureDaylightShadow,
  daylightDistance,
} from "@/world/summit/lighting/windowLight";
import { rooms, type Point } from "@/world/summit/layout";
import { offscreen } from "./native";

test("the west gym wall stays evenly lit as the view moves", async () => {
  const size = 96;
  const { gl, canvas } = await offscreen(size, size);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(size, size, false);
  const scene = new Scene();
  const camera = new PerspectiveCamera(5, 1);
  const batches = batchRoom(rooms.find((room) => room.zone === "court")!);
  // Isolate daylight on the actual flat panel between the pier and the joint.
  const wall = new Mesh(
    batches.find((b) => b.finish === "concrete")!.geometry,
    new MeshStandardMaterial(),
  );
  applyWindowLight(wall);
  const sun = new DirectionalLight();
  sun.position.set(1, 0.45, 1.5);
  const sky = new HemisphereLight(0xffffff, 0xffffff, 0.35);
  scene.add(wall, sun, sky);
  const pixels = new Uint8Array(size * size * 4);
  const west = COURT.x - COURT.halfLength;
  const z = COURT.z + 0.75 * GOAL_BAY_PITCH;
  try {
    for (const offset of [-7.5, 0, 3.2]) {
      camera.position.set(west + 13, 1.78, z + offset);
      camera.lookAt(west, 1.145, z);
      for (const day of [true, false]) {
        sun.intensity = day ? 2 : 0;
        sky.visible = !day;
        renderer.render(scene, camera);
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const red = pixels.filter((_, i) => i % 4 === 0);
        // A lab fragment loses direct sun and gains the lab's constant
        // ambient fill at night. Neither should appear anywhere on this panel.
        const darkest = Math.min(...red);
        const brightest = Math.max(...red);
        expect(darkest).toBeGreaterThan(day ? 130 : 70);
        if (!day) expect(brightest).toBeLessThan(110);
        expect(brightest - darkest).toBeLessThan(4);
      }
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    for (const { geometry } of batches) geometry.dispose();
    wall.material.dispose();
    sun.dispose();
    sky.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});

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
      // From farther downrange the same slope hits the 4.64 m court header.
      expect(sample([6, 1, -90], [0, 0.05, 1])).toBe(0);
      // Window vs ceiling in the gallery and window vs end wall in the gym.
      expect(sample([6, 2, -20], [1, 0.15, 0])).toBeGreaterThan(100);
      expect(sample([6, 2, -20], [0.01, 1, 0])).toBe(0);
      expect(sample([6, 2, 0], [0, 0.3, 1])).toBeGreaterThan(100);
      expect(sample([6, 2, 0], [1, 0.05, 0])).toBe(0);
      // Both ends and the backs of the ball alcoves are solid. The opposite
      // sideline still admits sunlight across the full width of the court.
      for (const x of [-7, ...RACK_CENTERS, 22]) {
        expect(sample([x, 1.4, 0], [0, 0.02, -1])).toBe(0);
        expect(sample([x, 1.4, 0], [0, 0.02, 1])).toBeGreaterThan(100);
      }
      // A probe at the rear of either recess still faces the court windows.
      for (const x of RACK_CENTERS) {
        const back: Point = [x, 1.5, COURT.entryZ - RACK_DEPTH];
        expect(sample(back, [0, 0.02, 1])).toBeGreaterThan(100);
      }
      expect(gl.getError()).toBe(gl.NO_ERROR);
    }
    // A moving obstruction in a valid beam still casts an ordinary shadow,
    // even at the far end of the range, well outside the old depth limits.
    // At the court entrance the beam must pass below the header.
    const origin: Point = [6, 1, -90];
    const beam: Point = [0, 0.04, 1];
    expect(sample(origin, beam)).toBeGreaterThan(100);
    const caster = probe.clone();
    caster.castShadow = true;
    caster.scale.setScalar(10);
    caster.position.fromArray(origin).addScaledVector(new Vector3(...beam), 40);
    scene.add(caster);
    expect(sample(origin, beam)).toBe(0);
    caster.position.x += 4;
    expect(sample(origin, beam)).toBeGreaterThan(100);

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
