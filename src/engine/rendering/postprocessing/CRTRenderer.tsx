import { useThree, useFrame, type RootState } from "@react-three/fiber";
import { useState, useEffect } from "react";
import { gameConfig as config } from "@/config";
import { displayCamera } from "../displayCamera";
import { createDustPass } from "@/engine/rendering/impactDust";
import {
  WebGLRenderTarget,
  HalfFloatType,
  UnsignedByteType,
  OrthographicCamera,
  Scene,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector4,
  type Vector3,
  type WebGLRenderer,
} from "three";
import { fragDither } from "./ditherShader";
import { glareVertex, projectSun } from "./sunGlare";
import { createOcclusion } from "./occlusion";
import { presentation } from "./presentation";

function makePipeline(gl: WebGLRenderer) {
  const ao = config.ambientOcclusion ? createOcclusion(1, 1) : null;
  const dust = createDustPass();
  const aa = config.antiAliasing;
  const requested =
    aa === "msaa4" ? 4 : aa === "msaa2" || aa === "hybrid" ? 2 : 0;
  const type = gl.extensions?.has("EXT_color_buffer_float")
    ? HalfFloatType
    : UnsignedByteType;
  let samples = 0;
  if (requested && gl.capabilities?.maxSamples) {
    const ctx = gl.getContext() as WebGL2RenderingContext;
    const depth = ctx.getInternalformatParameter(
      ctx.RENDERBUFFER,
      ctx.DEPTH_COMPONENT24,
      ctx.SAMPLES,
    ) as Int32Array | null;
    const supported = ctx.getInternalformatParameter(
      ctx.RENDERBUFFER,
      type === HalfFloatType ? ctx.RGBA16F : ctx.RGBA8,
      ctx.SAMPLES,
    ) as Int32Array | null;
    // Some GPUs expose only 4x. Use their nearest supported sample count.
    samples =
      Array.from(supported ?? [])
        .filter((n) => n > 1 && n <= 4 && depth?.includes(n))
        .sort((a, b) => Math.abs(a - requested) - Math.abs(b - requested))[0] ??
      0;
  }
  const fxaa = aa === "fxaa" || aa === "hybrid" || (requested > 0 && !samples);
  const sceneTarget = new WebGLRenderTarget(1, 1, {
    type,
    samples,
    depthTexture: ao?.uniforms.sceneDepth.value ?? null,
    resolveDepthBuffer: !!ao,
  });
  const resolved = new WebGLRenderTarget(1, 1, { type, depthBuffer: false });
  let resolveReady = false;
  const size = new Vector2();
  const texel = new Vector2();
  const common = {
    depthTest: false,
    depthWrite: false,
  };
  const resolve = new ShaderMaterial({
    ...common,
    vertexShader: glareVertex("tDiffuse"),
    defines: ao ? { USE_OCCLUSION: 1 } : {},
    fragmentShader: fragDither,
    uniforms: {
      sceneDepth: { value: null },
      ...ao?.uniforms,
      ...dust.uniforms,
      tDiffuse: { value: sceneTarget.texture },
      sunDisc: { value: new Vector4() },
      texelSize: { value: texel },
      resolution: { value: size },
      ditherEnabled: { value: 0 },
      fxaa: { value: fxaa },
      intermediate: { value: false },
    },
  });
  const view = new ShaderMaterial({
    ...common,
    vertexShader: glareVertex("image"),
    fragmentShader: presentation,
    uniforms: {
      image: { value: sceneTarget.texture },
      sunDisc: { value: new Vector4() },
      size: { value: size },
      filterMode: { value: 1 },
      sharpness: { value: 0 },
      brightness: { value: 1 },
      inverseGamma: { value: 1 },
      crt: { value: false },
      slots: { value: false },
      maskStrength: { value: 0 },
      scanlines: { value: 0 },
      pitch: { value: 3 },
      glow: { value: 0 },
      shift: { value: 0 },
      vignette: { value: 0 },
      pulse: { value: 1 },
    },
  });
  const screen = new Scene();
  const lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new Mesh(new PlaneGeometry(2, 2), resolve);
  quad.frustumCulled = false;
  screen.add(quad);
  function draw(material: ShaderMaterial, target: WebGLRenderTarget | null) {
    quad.material = material;
    gl.setRenderTarget(target);
    gl.render(screen, lens);
  }
  return {
    render(
      { scene, camera: source, clock }: RootState,
      sceneHeight: number,
      sun?: Vector3,
    ) {
      const camera = displayCamera(source);
      const { width, height } = gl.domElement;
      const w = Math.max(
        1,
        Math.round((width * sceneHeight) / Math.max(1, height)),
      );
      if (size.x !== w || size.y !== sceneHeight) {
        size.set(w, sceneHeight);
        texel.set(1 / w, 1 / sceneHeight);
        sceneTarget.setSize(w, sceneHeight);
        ao?.resize(w, sceneHeight);
      }
      sceneTarget.resolveDepthBuffer = !!ao;
      const dusty = dust.render(gl, scene, camera, sceneTarget);
      resolve.uniforms.sceneDepth.value = sceneTarget.depthTexture;
      if (ao) {
        ao.update(camera);
        draw(ao.material, ao.target);
        draw(ao.filter, ao.filtered);
      }
      const upscale = height !== sceneHeight;
      const present =
        upscale ||
        config.crtEnabled ||
        config.sharpness > 0 ||
        config.brightness !== 1 ||
        config.gamma !== 1;
      const needsResolve = ao || fxaa || config.ditherEnabled || dusty;
      if (needsResolve || !resolveReady) {
        // On profiles without FXAA, AO or dithering, warm the compositor
        // once before a burst needs it. Leave the spare target at 1×1
        // until the result will actually be presented.
        if (needsResolve && present) resolved.setSize(w, sceneHeight);
        resolve.uniforms.ditherEnabled.value = Number(config.ditherEnabled);
        resolve.uniforms.intermediate.value = present;
        projectSun(resolve.uniforms.sunDisc.value, camera, sun);
        draw(resolve, present ? resolved : null);
        resolveReady = true;
        if (!present && needsResolve) return;
      }
      const u = view.uniforms;
      // Only the first pass reads the scene's solar mask.
      projectSun(u.sunDisc.value, camera, needsResolve ? undefined : sun);
      u.image.value = needsResolve ? resolved.texture : sceneTarget.texture;
      u.filterMode.value = !upscale
        ? 1
        : config.smoothing === "nearest"
          ? 0
          : config.smoothing === "linear"
            ? 1
            : 2;
      u.sharpness.value = config.sharpness;
      u.brightness.value = config.brightness;
      u.inverseGamma.value = 1 / config.gamma;
      u.crt.value = config.crtEnabled;
      u.slots.value = config.crtMaskStyle === "slot";
      u.maskStrength.value = config.crtMaskStrength;
      u.scanlines.value = config.crtScanlines;
      u.pitch.value = config.crtPitch;
      u.glow.value = config.crtBloom;
      u.shift.value = config.crtRgbShift;
      u.vignette.value = config.crtVignette;
      u.pulse.value = config.crtFlicker
        ? 1 + 0.015 * Math.sin(2 * Math.PI * 60 * clock.elapsedTime)
        : 1;
      draw(view, null);
    },
    dispose() {
      sceneTarget.dispose();
      resolved.dispose();
      ao?.dispose();
      dust.dispose();
      quad.geometry.dispose();
      resolve.dispose();
      view.dispose();
    },
  };
}

// Own the final draw even with postprocessing off. Fiber's default draw
// would use the simulation camera, skipping any local view impulse.
export function DirectRenderer() {
  useFrame(({ gl, scene, camera }) => {
    gl.render(scene, displayCamera(camera));
  }, 1);
  return null;
}

export function CRTRenderer({
  sceneHeight,
  sun,
}: {
  sceneHeight: number;
  sun?: Vector3;
}) {
  const renderer = useThree((state) => state.gl);
  const [pipeline] = useState(() => makePipeline(renderer));
  useEffect(() => () => pipeline.dispose(), [pipeline]);
  useFrame((state) => pipeline.render(state, sceneHeight, sun), 1);

  return null;
}
