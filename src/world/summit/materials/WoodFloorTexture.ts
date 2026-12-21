import { randomStream } from "@/world/summit/architecture/geometry";
import * as THREE from "three";

// MFMA random-length maple, using the wider 3¼-inch face.
const foot = 0.3048;
const boardWidth = (3.25 / 12) * foot;
const rows = 32;
const boardsPerRow = 3;
const averageLength = 5 * foot;
const tileLength = boardsPerRow * averageLength;

/** Lacquered maple running baseline to baseline along world X. */
export function createWoodFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const strip = canvas.height / rows;
  const pixelsPerMetre = canvas.width / tileLength;
  const rng = randomStream(42);
  ctx.fillStyle = "#a36a37";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let row = 0; row < rows; row++) {
    const y = row * strip;
    // Stagger rows by half a board. Each joint has a two-foot window
    // for 3–7 ft cuts, including the board that crosses the tile boundary.
    const stagger = (row % 2) * (averageLength / 2);
    const joints = Array.from({ length: boardsPerRow }, (_, i) =>
      Math.round(
        (i * averageLength + stagger + rng() * 2 * foot) * pixelsPerMetre,
      ),
    );
    joints.push(joints[0] + canvas.width);
    for (let i = 0; i < boardsPerRow; i++) {
      const start = joints[i];
      const length = joints[i + 1] - start;
      const tone = `hsl(${29 + rng() * 5} 70% ${60 + rng() * 11}%)`;
      const grain = Array.from({ length: Math.round(length / 14) }, () => ({
        u: rng() * length,
        v: y + 2 + rng() * (strip - 4),
        run: 40 + rng() * 145,
        bend: rng() * 6 - 3,
        color: rng() < 0.5 ? "#ffedc438" : "#93461722",
      }));
      for (let x = start; x + length > 0; x -= canvas.width) {
        ctx.fillStyle = tone;
        ctx.fillRect(x + 0.65, y + 0.5, length - 0.65, strip - 0.5);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 1, y + 1, length - 1, strip - 1);
        ctx.clip();
        for (const { u, v, run, bend, color } of grain) {
          ctx.strokeStyle = color;
          ctx.beginPath();
          ctx.moveTo(x + u - run / 2, v);
          ctx.quadraticCurveTo(x + u, v + bend, x + u + run / 2, v);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  // projectUVs maps two metres per UV unit, also used by the glass reflection.
  texture.repeat.set(2 / tileLength, 2 / (rows * boardWidth));
  texture.anisotropy = 8;
  return texture;
}
