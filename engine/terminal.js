// A full screen of green text: logs, emails, files. It scrolls, and a script can ask the player to pick out one of its lines.
import { W, H } from './gfx.js';
import { fold } from './ui.js';
import { Prompt } from './prompt.js';
import { timeText, timeColor } from './countdown.js';

export const LINE_WIDTH = 29, HEADING_WIDTH = 22;
const TOP = 40, LINE = 10, SHOWN = 17;   // the strip above is left for the DEV MODE sign

export class Terminal extends Prompt {
  constructor(world, def, choosing) {
    super(world);
    this.def = def; this.choosing = choosing; this.overlay = false;
    this.first = 0; this.i = 0;
    this.read();
  }
  // Works out what is on it now, since conditions and {values} may have changed.
  read() {
    const s = this.w.state;
    this.rows = this.def.lines.filter((l) => !l.when || l.when(s)).flatMap((l) => fold(l.text(s), LINE_WIDTH).map((text) => ({ text, line: l })));
    // Empty lines can't be picked.
    this.lines = [...new Set(this.rows.filter((r) => r.text.trim()).map((r) => r.line))];
    this.i = Math.max(0, Math.min(this.i, this.lines.length - 1));
    this.scroll(0);
  }
  next() { this.read(); return super.next(); }

  get last() { return Math.max(0, this.rows.length - SHOWN); }
  scroll(n) { const was = this.first; this.first = Math.max(0, Math.min(this.last, this.first + n)); return this.first !== was; }
  mark(i) {
    const to = Math.max(0, Math.min(this.lines.length - 1, i)), moved = to !== this.i;
    this.i = to;
    const rows = this.rows.map((r, n) => (r.line === this.lines[to] ? n : -1)).filter((n) => n >= 0);
    // Reaching the first or last line also shows whatever blank lines or headings lie beyond it.
    const from = to ? rows[0] : 0, end = to === this.lines.length - 1 ? this.rows.length - 1 : rows.at(-1);
    if (from < this.first) this.first = from; else if (end >= this.first + SHOWN) this.first = end - SHOWN + 1;
    return moved;
  }

  control({ input }) {
    const by = input.tapped('down') - input.tapped('up'), page = input.tapped('right') - input.tapped('left');
    const moved = this.choosing ? (by || page) && this.mark(this.i + by + page * 8) : (by || page) && this.scroll(by + page * (SHOWN - 2));
    if (moved) this.w.sfx('move');
    if (this.choosing && input.point) {
      const row = this.rows[this.first + Math.floor((input.point.y - TOP + 1) / LINE)], i = row && input.point.y >= TOP ? this.lines.indexOf(row.line) : -1;
      if (i >= 0) { if (i === this.i) this.pick(); else { this.mark(i); this.w.sfx('move'); } return; }
    }
    if (input.pressed('b')) { this.w.sfx('back'); this.close(); return; }
    if (input.pressed('start') && this.hasBook) { this.openBook(); return; }
    if (!input.pressed('a') && !input.pressed('start')) return;
    if (this.choosing) this.pick();
    // Reading on, a page at a time, and out at the end.
    else if (this.scroll(SHOWN - 2)) this.w.sfx('move');
    else { this.w.sfx('back'); this.close(); }
  }
  pick() { const line = this.lines[this.i]; if (line) { this.w.sfx('ok'); this.settle(line); } }

  paint(g) {
    g.rect(0, 0, W, H, 0x0f);
    g.text(this.def.title, 12, 20, 0x3a);
    const s = this.w.state;
    if (s.countdown) { const t = timeText(s); g.text(t, W - 12 - t.length * 8, 20, timeColor(s)); }
    g.rect(12, 32, W - 24, 1, 0x0a);
    this.rows.slice(this.first, this.first + SHOWN).forEach((r, n) => {
      const y = TOP + n * LINE, on = this.choosing && r.line === this.lines[this.i];
      if (on) g.rect(8, y - 1, W - 20, LINE, 0x2a);
      g.text(r.text, 12, y, on ? 0x0f : 0x2a);
    });
    if (this.last) {
      const h = Math.round(SHOWN * LINE * SHOWN / this.rows.length);
      g.rect(W - 8, TOP, 2, SHOWN * LINE, 0x0b);
      g.rect(W - 8, TOP + Math.round((SHOWN * LINE - h) * this.first / this.last), 2, h, 0x2a);
    }
    g.rect(12, 216, W - 24, 1, 0x0a);
    g.text(`${this.choosing ? 'A pick  ' : ''}B leave${this.hasBook ? '  START clues' : ''}`, 12, 223, 0x1a);
  }
}
