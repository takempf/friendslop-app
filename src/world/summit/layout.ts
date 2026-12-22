import type { BufferGeometry } from "three";
import { COURT, HOOPS, SCORE_TICKER } from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import { LAB, POOL } from "@/constants/lab";
import { fitLab } from "./fixtures/lab";
import { fitRange } from "./fixtures/range";
import { entryWall, courtHeight, goalWall } from "./fixtures/court";
import {
  ceilingPanels,
  panelBanks,
  entryHeader,
  gates,
} from "./fixtures/fixtures";
import { type Plate } from "./plates";
import { windowBench } from "./fixtures/seating";

export type Point = [number, number, number];
export type Finish =
  | "plywood"
  | "glass"
  | "steel"
  | "weave"
  | "aluminum"
  | "enamel"
  | "stone"
  | "concrete"
  | "tile"
  | "court"
  | "deck"
  | "rubber"
  | "orange"
  | "lab"
  | "green"
  | "blue"
  | "warm"
  | "cool"
  | "obsidian";
export type Zone = "court" | "atrium" | "range" | "lab";
export const GLASS_DEPTH = 0.0254; // One inch, measured outwards from the playing area.

export interface Box {
  center: Point;
  size: Point;
  roundedEdge?: {
    side: "top" | "bottom";
    faces: "front" | "both" | "all";
    radius: number;
  };
  flushZ?: -1 | 1;
  formHeight?: number;
}
export type Piece = { finish: Finish } & (
  | Box
  | { geometry: BufferGeometry }
  | (Box & { finish: "glass"; bays: number })
  | (Box & { finish: "cool"; grid: true })
  | (Box & { finish: "aluminum"; clip: true })
  | (Box & { finish: "steel"; baseboard: number })
  | (Box & { finish: "concrete"; flutes: number; end: -1 | 1 })
  | { from: Point; to: Point; width: number; depth: number }
  | { from: Point; to: Point; base: number; tip: number; sides: number }
);

// All dimensions are in metres. Only the playable envelope and substantial
// fixtures get physics. Trim, glass clips and slats share those bodies.
export class Room {
  pieces: Piece[] = [];
  diffusers: Box[] = [];
  colliders: (Box & { restitution: number; plate?: Plate; finish?: Finish })[] =
    [];
  meshColliders: {
    finish: Finish;
    vertices: Float32Array;
    indices: Uint32Array;
    restitution: number;
  }[] = [];
  readonly zone: Zone;
  // Lighting probes use the overall bounds. Stepped rooms use the
  // individual footprints for their actual floors and ceilings.
  readonly floor: Box;
  readonly slabs: Box[];
  constructor(
    zone: Zone,
    finish: Finish,
    center: Point,
    size: Point,
    restitution: number,
    slabs?: Box[],
  ) {
    this.zone = zone;
    this.floor = { center, size };
    this.slabs = slabs ?? [this.floor];
    for (const slab of this.slabs)
      this.solid(finish, slab.center, slab.size, restitution);
  }

  get ceiling() {
    return this.zone === "range" ? RANGE.ceiling : panelBanks[this.zone].height;
  }

  trim(finish: Finish, center: Point, size: Point): Box {
    const piece = { finish, center, size };
    this.pieces.push(piece);
    return piece;
  }
  solid(finish: Finish, center: Point, size: Point, restitution = 0.5) {
    this.colliders.push({ center, size, restitution, finish });
    return this.trim(finish, center, size);
  }
  solidMesh(finish: Finish, geometry: BufferGeometry, restitution = 0.5) {
    if (!geometry.index) throw Error("A solid mesh needs indexed triangles");
    this.pieces.push({ finish, geometry });
    this.meshColliders.push({
      finish,
      vertices: new Float32Array(geometry.attributes.position.array),
      indices: new Uint32Array(geometry.index.array),
      restitution,
    });
  }
  beam(finish: Finish, from: Point, to: Point, width: number, depth = width) {
    this.pieces.push({ finish, from, to, width, depth });
  }
  taper(
    finish: Finish,
    from: Point,
    to: Point,
    base: number,
    tip: number,
    sides = 7,
  ) {
    this.pieces.push({ finish, from, to, base, tip, sides });
  }

  /** Bonded vertical panes share one smooth collider across the joints. */
  windows(
    axis: "x" | "z",
    inside: number,
    start: number,
    end: number,
    height: number,
    bays: number,
    bottom = 0,
  ) {
    const along = (u: number, y: number, v: number): Point =>
      axis === "x" ? [v, y, u] : [u, y, v];
    const mid = (start + end) / 2;
    const span = end - start;
    const inward = Math.sign(this.floor.center[axis === "x" ? 0 : 2] - inside);
    const center = along(
      mid,
      bottom + height / 2,
      inside - (inward * GLASS_DEPTH) / 2,
    );
    const size = along(span, height, GLASS_DEPTH);
    this.pieces.push({ finish: "glass", center, size, bays });
    this.colliders.push({ center, size, restitution: 0.68, finish: "glass" });
    // Thin matching jaws pinch the seam from opposite faces.
    const clipDepth = 0.007;
    const clips = Math.max(1, Math.floor(height / 2));
    for (let i = 1; i < bays; i++) {
      const u = start + (span * i) / bays;
      for (let j = 0; j < clips; j++) {
        const y = bottom + height / 2 + 2 * j - (clips - 1);
        for (const face of [-1, 1]) {
          const offset = (face * (GLASS_DEPTH + clipDepth) - GLASS_DEPTH) / 2;
          this.pieces.push({
            finish: "aluminum",
            clip: true,
            center: along(u, y, inside + inward * offset),
            size: along(0.08, 0.02, clipDepth),
          });
        }
        const pin = (d: number) => along(u, y, inside + inward * d);
        this.taper(
          "steel",
          pin(-GLASS_DEPTH - clipDepth - 0.001),
          pin(clipDepth + 0.001),
          0.004,
          0.004,
          8,
        );
      }
    }
  }
}

function slotSpawn(slot: number) {
  return {
    position: [
      10.6 + Math.floor(slot / 4) * 1.7,
      1.04,
      -21.95 + (slot % 4) * 1.3,
    ] as Point,
    yaw: Math.PI / 2,
  };
}

// Prefer a stable slot, skipping nearby peers already present when joining.
export function atriumSpawn(
  id: number,
  peers: Iterable<{ position?: Point }> = [],
) {
  const occupied = Array.from(peers);
  for (let offset = 0; offset < 8; offset++) {
    const entry = slotSpawn((id + offset) % 8);
    const [x, , z] = entry.position;
    if (
      !occupied.some(
        ({ position: p }) => p && Math.hypot(x - p[0], z - p[2]) < 1.05,
      )
    )
      return entry;
  }
  return slotSpawn(id % 8);
}

function court() {
  const { x, z, halfLength, halfWidth } = COURT;
  const room = new Room(
    "court",
    "court",
    [x, -0.25, z],
    [2 * halfLength, 0.5, 2 * halfWidth],
    0.84,
  );
  for (const hoop of HOOPS) goalWall(room, hoop);
  ceilingPanels(room);
  entryHeader(room, "court");
  entryWall(room, gates.court.width);
  // Only the far sideline faces outdoors.
  room.windows(
    "z",
    z + halfWidth,
    x - halfLength,
    x + halfLength,
    courtHeight,
    COURT.windowPanes,
  );
  // The steel surround sits against the ceiling, including over the glazing.
  // Leave the last few millimetres for the continuous LED face.
  const surroundHeight = SCORE_TICKER.height + 2 * SCORE_TICKER.border;
  const depth = SCORE_TICKER.depth - 0.004;
  const y = courtHeight - surroundHeight / 2;
  for (const side of [-1, 1]) {
    room.trim(
      "steel",
      [x, y, z + side * (halfWidth - depth / 2)],
      [2 * halfLength, surroundHeight, depth],
    );
    room.trim(
      "steel",
      [x + side * (halfLength - depth / 2), y, z],
      [depth, surroundHeight, 2 * (halfWidth - depth)],
    );
  }
  return room;
}

function atrium() {
  const room = new Room("atrium", "tile", [6, -0.25, -20], [16, 0.5, 20], 0.65);
  const { x, entrance, halfWidth, ceiling } = RANGE;
  // Terminate the glass inside the partition, clear of the rack wall face.
  room.windows("x", 13.95, entrance, gates.court.center[2], room.ceiling, 8);
  // The north partition spans the wider, taller range behind the atrium.
  const side = halfWidth - gates.range.width / 2;
  for (const s of [-1, 1])
    room.solid(
      "concrete",
      [x + s * (halfWidth - side / 2), ceiling / 2, entrance],
      [side, ceiling, gates.range.depth],
    );
  entryHeader(room, "range");
  ceilingPanels(room);
  // A suspended directory above the junction leaves all three views open.
  room.trim("obsidian", [2, 6.68, -20], [0.12, 0.95, 9.9]);
  for (const s of [-1, 1]) {
    const z = LAB.z + s * 7;
    windowBench(room, z);
    room.taper(
      "steel",
      [2, 7.14, LAB.z + s * 4.25],
      [2, 10, LAB.z + s * 4.25],
      0.024,
      0.024,
    );
    // Paired reliefs above the gallery seats. The folds catch light from the ceiling.
    room.trim("obsidian", [-1.72, 3.33, z], [0.12, 3.6, 3.6]);
    for (let i = -8; i <= 8; i++) {
      const phase = i * 0.38;
      const depth = 0.15 + 0.12 * Math.cos(phase);
      room.trim(
        i === 0 ? "green" : "enamel",
        [-1.66 + depth / 2, 3.33 + 0.39 * Math.sin(phase), z + s * i * 0.185],
        [depth, 1.85 + 0.7 * Math.cos(phase), 0.135],
      );
    }
  }
  for (const s of [-1, 1]) {
    // End the return inside each partition so its cap can't overlap the
    // visible surface of the gym wall.
    const end = s < 0 ? gates.range.center[2] : gates.court.center[2];
    const jamb = LAB.z + (s * gates.lab.width) / 2;
    room.solid(
      "concrete",
      [LAB.entrance, LAB.ceiling / 2, (end + jamb) / 2],
      [gates.lab.depth, LAB.ceiling, Math.abs(end - jamb)],
    );
  }
  entryHeader(room, "lab");
  return room;
}

function range() {
  const { entrance, back, x, halfWidth } = RANGE;
  const room = new Room(
    "range",
    "deck",
    [x, -0.25, (back + entrance) / 2],
    [2 * halfWidth, 0.5, entrance - back],
    0.5,
  );
  fitRange(room);
  return room;
}

function lab() {
  const y = POOL.bottom - 0.25;
  const slab = (from: number, to: number, width: number): Box => ({
    center: [(from + to) / 2, y, LAB.z],
    size: [to - from, 0.5, width * 2],
  });
  const room = new Room(
    "lab",
    "stone",
    [(LAB.entrance + LAB.back) / 2, y, LAB.z],
    [LAB.entrance - LAB.back, 0.5, LAB.halfWidth * 2],
    0.2,
    [
      slab(LAB.back, LAB.hall, LAB.halfWidth),
      slab(LAB.hall, LAB.entrance, LAB.entryHalfWidth),
    ],
  );
  ceilingPanels(room);
  fitLab(room);
  return room;
}
export const rooms = [atrium(), court(), range(), lab()];
