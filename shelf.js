// The Games panel: open packages, switch between games, save them as files and remove them.
import { library } from './library.js';
import { readPack, writePack, titleOf, fileName } from './quest/pack.js';

const $ = (id) => document.getElementById(id);
const panel = $('library'), list = $('games'), note = $('note'), question = $('question');

function el(tag, text, props = {}) { const e = Object.assign(document.createElement(tag), props); e.textContent = text; return e; }
function tell(text, bad) { note.textContent = text; note.className = bad ? 'bad' : ''; }

let answer = null;
// Asks in place of the list. Gives the chosen button's value, or null if the panel closes.
function ask(text, choices) {
  return new Promise((done) => {
    answer = (v) => { answer = null; question.hidden = true; $('shelf').hidden = false; done(v); };
    question.replaceChildren(el('p', text), ...choices.map(([label, v]) => el('button', label, { onclick: () => answer(v) })));
    question.hidden = false; $('shelf').hidden = true;
    question.querySelector('button').focus();
  });
}

const same = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((n) => a[n] === b[n]); };
const minutes = (s) => { const m = Math.floor(s.frames / 3600); return m ? `${m} min played` : 'Just started'; };

// Hands the person a file. An artifact page can only save well-known kinds, so there it goes out as a .zip, which opens the same.
async function hand(name, bytes) {
  if (globalThis.claude?.use) {
    const downloads = await globalThis.claude.use('downloads');
    if (!downloads) throw new Error('This page isn\'t allowed to save files here.');
    await downloads.save({ filename: name + '.zip', data: bytes });
    return name + '.zip';
  }
  const a = el('a', '', { href: URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return name;
}

// `page` says what is playing and does the switching: { current(), play(game), unsaved(), save(), hold(), release() }
export function addShelf(page) {
  async function show() {
    const games = await library.list(), now = page.current()?.id;
    list.replaceChildren(...games.map((g) => {
      const row = el('li', ''), about = el('div', ''), saved = library.progress(g.id), changed = Object.keys(library.edits(g)).length;
      about.append(el('strong', g.id), el('small', [g.id === now && 'Playing now', saved ? minutes(saved) : 'No saved progress', changed && 'Script changed', g.replaces && 'Opened from a file'].filter(Boolean).join(' · ')));
      const button = (text, does, label) => { const b = el('button', text, { onclick: does }); b.setAttribute('aria-label', `${label || text}: ${g.id}`); return b; };
      row.append(about, ...(g.id === now ? [] : [button('Play', () => play(g))]), button('Save as .qpkg', () => save(g), 'Save as .qpkg'), ...(g.builtIn ? [] : [button(g.replaces ? 'Restore' : 'Remove', () => remove(g))]));
      return row;
    }));
    if (!await library.lasting() && games.some((g) => !g.builtIn)) tell('This browser won\'t keep opened games, so save anything you change and open it again next time.');
  }

  async function play(g) {
    const at = page.unsaved();
    if (at) {
      const pick = await ask(`You have unsaved progress in ${page.current().id}.${at === 'busy' ? ' It can\'t be saved in the middle of a scene.' : ''}`,
        [...(at === 'busy' ? [] : [['Save it and switch', 'save']]), ['Switch without saving', 'go'], ['Stay here', null]]);
      if (!pick) return;
      if (pick === 'save' && !page.save()) return tell('This browser would not let the game save, so nothing was switched.', true);
    }
    panel.close();
    await page.play(g);
  }

  async function save(g) {
    try { tell(`Saved ${await hand(fileName(g.id), await writePack(await library.files(g)))}, with every script in ${g.id}.`); } catch (e) {
      tell(e?.code === 'declined' ? 'Nothing was saved.' : `Couldn't save the file. ${e?.message || ''}`, e?.code !== 'declined');
    }
  }

  async function remove(g) {
    const text = g.replaces ? `Go back to the original ${g.id}? The version you opened and any changes to it will be gone.` : `Remove ${g.id} from this browser? Any script changes you haven't saved to a file will be gone.`;
    if (!await ask(`${text} Your saved progress stays.`, [[g.replaces ? 'Restore the original' : 'Remove it', true], ['Keep it', null]])) return;
    await library.remove(g.id);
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

  async function reveal() { page.hold(); tell(''); await show(); if (!panel.open) panel.showModal(); }

  $('shelf-open').onclick = reveal;
  $('shelf-close').onclick = () => panel.close();
  panel.addEventListener('close', () => { answer?.(null); page.release(); });
  $('pick').onclick = () => $('packs').click();
  $('packs').onchange = async (e) => { const chosen = [...e.target.files]; e.target.value = ''; if (chosen.length) await open(chosen); };
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  addEventListener('drop', (e) => { const chosen = [...(e.dataTransfer?.files || [])]; if (chosen.length) { e.preventDefault(); if (!answer) open(chosen); } });
}
