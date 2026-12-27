import { gameConfig } from "@/config";
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as THREE from "three";
import { TargetingSystem } from "./TargetingSystem";
import { ResetButtonProvider } from "./providers/resetButtonProvider";
import { INTERACTION_RANGE, SCOREBOARDS } from "@/constants/basketball";
import type {
  TargetProvider,
  TargetingContext,
  TargetingConfig,
} from "./types";

describe("TargetingSystem", () => {
  let system: TargetingSystem;
  let camera: THREE.PerspectiveCamera;
  let ctx: TargetingContext;
  let config: TargetingConfig;

  beforeEach(() => {
    system = new TargetingSystem();

    camera = new THREE.PerspectiveCamera(90, 1.0, 0.1, 100);
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -1);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    ctx = {
      camera,
      aspect: 1.0,
      isHoldingEquipment: false,
      cameraPosition: new THREE.Vector3(0, 0, 0),
    };

    config = {
      aimAssistDiameter: 0.1,
      aimAssistGrabDiameter: 0.15,
      aimAssistSmoothing: 12,
      aimAssistSlowdown: 0.45,
      aimAssistMouseScale: 0,
      aimAssistStrength: 0,
      aimAssistPitchStrength: 0,
      showAimAssistCircle: false,
      showTargetDebug: false,
      tiebreakEpsilon: 0.05,
      releaseRadiusMult: 1.25,
    };
  });

  it("handles provider registration and unregistration", () => {
    const provider: TargetProvider = {
      kind: "test",
      isActive: () => true,
      collect: (_ctx, out) => {
        out.push({
          id: "test:1",
          kind: "test",
          point: new THREE.Vector3(0, 0, -5),
        });
      },
    };

    const unreg = system.registerProvider(provider);
    expect(system.getProviders().has(provider)).toBe(true);

    const state = system.update(ctx, config, 0.016);
    expect(state.targetId).toBe("test:1");

    unreg();
    expect(system.getProviders().has(provider)).toBe(false);

    const stateAfter = system.update(ctx, config, 0.016);
    expect(stateAfter.targetId).toBeNull();
  });

  function competingTargets() {
    const items = [0, 1, 2].map((index) => ({
      kind: "equipment",
      id: "item:" + index,
      index,
      point: new THREE.Vector3(0.3 - index * 0.1, 0, -5),
      centerHitDistance: index === 0 ? 4.9 : -1,
    }));
    system.registerProvider({
      kind: "equipment",
      isActive: () => true,
      collect: (_, out) => out.push(...items),
    });
    expect(system.update(ctx, config, 0).targetIndex).toBe(0);
    return (index: number, dt: number, blocked = -1) => {
      for (const item of items)
        item.centerHitDistance = item.index === index ? 4.9 : -1;
      return system.update(
        ctx,
        config,
        dt,
        (_, point) => point === items[blocked]?.point,
      );
    };
  }

  it.each([30, 60, 120, 144])(
    "transfers a sticky lock after 75 ms of steady aim at %i Hz",
    (hz) => {
      const aim = competingTargets();
      // A long frame before the first direct hit contributes no dwell time.
      expect(aim(2, 0.2).targetIndex).toBe(0);
      for (let frame = 1; frame < Math.ceil(0.075 * hz); frame++)
        expect(aim(2, 1 / hz).targetIndex).toBe(0);
      expect(aim(2, 1 / hz)).toMatchObject({
        targetId: "item:2",
        targetIndex: 2,
        targetKind: "equipment",
      });
      expect(system.getLockedTargetId()).toBe("item:2");
      expect(aim(-1, 0.3).targetIndex).toBe(2);
    },
  );

  it("requires uninterrupted time on one visible candidate and immediately drops a blocked lock", () => {
    const aim = competingTargets();
    for (const [other, blocked] of [
      [1, -1],
      [-1, -1],
      [2, 2],
    ]) {
      expect(aim(2, 0.01).targetIndex).toBe(0);
      expect(aim(2, 0.05).targetIndex).toBe(0);
      expect(aim(other, 0.04, blocked).targetIndex).toBe(0);
    }
    expect(aim(2, 0.04).targetIndex).toBe(0);
    expect(aim(2, 0.01, 0).targetIndex).toBe(2);
  });

  it.each(SCOREBOARDS)(
    "switches from a pickup to the visible corner of $id",
    ({ end, button, id }) => {
      const { x, y, z } = button;
      ctx.cameraPosition.set(x - end * 1.5, y, z);
      camera.position.copy(ctx.cameraPosition);
      const point = new THREE.Vector3(x - end * 0.5, y, z + 0.5);
      system.registerProvider({
        kind: "equipment",
        assistDiameter: 1,
        isActive: () => true,
        collect: (_, out) => out.push({ id: "ball", kind: "equipment", point }),
      });
      system.registerProvider(new ResetButtonProvider());
      camera.lookAt(point);
      expect(system.update(ctx, config, 0).targetId).toBe("ball");
      camera.lookAt(x, y + 0.18, z + 0.38);
      expect(system.update(ctx, config, 0.01).targetId).toBe("ball");
      expect(system.update(ctx, config, 0.08).targetId).toBe(id);
    },
  );

  it.each(SCOREBOARDS)(
    "enables $id only in reach and empty-handed",
    ({ end, button, id }) => {
      system.registerProvider(new ResetButtonProvider());
      function aim(distance: number) {
        ctx.cameraPosition.copy(button);
        ctx.cameraPosition.x -= end * distance;
        camera.position.copy(ctx.cameraPosition);
        camera.lookAt(button);
        return system.update(ctx, config, 1 / 60).targetId;
      }
      expect(aim(INTERACTION_RANGE + 0.01)).toBeNull();
      expect(aim(INTERACTION_RANGE - 0.01)).toBe(id);
      ctx.isHoldingEquipment = true;
      expect(aim(1)).toBeNull();
    },
  );

  it.each([
    ["portrait", 390, 844],
    ["landscape", 844, 390],
    ["desktop", 1920, 1080],
  ])(
    "locks inside a circle 20%% of the shorter side in %s",
    (_, width, height) => {
      ctx.aspect = camera.aspect = width / height;
      camera.updateProjectionMatrix();
      config.aimAssistDiameter = gameConfig.aimAssistDiameter;
      const radius = 0.1 * Math.min(width, height);
      const lock = (x: number, y: number) => {
        const fresh = new TargetingSystem();
        const point = new THREE.Vector3(
          (2 * x) / width,
          (2 * y) / height,
          0.9,
        ).unproject(camera);
        fresh.registerProvider({
          kind: "shooting-target",
          isActive: () => true,
          collect: (_ctx, out) =>
            out.push({ id: "face", kind: "shooting-target", point }),
        });
        return fresh.update(ctx, config, 0).targetId;
      };
      for (const [x, y] of [
        [1, 0],
        [0, 1],
        [-Math.SQRT1_2, Math.SQRT1_2],
      ]) {
        expect(lock(x * radius * 0.98, y * radius * 0.98)).toBe("face");
        expect(lock(x * radius * 1.02, y * radius * 1.02)).toBeNull();
      }
    },
  );

  it("drops combat locks when assist is disabled but still selects interactions", () => {
    const collect = vi.fn();
    for (const kind of ["shooting-target", "hoop", "world-action"]) {
      system.registerProvider({
        kind,
        isActive: () => true,
        collect(_ctx, out) {
          collect(kind);
          out.push({ id: kind, kind, point: new THREE.Vector3(0, 0, -5) });
        },
      });
    }
    ctx.isHoldingEquipment = true;
    ctx.autoAim = true;
    expect(system.update(ctx, config, 1 / 60).targetKind).toBe(
      "shooting-target",
    );
    collect.mockClear();
    ctx.autoAim = false;
    expect(system.update(ctx, config, 1 / 60).targetKind).toBe("world-action");
    expect(collect).toHaveBeenCalledExactlyOnceWith("world-action");
  });

  it("swaps active providers when hold state changes", () => {
    const ballProvider: TargetProvider = {
      kind: "basketball",
      isActive: (c) => !c.isHoldingEquipment,
      collect: (_ctx, out) => {
        out.push({
          id: "ball:0",
          kind: "basketball",
          point: new THREE.Vector3(0, 0, -5),
        });
      },
    };

    const hoopProvider: TargetProvider = {
      kind: "hoop",
      isActive: (c) => c.isHoldingEquipment,
      collect: (_ctx, out) => {
        out.push({
          id: "hoop",
          kind: "hoop",
          point: new THREE.Vector3(0, 0, -5),
        });
      },
    };

    system.registerProvider(ballProvider);
    system.registerProvider(hoopProvider);

    // Empty handed
    ctx.isHoldingEquipment = false;
    let state = system.update(ctx, config, 0.016);
    expect(state.targetId).toBe("ball:0");
    expect(state.targetKind).toBe("basketball");

    // Holding ball -> switches to hoop
    ctx.isHoldingEquipment = true;
    state = system.update(ctx, config, 0.016);
    expect(state.targetId).toBe("hoop");
    expect(state.targetKind).toBe("hoop");
  });

  it("skips an occluded candidate in favor of the next best candidate", () => {
    const provider: TargetProvider = {
      kind: "mixed",
      isActive: () => true,
      collect: (_ctx, out) => {
        // Candidate 1 is dead center but occluded
        out.push({
          id: "blocked:1",
          kind: "mixed",
          point: new THREE.Vector3(0, 0, -5),
        });
        // Candidate 2 is slightly off center and not occluded
        out.push({
          id: "visible:2",
          kind: "mixed",
          point: new THREE.Vector3(0.05, 0, -5),
        });
      },
    };

    system.registerProvider(provider);

    const isOccluded = (_from: THREE.Vector3, to: THREE.Vector3): boolean => {
      // Block Candidate 1
      return to.x === 0;
    };

    const state = system.update(ctx, config, 0.016, isOccluded);
    expect(state.targetId).toBe("visible:2");
  });

  it("drops the locked target when it becomes occluded", () => {
    let occlude = false;
    const provider: TargetProvider = {
      kind: "test",
      isActive: () => true,
      collect: (_ctx, out) => {
        out.push({
          id: "target:1",
          kind: "test",
          point: new THREE.Vector3(0, 0, -5),
        });
      },
    };

    system.registerProvider(provider);

    const isOccluded = () => occlude;

    let state = system.update(ctx, config, 0.016, isOccluded);
    expect(state.targetId).toBe("target:1");
    expect(system.getLockedTargetId()).toBe("target:1");

    // Occlude target on next frame
    occlude = true;
    state = system.update(ctx, config, 0.016, isOccluded);
    expect(state.targetId).toBeNull();
    expect(system.getLockedTargetId()).toBeNull();
  });
  it("clears the lock when the owning provider unregisters, even though ids are not kind-prefixed", () => {
    const provider: TargetProvider = {
      kind: "basketball",
      isActive: () => true,
      collect: (_ctx, out) => {
        out.push({
          id: "ball:3",
          kind: "basketball",
          point: new THREE.Vector3(0, 0, -5),
        });
      },
    };

    const unreg = system.registerProvider(provider);
    system.update(ctx, config, 0.016);
    expect(system.getLockedTargetId()).toBe("ball:3");

    unreg();
    expect(system.getLockedTargetId()).toBeNull();
  });

  it("reports occluded candidates for the debug HUD without letting them win", () => {
    const provider: TargetProvider = {
      kind: "test",
      isActive: () => true,
      collect: (_ctx, out) => {
        out.push({
          id: "blocked",
          kind: "test",
          point: new THREE.Vector3(0, 0, -5),
        });
      },
    };

    system.registerProvider(provider);

    const state = system.update(ctx, config, 0.016, () => true);
    expect(state.targetId).toBeNull();

    const scored = system.getScoredCandidates();
    expect(scored).toHaveLength(1);
    expect(scored[0].candidate.id).toBe("blocked");
    expect(scored[0].occluded).toBe(true);
  });

  it("smooths reticle position when switching between candidate targets instead of teleporting instantly", () => {
    let activeId = "target:1";
    const provider: TargetProvider = {
      kind: "test",
      isActive: () => true,
      collect: (_ctx, out) => {
        if (activeId === "target:1") {
          out.push({
            id: "target:1",
            kind: "test",
            point: new THREE.Vector3(0.1, 0, -5),
          });
        } else {
          out.push({
            id: "target:2",
            kind: "test",
            point: new THREE.Vector3(-0.1, 0, -5),
          });
        }
      },
    };

    system.registerProvider(provider);

    // Lock onto target 1 over several frames until converged
    for (let i = 0; i < 30; i++) {
      system.update(ctx, config, 0.016);
    }
    const state1 = system.update(ctx, config, 0.016);
    const target1X = state1.screenX;
    expect(state1.targetId).toBe("target:1");
    expect(target1X).toBeGreaterThan(0.01);

    // Switch active target to target 2
    activeId = "target:2";
    const switchFrameState = system.update(ctx, config, 0.016);
    expect(switchFrameState.targetId).toBe("target:2");

    // Reticle has not teleported instantly to target 2's position (-0.02), but is moving smoothly towards it
    expect(switchFrameState.screenX).toBeLessThan(target1X);
    expect(switchFrameState.screenX).toBeGreaterThan(-0.02);
  });
});
