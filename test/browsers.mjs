// Plays the page in a real browser, through the WebDriver every browser has: chromedriver, geckodriver, safaridriver
// or WebKitWebDriver. Start the driver, then: node test/browsers.mjs http://localhost:PORT
// CAPS adds to what the browser is asked for, as JSON, such as CAPS='{"moz:firefoxOptions":{"args":["-headless"]}}'.
//
// Needs `npm run build` first, for the single file. Prints a line for each check, and for each speed it measures.
// It drives real keys, a pointer, real storage and a real server. Only the gamepad is pretend.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameFiles } from '../scripts/files.mjs';
import { writePack } from '../quest/pack.js';

const driver = process.argv[2], root = fileURLToPath(new URL('../', import.meta.url));
if (!driver) { console.error('Start a browser\'s driver, and say where it is: node test/browsers.mjs http://localhost:4444'); process.exit(1); }
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const KEY = { Enter: '\uE006', NumpadEnter: '\uE007', Numpad1: '\uE01B', Numpad6: '\uE020', Numpad8: '\uE022', Numpad9: '\uE023', ArrowUp: '\uE013', ArrowDown: '\uE015', ArrowLeft: '\uE012', ArrowRight: '\uE014' };

// ---- a browser ----
async function call(method, path, body) {
  const r = await fetch(driver.replace(/\/$/, '') + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }), { value } = await r.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message.split('\n')[0]}`);
  return value;
}
async function browser() {
  const made = await call('POST', '/session', { capabilities: { alwaysMatch: { ...JSON.parse(process.env.CAPS || '{}') } } }), at = `/session/${made.sessionId}`;
  const b = {
    name: `${made.capabilities.browserName} ${made.capabilities.browserVersion}, ${made.capabilities.platformName}`,
    go: (url) => call('POST', `${at}/url`, { url }),
    // Firefox runs a driver's scripts beside the page, not in it, so this hands them over to the page as text.
    run: async (f, ...args) => JSON.parse(await call('POST', `${at}/execute/sync`, { script: 'return window.eval(arguments[0])', args: [`JSON.stringify((${f}).apply(null, ${JSON.stringify(args)}) ?? null)`] })),
    find: async (css) => Object.values(await call('POST', `${at}/element`, { using: 'css selector', value: css }))[0],
    click: async (css) => call('POST', `${at}/element/${await b.find(css)}/click`, {}),
    type: async (css, text) => call('POST', `${at}/element/${await b.find(css)}/value`, { text }),
    act: (actions) => call('POST', `${at}/actions`, { actions }),
    key: (k, ms = 60) => b.act([{ type: 'key', id: 'keys', actions: [{ type: 'keyDown', value: KEY[k] || k }, { type: 'pause', duration: ms }, { type: 'keyUp', value: KEY[k] || k }] }]),
    // Presses a point on the page, `dx` and `dy` pixels from the middle of an element.
    async press(css, ms = 60, dx = 0, dy = 0, pointerType = 'touch') {
      const spot = await b.run((q, x, y) => { const e = document.querySelector(q); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [Math.round(r.x + r.width / 2 + x), Math.round(r.y + r.height / 2 + y)]; }, css, dx, dy);
      await b.act([{ type: 'pointer', id: pointerType, parameters: { pointerType }, actions: [{ type: 'pointerMove', duration: 0, x: spot[0], y: spot[1] }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: ms }, { type: 'pointerUp', button: 0 }] }]);
    },
    tab: async () => { const { handle } = await call('POST', `${at}/window/new`, { type: 'tab' }), was = await call('GET', `${at}/window`); await call('POST', `${at}/window`, { handle }); return was; },
    back: async (handle) => { await call('DELETE', `${at}/window`); await call('POST', `${at}/window`, { handle }); },
    until: async (f, what, ...args) => { for (let i = 0; i < 100; i++) { if (await b.run(f, ...args)) return; await sleep(100); } throw new Error(`Waited 10 seconds for ${what}.`); },
    quit: () => call('DELETE', at),
  };
  return b;
}

// ---- the page ----
const ready = (b) => b.until(() => !!globalThis.quest?.engine.scenes.length && !document.querySelector('dialog[open]'), 'the game to start');
const state = (b) => b.run(() => { const { engine: e, game } = globalThis.quest, w = game.world(); return { top: e.top === w ? 'world' : e.top.page || (e.top.items ? 'menu' : e.top.constructor.name), note: e.top.note, room: w?.room.id, x: w?.player.x, y: w?.player.y, frames: w?.state.frames, frame: e.frame, held: Object.values(e.input.sources).some((s) => s.size), sound: e.audio.ctx?.state, clock: e.audio.ctx?.currentTime, title: game.title, scenes: e.scenes.length }; });
// Gets through whatever is being said, until the hero can walk.
async function walk(b, press = () => b.key('z')) {
  for (let i = 0, still = 0; i < 120; i++) {
    const free = await b.run(() => { const { engine: e, game } = globalThis.quest, w = game.world(); return !!w && e.top === w && !w.busy && !w.queue.length && !e.fading && !e.fadeLevel; });
    // A room's opening words come a moment after the hero is free.
    still = free ? still + 1 : 0;
    if (still > 5) return;
    if (!free) await press();
    await sleep(60);
  }
  throw new Error(`Still not walking: ${JSON.stringify(await state(b))}`);
}
// Waits for the sound to run. A browser may need a moment to open the speakers.
async function sounds(b) {
  const from = Date.now();
  await b.until(() => globalThis.quest.engine.audio.ctx?.state === 'running', 'the sound');
  return Date.now() - from > 400 ? `the sound took ${((Date.now() - from) / 1000).toFixed(1)} seconds` : '';
}
const equal = (a, b, what) => { if (a !== b) throw new Error(`${what}: ${a}, not ${b}`); };
const ok = (v, what) => { if (!v) throw new Error(what); };

let bad = 0, open = 0;
class Unsure extends Error {} // what was to be checked never came up, so it neither passed nor failed
async function check(name, act) {
  try { const said = await act(); console.log(`✔ ${name}${said ? `: ${said}` : ''}`); } catch (e) { if (e instanceof Unsure) { open++; console.log(`? ${name}: inconclusive. ${e.message}`); return; } bad++; console.log(`✖ ${name}: ${e.message}`); }
}
async function serve(port, data) {
  const p = spawn(process.execPath, [join(root, 'scripts/serve.mjs'), String(port)], { env: { ...process.env, ...(data ? { DATA: data } : {}) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((done) => { p.stdout.once('data', done); });
  return { stop: () => new Promise((done) => { p.once('exit', done); p.kill(); }) };
}

const PORT = +(process.env.PORT || 8123), home = `http://localhost:${PORT}/`, shared = `http://localhost:${PORT + 1}/`;
const box = await mkdtemp(join(tmpdir(), 'quest-')), data = join(box, 'data');
const plain = await serve(PORT);
let b = null, keeper = null;
try {
  b = await browser();
  console.log(b.name);
  await b.go(home);
  await check('starts from a server', async () => { await ready(b); equal((await state(b)).title, 'Lantern Hollow', 'title'); });
  await check('keyboard: starts, walks and stops', async () => {
    await b.key('Enter'); await walk(b);
    const was = await state(b);
    await b.key('ArrowRight', 300); await sleep(80);
    const now = await state(b); await sleep(200);
    ok(now.x > was.x + 8, `walked ${now.x - was.x} pixels`); equal((await state(b)).x, now.x, 'where it stopped'); equal(now.held, false, 'keys held');
  });
  for (const enter of ['Enter', 'NumpadEnter']) await check(`keyboard, ${enter}: starts, pauses, sends in a code, and presses a button, once each`, async () => {
    const top = async () => (await state(b)).top;
    await b.go(home + '?game=workshop'); await ready(b);
    await b.run(() => { globalThis.codes = []; addEventListener('keydown', (e) => globalThis.codes.push(e.code), true); });
    await sleep(300); await b.key(enter); await walk(b);
    await b.key(enter, 700); await sleep(100); equal(await top(), 'items', 'after holding it'); await b.key(enter); await sleep(100); equal(await top(), 'world', 'after another press');
    await b.run(() => { const { game } = globalThis.quest; game.world().load({ ...game.spots.office, x: 14, y: 5, dir: 'up' }); }); await sleep(300); await walk(b);
    await b.key('ArrowUp', 100); await b.key('z'); await b.until(() => !!globalThis.quest.engine.top.typing, 'the keypad');
    for (const n of [1, 9, 8, 6]) await b.key(`Numpad${n}`);
    await b.key(enter); await sleep(400); equal(await b.run(() => globalThis.quest.game.world().state.vars.door_open), 1, 'the door'); ok(await top() !== 'items', 'it paused as well'); await walk(b);
    await b.run(() => { document.querySelector('#sound').focus(); }); const was = await b.run(() => globalThis.quest.engine.audio.muted);
    await b.key(enter); await sleep(150); equal(await b.run(() => globalThis.quest.engine.audio.muted), !was, 'muted, by the button'); equal(await top(), 'world', 'after pressing a button'); await b.key(enter);
    const seen = await b.run(() => [...new Set(globalThis.codes.filter((c) => c.endsWith('Enter')))].join()); if (seen !== enter) throw new Unsure(`The driver sent ${seen}.`);
  });
  await check('sound: starts on the first press, and time runs', async () => {
    const took = await sounds(b), was = await state(b); await sleep(300); const now = await state(b);
    ok(now.clock > was.clock, 'the sound clock stands still');
    await b.click('#sound'); const off = await b.run(() => globalThis.quest.engine.audio.muted); await b.click('#sound');
    equal(off, true, 'muted');
    return took;
  });
  for (const kind of ['touch', 'mouse']) await check(`${kind}: A starts the game, and the pad walks and stops`, async () => {
    await b.go(home); await ready(b); await sleep(300);
    await b.run(() => { document.querySelector('#pads').style.display = 'flex'; }); // it only shows by itself on a touch screen
    await b.press('[data-btn=a]', 80, 0, 0, kind); await walk(b, () => b.press('[data-btn=a]', 60, 0, 0, kind));
    const was = await state(b);
    await b.press('#dpad', 300, 40, 0, kind); await sleep(80);
    const now = await state(b);
    ok(now.x > was.x + 8, `walked ${now.x - was.x} pixels`); equal(now.held, false, 'buttons held');
  });
  await check('touch: a thumb just past the edge of the pad still walks, and Start beside it still pauses', async () => {
    const at = await state(b);
    await b.press('#dpad', 300, -80, 0); await sleep(80);
    const then = await state(b);
    if (then.x >= at.x) throw new Error(`the hero didn't walk: ${at.x}, then ${then.x}`);
    equal(then.held, false, 'still held');
    await b.press('.start', 80); await sleep(300); equal((await state(b)).top === 'world', false, 'still playing');
    await b.press('.start', 80); await sleep(300); equal((await state(b)).top, 'world', 'after Start again');
  });
  await check('gamepad (pretend): walks, stops, and lets go when unplugged', async () => {
    await b.run(() => { const none = { pressed: false }; globalThis.fake = { buttons: Array(17).fill(none), axes: [-1, 0] }; Object.defineProperty(navigator, 'getGamepads', { value: () => [globalThis.fake], configurable: true }); });
    const was = await state(b); await sleep(300); const now = await state(b);
    ok(now.x < was.x - 8, `walked ${now.x - was.x} pixels`); equal(now.held, true, 'held');
    await b.run(() => { globalThis.fake = null; }); await sleep(100); equal((await state(b)).held, false, 'held after unplugging');
  });
  await check('saves, and carries on after closing the page', async () => {
    await b.key('Enter'); await b.until(() => globalThis.quest.engine.top.page === 'items', 'the pause screen');
    await b.key('z'); await b.until(() => globalThis.quest.engine.top.note === 'Saved', 'the save');
    const was = await state(b);
    await b.go('about:blank'); await b.go(home); await ready(b); await sleep(300); await b.key('Enter'); await walk(b);
    const now = await state(b); equal(now.room, was.room, 'room'); ok(now.frames >= was.frames, 'the time played went back');
  });
  await check('another tab in front: stops, then carries on with nothing stuck', async () => {
    // Notes the game's own time as the page goes out of sight, all along while it is, and as it comes back.
    await b.run(() => {
      const now = () => { const { engine, game } = globalThis.quest; return { at: performance.now(), frame: engine.frame, played: game.world().state.frames, hp: game.world().state.hp }; };
      globalThis.sight = [];
      document.addEventListener('visibilitychange', () => { globalThis.sight.push({ hidden: document.hidden, ...now() }); });
      setInterval(() => { if (document.hidden) globalThis.sight.push({ hidden: true, ...now() }); }, 100);
    });
    await b.act([{ type: 'key', id: 'keys', actions: [{ type: 'keyDown', value: KEY.ArrowLeft }] }]);
    const was = await b.tab(); await sleep(1500); await b.back(was); await sleep(300);
    const now = await state(b); await sleep(300); const later = await state(b);
    ok(later.frame > now.frame, 'the game stands still');
    await b.act([{ type: 'key', id: 'keys', actions: [{ type: 'keyUp', value: KEY.ArrowLeft }] }]); await sleep(100);
    equal((await state(b)).held, false, 'keys held');
    const sight = await b.run(() => globalThis.sight), from = sight.find((s) => s.hidden), to = sight.findLast((s) => !s.hidden);
    if (!from || !to) throw new Unsure('It carried on, but this browser never told the page it was hidden, so whether it stopped is not known.');
    const away = to.at - from.at, ran = to.frame - from.frame;
    ok(away > 1000, `only hidden for ${Math.round(away)} ms`);
    ok(ran <= 2, `the game went on for ${ran} steps while hidden`); ok(to.played - from.played <= 2, 'time was played while hidden'); equal(to.hp, from.hp, 'health');
    const took = await sounds(b);
    return `${ran} steps in ${(away / 1000).toFixed(1)} seconds out of sight${took ? `, and ${took}` : ''}`;
  });
  const files = await gameFiles('workshop'), pack = join(box, 'visitor.qpkg');
  files['main.quest'] = files['main.quest'].replace(/^game ".*?"/m, 'game "The Visitor"');
  await writeFile(pack, await writePack(files));
  await check('opens a package, and keeps it', async () => {
    await b.click('#shelf-open'); await b.until(() => document.querySelectorAll('#games li').length > 1, 'the list of games');
    await b.type('#packs', pack); await b.until(() => [...document.querySelectorAll('#question button')].some((e) => /without saving/.test(e.textContent)) || globalThis.quest.game.title === 'The Visitor', 'the package');
    await b.run(() => { [...document.querySelectorAll('#question button')].find((e) => /without saving/.test(e.textContent))?.click(); });
    await b.until(() => globalThis.quest.game.title === 'The Visitor', 'the package to play');
    await b.go(home); await ready(b); equal((await state(b)).title, 'The Visitor', 'title after opening the page again');
  });
  await check('saves a package that is the same as the one opened', async () => {
    // Reads what the button hands over, since each browser puts files somewhere else.
    const made = await b.run(() => { const was = URL.createObjectURL; URL.createObjectURL = (x) => { globalThis.handed = x; return was.call(URL, x); }; document.querySelector('#shelf-open').click(); return true; });
    ok(made); await b.until(() => !!document.querySelector('[aria-label="Save as .qpkg: The Visitor"]'), 'the list');
    await b.click('[aria-label="Save as .qpkg: The Visitor"]'); await b.until(() => !!globalThis.handed, 'the file');
    await b.run(() => { globalThis.handed.arrayBuffer().then((x) => { globalThis.bytes = [...new Uint8Array(x)]; }); }); await b.until(() => !!globalThis.bytes, 'its bytes');
    const { readPack } = await import('../quest/pack.js'), back = await readPack(new Uint8Array(await b.run(() => globalThis.bytes)));
    equal(JSON.stringify(Object.entries(back).sort()), JSON.stringify(Object.entries(files).sort()), 'files'); await b.click('#shelf-close');
  });
  await check('full storage: says it could not save, keeps the old save, and plays on', async () => {
    await b.go(home); await ready(b); await sleep(300); await b.key('Enter'); await walk(b);
    await b.key('Enter'); await b.key('z'); await b.until(() => globalThis.quest.engine.top.note === 'Saved', 'the first save'); await b.key('Enter');
    const was = await b.run(() => { const k = 'quest-save:The Visitor', s = localStorage.getItem(k); let n = 1 << 20, i = 0; while (n) { try { localStorage.setItem('filler' + i, 'x'.repeat(n)); i++; } catch { n >>= 1; } } globalThis.quest.game.world().state.vars.filler = 'x'.repeat(5000); return s; });
    await sleep(200); await b.key('Enter'); await b.key('z'); await b.until(() => globalThis.quest.engine.top.note === 'Could not save', 'the warning');
    equal(await b.run(() => localStorage.getItem('quest-save:The Visitor')), was, 'the old save'); await b.key('Enter'); await sleep(100);
    equal((await state(b)).top, 'world', 'top');
    await b.run(() => { Object.keys(localStorage).filter((k) => k.startsWith('filler')).forEach((k) => localStorage.removeItem(k)); });
  });
  await check('the single file plays from the disk, and saves there', async () => {
    const url = new URL('../dist/game.html', import.meta.url).href;
    await b.go(url); await ready(b); await sleep(300); await b.key('Enter'); await walk(b);
    await b.key('Enter'); await b.key('z'); await b.until(() => globalThis.quest.engine.top.note === 'Saved', 'the save');
    await b.go(url); await ready(b); ok(await b.run(() => globalThis.quest.engine.top.items?.[0].label === 'Continue'), 'there is nothing to continue');
  });
  await check('server: a lost connection loses nothing, and another browser carries on', async () => {
    keeper = await serve(PORT + 1, data);
    const join_ = async (name) => { await b.go(shared); await b.until(() => !!document.querySelector('#typed'), 'the question who is playing'); await b.type('#typed', name); await b.click('#question form button'); await ready(b); await sleep(300); };
    const save = async () => { await b.key('Enter'); await b.until(() => !!globalThis.quest.engine.top.page, 'the pause screen'); await b.key('z'); await b.until(() => globalThis.quest.engine.top.note === 'Saved', 'the save'); await b.key('Enter'); await sleep(100); };
    const there = async () => JSON.parse(await readFile(join(data, 'saves/Tester', (await readdir(join(data, 'saves/Tester'))).find((f) => f.endsWith('.json'))), 'utf8')).state;
    await join_('Tester'); await b.key('Enter'); await walk(b); await save(); await sleep(500);
    const one = await there();
    await keeper.stop(); await sleep(300); await save();
    await b.until(() => !document.querySelector('#trouble').hidden, 'the note that the server is away');
    equal((await there()).frames, one.frames, 'the server\'s copy');
    keeper = await serve(PORT + 1, data);
    for (let i = 0; i < 140 && !await b.run(() => document.querySelector('#trouble').hidden); i++) await sleep(100);
    const two = await there(); ok(two.frames > one.frames, 'the later save never arrived');
    await b.quit(); b = await browser();
    await join_('Tester'); await b.key('Enter'); await walk(b); ok((await state(b)).frames >= two.frames, 'the other browser started over');
  });
  await check('server and full storage: only says saved once the server has it, and warns while it doesn\'t', async () => {
    const save = async (note) => { await b.key('Enter'); await b.until(() => !!globalThis.quest.engine.top.page, 'the pause screen'); await b.key('z'); await b.until((n) => globalThis.quest.engine.top.note === n, `the note "${note}"`, note); const { frames } = await state(b); await b.key('Enter'); await sleep(500); ok((await state(b)).frames > frames, 'the game didn\'t go on'); return frames; };
    const there = async () => JSON.parse(await readFile(join(data, 'saves/Tester', (await readdir(join(data, 'saves/Tester'))).find((f) => f.endsWith('.json'))), 'utf8')).state.frames;
    const warned = () => b.run(() => (document.querySelector('#trouble').hidden ? '' : document.querySelector('#trouble').textContent));
    await b.run(() => { let n = 1 << 20, i = 0; while (n) { try { localStorage.setItem('filler' + i, 'x'.repeat(n)); i++; } catch { n >>= 1; } } globalThis.quest.game.world().state.vars.filler = 'x'.repeat(3000); });
    const one = await there(), two = await save('Saved'); equal(await there(), two, 'what the server has after playing on');
    ok(two > one, 'the server doesn\'t have what was called saved'); equal(await warned(), '', 'warning');
    await keeper.stop(); await sleep(200); const last = await save('Not saved yet');
    ok(/Keep this page open/.test(await warned()), `the warning: ${await warned()}`); equal(await there(), two, 'the server\'s copy');
    keeper = await serve(PORT + 1, data);
    await b.until(() => document.querySelector('#trouble').hidden, 'the warning to go'); const three = await there(); equal(three, last, 'the last save, as it was when it was made');
    await b.run(() => { Object.keys(localStorage).filter((k) => k.startsWith('filler')).forEach((k) => localStorage.removeItem(k)); });
    await b.go(shared); await ready(b); await sleep(300); await b.key('Enter'); await walk(b); ok((await state(b)).frames >= three, 'opened again, it started from an older save');
  });
  // ---- speed ----
  await b.go(home + '?game=workshop'); await ready(b); await sleep(300); await b.key('Enter'); await walk(b);
  for (const [name, extra, weather] of [['the hall', 0, 0], ['a crowd of 40 in heavy rain', 40, 1]]) await check(`speed in ${name}`, async () => {
    await b.run((n, wet) => {
      const { game, engine } = globalThis.quest, w = game.world(), room = Object.keys(game.rooms).find((r) => game.rooms[r].actors.some((a) => a.type.startsWith('enemy:')) && game.spots[r]);
      if (n) { const type = game.rooms[room].actors.find((a) => a.type.startsWith('enemy:')).type; w.state.maxHp = w.state.hp = 32; for (let i = 0; i < n; i++) w.spawn({ type, x: 2 + i % 12, y: 3 + i * 7 % 6 }); if (wet) w.state.skies[w.mapId] = 'storm'; }
      globalThis.from = [performance.now(), engine.frame]; globalThis.times = []; globalThis.work = [];
      if (engine.dev) return;
      engine.dev = true;
      const was = engine.step.bind(engine), draw = engine.draw.bind(engine); let spent = 0;
      engine.step = () => { const t = performance.now(); was(); spent += performance.now() - t; };
      engine.draw = () => { const t = performance.now(); draw(); globalThis.work.push(spent + performance.now() - t); spent = 0; globalThis.times.push(performance.now()); };
    }, extra, weather);
    await sleep(6000);
    const r = await b.run(() => { const { engine } = globalThis.quest, [t, f] = globalThis.from, gaps = globalThis.times.slice(1).map((x, i) => x - globalThis.times[i]).sort((p, q) => p - q), work = globalThis.work.sort((p, q) => p - q), at = (a, p) => a[Math.floor(a.length * p)]; return { steps: (engine.frame - f) / (performance.now() - t) * 1000, gap: [at(gaps, 0.5), at(gaps, 0.99)], work: [at(work, 0.5), at(work, 0.99)], n: globalThis.quest.game.world().actors.length }; });
    return `${r.steps.toFixed(1)} steps a second, ${r.gap.map((x) => x.toFixed(1)).join(' to ')} ms between frames and ${r.work.map((x) => x.toFixed(2)).join(' to ')} ms of work in each (median to slowest 1%), ${r.n} things in the room`;
  });
} finally { await b?.quit().catch(() => {}); await plain.stop(); await keeper?.stop(); await rm(box, { recursive: true, force: true }); }
console.log(bad ? `${bad} checks failed.` : open ? 'No check failed.' : 'Every check passed.');
if (open) console.log(`${open} inconclusive.`);
process.exit(bad ? 1 : 0);
