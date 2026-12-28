// Keeps packages and progress in a folder on the server, as plain files:
//   games/GAME.qpkg          each package someone opened
//   saves/PLAYER/GAME.json   how far each player is in each game, which browser sent it, and which saves it carries on from
// Every reading and writing step is done in one go, so two browsers can't trip over each other.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPack } from '../quest/pack.js';

const MB = 1024 * 1024;
class Refused extends Error { constructor(code, text) { super(text); this.code = code; } }

// Names can hold anything, so they are escaped until they are safe as file names. A dot could mean another folder.
function toFile(name) {
  let safe = '';
  try { safe = encodeURIComponent(name || '').replaceAll('.', '%2E'); } catch { /* half a character */ }
  if (!safe || safe.length > 240) throw new Refused(400, 'That name is missing or too long.');
  return safe;
}
const fromFile = (file) => { try { return decodeURIComponent(file); } catch { return file; } };
const mark = (bytes) => createHash('sha1').update(bytes).digest('hex');

async function bodyOf(req, max) {
  const parts = [];
  let size = 0;
  for await (const p of req) { if ((size += p.length) > max) throw new Refused(413, 'That is too big.'); parts.push(p); }
  return Buffer.concat(parts);
}

export function openStore(folder) {
  const games = join(folder, 'games'), saves = join(folder, 'saves');
  mkdirSync(games, { recursive: true }); mkdirSync(saves, { recursive: true });

  const load = (path) => { try { return readFileSync(path); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
  // Written beside the old file and then swapped in, so a power cut never leaves half a file.
  const keep = (path, bytes) => { writeFileSync(path + '.new', bytes); renameSync(path + '.new', path); };
  const named = (dir, end) => readdirSync(dir).filter((f) => f.endsWith(end)).map((f) => [fromFile(f.slice(0, -end.length)), join(dir, f)]);
  const readSave = (path) => {
    const bytes = load(path);
    if (!bytes) return null;
    try { const saved = JSON.parse(bytes); return { rev: mark(bytes), by: saved.by, mark: saved.mark, trail: saved.trail, state: saved.state }; } catch { return null; }
  };

  const does = {
    'GET store': () => ({
      games: named(games, '.qpkg').map(([id, path]) => ({ id, rev: mark(load(path)) })),
      players: readdirSync(saves, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => fromFile(d.name)).sort((a, b) => a.localeCompare(b)),
    }),
    'GET game': (q) => load(join(games, toFile(q.get('id')) + '.qpkg')) || new Refused(404, 'That game isn\'t here.'),
    async 'PUT game'(q, req) {
      const path = join(games, toFile(q.get('id')) + '.qpkg'), bytes = await bodyOf(req, 20 * MB);
      try { await readPack(bytes); } catch (e) { throw new Refused(400, e.message); }
      keep(path, bytes);
      return { rev: mark(bytes) };
    },
    'DELETE game'(q) { rmSync(join(games, toFile(q.get('id')) + '.qpkg'), { force: true }); return {}; },
    'PUT player'(q) { mkdirSync(join(saves, toFile(q.get('player'))), { recursive: true }); return {}; },
    'GET saves'(q) {
      const dir = join(saves, toFile(q.get('player')));
      if (!existsSync(dir)) return {};
      return Object.fromEntries(named(dir, '.json').map(([id, path]) => [id, readSave(path)]).filter(([, s]) => s));
    },
    // `base` is the save this one carries on from, and `trail` the marks of those before it. If the one here is neither, somebody
    // got ahead, and it is sent back instead of being written over. That may be the same browser: one with full storage can come
    // back with an older save than it sent. Pages from before engine 1.0.2 send no marks, and go by which browser it was.
    async 'PUT save'(q, req) {
      const dir = join(saves, toFile(q.get('player'))), path = join(dir, toFile(q.get('id')) + '.json');
      let sent;
      try { sent = JSON.parse(await bodyOf(req, 4 * MB)); } catch (e) { throw e.code ? e : new Refused(400, 'That isn\'t a save.'); }
      if (!sent?.by || !sent.state?.at || !sent.state.version || (sent.trail && !Array.isArray(sent.trail))) throw new Refused(400, 'That isn\'t a save.');
      const now = readSave(path);
      const after = sent.trail && now?.mark ? sent.mark === now.mark || sent.trail.includes(now.mark) : now?.by === sent.by;
      if (now && now.rev !== sent.base && !after) return Object.assign(new Refused(409, 'Another browser saved since.'), { now });
      const bytes = Buffer.from(JSON.stringify({ by: sent.by, mark: sent.mark, trail: sent.trail, state: sent.state }));
      mkdirSync(dir, { recursive: true });
      keep(path, bytes);
      return { rev: mark(bytes) };
    },
  };

  // Answers a request for api/WHAT.
  return async (req, res, url) => {
    const reply = (code, body) => {
      const raw = Buffer.isBuffer(body);
      res.writeHead(code, { 'content-type': raw ? 'application/octet-stream' : 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(raw ? body : JSON.stringify(body));
    };
    try {
      const act = does[`${req.method} ${url.pathname.slice('/api/'.length)}`];
      const out = act ? await act(url.searchParams, req) : new Refused(404, 'Not found');
      if (out instanceof Error) throw out;
      reply(200, out);
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      reply(e instanceof Refused ? e.code : 500, e.now || { error: e instanceof Refused ? e.message : 'The server could not read or write its files.' });
    }
  };
}
