import test from 'node:test';
import assert from 'node:assert/strict';
import { gather, compile } from '../quest/compile.js';
import { reader } from '../scripts/files.mjs';
import * as edit from '../quest/edit.js';

const games = { game: await gather('main.quest', reader('game')), workshop: await gather('main.quest', reader('workshop')) };
const shop = games.workshop;
const artOf = (files, id) => compile(files).game.rooms[id].art;
const dab = (art, ch, ...cells) => art.map((r, y) => [...r].map((c, x) => (cells.some(([a, b]) => a === x && b === y) ? ch : c)).join(''));
const diff = (a, b) => { const x = a.split('\n'), y = b.split('\n'); return [x.filter((l) => !y.includes(l)), y.filter((l) => !x.includes(l))]; };

test('painting any room changes its picture, and no other room\'s unless it copies this one', () => {
  for (const files of Object.values(games)) {
    const { rooms } = compile(files).game, o = edit.outline(files);
    for (const id in rooms) {
      const floor = rooms[id].art[5][5], next = dab(rooms[id].art, floor, [1, 1], [2, 1], [1, 2], [2, 2], [9, 8]);
      const after = compile(edit.paint(files, id, next)).game.rooms;
      assert.deepEqual(after[id].art, next, id);
      for (const other in rooms) if (other !== id && o.rooms.get(other).like !== id) assert.deepEqual(after[other].art, rooms[other].art, `${other} after ${id}`);
    }
  }
});

test('painting back again leaves the scripts as they were', () => {
  for (const id of ['hall', 'campsite', 'drained', 'sentry']) {
    const art = artOf(shop, id), there = edit.paint(shop, id, dab(art, 'P', [3, 7], [4, 7]));
    assert.notDeepEqual(there, shop);
    assert.deepEqual(edit.paint(there, id, art), shop, id);
  }
});

test('a room that copies a layout gets put lines, and keeps the ones it can\'t rewrite', () => {
  const files = { ...shop, 'annex.quest': shop['annex.quest'].replace('  put 3 2 7 6 "o"\n', '  put 3 2 7 6 "o" // the pool\n  put 3 2 "P"\n') };
  const next = edit.paint(files, 'drained', dab(artOf(files, 'drained'), 'P', [12, 7], [13, 7]));
  assert.deepEqual(diff(files['annex.quest'], next['annex.quest']), [[], ['  put 12 7 2 1 "P"']]);
});

test('a room whose own picture is flipped can still be painted', () => {
  const files = { ...shop, 'yard.quest': shop['yard.quest'].replace('room landing\n', 'room landing flip=down\n') }, next = dab(artOf(files, 'landing'), '.', [8, 2]);
  assert.deepEqual(artOf(edit.paint(files, 'landing', next), 'landing'), next);
});

test('layouts can be painted, and their copies follow', () => {
  const layout = edit.outline(shop).layouts.get('cross').node.rows;
  assert.equal(artOf(edit.paint(shop, 'cross', dab(layout, 'P', [5, 3])), 'campsite')[3][5], 'P');
});

test('things move, change and go, touching only their own lines', () => {
  const files = { ...shop, 'yard.quest': shop['yard.quest'].replace('  bush 6 3\n', '  bush id=b1   6  3   // by the wall\n') };
  const all = edit.outline(files).rooms.get('thicket').things, bush = all[1], lurk = edit.outline(files).rooms.get('pond').things.at(-1);
  assert.deepEqual([bush.kind, bush.x, bush.y, lurk.text], ['bush', 6, 3, 'enemy lurker 6 3']);
  const moved = edit.move(files, 'thicket', bush.line, 10, 11);
  assert.deepEqual(diff(files['yard.quest'], moved['yard.quest']), [['  bush id=b1   6  3   // by the wall'], ['  bush id=b1   10  11   // by the wall']]);
  assert.match(edit.move(files, 'pond', lurk.line, 7, 4)['yard.quest'], /enemy lurker 7 4/);
  // Someone with a script under them goes with every line of it, and nothing else does.
  const grumble = edit.outline(files).rooms.get('clearing').things.find((t) => t.kind === 'npc'), gone = edit.remove(files, 'clearing', grumble.line);
  assert.equal(files['yard.quest'].split('\n').length - gone['yard.quest'].split('\n').length, 9);
  assert.ok(!gone['yard.quest'].includes('hungry') && gone['yard.quest'].includes('\nroom glade'));
});

test('numbers that aren\'t places are left alone', () => {
  const files = { 'a.quest': 'room r\n  warp 3 4 wide -> r 7 8 up\n  on step 7 5 2 1\n    hurt 1\n  on hour 20\n    stop\n  sale 4 5 bait 9\n  sign 1 2 "3 4" when n == 5\n' };
  const at = (x) => edit.outline(x).rooms.get('r').things;
  let f = files;
  for (const t of at(files)) f = edit.move(f, 'r', t.line, 0, 1);
  assert.deepEqual(at(f).map((t) => t.text), ['warp 0 1 wide -> r 7 8 up', 'on step 0 1 2 1', 'sale 0 1 bait 9', 'sign 0 1 "3 4" when n == 5']);
});

test('adding then removing puts everything back, in every room', () => {
  for (const files of Object.values(games)) for (const id of edit.outline(files).rooms.keys()) {
    const [next, line] = edit.add(files, id, 'enemy slime 7 5');
    compile(next);
    assert.equal(edit.outline(next).rooms.get(id).things.at(-1).line, line);
    assert.deepEqual(edit.remove(next, id, line), files, id);
  }
});

test('files keep their Windows line endings', () => {
  const files = { ...shop, 'yard.quest': shop['yard.quest'].replace(/\n/g, '\r\n') };
  const next = edit.add(files, 'pond', 'bush 13 4')[0]['yard.quest'];
  assert.ok(!/[^\r]\n/.test(next));
});

test('new rooms fill gaps and grow the map, with edges that line up', () => {
  const grow = (rx, ry) => {
    const { game } = compile(shop), next = edit.addRoom(shop, 'yard', rx, ry, 'extra', edit.plainRoom(game, game.maps.yard, rx, ry)), made = compile(next);
    assert.deepEqual(made.game.spots.extra, { map: 'yard', rx, ry });
    assert.equal(Object.keys(made.game.spots).length, Object.keys(game.spots).length + 1);
    return made.warnings;
  };
  for (const at of [[1, 1], [5, 0], [5, 1], [3, 2]]) assert.deepEqual(grow(...at), [], at.join());
  assert.throws(() => edit.addRoom(shop, 'yard', 1, 1, 'hall', []), /already a room called "hall"/);
  assert.throws(() => edit.addRoom(shop, 'yard', 1, 1, 'my room', []), /made of letters/);
});

test('fill stops at the edges of what it started on', () => {
  const art = ['XXXX', 'X..X', 'XXXX'].map((r) => r.padEnd(16, 'X')).concat(Array(9).fill('.'.repeat(16)));
  assert.deepEqual(edit.flood(art, 1, 1).sort(), [[1, 1], [2, 1]]);
});
