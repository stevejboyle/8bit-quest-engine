// The engine's version, and whether a game asks for a newer one.
// Raise the middle number, here and in package.json, whenever the script language gains something, and the last number for a fix.
export const VERSION = '0.6.0';

const numbers = (v) => v.split('.').map(Number);
export const isVersion = (v) => /^\d+(\.\d+){0,2}$/.test(v ?? '');
export function newer(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

// The version on the `engine` line of a game's `game` block, or null.
// It looks at the plain text, because a newer game may use things that this engine can't even read.
export function wanted(files) {
  for (const text of Object.values(files)) {
    let inside = false;
    for (const row of text.split(/\r?\n/)) {
      if (/^[^\s/]/.test(row)) inside = /^game\b/.test(row);
      const m = inside && /^\s+engine\s+([^\s/]+)/.exec(row);
      if (m) return m[1];
    }
  }
  return null;
}

// Why this engine is too old for a game, or null if it isn't.
export function tooOld(files) {
  const v = wanted(files);
  return isVersion(v) && newer(v, VERSION) ? `This game needs engine ${v} or newer, and this is engine ${VERSION}. Update the engine to play it.` : null;
}
