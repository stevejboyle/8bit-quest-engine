// Animals and friends that trot along behind the hero. An item with follows=NAME brings one along while it is owned.
// They never get in the way: they block nothing, fight nothing, and can't be hurt.
const GAP = 13, HOP = 6;   // steps between one and the next, and how far a trail may jump before they skip it

export class Pets {
  constructor(world) { this.world = world; this.trail = []; }

  // Notes where the hero has just been.
  lead(x, y) { this.trail.unshift([x, y]); this.trail.length = Math.min(this.trail.length, 200); }
  // Everyone gathers at the hero's feet, such as after a warp.
  gather() { this.trail = []; }
  // The hero crossed into the next room, so the trail behind them now lies outside this one.
  shift(dx, dy) { this.trail = this.trail.map(([x, y]) => [x + dx, y + dy]); }

  // Who is walking behind the hero now. One that is off on an errand is not.
  list() {
    const w = this.world, p = w.player;
    if (p.sail) return [];
    return Object.keys(w.state.items).map((id) => w.game.items[id]).filter((d) => d?.follows && !w.actors.some((a) => a.type === 'boomerang' && a.item === d.id && !a.dead)).map((d, i) => {
      const n = (i + 1) * GAP, last = this.trail.length - 1, at = this.trail[Math.min(n, last)] || [p.x, p.y], next = this.trail[Math.min(Math.max(0, n - HOP), last)] || at;
      // Left and right show which way it is heading. Going straight up or down keeps the last one.
      const face = (this.faces ||= {});
      if (next[0] !== at[0]) face[d.id] = next[0] < at[0];
      return { x: at[0], y: at[1], ox: 0, oy: 4, h: 11, layer: 0, draw: (g) => g.sprite(d.follows[n <= last ? (p.step + i * 5 >> 3) % 2 : 0], d.pal, at[0], at[1], { flipX: !!face[d.id] }) };
    });
  }
}
