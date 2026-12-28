// Everything around the world: title, status bar, pause, game over and ending.
import { W, H } from './gfx.js';
import { Menu, wrap } from './ui.js';
import { MORE } from './font.js';
import { World } from './world.js';
import { newState, SaveSlot, keysHeld } from './state.js';
import { roomKey } from './saves.js';
import { floors, chartOf, drawChart } from './chart.js';
import { pagesOf, drawPages } from './journal.js';
import { evidencePages, hasEvidence } from './evidence.js';
import { snowfall } from './snow.js';
import { clockText } from './sky.js';

// On the pause screen: how many things go in a row, how many fit, and how many fit on a page with their names.
const ROW = 9, ROOM = 18, NAMED = 6;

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
  // A test run never touches the real save.
  game.save = (w) => !w.state.test && slot.write(w.state);
  // What became of a save that couldn't be kept right away: null, or a promise. See SaveSlot.
  game.landed = (w) => (w.state.test ? null : slot.landed?.() ?? null);
  game.newGame = () => {
    const w = begin(newState(game.start()));
    if (game.begin) w.queue.unshift(() => game.begin(w));
    return w;
  };

  // For testing in developer mode: a list of places to jump to, each with what the hero would have by then.
  game.jumpTo = async (i) => {
    const state = { ...newState(game.start()), test: true };
    for (const j of game.jumps.slice(0, i + 1)) { state.at = j.at(); await j.script(new World(engine, game, state)); }
    Object.assign(state, { hp: state.maxHp, frames: 1, seen: {}, at: game.jumps[i].at(), checkpoint: game.jumps[i].at(), entrance: game.jumps[i].at() });
    begin(state);
  };
  const canJump = () => engine.dev && game.jumps.length > 0;
  const jumpMenu = () => engine.push(new Menu(game.jumps.map((j) => j.label), { title: 'Jump to (not saved)', x: 12, y: 28, rows: 12, rowHeight: 14 }, (i) => {
    if (i >= 0) engine.transition(() => game.jumpTo(i));
  }));

  game.nextItem = (w, step) => {
    const own = Object.keys(w.state.items).filter((id) => game.items[id]?.equip);
    if (!own.length) { w.state.equipped = null; return; }
    w.state.equipped = own[(own.indexOf(w.state.equipped) + step + own.length) % own.length];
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
      const here = rx === w.rx && ry === w.ry, chart = s.charts[s.dungeon] || {};
      if (here || s.seen[roomKey(id)]) g.rect(mx + rx * cw, my + ry * ch, cw - 1, ch - 1, here ? 0x2a : 0x00);
      // In a dungeon, rooms nobody has seen stay off the chart until the map turns up.
      else if (chart.map) g.rect(mx + rx * cw, my + ry * ch, cw - 1, ch - 1, 0x02);
      else if (!w.map.dungeon) g.rect(mx + rx * cw + (cw >> 1) - 1, my + ry * ch + (ch >> 1) - 1, 2, 2, 0x2d);
      if (chart.compass && id === w.map.goal && w.engine.frame % 40 < 26) g.rect(mx + rx * cw + (cw >> 1) - 2, my + ry * ch + (ch >> 1) - 2, 3, 3, 0x16);
    }));
    g.sprite('miniCoin', 'gold', 80, 13); g.text(String(s.coins).padStart(2, '0'), 92, 13);
    g.sprite('miniKey', 'gold', 80, 29); g.text(w.best('masterkey') ? 'A' : String(keysHeld(s)).padStart(2, '0'), 92, 29);
    const slotBox = (x, label, id, pal) => {
      g.rect(x, 9, 22, 32, 0x12); g.rect(x + 1, 10, 20, 30, 0x0f);
      g.rect(x + 6, 6, 10, 8, 0x0f); g.text(label, x + 8, 6);
      const d = id && game.items[id];
      if (d) g.sprite(d.sprite, pal || d.pal, x + 3, 16);
      const n = d?.ammo && game.items[d.ammo].kind !== 'coins' ? s.items[d.ammo] || 0 : d?.counted ? s.items[id] || 0 : null;
      if (n !== null) g.text(String(n), x + (n > 9 ? 5 : 13), 31);
    };
    slotBox(120, 'B', s.equipped);
    const jinxed = (w.player.jinx || s.jinxed) && w.engine.frame % 16 < 8;
    slotBox(148, 'A', jinxed ? null : w.best('sword')?.id);
    g.text('HEALTH', 184, 8, 0x16);
    for (let i = 0; i < s.maxHp / 2; i++) {
      const v = s.hp - i * 2;
      g.sprite(v >= 2 ? 'heartFull' : v > 0 ? 'heartHalf' : 'heartEmpty', 'heart', 184 + (i % 8) * 8, 21 + Math.floor(i / 8) * 9);
    }
  };

  // Up and down turn the pages: belongings, all of them by name if there are too many for one page, then the map,
  // then the journal and the evidence if this game has them.
  const belongings = (w) => Object.keys(w.state.items).map((id) => game.items[id]).filter(Boolean);
  const pagesFor = (w) => ['items', ...(belongings(w).filter((d) => !d.equip).length > ROOM ? ['belongings'] : []), 'map', ...(Object.keys(game.quests || {}).length ? ['journal'] : []), ...(hasEvidence(game) ? ['evidence'] : [])];
  game.pauseScene = (w, pages = pagesFor(w)) => ({
    overlay: true,
    secrets: true, note: '', page: 'items', chart: null, floor: 0, leaf: 0,
    turnTo(page) {
      this.page = page;
      if (page === 'map') {
        const all = floors(w);
        this.floor = Math.max(0, all.indexOf(w.map));
        this.chart = chartOf(w, all[this.floor]);
        this.many = all.length > 1;
      } else if (page === 'belongings') {
        const all = belongings(w).filter((d) => !d.equip);
        this.sheets = Array.from({ length: Math.ceil(all.length / NAMED) }, (_, i) => all.slice(i * NAMED, (i + 1) * NAMED));
        this.leaf = 0; this.many = this.sheets.length > 1;
      } else if (page !== 'items') { this.sheets = (page === 'journal' ? pagesOf : evidencePages)(game, w.state); this.leaf = 0; this.many = this.sheets.length > 1; }
      w.sfx('move');
    },
    update(e) {
      if (this.page === 'items' && canJump() && e.input.tapped('down')) { w.sfx('ok'); jumpMenu(); return; }
      const turn = e.input.tapped('up') - e.input.tapped('down');
      if (turn) this.turnTo(pages[(pages.indexOf(this.page) + turn + pages.length) % pages.length]);
      const step = e.input.tapped('right') - e.input.tapped('left');
      if (step && this.page === 'items') { game.nextItem(w, step); w.sfx('move'); }
      else if (step && this.many) {
        const all = floors(w), next = (i, n) => (i + step + n) % n;
        if (this.page === 'map') { this.floor = next(this.floor, all.length); this.chart = chartOf(w, all[this.floor]); } else this.leaf = next(this.leaf, this.sheets.length);
        w.sfx('move');
      }
      if (e.input.pressed('a')) {
        const ok = game.save(w), later = ok ? null : game.landed(w);
        this.note = ok ? 'Saved' : w.state.test ? 'Test run, so not saved' : later ? 'Saving...' : 'Could not save';
        if (later) later.then((landed) => { this.note = landed ? 'Saved' : 'Not saved yet'; w.sfx(landed ? 'heal' : 'deny'); }); else w.sfx(ok ? 'heal' : 'deny');
      }
      if (e.input.pressed('start') || (e.input.pressed('b') && this.page === 'items')) { w.sfx('back'); e.remove(this); }
    },
    draw(g, e) {
      g.window(8, 52, 240, 180);
      if (this.page !== 'items') {
        const map = this.page === 'map', up = `UP ${pages[pages.indexOf(this.page) + 1] || pages[0]}`;
        if (map) drawChart(g, this.chart, w, e.frame);
        else if (this.page === 'belongings') {
          drawPages(g, this.sheets.map(() => []), this.leaf, 'Belongings', 0, '');
          this.sheets[this.leaf].forEach((d, i) => {
            const n = w.state.items[d.id] > 1 ? ' x' + w.state.items[d.id] : '';
            g.sprite(d.sprite, d.pal, 24, 78 + i * 20);
            g.text(d.label.slice(0, 23 - n.length) + n, 48, 82 + i * 20);
          });
        } else drawPages(g, this.sheets, this.leaf, this.page === 'journal' ? 'Journal' : 'Evidence');
        g.text(this.note || (this.many ? `< > ${map ? 'floors' : 'more'}   ${up}` : up), 24, 206, this.note ? 0x2a : 0x10);
        g.text('A save     START return', 24, 218, 0x10);
        return;
      }
      g.text(w.map.label, 24, 62, 0x28);
      const own = belongings(w);
      const tools = own.filter((d) => d.equip), rest = own.filter((d) => !d.equip);
      const spot = (i, y) => [24 + (i % ROW) * 23, y + Math.floor(i / ROW) * 21];
      g.text('B button', 24, 78, 0x21);
      if (game.clock) { const t = clockText(w.state); g.text(t, 232 - t.length * 8, 78, 0x10); }
      if (!tools.length) g.text('Nothing yet', 24, 94, 0x00);
      // Two rows fit. With more, they scroll to the row of the one in hand.
      const picked = Math.max(0, tools.findIndex((d) => d.id === w.state.equipped)), rows = Math.ceil(tools.length / ROW);
      const first = Math.max(0, Math.min(Math.floor(picked / ROW), rows - 2));
      if (first > 0) g.text('-', 232, 92);
      if (first + 2 < rows) g.text(MORE, 232, 121);
      tools.slice(first * ROW, first * ROW + ROOM).forEach((d, i) => {
        const [x, y] = spot(i, 92);
        if (d.id === w.state.equipped && e.frame % 24 < 18) { g.rect(x - 3, y - 2, 22, 20, 0x16); g.rect(x - 2, y - 1, 20, 18, 0x0f); }
        g.sprite(d.sprite, d.pal, x, y);
      });
      const cur = game.items[w.state.equipped];
      if (cur) g.text(`${cur.label}${w.state.items[cur.id] > 1 ? ' x' + w.state.items[cur.id] : ''}`, 24, 134);
      g.text('Belongings', 24, 150, 0x21);
      if (!rest.length) g.text('Nothing yet', 24, 166, 0x00);
      rest.slice(0, ROOM).forEach((d, i) => g.sprite(d.sprite, d.pal, ...spot(i, 162)));
      const up = rest.length > ROOM ? 'UP more' : 'UP map';
      g.text(this.note || (canJump() ? `${up.padEnd(12)} DOWN jump to` : tools.length > 1 ? `< > choose   ${up}` : up), 24, 206, this.note ? 0x2a : 0x10);
      g.text('A save     START return', 24, 218, 0x10);
    },
  });

  game.gameOverScene = (w) => ({
    enter(e) {
      e.push(new Menu(['Carry on', 'Back to title'], { x: 72, y: 130, cancel: false }, (i) => {
        e.transition(() => { if (i) game.title_(); else { e.scenes = [w]; w.revive(); } });
      }));
    },
    draw(g) {
      g.clear(0x0f);
      big(g, 'You fell', game.fallen ? 44 : 70, 0x16);
      if (game.fallen) wrap(game.fallen, 28).forEach((l, i) => g.center(l, 80 + i * 14, 0x20));
    },
  });

  game.endingScene = (w, texts) => ({
    t: 0, note: '',
    save() {
      const ok = game.save(w), later = ok ? null : game.landed(w);
      this.note = ok ? 'Your journey is saved' : later ? 'Saving...' : w.state.test ? '' : 'Could not save';
      later?.then((landed) => { this.note = landed ? 'Your journey is saved' : 'Not saved yet'; });
    },
    enter(e) { e.audio.play(game.titleMusic); },
    update(e) { if (++this.t > 90 && (e.input.pressed('a') || e.input.pressed('start'))) e.transition(game.title_); },
    draw(g, e) {
      nightSky(g, e.frame);
      if (game.snow) snowfall(g, e.frame, W, H);
      big(g, 'The End', 34, 0x28);
      let y = 78;
      for (const t of texts) { for (const l of wrap(t, 28)) { g.center(l, y, 0x20); y += 14; } y += 8; }
      const s = Math.floor(w.state.frames / 60);
      g.center(`Time ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, 196, 0x31);
      if (this.t > 90 && e.frame % 60 < 40) g.center('Press START', 214, 0x20);
      if (this.note) g.center(this.note, 227, 0x10);
    },
  });

  game.title_ = () => {
    let saved = slot.read();
    const { newer } = slot;
    engine.replaceAll({
      secrets: true,
      enter(e) {
        e.audio.play(game.titleMusic);
        const go = (i) => {
          const load = saved && i === 0;
          e.transition(() => {
            if (!load) return void game.newGame();
            saved = slot.read() || saved; // it may have been brought up to date from another device
            game.play(saved);
          });
        };
        const pick = (i) => {
          // With autosave on, a new game soon writes over the old one, so check first.
          if (!saved || !i || !game.autosave) { go(i); return; }
          e.push(new Menu(['Keep my progress', 'Start over'], { x: 48, y: 144, cancel: false }, go));
        };
        this.menu = () => {
          const items = saved ? ['Continue', 'New game'] : ['Start'], first = items.length;
          if (canJump()) items.push('Jump to...');
          // The list goes back to this menu if nothing is chosen.
          const choose = (i) => { if (i < first) pick(i); else { this.menu(); jumpMenu(); } };
          this.open = e.push(new Menu(items, { x: canJump() || saved ? 76 : 88, y: canJump() ? 136 : 144, cancel: false }, choose));
        };
        this.menu();
      },
      onDev(e) { if (e.scenes.includes(this.open)) { e.remove(this.open); this.menu(); } },
      draw(g, e) {
        nightSky(g, e.frame);
        if (game.snow) snowfall(g, e.frame, W, H);
        // Up to three lines of big letters. A word too long for one line makes the whole title small.
        const lines = wrap(game.title, 15), fits = lines.length <= 3 && lines.every((l) => l.length <= 15), y = 64 - (lines.length - 1) * 12;
        if (fits) lines.forEach((l, i) => { big(g, l, y + i * 22 + 2, 0x0c); big(g, l, y + i * 22, 0x20); }); else g.center(game.title, 68, 0x20);
        if (game.subtitle) g.center(game.subtitle, fits ? y + lines.length * 22 + 6 : 92, 0x28);
        if (newer) g.center('Your save needs a newer engine', 122, 0x28);
        g.sprite(game.hero.side[(e.frame >> 4) % 2], game.hero.pal, (e.frame / 2) % 300 - 24, 210);
        // Anyone who can follow the hero follows here too.
        Object.values(game.items).filter((d) => d.follows).forEach((d, i) => g.sprite(d.follows[(e.frame + i * 5 >> 3) % 2], d.pal, (e.frame / 2) % 300 - 24 - (i + 1) * 18, 210));
      },
    });
  };
  return game;
}
