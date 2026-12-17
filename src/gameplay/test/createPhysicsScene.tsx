import { Suspense, useEffect, type ReactNode } from "react";
import { createRoot, extend } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { type WebGLRenderer, Object3D } from "three";
import { expect, vi, onTestFinished } from "vitest";
import { PHYSICS_PRIORITY, PHYSICS_STEP } from "../frameOrder";
import { BASE_FOV } from "@/components/3d/PlayerController/fieldOfView";

extend({ Object3D });

export async function createPhysicsScene() {
  function Ready({ onReady }: { onReady: () => void }) {
    useEffect(onReady, [onReady]);
    return null;
  }

  // Supply only a renderer stub. Fiber owns the callbacks and Rapier owns the clock.
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    camera: { fov: BASE_FOV },
    size: { width: 800, height: 600, top: 0, left: 0 },
    gl: {
      domElement: canvas,
      render: vi.fn(),
      setSize: vi.fn(),
      setPixelRatio: vi.fn(),
      xr: new EventTarget(),
      forceContextLoss: vi.fn(),
    } as unknown as WebGLRenderer,
  });

  onTestFinished(() => root.unmount());
  return async (scene: ReactNode) => {
    let ready = false;
    const store = root.render(
      <Suspense fallback={null}>
        <Physics timeStep={PHYSICS_STEP} updatePriority={PHYSICS_PRIORITY}>
          {scene}
          <Ready
            onReady={() => {
              ready = true;
            }}
          />
        </Physics>
      </Suspense>,
    );
    await vi.waitFor(() => expect(ready).toBe(true), { timeout: 3000 });
    return store.getState();
  };
}
