// What the hero's B-button tools do, and the things they send into the room.
import { TILE } from './gfx.js';
import { DIRS } from './input.js';
import { addItem } from './state.js';
import { overlap } from './world.js';
import { defineActor } from './registry.js';
import { drawShot } from './actors.js';

const active = (w, type) => w.actors.some((a) => a.type === type && !a.dead);
const ahead = (w, n = 12) => { const p = w.player, [dx, dy] = DIRS[p.dir]; return { px: p.x + dx * n, py: p.y + dy * n, dir: p.dir }; };

// Each returns nothing if used, or false if it could not be.
export const tools = {
  bomb(w, d) {
    if (active(w, 'bomb')) return false;
    addItem(w.state, d.id, -1);
    w.spawn({ type: 'bomb', px: w.player.x, py: w.player.y + 2, dmg: d.power > 1 ? d.power : 4, sprite: d.sprite, pal: d.pal });
    w.sfx('move');
  },
  boomerang(w, d) {
    if (active(w, 'boomerang')) return false;
    w.spawn({ type: 'boomerang', ...ahead(w), dmg: d.power, range: d.range || 48, sprite: d.sprite, pal: d.pal, runs: d.runs, item: d.id });
    w.sfx('sword');
  },
  bow(w, d) {
    if (active(w, 'missile') || !spend(w, d)) return false;
    const s = w.game.shots[d.shot];
    w.spawn({ type: 'missile', kind: 'arrow', ...ahead(w), ...s, power: d.power, speed: Math.max(3, s.speed) });
    w.sfx('shoot');
  },
  wand(w, d) {
    if (active(w, 'missile') || !spend(w, d)) return false;
    w.spawn({ type: 'missile', kind: 'magic', ...ahead(w), ...w.game.shots[d.shot], power: d.power, ignites: !!(d.ignites && w.state.items[d.ignites]) });
    w.sfx('sword');
  },
  candle(w, d) {
    // The first candle works once in each room. power=2 has no limit.
    if (active(w, 'fire') || (d.power < 2 && w.used[d.id])) return false;
    w.used[d.id] = true;
    w.spawn({ type: 'fire', ...ahead(w), drift: 16, dmg: d.power });
    w.lit = true;
    w.sfx('shoot');
  },
  flute(w, d) {
    w.run(async () => {
      if (d.sound || w.game.sfx.flute) w.sfx(d.sound || 'flute');
      await w.engine.wait(80);
      const heard = w.strike({ x: 0, y: 0, w: 256, h: 192 }, 'flute', 1, w.player.dir);
      const before = w.queue.length;
      w.trigger('flute');
      // With nothing here to answer the tune, it does whatever the item's `on use` says.
      if (!heard && w.queue.length === before && d.onUse) await d.onUse(w);
    });
  },
  // Lights a dark room without any fire. Anywhere else it does whatever the item's `on use` says.
  lamp(w, d) {
    if (w.lit) { if (d.onUse) w.run(() => d.onUse(w)); return; }
    w.lit = true;
    w.sfx(d.sound || 'secret');
  },
  bait(w, d) {
    if (active(w, 'bait')) return false;
    addItem(w.state, d.id, -1);
    w.spawn({ type: 'bait', ...ahead(w), sprite: d.sprite, pal: d.pal });
    w.sfx('move');
  },
};

function spend(w, d) {
  if (!d.ammo) return true;
  const kind = w.game.items[d.ammo].kind, have = kind === 'coins' ? w.state.coins : w.state.items[d.ammo] || 0;
  if (have < d.cost) { w.sfx('deny'); return false; }
  if (kind === 'coins') w.state.coins -= d.cost; else addItem(w.state, d.ammo, -d.cost);
  return true;
}

export function useTool(w, id) {
  const d = w.game.items[id];
  if (tools[d.kind]) tools[d.kind](w, d);
  else if (d.onUse) w.run(() => d.onUse(w));
}

const gone = (a) => a.x < -10 || a.y < -10 || a.x > 250 || a.y > 186;

// Arrows and spells from the hero.
defineActor('missile', {
  ox: 4, oy: 4, w: 8, h: 8,
  update(w) {
    const [dx, dy] = DIRS[this.dir];
    this.x += dx * this.speed; this.y += dy * this.speed;
    const t = w.tile(Math.floor((this.x + 8) / TILE), Math.floor((this.y + 8) / TILE));
    const hit = w.strike(w.box(this), this.kind, this.power, this.dir);
    if (!hit && !gone(this) && !(t?.solid && !t.low)) return;
    w.kill(this);
    if (this.ignites) w.spawn({ type: 'fire', px: this.x, py: this.y, dir: this.dir, drift: 0, dmg: this.power });
    else w.spawn({ type: 'puff', px: this.x, py: this.y });
  },
  draw(g) { drawShot(this, g); },
});

// Flies out, turns, and comes home. Stuns what it hits and fetches small things.
defineActor('boomerang', {
  ox: 4, oy: 4, w: 8, h: 8, range: 48, layer: 1,
  init() { this.x0 = this.x; this.y0 = this.y; this.struck = new Set(); this.load = []; },
  update(w) {
    const p = w.player;
    if (!this.back) {
      const [dx, dy] = DIRS[this.dir];
      this.x += dx * 3; this.y += dy * 3;
      const t = w.tile(Math.floor((this.x + 8) / TILE), Math.floor((this.y + 8) / TILE));
      if (Math.hypot(this.x - this.x0, this.y - this.y0) >= this.range || !t || (t.solid && !t.low)) this.back = true;
    } else {
      const dx = p.x - this.x, dy = p.y - this.y, far = Math.hypot(dx, dy);
      if (far < 8) { w.kill(this); this.load.forEach((a) => { if (!a.dead) a.take(w); }); return; }
      this.x += dx / far * 3.2; this.y += dy / far * 3.2;
    }
    const b = w.box(this);
    for (const a of w.actors) if ((a.type === 'pickup' || (this.runs && a.type === 'treasure')) && !a.dead && !this.load.includes(a) && overlap(b, w.box(a))) { this.load.push(a); this.back = true; }
    for (const a of this.load) { a.x = this.x; a.y = this.y; a.t = 0; }
    if (w.strike(b, 'boomerang', this.dmg, this.dir, this.struck)) this.back = true;
    if (this.t % 8 === 0) w.sfx('move');
  },
  draw(g, w) {
    if (!this.runs) { g.sprite(this.sprite, this.pal, this.x, this.y, { turn: (this.t >> 2) % 4 }); return; }
    // An animal keeps its feet down, and faces the way it is going.
    const left = this.back ? w.player.x < this.x : this.dir === 'left';
    g.sprite(this.sprite, this.pal, this.x, this.y - ((this.t >> 2) % 2) * 2, { flipX: left });
  },
});

defineActor('fire', {
  sprite: 'flame', pal: 'fire', ox: 2, oy: 2, w: 12, h: 12, glow: 40, drift: 0,
  init() { this.struck = new Set(); },
  update(w) {
    if (this.drift > 0) { const [dx, dy] = DIRS[this.dir]; this.x += dx * 0.5; this.y += dy * 0.5; this.drift -= 0.5; }
    w.strike(w.box(this), 'fire', this.dmg || 1, this.dir, this.struck);
    if (this.t > 70) w.kill(this);
  },
  draw(g) { g.sprite(this.sprite, this.pal, this.x, this.y, { flipX: (this.t >> 2) % 2 === 1 }); },
});

defineActor('bait', {
  update(w) { if (this.t > 600) w.kill(this); },
  draw(g) { if (this.t < 520 || this.t % 8 < 4) g.sprite(this.sprite, this.pal, this.x, this.y); },
});
