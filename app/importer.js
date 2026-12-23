import { makeGame, pgns } from "./core.js";
const cooldown = new Map();
const get = async (url, accept, signal) => {
  const host = new URL(url).host;
  if ((cooldown.get(host) || 0) > Date.now())
    throw Error(
      "HTTP 429: wait " +
        Math.ceil((cooldown.get(host) - Date.now()) / 1000) +
        " s",
    );
  for (let i = 0; i < 2; i++) {
    let r;
    try {
      r = await fetch(url, {
        headers: { Accept: accept },
        signal: signal || AbortSignal.timeout(30000),
      });
    } catch (e) {
      if (signal?.aborted || i === 1) throw e;
      await new Promise((ok) => setTimeout(ok, 1500));
      continue;
    }
    if (r.ok) return r;
    if (r.status === 429) {
      const h = r.headers.get("Retry-After"),
        delay =
          h && /^\d+$/.test(h)
            ? Number(h) * 1000
            : h
              ? Math.max(60000, Date.parse(h) - Date.now())
              : 60000;
      cooldown.set(
        host,
        Date.now() + (Number.isFinite(delay) ? Math.max(delay, 60000) : 60000),
      );
      throw Error(
        "HTTP 429 · Retry-After: " + (h || "60") + "; no further requests",
      );
    }
    if (i === 0 && [502, 503, 504].includes(r.status)) {
      await new Promise((ok) => setTimeout(ok, 1500));
      continue;
    }
    throw Error("HTTP " + r.status);
  }
  throw Error("Network unavailable");
};
export async function sync(
  provider,
  name,
  limit = 20,
  signal,
  onUpdate = () => {},
) {
  name = name.trim();
  if (!/^[\w-]{2,40}$/u.test(name)) throw Error("Invalid username");
  const games = [];
  let skipped = 0;
  const add = async (pgn, extra) => {
    try {
      const g = await makeGame(pgn, provider, name, extra);
      if (!["1-0", "0-1", "1/2-1/2"].includes(g.result)) {
        skipped++;
        return;
      }
      games.push(g);
    } catch {
      skipped++;
    }
  };
  if (provider === "Chess.com") {
    const base =
      "https://api.chess.com/pub/player/" +
      encodeURIComponent(name.toLowerCase()) +
      "/games/";
    const { archives } = await (
      await get(base + "archives", "application/json", signal)
    ).json();
    for (const url of [...archives].reverse()) {
      if (!url.toLowerCase().startsWith(base) || !/\/\d{4}\/\d{2}$/.test(url))
        continue;
      const data = await (await get(url, "application/json", signal)).json();
      for (const g of [...data.games].reverse()) {
        if (g.rules !== "chess" || !g.pgn) continue;
        await add(g.pgn, { externalId: g.url, speed: g.time_class });
        if (games.length >= limit) break;
      }
      onUpdate(games.length);
      if (games.length >= limit) break;
    }
  } else {
    const url =
      "https://lichess.org/api/games/user/" +
      encodeURIComponent(name) +
      "?max=" +
      Math.min(300, limit * 2) +
      "&moves=true&clocks=false&evals=false&opening=true&ongoing=false&finished=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence";
    const text = await (
      await get(url, "application/x-chess-pgn", signal)
    ).text();
    for (const p of pgns(text)) {
      if (/\[Variant "(?!Standard"|Chess")/i.test(p)) continue;
      await add(p, {
        externalId: p.match(
          /\[Site "(https:\/\/lichess\.org\/[a-zA-Z0-9]+)"/,
        )?.[1],
      });
      if (games.length >= limit) break;
    }
    onUpdate(games.length);
  }
  return { games, skipped };
}
