// The world scene. A map is a grid of rooms, and each room fills the screen under the status bar.
// Walking off an edge slides to the next room. Positions are always relative to the current room.
import { TILE, W, H } from './gfx.js';
import { DIRS } from './input.js';
import { chance } from './luck.js';
import { UI } from './ui.js';
import { actorTypes } from './registry.js';
import './actors.js';
import { Player } from './player.js';
import { addItem, addKeys, heal } from './state.js';
import { fit, roomKey } from './saves.js';
import { darken } from './dark.js';
import { Pets } from './pets.js';
import { drawFog, drawFalling, tint, blend, sinceFlash } from './weather.js';
import { Notices, mark } from './journal.js';
import { CodeEntry } from './code.js';
import { Terminal } from './terminal.js';
import * as countdown from './countdown.js';
import { weatherOn, hourOf, isNight, darkness, tick, skipTo } from './sky.js';

export const HUD = 48, COLS = 16, ROWS = 12, RW = COLS * TILE, RH = ROWS * TILE;
const SLIDE = 36;

export const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export class World {
  constructor(engine, game, state) {
    Object.assign(this, { engine, game, state });
    if (game.clock) state.clock ??= game.clock.starts * 60;
    this.ui = new UI(engine);
    this.busy = false;     // true while a script is running, so nobody moves
    this.cut = false;      // true if a countdown ran out in the middle of that script, so it ends there
    this.shake = 0;
    this.fallen = {};      // beaten enemies, by room. They stay down for a while
    this.trail = [];       // rooms visited, latest first
    this.notices = new Notices();
    this.player = new Player(this);
    this.pets = new Pets(this);
    const { moved, lost } = fit(game, state);
    if (lost.length) console.warn(`This save is from before a change to the script, and these notes in it no longer fit anything: ${lost.join(', ')}`);
    this.load(state.at);
    // What stood there may have changed since, or be back where it was.
    this.stepClear(true);
    if (moved) this.queue.unshift(() => this.say('The place where you saved has changed, so you wake somewhere else.'));
  }

  sfx(name) { this.engine.audio.effect(name); }

  // ---- maps and rooms ----
  load({ map, rx = 0, ry = 0, x, y, dir = 'down' }) {
    const def = this.game.maps[map];
    if (!def) throw new Error(`Unknown map "${map}"`);
    // Coming into another place sets where to come back to. The maps of one dungeon count as one place.
    // Loading a save keeps the one it holds.
    const newPlace = this.mapId && this.mapId !== map && !(def.dungeon && def.dungeon === this.state.dungeon);
    this.mapId = map; this.map = def;
    // Nobody is still at the terminal once they are somewhere else.
    for (const s of this.engine.scenes.filter((x) => x.prompt && x.w === this)) s.close();
    this.state.dungeon = def.dungeon || '';
    this.lastTile = null;
    this.player.place(x * TILE, y * TILE, dir);
    this.pets.gather();
    if (newPlace) { this.state.entrance = { map, rx, ry, x, y, dir }; this.state.checkpoint = { map, rx, ry, x, y, dir }; }
    this.enterRoom(rx, ry);
    this.air = { kind: this.sky.weather, since: -Infinity };
    this.engine.audio.play(def.music);
  }

  roomAt(rx, ry) { const id = this.map.rooms[ry]?.[rx]; return id ? this.game.rooms[id] : null; }

  enterRoom(rx, ry) {
    this.leaveRoom();
    this.rx = rx; this.ry = ry;
    this.room = this.roomAt(rx, ry);
    if (!this.room) throw new Error(`Map "${this.mapId}" has no room at ${rx},${ry}`);
    this.roomKey = roomKey(this.room.id);
    this.state.seen[this.roomKey] = true;
    this.art = this.artOf(this.room);
    this.down = this.recall();
    const p = this.player;
    if (!p.sail) this.markSpot();
    this.actors = []; this.pending = []; this.queue = [];
    this.lit = !this.room.dark; this.used = {}; this.freeze = 0; this.maze = 0; this.loops = 0;
    const specs = this.room.actors || [];
    this.solved = this.flag(`${this.roomKey}/clear`) && specs.some((s) => s.appears === 'clear' || s.opens === 'clear' || s.after === 'clear');
    this.born = [];
    this.sky = this.lookUp(); this.late = [];
    specs.forEach((spec) => {
      const id = this.idOf(spec);
      if (this.flag(id + '/gone')) return;
      if (spec.when && !spec.when(this.state)) return;
      if (this.isDown(spec, id)) {
        // Whatever it was carrying is still here if the hero left it behind.
        if (spec.carries && !this.flag(id + '/carried/gone')) this.spawn({ type: 'treasure', item: spec.carries, x: spec.x, y: spec.y, id: id + '/carried', quiet: true });
        return;
      }
      this.bringIn(spec, id);
    });
    this.hadEnemies = this.foes().length > 0;
    // Do not re-trigger a warp the player is already standing on.
    this.warpArmed = !this.warpUnderPlayer();
    // Before the room's own scripts start, so a save never catches one halfway through.
    if (this.game.autosave && this.state.frames) this.game.save?.(this);
    this.trigger('enter');
  }

  idOf(spec) { return `${this.roomKey}/${spec.mark}`; }
  isDown(spec, id) { return this.down.has(id) || (this.solved && !!actorTypes[spec.type]?.enemy); }
  // Puts something from the room's script in its place, or keeps it back until the event it waits for.
  bringIn(spec, id) {
    const s = { ...spec, id, tag: spec.id, origin: id };
    if (spec.appears && !this.flag(`${this.roomKey}/${spec.appears}`)) { this.pending.push(s); return null; }
    return this.spawn(s);
  }

  // ---- time and weather ----
  lookUp() {
    const s = this.state, c = this.game.clock;
    return { weather: weatherOn(this.game, s, this.mapId), hour: c && hourOf(s), night: c && isNight(c, s) };
  }
  // When the hour or the weather turns, whatever depends on it comes or goes, and the room's events for it run.
  turn() {
    const was = this.sky, now = this.sky = this.lookUp();
    if (now.hour === was.hour && now.night === was.night && now.weather === was.weather) return;
    this.late = [];
    const foes = this.foes().length;
    (this.room.actors || []).forEach((spec) => {
      if (!spec.live) return;
      const id = this.idOf(spec), here = this.actors.filter((a) => a.origin === id && !a.dead);
      if (!spec.when(this.state)) {
        for (const a of here) { this.kill(a); if (!a.hidden) this.spawn({ type: 'puff', px: a.x + a.ox + a.w / 2 - 8, py: a.y + a.oy + a.h / 2 - 8 }); }
        this.pending = this.pending.filter((s) => s.id !== id);
        // It left, so it doesn't count as beaten.
        if (here.length) this.born = this.born.filter((b) => b !== id);
      } else if (!here.length && !this.pending.some((s) => s.id === id) && !this.born.includes(id) && !this.flag(id + '/gone') && !this.isDown(spec, id)) this.late.push([spec, id]);
    });
    this.actors = this.actors.filter((a) => !a.dead);
    if (foes && !this.foes().length) this.hadEnemies = false;
    if (now.hour !== was.hour) this.trigger('hour', (ev) => ev.hour === now.hour);
    if (now.night !== was.night) this.trigger(now.night ? 'night' : 'day');
    if (now.weather !== was.weather) this.trigger('weather', (ev) => !ev.weather || ev.weather === now.weather);
  }
  // Newcomers wait until the hero isn't standing right where they arrive.
  arrive() {
    const p = this.player;
    this.late = this.late.filter(([spec, id]) => {
      if (Math.hypot(spec.x * TILE - p.x, spec.y * TILE - p.y) < 40) return true;
      const a = this.bringIn(spec, id);
      if (a) { this.spawn({ type: 'puff', px: a.x, py: a.y }); this.hadEnemies ||= this.foes().length > 0; }
      return false;
    });
  }
  skipTo(hour) { skipTo(this.state, hour); this.turn(); }
  // What the weather sounds like: thunder now and then, and how hard the rain falls, from 0 to 1.
  weatherSound(e) {
    const kind = this.sky.weather;
    if (kind === 'storm' && sinceFlash(e.frame) === 40) e.audio.thunder();
    return kind === 'storm' ? 1 : kind === 'rain' ? 0.5 : 0;
  }

  // ---- enemies stay down for a while ----
  // Notes which of this room's enemies are beaten. One that split, or left something behind, counts once all of it is.
  leaveRoom() {
    if (!this.room) return;
    const up = new Set(this.actors.filter((a) => !a.dead && (a.id === a.origin || !a.invincible)).map((a) => a.origin));
    const down = this.born.filter((id) => !up.has(id)), all = this.born.length === down.length;
    // Leaving with something still to beat must never leave the room impossible to clear.
    if (!(all && this.hadEnemies)) for (const id of down) (this.fallen[this.roomKey] ||= new Set()).add(id);
    this.trail = [this.roomKey, ...this.trail.filter((k) => k !== this.roomKey)];
  }
  // The enemies still down in this room. They are back once the hero has been through enough other rooms.
  recall() {
    const since = this.trail.indexOf(this.roomKey);
    if (since >= this.map.remembers) delete this.fallen[this.roomKey];
    return this.fallen[this.roomKey] || new Set();
  }

  // ---- terrain that scripts change ----
  artOf(room) {
    const changed = this.state.terrain[room.id];
    return changed ? room.art.map((row, y) => [...row].map((ch, x) => changed[`${x},${y}`] ?? ch).join('')) : room.art;
  }
  // Changes tiles for good. `next(ch, x, y)` gives the new tile, or nothing to leave it. Without `next`, puts everything back.
  change(id, next) {
    const room = id ? this.game.rooms[id] : this.room, t = this.state.terrain;
    if (!next) delete t[room.id];
    else this.artOf(room).forEach((row, y) => [...row].forEach((ch, x) => { const to = next(ch, x, y); if (to && to !== ch) (t[room.id] ||= {})[`${x},${y}`] = to; }));
    if (room !== this.room) return;
    this.art = this.artOf(room);
    this.stepClear();
  }
  // If the ground under the hero turned solid, puts them on the nearest open tile. `all` looks for things in the way too.
  stepClear(all) {
    const p = this.player, stuck = (x, y) => { const b = this.box(p, x, y); return [[b.x, b.y], [b.x + b.w - 0.01, b.y], [b.x, b.y + b.h - 0.01], [b.x + b.w - 0.01, b.y + b.h - 0.01]].some(([a, c]) => this.tile(Math.floor(a / TILE), Math.floor(c / TILE))?.solid); };
    const inWay = (x, y) => all && this.actors.some((a) => a.solid && !a.oneWay && !a.hidden && overlap(this.box(a), this.box(p, x, y)));
    if (!inWay(p.x, p.y) && !stuck(p.x, p.y)) return;
    const spots = [];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (!this.tile(x, y).solid && !this.blocked(p, x * TILE, y * TILE) && !inWay(x * TILE, y * TILE)) spots.push([x * TILE, y * TILE]);
    const near = spots.sort((a, b) => Math.hypot(a[0] - p.x, a[1] - p.y) - Math.hypot(b[0] - p.x, b[1] - p.y))[0];
    if (near) { [p.x, p.y] = near; p.stopAction(); }
  }

  // Every save, however it's made, picks up again at state.at: where the hero came into this room, where they last stepped
  // off a raft, or a `checkpoint` they've passed in it. Never in the middle of a crossing.
  get spot() { const p = this.player; return { room: this.room.id, map: this.mapId, rx: this.rx, ry: this.ry, x: p.x / TILE, y: p.y / TILE, dir: p.dir }; }
  markSpot() { this.state.at = this.spot; }

  // Enemies that must fall before the room counts as clear.
  foes() { return this.actors.filter((a) => a.enemy && !a.dead && !a.invincible); }

  // The strongest thing of one kind that the hero owns, such as 'sword' or 'raft'.
  best(kind) {
    let top = null;
    for (const id in this.state.items) { const d = this.game.items[id]; if (d?.kind === kind && (!top || d.power > top.power)) top = d; }
    return top;
  }

  // Lines up the room's scripts for an event. They run once the hero is free to act.
  trigger(event, test = () => true) {
    (this.room.events || []).forEach((ev) => {
      const id = `${this.roomKey}/${ev.mark}`;
      if (ev.on !== event || !test(ev) || (ev.once && this.flag(id)) || (ev.when && !ev.when(this.state))) return;
      this.queue.push(async () => { if (ev.once) this.setFlag(id); await ev.script(this); });
    });
  }

  flag(k) { return !!this.state.flags[k]; }
  setFlag(k, v = true) { if (v) this.state.flags[k] = true; else delete this.state.flags[k]; }

  // Something happened in this room ('clear' or 'switch'). Hidden things appear and shutters open.
  emit(event) {
    if (this.flag(`${this.roomKey}/${event}`)) return;
    this.setFlag(`${this.roomKey}/${event}`);
    const show = this.pending.filter((s) => s.appears === event);
    this.pending = this.pending.filter((s) => s.appears !== event);
    show.forEach((s) => { const a = this.spawn(s); this.spawn({ type: 'puff', px: a.x, py: a.y }); });
    let opened = false;
    for (const a of this.actors) if (a.opens === event) { a.open?.(this); opened = true; }
    if (show.length || opened) this.sfx('secret');
    this.trigger(event);
  }

  // Specs give a tile (x, y), or exact pixels (px, py).
  spawn(spec) {
    const type = actorTypes[spec.type];
    if (!type) throw new Error(`Unknown actor type "${spec.type}"`);
    const a = { w: 16, h: 16, ox: 0, oy: 0, dir: 'down', t: 0, inv: 0, stun: 0, knock: null, z: 0, ...type, ...spec };
    a.x = spec.px ?? spec.x * TILE; a.y = spec.py ?? spec.y * TILE;
    a.maxHp = a.hp;
    if (a.origin === a.id && a.id && (a.enemy || a.wakes)) this.born.push(a.id);
    a.init?.(this);
    this.actors.push(a);
    return a;
  }

  kill(a) { a.dead = true; }
  // Removes something for good, and passes on the event it was set to fire.
  forget(a) {
    a.dead = true;
    this.setFlag(a.id + '/gone');
    if (a.type === 'crack' || a.type === 'lock') this.openFarSide(a);
    if (a.fires) this.emit(a.fires);
  }
  // A door or weak wall on the edge of a room often has its other half in the next one. Opening either opens both.
  openFarSide(a) {
    const x = Math.round(a.x / TILE), y = Math.round(a.y / TILE);
    const dx = x === 0 ? -1 : x === COLS - 1 ? 1 : 0, dy = y === 0 ? -1 : y === ROWS - 1 ? 1 : 0;
    for (const [sx, sy] of [[dx, 0], [0, dy]]) {
      const next = (sx || sy) && this.roomAt(this.rx + sx, this.ry + sy);
      if (!next) continue;
      const i = next.actors.findIndex((s) => s.type === a.type && s.x === (sx ? COLS - 1 - x : x) && s.y === (sy ? ROWS - 1 - y : y));
      if (i < 0) continue;
      const key = roomKey(next.id), spec = next.actors[i];
      this.setFlag(`${key}/${spec.mark}/gone`);
      if (spec.fires) this.setFlag(`${key}/${spec.fires}`);
    }
  }

  // ---- tiles and collision ----
  tile(tx, ty) { return this.game.tiles[this.art[ty]?.[tx]] || null; }

  box(a, x = a.x, y = a.y) { return { x: x + a.ox, y: y + a.oy, w: a.w, h: a.h }; }

  blocked(a, x, y) {
    const b = this.box(a, x, y);
    const x2 = b.x + b.w - 0.01, y2 = b.y + b.h - 0.01;
    for (const [px, py] of [[b.x, b.y], [x2, b.y], [b.x, y2], [x2, y2]]) {
      const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) {
        if (a === this.player && this.room.maze) continue;
        // Only the player may leave, and only where another room exists.
        if (a !== this.player || !this.roomAt(this.rx + Math.sign(Math.floor(tx / COLS)), this.ry + Math.sign(Math.floor(ty / ROWS)))) return true;
        if (this.gateAhead(tx, ty, a.dir)) return true;
        continue;
      }
      const l = a === this.player && a.ladder;
      if (this.tile(tx, ty)?.solid && !(l && l.x === tx * TILE && l.y === ty * TILE)) return true;
    }
    const now = this.box(a);
    for (const o of [...this.actors, this.player]) {
      if (o === a || o.dead || !o.solid || o.hidden) continue;
      if (o.oneWay && a === this.player && a.dir === o.oneWay) continue;
      if (o === this.player && a.enemy) continue;
      const ob = this.box(o);
      if (overlap(b, ob) && !overlap(now, ob)) return true;
    }
    return false;
  }

  // A one-way gate just over the edge, in the next room, holds the hero back from this side too.
  gateAhead(tx, ty, dir) {
    const next = this.roomAt(this.rx + Math.floor(tx / COLS), this.ry + Math.floor(ty / ROWS));
    return !!next?.actors?.some((s) => s.type === 'oneway' && s.dir !== dir && s.x === (tx + COLS) % COLS && s.y === (ty + ROWS) % ROWS && !s.appears && (!s.when || s.when(this.state)));
  }

  // Moves by whole or part pixels. Returns false if something was in the way.
  move(a, dx, dy) {
    if (this.blocked(a, a.x + dx, a.y + dy)) return false;
    a.x += dx; a.y += dy;
    return true;
  }

  // ---- hitting things ----
  // Tries a blow against every actor in `box`. `kind` is 'sword', 'beam', 'arrow', 'boomerang',
  // 'fire', 'magic', 'bomb' or 'flute'.
  strike(box, kind, dmg, dir, already = new Set()) {
    let hit = false;
    for (const a of [...this.actors]) {
      if (a.dead || a.hidden || already.has(a) || !a.hit || a.z > 6 || !overlap(box, this.box(a))) continue;
      already.add(a);
      if (a.hit(this, { kind, dmg, dir }) !== false) hit = true;
    }
    return hit;
  }

  // Sends a shot from an actor. `at: 'hero'` aims it, and `spread` fans out that many.
  shoot(from, name, { at, dir = from.dir, spread = 1 } = {}) {
    if (from.enemy && this.freeze) return;
    const s = { ...(this.game.shots[name] || {}) }, b = this.box(from);
    const px = b.x + b.w / 2 - 8, py = b.y + b.h / 2 - 8, speed = s.speed || (at ? 1.7 : 2);
    if (!at) this.spawn({ type: 'shot', ...s, speed, px, py, dir });
    else {
      const mid = Math.atan2(this.player.y - py, this.player.x - px);
      for (let i = 0; i < spread; i++) {
        const a = mid + (i - (spread - 1) / 2) * 0.38, c = Math.cos(a), n = Math.sin(a);
        this.spawn({ type: 'shot', ...s, px, py, vx: c * speed, vy: n * speed, dir: Math.abs(c) > Math.abs(n) ? (c < 0 ? 'left' : 'right') : (n < 0 ? 'up' : 'down') });
      }
    }
    this.sfx('shoot');
  }

  // A random tile that passes the test, or null.
  someTile(test) {
    const all = [];
    for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) if (test(this.tile(x, y), x, y)) all.push([x, y]);
    return all.length ? all[Math.floor(chance() * all.length)] : null;
  }

  drop(x, y, table) {
    if (this.tile(Math.floor((x + 8) / TILE), Math.floor((y + 8) / TILE))?.solid) return;
    let r = chance();
    for (const [what, odds] of Object.entries(table || {})) {
      // Tools only drop once the hero has found their first one.
      if (this.game.items[what].equip && !this.flag(`got/${what}`)) continue;
      if (r < odds) { this.spawn({ type: 'pickup', item: what, px: x, py: y, life: 480 }); return; }
      r -= odds;
    }
  }

  // ---- scripts ----
  // Runs an async script with the world paused.
  async run(script) {
    if (this.busy) return;
    this.busy = true;
    this.ui.top = this.player.y > RH / 2 - 8;
    try { await script(this); } finally { this.busy = false; this.cut = false; }
  }

  say(text, name) { return this.ui.say(text, { name }); }
  ask(text, options, name) { return this.ui.ask(text, options, { name }); }

  // Asks for a code. Gives back what was typed, or null if the player left.
  code(options) { return this.engine.push(new CodeEntry(this, options)).next(); }
  // Opens a terminal and leaves it up. Its `next()` waits for a line to be picked.
  terminal(id, choosing) { return this.engine.push(new Terminal(this, this.game.terminals[id], choosing)); }

  // One step of the countdown, if there is one. At zero its scene goes to the front of the queue, and this gives true.
  countDown() {
    if (!countdown.tick(this)) return false;
    const { then } = this.state.countdown;
    // It stays in the save until the scene starts, so nothing can slip in between and lose it.
    this.queue.unshift(async () => { delete this.state.countdown; await this.game.scenes[then]?.(this); });
    return true;
  }

  // Adds something to the hero's belongings without any fuss.
  collect(id, n = this.game.items[id].amount || 1) {
    const def = this.game.items[id], st = this.state;
    if (def.kind === 'coins') st.coins = Math.min(def.max || Infinity, st.coins + n);
    else if (def.kind === 'key') addKeys(st, n);
    else if (def.kind === 'map' || def.kind === 'compass') (st.charts[st.dungeon] ||= {})[def.kind] = true;
    else if (def.kind === 'freeze') this.freeze = Infinity;
    else if (def.kind === 'heal') this.heal(n);
    else if (def.kind === 'heart') { st.maxHp += 2 * n; st.hp = st.maxHp; }
    else {
      addItem(st, id, n);
      const max = st.limits[id] || def.max;
      if (max && st.items[id] > max) st.items[id] = max;
      if (def.equip && !st.equipped) st.equipped = id;
    }
    this.setFlag(`got/${id}`);
  }

  // Gives something and shows the hero holding it up.
  async give(id, n = this.game.items[id].amount || 1) {
    const def = this.game.items[id];
    this.collect(id, n);
    this.player.holding = def;
    this.sfx('fanfare');
    await this.engine.wait(24);
    await this.say(def.found.replace('#', n));
    this.player.holding = null;
  }

  // Starts a quest in the journal, or finishes it.
  quest(id, to, quiet) {
    if (mark(this.state, id, to) && !quiet) this.notices.add(id, to, this.game.quests[id].title);
  }

  // Keeps a clue to read again later.
  clue(id, quiet) {
    if (this.state.clues[id]) return;
    this.state.clues[id] = true;
    if (!quiet) this.notices.add(`clue ${id}`, 'clue', this.game.clues[id].title);
  }

  heal(n) { return heal(this.state, n); }
  // Takes half hearts, unless developer mode is on. `least` is where it stops.
  lose(n, least = 0) { if (!this.engine.dev && this.state.hp > least) this.state.hp = Math.max(least, this.state.hp - n); }

  // ---- each step ----
  warpUnderPlayer() {
    const b = this.box(this.player);
    const tx = Math.floor((b.x + b.w / 2) / TILE), ty = Math.floor((b.y + b.h / 2) / TILE);
    const here = (this.room.warps || []).filter((w) => w.x === tx && w.y === ty);
    return here.find((w) => this.isOpen(w)) || here[0];
  }
  isOpen(warp) { return !warp.when || !!warp.when(this.state); }

  update(e) {
    if (this.shake) this.shake--;
    if (this.slide) { if (++this.slide.n >= SLIDE) this.slide = null; return; }
    if (this.busy) return;
    if (this.queue.length) { this.run(this.queue.shift()); return; }
    if (this.state.hp <= 0) { this.fall(); return; }
    this.state.frames++;
    this.notices.update(this);
    if (this.countDown()) return;
    if (this.game.clock) tick(this.game.clock, this.state);
    this.turn();
    if (this.late.length) this.arrive();
    if (e.input.pressed('start')) { this.sfx('ok'); e.push(this.game.pauseScene(this)); return; }
    this.player.update(e.input);
    if (this.busy) return;
    if (this.freeze) this.freeze--;
    for (const a of [...this.actors]) {
      if (a.dead) continue;
      if (!this.freeze || !(a.enemy || a.type === 'shot')) this.updateActor(a);
      // Time stops for an enemy once it can be hit. Until then it comes up, lands or opens, or it could never be beaten.
      else if (a.enemy && (a.hidden || a.z > 6 || a.guard?.(this))) this.updateActor(a, false);
      else if (a.inv) a.inv--; // still gets over a blow, or nothing could hit it twice
    }
    this.actors = this.actors.filter((a) => !a.dead);
    if (this.hadEnemies && !this.foes().length) { this.hadEnemies = false; this.emit('clear'); }
    // A win counts even if the hero falls or leaves in the same step. Its scripts run first, because falling or leaving clears the queue.
    if (this.busy || this.queue.length) return;
    if (this.state.hp <= 0) { this.fall(); return; }

    this.checkSteps();
    const warp = this.warpUnderPlayer();
    if (!warp) this.warpArmed = true;
    else if (this.warpArmed && this.isOpen(warp)) { this.warp(warp.to, warp.sound); return; }
    this.checkEdges();
  }

  // Fires 'step' events when the hero walks onto a new tile.
  checkSteps() {
    const b = this.box(this.player), tx = Math.floor((b.x + b.w / 2) / TILE), ty = Math.floor((b.y + b.h / 2) / TILE);
    const at = `${this.roomKey}:${tx},${ty}`;
    if (at === this.lastTile) return;
    this.lastTile = at;
    this.trigger('step', (ev) => tx >= ev.x && tx < ev.x + ev.w && ty >= ev.y && ty < ev.y + ev.h);
  }

  updateActor(a, harmful = true) {
    a.t++;
    if (a.inv) a.inv--;
    if (a.knock) {
      const [dx, dy] = DIRS[a.knock.dir];
      if (!a.heavy) this.move(a, dx * 3, dy * 3);
      if (--a.knock.n <= 0) a.knock = null;
    } else if (a.stun) a.stun--;
    else a.think ? a.think(this) : a.update?.(this);
    if (harmful && a.enemy && !a.hidden && !a.stun && !a.dead && a.z < 8 && overlap(this.box(a), this.box(this.player))) a.contact(this);
  }

  async warp(to, sound) {
    this.busy = true;
    this.sfx(sound || 'stairs');
    await this.engine.transition(() => this.load(to));
    this.busy = false;
  }

  checkEdges() {
    const p = this.player, b = this.box(p), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    let dx = 0, dy = 0;
    if (cx < 0) dx = -1; else if (cx >= RW) dx = 1; else if (cy < 0) dy = -1; else if (cy >= RH) dy = 1;
    if (!dx && !dy) return;
    const [tx, ty] = this.mazeTurn(dx, dy);
    if (tx === null) return;
    const old = this.engine.gfx.make(RW, RH);
    this.drawRoom(this.on(old.getContext('2d')), this.room, false);
    const from = { x: p.x, y: p.y };
    if (dx) p.x = dx > 0 ? -p.ox : RW - p.w - p.ox;
    if (dy) p.y = dy > 0 ? -p.oy : RH - p.h - p.oy;
    this.pets.shift(p.x - from.x, p.y - from.y);
    p.stopAction();
    const step = this.maze, loops = this.loops + 1;
    this.enterRoom(this.rx + tx, this.ry + ty);
    // Walked back into the same maze: `on loop 3` runs every third time.
    if (!tx && !ty) { this.maze = step; this.loops = loops; this.trigger('loop', (ev) => loops % ev.times === 0); }
    this.slide = { n: 0, dx, dy, old, from: { x: from.x - dx * RW, y: from.y - dy * RH } };
  }

  // In a maze room every way out leads back in, until the hero takes the right turns in order.
  mazeTurn(dx, dy) {
    const m = this.room.maze, dir = dx ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    if (!m || dir === this.room.exit) return [dx, dy];
    this.maze = m[this.maze] === dir ? this.maze + 1 : +(m[0] === dir);
    if (this.maze < m.length) return [0, 0];
    this.sfx('secret');
    return [dx, dy];
  }

  // Something seized the hero and carries them back to where they came into this place.
  async carryOff() {
    if (this.busy) return;
    this.busy = true;
    this.sfx('fall');
    await this.engine.transition(() => this.load(this.state.entrance));
    this.busy = false;
  }

  async fall() {
    this.busy = true;
    this.engine.audio.stop();
    this.sfx('fall');
    const spin = ['down', 'left', 'up', 'right'];
    for (let i = 0; i < 12; i++) { this.player.dir = spin[i % 4]; await this.engine.wait(5); }
    await this.engine.transition(() => this.engine.push(this.game.gameOverScene(this)));
  }

  // Comes back at the checkpoint with three hearts, or as many as the hero line says, and so does everything the hero had beaten.
  revive() {
    this.state.hp = Math.min(this.game.hero.wakes, this.state.maxHp);
    this.player.reset();
    this.fallen = {}; this.room = null;
    countdown.again(this.state);
    this.load(this.state.checkpoint);
    this.busy = false;
  }

  // ---- drawing ----
  // A drawing surface that shares the sprite cache but paints somewhere else.
  on(ctx) { return this.engine.gfx.on(ctx); }

  background(room, frame) {
    const art = this.artOf(room), key = `room|${this.mapId}|${room.id}|${frame}|${art === room.art ? '' : art.join('')}`;
    const cache = this.engine.gfx.cache;
    if (!cache.has(key)) {
      const c = this.engine.gfx.make(RW, RH), g = this.on(c.getContext('2d'));
      art.forEach((row, y) => [...row].forEach((ch, x) => {
        const t = this.game.tiles[ch];
        if (!t) throw new Error(`Room "${room.id}" uses unknown tile "${ch}"`);
        if (t.sprites) g.sprite(t.sprites[frame % t.sprites.length], this.map.recolor?.[t.pal] || t.pal, x * TILE, y * TILE);
      }));
      cache.set(key, c);
    }
    return cache.get(key);
  }

  drawRoom(g, room, withPlayer = true) {
    g.ctx.drawImage(this.background(room, (this.engine.frame >> 5) % 2), 0, 0);
    const list = withPlayer ? [...this.actors, ...this.pets.list(), this.player] : [...this.actors];
    list.sort((a, b) => (a.layer || 0) - (b.layer || 0) || a.y + a.oy + a.h - (b.y + b.oy + b.h));
    if (withPlayer && this.player.ladder) { const l = this.player.ladder; g.sprite(l.sprite.sprite, l.sprite.pal, l.x, l.y, { turn: l.turn }); }
    for (const a of list) if (a === this.player || (!a.hidden && !(a.inv && a.inv % 4 < 2) && !(a.unseen && !a.inv && !a.stun))) a.draw(g, this);
  }

  draw(g, e) {
    const view = (this.view ||= g.make(RW, RH)), v = this.on(view.getContext('2d'));
    v.rect(0, 0, RW, RH, 0x0f);
    if (this.slide) {
      const s = this.slide, k = s.n / SLIDE, ox = Math.round(s.dx * RW * k), oy = Math.round(s.dy * RH * k);
      v.ctx.drawImage(s.old, -ox, -oy);
      v.ctx.save();
      v.ctx.translate(s.dx * RW - ox, s.dy * RH - oy);
      this.drawRoom(v, this.room, false);
      const p = this.player, to = { x: p.x, y: p.y };
      for (const pet of this.pets.list()) pet.draw(v);
      p.x = s.from.x + (to.x - s.from.x) * k; p.y = s.from.y + (to.y - s.from.y) * k;
      p.draw(v, this);
      Object.assign(p, to);
      v.ctx.restore();
    } else this.drawRoom(v, this.room);
    if (!this.lit) darken(v, this);
    const weather = weatherOn(this.game, this.state, this.mapId);
    if (weather !== this.air.kind) this.air = { was: this.air.kind, kind: weather, since: e.frame };
    const showing = blend(this.air, e.frame), dark = this.game.clock && this.map.outdoors ? darkness(this.game.clock, this.state) : 0;
    drawFog(v, showing, e.frame, RW, RH);
    const s = this.slide, left = s ? 1 - s.n / SLIDE : 0;
    tint(v, this, showing, dark, e.frame, s ? [Math.round(s.dx * RW * left), Math.round(s.dy * RH * left)] : [0, 0]);
    drawFalling(v, showing, e.frame, RW, RH);
    const jolt = this.shake ? (this.shake % 4 < 2 ? 2 : -2) : 0;
    g.ctx.drawImage(view, 0, HUD + jolt);
    this.game.drawHud(g, this);
    countdown.drawCountdown(g, this.state);
    if (!this.busy && e.top === this) this.notices.draw(g);
  }
}
