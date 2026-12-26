// Darkness for unlit rooms: black everywhere except stepped circles of light.
import { TILE } from './gfx.js';

let mask;
export function darken(g, w) {
  const W = 256, H = 192;
  mask ||= g.make(W, H);
  const m = mask.getContext('2d');
  m.globalCompositeOperation = 'source-over';
  m.fillStyle = '#000';
  m.clearRect(0, 0, W, H);
  m.fillRect(0, 0, W, H);
  m.globalCompositeOperation = 'destination-out';
  const flicker = (w.engine.frame >> 3) % 2;
  const circle = (cx, cy, r) => {
    for (let y = -r; y < r; y += 2) { const half = Math.round(Math.sqrt(r * r - y * y) / 2) * 2; m.fillRect(Math.round(cx) - half, Math.round(cy) + y, half * 2, 2); }
  };
  circle(w.player.x + 8, w.player.y + 8, 26);
  for (const a of w.actors) if (a.glow) circle(a.x + a.ox + a.w / 2, a.y + a.oy + a.h / 2, a.glow + flicker * 2);
  // Torches set in the walls give a little light of their own.
  w.room.art.forEach((row, y) => [...row].forEach((ch, x) => { if (w.game.tiles[ch].glow) circle(x * TILE + 8, y * TILE + 8, 22 + flicker * 2); }));
  g.ctx.drawImage(mask, 0, 0);
}
