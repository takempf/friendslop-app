import {
  Box3,
  DynamicDrawUsage,
  Vector3,
  type BufferGeometry,
  type Camera,
} from "three";
import type { FacilityView } from "@/world/summit/architecture/visibility";

// Keep one vertex buffer and one draw. Only rewrite the index prefix
// when the visible set or ridge detail changes.
export function terrainTiles(
  geometry: BufferGeometry,
  grid: number,
  bands: number[],
) {
  const index = geometry.index!;
  const position = geometry.attributes.position;
  const ringStart = grid * grid;
  const rows = 1 + bands.reduce((a, b) => a + b, 0);
  const tiles = new Map<
    number,
    { box: Box3; full: number[]; distant: number[]; active: number[] | null }
  >();
  const p = new Vector3();
  const simplified = new Uint32Array(position.count);
  const ridges = new Set([0]);
  let offset = 0;
  for (const width of bands) ridges.add((offset += width));
  // Retain every ridge line, shore and tree anchor. Collapse only gentle
  // sections between them. Both triangles along a tile boundary use the
  // same remapping, even at the wrap from the last sector to the first.
  for (let i = 0; i < position.count; i++) {
    simplified[i] = i;
    if (i < ringStart) continue;
    const row = (i - ringStart) % rows;
    if (row % 2 === 0 || ridges.has(row)) continue;
    const error = Math.abs(
      position.getY(i) - (position.getY(i - 1) + position.getY(i + 1)) * 0.5,
    );
    if (error < 0.7) simplified[i] = i - 1;
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    const key =
      a < ringStart
        ? Math.floor((a % grid) / 16) + grid * Math.floor(a / grid / 16)
        : -1 - Math.floor((a - ringStart) / (rows * 32));
    let tile = tiles.get(key);
    if (!tile)
      tiles.set(
        key,
        (tile = { box: new Box3(), full: [], distant: [], active: null }),
      );
    tile.full.push(a, b, c);
    const u = simplified[a],
      v = simplified[b],
      w = simplified[c];
    if (key < 0 && u !== v && v !== w && u !== w) tile.distant.push(u, v, w);
    for (const k of [a, b, c])
      tile.box.expandByPoint(p.fromBufferAttribute(position, k));
  }
  const center = new Vector3(6, 0, -16);
  let distant = false;
  index.setUsage(DynamicDrawUsage);
  return (camera: Camera, view: FacilityView) => {
    // All mountain patches switch together so adjacent edges always match.
    const distance =
      (1000 - camera.position.distanceTo(center)) * view.distanceScale;
    distant = distance > (distant ? 740 : 850);
    let dirty = geometry.drawRange.count === Infinity;
    for (const [key, tile] of tiles) {
      const active = view.frustum.intersectsBox(tile.box)
        ? key < 0 && distant
          ? tile.distant
          : tile.full
        : null;
      if (active !== tile.active) dirty = true;
      tile.active = active;
    }
    if (!dirty) return;
    let count = 0;
    for (const tile of tiles.values()) {
      if (!tile.active) continue;
      index.array.set(tile.active, count);
      count += tile.active.length;
    }
    geometry.setDrawRange(0, count);
    if (count) {
      index.clearUpdateRanges();
      index.addUpdateRange(0, count);
      index.needsUpdate = true;
    }
  };
}
