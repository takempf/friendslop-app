import { createRequire } from "node:module";
import { basename } from "node:path";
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
  // ANGLE immediately reuses deleted texture numbers on resize. Three caches
  // the bound WebGLTexture by identity, so give each allocation a new object.
  const createTexture = gl.createTexture.bind(gl);
  const bindTexture = gl.bindTexture.bind(gl);
  const deleteTexture = gl.deleteTexture.bind(gl);
  const attach = gl.framebufferTexture2D.bind(gl);
  type TextureHandle = { handle: WebGLTexture };
  Object.defineProperties(gl, {
    createTexture: { value: () => ({ handle: createTexture() }) },
    bindTexture: {
      value: (target: number, texture: TextureHandle | null) =>
        bindTexture(target, texture?.handle ?? null),
    },
    deleteTexture: {
      value: (texture?: TextureHandle) => {
        if (texture) deleteTexture(texture.handle);
      },
    },
    framebufferTexture2D: {
      value: (
        target: number,
        attachment: number,
        textureTarget: number,
        texture: TextureHandle | null,
        level: number,
      ) =>
        attach(
          target,
          attachment,
          textureTarget,
          texture?.handle ?? null,
          level,
        ),
    },

    createFramebuffer: { value: () => ({ handle: allocate() }) },
    bindFramebuffer: {
      value: (target: number, fb: { handle: WebGLFramebuffer } | null) =>
        bind(target, fb?.handle ?? null),
    },
    deleteFramebuffer: {
      // Three can dispose an unused reflection target before it has a framebuffer.
      value: (fb?: { handle: WebGLFramebuffer } | null) => {
        if (fb) release(fb.handle);
      },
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
  async function surface(path: string) {
    const image = await loadImage(path);
    const canvas = createCanvas(image.width, image.height);
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas;
  }
  const images = new Map(
    await Promise.all(
      [
        "src/world/environment/sky/moon.webp",
        "public/friend-slop-3d.avif",
        "src/assets/models/weapons/Dragon-color.webp",
        "src/assets/models/weapons/Dragon-finish.webp",
      ].map(async (path) => [basename(path), await surface(path)] as const),
    ),
  );
  vi.spyOn(TextureLoader.prototype, "load").mockImplementation((url, done) => {
    const image = images.get(basename(url));
    if (!image) throw Error(url);
    const texture = new Texture(image);
    texture.needsUpdate = true;
    done?.(texture);
    return texture;
  });
  return { gl, canvas };
}
