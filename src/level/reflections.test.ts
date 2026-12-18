import { ShaderLib, type Texture, type WebGLRenderer } from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { rooms } from "./layout";
import { makePalette } from "./materials";

it("shares one correctly sized reflection map per room between the floor and glass", () => {
  // Supply just the canvas drawing API. Three creates the actual materials and textures.
  const noop = () => undefined;
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => new Proxy({}, { get: () => noop }),
    }),
  });
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const palette = makePalette();
  const maps = new Set<Texture>();
  const disposed = vi.fn();
  for (const { zone, floor, ceiling } of rooms) {
    const glass = palette.glass[zone];
    const { roomAtlas, roomCenter, roomExtent, floorMap } = glass.uniforms;
    const [x, , z] = floor.center;
    const [w, , d] = floor.size;
    expect(roomCenter.value.toArray()).toEqual([x, ceiling / 2, z]);
    expect(roomExtent.value.toArray()).toEqual([w / 2, ceiling / 2, d / 2]);
    expect(glass.transparent).toBe(true);
    expect(glass.depthWrite).toBe(false);
    const finish = { court: "court", atrium: "tile", range: "deck" } as const;
    const material = palette.materials[finish[zone]];
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
      typeof material.onBeforeCompile
    >[0];
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    expect(shader.vertexShader).toContain("RE_Direct_RectArea(");
    expect(shader.fragmentShader).toContain("#undef RE_Direct_RectArea");
    expect(shader.fragmentShader).toContain("diffuseColor.rgb * vPanelDiffuse");
    if (zone === "court") expect(shader.fragmentShader).toContain("floorInk(");
    expect(shader.uniforms.roomAtlas.value).toBe(roomAtlas.value);
    expect(material).toHaveProperty("map", floorMap.value);
    maps.add(roomAtlas.value);
    roomAtlas.value.addEventListener("dispose", disposed);
    glass.addEventListener("dispose", disposed);
  }
  const metal = palette.materials.aluminum;
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
    typeof metal.onBeforeCompile
  >[0];
  metal.onBeforeCompile(shader, {} as WebGLRenderer);
  expect(shader.vertexShader).toContain("RE_Direct_RectArea(");
  expect(shader.fragmentShader).toContain("diffuseColor.rgb * vPanelMetal");
  expect(shader.fragmentShader).toContain("#undef RE_Direct_RectArea");
  expect(maps.size).toBe(rooms.length);
  palette.dispose();
  expect(disposed).toHaveBeenCalledTimes(2 * rooms.length);
});
