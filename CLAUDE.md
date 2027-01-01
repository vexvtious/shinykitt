# Shinykitt: notes for Claude

- Owner: Thomas (GitHub `vexvtious`). He's new to RNG. Explain in plain words.
- Purpose: offline phone tool (PWA in `docs/`, served from blackbird over the tunnel at :8458, one copy (staging retired in 0.14.0); the GitHub Pages copy on `main` stays until Thomas retires it) + Claude-side command-line copy of the same engine, for retail Gen 3/4 shiny RNG before Pokémon Bank closes (Feb 25, 2027).
- Engine = PokéFinder Core (submodule, GPL-3.0) + `engine/kit.cpp` bindings. Keep the browser and CLI on the same `kitCall` API so results always agree.
- Building here: needs Python 3.14 (`uv python install 3.14`), `g++-14`, CMake ≥3.31 (`pip install cmake`), emsdk for WASM. See README.
- Before publishing an engine change, re-run PokéFinder's Gen 3/4 tests (Qt-free harness: shim QTest macros, link test .cpp files against the Core) and confirm 0 failures.
- The blackbird work lives on branch `blackbird` until Pages is retired; `main` is what GitHub Pages serves, so don't push to `main` without Thomas's word.
- When changing `docs/`, bump `VERSION` (the one place), add a CHANGELOG.md entry and run the unit tests; `scripts/deploy.sh` runs the workflow tests on the new copy (throwaway servers, test marks) before it goes live, and only on his "ship it".
- Dex marks on blackbird (0.14.0): `dexsync.py` + `serve.py --data /home/claude/projects/shinykitt-data`; phone side `docs/dex-store.js` (outbox `sk.dex.out`) and `docs/dex-sync.js`. Never run tests or scripts against that folder except `scripts/dex-import.py` when Thomas asks. To read his marks: `curl -s http://127.0.0.1:8806/api/dex/summary.txt`.
- To answer "find me a frame/seed" requests, build `engine` natively and run `./build/kit <fn> '<json>'`. Tell Thomas the same numbers should appear in the app.
- The Dex (0.13.0) is the old Bank Run Shinydex tracker: `docs/dex.js` (screen), `docs/dex-data.js` (hand-vetted game data, Oct 2026), `docs/dex-store.js` (saving, `sk.dex.lines`, one record per evolution chain number), `docs/dex/species.json` and `docs/dex/icons.png`. Sprite sheets and cries are not in git: `scripts/get-assets.sh` puts them in /home/claude/projects/shinykitt-assets and `deploy.sh` copies them in. Never change a species' chain number: saved lines are keyed on it.
