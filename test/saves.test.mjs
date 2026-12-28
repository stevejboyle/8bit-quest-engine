// Saves, and what becomes of them when the scripts change.
// saves/hollow-0.2.1.json was made by playing Lantern Hollow in engine 0.2.1, with the chest at home left without an id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gather, compile } from '../quest/compile.js';
import { reader } from '../scripts/files.mjs';
import { World } from '../engine/world.js';
import { addScreens } from '../engine/screens.js';
import { newState, upgrade, browser, SaveSlot } from '../engine/state.js';
import { saveNow } from '../engine/events.js';
import { outline, move } from '../quest/edit.js';

const old = JSON.parse(await readFile(new URL('saves/hollow-0.2.1.json', import.meta.url), 'utf8'));
const demo = await gather('main.quest', reader('game'));
const swap = (files, name, a, b) => { assert.ok(files[name].includes(a), `${name} has: ${a}`); return { ...files, [name]: files[name].replace(a, b) }; };
const files = swap(demo, 'village.quest', ' id=swordchest', '');
const copy = (s) => JSON.parse(JSON.stringify(s));

function play(scripts, state) {
  const { game, warnings } = compile(scripts);
  game.install();
  const e = { dev: false, frame: 0, audio: { play() {}, effect() {}, stop() {} }, input: { pressed: () => false, dir: () => null }, scenes: [], push(s) { this.scenes.push(s); }, transition: async (f) => f() };
  const said = [], w = new World(e, game, upgrade(copy(state || newState(game.start()))));
  w.say = async (text) => { said.push(text); };
  const t = {
    w, game, warnings, said,
    async steps(n = 5) { for (let i = 0; i < n; i++) { w.update(e); await new Promise((done) => { setImmediate(done); }); } },
    async go(room, x, y) { w.load({ ...game.spots[room], x, y }); await t.steps(); },
    a: (type) => w.actors.find((a) => a.type === type),
  };
  return t;
}
// Everything the old save had done, in the rooms it did it in.
async function same(t) {
  await t.go('home', 8, 7); assert.equal(t.a('chest').looted, true, 'the sword is taken');
  await t.go('wood', 8, 8); assert.equal(t.a('chest').looted, true, 'the gate key is taken');
  await t.go('gate', 7, 6); assert.equal(t.a('lock'), undefined, 'the gate is open');
  await t.go('crypt', 7, 8); assert.equal(t.a('chest').looted, true, 'the bombs are taken');
  await t.go('vault', 7, 8); assert.equal(t.a('chest').looted, true, 'the small key is taken');
  await t.go('hub', 7, 3); assert.equal(t.a('lock'), undefined, 'the throne is open');
  assert.deepEqual(t.said, [], 'nothing that happens once happens again');
  assert.deepEqual(t.w.state.items, old.items);
}

// What an author might do between one play and the next. `rows` moves every room of the dungeon to another place on its map.
const order = (s) => swap(s, 'wilds.quest', '  on enter once\n', '  on flute once\n    sound secret\n  on enter once\n');
const changes = {
  'nothing': (s) => s,
  'signs put in front': (s) => swap(swap(swap(s, 'village.quest', '  chest 8 5 sword', '  sign 3 9 "New."\n  chest 8 5 sword'), 'wilds.quest', '  lock 7 3', '  sign 3 9 "New."\n  lock 7 3'), 'hollow.quest', '  lock 7 0 wide', '  sign 3 5 "New."\n  lock 7 0 wide'),
  'events in another order': order,
  'a map with more rows and columns': (s) => swap(swap(s, 'hollow.quest', '  row -     throne vault\n  row crypt hub    pools\n  row -     entry  -', '  row - - - -\n  row - -     throne vault\n  row - crypt hub    pools\n  row - -     entry  -'), 'wilds.quest', '  row lake gate cliffs\n  row wood village shore', '  row - -\n  row lake gate cliffs\n  row wood village shore'),
  'ids given to things that had none': (s) => swap(swap(s, 'village.quest', '  chest 8 5 sword', '  chest 8 5 sword id=blade'), 'hollow.quest', '  lock 7 0 wide', '  lock 7 0 id=heavydoor wide'),
};
for (const [name, change] of Object.entries(changes)) test(`a save from 0.2.1 survives ${name}, once it has been opened in this engine`, async () => {
  const first = play(files, old), after = play(change(files), first.w.state);
  assert.deepEqual([after.w.room.id, after.warnings], ['hub', []]);
  await same(after);
  await same(play(change(files), after.w.state)); // and again
});

test('bringing an old save up to date only adds to it', () => {
  const { w } = play(files, old);
  for (const k of Object.keys(old.flags)) assert.equal(w.state.flags[k], true, k);
  assert.deepEqual(w.state.checkpoint, { ...old.checkpoint, room: 'crypt' });
  assert.equal(upgrade(copy(old)).named, undefined);
});

test('an old save whose script has already changed marks nothing by mistake, and says what no longer fits', (t) => {
  const warned = t.mock.method(console, 'warn', () => {});
  const { w } = play(changes['signs put in front'](files), old);
  assert.equal(warned.mock.callCount(), 1);
  assert.match(warned.mock.calls[0].arguments[0], /homes\/0,0\/0\/looted, .*overworld\/1,0\/0\/gone|overworld\/1,0\/0\/gone.*homes\/0,0\/0\/looted/);
  assert.deepEqual(Object.keys(w.state.flags).filter((k) => /^@.*sign/.test(k)), []);
  assert.equal(w.flag('@vault/vaultkey/looted'), true); // what has an id is safe either way
});

test('a new event before an old one still happens, and the old one doesn\'t again', async () => {
  const t = play(swap(files, 'wilds.quest', '  on enter once\n', '  on enter once when true_north\n    narrate "First."\n  on enter once\n'), play(files, old).w.state);
  t.w.state.vars.true_north = 1;
  await t.go('wood', 8, 8);
  assert.deepEqual(t.said, ['First.']);
});

test('the room editor names a chest before moving it, so it stays open', async () => {
  const thing = (s, room, kind) => outline(s).rooms.get(room).things.find((x) => x.kind === kind);
  const state = play(files, old).w.state;
  let next = move(files, 'home', thing(files, 'home', 'chest').line, 10, 7);
  assert.match(next['village.quest'], /  chest 10 7 id=chest_8_5 sword\n/);
  next = move(next, 'home', thing(next, 'home', 'chest').line, 5, 7); // it has an id by now
  assert.match(next['village.quest'], /  chest 5 7 id=chest_8_5 sword\n/);
  const t = play(next, state); await t.go('home', 8, 8);
  assert.equal(t.a('chest').looted, true);
  // One put where it used to be is another chest.
  const two = play(swap(next, 'village.quest', '  chest 5 7', '  chest 8 5 tonic\n  chest 5 7'), state); await two.go('home', 8, 8);
  assert.deepEqual(two.w.actors.filter((a) => a.type === 'chest').map((a) => a.looted), [false, true]);
});

test('warns about things a save couldn\'t tell apart, but not two versions of one thing', () => {
  const extra = (lines) => compile(swap(files, 'village.quest', '  chest 8 5 sword\n', `  chest 8 5 sword\n${lines}`)).warnings.join('\n');
  assert.match(extra('  chest 8 5 tonic when met_elder\n'), /line \d+: Something of the same kind is on this tile/);
  assert.match(extra('  chest 3 8 tonic id=box\n  chest 5 8 tonic id=box\n'), /id=box too/);
  assert.equal(extra('  chest 3 8 tonic id=box when met_elder\n  chest 5 8 tonic id=box when not met_elder\n'), '');
});

test('a save from a newer engine is never written over, and the title says why it can\'t be opened', () => {
  const theirs = JSON.stringify({ ...newState({ room: 'home' }), version: 2 }), kept = new Map([['q', theirs]]);
  const slot = new SaveSlot('q', { read: (k) => JSON.parse(kept.get(k) ?? 'null'), write: (k, v) => { kept.set(k, JSON.stringify(v)); return true; } });
  assert.deepEqual([slot.read(), slot.newer, slot.write(newState({}))], [null, true, false]);
  assert.equal(kept.get('q'), theirs);
  const { game } = compile(files), said = [];
  const e = { dev: false, frame: 0, audio: { play() {} }, scenes: [], push(s) { this.scenes.push(s); return s; }, replaceAll(s) { this.scenes = [s]; s.enter?.(this); } };
  addScreens(e, game, slot); game.title_();
  assert.deepEqual(e.scenes[1].items.map((i) => i.label), ['Start']);
  const nothing = () => {}, ctx = { save: nothing, restore: nothing, translate: nothing, scale: nothing };
  e.scenes[0].draw({ ctx, clear: nothing, rect: nothing, sprite: nothing, text: nothing, center: (s) => said.push(s) }, e);
  assert.ok(said.includes('Your save needs a newer engine'));
});

// ---- where a save picks up ----
test('a save picks up where the hero came into the room, however it was made', async () => {
  const t = play(files), { w } = t;
  await t.go('hub', 7, 9);
  const came = { ...w.state.at };
  w.player.x = 40; w.player.y = 80; await t.steps();
  assert.deepEqual(w.state.at, came);
  assert.deepEqual([came.room, came.x, came.y], ['hub', 7, 9]);
  const back = play(files, w.state).w;
  assert.deepEqual([back.room.id, back.player.x, back.player.y], ['hub', 112, 144]);
});

test('the pause screen, a script, autosave and leaving the game all save the same place', async () => {
  const { game } = compile(files), saved = [];
  const e = { dev: false, frame: 0, audio: { play() {}, effect() {} }, scenes: [], push(s) { this.scenes.push(s); return s; }, remove() {}, replaceAll(s) { this.scenes = [s]; } };
  addScreens(e, game, { read: () => null, write: (s) => { saved.push(copy(s.at)); return true; } }); game.install();
  game.autosave = true;
  const w = game.play(newState(game.start())); w.say = async () => {};
  w.state.frames = 1; w.load({ ...game.spots.hub, x: 7, y: 9 });
  w.player.x = 40; w.player.y = 80;
  e.input = { tapped: () => false, pressed: (b) => b === 'a' };
  game.pauseScene(w).update(e);
  await w.run(compile(swap(files, 'main.quest', 'game "', 'scene keep\n  save\n\ngame "')).game.scenes.keep);
  w.queue = []; w.update(e); await new Promise((done) => { setImmediate(done); }); // it saves once the script is over
  game.save(w);
  assert.equal(saved.length, 4);
  for (const at of saved) assert.deepEqual(at, saved[0]);
});

test('a hero whose room is gone wakes at the checkpoint, or else at the start, with everything they had', async () => {
  const state = play(files, old).w.state;
  const lostRoom = { ...state, at: { ...state.at, room: 'attic', map: 'hollow', rx: 9, ry: 9 } };
  const t = play(files, lostRoom); await t.steps();
  assert.deepEqual([t.w.room.id, t.said.length, t.w.state.items], ['crypt', 1, old.items]);
  const nowhere = play(files, { ...lostRoom, checkpoint: { map: 'gone', rx: 0, ry: 0, x: 1, y: 1 }, entrance: null });
  assert.equal(nowhere.w.room.id, 'home');
  assert.deepEqual([nowhere.w.state.checkpoint.map, nowhere.w.state.entrance.map], ['homes', 'homes']);
  // Another room in the same place isn't the one they were in.
  assert.equal(play(files, { ...state, at: { ...state.at, room: 'attic' } }).w.room.id, 'crypt');
});

// ---- where the hero wakes, and where they are carried back to ----
// saves/hollow-1.0.1.json was made by playing Lantern Hollow in engine 1.0.1: in at the entry, up to the hub, and saved.
const recent = JSON.parse(await readFile(new URL('saves/hollow-1.0.1.json', import.meta.url), 'utf8'));
const bigger = changes['a map with more rows and columns'];
const swapped = (s) => swap(s, 'hollow.quest', '  row -     throne vault\n  row crypt hub    pools\n  row -     entry  -', '  row -     throne vault\n  row entry hub    pools\n  row -     crypt  -');
const gone = (s) => { const from = swap(s, 'hollow.quest', '  row -     entry  -', '  row -     -      -'); return swap(swap(from, 'wilds.quest', '  warp 7 2 -> entry 7 10 up', '  warp 7 2 -> hub 7 9 up'), 'main.quest', 'jump "Into the Hollow" entry 7 9 up', 'jump "Into the Hollow" hub 7 9 up'); };
// In by the entry, and on to the hub.
async function inside() {
  const t = play(files); t.w.state.coins = 9; t.w.state.items.tonic = 2; t.w.setFlag('@home/chest_8_5/looted');
  await t.go('entry', 7, 10); t.w.load({ ...t.game.spots.hub, x: 7, y: 9 }); await t.steps();
  return t;
}
const back = {
  'waking after a fall': async (t) => { t.w.revive(); },
  'being carried off': async (t) => { await t.w.carryOff(); },
};
for (const [how, go] of Object.entries(back)) {
  test(`ENG-002: ${how} leads to the room the hero came in by, however the map was redrawn since`, async () => {
    for (const change of [(s) => s, bigger, swapped]) {
      let state = (await inside()).w.state;
      for (let i = 0; i < 2; i++) { // and again, once it has been saved and opened in the new one
        const t = play(change(files), state);
        assert.equal(t.w.room.id, 'hub');
        await go(t);
        assert.deepEqual([t.w.room.id, t.w.player.x / 16, t.w.player.y / 16], ['entry', 7, 10]);
        assert.deepEqual([t.w.state.coins, t.w.state.items.tonic, t.w.flag('@home/chest_8_5/looted')], [9, 2, true]);
        t.w.load({ ...t.game.spots.hub, x: 7, y: 9 }); await t.steps();
        state = t.w.state;
      }
    }
  });
  test(`${how}, when the room the hero came in by is gone, is safe`, async () => {
    const t = play(gone(files), (await inside()).w.state);
    await go(t);
    assert.deepEqual([t.w.room.id, t.w.state.coins], ['hub', 9]);
    for (const k of ['at', 'checkpoint', 'entrance']) assert.equal(t.w.state[k].room, 'hub', k);
  });
  test(`${how} never leaves the hero inside something put there since`, async () => {
    const t = play(swap(files, 'hollow.quest', '  enemy bat 4 4\n', '  block 7 10\n  enemy bat 4 4\n'), (await inside()).w.state);
    await go(t);
    assert.equal(t.w.room.id, 'entry');
    assert.notDeepEqual([t.w.player.x, t.w.player.y], [112, 160]);
  });
  test(`${how}: a save from 1.0.1, without the room's name, is put right if it's opened before the map is redrawn`, async () => {
    const t = play(bigger(files), play(files, recent).w.state);
    assert.deepEqual([t.w.state.checkpoint.room, t.w.state.entrance.room], ['entry', 'entry']);
    await go(t); assert.equal(t.w.room.id, 'entry');
  });
  test(`${how}: a save from 1.0.1 opened after the map was redrawn stays in a room the hero has seen`, async () => {
    const t = play(bigger(files), recent);
    await go(t); assert.equal(t.w.room.id, 'hub'); // where the entry was is now the crypt, which they never saw
    assert.deepEqual([t.w.state.coins, t.w.state.items], [12, { sword: 1, tonic: 2 }]);
  });
}
test('every place a save notes has its room\'s name, from the first step on', async () => {
  const names = (w) => ['at', 'checkpoint', 'entrance'].map((k) => w.state[k].room);
  const t = play(files); assert.deepEqual(names(t.w), ['home', 'home', 'home']);
  await t.go('entry', 7, 10); assert.deepEqual(names(t.w), ['entry', 'entry', 'entry']);
  await t.go('hub', 7, 9); assert.deepEqual(names(t.w), ['hub', 'entry', 'entry']);
  // A `checkpoint` in a script moves one and not the other.
  await t.w.run(compile(swap(files, 'main.quest', 'game "', 'scene rest\n  checkpoint\n\ngame "')).game.scenes.rest);
  assert.deepEqual(names(t.w), ['hub', 'hub', 'entry']);
  t.w.state.checkpoint.x = 1; assert.equal(t.w.state.at.x, 7);
  // The floors of one dungeon are one place, so going down a floor changes neither.
  const floors = play(swap(files, 'hollow.quest', 'map hollow "The Hollow" music=hollow\n  row -     throne vault\n  row crypt hub    pools', 'map upper "The Hollow" music=hollow dungeon=deep\n  row throne vault\n\nmap hollow "The Hollow" music=hollow dungeon=deep\n  row crypt hub    pools'));
  await floors.go('entry', 7, 10); await floors.go('throne', 7, 9);
  assert.deepEqual(names(floors.w), ['throne', 'entry', 'entry']);
  floors.w.revive(); assert.equal(floors.w.room.id, 'entry');
});

test('a hero is never left inside a wall, or something that has moved there', () => {
  const state = play(files, old).w.state;
  state.at.y = 4;
  for (const [a, b] of [['  enemy redslime 4 7\n', '  block 7 4\n  enemy redslime 4 7\n'], ['  enemy redslime 4 7\n', '  put 5 4 5 1 "X"\n  enemy redslime 4 7\n']]) {
    const { w } = play(swap(files, 'hollow.quest', a, b), state), p = w.player;
    assert.notDeepEqual([p.x, p.y], [112, 64]);
    assert.ok([[0, 1], [0, -1], [1, 0], [-1, 0]].some(([x, y]) => !w.blocked(p, p.x + x, p.y + y)));
    assert.equal(w.room.id, 'hub');
  }
});

test('a browser that won\'t keep anything says so, and the game carries on', () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('denied'); } });
  try {
    assert.equal(browser.write('x', 1), false);
    assert.equal(browser.read('x'), null);
    const slot = new SaveSlot('x');
    assert.deepEqual([slot.write(newState({})), slot.read()], [false, null]);
  } finally { if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete globalThis.localStorage; }
});

test('a save still on its way isn\'t called saved, on the pause screen or by a script, until it gets there', async () => {
  for (const lands of [true, false]) {
    const { game } = compile(files), said = [];
    const e = { dev: false, frame: 0, audio: { play() {}, effect() {} }, scenes: [], push(s) { this.scenes.push(s); return s; }, remove() {}, replaceAll(s) { this.scenes = [s]; } };
    addScreens(e, game, new SaveSlot('q', { read: () => null, write: () => false, landed: async () => lands })); game.install();
    const w = game.play(newState(game.start())); w.say = async (text) => { said.push(text); };
    e.input = { tapped: () => false, pressed: (b) => b === 'a' };
    const pause = game.pauseScene(w); pause.update(e);
    assert.equal(pause.note, 'Saving...');
    await new Promise((done) => { setImmediate(done); });
    assert.equal(pause.note, lands ? 'Saved' : 'Not saved yet');
    await saveNow(w);
    assert.match(said[0], lands ? /is saved/ : /isn't saved yet/);
  }
});
