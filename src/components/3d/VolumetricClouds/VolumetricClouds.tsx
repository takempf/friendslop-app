import { useEffect, useState, type JSX } from "react";
import { cloudNoise, marchFrag } from "./cloudField";
import {
  type Data3DTexture,
  HalfFloatType,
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
import { glazing } from "@/level/visibility";
import { MAX_CLOUD_HEIGHT } from "@/constants/render";
import type { Daylight } from "@/level/Daylight";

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

    vec4 clouds = c * 0.4 + (u + d + l + r) * 0.15;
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

function createResources(sky: Daylight): CloudResources {
  const noise = cloudNoise();

  const marchMaterial = new ShaderMaterial({
    vertexShader: fullscreenVert,
    fragmentShader: marchFrag,
    uniforms: {
      volume: { value: noise },
      paneMin: { value: glazing.map((window) => window.min) },
      paneMax: { value: glazing.map((window) => window.max) },
      uInvProjection: { value: new Matrix4() },
      uCameraWorld: { value: new Matrix4() },
      sun: sky.uniforms.sun,
      moon: sky.uniforms.moon,
      skyTime: sky.uniforms.skyTime,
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
    type: HalfFloatType,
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
  /** Raymarch resolution as a fraction of the target being rendered into. */
  resolutionScale?: number;
  /** Samples along each view ray through the cloud layer. */
  marchSteps?: number;
  /** Samples along each shadow ray toward the sun. */
  lightSteps?: number;
  /** fbm octaves used to erode the cloud silhouettes. */
  detailOctaves?: number;
};

export function VolumetricClouds({
  sky,
  resolutionScale = 0.5,
  marchSteps = 42,
  lightSteps = 5,
  detailOctaves = 5,
}: VolumetricCloudsProps): JSX.Element {
  const [resources] = useState(() => createResources(sky));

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
      const rawTargetH = bufferSize.y * resolutionScale;
      const effectiveScale =
        rawTargetH > MAX_CLOUD_HEIGHT
          ? MAX_CLOUD_HEIGHT / bufferSize.y
          : resolutionScale;

      const width = Math.max(2, Math.round(bufferSize.x * effectiveScale));
      const height = Math.max(2, Math.round(bufferSize.y * effectiveScale));
      // Let slow cloud drift update at 16 Hz when the camera is stationary.
      // During motion or zoom, use the current frame's ray for every pixel.
      const now = performance.now();
      const { uInvProjection, uCameraWorld } = marchMaterial.uniforms;
      if (target.width !== width || target.height !== height) {
        target.setSize(width, height);
        compositeMaterial.uniforms.uTexelSize.value.set(1 / width, 1 / height);
      } else if (
        now - lastMarch < 62.5 &&
        uCameraWorld.value.equals(camera.matrixWorld) &&
        uInvProjection.value.equals(camera.projectionMatrixInverse)
      ) {
        return;
      }
      lastMarch = now;
      uInvProjection.value.copy(camera.projectionMatrixInverse);
      uCameraWorld.value.copy(camera.matrixWorld);

      renderer.setRenderTarget(target);
      renderer.render(marchScene, marchCamera);
      renderer.setRenderTarget(previousTarget);
    };

    return (): void => {
      compositeMesh.onBeforeRender = (): void => {};
    };
  }, [resources, resolutionScale]);

  return <primitive object={resources.compositeMesh} />;
}
