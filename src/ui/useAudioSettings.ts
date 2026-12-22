import { useEffect, useState, useSyncExternalStore } from "react";
import { audioManager } from "@/engine/audio/AudioManager";
import {
  savedDevice,
  saveDevice,
  saveMicrophoneEnabled,
  saveSpeakersEnabled,
  speakersEnabled,
  type AudioDeviceKind,
} from "@/engine/audio/devicePreferences";

function deviceOptions(
  devices: MediaDeviceInfo[],
  kind: MediaDeviceKind,
  fallback: string,
) {
  const options = devices
    .filter((d) => d.kind === kind && d.deviceId)
    .map((d, i) => ({
      value: d.deviceId,
      label:
        d.label ||
        (d.deviceId === "default"
          ? fallback
          : `${kind === "audioinput" ? "Microphone" : "Speaker"} ${i + 1}`),
    }));
  if (!options.some((option) => option.value === "default"))
    options.unshift({ value: "default", label: fallback });
  return options;
}

// A saved device that is not plugged in plays through the default one.
function shown(options: { value: string }[], deviceId: string) {
  return options.some((option) => option.value === deviceId)
    ? deviceId
    : "default";
}

export function useAudioSettings() {
  const mic = useSyncExternalStore(
    audioManager.subscribeMicrophone,
    audioManager.microphoneState,
  );
  const [speakers, setSpeakers] = useState(speakersEnabled);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selection, setSelection] = useState(() => ({
    input: savedDevice("input"),
    output: savedDevice("output"),
  }));
  const [error, setError] = useState("");

  // Refresh labels after permission changes and when hardware is unplugged.
  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      const list = await audioManager.enumerateDevices().catch(() => []);
      if (mounted) setDevices(list);
    };
    void refresh();
    const media = navigator.mediaDevices;
    media?.addEventListener?.("devicechange", refresh);
    return () => {
      mounted = false;
      media?.removeEventListener?.("devicechange", refresh);
    };
  }, [mic]);

  function picker(kind: AudioDeviceKind) {
    const input = kind === "input";
    const items = input
      ? deviceOptions(devices, "audioinput", "Default microphone")
      : deviceOptions(devices, "audiooutput", "Default speaker");
    return {
      items,
      value: shown(items, selection[kind]),
      async onValueChange(id: string | null) {
        if (id === null) return;
        try {
          if (input) await audioManager.setInputDevice(id);
          else await audioManager.setOutputDevice(id);
          setSelection((previous) => ({ ...previous, [kind]: id }));
          saveDevice(kind, id);
          setError("");
        } catch (reason) {
          if (reason instanceof DOMException && reason.name === "AbortError")
            return;
          setError(
            input
              ? "Couldn't switch microphones."
              : "Couldn't switch speakers.",
          );
        }
      },
    };
  }

  return {
    input: picker("input"),
    output: picker("output"),
    speakers,
    toggleSpeakers(enabled: boolean) {
      setSpeakers(enabled);
      saveSpeakersEnabled(enabled);
      audioManager.setMasterMuted(!enabled);
    },
    mic,
    micEnabled: mic === "on" || mic === "requesting",
    toggleMic(enabled: boolean) {
      setError("");
      saveMicrophoneEnabled(enabled);
      void audioManager.setMicMuted(!enabled);
    },
    warning:
      mic === "blocked"
        ? "Microphone unavailable. Check your device or permissions and switch it on to retry."
        : error,
  };
}
