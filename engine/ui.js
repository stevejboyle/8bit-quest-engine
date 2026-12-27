// Text windows. Each call returns a promise, so game scripts read top to bottom:
//   await ui.say('Hello!');  const i = await ui.choose(['Yes', 'No']);
import { W } from './gfx.js';
import { CURSOR, MORE } from './font.js';

export function wrap(text, width) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      if (line && line.length + 1 + word.length > width) { lines.push(line); line = word; }
      else line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
  }
  return lines;
}

// The same, but a line that fits is left exactly as written, so columns and indents stay lined up.
export const fold = (text, width) => String(text).split('\n').flatMap((l) => (l.length <= width ? [l] : wrap(l, width)));

const COLS = 27, ROWS = 3;

class Dialogue {
  constructor(text, { name, top, hold }, done) {
    this.overlay = true;
    this.name = name; this.y = top ? 52 : 164; this.hold = hold; this.done = done;
    this.lines = wrap(text, COLS); this.page = 0; this.shown = 0;
  }
  get pageLines() { return this.lines.slice(this.page * ROWS, (this.page + 1) * ROWS); }
  update(e) {
    const total = this.pageLines.join('').length;
    if (this.finished) return;
    if (this.shown < total) {
      this.shown += e.input.held('b') ? 3 : 1;
      if (this.shown % 4 === 0) e.audio.effect('blip');
      if (e.input.pressed('a') || e.input.pressed('start')) this.shown = total;
      return;
    }
    const last = (this.page + 1) * ROWS >= this.lines.length;
    if (last && this.hold) { this.finished = true; this.done(this); return; }
    if (e.input.pressed('a') || e.input.pressed('b') || e.input.pressed('start')) {
      if (last) { e.remove(this); this.done(); } else { this.page++; this.shown = 0; }
    }
  }
  draw(g, e) {
    g.window(8, this.y, 240, 64);
    if (this.name) { g.rect(18, this.y - 2, this.name.length * 8 + 8, 9, 0x0f); g.text(this.name, 22, this.y - 1, 0x28); }
    let left = this.shown;
    this.pageLines.forEach((l, i) => { g.text(l.slice(0, Math.max(0, left)), 20, this.y + 13 + i * 15); left -= l.length; });
    if (left >= 0 && !this.finished && e.frame % 32 < 20) g.text(MORE, 232, this.y + 51);
  }
}

export class Menu {
  constructor(items, { x = 8, y = 8, w, cancel = true, title, start = 0, onMove, rowHeight = 14, rows = Infinity } = {}, done) {
    this.overlay = true;
    this.items = items.map((i) => (typeof i === 'string' ? { label: i } : i));
    this.w = w || Math.max(...this.items.map((i) => i.label.length + (i.right ? i.right.length + 1 : 0)), title ? title.length - 1 : 0) * 8 + 32;
    this.rowHeight = rowHeight;
    this.rows = Math.min(rows, this.items.length); // more items than this scroll
    this.h = this.rows * rowHeight + 14 + (title ? 14 : 0);
    this.x = x < 0 ? W + x - this.w : x; this.y = y;
    Object.assign(this, { cancel, title, onMove, done, i: start });
  }
  enter() { this.onMove?.(this.i); }
  close(e, value) { e.remove(this); this.done(value); }
  update(e) {
    const n = this.items.length, was = this.i;
    if (e.input.tapped('down')) this.i = (this.i + 1) % n;
    if (e.input.tapped('up')) this.i = (this.i + n - 1) % n;
    if (this.i !== was) { e.audio.effect('move'); this.onMove?.(this.i); }
    if (e.input.pressed('a') || e.input.pressed('start')) {
      if (this.items[this.i].disabled) { e.audio.effect('deny'); return; }
      e.audio.effect('ok'); this.close(e, this.i);
    } else if (this.cancel && e.input.pressed('b')) { e.audio.effect('back'); this.close(e, -1); }
  }
  draw(g, e) {
    g.window(this.x, this.y, this.w, this.h);
    let y = this.y + 10;
    if (this.title) { g.text(this.title, this.x + 12, y, 0x28); y += 14; }
    const first = Math.max(0, Math.min(this.i - (this.rows >> 1), this.items.length - this.rows));
    if (first > 0) g.text('-', this.x + this.w - 18, this.y + 10);
    if (first + this.rows < this.items.length) g.text(MORE, this.x + this.w - 18, this.y + this.h - 14);
    this.items.forEach((it, i) => {
      if (i < first || i >= first + this.rows) return;
      const c = it.disabled ? 0x00 : 0x20;
      if (i === this.i && (e.top !== this || e.frame % 24 < 18)) g.text(CURSOR, this.x + 8, y);
      g.text(it.label, this.x + 20, y, c);
      if (it.right) g.text(it.right, this.x + this.w - 10 - it.right.length * 8, y, c);
      y += this.rowHeight;
    });
  }
}

export class UI {
  constructor(engine) { this.engine = engine; this.top = false; }
  say(text, opts = {}) { return new Promise((done) => this.engine.push(new Dialogue(text, { top: this.top, ...opts }, done))); }
  choose(items, opts = {}) { return new Promise((done) => this.engine.push(new Menu(items, opts, done))); }
  // Shows a question and keeps it on screen while the player picks an answer. Returns the index, or -1 for cancel.
  async ask(text, items, opts = {}) {
    const box = await this.say(text, { ...opts, hold: true });
    const h = items.length * 14 + 14;
    const pick = await this.choose(items, { x: -8, y: box.y > 100 ? box.y - h - 2 : box.y + 66 });
    this.engine.remove(box);
    return pick;
  }
}
