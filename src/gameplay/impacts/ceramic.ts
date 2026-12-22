import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  MeshStandardMaterial,
  Vector2,
  type Texture,
} from "three";
import { randomStream } from "@/world/summit/architecture/geometry";

function circle(radius: number) {
  return Array.from({ length: 64 }, (_, i) => {
    const a = (i * Math.PI) / 32;
    return new Vector2(Math.cos(a) * radius, Math.sin(a) * radius);
  });
}

// Clip a convex polygon to the half-plane closer to site than to other.
function clip(polygon: Vector2[], site: Vector2, other: Vector2) {
  const normal = other.clone().sub(site);
  const offset = (other.lengthSq() - site.lengthSq()) * 0.5;
  const result: Vector2[] = [];
  let a = polygon[polygon.length - 1];
  let da = a.dot(normal) - offset;
  for (const b of polygon) {
    const db = b.dot(normal) - offset;
    if (da * db < 0) result.push(a.clone().lerp(b, da / (da - db)));
    if (db <= 0) result.push(b);
    a = b;
    da = db;
  }
  return result;
}

export function fracture(radius: number, hit: Vector2, random: () => number) {
  const disc = circle(radius);
  const sites: Vector2[] = [];
  function scatter(
    center: Vector2,
    count: number,
    distance: number,
    spread: number,
  ) {
    const start = random() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = start + ((i + 0.45 * random()) * Math.PI * 2) / count;
      const site = new Vector2(Math.cos(a), Math.sin(a))
        .multiplyScalar(radius * (distance + random() * spread))
        .add(center);
      if (center !== hit && site.distanceTo(hit) < 0.16 * radius) continue;
      if (sites.every((p) => p.distanceToSquared(site) > (0.065 * radius) ** 2))
        sites.push(site);
    }
  }
  // Three equidistant nuclei put a crack junction exactly at the strike.
  // Fine splinters around that junction give way to broad perimeter pieces.
  scatter(hit, 3, 0.085, 0);
  const junctionSites = sites.length;
  scatter(hit, 5, 0.24, 0.14);
  scatter(new Vector2(), radius > 0.5 ? 8 : 5, 0.57, 0.32);

  const cells = [];
  for (const [index, site] of sites.entries()) {
    let polygon = disc;
    for (const other of sites) {
      if (site === other) continue;
      polygon = clip(polygon, site, other);
      if (polygon.length < 3) break;
    }
    // Area centroid keeps the mesh pivot aligned with Rapier's mass centre.
    let twiceArea = 0;
    const center = new Vector2();
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i],
        b = polygon[(i + 1) % polygon.length];
      const cross = a.cross(b);
      twiceArea += cross;
      center.addScaledVector(a, cross).addScaledVector(b, cross);
    }
    // Grazes can leave needle-thin slivers. Let the fine particles cover those.
    if (twiceArea > 0.0004)
      cells.push({
        polygon,
        atHit: index < junctionSites,
        center: center.divideScalar(3 * twiceArea),
        area: twiceArea / 2,
      });
  }
  return cells;
}

// Revolve two quarter-rounds around the face normal. Keep the painted
// plane at z = 0 so impact coordinates and decals stay on the glaze.
export function ceramicDisc(radius: number, thickness: number) {
  const bevel = thickness * 0.24;
  const segments = 4;
  const profile = [new Vector2(0, -thickness)];
  for (const side of [-1, 1]) {
    for (let j = 0; j <= segments; j++) {
      const angle = ((side < 0 ? j - segments : j) * Math.PI) / (2 * segments);
      profile.push(
        new Vector2(
          radius - bevel + bevel * Math.cos(angle),
          (side < 0 ? -thickness + bevel : -bevel) + bevel * Math.sin(angle),
        ),
      );
    }
    // Split UVs where the unglazed reverse meets the glossy sidewall.
    if (side < 0) profile.push(profile.at(-1)!.clone());
  }
  profile.push(new Vector2(0, 0));
  const disc = new LatheGeometry(profile, 96).rotateX(Math.PI / 2);
  const { position, uv, normal } = disc.attributes;
  for (let i = 0; i < position.count; i++) {
    const row = i % profile.length;
    const back = row < segments + 2;
    const x = position.getX(i) / radius;
    const y = position.getY(i) / radius;
    // Preserve a smooth tangent across the two copies of the UV seam.
    if (row === segments + 1 || row === segments + 2) normal.setXYZ(i, x, y, 0);
    // Keep the lip inside its half of the atlas without scaling the rings.
    uv.setXY(
      i,
      (back ? 0.75 : 0.25) + 0.25 * MathUtils.clamp(x, -0.99, 0.99),
      0.5 + 0.5 * y,
    );
  }
  disc.normalizeNormals();
  disc.setAttribute(
    "color",
    new Float32BufferAttribute(new Float32Array(position.count * 3).fill(1), 3),
  );
  return disc;
}

// Use the original plate coordinates for both painted surfaces so the rings
// stay registered across a break. The unglazed core samples an unprinted corner.
export function ceramicGeometry(
  radius: number,
  thickness: number,
  polygon: Vector2[],
  center: Vector2,
) {
  const positions: number[] = [],
    colors: number[] = [],
    uvs: number[] = [];
  const half = thickness * 0.5;
  const biscuit = new Color("#decab2");
  function vertex(p: Vector2, z: number, painted: boolean, scale = 1) {
    positions.push((p.x - center.x) * scale, (p.y - center.y) * scale, z);
    if (painted) {
      colors.push(1, 1, 1);
      const x = center.x + (p.x - center.x) * scale,
        y = center.y + (p.y - center.y) * scale;
      uvs.push(
        (z > 0 ? 0.25 : 0.75) + (0.25 * x) / radius,
        0.5 + (0.5 * y) / radius,
      );
    } else {
      colors.push(biscuit.r, biscuit.g, biscuit.b);
      uvs.push(0.025, 0.05);
    }
  }
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i],
      b = polygon[(i + 1) % polygon.length];
    // The glaze rolls over a narrow lip. Breaks expose a chalky cross-section.
    const lip = half - 0.002;
    vertex(center, half, true);
    vertex(a, half, true, 0.99);
    vertex(b, half, true, 0.99);
    vertex(a, half, true, 0.99);
    vertex(a, lip, true);
    vertex(b, lip, true);
    vertex(b, lip, true);
    vertex(b, half, true, 0.99);
    vertex(a, half, true, 0.99);
    vertex(a, lip, false);
    vertex(a, -half, false);
    vertex(b, -half, false);
    vertex(b, -half, false);
    vertex(b, lip, false);
    vertex(a, lip, false);
    vertex(center, -half, true);
    vertex(b, -half, true);
    vertex(a, -half, true);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export function ceramicMaterial(ink: Texture, environment?: Texture) {
  const random = randomStream(116);
  const pixels = new Uint8Array(256 * 128 * 4);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 256; x++) {
      const unglazed = x >= 128 || (x < 16 && y < 16);
      const i = (y * 256 + x) * 4;
      pixels[i] = 124 + 8 * random();
      pixels[i + 1] = unglazed ? 190 + random() * 32 : 30 + random() * 14;
    }
  const roughnessMap = new DataTexture(pixels, 256, 128);
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = LinearMipmapLinearFilter;
  roughnessMap.magFilter = LinearFilter;
  roughnessMap.needsUpdate = true;
  return new MeshStandardMaterial({
    vertexColors: true,
    map: ink,
    envMap: environment ?? null,
    envMapIntensity: 0.85,
    roughnessMap,
    bumpMap: roughnessMap,
    bumpScale: 0.0004,
    emissiveMap: ink,
    emissive: "#606060",
  });
}
