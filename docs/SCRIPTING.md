# Scripting guide

A game is a set of `.quest` text files. Each game has its own folder, or is packed into one `.qpkg` file. The engine starts at its `main.quest` and reads whatever that includes. Order doesn't matter, and you can split things over as many files as you like: one per chapter works well.

**Trying changes.** On the game page, turn on developer mode (see Testing below) and press **Edit**. **Rooms** lets you [draw rooms with the mouse](#drawing-rooms-with-the-mouse), and **Script** shows the text itself. Change something and press **Run** (Ctrl or Cmd + Enter in the script). You stay where you are. Those edits live only in your browser, so use **Copy** to paste keepers into the real file, or save the whole game with **Games**, then **Save as .qpkg**. Or edit the files directly and refresh. `npm run check` checks every file without a browser. Fix the first problem on a list first: now and then a later one is only a result of it.

**Testing.** Developer mode keeps you alive while you try things. Pause, then blow on the cartridge: Up, B, B, B, Down, Start. The same code switches it off. The **Edit** and **Export game** buttons are there only while it's on. It can also take you straight to any part of a game that lists places to go: see [Jumping about while testing](#jumping-about-while-testing).

**Sharing a game.** Saving it from the page, or running `npm run pack -- FOLDER`, puts all of a game's scripts in one `.qpkg` file. It's an ordinary zip, and it holds everything the game includes, `art.quest` and all.

**The rules**

- Indent with spaces. Lines indented under another line belong to it.
- Text goes in `"quotes"`. Names are letters, numbers and `_`.
- `//` starts a comment.
- Mistakes stop the game from loading. You get a list of everything wrong, with the file and line of each.

## A tiny complete game

```
include "art.quest"
include "audio.quest"
include "things.quest"

game "My Quest"
  start den 7 7 up
  hero sprites=hero palette=hero

map den_map "The Den" music=hollow
  row den

room den
  art
    XXXiXXXXXXXXiXXX
    X--------------X
    X--------------X
    X--------------X
    X--------------X
    X--------------X
    X--------------X
    X--------------X
    X--------------X
    X--------------X
    X--------------X
    XXXXXXXXXXXXXXXX
  chest 7 3 sword
  npc 10 5 "Mole" sprites=folk palette=folkRed
    if has sword
      "Mind where you point that."
    else
      "There's a chest up there."
```

## The ready-made kit

`include "arsenal.quest"` (after the other three) adds about 20 tools and treasures, 21 enemies and 9 bosses, with their art. Use them by name, or copy one into your own file and retune it.

**The Workshop** is a test area with one of everything, and every line in it is there to copy from. Run `npm start` and open http://localhost:8080/?game=workshop. Its files are in `workshop/`. A folder can use anything in `game/` as well as its own files, so you can start a new game in a folder of its own the same way, and check it with `npm run check -- FOLDER`.

## The game block

```
game "Title"
  subtitle "Shown under the title"
  music title                      // title screen song
  start home 8 7 down              // ROOM X Y FACING
  hero sprites=hero palette=hero weapon=sword weaponpalette=steel
  begin                            // optional: runs once in a new game
    narrate "It begins."
```

`sprites=hero` uses the sprites `heroDown`, `heroUp`, `heroSide1` and `heroSide2`. The hero starts with a plain shield that stops simple shots from the front. Add `shield=0` to make them find one. After a fall they wake with three hearts. `wakes=5` or `wakes=all` is kinder.

More lines for this block, all optional:

| Line | Does |
|---|---|
| `engine 0.2` | The oldest engine that can play this game. See [Saying which engine a game needs](#saying-which-engine-a-game-needs) |
| `autosave` | Saves on entering each room. The title screen then checks before a new game replaces an old one |
| `snow` | Snow falls on the title and the ending |
| `fallen "Text"` | A line for the screen after a fall |
| `clock` | Time passes, with day and night. See [Time and weather](#time-and-weather) |
| `journal "Notebook"` | Another name for the [journal](#the-quest-journal), up to 16 letters. The notice then says "New in your notebook" |
| `evidence "Findings"` | Another name for the [evidence](#evidence), up to 16 letters. The notice then says "New findings" |

### Saying which engine a game needs

```
game "Title"
  engine 0.2
```

If someone opens the game in an older engine, they're told to update it, instead of getting a list of words that engine doesn't know. Put in the version you made the game with, or the oldest one you have tried it in. `npm run check` ends with it, and it's the `version` in `package.json`. `0.2` and `0.2.0` mean the same.

The line is optional. A game without it plays in any engine that knows everything in its script. If one uses a word the engine doesn't know, the list of problems also says that the game may need a newer engine.

Engines from before 0.2 don't know this line either, and call it a mistake.

## Drawing rooms with the mouse

In developer mode, press **Edit**, then **Rooms**. It opens on the room the hero is in. Everything you do there is written into the script straight away, one line at a time, so you can switch between the two as you like. Comments and the rest of the file stay as they were.

| To | Do this |
|---|---|
| Paint the ground | Pick a tile under **Ground** and drag. **Fill** changes a whole patch of one tile. A right click picks up the tile under the mouse |
| Add something | Pick it under **Things** or **Enemies**, then click where it goes |
| Move something | Drag it |
| Change something | Click it. Choose another enemy, item or destination from the list, or edit its line of script |
| Open another room | Choose it from the list, or click it under **Map** |
| Add a room | Press a **+** under **Map**. It starts with walls that match its neighbours |
| Undo | **Undo**, or Ctrl or Cmd + Z |

The dim strips round the edge are the rooms next door, to help you line up the ways through. Blue boxes are warps, pink ones are `on step` events, and anything faint is only there some of the time.

**Try this room** puts the hero in the room as a test run, which is never saved. Press **Restart** and choose Continue to get back to your own game.

A change that would stop the game from loading, such as a wall where a stairway arrives, is turned down with the reason. In a room made with `like=`, painting adds `put` lines. Painting a layout changes every room that copies it.

What people say, events and new maps are still written in the script. A map grows to the right and down with **+**. To add rooms above or to the left, edit its `row` lines.

## Rooms and maps

A room is one screen: 12 rows of 16 characters, where each character is a tile. X runs 0 to 15 and Y runs 0 to 11, from the top left. A map lays rooms out in a grid, and walking off an edge slides to the neighbour. Each room is used once.

```
map overworld "The Hollow Wilds" music=wilds
  row lake gate    cliffs
  row wood village shore
  row -    cellar  -               // - is an empty space
  recolor brick=redbrick           // optional: swap palettes on this map
```

Tiles in the demo art (add your own with `tile`, see Art):

| Outdoors | Buildings | Dungeon |
|---|---|---|
| `.` grass, `,` tall grass, `*` flowers | `R` roof, `H` wall, `W` window, `D` door | `-` floor |
| `:` path, `s` sand | `_` floor, `#` inside wall | `X` brick, `i` torch |
| `T` tree, `^` cliff, `C` cave mouth | `b` bed, `B` shelf, `p` pot, `m` doormat | `P` pillar, `o` dark water |
| `~` water, `=` bridge | `%` black, solid | `d` dock, for the raft (in `arsenal.quest`) |

Add `snow` to a map line and it snows there. For other weather, and nightfall, see [Time and weather](#time-and-weather).

### Reusing a layout

Rooms that share a shape don't need drawing twice. Draw it once as a `layout`, with every door open, and let rooms copy it:

```
layout cross
  XXXiXXX--XXXiXXX
  X--------------X
  // ...ten more rows

room hall like=cross doors=left,down         // closes the other sides
  put 4 3 "P"                                // X Y, optional WIDTH HEIGHT, then the tile
  put 6 5 4 2 "o"
  chest 7 3 smallkey
```

`like=` can also name another room, and copies only its art. Closed doors are filled with the tile in the top left corner, or use `wall=X`. `doors=none` closes them all. `flip=across`, `flip=down` or `flip=both` turns the layout around first.

### Tiles for one map only

A tile is named by one character, so a big game runs out of them. A `tileset` holds more, for the maps that ask for it:

```
tileset desert
  tile # tSand palette=sand solid
  tile . tDune palette=sand

map tombs "The Tombs" tileset=desert
  row gate hall
```

- Rooms on that map can use its tiles, and all the usual ones. If both have the same character, the tileset's own counts there. So `#` can be sand here and ice on the next map.
- A `layout` can use tiles from any tileset. Two maps can share one, and each shows it in its own tiles. Every map that uses it needs to have all of its characters.
- A map has one tileset, and several maps can have the same one.
- A scene can be played anywhere, so to `change` the ground to such a tile there, say where: `change 3 4 "#" in hall`.

A game that uses this needs `engine 1.1`. See [Saying which engine a game needs](#saying-which-engine-a-game-needs).

### Dungeons

```
map crypt "The Crypt" music=hollow dungeon goal=throne
  row hall throne
```

On a `dungeon` map, small keys only fit that dungeon's locks, and rooms stay off the chart until the hero visits them or finds the dungeon map. `goal=` is the room the compass points to. If one dungeon spans several maps, such as floors or a cellar, give each the same name: `dungeon=crypt`. They then share keys, charts and the place the hero comes back to. On the pause screen, up opens the map page, and left and right change floors. Known ways out join the rooms, locked ones in gold, and a black square marks stairs or a door. Weak walls and false walls stay off it until they're opened.

**Beaten enemies** stay down until the hero has been through eight other rooms, falls, or loads a save. Add `remembers=20` to a map to change that, `remembers=all` to keep them down for as long as the hero lasts, or `remembers=0` to bring them back every time.

**After falling**, the hero wakes where they came into the map or dungeon, or at the last `checkpoint`.

### Dark rooms and mazes

```
room cave dark                               // black until lit by a candle, or the `light` command
room woods maze=left,left,right exit=up      // loops until the hero goes left, left, right
```

In a maze, going `exit=` always leads out. The last turn and the exit both need a room on that side.

### Changing a game people have started

You can change a game after people have saves in it. A save remembers things by name, not by their order in the script:

| What | Is remembered by | So |
|---|---|---|
| A room | Its name | Redraw the map as you like, but don't rename the room |
| A chest, treasure, lock, crack, bush, `sale ... once`, or what an enemy `carries` | Its `id=` | Move it, or change what's in it. The old id on a new chest means it's already open |
| One of those with no id | Its kind and place, such as `chest_5_6` | Other lines can come and go around it. To move it, first give it that name: `id=chest_5_6`. The room editor does this for you |
| An event with `once` | Its `on` line | Change what happens under it. If you change the line itself, it happens again |

`npm run check` warns about two things in a room that a save couldn't tell apart.

**Where a save picks up.** However it was made, a saved game carries on from where the hero came into the room. There are two exceptions. A `checkpoint` in the room counts from then on, and so does the spot where the hero steps off a raft, because nobody can come back halfway across. If something now stands there, they step to the nearest open tile. If the room is gone, they wake at their last checkpoint, or at the start, with everything they had.

Saves from before engine 0.2.3 went by place and order. They're brought up to date when they're opened, by the script as it is at that moment. So **open old saves in the new engine and save again before changing the script**. The same goes for saves from before 1.0.2 if you mean to redraw a map, because they may hold a checkpoint without its room's name ([more](STABILITY.md#saves)). Anything already changed since the save was made can't be worked out. What clearly doesn't fit is left alone, so a chest may be full again, and the browser's console lists it.

### Jumping about while testing

```
jump "The dark cave" cave 7 8 up            // a name, then ROOM X Y FACING
  give lantern quietly
  set met_elder
```

In developer mode, the title screen has "Jump to..." and pressing Down on the pause screen opens the same list. Write jumps in story order: choosing one runs every jump above it first, so each only lists what the hero gained since the last. A test run is never saved, so real progress is safe. Press **Restart** to get back to it.

### Checking that it can be finished

`npm run check -- FOLDER` also works out what a player could ever get to, and tells you about rooms, prizes and endings that nobody can. It plays nothing. It starts where the hero starts and keeps adding whatever that opens up. A large game takes several seconds.

```
Out of reach: caves.quest, line 24: This lock needs the Boat Key. The only way to have the Boat Key is behind it. Out of reach because of it: the room "lake" and the ending.
```

Each line names the place to look at, what is wrong there, and what it costs. There are three kinds:

| Line | What it means |
|---|---|
| `Out of reach` | Certain. A room or prize can't be had in any order, or the hero can get stuck for good: a drop with no way back, or a small key used on the wrong door. The check fails, with exit code 1 |
| `Possible trap` | It may be what you meant. The only way out is to fall and wake up elsewhere, coins could run out before something the hero must buy, or a lock stops nobody |
| `Can't tell` | It depends on a condition that is beyond this, such as sums that build on each other. Try that part yourself |

It understands locks, keys, tools, coins, bosses with phases, one-way gates, warps, bars, changes to the ground, and conditions about what the hero has, knows and has done. It counts small keys and coins, and knows that what a returning enemy drops never runs out. It takes for granted that the player wins any fight they have a weapon for, and gets through mazes and countdowns. It doesn't solve block puzzles, and lists the rooms that have one.

So a clean result means it found nothing wrong, and not that the game was played through. The game itself opens and plays either way.

### What goes in a room

| Line | What it is |
|---|---|
| `warp 3 4 -> home 7 8 up` | Takes the hero to another room. `warp 7 9 wide -> ...` covers two tiles. Add `when` at the end for a door that isn't always open |
| `npc 9 8 "Name" sprites=folk palette=folkRed` | A character. Put what they do underneath, or add a second text. `roam=1` lets them wander, `dir=left` sets their facing |
| `sign 9 5 "Text"` | A sign. On a solid tile, such as a bookshelf, only the words are added |
| `chest 5 6 bombs 6` | A chest holding an item, with an optional count. Lines underneath run after it opens |
| `treasure 7 5 vessel` | An item standing in the open, taken once |
| `enemy slime 5 4` | An enemy. Beaten ones stay down for a while (see Dungeons). `carries=smallkey` makes it hold an item and drop it when beaten |
| `lock 7 0 wide "Text"` | A locked door that takes a small key. `needs=gatekey` asks for a certain item instead |
| `shutter 7 11 wide opens=clear` | Bars that drop behind the hero and lift on an event |
| `crack 10 3` | A weak wall that only a bomb opens. On the edge of a room, put one in each room and opening either opens both. A `lock` works the same way. One on only the far side of an edge stops nobody, because the hero comes in on top of it |
| `block 5 5` | A block to push. `heavy` needs a `use=glove` item, and `after=clear` won't move until that event |
| `switch 8 3` | Fires the `switch` event when a block rests on it |
| `stairs 12 9 -> cellar 7 9 up` | A stairway. Unlike a warp it can be hidden: add `appears=found` |
| `bush 6 3` | A bush that fire burns away |
| `falsewall 4 8 tile=X` | Looks like that tile, but the hero can walk through |
| `oneway 4 2 left` | A gate that only lets the hero through in that direction. On the edge of a room, it also stops them coming in from the next one |
| `statue 7 2` | A statue. `shoots=130 shot=fireball` makes it fire, and `wakes=knight` makes it come alive when touched |
| `sale 4 5 bait 5` | An item for sale: X Y ITEM PRICE, then an optional count. `once` sells it one time only. Nobody is charged for something they can't carry or already have |

Any of these can also take:

- `id=NAME`, to name it for `walk`, `face` and `remove`. Give chests and doors an id too (the room editor does), so you can move them later without upsetting [old saves](#changing-a-game-people-have-started).
- `sprite=` and `palette=`, to change how it looks. A `sign` with `sprite=lamp` is a lamp the hero can use.
- `appears=clear`, to stay hidden until an event.
- `fires=NAME` on a `bush`, `crack`, `block` or `lock`, to send that event when it's burned, blown open, pushed or unlocked. This is how you hide a stairway: `bush 12 3 fires=found`, then `stairs 12 3 -> cellar 7 9 up appears=found`.
- `when CONDITION` at the end of the line, to be there only if it's true on entering the room. Conditions about the time or weather are also checked again whenever those change.

### Events

```
  on enter once                    // the first time only
    narrate "It smells of soup."
  on enter when not king_beaten    // each time, if the condition holds
    music boss
  on clear                         // every enemy here is beaten
  on switch                        // a block is on the switch
  on step 7 5 2 1                  // stepping on X Y, optional WIDTH HEIGHT
  on flute                         // the flute is played here
  on loop 3                        // every third time a maze leads back into itself
  on prize                         // your own event, sent with: signal prize
```

`clear`, `switch` and your own signals fire once for each room and are remembered. If something in the room waits on `clear`, its enemies stay gone afterwards.

#### When something gets in the way

Scripts run one at a time, in the order things happened. A script never starts in the middle of another.

| Script | If the hero falls, warps or is carried off first |
|---|---|
| `on clear`, `on switch` and your own signals | Always run, before the hero leaves. They happen only once, so a prize can depend on them |
| `on defeat` and `on beaten`, and what comes with a chest, a treasure or something bought | The same |
| `on enter`, `on step`, `on flute`, `on loop`, and those for the time and weather | Dropped if the hero leaves before they start. They come round again, and `once` isn't used up |

- A `warp` ends its own script, so put prizes above it. A signal sent just before a `warp` is still answered first.
- `finish` ends the game there and then. Nothing else runs. With a `save` above it, the game is saved as the closing screen comes up, so nobody can come back to a finished game without having seen it.
- A countdown that runs out in a `code` or `terminal` skips the rest of that script for good, even in an event that happens once. Where a countdown may be running, ask for codes in something the player can use again, such as an `npc` or a `sign`.
- `save` waits until the script and any others in line are over. So nobody can come back to half a scene, however they close the page. Autosave does the same.

## Time and weather

A game has no clock unless you add one to its game block:

```
game "My Quest"
  clock minutes=12 dawn=6 dusk=19 starts=8   // these are the values if you just write: clock
```

`minutes` is how long a whole day takes to play. `starts` is the hour a new game begins. Time stands still while someone talks and on the pause screen, which shows the day and hour. Hours run from 0, midnight, to 23.

```
map overworld "The Hollow Wilds" music=wilds outdoors weather=clear:6,rain:3,fog
  row wood village
```

- `outdoors` means it gets dark there at night. Tiles marked `glow` stay lit.
- `weather=rain` means it always rains there. A list picks between them, and `clear:6` is six times as likely as `fog`. The weather may turn every three hours, or every two minutes in a game with no clock.
- The kinds are `clear`, `rain`, `storm`, `fog` and `snow`. They change how a place looks and sounds. What they do to the hero is up to your scripts.

**Conditions.** `hour`, `day` (1 on the first day) and `night` (from `dusk` until `dawn`) work in a game with a clock. `weather rain` is true if it's raining on this map, and `weather rain in overworld` asks about another one.

```
room village
  warp 3 4 -> shop 7 8 up when hour >= 8 and hour < 20       // the shop keeps hours
  on step 3 4 when hour < 8 or hour >= 20
    narrate "Closed until 8."
  npc 9 8 "Pip" sprites=folk palette=folkGreen "Off home at dusk!" when not night
  enemy bat 5 5 when night                                   // comes out after dark
  enemy shade 8 8 when weather fog
```

These come and go as the time or weather changes, even while the hero is in the room. An enemy that leaves this way doesn't count as beaten. A condition that also uses `random` is only checked on entering.

**Events**, for as long as the hero is in the room:

```
  on night                         // night falls. `on day` is dawn
  on hour 20                       // the clock reaches 8 in the evening
  on weather rain                  // it starts to rain. `on weather` is any change
```

**Commands**

| Command | Does |
|---|---|
| `time 20` | Fades out and back in at the next 20:00. `time dawn` and `time dusk` work too, such as for a night at an inn. Add `quietly` to skip the fade |
| `time stop` and `time go` | Holds the clock, and lets it run again |
| `weather rain` | Sets the weather on this map, until you change it. Add `in MAP` to do it somewhere else |
| `weather back` | Lets the map's own weather return |

Skipping ahead with `time` runs `on hour`, `on night` and `on day` only if the hour it lands on is the one they wait for, or if it turns night into day or back.

The Workshop has all of this to try: take the stairs on the left of the hall down to Fairlight.

## The quest journal

The journal is a page of the pause screen that lists what the hero has been asked to do. A game gets one by writing `quest` blocks:

```
quest lostcat "The lost cat"                       // up to 21 letters
  note "Pip's cat ran off into Tangle Wood, west of the village."
  note "Take the cat home to Pip." when has cat
  note "You have {fish} of 3 fish for the cat." when has cat and fish < 3
```

The journal shows the last `note` whose condition is true, so the notes keep up with the story by themselves. A note can be about 140 letters, and `{braces}` work as they do in speech.

| Command | Does |
|---|---|
| `quest lostcat` | Writes it in the journal. Does nothing if it's already there |
| `quest lostcat done` | Moves it to the bottom of the journal, marked done, for good |

Each shows a short notice once nobody is talking. Add `quietly` to skip that. In conditions, `quest lostcat` is true while it's unfinished, and `quest lostcat done` once it's done:

```
  npc 4 7 "Pip" sprites=folk palette=folkGreen
    if quest lostcat done
      say "She hasn't left my side since."
    else if quest lostcat and has cat
      say "You found her!"
      take cat
      quest lostcat done
    else
      say "Have you seen my cat?"
      quest lostcat
```

The player presses Up twice on the pause screen to read it. The journal is saved with everything else. In the Workshop, Nib in the hall hands out three quests to try.

## Codes, terminals, evidence and countdowns

For games with something to work out. Each is separate, so use only the ones you need. The Workshop has all four in its back office: take the stairs at the top right of the hall. The script is `workshop/codes.quest`.

### Codes

`code` asks the player to type something in.

```
  sign 14 4 sprite=keypad palette=screen
    code "Enter the PIN." digits=4
      answer "1986"
        sound unlock
        signal dooropen
      answer "0000"
        narrate "Did you really think that would work?"
      wrong
        narrate "The light stays red."
      leave
        narrate "Maybe later."
```

- With `digits=4` there are four blanks and only digits to choose from. `length=8` shows eight blanks for letters and digits. With neither, the player can type up to 20 and isn't told how many.
- An `answer` can list several spellings: `answer "GREY" "GRAY"`. Capitals and spaces never matter. Answers can use letters, digits, spaces and `. - @ _`.
- An answer can come from your own numbers, so a PIN can be different in every game: `set pin = random 9999`, then `answer "{pin}"`. With `digits=4`, 0042 and 42 are the same.
- `answer "TEA" when met_elder` only works once that's true.
- `wrong` is for anything else, and `leave` is for backing out. Both are optional.

It asks once. For three tries, put it under `repeat 3`, with a `stop` at the end of each `answer` and of `leave`.

On a keyboard the player just types, then presses Enter. Escape leaves, and with `digits=` so does X, once the blanks are empty. With a gamepad or the touch buttons they pick letters on the screen, and they can also click or tap them. If the game has evidence, a CLUES button opens it there.

### Terminals

A `terminal` is a full screen of green text, for logs, emails and files. Write it as a block of its own, then open it with the command of the same name:

```
terminal doorlog "DOOR LOG"                  // up to 22 letters
  "MON 08:58  TINKER   IN"
  "MON 17:05  TINKER   OUT"
  ""
  "THU 03:12  MOTH     IN" id=intruder
  "FRI 08:59  {boss}   IN" when boss > 0

room records
  sign 4 3 sprite=computer palette=screen
    terminal doorlog
```

A line fits 29 letters, and longer ones wrap. Spaces are kept, so columns line up. Up and down scroll, and left and right turn a page.

To have the player pick out a line, give it an `id=` and say what happens:

```
    terminal doorlog
      pick intruder
        narrate "Nobody called Moth works here."
      wrong
        narrate "That looks like an ordinary day."
      leave
        narrate "Better look again later."
```

A `pick` closes the terminal and runs its lines. After `wrong` it stays open, so they can try again. Put `stop` under `wrong` to allow only one try.

### Evidence

Evidence is a page of the pause screen that keeps the clues the hero has found. A game gets one by writing `clue` blocks:

```
clue torn "A torn note"                      // up to 25 letters
  note "MBOUFSO\n\nIn pencil: B is really A"
  note "It says LANTERN." when safe_open
```

`clue torn` puts it in the evidence and shows a short notice. Add `quietly` to skip that. Finding it again does nothing. In conditions, `clue torn` is true once it's been found.

Unlike the journal, it shows every `note` whose condition is true, so a clue can grow. The newest clue comes first. A line of a note fits 25 letters, `\n` starts a new one, and one note can be 9 lines.

### Countdowns

```
scene caught
  narrate "They traced you."
  warp cell 7 7

scene break_in
  countdown 60 "Trace" then caught           // seconds, an optional label, then the scene to run at zero
```

`countdown stop` ends it. `countdown left` is the number of seconds left, or 0 if none is running, for conditions and text: `"{countdown left} seconds left!"`.

- It runs while the hero moves about, types a code, or reads a terminal. It holds while anyone talks and on the pause screen.
- If it reaches zero in the middle of a code or terminal, that closes, the rest of that script is skipped, and the scene runs.
- Only one runs at a time. Starting another replaces it.
- It follows the hero from room to room, and it's saved. After a fall it starts again with the full time.
- When two things fall on the very same step (a sixtieth of a second), time runs out before the hero moves or a key counts. A hero who reaches the way out, the last key or the right line a step before zero has made it, and what that starts runs first. A hero who has fallen has only fallen: zero doesn't count on top of it.

## Story commands

These go under a character, an event, an item's `on use`, or a scene.

**Talking**

| Command | Does |
|---|---|
| `"Hello"` or `say "Hello"` | Speaks. Inside an npc, their name is shown |
| `say "Mole" "Hello"` | Speaks as someone else |
| `narrate "Text"` | Text with no name |
| `ask "Question?"` | A choice. See below |

Put a value in text with braces: `"You have {coins} coins."`

```
ask "Buy a tonic?"
  option "Yes" when coins >= 15
    take coin 15
    give tonic
  option "No"                      // pressing B picks the last option
    say "Suit yourself."
```

**Remembering and deciding**

| Command | Does |
|---|---|
| `set met_elder` | Remembers something. It counts as 1 |
| `set score = score + 5` | Stores a number |
| `clear met_elder` | Forgets it, back to 0 |
| `if` / `else if` / `else` | Decides |
| `repeat 3` | Runs the lines underneath that many times |
| `run NAME` | Runs a scene |
| `stop` | Ends this script here |

Conditions can use `has ITEM`, `count ITEM`, `full ITEM` (no room for more), `coins`, `keys`, `health` and `max_health` (both in half hearts), `random 6`, the time and weather (see [above](#time-and-weather)), `quest NAME` (see [above](#the-quest-journal)), `clue NAME` and `countdown left` (see [above](#codes-terminals-evidence-and-countdowns)), your own names, `and`, `or`, `not`, `== != < > <= >=`, `+ - * / %` and brackets. Division rounds down. Anything never set is 0.

**Things and health**

| Command | Does |
|---|---|
| `give bombs 4` | Holds it up with a fanfare. Add `quietly` to skip that |
| `take coin 15` | Removes some. `take flame all` removes every one |
| `raise bait 4` | Lets the hero carry that many more. The item needs a `max=` |
| `heal 2` or `heal all` | Restores half hearts |
| `hurt 1` | Takes half hearts, but never the last one |

**Staging**

| Command | Does |
|---|---|
| `wait 60` | Pauses. 60 is one second |
| `music boss` or `music none` | Changes the song |
| `sound secret` | Plays an effect |
| `shake 20` | Shakes the screen |
| `walk elder left 3` | Walks someone that many tiles. Use `hero` for the hero |
| `face elder up` | Turns someone |
| `remove elder` | Takes something out of the room for good |
| `change 3 4 "."` | Changes a tile for good: X Y, optional WIDTH HEIGHT, then the new tile |
| `change "o" "-"` | Changes every tile of one kind, such as draining a pool |
| `change back` | Puts the room's tiles back as they were drawn |
| `checkpoint` | The hero comes back here after falling, until they enter another map or dungeon |
| `spawn slime 5 4` | Brings an enemy into the room |
| `light` and `darken` | Lights a dark room, or puts it out |
| `time` and `weather` | See [Time and weather](#time-and-weather) |
| `quest NAME` | See [The quest journal](#the-quest-journal) |
| `code`, `terminal`, `clue` and `countdown` | See [Codes, terminals, evidence and countdowns](#codes-terminals-evidence-and-countdowns) |
| `signal prize` | Fires your own event in this room |
| `warp ROOM X Y up` | Moves the hero. The script ends there |
| `save` | Saves the game, [once the script is over](#when-something-gets-in-the-way) |
| `equip bow` | Puts an item in the hero's hand, ready for B |
| `finish "Words" "More words"` | Ends the game and shows the closing screen |

Add `in ROOM` to the end of any `change` to do it somewhere else, such as `change 7 11 2 1 "=" in lake`. If the ground turns solid under the hero, they step to the nearest open spot.

A scene is a script with a name, for reuse:

```
scene roll_dice
  set roll = random 6
  say "Pip" "I rolled a {roll}..."
```

## Items

```
item bombs "Bombs" sprite=bomb palette=bomb use=bomb amount=4
  found "You got # Bombs!"         // # becomes the count

item tonic "Red Tonic" sprite=potion palette=potion
  on use                           // makes it a B-button item
    take tonic
    heal all
```

`use=` says how it works. Leave it out for a keepsake. The item named by `weapon=` in the game block is swung with A.

**Picked up:** `coins`, `key` (small key), `heart` (one more heart for good), `heal`, `freeze` (every enemy in the room stands still. One that's out of sight, in the air or shut stops as soon as it can be hit), `map` and `compass` (for the dungeon they're found in).

Add `follows=NAME` and the item walks behind the hero on foot, using the sprites `NAME1` and `NAME2`, drawn facing right. Several can follow in a line.

**Work by being owned:**

| `use=` | Does |
|---|---|
| `sword` | A stronger sword. The best one owned is used. `power=2` is two hits in one |
| `shield` | `power=2` also stops shots marked `shield=2` |
| `armor` | Divides damage by `power=`. `wear=PALETTE` recolors the hero |
| `raft` | Sails from a tile marked `dock`, straight across water to the far side, even several rooms away. It stays put if there is no land to walk on there |
| `ladder` | Spans one tile of water or a gap |
| `glove` | Pushes heavy blocks |
| `masterkey` | Opens every plain lock |

**Used with B:**

| `use=` | Does |
|---|---|
| `bomb` | Drops a bomb |
| `boomerang` | Stuns enemies and fetches small things. `range=` is in tiles. Add `runs` for an animal that dashes along the ground, and fetches treasure too |
| `bow` | Fires `shot=`. `ammo=coin cost=1` says what each arrow uses up |
| `wand` | Fires `shot=`. With the item named by `ignites=`, it leaves a fire behind |
| `candle` | Throws a flame and lights the room, once each visit. `power=2` has no limit |
| `flute` | Fires `on flute` in the room. If nothing answers, the item's own `on use` runs. `sound=` changes the tune |
| `lamp` | Lights a dark room. If it's already lit, the item's own `on use` runs |
| `bait` | Draws every enemy marked `hungry` |

`max=8` limits how many can be carried. `flutters` makes an item drift about when it's dropped or standing in the open.

### Shots

What bows, wands, statues and enemies fire:

```
shot fireball sprite=pellet palette=ember speed=1.8 power=1 shield=2
```

`shield=2` needs a stronger shield, and `shield=none` can't be stopped. Add `aims` to turn the picture the way it flies, `spins`, `returns` to come back like a boomerang, or `ghostly` to pass through walls. How hard the hero's own arrows and spells hit is the `power=` of the bow or wand.

## Enemies

```
enemy redslime sprites=slime1,slime2 palette=slimeRed health=3 touch=1 behavior=hop speed=1.1 drops=heart:35,coin:40
  on defeat                        // optional
    set slimes = slimes + 1
```

| Behavior | Moves like |
|---|---|
| `hop` | Hops a tile, rests, repeats |
| `fly` | Flutters over everything |
| `walk` | Patrols, and shoots when lined up if `shoots=95` is set (steps between shots, at least 61) |
| `charge` | Wanders, then rushes when the hero is straight ahead |
| `jump` | Springs about in long arcs |
| `burrow` | Travels underground. The last sprite is the mound |
| `surface` | Pops out of water to shoot. The last sprite is the ripple |
| `teleport` | Appears in line with the hero, casts, vanishes. With `unseen` it never shows itself |
| `trap` | Waits, and rushes when the hero crosses its row or column |
| `lurk` | Creeps out of the walls. Pair it with `grabs` |
| `spin` | Whirls about, and can only be hurt while resting |
| `tumble` | Bounces down the screen over and over. Can't be beaten |
| `turret` | Stays put, opens to shoot. Only hurt while open |
| `snake` | A long body, one piece for each point of health. The second sprite is the body |
| `pace` | A boss that paces and fires a fan of `spread=3` shots. With `blinks=150` it's only hurt while its eye is open |
| `leap` | A 32 by 24 boss that leaps. Meaner at half health, with `summons=slime` and `palette2=`. For more than that, see [Phases](#phases) |

`health` is sword hits, `touch` is half hearts, and drops are percentages. New kinds of movement are written in `engine/behaviors.js`.

### Traits

Mix any of these with any behavior.

| Option | Does |
|---|---|
| `shot=NAME` | What it shoots. `spread=3` fans out that many |
| `armor=front` | Blows from the front bounce off |
| `immune=arrow,fire` | These do nothing |
| `weak=arrow` | Only these hurt it |
| `fatal=arrow` | These beat it in one hit |
| `exposed=90:150` | Can be hurt for 90 steps, when it flashes, and then not for 150, over and over. It starts out safe |
| `finisher=arrow` | At zero health it drops, then gets back up unless this ends it. Lines under `on beaten` run each time it drops, such as `equip silverbow` as a hint |
| `splits=slime:2` | A blow that doesn't beat it splits it into that many |
| `leaves=NAME` | Another enemy appears where it fell |
| `limbs=NAME:4:ring` | Grows that many of another enemy: `fixed` around it, circling in a `ring`, or on a `neck` |
| `guarded` | Can't be hurt while it has limbs |
| `eats=2` | Safe until it's dazed by a blast. Swallowing a bomb does this much damage |
| `grabs` | Carries the hero back to the entrance |
| `swallows` | Holds the hero until beaten. `swallows=greatshield` eats that item too |
| `jinx=240` | Its touch stops the sword for that many steps. `jinx=forever` lasts until something with `jinx=cure` is touched |
| `leader` | When it falls, the rest like it fall too, and so do helpers it called in a phase |
| `hungry` | Goes for bait |
| `invincible` | Can't be hurt, and doesn't count for `on clear` |

### Phases

A boss can change as it is worn down. Each `phase` names the health it starts at, then what is different from there on:

```
enemy boiler sprites=boiler1,boiler2 palette=boiler health=14 behavior=pace speed=0.5 shoots=130 shot=fireball finisher=arrow
  phase 10 speed=0.25 summons=cinder:2 guarded
    narrate "While the cinders burn, the boiler can't be hurt."
  phase 6 behavior=leap exposed=130:110
    shake 40
  on beaten
    narrate "It's down. An arrow would put it out for good."
  on defeat
    set boilers = boilers + 1
```

- **What can change:** `behavior`, `sprites`, `palette`, `touch`, `speed`, `shoots`, `shot`, `spread`, `blinks`, `armor`, `weak`, `immune`, `fatal` and `exposed`. A change lasts until a later phase changes it again. To drop a trait, write `weak=any`, or `none` for `immune`, `fatal`, `armor` and `exposed`.
- **Limits:** pictures must keep the same size. A phase can't change to `trap`, `tumble`, `surface` or `snake`, and an enemy with `splits` can't have phases.
- **Helpers:** `summons=cinder:2` brings in two of another enemy, somewhere the hero can get to. With `guarded`, nothing hurts the boss until they are all beaten. For an exact place, use `spawn` in the lines underneath instead.
- **The lines underneath** run once, when the phase starts.

The rules:

| When | What happens |
|---|---|
| One blow goes past several phases | They all start, in order. No script or helper is skipped |
| A blow beats it outright | The phases it hadn't reached never start. With `finisher`, the first drop starts them all |
| It gets back up, with `finisher` | It stays in its last phase, at half health |
| The hero falls, or leaves before the room is clear | The fight starts over from the first phase, without the helpers. The scripts of its phases run again |
| It falls with helpers left | The room isn't clear until they are beaten too, unless it is a `leader` |

Because a fight can start over, give the prize in the room and not in a phase: a chest with `appears=clear`, or lines under `on clear`, come only once. `on defeat` runs every time it is beaten.

The Workshop has this boss to copy, in `workshop/foundry.quest`.

### Ways to hit something

The ways to hit something are `sword`, `beam`, `arrow`, `boomerang`, `fire`, `magic`, `bomb` and `flute`. An enemy bigger than 16 by 16 only needs bigger art.

## Art

```
palette slimeRed 07 16 36          // 3 colours for sprites, 4 for tiles
sprite slime1                      // . is clear, 1 to 3 pick a colour
  ......1111......
  ....11222211....
sprite king1 mirror                // draw the left half only
tile ~ tWater1 tWater2 palette=water solid low
```

Characters and tiles are 16 by 16. Two pictures on a tile animate it. `solid` blocks walking, and `low` lets shots fly over. `water` can be sailed and bridged by the ladder, `gap` only bridged, `dock` is where the raft leaves from, and `glow` gives light in dark rooms. To use a character again on another map, see [Tiles for one map only](#tiles-for-one-map-only). Characters can have one sprite (`elder`) or three (`folkDown`, `folkUp`, `folkSide`).

Colours are codes from the console's fixed palette. The second digit is the hue, and the first is how light it is, from 0 (dark) to 3 (pale). Usable codes are 00 to 0C, 10 to 1C, 20 to 2C and 31 to 3C, plus 0F black and 2D dark grey.

| Second digit | 0 | 1-2 | 3-4 | 5-6 | 7-8 | 9-B | C |
|---|---|---|---|---|---|---|---|
| Hue | grey, white | blue | purple, pink | red | orange, gold | green | teal |

## Music and sound

```
song village bpm=108
  lead    e5 . d5 c5 | g4 . - -    // each step is an eighth note
  harmony c4 e4 g4 e4
  bass    c3 . g2 .
  drums   k h s h                  // kick, snare, hat
sound coin
  pulse 988 for=0.05 volume=0.1
  pulse 1319 at=0.05 for=0.16 volume=0.1
```

`.` holds a note, `-` is silence and `|` is only for reading. Repeat a line name to carry on. Shorter lines loop, and `song NAME once` plays one time. Sounds use `pulse`, `triangle` or `noise`, then a pitch and an optional end pitch.
