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
8. **Open the Dex.** With test lines (Giratina and Spinda lines targeted, Mew line caught) the Dex shows the
   Bank countdown, `1/3`, Giratina and Spinda under TO DO, Mew under CAUGHT, and all 807 under ALL.
9. **Bring the Shinydex lines over.** A `#dex=` link pasted into the Import box adds the lines; pasting it again
   adds nothing twice.
10. **Target and catch a line.** TARGET LINE and MARK CAUGHT on Giratina save, with the date, and are still
    there after reopening the app.
11. **Slow saves.** A note typed slowly is kept when you leave the entry before the save timer ends, and a ball
    typed just before the phone locks is kept too.
12. **Overlapping saves.** Seven quick taps on TARGET LINE end targeted, and two copies of the app open at once,
    each changing a different line at the same moment, keep both lines and all the others.
13. **Offline saves.** With no connection the Dex opens, a change saves, and it's still there after reopening.
14. **A refused save.** If the phone won't save, the Dex says "Couldn't save".
15. **Hunt it.** With a TEST Platinum profile, Giratina's HUNT IN PLATINUM opens Search with the FROM DEX
    banner and Giratina picked, and the search runs.
16. **Got it.** With Giratina as the Timer target, GOT IT marks the Giratina line caught in Platinum, logs it,
    and the button goes away.
17. **Backup carries the Dex.** A full backup pasted on another phone brings the Dex lines with it.
18. **Dex sprites draw**: an entry (#1, #248, #493, #649, #807) shows its big normal and shiny sprites, with no "not saved yet" note, and the icon sheet loads. Fails if the sprites aren't on the copy.
19. **Fits the screen**: on iPhone SE and iPhone 13, every screen (Dex list, filters open, an entry's three tabs, games, Search, Timer, Log, Setup with everything open) stays inside the phone: no sideways or downward page scroll, tabs and version line visible, nothing sticking out of the green screen, and nothing drawing over its frame when scrolled halfway.
