// Fights played out on the real engine, with nothing to draw on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gather, compile } from '../quest/compile.js';
import { reader } from '../scripts/files.mjs';
import { Engine } from '../engine/engine.js';
import { addScreens } from '../engine/screens.js';
import { newState, upgrade } from '../engine/state.js';

const hollow = await gather('main.quest', reader('game')), workshop = await gather('main.quest', reader('workshop'));
const settle = () => new Promise((done) => { setImmediate(done); });

// Starts a game with the hero standing at X Y in a room. `extra` is added to the script.
function fight(files, room, x, y, extra = '') {
  const { game } = compile({ ...files, 'main.quest': `${files['main.quest']}\n${extra}` });
  globalThis.document ??= { hidden: false };
  const e = new Engine({ getContext: () => ({}) }, { sprites: {}, palettes: {}, songs: {}, sfx: {} });
  Object.assign(e.audio, { play() {}, effect() {}, stop() {} });
  e.gfx.make = () => ({ getContext: () => ({}) });
  addScreens(e, game, { read: () => null, write: () => true }); game.install();
  const t = {
    e, game,
    get w() { return e.scenes.find((s) => s.player); },
    enter(state) { game.play(state); t.w.drawRoom = () => {}; },
    actor: (type) => t.w.actors.find((a) => a.type === type && !a.dead),
    // Steps on, pressing A now and then to get through what is said and past the "You fell" screen.
    async steps(n, press = true) {
      for (let i = 0; i < n; i++) {
        if (press && e.top !== t.w && i % 4 === 0) e.input.press('a', 'test'); else e.input.release('a', 'test');
        e.step(); await settle();
      }
      e.input.release('a', 'test');
    },
    // Steps until nobody is talking and the hero can move.
    async quiet() { for (let i = 0; i < 1500; i++) { await t.steps(1, i % 4 === 0); if (i > 3 && e.top === t.w && !t.w.busy && !t.w.queue.length && !e.fadeLevel && t.w.state.hp > 0) return; } assert.fail('it never went quiet'); },
    async goTo(to, tx, ty) { t.w.load({ ...game.spots[to], x: tx, y: ty }); await t.quiet(); },
    // Shots that land on the very next step.
    shot: () => t.w.spawn({ type: 'shot', px: t.w.player.x, py: t.w.player.y, vx: 0, vy: 0 }),
    beam: (foe) => t.w.spawn({ type: 'beam', px: foe.x + foe.ox + foe.w / 2 - 8, py: foe.y + foe.oy + foe.h / 2 - 8 + 4, dir: 'up' }),
    treasures: () => t.w.actors.filter((a) => a.type === 'treasure').map((a) => a.tag).sort().join(),
  };
  t.enter({ ...newState(game.start()), at: { ...game.spots[room], x, y, dir: 'up' } });
  t.w.queue = [];
  return t;
}

// ---- time stopped by the stopwatch ----
const SHUT_IN = `
map cells "Cells" music=wilds
  row cell nook
room cell
  art
${'    ................\n'.repeat(12)}  enemy goblin 3 3
  shutter 12 9 opens=clear
room nook
  art
${'    ................\n'.repeat(12)}`;
const cell = () => { const t = fight(workshop, 'cell', 8, 8, SHUT_IN); return { t, foe: t.actor('enemy:goblin') }; };
const stab = (t, foe) => foe.hit(t.w, { kind: 'sword', dmg: 1, dir: 'up' });

for (const first of ['before', 'after']) test(`an enemy frozen just ${first} a blow can be hit again, though not at once`, async () => {
  const { t, foe } = cell();
  if (first === 'before') t.w.collect('clock');
  stab(t, foe);
  if (first === 'after') t.w.collect('clock');
  assert.equal(foe.hp, 2);
  await t.steps(17); stab(t, foe); assert.equal(foe.hp, 2);
  await t.steps(1); stab(t, foe); assert.equal(foe.hp, 1);
  await t.steps(120); stab(t, foe); assert.ok(foe.dead);
  await t.steps(2);
  assert.ok(t.w.flag('@cell/clear') && t.actor('shutter').done);
});

test('frozen enemies and their shots stay put and do no harm', async () => {
  const { t, foe } = cell(), p = t.w.player;
  const shot = t.w.spawn({ type: 'shot', px: 40, py: 100, dir: 'right' });
  t.w.collect('clock'); stab(t, foe);
  const was = [foe.x, foe.y, foe.t, shot.x, shot.y];
  [p.x, p.y] = [foe.x, foe.y];
  await t.steps(200);
  [p.x, p.y] = [shot.x, shot.y];
  await t.steps(200);
  assert.deepEqual([foe.x, foe.y, foe.t, shot.x, shot.y], was);
  assert.equal(t.w.state.hp, 6);
  assert.equal(t.w.actors.filter((a) => a.type === 'shot').length, 1);
});

test('time runs again in the next room', async () => {
  const { t } = cell();
  t.w.collect('clock'); await t.steps(5);
  await t.goTo('nook', 8, 8); await t.goTo('cell', 8, 8);
  const foe = t.actor('enemy:goblin'), was = foe.t;
  assert.equal(t.w.freeze, 0);
  await t.steps(5);
  assert.deepEqual([t.w.freeze, foe.t], [0, was + 5]);
});

// ---- winning and falling at once ----
const throne = async () => {
  const t = fight(hollow, 'throne', 7, 9);
  await t.quiet();
  const king = t.actor('enemy:gloopking');
  king.hp = 1; t.w.state.hp = 1;
  t.w.player.dir = 'down'; // the shield would stop a shot from the front
  return { t, king };
};
const reload = (t) => { t.enter(upgrade(JSON.parse(JSON.stringify({ ...t.w.state, at: t.w.spot })))); };
const grab = async (t, tag) => { const a = t.w.actors.find((x) => x.tag === tag); [t.w.player.x, t.w.player.y] = [a.x, a.y]; await t.quiet(); };

for (const order of [['shot', 'beam'], ['beam', 'shot']]) test(`the king's treasures survive falling as he does, with the ${order[0]} first`, async () => {
  const { t, king } = await throne();
  for (const kind of order) t[kind](king);
  await t.steps(1, false);
  assert.deepEqual([king.dead, t.w.state.hp], [true, 0]);
  await t.quiet();
  assert.equal(t.w.state.hp, 6); // fell, and woke up again
  assert.equal(t.w.state.vars.king_beaten, 1);

  await t.goTo('throne', 7, 9);
  assert.deepEqual([t.treasures(), t.actor('enemy:gloopking'), t.w.pending.length], ['flame,kingvessel', undefined, 0]);
  await t.goTo('hub', 7, 9); await t.goTo('throne', 7, 9);
  assert.equal(t.treasures(), 'flame,kingvessel');
  reload(t); await t.quiet();
  assert.equal(t.treasures(), 'flame,kingvessel');
  await grab(t, 'kingvessel');
  assert.deepEqual([t.treasures(), t.w.state.maxHp], ['flame', 8]);
  reload(t); await t.quiet();
  assert.equal(t.treasures(), 'flame');
  await grab(t, 'flame');
  reload(t); await t.quiet();
  await t.goTo('hub', 7, 9); await t.goTo('throne', 7, 9);
  assert.deepEqual([t.treasures(), t.w.state.maxHp, t.w.state.items.flame], ['', 8, 1]);
});

test('beating the king and living gives both treasures there and then', async () => {
  const { t, king } = await throne();
  t.beam(king); await t.quiet();
  assert.deepEqual([t.treasures(), t.w.state.hp, t.e.top === t.w], ['flame,kingvessel', 1, true]);
  await grab(t, 'flame'); await grab(t, 'kingvessel');
  assert.deepEqual([t.treasures(), t.w.state.maxHp, t.w.state.items.flame], ['', 8, 1]);
});

test('the hero still falls when nothing was won', async () => {
  const { t, king } = await throne();
  t.shot(); await t.steps(1, false);
  assert.ok(t.w.busy); // falling already
  await t.quiet();
  assert.deepEqual([t.w.state.hp, t.w.flag('@throne/clear'), king.dead], [6, false, undefined]);
});

test('a hurt in a defeat script can\'t bring back a hero who has none left', async () => {
  const { t } = await throne();
  t.w.state.hp = 0; t.w.lose(1, 1);
  assert.equal(t.w.state.hp, 0);
});

// ---- winning and leaving at once ----
const WAYS_OUT = `
map cells "Cells" music=wilds
  row cell nook
room cell
  art
${'    ................\n'.repeat(12)}  enemy goblin 3 3
  warp 8 3 -> nook 8 8
  on clear
    signal prize
  treasure 5 5 vessel id=prize appears=prize
room nook
  art
${'    ................\n'.repeat(12)}`;
for (const [way, x, y] of [['over the edge', 250, 100], ['through a warp', 128, 46]]) test(`the last blow still counts for a hero leaving ${way}`, async () => {
  const t = fight(workshop, 'cell', 8, 8, WAYS_OUT), foe = t.actor('enemy:goblin');
  await t.steps(2);
  foe.hp = 1; t.beam(foe);
  [t.w.player.x, t.w.player.y] = [x, y];
  await t.quiet();
  assert.deepEqual([t.w.room.id, t.w.flag('@cell/prize')], ['nook', true]);
  await t.goTo('cell', 12, 8);
  assert.equal(t.treasures(), 'prize');
});

// ---- time stopped while an enemy is out of reach ----
const { behaviors } = await import('../engine/behaviors.js');
test('every kind of enemy that can be beaten still can be once time has stopped, whatever it was doing', async () => {
  const { game } = compile(workshop);
  const kinds = Object.entries(game.enemies).filter(([, d]) => !d.invincible && !behaviors[d.behavior].invincible && ['burrow', 'surface', 'teleport', 'lurk', 'jump', 'leap', 'spin', 'turret', 'pace', 'hop'].includes(d.behavior));
  assert.ok(kinds.length > 12);
  for (const [name, def] of kinds) for (const after of [0, 47, 130]) {
    const t = fight(workshop, def.behavior === 'surface' ? 'pond' : 'garden', 3, 5), { w } = t;
    w.actors = w.actors.filter((a) => !a.enemy);
    const foe = w.spawn({ type: `enemy:${name}`, x: 7, y: 5 });
    w.state.hp = w.state.maxHp = 1000; w.load = () => {}; // whatever it does before, it mustn't end the fight
    await t.steps(after);
    w.collect('clock');
    const hp = w.state.hp, shots = w.actors.filter((a) => a.type === 'shot').length;
    // A hand only comes out of the wall for someone close to it.
    w.player.x = 24; w.player.y = 80;
    const label = `${name}, ${def.behavior}, stopped after ${after}`, open = () => !foe.hidden && !(foe.z > 6) && !foe.guard?.(w);
    // One that spins rests by chance, so once in a while it takes longer than this.
    await t.steps(900);
    for (let i = 0; i < 50 && !open(); i++) await t.steps(90);
    assert.ok(open(), label);
    assert.deepEqual([w.state.hp, w.actors.filter((a) => a.type === 'shot').length], [hp, shots], label);
    const was = [foe.x, foe.y];
    await t.steps(60);
    assert.deepEqual([foe.x, foe.y], was, label);
  }
});

// ---- enemies that spin ----
// The first rest once lasted for good, so it sat there waiting to be hit.
test('an enemy that spins rests now and then, and always takes off again', async () => {
  const t = fight(workshop, 'garden', 3, 5), { w } = t;
  w.actors = w.actors.filter((a) => !a.enemy);
  const foe = w.spawn({ type: 'enemy:petals', x: 7, y: 5 });
  w.state.hp = w.state.maxHp = 1000;
  let rests = 0, still = 0, longest = 0;
  for (let i = 0; i < 7200; i++) {
    const was = foe.resting;
    // The hero is held in place, or a blow could knock them into the next room, away from the enemy that is watched here.
    Object.assign(w.player, { x: 48, y: 80, knock: null });
    await t.steps(1);
    if (foe.resting && !was) rests++;
    still = foe.resting ? still + 1 : 0; longest = Math.max(longest, still);
  }
  assert.ok(rests > 5, `it rested ${rests} times in two minutes`);
  assert.ok(longest > 60 && longest <= 100, `its longest rest was ${longest} steps`);
});
