import { useState, useEffect, useRef, type JSX } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import {
  BackSide,
  DirectionalLight,
  HemisphereLight,
  Object3D,
  TextureLoader,
} from "three";
import moonUrl from "@/level/sky/moon.webp";
import { Stars } from "@/level/sky/Stars";
import { Daylight } from "@/level/Daylight";
import { skyFragment, skyVertex } from "@/level/skyShader";
import { VolumetricClouds } from "@/components/3d/VolumetricClouds/VolumetricClouds";
import { gameConfig, subscribeToConfig } from "@/config";

export function PartlyCloudySky(): JSX.Element {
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
    sky.update(Date.now());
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

  const [, tick] = useState(0);

  useEffect(() => {
    return subscribeToConfig(() => tick((n) => n + 1));
  }, []);

  return (
    <>
      <primitive object={sky.fog} attach="fog" />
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
      <hemisphereLight ref={fill} groundColor="#c3c6d0" />
      <primitive object={target} />
      <directionalLight
        ref={keyLight}
        target={target}
        key={gameConfig.shadowSize}
        castShadow={gameConfig.shadowSize > 0}
        shadow-mapSize-width={gameConfig.shadowSize || 1024}
        shadow-mapSize-height={gameConfig.shadowSize || 1024}
        shadow-camera-near={28}
        shadow-camera-far={126}
        shadow-camera-left={-26}
        shadow-camera-right={26}
        shadow-camera-top={26}
        shadow-camera-bottom={-26}
        shadow-bias={-0.00018}
        shadow-normalBias={0.035}
      />

      {gameConfig.showClouds && (
        <VolumetricClouds
          sky={sky}
          resolutionScale={gameConfig.cloudResolution}
          marchSteps={gameConfig.cloudSteps}
          lightSteps={gameConfig.cloudLightSteps}
          detailOctaves={gameConfig.cloudDetail}
        />
      )}
    </>
  );
}
