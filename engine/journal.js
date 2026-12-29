// The quest journal: what the hero has been asked to do. Games that write no `quest` blocks never show it.
// The save holds only { quest: 'open' or 'done' }, in the order they were asked. The words always come from the script.
import { W } from './gfx.js';
import { wrap } from './ui.js';

export const NOTE_WIDTH = 25, TITLE_WIDTH = 21;
const TOP = 80, BOTTOM = 198, LINE = 11;

// Starts or finishes a quest. Returns what changed: 'open', 'done', or '' if nothing did.
export function mark(state, id, to) {
  const was = state.journal[id];
  if (was === to || was === 'done') return '';
  state.journal[id] = to;
  return to;
}

// Each quest the hero knows of, unfinished ones first. Its note is the last one whose condition holds.
export function entries(game, state) {
  const known = Object.keys(state.journal).filter((id) => game.quests[id]);
  const list = known.map((id) => {
    const q = game.quests[id], done = state.journal[id] === 'done';
    const note = done ? null : q.notes.findLast((n) => !n.when || n.when(state));
    return { title: q.title, done, lines: note ? wrap(note.text(state), NOTE_WIDTH) : [] };
  });
  return [...list.filter((q) => !q.done), ...list.filter((q) => q.done)];
}

const height = (q) => (1 + q.lines.length) * LINE + (q.done ? 0 : 6);
// Splits the entries over as many pages as they need. A quest is never cut in two.
export function paginate(list) {
  const pages = [[]];
  let y = TOP;
  for (const q of list) {
    if (y + height(q) > BOTTOM && pages.at(-1).length) { pages.push([]); y = TOP; }
    pages.at(-1).push(q);
    y += height(q);
  }
  return pages;
}
export const pagesOf = (game, state) => paginate(entries(game, state));

// `down` moves it all that many pixels down the screen. `none` is what to say when there is nothing to show.
export function drawPages(g, pages, page, title, down = 0, none = 'Nothing yet') {
  g.text(title, 24, 62 + down, 0x28);
  if (pages.length > 1) { const n = `${page + 1}/${pages.length}`; g.text(n, 232 - n.length * 8, 62 + down, 0x10); }
  let y = TOP + down;
  if (!pages[0].length) g.text(none, 24, y, 0x00);
  for (const q of pages[page]) {
    g.text(q.title, 24, y, q.done ? 0x00 : 0x21);
    if (q.done) g.text('Done', 200, y, 0x1a);
    q.lines.forEach((l, i) => g.text(l, 32, y + (i + 1) * LINE));
    y += height(q);
  }
}

// A strip along the bottom of the room, when a quest is added or finished, or a clue is found. It waits for any talking to end.
const SHOWN = 170;
const NEWS = { open: (names) => [`New in your ${names.journal.toLowerCase()}`, 0x28, 'ok'], done: () => ['Quest done', 0x2a, 'secret'], clue: (names) => [`New ${names.evidence.toLowerCase()}`, 0x28, 'ok'] };
// What the two pages are called, unless the game says otherwise. The longest name still fits the notice.
export const NAMES = { journal: 'Journal', evidence: 'Evidence' }, NAME_WIDTH = 16;
export class Notices {
  constructor(names = NAMES) { this.names = names; this.list = []; }
  add(id, to, title) {
    // Asked and finished in one go is one piece of news.
    this.list = this.list.filter((n) => n.id !== id || n.t);
    const [head, code, sound] = NEWS[to](this.names);
    this.list.push({ id, title, head, code, sound, t: 0 });
  }
  update(w) { const n = this.list[0]; if (!n) return; if (!n.t++) w.sfx(n.sound); if (n.t > SHOWN) this.list.shift(); }
  draw(g) {
    const n = this.list[0];
    if (!n?.t) return;
    const w = Math.max(n.head.length, n.title.length) * 8 + 24, y = 240 - 38 + Math.max(0, 40 - n.t * 5, 40 - (SHOWN - n.t) * 5);
    g.window((W - w) / 2, y, w, 34);
    g.center(n.head, y + 8, n.code);
    g.center(n.title, y + 19);
  }
}
