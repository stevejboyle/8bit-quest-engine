// What 1.0 promised to keep. See docs/STABILITY.md.
// stable/ holds both sample games as 1.0.0 packed them, and a save of each as 1.0.0 wrote it. They stay as they are: if one of
// these tests fails, it's the engine that has to give way, or else its first number that has to go up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readPack, writePack } from '../quest/pack.js';
import { compile, gather } from '../quest/compile.js';
import { commands } from '../quest/commands.js';
import { behaviors } from '../engine/behaviors.js';
import { newState, upgrade, SAVE_VERSION } from '../engine/state.js';
import { play } from './play/harness.mjs';

const get = (name) => readFile(new URL(`stable/${name}`, import.meta.url));
const copy = (v) => JSON.parse(JSON.stringify(v));

for (const name of ['lantern-hollow', 'the-workshop']) {
  test(`${name} as 1.0.0 packed it still opens, without a word of complaint`, async () => {
    const files = await readPack(await get(`${name}.qpkg`));
    assert.deepEqual(compile(files).warnings, []);
    assert.deepEqual(await gather('main.quest', async (f) => files[f]), files);
    assert.deepEqual(await readPack(await writePack(files)), files);
  });
  test(`${name}: a save from 1.0.0 carries on with everything in it`, async () => {
    const files = await readPack(await get(`${name}.qpkg`)), saved = JSON.parse(await get(`${name}.json`));
    // A newer engine may add to a save, but what was there has to stay.
    const now = upgrade(copy(saved));
    for (const k in saved) assert.deepEqual(now[k], saved[k], k);
    const t = await play({ files, seed: 1, record: false });
    t.slot.write(copy(saved)); await t.reload();
    await t.step(5); await t.tap('a'); await t.until(() => t.w); await t.step(2);
    const { state } = t.w;
    assert.equal(t.w.room.id, saved.at.room);
    for (const k of ['items', 'coins', 'maxHp', 'equipped', 'journal', 'clues', 'charts', 'keyring', 'limits', 'terrain', 'skies', 'vars', 'seed']) assert.deepEqual(state[k], saved[k], k);
    for (const k of ['flags', 'seen', 'checkpoint', 'entrance']) assert.deepEqual({ ...state[k], ...saved[k] }, state[k], k);
  });
}

test('every command, behavior and note in a save that 1.0.0 had is still there', async () => {
  const had = JSON.parse(await get('words.json')), now = { commands: Object.keys(commands), behaviors: Object.keys(behaviors), save: Object.keys(newState({})) };
  for (const kind in had) assert.deepEqual(had[kind].filter((w) => !now[kind].includes(w)), [], kind);
  assert.equal(SAVE_VERSION, 1);
});
