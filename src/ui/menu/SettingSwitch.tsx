import { Field, Switch, type SwitchProps } from "tk-design-system";
import { audioManager } from "@/engine/audio/AudioManager";
import styles from "./Settings.module.css";

/** Associate the full settings row with the switch, keeping one activation target per tap. */
export function SettingSwitch({ children, disabled, ...props }: SwitchProps) {
  return (
    <Field.Root className={styles.switchRow} disabled={disabled}>
      <Field.Label className={styles.switchLabel}>{children}</Field.Label>
      <Switch
        {...props}
        onCheckedChange={(checked, details) => {
          props.onCheckedChange?.(checked, details);
          audioManager.playMenu();
        }}
      />
    </Field.Root>
  );
}
