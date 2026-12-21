import {
  Color,
  DepthTexture,
  Mesh,
  NearestFilter,
  Scene,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from "three";
import type { ImpactParticles } from "@/games/firingRange/ImpactParticles";

// Associate the game and benchmark scenes with their own particle buffers.
// The second mesh borrows the buffers and shader from the live batch.
const batches = new WeakMap<
  Scene,
  { particles: ImpactParticles; clouds: Scene }
>();
export function registerImpactDust(scene: Scene, particles: ImpactParticles) {
  const clouds = new Scene();
  const mesh = new Mesh(particles.geometry, particles.material[0]);
  mesh.frustumCulled = false;
  clouds.add(mesh);
  batches.set(scene, { particles, clouds });
  return () => {
    batches.delete(scene);
  };
}

export function createDustPass() {
  const layer = new WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  const clear = new Color();
  const texel = new Vector2();
  return {
    uniforms: {
      dustTexel: { value: texel },
      dustLayer: { value: layer.texture },
    },
    render(
      gl: WebGLRenderer,
      scene: Scene,
      camera: Camera,
      target: WebGLRenderTarget,
    ) {
      const batch = batches.get(scene);
      texel.set(0, 0);
      if (!batch?.particles.useHalfResolution(camera)) {
        gl.setRenderTarget(target);
        gl.render(scene, camera);
        return false;
      }
      const { particles, clouds } = batch;
      const { geometry, material } = particles;
      const { start, count } = geometry.drawRange;
      const [chips, dust] = geometry.groups;
      const u = material[0].uniforms;
      const { width, height } = target;
      // Reuse AO depth. On profiles without AO defer the depth texture
      // allocation until a plume actually needs the reduced pass.
      target.depthTexture ??= new DepthTexture(width, height);
      target.resolveDepthBuffer = true;
      const alpha = gl.getClearAlpha();
      gl.getClearColor(clear);
      try {
        geometry.setDrawRange(chips.start, chips.count);
        gl.setRenderTarget(target);
        gl.render(scene, camera);
        layer.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
        texel.set(1 / layer.width, 1 / layer.height);
        geometry.setDrawRange(dust.start, dust.count);
        u.dustTexel.value.copy(texel);
        u.wallDepth.value = target.depthTexture;
        gl.setClearColor(0, 0);
        gl.setRenderTarget(layer);
        gl.render(clouds, camera);
      } finally {
        geometry.setDrawRange(start, count);
        gl.setClearColor(clear, alpha);
        u.wallDepth.value = null;
        u.dustTexel.value.set(0, 0);
      }
      return true;
    },
    dispose() {
      layer.dispose();
    },
  };
}

// Upsample the premultiplied layer using only neighbours on the same
// surface. The relative tolerance uses inverse depth in perspective space.
export const resolveDust = /* glsl */ `
  #ifndef USE_OCCLUSION
    uniform highp sampler2D sceneDepth;
  #endif
  uniform vec2 dustTexel;
  uniform sampler2D dustLayer;
  void dustTap(vec2 uv, float depth, float w, inout vec4 sum, inout float total) {
    float dz = abs(texture2D(sceneDepth,uv).r - depth);
    w *= 1.-smoothstep(.01,.035,dz / max(.0001,1.-depth));
    sum += texture2D(dustLayer,uv) * w;
    total += w;
  }
  vec3 blendDust(vec3 color, vec2 uv) {
    vec2 p = uv / dustTexel - .5;
    vec2 base = (floor(p)+.5)*dustTexel;
    vec2 f = fract(p);
    float depth = texture2D(sceneDepth,uv).r;
    float weight = 0.;
    vec4 sum = vec4(0.);
    dustTap(base, depth, (1.-f.x)*(1.-f.y), sum, weight);
    dustTap(base+vec2(dustTexel.x,0.), depth, f.x*(1.-f.y), sum, weight);
    dustTap(base+vec2(0.,dustTexel.y), depth, (1.-f.x)*f.y, sum, weight);
    dustTap(base+dustTexel, depth, f.x*f.y, sum, weight);
    vec4 dust = sum/max(weight,.01);
    return color*(1.-dust.a)+dust.rgb;
  }
`;
