import { LinearMipmapLinearFilter, type Vector2 } from "three";
import { HTMLMesh } from "three/examples/jsm/interactive/HTMLMesh.js";
import css from "./ControlScreen.module.css";

export interface ControlContent {
  title: string;
  action: string;
  confirmation: string;
  drawIcon: (ctx: CanvasRenderingContext2D) => void;
  footer: string | ((element: HTMLElement) => () => void);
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

export function createControlDisplay(
  content: ControlContent,
  reset: () => void,
) {
  const root = document.createElement("section");
  root.className = css.display;
  root.setAttribute("aria-hidden", "true");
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
  const rect = button.getBoundingClientRect();
  function buttonAt(pointer: Vector2) {
    const x = bounds.left + pointer.x * bounds.width;
    const y = bounds.top + pointer.y * bounds.height;
    return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom
      ? button
      : null;
  }

  let remaining = 0;
  button.onclick = () => {
    reset();
    remaining = 1.2;
    drawAction(icon, true);
    label.textContent = content.confirmation;
  };
  let wasOver = false;
  function update(dt: number, pointer: Vector2 | null) {
    if (remaining > 0 && (remaining -= dt) <= 0) {
      drawAction(icon, false);
      label.textContent = content.action;
    }
    updateFooter?.();
    const over = !!pointer && !!buttonAt(pointer);
    if (wasOver !== over) {
      button.parentElement!.toggleAttribute("data-hover", over);
      wasOver = over;
    }
  }
  return {
    map,
    buttonAt,
    update,
    dispose() {
      button.onclick = null;
      html.dispose();
      root.remove();
    },
  };
}
