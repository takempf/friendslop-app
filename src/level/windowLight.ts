import {
  Box3,
  MeshStandardMaterial,
  Vector3,
  type DirectionalLight,
  type Material,
  type Mesh,
} from "three";
import { COURT } from "@/constants/basketball";
import { LAB } from "@/constants/lab";
import { RANGE } from "@/constants/range";
import { gates } from "./fixtures";
import { rooms } from "./layout";
import { glazing } from "./visibility";

// Every beam that can light an interior crosses a pane. Orthographic
// projection gives the pane and every point on that beam the same shadow UV.
// Fit all panes for every sun angle, with depth for both long wings.
const bounds = glazing.reduce((box, pane) => box.union(pane), new Box3());
const daylightCenter = bounds.getCenter(new Vector3());
const daylightRadius =
  Math.ceil(bounds.getSize(new Vector3()).length() / 2) + 1;
export const daylightDistance =
  Math.ceil(
    Math.max(
      ...rooms.map(({ floor, ceiling }) => {
        const [x, y, z] = floor.center,
          [w, h, d] = floor.size;
        return Math.hypot(
          Math.abs(x - daylightCenter.x) + w / 2,
          Math.max(ceiling - daylightCenter.y, daylightCenter.y - y + h / 2),
          Math.abs(z - daylightCenter.z) + d / 2,
        );
      }),
    ),
  ) + 2;

export function configureDaylightShadow(light: DirectionalLight) {
  light.target.position.copy(daylightCenter);
  const { shadow } = light;
  Object.assign(shadow.camera, {
    left: -daylightRadius,
    right: daylightRadius,
    top: daylightRadius,
    bottom: -daylightRadius,
    near: 1,
    far: 2 * daylightDistance,
  });
  shadow.camera.updateProjectionMatrix();
  // Keep the depth offset in world units as the facility grows.
  shadow.bias = -0.0176 / (shadow.camera.far - shadow.camera.near);
  shadow.normalBias = 0.035;
  shadow.needsUpdate = true;
}

const glslFloat = (value: number) => value.toFixed(4);
function aperture(
  center: number,
  halfWidth: number,
  height: number,
  plane: number,
) {
  return `vec4(${[center - halfWidth, center + halfWidth, height, plane].map(glslFloat).join(",")})`;
}
function gate(key: keyof typeof gates) {
  const {
    center: [x, , z],
    width,
    clearance,
  } = gates[key];
  return key === "lab"
    ? aperture(z, width / 2, clearance, x)
    : aperture(x, width / 2, clearance, z);
}
// Other wings can obscure the sky through the short court window.
const wings = rooms
  .filter((room) => room.zone !== "court")
  .flatMap((room) =>
    room.slabs.map(({ center: [x, , z], size: [w, , d] }) => {
      const extents = [x - w / 2, z - d / 2, x + w / 2, z + d / 2].map(
        glslFloat,
      );
      return `hitsWing(p, ray, vec4(${extents.join(",")}), ${glslFloat(room.ceiling)})`;
    }),
  )
  .join("\n          || ");
const paneTests = glazing
  .map((pane) => {
    const { x, z } = pane.getCenter(new Vector3());
    const { x: w, z: d } = pane.getSize(new Vector3());
    if (w < d) {
      const east = aperture(z, d / 2, pane.max.y, x);
      return `(ray.x > 0. && (!inCourt || crossesCourt) && through(p.zyx, ray.zyx, ${east}))`;
    }
    const window = aperture(x, w / 2, pane.max.y, z);
    if (z < COURT.z)
      return `(inCourt && ray.z < 0. && through(p, ray, ${window}))`;
    return `(ray.z > 0. && (inCourt || crossesCourt) && through(p, ray, ${window}))`;
  })
  .join("\n        || ");

// Split the rooms in the gap between their walls. Reconstructing world
// position from view space can round either way on the west goal face,
// and the fluted recesses extend beyond that face even without rounding.
const courtLabDivider = (COURT.x - COURT.halfLength + LAB.hall) / 2;

// A shadow lookup outside its map defaults to fully lit. Test the path
// independently so turning shadows off also keeps the building opaque.
// Swizzle X and Z for the east window and the lab's west-facing passage.
const daylight = /* glsl */ `
  bool onCourt(vec3 p) {
    return p.z >= ${glslFloat(gates.court.center[2])} && p.x >= ${glslFloat(courtLabDivider)};
  }
  bool insideLab(vec3 p) {
    return p.x < ${glslFloat(LAB.hall)} ||
      (p.x < ${glslFloat(LAB.entrance)} && p.z > ${glslFloat(RANGE.entrance)} && !onCourt(p));
  }

  #if NUM_DIR_LIGHTS > 0
    bool through(vec3 p, vec3 ray, vec4 opening) {
      if (abs(ray.z) < 1e-5) return false;
      float t = (opening.w - p.z) / ray.z;
      vec2 hit = p.xy + t * ray.xy;
      return t > 0. && hit.x >= opening.x && hit.x <= opening.y
        && hit.y >= 0. && hit.y <= opening.z;
    }

    bool hitsWing(vec3 p, vec3 ray, vec4 footprint, float height) {
      vec2 inv = 1. / vec2(abs(ray.x) < 1e-5 ? 1e-5 : ray.x, ray.z);
      vec2 a = (footprint.xy - p.xz) * inv;
      vec2 b = (footprint.zw - p.xz) * inv;
      vec2 nearEdge = min(a, b), farEdge = max(a, b);
      float t = max(nearEdge.x, nearEdge.y);
      return t > 0. && t <= min(farEdge.x, farEdge.y) && p.y + ray.y * t <= height;
    }

    bool seesDaylight(vec3 p, vec3 ray) {
      if (p.y >= ${glslFloat(bounds.max.y)}) return false;
      bool inCourt = onCourt(p);

      if (insideLab(p)) {
        if (ray.x <= 0. || !through(p.zyx, ray.zyx, ${gate("lab")})) return false;
        if (p.x < ${glslFloat(LAB.hall)} &&
            !through(p.zyx, ray.zyx, ${aperture(LAB.z, LAB.entryHalfWidth, LAB.ceiling, LAB.hall)})) return false;
      } else if (p.z < ${glslFloat(RANGE.entrance)}) {
        if (ray.z <= 0. || !through(p, ray, ${gate("range")})) return false;
      }

      bool crossesCourt = through(p, ray, ${gate("court")});
      if (inCourt && ray.z < -1e-5 && !crossesCourt) {
        if (${wings}) return false;
      }
      return ${paneTests};
    }

    void indoorDaylight(const in DirectionalLight lamp, out IncidentLight incident) {
      getDirectionalLightInfo(lamp, incident);
      vec3 p = cameraPosition - vViewPosition * mat3(viewMatrix);
      vec3 ray = incident.direction * mat3(viewMatrix);
      if (!seesDaylight(p, ray)) {
        incident.visible = false;
        incident.color = vec3(0.);
      }
    }
    #define getDirectionalLightInfo indoorDaylight
  #endif
`;

// The one outdoor hemisphere also scales floor and avatar reflections.
// Fade it into neutral panel bounce over the first few metres beyond a gate.
// Keep the local light in scope for those reflections as well as the BRDF.
const ambient = /* glsl */ `
  #if NUM_HEMI_LIGHTS == 1
    vec3 surfacePoint = cameraPosition - vViewPosition * mat3(viewMatrix);
    float depthInside = insideLab(surfacePoint)
      ? ${glslFloat(LAB.entrance)} - surfacePoint.x
      : ${glslFloat(RANGE.entrance)} - surfacePoint.z;
    float enclosure = smoothstep(0., 7., depthInside);
    vec3 bounce = vec3(1.22, 1.26, 1.30);
    HemisphereLight roomFill[1];
    roomFill[0] = hemisphereLights[0];
    roomFill[0].skyColor = mix(roomFill[0].skyColor, bounce, enclosure);
    roomFill[0].groundColor = mix(roomFill[0].groundColor, .7 * bounce, enclosure);
    #define hemisphereLights roomFill
  #endif
`;

const treated = new WeakSet<Material>();

// Standard/physical meshes belong to the facility. The outdoor landscape
// uses Lambert materials and the sky and glazing have their own shaders.
export function applyWindowLight(mesh: Mesh) {
  if (Array.isArray(mesh.material)) {
    for (const material of mesh.material) applyMaterial(mesh, material);
  } else applyMaterial(mesh, mesh.material);
}

function applyMaterial(mesh: Mesh, material: Material) {
  if (!(material instanceof MeshStandardMaterial)) return;
  mesh.receiveShadow = true;
  if (treated.has(material)) return;
  treated.add(material);
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-window-light";
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <lights_pars_begin>",
        "#include <lights_pars_begin>\n" + daylight,
      )
      .replace(
        "#include <lights_fragment_begin>",
        ambient + "\n#include <lights_fragment_begin>",
      );
  };
  material.needsUpdate = true;
}
