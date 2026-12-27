// Plays a game on the real engine without a browser: the real compiler, rooms, hero, enemies, menus and saves.
// Only three things are pretend: the canvas, the speaker, and where saves are kept.
//
//   const t = await play({ files, seed: 7, start: { room: 'throne', x: 7, y: 9, hp: 2, items: { sword: 1 } } });
//   t.hold('up'); await t.step(30); t.let('up'); await t.tap('a');
//   t.w.state.hp; t.actor('enemy:gloopking'); await t.reload();
//
// Without `start`, it begins at the title screen. Everything done to the game goes through hold, let, tap and reload, so
// t.recording() holds all it takes to play it again, and replay() says on which step it first went another way.
// Look at anything in `t.w`, but don't change it, or the replay won't match.
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { compile } from '../../quest/compile.js';
import { VERSION } from '../../quest/version.js';
import { Engine } from '../../engine/engine.js';
import { addScreens } from '../../engine/screens.js';
import { newState, upgrade, SaveSlot } from '../../engine/state.js';
import { seedLuck, luckAt } from '../../engine/luck.js';
import { actorTypes } from '../../engine/registry.js';

const settle = () => new Promise((done) => { setImmediate(done); });
const copy = (v) => JSON.parse(JSON.stringify(v));

// ---- a page with nothing on it ----
const canvas = () => {
  const c = { width: 0, height: 0 }, ctx = { canvas: c };
  for (const f of ['fillRect', 'clearRect', 'drawImage', 'save', 'restore', 'translate', 'scale']) ctx[f] = () => {};
  c.getContext = () => ctx;
  return c;
};
function openPage(game, slot) {
  const e = new Engine(canvas(), game);
  for (const f of ['play', 'effect', 'stop', 'rain', 'thunder', 'puff', 'unlock']) e.audio[f] = () => {};
  e.gfx.make = canvas;
  e.input.pollGamepad = () => {};
  addScreens(e, game, slot);
  return e;
}

// ---- what is going on, as plain data ----
// Everything that decides what happens next. Links between actors become their places in the list.
export function snapshot(t) {
  const { e, w, types } = t, ids = new Map();
  if (w) { ids.set(w.player, '#hero'); w.actors.forEach((a, i) => ids.set(a, `#${i}`)); }
  const plain = (v, key, deep = 0) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
    if (typeof v === 'function' || v === undefined) return undefined;
    if (v === null || typeof v !== 'object') return v;
    if (deep && ids.has(v)) return ids.get(v);
    if (deep > 6 || v === w || v === e || v === t.game) return undefined;
    if (v instanceof Set || Array.isArray(v)) return [...v].map((x) => plain(x, '', deep + 1) ?? null);
    if (v instanceof Map) return plain(Object.fromEntries(v), key, deep);
    // Something that was here a moment ago and that another thing still remembers.
    if (deep && v.type && 'maxHp' in v) return `#gone ${v.type}`;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x, k, deep + 1)]).filter(([, x]) => x !== undefined));
  };
  const own = (a) => { const type = types[a.type]; return plain(Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== type[k]))); };
  const s = {
    luck: luckAt(), fade: e.fadeLevel, dev: e.dev,
    screens: e.scenes.map((x) => (x === w ? 'world' : plain({ is: x.constructor.name, name: x.name, lines: x.lines, page: x.page, shown: x.shown, items: x.items?.map((i) => i.label), at: x.i, t: x.t, answer: x.answer, typed: x.typed }))),
  };
  if (!w) return s;
  const { world, holding, ...hero } = w.player;
  return Object.assign(s, {
    map: w.mapId, room: w.room?.id, state: plain(w.state), hero: { ...plain(hero), holding: holding?.id },
    actors: w.actors.map(own), pending: w.pending.map((p) => p.id), queue: w.queue.length, late: w.late.map(([, id]) => id),
    ...plain({ busy: w.busy, cut: w.cut, shake: w.shake, freeze: w.freeze, lit: w.lit, used: w.used, maze: w.maze, loops: w.loops, born: w.born, fallen: w.fallen, trail: w.trail, slide: w.slide?.n, warpArmed: w.warpArmed, hadEnemies: w.hadEnemies, pets: w.pets.trail }),
  });
}
// The first few things that differ between two snapshots.
export function differences(a, b, most = 5) {
  const out = [];
  const walk = (x, y, at) => {
    if (out.length >= most || x === y) return;
    if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], at ? `${at}.${k}` : k); return; }
    out.push(`${at}: ${JSON.stringify(x)} then ${JSON.stringify(y)}`);
  };
  walk(a, b, '');
  return out;
}
// A short stand-in for a snapshot, so a recording of thousands of steps stays small.
export function digest(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

// ---- playing ----
// `record: false` keeps no recording, for runs too long to hold one.
export async function play({ files, extra = '', seed = 1, start = null, draw = false, keep = true, record = true }) {
  const { game } = compile(extra ? { ...files, 'main.quest': `${files['main.quest']}\n${extra}` } : files);
  game.install();
  const types = { ...actorTypes };
  const kept = new Map(), slot = new SaveSlot('test', { read: (k) => (kept.has(k) ? JSON.parse(kept.get(k)) : null), write: (k, v) => { kept.set(k, JSON.stringify(v)); return true; } });
  const inputs = [], digests = [], frames = [];
  let luck = seed;
  const act = async (what) => {
    if (record) inputs.push([t.frame, what]);
    if (what === 'reload') { t.held.clear(); seedLuck(luck); t.e = openPage(game, slot); game.title_(); await settle(); luck = luckAt(); seedLuck(null); return; }
    const b = what.slice(0, -1);
    if (what.endsWith('+')) { t.held.add(b); t.e.input.press(b, 'test'); } else { t.held.delete(b); t.e.input.release(b, 'test'); }
  };
  const t = {
    game, slot, types, frame: 0, held: new Set(), e: null,
    // The world, also while something else is on top of it. Undefined at the title.
    get w() { return t.e.scenes.find((s) => s.player); },
    get top() { return t.e.top; },
    hold: (b) => { if (!t.held.has(b)) act(`${b}+`); },
    let: (b) => { if (t.held.has(b)) act(`${b}-`); },
    letAll() { for (const b of [...t.held]) t.let(b); },
    async tap(b, n = 1) { t.hold(b); await t.step(1); t.let(b); if (n > 1) await t.step(n - 1); },
    async step(n = 1) {
      while (n-- > 0) {
        seedLuck(luck); Object.assign(actorTypes, types); // two games in one test have luck and enemies of their own
        t.e.step(); await settle();
        luck = luckAt();
        if (draw) t.e.draw();
        t.frame++;
        if (!record) continue;
        const text = JSON.stringify(t.snapshot());
        digests.push(digest(text)); if (keep) frames.push(text);
      }
      seedLuck(null);
    },
    // Closes the page and opens it again. Only what was saved is left.
    reload: () => act('reload'),
    // Does what a recording says, from its first step to its last.
    async follow(rec, each) {
      const todo = [...rec.inputs];
      for (;;) {
        while (todo.length && todo[0][0] === t.frame) await act(todo.shift()[1]);
        if (t.frame >= rec.steps) return true;
        await t.step();
        if (each && !each()) return false;
      }
    },
    snapshot: () => { const was = luckAt(); seedLuck(luck); const s = snapshot(t); seedLuck(was); return s; },
    recording: () => ({ engine: VERSION, game: game.title, extra, seed, start, steps: t.frame, inputs: copy(inputs), digests: [...digests] }),
    frames,
    actor: (type) => t.w.actors.find((a) => a.type === type && !a.dead),
    tagged: (id) => t.w.actors.find((a) => a.tag === id && !a.dead),
    // Whether the hero can move.
    get free() { const { w, e } = t; return !!w && e.top === w && !w.busy && !w.queue.length && !w.slide && !e.fading && !e.fadeLevel && w.state.hp > 0; },
    async until(test, most = 3000, what = 'what the test waited for') {
      for (let i = 0; i < most; i++) { if (test()) return; await t.step(); }
      throw new Error(`After ${most} steps, ${what} still hadn't happened.`);
    },
    // Waits for a list to pick from, such as "Carry on" after a fall.
    menu: () => t.until(() => t.top.items && !t.e.fading && !t.e.fadeLevel, 600, 'a list to pick from'),
    // Whether the story is over and "The End" is up.
    get ended() { return !!game.ended; },
    // Presses A to get through whatever is said, until the hero can move or the game ends.
    async talk(most = 4000) {
      t.letAll();
      for (let i = 0; i < most; i++) { if (i > 1 && (t.free || t.ended)) return; if (t.e.top !== t.w && i % 3 === 0) await t.tap('a'); else await t.step(); }
      throw new Error(`Nobody stopped talking in ${most} steps.`);
    },
  };
  seedLuck(luck);
  t.e = openPage(game, slot);
  if (start) {
    const { room, x, y, dir = 'up', ...rest } = start, at = { ...game.spots[room], x, y, dir };
    if (!game.spots[room]) throw new Error(`No room is called "${room}".`);
    game.play(upgrade(copy({ ...newState(at), ...rest })));
  } else game.title_();
  await settle();
  luck = luckAt();
  seedLuck(null);
  return t;
}

// Plays a recording again. Says whether it went the same way, and if not, on which step it first didn't and how.
export async function replay(rec, files, before = null) {
  const t = await play({ files, extra: rec.extra, seed: rec.seed, start: rec.start, keep: false });
  let now = null;
  const same = await t.follow(rec, () => { if (rec.digests[t.frame - 1] === digest(now = JSON.stringify(t.snapshot()))) return true; return false; });
  if (same) return { same, step: null, what: [], t };
  return { same, step: t.frame, what: before?.[t.frame - 1] ? differences(JSON.parse(before[t.frame - 1]), JSON.parse(now)) : [], t };
}

// Inputs in one line: "12 left+" means left went down just before step 13.
export const readable = (inputs) => inputs.map(([n, what]) => `${n} ${what}`).join(', ');

// ---- tests ----
// A test that plays, then plays its own recording again to be sure the same seed and buttons give the same game.
// If it fails, the message holds the seed and the buttons, and the whole recording is kept for `npm run replay`.
export function playTest(name, options, body) {
  test(name, async () => {
    const t = await play(options);
    let failed = null;
    try { await body(t); } catch (e) { failed = e; }
    const rec = t.recording(), again = await replay(rec, options.files, t.frames);
    if (!failed && again.same) return;
    failed ||= new Error('The same seed and buttons gave a different game.');
    const file = await keepRecording(name, { ...rec, files: options.files }), { w } = t;
    failed.message += [
      '', `Seed ${rec.seed}, after ${rec.steps} steps${w ? `, in ${w.room.id} at ${(w.player.x / 16).toFixed(1)} ${(w.player.y / 16).toFixed(1)} with ${w.state.hp} of ${w.state.maxHp} half hearts` : ''}.`,
      again.same ? 'Played again, it goes the same way.' : `Played again, it first differs on step ${again.step}: ${again.what.join('; ')}`,
      `Buttons: ${readable(rec.inputs).slice(-1500) || 'none'}`, `Recording: npm run replay -- ${file}`,
    ].join('\n');
    throw failed;
  });
}
async function keepRecording(name, rec) {
  const folder = new URL('../../dist/replays/', import.meta.url), file = `${name.replace(/\W+/g, '-').slice(0, 60)}.json`;
  await mkdir(folder, { recursive: true });
  await writeFile(new URL(file, folder), JSON.stringify(rec));
  return `dist/replays/${file}`;
}
