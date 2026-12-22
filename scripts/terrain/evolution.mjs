import {
  n,
  count,
  step,
  field,
  cell,
  neighbours,
  length,
  clamp,
  smooth,
  xAt,
  zAt,
  randomStream,
} from "./grid.mjs";

function border(i) {
  return i < n || i >= count - n || i % n === 0 || i % n === n - 1;
}

// Priority-Flood. Leave physical heights alone. Spill elevations and parent
// links are only used for routing across pits and flats. Open outer edges.
export function drain(h, water) {
  const surface = h.slice(),
    heap = new Int32Array(count),
    seen = new Uint8Array(count);
  const order = new Int32Array(count),
    receiver = new Int32Array(count).fill(-1);
  let size = 0,
    visited = 0;
  function push(i) {
    seen[i] = 1;
    let k = size++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (surface[heap[p]] <= surface[i]) break;
      heap[k] = heap[p];
      k = p;
    }
    heap[k] = i;
  }
  for (let i = 0; i < count; i++) if (border(i) || water?.[i]) push(i);
  while (size) {
    const i = heap[0];
    order[visited++] = i;
    const last = heap[--size];
    let k = 0;
    while (2 * k + 1 < size) {
      let c = 2 * k + 1;
      if (c + 1 < size && surface[heap[c + 1]] < surface[heap[c]]) c++;
      if (surface[heap[c]] >= surface[last]) break;
      heap[k] = heap[c];
      k = c;
    }
    heap[k] = last;
    for (const d of neighbours) {
      const j = i + d;
      if (j < 0 || j >= count || seen[j]) continue;
      receiver[j] = i;
      surface[j] = Math.max(surface[i], h[j]);
      push(j);
    }
  }
  // Steepest descent on non-flat surfaces. Equal-height parents precede
  // their donors in flood order, so the resulting network cannot cycle.
  for (let i = 0; i < count; i++) {
    if (receiver[i] < 0) continue;
    let best = 0;
    for (let k = 0; k < 8; k++) {
      const j = i + neighbours[k],
        slope = (surface[i] - surface[j]) / length[k];
      if (slope > best) {
        best = slope;
        receiver[i] = j;
      }
    }
  }
  return { receiver, order, surface };
}

// Local, conservative hillslope transfers. Loose debris diffuses at lower
// slopes than coherent rock. Gravitational failure accelerates above repose.
export function relax({ h, soil, strength }, passes, rate) {
  const change = field();
  for (let pass = 0; pass < passes; pass++) {
    change.fill(0);
    for (let i = n + 1; i < count - n - 1; i++) {
      if (i % n === 0 || i % n === n - 1) continue;
      for (const k of [4, 5, 6, 7]) {
        const j = i + neighbours[k];
        const high = h[i] > h[j] ? i : j,
          low = high === i ? j : i;
        const rock = strength[high];
        const drop = h[high] - h[low];
        const excess = Math.max(
          0,
          drop - length[k] * (0.54 + (1.27 * rock ** 3) / (1 + soil[high])),
        );
        const transfer =
          rate *
          (0.012 * (1 - 0.9 * rock) * drop + 0.092 * excess) *
          (step / length[k]);
        change[high] -= transfer;
        change[low] += transfer;
      }
    }
    for (let i = 0; i < count; i++) {
      h[i] += change[i];
      soil[i] = Math.max(0, soil[i] + change[i]);
    }
  }
}

export function erode(state, s, iterations, water) {
  const { h, strength, soil } = state;
  const flow = field(),
    sediment = field(),
    cut = field();
  let exportVolume = 0;
  for (let pass = 0; pass < iterations; pass++) {
    const { receiver, order } = drain(h, water);
    flow.fill(s.rain * step * step);
    sediment.fill(0);
    for (let k = count - 1; k >= 0; k--) {
      const i = order[k],
        j = receiver[i];
      if (j === -1) {
        if (water?.[i]) {
          h[i] += sediment[i];
          soil[i] += sediment[i];
        } else exportVolume += sediment[i] * step * step;
        continue;
      }
      flow[j] += flow[i];
      const run = Math.abs(i - j);
      const slope =
        Math.max(0, h[i] - h[j]) /
        (run === 1 || run === n ? step : step * Math.SQRT2);
      // Stream-power proxy with m=0.5 and n=1. Local transport capacity
      // limits incision. Loose cover moves before resistant bedrock.
      const power = Math.sqrt(flow[i]) * slope;
      const capacity = 0.23 * power;
      const load = sediment[i];
      if (load > capacity) {
        const fill = Math.min((load - capacity) * 0.62, 0.42 * step);
        soil[i] += fill;
        h[i] += fill;
        sediment[j] += load - fill;
      } else {
        const available = Math.min(
          capacity - load,
          0.42 * Math.max(0, h[i] - h[j]),
        );
        const entrain = Math.min(soil[i], 0.38 * available);
        const bed = Math.min(
          available - entrain,
          0.064 * Math.max(0, power - 1.4) * (1 - strength[i]) ** 2 * s.age,
        );
        soil[i] -= entrain;
        h[i] -= entrain + bed;
        cut[i] += entrain + bed;
        sediment[j] += load + entrain + bed;
      }
    }
    relax(state, 2, 0.54 * s.age);
  }
  return { flow, cut, exportVolume };
}

const basinCell = cell(640, -170);
// Hypsometry of the closed basin. Fill with net runoff and direct rain
// less evaporation and level-dependent leakage. The low point on the
// divide caps the water stage. Only the connected lake is inundated.
export function lake(h, s) {
  const spill = drain(h).surface[basinCell];
  function flooded(level) {
    const water = new Uint8Array(count),
      q = new Int32Array(count);
    if (h[basinCell] >= level) throw Error("Dry basin seed");
    let end = 1;
    q[0] = basinCell;
    water[basinCell] = 1;
    for (let k = 0; k < end; k++) {
      const i = q[k];
      if (border(i)) throw Error("Lake overtopped the divide");
      for (const d of [-1, 1, n, -n]) {
        const j = i + d;
        if (!water[j] && h[j] < level) {
          q[end++] = j;
          water[j] = 1;
        }
      }
    }
    return { water, q, end };
  }
  if (spill <= 10) throw Error("Collapsed rim cannot retain the lake");
  const basin = flooded(spill - 0.01);
  const bins = new Float64Array(1 + Math.ceil((spill + 240) * 4));
  for (let i = 0; i < basin.end; i++) {
    const idx = Math.floor((h[basin.q[i]] + 240) * 4);
    bins[idx] += step * step;
  }
  let area = 0,
    volume = 0,
    level = -240;
  const stages = [];
  for (let k = 0; k < bins.length; k++) {
    area += bins[k];
    level = k / 4 - 240;
    if (!area) continue;
    const supply = s.rain * (0.58 * area + 0.42 * basin.end * step * step);
    const loss = 0.54 * area + 420000 * Math.max(0, level + 9);
    if (loss >= supply || level + 0.25 >= spill) break;
    volume += area * 0.25;
    if (k % 80 === 0) stages.push([level, Math.round(volume)]);
  }
  const result = flooded(level);
  volume = 0;
  for (let i = 0; i < result.end; i++)
    volume += step * step * (level - h[result.q[i]]);
  return {
    level,
    spill,
    volume,
    stages,
    water: result.water,
    area: step * step * result.end,
  };
}

export function forest({ h, soil, noise }, flow, { level, water }, s) {
  const capacity = field(),
    random = randomStream(s.seed + 473);
  let cover = field(),
    next = field();
  for (let i = n + 1; i < count - n - 1; i++) {
    const x = xAt(i),
      z = zAt(i),
      y = h[i] - level;
    if (border(i) || water[i] || y < 1.5) continue;
    const clearing = smooth(1, 1.36, Math.hypot((x + 12) / 76, (z + 66) / 118));
    const dx = (h[i + 1] - h[i - 1]) / (2 * step),
      dz = (h[i + n] - h[i - n]) / (2 * step);
    const slope = Math.hypot(dx, dz);
    const wet = clamp(
      0.09 * Math.log1p(flow[i] / (step * step)) + 0.12 * soil[i] + 0.16 * dz,
    );
    const shelter = clamp(0.54 + noise(x, z, 107) * 0.35 + 0.3 * dx);
    capacity[i] =
      clearing *
      clamp(
        (0.48 + 0.52 * wet + 0.35 * shelter + 0.21 * noise(x, z, 38)) *
          s.forest,
      ) *
      smooth(1.24, 0.42, slope) *
      smooth(237, 126, y - 37 * shelter) *
      smooth(1, 9, y);
    cover[i] = random() < capacity[i] * 0.13 ? capacity[i] * 0.55 : 0;
  }
  // Seed dispersal and competition over a succession of cohorts.
  for (let pass = 0; pass < 15; pass++) {
    for (let i = n + 1; i < count - n - 1; i++) {
      const K = capacity[i];
      if (!K) continue;
      const seeds =
        0.25 * (cover[i + 1] + cover[i - 1] + cover[i + n] + cover[i - n]);
      next[i] =
        cover[i] + (K - cover[i]) * clamp(0.52 * cover[i] + 0.64 * seeds);
    }
    [cover, next] = [next, cover];
  }
  return cover;
}
