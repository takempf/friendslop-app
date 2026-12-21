import { expect, test, vi } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  AmbientLight,
  Color,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import { holePose, holeBatch } from "@/games/firingRange/bulletHoles";
import { prewarmImpact } from "@/games/firingRange/prewarmImpact";
import {
  ImpactParticles,
  impactSpray,
} from "@/games/firingRange/ImpactParticles";
import { stoneBreakBatch, breakDepth } from "@/games/firingRange/stoneBreaks";
import { StoneChunks } from "@/games/firingRange/StoneChunks";
import { metalEnvironment } from "@/level/reflections";
import { TARGET_RADIUS } from "@/constants/range";
import { offscreen } from "./native";
import { impactPipeline } from "./impactPipeline";
import { gameConfig } from "@/config";
import { registerImpactDust } from "@/graphics/impactDust";

test.each(["fxaa", "hybrid", "off"] as const)(
  "reconstructs half-resolution dust behind a sharp foreground edge with %s",
  async (aa) => {
    const width = 385,
      height = 256;
    const { gl, canvas } = await offscreen(width, height);
    const renderer = new WebGLRenderer({ canvas, context: gl });
    renderer.setSize(width, height, false);
    const scene = new Scene();
    const camera = new PerspectiveCamera(65, width / height, 0.03, 100);
    camera.position.z = 1;
    const particles = new ImpactParticles(32);
    const cover = new Mesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({ color: 0x122030 }),
    );
    cover.position.set(0.5, 0, 0.9);
    scene.add(particles, cover);
    const previous = { ...gameConfig };
    Object.assign(gameConfig, {
      ambientOcclusion: aa === "fxaa",
      antiAliasing: aa,
      crtEnabled: false,
      ditherEnabled: false,
      sharpness: aa === "off" ? 0.1 : 0,
      effects: "medium",
    });
    const pipeline = await impactPipeline(renderer, scene, camera);
    const pixels = () => {
      pipeline.draw();
      const data = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      expect(gl.getError()).toBe(gl.NO_ERROR);
      return data;
    };
    try {
      particles.begin();
      particles.finish();
      const bare = pixels();
      for (let i = 0; i < 16; i++) {
        const spray = impactSpray(
          String(i),
          [-5, 0, -1],
          [0, 0, 1],
          "concrete",
          "dragon",
        )!;
        // Include a fresh burst of chips under the older clouds.
        particles.emit(new Vector3(), i === 0 ? 0.08 : 0.85 + i * 0.055, spray);
      }
      particles.finish();
      const full = pixels();
      const programs = renderer.info.programs!.length;
      const range = { ...particles.geometry.drawRange };
      const detach = registerImpactDust(scene, particles);
      expect(particles.useHalfResolution(camera)).toBe(true);
      const targets = vi.spyOn(renderer, "setRenderTarget");
      const half = pixels();
      expect(
        targets.mock.calls.some(
          ([target]) =>
            target?.width === 193 &&
            target.height === 128 &&
            !target.depthBuffer,
        ),
      ).toBe(true);
      targets.mockRestore();
      expect(particles.geometry.drawRange).toEqual(range);
      expect(renderer.info.programs!.length).toBe(programs);
      let brightness = 0,
        difference = 0,
        leak = 0;
      for (let p = 0; p < width * height; p++) {
        const x = p % width;
        if (x < width / 2 - 2) {
          brightness += full[4 * p];
          difference += Math.abs(full[4 * p] - half[4 * p]);
        }
        if (x > width / 2 + 2)
          leak = Math.max(leak, Math.abs(half[4 * p] - bare[4 * p]));
      }
      expect(brightness).toBeGreaterThan(500000);
      expect(difference / brightness).toBeLessThan(0.045);
      expect(leak).toBeLessThan(3);
      particles.begin();
      particles.finish();
      expect(pixels().every((v, i) => v === bare[i])).toBe(true);
      detach();
    } finally {
      Object.assign(gameConfig, previous);
      particles.dispose();
      cover.geometry.dispose();
      cover.material.dispose();
      await pipeline.dispose();
      gl.destroy();
      vi.restoreAllMocks();
    }
  },
);

test("renders stone relief, reflected dust and falling chips and splinters", async () => {
  const size = 384;
  const { gl, canvas } = await offscreen(size, size);
  const renderer = new WebGLRenderer({ canvas, context: gl });
  renderer.setSize(size, size, false);
  const camera = new PerspectiveCamera(48, 1, 0.03, 200);
  const scene = new Scene();
  const wall = new Mesh(
    new PlaneGeometry(4, 4),
    new MeshStandardMaterial({ color: 0x898a8f }),
  );
  const lamp = new DirectionalLight(0xfff9ed, 2.2);
  lamp.position.set(2, 5, 3);
  const environment = metalEnvironment();
  const breaks = stoneBreakBatch(1, environment);
  const holes = holeBatch(1);
  const target = holeBatch(1, TARGET_RADIUS);
  const particles = new ImpactParticles(1);
  scene.add(
    wall,
    breaks,
    holes,
    particles,
    lamp,
    new AmbientLight(0xffffff, 1.45),
  );
  const origin = new Vector3();
  const mark = holePose(origin, new Vector3(0, 0, 1));
  breaks.setMatrixAt(0, mark);
  holes.setMatrixAt(0, mark);
  holes.setColorAt(0, new Color());
  holes.geometry.attributes.recess.setX(0, breakDepth);
  function draw() {
    renderer.render(scene, camera);
    const pixels = new Uint8Array(size * size * 4);
    gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return pixels;
  }
  try {
    camera.position.z = 0.5;
    holes.visible = breaks.visible = particles.visible = false;
    const bare = draw();
    for (const batch of [holes, breaks, target]) prewarmImpact(scene, batch);
    particles.prewarm(scene);
    expect(draw().every((value, i) => value === bare[i])).toBe(true);
    const warmPrograms = renderer.info.programs!.length;
    draw();
    expect(renderer.info.render.calls).toBe(1);
    breaks.count = holes.count = 1;
    holes.visible = breaks.visible = true;

    // The bore moves in the opening with the viewer, while the chipped
    // surface itself stays flush against the wall.
    for (const side of [-1, 1]) {
      camera.position.set(side * 0.4, 0, 0.4);
      camera.lookAt(origin);
      const surface = draw();
      const center = size / 2;
      const pixel = (x: number) =>
        surface[4 * (size * center + center + x * side)];
      expect(pixel(12)).toBeLessThan(65);
      expect(pixel(-24)).toBeGreaterThan(65);
      expect(Math.abs(pixel(120) - pixel(-120))).toBeLessThan(4);
    }

    // Without the bullet hole the exposed aggregate still has its own
    // fine-scale variation under the lamp.
    camera.position.set(0, 0, 0.5);
    camera.lookAt(origin);
    holes.visible = false;
    const grain = draw();
    const patch = breaks.geometry.attributes.stonePatch;
    patch.setY(0, 1);
    patch.needsUpdate = true;
    const obsidian = draw();
    let contrast = 0;
    let smoothStone = 0,
      smoothGlass = 0;
    let concreteRed = 0,
      obsidianRed = 0,
      obsidianBlue = 0;
    for (let y = 160; y < 224; y++) {
      for (let x = 160; x < 224; x++) {
        const i = 4 * (y * size + x);
        contrast += Math.abs(grain[i] - grain[i + 4]);
        if (Math.abs(grain[i] - grain[i + 4]) < 3) smoothStone++;
        if (Math.abs(obsidian[i] - obsidian[i + 4]) < 3) smoothGlass++;
        concreteRed += grain[i];
        obsidianRed += obsidian[i];
        obsidianBlue += obsidian[i + 2];
      }
    }
    expect(contrast / (64 * 64)).toBeGreaterThan(4);
    expect(smoothGlass).toBeGreaterThan(2 * smoothStone);
    expect(obsidianRed).toBeLessThan(0.65 * concreteRed);
    expect(obsidianBlue).toBeGreaterThan(obsidianRed);
    scene.remove(wall, breaks);
    // All four cuts expose warm wood in longer strips along the grain.
    holes.visible = true;
    const { recess, woodPatch } = holes.geometry.attributes;
    recess.setX(0, 0);
    recess.needsUpdate = true;
    for (let tile = 1; tile <= 4; tile++) {
      woodPatch.setX(0, tile);
      woodPatch.needsUpdate = true;
      const cut = draw();
      let along = 0,
        across = 0;
      for (let i = 0; i < cut.length; i += 4) {
        if (cut[i] - cut[i + 2] < 24) continue;
        along = Math.max(along, Math.abs(Math.floor(i / 4 / size) - size / 2));
        across = Math.max(across, Math.abs(((i / 4) % size) - size / 2));
      }
      expect(across).toBeGreaterThan(10);
      expect(along).toBeGreaterThan(1.2 * across);
    }
    scene.remove(holes);
    // The bore is centred on the rim. Its outside half must stay clear.
    target.setMatrixAt(0, mark);
    target.geometry.attributes.targetCenter.setXYZ(0, -TARGET_RADIUS, 0, 0);
    target.geometry.attributes.targetCenter.needsUpdate = true;
    target.count = 1;
    scene.add(target);
    const rim = draw();
    const middle = 4 * ((size * size) / 2 + size / 2);
    expect(rim[middle - 32]).toBeGreaterThan(0);
    expect(rim[middle + 32]).toBe(0);
    scene.remove(target);
    camera.position.set(0, 0, 4);
    camera.lookAt(origin);
    const spray = impactSpray("stone", [4, 0, -3], [0, 0, 1], "concrete")!;
    const rifle = impactSpray(
      "stone",
      [4, 0, -3],
      [0, 0, 1],
      "concrete",
      "dragon",
    )!;
    function sample(t: number, impact = spray, dustOnly = false) {
      particles.begin();
      particles.emit(origin, t, impact);
      particles.finish();
      if (dustOnly) particles.geometry.setDrawRange(cloud.start, cloud.count);
      return draw();
    }

    // Compare the composite with each layer in isolation on black.
    const [chips, cloud] = particles.geometry.groups;
    const full = sample(0.08, rifle);
    expect(renderer.info.programs!.length).toBe(warmPrograms);
    particles.geometry.setDrawRange(chips.start, chips.count);
    const fragments = draw();
    particles.geometry.setDrawRange(cloud.start, cloud.count);
    const dust = draw();
    const burst = sample(0.16, rifle, true);
    let overlap = 0,
      remaining = 0,
      left = 0,
      right = 0;
    for (let i = 0; i < full.length; i += 4) {
      if (dust[i] > 130 && fragments[i] > 50) {
        overlap += fragments[i];
        remaining += Math.abs(full[i] - dust[i]);
      }
      if (burst[i] > 32) {
        const x = (i / 4) % size;
        if (x > size * 0.65) right++;
        if (x < size * 0.35) left++;
      }
    }
    expect(overlap).toBeGreaterThan(100);
    expect(remaining).toBeLessThan(0.6 * overlap);
    expect(right).toBeGreaterThan(left + 200);

    // Isolate the fine chips. A grazing hit from either side should carry
    // them past the strike in the same direction as the physical chunks.
    for (const side of [-1, 1]) {
      const graze = impactSpray(
        "wall",
        [4 * side, 0, -1],
        [0, 0, 1],
        "stone",
        "dragon",
      )!;
      sample(0.1, graze);
      particles.geometry.setDrawRange(chips.start, chips.count);
      const flecks = draw();
      let ahead = 0,
        behind = 0;
      for (let i = 0; i < flecks.length; i += 4) {
        const dx = ((i / 4) % size) - size / 2;
        if (dx * side > 0) ahead += flecks[i];
        else behind += flecks[i];
      }
      expect(ahead).toBeGreaterThan(1000);
      expect(behind).toBeLessThan(ahead * 0.02);
    }

    // Measure the peak alpha of a single parcel before overlapping layers
    // build density. The tip is clear of the wall by the end of the burst.
    renderer.setClearAlpha(0);
    sample(0.06);
    particles.geometry.setDrawRange(cloud.start + cloud.count - 6, 6);
    const tip = draw();
    let peak = 0;
    for (let i = 3; i < tip.length; i += 4) peak = Math.max(peak, tip[i]);
    expect(peak / 255).toBeCloseTo(0.56 * 0.66, 2);
    renderer.setClearAlpha(1);

    function totals(frame: Uint8Array) {
      let red = 0,
        blue = 0,
        below = 0,
        above = 0;
      for (let i = 0; i < frame.length; i += 4) {
        red += frame[i];
        blue += frame[i + 2];
        if (i < frame.length / 2) below += frame[i];
        else above += frame[i];
      }
      return { red, blue, below, above };
    }
    const dark = impactSpray("stone", [4, 0, -3], [0, 0, 1], "obsidian")!;
    // Hold the seed, camera and time fixed. The silhouette of the rifle
    // plume should already be distinct while the debris is airborne.
    expect(totals(sample(0.08, rifle, true)).red).toBeGreaterThan(
      2 * totals(sample(0.08, spray, true)).red,
    );
    const ash = totals(sample(0.08, dark, true));
    expect(ash.red).toBeLessThan(totals(dust).red * 0.7);
    expect(ash.blue).toBeGreaterThan(ash.red);
    const wood = impactSpray("stone", [4, 0, -3], [0, 0, 1], "plywood")!;
    // Force the powder draw as it would occur in a volley with stone hits.
    expect(totals(sample(0.08, wood, true)).red).toBe(0);
    const slivers = totals(sample(0.08, wood));
    expect(slivers.red).toBeGreaterThan(slivers.blue * 1.5);
    expect(particles.geometry.drawRange.count).toBe(wood.count * 6);
    expect(wood.count * 6).toBeLessThan(chips.count);
    for (const material of [spray, dark, wood]) {
      sample(0.5, material);
      particles.geometry.setDrawRange(chips.start, chips.count);
      const { below, above } = totals(draw());
      expect(below).toBeGreaterThan(above * 2);
    }

    // View the plane of incidence side-on. The surface normal points
    // left on screen. Exclude the round puff at the origin when measuring
    // the direction and vertical spread of the jet.
    camera.position.set(4, 0, 0);
    camera.lookAt(origin);
    // A head-on shot should leave some fibres by the wall while a few
    // fly over a metre. A concurrent stone draw mustn't add more slivers.
    const fibres = sample(
      0.2,
      impactSpray("wood", [0, 0, -1], [0, 0, 1], "plywood")!,
    );
    particles.geometry.setDrawRange(chips.start, chips.count);
    expect(draw().every((v, i) => v === fibres[i])).toBe(true);
    const pixelsPerMetre = (size * camera.projectionMatrix.elements[0]) / 8;
    let near = 0,
      far = 0;
    for (let i = 0; i < fibres.length; i += 4) {
      const distance = (size / 2 - ((i / 4) % size)) / pixelsPerMetre;
      if (distance < 0.25) near += fibres[i];
      if (distance > 1) far += fibres[i];
    }
    expect(near).toBeGreaterThan(100);
    expect(far).toBeGreaterThan(100);

    function plume(t: number, degrees: number, id = "stone") {
      const angle = (degrees * Math.PI) / 180;
      const strike = impactSpray(
        id,
        [0, Math.sin(angle), -Math.cos(angle)],
        [0, 0, 1],
        "concrete",
      )!;
      const frame = sample(t, strike, true);
      let weight = 0,
        x = 0,
        y = 0,
        yy = 0;
      for (let i = 0; i < frame.length; i += 4) {
        const dx = size / 2 - (((i / 4) % size) + 0.5);
        const dy = Math.floor(i / 4 / size) + 0.5 - size / 2;
        if (dx * dx + dy * dy < (size * 0.16) ** 2) continue;
        weight += frame[i];
        x += dx * frame[i];
        y += dy * frame[i];
        yy += dy * dy * frame[i];
      }
      const center = y / weight;
      return {
        angle: (Math.atan2(y, x) * 180) / Math.PI,
        reach: Math.hypot(x, y) / weight,
        center,
        spread: Math.sqrt(yy / weight - center * center),
        weight,
      };
    }
    const shots = Array.from({ length: 16 }, (_, i) =>
      plume(0.2, 0, "plume-" + i),
    );
    const angles = shots.map((s) => s.angle);
    const reaches = shots.map((s) => s.reach);
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(3);
    expect(Math.max(...reaches) / Math.min(...reaches)).toBeGreaterThan(1.1);
    for (const angle of [-60, -20, 0, 35, 65]) {
      const observed = shots.map(
        (_, i) => plume(0.2, angle, "plume-" + i).angle,
      );
      const mean =
        observed.reduce((sum, value) => sum + value, 0) / observed.length;
      expect(Math.abs(mean - angle)).toBeLessThan(2);
      expect(observed.every((value) => Math.abs(value - angle) < 7)).toBe(true);
    }
    const early = plume(0.4, 0);
    const late = plume(1.3, 0);
    expect(late.weight).toBeLessThan(early.weight);
    expect(late.center).toBeLessThan(early.center - 5);
    expect(late.spread).toBeGreaterThan(early.spread * 1.04);
    // The opaque batches use per-piece alpha hashing. Measure the rendered
    // fade against black, including the environment-lit obsidian material.
    particles.visible = false;
    camera.position.set(0, 0, 0.45);
    camera.lookAt(origin);
    await RAPIER.init();
    const world = new RAPIER.World(new Vector3());
    const chunks = new StoneChunks(RAPIER, world, environment);
    scene.add(chunks);
    try {
      chunks.prewarm();
      expect(totals(draw()).red).toBe(0);
      expect(world.bodies.len()).toBe(0);
      const prepared = renderer.info.programs!.length;
      draw();
      expect(renderer.info.render.calls).toBe(0);
      for (const surface of ["concrete", "obsidian"] as const) {
        const hit = impactSpray("wall", [0, 0, -1], [0, 0, 1], surface)!;
        chunks.strike(origin, hit);
        const pistol = totals(draw());
        expect(renderer.info.programs!.length).toBe(prepared);
        chunks.step(31);
        chunks.strike(
          origin,
          impactSpray("wall", [0, 0, -1], [0, 0, 1], surface, "dragon")!,
        );
        const rifle = totals(draw());
        expect(pistol.red).toBeGreaterThan(1000);
        expect(rifle.red).toBeGreaterThan(6 * pistol.red);
        chunks.step(30.5);
        const fading = totals(draw());
        expect(fading.red / rifle.red).toBeGreaterThan(0.42);
        expect(fading.red / rifle.red).toBeLessThan(0.58);
        chunks.step(0.5);
        expect(totals(draw()).red).toBe(0);
      }
    } finally {
      chunks.dispose();
      world.free();
    }
    expect(gl.getError()).toBe(gl.NO_ERROR);
  } finally {
    environment.dispose();
    breaks.material.normalMap?.dispose();
    holes.material.map?.dispose();
    holes.material.normalMap?.dispose();
    target.material.map?.dispose();
    for (const mesh of [wall, breaks, holes, target]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    holes.dispose();
    target.dispose();
    breaks.dispose();
    particles.dispose();
    renderer.dispose();
    gl.destroy();
    vi.restoreAllMocks();
  }
});
