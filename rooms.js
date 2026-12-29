// The room editor: paint the ground and place things with the mouse. Every change is made in the script itself, so nothing is
// kept anywhere else, and a change that would stop the game from loading is turned down with the reason.
import { compile } from './quest/compile.js';
import * as edit from './quest/edit.js';
import { Gfx, TILE } from './engine/gfx.js';
import { World } from './engine/world.js';
import { newState } from './engine/state.js';
import { DIRS } from './engine/input.js';

const { COLS, ROWS } = edit;
// The sheet shows one tile of the neighbours on every side, so edges can be lined up.
const WIDE = COLS + 2, TALL = ROWS + 2, LIMIT = 200;
const $ = (id) => document.getElementById(id);

// What the Things row offers: how to write one at X Y, and a picture it can't do without.
const CONTENTS = (k) => k.item('coins'), PRIZE = (k) => k.item('heart');
const THINGS = {
  chest: { line: (at, k) => `chest ${at} ${CONTENTS(k)} id=${k.id('chest')}` },
  treasure: { line: (at, k) => `treasure ${at} ${PRIZE(k)} id=${k.id('treasure')}` },
  sale: { line: (at, k) => `sale ${at} ${CONTENTS(k)} 10` },
  npc: { name: 'character', line: (at, k) => `npc ${at} "Someone" ${k.folk()} "Hello!"` },
  sign: { line: (at) => `sign ${at} "Words go here."` },
  warp: { name: 'way out', line: (at, k) => `warp ${at} -> ${k.start()}` },
  stairs: { needs: 'stairs', line: (at, k) => `stairs ${at} -> ${k.start()}` },
  lock: { name: 'locked door', line: (at, k) => `lock ${at} id=${k.id('lock')}` },
  shutter: { line: (at) => `shutter ${at} opens=clear` },
  oneway: { name: 'one-way gate', needs: 'onewayDown', line: (at) => `oneway ${at} down` },
  crack: { name: 'weak wall', line: (at, k) => `crack ${at} id=${k.id('crack')}` },
  falsewall: { name: 'false wall', line: (at, k, x, y) => `falsewall ${at} tile=${k.wall(x, y)}` },
  block: { line: (at) => `block ${at}` },
  switch: { line: (at) => `switch ${at}` },
  bush: { needs: 'bush', line: (at, k) => `bush ${at} id=${k.id('bush')}` },
  statue: { needs: 'statue', line: (at) => `statue ${at}` },
};
const nameOf = (kind) => THINGS[kind]?.name || (kind === 'on' ? 'step event' : kind);

export function addRooms(page) {
  let game, out, gfx, stage;                   // the scripts as they stand, compiled, and a stand-in world to draw with
  let id = null, art = [], picked = null;      // the room shown, its picture, and the script line of the thing picked
  let tool = 'pick', brush = null, cell = null, drawer = 'tiles';
  let past = [], future = [], drag = null;
  const plan = $('plan'), room = () => out.rooms.get(id) || out.layouts.get(id);
  plan.width = WIDE * TILE; plan.height = TALL * TILE;

  // ---- reading the scripts ----
  function load() {
    const texts = page.texts(), made = compile(texts);
    game = made.game; out = edit.outline(texts); gfx = new Gfx(document.createElement('canvas'), game);
    stage = null;
    if (!room()) id = null;
    id ??= page.hero() ?? Object.keys(game.rooms)[0];
    if (!room()) id = Object.keys(game.rooms)[0];
    art = room().layout ? room().node.rows : game.rooms[id].art;
    if (picked && !room().things.some((t) => t.line === picked)) picked = null;
    return made.warnings;
  }
  const mapOf = (name = id) => game.maps[game.spots[name]?.map] || null;

  // Tries changed scripts. If they don't hold up, says why and leaves everything as it was.
  function change(next, done = '') {
    try { compile(next); } catch (e) { page.say(`Not changed: ${e.message}`, true); draw(); return false; }
    past.push(page.change(next)); if (past.length > LIMIT) past.shift();
    future = [];
    refresh(done);
    return true;
  }
  const attempt = (make, done) => { try { return change(make(), done); } catch (e) { page.say(`Not changed: ${e.message}`, true); return false; } };
  function refresh(done = '') {
    const warnings = load(), { file } = room(), [first, last] = edit.linesOf(page.texts(), id);
    // Only what the checks say about this room.
    const about = warnings.filter((w) => { const m = /^(.*?), line (\d+): /.exec(w); return m && ((m[1] === file && +m[2] >= first && +m[2] <= last) || w.includes(`"${id}"`)); }).map((w) => w.replace(/^.*?, line \d+: /, ''));
    page.say([done, ...about.map((w) => `Check: ${w}`)].filter(Boolean).join('\n') || 'Press Run to see your changes in the game, or Try this room to jump there.');
    showAll();
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(page.back(from.pop()));
    picked = null;
    refresh();
  }

  // ---- drawing ----
  const surface = (canvas) => { const c = canvas.getContext('2d'); c.imageSmoothingEnabled = false; return gfx.on(c); };
  // The tiles of the room in view. A layout can be for any map, so there it's all of them.
  const tiles = () => (id && game.rooms[id]?.tiles) || Object.assign({}, ...Object.values(game.tilesets), game.tiles);
  function tile(g, ch, x, y, map) {
    const t = tiles()[ch];
    if (t?.sprites) g.sprite(t.sprites[0], map?.recolor[t.pal] || t.pal, x, y); else g.rect(x, y, TILE, TILE, 0x0f);
  }
  // A world that never runs, so that everything can draw itself just as it does in the game.
  function standIn(map, picture) {
    if (!stage) {
      const quiet = { play() {}, effect() {}, stop() {} };
      stage = new World({ gfx, audio: quiet, input: {}, frame: 0, scenes: [], push() {}, dev: false }, game, newState(game.start()));
    }
    return Object.assign(stage, { map: map || { recolor: {} }, room: { tiles: tiles() }, art: picture, actors: [], born: [], roomKey: 'plan' });
  }
  function drawActor(g, spec, map, picture) {
    const w = standIn(map, picture);
    try {
      const a = w.spawn({ ...spec, id: 'plan/thing', when: undefined });
      Object.assign(a, { x: spec.x * TILE, y: spec.y * TILE, hidden: false, z: 0 });
      if (a.type === 'shutter') a.solid = true;
      a.draw(g, w);
    } catch { g.rect(spec.x * TILE + 4, spec.y * TILE + 4, 8, 8, 0x16); }
  }
  const box = (c, x, y, w, h, color, dash = []) => { c.save(); c.strokeStyle = color; c.setLineDash(dash); c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1); c.restore(); };
  const sizeOf = (t) => {
    if (t.kind !== 'on') return [/\bwide\b/.test(t.node.tokens.map((k) => k.word).join(' ')) ? 2 : 1, 1];
    const n = t.node.tokens.slice(4).map((k) => k.word); return [+n[0] || 1, +n[1] || 1].map((v) => v || 1);
  };

  function draw() {
    if (!game) return;
    const g = surface(plan), c = g.ctx, map = mapOf();
    g.rect(0, 0, plan.width, plan.height, 0x0f);
    // The edges of the rooms next door, dimmed.
    if (map) {
      const { rx, ry } = game.spots[id], at = (dx, dy) => { const n = map.rooms[ry + dy]?.[rx + dx]; return n && game.rooms[n].art; };
      for (const [dx, dy] of Object.values(DIRS)) {
        const a = at(dx, dy);
        if (!a) continue;
        for (let i = 0; i < (dx ? ROWS : COLS); i++) {
          const [x, y] = dx ? [dx < 0 ? 0 : WIDE - 1, i + 1] : [i + 1, dy < 0 ? 0 : TALL - 1];
          tile(g, dx ? a[i][dx < 0 ? COLS - 1 : 0] : a[dy < 0 ? ROWS - 1 : 0][i], x * TILE, y * TILE, map);
        }
      }
      c.fillStyle = 'rgb(20 18 20 / .6)'; c.fillRect(0, 0, plan.width, plan.height);
    }
    c.save(); c.translate(TILE, TILE);
    art.forEach((r, y) => [...r].forEach((ch, x) => tile(g, ch, x * TILE, y * TILE, map)));
    for (const t of room().things) {
      const moved = drag?.line === t.line && drag.to, spec = game.rooms[id]?.actors[t.actor], [x, y] = moved ? [moved.x, moved.y] : [t.x, t.y], [w, h] = sizeOf(t);
      // Something that isn't always there is drawn faintly.
      c.globalAlpha = spec?.when || spec?.appears ? 0.6 : 1;
      if (t.actor !== null && spec) drawActor(g, { ...spec, x, y }, map, art);
      c.globalAlpha = 1;
      if (t.kind === 'warp') { box(c, x * TILE, y * TILE, w * TILE, TILE, '#3cbcfc'); g.text('>', x * TILE + w * 8 - 3, y * TILE + 5, 0x21); }
      if (t.kind === 'on') box(c, x * TILE, y * TILE, w * TILE, h * TILE, '#f878f8', [2, 2]);
      if (t.line === picked) { box(c, x * TILE - 1, y * TILE - 1, w * TILE + 2, h * TILE + 2, '#f8b800'); box(c, x * TILE - 2, y * TILE - 2, w * TILE + 4, h * TILE + 4, '#000'); }
    }
    if (cell) box(c, cell.x * TILE, cell.y * TILE, TILE, TILE, '#fcfcfc');
    c.restore();
  }

  function drawMap() {
    const map = mapOf(), grid = $('map');
    if (!map) { grid.replaceChildren('This one isn\'t on a map.'); return; }
    const wide = Math.max(...map.rooms.map((r) => r.length)), cells = [];
    for (let y = 0; y <= map.rooms.length; y++) for (let x = 0; x <= wide; x++) {
      const name = map.rooms[y]?.[x], b = document.createElement('button');
      b.style.gridArea = `${y + 1} / ${x + 1}`;
      if (name) {
        const c = document.createElement('canvas'), g = (c.width = COLS * TILE, c.height = ROWS * TILE, surface(c));
        game.rooms[name].art.forEach((r, ty) => [...r].forEach((ch, tx) => tile(g, ch, tx * TILE, ty * TILE, map)));
        b.append(c); b.title = name; b.setAttribute('aria-label', `Room ${name}`); b.setAttribute('aria-pressed', name === id);
        b.onclick = () => go(name);
      } else {
        // A new room has to touch one that is there.
        if (!Object.values(DIRS).some(([dx, dy]) => map.rooms[y + dy]?.[x + dx])) continue;
        b.textContent = '+'; b.title = 'Add a room here'; b.setAttribute('aria-label', `Add a room at column ${x + 1}, row ${y + 1}`);
        b.onclick = () => {
          const name2 = edit.freshId(page.texts(), 'room');
          if (attempt(() => edit.addRoom(page.texts(), map.id, x, y, name2, edit.plainRoom(game, map, x, y)), `Added ${name2}. Its name is in the script, if you'd like a better one.`)) go(name2, true);
        };
      }
      cells.push(b);
    }
    grid.replaceChildren(...cells);
  }

  function go(name, quiet) {
    id = name; picked = null; cell = null;
    art = room().layout ? room().node.rows : game.rooms[id].art;
    showAll();
    const copies = [...out.rooms.values()].filter((r) => r.like === id).map((r) => r.id);
    if (copies.length) page.say(`Painting here also changes ${copies.join(', ')}, which ${copies.length > 1 ? 'copy' : 'copies'} this picture.`); else if (!quiet) page.say('');
  }

  // ---- the rows of brushes ----
  function swatch(label, value, paint, w = 1, h = 1) {
    const b = document.createElement('button'), c = document.createElement('canvas');
    c.width = w * TILE; c.height = h * TILE;
    paint(surface(c));
    b.append(c); b.title = label; b.setAttribute('aria-label', label); b.dataset.brush = JSON.stringify(value);
    b.onclick = () => { brush = value; tool = value.tile ? (tool === 'fill' ? 'fill' : 'paint') : 'place'; picked = null; showTools(); showThing(); draw(); };
    return b;
  }
  const kit = () => ({
    // One that works this way if the game has it, or else whatever comes first.
    item: (use) => (Object.values(game.items).find((i) => i.kind === use) || Object.values(game.items)[0])?.id,
    id: (base) => edit.freshId(page.texts(), base),
    // Looks like someone already in the game, or else like the hero.
    folk() {
      const someone = [...out.rooms.values()].flatMap((r) => r.things).find((t) => t.kind === 'npc'), opt = (k) => someone?.node.tokens.find((t) => t.key === k)?.value;
      if (!someone) return `sprites=${game.hero.down.replace(/Down$/, 'Side1')} palette=${game.hero.pal}`;
      return `${opt('sprites') ? `sprites=${opt('sprites')} ` : ''}palette=${opt('palette')}`;
    },
    start: () => { const s = game.start(), r = game.maps[s.map].rooms[s.ry][s.rx]; return `${r} ${s.x} ${s.y} ${s.dir}`; },
    wall: (x, y) => { const ch = art[y][x]; const all = tiles(); return all[ch].sprites && all[ch].solid ? ch : Object.keys(all).find((k) => all[k].solid && all[k].sprites); },
  });
  function showBrushes() {
    const map = mapOf();
    $('tiles').replaceChildren(...Object.entries(tiles()).map(([ch, t]) => swatch(`${ch}  ${(t.sprites?.[0] || 'black').replace(/^t(?=[A-Z])/, '').replace(/1$/, '').toLowerCase()}${t.solid ? ', solid' : ''}`, { tile: ch }, (g) => tile(g, ch, 0, 0, map))));
    const pictures = { npc: () => ({ sprites: [game.hero.down], pal: game.hero.pal }), chest: () => ({}), sign: () => ({}), falsewall: () => ({ tile: kit().wall(0, 0) }), sale: () => ({ item: CONTENTS(kit()), price: '' }), treasure: () => ({ item: PRIZE(kit()) }) };
    $('things').replaceChildren(...Object.entries(THINGS).filter(([, t]) => !t.needs || game.sprites[t.needs]).map(([kind]) => swatch(nameOf(kind), { thing: kind }, (g) => {
      if (kind === 'warp') { box(g.ctx, 0, 0, 16, 16, '#3cbcfc'); g.text('>', 5, 5, 0x21); } else drawActor(g, { type: kind, x: 0, y: 0, ...pictures[kind]?.() }, map, art);
    })));
    $('enemies').replaceChildren(...Object.entries(game.enemies).map(([name, d]) => {
      const pic = game.sprites[d.sprites[0]];
      return swatch(name, { enemy: name }, (g) => drawActor(g, { type: `enemy:${name}`, x: 0, y: 0 }, map, art), Math.ceil(pic[0].length / 16), Math.ceil(pic.length / 16));
    }));
    page.restore();
  }
  function showTools() {
    for (const b of $('tools').children) b.setAttribute('aria-pressed', b.dataset.tool === tool);
    for (const b of $('drawers').children) { const name = b.dataset.drawer; b.setAttribute('aria-pressed', name === drawer); $(name).hidden = name !== drawer; }
    if (drawer === 'map') $('map').querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const on = tool === 'pick' ? '' : JSON.stringify(brush);
    for (const b of document.querySelectorAll('.swatches button')) b.setAttribute('aria-pressed', b.dataset.brush === on);
  }
  function showRooms() {
    const groups = Object.values(game.maps).map((m) => [m.label, m.rooms.flat().filter(Boolean)]);
    groups.push(['Not on any map', Object.keys(game.rooms).filter((r) => !game.spots[r])], ['Layouts', [...out.layouts.keys()]]);
    $('room').replaceChildren(...groups.filter(([, list]) => list.length).map(([label, list]) => {
      const g = document.createElement('optgroup'); g.label = label;
      g.append(...list.map((r) => new Option(r, r, false, r === id)));
      return g;
    }));
    $('room').value = id;
  }

  // ---- the thing that is picked ----
  const WHICH = {
    enemy: ['Enemy', (t) => t.node.tokens[1]?.word, () => Object.keys(game.enemies)],
    chest: ['Holds', (t) => itemToken(t)?.word, () => Object.keys(game.items)],
    warp: ['Leads to', (t) => placeOf(t)?.[0].word, () => Object.keys(game.spots)],
  };
  WHICH.treasure = WHICH.sale = WHICH.chest; WHICH.stairs = WHICH.warp;
  const itemToken = (t) => t.node.tokens.slice(1).find((k) => k.word && Object.hasOwn(game.items, k.word));
  const placeOf = (t) => { const i = t.node.tokens.findIndex((k) => k.word === '->'); return i < 0 ? null : t.node.tokens.slice(i + 1, i + 5); };
  const thing = () => picked && room().things.find((t) => t.line === picked);
  function showThing() {
    const t = thing(), form = $('thing');
    form.hidden = !t;
    if (!t) return;
    const which = WHICH[t.kind];
    $('which').hidden = $('which-label').hidden = !which;
    $('thing-go').hidden = !placeOf(t);
    if (which) { $('which-label').textContent = which[0]; $('which').replaceChildren(...which[2]().map((v) => new Option(v))); $('which').value = which[1](t); }
    $('line').value = t.text;
    $('drawer').scrollTop = 0;
  }
  $('which').onchange = () => {
    const t = thing(), v = $('which').value, place = placeOf(t);
    let line;
    if (place) {
      const spot = edit.openSpot(game.rooms[v].tiles, game.rooms[v].art, [...game.rooms[v].warps, ...out.rooms.get(v).things]);
      if (!spot) { page.say(`Not changed: ${v} has nowhere to stand.`, true); showThing(); return; }
      const [a, , y, dir] = place, end = dir && dir.word in DIRS ? dir.end : y.end;
      line = t.text.slice(0, a.from) + `${v} ${spot.x} ${spot.y} ${dir?.word in DIRS ? dir.word : 'down'}` + t.text.slice(end);
    } else { const at = t.kind === 'enemy' ? t.node.tokens[1] : itemToken(t); line = t.text.slice(0, at.from) + v + t.text.slice(at.end); }
    if (!attempt(() => edit.rewrite(page.texts(), id, picked, line))) showThing();
  };
  $('thing').onsubmit = (e) => { e.preventDefault(); attempt(() => edit.rewrite(page.texts(), id, picked, $('line').value)); };
  $('thing-go').onclick = () => go(placeOf(thing())[0].word);
  $('thing-script').onclick = () => page.script(room().file, picked);
  const drop = () => { if (thing()) { const line = picked; picked = null; if (!attempt(() => edit.remove(page.texts(), id, line), 'Removed.')) picked = line; showThing(); draw(); } };
  $('thing-remove').onclick = drop;

  // ---- the brush at work ----
  const thingsAt = ({ x, y }) => room().things.filter((t) => { const [w, h] = sizeOf(t); return x >= t.x && x < t.x + w && y >= t.y && y < t.y + h; });
  function pickAt(at) {
    const here = thingsAt(at), i = here.findIndex((t) => t.line === picked);
    // Clicking again goes through whatever is stacked on one tile.
    picked = here.length ? here.at(i > 0 ? i - 1 : -1).line : null;
    showThing(); draw();
    return picked;
  }
  function paintCell(x, y) {
    if (art[y][x] === brush.tile) return;
    art = art.map((r, b) => (b === y ? r.slice(0, x) + brush.tile + r.slice(x + 1) : r));
  }
  function keepArt() {
    const now = art;
    art = room().layout ? room().node.rows : game.rooms[id].art;
    if (now.every((r, y) => r === art[y])) return;
    attempt(() => edit.paint(page.texts(), id, now));
  }
  function place(at) {
    const spot = `${at.x} ${at.y}`, line = brush.enemy ? `enemy ${brush.enemy} ${spot}` : THINGS[brush.thing].line(spot, kit(), at.x, at.y);
    if (room().layout) { page.say('Not changed: a layout is only a picture. Put things in the rooms that copy it.', true); return; }
    let made;
    if (attempt(() => { const [next, n] = edit.add(page.texts(), id, line); made = n; return next; })) { picked = made; showThing(); draw(); }
  }
  function fillAt(at) { for (const [x, y] of edit.flood(art, at.x, at.y)) paintCell(x, y); keepArt(); }

  const cellAt = (e) => {
    const r = plan.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * WIDE) - 1, y = Math.floor((e.clientY - r.top) / r.height * TALL) - 1;
    return x < 0 || y < 0 || x >= COLS || y >= ROWS ? null : { x, y };
  };
  function describe() {
    if (!cell || !game) { $('spot').textContent = '\u00a0'; return; }
    const t = tiles()[art[cell.y][cell.x]], here = thingsAt(cell).map((k) => k.text);
    $('spot').textContent = [`X ${cell.x}, Y ${cell.y}`, `ground ${art[cell.y][cell.x]}${t?.solid ? ' (solid)' : ''}`, ...here].join('   ');
  }
  plan.onpointerdown = (e) => {
    const at = cellAt(e);
    if (!at || !game) return;
    cell = at;
    if (e.button === 2) { brush = { tile: art[at.y][at.x] }; tool = 'paint'; picked = null; showTools(); showThing(); draw(); return; }
    if (e.button) return;
    plan.setPointerCapture(e.pointerId);
    if (tool === 'fill') { fillAt(at); return; }
    if (tool === 'paint') { drag = { from: at }; paintCell(at.x, at.y); draw(); return; }
    // With a thing in hand, pressing on something that's there picks it up rather than stacking another on top.
    const mine = picked && thingsAt(at).some((t) => t.line === picked);
    if (tool === 'place' && !thingsAt(at).length) { place(at); return; }
    if (mine || pickAt(at)) drag = { line: picked, start: at, again: mine };
  };
  plan.onpointermove = (e) => {
    const at = cellAt(e);
    if (at?.x === cell?.x && at?.y === cell?.y) return;
    cell = at; describe();
    if (at && drag?.from) {
      // A quick stroke skips tiles, so fill in the ones between.
      const { from } = drag, n = Math.max(Math.abs(at.x - from.x), Math.abs(at.y - from.y));
      for (let i = 1; i <= n; i++) paintCell(Math.round(from.x + (at.x - from.x) * i / n), Math.round(from.y + (at.y - from.y) * i / n));
      drag.from = at;
    } else if (at && drag?.line) {
      const t = thing();
      drag.to = { x: Math.max(0, Math.min(COLS - 1, t.x + at.x - drag.start.x)), y: Math.max(0, Math.min(ROWS - 1, t.y + at.y - drag.start.y)) };
    }
    draw();
  };
  const letGo = (keep) => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.from) { if (keep) keepArt(); else art = room().layout ? room().node.rows : game.rooms[id].art; } else if (keep && d.to && thing() && (d.to.x !== thing().x || d.to.y !== thing().y)) attempt(() => edit.move(page.texts(), id, d.line, d.to.x, d.to.y));
    else if (keep && d.again && !d.to) pickAt(d.start);
    draw(); describe();
  };
  plan.onpointerup = () => letGo(true);
  plan.onpointercancel = () => letGo(false);
  plan.onpointerleave = () => { if (!drag) { cell = null; describe(); draw(); } };
  plan.oncontextmenu = (e) => e.preventDefault();

  $('rooms').addEventListener('keydown', (e) => {
    e.stopPropagation(); // these keys aren't for the game
    if (e.target.matches('input, select') || !game) return;
    if ((e.ctrlKey || e.metaKey) && 'zy'.includes(e.key.toLowerCase())) { e.preventDefault(); if (e.shiftKey || e.key.toLowerCase() === 'y') step(future, past); else step(past, future); return; }
    if (e.key === 'Escape') { tool = 'pick'; picked = null; showTools(); showThing(); draw(); return; }
    if (e.target !== plan) return;
    const dir = e.key.startsWith('Arrow') && DIRS[e.key.slice(5).toLowerCase()];
    if (dir) {
      e.preventDefault();
      const t = thing(), from = e.shiftKey && t ? t : cell || { x: 7, y: 6 }, to = { x: from.x + dir[0], y: from.y + dir[1] };
      if (to.x < 0 || to.y < 0 || to.x >= COLS || to.y >= ROWS) return;
      cell = to;
      if (e.shiftKey && t) attempt(() => edit.move(page.texts(), id, picked, to.x, to.y)); else draw();
      describe();
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!cell) return;
      if (tool === 'fill') fillAt(cell);
      else if (tool === 'paint') { paintCell(cell.x, cell.y); keepArt(); } else if (tool === 'place' && !thingsAt(cell).length) place(cell);
      else pickAt(cell);
    } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(); }
  });

  // ---- the buttons ----
  for (const b of $('tools').children) b.onclick = () => {
    tool = b.dataset.tool;
    if (tool !== 'pick' && !brush?.tile) brush = { tile: art[1][1] };
    if (tool !== 'pick') { picked = null; drawer = 'tiles'; }
    showTools(); showThing(); draw();
  };
  for (const b of $('drawers').children) b.onclick = () => { drawer = b.dataset.drawer; showTools(); };
  $('room').onchange = () => go($('room').value);
  $('room-undo').onclick = () => step(past, future);
  $('room-redo').onclick = () => step(future, past);
  $('room-try').onclick = async () => {
    if (!game.spots[id]) { page.say('This one isn\'t on a map, so there is no way to stand in it.', true); return; }
    const spot = edit.openSpot(tiles(), art, [...room().things]);
    if (!spot) { page.say('There is nowhere to stand in this room yet.', true); return; }
    try {
      await page.visit(id, spot);
      page.say('Trying it out. This is a test run, so nothing is saved. To go back to your own game, press Restart and choose Continue.');
    } catch (e) { page.say(e.message, true); }
  };

  // Whole or half sizes, so the pixels stay even.
  function fit() {
    const wide = $('sheet').clientWidth - 8, dpr = devicePixelRatio || 1;
    if (wide <= 0) return;
    const step = Math.max(2, dpr), whole = (v) => Math.floor(v * step) / step;
    const s = Math.max(1, whole(Math.min(wide / plan.width, innerHeight * 0.5 / plan.height)));
    plan.style.width = `${plan.width * s}px`; plan.style.height = `${plan.height * s}px`;
  }
  new ResizeObserver(fit).observe($('sheet'));

  function showAll() {
    showRooms(); showBrushes(); showTools(); showThing(); drawMap(); draw(); describe();
    $('room-undo').disabled = !past.length; $('room-redo').disabled = !future.length;
    page.restore();
  }
  const broken = (e) => {
    game = null;
    for (const c of $('rooms').querySelectorAll('button, select')) c.disabled = true;
    page.say(`The rooms can't be shown until the script is mended.\n${e.message}`, true);
  };

  return {
    // Draws whatever the scripts say now, starting with the room the hero is in.
    show() {
      const was = game;
      try { load(); } catch (e) { broken(e); return; }
      for (const c of $('rooms').querySelectorAll('button, select')) c.disabled = false;
      if (!was) go(id); else showAll();
      fit();
    },
    // Forgets the steps to undo, because the scripts changed some other way. Without `same`, it's another game altogether.
    reset(same) { past = []; future = []; picked = null; if (!same) { id = null; game = null; brush = null; tool = 'pick'; } },
  };
}
