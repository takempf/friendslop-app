import {
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Sphere,
  Vector3,
} from "three";
import { it, expect, onTestFinished } from "vitest";
import { createArchitecture } from "./architecture";
import { exteriorVisible, facilityView } from "./visibility";
import { gates } from "@/world/summit/fixtures/fixtures";
import { impactBay, impactPanels, RANGE } from "@/constants/range";
import { COURT } from "@/constants/basketball";
import { BLAST_BAY, LAB } from "@/constants/lab";

it("shows concrete below the court from the cliff and through the gallery glass", () => {
  const material = new MeshBasicMaterial();
  const building = createArchitecture({ material: () => material });
  onTestFinished(() => {
    building.dispose();
    material.dispose();
  });
  const camera = new PerspectiveCamera(18, 1, 0.05, 2600);
  function sightline(eye: Vector3, target: Vector3) {
    camera.position.copy(eye);
    camera.lookAt(target);
    building.update(camera);
    const ray = new Raycaster(eye, target.sub(eye).normalize());
    const opaque = building.pieces
      .filter(({ mesh, finish }) => mesh.visible && finish !== "glass")
      .map(({ mesh }) => mesh);
    return ray.intersectObjects(opaque)[0]?.object.name;
  }
  const cliff = COURT.z + COURT.halfWidth;
  for (const offset of [-15, 0, 15]) {
    const x = COURT.x + offset;
    expect(
      sightline(new Vector3(x, -0.2, cliff + 2), new Vector3(x, -0.2, cliff)),
    ).toBe("architecture:court:concrete");
  }
  // The doorway is outside this narrow view. Only the outer skin should be drawn.
  expect(
    sightline(
      new Vector3(13.4, 1.83, -20),
      new Vector3(19, -0.2, COURT.entryZ - 2 * COURT.entryWallDepth),
    ),
  ).toBe("architecture:court:concrete");
  expect(facilityView(camera).rooms.court).toBe(false);
  expect(sightline(new Vector3(6, 1.83, 1), new Vector3(6, 0, 1))).toBe(
    "architecture:court:court",
  );
  expect(
    building.pieces.some(({ exterior, mesh }) => exterior && mesh.visible),
  ).toBe(false);
});

it("keeps lab props alongside the court when the court is hidden", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  const barrel = new Sphere(new Vector3(...BLAST_BAY.rear), 0.6);
  camera.position.set(BLAST_BAY.x, 1.83, LAB.z);
  camera.lookAt(barrel.center);
  const view = facilityView(camera);
  expect(view.rooms.court).toBe(false);
  expect(view.seesSphere(barrel)).toBe(true);
});

it("clips props behind a jamb even when the room and prop are in the frustum", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  camera.position.set(6, 1.83, LAB.z);
  camera.lookAt(LAB.back, 2, LAB.z);
  const view = facilityView(camera);
  const prop = new Sphere(new Vector3(-10, 2, -11), 0.5);
  expect(view.rooms.lab).toBe(true);
  expect(view.frustum.intersectsSphere(prop)).toBe(true);
  expect(view.seesSphere(prop)).toBe(false);
  prop.center.z = LAB.z;
  expect(view.seesSphere(prop)).toBe(true);
  prop.center.set(LAB.entrance - 0.2, 2, LAB.z + gates.lab.width / 2);
  expect(view.seesSphere(prop)).toBe(true);
});

it("clips the second doorway against the first and keeps the view through aligned gates", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  camera.position.set(-34, 1.83, -19);
  camera.lookAt(6, 2, -20);
  const view = facilityView(camera);
  expect(view.rooms).toEqual({
    lab: true,
    atrium: true,
    court: false,
    range: false,
  });
  expect(view.exterior).toBe(true);
  expect(view.seesSphere(new Sphere(new Vector3(6, 2, -50), 1))).toBe(false);
  camera.position.set(6, 1.83, -70);
  camera.lookAt(6, 2, 1);
  expect(facilityView(camera).rooms).toEqual({
    range: true,
    atrium: true,
    court: true,
    lab: false,
  });
  camera.lookAt(6, 2, -90);
  expect(facilityView(camera).rooms).toEqual({
    range: true,
    atrium: false,
    court: false,
    lab: false,
  });
});

it("keeps both sides of a threshold visible for narrow and wide lenses", () => {
  for (const [key, gate] of Object.entries(gates)) {
    const [x, , z] = gate.center;
    for (const fov of [14, 70, 115])
      for (const d of [-0.35, 0, 0.35]) {
        const camera = new PerspectiveCamera(fov, 16 / 9, 0.1, 2600);
        camera.position.set(
          x + Math.sin(gate.yaw) * d,
          1.83,
          z + Math.cos(gate.yaw) * d,
        );
        camera.rotation.y = gate.yaw + Math.PI / 2;
        const view = facilityView(camera);
        expect(view.rooms.atrium).toBe(true);
        expect(view.rooms[key as keyof typeof gates]).toBe(true);
      }
  }
});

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

it("sees no sky through either end of the gym entrance wall", () => {
  const camera = new PerspectiveCamera(15, 1, 0.1, 2600);
  for (const end of [-1, 1]) {
    const x = COURT.x + end * (COURT.halfLength - 4);
    camera.position.set(x, 1.83, COURT.z);
    camera.lookAt(x, 5, COURT.entryZ);
    expect(exteriorVisible(camera)).toBe(false);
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

it("keeps the exterior hidden behind the glass impact sample", () => {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.1, 2600);
  const glass = impactPanels.find((p) => p.surface === "glass")!;
  camera.position.set(impactBay.face - 2, 1.83, glass.z);
  camera.lookAt(impactBay.face, impactBay.y, glass.z);
  expect(exteriorVisible(camera)).toBe(false);
});
