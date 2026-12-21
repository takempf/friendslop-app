import { useEffect, useState } from "react";
import { BoxGeometry, type MeshBasicMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RANGE } from "@/constants/range";
import { distanceInk } from "@/world/summit/materials/markings";

const distances = [5, 10, 25, 50, 100];
// Center the signs on the concrete band above the fluted wall panels.
const signY = RANGE.ceiling - 1.1;
const upperWallInset = 0.7;

// The distant digits are only a few pixels wide. Bias the mip level slightly
// to preserve their counters while keeping filtering as the player moves.
const sharpen: MeshBasicMaterial["onBeforeCompile"] = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <map_fragment>",
    "diffuseColor *= texture2D(map, vMapUv, -0.8);",
  );
};

function buildMarkers() {
  const ink = distanceInk(distances);
  const panels: BoxGeometry[] = [];
  for (const [row, distance] of distances.entries()) {
    const height = 0.47 + 0.009 * distance;
    const width = (height * ink.widths[row]) / ink.height;
    const z = RANGE.firingLine - distance;
    for (const side of [-1, 1]) {
      const wall = RANGE.x + side * (RANGE.halfWidth - upperWallInset);
      const sign = new BoxGeometry(width, height, 0.1);
      const { uv, normal } = sign.attributes;
      for (let i = 0; i < uv.count; i++) {
        if (normal.getZ(i) > 0)
          uv.setXY(
            i,
            (uv.getX(i) * ink.widths[row]) / ink.width,
            1 - (row + 1 - uv.getY(i)) / distances.length,
          );
        else uv.setXY(i, 0.01, 0.99);
      }
      if (distance <= 10) {
        // The near labels sit flush against the wall at the measured tick.
        sign
          .rotateY((-side * Math.PI) / 2)
          .translate(wall - side * 0.05, signY, z);
      } else {
        // The 25 m signs also need to clear the nearest target hangers.
        const arm =
          RANGE.pierInset - upperWallInset + (distance === 25 ? 1.5 : 0);
        const bracket = new BoxGeometry(arm, 0.14, 0.1);
        for (let i = 0; i < bracket.attributes.uv.count; i++)
          bracket.attributes.uv.setXY(i, 0.01, 0.99);
        panels.push(
          bracket.translate(wall - (side * arm) / 2, signY, z - 0.05),
        );
        sign.translate(wall - side * (arm + width / 2), signY, z - 0.05);
      }
      panels.push(sign);
    }
  }
  return { geometry: mergeGeometries(panels), ink: ink.map };
}

export function DistanceMarkers() {
  const [{ geometry, ink }] = useState(buildMarkers);
  useEffect(() => () => ink.dispose(), [ink]);
  return (
    <mesh name="range:distance-markers" geometry={geometry}>
      <meshBasicMaterial
        map={ink}
        toneMapped={false}
        onBeforeCompile={sharpen}
      />
    </mesh>
  );
}
