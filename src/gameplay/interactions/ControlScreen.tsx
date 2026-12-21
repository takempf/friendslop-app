import { useLayoutEffect, useRef, useEffectEvent } from "react";
import { useFrame } from "@react-three/fiber";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import {
  CanvasTexture,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  ShapeGeometry,
  Vector3,
  type Group,
  type Texture,
} from "three";
import {
  BOARD_HEIGHT,
  BOARD_THICKNESS,
  BOARD_WIDTH,
} from "@/constants/basketball";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { impactRef } from "@/gameplay/impacts/impactSurface";
import { board, extrusion, roundedRect } from "./boardHousing";
import { createControlDisplay, type ControlContent } from "./display";

const width = BOARD_WIDTH - 0.08;
const height = BOARD_HEIGHT - 0.08;

function makeFace(map: Texture) {
  // ShapeGeometry supplies local metres as UVs. Map the entire HTML viewport
  // onto the same rounded face that is ray-tested by the player.
  const geometry = new ShapeGeometry(roundedRect(width, height, 0.045));
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, 0.5 + uv.getX(i) / width, 0.5 + uv.getY(i) / height);

  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 120;
  const ctx = canvas.getContext("2d")!;
  ctx.lineJoin = "round";
  ctx.lineWidth = 10;
  ctx.strokeStyle = "#050505";
  ctx.fillStyle = "white";
  ctx.beginPath();
  ctx.moveTo(7, 7);
  ctx.lineTo(87, 63);
  ctx.lineTo(53, 67);
  ctx.lineTo(72, 101);
  ctx.lineTo(50, 112);
  ctx.lineTo(32, 77);
  ctx.lineTo(10, 100);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const arrow = new CanvasTexture(canvas);
  const cursor = new Vector3();
  const material = new MeshBasicMaterial({ map, toneMapped: false });
  // Composite in surface UVs to clip the pointer at the rounded bezel.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.arrow = { value: arrow };
    shader.uniforms.cursor = { value: cursor };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `
      #include <common>
      uniform sampler2D arrow;
      uniform vec3 cursor;
    `,
      )
      .replace(
        "#include <map_fragment>",
        `
      #include <map_fragment>
      if (cursor.z > 0.) {
        vec2 p = (vMapUv - cursor.xy) * vec2(${width}, ${height});
        vec2 uv = vec2(7./96., 1.-7./120.) + p / (vec2(.08,.1) * cursor.z);
        vec4 ink = texture2D(arrow, uv);
        if (all(lessThan(abs(uv - .5), vec2(.5)))) diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb, ink.a);
      }
    `,
      );
  };
  const face = new Mesh(geometry, material);
  face.position.z = BOARD_THICKNESS / 2 + 0.002;
  return {
    face,
    cursor,
    dispose() {
      arrow.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}

export function ControlScreen({
  position,
  yaw = 0,
  tilt = 0,
  content,
  onReset,
}: {
  position: [number, number, number];
  yaw?: number;
  tilt?: number;
  content: ControlContent;
  onReset: () => void;
}) {
  const { screens } = useEquipment();
  const reset = useEffectEvent(onReset);
  const mount = useRef<Group>(null);
  const update = useRef<((dt: number) => void) | null>(null);

  useLayoutEffect(() => {
    const display = createControlDisplay(content, () => reset());
    const { face, cursor, dispose } = makeFace(display.map);
    face.name = content.title;
    mount.current!.add(face);
    face.updateWorldMatrix(true, false);
    const panel = { face, width, height, buttonAt: display.buttonAt };
    const unregister = screens.register(panel);
    update.current = (dt) => {
      const pointer = screens.hovered === panel ? screens.pointer : null;
      display.update(dt, pointer);
      if (pointer) {
        cursor.set(
          pointer.x,
          1 - pointer.y,
          MathUtils.damp(cursor.z, 1, 32, dt),
        );
      } else cursor.z = 0;
    };
    return () => {
      update.current = null;
      unregister();
      face.removeFromParent();
      dispose();
      display.dispose();
    };
  }, [content, screens]);
  useFrame((_, dt) => update.current?.(dt));

  return (
    <RigidBody
      type="fixed"
      colliders={false}
      position={position}
      rotation={[-tilt, yaw, 0, "YXZ"]}
    >
      <CuboidCollider
        ref={impactRef("enamel")}
        args={[BOARD_WIDTH / 2, BOARD_HEIGHT / 2, BOARD_THICKNESS / 2]}
        restitution={0.5}
      />
      <group ref={mount}>
        <mesh
          name="Control screen housing"
          position-z={-extrusion.depth / 2}
          castShadow
          receiveShadow
        >
          <extrudeGeometry args={[board, extrusion]} />
          <meshStandardMaterial
            color="#424954"
            roughness={0.36}
            metalness={0.45}
          />
        </mesh>
      </group>
    </RigidBody>
  );
}
