import type { ReactNode } from "react";
import { Accordion, Collapsible, Icon } from "tk-design-system";
import { audioManager } from "@/engine/audio/AudioManager";
import styles from "./Settings.module.css";

type SectionProps = {
  title: string;
  children: ReactNode;
};

/** A main settings section within an Accordion.Root. */
export function SettingsGroup({ title, children }: SectionProps) {
  return (
    <Accordion.Item value={title}>
      <Accordion.Trigger onClick={() => audioManager.playMenu()}>
        {title}
      </Accordion.Trigger>
      <Accordion.Panel>
        <div className={styles.section}>{children}</div>
      </Accordion.Panel>
    </Accordion.Item>
  );
}

/** Keep the primary control accessible while its tuning options are folded. */
export function SettingDetails({ title, children }: SectionProps) {
  return (
    <Collapsible.Root onOpenChange={() => audioManager.playMenu()}>
      <Collapsible.Trigger className={styles.detailsTrigger}>
        {title}
        <Icon name="chevron-down" />
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <div className={`${styles.section} ${styles.detailsContent}`}>
          {children}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
