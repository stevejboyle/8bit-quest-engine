// Slower runs, kept apart so that `npm test` stays quick: npm run test:long
// RUNS sets how many, and FIRST the first seed, such as RUNS=200 FIRST=1000.
import assert from 'node:assert/strict';
import { gameFiles } from '../../scripts/files.mjs';
import { playTest } from '../play/harness.mjs';
import { playHollow } from '../play/hollow.mjs';

const runs = +(process.env.RUNS || 12), first = +(process.env.FIRST || 2), seeds = Array.from({ length: runs }, (_, i) => first + i);
const files = await gameFiles('game');

// Different luck each time: other moves from the enemies, other drops, now and then a fall. It must always be possible to finish.
for (const seed of seeds) playTest(`Lantern Hollow can be finished with seed ${seed}`, { files, seed }, async (t) => { assert.ok((await playHollow(t)).said.includes('the ending')); });
