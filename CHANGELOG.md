# Changelog: Shinykitt

Newest first. Dates are Toronto time. Versions before 0.12.0 had only a cache number (v1 to v11) in `docs/sw.js`.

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
