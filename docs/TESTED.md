# What 1.x has been tried on

## 1.1.1

Checked on 2026-12-29 on a Mac, in the desktop app's built-in browser, set to the size of a phone with a touch screen, both upright (390 by 760) and on its side (740 by 360).

- A press just past each of the pad's four edges walks the hero that way and stops. Start beside it still pauses and plays on, and the page is no taller or wider than the screen.
- The browser reports zooming as off for the whole console, and still on elsewhere on the page.
- `npm run test:browser` has a new check for a thumb past the edge of the pad. It wasn't run, since no browser driver was set up.

**Still open:** nobody has yet tried this on a real iPhone or in its simulator, which is where the zooming was reported. So the cause of it was read from the page and not seen happen.

## 1.1.0

Checked on 2026-12-29 on a Mac. 1.0.4 is commit `5c62f60`.

- All 396 tests of 1.0.4 still pass, 420 with the 24 new ones: 4 for room pictures, 17 for tilesets and 3 for the names of pages. The soak ran its 24 hours of simulated play with seed 1, and nothing went wrong. Both samples pass the check and build.
- [Dwell Time, The Conspiratorium and Carlucci's](https://github.com/stevejboyle/8bit-quest-games), unchanged at commit `f5c4e70`, pass their 165 tests, checks and site build on this engine. Those play the games to their endings and open their old saves.
- A made-up game of 345 bare rooms on 6 maps was opened in the desktop app's built-in browser, which is built on Chromium, and every room visited in one go:

| | 1.0.4 | 1.1.0 |
|---|---|---|
| Pictures kept, by width, height and 4 bytes a dot | 135.7 MB | 7.9 MB |
| The slowest room to draw | 2.2 ms | 0.5 ms |

- In 1.1.0 each of those maps had its own tileset, with the same two characters. Each showed its own tiles. In the room editor, the brushes, painting, trying a room and undoing went by the right tileset.

**Still open:** `npm run test:browser` wasn't run for this version. The memory of a real phone hasn't been measured, nor have Windows, a real gamepad, or Safari with another tab in front.

## 1.0.4

Checked on 2026-12-27 on a rented Linux machine with 4 cores, against an independent review of 1.0.3. The new tests were first run on 1.0.3, commit `2ae58a5`.

**ENG-003, Enter on a number pad: fixed.** On 1.0.3 it did nothing on the title screen, in play or on the pause screen. It did send in a code. But with a button of the page in focus while a code was open, the game took the key and the button never got it.

- 12 new tests in `test/keyboard.test.mjs`. They try both Enter keys through the page's own handlers: on the title, pausing and playing on, held down, losing focus, in a word and a number, on links, buttons, fields and dialogs, and both at once. On 1.0.3, all 5 for the other Enter key pass and the 6 with this one fail. The last checks that a game asking for this very engine opens.
- The browser checks press both Enter keys for real, and look at which key the page was told about. Both pass in Chrome 159.0.8154.112 and Firefox 162.0. On 1.0.3 in Chrome, the one for the number pad fails.
- All 384 tests of 1.0.3 still pass, and 396 with the new ones. The soak ran its 24 hours of simulated play with seed 1, and nothing went wrong. Both samples pass the check and build.
- All 16 browser checks and both speed measurements pass in those two browsers.

**Still open:** real phones, Windows, a real gamepad, and Safari with another tab in front. No real number pad was pressed: a browser's driver sends the same events as one.

## 1.0.3

Checked on 2026-12-27 on a rented Linux machine with 4 cores and Node 22.24, against an independent review of 1.0.2. The new tests were first run on 1.0.2, commit `3c0e4ca`.

**ENG-004, a save that changes after it was made: fixed.** The review's own steps, with the browser's storage full: a save asked for at frame 200, a slow server, and the game playing on without saving again.

| | Should be | 1.0.2 | 1.0.3 |
|---|---|---|---|
| The server's frame | 200 | 201 | 200 |
| The frame read back later | 200 | 250 | 200 |
| `flags.won` on the server | false | true | false |
| Saves sent | 1 | 2 | 1 |

- 13 new tests in `test/sync.test.mjs`: with room in storage, full storage and blocked storage, they change every part of a save after asking for it, at every depth. They cover a slow server, a second save at frame 300 while the first is on its way, changing what was read back, a server that goes away and returns, a restart and a second device. On 1.0.2, 9 of them fail and the 4 with room in storage pass.
- The browser check for a server and full storage now plays on after each save. In Chrome on 1.0.2, a save made at frame 163 reached the server as frame 759. On 1.0.3 it arrives as it was made.
- All 371 tests of 1.0.2 still pass, those for ENG-001 and ENG-002 among them. With the new ones that makes 384. The soak ran its 24 hours of simulated play with seed 1, and nothing went wrong. Both samples pass the check and build.
- All 14 browser checks and both speed measurements pass in Chrome 159.0.8154.112 and Firefox 162.0, at 60 steps a second.
- Dwell Time 1.0.2, unchanged at commit `f3d9944`, passes its 22 tests, check, package and site build. A script finished 8 whole games of it, with its health refilled. All 32 old saves were played to the end, and opened in Chromium on the built page.

What the copies cost, as the time for one call in Node, the median and then the slowest one in a hundred, with storage full:

| Save | Saving, 1.0.2 | Saving, 1.0.3 | Reading, 1.0.2 | Reading, 1.0.3 |
|---|---|---|---|---|
| 30 rooms, 2.2 KB | 0.02 to 0.05 ms | 0.03 to 0.08 ms | 0.01 to 0.02 ms | 0.02 to 0.05 ms |
| 256 rooms, 16.1 KB | 0.12 to 0.23 ms | 0.24 to 0.51 ms | 0.06 to 0.13 ms | 0.18 to 0.39 ms |

A step has 16.7 ms, and only a step that saves pays this.

**Still open:** real phones, Windows, a real gamepad, and Safari with another tab in front.

## 1.0.2

Checked on 2026-12-27 on a rented Linux machine with Node 22.24, against an independent review of 1.0.1. Each test plays the real engine, and ones marked *failed before* were seen to fail on 1.0.1, commit `be03058`.

| Finding | Result | What was seen |
|---|---|---|
| ENG-001, saves with full storage and a server | Fixed, *failed before* | The library, queue, storage and server together: full and blocked storage, no server, lost and late answers, two devices, restarts and a second browser (`test/sync.test.mjs`). Also with storage really full in Chrome and Firefox |
| ENG-002, waking in another room after a map is redrawn | Fixed, *failed before* | Falling and being carried off, apart, on a map that grew, one with rooms swapped and one with the room gone, each saved and opened twice. With a save made by playing 1.0.1, too. [One case can't be put right](STABILITY.md#saves) |
| A countdown running out as something else happens | Pass, nothing to fix | With every number of steps left around the edge of a room, stairs, a scene, a code, a terminal, talk, the pause screen, a fall and a reload |
| A prize the way on depends on | Pass, nothing to fix | A carried item, a chest and a scene, with the page closed every 23 steps, and falling or leaving with the last blow. Each comes once and opens the way on |
| Saving around a last decision | Fixed, *failed before* | Both branches were wholly made or still open at every third step, also with no room to save. But a game that saved as it ended could lose its ending |
| A page out of sight | Fixed in Firefox, *failed before*. **Open** on phones and Safari | Firefox played on for 10 steps in 1.5 seconds. Now none, and none in Chrome. No real phone, Windows computer or Safari was checked for this |
| A gamepad unplugged | **Open** | A pretend one passes while walking, swinging, in a menu and in a code. It also no longer lets go of held keys. No real one was tried |

- All 14 browser checks and both speed measurements pass in Chrome 159.0.8154.112 and Firefox 162.0.
- The soak ran 24 hours of play in half a minute, with seed 1, and nothing went wrong. That's simulated time, not time on the clock.
- [Dwell Time](https://github.com/stevejboyle/8bit-quest-games) 1.0.2, unchanged at commit `0d1f540`, passes its own tests, check, package and site build on this engine. All 32 saves from its 1.0.1 opened and were played to the end, and also opened in Chrome on the built page. A script finished 8 whole games in random orders, with falls and closed pages on the way. Its health was refilled, so that says nothing about balance.

What follows was done on 1.0.0, and on 1.0.1 for Safari.

Checked on 2026-12-27, on a rented Linux machine with 4 cores of an Intel Xeon at 2.6 GHz, no graphics card and no speakers. Safari was checked the same day on a MacBook Pro with an Apple M5 Max, on engine 1.0.1. Nobody has yet gone through this list on a phone, a tablet or a Windows computer. One player with an iPhone Duo says the page looks good there, without details of what was tried.

## Browsers on 1.0.0

`npm run test:browser` plays the page through a real browser's own driver. All 13 checks and both speed measurements below pass in each of these:

| Browser | Version | Stands in for |
|---|---|---|
| Chrome | 159.0.8154.112, the current one | Chrome and Edge |
| Firefox | 162.0 | Firefox |
| Safari on macOS 27.4 | 27.4 | Safari on a Mac |
| WebKitGTK MiniBrowser | 2.52.6 | Other browsers built on WebKit, on Linux |

What is checked: keyboard, touch and mouse on the pad, sound starting on the first press and muting, a save carried on after closing the page, another tab in front, opening and saving a `.qpkg`, full storage, the single file opened from the disk, and a server that goes away in the middle of a game and comes back.

- The gamepad is pretend: a stand-in for the browser's own list of gamepads. No real one was plugged in.
- Touch is the driver's, on a desktop browser. The page's layout was also looked at in Chrome at the sizes of 13 phones, and folded in the middle of a game with the pad held.
- WebKitGTK never told the page that another tab was in front, so carrying on afterwards was checked in Chrome, Firefox and Safari only. Until 1.0.2 this looked at whether the game went on afterwards, and not at whether it had stopped meanwhile.

**Not gone through:** Safari on an iPhone or iPad. Any real Android phone. Windows. A real gamepad. A real phone going to sleep in the middle of a game, or a call coming in.

To try another browser, start its driver and give its address. On a Mac, Safari's comes with it: turn on **Allow remote automation** in its developer settings, then

```
npm run build
safaridriver -p 4444
npm run test:browser -- http://localhost:4444
```

## Speed

The game runs at 60 steps a second. A frame has 16.7 ms to do its work in.

| Where | Chrome 159 | Firefox 162 | WebKitGTK 2.52 | Safari 27.4, on the Mac |
|---|---|---|---|---|
| The Workshop's hall, 11 things | 0.4 to 1.7 ms | 1 to 2 ms | 1 to 2 ms | 0 to 1 ms |
| A crowd of 40 in a storm, 84 things with their shots | 1.2 to 3.9 ms | 1 to 3 ms | 3 to 6 ms | 1 to 2 ms |

The work is the median, then the slowest one in a hundred. Safari's clock only counts whole milliseconds, so its figures are rough. The Mac is a much faster computer than the Linux one. With the machine's other cores busy as well, WebKitGTK dropped to about 40 frames a second, since it draws without a graphics card here. The game still ran at full speed.

Chrome slowed down 8 times, in place of a slow phone, still ran 60 steps a second in a storm with a crowd, with 11 to 12 ms to draw a frame. That is close to the limit, so a phone slower than that may drop frames.

A map of 256 rooms compiles in 17 ms, opens in a tenth of a second, and saves in 7 KB with every room visited. `npm run check` needs 1.3 seconds to walk it.

## Memory

In Chrome, one page left open:

- 12,000 changes of room on the 256-room map: 5.40 MB after the first 2,000, and 5.44 MB at the end.
- 100 restarts, each with a new engine and new sound: 5.59 MB after the first 20, and 5.77 MB at the end. That is about 2 KB each.

## A long run

`npm run soak` plays 24 hours at many times the speed of a person: random buttons, falls, saves, reloads, new games and jumps to random rooms with random gear. After each one it checks that the hero can walk again, that nothing threw an error, that nobody left the map, and that the save opens to the same thing.

| Games | Seeds from | Play | Result |
|---|---|---|---|
| Lantern Hollow and the Workshop | 1 | 24 hours in 51 seconds: 1,668 falls, 1,538 loads, 7,899 rooms, 7,308 saves, 741 new games | Nothing went wrong. 13.1 MB in use after 3 hours, 10.9 MB at the end |
| The same, on 0.9.0 before its version number changed | 1000 | 500 hours | Nothing went wrong. 12.4 MB after 125 hours, 11.8 MB at the end |
| [Dwell Time](https://github.com/stevejboyle/8bit-quest-games) 1.0.1 | 100000 and 200000 | 120 hours | Nothing went wrong. About 15 MB throughout |

This is 24 hours of play, not 24 hours on the clock, and it runs without a browser. A page left open for a whole day in a browser hasn't been tried.

## A whole game, a fresh copy and old saves

- **Dwell Time 1.0.1**, a game of 77 rooms, was played by a script from the title to the ending in Chromium, with developer mode off. It fell five times. After the first, the script couldn't find its way back and was started again from the last stage it had finished.
- **Lantern Hollow** is played from start to finish 13 times by the tests, with a save and a reload on the way.
- **A fresh copy** of the repository plays, checks, builds and packs both samples with only the README's commands, in Node 22. The tests and a build also pass in Node 18.
- **The guide's tiny game**, copied out of it as printed, checks, packs and builds. Nobody but its author has followed the guide yet.
- **Saves** from 0.2.1 open here. One from 1.0.0 was opened in 0.2.3 and 0.9.0 as well, with its chests and doors as they were.

Safari was checked on commit `8eea91f`, which is 1.0.1. The other browser checks, their speeds, the 24-hour run of the samples, all the tests and the play through Dwell Time were done on commit `a466e7d`. What came after it in 1.0.0 changed only this page. The long run of Dwell Time and the fresh copy were done up to two commits earlier, and the difference is how packages are read and written in Node 18, and one test. The memory figures, the slowed-down Chrome and the 256-room map were measured on 0.9.0.

## Found and fixed

- Packages wouldn't open in Node 18, the oldest the README allows and the one Ubuntu 24.04 installs (1.0.0).
- A save from a newer engine would have been written over by a new game. Now it's left alone, and the title says why (1.0.0).
- With more than 18 tools, those past the 18th could be picked but not seen. Now the list scrolls to the one in hand.
- With more than 18 other belongings, the rest were never shown. Now they have pages of their own, with names, under Up on the pause screen.

## Known and left alone

- Progress in Safari and in the same page added to the Home Screen is kept apart. That is Apple's doing.
- Safari clears what a site keeps after 7 days of use without a visit. A page on the Home Screen isn't part of that.
- An iPhone can't show a page in full screen, so the button isn't there.
