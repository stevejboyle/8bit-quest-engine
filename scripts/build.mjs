// Packs the engine, page and scripts into one file that plays anywhere, even with a double-click.
// node scripts/build.mjs [games...] takes folders or .qpkg files, and writes dist/[first one].html. The first one starts.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { explain, gameFiles } from './files.mjs';
import { compile } from '../quest/compile.js';

const read = (f) => readFile(new URL('../' + f, import.meta.url), 'utf8');
const sources = process.argv.length > 2 ? process.argv.slice(2) : ['game'], games = [];
let game;
for (const s of sources) {
  try {
    const files = await gameFiles(s), made = compile(files);
    made.warnings.forEach((w) => console.log('Check: ' + w));
    game ||= made.game;
    games.push({ folder: basename(s).replace(/\.\w+$/, ''), files });
  } catch (e) { explain(e); }
}
const { folder } = games[0];

const js = await build({ entryPoints: [new URL('../main.js', import.meta.url).pathname], bundle: true, format: 'iife', write: false, charset: 'utf8' });
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const html = (await read('index.html'))
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${''}/*css*/</style>`)
  .replace('/*css*/', await read('style.css'))
  .replace('<script type="module" src="main.js"></script>', () => `<script>globalThis.QUEST_GAMES = ${safe(JSON.stringify(games, null, 1))};</script>\n<script>\n${safe(js.outputFiles[0].text)}</script>`)
  .replaceAll('Lantern Hollow</', () => game.title.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</');
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await writeFile(new URL(`../dist/${folder}.html`, import.meta.url), html);
console.log(`dist/${folder}.html, ${Math.round(html.length / 1024)} KB`);
