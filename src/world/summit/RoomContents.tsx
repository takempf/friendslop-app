import { useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import type { Zone } from "./layout";
import { facilityView } from "./architecture/visibility";

// Only for visuals confined to one room. Keep gameplay mounted and
// leave mobile equipment, lights and dynamic shadow casters independent.
export function RoomContents({
  zone,
  children,
}: {
  zone: Zone;
  children: ReactNode;
}) {
  const group = useRef<Group>(null);
  useFrame(({ camera }) => {
    if (group.current) group.current.visible = facilityView(camera).rooms[zone];
  });
  return <group ref={group}>{children}</group>;
}
