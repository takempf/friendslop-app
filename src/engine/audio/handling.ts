export const HANDLING_CUE = "handling:v1";

const actions = ["pickup", "throw", "rackBall", "rackGun"] as const;
export type HandlingSound = (typeof actions)[number];

export function isHandlingSound(value: unknown): value is HandlingSound {
  return actions.some((action) => action === value);
}
