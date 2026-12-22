import {
  Color,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderLib,
  Vector3,
  Texture,
  TextureLoader,
  type WebGLRenderer,
} from "three";
import { expect, it, onTestFinished, vi } from "vitest";
import { rooms } from "@/world/summit/layout";
import { makePalette } from "./materials";
import { polishedConcreteMap } from "./concrete";
import { applyPanelLighting } from "@/world/summit/lighting/lighting";

it("updates the packed panel data when a backboard lights up and fades", () => {
  const panel = {
    color: new Color(1, 1, 1),
    position: new Vector3(2, 3, 4),
    halfWidth: new Vector3(5, 0, 0),
    halfHeight: new Vector3(0, 0, 6),
  };
  const board = { ...panel, color: new Color(0) };
  const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
    MeshStandardMaterial["onBeforeCompile"]
  >[0];
  shader.uniforms.rectAreaLights = { value: [board, panel] };
  applyPanelLighting(shader);
  const data = shader.uniforms.panelData;
  const buffer = data.value;
  expect(Array.from(buffer.slice(0, 15))).toEqual([
    1, 1, 1, 2, 3, 4, 5, 0, 0, 0, 0, 6, 0, 0, 0,
  ]);
  board.color.setRGB(1.5, 0, 0);
  expect(data.value).toBe(buffer);
  expect(buffer[0]).toBe(1.5);
  expect(buffer[12]).toBe(1);
  board.color.set(0);
  expect(data.value[12]).toBe(0);
});

it("keeps the polished concrete dark with sparse, mip-filtered mineral flecks", () => {
  const floor = polishedConcreteMap();
  onTestFinished(() => floor.dispose());
  expect(floor.generateMipmaps).toBe(true);
  const pixels = floor.image.data as Uint8Array;
  let total = 0,
    inclusions = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    total += pixels[i] + pixels[i + 1] + pixels[i + 2];
    if (pixels[i + 3]) inclusions++;
  }
  const count = pixels.length / 4;
  expect(total / (3 * count)).toBeLessThan(75);
  expect(total / (3 * count)).toBeGreaterThan(35);
  expect(inclusions / count).toBeGreaterThan(0.002);
  expect(inclusions / count).toBeLessThan(0.025);
});

it("shares one correctly sized reflection map per room between the floor and glass", () => {
  // Supply the canvas drawing API and stand in for image decoding.
  const noop = () => undefined;
  const logo = new Texture<HTMLImageElement>();
  const load = vi.spyOn(TextureLoader.prototype, "load").mockReturnValue(logo);
  const strokeText = vi.fn();
  const context = {
    strokeText,
    measureText: () => ({
      width: 2000,
      actualBoundingBoxAscent: 250,
      actualBoundingBoxDescent: 5,
    }),
  };
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () =>
        new Proxy(context, {
          get: (ctx, key) => Reflect.get(ctx, key) ?? noop,
        }),
    }),
  });
  onTestFinished(() => {
    load.mockRestore();
    vi.unstubAllGlobals();
  });
  const palette = makePalette();
  expect(load).toHaveBeenCalledWith("./friend-slop-3d.avif");
  expect(strokeText.mock.calls.map(([text]) => text).join("")).toBe(
    "FRIENDSLOP",
  );
  const artwork = vi.fn();
  logo.addEventListener("dispose", artwork);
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
    const finish = {
      court: "court",
      atrium: "tile",
      range: "deck",
      lab: "lab",
    } as const;
    const material = palette.materials[finish[zone]];
    const shader = { ...ShaderLib.standard, uniforms: {} } as Parameters<
      typeof material.onBeforeCompile
    >[0];
    material.onBeforeCompile(shader, {} as WebGLRenderer);
    expect(shader.vertexShader).toContain("RE_Direct_RectArea(");
    expect(shader.fragmentShader).toContain("#undef RE_Direct_RectArea");
    expect(shader.fragmentShader).toContain(
      "material.diffuseContribution * vPanelDiffuse",
    );
    if (zone === "court") {
      expect(shader.fragmentShader).toContain("floorInk(");
      expect(shader.uniforms.courtLogo.value).toBe(logo);
      expect(glass.uniforms.courtLogo.value).toBe(logo);
      const lettering = shader.uniforms.courtLettering.value as Texture;
      expect(glass.uniforms.courtLettering.value).toBe(lettering);
      lettering.addEventListener("dispose", artwork);
    }
    expect(shader.uniforms.roomAtlas.value).toBe(roomAtlas.value);
    const light = palette.lighting[zone];
    expect(shader.uniforms.roomTint.value).toBe(light.tint);
    expect(glass.uniforms.roomTint.value).toBe(light.tint);
    const panel = palette.material(zone, "cool") as MeshBasicMaterial;
    const strip = palette.material(zone, "warm") as MeshBasicMaterial;
    expect(panel.color).toBe(light.diffuser);
    expect(strip.color).toBe(light.strip);
    expect(material).toHaveProperty("map", floorMap.value);
    maps.add(roomAtlas.value);
    roomAtlas.value.addEventListener("dispose", disposed);
    glass.addEventListener("dispose", disposed);
  }
  const wall = palette.materials.concrete as MeshStandardMaterial;
  expect(wall.normalMap).toBeTruthy();
  const polished = palette.materials.tile as MeshStandardMaterial;
  expect(polished.map).not.toBe(wall.map);
  expect(polished.roughness).toBeLessThan(0.3);
  expect(palette.materials.court).not.toHaveProperty("map", polished.map);
  for (const name of ["lab", "tile", "deck"] as const) {
    const slab = palette.materials[name] as MeshStandardMaterial;
    expect(slab.map).toBe(polished.map);
    expect(slab.roughness).toBe(polished.roughness);
    expect(slab.normalScale).toEqual(polished.normalScale);
    expect(slab.normalMap).toBe(wall.normalMap);
    expect(slab.roughness).toBeLessThan(wall.roughness);
    expect(slab.normalScale.x).toBeLessThan(wall.normalScale.x);
  }
  expect(palette.materials.court).not.toHaveProperty("map", wall.map);
  const cleanup = vi.fn();
  polished.map!.addEventListener("dispose", cleanup);
  wall.map!.addEventListener("dispose", cleanup);
  wall.normalMap!.addEventListener("dispose", cleanup);
  const concrete = { ...ShaderLib.standard, uniforms: {} } as Parameters<
    typeof wall.onBeforeCompile
  >[0];
  wall.onBeforeCompile(concrete, {} as WebGLRenderer);
  const ribs = concrete.uniforms.fluteMap.value as Texture;
  expect(ribs.generateMipmaps).toBe(true);
  ribs.addEventListener("dispose", cleanup);
  const bolts = concrete.uniforms.boltMap.value as Texture;
  expect(bolts.generateMipmaps).toBe(true);
  bolts.addEventListener("dispose", cleanup);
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
  expect(artwork).toHaveBeenCalledTimes(2);
  expect(cleanup).toHaveBeenCalledTimes(5);
  expect(disposed).toHaveBeenCalledTimes(2 * rooms.length);
});
