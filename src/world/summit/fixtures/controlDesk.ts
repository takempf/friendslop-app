import { type BufferGeometry, ExtrudeGeometry, Vector3 } from "three";
import {
  mergeGeometries,
  mergeVertices,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { screenMount } from "@/assets/models/sceneModels";
import { roundedRect } from "@/gameplay/interactions/boardHousing";
import { SCREEN_THICKNESS, BOARD_WIDTH } from "@/constants/basketball";
import { LAB } from "@/constants/lab";
import type { Point, Room } from "@/world/summit/layout";

const desktop = 0.77;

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

  screenStand(room, [x, y, z], desktop);
}

export function screenStand(
  room: Room,
  [x, y, z]: Point,
  height: number,
  front = false,
) {
  // Work in the desk frame (+Z towards the player). The Blender ring origin
  // is the hinge pin, 95 mm off the pad and 266 mm from the ring centre.
  const offset = 0.095,
    reach = 0.266;
  const bottom = new Vector3(0, offset, -reach);
  const top = new Vector3(
    0,
    -reach,
    -offset - SCREEN_THICKNESS / 2,
  ).applyAxisAngle(new Vector3(1, 0, 0), -LAB.screenTilt);
  top.y += y - height;
  const axis = top.clone().sub(bottom);
  const length = axis.length();
  const lean = Math.atan2(axis.z, axis.y);
  const middle = bottom.clone().lerp(top, 0.5);

  function at(part: BufferGeometry, pivot: Vector3, angle: number) {
    return part
      .clone()
      .rotateX(angle)
      .translate(...pivot.toArray());
  }
  function rings(part: BufferGeometry) {
    return [at(part, bottom, 0), at(part, top, -Math.PI / 2 - LAB.screenTilt)];
  }
  function assemble(parts: BufferGeometry[]) {
    return mergeGeometries(parts)
      .rotateY(front ? 0 : Math.PI / 2)
      .translate(x, height, z);
  }

  // Only the 100 mm straight stock changes length. Its ends slide into
  // the fork and the bearing, keeping both hinges and the swivel round.
  const { Ring, Fork, Shaft, Swivel, RingProxy } = screenMount;
  const socket = 0.127,
    bearing = 0.021;
  const half = length / 2 - socket - bearing;
  const parts = rings(Ring);
  for (const [pivot, angle] of [
    [bottom, lean],
    [top, lean + Math.PI],
  ] as const) {
    parts.push(
      at(Fork, pivot, angle),
      Shaft.clone()
        .scale(1, half / 0.1, 1)
        .translate(0, socket, 0)
        .rotateX(angle)
        .translate(...pivot.toArray()),
      at(Swivel, middle, angle),
    );
  }

  const coarse = assemble([
    ...rings(RingProxy),
    Shaft.clone()
      .scale(1, length / 0.1, 1)
      .rotateX(lean)
      .translate(...bottom.toArray()),
  ]);
  room.solidMesh("graphite", assemble(parts), 0.5, coarse);
}
