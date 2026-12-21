// @vitest-environment happy-dom
import { useEffect } from "react";
import { extend } from "@react-three/fiber";
import { FrontSide, Group, Mesh, Vector3 } from "three";
import { expect, it } from "vitest";
import {
  BALL_RADIUS,
  COURT,
  RACK_SLOT_POSITIONS,
} from "@/constants/basketball";
import {
  EquipmentProvider,
  useEquipment,
} from "@/gameplay/equipment/EquipmentContext";
import { createPhysicsScene } from "@/gameplay/test/createPhysicsScene";
import { Basketballs } from "./Basketballs";
import { createBallShadows } from "./shadows";

extend({ Group, Mesh });

async function setup() {
  let equipment!: ReturnType<typeof useEquipment>;
  function Fixture() {
    const api = useEquipment();
    useEffect(() => {
      equipment = api;
    }, [api]);
    return <Basketballs />;
  }
  const mount = await createPhysicsScene();
  const { advance, gl } = await mount(
    <EquipmentProvider>
      <Fixture />
    </EquipmentProvider>,
  );
  Object.assign(gl, { getRenderTarget: () => ({ width: 800, height: 600 }) });
  advance(0);
  advance(0.02);
  return { advance, equipment };
}

it("repeats the four finishes on both racks with the same mesh and collider radius", async () => {
  const { equipment } = await setup();
  const first = equipment.visualRefs.current[0] as Mesh;
  const { geometry, material } = first;
  expect(material).toMatchObject({ side: FrontSide });
  expect(geometry.index!.count / 3).toBeLessThanOrEqual(1280);
  geometry.computeBoundingSphere();
  expect(geometry.boundingSphere!.radius).toBeCloseTo(BALL_RADIUS, 6);
  const covers = equipment.visualRefs.current
    .slice(0, 4)
    .map((mesh) => (mesh as Mesh).material);
  expect(covers).toMatchObject([
    { name: "Black and gold", metalness: 0.9 },
    { name: "Pastel", metalness: 0 },
    { name: "Orange and white", metalness: 0 },
    { name: "Classic", metalness: 0 },
  ]);
  for (const [i, slot] of RACK_SLOT_POSITIONS.entries()) {
    const mesh = equipment.visualRefs.current[i] as Mesh;
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(covers[i % covers.length]);
    expect(
      mesh.getWorldPosition(new Vector3()).distanceTo(new Vector3(...slot)),
    ).toBeLessThan(1e-5);
    expect(equipment.bodyRefs.current[i]!.collider(0).radius()).toBeCloseTo(
      BALL_RADIUS,
      6,
    );
  }
});

it("shows the two outline passes only on the current pickup and lets moved balls leave the rack", async () => {
  const { advance, equipment } = await setup();
  function meshCount(index: number) {
    let count = 0;
    equipment.visualRefs.current[index]!.traverseVisible((object) => {
      if (object instanceof Mesh) count++;
    });
    return count;
  }
  equipment.grabCandidateRef.current = 1;
  advance(0.04);
  expect([meshCount(0), meshCount(1)]).toEqual([1, 3]);
  equipment.grabCandidateRef.current = 0;
  const body = equipment.bodyRefs.current[1]!;
  body.setTranslation({ x: 1, y: 2, z: 3 }, true);
  advance(0.06);
  expect([meshCount(0), meshCount(1)]).toEqual([3, 1]);
  expect(equipment.rackSlots.current[1]).toBe(-1);
  expect(equipment.rackSlots.current[0]).toBe(0);
});

it("projects the final displayed ball poses and omits the rack and off-court balls", async () => {
  const { equipment } = await setup();
  const visuals = equipment.visualRefs.current;
  const shadows = createBallShadows();
  const draw = () => {
    for (const mesh of visuals) mesh?.updateWorldMatrix(true, false);
    shadows.update(visuals);
    return shadows.geometry.instanceCount;
  };
  expect(draw()).toBe(0);
  const resting = visuals[2]!.parent!;
  const airborne = visuals[6]!.parent!;
  resting.position.set(COURT.x, BALL_RADIUS, COURT.z);
  airborne.position.set(COURT.x + 1, 2.5, COURT.z - 2);
  expect(draw()).toBe(2);
  const centers = shadows.material.uniforms.centers.value;
  expect(centers[0]).toEqual(resting.position);
  expect(centers[1]).toEqual(airborne.position);
  resting.position.z = COURT.entryZ - 1;
  expect(draw()).toBe(1);
  expect(centers[0]).toEqual(airborne.position);
  shadows.geometry.dispose();
  shadows.material.dispose();
});
