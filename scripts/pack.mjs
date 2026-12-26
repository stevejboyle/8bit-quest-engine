// Packs a game's folder into one file to share: node scripts/pack.mjs [folder] writes dist/[title].qpkg
import { mkdir, writeFile } from 'node:fs/promises';
import { gameFiles, root } from './files.mjs';
import { compile } from '../quest/compile.js';
import { writePack, fileName } from '../quest/pack.js';

try {
  const files = await gameFiles(process.argv[2] || 'game'), { game, warnings } = compile(files);
  warnings.forEach((w) => console.log('Check: ' + w));
  const name = fileName(game.title), bytes = await writePack(files);
  await mkdir(new URL('dist/', root), { recursive: true });
  await writeFile(new URL('dist/' + name, root), bytes);
  console.log(`dist/${name}, ${Object.keys(files).length} scripts, ${Math.ceil(bytes.length / 1024)} KB`);
} catch (e) {
  if (!e.plain) throw e;
  console.error('Problem: ' + e.message);
  process.exit(1);
}
