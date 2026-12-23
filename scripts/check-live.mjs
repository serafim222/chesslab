import { sync } from "../app/importer.js";
import { appendFile } from "node:fs/promises";
const cases = [
  ["Chess.com", process.env.CHESSCOM_USER || "hikaru"],
  ["Lichess", process.env.LICHESS_USER || "arctrect"],
];
let bad = false,
  lines = [
    "## Public API check",
    "",
    "Sample: up to ten finished standard games per profile. No PGNs or private credentials are saved.",
    "",
  ];
for (const [provider, user] of cases)
  try {
    const a = await sync(provider, user, 10);
    const distinct = new Set(a.games.map((g) => g.id));
    const good =
      distinct.size >= 10 && a.games.every((g) => g.color && g.plies > 0);
    bad ||= !good;
    lines.push(
      provider +
        ": " +
        (good ? "PASS" : "INSUFFICIENT SAMPLE") +
        " · " +
        distinct.size +
        " distinct games, colors known: " +
        a.games.filter((g) => g.color).length,
    );
  } catch (e) {
    bad = true;
    lines.push(provider + ": BLOCKED · " + String(e));
  }
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY)
  await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n"));
if (bad) process.exitCode = 1;
