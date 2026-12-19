// @vitest-environment happy-dom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { usePointerLock } from "./usePointerLock";

it("distinguishes confirmed, fallback and unconfirmed pointer lock requests", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  const canvas = document.createElement("canvas");
  let lock!: ReturnType<typeof usePointerLock>;
  function Fixture() {
    const pointer = usePointerLock();
    useEffect(() => {
      lock = pointer;
    });
    return null;
  }
  try {
    await act(async () => root.render(<Fixture />));
    expect(lock.readLockMode()).toBe("unlocked");
    Object.defineProperty(document, "pointerLockElement", {
      value: canvas,
      configurable: true,
    });
    const request = vi
      .fn<HTMLElement["requestPointerLock"]>()
      .mockResolvedValue(undefined);
    canvas.requestPointerLock = request;
    lock.setPointerLockOnElement(canvas);
    await Promise.resolve();
    expect(request).toHaveBeenCalledExactlyOnceWith({
      unadjustedMovement: true,
    });
    expect(lock.readLockMode()).toBe("unadjusted");

    request.mockRejectedValueOnce(new Error("Unsupported"));
    lock.setPointerLockOnElement(canvas);
    await Promise.resolve();
    expect(request).toHaveBeenLastCalledWith();
    expect(lock.readLockMode()).toBe("fallback");

    request.mockReset();
    lock.setPointerLockOnElement(canvas);
    expect(lock.readLockMode()).toBe("unknown");
  } finally {
    Object.defineProperty(document, "pointerLockElement", { value: null });
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
