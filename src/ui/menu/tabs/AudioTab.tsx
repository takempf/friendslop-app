import { useEffect, useRef, useState, type JSX } from "react";
import { audioManager } from "@/engine/audio/AudioManager";
import { savedDevice, saveDevice } from "@/engine/audio/devicePreferences";
import {
  Button,
  Eyebrow,
  Field,
  Select,
  Separator,
  Stack,
} from "tk-design-system";
import { AudioLevel, type AudioLevelHandle } from "@/ui/menu/AudioLevel";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import styles from "@/ui/menu/Settings.module.css";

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

interface AudioTabProps {
  voice: { running: boolean; toggle(): void };
  audioBlocked: boolean;
  masterVolume: number;
  masterMuted: boolean;
  micMuted: boolean;
  onMasterVolume: (value: number) => void;
  onMasterMuted: (muted: boolean) => void;
  onMicMuted: (muted: boolean) => void;
}

export function AudioTab({
  voice,
  audioBlocked,
  masterVolume,
  masterMuted,
  micMuted,
  onMasterVolume,
  onMasterMuted,
  onMicMuted,
}: AudioTabProps): JSX.Element {
  const micMeterRef = useRef<AudioLevelHandle>(null);
  const [selectedInput, setSelectedInput] = useState(() =>
    savedDevice("input"),
  );
  const [selectedOutput, setSelectedOutput] = useState(() =>
    savedDevice("output"),
  );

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
              value={shown(inputOptions, selectedInput)}
              onValueChange={(v) => {
                if (v === null) return;
                setSelectedInput(v);
                saveDevice("input", v);
                audioManager.setInputDevice(v).catch(console.error);
              }}
            />
          </Field.Root>
          <Field.Root>
            <Field.Label>Speaker</Field.Label>
            <Select
              items={outputOptions}
              value={shown(outputOptions, selectedOutput)}
              onValueChange={(v) => {
                if (v === null) return;
                setSelectedOutput(v);
                saveDevice("output", v);
                audioManager.setOutputDevice(v).catch(console.error);
              }}
            />
          </Field.Root>
        </div>
      </Stack>
      <Separator />
      <Stack gap={2}>
        <div className={styles.deviceRow}>
          <Eyebrow as="h3">Voice diagnostics</Eyebrow>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              voice.toggle();
              audioManager.playMenu();
            }}
          >
            {voice.running ? "Stop and save JSON" : "Start voice check"}
          </Button>
        </div>
        <span className={styles.hint}>
          {voice.running
            ? "Checking voice while you play. Return here to save the last two minutes."
            : "Check network quality and audio levels during play. The local report contains no recordings."}
        </span>
      </Stack>
    </Stack>
  );
}
