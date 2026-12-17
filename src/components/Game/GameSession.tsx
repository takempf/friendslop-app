import { GameSyncProvider } from "@/sync/GameSyncProvider";
import { Game } from "./Game";
import { initWarningFilters } from "@/utils/suppressDeprecationWarnings";

initWarningFilters();

export default function GameSession() {
  return (
    <GameSyncProvider roomName="friendslop-lobby-1">
      <Game />
    </GameSyncProvider>
  );
}
