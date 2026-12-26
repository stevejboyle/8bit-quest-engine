// Turns .quest files into the game data the engine runs, and checks everything on the way.
// Errors stop the game from loading. Warnings are likely mistakes that still run.
import { parseTree, parseExpr, QuestError } from './parse.js';
import { compileBlock } from './commands.js';
import { color } from '../engine/gfx.js';
import { hasGlyph } from '../engine/font.js';
import { parseChannel, noteFreq } from '../engine/audio.js';
import { behaviors, enemyFromScript } from '../engine/behaviors.js';
import { DIRS } from '../engine/input.js';

const COLS = 16, ROWS = 12;
const KINDS = ['palette', 'sprite', 'tile', 'item', 'enemy', 'song', 'sound', 'map', 'room', 'scene'];
const CHANNELS = ['lead', 'harmony', 'bass', 'drums'];
const ITEM_USES = ['coins', 'key', 'heart', 'heal', 'bomb', 'keepsake'];
// Art and sounds that the engine itself asks for by name.
const NEEDS = {
  sprite: 'chest chestOpen sign lock bars cliffCrack block plate bomb puff1 puff2 pellet sword miniCoin miniKey heartFull heartHalf heartEmpty'.split(' '),
  palette: 'chest wood stone cliff bomb flash fire puff beam1 beam2 gold heart'.split(' '),
  sound: 'blip move ok back deny sword hit hurt defeat clink coin heal open fanfare secret unlock shut push blast shoot leap thud stairs fall'.split(' '),
};

function distance(a, b) {
  const d = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] !== b[j - 1])); prev = t; }
  }
  return d[b.length];
}
export function guess(word, options) {
  if (!word) return '';
  const best = [...options].map((o) => [distance(word.toLowerCase(), o.toLowerCase()), o]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= Math.max(1, Math.floor(word.length / 3)) ? ` Did you mean "${best[1]}"?` : '';
}

// Reads the first file and everything it includes. `read(name)` returns a promise of text.
export async function gather(entry, read) {
  const files = {};
  async function visit(name, at) {
    if (name in files) return;
    let text;
    try { text = await read(name); } catch { throw new QuestError(`Can't find the file "${name}".`, at); }
    files[name] = text;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^include\s+"([^"]+)"/.exec(lines[i]);
      if (m) await visit(m[1], { file: name, line: i + 1 });
    }
  }
  await visit(entry);
  return files;
}

export function compile(files) {
  const fail = (n, m) => { throw new QuestError(m, n.at); };
  const warnings = [];
  const warn = (n, m) => warnings.push(n?.at ? `${n.at.file}, line ${n.at.line}: ${m}` : m);
  const nodes = Object.fromEntries(KINDS.map((k) => [k, new Map()]));
  let gameNode = null;

  // Pass 1: collect every definition, so order and file never matter.
  for (const [file, text] of Object.entries(files)) for (const n of parseTree(text, file)) {
    const kind = n.tokens[0]?.word;
    if (kind === 'include') continue;
    if (kind === 'game') { if (gameNode) fail(n, 'There is already a "game" block.'); gameNode = n; continue; }
    if (!nodes[kind]) fail(n, `Unknown block "${kind ?? n.text}".${guess(kind, [...KINDS, 'game', 'include'])}`);
    const name = kind === 'tile' ? n.text.split(/\s+/)[1] : n.tokens[1]?.word;
    if (!name) fail(n, `This ${kind} needs a name.`);
    if (kind !== 'tile' && !/^[A-Za-z]\w*$/.test(name)) fail(n, `"${name}" can't be a name. Use letters, numbers and _, starting with a letter.`);
    if (nodes[kind].has(name)) fail(n, `There is already a ${kind} called "${name}" (${nodes[kind].get(name).at.file}, line ${nodes[kind].get(name).at.line}).`);
    nodes[kind].set(name, n);
  }
  if (!gameNode) throw new QuestError('There is no "game" block. Add one, such as: game "My Quest"');

  const game = { title: '', sprites: {}, palettes: {}, tiles: {}, items: {}, songs: {}, sfx: {}, maps: {}, rooms: {}, scenes: {}, enemies: {} };
  const reads = new Map(), writes = new Set(), ids = new Set(), wantIds = [], places = [];

  const ctx = {
    guess,
    need(kind, id, n) {
      if (!nodes[kind].has(id)) fail(n, `There is no ${kind} called "${id}".${guess(id, nodes[kind].keys())}`);
      return kind === 'item' ? game.items[id] : undefined;
    },
    needId(id, n) { wantIds.push([id, n]); },
    readsVar(v, n) { if (!reads.has(v)) reads.set(v, n); },
    writesVar(v) { writes.add(v); },
    checkText(text, n) {
      for (const ch of text) if (ch !== '\n' && !hasGlyph(ch) && !'{}'.includes(ch)) fail(n, `The game font has no "${ch}".${'\u2018\u2019\u201c\u201d'.includes(ch) ? ' Use straight quotes.' : '\u2013\u2014'.includes(ch) ? ' Use a plain - instead.' : ''}`);
    },
    // ROOM X Y [DIR]
    place(args, n) {
      const w = args.map((a) => a.word);
      if (w.length < 3 || w.length > 4 || w.includes(undefined)) fail(n, 'Write the place as: ROOM X Y  or  ROOM X Y up');
      const [room, x, y, dir = 'down'] = w;
      ctx.need('room', room, n);
      if (!/^\d+$/.test(x) || !/^\d+$/.test(y) || +x >= COLS || +y >= ROWS) fail(n, `X goes from 0 to ${COLS - 1} and Y from 0 to ${ROWS - 1}.`);
      if (!(dir in DIRS)) fail(n, `"${dir}" should be up, down, left or right.`);
      const p = { room, x: +x, y: +y, dir };
      places.push([p, n]);
      return () => { const spot = game.spots[room]; return { map: spot.map, rx: spot.rx, ry: spot.ry, x: p.x, y: p.y, dir }; };
    },
  };

  // Splits a line's tokens into words, texts, options and a trailing `when` condition.
  function line(n, { opts = [], flags = [], skip = 1 } = {}) {
    let toks = n.tokens.slice(skip), when = null;
    const i = toks.findIndex((t) => t.word === 'when');
    if (i >= 0) {
      const uses = { items: [], vars: [] };
      when = parseExpr(toks.slice(i + 1), n.at, uses);
      uses.items.forEach((id) => ctx.need('item', id, n));
      uses.vars.forEach((v) => ctx.readsVar(v, n));
      toks = toks.slice(0, i);
    }
    const out = { words: [], texts: [], opt: {}, when };
    for (const t of toks) {
      if (t.key) {
        if (!opts.includes(t.key)) fail(n, `"${t.key}" isn't an option here.${guess(t.key, opts) || (opts.length ? ` You can use: ${opts.join(', ')}.` : '')}`);
        out.opt[t.key] = t.value;
      } else if (t.str !== undefined) { ctx.checkText(t.str, n); out.texts.push(t.str); }
      else if (flags.includes(t.word)) out.opt[t.word] = true;
      else out.words.push(t.word);
    }
    return out;
  }
  const num = (v, n, what) => { if (!/^-?\d*\.?\d+$/.test(v ?? '')) fail(n, `${what} should be a number${v === undefined ? '' : `, not "${v}"`}.`); return +v; };
  const xy = (l, n, from = 0) => {
    const x = num(l.words[from], n, 'X'), y = num(l.words[from + 1], n, 'Y');
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS || x % 1 || y % 1) fail(n, `X goes from 0 to ${COLS - 1} and Y from 0 to ${ROWS - 1}.`);
    return { x, y };
  };
  const pal = (id, n) => { ctx.need('palette', id, n); return id; };
  const spr = (id, n) => { ctx.need('sprite', id, n); return id; };

  // ---- art and sound ----
  for (const [name, n] of nodes.palette) {
    const codes = n.tokens.slice(2).map((t) => parseInt(t.word, 16));
    if (codes.length < 3 || codes.length > 4) fail(n, 'A palette has 3 colours for sprites, or 4 for tiles.');
    codes.forEach((c, i) => { try { color(c); } catch { fail(n, `"${n.tokens[i + 2].word}" isn't a colour code. See the colour table in the guide.`); } });
    game.palettes[name] = codes.length === 3 ? [codes[0], ...codes] : codes;
  }
  for (const [name, n] of nodes.sprite) {
    let rows = n.rows;
    if (!rows.length) fail(n, 'This sprite has no picture under it.');
    rows.forEach((r, i) => {
      if (/[^.0-3]/.test(r)) fail(n, `Row ${i + 1} of this sprite uses something other than . 0 1 2 3.`);
      if (r.length !== rows[0].length) fail(n, `Row ${i + 1} of this sprite is ${r.length} wide, but row 1 is ${rows[0].length}.`);
    });
    if (n.tokens[2]?.word === 'mirror') rows = rows.map((r) => r + [...r].reverse().join(''));
    game.sprites[name] = rows;
  }
  for (const [name, n] of nodes.song) {
    const l = line(n, { opts: ['bpm'], flags: ['once'], skip: 2 }), channels = {};
    for (const c of n.children) {
      const ch = c.tokens[0]?.word;
      if (!CHANNELS.includes(ch)) fail(c, `A song line starts with ${CHANNELS.join(', ')}.${guess(ch, CHANNELS)}`);
      channels[ch] = `${channels[ch] || ''} ${c.text.replace(/\/\/.*$/, '').slice(ch.length)}`;
    }
    const lens = {};
    for (const [ch, str] of Object.entries(channels)) {
      const p = parseChannel(str);
      lens[ch] = p.steps;
      p.notes.forEach(({ note }) => {
        if (ch === 'drums') { if (!'ksh'.includes(note) || note.length > 1) fail(n, `"${note}" isn't a drum. Use k, s, h, . or -.`); }
        else try { noteFreq(note); } catch { fail(n, `"${note}" isn't a note. Notes look like c4 or f#3.`); }
      });
    }
    if (!Object.keys(lens).length) fail(n, 'This song has no notes.');
    const longest = Math.max(...Object.values(lens));
    for (const [ch, len] of Object.entries(lens)) if (longest % len) warn(n, `The ${ch} line has ${len} steps, which doesn't fit evenly into ${longest}.`);
    game.songs[name] = { bpm: num(l.opt.bpm ?? '120', n, 'bpm'), once: !!l.opt.once, channels };
  }
  for (const [name, n] of nodes.sound) {
    game.sfx[name] = n.children.map((c) => {
      const l = line(c, { opts: ['at', 'for', 'volume', 'duty'] }), kind = c.tokens[0]?.word;
      if (!['pulse', 'triangle', 'noise'].includes(kind)) fail(c, 'A sound line starts with pulse, triangle or noise.');
      const f = num(l.words[0], c, 'The pitch');
      return [kind === 'noise' ? 'noise' : kind === 'triangle' ? 'tri' : l.opt.duty || '0.25', f, l.words[1] ? num(l.words[1], c, 'The end pitch') : null, num(l.opt.at ?? '0', c, 'at'), num(l.opt.for ?? '0.1', c, 'for'), num(l.opt.volume ?? '0.12', c, 'volume')];
    });
  }
  for (const kind in NEEDS) for (const id of NEEDS[kind]) if (!nodes[kind].has(id)) throw new QuestError(`The engine needs a ${kind} called "${id}". Is art.quest included?`);
  for (const [ch, n] of nodes.tile) {
    if (ch.length !== 1) fail(n, 'A tile is named by a single character.');
    const l = line(n, { opts: ['palette'], flags: ['solid', 'low'], skip: 2 });
    if (l.words.length && !l.opt.palette) fail(n, 'This tile needs palette=NAME.');
    l.words.forEach((s) => {
      spr(s, n);
      if (game.sprites[s].length !== 16 || game.sprites[s][0].length !== 16) fail(n, `Tile art must be 16 by 16, and "${s}" isn't.`);
    });
    game.tiles[ch] = { sprites: l.words.length ? l.words : null, pal: l.opt.palette && pal(l.opt.palette, n), solid: !!l.opt.solid, low: !!l.opt.low };
  }

  // ---- items ----
  for (const [id, n] of nodes.item) {
    const l = line(n, { opts: ['sprite', 'palette', 'use', 'amount', 'sound'], flags: ['equip'], skip: 2 });
    if (!l.texts[0]) fail(n, 'An item needs a name in quotes.');
    if (!l.opt.sprite || !l.opt.palette) fail(n, 'An item needs sprite=NAME and palette=NAME.');
    const kind = l.opt.use || 'keepsake';
    if (!ITEM_USES.includes(kind)) fail(n, `use= can be ${ITEM_USES.join(', ')}.${guess(kind, ITEM_USES)}`);
    if (l.opt.sound) ctx.need('sound', l.opt.sound, n);
    game.items[id] = {
      id, label: l.texts[0], sprite: spr(l.opt.sprite, n), pal: pal(l.opt.palette, n), kind, sound: l.opt.sound,
      amount: num(l.opt.amount ?? '1', n, 'amount'), equip: !!l.opt.equip || kind === 'bomb', found: `You got the ${l.texts[0]}!`, onUse: null,
    };
  }

  // Runs `fn` on each child line of a definition, chosen by its first word.
  function children(n, table) {
    for (const c of n.children) {
      const w = c.tokens[0]?.word, f = Object.hasOwn(table, w ?? '') && table[w];
      if (!f) fail(c, `Unknown line "${w ?? c.text}" in this ${n.tokens[0].word}.${guess(w, Object.keys(table))}`);
      f(c);
    }
  }
  for (const [id, n] of nodes.item) children(n, {
    found: (c) => { if (c.tokens[1]?.str === undefined) fail(c, 'Write it as: found "Text"'); ctx.checkText(c.tokens[1].str, c); game.items[id].found = c.tokens[1].str; },
    on: (c) => { if (c.tokens[1]?.word !== 'use') fail(c, 'An item only has: on use'); game.items[id].onUse = compileBlock(c.children, ctx); game.items[id].equip = true; },
  });

  // ---- enemies ----
  for (const [id, n] of nodes.enemy) {
    const l = line(n, { opts: ['sprites', 'palette', 'palette2', 'health', 'touch', 'behavior', 'speed', 'shoots', 'summons', 'drops'], skip: 2 });
    if (!l.opt.sprites || !l.opt.palette) fail(n, 'An enemy needs sprites=NAME and palette=NAME.');
    const behavior = l.opt.behavior || 'walk';
    if (!behaviors[behavior]) fail(n, `Unknown behavior "${behavior}". You can use: ${Object.keys(behaviors).join(', ')}.`);
    const drops = {};
    for (const d of (l.opt.drops || '').split(',').filter(Boolean)) {
      const [item, pct] = d.split(':');
      ctx.need('item', item, n); drops[item] = num(pct, n, 'A drop chance') / 100;
    }
    const def = { behavior, sprites: l.opt.sprites.split(',').map((s) => spr(s, n)), pal: pal(l.opt.palette, n), hp: num(l.opt.health ?? '2', n, 'health'), touch: num(l.opt.touch ?? '1', n, 'touch'), drops };
    if (l.opt.speed) def.speed = num(l.opt.speed, n, 'speed');
    if (l.opt.shoots) def.shoots = Math.max(61, num(l.opt.shoots, n, 'shoots'));
    if (l.opt.palette2) def.angryPal = pal(l.opt.palette2, n);
    if (l.opt.summons) { ctx.need('enemy', l.opt.summons, n); def.summons = `enemy:${l.opt.summons}`; }
    children(n, { on: (c) => {
      if (c.tokens[1]?.word !== 'defeat') fail(c, 'An enemy only has: on defeat');
      const script = compileBlock(c.children, ctx);
      def.onDefeat = function (w) { w.queue.push(() => script(w, this)); };
    } });
    game.enemies[id] = def;
  }

  for (const [id, n] of nodes.scene) game.scenes[id] = compileBlock(n.children, ctx);

  // ---- rooms ----
  const ACTOR_OPTS = ['id', 'appears', 'sprite', 'palette'];
  function folk(name, n) {
    if (nodes.sprite.has(name)) return [name];
    return ['Down', 'Up', 'Side'].map((s) => { if (!nodes.sprite.has(name + s)) fail(n, `There is no sprite called "${name}" (or ${name}Down, ${name}Up and ${name}Side).${guess(name, nodes.sprite.keys())}`); return name + s; });
  }
  for (const [id, n] of nodes.room) {
    const room = { id, art: null, actors: [], warps: [], events: [] };
    game.rooms[id] = room;
    const add = (c, spec, l) => {
      if (l.opt.id) { spec.id = l.opt.id; ids.add(l.opt.id); }
      if (l.opt.appears) spec.appears = l.opt.appears;
      if (l.opt.sprite) spec.sprite = spr(l.opt.sprite, c);
      if (l.opt.palette) spec.pal = pal(l.opt.palette, c);
      if (l.when) spec.when = l.when;
      spec.node = c;
      room.actors.push(spec);
    };
    const withThen = (c, type) => {
      const l = line(c, { opts: ACTOR_OPTS }), at = xy(l, c), item = l.words[2];
      if (!item) fail(c, `Write it as: ${type} X Y ITEM`);
      ctx.need('item', item, c);
      add(c, { type, ...at, item, count: l.words[3] ? num(l.words[3], c, 'The count') : undefined, then: c.children.length ? compileBlock(c.children, ctx) : undefined }, l);
    };
    const simple = (type, opts = [], flags = []) => (c) => {
      const l = line(c, { opts: [...ACTOR_OPTS, ...opts], flags });
      if (c.children.length) fail(c.children[0], `Nothing can go under a ${type}.`);
      if (l.opt.needs) ctx.need('item', l.opt.needs, c);
      if (type === 'shutter' && !l.opt.opens) fail(c, 'A shutter needs opens=clear, opens=switch or opens=SIGNAL.');
      add(c, { type, ...xy(l, c), ...(l.opt.wide && { wide: true }), ...(l.opt.needs && { needs: l.opt.needs }), ...(l.opt.opens && { opens: l.opt.opens }), ...(l.texts[0] && { text: l.texts[0] }) }, l);
    };
    children(n, {
      art: (c) => {
        room.art = c.rows; room.artNode = c;
        if (c.rows.length !== ROWS) fail(c, `A room has ${ROWS} rows, and this one has ${c.rows.length}.`);
        c.rows.forEach((r, i) => {
          if (r.length !== COLS) fail(c, `Row ${i} of this room is ${r.length} wide. It should be ${COLS}.`);
          for (const ch of r) if (!game.tiles[ch]) fail(c, `Row ${i} uses "${ch}", but there is no tile for it.`);
        });
      },
      warp: (c) => {
        const cut = c.tokens.findIndex((t) => t.word === '->');
        if (cut < 0) fail(c, 'Write it as: warp X Y -> ROOM X Y up');
        const l = line({ ...c, tokens: c.tokens.slice(0, cut) }, { opts: ['sound'], flags: ['wide'] }), at = xy(l, c);
        if (l.opt.sound) ctx.need('sound', l.opt.sound, c);
        const to = ctx.place(c.tokens.slice(cut + 1), c);
        for (let i = 0; i < (l.opt.wide ? 2 : 1); i++) room.warps.push({ x: at.x + i, y: at.y, get to() { return to(); }, sound: l.opt.sound, node: c });
      },
      npc: (c) => {
        const l = line(c, { opts: [...ACTOR_OPTS, 'sprites', 'roam', 'dir'] });
        if (!l.opt.palette) fail(c, 'A character needs palette=NAME.');
        if (l.opt.dir && !(l.opt.dir in DIRS)) fail(c, 'dir= should be up, down, left or right.');
        if (!c.children.length && !l.texts[1]) fail(c, 'Give this character something to say: a second text, or lines underneath.');
        add(c, { type: 'npc', ...xy(l, c), name: l.texts[0], sprites: folk(l.opt.sprites || 'folk', c), roam: num(l.opt.roam ?? '0', c, 'roam'), dir: l.opt.dir || 'down', talk: c.children.length ? compileBlock(c.children, ctx) : l.texts[1] }, l);
      },
      sign: (c) => {
        const l = line(c, { opts: ACTOR_OPTS });
        if (!c.children.length && !l.texts[0]) fail(c, 'This sign has no text.');
        add(c, { type: 'sign', ...xy(l, c), text: l.texts[0], talk: c.children.length ? compileBlock(c.children, ctx) : undefined }, l);
      },
      enemy: (c) => { const l = line(c, { opts: ['id', 'appears'] }); ctx.need('enemy', l.words[0], c); add(c, { type: `enemy:${l.words[0]}`, ...xy(l, c, 1) }, l); },
      chest: (c) => withThen(c, 'chest'),
      treasure: (c) => withThen(c, 'treasure'),
      lock: simple('lock', ['needs'], ['wide']),
      shutter: simple('shutter', ['opens'], ['wide']),
      crack: simple('crack'), block: simple('block'), switch: simple('switch'),
      on: (c) => {
        const l = line(c, { flags: ['once'] }), [ev, ...rest] = l.words;
        if (!ev) fail(c, 'Say when it happens: on enter, on clear, on switch, on step X Y, or on SIGNAL.');
        const e = { on: ev, once: !!l.opt.once, when: l.when, script: compileBlock(c.children, ctx) };
        if (ev === 'step') Object.assign(e, xy({ words: rest }, c), { w: rest[2] ? num(rest[2], c, 'Width') : 1, h: rest[3] ? num(rest[3], c, 'Height') : 1 });
        room.events.push(e);
      },
    });
    if (!room.art) fail(n, 'This room has no art.');
  }

  // ---- maps ----
  game.spots = {};
  for (const [id, n] of nodes.map) {
    const l = line(n, { opts: ['music'], skip: 2 });
    if (l.opt.music) ctx.need('song', l.opt.music, n);
    const map = game.maps[id] = { id, label: l.texts[0] || id, music: l.opt.music || null, rooms: [], recolor: {} };
    children(n, {
      row: (c) => {
        map.rooms.push(c.text.replace(/\/\/.*$/, '').trim().split(/\s+/).slice(1).map((r, rx) => {
          if (r === '-') return null;
          ctx.need('room', r, c);
          if (game.spots[r]) fail(c, `The room "${r}" is already used in a map. Each room has one place.`);
          game.spots[r] = { map: id, rx, ry: map.rooms.length };
          return r;
        }));
      },
      recolor: (c) => c.tokens.slice(1).forEach((t) => { if (!t.key) fail(c, 'Write it as: recolor OLD=NEW'); map.recolor[pal(t.key, c)] = pal(t.value, c); }),
    });
    if (!map.rooms.length) fail(n, 'This map has no rows of rooms.');
  }

  // ---- the game block ----
  const g = line(gameNode);
  game.title = g.texts[0] || fail(gameNode, 'Give the game a title in quotes.');
  game.hero = { pal: 'hero', swordPal: 'steel', weapon: 'sword' };
  children(gameNode, {
    subtitle: (c) => { game.subtitle = line(c).texts[0] || ''; },
    music: (c) => { game.titleMusic = c.tokens[1]?.word; ctx.need('song', game.titleMusic, c); },
    start: (c) => { game.start = ctx.place(c.tokens.slice(1), c); },
    hero: (c) => {
      const l = line(c, { opts: ['sprites', 'palette', 'weapon', 'weaponpalette'] }), s = l.opt.sprites || 'hero';
      for (const part of ['Down', 'Up', 'Side1', 'Side2']) spr(s + part, c);
      if (l.opt.weapon) ctx.need('item', l.opt.weapon, c);
      game.hero = { down: s + 'Down', up: s + 'Up', side: [s + 'Side1', s + 'Side2'], pal: pal(l.opt.palette || 'hero', c), swordPal: pal(l.opt.weaponpalette || 'steel', c), weapon: l.opt.weapon || 'sword' };
    },
    begin: (c) => { game.begin = compileBlock(c.children, ctx); },
  });
  if (!game.start) fail(gameNode, 'Say where the game starts: start ROOM X Y');
  if (!game.hero.down) fail(gameNode, 'Add a hero line, such as: hero sprites=hero palette=hero');
  if (game.title.length > 15) warn(gameNode, 'The title is over 15 letters, so it will be drawn small.');

  // ---- checks that need the whole game ----
  const solid = (room, x, y) => game.tiles[game.rooms[room].art[y][x]].solid;
  for (const [p, n] of places) {
    if (!game.spots[p.room]) fail(n, `The room "${p.room}" isn't placed in any map.`);
    if (solid(p.room, p.x, p.y)) fail(n, `${p.room} ${p.x} ${p.y} is inside a solid tile.`);
  }
  for (const [id, n] of wantIds) if (!ids.has(id)) fail(n, `Nothing has id=${id}.${guess(id, ids)}`);
  for (const [v, n] of reads) if (!writes.has(v)) warn(n, `"${v}" is checked but never set.${guess(v, writes)}`);
  for (const [id, room] of Object.entries(game.rooms)) {
    if (!game.spots[id]) warn(nodes.room.get(id), `The room "${id}" isn't placed in any map.`);
    for (const a of room.actors) {
      if (solid(id, a.x, a.y)) warn(a.node, 'This stands inside a solid tile.');
      delete a.node;
    }
    for (const w of room.warps) if (solid(id, w.x, w.y)) warn(w.node, 'This warp is on a solid tile, so nobody can step on it.');
  }
  for (const map of Object.values(game.maps)) map.rooms.forEach((row, ry) => row.forEach((id, rx) => {
    if (!id) return;
    const right = row[rx + 1], below = map.rooms[ry + 1]?.[rx];
    const bad = (other, list) => list.length && warn(nodes.room.get(id), `The edge between "${id}" and "${other}" doesn't line up at ${list.join(', ')}.`);
    if (right) bad(right, [...Array(ROWS).keys()].filter((y) => solid(id, 15, y) !== solid(right, 0, y)).map((y) => `row ${y}`));
    if (below) bad(below, [...Array(COLS).keys()].filter((x) => solid(id, x, 11) !== solid(below, x, 0)).map((x) => `column ${x}`));
  }));

  game.roomId = (room) => room.id;
  // Enemy types are registered with the engine only once everything has checked out.
  game.install = () => { for (const [id, def] of Object.entries(game.enemies)) enemyFromScript(`enemy:${id}`, def); };
  return { game, warnings };
}
