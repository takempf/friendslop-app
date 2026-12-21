import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Point } from "@/world/summit/layout";

// Merge the coloured parts of each rigid assembly into one draw.
export class Assembly {
  private parts: BufferGeometry[] = [];
  part(color: string, geometry: BufferGeometry) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    const paint = new Color(color);
    const count = part.attributes.position.count;
    const colors = new Float32BufferAttribute(new Float32Array(3 * count), 3);
    for (let i = 0; i < count; i++) colors.setXYZ(i, paint.r, paint.g, paint.b);
    this.parts.push(part.setAttribute("color", colors));
  }

  block(color: string, center: Point, size: Point, tilt = 0, radius?: number) {
    const thickness = Math.min(...size);
    const box =
      !radius && thickness < 0.012
        ? new BoxGeometry(...size)
        : new RoundedBoxGeometry(
            ...size,
            radius ? 2 : 1,
            radius ?? Math.min(thickness * 0.19, 0.009),
          );
    this.part(color, box.rotateX(tilt).translate(...center));
  }

  barrel(
    color: string,
    y: number,
    z: number,
    r: number,
    length: number,
    sides = 16,
  ) {
    this.part(
      color,
      new CylinderGeometry(r, r, length, sides)
        .rotateX(Math.PI / 2)
        .translate(0, y, z),
    );
  }

  finish() {
    return mergeGeometries(this.parts);
  }
}
