import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gameFont } from "@/utils/gameFont";
import { drawDiamond, led } from "@/gameplay/interactions/ledDisplay";
import { createMarquee, ROW_HEIGHT } from "./marquee";

const ATLAS_W = 2048;
const ATLAS_H = 1024;
const FETCH_INTERVAL_MS = 60_000;

interface GameScore {
  away: string;
  awayScore: string;
  home: string;
  homeScore: string;
  status: string;
  isoDate: string;
  stateType: string;
}

type Segment = { text: string; color: string } | "divider";

interface EspnCompetitor {
  homeAway?: "home" | "away";
  score?: string;
  team?: {
    abbreviation?: string;
    shortDisplayName?: string;
    displayName?: string;
  };
}

interface EspnCompetition {
  competitors?: EspnCompetitor[];
  status?: {
    type?: {
      state?: string;
      shortDetail?: string;
    };
  };
}

interface EspnEvent {
  date?: string;
  competitions?: EspnCompetition[];
}

interface EspnScoreboardResponse {
  events?: EspnEvent[];
}

function todayDateParam(): string {
  // eslint-disable-next-line no-restricted-syntax -- The schedule uses the local calendar date.
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

async function fetchNCAAScores(): Promise<GameScore[]> {
  const res = await fetch(
    `https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/scoreboard?dates=${todayDateParam()}`,
  );
  if (!res.ok) {
    throw new Error(`ESPN API ${res.status}`);
  }
  const data: unknown = await res.json();
  if (!data || typeof data !== "object") return [];

  const scoreboard = data as EspnScoreboardResponse;
  const events = scoreboard.events ?? [];

  return events.map((event): GameScore => {
    const comp = event.competitions?.[0];
    const competitors = comp?.competitors ?? [];
    const away = competitors.find((c) => c.homeAway === "away");
    const home = competitors.find((c) => c.homeAway === "home");
    return {
      away: away?.team?.abbreviation ?? away?.team?.shortDisplayName ?? "???",
      awayScore: away?.score ?? "0",
      home: home?.team?.abbreviation ?? home?.team?.shortDisplayName ?? "???",
      homeScore: home?.score ?? "0",
      status: comp?.status?.type?.shortDetail ?? "",
      isoDate: event.date ?? "",
      stateType: comp?.status?.type?.state ?? "",
    };
  });
}

function localStatus(game: GameScore): string {
  if (game.stateType === "pre" && game.isoDate) {
    const d = new Date(game.isoDate);
    return d.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
  }
  return game.status;
}

function buildRawSegments(scores: GameScore[]): Segment[] {
  if (scores.length === 0) {
    return [
      {
        text: "   NCAA MEN'S BASKETBALL  ·  NO GAMES SCHEDULED   ",
        color: "#ffffff",
      },
    ];
  }
  const out: Segment[] = [];
  for (const g of scores) {
    out.push({ text: g.away, color: led.white });
    out.push({ text: `  ${g.awayScore}`, color: led.gold });
    out.push({ text: " – ", color: "#888899" });
    out.push({ text: `${g.homeScore}  `, color: led.gold });
    out.push({ text: g.home, color: led.white });
    out.push({ text: `   ${localStatus(g)}`, color: led.orange });
    out.push("divider");
  }
  return out;
}

// Lay out the whole feed as a single line, continuing across atlas rows.
// Redraw only when the feed changes. Scrolling just advances one uniform.
function renderAtlas(canvas: HTMLCanvasElement, segments: Segment[]) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return 1;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, ATLAS_W, ATLAS_H);
  ctx.font = gameFont(25, 800);
  ctx.textBaseline = "middle";
  let x = 0;
  for (const segment of segments) {
    const end =
      x +
      (segment === "divider"
        ? 4 * ROW_HEIGHT
        : ctx.measureText(segment.text).width);
    if (end > (ATLAS_H / ROW_HEIGHT) * ATLAS_W) break;
    for (let row = Math.floor(x / ATLAS_W); row * ATLAS_W < end; row++) {
      const left = x - row * ATLAS_W;
      const middle = (row + 0.5) * ROW_HEIGHT;
      if (segment === "divider") {
        // Draw the diamond even on systems without the symbol in their font.
        drawDiamond(ctx, left + (end - x) / 2, middle, 10);
      } else {
        ctx.fillStyle = segment.color;
        ctx.fillText(segment.text, left, middle + 1);
      }
    }
    x = end;
  }
  return Math.max(x, 1);
}

const INITIAL_RAW_SEGMENTS = [
  {
    text: "   NCAA MEN'S BASKETBALL  ·  LOADING SCORES…   ",
    color: "#ffffff",
  },
];

function createTickerResources() {
  const canvas = document.createElement("canvas");
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const totalWidth = renderAtlas(canvas, INITIAL_RAW_SEGMENTS);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, texture, ...createMarquee(texture, totalWidth) };
}

export function ScoreTicker({ live = true }: { live?: boolean }) {
  const [resources] = useState(createTickerResources);
  const resourcesRef = useRef(resources);

  useEffect(() => {
    const { texture, material, geometry } = resourcesRef.current;
    return () => {
      texture.dispose();
      material.dispose();
      geometry.dispose();
    };
  }, []);

  // Fetch scores on mount and every minute
  useEffect(() => {
    if (!live) return;
    let cancelled = false;

    const load = async (): Promise<void> => {
      try {
        const scores = await fetchNCAAScores();
        if (cancelled) return;

        const { canvas, updateFeed } = resourcesRef.current;
        updateFeed(renderAtlas(canvas, buildRawSegments(scores)));
      } catch {
        // Keep last known data if ESPN rate limited or offline
      }
    };

    void load();
    const intervalId = setInterval(() => {
      void load();
    }, FETCH_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [live]);

  useFrame((_, delta) => resourcesRef.current.advance(delta));

  return <mesh geometry={resources.geometry} material={resources.material} />;
}
