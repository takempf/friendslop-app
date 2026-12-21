import { PerspectiveCamera, Raycaster, Vector3 } from "three";
import { expect, it } from "vitest";
import { impactBay, impactPanels } from "@/constants/range";
import { PHYSICS_STEP } from "@/engine/physics/frameOrder";
import { WEAPONS, stoneImpact } from "@/gameplay/equipment/weapons";
import { holePose } from "@/gameplay/impacts/bulletHoles";
import { fitMark } from "@/gameplay/impacts/wrappedMarks";
import { surfaceQuery } from "@/world/summit/architecture/geometry";
import { impactSurface } from "@/gameplay/impacts/impactSurface";
import { rooms } from "@/world/summit/layout";
import { checkPanel, materialBurst } from "./materials";
import { Replay } from "./replay";
import { route, setShot, warmupFrames } from "./route";

const cast = surfaceQuery(rooms, "all");
const panels = impactPanels.map(({ id }) => id);
const frames = [...route(1, panels)];

it("warms and measures just the four material views with one rifle magazine", () => {
  expect(frames.filter((f) => f.warmup)).toHaveLength(4 * warmupFrames);
  const measured = frames.filter((f) => !f.warmup);
  expect(measured).toHaveLength(1920);
  expect(measured.filter((f) => f.last).map((f) => f.shot)).toEqual([
    "concrete",
    "glass",
    "obsidian",
    "wood",
  ]);
  expect(materialBurst.rounds * panels.length).toBeLessThanOrEqual(
    WEAPONS.dragon.magazine,
  );
  expect(() => new Replay().verifyMaterials()).toThrow(/Concrete/);
});

it.each(impactPanels)(
  "aims every shot at the exposed $label face in the playable range",
  (panel) => {
    const camera = new PerspectiveCamera();
    const expected = panel.id === "wood" ? "plywood" : panel.id;
    const stone = expected === "concrete" || expected === "obsidian";
    for (let i = 0; i < materialBurst.rounds; i++) {
      const t =
        (materialBurst.start + i * materialBurst.spacing) * PHYSICS_STEP;
      const frame = frames.find(
        (f) => f.shot === panel.id && !f.warmup && f.time >= t,
      )!;
      setShot(camera, frame);
      const hit = cast(
        new Raycaster(
          camera.position,
          camera.getWorldDirection(new Vector3()),
          0,
          4,
        ),
      )!;
      expect(impactSurface(hit.finish)).toBe(expected);
      expect(hit.point.x).toBeCloseTo(impactBay.face, 4);
      expect(Math.abs(hit.point.z - panel.z)).toBeLessThan(impactBay.width / 2);
      expect(hit.normal.x).toBeCloseTo(-1);
      const mark = fitMark(
        String(i),
        hit.point,
        hit.normal,
        expected,
        stoneImpact("dragon").fracture,
      )!;
      expect(mark.wrap).toBeFalsy();
      expect(!!mark.glass).toBe(panel.surface === "glass");
      expect(mark.variant >= 0).toBe(stone);
      expect(mark.obsidian).toBe(panel.id === "obsidian");
      expect(!!mark.woodPatch).toBe(panel.id === "wood");
      const base = holePose(hit.point, hit.normal, String(i));
      expect(mark.pose.getMaxScaleOnAxis()).toBeCloseTo(
        base.getMaxScaleOnAxis() * (panel.id === "obsidian" ? 0.66 : 1),
        5,
      );
    }
  },
);

it("keeps the long splits aligned with the veneer on the range wall and court", () => {
  const up = new Vector3(0, 1, 0);
  const x = new Vector3(1, 0, 0);
  for (const id of ["a", "b", "c", "d"]) {
    const grain = (normal: Vector3) =>
      up
        .clone()
        .transformDirection(
          holePose(new Vector3(1, 2, 3), normal, id, "plywood"),
        );
    expect(Math.abs(grain(x).dot(up))).toBeCloseTo(1);
    expect(Math.abs(grain(up).dot(x))).toBeCloseTo(1);
  }
});

it.each(impactPanels)(
  "rejects missing or stale $label effects even when every shot hits",
  (panel) => {
    const burst = {
      hits: 7,
      sprays: panel.id === "glass" ? 3 : 7,
      holes: 7,
      breaks: panel.id === "concrete" || panel.id === "obsidian" ? 7 : 0,
    };
    const settled = { ...burst, sprays: 0 };
    expect(checkPanel(panel, { burst, settled })).toBe(true);
    expect(checkPanel(panel, { burst: { ...burst, sprays: 0 }, settled })).toBe(
      false,
    );
    expect(checkPanel(panel, { burst: { ...burst, hits: 6 }, settled })).toBe(
      false,
    );
    for (const change of [{ sprays: 1 }, { holes: 6 }, { breaks: 1 }])
      expect(
        checkPanel(panel, { burst, settled: { ...settled, ...change } }),
      ).toBe(false);
  },
);
