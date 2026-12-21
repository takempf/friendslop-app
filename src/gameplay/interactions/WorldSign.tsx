import { useEffect, useRef, useState } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { gameFont } from "@/utils/gameFont";

/** Canvas lettering stays local/offline and deliberately crisp at low resolution. */
export function WorldSign({
  lines,
  width = 3,
  height = 2,
  accent = "#efbf59",
  lettering = false,
}: {
  lines: string[];
  width?: number;
  height?: number;
  accent?: string;
  lettering?: boolean;
}) {
  const [texture] = useState(() => {
    const canvas = document.createElement("canvas");
    canvas.width = width > 2 ? 1024 : 512;
    canvas.height = Math.max(64, Math.round((canvas.width * height) / width));
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
  const textureRef = useRef(texture);
  useEffect(() => {
    const t = textureRef.current;
    const ctx = (t.image as HTMLCanvasElement).getContext("2d");
    if (!ctx) return;
    const { width: w, height: h } = ctx.canvas;
    ctx.clearRect(0, 0, w, h);
    if (!lettering) {
      ctx.fillStyle = "#102230";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, 0.018 * w, h);
    }
    const row = (h * 0.8) / Math.max(1, lines.length);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => {
      ctx.fillStyle = i === 0 ? accent : "#faf5e6";
      const weight = i === 0 ? 800 : 600;
      // Give all three rack labels the same type size as "Machine Pistol".
      const size = Math.min(
        row * (i === 0 ? 0.7 : 0.58),
        (w * 1.34) / Math.max(14, line.length),
      );
      ctx.font = gameFont(size, weight);
      // Fit long labels at their natural proportions, including player names.
      const measured = ctx.measureText(line).width;
      if (measured > w * 0.8)
        ctx.font = gameFont((size * w * 0.8) / measured, weight);
      ctx.fillText(
        line,
        w * (lettering ? 0.5 : 0.51),
        h * 0.1 + row * (i + 0.5),
      );
    });
    t.needsUpdate = true;
  }, [lines, accent, lettering]);
  useEffect(() => () => textureRef.current.dispose(), []);
  return (
    <group>
      {!lettering && (
        <mesh position={[0, 0, -0.08]}>
          <boxGeometry args={[width + 0.06, height + 0.06, 0.14]} />
          <meshStandardMaterial
            color="#364859"
            roughness={0.36}
            metalness={0.5}
          />
        </mesh>
      )}
      <mesh>
        <planeGeometry args={[width, height]} />
        <meshBasicMaterial
          map={texture}
          transparent={lettering}
          depthWrite={!lettering}
          toneMapped={!lettering}
        />
      </mesh>
    </group>
  );
}
