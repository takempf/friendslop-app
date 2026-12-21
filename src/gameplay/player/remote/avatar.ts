import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector2,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { applyPanelLighting } from "@/world/summit/lighting/lighting";
import {
  reflectionQuality,
  roomProjection,
  type RoomProbe,
} from "@/world/summit/materials/reflections";
import type { Zone } from "@/world/summit/layout";
import { inLab } from "@/constants/lab";
import { RANGE } from "@/constants/range";
import { COURT } from "@/constants/basketball";
import { getPlayerColor, getPlayerEmoji } from "@/utils/colors";
import { getEmojiTexture } from "@/utils/emojiTexture";

// Revolve the cladding inside the existing 0.3 m capsule. Profiles run
// bottom to top. The third coordinate shades recesses between panels.
function turn(rows: [number, number, number?][], tint = "#ffffff") {
  const g = new LatheGeometry(
    rows.map(([r, y]) => new Vector2(r, y)),
    32,
  );
  return shade(g, tint, (i) => rows[i % rows.length][2] ?? 1);
}

function shade(
  g: BufferGeometry,
  tint: string,
  gain: (index: number) => number = () => 1,
) {
  const color = new Color(tint);
  const count = g.attributes.position.count;
  const shades = new Float32BufferAttribute(new Float32Array(3 * count), 3);
  for (let i = 0; i < count; i++) {
    const s = gain(i);
    shades.setXYZ(i, color.r * s, color.g * s, color.b * s);
  }
  return g.setAttribute("color", shades);
}

function bearing(side: number, r: number, d: number, x: number, color: string) {
  return shade(
    new CylinderGeometry(r, r, d, 24)
      .rotateZ(Math.PI / 2)
      .translate(side * x, 0.682, 0),
    color,
  );
}

// Shared geometry keeps the shell and all inset hardware to two opaque
// draws per player. Only the painted surfaces pick up the player colour.
const shell = mergeGeometries([
  turn([
    [0.218, -0.87, 0.5],
    [0.239, -0.86, 0.68],
    [0.263, -0.822],
    [0.278, -0.77],
    [0.28, -0.73],
    [0.28, -0.697],
    [0.276, -0.692, 0.7],
    [0.26, -0.692, 0.5],
  ]),
  turn([
    [0.26, -0.681, 0.42],
    [0.277, -0.681, 0.7],
    [0.28, -0.676],
    [0.28, -0.62],
    [0.27, -0.28],
    [0.27, 0.086],
    [0.286, 0.27],
    [0.286, 0.353],
    [0.28, 0.389],
    [0.261, 0.41],
    [0.228, 0.416, 0.55],
  ]),
  turn([
    [0.219, 0.454, 0.46],
    [0.254, 0.459, 0.8],
    [0.28, 0.48],
    [0.285, 0.5],
    [0.28, 0.507, 0.85],
  ]),
  turn([
    [0.274, 0.852, 0.74],
    [0.279, 0.86],
    [0.267, 0.884],
    [0.233, 0.925],
    [0.185, 0.959],
    [0.114, 0.986],
    [0.053, 0.997],
    [0, 1],
  ]),
  ...[-1, 1].map((s) => bearing(s, 0.071, 0.012, 0.304, "#ffffff")),
]);

const trim: BufferGeometry[] = [
  // Moulded bumper, isolation gasket, then an anodised collar.
  turn(
    [
      [0, -0.998, 0.28],
      [0.11, -0.998, 0.36],
      [0.169, -0.957, 0.64],
      [0.214, -0.904],
      [0.236, -0.862],
      [0.227, -0.855],
    ],
    "#252e39",
  ),
  turn(
    [
      [0.277, -0.702],
      [0.277, -0.677],
    ],
    "#1c2330",
  ),
  turn(
    [
      [0.249, 0.4],
      [0.249, 0.412],
      [0.24, 0.417, 0.5],
      [0.24, 0.46, 0.5],
      [0.25, 0.463],
    ],
    "#151925",
  ),
  turn(
    [
      [0.244, 0.422],
      [0.253, 0.426],
      [0.253, 0.438],
      [0.245, 0.442],
    ],
    "#b5c0c8",
  ),
  // Smoked wraparound display and thin bright edges on the two seals.
  turn(
    [
      [0.277, 0.496],
      [0.288, 0.506],
      [0.294, 0.536],
      [0.294, 0.826],
      [0.288, 0.845],
      [0.274, 0.862],
    ],
    "#101724",
  ),
  turn(
    [
      [0.285, 0.51],
      [0.29, 0.514],
      [0.29, 0.519],
    ],
    "#8298ac",
  ),
  turn(
    [
      [0.29, 0.839],
      [0.29, 0.845],
      [0.284, 0.85],
    ],
    "#8298ac",
  ),
];
for (const s of [-1, 1]) {
  trim.push(
    bearing(s, 0.1, 0.019, 0.286, "#171e29"),
    bearing(s, 0.086, 0.009, 0.298, "#9caab6"),
  );
}
// Recessed horizontal speaker slots follow the front curvature.
for (let i = 0; i < 5; i++) {
  const y = 0.311 - 0.018 * i;
  const arc = 0.67 - 0.045 * i;
  trim.push(
    shade(
      new CylinderGeometry(
        0.287,
        0.287,
        0.007,
        12,
        1,
        true,
        Math.PI - arc / 2,
        arc,
      ).translate(0, y, 0),
      "#18212c",
    ),
  );
}
const hardware = mergeGeometries(trim);
const screen = new CylinderGeometry(
  0.296,
  0.296,
  0.36,
  24,
  1,
  true,
  Math.PI - 0.72,
  1.44,
).translate(0, 0.681, 0);

export type Probes = Record<Zone, RoomProbe>;

// Use the same box-projected room as the floor and windows. Keep a
// per-player binding so two people can stand on opposite sides of a gate.
function reflectionBinding(probe: RoomProbe) {
  const { roomCenter, roomExtent, roomAtlas } = probe.uniforms;
  return {
    roomCenter: { ...roomCenter },
    roomExtent: { ...roomExtent },
    roomAtlas: { ...roomAtlas },
  };
}

export function createAvatar(
  colorIndex: number,
  emojiIndex: number,
  probe: RoomProbe,
) {
  const paint = new MeshStandardMaterial({
    color: getPlayerColor(colorIndex),
    roughness: 0.33,
    metalness: 0.14,
    vertexColors: true,
  });
  const bezel = new MeshStandardMaterial({
    roughness: 0.24,
    metalness: 0.36,
    vertexColors: true,
  });
  // The same ceiling and score lights as the room, sampled per vertex.
  const uniforms = reflectionBinding(probe);
  paint.onBeforeCompile = bezel.onBeforeCompile = (shader) => {
    applyPanelLighting(shader);
    Object.assign(shader.uniforms, uniforms, { reflectionQuality });
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\n" + roomProjection)
      .replace(
        "#include <opaque_fragment>",
        /* glsl */ `
        if(reflectionQuality>=2.){
        vec3 eye = normalize(vViewPosition);
        vec3 ray = inverseTransformDirection(reflect(-eye,normal),viewMatrix);
        vec3 origin = cameraPosition - vViewPosition * mat3(viewMatrix);
        vec3 hit = roomHit(origin,ray,.025);
        vec4 wall = textureLod(roomAtlas,hit.xy,roughness*10.);
        vec3 light = mix(vec3(.52,.74,.94),wall.rgb,smoothstep(.25,1.,wall.a));
        if (hit.x > 2./3. && hit.y > .5) light = vec3(.24,.22,.21);
        #if NUM_HEMI_LIGHTS > 0
          light *= clamp(hemisphereLights[0].skyColor.g,.35,1.6);
        #endif
        float grazing = pow(1.-clamp(dot(eye,normal),0.,1.),4.);
        vec3 reflectance = mix(vec3(.075),diffuseColor.rgb,metalness);
        outgoingLight += light*mix(reflectance,vec3(.42),grazing)*(1.-roughnessFactor);
        }
        #include <opaque_fragment>
      `,
      );
  };
  const body = new Mesh(shell, paint);
  const fittings = new Mesh(hardware, bezel);
  body.castShadow =
    body.receiveShadow =
    fittings.castShadow =
    fittings.receiveShadow =
      true;
  const face = new Mesh(
    screen,
    new MeshBasicMaterial({
      map: getEmojiTexture(getPlayerEmoji(emojiIndex)),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  body.add(fittings, face);
  body.userData.colorIndex = colorIndex;
  body.userData.emojiIndex = emojiIndex;
  return { body, face, uniforms };
}

export type Avatar = ReturnType<typeof createAvatar>;

export function updateAvatar(
  { body, face, uniforms }: Avatar,
  colorIndex: number,
  emojiIndex: number,
  probes: Probes,
) {
  const z = body.position.z;
  const room = inLab(body.position)
    ? probes.lab
    : z < RANGE.entrance
      ? probes.range
      : z > COURT.entryZ
        ? probes.court
        : probes.atrium;
  uniforms.roomCenter.value = room.uniforms.roomCenter.value;
  uniforms.roomExtent.value = room.uniforms.roomExtent.value;
  uniforms.roomAtlas.value = room.uniforms.roomAtlas.value;
  if (body.userData.colorIndex !== colorIndex) {
    body.userData.colorIndex = colorIndex;
    body.material.color.set(getPlayerColor(colorIndex));
  }
  if (body.userData.emojiIndex !== emojiIndex) {
    body.userData.emojiIndex = emojiIndex;
    face.material.map = getEmojiTexture(getPlayerEmoji(emojiIndex));
  }
}
