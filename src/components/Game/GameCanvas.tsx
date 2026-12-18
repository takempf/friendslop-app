import { Suspense, useEffect } from "react";
import { gameCamera } from "./camera";
import { Canvas, type CanvasProps } from "@react-three/fiber";

function SceneReady({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

interface GameCanvasProps extends CanvasProps {
  onSceneReady?: () => void;
}

export function GameCanvas({
  children,
  onSceneReady,
  ...props
}: GameCanvasProps) {
  return (
    <Canvas shadows camera={gameCamera} id="game-container" {...props}>
      {/* Keep Rapier and model loading inside the renderer. Suspending Canvas
          itself can schedule R3F teardown on Strict Mode's effect replay. */}
      <Suspense fallback={null}>
        {children}
        {onSceneReady && <SceneReady onReady={onSceneReady} />}
      </Suspense>
    </Canvas>
  );
}
