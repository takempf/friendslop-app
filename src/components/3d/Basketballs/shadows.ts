import {
  Float32BufferAttribute,
  InstancedBufferGeometry,
  ShaderMaterial,
  Sphere,
  Vector3,
  type Object3D,
} from "three";
import { BALL_COUNT, BALL_RADIUS, COURT } from "@/constants/basketball";

// The ceiling panels are area lights without shadow maps. Draw all their
// soft contact shadows in one pass, including on low graphics settings.
export function createBallShadows() {
  const centers = Array.from({ length: BALL_COUNT }, () => new Vector3());
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.boundingSphere = new Sphere(
    new Vector3(COURT.x, 0, COURT.z),
    Math.hypot(COURT.halfLength, COURT.halfWidth),
  );
  geometry.instanceCount = 0;
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: { centers: { value: centers } },
    vertexShader: /* glsl */ `
      uniform vec3 centers[${BALL_COUNT}];
      varying vec2 offset;
      varying float height;
      void main() {
        vec3 ball = centers[gl_InstanceID];
        height = max(0., ball.y - ${BALL_RADIUS});
        float radius = ${BALL_RADIUS} * 1.9 + .15 * height;
        vec2 center = vec2(${COURT.x}, ${COURT.z});
        vec2 bounds = vec2(${COURT.halfLength}, ${COURT.halfWidth});
        vec2 point = ball.xz + vec2(position.x,-position.y)*radius;
        point = clamp(point,center-bounds,center+bounds);
        offset = (point-ball.xz)/radius;
        gl_Position = projectionMatrix * viewMatrix * vec4(point.x,0.,point.y,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 offset;
      varying float height;
      void main() {
        float r2 = dot(offset,offset);
        float soft = max(0.,1.-r2);
        float shade = .49 * soft*soft*soft / (1. + 1.45*height);
        float contact = .42 * exp(-12.*r2 - 15.*height);
        // Blending happens in linear light in the CRT buffer and in display
        // space on the canvas. Convert the transmitted light to match each.
        float light = 1.-shade-contact;
        float transmission = linearToOutputTexel(vec4(light*light)).r;
        gl_FragColor = vec4(0.,0.,0.,1.-transmission);
      }`,
  });
  // Read the final interpolated world matrices just before drawing. The local
  // held pose can change after Rapier has already stepped for this frame.
  function update(visuals: (Object3D | null)[]) {
    let count = 0;
    for (let i = 0; i < BALL_COUNT; i++) {
      const mesh = visuals[i];
      if (!mesh || !mesh.visible) continue;
      const p = centers[count].setFromMatrixPosition(mesh.matrixWorld);
      if (
        p.y > 0 &&
        Math.abs(p.x - COURT.x) <= COURT.halfLength &&
        Math.abs(p.z - COURT.z) <= COURT.halfWidth
      )
        count++;
    }
    geometry.instanceCount = count;
  }
  return { geometry, material, update };
}
