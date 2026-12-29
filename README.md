# 8-bit RPG engine

A browser engine for top-down action adventures in the style of the 8-bit consoles. The engine knows how to run a game. The game itself is plain text in `.quest` files: maps, characters, dialogue, items, enemies, puzzles, story, art and music.

It comes with two sample games:

- **Lantern Hollow**, a short demo in `game/`.
- **The Workshop**, a test area with one of everything, in `workshop/`.

To play finished games made with it, visit the [arcade](https://stevejboyle.github.io/8bit-quest-games/). Their scripts are in [8bit-quest-games](https://github.com/stevejboyle/8bit-quest-games).

The **Games** button on the page switches between games and opens others. **Restart** goes back to the title screen of the one you're playing, where you can continue from your last save or begin a new game.

## Play

```
npm start          # then open http://localhost:8080
```

That needs only Node. For a single file that plays with a double-click:

```
npm install
npm run build                # writes dist/game.html
npm run build -- workshop    # writes dist/workshop.html
```

Arrows or WASD move, Z or Space is A (sword, talk, open), X is B (use item), and Enter pauses. While paused you can pick an item, press Up for the rest of your belongings if there are too many for one screen, the map, the quest journal and the evidence, and save. When a game asks for a password or a PIN, type it on the keyboard, or pick the letters on the screen. A game with `autosave` in its script also saves by itself on entering each room. Gamepads and touch screens work too.

## Run it on a server

`npm start` answers only the computer it runs on. To keep it running on a Linux machine with systemd and open it from the rest of your network, install Git and Node 18 or newer there. On Ubuntu 24.04 or newer, the first line below does that. Ubuntu 22.04's own Node is too old, so get a newer one from [NodeSource](https://github.com/nodesource/distributions), not nvm, which a service can't see.

```
sudo apt install git nodejs
sudo git clone https://github.com/stevejboyle/8bit-quest-engine /opt/8bit-quest-engine
sudo cp /opt/8bit-quest-engine/deploy/8bit-quest.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now 8bit-quest
```

Then open `http://ADDRESS-OF-THE-SERVER:8080`. It starts at boot and restarts if it crashes. To change the port, run `sudo systemctl edit 8bit-quest`, add `[Service]` and `Environment=PORT=9000`, and restart it.

- **Is it up?** `systemctl status 8bit-quest`, and `journalctl -u 8bit-quest` for its log.
- **Can't reach it from another machine?** If the firewall is on, `sudo ufw allow 8080/tcp`.
- **Update:** run these. The middle two matter only when the service file has changed, and do no harm otherwise.

  ```
  sudo git -C /opt/8bit-quest-engine pull
  sudo cp /opt/8bit-quest-engine/deploy/8bit-quest.service /etc/systemd/system/
  sudo systemctl daemon-reload
  sudo systemctl restart 8bit-quest
  ```

- **Remove:** `sudo systemctl disable --now 8bit-quest`, then delete the two paths above, and `/var/lib/8bit-quest` and `/var/lib/private/8bit-quest` if you don't want the games and progress either.

There is no password or encryption, so keep it on a network you trust. Anyone who can open the page can play as any player and add or remove games.

### Games and progress on the server

Run this way, the server keeps opened games and everyone's progress:

- **Games.** Open a `.qpkg` once, from any device, and it's in the Games list on all of them. Removing or replacing it does so for everyone.
- **Players.** The page asks who's playing the first time a browser opens it, and remembers. Each player has their own progress in every game and can carry on from any device. **Games**, then **Switch player**, changes who it is.
- **Two devices at once.** If the same player got ahead on another device, or this browser comes back with an older save than the server has, the page asks which progress to carry on from. It never picks for you.
- **If the server goes away** during a game, play on. Progress waits in the browser and is sent when the server is back.
- **If the browser is out of room**, or doesn't let pages keep anything, a save counts as saved once the server has it. If the server is away too, the page says that your progress would be lost, keeps trying, and asks before it closes.
- **From before.** Games already opened in a browser move to the server by themselves. Progress already in a browser moves once you say whose it is.

Script changes made on the page, and developer mode, still belong to each browser. To share changes, save the game as a `.qpkg` and open that.

It's all plain files in `/var/lib/8bit-quest`: packages in `games/`, and a folder of saves for each player in `saves/`. Copy that folder to back it up. To remove a player, delete their folder.

`npm start` by itself keeps nothing on the server. `DATA=some/folder npm start` does. A single built file always keeps everything in the browser.

## Developer mode

For testing. If a cartridge won't behave, take it out, blow on it, and put it back. On the title screen or the pause screen, press:

**Up, B, B, B, Down, Start**

On a keyboard that's Up, X, X, X, Down, Enter. It works on a gamepad and the touch buttons too. Enemies still hit you and knock you back, but you lose no hearts and can't die. DEV MODE stays at the top of every screen while it's on, and the page gains two buttons: **Edit**, for the [room and script editor](#make-your-own), and **Export game**. It's part of the engine, so it works in any game, including ones opened from a `.qpkg`. It stays on for every game in that browser, even after a refresh, until you enter the code again.

In a game that lists places to jump to, such as Lantern Hollow, developer mode also adds **Jump to...** to the title screen, and pressing Down on the pause screen opens the same list. You arrive with what the hero would have by then. A test run is never saved, so your real progress is untouched. Press **Restart** and choose Continue to go back to it.

### Exporting your progress

**Export game** saves how far you are as a `.progress.json` file, so someone else can see where you are and what you've missed. It takes the game as it is that moment, saved or not. On the title screen, or in a test run, it takes your last save instead. It starts with a short summary: the place, time played, hearts, belongings, journal, evidence and how many rooms of each map you've seen. Below that, `state` is the whole save. It holds no player name, and your progress stays as it was. The page can't read these files back in.

## Make your own

Read [docs/SCRIPTING.md](docs/SCRIPTING.md), then change something in `game/village.quest`. In [developer mode](#developer-mode), the **Edit** button on the page runs changes on the spot, and lets you paint rooms and place enemies with the mouse.

To start a new game, make a folder next to `game/` with its own `main.quest`, and play it at http://localhost:8080/?game=FOLDER. It can include any file from `game/`, such as the art and the arsenal. The guide has a tiny complete game to begin from.

```
npm run check      # list every mistake in the scripts, and anything nobody could ever reach
npm test           # test the script language and play through the demo, in a few seconds
npm run test:long  # play it many times with different luck, and press random buttons in every Workshop room
npm run soak       # a day of play in a minute or two, looking for anything that sticks, breaks or grows
```

The tests play the real engine without a browser, by pressing buttons. When one fails, it says which seed and buttons it used and leaves a recording. `npm run replay -- dist/replays/NAME.json` plays that again and names the first step that goes another way than it did, such as after a change to the engine. To play a game of your own like this, see `test/play/harness.mjs`. [test/COVERAGE.md](test/COVERAGE.md) lists what is covered. GitHub runs all of it for every change. [docs/TESTED.md](docs/TESTED.md) says which browsers it has been tried in, how fast it runs, and what nobody has tried yet.

**The Workshop** is a test area with one of every tool, enemy, boss, dungeon trick and kind of weather, plus codes, terminals, evidence and a countdown, for trying things and copying from. Run `npm start` and open http://localhost:8080/?game=workshop. Talk to Tinker for all the tools. `npm run check -- workshop` and `npm run build -- workshop` work on it too.

## Game packages

A `.qpkg` file is one whole game: a plain zip archive of its `.quest` files, with `main.quest` at the top. Nothing in it is compiled or hidden, so any zip tool can open or make one.

- **On the page**, press **Games** to open packages, switch between games, and save any game as a `.qpkg`, including changes you made in the editor. You can also drop packages on the page. Opened games stay in that browser, or on the server if it [keeps them](#games-and-progress-on-the-server), each with its own progress and script changes.
- **From the command line**, `npm run pack -- workshop` turns a folder into `dist/the-workshop.qpkg`. `npm run check` and `npm run build` take a `.qpkg` as well as a folder, and `npm run build -- game workshop` puts several games in one page.

If you zip a folder by hand, put in every file it includes, because a package can't borrow from `game/`. `npm run pack` does that for you. A package named `.zip` opens just the same.

Progress isn't stored in the package. Opening a newer version of a game and choosing **Replace** keeps your progress.

## Versions

The engine's version is in `package.json` and `quest/version.js`, and at the bottom of the **Games** panel. A game can [say which version it needs](docs/SCRIPTING.md#saying-which-engine-a-game-needs), and an older engine then asks to be updated instead of listing mistakes. Opening such a package on the page leaves the games already there as they were. Games that don't say play as before.

When you add something to the script language, raise the middle number in both files.

From 1.0 on, games, packages and saves keep working in every later 1.x. [docs/STABILITY.md](docs/STABILITY.md) says what that covers, and [docs/RELEASE-1.0.0.md](docs/RELEASE-1.0.0.md) has what's new, the known limits, how to upgrade and how to go back. Fixes since then: [1.0.1](docs/RELEASE-1.0.1.md), [1.0.2](docs/RELEASE-1.0.2.md), [1.0.3](docs/RELEASE-1.0.3.md) and [1.0.4](docs/RELEASE-1.0.4.md). New in [1.1.0](docs/RELEASE-1.1.0.md): tiles for one map only, and other names for the journal and the evidence. Fixed since: [1.1.1](docs/RELEASE-1.1.1.md).

## Layout

| Folder | Holds |
|---|---|
| `game/` | The demo, all in script, and `arsenal.quest`, a kit of tools, enemies and bosses for any game |
| `workshop/` | The test area |
| `quest/` | The script language: `parse.js` reads it, `compile.js` checks it, `commands.js` has the story commands, `edit.js` makes the room editor's changes, `pack.js` reads and writes packages, `version.js` compares versions |
| `main.js`, `rooms.js`, `shelf.js`, `library.js`, `sync.js` | The page: the player and script editor, the room editor, the Games panel, where opened games are kept, and sharing them and progress through the server |
| `engine/` | Rooms, hero, enemies, drawing, sound, input, menus, codes and terminals, saving |
| `scripts/` | The commands: `serve`, `check`, `pack`, `build` and `replay`. `store.mjs` is the server's side of keeping games and progress |
| `test/` | Tests for the script language, packages, the room editor's changes and the engine. `play/` plays games by itself, and `long/` holds the slow tests |
| `docs/` | The scripting guide |

To add a story command, add an entry to `quest/commands.js`. To add a kind of enemy movement, add one to `engine/behaviors.js`. To add a kind of B-button tool, add one to `engine/tools.js`.

## License

[MIT](LICENSE). It covers the engine, both sample games and their art.
