# Scripting guide

A game is a set of `.quest` text files. The engine starts at `game/main.quest` and reads whatever it includes. Order doesn't matter, and you can split things over as many files as you like: one per chapter works well.

**Trying changes.** On the game page press **Edit script**, change something, and press **Run** (Ctrl or Cmd + Enter). You stay where you are. Those edits live only in your browser, so use **Copy** to paste keepers into the real file. Or edit the files directly and refresh. `npm run check` checks every file without a browser.

**The rules**

- Indent with spaces. Lines indented under another line belong to it.
- Text goes in `"quotes"`. Names are letters, numbers and `_`.
- `//` starts a comment.
- Mistakes stop the game from loading and name the file and line.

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

`sprites=hero` uses the sprites `heroDown`, `heroUp`, `heroSide1` and `heroSide2`.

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
| `~` water, `=` bridge | `%` black, solid | |

### What goes in a room

| Line | What it is |
|---|---|
| `warp 3 4 -> home 7 8 up` | Takes the hero to another room. `warp 7 9 wide -> ...` covers two tiles |
| `npc 9 8 "Name" sprites=folk palette=folkRed` | A character. Put what they do underneath, or add a second text. `roam=1` lets them wander, `dir=left` sets their facing |
| `sign 9 5 "Text"` | A sign |
| `chest 5 6 bombs 6` | A chest holding an item, with an optional count. Lines underneath run after it opens |
| `treasure 7 5 vessel` | An item standing in the open, taken once |
| `enemy slime 5 4` | An enemy. They return when you do |
| `lock 7 0 wide "Text"` | A locked door that takes a small key. `needs=gatekey` asks for a certain item instead |
| `shutter 7 11 wide opens=clear` | Bars that drop behind the hero and lift on an event |
| `crack 10 3` | A weak wall that only a bomb opens |
| `block 5 5` | A block to push |
| `switch 8 3` | Fires the `switch` event when a block rests on it |

Any of these can also take:

- `id=NAME`, to name it for `walk`, `face` and `remove`. Give chests and doors an id too: saves remember them by it, so you can reorder the room later without upsetting old saves.
- `appears=clear`, to stay hidden until an event.
- `when CONDITION` at the end of the line, to be there only if it's true on entering the room.

### Events

```
  on enter once                    // the first time only
    narrate "It smells of soup."
  on enter when not king_beaten    // each time, if the condition holds
    music boss
  on clear                         // every enemy here is beaten
  on switch                        // a block is on the switch
  on step 7 5 2 1                  // stepping on X Y, optional WIDTH HEIGHT
  on prize                         // your own event, sent with: signal prize
```

`clear`, `switch` and your own signals fire once for each room and are remembered. If something in the room waits on `clear`, its enemies stay gone afterwards.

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

Conditions can use `has ITEM`, `count ITEM`, `coins`, `keys`, `health` and `max_health` (both in half hearts), `random 6`, your own names, `and`, `or`, `not`, `== != < > <= >=`, `+ - * / %` and brackets. Division rounds down. Anything never set is 0.

**Things and health**

| Command | Does |
|---|---|
| `give bombs 4` | Holds it up with a fanfare. Add `quietly` to skip that |
| `take coin 15` | Removes some. `take flame all` removes every one |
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
| `signal prize` | Fires your own event in this room |
| `warp ROOM X Y up` | Moves the hero. The script ends there |
| `save` | Saves the game |
| `finish "Words" "More words"` | Ends the game and shows the closing screen |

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

`use=` can be `coins`, `key` (small key), `heart` (one more heart for good), `heal`, `bomb`, or nothing for a keepsake. The item named by `weapon=` in the game block is swung with A.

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
| `turret` | Stays put, opens to shoot. Only hurt while open |
| `leap` | A 32 by 24 boss that leaps. Meaner at half health, with `summons=slime` and `palette2=` |

`health` is sword hits, `touch` is half hearts, and drops are percentages. New kinds of movement are written in `engine/behaviors.js`.

## Art

```
palette slimeRed 07 16 36          // 3 colours for sprites, 4 for tiles
sprite slime1                      // . is clear, 1 to 3 pick a colour
  ......1111......
  ....11222211....
sprite king1 mirror                // draw the left half only
tile ~ tWater1 tWater2 palette=water solid low
```

Characters and tiles are 16 by 16. Two pictures on a tile animate it. `solid` blocks walking, and `low` lets shots fly over. Characters can have one sprite (`elder`) or three (`folkDown`, `folkUp`, `folkSide`).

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
