// The very step on which two things meet: time running out, a fall, a way out, a prize, a save and a closed page.
// Rather than aim for that step, each test tries every step around it, so none can be missed.
//
// Who comes first when two things fall on one step, as the guide says under Events and Countdowns:
//   - Scripts already in line run before time goes on. So a hero who got there a step before zero has made it.
//   - Time runs out before the hero moves or a key counts. On the last step itself, it's too late.
//   - A hero who has fallen has fallen, and gets the whole time again. Zero doesn't count on top of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameFiles } from '../scripts/files.mjs';
import { play } from './play/harness.mjs';
import { pilot } from './play/pilot.mjs';
import { Engine } from '../engine/engine.js';
import { Input } from '../engine/input.js';

const files = await gameFiles('workshop'), FLOOR = '    ................\n'.repeat(12);
const autosaves = { ...files, 'main.quest': files['main.quest'].replace(/^game .*$/m, '$&\n  autosave') };
const copy = (v) => JSON.parse(JSON.stringify(v));
const walk = async (t, dir, n = 12) => { t.hold(dir); await t.step(n); t.let(dir); };
// Saves on the pause screen, closes the page, and carries on.
async function reopen(t) {
  await t.tap('start', 3); await t.tap('a', 2); assert.equal(t.top.note, 'Saved'); await t.tap('start', 3);
  await carryOn(t);
}
async function carryOn(t) { t.letAll(); await t.reload(); await t.step(5); await t.tap('a'); await t.until(() => t.w); await t.step(2); }

// ---- time running out ----
const MADE_IT = '    countdown stop\n    set safe = safe + 1\n    give coin 7 quietly\n    clue proof quietly';
const timed = (cell, { nook = '', top = '' } = {}) => `
${top}
clue proof "Proof"
  note "It was there."
clue before "Before"
  note "It was there all along."
terminal desk "Desk"
  "One" id=one
  "Two" id=two
scene caught
  set caught = caught + 1
  take coin 5
  warp jail 5 5 down
map cells "Cells" music=wilds
  row cell nook
map jails "Jail" music=wilds
  row jail
room cell
  art
${FLOOR}${cell}
room nook
  art
${FLOOR}${nook}
room jail
  art
${FLOOR}`;
// Plays the same moves with every amount of time left from 1 step up, until the hero makes it well before time is up.
async function everyMoment({ extra, start, act, most = 150, by = files }) {
  const seen = { safe: 0, caught: 0, turned: 0 };
  let was = null;
  for (let left = 1; left <= most; left++) {
    const t = await play({ files: by, extra, seed: 4, record: false, start: { room: 'cell', dir: 'up', coins: 20, clues: { before: true }, ...start, countdown: { left, full: 600, label: 'Trace', then: 'caught' } } });
    await act(t); t.letAll(); await t.talk();
    const { state } = t.w, { safe = 0, caught = 0 } = state.vars, when = `with ${left} steps left`;
    assert.equal(safe + caught, 1, `one outcome ${when}, not ${JSON.stringify(state.vars)}`);
    assert.deepEqual([state.countdown, state.coins, state.clues], [undefined, safe ? 27 : 15, safe ? { before: true, proof: true } : { before: true }], when);
    if (caught) assert.equal(t.w.room.id, 'jail', when);
    // Nobody is left standing, and a save holds the same.
    const x = t.w.player.x; await walk(t, x > 120 ? 'left' : 'right', 10); assert.notEqual(t.w.player.x, x, `can walk ${when}`);
    const had = copy([state.vars, state.coins, state.clues]), { id } = t.w.room;
    await reopen(t); await t.step(30); await t.talk();
    assert.deepEqual([copy([t.w.state.vars, t.w.state.coins, t.w.state.clues]), t.w.room.id, t.w.state.countdown], [had, id, undefined], `opened again, ${when}`);
    seen[safe ? 'safe' : 'caught']++;
    const now = safe ? 'safe' : 'caught'; if (was && was !== now) seen.turned++; was = now;
    if (seen.safe > 4) break;
  }
  // More time never makes it worse: caught up to some step, and safe from the next one on.
  assert.ok(seen.caught > 1 && seen.safe > 1 && seen.turned === 1, JSON.stringify(seen));
}
const doing = (dir, n) => async (t) => { t.hold(dir); for (let i = 0; i < n && !t.w.state.vars.caught; i++) await t.step(); };
const reached = `  on enter once\n${MADE_IT}`;
test('countdown: over the edge of a room', () => everyMoment({ extra: timed('', { nook: reached }), start: { x: 14, y: 5, dir: 'right' }, act: doing('right', 80) }));
test('countdown: down the stairs', () => everyMoment({ extra: timed('  stairs 8 5 -> nook 5 5 down', { nook: reached }), start: { x: 8, y: 7 }, act: doing('up', 90) }));
test('countdown: onto the spot where a scene starts', () => everyMoment({ extra: timed(`  on step 8 5 1 1 once\n${MADE_IT}\n    narrate "Made it."\n    warp nook 5 5 down`), start: { x: 8, y: 7 }, act: doing('up', 40) }));
test('countdown: with an autosave on the way through', () => everyMoment({ by: autosaves, extra: timed('', { nook: reached }), start: { x: 14, y: 5, dir: 'right', frames: 1 }, act: doing('right', 80) }));
const indented = MADE_IT.replace(/^/gm, '    ');
test('countdown: typing the last key of a code', () => everyMoment({
  extra: timed(`  sign 8 4 ""\n    code "Quick!" digits=1\n      answer "1"\n${indented}`), start: { x: 8, y: 5 },
  act: async (t) => { await t.tap('a', 8); if (t.top.typing) await t.tap('a', 8); if (t.top.typing) await t.tap('start', 2); if (t.w.state.countdown) await t.until(() => !t.w.state.countdown, 900); },
}));
test('countdown: picking the right line on a terminal', () => everyMoment({
  extra: timed(`  sign 8 4 ""\n    terminal desk\n      pick two\n${indented}`), start: { x: 8, y: 5 },
  act: async (t) => { await t.tap('a', 8); if (t.top.prompt) await t.tap('down', 8); if (t.top.prompt) await t.tap('a', 2); if (t.w.state.countdown) await t.until(() => !t.w.state.countdown, 900); },
}));
test('countdown: holds while someone talks and on the pause screen, however little is left', async () => {
  const extra = timed(`  sign 8 4 "Take your time. Nobody is counting."`);
  for (const left of [1, 2, 3]) {
    const t = await play({ files, extra, seed: 4, record: false, start: { room: 'cell', x: 8, y: 5, dir: 'up', coins: 20, countdown: { left: left + 1, full: 600, label: 'Trace', then: 'caught' } } });
    t.hold(left % 2 ? 'a' : 'start'); await t.step(); t.letAll();
    assert.notEqual(t.top, t.w); const now = t.w.state.countdown.left;
    await t.step(400); assert.equal(t.w.state.countdown.left, now);
    await t.tap(left % 2 ? 'a' : 'start', 2); await t.talk(); await t.until(() => t.w.room.id === 'jail', 200); await t.talk();
    assert.deepEqual([t.w.state.vars.caught, t.w.state.coins, t.w.state.countdown], [1, 15, undefined]);
  }
});
test('countdown: a fall on any step around zero is either a fall or being caught, never both', async () => {
  const seen = { fell: 0, caught: 0 };
  for (let left = 1; left <= 60; left++) {
    const extra = timed('  enemy brute 8 4', { top: 'enemy brute sprites=slime1 palette=slimeGreen health=9 touch=9 behavior=walk speed=0' });
    const t = await play({ files, extra, seed: 4, record: false, start: { room: 'cell', x: 8, y: 7, coins: 20, hp: 1, countdown: { left, full: 200, label: 'Trace', then: 'caught' } } });
    t.hold('up'); await t.until(() => t.w.state.hp <= 0 || t.w.state.vars.caught, 200); t.letAll();
    const when = `with ${left} steps left`;
    if (t.w.state.hp > 0) { await t.talk(); seen.caught++; assert.deepEqual([t.w.state.vars.caught, t.w.room.id, t.w.state.coins], [1, 'jail', 15], when); continue; }
    seen.fell++;
    await t.menu(); await t.tap('a'); await t.until(() => t.free);
    assert.deepEqual([t.w.state.vars.caught, t.w.state.coins, t.w.state.countdown.left > 190], [undefined, 20, true], when);
    // The new time runs out like any other.
    await t.until(() => t.w.room.id === 'jail', 400); await t.talk();
    assert.deepEqual([t.w.state.vars.caught, t.w.state.coins, t.w.state.countdown], [1, 15, undefined], when);
  }
  assert.ok(seen.fell > 1 && seen.caught > 1, JSON.stringify(seen));
});
test('countdown: a save with one step left, or none, runs out once', async () => {
  for (const left of [2, 1, 0]) {
    const t = await play({ files, extra: timed(''), seed: 4, record: false, start: { room: 'cell', x: 8, y: 7, coins: 20 } });
    t.slot.write({ ...copy(t.w.state), countdown: { left, full: 600, label: 'Trace', then: 'caught' } });
    await carryOn(t); await t.talk(); await t.step(60);
    assert.deepEqual([t.w.state.vars.caught, t.w.state.coins, t.w.state.countdown, t.w.room.id], [1, 15, undefined, 'jail'], `${left} left`);
  }
});

// ---- a prize the way on depends on ----
// The lord has to fall for the way on. Whatever cuts it short, the hero must end up with each prize once and get through the gate.
const LORD = 'enemy lord sprites=slime1 palette=slimeGreen health=1 touch=1 behavior=walk speed=0';
const prizes = {
  'something the enemy carried': ['  enemy lord 8 4 carries=vessel id=boss\n  enemy lord 12 9'],
  'a chest that appears': ['  enemy lord 8 4\n  chest 8 2 vessel id=prize appears=clear'],
  'a scene with a flag and a prize': ['  enemy lord 8 4\n  on clear\n    narrate "It is done."\n    set won = won + 1\n    signal prize\n  on prize\n    narrate "Here."\n    give vessel'],
};
const gated = (here) => `
${LORD}
map cells "Cells" music=wilds
  row cell nook
map ends "The end" music=wilds
  row end
room cell
  art
${FLOOR}${here}
  stairs 2 9 -> nook 5 5 down
room nook
  art
${FLOOR}  warp 8 9 -> end 5 5 down when max_health >= 8
room end
  art
${FLOOR}  on enter
    set through = through + 1`;
const hearts = (t) => t.w.state.maxHp / 2;
// What a player would do from anywhere: go back, win if there is still something to beat, and take what is there.
async function winAndTake(t) {
  const me = pilot(t);
  await t.talk();
  for (let i = 0; i < 6 && hearts(t) < 4; i++) {
    await me.to('nook', 5, 6); await me.to('cell', 5, 9); await t.talk();
    if (t.w.foes().length) { await me.clear(); await t.talk(); }
    const prize = t.w.actors.find((a) => (a.type === 'chest' && !a.looted) || a.type === 'treasure');
    if (prize?.type === 'chest') await me.use('cell', prize.x / 16, prize.y / 16);
    else if (prize) await me.to('cell', Math.floor((prize.x + 8) / 16), Math.floor((prize.y + 8) / 16));
    await t.talk();
  }
}
async function wonOnce(t, scene, when) {
  await winAndTake(t);
  assert.equal(hearts(t), 4, `the prize ${when}`);
  if (scene) assert.equal(t.w.state.vars.won, 1, `the scene ${when}`);
  // Twice more, in case any of it comes again.
  const me = pilot(t);
  for (let i = 0; i < 2; i++) { await me.to('nook', 5, 6); await me.to('cell', 5, 9); await t.talk(); }
  await reopen(t); await t.talk();
  await me.to('nook', 8, 8); t.hold('down'); await t.until(() => t.w.room.id === 'end', 200, `the way on ${when}`); await t.talk();
  assert.deepEqual([hearts(t), t.w.state.vars.won || 0], [4, scene ? 1 : 0], `once and no more, ${when}`);
}
for (const [what, [here]] of Object.entries(prizes)) {
  const scene = /set won/.test(here), extra = gated(here);
  const begin = (more) => play({ files: autosaves, extra, seed: 6, record: false, start: { room: 'nook', x: 5, y: 5, frames: 1, items: { sword: 1, bombs: 9 }, equipped: 'bombs', hp: 6, ...more } });
  test(`prize: ${what} is there once, whenever the page is closed`, async () => {
    for (let n = 0, over = false; !over; n += 23) {
      assert.ok(n < 6000, 'the fight never ends');
      const t = await begin(), step = t.step;
      let left = n;
      t.step = async (k = 1) => { while (k-- > 0) { if (left-- <= 0) throw new Error('closed'); await step(1); } };
      try { await winAndTake(t); over = true; } catch (e) { if (e.message !== 'closed') throw e; }
      t.step = step; t.letAll();
      if (!t.slot.read()) continue;
      await carryOn(t);
      await wonOnce(t, scene, `closed after ${n} steps`);
    }
  });
  test(`prize: ${what} is there once, if the hero falls or leaves as the last enemy does`, async () => {
    const seen = { together: 0, left: 0 };
    // A bomb beside the lord, with the hero in the blast, or on the way over the edge or down the stairs.
    for (const [from, dir] of [[{ x: 8, y: 5, dir: 'up' }, null], [{ x: 8, y: 5, dir: 'up' }, 'right']]) for (let wait = 0; wait < 60; wait += dir ? 4 : 30) {
      const t = await begin({ room: 'cell', ...from, hp: dir ? 6 : 1 });
      for (const a of t.w.actors) if (a.x === 12 * 16) t.w.kill(a);
      if (dir) await t.step(wait);
      await t.tap('b'); if (dir) t.hold(dir);
      await t.until(() => t.w.state.hp <= 0 || t.w.room.id === 'nook' || t.top !== t.w || (!dir && !t.w.foes().length), 300).catch(() => {});
      t.letAll();
      if (t.w.state.hp <= 0) {
        seen.together++;
        // The prize can be what saves them: a new heart fills the rest.
        for (let i = 0; i < 900 && !t.top.items && !t.free; i++) if (t.top !== t.w && i % 3 === 0) await t.tap('a'); else await t.step();
        if (!t.free) { await t.menu(); await t.tap('a'); await t.until(() => t.free); }
      } else seen.left++;
      await wonOnce(t, scene, `with ${dir ? `a head start of ${wait}` : 'the hero in the blast'}`);
    }
    assert.ok(seen.together > 0 && seen.left > 0, JSON.stringify(seen));
  });
}

// ---- a last decision ----
const FINALE = `
clue proof "Proof"
  note "It was there."
quest choice "The choice"
  note "Decide."
map cells "Cells" music=wilds
  row cell
map tops "The top" music=wilds
  row top
room cell
  art
${FLOOR}  sign 8 4 ""
    if decided
      narrate "It is decided."
      stop
    save
    quest choice
    ask "Which way?"
      option "Mercy"
        set mercy = mercy + 1
        run decide
      option "Justice"
        set justice = justice + 1
        run decide
room top
  art
${FLOOR}  on enter
    set arrivals = arrivals + 1
  sign 8 4 ""
    if mercy
      finish "Mercy."
    else
      finish "Justice."
scene decide
  set decided
  clue proof quietly
  give vessel
  quest choice done
  save
  narrate "So be it."
  warp top 8 5 up`;
for (const [branch, picks] of [['mercy', 0], ['justice', 1]]) test(`decision: ${branch}, with the page closed at any step, is still open or wholly made`, async () => {
  const seen = { open: 0, made: 0 };
  const decide = async (t) => {
    await t.talk(); await t.tap('a'); let asked = false;
    for (let i = 0; i < 3000; i++) {
      if (i > 1 && t.free) return;
      if (t.top.items && !asked) { asked = true; for (let k = 0; k < picks; k++) await t.tap('down', 2); await t.tap('a'); } else if (t.top !== t.w && i % 3 === 0) await t.tap('a'); else await t.step();
    }
    throw new Error('The scene never ended.');
  };
  for (const fails of [false, true]) for (let n = 0, over = false; !over; n += 3) {
    const t = await play({ files: autosaves, extra: FINALE, seed: 2, record: false, start: { room: 'cell', x: 8, y: 5, dir: 'up', frames: 1 } }), { step } = t, { store } = t.slot, write = store.write;
    t.slot.write(copy(t.w.state));
    let left = n;
    t.step = async (k = 1) => { while (k-- > 0) { if (left-- <= 0) throw new Error('closed'); await step(1); } };
    if (fails) store.write = () => false;
    try { await decide(t); await t.step(40); over = true; } catch (e) { if (e.message !== 'closed') throw e; }
    t.step = step; store.write = write;
    const when = `closed after ${n} steps${fails ? ', with no room to save' : ''}`, saved = t.slot.read();
    // Either nothing of it is in the save, or everything.
    const parts = [saved.vars.decided, saved.vars[branch], saved.clues.proof, saved.maxHp > 6, saved.journal.choice === 'done', saved.at.room === 'top'].map(Boolean);
    assert.ok(new Set(parts).size === 1, `${when}: ${parts}`);
    if (fails) assert.equal(parts[0], false, when);
    seen[parts[0] ? 'made' : 'open']++;
    await carryOn(t); await t.talk();
    if (!t.w.state.vars.decided) await decide(t);
    assert.deepEqual([t.w.room.id, t.w.state.vars[branch], t.w.state.vars[branch === 'mercy' ? 'justice' : 'mercy'], hearts(t), t.w.state.clues, t.w.state.journal], ['top', 1, undefined, 4, { proof: true }, { choice: 'done' }], when);
    await t.step(3); await t.talk(); await t.tap('a'); await t.until(() => t.ended, 600);
  }
  assert.ok(seen.open > 1 && seen.made > 0, JSON.stringify(seen));
});
test('decision: one that saves and ends the game shows its ending, whenever the page is closed', async () => {
  const extra = `map cells "Cells" music=wilds
  row cell
room cell
  art
${FLOOR}  on step 8 5 1 1 once
    set decided
    give vessel
    save
    finish "The last words."`;
  const go = async (t) => { t.hold('up'); await t.until(() => t.w.busy || t.ended, 200, 'the last scene'); t.let('up'); for (let i = 0; i < 900 && !t.top.t; i++) if (t.top !== t.w && i % 3 === 0) await t.tap('a'); else await t.step(); assert.ok(t.ended); };
  const made = [];
  for (let n = 0, over = false; !over; n++) {
    const t = await play({ files, extra, seed: 2, record: false, start: { room: 'cell', x: 8, y: 7, dir: 'up', frames: 1 } }), { step } = t;
    t.slot.write(copy(t.w.state));
    let left = n;
    t.step = async (k = 1) => { while (k-- > 0) { if (left-- <= 0) throw new Error('closed'); await step(1); } };
    try { await go(t); over = true; } catch (e) { if (e.message !== 'closed') throw e; }
    t.step = step;
    const shown = t.top.t !== undefined, { vars } = t.slot.read();
    made.push(!!vars.decided);
    assert.equal(!!vars.decided, shown, `closed after ${n} steps`);
    if (shown) continue;
    await carryOn(t); await go(t);
    assert.deepEqual([t.slot.read().vars.decided, t.slot.read().maxHp], [1, 8]);
  }
  assert.ok(made.includes(true) && made.includes(false));
});

// ---- a page out of sight ----
test('out of sight, the game stands still, and makes up for nothing afterwards', () => {
  const was = ['document', 'requestAnimationFrame'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  let next = null; const page = { hidden: false };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: page });
  Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: (f) => { next = f; return 1; } });
  try {
    const e = new Engine({ getContext: () => ({}) }, { sprites: {}, palettes: {}, songs: {}, sfx: {} }); e.draw = () => {};
    let steps = 0; e.step = () => { steps++; };
    let t = performance.now(); const pass = (ms) => { const n = steps; t += ms; next(t); return steps - n; };
    e.start(); pass(16);
    let n = 0; for (let i = 0; i < 60; i++) n += pass(1000 / 60); assert.ok(n >= 59 && n <= 61, `${n} steps in a second`);
    page.hidden = true; for (let i = 0; i < 5; i++) assert.equal(pass(1000), 0); // as Firefox does
    page.hidden = false; assert.ok(pass(16) <= 1);
    assert.equal(pass(60000), 0);      // as Chrome does, or a computer that was asleep
    assert.ok(pass(17) <= 1);
    assert.equal(pass(50), 3);         // a slow frame is still made up for
  } finally { for (const [k, d] of was) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
});

// ---- a gamepad that is unplugged ----
// A pretend one, in place of the browser's list. A real one hasn't been tried: see docs/TESTED.md.
test('gamepad (pretend): unplugged at any moment, it lets go, repeats nothing, and the keyboard carries on', async () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator'); let pad = null;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [null, pad] } });
  try {
    const make = (...down) => ({ connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i) })) }), A = 0, START = 9, LEFT = 14, DOWN = 13;
    const extra = timed(`  sign 8 4 ""\n    code "Quick!" digits=2\n      answer "11"\n${indented}`);
    // Some browsers empty the place in the list, and others leave the gamepad there, marked as gone.
    for (const unplug of [() => { pad = null; }, () => { pad = { ...pad, connected: false }; }]) {
      const t = await play({ files, extra, seed: 4, record: false, start: { room: 'cell', x: 8, y: 7, dir: 'up', items: { sword: 1 } } });
      t.e.input.pollGamepad = Input.prototype.pollGamepad;
      const quiet = async () => { unplug(); await t.step(); assert.ok(!Object.values(t.e.input.sources).some((s) => s.size), 'nothing held'); };
      const still = async () => { const { x, y } = t.w.player; await t.step(20); assert.deepEqual([t.w.player.x, t.w.player.y], [x, y]); };
      pad = make(LEFT); await t.step(10); assert.ok(t.w.player.x < 120); await quiet(); await still();                      // walking
      pad = make(LEFT); await t.step(5); t.hold('up'); await t.step(2); unplug(); const { y } = t.w.player; await t.step(5); assert.ok(t.w.player.y < y, 'the key still held goes on'); t.let('up'); await still();
      pad = make(A); await t.step(2); assert.ok(t.w.player.swing); await quiet(); await t.step(40); assert.equal(t.w.player.swing, 0);   // swinging
      pad = make(START); await t.step(2); assert.equal(t.top.page, 'items'); await quiet(); await t.step(60); assert.equal(t.top.page, 'items'); // a menu
      pad = make(); await t.step(5); assert.equal(t.top.page, 'items'); pad = make(START); await t.step(2); assert.equal(t.top, t.w); await quiet();
      await pilot(t).face('cell', 8, 5, 'up'); t.letAll(); await t.tap('a', 8); assert.ok(t.top.typing);
      pad = make(A); await t.step(40); assert.equal(t.top.text, '1'); await quiet(); await t.step(60); assert.equal(t.top.text, '1');  // a code
      pad = make(DOWN); await t.step(2); await quiet(); const { at } = t.top; await t.step(60); assert.equal(t.top.at, at);
      await t.tap('up', 2); await t.tap('a', 2); await t.tap('start', 2); await t.step(5); assert.equal(t.w.state.vars.safe, 1);
    }
  } finally { if (was) Object.defineProperty(globalThis, 'navigator', was); else delete globalThis.navigator; }
});
