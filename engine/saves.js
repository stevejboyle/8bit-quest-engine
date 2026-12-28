// How a save finds its way in a game whose scripts have changed since. World calls `fit` on every state it is given.
//
// Rooms go by their names, so a map can be redrawn. Things in them go by their id=, or else by what they are and where
// they stand, such as chest_5_6. Events that happen once go by their own line. None of it depends on the order of the script.
export const roomKey = (id) => `@${id}`;

// Things that are remembered once used up, and what is written after their name.
const KEEPS = { chest: 'looted', treasure: 'gone', lock: 'gone', crack: 'gone', bush: 'gone' };
export function keeps(spec) {
  if (spec.type === 'sale') return spec.once ? 'gone' : '';
  return spec.carries ? 'carried/gone' : KEEPS[spec.type] || '';
}
const ownName = (spec) => `${spec.type.replace(/:.*/, '')}_${spec.x}_${spec.y}`;

// Gives everything in a room the `mark` that saves know it by. Returns the things that share one with another.
export function nameAll(room) {
  const taken = new Map(), unsure = [];
  for (const a of room.actors) if (a.id) {
    const twin = taken.get(a.id);
    // Two versions of one thing, each with its own `when`, may well share an id on purpose.
    if (twin && keeps(a) && keeps(twin) && !(a.when && twin.when)) unsure.push(a);
    taken.set(a.mark = a.id, a);
  }
  for (const a of room.actors) if (!a.id) {
    const name = ownName(a);
    let n = 1; a.mark = name;
    while (taken.has(a.mark)) a.mark = `${name}_${++n}`;
    if (n > 1 && keeps(a)) unsure.push(a);
    taken.set(a.mark, a);
  }
  const lines = {};
  for (const e of room.events) { const n = lines[e.line] = (lines[e.line] || 0) + 1; e.mark = e.line + (n > 1 ? ` #${n}` : ''); }
  return unsure;
}

// Saves from before engine 0.2.3 go by places on the map and by the order of the script. This adds the names, going by the
// script as it is now, and leaves the old notes in place. Returns those that no longer fit anything, which are passed over.
function addNames(game, s) {
  const lost = [];
  for (const [id, { map, rx, ry }] of Object.entries(game.spots)) {
    const was = `${map}/${rx},${ry}`, now = roomKey(id), room = game.rooms[id];
    if (s.seen[was]) s.seen[now] = true;
    for (const k of Object.keys(s.flags)) {
      if (!k.startsWith(was + '/')) continue;
      const what = k.slice(was.length + 1), [, n, rest] = /^(\d+)\/(.+)$/.exec(what) || [], ev = /^event(\d+)$/.exec(what);
      if (ev) { const e = room.events[ev[1]]; if (e?.once) s.flags[`${now}/${e.mark}`] = true; else lost.push(k); }
      else if (n) { const a = room.actors[n]; if (a && keeps(a) === rest) s.flags[`${now}/${a.mark}/${rest}`] = true; else lost.push(k); }
      else s.flags[`${now}/${what}`] = true;
    }
  }
  s.named = true;
  return lost;
}

// Something that has been given an id since is still the same thing.
function followIds(game, s) {
  for (const [id, room] of Object.entries(game.rooms)) for (const a of room.actors) {
    const what = a.id && keeps(a), old = what && `${roomKey(id)}/${ownName(a)}/${what}`;
    if (!what || !s.flags[old] || room.actors.some((b) => b.mark === ownName(a))) continue;
    s.flags[`${roomKey(id)}/${a.id}/${what}`] = true;
    delete s.flags[old];
  }
}

// Where a remembered place is now, or null if it's gone.
function find(game, spot) {
  if (!spot) return null;
  const now = Object.hasOwn(game.spots, spot.room ?? '') ? { ...spot, ...game.spots[spot.room] } : spot;
  const room = game.maps[now.map]?.rooms[now.ry ?? 0]?.[now.rx ?? 0];
  // A room taken out of the script may have had another put in its place.
  return room && (!spot.room || room === spot.room) && Number.isFinite(now.x) && Number.isFinite(now.y) ? { ...now, room } : null;
}

// The same for a checkpoint or an entrance. Before engine 1.0.2 these could be noted by their place on the map alone, and if it was
// redrawn since, another room may be there. One the hero has never seen is surely wrong. One they have seen can't be told from
// the right one, so it has to do.
function findSeen(game, s, spot) {
  const found = find(game, spot), sure = spot?.room || !Object.keys(s.seen).length;
  return found && (sure || s.seen[roomKey(found.room)]) ? found : null;
}

// Brings a save in line with the game. Returns { moved, lost }: whether the hero has to start somewhere other than where
// they were, and the old notes that fit nothing.
export function fit(game, s) {
  const lost = s.named ? [] : addNames(game, s);
  followIds(game, s);
  const at = find(game, s.at), checkpoint = findSeen(game, s, s.checkpoint), entrance = findSeen(game, s, s.entrance), start = find(game, game.start());
  s.at = at || (checkpoint ? { ...checkpoint } : start);
  s.checkpoint = checkpoint || { ...s.at };
  s.entrance = entrance || { ...s.checkpoint };
  return { moved: !at, lost };
}
