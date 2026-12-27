// Checks a game's scripts without opening a browser: node scripts/check.mjs [folder or file.qpkg]
import { explain, gameFiles } from './files.mjs';
import { compile } from '../quest/compile.js';
import { VERSION } from '../quest/version.js';

try {
  const files = await gameFiles(process.argv[2] || 'game');
  const { game, warnings } = compile(files);
  warnings.forEach((w) => console.log('Check: ' + w));
  const n = (o) => Object.keys(o).length;
  console.log(`"${game.title}" is good to go: ${n(game.rooms)} rooms, ${n(game.maps)} maps, ${n(game.items)} items, ${n(game.enemies)} enemies. This is engine ${VERSION}.`);
} catch (e) { explain(e); }
