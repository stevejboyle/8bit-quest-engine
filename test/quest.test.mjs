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
import { VERSION, newer, wanted } from '../quest/version.js';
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
  const ctx = { guess: () => '', attempt: (fn) => fn(), condition: (toks, n) => ({ test: parseExpr(toks, n.at) }), need: () => ({}), readsVar() {}, writesVar() {}, checkText() {}, needId() {} };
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

test('blowing on the cartridge switches developer mode on and off, but only on screens that listen', async () => {
  const { Secret } = await import('../engine/secret.js');
  const screen = { secrets: true }, e = { dev: false, scenes: [screen], get top() { return this.scenes.at(-1); }, input: { now: new Set() }, audio: { puff() {}, effect() {} }, push(s) { this.shown = s; } };
  const secret = new Secret(e), enter = (...keys) => keys.forEach((k) => { e.input.now = new Set([k]); secret.watch(); });
  enter('up', 'b', 'b', 'down', 'start'); assert.equal(e.dev, false);
  enter('up', 'up', 'b', 'b', 'b', 'down', 'start'); assert.equal(e.dev, true);
  assert.equal(e.input.now.size, 0);
  screen.secrets = false;
  enter('up', 'b', 'b', 'b', 'down', 'start'); assert.equal(e.dev, true);
  screen.secrets = true;
  enter('up', 'b', 'b', 'b', 'down', 'start'); assert.equal(e.dev, false);
});

// ---- companions, snow, jumps and other extras, tried out on the Workshop ----
const EXTRAS = `
item pup "Pup" sprite=fairy palette=hero use=boomerang follows=pup runs
map snowy "Snowfield" music=wilds snow
  row field shed
room field
  art
${'    ................\n'.repeat(12)}  sign 3 3 "Out in the open."
room shed
  art
${'    ................\n'.repeat(11)}    ........P.......
  sign 8 11 "On a pillar."
  oneway 0 5 right
jump "Garden" garden 7 5 up
  give pup quietly
jump "Snowfield" field 7 5 up
  give raft quietly
`;
const withExtras = (change = (s) => s) => {
  // The pup borrows the hero's pictures, so this needs no art of its own.
  const art = workshop['art.quest'].match(/^sprite heroSide1\n(?: .*\n)+/m)[0];
  const pup = [1, 2].map((n) => art.replace('heroSide1', 'pup' + n)).join('\n');
  const main = workshop['main.quest'].replace('  start hall 7 8 up\n', '  start hall 7 8 up\n  snow\n  autosave\n  fallen "Up you get."\n').replace('weaponpalette=steel', 'weaponpalette=steel wakes=all');
  return compile({ ...workshop, 'main.quest': change(main + '\n' + pup + EXTRAS) });
};
const swapExtra = (a, b) => (s) => { assert.ok(s.includes(a), `extras have: ${a}`); return s.replace(a, b); };
const fakeEngine = () => ({ dev: true, audio: { play() {}, effect() {} }, input: {}, scenes: [], push(s) { this.scenes.push(s); }, replaceAll(s) { this.scenes = [s]; } });

test('companions, snow, autosave and kinder falls compile', () => {
  const { game, warnings } = withExtras();
  assert.deepEqual(warnings, []);
  assert.deepEqual(game.items.pup.follows, ['pup1', 'pup2']);
  assert.equal(game.items.pup.runs, true);
  assert.equal(game.hero.wakes, Infinity);
  assert.ok(game.autosave && game.snow && game.maps.snowy.weather[0][0] === 'snow' && !game.maps.yard.weather);
  assert.equal(game.fallen, 'Up you get.');
});

test('words on a solid tile have no signpost', () => {
  const { rooms } = withExtras().game, sign = (room) => rooms[room].actors.find((a) => a.type === 'sign');
  assert.equal(sign('shed').unseen, true);
  assert.equal(sign('field').unseen, undefined);
});

for (const [name, a, b, want] of [
  ['equipping something that has no use', '  give raft quietly\n', '  equip raft\n', /isn't used with the B button/],
  ['"on beaten" without a finisher', 'map snowy', 'enemy softy sprites=goblin palette=wooden behavior=walk\n  on beaten\n    sound secret\nmap snowy', /needs finisher=/],
  ['a follower with no pictures', 'follows=pup', 'follows=pop', /pop1/],
  ['a loop event outside a maze', '  sign 3 3 "Out in the open."', '  on loop 3\n    sound secret', /for a room with a maze/],
]) test(`explains ${name}`, () => assert.throws(() => withExtras(swapExtra(a, b)), want));

test('an enemy with a finisher can have lines for when it drops', () => {
  const { game } = withExtras(swapExtra('map snowy', 'enemy hardy sprites=goblin palette=wooden behavior=walk finisher=arrow\n  on beaten\n    sound secret\nmap snowy'));
  assert.equal(typeof game.enemies.hardy.onBeaten, 'function');
});

test('autosave happens before a room\'s scripts, and not before the story begins', async () => {
  const { World } = await import('../engine/world.js');
  const { game } = withExtras(swapExtra('  sign 3 3 "Out in the open."', '  on enter\n    sound secret'));
  const saves = []; game.save = (w) => saves.push([w.room.id, w.queue.length]);
  const w = new World(fakeEngine(), game, newState(game.start()));
  assert.equal(saves.length, 0);
  w.state.frames = 1; w.load({ map: 'snowy', rx: 0, ry: 0, x: 7, y: 5 });
  assert.deepEqual(saves, [['field', 0]]);
  assert.equal(w.queue.length, 1);
});

test('a one-way gate at the edge of a room can\'t be entered from the room before it', async () => {
  const { World } = await import('../engine/world.js');
  const reach = (change) => {
    const { game } = withExtras(change), w = new World(fakeEngine(), game, newState(game.start())), p = w.player;
    w.load({ map: 'snowy', rx: 0, ry: 0, x: 14, y: 5 }); p.dir = 'right';
    let n = 0; while (n++ < 40 && w.move(p, 1, 0));
    return p.x;
  };
  assert.ok(reach() > 248);
  assert.ok(reach(swapExtra('oneway 0 5 right', 'oneway 0 5 left')) < 243);
});

test('every place to jump to works, builds on the ones before, and is never saved', async () => {
  const { addScreens } = await import('../engine/screens.js');
  const written = [], engine = fakeEngine(), game = addScreens(engine, withExtras().game, { read: () => null, write: (s) => written.push(s) });
  assert.equal(game.jumps.length, 2);
  for (let i = 0; i < game.jumps.length; i++) {
    await game.jumpTo(i);
    const w = engine.scenes[0];
    assert.equal(w.blocked(w.player, w.player.x, w.player.y), false, game.jumps[i].label);
    assert.equal(game.save(w), false);
  }
  const { items } = engine.scenes[0].state;
  assert.ok(items.pup && items.raft);
  assert.equal(written.length, 0);
});

test('a maze can speak up on every third loop, but not to someone who gets it right', async () => {
  const { World } = await import('../engine/world.js');
  const maze = 'room twisty maze=left,left,right exit=up\n';
  assert.ok(workshop['yard.quest'].includes(maze));
  const { game } = compile({ ...workshop, 'yard.quest': workshop['yard.quest'].replace(maze, maze + '  on loop 3\n    sound secret\n') });
  const w = new World(fakeEngine(), game, newState(game.start()));
  w.load({ map: 'yard', rx: 3, ry: 1, x: 7, y: 6 });
  Object.assign(w.engine, { gfx: { make: () => ({ getContext() {} }) } }); w.on = () => ({}); w.drawRoom = () => {};
  const go = (x) => { w.queue = []; w.player.x = x; w.player.y = 88; w.checkEdges(); return [w.room.id, w.queue.length]; };
  assert.deepEqual([go(270), go(270), go(270)], [['twisty', 0], ['twisty', 0], ['twisty', 1]]);
  assert.deepEqual([go(-20), go(-20), go(270)], [['twisty', 0], ['twisty', 0], ['clearing', 0]]);
});

test('jumping about works in any game that lists places', async () => {
  const { addScreens } = await import('../engine/screens.js');
  const engine = fakeEngine(), game = addScreens(engine, compile(files).game, { read: () => null, write: () => true });
  game.install();
  await game.jumpTo(1);
  assert.equal(engine.scenes[0].room.id, 'entry');
  assert.ok(engine.scenes[0].state.items.sword && engine.scenes[0].state.items.gatekey);
});

// ---- time and weather, tried out in Fairlight, the Workshop's own village ----
const { World } = await import('../engine/world.js');
const sky = await import('../engine/sky.js');
const fairlight = (rx = 0) => {
  const { game } = compile(workshop); game.install();
  const w = new World({ ...fakeEngine(), transition: async (f) => f() }, game, newState(game.start()));
  w.state.skies.hamlet = 'clear';
  w.load({ map: 'hamlet', rx, ry: 0, x: 7, y: 7 });
  w.engine.input = { pressed: () => false, dir: () => null };
  return w;
};
const kinds = (w) => w.actors.filter((a) => !a.dead && a.type !== 'puff' && a.type !== 'sign').map((a) => a.type.replace('enemy:', '')).sort().join();
const steps = (w, n) => { for (let i = 0; i < n; i++) w.update(w.engine); };
const script = (text, game) => { const main = workshop['main.quest'] + '\nscene trial\n' + text.replace(/^/gm, '  ') + '\n'; return compile({ ...workshop, 'main.quest': game ? game(main) : main }).game; };

test('a day passes at the pace the script asks for, and night runs from dusk to dawn', () => {
  const w = fairlight(), clock = w.game.clock, s = w.state;
  assert.equal(sky.clockText(s), 'Day 1, 8 AM');
  for (let i = 0; i < clock.minutes * 3600 + 5; i++) sky.tick(clock, s);
  assert.equal(sky.clockText(s), 'Day 2, 8 AM');
  const night = [...Array(24).keys()].filter((h) => sky.isNight(clock, { clock: h * 60 }));
  assert.deepEqual(night, [0, 1, 2, 3, 4, 5, 19, 20, 21, 22, 23]);
  sky.skipTo(s, 8); assert.equal(sky.dayOf(s), 3);
  s.clockStopped = true; const was = s.clock; sky.tick(clock, s); assert.equal(s.clock, was);
});

test('creatures of the night replace those of the day while the hero watches', () => {
  const w = fairlight(1), clears = [];
  w.emit = (e) => clears.push(e);
  assert.equal(kinds(w), 'slime,slime');
  w.skipTo(19); steps(w, 1);
  assert.equal(kinds(w), 'bones,bones');
  w.kill(w.actors.find((a) => a.type === 'enemy:bones')); steps(w, 1);
  w.skipTo(6); steps(w, 1);
  assert.equal(kinds(w), 'slime,slime');
  assert.deepEqual(clears, []);
  w.skipTo(19); steps(w, 1);
  assert.equal(kinds(w), 'bones');
  w.state.skies.hamlet = 'fog'; steps(w, 1);
  assert.equal(kinds(w), 'bones,shade');
});

test('nobody appears right on top of the hero', () => {
  const w = fairlight(1), p = w.player;
  p.x = 9 * 16; p.y = 3 * 16; w.skipTo(19); w.arrive();
  assert.equal(kinds(w), 'bones');
  p.x = 32; p.y = 160; w.arrive();
  assert.equal(kinds(w), 'bones,bones');
});

test('the stall door only works in opening hours', () => {
  const w = fairlight(), door = w.room.warps[0];
  const open = (h) => { w.state.clock = h * 60; return w.isOpen(door); };
  assert.deepEqual([open(7), open(8), open(19), open(20)], [false, true, true, false]);
});

test('night, the hour and the weather each run their own events, once', () => {
  const w = fairlight(), run = [];
  w.trigger = (e, test) => { if (e !== 'step') run.push(e + ['', '!'][+!!test?.({ hour: 19, weather: 'rain' })]); };
  w.skipTo(19); w.turn(); w.state.skies.hamlet = 'rain'; w.turn(); w.skipTo(6);
  assert.deepEqual(run, ['hour!', 'night', 'weather!', 'hour', 'day']);
});

test('weather follows its odds, holds for a spell, and gives way to a script', () => {
  const { game } = compile(workshop), s = newState({}), seen = {};
  s.seed = 7;
  for (let i = 0; i < 4000; i++) { s.clock = i * 180; const k = sky.weatherOn(game, s, 'hamlet'); s.clock += 179; assert.equal(sky.weatherOn(game, s, 'hamlet'), k); seen[k] = (seen[k] || 0) + 1; }
  assert.ok(Math.abs(seen.clear / 4000 - 4 / 9) < 0.04 && Math.abs(seen.rain / 4000 - 2 / 9) < 0.04 && seen.storm && seen.fog && seen.snow);
  s.skies.hamlet = 'snow'; assert.equal(sky.weatherOn(game, s, 'hamlet'), 'snow');
  assert.equal(sky.weatherOn(game, s, 'stall'), 'clear');
});

test('scripts can read and set the time and weather', async () => {
  const g = script('time 20\nif night and hour == 20 and day == 1\n  set a\nweather rain in hamlet\nif weather rain in hamlet and not weather rain\n  set b\nweather back in hamlet\ntime stop');
  const w = new World({ ...fakeEngine(), transition: async (f) => f() }, g, newState(g.start()));
  await g.scenes.trial(w);
  assert.deepEqual([w.state.vars.a, w.state.vars.b, w.state.skies, w.state.clockStopped], [1, 1, {}, true]);
});

const noClock = (s) => s.replace('  clock minutes=6\n', '');
test('a game with no clock can use night, day, hour and weather as its own names', () => {
  const plain = { ...files, 'main.quest': files['main.quest'] + '\nscene trial\n  set night = 2\n  set hour = 3\n  set weather = 4\n  if night + hour + weather == 9\n    set day\n' };
  const { game, warnings } = compile(plain);
  assert.deepEqual(warnings, []);
  assert.equal(game.clock, undefined);
  assert.equal(new World(fakeEngine(), game, newState(game.start())).state.clock, undefined);
});
for (const [name, text, want, game] of [
  ['setting the hour like a variable', 'set hour = 3', /"hour" is built in\. Use time/],
  ['an hour that does not exist', 'time 24', /from 0, for midnight, to 23/],
  ['weather that does not exist', 'weather rainy', /isn't a kind of weather.*Did you mean "rain"\?/],
  ['asking about weather that does not exist', 'if weather sunny\n  stop', /"sunny" isn't a kind of weather/],
  ['weather on a map that does not exist', 'weather rain in hamlt', /There is no map called "hamlt"\. Did you mean "hamlet"\?/],
  ['dawn after dusk', 'stop', /dawn has to come before dusk/, (s) => s.replace('clock minutes=6', 'clock dawn=20')],
]) test(`explains ${name}`, () => assert.throws(() => script(text, game), want));
test('explains changing the time with no clock', () => {
  assert.throws(() => compile({ ...files, 'main.quest': files['main.quest'] + '\nscene trial\n  time 20\n' }), /This game has no clock/);
  assert.throws(() => compile({ ...workshop, 'main.quest': noClock(workshop['main.quest']) }), /no clock/);
});

// ---- the quest journal ----
const { pagesOf, entries } = await import('../engine/journal.js');
const QUESTS = `
quest cat "The lost cat"
  note "Look in the wood."
  note "Take {coins} coins to Pip." when has bait
quest pie "Pie"
  note "Bake it."
scene trial
  quest cat
  quest pie
  if quest cat and not quest pie done
    set a
  quest pie done
  quest pie
  if quest pie done and not quest pie
    set b
`;
const journal = (change = (s) => s) => compile({ ...workshop, 'main.quest': workshop['main.quest'] + change(QUESTS) });

test('the journal lists open quests first, with the note that fits', async () => {
  const { game, warnings } = journal(), w = new World(fakeEngine(), game, newState(game.start()));
  assert.deepEqual(warnings, []);
  await game.scenes.trial(w);
  assert.deepEqual(w.state.vars, { a: 1, b: 1 });
  assert.deepEqual(w.state.journal, { cat: 'open', pie: 'done' });
  assert.deepEqual(entries(game, w.state), [{ title: 'The lost cat', done: false, lines: ['Look in the wood.'] }, { title: 'Pie', done: true, lines: [] }]);
  w.state.items.bait = 1; w.state.coins = 7;
  assert.deepEqual(entries(game, w.state)[0].lines, ['Take 7 coins to Pip.']);
  // One notice each: starting and finishing in one go is one piece of news.
  assert.deepEqual(w.notices.list.map((n) => [n.id, n.head]), [['cat', 'New in your journal'], ['pie', 'Quest done']]);
});

test('a save from before the journal, or with quests the script no longer has, still opens', async () => {
  const { upgrade } = await import('../engine/state.js');
  const { game } = journal(), { journal: _, ...old } = newState(game.start());
  assert.deepEqual(entries(game, upgrade(old)), []);
  assert.deepEqual(entries(game, { ...newState({}), journal: { gone: 'open' } }), []);
});

test('a full journal runs over several pages and loses nothing', () => {
  const { game } = journal(), s = newState({});
  for (let i = 0; i < 12; i++) { game.quests['q' + i] = { title: 'Q' + i, notes: [{ text: () => 'word '.repeat(12).trim() }] }; s.journal['q' + i] = 'open'; }
  const pages = pagesOf(game, s);
  assert.ok(pages.length > 1);
  assert.equal(pages.flat().length, 12);
});

test('up goes round the pause pages, and only a game with quests or clues has pages for them', async () => {
  const { addScreens } = await import('../engine/screens.js');
  const tour = (g) => {
    const e = { ...fakeEngine(), dev: false }, game = addScreens(e, g, { read: () => null, write: () => true });
    const pause = game.pauseScene(new World(e, game, newState(game.start()))), seen = [];
    e.input = { tapped: (b) => b === 'up', pressed: () => false };
    for (let i = 0; i < 5; i++) { seen.push(pause.page); pause.update(e); }
    return seen.join();
  };
  assert.equal(tour(journal().game), 'items,map,journal,evidence,items');
  assert.equal(tour(compile(files).game), 'items,map,items,map,items');
});

// Every sprite the pause screen draws for one of the hero's things, by the page it is on.
async function belongings(tools, rest) {
  const { addScreens } = await import('../engine/screens.js');
  const { game } = compile(files), e = { ...fakeEngine(), dev: false };
  addScreens(e, game, { read: () => null, write: () => true });
  const state = newState(game.start());
  state.items = {};
  for (let i = 0; i < tools; i++) { game.items['t' + i] = { id: 't' + i, label: 'Tool ' + i, sprite: 't' + i, pal: 'gold', equip: true, kind: 'bomb' }; state.items['t' + i] = 1; }
  for (let i = 0; i < rest; i++) { game.items['r' + i] = { id: 'r' + i, label: 'Thing ' + i, sprite: 'r' + i, pal: 'gold', kind: 'treasure' }; state.items['r' + i] = 1; }
  state.equipped = tools ? 't0' : null;
  const pause = game.pauseScene(new World(e, game, state));
  const press = (b) => { e.input = { tapped: (x) => x === b, pressed: (x) => x === b }; pause.update(e); };
  const look = () => {
    const sprites = {}, words = [];
    e.frame = 0;
    pause.draw({ window() {}, rect() {}, center() {}, sprite(name, pal, x, y) { sprites[name] = [x, y]; }, text(s, x, y) { words.push([String(s), x, y]); } }, e);
    return { sprites, words };
  };
  return { pause, press, look, state };
}

test('with more tools than fit on the pause screen, the one picked is always in sight', async () => {
  const t = await belongings(40, 0), seen = new Set();
  for (const way of ['right', 'left']) for (let i = 0; i < 40; i++) {
    const { sprites } = t.look(), at = sprites[t.state.equipped];
    assert.ok(at, `${t.state.equipped} is picked but not shown`);
    assert.ok(at[1] >= 92 && at[1] < 134, 'it stays clear of the words below');
    seen.add(t.state.equipped); t.press(way);
  }
  assert.equal(seen.size, 40);
});

test('with more belongings than fit on the pause screen, the rest are on pages of their own', async () => {
  const few = await belongings(2, 18);
  few.press('up'); assert.equal(few.pause.page, 'map');
  const t = await belongings(2, 60), seen = new Set();
  const { sprites, words } = t.look();
  assert.equal(Object.keys(sprites).filter((s) => s[0] === 'r').length, 18);
  assert.ok(words.some(([s]) => /UP more/.test(s)), 'it says where the rest are');
  t.press('up'); assert.equal(t.pause.page, 'belongings');
  for (let i = 0; i < t.pause.sheets.length; i++) { const { words } = t.look(); for (const [s, x, y] of words) { if (/^Thing/.test(s)) seen.add(s); assert.ok(x + s.length * 8 <= 240 && y < 226, s); } t.press('right'); }
  assert.equal(seen.size, 60);
  t.press('up'); assert.equal(t.pause.page, 'map');
});

for (const [name, a, b, want] of [
  ['a quest that does not exist', '  quest cat\n', '  quest catt\n', /There is no quest called "catt"\. Did you mean "cat"/],
  ['a quest with nothing to do', '  note "Bake it."\n', '', /Say what there is to do/],
  ['a title too long for the journal', '"Pie"', '"The longest pie in the land"', /21 letters or fewer/],
  ['a note too long for the journal', 'Bake it.', 'Bake it. '.repeat(30), /too long for the journal/],
]) test(`explains ${name}`, () => assert.throws(() => journal((s) => { assert.ok(s.includes(a)); return s.replace(a, b); }), want));
test('warns about a quest nothing starts', () => {
  assert.match(journal((s) => s + 'quest nap "Nap"\n  note "Sleep."\n').warnings.join(), /Nothing starts the quest "nap"/);
});

// ---- codes, terminals, evidence and countdowns ----
const { Engine } = await import('../engine/engine.js');
const { addScreens: screensFor } = await import('../engine/screens.js');
const { evidencePages } = await import('../engine/evidence.js');
const { upgrade } = await import('../engine/state.js');
const PUZZLES = `
clue note1 "A note"
  note "one\\n  two   three"
  note "The end." when solved
clue note2 "Another"
  note "Hm."
terminal log "LOG"
  "a  1"
  ""
  "b  2" id=odd
  "c  {coins}"
  "hidden" when solved
scene late
  set late = late + 1
scene inner
  code "Word?"
    answer "GREY" "gr ay"
      set solved
    wrong
      set wrongs = wrongs + 1
    leave
      set left
scene pin
  set pin = 42
  code "PIN?" digits=4
    answer "{pin}"
      set solved
scene wordy
  run inner
  set after
scene look
  terminal log
    pick odd
      set solved
    wrong
      set wrongs = wrongs + 1
    leave
      set left
scene readit
  terminal log
  set after
scene hurry
  countdown 2 "Trace" then late
`;
// The real engine and controls, with nothing to draw on. It stands in an empty room and `play` runs one scene of the script.
function puzzle(change = (s) => s) {
  const { game, warnings } = compile({ ...workshop, 'main.quest': workshop['main.quest'] + change(PUZZLES) });
  globalThis.document ??= { hidden: false };
  const e = new Engine({ getContext: () => ({}) }, { sprites: {}, palettes: {}, songs: {}, sfx: {} }), keys = {};
  e.audio.play = () => {}; e.audio.effect = () => {};
  e.input.attach({ addEventListener: (type, f) => { keys[type] = f; } });
  screensFor(e, game, { read: () => null, write: () => true }); game.install();
  const w = game.play({ ...newState(game.start()), at: { ...game.spots.campsite, x: 9, y: 5 } });
  const settle = () => new Promise((done) => { setImmediate(done); });
  const t = {
    e, w, game, warnings, get vars() { return w.state.vars; },
    async steps(n = 1) { for (let i = 0; i < n; i++) { e.step(); await settle(); } },
    async play(name) { w.queue = [() => game.scenes[name](w)]; await t.steps(2); },
    async key(...list) { for (const key of list) { const ev = { key, code: { ' ': 'Space', Enter: 'Enter', Escape: 'Escape' }[key] || (/^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key), target: {}, preventDefault() {} }; keys.keydown(ev); keys.keyup(ev); await t.steps(); } },
    async pad(...list) { for (const b of list) { e.input.press(b, 'pad2'); e.input.release(b, 'pad2'); await t.steps(); } },
  };
  return t;
}

test('a code can be typed on a keyboard, whatever the capitals and spaces', async () => {
  const t = puzzle();
  assert.deepEqual(t.warnings.filter((w) => !/"note[12]"/.test(w)), []);
  await t.play('inner');
  // Letters that are buttons elsewhere, such as Z, X, W and A, are only letters here.
  await t.key('z', 'x', 'w', 'a'); assert.equal(t.e.top.text, 'ZXWA');
  await t.key('Backspace', 'Backspace', 'Backspace', 'Backspace', 'g', 'R', ' ', 'e', 'y', '#'); assert.equal(t.e.top.text, 'GR EY');
  await t.key('Enter'); await t.steps(2);
  assert.deepEqual([t.vars.solved, t.w.busy, t.e.top === t.w], [1, false, true]);
  // The keyboard is a pad again afterwards.
  await t.key('Enter'); assert.equal(t.e.top.page, 'items');
});

test('a code can be entered with a gamepad, and with a click', async () => {
  const t = puzzle();
  await t.play('pin');
  await t.pad('down', 'a', 'up', 'right', 'a'); assert.equal(t.e.top.text, '42');
  await t.pad('b'); assert.equal(t.e.top.text, '4');
  const two = t.e.top.keys.flat().find((k) => k.ch === '2'), done = t.e.top.keys.flat().find((k) => k.label === 'DONE');
  for (const k of [two, done]) { t.e.input.touch(k.x + 3, k.y + 5); await t.steps(); }
  await t.steps();
  assert.equal(t.vars.solved, 1); // 42 is 0042
});

test('on a digits-only code, X erases and then leaves, and the hint names keys that work', async () => {
  const t = puzzle(), hint = () => { let said; t.e.top.paint({ window() {}, rect() {}, text() {}, center(s) { said = s; } }, t.e); return said; };
  await t.play('pin'); await t.key('4'); assert.equal(hint(), 'ESC leave   ENTER done');
  await t.key('x'); assert.deepEqual([t.e.top.prompt, t.e.top.text], [true, '']);
  assert.equal(hint(), 'ESC leave');
  await t.key('x'); await t.steps(2); assert.deepEqual([t.e.top === t.w, t.vars.solved], [true, undefined]);
  await t.play('pin'); await t.key('4', 'Escape'); await t.steps(2); assert.equal(t.e.top, t.w);
  await t.play('inner'); await t.key('x'); assert.equal(t.e.top.text, 'X'); // still a letter where letters count
  await t.pad('b'); assert.equal(hint(), 'B leave');
  await t.pad('b'); await t.steps(2); assert.equal(t.e.top, t.w);
});

test('wrong and leave each have their say, and arrows then Enter press the marked key', async () => {
  const t = puzzle();
  await t.play('inner'); await t.key('n', 'o', 'Enter'); await t.steps(2); assert.equal(t.vars.wrongs, 1);
  await t.play('inner'); await t.key('Enter'); assert.ok(t.e.top.prompt); // nothing typed yet
  await t.key('ArrowRight', 'Enter'); assert.equal(t.e.top.text, 'B');
  await t.key('Escape'); await t.steps(2);
  assert.deepEqual([t.vars.left, t.vars.wrongs, t.e.top === t.w], [1, 1, true]);
});

test('a terminal stays open after a wrong line, and closes on the right one', async () => {
  const t = puzzle();
  await t.play('look');
  const screen = t.e.top;
  assert.deepEqual(screen.rows.map((r) => r.text), ['a  1', '', 'b  2', 'c  0']);
  await t.pad('a'); await t.steps(2); assert.deepEqual([t.vars.wrongs, t.e.top === screen], [1, true]);
  await t.pad('down', 'a'); await t.steps(2);
  assert.deepEqual([t.vars.solved, t.vars.wrongs, t.e.top === t.w], [1, 1, true]);
  await t.play('look'); assert.equal(t.e.top.rows.length, 5);
  await t.pad('b'); await t.steps(2); assert.equal(t.vars.left, 1);
});

test('a long terminal scrolls to its end and no further', async () => {
  const t = puzzle((s) => s.replace('  "a  1"\n', '  "a  1"\n'.repeat(40)));
  await t.play('readit');
  for (let i = 0; i < 60; i++) await t.pad('down');
  const s = t.e.top; assert.equal(s.first, s.rows.length - 17);
  await t.pad('up'); assert.equal(s.first, s.rows.length - 18);
  await t.pad('a'); assert.equal(t.e.top, s);
  await t.pad('a'); await t.steps(2); assert.deepEqual([t.vars.after, t.e.top === t.w], [1, true]);
});

test('evidence keeps the words as laid out, newest first, and opens from a code', async () => {
  const t = puzzle(), { state } = t.w;
  t.w.clue('note1'); t.w.clue('note2', true); t.w.clue('note1');
  assert.deepEqual(t.w.notices.list.map((n) => n.head), ['New evidence']);
  const lines = () => evidencePages(t.game, state).flat().map((c) => [c.title, ...c.lines]);
  assert.deepEqual(lines(), [['Another', 'Hm.'], ['A note', 'one', '  two   three']]);
  state.vars.solved = 1; assert.equal(lines()[1].at(-1), 'The end.');
  await t.play('inner'); await t.key('ArrowUp', 'ArrowRight', 'Enter');
  const s = t.e.top; assert.ok(s.book);
  await t.key('q'); assert.equal(s.text, '');
  await t.key('Enter'); assert.equal(s.book, null); await t.steps();
  await t.key('q'); assert.equal(s.text, 'Q');
});

test('an old save opens with no evidence, and a clue the script lost is skipped', () => {
  const { clues: _, ...old } = newState({});
  assert.deepEqual(upgrade(old).clues, {});
  assert.deepEqual(evidencePages(puzzle().game, { ...newState({}), clues: { gone: true } }), [[]]);
});

test('a countdown runs its scene once at zero, and holds on the pause screen', async () => {
  const t = puzzle();
  await t.play('hurry'); await t.steps(60);
  await t.pad('start');
  const { left } = t.w.state.countdown;
  await t.steps(50); assert.equal(t.w.state.countdown.left, left);
  await t.pad('start'); await t.steps(200);
  assert.deepEqual([t.vars.late, t.w.state.countdown], [1, undefined]);
});

test('a countdown that ends during a code or terminal closes it and skips the rest of the script', async () => {
  for (const name of ['wordy', 'readit', 'look']) {
    const t = puzzle();
    await t.play('hurry'); await t.play(name); assert.ok(t.e.top.prompt);
    await t.steps(60); assert.ok(t.e.top.prompt, name);
    await t.steps(120);
    assert.deepEqual([t.vars, t.e.top === t.w, t.w.busy, t.w.cut], [{ late: 1 }, true, false, false], name);
  }
});

test('a countdown survives a save, and starts again after a fall', async () => {
  const t = puzzle();
  await t.play('hurry'); await t.steps(50);
  const saved = upgrade(JSON.parse(JSON.stringify(t.w.state)));
  t.w.revive(); assert.equal(t.w.state.countdown.left, 120);
  t.game.play(saved); await t.steps(120);
  assert.equal(saved.vars.late, 1);
});

for (const [name, a, b, want] of [
  ['a code with no answer', '    answer "{pin}"\n      set solved\n', '    wrong\n      set solved\n', /Say what the code is/],
  ['an answer that can\'t be typed', '"GREY"', '"GREY!"', /can't be typed. Answers can use/],
  ['letters in a PIN', '"{pin}"', '"12a4"', /only allows digits/],
  ['an answer too long to type', '"{pin}"', '"12345"', /longer than the 4/],
  ['a line that does not exist', 'pick odd', 'pick od', /No line of the terminal "log" has id=od\. Did you mean "odd"/],
  ['a stray line under a code', '    leave\n      set left\nscene pin', '    leav\n      set left\nscene pin', /Only answer, wrong and leave.*Did you mean "leave"/],
  ['a countdown to nowhere', 'then late', 'then lat', /There is no scene called "lat"\. Did you mean "late"/],
  ['a clue that does not exist', '  run inner', '  clue note3', /There is no clue called "note3"/],
  ['a clue with nothing in it', '  note "Hm."\n', '', /Say what the clue tells/],
]) test(`explains ${name}`, () => assert.throws(() => puzzle((s) => { assert.ok(s.includes(a), a); return s.replace(a, b); }), want));
test('warns about a clue nobody can find', () => assert.match(puzzle().warnings.join(), /Nothing finds the clue "note1"/));
test('clue, code and countdown are still free as names of your own', () => {
  const { game } = compile({ ...files, 'main.quest': files['main.quest'] + '\nscene trial\n  set clue = 1\n  set countdown = 2\n  if clue and countdown == 2\n    set code\n' });
  assert.ok(game.scenes.trial);
});

// ---- phases of a boss ----
for (const [name, line, want, enemy = 'behavior=walk'] of [
  ['a phase with no health', 'phase speed=1', /Say at how much health it starts/],
  ['a phase above the enemy\'s health', 'phase 10 speed=1', /has 10 health, so its first phase has to start below that/],
  ['phases out of order', 'phase 4 speed=1\n  phase 6 speed=2', /has to start below 4/],
  ['a phase at half a point', 'phase 4.5 speed=1', /whole number of health/],
  ['a phase with a condition', 'phase 4 speed=1 when coins > 3', /starts by health alone/],
  ['an option a phase can\'t change', 'phase 4 health=9', /"health" isn't an option here/],
  ['a phase in an enemy nothing can hurt', 'phase 4 speed=1', /its phases would never start/, 'behavior=trap'],
  ['a phase in an enemy that splits', 'phase 4 speed=1', /An enemy that splits can't have phases/, 'splits=slime:2'],
  ['a behavior a phase can\'t change to', 'phase 4 behavior=snake', /can't change to behavior "snake"/],
  ['pictures of another size', 'phase 4 sprites=drake1', /have to stay the same size/],
  ['a guard with no helpers', 'phase 4 guarded', /so it needs summons=/],
  ['a guard of helpers nothing can beat', 'phase 4 guarded summons=curse', /These helpers can't be beaten/],
  ['a crowd of helpers', 'phase 4 summons=slime:20', /1 to 8 helpers/],
  ['a phase nothing can hurt it in', 'phase 6 weak=arrow\n  phase 4 immune=arrow', /Nothing can hurt it from here on/],
  ['exposed= with one number', 'phase 4 exposed=90', /exposed=90:150/],
  ['exposed= on something with times of its own', 'phase 4 behavior=spin exposed=90:90', /already has times/],
  ['a mistake in the story of a phase', 'phase 4 speed=1\n    narate "Oh"', /Did you mean "narrate"/],
]) test(`explains ${name}`, () => assert.throws(() => compile({ ...workshop, 'main.quest': `${workshop['main.quest']}\nenemy ogre sprites=slime1 palette=slimeGreen health=10 ${enemy}\n  ${line}\n` }), want));

// ---- lists of mistakes, and engine versions ----
const problemsIn = (scripts) => { try { compile(scripts); } catch (e) { assert.ok(e.plain, e.stack); return e; } return assert.fail('this should have had mistakes'); };
const also = (more, scripts = files) => ({ ...scripts, 'main.quest': `${scripts['main.quest']}\n${more}\n` });
const needing = (v, more = '') => also(more, swap('main.quest', 'game "Lantern Hollow"\n', `game "Lantern Hollow"\n  engine ${v}\n`));

test('every mistake is listed at once, in order, and the first is where to go', () => {
  let bad = swap('village.quest', 'set met_elder', 'sett met_elder');
  bad = { ...bad, 'things.quest': bad['things.quest'].replace('palette=slimeRed', 'palette=slimeRd'), 'wilds.quest': bad['wilds.quest'].replace('T..T........T..T', 'T..T........T..') };
  const e = problemsIn(bad);
  assert.equal(e.problems.length, 3);
  assert.match(e.message, /^3 problems:\nthings\.quest, line \d+: .*slimeRd.*\nvillage\.quest, line \d+: .*sett.*\nwilds\.quest, line \d+: .*15 wide/);
  assert.equal(e.at.file, 'things.quest');
});
test('one mistake reads as it always did', () => {
  const e = problemsIn(also('scene trial\n  narate "Hi"'));
  assert.match(e.message, /^main\.quest, line \d+: Unknown command "narate"\. Did you mean "narrate"\?$/);
  assert.equal(e.problems.length, 1);
});
test('mistakes inside branches, answers and characters are all found', () => {
  const e = problemsIn(also('scene trial\n  if has nothing1\n    give nothing2\n  else\n    give nothing3\n  ask "Well?"\n    option "A"\n      give nothing4\n    option "B" oops\n      give nothing5\n  repeat has nothing6\n    give nothing7\n  "no end'));
  for (let i = 1; i <= 7; i++) assert.match(e.message, new RegExp(`"nothing${i}"`));
  assert.match(e.message, /After the answer/);
  assert.match(e.message, /missing its closing quote/);
  assert.equal(e.problems.length, 9);
});
test('a mistake doesn\'t drag others along', () => {
  for (const [name, a, b] of [
    ['village.quest', '  art\n', '  artt\n'],                       // the room isn't said to lack art
    ['things.quest', 'item smallkey ', 'itm smallkey '],            // nor the key to be missing where it's used
    ['village.quest', '"Look all you like."', '"Look all you like.'],
    ['main.quest', '  start home', '  stat home'],
    ['hollow.quest', 'row -     entry', 'row -     entri'],         // nor "entry" to be off the map
  ]) assert.equal(problemsIn(swap(name, a, b)).problems.length, 1, b);
});
test('the same mistake in many places is told once', () => {
  const e = problemsIn(also('scene trial\n' + '  give nothing\n'.repeat(9)));
  assert.equal(e.problems.length, 1);
  assert.match(e.message, /no item called "nothing"\. \(Also line \d+, line \d+, line \d+, line \d+, and 4 more places\.\)$/);
});
test('forgetting the art is one problem, not hundreds', () => {
  const { 'art.quest': _, ...rest } = files;
  assert.match(problemsIn(rest).message, /^The engine needs a sprite called "chest"\. Is art\.quest included\?$/);
});
test('every missing file is named', async () => {
  await assert.rejects(gather('a', async (n) => { if (n === 'a') return 'include "b"\ninclude "c"'; throw new Error(); }), /^Error: 2 problems:\na, line 1: .*"b"\.\na, line 2: .*"c"\.$/);
});

test('versions compare by number, and match package.json', async () => {
  assert.ok(newer('0.10', '0.9.5') && newer('1', '0.99') && newer('0.2.1', '0.2'));
  assert.ok(!newer('0.2', '0.2.0') && !newer('0.2.0', '0.10'));
  assert.equal(JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version, VERSION);
});
test('a game for a newer engine says so, whatever else it has that this one can\'t read', async () => {
  const want = new RegExp(`^This game needs engine 99\\.1 or newer, and this is engine ${VERSION.replaceAll('.', '\\.')}\\. Update the engine to play it\\.$`);
  assert.match(problemsIn(needing('99.1', 'hologram ghost\n  shimmer "')).message, want);
  await assert.rejects(gather('main.quest', async (n) => { if (n === 'main.quest') return 'include "gone"\ngame "X"\n  engine 99.1 // new'; throw new Error(); }), { message: /needs engine 99\.1/ });
});
test('a game that needs this engine or an older one plays', () => {
  for (const v of [VERSION, '0.1', '0.2 // fine']) assert.equal(compile(needing(v)).game.title, 'Lantern Hollow');
  assert.match(problemsIn(needing('soon')).message, /Write the engine version this game needs/);
});
test('only an engine line in the game block counts', () => {
  assert.equal(wanted({ a: '// game\nroom x\n  engine 9\n', b: 'game "X"\n  // engine 8\n  subtitle "engine 7"\n\n  engine 3\n' }), '3');
  assert.equal(wanted(files), null);
});
test('a game with no engine line gets a hint about newer engines only for words that aren\'t here', () => {
  const hint = /\nIf this game was made for a newer engine, update this one, which is engine /;
  assert.match(problemsIn(also('hologram ghost')).message, hint);
  assert.match(problemsIn(also('scene trial\n  levitate hero')).message, hint);
  assert.doesNotMatch(problemsIn(also('scene trial\n  narate "Hi"')).message, hint);
  assert.doesNotMatch(problemsIn(needing(VERSION, 'hologram ghost')).message, hint);
});

test('an exported game sums up the progress, holds the whole save, and names only what the player has met', async () => {
  const { progressFile } = await import('../engine/export.js');
  const { game } = journal(), state = { ...newState(game.start()), items: { sword: 1 }, seen: { [`@${game.maps[game.start().map].rooms[0][0]}`]: true }, frames: 7300 };
  state.journal.cat = 'open';
  const out = JSON.parse(progressFile(game, state, { from: 'playing' }));
  assert.deepEqual(out.state, state);
  assert.equal(out.engine, VERSION);
  assert.equal(out.summary.minutes, 2);
  assert.deepEqual(out.summary.journal, [`${game.quests.cat.title}: open`]);
  assert.deepEqual(out.summary.items, [game.items.sword.label]);
  const here = game.maps[state.at.map];
  assert.deepEqual(Object.keys(out.summary.roomsSeen), [here.label]);
  assert.match(out.summary.roomsSeen[here.label], /^1 of \d+$/);
  // A save can name things a changed script no longer has.
  assert.doesNotThrow(() => progressFile(game, { ...state, at: { ...state.at, map: 'gone' }, items: { gone: 1 }, clues: { gone: true } }, { from: 'last save' }));
});
