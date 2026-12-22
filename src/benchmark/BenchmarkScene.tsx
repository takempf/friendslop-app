import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ComponentProps,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  CapsuleCollider,
  RigidBody,
  useBeforePhysicsStep,
  type RapierRigidBody,
} from "@react-three/rapier";
import { Vector3 } from "three";
import type { Weather } from "@/world/environment/weather/Weather";
import { GameScene } from "@/app/GameScene";
import { FirstPersonPlayer } from "@/games/FirstPersonPlayer";
import type { PlayerController } from "@/gameplay/player/PlayerController";
import { PLAYER_COLLISION_GROUPS } from "@/constants/physics";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { useEquipmentController } from "@/gameplay/equipment/EquipmentController";
import {
  physicsRemainder,
  PLAYER_VIEW_PRIORITY,
} from "@/engine/physics/frameOrder";
import {
  GameSyncProvider,
  useGameSync,
} from "@/engine/networking/GameSyncProvider";
import { benchmarkHeight } from "./route";
import type { Replay } from "./replay";

const Context = createContext<Replay | null>(null);

// Only the player path and input are scripted. Use the normal equipment
// controller, player rules and Rapier bodies for everything released.
function ReplayPlayer({
  behaviors,
  beforeInput,
}: ComponentProps<typeof PlayerController>) {
  const run = useContext(Context)!;
  const camera = useThree((s) => s.camera);
  const { heldEntityRef, bodyRefs, completedEye } = useEquipment();
  const { sync, myId } = useGameSync();
  useEffect(() => run.watchShots(sync!.world, myId), [run, sync, myId]);
  const body = useRef<RapierRigidBody>(null);
  const previousScene = useRef<string>(undefined);
  const phase = useRef(0);
  const ground = useRef<[number, number]>([0, 0]);
  const step = useEquipmentController({
    active: true,
    lastGroundPos: ground,
    behaviors,
    phase,
    replayFrame: run.input,
  });
  useFrame((_, dt) => {
    phase.current = physicsRemainder(phase.current, dt);
    (completedEye.current ??= new Vector3()).copy(camera.position);
  }, PLAYER_VIEW_PRIORITY);
  useBeforePhysicsStep(() => {
    const { x, y, z } = camera.position;
    const position = { x, y: y - 0.83, z };
    body.current!.setTranslation(position, true);
    ground.current[0] = x;
    ground.current[1] = z;
    const held = heldEntityRef.current;
    const cut = previousScene.current !== run.frame.shot;
    previousScene.current = run.frame.shot;
    const command = run.command(camera, held);
    beforeInput(command.deadlineMs, position);
    step(command, position, 0.83);
    if ((held < 0 || cut) && heldEntityRef.current >= 0) {
      // A cut starts with gear in hand. Never sweep a kinematic pickup
      // from a distant rack through the intervening rooms.
      const item = bodyRefs.current[heldEntityRef.current]!;
      item.setTranslation(item.nextTranslation(), true);
    }
  });
  useFrame(({ scene }) => {
    const p =
      run.frame.shot === "court"
        ? bodyRefs.current[0]?.translation()
        : undefined;
    run.observe(sync!.world, myId, p, scene);
  });
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false}>
      <CapsuleCollider
        args={[0.5, 0.5]}
        collisionGroups={PLAYER_COLLISION_GROUPS}
      />
    </RigidBody>
  );
}

export function BenchmarkScene({
  run,
  weather,
  sceneHeight = benchmarkHeight,
  outputHeight = benchmarkHeight,
}: {
  run: Replay;
  weather?: Weather;
  sceneHeight?: number;
  outputHeight?: number;
}) {
  return (
    <GameSyncProvider roomName={null}>
      <Context.Provider value={run}>
        <GameScene
          active
          sceneHeight={sceneHeight}
          outputHeight={outputHeight}
          benchmark={{
            now: run.now,
            weather,
            skyTime: run.skyTime,
            props: run.props,
            player: <FirstPersonPlayer active controller={ReplayPlayer} />,
          }}
        />
      </Context.Provider>
    </GameSyncProvider>
  );
}
