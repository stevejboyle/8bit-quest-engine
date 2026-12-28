// The heartbeat: a fixed 60 steps a second, and a stack of scenes.
// Only the top scene updates. Scenes marked `overlay` let the scene beneath show through.
import { Gfx } from './gfx.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Secret } from './secret.js';

const STEP = 1000 / 60;

export class Engine {
  constructor(canvas, assets) {
    this.gfx = new Gfx(canvas, assets);
    this.input = new Input();
    this.audio = new Audio(assets);
    this.input.onFirst = () => this.audio.unlock();
    this.scenes = [];
    this.frame = 0;
    this.fadeLevel = 0;
    this.fading = null;
    this.dev = false;      // developer mode, for testing: hits still land, but take no hearts
    this.onDev = null;
    this.secret = new Secret(this);
  }

  push(scene) { this.scenes.push(scene); scene.enter?.(this); return scene; }
  remove(scene) { this.scenes = this.scenes.filter((s) => s !== scene); }
  // Starts over with one scene. Whatever the old ones were waiting for never comes, so none of them can still act on the new one.
  // Inside a fade's `middle` the screen is dark, and that same fade goes on to show the new scene.
  replaceAll(scene) {
    this.scenes = []; this.waits = [];
    if (this.fading) { this.fading = null; this.fadeLevel = 0; }
    this.push(scene);
  }
  get top() { return this.scenes[this.scenes.length - 1]; }

  // Fades to black, runs `middle` while the screen is dark, then fades back in.
  async transition(middle, frames = 16) {
    await this.fadeTo(1, frames);
    try { await middle(); } finally { await this.fadeTo(0, frames); }
  }
  fadeTo(target, frames) {
    return new Promise((done) => { this.fading = { from: this.fadeLevel, target, frames, n: 0, done }; });
  }
  wait(frames) { return new Promise((done) => { (this.waits ||= []).push({ at: this.frame + frames, done }); }); }

  step() {
    this.frame++;
    this.input.typing = this.top?.typing || false;
    this.input.step();
    this.secret.watch();
    this.audio.rain(Math.max(0, ...this.scenes.map((s) => s.weatherSound?.(this) || 0)));
    if (this.waits?.length) {
      const due = this.waits.filter((w) => w.at <= this.frame);
      this.waits = this.waits.filter((w) => w.at > this.frame);
      due.forEach((w) => w.done());
    }
    if (this.fading) {
      const f = this.fading;
      f.n++;
      this.fadeLevel = f.from + (f.target - f.from) * f.n / f.frames;
      if (f.n >= f.frames) { this.fadeLevel = f.target; this.fading = null; f.done(); }
      return;
    }
    if (!this.fadeLevel) this.top?.update?.(this);
  }

  draw() {
    let from = this.scenes.length - 1;
    while (from > 0 && this.scenes[from].overlay) from--;
    this.gfx.clear();
    for (let i = Math.max(0, from); i < this.scenes.length; i++) this.scenes[i].draw(this.gfx, this);
    this.gfx.fade(this.fadeLevel);
    // Drawn last and on every screen, so nobody forgets it's on. In play it stands where HEALTH would.
    if (this.dev) { this.gfx.rect(182, 6, 68, 12, 0x0f); this.gfx.text('DEV MODE', 184, 8, 0x28); }
  }

  start() {
    let last = performance.now(), owed = 0;
    const tick = (t) => {
      // Out of sight, the game stands still. Firefox still calls about once a second there, and other browsers not at all.
      // Nothing is made up for afterwards, nor after a computer or phone was asleep.
      owed = globalThis.document?.hidden || t - last > 1000 ? 0 : Math.min(owed + t - last, STEP * 5);
      last = t;
      // Allow a little slack so a 60 Hz screen gets exactly one step per frame.
      while (owed >= STEP - 1) { this.step(); owed = Math.max(0, owed - STEP); }
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() { cancelAnimationFrame(this.raf); }
}
