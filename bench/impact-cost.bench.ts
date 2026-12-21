import RAPIER from "@dimforge/rapier3d-compat";
import { writeFileSync } from "node:fs";
import { test, expect, vi } from "vitest";
import {
  AmbientLight,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { GRAVITY } from "@/constants/physics";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { holePose, holeBatch } from "@/gameplay/impacts/bulletHoles";
import {
  ImpactParticles,
  impactSpray,
} from "@/gameplay/impacts/ImpactParticles";
import { StoneChunks } from "@/gameplay/impacts/StoneChunks";
import { stoneBreakBatch, breakDepth } from "@/gameplay/impacts/stoneBreaks";
import { stoneImpact, WEAPONS } from "@/gameplay/equipment/weapons";
import { fitMark } from "@/gameplay/impacts/wrappedMarks";
import { gameConfig } from "@/config";
import { metalEnvironment } from "@/world/summit/materials/reflections";
import { offscreen } from "./native";
import { registerImpactDust } from "@/engine/rendering/impactDust";
import { QUALITY_PRESETS } from "@/engine/rendering/settings";
import { impactPipeline } from "./impactPipeline";

function stats(samples: number[]) {
  const sorted = samples.slice().sort((a, b) => a - b);
  const at = (fraction: number) => sorted[Math.floor(fraction * sorted.length)];
  return { n: sorted.length, p50: at(0.5), p95: at(0.95) };
}

// Stress sustained rifle fire with a full debris pool. Keep the camera,
// material mix, shot directions and number of ticks identical on each run.
test("stone impact cost under sustained fire", async () => {
  await RAPIER.init();
  const low = process.env.BENCH_PRESET === "Performance";
  const previous = { ...gameConfig };
  if (low) Object.assign(gameConfig, QUALITY_PRESETS.Performance);
  const width = low ? 1280 : 2560,
    height = low ? 720 : 1440;
  const { gl, canvas } = await offscreen(width, height);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.info.autoReset = false;
  renderer.setSize(width, height, false);
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const query = timer && gl.createQuery();
  const environment = metalEnvironment();
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, width / height, 0.03, 200);
  const wall = new Mesh(
    new PlaneGeometry(40, 20),
    new MeshStandardMaterial({ color: 0x8c8a84 }),
  );
  const lamp = new DirectionalLight(0xfff9ed, 2.2);
  lamp.position.set(2, 5, 3);
  const particles = new ImpactParticles(144);
  const holes = holeBatch(128);
  const breaks = stoneBreakBatch(128, environment);
  const { fracture } = stoneImpact("dragon");
  const stress = process.env.IMPACT_STRESS === "1";
  const interval = Math.round(
    WEAPONS.dragon.interval / PHYSICS_STEP / (stress ? 3 : 1),
  );
  const normal = new Vector3(0, 0, 1);
  const scale = new Vector3().setScalar(fracture);
  const rows = [];
  scene.add(
    wall,
    lamp,
    new AmbientLight(0xffffff, 1.45),
    particles,
    holes,
    breaks,
  );
  const post = process.env.IMPACT_POST ?? "off";
  expect(["off", "full", "adaptive"]).toContain(post);
  const pipeline =
    post !== "off" ? await impactPipeline(renderer, scene, camera) : undefined;
  const detach =
    post === "adaptive" ? registerImpactDust(scene, particles) : undefined;

  function fixture(distance: number) {
    camera.position.set(0, 1.6, distance);
    const world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(20, 0.1, 20).setTranslation(0, -0.1, 0),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(20, 10, 0.1).setTranslation(0, 0, -0.1),
    );
    const chunks = new StoneChunks(RAPIER, world, environment);
    scene.add(chunks);
    function shot(i: number) {
      const point = new Vector3(
        0.42 * Math.sin(i * 1.51),
        1.5 + 0.23 * Math.cos(i * 1.23),
        0,
      );
      const direction = point.clone().sub(camera.position);
      const spray = impactSpray(
        String(i),
        direction.toArray(),
        normal.toArray(),
        i % 3 === 0 ? "obsidian" : "concrete",
        "dragon",
      )!;
      return { point, spray };
    }
    const shots = Array.from({ length: 180 }, (_, i) => shot(i));
    const history = Math.ceil(
      shots[0].spray.lifetime / (interval * PHYSICS_STEP),
    );
    for (let i = 0; i < 128; i++) {
      const { point, spray } = shots[i];
      const matrix = holePose(point, normal, String(i), spray.surface);
      holes.setMatrixAt(i, matrix);
      holes.geometry.attributes.recess.setX(i, breakDepth * fracture);
      breaks.setMatrixAt(i, matrix.scale(scale));
      breaks.geometry.attributes.stonePatch.setXY(
        i,
        i % 4,
        Number(spray.surface === "obsidian"),
      );
    }
    holes.count = breaks.count = 128;
    holes.instanceMatrix.needsUpdate = breaks.instanceMatrix.needsUpdate = true;
    const strikes: number[] = [],
      solves: number[] = [],
      emissions: number[] = [],
      poses: number[] = [];
    let peak = 0;
    function tick(t: number, record = false) {
      const n = Math.floor(t / interval);
      if (t % interval === 0) {
        const { point, spray } = shots[n % shots.length];
        const start = performance.now();
        chunks.strike(point, spray);
        if (record) strikes.push(performance.now() - start);
      }
      const start = performance.now();
      world.step();
      const end = performance.now();
      if (chunks.step(PHYSICS_STEP)) chunks.draw(0.5);
      if (record) {
        poses.push(performance.now() - end);
        solves.push(end - start);
        peak = Math.max(peak, world.bodies.len());
      }
      const emitStart = record ? performance.now() : 0;
      particles.begin();
      for (let i = Math.max(0, n - history); i <= n; i++) {
        const { point, spray } = shots[i % shots.length];
        const age = (t - i * interval) * PHYSICS_STEP;
        if (age < spray.lifetime) particles.emit(point, age, spray);
      }
      particles.finish();
      if (record) emissions.push(performance.now() - emitStart);
    }
    return {
      chunks,
      tick,
      stats: () => ({
        peak,
        strike: stats(strikes),
        step: stats(solves),
        poses: stats(poses),
        emissions: stats(emissions),
      }),
      dispose() {
        scene.remove(chunks);
        chunks.dispose();
        world.free();
      },
    };
  }

  try {
    const cpu = fixture(8);
    for (let i = 0; i < 1200; i++) cpu.tick(i, i >= 240);
    const physics = cpu.stats();
    cpu.dispose();
    expect(physics.peak).toBe(96);
    const fitTimes = [];
    const up = new Vector3(0, 1, 0);
    for (let i = 0; i < 180; i++) {
      const start = performance.now();
      const mark = fitMark(
        String(i),
        new Vector3(6, 0, -45 - (i % 64) * 0.1),
        up,
        "concrete",
        fracture,
      );
      const elapsed = performance.now() - start;
      expect(mark).toBeTruthy();
      if (i >= 20) fitTimes.push(elapsed);
      mark?.wrap?.cut.dispose();
    }
    const fit = stats(fitTimes);
    console.log({ physics, fit });
    for (const distance of stress ? [2.5, 1] : [8, 2.5]) {
      let wallDraws = 0;
      for (const layer of ["wall", "chunks", "marks", "particles", "all"]) {
        const run = fixture(distance);
        for (let t = 0; t < 180; t++) run.tick(t);
        const frame: number[] = [],
          submit: number[] = [],
          gpu: number[] = [],
          draws: number[] = [],
          triangles: number[] = [];
        for (let i = 0; i < 96; i++) {
          run.tick(180 + i);
          run.chunks.visible = layer === "all" || layer === "chunks";
          particles.visible = layer === "all" || layer === "particles";
          breaks.visible = holes.visible = layer === "all" || layer === "marks";
          renderer.info.reset();
          if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
          const start = performance.now();
          if (pipeline) pipeline.draw();
          else renderer.render(scene, camera);
          const end = performance.now();
          if (query) gl.endQuery(timer.TIME_ELAPSED_EXT);
          gl.finish();
          const time = performance.now() - start;
          if (i < 24) continue;
          frame.push(time);
          submit.push(end - start);
          draws.push(renderer.info.render.calls);
          triangles.push(renderer.info.render.triangles);
          if (
            query &&
            gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE) &&
            !gl.getParameter(timer.GPU_DISJOINT_EXT)
          )
            gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
        }
        rows.push({
          distance,
          layer,
          frame: stats(frame),
          submit: stats(submit),
          gpu: stats(gpu),
          draws: stats(draws),
          triangles: stats(triangles),
        });
        run.dispose();
        if (layer === "wall") wallDraws = Math.max(...draws);
        if (layer === "chunks") {
          expect(Math.min(...draws)).toBeGreaterThan(wallDraws);
          expect(Math.max(...draws)).toBeLessThanOrEqual(wallDraws + 12);
        }
      }
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
    const result = {
      device: gl.getParameter(gl.RENDERER),
      width,
      height,
      effects: gameConfig.effects,
      post,
      shotsPerSecond: 1 / (interval * PHYSICS_STEP),
      physics,
      fit,
      rows,
    };
    console.log(result.device, result.effects);
    console.table(
      rows.map((s) => ({
        m: s.distance,
        layer: s.layer,
        draws: s.draws.p50,
        triangles: s.triangles.p50,
        submit: s.submit.p50.toFixed(3),
        gpu: s.gpu.p50?.toFixed(3),
        frame: s.frame.p50.toFixed(3),
        p95: s.frame.p95.toFixed(3),
      })),
    );
    if (process.env.IMPACT_OUT)
      writeFileSync(process.env.IMPACT_OUT, JSON.stringify(result, null, 2));
  } finally {
    detach?.();
    Object.assign(gameConfig, previous);
    if (query) gl.deleteQuery(query);
    environment.dispose();
    breaks.material.normalMap?.dispose();
    holes.material.map?.dispose();
    holes.material.normalMap?.dispose();
    for (const mesh of [wall, breaks, holes]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    holes.dispose();
    breaks.dispose();
    particles.dispose();
    if (pipeline) await pipeline.dispose();
    else renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
