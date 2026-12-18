import { interactionGroups } from "@react-three/rapier";

export const GRAVITY = -9.81; // m/s²

const GROUP_ENVIRONMENT = 0;
const GROUP_PLAYER = 1;
const GROUP_BALL = 2;
const GROUP_REMOTE_PLAYER = 3;
const GROUP_DEBRIS = 4;

// Ceramic and plywood fragments contact the scenery and one another.
export const DEBRIS_COLLISION_GROUPS = interactionGroups(
  [GROUP_DEBRIS],
  [GROUP_ENVIRONMENT, GROUP_DEBRIS],
);

// Client-local splinters must not support or push replicated crate shells.
export const CRATE_COLLISION_GROUPS = interactionGroups(
  [GROUP_ENVIRONMENT],
  [GROUP_ENVIRONMENT, GROUP_PLAYER, GROUP_BALL, GROUP_REMOTE_PLAYER],
);

/** Local dynamic player collides with environment, balls, and remote players */
export const PLAYER_COLLISION_GROUPS = interactionGroups(
  [GROUP_PLAYER],
  [GROUP_ENVIRONMENT, GROUP_BALL, GROUP_REMOTE_PLAYER],
);

/** Free/thrown/loose balls collide with environment, local player, other balls, and remote players */
export const BALL_COLLISION_GROUPS = interactionGroups(
  [GROUP_BALL],
  [GROUP_ENVIRONMENT, GROUP_PLAYER, GROUP_BALL, GROUP_REMOTE_PLAYER],
);

/** Held/dribbled balls interact only with environment to prevent self-shove against the holder */
export const HELD_BALL_COLLISION_GROUPS = interactionGroups(
  [GROUP_BALL],
  [GROUP_ENVIRONMENT],
);

/** Remote kinematic players collide with the local player and balls */
export const REMOTE_PLAYER_COLLISION_GROUPS = interactionGroups(
  [GROUP_REMOTE_PLAYER],
  [GROUP_PLAYER, GROUP_BALL],
);

/** Ground raycast filter queries environment only, ignoring balls and remote players */
export const GROUND_RAY_COLLISION_GROUPS = interactionGroups(
  [GROUP_PLAYER],
  [GROUP_ENVIRONMENT],
);

/** Player rigid body mass (kg) — authoritative mass prevents balls from knocking or launching the player */
export const PLAYER_MASS = 75;
