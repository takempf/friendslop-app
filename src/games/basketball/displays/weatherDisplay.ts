import { CanvasTexture, SRGBColorSpace, type Vector2 } from "three";
import {
  weatherModes,
  type Weather,
  type WeatherMode,
} from "@/world/environment/weather/Weather";

const width = 1050,
  height = 594,
  left = 72;
const white = "#f6f6f6",
  orange = "#ff8024";
const labels = {
  auto: "Auto",
  clear: "Clear",
  partly: "Partly cloudy",
  overcast: "Overcast",
  fog: "Lake fog",
  rain: "Rain",
  storm: "Storm",
  snow: "Snow",
};
const buttons = weatherModes.map((mode, i) => ({
  mode,
  x: left + (i % 4) * 230,
  y: 142 + Math.floor(i / 4) * 158,
  w: 216,
  h: 144,
}));

function at(p: Vector2) {
  const x = p.x * width,
    y = p.y * height;
  return buttons.find(
    (b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h,
  )?.mode;
}

function icon(c: CanvasRenderingContext2D, mode: WeatherMode) {
  const circle = (x: number, y: number, r: number) => {
    c.beginPath();
    c.arc(x, y, r, 0, 2 * Math.PI);
    c.fill();
  };
  const line = (x: number, y: number, u: number, v: number) => {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(u, v);
    c.stroke();
  };
  c.lineWidth = 5;
  c.lineCap = c.lineJoin = "round";
  if (mode === "auto") {
    c.strokeStyle = "#91dbc6";
    for (let i = 0; i < 2; i++) {
      c.beginPath();
      c.arc(0, 0, 27, Math.PI * 0.99, Math.PI * 1.9);
      c.lineTo(10, -9);
      c.moveTo(26, -8);
      c.lineTo(26, -25);
      c.stroke();
      c.rotate(Math.PI);
    }
    return;
  }
  if (mode === "clear" || mode === "partly") {
    c.save();
    if (mode === "partly") {
      c.translate(-14, -9);
      c.scale(0.8, 0.8);
    }
    c.strokeStyle = c.fillStyle = "#ffd178";
    circle(0, 0, 17);
    for (let i = 0; i < 8; i++) {
      line(25, 0, 32, 0);
      c.rotate(Math.PI / 4);
    }
    c.restore();
    if (mode === "clear") return;
  }
  if (mode === "fog") {
    c.strokeStyle = "#a0bfd5";
    for (let i = 0; i < 4; i++) {
      const y = i * 13 - 20;
      const gap = i % 2 ? 6 : -14;
      line(-32, y, gap, y);
      line(gap + 12, y, 32, y);
    }
    return;
  }
  if (mode === "snow") {
    c.strokeStyle = "#b1e6ff";
    c.lineWidth = 4;
    for (let i = 0; i < 6; i++) {
      line(0, 0, 0, -32);
      line(0, -18, 9, -25);
      line(0, -18, -9, -25);
      c.rotate(Math.PI / 3);
    }
    return;
  }
  const shower = mode === "storm" || mode === "rain";
  c.translate(mode === "partly" ? 7 : 0, shower ? -13 : 3);
  c.fillStyle = mode === "storm" ? "#9da9cb" : "#dbe8f5";
  circle(-19, 4, 13);
  circle(-2, -3, 19);
  circle(17, 2, 15);
  c.fillRect(-19, 1, 36, 16);
  if (mode === "rain") {
    c.strokeStyle = "#73c6ff";
    for (const x of [-14, 1, 16]) line(x, 26, x - 5, 37);
  }
  if (mode === "storm") {
    c.fillStyle = "#ffce68";
    c.beginPath();
    c.moveTo(1, 6);
    c.lineTo(-11, 28);
    c.lineTo(-1, 28);
    c.lineTo(-5, 46);
    c.lineTo(14, 20);
    c.lineTo(4, 20);
    c.lineTo(11, 6);
    c.fill();
  }
}

export function createWeatherDisplay(
  weather: Weather,
  choose: (mode: WeatherMode) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d")!;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  let lastMode: WeatherMode | undefined,
    lastHover: WeatherMode | undefined,
    lastCondition: WeatherMode | undefined,
    lastChanging = false;
  function update(_dt: number, pointer: Vector2 | null) {
    const { mode, condition, changing } = weather;
    const hover = pointer ? at(pointer) : undefined;
    if (
      lastMode === mode &&
      lastHover === hover &&
      lastCondition === condition &&
      lastChanging === changing
    )
      return;
    lastMode = mode;
    lastHover = hover;
    lastCondition = condition;
    lastChanging = changing;
    c.fillStyle = "#0e0f10";
    c.fillRect(0, 0, width, height);
    c.strokeStyle = white;
    c.lineWidth = 5;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(left + 1, 76);
    c.lineTo(left + 47, 76);
    c.arc(left + 47, 66, 10, Math.PI / 2, Math.PI, true);
    c.moveTo(left + 8, 63);
    c.lineTo(left + 19, 63);
    c.arc(left + 19, 55, 8, Math.PI / 2, Math.PI, true);
    c.moveTo(left + 13, 89);
    c.lineTo(left + 34, 89);
    c.arc(left + 34, 98, 9, -Math.PI / 2, Math.PI);
    c.stroke();
    c.fillStyle = white;
    c.textAlign = "left";
    c.font = '600 46px "Geist Variable", sans-serif';
    c.fillText("Weather", left + 86, 94);
    c.textAlign = "right";
    c.fillText(labels[condition], width - left, 94);
    c.textAlign = "center";
    for (const b of buttons) {
      const selected = mode === b.mode,
        over = hover === b.mode;
      c.beginPath();
      c.roundRect(b.x, b.y, b.w, b.h, 18);
      c.fillStyle = selected ? "#39261b" : over ? "#323b44" : "#1d2126";
      c.fill();
      if (selected || over) {
        c.lineWidth = selected ? 5 : 3;
        c.strokeStyle = over ? white : orange;
        c.stroke();
      }
      c.save();
      c.translate(b.x + b.w / 2, b.y + 50);
      icon(c, b.mode);
      c.restore();
      c.fillStyle = selected ? orange : white;
      c.font = '600 29px "Geist Variable", sans-serif';
      c.fillText(labels[b.mode], b.x + b.w / 2, b.y + 120, b.w - 16);
    }
    c.fillStyle = "#525356";
    c.fillRect(left, 476, width - left * 2, 2);
    c.font = '500 30px "Geist Variable", sans-serif';
    c.fillStyle = "#d3d4d5";
    c.textAlign = "left";
    c.fillText(
      changing
        ? "Changing weather"
        : mode === "auto"
          ? "Automatic cycle"
          : "Manual override",
      left,
      542,
    );
    c.textAlign = "right";
    c.fillText("Shared with room", width - left, 542);
    map.needsUpdate = true;
  }
  return {
    map,
    buttonAt: () => null,
    press(point: Vector2) {
      const mode = at(point);
      if (mode) choose(mode);
    },
    update,
    dispose: () => map.dispose(),
  };
}
