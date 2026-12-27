// What the code and terminal screens share: a script waits on them, a countdown keeps running, and the evidence can be opened on top.
import { Book, hasEvidence } from './evidence.js';

export class Prompt {
  constructor(world) { this.w = world; this.prompt = true; this.overlay = true; this.book = null; this.closed = false; this.answer = null; }
  // Resolves with what the player settles on, or null if they leave or time runs out.
  next() { return new Promise((done) => { this.answer = done; }); }
  settle(value) { const done = this.answer; this.answer = null; done?.(value); }
  close() { this.closed = true; this.w.engine.remove(this); this.settle(null); }

  get hasBook() { return hasEvidence(this.w.game); }
  openBook() { this.w.sfx('ok'); this.book = new Book(this.w); }

  update(e) {
    if (!this.answer) return; // the script is busy with the last answer
    if (this.w.countDown()) { this.w.cut = true; this.close(); return; }
    if (this.book) { if (this.book.update(e)) this.book = null; return; }
    this.control(e);
  }
  draw(g, e) { this.paint(g, e); this.book?.draw(g); }
}
