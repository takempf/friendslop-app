import { CanvasTexture, SRGBColorSpace } from "three";
import { gates } from "./fixtures";

export const signal = { orange: "#ff4b16", blue: "#104fef" };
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

// Split diamonds distinguish breakable targets from scoring rings.
export function plateInk() {
  const { map, ctx } = sheet(256, 256);
  ctx.fillStyle = "#f9fbff";
  ctx.fillRect(0, 0, 256, 256);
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
  if (gate === gates.court) {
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

export function directionsInk() {
  const { map, ctx } = sheet(1024, 128);
  ctx.font = "900 64px Arial, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fbfdff";
  ctx.fillRect(511, 24, 2, 80);
  for (const gate of Object.values(gates)) {
    const left = gate === gates.court;
    ctx.save();
    ctx.fillText(gate.label, left ? 154 : 608, 68, 265);
    ctx.translate(left ? 0 : 1024, 64);
    ctx.scale(left ? 1 : -1, 1);
    ctx.strokeStyle = ctx.fillStyle = signal[gate.accent];
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(72, -31);
    ctx.lineTo(41, 0);
    ctx.lineTo(72, 31);
    ctx.moveTo(42, 0);
    ctx.lineTo(112, 0);
    ctx.stroke();
    symbol(ctx, gate, 452, 0, 33);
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
    ctx.font = `900 ${h * 0.78}px Arial, sans-serif`;
    ctx.fillText("ATRIUM", w * 0.04, h * 0.55, w * 0.65);
    ctx.lineWidth = h * 0.09;
    ctx.beginPath();
    ctx.moveTo(w * 0.88, h * 0.86);
    ctx.lineTo(w * 0.88, h * 0.18);
    ctx.moveTo(w * 0.88 - h * 0.31, h * 0.49);
    ctx.lineTo(w * 0.88, h * 0.18);
    ctx.lineTo(w * 0.88 + h * 0.31, h * 0.49);
    ctx.stroke();
  } else {
    ctx.font = `900 ${h * 1.05}px Arial, sans-serif`;
    ctx.fillText(gate.number, 16, h * 0.56, 306);
    ctx.fillRect(352, h * 0.15, 4, h * 0.7);
    ctx.font = "900 110px Arial, sans-serif";
    ctx.fillText(gate.label, 393, h * 0.55, 416);
    symbol(ctx, gate, 916, h / 2, 73);
  }
  return map;
}
