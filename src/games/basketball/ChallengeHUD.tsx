import { useContext, useSyncExternalStore } from "react";
import { ChallengeContext, type ThreePointChallenge } from "./challenge";
import css from "./ChallengeHUD.module.css";

function Readout({
  game,
  charge,
}: {
  game: ThreePointChallenge;
  charge: string;
}) {
  useSyncExternalStore(game.subscribe, game.snapshot);
  const { phase, seconds, points, current, index, spots, attempts } = game;
  if (phase === "idle") return null;
  const result = phase === "result";
  const moving = !game.onSpot && phase !== "settling";
  const next = current?.values[current.attempts];
  return (
    <aside className={css.hud} aria-label="3-Point Challenge">
      <div className={css.summary}>
        <b>{result ? "Final" : "3PT"}</b>
        <strong>{points} / 40 pts</strong>
        <span>{attempts} / 27 shots</span>
        {!result && (
          <strong role="timer" data-low={seconds <= 10 && phase === "shooting"}>
            {phase === "countdown"
              ? `In ${seconds}`
              : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}
          </strong>
        )}
      </div>
      {result ? (
        <ol className={css.results}>
          {spots.map((spot, i) => (
            <li key={i}>
              <span>
                {i + 1} · {spot.name}
              </span>
              <span>
                {spot.makes}/{spot.attempts} made
              </span>
              <b>{spot.points} pts</b>
            </li>
          ))}
        </ol>
      ) : phase === "settling" ? (
        <div>Last shots in flight</div>
      ) : (
        <>
          <div className={css.station}>
            {moving && (
              <span id="challenge-direction" aria-hidden="true">
                ↑
              </span>
            )}
            <b>
              {moving && "Go to "}
              {index + 1} · {current.name}
            </b>
            {phase === "shooting" && <span>{current.makes} made</span>}
          </div>
          {phase === "countdown" && (
            <div className={css.next}>
              Aim at the rim · Hold {charge} to half power
            </div>
          )}
          {phase === "shooting" && (
            <div className={css.next}>
              {game.waitingForBall ? (
                "Waiting for a competition ball"
              ) : (
                <>
                  Ball {current.attempts + 1} of {current.values.length} ·{" "}
                  <b data-bonus={next > 1}>
                    {next === 3
                      ? "Deep shot · 3 pts"
                      : next === 2
                        ? "Money ball · 2 pts"
                        : "1 pt"}
                  </b>
                </>
              )}
            </div>
          )}
        </>
      )}
    </aside>
  );
}

export function ChallengeHUD({ charge }: { charge: string }) {
  const game = useContext(ChallengeContext);
  return game ? <Readout game={game} charge={charge} /> : null;
}
