// Lantern Hollow from the title screen to the ending: a pilot that knows the way, but finds its own steps.
// If it falls, it tries again from where it wakes, as a player would.
import { pilot } from './pilot.mjs';

export async function playHollow(t) {
  const me = pilot(t), has = (id) => t.w.state.items[id] || 0, flag = (k) => t.w.flag(k);
  const said = [];
  const until = async (done, what, attempt) => { for (let i = 0; !done(); i++) { if (i > 40) throw new Error(`After 40 tries, still no luck with: ${what}.`); await attempt(); } said.push(what); };

  await t.step(5); await t.tap('a'); await t.until(() => t.w); await t.talk();
  await me.use('home', 8, 5);
  await until(() => has('gatekey'), 'the key in the wood', async () => { await me.to('wood'); if (await me.clear()) { await t.talk(); await me.use('wood', 5, 6); } });
  await me.use('gate', 7, 3);
  await until(() => flag('@crypt/bombchest/looted'), 'the bombs in the crypt', async () => { await me.to('crypt'); if (await me.clear()) { await t.talk(); await me.use('crypt', 7, 5); } });
  await until(() => flag('@pools/poolcrack/gone'), 'the weak wall', async () => {
    await me.face('pools', 7, 1, 'up'); await t.tap('b');
    const bomb = t.actor('bomb'); if (bomb) await me.flee(bomb.x + 8, bomb.y + 8, 90, () => bomb.dead);
  });
  await until(() => flag('@vault/switch'), 'the block puzzle', async () => {
    await me.to('vault', 7, 10);
    for (const [x, y, dir] of [[10, 6, 'left'], [9, 6, 'left'], [8, 6, 'up'], [8, 5, 'up'], [8, 4, 'up']]) await me.shove('vault', x, y, dir);
    await t.talk();
  });
  await me.use('vault', 7, 2);
  await until(() => flag('@hub/lock_7_0/gone'), 'the heavy door', () => me.use('hub', 7, 0));
  await until(() => flag('@throne/clear'), 'the king', () => fightKing(t, me));
  await t.talk();

  // Save on the pause screen, close the page, and carry on from the title.
  const won = { ...t.w.state.items };
  await t.tap('start', 2); await t.tap('a', 2); await t.tap('start', 2);
  await t.reload(); await t.step(5);
  if (t.w) throw new Error('Opening the page again should show the title.');
  await t.tap('a'); await t.until(() => t.w); await t.talk();
  said.push('a save and a fresh start');
  const kept = { ...t.w.state.items };

  await me.to('throne', 10, 5); await t.talk();
  await me.to('throne', 5, 5); await t.talk();
  said.push('the treasures');
  await me.use('village', 9, 8);
  if (!t.ended) throw new Error('The elder had the flame, but the story did not end.');
  said.push('the ending');
  return { said, won, kept };
}

// Drops a bomb wherever the king is about to land, and keeps clear. Out of bombs, it goes in with the sword.
async function fightKing(t, me) {
  await me.to('throne', 7, 9);
  const king = () => t.w.room.id === 'throne' && t.actor('enemy:gloopking');
  let last = null;
  while (king()) {
    if (!t.free) { await t.talk(); continue; }
    const k = king(), helper = me.foes().find((a) => a !== k);
    if (k.air && k.air !== last && k.air.n < 8) {
      last = k.air;
      if (t.w.state.items.bombs) await t.tap('b');
      const { x1, y1 } = k.air;
      await me.flee(x1 + 16, y1 + 15, 60, () => !king());
    } else if (helper && await me.swat(26)) continue;
    else if (!k.air && !t.w.state.items.bombs && !k.inv && k.rest - k.t > 25) {
      const f = me.near(999);
      if (!await me.swat(36) && f) { me.only(Math.abs(f.dx) > Math.abs(f.dy) ? (f.dx < 0 ? 'left' : 'right') : (f.dy < 0 ? 'up' : 'down')); await t.step(); }
    } else { me.only(null); await t.step(); }
  }
  // The room isn't won until the slimes he called are gone too.
  if (t.free && t.w.room.id === 'throne') await me.clear();
}
