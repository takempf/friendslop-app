import { EQUIPMENT_CAPTURE_PRIORITY } from "@/engine/physics/frameOrder";
import { useFrame, useThree } from "@react-three/fiber";
import { Quaternion, Vector3, type Matrix4 } from "three";
import type {
  InputCommand,
  InputTimeline,
} from "@/gameplay/player/InputTimeline";
import type { ButtonTransition } from "@/engine/input/actions";
import { useInput } from "@/engine/input/useInput";
import { useEquipment } from "./EquipmentContext";
import { EQUIPMENT } from "./equipment";
import type {
  EquipmentBehavior,
  EquipmentBehaviors,
  HeldProp,
} from "./EquipmentBehavior";
import { gameConfig } from "@/config";
import { resolveEquipmentAim } from "./equipmentAim";
import { aimState } from "@/engine/targeting/aimState";
import { TARGET_KINDS } from "@/engine/targeting/types";
import { autoAimEnabled } from "@/engine/targeting/assistPolicy";

interface ToolAim {
  kind: "tool";
  // Preserve the interpolated eye and zoom that produced the displayed ray.
  origin: Vector3;
  projection: Matrix4;
  direction: Vector3;
  orientation: Quaternion;
  manual: boolean;
  autoAim: boolean;
  targetIndex: number;
}

export type EquipmentIntent =
  | ToolAim
  | { kind: "screen"; activate?: () => void }
  | {
      kind: "interact";
      target: string | null;
      grab: number;
      slot: number;
      reset: boolean;
      holding: number | HeldProp;
      orientation: Quaternion;
    }
  | {
      kind: "throw";
      prop?: HeldProp;
      orientation: Quaternion;
      direction: Vector3;
      targetIndex?: number;
    };

export type ToolAction = "fire" | "reload" | "secondary";

export function toolAction(
  { action, down, time }: ButtonTransition,
  command: InputCommand,
): ToolAction | undefined {
  if (!down) return;
  if (action === "fire" || action === "reload" || action === "secondary")
    return action;
  // One trigger can map to both actions, even on a tap that ended before
  // the tick. Only treat charge as a separate fire binding when unaliased.
  if (action !== "chargeThrow" || command.frame.buttons.fire) return;
  if (
    command.transitions.some(
      (edge) => edge.action === "fire" && edge.down && edge.time === time,
    )
  )
    return;
  return "fire";
}

/** Capture the view and interaction at the time of each input edge, before the next physics tick. */
export function useEquipmentInput(
  active: boolean,
  timeline: InputTimeline<EquipmentIntent> | undefined,
  behaviors: EquipmentBehaviors,
  cancel: () => void,
) {
  const { camera, size } = useThree();
  const input = useInput();
  const {
    screens,
    heldEntityRef,
    heldPropRef,
    grabCandidateRef,
    buttonCandidateRef,
  } = useEquipment();
  function aim(
    behavior: Pick<EquipmentBehavior, "use" | "aimTargetKind">,
    out: Vector3,
  ) {
    return resolveEquipmentAim(
      camera,
      size.width / (size.height || 1),
      aimState,
      behavior,
      input.getActiveDevice(),
      gameConfig,
      out,
    );
  }

  // The ray and its target must agree, even on ticks without a captured
  // view (menu, terminal, first tick after pickup or input cancellation).
  function targetIndex(behavior: EquipmentBehavior) {
    if (
      aimState.isManualAiming ||
      !autoAimEnabled(input.getActiveDevice(), gameConfig)
    )
      return undefined;
    return aimState.targetKind === behavior.aimTargetKind
      ? aimState.targetIndex
      : -1;
  }

  useFrame(() => {
    if (!active) {
      cancel();
      return;
    }
    if (!timeline) return;
    if (screens.hovered) {
      timeline.setViewContext(undefined);
      timeline.captureActions((edge) => ({
        kind: "screen",
        activate: screens.capture(edge, input.getActiveDevice()),
      }));
      return;
    }
    const holding = heldEntityRef.current;
    const grab = grabCandidateRef.current;
    const item = heldPropRef.current
      ? undefined
      : EQUIPMENT[holding >= 0 ? holding : grab];
    const behavior = item && behaviors[item.kind];
    const autoAim = autoAimEnabled(input.getActiveDevice(), gameConfig);
    const toolAim: ToolAim | undefined = behavior?.use
      ? {
          kind: "tool",
          origin: camera.position.clone(),
          projection: camera.projectionMatrix.clone(),
          direction: aim(behavior, new Vector3()),
          orientation: camera.quaternion.clone(),
          manual: aimState.isManualAiming,
          autoAim,
          targetIndex: targetIndex(behavior) ?? -1,
        }
      : undefined;
    const throwAim =
      behavior && !behavior.use
        ? {
            kind: "throw" as const,
            orientation: camera.quaternion.clone(),
            direction: aim(behavior, new Vector3()),
            targetIndex: targetIndex(behavior),
          }
        : undefined;
    timeline.setViewContext(toolAim ?? throwAim);
    timeline.captureActions(({ action, down }) => {
      if (action === "interact" && down) {
        return {
          kind: "interact",
          target:
            aimState.targetKind === TARGET_KINDS.worldAction ||
            aimState.targetKind === TARGET_KINDS.prop
              ? aimState.targetId
              : null,
          grab,
          slot:
            aimState.targetKind === TARGET_KINDS.rack
              ? aimState.targetIndex
              : -1,
          reset: buttonCandidateRef.current,
          holding: heldPropRef.current ?? heldEntityRef.current,
          orientation: camera.quaternion.clone(),
        };
      }
      // A tap can wait for physics while the reticle keeps moving.
      if (down && action === "chargeThrow") return toolAim;
      if (action === "fire" && down && toolAim) return toolAim;
      if ((action === "fire" && down) || (action === "chargeThrow" && !down))
        return (
          throwAim ?? {
            kind: "throw",
            prop: heldPropRef.current ?? undefined,
            orientation: camera.quaternion.clone(),
            direction: aim({}, new Vector3()),
          }
        );
    });
  }, EQUIPMENT_CAPTURE_PRIORITY);

  return { aim, targetIndex, camera, input };
}
