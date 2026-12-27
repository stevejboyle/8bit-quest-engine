// The hero: walking, sword, item button, getting hurt.
import { TILE } from './gfx.js';
import { DIRS } from './input.js';
import { overlap } from './world.js';
import { useTool } from './tools.js';

const SPEED = 1.5, SWING = 15, SAFE = 50;
const TURN = { down: 0, left: 1, up: 2, right: 3 };
export const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };

export class Player {
  constructor(world) {
    this.world = world;
    this.ox = 2; this.oy = 6; this.w = 12; this.h = 10;
    this.solid = true; this.z = 0;
    this.reset();
  }
  reset() { this.dir = 'down'; this.step = 0; this.swing = 0; this.inv = 0; this.knock = null; this.holding = null; this.pushing = 0; this.sail = null; this.ladder = null; this.heldBy = null; this.jinx = 0; }
  stopAction() { this.heldBy = null; this.ladder = null; this.swing = 0; this.knock = null; this.pushing = 0; }
  place(x, y, dir) { this.x = x; this.y = y; this.dir = dir; this.sail = null; this.stopAction(); }

  update(input) {
    const w = this.world;
    if (this.inv) this.inv--;
    if (this.jinx) this.jinx--;
    if (this.ladder && !overlap(w.box(this), this.ladder)) this.ladder = null;
    if (this.sail) { this.updateSail(); return; }
    if (this.heldBy?.dead) this.heldBy = null;
    if (this.knock) {
      const [dx, dy] = DIRS[this.knock.dir];
      w.move(this, dx * 3, dy * 3);
      if (--this.knock.n <= 0) this.knock = null;
      return;
    }
    if (this.swing) { this.updateSwing(); return; }
    if (input.pressed('a')) {
      const target = this.facing();
      if (target) { target.interact(w); return; }
      if (this.weapon()) { if (this.jinx || w.state.jinxed) w.sfx('deny'); else { this.startSwing(); return; } }
    }
    if (input.pressed('b') && w.state.equipped) {
      useTool(w, w.state.equipped);
      w.state.items[w.state.equipped] || w.game.nextItem(w, 1);
      if (w.busy) return;
    }
    const dir = this.heldBy ? null : input.dir();
    if (!dir) { this.pushing = 0; return; }
    this.dir = dir;
    this.step++;
    const x = this.x, y = this.y;
    this.walk(dir);
    if (this.x !== x || this.y !== y) this.world.pets.lead(x, y);
  }

  walk(dir) {
    const w = this.world, [dx, dy] = DIRS[dir];
    if (w.move(this, dx * SPEED, dy * SPEED)) { this.pushing = 0; return; }
    // Close the last part-pixel so the hero stands flush against walls.
    if (w.move(this, dx * 0.5, dy * 0.5)) return;
    if (this.cross(dir)) return;
    // Clipped a corner? Slide around it, so doorways never feel sticky.
    for (let n = 1; n <= 7; n++) for (const s of [-1, 1]) {
      const nx = dy ? s * n : 0, ny = dx ? s * n : 0;
      if (!w.blocked(this, this.x + nx + dx * SPEED, this.y + ny + dy * SPEED) && w.move(this, Math.sign(nx), Math.sign(ny))) return;
    }
    this.pushing++;
    const t = this.facing((a) => a.push);
    if (t && this.pushing > 16) { t.push(w, dir); this.pushing = 0; }
  }

  weapon() { return this.world.best('sword'); }

  // A raft leaves from a dock, and a ladder spans one tile of water or pit.
  cross(dir) {
    const w = this.world, [dx, dy] = DIRS[dir], b = w.box(this);
    const tx = Math.floor((b.x + b.w / 2) / TILE), ty = Math.floor((b.y + b.h / 2) / TILE);
    const at = (n) => w.tile(tx + dx * n, ty + dy * n);
    if (!at(1)?.gap) return false;
    if (at(0)?.dock && at(1).water && w.best('raft') && this.canSail(tx, ty, dx, dy)) {
      this.sail = { dir, off: false, sprite: w.best('raft') };
      this.x = tx * TILE; this.y = ty * TILE - 2;
      w.sfx('push');
      return true;
    }
    const far = at(2);
    if (!this.ladder && w.best('ladder') && far && !far.solid) {
      this.ladder = { x: (tx + dx) * TILE, y: (ty + dy) * TILE, w: TILE, h: TILE, sprite: w.best('ladder'), turn: dx ? 1 : 0 };
      return w.move(this, dx * SPEED, dy * SPEED);
    }
    return false;
  }

  // Only set off if there is land to walk on at the other end, however many rooms away.
  canSail(tx, ty, dx, dy) {
    const w = this.world;
    let { rx, ry } = w, room = w.room, art = w.art;
    for (let x = tx + dx, y = ty + dy; ; x += dx, y += dy) {
      if (!art[y]?.[x]) {
        if (room.maze) return true; // where that comes out depends on the turns taken
        room = w.roomAt(rx += dx, ry += dy);
        if (!room) return false;
        art = w.artOf(room); x -= dx * art[0].length; y -= dy * art.length;
      }
      const t = w.game.tiles[art[y][x]];
      if (!t.water) return !t.solid;
    }
  }

  updateSail() {
    const w = this.world, [dx, dy] = DIRS[this.sail.dir];
    this.x += dx; this.y += dy;
    const cx = this.x + 8, cy = this.y + 10, t = w.tile(Math.floor(cx / TILE), Math.floor(cy / TILE));
    if (t?.water) this.sail.off = true;
    // Step ashore once the raft is all the way onto land.
    else if (t && this.sail.off && Math.round(this.x) % TILE === 0 && Math.round(this.y + 2) % TILE === 0) { this.sail = null; this.y += 2; w.markSpot(); }
  }

  // The thing right in front of the hero, if it can be used.
  facing(test = (a) => a.interact) {
    const [dx, dy] = DIRS[this.dir], b = this.world.box(this);
    const probe = { x: b.x + 2 + dx * 9, y: b.y + 1 + dy * 9, w: b.w - 4, h: b.h - 2 };
    return this.world.actors.find((a) => !a.dead && test(a) && overlap(probe, this.world.box(a)));
  }

  startSwing() {
    this.swing = SWING;
    this.struck = new Set();
    this.world.sfx('sword');
    // At full health the sword also throws a bolt of light.
    if (this.world.state.hp >= this.world.state.maxHp && !this.world.actors.some((a) => a.type === 'beam')) this.bolt = true;
  }

  swordBox() {
    const [dx, dy] = DIRS[this.dir];
    const cx = this.x + 8 + dx * 14, cy = this.y + 9 + dy * 14;
    return dx ? { x: cx - 8, y: cy - 4, w: 16, h: 8 } : { x: cx - 4, y: cy - 8, w: 8, h: 16 };
  }

  updateSwing() {
    this.swing--;
    // Held fast, the hero can still stab whatever is holding on.
    if (this.swing > 3 && this.swing < SWING - 2) this.world.strike(this.heldBy ? this.world.box(this.heldBy) : this.swordBox(), 'sword', this.weapon()?.power || 1, this.dir, this.struck);
    if (this.swing === 6 && this.bolt) this.world.spawn({ type: 'beam', px: this.x + DIRS[this.dir][0] * 12, py: this.y + DIRS[this.dir][1] * 12, dir: this.dir, dmg: this.weapon()?.power || 1 });
    if (!this.swing) this.bolt = false;
  }

  // The shield stops shots from the front while the sword is away. Some shots need a stronger one.
  shields(fromDir, strength = 1) {
    return !this.swing && this.dir === OPPOSITE[fromDir] && Math.max(this.world.game.hero.shield, this.world.best('shield')?.power || 0) >= strength;
  }

  hurt(n, source) {
    if (this.inv || this.sail || this.world.busy || this.world.freeze) return;
    // Armor divides the damage: power=2 halves it, power=4 quarters it.
    this.world.lose(n / (this.world.best('armor')?.power || 1));
    this.inv = SAFE;
    this.swing = 0; this.bolt = false;
    this.world.sfx('hurt');
    const s = this.world.box(source), b = this.world.box(this);
    const dx = b.x + b.w / 2 - (s.x + s.w / 2), dy = b.y + b.h / 2 - (s.y + s.h / 2);
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    if (!this.heldBy) this.knock = { dir, n: 8 };
  }

  draw(g, w) {
    if (this.inv && this.inv % 6 < 3) return;
    const x = this.x, y = this.y, look = { ...w.game.hero, pal: w.best('armor')?.wear || w.game.hero.pal };
    if (this.sail) g.sprite(this.sail.sprite.sprite, this.sail.sprite.pal, x, y + 4);
    if (this.holding) {
      g.sprite(look.down, look.pal, x, y);
      g.sprite(this.holding.sprite, this.holding.pal, x, y - 15);
      return;
    }
    const beat = (this.step >> 3) % 2;
    const [dx, dy] = DIRS[this.dir];
    let sword = null;
    if (this.swing) {
      const out = this.swing > SWING - 3 || this.swing < 3 ? 6 : 12;
      sword = () => g.sprite(this.weapon()?.sprite || 'sword', this.weapon()?.pal || look.swordPal, x + dx * out + (dy ? (dy > 0 ? 1 : -1) : 0), y + dy * out + (dx ? 2 : 0), { turn: TURN[this.dir] });
    }
    if (this.dir === 'up') sword?.();
    if (this.dir === 'down') g.sprite(look.down, look.pal, x, y, { flipX: beat === 1 });
    else if (this.dir === 'up') g.sprite(look.up, look.pal, x, y, { flipX: beat === 1 });
    else g.sprite(look.side[beat], look.pal, x, y, { flipX: this.dir === 'left' });
    if (this.dir !== 'up') sword?.();
  }
}
