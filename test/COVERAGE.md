# What the play tests cover

Each line is a rule of play, a way it could go wrong, and the test that would notice. `coverage.test.mjs` checks that the tests named here exist, and that every play test in `mechanics.test.mjs` is listed.

| Rule | What could go wrong | Test |
|---|---|---|
| Shield | Lets a shot in from the front | `shield: stops a shot from the front` |
| Shield | Stops shots it shouldn't | `shield: does nothing against a shot from behind`, `shield: does nothing against a shot from the side`, `shield: is away while the sword is out` |
| Shield | The strength of shots and shields is ignored | `shield: a strong shot against` |
| Front armor | Protects from every side, or from none | `armor: turns a blow from the front and not one from behind` |
| Sword | One swing counts several times | `sword: one swing hurts an enemy only once` |
| Sword bolt | Missing at full health, several at once, or there after a hurt | `sword bolt: flies at full health and hits from afar, one at a time`, `sword bolt: stays home after a hurt` |
| Bomb | A weak wall holds, or the blast reaches too far or not far enough | `bomb: opens a weak wall, and hurts nobody who steps back`, `bomb: hurts the hero who stays` |
| Tools | Used up twice, never, or below none | `bomb: only one burns at a time, and the last one leaves the hand empty`, `bow: each arrow costs a coin, and there are none without`, `candle: `, `bait: is used up, and hungry enemies go to it` |
| Raft | Comes ashore inside a rock in the next room, or sails off the map (0.5.0) | `raft: sails on through the next room to the land there`, `raft: stays at the dock if there is only rock at the other end`, `raft: stays at the dock if the sea has no other end` |
| Finishing blow | The boss dies of something else, or can't be finished | `finisher: other blows don\'t end it, and the right one does` |
| Finishing blow | The boss never gets up again | `finisher: left alone, the boss gets up with half its health` |
| Boss phases | Start early, late or twice (0.6.0) | `phases: each starts once, at its health and not before`, `phases: hits one on another count once each` |
| Boss phases | A strong blow skips a phase's script or helpers, or starts them after the fight is over | `phases: a blow past two of them starts both, in order`, `phases: a blow that ends the fight starts none of those left` |
| Boss phases | Helpers don't guard, can't be reached, or leave the room clear too soon or never | `phases: helpers keep it safe until the last one falls, and all must fall for the room to be clear`, `phases: beating it with helpers left doesn\'t clear the room`, `phases: a leader takes its helpers down with it` |
| Boss phases | Hurt while it should be safe | `phases: only hurt while exposed, starting safe` |
| Boss phases | Stuck in a wall when it changes how it moves | `phases: can change how it moves, and it comes down off a wall to do it` |
| Boss phases | A retry starts halfway, or a prize comes twice | `phases: falling starts the fight over, with its scripts`, `phases: leaving halfway starts the fight over, and the prize comes only once` |
| Boss phases | The finishing blow is blocked, or getting up repeats a phase | `phases: with a finisher, being dropped starts all that are left, and rising goes back to none` |
| Boss phases | The Workshop's example can't be finished | `phases: the Old Boiler in the Workshop can be beaten, with seed ` |
| Rooms | The hero comes in at the wrong place, or bounces between warps | `rooms: walking off the edge comes in on the other side, and back`, `rooms: a warp leads there, and the hero doesn\'t bounce back` |
| Rooms | Leaving halfway makes a room impossible to clear | `rooms: beaten enemies stay down next door, and an unfinished room can still be cleared` |
| Locks | Takes a second key, or shuts again after a reload | `lock: takes one key, and stays open from both sides and after a reload` |
| Falling | Loses belongings, or wakes in the wrong place | `falling: wakes at the checkpoint with full hearts and everything the hero had` |
| Falling | Unsaved play leaks into the save | `falling: going back to the title keeps only what was saved` |
| Puzzles | Solved ones undo themselves, or the prize is lost | `puzzle: a block on its plate opens the way for good` |
| Puzzles | A wrong push can't be put right | `puzzle: a block pushed wrong is back in place after leaving` |
| Stopwatch | A stopped enemy can't be beaten (0.2.2) | `stopwatch: an enemy stopped just after a blow can still be beaten`, `every kind of enemy that can be beaten still can be once time has stopped, whatever it was doing` |
| Winning | The prize is lost by falling in the same step (0.2.2) | `winning: the prize is there even if the hero falls in the same step` |
| Winning | The prize is lost by leaving in the same step (0.2.2) | `winning: the prize is there even if the hero leaves in the same step` |
| Scripts | A warp, stairs or being carried off drops a prize that was won | `interrupted: a signal\'s prize is given before the script that sent it warps away`, ` at the moment the last enemy falls doesn't cost its prize`, `interrupted: a treasure lying on the stairs is taken before they lead away` |
| Scripts | Two things at once, and one is lost | `interrupted: two treasures touched at once are both taken` |
| Scripts | A one-time event answers twice | `interrupted: a plate pressed again, or left and come back to, answers only once` |
| Countdowns | Run out in the middle of talk, or cost a prize | `interrupted: a countdown holds while someone talks, and its scene waits its turn`, `interrupted: running out of time in the same step as the last blow still gives the prize` |
| Countdowns | Making it and running out both count, neither does, or something is paid twice (1.0.2) | `countdown: over the edge of a room`, `countdown: down the stairs`, `countdown: onto the spot where a scene starts`, `countdown: with an autosave on the way through`, `countdown: typing the last key of a code`, `countdown: picking the right line on a terminal` |
| Countdowns | Go on while someone talks, count on top of a fall, or run out twice after a reload | `countdown: holds while someone talks and on the pause screen, however little is left`, `countdown: a fall on any step around zero is either a fall or being caught, never both`, `countdown: a save with one step left, or none, runs out once` |
| Prizes | One the way on depends on is lost or comes twice when the page is closed, or the hero falls or leaves with the last blow | `prize: ` |
| Endings | Half a decision is saved | ` with the page closed at any step, is still open or wholly made` |
| Endings | A game that saves as it ends can be left without its ending (1.0.2) | `decision: one that saves and ends the game shows its ending, whenever the page is closed` |
| Out of sight | The game goes on while the page is hidden, or makes up for the time after (1.0.2) | `out of sight, the game stands still, and makes up for nothing afterwards` |
| Keyboard | Enter on a number pad does nothing, presses twice, or takes a key that the page's own buttons need (1.0.4) | `ENG-003: ` |
| Tilesets | One map's tiles turn up on another, in walking, changed ground, false walls, light, the chart or the checks (1.1.0) | `tileset: ` |
| Names of pages | A game's own name is missing somewhere, or a game without one changes (1.1.0) | `names: ` |
| Room pictures | A long game fills the memory of a phone, or the room on screen is dropped (1.1.0) | `pictures: ` |
| Gamepad | Unplugged, it leaves a button down, presses twice, or takes held keys with it (1.0.2) | `gamepad (pretend): unplugged at any moment, it lets go, repeats nothing, and the keyboard carries on` |
| Starting over | The old game acts on the new one, or the screen stays dark | `the old game can't reach into the new one`, `a fade always ends, even if what it was for goes wrong` |
| Saves | Closing the page in the middle of a scene loses or repeats part of it | `closing the page: a script that saves halfway never loses its later lines, or repeats its earlier ones`, `closing the page: with autosave on, a scene that goes on in another room is never cut short` |
| Saves | The hero wakes, or is carried back, in another room after the map was redrawn (1.0.2) | `ENG-002: `, `every place a save notes has its room\'s name, from the first step on` |
| Saves | Called saved when nothing has it, or an older copy passes for the newest (1.0.2) | `ENG-001: `, `full storage and no server: says it could be lost, keeps the old copy, and sends the newest once the server is back`, `a save still on its way isn\'t called saved, on the pause screen or by a script, until it gets there` |
| Saves | Playing on, or carrying on from a save, changes what was saved (1.0.3) | `ENG-004: ` |
| Saves | Chests refill or doors shut when a script changes | `a save from 0.2.1 survives ` |
| Pause screen | Something the hero carries can't be seen or picked, because there is so much of it (0.9.0) | `with more tools than fit on the pause screen, the one picked is always in sight`, `with more belongings than fit on the pause screen, the rest are on pages of their own` |
| Whole game | Something along the way can't be done | `Lantern Hollow can be finished: the dungeon, its puzzle and its king, then a reload, the treasures and the ending`, `Lantern Hollow can be finished with seed ` |
| Whole game | Something breaks when played in an unexpected way | `random buttons do no harm in ` |
| Chance | The same seed gives another game | `chance: a seed and the same buttons give the same game, and another seed a different one`, `chance: two games side by side don\'t disturb each other` |
| Chance | A normal game always goes the same way | `chance: without a seed it is left to the browser` |
| Replays | A change goes unnoticed, or is blamed on the wrong step | `replay: names the first step that goes another way, and what is different there` |

`npm run soak` plays on for as long as it is told to, and `npm run test:browser` tries the page in a real browser. [docs/TESTED.md](../docs/TESTED.md) has the results of both.

Not covered by playing: ladders, mazes, time and weather, codes and terminals. The random buttons reach some of those, and `quest.test.mjs` tests parts of them directly.
