import { Chess } from "chess.js";
export const START = new Chess().fen();
export const U = (c, u) => {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(u)) throw Error("Invalid UCI");
  return c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
};
export const uci = (m) => m.from + m.to + (m.promotion || "");
export function frames(pgn) {
  const c = new Chess();
  c.loadPgn(pgn);
  const m = c.history({ verbose: true });
  return {
    h: c.getHeaders(),
    moves: m,
    fens: [m[0]?.before || c.fen(), ...m.map((x) => x.after)],
  };
}
export function pgns(text) {
  return text
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\n\s*\n(?=\[\w+\s+"[^"]*"\])/)
    .filter((s) => s.trim());
}
export function termination(c, trail, claimed = false) {
  const key = c.fen().split(" ").slice(0, 4).join(" "),
    count = trail.filter(
      (f) => f.split(" ").slice(0, 4).join(" ") === key,
    ).length,
    half = Number(c.fen().split(" ")[4]);
  return {
    end: c.isCheckmate()
      ? "mate"
      : c.isStalemate()
        ? "stalemate"
        : c.isInsufficientMaterial()
          ? "material"
          : count >= 5
            ? "fivefold"
            : half >= 150
              ? "75"
              : claimed
                ? "claim"
                : "",
    canClaim: count >= 3 || half >= 100,
  };
}
export function infoKey(g) {
  return [
    g.fens[0],
    g.moves.map(uci).join(" "),
    g.h.White?.toLowerCase(),
    g.h.Black?.toLowerCase(),
    g.h.Result,
    g.h.UTCDate || g.h.Date,
    g.h.UTCTime || g.h.StartTime || "",
  ].join("|");
}
export async function makeGame(pgn, source = "PGN", player = "", extra = {}) {
  const f = frames(pgn);
  if (!f.moves.length) throw Error("No moves");
  const h = f.h;
  if (h.Variant && !/^(standard|chess|normal)$/i.test(h.Variant))
    throw Error("Only standard chess is supported");
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(infoKey(f)),
  );
  const id = Array.from(new Uint8Array(hash), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  const who = player.trim().toLowerCase();
  const color =
    who && h.White?.toLowerCase() === who
      ? "w"
      : who && h.Black?.toLowerCase() === who
        ? "b"
        : null;
  const date = h.UTCDate || h.Date || "";
  const start = Number(h.TimeControl?.split("+")[0]),
    inc = Number(h.TimeControl?.split("+")[1] || 0);
  const seconds = Number.isFinite(start) && start > 0 ? start + inc * 40 : 0;
  return {
    id,
    pgn,
    title: (h.White || "?") + " – " + (h.Black || "?"),
    source,
    color,
    white: h.White,
    black: h.Black,
    result: h.Result || "*",
    date: date.replace(/\./g, "-"),
    tc: h.TimeControl || "?",
    opening: h.Opening || h.ECO || "",
    speed:
      extra.speed ||
      (seconds
        ? seconds < 180
          ? "bullet"
          : seconds < 600
            ? "blitz"
            : seconds < 1800
              ? "rapid"
              : "classical"
        : "?"),
    ratingW: Number(h.WhiteElo) || null,
    ratingB: Number(h.BlackElo) || null,
    externalId: extra.externalId || "",
    plies: f.moves.length,
    added: Date.now(),
  };
}
export function legalPV(fen, pv) {
  const c = new Chess(fen),
    out = [];
  for (const u of Array.isArray(pv) ? pv : (pv || "").trim().split(/\s+/)) {
    try {
      const m = U(c, u);
      out.push({ uci: u, san: m.san, fen: c.fen() });
    } catch {
      break;
    }
  }
  return out;
}
export function score(s) {
  if (s == null) return null;
  if (s.mate !== undefined)
    return (
      Math.sign(s.mate || s.winner || 1) *
      (10000 - Math.min(999, Math.abs(s.mate)))
    );
  return s.cp;
}
export function show(s) {
  if (!s) return "—";
  if (s.mate !== undefined)
    return (s.mate > 0 || s.winner === 1 ? "+" : "−") + "M" + Math.abs(s.mate);
  return (s.cp >= 0 ? "+" : "") + (s.cp / 100).toFixed(2);
}
export function phase(m, i) {
  const pieces = m.before.split(" ")[0].replace(/[^qrbnQRBN]/g, "");
  return pieces.length <= 5 ? "end" : i < 20 ? "opening" : "middle";
}
export function loss(before, after, m) {
  if (m === before.best) return 0;
  return Math.max(
    0,
    (score(before) - score(after)) * (before.turn === "b" ? -1 : 1),
  );
}
export const grade = (n) =>
  n >= 200
    ? "blunder"
    : n >= 100
      ? "mistake"
      : n >= 50
        ? "inaccuracy"
        : "sound";
export function coach(fen, ev, topic = "best") {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { kind: "checkmate", line: [] };
  if (c.isStalemate() || c.isInsufficientMaterial())
    return { kind: "draw", line: [] };
  if (!ev || ev.fen !== fen || !ev.best) return { kind: "waiting", line: [] };
  const line = legalPV(fen, ev.pv);
  if (!line.length || line[0].uci !== ev.best)
    return { kind: "waiting", line: [] };
  const best = U(c, ev.best);
  return {
    kind: topic,
    line: line.slice(0, 6),
    depth: ev.depth,
    score: show(ev),
    check: best.san.includes("+"),
    mate: c.isCheckmate(),
    capture: !!best.captured,
    king: best.san.startsWith("O-O"),
    promotion: !!best.promotion,
  };
}
export const ownRows = (g, r) =>
  r?.complete && g.result !== "*"
    ? r.rows.filter((x) => g.color && x.color === g.color)
    : [];
export function summary(games, reviews, opt = {}) {
  const cutoff = opt.days ? Date.now() - opt.days * 864e5 : 0;
  const gs = games.filter(
    (g) =>
      (!opt.source || g.source === opt.source) &&
      (!opt.speed || g.speed === opt.speed) &&
      (!cutoff || Date.parse(g.date || "") >= cutoff),
  );
  const rows = gs.flatMap((g) =>
    ownRows(g, reviews[g.id]).map((r) => ({ ...r, id: g.id })),
  );
  const buckets = ["opening", "middle", "end"].map((key) => {
    const rr = rows.filter((r) => r.phase === key);
    return {
      key,
      n: rr.length,
      games: new Set(rr.map((r) => r.id)).size,
      avg: rr.filter(
        (r) => r.before?.mate === undefined && r.after?.mate === undefined,
      ).length
        ? Math.round(
            rr
              .filter(
                (r) =>
                  r.before?.mate === undefined && r.after?.mate === undefined,
              )
              .reduce((s, r) => s + Math.min(1000, r.loss), 0) /
              rr.filter(
                (r) =>
                  r.before?.mate === undefined && r.after?.mate === undefined,
              ).length,
          )
        : null,
      bad: rr.filter((r) => r.loss >= 100).length,
      example: [...rr].sort((a, b) => b.loss - a.loss)[0],
    };
  });
  return { games: gs, rows, buckets };
}
export function schedule(prev = {}, ok, now = Date.now()) {
  const level = ok ? Math.min(4, (prev.level ?? -1) + 1) : 0;
  return {
    level,
    due: now + (ok ? [1, 3, 7, 14, 30][level] : 0) * 864e5,
    ok: (prev.ok || 0) + Number(ok),
    bad: (prev.bad || 0) + Number(!ok),
  };
}
export function pickPlan(buckets, attempts, due, rating = 600) {
  const recent = attempts.slice(-30),
    rate = recent.length
      ? recent.filter((x) => x.ok).length / recent.length
      : null;
  const weakest = [...buckets]
    .filter((x) => x.n >= 5 && x.games >= 3 && x.avg !== null)
    .sort((a, b) => b.avg - a.avg)[0];
  return [
    {
      page: "tactics",
      minutes: rate === null || rate < 0.7 || rating < 900 ? 12 : 7,
      reason: "tactics",
      n: recent.length,
      rate,
    },
    {
      page: weakest?.example?.loss >= 100 ? "mistakes" : "analysis",
      minutes: 8,
      reason: "weak",
      weakest,
    },
    {
      page: due > 0 || weakest?.key === "opening" ? "openings" : "endings",
      minutes: 8,
      reason: "repetition",
      due,
    },
  ];
}
export function mistakeReason(r) {
  if (r.played === r.before.best) return "best";
  const mul = r.color === "w" ? 1 : -1;
  const a = score(r.before) * mul,
    b = score(r.after) * mul;
  if (
    r.before.mate !== undefined &&
    a > 0 &&
    !(r.after.mate !== undefined && b > 0)
  )
    return "missedMate";
  if (
    r.after.mate !== undefined &&
    b < 0 &&
    !(r.before.mate !== undefined && a < 0)
  )
    return "allowsMate";
  if (r.loss < 50) return "close";
  if (a >= 200 && b < 80) return "gaveWin";
  if (a >= -80 && b <= -200) return "fellBehind";
  const next = legalPV(r.after.fen, r.after.pv)[0];
  if (next?.san.includes("x")) return "capture";
  return r.loss >= 100 ? "weaker" : "small";
}
export const describe = {
  best: [
    "Сыгран первый выбор движка.",
    "The move matches the engine’s first choice.",
  ],
  missedMate: [
    "До хода движок видел мат в пользу ходившего; после хода этот мат не подтвержден на данной глубине.",
    "The engine saw a mate for the mover before this move, but no longer confirms it at this depth.",
  ],
  allowsMate: [
    "После хода движок обнаружил форсированный мат у соперника.",
    "After the move the engine finds a forced mate for the opponent.",
  ],
  close: [
    "Разница в пределах принятого допуска.",
    "Difference falls within the selected tolerance.",
  ],
  gaveWin: [
    "Заметное преимущество исчезло после хода.",
    "A clear advantage disappeared after this move.",
  ],
  fellBehind: [
    "Из примерно равной позиции ход привел к заметному перевесу соперника.",
    "A roughly balanced position became clearly worse for the mover.",
  ],
  capture: [
    "В первом же ответе варианта соперник берет материал. Не всякое взятие означает чистый выигрыш: проверь продолжение.",
    "The opponent’s first reply in the line captures material. A capture need not be a net gain; examine the continuation.",
  ],
  weaker: [
    "Сыгранный ход уступает найденной альтернативе. Сравни оценку и первые ответы соперника.",
    "The played move underperforms the engine alternative. Compare the evaluation and the opponent’s first replies.",
  ],
  small: [
    "Небольшое ухудшение; на малой глубине причина может быть неустойчива.",
    "A modest deterioration; at shallow depth the reason may be unstable.",
  ],
};
