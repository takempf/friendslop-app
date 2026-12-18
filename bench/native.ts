import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { vi } from "vitest";
import { TextureLoader, Texture } from "three";

const native = createRequire(import.meta.url);
const modules = "../node_modules/.benchmark/node_modules/";

// The bindings accept typed arrays, while Three uploads DOM canvases.
// Bridge just the canvas overload and let ANGLE handle pixel store and Y flip.
export async function offscreen(width: number, height: number) {
  const { createWebGLRenderingContext } = native(modules + "node-gles-webgl2");
  const { createCanvas, loadImage } = native(modules + "@napi-rs/canvas");
  const canvas = document.createElement("canvas");
  const gl: WebGL2RenderingContext & { destroy(): void } =
    createWebGLRenderingContext({ width, height, majorVersion: 3 });
  const create = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation((tag: string) =>
    tag === "canvas" ? createCanvas(1, 1) : create(tag),
  );
  // ANGLE exposes integer handles. Three keys draw-buffer state by framebuffer identity.
  const allocate = gl.createFramebuffer.bind(gl);
  const bind = gl.bindFramebuffer.bind(gl);
  const release = gl.deleteFramebuffer.bind(gl);
  Object.defineProperties(gl, {
    createFramebuffer: { value: () => ({ handle: allocate() }) },
    bindFramebuffer: {
      value: (target: number, fb: { handle: WebGLFramebuffer } | null) =>
        bind(target, fb?.handle ?? null),
    },
    deleteFramebuffer: {
      value: (fb: { handle: WebGLFramebuffer }) => release(fb.handle),
    },
  });
  const upload = gl.texSubImage2D.bind(gl);
  Object.defineProperty(gl, "texSubImage2D", {
    value: (...args: unknown[]) => {
      if (args.length === 7) {
        const image = args.pop() as HTMLCanvasElement;
        const { width: w, height: h } = image;
        const pixels = image.getContext("2d")!.getImageData(0, 0, w, h).data;
        args.splice(4, 0, w, h);
        args.push(new Uint8Array(pixels.buffer));
      }
      return Reflect.apply(upload, gl, args);
    },
  });
  const moon = await loadImage("src/level/sky/moon.webp");
  const surface = createCanvas(moon.width, moon.height);
  surface.getContext("2d").drawImage(moon, 0, 0);
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation((url, done) => {
    if (!url.includes("moon")) throw Error(url);
    const texture = new Texture(surface);
    texture.needsUpdate = true;
    done?.(texture);
    return texture;
  });
  vi.stubGlobal("fetch", async (request: Request) => {
    if (!request.url.includes("basketball.glb")) throw Error(request.url);
    return new Response(
      readFileSync("src/components/3d/Basketballs/models/basketball.glb"),
    );
  });
  return { gl, canvas };
}
