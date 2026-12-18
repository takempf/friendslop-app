import { Suspense, useEffect } from "react";
import { BASE_FOV } from "@/components/3d/PlayerController/fieldOfView";
import { Canvas, type CanvasProps } from "@react-three/fiber";

function SceneReady({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

interface GameCanvasProps extends CanvasProps {
  onSceneReady: () => void;
}

export function GameCanvas({
  children,
  onSceneReady,
  ...props
}: GameCanvasProps) {
  // The outer range is 1.8 km from Summit. Allow for the player's
  // position and keep the skyline clear of the sky's far-depth pass.
  return (
    <Canvas
      shadows
      camera={{ position: [0, 2, 0], fov: BASE_FOV, far: 2600 }}
      id="game-container"
      {...props}
    >
      {/* Keep Rapier and model loading inside the renderer. Suspending Canvas
          itself can schedule R3F teardown on Strict Mode's effect replay. */}
      <Suspense fallback={null}>
        {children}
        <SceneReady onReady={onSceneReady} />
      </Suspense>
    </Canvas>
  );
}
