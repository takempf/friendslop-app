// The chosen microphone and speaker, kept across reloads. "default" follows
// the system device and is stored as no entry.
const KEYS = {
  input: "friendslop_micDevice",
  output: "friendslop_speakerDevice",
} as const;

export type AudioDeviceKind = keyof typeof KEYS;

export function savedDevice(kind: AudioDeviceKind): string {
  return localStorage.getItem(KEYS[kind]) ?? "default";
}

export function saveDevice(kind: AudioDeviceKind, deviceId: string): void {
  if (deviceId === "default") localStorage.removeItem(KEYS[kind]);
  else localStorage.setItem(KEYS[kind], deviceId);
}

const MIC_MUTED = "friendslop_micMuted";
const MASTER_MUTED = "friendslop_masterMuted";

export function microphoneEnabled() {
  // A new player hasn't opted into capture yet.
  return localStorage.getItem(MIC_MUTED) === "false";
}

export function saveMicrophoneEnabled(enabled: boolean) {
  localStorage.setItem(MIC_MUTED, String(!enabled));
}

export function speakersEnabled() {
  return localStorage.getItem(MASTER_MUTED) !== "true";
}

export function saveSpeakersEnabled(enabled: boolean) {
  localStorage.setItem(MASTER_MUTED, String(!enabled));
}
