import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseTree, parseExpr, tokens } from '../quest/parse.js';
import { gather, compile } from '../quest/compile.js';
import { commands, compileBlock } from '../quest/commands.js';
import { behaviors } from '../engine/behaviors.js';
import { reader } from '../scripts/files.mjs';
import { readPack, writePack, titleOf, fileName } from '../quest/pack.js';
import { newState, noRoomFor } from '../engine/state.js';
import { wrap } from '../engine/ui.js';
import { parseChannel } from '../engine/audio.js';

const demo = () => gather('main.quest', (n) => readFile(new URL('../game/' + n, import.meta.url), 'utf8'));
const files = await demo();
const swap = (name, a, b) => { assert.ok(files[name].includes(a), `demo has: ${a}`); return { ...files, [name]: files[name].replace(a, b) }; };
const value = (text, s = {}) => parseExpr(tokens(text), { file: 't', line: 1 })({ items: {}, vars: {}, coins: 0, keys: 0, hp: 6, maxHp: 6, ...s });

test('the demo compiles with no warnings', () => {
  const { game, warnings } = compile(files);
  assert.deepEqual(warnings, []);
  assert.equal(game.title, 'Lantern Hollow');
  assert.deepEqual(game.start(), { map: 'homes', rx: 0, ry: 0, x: 8, y: 7, dir: 'down' });
});

test('conditions follow normal precedence', () => {
  assert.equal(value('1 + 2 * 3'), 7);
  assert.equal(value('(1 + 2) * 3'), 9);
  assert.equal(value('10 - 3 - 2'), 5);
  assert.equal(value('not has key and coins >= 5', { coins: 5 }), 1);
  assert.equal(value('has key or met', { vars: { met: 1 } }), 1);
  assert.equal(value('count bombs == 4', { items: { bombs: 4 } }), 1);
  assert.equal(value('never_set'), 0);
  assert.equal(value('4 / 0'), 0);
});

test('comments, quotes and art survive parsing', () => {
  const [n] = parseTree('sign 1 2 "see http://x // not a comment" // a comment', 'f');
  assert.equal(n.tokens[3].str, 'see http://x // not a comment');
  assert.equal(n.tokens.length, 4);
  const [r] = parseTree('room a\n  art\n    #..#\n    //..\n  chest 1 1 key', 'f');
  assert.deepEqual(r.children[0].rows, ['#..#', '//..']);
  assert.equal(r.children.length, 2);
});

const mistakes = [
  ['a wrong name gets a suggestion', 'things.quest', 'palette=slimeRed', 'palette=slimeRd', /line \d+: There is no palette called "slimeRd"\. Did you mean "slimeRed"\?/],
  ['an unknown command', 'village.quest', 'set met_elder', 'sett met_elder', /Unknown command "sett"\. Did you mean "set"\?/],
  ['a room row of the wrong width', 'wilds.quest', 'T..T........T..T', 'T..T........T..', /is 15 wide\. It should be 16/],
  ['a warp into a wall', 'village.quest', 'village 3 5 down', 'village 3 3 down', /inside a solid tile/],
  ['a missing closing quote', 'village.quest', '"Look all you like."', '"Look all you like.', /missing its closing quote/],
  ['a letter the font lacks', 'village.quest', 'Look all you like.', 'Look all you like\u2014please.', /Use a plain - instead/],
  ['a missing item', 'things.quest', '      take tonic', '      take tonicc', /There is no item called "tonicc"/],
  ['a stray else', 'things.quest', '    if health >= max_health\n      narrate "You feel fine already. Better to save it."\n', '', /"else" has no "if"/],
];
for (const [name, file, a, b, want] of mistakes) test(`explains ${name}`, () => assert.throws(() => compile(swap(file, a, b)), want));

test('warns about a variable that is never set, and edges that do not meet', () => {
  assert.match(compile(swap('village.quest', 'if not met_elder', 'if not met_eldr')).warnings.join(), /"met_eldr" is checked but never set\. Did you mean "met_elder"/);
  assert.match(compile(swap('wilds.quest', 'T.T.............', 'T.T............T')).warnings.join(), /edge between "wood" and "village" doesn't line up at row 5/);
});

test('a missing include names the line that asked for it', async () => {
  await assert.rejects(gather('a', async (n) => { if (n === 'a') return '\ninclude "b"'; throw new Error(); }), /a, line 2: Can't find the file "b"/);
});

test('scripts run in order, branch, loop and stop', async () => {
  const said = [], w = { state: { items: {}, vars: {}, coins: 7 }, say: async (t) => { said.push(t); } };
  const ctx = { guess: () => '', need: () => ({}), readsVar() {}, writesVar() {}, checkText() {}, needId() {} };
  const src = 'set n = 1\nrepeat 3\n  set n = n * 2\nif n == 8 and coins > 5\n  "n is {n}, {coins + 1}"\nelse\n  "wrong"\nstop\n"never"';
  await compileBlock(parseTree(src, 'f'), ctx)(w);
  assert.deepEqual(said, ['n is 8, 8']);
});

test('every command is in the guide', async () => {
  const guide = await readFile(new URL('../docs/SCRIPTING.md', import.meta.url), 'utf8');
  for (const c of Object.keys(commands)) assert.match(guide, new RegExp('`' + c + '[ `]'), c);
});

test('text wraps, and songs hold notes', () => {
  assert.deepEqual(wrap('one two three', 7), ['one two', 'three']);
  assert.deepEqual(parseChannel('c4 . - | e4').notes, [{ step: 0, note: 'c4', len: 2 }, { step: 3, note: 'e4', len: 1 }]);
});

test('the tiny game in the guide works as printed', async () => {
  const guide = await readFile(new URL('../docs/SCRIPTING.md', import.meta.url), 'utf8');
  const tiny = guide.split('## A tiny complete game')[1].split('```')[1];
  const { warnings } = compile({ ...await gather('main.quest', async (n) => (n === 'main.quest' ? tiny : files[n])) });
  assert.deepEqual(warnings.filter((w) => w.startsWith('main.quest')), []);
});

const workshop = await gather('main.quest', reader('workshop'));
const swapIn = (name, a, b) => { assert.ok(workshop[name].includes(a), `workshop has: ${a}`); return { ...workshop, [name]: workshop[name].replace(a, b) }; };

test('the Workshop compiles with no warnings, and shows every enemy behavior', () => {
  const { game, warnings } = compile(workshop);
  assert.deepEqual(warnings, []);
  const used = new Set(Object.values(game.enemies).map((e) => e.behavior));
  assert.deepEqual(Object.keys(behaviors).filter((b) => !used.has(b)), []);
});

const kitMistakes = [
  ['a wrong way to hit', 'arsenal.quest', 'weak=arrow', 'weak=arow', /"arow" isn't a way to hit something.*Did you mean "arrow"\?/],
  ['a bow with nothing to fire', 'arsenal.quest', 'use=bow shot=arrow', 'use=bow', /A bow needs shot=NAME/],
  ['guarded with no limbs', 'arsenal.quest', 'guarded limbs=eyelet:8:ring', 'guarded', /needs limbs=/],
  ['a maze that leads nowhere', 'yard.quest', 'maze=left,left,right exit=up', 'maze=left,left,down exit=up', /no room that way/],
  ['a goal that is not a room', 'main.quest', 'goal=kingden', 'goal=kingdn', /There is no room called "kingdn"\. Did you mean "kingden"\?/],
];
for (const [name, file, a, b, want] of kitMistakes) test(`explains ${name}`, () => assert.throws(() => compile(swapIn(file, a, b)), want));

test('every behavior, trait and kind of item is in the guide', async () => {
  const guide = await readFile(new URL('../docs/SCRIPTING.md', import.meta.url), 'utf8');
  const source = await readFile(new URL('../quest/compile.js', import.meta.url), 'utf8');
  const list = (re) => [...re.exec(source)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const kinds = list(/const ITEM_USES = \[(.*)\];/), traits = list(/flags: \[('grabs'.*?)\]/);
  for (const word of [...Object.keys(behaviors), ...kinds.filter((k) => k !== 'keepsake'), ...traits]) assert.match(guide, new RegExp('`[^`\\n]*\\b' + word + '\\b'), word);
});

test('a package gives back exactly what went in', async () => {
  const odd = { ...files, 'empty.quest': '', 'part two/caf\u00e9.quest': '// na\u00efve \u2603\r\n' };
  assert.deepEqual(await readPack(await writePack(odd)), odd);
  assert.equal(titleOf(files), 'Lantern Hollow');
  assert.equal(fileName('Caf\u00e9: The 2nd Quest!'), 'cafe-the-2nd-quest.qpkg');
});

test('a package can be a zipped folder, with the clutter a Mac adds', async () => {
  const zipped = await writePack({ 'My Game/main.quest': 'game "X"', 'My Game/bits/a.quest': 'a', '__MACOSX/My Game/._main.quest': 'junk', 'My Game/notes.txt': 'hello', 'stray.quest': 'b' });
  assert.deepEqual(await readPack(zipped), { 'main.quest': 'game "X"', 'bits/a.quest': 'a' });
});

test('explains a package it cannot open', async () => {
  const good = await writePack({ 'main.quest': 'game "X" // '.repeat(50) });
  await assert.rejects(readPack(new TextEncoder().encode('not a zip')), /isn't a quest package/);
  await assert.rejects(readPack(await writePack({ 'other.quest': 'x' })), /no main\.quest/);
  const hurt = good.slice(); hurt[45] ^= 255;
  await assert.rejects(readPack(hurt), /damaged/);
  const lying = good.slice(), v = new DataView(lying.buffer), at = v.getUint32(lying.length - 6, true);
  v.setUint32(at + 24, 5, true);
  await assert.rejects(readPack(lying), /larger than it claims/);
});

const annex = (a, b) => compile(swapIn('annex.quest', a, b));
test('rooms copy a layout, close doors, flip and add pieces', () => {
  const { rooms } = compile(workshop).game;
  assert.equal(rooms.drained.art[5], 'X--ooooooo------');
  assert.equal(rooms.drained.art[0], 'XXXiXXXXXXXXiXXX');
  assert.equal(rooms.drained.art[11], 'XXXXXXX--XXXXXXX');
  assert.equal(rooms.sentry.art[3], 'X---P------P---X');
  assert.equal(annex('room walleast like=cross doors=left,up', 'room walleast like=wallwest doors=left,up').game.rooms.walleast.art[5], '---------------X');
});
for (const [name, a, b, want] of [
  ['a layout that does not exist', 'room walleast like=cross', 'room walleast like=cros', /no layout or room called "cros"\. Did you mean "cross"/],
  ['rooms that copy each other', 'room walleast like=cross', 'room walleast like=walleast', /copy each other in a circle/],
  ['a door the layout lacks', '  XXXXXXX--XXXXXXX', '  XXXXXXXXXXXXXXXX', /no way out going down/],
  ['a change to a tile that does not exist', 'change "o" "-"', 'change "o" "?"', /There is no tile "\?"/],
  ['a change outside the room', 'change 3 3 7 2 "-"', 'change 12 3 7 2 "-"', /outside the room/],
]) test(`explains ${name}`, () => assert.throws(() => annex(a, b), want));

test('warns about waiting for a clear that can never come', () => {
  assert.match(annex('  enemy slime 5 5\n  enemy slime 10 6\n', '').warnings.join(), /nothing here to beat/);
});

test('knows when the hero can\'t carry more', () => {
  const { items } = compile(workshop).game, s = newState({});
  assert.equal(noRoomFor(s, items.bait), '');
  s.items = { bait: 5, greatshield: 1, tonic: 3 };
  assert.match(noRoomFor(s, items.bait), /can't carry/);
  assert.match(noRoomFor(s, items.greatshield), /already have/);
  assert.equal(noRoomFor(s, items.tonic), '');
  s.limits.bait = 9;
  assert.equal(noRoomFor(s, items.bait), '');
});

test('blowing on the cartridge switches god mode on and off, but only on screens that listen', async () => {
  const { Secret } = await import('../engine/secret.js');
  const screen = { secrets: true }, e = { god: false, scenes: [screen], get top() { return this.scenes.at(-1); }, input: { now: new Set() }, audio: { puff() {}, effect() {} }, push(s) { this.shown = s; } };
  const secret = new Secret(e), enter = (...keys) => keys.forEach((k) => { e.input.now = new Set([k]); secret.watch(); });
  enter('up', 'b', 'b', 'down', 'start'); assert.equal(e.god, false);
  enter('up', 'up', 'b', 'b', 'b', 'down', 'start'); assert.equal(e.god, true);
  assert.equal(e.input.now.size, 0);
  screen.secrets = false;
  enter('up', 'b', 'b', 'b', 'down', 'start'); assert.equal(e.god, true);
  screen.secrets = true;
  enter('up', 'b', 'b', 'b', 'down', 'start'); assert.equal(e.god, false);
});
