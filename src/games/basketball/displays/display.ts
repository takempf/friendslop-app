import { CanvasTexture, PlaneGeometry, SRGBColorSpace } from "three";
import { GOAL_BAY } from "@/constants/basketball";
import { getPlayerColor, getPlayerEmoji } from "@/utils/colors";
import { gameFont } from "@/utils/gameFont";
import { led, ledMaterial } from "@/gameplay/interactions/ledDisplay";

const bezel = 0.075;
export const frameWidth = GOAL_BAY.width - 0.04;
export const frameHeight = GOAL_BAY.head - GOAL_BAY.sill - 0.04;
const width = frameWidth - 2 * bezel;
const height = frameHeight - 2 * bezel;
const columns = Math.round(width / 0.038);
const rows = Math.round(height / 0.038);
const scale = 4; // canvas pixels per lens

interface Player {
  id: number;
  name: string;
  colorIndex: number;
  emojiIndex: number;
}

export function standings(
  local: Player,
  peers: Player[],
  scores: ReadonlyMap<number, number>,
) {
  const players = new Map([[local.id, local]]);
  for (const peer of peers) {
    if (!players.has(peer.id)) players.set(peer.id, peer);
  }
  return Array.from(players.values(), (player) => ({
    ...player,
    points: scores.get(player.id) ?? 0,
  })).sort((a, b) => b.points - a.points || a.id - b.id);
}

function drawScoreboard(
  canvas: HTMLCanvasElement,
  players: ReturnType<typeof standings>,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  // Work in LED coordinates, so rules land exactly on a row of lenses.
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, columns, rows);
  ctx.textBaseline = "middle";
  const mid = columns / 2;
  const pad = 9;
  const text = (
    label: string,
    color: string,
    size: number,
    x: number,
    y: number,
    align: CanvasTextAlign,
    limit: number,
  ) => {
    ctx.font = gameFont(size);
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(label, x, y + size * 0.04, limit);
  };
  const rule = (y: number) => {
    ctx.fillStyle = "#364c64";
    ctx.fillRect(pad, Math.round(y), columns - 2 * pad, 1);
  };

  const solo = players.length === 1;
  const scoreWidth = 42;
  const rowHeight = (rows - 2 * pad) / players.length;
  const nameSize = solo ? 18 : Math.min(15, rowHeight * 0.64);
  const icon = nameSize * 1.13;
  const nameLimit = columns - 2 * pad - icon - 4 - (solo ? 0 : scoreWidth + 5);
  players.forEach((player, index) => {
    const y = solo ? rows * 0.15 : pad + (index + 0.5) * rowHeight;
    ctx.font = gameFont(nameSize);
    // Allow modest compression, then abbreviate before the letters merge.
    const chars = Array.from(player.name);
    let name = player.name;
    while (chars.length > 1 && ctx.measureText(name).width > 1.2 * nameLimit) {
      chars.pop();
      name = chars.join("") + "…";
    }
    const nameWidth = Math.min(nameLimit, ctx.measureText(name).width);
    const x = solo ? mid - (icon + 4 + nameWidth) / 2 : pad;
    ctx.font = `${icon}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = led.gold;
    ctx.fillText(
      getPlayerEmoji(player.emojiIndex),
      x + icon / 2,
      y + icon * 0.1,
    );
    text(
      name,
      getPlayerColor(player.colorIndex),
      nameSize,
      x + icon + 4,
      y,
      "left",
      nameLimit,
    );

    const score = String(player.points).padStart(2, "0");
    if (solo) {
      // Leave the lower part of the center bay clear behind the backboard.
      text(score, led.gold, 82, mid, rows * 0.5, "center", columns - 2 * pad);
    } else {
      text(
        score,
        led.gold,
        Math.min(28, rowHeight * 0.8),
        columns - pad,
        y,
        "right",
        scoreWidth,
      );
      if (index + 1 < players.length && rowHeight > 16) rule(y + rowHeight / 2);
    }
  });
}

export function createScoreboard() {
  const canvas = document.createElement("canvas");
  canvas.width = columns * scale;
  canvas.height = rows * scale;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const geometry = new PlaneGeometry(width, height);
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * columns, uv.getY(i) * rows);
  }
  const material = ledMaterial(
    "Court player scoreboard",
    texture,
    /* glsl */ `
    vec3 readDisplay(vec2 sampleAt, float pixel) {
      vec2 uv = sampleAt / vec2(${columns}.0, ${rows}.0);
      float mip = log2(max(.65, pixel) * ${scale}.0);
      return textureLod(uAtlas, uv, mip).rgb;
    }
  `,
  );
  return {
    geometry,
    material,
    update(players: ReturnType<typeof standings>) {
      drawScoreboard(canvas, players);
      texture.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
