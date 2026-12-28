# What stays the same from 1.0

A game, a package or a save made with engine 1.0.0 works in every later 1.x. `test/stable.test.mjs` holds the engine to it: it opens both sample games and a save of each, kept just as 1.0.0 made them.

## Version numbers

| Number | Goes up when | For example |
|---|---|---|
| First | Something here stops being true | 1.4.2 to 2.0.0 |
| Middle | The script language gains something | 1.0.0 to 1.1.0 |
| Last | Something is fixed | 1.0.0 to 1.0.1 |

A fix may change how a game plays where it didn't do what the guide says. The release notes say so when it does.

## The script language

Everything in [the guide](SCRIPTING.md) stays: each block, line, option, command, condition, behavior, trait and kind of item, with the values they start from. So do the names of what `game/` offers to include: `art.quest`, `audio.quest`, `things.quest` and `arsenal.quest`, and what is defined in them.

These may change in any version:

- How a mistake is worded, and what `npm run check` can find. A later version may warn about something that this one lets by, but the game still plays.
- Anything not in the guide, even if a script happens to work.
- The files in `engine/`, `quest/` and the page itself. A game is made of scripts, and shouldn't reach into those.

A word taken by a later 1.x never changes what a script made for 1.0 means.

To make a game: write it in a folder with a `main.quest`, or change one on the page in developer mode, then `npm run check -- FOLDER` and `npm run pack -- FOLDER`. That way of working stays too.

## Packages

A `.qpkg` is a zip archive, stored or deflated, without a password, up to 40 MB unpacked. It holds the game's `.quest` files as UTF-8 text with `main.quest` at the top, or in a single folder. Everything the game includes has to be in it. Files that don't end in `.quest` are passed over. A `.zip` with the same inside opens just the same.

A game that uses something from a newer engine should [say so](SCRIPTING.md#saying-which-engine-a-game-needs). An older engine then asks to be updated.

## Saves

A save is one JSON object. In a browser it's in `localStorage`, under `quest-save:` and the game's title. On a server it's `saves/PLAYER/GAME.json`, as `state`. Beside it, `by` names the browser that sent it, `mark` is a name of its own for this save, and `trail` lists the marks of up to 100 saves it carries on from (`mark` and `trail` since 1.0.2).

| Note | Holds |
|---|---|
| `version` | 1. Goes up only if older engines could no longer read the save |
| `at`, `checkpoint`, `entrance` | Where the hero is, wakes after a fall, and came into this map: `room`, `map`, `rx` and `ry` for its place on the map, `x` and `y` in tiles, `dir` |
| `hp`, `maxHp` | Health, in half hearts |
| `coins`, `items`, `equipped`, `limits` | Coins, how many of each item, the one in hand, and raised limits on how many can be carried |
| `keyring`, `charts`, `dungeon` | Small keys and maps found, by dungeon, and the dungeon the hero is in |
| `flags` | What has been done, by name, such as `@home/swordchest/looted` |
| `vars` | What the game's own `set` keeps |
| `seen` | Rooms visited, such as `@home` |
| `terrain`, `skies`, `clock` | Ground that scripts changed, weather they set, and the time of day |
| `journal`, `clues`, `countdown` | Quests, evidence, and a countdown that is running |
| `frames`, `seed`, `jinxed`, `named` | Time played in sixtieths of a second, what the weather goes by, whether the sword is jinxed, and that the save goes by names |

A later 1.x may add notes, and leaves these as they are.

**Saves from before 1.0** still open. They are brought up to date as they're opened, and written in the new form the next time the game saves. Ones from before 0.2.3 went by the order of the script, so [open and save them before changing it](SCRIPTING.md#changing-a-game-people-have-started).

**Saves from before 1.0.2** may note `checkpoint` and `entrance` by their place on the map alone, without `room`. When one is opened, the names are filled in from the map as it is then.

- If the map hasn't been redrawn since the save was made, that is always right. So before you redraw a map, open the save in 1.0.2 or later and save again.
- If it has been redrawn already, there may be another room in that place, and nothing in the save says which one was meant. If it's a room the hero has never seen, they wake where they were instead. If they have seen it, they wake there, which may not be the room they came in by. Belongings, doors and prizes aren't affected.
- To put such a save right, open it with the old version of the game, save, and open that in the new one. Or walk out of the place and in again, which sets both anew.

**A save from a newer engine** whose `version` is higher isn't opened, and isn't written over. The title says that it needs a newer engine, and the save waits there until it gets one.

**Changing a game people have started** is [in the guide](SCRIPTING.md#changing-a-game-people-have-started): which names a save goes by, and what can move.
