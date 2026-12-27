// Keeps opened games and progress on the server, when it offers to. Without that, everything stays in the browser.
// Progress is written in the browser first and sent on from there, so a lost connection loses nothing.
import { readPack, writePack } from './quest/pack.js';
import { browser } from './engine/state.js';

const { read, write } = browser;
const OURS = 'quest-save@', RETRY = 10000;

async function call(method, what, query = {}, body) {
  // keepalive lets the last save through when the page is closing. Browsers only allow it for small ones.
  const r = await fetch(`api/${what}?${new URLSearchParams(query)}`, { method, signal: AbortSignal.timeout(20000), body, cache: 'no-store', keepalive: typeof body === 'string' && body.length < 30000 });
  if (r.ok || r.status === 409) return r;
  let text = '';
  try { text = (await r.json()).error; } catch { /* not our server's answer */ }
  throw Object.assign(new Error(text || 'The server isn\'t answering.'), { plain: true, status: r.status });
}

// Which browser this is, so a save it sent itself never looks like someone else's.
let device = read('quest-device');
if (!device) { device = Math.random().toString(36).slice(2) + Date.now().toString(36); write('quest-device', device); }

// ---- progress as this browser knows it: { state, base: the server's copy it carries on from, dirty: not sent yet } ----
const memory = new Map(); // used when the browser won't keep anything
const keyOf = (player, id) => `${OURS}${encodeURIComponent(player)}:${id}`;
const get = (key) => read(key) || memory.get(key) || null;
function put(key, rec) { if (write(key, rec)) memory.delete(key); else memory.set(key, rec); }
function keys(start) {
  let all = [];
  try { all = Object.keys(localStorage); } catch { /* not allowed */ }
  return [...new Set([...all, ...memory.keys()])].filter((k) => k.startsWith(start));
}
const split = (key) => { const at = key.indexOf(':'); return { player: decodeURIComponent(key.slice(OURS.length, at)), id: key.slice(at + 1) }; };

const conflicts = new Map();  // key -> the server's save, when another device got ahead of this one
const packs = new Map();      // rev -> files
let games = [], line = Promise.resolve(), sending = false, timer = 0;
// Talks to the server about progress one step at a time, so an old answer can't undo a newer save.
const inLine = (act) => { const p = line.then(act); line = p.catch(() => {}); return p; };

function trouble(text) { if (sync.trouble !== text) { sync.trouble = text; sync.onTrouble?.(); } }

function flush() {
  if (sending) return;
  sending = true;
  clearTimeout(timer);
  inLine(async () => {
    try {
      const next = () => keys(OURS).find((k) => get(k).dirty && !conflicts.has(k));
      for (let k; (k = next());) await send(k);
      trouble('');
    } catch (e) {
      trouble(`Not on the server yet: ${e.plain ? e.message : 'it isn\'t answering.'} Your progress is safe in this browser, which will keep trying.`);
      timer = setTimeout(flush, RETRY);
    } finally { sending = false; }
  });
}

async function send(key) {
  const rec = get(key), was = JSON.stringify(rec.state);
  const r = await call('PUT', 'save', split(key), JSON.stringify({ by: device, base: rec.base, state: rec.state }));
  const answer = await r.json(), now = get(key);
  if (r.status === 409) { conflicts.set(key, answer); sync.onConflict?.(); return; }
  put(key, { ...now, base: answer.rev, dirty: JSON.stringify(now.state) !== was });
}

export const sync = {
  on: false, player: null, players: [], trouble: '',
  onTrouble: null, onConflict: null,

  // Finds out if the server keeps things. A single built file has no server to ask.
  async start() {
    if (globalThis.QUEST_GAMES) return;
    try {
      const r = await fetch('api/store', { cache: 'no-store' });
      if (r.status >= 500) this.trouble = 'The server couldn\'t open its store, so games and progress stay in this browser for now.';
      const found = await r.json();
      if (!r.ok || !Array.isArray(found.games)) return;
      this.on = true; games = found.games; this.players = found.players;
      const last = read('quest-player');
      if (this.players.includes(last)) this.player = last;
      flush();
    } catch { /* an ordinary web server */ }
  },

  // ---- games ----
  async games() {
    const store = await (await call('GET', 'store')).json();
    this.players = store.players;
    games = store.games;
    const got = await Promise.all(games.map(async ({ id, rev }) => {
      try {
        if (!packs.has(rev)) packs.set(rev, await readPack(await (await call('GET', 'game', { id })).arrayBuffer()));
        return { id, files: packs.get(rev) };
      } catch { return null; } // taken away meanwhile
    }));
    return got.filter(Boolean);
  },
  async addGame(id, files) { await call('PUT', 'game', { id }, new Blob([await writePack(files)])); },
  async removeGame(id) { await call('DELETE', 'game', { id }); },

  // ---- players ----
  async choose(name) {
    // Typing a name in other letters is still the same person.
    name = this.players.find((p) => p.toLowerCase() === name.toLowerCase()) || name;
    await call('PUT', 'player', { player: name });
    if (!this.players.includes(name)) this.players.push(name);
    this.player = name;
    write('quest-player', name);
  },
  // Progress made in this browser before there were players, as { id: state }.
  unclaimed() { return Object.fromEntries(keys('quest-save:').map((k) => [k.slice(11), read(k)]).filter(([, s]) => s?.at)); },
  claim() {
    for (const [id, state] of Object.entries(this.unclaimed())) {
      const key = keyOf(this.player, id), rec = get(key);
      if (rec) continue;
      put(key, { state, base: null, dirty: true });
      write('quest-save:' + id, null);
    }
  },

  // ---- progress ----
  progress(id) { return get(keyOf(this.player, id))?.state || null; },
  save(id, state) {
    const key = keyOf(this.player, id);
    put(key, { base: null, ...get(key), state, dirty: true });
    flush();
    return true;
  },
  // Fetches this player's progress. `running` names the game being played at that moment, if any, whose progress must not change under it.
  pull(running = () => null) {
    return inLine(async () => {
      const player = this.player;
      if (!player) return;
      const found = await (await call('GET', 'saves', { player })).json();
      for (const [id, theirs] of Object.entries(found)) {
        const key = keyOf(player, id), rec = get(key), take = { state: theirs.state, base: theirs.rev, dirty: false };
        if (rec?.base === theirs.rev) conflicts.delete(key);
        else if (rec && theirs.by === device) put(key, { ...rec, base: theirs.rev });
        else if (rec && JSON.stringify(rec.state) === JSON.stringify(theirs.state)) { put(key, take); conflicts.delete(key); }
        else if (rec?.dirty || id === running()) conflicts.set(key, theirs);
        else put(key, take);
      }
      // If the server lost a save, give it back.
      const start = keyOf(player, '');
      for (const key of keys(start)) if (!Object.hasOwn(found, key.slice(start.length)) && get(key).base) put(key, { ...get(key), base: null, dirty: true });
    }).then(flush);
  },
  // The save another device made for this game, if this browser hasn't been told what to do about it.
  conflict(id) { return (this.player && conflicts.get(keyOf(this.player, id))?.state) || null; },
  settle(id, theirs) {
    const key = keyOf(this.player, id), other = conflicts.get(key), rec = get(key);
    if (!other || (!theirs && !rec)) return;
    conflicts.delete(key);
    put(key, theirs ? { state: other.state, base: other.rev, dirty: false } : { ...rec, base: other.rev, dirty: true });
    flush();
  },
};
