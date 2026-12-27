// Enemies that fight differently as their health runs down. Each `phase` in the script is a health to start at and what
// changes then. The rules, which the guide has for authors under Enemies:
//   - A phase starts when a blow leaves the enemy with that much health or less. It never goes back to an earlier one.
//   - A blow that carries past several starts them all, one after the other, so no script or helper is skipped.
//   - A blow that beats the enemy outright starts none. One that only drops it (see `finisher`) starts all that are left.
//   - What a phase changes stays changed until a later phase changes it again.
//   - It all lives on the enemy in the room, so a fight that starts over starts with a new enemy, at the beginning.
import { TILE } from './gfx.js';
import { must } from './events.js';

const COLS = 16, ROWS = 12;
// What the behaviors keep track of on an enemy. It means nothing to the next behavior.
const NOTES = 'left rest angle until resting rush calm air hidden next rising sinks up ghost came home back out along way mouth eye open turnAt angry bend x0'.split(' ');
const MOVES = ['start', 'update', 'guard', 'onHurt', 'draw'];

// The tiles that the hero could walk to in this room as it is now, nearest first.
function around(w) {
  const mid = (v, most) => Math.max(0, Math.min(most - 1, Math.floor((v + 8) / TILE)));
  const list = [[mid(w.player.x, COLS), mid(w.player.y, ROWS)]], seen = new Set([list[0].join()]);
  for (const [x, y] of list) for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
    const to = [x + dx, y + dy];
    if (seen.has(to.join()) || w.blocked({ ox: 2, oy: 3, w: 12, h: 12, x: x * TILE, y: y * TILE, enemy: true }, to[0] * TILE, to[1] * TILE)) continue;
    seen.add(to.join()); list.push(to);
  }
  return list;
}

// Brings in helpers where the hero can get at them, but not right on top of the hero or each other.
function call(a, w, { type, count }) {
  const spots = around(w).slice(1), taken = [];
  const room = ([x, y]) => Math.min(Math.hypot(x * TILE - w.player.x, y * TILE - w.player.y), 64) + Math.min(...taken.map(([c, d]) => Math.hypot(x - c, y - d) * TILE), 64) - Math.hypot(x * TILE - a.x, y * TILE - a.y) / 100;
  for (let i = 0; i < count; i++) {
    const spot = spots.reduce((best, s) => (!best || room(s) > room(best) ? s : best), null) || [a.x / TILE, a.y / TILE];
    taken.push(spot);
    const h = w.spawn({ type, x: spot[0], y: spot[1], origin: a.origin, caller: a });
    h.inv = 20;
    w.spawn({ type: 'puff', px: h.x, py: h.y });
  }
}

// Changes how it moves. It starts afresh from where it stands.
function change(a, w, moves) {
  for (const k of NOTES) delete a[k];
  for (const k of MOVES) a[k] = moves[k];
  a.heavy = moves.heavy; a.z = 0;
  // Something that flew over a wall may have to walk from here.
  if (w.blocked(a, a.x, a.y)) {
    const far = ([x, y]) => Math.hypot(x * TILE - a.x, y * TILE - a.y);
    const spot = around(w).filter(([x, y]) => !w.blocked(a, x * TILE, y * TILE)).sort((p, q) => far(p) - far(q))[0];
    if (spot) [a.x, a.y] = spot.map((v) => v * TILE);
  }
  a.start?.(w);
}

// Starts every phase that its health has come down to.
export function advance(a, w) {
  while (a.phases && a.hp <= a.phases[a.phase || 0]?.at) {
    const { set, moves, summons, script } = a.phases[a.phase || 0];
    a.phase = (a.phase || 0) + 1;
    Object.assign(a, set);
    if (moves) change(a, w, moves);
    if (set.exposed) a.shutAt = a.t;
    if (set.pal || set.exposed !== undefined) paint(a);
    if (summons) call(a, w, summons);
    if (script) w.queue.push(must(() => script(w, a)));
  }
}

// ---- `exposed`: a time when it can be hurt, between times when it can't ----
export const covered = (a) => !!a.exposed && (a.t - (a.shutAt || 0)) % (a.exposed.open + a.exposed.shut) < a.exposed.shut;
// It flashes while it can be hurt.
export function paint(a) { a.pal = a.exposed && !covered(a) && a.t % 16 < 8 ? 'flash' : a.skin; }

// Whether anything that an enemy called for help is still up.
export const helped = (a, w) => w.actors.some((o) => o.caller === a && !o.dead);
