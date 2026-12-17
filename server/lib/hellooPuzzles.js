// lib/hellooPuzzles.js — Helloo's four daily logic puzzles (17 Dec 2026).
//
// Classic puzzle kinds anyone may make, with Helloo's own names and look:
//
//   taara    (Star Battle) one star in every row, column and coloured
//            region; no two stars touch, not even at a corner.
//   dinraat  (Binairo) fill the grid with suns and moons: three of each in
//            every row and column, never three the same in a line; "="
//            between two squares means the same, "×" means different.
//   dhaaga   (path) one thread through every square, moving up, down,
//            left or right, passing the numbers in order 1, 2, 3...
//   sudoku6  (Sudoku 6×6) 1 to 6 once in every row, column and 2×3 box.
//
// One puzzle a day of each, the same for everyone, made here from the date
// and checked to have exactly one answer. The phone gets the puzzle, never
// the answer; the finished grid is checked here and the time is the
// server's. Just for fun: no money, no prizes.
const { dayFor } = require('./hellooWord');

class PuzzleError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
const KINDS = ['taara', 'dinraat', 'dhaaga', 'sudoku6'];
const NAMES = { taara: 'Taara', dinraat: 'Din Raat', dhaaga: 'Dhaaga', sudoku6: 'Sudoku 6' };

function seeded(text) {
  let s = 2166136261;
  for (const ch of String(text)) { s ^= ch.charCodeAt(0); s = Math.imul(s, 16777619); }
  s >>>= 0; if (!s) s = 0x9e3779b9;
  return (n) => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return Math.floor((s / 4294967296) * n); };
}
function shuffleWith(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rng(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const cleanDay = (day) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) throw new PuzzleError('bad_day', 'That day is not right.'); return String(day); };
const nbrs4 = (n, i) => { const r = Math.floor(i / n), c = i % n, out = []; if (r > 0) out.push(i - n); if (r < n - 1) out.push(i + n); if (c > 0) out.push(i - 1); if (c < n - 1) out.push(i + 1); return out; };

// ── Taara (Star Battle, one star each) ─────────────────────────────────────
const TAARA_N = 8;
function taaraStars(n, rng) {
  const cols = Array(n).fill(-1), used = new Set();
  (function go(r) {
    if (r === n) return true;
    for (const c of shuffleWith([...Array(n).keys()], rng)) {
      if (used.has(c) || (r > 0 && Math.abs(cols[r - 1] - c) <= 1)) continue;
      cols[r] = c; used.add(c);
      if (go(r + 1)) return true;
      used.delete(c);
    }
    return false;
  })(0);
  return cols;
}
function taaraRegions(n, stars, rng) {
  const reg = Array(n * n).fill(-1);
  stars.forEach((c, r) => { reg[r * n + c] = r; });
  let left = n * n - n;
  while (left > 0) {
    const k = rng(n);
    const frontier = [];
    for (let i = 0; i < n * n; i++) if (reg[i] === k) for (const j of nbrs4(n, i)) if (reg[j] === -1) frontier.push(j);
    if (!frontier.length) continue;
    reg[frontier[rng(frontier.length)]] = k; left--;
  }
  return reg;
}
function taaraCount(n, reg, limit = 2) {
  let count = 0;
  const colUsed = Array(n).fill(false), regUsed = Array(n).fill(false);
  (function go(r, prev) {
    if (count >= limit) return;
    if (r === n) { count++; return; }
    for (let c = 0; c < n; c++) {
      if (colUsed[c] || (prev >= 0 && Math.abs(prev - c) <= 1)) continue;
      const g = reg[r * n + c];
      if (regUsed[g]) continue;
      colUsed[c] = regUsed[g] = true;
      go(r + 1, c);
      colUsed[c] = regUsed[g] = false;
    }
  })(0, -1);
  return count;
}
// Regions grown at random rarely leave one answer, so they are then
// reshaped square by square (a square moves to a neighbouring region, every
// region stays in one piece and keeps its star) while the number of answers
// does not grow, until only one is left.
function regionWhole(n, reg, g) {
  const cells = []; for (let i = 0; i < n * n; i++) if (reg[i] === g) cells.push(i);
  if (!cells.length) return false;
  const seen = new Set([cells[0]]), q = [cells[0]];
  while (q.length) { const x = q.pop(); for (const y of nbrs4(n, x)) if (reg[y] === g && !seen.has(y)) { seen.add(y); q.push(y); } }
  return seen.size === cells.length;
}
function makeTaara(day) {
  const rng = seeded(`taara:${day}`);
  const n = TAARA_N;
  for (let tries = 0; tries < 40; tries++) {
    const stars = taaraStars(n, rng);
    const starCell = new Set(stars.map((c, r) => r * n + c));
    const reg = taaraRegions(n, stars, rng);
    let count = taaraCount(n, reg, 500);
    for (let step = 0; step < 6000 && count > 1; step++) {
      const i = rng(n * n);
      if (starCell.has(i)) continue;
      const others = [...new Set(nbrs4(n, i).map((j) => reg[j]))].filter((g) => g !== reg[i]);
      if (!others.length) continue;
      const from = reg[i], to = others[rng(others.length)];
      reg[i] = to;
      if (!regionWhole(n, reg, from)) { reg[i] = from; continue; }
      const c = taaraCount(n, reg, 500);
      if (c <= count) count = c; else reg[i] = from;
    }
    if (count === 1) {
      const letters = reg.map((g) => String.fromCharCode(97 + g)).join('');
      return { kind: 'taara', day, puzzle: { size: n, regions: letters }, solution: stars.join('') };
    }
  }
  throw new PuzzleError('no_puzzle', 'Today\'s puzzle could not be made. Try again in a moment.', 503);
}

// ── Din Raat (Binairo 6×6, suns 1 and moons 2) ─────────────────────────────
const DR_N = 6;
function drOk(g, n, i, marks) {
  const r = Math.floor(i / n), c = i % n, v = g[i];
  // no three in a line
  if (c >= 2 && g[i - 1] === v && g[i - 2] === v) return false;
  if (r >= 2 && g[i - n] === v && g[i - 2 * n] === v) return false;
  // counts
  let rowV = 0, colV = 0;
  for (let k = 0; k < n; k++) { if (g[r * n + k] === v) rowV++; if (g[k * n + c] === v) colV++; }
  if (rowV > n / 2 || colV > n / 2) return false;
  for (const m of marks) {
    if (m.a !== i && m.b !== i) continue;
    const o = m.a === i ? m.b : m.a;
    if (!g[o]) continue;
    if (m.k === '=' ? g[o] !== v : g[o] === v) return false;
  }
  return true;
}
function drFill(givens, n, marks, limit, rng) {
  const g = givens.slice();
  let count = 0, first = null;
  (function go(i) {
    if (count >= limit) return;
    if (i === n * n) { count++; if (!first) first = g.slice(); return; }
    if (givens[i]) { if (drOk(g, n, i, marks)) go(i + 1); return; }
    for (const v of rng ? shuffleWith([1, 2], rng) : [1, 2]) {
      g[i] = v;
      if (drOk(g, n, i, marks)) go(i + 1);
      g[i] = 0;
      if (count >= limit) return;
    }
  })(0);
  return { count, first };
}
function makeDinRaat(day) {
  const rng = seeded(`dinraat:${day}`);
  const n = DR_N;
  const solution = drFill(Array(n * n).fill(0), n, [], 1, rng).first;
  // A few "=" and "×" between neighbours, then take away suns and moons
  // while the answer stays the only one.
  const pairs = [];
  for (let i = 0; i < n * n; i++) { if (i % n < n - 1) pairs.push([i, i + 1]); if (i + n < n * n) pairs.push([i, i + n]); }
  const marks = shuffleWith(pairs, rng).slice(0, 6).map(([a, b]) => ({ a, b, k: solution[a] === solution[b] ? '=' : 'x' }));
  const givens = solution.slice();
  for (const i of shuffleWith([...Array(n * n).keys()], rng)) {
    const keep = givens[i];
    givens[i] = 0;
    if (drFill(givens, n, marks, 2).count !== 1) givens[i] = keep;
  }
  return { kind: 'dinraat', day, puzzle: { size: n, givens: givens.join(''), marks }, solution: solution.join('') };
}

// ── Dhaaga (one path through every square, numbers in order) ───────────────
const DH_N = 6;
function dhPath(n, rng) {
  const total = n * n;
  for (let attempt = 0; attempt < 200; attempt++) {
    const seen = new Set(), path = [];
    let budget = 20000;
    const start = rng(total);
    const ok = (function go(i) {
      if (--budget < 0) return false;
      seen.add(i); path.push(i);
      if (path.length === total) return true;
      // Fewest onward moves first (Warnsdorff), ties broken at random.
      const next = shuffleWith(nbrs4(n, i).filter((j) => !seen.has(j)), rng)
        .map((j) => [j, nbrs4(n, j).filter((k) => !seen.has(k)).length])
        .sort((x, y) => x[1] - y[1]).map((x) => x[0]);
      for (const j of next) if (go(j)) return true;
      seen.delete(i); path.pop();
      return false;
    })(start);
    if (ok) return path;
  }
  return null;
}
const wallKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
// Paths that fit the numbers (and walls), up to `limit` of them; `over`
// when the search ran too long to be sure.
function dhSolve(n, numbers, walls = [], limit = 2, budget = 400000) {
  const total = n * n;
  const at = new Map(numbers.map(([cell, k]) => [cell, k]));
  const blocked = new Set(walls.map(([a, b]) => wallKey(a, b)));
  const last = numbers.length;
  const startCell = numbers.find(([, k]) => k === 1)[0];
  const seen = new Uint8Array(total);
  const path = [startCell];
  const found = [];
  let steps = 0, over = false;
  const connected = (from, visited) => {
    const q = [from], mark = new Uint8Array(total); mark[from] = 1; let got = 0;
    while (q.length) { const x = q.pop(); for (const y of nbrs4(n, x)) if (!seen[y] && !mark[y] && !blocked.has(wallKey(x, y))) { mark[y] = 1; got++; q.push(y); } }
    return got === total - visited;
  };
  seen[startCell] = 1;
  (function go(i, visited, want) {
    if (found.length >= limit || over) return;
    if (++steps > budget) { over = true; return; }
    if (visited === total) { if (want > last) found.push(path.slice()); return; }
    if (!connected(i, visited)) return;
    for (const j of nbrs4(n, i)) {
      if (seen[j] || blocked.has(wallKey(i, j))) continue;
      const k = at.get(j);
      if (k !== undefined && k !== want) continue;
      if (k === last && visited + 1 !== total) continue;
      seen[j] = 1; path.push(j);
      go(j, visited + 1, k !== undefined ? want + 1 : want);
      seen[j] = 0; path.pop();
      if (found.length >= limit || over) return;
    }
  })(startCell, 1, 2);
  return { found, over };
}
function dhCount(n, numbers, walls = [], limit = 2) {
  const r = dhSolve(n, numbers, walls, limit);
  return r.over ? limit : r.found.length;
}
// A thread through all 36 squares; numbers at its ends and along the way,
// then walls between squares the thread does not join, each one closing a
// way another thread could have gone, until only one thread fits.
function makeDhaaga(day) {
  const rng = seeded(`dhaaga:${day}`);
  const n = DH_N;
  for (let attempt = 0; attempt < 20; attempt++) {
    const path = dhPath(n, rng);
    if (!path) continue;
    const onPath = new Set(); for (let k = 0; k + 1 < path.length; k++) onPath.add(wallKey(path[k], path[k + 1]));
    const idx = new Set([0, path.length - 1]);
    const count = 7 + rng(3);
    for (let k = 1; k < count - 1; k++) idx.add(Math.round((k * (path.length - 1)) / (count - 1)));
    const numbers = [...idx].sort((a, b) => a - b).map((q, k) => [path[q], k + 1]);
    const walls = [];
    const truth = path.join(',');
    for (let guard = 0; guard < 40; guard++) {
      const r = dhSolve(n, numbers, walls, 2);
      if (r.over) break;
      const other = r.found.find((f) => f.join(',') !== truth);
      if (!other) {
        if (r.found.length === 1) return { kind: 'dhaaga', day, puzzle: { size: n, numbers, walls }, solution: truth };
        break;
      }
      const steps = []; for (let k = 0; k + 1 < other.length; k++) if (!onPath.has(wallKey(other[k], other[k + 1]))) steps.push([Math.min(other[k], other[k + 1]), Math.max(other[k], other[k + 1])]);
      if (!steps.length) break;
      walls.push(steps[rng(steps.length)]);
    }
  }
  throw new PuzzleError('no_puzzle', 'Today\'s puzzle could not be made. Try again in a moment.', 503);
}

// ── Sudoku 6×6 (boxes two rows by three columns) ───────────────────────────
const S6_PEERS = (() => {
  const out = [];
  for (let i = 0; i < 36; i++) {
    const r = Math.floor(i / 6), c = i % 6, br = r - (r % 2), bc = c - (c % 3), set = new Set();
    for (let k = 0; k < 6; k++) { set.add(r * 6 + k); set.add(k * 6 + c); set.add((br + Math.floor(k / 3)) * 6 + bc + (k % 3)); }
    set.delete(i); out.push([...set]);
  }
  return out;
})();
function s6Count(grid, limit = 2) {
  const g = grid.slice(); let count = 0;
  (function go() {
    if (count >= limit) return;
    let best = -1, opts = null;
    for (let i = 0; i < 36; i++) {
      if (g[i]) continue;
      const o = []; for (let d = 1; d <= 6; d++) if (S6_PEERS[i].every((p) => g[p] !== d)) o.push(d);
      if (!o.length) return;
      if (!opts || o.length < opts.length) { best = i; opts = o; }
    }
    if (best < 0) { count++; return; }
    for (const d of opts) { g[best] = d; go(); g[best] = 0; if (count >= limit) return; }
  })();
  return count;
}
function makeSudoku6(day) {
  const rng = seeded(`sudoku6:${day}`);
  const g = Array(36).fill(0);
  (function go(i) {
    if (i === 36) return true;
    for (const d of shuffleWith([1, 2, 3, 4, 5, 6], rng)) if (S6_PEERS[i].every((p) => g[p] !== d)) { g[i] = d; if (go(i + 1)) return true; g[i] = 0; }
    return false;
  })(0);
  const solution = g.slice(), givens = g.slice();
  let left = 36;
  for (const i of shuffleWith([...Array(36).keys()], rng)) {
    if (left <= 12) break;
    const keep = givens[i]; givens[i] = 0;
    if (s6Count(givens) !== 1) givens[i] = keep; else left--;
  }
  return { kind: 'sudoku6', day, puzzle: { size: 6, givens: givens.join('') }, solution: solution.join('') };
}

const MAKERS = { taara: makeTaara, dinraat: makeDinRaat, dhaaga: makeDhaaga, sudoku6: makeSudoku6 };
const CACHE = new Map();
function puzzleFor(kind, day) {
  if (!KINDS.includes(kind)) throw new PuzzleError('bad_puzzle', 'That puzzle is not here.', 404);
  cleanDay(day);
  const key = `${kind}:${day}`;
  if (CACHE.has(key)) return CACHE.get(key);
  const p = MAKERS[kind](day);
  if (CACHE.size > 40) CACHE.delete(CACHE.keys().next().value);
  CACHE.set(key, p);
  return p;
}
// The answer as the phone sends it, in the same shape as `solution`.
function normalAnswer(kind, answer) {
  if (kind === 'dhaaga') return (Array.isArray(answer) ? answer : String(answer || '').split(',')).map((x) => String(Number(x))).join(',');
  return String(answer || '').replace(/[^0-9]/g, '');
}

function createHellooPuzzles({ HellooDailyPlay, now = () => Date.now() }) {
  async function load(userId, kind, day) {
    const key = { userId, game: 'puzzle', day, level: kind };
    const row = await HellooDailyPlay.findOne(key).lean();
    if (row) return row;
    try {
      return await HellooDailyPlay.findOneAndUpdate(key, { $setOnInsert: { data: { startedAt: now() }, done: false, version: 0 } }, { upsert: true, new: true }).lean();
    } catch (e) {
      if (e && e.code === 11000) return HellooDailyPlay.findOne(key).lean();
      throw e;
    }
  }
  const secondsOf = (row) => { const d = (row && row.data) || {}; return Math.max(0, Math.round(((d.doneAt || now()) - (d.startedAt || now())) / 1000)); };
  function out(row, p) {
    return { kind: p.kind, name: NAMES[p.kind], day: p.day, puzzle: p.puzzle, done: Boolean(row.done), seconds: secondsOf(row), solution: row.done ? p.solution : null };
  }
  async function open(userId, tz, kind) {
    const p = puzzleFor(String(kind || ''), dayFor(tz));
    return out(await load(userId, p.kind, p.day), p);
  }
  async function solve(userId, tz, kind, answer) {
    const p = puzzleFor(String(kind || ''), dayFor(tz));
    const row = await load(userId, p.kind, p.day);
    if (row.done) return out(row, p);
    if (normalAnswer(p.kind, answer) !== p.solution) throw new PuzzleError('not_solved', 'Not yet: something does not fit.', 409);
    const next = await HellooDailyPlay.findOneAndUpdate({ _id: row._id, version: row.version }, { $set: { done: true, data: Object.assign({}, row.data, { doneAt: now(), won: true }) }, $inc: { version: 1 } }, { new: true }).lean();
    return out(next || (await HellooDailyPlay.findById(row._id).lean()), p);
  }
  // Today's four, solved or not, for the Play sheet.
  async function today(userId, tz) {
    const day = dayFor(tz);
    const rows = await HellooDailyPlay.find({ userId, game: 'puzzle', day }).lean();
    return KINDS.map((kind) => { const row = rows.find((r) => r.level === kind); return { kind, name: NAMES[kind], day, done: Boolean(row && row.done), seconds: row && row.done ? secondsOf(row) : 0 }; });
  }
  // A solved puzzle for a chat card, or null.
  async function resultFor(userId, kind, day) {
    if (!KINDS.includes(String(kind || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return null;
    const row = await HellooDailyPlay.findOne({ userId, game: 'puzzle', day, level: kind }).lean();
    if (!row || !row.done) return null;
    return { day, level: kind, done: true, won: true, seconds: secondsOf(row) };
  }
  return { open, solve, today, resultFor };
}

module.exports = { PuzzleError, KINDS, NAMES, puzzleFor, normalAnswer, taaraCount, drFill, dhCount, dhSolve, s6Count, createHellooPuzzles };
