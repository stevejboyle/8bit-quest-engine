// Someone leaning on the buttons at random, with every tool there is, in every room of the Workshop. Nothing may break,
// every step must be drawable, and the same buttons must give the same game. FIRST=1000 tries other buttons.
import { gameFiles } from '../../scripts/files.mjs';
import { compile } from '../../quest/compile.js';
import { playTest } from '../play/harness.mjs';

const files = await gameFiles('workshop'), first = +(process.env.FIRST || 2);
const { game } = compile(files), items = Object.fromEntries(Object.values(game.items).filter((d) => d.equip || ['sword', 'shield', 'raft', 'ladder', 'glove'].includes(d.kind)).map((d) => [d.id, 9]));
const open = (room) => { const spots = []; room.art.forEach((row, y) => [...row].forEach((ch, x) => { if (!game.tiles[ch].solid && !room.actors.some((a) => a.x === x && a.y === y)) spots.push([x, y]); })); return spots[spots.length >> 1]; };
Object.entries(game.rooms).forEach(([room, def], n) => {
  if (!game.spots[room] || !open(def)) return;
  const [x, y] = open(def), seed = first + n;
  playTest(`random buttons do no harm in ${room}`, { files, seed, draw: true, start: { room, x, y, hp: 40, maxHp: 40, coins: 50, items, equipped: Object.keys(items).find((id) => game.items[id].equip) } }, async (t) => {
    let r = seed * 7919;
    const roll = (k) => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 16) % k; };
    for (let i = 0; i < 250; i++) {
      const b = ['up', 'down', 'left', 'right', 'a', 'b', 'a', 'start'][roll(8)];
      if (roll(3)) t.letAll();
      t.hold(b); await t.step(1 + roll(16));
      if (t.w && (t.w.player.x < -16 || t.w.player.x > 256 || t.w.player.y < -16 || t.w.player.y > 192)) throw new Error('The hero got out of the room.');
    }
  });
});
