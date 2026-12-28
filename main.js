// Starts the game, and runs the page around the screen: sound, full screen, touch pad and script editor.
import { Engine } from './engine/engine.js';
import { addScreens } from './engine/screens.js';
import { gather, compile } from './quest/compile.js';
import { ENTRY } from './quest/pack.js';
import { library, loadBuiltIn } from './library.js';
import { addShelf } from './shelf.js';
import { addRooms } from './rooms.js';
import { newState } from './engine/state.js';
import { progressFile } from './engine/export.js';

const $ = (id) => document.getElementById(id);
const canvas = $('screen'), problem = $('problem');

// `current` is the game from the library that is playing, `edits` the script changes made to it here.
let engine, game, current, files = {}, edits = {}, held = false, dev = library.dev();

function showProblem(e) {
  problem.textContent = e ? e.message : '';
  problem.hidden = !e;
  if (e) console.error(e);
}

// Loads the scripts. With `keep`, the hero carries on from where they stand.
// `begin(state, game)` can give another state to play from instead. `state` is null if nobody is playing.
async function boot(keep, begin) {
  const next = await gather(ENTRY, async (name) => edits[name] ?? current.read(name));
  const { game: g, warnings } = compile(next);
  files = next;
  const world = keep && game?.world?.();
  let state = world?.state;
  if (begin) state = begin(state, g);
  else if (state && !world.player.sail) state.at = world.spot;
  const input = engine?.input, muted = engine?.audio.muted;
  engine?.stop(); engine?.audio.stop(); engine?.audio.ctx?.close();
  g.install();
  engine = new Engine(canvas, { sprites: g.sprites, palettes: g.palettes, songs: g.songs, sfx: g.sfx });
  // Developer mode is for testing. It stays on for every game in this browser until the code is entered again.
  engine.dev = dev;
  engine.onDev = (on) => { dev = on; library.setDev(on); showTools(); };
  if (input) { engine.input = input; input.releaseAll(); input.onFirst = () => engine.audio.unlock(); } else engine.input.attach(window);
  engine.audio.setMuted(!!muted);
  game = addScreens(engine, g, library.slot(current.id));
  game.world = () => engine.scenes.find((s) => s.player);
  if (state) game.play(structuredClone(state)); else game.title_();
  if (keep) engine.audio.unlock();
  engine.start();
  held = false;
  globalThis.quest = { engine, game };
  document.title = document.querySelector('h1').textContent = g.title;
  showProblem(null);
  return warnings;
}

// ---- screen size: whole device pixels only, so every pixel is the same size ----
function fit() {
  const box = $('bezel').getBoundingClientRect(), dpr = devicePixelRatio || 1;
  const s = Math.max(1, Math.floor(Math.min(box.width / 256, box.height / 240) * dpr)) / dpr;
  canvas.style.width = `${256 * s}px`; canvas.style.height = `${240 * s}px`;
}
new ResizeObserver(fit).observe($('bezel'));

// ---- buttons ----
$('sound').onclick = () => {
  const m = !engine.audio.muted;
  engine.audio.setMuted(m);
  $('sound').textContent = m ? 'Sound: off' : 'Sound: on';
  if (!m) engine.audio.unlock();
};
// An iPhone only shows videos full screen, never a page. There, adding the page to the Home Screen does the same.
$('full').hidden = !document.fullscreenEnabled;
$('full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else $('console').requestFullscreen().catch(() => {});
};
document.addEventListener('visibilitychange', () => { engine?.input.releaseAll(); engine?.audio.suspend(document.hidden || held); });

// ---- clicks and taps on the game itself, for the screens that take them ----
canvas.addEventListener('pointerdown', (e) => {
  const r = canvas.getBoundingClientRect();
  engine?.input.touch((e.clientX - r.left) / r.width * 256, (e.clientY - r.top) / r.height * 240);
});

// ---- touch pad ----
for (const el of document.querySelectorAll('[data-btn]')) {
  const b = el.dataset.btn;
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add('on'); engine?.input.press(b, 'touch'); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => { el.classList.remove('on'); engine?.input.release(b, 'touch'); });
}
const pad = $('dpad');
let padDir = null;
function padTo(d) {
  if (d === padDir) return;
  if (padDir) engine?.input.release(padDir, 'pad-touch');
  padDir = d;
  pad.dataset.dir = d || '';
  if (d) engine?.input.press(d, 'pad-touch');
}
function padMove(e) {
  const r = pad.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
  if (Math.hypot(x, y) < r.width * 0.1) return padTo(null);
  padTo(Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'up' : 'down'));
}
pad.addEventListener('pointerdown', (e) => { e.preventDefault(); pad.setPointerCapture(e.pointerId); padMove(e); });
pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) padMove(e); });
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(ev, () => padTo(null));
document.addEventListener('contextmenu', (e) => { if (e.target.closest('#pads')) e.preventDefault(); });

// Some browsers only ask if there is a `returnValue`.
addEventListener('beforeunload', (e) => { if (library.risky(game?.world?.() && current.id)) { e.preventDefault(); e.returnValue = true; } });

const keepDrafts = () => library.setEdits(current.id, edits);

// ---- the editor: rooms, and the scripts behind them ----
// The scripts as they stand now, whether or not they are running yet.
const texts = () => Object.fromEntries(Object.keys(files).map((f) => [f, edits[f] ?? files[f]]));
const rooms = addRooms({
  texts,
  // Takes changed scripts, and returns what `back` needs to undo it.
  change(next) {
    const was = { edits: { ...edits }, texts: texts() };
    for (const f in next) if (next[f] !== was.texts[f]) edits[f] = next[f];
    keepDrafts();
    return was;
  },
  back(was) {
    const now = { edits: { ...edits }, texts: texts() };
    edits = { ...was.edits };
    for (const f in was.texts) if (!(f in edits)) files[f] = was.texts[f];
    keepDrafts();
    return now;
  },
  hero() { const w = game?.world?.(); return w ? w.room.id : null; },
  // Drawing the rooms borrows the engine's list of enemies, so this puts the running game's back.
  restore() { game?.install?.(); },
  script(file, line) { showView('script'); goTo(file, line); },
  say,
  // Plays from a spot in a room, as a test run that is never saved.
  async visit(room, { x, y }) {
    let fresh = false;
    await boot(true, (state, g) => {
      const at = { ...g.spots[room], x, y, dir: 'down' };
      const from = state || library.slot(current.id).read() || (fresh = true, newState(g.start()));
      return { ...structuredClone(from), hp: from.maxHp, at, checkpoint: at, entrance: at, test: true };
    });
    if (fresh && game.begin) { const w = game.world(); w.queue.unshift(() => game.begin(w)); }
    listFiles();
    canvas.focus();
  },
});

let view = 'rooms';
function showView(name) {
  view = name;
  for (const v of ['rooms', 'script']) $('show-' + v).setAttribute('aria-pressed', v === name);
  $('rooms').hidden = name !== 'rooms'; $('scripts').hidden = name !== 'script';
  if (name === 'rooms') { rooms.show(); return; }
  if (!(open in files)) open = ENTRY;
  listFiles(); openFile(open);
}
$('show-rooms').onclick = () => showView('rooms');
$('show-script').onclick = () => showView('script');

const text = $('script'), pick = $('file'), report = $('report');
let open = ENTRY;

function listFiles() {
  pick.replaceChildren(...Object.keys(files).map((f) => new Option(f in edits ? `${f} (changed)` : f, f, false, f === open)));
}
function openFile(name) { open = name; text.value = edits[name] ?? files[name] ?? ''; text.scrollTop = 0; $('undo').disabled = !(name in edits); }
function say(lines, bad) { report.textContent = lines; report.className = bad ? 'bad' : ''; }

function showEditor(on) {
  $('editor').hidden = !on;
  $('edit').setAttribute('aria-expanded', on);
  if (!on) return;
  // Nobody should get hurt while their back is turned.
  const w = game?.world?.();
  if (w && engine.top === w && !w.busy && !w.slide) engine.push(game.pauseScene(w));
  showView(view); $('editor').scrollIntoView({ block: 'nearest' });
}
// Shows a line of a script, and selects it.
function goTo(file, line) {
  if (file !== open) { listFiles(); pick.value = file; openFile(file); }
  const lines = text.value.split('\n'), from = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0);
  text.focus();
  text.setSelectionRange(from, from + (lines[line - 1] || '').length);
  text.scrollTop = Math.max(0, (line - 5) * parseFloat(getComputedStyle(text).lineHeight));
}
// The editor and the export are only there in developer mode.
function showTools() {
  $('edit').hidden = $('export').hidden = !dev;
  if (!dev) showEditor(false);
}
showTools();
$('edit').onclick = () => showEditor($('editor').hidden);
pick.onchange = () => openFile(pick.value);
text.oninput = () => { rooms.reset(true); edits[open] = text.value; $('undo').disabled = false; keepDrafts(); };
text.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); $('run').click(); }
};
$('run').onclick = async () => {
  try {
    const warnings = await boot(true);
    say(warnings.length ? `Running, with ${warnings.length} thing${warnings.length > 1 ? 's' : ''} to check:\n${warnings.join('\n')}` : 'Running. The game picked up your changes.', false);
    listFiles();
    canvas.focus();
  } catch (e) {
    say(e.message, true);
    if (e.at) { showView('script'); say(e.message, true); goTo(e.at.file, e.at.line); }
  }
};
$('undo').onclick = async () => { rooms.reset(true); delete edits[open]; keepDrafts(); try { files[open] = await current.read(open); } catch { /* a file made in the editor */ } openFile(open); listFiles(); say('This file is back to the original. Press Run to play it.', false); };
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(text.value); say(`Copied ${open}.`); } catch { text.select(); say('Press Ctrl+C or Cmd+C to copy the selected script.'); }
};

// ---- switching games ----
async function play(next) {
  current = next;
  edits = library.edits(next);
  files = {};
  game = null;
  open = ENTRY;
  rooms.reset();
  library.setLast(next.id);
  say('Change something, then press Run (Ctrl or Cmd + Enter). You stay where you are in the game.');
  try { await boot(false); } catch (e) { await rescue(e); }
  if (!$('editor').hidden) showEditor(true);
}

// A broken script must never lock anyone out: say what is wrong, and start the original if a change broke it.
async function rescue(e) {
  let why = e.message;
  if (Object.keys(edits).length) {
    const mine = edits;
    edits = {};
    try { await boot(false); why = `Your changed script has a problem, so the original is running.\n${why}`; } catch { engine?.stop(); showProblem(e); } finally { edits = mine; }
  } else { engine?.stop(); engine?.audio.stop(); showProblem(e); }
  // Even a game that can't start can be mended in the editor.
  if (!files[ENTRY] && current.files) files = { ...current.files };
  if (!files[ENTRY]) return;
  // The editor stays out of sight unless developer mode is on. If nothing could start, the reason is on the screen already.
  if (!dev) { if (why !== e.message) await shelf.tell(`${why}\n\nTo mend it, turn on developer mode and press Edit.`); return; }
  if (e.at?.file in files) open = e.at.file;
  view = 'script';
  document.title = document.querySelector('h1').textContent = current.id;
  showEditor(true);
  say(why, true);
}

const shelf = addShelf({
  current: () => current,
  async play(next) {
    // The address may name another game, so drop that before a refresh brings it back.
    try { if (location.search) history.replaceState(null, '', location.pathname); } catch { /* not allowed here */ }
    await play(next);
    canvas.focus();
  },
  async restart() {
    try { await boot(false); } catch (e) { await rescue(e); }
    canvas.focus();
  },
  // 'yes' if progress would be lost by leaving now, or 'busy' if it also can't be saved right now.
  unsaved() {
    const w = game?.world?.();
    if (!w || w.state.test || w.state.hp <= 0 || (library.progress(current.id)?.frames === w.state.frames && library.kept(current.id))) return '';
    // Scripts about to run aren't in the save, so one made now would lose them.
    return w.busy || w.queue.length ? 'busy' : 'yes';
  },
  // Gives whether it's safe, after waiting a moment for the server if this browser has no room.
  async save() { const w = game.world(); return game.save(w) || !!await game.landed(w); },
  // The progress of the hero in play, or null on the title screen and in test runs.
  running() { const s = game?.world?.()?.state; return s && !s.test ? s : null; },
  // Where the player is, as the text of a file: the hero in play, or the last save on the title screen and in test runs.
  progress() {
    const w = game?.world?.(), live = w && !w.state.test;
    const state = live ? { ...w.state, at: w.spot } : library.slot(current.id).read();
    return state && progressFile(game, state, { from: live ? 'playing' : 'last save', changed: Object.keys(edits) });
  },
  title() { if (game && !game.world()) game.title_(); },
  hold() { if (held) return; held = true; engine?.stop(); engine?.input.releaseAll(); engine?.audio.suspend(true); },
  release() { if (!held) return; held = false; engine?.audio.suspend(false); if (game) engine?.start(); },
});

shelf.start().then(loadBuiltIn).then(async (last) => {
  const games = await library.list();
  if (!games.length) throw new Error('There are no games here. Open a .qpkg file from the Games button.');
  await play(games.find((g) => g.id === last) || games[0]);
  await shelf.settle();
}).catch(showProblem);
