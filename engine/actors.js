// Built-in things that can stand in a room. Games add their own with defineActor().
//
// An actor type is a plain object. Useful fields:
//   w, h, ox, oy   size of the solid/hit box, and its offset from the sprite
//   solid          blocks walking           enemy    counts towards clearing the room
//   touch          half hearts lost when the hero touches it
//   init(world), update(world), draw(gfx, world)
//   interact(world)       the hero faces it and presses A
//   push(world, dir)      the hero leans on it
//   hit(world, blow)      the sword, a bolt or a blast reaches it; return false to ignore the blow
import { TILE } from './gfx.js';
import { DIRS } from './input.js';
import { overlap } from './world.js';
import { OPPOSITE } from './player.js';

export const actorTypes = {};
export function defineActor(name, type) { actorTypes[name] = type; }

const still = (a, g, w) => g.sprite(a.sprite, w.map.recolor?.[a.pal] || a.pal, a.x, a.y, { flipX: a.flip });

function towardHero(a, w) {
  const dx = w.player.x - a.x, dy = w.player.y - a.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
}

// Someone to talk to. `talk` is a line of text or an async script.
defineActor('npc', {
  solid: true, sprites: ['folkDown', 'folkUp', 'folkSide'], ox: 1, w: 14, oy: 4, h: 12, roam: 0,
  init() { this.home = [this.x, this.y]; this.face = this.dir; },
  update(w) {
    if (!this.roam) return;
    if (this.walk > 0) {
      const [dx, dy] = DIRS[this.dir];
      if (!w.move(this, dx * 0.5, dy * 0.5)) this.walk = 0; else this.walk--;
    } else if (Math.random() < 0.012) {
      const d = Object.keys(DIRS)[Math.floor(Math.random() * 4)], [dx, dy] = DIRS[d];
      this.dir = d;
      if (Math.abs(this.x + dx * TILE - this.home[0]) <= this.roam * TILE && Math.abs(this.y + dy * TILE - this.home[1]) <= this.roam * TILE) this.walk = 32;
    }
  },
  interact(w) {
    this.dir = towardHero(this, w);
    w.run(async () => {
      if (typeof this.talk === 'string') await w.say(this.talk, this.name); else await this.talk(w, this);
      if (!this.roam) this.dir = this.face;
    });
  },
  draw(g) {
    const [down, up, side] = this.sprites, beat = (this.t >> 4) % 2 === 1;
    if (this.dir === 'left' || this.dir === 'right') g.sprite(side || down, this.pal, this.x, this.y, { flipX: this.dir === 'left' });
    else g.sprite(this.dir === 'up' ? up || down : down, this.pal, this.x, this.y, { flipX: beat });
  },
});

defineActor('sign', {
  solid: true, sprite: 'sign', pal: 'wood',
  interact(w) { w.run(() => (this.talk ? this.talk(w, this) : w.say(this.text))); },
  draw(g, w) { still(this, g, w); },
});

// `item` and optional `count`. Stays open once looted.
defineActor('chest', {
  solid: true, pal: 'chest',
  init(w) { this.looted = w.flag(this.id + '/looted'); },
  interact(w) {
    if (this.looted) return;
    this.looted = true;
    w.setFlag(this.id + '/looted');
    w.sfx('open');
    w.run(async () => { await w.give(this.item, this.count); await this.then?.(w, this); });
  },
  draw(g) { g.sprite(this.looted ? 'chestOpen' : 'chest', this.pal, this.x, this.y); },
});

// An item standing in the open. Walk into it to take it for good.
defineActor('treasure', {
  ox: 3, oy: 3, w: 10, h: 10,
  update(w) {
    if (!overlap(w.box(this), w.box(w.player))) return;
    w.forget(this);
    w.run(async () => { await w.give(this.item, this.count); await this.then?.(w, this); });
  },
  draw(g, w) { const d = w.game.items[this.item]; g.sprite(d.sprite, d.pal, this.x, this.y - ((this.t >> 4) % 2)); },
});

// A small drop that is taken without fuss. The sword can fetch it too.
defineActor('pickup', {
  ox: 3, oy: 3, w: 10, h: 10, life: 0,
  update(w) {
    if (this.life && this.t > this.life) w.kill(this);
    if (overlap(w.box(this), w.box(w.player))) this.take(w);
  },
  hit(w, { kind }) { if (kind === 'sword' && this.t > 12) this.take(w); return false; },
  take(w) {
    w.kill(this);
    w.collect(this.item, this.count);
    w.sfx(w.game.items[this.item].sound || 'coin');
  },
  draw(g, w) {
    if (this.life && this.t > this.life - 90 && this.t % 6 < 3) return;
    const d = w.game.items[this.item];
    g.sprite(d.sprite, d.pal, this.x, this.y);
  },
});

// A locked door. Takes a small key, or a named item given as `needs`.
defineActor('lock', {
  solid: true, sprite: 'lock', pal: 'stone',
  init() { if (this.wide) this.w = 32; },
  push(w) { this.interact(w); },
  interact(w) {
    if (this.needs ? !w.state.items[this.needs] : !w.state.keys) { w.run(() => w.say(this.text || 'Locked. A small key would do it.')); return; }
    if (!this.needs) w.state.keys--;
    w.forget(this);
    w.sfx('unlock');
  },
  draw(g, w) { still(this, g, w); if (this.wide) g.sprite(this.sprite, this.pal, this.x + 16, this.y, { flipX: true }); },
});

// Bars that drop behind the hero and lift on an event: opens: 'clear' or 'switch'.
defineActor('shutter', {
  sprite: 'bars', pal: 'stone',
  init(w) { if (this.wide) this.w = 32; this.done = w.flag(`${w.roomKey}/${this.opens}`); },
  update(w) {
    if (this.done || this.solid) return;
    const b = w.box(this);
    if (!overlap({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 }, w.box(w.player))) { this.solid = true; w.sfx('shut'); }
  },
  open() { this.solid = false; this.done = true; },
  draw(g, w) { if (this.solid) { still(this, g, w); if (this.wide) g.sprite(this.sprite, this.pal, this.x + 16, this.y); } },
});

// A weak wall. Only a blast opens it.
defineActor('crack', {
  solid: true, sprite: 'cliffCrack', pal: 'cliff',
  hit(w, { kind }) {
    if (kind !== 'blast') { w.sfx('clink'); return; }
    w.forget(this);
    w.sfx('secret');
  },
  draw(g, w) { still(this, g, w); },
});

// A block the hero can shove, one tile at a time.
defineActor('block', {
  solid: true, sprite: 'block', pal: 'stone',
  push(w, dir) {
    if (this.sliding) return;
    const [dx, dy] = DIRS[dir];
    if (w.blocked(this, this.x + dx * TILE, this.y + dy * TILE)) return;
    this.sliding = { dx, dy, n: 16 };
    w.sfx('push');
  },
  update() { const s = this.sliding; if (s) { this.x += s.dx; this.y += s.dy; if (!--s.n) this.sliding = null; } },
  draw(g, w) { still(this, g, w); },
});

// Fires the room's 'switch' event once a block rests on it.
defineActor('switch', {
  sprite: 'plate', pal: 'stone', layer: -1,
  init(w) { this.done = w.flag(`${w.roomKey}/switch`); },
  update(w) {
    if (this.done) return;
    if (w.actors.some((a) => a.type === 'block' && !a.sliding && a.x === this.x && a.y === this.y)) { this.done = true; w.emit('switch'); }
  },
  draw(g, w) { still(this, g, w); },
});

defineActor('bomb', {
  sprite: 'bomb', pal: 'bomb', fuse: 70,
  update(w) {
    if (this.t < this.fuse) return;
    w.kill(this);
    w.sfx('blast'); w.shake = 14;
    const c = { x: this.x - 14, y: this.y - 14, w: 44, h: 44 };
    w.strike(c, 'blast', 4, 'down');
    if (overlap({ x: this.x - 8, y: this.y - 8, w: 32, h: 32 }, w.box(w.player))) w.player.hurt(2, this);
    for (const [dx, dy] of [[0, 0], [-13, -7], [13, -7], [-7, 12], [9, 12]]) w.spawn({ type: 'puff', px: this.x + dx, py: this.y + dy, big: true });
  },
  draw(g) { if (this.t < this.fuse - 24 || this.t % 6 < 3) g.sprite(this.sprite, this.pal, this.x, this.y); else g.sprite(this.sprite, 'flash', this.x, this.y); },
});

defineActor('puff', {
  layer: 2,
  update(w) { if (this.t > 18) w.kill(this); },
  draw(g) { g.sprite(this.t < 9 ? 'puff1' : 'puff2', this.big ? 'fire' : 'puff', this.x, this.y); },
});

defineActor('beam', {
  ox: 4, oy: 4, w: 8, h: 8,
  update(w) {
    const [dx, dy] = DIRS[this.dir];
    this.x += dx * 4; this.y += dy * 4;
    const b = w.box(this);
    if (w.strike(b, 'beam', 1, this.dir) || this.x < -8 || this.y < -8 || this.x > 248 || this.y > 184) { w.kill(this); w.spawn({ type: 'puff', px: this.x, py: this.y }); }
  },
  draw(g) { g.sprite('sword', this.t % 4 < 2 ? 'beam1' : 'beam2', this.x, this.y, { turn: { down: 0, left: 1, up: 2, right: 3 }[this.dir] }); },
});

// Thrown by enemies. Give vx/vy, or a dir. The shield stops straight shots from the front.
defineActor('shot', {
  ox: 5, oy: 5, w: 6, h: 6, speed: 2, power: 1, sprite: 'pellet', pal: 'fire',
  init() { if (this.vx === undefined) { const [dx, dy] = DIRS[this.dir]; this.vx = dx * this.speed; this.vy = dy * this.speed; } },
  update(w) {
    this.x += this.vx; this.y += this.vy;
    const b = w.box(this), t = w.tile(Math.floor((b.x + 3) / TILE), Math.floor((b.y + 3) / TILE));
    if (!t || (t.solid && !t.low)) { w.kill(this); return; }
    if (!overlap(b, w.box(w.player))) return;
    const dir = Math.abs(this.vx) > Math.abs(this.vy) ? (this.vx < 0 ? 'left' : 'right') : (this.vy < 0 ? 'up' : 'down');
    if (w.player.shields(dir)) w.sfx('clink'); else w.player.hurt(this.power, this);
    w.kill(this);
  },
  draw(g) { g.sprite(this.sprite, this.pal, this.x, this.y, { flipX: this.t % 8 < 4 }); },
});

// Wraps the parts every enemy shares: health, being knocked back, dying and drops.
export function defineEnemy(name, type) {
  defineActor(name, {
    enemy: true, touch: 1, ox: 2, oy: 3, w: 12, h: 12, hp: 2,
    hit(w, blow) {
      if (this.inv) return false;
      if (this.guard?.(w, blow)) { w.sfx('clink'); return; }
      this.hp -= blow.dmg;
      this.inv = 18;
      this.knock = { dir: blow.dir, n: 7 };
      if (this.hp > 0) { w.sfx('hit'); this.onHurt?.(w); return; }
      w.kill(this);
      w.sfx('defeat');
      w.spawn({ type: 'puff', px: this.x, py: this.y });
      this.onDefeat?.(w);
      w.drop(this.x, this.y, this.drops);
    },
    ...type,
  });
}
export { towardHero, OPPOSITE };
