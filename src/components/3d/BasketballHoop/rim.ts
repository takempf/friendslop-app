import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Path,
  Shape,
  TorusGeometry,
  Vector2,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  mergeGeometries,
  mergeVertices,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  NET_ANCHOR_DROP,
  NET_LOOPS,
  RIM_BOLTS,
  RIM_BRACKET_LENGTH,
  RIM_CENTERLINE,
  RIM_RADIUS,
  RIM_ROD_RADIUS,
} from "@/constants/basketball";

// Local +Z runs from the ring centre towards the board at either end.
// The specified diameter is the clear bore. Y=0 is the top of the rod.
const face = RIM_RADIUS + RIM_BRACKET_LENGTH;
const pivot = face - 0.043;
const saddleLength = face - 0.011 - RIM_CENTERLINE;
const ring = new TorusGeometry(RIM_CENTERLINE, RIM_ROD_RADIUS, 12, 80)
  .rotateX(-Math.PI / 2)
  .translate(0, -RIM_ROD_RADIUS, 0);
export const ringCollider: [Float32Array, Uint32Array] = [
  new Float32Array(ring.attributes.position.array),
  new Uint32Array(ring.index!.array),
];

function batch(parts: BufferGeometry[]) {
  return mergeGeometries(parts.map((g) => (g.index ? g : mergeVertices(g))));
}

// A rolled flat strap is welded under the back arc of the rod. Its ends
// taper out so the front of the hoop retains a single, fine silhouette.
function strap() {
  const arc = Math.PI * 0.84;
  // Leave room for the hooks on the inside of the reinforcement.
  const radius = RIM_CENTERLINE + 0.004;
  const top = -2 * RIM_ROD_RADIUS + 0.002;
  const band = new LatheGeometry(
    [
      new Vector2(radius + 0.002, top),
      new Vector2(radius + 0.003, top - 0.001),
      new Vector2(radius + 0.003, top - 0.017),
      new Vector2(radius + 0.002, top - 0.018),
      new Vector2(radius - 0.001, top - 0.018),
      new Vector2(radius - 0.001, top),
      new Vector2(radius + 0.002, top),
    ].reverse(),
    40,
    -arc / 2,
    arc,
  );
  const { position, uv } = band.attributes;
  for (let i = 0; i < position.count; i++) {
    const t = uv.getX(i);
    const drop = Math.min(1, t * 6, (1 - t) * 6);
    position.setY(i, top + (position.getY(i) - top) * drop);
  }
  band.computeVertexNormals();
  return band;
}

// The two pressed side plates carry the pivot. Cut the slot through both
// skins, including the return around its edge, so it reads from below.
function cheek(side: number) {
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.lineTo(saddleLength, 0);
  shape.lineTo(saddleLength, -0.047);
  shape.lineTo(0.085, -0.047);
  shape.lineTo(0, -0.016);
  shape.closePath();
  const slot = new Path();
  slot.absarc(0.038, -0.013, 0.004, Math.PI / 2, Math.PI * 1.5);
  slot.absarc(0.071, -0.013, 0.004, -Math.PI / 2, Math.PI / 2);
  shape.holes.push(slot);
  return new ExtrudeGeometry(shape, {
    depth: 0.003,
    bevelThickness: 0.00065,
    bevelSize: 0.00065,
    bevelSegments: 1,
    curveSegments: 5,
  })
    .rotateY(-Math.PI / 2)
    .translate(side * 0.042 + 0.0015, -0.009, RIM_CENTERLINE);
}

function enamel() {
  const parts: BufferGeometry[] = [
    ring,
    strap(),
    cheek(1),
    cheek(-1),
    new RoundedBoxGeometry(
      0.094,
      0.005,
      saddleLength + 0.003,
      1,
      0.0015,
    ).translate(0, -0.007, RIM_CENTERLINE + saddleLength / 2),
    new CylinderGeometry(0.014, 0.014, 0.093, 20)
      .rotateZ(Math.PI / 2)
      .translate(0, -0.035, pivot),
    new RoundedBoxGeometry(0.17, 0.132, 0.007, 1, 0.0025).translate(
      0,
      -0.015,
      face - 0.0075,
    ),
  ];
  // Wire eyes sit in tangent planes at the twelve pinned knots.
  for (let i = 0; i < NET_LOOPS; i++) {
    parts.push(
      new TorusGeometry(0.01, 0.0024, 6, 12)
        .translate(0, 0.01 - NET_ANCHOR_DROP, RIM_CENTERLINE)
        .rotateY((i * Math.PI * 2) / NET_LOOPS),
    );
  }
  // The folded steel shades its own underside even with shadows disabled.
  // Bake this once so the two hoops can use the ordinary enamel material.
  const geometry = batch(parts);
  const { position, normal } = geometry.attributes;
  const colors = new Float32BufferAttribute(
    new Float32Array(position.count * 3),
    3,
  );
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i);
    const inner = y < -0.009 && z > RIM_CENTERLINE && Math.abs(x) < 0.042;
    const occlusion = inner ? 0.43 : 1;
    const gain = occlusion * (1 + 0.34 * Math.min(0, normal.getY(i)));
    colors.setXYZ(i, gain, gain, gain);
  }
  return geometry.setAttribute("color", colors);
}

function hardware() {
  const parts: BufferGeometry[] = [];
  function add(geometry: BufferGeometry, finish: string) {
    const color = new Color(finish);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    parts.push(geometry);
  }
  // Isolation pad, hinge pin, and socket heads seated on washers.
  add(
    new RoundedBoxGeometry(0.177, 0.137, 0.004, 1, 0.0015).translate(
      0,
      -0.015,
      face - 0.002,
    ),
    "#232630",
  );
  // Fixed lugs bridge the mounting plate to the cross-pin between the cheeks.
  for (const side of [-1, 1]) {
    add(
      new RoundedBoxGeometry(0.007, 0.031, 0.041, 1, 0.002).translate(
        side * 0.032,
        -0.035,
        pivot + 0.012,
      ),
      "#454854",
    );
  }
  add(
    new CylinderGeometry(0.008, 0.008, 0.1, 16)
      .rotateZ(Math.PI / 2)
      .translate(0, -0.035, pivot),
    "#bdc6cb",
  );
  for (const side of [-1, 1]) {
    add(
      new CylinderGeometry(0.004, 0.004, 0.001, 6)
        .rotateZ(Math.PI / 2)
        .translate(side * 0.0505, -0.035, pivot),
      "#373940",
    );
  }
  for (const { across, height } of RIM_BOLTS) {
    const bolt = (r: number, z: number, depth: number, sides: number) =>
      new CylinderGeometry(r, r, depth, sides)
        .rotateX(Math.PI / 2)
        .translate(across, height, face - z);
    add(bolt(0.0105, 0.012, 0.002, 16), "#777d83");
    add(bolt(0.0075, 0.016, 0.006, 6), "#d5d8da");
    add(bolt(0.0035, 0.0193, 0.0006, 6), "#242831");
  }
  return batch(parts);
}

// Share the two finishes across both ends, independent of the collision mesh.
export const rimEnamel = enamel();
export const rimHardware = hardware();
