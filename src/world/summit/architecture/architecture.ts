import {
  BackSide,
  BufferGeometry,
  Mesh,
  MeshDepthMaterial,
  Scene,
  type Camera,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { batchPieces } from "./geometry";
import { rooms, type Piece, type Zone } from "@/world/summit/layout";
import { gates } from "@/world/summit/fixtures/fixtures";
import { facilityView } from "./visibility";
import type { makePalette } from "@/world/summit/materials/materials";

type Palette = ReturnType<typeof makePalette>;

// The court owns its entrance wall. The other two partitions belong to
// the atrium. Both faces must survive even when the opening is offscreen.
function partition(zone: Zone, piece: Piece): Zone | undefined {
  if (!("center" in piece)) return;
  const [x, , z] = piece.center;
  if (zone === "court" && Math.abs(z - gates.court.center[2]) < 0.25)
    return "atrium";
  if (zone === "atrium") {
    if (Math.abs(z - gates.range.center[2]) < 0.25) return "range";
    if (Math.abs(x - gates.lab.center[0]) < 0.25) return "lab";
  }
}

function fineDetail(piece: Piece) {
  if ("geometry" in piece) return !!piece.coarse;
  if ("baseboard" in piece) return false;
  if ("sides" in piece)
    return Math.max(piece.base, piece.tip) < 0.03 && piece.sides > 6;
  if ("clip" in piece) return true;
  return (
    "center" in piece &&
    !piece.roundedEdge &&
    (piece.finish === "steel" || piece.finish === "aluminum") &&
    Math.min(...piece.size) >= 0.05 &&
    Math.max(...piece.size) < 2
  );
}

function batches() {
  return rooms.flatMap((room) => {
    const groups = new Map<
      string,
      { parts: Piece[]; other?: Zone; detail: boolean; exterior?: boolean }
    >();
    // A window can reveal the outside of a wing whose doorway is hidden.
    // Keep the concrete skin independent of the room's interior batches.
    const shell: Piece[] = [];
    for (const piece of room.pieces) {
      if ("center" in piece && piece.exterior) {
        shell.push(piece);
        continue;
      }
      const other = partition(room.zone, piece);
      const detail = fineDetail(piece);
      // Limit subdivision to the long wings and small, dense trim.
      const axis = room.zone === "range" ? 2 : 0;
      let middle =
        "center" in piece
          ? piece.center[axis]
          : "from" in piece
            ? (piece.from[axis] + piece.to[axis]) / 2
            : 0;
      if ("geometry" in piece && detail) {
        piece.geometry.computeBoundingSphere();
        middle = piece.geometry.boundingSphere!.center.getComponent(axis);
      }
      const split =
        detail ||
        ((room.zone === "range" || room.zone === "lab") &&
          (piece.finish === "steel" || piece.finish === "concrete"));
      // Keep short baseboard returns with the full-length wall trim so
      // they don't enlarge the bounds of otherwise hidden fixture batches.
      const cellCenter =
        "baseboard" in piece ? room.floor.center[axis] : middle;
      const cell = split ? Math.floor(cellCenter / 24) : 0;
      const key = [other, detail, cell].join("/");
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { parts: [], other, detail }));
      group.parts.push(piece);
    }
    groups.set("shell", { parts: shell, detail: false, exterior: true });
    return Array.from(groups.values()).flatMap(
      ({ parts, other, detail, exterior }) => {
        const far = detail ? batchPieces(room, parts, true) : null;
        return batchPieces(room, parts).map(({ geometry, finish, zone }, i) => {
          geometry.computeBoundingBox();
          const box = geometry.boundingBox!;
          const coarse = far?.[i].geometry;
          if (coarse) {
            coarse.computeBoundingBox();
            box.union(coarse.boundingBox!);
          }
          return { geometry, finish, zone, other, box, coarse, exterior };
        });
      },
    );
  });
}

// The sun sees the full structure regardless of the player's view. Merge
// small fixtures by room for the depth pass. Large walls keep sharing their
// camera buffers and can still be culled individually by the light camera.
export function createArchitecture(palette: Pick<Palette, "material">) {
  const depth = new MeshDepthMaterial({ side: BackSide, colorWrite: false });
  const casters = new Scene();
  const fixtures = new Map<Zone, BufferGeometry[]>();
  const merged: BufferGeometry[] = [];
  function cast(geometry: BufferGeometry) {
    const caster = new Mesh(geometry, depth);
    caster.matrixAutoUpdate = false;
    casters.add(caster);
  }
  const pieces = batches().map((batch) => {
    const { geometry, finish, zone } = batch;
    const mesh = new Mesh(geometry, palette.material(zone, finish));
    mesh.name = "architecture:" + zone + ":" + finish;
    mesh.receiveShadow = finish !== "glass";
    mesh.matrixAutoUpdate = false;
    if (finish !== "glass" && finish !== "cool" && finish !== "warm") {
      // Cap duplication at 4,000 triangles per input. Depth needs only
      // positions and indices, so UV seams and finishes can share a draw.
      if (geometry.index && geometry.index.count <= 12_000) {
        const parts = fixtures.get(zone) ?? [];
        const shape = new BufferGeometry();
        shape.setAttribute("position", geometry.attributes.position);
        shape.setIndex(geometry.index);
        parts.push(shape);
        fixtures.set(zone, parts);
      } else cast(geometry);
    }
    return { ...batch, mesh };
  });
  for (const parts of fixtures.values()) {
    const geometry = mergeGeometries(parts);
    geometry.computeBoundingSphere();
    merged.push(geometry);
    cast(geometry);
  }
  return {
    casters,
    pieces,
    update(camera: Camera) {
      const view = facilityView(camera);
      for (const {
        mesh,
        zone,
        other,
        box,
        coarse,
        geometry,
        exterior,
      } of pieces) {
        mesh.visible = exterior
          ? view.exterior && view.frustum.intersectsBox(box)
          : view.seesBox(zone, box) ||
            (other !== undefined && view.seesBox(other, box));
        if (!mesh.visible || !coarse) continue;
        const d = box.distanceToPoint(camera.position) * view.distanceScale;
        mesh.geometry =
          d > (mesh.geometry === coarse ? 29 : 33) ? coarse : geometry;
      }
    },
    dispose() {
      depth.dispose();
      for (const geometry of merged) geometry.dispose();
      for (const { geometry, coarse } of pieces) {
        geometry.dispose();
        coarse?.dispose();
      }
    },
  };
}
export type Architecture = ReturnType<typeof createArchitecture>;
