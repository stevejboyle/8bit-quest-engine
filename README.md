# 8-bit RPG engine

A browser engine for top-down action adventures in the style of the 8-bit consoles. The engine knows how to run a game. The game itself is plain text in `.quest` files: maps, characters, dialogue, items, enemies, puzzles, story, art and music.

It comes with **Lantern Hollow**, a short demo written entirely in script, and **The Workshop**, a test area with one of everything. The **Games** button on the page switches between them and opens others.

## Play

```
npm start          # then open http://localhost:8080
```

That needs only Node. For a single file that plays with a double-click:

```
npm install
npm run build      # writes dist/game.html
```

Arrows or WASD move, Z or Space is A (sword, talk, open), X is B (use item), and Enter pauses, and there you can pick an item, see the map and save. Gamepads and touch screens work too.

## God mode

For testing. If a cartridge won't behave, take it out, blow on it, and put it back. On the title screen or the pause screen, press:

**Up, B, B, B, Down, Start**

On a keyboard that's Up, X, X, X, Down, Enter. It works on a gamepad and the touch buttons too. Enemies still hit you and knock you back, but you lose no hearts and can't die. GOD MODE stays at the top of every screen while it's on. It's part of the engine, so it works in any game, including ones opened from a `.qpkg`. It stays on for every game in that browser, even after a refresh, until you enter the code again.

## Make your own

Read [docs/SCRIPTING.md](docs/SCRIPTING.md), then change something in `game/village.quest`. The **Edit script** button on the page runs changes on the spot.

To start a new game, make a folder next to `game/` with its own `main.quest`, and play it at http://localhost:8080/?game=FOLDER. It can include any file from `game/`, such as the art and the arsenal. The guide has a tiny complete game to begin from.

```
npm run check      # check the scripts for mistakes
npm test           # test the script language
```

**The Workshop** is a test area with one of every tool, enemy, boss and dungeon trick, for trying things and copying from. Run `npm start` and open http://localhost:8080/?game=workshop. Talk to Tinker for all the tools. `npm run check -- workshop` and `npm run build -- workshop` work on it too.

## Game packages

A `.qpkg` file is one whole game: a plain zip archive of its `.quest` files, with `main.quest` at the top. Nothing in it is compiled or hidden, so any zip tool can open or make one.

- **On the page**, press **Games** to open packages, switch between games, and save any game as a `.qpkg`, including changes you made in the editor. You can also drop packages on the page. Opened games stay in that browser, each with its own progress and script changes.
- **From the command line**, `npm run pack -- workshop` turns a folder into `dist/the-workshop.qpkg`. `npm run check` and `npm run build` take a `.qpkg` as well as a folder, and `npm run build -- game workshop` puts several games in one page.

If you zip a folder by hand, put in every file it includes, because a package can't borrow from `game/`. `npm run pack` does that for you. The copies of these games on claude.ai save packages as `.qpkg.zip`, which open just the same.

Progress isn't stored in the package. Opening a newer version of a game and choosing **Replace** keeps your progress.

## Layout

| Folder | Holds |
|---|---|
| `game/` | The demo, all in script, and `arsenal.quest`, a kit of tools, enemies and bosses for any game |
| `workshop/` | The test area |
| `quest/` | The script language: `parse.js` reads it, `compile.js` checks it, `commands.js` has the story commands, `pack.js` reads and writes packages |
| `main.js`, `shelf.js`, `library.js` | The page: the player and editor, the Games panel, and where opened games are kept |
| `engine/` | Rooms, hero, enemies, drawing, sound, input, menus, saving |
| `scripts/` | The commands: `serve`, `check`, `pack` and `build` |
| `test/` | Tests for the script language and packages |
| `docs/` | The scripting guide |

To add a story command, add an entry to `quest/commands.js`. To add a kind of enemy movement, add one to `engine/behaviors.js`. To add a kind of B-button tool, add one to `engine/tools.js`.
