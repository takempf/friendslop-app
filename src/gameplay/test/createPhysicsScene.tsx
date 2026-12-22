import { Suspense, useEffect, useLayoutEffect, type ReactNode } from "react";
import { createRoot, extend, useThree } from "@react-three/fiber";
import { Physics } from "@react-three/rapier";
import { type WebGLRenderer, Object3D, Texture, TextureLoader } from "three";
import { expect, vi, onTestFinished } from "vitest";
import { PHYSICS_PRIORITY, PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { BASE_FOV } from "@/gameplay/player/fieldOfView";

extend({ Object3D });

export async function createPhysicsScene(startupSeconds = 0) {
  function Ready({ onReady }: { onReady: () => void }) {
    const advance = useThree((s) => s.advance);
    // Fiber subscribes in layout. Rapier registers step callbacks in passive
    // effects. Optionally deliver a frame in that window before play begins.
    useLayoutEffect(() => {
      if (startupSeconds > 0) advance(startupSeconds, false);
    }, [advance]);
    useEffect(onReady, [onReady]);
    return null;
  }

  // Supply only a renderer stub. Fiber owns the callbacks and Rapier owns the clock.
  // The physics suites have no image decoder. Native rendering uses the real maps.
  const images = vi
    .spyOn(TextureLoader.prototype, "load")
    .mockImplementation((url, done) => {
      const texture = new Texture<HTMLImageElement>();
      texture.name = url;
      done?.(texture);
      return texture;
    });
  onTestFinished(() => images.mockRestore());
  const canvas = document.createElement("canvas");
  const root = createRoot(canvas);
  await root.configure({
    frameloop: "never",
    camera: { fov: BASE_FOV },
    size: { width: 800, height: 600, top: 0, left: 0 },
    gl: {
      domElement: canvas,
      getRenderTarget: () => ({ width: 800, height: 600 }),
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
