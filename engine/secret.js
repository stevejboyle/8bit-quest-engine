// Developer mode, for testing. The code is the cure for every stubborn cartridge:
// take it out, blow on it three times, push it back in, and switch on.
// It only listens on screens marked `secrets`, so it never gets in the way of playing.
const CODE = ['up', 'b', 'b', 'b', 'down', 'start'];

export class Secret {
  constructor(engine) { this.engine = engine; this.at = 0; }

  watch() {
    const e = this.engine;
    if (e.fading || !e.scenes.some((s) => s.secrets) || e.top.glitch) { this.at = 0; return; }
    for (const b of [...e.input.now]) {
      this.at = b === CODE[this.at] ? this.at + 1 : +(b === CODE[0]);
      if (b === 'b' && this.at) e.audio.puff();
      if (this.at < CODE.length) continue;
      this.at = 0;
      e.input.now.clear(); // that last press isn't for the menu
      e.dev = !e.dev;
      e.onDev?.(e.dev);
      e.scenes.forEach((s) => s.onDev?.(e));
      e.audio.effect('blast');
      e.push(glitch(e.dev));
      return;
    }
  }
}

// The picture jumps about like a badly seated cartridge, then settles.
const glitch = (on) => ({
  glitch: true, overlay: true, t: 0,
  update(e) {
    if (++this.t === 60) e.audio.effect(on ? 'fanfare' : 'shut');
    if (this.t > 80 && ['a', 'b', 'start'].some((b) => e.input.pressed(b))) e.remove(this);
  },
  draw(g) {
    if (this.t < 60) {
      const c = g.ctx, n = this.t >> 2;
      for (let y = 0; y < 240; y += 16) {
        const shift = ((y * 7 + n * 53) % 64) - 32;
        if ((y / 16 + n) % 3) c.drawImage(c.canvas, 0, y, 256, 16, shift, y, 256, 16);
        if ((y / 16 * 5 + n) % 7 === 0) for (let x = 0; x < 256; x += 16) g.rect(x + (n % 2) * 8, y, 8, 8, [0x16, 0x2a, 0x12, 0x28][(x / 16 + n) % 4]);
      }
      return;
    }
    g.window(16, 88, 224, 64);
    const lines = on ? ['You blew on the cartridge.', 'Developer mode is on.', 'Nothing can hurt you.'] : ['Dust settles once more.', 'Developer mode is off.', 'Mind yourself out there.'];
    lines.forEach((l, i) => g.center(l, 100 + i * 14, i === 2 ? 0x28 : 0x20));
  },
});
