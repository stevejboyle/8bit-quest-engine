// How enemies move. A script picks one with `behavior`, and tunes it with `speed` and `shoots`.
import { TILE } from './gfx.js';
import { DIRS } from './input.js';
import { chance } from './luck.js';
import { defineActor } from './registry.js';
import { defineEnemy, towardHero } from './actors.js';

const NAMES = Object.keys(DIRS);
const pick = (list) => list[Math.floor(chance() * list.length)];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const heroIn = (a, w, n) => Math.hypot(w.player.x - a.x, w.player.y - a.y) < n;
const linedUp = (a, w, n = 8) => { const b = w.box(a), p = w.box(w.player); return Math.abs(b.x + b.w / 2 - p.x - p.w / 2) < n || Math.abs(b.y + b.h / 2 - p.y - p.h / 2) < n; };

// Walkers with Down, Up and Side sprites face where they go. Others flip or swap pictures.
function drawWalker(a, g) {
  const beat = (a.t >> 3) % 2 === 1 && !a.stun;
  if (a.faces) {
    const [down, up, side] = a.sprites;
    if (a.dir === 'left' || a.dir === 'right') g.sprite(side, a.pal, a.x, a.y - a.z, { flipX: a.dir === 'left' });
    else g.sprite(a.dir === 'up' ? up : down, a.pal, a.x, a.y - a.z, { flipX: beat });
  } else if (a.sprites.length > 1) g.sprite(a.sprites[(a.t >> 4) % a.sprites.length], a.pal, a.x, a.y - a.z);
  else g.sprite(a.sprites[0], a.pal, a.x, a.y - a.z, { flipX: beat });
}

// Walks a while in one direction, preferring the hero when lined up.
function wander(a, w, keen = 0.7) {
  if (a.t > (a.turnAt || 0)) { a.dir = linedUp(a, w) && chance() < keen ? towardHero(a, w) : pick(NAMES); a.turnAt = a.t + 30 + chance() * 60; }
  const [dx, dy] = DIRS[a.dir];
  if (!w.move(a, dx * a.speed, dy * a.speed)) a.turnAt = a.t;
}

// One leap through the air. Returns true while it lasts.
function flight(a) {
  const j = a.air;
  if (!j) return false;
  const k = ++j.n / j.len;
  a.x = j.x0 + (j.x1 - j.x0) * k; a.y = j.y0 + (j.y1 - j.y0) * k; a.z = Math.sin(k * Math.PI) * j.high;
  if (k >= 1) { a.air = null; a.z = 0; }
  return true;
}

export const behaviors = {
  // Shuffles about one tile at a time with pauses.
  hop: {
    update(w) {
      if (this.left > 0) {
        const [dx, dy] = DIRS[this.dir];
        if (!w.move(this, dx * this.speed, dy * this.speed)) this.left = 0;
        else this.left -= this.speed;
        this.z = this.left > 0 ? Math.abs(Math.sin(this.left / TILE * Math.PI)) * 5 : 0;
      } else if (this.t > (this.rest || 0)) {
        this.dir = chance() < 0.4 ? towardHero(this, w) : pick(NAMES);
        this.left = TILE; this.rest = this.t + 40 + chance() * 50; this.z = 0;
      }
    },
    draw(g) { g.sprite(this.sprites[this.left > 0 ? 1 % this.sprites.length : 0], this.pal, this.x, this.y - this.z); },
  },

  // Flutters freely over walls and water, and rests now and then.
  fly: {
    update(w) {
      if (this.angle === undefined) { this.angle = chance() * 6.28; this.until = 60; }
      if (this.t > this.until) {
        this.resting = !this.resting && chance() < 0.35;
        this.until = this.t + (this.resting ? 40 : 50 + chance() * 70);
      }
      if (this.resting) return;
      this.angle += (chance() - 0.5) * 0.3;
      if (chance() < 0.02) this.angle = Math.atan2(w.player.y - this.y, w.player.x - this.x);
      this.x += Math.cos(this.angle) * this.speed; this.y += Math.sin(this.angle) * this.speed;
      if (this.x < 12 || this.x > 228) { this.angle = Math.PI - this.angle; this.x = Math.max(12, Math.min(228, this.x)); }
      if (this.y < 12 || this.y > 164) { this.angle = -this.angle; this.y = Math.max(12, Math.min(164, this.y)); }
    },
    draw(g) { g.sprite(this.sprites[this.resting ? 0 : (this.t >> 3) % this.sprites.length], this.pal, this.x, this.y); },
  },

  // Walks the room and turns towards the hero when lined up.
  walk: {
    update(w) {
      wander(this, w);
      if (this.shoots && linedUp(this, w) && this.t % this.shoots === 0) { this.dir = towardHero(this, w); w.shoot(this, this.shot); }
    },
    draw(g) { drawWalker(this, g); },
  },

  // Walks slowly, then rushes when the hero is straight ahead in any direction.
  charge: {
    update(w) {
      if (this.rush) { const [dx, dy] = DIRS[this.dir]; if (!w.move(this, dx * this.speed * 3.2, dy * this.speed * 3.2)) { this.rush = false; this.calm = this.t + 40; } return; }
      wander(this, w, 0);
      if (linedUp(this, w, 6) && this.t > (this.calm || 30)) { this.dir = towardHero(this, w); this.rush = true; }
    },
    draw(g) { g.sprite(this.sprites[(this.t >> 3) % this.sprites.length], this.pal, this.x, this.y, { flipX: this.dir === 'left' || (this.dir !== 'right' && this.t % 16 < 8) }); },
  },

  // Crouches, then springs in long arcs over anything.
  jump: {
    update(w) {
      if (flight(this)) return;
      if (this.t < (this.rest ??= 20 + chance() * 50)) return;
      for (let i = 0; i < 8; i++) {
        const near = chance() < 0.35, a = chance() * 6.28, far = 24 + chance() * 40;
        const x1 = clamp(near ? w.player.x : this.x + Math.cos(a) * far, 16, 224), y1 = clamp(near ? w.player.y : this.y + Math.sin(a) * far, 16, 160);
        if (Math.hypot(x1 - this.x, y1 - this.y) > 80 || w.blocked(this, x1, y1)) continue;
        this.air = { n: 0, len: Math.round(26 / Math.max(0.3, this.speed)), high: 22, x0: this.x, y0: this.y, x1, y1 };
        break;
      }
      this.rest = this.t + 40 + chance() * 60;
    },
    draw(g) { if (this.z > 3) g.rect(this.x + 4, this.y + 13, 8, 2, 0x0f); g.sprite(this.sprites[this.air ? 1 % this.sprites.length : 0], this.pal, this.x, this.y - this.z); },
  },

  // Hides underground and comes up somewhere near the hero. The last sprite is the mound.
  burrow: {
    start() { this.hidden = true; this.next = 30 + chance() * 60; },
    update(w) {
      if (this.hidden) {
        if (this.t < this.next) return;
        const spot = w.someTile((t, x, y) => !t.solid && !w.blocked(this, x * TILE, y * TILE) && Math.abs(Math.hypot(x * TILE - w.player.x, y * TILE - w.player.y) - 60) < 26);
        if (!spot) { this.next = this.t + 30; return; }
        [this.x, this.y] = spot.map((v) => v * TILE);
        this.hidden = false; this.rising = this.t + 24; this.sinks = this.t + 170; this.dir = towardHero(this, w); this.turnAt = this.t + 90;
      } else if (this.t < this.rising) return;
      else if (this.t > this.sinks) { this.hidden = true; this.next = this.t + 60 + chance() * 60; } else wander(this, w, 1);
    },
    draw(g) {
      const body = Math.max(1, this.sprites.length - 1), low = this.t < this.rising || this.t > this.sinks - 14;
      g.sprite(low ? this.sprites[this.sprites.length - 1] : this.sprites[(this.t >> 3) % body], this.pal, this.x, this.y);
    },
  },

  // Lives in water. Comes up, takes aim, shoots and dives, healing as it goes.
  surface: {
    heavy: true,
    start() { this.hidden = true; this.next = 30 + chance() * 50; },
    update(w) {
      if (this.hidden) {
        if (this.t < this.next) return;
        const spot = w.someTile((t) => t.water);
        if (!spot) return;
        [this.x, this.y] = spot.map((v) => v * TILE);
        this.hidden = false; this.up = this.t;
      }
      const n = this.t - this.up;
      if (n === 45) w.shoot(this, this.shot, { at: 'hero', spread: this.spread });
      if (n > 100) { this.hidden = true; this.hp = this.maxHp; this.next = this.t + 50 + chance() * 60; }
    },
    draw(g) { const n = this.t - this.up; g.sprite(this.sprites[n < 20 || n > 85 ? this.sprites.length - 1 : 0], this.pal, this.x, this.y); },
  },

  // Appears in line with the hero, casts, and vanishes. Can only be hurt while fully there.
  teleport: {
    start() { this.ghost = true; this.next = 20 + chance() * 60; this.hidden = !this.unseen; },
    guard() { return !this.unseen && this.t - this.came < 24; },
    update(w) {
      if (this.ghost) {
        if (this.t < this.next) return;
        const px = Math.floor((w.player.x + 8) / TILE), py = Math.floor((w.player.y + 8) / TILE);
        const spot = w.someTile((t, x, y) => !t.solid && (x === px || y === py) && Math.abs(x - px) + Math.abs(y - py) > 2 && !w.blocked(this, x * TILE, y * TILE));
        if (!spot) { this.next = this.t + 20; return; }
        [this.x, this.y] = spot.map((v) => v * TILE);
        this.ghost = false; this.hidden = false; this.came = this.t; this.dir = towardHero(this, w);
      }
      const n = this.t - this.came;
      if (n === 50) w.shoot(this, this.shot, this.spread ? { at: 'hero', spread: this.spread } : {});
      if (n > 95) { this.ghost = true; this.hidden = !this.unseen; this.next = this.t + Math.round((40 + chance() * 50) / Math.max(0.3, this.speed)); }
    },
    draw(g) { const n = this.t - this.came; if (this.unseen || this.stun || (n > 24 && n < 80) || n % 4 < 2) drawWalker(this, g); },
  },

  // Waits in place, and rushes along a row or column when the hero crosses it. Then creeps home.
  trap: {
    invincible: true, heavy: true,
    start() { this.home = [this.x, this.y]; },
    update(w) {
      const v = Math.max(1, this.speed);
      if (this.rush) {
        const [dx, dy] = DIRS[this.rush], half = dx ? 104 : 72;
        const far = Math.abs(this.x - this.home[0]) + Math.abs(this.y - this.home[1]);
        if (far > half || !w.move(this, dx * v * 2, dy * v * 2)) { this.rush = null; this.back = true; w.sfx('clink'); }
      } else if (this.back) {
        const dx = this.home[0] - this.x, dy = this.home[1] - this.y;
        this.x += clamp(dx, -v / 2, v / 2); this.y += clamp(dy, -v / 2, v / 2);
        if (this.x === this.home[0] && this.y === this.home[1]) this.back = false;
      } else if (linedUp(this, w, 13)) this.rush = towardHero(this, w);
    },
    draw(g) { g.sprite(this.sprites[0], this.pal, this.x, this.y); },
  },

  // Creeps out of the nearest wall when the hero strays close to it. Usually given `grabs`.
  lurk: {
    start() { this.hidden = true; this.next = 60 + chance() * 60; },
    update(w) {
      const p = w.player;
      if (this.hidden) {
        if (this.t < this.next) return;
        const gaps = { right: p.x, left: 240 - p.x, down: p.y, up: 176 - p.y }, [dir, gap] = Object.entries(gaps).sort((a, b) => a[1] - b[1])[0];
        if (gap > 40) return;
        const [dx, dy] = DIRS[dir], side = chance() < 0.5 ? -40 : 40;
        this.x = dx ? (dx > 0 ? 0 : 240) : clamp(p.x + side, 16, 224); this.y = dy ? (dy > 0 ? 0 : 176) : clamp(p.y + side, 16, 160);
        this.hidden = false; this.out = dir; this.dir = dir; this.came = this.t;
        this.along = dx ? (side > 0 ? 'up' : 'down') : (side > 0 ? 'left' : 'right');
      }
      const n = (this.t - this.came) * this.speed, d = DIRS[n < 24 ? this.out : n < 84 ? this.along : { up: 'down', down: 'up', left: 'right', right: 'left' }[this.out]];
      this.x += d[0] * this.speed; this.y += d[1] * this.speed;
      if (n > 110 || this.x < 0 || this.y < 0 || this.x > 240 || this.y > 176) { this.hidden = true; this.next = this.t + 80; }
    },
    draw(g) { g.sprite(this.sprites[(this.t >> 4) % this.sprites.length], this.pal, this.x, this.y); },
  },

  // Safe from harm while it whirls about. Strike when it lands to rest.
  spin: {
    update(w) {
      const was = this.resting;
      behaviors.fly.update.call(this, w);
      if (this.resting && !was) this.until = this.t + 90; // longer than one that only flies, but not for good
    },
    guard() { return !this.resting; },
    draw(g) { g.sprite(this.sprites[this.resting ? 0 : (this.t >> 2) % this.sprites.length], this.pal, this.x, this.y); },
  },

  // Tumbles down the screen, bouncing, over and over. Cannot be beaten.
  tumble: {
    invincible: true, heavy: true,
    start() { this.x0 = this.x; this.y = -16 - chance() * 60; },
    update() {
      this.x += Math.sin(this.t / 9 + this.x0) * 1.6; this.y += this.speed * 1.6; this.z = Math.abs(Math.sin(this.t / 8)) * 7;
      if (this.y > 192) { this.y = -20 - chance() * 40; this.x = clamp(this.x0 + (chance() - 0.5) * 80, 8, 232); }
    },
    draw(g) { g.sprite(this.sprites[0], this.pal, this.x, this.y - this.z, { turn: (this.t >> 3) % 4 }); },
  },

  // A long body that swims through the air. Every blow takes off the last piece. The second sprite is the body.
  snake: {
    heavy: true,
    start(w) {
      this.angle = chance() * 6.28; this.trail = [];
      this.parts = Array.from({ length: Math.max(0, this.hp - 1) }, (_, i) => w.spawn({ type: 'part', head: this, n: i + 1, px: this.x, py: this.y, sprite: this.sprites[1 % this.sprites.length], pal: this.pal }));
    },
    update(w) {
      if (this.t % 50 === 0) this.bend = (chance() - 0.5) * 0.12;
      if (this.t % 170 === 0) this.angle = Math.atan2(w.player.y - this.y, w.player.x - this.x);
      this.angle += this.bend || 0;
      const nx = this.x + Math.cos(this.angle) * this.speed, ny = this.y + Math.sin(this.angle) * this.speed;
      if (nx < 16 || nx > 224) this.angle = Math.PI - this.angle; else this.x = nx;
      if (ny < 16 || ny > 160) this.angle = -this.angle; else this.y = ny;
      this.trail.unshift([this.x, this.y]);
      this.trail.length = Math.min(this.trail.length, 400);
      this.parts.forEach((p) => { const at = this.trail[Math.min(this.trail.length - 1, Math.round(p.n * 10 / this.speed))]; [p.x, p.y] = at; });
    },
    onHurt(w) { this.shed(w); },
    shed(w) { while (this.parts.length > Math.max(0, this.hp - 1)) { const p = this.parts.pop(); w.kill(p); w.spawn({ type: 'puff', px: p.x, py: p.y }); } },
    draw(g) { g.sprite(this.sprites[0], this.pal, this.x, this.y); },
  },

  // A boss that paces side to side and fires a fan of `spread` shots.
  pace: {
    heavy: true, boss: true,
    start() { this.home = this.x; this.way = -1; },
    update(w) {
      this.x += this.way * this.speed * (1 + (this.lost || 0) * 0.4);
      const wide = this.w + this.ox;
      if (this.x < Math.max(16, this.home - 40)) this.way = 1;
      if (this.x > Math.min(240 - wide, this.home + 40)) this.way = -1;
      if (this.shoots && this.t % this.shoots === 0) { w.shoot(this, this.shot, { at: 'hero', spread: this.spread || 3 }); this.mouth = 24; }
      if (this.mouth) this.mouth--;
      if (this.blinks) this.eye = this.t % this.blinks > this.blinks * 0.55;
    },
    guard() { return this.blinks && !this.eye; },
    draw(g) { g.sprite(this.sprites[this.eye || this.mouth ? 1 % this.sprites.length : 0], this.pal, this.x, this.y); },
  },

  // Rooted to the spot. Opens up, shoots at the hero, and closes again. Safe from harm while shut.
  turret: {
    update(w) {
      const every = this.shoots || 120, c = (this.t + (this.x * 7 + this.y * 3)) % every;
      this.open = c > every - 60;
      if (Math.floor(c) === every - 25) {
        w.shoot(this, this.shot, { at: 'hero', spread: this.spread });
      }
    },
    heavy: true,
    guard() { return !this.open; },
    draw(g) { g.sprite(this.sprites[this.open ? 1 % this.sprites.length : 0], this.pal, this.x, this.y); },
  },

  // A boss: big leaps at the hero. At half health it speeds up, spits a fan of shots and calls helpers.
  leap: {
    w: 26, h: 18, ox: 3, oy: 6, heavy: true, boss: true,
    update(w) {
      if (this.air) {
        const j = this.air; j.n++;
        const k = j.n / j.len;
        this.x = j.x0 + (j.x1 - j.x0) * k; this.y = j.y0 + (j.y1 - j.y0) * k;
        this.z = Math.sin(k * Math.PI) * 44;
        if (k >= 1) {
          this.air = null; this.z = 0; w.shake = 10; w.sfx('thud');
          this.rest = this.t + (this.angry ? 42 : 70);
          if (this.angry && !w.freeze) for (const s of [-0.4, 0, 0.4]) {
            const a = Math.atan2(w.player.y - this.y - 6, w.player.x - this.x - 8) + s;
            w.spawn({ type: 'shot', px: this.x + 8, py: this.y + 8, vx: Math.cos(a) * 1.6, vy: Math.sin(a) * 1.6 });
          }
        }
      } else if (this.t > (this.rest ?? 60)) {
        this.air = { n: 0, len: this.angry ? 34 : 46, x0: this.x, y0: this.y, x1: clamp(w.player.x - 8, 18, 206), y1: clamp(w.player.y - 8, 18, 148) };
        w.sfx('leap');
      }
    },
    onHurt(w) {
      if (this.angry || this.hp > this.maxHp / 2) return;
      this.angry = true;
      if (this.summons) for (const x of [2, 13]) w.spawn({ type: this.summons, x, y: 2, origin: this.origin });
    },
    draw(g) {
      if (this.z > 2) g.rect(this.x + 6, this.y + 22, 20, 3, 0x0f);
      g.sprite(this.sprites[this.air ? 1 % this.sprites.length : 0], this.angry && this.t % 16 < 8 && this.angryPal || this.pal, this.x, this.y - this.z);
    },
  },
};

// Called by the script loader for each `enemy` block.
export function enemyFromScript(name, def) {
  const { behavior, ...rest } = def;
  if (def.phases) rest.phases = def.phases.map((p) => ({ ...p, moves: behaviors[p.behavior] }));
  defineEnemy(name, { speed: 0.6, ...behaviors[behavior], ...rest });
}

// A piece of a longer enemy. It passes every blow on to the head.
defineActor('part', {
  ox: 2, oy: 2, w: 12, h: 12, layer: -0.5,
  update(w) {
    if (this.head.dead) { w.kill(this); return; }
    const p = w.player, b = w.box(this), q = w.box(p);
    if (!this.head.stun && b.x < q.x + q.w && q.x < b.x + b.w && b.y < q.y + q.h && q.y < b.y + b.h) this.head.contact(w);
  },
  hit(w, blow) { return this.head.hit(w, blow); },
  draw(g) { if (!(this.head.inv && this.head.inv % 4 < 2)) g.sprite(this.sprite, this.pal, this.x, this.y); },
});
