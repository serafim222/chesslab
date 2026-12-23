import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Chess } from "chess.js";
import { migrate, legacyRecords } from "./migration.js";
import {
  makeGame,
  pgns,
  summary,
  pickPlan,
  legalPV,
  loss,
  score,
} from "./core.js";
import { list, put, batch, removeGame, pref, setPref } from "./storage.js";
import { Engine, analyze, engineVersion } from "./engine.js";
import { sync } from "./importer.js";
import { Openings, Play, Tactics } from "./Academy.jsx";
import { Review, Graph, names } from "./Review.jsx";
import "./style.css";
const pages = [
  ["home", "◫", "Сегодня", "Today"],
  ["games", "▤", "Партии", "Games"],
  ["analysis", "⌁", "Анализ", "Review"],
  ["tactics", "♞", "Тактика", "Tactics"],
  ["mistakes", "◎", "Мои ошибки", "My mistakes"],
  ["wood", "↻", "Дятел", "Woodpecker"],
  ["openings", "♙", "Дебюты", "Openings"],
  ["endings", "♜", "Эндшпили", "Endgames"],
  ["play", "♚", "Играть", "Play"],
  ["stats", "▥", "Прогресс", "Progress"],
  ["settings", "⚙", "Настройки", "Settings"],
];
function useSetting(k, def) {
  const [x, s] = useState(() => pref(k, def));
  return [
    x,
    (v) => {
      setPref(k, v);
      s(v);
    },
  ];
}
function App() {
  const [lang, Lang] = useSetting("lang", localStorage.getItem("lang") || "ru"),
    [theme, Theme] = useSetting(
      "theme",
      localStorage.getItem("theme") || "auto",
    ),
    [depth, Depth] = useSetting("depth", 8),
    [paused, Pause] = useSetting("pause", false);
  const ru = lang === "ru",
    tr = (a, b) => (ru ? a : b);
  const [page, Page] = useState(
      () => pages.find((x) => x[0] === location.hash.slice(1))?.[0] || "home",
    ),
    [open, Menu] = useState(false),
    [games, G] = useState([]),
    [reviews, V] = useState({}),
    [log, L] = useState([]),
    [ready, Ready] = useState(false),
    [puzzles, Puz] = useState([]),
    [openData, OD] = useState(new Map()),
    [msg, M] = useState(""),
    [queue, QS] = useState(""),
    [err, Err] = useState(""),
    [tick, Tick] = useState(0),
    [selected, Sel] = useState({ id: "", ply: 0 }),
    [importing, Imp] = useState(false),
    [progress, SetProgress] = useState(0);
  const [profiles, Profiles] = useSetting("profiles", {}),
    [provider, Provider] = useSetting("provider", "Chess.com"),
    [enabled, Enabled] = useSetting("enabledProfiles", {}),
    [limit, Lim] = useSetting("limit", 20);
  const player = profiles[provider] || "",
    autoSync = !!enabled[provider],
    User = (v) => Profiles({ ...profiles, [provider]: v }),
    Auto = (v) => Enabled({ ...enabled, [provider]: v });
  const [pg, Pg] = useState(""),
    [filter, Fil] = useState({}),
    [days, Days] = useState(0),
    [source, Source] = useState(""),
    [speed, Speed] = useState("");
  const [rating, Rating] = useSetting("rating", 600);
  const ref = useRef({}),
    eng = useRef(null),
    syncing = useRef(false),
    [report, Report] = useState("");
  ref.current = { games, reviews, ready, paused, depth };
  function go(p) {
    Page(p);
    location.hash = p;
    Menu(false);
    M("");
    window.scrollTo(0, 0);
  }
  function showGame(id, ply = 0) {
    Sel({ id, ply });
    go("analysis");
  }
  useEffect(() => {
    const h = () => {
      Page(pages.find((x) => x[0] === location.hash.slice(1))?.[0] || "home");
      Menu(false);
    };
    window.addEventListener("hashchange", h);
    return () => window.removeEventListener("hashchange", h);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = lang;
  }, [theme, lang]);
  async function refresh() {
    const [g, v, l] = await Promise.all(
      ["games", "analysis", "training"].map(list),
    );
    G(
      g.sort(
        (a, b) =>
          (b.date || "").localeCompare(a.date || "") ||
          (b.added || 0) - (a.added || 0),
      ),
    );
    V(Object.fromEntries(v.map((x) => [x.id, x])));
    L(l);
    Ready(true);
  }
  useEffect(() => {
    migrate()
      .then(refresh)
      .catch((e) => M(String(e)));
    for (const [file, fn] of [
      ["puzzles", Puz],
      ["openings", (rows) => OD(new Map(rows.map((o) => [o.fen, o])))],
    ])
      fetch(import.meta.env.BASE_URL + "data/" + file + ".json")
        .then(async (r) => {
          if (!r.ok) throw Error("HTTP " + r.status);
          fn(await r.json());
        })
        .catch((e) => M(file + ": " + e));
  }, []);
  const notifyRec = (x) => {
    const val = { ...x, rows: [...x.rows] };
    V((old) => ({ ...old, [x.id]: val }));
    ref.current.reviews = { ...ref.current.reviews, [x.id]: val };
  };
  useEffect(() => {
    if (!ready || paused || !games.length) return;
    let cancelled = false;
    const engine = (eng.current = new Engine());
    async function loop() {
      const work = async () => {
        if (cancelled) return;
        for (const g of ref.current.games) {
          if (cancelled) return;
          if (g.result === "*") continue;
          const prior = ref.current.reviews[g.id];
          if (
            prior?.complete &&
            prior.version === engineVersion &&
            prior.depth === depth
          )
            continue;
          const versions = { ...(prior?.versions || {}) };
          if (prior?.complete)
            versions[prior.version + "@" + prior.depth] = {
              id: prior.id,
              version: prior.version,
              depth: prior.depth,
              complete: true,
              rows: prior.rows,
            };
          const cached = versions[engineVersion + "@" + depth];
          if (cached?.complete) {
            const reuse = { ...cached, versions };
            await put("analysis", reuse);
            notifyRec(reuse);
            continue;
          }
          QS(g.title);
          try {
            const result = await analyze(g, prior, engine, depth, async (x) => {
              if (cancelled) throw Error("Cancelled");
              x.versions = versions;
              await put("analysis", x);
              if (!cancelled) notifyRec(x);
            });
            if (!cancelled) notifyRec(result);
          } catch (e) {
            if (!cancelled) Err(String(e));
            break;
          }
        }
      };
      try {
        if (navigator.locks)
          await navigator.locks.request("chesslab2-analysis", async () => {
            if (!cancelled) {
              const current = await list("analysis");
              ref.current.reviews = Object.fromEntries(
                current.map((x) => [x.id, x]),
              );
              await work();
            }
          });
        else await work();
      } finally {
        if (!cancelled) QS("");
        engine.close();
      }
    }
    loop();
    return () => {
      cancelled = true;
      engine.close();
    };
  }, [ready, paused, depth, games.map((x) => x.id).join("|"), tick]);
  async function record(item) {
    await put("training", item);
    L((a) => [...a.filter((x) => x.id !== item.id), item]);
  }
  async function ingest(incoming) {
    const existing = await list("games"),
      map = new Map(existing.map((g) => [g.id, g])),
      external = new Map(
        existing.filter((g) => g.externalId).map((g) => [g.externalId, g]),
      );
    let added = 0;
    const changed = [];
    for (const g of incoming) {
      const old =
        map.get(g.id) || (g.externalId ? external.get(g.externalId) : null);
      if (old) {
        if (
          (!old.color && g.color) ||
          (old.source === "PGN" && g.source !== "PGN")
        ) {
          const merged = {
            ...old,
            source: g.source === "PGN" ? old.source : g.source,
            color: old.color || g.color,
            externalId: old.externalId || g.externalId,
          };
          changed.push(merged);
          map.set(old.id, merged);
        }
        continue;
      }
      map.set(g.id, g);
      if (g.externalId) external.set(g.externalId, g);
      changed.push(g);
      added++;
    }
    if (changed.length) await put("games", changed);
    await refresh();
    return added;
  }
  async function doSync(venue = provider, who = player) {
    if (syncing.current || !who.trim()) return;
    syncing.current = true;
    Imp(true);
    SetProgress(0);
    M("");
    try {
      const { games: found, skipped } = await sync(
        venue,
        who,
        limit,
        undefined,
        SetProgress,
      );
      const n = await ingest(found);
      M(
        venue +
          " · " +
          tr("новых", "new") +
          ": " +
          n +
          " / " +
          found.length +
          " · " +
          tr("пропущено", "skipped") +
          ": " +
          skipped,
      );
      setPref("lastSync", Date.now());
    } catch (e) {
      M(
        venue +
          ": " +
          String(e) +
          ". " +
          tr(
            "Данные сохранены. Можно импортировать оригинальный PGN ниже.",
            "Existing data is safe. You may import an original PGN below.",
          ),
      );
    } finally {
      syncing.current = false;
      Imp(false);
    }
  }
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    async function check() {
      if (document.visibilityState !== "visible") return;
      for (const venue of ["Chess.com", "Lichess"]) {
        if (cancelled || syncing.current) return;
        const who = (profiles[venue] || "").trim();
        if (!enabled[venue] || !who) continue;
        const key = "lastSyncTry:" + venue + ":" + who;
        if (Date.now() - pref(key, 0) <= 15 * 60e3) continue;
        setPref(key, Date.now());
        await doSync(venue, who);
      }
    }
    const delay = setTimeout(check, 900),
      timer = setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => {
      cancelled = true;
      clearTimeout(delay);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [ready, profiles, enabled, limit]);
  async function impText() {
    if (importing) return;
    Imp(true);
    try {
      const incoming = [],
        bad = [];
      for (const [i, p] of pgns(pg).entries()) {
        if (!p.trim()) continue;
        try {
          incoming.push(await makeGame(p, "PGN", player));
        } catch (e) {
          bad.push(i + 1);
        }
      }
      const n = await ingest(incoming);
      M(
        tr("Добавлено", "Added") +
          ": " +
          n +
          " / " +
          incoming.length +
          (bad.length
            ? " · " + tr("не прочитаны", "invalid") + ": " + bad.join(", ")
            : ""),
      );
      if (incoming.length) Pg("");
    } catch (e) {
      M(String(e));
    } finally {
      Imp(false);
    }
  }
  const verificationKey = games
    .map(
      (g) => g.id + ":" + g.color + ":" + (reviews[g.id]?.complete ? "1" : "0"),
    )
    .join("|");
  useEffect(() => {
    if (
      !ready ||
      paused ||
      !games.length ||
      games.some((g) => g.result !== "*" && !reviews[g.id]?.complete)
    )
      return;
    let stop = false;
    const e = new Engine();
    async function verify() {
      try {
        const prior = new Set(
          (await list("training"))
            .filter((x) => x.type === "verifiedPuzzle")
            .map((x) => x.id),
        );
        const grouped = games.map((g) => ({
          g,
          rs: (reviews[g.id]?.rows || [])
            .filter(
              (r) =>
                r.color === g.color &&
                r.loss >= 100 &&
                r.before.best &&
                r.played !== r.before.best &&
                !(
                  r.before.mate !== undefined &&
                  score(r.before) * (r.color === "w" ? 1 : -1) < 0
                ),
            )
            .sort((a, b) => b.loss - a.loss)
            .slice(0, 6),
        }));
        for (let n = 0; n < 6; n++)
          for (const { g, rs } of grouped) {
            if (stop) return;
            const r = rs[n];
            if (!r) continue;
            const id = "verified12:" + g.id + ":" + r.ply;
            if (prior.has(id)) continue;
            const before = await e.evaluate(r.fen, 12);
            if (stop) return;
            const after = await e.evaluate(r.after.fen, 12);
            if (stop) return;
            let pv = legalPV(r.fen, before.pv)
              .slice(0, 5)
              .map((x) => x.uci);
            if (pv.length % 2 === 0) pv = pv.slice(0, -1);
            const ok =
              before.best !== r.played &&
              loss(before, after, r.played) >= 100 &&
              pv.length > 0 &&
              pv[0] === before.best;
            await record({
              id,
              type: "verifiedPuzzle",
              gameId: g.id,
              color: g.color,
              ply: r.ply,
              ok,
              depth: 12,
              beforeScore: before.cp ?? "M" + before.mate,
              afterScore: after.cp ?? "M" + after.mate,
              puzzle: ok
                ? {
                    id,
                    title: g.title + " · " + r.ply + ". " + r.san + " · d12",
                    fen: r.fen,
                    moves: pv,
                    rating: 0,
                    themes: ["ownGame", r.phase],
                  }
                : null,
            });
            prior.add(id);
          }
      } catch (error) {
        if (!stop) Err(String(error));
      } finally {
        e.close();
      }
    }
    verify();
    return () => {
      stop = true;
      e.close();
    };
  }, [ready, paused, verificationKey]);
  const own = useMemo(() => {
    const colors = new Map(games.map((g) => [g.id, g.color]));
    return log
      .filter(
        (x) =>
          x.type === "verifiedPuzzle" &&
          x.ok &&
          x.puzzle &&
          colors.get(x.gameId) === x.color,
      )
      .map((x) => x.puzzle);
  }, [games, log]);
  const stats = summary(games, reviews, { days, source, speed });
  const training = log
      .filter((x) => x.type === "attempt")
      .sort((a, b) => a.time - b.time),
    due = log.filter((x) => x.type === "srs" && x.due <= Date.now()).length,
    plan = pickPlan(stats.buckets, training, due, rating);
  const resultFor = (g) =>
    !g.color
      ? "?"
      : g.result === "1/2-1/2"
        ? "draw"
        : g.result === "*"
          ? "*"
          : (g.result === "1-0") === (g.color === "w")
            ? "win"
            : "loss";
  const filterGames = games.filter((g) =>
    Object.entries(filter).every(
      ([k, v]) =>
        !v ||
        (k === "status"
          ? (reviews[g.id]?.complete ? "done" : "pending") === v
          : k === "outcome"
            ? resultFor(g) === v
            : k === "since"
              ? g.date >= v
              : k === "opening"
                ? (g.opening || "").toLowerCase().includes(v.toLowerCase())
                : g[k] === v),
    ),
  );
  const ptitle = (p) => pages.find((x) => x[0] === p)?.[ru ? 2 : 3] || p;
  async function backup() {
    try {
      const data = {
        format: "chesslab-2",
        version: 2,
        games: await list("games"),
        analysis: await list("analysis"),
        training: await list("training"),
        settings: Object.fromEntries(
          Object.keys(localStorage)
            .filter((k) => k.startsWith("chesslab2:"))
            .map((k) => [k, localStorage.getItem(k)]),
        ),
      };
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "ChessLab-backup.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      M(String(e));
    }
  }
  async function restore(file) {
    if (!file) return;
    try {
      let data = JSON.parse(await file.text());
      if (
        data.format === "chesslab-backup" &&
        data.version === 1 &&
        Array.isArray(data.games)
      ) {
        const d = await legacyRecords(data.games, data.settings || {});
        data = {
          format: "chesslab-2",
          version: 2,
          games: d.games,
          training: d.training,
          analysis: [],
          settings: {},
        };
      }
      if (
        data.format !== "chesslab-2" ||
        data.version !== 2 ||
        !["games", "analysis", "training"].every(
          (k) =>
            Array.isArray(data[k]) &&
            data[k].every((x) => x && typeof x.id === "string"),
        )
      )
        throw Error(tr("Неподдерживаемый формат", "Unsupported backup"));
      for (const g of data.games) {
        new Chess().loadPgn(g.pgn);
        if (typeof g.title !== "string") throw Error("Game title");
      }
      for (const a of data.analysis) {
        if (
          !Array.isArray(a.rows) ||
          !a.rows.every(
            (r) =>
              typeof r.fen === "string" &&
              r.before &&
              r.after &&
              Number.isFinite(r.loss),
          )
        )
          throw Error("Analysis record");
      }
      for (const x of data.training) {
        if (
          ![
            "srs",
            "attempt",
            "line",
            "ending",
            "customPuzzle",
            "cycle",
            "verifiedPuzzle",
            "repertoireAttempt",
          ].includes(x.type)
        )
          throw Error("Training record");
        if (x.type === "line") {
          const b = new Chess();
          x.line.moves.forEach((u) => b.move(u));
        }
        if (
          x.type === "customPuzzle" ||
          (x.type === "verifiedPuzzle" && x.ok)
        ) {
          new Chess(x.puzzle.fen);
          if (
            legalPV(x.puzzle.fen, x.puzzle.moves).length !==
            x.puzzle.moves.length
          )
            throw Error("Puzzle");
        }
      }
      const valid = [
        "lang",
        "theme",
        "depth",
        "pause",
        "username",
        "provider",
        "autoSync",
        "profiles",
        "limit",
        "rating",
      ];
      for (const [k, v] of Object.entries(data.settings || {})) {
        if (
          k.startsWith("chesslab2:") &&
          valid.includes(k.slice("chesslab2:".length))
        )
          JSON.parse(v);
      }
      if (
        !confirm(
          tr(
            "Объединить партии и вернуть прогресс из копии?",
            "Merge games and restore progress from this backup?",
          ),
        )
      )
        return;
      Pause(true);
      await batch({
        games: data.games,
        analysis: data.analysis,
        training: data.training,
      });
      for (const [k, v] of Object.entries(data.settings || {})) {
        if (
          k.startsWith("chesslab2:") &&
          valid.includes(k.slice("chesslab2:".length)) &&
          k !== "chesslab2:autoSync"
        )
          localStorage.setItem(k, v);
      }
      await refresh();
      Report(
        tr(
          "Копия восстановлена. Настройки применятся после перезагрузки.",
          "Backup restored. Reload to apply settings.",
        ),
      );
    } catch (e) {
      Report(tr("Копия не восстановлена: ", "Backup not restored: ") + e);
    }
  }
  const lab = (
    <>
      <label>
        {tr("Период", "Period")}
        <select value={days} onChange={(e) => Days(+e.target.value)}>
          {[0, 7, 30, 90, 365].map((n) => (
            <option key={n} value={n}>
              {n ? n + " " + tr("дн.", "days") : tr("Все время", "All time")}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("Источник", "Source")}
        <select value={source} onChange={(e) => Source(e.target.value)}>
          <option value="">{tr("Все", "All")}</option>
          {["PGN", "Chess.com", "Lichess"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <label>
        {tr("Контроль времени", "Time control")}
        <select value={speed} onChange={(e) => Speed(e.target.value)}>
          <option value="">{tr("Все", "All")}</option>
          {[...new Set(games.map((s) => s.speed || "?"))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
    </>
  );
  const left = games.filter(
    (g) =>
      g.result !== "*" &&
      !(
        reviews[g.id]?.complete &&
        reviews[g.id]?.depth === depth &&
        reviews[g.id]?.version === engineVersion
      ),
  ).length;
  const queueText = err
    ? tr("Ошибка очереди: ", "Queue error: ") + err
    : paused
      ? tr("Очередь на паузе", "Queue paused")
      : queue
        ? tr("Анализируется: ", "Analyzing: ") +
          queue +
          " · " +
          tr("в очереди", "remaining") +
          ": " +
          left
        : tr("Очередь свободна", "Queue idle");
  const chartGames = [...stats.games]
    .reverse()
    .filter((g) => g.color && (g.color === "w" ? g.ratingW : g.ratingB));
  const trend = chartGames.map((g) =>
    g.color === "w" ? g.ratingW : g.ratingB,
  );
  const now = Date.now(),
    today = new Date().toDateString(),
    isToday = (t) => new Date(t).toDateString() === today;
  const daily = [
    training.filter((a) => isToday(a.time)).length,
    log.filter((a) => a.type === "repertoireAttempt" && isToday(a.time)).length,
    log.filter((a) => a.type === "ending" && isToday(a.time)).length,
  ];
  const freq = stats.games
    .filter((g) => reviews[g.id]?.complete && g.color && g.result !== "*")
    .slice()
    .reverse()
    .map((g) => {
      const rr = reviews[g.id].rows.filter((r) => r.color === g.color);
      return {
        id: g.id,
        n: rr.length,
        rate: rr.length
          ? Math.round(
              (100 * rr.filter((r) => r.loss >= 100).length) / rr.length,
            )
          : 0,
      };
    });
  const resultCounts = { win: 0, loss: 0, draw: 0 };
  stats.games.forEach((g) => {
    const o = resultFor(g);
    if (o in resultCounts) resultCounts[o]++;
  });
  return (
    <div className="shell">
      <aside className={open ? "opened" : ""}>
        <div className="brand">
          <b>♞</b>
          <span>
            ChessLab<small>PERSONAL STUDIO</small>
          </span>
        </div>
        <button
          className="hamb"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => Menu(!open)}
        >
          ☰
        </button>
        <nav>
          {pages.map(([key, icon, r, e]) => (
            <button
              key={key}
              className={page === key ? "active" : ""}
              onClick={() => go(key)}
            >
              <i>{icon}</i>
              {tr(r, e)}
            </button>
          ))}
        </nav>
        <small className="sidefoot">2.0 · LOCAL FIRST</small>
      </aside>
      <main>
        <header>
          <span>CHESSLAB / {ptitle(page)}</span>
          <button onClick={() => Lang(ru ? "en" : "ru")}>
            {ru ? "EN" : "RU"}
          </button>
        </header>
        {msg && (
          <p role="status" className="notice">
            {msg}
          </p>
        )}
        {page === "home" && (
          <>
            <section className="hero">
              <small>CHESSLAB / 01</small>
              <h1>{tr("Твоя шахматная студия", "Your chess studio")}</h1>
              <p>
                {tr(
                  "От своей партии к следующей тренировке.",
                  "From your own games to your next training session.",
                )}
              </p>
              <button
                className="primary"
                onClick={() => go(games.length ? "analysis" : "games")}
              >
                {games.length
                  ? tr("Открыть разбор", "Open review")
                  : tr("Импортировать партии", "Import games")}{" "}
                →
              </button>
            </section>
            <div className="cards">
              {[
                [games.length, "Партии", "Games"],
                [
                  Object.values(reviews).filter((x) => x.complete).length,
                  "Разобраны",
                  "Reviewed",
                ],
                [own.length, "Мои ошибки", "My mistakes"],
              ].map(([n, a, b]) => (
                <section key={a}>
                  <strong className="metric">{n}</strong>
                  <p>{tr(a, b)}</p>
                </section>
              ))}
            </div>
            <section>
              <small>600 → 1500</small>
              <h2>{tr("План на сегодня", "Today’s training plan")}</h2>
              <p>
                {tr(
                  "По реальным попыткам и своим партиям. Рост рейтинга не гарантируется.",
                  "Based on actual practice and games. Rating gains are not guaranteed.",
                )}
              </p>
              {plan.map((task, i) => (
                <button
                  className="task"
                  key={i}
                  onClick={() =>
                    task.reason === "weak" && task.weakest?.example
                      ? showGame(
                          task.weakest.example.id,
                          task.weakest.example.ply - 1,
                        )
                      : go(task.page)
                  }
                >
                  <b>0{i + 1}</b>
                  <span>
                    {ptitle(task.page)}
                    <small>
                      {task.reason === "tactics"
                        ? task.n
                          ? task.n + " · " + Math.round(task.rate * 100) + "%"
                          : tr("Начальная диагностика", "Baseline check")
                        : task.reason === "weak"
                          ? task.weakest
                            ? names[task.weakest.key][ru ? 0 : 1] +
                              " · " +
                              task.weakest.n +
                              " " +
                              tr("ходов", "moves")
                            : tr(
                                "Нужны свои проанализированные ходы",
                                "Needs your analyzed moves",
                              )
                          : tr("К повторению", "Due") + ": " + due}
                    </small>
                  </span>
                  <i>{task.minutes} min →</i>
                </button>
              ))}
              <p className="daily">
                {tr("Сегодня выполнено", "Completed today")}:{" "}
                {tr("тактика", "tactics")} {daily[0]}/{rating < 1000 ? 10 : 6} ·{" "}
                {tr("дебюты", "openings")} {daily[1]}/5 ·{" "}
                {tr("окончания", "endings")} {daily[2]}/1.
              </p>
            </section>
            {games.length > 0 && (
              <section>
                <h3>{tr("Последние партии", "Recent games")}</h3>
                {games.slice(0, 3).map((g) => (
                  <button
                    className="task"
                    key={g.id}
                    onClick={() => showGame(g.id)}
                  >
                    {g.title}
                    <small>
                      {g.result} · {g.date}
                    </small>
                  </button>
                ))}
              </section>
            )}
          </>
        )}
        {page === "games" && (
          <>
            <section>
              <small>LIBRARY</small>
              <h2>{tr("Подключи профиль", "Connect a profile")}</h2>
              <div className="controls">
                <label>
                  {tr("Площадка", "Provider")}
                  <select
                    value={provider}
                    onChange={(e) => Provider(e.target.value)}
                  >
                    <option>Chess.com</option>
                    <option>Lichess</option>
                  </select>
                </label>
                <label>
                  {tr("Имя игрока", "Player name")}
                  <input
                    id="username"
                    value={player}
                    onChange={(e) => User(e.target.value)}
                    placeholder="Username"
                  />
                </label>
                <select
                  aria-label="Import limit"
                  value={limit}
                  onChange={(e) => Lim(+e.target.value)}
                >
                  {[10, 20, 50, 100].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <button
                  disabled={importing || !player.trim()}
                  onClick={() => doSync()}
                >
                  {importing
                    ? progress + "…"
                    : tr("Синхронизировать", "Sync games")}
                </button>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => Auto(e.target.checked)}
                />
                {tr(
                  "Обновлять этот профиль при открытом приложении (раз в 15 мин)",
                  "Sync this profile while app is open (every 15 minutes)",
                )}
              </label>
            </section>
            <section>
              <h3>{tr("Импорт PGN", "PGN import")}</h3>
              <textarea
                aria-label="PGN"
                value={pg}
                onChange={(e) => Pg(e.target.value)}
                placeholder="PGN"
              />
              <input
                type="file"
                accept=".pgn,.txt"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f && f.size < 20e6) Pg(await f.text());
                  else if (f) M("20 MB max");
                }}
              />
              <button disabled={importing || !pg.trim()} onClick={impText}>
                {tr("Импортировать PGN", "Import PGN")}
              </button>
            </section>
            <section>
              <h3>
                {tr("Библиотека", "Library")} · {games.length}
              </h3>
              <p>{queueText}</p>
              <details>
                <summary>
                  {tr("Фильтры", "Filters")} · {filterGames.length}
                </summary>
                {[
                  [
                    "color",
                    tr("Цвет", "Color"),
                    [
                      ["w", tr("Белые", "White")],
                      ["b", tr("Черные", "Black")],
                    ],
                  ],
                  [
                    "outcome",
                    tr("Результат", "Result"),
                    [
                      ["win", tr("Победа", "Win")],
                      ["draw", tr("Ничья", "Draw")],
                      ["loss", tr("Поражение", "Loss")],
                    ],
                  ],
                  [
                    "source",
                    tr("Источник", "Source"),
                    [...new Set(games.map((g) => g.source))].map((x) => [x, x]),
                  ],
                  [
                    "speed",
                    tr("Контроль", "Time control"),
                    [...new Set(games.map((g) => g.speed))].map((x) => [x, x]),
                  ],
                  [
                    "status",
                    tr("Анализ", "Review"),
                    [
                      ["done", tr("Готов", "Completed")],
                      ["pending", tr("В очереди", "Pending")],
                    ],
                  ],
                ].map(([k, title, choices]) => (
                  <label key={k}>
                    {title}
                    <select
                      value={filter[k] || ""}
                      onChange={(e) => Fil({ ...filter, [k]: e.target.value })}
                    >
                      <option value="">{tr("Все", "All")}</option>
                      {choices.map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label>
                  {tr("С даты", "Since")}
                  <input
                    type="date"
                    onChange={(e) => Fil({ ...filter, since: e.target.value })}
                  />
                </label>
                <label>
                  {tr("Дебют/ECO", "Opening/ECO")}
                  <input
                    value={filter.opening || ""}
                    onChange={(e) =>
                      Fil({ ...filter, opening: e.target.value })
                    }
                  />
                </label>
              </details>
              {filterGames.map((g) => (
                <div className="game" key={g.id}>
                  <button onClick={() => showGame(g.id)}>
                    {g.title}{" "}
                    <small>
                      {g.result} · {g.source} · {g.speed || "?"} · {g.date}
                    </small>
                  </button>
                  <label>
                    {tr("Мой цвет", "My color")}
                    <select
                      value={g.color || ""}
                      onChange={async (e) => {
                        await put("games", {
                          ...g,
                          color: e.target.value || null,
                        });
                        await refresh();
                      }}
                    >
                      <option value="">{tr("Не указан", "Unset")}</option>
                      <option value="w">{tr("Белые", "White")}</option>
                      <option value="b">{tr("Черные", "Black")}</option>
                    </select>
                  </label>
                  <button
                    aria-label="Export PGN"
                    onClick={() => {
                      const u = URL.createObjectURL(
                          new Blob([g.pgn], {
                            type: "application/x-chess-pgn",
                          }),
                        ),
                        a = document.createElement("a");
                      a.href = u;
                      a.download = "chesslab-game.pgn";
                      a.click();
                      setTimeout(() => URL.revokeObjectURL(u), 2000);
                    }}
                  >
                    PGN ↓
                  </button>
                  <button
                    aria-label={tr("Удалить партию", "Delete game")}
                    onClick={async () => {
                      if (
                        confirm(
                          tr(
                            "Удалить партию, ее разбор и производные задачи? История попыток останется.",
                            "Delete game, analysis and derived puzzles? Attempt history will remain.",
                          ),
                        )
                      ) {
                        Pause(true);
                        await removeGame(g.id);
                        await refresh();
                      }
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </section>
          </>
        )}
        {page === "analysis" && (
          <Review
            lang={lang}
            games={games}
            reviews={reviews}
            selected={selected}
            choose={Sel}
            queue={queueText}
            openData={openData}
            depth={depth}
            setDepth={Depth}
            pause={paused}
            setPause={Pause}
            request={tick}
          />
        )}
        {["tactics", "wood", "mistakes"].includes(page) && (
          <Tactics
            key={page}
            mode={page}
            lang={lang}
            items={puzzles}
            own={own}
            log={log}
            record={record}
          />
        )}
        {page === "openings" && (
          <Openings lang={lang} log={log} record={record} />
        )}
        {["play", "endings"].includes(page) && (
          <Play
            key={page}
            lang={lang}
            lesson={page === "endings"}
            record={record}
            saveGame={async (pgn) => {
              const game = await makeGame(pgn, "Stockfish", "Player");
              await ingest([game]);
              showGame(game.id);
            }}
          />
        )}
        {page === "stats" && (
          <>
            <section>
              <small>INSIGHTS</small>
              <h2>
                {tr("Диагностика по своим партиям", "Insights from your games")}
              </h2>
              {lab}
              <p>
                {tr("Победы / ничьи / поражения", "Wins / draws / losses")}:{" "}
                {resultCounts.win} / {resultCounts.draw} / {resultCounts.loss}
              </p>
              <p>
                {tr("Партий", "Games")}: {stats.games.length} ·{" "}
                {tr("Своих разобранных ходов", "Your analyzed moves")}:{" "}
                {stats.rows.length}
              </p>
              <p>
                {tr(
                  "Средняя потеря в сантипешках, с ограничением 1000 на ход. Матовые позиции исключены из среднего. Меньше лучше. При малой выборке вывод предварительный.",
                  "Mean centipawn loss, capped at 1000 per move. Mate scores are excluded from the mean. Lower is better. Small samples are tentative.",
                )}
              </p>
              {stats.buckets.map((b) => (
                <div className="stat" key={b.key}>
                  <b>{names[b.key][ru ? 0 : 1]}</b>
                  <span>
                    {b.n} · {b.avg ?? "—"} cp
                  </span>
                  {b.example && (
                    <button
                      onClick={() => showGame(b.example.id, b.example.ply - 1)}
                    >
                      {tr("Пример", "Example")} ↗
                    </button>
                  )}
                </div>
              ))}
              {stats.buckets.filter(
                (b) => b.n >= 5 && b.games >= 3 && b.avg !== null,
              ).length >= 2 && (
                <p>
                  {tr("Сильнее", "Strongest")}:{" "}
                  {
                    names[
                      [...stats.buckets]
                        .filter(
                          (b) => b.n >= 5 && b.games >= 3 && b.avg !== null,
                        )
                        .sort((a, b) => a.avg - b.avg)[0].key
                    ][ru ? 0 : 1]
                  }
                  . {tr("В первую очередь тренировать", "Practice first")}:{" "}
                  {
                    names[
                      [...stats.buckets]
                        .filter(
                          (b) => b.n >= 5 && b.games >= 3 && b.avg !== null,
                        )
                        .sort((a, b) => b.avg - a.avg)[0].key
                    ][ru ? 0 : 1]
                  }
                  .
                </p>
              )}
              {freq.length > 0 && (
                <Graph
                  asRating
                  label={tr(
                    "Ходы с потерей ≥100 cp, % по партиям",
                    "Moves losing ≥100 cp, % per game",
                  )}
                  values={freq.map((f) => f.rate)}
                  onSelect={(i) => showGame(freq[i].id)}
                />
              )}{" "}
              {trend.length > 0 ? (
                <Graph
                  label={tr(
                    "Рейтинг из заголовков PGN",
                    "Rating from game headers",
                  )}
                  values={trend}
                  asRating
                />
              ) : (
                <p>
                  {tr(
                    "В выборке нет своего рейтинга в заголовках PGN.",
                    "No player rating in selected PGN headers.",
                  )}
                </p>
              )}
              {trend.length > 0 && (
                <small>
                  {tr(
                    "Для сопоставимости выбери одну площадку и один контроль времени.",
                    "Filter to one provider and time control for comparable ratings.",
                  )}
                </small>
              )}
            </section>
            <section>
              <h3>{tr("Тренировочный журнал", "Training log")}</h3>
              {[7, 30].map((n) => {
                const a = training.filter((x) => now - x.time < n * 864e5);
                return (
                  <p key={n}>
                    {n} {tr("дней", "days")}: {a.length} ·{" "}
                    {a.length
                      ? Math.round(
                          (a.filter((x) => x.ok).length / a.length) * 100,
                        ) + "%"
                      : "—"}
                  </p>
                );
              })}
              <p>
                {tr("Успешные эндшпили", "Completed endings")}:{" "}
                {log.filter((x) => x.type === "ending").length}
              </p>
            </section>
          </>
        )}
        {page === "settings" && (
          <>
            <section>
              <h2>{ptitle(page)}</h2>
              <label>
                {tr("Язык", "Language")}
                <select value={lang} onChange={(e) => Lang(e.target.value)}>
                  <option value="ru">Русский</option>
                  <option value="en">English</option>
                </select>
              </label>
              <label>
                {tr("Тема", "Theme")}
                <select
                  aria-label={tr("Тема", "Theme")}
                  value={theme}
                  onChange={(e) => Theme(e.target.value)}
                >
                  {[
                    ["auto", "Системная", "System"],
                    ["light", "Светлая", "Light"],
                    ["dark", "Темная", "Dark"],
                  ].map(([v, a, b]) => (
                    <option key={v} value={v}>
                      {tr(a, b)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr("Мой тренировочный ориентир", "My training baseline")}
                <input
                  type="number"
                  min="600"
                  max="1500"
                  value={rating}
                  onChange={(e) =>
                    Rating(Math.max(600, Math.min(1500, +e.target.value)))
                  }
                />
              </label>
              <p>
                {tr(
                  "Профиль, партии и упражнения хранятся в этом браузере. Сделайте копию перед очисткой данных.",
                  "Your profile, games and training stay in this browser. Export a backup before clearing site data.",
                )}
              </p>
            </section>
            <section>
              <h3>{tr("Резервная копия", "Backup")}</h3>
              <button onClick={backup}>
                {tr("Скачать копию", "Export backup")}
              </button>
              <label>
                {tr("Восстановить JSON", "Restore JSON")}
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => restore(e.target.files?.[0])}
                />
              </label>
              <p role="status">{report}</p>
            </section>
            <section>
              <h3>{tr("Источники и лицензии", "Sources & licenses")}</h3>
              <a href="./licenses/NOTICE.txt">
                Stockfish · GPLv3, chess.js · BSD, React · MIT
              </a>
              <br />
              <a href="./data/PUZZLES-SOURCE.md">
                Lichess CC0 · {puzzles.length}
              </a>
              <br />
              <a href="https://github.com/lichess-org/chess-openings">
                Lichess openings · CC0
              </a>
            </section>
          </>
        )}
        {err && (
          <p role="alert">
            {err}{" "}
            <button
              onClick={() => {
                Err("");
                Tick(tick + 1);
              }}
            >
              {tr("Повторить анализ", "Retry analysis")}
            </button>
          </p>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
