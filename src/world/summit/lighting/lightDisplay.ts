import { CanvasTexture, MathUtils, SRGBColorSpace, type Vector2 } from "three";
import { lightColor, type LightSettings, type RoomLight } from "./roomLights";

const width = 600,
  height = 800;
const pad = 48,
  span = width - pad * 2;
const top = 394,
  bottom = 556;
const white = "#f5f6f8",
  muted = "#aaafb9",
  orange = "#ff822e";
type Action = "fire" | "chargeThrow";

function target(p: Vector2) {
  const x = p.x * width,
    y = p.y * height;
  if (x < 20 || x >= width - 20) return null;
  if (x > 390 && y > 24 && y < 166) return "power";
  if (y >= 188 && y <= 288) return x < width / 2 ? "white" : "color";
  if (y >= top - 24 && y <= bottom + 24) return "picker";
  if (y >= 657 && y <= 774) return Math.floor((x - 20) / 112);
  return null;
}

function preset(s: LightSettings, index: number) {
  return s.mode === "white"
    ? { ...s, warmth: index / 4 }
    : { ...s, hue: [0, 0.105, 0.42, 0.6, 0.765][index], saturation: 0.85 };
}

function pick(s: LightSettings, point: Vector2): LightSettings {
  const fraction = MathUtils.clamp((point.x * width - pad) / span, 0, 1);
  if (s.mode === "white") return { ...s, warmth: fraction };
  return {
    ...s,
    hue: fraction,
    saturation: MathUtils.clamp(
      (bottom - point.y * height) / (bottom - top),
      0,
      1,
    ),
  };
}

function paint(
  ctx: CanvasRenderingContext2D,
  label: string,
  s: LightSettings,
  hover: ReturnType<typeof target>,
) {
  const { on, mode, warmth, hue, saturation } = s;
  const tint = lightColor(s).getStyle();
  const isWhite = mode === "white";
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill: string | CanvasGradient,
  ) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function dot(x: number, y: number, r: number, fill: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    fill = white,
    align: CanvasTextAlign = "left",
  ) {
    ctx.font = "600 " + size + 'px "Geist Variable", sans-serif';
    ctx.textAlign = align;
    ctx.fillStyle = fill;
    ctx.fillText(value, x, y);
  }
  ctx.fillStyle = "#0e0f11";
  ctx.fillRect(0, 0, width, height);
  text("LIGHTING", pad, 65, 24, muted);
  text(label, pad, 129, 51);
  // The power glyph and slider remain legible when the room is dark.
  const powerColor = on ? orange : "#494f58";
  box(
    418,
    57,
    134,
    78,
    39,
    hover === "power" ? (on ? "#ffa465" : "#707680") : powerColor,
  );
  const knob = on ? 513 : 457;
  dot(knob, 96, 31, white);
  ctx.strokeStyle = "#15171a";
  ctx.lineCap = "round";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(knob, 97, 14, -0.9, Math.PI + 0.9);
  ctx.moveTo(knob, 79);
  ctx.lineTo(knob, 95);
  ctx.stroke();

  box(pad, 189, span, 96, 25, "#22252b");
  for (const [index, name] of (["white", "color"] as const).entries()) {
    const x = pad + (index * span) / 2;
    if (mode === name || hover === name)
      box(x + 6, 195, span / 2 - 12, 84, 20, mode === name ? white : "#373b42");
    text(
      index ? "Color" : "White",
      x + span / 4,
      249,
      35,
      mode === name ? "#16181d" : white,
      "center",
    );
  }
  const description = isWhite
    ? warmth < 0.44
      ? "Cool white"
      : warmth > 0.56
        ? "Warm white"
        : "Neutral white"
    : "Saturation " + Math.round(saturation * 100) + "%";
  dot(pad + 15, 339, 15, tint);
  text(description, pad + 48, 350, 32);
  text(on ? "On" : "Off", width - pad, 350, 30, on ? orange : muted, "right");

  const gradient = ctx.createLinearGradient(pad, 0, width - pad, 0);
  const stops = isWhite ? 2 : 6;
  for (let i = 0; i <= stops; i++) {
    const t = i / stops;
    gradient.addColorStop(
      t,
      lightColor({ ...s, warmth: t, hue: t, saturation: 1 }).getStyle(),
    );
  }
  box(pad, top, span, bottom - top, 22, gradient);
  if (!isWhite) {
    const fade = ctx.createLinearGradient(0, top, 0, bottom);
    fade.addColorStop(0, "rgba(255,255,255,0)");
    fade.addColorStop(1, "#fff");
    box(pad, top, span, bottom - top, 22, fade);
  }
  const x = pad + span * (isWhite ? warmth : hue);
  const y = bottom - (bottom - top) * (isWhite ? 0.5 : saturation);
  const r = hover === "picker" ? 30 : 26;
  dot(x, y, r + 3, "#141619");
  dot(x, y, r, "#fff");
  dot(x, y, r - 7, tint);
  text(isWhite ? "Cool" : "Hue", pad, 611, 28, muted);
  text(
    isWhite ? "Warm" : Math.round(hue * 360) + "°",
    width - pad,
    611,
    28,
    muted,
    "right",
  );
  box(pad, 649, span, 2, 1, "#383b40");
  for (let i = 0; i < 5; i++) {
    const x = 76 + i * 112;
    const color = lightColor(preset(s, i)).getStyle();
    if (hover === i || color === tint) {
      dot(x, 715, 43, hover === i ? white : orange);
      dot(x, 715, 39, "#0e0f11");
    }
    dot(x, 715, 33, color);
  }
}

export function createLightDisplay(
  label: string,
  light: RoomLight,
  held: (action: Action) => boolean,
  publish: (settings: LightSettings) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  let previous: LightSettings | undefined;
  let hover: ReturnType<typeof target> = null;
  let drag: Action | null = null;

  // Preview locally, then send one durable change on release, including
  // when the cursor leaves the display before the button comes up.
  function commit(next: LightSettings) {
    light.set(next);
    publish(next);
  }
  return {
    map,
    buttonAt: () => null,
    press(point: Vector2, action: Action) {
      const hit = target(point);
      const s = light.settings;
      if (hit === "power") commit({ ...s, on: !s.on });
      else if (hit === "white" || hit === "color") commit({ ...s, mode: hit });
      else if (typeof hit === "number") commit(preset(s, hit));
      else if (hit === "picker") {
        const next = pick(s, point);
        if (held(action)) {
          drag = action;
          light.set(next);
        } else commit(next);
      }
    },
    update(_dt: number, pointer: Vector2 | null) {
      if (drag) {
        if (!pointer || !held(drag)) {
          drag = null;
          publish(light.settings);
        } else {
          const s = light.settings,
            next = pick(s, pointer);
          if (
            next.warmth !== s.warmth ||
            next.hue !== s.hue ||
            next.saturation !== s.saturation
          )
            light.set(next);
        }
      }
      const over = pointer && target(pointer);
      if (previous === light.settings && hover === over) return;
      previous = light.settings;
      hover = over;
      paint(ctx, label, previous, hover);
      map.needsUpdate = true;
    },
    dispose: () => map.dispose(),
  };
}
