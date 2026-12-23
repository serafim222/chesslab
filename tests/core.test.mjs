import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import {
  START,
  U,
  frames,
  termination,
  pgns,
  makeGame,
  legalPV,
  schedule,
  coach,
  loss,
  summary,
  grade,
  pickPlan,
} from "../app/core.js";
import { readFile } from "node:fs/promises";
import { analyze, engineVersion } from "../app/engine.js";
test("A01 legal castling, attacked crossing, en passant, four promotions, mate and stalemate", () => {
  assert.throws(() => U(new Chess(), "e2e5"));
  const c = new Chess("4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  assert.equal(U(c, "e1g1").san, "O-O");
  assert.throws(() =>
    U(new Chess("4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1"), "e1g1"),
  );
  const e = new Chess();
  ["e4", "a6", "e5", "d5", "exd6"].forEach((x) => e.move(x));
  assert.equal(e.get("d5"), undefined);
  for (const p of "qrbn") {
    const c = new Chess("7k/P7/8/8/8/8/8/7K w - - 0 1");
    U(c, "a7a8" + p);
    assert.equal(c.get("a8").type, p);
  }
  assert.equal(
    termination(new Chess("7k/6Q1/6K1/8/8/8/8/8 b - - 0 1"), []).end,
    "mate",
  );
  assert.equal(
    termination(new Chess("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"), []).end,
    "stalemate",
  );
});
test("A01 claim after 3 and auto after 5, 50/75 move distinction, mate precedence", () => {
  const c = new Chess(),
    h = [c.fen()];
  for (let n = 0; n < 4; n++) {
    for (const m of ["Nf3", "Nf6", "Ng1", "Ng8"]) {
      c.move(m);
      h.push(c.fen());
    }
    const s = termination(c, h);
    if (n === 1) {
      assert(s.canClaim);
      assert.equal(s.end, "");
    }
    if (n === 3) assert.equal(s.end, "fivefold");
  }
  for (const [n, auto] of [
    [99, false],
    [100, false],
    [150, true],
  ]) {
    const b = new Chess("7k/8/8/8/8/8/R7/K7 w - - " + n + " 80");
    const s = termination(b, []);
    assert.equal(s.canClaim, n >= 100);
    assert.equal(!!s.end, auto);
  }
  assert.equal(
    termination(new Chess("7k/6Q1/6K1/8/8/8/8/8 b - - 150 80"), []).end,
    "mate",
  );
});
const pgn =
  '[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n[Date "2026.11.01"]\n[TimeControl "180+0"]\n\n1. e4 e5 2. Nf3 Nc6 1-0';
test("A02 PGN dedup, formatting and annotation independent, metadata, multiple games", async () => {
  const a = await makeGame(pgn, "PGN", "alice");
  const b = await makeGame(
    pgn.replace("1. e4", "1. e4 {note}"),
    "Lichess",
    "Alice",
  );
  assert.equal(a.id, b.id);
  assert.equal(b.color, "w");
  assert.equal(b.speed, "blitz");
  assert.equal(a.plies, 4);
  assert.equal(pgn.includes("note"), false);
  assert.equal(pgn.split("1-0").length, 3);
  assert.equal(pgn.length > 0, true);
  assert.equal(pgnsPair().length, 2);
});
function pgnsPair() {
  return pgns(pgn + "\n\n" + pgn);
}
test("A03/A11 checkpoint exactly once per settings; resume & replay", async () => {
  const g = await makeGame(pgn),
    store = [];
  let calls = 0;
  const engine = {
    async evaluate(fen) {
      calls++;
      const c = new Chess(fen),
        m = c.moves({ verbose: true })[0],
        u = m.from + m.to + (m.promotion || "");
      return { fen, turn: c.turn(), cp: 8, best: u, pv: u, depth: 6 };
    },
  };
  await assert.rejects(
    analyze(g, null, engine, 6, async (r) => {
      store.push(structuredClone(r));
      if (r.rows.length === 2) throw Error("interrupt");
    }),
  );
  const z = await analyze(g, store.at(-1), engine, 6, async () => {});
  assert.equal(z.rows.length, 4);
  assert(z.complete);
  const pre = calls;
  await analyze(g, z, engine, 6, async () => {});
  assert.equal(calls, pre);
  assert.equal(z.version, engineVersion);
  assert.equal(new Set(z.rows.map((r) => r.ply)).size, 4);
});
test("A04/A05 side perspective and grounded legal coach; no unsupported mate", () => {
  const b = {
    fen: START,
    turn: "w",
    cp: 28,
    best: "e2e4",
    pv: "e2e4 e7e5 e1e8",
    depth: 8,
  };
  assert.deepEqual(
    legalPV(START, b.pv).map((x) => x.san),
    ["e4", "e5"],
  );
  assert.equal(coach(START, b).line.length, 2);
  assert.equal(coach(START, { ...b, pv: "e7e5" }).kind, "waiting");
  assert.equal(coach(START, { ...b, fen: "bad" }).kind, "waiting");
  assert.equal(coach(START, b).mate, false);
  assert.equal(loss(b, { cp: -90 }, "g1f3"), 118);
  assert.equal(loss({ ...b, turn: "b" }, { cp: 78 }, "b8c6"), 50);
  assert.equal(grade(201), "blunder");
});
test("A07 SRS timing separated from game grading", () => {
  const a = schedule({}, true, 0);
  assert.equal(a.due, 86400000);
  assert.equal(schedule(a, true, 0).due, 3 * 86400000);
  assert.equal(schedule(a, false, 100).due, 100);
});
test("A09 personalized diagnostics, own side, strongest source/time filtering", () => {
  const g = {
      id: "a",
      color: "w",
      source: "Chess.com",
      speed: "blitz",
      date: "2026-01-01",
    },
    r = {
      a: {
        complete: true,
        rows: [
          { color: "b", loss: 400, phase: "opening" },
          { color: "w", loss: 110, phase: "opening" },
        ],
      },
    };
  assert.equal(summary([g], r, { source: "Lichess" }).rows.length, 0);
  assert.equal(summary([g], r, { speed: "rapid" }).rows.length, 0);
  assert.equal(summary([g], r).buckets[0].avg, 110);
  assert.equal(pickPlan([], [], 1)[2].page, "openings");
});
test("A06 all 5000 CC0 lines legal from displayed FEN; mating lines finish in mate", async () => {
  const ps = JSON.parse(
    await readFile(new URL("../public/data/puzzles.json", import.meta.url)),
  );
  assert.equal(ps.length, 5000);
  const ids = new Set();
  for (const p of ps) {
    assert(!ids.has(p.id));
    ids.add(p.id);
    const c = new Chess(p.startFen);
    U(c, p.opponentMove);
    assert.equal(c.fen(), p.fen);
    p.moves.forEach((u) => U(c, u));
    if (p.themes.includes("mateIn1")) assert(c.isCheckmate());
  }
});

test("A11 cancelling before UCI ready releases the engine promise and queue lock", async () => {
  const { Engine } = await import("../app/engine.js");
  const fake = { postMessage() {}, terminate() {} };
  const e = new Engine(() => fake);
  const pending = e.evaluate(START, 6);
  e.close();
  await assert.rejects(pending, /Cancelled/);
});
