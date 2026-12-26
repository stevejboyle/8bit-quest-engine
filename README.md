# 8-bit RPG engine

A browser engine for top-down action adventures in the style of the 8-bit consoles. The engine knows how to run a game. The game itself is plain text in `game/*.quest`: maps, characters, dialogue, items, enemies, puzzles, story, art and music.

It comes with **Lantern Hollow**, a short demo written entirely in script.

## Play

```
npm start          # then open http://localhost:8080
```

That needs only Node. For a single file that plays with a double-click:

```
npm install
npm run build      # writes dist/game.html
```

Arrows or WASD move, Z or Space is A (sword, talk, open), X is B (use item), and Enter pauses and saves. Gamepads and touch screens work too.

## Make your own

Read [docs/SCRIPTING.md](docs/SCRIPTING.md), then change something in `game/village.quest`. The **Edit script** button on the page runs changes on the spot.

```
npm run check      # check the scripts for mistakes
npm test           # test the script language
```

**The Workshop** is a test area with one of every tool, enemy, boss and dungeon trick, for trying things and copying from. Run `npm start` and open http://localhost:8080/?game=workshop. Talk to Tinker for all the tools. `npm run check -- workshop` and `npm run build -- workshop` work on it too.

## Game packages

A `.qpkg` file is one whole game: a plain zip archive of its `.quest` files, with `main.quest` at the top. Nothing in it is compiled or hidden, so any zip tool can open or make one.

- **On the page**, press **Games** to open packages, switch between games, and save any game as a `.qpkg`, including changes you made in the editor. You can also drop packages on the page. Opened games stay in that browser, each with its own progress and script changes.
- **From the command line**, `npm run pack -- workshop` turns a folder into `dist/the-workshop.qpkg`. `npm run check` and `npm run build` take a `.qpkg` as well as a folder, and `npm run build -- game workshop` puts several games in one page.

Progress isn't stored in the package. Opening a newer version of a game and choosing **Replace** keeps your progress.

## Layout

| Folder | Holds |
|---|---|
| `game/` | The demo, all in script, and `arsenal.quest`, a kit of tools, enemies and bosses for any game |
| `workshop/` | The test area |
| `quest/` | The script language: `parse.js` reads it, `compile.js` checks it, `commands.js` has the story commands, `pack.js` reads and writes packages |
| `main.js`, `shelf.js`, `library.js` | The page: the player and editor, the Games panel, and where opened games are kept |
| `engine/` | Rooms, hero, enemies, drawing, sound, input, menus, saving |
| `docs/` | The scripting guide |

To add a story command, add an entry to `quest/commands.js`. To add a kind of enemy movement, add one to `engine/behaviors.js`.
