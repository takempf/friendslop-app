import { Suspense, useLayoutEffect, useRef } from "react";
import { gameCamera } from "./camera";
import { startup } from "@/engine/startup";
import {
  addAfterEffect,
  Canvas,
  type CanvasProps,
  useFrame,
} from "@react-three/fiber";

function SceneReady({ onReady }: { onReady: () => void }) {
  // The after-effect is global. Only reveal the game after this canvas has
  // run a frame with the resolved scene, including any post-processing.
  const started = useRef(false);
  useFrame(() => {
    started.current = true;
  });
  useLayoutEffect(() => {
    startup?.advance("frame");
    const unsubscribe = addAfterEffect(() => {
      if (!started.current) return;
      unsubscribe();
      onReady();
    });
    return unsubscribe;
  }, [onReady]);
  return null;
}

interface GameCanvasProps extends CanvasProps {
  onSceneReady?: () => void;
}

export function GameCanvas({
  children,
  onSceneReady,
  onCreated,
  ...props
}: GameCanvasProps) {
  return (
    <Canvas
      shadows
      gl={{ antialias: false }}
      camera={gameCamera}
      id="game-container"
      onCreated={(state) => {
        startup?.advance("physics");
        onCreated?.(state);
      }}
      {...props}
    >
      {/* Keep Rapier and model loading inside the renderer. Suspending Canvas
          itself can schedule R3F teardown on Strict Mode's effect replay. */}
      <Suspense fallback={null}>
        {children}
        {onSceneReady && <SceneReady onReady={onSceneReady} />}
      </Suspense>
    </Canvas>
  );
}
