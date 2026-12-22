// @vitest-environment happy-dom
import { Box3, CanvasTexture, Color, Texture, Vector3 } from "three";
import { expect, it } from "vitest";
import { COURT } from "@/constants/basketball";
import { RANGE } from "@/constants/range";
import type { Zone } from "@/world/summit/layout";
import { getPlayerColor } from "@/utils/colors";
import { createAvatar, updateAvatar } from "./avatar";

function probe(zone: Zone) {
  return {
    zone,
    floor: new Texture(),
    uniforms: {
      roomTint: { value: new Color() },
      roomCenter: { value: new Vector3() },
      roomExtent: { value: new Vector3(8, 5, 10) },
      roomAtlas: { value: new CanvasTexture(document.createElement("canvas")) },
    },
  };
}

it("shares capsule geometry but keeps each player's appearance and room reflections independent", () => {
  const probes = {
    lab: probe("lab"),
    atrium: probe("atrium"),
    range: probe("range"),
    court: probe("court"),
  };
  const a = createAvatar(0, 0, probes.atrium);
  const b = createAvatar(0, 0, probes.atrium);
  expect(a.body.geometry).toBe(b.body.geometry);
  const size = new Box3().setFromObject(a.body).getSize(new Vector3());
  expect(size.y).toBeCloseTo(2, 2);
  expect(size.x).toBeLessThan(0.63);
  expect(size.z).toBeLessThan(0.61);
  for (const [z, room] of [
    [RANGE.entrance - 1, probes.range],
    [COURT.entryZ + 1, probes.court],
  ] as const) {
    a.body.position.z = z;
    updateAvatar(a, 1, 2, probes);
    expect(a.uniforms.roomTint.value).toBe(room.uniforms.roomTint.value);
    expect(a.uniforms.roomAtlas.value).toBe(room.uniforms.roomAtlas.value);
    expect(a.uniforms.roomCenter.value).toBe(room.uniforms.roomCenter.value);
    expect(b.uniforms.roomAtlas.value).toBe(
      probes.atrium.uniforms.roomAtlas.value,
    );
  }
  expect(a.body.material.color.getHexString()).toBe(
    getPlayerColor(1).slice(1).toLowerCase(),
  );
  expect(a.face.material.map).not.toBe(b.face.material.map);
  expect(a.body.material.color).not.toEqual(b.body.material.color);
});
