import { PerspectiveCamera, Vector3 } from "three";
import { expect, it, onTestFinished } from "vitest";
import { gameConfig } from "@/config";
import { ImpactParticles, impactSpray } from "./ImpactParticles";

function fixture() {
  const previous = gameConfig.effects;
  const batch = new ImpactParticles(32);
  onTestFinished(() => {
    gameConfig.effects = previous;
    batch.dispose();
  });
  const hit = impactSpray("a", [1, 0, -1], [0, 0, 1], "concrete", "dragon")!;
  return { batch, hit };
}

it("merges only older billows of matching material on the same face at low quality", () => {
  const { batch, hit } = fixture();
  const origin = new Vector3();
  const glass = impactSpray("g", [1, 0, -1], [0, 0, 1], "obsidian", "dragon")!;
  const adjacent = impactSpray(
    "s",
    [-1, 0, 1],
    [1, 0, 0],
    "concrete",
    "dragon",
  )!;
  const weights = () => {
    batch.begin();
    batch.emit(origin, 1.2, hit);
    batch.emit(new Vector3(0.08, 0, 0), 1, hit);
    batch.emit(origin, 1, glass);
    batch.emit(origin, 1, adjacent);
    batch.emit(new Vector3(0, 0, 0.06), 1, hit);
    batch.emit(new Vector3(2, 0, 0), 1, hit);
    batch.emit(origin, 0.3, hit);
    batch.emit(origin, 0.2, hit);
    batch.finish();
    expect(batch.geometry.instanceCount).toBe(8);
    return Array.from(batch.geometry.attributes.billowWeight.array.slice(0, 8));
  };
  gameConfig.effects = "low";
  expect(weights()).toEqual([2, 0, 1, 1, 1, 1, 1, 1]);
  gameConfig.effects = "high";
  expect(weights()).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
});

it("reduces nearby overlapping stone dust and switches back for distant or hidden shots", () => {
  const { batch, hit } = fixture();
  gameConfig.effects = "medium";
  const camera = new PerspectiveCamera(70, 16 / 9, 0.03, 200);
  camera.position.z = 1;
  const origin = new Vector3();
  batch.begin();
  batch.emit(origin, 0.1, hit);
  batch.finish();
  expect(batch.useHalfResolution(camera)).toBe(false);
  for (let i = 0; i < 15; i++) batch.emit(origin, 0.6, hit);
  batch.finish();
  expect(batch.useHalfResolution(camera)).toBe(true);
  camera.position.z = 8;
  expect(batch.useHalfResolution(camera)).toBe(false);
  camera.position.z = 1;
  camera.rotation.y = Math.PI;
  expect(batch.useHalfResolution(camera)).toBe(false);
  camera.rotation.y = 0;
  batch.begin();
  for (let i = 0; i < 20; i++)
    batch.emit(
      origin,
      0.1,
      impactSpray("wood", [1, 0, -1], [0, 0, 1], "plywood")!,
    );
  batch.finish();
  expect(batch.useHalfResolution(camera)).toBe(false);
});
