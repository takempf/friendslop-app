import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  type Texture,
  Vector3,
} from "three";
import asset from "@/assets/models/weapons/vesper.bin?url&inline";
import { WEAPONS } from "@/gameplay/equipment/weapons";

const triggerPivot: [number, number, number] = [0, -0.034, -0.047];

// Expand the Blender swatches once per shared kit. R stores height, G polish
// variation around the original roughness, B the original metalness.
function surfaceMap(swatches: Uint8Array) {
  const width = 256,
    rows = 96,
    height = rows * (swatches.length / 2);
  const pixels = new Uint8Array(width * height * 4);
  let seed = 32;
  function noise() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  }
  const columns = width / 32 + 1;
  const polish = Float32Array.from(
    { length: columns * (height / 16 + 1) },
    noise,
  );
  for (let y = 0; y < height; y++) {
    const band = Math.floor(y / rows) * 2;
    const rough = swatches[band],
      metal = swatches[band + 1];
    const brush = metal > 128 ? noise() : 0;
    const grain = metal < 45 ? 72 : 32;
    const row = Math.floor(y / 16) * columns;
    const sample = (i: number) =>
      MathUtils.lerp(polish[row + i], polish[row + i + columns], (y % 16) / 16);
    let a = 0,
      b = sample(0);
    for (let x = 0; x < width; x++) {
      // Short streaks run along the stock. A slow change in polish breaks
      // up broad reflections without mottling the base colour.
      if (x % 32 === 0) {
        a = b;
        b = sample(x / 32 + 1);
      }
      const wave = MathUtils.lerp(a, b, (x % 32) / 32);
      const streak = brush * (0.6 + wave);
      const fleck = noise();
      const i = (y * width + x) * 4;
      pixels[i] = 128 + grain * fleck + 22 * streak + 42 * wave;
      pixels[i + 1] = MathUtils.clamp(
        rough + 14 * fleck + 24 * streak + 23 * wave,
        0,
        255,
      );
      pixels[i + 2] = metal;
      pixels[i + 3] = 255;
    }
  }
  const map = new DataTexture(pixels, width, height);
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

// scripts/export-vesper.py bakes the Blender modifiers, swatches and local
// axes. Load synchronously so Rapier gets the final bounds on the first tick.
export function cmpParts() {
  const raw = atob(asset.slice(asset.indexOf(",") + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
  const data = new DataView(bytes.buffer);
  const count = data.getUint32(0, true);
  const swatches = new Uint8Array(count * 2);
  const palette = new Float32Array(count * 3);
  let offset = 4;
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 3; j++)
      palette[i * 3 + j] = data.getFloat32(offset + j * 4, true);
    swatches.set(bytes.subarray(offset + 12, offset + 14), i * 2);
    offset += 14;
  }
  const finish = surfaceMap(swatches);

  function readMesh() {
    const vertices = data.getUint32(offset, true);
    const indices = data.getUint32(offset + 4, true);
    offset += 8;
    const positions = new Float32Array(vertices * 3);
    const normals = new Int8Array(vertices * 3);
    const colors = new Float32Array(vertices * 3);
    const uv = new Float32Array(vertices * 2);
    for (let i = 0; i < vertices; i++, offset += 10) {
      const swatch = bytes[offset + 9];
      for (let j = 0; j < 3; j++) {
        positions[i * 3 + j] = data.getInt16(offset + 2 * j, true) / 100000;
        normals[i * 3 + j] = data.getInt8(offset + 6 + j);
        colors[i * 3 + j] = palette[swatch * 3 + j];
      }
      // One oblique projection in the rest pose keeps the grain continuous
      // around the vaulted cover and attached to the animated parts.
      const x = positions[i * 3],
        y = positions[i * 3 + 1],
        z = positions[i * 3 + 2];
      uv[i * 2] = 0.59 + 1.65 * z + 0.5 * x;
      uv[i * 2 + 1] = (swatch + 0.65 + 2.55 * y - 3 * x) / count;
    }
    const mesh = new BufferGeometry();
    mesh.setAttribute("position", new BufferAttribute(positions, 3));
    mesh.setAttribute("normal", new BufferAttribute(normals, 3, true));
    mesh.setAttribute("color", new BufferAttribute(colors, 3));
    mesh.setAttribute("uv", new BufferAttribute(uv, 2));
    mesh.setIndex(
      new BufferAttribute(new Uint16Array(bytes.buffer, offset, indices), 1),
    );
    offset += indices * 2;
    return mesh;
  }
  return {
    finish,
    body: readMesh(),
    magazine: readMesh(),
    bolt: readMesh(),
    trigger: readMesh().translate(0, -triggerPivot[1], -triggerPivot[2]),
    distant: readMesh(),
  };
}

// Match the short return stroke and the pull and seat beats of GunPose.
// Sample absolute times so a skipped frame can't leave a part behind.
function cmpCycle(age: number) {
  if (age < 0 || age >= WEAPONS.cmp150.interval) return 0;
  return (
    MathUtils.smoothstep(age, 0, 0.016) *
    (1 - MathUtils.smoothstep(age, 0.021, 0.067))
  );
}

function magazineTravel(age: number, out: Vector3) {
  const t = age / WEAPONS.cmp150.reloadSeconds;
  const pull =
    MathUtils.smoothstep(t, 0.125, 0.33) *
    (1 - MathUtils.smoothstep(t, 0.37, 0.58));
  const y = -0.192 * pull;
  return out.set(0, y, -0.355 * y);
}

// One set of transforms per pickup. Mesh buffers and finish swatches are
// shared across the range and lab, including the single-draw distant mesh.
export function cmpRig(
  parts: ReturnType<typeof cmpParts>,
  environment?: Texture,
) {
  const material = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 1,
    roughnessMap: parts.finish,
    metalnessMap: parts.finish,
    bumpMap: parts.finish,
    bumpScale: 0.11,
    envMap: environment ?? null,
  });
  const group = new Group();
  group.name = "Vesper K32";
  function piece(name: string, geometry: BufferGeometry) {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  }
  const body = piece("Receiver", parts.body);
  const magazine = piece("Magazine", parts.magazine);
  const trigger = piece("Trigger", parts.trigger);
  trigger.position.set(...triggerPivot);
  const bolt = piece("Bolt", parts.bolt);
  const meshPosition = new Vector3();
  const pieces = [body, magazine, trigger, bolt];
  return {
    group,
    pieces,
    dispose: () => material.dispose(),
    update(eye: Vector3, held: boolean, age: number, reloadAge: number) {
      // Hysteresis keeps a resting pickup from flickering at the threshold.
      const distance = group
        .getWorldPosition(meshPosition)
        .distanceToSquared(eye);
      const near = held || distance < (magazine.visible ? 49 : 36);
      body.geometry = near ? parts.body : parts.distant;
      magazine.visible = trigger.visible = bolt.visible = near;
      if (!near) return;
      const cycle = cmpCycle(age);
      bolt.position.z = 0.022 * cycle;
      trigger.rotation.x = -0.216 * cycle;
      magazineTravel(reloadAge, magazine.position);
    },
  };
}
