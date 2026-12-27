import { keysHeld } from '../engine/state.js';
import { chance } from '../engine/luck.js';
import { WEATHERS, hourOf, dayOf, isNight, weatherOn } from '../engine/sky.js';
import { secondsLeft } from '../engine/countdown.js';

// Reads a .quest file into a tree of lines, using indentation. Knows nothing about games.
export class QuestError extends Error {
  constructor(message, at) {
    super(at ? `${at.file}, line ${at.line}: ${message}` : message);
    this.plain = message; this.at = at;
  }
}

const RAW = new Set(['art', 'sprite', 'layout']);  // blocks whose inner lines are pictures, not commands

// Splits a line into tokens: {word}, {str}, and {key, value} for key=value. Each notes where it starts and ends in the line.
export function tokens(text, at) {
  const out = [];
  const re = /\s*(?:\/\/.*$|([A-Za-z][\w-]*)=("(?:[^"\\]|\\.)*"|[^\s"]+)|"((?:[^"\\]|\\.)*)"|(->|<=|>=|!=|==|[()<>=+*/%-](?=\s|\(|\)|\d|\w|$)|[^\s"()]+|[()]))/y;
  const un = (s) => s.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1');
  let i = 0;
  while (i < text.length) {
    if (!text.slice(i).trim()) break;
    re.lastIndex = i;
    const m = re.exec(text);
    // `got` is the part of the line before the trouble.
    if (!m) throw Object.assign(new QuestError(text.slice(i).includes('"') ? 'A quoted text is missing its closing quote mark.' : `I can't read "${text.slice(i).trim()}".`, at), { got: out });
    const end = re.lastIndex, span = { from: i + /^\s*/.exec(m[0])[0].length, end };
    i = end;
    if (m[1]) out.push({ key: m[1], value: m[2][0] === '"' ? un(m[2].slice(1, -1)) : m[2], ...span });
    else if (m[3] !== undefined) out.push({ str: un(m[3]), ...span });
    else if (m[4]) out.push({ word: m[4], ...span });
  }
  return out;
}

// `report` is given each mistake. If it doesn't throw, reading carries on, and a line that couldn't be read whole, or placed for certain, is marked `broken`.
export function parseTree(source, file, report = (e) => { throw e; }) {
  const root = { children: [], indent: -1 };
  const stack = [root];
  let raw = null, tabs = false;
  source.split(/\r?\n/).forEach((full, n) => {
    const at = { file, line: n + 1 };
    if (!full.trim()) return;
    const lead = /^[ \t]*/.exec(full)[0];
    if (lead.includes('\t')) { tabs = true; report(new QuestError('Use spaces, not tabs, at the start of a line.', at)); }
    let indent = lead.replaceAll('\t', '  ').length;
    if (raw) {
      if (indent > raw.indent) { raw.rows.push(full.trim()); return; }
      raw = null;
    }
    if (full.trim().startsWith('//')) return;
    while (stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];
    let broken = false;
    const beside = parent.children[0]?.indent ?? indent;
    if (beside !== indent) {
      // A run of lines that are all out by the same amount is one mistake.
      if (parent.odd !== indent && !tabs) report(new QuestError('This line is indented differently from the lines around it.', at));
      parent.odd = indent;
      broken = !tabs;
      indent = beside;
    } else parent.odd = null;
    const node = { at, indent, text: full.trim(), tokens: [], children: [], broken };
    try { node.tokens = tokens(node.text, at); } catch (e) { node.tokens = e.got; node.broken = true; report(e); }
    parent.children.push(node);
    stack.push(node);
    if (RAW.has(node.tokens[0]?.word)) { node.rows = []; raw = node; }
  });
  return root.children;
}

// ---- expressions: `has key and coins >= 5`, `not met_elder`, `score + 1` ----
// Compiles to a function of (state) that returns a number. Collects names it uses into `uses`.
// Each function also carries `tree`, the same condition as nested lists such as ['and', ['has', 'key'], ['var', 'met']]. See reach.js.
// `uses.game` is the game being read. `uses.sky` is set if the answer changes with the time or weather, and `uses.luck` if it's random.
const BUILTIN = {
  coins: (s) => s.coins, keys: (s) => keysHeld(s), health: (s) => s.hp, max_health: (s) => s.maxHp, true: () => 1, false: () => 0,
};
export const READ_ONLY = new Set(Object.keys(BUILTIN));
// Built in only for a game with a clock, so other games can use these names for themselves.
export const CLOCK_WORDS = {
  hour: () => hourOf, day: () => dayOf, night: (clock) => (s) => +isNight(clock, s),
};

const as = (tree, f) => Object.assign(f, { tree });

export function parseExpr(toks, at, uses = { items: [], vars: [] }) {
  let i = 0;
  const peek = () => toks[i]?.word, next = () => toks[i++];
  const fail = (m) => { throw new QuestError(m, at); };
  const name = (what) => { const t = next(); if (!t?.word || !/^[A-Za-z]\w*$/.test(t.word)) fail(`"${what}" needs a name after it.`); return t.word; };
  function atom() {
    const t = next();
    if (!t) fail('This condition stops too early.');
    if (t.key) fail(`Use == to compare, as in "${t.key} == ${t.value}".`);
    if (t.word === undefined) fail('Text in quotes cannot be used in a condition.');
    const w = t.word;
    if (w === '(') { const v = or(); if (next()?.word !== ')') fail('A closing ) is missing.'); return v; }
    if (w === '-') { const v = atom(); return as(['neg', v.tree], (s) => -v(s)); }
    if (/^-?\d+(\.\d+)?$/.test(w)) { const v = +w; return as(['num', v], () => v); }
    if (w === 'has') { const id = name('has'); uses.items.push(id); return as(['has', id], (s) => (s.items[id] ? 1 : 0)); }
    if (w === 'count') { const id = name('count'); uses.items.push(id); return as(['count', id], (s) => s.items[id] || 0); }
    if (w === 'full') { const id = name('full'); uses.items.push(id); return as(['full', id], (s) => { const max = s.limits[id] || uses.max?.(id); return max && (s.items[id] || 0) >= max ? 1 : 0; }); }
    if (w === 'random') { uses.luck = true; const v = atom(); return as(['random', v.tree], (s) => 1 + Math.floor(chance() * v(s))); }
    if (BUILTIN[w]) return as(['built', w], (s) => BUILTIN[w](s));
    if (uses.game?.clock && Object.hasOwn(CLOCK_WORDS, w)) { uses.sky = true; return as(['clock', w], CLOCK_WORDS[w](uses.game.clock)); }
    // `weather rain`, or `weather rain in MAP`. On its own, "weather" is just a name.
    if (w === 'weather' && /^[A-Za-z]/.test(peek() ?? '') && !['and', 'or'].includes(peek())) {
      const kind = next().word;
      if (!WEATHERS.includes(kind)) fail(`"${kind}" isn't a kind of weather. Use ${WEATHERS.join(', ')}.`);
      let map = null;
      if (peek() === 'in') { next(); map = name('in'); (uses.maps ||= []).push(map); }
      uses.sky = true;
      return as(['weather', kind, map], (s) => +(weatherOn(uses.game, s, map || s.at.map) === kind));
    }
    // `quest NAME` is true while it's in the journal unfinished, and `quest NAME done` once it's finished.
    if (w === 'quest' && /^[A-Za-z]/.test(peek() ?? '') && !['and', 'or'].includes(peek())) {
      const id = next().word, want = peek() === 'done' ? next().word : 'open';
      (uses.quests ||= []).push(id);
      return as(['quest', id, want], (s) => +(s.journal[id] === want));
    }
    // `clue NAME` is true once it's been found. `countdown left` is the seconds left, or 0 if none is running.
    if (w === 'clue' && /^[A-Za-z]/.test(peek() ?? '') && !['and', 'or'].includes(peek())) {
      const id = next().word;
      (uses.clues ||= []).push(id);
      return as(['clue', id], (s) => +!!s.clues[id]);
    }
    if (w === 'countdown' && peek() === 'left') { next(); return as(['left'], (s) => secondsLeft(s)); }
    if (!/^[A-Za-z]\w*$/.test(w)) fail(`I don't understand "${w}" here.`);
    uses.vars.push(w);
    return as(['var', w], (s) => s.vars[w] || 0);
  }
  const chain = (sub, ops) => () => {
    let l = sub();
    while (peek() in ops) { const op = next().word, f = ops[op], a = l, b = sub(); l = as([op, a.tree, b.tree], (s) => f(a(s), b(s))); }
    return l;
  };
  const own = (o) => Object.assign(Object.create(null), o);
  const mul = chain(atom, own({ '*': (a, b) => a * b, '/': (a, b) => (b ? Math.floor(a / b) : 0), '%': (a, b) => (b ? a % b : 0) }));
  const add = chain(mul, own({ '+': (a, b) => a + b, '-': (a, b) => a - b }));
  const cmp = chain(add, own({ '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b), '==': (a, b) => +(a === b), '=': (a, b) => +(a === b), '!=': (a, b) => +(a !== b) }));
  function not() { if (peek() === 'not') { next(); const v = not(); return as(['not', v.tree], (s) => (v(s) ? 0 : 1)); } return cmp(); }
  const and = chain(not, own({ and: (a, b) => (a && b ? 1 : 0) }));
  const or = chain(and, own({ or: (a, b) => (a || b ? 1 : 0) }));
  const result = or();
  if (i < toks.length) fail(`I don't understand "${toks[i].word ?? toks[i].str ?? toks[i].key}" at the end of this condition.`);
  return result;
}
