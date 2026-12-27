// Starts the game, and runs the page around the screen: sound, full screen, touch pad and script editor.
import { Engine } from './engine/engine.js';
import { addScreens } from './engine/screens.js';
import { gather, compile } from './quest/compile.js';
import { ENTRY } from './quest/pack.js';
import { library, loadBuiltIn } from './library.js';
import { addShelf } from './shelf.js';

const $ = (id) => document.getElementById(id);
const canvas = $('screen'), problem = $('problem');

// `current` is the game from the library that is playing, `edits` the script changes made to it here.
let engine, game, current, files = {}, edits = {}, held = false, god = library.god();

function showProblem(e) {
  problem.textContent = e ? e.message : '';
  problem.hidden = !e;
  if (e) console.error(e);
}

// Loads the scripts. With `keep`, the hero carries on from where they stand.
async function boot(keep) {
  const next = await gather(ENTRY, async (name) => edits[name] ?? current.read(name));
  const { game: g, warnings } = compile(next);
  files = next;
  const world = keep && game?.world?.(), state = world?.state;
  if (state) Object.assign(state.at, { x: world.player.x / 16, y: world.player.y / 16, dir: world.player.dir });
  const input = engine?.input, muted = engine?.audio.muted;
  engine?.stop(); engine?.audio.stop(); engine?.audio.ctx?.close();
  g.install();
  engine = new Engine(canvas, { sprites: g.sprites, palettes: g.palettes, songs: g.songs, sfx: g.sfx });
  // God mode is for testing. It stays on for every game in this browser until the code is entered again.
  engine.god = god;
  engine.onGod = (on) => { god = on; library.setGod(on); };
  if (input) { engine.input = input; input.releaseAll(); input.onFirst = () => engine.audio.unlock(); } else engine.input.attach(window);
  engine.audio.setMuted(!!muted);
  game = addScreens(engine, g, library.slot(current.id));
  game.world = () => engine.scenes.find((s) => s.player);
  if (state) {
    try { game.play(structuredClone(state)); } catch { game.play({ ...structuredClone(state), at: g.start(), checkpoint: g.start() }); }
  } else game.title_();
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
$('full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else $('console').requestFullscreen?.()?.catch(() => {});
};
document.addEventListener('visibilitychange', () => { engine?.input.releaseAll(); engine?.audio.suspend(document.hidden || held); });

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

// ---- script editor ----
const keepDrafts = () => library.setEdits(current.id, edits);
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
  if (on) { if (!(open in files)) open = ENTRY; listFiles(); openFile(open); $('editor').scrollIntoView({ block: 'nearest' }); }
}
$('edit').onclick = () => showEditor($('editor').hidden);
pick.onchange = () => openFile(pick.value);
text.oninput = () => { edits[open] = text.value; $('undo').disabled = false; keepDrafts(); };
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
    if (e.at) {
      if (e.at.file !== open) { listFiles(); pick.value = e.at.file; openFile(e.at.file); }
      const lines = text.value.split('\n'), from = lines.slice(0, e.at.line - 1).join('\n').length + (e.at.line > 1 ? 1 : 0);
      text.focus();
      text.setSelectionRange(from, from + (lines[e.at.line - 1] || '').length);
      text.scrollTop = Math.max(0, (e.at.line - 5) * parseFloat(getComputedStyle(text).lineHeight));
    }
  }
};
$('undo').onclick = async () => { delete edits[open]; keepDrafts(); try { files[open] = await current.read(open); } catch { /* a file made in the editor */ } openFile(open); listFiles(); say('This file is back to the original. Press Run to play it.', false); };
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
  if (e.at?.file in files) open = e.at.file;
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
  // 'yes' if progress would be lost by leaving now, or 'busy' if it also can't be saved right now.
  unsaved() {
    const w = game?.world?.();
    if (!w || w.state.test || w.state.hp <= 0 || library.progress(current.id)?.frames === w.state.frames) return '';
    return w.busy ? 'busy' : 'yes';
  },
  save() { const w = game.world(); w.markSpot(); return game.save(w); },
  // The progress of the hero in play, or null on the title screen and in test runs.
  running() { const s = game?.world?.()?.state; return s && !s.test ? s : null; },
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
