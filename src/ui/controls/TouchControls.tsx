import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "tk-design-system";
import { touchSource as touch } from "@/engine/input/sources/TouchSource";
import { usePreferences } from "@/engine/input/preferences";
import type { ButtonAction } from "@/engine/input/actions";
import css from "./TouchControls.module.css";

export function TouchControls({
  menu,
  chat,
  held,
}: {
  menu: () => void;
  chat: () => void;
  held?: string;
}) {
  const p = usePreferences();
  useEffect(() => () => touch.interrupt(), []);
  const stick = useRef<HTMLDivElement>(null),
    cancel = useRef<HTMLDivElement>(null);
  const [charging, setCharging] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  function clear(id: number) {
    const role = touch.role(id);
    if (role === "chargeThrow") {
      setCharging(false);
      setCancelling(false);
    }
    if (role === "move" && stick.current) stick.current.hidden = true;
  }
  function overCancel(x: number, y: number) {
    const rect = cancel.current?.getBoundingClientRect();
    return (
      !!rect &&
      x >= rect.left &&
      x <= rect.right &&
      y >= rect.top &&
      y <= rect.bottom
    );
  }
  const actions: [ButtonAction, string][] = [
    ["interact", held ? "Use / drop" : "Use"],
    ["jump", "Jump"],
    ["aim", "Aim"],
    ["chargeThrow", held === "gun" ? "Fire" : "Throw"],
    ...(held === "gun"
      ? ([
          ["reload", "Reload"],
          ["secondary", "Mode"],
        ] as [ButtonAction, string][])
      : ([
          ["sprint", "Run"],
          ["crouch", "Duck"],
        ] as [ButtonAction, string][])),
  ];
  return (
    <div
      className={css.overlay}
      data-left={p.leftHand}
      style={{ "--size": p.size, opacity: p.opacity } as CSSProperties}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") return;
        const el = (e.target as HTMLElement).closest("button");
        if (el && !el.dataset.action) return;
        const role =
          (el?.dataset.action as ButtonAction | undefined) ??
          (e.clientX < window.innerWidth / 2 !== p.leftHand ? "move" : "look");
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        touch.begin(e.pointerId, role, e.clientX, e.clientY, e.timeStamp);
        if (touch.role(e.pointerId) !== role) return;
        if (role === "chargeThrow") setCharging(true);
        if (role === "move" && stick.current) {
          stick.current.hidden = false;
          stick.current.style.left = e.clientX + "px";
          stick.current.style.top = e.clientY + "px";
          stick.current.style.setProperty("--dx", "0px");
          stick.current.style.setProperty("--dy", "0px");
        }
      }}
      onPointerMove={(e) => {
        const s = touch.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
        if (s && stick.current) {
          stick.current.style.setProperty("--dx", s.dx * 40 * p.size + "px");
          stick.current.style.setProperty("--dy", s.dy * 40 * p.size + "px");
        }
        if (touch.role(e.pointerId) === "chargeThrow")
          setCancelling(overCancel(e.clientX, e.clientY));
      }}
      onPointerUp={(e) => {
        const abort =
          touch.role(e.pointerId) === "chargeThrow" &&
          overCancel(e.clientX, e.clientY);
        clear(e.pointerId);
        if (abort) {
          touch.cancel(e.pointerId);
          if (stick.current) stick.current.hidden = true;
        } else touch.end(e.pointerId, e.timeStamp);
      }}
      onLostPointerCapture={(e) => {
        if (touch.role(e.pointerId)) {
          touch.cancel(e.pointerId);
          setCharging(false);
          if (stick.current) stick.current.hidden = true;
        }
      }}
      onPointerCancel={(e) => {
        touch.cancel(e.pointerId);
        setCharging(false);
        if (stick.current) stick.current.hidden = true;
      }}
    >
      <div className={css.top}>
        <Button onClick={menu}>Menu</Button>
        <Button onClick={chat}>Chat</Button>
      </div>
      <div ref={stick} className={css.stick} hidden />
      {charging && (
        <div ref={cancel} className={css.cancel} data-active={cancelling}>
          {cancelling ? "Lift to cancel" : "Slide here to cancel"}
        </div>
      )}
      <div className={css.actions}>
        {actions.map(([action, label]) => (
          <Button
            key={action}
            data-action={action}
            variant={action === "chargeThrow" ? "primary" : undefined}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}
