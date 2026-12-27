import {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type JSX,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  BackSide,
  DirectionalLight,
  HemisphereLight,
  Object3D,
  type Texture,
  type Scene,
} from "three";
import {
  configureDaylightShadow,
  daylightDistance,
} from "@/world/summit/lighting/windowLight";
import type { RoomLights } from "@/world/summit/lighting/roomLights";
import { cacheDaylightShadows } from "@/world/summit/lighting/shadowCache";
import { Landscape } from "@/world/environment/terrain/Landscape";
import { Stars } from "@/world/environment/sky/Stars";
import type { Daylight } from "@/world/environment/sky/Daylight";
import { skyFragment, skyVertex } from "@/world/environment/sky/skyShader";
import { VolumetricClouds } from "@/world/environment/sky/VolumetricClouds";
import { gameConfig, subscribeToConfig } from "@/config";

export function PartlyCloudySky({
  sky,
  casters,
  lighting,
  moonSurface,
  sunMask = false,
  // eslint-disable-next-line no-restricted-syntax -- Sky cycles follow the device clock.
  time = Date.now,
}: {
  sky: Daylight;
  casters: Scene;
  lighting?: RoomLights;
  moonSurface: Texture;
  sunMask?: boolean;
  time?: () => number;
}): JSX.Element {
  const uniforms = useMemo(
    () => ({
      ...sky.uniforms,
      moonSurface: { value: moonSurface },
      sunMask: { value: sunMask },
    }),
    [sky, moonSurface, sunMask],
  );
  const [target] = useState(() => new Object3D());
  const keyLight = useRef<DirectionalLight>(null);
  const fill = useRef<HemisphereLight>(null);
  useFrame(() => {
    sky.update(
      time(),
      gameConfig.stormLightning && gameConfig.effects !== "off",
    );
    if (keyLight.current) {
      const light = keyLight.current;
      light.position
        .copy(target.position)
        .addScaledVector(sky.lightDirection, daylightDistance);
      light.color.copy(sky.lightColor);
      light.intensity = sky.intensity;
    }
    if (fill.current) {
      fill.current.color.copy(sky.ambientColor);
      fill.current.intensity = sky.ambient;
    }
  }, -2);

  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const renderer = useThree((s) => s.gl);
  const size = gameConfig.shadowSize;
  useLayoutEffect(() => {
    const light = keyLight.current;
    if (!light) return;
    configureDaylightShadow(light);
    return cacheDaylightShadows(scene, light, {
      renderer,
      camera,
      casters,
      lighting,
    });
  }, [scene, camera, size, renderer, casters, lighting]);

  const [, tick] = useState(0);

  useEffect(() => {
    return subscribeToConfig(() => tick((n) => n + 1));
  }, []);

  return (
    <>
      <primitive object={sky.fog} attach="fog" />
      <hemisphereLight ref={fill} groundColor="#c3c6d0" />
      <primitive object={target} />
      <directionalLight
        ref={keyLight}
        target={target}
        key={size}
        castShadow={size > 0}
        shadow-mapSize-width={size || 1024}
        shadow-mapSize-height={size || 1024}
      />

      <Landscape sky={sky}>
        <mesh frustumCulled={false} renderOrder={100}>
          <boxGeometry />
          <shaderMaterial
            side={BackSide}
            uniforms={uniforms}
            vertexShader={skyVertex}
            fragmentShader={skyFragment}
            depthWrite={false}
          />
        </mesh>
        <Stars sky={sky} />

        {gameConfig.showClouds && (
          <VolumetricClouds
            sky={sky}
            targetHeight={gameConfig.cloudHeight}
            marchSteps={gameConfig.cloudSteps}
            lightSteps={gameConfig.cloudLightSteps}
            detailOctaves={gameConfig.cloudDetail}
          />
        )}
      </Landscape>
    </>
  );
}
