# Shinykitt: what Thomas does with it, and the tests built from it

Each workflow below is a test in `tests/workflows.cjs`, run in WebKit at iPhone size against the copy
being deployed (`scripts/deploy.sh staging|prod`). Every test starts in a fresh browser with its own
test profile ("TEST Emerald", TID 12345 / SID 54321), never Thomas's own data, which lives only on his phone.

1. **Open the app.** It opens on Setup when there's no profile, the engine loads, and the very bottom
   shows `SHINYKITT <version>`, with `· STAGING` on staging only.
2. **Make a profile.** Add the test profile on Setup; the chip at the top shows it, and it's still
   there after reopening the app (saved on the device).
3. **Search.** With the test profile, Search runs PokéFinder's engine and says how many matches it found
   (or that there are none), with no error.
4. **Find my Secret ID.** Ruby Groudon's known spread (Naive, IVs 17/19/20/18/3/2) gives PID E97E0000,
   the same answer as PokéFinder's own test data.
5. **Works offline.** After one online visit the app reopens with no connection: the page, the engine
   and a search all work from the phone's saved copy.
6. **Bring profiles over from the GitHub Pages copy.** An import link made by the old copy (`#import=`)
   adds the profile with its calibration, both pasted into the Import box and opened as a link.
7. **Full backup and restore.** "Copy full backup" makes a `#backup=` link that, pasted on another phone,
   brings back the profiles, calibration, attempts log, TID/SID hunt calibration and target. Importing the
   same backup twice adds nothing twice.
