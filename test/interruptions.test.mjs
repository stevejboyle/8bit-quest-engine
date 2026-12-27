// What happens when something gets in the way of a script: a warp, a fall, a countdown, a second thing at the same moment,
// or the page being closed. A prize that has been won must turn up, once, and the hero must always be able to move again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameFiles } from '../scripts/files.mjs';
import { play, playTest } from './play/harness.mjs';
import { pilot } from './play/pilot.mjs';
import { Engine } from '../engine/engine.js';

const files = await gameFiles('workshop'), FLOOR = '    ................\n'.repeat(12);
const autosaves = { ...files, 'main.quest': files['main.quest'].replace(/^game .*$/m, '$&\n  autosave') };
const rooms = (here, there = '', top = '') => `
${top}
enemy oneblow sprites=slime1 palette=slimeGreen health=1 touch=1 behavior=walk speed=0
map cells "Cells" music=wilds
  row cell nook
room cell
  art
${FLOOR}${here}
room nook
  art
${FLOOR}${there}`;
const at = (x, y, dir, more = {}) => ({ room: 'cell', x, y, dir, ...more });
const mechanic = (name, start, here, body, there, top) => playTest(name, { files, extra: rooms(here, there, top), start, seed: 11 }, body);
const hearts = (t) => t.w.state.maxHp / 2;
const armed = { items: { sword: 1 }, hp: 5 };
const walk = async (t, dir, n = 12) => { t.hold(dir); await t.step(n); t.let(dir); };

// ---- a warp in the middle ----
mechanic('interrupted: a signal\'s prize is given before the script that sent it warps away', at(8, 5, 'up', armed), `  enemy oneblow 8 4
  on clear
    signal prize
    warp nook 3 3 down
  on prize
    give vessel`, async (t) => {
  await t.tap('a', 20); await t.talk();
  assert.deepEqual([t.w.room.id, hearts(t)], ['nook', 4]);
});
mechanic('interrupted: two treasures touched at once are both taken', at(8, 7, 'up'), '  treasure 8 5 vessel id=one\n  treasure 8 5 bombs id=two', async (t) => {
  await walk(t, 'up', 24); await t.talk();
  assert.deepEqual([hearts(t), t.w.state.items.bombs > 0, t.tagged('one'), t.tagged('two')], [4, true, undefined, undefined]);
});
mechanic('interrupted: a treasure lying on the stairs is taken before they lead away', at(8, 7, 'up'), '  stairs 8 5 -> nook 3 3 down\n  treasure 8 5 vessel id=one', async (t) => {
  await walk(t, 'up', 24); await t.talk();
  if (t.w.room.id === 'cell') { await walk(t, 'up', 4); await t.talk(); }
  assert.deepEqual([t.w.room.id, hearts(t)], ['nook', 4]);
});
// The bomb beats the last enemy a step earlier or later each time, until it falls on the very step the hero is taken away.
for (const [how, here, top] of [
  ['stairs', '  stairs 8 8 -> nook 3 3 down', ''],
  ['something that carries the hero off', '  enemy grabber 8 8', 'enemy grabber sprites=slime1 palette=slimeGreen behavior=walk speed=0 grabs invincible'],
]) test(`interrupted: ${how} at the moment the last enemy falls doesn't cost its prize`, async () => {
  const extra = rooms(`  enemy lord 8 3\n  on clear\n    signal prize\n  on prize\n    give vessel\n${here}`, '', `${top}\nenemy lord sprites=slime1 palette=slimeGreen health=1 behavior=walk speed=0\n  on defeat\n    set beaten = beaten + 1`);
  let together = 0;
  for (let wait = 20; wait < 70; wait++) {
    const t = await play({ files, extra, seed: 11, keep: false, start: at(8, 4.5, 'down', { items: { bombs: 1 }, equipped: 'bombs' }) }), foe = t.actor('enemy:lord');
    await t.tap('b'); await t.step(wait); t.hold('down');
    await t.until(() => foe.dead || t.w.busy, 200);
    if (foe.dead && t.w.busy) together++;
    t.letAll(); await t.talk();
    if (!foe.dead) continue;
    assert.deepEqual([hearts(t), t.w.state.vars.beaten], [4, 1], `after waiting ${wait} steps`);
  }
  assert.ok(together > 0, 'at least one try had both on the same step');
});

// ---- a countdown ----
mechanic('interrupted: a countdown holds while someone talks, and its scene waits its turn', at(8, 5, 'up', armed), `  enemy oneblow 8 4
  on enter once
    countdown 1 "Trace" then caught
  on clear
    narrate "One. This takes a good while to read, all things considered."
    narrate "Two. So does this, and it goes on for longer than the countdown."
    give vessel`, async (t) => {
  await t.talk(); await t.tap('a', 20); await t.talk();
  await t.until(() => t.w.room.id === 'nook', 900); await t.talk();
  assert.deepEqual([hearts(t), t.w.state.vars.caught, t.w.state.countdown], [4, 1, undefined]);
}, '', 'scene caught\n  set caught = caught + 1\n  warp nook 3 3 down');
mechanic('interrupted: running out of time in the same step as the last blow still gives the prize', at(8, 7, 'up', { items: { bombs: 1 }, equipped: 'bombs' }), `  enemy oneblow 9 7
  on clear
    signal prize
  on prize
    give vessel
  on enter once
    countdown 2 "Trace" then caught`, async (t) => {
  await t.talk();
  // The bomb goes off within the last steps of the countdown, whichever comes first.
  await t.until(() => t.w.state.countdown.left <= 71); await t.tap('b'); await walk(t, 'down', 40);
  await t.until(() => hearts(t) === 4, 200); await t.talk();
  await t.until(() => t.w.room.id === 'nook', 900); await t.talk();
  assert.deepEqual([hearts(t), t.w.state.vars.caught], [4, 1]);
}, '', 'scene caught\n  set caught = caught + 1\n  warp nook 3 3 down');

// ---- closing the page ----
// Plays a scene again and again, closing the page a little later each time, and then carries on from the save.
async function closeAnywhere({ files: from = files, extra, begin, finish, every = 7, most = 60 }) {
  let tries = 0, resumed = 0;
  for (let n = 0; n < most; n++) {
    const t = await play({ files: from, extra, seed: 3, start: at(8, 7, 'up', { frames: 1, items: { sword: 1 } }), keep: false });
    let over = false;
    const left = { n: n * every };
    const step = t.step; // the page closes after this many steps, whatever is going on
    t.step = async (k = 1) => { while (k-- > 0) { if (left.n-- <= 0) throw new Error('closed'); await step(1); } };
    try { await begin(t); over = true; } catch (e) { if (e.message !== 'closed') throw e; }
    t.step = step; t.letAll();
    tries++;
    const saved = !!t.slot.read();
    await t.reload(); await t.step(5);
    if (!saved) { if (over) assert.fail('it was never saved'); continue; }
    resumed++;
    await t.tap('a'); await t.until(() => t.w); await t.talk();
    await finish(t, `closed after ${n * every} steps`);
    if (over) return { tries, resumed };
  }
  throw new Error('The scene never came to its end.');
}
test('closing the page: a script that saves halfway never loses its later lines, or repeats its earlier ones', async () => {
  const extra = rooms(`  on step 8 5 1 1 once
    give bombs 2 quietly
    set gifts = gifts + 1
    save
    narrate "And one more thing."
    give vessel
    signal more
  on more
    give tonic quietly`);
  const go = async (t) => { await t.talk(); await pilot(t).to('cell', 8, 5); await t.talk(); };
  const { resumed } = await closeAnywhere({ extra, begin: async (t) => { await go(t); await t.step(3); }, finish: async (t, when) => {
    await pilot(t).to('cell', 8, 8); await go(t);
    assert.deepEqual([hearts(t), t.w.state.items.bombs, t.w.state.vars.gifts, t.w.state.items.tonic], [4, 2, 1, 1], when);
  } });
  assert.ok(resumed > 0);
});
test('closing the page: with autosave on, a scene that goes on in another room is never cut short', async () => {
  const extra = rooms(`  on step 8 5 1 1 once
    give bombs 2 quietly
    run away
    give vessel`, '  on enter\n    set visits = visits + 1', 'scene away\n  warp nook 3 3 down');
  const go = async (t) => { await t.talk(); if (t.w.room.id === 'cell') { t.hold('up'); await t.until(() => t.w.busy); } await t.talk(); };
  const { resumed } = await closeAnywhere({ files: autosaves, extra, begin: async (t) => { await go(t); await t.step(3); }, finish: async (t, when) => {
    await go(t);
    assert.deepEqual([t.w.room.id, hearts(t), t.w.state.items.bombs], ['nook', 4, 2], when);
  } });
  assert.ok(resumed > 0);
});

// ---- things that happen once ----
mechanic('interrupted: a plate pressed again, or left and come back to, answers only once', at(8, 9, 'up'), '  block 8 6\n  switch 8 5\n  on switch\n    set pressed = pressed + 1\n    warp nook 3 5 down', async (t) => {
  const me = pilot(t);
  await me.shove('cell', 8, 6, 'up'); await t.talk();
  assert.equal(t.w.room.id, 'nook');
  await me.shove('cell', 8, 6, 'up').catch(() => {});
  if (t.w.room.id !== 'cell') { await me.to('cell', 8, 9); await me.shove('cell', 8, 6, 'up'); }
  await t.talk();
  assert.deepEqual([t.w.room.id, t.w.state.vars.pressed], ['cell', 1]);
});

// ---- starting over ----
for (const [what, wait] of [['during a pause in a script', 20], ['while the screen fades', 48]]) test(`starting over ${what}: the old game can't reach into the new one`, async () => {
  const t = await play({ files, extra: rooms('  on enter\n    wait 40\n    narrate "Boo."\n    warp nook 3 3 down', '', ''), start: at(8, 7, 'up'), seed: 1 });
  if (wait > 40) await t.until(() => t.top !== t.w).then(() => t.tap('a', 30)).then(() => t.tap('a', 8)); else await t.step(wait);
  const old = t.w;
  assert.ok(old.busy);
  t.game.title_();
  assert.equal(t.e.fadeLevel, 0);
  await t.step(120);
  assert.deepEqual([t.w, t.e.scenes.length, old.room.id], [undefined, 2, 'cell']);
  await t.tap('a'); await t.until(() => t.w && t.w !== old); await t.talk();
});
test('a fade always ends, even if what it was for goes wrong', async () => {
  const e = new Engine({ getContext: () => ({}) }, { sprites: {}, palettes: {}, songs: {}, sfx: {} }), failed = e.transition(() => { throw new Error('no such room'); }, 4).catch((x) => x.message);
  e.audio.rain = () => {};
  for (let i = 0; i < 20; i++) { e.step(); await new Promise((done) => { setImmediate(done); }); }
  assert.deepEqual([await failed, e.fadeLevel], ['no such room', 0]);
});
