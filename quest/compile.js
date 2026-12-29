// Turns .quest files into the game data the engine runs, and checks everything on the way.
// Errors stop the game from loading. Warnings are likely mistakes that still run.
import { parseTree, parseExpr, QuestError, CLOCK_WORDS } from './parse.js';
import { VERSION, isVersion, wanted, tooOld } from './version.js';
import { compileBlock, tilePatch, fill } from './commands.js';
import { color } from '../engine/gfx.js';
import { hasGlyph } from '../engine/font.js';
import { parseChannel, noteFreq } from '../engine/audio.js';
import { behaviors, enemyFromScript } from '../engine/behaviors.js';
import { DIRS } from '../engine/input.js';
import { tools } from '../engine/tools.js';
import { WEATHERS } from '../engine/sky.js';
import { nameAll } from '../engine/saves.js';
import { must } from '../engine/events.js';
import { NOTE_WIDTH, TITLE_WIDTH, NAMES, NAME_WIDTH } from '../engine/journal.js';
import { CLUE_LINES } from '../engine/evidence.js';
import { HEADING_WIDTH } from '../engine/terminal.js';
import { wrap, fold } from '../engine/ui.js';

const COLS = 16, ROWS = 12;
const KINDS = ['palette', 'sprite', 'tile', 'tileset', 'item', 'enemy', 'shot', 'song', 'sound', 'map', 'layout', 'room', 'scene', 'quest', 'clue', 'terminal'];
const SCRIPTED = ['npc', 'sign', 'chest', 'treasure', 'on', 'begin', 'phase']; // lines that can have story commands under them
const CHANNELS = ['lead', 'harmony', 'bass', 'drums'];
// How each kind of item works. Those in `tools` go on the B button. The rest work by being owned or picked up.
const ITEM_USES = ['coins', 'key', 'heart', 'heal', 'freeze', 'map', 'compass', 'sword', 'shield', 'armor', 'raft', 'ladder', 'glove', 'masterkey', ...Object.keys(tools), 'keepsake'];
const COUNTED = ['bomb', 'bait'];
const BLOWS = ['sword', 'beam', 'arrow', 'boomerang', 'fire', 'magic', 'bomb', 'flute'];
// Behaviors that nothing can beat, and those that choose for themselves when they can be hurt.
const UNBEATABLE = Object.keys(behaviors).filter((b) => behaviors[b].invincible);
const OWN_TIMES = ['burrow', 'surface', 'teleport', 'lurk', 'spin', 'turret'];
const LIMB_STYLES = ['fixed', 'ring', 'neck'];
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

// Turns every mistake found into one error to throw. `problems` on it is the full list.
function together(problems, files, hint = '') {
  const order = Object.keys(files), rank = (e) => (e.at ? order.indexOf(e.at.file) : -1);
  const groups = new Map();
  for (const e of [...problems].sort((a, b) => rank(a) - rank(b) || (a.at?.line ?? 0) - (b.at?.line ?? 0))) {
    if (!groups.has(e.plain)) groups.set(e.plain, []);
    groups.get(e.plain).push(e);
  }
  // The same mistake in many places is told once, with where else it is.
  const lines = [...groups.values()].map(([first, ...rest]) => {
    if (!rest.length) return first.message;
    const more = rest.length > 5 ? rest.length - 4 : 0;
    const places = rest.slice(0, more ? 4 : 5).map(({ at }) => (at.file === first.at.file ? `line ${at.line}` : `${at.file} line ${at.line}`));
    return `${first.message} (Also ${places.join(', ')}${more ? `, and ${more} more places` : ''}.)`;
  });
  const [{ plain, at }] = groups.values().next().value;
  const error = lines.length === 1 && groups.size === problems.length && !hint ? new QuestError(plain, at) : new QuestError((lines.length > 1 ? `${lines.length} problems:\n` : '') + lines.join('\n') + hint);
  return Object.assign(error, { at, problems: lines });
}

// Reads the first file and everything it includes. `read(name)` returns a promise of text.
export async function gather(entry, read) {
  const files = {}, tried = new Set(), problems = [];
  async function visit(name, at) {
    if (tried.has(name)) return;
    tried.add(name);
    let text;
    try { text = await read(name); } catch { problems.push(new QuestError(`Can't find the file "${name}".`, at)); return; }
    files[name] = text;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^include\s+"([^"]+)"/.exec(lines[i]);
      if (m) await visit(m[1], { file: name, line: i + 1 });
    }
  }
  await visit(entry);
  if (problems.length) throw tooOld(files) ? new QuestError(tooOld(files)) : together(problems, files);
  return files;
}

export function compile(files) {
  // This comes before anything else, or a newer game would look like one full of mistakes.
  if (tooOld(files)) throw new QuestError(tooOld(files));

  const problems = [], seen = new Set();
  let strange = false; // whether the game uses a word that isn't here, and isn't a likely misspelling
  const report = (e) => { if (!seen.has(e.message)) { seen.add(e.message); problems.push(e); } };
  // Runs `fn`, noting a mistake and carrying on, so that everything wrong is found in one go. `after` runs if there was one.
  // Once something is wrong, later checks may trip over what's missing. That isn't news, so it is passed over.
  const attempt = (fn, after) => {
    try { return fn(); } catch (e) {
      if (e instanceof QuestError) { if (!e.echo) report(e); } else if (!problems.length) throw e;
      return after?.();
    }
  };
  const echo = () => { if (!problems.length) throw new Error('Gave up on a script with no mistake to show for it.'); throw Object.assign(new QuestError(''), { echo: true }); }; // gives up because of a mistake already noted
  const giveUp = () => {
    const hint = strange && wanted(files) === null ? `\nIf this game was made for a newer engine, update this one, which is engine ${VERSION}.` : '';
    throw together(problems, files, hint);
  };
  // Runs `fn` on everything in a list, and only then gives up if any of it failed.
  const all = (list, fn) => { let bad = false; list.forEach((x, i) => attempt(() => fn(x, i), () => { bad = true; })); if (bad) echo(); };
  const fail = (n, m) => { throw new QuestError(m, n.at); };
  const unknown = (n, m, word, options, more = '') => { const near = guess(word, options); if (!near) strange = true; fail(n, m + near + more); };
  const warnings = [], source = new Map(); // which line each thing in a room came from, for reach.js
  const warn = (n, m) => warnings.push(n?.at ? `${n.at.file}, line ${n.at.line}: ${m}` : m);
  const nodes = Object.fromEntries(KINDS.map((k) => [k, new Map()]));
  const jumpNodes = [], stray = [], lost = new Set(); // blocks that couldn't be filed, and what they may have been called
  let gameNode = null;
  const tree = Object.entries(files).flatMap(([file, text]) => parseTree(text, file, report));
  (function look(list) { for (const n of list) { if (n.broken) lost.add(n.tokens[1]?.word); look(n.children); } })(tree);

  // Pass 1: collect every definition, so order and file never matter.
  for (const n of tree) attempt(() => {
    const kind = n.tokens[0]?.word;
    if (kind === 'include') return;
    if (kind === 'game') { if (gameNode) fail(n, 'There is already a "game" block.'); gameNode = n; return; }
    if (kind === 'jump') { jumpNodes.push(n); return; }
    if (!Object.hasOwn(nodes, kind ?? '')) { if (n.broken && !kind) echo(); unknown(n, `Unknown block "${kind ?? n.text}".`, kind, [...KINDS, 'game', 'include', 'jump']); }
    const name = kind === 'tile' ? n.text.split(/\s+/)[1] : n.tokens[1]?.word;
    if (!name) { if (n.broken) echo(); fail(n, `This ${kind} needs a name.`); }
    if (kind !== 'tile' && !/^[A-Za-z]\w*$/.test(name)) fail(n, `"${name}" can't be a name. Use letters, numbers and _, starting with a letter.`);
    if (nodes[kind].has(name)) fail(n, `There is already a ${kind} called "${name}" (${nodes[kind].get(name).at.file}, line ${nodes[kind].get(name).at.line}).`);
    nodes[kind].set(name, n);
  }, () => { stray.push(n); lost.add(n.tokens[1]?.word); });
  if (!gameNode) {
    if (!stray.length) report(new QuestError('There is no "game" block. Add one, such as: game "My Quest"'));
    gameNode = { tokens: [], children: [], broken: true };
  }
  // Whether something is missing. If a block that couldn't be read may have been it, this gives up quietly instead.
  const missing = (kind, id) => { if (nodes[kind].has(id)) return false; if (lost.has(id)) echo(); return true; };

  const game = { title: '', sprites: {}, palettes: {}, tiles: {}, names: { ...NAMES }, tilesets: {}, items: {}, shots: {}, songs: {}, sfx: {}, maps: {}, rooms: {}, scenes: {}, enemies: {}, quests: {}, clues: {}, terminals: {} };
  const reads = new Map(), writes = new Set(), ids = new Set(), wantIds = [], places = [], changed = new Set(), begun = new Set(), clued = new Set();
  let here = null; // the room being read
  let clockLost = !gameNode.at; // whether a mistake hides if the game has a clock

  const ctx = {
    guess, attempt, unknown,
    get clock() { if (clockLost) echo(); return game.clock; },
    // Reads a condition. `live` means it can change while the hero stands there, as the hour or weather turns.
    condition(toks, n) {
      const uses = { items: [], vars: [], maps: [], quests: [], clues: [], game, max: (id) => game.items[id].max }, test = parseExpr(toks, n.at, uses);
      uses.items.forEach((id) => ctx.need('item', id, n));
      uses.maps.forEach((id) => ctx.need('map', id, n));
      uses.quests.forEach((id) => ctx.need('quest', id, n));
      uses.clues.forEach((id) => ctx.need('clue', id, n));
      uses.vars.forEach((v) => ctx.readsVar(v, n));
      return { test, live: !!uses.sky && !uses.luck };
    },
    need(kind, id, n) {
      if (missing(kind, id)) fail(n, `There is no ${kind} called "${id}".${guess(id, nodes[kind].keys())}`);
      return kind === 'item' ? game.items[id] : undefined;
    },
    item: (id) => game.items[id],
    // `room` is whose tiles to look among. Without one, as in a scene, it could be played anywhere, so only the tiles that every room has will do.
    needTile(ch, n, room) { if (!Object.hasOwn(tilesOf(room || here), ch)) noTile(ch, n, `There is no tile "${ch}".`, room || here); },
    changes(room) { changed.add(room || here); },
    needId(id, n) { wantIds.push([id, n]); },
    readsVar(v, n) { if (!reads.has(v)) reads.set(v, n); },
    writesVar(v) { writes.add(v); },
    begins(quest) { begun.add(quest); },
    finds(clue) { clued.add(clue); },
    needLine(terminal, id, n) {
      if (nodes.terminal.get(terminal).children.some((c) => c.broken)) echo();
      const named = nodes.terminal.get(terminal).children.flatMap((c) => c.tokens.filter((t) => t.key === 'id').map((t) => t.value));
      if (!named.includes(id)) fail(n, `No line of the terminal "${terminal}" has id=${id}.${guess(id, named)}`);
    },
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
    let toks = n.tokens.slice(skip), when = null, live = false;
    const i = toks.findIndex((t) => t.word === 'when');
    if (i >= 0) {
      ({ test: when, live } = ctx.condition(toks.slice(i + 1), n));
      toks = toks.slice(0, i);
    }
    const out = { words: [], texts: [], opt: {}, when, live };
    for (const t of toks) {
      if (t.key) {
        if (!opts.includes(t.key)) unknown(n, `"${t.key}" isn't an option here.`, t.key, opts, !guess(t.key, opts) && opts.length ? ` You can use: ${opts.join(', ')}.` : '');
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
  const direction = (v, c) => { if (!(v in DIRS)) fail(c, `"${v}" should be up, down, left or right.`); return v; };
  const spr = (id, n) => { ctx.need('sprite', id, n); return id; };

  // ---- the clock ----
  // Read first, because it decides what words such as "night" mean everywhere else.
  const clockLine = gameNode.children.find((c) => c.tokens[0]?.word === 'clock');
  if (clockLine) attempt(() => {
    if (clockLine.broken) echo();
    const { opt, words } = line(clockLine, { opts: ['minutes', 'dawn', 'dusk', 'starts'] });
    if (words.length) fail(clockLine, 'Write it as: clock minutes=12 dawn=6 dusk=19 starts=8');
    const hour = (k, d) => { const v = num(opt[k] ?? d, clockLine, k); if (v < 0 || v > 23 || v % 1) fail(clockLine, `${k} is an hour from 0 to 23.`); return v; };
    game.clock = { minutes: num(opt.minutes ?? '12', clockLine, 'minutes'), dawn: hour('dawn', '6'), dusk: hour('dusk', '19'), starts: hour('starts', '8') };
    if (game.clock.minutes <= 0) fail(clockLine, 'minutes= is how long a whole day takes to play, so it must be more than 0.');
    if (game.clock.dawn >= game.clock.dusk) fail(clockLine, 'dawn has to come before dusk.');
  }, () => { clockLost = true; });

  const define = (kind, fn) => { for (const [id, n] of nodes[kind]) if (!n.broken) attempt(() => fn(id, n)); };

  // ---- art and sound ----
  define('palette', (name, n) => {
    const codes = n.tokens.slice(2).map((t) => parseInt(t.word, 16));
    if (codes.length < 3 || codes.length > 4) fail(n, 'A palette has 3 colours for sprites, or 4 for tiles.');
    codes.forEach((c, i) => { try { color(c); } catch { fail(n, `"${n.tokens[i + 2].word}" isn't a colour code. See the colour table in the guide.`); } });
    game.palettes[name] = codes.length === 3 ? [codes[0], ...codes] : codes;
  });
  define('sprite', (name, n) => {
    let rows = n.rows;
    if (!rows.length) fail(n, 'This sprite has no picture under it.');
    rows.forEach((r, i) => {
      if (/[^.0-3]/.test(r)) fail(n, `Row ${i + 1} of this sprite uses something other than . 0 1 2 3.`);
      if (r.length !== rows[0].length) fail(n, `Row ${i + 1} of this sprite is ${r.length} wide, but row 1 is ${rows[0].length}.`);
    });
    if (n.tokens[2]?.word === 'mirror') rows = rows.map((r) => r + [...r].reverse().join(''));
    game.sprites[name] = rows;
  });
  define('song', (name, n) => {
    const l = line(n, { opts: ['bpm'], flags: ['once'], skip: 2 }), channels = {};
    all(n.children, (c) => {
      const ch = c.tokens[0]?.word;
      if (!CHANNELS.includes(ch)) fail(c, `A song line starts with ${CHANNELS.join(', ')}.${guess(ch, CHANNELS)}`);
      channels[ch] = `${channels[ch] || ''} ${c.text.replace(/\/\/.*$/, '').slice(ch.length)}`;
    });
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
  });
  define('sound', (name, n) => {
    game.sfx[name] = n.children.map((c) => attempt(() => {
      if (c.broken) echo();
      const l = line(c, { opts: ['at', 'for', 'volume', 'duty'] }), kind = c.tokens[0]?.word;
      if (!['pulse', 'triangle', 'noise'].includes(kind)) fail(c, 'A sound line starts with pulse, triangle or noise.');
      const f = num(l.words[0], c, 'The pitch');
      return [kind === 'noise' ? 'noise' : kind === 'triangle' ? 'tri' : l.opt.duty || '0.25', f, l.words[1] ? num(l.words[1], c, 'The end pitch') : null, num(l.opt.at ?? '0', c, 'at'), num(l.opt.for ?? '0.1', c, 'for'), num(l.opt.volume ?? '0.12', c, 'volume')];
    }));
  });
  // With no art at all, everything else would be missing something too, so this is the one thing worth saying.
  for (const kind in NEEDS) if (NEEDS[kind].every((id) => !nodes[kind].has(id))) { report(new QuestError(`The engine needs a ${kind} called "${NEEDS[kind][0]}". Is ${kind === 'sound' ? 'audio' : 'art'}.quest included?`)); giveUp(); }
  for (const kind in NEEDS) for (const id of NEEDS[kind]) if (!nodes[kind].has(id) && !lost.has(id)) {
    report(new QuestError(`The engine needs a ${kind} called "${id}".${guess(id, nodes[kind].keys()) || ` Is ${kind === 'sound' ? 'audio' : 'art'}.quest included?`}`));
    lost.add(id);
  }
  function readTile(ch, n) {
    if (ch.length !== 1) fail(n, 'A tile is named by a single character.');
    const l = line(n, { opts: ['palette'], flags: ['solid', 'low', 'water', 'gap', 'dock', 'glow'], skip: 2 });
    if (l.words.length && !l.opt.palette) fail(n, 'This tile needs palette=NAME.');
    l.words.forEach((s) => {
      spr(s, n);
      if (game.sprites[s].length !== 16 || game.sprites[s][0].length !== 16) fail(n, `Tile art must be 16 by 16, and "${s}" isn't.`);
    });
    return { sprites: l.words.length ? l.words : null, pal: l.opt.palette && pal(l.opt.palette, n), solid: !!l.opt.solid, low: !!l.opt.low, water: !!l.opt.water, gap: !!(l.opt.gap || l.opt.water), dock: !!l.opt.dock, glow: !!l.opt.glow };
  }
  define('tile', (ch, n) => { game.tiles[ch] = readTile(ch, n); });

  // A tileset is more tiles, for the maps that ask for it. Where it has the same character as a tile of the whole game, its own counts.
  define('tileset', (id, n) => {
    line(n, { skip: 2 });
    const own = {};
    const fine = children(n, {
      tile: (c) => {
        const ch = c.text.split(/\s+/)[1];
        if (!ch) fail(c, 'This tile needs a name.');
        if (Object.hasOwn(own, ch)) fail(c, `There is already a tile "${ch}" in this tileset.`);
        own[ch] = readTile(ch, c);
      },
    });
    if (fine && !Object.keys(own).length) fail(n, 'This tileset is empty. Put its tiles underneath: tile # tSand palette=sand solid');
    if (fine) game.tilesets[id] = { ...game.tiles, ...own };
  });
  // Which tileset each room gets from its map. Read before the rooms, because it decides what their pictures mean.
  const setOf = new Map(), setsUsed = new Set();
  for (const n of nodes.map.values()) {
    const set = n.tokens.find((t) => t.key === 'tileset')?.value;
    if (set === undefined) continue;
    attempt(() => ctx.need('tileset', set, n));
    setsUsed.add(set);
    for (const c of n.children) if (c.tokens[0]?.word === 'row') for (const r of c.text.replace(/\/\/.*$/, '').trim().split(/\s+/).slice(1)) setOf.set(r, set);
  }
  // Every tile a room can use, by its character.
  function tilesOf(room) {
    if (!setOf.has(room)) return game.tiles;
    if (!game.tilesets[setOf.get(room)]) echo();
    return game.tilesets[setOf.get(room)];
  }
  // Says that a tile is missing, and where there is one if that may be what was meant.
  function noTile(ch, n, message, room) {
    if (!missing('tile', ch)) echo();
    const set = Object.keys(game.tilesets).find((id) => Object.hasOwn(game.tilesets[id], ch));
    if (set) message += room ? ` The tileset "${set}" has one, for rooms on a map with tileset=${set}.` : ` The tileset "${set}" has one, but this could happen in any room. Say which at the end: in ROOM`;
    else if ([...nodes.tileset.keys()].some((id) => !game.tilesets[id])) echo();
    fail(n, message);
  }

  // ---- shots ----
  define('shot', (id, n) => {
    const l = line(n, { opts: ['sprite', 'palette', 'speed', 'power', 'shield'], flags: ['aims', 'spins', 'returns', 'ghostly'], skip: 2 });
    if (!l.opt.sprite || !l.opt.palette) fail(n, 'A shot needs sprite=NAME and palette=NAME.');
    game.shots[id] = {
      sprite: spr(l.opt.sprite, n), pal: pal(l.opt.palette, n), speed: num(l.opt.speed ?? '2', n, 'speed'), power: num(l.opt.power ?? '1', n, 'power'),
      shield: l.opt.shield === 'none' ? Infinity : num(l.opt.shield ?? '1', n, 'shield'), aims: !!l.opt.aims, spins: !!l.opt.spins, returns: !!l.opt.returns, ghostly: !!l.opt.ghostly,
    };
  });

  // ---- items ----
  define('item', (id, n) => {
    const l = line(n, { opts: ['sprite', 'palette', 'use', 'amount', 'sound', 'power', 'max', 'range', 'shot', 'ammo', 'cost', 'ignites', 'wear', 'follows'], flags: ['equip', 'flutters', 'runs'], skip: 2 });
    if (!l.texts[0]) fail(n, 'An item needs a name in quotes.');
    if (!l.opt.sprite || !l.opt.palette) fail(n, 'An item needs sprite=NAME and palette=NAME.');
    const kind = l.opt.use || 'keepsake';
    if (!ITEM_USES.includes(kind)) unknown(n, `use= can be ${ITEM_USES.join(', ')}.`, kind, ITEM_USES);
    if (l.opt.sound) ctx.need('sound', l.opt.sound, n);
    if (l.opt.shot) ctx.need('shot', l.opt.shot, n);
    if ((kind === 'bow' || kind === 'wand') && !l.opt.shot) fail(n, `A ${kind} needs shot=NAME, to say what it fires.`);
    for (const other of [l.opt.ammo, l.opt.ignites]) if (other) ctx.need('item', other, n);
    if (kind === 'candle' && !nodes.sprite.has('flame')) fail(n, 'A candle needs a sprite called "flame".');
    if (kind === 'raft' && ![game.tiles, ...Object.values(game.tilesets)].some((set) => Object.values(set).some((t) => t.dock))) warn(n, 'No tile is marked dock, so the raft has nowhere to leave from.');
    game.items[id] = {
      id, label: l.texts[0], sprite: spr(l.opt.sprite, n), pal: pal(l.opt.palette, n), kind, sound: l.opt.sound,
      amount: num(l.opt.amount ?? '1', n, 'amount'), equip: !!l.opt.equip || kind in tools, found: `You got the ${l.texts[0]}!`, onUse: null,
      power: num(l.opt.power ?? (kind === 'shield' || kind === 'armor' ? '2' : '1'), n, 'power'), max: l.opt.max ? num(l.opt.max, n, 'max') : 0,
      range: num(l.opt.range ?? '3', n, 'range') * 16, shot: l.opt.shot, ammo: l.opt.ammo, cost: num(l.opt.cost ?? '1', n, 'cost'), ignites: l.opt.ignites,
      wear: l.opt.wear && pal(l.opt.wear, n), counted: COUNTED.includes(kind), flutters: !!l.opt.flutters, runs: !!l.opt.runs,
      follows: l.opt.follows && ['1', '2'].map((k) => spr(l.opt.follows + k, n)),
    };
  });

  const need1 = (kind, id, n) => { if (missing(kind, id)) fail(n, `This needs a ${kind} called "${id}".`); };

  // Runs the right function on each child line of a definition, chosen by its first word. Gives false if any had a mistake.
  function children(n, table) {
    let fine = true;
    for (const c of n.children) {
      const w = c.tokens[0]?.word;
      attempt(() => {
        if (c.broken) echo();
        const f = Object.hasOwn(table, w ?? '') && table[w];
        if (!f) unknown(c, `Unknown line "${w ?? c.text}" in this ${n.tokens[0].word}.`, w, Object.keys(table));
        f(c);
      }, () => { fine = false; if (SCRIPTED.includes(w)) compileBlock(c.children, ctx); });
    }
    return fine;
  }
  for (const [id, n] of nodes.item) children(n, {
    found: (c) => { if (c.tokens[1]?.str === undefined) fail(c, 'Write it as: found "Text"'); ctx.checkText(c.tokens[1].str, c); game.items[id].found = c.tokens[1].str; },
    on: (c) => { if (c.tokens[1]?.word !== 'use') fail(c, 'An item only has: on use'); game.items[id].onUse = compileBlock(c.children, ctx); game.items[id].equip = true; },
  });

  // ---- enemies ----
  // One picture name, or a set with Down, Up and Side added.
  function folk(name, n) {
    if (nodes.sprite.has(name)) return [name];
    return (lost.has(name) ? echo() : ['Down', 'Up', 'Side']).map((p) => { if (missing('sprite', name + p)) fail(n, `There is no sprite called "${name}" (or ${name}Down, ${name}Up and ${name}Side).${guess(name, nodes.sprite.keys())}`); return name + p; });
  }
  const blows = (text, n) => text.split(',').map((b) => { if (!BLOWS.includes(b)) fail(n, `"${b}" isn't a way to hit something. You can use: ${BLOWS.join(', ')}.${guess(b, BLOWS)}`); return b; });
  const foe = (id, n) => { ctx.need('enemy', id, n); return `enemy:${id}`; };
  // The options that a phase can change too.
  function fighting(o, n, to) {
    for (const k of ['speed', 'spread', 'blinks']) if (o[k]) to[k] = num(o[k], n, k);
    if (o.shoots) to.shoots = Math.max(61, num(o.shoots, n, 'shoots'));
    if (o.shot) { ctx.need('shot', o.shot, n); to.shot = o.shot; }
    if (o.armor) { if (o.armor !== 'front') fail(n, 'armor= can only be front.'); to.armor = true; }
    for (const k of ['weak', 'immune', 'fatal']) if (o[k]) to[k] = blows(o[k], n);
    if (o.exposed) {
      const [open, shut, more] = o.exposed.split(':');
      if (!shut || more) fail(n, 'Write it as: exposed=90:150, for 90 steps when it can be hurt and then 150 when it can\'t.');
      to.exposed = { open: num(open, n, 'exposed'), shut: num(shut, n, 'exposed') };
      if (to.exposed.open < 30 || to.exposed.shut < 1) fail(n, 'Give the hero at least 30 steps to hurt it: exposed=90:150');
    }
  }
  // Whether the way it fights fits together. `d` is the enemy as it is from this line on.
  function suits(d, n) {
    if (d.armor && !d.faces) fail(n, 'An enemy with armor needs Down, Up and Side sprites, so players can see which way it faces.');
    if (d.exposed && (OWN_TIMES.includes(d.behavior) || (d.behavior === 'pace' && d.blinks))) fail(n, `An enemy with ${d.behavior === 'pace' ? 'blinks=' : `behavior=${d.behavior}`} already has times when it can't be hurt, so it can't have exposed= too.`);
  }
  // `phase 8 speed=1 shoots=80` in an enemy, with story commands underneath if there are any. Gives how it fights from then on.
  function phase(c, def, was) {
    const l = line(c, { opts: ['behavior', 'sprites', 'palette', 'touch', 'speed', 'shoots', 'shot', 'spread', 'blinks', 'armor', 'weak', 'immune', 'fatal', 'exposed', 'summons'], flags: ['guarded'] }), o = l.opt;
    if (l.words.length !== 1) fail(c, 'Say at how much health it starts: phase 8 speed=1');
    if (l.when) fail(c, 'A phase starts by health alone. Put an if in the lines under it instead.');
    const at = num(l.words[0], c, 'The health a phase starts at'), top = def.phases?.at(-1).at ?? def.hp;
    if (at % 1 || at < 1) fail(c, 'A phase starts at a whole number of health, 1 or more.');
    if (at >= top) fail(c, def.phases ? `Put the phases in order: this one has to start below ${top}, where the one before it does.` : `This enemy has ${top} health, so its first phase has to start below that.`);
    if (def.invincible || UNBEATABLE.includes(def.behavior)) fail(c, 'This enemy can\'t be hurt, so its phases would never start.');
    if (def.splits) fail(c, 'An enemy that splits can\'t have phases. Give them to what it splits into.');
    const set = {}, p = { at, set };
    for (const k of ['weak', 'immune', 'fatal', 'armor', 'exposed']) if (o[k] === (k === 'weak' ? 'any' : 'none')) { set[k] = null; delete o[k]; }
    fighting(o, c, set);
    if (o.touch) set.touch = num(o.touch, c, 'touch');
    if (o.palette) set.pal = set.skin = pal(o.palette, c);
    if (o.sprites) {
      set.faces = !o.sprites.includes(',') && !nodes.sprite.has(o.sprites);
      set.sprites = set.faces ? folk(o.sprites, c) : o.sprites.split(',').map((x) => spr(x, c));
      const size = (s) => `${game.sprites[s][0].length} by ${game.sprites[s].length}`;
      const odd = set.sprites.find((s) => size(s) !== size(def.sprites[0]));
      if (odd) fail(c, `"${odd}" is ${size(odd)}, and this enemy is ${size(def.sprites[0])}. Its pictures have to stay the same size.`);
    }
    if (o.behavior) {
      const able = Object.keys(behaviors).filter((b) => !UNBEATABLE.includes(b) && !['snake', 'surface'].includes(b));
      if (!able.includes(o.behavior)) unknown(c, `A phase can't change to behavior "${o.behavior}".`, o.behavior, able, ` You can use: ${able.join(', ')}.`);
      if (def.behavior === 'snake') fail(c, 'A snake can\'t change its behavior.');
      p.behavior = o.behavior;
    }
    if (o.summons) {
      const [what, many = '2'] = o.summons.split(':');
      p.summons = { type: foe(what, c), count: num(many, c, 'The number of helpers') };
      if (!p.summons.count || p.summons.count % 1 || p.summons.count > 8) fail(c, 'It can call 1 to 8 helpers: summons=NAME:2');
    }
    if (o.guarded) {
      if (!p.summons && !def.limbs) fail(c, '"guarded" means safe while its helpers live, so it needs summons=.');
      if (p.summons && new RegExp(`\\binvincible\\b|\\bbehavior=(${UNBEATABLE.join('|')})\\b`).test(nodes.enemy.get(o.summons.split(':')[0])?.text)) fail(c, 'These helpers can\'t be beaten, so an enemy they guard never could be either.');
      set.guarded = true;
    }
    const now = { ...was, ...set, behavior: p.behavior || was.behavior };
    suits(now, c);
    if (!now.eats && !(now.weak || BLOWS.filter((b) => b !== 'flute')).some((b) => b !== 'boomerang' && !now.immune?.includes(b))) fail(c, 'Nothing can hurt it from here on. Look at weak= and immune=, here and above. To drop one, write weak=any or immune=none.');
    if (c.children.length) p.script = compileBlock(c.children, ctx);
    (def.phases ||= []).push(p);
    return now;
  }
  define('enemy', (id, n) => {
    const l = line(n, {
      opts: ['sprites', 'palette', 'palette2', 'health', 'touch', 'behavior', 'speed', 'shoots', 'shot', 'spread', 'summons', 'drops', 'armor', 'weak', 'immune', 'fatal', 'finisher', 'splits', 'leaves', 'limbs', 'jinx', 'swallows', 'eats', 'blinks', 'exposed'],
      flags: ['grabs', 'hungry', 'invincible', 'guarded', 'unseen', 'leader', 'swallows'], skip: 2,
    });
    const o = l.opt;
    if (l.words.length) unknown(n, `I don't understand "${l.words[0]}" here.`, l.words[0], ['grabs', 'hungry', 'invincible', 'guarded', 'unseen', 'leader', 'swallows']);
    if (!o.sprites || !o.palette) fail(n, 'An enemy needs sprites=NAME and palette=NAME.');
    const behavior = o.behavior || 'walk';
    if (!Object.hasOwn(behaviors, behavior)) unknown(n, `Unknown behavior "${behavior}".`, behavior, Object.keys(behaviors), ` You can use: ${Object.keys(behaviors).join(', ')}.`);
    const drops = {};
    for (const d of (o.drops || '').split(',').filter(Boolean)) {
      const [item, pct] = d.split(':');
      ctx.need('item', item, n); drops[item] = num(pct, n, 'A drop chance') / 100;
    }
    const faces = !o.sprites.includes(',') && !nodes.sprite.has(o.sprites);
    const def = { behavior, sprites: faces ? folk(o.sprites, n) : o.sprites.split(',').map((x) => spr(x, n)), faces, pal: pal(o.palette, n), hp: num(o.health ?? '2', n, 'health'), touch: num(o.touch ?? '1', n, 'touch'), drops };
    // Bigger pictures get a bigger body, unless the behavior sets its own.
    const pic = game.sprites[def.sprites[0]], wide = pic[0].length, tall = pic.length;
    if ((wide > 16 || tall > 16) && !behaviors[behavior].w) Object.assign(def, { w: wide - 6, h: tall - 6, ox: 3, oy: 4 });
    fighting(o, n, def);
    if (o.palette2) def.angryPal = pal(o.palette2, n);
    if (o.summons) def.summons = foe(o.summons, n);
    if (o.leaves) def.leaves = foe(o.leaves, n);
    if (o.finisher) [def.finisher] = blows(o.finisher, n);
    if (o.splits) {
      const [what, c = '2'] = o.splits.split(':');
      def.splits = { type: foe(what, n), count: num(c, n, 'The split count') };
      if (def.hp < 2) warn(n, 'An enemy splits when a blow hurts it without beating it, so it needs health=2 or more.');
    }
    if (o.limbs) {
      const [what, c = '4', style = 'fixed'] = o.limbs.split(':');
      if (!LIMB_STYLES.includes(style)) fail(n, `Limbs can be ${LIMB_STYLES.join(', ')}. Write it as: limbs=NAME:4:ring`);
      if (style === 'neck' && !nodes.sprite.has('neck')) fail(n, 'Limbs on necks need a sprite called "neck".');
      if (/\blimbs=/.test(nodes.enemy.get(what)?.text)) fail(n, 'A limb can\'t have limbs of its own.');
      def.limbs = { type: foe(what, n), count: num(c, n, 'The limb count'), style };
    }
    if (o.guarded) { if (!def.limbs) fail(n, '"guarded" means safe while its limbs live, so it needs limbs=.'); def.guarded = true; }
    if (o.jinx) def.jinx = ['forever', 'cure'].includes(o.jinx) ? o.jinx : num(o.jinx, n, 'jinx');
    if (o.swallows) { if (o.swallows !== true) ctx.need('item', o.swallows, n); def.swallows = o.swallows; }
    if (o.eats) def.eats = num(o.eats, n, 'eats');
    suits(def, n);
    let now = def; // how it fights in the latest phase
    for (const k of ['grabs', 'hungry', 'invincible', 'unseen', 'leader']) if (o[k]) def[k] = true;
    children(n, { phase: (c) => {
      now = phase(c, def, now);
    }, on: (c) => {
      const when = c.tokens[1]?.word;
      if (when !== 'defeat' && when !== 'beaten') fail(c, 'An enemy only has: on defeat, and on beaten if it has a finisher=');
      if (when === 'beaten' && !def.finisher) fail(c, '"on beaten" is for an enemy that gets back up, so it needs finisher=.');
      const script = compileBlock(c.children, ctx);
      if (when === 'beaten') { def.onBeaten = function (w) { w.queue.push(must(() => script(w, this))); }; return; }
      def.onDefeat = function (w) { w.queue.push(must(() => script(w, this))); };
    } });
    game.enemies[id] = def;
  });

  for (const [id, n] of nodes.scene) game.scenes[id] = compileBlock(n.children, ctx);

  // ---- the journal and the evidence ----
  // The `note "Text" when CONDITION` lines of a quest or a clue.
  function notesOf(n, tooLong) {
    const notes = [];
    children(n, { note: (c) => {
      const cut = c.tokens.findIndex((t) => t.word === 'when'), said = cut < 0 ? c.tokens.slice(1) : c.tokens.slice(1, cut);
      if (said.length !== 1 || said[0].str === undefined) fail(c, 'Write it as: note "What to do"  or  note "What to do" when CONDITION');
      tooLong(said[0].str, c);
      notes.push({ text: fill(said[0].str, c, ctx), when: cut < 0 ? null : ctx.condition(c.tokens.slice(cut + 1), c).test });
    } });
    return notes;
  }
  define('quest', (id, n) => {
    const { texts: [title] } = line(n, { skip: 2 });
    if (!title || title.length > TITLE_WIDTH) fail(n, `Give the quest a title of ${TITLE_WIDTH} letters or fewer: quest ${id} "The lost cat"`);
    const notes = notesOf(n, (text, c) => { if (wrap(text, NOTE_WIDTH).length > 6) fail(c, 'This note is too long for the journal. Keep it to about 140 letters.'); });
    if (!n.children.length) fail(n, 'Say what there is to do, on a line underneath: note "Look by the pond."');
    game.quests[id] = { id, title, notes };
  });
  define('clue', (id, n) => {
    const { texts: [title] } = line(n, { skip: 2 });
    if (!title || title.length > NOTE_WIDTH) fail(n, `Give the clue a title of ${NOTE_WIDTH} letters or fewer: clue ${id} "A torn receipt"`);
    const notes = notesOf(n, (text, c) => { if (fold(text, NOTE_WIDTH).length > CLUE_LINES) fail(c, `This note is too long for one page. Keep it to ${CLUE_LINES} lines of ${NOTE_WIDTH} letters, or split it into two notes.`); });
    if (!n.children.length) fail(n, 'Say what the clue tells the hero, on a line underneath: note "Two coffees, 3 AM."');
    game.clues[id] = { id, title, notes };
  });

  // ---- terminals ----
  define('terminal', (id, n) => {
    const { texts: [title] } = line(n, { skip: 2 }), named = new Set();
    if (!title || title.length > HEADING_WIDTH) fail(n, `Give the terminal a heading of ${HEADING_WIDTH} letters or fewer: terminal ${id} "Door log"`);
    const lines = n.children.map((c) => attempt(() => {
      if (c.broken) echo();
      if (c.tokens[0]?.str === undefined) fail(c, 'Each line of a terminal is text in quotes, such as: "02:14 anna in"');
      const l = line(c, { opts: ['id'], skip: 0 });
      if (l.texts.length > 1 || l.words.length) fail(c, 'After the text you can only add id=NAME and when CONDITION.');
      if (c.children.length) fail(c.children[0], 'Nothing can go under a line of a terminal. What happens goes under the "terminal" command that opens it.');
      if (l.opt.id && !l.texts[0].trim()) fail(c, 'An empty line can\'t be picked, so it can\'t have an id.');
      if (named.has(l.opt.id)) fail(c, `There is already a line with id=${l.opt.id} here.`);
      if (l.opt.id) named.add(l.opt.id);
      return { id: l.opt.id, text: fill(l.texts[0], c, ctx), when: l.when };
    }));
    if (!lines.length) fail(n, 'This terminal is empty. Put its lines underneath, each in quotes.');
    game.terminals[id] = { id, title, lines };
  });

  // ---- room layouts ----
  // A room draws its own art, or takes it from a layout or another room with like=NAME.
  const SIDES = { up: (i) => [i, 0], down: (i) => [i, ROWS - 1], left: (i) => [0, i], right: (i) => [COLS - 1, i] };
  const arts = new Map();
  // A layout is for rooms on any map, so its tiles can come from any tileset. Each room that copies it is looked at in turn.
  const anyTiles = Object.assign({}, ...Object.values(game.tilesets), game.tiles);
  function checkArt(c, tiles, room) {
    if (c.rows.length !== ROWS) fail(c, `A room has ${ROWS} rows, and this one has ${c.rows.length}.`);
    all(c.rows, (r, i) => {
      if (r.length !== COLS) fail(c, `Row ${i} of this room is ${r.length} wide. It should be ${COLS}.`);
      for (const ch of r) if (!Object.hasOwn(tiles, ch)) noTile(ch, c, `Row ${i} uses "${ch}", but there is no tile for it.`, room);
    });
    return c.rows;
  }
  const badArt = new Set();
  for (const [id, n] of nodes.layout) attempt(() => { if (nodes.room.has(id)) fail(n, `There is already a room called "${id}", so call this layout something else.`); checkArt(n, anyTiles, id); }, () => badArt.add(id));
  const ROOM_OPTS = { opts: ['maze', 'exit', 'like', 'doors', 'wall', 'flip'], flags: ['dark'], skip: 2 };
  function artOf(id, from) {
    if (badArt.has(id)) echo();
    try { return drawn(id, from); } catch (e) { badArt.add(id); throw e; }
  }
  function drawn(id, from) {
    if (nodes.layout.has(id)) return nodes.layout.get(id).rows;
    if (arts.has(id)) { if (!arts.get(id)) fail(from, 'These rooms copy each other in a circle, so none of them has any art.'); return arts.get(id); }
    arts.set(id, null);
    const n = nodes.room.get(id);
    if (n.broken) echo();
    const { opt } = line(n, ROOM_OPTS), own = n.children.find((c) => c.tokens[0]?.word === 'art');
    if (opt.like && own) fail(own, 'This room already takes its art from like=, so it can\'t have art of its own.');
    // A misspelled "art" is told of where it stands.
    if (!opt.like && !own && problems.length && n.children.some((c) => c.broken || guess(c.tokens[0]?.word, ['art']))) echo();
    if (!opt.like && !own) fail(n, 'This room has no art. Draw some, or copy a layout with like=NAME.');
    if (opt.like && !nodes.layout.has(opt.like) && missing('room', opt.like)) fail(n, `There is no layout or room called "${opt.like}".${guess(opt.like, [...nodes.layout.keys(), ...nodes.room.keys()])}`);
    const tiles = tilesOf(id);
    let rows = (own ? checkArt(own, tiles, id) : artOf(opt.like, n)).map((r) => [...r]);
    if (!own) for (const ch of new Set(rows.flat())) if (!Object.hasOwn(tiles, ch)) noTile(ch, n, `The picture of "${opt.like}" uses "${ch}", but there is no tile for it here.`, id);
    if (opt.flip) {
      if (!['across', 'down', 'both'].includes(opt.flip)) fail(n, 'flip= can be across, down or both.');
      if (opt.flip !== 'down') rows = rows.map((r) => r.reverse());
      if (opt.flip !== 'across') rows.reverse();
    }
    if (opt.wall) ctx.needTile(opt.wall, n, id);
    if (opt.doors) {
      const keep = opt.doors === 'none' ? [] : opt.doors.split(',').map((d) => direction(d, n)), wall = opt.wall || rows[0][0];
      if (!tiles[wall].solid) fail(n, 'Say what to close the other sides with, using a solid tile: wall=X');
      for (const [side, cell] of Object.entries(SIDES)) {
        const open = [...Array(side === 'up' || side === 'down' ? COLS : ROWS).keys()].map(cell).filter(([x, y]) => !tiles[rows[y][x]].solid);
        if (keep.includes(side)) { if (!open.length) fail(n, `This layout has no way out going ${side}.`); } else for (const [x, y] of open) rows[y][x] = wall;
      }
    }
    all(n.children.filter((c) => c.tokens[0]?.word === 'put'), (c) => {
      if (c.broken) echo();
      const next = tilePatch(c.tokens.slice(1), c, ctx, 'put X Y "P"  or  put X Y WIDTH HEIGHT "P"', id);
      rows = rows.map((r, y) => r.map((ch, x) => next(ch, x, y) || ch));
    });
    arts.set(id, rows.map((r) => r.join('')));
    return arts.get(id);
  }

  // ---- rooms ----
  const ACTOR_OPTS = ['id', 'appears', 'sprite', 'palette'];
  define('room', (id, n) => {
    const head = attempt(() => line(n, ROOM_OPTS)) || { opt: {} };
    here = id;
    const room = { id, art: null, actors: [], warps: [], events: [], dark: !!head.opt.dark };
    if (head.opt.maze) attempt(() => { room.maze = head.opt.maze.split(',').map((d) => direction(d, n)); room.exit = head.opt.exit && direction(head.opt.exit, n); });
    game.rooms[id] = room;
    room.tiles = attempt(() => tilesOf(id));
    const add = (c, spec, l) => {
      if (l.opt.id) { spec.id = l.opt.id; ids.add(l.opt.id); }
      if (l.opt.appears) spec.appears = l.opt.appears;
      if (l.opt.sprite) spec.sprite = spr(l.opt.sprite, c);
      if (l.opt.palette) spec.pal = pal(l.opt.palette, c);
      if (l.opt.fires) spec.fires = l.opt.fires;
      if (l.when) { spec.when = l.when; spec.live = l.live; }
      spec.node = c; source.set(spec, c);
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
      add(c, { type, ...xy(l, c), ...(l.opt.wide && { wide: true }), ...(l.opt.needs && { needs: l.opt.needs }), ...(l.opt.opens && { opens: l.opt.opens }), ...(l.opt.heavy && { heavy: true }), ...(l.opt.after && { after: l.opt.after }), ...(l.texts[0] && { text: l.texts[0] }) }, l);
    };
    children(n, {
      art: () => {}, put: () => {}, // artOf has read these
      warp: (c) => {
        const cut = c.tokens.findIndex((t) => t.word === '->');
        if (cut < 0) fail(c, 'Write it as: warp X Y -> ROOM X Y up');
        const l = line({ ...c, tokens: c.tokens.slice(0, cut) }, { opts: ['sound'], flags: ['wide'] }), at = xy(l, c);
        if (l.opt.sound) ctx.need('sound', l.opt.sound, c);
        const rest = c.tokens.slice(cut + 1), w = rest.findIndex((t) => t.word === 'when');
        const to = ctx.place(w < 0 ? rest : rest.slice(0, w), c), when = w < 0 ? undefined : ctx.condition(rest.slice(w + 1), c).test;
        for (let i = 0; i < (l.opt.wide ? 2 : 1); i++) room.warps.push({ x: at.x + i, y: at.y, get to() { return to(); }, sound: l.opt.sound, when, node: c });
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
      enemy: (c) => {
        const l = line(c, { opts: ['id', 'appears', 'carries', 'dir'] });
        const spec = { type: foe(l.words[0], c), ...xy(l, c, 1) };
        if (l.opt.carries) { ctx.need('item', l.opt.carries, c); spec.carries = l.opt.carries; }
        if (l.opt.dir) spec.dir = direction(l.opt.dir, c);
        add(c, spec, l);
      },
      stairs: (c) => {
        const cut = c.tokens.findIndex((t) => t.word === '->');
        if (cut < 0) fail(c, 'Write it as: stairs X Y -> ROOM X Y up');
        need1('sprite', 'stairs', c);
        // Options and `when` may follow the place.
        const rest = c.tokens.slice(cut + 1), n2 = rest.findIndex((t) => t.key || t.word === 'when'), end = n2 < 0 ? rest.length : n2;
        const l = line({ ...c, tokens: [...c.tokens.slice(0, cut), ...rest.slice(end)] }, { opts: ACTOR_OPTS });
        add(c, { type: 'stairs', ...xy(l, c), to: ctx.place(rest.slice(0, end), c) }, l);
      },
      bush: (c) => { if (!nodes.sprite.has('bush') && !/sprite=/.test(c.text)) need1('sprite', 'bush', c); simple('bush', ['fires'])(c); },
      falsewall: (c) => {
        const l = line(c, { opts: ['tile', 'id'] }), tile = l.opt.tile || 'X';
        if (nodes.tile.has(tile)) ctx.needTile(tile, c);
        if (!tilesOf(id)[tile]?.sprites) fail(c, `There is no tile "${tile}" to look like.`);
        add(c, { type: 'falsewall', ...xy(l, c), tile }, l);
      },
      oneway: (c) => { const l = line(c, { opts: ACTOR_OPTS }); if (!l.opt.sprite) need1('sprite', 'onewayDown', c); add(c, { type: 'oneway', ...xy(l, c), dir: direction(l.words[2], c) }, l); },
      statue: (c) => {
        const l = line(c, { opts: [...ACTOR_OPTS, 'shoots', 'shot', 'wakes'] });
        if (!l.opt.sprite) need1('sprite', 'statue', c);
        if (l.opt.shot) ctx.need('shot', l.opt.shot, c);
        add(c, { type: 'statue', ...xy(l, c), shot: l.opt.shot, shoots: l.opt.shoots && Math.max(30, num(l.opt.shoots, c, 'shoots')), wakes: l.opt.wakes && foe(l.opt.wakes, c) }, l);
      },
      sale: (c) => {
        const l = line(c, { opts: ['id', 'appears'], flags: ['once'] }), item = l.words[2];
        if (l.words.length < 4) fail(c, 'Write it as: sale X Y ITEM PRICE');
        ctx.need('item', item, c);
        add(c, { type: 'sale', ...xy(l, c), item, price: num(l.words[3], c, 'The price'), count: l.words[4] ? num(l.words[4], c, 'The count') : undefined, once: !!l.opt.once }, l);
      },
      chest: (c) => withThen(c, 'chest'),
      treasure: (c) => withThen(c, 'treasure'),
      lock: simple('lock', ['needs', 'fires'], ['wide']),
      shutter: simple('shutter', ['opens'], ['wide']),
      crack: simple('crack', ['fires']), block: simple('block', ['fires', 'after'], ['heavy']), switch: simple('switch'),
      on: (c) => {
        const l = line(c, { flags: ['once'] }), [ev, ...rest] = l.words;
        if (!ev) fail(c, 'Say when it happens: on enter, on clear, on switch, on step X Y, or on SIGNAL.');
        const e = { on: ev, line: c.tokens.map((t) => c.text.slice(t.from, t.end)).join(' '), once: !!l.opt.once, when: l.when, script: compileBlock(c.children, ctx) };
        if (ev === 'step') Object.assign(e, xy({ words: rest }, c), { w: rest[2] ? num(rest[2], c, 'Width') : 1, h: rest[3] ? num(rest[3], c, 'Height') : 1 });
        if (ev === 'hour' && rest.length) {
          if (!ctx.clock) fail(c, 'This game has no clock. Add a line to its game block: clock');
          e.hour = num(rest[0], c, 'The hour');
          if (e.hour < 0 || e.hour > 23 || e.hour % 1) fail(c, 'The hour goes from 0, for midnight, to 23.');
        }
        if (ev === 'weather' && rest.length) {
          if (!WEATHERS.includes(rest[0])) fail(c, `"${rest[0]}" isn't a kind of weather. Use ${WEATHERS.join(', ')}.${guess(rest[0], WEATHERS)}`);
          e.weather = rest[0];
        }
        if (ev === 'loop') {
          if (!room.maze && /\bmaze=/.test(n.text)) echo();
          if (!room.maze) fail(c, '"on loop" is for a room with a maze=.');
          e.times = rest[0] ? num(rest[0], c, 'The number of loops') : 1;
        }
        source.set(e, c); room.events.push(e);
      },
    });
    for (const a of nameAll(room)) warn(a.node, a.id ? `Something else in this room has id=${a.id} too, so a save can't tell them apart. Give each its own.` : 'Something of the same kind is on this tile, so a save could mix them up. Give each an id=.');
    room.art = attempt(() => artOf(id, n)); // last, to know of mistakes in the lines above
    const waits = room.actors.find((a) => [a.appears, a.opens, a.after].includes('clear'))?.node || n.children.find((c) => c.tokens[0]?.word === 'on' && c.tokens[1]?.word === 'clear');
    const beatable = room.actors.some((a) => a.wakes || (a.type.startsWith('enemy:') && !game.enemies[a.type.slice(6)].invincible && !behaviors[game.enemies[a.type.slice(6)].behavior].invincible));
    const scripted = (nodes) => nodes.some((c) => ['spawn', 'run', 'signal'].includes(c.tokens[0]?.word) || scripted(c.children));
    if (waits && !beatable && !scripted(n.children)) warn(waits, 'This waits for the room to be cleared, but there is nothing here to beat.');
    here = null;
  });

  // ---- maps ----
  game.spots = {};
  define('map', (id, n) => {
    const l = line(n, { opts: ['music', 'dungeon', 'goal', 'remembers', 'weather', 'tileset'], flags: ['dungeon', 'snow', 'outdoors'], skip: 2 });
    if (l.opt.music) ctx.need('song', l.opt.music, n);
    const map = game.maps[id] = { id, label: l.texts[0] || id, music: l.opt.music || null, rooms: [], recolor: {}, tiles: game.tilesets[l.opt.tileset] || game.tiles, dungeon: l.opt.dungeon === true ? id : l.opt.dungeon || '', goal: l.opt.goal, outdoors: !!l.opt.outdoors, weather: null, remembers: l.opt.remembers === 'all' ? Infinity : num(l.opt.remembers ?? '8', n, 'remembers') };
    if (map.goal) ctx.need('room', map.goal, n);
    // Each kind of weather, and how likely it is next to the others. `snow` is short for weather=snow.
    if (l.opt.snow && l.opt.weather) fail(n, 'Use snow or weather=, not both.');
    const weather = l.opt.snow ? 'snow' : l.opt.weather;
    if (weather) map.weather = weather.split(',').map((part) => {
      const [kind, odds = '1'] = part.split(':');
      if (!WEATHERS.includes(kind)) fail(n, `"${kind}" isn't a kind of weather. Use ${WEATHERS.join(', ')}.${guess(kind, WEATHERS)}`);
      if (num(odds, n, `How likely ${kind} is`) <= 0) fail(n, `How likely ${kind} is should be more than 0.`);
      return [kind, +odds];
    });
    const fine = children(n, {
      row: (c) => {
        let whole = true;
        map.rooms.push(c.text.replace(/\/\/.*$/, '').trim().split(/\s+/).slice(1).map((r, rx) => attempt(() => {
          if (r === '-') return null;
          ctx.need('room', r, c);
          if (game.spots[r]) fail(c, `The room "${r}" is already used in a map. Each room has one place.`);
          game.spots[r] = { map: id, rx, ry: map.rooms.length };
          return r;
        }, () => { whole = false; return null; })));
        if (!whole) echo();
      },
      recolor: (c) => c.tokens.slice(1).forEach((t) => { if (!t.key) fail(c, 'Write it as: recolor OLD=NEW'); map.recolor[pal(t.key, c)] = pal(t.value, c); }),
    });
    map.gaps = !fine; // a mistake left a room out, so nothing can be said about what's next to what
    if (fine && !map.rooms.length) fail(n, 'This map has no rows of rooms.');
  });

  // ---- the game block ----
  if (!gameNode.broken) attempt(() => { game.title = line(gameNode).texts[0] || fail(gameNode, 'Give the game a title in quotes.'); });
  game.hero = { pal: 'hero', swordPal: 'steel', weapon: 'sword', shield: 1, wakes: 6 };
  // What the journal and the evidence are called in this game.
  const named = (page) => (c) => {
    const { texts, words } = line(c);
    if (texts.length !== 1 || words.length || !texts[0].trim() || texts[0].length > NAME_WIDTH) fail(c, `Write it with a name of ${NAME_WIDTH} letters or fewer, such as: ${page} "${page === 'journal' ? 'Notebook' : 'Findings'}"`);
    game.names[page] = texts[0];
  };
  children(gameNode, {
    journal: named('journal'), evidence: named('evidence'),
    engine: (c) => { if (c.tokens.length !== 2 || !isVersion(c.tokens[1].word)) fail(c, `Write the engine version this game needs, such as: engine ${VERSION.replace(/\.0$/, '')}`); }, // tooOld has compared it
    subtitle: (c) => { game.subtitle = line(c).texts[0] || ''; },
    music: (c) => { game.titleMusic = c.tokens[1]?.word; ctx.need('song', game.titleMusic, c); },
    start: (c) => { game.start = ctx.place(c.tokens.slice(1), c); },
    hero: (c) => {
      const l = line(c, { opts: ['sprites', 'palette', 'weapon', 'weaponpalette', 'shield', 'wakes'] }), s = l.opt.sprites || 'hero';
      for (const part of ['Down', 'Up', 'Side1', 'Side2']) spr(s + part, c);
      if (l.opt.weapon) ctx.need('item', l.opt.weapon, c);
      game.hero = { down: s + 'Down', up: s + 'Up', side: [s + 'Side1', s + 'Side2'], pal: pal(l.opt.palette || 'hero', c), swordPal: pal(l.opt.weaponpalette || 'steel', c), weapon: l.opt.weapon || 'sword', shield: num(l.opt.shield ?? '1', c, 'shield'), wakes: l.opt.wakes === 'all' ? Infinity : 2 * num(l.opt.wakes ?? '3', c, 'wakes') };
    },
    fallen: (c) => { game.fallen = line(c).texts[0] || fail(c, 'Write it as: fallen "Text"'); },
    snow: () => { game.snow = true; },
    clock: () => {}, // read before everything else
    autosave: () => { game.autosave = true; },
    begin: (c) => { game.begin = compileBlock(c.children, ctx); },
  });
  // Places to jump to while testing, in story order. Each one's script says what the hero gained since the one before.
  game.jumps = jumpNodes.map((n) => attempt(() => {
    const script = compileBlock(n.children, ctx);
    if (n.broken) echo();
    const l = line(n);
    if (!l.texts[0] || l.texts[0].length > 24) fail(n, 'Name the place in 24 letters or fewer: jump "The dark cave" cave 7 8 up');
    return { label: l.texts[0], at: ctx.place(l.words.map((word) => ({ word })), n), script };
  }));
  const says = (word) => !gameNode.at || gameNode.children.some((c) => c.tokens[0]?.word === word || guess(c.tokens[0]?.word, [word]));
  if (!says('start')) attempt(() => fail(gameNode, 'Say where the game starts: start ROOM X Y'));
  if (!says('hero')) attempt(() => fail(gameNode, 'Add a hero line, such as: hero sprites=hero palette=hero'));
  if (game.title.length > 45 || game.title.split(' ').some((x) => x.length > 15)) warn(gameNode, 'The title is too long for big letters, so it will be drawn small.');

  // The hero's first weapon is a sword, whatever its item block says.
  if (game.items[game.hero.weapon]) game.items[game.hero.weapon].kind = 'sword';

  // ---- checks that need the whole game ----
  if (problems.length) {
    // Something in a line that couldn't be read still counts as being there, so that it isn't called missing.
    for (const c of [...nodes.room.values(), ...stray].flatMap((n) => n.children)) for (const t of c.tokens) if (t.key === 'id') ids.add(t.value);
  }
  const mapped = !stray.length && [...nodes.map.keys()].every((id) => game.maps[id] && !game.maps[id].gaps);
  const solid = (room, x, y) => game.rooms[room].tiles[game.rooms[room].art[y][x]].solid;
  for (const [p, n] of places) attempt(() => {
    if (!game.spots[p.room] && !mapped) echo();
    if (!game.spots[p.room]) fail(n, `The room "${p.room}" isn't placed in any map.`);
    if (solid(p.room, p.x, p.y) && !changed.has(p.room)) fail(n, `${p.room} ${p.x} ${p.y} is inside a solid tile, so nobody can arrive there.`);
  });
  for (const [id, n] of wantIds) attempt(() => { if (!ids.has(id)) fail(n, `Nothing has id=${id}.${guess(id, ids)}`); });
  for (const [id, room] of Object.entries(game.rooms)) {
    const { map, rx, ry } = game.spots[id] || {}, { maze, exit } = room;
    if (!maze || !map || game.maps[map].gaps) continue;
    for (const d of [maze.at(-1), exit]) if (d && !game.maps[map].rooms[ry + DIRS[d][1]]?.[rx + DIRS[d][0]]) attempt(() => fail(nodes.room.get(id), `This maze lets the hero out going ${d}, but there is no room that way.`));
  }
  if (problems.length) giveUp();

  // ---- likely mistakes, in a game that works ----
  for (const [v, n] of reads) if (!writes.has(v)) warn(n, `"${v}" is checked but never set.${guess(v, writes) || (v in CLOCK_WORDS ? ' For the time of day, add a clock line to the game block.' : '')}`);
  for (const [id, n] of nodes.quest) if (!begun.has(id)) warn(n, `Nothing starts the quest "${id}". Where the hero is asked to do it, add: quest ${id}`);
  for (const [id, n] of nodes.tileset) if (!setsUsed.has(id)) warn(n, `No map uses the tileset "${id}". Where it belongs, add to the map's line: tileset=${id}`);
  for (const [id, n] of nodes.clue) if (!clued.has(id)) warn(n, `Nothing finds the clue "${id}". Where the hero comes across it, add: clue ${id}`);
  for (const [id, room] of Object.entries(game.rooms)) {
    if (!game.spots[id]) warn(nodes.room.get(id), `The room "${id}" isn't placed in any map.`);
    for (const a of room.actors) {
      // Words on a solid tile belong to it: a bookshelf reads as a bookshelf, with no signpost on top.
      if (a.type === 'sign' && !a.sprite && solid(id, a.x, a.y)) { a.unseen = true; continue; }
      if (changed.has(id)) { /* the ground may open up later */ } else if (!a.type.startsWith('enemy:') && solid(id, a.x, a.y)) warn(a.node, 'This stands inside a solid tile.');
      else if (a.type.startsWith('enemy:') && solid(id, a.x, a.y) && !['fly', 'surface', 'lurk', 'tumble', 'spin', 'burrow', 'teleport'].includes(game.enemies[a.type.slice(6)].behavior)) warn(a.node, 'This enemy starts inside a solid tile.');
      delete a.node;
    }
    for (const w of room.warps) if (!changed.has(id) && solid(id, w.x, w.y)) warn(w.node, 'This warp is on a solid tile, so nobody can step on it.');
  }
  for (const map of Object.values(game.maps)) map.rooms.forEach((row, ry) => row.forEach((id, rx) => {
    if (!id) return;
    const right = row[rx + 1], below = map.rooms[ry + 1]?.[rx];
    const bad = (other, list) => list.length && !changed.has(id) && !changed.has(other) && warn(nodes.room.get(id), `The edge between "${id}" and "${other}" doesn't line up at ${list.join(', ')}.`);
    // A maze sends the hero round again, so its edges need not match.
    const loops = (other) => game.rooms[id].maze || game.rooms[other].maze;
    if (right && !loops(right)) bad(right, [...Array(ROWS).keys()].filter((y) => solid(id, 15, y) !== solid(right, 0, y)).map((y) => `row ${y}`));
    if (below && !loops(below)) bad(below, [...Array(COLS).keys()].filter((x) => solid(id, x, 11) !== solid(below, x, 0)).map((x) => `column ${x}`));
  }));

  // Enemy types are registered with the engine only once everything has checked out.
  game.install = () => { for (const [id, def] of Object.entries(game.enemies)) enemyFromScript(`enemy:${id}`, def); };
  return { game, warnings, source, blocks: { ...nodes, game: gameNode } };
}
