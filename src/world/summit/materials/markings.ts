import { CanvasTexture, SRGBColorSpace } from "three";
import { BULLSEYE_RADIUS_RATIO } from "@/constants/range";
import { gameFont } from "@/utils/gameFont";
import { gates } from "@/world/summit/fixtures/fixtures";

export const signal = { orange: "#ff4b16", blue: "#104fef", green: "#008568" };
type Gate = (typeof gates)[keyof typeof gates];

function sheet(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return { map, ctx: canvas.getContext("2d")! };
}

// One row per distance, shared by the signs on the two side walls.
export function distanceInk(metres: readonly number[]) {
  const widths = metres.map((d) => String(d).length * 112 + 96);
  const width = Math.max(...widths);
  const height = 192;
  const { map, ctx } = sheet(width, height * metres.length);
  map.anisotropy = 1;
  ctx.fillStyle = "#172534";
  ctx.fillRect(0, 0, width, height * metres.length);
  for (const [row, distance] of metres.entries()) {
    ctx.fillStyle = "#fffdf3";
    ctx.font = gameFont(184, 700);
    ctx.textAlign = "center";
    for (const [i, digit] of [...String(distance)].entries())
      ctx.fillText(digit, 71 + i * 112, 153, 98);
    ctx.fillStyle = "#ffc65e";
    ctx.font = gameFont(76, 800);
    ctx.textAlign = "left";
    ctx.fillText("m", widths[row] - 84, 153);
    ctx.fillRect(12, 169, widths[row] - 24, 9);
    ctx.translate(0, height);
  }
  return { map, widths, width, height };
}

// Both baselines use the same lettering, rotated end for end on the floor.
export function courtLettering() {
  const { map, ctx } = sheet(2048, 320);
  const text = "FRIENDSLOP";
  ctx.font = gameFont(340, 900);
  ctx.letterSpacing = "20px";
  ctx.textAlign = "center";
  const { actualBoundingBoxAscent: top, actualBoundingBoxDescent: bottom } =
    ctx.measureText(text);
  ctx.translate(1030, 154);
  ctx.transform(1, 0, -0.1, 1, 0, 0);
  ctx.scale(1, 252 / (top + bottom));
  const baseline = (top - bottom) / 2;
  // Center the gap between the N and D on the stanchion.
  for (const [i, half] of [text.slice(0, 5), text.slice(5)].entries()) {
    ctx.save();
    ctx.translate(i ? 490 : -490, 0);
    ctx.scale(970 / ctx.measureText(half).width, 1);
    ctx.fillStyle = "#ff8024";
    ctx.fillText(half, 8, baseline + 14);
    ctx.lineWidth = 10;
    ctx.strokeStyle = "#091e41";
    ctx.strokeText(half, 0, baseline);
    ctx.fillStyle = "#fffaf1";
    ctx.fillText(half, 0, baseline);
    ctx.restore();
  }
  return map;
}

// Ceramic UVs use the left half for the face, the right for the reverse.
export function targetInk() {
  const { map, ctx } = sheet(1024, 512);
  ctx.fillStyle = "#fffaf1";
  ctx.fillRect(0, 0, 1024, 512);
  const dark = "#17212d";
  ctx.translate(256, 256);
  ctx.scale(256, 256);
  // Kiln-fired clay on the unglazed back, with a pressed foot ring.
  ctx.fillStyle = "#d6b99c";
  ctx.fillRect(1, -1, 2, 2);
  ctx.save();
  ctx.translate(2, 0);
  ctx.lineWidth = 0.016;
  for (const [r, color] of [
    [0.883, "#f2d9be"],
    [0.9, "#b69881"],
  ] as const) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.fillStyle = "#bc3913";
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-0.068, -0.62, 0.136, 1.24);
  ctx.fillRect(-0.62, -0.068, 1.24, 0.136);
  ctx.restore();
  for (const [radius, color] of [
    [1, dark],
    [0.97, "#fffaf1"],
    [0.8, "#18529d"],
    [0.5, dark],
    [0.485, "#fffaf1"],
    [BULLSEYE_RADIUS_RATIO + 0.015, dark],
    [BULLSEYE_RADIUS_RATIO, "#e5352f"],
  ] as const) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.fillStyle = dark;
  for (let i = 0; i < 32; i++) {
    ctx.fillRect(-0.008, -0.945, 0.016, i % 4 === 0 ? 0.1 : 0.045);
    ctx.rotate(Math.PI / 16);
  }
  return map;
}

// Split diamonds distinguish breakable targets from scoring rings.
export function plateInk() {
  const { map, ctx } = sheet(512, 256);
  ctx.fillStyle = "#f9fbff";
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = "#243345";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(128, 128, 118, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.strokeStyle = signal.orange;
  ctx.lineWidth = 32;
  ctx.strokeRect(-56, -56, 112, 112);
  ctx.fillStyle = "#233143";
  ctx.fillRect(-16, -16, 32, 32);
  ctx.fillStyle = "#f9fbff";
  ctx.fillRect(17, -76, 9, 152);
  return map;
}

// Stencilled icons are used both above the openings and underfoot.
function symbol(
  ctx: CanvasRenderingContext2D,
  gate: Gate,
  x: number,
  y: number,
  r: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  ctx.lineWidth = 0.115;
  ctx.beginPath();
  ctx.arc(0, 0, 0.93, 0, 2 * Math.PI);
  ctx.stroke();
  if (gate === gates.lab) {
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(0, -0.92);
    ctx.lineTo(-0.41, 0.14);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-0.41, 0.14, 0.27, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -0.92, 1.13, 1.11, 1.54);
    ctx.stroke();
  } else if (gate === gates.court) {
    ctx.rotate(-0.46);
    ctx.beginPath();
    ctx.moveTo(-0.93, 0);
    ctx.lineTo(0.93, 0);
    ctx.moveTo(0, -0.93);
    ctx.lineTo(0, 0.93);
    for (const s of [-1, 1]) {
      ctx.moveTo(0.56 * s, -0.74);
      ctx.bezierCurveTo(0.24 * s, -0.42, 0.24 * s, 0.42, 0.56 * s, 0.74);
    }
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, 0.47, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 0.16, 0, 2 * Math.PI);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.fillRect(-0.06, 0.58, 0.12, 0.52);
    }
  }
  ctx.restore();
}

export function directionsInk(returning = false) {
  const { map, ctx } = sheet(1536, 144);
  ctx.font = gameFont(50, 800);
  ctx.textBaseline = "middle";
  const order = [gates.court, gates.lab, gates.range];
  if (returning) order.reverse();
  for (const [i, gate] of order.entries()) {
    ctx.save();
    ctx.translate(i * 512, 72);
    ctx.fillStyle = "#fafbff";
    if (i) ctx.fillRect(0, -46, 2, 92);
    ctx.fillText(
      returning && gate === gates.lab ? "GALLERY" : gate.label,
      124,
      4,
      340,
    );
    ctx.translate(68, 0);
    ctx.rotate((i * Math.PI) / 2);
    ctx.lineWidth = 12;
    ctx.strokeStyle = signal[gate.accent];
    ctx.beginPath();
    ctx.moveTo(0, -33);
    ctx.lineTo(-33, 0);
    ctx.lineTo(0, 33);
    ctx.moveTo(-32, 0);
    ctx.lineTo(42, 0);
    ctx.stroke();
    ctx.restore();
  }
  return map;
}

export function gateInk(gate: Gate, returning: boolean, height: number) {
  const w = 1024,
    h = Math.round((w * height) / gate.width);
  const { map, ctx } = sheet(w, h);
  ctx.fillStyle = ctx.strokeStyle = "#ffffff";
  ctx.textBaseline = "middle";
  if (returning) {
    ctx.font = gameFont(h * 0.63, 800);
    ctx.fillText("ATRIUM", w * 0.08, h * 0.54, w * 0.65);
    ctx.lineWidth = h * 0.09;
    ctx.beginPath();
    ctx.moveTo(w * 0.88, h * 0.86);
    ctx.lineTo(w * 0.88, h * 0.18);
    ctx.moveTo(w * 0.88 - h * 0.31, h * 0.49);
    ctx.lineTo(w * 0.88, h * 0.18);
    ctx.lineTo(w * 0.88 + h * 0.31, h * 0.49);
    ctx.stroke();
  } else {
    ctx.fillStyle = signal[gate.accent];
    ctx.font = gameFont(h * 0.72, 800);
    ctx.textAlign = "center";
    ctx.fillText(gate.number, 176, h * 0.54, 265);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(352, h * 0.15, 3, h * 0.7);
    ctx.font = gameFont(76, 800);
    ctx.fillText(gate.label, 601, h * 0.54, 416);
    symbol(ctx, gate, 916, h / 2, 65);
  }
  return map;
}
