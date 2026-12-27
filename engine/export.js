// A player's progress as a file for someone else to read: a summary in plain words, then the whole save.
// It only tells what the player has already met, so the summary spoils no story for them.
import { entries } from './journal.js';
import { fit, roomKey } from './saves.js';
import { VERSION } from '../quest/version.js';

function summary(game, s) {
  // Only for counting, so that the save goes out just as it is.
  s = structuredClone(s); fit(game, s);
  const map = game.maps[s.at.map], rooms = {};
  // Maps can share a name, such as the insides of houses, and are then counted together.
  for (const m of Object.values(game.maps)) {
    const count = rooms[m.label] ||= { seen: 0, all: 0 };
    m.rooms.forEach((row) => row.forEach((room) => { if (room) { count.all++; count.seen += !!s.seen[roomKey(room)]; } }));
  }
  return {
    place: map?.label || s.at.map, room: map?.rooms[s.at.ry]?.[s.at.rx] || null,
    minutes: Math.floor(s.frames / 3600), hearts: `${s.hp / 2} of ${s.maxHp / 2}`, coins: s.coins,
    items: Object.entries(s.items).map(([id, n]) => `${game.items[id]?.label || id}${n > 1 ? ` x${n}` : ''}`),
    journal: entries(game, s).map((q) => `${q.title}: ${q.done ? 'done' : 'open'}`),
    evidence: Object.keys(s.clues).map((id) => game.clues[id]?.title || id),
    roomsSeen: Object.fromEntries(Object.entries(rooms).filter(([, c]) => c.seen).map(([label, c]) => [label, `${c.seen} of ${c.all}`])),
  };
}

// `from` says whether this is the game being played or the last save. `changed` names the scripts edited on the page.
export function progressFile(game, state, { from, changed = [], now = new Date() }) {
  return JSON.stringify({ kind: '8bit-quest progress', game: game.title, engine: VERSION, exported: now.toISOString(), from, changedScripts: changed, summary: summary(game, state), state }, null, 2) + '\n';
}
