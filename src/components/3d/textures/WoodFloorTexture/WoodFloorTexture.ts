import { randomStream } from "@/level/geometry";
import * as THREE from "three";

/** Two by four metres of lacquered maple. Each strip wraps with its own grain. */
export function createWoodFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  const width = (canvas.height = 512);
  const height = (canvas.width = 1024);
  const ctx = canvas.getContext("2d")!;
  // Run the long grain along world X in the floor and glass reflection maps.
  ctx.setTransform(0, 1, 1, 0, 0, 0);
  const rng = randomStream(42);
  ctx.fillStyle = "#b68a57";
  ctx.fillRect(0, 0, width, height);
  // 62.5 mm boards run lengthwise, with two different cuts per repeat.
  for (let x = 0; x < width; x += 16) {
    const offset = Math.floor(rng() * height);
    const joint = Math.round(height * (0.29 + 0.42 * rng()));
    for (const [start, length] of [
      [offset, joint],
      [offset + joint, height - joint],
    ]) {
      const tone = `hsl(${32 + rng() * 4} 65% ${68 + rng() * 10}%)`;
      const y = start % height;
      const grain = Array.from({ length: 30 }, () => ({
        u: x + 2 + rng() * 12,
        v: rng() * length,
        run: 45 + rng() * 160,
        bend: rng() * 7 - 3.5,
        color: rng() < 0.5 ? "#fff4cf30" : "#93541c20",
      }));
      for (const top of y + length > height ? [y, y - height] : [y]) {
        ctx.fillStyle = tone;
        ctx.fillRect(x + 0.7, top + 0.8, 15.3, length - 0.8);
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 1, top + 1, 15, length - 1);
        ctx.clip();
        for (const { u, v, run, bend, color } of grain) {
          ctx.strokeStyle = color;
          ctx.beginPath();
          ctx.moveTo(u, top + v - run / 2);
          ctx.quadraticCurveTo(u + bend, top + v, u, top + v + run / 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.x = 0.5;
  texture.anisotropy = 8;
  return texture;
}
