import { writeFileSync } from "node:fs";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  AmbientLight,
  Box3,
  DirectionalLight,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { expect, test, vi } from "vitest";
import { burstTime, materialBurst, materialView } from "@/benchmark/materials";
import { benchmarkHeight } from "@/benchmark/route";
import { GRAVITY } from "@/constants/physics";
import { impactBay, impactPanels } from "@/constants/range";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { PropWorld } from "@/gameplay/props/PropWorld";
import { createDisplay } from "@/gameplay/props/display";
import { GlassMarks } from "@/gameplay/impacts/glassMarks";
import { prewarmImpact } from "@/gameplay/impacts/prewarmImpact";
import {
  ImpactParticles,
  impactSpray,
} from "@/gameplay/impacts/ImpactParticles";
import { stoneImpact } from "@/gameplay/equipment/weapons";
import { batchRoom, surfaceQuery } from "@/world/summit/architecture/geometry";
import { impactSurface, isStone } from "@/gameplay/impacts/impactSurface";
import { Room } from "@/world/summit/layout";
import { makePalette } from "@/world/summit/materials/materials";
import { materialSamples } from "@/world/summit/fixtures/range";
import { metalEnvironment } from "@/world/summit/materials/reflections";
import { distribution } from "@/utils/frameTiming";
import { offscreen } from "./native";

test("keeps glass bores clear through overlapping cracks and clips them at the pane edge", async () => {
  const size = 384;
  const { gl, canvas } = await offscreen(size, size);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(size, size, false);
  renderer.setClearColor(0xbcbcbc);
  const environment = metalEnvironment();
  const marks = new GlassMarks(2, environment);
  const scene = new Scene();
  scene.add(marks);
  // Two pixels per millimetre, with the pane ending 55 mm right of centre.
  const camera = new OrthographicCamera(-0.096, 0.096, 0.096, -0.096, 0.01, 3);
  camera.position.z = 1;
  const pane = new Box3(new Vector3(-1, -1, -0.0254), new Vector3(0.055, 1, 0));
  const first = new Matrix4();
  const second = new Matrix4().makeRotationZ(0.65).setPosition(0.04, 0, 0);
  function draw(...poses: Matrix4[]) {
    marks.count = 0;
    for (const pose of poses) marks.mark(pose, pane, 1);
    marks.finish();
    renderer.render(scene, camera);
    const data = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, data);
    expect(gl.getError()).toBe(gl.NO_ERROR);
    return data;
  }
  try {
    prewarmImpact(scene, marks);
    const bare = draw();
    const warm = renderer.info.programs!.length;
    const single = draw(first);
    const both = draw(first, second);
    expect(renderer.info.render.calls).toBe(1);
    expect(renderer.info.programs!.length).toBe(warm);
    let leak = 0,
      dark = 0,
      bright = 0,
      covered = 0,
      cracks = 0;
    for (let i = 0; i < bare.length; i += 4) {
      const x = ((i / 4) % size) - size / 2,
        y = Math.floor(i / 4 / size) - size / 2;
      const r = Math.hypot(x, y);
      const neighbour = Math.hypot(x - 80, y) < 16;
      if (r < 16 || neighbour || x > 112) leak += Math.abs(both[i] - bare[i]);
      const delta = single[i] - bare[i];
      if (neighbour && delta > 4) covered++;
      if (r < 47 && delta < -20) dark++;
      if (r < 90 && delta > 12) bright++;
      if (r > 165 && Math.abs(delta) > 4) cracks++;
    }
    expect(leak).toBe(0);
    expect(covered).toBeGreaterThan(100);
    expect(bright).toBeGreaterThan(2000);
    expect(dark).toBeGreaterThan(100);
    expect(cracks).toBeGreaterThan(50);
    // Removing a neighbour restores the original cracks. The reverse side
    // shows the same damage, with a different reflection.
    expect(draw(first).every((v, i) => v === single[i])).toBe(true);
    camera.position.z = -1;
    camera.lookAt(0, 0, 0);
    const back = draw(first);
    let changed = 0;
    for (let i = 0; i < back.length; i += 4) {
      const mirror = i + 4 * (size - 1 - 2 * ((i / 4) % size));
      if (back[i] !== bare[i] && Math.abs(back[i] - single[mirror]) > 10)
        changed++;
    }
    expect(changed).toBeGreaterThan(100);
    expect(draw().every((v, i) => v === bare[i])).toBe(true);
  } finally {
    marks.dispose();
    environment.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});

// Freeze the burst so every layer sees the same marks, spray ages, camera
// and lighting. The gameplay replay separately measures live simulation.
test("renders and times the particle and decal layers on each range panel", async () => {
  await RAPIER.init();
  const height = benchmarkHeight,
    width = Math.round((height * 16) / 9);
  const { gl, canvas } = await offscreen(width, height);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(width, height, false);
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const query = timer && gl.createQuery();
  const camera = new PerspectiveCamera(60, width / height, 0.03, 20);
  const scene = new Scene();
  const lamp = new DirectionalLight(0xfff9ed, 2.2);
  lamp.position.set(-3, 5, 2);
  const palette = makePalette();
  const { face, z } = impactBay;
  const room = new Room(
    "range",
    "concrete",
    [face - 2, -0.25, z],
    [5, 0.5, 9],
    0.5,
  );
  materialSamples(room);
  const cast = surfaceQuery([room], "all");
  const meshes = batchRoom(room).map(
    ({ geometry, finish }) =>
      new Mesh(
        geometry,
        finish === "glass" ? palette.glass.range : palette.materials[finish],
      ),
  );
  const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  const props = new PropWorld(RAPIER, world);
  const display = createDisplay(
    props,
    palette.probes.range,
    palette.environment,
  );
  const solid = display.group.getObjectByName("props:bullet-holes")!;
  const glass = display.group.getObjectByName("props:glass-marks")!;
  const breaks = display.group.getObjectByName("props:stone-breaks")!;
  const particles = new ImpactParticles(materialBurst.rounds);
  scene.add(
    ...meshes,
    lamp,
    new AmbientLight(0xffffff, 1.45),
    solid,
    glass,
    breaks,
    particles,
  );
  const focus = new Vector3(),
    eye = new Vector3();
  const bare = new Uint8Array(width * height * 4);
  const pixels = new Uint8Array(bare.length);
  const rows = [];
  try {
    for (const panel of impactPanels) {
      props.marks.clear();
      particles.begin();
      for (let i = 0; i < materialBurst.rounds; i++) {
        const t =
          (materialBurst.start + i * materialBurst.spacing) * PHYSICS_STEP;
        materialView(panel, t, eye, focus);
        const direction = focus.clone().sub(eye).normalize();
        const hit = cast(new Raycaster(eye, direction, 0, 4))!;
        expect(impactSurface(hit.finish)).toBe(panel.surface);
        const id = "round-" + i;
        const spray = impactSpray(
          id,
          direction.toArray(),
          hit.normal.toArray(),
          panel.surface,
          "dragon",
        )!;
        props.mark(
          id,
          hit.point,
          hit.normal,
          panel.surface,
          stoneImpact("dragon").fracture,
        );
        const age = burstTime - t;
        if (age < spray.lifetime) particles.emit(hit.point, age, spray);
      }
      particles.finish();
      display.draw(props, 0, -1);
      const holes = panel.surface === "glass" ? glass : solid;
      expect(solid.visible && glass.visible).toBe(false);
      expect(holes.visible).toBe(true);
      expect(breaks.visible).toBe(isStone(panel.surface));
      materialView(panel, burstTime, camera.position, focus);
      camera.lookAt(focus);
      // Interleave layers to spread changes in clock speed across all four
      // measurements. Read the images back only after the timed frames.
      const layers = ["bare", "decals", "particles", "both"].map((layer) => ({
        layer,
        times: [] as number[],
        gpu: [] as number[],
      }));
      const select = (layer: string) => {
        particles.visible = layer === "particles" || layer === "both";
        holes.visible = layer === "decals" || layer === "both";
        breaks.visible = holes.visible && isStone(panel.surface);
      };
      for (let i = 0; i < 96; i++) {
        for (const { layer, times, gpu } of layers) {
          select(layer);
          if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
          const start = performance.now();
          renderer.render(scene, camera);
          if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
          gl.finish();
          if (i < 24) continue;
          times.push(performance.now() - start);
          if (
            query &&
            gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) &&
            !gl.getParameter(timer.GPU_DISJOINT_EXT)
          )
            gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        }
      }
      for (const { layer, times, gpu } of layers) {
        select(layer);
        renderer.render(scene, camera);
        const draws = renderer.info.render.calls;
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        expect(gl.getError()).toBe(gl.NO_ERROR);
        if (layer === "bare") bare.set(pixels);
        let changed = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (
            Math.abs(pixels[i] - bare[i]) > 4 ||
            Math.abs(pixels[i + 1] - bare[i + 1]) > 4 ||
            Math.abs(pixels[i + 2] - bare[i + 2]) > 4
          )
            changed++;
        if (layer !== "bare")
          expect(changed, panel.label + " " + layer).toBeGreaterThan(100);
        const frameMs = distribution(times)!;
        const gpuMs = distribution(gpu);
        rows.push({
          material: panel.id,
          layer,
          draws,
          changed,
          frameMs,
          gpuMs,
        });
      }
    }
    const device = gl.getParameter(gl.RENDERER);
    console.log(device, width, height, "serialized frame times (ms)");
    console.table(
      rows.map(({ frameMs, gpuMs, ...row }) => ({
        ...row,
        p50: frameMs.p50.toFixed(3),
        p95: frameMs.p95.toFixed(3),
        gpu50: gpuMs?.p50.toFixed(3),
        gpu95: gpuMs?.p95.toFixed(3),
      })),
    );
    if (process.env.MATERIALS_OUT)
      writeFileSync(
        process.env.MATERIALS_OUT,
        JSON.stringify({ device, width, height, rows }, null, 2),
      );
  } finally {
    if (query) gl.deleteQuery(query);
    display.dispose();
    props.wood.dispose();
    world.free();
    particles.dispose();
    for (const mesh of meshes) mesh.geometry.dispose();
    palette.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
