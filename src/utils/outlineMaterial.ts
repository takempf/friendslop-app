import * as THREE from "three";

// Vertex shader: expands back-faces by a fixed number of screen-space pixels.
// Multiplying the NDC offset by clipPos.w undoes the perspective divide so the
// expansion is constant in pixels regardless of camera distance.
const outlineVert = /* glsl */ `
  uniform vec2 resolution;
  uniform float outlineWidth;
  void main() {
    vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec3 viewNormal = normalize(normalMatrix * normal);
    vec2 screenNormal = normalize(vec2(
      projectionMatrix[0][0] * viewNormal.x,
      projectionMatrix[1][1] * viewNormal.y
    ));
    clipPos.xy += screenNormal * (outlineWidth * 2.0 / resolution) * clipPos.w;
    gl_Position = clipPos;
  }
`;

const outlineFrag = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  void main() {
    gl_FragColor = vec4(color, opacity);
  }
`;

// Smooth, convex items can expand their back faces directly. Complex
// silhouettes use the same widths and colors with a depth mask instead.
export const outlineWidth = 5;
export const strokeWidth = 6.5;
const resolution = new THREE.Vector2();

function outlineMaterial(width: number, color: number, opacity: number) {
  const material = new THREE.ShaderMaterial({
    vertexShader: outlineVert,
    fragmentShader: outlineFrag,
    uniforms: {
      resolution: { value: resolution },
      outlineWidth: { value: width },
      color: { value: new THREE.Color(color) },
      opacity: { value: opacity },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  });
  // Measure in output pixels even when the scene runs at reduced resolution.
  material.onBeforeRender = (gl) => gl.getDrawingBufferSize(resolution);
  return material;
}

export const sharedOutlineMat = outlineMaterial(outlineWidth, 0xffffff, 1);
export const sharedStrokeMat = outlineMaterial(strokeWidth, 0x000000, 0.5);
