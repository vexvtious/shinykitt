# Changelog: Shinykitt

Newest first. Dates are Toronto time. Versions before 0.12.0 had only a cache number (v1 to v11) in `docs/sw.js`.

## 0.15.0 (2027-01-01, waiting for Thomas's "ship it")
- New: **HUNT**, a whole Emerald static hunt in one place (Thomas's ask: "consolidate all of this, so that I don't have to keep referencing 3-4 different tools"). It stands in for Ten Lines (Searcher, Initial Seed, Calibration, IV calculator), Eon Timer's Gen 3 tab and the PokeTargets sheet, in the order of retailrng.com's Emerald "perfect static" guide, which is how Thomas hunts.
- **Progress** lists every target with its spread, painting seed and advance, which of the seven steps it's on, and whether a catch from a Japanese Emerald passes into Pokémon Bank (and on to HOME), with the reason: Deoxys doesn't (the Aurora Ticket was never given out for Japanese Emerald), Lugia and Ho-Oh do (the Mystic Ticket was given out in Japan), Mew does (Faraway Island was a Japanese event), the Lv 50 Latios and Latias are marked unsure (Eon Ticket), in-game encounters pass. It also counts the days to Bank closing. Pick a target to open its tools.
- **Tools**, step by step: 1 pick a target (species, Static 1 or Static 4, nature, IV ranges, shiny for your TID/SID; every spread that fits, then its painting seeds quickest first, or type a seed and advance you already have); 2 the painting timer (pre-timer, the seed's frames plus calibration, then the Sweet Scent wait); 3 check the seed from a Victory Road 1F Sweet Scent (Pokémon, nature, level, stats; Wild 1, 2 and 4), which fixes the painting calibration when you miss; 4 the Battle Record; 5 find your place (open the record, wait, Sweet Scent, less the ~260 Sweet Scent delay); 6 get close (a new record about 2,000 short, in chunks if it's long); 7 catch it (open the record, wait, press), where the nature and stats of what you got find the advance you hit and fix the wait (hit 73,045 with a 3,000 wait makes it 2,348, as on Jan 1). A Static 4 match is shown as such. The exact target marks the hunt caught and its line caught in the Dex.
- Natures show the way a Japanese cartridge shows them (kana and romaji, with the English name), from the sheet's "Japanese Natures" tab; English is one switch away.
- Made for a computer (Thomas, Jan 1: "I'll be running this primarily on computer"): on a wide window the page widens, the timer sits beside its "what did I hit" finder, Progress shows two columns, and Space starts and stops the timer.
- The maths (docs/em-rng.js, plain JavaScript) reproduces every finished Emerald row of the sheet (Groudon, Kyogre, Rayquaza, Latios, Latias) and the Lugia and Ho-Oh targets, finds the same four painting seeds for the Lugia spread as the chat did (2A91 at 72,393 first), finds each of Thomas's six Lugia results at the advance he hit, and matches PokéFinder (the engine) on Victory Road 1F wild and Static 4. Base stats, gender ratios and the Victory Road 1F slots come from PokéFinder Core (docs/em-data.js).
- Saving: each hunt is saved on its own (two open copies never undo each other's other hunts), goes into the full backup, and is kept on blackbird too (hunts.json beside the Dex marks, `/api/hunts`, newest change per hunt wins, deletes reach every copy), with a read-only summary for Claude at `/api/hunts/summary.txt`. The nightly backup now copies hunts.json as well.
- Import box: takes `#hunts=` links. Thomas's targets from the sheet (Lugia at step 7 with today's tries, Ho-Oh at step 6 from the Lugia record, Latios and Latias, and the caught Groudon, Kyogre and Rayquaza) and an "Emerald (JPN)" profile with his sheet's TID and SID come as one backup link kept outside the repo. The repo is public, so his IDs are never in it.
- Two windows on the same hunt: each box saves only its own value into the newest stored hunt, and a window redraws when another one changes the hunt (once you leave the box you're typing in), so a window showing older numbers can't put them back. Found by the blackbird check run.
- Tests: unit tests for the maths (against the sheet, his hits and PokéFinder), the saving and sync (offline, slow, overlapping, another phone, refused), the hunts store (four writers at once), the API and the backup; 11 new workflow tests (27 to 37) in a desktop-sized window.

## 0.14.0 (2027-01-01, waiting for Thomas's "ship it")
- New: **your Dex marks are saved on blackbird too** (Thomas's ask: "Can we make it so that it's actually shared with the server?"). The phone still saves every mark first, so the Dex works the same with no connection. Whenever the app is open with the tunnel on, changed lines go to blackbird and anything newer comes back, line by line (the newest change to a line wins, so two phones or two open copies never undo each other's other lines). A cleared line clears everywhere.
- The first sync from a phone merges gently: for a line both sides have, the newer record stays and fills in anything it's missing from the other, above all a catch. That's how Thomas's 9 catches from the old Bank Run Shinydex (Mew, Smeargle, Ralts, Kyogre, Groudon, Rayquaza, Chikorita, Cyndaquil, Totodile) join his 79 new target lines without losing either. They go on blackbird with `scripts/dex-import.py --only-caught` (one time).
- Setup > About says where the marks stand: saved on blackbird too (with the last sync time), or how many changes are waiting for the tunnel. Copy for Claude adds the same line.
- Claude can read the marks without a paste: `GET /api/dex/summary.txt` on blackbird (read-only, the Dex part of Copy for Claude), or `/home/claude/projects/shinykitt-data/dex.json`.
- Nightly backup: `scripts/nightly-backup.sh` copies the marks to /mnt/storage/backups/claude/shinykitt every night at 11:55 PM (crontab of claude), keeping 60 nights.
- Server: `serve.py --data` adds `/api/dex` (GET, and POST from the app only: it must send the app's own header, which another site can't, with a 1 MB cap). The marks file is replaced whole on every change, under a lock, so it's never half-written.
- One copy: staging is retired (Thomas, Dec 31: "Retire them"). `scripts/deploy.sh` now takes no copy name; it runs the workflow tests on the new copy first, each on a throwaway server with its own empty marks folder (never Thomas's marks), and only then swaps it in and restarts the service if the server code changed. Ports 8459 and 8807 are free.
- Tests: 7 new workflow tests (20 to 26: marks reach blackbird, another phone, offline, slow, overlapping, first sync with old catches, blackbird refusing) and unit tests for the merge rules, four writers at once, the import, the backup and the phone's sync code against a real server.

## 0.13.1 (2026-12-31, live Dec 31 on :8458)
- Live Dec 31 2026 as build 0.13.1-prod-20261231171241: 14 unit tests and 19/19 workflows passed on the live copy. Sprites and cries checked by SHA-256 from the hub file and copied into /home/claude/projects/shinykitt-assets.
- Fixed: long screens (Setup, a long Dex list) no longer draw over the black frame at the bottom and top of the green screen. The frame is now a real border on a wrapper (#lcd-wrap) instead of a shadow on the scrolling screen, which content painted over.
- Fixed: the Dex's big sprites and cries now reach blackbird. They come from a file in the hub (scripts/get-assets.sh), checked by SHA-256, and never go on GitHub. deploy.sh copies them into the live copy.
- Tests: 18 checks that an entry's big normal and shiny sprites actually draw (five Pokémon across the eras) and that the icon sheet loads; it used to be fine with the sprites missing. 19 checks every screen on iPhone SE and iPhone 13: nothing wider or taller than the phone, the tabs and version line on screen, nothing sticking out sideways, and nothing drawing over the frame when a screen is scrolled.
- One copy from now on: internal apps keep one environment (Thomas, Dec 31), so this goes straight to the live copy at :8458 once every test passes there.

## 0.13.0 (2026-12-31, live Dec 31 on :8458; 0.12.0 never shipped on its own)
- New: **the Dex** (Thomas's ask: "The tracker should be merged into ShinyKitt."). The Bank Run Shinydex now lives in Shinykitt as the first tab: all 807 Pokémon from Gens 1 to 7, one shiny per evolution line, where each one is in your ten games and its best shiny route there, the Bank countdown, and your lines-done count.
- Dex list: TO DO, CAUGHT and ALL at the top; game, search, generation, Cute Charm, suggested and RNG filters under More filters; one tile per species or per line; GAMES shows the path to HOME and each game's verdict, methods, tools and guides.
- Dex entry: normal and shiny sprites side by side (front and back, five sprite eras), the cry, the best route, TARGET LINE and MARK CAUGHT, and PLAN, WHERE and INFO tabs, including the special routes and the Channel Jirachi spreads.
- New: **Hunt it**. An entry's red button opens Search on that Pokémon with your profile for the game (Emerald, Ruby, Diamond, Platinum or HeartGold), with a FROM DEX banner. With no profile for that game it takes you to Setup.
- New: **Got it** on the Timer. When the target is a Dex Pokémon, one press marks its line caught (game and date filled in) and logs the catch.
- Your Dex lines are saved on this phone, go into the full backup link, and come in from the old Shinydex page through the Import box (a `#dex=` link). Copy for Claude now adds your caught and still-to-catch lines.
- Saving: each save changes only its own line, so two open copies never undo each other; notes save 0.6 s after typing stops, and straight away when you leave the entry or the app goes to the background; if the phone refuses to save, it says so.
- Offline: the Dex data and icons are part of the offline copy. The big sprite sheets and cries (about 18 MB) stay on blackbird, out of GitHub (`scripts/get-assets.sh` fetches and checks them; `deploy.sh` copies them in), and save to the phone as you open entries or all at once from GAMES. They keep their own cache, so updates don't make you download them again.
- Left out from the Shinydex: the dated October plan on its GAMES screen, since those dates have passed.
- Tests: 10 new workflow tests (8 to 17 in tests/WORKFLOWS.md), including slow, overlapping and offline saves and a refused save, plus unit tests for the data, the saving code and the server.

## 0.12.0 (2026-12-31, on staging first)
- Moving to blackbird (Thomas's ask: "Can we move ShinyKitt over to blackbird?"): prod at https://10.66.66.1:8458 and staging at https://10.66.66.1:8459, over the WireGuard tunnel only, as the claude user's own services (127.0.0.1:8806 and 8807). The GitHub Pages copy stays up until Thomas says otherwise.
- New: **Copy full backup** makes a link that carries everything this phone keeps: profiles with their calibration, the attempts log, the TID/SID hunt calibration, the target and your last choices. Paste it into the new **Import** box on Setup (or open it) to bring it all back; importing the same backup twice adds nothing twice, and it never overwrites what's already there except the profiles it names.
- New: the **Import** box takes the old import links too, so profiles made on the GitHub Pages copy come over even inside the Home Screen app, where you can't open a link.
- New: the version is shown at the very bottom of the page, with STAGING on the staging copy (also in gold at the top).
- Changed: the version lives in one place, `VERSION`. `scripts/deploy.sh` writes it into the app and the offline cache name, with the copy and the time, so every deploy reaches installed phones on their next online launch.
- Setup: `serve.py` (static, 127.0.0.1 only, WebAssembly sent as application/wasm), `ports.env`, two user services, `scripts/deploy.sh staging|prod`. No data is kept on blackbird, so there's no nightly backup.
- Tests: unit tests (ports, version, offline file list, server) and 7 workflow tests in WebKit at iPhone size (tests/WORKFLOWS.md), including offline use and carrying data over.

## v11 (2026-10-19)
- ID hunt: a visible Flip delay checkbox.
- Timer beeps: the last beep is no longer cut off, and beeps land on the boundary.
- Gen 4 timing avoids :59 boot times; the TID lookup follows the real clock across minute and hour rollovers.
- ID hunt lookup explains a far miss and searches wider.
- Tap a result to go straight to the timer; one-tap calibration.
- Gen 4 TID/SID picker: Cute Charm IDs, a target TID or SID, and making a PID shiny.

## 2026-10-12
- Channel Jirachi spread search; the engine returns errors instead of stopping.
- Gen 3 wild search and "find what I hit".
- Emerald Battle Record mode and painting seed comparison.
- Profiles: custom starting seed, notes, and import links.
- v0.1: offline Gen 3/4 RNG search and timer on GitHub Pages.
