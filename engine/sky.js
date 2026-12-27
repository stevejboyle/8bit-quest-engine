// The time of day and the weather, worked out from the saved state. Drawing them is in weather.js.
// A game has a clock only if its script gives it one. `state.clock` counts minutes since midnight before day 1.
export const WEATHERS = ['clear', 'rain', 'storm', 'fog', 'snow'];
const DAY = 24 * 60, SPELL = 3 * 60;   // the weather may turn every three hours
const SPELL_FRAMES = 2 * 60 * 60;      // or every two minutes of play, in a game with no clock

export const hourOf = (s) => Math.floor(s.clock / 60) % 24;
export const dayOf = (s) => Math.floor(s.clock / DAY) + 1;
export const isNight = (clock, s) => hourOf(s) < clock.dawn || hourOf(s) >= clock.dusk;
export const clockText = (s) => `Day ${dayOf(s)}, ${hourOf(s) % 12 || 12} ${hourOf(s) < 12 ? 'AM' : 'PM'}`;

// One step of play. `minutes` is how long a whole day takes.
export function tick(clock, s) { if (!s.clockStopped) s.clock += DAY / (clock.minutes * 60 * 60); }
// Moves on to the next time it is that hour.
export function skipTo(s, hour) {
  const at = Math.floor(s.clock / DAY) * DAY + hour * 60;
  s.clock = at > s.clock ? at : at + DAY;
}

// How dark the sky is: 0 by day, 1 and 2 as the light goes or comes back, 3 at night.
export function darkness({ dawn, dusk }, s) {
  const h = hourOf(s);
  if (h === dusk - 1 || h === dawn) return 1;
  if (h === dusk || h === dawn - 1) return 2;
  return h > dusk || h < dawn ? 3 : 0;
}

// A number from 0 up to 1 that is always the same for the same text.
function chance(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// The weather on a map: what a script last set, or else picked from the map's own odds for this spell.
export function weatherOn(game, s, id) {
  if (s.skies[id]) return s.skies[id];
  const odds = game.maps[id]?.weather;
  if (!odds) return 'clear';
  if (odds.length === 1) return odds[0][0];
  const spell = game.clock ? Math.floor(s.clock / SPELL) : Math.floor(s.frames / SPELL_FRAMES);
  let r = chance(`${s.seed}/${id}/${spell}`) * odds.reduce((n, [, odd]) => n + odd, 0);
  return (odds.find(([, odd]) => (r -= odd) < 0) || odds[0])[0];
}
