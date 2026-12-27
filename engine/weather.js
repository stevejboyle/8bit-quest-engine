// Draws rain, storms, fog and snow, and the tint of the sky. All of it is worked out from the frame number.
import { snowfall } from './snow.js';
import { circle, cutLights } from './dark.js';

const TURN = 90;            // how many steps a change of weather takes to come in
const TINTS = [[255, 255, 255], [255, 212, 168], [176, 132, 196], [84, 100, 184]];   // by darkness
const GLOOM = { rain: [204, 210, 228], storm: [150, 160, 196] };

// `air` remembers what the weather is turning from. Gives [kind, strength from 0 to 1] for all that is showing.
export function blend(air, frame) {
  const k = Math.min(1, Math.max(0, (frame - air.since) / TURN));
  return k < 1 ? [[air.was, 1 - k], [air.kind, k]] : [[air.kind, 1]];
}

function rainfall(g, frame, w, h, drops) {
  for (let i = 0; i < drops; i++) {
    const fall = 5 + i % 3, y = (i * 61 + frame * fall) % (h + 12) - 8, x = (i * 97 + 1000 * w - frame * 1.5) % w;
    g.rect(Math.floor(x), Math.floor(y), 1, 3, i % 3 ? 0x21 : 0x31);
    g.rect(Math.floor(x) - 1, Math.floor(y) + 3, 1, 3, i % 3 ? 0x21 : 0x31);
  }
  // Splashes, each in a new place every time.
  for (let i = 0; i < drops / 4; i++) {
    const age = (frame + i * 5) % 20, turn = Math.floor((frame + i * 5) / 20);
    if (age > 7) continue;
    const x = (i * 151 + turn * 89) % w, y = (i * 67 + turn * 113) % h;
    if (age < 4) g.rect(x, y, 2, 1, 0x31); else { g.rect(x - 2, y - 1, 1, 1, 0x31); g.rect(x + 3, y - 1, 1, 1, 0x31); }
  }
}

// Fog is a scatter of pale dots, thicker in some places, in two layers that drift past each other.
const banks = [];
function fogBank(g, w, h, level) {
  if (banks[level]) return banks[level];
  const c = g.make(w, h), f = g.on(c.getContext('2d')), a = Math.PI * 2 / w;
  const order = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const thick = 0.12 + 0.1 * Math.sin(x * a * 2 + 2 * Math.sin(y / 23)) + 0.06 * Math.sin(x * a * 5 - y / 17);
    if ((order[(y % 4) * 4 + x % 4] + 0.5) / 16 < thick * level / 4) f.rect(x, y, 1, 1, 0x20);
  }
  return (banks[level] = c);
}
function fog(g, frame, w, h, k) {
  const bank = fogBank(g, w, h, Math.ceil(k * 4));
  for (const [speed, flip] of [[0.25, 1], [-0.125, -1]]) {
    // Whole steps of 4 keep the dots of both layers in line, so they don't shimmer.
    const x = (((Math.floor(frame * speed / 4) * 4) % w) + w) % w;
    g.ctx.save();
    if (flip < 0) { g.ctx.translate(0, h); g.ctx.scale(1, -1); }
    g.ctx.drawImage(bank, x, 0); g.ctx.drawImage(bank, x - w, 0);
    g.ctx.restore();
  }
}

// Fog takes on the colour of the sky. Rain and snow are drawn over it, so they show at night.
export function drawFog(g, showing, frame, w, h) { for (const [kind, k] of showing) if (kind === 'fog' && k > 0) fog(g, frame, w, h, k); }
export function drawFalling(g, showing, frame, w, h) {
  for (const [kind, k] of showing) {
    if (k <= 0) continue;
    if (kind === 'snow') snowfall(g, frame, w, h, Math.round(34 * k));
    else if (kind === 'rain' || kind === 'storm') rainfall(g, frame, w, h, Math.round((kind === 'storm' ? 110 : 60) * k));
  }
}

// Lightning comes at odd times, never less than four seconds apart. Gives the steps since the last flash began.
const GAP = 300;
export function sinceFlash(frame) {
  const n = Math.floor(frame / GAP);
  return n * 7 % 5 < 3 ? frame % GAP - n * 37 % 60 : -1;
}

// Colours the whole view, all but the places that are lit.
let mask;
export function tint(g, w, showing, dark, frame, shift) {
  let rgb = TINTS[dark];
  for (const [kind, k] of showing) if (GLOOM[kind]) rgb = rgb.map((v, i) => v * (1 - (1 - GLOOM[kind][i] / 255) * k / (dark + 1)));
  const since = showing.some(([kind, k]) => kind === 'storm' && k === 1) ? sinceFlash(frame) : -1;
  if (since >= 0 && since < 8) rgb = rgb.map((v) => v + (255 - v) * (since < 4 ? 0.8 : 0.4));
  if (rgb.every((v) => v === 255)) return;
  mask ||= g.make(g.ctx.canvas.width, g.ctx.canvas.height);
  const m = mask.getContext('2d');
  m.globalCompositeOperation = 'source-over';
  m.clearRect(0, 0, mask.width, mask.height);
  m.fillStyle = `rgb(${rgb.map(Math.round)})`;
  m.fillRect(0, 0, mask.width, mask.height);
  m.globalCompositeOperation = 'destination-out';
  m.save();
  m.translate(...shift);
  // By night the hero stands out a little, so nobody loses track of them.
  if (dark > 1) { m.globalAlpha = 0.35; circle(m, w.player.x + 8, w.player.y + 8, 16); }
  m.globalAlpha = 0.5; cutLights(m, w, 10);
  m.globalAlpha = 1; cutLights(m, w);
  m.restore();
  g.ctx.globalCompositeOperation = 'multiply';
  g.ctx.drawImage(mask, 0, 0);
  g.ctx.globalCompositeOperation = 'source-over';
}
