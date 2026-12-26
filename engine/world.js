// The world scene. A map is a grid of rooms, and each room fills the screen under the status bar.
// Walking off an edge slides to the next room. Positions are always relative to the current room.
import { TILE, W, H } from './gfx.js';
import { DIRS } from './input.js';
import { UI } from './ui.js';
import { actorTypes } from './actors.js';
import { Player } from './player.js';
import { addItem, heal } from './state.js';

export const HUD = 48, COLS = 16, ROWS = 12, RW = COLS * TILE, RH = ROWS * TILE;
const SLIDE = 36;

export const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export class World {
  constructor(engine, game, state) {
    Object.assign(this, { engine, game, state });
    this.ui = new UI(engine);
    this.busy = false;     // true while a script is running, so nobody moves
    this.shake = 0;
    this.shop = null;
    this.player = new Player(this);
    this.load(state.at);
  }

  sfx(name) { this.engine.audio.effect(name); }

  // ---- maps and rooms ----
  load({ map, rx = 0, ry = 0, x, y, dir = 'down' }) {
    const def = this.game.maps[map];
    if (!def) throw new Error(`Unknown map "${map}"`);
    // Entering another map sets the place to come back to. Loading a save keeps the one it holds.
    const newMap = this.mapId && this.mapId !== map;
    this.mapId = map; this.map = def;
    this.player.place(x * TILE, y * TILE, dir);
    if (newMap) this.state.checkpoint = { map, rx, ry, x, y, dir };
    this.enterRoom(rx, ry);
    this.engine.audio.play(def.music);
  }

  roomAt(rx, ry) { const id = this.map.rooms[ry]?.[rx]; return id ? this.game.rooms[id] : null; }

  enterRoom(rx, ry) {
    this.rx = rx; this.ry = ry;
    this.room = this.roomAt(rx, ry);
    if (!this.room) throw new Error(`Map "${this.mapId}" has no room at ${rx},${ry}`);
    this.roomKey = `${this.mapId}/${rx},${ry}`;
    this.state.seen[this.roomKey] = true;
    const p = this.player;
    this.state.at = { map: this.mapId, rx, ry, x: p.x / TILE, y: p.y / TILE, dir: p.dir };
    this.actors = []; this.pending = []; this.queue = [];
    const specs = this.room.actors || [];
    const solved = this.flag(`${this.roomKey}/clear`) && specs.some((s) => s.appears === 'clear' || s.opens === 'clear');
    specs.forEach((spec, i) => {
      const id = `${this.roomKey}/${spec.id || i}`;
      if (this.flag(id + '/gone')) return;
      if (spec.when && !spec.when(this.state)) return;
      if (solved && actorTypes[spec.type]?.enemy) return;
      const s = { ...spec, id, tag: spec.id };
      if (spec.appears && !this.flag(`${this.roomKey}/${spec.appears}`)) this.pending.push(s);
      else this.spawn(s);
    });
    this.hadEnemies = this.actors.some((a) => a.enemy);
    // Do not re-trigger a warp the player is already standing on.
    this.warpArmed = !this.warpUnderPlayer();
    this.trigger('enter');
  }

  // Lines up the room's scripts for an event. They run once the hero is free to act.
  trigger(event, test = () => true) {
    (this.room.events || []).forEach((ev, i) => {
      const id = `${this.roomKey}/event${i}`;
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
    a.init?.(this);
    this.actors.push(a);
    return a;
  }

  kill(a) { a.dead = true; }
  forget(a) { a.dead = true; this.setFlag(a.id + '/gone'); }

  // ---- tiles and collision ----
  tile(tx, ty) { return this.game.tiles[this.room.art[ty]?.[tx]] || null; }

  box(a, x = a.x, y = a.y) { return { x: x + a.ox, y: y + a.oy, w: a.w, h: a.h }; }

  blocked(a, x, y) {
    const b = this.box(a, x, y);
    const x2 = b.x + b.w - 0.01, y2 = b.y + b.h - 0.01;
    for (const [px, py] of [[b.x, b.y], [x2, b.y], [b.x, y2], [x2, y2]]) {
      const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) {
        // Only the player may leave, and only where another room exists.
        if (a !== this.player || !this.roomAt(this.rx + Math.sign(Math.floor(tx / COLS)), this.ry + Math.sign(Math.floor(ty / ROWS)))) return true;
        continue;
      }
      if (this.tile(tx, ty)?.solid) return true;
    }
    const now = this.box(a);
    for (const o of [...this.actors, this.player]) {
      if (o === a || o.dead || !o.solid) continue;
      if (o === this.player && a.enemy) continue;
      const ob = this.box(o);
      if (overlap(b, ob) && !overlap(now, ob)) return true;
    }
    return false;
  }

  // Moves by whole or part pixels. Returns false if something was in the way.
  move(a, dx, dy) {
    if (this.blocked(a, a.x + dx, a.y + dy)) return false;
    a.x += dx; a.y += dy;
    return true;
  }

  // ---- hitting things ----
  // Tries a blow against every actor in `box`. `kind` is 'sword', 'beam' or 'blast'.
  strike(box, kind, dmg, dir, already = new Set()) {
    let hit = false;
    for (const a of [...this.actors]) {
      if (a.dead || already.has(a) || !a.hit || a.z > 6 || !overlap(box, this.box(a))) continue;
      already.add(a);
      if (a.hit(this, { kind, dmg, dir }) !== false) hit = true;
    }
    return hit;
  }

  drop(x, y, table) {
    if (this.tile(Math.floor((x + 8) / TILE), Math.floor((y + 8) / TILE))?.solid) return;
    let r = Math.random();
    for (const [what, chance] of Object.entries(table || {})) {
      // Tools only drop once the hero has found their first one.
      if (this.game.items[what].equip && !this.flag(`got/${what}`)) continue;
      if (r < chance) { this.spawn({ type: 'pickup', item: what, px: x, py: y, life: 480 }); return; }
      r -= chance;
    }
  }

  // ---- scripts ----
  // Runs an async script with the world paused.
  async run(script) {
    if (this.busy) return;
    this.busy = true;
    this.ui.top = this.player.y > RH / 2 - 8;
    try { await script(this); } finally { this.busy = false; }
  }

  say(text, name) { return this.ui.say(text, { name }); }
  ask(text, options, name) { return this.ui.ask(text, options, { name }); }

  // Adds something to the hero's belongings without any fuss.
  collect(id, n = this.game.items[id].amount || 1) {
    const def = this.game.items[id], st = this.state;
    if (def.kind === 'coins') st.coins += n;
    else if (def.kind === 'key') st.keys += n;
    else if (def.kind === 'heal') this.heal(n);
    else if (def.kind === 'heart') { st.maxHp += 2 * n; st.hp = st.maxHp; }
    else {
      addItem(st, id, n);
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

  heal(n) { return heal(this.state, n); }

  // ---- each step ----
  warpUnderPlayer() {
    const b = this.box(this.player);
    const tx = Math.floor((b.x + b.w / 2) / TILE), ty = Math.floor((b.y + b.h / 2) / TILE);
    return (this.room.warps || []).find((w) => w.x === tx && w.y === ty);
  }

  update(e) {
    if (this.shake) this.shake--;
    if (this.slide) { if (++this.slide.n >= SLIDE) this.slide = null; return; }
    if (this.busy) return;
    if (this.queue.length) { this.run(this.queue.shift()); return; }
    this.state.frames++;
    if (e.input.pressed('start')) { this.sfx('ok'); e.push(this.game.pauseScene(this)); return; }
    this.player.update(e.input);
    if (this.busy) return;
    for (const a of [...this.actors]) if (!a.dead) this.updateActor(a);
    this.actors = this.actors.filter((a) => !a.dead);
    if (this.hadEnemies && !this.actors.some((a) => a.enemy)) { this.hadEnemies = false; this.emit('clear'); }
    if (this.state.hp <= 0) { this.fall(); return; }

    this.checkSteps();
    const warp = this.warpUnderPlayer();
    if (!warp) this.warpArmed = true;
    else if (this.warpArmed) { this.warp(warp.to, warp.sound); return; }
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

  updateActor(a) {
    a.t++;
    if (a.inv) a.inv--;
    if (a.knock) {
      const [dx, dy] = DIRS[a.knock.dir];
      if (!a.heavy) this.move(a, dx * 3, dy * 3);
      if (--a.knock.n <= 0) a.knock = null;
    } else if (a.stun) a.stun--;
    else a.update?.(this);
    if (a.enemy && a.touch && !a.dead && a.z < 8 && overlap(this.box(a), this.box(this.player))) this.player.hurt(a.touch, a);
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
    const old = this.engine.gfx.make(RW, RH);
    this.drawRoom(this.on(old.getContext('2d')), this.room, false);
    const from = { x: p.x, y: p.y };
    if (dx) p.x = dx > 0 ? -p.ox : RW - p.w - p.ox;
    if (dy) p.y = dy > 0 ? -p.oy : RH - p.h - p.oy;
    p.stopAction();
    this.enterRoom(this.rx + dx, this.ry + dy);
    this.slide = { n: 0, dx, dy, old, from: { x: from.x - dx * RW, y: from.y - dy * RH } };
  }

  async fall() {
    this.busy = true;
    this.engine.audio.stop();
    this.sfx('fall');
    const spin = ['down', 'left', 'up', 'right'];
    for (let i = 0; i < 12; i++) { this.player.dir = spin[i % 4]; await this.engine.wait(5); }
    await this.engine.transition(() => this.engine.push(this.game.gameOverScene(this)));
  }

  // Comes back at the last map entrance with three hearts.
  revive() {
    this.state.hp = Math.min(6, this.state.maxHp);
    this.player.reset();
    this.load(this.state.checkpoint);
    this.busy = false;
  }

  // ---- drawing ----
  // A drawing surface that shares the sprite cache but paints somewhere else.
  on(ctx) { const g = Object.create(this.engine.gfx); g.ctx = ctx; return g; }

  background(room, frame) {
    const key = `room|${this.mapId}|${this.game.roomId(room)}|${frame}`;
    const cache = this.engine.gfx.cache;
    if (!cache.has(key)) {
      const c = this.engine.gfx.make(RW, RH), g = this.on(c.getContext('2d'));
      room.art.forEach((row, y) => [...row].forEach((ch, x) => {
        const t = this.game.tiles[ch];
        if (!t) throw new Error(`Room "${this.game.roomId(room)}" uses unknown tile "${ch}"`);
        if (t.sprites) g.sprite(t.sprites[frame % t.sprites.length], this.map.recolor?.[t.pal] || t.pal, x * TILE, y * TILE);
      }));
      cache.set(key, c);
    }
    return cache.get(key);
  }

  drawRoom(g, room, withPlayer = true) {
    g.ctx.drawImage(this.background(room, (this.engine.frame >> 5) % 2), 0, 0);
    const list = withPlayer ? [...this.actors, this.player] : [...this.actors];
    list.sort((a, b) => (a.layer || 0) - (b.layer || 0) || a.y + a.oy + a.h - (b.y + b.oy + b.h));
    for (const a of list) if (!(a.inv && a !== this.player && a.inv % 4 < 2)) a.draw(g, this);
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
      p.x = s.from.x + (to.x - s.from.x) * k; p.y = s.from.y + (to.y - s.from.y) * k;
      p.draw(v, this);
      Object.assign(p, to);
      v.ctx.restore();
    } else this.drawRoom(v, this.room);
    const jolt = this.shake ? (this.shake % 4 < 2 ? 2 : -2) : 0;
    g.ctx.drawImage(view, 0, HUD + jolt);
    this.game.drawHud(g, this);
  }
}
