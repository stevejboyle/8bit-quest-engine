// Checks a game's scripts without opening a browser: node scripts/check.mjs [folder]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gather, compile } from '../quest/compile.js';

const dir = process.argv[2] || 'game';
try {
  const files = await gather('main.quest', (name) => readFile(join(dir, name), 'utf8'));
  const { game, warnings } = compile(files);
  warnings.forEach((w) => console.log('Check: ' + w));
  const n = (o) => Object.keys(o).length;
  console.log(`"${game.title}" is good to go: ${n(game.rooms)} rooms, ${n(game.maps)} maps, ${n(game.items)} items, ${n(game.enemies)} enemies.`);
} catch (e) {
  if (!e.plain) throw e;
  console.error('Problem: ' + e.message);
  process.exit(1);
}
