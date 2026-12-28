# 1.0.2

Four fixes. Games, packages and saves from 1.0.0 and 1.0.1 carry on as they are.

- **A save the browser has no room for is no longer passed over for an older one.** This was only with [progress kept on a server](../README.md#games-and-progress-on-the-server). With the browser's storage full, the game said it had saved, but it read and sent the older copy. Now the newest one counts, and nothing is called saved until the browser or the server has it. While neither does, the page says so, and asks before it closes. In a browser without a server, a save that failed is now also shown on the page, for autosaves too, and not only on the pause screen.
- **The hero wakes in the right room after a map was redrawn.** Where they wake after a fall, and where they are carried back to, was noted by its place on the map. Now it's noted by the room's name, as everything else is. This only mattered to people with a save from before the map was changed.
- **A game that saves as it ends can't lose its ending.** Closing the page between the save and the closing screen left a finished game that never showed it. Now it's saved as that screen comes up, which also says so.
- **The game stands still while its page is out of sight in Firefox too.** Firefox kept calling it about once a second, and each time it played up to five steps. So another tab in front slowed a fight down to a crawl, but didn't stop it. A page that comes back after a while, or a computer that wakes up, also no longer makes up for a few of the steps it missed.

Smaller things:

- Unplugging a gamepad no longer lets go of keys that are held down at that moment.
- The guide says [who comes first](SCRIPTING.md#countdowns) when a countdown runs out on the very step something else happens. The rule hasn't changed.

## Saves from 1.0.1 and before

If you're about to redraw a map that people have saves in, those saves should be opened and saved again in 1.0.2 first. One that wasn't may still wake the hero in another room, and nothing in it can tell which room was meant. [What happens then, and how to put it right](STABILITY.md#saves).

## Going back

Use 1.0.1, commit `fa2fcd2`. Saves open in both. On a server, going back drops the marks that saves carry since 1.0.2, and with them these fixes. Nothing else changes.
