import { useEffect, useRef, useState, type JSX } from "react";
import { audioManager } from "@/audio/AudioManager";
import {
  Button,
  Eyebrow,
  Field,
  Select,
  Separator,
  Stack,
} from "tk-design-system";
import { AudioLevel, type AudioLevelHandle } from "../AudioLevel";
import { SettingSwitch } from "../SettingSwitch";
import { SettingSlider } from "../SettingSlider";
import styles from "../Settings.module.css";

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

interface AudioTabProps {
  audioBlocked: boolean;
  masterVolume: number;
  masterMuted: boolean;
  micMuted: boolean;
  onMasterVolume: (value: number) => void;
  onMasterMuted: (muted: boolean) => void;
  onMicMuted: (muted: boolean) => void;
}

export function AudioTab({
  audioBlocked,
  masterVolume,
  masterMuted,
  micMuted,
  onMasterVolume,
  onMasterMuted,
  onMicMuted,
}: AudioTabProps): JSX.Element {
  const micMeterRef = useRef<AudioLevelHandle>(null);
  const [selectedInput, setSelectedInput] = useState("default");
  const [selectedOutput, setSelectedOutput] = useState("default");

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    let mounted = true;
    audioManager.enumerateDevices().then((devs) => {
      if (mounted) setDevices(devs);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const inputOptions = deviceOptions(
    devices,
    "audioinput",
    "Default microphone",
  );
  const outputOptions = deviceOptions(
    devices,
    "audiooutput",
    "Default speaker",
  );

  useEffect(() => {
    let raf: number;
    const loop = () => {
      const { mic } = audioManager.getVolumes();
      micMeterRef.current?.setValue(Math.min(1, mic * 5));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <Stack gap={5}>
      {audioBlocked && (
        <div role="status" className={styles.warning}>
          Your microphone is blocked. Allow microphone access to use voice chat.
        </div>
      )}
      <Stack gap={3}>
        <SettingSwitch
          checked={!masterMuted}
          onCheckedChange={(checked) => onMasterMuted(!checked)}
          aria-label="Sound output"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Sound output</span>
            <span className={styles.hint}>Game audio and voice chat</span>
          </span>
        </SettingSwitch>
        <SettingSlider
          label="Master volume"
          readout={`${masterVolume}%`}
          value={masterVolume}
          onChange={onMasterVolume}
          min={0}
          max={100}
          disabled={masterMuted}
        />
      </Stack>
      <Separator />
      <Stack gap={3}>
        <SettingSwitch
          checked={!micMuted && !audioBlocked}
          disabled={audioBlocked}
          onCheckedChange={(checked) => onMicMuted(!checked)}
          aria-label="Microphone"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Microphone</span>
            <span className={styles.hint}>Let other players hear you</span>
          </span>
        </SettingSwitch>
        <AudioLevel label="Microphone level" ref={micMeterRef} />
      </Stack>
      <Separator />
      <Stack gap={3}>
        <div className={styles.toggleRow}>
          <Eyebrow as="h3">Audio devices</Eyebrow>
          <Button
            type="button"
            size="sm"
            disabled={masterMuted}
            onClick={() => audioManager.playTestSound()}
          >
            Test audio
          </Button>
        </div>
        <div className={styles.devices}>
          <Field.Root>
            <Field.Label>Microphone</Field.Label>
            <Select
              items={inputOptions}
              value={selectedInput}
              onValueChange={(v) => {
                if (v === null) return;
                setSelectedInput(v);
                audioManager.setInputDevice(v).catch(console.error);
              }}
            />
          </Field.Root>
          <Field.Root>
            <Field.Label>Speaker</Field.Label>
            <Select
              items={outputOptions}
              value={selectedOutput}
              onValueChange={(v) => {
                if (v === null) return;
                setSelectedOutput(v);
                audioManager.setOutputDevice(v).catch(console.error);
              }}
            />
          </Field.Root>
        </div>
      </Stack>
    </Stack>
  );
}
