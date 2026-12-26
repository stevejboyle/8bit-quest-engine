// The map page of the pause screen: every room of this map or dungeon, how they join, and what is known about them.

// The maps that belong together and that the hero knows of: a dungeon's floors, or just this map.
export function floors(w) {
  if (!w.map.dungeon) return [w.map];
  const chart = w.state.charts[w.map.dungeon] || {};
  return Object.values(w.game.maps).filter((m) => m.dungeon === w.map.dungeon && (m === w.map || chart.map || m.rooms.some((r, ry) => r.some((id, rx) => id && w.state.seen[`${m.id}/${rx},${ry}`]))));
}

const key = (map, rx, ry) => `${map.id}/${rx},${ry}`;

// How two neighbours join: 'open', 'lock', or '' if the hero can't tell. Weak and false walls stay secret.
function join(w, map, a, b, down) {
  const cells = [], art = [w.artOf(a.room), w.artOf(b.room)];
  for (let i = 0; i < (down ? 16 : 12); i++) {
    const at = down ? [[i, 11], [i, 0]] : [[15, i], [0, i]];
    if (at.some(([x, y], n) => w.game.tiles[art[n][y][x]].solid)) continue;
    const bars = [a, b].flatMap((r, n) => r.room.actors.filter((s, k) => ['lock', 'crack', 'falsewall', 'bush'].includes(s.type) && s.y === at[n][1] && (s.x === at[n][0] || (s.wide && s.x + 1 === at[n][0])) && !w.flag(`${key(map, r.rx, r.ry)}/${s.id || k}/gone`)));
    cells.push(!bars.length ? 'open' : bars.every((s) => s.type === 'lock') ? 'lock' : '');
  }
  return cells.includes('open') ? 'open' : cells.includes('lock') ? 'lock' : '';
}

// Works out what the page shows. Done once when it opens.
export function chartOf(w, map) {
  const known = w.state.charts[map.dungeon] || {}, rooms = [], links = [];
  map.rooms.forEach((row, ry) => row.forEach((id, rx) => {
    if (!id) return;
    const room = w.game.rooms[id], k = key(map, rx, ry), seen = !!w.state.seen[k];
    const stairs = seen && (room.warps.length > 0 || room.actors.some((s) => s.type === 'stairs' && (!s.appears || w.flag(`${k}/${s.appears}`)) && (!s.when || s.when(w.state))));
    rooms.push({ rx, ry, room, seen, shown: seen || !!(map.dungeon && known.map), stairs, goal: !!known.compass && id === map.goal });
  }));
  const at = (rx, ry) => rooms.find((r) => r.rx === rx && r.ry === ry);
  for (const a of rooms) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const b = at(a.rx + dx, a.ry + dy);
    if (!b || (!a.shown && !b.shown) || a.room.maze || b.room.maze) continue;
    const how = join(w, map, a, b, !!dy);
    if (how) links.push({ rx: a.rx, ry: a.ry, dy, how });
  }
  return { map, rooms, links, cols: Math.max(...map.rooms.map((r) => r.length)), rows: map.rooms.length };
}

export function drawChart(g, c, w, frame) {
  g.text(c.map.label, 24, 62, 0x28);
  const cw = Math.min(26, Math.floor(208 / c.cols)), ch = Math.min(18, Math.floor(118 / c.rows)), gap = cw > 8 && ch > 8 ? 4 : 1;
  const x0 = 24 + (208 - cw * c.cols >> 1), y0 = 80 + (118 - ch * c.rows >> 1), blink = frame % 40 < 26;
  for (const r of c.rooms) {
    const x = x0 + r.rx * cw, y = y0 + r.ry * ch, here = c.map === w.map && r.rx === w.rx && r.ry === w.ry;
    // Off the chart, a dungeon keeps its secrets, but outdoors a dot marks where there is more to see.
    if (r.shown) g.rect(x, y, cw - gap, ch - gap, here ? 0x2a : r.seen ? 0x10 : 0x02);
    else if (!c.map.dungeon) g.rect(x + (cw - gap >> 1), y + (ch - gap >> 1), 2, 2, 0x2d);
    const mx = x + (cw - gap >> 1) - 2, my = y + (ch - gap >> 1) - 2;
    if (gap > 1 && r.stairs) g.rect(x + 2, y + 2, 4, 4, 0x0f);
    if (r.goal && blink) g.rect(mx, my, 5, 5, 0x16);
  }
  if (gap > 1) for (const l of c.links) {
    const x = x0 + l.rx * cw, y = y0 + l.ry * ch, code = l.how === 'lock' ? 0x28 : 0x10;
    if (l.dy) g.rect(x + (cw - gap >> 1) - 2, y + ch - gap, 4, gap, code); else g.rect(x + cw - gap, y + (ch - gap >> 1) - 2, gap, 4, code);
  }
}
