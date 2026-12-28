// Everything that gets saved lives in one plain object, so saving is just JSON.
import { chance } from './luck.js';

// Raised only if an engine from before the change could no longer read the save. See docs/STABILITY.md.
export const SAVE_VERSION = 1;

// `at` is where the player is, `checkpoint` is where they come back after falling, and `entrance` is where they came into this map or dungeon.
// `terrain` holds the tiles that scripts have changed, by room.
// `clock` is added by a game that has one. `skies` is the weather scripts have set, by map, and `seed` picks the rest.
// `journal` is what the hero has been asked to do. See journal.js.
// `clues` is the evidence found so far. See evidence.js. `countdown` is there only while one runs. See countdown.js.
// `named` says that rooms and things are noted by name. See saves.js.
// hp counts half hearts.
export function newState(start) {
  return {
    version: SAVE_VERSION, at: { ...start }, checkpoint: { ...start }, entrance: { ...start },
    hp: 6, maxHp: 6, coins: 0, items: {}, equipped: null, flags: {}, vars: {}, seen: {}, frames: 0,
    keyring: {}, dungeon: '', charts: {}, limits: {}, jinxed: false, terrain: {}, skies: {}, journal: {}, clues: {}, seed: Math.floor(chance() * 1e9), named: true,
  };
}

// Fills in anything a save from an older version of the engine lacks.
export function upgrade(saved) {
  const s = { ...newState(saved.at), ...saved };
  if (saved.keys) s.keyring = { '': saved.keys, ...s.keyring };
  delete s.keys;
  if (!saved.named) delete s.named;
  if (!saved.entrance) s.entrance = { ...s.checkpoint };
  return s;
}

// Small keys belong to the dungeon they were found in. Outside dungeons they share one ring.
export const keysHeld = (s) => s.keyring[s.dungeon] || 0;
export function addKeys(s, n) { s.keyring[s.dungeon] = Math.max(0, keysHeld(s) + n); }

export function heal(state, n) {
  const was = state.hp;
  state.hp = Math.min(state.maxHp, state.hp + n);
  return state.hp - was;
}

export function addItem(state, id, n = 1) {
  state.items[id] = (state.items[id] || 0) + n;
  if (state.items[id] <= 0) delete state.items[id];
}

// Kinds of item there is no use in owning twice.
const ONE_IS_ENOUGH = ['sword', 'shield', 'armor', 'raft', 'ladder', 'glove', 'masterkey', 'boomerang', 'bow', 'wand', 'candle', 'flute'];
// Why the hero can't use another of this item, or '' if they can.
export function noRoomFor(s, def) {
  const owned = s.items[def.id] || 0, max = s.limits[def.id] || def.max;
  if (def.kind === 'heal') return s.hp >= s.maxHp ? 'You feel fine already.' : '';
  if (def.kind === 'coins') return max && s.coins >= max ? 'You can\'t carry any more.' : '';
  if (def.kind === 'map' || def.kind === 'compass') return s.charts[s.dungeon]?.[def.kind] ? 'You already have that.' : '';
  if (ONE_IS_ENOUGH.includes(def.kind)) return owned ? 'You already have that.' : '';
  return max && owned >= max ? 'You can\'t carry any more.' : '';
}

// What this browser remembers, as JSON. Writing null forgets.
export const browser = {
  read(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  write(key, v) { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); return true; } catch { return false; } },
};

// Where one game's progress goes. `store` can be anything that reads and writes by key.
export class SaveSlot {
  constructor(key, store = browser) { this.key = key; this.store = store; }
  // A save this engine can't read, because a newer one made it. It stays as it is, for when the engine is updated.
  get newer() { return this.store.read(this.key)?.version > SAVE_VERSION; }
  write(state) { return !this.newer && this.store.write(this.key, state); }
  // For a store that takes a while. If the last `write` gave false but it's still on its way somewhere, this waits a moment and
  // gives whether it got there. Null if there is nothing to wait for.
  landed() { return this.store.landed?.(this.key) ?? null; }
  read() {
    const s = this.store.read(this.key);
    return s && s.version === SAVE_VERSION ? upgrade(s) : null;
  }
}
