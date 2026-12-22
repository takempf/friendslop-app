import {
  BufferGeometry,
  Color,
  DataTexture,
  RepeatWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  BufferAttribute,
  RGFormat,
  MathUtils,
  type Camera,
} from "three";
import { Weather } from "../weather/Weather";
import baked from "./broken-crescent.bin?url&inline";
import { terrainGrid, rimStart, depthSize } from "./grid";
export { WATER_Y } from "./grid";
import { randomStream } from "@/world/summit/architecture/geometry";
import { plantPines, type Pine } from "./pines";
import { terrainTiles } from "./terrainTiles";
import type { FacilityView } from "@/world/summit/architecture/visibility";

const { lerp, smoothstep } = MathUtils;
const random = randomStream(742);
const lattice = Float32Array.from(
  { length: 128 * 128 },
  () => random() * 2 - 1,
);
const at = (x: number, z: number, mask = 127) =>
  lattice[(x & mask) + 128 * (z & mask)];
function noise(x: number, z: number, period: number, cells = 128) {
  const mask = cells - 1;
  x = x / period + 34.7;
  z = z / period + 11.1;
  const i = Math.floor(x),
    j = Math.floor(z);
  const u = smoothstep(x - i, 0, 1),
    v = smoothstep(z - j, 0, 1);
  return lerp(
    lerp(at(i, j, mask), at(i + 1, j, mask), u),
    lerp(at(i, j + 1, mask), at(i + 1, j + 1, mask), u),
    v,
  );
}

// Wrap each frequency at the same boundary for a seamless ground texture.
function groundDetail() {
  const n = 128;
  const pixels = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = i % n,
      z = Math.floor(i / n);
    const fleck =
      at(x, z) * 0.48 +
      noise(x, z, 2, n / 2) * 0.25 +
      noise(x, z, 4, n / 4) * 0.15 +
      noise(x, z, 8, n / 8) * 0.12;
    const value = 203 + 50 * fleck;
    const veins =
      0.59 * noise(x, z, 8, n / 8) +
      0.28 * noise(x, z, 4, n / 4) +
      0.13 * noise(x, z, 2, n / 2);
    pixels.set([value, 127 + veins * 126, 128 + fleck * 126, 255], i * 4);
  }
  const map = new DataTexture(pixels, n, n);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Synchronously unpack the selected run. X/Z and the index topology are
// shared with the authoring tool so only height, albedo and masks travel.
export function createLandscape(weather = new Weather()) {
  const encoded = atob(baked.slice(baked.indexOf(",") + 1));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = encoded.charCodeAt(i);
  const data = new DataView(bytes.buffer);
  const { positions, indices } = terrainGrid();
  const count = positions.length / 3;
  const colors = new Float32Array(positions.length);
  const uvs = new Float32Array(2 * count);
  const anchors = new Uint8Array(count);
  const c = new Color();
  for (let i = 0; i < count; i++) {
    const k = 6 * i;
    positions[i * 3 + 1] = data.getInt16(k, true) / 32;
    c.setHex(data.getUint32(k + 2) >>> 8).toArray(colors, 3 * i);
    const mask = bytes[k + 5];
    anchors[i] = mask >>> 7;
    uvs[i * 2] = (mask & 127) / 63.5 - 1;
    uvs[i * 2 + 1] = Number(i >= rimStart);
  }
  const terrain = new BufferGeometry();
  terrain.setAttribute("position", new BufferAttribute(positions, 3));
  terrain.setAttribute("color", new BufferAttribute(colors, 3));
  terrain.setAttribute("uv", new BufferAttribute(uvs, 2));
  terrain.setIndex(indices);
  terrain.computeVertexNormals();
  const detail = groundDetail();
  const end = 6 * count + 2 * depthSize ** 2;
  const depth = new DataTexture(
    bytes.slice(6 * count, end),
    depthSize,
    depthSize,
    RGFormat,
  );
  depth.magFilter = depth.minFilter = LinearFilter;
  depth.needsUpdate = true;

  // Coordinates and tree heights are in twelfths of a metre. A signed
  // height distinguishes detailed foreground trees from distant crowns.
  const sites: Pine[] = [];
  for (let k = end; k < data.byteLength; k += 8) {
    const height = data.getInt16(k + 6, true) / 12;
    sites.push({
      x: data.getInt16(k, true) / 12,
      y: data.getInt16(k + 2, true) / 12,
      z: data.getInt16(k + 4, true) / 12,
      height: Math.abs(height),
      near: height < 0,
    });
  }
  const forest = plantPines(sites, weather);
  const updateTerrain = terrainTiles(terrain, anchors);
  let previousView: FacilityView | undefined;
  let revision = -1;
  let distanceScale = 0;
  return {
    terrain,
    depth,
    detail,
    forest: forest.meshes,
    update(camera: Camera, view: FacilityView) {
      // Wind and weather animate in shaders. Only a change in the camera
      // or lens can change terrain tiles, tree visibility or detail.
      if (
        view === previousView &&
        revision === view.revision &&
        distanceScale === view.distanceScale
      )
        return;
      previousView = view;
      revision = view.revision;
      distanceScale = view.distanceScale;
      updateTerrain(camera, view);
      forest.update(camera, view);
    },
    dispose() {
      terrain.dispose();
      detail.dispose();
      depth.dispose();
      forest.dispose();
    },
  };
}
