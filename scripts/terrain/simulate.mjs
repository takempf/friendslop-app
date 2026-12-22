import { mkdirSync, writeFileSync } from "node:fs";
import { scenarios } from "./cases.mjs";
import { n, step, cell, count, xAt, zAt, neighbours } from "./grid.mjs";
import { foundation, grow, collapse, rebuild } from "./formation.mjs";
import { relax, erode, lake, forest } from "./evolution.mjs";

function island(h, level, water, origin) {
  const seen = new Uint8Array(count);
  const q = [cell(...origin)],
    shore = [];
  seen[q[0]] = 1;
  if (water[q[0]]) throw Error("Submerged vent");
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity,
    peak = 0;
  for (let k = 0; k < q.length; k++) {
    const i = q[k],
      x = xAt(i),
      z = zAt(i);
    if (
      Math.abs(x) >= (step * (n - 1)) / 2 ||
      Math.abs(z) >= (step * (n - 1)) / 2
    )
      throw Error("Island connected to rim");
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
    peak = Math.max(peak, h[i] - level);
    let edge = false;
    for (const d of neighbours) {
      if (water[i + d]) {
        edge = true;
        continue;
      }
      if (!seen[i + d]) {
        q.push(i + d);
        seen[i + d] = 1;
      }
    }
    if (edge) shore.push(i);
  }
  return {
    width: maxX - minX + step,
    depth: maxZ - minZ + step,
    peak,
    area: q.length * step * step,
    shore,
  };
}

function metrics(h, lakeState, vent, trees) {
  const { level, water, spill, area, volume, stages } = lakeState;
  const main = island(h, level, water, [0, 0]),
    sat = island(h, level, water, vent);
  let span = Infinity,
    crossing;
  for (const i of main.shore)
    for (const j of sat.shore) {
      const d = Math.hypot(xAt(i) - xAt(j), zAt(i) - zAt(j));
      if (d < span) {
        span = d;
        crossing = [
          [xAt(i), zAt(i)],
          [xAt(j), zAt(j)],
        ];
      }
    }
  let cliff = 0;
  while (cliff < 280 && !water[cell(0, cliff)]) cliff += step;
  const rim = [];
  for (let i = 0; i < 360; i++) {
    const a = (i * Math.PI) / 180;
    let high = -Infinity;
    for (let r = 850; r <= 2000; r += step)
      high = Math.max(
        high,
        h[cell(r * Math.cos(a), r * Math.sin(a) - 285)] - level,
      );
    rim.push(high);
  }
  let wetTrees = 0;
  for (let i = 0; i < count; i++) if (trees[i] && water[i]) wetTrees++;
  const { shore: shore1, ...islandStats } = main,
    { shore: shore2, ...satelliteStats } = sat;
  return {
    main: islandStats,
    satellite: satelliteStats,
    vent,
    span: Math.round(span),
    crossing,
    cliff,
    drop: Math.round(h[cell(0, 0)] - level),
    rim: [Math.round(Math.min(...rim)), Math.round(Math.max(...rim))],
    wetTrees,
    level,
    spill,
    area,
    volume,
    stages,
  };
}

for (const s of scenarios) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(s.id))
    continue;
  const dir = "media/caldera/runs/" + s.id;
  mkdirSync(dir, { recursive: true });
  const state = foundation(s);
  const save = (name, data = state.h) =>
    writeFileSync(dir + "/" + name + ".f32", data);
  save("base");
  grow(state, s);
  erode(state, s, 3);
  save("volcano");
  collapse(state, s);
  relax(state, 18, 0.86);
  save("collapse");
  const vent = rebuild(state, s);
  relax(state, 7, 0.75);
  save("vents");
  const initial = lake(state.h, s);
  const { flow, cut, exportVolume } = erode(
    state,
    s,
    Math.round(10 * s.age),
    initial.water,
  );
  save("eroded");
  save("flow", flow);
  save("cut", cut);
  save("soil", state.soil);
  const final = lake(state.h, s);
  writeFileSync(dir + "/lake.u8", final.water);
  const trees = forest(state, flow, final, s);
  save("forest", trees);
  const report = metrics(state.h, final, vent, trees);
  writeFileSync(
    dir + "/result.json",
    JSON.stringify({ n, step, settings: s, ...report, exportVolume }, null, 2) +
      "\n",
  );
  const { main, satellite, span, cliff, drop, rim, level } = report;
  console.log(
    s.id,
    s.name,
    main.width,
    main.depth,
    "peak",
    main.peak.toFixed(0),
    "sat",
    satellite.width,
    "span",
    span,
    "cliff",
    cliff,
    drop,
    "rim",
    rim,
    "lake",
    level,
  );
}
