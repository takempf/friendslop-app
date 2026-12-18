import { useState, useEffect, useRef, type JSX } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  BackSide,
  DirectionalLight,
  HemisphereLight,
  Object3D,
  TextureLoader,
} from "three";
import { cacheDaylightShadows } from "@/level/shadowCache";
import { Landscape } from "@/level/Landscape";
import moonUrl from "@/level/sky/moon.webp";
import { Stars } from "@/level/sky/Stars";
import { Daylight } from "@/level/Daylight";
import { skyFragment, skyVertex } from "@/level/skyShader";
import { VolumetricClouds } from "@/components/3d/VolumetricClouds/VolumetricClouds";
import { gameConfig, subscribeToConfig } from "@/config";

export function PartlyCloudySky({
  time = Date.now,
}: {
  time?: () => number;
}): JSX.Element {
  const [sky] = useState(() => new Daylight());
  const moonSurface = useLoader(TextureLoader, moonUrl);
  const [uniforms] = useState(() => ({
    ...sky.uniforms,
    moonSurface: { value: moonSurface },
  }));
  const [target] = useState(() => {
    const center = new Object3D();
    center.position.set(0, 0, -10);
    return center;
  });
  const keyLight = useRef<DirectionalLight>(null);
  const fill = useRef<HemisphereLight>(null);
  useFrame(() => {
    sky.update(time());
    if (keyLight.current) {
      const light = keyLight.current;
      light.position
        .copy(target.position)
        .addScaledVector(sky.lightDirection, 75);
      light.color.copy(sky.lightColor);
      light.intensity = sky.intensity;
    }
    if (fill.current) {
      fill.current.color.copy(sky.ambientColor);
      fill.current.intensity = sky.ambient;
    }
  }, -2);

  const scene = useThree((s) => s.scene);
  const size = gameConfig.shadowSize;
  useEffect(() => {
    if (size && keyLight.current)
      return cacheDaylightShadows(scene, keyLight.current);
  }, [scene, size]);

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
        shadow-camera-near={28}
        shadow-camera-far={126}
        shadow-camera-left={-26}
        shadow-camera-right={26}
        shadow-camera-top={26}
        shadow-camera-bottom={-26}
        shadow-bias={-0.00018}
        shadow-normalBias={0.035}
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
            resolutionScale={gameConfig.cloudResolution}
            marchSteps={gameConfig.cloudSteps}
            lightSteps={gameConfig.cloudLightSteps}
            detailOctaves={gameConfig.cloudDetail}
          />
        )}
      </Landscape>
    </>
  );
}
