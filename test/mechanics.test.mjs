// Each rule of play, tried with nothing but buttons on the real engine. Every one of these is also played a second time from
// its recording (see play/harness.mjs). COVERAGE.md lists what is covered; add a line there with each new test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameFiles } from '../scripts/files.mjs';
import { play, playTest, replay } from './play/harness.mjs';
import { pilot } from './play/pilot.mjs';

const files = await gameFiles('workshop');
const FLOOR = '    ................\n'.repeat(12);
// Two bare rooms side by side. `here` goes in the first and `there` in the second.
const rooms = (here = '', there = '', top = '') => `
${top}
enemy dummy sprites=slime1 palette=slimeGreen health=3 touch=1 behavior=walk speed=0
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
const armed = { sword: 1 };
const mechanic = (name, start, here, body, there, top) => playTest(name, { files, extra: rooms(here, there, top), start, seed: 11 }, body);

// ---- shields ----
const SHOOTER = '  statue 8 2 shoots=60';
const shots = (t) => t.w.actors.filter((a) => a.type === 'shot').length;
const oneShot = async (t) => { await t.until(() => shots(t)); await t.until(() => !shots(t)); };
mechanic('shield: stops a shot from the front', at(8, 8, 'up'), SHOOTER, async (t) => { await oneShot(t); assert.equal(t.w.state.hp, 6); });
mechanic('shield: does nothing against a shot from behind', at(8, 8, 'down'), SHOOTER, async (t) => { await oneShot(t); assert.equal(t.w.state.hp, 5); });
mechanic('shield: does nothing against a shot from the side', at(8, 8, 'left'), SHOOTER, async (t) => { await oneShot(t); assert.equal(t.w.state.hp, 5); });
mechanic('shield: is away while the sword is out', at(8, 8, 'up', { items: armed }), SHOOTER, async (t) => {
  await t.until(() => shots(t));
  while (shots(t)) if (t.w.player.swing) await t.step(); else await t.tap('a');
  assert.equal(t.w.state.hp, 5);
});
for (const [own, hp] of [['', 6 - 1], ['a great shield', 6]]) mechanic(`shield: a strong shot against ${own || 'the plain one'}`, at(8, 8, 'up', { items: own ? { greatshield: 1 } : {} }), '  statue 8 2 shoots=60 shot=fireball', async (t) => { await oneShot(t); assert.equal(t.w.state.hp, hp); });

mechanic('armor: turns a blow from the front and not one from behind', at(8, 5, 'up', { items: armed, hp: 5 }), '  enemy guard 8 4', async (t) => {
  const foe = t.actor('enemy:guard'), blow = async (dir) => { await t.until(() => foe.dir === dir && !t.w.player.swing && !foe.inv, 5000); const was = foe.hp; await t.tap('a', 16); return was - foe.hp; };
  assert.equal(await blow('down'), 0);
  assert.equal(await blow('up'), 1);
}, '', 'enemy guard sprites=knight palette=ironred health=4 touch=0 behavior=walk speed=0 armor=front');

// ---- the sword and its bolt ----
mechanic('sword bolt: flies at full health and hits from afar, one at a time', at(8, 10, 'up', { items: armed }), '  enemy dummy 8 2', async (t) => {
  const foe = t.actor('enemy:dummy'), beams = () => t.w.actors.filter((a) => a.type === 'beam').length;
  await t.tap('a', 16); assert.equal(beams(), 1);
  await t.tap('a', 12); assert.equal(beams(), 1);
  await t.until(() => !beams());
  assert.equal(foe.hp, 2);
});
mechanic('sword bolt: stays home after a hurt', at(8, 10, 'up', { items: armed, hp: 5 }), '  enemy dummy 8 2', async (t) => { await t.tap('a', 60); assert.ok(!t.actor('beam')); assert.equal(t.actor('enemy:dummy').hp, 3); });
mechanic('sword: one swing hurts an enemy only once', at(8, 4, 'up', { items: armed, hp: 5 }), '  enemy dummy 8 3', async (t) => { await t.tap('a', 16); assert.equal(t.actor('enemy:dummy').hp, 2); });

// ---- rafts ----
const SEA = '  put 8 5 "d"\n  put 9 5 7 1 "~"', sails = at(8, 5, 'right', { items: { raft: 1 } });
const ashore = async (t) => { t.hold('right'); await t.step(60); t.let('right'); await t.until(() => !t.w.player.sail && !t.w.slide); return [t.w.room.id, Math.round(t.w.player.x / 16), Math.round(t.w.player.y / 16)]; };
mechanic('raft: sails on through the next room to the land there', sails, SEA, async (t) => {
  assert.deepEqual(await ashore(t), ['nook', 4, 5]);
  t.hold('right'); await t.step(20); t.let('right');
  assert.ok(t.w.player.x > 4 * 16, 'the hero can walk on');
}, '  put 0 5 4 1 "~"');
mechanic('raft: stays at the dock if there is only rock at the other end', sails, SEA, async (t) => { assert.deepEqual(await ashore(t), ['cell', 8, 5]); }, '  put 0 5 4 1 "~"\n  put 4 5 "X"');
mechanic('raft: stays at the dock if the sea has no other end', sails, SEA, async (t) => { assert.deepEqual(await ashore(t), ['cell', 8, 5]); }, '  put 0 5 16 1 "~"');

// ---- bombs ----
const bombs = (n) => ({ items: { bombs: n }, equipped: 'bombs' });
mechanic('bomb: opens a weak wall, and hurts nobody who steps back', at(8, 1, 'up', bombs(2)), '  crack 8 0', async (t) => {
  assert.ok(t.actor('crack'));
  await t.tap('b'); t.hold('down'); await t.step(40); t.let('down'); await t.step(40);
  assert.deepEqual([t.actor('crack'), t.w.state.hp, t.w.state.items.bombs], [undefined, 6, 1]);
});
mechanic('bomb: hurts the hero who stays', at(8, 5, 'up', bombs(2)), '', async (t) => { await t.tap('b', 80); assert.equal(t.w.state.hp, 4); });
mechanic('bomb: only one burns at a time, and the last one leaves the hand empty', at(8, 5, 'up', bombs(2)), '', async (t) => {
  await t.tap('b', 5); await t.tap('b', 5);
  assert.equal(t.w.state.items.bombs, 1);
  await t.until(() => !t.actor('bomb')); await t.step(20); await t.tap('b', 5);
  assert.deepEqual([t.w.state.items.bombs, t.w.state.equipped], [undefined, null]);
  await t.until(() => !t.actor('bomb')); await t.tap('b', 5);
  assert.equal(t.actor('bomb'), undefined);
});

// ---- what tools use up ----
mechanic('bow: each arrow costs a coin, and there are none without', at(8, 9, 'up', { items: { bow: 1 }, equipped: 'bow', coins: 1 }), '  enemy dummy 8 2', async (t) => {
  await t.tap('b'); assert.deepEqual([t.w.state.coins, !!t.actor('missile')], [0, true]);
  await t.until(() => !t.actor('missile')); assert.equal(t.actor('enemy:dummy').hp, 1);
  await t.tap('b', 5); assert.deepEqual([t.w.state.coins, t.actor('missile')], [0, undefined]);
});
for (const [id, fires] of [['candle', 1], ['everflame', 2]]) mechanic(`candle: ${id} lights ${fires === 1 ? 'once in a room, and again in the next' : 'as often as you like'}`, at(14, 5, 'right', { items: { [id]: 1 }, equipped: id }), '', async (t) => {
  const light = async () => { await t.tap('b', 5); const lit = !!t.actor('fire'); await t.until(() => !t.actor('fire')); return +lit; };
  assert.equal(await light() + await light(), fires);
  t.hold('right'); await t.until(() => t.w.room.id === 'nook'); t.let('right'); await t.until(() => t.free);
  assert.equal(await light(), 1);
});
mechanic('bait: is used up, and hungry enemies go to it', at(8, 9, 'up', { items: { bait: 1 }, equipped: 'bait' }), '  enemy goblin 8 2', async (t) => {
  await t.tap('b'); assert.equal(t.w.state.items.bait, undefined);
  const bait = t.actor('bait'), foe = t.actor('enemy:goblin');
  await t.until(() => Math.hypot(foe.x - bait.x, foe.y - bait.y) < 16, 400);
});

// ---- bosses that need a finishing blow ----
const BOSS = 'enemy overlord sprites=slime1 palette=night health=2 touch=0 behavior=walk speed=0 finisher=arrow';
const boss = { items: { sword: 1, bow: 1 }, equipped: 'bow', coins: 9, hp: 5 };
const fell = async (t) => { const foe = t.actor('enemy:overlord'), me = pilot(t); await t.until(() => foe.hp === 2 && t.free); for (let i = 0; !foe.beaten && i < 200; i++) if (!await me.swat(30)) { me.only('up'); await t.step(); } me.only(null); await t.step(20); assert.ok(foe.beaten); return foe; };
mechanic('finisher: other blows don\'t end it, and the right one does', at(8, 5, 'up', boss), '  enemy overlord 8 4\n  treasure 2 2 vessel id=prize appears=clear', async (t) => {
  const foe = await fell(t);
  await t.tap('a', 20);
  assert.deepEqual([foe.dead, foe.beaten, t.w.flag('@cell/clear')], [undefined, true, false]);
  t.hold('down'); await t.step(20); t.let('down'); t.hold('up'); await t.step(1); t.let('up');
  await t.tap('b', 30);
  assert.deepEqual([foe.dead, !!t.tagged('prize')], [true, true]);
}, '', BOSS);
mechanic('finisher: left alone, the boss gets up with half its health', at(8, 5, 'up', boss), '  enemy overlord 8 4', async (t) => {
  const foe = await fell(t);
  await t.until(() => !foe.beaten, 300);
  assert.deepEqual([foe.dead, foe.hp], [undefined, 1]);
}, '', BOSS);

// ---- bosses that change as they are worn down ----
// `power` is how hard the hero hits. The boss stands still at 8 4, in front of the hero, unless a phase says otherwise.
const TITAN = (phases, more = '') => `item club "Club" use=sword sprite=sword palette=steel power=5
enemy imp sprites=slime1 palette=slimeGreen health=1 touch=0 behavior=walk speed=0
enemy titan sprites=slime1 palette=night health=10 touch=0 behavior=pace speed=0 ${more}
${phases}
  on defeat
    set beaten = beaten + 1`;
const FIGHT = '  enemy titan 8 4\n  chest 2 2 vessel id=prize appears=clear\n  on clear\n    set cleared = cleared + 1';
const fighter = (more = {}) => at(8, 5, 'up', { items: { sword: 1 }, hp: 5, ...more });
const titan = (t) => t.actor('enemy:titan'), vars = (t) => t.w.state.vars, imps = (t) => t.w.actors.filter((a) => a.type === 'enemy:imp' && !a.dead).length;
// Stands under the boss and swings until something is so.
async function hack(t, done, most = 3000) {
  for (let i = 0; !done(); i++) {
    if (i > most) throw new Error('That never came about.');
    const foe = titan(t), p = t.w.player;
    if (!t.free) { await t.talk(); continue; }
    if (foe && !foe.inv && !p.swing && !p.knock && Math.hypot(foe.x - p.x, foe.y - p.y) < 12) { t.hold('down'); await t.step(14); t.let('down'); continue; } // too close to swing
    if (foe && !foe.inv && !p.swing && !p.knock && Math.abs(foe.y - p.y) < 22 && Math.abs(foe.x - p.x) < 8) { const d = foe.y < p.y ? 'up' : 'down'; t.hold(d); await t.step(); t.let(d); await t.tap('a', 1); continue; }
    if (foe && !foe.inv && !p.swing) { const d = Math.abs(foe.x - p.x) >= 8 ? (foe.x < p.x ? 'left' : 'right') : foe.y < p.y ? 'up' : 'down'; t.hold(d); await t.step(); t.let(d); continue; }
    await t.step();
  }
}
const COUNTS = '  phase 7 speed=0.1\n    set seven = seven + 1\n    set order = order * 10 + 7\n  phase 4 touch=3 palette=ember\n    set four = four + 1\n    set order = order * 10 + 4';
mechanic('phases: each starts once, at its health and not before', fighter(), FIGHT, async (t) => {
  await hack(t, () => titan(t).hp === 8); await t.step(5);
  assert.deepEqual([titan(t).phase, vars(t).seven], [undefined, undefined]);
  await hack(t, () => titan(t).hp === 7); await t.step(5);
  assert.deepEqual([titan(t).speed, titan(t).touch, vars(t).seven], [0.1, 0, 1]);
  await hack(t, () => titan(t).hp === 5); await t.step(5);
  assert.deepEqual([vars(t).seven, vars(t).four], [1, undefined]);
  await hack(t, () => titan(t).hp === 4); await t.step(5);
  assert.deepEqual([titan(t).speed, titan(t).touch, titan(t).pal, vars(t).seven, vars(t).four], [0.1, 3, 'ember', 1, 1]);
}, '', TITAN(COUNTS));
mechanic('phases: a blow past two of them starts both, in order', fighter({ items: { club: 1 } }), FIGHT, async (t) => {
  await hack(t, () => titan(t).hp < 10); await t.step(5);
  assert.deepEqual([titan(t).hp, titan(t).phase, vars(t).order], [5, 2, 76]);
  assert.equal(imps(t), 3);
}, '', TITAN('  phase 7 summons=imp:1\n    set order = order * 10 + 7\n  phase 6 summons=imp:2\n    set order = order * 10 + 6'));
mechanic('phases: a blow that ends the fight starts none of those left', fighter({ items: { club: 1 } }), FIGHT, async (t) => {
  await hack(t, () => titan(t).hp === 5); await hack(t, () => !titan(t)); await t.talk(); await t.step(5);
  assert.deepEqual([vars(t).four, vars(t).beaten, vars(t).cleared], [undefined, 1, 1]);
  assert.ok(t.tagged('prize'));
}, '', TITAN(COUNTS));
mechanic('phases: hits one on another count once each', fighter({ items: { sword: 1, boomerang: 1 }, equipped: 'boomerang' }), FIGHT, async (t) => {
  t.hold('up'); await t.step(1); t.let('up');
  await t.tap('b', 1); await t.tap('a', 1);
  for (let i = 0; i < 40; i++) await t.tap('a', 1);
  const lost = 10 - titan(t).hp;
  assert.ok(lost >= 1 && lost <= 3, `it lost ${lost}`);
  await hack(t, () => titan(t).hp <= 7); await t.step(20);
  assert.equal(vars(t).seven, 1);
}, '', TITAN(COUNTS));
mechanic('phases: helpers keep it safe until the last one falls, and all must fall for the room to be clear', fighter(), FIGHT, async (t) => {
  await hack(t, () => imps(t) === 2); await t.step(20);
  const was = titan(t).hp;
  for (const f of t.w.actors.filter((a) => a.type === 'enemy:imp')) assert.ok(!t.w.tile(f.x / 16, f.y / 16).solid && Math.hypot(f.x - t.w.player.x, f.y - t.w.player.y) > 40);
  for (let i = 0; i < 4; i++) await t.tap('a', 20);
  assert.equal(titan(t).hp, was);
  const me = pilot(t);
  for (let i = 0; imps(t) && i < 3000; i++) {
    const f = t.w.actors.find((a) => a.type === 'enemy:imp' && !a.dead), dx = f.x - t.w.player.x, dy = f.y - t.w.player.y;
    const across = Math.abs(dx) > Math.abs(dy), off = across ? dy : dx;
    me.only((Math.abs(off) > 4) !== across ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down')); await t.step();
    if (Math.abs(off) <= 4 && Math.hypot(dx, dy) < 22) { me.only(null); await t.tap('a'); }
  }
  me.only(null);
  assert.equal(imps(t), 0);
  assert.equal(titan(t).hp, was);
  await hack(t, () => titan(t).hp < was);
}, '', TITAN('  phase 8 summons=imp:2 guarded'));
mechanic('phases: beating it with helpers left doesn\'t clear the room', fighter({ items: { club: 1 } }), FIGHT, async (t) => {
  await hack(t, () => !titan(t)); await t.step(10);
  assert.deepEqual([imps(t), vars(t).cleared, vars(t).beaten], [1, undefined, 1]);
}, '', TITAN('  phase 5 summons=imp:1'));
mechanic('phases: a leader takes its helpers down with it', fighter({ items: { club: 1 } }), FIGHT, async (t) => {
  await hack(t, () => !titan(t)); await t.talk(); await t.step(10);
  assert.deepEqual([imps(t), vars(t).cleared, vars(t).beaten], [0, 1, 1]);
}, '', TITAN('  phase 5 summons=imp:1', 'leader'));
mechanic('phases: only hurt while exposed, starting safe', fighter(), FIGHT, async (t) => {
  await hack(t, () => titan(t).hp === 8);
  const foe = titan(t), hits = []; let hp = 8;
  for (let i = 0; i < 400 && foe.hp > 3; i++) {
    await t.tap('a', 1);
    if (foe.hp < hp) { hits.push((foe.t - foe.shutAt) % 100); hp = foe.hp; }
  }
  assert.ok(hits.length >= 3 && hits.every((n) => n >= 58), hits.join());
}, '', TITAN('  phase 8 exposed=40:60'));
mechanic('phases: can change how it moves, and it comes down off a wall to do it', fighter({ items: { bow: 1 }, equipped: 'bow', coins: 99 }), '  put 7 3 3 2 "X"\n  enemy titan 8 4', async (t) => {
  await t.tap('b'); await t.until(() => titan(t).phase, 200); await t.step(2);
  const foe = titan(t), b = t.w.box(foe);
  for (const [x, y] of [[b.x, b.y], [b.x + b.w - 1, b.y + b.h - 1]]) assert.ok(!t.w.tile(Math.floor(x / 16), Math.floor(y / 16)).solid);
  const from = [foe.x, foe.y]; await t.step(300);
  assert.notDeepEqual([foe.x, foe.y], from, 'it can walk away');
}, '', TITAN('  phase 9 behavior=walk speed=1').replace('behavior=pace', 'behavior=fly'));
mechanic('phases: falling starts the fight over, with its scripts', fighter({ hp: 1, wakes: 6 }), FIGHT, async (t) => {
  await hack(t, () => titan(t)?.phase === 1);
  assert.equal(imps(t), 1);
  await t.until(() => t.w.state.hp <= 0, 3000);
  for (let i = 0; i < 200 && !(t.w.state.hp > 0 && t.free); i++) await t.tap('a', 10);
  assert.deepEqual([titan(t).hp, titan(t).phase, titan(t).touch, imps(t)], [10, undefined, 0, 0]);
  await hack(t, () => titan(t).phase === 1); await t.step(5);
  assert.equal(vars(t).started, 2);
}, '', TITAN('  phase 8 summons=imp:1 touch=2 behavior=walk speed=1\n    set started = started + 1'));
mechanic('phases: leaving halfway starts the fight over, and the prize comes only once', fighter({ items: { club: 1 } }), FIGHT, async (t) => {
  const go = async (d, room) => { t.hold(d); await t.until(() => t.w.room.id === room, 600); await t.until(() => t.free); t.let(d); };
  await hack(t, () => titan(t).phase === 1); await t.step(5);
  t.hold('down'); await t.step(20); t.let('down');
  await go('right', 'nook'); await go('left', 'cell');
  assert.deepEqual([titan(t).hp, titan(t).phase, imps(t)], [10, undefined, 0]);
  await hack(t, () => !titan(t)); await t.talk(); await t.step(5);
  assert.deepEqual([vars(t).cleared, vars(t).beaten, !!t.tagged('prize')], [1, 1, true]);
  await go('right', 'nook'); await go('left', 'cell');
  assert.deepEqual([vars(t).cleared, titan(t), !!t.tagged('prize')], [1, undefined, true]);
}, '', TITAN('  phase 5 speed=0.1'));
mechanic('phases: with a finisher, being dropped starts all that are left, and rising goes back to none', fighter({ items: { club: 1, bow: 1 }, equipped: 'bow', coins: 9 }), FIGHT, async (t) => {
  await hack(t, () => titan(t).beaten); await t.step(5);
  assert.deepEqual([vars(t).order, titan(t).phase], [742, 3]);
  await t.until(() => !titan(t).beaten, 400);
  assert.deepEqual([titan(t).hp, titan(t).phase], [5, 3]);
  await hack(t, () => titan(t).beaten); await t.step(5);
  assert.equal(vars(t).order, 742);
  t.hold('down'); await t.step(20); t.let('down'); t.hold('up'); await t.step(1); t.let('up'); await t.tap('b', 30); await t.talk(); await t.step(5);
  assert.deepEqual([titan(t), vars(t).beaten, vars(t).cleared], [undefined, 1, 1]);
}, '', TITAN(`${COUNTS}\n  phase 2 weak=sword exposed=60:60\n    set order = order * 10 + 2`, 'finisher=arrow'));

// The Workshop's own example, from the first blow to the prize. The hero keeps away while it can't be hurt.
for (const seed of [1, 3, 5]) playTest(`phases: the Old Boiler in the Workshop can be beaten, with seed ${seed}`, { files, seed, start: { room: 'boilerden', x: 7, y: 8, dir: 'up', hp: 20, maxHp: 20, items: { sword: 1, bow: 1 }, equipped: 'bow', coins: 30 } }, async (t) => {
  const me = pilot(t), seen = new Set();
  for (let i = 0; !t.w.flag('@boilerden/clear'); i++) {
    assert.ok(i < 9000 && t.w.room.id === 'boilerden', 'it was never beaten');
    if (!t.free) { await t.talk(); continue; }
    const foe = t.actor('enemy:boiler'), p = t.w.player, dx = foe.x + 8 - p.x, dy = foe.y + 4 - p.y, cinder = t.actor('enemy:cinder');
    const towards = (x, y) => (Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'up' : 'down'));
    seen.add(foe.beaten ? 'down' : foe.phase || 0);
    if (foe.beaten) {
      if (Math.abs(dx) > 9 && Math.abs(dy) > 7) { me.only(dx < 0 ? 'left' : 'right'); await t.step(); } else { me.only(towards(dx, dy)); await t.step(2); me.only(null); await t.tap('b', 10); }
    } else if (cinder && me.near(26)?.a.type === 'enemy:cinder' && await me.swat(26)) { /* one less */ } else if (foe.shut(t.w) || foe.z > 6 || foe.inv || (cinder && Math.hypot(dx, dy) < 60)) await me.flee(foe.x + 16, foe.y + 12, 2);
    else if (cinder) { me.only(towards(cinder.x - p.x, cinder.y - p.y)); await t.step(); } else if (!await me.swat(30)) { me.only(towards(dx, dy)); await t.step(); }
  }
  me.only(null); await t.talk();
  assert.deepEqual([...seen], [0, 1, 2, 'down']);
  assert.deepEqual([!!t.tagged('boilerprize'), t.w.state.vars.boiler_done], [true, 1]);
});

// ---- from room to room ----
mechanic('rooms: walking off the edge comes in on the other side, and back', at(14, 5, 'right'), '  enemy dummy 2 2', async (t) => {
  t.hold('right'); await t.until(() => t.w.room.id === 'nook'); await t.until(() => t.free); t.let('right');
  assert.ok(t.w.player.x < 16 && t.w.player.y === 80);
  assert.equal(t.w.state.at.room, 'nook');
  t.hold('left'); await t.until(() => t.w.room.id === 'cell'); await t.until(() => t.free); t.let('left');
  assert.ok(t.w.player.x > 224 && t.actor('enemy:dummy'));
});
mechanic('rooms: a warp leads there, and the hero doesn\'t bounce back', at(8, 8, 'up'), '  warp 8 6 -> nook 3 3 down', async (t) => {
  t.hold('up'); await t.until(() => t.w.room.id === 'nook'); t.let('up'); await t.until(() => t.free); await t.step(30);
  assert.deepEqual([t.w.room.id, t.w.player.x, t.w.player.y], ['nook', 48, 48]);
}, '  warp 3 3 -> cell 8 8 up');
mechanic('rooms: beaten enemies stay down next door, and an unfinished room can still be cleared', at(14, 5, 'right', { items: armed, hp: 5 }), '  enemy oneblow 15 5\n  enemy oneblow 2 2\n  treasure 5 5 vessel id=prize appears=clear', async (t) => {
  await t.tap('a', 20);
  t.hold('right'); await t.until(() => t.w.room.id === 'nook'); await t.until(() => t.free); t.let('right');
  t.hold('left'); await t.until(() => t.w.room.id === 'cell'); await t.until(() => t.free); t.let('left');
  assert.deepEqual([t.w.foes().length, t.tagged('prize')], [1, undefined]);
  await pilot(t).clear();
  assert.ok(t.tagged('prize'));
});
mechanic('lock: takes one key, and stays open from both sides and after a reload', at(14, 5, 'right', { keyring: { '': 1 } }), '  lock 15 5', async (t) => {
  t.hold('right'); await t.until(() => t.w.room.id === 'nook'); await t.until(() => t.free); t.let('right');
  assert.deepEqual([t.actor('lock'), t.w.state.keyring['']], [undefined, 0]);
  await t.tap('start', 2); await t.tap('a', 2); await t.tap('start', 2);
  await t.reload(); await t.step(5); await t.tap('a'); await t.until(() => t.free);
  t.hold('left'); await t.until(() => t.w.room.id === 'cell'); await t.until(() => t.free); t.let('left');
  assert.equal(t.actor('lock'), undefined);
}, '  lock 0 5');

// ---- falling ----
mechanic('falling: wakes at the checkpoint with full hearts and everything the hero had', at(8, 5, 'up', { hp: 1, coins: 7, items: { bombs: 3 }, equipped: 'bombs' }), '  enemy dummy 8 3', async (t) => {
  t.hold('up'); await t.until(() => t.w.state.hp <= 0); t.let('up');
  await t.menu(); assert.equal(t.top.items[0].label, 'Carry on');
  await t.tap('a'); await t.until(() => t.free);
  assert.deepEqual([t.w.state.hp, t.w.state.coins, t.w.state.items.bombs, t.w.player.x / 16, t.w.player.y / 16], [6, 7, 3, 8, 5]);
  assert.ok(t.actor('enemy:dummy'));
});
mechanic('falling: going back to the title keeps only what was saved', at(8, 5, 'up', { hp: 1, coins: 7, items: { bombs: 1 }, equipped: 'bombs' }), '  enemy dummy 8 3', async (t) => {
  await t.tap('start', 2); await t.tap('a', 2); await t.tap('start', 2);
  await t.tap('b'); t.hold('up'); await t.until(() => t.w.state.hp <= 0); t.let('up');
  await t.menu(); await t.tap('down', 2); await t.tap('a'); await t.until(() => !t.w); await t.menu(); await t.tap('a'); await t.until(() => t.free);
  assert.deepEqual([t.w.state.hp, t.w.state.items.bombs], [1, 1]);
});

// ---- puzzles ----
const PLATE = '  block 8 6\n  switch 8 4\n  chest 3 3 vessel id=prize appears=switch';
mechanic('puzzle: a block on its plate opens the way for good', at(8, 9, 'up'), PLATE, async (t) => {
  const me = pilot(t);
  await me.shove('cell', 8, 6, 'up'); assert.equal(t.tagged('prize'), undefined);
  await me.shove('cell', 8, 5, 'up'); await t.step(2); assert.ok(t.tagged('prize'));
  await me.to('nook', 2, 5); await me.to('cell', 12, 8);
  assert.ok(t.tagged('prize'));
  await me.use('cell', 3, 3);
  assert.deepEqual([t.w.state.maxHp, t.tagged('prize').looted], [8, true]);
});
mechanic('puzzle: a block pushed wrong is back in place after leaving', at(8, 9, 'up'), PLATE, async (t) => {
  const me = pilot(t);
  await me.shove('cell', 8, 6, 'left');
  await me.to('nook', 2, 5); await me.to('cell', 12, 8);
  const { x, y } = t.actor('block');
  assert.deepEqual([x / 16, y / 16, t.w.flag('@cell/switch')], [8, 6, false]);
});

// ---- the three bugs fixed in 0.2.2 ----
mechanic('stopwatch: an enemy stopped just after a blow can still be beaten', at(8, 5, 'up', { items: armed, hp: 5 }), '  enemy dummy 8 4\n  treasure 9 5 clock id=clock', async (t) => {
  const foe = t.actor('enemy:dummy');
  await t.tap('a', 16);
  assert.ok(foe.hp === 2 && foe.inv > 0, 'it is still getting over the blow');
  t.hold('right'); await t.until(() => !t.free, 9, 'taking the stopwatch'); t.let('right'); await t.until(() => t.w.freeze);
  assert.ok(foe.inv > 0, 'time stopped before it got over the blow');
  await t.talk();
  await pilot(t).clear();
  assert.ok(foe.dead && t.w.flag('@cell/clear'));
});
mechanic('winning: the prize is there even if the hero falls in the same step', at(8, 5, 'up', { hp: 2, ...bombs(1) }), '  enemy oneblow 9 5\n  on clear\n    signal prize\n  treasure 3 3 vessel id=prize appears=prize', async (t) => {
  // The enemy is close enough for the blast, and the hero stays in it.
  const foe = t.actor('enemy:oneblow');
  await t.tap('b'); await t.until(() => foe.dead);
  assert.equal(t.w.state.hp, 0, 'both went at once');
  await t.menu(); await t.tap('a'); await t.until(() => t.free);
  assert.ok(t.tagged('prize'));
});
test('winning: the prize is there even if the hero leaves in the same step', async () => {
  const extra = rooms('  enemy oneblow 13 7\n  on clear\n    signal prize\n  treasure 3 3 vessel id=prize appears=prize');
  let together = 0;
  // Sets the bomb off a step earlier or later each time, until the blast and the way out come on the same step.
  for (let wait = 40; wait < 62; wait++) {
    const t = await play({ files, extra, seed: 11, start: at(14, 7, 'right', bombs(1)) }), foe = t.actor('enemy:oneblow');
    await t.tap('b'); await t.step(wait); t.hold('right');
    let over = null; // whether the hero was already past the edge when it was beaten
    await t.until(() => { if (foe.dead) over ??= t.w.player.x + 8 >= 256; return t.w.room.id === 'nook'; });
    if (!foe.dead) continue; // the hero left too early to win
    if (over) together++;
    t.let('right'); await t.until(() => t.free);
    t.hold('left'); await t.until(() => t.w.room.id === 'cell'); t.let('left'); await t.until(() => t.free);
    assert.ok(t.w.flag('@cell/prize') && t.tagged('prize'), `after waiting ${wait} steps`);
  }
  assert.ok(together > 0, 'at least one try had both on the same step');
});

// ---- chance and replays ----
const busy = { files, extra: rooms('  enemy goblin 3 3\n  enemy hopper 12 4\n  enemy petals 6 8'), start: at(8, 6, 'up', { items: armed }) };
const wave = async (t) => { for (const b of ['left', 'up', 'right', 'down']) { t.hold(b); await t.step(40); t.let(b); await t.tap('a', 20); } };
const digests = async (seed) => { const t = await play({ ...busy, seed }); await wave(t); return t; };
test('chance: a seed and the same buttons give the same game, and another seed a different one', async () => {
  const [a, b, c] = [await digests(5), await digests(5), await digests(6)];
  assert.deepEqual(a.recording(), b.recording());
  assert.notDeepEqual(a.recording().digests, c.recording().digests);
});
test('chance: two games side by side don\'t disturb each other', async () => {
  const [a, b, alone] = [await play({ ...busy, seed: 5 }), await play({ ...busy, seed: 6 }), await play({ ...busy, seed: 5 })];
  for (let i = 0; i < 100; i++) { await a.step(); await b.step(); }
  await alone.step(100);
  assert.deepEqual(a.recording(), alone.recording());
});
test('chance: without a seed it is left to the browser', async () => {
  const { chance, seedLuck, luckAt } = await import('../engine/luck.js'), real = Math.random;
  seedLuck(null);
  try { Math.random = () => 0.25; assert.deepEqual([chance(), luckAt()], [0.25, null]); } finally { Math.random = real; }
});
test('replay: names the first step that goes another way, and what is different there', async () => {
  const t = await digests(5), rec = t.recording();
  assert.equal((await replay(rec, files)).same, true);
  const late = structuredClone(rec), turn = late.inputs.findIndex(([, what]) => what === 'right+');
  late.inputs[turn][0] += 3;
  const again = await replay(late, files, t.frames);
  assert.deepEqual([again.same, again.step], [false, rec.inputs[turn][0] + 1]);
  assert.ok(again.what.some((d) => d.startsWith('hero.')), again.what.join());
});
