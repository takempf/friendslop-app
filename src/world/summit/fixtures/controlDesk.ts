import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { roundedRect } from "@/gameplay/interactions/boardHousing";
import { SCREEN_THICKNESS, BOARD_WIDTH } from "@/constants/basketball";
import { LAB } from "@/constants/lab";
import type { Point, Room } from "@/world/summit/layout";

const desktop = 0.77;

// Sweep a single piece of brushed aluminum from the thin, rounded toe,
// around the heel and up to the pivot. The grain follows the bend.
function stand(height: number, pivotX: number) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  const stride = 12;
  let length = 0,
    previousX = 0,
    previousY = 0;
  function section(
    x: number,
    y: number,
    width: number,
    thickness: number,
    angle: number,
  ) {
    const start = positions.length / 3;
    const w = width / 2,
      h = thickness / 2,
      bevel = 0.005;
    if (start) length += Math.hypot(x - previousX, y - previousY);
    previousX = x;
    previousY = y;
    for (const side of [1, -1]) {
      for (const [u, v] of [
        [w - bevel, h],
        [w - 0.0015, h - 0.0015],
        [w, h - bevel],
        [w, -h + bevel],
        [w - 0.0015, -h + 0.0015],
        [w - bevel, -h],
      ]) {
        const i = positions.length / 3;
        positions.push(
          x + side * v * Math.sin(angle),
          y + side * v * Math.cos(angle),
          side * u,
        );
        uvs.push(side * u * 1.5, length * 5);
        if (start) {
          const j = start + ((i - start + 1) % stride);
          indices.push(i - stride, i, j, j, j - stride, i - stride);
        }
      }
    }
  }

  for (let i = 6; i >= 0; i--) {
    const a = (i * Math.PI) / 12;
    section(
      0.29 + 0.06 * Math.sin(a),
      0.013,
      0.66 + 0.12 * Math.cos(a),
      0.026,
      0,
    );
  }
  const heel = -0.2,
    radius = 0.14;
  const rise = height - 0.02 - radius;
  const lean = Math.atan((pivotX - heel) / rise);
  for (let i = 0; i <= 20; i++) {
    const t = i / 20,
      a = t * (Math.PI / 2 + lean);
    section(
      heel + radius * (1 - Math.sin(a)),
      0.02 + radius * (1 - Math.cos(a)),
      0.56 - 0.12 * t,
      0.04,
      a,
    );
  }
  section(pivotX, height, 0.32, 0.04, Math.PI / 2 + lean);

  const last = positions.length / 3 - stride;
  for (let i = 1; i < stride - 1; i++)
    indices.push(0, i, i + 1, last, last + i + 1, last + i);
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export function controlDesk(room: Room, [x, y, z]: Point) {
  function slab(
    finish: "obsidian" | "steel",
    bottom: number,
    top: number,
    width: number,
    depth: number,
    radius: number,
  ) {
    const edge = 0.012;
    const shape = roundedRect(
      depth - 2 * edge,
      width - 2 * edge,
      radius - edge,
    );
    const geometry = new ExtrudeGeometry(shape, {
      depth: top - bottom - 2 * edge,
      bevelSize: edge,
      bevelThickness: edge,
      bevelSegments: 3,
      curveSegments: 5,
    })
      .rotateX(-Math.PI / 2)
      .translate(x, bottom + edge, z);
    room.solidMesh(finish, mergeVertices(geometry));
  }
  slab("steel", 0, 0.05, 1.4, 0.69, 0.295);
  slab("obsidian", 0.05, 0.67, 1.43, 0.72, 0.31);
  slab("steel", 0.67, 0.705, 1.3, 0.63, 0.28);
  slab("obsidian", 0.705, desktop, BOARD_WIDTH + 0.23, 1.04, 0.15);

  // Seat the pivot 1 cm into the back of the tilted enclosure.
  const radius = 0.08;
  const offset = SCREEN_THICKNESS / 2 + radius - 0.01;
  const pivotX = -Math.cos(LAB.screenTilt) * offset;
  const pivotY = y - Math.sin(LAB.screenTilt) * offset;
  room.solidMesh(
    "aluminum",
    stand(pivotY - desktop, pivotX).translate(x, desktop, z),
  );
  const axis = (u: number): Point => [x + pivotX, pivotY, z + u];
  room.taper("steel", axis(-0.205), axis(0.205), radius, radius, 32);
  for (const side of [-1, 1]) {
    room.taper(
      "aluminum",
      axis(side * 0.205),
      axis(side * 0.21),
      0.064,
      0.061,
      32,
    );
  }
}
