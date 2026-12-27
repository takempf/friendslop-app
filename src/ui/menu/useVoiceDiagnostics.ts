import { useEffect, useRef, useState } from "react";
import { audioManager } from "@/engine/audio/AudioManager";
import type { IGameSync } from "@/engine/networking/IGameSync";
import { VoiceStats } from "@/engine/networking/voiceStats";
import { downloadJson } from "@/utils/downloadJson";

async function sample(sync: IGameSync, stats: VoiceStats) {
  // eslint-disable-next-line no-restricted-syntax -- Compare against wall timestamps in voice diagnostics.
  const time = Date.now();
  const state = audioManager.getVoiceState();
  const peers = await Promise.all(
    Array.from(sync.getVoicePeers(), async ([id, peer]) => ({
      id,
      ...(await stats.sample(peer)),
    })),
  );
  return { time, ...state, peers };
}

// Owned by GameMenu so sampling continues while the player moves in-game.
export function useVoiceDiagnostics(sync: IGameSync | null) {
  const [running, setRunning] = useState(false);
  const samples = useRef<Awaited<ReturnType<typeof sample>>[]>([]);
  useEffect(() => {
    if (!running || !sync) return;
    const stats = new VoiceStats();
    let cancelled = false;
    let pending = false;
    const collect = async () => {
      if (pending) return;
      pending = true;
      const result = await sample(sync, stats);
      pending = false;
      if (cancelled) return;
      if (samples.current.length === 120) samples.current.shift();
      samples.current.push(result);
    };
    void collect();
    const timer = setInterval(collect, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [running, sync]);

  return {
    running,
    toggle() {
      if (running)
        downloadJson("summit-voice.json", {
          browser: navigator.userAgent.match(
            /(?:Firefox|Edg|Chrome|Version)\/[\d.]+/,
          )?.[0],
          localId: sync?.myId,
          samples: samples.current,
        });
      samples.current = [];
      setRunning(!running);
    },
  };
}
