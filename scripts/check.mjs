// Checks a game's scripts without opening a browser: node scripts/check.mjs [folder or file.qpkg]
// Ends with exit code 1 if the scripts have a mistake, or if part of the game is certain to be out of reach.
import { explain, gameFiles } from './files.mjs';
import { compile } from '../quest/compile.js';
import { reach } from '../quest/reach.js';
import { VERSION } from '../quest/version.js';

const SAYS = { certain: 'Out of reach', likely: 'Possible trap', unsure: 'Can\'t tell' };
try {
  const made = compile(await gameFiles(process.argv[2] || 'game')), { game, warnings } = made;
  warnings.forEach((w) => console.log('Check: ' + w));
  const { found, puzzles } = reach(made), n = (o) => Object.keys(o).length, bad = found.filter((f) => f.level === 'certain').length;
  found.forEach((f) => console.log(`${SAYS[f.level]}: ${f.text}`));
  if (puzzles.length) console.log(`Not checked: whether the block puzzles can be solved in ${puzzles.join(', ')}.`);
  console.log(`"${game.title}" ${bad ? 'runs, but part of it can\'t be finished' : 'is good to go'}: ${n(game.rooms)} rooms, ${n(game.maps)} maps, ${n(game.items)} items, ${n(game.enemies)} enemies. This is engine ${VERSION}.`);
  if (bad) process.exitCode = 1;
} catch (e) { explain(e); }
