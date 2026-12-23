import test from "node:test";
import assert from "node:assert/strict";
import { sync } from "../app/importer.js";
import { makeGame, START } from "../app/core.js";
import { legacyRecords } from "../app/migration.js";
const pgn =
  '[Event "Integration fixture"]\n[White "Alice"]\n[Black "Bob"]\n[Date "2025.10.01"]\n[Result "0-1"]\n[TimeControl "180+0"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
test("Chess.com serial archive validation; Lichess completed PGN; same real move identity across source adapters (fixtures, not live verification)", async () => {
  const old = globalThis.fetch,
    trace = [];
  globalThis.fetch = async (url, options) => {
    trace.push([url, options.headers.Accept]);
    if (url.endsWith("/archives"))
      return Response.json({
        archives: ["https://api.chess.com/pub/player/alice/games/2025/10"],
      });
    if (url.includes("api.chess.com"))
      return Response.json({
        games: [
          {
            rules: "chess",
            time_class: "blitz",
            pgn,
            url: "https://www.chess.com/game/test",
          },
          { rules: "chess960", pgn },
        ],
      });
    return new Response(pgn);
  };
  try {
    const a = await sync("Chess.com", "Alice", 10),
      b = await sync("Lichess", "Alice", 10);
    assert.equal(a.games.length, 1);
    assert.equal(b.games.length, 1);
    assert.equal(a.games[0].id, b.games[0].id);
    assert.equal(a.games[0].color, "w");
    assert.equal(b.games[0].plies, 4);
    assert.equal(trace.length, 3);
    assert.equal(trace[2][1], "application/x-chess-pgn");
  } finally {
    globalThis.fetch = old;
  }
});
test("Legacy conversion is copy-only, preserves valid games and SRS; rejects unsupported variants", async () => {
  const raw = [{ id: "old", source: "PGN", pgn }];
  const settings = {
    "cl-attempts": JSON.stringify([{ id: "p", solved: true, at: 1 }]),
    "cl-reviews": JSON.stringify({
      [START + ":london:0:w"]: { due: 5, ok: 1, level: 0, bad: 0 },
    }),
  };
  const z = await legacyRecords(raw, settings);
  assert.equal(z.games.length, 1);
  assert.equal(z.training.length, 2);
  assert.equal(z.training[1].line, "London");
  assert.equal(raw[0].id, "old");
  await assert.rejects(
    makeGame(pgn.replace("[Result", '[Variant "Chess960"]\n[Result')),
  );
});
