import {
  MathUtils,
  Quaternion,
  Raycaster,
  Vector2,
  Vector3,
  type Camera,
  type Intersection,
  type Mesh,
  type Object3D,
} from "three";
import { INTERACTION_RANGE } from "@/constants/basketball";
import type { AimCursor } from "@/engine/input/aimCursor";
import type {
  ActiveDevice,
  ButtonTransition,
  InputFrame,
} from "@/engine/input/actions";
import type { OcclusionPredicate } from "@/engine/targeting/occlusion";
import { screenToWorldDirection } from "@/engine/targeting/screenRay";

/** Front-facing XY display, with UVs covering the HTML viewport. */
export interface WorldScreen {
  face: Mesh;
  width: number;
  height: number;
  buttonAt: (pointer: Vector2) => HTMLButtonElement | null;
  press?: (point: Vector2, action: "fire" | "chargeThrow") => void;
}

export class WorldScreens {
  private readonly panels = new Set<WorldScreen>();
  private readonly ray = new Raycaster(
    undefined,
    undefined,
    0,
    INTERACTION_RANGE,
  );
  private readonly hits: Intersection[] = [];
  private readonly eye = new Vector3();
  private readonly look = new Quaternion();
  private readonly destination = new Vector3();
  private readonly orientation = new Quaternion();
  private hidden: Object3D | null = null;
  private enabled = true;
  private progress = 0;
  private entering = false;
  private view: WorldScreen | null = null;

  // HTML coordinates, normalized from the upper left.
  readonly pointer = new Vector2();
  hovered: WorldScreen | null = null;

  get focused() {
    return this.view !== null;
  }

  blur() {
    this.entering = false;
  }

  register(panel: WorldScreen) {
    this.panels.add(panel);
    return () => {
      this.panels.delete(panel);
      if (this.hovered === panel) this.hovered = null;
      if (this.view === panel) this.view = null;
    };
  }

  pick(
    camera: Camera,
    aspect: number,
    cursor: AimCursor,
    blocked: OcclusionPredicate,
  ) {
    if (!this.enabled || this.view || !this.panels.size) return;
    this.hovered = null;
    const ray = this.ray.ray;
    ray.origin.copy(camera.position);
    if (cursor.active)
      screenToWorldDirection(camera, cursor.x, cursor.y, aspect, ray.direction);
    else camera.getWorldDirection(ray.direction);
    let nearest = this.ray.far;
    for (const panel of this.panels) {
      const { face } = panel;
      this.hits.length = 0;
      face.raycast(this.ray, this.hits);
      const hit = this.hits[0];
      if (!hit?.uv || hit.distance > nearest || blocked(ray.origin, hit.point))
        continue;
      nearest = hit.distance;
      this.hovered = panel;
      this.pointer.set(hit.uv.x, 1 - hit.uv.y);
    }
  }

  /** Resolve a short press at capture time. Physics can consume it after
   * the cursor has moved to a different button or left the panel. */
  capture({ action, down }: ButtonTransition, device: ActiveDevice) {
    const panel = this.hovered;
    if (!panel || !down) return;
    if (action === "interact") {
      const point = this.pointer.clone();
      return () => {
        if (!this.panels.has(panel)) return;
        this.pointer.copy(point);
        this.entering = this.view !== panel || !this.entering;
        this.hovered = this.view = panel;
      };
    }
    // A gamepad trigger reports both actions. Touch only reports chargeThrow.
    if (action === "fire" || (action === "chargeThrow" && device === "touch")) {
      const button = panel.buttonAt(this.pointer);
      if (button) return () => button.click();
      if (panel.press) {
        const point = this.pointer.clone();
        return () => {
          if (this.panels.has(panel)) panel.press?.(point, action);
        };
      }
    }
  }

  move({ lookYaw, lookPitch }: InputFrame) {
    if (!this.view) return;
    const aspect = this.view.width / this.view.height;
    this.pointer.x = MathUtils.clamp(
      this.pointer.x - lookYaw / aspect,
      0.01,
      0.99,
    );
    this.pointer.y = MathUtils.clamp(this.pointer.y - lookPitch, 0.02, 0.98);
  }

  // The close-up is a render pose. Restore the real eye before look, item
  // handling and replication so the player and anything held stay put.
  restore(camera: Camera, active: boolean) {
    this.enabled = active;
    if (this.progress > 0) {
      camera.position.copy(this.eye);
      camera.quaternion.copy(this.look);
      camera.updateMatrixWorld();
      if (!this.view || !active) this.progress = 0;
    }
    if (this.hidden) {
      this.hidden.visible = true;
      this.hidden = null;
    }
    if (!active) this.hovered = this.view = null;
  }

  present(
    camera: Camera,
    held: Object3D | null | undefined,
    dt: number,
    reduced: boolean,
  ) {
    if (!this.view) return;
    const step = reduced ? 1 : dt / 0.32;
    this.progress = MathUtils.clamp(
      this.progress + (this.entering ? step : -step),
      0,
      1,
    );
    if (!this.progress && !this.entering) {
      this.view = null;
      return;
    }
    this.eye.copy(camera.position);
    this.look.copy(camera.quaternion);
    const { face, width, height } = this.view;
    face.getWorldQuaternion(this.orientation);
    // Projection scale includes the current FOV, aspect ratio and optical zoom.
    const projection = camera.projectionMatrix.elements;
    const distance =
      Math.max(width * projection[0], height * projection[5]) / (2 * 0.86);
    face.localToWorld(this.destination.set(0, 0, distance));
    const t = MathUtils.smoothstep(this.progress, 0, 1);
    camera.position.lerpVectors(this.eye, this.destination, t);
    camera.quaternion.slerp(this.orientation, t);
    camera.updateMatrixWorld();
    if (held?.visible) {
      this.hidden = held;
      held.visible = false;
    }
  }
}
