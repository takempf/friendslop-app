import { ShaderMaterial, type Texture, type IUniform } from "three";

export const led = {
  white: "#e0e0ff",
  gold: "#ffcc44",
  orange: "#ff7733",
  cyan: "#38bdf8",
};

export function drawDiamond(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  side: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = led.cyan;
  ctx.fillRect(-side / 2, -side / 2, side, side);
  ctx.restore();
}

// UVs count physical LEDs. Only the lookup into the content texture differs
// between the moving ticker and the fixed player displays.
export function ledMaterial(
  name: string,
  atlas: Texture,
  sampleDisplay: string,
  uniforms: Record<string, IUniform> = {},
) {
  return new ShaderMaterial({
    name,
    uniforms: { uAtlas: { value: atlas }, ...uniforms },
    vertexShader: /* glsl */ `
      varying vec2 vGrid;
      void main() {
        vGrid = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      varying vec2 vGrid;
      ${sampleDisplay}

      void main() {
        // Keep the lenses fixed as the message moves. Once several LEDs
        // share a pixel, filter the text continuously and average the lenses.
        vec2 footprint = fwidth(vGrid);
        float pixel = max(footprint.x, footprint.y);
        float distant = smoothstep(.4, .9, pixel);
        vec2 cell = floor(vGrid) + .5;
        vec3 text = readDisplay(mix(cell, vGrid, distant), pixel);

        float r = length(vGrid - cell);
        float aa = .035 + .42 * pixel;
        float lens = 1. - smoothstep(.36 - aa, .36 + aa, r);
        lens = mix(lens, .407, distant);
        float halo = mix(1. - smoothstep(.18, .64, r), .55, distant);
        vec3 screen = vec3(.006, .009, .015) + lens * vec3(.019, .024, .031);
        gl_FragColor = vec4(screen + text * (1.95 * lens + .38 * halo), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
