# What 1.0.0 has been tried on

Checked on 2026-12-27, on a rented Linux machine with 4 cores of an Intel Xeon at 2.6 GHz, no graphics card and no speakers. Nobody has yet gone through this list on a phone, a tablet, a Mac or a Windows computer. One player with an iPhone Duo says the page looks good there, without details of what was tried.

## Browsers

`npm run test:browser` plays the page through a real browser's own driver. All 13 checks and both speed measurements below pass in each of these:

| Browser | Version | Stands in for |
|---|---|---|
| Chrome | 159.0.8154.112, the current one | Chrome and Edge |
| Firefox | 162.0 | Firefox |
| WebKitGTK MiniBrowser | 2.52.6 | Safari, which has the same engine but not the same sound, touch or storage limits |

What is checked: keyboard, touch and mouse on the pad, sound starting on the first press and muting, a save carried on after closing the page, another tab in front, opening and saving a `.qpkg`, full storage, the single file opened from the disk, and a server that goes away in the middle of a game and comes back.

- The gamepad is pretend: a stand-in for the browser's own list of gamepads. No real one was plugged in.
- Touch is the driver's, on a desktop browser. The page's layout was also looked at in Chrome at the sizes of 13 phones, and folded in the middle of a game with the pad held.
- WebKitGTK never told the page that another tab was in front, so stopping and carrying on there is checked in Chrome and Firefox only.

**Not gone through:** Safari itself on a Mac, iPhone or iPad. Any real Android phone. Windows. A real gamepad. A real phone going to sleep in the middle of a game, or a call coming in.

To try another browser, start its driver and give its address. On a Mac, Safari's comes with it: turn on **Allow remote automation** in its developer settings, then

```
npm run build
safaridriver -p 4444
npm run test:browser -- http://localhost:4444
```

## Speed

The game runs at 60 steps a second. A frame has 16.7 ms to do its work in.

| Where | Chrome 159 | Firefox 162 | WebKitGTK 2.52 |
|---|---|---|---|
| The Workshop's hall, 11 things | 0.5 to 2.3 ms | 1 to 3 ms | 3 to 12 ms |
| A crowd of 40 in a storm, 84 things with their shots | 1.6 to 6.4 ms | 1 to 5 ms | 11 to 22 ms |

The work is the median, then the slowest one in a hundred. This machine draws without a graphics card, which WebKitGTK feels most: it showed about 40 frames a second there, and still played at full speed.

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
| Lantern Hollow and the Workshop, on 0.9.0 as it stands | 1 | 24 hours in 53 seconds: 1,665 falls, 1,539 loads, 7,866 rooms, 7,308 saves, 743 new games | Nothing went wrong. 13.3 MB in use after 3 hours, 11.1 MB at the end |
| The same, just before the version number changed | 1000 | 500 hours | Nothing went wrong. 12.4 MB after 125 hours, 11.8 MB at the end |
| [Dwell Time](https://github.com/stevejboyle/8bit-quest-games), the same way | 50000 | 374 hours | Nothing went wrong. 13 to 16 MB throughout |

This is 24 hours of play, not 24 hours on the clock, and it runs without a browser. A page left open for a whole day in a browser hasn't been tried.

## Found and fixed

- A save from a newer engine would have been written over by a new game. Now it's left alone, and the title says why (1.0.0).
- With more than 18 tools, those past the 18th could be picked but not seen. Now the list scrolls to the one in hand.
- With more than 18 other belongings, the rest were never shown. Now they have pages of their own, with names, under Up on the pause screen.

## Known and left alone

- Progress in Safari and in the same page added to the Home Screen is kept apart. That is Apple's doing.
- Safari clears what a site keeps after 7 days of use without a visit. A page on the Home Screen isn't part of that.
- An iPhone can't show a page in full screen, so the button isn't there.
- The Enter key on a number pad doesn't work as Start.
