import { displayCamera } from "@/engine/rendering/displayCamera";
import { EQUIPMENT } from "@/gameplay/equipment/equipment";
import { useEffect, useRef, useMemo, useCallback } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useRapier } from "@react-three/rapier";
import * as THREE from "three";
import { targetingSystem } from "./TargetingSystem";
import { EquipmentProvider } from "./providers/equipmentProvider";
import { rackProvider } from "./providers/rackProvider";
import { ResetButtonProvider } from "./providers/resetButtonProvider";
import { HoopProvider } from "./providers/hoopProvider";
import {
  interactionElement,
  interactionPromptElement,
  reticleCircleElement,
  reticleDotElement,
} from "@/ui/hud/reticleCircleElement";
import { useEquipment } from "@/gameplay/equipment/EquipmentContext";
import { gameConfig } from "@/config";
import { aimCursor } from "@/engine/input/aimCursor";
import { useInput } from "@/engine/input/useInput";
import { autoAimEnabled } from "./assistPolicy";
import { aimState } from "./aimState";
import {
  HELD_PRESENTATION_PRIORITY,
  SCREEN_PRESENTATION_PRIORITY,
} from "@/engine/physics/frameOrder";
import { GROUND_RAY_COLLISION_GROUPS } from "@/constants/physics";
import { TARGET_KINDS, type TargetingContext } from "./types";
import type { OcclusionPredicate } from "./occlusion";

const _rayDir = new THREE.Vector3();
const _cameraPos = new THREE.Vector3();

/** Ignore hits this close to either endpoint — the target's own collider, mostly. */
const OCCLUSION_EPSILON = 0.05;

export function useTargeting(): void {
  const { camera, size } = useThree();
  const input = useInput();
  const { rapier, world } = useRapier();
  const {
    bodyRefs,
    visualRefs,
    heldEntityRef,
    heldPropRef,
    heldPose,
    screens,
    rackSlots,
    grabCandidateRef,
    buttonCandidateRef,
    lastThrowRef,
  } = useEquipment();

  const equipmentProvider = useMemo(
    () => new EquipmentProvider({ bodyRefs, lastThrowRef }, rapier),
    [bodyRefs, lastThrowRef, rapier],
  );
  const resetButtonProvider = useMemo(() => new ResetButtonProvider(), []);
  const hoopProvider = useMemo(() => new HoopProvider(), []);

  useEffect(() => {
    const unregister = [
      targetingSystem.registerProvider(equipmentProvider),
      targetingSystem.registerProvider(
        rackProvider({ bodyRefs, heldEntityRef, rackSlots }, { rapier, world }),
      ),
      targetingSystem.registerProvider(resetButtonProvider),
      targetingSystem.registerProvider(hoopProvider),
    ];
    return () => unregister.forEach((fn) => fn());
  }, [
    equipmentProvider,
    resetButtonProvider,
    hoopProvider,
    bodyRefs,
    heldEntityRef,
    rackSlots,
    rapier,
    world,
  ]);

  // One Ray reused across every occlusion test; its origin/dir are plain mutable vectors.
  const rayRef = useRef<InstanceType<typeof rapier.Ray> | null>(null);

  const isOccluded: OcclusionPredicate = useCallback(
    (from: THREE.Vector3, to: THREE.Vector3): boolean => {
      _rayDir.subVectors(to, from);
      const dist = _rayDir.length();
      if (dist < OCCLUSION_EPSILON) return false;
      _rayDir.divideScalar(dist);

      const ray = (rayRef.current ??= new rapier.Ray(
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 1 },
      ));
      ray.origin.x = from.x;
      ray.origin.y = from.y;
      ray.origin.z = from.z;
      ray.dir.x = _rayDir.x;
      ray.dir.y = _rayDir.y;
      ray.dir.z = _rayDir.z;

      const hit = world.castRay(
        ray,
        dist,
        true,
        undefined,
        GROUND_RAY_COLLISION_GROUPS,
      );

      return Boolean(hit && hit.timeOfImpact < dist - OCCLUSION_EPSILON);
    },
    [rapier, world],
  );

  const ctxRef = useRef<TargetingContext>({
    camera,
    aspect: 1,
    isHoldingEquipment: false,
    cameraPosition: _cameraPos,
    isManualAiming: false,
    manualAimX: 0,
    manualAimY: 0,
  });

  const targetAtCapture = useRef(new THREE.Vector3());
  useFrame((_, delta) => {
    camera.getWorldPosition(_cameraPos);

    const ctx = ctxRef.current;
    ctx.camera = camera;
    ctx.aspect = size.width / (size.height || 1);
    ctx.heldEquipmentKind = heldPropRef.current
      ? "prop"
      : EQUIPMENT[heldEntityRef.current]?.kind;
    ctx.isHoldingEquipment = ctx.heldEquipmentKind !== undefined;
    ctx.autoAim = autoAimEnabled(input.getActiveDevice(), gameConfig);
    // The cursor is advanced by the input layer at priority -1, above.
    ctx.isManualAiming = aimCursor.active;
    ctx.manualAimX = aimCursor.x;
    ctx.manualAimY = aimCursor.y;

    screens.pick(camera, ctx.aspect, aimCursor, isOccluded);
    ctx.overScreen = !!screens.hovered;
    const state = targetingSystem.update(ctx, gameConfig, delta, isOccluded);
    if (state.targetPoint)
      targetAtCapture.current.copy(state.targetPoint).project(camera);

    // Publish the pick to the outline/interaction refs the basketball scene reads.
    grabCandidateRef.current =
      state.targetKind === TARGET_KINDS.equipment ? state.targetIndex : -1;
    buttonCandidateRef.current = state.targetKind === TARGET_KINDS.resetButton;
  }, -0.6);

  useFrame((_, dt) => {
    // Reproject the cursor if the physics step moved the eye since capture.
    if (!camera.position.equals(_cameraPos))
      screens.pick(camera, ctxRef.current.aspect, aimCursor, isOccluded);
    screens.present(
      camera,
      visualRefs.current[heldEntityRef.current],
      dt,
      gameConfig.reduceCameraMotion,
    );
  }, SCREEN_PRESENTATION_PRIORITY);

  // Read the final pose after Rapier, including on frames between ticks.
  useFrame(() => {
    const height = size.height || window.innerHeight;
    const dot = reticleDotElement.current;
    if (dot)
      dot.style.transform = aimCursor.active
        ? `translate3d(${aimCursor.x * height}px, ${-aimCursor.y * height}px, 0)`
        : "";
    const circleEl = reticleCircleElement.current;
    const pose = heldPose.current.get(heldEntityRef.current);
    const action = interactionElement.current;
    const rack = aimState.targetKind === TARGET_KINDS.rack;
    const prompt = interactionPromptElement.current;
    if (prompt) {
      let label = "";
      if (screens.hovered) label = screens.focused ? "Back" : "Focus";
      else if (aimState.targetKind === TARGET_KINDS.worldAction)
        label = "Press button";
      else if (rack && heldEntityRef.current >= 0) label = "Return";
      else if (
        heldEntityRef.current < 0 &&
        !heldPropRef.current &&
        (aimState.targetKind === TARGET_KINDS.equipment ||
          aimState.targetKind === TARGET_KINDS.prop)
      )
        label = "Pick up";
      if (prompt.textContent !== label) {
        prompt.textContent = label;
        prompt.toggleAttribute("data-focused", screens.focused);
      }
    }
    const visibility = screens.hovered ? "hidden" : "";
    if (dot) dot.style.visibility = visibility;
    if (circleEl) circleEl.style.visibility = visibility;
    if (screens.hovered) {
      if (action) action.style.visibility = "hidden";
      return;
    }
    const selected =
      pose && (rack || aimState.targetKind === TARGET_KINDS.worldAction);
    let px = aimState.screenX * height;
    let py = -aimState.screenY * height;
    // One render can span several physics steps. Follow the displayed eye
    // and pickup while preserving the assist animation and captured input.
    if (aimState.targetPoint && (!pose || selected)) {
      const visual =
        aimState.targetKind === TARGET_KINDS.equipment
          ? visualRefs.current[aimState.targetIndex]
          : null;
      if (visual) visual.getWorldPosition(_rayDir);
      else _rayDir.copy(aimState.targetPoint);
      _rayDir.project(displayCamera(camera)).sub(targetAtCapture.current);
      px += _rayDir.x * size.width * 0.5;
      py -= _rayDir.y * height * 0.5;
    }
    if (action) {
      if (action.hasAttribute("data-rack") !== rack)
        action.toggleAttribute("data-rack", rack);
      action.style.visibility = selected ? "visible" : "hidden";
      if (selected) action.style.transform = `translate3d(${px}px, ${py}px, 0)`;
    }
    if (circleEl) {
      if (pose) {
        _rayDir
          .copy(camera.position)
          .add(pose.direction)
          .project(displayCamera(camera));
        px = _rayDir.x * size.width * 0.5;
        py = -_rayDir.y * height * 0.5;
      }
      // Project the shot cone through the current zoom, leaving room for
      // the center dot even on small screens. Other items keep the assist ring.
      const radius = pose?.spread
        ? Math.hypot(
            3,
            (pose.spread * camera.projectionMatrix.elements[5] * height) / 2,
          )
        : 8.5 * (aimState.isManualAiming ? 1.1 : 1 - 0.1 * aimState.lock);
      circleEl.style.setProperty("--aim-radius", `${radius}px`);
      circleEl.style.transform = `translate3d(${px}px, ${py}px, 0)`;
      circleEl.style.opacity = aimState.isManualAiming
        ? "1"
        : `${0.6 + 0.4 * aimState.lock}`;
    }
  }, HELD_PRESENTATION_PRIORITY);
}
