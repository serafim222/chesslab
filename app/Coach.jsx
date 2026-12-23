import React, { useState, useEffect, useRef } from "react";
import { coach, legalPV, show } from "./core.js";
import { Chess } from "chess.js";
import { Engine } from "./engine.js";
export function Coach({ fen, ev, lang }) {
  const currentFen = useRef(fen);
  currentFen.current = fen;
  const ru = lang === "ru",
    tr = (a, b) => (ru ? a : b);
  const [topic, T] = useState("best"),
    [q, Q] = useState(""),
    [model, M] = useState("qwen2.5:3b"),
    [use, O] = useState(false),
    [busy, B] = useState(false),
    [status, S] = useState(""),
    [history, H] = useState([]);
  useEffect(() => {
    S("");
    H([]);
  }, [fen]);
  const answer = coach(fen, ev, topic),
    valid = answer.line.length > 0;
  async function ask() {
    const snapshot = fen,
      question = q.trim();
    if (!question) return;
    const txt = question.toLowerCase();
    const guess = /line|variation|вариант|продолж/.test(txt)
      ? "line"
      : /score|оцен|выиг|win/.test(txt)
        ? "score"
        : /why|почему|угроз|threat/.test(txt)
          ? "why"
          : "best";
    T(guess);
    S("");
    B(true);
    const c = new Chess(fen),
      an = coach(fen, ev, guess);
    const fact = {};
    if (an.line.length) {
      fact.best =
        tr("Рекомендация движка: ", "Engine recommendation: ") +
        an.line[0].san +
        ".";
      fact.score =
        tr("Оценка за белых: ", "White evaluation: ") +
        an.score +
        " (d" +
        an.depth +
        ").";
      fact.line =
        tr("Проверенный вариант: ", "Verified line: ") +
        an.line.map((x) => x.san).join(" → ") +
        ".";
      fact.why = an.mate
        ? tr("Первый ход ставит мат.", "The first move is checkmate.")
        : an.capture
          ? tr(
              "Первый ход берет фигуру соперника.",
              "The first move captures an opposing piece.",
            )
          : an.check
            ? tr("Ход дает шах.", "The move gives check.")
            : an.king
              ? tr("Король рокирует.", "The king castles.")
              : tr(
                  "Мотив хода не доказан отдельно: проверь конкретный вариант.",
                  "A specific strategic motive was not independently demonstrated: examine the continuation.",
                );
    }
    const words = question.replace(/[?,;!?]/g, " ").split(/\s+/);
    let alt = null;
    for (const w of words) {
      if (
        !/^(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNqrbn])?[+#]?|[a-h][1-8][a-h][1-8][qrbn]?|O-O(?:-O)?)$/.test(
          w,
        )
      )
        continue;
      try {
        const m = c.move(w);
        alt = { san: m.san, fen: c.fen() };
        break;
      } catch {
        alt = { illegal: true, word: w };
        break;
      }
    }
    let local = null;
    try {
      if (alt?.illegal) {
        fact.alternative =
          tr(
            "Из этой позиции ход нелегален: ",
            "This move is illegal in the selected position: ",
          ) +
          alt.word +
          ".";
      } else if (alt) {
        local = new Engine();
        const altEv = await local.evaluate(
          alt.fen,
          Math.max(6, Math.min(14, ev?.depth || 8)),
        );
        fact.alternative =
          alt.san +
          ": " +
          tr(
            "оценка за белых после хода ",
            "White evaluation after the move ",
          ) +
          show(altEv) +
          " (d" +
          altEv.depth +
          "). " +
          legalPV(alt.fen, altEv.pv)
            .slice(0, 4)
            .map((x) => x.san)
            .join(" → ");
      }
      let ids = alt
        ? ["alternative", "best", "score"]
        : guess === "line"
          ? ["line", "score"]
          : guess === "why"
            ? ["best", "why", "line"]
            : guess === "score"
              ? ["score", "line"]
              : ["best", "line"];
      let source = tr("Тренер по правилам", "Rules coach");
      if (use && Object.keys(fact).length) {
        try {
          const r = await fetch("http://127.0.0.1:11434/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: AbortSignal.timeout(20000),
            body: JSON.stringify({
              model,
              stream: false,
              format: "json",
              messages: [
                {
                  role: "system",
                  content:
                    'You are a grounded chess coach. Choose and order up to four supplied fact IDs to answer the current question and earlier follow-ups. Never write moves, prose or new facts. Return JSON {"facts":["id",...]}. Use an alternative fact if asked about that move.',
                },
                {
                  role: "user",
                  content: JSON.stringify({
                    language: lang,
                    fen,
                    depth: ev?.depth,
                    facts: fact,
                    history: history.slice(-4),
                    question,
                  }),
                },
              ],
            }),
          });
          if (!r.ok) throw Error("HTTP " + r.status);
          const chosen = JSON.parse((await r.json()).message.content).facts;
          if (
            !Array.isArray(chosen) ||
            !chosen.length ||
            chosen.some((x) => !Object.hasOwn(fact, x)) ||
            (alt && !chosen.includes("alternative"))
          )
            throw Error("Ungrounded answer");
          ids = [...new Set(chosen)].slice(0, 4);
          source = "Ollama + Stockfish";
        } catch {
          source = tr(
            "Ollama недоступна или ответ не прошел проверку; использован тренер по правилам.",
            "Ollama unavailable or output failed validation; using the rules coach.",
          );
        }
      }
      const response =
        ids
          .filter((k) => Object.hasOwn(fact, k))
          .map((k) => fact[k])
          .join(" ") ||
        (c.isCheckmate()
          ? tr("Мат.", "Checkmate.")
          : tr(
              "Для ответа дождись оценки движка.",
              "Wait for the engine evaluation.",
            ));
      if (currentFen.current === snapshot)
        H((prev) =>
          [...prev, { question, answer: response, source }].slice(-8),
        );
      Q("");
    } catch (e) {
      S(String(e));
    } finally {
      local?.close();
      B(false);
    }
  }
  return (
    <section>
      <small>COACH · STOCKFISH</small>
      <h3>{tr("Спроси о выбранной позиции", "Ask about this position")}</h3>
      <div className="chips">
        {[
          ["best", "Лучший ход", "Best move"],
          ["line", "Вариант", "Line"],
          ["why", "Почему?", "Why?"],
          ["score", "Оценка", "Evaluation"],
        ].map(([k, a, b]) => (
          <button
            className={topic === k ? "active" : ""}
            key={k}
            onClick={() => T(k)}
          >
            {tr(a, b)}
          </button>
        ))}
      </div>
      <p data-testid="coach-answer">
        {!valid
          ? answer.kind === "checkmate"
            ? tr(
                "Мат. Легальных ходов нет.",
                "Checkmate. There are no legal moves.",
              )
            : answer.kind === "draw"
              ? tr("Ничья.", "Draw.")
              : tr(
                  "Дождись анализа выбранной позиции.",
                  "Wait for the selected position to be analyzed.",
                )
          : topic === "score"
            ? tr("Оценка за белых: ", "White perspective: ") +
              answer.score +
              " · d" +
              answer.depth
            : topic === "line"
              ? answer.line.map((m) => m.san).join(" → ")
              : topic === "why"
                ? tr("Движок предпочитает ", "The engine prefers ") +
                  answer.line[0].san +
                  ". " +
                  (answer.mate
                    ? tr("Это мат.", "This is checkmate.")
                    : answer.capture
                      ? tr(
                          "Ход берет фигуру соперника.",
                          "It captures an opposing piece.",
                        )
                      : answer.check
                        ? tr("Ход дает шах.", "It gives check.")
                        : answer.king
                          ? tr("Ход рокирует короля.", "It castles the king.")
                          : tr(
                              "Сравни продолжение; точнее мотив без дополнительного расчета не установлен.",
                              "Compare the continuation; a more specific motive has not been established.",
                            ))
                : tr("Рекомендация: ", "Recommendation: ") +
                  answer.line[0].san +
                  " · d" +
                  answer.depth}
      </p>
      <input
        aria-label={tr("Вопрос", "Question")}
        value={q}
        onChange={(e) => Q(e.target.value)}
        placeholder={tr(
          "Например: почему этот ход?",
          "For example: why this move?",
        )}
      />
      <button disabled={busy || !q.trim()} onClick={ask}>
        {tr("Спросить", "Ask")}
      </button>
      <details>
        <summary>Ollama · {tr("необязательно", "optional")}</summary>
        <p>
          {tr(
            "Только на этом устройстве. Модель строит ответ из проверенных фактов: получает позицию, вопрос и до четырех предыдущих реплик. Произвольные ходы и утверждения не выводятся.",
            "Only on this device. The model assembles an explanation from verified facts. The position, question and up to four previous exchanges are sent to localhost; invented moves or claims are never displayed.",
          )}
        </p>
        <label>
          <input
            type="checkbox"
            checked={use}
            onChange={(e) => O(e.target.checked)}
          />{" "}
          Ollama
        </label>
        <input
          value={model}
          onChange={(e) => M(e.target.value)}
          aria-label="Ollama model"
        />
      </details>
      {history.map((h, i) => (
        <div className="exchange" key={i}>
          <b>{h.question}</b>
          <p>{h.answer}</p>
          <small>{h.source}</small>
        </div>
      ))}
      <p role="status">{status}</p>
    </section>
  );
}
