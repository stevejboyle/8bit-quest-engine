# 1.0.3

One fix, for [progress kept on a server](../README.md#games-and-progress-on-the-server) while the browser's storage is full or blocked. With room in the browser, or without a server, nothing was wrong and nothing changes. Games, packages and saves from every 1.0 carry on as they are.

- **A save stays as it was when it was made.** While the browser had no room, the page held on to the game in play itself, and not to a copy. So whatever happened after the save got into it too, without anyone saving, and could be sent to the server half a scene later. Falling and choosing **Continue** could also go on from there. And the page thought there was nothing unsaved, so it didn't offer to save before switching games. Now each save is a copy of its own, and so is what the game gets back when it carries on from one.

The format of saves and the script language haven't changed.

## Going back

Use 1.0.2, commit `3c0e4ca`. Saves open in both.
