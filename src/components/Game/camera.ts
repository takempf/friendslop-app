import { BASE_FOV } from "@/components/3d/PlayerController/fieldOfView";
// The outer range is 1.8 km from Summit. Include the player's displacement
// and keep the skyline clear of the sky's far-depth pass.
export const gameCamera = {
  position: [0, 2, 0] as [number, number, number],
  fov: BASE_FOV,
  far: 2600,
};
