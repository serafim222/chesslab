import { readdir, mkdir, copyFile, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const require = createRequire(import.meta.url),
  root = dirname(require.resolve("stockfish/package.json")),
  src = join(root, "src");
const names = (await readdir(src)).filter((x) =>
  /^stockfish.*lite-single.*\.js$/.test(x),
);
if (names.length !== 1 || names[0] !== "stockfish-17.1-lite-single-03e3232.js")
  throw Error("Stockfish package mismatch");
await mkdir("public/engine", { recursive: true });
for (const name of [names[0], names[0].replace(/\.js$/, ".wasm")]) {
  if (!(await stat(join(src, name))).size) throw Error("Empty engine asset");
  await copyFile(join(src, name), "public/engine/" + name);
}
await mkdir("public/licenses", { recursive: true });
await copyFile(
  join(root, "Copying.txt"),
  "public/licenses/Stockfish-GPL-3.txt",
);
for (const pkg of ["react", "react-dom", "scheduler", "chess.js"])
  await copyFile(
    "node_modules/" + pkg + "/LICENSE",
    "public/licenses/" + pkg + ".txt",
  );
await writeFile(
  "public/licenses/NOTICE.txt",
  `ChessLab 2.0. All listed components are distributed unmodified with their own licenses.
Stockfish.js 17.1 lite single-thread: JS and WASM from npm stockfish@17.1.0.
Copyright Stockfish authors, Chess.com LLC and contributors. GPL version 3.
Corresponding source, build scripts and instructions (exact release):
https://github.com/nmrugg/stockfish.js/tree/602fd7e1a571a2be71f242942db90483731f2a1f
https://github.com/nmrugg/stockfish.js/archive/602fd7e1a571a2be71f242942db90483731f2a1f.tar.gz
Available at no charge beside this notice: /engine-source/ (see source index in repo or source-offer.txt)
Matching npm distribution: https://registry.npmjs.org/stockfish/-/stockfish-17.1.0.tgz
Stockfish engine: https://github.com/official-stockfish/Stockfish
Stockfish.js header identifies network by Linmiao Xu; see exact source build instructions.
React 18.3.1, React DOM 18.3.1, Scheduler 0.23.2: MIT. chess.js 1.4.0: BSD-2-Clause.
Full license texts adjacent. Puzzle and opening data: Lichess CC0, see data/PUZZLES-SOURCE.md.
Opening source: https://github.com/lichess-org/chess-openings/tree/48a8c0e733facfdc9a3723fe882e51ec28014074.
No Chessigma code or graphics used; chess symbols are browser/system font characters.
`.replace(
    "Available at no charge beside this notice: /engine-source/ (see source index in repo or source-offer.txt)\n",
    "",
  ),
);
