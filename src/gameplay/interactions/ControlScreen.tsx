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
  SCREEN_THICKNESS,
  BOARD_WIDTH,
} from "@/constants/basketball";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { impactRef } from "@/gameplay/impacts/impactSurface";
import { roundedRect, screenHousing } from "./boardHousing";
import { createControlDisplay, type ControlContent } from "./display";
import type { WorldScreen } from "./WorldScreens";

const sizes = {
  standard: {
    width: BOARD_WIDTH,
    height: BOARD_HEIGHT,
    housing: screenHousing(),
    faceWidth: BOARD_WIDTH - 0.08,
    faceHeight: BOARD_HEIGHT - 0.08,
    radius: 0.045,
    cursorScale: 1,
  },
  compact: {
    width: 0.45,
    height: 0.6,
    housing: screenHousing(0.45, 0.6, 0.036),
    faceWidth: 0.42,
    faceHeight: 0.56,
    radius: 0.019,
    cursorScale: 0.36,
  },
};

function makeFace(
  map: Texture,
  { faceWidth: width, faceHeight: height, radius }: typeof sizes.standard,
) {
  // ShapeGeometry supplies local metres as UVs. Map the entire HTML viewport
  // onto the same rounded face that is ray-tested by the player.
  const geometry = new ShapeGeometry(roundedRect(width, height, radius));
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
  material.customProgramCacheKey = () => "control-screen-" + width;
  // Composite in surface UVs to clip the pointer at the rounded bezel.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.arrow = { value: arrow };
    shader.uniforms.cursor = { value: cursor };
    // Reflect the unnormalized view vector at the flat panel, then blur
    // the room down to the broad light of the ceiling. The display stays
    // self-lit underneath the coating, including the cursor.
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec4 vReflection;",
      )
      .replace(
        "#include <project_vertex>",
        `
        #include <project_vertex>
        vec3 ray = (modelMatrix * vec4(transformed, 1.)).xyz - cameraPosition;
        vec3 panelNormal = normalize(modelMatrix[2].xyz);
        vReflection = vec4(reflect(ray, panelNormal), -dot(ray, panelNormal));
      `,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `
      #include <common>
      varying vec4 vReflection;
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
      vec4 reflected = vReflection / length(vReflection.xyz);
      float grazing = 1. - clamp(reflected.w, 0., 1.);
      float ceiling = smoothstep(-.3, .6, reflected.y);
      float sheen = (.003 + .014 * ceiling) * (1. + 4. * grazing * grazing);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.83, .91, 1.), sheen);
    `,
      );
  };
  const face = new Mesh(geometry, material);
  face.position.z = SCREEN_THICKNESS / 2 + 0.001;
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

type ScreenDisplay = ReturnType<typeof createControlDisplay> &
  Pick<WorldScreen, "press">;
type CustomContent = {
  title: string;
  createDisplay: () => ScreenDisplay;
};

export function ControlScreen({
  position,
  yaw = 0,
  tilt = 0,
  size = "standard",
  content,
  onReset,
}: {
  position: [number, number, number];
  yaw?: number;
  tilt?: number;
  size?: keyof typeof sizes;
} & (
  | { content: ControlContent; onReset: () => void }
  | { content: CustomContent; onReset?: never }
)) {
  const dimensions = sizes[size];
  const { screens } = useEquipment();
  const reset = useEffectEvent(() => onReset?.());
  const mount = useRef<Group>(null);
  const update = useRef<((dt: number) => void) | null>(null);

  useLayoutEffect(() => {
    const display: ScreenDisplay =
      "createDisplay" in content
        ? content.createDisplay()
        : createControlDisplay(content, () => reset());
    const { face, cursor, dispose } = makeFace(display.map, dimensions);
    face.name = content.title;
    mount.current!.add(face);
    face.updateWorldMatrix(true, false);
    const panel = {
      face,
      width: dimensions.faceWidth,
      height: dimensions.faceHeight,
      buttonAt: display.buttonAt,
      press: display.press,
    };
    const unregister = screens.register(panel);
    update.current = (dt) => {
      const pointer = screens.hovered === panel ? screens.pointer : null;
      display.update(dt, pointer);
      if (pointer) {
        cursor.set(
          pointer.x,
          1 - pointer.y,
          MathUtils.damp(cursor.z, dimensions.cursorScale, 32, dt),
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
  }, [content, screens, dimensions]);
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
        args={[
          dimensions.width / 2,
          dimensions.height / 2,
          SCREEN_THICKNESS / 2,
        ]}
        restitution={0.5}
      />
      <group ref={mount}>
        <mesh
          name="Control screen housing"
          geometry={dimensions.housing}
          castShadow
          receiveShadow
        >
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
