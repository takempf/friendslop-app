import { settle as quickSettle } from "./poseMotion";
import { MathUtils, Object3D, Quaternion, Vector3 } from "three";
import type { RapierRigidBody } from "@react-three/rapier";

const parentRotation = new Quaternion();
const pickupDuration = 0.2;

/** Camera-authored world pose. Physics is a follower while locally held,
 * never the source of first-person presentation or held network snapshots. */
export class HeldPose {
  private id = -1;
  private readonly pickupPosition = new Vector3();
  private readonly pickupRotation = new Quaternion();
  private pickupTime = pickupDuration;
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  /** Eye ray of the held item before muzzle parallax or throw arc. */
  readonly direction = new Vector3(0, 0, -1);
  spread = 0;

  beginPickup(id: number, position: Vector3, rotation: Quaternion) {
    this.set(id, position, rotation);
    this.pickupPosition.copy(position);
    this.pickupRotation.copy(rotation);
    this.pickupTime = 0;
  }
  finishPickup() {
    this.pickupTime = pickupDuration;
  }
  /** Blend from the original world pose to the moving grip. Only physics
   * advances the clock. Faster display frames sample the fractional tick. */
  blendPickup(
    position: Vector3,
    rotation: Quaternion,
    delta: number,
    secondsAhead: number,
    handgun = false,
  ) {
    if (this.pickupTime >= pickupDuration) return;
    this.pickupTime += delta;
    const time = this.pickupTime + secondsAhead;
    // Handguns clear the stand quickly, the wrist following the grip.
    // Both converge on the moving pose with zero relative speed.
    const t = handgun
      ? quickSettle(time, 0, pickupDuration)
      : MathUtils.smoothstep(time, 0, pickupDuration);
    position.lerp(this.pickupPosition, 1 - t);
    rotation.slerp(
      this.pickupRotation,
      1 - (handgun ? MathUtils.smoothstep(time, 0.023, pickupDuration) : t),
    );
    // Lift out of the rack recess before settling into the hand.
    const lift = MathUtils.smoothstep(time, 0, handgun ? 0.054 : 0.07);
    const settle = MathUtils.smoothstep(
      time,
      handgun ? 0.054 : 0.09,
      pickupDuration,
    );
    position.y += 0.14 * lift * (1 - settle);
  }

  set(id: number, position: Vector3, rotation: Quaternion): void {
    this.id = id;
    this.position.copy(position);
    this.rotation.copy(rotation);
  }
  setAim(direction: Vector3, spread: number) {
    this.direction.copy(direction);
    this.spread = spread;
  }
  get(id: number): HeldPose | null {
    return id >= 0 && id === this.id ? this : null;
  }
  present(id: number, object: Object3D | null | undefined): boolean {
    if (!object || !this.get(id)) return false;
    applyWorldPose(object, this.position, this.rotation);
    return true;
  }
  release(id: number, body: RapierRigidBody): boolean {
    if (!this.get(id)) return false;
    // Hand off where the player sees the object, even between fixed steps.
    body.setTranslation(this.position, true);
    body.setRotation(this.rotation, true);
    this.finishPickup();
    this.id = -1;
    return true;
  }
}

export function applyWorldPose(
  object: Object3D,
  position: { x: number; y: number; z: number },
  rotation: { x: number; y: number; z: number; w: number },
): void {
  object.position.copy(position);
  object.quaternion.copy(rotation);
  if (object.parent) {
    object.parent.updateWorldMatrix(true, false);
    object.parent.worldToLocal(object.position);
    object.parent.getWorldQuaternion(parentRotation);
    object.quaternion.premultiply(parentRotation.invert());
  }
  object.updateMatrix();
}
