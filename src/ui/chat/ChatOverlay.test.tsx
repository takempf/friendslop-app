// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isTextInputActive } from "@/engine/input/textInputMode";
import { ChatOverlay } from "./ChatOverlay";

const sync = vi.hoisted(() => ({
  subscribeToChat: () => () => {},
  sendChatMessage: vi.fn(),
}));
vi.mock("@/engine/networking/GameSyncProvider", () => ({
  useGameSync: () => ({ sync }),
}));

let root: Root;
let container: HTMLDivElement;
const onClose = vi.fn();

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(<ChatOverlay active isMenuOpen={false} onClose={onClose} />),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  expect(isTextInputActive()).toBe(false);
});

it("focuses the message field and sends one trimmed message on submit", async () => {
  const input = container.querySelector("input")!;
  expect(document.activeElement).toBe(input);
  expect(isTextInputActive()).toBe(true);
  await act(async () => {
    // Simulate a native input event without React's tracked value setter.
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, "  hi team  ");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    container.querySelector("button")!.click();
  });
  expect(sync.sendChatMessage).toHaveBeenCalledExactlyOnceWith("hi team");
  expect(onClose).toHaveBeenCalledOnce();
  expect(input.value).toBe("");
});

it("leaves Escape to text composition, then cancels without sending", async () => {
  function escape(isComposing: boolean) {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        isComposing,
        cancelable: true,
      }),
    );
  }
  await act(async () => escape(true));
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => escape(false));
  expect(onClose).toHaveBeenCalledOnce();
  expect(sync.sendChatMessage).not.toHaveBeenCalled();
});
it("sends one controller quick message", async () => {
  await act(async () => {
    window.dispatchEvent(new CustomEvent("chatpad", { detail: 13 }));
  });
  await act(async () => {
    window.dispatchEvent(new CustomEvent("chatpad", { detail: 0 }));
  });
  expect(sync.sendChatMessage).toHaveBeenCalledExactlyOnceWith("Ready!");
});
