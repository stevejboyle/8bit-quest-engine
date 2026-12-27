// A whole game, from the title screen to the ending, by a player that only presses buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameFiles } from '../scripts/files.mjs';
import { playTest } from './play/harness.mjs';
import { playHollow } from './play/hollow.mjs';

const files = await gameFiles('game');

playTest('Lantern Hollow can be finished: the dungeon, its puzzle and its king, then a reload, the treasures and the ending', { files, seed: 1 }, async (t) => {
  const { said, won, kept } = await playHollow(t);
  assert.deepEqual(said, ['the key in the wood', 'the bombs in the crypt', 'the weak wall', 'the block puzzle', 'the heavy door', 'the king', 'a save and a fresh start', 'the treasures', 'the ending']);
  assert.deepEqual(kept, won);
  assert.equal(won.flame, undefined, 'the flame was still on the floor when the page was closed');
});
