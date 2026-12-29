// Evidence: clues the hero has found, kept to be read again. Games that write no `clue` blocks never show it.
// The save holds only { clue: true }, in the order they were found. The words always come from the script.
import { fold } from './ui.js';
import { NOTE_WIDTH, paginate, drawPages } from './journal.js';

export const CLUE_LINES = 9;   // as many as fit on a page under a title

// Every clue found, newest first, with each of its notes that holds. A very long one carries on under the same title.
export function found(game, state) {
  const out = [];
  for (const id of Object.keys(state.clues).reverse()) {
    const c = game.clues[id];
    if (!c) continue;
    const lines = c.notes.filter((n) => !n.when || n.when(state)).flatMap((n) => fold(n.text(state), NOTE_WIDTH));
    for (let i = 0; i === 0 || i < lines.length; i += CLUE_LINES) out.push({ title: c.title, lines: lines.slice(i, i + CLUE_LINES) });
  }
  return out;
}
export const evidencePages = (game, state) => paginate(found(game, state));
export const hasEvidence = (game) => Object.keys(game.clues || {}).length > 0;

// The same pages in a window of their own, opened from a code or a terminal.
export class Book {
  constructor(w) { this.w = w; this.pages = evidencePages(w.game, w.state); this.leaf = 0; }
  // Returns true once it's closed.
  update(e) {
    const step = e.input.tapped('right') - e.input.tapped('left'), n = this.pages.length;
    if (step && n > 1) { this.leaf = (this.leaf + step + n) % n; this.w.sfx('move'); }
    if (!['a', 'b', 'start'].some((b) => e.input.pressed(b)) && !e.input.point) return false;
    this.w.sfx('back');
    return true;
  }
  draw(g) {
    g.window(8, 68, 240, 164);
    drawPages(g, this.pages, this.leaf, this.w.game.names.evidence, 16);
    g.text(this.pages.length > 1 ? '< > more   B back' : 'B back', 24, 218, 0x10);
  }
}
