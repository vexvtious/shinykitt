# Shinykitt

An offline-capable RNG search and timer for retail shiny hunting in **Gen 3** (Emerald, Ruby, Sapphire) and **Gen 4** (Diamond, Pearl, Platinum, HeartGold, SoulSilver).

**Use it:** on blackbird over the WireGuard tunnel at https://10.66.66.1:8458. The old copy at https://vexvtious.github.io/shinykitt/ stays up until Thomas retires it. Open it once while online with the tunnel on, then *Share → Add to Home Screen*. After that it works in airplane mode and away from home with the tunnel off.

Profiles and attempts are saved per address, so a new address starts empty: on the old copy use **Copy import link** (or **Copy full backup** once it has one), then paste it into **Import** on Setup in the new one.

## What it does

- **HUNT (Emerald):** a whole static hunt in one place, following retailrng.com's Emerald perfect static method: PROGRESS (every target, its step, and whether a Japanese Emerald catch passes into Pokémon Bank) and TOOLS (target and painting seed search, painting timer, Sweet Scent seed check on Victory Road 1F, Battle Record, finding your place, getting close, the last Battle Record manip, with calibration from the nature, level and stats of what you got). Made for a computer: Space starts and stops the timer. Its maths is `docs/em-rng.js`, checked against Thomas's PokeTargets sheet and PokéFinder (`tests/em_rng_test.mjs`).
- **Search:** finds shiny (or filtered) frames for static encounters, gifts, starters, legends and roamers, plus **Gen 3 wild** (grass and caves, surfing, fishing including Feebas tiles, Rock Smash) across Wild 1/2/4 with Synchronize or Cute Charm leads. Emerald uses its fixed seed 0; dead-battery Ruby and Sapphire use 5A0. Gen 4 searches every retail-reachable seed in a delay window and gives you the boot date, time and delay.
- **Timer:** a two-phase timer with beeps, flashes and vibration, using EonTimer's maths for GBA, DS Lite GBA slot and DS. It adjusts its own calibration from what you actually hit.
- **Battle Record mode (Emerald):** search from your record's seed and advance; the timer counts only the wait after the record and calibrates as an offset in advances. **Compare painting seeds** ranks your painting seeds for a target.
- **Find what I hit:** enter the nature and IVs you got and it finds the advance (Gen 3) or delay and second (Gen 4) you actually hit, ready to apply to calibration.
- **Pick my TID/SID (Gen 4 new save):** finds Trainer ID / Secret ID pairs you can hit when starting a new DPPt or HGSS save: Cute Charm IDs (up to 8 shiny natures for opposite-gender wild Pokémon with a Cute Charm lead), a specific TID or SID, or an ID that makes one PID shiny. Picks the boot time, runs the timer with its own calibration, looks up what you hit from the TID on your Trainer Card (and the SID that came with it), handles the odd/even delay with an extra letter-case switch, and saves the result as a profile.
- **Find my Secret ID:** enter a caught Pokémon's IVs and nature to get its PID and every Secret ID that would make it shiny.
- **Copy for Claude:** copies your profile, target, calibration and recent attempts as text to paste into a chat.

Everything runs on your phone. Profiles and attempts are saved on the device only. **Copy full backup** puts all of it in one link to keep somewhere safe.

## The Dex

The first tab is the shiny tracker that used to be the Bank Run Shinydex page: every Pokémon from Gens 1 to 7,
one shiny per evolution line, where each one is in your ten games and the best shiny route there. Your target
lines and catches are saved on the phone (and in the full backup link), and on blackbird too whenever the tunnel is on (0.14.0). **Hunt it** on an entry opens Search on
that Pokémon; **Got it** on the Timer marks the line caught.

The big sprite sheets and cries (about 18 MB) are not in this repo. On blackbird, `scripts/get-assets.sh` downloads
them once from this repo's `dex-assets-1` release, checks the SHA-256, and unpacks them to
`/home/claude/projects/shinykitt-assets`; `scripts/deploy.sh` copies them into each copy it deploys. Without them
the Dex still works, with icons only.

## On blackbird

| Copy | Tunnel (Caddy) | Local |
|---|---|---|
| Prod | https://10.66.66.1:8458 | 127.0.0.1:8806 |

Personal use only: blackbird over the WireGuard tunnel, never public. Ports live in `ports.env` and the version in `VERSION` (one place each). Keeps the Dex marks on blackbird in /home/claude/projects/shinykitt-data/dex.json (0.14.0) and the HUNT tab's hunts beside them in hunts.json (0.15.0), backed up nightly to /mnt/storage/backups/claude/shinykitt by `scripts/nightly-backup.sh` (crontab of claude: `55 23 * * * /home/claude/projects/shinykitt/scripts/nightly-backup.sh >> /home/claude/projects/shinykitt-data/backup.log 2>&1`). Read them with `curl -s http://127.0.0.1:8806/api/dex/summary.txt` and `curl -s http://127.0.0.1:8806/api/hunts/summary.txt`.

- `serve.py`: static server for one copy, 127.0.0.1 only, GET and HEAD, no listings, no dotfiles, WebAssembly as application/wasm.
- `scripts/deploy.sh`: unit tests, build the new copy, run the workflow tests (`tests/WORKFLOWS.md`) on it with throwaway servers and test marks, then swap it in, restart the service if the server code or unit changed, and check it answers (or put the last copy back). Only after Thomas says "ship it".
- `scripts/dex-import.py`: brings `#dex=` lines into the marks on blackbird, filling in catches (used once for the old Shinydex catches).
- `systemd/user/shinykitt-prod.service`: the claude user's own service (one copy since 0.14.0; staging retired).
- The Caddy site is in blackbird-scripts (`caddy/prod.caddy`).

Setup, as claude in ~/projects/shinykitt: `systemctl --user enable shinykitt-prod`, then after "ship it" `PW_NODE_PATH=<playwright folder> scripts/deploy.sh` (it puts the unit in ~/.config/systemd/user itself).

Retiring: the Core's teardown checklist (stop and remove both services, take both sites out of Caddy, free the ports, archive the repo, mark it retired on the map).

## How it's built

| Path | What |
|---|---|
| `third_party/PokeFinder` | [PokéFinder](https://github.com/Admiral-Fish/PokeFinder), pinned as a git submodule. Only its `Core` library is used (no Qt). |
| `engine/kit.cpp` | JSON-in/JSON-out bindings over PokéFinder Core, shared by the browser and the command line |
| `engine/wasm.cpp`, `engine/cli.cpp` | WebAssembly entry point (`docs/engine/pf.js` + `pf.wasm`) and a native CLI (`kit`) |
| `docs/` | The web app: `index.html`, `app.js`, `worker.js` (engine off the main thread), `sw.js` (offline cache), `version.js` (written on deploy) |

### Rebuilding the engine

Requirements: CMake ≥ 3.31, a C++23 compiler (GCC 14 / recent Clang), **Python 3.14** (PokéFinder's resource scripts use `compression.zstd`), and [Emscripten](https://emscripten.org) for the web build.

```sh
git submodule update --init --recursive
# Native CLI (for testing and command-line searches)
cmake -S engine -B build -DPython3_EXECUTABLE=$(which python3.14) && cmake --build build -j
./build/kit gen3Static '{"game":"emerald","tid":12345,"sid":54321,"category":5,"index":7,"shinyOnly":true,"maxAdvances":60000}'
# WebAssembly (writes docs/engine/pf.js and pf.wasm)
emcmake cmake -S engine -B build-wasm -DPython3_EXECUTABLE=$(which python3.14) && cmake --build build-wasm -j
```

After changing anything in `docs/`, bump `VERSION` and add a changelog entry; `scripts/deploy.sh` stamps the offline cache so installed copies update.

### Engine functions

`listStatic`, `gen3Static`, `wild3Species`, `gen3Wild`, `gen4Static`, `gen4Search`, `gen4SeedTimes`, `gen4Hit`, `gen4IDSearch`, `gen4IDHit`, `findSID`, `channelJirachi`, `version`. Each takes one JSON object; see `engine/kit.cpp`.

### Verification

PokéFinder Core was built from this pinned commit and checked against PokéFinder's own Gen 3 and Gen 4 test suites: 227 cases, 14,955 checks, 0 failures. The bindings reproduce the test data, for example Ruby Groudon on seed 0 (Method 4) giving PID `E97E0000` with IVs 17/19/20/18/3/2.

Gen 4 TID/SID: every row of PokéFinder's `id4.json` test data (181 seeds) and 300 random seeds match an independent textbook MT19937 (TID/SID = second output, low/high halves), and Cute Charm shiny natures are rechecked against the Gen 4 shiny rule.

Channel Jirachi spreads are also replayed independently against PKHeX's legality algorithm (menu pattern, accept rolls, SID, the PID shiny-lock quirk, berry, game, OT gender, IVs): 2,000 spreads, 0 mismatches.

## Not covered yet

Wishmaker Jirachi, Gen 3 eggs, live-battery Ruby/Sapphire seeds, timing a new Battle Video or a painting reseed, Gen 4 wild/eggs (the Cute Charm ID works without them: the shiny boost needs no RNG for the encounter), Gen 5 (Black 2), and Gen 7 (3DSRNGTool is still the tool for Ultra Sun).

## Licences and credits

- Shinykitt is licensed under the **GNU GPL v3** (see `LICENSE`), as required by PokéFinder.
- **PokéFinder** © Admiral_Fish, bumba, EzPzStreamz and contributors (GPL-3.0).
- Timer maths follow **EonTimer** © DasAmpharos (MIT).
- Fonts: **VT323** and **Press Start 2P** (SIL Open Font License 1.1), bundled for offline use.
- Pokémon is © Nintendo / Creatures / GAME FREAK. This is an unofficial fan tool.
