import { Chess } from "chess.js";
import { legalPV, score, phase, grade, loss, frames, uci } from "./core.js";
const engineFile = "stockfish-17.1-lite-single-03e3232.js";
export const engineVersion = "stockfish-17.1-lite-single:2";
export class Engine {
  constructor(
    factory = () =>
      new Worker(
        new URL(
          (import.meta.env?.BASE_URL || "./") + "engine/" + engineFile,
          document.baseURI,
        ),
      ),
  ) {
    this.factory = factory;
    this.worker = null;
    this.active = null;
    this.dead = false;
  }
  async init() {
    if (this.ready) return this.ready;
    this.ready = new Promise((res, rej) => {
      this.rejectReady = rej;
      const w = (this.worker = this.factory());
      this.fail = (reason) => {
        if (this.active) this.active.reject(Error(reason));
        rej(Error(reason));
        this.close();
      };
      this.timer = setTimeout(
        () => this.fail("Stockfish startup timeout"),
        60000,
      );
      w.onerror = (e) => this.fail(e.message || "Stockfish unavailable");
      w.onmessage = (e) => {
        for (let line of String(e.data).trim().split("\n")) {
          line = line.trim();
          if (line === "uciok") {
            w.postMessage("setoption name Hash value 16");
            w.postMessage("isready");
          } else if (line === "readyok") {
            clearTimeout(this.timer);
            this.rejectReady = null;
            res();
          } else this.line(line);
        }
      };
      w.postMessage("uci");
    });
    return this.ready;
  }
  line(line) {
    const a = this.active;
    if (!a) return;
    if (line.startsWith("info ")) {
      const d = line.match(/\bdepth (\d+)/),
        s = line.match(/\bscore (cp|mate) (-?\d+)/),
        p = line.match(/\bpv (.+)/);
      if (!d || !s || !p || line.includes("bound")) return;
      const factor = a.turn === "w" ? 1 : -1;
      const n = Number(s[2]) * factor;
      a.last = {
        fen: a.fen,
        turn: a.turn,
        [s[1]]: n,
        depth: +d[1],
        pv: p[1],
        best: p[1].split(" ")[0],
      };
    } else if (line.startsWith("bestmove ")) {
      clearTimeout(this.timer);
      this.active = null;
      const best = line.split(/\s+/)[1];
      if (!a.last || !legalPV(a.fen, best).length) {
        a.reject(Error("No legal Stockfish move"));
        return;
      }
      const result = { ...a.last, best };
      if (result.pv.split(" ")[0] !== best) result.pv = best;
      a.resolve(result);
    }
  }
  async evaluate(fen, depth = 8, skill = 20, line = null) {
    if (this.dead) throw Error("Cancelled");
    const c = new Chess(fen),
      turn = c.turn();
    if (c.isCheckmate())
      return {
        fen,
        turn,
        mate: 0,
        winner: turn === "b" ? 1 : -1,
        depth: 0,
        best: "",
        pv: "",
      };
    if (c.isStalemate() || c.isInsufficientMaterial())
      return { fen, turn, cp: 0, depth: 0, best: "", pv: "" };
    await this.init();
    if (this.dead) throw Error("Cancelled");
    if (this.active) throw Error("Engine busy");
    return new Promise((resolve, reject) => {
      this.active = { fen, turn, resolve, reject, last: null };
      this.timer = setTimeout(
        () => this.fail("Stockfish search timeout"),
        90000,
      );
      this.worker.postMessage(
        "setoption name Skill Level value " + Math.max(0, Math.min(20, skill)),
      );
      this.worker.postMessage(
        "position fen " +
          (line?.root || fen) +
          (line?.moves?.length ? " moves " + line.moves.join(" ") : ""),
      );
      this.worker.postMessage("go depth " + Math.max(1, Math.min(18, depth)));
    });
  }
  close() {
    clearTimeout(this.timer);
    this.dead = true;
    this.rejectReady?.(Error("Cancelled"));
    this.rejectReady = null;
    this.active?.reject(Error("Cancelled"));
    this.active = null;
    this.worker?.terminate();
    this.worker = null;
  }
}
export async function analyze(
  game,
  record,
  engine,
  depth,
  save,
  change = () => {},
) {
  const data = frames(game.pgn);
  const rows =
    record?.depth === depth && record.version === engineVersion
      ? [...record.rows]
      : [];
  let prev = rows.at(-1)?.after;
  const allMoves = data.moves.map(uci),
    position = (n) => ({ root: data.fens[0], moves: allMoves.slice(0, n) });
  const result = {
    id: game.id,
    version: engineVersion,
    depth,
    rows,
    complete: false,
  };
  for (let i = rows.length; i < data.moves.length; i++) {
    const m = data.moves[i];
    const before =
      prev ?? (await engine.evaluate(m.before, depth, 20, position(i)));
    const after = await engine.evaluate(m.after, depth, 20, position(i + 1));
    const diff = loss(before, after, uci(m));
    rows.push({
      ply: i + 1,
      san: m.san,
      played: uci(m),
      color: m.color,
      fen: m.before,
      phase: phase(m, i),
      before,
      after,
      loss: diff,
      label: grade(diff),
    });
    prev = after;
    result.complete = i + 1 === data.moves.length;
    await save(result);
    change(result);
  }
  result.complete = true;
  await save(result);
  return result;
}
