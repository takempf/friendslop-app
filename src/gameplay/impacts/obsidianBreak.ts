import { grainField } from "@/world/summit/materials/concrete";
import { randomStream } from "@/world/summit/architecture/geometry";

// Volcanic glass breaks in shells. Each flake exposes a smooth curved face
// bounded by steeper cuts. Two intersecting cuts leave a sharp ridge.
export function obsidianBreak(size: number, variant: number) {
  const random = randomStream(7141 + variant * 937);
  const height = new Float32Array(size * size);
  const warp = grainField(
    size,
    [
      [8, 0.17],
      [21, 0.066],
      [70, 0.038],
    ],
    random,
  );
  const scale = size / 2;

  function flake(
    x: number,
    y: number,
    angle: number,
    length: number,
    width: number,
    depth: number,
  ) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const lean = (random() - 0.5) * 0.8;
    const taper = 0.25 + 0.67 * random();
    const waves = 40 + 31 * random();
    const tip = 0.84 + 0.28 * random();
    const skew = 0.7 * (random() - 0.5);
    const radius = Math.hypot(length, width);
    const left = Math.max(7, Math.floor((1 + x - radius) * scale));
    const right = Math.min(size - 7, Math.ceil((1 + x + radius) * scale));
    const bottom = Math.max(7, Math.floor((1 + y - radius) * scale));
    const top = Math.min(size - 7, Math.ceil((1 + y + radius) * scale));
    for (let row = bottom; row < top; row++) {
      const dy = (row + 0.5) / scale - 1 - y;
      for (let col = left; col < right; col++) {
        const dx = (col + 0.5) / scale - 1 - x;
        const i = row * size + col;
        const u = (c * dx + s * dy) / length;
        const v = (c * dy - s * dx) / width;
        const face = 1 - u * (0.32 + 0.68 * u) - 0.72 * v * v;
        const sides = 0.55 + u * taper - Math.abs(v + lean * u);
        const back = 0.27 + u - lean * v;
        const end = tip - u - Math.abs(0.6 * v + skew);
        const cut = Math.min(sides, back, end) + warp[i];
        if (face < 0 || cut < 0) continue;
        // Shallow arcs follow the fracture front across the polished face.
        const r = Math.sqrt((u + 0.19) ** 2 + 0.8 * v * v);
        const phase = waves * r + 2.8 * Math.sin(10 * r) + warp[i] * 5;
        const ripple = 0.003 * Math.sin(phase) + 0.001 * Math.sin(phase * 2.6);
        const h = Math.min(face + ripple, cut * 3.7) * depth;
        height[i] = Math.max(height[i], h);
      }
    }
  }

  // Stagger the starts along a split through the strike. A few deep,
  // overlapping scoops leave an asymmetric hollow around the bullet bore.
  flake(0, 0, random() * 6.28, 0.38, 0.38, 0.73);
  const tilt = random() * 0.24 - 0.03;
  for (const side of [-1, 1]) {
    const x = (0.154 + random() * 0.095) * side,
      y = tilt * side;
    for (let j = 0; j < 5; j++) {
      const a = (j + 0.8 * random()) * Math.PI * 0.4;
      flake(
        x + 0.065 * Math.cos(a),
        y + 0.065 * Math.sin(a),
        a,
        0.38 + 0.23 * random(),
        0.26 + 0.25 * random(),
        0.57 + 0.25 * random(),
      );
    }
  }

  // Chip secondary slivers from the lip without roughening the interior.
  for (let j = 0; j < 105; j++) {
    const angle = random() * Math.PI * 2;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let r = 0.86;
    while (r > 0.25) {
      const col = Math.floor((1 + r * c) * scale);
      const row = Math.floor((1 + r * s) * scale);
      if (height[row * size + col] > 0.11) break;
      r -= 1 / scale;
    }
    const length = j < 55 ? 0.065 + 0.17 * random() : 0.04 + 0.076 * random();
    flake(
      r * c,
      r * s,
      angle + (random() < 0.5 ? -1 : 1) * (0.8 + random() * 1.2),
      length,
      length * (0.24 + 0.5 * random()),
      length * 1.15,
    );
  }
  return height;
}
