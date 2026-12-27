// Every bit of chance in play comes from here: what an enemy does next, what it drops, and `random` in a script.
// Normally it is as random as the browser can make it. Given a seed, it gives the same numbers in the same order every
// time, so a test can play a game twice and see the same thing happen. Sound has its own randomness, so it can't disturb this.
let at = null;

export const seedLuck = (n) => { at = n === null ? null : n >>> 0; };
// Where the seeded numbers have got to, or null without a seed. Give it to `seedLuck` to carry on from there.
export const luckAt = () => at;

// A number from 0 up to, but not including, 1.
export function chance() {
  if (at === null) return Math.random();
  at = (at + 0x6D2B79F5) >>> 0;
  let t = at;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
