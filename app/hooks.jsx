import { useEffect, useState } from "react";
import { Engine } from "./engine.js";
export function useEval(fen, on = true, depth = 8, skill = 20) {
  const [ev, E] = useState(null),
    [err, R] = useState("");
  useEffect(() => {
    let alive = true;
    E(null);
    R("");
    if (!on || !fen) return;
    const engine = new Engine();
    engine
      .evaluate(fen, depth, skill)
      .then((x) => {
        if (alive) E(x);
      })
      .catch((e) => {
        if (alive) R(String(e));
      });
    return () => {
      alive = false;
      engine.close();
    };
  }, [fen, on, depth, skill]);
  return { ev: ev?.fen === fen ? ev : null, err };
}
