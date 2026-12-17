import { Slider } from "tk-design-system";
import styles from "./Settings.module.css";

interface SettingSliderProps {
  label: string;
  readout: string | number;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
}

/** Each game setting is a single number, sometimes displayed in different units. */
export function SettingSlider({
  label,
  readout,
  onChange,
  ...props
}: SettingSliderProps) {
  return (
    <Slider
      {...props}
      className={styles.slider}
      label={
        <>
          {label}
          <span aria-hidden="true" className={styles.readout}>
            {readout}
          </span>
        </>
      }
      showValue={false}
      onValueChange={(value) => {
        if (typeof value === "number") onChange(value);
      }}
    />
  );
}
