import { CanvasTexture, MathUtils, SRGBColorSpace, type Vector2 } from "three";
import type { DayClock } from "@/world/environment/sky/DayClock";
import { randomStream } from "@/world/summit/architecture/geometry";

const width = 1050,
  height = 594;
const left = 72,
  span = width - 2 * left;
const top = 152,
  track = 350;
const white = "#f6f6f6",
  orange = "#ff8024";

function format(minutes: number) {
  const pair = (v: number) => String(v).padStart(2, "0");
  return pair(Math.floor(minutes / 60)) + ":" + pair(minutes % 60);
}

function overTrack(p: Vector2) {
  const x = p.x * width,
    y = p.y * height;
  return (
    x >= left - 30 && x <= width - left + 30 && y >= top && y <= track + 78
  );
}

function selection(p: Vector2) {
  const fraction = MathUtils.clamp((p.x * width - left) / span, 0, 1);
  return Math.round((fraction * 1440) / 5) * 5;
}

// Paint the panorama once. The thumb, readout and hover state change independently.
function panorama() {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0e0f10";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = white;
  ctx.font = '600 46px "Geist Variable", sans-serif';
  ctx.fillText("Time of day", left + 86, 94);
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.strokeStyle = white;
  ctx.beginPath();
  ctx.arc(left + 28, 77, 27, 0, 2 * Math.PI);
  ctx.moveTo(left + 28, 61);
  ctx.lineTo(left + 28, 77);
  ctx.lineTo(left + 40, 85);
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(left, top, span, track - top, [20, 20, 0, 0]);
  ctx.clip();
  const sky = ctx.createLinearGradient(left, 0, left + span, 0);
  for (const [pos, color] of [
    [0, "#101832"],
    [0.16, "#45497c"],
    [0.245, "#f49769"],
    [0.29, "#ffda96"],
    [0.4, "#72bef1"],
    [0.5, "#3893df"],
    [0.62, "#88c9ee"],
    [0.73, "#ffc180"],
    [0.77, "#ef725b"],
    [0.85, "#52447a"],
    [1, "#101832"],
  ] as const)
    sky.addColorStop(pos, color);
  ctx.fillStyle = sky;
  ctx.fillRect(left, top, span, track - top);
  ctx.fillStyle = white;
  const random = randomStream(42);
  for (let i = 0; i < 44; i++) {
    const x = 8 + random() * 154;
    const y = top + 12 + random() * 102;
    const size = random() < 0.2 ? 4 : 2;
    ctx.fillRect(i % 2 ? left + x : width - left - x, y, size, size);
  }
  ctx.beginPath();
  ctx.arc(width / 2, top + 66, 26, 0, Math.PI * 2);
  ctx.fill();
  // Two ridgelines recall the view through the adjacent glass.
  for (let layer = 0; layer < 2; layer++) {
    ctx.fillStyle = layer ? "#111a2b" : "rgba(37,42,77,.5)";
    ctx.beginPath();
    ctx.moveTo(left, track);
    for (let i = 0; i <= 84; i++) {
      const x = i + layer * 19;
      const ridge =
        17 * Math.sin(x * 0.19) + 8 * Math.sin(x * 0.65) + 4 * Math.cos(x * 2);
      ctx.lineTo(left + (span * i) / 84, track - 63 + 32 * layer + ridge);
    }
    ctx.lineTo(left + span, track);
    ctx.fill();
  }
  ctx.restore();

  ctx.font = '500 28px "Geist Mono Variable", monospace';
  ctx.textAlign = "center";
  for (let hour = 0; hour <= 24; hour++) {
    const x = left + (span * hour) / 24;
    const major = hour % 6 === 0;
    ctx.fillStyle = major ? white : "#727680";
    ctx.fillRect(x - 1, track + 14, 3, major ? 18 : 8);
    if (major) ctx.fillText(format(hour * 60), x, track + 72);
  }
  ctx.fillStyle = "#525356";
  ctx.fillRect(left, 466, span, 2);
  return canvas;
}

export function createTimeDisplay(
  clock: DayClock,
  held: (button: "fire" | "chargeThrow") => boolean,
  choose: (minutes: number) => void,
) {
  const background = panorama();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  let drag: "fire" | "chargeThrow" | null = null;
  let selected = 0;
  let lastTime = -1,
    lastSelection = -1,
    lastState = "",
    lastHover = false;

  function update(_dt: number, pointer: Vector2 | null) {
    if (drag) {
      if (!pointer) drag = null;
      else {
        selected = selection(pointer);
        if (!held(drag)) {
          drag = null;
          choose(selected);
        }
      }
    }
    const hover = !!pointer && overTrack(pointer);
    const now = Math.floor(clock.minutes);
    const target = drag ? selected : clock.target;
    const minutes = target === null ? now : Math.round(target);
    const state = drag
      ? "Release to set time"
      : target !== null
        ? "Changing time"
        : "Drag to set time";
    if (
      lastTime === now &&
      lastSelection === minutes &&
      lastState === state &&
      lastHover === hover
    )
      return;
    lastTime = now;
    lastSelection = minutes;
    lastState = state;
    lastHover = hover;

    ctx.drawImage(background, 0, 0);
    ctx.textAlign = "right";
    ctx.fillStyle = white;
    ctx.font = '600 68px "Geist Mono Variable", monospace';
    ctx.fillText(format(minutes), width - left, 101);
    const x = left + (span * minutes) / 1440;
    ctx.fillRect(left, track - 4, span, 8);
    ctx.fillStyle = orange;
    ctx.fillRect(left, track - 4, x - left, 8);
    ctx.fillStyle = white;
    ctx.fillRect(x - 2, top, 4, track - top);
    const radius = hover || drag ? 28 : 22;
    ctx.beginPath();
    ctx.arc(x, track, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = orange;
    ctx.beginPath();
    ctx.arc(x, track, radius - 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '500 30px "Geist Variable", sans-serif';
    ctx.fillStyle = "#d3d4d5";
    ctx.textAlign = "left";
    ctx.fillText(state, left, 542);
    ctx.textAlign = "right";
    ctx.fillText(
      target !== null ? "Current time  " + format(now) : "24-hour clock",
      width - left,
      542,
    );
    map.needsUpdate = true;
  }
  return {
    map,
    buttonAt: () => null,
    press(point: Vector2, action: "fire" | "chargeThrow") {
      if (!overTrack(point)) return;
      if (held(action)) drag = action;
      else choose(selection(point));
    },
    update,
    dispose: () => map.dispose(),
  };
}
