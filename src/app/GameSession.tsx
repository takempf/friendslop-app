import { useState } from "react";
import {
  ChallengeContext,
  ThreePointChallenge,
} from "@/games/basketball/challenge/challenge";
import { GameSyncProvider } from "@/engine/networking/GameSyncProvider";
import { Game, type GameProps } from "./Game";
import { initWarningFilters } from "@/utils/suppressDeprecationWarnings";

initWarningFilters();

export default function GameSession(props: GameProps) {
  const [challenge] = useState(() => new ThreePointChallenge());
  return (
    <GameSyncProvider roomName="friendslop-lobby-1">
      <ChallengeContext value={challenge}>
        <Game {...props} />
      </ChallengeContext>
    </GameSyncProvider>
  );
}
