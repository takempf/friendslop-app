import { BufferGeometry, Float32BufferAttribute, type Texture } from "three";
import { COURT, SCORE_TICKER } from "@/constants/basketball";
import { courtHeight } from "@/world/summit/fixtures/court";
import { ledMaterial } from "@/gameplay/interactions/ledDisplay";

export const ROW_HEIGHT = 32;
const rows = 13;
const pitch = SCORE_TICKER.height / rows;
const length = COURT.halfLength - SCORE_TICKER.depth;
const width = COURT.halfWidth - SCORE_TICKER.depth;
const longSide = Math.round((2 * length) / pitch);
const shortSide = Math.round((2 * width) / pitch);
const columns = 2 * (longSide + shortSide);
const perimeter = 4 * (length + width);
const speed = 0.35; // m/s

// One inward-facing strip. UVs count physical LEDs, continuing left-to-right
// through each corner. Rounding per wall keeps whole lenses at the folds.
function marqueeGeometry() {
  const top = courtHeight - SCORE_TICKER.border;
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  function corner(x: number, z: number, column: number) {
    const i = positions.length / 3;
    for (const y of [top - SCORE_TICKER.height, top])
      positions.push(COURT.x + x, y, COURT.z + z);
    uv.push(column, 0, column, rows);
    if (i > 0) indices.push(i - 2, i, i - 1, i, i + 1, i - 1);
  }
  corner(-length, -width, 0);
  corner(length, -width, longSide);
  corner(length, width, longSide + shortSide);
  corner(-length, width, columns - shortSide);
  corner(-length, -width, columns);
  return new BufferGeometry()
    .setAttribute("position", new Float32BufferAttribute(positions, 3))
    .setAttribute("uv", new Float32BufferAttribute(uv, 2))
    .setIndex(indices);
}

// Fit whole repeats around the room. On a busy game day the feed can
// exceed one lap, so let new scores enter at the first corner at full size.
function lapPixels(feedWidth: number) {
  const natural = (columns * ROW_HEIGHT) / rows;
  return feedWidth > natural * 1.2
    ? natural
    : Math.round(natural / feedWidth) * feedWidth;
}

export function createMarquee(atlas: Texture, feedWidth: number) {
  const uScrollX = { value: 0 };
  const uTotalWidth = { value: feedWidth };
  const uLap = { value: lapPixels(feedWidth) };
  function updateFeed(width: number) {
    uTotalWidth.value = width;
    uLap.value = lapPixels(width);
    atlas.needsUpdate = true;
  }
  function advance(delta: number) {
    const pixels = (delta * speed * uLap.value) / perimeter;
    uScrollX.value = (uScrollX.value + pixels) % uTotalWidth.value;
  }
  const material = ledMaterial(
    "Court score marquee",
    atlas,
    /* glsl */ `
      uniform float uScrollX;
      uniform float uTotalWidth;
      uniform float uLap;
      vec3 readDisplay(vec2 sampleAt, float pixel) {
        float x = mod(uScrollX + sampleAt.x * uLap / ${columns}.0, uTotalWidth);
        vec2 size = vec2(textureSize(uAtlas, 0));
        float row = floor(x / size.x);
        float y = (row + 1. - sampleAt.y / ${rows}.0) * ${ROW_HEIGHT}.0;
        vec2 uv = vec2(fract(x / size.x), 1. - y / size.y);
        float mip = clamp(log2(max(.6, pixel) * ${ROW_HEIGHT / rows}), 0., 2.);
        vec3 text = textureLod(uAtlas, uv, mip).rgb;
        // Separate incoming and outgoing scores at the feed joint on long slates.
        if (uTotalWidth > uLap)
          text *= smoothstep(0., 4., min(sampleAt.x, ${columns}.0 - sampleAt.x));
        return text;
      }
    `,
    { uScrollX, uTotalWidth, uLap },
  );
  return { geometry: marqueeGeometry(), material, updateFeed, advance };
}
