// Run after simulate.mjs. Validate the on-disk results independently of the
// simulator's shoreline search and include diagonal land connections.
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { scenarios } from "./cases.mjs";
import { n, count, step, cell, neighbours } from "./grid.mjs";

function checkComponents(water, report) {
  const seen = new Uint8Array(count);
  const queue = new Int32Array(count);
  function component(start, wet) {
    assert.equal(seen[start], 0, "Connected land masses");
    assert.equal(water[start], wet);
    const directions = wet ? [1, -1, n, -n] : neighbours;
    let end = 1;
    queue[0] = start;
    seen[start] = 1;
    for (let head = 0; head < end; head++) {
      const i = queue[head];
      for (const d of directions) {
        const j = i + d;
        if (water[j] !== wet || seen[j] || Math.abs((j % n) - (i % n)) > 1)
          continue;
        seen[j] = 1;
        queue[end++] = j;
      }
    }
    return end * step * step;
  }
  component(0, 0);
  assert.equal(component(cell(0, 0), 0), report.main.area);
  assert.equal(component(cell(...report.vent), 0), report.satellite.area);
  assert.equal(component(water.indexOf(1), 1), report.area);
  assert.ok(seen.every(Boolean), "Additional island or disconnected water");
}

for (const settings of scenarios) {
  const dir = "media/caldera/runs/" + settings.id + "/";
  const report = JSON.parse(readFileSync(dir + "result.json", "utf8"));
  assert.deepEqual(report.settings, settings);
  assert.equal(report.step, step);
  assert.equal(report.n, n);
  function layer(name) {
    const bytes = readFileSync(dir + name + ".f32");
    assert.equal(bytes.length, count * 4);
    const grid = new Float32Array(bytes.buffer, bytes.byteOffset, count);
    assert.ok(grid.every(Number.isFinite), name);
    return grid;
  }
  for (const stage of ["base", "volcano", "collapse", "flow", "cut"])
    layer(stage);
  const before = layer("vents"),
    h = layer("eroded"),
    cover = layer("forest"),
    soil = layer("soil");
  const water = readFileSync(dir + "lake.u8");
  assert.equal(water.length, count);
  checkComponents(water, report);
  let balance = report.exportVolume,
    volume = 0;
  for (let i = 0; i < count; i++) {
    balance += (h[i] - before[i]) * step * step;
    if (water[i]) {
      assert.ok(h[i] < report.level);
      volume += (report.level - h[i]) * step * step;
      assert.equal(cover[i], 0);
    }
    assert.ok(cover[i] >= 0 && cover[i] <= 1 && soil[i] >= 0);
  }
  assert.ok(cover.some((v) => v > 0.5));
  assert.ok(Math.abs(volume - report.volume) < 0.01);
  // Accumulated roundoff from writing float32 elevations over 591361 cells.
  assert.ok(Math.abs(balance) < 10, "Unaccounted terrain volume " + balance);
  for (const side of [report.main.width, report.main.depth])
    assert.ok(side >= 900 && side <= 1100);
  assert.ok(report.level < report.spill && report.rim[0] > report.main.peak);
  assert.ok(report.span >= 24 && report.span <= 115);
  const [[x1, z1], [x2, z2]] = report.crossing;
  assert.equal(water[cell((x1 + x2) / 2, (z1 + z2) / 2)], 1);
  assert.ok(report.drop > 60 && report.cliff <= 78);
  assert.ok(h[cell(0, 0)] - h[cell(0, 30)] > 20, "Court cliff is too flat");
  console.log(
    settings.id,
    settings.name,
    "passed. Erosion balance error",
    balance.toFixed(2),
    "m³",
  );
}
