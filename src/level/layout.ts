import { COURT, HOOPS } from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import { fitRange } from "./range";
import { entryWall, entranceHalfSpan, courtHeight, goalWall } from "./court";
import {
  ceilingPanels,
  panelBanks,
  entryFrame,
  gates,
  roofPlant,
  windowBench,
} from "./fixtures";
import { type Plate } from "./plates";

export type Point = [number, number, number];
export type Finish =
  | "glass"
  | "steel"
  | "aluminum"
  | "enamel"
  | "stone"
  | "concrete"
  | "tile"
  | "court"
  | "deck"
  | "rubber"
  | "orange"
  | "blue"
  | "warm"
  | "cool"
  | "obsidian";
export type Zone = "court" | "atrium" | "range";

export interface Box {
  center: Point;
  size: Point;
}
export type Piece = { finish: Finish } & (
  | Box
  | (Box & { finish: "glass"; bays: number })
  | (Box & { finish: "aluminum"; clip: true })
  | (Box & { finish: "concrete"; flutes: number; end: -1 | 1 })
  | { from: Point; to: Point; width: number; depth: number }
  | { from: Point; to: Point; base: number; tip: number; sides: number }
);

// All dimensions are in metres. Only the playable envelope and substantial
// fixtures get physics. Trim, glass clips and slats share those bodies.
export class Room {
  pieces: Piece[] = [];
  colliders: (Box & { restitution: number; plate?: Plate })[] = [];
  readonly zone: Zone;
  readonly floor: Box;
  constructor(
    zone: Zone,
    finish: Finish,
    center: Point,
    size: Point,
    restitution: number,
  ) {
    this.zone = zone;
    this.floor = { center, size };
    this.solid(finish, center, size, restitution);
  }

  get ceiling() {
    return this.zone === "range" ? RANGE.ceiling : panelBanks[this.zone].height;
  }

  trim(finish: Finish, center: Point, size: Point) {
    this.pieces.push({ finish, center, size });
  }
  solid(finish: Finish, center: Point, size: Point, restitution = 0.5) {
    this.trim(finish, center, size);
    this.colliders.push({ center, size, restitution });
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
    fixed: number,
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
    const center = along(mid, bottom + height / 2, fixed);
    const glassDepth = 0.1;
    const size = along(span, height, glassDepth);
    this.pieces.push({ finish: "glass", center, size, bays });
    this.colliders.push({ center, size, restitution: 0.68 });
    // Seat the clips against the room-facing surface of the glass.
    const clipDepth = 0.012;
    const inward = Math.sign(this.floor.center[axis === "x" ? 0 : 2] - fixed);
    const clipCenter = fixed + (inward * (glassDepth + clipDepth)) / 2;
    const clips = Math.max(1, Math.floor(height / 2));
    for (let i = 1; i < bays; i++) {
      const u = start + (span * i) / bays;
      for (let j = 0; j < clips; j++) {
        const y = bottom + height / 2 + 2 * j - (clips - 1);
        this.pieces.push({
          finish: "aluminum",
          clip: true,
          center: along(u, y, clipCenter),
          size: along(0.08, 0.02, clipDepth),
        });
      }
    }
  }
}

function slotSpawn(slot: number) {
  return {
    position: [
      10 + Math.floor(slot / 4) * 1.7,
      1.04,
      -25.65 + (slot % 4) * 1.25,
    ] as Point,
    yaw: 2.15 - (slot % 4) * 0.055,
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
  const { x, z, halfLength, halfWidth, entryZ } = COURT;
  const room = new Room(
    "court",
    "court",
    [x, -0.25, z],
    [2 * halfLength, 0.5, 2 * halfWidth],
    0.84,
  );
  for (const hoop of HOOPS) goalWall(room, hoop);
  ceilingPanels(room);
  const { width, clearance, height } = gates.court;
  entryWall(room, width, clearance + height);
  entryFrame(room, "court");
  // The glazed sidelines stop at the solid partition shared with the atrium.
  room.windows(
    "z",
    z + halfWidth + 0.05,
    x - halfLength,
    x + halfLength,
    courtHeight,
    18,
  );
  room.windows(
    "z",
    entryZ - 0.05,
    x - halfLength,
    x - entranceHalfSpan,
    courtHeight,
    5,
  );
  room.windows(
    "z",
    entryZ - 0.05,
    x + entranceHalfSpan,
    x + halfLength,
    courtHeight,
    5,
  );
  return room;
}

function atrium() {
  const room = new Room("atrium", "tile", [6, -0.25, -20], [16, 0.5, 20], 0.65);
  room.windows("x", 14, -30, -10, 10, 8);
  room.windows("z", -30, -2, 14, 10, 6);
  // The west wing extends beyond the atrium. Cap the entire partition,
  // with a clerestory only where the atrium looks out above the lower roof.
  const { entrance, z, halfWidth, ceiling } = RANGE;
  const top = gates.range.clearance + gates.range.height;
  const roof = ceiling + 0.4;
  const side = halfWidth - gates.range.width / 2;
  room.windows("x", entrance, z + halfWidth, -10, 10, 3);
  room.windows("x", entrance, -30, z + halfWidth, 10 - roof, 5, roof);
  for (const s of [-1, 1])
    room.solid(
      "stone",
      [entrance, roof / 2, z + s * (halfWidth - side / 2)],
      [0.44, roof, side],
    );
  room.solid(
    "stone",
    [entrance, (top + roof) / 2, z],
    [0.44, roof - top, gates.range.width],
  );
  entryFrame(room, "range");
  roofPlant(room);
  ceilingPanels(room);
  for (const x of [2, 9]) windowBench(room, x);
  return room;
}

function range() {
  const { entrance, back, z, halfWidth } = RANGE;
  const room = new Room(
    "range",
    "deck",
    [(back + entrance) / 2, -0.25, z],
    [entrance - back, 0.5, 2 * halfWidth],
    0.5,
  );
  fitRange(room);
  return room;
}

export const rooms = [atrium(), court(), range()];
