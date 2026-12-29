// A player for tests. It looks at the rooms, works out a way through them, and gets there by pressing buttons, like anyone else.
// It never changes anything in the world itself, so whatever it does can be recorded and played again.
import { TILE } from '../../engine/gfx.js';
import { DIRS } from '../../engine/input.js';
import { COLS, ROWS } from '../../engine/world.js';
import { roomKey } from '../../engine/saves.js';

const FIXED = ['npc', 'sign', 'chest', 'lock', 'crack', 'block', 'statue', 'bush'];
const mid = (a) => [a.x + a.ox + a.w / 2, a.y + a.oy + a.h / 2];

export function pilot(t) {
  const { game } = t, here = () => mid(t.w.player).map((v) => Math.floor(v / TILE));

  // Which tiles of a room can be stood on, and where its ways down lead.
  function look(id) {
    const { w } = t, room = game.rooms[id], live = w.room === room, art = w.artOf(room), shut = new Set(), flag = (k) => w.flag(`${roomKey(id)}/${k}`);
    const block = (x, y, wide) => { shut.add(`${x},${y}`); if (wide) shut.add(`${x + 1},${y}`); };
    if (live) { for (const a of w.actors) if (a.solid && !a.dead && !a.enemy) { block(Math.round(a.x / TILE), Math.round(a.y / TILE), a.w > TILE); if (a.sliding) block(Math.round(a.x / TILE + a.sliding.dx / 2), Math.round(a.y / TILE + a.sliding.dy / 2)); } }
    else for (const s of room.actors) if (FIXED.includes(s.type) && !flag(`${s.mark}/gone`) && !(s.when && !s.when(w.state)) && !(s.appears && !flag(s.appears))) block(s.x, s.y, s.wide);
    return {
      open: (x, y) => { const tile = room.tiles[art[y]?.[x]]; return !!tile && !tile.solid && !shut.has(`${x},${y}`); },
      warp: (x, y) => room.warps?.find((v) => v.x === x && v.y === y && (!v.when || v.when(w.state)))?.to,
    };
  }

  // The shortest way to a tile that passes the test, as a list of { room, x, y, dir }, or null. `dir` is how to get there.
  function way(test) {
    const { w } = t, seen = new Set(), looks = {}, [x, y] = here();
    const list = [{ room: w.room.id, x, y, from: null }];
    seen.add(`${w.room.id} ${x},${y}`);
    for (const n of list) {
      if (test(n)) { const path = []; for (let k = n; k; k = k.from) path.unshift(k); return path; }
      const add = (room, tx, ty, dir) => {
        const key = `${room} ${tx},${ty}`;
        if (!room || seen.has(key) || !(looks[room] ||= look(room)).open(tx, ty)) return;
        seen.add(key); list.push({ room, x: tx, y: ty, dir, from: n });
      };
      const down = n.from && (looks[n.room] ||= look(n.room)).warp(n.x, n.y);
      if (down) { add(game.maps[down.map].rooms[down.ry || 0][down.rx || 0], down.x, down.y, 'warp'); continue; }
      const { map, rx, ry } = game.spots[n.room];
      for (const d in DIRS) {
        const tx = n.x + DIRS[d][0], ty = n.y + DIRS[d][1];
        if (tx >= 0 && ty >= 0 && tx < COLS && ty < ROWS) add(n.room, tx, ty, d);
        else add(game.maps[map].rooms[ry + Math.floor(ty / ROWS)]?.[rx + Math.floor(tx / COLS)], (tx + COLS) % COLS, (ty + ROWS) % ROWS, d);
      }
    }
    return null;
  }

  const only = (b) => { for (const d in DIRS) if (d !== b) t.let(d); if (b) t.hold(b); };
  const foes = () => t.w.foes().filter((a) => !a.hidden);
  const near = (r) => { const [x, y] = mid(t.w.player); return foes().map((a) => { const [ax, ay] = mid(a); return { a, dx: ax - x, dy: ay - y, far: Math.hypot(ax - x, ay - y) }; }).filter((f) => f.far < r).sort((a, b) => a.far - b.far)[0]; };
  const facing = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down'));

  // One step along a path: line up with the middle of the row or column, then walk.
  async function follow(path) {
    const next = path[1], p = t.w.player, [x, y] = mid(p);
    if (next.dir === 'warp') { only('down'); await t.step(); return; } // step off and on again
    const cx = path[0].x * TILE + 8, cy = path[0].y * TILE + 9, across = DIRS[next.dir][0] ? cy - y : cx - x;
    if (Math.abs(across) > 2) only(DIRS[next.dir][0] ? (across < 0 ? 'up' : 'down') : (across < 0 ? 'left' : 'right')); else only(next.dir);
    await t.step();
  }
  // Swings at whatever has come within reach. Says whether it did.
  async function swat(r = 24) {
    const f = near(r), p = t.w.player;
    if (!f || p.swing || p.knock || !p.weapon()) return false;
    only(facing(f.dx, f.dy)); await t.step(); only(null);
    await t.tap('a');
    return true;
  }

  const me = {
    here, way, near, foes, only, swat,
    // Walks to a tile that passes the test, hitting what gets in the way and carrying on after a fall.
    async go(test, what = 'there') {
      for (let i = 0; i < 20000; i++) {
        if (!t.free) { await t.talk(); continue; }
        const path = way(test);
        if (!path) throw new Error(`There is no way from ${t.w.room.id} ${here()} to ${what}.`);
        if (path.length === 1) { only(null); return; }
        if (i % 3 || !await swat()) await follow(path);
      }
      throw new Error(`It took too long to get ${what}.`);
    },
    to: (room, x, y) => me.go((n) => n.room === room && (x === undefined || (n.x === x && n.y === y)), `to ${room} ${x ?? ''} ${y ?? ''}`),
    // Stands squarely on the tile, then turns towards what is on the next one.
    async face(room, x, y, dir) {
      await me.to(room, x, y);
      for (let i = 0; i < 40; i++) {
        const [px, py] = mid(t.w.player), dx = x * TILE + 8 - px, dy = y * TILE + 9 - py;
        if (Math.abs(dx) > 1) only(dx < 0 ? 'left' : 'right'); else if (Math.abs(dy) > 1) only(dy < 0 ? 'up' : 'down'); else break;
        await t.step();
      }
      only(dir); await t.step(2); only(null);
    },
    // Goes up to something in a room and presses A, then hears it out.
    async use(room, x, y) {
      const path = await me.beside(room, x, y);
      await me.face(room, path.x, path.y, path.dir);
      await t.tap('a'); await t.talk();
    },
    // The nearest open tile next to one, and the way to face from there.
    async beside(room, x, y) {
      for (;;) {
        const path = t.free && way((n) => n.room === room && Math.abs(n.x - x) + Math.abs(n.y - y) === 1);
        if (path) { const n = path.at(-1); return { x: n.x, y: n.y, dir: facing(x - n.x, y - n.y) }; }
        if (t.free) throw new Error(`Nobody can get next to ${room} ${x} ${y}.`);
        await t.talk();
      }
    },
    // Beats everything in the room the hero is in, or gives up when they fall and wake somewhere else.
    async clear() {
      const room = t.w.room.id;
      for (let i = 0; i < 20000; i++) {
        if (!t.free) { await t.talk(); continue; }
        if (t.w.room.id !== room) return false;
        if (!foes().length && !t.w.foes().length) { only(null); return true; }
        if (await swat(26)) continue;
        const f = near(999);
        if (!f) { only(null); await t.step(); continue; }
        const [fx, fy] = mid(f.a).map((v) => Math.floor(v / TILE));
        const path = way((n) => n.room === room && Math.abs(n.x - fx) + Math.abs(n.y - fy) <= 1);
        if (path?.length > 1) await follow(path); else { only(facing(f.dx, f.dy)); await t.step(); }
      }
      throw new Error(`${room} was never cleared.`);
    },
    // Leans on a block from the tile behind it until it has slid one tile.
    async shove(room, x, y, dir) {
      const [dx, dy] = DIRS[dir], block = t.w.actors.find((a) => a.type === 'block' && a.x === x * TILE && a.y === y * TILE);
      if (!block) throw new Error(`There is no block at ${room} ${x} ${y}.`);
      await me.face(room, x - dx, y - dy, dir);
      t.hold(dir); await t.until(() => block.sliding, 120, `the block at ${x} ${y} moving ${dir}`);
      t.let(dir); await t.until(() => !block.sliding);
    },
    // Gets away from a spot, whichever way there is most room.
    async flee(x, y, steps, stop = () => false) {
      for (let i = 0; i < steps && t.free && !stop(); i++) {
        const p = t.w.player, [px, py] = mid(p);
        const far = (d, n) => (t.w.blocked(p, p.x + DIRS[d][0] * n, p.y + DIRS[d][1] * n) ? -1 : Math.hypot(px + DIRS[d][0] * n - x, py + DIRS[d][1] * n - y));
        const best = Object.keys(DIRS).sort((a, b) => far(b, 8) - far(a, 8))[0];
        only(far(best, 8) > Math.hypot(px - x, py - y) ? best : null);
        await t.step();
      }
      only(null);
    },
  };
  return me;
}
