// Packs the engine, page and scripts into one file that plays anywhere, even with a double-click: dist/game.html
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gather, compile } from '../quest/compile.js';

const read = (f) => readFile(new URL('../' + f, import.meta.url), 'utf8');
const files = await gather('main.quest', (name) => read('game/' + name));
const { game, warnings } = compile(files);
warnings.forEach((w) => console.log('Check: ' + w));

const js = await build({ entryPoints: [new URL('../main.js', import.meta.url).pathname], bundle: true, format: 'iife', write: false, charset: 'utf8' });
const safe = (s) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const html = (await read('index.html'))
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${''}/*css*/</style>`)
  .replace('/*css*/', await read('style.css'))
  .replace('<script type="module" src="main.js"></script>', () => `<script>globalThis.QUEST_FILES = ${safe(JSON.stringify(files, null, 1))};</script>\n<script>\n${safe(js.outputFiles[0].text)}</script>`)
  .replaceAll('Lantern Hollow</', () => game.title.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</');
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/game.html', import.meta.url), html);
console.log(`dist/game.html, ${Math.round(html.length / 1024)} KB`);
