import { GameSyncProvider } from "@/sync/GameSyncProvider";
import { Game, type GameProps } from "./Game";
import { initWarningFilters } from "@/utils/suppressDeprecationWarnings";

initWarningFilters();

export default function GameSession(props: GameProps) {
  return (
    <GameSyncProvider roomName="friendslop-lobby-1">
      <Game {...props} />
    </GameSyncProvider>
  );
}
