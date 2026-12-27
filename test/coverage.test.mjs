// Keeps COVERAGE.md honest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const here = new URL('./', import.meta.url), read = (f) => readFile(new URL(f, here), 'utf8');

test('COVERAGE.md names tests that exist, and every test of a mechanic', async () => {
  const rows = (await read('COVERAGE.md')).split('\n').filter((l) => /^\| (?!Rule|-)/.test(l) && !l.startsWith('|---'));
  const listed = rows.flatMap((l) => [...l.split('|')[3].matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  const files = [...await readdir(here), ...(await readdir(new URL('long/', here))).map((f) => 'long/' + f)].filter((f) => f.endsWith('.test.mjs') && !f.startsWith('coverage'));
  const all = (await Promise.all(files.map(read))).join('\n');
  assert.ok(listed.length > 25);
  for (const name of listed) assert.ok(all.includes(name), `there is no test called "${name}"`);
  const names = [...(await read('mechanics.test.mjs')).matchAll(/(?:mechanic|^test)\((?:'((?:[^'\\]|\\.)+)'|`([^`$]+))/gm)].map((m) => m[1] || m[2]);
  for (const name of names) assert.ok(listed.some((l) => name.startsWith(l)), `COVERAGE.md doesn't list "${name}"`);
});
