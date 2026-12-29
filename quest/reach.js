// Works out what a player could ever get to, from the script alone: which rooms, which prizes, and whether the ending.
//
// It plays nothing. It starts where the hero starts and keeps adding whatever that opens up, until nothing more is added:
// tiles to stand on, things to own, values a name could have. Nothing is ever taken away again, so what is left out of
// that can't be had in any order. It goes over the game twice:
//   - "may": anything it can't work out is taken as possible. What is still out of reach is out of reach for certain.
//   - "sure": anything it can't work out is taken as impossible. What only the first finds, it can't tell about.
// Small keys and coins are different, because spending them on one thing can mean going without another. See `spend`.
//
// It takes for granted that the player wins any fight they have a weapon for, and solves block puzzles and mazes.
import { parseExpr } from './parse.js';
import { tilePatch } from './commands.js';
import { behaviors } from '../engine/behaviors.js';
import { tools } from '../engine/tools.js';
import { DIRS } from '../engine/input.js';

const COLS = 16, ROWS = 12, SIZE = COLS * ROWS, ALL = Infinity;
const SOLID = ['npc', 'sign', 'chest', 'lock', 'crack', 'block', 'statue', 'bush', 'oneway', 'shutter'];
const REPEATS = ['enter', 'step', 'hour', 'night', 'day', 'weather', 'loop', 'flute']; // the rest happen once in a room
const PASSING = ['coins', 'key', 'heart', 'heal', 'freeze', 'map', 'compass']; // picked up, but never among the belongings
const MOST = 150; // orders of opening locked doors to try before giving up on being exact

// ---- values ----
// A condition is worked out as how sure it is that it could be true, and that it could be false: 0 never, 1 can't tell, 2 yes.
// A number is every value it could have, as a set or as a lowest and highest. `sure` is false if that is a guess.
const some = (values, sure = true) => ({ set: new Set(values), lo: Math.min(...values), hi: Math.max(...values), sure });
const span = (lo, hi, sure = true) => (Number.isFinite(lo) && Number.isFinite(hi) && hi - lo < 40 && lo % 1 === 0 ? some(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), sure) : { set: null, lo, hi, sure });
const ANY = span(-ALL, ALL, false);
const COMPARE = { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '==': (a, b) => a === b, '=': (a, b) => a === b, '!=': (a, b) => a !== b };
const SUMS = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => (b ? Math.floor(a / b) : 0), '%': (a, b) => (b ? a % b : 0) };

const holds = (v) => { const s = v.sure ? 2 : 1; return v.set ? [[...v.set].some((x) => x) ? s : 0, v.set.has(0) ? s : 0] : [v.lo || v.hi ? s : 0, v.lo <= 0 && v.hi >= 0 ? s : 0]; };
function compared(op, a, b) {
  const f = COMPARE[op], s = a.sure && b.sure ? 2 : 1;
  if (a.set && b.set) { let t = 0, n = 0; for (const x of a.set) for (const y of b.set) if (f(x, y)) t = s; else n = s; return [t, n]; }
  if (op === '!=') return compared('==', a, b).reverse();
  if (op === '==' || op === '=') return [a.lo <= b.hi && b.lo <= a.hi ? s : 0, s];
  const t = op[0] === '<' ? f(a.lo, b.hi) : f(a.hi, b.lo), n = op[0] === '<' ? !f(a.hi, b.lo) : !f(a.lo, b.hi);
  return [t ? s : 0, n ? s : 0];
}
function reckoned(op, a, b) {
  const sure = a.sure && b.sure;
  if (a.set && b.set && a.set.size * b.set.size <= 900) { const out = new Set(); for (const x of a.set) for (const y of b.set) out.add(SUMS[op](x, y)); if (out.size <= 60) return some([...out], sure); }
  if (op === '+') return span(a.lo + b.lo, a.hi + b.hi, sure);
  if (op === '-') return span(a.lo - b.hi, a.hi - b.lo, sure);
  return ANY;
}

// ---- the game, laid out for looking things up ----
function layOut({ game, source, blocks }) {
  const rooms = Object.keys(game.spots), index = Object.fromEntries(rooms.map((id, i) => [id, i]));
  const at = (id, x, y) => index[id] * SIZE + y * COLS + x;
  const node = (to) => at(game.maps[to.map].rooms[to.ry || 0][to.rx || 0], to.x, to.y);
  const trees = new Map(); // each condition is read once
  const tree = (toks, n) => { if (!trees.has(toks)) trees.set(toks, parseExpr(toks, n.at, { items: [], vars: [], game, max: (id) => game.items[id].max }).tree); return trees.get(toks); };
  const under = (n) => (n ? n.children : []);
  const m = { game, rooms, index, at, node, tree, source, blocks, actors: [], cells: [], events: [], twin: new Map(), landings: new Set(), kinds: {}, wipes: new Set(), spent: new Set(), skies: new Set(), raised: new Set() };
  for (const id in game.items) (m.kinds[game.items[id].kind] ||= []).push(id);
  m.ring = (r) => game.maps[game.spots[rooms[r]].map].dungeon;
  m.nameOf = (r) => rooms[r];
  m.scene = (id) => under(blocks.scene.get(id));
  m.onUse = Object.fromEntries([...blocks.item].map(([id, n]) => [id, n.children.find((c) => c.tokens[0]?.word === 'on')]).filter(([, n]) => n));
  m.onEnd = Object.fromEntries([...blocks.enemy].map(([id, n]) => [id, n.children.filter((c) => c.tokens[0]?.word === 'on')]));
  m.phases = Object.fromEntries([...blocks.enemy].map(([id, n]) => [id, n.children.filter((c) => c.tokens[0]?.word === 'phase')]));
  m.begin = blocks.game.children.find((c) => c.tokens[0]?.word === 'begin');
  const start = game.start();
  m.start = node(start); m.landings.add(m.start);
  rooms.forEach((id, r) => {
    const room = game.rooms[id];
    m.actors[r] = room.actors.map((a) => ({ a, r, key: `${id}/${a.mark}`, n: source.get(a), script: source.get(a).children, cells: a.wide ? [[a.x, a.y], [a.x + 1, a.y]] : [[a.x, a.y]] }));
    m.cells[r] = new Map();
    for (const t of m.actors[r]) if (SOLID.includes(t.a.type)) for (const [x, y] of t.cells) { const k = y * COLS + x; if (!m.cells[r].has(k)) m.cells[r].set(k, []); m.cells[r].get(k).push(t); }
    m.events[r] = room.events.map((e) => ({ e, r, key: `${id}/${e.mark}`, n: source.get(e) }));
    for (const w of room.warps) m.landings.add(node(w.to));
    for (const a of room.actors) if (a.type === 'stairs') m.landings.add(node(a.to()));
  });
  // The other half of a door between two rooms.
  m.actors.forEach((list, r) => list.forEach((t) => {
    const { type, x, y } = t.a, { map, rx, ry } = game.spots[rooms[r]];
    if (type !== 'lock' && type !== 'crack') return;
    for (const [dx, dy] of [[x === 0 ? -1 : x === COLS - 1 ? 1 : 0, 0], [0, y === 0 ? -1 : y === ROWS - 1 ? 1 : 0]]) {
      const next = (dx || dy) && game.maps[map].rooms[ry + dy]?.[rx + dx];
      const other = next && m.actors[index[next]].find((o) => o.a.type === type && o.a.x === (dx ? COLS - 1 - x : x) && o.a.y === (dy ? ROWS - 1 - y : y));
      if (other) m.twin.set(t.key, other);
    }
  }));
  // What any script in the game does that can undo something, or that counts everywhere.
  const visit = (list) => { for (const n of list) {
    const [w, a, b] = n.tokens, word = w?.word;
    if (word === 'clear' && a?.word) m.wipes.add(`var:${a.word}`);
    if (word === 'set') { const plain = n.tokens.length === 2 && !a.key, v = !plain && value(n, tree); if (!plain && !(v[0] === 'num' && v[1])) m.wipes.add(`var:${a.word ?? a.key}`); }
    if (word === 'take') m.wipes.add(`item:${a.word}`);
    if (word === 'quest' && b?.word === 'done') m.wipes.add(`quest:${a.word} open`);
    if (word === 'raise') m.raised.add(a.word);
    if (word === 'weather' && a.word !== 'back') m.skies.add(a.word);
    if (word === 'warp') { const t = n.tokens.slice(1).map((t) => t.word); if (index[t[0]] !== undefined && /^\d+$/.test(t[1] ?? '')) m.landings.add(at(t[0], +t[1], +t[2])); }
    visit(n.children);
  } };
  for (const kind of ['room', 'scene', 'item', 'enemy']) visit([...blocks[kind].values()].flatMap((n) => n.children));
  if (m.begin) visit(m.begin.children);
  for (const d of Object.values(game.items)) { if (d.ammo) m.wipes.add(`item:${d.ammo}`); if (d.counted) m.wipes.add(`item:${d.id}`); }
  for (const e of Object.values(game.enemies)) if (typeof e.swallows === 'string') m.wipes.add(`item:${e.swallows}`);
  return m;
}
// The value given in `set NAME = VALUE`.
function value(n, tree) { const [, a, ...rest] = n.tokens; n.worth ||= a.key ? [{ word: a.value }, ...rest] : rest.slice(1); return tree(n.worth, n); }

// ---- one look at the game ----
// `mode` is 'may', 'sure', or 'all', which takes every obstacle as open to find where things come from.
// `without` is an item to pass over. `shut` is a set of locks and things on sale to leave alone, and
// `walled` a lock that holds from outside its room too. `ring` is a dungeon whose keys are
// counted one by one, in which only the doors in `opened` may be unlocked. Other doors open if there is any key at all.
class Look {
  constructor(m, mode, { without = null, shut = null, walled = null, ring = null, opened = new Set() } = {}) {
    Object.assign(this, { m, mode, need: mode === 'sure' ? 2 : 1, without, shut, walled, ring, opened });
    this.nodes = new Set(); this.src = new Map(); this.vars = new Map(); this.facts = new Set(); this.gone = new Set(); this.terrain = new Map();
    this.spawned = new Map(); this.queued = new Set(); this.goal = new Set(); this.doors = new Map(); this.jumps = new Map(); this.odd = new Map(); this.changed = false;
  }
  // The same look, ready to go further with another door open.
  further(opened) {
    const l = new Look(this.m, this.mode, { without: this.without, shut: this.shut, walled: this.walled, ring: this.ring, opened });
    l.nodes = new Set(this.nodes); l.facts = new Set(this.facts); l.gone = new Set(this.gone); l.queued = new Set(this.queued); l.goal = new Set(this.goal); l.odd = new Map(this.odd);
    for (const [k, v] of this.src) l.src.set(k, new Map(v));
    for (const [k, v] of this.vars) l.vars.set(k, new Set(v));
    for (const [k, v] of this.terrain) l.terrain.set(k, new Set(v));
    for (const [k, v] of this.spawned) l.spawned.set(k, new Set(v));
    for (const [k, v] of this.jumps) l.jumps.set(k, new Map(v));
    return l;
  }
  run() {
    if (!this.nodes.size) {
      if (this.mode === 'all') this.m.rooms.forEach((_, r) => { for (let c = 0; c < SIZE; c++) if (this.cell(r, c % COLS, Math.floor(c / COLS)) !== false) this.nodes.add(r * SIZE + c); });
      else this.nodes.add(this.m.start);
    }
    let pass = 0;
    do { this.changed = false; this.grid = []; this.walk(); this.grid = []; this.ways = null; this.happen(); } while (this.changed && ++pass < 500);
    this.grid = [];
    return this;
  }
  add(set, x) { if (!set.has(x)) { set.add(x); this.changed = true; } }
  has(fact) { return this.mode === 'all' || this.facts.has(fact); }

  // ---- what could be true ----
  // How many of something the hero could have had by now, all told.
  total(key) { let n = 0; for (const s of this.src.get(key)?.values() || []) n += s.n; return n; }
  owned(id) {
    const d = this.m.game.items[id];
    if (PASSING.includes(d.kind)) return 0;
    const n = this.total(`item:${id}`);
    return d.max && !this.m.raised.has(id) ? Math.min(n, d.max) : n;
  }
  coins() { let n = 0; for (const id of this.m.kinds.coins || []) n += this.total(`item:${id}`); return n; }
  purse() { const caps = (this.m.kinds.coins || []).map((id) => this.m.game.items[id].max || ALL); return caps.length ? Math.max(...caps) : 0; }
  keys(ring) { return this.total(`keys:${ring}`); }
  own(kind) { return (this.m.kinds[kind] || []).filter((id) => this.owned(id)); }
  number(t, r) {
    const [op, a, b] = t;
    if (op === 'num') return some([a]);
    if (op === 'neg') { const v = this.number(a, r); return v.set ? some([...v.set].map((x) => -x), v.sure) : span(-v.hi, -v.lo, v.sure); }
    if (op === 'count') return span(0, this.owned(a));
    if (op === 'random') { const v = this.number(a, r); return span(1, Math.max(1, v.hi), v.sure); }
    if (op === 'built') {
      if (a === 'coins') return span(0, Math.min(this.coins(), this.purse()));
      if (a === 'keys') return span(0, r === null ? Math.max(0, ...[...this.src.keys()].filter((k) => k.startsWith('keys:')).map((k) => this.total(k))) : this.keys(this.m.ring(r)));
      if (a === 'true' || a === 'false') return some([+(a === 'true')]);
      let hearts = 0; for (const id of this.m.kinds.heart || []) hearts += 2 * this.total(`item:${id}`);
      return a === 'max_health' ? span(6, 6 + hearts) : span(1, 6 + hearts);
    }
    if (op === 'clock') return a === 'hour' ? span(0, 23) : a === 'day' ? span(1, ALL) : some([0, 1]);
    if (op === 'left') return this.queued.size ? span(0, ALL) : some([0]);
    if (op === 'var') return this.variable(a);
    if (op in SUMS) return reckoned(op, this.number(a, r), this.number(b, r));
    const [yes, no] = this.truth(t, r);
    return some([...(no ? [0] : []), ...(yes ? [1] : [])], yes !== 1 && no !== 1);
  }
  variable(name) {
    const set = this.vars.get(name) || new Set();
    if (set.has('any')) return ANY;
    const known = some([0, ...set]), more = this.total(`more:${name}`), less = this.total(`less:${name}`);
    return more || less ? span(known.lo - less, known.hi + more) : known;
  }
  // Gives [could be true, could be false].
  truth(t, r) {
    const [op, a, b] = t;
    if (op === 'and') { const x = this.truth(a, r), y = this.truth(b, r); return [Math.min(x[0], y[0]), Math.max(x[1], y[1])]; }
    if (op === 'or') { const x = this.truth(a, r), y = this.truth(b, r); return [Math.max(x[0], y[0]), Math.min(x[1], y[1])]; }
    if (op === 'not') return [...this.truth(a, r)].reverse();
    if (op === 'has') return [this.owned(a) ? 2 : 0, 2];
    if (op === 'full') { const max = this.m.game.items[a].max; return [max && this.total(`item:${a}`) >= max ? (this.m.raised.has(a) ? 1 : 2) : 0, 2]; }
    if (op === 'quest') return [this.facts.has(`quest:${a} ${b}`) ? 2 : 0, 2];
    if (op === 'clue') return [this.facts.has(`clue:${a}`) ? 2 : 0, 2];
    if (op === 'weather') {
      const maps = b ? [this.m.game.maps[b]] : Object.values(this.m.game.maps);
      return [this.m.skies.has(a) || maps.some((x) => (x.weather || [['clear']]).some(([k]) => k === a)) ? 2 : 0, 2];
    }
    if (op in COMPARE) return compared(op, this.number(a, r), this.number(b, r));
    return holds(this.number(t, r));
  }
  // Whether a condition could be met. One that can't be worked out is noted, so the report can point at it.
  can(t, want, r, n) {
    if (this.mode === 'all' || !t) return this.mode === 'all' || want;
    const v = this.truth(t, r)[want ? 0 : 1];
    if (v === 1 && n) this.odd.set(n, t);
    return v >= this.need;
  }

  // ---- standing and walking ----
  chars(r, x, y) { return this.terrain.size ? this.terrain.get(`${r} ${x},${y}`) : undefined; }
  // Whether the tile there could ever be like that: as drawn, or as a script has changed it.
  tile(r, x, y, test) {
    const { game, rooms } = this.m, { tiles, art } = game.rooms[rooms[r]], base = tiles[art[y]?.[x]];
    if (base && test(base)) return true;
    for (const ch of this.chars(r, x, y) || []) if (test(tiles[ch])) return true;
    return false;
  }
  // Whether something from the script could be there, and whether it could be missing.
  here(t) { return this.can(t.a.when?.tree, true, t.r, t.n) && (!t.a.appears || this.has(`${this.m.rooms[t.r]}/${t.a.appears}`)); }
  away(t) { return this.gone.has(t.key) || !!t.a.appears || (!!t.a.when && this.can(t.a.when.tree, false, t.r, t.n)); }
  pushes(t) { return (!t.a.heavy || this.own('glove').length > 0) && (!t.a.after || this.has(`${this.m.rooms[t.r]}/${t.a.after}`)); }
  // What keeps the hero off a tile: null for nothing, false for a wall, or a list of things in the way.
  cell(r, x, y) {
    const g = this.grid?.[r] || (this.grid ? (this.grid[r] = []) : []), k = y * COLS + x;
    if (g[k] !== undefined) return g[k];
    const stops = [];
    if (!this.tile(r, x, y, (t) => !t.solid)) { if (this.opens?.has(`${r} ${x},${y}`)) stops.push({ kind: 'ground', r, x, y }); else return g[k] = false; }
    for (const t of this.m.cells[r].get(k) || []) {
      const { type } = t.a;
      if (type === 'oneway' || type === 'shutter' || this.mode === 'all' || this.away(t)) continue;
      if (type === 'npc' ? t.a.roam || this.facts.has(`moved:${t.key}`) : type === 'block' ? this.pushes(t) : type === 'statue' && t.a.wakes) continue;
      stops.push({ kind: 'thing', t });
    }
    return g[k] = stops.length ? stops : null;
  }
  gates(r, x, y, dir, from) {
    const stops = [];
    for (const t of this.m.cells[r].get(y * COLS + x) || []) if (!this.away(t) && this.mode !== 'all') {
      if (t.a.type === 'oneway' && t.a.dir !== dir) return false;
      // Bars are up as the hero comes in, and drop once they step off. Coming from outside is the way past them.
      if (t.a.type === 'shutter' && from !== 'outside' && !this.has(`${this.m.rooms[r]}/${t.a.opens}`) && !(dir === 'down' && this.m.landings.has((r * SIZE) + (y - 1) * COLS + x))) stops.push({ kind: 'thing', t });
    }
    return stops;
  }
  // Every step from a tile, as [tile, what is in the way or null]. Walls aren't listed.
  steps(node) {
    const known = this.mode !== 'all' && this.m.plain?.get(node);
    if (known) return known;
    const { m } = this, { game, rooms } = m, r = Math.floor(node / SIZE), x = node % COLS, y = Math.floor((node % SIZE) / COLS), room = game.rooms[rooms[r]], out = [];
    let stay = true;
    for (const w of room.warps) if (w.x === x && w.y === y) {
      const go = this.can(w.when?.tree, true, r, w.node);
      out.push([m.node(w.to), go ? null : [{ kind: 'when', tree: w.when.tree, n: w.node, r }], w.node]);
      if (go && !(w.when && this.can(w.when.tree, false, r, w.node))) stay = false;
    }
    for (const t of m.actors[r]) if (t.a.type === 'stairs' && t.a.x === x && t.a.y === y) out.push([m.node(t.a.to()), this.mode === 'all' || this.here(t) ? null : [{ kind: 'thing', t }], t.n]);
    if (!stay && !m.landings.has(node)) return out; // a warp takes whoever steps on it, unless they came out of it
    const here = (p) => this.tile(r, x, y, p), afloat = here((t) => t.gap) && !here((t) => !t.solid);
    if (!here((t) => !t.solid) && !afloat && this.mode !== 'all') return out;
    for (const dir in DIRS) {
      const [dx, dy] = DIRS[dir], tx = x + dx, ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) { const to = this.next(r, dir, x, y); if (to) out.push(to); continue; }
      const stops = this.cell(r, tx, ty), gates = this.gates(r, tx, ty, dir);
      if (gates && stops !== false) out.push([r * SIZE + ty * COLS + tx, stops || gates.length ? [...(stops || []), ...gates] : null]);
      if (this.tile(r, tx, ty, (t) => t.gap && t.solid)) {
        const fx = tx + dx, fy = ty + dy;
        if (!afloat && fx >= 0 && fy >= 0 && fx < COLS && fy < ROWS && this.tile(r, fx, fy, (t) => !t.solid)) out.push([r * SIZE + ty * COLS + tx, this.lacks('ladder', r, tx, ty)]);
        if (here((t) => t.dock) && this.tile(r, tx, ty, (t) => t.water)) { const land = this.sail(r, tx, ty, dx, dy); if (land !== null) out.push([land, this.lacks('raft', r, tx, ty)]); }
      }
    }
    return out;
  }
  // Most tiles are bare floor among bare floor and walls, where nothing ever changes. Their steps are worked out only once.
  // Needs every tile that a script could change, by the same names as `terrain`.
  static plain(m, changing) {
    m.plain = null;
    const look = new Look(m, 'may'), plain = new Map(), busy = (r, x, y) => x < 0 || y < 0 || x >= COLS || y >= ROWS || m.cells[r].has(y * COLS + x) || changing.has(`${r} ${x},${y}`) || look.tile(r, x, y, (t) => t.gap || t.dock);
    m.rooms.forEach((id, r) => {
      look.grid = [];
      const doors = new Set([...m.game.rooms[id].warps, ...m.game.rooms[id].actors.filter((a) => a.type === 'stairs')].map((w) => `${w.x},${w.y}`));
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
        if (!doors.has(`${x},${y}`) && ![[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => busy(r, x + dx, y + dy))) plain.set(m.at(id, x, y), look.steps(m.at(id, x, y)));
      }
    });
    m.plain = plain;
  }
  lacks(kind, r, x, y) { return this.mode === 'all' || this.own(kind).length ? null : [{ kind: 'gap', what: kind, r, x, y }]; }
  // Off the edge of the room.
  next(r, dir, x, y) {
    const { game, rooms, index } = this.m, room = game.rooms[rooms[r]], [dx, dy] = DIRS[dir], { map, rx, ry } = game.spots[rooms[r]];
    const ex = (x + dx + COLS) % COLS, ey = (y + dy + ROWS) % ROWS;
    if (room.maze && dir !== room.exit && dir !== room.maze.at(-1)) return [r * SIZE + ey * COLS + ex, null];
    const id = game.maps[map].rooms[ry + dy]?.[rx + dx];
    if (!id) return null;
    // Coming in from outside, the hero lands on top of whatever stands there, and can walk on. Only a one-way gate holds them back.
    const n = index[id], stops = this.cell(n, ex, ey);
    if (stops === false || !this.gates(n, ex, ey, dir, 'outside')) return null;
    const held = stops?.filter((s) => s.kind === 'ground' || s.t.key === this.walled) || [];
    return [n * SIZE + ey * COLS + ex, held.length ? held : null];
  }
  // Where a raft comes ashore, or null if it won't set off, for want of land to walk on.
  sail(r, x, y, dx, dy) {
    const { game, rooms, index } = this.m;
    for (let i = 0; i < 400; i++) {
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) {
        const { map, rx, ry } = game.spots[rooms[r]], id = game.maps[map].rooms[ry + dy]?.[rx + dx];
        if (!id) return null;
        r = index[id]; x = (x + COLS) % COLS; y = (y + ROWS) % ROWS;
      }
      if (this.tile(r, x, y, (t) => !t.water)) return this.tile(r, x, y, (t) => !t.water && !t.solid) ? r * SIZE + y * COLS + x : null;
      x += dx; y += dy;
    }
    return null;
  }
  // Follows every step that is open now. Plain floor that has been walked before leads nowhere new.
  walk() {
    this.byRoom ||= new Map(); this.walked ||= new Set();
    const { plain } = this.m, list = [];
    for (const n of this.nodes) if (!this.walked.has(n)) list.push(n);
    for (const n of list) {
      if (!this.placed?.has(n)) { (this.placed ||= new Set()).add(n); const r = Math.floor(n / SIZE); if (!this.byRoom.has(r)) this.byRoom.set(r, []); this.byRoom.get(r).push(n); }
      if (plain?.has(n)) this.walked.add(n);
      for (const [to, stops] of this.steps(n)) if (!stops && !this.nodes.has(to)) { this.nodes.add(to); this.changed = true; list.push(to); }
    }
  }

  // ---- what happens there ----
  // The tiles within reach of something that the hero can stand on.
  near(t) {
    const out = new Set(), far = t.a.roam ? t.a.roam + 1 : 1, corners = t.a.roam || t.a.type === 'crack';
    for (const [x, y] of t.cells) for (let ty = Math.max(0, y - far); ty <= Math.min(ROWS - 1, y + far); ty++) for (let tx = Math.max(0, x - far); tx <= Math.min(COLS - 1, x + far); tx++) {
      const n = t.r * SIZE + ty * COLS + tx;
      if ((corners || tx === x || ty === y) && this.nodes.has(n)) out.add(n);
    }
    return [...out];
  }
  on(t) { const n = t.r * SIZE + t.a.y * COLS + t.a.x; return this.nodes.has(n) ? [n] : []; }
  blows() {
    if (this.ways) return this.ways;
    const w = new Set(), { items } = this.m.game, armed = (id) => { const d = items[id].ammo && items[items[id].ammo]; return !d || (d.kind === 'coins' ? this.coins() > 0 : this.owned(d.id) > 0); };
    if (this.own('sword').length) w.add('sword').add('beam');
    if (this.own('bomb').length) w.add('bomb');
    if (this.own('boomerang').length) w.add('boomerang');
    if (this.own('flute').length) w.add('flute');
    if (this.own('bow').some(armed)) w.add('arrow');
    const wands = this.own('wand').filter(armed);
    if (wands.length) w.add('magic');
    if (this.own('candle').length || wands.some((id) => items[id].ignites && this.owned(items[id].ignites))) w.add('fire');
    return this.ways = w;
  }
  foe(id) { const d = this.m.game.enemies[id]; return !d.invincible && !behaviors[d.behavior].invincible; }
  // How a fight with this enemy could go: how many phases start, whether it can be brought down and beaten, and whether all
  // that comes out of it can be beaten too. `stuck` is the enemy as it is when nothing the hero has can hurt it any more.
  fight(id, seen = new Set()) {
    const def = this.m.game.enemies[id], phases = def.phases || [];
    if (this.mode === 'all' || seen.has(id)) return { started: phases.length, down: true, won: true, all: true };
    seen.add(id);
    const ways = this.blows(), type = (x) => x.replace('enemy:', ''), ok = (x) => !this.foe(type(x)) || this.fight(type(x), seen).all;
    // Blows go up to the strongest thing in the game. In doubt, one may carry past a phase that nothing could hurt it in.
    const most = this.mode === 'may' ? Math.max(4, ...Object.values(this.m.game.items).map((d) => d.power)) : 0;
    const helpers = [], bad = (list) => { const x = list.filter(Boolean).find((y) => !ok(y)); return x && { ...(this.fight(type(x)).stuck || this.m.game.enemies[type(x)]), helper: type(x) }; };
    let d = def, started = 0, down = false, won = false, stuck = null, from = def.hp;
    for (;;) {
      const next = phases[started], hits = [...ways].filter((w) => (!d.weak || d.weak.includes(w)) && !d.immune?.includes(w) && (w !== 'flute' || d.weak) && (w !== 'boomerang' || def.hp <= 1));
      const safe = d.guarded && bad([...helpers, def.limbs?.type]);
      if (!safe && (d.eats ? ways.has('bomb') : hits.length)) { from = next?.at ?? 0; if (hits.some((w) => d.fatal?.includes(w))) won = true; } else if (!started || from + 1 - (next?.at ?? 0) > most) { stuck = safe || { ...d, at: started && phases[started - 1].at }; break; }
      if (!next) { down = true; break; }
      if (next.summons) helpers.push(next.summons.type);
      d = { ...d, ...next.set }; started++;
    }
    if (down) { won ||= !def.finisher || ways.has(def.finisher); if (!won) stuck = d; }
    if (won && def.splits && !ok(def.splits.type)) won = false;
    const after = won && bad([def.leaves, ...(def.leader ? [] : helpers)]);
    return { started, down, won, stuck: stuck || after || null, all: won && !after };
  }
  happen() {
    const { m } = this, { game } = m;
    if (m.begin) this.script(m.begin.children, { r: Math.floor(m.start / SIZE), hosts: [m.start], once: true, src: 'begin' });
    for (const [r, nodes] of [...this.byRoom]) {
      const id = m.rooms[r], room = game.rooms[id];
      let may = false, must = true;
      const meets = (type, here, always, t) => {
        const e = type.replace('enemy:', '');
        const f = this.fight(e);
        if (here) this.fought(e, f, r, nodes);
        if (here && f.won) this.beaten(e, r, nodes, t);
        if (!this.foe(e)) return;
        if (here && f.all) may = true;
        if (always && !f.all) must = false;
      };
      for (const t of m.actors[r]) {
        const { a } = t;
        if (a.type.startsWith('enemy:')) { meets(a.type, this.here(t), !a.when && !a.appears, t); continue; }
        if (a.type === 'statue' && a.wakes && this.here(t) && this.near(t).length) meets(a.wakes, true, false, t);
        if (this.gone.has(t.key) || !this.here(t)) continue;
        const close = a.type === 'treasure' || a.type === 'sale' ? this.on(t) : this.near(t);
        if (a.type === 'treasure' && !close.length && this.own('boomerang').some((i) => game.items[i].runs)) close.push(...nodes);
        if (a.type === 'bush' && !close.length && this.own('wand').length) close.push(...nodes);
        if (!close.length) continue;
        const env = { r, hosts: close, once: a.type !== 'npc' && a.type !== 'sign', src: t.key, n: t.n };
        if (a.type === 'npc' || a.type === 'sign') this.script(t.script, env);
        else if (a.type === 'chest' || a.type === 'treasure') { this.give(a.item, a.count, env); this.note(`prize:${t.key}`, env); if (a.item !== this.without) this.script(t.script, env); }
        else if (a.type === 'sale') this.sale(t, env);
        else if (a.type === 'lock') this.unlock(t, close);
        else if ((a.type === 'crack' && this.blows().has('bomb')) || (a.type === 'bush' && this.blows().has('fire')) || (this.mode === 'all' && (a.type === 'crack' || a.type === 'bush'))) this.open(t);
        else if (a.type === 'block' && this.pushes(t)) { if (a.fires) this.emit(r, a.fires, close, t.n); if (m.actors[r].some((o) => o.a.type === 'switch')) this.emit(r, 'switch', close, t.n); }
      }
      for (const e of this.spawned.get(r) || []) meets(e, true, false, null);
      if (this.mode === 'all' ? m.actors[r].some((t) => t.a.type.startsWith('enemy:') || t.a.wakes) || this.spawned.has(r) : may && must) this.emit(r, 'clear', nodes, null);
      for (const ev of m.events[r]) {
        const { e } = ev;
        if (e.on === 'flute' ? !this.own('flute').length && this.mode !== 'all' : !REPEATS.includes(e.on) && !this.facts.has(`${id}/${e.on}`)) continue;
        const hosts = e.on === 'step' ? nodes.filter((n) => { const x = n % COLS, y = Math.floor((n % SIZE) / COLS); return x >= e.x && x < e.x + e.w && y >= e.y && y < e.y + e.h; }) : nodes;
        const gate = e.when && [{ t: e.when.tree, want: true, body: ev.n.children, n: ev.n }];
        if (hosts.length && (!e.when || this.can(e.when.tree, true, r, ev.n))) this.script(ev.n.children, { r, hosts, once: e.once || !REPEATS.includes(e.on), src: ev.key, path: gate || [] });
      }
      for (const i in m.onUse) if (this.mode === 'all' || this.owned(i)) this.script(m.onUse[i].children, { r, hosts: nodes, once: false, src: `use ${i}` });
      for (const s of this.queued) this.script(m.scene(s), { r, hosts: nodes, once: false, src: `count ${s}` });
    }
  }
  // What happens during the fight, however it ends.
  fought(e, { started, down }, r, nodes) {
    const env = { r, hosts: nodes, once: false }, d = this.m.game.enemies[e];
    this.m.phases[e].slice(0, started).forEach((n, i) => {
      this.script(n.children, { ...env, src: `phase ${i} ${this.m.rooms[r]} ${e}`, n });
      const h = d.phases[i].summons?.type.replace('enemy:', '');
      if (h && this.fight(h).won) this.beaten2(h, e, r, nodes);
    });
    if (down) for (const n of this.m.onEnd[e]) if (n.tokens[1].word === 'beaten') this.script(n.children, { ...env, src: `phase down ${this.m.rooms[r]} ${e}`, n });
  }
  beaten(e, r, nodes, t) {
    const d = this.m.game.enemies[e];
    for (const n of this.m.onEnd[e]) if (n.tokens[1].word === 'defeat') this.script(n.children, { r, hosts: nodes, once: false, src: `beat ${this.m.rooms[r]} ${e}`, n });
    if (t?.a.carries) { const env = { r, hosts: nodes, once: true, src: t.key, n: t.n }; this.give(t.a.carries, undefined, env); this.note(`prize:${t.key}`, env); }
    // Enemies come back, so what they drop never runs out. Tools only drop once the hero has had one.
    for (const i in d.drops) if (d.drops[i] && (!this.m.game.items[i].equip || this.total(`item:${i}`))) this.give(i, ALL, { r, hosts: nodes, once: true, src: `drop ${this.m.rooms[r]} ${e}`, n: t?.n });
    for (const x of [d.splits?.type, d.leaves]) if (x) this.beaten2(x.replace('enemy:', ''), e, r, nodes);
  }
  beaten2(e, from, r, nodes) { if (e !== from && !this.inside) { this.inside = true; this.beaten(e, r, nodes, null); this.inside = false; } }
  // Notes that something can be had, done or reached, and from where.
  note(key, env, n = 1) {
    if (this.without && key === `item:${this.without}`) key = 'without';
    if (!this.src.has(key)) this.src.set(key, new Map());
    const list = this.src.get(key), id = `${env.src} ${env.at ?? ''}`, was = list.get(id);
    if (!was || was.n < n) this.changed = true;
    list.set(id, { n: Math.max(n, was?.n || 0), r: env.r, hosts: env.hosts, at: env.n, path: env.path || [] });
  }
  give(id, count, env) {
    const d = this.m.game.items[id], n = (count ?? d.amount) || 1;
    if (d.kind === 'key') this.note(`keys:${this.m.ring(env.r)}`, env, env.once ? n : ALL);
    this.note(`item:${id}`, env, env.once ? n : ALL);
  }
  sale(t, env) {
    const { a } = t, all = this.mode === 'all';
    if (this.shut?.has(t.key)) return;
    this.doors.set(t.key, { sale: t, short: this.coins() < a.price });
    if (!all && (this.coins() < a.price || this.purse() < a.price)) return;
    this.note(`prize:${t.key}`, env);
    this.give(a.item, a.count, { ...env, once: a.once });
  }
  unlock(t, hosts) {
    const { a } = t, ring = this.m.ring(t.r);
    if (this.mode === 'all') { this.open(t); return; }
    if (this.shut?.has(t.key)) return;
    if (a.needs) { if (this.owned(a.needs)) this.open(t, hosts); return; }
    if (this.own('masterkey').length) { this.open(t, hosts); return; }
    if (ring === this.ring) { const k = this.doorKey(t); if (this.opened.has(k)) this.open(t, hosts); else this.doors.set(k, { lock: t }); } else if (this.keys(ring)) this.open(t, hosts);
  }
  doorKey(t) { const o = this.m.twin.get(t.key); return o && o.key < t.key ? o.key : t.key; }
  open(t) {
    this.add(this.gone, t.key);
    if (t.a.fires) this.add(this.facts, `${this.m.rooms[t.r]}/${t.a.fires}`);
    const o = this.m.twin.get(t.key);
    if (o) { this.add(this.gone, o.key); if (o.a.fires) this.add(this.facts, `${this.m.rooms[o.r]}/${o.a.fires}`); }
  }
  emit(r, event, hosts, n) { this.add(this.facts, `${this.m.rooms[r]}/${event}`); this.note(`event:${this.m.rooms[r]}/${event}`, { r, hosts, src: n ? `${n.at.file}:${n.at.line}` : 'clear', n }); }

  // ---- scripts ----
  // Goes through a script taking every way it could go. Gives false if it always stops before the end.
  // `path` holds the conditions passed on the way in, each with the lines that run because of it.
  script(list, env, depth = 0) {
    env.path ||= [];
    // Without an item, the lines that come with it haven't run either.
    if (this.without) { const n = list.find((x) => x.tokens[0]?.word === 'give' && x.tokens[1]?.word === this.without); if (n) { this.note(`item:${this.without}`, { ...env, n }); return false; } }
    for (let i = 0; i < list.length; i++) {
      const n = list[i], word = n.tokens[0]?.word;
      if (word === 'if') {
        let reached = true, ends = false; const not = [], arms = [];
        for (let k = i; k < list.length && (k === i || list[k].tokens[0]?.word === 'else'); k++) { arms.push(list[k]); i = k; }
        for (const a of arms) {
          const isElse = a.tokens[0].word === 'else', toks = isElse ? (a.tokens[1]?.word === 'if' ? (a.cond ||= a.tokens.slice(2)) : null) : (a.cond ||= a.tokens.slice(1));
          const t = toks && this.m.tree(toks, a);
          if (reached && (!t || this.can(t, true, env.r, a))) ends = this.script(a.children, { ...env, path: [...env.path, ...not.map((x) => ({ ...x, body: a.children })), ...(t ? [{ t, want: true, body: a.children, n: a }] : [])] }, depth) || ends;
          else if (this.mode === 'all') this.script(a.children, env, depth);
          if (!t) { reached = false; break; }
          not.push({ t, want: false, n: a });
          reached = reached && this.can(t, false, env.r, a);
        }
        if (!reached && !ends) return false;
        if (!ends || arms.some((a) => always(a.children))) env = { ...env, path: [...env.path, ...not.filter((x, k) => always(arms[k].children)).map((x) => ({ ...x, body: list.slice(i + 1) }))] };
        continue;
      }
      if (this.line(n, word, { ...env, n, at: `${n.at.file}:${n.at.line}` }, depth) === false) return false;
    }
    return true;
  }
  line(n, word, env, depth) {
    const { m } = this, { r } = env, t = n.tokens, room = m.rooms[r], w = t.slice(1).filter((x) => x.word !== undefined).map((x) => x.word);
    // Goes into each of the lines underneath whose `when` could hold. Says whether any of them carries on past the end.
    const inside = (kids) => {
      let on = false;
      for (const c of kids) {
        const k = c.tokens.findIndex((x) => x.word === 'when'), t = k < 0 ? null : m.tree(c.cond ||= c.tokens.slice(k + 1), c);
        if (!t || this.can(t, true, r, c)) on = this.script(c.children, t ? { ...env, path: [...env.path, { t, want: true, body: c.children, n: c }] } : env, depth) || on;
      }
      return on;
    };
    if (word === 'ask') return inside(n.children) || !n.children.length;
    if (word === 'code' || word === 'terminal') {
      inside(n.children); // leaving without an answer always carries on, unless what follows says otherwise
      const leave = n.children.find((c) => c.tokens[0].word === 'leave');
      return !leave || !always(leave.children);
    }
    if (word === 'repeat') { const times = this.number(m.tree(n.times ||= t.slice(1), n), r); if (times.hi > 0) this.script(n.children, times.hi === 1 ? env : { ...env, once: false }, depth); return true; }
    if (word === 'give') { this.give(w[0], w[1] && w[1] !== 'quietly' ? +w[1] : undefined, { ...env, once: env.once || latched(m, env) }); return true; }
    if (word === 'set') {
      const name = t[1].word ?? t[1].key, v = t.length === 2 && !t[1].key ? ['num', 1] : value(n, m.tree);
      // Counting up or down by a fixed amount. If it can only happen so many times, that is as far as it goes.
      if ((v[0] === '+' || v[0] === '-') && v[1][0] === 'var' && v[1][1] === name && v[2][0] === 'num') this.note(`${(v[0] === '+') === (v[2][1] > 0) ? 'more' : 'less'}:${name}`, env, env.once || latched(m, env) ? Math.abs(v[2][1]) : ALL);
      else {
        const x = this.number(v, r), have = this.vars.get(name) || this.vars.set(name, new Set()).get(name);
        if (!x.set || !x.sure || have.size + x.set.size > 60) this.add(have, 'any'); else for (const k of x.set) this.add(have, k);
      }
      this.note(`var:${name}`, env);
      return true;
    }
    if (word === 'quest') { this.add(this.facts, `quest:${w[0]} ${w[1] === 'done' ? 'done' : 'open'}`); this.note(`quest:${w[0]} ${w[1] === 'done' ? 'done' : 'open'}`, env); return true; }
    if (word === 'clue') { this.add(this.facts, `clue:${w[0]}`); this.note(`clue:${w[0]}`, env); return true; }
    if (word === 'signal') { this.add(this.facts, `${room}/${w[0]}`); this.note(`event:${room}/${w[0]}`, env); return true; }
    if (word === 'remove') { for (const x of m.actors[r]) if (x.a.id === w[0] && (this.mode === 'all' || this.here(x))) { this.add(this.gone, x.key); this.note(`gone:${x.key}`, env); if (x.a.fires) this.emit(r, x.a.fires, env.hosts, n); if (['lock', 'crack'].includes(x.a.type)) this.open(x); } return true; }
    if (word === 'spawn') { if (!this.spawned.has(r)) this.spawned.set(r, new Set()); this.add(this.spawned.get(r), w[0]); return true; }
    if (word === 'countdown') { if (w[0] !== 'stop') this.add(this.queued, t.at(-1).word); return true; }
    if (word === 'change') { this.change(n, r, env); return true; }
    if (word === 'walk') {
      if (w[0] !== 'hero') { for (const x of m.actors[r]) if (x.a.id === w[0]) { this.add(this.facts, `moved:${x.key}`); this.note(`gone:${x.key}`, env); } return true; }
      const [dx, dy] = DIRS[w[1]], far = +(w[2] ?? 1);
      for (const h of env.hosts) { const x = Math.min(COLS - 1, Math.max(0, h % COLS + dx * far)), y = Math.min(ROWS - 1, Math.max(0, Math.floor((h % SIZE) / COLS) + dy * far)); this.jump([h], r * SIZE + y * COLS + x, n); }
      return true;
    }
    if (word === 'warp') { const to = m.at(w[0], +w[1], +w[2]); this.jump(env.hosts, to, n); this.note(`warp:${to}`, env); return false; }
    if (word === 'run') { if (depth < 12) this.script(m.scene(w[0]), { ...env, src: `${env.src}>${w[0]}` }, depth + 1); return true; }
    if (word === 'finish') { for (const h of env.hosts) this.add(this.goal, h); this.note('ending', env); return false; }
    return word !== 'stop';
  }
  // A script takes the hero from any of these tiles to another.
  jump(from, to, n) {
    if (this.mode !== 'all') this.add(this.nodes, to);
    if (!this.jumps.has(to)) this.jumps.set(to, new Map());
    this.jumps.get(to).set(n, from);
  }
  change(n, r, env) {
    const { m } = this, { rooms, index, game } = m; let args = n.tokens.slice(1), to = r;
    const i = args.findIndex((a) => a.word === 'in');
    if (i >= 0) { to = index[args[i + 1].word]; args = args.slice(0, i); }
    if (to === undefined || (args.length === 1 && args[0].word === 'back')) return;
    n.patch ||= tilePatch(args, n, { needTile() {} }, '');
    let closes = false;
    game.rooms[rooms[to]].art.forEach((row, y) => [...row].forEach((base, x) => {
      const key = `${to} ${x},${y}`;
      for (const ch of [base, ...(this.terrain.get(key) || [])]) {
        const next = n.patch(ch, x, y);
        if (!next || next === ch) continue;
        if (!this.terrain.has(key)) this.terrain.set(key, new Set());
        this.add(this.terrain.get(key), next);
        if (!game.rooms[rooms[to]].tiles[next].solid) this.note(`ground:${key}`, env); else if (this.nodes.has(to * SIZE + y * COLS + x)) closes = true;
      }
    }));
    // Whoever stands where the ground turns solid is put on the nearest open tile, which may be past a wall.
    if (closes && to === r && this.mode === 'may') this.squeeze(r, n);
  }
  squeeze(r, n) {
    const { m } = this, open = (x, y) => this.tile(r, x, y, (t) => !t.solid), always = (x, y) => open(x, y) && ![...(this.chars(r, x, y) || [])].some((c) => m.game.rooms[m.rooms[r]].tiles[c].solid);
    for (const h of this.byRoom.get(r) || []) {
      const hx = h % COLS, hy = Math.floor((h % SIZE) / COLS);
      if (always(hx, hy)) continue;
      const spots = []; let best = ALL;
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (open(x, y) && (x !== hx || y !== hy)) { const d = Math.hypot(x - hx, y - hy); spots.push([d, x, y]); if (always(x, y)) best = Math.min(best, d); }
      for (const [d, x, y] of spots) if (d <= best + 1) this.jump([h], r * SIZE + y * COLS + x, n);
    }
  }
}

// Whether these lines always stop, or take the hero elsewhere, before they run out.
const always = (list) => list.some((n, i) => ['stop', 'warp', 'finish'].includes(n.tokens[0]?.word) || (n.tokens[0]?.word === 'else' && n.tokens.length === 1 && always(n.children) && (() => { for (let k = i - 1; k >= 0; k--) { if (!always(list[k].children)) return false; if (list[k].tokens[0].word === 'if') return true; } return false; })()));

// Whether a script that could run again won't get to this line twice, because what let it through is over for good:
// `if not met` with `set met` beside it, and the same for having an item, a clue or a finished quest.
function latched(m, { path }) {
  const absent = ([op, a, b], want) => {
    if (op === 'and') return want ? [...absent(a, true), ...absent(b, true)] : [];
    if (op === 'or') return want ? [] : [...absent(a, false), ...absent(b, false)];
    if (op === 'not') return absent(a, !want);
    if (op === '==' && want && b[0] === 'num' && !b[1]) return absent(a, false);
    if (want) return [];
    return op === 'var' ? [`var:${a}`] : op === 'has' ? [`item:${a}`] : op === 'clue' ? [`clue:${a}`] : op === 'quest' ? [`quest:${a} ${b}`] : [];
  };
  return path.some(({ t, want, body }) => {
    const off = absent(t, want).filter((f) => !m.wipes.has(f));
    return off.length && body.some((n) => {
      const [w, a, b] = n.tokens, name = a?.word ?? a?.key;
      return off.includes({ set: `var:${name}`, give: `item:${name}`, clue: `clue:${name}`, quest: `quest:${name} ${b?.word === 'done' ? 'done' : 'open'}` }[w?.word]);
    });
  });
}

// ---- keys, where the order matters ----
// Looks with every other dungeon's doors open to any key at all, and then once for each dungeon with more than one locked
// door, trying the orders its keys could be used in. What none of those orders reaches is out of reach.
function spend(m, mode, options = {}) {
  const base = new Look(m, mode, options).run(), rings = [];
  for (const [ring, doors] of m.rings) {
    if (doors.size < 2 || !base.keys(ring)) continue;
    const states = new Map(), list = [new Look(m, mode, { ...options, ring }).run()];
    let tooMany = false;
    states.set('', list[0]);
    for (const look of list) {
      const left = look.keys(ring) - look.opened.size, shut = [...look.doors.keys()].filter((k) => doors.has(k) && !look.gone.has(k));
      look.over = left < 1 || !shut.length;
      if (look.over) continue;
      if (states.size > MOST) { tooMany = true; break; }
      const rest = [...doors.keys()].filter((k) => !look.opened.has(k));
      for (const more of left >= rest.length ? [rest] : shut.map((k) => [k])) {
        const opened = new Set([...look.opened, ...more]), name = [...opened].sort().join('|');
        if (!states.has(name)) { const l = look.further(opened).run(); states.set(name, l); list.push(l); }
      }
    }
    rings.push({ ring, doors, states, tooMany });
  }
  const every = (test) => test(base) && rings.every((x) => x.tooMany || [...x.states.values()].some(test));
  return { base, rings, every };
}

// ---- the report ----
const list = (words, most = 4) => { const w = [...new Set(words)], cut = w.length > most + 1 ? [...w.slice(0, most), `${w.length - most} more`] : w; return cut.length < 2 ? cut.join('') : `${cut.slice(0, -1).join(', ')} and ${cut.at(-1)}`; };
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const leaves = (t) => (['var', 'has', 'count', 'full', 'quest', 'clue', 'built', 'random', 'left'].includes(t[0]) ? [t] : t.slice(1).filter(Array.isArray).flatMap(leaves));

// Looks for places, prizes and endings that nobody could get to, and for places nobody could get out of.
// Takes what compile() returns. `found` is a list of { level, at, message, text }, in which `level` is
//   'certain'  it can't be done, or it can go wrong for good
//   'likely'   it can probably go wrong, or the game may mean it that way
//   'unsure'   it depends on something this can't work out
export function reach(made) {
  const m = layOut(made), { game, rooms } = m, found = [];
  const name = (id) => game.items[id].label, roomOf = (n) => rooms[Math.floor(n / SIZE)], spot = (n) => `${roomOf(n)} ${n % COLS} ${Math.floor((n % SIZE) / COLS)}`;
  const report = (level, n, message) => { const at = n?.at || null; if (!found.some((f) => f.message === message && f.at?.line === at?.line)) found.push({ level, at, message, text: at ? `${at.file}, line ${at.line}: ${message}` : message }); };
  m.rings = new Map();
  m.actors.flat().filter((t) => t.a.type === 'lock' && !t.a.needs).forEach((t) => { const ring = m.ring(t.r), o = m.twin.get(t.key), k = o && o.key < t.key ? o.key : t.key; if (!m.rings.has(ring)) m.rings.set(ring, new Map()); m.rings.get(ring).set(k, t); });

  const all = new Look(m, 'all').run();
  Look.plain(m, new Set(all.terrain.keys()));
  const may = spend(m, 'may'), sure = spend(m, 'sure');
  const things = new Map(m.actors.flat().map((t) => [t.key, t]));
  const opens = new Set([...all.src.keys()].filter((k) => k.startsWith('ground:')).map((k) => k.slice(7)));

  // Everything worth getting to: every room, every prize, whatever only a script gives, and the ending.
  const goals = [];
  rooms.forEach((id, r) => goals.push({ word: `the room "${id}"`, room: id, n: m.blocks.room.get(id), test: (l) => l.byRoom.has(r), from: [...all.byRoom.get(r) || []] }));
  for (const [key, from] of all.src) {
    if (key === 'ending') goals.push({ word: 'the ending', n: from.values().next().value.at, test: (l) => l.src.has(key), key });
    const t = key.startsWith('prize:') && things.get(key.slice(6));
    if (t) goals.push({ word: `the ${name(t.a.item || t.a.carries)} in "${rooms[t.r]}"`, n: t.n, test: (l) => l.src.has(key), key });
    if (key.startsWith('item:') && ![...from.keys()].some((k) => all.src.has(`prize:${k.split(' ')[0]}`))) goals.push({ word: `the ${name(key.slice(5))}`, n: from.values().next().value.at, test: (l) => l.src.has(key), key });
  }

  // Why some goals are out of reach in a look: for each tile, the first thing in the way on the easiest road there.
  function reasons(look) {
    look.opens = opens; look.grid = []; look.ways = null;
    const first = new Map(), roads = new Map();
    for (const [to, by] of all.jumps) for (const from of by.values()) for (const h of from) { if (!roads.has(h)) roads.set(h, []); roads.get(h).push(to); }
    let now = [...look.nodes], later = [];
    for (const n of now) first.set(n, null);
    while (now.length) {
      for (const n of now) {
        const go = (to, stop) => { if (first.has(to)) return; if (stop && !first.get(n)) { later.push([to, stop]); return; } if (stop) { later.push([to, first.get(n)]); return; } first.set(to, first.get(n)); now.push(to); };
        for (const [to, stops] of look.steps(n)) go(to, stops && stops[0]);
        for (const to of roads.get(n) || []) if (!look.nodes.has(to)) { const s = [...all.src.get(`warp:${to}`)?.values() || []].find((x) => x.hosts.includes(n)); if (s) go(to, gate(s) || { kind: 'line', n: s.at, r: s.r }); }
      }
      now = [];
      for (const [to, stop] of later) if (!first.has(to)) { first.set(to, stop); now.push(to); }
      later = [];
    }
    // The first condition on the way into a line of a script that isn't met.
    function gate(s) { const g = s.path.find(({ t, want }) => look.truth(t, s.r)[want ? 0 : 1] < look.need); return g && { kind: 'when', tree: g.t, want: g.want, n: g.n, r: s.r, script: true }; }
    const foe = (s) => ({ kind: 'foe', ...s, stuck: look.fight(foeId(s)).stuck });
    // What stands between the hero and one way of getting something. Undefined if nothing leads there at all.
    function stopOf(s, key) {
      const t = things.get(key?.split(' ')[0]);
      const h = s.hosts.find((x) => look.nodes.has(x)) ?? s.hosts.find((x) => first.get(x));
      if (h === undefined) return undefined;
      if (first.get(h)) return first.get(h);
      if (t?.a.type === 'sale' && look.doors.get(t.key)?.short) return { kind: 'price', t };
      if (t && !look.here(t)) return { kind: 'thing', t };
      if (t?.a.type.startsWith('enemy:')) return foe({ t });
      // Whatever is still standing when the room should be clear.
      if (key?.startsWith('clear ')) { const one = m.actors[s.r].find((x) => (x.a.type.startsWith('enemy:') || x.a.wakes) && look.foe((x.a.wakes || x.a.type).slice(6)) && !look.fight((x.a.wakes || x.a.type).slice(6)).all); return one ? foe({ t: one }) : gate(s) || { kind: 'line', n: m.blocks.room.get(rooms[s.r]), r: s.r }; }
      // A dropped tool is never the hero's first, so it's no way to come by one.
      if (key?.startsWith('drop ')) { const e = key.split(' ')[2]; return look.fight(e).won ? undefined : foe({ n: s.at, r: s.r, e }); }
      if (key?.startsWith('beat ')) return foe({ n: s.at, r: s.r, e: key.split(' ')[2] });
      if (key?.startsWith('phase ')) return foe({ n: s.at, r: s.r, e: key.split(' ')[3] });
      const ev = !t && m.events[s.r].find((x) => key?.startsWith(x.key));
      if (ev && ev.e.on === 'flute' && !look.own('flute').length) return { kind: 'tune', n: ev.n, r: s.r };
      if (ev && !REPEATS.includes(ev.e.on) && !look.facts.has(`${rooms[s.r]}/${ev.e.on}`)) return { kind: 'event', event: `${rooms[s.r]}/${ev.e.on}`, n: ev.n, r: s.r };
      return gate(s) || { kind: 'line', n: s.at, r: s.r };
    }
    // What would get the hero past something. Any one of the facts will do.
    function wants(s) {
      const items = (...kinds) => kinds.flatMap((k) => m.kinds[k] || []).map((id) => `item:${id}`);
      if (s.kind === 'ground') return [`ground:${s.r} ${s.x},${s.y}`];
      if (s.kind === 'gap') return items(s.what);
      if (s.kind === 'tune') return items('flute');
      if (s.kind === 'price') return items('coins');
      if (s.kind === 'event') return [`event:${s.event}`];
      if (s.kind === 'foe') { const { weak, finisher, eats, at } = foeOf(s); return items(...(finisher && !at ? [finisher] : eats ? ['bomb'] : weak || ['sword', 'arrow', 'bomb', 'magic', 'fire']).flatMap((w) => ({ arrow: ['bow'], magic: ['wand'], fire: ['candle', 'wand'], beam: ['sword'] }[w] || [w]))); }
      if (s.kind === 'when') return leaves(s.tree).filter(([op]) => op !== 'built' && op !== 'random' && op !== 'left').map(([op, a, b]) => (op === 'var' ? `var:${a}` : op === 'quest' ? `quest:${a} ${b}` : op === 'clue' ? `clue:${a}` : `item:${a}`));
      if (s.kind !== 'thing') return [];
      const { a, r, key } = s.t, room = rooms[r];
      if (!look.here(s.t)) return a.appears && !look.has(`${room}/${a.appears}`) ? [`event:${room}/${a.appears}`] : wants({ kind: 'when', tree: a.when.tree });
      if (a.type === 'lock') return a.needs ? [`item:${a.needs}`] : [`keys:${m.ring(r)}`];
      if (a.type === 'crack') return items('bomb');
      if (a.type === 'bush') return items('candle', 'wand');
      if (a.type === 'shutter') return [`event:${room}/${a.opens}`];
      if (a.type === 'block') return a.heavy && !look.own('glove').length ? items('glove') : [`event:${room}/${a.after}`];
      return [`gone:${key}`, ...(a.when ? wants({ kind: 'when', tree: a.when.tree }) : [])];
    }
    const label = (s) => (s.kind === 'thing' || s.kind === 'price' ? s.t.key : s.kind === 'gap' || s.kind === 'ground' ? `${s.kind} ${s.r} ${s.x} ${s.y}` : `${s.n?.at.file} ${s.n?.at.line}`);
    // Follows what is needed back to where it comes from, and what is in the way of that, and so on. Ends at something nobody
    // can get, or comes round in a circle. With more than one place to get something, the one that ends is the better story.
    function chase(stop) {
      let left = 400;
      const from = (s, trail) => {
        const id = label(s), k = trail.findIndex((x) => label(x.s) === id);
        if (k >= 0) return { trail: trail.slice(k), circle: true };
        const facts = wants(s), had = facts.filter((f) => all.src.has(f));
        let best = null, sealed = null;
        for (const f of had) for (const [k2, x] of all.src.get(f)) {
          const to = left-- > 0 && !look.src.get(f)?.has(k2) && stopOf(x, k2);
          if (to === undefined && !k2.startsWith('drop ')) sealed ||= { fact: f, x };
          if (!to) continue;
          const way = from(to, [...trail, { s, facts, had, fact: f }]);
          if (!way.circle) return way;
          if (!best || way.trail.length > best.trail.length) best = way;
        }
        return best || { trail: [{ s, facts, had, sealed }], circle: false };
      };
      return from(stop, []);
    }
    return { first, stopOf, chase, label };
  }

  const foeId = (s) => s.e || (s.t.a.wakes || s.t.a.type).slice(6), foeOf = (s) => s.stuck || game.enemies[foeId(s)];
  const where = (s) => { const t = s.t; return t ? `${rooms[t.r]} ${t.a.x} ${t.a.y}` : s.x !== undefined ? `${rooms[s.r]} ${s.x} ${s.y}` : `${s.n.at.file} line ${s.n.at.line}`; };
  const lineOf = (s) => s.t?.n || s.n || m.blocks.room.get(rooms[s.r]);
  const said = (fact) => {
    const [kind, rest] = [fact.slice(0, fact.indexOf(':')), fact.slice(fact.indexOf(':') + 1)];
    return { item: () => `the ${name(rest)}`, keys: () => 'a small key', var: () => `"${rest}"`, clue: () => `the clue "${rest}"`, quest: () => `the quest "${rest.replace(' open', '')}"`, event: () => `"${rest.split('/')[1]}" in ${rest.split('/')[0]}`, ground: () => 'the ground changing', gone: () => 'it leaving' }[kind]?.() || rest;
  };
  const called = (s) => (s.kind === 'when' ? `the condition on ${s.n.at.file} line ${s.n.at.line}` : s.t ? `the ${s.t.a.type.replace('enemy:', '')} at ${where(s)}` : where(s));
  // What the hero runs into, as a sentence.
  function plainly(s, facts) {
    const any = list(facts.map(said), 3).replace(/ and (?=[^,]*$)/, ' or ');
    if (s.kind === 'ground') return `The hero can only get past ${where(s)} once a script changes the ground there, and none that does ever runs.`;
    if (s.kind === 'gap') return `The gap at ${where(s)} needs a ${s.what}.`;
    if (s.kind === 'tune') return `This waits for a tune, and the hero has nothing to play${facts.length ? ` (${any})` : ''}.`;
    if (s.kind === 'price') return `This costs ${s.t.a.price}, and there ${s.coins === 1 ? 'is' : 'are'} only ${many(s.coins, 'coin')} to be had.`;
    if (s.kind === 'event') return `This waits for "${s.event.split('/')[1]}", which never happens here.`;
    if (s.kind === 'foe') { const { weak, finisher, eats, at, helper } = foeOf(s), only = at ? weak : finisher ? [finisher] : eats ? ['bomb'] : weak; return `The hero has nothing that can beat ${helper ? `the ${helper} that comes with this enemy` : 'this enemy'}${at ? ` once it's down to ${at} health` : ''}${only ? `: only ${only.join(' or ')} ${finisher && !at ? 'finishes' : 'hurts'} it` : ''}.`; }
    if (s.kind === 'line') return 'The hero never gets this far in the script.';
    if (s.kind === 'when') return `This needs "${s.n.text.replace(/^(else )?if |^.*? when /, '')}"${s.want === false ? ' to be false' : ''}, and that can't be.`;
    const { a } = s.t;
    if (s.hidden) return a.appears ? `This only appears on "${a.appears}", which never happens here.` : `This is only there when ${any || 'something'} allows it, and that can't be.`;
    if (a.type === 'lock') return `This lock needs ${any}.`;
    if (a.type === 'crack') return `This weak wall needs a bomb${facts.length ? ` (${any})` : ''}.`;
    if (a.type === 'bush') return `This bush needs fire${facts.length ? ` (${any})` : ''}.`;
    if (a.type === 'shutter') return `These bars open on "${a.opens}", which never happens here.`;
    if (a.type === 'block') return a.heavy ? `This heavy block needs ${any || 'a glove'}.` : `This block only moves after "${a.after}", which never happens here.`;
    return `Something stands in the way here (${a.type} at ${where(s)}), and it never leaves.`;
  }

  // Groups goals by what is behind it all, so one mistake is told once.
  function explain(look, missed, level) {
    const { first, stopOf, chase, label } = reasons(look), groups = new Map(), sealed = [];
    for (const g of missed) {
      let stop;
      if (g.room) { const h = g.from.find((n) => first.has(n)); stop = h === undefined ? undefined : first.get(h) || { kind: 'line', n: g.n, r: m.index[g.room] }; } else for (const [k, s] of all.src.get(g.key)) { stop = stopOf(s, k); if (stop) break; }
      if (!stop) { sealed.push(g); continue; }
      const { trail, circle } = chase(stop), root = trail.map((x) => x.s).sort((a, b) => (label(a) < label(b) ? -1 : 1))[0], id = label(root);
      if (!groups.has(id)) groups.set(id, { trail, circle, root, goals: [] });
      groups.get(id).goals.push(g);
    }
    for (const { trail, circle, root, goals: lost } of groups.values()) {
      const k = trail.findIndex((x) => x.s === root), round = [...trail.slice(k), ...trail.slice(0, k)], { s, facts, had } = round[0];
      s.coins = look.coins(); s.hidden = s.t && !look.here(s.t);
      const cost = `${level === 'unsure' ? 'It holds up' : 'Out of reach because of it'}: ${list(lost.map((g) => g.word))}.`;
      if (level === 'unsure') { report(level, lineOf(s), `Can't tell whether the hero ever gets past this${s.kind === 'when' ? `, because it depends on "${s.n.text.replace(/^(else )?if |^.*? when /, '')}"` : ''}. ${cost}`); continue; }
      let why = '';
      if (circle && round.length === 1) why = ` ${had.length > 1 || facts.length > 1 ? 'What would do it' : `The only way to have ${said(round[0].fact)}`} is behind it.`;
      else if (circle) why = ` That goes round in a circle: ${round.map((x, i) => { const after = round[(i + 1) % round.length]; return `${said(x.fact)} is behind ${called(after.s)}, which needs ${said(after.fact)}`; }).join(', and ')}.`;
      else if (facts.length && !had.length && s.kind !== 'ground') why = ` Nothing in the game ever ${/^(event|var|gone|quest)/.test(facts[0]) ? 'does' : 'gives'} ${facts.length > 1 ? 'any of those' : 'that'}.`;
      else if (round[0].sealed) { const { fact, x } = round[0].sealed; why = ` There is no way to get to ${said(fact)} (${x.at ? `${x.at.at.file} line ${x.at.at.line}` : rooms[x.r]}).`; }
      report(level, lineOf(s), `${plainly(s, facts)}${why} ${cost}`);
    }
    if (sealed.length) {
      const inRooms = sealed.filter((g) => g.room), other = sealed.filter((g) => !g.room && !inRooms.some((x) => all.src.get(g.key) && [...all.src.get(g.key).values()].every((s) => rooms[s.r] === x.room)));
      const maps = new Map(); for (const g of inRooms) { const k = game.spots[g.room].map; if (!maps.has(k)) maps.set(k, []); maps.get(k).push(g); }
      for (const gs of maps.values()) report(level, gs[0].n, `Nothing leads here from where the hero starts: ${list(gs.map((g) => g.word))}.`);
      for (const g of other) report(level, g.n, `There is no way to get to ${g.word}. It's walled in.`);
    }
  }
  const got = (x, g) => x.every(g.test);
  const never = goals.filter((g) => !g.test(may.base));
  if (never.length) explain(may.base, never, 'certain');
  const cantTell = goals.filter((g) => got(may, g) && !g.test(sure.base));
  if (cantTell.length) explain(sure.base, cantTell, 'unsure');

  // ---- keys ----
  const ending = goals.find((g) => g.key === 'ending'), inside = (ring) => (ring ? ` in "${ring}"` : ' outside the dungeons');
  for (const { ring, doors, states, tooMany } of may.rings) {
    const looks = [...states.values()], lost = goals.filter((g) => g.test(may.base) && !looks.some(g.test)), n = Math.max(...looks.map((l) => l.keys(ring)));
    if (tooMany) { report('unsure', doors.values().next().value.n, `There are too many orders to use the small keys${inside(ring)} in to try them all.`); continue; }
    if (lost.length) {
      const shut = [...doors.values()].find((t) => !looks.some((l) => l.gone.has(t.key))) || doors.values().next().value;
      report('certain', shut.n, `There aren't enough small keys${inside(ring)} for this lock: ${many(n, 'key')} can be had, and there are ${many(doors.size, 'locked door')}. Out of reach because of it: ${list(lost.map((g) => g.word))}.`);
    }
    // Using them on the wrong doors first. Both looks must agree that the hero is stuck.
    const firm = sure.rings.find((x) => x.ring === ring)?.states;
    let worst = null;
    for (const [k, look] of states) {
      if (!look.over || !firm?.has(k)) continue;
      const gone = goals.filter((g) => !g.test(look) && looks.some(g.test) && got(may, g));
      if (gone.length && (!worst || (gone.includes(ending) && !worst.gone.includes(ending)) || (gone.includes(ending) === worst.gone.includes(ending) && look.opened.size < worst.look.opened.size))) worst = { gone, look };
    }
    if (worst) {
      const used = [...worst.look.opened], left = [...worst.look.doors.values()].filter((d) => d.lock && !worst.look.gone.has(d.lock.key)).map((d) => d.lock);
      if (left.length) report(worst.gone.includes(ending) ? 'certain' : 'likely', left[0].n, `The hero can run out of small keys before this lock. After opening ${list(used.map((k) => { const t = things.get(k); return `${rooms[t.r]} ${t.a.x} ${t.a.y}`; }))}, there is none left, and no way to find another. Out of reach from then on: ${list(worst.gone.map((g) => g.word))}.`);
    }
  }

  // ---- coins ----
  const coins = may.base.coins(), sales = [...may.base.doors.values()].filter((d) => d.sale && !d.short).map((d) => d.sale);
  if (ending && got(may, ending) && coins < ALL && sales.length) {
    const musts = sales.filter((t) => !ending.test(new Look(m, 'may', { shut: new Set([t.key]) }).run())), sum = musts.reduce((a, t) => a + t.a.price, 0);
    const others = sales.filter((t) => !musts.includes(t)), waste = others.some((t) => !t.a.once) ? ALL : others.reduce((a, t) => a + t.a.price, 0);
    if (sum > coins) report('certain', musts[0].n, `The hero has to buy ${list(musts.map((t) => `the ${name(t.a.item)}`))} to finish the game. That costs ${sum}, and there are only ${many(coins, 'coin')} to be had.`);
    else if (musts.length && coins - waste < sum) report('likely', musts[0].n, `The hero has to buy ${list(musts.map((t) => `the ${name(t.a.item)}`))} to finish the game, for ${sum}. There are only ${many(coins, 'coin')} to be had, so spending them on something else first could leave too few.`);
  }

  // ---- doors that hold nobody back ----
  for (const t of m.actors.flat()) if (t.a.type === 'lock' && !m.twin.has(t.key) && (t.a.x % (COLS - 1) === 0 || t.a.y % (ROWS - 1) === 0) && sure.base.byRoom.has(t.r)) {
    const shut = new Set([t.key]), as = new Look(m, 'sure', { shut }).run();
    if (as.byRoom.has(t.r) && !new Look(m, 'may', { shut, walled: t.key }).run().byRoom.has(t.r)) report('likely', t.n, 'This lock stops nobody. The hero comes in from the next room and walks right past it. Put it on the other side of the edge, or on both sides.');
  }

  traps(m, { may, ending: ending && got(may, ending), report, name, spot });
  const assumed = m.actors.flat().filter((t) => t.a.type === 'block' && (t.a.fires || m.actors[t.r].some((o) => o.a.type === 'switch'))).map((t) => rooms[t.r]);
  const rank = { certain: 0, likely: 1, unsure: 2 };
  // `can` says whether the hero could ever stand on a tile, as far as this knows.
  const can = (room, x, y) => may.base.nodes.has(m.at(room, x, y));
  return { can, found: found.sort((a, b) => rank[a.level] - rank[b.level]), puzzles: [...new Set(assumed)] };
}

// Places the hero can walk into and never out of. First with everything the game has to give, and then once for each thing
// that opens the way somewhere, for a hero who has all the rest and hasn't found that yet.
function traps(m, { may, ending, report, name, spot }) {
  const { game, rooms } = m, told = new Map();
  const place = (r) => { const { map } = game.spots[rooms[r]]; return game.maps[map].dungeon || `map ${map}`; };
  const used = new Set([...m.actors.flat().map((t) => t.a.needs), ...['sword', 'raft', 'ladder', 'glove', 'masterkey', ...Object.keys(tools)].flatMap((k) => m.kinds[k] || [])]);
  for (const f of [null, ...Object.keys(game.items).filter((id) => used.has(id) && may.base.owned(id))]) {
    const look = new Look(m, 'may', { without: f }).run(); let firm;
    const goal = new Set(ending ? look.goal : [m.start]);
    for (const s of look.src.get('without')?.values() || []) for (const h of s.hosts) goal.add(h);
    if (!goal.size) continue;
    const back = new Map(), ahead = [], link = (a, b, n) => { if (!back.has(b)) back.set(b, []); back.get(b).push(a); ahead.push([a, b, n]); };
    for (const n of look.nodes) for (const [to, stops, at] of look.steps(n)) if (!stops) link(n, to, at);
    for (const [to, by] of look.jumps) for (const [at, from] of by) for (const h of from) link(h, to, at);
    const flood = (extra) => { const ok = new Set(goal), q = [...goal]; for (const n of q) for (const p of [...back.get(n) || [], ...extra(n)]) if (!ok.has(p)) { ok.add(p); q.push(p); } return ok; };
    const walks = flood(() => []);
    // Falling takes the hero back to where they came into this place, if there is anything here to fall to.
    const harm = (r) => look.own('bomb').length || m.actors[r].some((t) => (t.a.type.startsWith('enemy:') && look.here(t)) || t.a.shoots || t.a.wakes) || look.spawned.has(r);
    const entries = new Map();
    for (const [a, b] of ahead) { const p = place(Math.floor(b / SIZE)); if (place(Math.floor(a / SIZE)) !== p || b === m.start) entries.set(b, p); }
    entries.set(m.start, place(Math.floor(m.start / SIZE)));
    const byPlace = new Map(); for (const n of look.nodes) { const r = Math.floor(n / SIZE); if (harm(r)) { const p = place(r); if (!byPlace.has(p)) byPlace.set(p, []); byPlace.get(p).push(n); } }
    const falls = flood((n) => (entries.has(n) ? byPlace.get(entries.get(n)) || [] : []));
    const outs = new Map(); for (const e of ahead) { if (!outs.has(e[0])) outs.set(e[0], []); outs.get(e[0]).push(e); }
    for (let [a, b, n] of ahead) {
      if (!walks.has(a) || walks.has(b)) continue;
      firm ||= new Look(m, 'sure', { without: f }).run();
      if (!firm.nodes.has(a) || !firm.nodes.has(b)) continue;
      // Stepping onto a way down is stepping through it.
      if (!n && outs.get(b)?.length === 1 && outs.get(b)[0][2]) [[a, b, n]] = outs.get(b);
      const key = n ? `${n.at.file} ${n.at.line}` : `${Math.floor(a / SIZE)} ${Math.floor(b / SIZE)}`;
      if (!told.has(key)) told.set(key, { a, b, n, fall: falls.has(b), without: [] });
      told.get(key).without.push(f);
      if (!falls.has(b)) told.get(key).fall = false;
    }
  }
  for (const { a, b, n, fall, without } of told.values()) {
    const r = Math.floor(b / SIZE), gate = n || m.actors[r].find((t) => t.a.type === 'oneway' && m.at(rooms[r], t.a.x, t.a.y) === b)?.n || m.blocks.room.get(rooms[Math.floor(a / SIZE)]);
    const lacking = without.includes(null) ? '' : ` without ${list(without.map((id) => `the ${name(id)}`)).replace(/ and (?=[^,]*$)/, ' or ')}`;
    report(ending && !fall ? 'certain' : 'likely', gate, `Going from ${spot(a)} to ${spot(b)}${lacking} leaves the hero stuck: ${ending ? 'nothing leads on to the ending from there' : 'there is no way back'}${fall ? ', except by falling and waking up elsewhere' : ''}.`);
  }
}
