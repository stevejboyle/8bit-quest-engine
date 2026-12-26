// Everything that gets saved lives in one plain object, so saving is just JSON.
export const SAVE_VERSION = 1;

// `at` is where the player is, `checkpoint` is where they come back after falling.
// hp counts half hearts.
export function newState(start) {
  return {
    version: SAVE_VERSION, at: { ...start }, checkpoint: { ...start },
    hp: 6, maxHp: 6, coins: 0, items: {}, equipped: null, flags: {}, vars: {}, seen: {}, frames: 0,
    keyring: {}, dungeon: '', charts: {}, limits: {}, jinxed: false,
  };
}

// Fills in anything a save from an older version of the engine lacks.
export function upgrade(saved) {
  const s = { ...newState(saved.at), ...saved };
  if (saved.keys) s.keyring = { '': saved.keys, ...s.keyring };
  delete s.keys;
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

export class SaveSlot {
  constructor(key) { this.key = key; }
  write(state) { try { localStorage.setItem(this.key, JSON.stringify(state)); return true; } catch { return false; } }
  read() {
    try {
      const s = JSON.parse(localStorage.getItem(this.key));
      return s && s.version === SAVE_VERSION ? upgrade(s) : null;
    } catch { return null; }
  }
}
