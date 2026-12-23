import { makeGame, legalPV, START } from "./core.js";
import { batch, pref, setPref } from "./storage.js";
async function oldGames() {
  if (
    indexedDB.databases &&
    !(await indexedDB.databases()).some((x) => x.name === "chesslab")
  )
    return [];
  return new Promise((res, rej) => {
    const r = indexedDB.open("chesslab");
    let missing = false;
    r.onupgradeneeded = (e) => {
      if (e.oldVersion === 0) {
        missing = true;
        r.transaction.abort();
      }
    };
    r.onerror = () => (missing ? res([]) : rej(r.error));
    r.onsuccess = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains("games")) {
        d.close();
        res([]);
        return;
      }
      const tx = d.transaction("games");
      const q = tx.objectStore("games").getAll();
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
      tx.oncomplete = () => d.close();
    };
  });
}
export async function legacyRecords(raw, settings) {
  const games = [],
    training = [];
  let skipped = 0;
  for (const g of raw) {
    try {
      games.push(
        await makeGame(g.pgn, g.source || "PGN", "", {
          externalId: /^https?:/.test(g.id) ? g.id : "",
        }),
      );
    } catch {
      skipped++;
    }
  }
  const get = (k, def) => {
    try {
      return JSON.parse(settings[k]) ?? def;
    } catch {
      return def;
    }
  };
  for (const [i, a] of get("cl-attempts", []).entries())
    if (typeof a.id === "string" && Number.isFinite(a.at))
      training.push({
        id: "v08-attempt:" + i + ":" + a.at,
        type: "attempt",
        puzzle: a.id,
        mode: "tactics",
        ok: !!a.solved,
        time: a.at,
      });
  for (const [i, at] of get("cl-endings", []).entries())
    if (Number.isFinite(at))
      training.push({
        id: "v08-ending:" + i + ":" + at,
        type: "ending",
        time: at,
        ok: true,
        lesson: "legacy",
      });
  for (const [k, v] of Object.entries(get("cl-reviews", {}))) {
    const m = k.match(/:([^:]+):(\d+):[wb]$/);
    const ids = {
      london: "London",
      caro: "Caro–Kann",
      italian: "Italian",
      "black-e4": "Open Game",
      "black-d4": "Queen’s Gambit",
    };
    if (m && Number.isFinite(v.due)) {
      const line = ids[m[1]] || m[1];
      training.push({
        ...v,
        id: "srs:" + line + ":" + m[2],
        type: "srs",
        line,
        step: +m[2],
      });
    }
  }
  for (const l of get("cl-lines", []))
    if (
      l?.id &&
      Array.isArray(l.moves) &&
      legalPV(START, l.moves).length === l.moves.length
    )
      training.push({
        id: "line:" + l.id,
        type: "line",
        line: { ...l, ru: l.title, en: l.idea },
      });
  for (const p of get("cl-puzzles", []))
    if (
      p?.id &&
      p.fen &&
      p.moves?.length &&
      legalPV(p.fen, p.moves).length === p.moves.length
    )
      training.push({
        id: "v08-puzzle:" + p.id,
        type: "customPuzzle",
        puzzle: p,
      });
  return { games, training, skipped };
}
export async function migrate() {
  if (pref("migrated", false)) return;
  const old = await oldGames(),
    settings = Object.fromEntries(
      Object.keys(localStorage)
        .filter((k) => k.startsWith("cl-"))
        .map((k) => [k, localStorage.getItem(k)]),
    );
  const d = await legacyRecords(old, settings);
  await batch({ games: d.games, training: d.training });
  setPref("migrated", true);
}
