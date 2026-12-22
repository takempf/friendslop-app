import { useEffect, useRef, type JSX } from "react";
import { audioManager } from "@/engine/audio/AudioManager";
import { useAudioSettings } from "@/ui/useAudioSettings";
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

interface AudioTabProps {
  voice: { running: boolean; toggle(): void };
  masterVolume: number;
  onMasterVolume: (value: number) => void;
}

export function AudioTab({
  voice,
  masterVolume,
  onMasterVolume,
}: AudioTabProps): JSX.Element {
  const micMeterRef = useRef<AudioLevelHandle>(null);
  const audio = useAudioSettings();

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
      {audio.warning && (
        <div role="status" className={styles.warning}>
          {audio.warning}
        </div>
      )}
      <Stack gap={3}>
        <SettingSwitch
          checked={audio.speakers}
          onCheckedChange={audio.toggleSpeakers}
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
          disabled={!audio.speakers}
        />
      </Stack>
      <Separator />
      <Stack gap={3}>
        <SettingSwitch
          checked={audio.micEnabled}
          onCheckedChange={audio.toggleMic}
          aria-label="Microphone"
        >
          <span className={styles.toggleLabelGroup}>
            <span className={styles.toggleLabel}>Microphone</span>
            <span className={styles.hint}>
              {audio.mic === "requesting"
                ? "Waiting for permission…"
                : "Let other players hear you"}
            </span>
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
            disabled={!audio.speakers}
            onClick={() => audioManager.playTestSound()}
          >
            Test audio
          </Button>
        </div>
        <div className={styles.devices}>
          <Field.Root>
            <Field.Label>Microphone</Field.Label>
            <Select {...audio.input} />
          </Field.Root>
          <Field.Root>
            <Field.Label>Speaker</Field.Label>
            <Select {...audio.output} />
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
