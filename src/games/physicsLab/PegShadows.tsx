import { useLayoutEffect, useRef } from "react";
import { InstancedMesh, Matrix4 } from "three";
import { LAB, PEGS, pegCenters } from "@/constants/lab";

// The ceiling panels don't have shadow maps. Project the fixed arms down
// the wall in a single draw, widening the penumbra away from the mounts.
export function PegShadows() {
  const shadows = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = shadows.current!;
    const matrix = new Matrix4();
    pegCenters.forEach(({ y, z }, i) => {
      const drop = Math.min(2.25, 0.65 + (LAB.ceiling - y) * 0.18);
      const drift = 0.58 * drop;
      // The top edge starts just above the mounting plate. Shear the
      // bottom toward -Z, away from the bank of lights on the left.
      // prettier-ignore
      matrix.set(
        0, 0, 1, PEGS.wall + 0.002,
        0, drop, 0, y - 0.39 * drop,
        -1.45, drift, 0, z - 0.39 * drift,
        0, 0, 0, 1,
      );
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);
  return (
    <instancedMesh
      ref={shadows}
      args={[undefined, undefined, pegCenters.length]}
    >
      <planeGeometry />
      <shaderMaterial
        transparent
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
        vertexShader={`
          varying vec2 shadowUv;
          void main() {
            shadowUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
          }`}
        fragmentShader={`
          varying vec2 shadowUv;
          void main() {
            float t = 1. - shadowUv.y;
            float blur = .055 + .27 * t;
            float edge = abs(shadowUv.x - .5) - .095;
            float shade = 1. - smoothstep(-blur, blur, edge);
            shade *= smoothstep(0., .09, t) * (1. - smoothstep(.55, 1., t));
            float light = 1. - shade * (.38 - .21 * t);
            gl_FragColor = vec4(0., 0., 0., 1. - linearToOutputTexel(vec4(light * light)).r);
          }`}
      />
    </instancedMesh>
  );
}
