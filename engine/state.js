// Everything that gets saved lives in one plain object, so saving is just JSON.
export const SAVE_VERSION = 1;

// `at` is where the player is, `checkpoint` is where they come back after falling.
// hp counts half hearts.
export function newState(start) {
  return {
    version: SAVE_VERSION, at: { ...start }, checkpoint: { ...start },
    hp: 6, maxHp: 6, coins: 0, keys: 0, items: {}, equipped: null, flags: {}, vars: {}, seen: {}, frames: 0,
  };
}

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
      return s && s.version === SAVE_VERSION ? s : null;
    } catch { return null; }
  }
}
