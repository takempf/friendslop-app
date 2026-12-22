import { LinearMipmapLinearFilter, type Vector2 } from "three";
import { HTMLMesh } from "three/examples/jsm/interactive/HTMLMesh.js";
import css from "./ControlScreen.module.css";

export type ControlContent =
  | StandardControls
  | {
      title: string;
      mount: (root: HTMLElement, reset: () => void) => (dt: number) => void;
    };

interface StandardControls {
  title: string;
  action: string;
  confirmation: string;
  drawIcon: (ctx: CanvasRenderingContext2D) => void;
  footer: string | ((element: HTMLElement) => () => void);
  extraAction?: {
    label: () => string;
    run: () => void;
  };
}

function drawAction(canvas: HTMLCanvasElement, done: boolean) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas.remove();
  ctx.clearRect(0, 0, 88, 88);
  ctx.lineWidth = 8;
  ctx.strokeStyle = "#101113";
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.beginPath();
  if (done) {
    ctx.moveTo(10, 45);
    ctx.lineTo(35, 69);
    ctx.lineTo(79, 19);
  } else {
    ctx.arc(45, 44, 33, Math.PI * 0.85, -Math.PI * 0.9, true);
    ctx.moveTo(9, 10);
    ctx.lineTo(11, 37);
    ctx.lineTo(37, 34);
  }
  ctx.stroke();
}

function mountControls(
  root: HTMLElement,
  content: StandardControls,
  reset: () => void,
) {
  root.classList.add(css.display);
  root.innerHTML = `
    <header><canvas width="110" height="68"></canvas><span></span></header>
    <div class="${css.target}">
      <button type="button" tabindex="-1"><canvas width="88" height="88"></canvas><span></span></button>
    </div>
    <footer></footer>`;
  const button = root.querySelector("button")!;
  const label = button.querySelector("span")!;
  const icon = button.querySelector("canvas")!;
  label.textContent = content.action;
  const extra = content.extraAction;
  let second: HTMLButtonElement | undefined;
  if (extra) {
    const actions = document.createElement("div");
    actions.className = css.actions;
    const resetTarget = button.parentElement!;
    resetTarget.replaceWith(actions);
    const target = document.createElement("div");
    target.className = css.target;
    second = target.appendChild(document.createElement("button"));
    second.type = "button";
    second.tabIndex = -1;
    second.textContent = extra.label();
    second.onclick = extra.run;
    actions.append(target, resetTarget);
  }
  root.querySelector("header span")!.textContent = content.title;
  const emblem = root.querySelector("header canvas") as HTMLCanvasElement;
  const ctx = emblem.getContext("2d");
  if (ctx) content.drawIcon(ctx);
  else emblem.remove();
  const footer = root.querySelector("footer")!;
  let updateFooter: (() => void) | undefined;
  if (typeof content.footer === "string") footer.textContent = content.footer;
  else updateFooter = content.footer(footer);
  drawAction(icon, false);
  let remaining = 0;
  button.onclick = () => {
    reset();
    remaining = 1.2;
    drawAction(icon, true);
    label.textContent = content.confirmation;
  };
  return (dt: number) => {
    if (remaining > 0 && (remaining -= dt) <= 0) {
      drawAction(icon, false);
      label.textContent = content.action;
    }
    updateFooter?.();
    if (extra && second) {
      const text = extra.label();
      if (second.textContent !== text) second.textContent = text;
    }
  };
}

export function createControlDisplay(
  content: ControlContent,
  reset: () => void,
) {
  const root = document.createElement("section");
  root.className = css.viewport;
  root.setAttribute("aria-hidden", "true");
  const refresh =
    "mount" in content
      ? content.mount(root, reset)
      : mountControls(root, content, reset);
  document.body.appendChild(root);

  // The DOM stays offscreen. Only state changes repaint this texture. The
  // cursor is a separate texture so mouse motion never uploads the whole UI.
  const html = new HTMLMesh(root);
  const map = html.material.map!;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 4;
  document.fonts?.ready.then(() => {
    if (root.isConnected) root.dataset.fonts = "ready";
  });
  const bounds = root.getBoundingClientRect();
  const targets = Array.from(root.querySelectorAll("button"), (element) => ({
    element,
    rect: element.getBoundingClientRect(),
  }));
  function buttonAt(pointer: Vector2) {
    const x = bounds.left + pointer.x * bounds.width;
    const y = bounds.top + pointer.y * bounds.height;
    for (const { element, rect } of targets)
      if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom)
        return element;
    return null;
  }

  let wasOver: HTMLButtonElement | null = null;
  function update(dt: number, pointer: Vector2 | null) {
    refresh(dt);
    const over = pointer && buttonAt(pointer);
    if (wasOver !== over) {
      wasOver?.parentElement!.removeAttribute("data-hover");
      over?.parentElement!.setAttribute("data-hover", "");
      wasOver = over;
    }
  }
  return {
    map,
    buttonAt,
    update,
    dispose() {
      for (const { element } of targets) element.onclick = null;
      html.dispose();
      root.remove();
    },
  };
}
