import { writeFileSync, readFileSync } from "node:fs";
import { scenarios } from "./cases.mjs";
import { createCanvas, load, plan, sightline } from "./maps.mjs";

const dir = "media/caldera";
const stages = [
  "base",
  "volcano",
  "collapse",
  "vents",
  "eroded",
  "lake",
  "forest",
];
const sheet = createCanvas(2048, 2440);
const ctx = sheet.getContext("2d");
const ink = "#102f36",
  dark = "#102b32",
  parchment = "#f4f1e9";
function label(text, x, y, font, color = ink) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

ctx.fillStyle = parchment;
ctx.fillRect(0, 0, sheet.width, sheet.height);
ctx.fillStyle = dark;
ctx.fillRect(0, 0, sheet.width, 186);
label(
  "SUMMIT    /    TERRAIN STUDY      •      01–10",
  52,
  47,
  "bold 21px Helvetica",
  "#a1d8c7",
);
label("Choose a caldera", 50, 120, "bold 64px Helvetica", parchment);
label(
  "Each map spans 1.68 km. The court looks south, toward the bottom of the map.",
  52,
  159,
  "24px Helvetica",
  parchment,
);
label("●", 1425, 68, "30px Helvetica", "#ff7549");
label("Court window", 1460, 68, "24px Helvetica", parchment);
label("·····", 1421, 108, "bold 32px Helvetica", "#fff1b3");
label("Shortest water crossing", 1476, 108, "24px Helvetica", parchment);
label(
  "All views use the same 110° field of view.",
  1424,
  150,
  "22px Helvetica",
  parchment,
);
ctx.imageSmoothingQuality = "high";

const basins = createCanvas(2740, 1310);
const overview = basins.getContext("2d");
overview.fillStyle = parchment;
overview.fillRect(0, 0, basins.width, basins.height);
overview.fillStyle = dark;
overview.fillRect(0, 0, basins.width, 96);
overview.fillStyle = parchment;
overview.font = "bold 44px Helvetica";
overview.fillText("Summit    /    Caldera basins", 30, 64);
overview.font = "29px Helvetica";
overview.textAlign = "right";
overview.fillText(
  "North is up. Each view spans 4.36 km. The orange dot marks the court.",
  2708,
  60,
);
overview.textAlign = "left";
overview.imageSmoothingQuality = "high";

const results = [];
for (const [i, s] of scenarios.entries()) {
  const run = load(s.id);
  const zoom = plan(run, "forest", true),
    eye = sightline(run);
  const x = 48 + 988 * (i % 2),
    y = 213 + 435 * Math.floor(i / 2);
  ctx.fillStyle = "#d7d8ce";
  ctx.fillRect(x, y + 419, 951, 2);
  label(s.id, x, y + 43, "bold 37px Helvetica", "#08766d");
  label(s.name, x + 68, y + 43, "bold 37px Helvetica");
  ctx.drawImage(zoom, x, y + 65, 333, 333);
  ctx.drawImage(eye, x + 353, y + 65, 598, 153);
  const items = [
    ["MAIN ISLAND", run.main.width + " × " + run.main.depth + " m"],
    ["WATER GAP", run.span + " m"],
    ["COURT DROP", run.drop + " m"],
    ["SMALL ISLAND", run.satellite.width + " m wide"],
    ["RIM ABOVE LAKE", run.rim.join("–") + " m"],
    ["LAKE AREA", (run.area / 1e6).toFixed(2) + " km²"],
  ];
  for (const [j, [name, value]] of items.entries()) {
    const a = x + [355, 575, 784][j % 3],
      b = y + 257 + 82 * Math.floor(j / 3);
    label(name, a, b, "bold 17px Helvetica", "#507075");
    label(value, a, b + 34, "bold 25px Helvetica");
  }
  const encode = (image) =>
    "data:image/webp;base64," +
    image.toBuffer("image/webp", 90).toString("base64");
  const images = { zoom: encode(zoom), eye: encode(eye) };
  for (const stage of stages) {
    const map = plan(run, stage);
    if (stage === "forest") {
      const left = 28 + 542 * (i % 5),
        top = 153 + 590 * Math.floor(i / 5);
      overview.font = "bold 30px Helvetica";
      overview.fillStyle = ink;
      overview.fillText(s.id + "   " + s.name, left, top - 7);
      overview.drawImage(map, left, top + 6, 516, 516);
    }
    images[stage] = encode(map);
  }
  results.push({ id: s.id, name: s.name, items, images });
  console.log(s.id, s.name);
}
label(
  "Distances are estimates on a 6 m grid. The dotted line measures shore to shore. Bridge placement remains open.",
  48,
  2415,
  "23px Helvetica",
  "#436269",
);
writeFileSync(dir + "/choices.png", sheet.toBuffer("image/png"));
writeFileSync(dir + "/basins.png", basins.toBuffer("image/png"));
const page = readFileSync(new URL("./review.html", import.meta.url), "utf8");
writeFileSync(
  dir + "/compare.html",
  page.replace("/*GENERATED*/ []", () => JSON.stringify(results)),
);
