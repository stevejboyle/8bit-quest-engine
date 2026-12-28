// The Games panel: open packages, switch between games, save them as files and remove them.
import { library, same, moveIn } from './library.js';
import { sync } from './sync.js';
import { readPack, writePack, titleOf, fileName, PackError } from './quest/pack.js';
import { VERSION, tooOld } from './quest/version.js';

const $ = (id) => document.getElementById(id);
const panel = $('library'), list = $('games'), note = $('note'), question = $('question');
$('version').textContent = `Engine ${VERSION}`;

function el(tag, text, props = {}) { const e = Object.assign(document.createElement(tag), props); e.textContent = text; return e; }
function tell(text, bad) { note.textContent = text; note.className = bad ? 'bad' : ''; }

let answer = null;
// Asks in place of the list. Gives the chosen button's value, or null if the panel closes.
// With `field`, a label, something can be typed instead.
function ask(text, choices, field) {
  return new Promise((done) => {
    answer = (v) => { answer = null; question.hidden = true; $('shelf').hidden = false; done(v); };
    question.replaceChildren(el('p', text), ...choices.map(([label, v]) => el('button', label, { onclick: () => answer(v) })));
    if (field) {
      const form = el('form', ''), box = el('input', '', { id: 'typed', maxLength: 20, autocomplete: 'off', required: true });
      form.append(el('label', field, { htmlFor: 'typed' }), box, el('button', 'Play'));
      form.onsubmit = (e) => { e.preventDefault(); if (box.value.trim()) answer(box.value.trim()); };
      question.lastChild.before(form);
    }
    question.hidden = false; $('shelf').hidden = true;
    question.querySelector('input, button').focus();
  });
}

const minutes = (s) => { const m = Math.floor(s.frames / 3600); return m ? `${m} min played` : 'Just started'; };

// Hands the person a file. An artifact page can only save well-known kinds, so a package goes out as a .zip there, which opens the same.
async function hand(name, data) {
  if (globalThis.claude?.use) {
    const downloads = await globalThis.claude.use('downloads');
    if (!downloads) throw new Error('This page isn\'t allowed to save files here.');
    if (name.endsWith('.qpkg')) name += '.zip';
    await downloads.save({ filename: name, data });
    return name;
  }
  const a = el('a', '', { href: URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return name;
}

// `page` says what is playing and does the switching: { current(), play(game), restart(), unsaved(), save(), hold(), release(), title(), running(), progress() }
export function addShelf(page) {
  // Asks outside the Games panel, closing it again afterwards if it was closed.
  async function askAlone(...what) {
    const was = panel.open;
    page.hold();
    if (!was) { tell(''); panel.showModal(); }
    const v = await ask(...what);
    if (!was) panel.close();
    return v;
  }

  const tellAlone = (text) => askAlone(text, [['OK', null]]);

  // Lets someone say who they are, so two people never share progress. Gives false if they'd rather not.
  async function who() {
    const others = sync.players.filter((p) => p !== sync.player);
    const name = await askAlone(others.length ? 'Who\'s playing? Each player has their own progress, on every device.' : 'Who\'s playing? The server keeps your progress under your name, so you can carry on from any device.',
      [...others.map((p) => [p, p]), [sync.player ? `Stay as ${sync.player}` : 'Skip, and keep progress in this browser only', null]], others.length ? 'Someone new:' : 'Your name:');
    if (!name) return false;
    try { await sync.choose(name); } catch (e) { sync.trouble = `Couldn't switch player. ${e.plain ? e.message : 'The server isn\'t answering.'}`; sync.onTrouble(); return false; }
    const old = Object.entries(sync.unclaimed()).map(([id, s]) => `${id} (${minutes(s).toLowerCase()})`);
    if (old.length && await askAlone(`This browser has progress from before it kept players apart: ${old.join(', ')}. Is it ${sync.player}'s?`, [['Yes, keep it', true], ['No, leave it', null]])) sync.claim();
    try { await sync.pull(); } catch { /* what this browser knows will do */ }
    return true;
  }

  // The server has progress in the game being played that this browser doesn't carry on from. Mostly another device got ahead. Only the player can say which to keep.
  async function settle() {
    const g = page.current(), other = g && sync.conflict(g.id);
    if (!other || answer) return;
    const mine = page.running() || library.progress(g.id);
    const asked = askAlone(`${sync.player}, the server has other progress in ${g.id}, most likely from another device. Which progress do you want to carry on from? The other one will be replaced.`,
      [[`The one on the server: ${minutes(other).toLowerCase()}`, 'theirs'], [`The one here: ${minutes(mine).toLowerCase()}`, 'mine']]);
    question.focus(); // this can come up mid-fight, so a button that's being mashed mustn't choose
    const pick = await asked;
    if (!pick) return;
    if (pick === 'mine' && page.unsaved() === 'yes') page.save();
    sync.settle(g.id, pick === 'theirs');
    if (pick === 'theirs') { panel.close(); await page.play(g); }
  }

  // Looks for progress made elsewhere, such as on coming back to a page left open.
  async function check() {
    const g = page.current();
    if (!sync.player || !g) return;
    const before = JSON.stringify(library.progress(g.id));
    try { await sync.pull(() => page.running() && g.id); } catch { return; }
    if (sync.conflict(g.id)) await settle();
    else if (!page.running() && JSON.stringify(library.progress(g.id)) !== before) page.title();
  }

  async function show() {
    const games = await library.list(), now = page.current()?.id;
    $('player').hidden = !sync.on;
    $('player').firstChild.textContent = sync.player ? `Playing as ${sync.player}` : 'Progress stays in this browser';
    $('who').textContent = sync.player ? 'Switch player' : 'Choose a player';
    list.replaceChildren(...games.map((g) => {
      const row = el('li', ''), about = el('div', ''), saved = library.progress(g.id), changed = Object.keys(library.edits(g)).length;
      about.append(el('strong', g.id), el('small', [g.id === now && 'Playing now', saved ? minutes(saved) : 'No saved progress', changed && 'Script changed', g.replaces && 'Opened from a file'].filter(Boolean).join(' · ')));
      const button = (text, does, label) => { const b = el('button', text, { onclick: does }); b.setAttribute('aria-label', `${label || text}: ${g.id}`); return b; };
      row.append(about, g.id === now ? button('Restart', restart) : button('Play', () => play(g)), button('Save as .qpkg', () => save(g), 'Save as .qpkg'), ...(g.builtIn ? [] : [button(g.replaces ? 'Restore' : 'Remove', () => remove(g))]));
      return row;
    }));
    if (!await library.lasting() && games.some((g) => !g.builtIn)) tell('This browser won\'t keep opened games, so save anything you change and open it again next time.');
  }

  // Offers to save before leaving the game. Gives false to stay.
  async function leave(verb = 'switch') {
    const at = page.unsaved();
    if (at) {
      const pick = await ask(`You have unsaved progress in ${page.current().id}.${at === 'busy' ? ' It can\'t be saved in the middle of a scene.' : ''}`,
        [...(at === 'busy' ? [] : [[`Save it and ${verb}`, 'save']]), [`${verb[0].toUpperCase()}${verb.slice(1)} without saving`, 'go'], ['Stay here', null]]);
      if (!pick) return false;
      if (pick === 'save' && !await page.save()) { tell('This browser would not let the game save, so you\'re still where you were.', true); return false; }
    }
    return true;
  }

  async function play(g) {
    if (!await leave()) return;
    panel.close();
    await page.play(g);
    await settle();
  }

  // Back to the title screen of the same game. Saved progress stays, and Continue picks it up.
  async function restart() {
    if (page.unsaved()) {
      page.hold();
      if (!panel.open) { tell(''); await show(); panel.showModal(); }
      if (!await leave('restart')) { if (!note.textContent) panel.close(); return; }
    }
    panel.close();
    await page.restart();
    await settle();
  }

  async function save(g) {
    try { tell(`Saved ${await hand(fileName(g.id), await writePack(await library.files(g)))}, with every script in ${g.id}.`); } catch (e) {
      tell(e?.code === 'declined' ? 'Nothing was saved.' : `Couldn't save the file. ${e?.message || ''}`, e?.code !== 'declined');
    }
  }

  // Progress as a file, so someone else can see how far the player is.
  async function exportGame() {
    if (answer) return;
    const g = page.current(), text = g && page.progress();
    page.hold();
    let said;
    if (!text) said = 'There\'s no progress to export yet. Start a game first.';
    else try {
      said = `Exported ${await hand(fileName(g.id).replace(/qpkg$/, 'progress.json'), text)}. It holds ${JSON.parse(text).from === 'playing' ? 'the game as it is right now' : 'your last save'}: where you are, what you carry, and what you've seen and done.`;
    } catch (e) { said = e?.code === 'declined' ? 'Nothing was exported.' : `Couldn't export the game. ${e?.message || ''}`; }
    if (!answer) await tellAlone(said);
  }

  async function remove(g) {
    const text = g.replaces ? `Go back to the original ${g.id}${sync.on ? ', for everyone on this server' : ''}? The version you opened and any changes to it will be gone.` : `Remove ${g.id} from ${sync.on ? 'the server, for everyone' : 'this browser'}? Any script changes you haven't saved to a file will be gone.`;
    if (!await ask(`${text} Your saved progress stays.`, [[g.replaces ? 'Restore the original' : 'Remove it', true], ['Keep it', null]])) return;
    try { await library.remove(g.id); } catch (e) { return tell(`Couldn't remove it. ${e.plain ? e.message : 'The server isn\'t answering.'}`, true); }
    if (g.id === page.current()?.id) { panel.close(); await page.play((await library.list()).find((x) => x.id === g.id) || (await library.list())[0]); return; }
    tell(g.replaces ? `${g.id} is back to the original.` : `Removed ${g.id}.`);
    await show();
  }

  // Adds each package to the shelf. A single one starts playing.
  async function open(chosen) {
    if (!panel.open) await reveal();
    const added = [], problems = [];
    let fresh = false;
    for (const f of chosen) {
      try {
        const files = await readPack(await f.arrayBuffer()), games = await library.list();
        // Checked before it can replace a version that works.
        if (tooOld(files)) throw new PackError(tooOld(files));
        let id = titleOf(files) || f.name.replace(/(\.(qpkg|zip))+$/i, '');
        const twin = games.find((g) => g.id === id);
        if (twin && !same(files, await library.files(twin))) {
          let n = 2;
          while (games.some((g) => g.id === `${id} ${n}`)) n++;
          const changed = Object.keys(library.edits(twin)).length;
          const pick = await ask(`You already have a game called ${id}, and this one is different.${changed ? ' Replacing it drops the script changes you made here.' : ''}`,
            [['Replace it and keep my progress', 'replace'], [`Keep both, and call this one ${id} ${n}`, 'both'], ['Cancel', null]]);
          if (!pick) continue;
          if (pick === 'both') id = `${id} ${n}`;
          await library.add(id, files);
          fresh = true;
        } else if (!twin) { await library.add(id, files); fresh = true; }
        added.push(id);
      } catch (e) { problems.push(`${f.name}: ${e.plain ? e.message : 'This file could not be read.'}`); }
    }
    await show();
    if (problems.length) tell([...(added.length ? [`Opened ${added.join(', ')}.`] : []), ...problems].join('\n'), true);
    else if (added.length === 1) { if (!fresh && added[0] === page.current()?.id) return tell(`${added[0]} is already playing.`); await play((await library.list()).find((x) => x.id === added[0])); } else if (added.length) tell(`Opened ${added.join(', ')}.`);
  }

  async function reveal() { page.hold(); tell(''); if (!panel.open) panel.showModal(); await check(); if (panel.open) await show(); }

  $('shelf-open').onclick = reveal;
  $('restart').onclick = restart;
  $('export').onclick = exportGame;
  $('shelf-close').onclick = () => panel.close();
  panel.addEventListener('close', () => { if (panel.open) return; /* already asking something else */ answer?.(null); page.release(); });
  $('pick').onclick = () => $('packs').click();
  $('packs').onchange = async (e) => { const chosen = [...e.target.files]; e.target.value = ''; if (chosen.length) await open(chosen); };
  $('who').onclick = async () => {
    if (await leave() && await who()) { panel.close(); await page.play(page.current()); await settle(); } else await show();
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  addEventListener('focus', check);
  sync.onConflict = settle;
  sync.onTrouble = () => { $('trouble').textContent = sync.trouble; $('trouble').hidden = !sync.trouble; };
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  addEventListener('drop', (e) => { const chosen = [...(e.dataTransfer?.files || [])]; if (chosen.length) { e.preventDefault(); if (!answer) open(chosen); } });

  return {
    settle, tell: tellAlone,
    // Before the first game: find the server's store and who is playing.
    async start() {
      await sync.start();
      sync.onTrouble();
      if (!sync.on) return;
      await moveIn();
      if (!sync.player) await who(); else try { await sync.pull(); } catch { /* what this browser knows will do */ }
    },
  };
}
