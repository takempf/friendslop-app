import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  InstancedMesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import {
  mergeGeometries,
  mergeVertices,
} from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { projectUVs } from "@/level/geometry";
import {
  crateFaces,
  crateHalf,
  sheetHealth,
  type PanelState,
  type Sheet,
} from "./crate";
import { plywood, puncture } from "./plywood";
import { props, type Model } from "./PropWorld";
import { wallSheets } from "./walls";
import { limbs } from "./ragdoll";
import { drumGeometry } from "./drum";

const black = 0x22303a,
  steel = 0x99acb4,
  amber = 0xffad32,
  white = 0xeae7d5;

// CPU templates only. Each damaged shell merges its surviving faces and
// shot-specific punctures into its own disposable geometry.
const templates = new WeakMap<Sheet, BufferGeometry>();

// One dark countersink, steel washer and hex head per live fixing.
export function boltBatch(count: number) {
  const pieces = [
    [0.023, 0.001, 24, 0x3a2418],
    [0.019, 0.003, 24, 0x697076],
    [0.012, 0.008, 6, 0xb4b3a8],
    [0.006, 0.0086, 12, 0x51565a],
  ].map(([radius, length, sides, hex]) => {
    const g = new CylinderGeometry(radius, radius, length, sides)
      .rotateZ(-Math.PI / 2)
      .translate(length / 2, 0, 0);
    const colors = new Float32Array(g.attributes.position.count * 3);
    const color = new Color(hex);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    return g.setAttribute("color", new Float32BufferAttribute(colors, 3));
  });
  const bolts = new InstancedMesh(
    mergeGeometries(pieces),
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.45,
      metalness: 0.42,
    }),
    count,
  );
  bolts.name = "props:bolts";
  return bolts;
}
export function propGeometry(
  model: Model,
  panels?: PanelState[],
  singleFace?: number,
) {
  const parts: BufferGeometry[] = [];
  const [w, h, d] = props[model].size;
  function paint(g: BufferGeometry, hex: number) {
    // Keep shared vertices on repeated hardware and the rounded edges.
    const mesh = g.index ? g : mergeVertices(g);
    const color = new Color(hex),
      n = mesh.attributes.position.count;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(rgb, i * 3);
    return mesh.setAttribute("color", new Float32BufferAttribute(rgb, 3));
  }
  function add(g: BufferGeometry, hex: number, x = 0, y = 0, z = 0) {
    parts.push(paint(g, hex).translate(x, y, z));
  }
  function box(a: number, b: number, c: number, r = 0.012) {
    return r ? new RoundedBoxGeometry(a, b, c, 1, r) : new BoxGeometry(a, b, c);
  }
  const tube = (r: number, length: number) =>
    new CylinderGeometry(r, r, length, r < 0.02 ? 8 : r < 0.04 ? 14 : 24);
  function panelGeometry(face: Sheet) {
    const cached = templates.get(face);
    if (cached) return cached;
    const sheet = plywood(face).translate(0, 0, face.offset);
    const layers = [mergeVertices(sheet.applyQuaternion(face.rotation))];
    // The wall bolts are animated separately as their pins give way.
    if (!face.solid)
      for (const { x, y } of face.fasteners) {
        layers.push(
          paint(
            tube(0.0056, 0.0008)
              .rotateX(Math.PI / 2)
              .translate(x, y, crateHalf)
              .applyQuaternion(face.rotation),
            0x47332a,
          ),
          paint(
            tube(0.0045, 0.0014)
              .rotateX(Math.PI / 2)
              .translate(x, y, crateHalf)
              .applyQuaternion(face.rotation),
            steel,
          ),
        );
      }
    const geometry = layers.length === 1 ? layers[0] : mergeGeometries(layers);
    templates.set(face, geometry);
    return geometry;
  }
  switch (model) {
    case "plank":
    case "rail":
    case "decking":
    case "stopper":
    case "post": {
      const face = wallSheets[model];
      parts.push(panelGeometry(face));
      // High-visibility paint wrapped around the release timber stays
      // legible from the floor and goes away with the wood.
      if (model === "stopper") {
        for (const side of [-1, 1]) {
          for (const offset of [0.075, 0.22])
            add(
              box(w + 0.004, 0.094, d + 0.004, 0.002),
              amber,
              0,
              side * (h / 2 - offset),
            );
        }
        add(box(w + 0.004, 0.004, d + 0.004, 0), amber, 0, h / 2);
      }
      panels?.[0].hits.forEach(({ point, damage }, layer) =>
        parts.push(puncture(face, point, damage, layer)),
      );
      break;
    }
    case "crate":
      for (const [i, face] of crateFaces.entries()) {
        if (singleFace !== undefined && i !== singleFace) continue;
        const panel = panels?.[i];
        if (panel && panel.damage >= sheetHealth) continue;
        panel?.hits.forEach(({ point, damage }, layer) =>
          parts.push(puncture(face, point, damage, layer)),
        );
        parts.push(panelGeometry(face));
      }
      break;
    case "drum":
      drumGeometry(add);
      break;
    case "timber":
      add(box(w - 0.008, h, d - 0.008), 0xca8445);
      for (const s of [-1, 1]) {
        add(box(w, 0.053, d, 0.004), amber, 0, s * 0.323);
        add(box(w, 0.015, d, 0.002), black, 0, s * 0.27);
        for (const i of [-1, 0, 1])
          add(box(0.004, 0.48, 0.006, 0), 0xaf713c, s * 0.116, 0, i * 0.059);
      }
      break;
    case "shelf":
      for (let j = 0; j < 5; j++)
        add(
          box(w / 5 - 0.005, h, d),
          j % 2 ? 0xb77d46 : 0xdfa065,
          ((j - 2) * w) / 5,
        );
      for (const s of [-1, 1])
        add(box(w + 0.005, h + 0.004, 0.077), steel, 0, 0, s * 1.47);
      break;
    case "brick":
      // Two lifting sockets sit flush with the top of the precast block.
      add(box(w, h, d, 0.015), 0xfaf9f6);
      for (const s of [-1, 1]) {
        add(tube(0.032, 0.002), 0xaaa8a5, 0, h / 2, s * 0.216);
        add(tube(0.023, 0.004), 0x545453, 0, h / 2, s * 0.216);
      }
      break;
    case "pendulum":
      add(new SphereGeometry(0.638, 40, 24), 0xe49c37);
      for (const s of [-1, 1]) {
        add(
          new TorusGeometry(0.621, 0.019, 8, 40).rotateX(Math.PI / 2),
          black,
          0,
          s * 0.121,
        );
        add(tube(0.091, 0.042).rotateZ(Math.PI / 2), black, s * 0.629);
        add(tube(0.048, 0.047).rotateZ(Math.PI / 2), white, s * 0.63);
      }
      add(new TorusGeometry(0.64, 0.014, 6, 40).rotateX(Math.PI / 2), white);
      break;
    case "head":
      add(new SphereGeometry(0.155, 24, 16), white);
      add(box(0.079, 0.092, 0.25, 0.038), black, 0.128, 0.012);
      add(box(0.01, 0.014, 0.161, 0.005), amber, 0.166, 0.012);
      for (const s of [-1, 1]) {
        add(tube(0.049, 0.023).rotateX(Math.PI / 2), black, 0, 0, s * 0.15);
        add(tube(0.034, 0.01).rotateX(Math.PI / 2), steel, 0, 0, s * 0.16);
      }
      break;
    case "torso":
    case "hip":
      add(box(w, h, d, 0.079), model === "hip" ? black : amber);
      if (model === "torso") {
        for (const s of [-1, 1]) {
          add(box(0.012, 0.042, 0.382), black, s * 0.154, -0.141);
          add(tube(0.081, 0.012).rotateZ(Math.PI / 2), black, s * 0.155, 0.06);
          add(tube(0.044, 0.015).rotateZ(Math.PI / 2), white, s * 0.156, 0.06);
        }
        add(tube(0.062, 0.64).rotateX(Math.PI / 2), black, 0, 0.19);
        add(tube(0.095, 0.13), black, 0, 0.277);
        add(tube(0.125, 0.1), steel, 0, -0.259);
      }
      break;
    case "arm":
    case "leg":
    case "forearm":
    case "shin": {
      const lower = model === "forearm" || model === "shin";
      // The pins are centred on the Rapier anchors. The sleeves overlap
      // the sockets through the whole bend, even in a tight tuck.
      const pin = limbs[model].pivot - limbs[model].center;
      const shell = h * (lower ? 0.49 : 0.61);
      add(
        new CapsuleGeometry(w * 0.4, h - w * (lower ? 0.85 : 0.66), 5, 16),
        black,
      );
      add(new SphereGeometry(w * 0.51, 16, 10), black, 0, pin);
      add(tube(w * 0.31, w * 1.08).rotateX(Math.PI / 2), steel, 0, pin);
      add(tube(w * 0.17, w * 1.1).rotateX(Math.PI / 2), black, 0, pin);
      add(
        new CylinderGeometry(w * 0.505, w * 0.435, shell, 20),
        white,
        0,
        lower ? 0.035 : 0,
      );
      add(tube(w * 0.51, 0.03), amber, 0, shell / 2 + (lower ? 0.023 : -0.012));
      if (model === "forearm") {
        add(tube(0.059, 0.036), steel, 0, -0.079);
        add(box(0.137, 0.12, 0.115, 0.035), black, 0.009, -0.148);
        add(box(0.092, 0.069, 0.118, 0.02), white, 0.004, -0.142);
      } else if (model === "shin") {
        add(box(0.249, 0.092, 0.156, 0.035), black, 0.052, -0.185);
        add(box(0.241, 0.022, 0.153, 0.01), steel, 0.052, -0.23);
        add(box(0.129, 0.041, 0.146, 0.019), white, 0.1, -0.152);
      }
      break;
    }
  }
  const geometry = mergeGeometries(parts);
  return model === "brick" ? projectUVs(geometry) : geometry;
}
