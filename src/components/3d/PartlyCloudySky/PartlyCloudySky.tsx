import { useState, useEffect, useLayoutEffect, useRef, type JSX } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  BackSide,
  DirectionalLight,
  HemisphereLight,
  Object3D,
  TextureLoader,
  type Scene,
} from "three";
import { configureDaylightShadow, daylightDistance } from "@/level/windowLight";
import { cacheDaylightShadows } from "@/level/shadowCache";
import { Landscape } from "@/level/Landscape";
import moonUrl from "@/level/sky/moon.webp";
import { Stars } from "@/level/sky/Stars";
import type { Daylight } from "@/level/Daylight";
import { skyFragment, skyVertex } from "@/level/skyShader";
import { VolumetricClouds } from "@/components/3d/VolumetricClouds/VolumetricClouds";
import { gameConfig, subscribeToConfig } from "@/config";

export function PartlyCloudySky({
  sky,
  casters,
  time = Date.now,
}: {
  sky: Daylight;
  casters: Scene;
  time?: () => number;
}): JSX.Element {
  const moonSurface = useLoader(TextureLoader, moonUrl);
  const [uniforms] = useState(() => ({
    ...sky.uniforms,
    moonSurface: { value: moonSurface },
  }));
  const [target] = useState(() => new Object3D());
  const keyLight = useRef<DirectionalLight>(null);
  const fill = useRef<HemisphereLight>(null);
  useFrame(() => {
    sky.update(time());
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
  const renderer = useThree((s) => s.gl);
  const size = gameConfig.shadowSize;
  useLayoutEffect(() => {
    const light = keyLight.current;
    if (!light) return;
    configureDaylightShadow(light);
    return cacheDaylightShadows(scene, light, { renderer, casters });
  }, [scene, size, renderer, casters]);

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

      <Landscape>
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
