// The reachability check. Every broken little game here has a twin with one thing put right, and the twin must pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gameFiles } from '../scripts/files.mjs';
import { compile } from '../quest/compile.js';
import { reach } from '../quest/reach.js';
import { writePack } from '../quest/pack.js';
import { play } from './play/harness.mjs';
import { playHollow } from './play/hollow.mjs';

const workshop = await gameFiles('workshop');
const kit = Object.fromEntries(['art.quest', 'audio.quest', 'things.quest', 'arsenal.quest'].map((f) => [f, workshop[f]]));

// A game with these rooms in a row, from left to right, all of them bare floor with walls above and below.
// `rooms` is the script of each room by name, and the hero starts in the hall. Every room is open to its neighbours, along the row at Y 5.
const ART = (left, right) => ['X'.repeat(16), ...Array(4).fill('X' + '.'.repeat(14) + 'X'), `${left ? '.' : 'X'}${'.'.repeat(14)}${right ? '.' : 'X'}`, ...Array(5).fill('X' + '.'.repeat(14) + 'X'), 'X'.repeat(16)].map((r) => '    ' + r).join('\n');
function game(rooms, more = '') {
  const ids = Object.keys(rooms);
  const main = `include "art.quest"\ninclude "audio.quest"\ninclude "things.quest"\ninclude "arsenal.quest"
game "Test"
  hero sprites=hero palette=hero
  start ${ids.includes('hall') ? 'hall' : ids[0]} 7 7
map land
  row ${ids.join(' ')}
${ids.map((id, i) => `room ${id}\n  art\n${ART(i > 0, i < ids.length - 1)}\n${rooms[id]}`).join('\n')}
item torch "Torch" sprite=sword palette=steel
item gem "Gem" sprite=sword palette=steel
${more}
`;
  return { ...kit, 'main.quest': main };
}
const check = (files) => reach(compile(files)).found;
const show = (found) => found.map((f) => `${f.level}: ${f.text}`).join('\n');

// `broken` must give a finding of this level that says all of `says`, on the line that holds `line`. `fixed` must give none.
function pair(name, { level = 'certain', says, line, broken, fixed }) {
  test(`reach: ${name}`, () => {
    const files = game(...broken), found = check(files), hit = found.find((f) => f.level === level && says.every((s) => s.test(f.message)));
    assert.ok(hit, `wanted ${level} with ${says}, but got:\n${show(found)}`);
    assert.equal(hit.at.file, 'main.quest');
    assert.match(files['main.quest'].split('\n')[hit.at.line - 1], line, hit.text);
    assert.equal(show(check(game(...fixed))), '', 'the one put right should pass');
  });
}
const END = '  npc 7 3 "Elder" sprites=elder palette=elder\n    finish "The end"';
const GIVER = (item) => `  chest 3 3 ${item}`;

// ---- places and prizes ----
pair('a room that nothing leads to', {
  says: [/Nothing leads here/, /the room "attic"/], line: /^room attic/,
  broken: [{ hall: END }, `map up\n  row attic\nroom attic\n  art\n${ART()}`],
  fixed: [{ hall: `${END}\n  stairs 2 2 -> attic 7 7` }, `map up\n  row attic\nroom attic\n  art\n${ART()}\n  stairs 3 3 -> hall 7 7`],
});
pair('a chest that is walled in', {
  says: [/no way to get to the Gem in "hall"/], line: /chest 12 9/,
  broken: [{ hall: `${END}\n  put 10 7 4 4 "X"\n  put 12 9 "."\n  chest 12 9 gem` }],
  fixed: [{ hall: `${END}\n  put 10 7 4 4 "X"\n  put 11 7 "."\n  put 11 8 "."\n  put 12 9 "."\n  put 11 9 "."\n  chest 12 9 gem` }],
});
pair('a door whose key is behind it', {
  says: [/needs the Torch/, /only way to have the Torch is behind it/, /the room "cave"/, /the ending/], line: /lock 15 5 needs=torch/,
  broken: [{ hall: '  lock 15 5 needs=torch', cave: `${GIVER('torch')}\n${END}` }],
  fixed: [{ hall: `  lock 15 5 needs=torch\n${GIVER('torch')}`, cave: END }],
});
pair('two tools that each wait for the other', {
  says: [/goes round in a circle/, /the Torch/, /the Gem/], line: /lock/,
  broken: [{ west: GIVER('torch'), hall: '  lock 0 5 needs=gem\n  lock 15 5 needs=torch', east: `${GIVER('gem')}\n${END}` }],
  fixed: [{ west: GIVER('torch'), hall: '  lock 15 5 needs=torch', east: `${GIVER('gem')}\n${END}` }],
});
pair('a tool that nothing gives', {
  says: [/needs the Torch/, /Nothing in the game ever gives that/], line: /lock/,
  broken: [{ hall: '  lock 15 5 needs=torch', cave: END }],
  fixed: [{ hall: `  lock 15 5 needs=torch\n  sign 3 3\n    give torch`, cave: END }],
});
pair('a wall that needs a bomb', {
  says: [/weak wall needs a bomb/], line: /crack/,
  broken: [{ hall: '  crack 15 5', cave: END }],
  fixed: [{ hall: `  crack 15 5\n${GIVER('bombs')}`, cave: END }],
});
pair('bars that wait for an enemy nothing can beat', {
  says: [/nothing that can beat this enemy/, /only arrow hurts it/, /the ending/], line: /enemy brute 8 3/,
  broken: [{ hall: '', den: '  shutter 15 5 opens=clear\n  enemy brute 8 3', cave: END }, 'enemy brute sprites=slime1 palette=slimeGreen weak=arrow'],
  fixed: [{ hall: `${GIVER('sword')}\n  treasure 5 3 bow\n  treasure 9 3 coin 10`, den: '  shutter 15 5 opens=clear\n  enemy brute 8 3', cave: END }, 'enemy brute sprites=slime1 palette=slimeGreen weak=arrow'],
});
const PHASES = (first, second = '') => `enemy boss sprites=slime1 palette=slimeGreen health=20
  phase 12 ${first}
  phase 6 ${second || 'speed=1'}`;
const BARRED = { hall: `${GIVER('sword')}\n  enemy boss 9 3\n  shutter 15 5 opens=clear\n  chest 5 3 gem appears=clear`, cave: '' };
pair('a phase that nothing can hurt it in', {
  says: [/nothing that can beat this enemy once it's down to 12 health: only arrow hurts it/, /the Gem/], line: /enemy boss 9 3/,
  broken: [BARRED, PHASES('weak=arrow')], fixed: [{ ...BARRED, hall: `${BARRED.hall}\n  chest 7 3 bow\n  chest 9 9 coin 99` }, PHASES('weak=arrow')],
});
pair('a phase with helpers that nothing can beat', {
  says: [/nothing that can beat the tough that comes with this enemy: only fire hurts it/, /the Gem/], line: /enemy boss 9 3/,
  broken: [BARRED, `${PHASES('summons=tough guarded')}\nenemy tough sprites=slime1 palette=slimeGreen weak=fire`],
  fixed: [BARRED, `${PHASES('summons=tough guarded')}\nenemy tough sprites=slime1 palette=slimeGreen weak=sword`],
});
pair('a condition that can never be met', {
  says: [/needs "count gem >= 3"/, /the ending/], line: /if count gem >= 3/,
  broken: [{ hall: `  chest 3 3 gem\n  chest 5 3 gem\n  npc 7 3 "Elder" sprites=elder palette=elder\n    if count gem >= 3\n      finish "The end"\n    "Not yet."` }],
  fixed: [{ hall: `  chest 3 3 gem\n  chest 5 3 gem\n  chest 9 3 gem\n  npc 7 3 "Elder" sprites=elder palette=elder\n    if count gem >= 3\n      finish "The end"\n    "Not yet."` }],
});
pair('a story that waits for something no script sets in time', {
  says: [/goes round in a circle/, /the condition on main.quest line \d+, which needs "met_king"/, /"met_king" is behind the lock at hall 15 5/], line: /lock 15 5/,
  broken: [{ hall: `  lock 15 5 needs=torch\n  npc 7 3 "Guard" sprites=elder palette=elder\n    if met_king\n      give torch\n    else\n      "See the king first."`, court: `  npc 7 3 "King" sprites=elder palette=elder\n    set met_king\n    finish "The end"` }],
  fixed: [{ hall: `  lock 15 5 needs=torch\n  sign 3 3\n    set met_king\n  npc 7 3 "Guard" sprites=elder palette=elder\n    if met_king\n      give torch\n    else\n      "See the king first."`, court: END }],
});

// ---- keys and coins ----
const KEYS = (hall, mid = '') => [{ hall: `${hall}\n  lock 15 5`, den: `${mid}\n  lock 15 5`, cave: END }];
pair('too few keys', { says: [/aren't enough small keys/, /1 key can be had, and there are 2 locked doors/, /the ending/], line: /lock 15 5/, broken: KEYS(GIVER('smallkey')), fixed: KEYS(GIVER('smallkey'), GIVER('smallkey')) });
pair('keys that keep coming, from an enemy that returns', { says: [/aren't enough small keys/], line: /lock 15 5/, broken: KEYS(GIVER('smallkey')), fixed: [KEYS(`${GIVER('sword')}\n  enemy ratty 9 9`)[0], 'enemy ratty sprites=slime1 palette=slimeGreen drops=smallkey:50'] });
pair('a key that can go to the wrong door', {
  says: [/can run out of small keys/, /After opening hall 0 5/, /the ending/], line: /lock 15 5/,
  broken: [{ west: GIVER('gem'), hall: `  lock 0 5\n${GIVER('smallkey')}\n  lock 15 5`, cave: END }],
  fixed: [{ west: GIVER('gem'), hall: `  lock 0 5\n${GIVER('smallkey')}\n  treasure 5 3 smallkey\n  lock 15 5`, cave: END }],
});
const SHOP = (coins, extra = '') => [{ hall: `  lock 15 5 needs=torch\n  sale 9 3 torch 50 once\n  chest 3 3 coin ${coins}\n${extra}`, cave: END }];
pair('a price nobody can pay', { says: [/This costs 50, and there are only 30 coins/, /the ending/], line: /sale 9 3 torch/, broken: SHOP(30), fixed: SHOP(50) });
pair('coins that can be spent on something else', { level: 'likely', says: [/has to buy the Torch/, /could leave too few/], line: /sale 9 3 torch/, broken: SHOP(60, '  sale 11 3 gem 20'), fixed: SHOP(80, '  sale 11 3 gem 20 once') });
pair('two things to buy, with coins for one', {
  says: [/has to buy the (Torch|Gem) and the (Torch|Gem)/, /costs 80/], line: /sale/,
  broken: [{ hall: '  lock 15 5 needs=torch\n  sale 9 3 torch 40 once\n  sale 11 3 gem 40 once\n  chest 3 3 coin 60', den: '  lock 15 5 needs=gem', cave: END }],
  fixed: [{ hall: '  lock 15 5 needs=torch\n  sale 9 3 torch 40 once\n  sale 11 3 gem 40 once\n  chest 3 3 coin 80', den: '  lock 15 5 needs=gem', cave: END }],
});

// ---- traps ----
pair('a lock on the wrong side of an edge', {
  level: 'likely', says: [/stops nobody/], line: /lock 0 5/,
  broken: [{ hall: GIVER('torch'), cave: `  lock 0 5 needs=torch\n${END}` }],
  fixed: [{ hall: `${GIVER('torch')}\n  lock 15 5 needs=torch`, cave: `  lock 0 5 needs=torch\n${END}` }],
});
pair('a drop with no way back up', {
  says: [/leaves the hero stuck/], line: /warp 12 9 -> pit/,
  broken: [{ hall: `${END}\n  warp 12 9 -> pit 7 7` }, `map below\n  row pit\nroom pit\n  art\n${ART()}`],
  fixed: [{ hall: `${END}\n  warp 12 9 -> pit 7 7` }, `map below\n  row pit\nroom pit\n  art\n${ART()}\n  stairs 3 3 -> hall 7 7`],
});
pair('a drop that needs something to climb out again', {
  says: [/without the Torch leaves the hero stuck/], line: /warp 12 9 -> pit/,
  broken: [{ hall: `${END}\n${GIVER('torch')}\n  warp 12 9 -> pit 7 7` }, `map below\n  row pit\nroom pit\n  art\n${ART()}\n  put 1 3 15 1 "X"\n  lock 8 3 needs=torch\n  put 8 3 "."\n  stairs 3 2 -> hall 7 7`],
  fixed: [{ hall: `${END}\n${GIVER('torch')}\n  warp 12 9 -> pit 7 7 when has torch` }, `map below\n  row pit\nroom pit\n  art\n${ART()}\n  put 1 3 15 1 "X"\n  lock 8 3 needs=torch\n  put 8 3 "."\n  stairs 3 2 -> hall 7 7`],
});

// ---- things that must pass ----
const passes = (name, ...what) => test(`reach: passes ${name}`, () => assert.equal(show(check(game(...what))), ''));
passes('a dungeon that can be done in more than one order', {
  west: GIVER('smallkey'), hall: `${GIVER('smallkey')}\n  treasure 9 9 smallkey\n  lock 0 5\n  lock 15 5`, east: `${GIVER('torch')}\n  lock 15 5 needs=torch`, throne: END,
}, '');
passes('a phase that gives the very thing needed for the next one', { hall: `${GIVER('sword')}\n${GIVER('coin 99').replace('3 3', '5 3')}\n  enemy boss 9 3\n  shutter 15 5 opens=clear`, cave: END }, `${PHASES('speed=1', 'weak=arrow')}`.replace('speed=1', 'speed=1\n    give bow'));
test('reach: a phase so short that a strong blow could carry past it is no certain mistake', () => {
  const found = check(game({ hall: `${GIVER('sword')}\n  enemy boss 9 3\n  shutter 15 5 opens=clear`, cave: END }, 'enemy boss sprites=slime1 palette=slimeGreen health=9\n  phase 3 weak=arrow\n  phase 2 weak=any'));
  assert.deepEqual(found.map((f) => f.level), ['unsure'], show(found));
});
passes('a gift that is only given once, by its own condition', { hall: `  lock 15 5 needs=torch\n  sale 9 3 torch 20 once\n  npc 3 3 "Aunt" sprites=elder palette=elder\n    if not gifted\n      set gifted\n      give coin 20`, cave: END });
for (const name of ['game', 'workshop']) test(`reach: finds nothing wrong in ${name}`, async () => assert.equal(show(check(await gameFiles(name))), ''));

test('reach: a gift given once by its own condition doesn\'t count as endless', () => {
  const found = check(game({ hall: `  lock 15 5 needs=torch\n  sale 9 3 torch 50 once\n  npc 3 3 "Aunt" sprites=elder palette=elder\n    if gifted\n      "That was all."\n      stop\n    set gifted\n    give coin 20`, cave: END }));
  assert.match(show(found), /certain: .*This costs 50, and there are only 20 coins to be had/);
});

// ---- what it can't work out ----
test('reach: says so when a condition is beyond it, without calling it broken', () => {
  const riddle = (cond) => game({ hall: `  lock 15 5 needs=torch\n  on enter\n    set a = a * 2 + 1\n  npc 7 3 "Sphinx" sprites=elder palette=elder\n    if ${cond}\n      give torch`, cave: END });
  const found = check(riddle('a % 97 == 45'));
  assert.deepEqual([...new Set(found.map((f) => f.level))], ['unsure']);
  assert.match(show(found), /Can't tell whether the hero ever gets past this, because it depends on "a % 97 == 45"\. It holds up: .*the ending/);
  assert.equal(show(check(riddle('a >= 0'))), '');
});

// ---- against the real engine ----
test('reach: never rules out a tile that the hero walks on, all through Lantern Hollow', async () => {
  const files = await gameFiles('game'), { can } = reach(compile(files)), t = await play({ files, seed: 1, keep: false }), { step } = t, walked = new Set();
  t.step = async (n = 1) => {
    while (n-- > 0) {
      await step(1);
      const { w } = t, x = w && Math.floor((w.player.x + 8) / 16), y = w && Math.floor((w.player.y + 11) / 16);
      if (!w || x < 0 || y < 0 || x > 15 || y > 11) continue;
      walked.add(`${w.room.id} ${x} ${y}`);
      assert.ok(can(w.room.id, x, y), `the hero stands on ${w.room.id} ${x} ${y}`);
    }
  };
  await playHollow(t);
  assert.ok(walked.size > 200);
});

// ---- npm run check ----
test('reach: npm run check tells of it, and fails only if it is certain', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'reach-')); t.after(() => rm(folder, { recursive: true }));
  const run = async (files) => {
    const pack = join(folder, 'x.qpkg');
    await writeFile(pack, await writePack(files));
    return new Promise((done) => { execFile(process.execPath, [new URL('../scripts/check.mjs', import.meta.url).pathname, pack], (e, out) => done([e?.code || 0, out])); });
  };
  const [bad, said] = await run(game(...SHOP(30)));
  assert.equal(bad, 1);
  assert.match(said, /^Out of reach: main\.quest, line \d+: This costs 50/m);
  assert.match(said, /runs, but part of it can't be finished/);
  const [likely, warned] = await run(game(...SHOP(60, '  sale 11 3 gem 20')));
  assert.equal(likely, 0);
  assert.match(warned, /^Possible trap: [^]*is good to go/m);
});
