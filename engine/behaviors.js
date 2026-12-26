// How enemies move. A script picks one with `behavior`, and tunes it with `speed` and `shoots`.
import { TILE } from './gfx.js';
import { DIRS } from './input.js';
import { defineEnemy, towardHero } from './actors.js';

const NAMES = Object.keys(DIRS);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function flip2(a, g) { g.sprite(a.sprites[(a.t >> 4) % a.sprites.length], a.pal, a.x, a.y); }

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
        this.dir = Math.random() < 0.4 ? towardHero(this, w) : pick(NAMES);
        this.left = TILE; this.rest = this.t + 40 + Math.random() * 50; this.z = 0;
      }
    },
    draw(g) { g.sprite(this.sprites[this.left > 0 ? 1 % this.sprites.length : 0], this.pal, this.x, this.y - this.z); },
  },

  // Flutters freely over walls and water, and rests now and then.
  fly: {
    update(w) {
      if (this.angle === undefined) { this.angle = Math.random() * 6.28; this.until = 60; }
      if (this.t > this.until) {
        this.resting = !this.resting && Math.random() < 0.35;
        this.until = this.t + (this.resting ? 40 : 50 + Math.random() * 70);
      }
      if (this.resting) return;
      this.angle += (Math.random() - 0.5) * 0.3;
      if (Math.random() < 0.02) this.angle = Math.atan2(w.player.y - this.y, w.player.x - this.x);
      this.x += Math.cos(this.angle) * this.speed; this.y += Math.sin(this.angle) * this.speed;
      if (this.x < 12 || this.x > 228) { this.angle = Math.PI - this.angle; this.x = Math.max(12, Math.min(228, this.x)); }
      if (this.y < 12 || this.y > 164) { this.angle = -this.angle; this.y = Math.max(12, Math.min(164, this.y)); }
    },
    draw(g) { g.sprite(this.sprites[this.resting ? 0 : (this.t >> 3) % this.sprites.length], this.pal, this.x, this.y); },
  },

  // Walks the room and turns towards the hero when lined up.
  walk: {
    update(w) {
      const p = w.player, near = Math.abs(p.x - this.x) < 8 || Math.abs(p.y - this.y) < 8;
      if (this.t > (this.turnAt || 0)) {
        this.dir = near && Math.random() < 0.7 ? towardHero(this, w) : pick(NAMES);
        this.turnAt = this.t + 30 + Math.random() * 60;
      }
      const [dx, dy] = DIRS[this.dir];
      if (!w.move(this, dx * this.speed, dy * this.speed)) this.turnAt = this.t;
      if (this.shoots && near && this.t % this.shoots === 0) { this.dir = towardHero(this, w); w.spawn({ type: 'shot', px: this.x, py: this.y, dir: this.dir }); w.sfx('shoot'); }
    },
    draw(g) {
      if (this.sprites.length > 1) flip2(this, g);
      else g.sprite(this.sprites[0], this.pal, this.x, this.y, { flipX: (this.t >> 3) % 2 === 1 });
    },
  },

  // Rooted to the spot. Opens up, shoots at the hero, and closes again. Safe from harm while shut.
  turret: {
    update(w) {
      const every = this.shoots || 120, c = (this.t + (this.x * 7 + this.y * 3)) % every;
      this.open = c > every - 60;
      if (Math.floor(c) === every - 25) {
        const a = Math.atan2(w.player.y - this.y, w.player.x - this.x);
        w.spawn({ type: 'shot', px: this.x, py: this.y, vx: Math.cos(a) * 1.7, vy: Math.sin(a) * 1.7 });
        w.sfx('shoot');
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
          if (this.angry) for (const s of [-0.4, 0, 0.4]) {
            const a = Math.atan2(w.player.y - this.y - 6, w.player.x - this.x - 8) + s;
            w.spawn({ type: 'shot', px: this.x + 8, py: this.y + 8, vx: Math.cos(a) * 1.6, vy: Math.sin(a) * 1.6 });
          }
        }
      } else if (this.t > (this.rest ?? 60)) {
        const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
        this.air = { n: 0, len: this.angry ? 34 : 46, x0: this.x, y0: this.y, x1: clamp(w.player.x - 8, 18, 206), y1: clamp(w.player.y - 8, 18, 148) };
        w.sfx('leap');
      }
    },
    onHurt(w) {
      if (this.angry || this.hp > this.maxHp / 2) return;
      this.angry = true;
      if (this.summons) for (const x of [2, 13]) w.spawn({ type: this.summons, x, y: 2 });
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
  defineEnemy(name, { speed: 0.6, ...behaviors[behavior], ...rest });
}
