// Plays on and on, looking for anything that breaks, sticks or grows: node --expose-gc test/soak.mjs [games...]
// HOURS is how much play to get through, 24 unless it says otherwise. A computer plays far faster than a person, so a
// day of play takes minutes. SEED picks the first stint. Each stint is 20 minutes of play and can be run again alone:
// STINT=game:seed node test/soak.mjs
//
// A stint leans on the buttons at random and, every so often, turns up in another room, falls, saves, closes the page
// and carries on, or starts over. After each of those it lets go and checks that whoever is playing can get back to
// walking about. Every save is opened again to see that it still makes sense.
import { compile } from '../quest/compile.js';
import { VERSION } from '../quest/version.js';
import { upgrade } from '../engine/state.js';
import { gameFiles } from '../scripts/files.mjs';
import { play } from './play/harness.mjs';

const HOUR = 216000, STINT = 72000, only = process.env.STINT?.split(':');
const names = only ? [only[0]] : process.argv.length > 2 ? process.argv.slice(2) : ['game', 'workshop'];
const first = +(only?.[1] || process.env.SEED || 1), stints = only ? 1 : Math.ceil((process.env.HOURS || 24) * HOUR / STINT);

const loose = [];
process.on('unhandledRejection', (e) => loose.push(e));

// Rooms the hero can be put in, each with a tile to stand on.
function places(game) {
  return Object.entries(game.rooms).filter(([id]) => game.spots[id]).map(([room, def]) => {
    const open = [];
    def.art.forEach((row, y) => [...row].forEach((ch, x) => { if (!game.tiles[ch].solid && !def.actors.some((a) => a.x === x && a.y === y)) open.push([x, y]); }));
    return { room, open };
  }).filter((p) => p.open.length);
}

async function stint(name, files, seed) {
  let r = Math.imul(seed, 7919) >>> 0;
  const roll = (n) => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 16) % n; };
  const t = await play({ files, seed, record: false, draw: seed % 4 === 0 }), { game } = t, spots = places(game);
  const gear = Object.values(game.items).filter((d) => d.kind !== 'heal' && d.kind !== 'coins');
  const did = { falls: 0, loads: 0, rooms: 0, saves: 0, 'new games': 0, endings: 0 }, most = { scenes: 0, things: 0, waits: 0, pictures: 0 };
  let room = '', fell = false, was = '';
  const look = () => {
    const { w, e } = t;
    most.scenes = Math.max(most.scenes, e.scenes.length); most.waits = Math.max(most.waits, e.waits?.length || 0); most.pictures = Math.max(most.pictures, e.gfx.cache.size);
    if (loose.length) throw loose.shift();
    if (!w) return;
    most.things = Math.max(most.things, w.actors.length);
    if (w.room.id !== room) { room = w.room.id; did.rooms++; }
    if (w.state.hp <= 0 && !fell) did.falls++;
    fell = w.state.hp <= 0;
    const { x, y } = w.player;
    if (!(x >= -16 && x <= 256 && y >= -16 && y <= 192)) throw new Error(`The hero got out of ${room}, to ${x} ${y}.`);
    if (!(w.state.hp <= w.state.maxHp && w.state.coins >= 0)) throw new Error(`Impossible hearts or coins: ${w.state.hp} ${w.state.coins}`);
  };
  const step = async (n) => { while (n-- > 0) { await t.step(); if (n % 4 === 0) look(); } };
  const save = () => {
    const kept = t.slot.read();
    if (!kept) return;
    const text = JSON.stringify(kept);
    if (text === was) return;
    was = text; did.saves++;
    if (!game.rooms[kept.at.room] || JSON.stringify(upgrade(JSON.parse(text))) !== text) throw new Error(`A save came back different: ${text.slice(0, 300)}`);
  };
  // Lets go of everything, then presses A, and now and then B or a direction, until the hero can walk.
  const back = async () => {
    t.letAll();
    for (let i = 0; i < 1500; i++) {
      if (t.free || t.ended) return;
      await t.tap(['a', 'a', 'a', 'b', 'a', 'down', 'a', 'a', 'start', 'b'][i % 10], 4);
    }
    throw new Error(`Stuck on ${t.top.constructor.name} in ${t.w?.room.id || 'the title'}: ${JSON.stringify(t.snapshot().screens).slice(0, 400)}`);
  };
  try {
    await t.step(5); await back();
    while (t.frame < STINT) {
      for (let i = 0, n = 20 + roll(60); i < n && !t.ended; i++) {
        if (roll(3)) t.letAll();
        t.hold(['up', 'down', 'left', 'right', 'a', 'b', 'a', 'start', 'up', 'down', 'left', 'right'][roll(12)]);
        await step(1 + roll(24));
      }
      save();
      if (t.ended) { did.endings++; t.letAll(); await t.step(120); await t.tap('a', 60); if (t.w) throw new Error('The ending did not lead to the title.'); game.ended = false; await back(); continue; }
      await back();
      if (t.ended || !t.w) continue;
      const now = roll(10), { w } = t;
      if (now < 5) {
        const { room: to, open } = spots[roll(spots.length)], [x, y] = open[roll(open.length)];
        for (let i = 0; i < 4; i++) { const d = gear[roll(gear.length)]; if (d) w.state.items[d.id] = 1 + roll(9); }
        Object.assign(w.state, { hp: w.state.maxHp, coins: roll(100) });
        w.load({ ...game.spots[to], x, y, dir: 'up' });
      } else if (now < 7) { w.state.hp = 0; await step(200); } else if (now < 9) {
        if (roll(4)) { await t.tap('start', 3); if (t.top.page) await t.tap('a', 3); }
        did.loads++; save(); await t.reload(); await t.step(5);
      } else { did['new games']++; game.newGame(); await t.step(5); }
      await back();
    }
    look();
    return { did, most };
  } catch (e) {
    e.message = `STINT=${name}:${seed}, step ${t.frame}: ${e.message}`;
    throw e;
  }
}

const heap = () => { globalThis.gc?.(); return process.memoryUsage().heapUsed / 1048576; };
console.log(`Engine ${VERSION}, node ${process.version}: ${stints} stints of 20 minutes, ${names.join(' and ')}, from seed ${first}.`);
const began = Date.now(), total = {}, top = {}, bad = [], trend = [];
const all = new Map();
for (const n of names) { const files = await gameFiles(n); compile(files); all.set(n, files); }
for (let i = 0; i < stints; i++) {
  const name = names[i % names.length];
  try {
    const { did, most } = await stint(name, all.get(name), first + i);
    for (const k in did) total[k] = (total[k] || 0) + did[k];
    for (const k in most) top[k] = Math.max(top[k] || 0, most[k]);
  } catch (e) { bad.push(e); console.log(`✖ ${only ? e.stack : e.message}`); }
  if ((i + 1) % Math.max(1, Math.floor(stints / 8)) === 0) { trend.push(heap()); console.log(`${((i + 1) * STINT / HOUR).toFixed(1)} hours played, ${trend.at(-1).toFixed(1)} MB in use`); }
}
console.log(`Done in ${Math.round((Date.now() - began) / 1000)} seconds. ${Object.entries(total).map(([k, v]) => `${v} ${k}`).join(', ')}.`);
console.log(`At most at once: ${Object.entries(top).map(([k, v]) => `${v} ${k}`).join(', ')}.`);
console.log(bad.length ? `${bad.length} of ${stints} stints went wrong.` : 'Nothing went wrong.');
process.exit(bad.length ? 1 : 0);
