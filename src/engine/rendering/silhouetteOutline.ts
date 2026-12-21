import {
  Box3,
  type BufferGeometry,
  DepthTexture,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RedFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector4,
  WebGLRenderTarget,
} from "three";
import {
  outlineWidth,
  sharedOutlineMat,
  sharedStrokeMat,
  strokeWidth,
} from "@/engine/rendering/outlineMaterial";

// Expanding individual faces leaves gaps at sharp edges and outlines seams
// between parts. Render the selected item's depth once, then sample outside
// its combined silhouette. The nearest sample still respects scene occlusion.
const fragmentShader = /* glsl */ `
  uniform highp sampler2D mask;
  uniform vec4 rect;
  uniform vec2 widths;
  uniform vec3 border, stroke;
  uniform float strokeOpacity;

  float ring(vec2 p, float radius) {
    float depth = 1.;
    for (int i = 0; i < 16; ++i) {
      float a = float(i) * 0.39269908;
      vec2 offset = radius * vec2(cos(a), sin(a));
      depth = min(depth, texture2D(mask, (p + offset) / vec2(textureSize(mask, 0))).r);
    }
    return depth;
  }

  void main() {
    vec2 p = gl_FragCoord.xy - rect.xy;
    if (texelFetch(mask, ivec2(p), 0).r < 1.) discard;
    float depth = ring(p, widths.x);
    if (depth < 1.) {
      gl_FragColor = vec4(border, 1.);
    } else {
      depth = ring(p, widths.y);
      if (depth >= 1.) discard;
      gl_FragColor = vec4(stroke, strokeOpacity);
    }
    gl_FragDepth = depth;
  }
`;

export function createSilhouetteOutline() {
  const mask = new Scene();
  const depth = new MeshBasicMaterial({ colorWrite: false });
  const target = new WebGLRenderTarget(1, 1, {
    format: RedFormat,
    depthTexture: new DepthTexture(1, 1),
  });
  const resolution = new Vector2();
  const widths = new Vector2();
  const rect = new Vector4();
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      mask: { value: target.depthTexture },
      resolution: { value: resolution },
      widths: { value: widths },
      rect: { value: rect },
      border: sharedOutlineMat.uniforms.color,
      stroke: sharedStrokeMat.uniforms.color,
      strokeOpacity: sharedStrokeMat.uniforms.opacity,
    },
    vertexShader: `
      uniform vec4 rect;
      uniform vec2 resolution;
      void main() {
        vec2 pixel = rect.xy + uv * rect.zw;
        gl_Position = vec4(2. * pixel / resolution - 1., 0., 1.);
      }`,
    fragmentShader,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.name = "Item outline";
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  const parts: Mesh[] = [];
  const bounds = new Box3();
  const box = new Box3();
  const view = new Matrix4();
  mesh.onBeforeRender = (renderer, _, camera) => {
    const previous = renderer.getRenderTarget();
    renderer.getDrawingBufferSize(resolution);
    const outputHeight = resolution.y;
    if (previous) resolution.set(previous.width, previous.height);
    const { x: w, y: h } = resolution;
    widths.set(outlineWidth, strokeWidth).multiplyScalar(h / outputHeight);

    // Crop to the item in whole pixels. Keep the viewport aligned with the
    // scene so the mask and the visible surface cover exactly the same pixels.
    bounds.makeEmpty();
    for (const part of parts) {
      if (!part.visible) continue;
      if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
      view.multiplyMatrices(camera.matrixWorldInverse, part.matrix);
      bounds.union(box.copy(part.geometry.boundingBox!).applyMatrix4(view));
    }
    bounds.max.z = Math.min(bounds.max.z, -0.001);
    bounds.applyMatrix4(camera.projectionMatrix);
    const pad = Math.ceil(widths.y) + 1;
    const x = Math.max(0, Math.floor(((bounds.min.x + 1) * w) / 2) - pad);
    const y = Math.max(0, Math.floor(((bounds.min.y + 1) * h) / 2) - pad);
    const right = Math.min(w, Math.ceil(((bounds.max.x + 1) * w) / 2) + pad);
    const top = Math.min(h, Math.ceil(((bounds.max.y + 1) * h) / 2) + pad);
    if (right <= x || top <= y) {
      rect.set(0, 0, 0, 0);
      return;
    }
    rect.set(x, y, right - x, top - y);
    // Grow in blocks to avoid reallocating when the object moves.
    if (rect.z > target.width || rect.w > target.height)
      target.setSize(
        Math.max(target.width, Math.ceil(rect.z / 128) * 128),
        Math.max(target.height, Math.ceil(rect.w / 128) * 128),
      );
    target.viewport.set(-x, -y, w, h);
    renderer.setRenderTarget(target);
    try {
      renderer.render(mask, camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
  };

  let count = 0;
  function add(geometry: BufferGeometry, world: Matrix4) {
    let part = parts[count++];
    if (!part) {
      part = new Mesh(geometry, depth);
      part.matrixAutoUpdate = false;
      parts.push(part);
      mask.add(part);
    }
    // Borrow the live transform so animated parts follow the final pose.
    part.matrix = world;
    part.geometry = geometry;
    part.visible = mesh.visible = true;
  }
  return {
    mesh,
    add,
    addMesh(part: Mesh | null) {
      if (part) add(part.geometry, part.matrixWorld);
    },
    clear() {
      for (const part of parts) part.visible = false;
      mesh.visible = false;
      count = 0;
    },
    dispose() {
      target.dispose();
      depth.dispose();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
