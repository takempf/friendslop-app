import { readFileSync } from "node:fs";

import {
  n,
  step,
  count,
  xAt,
  zAt,
  cell,
  field,
  mix,
  clamp,
  smooth,
  bell,
  variation,
} from "./grid.mjs";

// Use the measured shoreline setback and the *long* wavelengths of rim
// relief as constraints on the destruction of the cone. No DEM cells are
// copied into the simulated surface.
function survey() {
  const table = readFileSync("art/terrain/mazama.csv", "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((row) => row.split(",").slice(1).map(Number));
  const samples = table.length;
  const smoothed = table.map((_, i) =>
    [0, 1].map((k) => {
      let sum = 0,
        w = 0;
      for (let j = -18; j <= 18; j++) {
        const weight = bell(j / (k ? 9 : 4));
        sum += weight * table[(i + j + samples) % samples][k];
        w += weight;
      }
      return sum / w;
    }),
  );
  return (a, k) => {
    const t = (a / (2 * Math.PI) + 2) * samples;
    const i = Math.floor(t);
    return mix(smoothed[i % samples][k], smoothed[(i + 1) % samples][k], t - i);
  };
}
const profile = survey();

export function foundation(s) {
  const noise = variation(s.seed);
  const h = field(),
    strength = field();
  for (let i = 0; i < count; i++) {
    const x = xAt(i),
      z = zAt(i);
    h[i] =
      -32 +
      0.009 * x -
      0.012 * z +
      39 * noise(x, z, 905) +
      17 * noise(x, z, 350) +
      4 * noise(x, z, 78);
    strength[i] = clamp(
      0.52 + 0.26 * noise(x + 600, z, 320) + 0.17 * noise(x, z, 84),
    );
  }
  return { h, strength, soil: field(), noise };
}

// A broad shield overlain by two younger, steeper eruptive centres.
export function grow({ h, strength }, s) {
  const a = (s.rotation * Math.PI) / 180;
  for (let i = 0; i < count; i++) {
    const x = xAt(i),
      z = zAt(i) + 285;
    const r = Math.hypot(x / s.east, z / s.south);
    h[i] +=
      365 * bell(r / 2020) +
      283 *
        bell(Math.hypot(x - 155 * Math.cos(a), z - 172 * Math.sin(a)) / 1060) +
      142 *
        bell(Math.hypot(x + 380 * Math.cos(a), z + 313 * Math.sin(a)) / 683);
    strength[i] = mix(strength[i], 0.79, 0.4 * bell((r - 1440) / 412));
  }
}

export function collapse({ h, strength, soil, noise }, s) {
  const a = (s.rotation * Math.PI) / 180;
  for (let i = 0; i < count; i++) {
    const x = xAt(i) / s.east,
      z = (zAt(i) + 285) / s.south;
    const r = Math.hypot(x, z),
      theta = Math.atan2(z, x) + a;
    const coast = 0.304 * profile(theta, 0);
    const ridge = profile(theta, 1);
    const failure = bell(Math.sin(theta - 0.37) / 0.22);
    const width = 293 + 0.29 * ridge + 176 * failure + 73 * noise(x, z, 297);
    const spur = noise(x + z * 0.15, z, 201) + 0.4 * noise(x, z, 75);
    const inward = coast - r + 49 * spur + 6 * noise(x, z, 31);
    // The roof sags and drops along an irregular ring fault. The lower
    // edge fills with breccia. Wider failed arcs have a gentler inner wall.
    const floor =
      -131 +
      0.016 * x * Math.cos(a) +
      0.022 * z * Math.sin(a) +
      6 * noise(x, z, 291);
    const down = smooth(-width * 0.64, width * 0.49, inward);
    const pre = h[i];
    const retreat = 1 - smooth(0, 624, Math.abs(inward + width * 0.64));
    const rim = 0.3 * ridge + 94 + 16 * noise(x, z, 258) + 6 * noise(x, z, 78);
    const chute = smooth(0.15, 0.9, noise(x * 0.83, z, 157));
    const scarp =
      mix(pre, Math.min(pre, rim), retreat) - 38 * chute * bell(inward / 253);
    const rubble = (13 + 29 * failure + 13 * chute) * bell((inward - 64) / 128);
    soil[i] += rubble;
    h[i] = mix(scarp, floor, down) + rubble;
    strength[i] = mix(strength[i], 0.21, clamp(rubble / 46));
  }
}

// Spread each new lava pulse over the existing relief. A residual thickness
// freezes in place. Only the excess can move to lower neighbouring cells.
function pulse(h, cx, cz, width, depth, freeze) {
  let mobile = field(),
    next = field();
  const c = cell(cx, cz),
    reach = Math.ceil(width / step);
  const dirs = [-1, 1, -n, n];
  for (let j = -reach; j <= reach; j++)
    for (let k = -reach; k <= reach; k++) {
      const t = clamp(1 - (j * j + k * k) / (reach * reach));
      mobile[c + j * n + k] = depth * t * t;
    }
  for (let pass = 0; pass < 32; pass++) {
    const limit = reach + pass;
    for (let j = -limit; j <= limit; j++)
      for (let k = -limit; k <= limit; k++) {
        const i = c + j * n + k;
        if (mobile[i] <= 0) continue;
        const top = h[i] + mobile[i];
        let sum = 0;
        for (const d of dirs)
          sum += Math.max(0, top - h[i + d] - mobile[i + d]);
        const free = Math.min(Math.max(0, mobile[i] - freeze), 0.19 * sum);
        next[i] += mobile[i] - free;
        if (free > 0)
          for (const d of dirs)
            next[i + d] +=
              (free * Math.max(0, top - h[i + d] - mobile[i + d])) / sum;
      }
    [mobile, next] = [next, mobile];
    next.fill(0);
  }
  for (let i = 0; i < count; i++) h[i] += mobile[i];
}

// Resurgence and overlapping intracaldera eruptions. Bias the resistant
// platform edge toward the court and leave a separate vent across water.
export function rebuild({ h, strength, soil, noise }, s) {
  const a = (s.rotation * Math.PI) / 180;
  for (let i = 0; i < count; i++) {
    const x = xAt(i),
      z = zAt(i);
    if (Math.abs(x) > 990 || z > 540 || z < -1200) continue;
    const u = x - s.offset + 63 * Math.sin((z + 315) / 196 + a);
    const shear = 0.21 * Math.sin(2 * a) * (z + 290);
    const fold = 0.094 * Math.cos(3 * Math.atan2(z + 316, u) + a);
    let r =
      Math.hypot((u + shear) / (451 + 22 * Math.sin(a)), (z + 316) / 520) *
      (1 + fold);
    for (const [cx, cz, size] of s.lobes)
      r = Math.min(r, 0.52 + (0.48 * Math.hypot(x - cx, z - cz)) / size);
    const d =
      r +
      0.085 * noise(x, z, 147) +
      0.028 * noise(x, z, 60) +
      0.012 * noise(x, z, 22);
    const bench =
      67 -
      0.061 * -z +
      0.025 * x * Math.sin(a) +
      14 * noise(x, z, 268) +
      5 * noise(x, z, 69);
    const uplift = smooth(1.31, 0.72, d);
    h[i] += Math.max(0, bench - h[i]) * uplift;
    strength[i] = mix(strength[i], 0.65, uplift);
    soil[i] *= 1 - uplift;
  }
  pulse(h, s.offset - 92, -305, 264, 48, 4);
  pulse(h, s.offset + 126, -179, 187, 26, 3);
  for (const [x, z, size] of s.lobes) pulse(h, x, z, size * 0.82, 29, 2);

  for (let i = 0; i < count; i++) {
    const x = xAt(i),
      z = zAt(i);
    if (Math.abs(x) > 390 || z < -312 || z > 390) continue;
    // A local block failure opens a cove. Rigid lava survives above the
    // talus apron. The facility occupies the protected bench behind it.
    const axis =
      x -
      0.21 * z * Math.cos(a) -
      0.18 * z * Math.sign(s.vent) +
      smooth(0, 118, z) * 21 * noise(z, 0, 69);
    const lip =
      4 +
      102 * (Math.abs(axis) / s.cove) ** (1.48 + 0.6 * Math.cos(a)) +
      3.4 * noise(x, 0, 39) +
      smooth(14, 63, Math.abs(axis)) * 18 * noise(x, z, 51);
    const pad = smooth(1.78, 1, Math.hypot((x + 9) / 85, (z + 85) / 122));
    h[i] = mix(h[i], 68, pad);
    const scar = smooth(lip, lip + 47 + 7 * Math.sin(a), z);
    h[i] = mix(h[i], Math.min(h[i], -54), scar);
    strength[i] = mix(strength[i], 0.988, pad);
    if (z > 0 && z < lip + 55 && Math.abs(axis) < s.cove) strength[i] = 0.935;
  }

  // Solve for vent offset from the *actual* first shoreline. This is a
  // placement constraint, not a channel carved after running erosion.
  let vz = -Infinity;
  const clearance = s.radius + s.gap + 8;
  for (let i = 0; i < count; i++) {
    const dx = xAt(i) - s.vent;
    if (Math.abs(dx) < clearance && h[i] > 0 && zAt(i) < 330)
      vz = Math.max(vz, zAt(i) + Math.sqrt(clearance * clearance - dx * dx));
  }
  vz = Math.max(vz, s.radius + 114);
  for (let i = 0; i < count; i++) {
    const x = xAt(i) - s.vent,
      z = zAt(i) - vz;
    const r = Math.hypot(x, z);
    if (r > 2 * s.radius) continue;
    const skew = 0.17 * Math.sin(a);
    const radial = Math.hypot(x * (1 + skew), z / (1 + skew)) / s.radius;
    const lobes =
      0.23 * Math.cos(3 * Math.atan2(z, x) + a) + 0.16 * noise(x, z, 51);
    const apron = s.radius * 0.34 * (1 - radial + lobes);
    const cone =
      (0.48 + 0.08 * Math.cos(a)) * s.radius -
      0.6 * Math.hypot(x + 0.16 * s.radius, z) -
      0.12 * s.radius * bell(radial / 0.15);
    const shoulder =
      0.32 * s.radius -
      0.52 * Math.hypot(x - 0.42 * s.radius, z + 0.18 * s.radius);
    const y = Math.max(apron, cone, shoulder) + 2 * noise(x, z, 24);
    const cover = smooth(1.92, 1.15, radial);
    h[i] = mix(h[i], Math.max(h[i], y), cover);
    strength[i] = mix(strength[i], 0.54, cover);
    soil[i] = mix(soil[i], 2.6, cover);
  }
  pulse(
    h,
    s.vent + s.radius * 0.76 * Math.cos(a),
    vz + s.radius * 0.76 * Math.sin(a),
    s.radius * 0.64,
    13,
    1.2,
  );
  return [s.vent, Math.round(vz)];
}
