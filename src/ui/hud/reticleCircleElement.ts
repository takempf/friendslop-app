import type { RefObject } from "react";

/** Updated by the frame loop without a React render for every camera change. */
export const reticleCircleElement: RefObject<HTMLDivElement | null> = {
  current: null,
};

export const reticleDotElement: RefObject<SVGSVGElement | null> = {
  current: null,
};

export const interactionElement: RefObject<SVGSVGElement | null> = {
  current: null,
};

export const interactionPromptElement: RefObject<HTMLSpanElement | null> = {
  current: null,
};
