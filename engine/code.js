// Typing in a code: a password, a PIN or a decoded word. A keyboard types straight in.
// A gamepad or the touch pad picks keys on the screen, and a mouse or finger can press them.
import { W } from './gfx.js';
import { wrap } from './ui.js';
import { Prompt } from './prompt.js';

export const PROMPT_WIDTH = 27, PROMPT_LINES = 3, MOST = 20;
const LETTERS = ['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ.-@_', '0123456789'], DIGITS = ['123', '456', '789', '0'];
const TOP = 134, ROW = 15;
export const canType = (text, digits) => (digits ? /^\d*$/ : /^[A-Za-z0-9 .@_-]*$/).test(text);

// Capitals and spaces never matter. A number is the same with or without zeros in front, when only digits can be typed.
export function matches(typed, answer, digits) {
  const plain = (t) => { const s = String(t).replace(/\s/g, '').toUpperCase(); return digits ? s.padStart(digits, '0') : s; };
  return plain(typed) === plain(answer);
}

export class CodeEntry extends Prompt {
  constructor(world, { text, digits = 0, length = 0 }) {
    super(world);
    this.digits = digits; this.blanks = digits || length; this.max = this.blanks || MOST;
    this.lines = wrap(text, PROMPT_WIDTH).slice(0, PROMPT_LINES);
    this.text = '';
    const gap = digits ? 28 : 20, keys = (digits ? DIGITS : LETTERS).map((row, y) => [...row].map((ch, i) => ({ ch, label: ch, x: W / 2 + (i - (row.length - 1) / 2) * gap, y: TOP + y * ROW, w: gap })));
    const acts = [['ERASE', () => this.erase()], ...(this.hasBook ? [['CLUES', () => this.openBook()]] : []), ['DONE', () => this.finish()]];
    keys.push(acts.map(([label, act], i) => ({ label, act, x: W / 2 + (i - (acts.length - 1) / 2) * 64, y: TOP + 4 * ROW + 6, w: 60 })));
    this.keys = keys;
    this.at = keys[0][0];
    this.steered = false;   // whether the player last moved the marker, rather than typed
  }
  get typing() { return !this.book && (this.digits ? 'digits' : 'text'); }

  add(ch) {
    if (ch === ' ' && this.blanks) return; // it would use up a blank for nothing
    if (this.text.length >= this.max || !canType(ch, this.digits)) { this.w.sfx('deny'); return; }
    this.text += ch.toUpperCase();
    this.w.sfx('blip');
  }
  erase() { this.w.sfx(this.text ? 'move' : 'deny'); this.text = this.text.slice(0, -1); }
  finish() { if (this.text.trim()) { const { text } = this; this.close(text); } else this.w.sfx('deny'); }
  close(value = null) { this.settle(value); super.close(); }
  leave() { this.w.sfx('back'); this.close(); }
  press(key) { if (key.act) key.act(); else this.add(key.ch); }

  move(dx, dy) {
    const y = this.keys.findIndex((r) => r.includes(this.at)), row = this.keys[y];
    if (dx) this.at = row[(row.indexOf(this.at) + dx + row.length) % row.length];
    else {
      const next = this.keys[(y + dy + this.keys.length) % this.keys.length];
      this.at = next.reduce((a, b) => (Math.abs(b.x - this.at.x) < Math.abs(a.x - this.at.x) ? b : a));
    }
    this.steered = true;
    this.w.sfx('move');
  }

  control({ input }) {
    for (const key of input.typed) {
      // Enter and Space press the marked key if the player has just steered to it. Otherwise they do what they do anywhere.
      if (key === 'Escape') this.leave();
      else if (key === 'Backspace') this.erase();
      else if (this.steered && (key === 'Enter' || key === ' ')) this.press(this.at);
      else if (key === 'Enter') this.finish();
      else { this.add(key); this.at = this.keys.at(-1).at(-1); this.steered = false; }
      if (this.closed || this.book) return;
    }
    if (input.point) {
      const { x, y } = input.point, key = this.keys.flat().find((k) => Math.abs(x - k.x) <= k.w / 2 && Math.abs(y - k.y - 4) <= ROW / 2);
      if (key) { this.at = key; this.press(key); return; }
    }
    const dx = input.tapped('right') - input.tapped('left'), dy = input.tapped('down') - input.tapped('up');
    if (dx || dy) this.move(dx, dx ? 0 : dy);
    if (input.pressed('a')) this.press(this.at);
    else if (input.pressed('start')) this.finish();
    else if (input.pressed('b')) { if (this.text) this.erase(); else this.leave(); }
  }

  paint(g, e) {
    g.window(8, 68, 240, 164);
    this.lines.forEach((l, i) => g.text(l, 20, 77 + i * 11));
    const n = this.blanks || Math.min(this.text.length + 1, this.max), x = Math.round((W - n * 10) / 2);
    for (let i = 0; i < n; i++) {
      const here = i === this.text.length;
      if (this.text[i]) g.text(this.text[i], x + i * 10 + 1, 113, 0x28);
      if (this.blanks || here) if (!here || e.frame % 32 < 20) g.rect(x + i * 10 + 1, 123, 7, 1, here ? 0x20 : 0x00);
    }
    for (const k of this.keys.flat()) {
      const w = k.label.length * 8, on = k === this.at;
      if (on) g.rect(k.x - w / 2 - 3, k.y - 2, w + 5, 12, 0x20);
      g.text(k.label, k.x - w / 2, k.y, on ? 0x0f : k.act ? 0x21 : 0x20);
    }
    // A keyboard's B and START are letters or Enter here, so name the keys themselves.
    const hint = e.input.keyboard ? ['ESC leave', '   ENTER done'] : [this.text ? 'B erase' : 'B leave', '   START done'];
    g.center(hint[0] + (this.text ? hint[1] : ''), 218, 0x10);
  }
}
