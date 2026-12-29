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
import { defineActor } from './registry.js';
import { DIRS } from './input.js';
import { chance } from './luck.js';
import { overlap } from './world.js';
import { OPPOSITE } from './player.js';
import { advance, covered, helped, paint } from './phases.js';
import { keysHeld, addKeys, noRoomFor } from './state.js';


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
    } else if (chance() < 0.012) {
      const d = Object.keys(DIRS)[Math.floor(chance() * 4)], [dx, dy] = DIRS[d];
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
    if (overlap(w.box(this), w.box(w.player))) this.take(w);
  },
  take(w) {
    w.forget(this);
    if (this.quiet) { w.collect(this.item, this.count); w.sfx('secret'); return; }
    w.run(async () => { await w.give(this.item, this.count); await this.then?.(w, this); });
  },
  draw(g, w) { const d = w.game.items[this.item]; g.sprite(d.sprite, d.pal, this.x, this.y - ((this.t >> 4) % 2)); },
});

// A small drop that is taken without fuss. The sword can fetch it too.
defineActor('pickup', {
  ox: 3, oy: 3, w: 10, h: 10, life: 0,
  update(w) {
    if (this.life && this.t > this.life) w.kill(this);
    if (w.game.items[this.item].flutters) {
      this.x = Math.max(4, Math.min(236, this.x + Math.sin(this.t / 23) * 0.9)); this.y = Math.max(4, Math.min(172, this.y + Math.cos(this.t / 31) * 0.8));
    }
    if (overlap(w.box(this), w.box(w.player))) this.take(w);
  },
  hit(w, { kind }) { if ((kind === 'sword' || kind === 'boomerang') && this.t > 12) this.take(w); return false; },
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
    const free = !this.needs && w.best('masterkey');
    if (!free && (this.needs ? !w.state.items[this.needs] : !keysHeld(w.state))) { w.run(() => w.say(this.text || 'Locked. A small key would do it.')); return; }
    if (!this.needs && !free) addKeys(w.state, -1);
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
    if (kind !== 'bomb') { w.sfx('clink'); return; }
    w.forget(this);
    w.sfx('secret');
  },
  draw(g, w) { still(this, g, w); },
});

// A block the hero can shove, one tile at a time.
defineActor('block', {
  solid: true, sprite: 'block', pal: 'stone',
  push(w, dir) {
    if (this.sliding || this.set) return;
    if (this.after && !w.flag(`${w.roomKey}/${this.after}`)) return;
    if (this.heavy && !w.best('glove')) return;
    const [dx, dy] = DIRS[dir];
    if (w.blocked(this, this.x + dx * TILE, this.y + dy * TILE)) return;
    this.sliding = { dx, dy, n: 16 };
    w.sfx('push');
  },
  update(w) { const s = this.sliding; if (s) { this.x += s.dx; this.y += s.dy; if (!--s.n) { this.sliding = null; if (this.fires) { this.set = true; w.emit(this.fires); } } } },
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
    w.strike(c, 'bomb', this.dmg || 4, 'down');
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
    if (w.strike(b, 'beam', this.dmg || 1, this.dir) || this.x < -8 || this.y < -8 || this.x > 248 || this.y > 184) { w.kill(this); w.spawn({ type: 'puff', px: this.x, py: this.y }); }
  },
  draw(g) { g.sprite('sword', this.t % 4 < 2 ? 'beam1' : 'beam2', this.x, this.y, { turn: { down: 0, left: 1, up: 2, right: 3 }[this.dir] }); },
});

// Thrown by enemies. Give vx/vy, or a dir. `shot` blocks in the script set the look, speed and strength.
defineActor('shot', {
  ox: 5, oy: 5, w: 6, h: 6, speed: 2, power: 1, shield: 1, sprite: 'pellet', pal: 'fire',
  init() {
    if (this.vx === undefined) { const [dx, dy] = DIRS[this.dir]; this.vx = dx * this.speed; this.vy = dy * this.speed; }
    if (this.returns) this.from = [this.vx, this.vy];
  },
  update(w) {
    if (this.returns) {
      const k = 1 - this.t / 36;
      this.vx = this.from[0] * k * 1.5; this.vy = this.from[1] * k * 1.5;
      if (this.t > 72) { w.kill(this); return; }
    }
    this.x += this.vx; this.y += this.vy;
    const b = w.box(this), t = w.tile(Math.floor((b.x + 3) / TILE), Math.floor((b.y + 3) / TILE));
    if (!t || (t.solid && !t.low && !this.ghostly)) { w.kill(this); return; }
    if (!overlap(b, w.box(w.player))) return;
    const dir = Math.abs(this.vx) > Math.abs(this.vy) ? (this.vx < 0 ? 'left' : 'right') : (this.vy < 0 ? 'up' : 'down');
    if (w.player.shields(dir, this.shield)) w.sfx('clink'); else w.player.hurt(this.power, this);
    w.kill(this);
  },
  draw(g) { drawShot(this, g); },
});

export const TURN = { down: 0, left: 1, up: 2, right: 3 };
export function drawShot(a, g) {
  if (a.spins) g.sprite(a.sprite, a.pal, a.x, a.y, { turn: (a.t >> 2) % 4 });
  else if (a.aims) g.sprite(a.sprite, a.pal, a.x, a.y, { turn: TURN[a.dir] });
  else g.sprite(a.sprite, a.pal, a.x, a.y, { flipX: a.t % 8 < 4 });
}

// ---- secrets ----
// A way down that can be hidden until an event, unlike a plain warp.
defineActor('stairs', {
  sprite: 'stairs', pal: 'stone', layer: -1,
  init(w) { this.armed = !overlap(w.box(this), w.box(w.player)); },
  update(w) {
    const b = w.box(w.player), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const on = cx >= this.x && cx < this.x + 16 && cy >= this.y && cy < this.y + 16;
    if (!on) { this.armed = this.armed || !overlap(w.box(this), b); return; }
    if (this.armed && !w.busy) { this.armed = false; w.warp(this.to()); }
  },
  draw(g, w) { still(this, g, w); },
});

// Burns away. Often hides something.
defineActor('bush', {
  solid: true, sprite: 'bush', pal: 'tree',
  hit(w, { kind }) { if (kind !== 'fire') return false; w.spawn({ type: 'puff', px: this.x, py: this.y, big: true }); w.forget(this); },
  draw(g, w) { still(this, g, w); },
});

// Looks like a wall, but the hero can walk right through.
defineActor('falsewall', {
  layer: 3,
  draw(g, w) { const t = w.room.tiles[this.tile]; g.sprite(t.sprites[0], w.map.recolor?.[t.pal] || t.pal, this.x, this.y); },
});

// A door that only opens one way.
defineActor('oneway', {
  solid: true, sprite: 'onewayDown', pal: 'stone',
  init() { this.oneWay = this.dir; },
  draw(g, w) { g.sprite(this.sprite, w.map.recolor?.[this.pal] || this.pal, this.x, this.y, { turn: TURN[this.dir] }); },
});

// Shoots at the hero if given `shoots`. Comes alive when touched if given `wakes`.
defineActor('statue', {
  solid: true, sprite: 'statue', pal: 'stone',
  update(w) {
    if (this.waking && --this.waking <= 0) { w.kill(this); w.hadEnemies = true; w.spawn({ type: this.wakes, px: this.x, py: this.y, origin: this.origin }); return; }
    if (this.shoots && (this.t + this.x * 3) % this.shoots === 0) w.shoot(this, this.shot, { at: 'hero' });
    if (this.wakes && !this.waking) {
      const b = w.box(this);
      if (overlap({ x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 }, w.box(w.player))) { this.waking = 40; w.sfx('push'); }
    }
  },
  draw(g, w) { if (!this.waking || this.waking % 6 < 3) still(this, g, w); },
});

// Something for sale. Walk into it with enough coins to buy it.
defineActor('sale', {
  ox: 3, oy: 3, w: 10, h: 10,
  update(w) {
    const on = overlap(w.box(this), w.box(w.player));
    if (!on) { this.asked = false; return; }
    if (this.asked) return;
    this.asked = true;
    if (w.state.coins < this.price) { w.sfx('deny'); return; }
    const no = noRoomFor(w.state, w.game.items[this.item]);
    if (no) { w.sfx('deny'); w.run(() => w.say(no)); return; }
    w.state.coins -= this.price;
    if (this.once) w.forget(this);
    w.run(() => w.give(this.item, this.count));
  },
  draw(g, w) { const d = w.game.items[this.item], p = String(this.price); g.sprite(d.sprite, d.pal, this.x, this.y); g.rect(this.x + 6 - p.length * 4, this.y + 17, p.length * 8 + 4, 11, 0x0f); g.text(p, this.x + 8 - p.length * 4, this.y + 19); },
});

// Wraps the parts every enemy shares: health, defences, being knocked back, dying and drops.
export function defineEnemy(name, type) {
  defineActor(name, {
    enemy: true, touch: 1, ox: 2, oy: 3, w: 12, h: 12, hp: 2, dir: 'down',
    init(w) {
      this.skin = this.pal;
      this.start?.(w);
      if (this.limbs) growLimbs(this, w);
    },
    // Decides between bait, a meal of bombs, and the behavior.
    think(w) {
      if (this.exposed) paint(this);
      if (this.beaten) { this.beaten = false; this.hp = Math.ceil(this.maxHp / 2); }
      if (this.eats) {
        const bomb = w.actors.find((a) => a.type === 'bomb' && !a.dead && overlap(w.box(a), w.box(this)));
        if (bomb) { w.kill(bomb); w.sfx('push'); this.full = 40; }
        if (this.full && !--this.full) { w.sfx('blast'); this.takeHit(w, { kind: 'bomb', dmg: this.eats, dir: this.dir }); this.stun = Math.max(this.stun, 70); return; }
        if (this.full) return;
      }
      const bait = this.hungry && w.actors.find((a) => a.type === 'bait' && !a.dead);
      if (bait) {
        const dx = bait.x - this.x, dy = bait.y - this.y;
        if (Math.hypot(dx, dy) > 14) { if (!w.move(this, Math.sign(dx) * this.speed, 0) | !w.move(this, 0, Math.sign(dy) * this.speed)) { /* blocked on one side is fine */ } }
        return;
      }
      this.update?.(w);
    },
    // What happens when it touches the hero.
    contact(w) {
      const p = w.player;
      if (p.sail) return;
      if (this.jinx === 'cure') { if (w.state.jinxed || p.jinx) w.sfx('heal'); w.state.jinxed = false; p.jinx = 0; return; }
      if (this.jinx && !p.inv) { if (this.jinx === 'forever') w.state.jinxed = true; else p.jinx = this.jinx; w.sfx('deny'); }
      if (this.grabs) { if (!p.inv) w.carryOff(); return; }
      if (this.swallows && !p.heldBy && !p.inv) { p.heldBy = this; this.gulp = 0; }
      if (p.heldBy === this) {
        p.x = this.x; p.y = this.y;
        if (++this.gulp % 60 === 0) {
          w.lose(this.touch); w.sfx('hurt');
          if (this.gulp === 120 && this.swallows !== true && w.state.items[this.swallows]) { delete w.state.items[this.swallows]; if (w.state.equipped === this.swallows) w.game.nextItem(w, 1); w.sfx('deny'); }
        }
        return;
      }
      if (this.touch) p.hurt(this.touch, this);
    },
    // Whether its own ways keep it safe right now.
    shut(w, blow) { return covered(this) || this.guard?.(w, blow); },
    hit(w, blow) {
      if (this.inv) return false;
      const { kind } = blow, held = w.player.heldBy === this;
      // Nothing it has protects it from the finishing blow once it is down.
      if (this.beaten && kind === this.finisher) { this.takeHit(w, { ...blow, dmg: Infinity }); return; }
      if (kind === 'flute' && !this.weak?.includes('flute')) return false;
      const front = this.armor && !this.stun && blow.dir === OPPOSITE[this.dir] && kind !== 'bomb' && kind !== 'fire' && !held;
      const shielded = this.guarded && (this.crew?.some((l) => !l.dead) || helped(this, w));
      const shut = this.shut(w, blow) || (this.eats && !this.stun);
      const wrong = this.weak && !this.weak.includes(kind);
      // A blast next to a bomb-eater only dazes it. The real harm comes from swallowing one.
      if (this.eats && !this.stun && kind === 'bomb') { this.stun = 90; w.sfx('hit'); return; }
      if (this.invincible || front || shielded || shut || wrong || this.immune?.includes(kind)) { w.sfx('clink'); return; }
      if (kind === 'boomerang' && this.maxHp > 1) { this.stun = 150; w.sfx('hit'); return; }
      if (this.beaten) return;
      if (this.fatal?.includes(kind)) blow = { ...blow, dmg: Infinity };
      this.takeHit(w, blow);
    },
    takeHit(w, blow) {
      this.hp -= blow.dmg;
      this.inv = 18;
      if (w.player.heldBy !== this) this.knock = { dir: blow.dir, n: 7 };
      if (this.hp <= 0 && this.finisher && !this.beaten) {
        // Down, but not out: only the finishing weapon ends it.
        advance(this, w);
        this.hp = 1; this.beaten = true; this.stun = 240; w.sfx('defeat'); this.onBeaten?.(w);
        return;
      }
      if (this.hp > 0) {
        w.sfx('hit'); this.onHurt?.(w);
        if (this.splits) { w.kill(this); this.scatter(w); } else advance(this, w);
        return;
      }
      w.kill(this);
      w.sfx('defeat');
      w.spawn({ type: 'puff', px: this.x + (this.ox + this.w / 2 - 8), py: this.y + (this.oy + this.h / 2 - 8) });
      this.onDefeat?.(w);
      for (const l of this.crew || []) l.dead = true;
      if (this.body) this.body.lost = (this.body.lost || 0) + 1;
      if (this.leaves) { const a = w.spawn({ type: this.leaves, px: this.x, py: this.y, origin: this.origin, caller: this.caller }); a.inv = 20; }
      if (this.leader) for (const a of w.actors) if (a !== this && !a.dead && (a.type === this.type || a.caller === this)) { w.kill(a); w.spawn({ type: 'puff', px: a.x, py: a.y }); }
      if (this.carries && !w.flag(this.id + '/carried/gone')) w.spawn({ type: 'treasure', item: this.carries, px: this.x, py: this.y, id: this.id + '/carried', quiet: true });
      else w.drop(this.x, this.y, this.drops);
    },
    scatter(w) {
      const { type, count } = this.splits;
      for (let i = 0; i < count; i++) {
        const a = w.spawn({ type, px: this.x, py: this.y, origin: this.origin, caller: this.caller });
        a.inv = 20;
        w.move(a, i % 2 ? 7 : -7, 0);
      }
    },
    ...type,
  });
}

// Grows limbs or orbiting guards around a body. They are enemies of their own, moved from here.
function growLimbs(body, w) {
  const { type, count, style } = body.limbs;
  body.crew = [];
  for (let i = 0; i < count; i++) {
    const l = w.spawn({ type, px: body.x, py: body.y, origin: body.origin });
    l.body = body; l.heavy = true; l.phase = i / count;
    l.think = function (w2) {
      const b = this.body, cx = b.x + b.ox + b.w / 2 - 8, cy = b.y + b.oy + b.h / 2 - 8, t = b.t / 60;
      if (style === 'ring') { const r = 30 + Math.sin(t) * 8, a = (this.phase + t * 0.28) * Math.PI * 2; this.x = cx + Math.cos(a) * r; this.y = cy + Math.sin(a) * r; }
      else if (style === 'neck') {
        const reach = 34 + Math.sin(t * 1.3 + this.phase * 9) * 8, a = Math.PI / 2 + (this.phase - (count - 1) / count / 2) * 2.6 + Math.sin(t * 1.1 + this.phase * 7) * 0.25;
        this.x = cx + Math.cos(a) * reach; this.y = cy + Math.sin(a) * reach; this.neck = [cx, cy];
      } else { const a = this.phase * Math.PI * 2 - Math.PI / 2; this.x = cx + Math.cos(a) * 15; this.y = cy + Math.sin(a) * 15; }
      if (this.shoots && (this.t + Math.floor(this.phase * this.shoots)) % this.shoots === 0) w2.shoot(this, this.shot, { at: 'hero' });
    };
    const draw = l.draw;
    l.draw = function (g, w2) {
      if (this.neck) for (let k = 1; k < 4; k++) g.sprite('neck', this.pal, this.neck[0] + (this.x - this.neck[0]) * k / 4, this.neck[1] + (this.y - this.neck[1]) * k / 4);
      draw.call(this, g, w2);
    };
    body.crew.push(l);
  }
}
export { towardHero, OPPOSITE };
