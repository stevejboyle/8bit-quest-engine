// Progress kept on a server: the real library, queue and store together, with storage that fills up and connections that drop.
// Only the browser's storage and its connection are pretend. Each browser has its own, and `open` starts the page afresh in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../scripts/store.mjs';
import { newState, SaveSlot } from '../engine/state.js';

// Whatever a page starts, such as a retry, stays in that page's browser, and ends when the page is closed.
const inside = new AsyncLocalStorage(), here = () => inside.getStore(), forever = new Promise(() => {});
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => here().browser.storage });
const send = globalThis.fetch, later = globalThis.setTimeout;
globalThis.fetch = async (path, options) => { const page = here(), r = page.closed ? forever : await page.browser.fetch(path, options); return page.closed ? forever : r; };
globalThis.setTimeout = (act, ms) => { const page = here(), bell = later(() => { if (!page?.closed) act(); }, ms); return page ? bell.unref() : bell; };

let pages = 0;
const sleep = (ms) => new Promise((done) => { later(done, ms); });
async function until(test_, what) { for (let i = 0; i < 300; i++) { if (await test_()) return; await sleep(10); } throw new Error(`Waited for ${what}`); }
const state = (frames, more) => ({ version: 1, at: { x: 1 }, frames, ...more });

async function server(t) {
  const folder = await mkdtemp(join(tmpdir(), 'quest-')), store = openStore(folder);
  const http = createServer((req, res) => store(req, res, new URL(req.url, 'http://x')));
  await new Promise((done) => { http.listen(0, '127.0.0.1', done); });
  t.after(async () => { http.close(); http.closeAllConnections(); await rm(folder, { recursive: true }); });
  return {
    url: `http://127.0.0.1:${http.address().port}/`,
    kept: async (id = 'X') => { try { return JSON.parse(await readFile(join(folder, `saves/Ann/${id}.json`), 'utf8')); } catch { return null; } },
    async frames(id) { return (await this.kept(id))?.state.frames; },
  };
}

function browser(host) {
  const kept = {};
  Object.defineProperties(kept, Object.fromEntries(Object.entries({
    getItem(k) { if (b.blocked) throw new Error('denied'); return Object.hasOwn(kept, k) ? kept[k] : null; },
    setItem(k, v) { if (b.blocked) throw new Error('denied'); if (b.full) throw new Error('QuotaExceededError'); kept[k] = String(v); },
    removeItem(k) { if (b.blocked) throw new Error('denied'); delete kept[k]; },
  }).map(([k, value]) => [k, { value }])));
  let page = {};
  const b = {
    storage: kept, full: false, blocked: false, asked: [],
    online: true, // false if nothing gets through, or 'barely' if only the page itself loads
    before: null, after: null, // stand in the way of a request, or of its answer
    async fetch(path, { signal, keepalive, ...options } = {}) {
      b.asked.push(`${options.method || 'GET'} ${path}`);
      if (!b.online || (b.online === 'barely' && path !== 'api/store')) throw new TypeError('Failed to fetch');
      await b.before?.(options);
      const r = await send(host.url + path, options);
      await b.after?.(options);
      return r;
    },
    in: (act) => inside.run(page, act),
    // Closes the page and opens it again. Nothing is left of the earlier one but what the browser kept.
    open: (name = 'Ann') => { page.closed = true; page = { browser: b }; return b.in(async () => {
      const n = ++pages, { sync } = await import(`../sync.js?${n}`), told = [];
      sync.onTrouble = () => told.push(sync.trouble);
      await sync.start();
      if (sync.on && name && !sync.player) await sync.choose(name);
      if (sync.player) await sync.pull().catch(() => {});
      const slot = new SaveSlot('X', { read: (k) => sync.progress(k), write: (k, s) => sync.save(k, s), landed: (k) => sync.landed?.(k) });
      const wrap = (f) => (...a) => b.in(() => f(...a));
      return { sync, told, slot, read: wrap(() => slot.read()), raw: wrap(() => sync.progress('X')), keep: wrap((live) => slot.write(live)), frames: wrap(() => slot.read()?.frames), save: wrap((frames, more) => slot.write(state(frames, more))), landed: wrap(() => slot.landed()), risky: wrap(() => sync.risky()), pull: wrap((r) => sync.pull(r)), settle: wrap((theirs) => sync.settle('X', theirs)), conflict: wrap(() => sync.conflict('X')) };
    }); },
    start() { page = { browser: b }; },
    stored: () => { const k = Object.keys(kept).find((x) => x.startsWith('quest-save@')); return k ? JSON.parse(kept[k]) : null; },
  };
  return b;
}

test('ENG-001: a save that the browser has no room for is still the one that is read and sent', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  p.save(100); await until(async () => await s.frames() === 100, 'the first save');
  b.full = true;
  p.save(200);
  assert.equal(p.frames(), 200);
  await until(async () => await s.frames() === 200, 'the second save');
});
test('full storage: nothing is called saved until the server has it, and then another browser and a restart both carry on', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  assert.equal(p.save(100), true); await until(async () => await s.frames() === 100, 'the first save');
  b.full = true;
  assert.equal(p.save(200), false);
  assert.equal(p.risky(), true);
  assert.equal(await p.landed(), true);
  assert.deepEqual([await s.frames(), p.risky(), p.landed(), p.frames()], [200, false, null, 200]);
  assert.equal(b.stored().state.frames, 100, 'the last copy the browser took is untouched');
  assert.equal((await browser(s).open()).frames(), 200);
  assert.equal((await b.open()).frames(), 200, 'opened again, still without room');
  b.full = false;
  const again = await b.open();
  assert.deepEqual([again.frames(), b.stored().state.frames, again.conflict()], [200, 200, null]);
});

test('full storage and no server: says it could be lost, keeps the old copy, and sends the newest once the server is back', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  p.save(100); await until(async () => await s.frames() === 100, 'the first save');
  b.full = true; b.online = 'barely';
  p.save(200); assert.equal(await p.landed(), false);
  p.save(300); assert.equal(await p.landed(), false);
  assert.match(p.sync.trouble, /isn't saved yet.*Keep this page open/);
  assert.deepEqual([p.frames(), p.risky(), b.stored().state.frames, await s.frames()], [300, true, 100, 100]);
  b.online = true;
  assert.equal(await p.landed(), true);
  assert.deepEqual([await s.frames(), p.risky(), p.sync.trouble], [300, false, '']);
  b.online = 'barely'; p.save(400); await p.landed();
  assert.equal((await b.open()).frames(), 100, 'closed at that point, the page takes 400 with it, as it said');
  b.online = true;
  assert.equal((await b.open()).frames(), 300, 'and what the server had is still there');
});

test('room again: what only the page held goes to the browser, even with the server still away', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  b.full = true; b.online = 'barely';
  p.save(200); assert.equal(await p.landed(), false);
  b.full = false;
  assert.equal(await p.landed(), true);
  assert.match(p.sync.trouble, /safe in this browser/);
  assert.equal((await b.open()).frames(), 200);
});

test('no server, but room: the save is safe, says so, and arrives after a restart', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  b.online = false;
  assert.equal(p.save(100), true);
  await until(() => p.sync.trouble, 'the note');
  assert.match(p.sync.trouble, /safe in this browser/);
  assert.equal(p.risky(), false);
  b.online = true;
  assert.equal((await b.open()).frames(), 100);
  await until(async () => await s.frames() === 100, 'the save');
});

test('storage that is blocked altogether: the server alone keeps the progress', async (t) => {
  const s = await server(t), b = browser(s);
  b.blocked = true;
  const p = await b.open();
  assert.equal(p.save(100), false); assert.equal(await p.landed(), true);
  assert.equal(p.save(200), false); assert.equal(await p.landed(), true);
  assert.equal(await s.frames(), 200);
  const again = await b.open();
  assert.deepEqual([again.frames(), again.conflict()], [200, null]);
});

test('a late answer to one save never passes for an answer to the next', async (t) => {
  for (const full of [false, true]) {
    const s = await server(t), b = browser(s), p = await b.open();
    p.save(100); await until(async () => await s.frames() === 100, 'the first save');
    b.full = full;
    let answer; b.after = () => new Promise((done) => { answer = done; });
    p.save(200); await until(() => answer, 'the server to take 200');
    p.save(300); assert.equal(p.frames(), 300);
    b.after = null; b.online = false; answer(); await sleep(30);
    assert.deepEqual([p.frames(), await s.frames(), p.risky()], [300, 200, full], `full storage: ${full}`);
    b.online = true; p.save(400);
    await until(async () => await s.frames() === 400, 'the last save');
  }
});

test('an answer that is lost on the way costs nothing, and asks nothing', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  b.after = async (o) => { if (o.method === 'PUT') throw new TypeError('Failed to fetch'); };
  p.save(100); await until(async () => await s.frames() === 100, 'the save');
  await until(() => p.sync.trouble, 'the note');
  p.save(200);
  b.after = null;
  const again = await b.open();
  assert.deepEqual([again.frames(), again.conflict()], [200, null]);
  await until(async () => await s.frames() === 200, 'the later save');
});

test('a request that got stuck can\'t undo a later save when it arrives after all', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  p.save(100); await until(async () => await s.frames() === 100, 'the first save');
  let stuck; b.before = async (o) => { if (o.method === 'PUT' && /"frames":200/.test(o.body)) { stuck = o; throw new TypeError('timed out'); } };
  p.save(200); await until(() => stuck, '200 to get stuck');
  p.save(300); await until(async () => await s.frames() === 300, 'the later save');
  const r = await send(`${s.url}api/save?player=Ann&id=X`, { method: 'PUT', body: stuck.body });
  assert.deepEqual([r.status, await s.frames()], [409, 300]);
});

test('two devices: with full storage on one, the player is still asked which to keep, and either answer holds', async (t) => {
  for (const theirs of [true, false]) {
    const s = await server(t), a = browser(s), b = browser(s), p = await a.open();
    p.save(100); await until(async () => await s.frames() === 100, 'the first save');
    const q = await b.open(); assert.equal(q.frames(), 100);
    a.full = true; a.online = false; p.save(200); assert.equal(await p.landed(), false);
    q.save(150); await until(async () => await s.frames() === 150, 'the other device');
    a.online = true; assert.equal(await p.landed(), false);
    assert.deepEqual([p.conflict().frames, p.frames(), await s.frames(), p.risky()], [150, 200, 150, true]);
    p.settle(theirs);
    if (!theirs) assert.equal(await p.landed(), true);
    assert.deepEqual([p.frames(), await s.frames(), p.risky()], theirs ? [150, 150, false] : [200, 200, false]);
  }
});

test('a browser that comes back with an older save than it sent asks before writing over the newer one', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open();
  p.save(100); await until(async () => await s.frames() === 100, 'the first save');
  b.full = true; p.save(200); await p.landed();
  b.full = false; b.online = 'barely';
  const back = await b.open(); // cut off from its saves, it only knows the older one
  assert.equal(back.frames(), 100);
  back.save(120); await until(() => back.sync.trouble, 'the note');
  b.online = true; back.save(130);
  await until(() => back.conflict(), 'the question');
  assert.deepEqual([back.conflict().frames, await s.frames(), back.frames()], [200, 200, 130]);
});

test('progress from before players were kept apart stays put until there is another copy of it', async (t) => {
  const s = await server(t), b = browser(s);
  b.storage.setItem('quest-save:X', JSON.stringify(state(70)));
  const p = await b.open();
  b.full = true; b.in(() => p.sync.claim());
  assert.ok(b.storage.getItem('quest-save:X'));
  assert.equal(p.frames(), 70);
});

test('saves the server kept before 1.0.2, without marks, carry on', async (t) => {
  const s = await server(t), b = browser(s), p = await b.open(), by = b.in(() => JSON.parse(localStorage.getItem('quest-device')));
  await send(`${s.url}api/save?player=Ann&id=X`, { method: 'PUT', body: JSON.stringify({ by, base: null, state: state(50) }) });
  await p.pull(); assert.equal(p.frames(), 50);
  p.save(60); await until(async () => await s.frames() === 60, 'the save');
  // What 1.0.1 left behind when storage was full: the browser's copy is older than the server's.
  const { rev } = (await (await send(`${s.url}api/saves?player=Ann`)).json()).X;
  b.storage.setItem('quest-save@Ann:X', JSON.stringify({ state: state(40), base: 'older', dirty: false }));
  assert.ok(rev); assert.equal((await b.open()).frames(), 60);
});

// ---- ENG-004: the game goes on writing in the very object it asked to save, so what is kept must be a copy of its own ----
const copy = (x) => JSON.parse(JSON.stringify(x));
const puts = (b) => b.asked.filter((a) => a.startsWith('PUT api/save')).length;
const storage = { 'room in storage': {}, 'full storage': { full: true }, 'blocked storage': { blocked: true } };
// Someone well into a game, with something in every part of a save that holds more parts.
const inPlay = (frames) => ({
  ...newState({ map: 'land', room: 'gate', x: 5, y: 5, dir: 'up' }), frames, flags: { won: false }, vars: { met: 1 }, items: { potion: 2 }, seen: { 'land:gate': 1 },
  journal: { bell: { step: 1, done: [] } }, clues: { note: { at: 1, links: ['ring'] } }, terrain: { 'land:gate': { '3,4': 'grass' } }, skies: { land: 'rain' },
  keyring: { cave: 1 }, charts: { cave: { map: true } }, limits: { potion: 5 }, countdown: { left: 600, full: 600, label: 'Trace', then: 'caught' },
});
// Changes everything there is to change, however deep, as playing on would, and adds something everywhere too.
function playOn(s, frames) {
  for (const [k, v] of Object.entries(s)) {
    if (Array.isArray(v)) { playOn(v); v.push('later'); }
    else if (v && typeof v === 'object') { playOn(v); v.later = { more: [1] }; }
    else if (k !== 'version') s[k] = typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : `${v}, later`;
  }
  if (frames) s.frames = frames;
}

for (const [where, how] of Object.entries(storage)) {
  test(`ENG-004: playing on changes nothing that was saved, with ${where}`, async (t) => {
    const s = await server(t), b = browser(s);
    if (how.blocked) b.blocked = true;
    const p = await b.open();
    p.save(100); await until(async () => await s.frames() === 100, 'the first save');
    Object.assign(b, how); b.asked.length = 0;
    b.after = (o) => (o.method === 'PUT' ? sleep(60) : null);
    const live = inPlay(200), asked = copy(live);
    p.keep(live);
    await until(async () => await s.frames() === 200, 'the server to take 200');
    playOn(live, 201);
    assert.deepEqual(p.raw(), asked, 'while the answer is on its way');
    await sleep(150);
    playOn(live, 250);
    assert.deepEqual([p.raw(), (await s.kept()).state, puts(b), p.risky()], [asked, asked, 1, false]);
    // Nor does anything go out later, whatever sets the queue going.
    await p.pull(); await p.landed(); await sleep(30);
    assert.deepEqual([(await s.kept()).state, puts(b), p.conflict()], [asked, 1, null]);
    b.after = null;
    assert.deepEqual([(await b.open()).raw(), (await browser(s).open()).raw()], [asked, asked], 'after a restart, and on a second device');
  });

  test(`ENG-004: a second save, asked for while the first is on its way, wins as it was then, with ${where}`, async (t) => {
    const s = await server(t), b = browser(s), p = await b.open();
    Object.assign(b, how);
    let answer; b.after = () => new Promise((done) => { answer = done; });
    const live = inPlay(200);
    p.keep(live); await until(() => answer, 'the server to take 200');
    playOn(live, 300); const asked = copy(live);
    p.keep(live); playOn(live, 350);
    b.after = null; answer();
    await until(async () => await s.frames() === 300, 'the second save'); await sleep(30);
    playOn(live, 400);
    assert.deepEqual([p.raw(), (await s.kept()).state, puts(b), p.risky()], [asked, asked, 2, false]);
  });

  test(`ENG-004: carrying on from a save doesn't change it, with ${where}`, async (t) => {
    const s = await server(t), b = browser(s), p = await b.open();
    Object.assign(b, how);
    const asked = inPlay(200);
    p.keep(copy(asked)); await until(async () => await s.frames() === 200, 'the save');
    playOn(p.read(), 900); playOn(p.raw(), 901);
    assert.deepEqual([p.raw(), (await s.kept()).state], [asked, asked]);
    // The same on a page that got it from the server, with no room to put it.
    const again = await b.open();
    playOn(again.read(), 902);
    await again.pull(); await sleep(30);
    assert.deepEqual([again.raw(), (await s.kept()).state, again.risky()], [asked, asked, false]);
  });

  test(`ENG-004: with the server away, what arrives later is the save as it was asked for, with ${where}`, async (t) => {
    const s = await server(t), b = browser(s), p = await b.open();
    Object.assign(b, how); b.online = false;
    const live = inPlay(200), asked = copy(live);
    p.keep(live); playOn(live, 250);
    await until(() => p.sync.trouble, 'the note'); playOn(live, 260);
    b.online = true; await p.pull();
    await until(async () => await s.frames(), 'the save'); await sleep(30);
    assert.deepEqual([(await s.kept()).state, p.raw(), (await browser(s).open()).raw(), p.risky()], [asked, asked, asked, false]);
  });
}

test('ENG-004: the other device\'s save, shown when asking which to keep, can\'t be changed by looking at it', async (t) => {
  const s = await server(t), a = browser(s), b = browser(s), p = await a.open(), q = await b.open();
  a.full = true; a.online = false; p.save(200); await p.landed();
  const theirs = inPlay(150); q.keep(copy(theirs)); await until(async () => await s.frames() === 150, 'the other device');
  a.online = true; await p.landed();
  playOn(p.conflict(), 999); p.settle(true);
  assert.deepEqual([p.raw(), (await s.kept()).state], [theirs, theirs]);
});

test('without a server, a save counts only once the browser has it, and the old one stays if it doesn\'t', async () => {
  const b = browser({ url: '' });
  b.start();
  await b.in(async () => {
    const { library } = await import('../library.js'), { sync } = await import('../sync.js'), slot = library.slot('X');
    assert.equal(slot.write(state(100)), true);
    b.full = true;
    assert.deepEqual([slot.write(state(200)), slot.landed(), slot.read().frames], [false, null, 100]);
    assert.match(sync.trouble, /will be lost if you close/);
    assert.deepEqual([library.risky('X'), library.risky(undefined)], [true, false]);
    b.full = false;
    assert.equal(slot.write(state(300)), true);
    assert.deepEqual([slot.read().frames, sync.trouble, library.risky('X')], [300, '', false]);
    assert.deepEqual(b.asked, []);
  });
});
