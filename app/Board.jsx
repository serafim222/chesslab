import React, { useEffect, useMemo, useState, useRef } from "react";
import { Chess } from "chess.js";
export const glyph = {
  wk: "♔",
  wq: "♕",
  wr: "♖",
  wb: "♗",
  wn: "♘",
  wp: "♙",
  bk: "♚",
  bq: "♛",
  br: "♜",
  bb: "♝",
  bn: "♞",
  bp: "♟",
};
export function Board({
  fen,
  color = "w",
  onMove,
  disabled = false,
  lang = "en",
  highlight = "",
}) {
  const previous = useRef(fen),
    [last, L] = useState(""),
    [sel, S] = useState(null),
    [promo, P] = useState(null);
  const c = useMemo(() => new Chess(fen), [fen]);
  useEffect(() => {
    const a = new Chess(previous.current);
    const changed = [];
    for (let i = 0; i < 64; i++) {
      const sq = "abcdefgh"[i % 8] + (1 + Math.floor(i / 8));
      const b = c.get(sq),
        p = a.get(sq);
      if (p?.type !== b?.type || p?.color !== b?.color) changed.push(sq);
    }
    L(changed.length <= 4 ? changed.join("") : "");
    previous.current = fen;
    S(null);
    P(null);
  }, [fen]);
  const targets = sel ? c.moves({ square: sel, verbose: true }) : [];
  const ru = lang === "ru";
  return (
    <div className="boardwrap">
      <div
        className="board"
        data-fen={fen}
        aria-label={ru ? "Шахматная доска" : "Chessboard"}
      >
        {Array.from({ length: 64 }, (_, i) => {
          const j = color === "b" ? 63 - i : i,
            s = "abcdefgh"[j % 8] + (8 - Math.floor(j / 8)),
            piece = c.get(s);
          const ms = targets.filter((m) => m.to === s);
          return (
            <button
              key={s}
              aria-label={s}
              aria-pressed={s === sel}
              data-square={s}
              className={
                "square " +
                ((Math.floor(j / 8) + (j % 8)) % 2 ? "dark" : "light") +
                (sel === s ? " selected" : "") +
                (ms.length ? " target" : "") +
                ((" " + highlight + last).includes(s) ? " marked" : "")
              }
              draggable={!disabled && piece?.color === c.turn()}
              onDragStart={(e) => {
                if (disabled || !piece) return;
                e.dataTransfer.setData("text/plain", s);
                S(s);
              }}
              onDragOver={(e) => {
                if (!disabled) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (disabled) return;
                const from = e.dataTransfer.getData("text/plain");
                if (!/^[a-h][1-8]$/.test(from)) return;
                const choices = c
                  .moves({ square: from, verbose: true })
                  .filter((m) => m.to === s);
                if (!choices.length) return;
                S(from);
                if (choices.some((m) => m.promotion)) P(s);
                else {
                  onMove?.(from + s);
                  S(null);
                }
              }}
              onClick={() => {
                if (disabled || promo) return;
                if (piece?.color === c.turn()) {
                  S(sel === s ? null : s);
                  return;
                }
                if (!ms.length) return;
                if (ms.some((m) => m.promotion)) P(s);
                else {
                  onMove?.(sel + s);
                  S(null);
                }
              }}
            >
              <span
                className={piece?.color === "w" ? "whitePiece" : "blackPiece"}
              >
                {piece ? glyph[piece.color + piece.type] : ""}
              </span>
              {(i % 8 === 0 || i >= 56) && (
                <small>
                  {i % 8 === 0 ? s[1] : ""}
                  {i >= 56 ? s[0] : ""}
                </small>
              )}
            </button>
          );
        })}
      </div>
      {promo && (
        <div role="group" aria-label={ru ? "Превращение" : "Promotion"}>
          {["q", "r", "b", "n"].map((x) => (
            <button
              key={x}
              aria-label={x}
              onClick={() => {
                onMove?.(sel + promo + x);
                P(null);
                S(null);
              }}
            >
              {glyph[c.turn() + x]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
