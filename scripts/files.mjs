// Finds a game's script files: first in its own folder, then in game/, so games can share the art and tools there.
import { readFile } from 'node:fs/promises';
export const root = new URL('../', import.meta.url);
export const reader = (folder) => async (name) => {
  try { return await readFile(new URL(`${folder}/${name}`, root), 'utf8'); } catch (e) {
    if (folder === 'game' || name === 'main.quest') throw e;
    return readFile(new URL(`game/${name}`, root), 'utf8');
  }
};
