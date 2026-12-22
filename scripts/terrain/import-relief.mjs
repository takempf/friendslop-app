// Run once after extracting the USGS 3DEP crop in docs/terrain.md.
// Keep the input separate from the game asset. Only the bake needs it.
import { readFileSync, writeFileSync } from "node:fs";

const raw = readFileSync("media/caldera/relief.flt");
const width = 1281;
const level = 1880.51;
if (
  raw.length !== width * width * 4 ||
  Math.abs(raw.readFloatLE(4 * Math.floor((width * width) / 2)) - level) > 0.1
)
  throw Error("Expected a 1281 × 1281 float32 crop centred on Crater Lake");
const data = Buffer.alloc(width * width * 2);
for (let i = 0; i < width * width; i++) {
  const metres = raw.readFloatLE(i * 4) - level;
  if (!Number.isFinite(metres) || Math.abs(metres) > 700)
    throw Error("Invalid elevation");
  data.writeInt16LE(Math.round(metres * 4), i * 2);
}
// Trace from outside to skip Wizard Island. Report metres of relief
// relative to the raster lake level, with clockwise angles from east.
const samples = 720;
const table = Array.from({ length: samples }, (_, i) => {
  const a = (i * 2 * Math.PI) / samples;
  let high = 0;
  for (let r = 605; r > 300; r--) {
    const k =
      (640 + Math.round(r * Math.sin(a))) * 1281 +
      640 +
      Math.round(r * Math.cos(a));
    const y = data.readInt16LE(2 * k) * 0.25;
    if (y <= 0.25 && high > 90) return [r * 10, high];
    high = Math.max(high, y);
  }
  throw Error("Open survey transect " + i);
});

writeFileSync(
  "art/terrain/mazama.csv",
  "degrees,shore_m,high_m\n" +
    table.map(([shore, high], i) => [i / 2, shore, high].join(",")).join("\n") +
    "\n",
);
