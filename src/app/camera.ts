import { BASE_FOV } from "@/gameplay/player/fieldOfView";
// The caldera extends 2.26 km from Summit. Include the player's displacement
// and keep the skyline clear of the sky's far-depth pass.
export const gameCamera = {
  position: [0, 2, 0] as [number, number, number],
  fov: BASE_FOV,
  far: 2600,
};
