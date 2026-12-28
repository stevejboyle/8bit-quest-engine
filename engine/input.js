// One virtual pad: up, down, left, right, a, b, start. Keyboard, gamepad and touch all feed it.
// While a screen wants text (`typing`), the keyboard sends letters instead, and only the arrows still work as a pad.
// If it only wants digits, the letter keys stay buttons too.
export const KEYS = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  KeyZ: 'a', Space: 'a', KeyJ: 'a', KeyX: 'b', KeyK: 'b', Escape: 'b', Enter: 'start', NumpadEnter: 'start',
};
const PAD = { 12: 'up', 13: 'down', 14: 'left', 15: 'right', 0: 'a', 1: 'b', 2: 'b', 9: 'start' };
export const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export class Input {
  constructor() {
    this.sources = {};        // button -> Set of things holding it down
    this.order = [];          // directions held, newest last
    this.queued = new Set();  // presses since the last step, so a very quick tap still counts
    this.now = new Set();
    this.repeat = {};
    this.onFirst = null;
    this.typing = false;      // 'text', 'digits' or false. Set by the engine, from the screen on top
    this.keyboard = false;    // whether the last thing pressed was a key, so hints can name the right one
    this.typed = []; this.typedNext = [];    // letters, 'Enter', 'Backspace' and 'Escape' for this step, and for the next
    this.point = null; this.pointNext = null; // where the game screen was clicked or tapped, in its own pixels
  }

  attach(target) {
    target.addEventListener('keydown', (e) => {
      const b = KEYS[e.code], text = this.typing && !e.code.startsWith('Arrow') && !(this.typing === 'digits' && /^[^\d]$/.test(e.key));
      if (text ? !this.isText(e) : !b || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.('textarea, input, select, dialog')) return;
      if (e.target.closest?.('button, a') && (e.code === 'Space' || e.key === 'Enter')) return;
      e.preventDefault();
      this.keyboard = true;
      if (text) { this.onFirst?.(); if (!e.repeat || e.key === 'Backspace') this.typedNext.push(e.key); return; }
      if (!e.repeat) this.press(b, e.code);
    });
    target.addEventListener('keyup', (e) => { if (KEYS[e.code]) this.release(KEYS[e.code], e.code); });
    target.addEventListener('blur', () => this.releaseAll());
  }

  // Some keyboards need Alt or AltGr for signs such as @, so those count. Shortcuts don't.
  isText(e) {
    if (e.metaKey || (e.ctrlKey && !e.getModifierState?.('AltGraph'))) return false;
    return e.key.length === 1 || ['Enter', 'Backspace', 'Escape'].includes(e.key);
  }
  touch(x, y) { this.onFirst?.(); this.pointNext = { x, y }; }

  press(b, source) {
    this.onFirst?.();
    if (/pad|touch/.test(source)) this.keyboard = false;
    const set = (this.sources[b] ||= new Set());
    if (!set.size) {
      this.queued.add(b);
      if (b in DIRS) this.order.push(b);
    }
    set.add(source);
  }

  release(b, source) {
    const set = this.sources[b];
    if (!set?.delete(source) || set.size) return;
    this.order = this.order.filter((d) => d !== b);
  }

  releaseAll() { this.sources = {}; this.order = []; }

  step() {
    this.pollGamepad();
    this.now = this.queued;
    this.queued = new Set();
    this.typed = this.typedNext; this.typedNext = [];
    this.point = this.pointNext; this.pointNext = null;
    for (const b in DIRS) this.repeat[b] = this.held(b) ? (this.repeat[b] || 0) + 1 : 0;
  }

  pollGamepad() {
    let pad = null;
    try { pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected !== false); } catch { return; }
    // Unplugged. Whatever it held is let go, and keys or a finger held at that moment stay down.
    if (!pad) { if (this.hadPad) { this.hadPad = false; for (const b in this.sources) this.release(b, 'pad'); } return; }
    this.hadPad = true;
    const want = {};
    for (const i in PAD) if (pad.buttons[i]?.pressed) want[PAD[i]] = true;
    const [x = 0, y = 0] = pad.axes;
    if (Math.abs(x) > 0.5 && Math.abs(x) >= Math.abs(y)) want[x < 0 ? 'left' : 'right'] = true;
    else if (Math.abs(y) > 0.5) want[y < 0 ? 'up' : 'down'] = true;
    for (const b of ['up', 'down', 'left', 'right', 'a', 'b', 'start']) {
      const has = this.sources[b]?.has('pad');
      if (want[b] && !has) this.press(b, 'pad');
      if (!want[b] && has) this.release(b, 'pad');
    }
  }

  held(b) { return !!this.sources[b]?.size; }
  pressed(b) { return this.now.has(b); }
  // For menus: true on the press, then repeatedly while held.
  tapped(b) { const n = this.repeat[b] || 0; return this.pressed(b) || (n > 22 && n % 7 === 0); }
  // The newest direction still held wins, so rolling from one key to the next feels right.
  dir() { return this.order[this.order.length - 1] || null; }
}
