import { PerspectiveCamera } from "three";
import { it, expect } from "vitest";
import { exteriorVisible } from "./visibility";
import { RANGE } from "@/constants/range";
import { COURT } from "@/constants/basketball";
import { LAB } from "@/constants/lab";

it("skips the sky behind the gallery wall but keeps both actual sightlines", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  camera.position.set(COURT.x, 1.83, LAB.z);
  camera.lookAt(LAB.back, 2, LAB.z);
  expect(exteriorVisible(camera)).toBe(false);
  camera.lookAt(COURT.x, 2, COURT.z);
  expect(exteriorVisible(camera)).toBe(true);
  camera.lookAt(14, 2, LAB.z);
  expect(exteriorVisible(camera)).toBe(true);
  camera.position.set(-12, 1.83, LAB.z);
  expect(exteriorVisible(camera)).toBe(true);
  camera.lookAt(LAB.back, 2, LAB.z);
  expect(exteriorVisible(camera)).toBe(false);
});

it("only sees sky through the exposed end of the gym entrance wall", () => {
  const camera = new PerspectiveCamera(15, 1, 0.1, 2600);
  for (const end of [-1, 1]) {
    const x = COURT.x + end * (COURT.halfLength - 4);
    camera.position.set(x, 1.83, COURT.z);
    camera.lookAt(x, 5, COURT.entryZ);
    expect(exteriorVisible(camera)).toBe(end === 1);
  }
});

it("skips the outdoor passes downrange and restores them when turning to the exit", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  camera.position.set(RANGE.x, 1.83, RANGE.firingLine);
  camera.lookAt(RANGE.x, 2, RANGE.back);
  expect(exteriorVisible(camera)).toBe(false);
  camera.lookAt(RANGE.x, 2, COURT.z);
  expect(exteriorVisible(camera)).toBe(true);
  camera.position.set(COURT.x, 1.83, COURT.z);
  camera.lookAt(COURT.x, 2, COURT.z + 15);
  expect(exteriorVisible(camera)).toBe(true);
  camera.fov = 18;
  camera.updateProjectionMatrix();
  camera.lookAt(COURT.x + 15, 2, COURT.z);
  expect(exteriorVisible(camera)).toBe(false);
});
