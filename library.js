// The games this page can play: the ones it came with, and the packages opened here.
// Opened games are kept on the server if it offers (see sync.js), or else in the browser's database.
// Script changes and progress are kept apart for each game, by its id.
import { gather } from './quest/compile.js';
import { ENTRY, titleOf } from './quest/pack.js';
import { browser, SaveSlot } from './engine/state.js';
import { sync } from './sync.js';

// Folders that come with the engine. Another one can be played with ?game=FOLDER.
const FOLDERS = ['game', 'workshop'];

const { read, write } = browser;
export const same = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((n) => a[n] === b[n]); };

// ---- the browser's database ----
const memory = new Map(); // used when the browser won't let a page keep anything
let db;
const opening = new Promise((done) => {
  try {
    const r = indexedDB.open('quest-library', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('games', { keyPath: 'id' });
    r.onsuccess = () => done(r.result);
    r.onerror = r.onblocked = () => done(null);
  } catch { done(null); }
});
async function table(mode, act) {
  db = await opening;
  return new Promise((done, fail) => {
    const t = db.transaction('games', mode), r = act(t.objectStore('games'));
    t.oncomplete = () => done(r.result);
    t.onerror = t.onabort = () => fail(t.error);
  });
}

// ---- where a game's files come from ----
const fromFiles = (id, files, more) => ({ id, files, read: async (name) => { if (!Object.hasOwn(files, name)) throw new Error('missing'); return files[name]; }, ...more });

async function fromFolder(folder) {
  const get = async (path) => { const r = await fetch(path, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.text(); };
  // A folder can use any file from game/ too.
  const find = async (name) => { try { return await get(`${folder}/${name}`); } catch (e) { if (folder === 'game' || name === ENTRY) throw e; return get(`game/${name}`); } };
  const id = titleOf({ [ENTRY]: await find(ENTRY) }) || folder;
  return { id, folder, builtIn: true, files: null, read: find };
}

// Games opened in this browser before the server kept them move there, so they show up everywhere.
export async function moveIn() {
  let mine = [];
  try { mine = await table('readonly', (s) => s.getAll()); } catch { return; }
  for (const g of mine) {
    try {
      const there = await sync.games();
      let id = g.id, n = 2, twin;
      while ((twin = there.find((t) => t.id === id)) && !same(twin.files, g.files)) id = `${g.id} ${n++}`;
      if (!twin) await sync.addGame(id, g.files);
      if (id !== g.id) { library.setEdits(id, library.edits(g)); library.setEdits(g.id, {}); }
      await table('readwrite', (s) => s.delete(g.id));
    } catch (e) { console.warn(`${g.id} stays in this browser: ${e.message}`); }
  }
}

let shared = []; // the server's games, as last seen
let builtIn = [];
export async function loadBuiltIn() {
  if (globalThis.QUEST_GAMES) builtIn = globalThis.QUEST_GAMES.map((g) => fromFiles(titleOf(g.files) || g.folder, g.files, { folder: g.folder, builtIn: true }));
  else {
    const asked = /^[\w-]+$/.exec(new URLSearchParams(location.search).get('game') || '')?.[0];
    const found = await Promise.allSettled([...new Set([...FOLDERS, ...(asked ? [asked] : [])])].map(fromFolder));
    builtIn = found.filter((f) => f.status === 'fulfilled').map((f) => f.value);
    const wanted = builtIn.find((g) => g.folder === asked);
    if (wanted) return wanted.id;
  }
  return read('quest-last');
}

let failed = null; // the game whose last save this browser didn't take, when no server has it either

export const library = {
  // False when opened games will be forgotten once the page closes.
  async lasting() { return sync.on || !!(await opening); },
  async list() {
    let kept = [];
    try { kept = await table('readonly', (s) => s.getAll()); } catch { /* no database */ }
    if (sync.on) try { shared = await sync.games(); } catch { /* go by what was there last time */ }
    kept = [...shared, ...kept.filter((k) => !shared.some((g) => g.id === k.id))];
    const opened = [...kept, ...memory.values()].map((g) => fromFiles(g.id, g.files));
    // An opened package can stand in for a built-in game of the same name.
    return [...builtIn.map((b) => { const o = opened.find((g) => g.id === b.id); return o ? { ...o, replaces: true } : b; }), ...opened.filter((g) => !builtIn.some((b) => b.id === g.id))];
  },
  async add(id, files) {
    if (sync.on) await sync.addGame(id, files);
    else try { await table('readwrite', (s) => s.put({ id, files })); memory.delete(id); } catch { memory.set(id, { id, files }); }
    this.setEdits(id, {});
  },
  async remove(id) {
    if (sync.on) await sync.removeGame(id);
    memory.delete(id);
    try { await table('readwrite', (s) => s.delete(id)); } catch { /* no database */ }
    this.setEdits(id, {});
  },
  dev: () => read('quest-dev') === true,
  setDev(on) { write('quest-dev', on || null); },
  setLast(id) { write('quest-last', id); },

  // Unsaved script changes, as { name: text }.
  edits(game) {
    // Before packages, changes were filed under the folder's name.
    const old = game.folder && 'quest-drafts' + (game.folder === 'game' ? '' : ':' + game.folder);
    return read('quest-drafts:' + game.id) || (old && read(old)) || {};
  },
  setEdits(id, edits) {
    for (const b of builtIn) if (b.id === id) write('quest-drafts' + (b.folder === 'game' ? '' : ':' + b.folder), null);
    return write('quest-drafts:' + id, Object.keys(edits).length ? edits : null);
  },
  // Progress belongs to a player when the server keeps it, and to the browser when not.
  progress(id) { return sync.player ? sync.progress(id) : read('quest-save:' + id); },
  slot: (id) => new SaveSlot(id, { read: (k) => library.progress(k), write: (k, state) => sync.player ? sync.save(k, state) : library.keep(k, state), landed: (k) => (sync.player ? sync.landed(k) : null) }),
  keep(id, state) {
    const ok = write('quest-save:' + id, state);
    if (ok && !failed) return true;
    failed = ok ? null : id;
    sync.say(ok ? '' : 'This browser didn\'t let the game save. What you\'ve done since your last save will be lost if you close this page.');
    return ok;
  },
  // Whether the saved progress of a game would still be there if the page closed now.
  kept: (id) => !sync.player || sync.kept(id),
  // Whether closing the page now would lose a save the player may be counting on. `playing` is the game in play, if any.
  risky: (playing) => sync.risky() || (!!failed && failed === playing),

  // Everything that belongs in a game's package, script changes included.
  async files(game) {
    const edits = this.edits(game);
    if (game.files) return { ...game.files, ...edits };
    try { return await gather(ENTRY, async (n) => edits[n] ?? game.read(n)); } catch { return { ...await gather(ENTRY, game.read), ...edits }; }
  },
};
