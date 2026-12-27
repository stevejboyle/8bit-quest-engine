// The story commands: what can go inside a character, an event or a scene.
// Each entry checks its line while the file loads, then returns an async function that runs it.
import { QuestError, parseExpr, READ_ONLY, CLOCK_WORDS } from './parse.js';
import { DIRS } from '../engine/input.js';
import { addKeys } from '../engine/state.js';
import { WEATHERS } from '../engine/sky.js';

const TILE = 16;
const fail = (n, m) => { throw new QuestError(m, n.at); };

export function compileBlock(nodes, ctx) {
  const steps = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.tokens[0]?.str !== undefined) { steps.push(commands.say(n, ctx, n.tokens)); continue; }
    const word = n.tokens[0]?.word, args = n.tokens.slice(1);
    if (word === 'else') fail(n, '"else" has no "if" right above it.');
    if (word === 'if') {
      const arms = [{ test: expr(args, n, ctx), body: compileBlock(needBody(n), ctx) }];
      while (nodes[i + 1]?.tokens[0]?.word === 'else') {
        const e = nodes[++i], isIf = e.tokens[1]?.word === 'if';
        if (e.tokens.length > 1 && !isIf) fail(e, 'Write "else" on its own, or "else if ...".');
        arms.push({ test: isIf ? expr(e.tokens.slice(2), e, ctx) : () => 1, body: compileBlock(needBody(e), ctx) });
        if (!isIf) break;
      }
      steps.push(async (w, self) => { const a = arms.find((x) => x.test(w.state)); return a && a.body(w, self); });
      continue;
    }
    const make = Object.hasOwn(commands, word ?? '') && commands[word];
    if (!make) fail(n, `Unknown command "${word ?? n.text}".${ctx.guess(word, [...Object.keys(commands), 'if', 'else'])}`);
    if (n.children.length && word !== 'ask' && word !== 'repeat') fail(n.children[0], `"${word}" can't have indented lines under it.`);
    steps.push(make(n, ctx, args));
  }
  // A step returning 'stop' ends the whole script.
  return async (w, self) => { for (const s of steps) if (await s(w, self) === 'stop') return 'stop'; };
}

function needBody(n) { if (!n.children.length) fail(n, 'Put something indented under this line.'); return n.children; }
function expr(toks, n, ctx) {
  return ctx.condition(toks, n).test;
}
const words = (args, n, min, max, form) => {
  const w = args.map((a) => a.word);
  if (w.includes(undefined) || w.length < min || w.length > max) fail(n, `Write it as: ${form}`);
  return w;
};
const number = (v, n) => { if (!/^\d+(\.\d+)?$/.test(v)) fail(n, `"${v}" should be a number.`); return +v; };
const direction = (v, n) => { if (!(v in DIRS)) fail(n, `"${v}" should be up, down, left or right.`); return v; };

// Reads which tiles to change: `X Y "."`, `X Y WIDTH HEIGHT "."`, or `"~" "."` to swap every one of a kind.
// Returns a function of (tile, x, y) that gives the new tile, or nothing to leave it.
export function tilePatch(args, n, ctx, form) {
  const strs = args.filter((a) => a.str !== undefined).map((a) => a.str), nums = args.filter((a) => a.str === undefined).map((a) => a.word);
  if (args.at(-1)?.str === undefined || strs.length + (nums.length ? 0 : -1) !== 1 || ![0, 2, 4].includes(nums.length) || nums.includes(undefined)) fail(n, `Write it as: ${form}`);
  strs.forEach((ch) => ctx.needTile(ch, n));
  const to = strs.at(-1);
  if (!nums.length) return (ch) => (ch === strs[0] ? to : null);
  const [x, y, w = 1, h = 1] = nums.map((v) => number(v, n));
  if (x + w > 16 || y + h > 12 || !w || !h) fail(n, 'That reaches outside the room. X goes from 0 to 15 and Y from 0 to 11.');
  return (ch, cx, cy) => (cx >= x && cx < x + w && cy >= y && cy < y + h ? to : null);
}

// Fills {name} in text with a variable, or coins, keys and so on.
export function fill(text, n, ctx) {
  ctx.checkText(text, n);
  const parts = text.split(/\{([^}]*)\}/).map((p, i) => (i % 2 ? expr(p.trim().split(/\s+/).map((word) => ({ word })), n, ctx) : p));
  return (s) => parts.map((p) => (typeof p === 'string' ? p : p(s))).join('');
}

function who(w, name) {
  if (name === 'hero') return w.player;
  return w.actors.find((a) => a.tag === name && !a.dead);
}

export const commands = {
  // say "Hello"   or   say "Elder" "Hello"   (or just "Hello" on its own line)
  say(n, ctx, args) {
    const strs = args.map((a) => a.str);
    if (!strs.length || strs.length > 2 || strs.includes(undefined)) fail(n, 'Write it as: say "Text"  or  say "Name" "Text"');
    const text = fill(strs.at(-1), n, ctx), name = strs.length === 2 ? strs[0] : null;
    return (w, self) => w.say(text(w.state), name ?? self?.name);
  },
  // narrate "Text": a line with nobody's name on it
  narrate(n, ctx, args) {
    if (args.length !== 1 || args[0].str === undefined) fail(n, 'Write it as: narrate "Text"');
    const text = fill(args[0].str, n, ctx);
    return (w) => w.say(text(w.state));
  },
  // ask "Question?" with `option "Answer"` lines under it. Backing out picks the last option.
  ask(n, ctx, args) {
    if (args.length !== 1 || args[0].str === undefined) fail(n, 'Write it as: ask "Question?"');
    const q = fill(args[0].str, n, ctx);
    const opts = needBody(n).map((o) => {
      if (o.tokens[0]?.word !== 'option' || o.tokens[1]?.str === undefined) fail(o, 'Only option "Answer" lines can go under "ask".');
      if (o.tokens[1].str.length > 24) fail(o, 'Keep an option to 24 letters or fewer, so it fits.');
      ctx.checkText(o.tokens[1].str, o);
      const extra = o.tokens.slice(2);
      if (extra.length && extra[0].word !== 'when') fail(o, 'After the answer you can only add: when <condition>');
      return { label: o.tokens[1].str, when: extra.length ? expr(extra.slice(1), o, ctx) : null, body: compileBlock(o.children, ctx) };
    });
    if (opts.length > 6) fail(n, 'A question can have 6 options at most.');
    return async (w, self) => {
      const open = opts.filter((o) => !o.when || o.when(w.state));
      if (!open.length) return;
      const i = await w.ask(q(w.state), open.map((o) => o.label), self?.name);
      return open[i < 0 ? open.length - 1 : i].body(w, self);
    };
  },
  // give ITEM [COUNT] [quietly]
  give(n, ctx, args) {
    const quiet = args.at(-1)?.word === 'quietly';
    const [id, c] = words(quiet ? args.slice(0, -1) : args, n, 1, 2, 'give ITEM  or  give ITEM 3');
    ctx.need('item', id, n);
    const count = c === undefined ? undefined : number(c, n);
    return async (w) => { if (quiet) w.collect(id, count); else await w.give(id, count); };
  },
  // equip ITEM: puts it in the hero's hand, ready for the B button, if they have it
  equip(n, ctx, args) {
    const [id] = words(args, n, 1, 1, 'equip ITEM');
    if (!ctx.need('item', id, n).equip) fail(n, `"${id}" isn't used with the B button.`);
    return async (w) => { if (w.state.items[id]) w.state.equipped = id; };
  },
  // take ITEM [COUNT|all]
  take(n, ctx, args) {
    const [id, c = '1'] = words(args, n, 1, 2, 'take ITEM  or  take ITEM 3  or  take ITEM all');
    const kind = ctx.need('item', id, n)?.kind, count = c === 'all' ? Infinity : number(c, n);
    return async (w) => {
      const s = w.state;
      if (kind === 'coins') s.coins = Math.max(0, s.coins - count);
      else if (kind === 'key') addKeys(s, -count);
      else {
        s.items[id] = Math.max(0, (s.items[id] || 0) - count);
        if (!s.items[id]) { delete s.items[id]; if (s.equipped === id) w.game.nextItem(w, 1); }
      }
    };
  },
  // set NAME   or   set NAME = VALUE
  set(n, ctx, args) {
    const name = args[0]?.word ?? args[0]?.key;
    if (!name || !/^[A-Za-z]\w*$/.test(name)) fail(n, 'Write it as: set NAME  or  set NAME = VALUE');
    if (READ_ONLY.has(name)) fail(n, `"${name}" is built in. Use give, take, heal or hurt to change it.`);
    if (ctx.clock && Object.hasOwn(CLOCK_WORDS, name)) fail(n, `"${name}" is built in. Use time to change it.`);
    ctx.writesVar(name);
    let value = () => 1;
    if (args[0].key) value = expr([{ word: args[0].value }, ...args.slice(1)], n, ctx);
    else if (args.length > 1) { if (args[1].word !== '=') fail(n, 'Write it as: set NAME = VALUE'); value = expr(args.slice(2), n, ctx); }
    return async (w) => { w.state.vars[name] = value(w.state); };
  },
  clear(n, ctx, args) {
    const [name] = words(args, n, 1, 1, 'clear NAME');
    ctx.writesVar(name);
    return async (w) => { delete w.state.vars[name]; };
  },
  heal(n, ctx, args) {
    const [v = 'all'] = words(args, n, 0, 1, 'heal 2  or  heal all');
    const amount = v === 'all' ? Infinity : number(v, n);
    return async (w) => { w.heal(amount); w.sfx('heal'); };
  },
  hurt(n, ctx, args) {
    const amount = number(words(args, n, 1, 1, 'hurt 1')[0], n);
    // A story moment can hurt, but never finishes the hero off.
    return async (w) => { w.lose(amount, 1); w.sfx('hurt'); w.shake = 10; };
  },
  // wait 60 is one second
  wait(n, ctx, args) { const f = number(words(args, n, 1, 1, 'wait 60')[0], n); return (w) => w.engine.wait(Math.max(1, f)); },
  music(n, ctx, args) {
    const [id] = words(args, n, 1, 1, 'music SONG  or  music none');
    if (id !== 'none') ctx.need('song', id, n);
    return async (w) => { if (id === 'none') w.engine.audio.stop(); else w.engine.audio.play(id); };
  },
  sound(n, ctx, args) { const [id] = words(args, n, 1, 1, 'sound NAME'); ctx.need('sound', id, n); return async (w) => w.sfx(id); },
  shake(n, ctx, args) { const [f = '20'] = words(args, n, 0, 1, 'shake 20'); const v = number(f, n); return async (w) => { w.shake = v; }; },
  // light: lights up a dark room until the hero leaves. darken puts it out again.
  light(n, ctx, args) { words(args, n, 0, 0, 'light'); return async (w) => { w.lit = true; }; },
  darken(n, ctx, args) { words(args, n, 0, 0, 'darken'); return async (w) => { w.lit = false; }; },
  // quest NAME  or  quest NAME done, with an optional `quietly`: writes it in the journal, or ticks it off
  quest(n, ctx, args) {
    const quiet = args.at(-1)?.word === 'quietly', form = 'quest NAME  or  quest NAME done';
    const [id, done] = words(quiet ? args.slice(0, -1) : args, n, 1, 2, form);
    if (done !== undefined && done !== 'done') fail(n, `Write it as: ${form}`);
    ctx.need('quest', id, n);
    ctx.begins(id);
    return async (w) => w.quest(id, done || 'open', quiet);
  },
  // time 20  or  time dawn  or  time dusk, with an optional `quietly`: moves on to that hour. time stop and time go hold the clock.
  time(n, ctx, args) {
    const form = 'time 20  or  time dawn  or  time dusk  or  time stop  or  time go';
    if (!ctx.clock) fail(n, 'This game has no clock. Add a line to its game block: clock');
    const quiet = args.at(-1)?.word === 'quietly', [to] = words(quiet ? args.slice(0, -1) : args, n, 1, 1, form);
    if (to === 'stop' || to === 'go') return async (w) => { w.state.clockStopped = to === 'stop'; };
    const hour = to === 'dawn' || to === 'dusk' ? ctx.clock[to] : number(to, n);
    if (hour > 23 || hour % 1) fail(n, 'The hour goes from 0, for midnight, to 23.');
    return async (w) => { if (quiet) w.skipTo(hour); else await w.engine.transition(() => w.skipTo(hour)); };
  },
  // weather rain  or  weather back, with an optional `in MAP`. It stays that way until `weather back`.
  weather(n, ctx, args) {
    const [kind, where, map] = words(args, n, 1, 3, 'weather rain  or  weather rain in MAP  or  weather back');
    if (kind !== 'back' && !WEATHERS.includes(kind)) fail(n, `"${kind}" isn't a kind of weather. Use ${WEATHERS.join(', ')}, or back.${ctx.guess(kind, WEATHERS)}`);
    if (where && (where !== 'in' || !map)) fail(n, 'Put the map last: weather rain in MAP');
    if (map) ctx.need('map', map, n);
    return async (w) => { const id = map || w.mapId; if (kind === 'back') delete w.state.skies[id]; else w.state.skies[id] = kind; };
  },
  // change X Y "."  or  change X Y WIDTH HEIGHT "."  or  change "~" "."  or  change back, with an optional `in ROOM` at the end
  change(n, ctx, args) {
    let room = null;
    const i = args.findIndex((a) => a.word === 'in');
    if (i >= 0) {
      if (i !== args.length - 2) fail(n, 'Put the room last: change "~" "s" in ROOM');
      room = args[i + 1].word; ctx.need('room', room, n); args = args.slice(0, i);
    }
    ctx.changes(room);
    if (args.length === 1 && args[0].word === 'back') return async (w) => w.change(room, null);
    const next = tilePatch(args, n, ctx, 'change X Y "."  or  change X Y WIDTH HEIGHT "."  or  change "~" "."');
    return async (w) => w.change(room, next);
  },
  // checkpoint: the hero comes back here after falling, until they enter another place
  checkpoint(n, ctx, args) { words(args, n, 0, 0, 'checkpoint'); return async (w) => { w.markSpot(); w.state.checkpoint = { ...w.state.at }; }; },
  // raise ITEM N: lets the hero carry that many more
  raise(n, ctx, args) {
    const [id, c] = words(args, n, 2, 2, 'raise ITEM 4');
    ctx.need('item', id, n);
    const more = number(c, n);
    if (!ctx.item(id).max) fail(n, `"${id}" has no max=, so there is no limit to raise.`);
    return async (w) => { const l = w.state.limits; l[id] = (l[id] || w.game.items[id].max) + more; };
  },
  // spawn ENEMY X Y: brings an enemy into the room
  spawn(n, ctx, args) {
    const [id, x, y] = words(args, n, 3, 3, 'spawn ENEMY X Y');
    ctx.need('enemy', id, n);
    const at = { x: number(x, n), y: number(y, n) };
    if (at.x > 15 || at.y > 11) fail(n, 'X goes from 0 to 15 and Y from 0 to 11.');
    return async (w) => { const a = w.spawn({ type: `enemy:${id}`, ...at }); w.spawn({ type: 'puff', px: a.x, py: a.y }); if (!a.invincible) w.hadEnemies = true; };
  },
  // signal NAME: things in the room with appears=NAME or opens=NAME respond, and so does `on NAME`
  signal(n, ctx, args) { const [e] = words(args, n, 1, 1, 'signal NAME'); return async (w) => w.emit(e); },
  // remove ID: takes something with id=ID out of the room for good
  remove(n, ctx, args) {
    const [id] = words(args, n, 1, 1, 'remove ID');
    ctx.needId(id, n);
    return async (w) => { const a = who(w, id); if (a) { w.forget(a); w.spawn({ type: 'puff', px: a.x, py: a.y }); } };
  },
  face(n, ctx, args) {
    const [id, d] = words(args, n, 2, 2, 'face ID up');
    direction(d, n); if (id !== 'hero') ctx.needId(id, n);
    return async (w) => { const a = who(w, id); if (a) { a.dir = d; a.face = d; } };
  },
  // walk ID left 3: moves a character, or `hero`, that many tiles
  walk(n, ctx, args) {
    const [id, d, c = '1'] = words(args, n, 2, 3, 'walk ID up 3');
    direction(d, n); if (id !== 'hero') ctx.needId(id, n);
    const tiles = number(c, n);
    return async (w) => {
      const a = who(w, id), [dx, dy] = DIRS[d];
      if (!a) return;
      a.dir = d; a.face = d;
      for (let i = 0; i < tiles * TILE; i++) {
        const nx = a.x + dx, ny = a.y + dy;
        if (nx < 0 || ny < 0 || nx > 240 || ny > 176) break;
        a.x = nx; a.y = ny; a.t = (a.t || 0) + 1; if (a.step !== undefined) a.step++;
        await w.engine.wait(1);
      }
      if (a.home) a.home = [a.x, a.y];
    };
  },
  // warp MAP [ROOM] X Y [DIR]
  warp(n, ctx, args) {
    const to = ctx.place(args, n);
    return async (w) => { w.sfx('stairs'); await w.engine.transition(() => w.load(to())); return 'stop'; };
  },
  // run SCENE
  run(n, ctx, args) {
    const [id] = words(args, n, 1, 1, 'run SCENE');
    ctx.need('scene', id, n);
    return async (w, self) => { if (await w.game.scenes[id](w, self) === 'stop' && w.game.ended) return 'stop'; };
  },
  repeat(n, ctx, args) {
    const times = expr(args, n, ctx), body = compileBlock(needBody(n), ctx);
    return async (w, self) => { for (let i = times(w.state); i > 0; i--) if (await body(w, self) === 'stop') return 'stop'; };
  },
  // stop: ends this script early
  stop(n, ctx, args) { words(args, n, 0, 0, 'stop'); return async () => 'stop'; },
  save(n, ctx, args) {
    words(args, n, 0, 0, 'save');
    return async (w) => { const ok = w.game.save(w); w.sfx(ok ? 'heal' : 'deny'); await w.say(ok ? 'Your journey is saved.' : 'This browser would not let the game save.'); };
  },
  // finish "Closing words": ends the game and returns to the title
  finish(n, ctx, args) {
    if (args.some((a) => a.str === undefined)) fail(n, 'Write it as: finish "Closing words"');
    const texts = args.map((a) => fill(a.str, n, ctx));
    return async (w) => { w.game.ended = true; await w.engine.transition(() => w.engine.replaceAll(w.game.endingScene(w, texts.map((t) => t(w.state))))); return 'stop'; };
  },
};
