// The keyboard, through the handlers the page uses. The page around them is pretend; test/browsers.mjs presses real keys.
// ENG-003: the Enter key on a number pad did nothing in play. Now it does whatever the other one does, so each test tries both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gather } from '../quest/compile.js';
import { reader } from '../scripts/files.mjs';
import { tooOld, VERSION } from '../quest/version.js';
import { play } from './play/harness.mjs';

const files = await gather('main.quest', reader('game'));
const EXTRA = `
  sign 8 4 ""
    code "The word?"
      answer "NOW"
        set word = word + 1
  sign 10 4 ""
    code "The PIN?" digits=2
      answer "42"
        set pin = pin + 1
`;
const FLOOR = `    ${'.'.repeat(16)}\n`.repeat(12);
const extra = `\nmap quizzes "Quiz" music=wilds\n  row quiz\nroom quiz\n  art\n${FLOOR}${EXTRA}`;

// Starts a game with a keyboard. `down` and `up` give whether the page kept the key from the browser.
async function game(start) {
  const t = await play({ files, extra, record: false, ...(start === null ? {} : { start: { room: 'quiz', x: 8, y: 5, dir: 'up', ...start } }) }), on = {};
  const attach = () => t.e.input.attach({ addEventListener: (type, f) => { on[type] = f; } });
  const send = (type, code, { key = /Enter$/.test(code) ? 'Enter' : code.replace(/^(Key|Digit|Numpad)/, '').toLowerCase(), repeat = false, inside = '', ...more } = {}) => {
    let kept = false;
    on[type]({ code, key, repeat, target: { closest: (css) => (inside && css.split(', ').includes(inside) ? {} : null) }, preventDefault() { kept = true; }, ...more });
    return kept;
  };
  attach();
  const k = { t, attach, blur: () => on.blur(), down: (code, more) => send('keydown', code, more), up: (code, more) => send('keyup', code, more),
    async hit(...codes) { for (const c of codes) { k.down(c); k.up(c); await t.step(3); } },
    held: () => t.e.input.held('start') };
  await t.step(3);
  return k;
}

for (const enter of ['Enter', 'NumpadEnter']) {
  test(`ENG-003: ${enter} starts the game from the title`, async () => {
    const k = await game(null); await k.t.until(() => k.t.top.items, 100, 'the title\'s menu');
    assert.equal(k.t.w, undefined);
    assert.equal(k.down(enter), true, 'kept from the browser'); k.up(enter);
    await k.t.until(() => k.t.w, 200, 'the game');
  });

  test(`ENG-003: ${enter} pauses and plays on, once for each press, however long it is held`, async () => {
    const k = await game();
    assert.equal(k.t.top, k.t.w);
    k.down(enter); await k.t.step(2); assert.equal(k.t.top.page, 'items'); assert.equal(k.held(), true);
    for (let i = 0; i < 60; i++) { k.down(enter, { repeat: true }); await k.t.step(); assert.equal(k.t.top.page, 'items'); }
    k.up(enter); await k.t.step(20); assert.deepEqual([k.t.top.page, k.held()], ['items', false]);
    k.down(enter); await k.t.step(2); assert.equal(k.t.top, k.t.w);
    for (let i = 0; i < 60; i++) { k.down(enter, { repeat: true }); await k.t.step(); assert.equal(k.t.top, k.t.w); }
    k.up(enter); await k.t.step(20); assert.equal(k.t.top, k.t.w);
    k.down(enter); k.up(enter); await k.t.step(2); assert.equal(k.t.top.page, 'items', 'down and up again within one step');
  });

  test(`ENG-003: ${enter} is let go when the page loses the keyboard, and works again after`, async () => {
    const k = await game();
    k.down(enter); await k.t.step(2); assert.equal(k.held(), true);
    k.blur(); assert.equal(k.held(), false);
    k.up(enter); await k.t.step(20); assert.equal(k.t.top.page, 'items'); // the key came up somewhere else, or here after all
    await k.hit(enter); assert.equal(k.t.top, k.t.w);
  });

  test(`ENG-003: ${enter} sends in a word and a number once, without pausing`, async () => {
    for (const [x, keys, name] of [[8, ['KeyN', 'KeyO', 'KeyW'], 'word'], [10, ['Numpad4', 'Numpad2'], 'pin'], [10, ['Digit4', 'Digit2'], 'pin']]) {
      const k = await game({ x }); await k.hit('KeyZ'); assert.ok(k.t.top.typing, name);
      await k.hit(enter); assert.ok(k.t.top.typing, 'nothing typed yet, so nothing is sent');
      await k.hit(...keys);
      k.down(enter); for (let i = 0; i < 40; i++) { await k.t.step(); k.down(enter, { repeat: true }); }
      k.up(enter); await k.t.step(20);
      assert.deepEqual([k.t.w.state.vars[name], k.t.top === k.t.w, k.held()], [1, true, false], name);
      await k.hit(enter); assert.equal(k.t.top.page, 'items', 'and then it pauses again');
    }
  });

  test(`ENG-003: ${enter} is left to the browser on links, buttons, fields and dialogs, and with Ctrl, Alt or Cmd`, async () => {
    const k = await game();
    for (const typing of [false, true]) {
      for (const inside of ['button', 'a', 'input', 'textarea', 'select', 'dialog']) {
        assert.equal(k.down(enter, { inside }), false, inside); k.up(enter, { inside }); await k.t.step(3);
        if (typing) assert.ok(k.t.top.typing, inside); else assert.equal(k.t.top, k.t.w, inside);
      }
      if (!typing) for (const more of ['ctrlKey', 'altKey', 'metaKey']) { assert.equal(k.down(enter, { [more]: true }), false, more); k.up(enter); await k.t.step(3); assert.equal(k.t.top, k.t.w, more); }
      if (!typing) { await k.hit('KeyZ'); assert.ok(k.t.top.typing); }
    }
  });
}

test('ENG-003: with both Enter keys down it is one press, until both are up', async () => {
  const k = await game();
  k.down('Enter'); await k.t.step(2); k.down('NumpadEnter'); await k.t.step(2); assert.equal(k.t.top.page, 'items');
  k.up('Enter'); await k.t.step(2); assert.equal(k.held(), true);
  k.up('NumpadEnter'); await k.t.step(2); assert.deepEqual([k.held(), k.t.top.page], [false, 'items']);
});

test('a game that asks for this very engine opens, and one that asks for the next is told to wait', () => {
  const [a, b, c] = VERSION.split('.').map(Number), asks = (v) => tooOld({ 'main.quest': `game "X"\n  engine ${v}\n` });
  assert.equal(asks(VERSION), null); assert.equal(asks(`${a}.${b}`), null);
  assert.match(asks(`${a}.${b}.${c + 1}`), new RegExp(`needs engine ${a}.${b}.${c + 1} or newer, and this is engine ${VERSION}`));
});
