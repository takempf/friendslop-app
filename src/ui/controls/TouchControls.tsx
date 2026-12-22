import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Button } from "tk-design-system";
import {
  stickRadius,
  touchSource as touch,
} from "@/engine/input/sources/TouchSource";
import { usePreferences } from "@/engine/input/preferences";
import type { ButtonAction } from "@/engine/input/actions";
import type { useTiltLook } from "./useTiltLook";
import css from "./TouchControls.module.css";

export function TouchControls({
  menu,
  chat,
  held,
  tilt,
}: {
  menu: () => void;
  chat: () => void;
  held?: string;
  tilt: ReturnType<typeof useTiltLook>;
}) {
  const p = usePreferences();
  const stick = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLDivElement>(null);
  const [charging, setCharging] = useState(false);
  const [aiming, setAiming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const fade = useRef<number>(undefined);

  function showStick() {
    window.clearTimeout(fade.current);
    if (stick.current) delete stick.current.dataset.faded;
    if (touch.engaged) return;
    fade.current = window.setTimeout(() => {
      if (stick.current) stick.current.dataset.faded = "true";
    }, 10000);
  }
  useEffect(() => {
    showStick();
    return () => {
      window.clearTimeout(fade.current);
      touch.interrupt();
    };
  }, []);

  function resetStick() {
    const el = stick.current;
    if (!el) return;
    el.removeAttribute("style");
    delete el.dataset.moving;
    delete el.dataset.sprinting;
  }
  function interrupt(id: number) {
    if (!touch.role(id)) return;
    touch.cancel(id);
    setCharging(false);
    setAiming(false);
    setCancelling(false);
    resetStick();
    showStick();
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

  const gun = held === "gun";
  const actions: [ButtonAction, string][] = gun
    ? [
        ["secondary", "Mode"],
        ["reload", "Reload"],
      ]
    : [["crouch", "Duck"]];
  actions.push(
    ["jump", "Jump"],
    ["aim", "Aim"],
    ["interact", held ? "Use / drop" : "Use"],
    gun ? ["fire", "Fire"] : ["chargeThrow", "Throw"],
  );
  const tiltOn = tilt.status === "on";
  return (
    <div
      className={css.overlay}
      data-left={p.leftHand}
      style={
        {
          "--size": p.size,
          "--radius": stickRadius * p.size + "px",
          opacity: p.opacity,
        } as CSSProperties
      }
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") return;
        const el = (e.target as HTMLElement).closest("button");
        if (el && !el.dataset.action) return showStick();
        const role =
          (el?.dataset.action as ButtonAction | undefined) ??
          (e.clientX < window.innerWidth / 2 !== p.leftHand ? "move" : "look");
        e.preventDefault();
        const circle =
          role === "move" && stick.current?.getBoundingClientRect();
        const onStick =
          !!circle &&
          Math.hypot(
            e.clientX - circle.left - circle.width / 2,
            e.clientY - circle.top - circle.height / 2,
          ) <=
            circle.width / 2 + 8;
        touch.begin(
          e.pointerId,
          role,
          e.clientX,
          e.clientY,
          e.timeStamp,
          onStick,
        );
        showStick();
        if (touch.role(e.pointerId) !== role) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        if (role === "chargeThrow") setCharging(true);
        if (role === "aim") setAiming(true);
        if (role === "move" && stick.current) {
          stick.current.dataset.moving = "true";
          stick.current.style.left = e.clientX + "px";
          stick.current.style.top = e.clientY + "px";
        }
      }}
      onPointerMove={(e) => {
        const s = touch.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
        if (s && stick.current) {
          stick.current.style.setProperty("--dx", s.dx * 40 * p.size + "px");
          stick.current.style.setProperty("--dy", s.dy * 40 * p.size + "px");
          stick.current.dataset.sprinting = String(s.sprinting);
        }
        if (touch.role(e.pointerId) === "chargeThrow")
          setCancelling(overCancel(e.clientX, e.clientY));
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== "touch") return;
        const role = touch.role(e.pointerId);
        if (role === "chargeThrow") {
          if (overCancel(e.clientX, e.clientY)) return interrupt(e.pointerId);
          setCharging(false);
          setCancelling(false);
        }
        if (role === "move") resetStick();
        touch.end(e.pointerId, e.timeStamp, e.clientX, e.clientY);
        if (role === "aim") setAiming(touch.aiming);
        showStick();
      }}
      onLostPointerCapture={(e) => interrupt(e.pointerId)}
      onPointerCancel={(e) => interrupt(e.pointerId)}
    >
      <div className={css.top}>
        <Button onClick={menu}>Menu</Button>
        <Button onClick={chat}>Chat</Button>
      </div>
      <div className={css.tilt}>
        <Button
          aria-pressed={tiltOn}
          disabled={tilt.status === "asking"}
          onClick={tilt.toggle}
        >
          {tiltOn ? "Tilt on" : "Tilt"}
        </Button>
        {tiltOn && <Button onClick={tilt.center}>Center</Button>}
        {(tilt.status === "denied" || tilt.status === "unavailable") && (
          <span role="status">
            {tilt.status === "denied" ? "Motion blocked" : "No motion sensor"} ·
            Drag to look
          </span>
        )}
      </div>
      <div ref={stick} className={css.stick} aria-hidden="true">
        <span>Tap to jump</span>
      </div>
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
            aria-pressed={action === "aim" ? aiming : undefined}
            variant={
              action === "chargeThrow" || action === "fire"
                ? "primary"
                : undefined
            }
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}
