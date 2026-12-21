import {
  CylinderGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from "three";
import { loadModel } from "@/engine/rendering/loadModel";
import url from "@/assets/models/characters/Courier.glb?url";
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

const { Shell: shell, Hardware: hardware } = await loadModel(
  url,
  "Shell",
  "Hardware",
);
// The emoji stays on a separate curved screen and can change during play.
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
