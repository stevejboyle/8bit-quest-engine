// Drawing. Everything is pixels from text art plus 3- or 4-colour palettes, the way NES carts did it.
import { glyph } from './font.js';

export const W = 256, H = 240, TILE = 16;
const PICTURES = 40; // whole rooms kept drawn: about 20 of them, with two pictures each, in 8 MB

// The NES master palette. Art refers to colours by these hex codes only.
const NES = {
  0x00: '7C7C7C', 0x10: 'BCBCBC', 0x20: 'FCFCFC', 0x0f: '000000', 0x2d: '585858',
  0x01: '0000FC', 0x11: '0078F8', 0x21: '3CBCFC', 0x31: 'A4E4FC', 0x02: '0000BC', 0x12: '0058F8', 0x22: '6888FC', 0x32: 'B8B8F8',
  0x03: '4428BC', 0x13: '6844FC', 0x23: '9878F8', 0x33: 'D8B8F8', 0x04: '940084', 0x14: 'D800CC', 0x24: 'F878F8', 0x34: 'F8B8F8',
  0x05: 'A80020', 0x15: 'E40058', 0x25: 'F85898', 0x35: 'F8A4C0', 0x06: 'A81000', 0x16: 'F83800', 0x26: 'F87858', 0x36: 'F0D0B0',
  0x07: '881400', 0x17: 'E45C10', 0x27: 'FCA044', 0x37: 'FCE0A8', 0x08: '503000', 0x18: 'AC7C00', 0x28: 'F8B800', 0x38: 'F8D878',
  0x09: '007800', 0x19: '00B800', 0x29: 'B8F818', 0x39: 'D8F878', 0x0a: '006800', 0x1a: '00A800', 0x2a: '58D854', 0x3a: 'B8F8B8',
  0x0b: '005800', 0x1b: '00A844', 0x2b: '58F898', 0x3b: 'B8F8D8', 0x0c: '004058', 0x1c: '008888', 0x2c: '00E8D8', 0x3c: '00FCFC',
};
export const color = (code) => {
  if (!(code in NES)) throw new Error(`No NES colour 0x${code.toString(16)}`);
  return '#' + NES[code];
};

export class Gfx {
  constructor(canvas, { sprites, palettes }) {
    canvas.width = W; canvas.height = H;
    this.ctx = canvas.getContext('2d');
    this.ctx.imageSmoothingEnabled = false;
    this.sprites = sprites;
    this.palettes = palettes;
    this.cache = new Map();
    this.pictures = new Map();
  }

  make(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  // The same sprites and colours, painted on another surface.
  on(ctx) { const g = Object.create(this); g.ctx = ctx; return g; }

  // Turns text art into a canvas once per sprite, palette and orientation.
  // In art, '.' is transparent and 0-3 pick a palette entry (sprites use 1-3, tiles use 0-3).
  raster(name, palName, flipX, flipY, turn) {
    const key = `${name}|${palName}|${flipX}|${flipY}|${turn}`;
    let c = this.cache.get(key);
    if (c) return c;
    const rows = this.sprites[name], pal = this.palettes[palName];
    if (!rows) throw new Error(`Unknown sprite "${name}"`);
    if (!pal) throw new Error(`Unknown palette "${palName}"`);
    const w = rows[0].length, h = rows.length;
    c = this.make(turn % 2 ? h : w, turn % 2 ? w : h);
    const x = c.getContext('2d');
    for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) {
      const ch = rows[r][q];
      if (ch === '.') continue;
      let px = flipX ? w - 1 - q : q, py = flipY ? h - 1 - r : r;
      if (turn === 1) [px, py] = [h - 1 - py, px];
      else if (turn === 2) [px, py] = [w - 1 - px, h - 1 - py];
      else if (turn === 3) [px, py] = [py, w - 1 - px];
      x.fillStyle = color(pal[+ch]);
      x.fillRect(px, py, 1, 1);
    }
    this.cache.set(key, c);
    return c;
  }

  // Big pictures, such as whole rooms. Only the ones used last are kept, or a long game would fill a phone's memory with them.
  picture(key, w, h, paint) {
    let c = this.pictures.get(key);
    if (c) this.pictures.delete(key); // goes back in as the newest
    else {
      c = this.make(w, h);
      paint(this.on(c.getContext('2d')));
      if (this.pictures.size >= PICTURES) {
        const [oldest, old] = this.pictures.entries().next().value;
        this.pictures.delete(oldest);
        old.width = old.height = 0; // Safari holds on to the memory of a canvas otherwise
      }
    }
    this.pictures.set(key, c);
    return c;
  }

  sprite(name, pal, x, y, { flipX = false, flipY = false, turn = 0 } = {}) {
    this.ctx.drawImage(this.raster(name, pal, flipX, flipY, turn), Math.round(x), Math.round(y));
  }

  rect(x, y, w, h, code) {
    this.ctx.fillStyle = color(code);
    this.ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  clear(code = 0x0f) { this.rect(0, 0, W, H, code); }

  text(str, x, y, code = 0x20) {
    for (const ch of String(str)) {
      if (ch !== ' ') {
        const key = `font|${ch}|${code}`;
        let c = this.cache.get(key);
        if (!c) {
          c = this.make(8, 8);
          const g = c.getContext('2d');
          g.fillStyle = color(code);
          glyph(ch).forEach((bits, r) => { for (let b = 0; b < 8; b++) if (bits >> b & 1) g.fillRect(b, r, 1, 1); });
          this.cache.set(key, c);
        }
        this.ctx.drawImage(c, Math.round(x), Math.round(y));
      }
      x += 8;
    }
  }

  center(str, y, code) { this.text(str, (W - str.length * 8) / 2, y, code); }

  window(x, y, w, h) {
    this.rect(x, y, w, h, 0x0f);
    this.rect(x + 2, y + 1, w - 4, h - 2, 0x20);
    this.rect(x + 1, y + 2, w - 2, h - 4, 0x20);
    this.rect(x + 3, y + 3, w - 6, h - 6, 0x0f);
  }

  bar(x, y, w, frac, code) {
    this.rect(x, y, w, 5, 0x2d);
    this.rect(x, y, Math.round(w * Math.max(0, Math.min(1, frac))), 5, code);
  }

  // Fades in four hard steps, since the hardware had no alpha.
  fade(amount) {
    const a = Math.ceil(amount * 4) / 4;
    if (a <= 0) return;
    this.ctx.globalAlpha = a;
    this.rect(0, 0, W, H, 0x0f);
    this.ctx.globalAlpha = 1;
  }
}
