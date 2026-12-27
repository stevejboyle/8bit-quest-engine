# 1.0.0

The first version with a promise: what you make with it keeps working in every later 1.x. [STABILITY.md](STABILITY.md) says exactly what that covers.

## New since 0.2.1

- **Saves go by names.** Changing a script no longer refills chests or shuts doors for people who have started the game (0.2.3).
- **Nothing that was won gets lost.** Falling, leaving, or closing the page in the middle of a scene no longer costs a prize or repeats half a script (0.2.2, 0.4.0).
- **`npm run check` finds dead ends.** It lists rooms, prizes and endings that nobody could ever reach (0.5.0).
- **Bosses with phases**, helpers and times when they can't be hurt (0.6.0).
- **Phones.** The controls sit beside the game on a phone held sideways or unfolded, and Full screen shows only where it works (0.6.0).
- **The pause screen holds everything**, however much the hero carries (0.9.0).
- **Tests that play the game**, on every change, and `npm run soak` for a day of play in a minute (0.3.0, 0.9.0).
- **Packages open in Node 18**, which is what Ubuntu 24.04 installs. Before, a server there turned every package away (1.0.0).
- **A save from a newer engine is safe.** An older one leaves it alone and says why (1.0.0).

## Where it runs

Current Chrome, Edge, Firefox and Safari, on a computer, tablet or phone. A keyboard, a gamepad and a touch screen all work. The tools need Node 18 or newer.

[TESTED.md](TESTED.md) says what has really been tried, and in which versions. In short: Chrome, Firefox and the engine behind Safari on Linux. Not Safari itself, Windows, a real Android phone or a real gamepad.

## Known limits

- One save for each game, in each browser. On [a server](../README.md#games-and-progress-on-the-server), one for each player.
- The server has no password or encryption.
- `npm run check` doesn't solve block puzzles. It lists the rooms that have one.
- Progress in Safari and in the same page on the Home Screen is kept apart, and Safari clears a site's progress after 7 days of use without a visit. Neither can be changed from here.
- An iPhone can't show a page in full screen. Add it to the Home Screen instead.
- A phone more than about 8 times slower than the machine in TESTED.md may drop frames in the busiest rooms.
- Sharing a script change with someone means sending them the package again.

## Upgrading

Progress and opened games stay where they are. On a server, copy `/var/lib/8bit-quest` first to be safe. In a browser, **Save as .qpkg** keeps a copy of an opened game. Progress there can't be copied and put back.

1. If you have saves from before 0.2.3 and mean to change the game's script, change the engine first, open and save each game, and only then change the script.
2. Get the new engine:
   - **Your own copy:** `git pull`, then `npm install`.
   - **A server:** the four lines under Update in the [README](../README.md#run-it-on-a-server).
   - **A game that fetches the engine:** change the commit in its `package.json`, `npm install`, and run its tests.
   - **A single file:** build it again. Progress stays with a file only if it keeps its name and place.
3. `npm run check -- FOLDER` on your own games. It finds more than it used to, so it may point out something that was always there.

## Going back

Everything a version needs is in its commit, so going back is `git checkout COMMIT`, then `npm install`, and on a server a restart. The last one before this is 0.9.0, `bc51ca1`.

- Saves from 1.0.0 open in any engine from 0.2.3 on. Before that, chests and doors come back as they were at the start.
- A game that uses boss phases needs 0.6. With an `engine` line, an older engine says so.
- If you go back from a later version and the title says **Your save needs a newer engine**, the save is still there. Update again to use it.
