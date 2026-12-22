import type { ButtonAction, ButtonTransition, InputFrame } from "./actions";

export interface InputEvents {
  isGameplayActive(): boolean;
  /** Event-based inputs can change several times between polls. */
  button(
    action: ButtonAction,
    down: boolean,
    time: number,
    gesture?: ButtonTransition["gesture"],
  ): void;
  /** Event devices can timestamp movement changes between polls. */
  move?(x: number, y: number, time: number): void;
  /** Loss of control must not synthesize a release. */
  cancel(): void;
}

export interface InputSource {
  readonly id: string;
  /** Attach listeners; returns teardown. */
  connect(events?: InputEvents): () => void;
  /** Write this source's contribution into `frame`. Once per rendered frame. */
  sample(frame: InputFrame, dt: number): void;
  /** Drop all held state - text input opened, window blurred, menu opened. */
  reset(): void;
}
