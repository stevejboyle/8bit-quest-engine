# 1.1.0

Room for much bigger games. Games, packages and saves from every 1.0 carry on as they are.

- **Tiles for one map only.** A tile is named by a single character, and a big game runs out of them. Now a map can have a [`tileset`](SCRIPTING.md#tiles-for-one-map-only) of its own, where a character can mean something else than on other maps.
- **Other names for the journal and the evidence.** `journal "Notebook"` and `evidence "Findings"` in the [game block](SCRIPTING.md#the-game-block) change the page and the notice. Without them, nothing changes.
- **Less memory in a long game.** The engine kept a picture of every room the hero had seen, for as long as the page was open. Now it keeps about the last 20 rooms, in 8 MB, and paints the others again when they're needed. Before, a game of 345 rooms could take up to about 135 MB.

A game that uses either of the first two should say `engine 1.1`. An older engine then asks to be updated.

The format of saves hasn't changed. Ground changed by a script is still saved by its character, so moving a map to another tileset changes what that ground is.

## Going back

Use 1.0.4, commit `5c62f60`. Saves open in both. A game that uses the new words needs 1.1.0.
