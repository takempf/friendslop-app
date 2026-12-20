// @vitest-environment happy-dom
import { it, expect, vi } from "vitest";
import { YjsWebRtcAdapter } from "./YjsWebRtcAdapter";
import { networkTime } from "./motion";

const transport = vi.hoisted(() => {
  const states = new Map<number, unknown>();
  const local: Record<string, unknown> = {};
  type Change = { added: number[]; updated: number[]; removed: number[] };
  let observe: (c: Change) => void;
  return {
    states,
    local,
    change: (c: Partial<Change>) =>
      observe({ added: [], updated: [], removed: [], ...c }),
    provider: class {
      awareness = {
        getStates: () => states,
        getLocalState: () => local,
        setLocalStateField: (key: string, state: unknown) => {
          local[key] = state;
        },
        on: (_name: string, fn: typeof observe) => {
          observe = fn;
        },
      };
      on = vi.fn();
      destroy = vi.fn();
    },
  };
});
vi.mock("y-webrtc", () => ({ WebrtcProvider: transport.provider }));

it("keeps the local appearance in sync after a lower-ID peer claims our color", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const sync = new YjsWebRtcAdapter();
  const appearance = vi.fn();
  sync.onLocalAppearance = appearance;
  try {
    await sync.connect("test");
    vi.advanceTimersByTime(200);
    const first = sync.myColorIndex;
    expect(appearance).toHaveBeenCalledExactlyOnceWith(
      first,
      sync.myEmojiIndex,
    );
    const id = sync.myId - 1;
    transport.states.set(id, {
      playerState: { name: "guest", colorIndex: first },
    });
    transport.change({ added: [id] });
    expect(sync.myColorIndex).not.toBe(first);
    expect(appearance).toHaveBeenLastCalledWith(
      sync.myColorIndex,
      sync.myEmojiIndex,
    );
    expect(transport.local.playerState).toMatchObject({
      colorIndex: sync.myColorIndex,
    });
  } finally {
    sync.disconnect();
    vi.useRealTimers();
    transport.states.clear();
  }
});

it("coalesces cues, skips join history, ignores unchanged peers and rejects expired or duplicate data", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const sync = new YjsWebRtcAdapter();
  try {
    await sync.connect("test");
    vi.advanceTimersByTime(200);
    const id = sync.myId + 1;
    const sound = vi.fn(),
      effect = vi.fn(),
      move = vi.fn();
    sync.onSoundEvent = sound;
    sync.onPlayerMove = move;
    sync.world.listen("fx", effect);
    for (let i = 0; i < 22; i++) sync.world.emit("fx", { id: i });
    expect(sync.pendingCues).toBe(true);
    sync.updateMyPresence({ position: [0, 0, 0], rotation: [0, 0, 0] });
    expect(sync.pendingCues).toBe(false);
    expect(
      (transport.local.playerState as { cues: unknown[] }).cues,
    ).toHaveLength(16);
    effect.mockClear();
    const now = networkTime();
    const packet = {
      name: "guest",
      sent: now,
      position: [1, 2, 3],
      rotation: [0, 0, 0],
      cues: [
        { scope: "fx", at: now, record: { id: 5, time: now / 1000 } },
        {
          scope: "sound",
          at: now,
          record: { id: 4, pos: [0, 0, 0], speed: 1, surface: "rim" },
        },
        {
          scope: "fx",
          at: now - 700,
          record: { id: 6, time: now / 1000 - 0.7 },
        },
      ],
    };
    transport.states.set(id, { playerState: packet });
    transport.change({ added: [id] });
    expect(move).toHaveBeenCalledOnce();
    expect(effect).not.toHaveBeenCalled();
    packet.sent++;
    transport.change({ updated: [id + 1] });
    expect(move).toHaveBeenCalledOnce();
    transport.change({ updated: [id] });
    expect(sound).toHaveBeenCalledOnce();
    expect(effect).toHaveBeenCalledOnce();
    packet.sent++;
    transport.change({ updated: [id] });
    expect(sound).toHaveBeenCalledOnce();
    expect(effect).toHaveBeenCalledOnce();
    packet.sent -= 100;
    transport.change({ updated: [id] });
    expect(move).toHaveBeenCalledTimes(3);
    transport.change({ removed: [id] });
    expect(sync.world.offsetMs(id)).toBe(0);
  } finally {
    sync.disconnect();
    vi.useRealTimers();
    transport.states.clear();
  }
});
