import { WorldScreens } from "@/gameplay/interactions/WorldScreens";
import { HeldPose } from "./HeldPose";
import { createSilhouetteOutline } from "@/engine/rendering/silhouetteOutline";
import { useFrame } from "@react-three/fiber";
import type { HeldProp } from "./EquipmentBehavior";
import type { EntitySnapshot } from "@/engine/networking/IGameSync";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { RapierRigidBody } from "@react-three/rapier";
import * as THREE from "three";
import { EQUIPMENT, EQUIPMENT_CAPACITY } from "@/gameplay/equipment/equipment";

interface EquipmentContextType {
  registerBody: (id: number, body: RapierRigidBody | null) => void;
  registerVisual: (id: number, visual: THREE.Object3D | null) => void;
  /** Completed local body position plus eye height, independent of visual interpolation. */
  completedEye: React.RefObject<THREE.Vector3 | null>;
  heldPose: React.RefObject<HeldPose>;
  screens: WorldScreens;
  outline: ReturnType<typeof createSilhouetteOutline>;
  worldActions: React.RefObject<Map<string, () => void>>;
  entityGameData: React.RefObject<Map<number, EntitySnapshot["gameData"]>>;
  ownerIds: React.RefObject<Map<number, number>>;
  bodyRefs: React.MutableRefObject<(RapierRigidBody | null)[]>;
  visualRefs: React.MutableRefObject<(THREE.Object3D | null)[]>;
  heldEntityRef: React.MutableRefObject<number>;
  heldPropRef: React.RefObject<HeldProp | null>;
  ownedEntityIds: React.MutableRefObject<Set<number>>;
  ownerVersions: React.MutableRefObject<Map<number, number>>;
  grabCandidateRef: React.MutableRefObject<number>;
  buttonCandidateRef: React.MutableRefObject<boolean>;
  /** Timestamp and index of the last thrown entity to prevent immediate re-grab */
  lastThrowRef: React.MutableRefObject<{ idx: number; time: number }>;
  /** Indexed by equipment ID. A free or held item occupies no slot (-1). */
  rackSlots: React.RefObject<number[]>;
  releaseFromRack: (id: number) => void;
}

const EquipmentContext = createContext<EquipmentContextType | null>(null);

export function EquipmentProvider({ children }: { children: React.ReactNode }) {
  const bodyRefs = useRef<(RapierRigidBody | null)[]>(
    Array(EQUIPMENT_CAPACITY).fill(null),
  );
  const visualRefs = useRef<(THREE.Object3D | null)[]>(
    Array(EQUIPMENT_CAPACITY).fill(null),
  );
  const entityGameData = useRef(new Map<number, EntitySnapshot["gameData"]>());
  const ownerIds = useRef(new Map<number, number>());
  const heldEntityRef = useRef(-1);
  const heldPropRef = useRef<HeldProp | null>(null);
  const completedEye = useRef<THREE.Vector3 | null>(null);
  const heldPose = useRef(new HeldPose());
  const [screens] = useState(() => new WorldScreens());
  const [outline] = useState(createSilhouetteOutline);
  // Only the current target contributes geometry after targeting and physics.
  useFrame(outline.clear, -1);
  useEffect(() => outline.dispose, [outline]);
  const worldActions = useRef(new Map<string, () => void>());
  const ownedEntityIds = useRef<Set<number>>(new Set());
  const ownerVersions = useRef<Map<number, number>>(new Map());
  const grabCandidateRef = useRef(-1);
  const buttonCandidateRef = useRef(false);
  const lastThrowRef = useRef<{ idx: number; time: number }>({
    idx: -1,
    time: 0,
  });
  const rackSlots = useRef(
    Array.from(
      { length: EQUIPMENT_CAPACITY },
      (_, id) => EQUIPMENT[id]?.id ?? -1,
    ),
  );

  const releaseFromRack = useCallback((id: number) => {
    if (rackSlots.current[id] >= 0 && EQUIPMENT[id]?.automatic)
      bodyRefs.current[id]?.setEnabled(true);
    rackSlots.current[id] = -1;
  }, []);
  const registerBody = useCallback(
    (id: number, body: RapierRigidBody | null) => {
      bodyRefs.current[id] = body;
    },
    [],
  );
  const registerVisual = useCallback(
    (id: number, visual: THREE.Object3D | null) => {
      visualRefs.current[id] = visual;
    },
    [],
  );

  return (
    <EquipmentContext.Provider
      value={{
        registerBody,
        registerVisual,
        entityGameData,
        ownerIds,
        bodyRefs,
        visualRefs,
        heldEntityRef,
        heldPropRef,
        completedEye,
        heldPose,
        screens,
        outline,
        worldActions,
        ownedEntityIds,
        ownerVersions,
        grabCandidateRef,
        buttonCandidateRef,
        lastThrowRef,
        rackSlots,
        releaseFromRack,
      }}
    >
      <primitive object={outline.mesh} />
      {children}
    </EquipmentContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useEquipment() {
  const ctx = useContext(EquipmentContext);
  if (!ctx)
    throw new Error("useEquipment must be used within EquipmentProvider");
  return ctx;
}
