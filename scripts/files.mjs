// Finds a game's script files, from a folder or a .qpkg file.
// A folder is searched first, then game/, so games can share the art and tools there. A package holds everything it needs.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gather } from '../quest/compile.js';
import { readPack, ENTRY } from '../quest/pack.js';

export const root = new URL('../', import.meta.url);
export const reader = (folder) => async (name) => {
  try { return await readFile(new URL(`${folder}/${name}`, root), 'utf8'); } catch (e) {
    if (folder === 'game' || name === ENTRY) throw e;
    return readFile(new URL(`game/${name}`, root), 'utf8');
  }
};
// All the files of a game, named by its folder or by a path to a package.
export async function gameFiles(source) {
  if (!/\.(qpkg|zip)$/i.test(source)) return gather(ENTRY, reader(source));
  const files = await readPack(await readFile(resolve(source)));
  await gather(ENTRY, async (n) => { if (!Object.hasOwn(files, n)) throw new Error('missing'); return files[n]; });
  return files;
}
// Prints what is wrong with a game's scripts and stops. Anything else is a fault in the engine, so that is thrown on.
export function explain(e) {
  if (!e.plain) throw e;
  console.error(e.problems?.length > 1 ? e.message : 'Problem: ' + e.message);
  process.exit(1);
}
