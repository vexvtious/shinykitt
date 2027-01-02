# Shinykitt: what Thomas does with it, and the tests built from it

Each workflow below is a test in `tests/workflows.cjs`, run in WebKit at iPhone size against the new copy
before it goes live (`scripts/deploy.sh`). Every test starts in a fresh browser with its own test profile
("TEST Emerald", TID 12345 / SID 54321) and its own throwaway server with an empty marks folder, never
Thomas's own data (his phone, and his marks in /home/claude/projects/shinykitt-data).

1. **Open the app.** It opens on Setup when there's no profile, the engine loads, and the very bottom
   shows `SHINYKITT <version>`.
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
20. **Marks reach blackbird**: TARGET LINE and MARK CAUGHT on Giratina reach blackbird, Setup says "saved on blackbird too", and the read-only summary for Claude shows the catch.
21. **Another phone**: a second phone opens the Dex and sees the first phone's lines (1/3); it clears Spinda, and the first phone loses Spinda too (1/2).
22. **Offline marks**: with no connection two marks save, survive reopening, show "2 changes saved on this phone, waiting for blackbird", and reach blackbird once the connection is back.
23. **Slow blackbird**: with blackbird answering 3 s late, a mark made while a sync is on its way isn't undone by the older answer, and both marks end up on blackbird.
24. **Overlapping syncs**: two open copies and another phone change three different lines at the same moment; blackbird and the phone end with all six lines.
25. **First sync with old catches**: blackbird has two old catches (Mew, Giratina); a phone from 0.13.1 with Giratina targeted (with a note) and Spinda targeted syncs for the first time. Giratina ends caught and targeted with the phone's note, Spinda stays targeted, Mew comes in: 2/3 on the phone and on blackbird.
26. **Blackbird refuses**: when blackbird errors, the mark still saves on the phone with no "Couldn't save", Setup says it's waiting, and it goes up once blackbird answers.
27. **HUNT target** (desktop): with a TEST Emerald profile, a new hunt fills in its TID; Lugia, Bold, 27/30/31/31/26/31 finds the spread with seed 2A91 → 72,393 first; USE saves the hunt at step 2 with the painting timer PRE 5.000 s + PAINTING 182.665 s + SWEET SCENT 41.907 s, still there after reopening.
28. **HUNT timer**: START runs PRE then PAINTING, the button says STOP, and stopping says STOPPED.
29. **HUNT check**: a Golbat from seed 2A8F (2 early) sets the painting calibration to +34 ms and goes back to the painting; one from 2A91 marks the seed hit and moves to the Battle Record.
30. **HUNT catch**: with a 3,000 wait, Thomas's first Lugia (Relaxed, Lv 70, 236 147 223 145 225 158) is found at 73,045 (+652) and the wait becomes 2,348 (record 70,045); the target's own stats mark the hunt caught and the Lugia line caught in the Dex.
31. **HUNT import**: a `#hunts=` link in the Import box adds two TEST hunts; pasting it again adds nothing twice; Tools lists them.
32. **Hunts on blackbird**: a hunt reaches blackbird and its summary for Claude; another computer lists it; its delete reaches blackbird and the first copy.
33. **Hunts offline**: a changed painting calibration saves with no connection, survives reopening, says "1 change saved on this phone, waiting for blackbird", and goes up once the connection is back.
34. **Hunts slow and overlapping**: with blackbird 3 s slow, a change made while a sync is on its way is kept; two open copies changing two hunts at once keep both; all three changes end on blackbird.
35. **Hunts in the backup**: a full backup restores the hunts and the Emerald profile on another computer.
36. **HUNT progress**: every target shows its step and Bank check (Lugia passes, Deoxys doesn't, Latias unsure), 1 of 4 caught; natures in Japanese, then English; a target opens its Tools at step 7, with the timer and the finder side by side; Space starts and stops the timer; nothing scrolls sideways.
37. **Two windows on one hunt**: a pre-timer changed in one window shows in the other; a calibration changed in the other keeps that pre-timer; a window showing old numbers saves only the box you changed.
