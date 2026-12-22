import { useThree } from "@react-three/fiber";
import { useEffect, useState, type JSX } from "react";
import { cloudNoise, marchFrag } from "./cloudField";
import {
  type Data3DTexture,
  HalfFloatType,
  UnsignedByteType,
  LinearFilter,
  Matrix4,
  Mesh,
  NormalBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from "three";
import { windowUniforms } from "../windowRays";
import { MAX_CLOUD_HEIGHT } from "@/constants/render";
import type { Daylight } from "@/world/environment/sky/Daylight";

const fullscreenVert = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

// Upscale and blend over the sky, at the far plane so scene geometry
// still occludes it.
const compositeFrag = /* glsl */ `
  precision highp float;

  uniform sampler2D tClouds;
  uniform vec2 uTexelSize;
  varying vec2 vUv;

  void main() {
    // 5-tap cross reconstruction filter to smooth raymarch step jitter (interleaved gradient noise)
    vec4 c = texture2D(tClouds, vUv);
    vec4 u = texture2D(tClouds, vUv + vec2(0.0, uTexelSize.y));
    vec4 d = texture2D(tClouds, vUv - vec2(0.0, uTexelSize.y));
    vec4 l = texture2D(tClouds, vUv - vec2(uTexelSize.x, 0.0));
    vec4 r = texture2D(tClouds, vUv + vec2(uTexelSize.x, 0.0));

    // Avoid blurring dense silhouettes into clear sky. Filter premultiplied
    // colour and opacity with the same weights to prevent dark fringes.
    vec4 delta=vec4(u.a,d.a,l.a,r.a)-c.a;
    vec4 w=.15/(1.+24.*delta*delta);
    vec4 clouds=(c*.4+u*w.x+d*w.y+l*w.z+r*w.w)/(.4+dot(w,vec4(1.)));
    if (clouds.a < 0.002) discard;

    // Un-premultiply linear color so standard tone mapping and sRGB colorspace conversion work correctly
    vec3 straightRGB = clouds.rgb / max(clouds.a, 0.0001);
    gl_FragColor = vec4(straightRGB, clouds.a);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

type CloudResources = {
  target: WebGLRenderTarget;
  noise: Data3DTexture;
  marchScene: Scene;
  marchCamera: OrthographicCamera;
  marchMaterial: ShaderMaterial;
  marchQuad: Mesh;
  compositeMaterial: ShaderMaterial;
  compositeMesh: Mesh;
  bufferSize: Vector2;
};

function createResources(sky: Daylight, hdr: boolean): CloudResources {
  const noise = cloudNoise();

  const marchMaterial = new ShaderMaterial({
    vertexShader: fullscreenVert,
    fragmentShader: marchFrag,
    uniforms: {
      volume: { value: noise },
      ...windowUniforms,
      uInvProjection: { value: new Matrix4() },
      uCameraWorld: { value: new Matrix4() },
      sun: sky.uniforms.sun,
      moon: sky.uniforms.moon,
      skyTime: sky.uniforms.skyTime,
      deck: { value: sky.weather.clouds },
      weatherSky: sky.uniforms.weatherSky,
      cloudLight: { value: sky.cloudLight },
      cloudAmbient: { value: sky.cloudAmbient },
    },
    defines: {
      MAX_STEPS: "42",
      LIGHT_STEPS: "5",
      FBM_OCTAVES: "5",
    },
    depthTest: false,
    depthWrite: false,
  });

  const target = new WebGLRenderTarget(2, 2, {
    type: hdr ? HalfFloatType : UnsignedByteType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
  });

  const marchScene = new Scene();
  marchScene.matrixAutoUpdate = false;
  const marchQuad = new Mesh(new PlaneGeometry(2, 2), marchMaterial);
  marchQuad.frustumCulled = false;
  marchQuad.matrixAutoUpdate = false;
  marchScene.add(marchQuad);

  const compositeMaterial = new ShaderMaterial({
    vertexShader: fullscreenVert,
    fragmentShader: compositeFrag,
    uniforms: {
      tClouds: { value: target.texture },
      uTexelSize: { value: new Vector2(1 / 2, 1 / 2) },
    },
    transparent: true,
    premultipliedAlpha: false,
    blending: NormalBlending,
    depthWrite: false,
  });

  const compositeMesh = new Mesh(new PlaneGeometry(2, 2), compositeMaterial);
  compositeMesh.frustumCulled = false;
  compositeMesh.matrixAutoUpdate = false;
  // After stars and before glazing. The opaque scene still occludes the sky.
  compositeMesh.renderOrder = -1;

  return {
    target,
    noise,
    marchScene,
    marchCamera: new OrthographicCamera(-1, 1, 1, -1, 0, 1),
    marchMaterial,
    marchQuad,
    compositeMaterial,
    compositeMesh,
    bufferSize: new Vector2(),
  };
}

export type VolumetricCloudsProps = {
  sky: Daylight;
  /** Vertical raymarch budget in pixels, bounded by the current scene. */
  targetHeight?: number;
  /** Samples along each view ray through the cloud layer. */
  marchSteps?: number;
  /** Samples along each shadow ray toward the sun. */
  lightSteps?: number;
  /** fbm octaves used to erode the cloud silhouettes. */
  detailOctaves?: number;
};

export function VolumetricClouds({
  sky,
  targetHeight = 240,
  marchSteps = 42,
  lightSteps = 5,
  detailOctaves = 5,
}: VolumetricCloudsProps): JSX.Element {
  const gl = useThree((state) => state.gl);
  const [resources] = useState(() =>
    createResources(sky, !!gl.extensions?.has("EXT_color_buffer_float")),
  );

  // Compile fixed loop bounds for the selected quality settings.
  useEffect(() => {
    const material = resources.marchMaterial;
    // eslint-disable-next-line react-hooks/immutability
    material.defines = {
      MAX_STEPS: String(Math.round(marchSteps)),
      LIGHT_STEPS: String(Math.round(lightSteps)),
      FBM_OCTAVES: String(Math.round(detailOctaves)),
    };
    material.needsUpdate = true;
  }, [resources, marchSteps, lightSteps, detailOctaves]);

  useEffect(() => {
    const {
      target,
      noise,
      marchMaterial,
      marchQuad,
      compositeMaterial,
      compositeMesh,
    } = resources;
    return (): void => {
      target.dispose();
      noise.dispose();
      marchMaterial.dispose();
      marchQuad.geometry.dispose();
      compositeMaterial.dispose();
      compositeMesh.geometry.dispose();
    };
  }, [resources]);

  // Rendered from onBeforeRender so the march always uses this frame's camera
  // matrices — a frame of lag here shows up as the sky sliding during mouse
  // look. Same pattern three's Reflector uses.
  useEffect(() => {
    const {
      target,
      marchScene,
      marchCamera,
      marchMaterial,
      compositeMaterial,
      compositeMesh,
      bufferSize,
    } = resources;

    let lastMarch = -Infinity;
    let lastCover = -1;
    let lastPhase = -1;
    let lastFlash = 0;
    // eslint-disable-next-line react-hooks/immutability
    compositeMesh.onBeforeRender = (
      renderer: WebGLRenderer,
      _scene: Scene,
      camera: Camera,
    ): void => {
      const previousTarget = renderer.getRenderTarget();

      if (previousTarget === null) {
        renderer.getDrawingBufferSize(bufferSize);
      } else {
        bufferSize.set(previousTarget.width, previousTarget.height);
      }

      // Bound the cost of the low-resolution pass even at native resolution.
      const height = Math.max(
        2,
        Math.min(bufferSize.y, MAX_CLOUD_HEIGHT, targetHeight),
      );
      const width = Math.max(
        2,
        Math.round((bufferSize.x * height) / Math.max(1, bufferSize.y)),
      );
      // Let slow cloud drift update at 16 Hz when the camera is stationary.
      // Changing lightning, including the first dark frame, needs an
      // immediate update even when the view is still.
      const now = performance.now();
      const { uInvProjection, uCameraWorld } = marchMaterial.uniforms;
      if (target.width !== width || target.height !== height) {
        target.setSize(width, height);
        compositeMaterial.uniforms.uTexelSize.value.set(1 / width, 1 / height);
      } else if (
        now - lastMarch < 62.5 &&
        lastFlash === sky.weather.sky.z &&
        Math.abs(lastCover - sky.weather.clouds.x) < 0.025 &&
        Math.abs(lastPhase - sky.uniforms.skyTime.value.x) < 0.01 &&
        uCameraWorld.value.equals(camera.matrixWorld) &&
        uInvProjection.value.equals(camera.projectionMatrixInverse)
      ) {
        return;
      }
      lastMarch = now;
      lastFlash = sky.weather.sky.z;
      lastCover = sky.weather.clouds.x;
      lastPhase = sky.uniforms.skyTime.value.x;
      uInvProjection.value.copy(camera.projectionMatrixInverse);
      uCameraWorld.value.copy(camera.matrixWorld);

      renderer.setRenderTarget(target);
      renderer.render(marchScene, marchCamera);
      renderer.setRenderTarget(previousTarget);
    };

    return (): void => {
      compositeMesh.onBeforeRender = (): void => {};
    };
  }, [resources, targetHeight, sky]);

  return <primitive object={resources.compositeMesh} />;
}
