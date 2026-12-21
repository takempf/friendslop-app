import { useEffect, useRef, type JSX } from "react";
import { audioManager } from "@/engine/audio/AudioManager";
import { getPlayerColor, getPlayerEmoji } from "@/utils/colors";
import { Badge, Eyebrow, Panel, Stack } from "tk-design-system";
import { AudioLevel, type AudioLevelHandle } from "@/ui/menu/AudioLevel";
import { SettingSwitch } from "@/ui/menu/SettingSwitch";
import { SettingSlider } from "@/ui/menu/SettingSlider";
import styles from "@/ui/menu/Settings.module.css";

interface ConnectedPeer {
  id: number;
  name: string;
  colorIndex: number;
  emojiIndex: number;
}

interface PlayersTabProps {
  myName: string;
  myColorIndex: number;
  myEmojiIndex: number;
  connectedPeers: ConnectedPeer[];
  peerVolumes: Record<number, number>;
  peerMuted: Record<number, boolean>;
  onPeerVolume: (id: number, value: number) => void;
  onPeerMuted: (id: number, muted: boolean) => void;
}

export function PlayersTab({
  myName,
  myColorIndex,
  myEmojiIndex,
  connectedPeers,
  peerVolumes,
  peerMuted,
  onPeerVolume,
  onPeerMuted,
}: PlayersTabProps): JSX.Element {
  const peerMeterRefs = useRef<Map<number, AudioLevelHandle>>(new Map());

  useEffect(() => {
    if (!connectedPeers.length) return;
    let raf: number;
    const loop = () => {
      const currentPeerVols = audioManager.getPeerVolumes();
      peerMeterRefs.current.forEach((handle, id) => {
        handle.setValue(Math.min(1, (currentPeerVols[id] ?? 0) * 5));
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [connectedPeers.length]);

  return (
    <Stack gap={4}>
      <Eyebrow as="h3">Online ({connectedPeers.length + 1})</Eyebrow>
      <div className={styles.actions}>
        <strong
          className={styles.player}
          style={{ color: getPlayerColor(myColorIndex) }}
        >
          {getPlayerEmoji(myEmojiIndex)} {myName}
        </strong>
        <Badge>You</Badge>
      </div>
      {connectedPeers.map((peer) => {
        const vol = peerVolumes[peer.id] ?? 100;
        const muted = peerMuted[peer.id] ?? false;
        return (
          <Panel key={peer.id} className={styles.peer} variant="outline">
            <Stack gap={3}>
              <SettingSwitch
                checked={!muted}
                onCheckedChange={(checked) => onPeerMuted(peer.id, !checked)}
                aria-label={`Voice audio for ${peer.name}`}
              >
                <strong
                  className={styles.player}
                  style={{ color: getPlayerColor(peer.colorIndex) }}
                >
                  {getPlayerEmoji(peer.emojiIndex)} {peer.name}
                </strong>
              </SettingSwitch>
              <AudioLevel
                label={`Voice level for ${peer.name}`}
                ref={(handle) => {
                  if (handle) peerMeterRefs.current.set(peer.id, handle);
                  else peerMeterRefs.current.delete(peer.id);
                }}
              />
              <SettingSlider
                label={`Volume for ${peer.name}`}
                readout={`${vol}%`}
                value={vol}
                onChange={(value) => onPeerVolume(peer.id, value)}
                min={0}
                max={200}
                disabled={muted}
              />
            </Stack>
          </Panel>
        );
      })}
    </Stack>
  );
}
