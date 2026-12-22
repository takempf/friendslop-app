import { gameConfig } from "@/config";
import {
  CanvasTexture,
  DataTexture,
  EquirectangularReflectionMapping,
  LinearFilter,
  SRGBColorSpace,
  Vector3,
  type Texture,
  type Color,
} from "three";
import { rooms, type Room, type Finish } from "@/world/summit/layout";
import { signal } from "./markings";

// A local reflection map gives the metal bright ceiling panels, a dark
// horizon and a soft floor bounce even when dynamic shadows are disabled.
export function metalEnvironment() {
  const w = 256,
    h = w / 2;
  const pixels = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const elevation = (y + 0.5) / h;
      const panel = elevation > 0.64 && elevation < 0.91 && x % 32 < 26;
      const band = elevation > 0.47 && elevation < 0.52;
      const light = panel
        ? 255
        : band
          ? 8
          : elevation < 0.47
            ? 28 + 74 * elevation
            : 50 + 65 * (1 + Math.cos((x * Math.PI) / 32));
      pixels.set(
        [light * 0.92, light, Math.min(255, light * 1.08), 255],
        4 * (x + w * y),
      );
    }
  const map = new DataTexture(pixels, w, h);
  map.mapping = EquirectangularReflectionMapping;
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

const tint: Partial<Record<Finish, string>> = {
  steel: "#363e44",
  rubber: "#303439",
  aluminum: "#a4b1bf",
  enamel: "#d7e0ec",
  stone: "#b4bfcd",
  concrete: "#858582",
  obsidian: "#30333b",
  // Low alpha tags panes opening onto the sky for the glass shader.
  glass: "rgba(174,220,255,0.25)",
  warm: "#fff8dc",
  cool: "#f2fcff",
  ...signal,
};

// Rasterize five orthographic views of the room into a small static atlas.
// This intentionally omits moving equipment, avatars and fine trim.
function reflectionAtlas(room: Room, height: number) {
  const {
    center: [cx, , cz],
    size: [w, , d],
  } = room.floor;
  const n = 256;
  const canvas = document.createElement("canvas");
  canvas.width = 3 * n;
  canvas.height = 2 * n;
  const ctx = canvas.getContext("2d")!;
  for (let face = 0; face < 5; face++) {
    const ceiling = face === 4,
      side = face < 2;
    const sign = face % 2 === 0 ? -1 : 1;
    ctx.save();
    ctx.translate((face % 3) * n, Math.floor(face / 3) * n);
    ctx.beginPath();
    ctx.rect(0, 0, n, n);
    ctx.clip();
    ctx.fillStyle = room.zone === "range" ? "#263957" : "#627b9a";
    ctx.fillRect(0, 0, n, n);
    // Both sides of a partition can belong to different room batches.
    for (const layer of rooms)
      for (const part of layer.pieces) {
        if (!("center" in part) || !tint[part.finish]) continue;
        const {
          center: [x, y, z],
          size: [sx, sy, sz],
        } = part;
        if (y <= 0) continue;
        if (ceiling) {
          if (y < height - 1 || y > height + 0.4 || Math.min(sx, sz) < 0.09)
            continue;
          ctx.fillStyle = tint[part.finish]!;
          ctx.fillRect(
            n * ((x - cx - sx / 2) / w + 0.5),
            n * ((z - cz - sz / 2) / d + 0.5),
            (n * sx) / w,
            (n * sz) / d,
          );
        } else {
          const distance = side
            ? (x - cx) * sign - w / 2
            : (z - cz) * sign - d / 2;
          if (Math.abs(distance) > 0.47 || (side ? sx : sz) > 1) continue;
          const u = side ? z - cz : x - cx,
            span = side ? sz : sx,
            extent = side ? d : w;
          const left = n * ((u - span / 2) / extent + 0.5);
          const bottom = (n * (y - sy / 2)) / height;
          const width = (n * span) / extent;
          const rise = (n * sy) / height;
          if (part.finish === "glass") ctx.clearRect(left, bottom, width, rise);
          ctx.fillStyle = tint[part.finish]!;
          ctx.fillRect(left, bottom, width, rise);
          if ("flutes" in part) {
            // Shadowed grooves survive the softer mip levels at oblique angles.
            const pitch = width / part.flutes;
            ctx.fillStyle = "#242a31";
            for (let i = 0; i < part.flutes; i++)
              ctx.fillRect(left + i * pitch, bottom, pitch * 0.45, rise);
          }
        }
      }
    ctx.restore();
  }
  const atlas = new CanvasTexture(canvas);
  atlas.flipY = false;
  atlas.colorSpace = SRGBColorSpace;
  return atlas;
}

export function roomProbe(room: Room, floor: Texture, tint: Color) {
  const {
    center: [x, , z],
    size: [w, , d],
  } = room.floor;
  const h = room.ceiling;
  const uniforms = {
    roomTint: { value: tint },
    roomCenter: { value: new Vector3(x, h / 2, z) },
    roomExtent: { value: new Vector3(w / 2, h / 2, d / 2) },
    roomAtlas: { value: reflectionAtlas(room, h) },
  };
  return { zone: room.zone, floor, uniforms };
}
export type RoomProbe = ReturnType<typeof roomProbe>;

// Box projection keeps reflections anchored to the wall or ceiling as the
// eye moves. The last tile represents the floor, sampled separately on glass.
export const reflectionQuality = {
  get value() {
    return { off: 0, low: 1, medium: 2, high: 3 }[gameConfig.reflections];
  },
};
export const roomProjection = /* glsl */ `
  uniform float reflectionQuality;
  uniform vec3 roomCenter;
  uniform vec3 roomExtent;
  uniform sampler2D roomAtlas;
  uniform vec3 roomTint;

  // The atlas is static. Tint its lit surfaces at sample time, preserving
  // the sky behind glazing and a little residual light on the walls.
  vec4 roomSample(vec2 uv, float level) {
    vec4 tile = textureLod(roomAtlas, uv, level);
    float lit = mix(.72, 1., smoothstep(.35, .85, tile.g));
    tile.rgb *= mix(vec3(1.), roomTint, lit * smoothstep(.25, 1., tile.a));
    return tile;
  }

  vec3 roomHit(vec3 point, vec3 direction, float border) {
    vec3 local = clamp(point-roomCenter,-roomExtent,roomExtent);
    vec3 travel = (roomExtent-local*sign(direction)) / max(abs(direction),vec3(1e-5));
    float t = min(travel.x,min(travel.y,travel.z));
    vec3 hit = (local+t*direction)/roomExtent;
    vec2 tile, coords;
    if (t == travel.y) {
      tile = vec2(direction.y > 0. ? 1. : 2.,1.);
      coords = hit.xz;
    } else if (t == travel.x) {
      tile = vec2(step(0.,direction.x),0.);
      coords = hit.zy;
    } else {
      tile = direction.z < 0. ? vec2(2.,0.) : vec2(0.,1.);
      coords = hit.xy;
    }
    vec2 uv = clamp(0.5+0.5*coords,border,1.-border);
    return vec3((tile+uv)/vec2(3.,2.),t);
  }
`;
