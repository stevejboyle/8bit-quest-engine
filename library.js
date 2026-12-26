// The games this page can play: the ones it came with, and the packages opened here.
// Opened games are kept in the browser's database. Script changes and progress are kept apart for each game, by its id.
import { gather } from './quest/compile.js';
import { ENTRY, titleOf } from './quest/pack.js';

// Folders that come with the engine. Another one can be played with ?game=FOLDER.
const FOLDERS = ['game', 'workshop'];

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, v) => { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };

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

export const library = {
  // False when opened games will be forgotten once the page closes.
  async lasting() { return !!(await opening); },
  async list() {
    let kept = [];
    try { kept = await table('readonly', (s) => s.getAll()); } catch { /* no database */ }
    const opened = [...kept, ...memory.values()].map((g) => fromFiles(g.id, g.files));
    // An opened package can stand in for a built-in game of the same name.
    return [...builtIn.map((b) => { const o = opened.find((g) => g.id === b.id); return o ? { ...o, replaces: true } : b; }), ...opened.filter((g) => !builtIn.some((b) => b.id === g.id))];
  },
  async add(id, files) {
    try { await table('readwrite', (s) => s.put({ id, files })); memory.delete(id); } catch { memory.set(id, { id, files }); }
    this.setEdits(id, {});
  },
  async remove(id) {
    memory.delete(id);
    try { await table('readwrite', (s) => s.delete(id)); } catch { /* no database */ }
    this.setEdits(id, {});
  },
  god: () => read('quest-god') === true,
  setGod(on) { write('quest-god', on || null); },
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
  saveKey: (id) => 'quest-save:' + id,
  progress(id) { return read('quest-save:' + id); },

  // Everything that belongs in a game's package, script changes included.
  async files(game) {
    const edits = this.edits(game);
    if (game.files) return { ...game.files, ...edits };
    try { return await gather(ENTRY, async (n) => edits[n] ?? game.read(n)); } catch { return { ...await gather(ENTRY, game.read), ...edits }; }
  },
};
