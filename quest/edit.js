// Changes a game's scripts the way a careful person would: only the lines that need it, leaving comments and layout alone.
// The room editor is built on this. Every change takes { name: text } and returns a new one.
import { parseTree } from './parse.js';
import { compile } from './compile.js';
import { keeps } from '../engine/saves.js';

export const COLS = 16, ROWS = 12;
// Lines in a room that stand somewhere. `on` counts only as `on step`.
const PLACED = new Set(['warp', 'npc', 'sign', 'enemy', 'stairs', 'bush', 'falsewall', 'oneway', 'statue', 'sale', 'chest', 'treasure', 'lock', 'shutter', 'crack', 'block', 'switch']);
const NO_ACTOR = new Set(['art', 'put', 'warp', 'on']);

const kindOf = (n) => n.tokens[0]?.word;
const rowsOf = (text) => text.split(/\r?\n/);
const withLines = (files, file, change) => {
  const eol = files[file].includes('\r\n') ? '\r\n' : '\n', lines = rowsOf(files[file]);
  change(lines);
  return { ...files, [file]: lines.join(eol) };
};
const quoted = (ch) => `"${ch.replace(/["\\]/g, '\\$&')}"`;

// Where the X and Y of a line are: its first two plain numbers.
function spotOf(n) {
  const kind = kindOf(n);
  if (!PLACED.has(kind) && !(kind === 'on' && n.tokens[1]?.word === 'step')) return null;
  const stop = n.tokens.findIndex((t) => t.word === '->' || t.word === 'when');
  const [x, y] = (stop < 0 ? n.tokens : n.tokens.slice(0, stop)).filter((t) => /^\d+$/.test(t.word ?? ''));
  return x && y ? { x, y } : null;
}

// Finds every room, layout and map in the scripts, and what stands in each room.
export function outline(files) {
  const rooms = new Map(), layouts = new Map(), maps = new Map();
  for (const [file, text] of Object.entries(files)) for (const node of parseTree(text, file)) {
    const kind = kindOf(node), id = node.tokens[1]?.word;
    if (kind === 'layout') layouts.set(id, { id, file, node, layout: true, things: [] });
    if (kind === 'map') maps.set(id, { id, file, node });
    if (kind !== 'room') continue;
    let actor = 0;
    const things = node.children.map((n) => {
      const spot = spotOf(n), k = kindOf(n);
      // `actor` is this line's place among the room's actors once compiled.
      return { node: n, kind: k, actor: NO_ACTOR.has(k) ? null : actor++, line: n.at.line, text: n.text, x: spot && +spot.x.word, y: spot && +spot.y.word };
    });
    rooms.set(id, { id, file, node, art: node.children.find((n) => kindOf(n) === 'art'), like: node.tokens.find((t) => t.key === 'like')?.value, things: things.filter((t) => t.x !== null) });
  }
  return { rooms, layouts, maps };
}
const find = (files, id) => { const o = outline(files), r = o.rooms.get(id) || o.layouts.get(id); if (!r) throw new Error(`There is no room called "${id}".`); return r; };

// The lines a picture's rows are on, counted from 0.
function artLines(lines, node) {
  const out = [];
  for (let i = node.at.line; out.length < node.rows.length; i++) if (lines[i].trim()) out.push(i);
  return out;
}
// The last line of a block, counted from 1.
function lastLine(lines, n) {
  if (n.rows?.length) return artLines(lines, n).at(-1) + 1;
  return n.children.length ? lastLine(lines, n.children.at(-1)) : n.at.line;
}
const pad = (room) => ' '.repeat(room.node.children[0]?.indent ?? room.node.indent + 2);

// The first and last line of a room or layout in its script.
export function linesOf(files, id) { const r = find(files, id); return [r.node.at.line, lastLine(rowsOf(files[r.file]), r.node)]; }

// ---- the ground ----
// Splits the difference between two pictures into as few rectangles as is easy.
export function patches(was, now) {
  const left = now.map((r, y) => [...r].map((ch, x) => ch !== was[y][x])), out = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (!left[y][x]) continue;
    const ch = now[y][x], fits = (a, b) => left[b]?.[a] && now[b][a] === ch;
    let w = 1, h = 1;
    while (fits(x + w, y)) w++;
    while ([...Array(w).keys()].every((i) => fits(x + i, y + h))) h++;
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) left[y + b][x + a] = false;
    out.push({ x, y, w, h, ch });
  }
  return out;
}

// Gives a room or layout a new picture. A room that copies another keeps doing so, and gets `put` lines for what differs.
export function paint(files, id, art) {
  // Options that alter a room's own picture would alter the new one too, so then the changes go in `put` lines.
  const room = find(files, id), altered = room.node.tokens.some((t) => ['flip', 'doors', 'wall'].includes(t.key)), picture = room.layout ? room.node : !altered && room.art;
  if (picture) return withLines(files, room.file, (lines) => {
    // A room can have both a picture and `put` lines. The picture then takes over from them.
    const at = artLines(lines, picture), puts = room.node.children.filter((n) => kindOf(n) === 'put');
    at.forEach((i, y) => { lines[i] = /^\s*/.exec(lines[i])[0] + art[y]; });
    for (const p of puts.reverse()) lines.splice(p.at.line - 1, 1);
  });
  // Plain `put X Y` lines are rewritten. Any with a comment, or that swap one tile for another, stay and come first.
  const mine = (n) => kindOf(n) === 'put' && n.tokens[1]?.word !== undefined && n.tokens.at(-1).end === n.text.length;
  const bare = withLines(files, room.file, (lines) => { for (const n of [...room.node.children].reverse()) if (mine(n)) lines.splice(n.at.line - 1, 1); });
  const base = compile(bare).game.rooms[id].art, after = find(bare, id);
  return withLines(bare, room.file, (lines) => {
    const kept = after.node.children.filter((n) => kindOf(n) === 'put').at(-1), indent = pad(room);
    lines.splice(kept ? kept.at.line : after.node.at.line, 0, ...patches(base, art).map((p) => `${indent}put ${p.x} ${p.y}${p.w * p.h > 1 ? ` ${p.w} ${p.h}` : ''} ${quoted(p.ch)}`));
  });
}

// The tiles touching (x, y) that are all of the same kind.
export function flood(art, x, y) {
  const ch = art[y][x], seen = new Set(), todo = [[x, y]], out = [];
  while (todo.length) {
    const [a, b] = todo.pop(), k = a + b * COLS;
    if (a < 0 || b < 0 || a >= COLS || b >= ROWS || seen.has(k) || art[b][a] !== ch) continue;
    seen.add(k); out.push([a, b]);
    todo.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]);
  }
  return out;
}

// ---- what stands in a room ----
const thingAt = (room, line) => { const t = room.things.find((o) => o.line === line); if (!t) throw new Error('That line has moved. Pick it again.'); return t; };

// Saves know a chest or door with no id by where it stands. Before one moves, this makes that its id, so they still do.
function keepName(files, room, node, spot) {
  const kind = kindOf(node), has = (key) => node.tokens.find((t) => t.key === key)?.value;
  if (has('id') || !keeps({ type: kind, once: node.tokens.some((t) => t.word === 'once'), carries: has('carries') })) return '';
  const name = `${kind}_${spot.x.word}_${spot.y.word}`;
  return ` id=${room.node.children.some((n) => n.tokens.some((t) => t.key === 'id' && t.value === name)) ? freshId(files, kind) : name}`;
}

export function move(files, id, line, x, y) {
  const room = find(files, id), { node } = thingAt(room, line), spot = spotOf(node);
  const text = node.text.slice(0, spot.x.from) + x + node.text.slice(spot.x.end, spot.y.from) + y + keepName(files, room, node, spot) + node.text.slice(spot.y.end);
  return rewrite(files, id, line, text);
}
export function rewrite(files, id, line, text) {
  const room = find(files, id), { node } = thingAt(room, line);
  return withLines(files, room.file, (lines) => { lines[line - 1] = ' '.repeat(node.indent) + text.trim(); });
}
export function remove(files, id, line) {
  const room = find(files, id), { node } = thingAt(room, line);
  return withLines(files, room.file, (lines) => lines.splice(line - 1, lastLine(lines, node) - line + 1));
}
// Adds a line at the end of the room, so saves that count its things in order still fit. Returns [files, line number].
export function add(files, id, text) {
  const room = find(files, id);
  let line;
  const next = withLines(files, room.file, (lines) => { line = lastLine(lines, room.node) + 1; lines.splice(line - 1, 0, pad(room) + text); });
  return [next, line];
}
// A name for something new that nothing in the game uses yet.
export function freshId(files, base) {
  const all = Object.values(files).join('\n');
  for (let n = 1; ; n++) if (!new RegExp(`\\b${base}${n}\\b`).test(all)) return base + n;
}
// ---- new rooms ----
// Puts a new room in a gap of a map, or just past its right or bottom edge.
export function addRoom(files, mapId, rx, ry, id, art) {
  const o = outline(files), map = o.maps.get(mapId);
  if (o.rooms.has(id) || o.layouts.has(id)) throw new Error(`There is already a room called "${id}".`);
  if (!/^[A-Za-z]\w*$/.test(id)) throw new Error('A room\'s name is made of letters, numbers and _, starting with a letter.');
  const rows = map.node.children.filter((n) => kindOf(n) === 'row');
  return withLines(files, map.file, (lines) => {
    if (ry < rows.length) {
      const n = rows[ry], cells = [...n.text.replace(/\/\/.*$/, '').matchAll(/\S+/g)].slice(1), cell = cells[rx], end = cells.at(-1).index + cells.at(-1)[0].length;
      const text = cell ? n.text.slice(0, cell.index) + id + n.text.slice(cell.index + cell[0].length)
        : n.text.slice(0, end) + ' -'.repeat(rx - cells.length) + ' ' + id + n.text.slice(end);
      lines[n.at.line - 1] = ' '.repeat(n.indent) + text;
    } else lines.splice(lastLine(lines, rows.at(-1)), 0, ' '.repeat(rows[0].indent) + ['row', ...Array(rx).fill('-'), id].join(' '));
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    lines.push('', `room ${id}`, '  art', ...art.map((r) => '    ' + r), '');
  });
}

// A plain picture for a new room: walls round the outside, with its edges matching the rooms beside it.
export function plainRoom(game, map, rx, ry) {
  const at = (x, y) => { const id = map.rooms[y]?.[x]; return id && game.rooms[id].art; };
  const beside = { up: at(rx, ry - 1), down: at(rx, ry + 1), left: at(rx - 1, ry), right: at(rx + 1, ry) };
  const near = Object.values(beside).filter(Boolean), all = near.length ? near : map.rooms.flat().filter(Boolean).map((id) => game.rooms[id].art);
  const most = (chars, solid) => {
    const n = {};
    for (const ch of chars) if (!!game.tiles[ch].solid === solid && !game.tiles[ch].water) n[ch] = (n[ch] || 0) + 1;
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  };
  const floor = most(all.map((a) => a.join('')).join(''), false) || Object.keys(game.tiles).find((ch) => !game.tiles[ch].solid);
  const wall = most(all.map((a) => a[0] + a[11] + a.map((r) => r[0] + r[15]).join('')).join(''), true) || Object.keys(game.tiles).find((ch) => game.tiles[ch].solid);
  const art = [...Array(ROWS).keys()].map((y) => [...Array(COLS).keys()].map((x) => (x && y && x < COLS - 1 && y < ROWS - 1 ? floor : wall)));
  // Corners belong to two edges, so an opening there is left to whoever draws the room.
  for (let y = 1; y < ROWS - 1; y++) { if (beside.left) art[y][0] = beside.left[y][COLS - 1]; if (beside.right) art[y][COLS - 1] = beside.right[y][0]; }
  for (let x = 1; x < COLS - 1; x++) { if (beside.up) art[0][x] = beside.up[ROWS - 1][x]; if (beside.down) art[ROWS - 1][x] = beside.down[0][x]; }
  return art.map((r) => r.join(''));
}

// The open tile nearest the middle of a picture, away from anything in `taken`.
export function openSpot(game, art, taken = []) {
  const all = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (!game.tiles[art[y][x]].solid && !game.tiles[art[y][x]].water && !taken.some((t) => Math.abs(t.x - x) < 2 && Math.abs(t.y - y) < 2)) all.push({ x, y });
  const far = (p) => Math.hypot(p.x - 7.5, (p.y - 6.5) * 1.2);
  return all.sort((a, b) => far(a) - far(b))[0] || (taken.length ? openSpot(game, art) : null);
}
