import { Button, Input, Panel } from "tk-design-system";
import { useState, useRef, useEffect, type JSX } from "react";
import { useGameSync } from "@/engine/networking/GameSyncProvider";
import { getPlayerColor, getPlayerEmoji } from "@/utils/colors";
import { setTextInputActive } from "@/engine/input/textInputMode";
import type { ChatMessage } from "@/engine/networking/IGameSync";
import styles from "./ChatOverlay.module.css";

const phrases = ["Ready!", "Pass here!", "Nice shot!", "Meet at the range."];
const PEEK_MS = 7000;

interface ChatOverlayProps {
  active: boolean;
  onClose: () => void;
  isMenuOpen: boolean;
}

export function ChatOverlay({
  active,
  onClose,
  isMenuOpen,
}: ChatOverlayProps): JSX.Element | null {
  const { sync } = useGameSync();
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [quick, setQuick] = useState(-1);
  const [draft, setDraft] = useState("");
  const [peeking, setPeeking] = useState(false);

  const initializedRef = useRef(false);
  const lastMessage = useRef<string | undefined>(undefined);
  const peekTimeoutRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTextInputActive(active);
    if (active) {
      inputRef.current?.focus();
    }
    return (): void => {
      setTextInputActive(false);
    };
  }, [active]);

  useEffect(() => {
    if (!sync) return;
    const unsub = sync.subscribeToChat((messages) => {
      setChatMessages(messages);
      const latest = messages.at(-1)?.id;
      if (!initializedRef.current) {
        initializedRef.current = true;
        lastMessage.current = latest;
        return;
      }
      if (latest && latest !== lastMessage.current) {
        setPeeking(true);
        if (peekTimeoutRef.current !== null) {
          window.clearTimeout(peekTimeoutRef.current);
        }
        peekTimeoutRef.current = window.setTimeout((): void => {
          setPeeking(false);
        }, PEEK_MS);
      }
      lastMessage.current = latest;
    });
    return (): void => {
      unsub();
    };
  }, [sync]);

  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setDraft("");
        onClose();
      }
    };

    const pad = (event: Event) => {
      const button = (event as CustomEvent<number>).detail;
      if (button === 0) {
        inputRef.current?.form?.requestSubmit();
        return;
      }
      if (button < 12 || button > 15) return;
      const i =
        (quick + (button === 12 || button === 14 ? -1 : 1) + phrases.length) %
        phrases.length;
      setQuick(i);
      setDraft(phrases[i]);
    };
    window.addEventListener("chatpad", pad);
    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return (): void => {
      window.removeEventListener("chatpad", pad);
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [active, onClose, quick]);

  useEffect(() => {
    return (): void => {
      if (peekTimeoutRef.current !== null) {
        window.clearTimeout(peekTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop =
        messagesContainerRef.current.scrollHeight;
    }
  }, [chatMessages, active]);

  if (isMenuOpen || (chatMessages.length === 0 && !active)) {
    return null;
  }

  const containerClass = `${styles.container} ${
    active ? styles.active : peeking ? styles.peeking : ""
  }`;

  const messagesClass = `${styles.messages} ${
    active ? styles.messagesActive : styles.messagesPeek
  }`;

  return (
    <div className={containerClass}>
      <div
        ref={messagesContainerRef}
        className={messagesClass}
        role="log"
        aria-label="Lobby chat"
      >
        {chatMessages.map((msg) => (
          <Panel key={msg.id} className={styles.message}>
            <span
              className={styles.sender}
              style={{ color: getPlayerColor(msg.senderColorIndex ?? 0) }}
            >
              {getPlayerEmoji(msg.senderEmojiIndex ?? 0)} {msg.senderName}:{" "}
            </span>
            <span>{msg.text}</span>
          </Panel>
        ))}
      </div>

      {active && (
        <form
          className={styles.inputRow}
          onSubmit={(e): void => {
            e.preventDefault();
            const message = draft.trim();
            if (message) sync?.sendChatMessage(message);
            setDraft("");
            onClose();
          }}
        >
          <Input
            aria-label="Chat message"
            enterKeyHint="send"
            autoComplete="off"
            ref={inputRef}
            className={styles.input}
            type="text"
            placeholder="Type or use D-pad · A sends"
            value={draft}
            onChange={(e): void => setDraft(e.target.value)}
          />
          <Button type="submit" variant="primary">
            Send
          </Button>
          <Button
            type="button"
            onClick={() => {
              setDraft("");
              onClose();
            }}
          >
            Close
          </Button>
        </form>
      )}
    </div>
  );
}
