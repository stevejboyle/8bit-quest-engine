// Everything around the world: title, status bar, pause, game over and ending.
import { W, H } from './gfx.js';
import { Menu, wrap } from './ui.js';
import { World } from './world.js';
import { newState, SaveSlot, addItem } from './state.js';

function big(g, str, y, code, scale = 2) {
  g.ctx.save();
  g.ctx.translate(Math.round((W - str.length * 8 * scale) / 2), y);
  g.ctx.scale(scale, scale);
  g.text(str, 0, 0, code);
  g.ctx.restore();
}

// A night sky over hills, drawn from numbers so every game gets one for free.
function nightSky(g, frame) {
  g.clear(0x0f);
  for (let i = 0; i < 46; i++) {
    const x = (i * 97 + 13) % 256, y = (i * 53 + 7) % 130;
    if ((frame + i * 37) % 190 > 14) g.rect(x, y, 1, 1, i % 5 ? 0x10 : 0x31);
  }
  for (let y = -13; y <= 13; y++) { const w = Math.round(Math.sqrt(182 - y * y)); g.rect(206 - w, 34 + y, w * 2, 1, 0x37); }
  g.rect(199, 27, 5, 4, 0x27); g.rect(209, 38, 6, 5, 0x27); g.rect(202, 41, 3, 2, 0x27);
  const ridge = (base, amp, a, b, code) => {
    for (let x = 0; x < W; x += 4) { const h = Math.round((base + amp * (Math.sin(x * a) + Math.sin(x * b + 2))) / 4) * 4; g.rect(x, H - h, 4, h, code); }
  };
  ridge(82, 13, 0.021, 0.047, 0x01 + 1);
  ridge(54, 9, 0.03, 0.013, 0x0c);
  ridge(24, 4, 0.05, 0.02, 0x0b);
}

export function addScreens(engine, game, slot = new SaveSlot('quest-save:' + game.title)) {
  const begin = (state) => {
    game.ended = false;
    const world = new World(engine, game, state);
    engine.replaceAll(world);
    return world;
  };

  game.play = begin;
  game.save = (w) => slot.write(w.state);
  game.newGame = () => {
    const w = begin(newState(game.start()));
    if (game.begin) w.queue.unshift(() => game.begin(w));
    return w;
  };

  game.nextItem = (w, step) => {
    const own = Object.keys(w.state.items).filter((id) => game.items[id]?.equip);
    if (!own.length) { w.state.equipped = null; return; }
    w.state.equipped = own[(own.indexOf(w.state.equipped) + step + own.length) % own.length];
  };

  game.useItem = (w, id) => {
    const def = game.items[id];
    if (def.kind === 'bomb') {
      if (w.actors.some((a) => a.type === 'bomb')) return;
      addItem(w.state, id, -1);
      w.spawn({ type: 'bomb', px: w.player.x, py: w.player.y + 2 });
      w.sfx('move');
    } else if (def.onUse) w.run(() => def.onUse(w));
  };

  game.drawHud = (g, w) => {
    const s = w.state;
    g.rect(0, 0, W, 48, 0x0f);
    // Rooms visited on this map, with the current one lit.
    const rows = w.map.rooms, cols = Math.max(...rows.map((r) => r.length));
    const cw = Math.min(14, Math.floor(56 / cols)), ch = Math.min(9, Math.floor(34 / rows.length));
    const mx = 12 + (56 - cw * cols >> 1), my = 7 + (34 - ch * rows.length >> 1);
    rows.forEach((r, ry) => r.forEach((id, rx) => {
      if (!id) return;
      const here = rx === w.rx && ry === w.ry;
      if (here || s.seen[`${w.mapId}/${rx},${ry}`]) g.rect(mx + rx * cw, my + ry * ch, cw - 1, ch - 1, here ? 0x2a : 0x00);
      else g.rect(mx + rx * cw + (cw >> 1) - 1, my + ry * ch + (ch >> 1) - 1, 2, 2, 0x2d);
    }));
    g.sprite('miniCoin', 'gold', 80, 13); g.text(String(s.coins).padStart(2, '0'), 92, 13);
    g.sprite('miniKey', 'gold', 80, 29); g.text(String(s.keys).padStart(2, '0'), 92, 29);
    const slotBox = (x, label, id, pal) => {
      g.rect(x, 9, 22, 32, 0x12); g.rect(x + 1, 10, 20, 30, 0x0f);
      g.rect(x + 6, 6, 10, 8, 0x0f); g.text(label, x + 8, 6);
      const d = id && game.items[id];
      if (d) g.sprite(d.sprite, pal || d.pal, x + 3, 16);
      if (d?.kind === 'bomb') g.text(String(s.items[id] || 0), x + 13, 31);
    };
    slotBox(120, 'B', s.equipped);
    slotBox(148, 'A', s.items[game.hero.weapon] ? game.hero.weapon : null);
    g.text('HEALTH', 184, 8, 0x16);
    for (let i = 0; i < s.maxHp / 2; i++) {
      const v = s.hp - i * 2;
      g.sprite(v >= 2 ? 'heartFull' : v === 1 ? 'heartHalf' : 'heartEmpty', 'heart', 184 + (i % 8) * 8, 21 + Math.floor(i / 8) * 9);
    }
  };

  game.pauseScene = (w) => ({
    overlay: true,
    note: '',
    update(e) {
      if (e.input.tapped('right')) { game.nextItem(w, 1); w.sfx('move'); }
      if (e.input.tapped('left')) { game.nextItem(w, -1); w.sfx('move'); }
      if (e.input.pressed('a')) { const ok = game.save(w); this.note = ok ? 'Saved' : 'Could not save'; w.sfx(ok ? 'heal' : 'deny'); }
      if (e.input.pressed('start') || e.input.pressed('b')) { w.sfx('back'); e.remove(this); }
    },
    draw(g, e) {
      g.window(8, 52, 240, 180);
      g.text(w.map.label, 24, 66, 0x28);
      const own = Object.keys(w.state.items).map((id) => game.items[id]).filter(Boolean);
      const tools = own.filter((d) => d.equip), rest = own.filter((d) => !d.equip);
      g.text('B button', 24, 88, 0x21);
      if (!tools.length) g.text('Nothing yet', 24, 106, 0x00);
      tools.slice(0, 8).forEach((d, i) => {
        const x = 24 + i * 26;
        if (d.id === w.state.equipped) { if (e.frame % 24 < 18) { g.rect(x - 3, 101, 22, 22, 0x16); g.rect(x - 2, 102, 20, 20, 0x0f); } }
        g.sprite(d.sprite, d.pal, x, 104);
      });
      const cur = game.items[w.state.equipped];
      if (cur) g.text(`${cur.label}${w.state.items[cur.id] > 1 ? ' x' + w.state.items[cur.id] : ''}`, 24, 128);
      g.text('Belongings', 24, 148, 0x21);
      if (!rest.length) g.text('Nothing yet', 24, 166, 0x00);
      rest.slice(0, 8).forEach((d, i) => g.sprite(d.sprite, d.pal, 24 + i * 26, 162));
      g.text(this.note || (tools.length > 1 ? '< > choose' : ''), 24, 190, this.note ? 0x2a : 0x10);
      g.text('A save     START return', 24, 208, 0x10);
    },
  });

  game.gameOverScene = (w) => ({
    enter(e) {
      e.push(new Menu(['Carry on', 'Back to title'], { x: 72, y: 130, cancel: false }, (i) => {
        e.transition(() => { if (i) game.title_(); else { e.scenes = [w]; w.revive(); } });
      }));
    },
    draw(g) { g.clear(0x0f); big(g, 'You fell', 70, 0x16); },
  });

  game.endingScene = (w, texts) => ({
    t: 0,
    enter(e) { e.audio.play(game.titleMusic); },
    update(e) { if (++this.t > 90 && (e.input.pressed('a') || e.input.pressed('start'))) e.transition(game.title_); },
    draw(g, e) {
      nightSky(g, e.frame);
      big(g, 'The End', 34, 0x28);
      let y = 78;
      for (const t of texts) { for (const l of wrap(t, 28)) { g.center(l, y, 0x20); y += 14; } y += 8; }
      const s = Math.floor(w.state.frames / 60);
      g.center(`Time ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, 196, 0x31);
      if (this.t > 90 && e.frame % 60 < 40) g.center('Press START', 216, 0x20);
    },
  });

  game.title_ = () => {
    const saved = slot.read();
    engine.replaceAll({
      enter(e) {
        e.audio.play(game.titleMusic);
        const go = (i) => {
          const load = saved && i === 0;
          e.transition(() => {
            if (!load) return void game.newGame();
            // A changed script may have moved things, so fall back to the start if the saved spot is gone.
            try { game.play(saved); } catch { game.play({ ...saved, at: game.start(), checkpoint: game.start() }); }
          });
        };
        e.push(new Menu(saved ? ['Continue', 'New game'] : ['Start'], { x: saved ? 76 : 88, y: 144, cancel: false }, go));
      },
      draw(g, e) {
        nightSky(g, e.frame);
        if (game.title.length <= 15) { big(g, game.title, 66, 0x0c); big(g, game.title, 64, 0x20); } else g.center(game.title, 68, 0x20);
        if (game.subtitle) g.center(game.subtitle, 92, 0x28);
        g.sprite(game.hero.side[(e.frame >> 4) % 2], game.hero.pal, (e.frame / 2) % 300 - 24, 210);
      },
    });
  };
  return game;
}
