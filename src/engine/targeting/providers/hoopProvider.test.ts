import { describe, it, expect } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { computeHoopAimPoint, HoopProvider } from "./hoopProvider";
import {
  BACKBOARD_SQUARE_WIDTH,
  BACKBOARD_SQUARE_HEIGHT,
  COURT,
  HOOPS,
  RIM_Y,
} from "@/constants/basketball";
import type {
  TargetCandidate,
  TargetingContext,
} from "@/engine/targeting/types";

describe.each(HOOPS)("aiming at end $end", (hoop) => {
  const { end, faceX, rim } = hoop;
  it.each([
    [0, 5, 0],
    [-5, 5, -0.5],
    [5, 5, 0.5],
    [-7, 0, -1],
    [7, 0, 1],
    [-5, -2, -1],
    [5, -2, 1],
  ])(
    "tracks the square from wing offset %i and depth %i",
    (wing, depth, offset) => {
      const camera = new Vector3(faceX - end * depth, 1.8, rim.z + wing);
      const out = new Vector3();
      expect(computeHoopAimPoint(hoop, camera, out)).toBe(out);
      expect(out.x).toBeCloseTo(faceX - end * 0.05, 5);
      expect(out.y).toBeCloseTo(RIM_Y + BACKBOARD_SQUARE_HEIGHT, 5);
      expect(out.z).toBeCloseTo(
        rim.z + (offset * BACKBOARD_SQUARE_WIDTH) / 2,
        5,
      );
    },
  );
});

describe("HoopProvider", () => {
  const ctx: TargetingContext = {
    camera: new PerspectiveCamera(),
    aspect: 1,
    isHoldingEquipment: true,
    cameraPosition: new Vector3(COURT.x, 1.8, COURT.z),
  };

  it("is active only when holding a ball", () => {
    const provider = new HoopProvider();
    expect(provider.isActive({ ...ctx, isHoldingEquipment: false })).toBe(
      false,
    );
    expect(provider.isActive({ ...ctx, heldEquipmentKind: "basketball" })).toBe(
      true,
    );
    expect(provider.isActive({ ...ctx, heldEquipmentKind: "gun" })).toBe(false);
  });

  it("offers independent, stable targets at both ends", () => {
    const provider = new HoopProvider();
    const candidates: TargetCandidate[] = [];
    provider.collect(ctx, candidates);
    expect(candidates).toHaveLength(2);
    expect(candidates[0].id).not.toEqual(candidates[1].id);
    const next: TargetCandidate[] = [];
    provider.collect(ctx, next);
    HOOPS.forEach((hoop, i) => {
      expect(candidates[i].kind).toBe("hoop");
      expect(candidates[i].index).toBe(i);
      expect(candidates[i].point).toEqual(
        computeHoopAimPoint(hoop, ctx.cameraPosition),
      );
      expect(next[i].id).toBe(candidates[i].id);
    });
  });
});
