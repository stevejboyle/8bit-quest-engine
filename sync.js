// Keeps opened games and progress on the server, when it offers to. Without that, everything stays in the browser.
// Progress is written in the browser first and sent on from there, so a lost connection loses nothing.
// If the browser has no room for it, the page itself holds it until the server has it, and says so.
import { readPack, writePack } from './quest/pack.js';
import { browser } from './engine/state.js';

const { read, write } = browser;
const OURS = 'quest-save@', RETRY = 10000, PATIENCE = 5000, TRAIL = 100;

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

// ---- progress as this browser knows it: { state, base: the server's copy it carries on from, dirty: not sent yet, mark, trail } ----
// Every save gets a `mark` of its own, and `trail` lists the marks of the last ones it carries on from. So of two saves,
// anyone can tell if one came after the other, or if they went separate ways and only the player can say which to keep.
// The game goes on changing the state it asked to save, and the one it got to carry on from. So states are copied on their way
// in and out, the way the browser's storage does it by itself, and a record never changes once it's made.
const copy = (state) => JSON.parse(JSON.stringify(state ?? null));
const memory = new Map(); // what the browser had no room for. It's newer than what is stored, which stays as it was
const keyOf = (player, id) => `${OURS}${encodeURIComponent(player)}:${id}`;
const follows = (rec, mark) => !!mark && !!rec?.trail?.includes(mark);
function get(key) {
  const held = memory.get(key), stored = read(key);
  // Another tab may have stored something since that carries on from what this one holds.
  return held && !follows(stored, held.mark) ? held : stored;
}
// Gives true if the browser has it, so it outlives the page.
function put(key, rec) { const ok = write(key, rec); if (ok) memory.delete(key); else memory.set(key, rec); return ok; }
const next = (rec, state) => ({ base: null, ...rec, state, dirty: true, mark: Math.random().toString(36).slice(2, 12), trail: [...(rec?.trail || []), ...(rec?.mark ? [rec.mark] : [])].slice(-TRAIL) });
// Whether it would still be there if the page closed now: in the browser, or on the server.
const safe = (key) => { const held = memory.get(key); return !held?.dirty || get(key) !== held; };
function keys(start) {
  let all = [];
  try { all = Object.keys(localStorage); } catch { /* not allowed */ }
  return [...new Set([...all, ...memory.keys()])].filter((k) => k.startsWith(start));
}
const taken = ({ state, rev, mark, trail }) => ({ state, base: rev, dirty: false, mark, trail });
const split = (key) => { const at = key.indexOf(':'); return { player: decodeURIComponent(key.slice(OURS.length, at)), id: key.slice(at + 1) }; };

const conflicts = new Map();  // key -> the server's save, when another device got ahead of this one
const packs = new Map();      // rev -> files
let games = [], line = Promise.resolve(), sending = false, timer = 0, slow = 0, problem = '';
// Talks to the server about progress one step at a time, so an old answer can't undo a newer save.
const inLine = (act) => { const p = line.then(act); line = p.catch(() => {}); return p; };

function trouble(text) { if (sync.trouble !== text) { sync.trouble = text; sync.onTrouble?.(); } }
const risky = () => keys(OURS).some((k) => !safe(k));
function report() {
  clearTimeout(slow);
  if (risky()) trouble(`Your latest progress isn't saved yet. This browser has no room for it, and the server ${problem ? `doesn't have it: ${problem}` : 'hasn\'t confirmed it.'} Keep this page open, or it will be lost.`);
  else trouble(problem && `Not on the server yet: ${problem} Your progress is safe in this browser, which will keep trying.`);
}

function flush() {
  if (sending) return;
  sending = true;
  clearTimeout(timer);
  inLine(async () => {
    try {
      for (const k of [...memory.keys()]) put(k, get(k)); // there may be room again
      const waiting = () => keys(OURS).find((k) => get(k).dirty && !conflicts.has(k));
      for (let k; (k = waiting());) await send(k);
      problem = '';
    } catch (e) {
      problem = e.plain ? e.message : 'it isn\'t answering.';
      timer = setTimeout(flush, RETRY);
    } finally { sending = false; report(); }
  });
}

async function send(key) {
  const rec = get(key), was = JSON.stringify(rec.state);
  const r = await call('PUT', 'save', split(key), JSON.stringify({ by: device, base: rec.base, mark: rec.mark, trail: rec.trail, state: rec.state }));
  const answer = await r.json(), now = get(key);
  if (r.status === 409) { conflicts.set(key, answer); sync.onConflict?.(); return; }
  put(key, { ...now, base: answer.rev, dirty: JSON.stringify(now.state) !== was });
}

export const sync = {
  on: false, player: null, players: [], trouble: '',
  onTrouble: null, onConflict: null,

  // Shows something, or nothing, to a player whose progress stays in the browser.
  say: trouble,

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
      // Without room for a second copy, the first one stays where it is.
      if (put(key, next(null, state))) write('quest-save:' + id, null);
    }
  },

  // ---- progress ----
  progress(id) { return copy(get(keyOf(this.player, id))?.state); },
  // Gives true if the browser has it. If not, it's on its way to the server, and `landed` says how that went.
  save(id, state) {
    const key = keyOf(this.player, id), kept = put(key, next(get(key), copy(state)));
    flush();
    if (!kept) { clearTimeout(slow); slow = setTimeout(report, 2000); }
    return kept;
  },
  // Waits a moment for a save that only this page holds, and gives true once it's safe. Null if there is none.
  landed(id) {
    const key = keyOf(this.player, id);
    if (!this.player || safe(key)) return null;
    flush();
    let bell;
    return Promise.race([line, new Promise((done) => { bell = setTimeout(done, PATIENCE); })]).then(() => { clearTimeout(bell); if (!safe(key)) report(); return safe(key); });
  },
  kept(id) { return safe(keyOf(this.player, id)); },
  // Whether closing the page now would lose a save.
  risky,
  // Fetches this player's progress. `running` names the game being played at that moment, if any, whose progress must not change under it.
  pull(running = () => null) {
    return inLine(async () => {
      const player = this.player;
      if (!player) return;
      const found = await (await call('GET', 'saves', { player })).json();
      for (const [id, theirs] of Object.entries(found)) {
        const key = keyOf(player, id), rec = get(key), take = taken(theirs);
        if (rec?.base === theirs.rev) conflicts.delete(key);
        else if (rec && JSON.stringify(rec.state) === JSON.stringify(theirs.state)) { put(key, take); conflicts.delete(key); }
        // Ours came after theirs, and the answer to that one never got here. Before engine 1.0.2 saves had no marks to tell by.
        else if (rec && (theirs.mark ? follows(rec, theirs.mark) : theirs.by === device && rec.dirty)) { put(key, { ...rec, base: theirs.rev, dirty: true }); conflicts.delete(key); }
        else if (id !== running() && (!rec?.dirty || follows(theirs, rec.mark))) { put(key, take); conflicts.delete(key); }
        else conflicts.set(key, theirs);
      }
      // If the server lost a save, give it back.
      const start = keyOf(player, '');
      for (const key of keys(start)) if (!Object.hasOwn(found, key.slice(start.length)) && get(key).base) put(key, { ...get(key), base: null, dirty: true });
    }).then(flush);
  },
  // The save another device made for this game, if this browser hasn't been told what to do about it.
  conflict(id) { return this.player ? copy(conflicts.get(keyOf(this.player, id))?.state) : null; },
  settle(id, theirs) {
    const key = keyOf(this.player, id), other = conflicts.get(key), rec = get(key);
    if (!other || (!theirs && !rec)) return;
    conflicts.delete(key);
    put(key, theirs ? taken(other) : { ...next(rec, rec.state), base: other.rev });
    flush();
  },
};
