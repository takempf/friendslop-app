import {
  type Camera,
  DepthTexture,
  NearestFilter,
  ShaderMaterial,
  Vector2,
  Vector4,
  WebGLRenderTarget,
} from "three";
import { ditherVert } from "../Dither/ditherShader";

import { horizonShader, filterShader } from "./occlusionShader";

export function createOcclusion(width: number, height: number) {
  const target = new WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  const filtered = target.clone();
  const sceneDepth = { value: new DepthTexture(width, height) };
  const lens = { value: new Vector4() };
  const aoSize = { value: new Vector2() };
  const resolution = { value: new Vector2() };
  const material = new ShaderMaterial({
    vertexShader: ditherVert,
    fragmentShader: horizonShader,
    uniforms: { sceneDepth, lens, resolution },
    depthTest: false,
    depthWrite: false,
  });
  const filter = new ShaderMaterial({
    vertexShader: ditherVert,
    fragmentShader: filterShader,
    uniforms: { aoSize, tRaw: { value: target.texture } },
    depthTest: false,
    depthWrite: false,
  });
  function resize(w: number, h: number) {
    const scale = Math.min(0.5, 640 / h);
    target.setSize(Math.ceil(w * scale), Math.ceil(h * scale));
    filtered.setSize(target.width, target.height);
    aoSize.value.set(target.width, target.height);
    resolution.value.set(w, h);
  }
  resize(width, height);
  return {
    material,
    target,
    filter,
    filtered,
    resize,
    uniforms: {
      sceneDepth,
      lens,
      aoSize,
      tOcclusion: { value: filtered.texture },
    },
    update(camera: Camera) {
      const m = camera.projectionMatrix.elements;
      lens.value.set(1 / m[0], 1 / m[5], m[10], m[14]);
    },
    dispose() {
      material.dispose();
      filter.dispose();
      filtered.dispose();
      target.dispose();
    },
  };
}
