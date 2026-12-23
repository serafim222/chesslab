// Local, developer/user-invoked fallback where a browser blocks CORS; no proxy or account.
import { sync } from "../app/importer.js";
import { writeFile } from "node:fs/promises";
const [provider, name, limit = "20", out = "chesslab-import.pgn"] =
  process.argv.slice(2);
if (
  !["Chess.com", "Lichess"].includes(provider) ||
  !name ||
  !Number.isInteger(+limit) ||
  +limit < 1 ||
  +limit > 100
) {
  console.error(
    "node scripts/sync.mjs Chess.com|Lichess username [1–100] [new-output.pgn]",
  );
  process.exit(2);
}
try {
  const { games, skipped } = await sync(provider, name, +limit);
  if (!games.length) throw Error("No finished standard games received");
  await writeFile(out, games.map((x) => x.pgn).join("\n\n"), { flag: "wx" });
  console.log(games.length + " genuine PGNs; skipped " + skipped + "; " + out);
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
}
