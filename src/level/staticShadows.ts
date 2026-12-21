import {
  DepthTexture,
  RedFormat,
  type Scene,
  WebGLRenderTarget,
  type DirectionalLight,
  type WebGLRenderer,
} from "three";

// Three clears the daylight target just before calling updateMatrices.
// Restore the building depth there, before the ordinary moving casters.
// One combined depth map preserves the renderer's PCF and bias handling.
export function staticShadows(
  renderer: WebGLRenderer,
  light: DirectionalLight,
  building: Scene,
) {
  const { shadow } = light;
  const original = shadow.updateMatrices;
  const target = new WebGLRenderTarget(1, 1, {
    depthTexture: new DepthTexture(1, 1),
    format: RedFormat,
  });
  let dirty = true;
  function update() {
    const map = renderer.getRenderTarget();
    if (!map?.depthTexture || map !== shadow.map) {
      original.call(shadow, light);
      dirty = true;
      return;
    }
    const auto = renderer.autoClear;
    try {
      // Keep both layers on the same light projection until the next
      // half-texel update, even when a moving ball redraws every frame.
      if (
        dirty ||
        shadow.autoUpdate ||
        target.width !== map.width ||
        target.height !== map.height
      ) {
        original.call(shadow, light);
        target.setSize(map.width, map.height);
        renderer.setRenderTarget(target);
        renderer.autoClear = true;
        renderer.render(building, shadow.camera);
        dirty = false;
      }
      // Both targets have matching depth formats and dimensions. WebGL2
      // can blit depth directly without running a fullscreen shader.
      renderer.copyTextureToTexture(target.depthTexture!, map.depthTexture);
    } finally {
      renderer.autoClear = auto;
      // The blit unbinds the draw framebuffer. Rebind for live casters.
      renderer.setRenderTarget(map);
    }
  }
  shadow.updateMatrices = update;
  return {
    invalidate() {
      dirty = true;
    },
    dispose() {
      if (shadow.updateMatrices === update) shadow.updateMatrices = original;
      target.dispose();
    },
  };
}
