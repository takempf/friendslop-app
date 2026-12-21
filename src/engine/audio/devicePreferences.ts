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
