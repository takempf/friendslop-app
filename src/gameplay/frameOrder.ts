export const PHYSICS_STEP = 1 / 60;
/** Maximum time accepted by react-three-rapier's fixed-step accumulator. */
export const MAX_PHYSICS_DELTA = 0.5;

/** Resolve look and targeting (-0.6) before capturing action context.
 * Each Rapier tick consumes one command for movement and equipment.
 * Publish the completed state after refreshing the local held pose. */
export const INPUT_PRIORITY = -1.1;
export const LOOK_PRIORITY = -1;
export const PLAYER_VIEW_PRIORITY = -0.8;
export const EQUIPMENT_CAPTURE_PRIORITY = -0.2;
export const EQUIPMENT_RECEIVE_PRIORITY = -0.15;
export const PHYSICS_PRIORITY = -0.1;
export const PLAYER_PRESENTATION_PRIORITY = -0.09;
export const HELD_POSE_PRIORITY = -0.08;
export const EQUIPMENT_SEND_PRIORITY = -0.05;
export const HELD_PRESENTATION_PRIORITY = 0;
