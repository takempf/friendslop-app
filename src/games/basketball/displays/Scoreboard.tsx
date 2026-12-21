import { useEffect, useState } from "react";
import { GOAL_BAY, SCOREBOARDS } from "@/constants/basketball";
import { fluteInset } from "@/world/summit/architecture/fluting";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { ResetButton } from "./ResetButton";
import {
  createScoreboard,
  frameHeight,
  frameWidth,
  standings,
} from "./display";

const centerY = (GOAL_BAY.sill + GOAL_BAY.head) / 2;
const thickness = 0.03;

export function Scoreboard() {
  const { scores, myId, myName, myColorIndex, myEmojiIndex, connectedPeers } =
    useGameSync();
  const [display] = useState(createScoreboard);
  useEffect(() => display.dispose, [display]);

  useEffect(() => {
    display.update(
      standings(
        {
          id: myId,
          name: myName,
          colorIndex: myColorIndex,
          emojiIndex: myEmojiIndex,
        },
        connectedPeers,
        scores,
      ),
    );
  }, [
    display,
    scores,
    myId,
    myName,
    myColorIndex,
    myEmojiIndex,
    connectedPeers,
  ]);

  return (
    <>
      {SCOREBOARDS.map((board) => (
        <group
          key={board.id}
          position={[board.wallX, 0, board.z]}
          rotation={[0, (-board.end * Math.PI) / 2, 0]}
        >
          {/* Local +Z faces the court. Seat the case against the back of the recess. */}
          <mesh position={[0, centerY, -fluteInset + thickness / 2]}>
            <boxGeometry args={[frameWidth, frameHeight, thickness]} />
            <meshStandardMaterial
              color="#151b25"
              roughness={0.5}
              metalness={0.35}
            />
          </mesh>
          <mesh
            geometry={display.geometry}
            material={display.material}
            position={[0, centerY, -fluteInset + thickness + 0.004]}
          />
          <ResetButton board={board} />
        </group>
      ))}
    </>
  );
}
