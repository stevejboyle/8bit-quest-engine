// When a room's scripts run, and what becomes of them if something gets in the way. The World keeps the line (`queue`) and
// says whether one is running (`busy`). Everything here works on that. The guide has the same rules for authors, under Events.
//
// One step of play goes in this order. Nothing on the list starts before what is above it is over:
//   1. an autosave that had to wait for a script to end
//   2. scripts in line, one at a time: first the scene of a countdown that ran out, then the rest as they came
//   3. a save that a script asked for
//   4. falling, if the hero has no hearts left
//   5. the hero, then everyone else, moves and hits. The last enemy beaten sends `clear`
//   6. warps, stairs and the edges of the room
//
// Some scripts must run. Those that answer something that happens once and is remembered (`clear`, `switch`, a signal), an
// enemy's `on defeat` and `on beaten`, and what comes with a chest, a treasure or something bought. They are marked `must`,
// and they run before the hero can leave. The others, such as `enter`, `step` and `hour`, can be dropped by leaving: they
// come round again, and one with `once` is only used up when it starts.
export const must = (script) => Object.assign(script, { must: true });

// Lines up the room's scripts for an event.
export function trigger(w, event, test = () => true, remembered = false) {
  (w.room.events || []).forEach((ev) => {
    const id = `${w.roomKey}/${ev.mark}`;
    if (ev.on !== event || !test(ev) || (ev.once && w.flag(id)) || (ev.when && !ev.when(w.state))) return;
    const script = async () => { if (ev.once) w.setFlag(id); return ev.script(w); };
    w.queue.push(remembered ? must(script) : script);
  });
}

// Something happened in this room that is remembered. Hidden things appear and shutters open. Only the first time counts.
export function emit(w, event) {
  if (w.flag(`${w.roomKey}/${event}`)) return;
  w.setFlag(`${w.roomKey}/${event}`);
  const show = w.pending.filter((s) => s.appears === event);
  w.pending = w.pending.filter((s) => s.appears !== event);
  show.forEach((s) => { const a = w.spawn(s); w.spawn({ type: 'puff', px: a.x, py: a.y }); });
  let opened = false;
  for (const a of w.actors) if (a.opens === event) { a.open?.(w); opened = true; }
  if (show.length || opened) w.sfx('secret');
  trigger(w, event, undefined, true);
}

// Runs a script with the world paused. If one is running already, this one waits for its turn.
export async function run(w, script, halfway) {
  if (w.busy) { w.queue.push(must(script)); return; }
  w.busy = true; w.telling = true;
  w.ui.top = w.player.y > halfway;
  try { await script(w); } finally { w.busy = false; w.telling = false; w.cut = false; }
}

// Runs whatever must run before the hero leaves the room, because leaving clears the line.
export async function settle(w) {
  for (let i; (i = w.queue.findIndex((s) => s.must)) >= 0 && !w.game.ended;) {
    const [script] = w.queue.splice(i, 1);
    await script(w);
    w.cut = false; // a countdown that cut this one short has nothing against the next
  }
}

// Takes the hero somewhere else through a fade, once everything that must run has.
export async function leave(w, go, sound) {
  if (w.busy) return;
  w.busy = true;
  try {
    await null; // let this step finish first, since it may still beat the last enemy
    w.telling = true; await settle(w); w.telling = false;
    if (w.game.ended) return;
    sound?.();
    await w.engine.transition(go);
  } finally { w.busy = false; w.telling = false; }
}

// ---- saving ----
// A save made halfway through a script would forget the rest of it. So one that comes up while a script runs is made after it.
export function autosave(w) {
  if (!w.game.autosave || !w.state.frames) return;
  if (w.telling) w.autosaving = true; else w.game.save?.(w);
}
export async function saveNow(w) {
  w.saving = false;
  let ok = w.game.save(w);
  const later = ok ? null : w.game.landed?.(w);
  if (later) ok = await later;
  w.sfx(ok ? 'heal' : 'deny');
  await w.say(ok ? 'Your journey is saved.' : later ? 'Your journey isn\'t saved yet. Keep this page open.' : 'This browser would not let the game save.');
}

// Starts the next thing in line, if there is any. Says whether it did.
export function next(w) {
  if (w.autosaving) { w.autosaving = false; w.game.save?.(w); }
  const script = w.queue.shift() || (w.saving && (() => saveNow(w)));
  if (script) w.run(script);
  return !!script;
}
