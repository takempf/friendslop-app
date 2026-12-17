/** The session stays mounted. Only an explicit Play may resume local control. */
export function listenForInterruptions(
  canvas: HTMLCanvasElement,
  interrupt: () => void,
  graphics: (lost: boolean) => void,
) {
  const lost = (event: Event) => {
    event.preventDefault();
    interrupt();
    graphics(true);
  };
  const restored = () => graphics(false);
  const visibility = () => {
    if (document.hidden) interrupt();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("blur", interrupt);
  window.addEventListener("orientationchange", interrupt);
  window.addEventListener("gamepaddisconnected", interrupt);
  return () => {
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.removeEventListener("webglcontextrestored", restored);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("blur", interrupt);
    window.removeEventListener("orientationchange", interrupt);
    window.removeEventListener("gamepaddisconnected", interrupt);
  };
}
