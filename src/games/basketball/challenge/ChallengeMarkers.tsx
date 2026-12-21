import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  CanvasTexture,
  SRGBColorSpace,
  Vector3,
} from "three";
import { COURT, RIM_OFFSET } from "@/constants/basketball";
import { gameFont } from "@/utils/gameFont";
import type { ThreePointChallenge } from "./challenge";

const pillarHeight = 4.8;

// An open, outward-facing cylinder leaves the sightline clear inside the
// zone. Soften the glow on approach and fade the upper end into the air.
const pillarVertex = /* glsl */ `
  varying vec2 coord;
  varying float visibility;
  void main() {
    coord = uv;
    vec4 world = modelMatrix * vec4(position, 1.);
    float radius = length(modelMatrix[0].xz);
    float distanceToZone = length(cameraPosition.xz - modelMatrix[3].xz) - radius;
    visibility = smoothstep(0., .9, distanceToZone);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const pillarFragment = /* glsl */ `
  varying vec2 coord;
  varying float visibility;
  void main() {
    float h = coord.y;
    float angle = coord.x * 6.2831853;
    float rays = pow(.5 + .5 * cos(12. * angle + sin(7. * angle)), 8.);
    float base = exp(-10. * h);
    float glow = (.48 + .41 * rays + .3 * base) * (1. - smoothstep(.1, 1., h));
    vec3 amber = mix(vec3(1., .3, .035), vec3(1., .78, .34), base);
    gl_FragColor = vec4(amber, visibility * glow);
    #include <colorspace_fragment>
  }
`;

function Marker({
  number,
  active,
  ready,
}: {
  number: number;
  active: boolean;
  ready: boolean;
}) {
  const [map] = useState(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  });
  const texture = useRef(map);
  useEffect(() => () => map.dispose(), [map]);
  useLayoutEffect(() => {
    const ctx = (texture.current.image as HTMLCanvasElement).getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 256, 256);
    const navy = "#0d1b35";
    const accent = ready ? "#69f4bb" : "#ff8024";
    const disk = (radius: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(128, 128, radius, 0, 2 * Math.PI);
      ctx.fill();
    };
    disk(128, navy);
    disk(121, "white");
    disk(111, navy);
    if (active) disk(103, accent);
    ctx.fillStyle = active ? navy : "white";
    ctx.font = gameFont(144, 800);
    ctx.textAlign = "center";
    ctx.fillText(String(number), 128, 188);
    // The arrow on each marker points toward the assigned rim.
    ctx.beginPath();
    ctx.moveTo(128, 36);
    ctx.lineTo(152, 60);
    ctx.lineTo(104, 60);
    ctx.fill();
    texture.current.needsUpdate = true;
  }, [active, ready, number]);
  return (
    <mesh rotation-x={-Math.PI / 2} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        map={map}
        transparent
        opacity={active ? 1 : 0.62}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-2}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}

export function ChallengeMarkers({ game }: { game: ThreePointChallenge }) {
  useSyncExternalStore(game.subscribe, game.snapshot);
  const [forward] = useState(() => new Vector3());
  useFrame(({ camera }) => {
    if (!game.active || !game.current || game.onSpot) return;
    const arrow = document.getElementById("challenge-direction");
    if (!arrow) return;
    camera.getWorldDirection(forward);
    const dx = game.current.x - camera.position.x;
    const dz = game.current.z - camera.position.z;
    const angle = Math.atan2(
      forward.x * dz - forward.z * dx,
      forward.x * dx + forward.z * dz,
    );
    arrow.style.rotate = `${angle}rad`;
  });
  if (!game.active || game.phase === "settling") return null;
  const rimX = COURT.x + game.end * RIM_OFFSET;
  const current = game.current;
  return (
    <>
      <mesh
        name="3PT light pillar"
        position={[current.x, pillarHeight / 2 + 0.006, current.z]}
        scale={[current.radius, 1, current.radius]}
      >
        <cylinderGeometry args={[1, 1, pillarHeight, 48, 1, true]} />
        <shaderMaterial
          vertexShader={pillarVertex}
          fragmentShader={pillarFragment}
          transparent
          blending={AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {game.spots.map(({ x, z, radius }, i) =>
        i < game.index ? null : (
          <group
            key={i}
            name={`3PT spot ${i + 1}`}
            position={[x, 0.006, z]}
            rotation-y={Math.atan2(x - rimX, z - COURT.z)}
            scale={2 * radius}
          >
            <Marker
              number={i + 1}
              active={i === game.index}
              ready={i === game.index && game.onSpot}
            />
          </group>
        ),
      )}
    </>
  );
}
