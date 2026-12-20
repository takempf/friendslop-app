// Match the bundled variable face used by the interface. Canvas fonts
// cannot resolve the design system's CSS custom properties.
export function gameFont(size: number, weight = 700) {
  return `${weight} ${size}px "Geist Variable", sans-serif`;
}
