import { Mesh, Raycaster, Texture, Vector3 } from "three";
import { expect, it } from "vitest";
import { COURT, SCORE_TICKER } from "@/constants/basketball";
import { courtHeight } from "@/world/summit/fixtures/court";
import { createMarquee } from "./marquee";

it("continues the inward-facing LED grid around all four walls at the ceiling", () => {
  const { geometry, material } = createMarquee(new Texture(), 800);
  const screen = new Mesh(geometry, material);
  const { height, border, depth } = SCORE_TICKER;
  const x = COURT.halfLength - depth;
  const z = COURT.halfWidth - depth;
  const origin = new Vector3(
    COURT.x,
    courtHeight - border - height / 2,
    COURT.z,
  );
  const corners = [
    [-x, -z],
    [x, -z],
    [x, z],
    [-x, z],
    [-x, -z],
  ];
  let column = 0;
  for (let i = 0; i < 4; i++) {
    const from = new Vector3(corners[i][0], 0, corners[i][1]);
    const to = new Vector3(corners[i + 1][0], 0, corners[i + 1][1]);
    // Look just inside either side of each fold, and through the wall centre.
    for (const t of [0.00001, 0.5, 0.99999]) {
      const offset = from.clone().lerp(to, t);
      const ray = new Raycaster(origin, offset.clone().normalize());
      const [hit] = ray.intersectObject(screen);
      expect(hit.distance).toBeCloseTo(offset.length(), 4);
      const u = hit.uv!.x;
      if (t < 0.5) expect(u).toBeCloseTo(column, 1);
      expect(u).toBeGreaterThan(column);
      column = u;
    }
  }
  expect(column).toBeCloseTo(Math.round(column), 1);
});

it("scrolls at the same speed on short loops and feeds longer than a lap without uploading every frame", () => {
  const atlas = new Texture();
  const ticker = createMarquee(atlas, 800);
  const { uLap, uScrollX } = ticker.material.uniforms;
  expect(uLap.value % 800).toBe(0);
  const perimeter =
    4 * (COURT.halfLength + COURT.halfWidth - 2 * SCORE_TICKER.depth);
  for (const [width, fps] of [
    [800, 60],
    [24000, 144],
  ]) {
    ticker.updateFeed(width);
    const version = atlas.version;
    const start = uScrollX.value;
    for (let i = 0; i < fps; i++) ticker.advance(1 / fps);
    const metres = ((uScrollX.value - start) / uLap.value) * perimeter;
    expect(metres).toBeCloseTo(0.35, 6);
    expect(atlas.version).toBe(version);
  }
});
