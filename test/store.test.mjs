import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../scripts/store.mjs';
import { readPack, writePack } from '../quest/pack.js';

// Starts a store in an empty folder. `ask` gives [status, answer].
async function open(t) {
  const folder = await mkdtemp(join(tmpdir(), 'quest-')), store = openStore(folder);
  const server = createServer((req, res) => store(req, res, new URL(req.url, 'http://x')));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(async () => { server.close(); server.closeAllConnections(); await rm(folder, { recursive: true }); });
  const ask = async (method, what, query = {}, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/${what}?${new URLSearchParams(query)}`, { method, body });
    return [r.status, r.headers.get('content-type') === 'application/json' ? await r.json() : new Uint8Array(await r.arrayBuffer())];
  };
  const save = (player, by, base, frames, id = 'X') => ask('PUT', 'save', { player, id }, JSON.stringify({ by, base, state: { version: 1, at: { x: 1 }, frames } }));
  return { folder, ask, save };
}

test('the server keeps packages under any name, and only inside its folder', async (t) => {
  const { folder, ask } = await open(t), files = { 'main.quest': 'game "X"' }, pack = await writePack(files);
  for (const id of ['..', '../../evil', 'Caf\u00e9: "2"/\\?', '.hidden']) {
    assert.equal((await ask('PUT', 'game', { id }, pack))[0], 200);
    assert.deepEqual(await readPack((await ask('GET', 'game', { id }))[1]), files);
  }
  assert.deepEqual((await ask('GET', 'store'))[1].games.map((g) => g.id).sort(), ['..', '../../evil', 'Caf\u00e9: "2"/\\?', '.hidden'].sort());
  assert.deepEqual((await readdir(folder)).sort(), ['games', 'saves']);
  assert.equal((await readdir(join(folder, 'games'))).length, 4);
  await ask('DELETE', 'game', { id: '..' });
  assert.equal((await ask('GET', 'game', { id: '..' }))[0], 404);
});

test('the server turns away what isn\'t a package or a save', async (t) => {
  const { ask } = await open(t);
  assert.match((await ask('PUT', 'game', { id: 'X' }, 'junk'))[1].error, /isn't a quest package/);
  assert.equal((await ask('PUT', 'game', {}, 'junk'))[0], 400);
  assert.equal((await ask('PUT', 'save', { player: 'Ann', id: 'X' }, '{"by":"a","state":{}}'))[0], 400);
  assert.equal((await ask('PUT', 'save', { player: 'Ann', id: 'X' }, 'junk'))[0], 400);
  assert.equal((await ask('POST', 'save'))[0], 404);
});

test('a save never writes over one that another browser made since', async (t) => {
  const { ask, save } = await open(t), first = (await save('Ann', 'mac', null, 10))[1].rev;
  const second = (await save('Ann', 'phone', first, 20))[1].rev;
  const [status, theirs] = await save('Ann', 'mac', first, 11);
  assert.deepEqual([status, theirs.state.frames, theirs.rev], [409, 20, second]);
  // The same browser can always go on from its own save, even if it missed the answer.
  assert.equal((await save('Ann', 'phone', first, 30))[0], 200);
  assert.equal((await save('Bo', 'mac', null, 1))[0], 200);
  assert.equal((await ask('GET', 'saves', { player: 'Ann' }))[1].X.state.frames, 30);
  assert.equal((await ask('GET', 'saves', { player: 'Bo' }))[1].X.state.frames, 1);
  assert.deepEqual((await ask('GET', 'store'))[1].players, ['Ann', 'Bo']);
});
