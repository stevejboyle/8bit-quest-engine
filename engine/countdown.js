// A countdown that a script starts, such as "Trace 1:00". Only one runs at a time, and it's saved with everything else.
// It runs whenever the player could be doing something about it: moving about, typing a code or reading a terminal.
// It holds while anyone talks, and on the pause screen.
import { W } from './gfx.js';

export const LABEL_WIDTH = 20, LONGEST = 99 * 60 + 59;
const HURRY = 10;   // seconds left when it turns red and starts to tick

// `then` names the scene to run at zero. A name can be saved, and a script can't.
export function begin(state, seconds, label, then) { state.countdown = { left: seconds * 60, full: seconds * 60, label, then }; }
// After a fall the hero gets the whole time again. Otherwise a save with two seconds left could never be won.
export function again(state) { if (state.countdown) state.countdown.left = state.countdown.full; }
export const secondsLeft = (s) => (s.countdown ? Math.ceil(s.countdown.left / 60) : 0);

// One step of time. True once there is none left.
export function tick(w) {
  const c = w.state.countdown;
  if (!c) return false;
  if (--c.left > 0) { if (c.left <= HURRY * 60 && c.left % 60 === 0) w.sfx('move'); return false; }
  return true;
}

export const timeText = (s) => { const n = secondsLeft(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
export const timeColor = (s) => (secondsLeft(s) <= HURRY ? 0x16 : 0x28);
export function drawCountdown(g, s) {
  if (!s.countdown) return;
  const text = `${s.countdown.label} ${timeText(s)}`.trim(), w = text.length * 8 + 14;
  g.window((W - w) / 2, 52, w, 15);
  g.center(text, 56, timeColor(s));
}
