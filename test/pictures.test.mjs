// Pictures of whole rooms: only the ones used last are kept, however big the game is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Gfx } from '../engine/gfx.js';

function screen() {
  const canvas = () => ({ getContext() { return { fillRect() {}, drawImage() {} }; } });
  const g = new Gfx(canvas(), { sprites: {}, palettes: {} });
  g.made = [];
  g.make = (width, height) => { const c = Object.assign(canvas(), { width, height }); g.made.push(c); return c; };
  return g;
}
const inUse = (g) => g.made.reduce((sum, c) => sum + c.width * c.height * 4, 0);

test('pictures: a walk through 345 rooms never holds more than 8 MB of them', () => {
  const g = screen();
  let most = 0;
  for (let room = 0; room < 345; room++) for (const frame of [0, 1]) { g.picture(`${room}|${frame}`, 256, 192, () => {}); most = Math.max(most, inUse(g)); }
  assert.equal(g.made.length, 690);
  assert.ok(most <= 8e6, `${most} bytes`);
});

test('pictures: one still kept isn\'t painted again, and one that was dropped is', () => {
  const g = screen(), painted = [], see = (key) => g.picture(key, 256, 192, () => painted.push(key));
  const first = see('home');
  assert.equal(see('home'), first);
  assert.deepEqual(painted, ['home']);
  for (let i = 0; i < 60; i++) see(`room${i}`);
  const again = see('home');
  assert.notEqual(again, first);
  assert.deepEqual([again.width, again.height, first.width], [256, 192, 0]);
  assert.equal(painted.filter((k) => k === 'home').length, 2);
});

test('pictures: the room on screen is never the one dropped', () => {
  const g = screen(), here = g.picture('here', 256, 192, () => {});
  for (let i = 0; i < 200; i++) { g.picture(`other${i}`, 256, 192, () => {}); assert.equal(g.picture('here', 256, 192, () => {}), here); }
  assert.equal(here.width, 256);
});

test('pictures: a surface that paints elsewhere shares them, and one that fails to paint isn\'t kept', () => {
  const g = screen(), c = g.picture('a', 8, 8, () => {});
  assert.equal(g.on({}).picture('a', 8, 8, () => assert.fail('painted twice')), c);
  assert.throws(() => g.picture('bad', 8, 8, () => { throw new Error('unknown tile'); }), /unknown tile/);
  let painted = false;
  g.picture('bad', 8, 8, () => { painted = true; });
  assert.ok(painted);
});
