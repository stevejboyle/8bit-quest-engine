// Tilesets: each map can have tiles of its own, and the same character can mean something else on another map.
// Then the names a game gives to its journal and evidence pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameFiles } from '../scripts/files.mjs';
import { compile } from '../quest/compile.js';
import { reach } from '../quest/reach.js';
import * as edit from '../quest/edit.js';
import { chartOf } from '../engine/chart.js';
import { play } from './play/harness.mjs';

const workshop = await gameFiles('workshop');
const kit = Object.fromEntries(['art.quest', 'audio.quest', 'things.quest', 'arsenal.quest'].map((f) => [f, workshop[f]]));
const rows = (list) => list.map((r) => `    ${r}`).join('\n');
// Bare floor inside brick. Q stands at 10 7, and only the tilesets have it. The right side is open at row 7.
const ROOM = ['X'.repeat(16), ...Array(6).fill(`X${'-'.repeat(14)}X`), `X${'-'.repeat(9)}Q----${'-'}`, ...Array(3).fill(`X${'-'.repeat(14)}X`), 'X'.repeat(16)];
const PARTS = {
  sets: `tileset desert
  tile Q tBrick1 palette=brick solid glow
  tile , tBrick1 palette=brick solid     // tall grass everywhere else
tileset sea
  tile Q tWater1 tWater2 palette=water
`,
  desert: 'map desert "Desert" tileset=desert\n  row dune ridge\n',
  sea: 'map sea "Sea" tileset=sea\n  row reef\n',
  dune: `room dune\n  art\n${rows(ROOM)}\n  warp 1 1 -> reef 5 7 right\n`,
  ridge: 'room ridge like=dune flip=across\n',
  reef: 'room reef like=dune doors=none\n',
};
const art = kit['art.quest'], picture = /^tile X (\S+).*palette=(\S+)/m.exec(art), wet = /^tile ~ (\S+) (\S+).*palette=(\S+)/m.exec(art);
const real = (s) => s.replaceAll('tBrick1', picture[1]).replaceAll('palette=brick', `palette=${picture[2]}`).replace('tWater1 tWater2 palette=water', `${wet[1]} ${wet[2]} palette=${wet[3]}`);
const make = (change = {}, more = '', head = '') => ({ ...kit, 'main.quest': real(`include "art.quest"\ninclude "audio.quest"\ninclude "things.quest"\ninclude "arsenal.quest"
game "Sets"
  start dune 5 7 right
  hero sprites=hero palette=hero
${head}${Object.values({ ...PARTS, ...change }).join('')}${more}`) });
const fails = (files, want) => assert.throws(() => compile(files), (e) => { assert.match(e.message, want); return true; });
const RIGHT = async (t, n = 200) => { t.hold('right'); await t.step(n); t.let('right'); return Math.round(t.w.player.x); };

test('a game without tilesets has one set of tiles for every room and map', () => {
  const { game } = compile(workshop);
  assert.deepEqual(game.tilesets, {});
  for (const place of [...Object.values(game.rooms), ...Object.values(game.maps)]) assert.equal(place.tiles, game.tiles);
});

test('tileset: one character is a wall on one map and open water on another', async () => {
  const { game, warnings } = compile(make());
  assert.deepEqual(warnings, []);
  assert.ok(game.rooms.dune.tiles.Q.solid && !game.rooms.reef.tiles.Q.solid);
  assert.ok(!Object.hasOwn(game.tiles, 'Q'));
  // A tileset's own tile wins, and only on its maps.
  assert.deepEqual([game.rooms.dune.tiles[','].solid, game.rooms.reef.tiles[','].solid, game.tiles[','].solid], [true, false, false]);
  const dune = await play({ files: make(), start: { room: 'dune', x: 5, y: 7, dir: 'right' }, draw: true }), reef = await play({ files: make(), start: { room: 'reef', x: 5, y: 7, dir: 'right' }, draw: true });
  assert.ok(await RIGHT(dune) < 10 * 16);
  assert.ok(await RIGHT(reef) > 12 * 16);
});

test('tileset: it changes with the hero, through a warp and over the edge of a room', async () => {
  const t = await play({ files: make(), start: { room: 'dune', x: 2, y: 1, dir: 'left' }, draw: true });
  t.hold('left'); await t.step(120); t.let('left');
  assert.equal(t.w.room.id, 'reef');
  assert.equal(t.w.tile(10, 7).solid, false);
  const over = await play({ files: make(), start: { room: 'dune', x: 12, y: 7, dir: 'right' }, draw: true });
  over.hold('right'); await over.step(60);
  assert.equal(over.w.room.id, 'ridge');
  assert.equal(over.w.tile(5, 7).solid, true);
});

test('tileset: a layout shared by two maps looks and works as each map has it', () => {
  const files = make({ dune: `layout shape\n${rows(ROOM)}\nroom dune like=shape\n  warp 1 1 -> reef 5 7 right\n`, reef: 'room reef like=shape doors=none\n' });
  const { game } = compile(files);
  assert.equal(game.rooms.dune.art[7][10], 'Q');
  assert.equal(game.rooms.reef.art[7][10], 'Q');
  assert.notEqual(game.rooms.dune.tiles.Q.sprites[0], game.rooms.reef.tiles.Q.sprites[0]);
});

test('tileset: changed ground is saved by its character, and is the same tile after a reload', async () => {
  const files = make({ dune: `${PARTS.dune}  on step 6 7\n    change 7 7 "Q"\n    save\n` }), t = await play({ files, start: { room: 'dune', x: 5, y: 7, dir: 'right' } });
  await RIGHT(t);
  assert.deepEqual(t.w.state.terrain, { dune: { '7,7': 'Q' } });
  assert.equal(t.w.tile(7, 7).solid, true);
  await t.reload(); await t.step(30); await t.tap('start', 60);
  if (!t.w) await t.tap('a', 60);
  assert.equal(t.w.room.id, 'dune');
  assert.equal(t.w.tile(7, 7).solid, true);
});

test('tileset: false walls, lights in the dark and the chart go by the room they are in', async () => {
  const files = make({ dune: PARTS.dune.replace('room dune', 'room dune dark') + '  falsewall 4 4 tile=Q\n', reef: `${PARTS.reef}  falsewall 4 4 tile=Q\n` });
  for (const room of ['dune', 'reef']) {
    const t = await play({ files, start: { room, x: 5, y: 7, dir: 'right' }, draw: true });
    await t.step(5);
    const drawn = [], g = { sprite: (name) => drawn.push(name) };
    t.actor('falsewall').draw(g, t.w);
    assert.deepEqual(drawn, [t.game.rooms[room].tiles.Q.sprites[0]]);
    assert.ok(chartOf(t.w, t.w.map));
  }
});

test('tileset: the check for a way to finish goes by the right tiles', () => {
  // The only way to the end is past a column that is wall in the desert and open in the sea.
  const shut = ROOM.map((r, y) => (y && y < 11 ? `${r.slice(0, 10)}Q${r.slice(11, 15)}X` : r));
  const files = (map) => make({ desert: '', ridge: '', sea: '', reef: '', dune: `map all "All" tileset=${map}\n  row dune\nroom dune\n  art\n${rows(shut)}\n  npc 13 7 "Elder" sprites=elder palette=elder\n    finish "The end"\n` });
  const said = (f) => JSON.stringify(reach(compile(f)));
  assert.match(said(files('desert')), /ending/);
  assert.doesNotMatch(said(files('sea')), /ending/);
});

test('tileset: the room editor paints with a map\'s own tiles and draws new rooms from them', () => {
  const files = make(), { game } = compile(files), next = game.rooms.dune.art.map((r, y) => (y === 3 ? `${r.slice(0, 3)}Q${r.slice(4)}` : r));
  assert.deepEqual(compile(edit.paint(files, 'dune', next)).game.rooms.dune.art, next);
  const sea = game.rooms.ridge.art.map((r, y) => (y === 2 ? `${r.slice(0, 3)}Q${r.slice(4)}` : r));
  assert.deepEqual(compile(edit.paint(files, 'ridge', sea)).game.rooms.ridge.art, sea);
  assert.ok(compile(edit.addRoom(files, 'desert', 2, 0, 'extra', edit.plainRoom(game, game.maps.desert, 2, 0))).game.rooms.extra.tiles.Q.solid);
  assert.ok(edit.openSpot(game.rooms.reef.tiles, game.rooms.reef.art));
});

for (const [name, files, want] of [
  ['a tileset that isn\'t there', make({ desert: PARTS.desert.replace('tileset=desert', 'tileset=dessert') }), /no tileset called "dessert".*Did you mean "desert"/],
  ['a tile that only another tileset has', make({ sea: PARTS.sea.replace(' tileset=sea', '') }), /uses "Q", but there is no tile for it here\. The tileset "desert" has one, for rooms on a map with tileset=desert/],
  ['a tile nobody has', make({ dune: PARTS.dune.replace('Q', '@') }), /uses "@", but there is no tile for it\.$/m],
  ['an empty tileset', make({ sets: `${PARTS.sets}tileset moon\n` }), /This tileset is empty/],
  ['a tile twice in one tileset', make({ sets: PARTS.sets.replace('tile , ', 'tile Q ') }), /already a tile "Q" in this tileset/],
  ['something else in a tileset', make({ sets: PARTS.sets.replace('  tile ,', '  title ,') }), /Unknown line "title" in this tileset\. Did you mean "tile"/],
  ['a change to such a tile in a scene, which could be played anywhere', make({}, 'scene dry\n  change 3 3 "Q"\n'), /this could happen in any room\. Say which at the end: in ROOM/],
]) test(`tileset: explains ${name}`, () => fails(files, want));

test('tileset: one mistake inside a tileset is told once, not again for every room that uses it', () => {
  assert.throws(() => compile(make({ sets: PARTS.sets.replace('tWater1', 'nowhere') })), (e) => !/problems/.test(e.message) && /nowhere/.test(e.message));
});
test('tileset: a scene that says which room may use that room\'s tiles, and one nobody uses gets a warning', () => {
  assert.doesNotThrow(() => compile(make({}, 'scene dry\n  change 3 3 "Q" in dune\n')));
  assert.match(compile(make({}, 'tileset moon\n  tile Q tBrick1 palette=brick\n')).warnings.join('\n'), /No map uses the tileset "moon"/);
});

// ---- names of pages ----
const BOOK = 'quest find "Find it"\n  note "Look."\nclue map "A map"\n  note "Old."\n', TELL = { dune: `${PARTS.dune}  on enter\n    quest find\n    clue map\n` };
async function pages(head) {
  const t = await play({ files: make(TELL, BOOK, head), start: { room: 'dune', x: 5, y: 7, dir: 'right' } });
  await t.step(3);
  const news = t.w.notices.list.map((n) => n.head), said = [], text = t.e.gfx.text;
  await t.tap('start', 20);
  t.e.gfx.text = function (s, ...at) { said.push(String(s)); return text.call(this, s, ...at); };
  for (let i = 0; i < 5; i++) { t.e.draw(); await t.tap('up', 10); }
  return { news, said };
}
test('names: a game that gives none has a Journal and Evidence, as before', async () => {
  const { news, said } = await pages('');
  assert.deepEqual(news, ['New in your journal', 'New evidence']);
  assert.ok(said.includes('Journal') && said.includes('Evidence'));
});
test('names: a game can call them something else, on the page and in the notice', async () => {
  const { news, said } = await pages('  journal "Notebook"\n  evidence "Findings"\n');
  assert.deepEqual(news, ['New in your notebook', 'New findings']);
  assert.ok(said.includes('Notebook') && said.includes('Findings'));
  assert.ok(!said.includes('Journal') && !said.includes('Evidence'));
});
test('names: the longest one still fits the notice, and a longer or missing one is explained', () => {
  assert.ok(('New in your '.length + 16) * 8 + 24 <= 256);
  assert.equal(compile(make({}, '', '  journal "Sixteen letters."\n')).game.names.journal.length, 16);
  for (const bad of ['"Seventeen letters"', '""', 'Notebook', '"One" "Two"']) fails(make({}, '', `  journal ${bad}\n`), /16 letters or fewer, such as: journal "Notebook"/);
});
