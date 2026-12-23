import React, { useEffect, useMemo, useState } from "react";
import { Chess } from "chess.js";
import {
  START,
  U,
  frames,
  legalPV,
  score,
  show,
  termination,
  describe,
  mistakeReason,
} from "./core.js";
import { Board } from "./Board.jsx";
import { useEval } from "./hooks.jsx";
import { Coach } from "./Coach.jsx";
import { lines } from "./Academy.jsx";
export const names = {
  opening: ["Дебют", "Opening"],
  middle: ["Миттельшпиль", "Middlegame"],
  end: ["Эндшпиль", "Endgame"],
  blunder: ["Грубая ошибка", "Blunder"],
  mistake: ["Ошибка", "Mistake"],
  inaccuracy: ["Неточность", "Inaccuracy"],
  sound: ["Без существенной потери", "No significant loss"],
};
export function Graph({
  values,
  at,
  onSelect,
  label = "Evaluation",
  asRating = false,
}) {
  if (!values.length) return null;
  const hi = asRating ? Math.max(...values) + 10 : 600,
    lo = asRating ? Math.min(...values) - 10 : -600,
    x = (i) => 5 + (590 * i) / Math.max(1, values.length - 1),
    y = (v) => 94 - (88 * (Math.max(lo, Math.min(hi, v)) - lo)) / (hi - lo);
  return (
    <div className="graph">
      <svg
        viewBox="0 0 600 100"
        role="img"
        aria-label={label}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onSelect?.(
            Math.round(
              Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) *
                (values.length - 1),
            ),
          );
        }}
      >
        <path className="midline" d={"M0 " + y((hi + lo) / 2) + " H600"} />
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2.7"
          points={values.map((v, i) => x(i) + "," + y(v)).join(" ")}
        />
        {at >= 0 && at < values.length && (
          <circle cx={x(at)} cy={y(values[at])} r="4" fill="currentColor" />
        )}
      </svg>
      <small>
        {label} ·{" "}
        {asRating ? Math.min(...values) + "–" + Math.max(...values) : "−6 … +6"}
      </small>
    </div>
  );
}
export function Review({
  lang,
  games,
  reviews,
  selected,
  choose,
  queue,
  openData,
  depth,
  setDepth,
  pause,
  setPause,
  request,
}) {
  const ru = lang === "ru",
    tr = (a, b) => (ru ? a : b),
    tx = (k) => names[k]?.[ru ? 0 : 1] || k;
  const game = games.find((x) => x.id === selected.id),
    data = useMemo(() => (game ? frames(game.pgn) : null), [game?.pgn]),
    [ply, S] = useState(selected.ply || 0),
    [branch, F] = useState([]),
    [customRoot, Root] = useState(null),
    [input, I] = useState(""),
    [msg, M] = useState(""),
    [flip, B] = useState(false),
    [claimed, C] = useState(false);
  const current = Math.max(0, Math.min(ply, (data?.fens.length || 1) - 1));
  const fen = branch.at(-1) || customRoot || data?.fens[current] || START;
  const rec = reviews[game?.id],
    rows = rec?.rows || [],
    r = rows[current];
  const savedEval =
    customRoot || branch.length ? null : r?.before || rows[current - 1]?.after;
  const live = useEval(fen, !savedEval, depth);
  const ev = savedEval || live.ev;
  const pv = legalPV(fen, ev?.pv);
  const c = new Chess(fen),
    trail = [
      ...(customRoot
        ? [customRoot]
        : data?.fens.slice(0, current + 1) || [START]),
      ...branch,
    ];
  const state = termination(c, trail, claimed);
  const keyFen = (f) => f.split(" ").slice(0, 4).join(" ");
  const opening = useMemo(() => {
    if (!data || !openData.size) return null;
    for (let i = Math.min(50, data.fens.length - 1); i > 0; i--) {
      const o = openData.get(keyFen(data.fens[i]));
      if (o) return o;
    }
    return null;
  }, [data, openData]);
  const departure = useMemo(() => {
    if (!data || !game.color) return null;
    const candidates = lines
      .filter((x) => x.color === game.color)
      .map((l) => {
        let k = 0;
        while (
          k < l.moves.length &&
          k < data.moves.length &&
          l.moves[k] ===
            data.moves[k].from +
              data.moves[k].to +
              (data.moves[k].promotion || "")
        )
          k++;
        return { l, k };
      })
      .sort((a, b) => b.k - a.k);
    const a = candidates[0];
    return a?.k > 0 && a.k < a.l.moves.length && a.k < data.moves.length
      ? a
      : null;
  }, [data, game?.color]);
  function goto(n) {
    Root(null);
    S(n);
    F([]);
    C(false);
  }
  useEffect(() => {
    goto(selected.ply || 0);
    M("");
  }, [selected.id, selected.ply, request]);
  const gameRow = r?.label && r;
  return (
    <>
      <section>
        <small>STOCKFISH 17.1 · WASM</small>
        <h2>{tr("Разбор партии", "Game review")}</h2>
        <label>
          {tr("Партия", "Game")}
          <select
            value={selected.id || ""}
            onChange={(e) => choose({ id: e.target.value, ply: 0 })}
          >
            <option value="">{tr("Свободный анализ", "Analysis board")}</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tr("Глубина", "Depth")}
          <select
            aria-label="Depth"
            value={depth}
            onChange={(e) => setDepth(+e.target.value)}
          >
            {[6, 8, 10, 12, 15].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <button onClick={() => setPause(!pause)}>
          {pause
            ? tr("Продолжить очередь", "Resume queue")
            : tr("Приостановить очередь", "Pause queue")}
        </button>
        <p className="muted">
          {queue} {rec && " · " + rows.length + "/" + game.plies}
        </p>
        {opening && (
          <p>
            {opening.eco} · {opening.name}
          </p>
        )}
        {departure && (
          <p>
            {tr("Отступление от учебной линии", "Departure from a study line")}:{" "}
            {departure.l[ru ? "ru" : "id"]}, {tr("полуход", "ply")}{" "}
            {departure.k + 1}.{" "}
            {tr(
              "Это не оценка качества хода.",
              "This is not a classification of move quality.",
            )}
          </p>
        )}
        {rows.length > 0 && (
          <Graph
            label={tr(
              "Оценка за белых по полуходам",
              "White evaluation by ply",
            )}
            values={[score(rows[0].before), ...rows.map((r) => score(r.after))]}
            at={branch.length ? -1 : current}
            onSelect={goto}
          />
        )}
      </section>
      <article className="workspace">
        <div>
          <Board
            lang={lang}
            fen={fen}
            color={flip ? "b" : "w"}
            disabled={!!state.end}
            onMove={(u) => {
              const b = new Chess(fen);
              U(b, u);
              F([...branch, b.fen()]);
              C(false);
            }}
          />
          <div className="controls">
            <button aria-label="Flip" onClick={() => B(!flip)}>
              ↻
            </button>
            {data && (
              <>
                <button aria-label="First ply" onClick={() => goto(0)}>
                  ⏮
                </button>
                <button
                  aria-label="Previous ply"
                  onClick={() => goto(Math.max(0, current - 1))}
                >
                  ◀
                </button>
                <span>
                  {current}/{data.moves.length}
                </span>
                <button
                  aria-label="Next ply"
                  onClick={() => goto(Math.min(data.moves.length, current + 1))}
                >
                  ▶
                </button>
                <button
                  aria-label="Last ply"
                  onClick={() => goto(data.moves.length)}
                >
                  ⏭
                </button>
              </>
            )}
            {branch.length > 0 && (
              <button
                onClick={() => {
                  F(branch.slice(0, -1));
                  C(false);
                }}
              >
                {tr("Назад из варианта", "Undo variation")}
              </button>
            )}
          </div>
        </div>
        <section>
          <small>{tr("ОЦЕНКА ЗА БЕЛЫХ", "WHITE PERSPECTIVE")}</small>
          <div className="metric">{show(ev)}</div>
          <p>
            {ev
              ? "Stockfish · d" + ev.depth
              : live.err || tr("Анализ позиции…", "Analyzing position…")}
          </p>
          {state.end && (
            <p>
              {state.end === "mate"
                ? tr("Мат", "Checkmate")
                : tr("Ничья", "Draw")}{" "}
              · {state.end}
            </p>
          )}
          {state.canClaim && !state.end && (
            <button onClick={() => C(true)}>
              {tr("Заявить ничью", "Claim draw")}
            </button>
          )}
          {gameRow && !customRoot && !branch.length && (
            <p>
              {gameRow.ply}. {gameRow.san} · <b>{tx(gameRow.label)}</b>
              <br />
              {tr("Оценка после хода", "Evaluation after move")}{" "}
              {show(gameRow.after)}. {tr("Потеря", "Loss")}{" "}
              {gameRow.before.mate !== undefined ||
              gameRow.after.mate !== undefined
                ? tr("матовая оценка (не cp)", "mate evaluation (not cp)")
                : gameRow.loss + " cp"}
              .<br />
              {describe[mistakeReason(gameRow)][ru ? 0 : 1]}
            </p>
          )}
          <h3>{tr("Вариант движка", "Engine line")}</h3>
          <div className="chips">
            {pv.slice(0, 8).map((m, i) => (
              <button
                key={i}
                onClick={() =>
                  F([...branch, ...pv.slice(0, i + 1).map((l) => l.fen)])
                }
              >
                {m.san}
              </button>
            ))}
          </div>
          <details>
            <summary>FEN</summary>
            <code>{fen}</code>
            <textarea
              aria-label="FEN"
              value={input}
              onChange={(e) => I(e.target.value)}
            />
            <button
              onClick={() => {
                try {
                  const b = new Chess(input);
                  Root(b.fen());
                  F([]);
                  C(false);
                  M("");
                } catch {
                  M(tr("Неверный FEN", "Invalid FEN"));
                }
              }}
            >
              {tr("Открыть FEN", "Load FEN")}
            </button>
            {msg}
          </details>
        </section>
      </article>
      {rows.length > 0 && (
        <details>
          <summary>
            {tr("Все ходы и ошибки", "All moves and mistakes")} ({rows.length})
          </summary>
          <div className="moves">
            {rows.map((r, i) => (
              <button
                className={r.loss >= 100 ? "bad" : ""}
                key={i}
                onClick={() => goto(i)}
              >
                {i + 1}. {r.san} · {tx(r.label)}
              </button>
            ))}
          </div>
        </details>
      )}
      <Coach lang={lang} fen={fen} ev={ev} />
    </>
  );
}
