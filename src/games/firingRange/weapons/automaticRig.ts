import {
  type BufferGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  type Texture,
  Vector3,
} from "three";
import { GRAVITY } from "@/constants/physics";
import { WEAPONS } from "@/gameplay/equipment/weapons";

export type AutomaticParts = {
  body: BufferGeometry;
  bolt: BufferGeometry;
  trigger: BufferGeometry;
  triggerPivot: [number, number, number];
  magazine: BufferGeometry;
  distant: BufferGeometry;
} & ({ weapon: "cmp150"; finish: Texture } | { weapon: "dragon" });

// Match the pull and seat beats of GunPose and the shared seating sound.
// Use absolute times so late frames and interrupted reloads return to rest.
function magazinePull(t: number) {
  return (
    MathUtils.smoothstep(t, 0.125, 0.33) *
    (1 - MathUtils.smoothstep(t, 0.37, 0.58))
  );
}

// Sample both paths from the reload clock. A skipped release frame or a late
// network update should produce the same exchange as continuous playback.
function exchangeDragonMagazine(magazine: Mesh, spent: Mesh, t: number) {
  const release = 0.25;
  const enter = 0.39;
  const seat = 0.58;
  const clearance = 0.06;
  const flight = (t - release) * WEAPONS.dragon.reloadSeconds;
  spent.visible = flight >= 0 && flight < 0.45;
  if (spent.visible) {
    // A small upward flick starts the leftward throw. Rotate around the
    // magazine's centre while its centre follows a ballistic arc.
    spent.rotation.set(8.2 * flight, -3.8 * flight, 1.1 * flight);
    spent.position.set(0, 0.11, 0.126).applyQuaternion(spent.quaternion);
    spent.position.x -= 1.42 * flight;
    spent.position.y +=
      -0.11 - clearance + 1.03 * flight + 0.5 * GRAVITY * flight * flight;
    spent.position.z -= 0.126 + 2.6 * flight;
  }

  magazine.visible = t < release || t >= enter;
  if (t < release) {
    const pull = MathUtils.smoothstep(t, 0.15, release);
    magazine.position.set(0, -clearance * pull, 0);
    magazine.rotation.x = 0;
  } else if (t >= enter && t < seat) {
    // The replacement sweeps in from below the opposite side. Straighten
    // before entering the socket, then meet the existing seating sound.
    const remaining = (seat - t) / (seat - enter);
    const tilt = MathUtils.smoothstep(remaining, 0.25, 0.68);
    magazine.position.set(-0.075 * tilt, -0.96 * remaining ** 2, 0.24 * tilt);
    magazine.rotation.x = -0.34 * tilt;
  } else {
    magazine.position.set(0, 0, 0);
    magazine.rotation.x = 0;
  }
}

// One set of transforms per pickup. Mesh buffers and finish swatches are
// shared across the range and lab, including the single-draw distant mesh.
export function automaticRig(
  parts: AutomaticParts & { finish: Texture; color?: Texture },
  environment?: Texture,
) {
  const dragon = parts.weapon === "dragon";
  const def = WEAPONS[parts.weapon];
  const dwell = dragon ? 0.022 : 0.021;
  const closed = dragon ? 0.089 : 0.067;
  const material = new MeshStandardMaterial({
    vertexColors: true,
    map: parts.color ?? null,
    metalness: 1,
    roughnessMap: parts.finish,
    metalnessMap: parts.finish,
    bumpMap: parts.finish,
    bumpScale: dragon ? 0.14 : 0.11,
    emissive: 0xff4618,
    emissiveIntensity: 0,
    envMap: environment ?? null,
  });
  const group = new Group();
  group.name = dragon ? "Brasa Dragón" : "Vesper K32";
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
  trigger.position.set(...parts.triggerPivot);
  const bolt = piece("Bolt", parts.bolt);
  const meshPosition = new Vector3();
  const pieces = [body, magazine, trigger, bolt];
  const spent = dragon ? piece("Released magazine", parts.magazine) : null;
  if (spent) {
    spent.visible = false;
    pieces.push(spent);
  }
  return {
    group,
    pieces,
    dispose: () => material.dispose(),
    update(
      eye: Vector3,
      local: boolean,
      age: number,
      reloadAge: number,
      mineTime?: number,
    ) {
      // Keep the thrown rifle pulsing across the distance transition.
      if (dragon)
        material.emissiveIntensity =
          mineTime === undefined ? 0 : 0.45 + 0.35 * Math.sin(14 * mineTime);
      // Hysteresis keeps a resting pickup from flickering at the threshold.
      const distance = group
        .getWorldPosition(meshPosition)
        .distanceToSquared(eye);
      const near = local || distance < (body.geometry === parts.body ? 49 : 36);
      body.geometry = near ? parts.body : parts.distant;
      magazine.visible = trigger.visible = bolt.visible = near;
      if (!near) {
        if (spent) spent.visible = false;
        return;
      }
      const cycle =
        MathUtils.smoothstep(age, 0, 0.016) *
        (1 - MathUtils.smoothstep(age, dwell, closed));
      const t = reloadAge / def.reloadSeconds;
      if (spent) {
        bolt.position.z = 0.042 * cycle;
        trigger.rotation.x = -0.21 * cycle;
        // Only observers see the exchange. A loose magazine must never
        // arc back into the player's view while the rifle is lowered.
        exchangeDragonMagazine(magazine, spent, local ? -1 : t);
      } else {
        bolt.position.z = 0.022 * cycle;
        trigger.rotation.x = -0.216 * cycle;
        const y = -0.192 * magazinePull(t);
        magazine.position.set(0, y, -0.355 * y);
      }
    },
  };
}
