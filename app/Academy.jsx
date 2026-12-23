import React, { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import {
  START,
  U,
  uci,
  schedule,
  termination,
  score,
  legalPV,
} from "./core.js";
import { Engine } from "./engine.js";
import { Board } from "./Board.jsx";
import { useEval } from "./hooks.jsx";
const NOW = () => Date.now(),
  rl = (ru, a, b) => (ru ? a : b);
export function Tactics({ lang, items, own, log, record, mode }) {
  const ru = lang === "ru",
    tr = (a, b) => rl(ru, a, b),
    wood = mode === "wood",
    only = mode === "mistakes";
  const attempts = log.filter((x) => x.type === "attempt"),
    cycle = log.find((x) => x.id === "wood-cycle");
  const [min, Min] = useState(500),
    [max, Max] = useState(1500),
    [theme, T] = useState(""),
    [p, P] = useState(null),
    [fen, F] = useState(""),
    [step, N] = useState(0),
    [failed, Fail] = useState(false),
    [done, D] = useState(false),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [n, Num] = useState(10),
    [start, Start] = useState(0),
    [csv, CSV] = useState(""),
    [onlyWeak, Weak] = useState(false);
  const flags = useRef({ wrong: [], hints: 0 }),
    gen = useRef(0);
  useEffect(
    () => () => {
      gen.current++;
    },
    [],
  );
  const custom = log
    .filter((x) => x.type === "customPuzzle")
    .map((x) => x.puzzle);
  const pool = only ? own : [...items, ...custom];
  const lastAttempt = new Map(
    [...attempts].sort((a, b) => a.time - b.time).map((a) => [a.puzzle, a]),
  );
  const available = pool.filter(
    (x) =>
      (!onlyWeak || lastAttempt.get(x.id)?.ok === false) &&
      (only || (x.rating >= min && x.rating <= max)) &&
      (!theme || x.themes.includes(theme)),
  );
  const choices =
    wood && cycle
      ? cycle.ids.map((id) => pool.find((x) => x.id === id)).filter(Boolean)
      : available;
  function begin(q) {
    if (!q) return;
    gen.current++;
    flags.current = { wrong: [], hints: 0 };
    P(q);
    F(q.fen);
    N(0);
    Fail(false);
    D(false);
    B(false);
    M("");
    Start(NOW());
  }
  useEffect(() => {
    if (!p && choices.length)
      begin(wood ? choices[(cycle?.index || 0) % choices.length] : choices[0]);
  }, [items.length, own.length, cycle?.id]);
  async function complete(ok, newFen, detail = "") {
    F(newFen);
    D(true);
    const at = NOW();
    await record({
      id: crypto.randomUUID(),
      type: "attempt",
      puzzle: p.id,
      mode,
      ok,
      time: at,
      duration: Math.round((at - start) / 1000),
      themes: p.themes,
      hints: flags.current.hints,
      wrongMoves: [...flags.current.wrong],
      round: wood ? cycle?.round : null,
    });
    if (wood && cycle) {
      const idx = cycle.index + 1;
      await record({
        ...cycle,
        index: idx % cycle.ids.length,
        round: cycle.round + (idx === cycle.ids.length ? 1 : 0),
      });
    }
    M(
      detail ||
        (ok
          ? tr("Решено без подсказок.", "Solved unassisted.")
          : tr("Записано для повторения.", "Recorded for review.")),
    );
  }
  async function play(u) {
    if (done || busy || !p) return;
    const local = ++gen.current,
      c = new Chess(fen);
    U(c, u);
    if (c.isCheckmate()) {
      await complete(!failed, c.fen());
      return;
    }
    if (u !== p.moves[step]) {
      B(true);
      const e = new Engine();
      try {
        const base = await e.evaluate(fen, 12),
          after = await e.evaluate(c.fen(), 12);
        if (gen.current !== local) return;
        const mul = new Chess(fen).turn() === "w" ? 1 : -1;
        const good =
          base.best === u ||
          (base.mate !== undefined
            ? after.mate !== undefined &&
              score(after) * mul > 0 &&
              Math.abs(after.mate) <= Math.abs(base.mate)
            : after.mate === undefined &&
              (score(base) - score(after)) * mul <= 25 &&
              score(after) * mul >= -25);
        if (good) {
          await complete(
            !failed,
            c.fen(),
            tr(
              "Движок подтвердил альтернативу на глубине 12; это не доказательство уникальности.",
              "Alternative verified at depth 12; uniqueness is not implied.",
            ),
          );
          return;
        }
        flags.current.wrong.push(u);
        Fail(true);
        M(
          tr(
            "Движок не подтвердил равную альтернативу. Попробуй еще.",
            "Engine did not confirm an equivalent alternative. Try again.",
          ),
        );
      } catch (err) {
        if (gen.current === local)
          M(
            tr("Альтернатива не проверена: ", "Alternative not verified: ") +
              err,
          );
      } finally {
        e.close();
        if (gen.current === local) B(false);
      }
      return;
    }
    let k = step + 1;
    if (k < p.moves.length) U(c, p.moves[k++]);
    if (k >= p.moves.length) {
      await complete(!failed, c.fen());
      return;
    }
    N(k);
    F(c.fen());
    M(tr("Верно. Теперь следующий ход.", "Correct. Find the continuation."));
  }
  function next() {
    if (!choices.length) {
      M(tr("Нет задач по фильтру.", "No puzzles match."));
      return;
    }
    if (wood) {
      if (!cycle) {
        M(tr("Создай набор цикла.", "Create a cycle first."));
        return;
      }
      begin(choices[cycle.index % choices.length]);
      return;
    }
    const seen = new Set(attempts.filter((x) => x.ok).map((x) => x.puzzle));
    begin(
      choices.find((x) => x.id !== p?.id && !seen.has(x.id)) ||
        choices[
          (choices.findIndex((x) => x.id === p?.id) + 1) % choices.length
        ],
    );
  }
  async function newCycle() {
    if (!available.length) return;
    const q = available.slice(0, Math.max(1, Math.min(n, 100)));
    await record({
      id: "wood-cycle",
      type: "cycle",
      ids: q.map((x) => x.id),
      round: 1,
      index: 0,
    });
    begin(q[0]);
  }
  async function loadCSV(file) {
    if (!file) return;
    if (file.size > 10e6) {
      CSV(tr("Максимум 10 МБ", "10 MB maximum"));
      return;
    }
    let ok = 0,
      bad = 0;
    for (const line of (await file.text()).split(/\r?\n/)) {
      const [id, f, m, r, , , , t] = line.split(",");
      if (!line || id === "PuzzleId") continue;
      try {
        const c = new Chess(f),
          moves = m.split(" ");
        U(c, moves.shift());
        if (!moves.length || !Number.isFinite(+r)) throw Error();
        const puzzle = {
          id: "csv:" + id,
          fen: c.fen(),
          moves,
          rating: +r,
          themes: (t || "").split(" "),
        };
        moves.forEach((x) => U(c, x));
        await record({ id: puzzle.id, type: "customPuzzle", puzzle });
        ok++;
        if (ok >= 2000) break;
      } catch {
        bad++;
      }
    }
    CSV(ok + " ✓ / " + bad + " ✕");
  }
  if (only && !pool.length)
    return (
      <section>
        <h3>
          {tr(
            "Пока нет проверенных собственных ошибок",
            "No verified personal mistakes yet",
          )}
        </h3>
        <p>
          {tr(
            "Импортируй завершенные партии, укажи свой цвет и дождись анализа. После разбора библиотека перепроверяется на глубине 12: до шести крупнейших потерь на партию. Уход от худшего варианта не означает, что лучший ход единственный.",
            "Import finished games, identify your color and let analysis finish. After analysis, up to six of your largest losses per game are checked again at depth 12. A verified improvement need not be unique.",
          )}
        </p>
      </section>
    );
  return (
    <>
      <section>
        <small>{only ? "PERSONAL LAB" : wood ? "WOODPECKER" : "TACTICS"}</small>
        <h2>
          {tr(
            only
              ? "Ошибки из своих партий"
              : wood
                ? "Дятел: повторение набора"
                : "Тактика",
            only ? "Your own mistakes" : wood ? "Woodpecker cycles" : "Tactics",
          )}
        </h2>
        <p>
          {pool.length} {tr("позиций", "positions")} ·{" "}
          {tr(
            "Ходы проверяются, в том числе альтернативный мат.",
            "Moves are checked, including alternative checkmates.",
          )}
        </p>
        {!only && (
          <div className="controls">
            <label>
              Min
              <input
                type="number"
                value={min}
                onChange={(e) => Min(+e.target.value)}
              />
            </label>
            <label>
              Max
              <input
                type="number"
                value={max}
                onChange={(e) => Max(+e.target.value)}
              />
            </label>
            <label>
              {tr("Тема", "Theme")}
              <select
                aria-label={tr("Тема", "Theme")}
                value={theme}
                onChange={(e) => T(e.target.value)}
              >
                <option value="">{tr("Все", "All")}</option>
                {[...new Set(pool.flatMap((x) => x.themes))].sort().map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {!wood && !only && (
          <label>
            <input
              type="checkbox"
              checked={onlyWeak}
              onChange={(e) => Weak(e.target.checked)}
            />
            {tr(
              "Только задачи с последней неудачной попыткой",
              "Only puzzles last attempted unsuccessfully",
            )}
          </label>
        )}
        {wood && (
          <>
            <label>
              {tr("Задач в наборе", "Set size")}
              <input
                type="number"
                min="1"
                max="100"
                value={n}
                onChange={(e) => Num(+e.target.value)}
              />
            </label>
            <button onClick={newCycle}>
              {tr("Создать новый цикл", "Create new cycle")}
            </button>
            {cycle && (
              <p>
                {tr("Круг", "Round")} {cycle.round} · {cycle.index}/
                {cycle.ids.length}
              </p>
            )}
          </>
        )}
        <button disabled={!choices.length || busy} onClick={next}>
          {tr("Следующая позиция", "Next position")}
        </button>
      </section>
      {p && fen && (!wood || cycle) && (
        <article className="workspace">
          <Board
            fen={fen}
            lang={lang}
            color={new Chess(p.fen).turn()}
            disabled={done || busy}
            onMove={play}
          />
          <section>
            <h3>
              {new Chess(p.fen).turn() === "w"
                ? tr("Ход белых", "White to move")
                : tr("Ход черных", "Black to move")}
            </h3>
            <p>
              {p.title || p.id}
              {p.rating ? " · " + p.rating : ""}
            </p>
            {p.url && (
              <a href={p.url} target="_blank" rel="noreferrer">
                Lichess ↗
              </a>
            )}
            <p role="status">
              {busy
                ? tr("Проверка альтернативы…", "Checking alternative…")
                : msg}
            </p>
            <button
              disabled={done || busy}
              onClick={() => {
                flags.current.hints++;
                Fail(true);
                M(
                  tr("Посмотри на поле ", "Look at ") +
                    p.moves[step].slice(0, 2),
                );
              }}
            >
              {tr("Подсказка", "Hint")}
            </button>
            <button
              disabled={done || busy}
              onClick={() =>
                complete(
                  false,
                  fen,
                  legalPV(fen, p.moves.slice(step))
                    .map((x) => x.san)
                    .join(" → "),
                )
              }
            >
              {tr("Показать решение", "Reveal solution")}
            </button>
          </section>
        </article>
      )}
      {!only && !wood && (
        <details>
          <summary>
            {tr("Свой набор Lichess CSV", "Import a Lichess CSV puzzle set")}
          </summary>
          <p>CC0 · ≤10 MB · ≤2000</p>
          <input
            type="file"
            accept=".csv"
            onChange={(e) => loadCSV(e.target.files?.[0])}
          />
          {csv}
        </details>
      )}
    </>
  );
}
export const lines = [
  [
    "London",
    "Лондонская система",
    "w",
    "d2d4 d7d5 g1f3 g8f6 c1f4 e7e6 e2e3",
    "Выведи слона до e3 и укрепи центр.",
    "Develop the bishop before e3; support the centre.",
  ],
  [
    "Caro–Kann",
    "Каро – Канн",
    "b",
    "e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5",
    "Оспаривай центр, развивая слона вне пешечной цепи.",
    "Challenge the centre; develop the bishop outside the pawn chain.",
  ],
  [
    "Italian",
    "Итальянская партия",
    "w",
    "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3",
    "Готовь рокировку и поддерживай центр.",
    "Prepare castling and reinforce the centre.",
  ],
  [
    "Open Game",
    "Открытая игра",
    "b",
    "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 e1g1 g8f6",
    "Развивай легкие фигуры с контролем центра.",
    "Develop the minor pieces towards the centre.",
  ],
  [
    "Queen’s Gambit",
    "Ферзевый гамбит",
    "b",
    "d2d4 d7d5 c2c4 e7e6 b1c3 g8f6",
    "Защити d5 и развивай коня.",
    "Defend d5 and develop the knight.",
  ],
].map(([id, ru, color, m, idea, en]) => ({
  id,
  ru,
  color,
  moves: m.split(" "),
  idea,
  en,
}));
export function Openings({ lang, log, record }) {
  const tr = (a, b) => rl(lang === "ru", a, b),
    all = [
      ...lines,
      ...log.filter((x) => x.type === "line").map((x) => x.line),
    ];
  const [id, I] = useState(all[0].id),
    [step, S] = useState(0),
    [msg, M] = useState(""),
    [pgn, P] = useState(""),
    [color, C] = useState("w");
  const l = all.find((x) => x.id === id) || all[0],
    c = new Chess();
  l.moves.slice(0, step).forEach((u) => U(c, u));
  const cards = log.filter((x) => x.type === "srs"),
    due = cards.filter((x) => x.due <= NOW()),
    done = step >= l.moves.length;
  function choose(o, k) {
    I(o.id);
    S(k ?? (o.color === "b" ? 1 : 0));
    M("");
  }
  async function mark(ok) {
    const k = "srs:" + id + ":" + step,
      card = cards.find((x) => x.id === k);
    await record({ id: k, type: "srs", line: id, step, ...schedule(card, ok) });
    await record({
      id: crypto.randomUUID(),
      type: "repertoireAttempt",
      line: id,
      step,
      ok,
      time: NOW(),
    });
  }
  async function play(u) {
    if (done) return;
    if (u !== l.moves[step]) {
      await mark(false);
      M(
        tr(
          "Вне учебного репертуара; это не означает шахматную ошибку.",
          "Outside this repertoire, not necessarily a chess error.",
        ),
      );
      return;
    }
    await mark(true);
    S(Math.min(step + 2, l.moves.length));
    M(tr("Верно.", "Correct."));
  }
  async function add() {
    try {
      const b = new Chess();
      b.loadPgn(pgn);
      const m = b.history({ verbose: true });
      if (m.length < (color === "b" ? 2 : 1) || m[0].before !== START)
        throw Error("PGN");
      const k = crypto.randomUUID().slice(0, 8),
        line = {
          id: "Custom " + k,
          ru: "Свой вариант " + k,
          en: "Custom repertoire.",
          idea: "Свой репертуар.",
          color,
          moves: m.map(uci),
        };
      await record({ id: "line:" + k, type: "line", line });
      choose(line);
      P("");
    } catch {
      M(
        tr(
          "Нужен корректный PGN из начальной позиции.",
          "Use a legal PGN from the starting position.",
        ),
      );
    }
  }
  return (
    <>
      <section>
        <h2>{tr("Дебютный репертуар", "Opening repertoire")}</h2>
        <select
          aria-label="Repertoire"
          value={id}
          onChange={(e) => choose(all.find((x) => x.id === e.target.value))}
        >
          {all.map((x) => (
            <option key={x.id} value={x.id}>
              {tr(x.ru, x.id)}
            </option>
          ))}
        </select>
        <button onClick={() => choose(l)}>{tr("Сначала", "Restart")}</button>
        <button
          disabled={!due.length}
          onClick={() => {
            const card = due[0],
              line = all.find((x) => x.id === card.line);
            if (line) choose(line, card.step);
          }}
        >
          {tr("К повторению", "Due for review")} · {due.length}
        </button>
      </section>
      <article className="workspace">
        <Board
          lang={lang}
          fen={c.fen()}
          color={l.color}
          onMove={play}
          disabled={done}
        />
        <section>
          <h3>{tr(l.ru, l.id)}</h3>
          <p>{tr(l.idea, l.en)}</p>
          <p>
            {step}/{l.moves.length} ·{" "}
            {done ? tr("Вариант завершен", "Line complete") : ""}
          </p>
          <button
            disabled={done}
            onClick={() => {
              mark(false);
              M(legalPV(c.fen(), [l.moves[step]])[0]?.san);
            }}
          >
            {tr("Подсказка", "Hint")}
          </button>
          <p role="status">{msg}</p>
        </section>
      </article>
      <details>
        <summary>
          {tr("Добавить свой вариант из PGN", "Add your own PGN line")}
        </summary>
        <textarea value={pgn} onChange={(e) => P(e.target.value)} />
        <select value={color} onChange={(e) => C(e.target.value)}>
          <option value="w">{tr("Белые", "White")}</option>
          <option value="b">{tr("Черные", "Black")}</option>
        </select>
        <button onClick={add}>{tr("Сохранить", "Save")}</button>
      </details>
    </>
  );
}
export const endings = [
  ["KQ", "Мат ферзем", "Queen mate", "7k/8/5K2/4Q3/8/8/8/8 w - - 0 1", "mate"],
  ["KR", "Мат ладьей", "Rook mate", "7k/8/5K2/8/8/8/8/R7 w - - 0 1", "mate"],
  [
    "KP",
    "Проведение пешки",
    "Promote a pawn",
    "7k/4P3/4K3/8/8/8/8/8 w - - 0 1",
    "promote",
  ],
  [
    "opp",
    "Занять прямую оппозицию",
    "Take direct opposition",
    "8/4k3/8/8/4K3/4P3/8/8 w - - 0 1",
    "opposition",
  ],
  [
    "rook-pawn",
    "Остановить проходную в ладейном эндшпиле",
    "Stop the passer in a rook ending",
    "7r/6k1/8/8/2p5/8/8/2R3K1 w - - 0 1",
    "capturePawn",
  ],
  [
    "KQR",
    "Реализация материального перевеса",
    "Convert a material advantage",
    "6k1/5ppp/8/8/8/5P2/5PPP/3QR1K1 w - - 0 1",
    "mate",
  ],
];
export function Play({ lang, lesson, record, saveGame }) {
  const tr = (a, b) => rl(lang === "ru", a, b),
    [i, I] = useState(0),
    e = endings[i];
  const [fen, F] = useState(lesson ? e[3] : START),
    [trail, H] = useState([fen]),
    [human, C] = useState("w"),
    [skill, K] = useState(6),
    [running, R] = useState(lesson),
    [claimed, Claim] = useState(false),
    [won, W] = useState(false),
    [resigned, Resign] = useState(false),
    [hist, Hist] = useState([]),
    [text, T] = useState(""),
    [msg, M] = useState("");
  const c = new Chess(fen),
    status = termination(c, trail, claimed);
  if (resigned) status.end = "resigned";
  const computer = running && !status.end && !won && c.turn() !== human;
  const { ev, err } = useEval(
    fen,
    computer,
    Math.round(4 + skill * 0.4),
    skill,
  );
  function reset(f) {
    const b = new Chess(f);
    F(b.fen());
    H([b.fen()]);
    Hist([]);
    Claim(false);
    Resign(false);
    W(false);
    R(lesson);
    M("");
  }
  function play(u) {
    try {
      const b = new Chess(fen),
        m = U(b, u),
        n = b.fen();
      F(n);
      H([...trail, n]);
      Hist([...hist, u]);
      if (
        lesson &&
        m.color === human &&
        (e[4] === "mate"
          ? b.isCheckmate()
          : e[4] === "opposition"
            ? b.get("e5")?.type === "k" &&
              b.get("e7")?.type === "k" &&
              b.turn() === "b"
            : e[4] === "capturePawn"
              ? m.captured === "p"
              : !!m.promotion)
      ) {
        W(true);
        R(false);
        record({
          id: crypto.randomUUID(),
          type: "ending",
          lesson: e[0],
          time: NOW(),
          ok: true,
        });
      }
    } catch {
      M(tr("Нелегальный ход", "Illegal move"));
    }
  }
  useEffect(() => {
    if (computer && ev?.best) play(ev.best);
  }, [ev, computer]);
  const terms = {
    resigned: tr("Сдача", "Resignation"),
    mate: tr("Мат", "Checkmate"),
    stalemate: tr("Пат", "Stalemate"),
    material: tr("Недостаточно материала", "Insufficient material"),
    fivefold: tr("Пятикратное повторение", "Fivefold repetition"),
    75: tr("75 ходов", "75 moves"),
    claim: tr("Ничья заявлена", "Draw claimed"),
  };
  return (
    <>
      <section>
        <h2>
          {lesson
            ? tr("Эндшпили и реализация", "Endgames & conversion")
            : tr("Игра со Stockfish", "Play Stockfish")}
        </h2>
        {lesson ? (
          <select
            aria-label="Lesson"
            value={i}
            onChange={(x) => {
              const n = +x.target.value;
              I(n);
              reset(endings[n][3]);
              C("w");
            }}
          >
            {endings.map((x, j) => (
              <option value={j} key={x[0]}>
                {tr(x[1], x[2])}
              </option>
            ))}
          </select>
        ) : (
          <>
            <label>
              {tr("Цвет", "Color")}
              <select
                value={human}
                onChange={(e) => {
                  C(e.target.value);
                  R(false);
                }}
              >
                <option value="w">{tr("Белые", "White")}</option>
                <option value="b">{tr("Черные", "Black")}</option>
              </select>
            </label>
            <label>
              {tr("Уровень движка", "Engine skill")}{" "}
              <input
                type="range"
                min="0"
                max="20"
                value={skill}
                onChange={(e) => K(+e.target.value)}
              />{" "}
              {skill}
            </label>
            <button onClick={() => R(!running)}>
              {running ? tr("Пауза", "Pause") : tr("Начать", "Start")}
            </button>
          </>
        )}
        <button onClick={() => reset(lesson ? e[3] : START)}>
          {tr("Сначала", "Restart")}
        </button>
      </section>
      <article className="workspace">
        <Board
          lang={lang}
          color={human}
          fen={fen}
          disabled={!!status.end || won || !running || computer}
          onMove={play}
        />
        <section>
          <h3>
            {won
              ? tr("Цель достигнута!", "Goal reached!")
              : status.end
                ? terms[status.end]
                : computer
                  ? tr("Stockfish думает…", "Stockfish is thinking…")
                  : tr("Твой ход", "Your move")}
          </h3>
          {lesson && (
            <p>
              {e[4] === "mate"
                ? tr(
                    "Поставь мат; пат не считается.",
                    "Deliver checkmate; stalemate does not count.",
                  )
                : e[4] === "opposition"
                  ? tr(
                      "Поставь короля на e5 против короля e7, передав ход черным. Это упражнение на оппозицию, не доказательство выигрыша.",
                      "Put your king on e5 facing the king on e7 with Black to move. This trains opposition, not a proof of a forced win.",
                    )
                  : e[4] === "capturePawn"
                    ? tr(
                        "Ладьей забери опасную проходную пешку.",
                        "Capture the dangerous passed pawn with your rook.",
                      )
                    : tr("Доведи пешку до превращения.", "Promote your pawn.")}
            </p>
          )}
          <p role="status">{err || msg}</p>
          {status.canClaim && !status.end && (
            <button onClick={() => Claim(true)}>
              {tr("Заявить ничью", "Claim draw")}
            </button>
          )}
          {!lesson && (
            <>
              {running && !status.end && (
                <button
                  onClick={() => {
                    Resign(true);
                    R(false);
                  }}
                >
                  {tr("Сдаться", "Resign")}
                </button>
              )}
              {hist.length > 0 && status.end && (
                <button
                  onClick={async () => {
                    try {
                      const b = new Chess(trail[0]);
                      hist.forEach((x) => U(b, x));
                      const result = resigned
                        ? human === "w"
                          ? "0-1"
                          : "1-0"
                        : c.isCheckmate()
                          ? c.turn() === "w"
                            ? "0-1"
                            : "1-0"
                          : "1/2-1/2";
                      b.setHeader("Result", result);
                      b.setHeader(
                        "White",
                        human === "w" ? "Player" : "Stockfish",
                      );
                      b.setHeader(
                        "Black",
                        human === "b" ? "Player" : "Stockfish",
                      );
                      b.setHeader(
                        "Date",
                        new Date()
                          .toISOString()
                          .slice(0, 10)
                          .replaceAll("-", "."),
                      );
                      b.setHeader("Event", "ChessLab local");
                      await saveGame(b.pgn());
                    } catch (error) {
                      M(String(error));
                    }
                  }}
                >
                  {tr("Сохранить и разобрать", "Save and review")}
                </button>
              )}
              <label>
                FEN
                <textarea value={text} onChange={(e) => T(e.target.value)} />
              </label>
              <button
                onClick={() => {
                  try {
                    reset(text.trim());
                  } catch {
                    M(tr("Неверный FEN", "Invalid FEN"));
                  }
                }}
              >
                {tr("Загрузить позицию", "Load position")}
              </button>
            </>
          )}
        </section>
      </article>
    </>
  );
}
