// lib/hellooDaily.js — Helloo's daily games to play alone (11 Dec 2026).
//
//   - Sudoku: one puzzle a day for each level (easy, medium, hard), the same
//     for everyone, made here from the date. The phone gets only the given
//     numbers; every number placed is checked here. Three mistakes end it;
//     two hints a puzzle. The time is the server's own.
//   - Emoji movie: five films a day from emoji, four choices each, 30
//     seconds a film. The phone never gets the answer before choosing.
//
// The day is the phone's own date (lib/hellooWord.js dayFor). A finished game
// can go to a chat as a card (lib/hellooGames.js) built from what is stored
// here, never from what the phone says. Just for fun: no money, no prizes.
const { dayFor } = require('./hellooWord');
const FILMS = require('./data/emojiFilms.json');

class DailyError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

// A small seeded generator, so a date always gives the same puzzle.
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
const cleanDay = (day) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) throw new DailyError('bad_day', 'That day is not right.'); return String(day); };

// ── Sudoku ───────────────────────────────────────────────────────────────
const LEVELS = { easy: 38, medium: 30, hard: 25 };
const PEERS = (() => {
  const out = [];
  for (let i = 0; i < 81; i++) {
    const r = Math.floor(i / 9), c = i % 9, br = r - (r % 3), bc = c - (c % 3);
    const set = new Set();
    for (let k = 0; k < 9; k++) { set.add(r * 9 + k); set.add(k * 9 + c); set.add((br + Math.floor(k / 3)) * 9 + bc + (k % 3)); }
    set.delete(i); out.push([...set]);
  }
  return out;
})();
const canPut = (g, i, d) => PEERS[i].every((p) => g[p] !== d);
// Solutions of a grid (0 = empty), counting no further than `limit`.
function countSolutions(grid, limit = 2) {
  const g = grid.slice();
  let count = 0;
  (function go() {
    if (count >= limit) return;
    let best = -1, bestOpts = null;
    for (let i = 0; i < 81; i++) {
      if (g[i]) continue;
      const opts = [];
      for (let d = 1; d <= 9; d++) if (canPut(g, i, d)) opts.push(d);
      if (!opts.length) return;
      if (!bestOpts || opts.length < bestOpts.length) { best = i; bestOpts = opts; if (opts.length === 1) break; }
    }
    if (best < 0) { count++; return; }
    for (const d of bestOpts) { g[best] = d; go(); g[best] = 0; if (count >= limit) return; }
  })();
  return count;
}
function fullGrid(rng) {
  const g = Array(81).fill(0);
  (function go(i) {
    if (i === 81) return true;
    for (const d of shuffleWith([1, 2, 3, 4, 5, 6, 7, 8, 9], rng)) {
      if (canPut(g, i, d)) { g[i] = d; if (go(i + 1)) return true; g[i] = 0; }
    }
    return false;
  })(0);
  return g;
}
const PUZZLES = new Map();
function sudokuFor(day, level) {
  cleanDay(day);
  if (!LEVELS[level]) throw new DailyError('bad_level', 'Pick easy, medium or hard.');
  const key = `${day}:${level}`;
  if (PUZZLES.has(key)) return PUZZLES.get(key);
  const rng = seeded(`sudoku:${key}`);
  const solution = fullGrid(rng);
  const grid = solution.slice();
  let givens = 81;
  for (const i of shuffleWith(Array.from({ length: 81 }, (_, k) => k), rng)) {
    if (givens <= LEVELS[level]) break;
    const keep = grid[i];
    grid[i] = 0;
    if (countSolutions(grid) !== 1) grid[i] = keep; else givens--;
  }
  const out = { day, level, givens: grid.join(''), solution: solution.join('') };
  if (PUZZLES.size > 60) PUZZLES.delete(PUZZLES.keys().next().value);
  PUZZLES.set(key, out);
  return out;
}
const SUDOKU_MISTAKES = 3;
const SUDOKU_HINTS = 2;

// ── Emoji movie ──────────────────────────────────────────────────────────
const EMOJI_COUNT = 5;
const EMOJI_SECONDS = 30;
const FIRST_DAY = Date.UTC(2026, 11, 1);
const FILM_ORDER = shuffleWith(FILMS.map((_, i) => i), seeded('emoji-films'));
function emojiFor(day) {
  cleanDay(day);
  const n = Math.floor((Date.parse(`${day}T00:00:00Z`) - FIRST_DAY) / 864e5);
  const start = (((n * EMOJI_COUNT) % FILM_ORDER.length) + FILM_ORDER.length) % FILM_ORDER.length;
  return Array.from({ length: EMOJI_COUNT }, (_, k) => {
    const film = FILMS[FILM_ORDER[(start + k) % FILM_ORDER.length]];
    const rng = seeded(`emoji:${day}:${k}`);
    const others = shuffleWith(FILMS.filter((f) => f.l === film.l && f.t !== film.t).map((f) => f.t), rng).slice(0, 3);
    return { clue: film.e, answer: film.t, options: shuffleWith(others.concat([film.t]), rng) };
  });
}

function createHellooDaily({ HellooDailyPlay, now = () => Date.now() }) {
  async function load(userId, game, day, level, init) {
    const key = { userId, game, day, level };
    const row = await HellooDailyPlay.findOne(key).lean();
    if (row) return row;
    try {
      return await HellooDailyPlay.findOneAndUpdate(key, { $setOnInsert: { data: init(), done: false, version: 0 } }, { upsert: true, new: true }).lean();
    } catch (e) {
      if (e && e.code === 11000) return HellooDailyPlay.findOne(key).lean();
      throw e;
    }
  }
  async function save(row, data, done) {
    const next = await HellooDailyPlay.findOneAndUpdate({ _id: row._id, version: row.version }, { $set: { data, done }, $inc: { version: 1 } }, { new: true }).lean();
    if (!next) throw new DailyError('daily_moved', 'That was already counted. Look again.', 409);
    return next;
  }

  // Sudoku ---------------------------------------------------------------
  const levelOf = (l) => (LEVELS[String(l || '')] ? String(l) : 'easy');
  function sudokuOut(row, p) {
    const d = row.data || {};
    const seconds = Math.max(0, Math.round(((d.doneAt || now()) - (d.startedAt || now())) / 1000));
    return { day: p.day, level: p.level, givens: p.givens, filled: d.filled || p.givens, mistakes: d.mistakes || 0, hints: d.hints || 0, maxMistakes: SUDOKU_MISTAKES, maxHints: SUDOKU_HINTS, done: Boolean(row.done), won: Boolean(d.won), seconds, solution: row.done ? p.solution : null };
  }
  async function sudoku(userId, tz, level) {
    const p = sudokuFor(dayFor(tz), levelOf(level));
    const row = await load(userId, 'sudoku', p.day, p.level, () => ({ filled: p.givens, mistakes: 0, hints: 0, startedAt: now() }));
    return sudokuOut(row, p);
  }
  async function sudokuMove(userId, tz, level, body) {
    const p = sudokuFor(dayFor(tz), levelOf(level));
    const row = await load(userId, 'sudoku', p.day, p.level, () => ({ filled: p.givens, mistakes: 0, hints: 0, startedAt: now() }));
    if (row.done) throw new DailyError('daily_done', 'This puzzle is finished. A new one tomorrow.', 409);
    const d = Object.assign({}, row.data);
    let filled = d.filled || p.givens;
    let cell, value, right;
    if (body && body.hint) {
      if ((d.hints || 0) >= SUDOKU_HINTS) throw new DailyError('no_hints', 'No hints left in this puzzle.', 409);
      const empty = [...filled].map((ch, i) => (ch === '0' ? i : -1)).filter((i) => i >= 0);
      const want = Number(body.cell);
      cell = empty.includes(want) ? want : empty[0];
      value = Number(p.solution[cell]); right = true;
      d.hints = (d.hints || 0) + 1;
    } else {
      cell = Number(body && body.cell); value = Number(body && body.value);
      if (!Number.isInteger(cell) || cell < 0 || cell > 80 || !Number.isInteger(value) || value < 1 || value > 9) throw new DailyError('bad_move', 'Pick a square and a number.');
      if (filled[cell] !== '0') throw new DailyError('filled', 'That square is done.', 409);
      right = String(value) === p.solution[cell];
    }
    if (right) filled = filled.slice(0, cell) + String(value) + filled.slice(cell + 1);
    else d.mistakes = (d.mistakes || 0) + 1;
    d.filled = filled;
    const won = filled === p.solution;
    const lost = !right && d.mistakes >= SUDOKU_MISTAKES;
    if (won || lost) { d.won = won; d.doneAt = now(); }
    const next = await save(row, d, won || lost);
    return Object.assign(sudokuOut(next, p), { cell, value, right });
  }

  // Emoji movie ----------------------------------------------------------
  function emojiOut(row, films) {
    const d = row.data || {};
    const answers = d.answers || [];
    const index = answers.length;
    const done = Boolean(row.done);
    const q = !done && films[index] ? { clue: films[index].clue, options: films[index].options } : null;
    const seconds = Math.round(answers.reduce((n, a) => n + (a.ms || 0), 0) / 1000);
    return {
      day: row.day, index, total: EMOJI_COUNT, question: q, startedAt: d.qStart || null, limit: EMOJI_SECONDS,
      results: answers.map((a) => Boolean(a.ok)), score: answers.filter((a) => a.ok).length, seconds, done,
      answers: done ? films.map((f) => f.answer) : answers.map((_, i) => films[i].answer),
    };
  }
  async function emoji(userId, tz) {
    const day = dayFor(tz);
    const films = emojiFor(day);
    let row = await load(userId, 'emoji', day, '', () => ({ answers: [], qStart: now() }));
    // The clock for a film starts when it is first shown.
    if (!row.done && !(row.data && row.data.qStart)) row = await save(row, Object.assign({}, row.data, { qStart: now() }), false);
    return emojiOut(row, films);
  }
  async function emojiAnswer(userId, tz, index, option) {
    const day = dayFor(tz);
    const films = emojiFor(day);
    const row = await load(userId, 'emoji', day, '', () => ({ answers: [], qStart: now() }));
    if (row.done) throw new DailyError('daily_done', 'You have played today. New films tomorrow.', 409);
    const answers = (row.data && row.data.answers) || [];
    if (Number(index) !== answers.length) throw new DailyError('daily_moved', 'That was already counted. Look again.', 409);
    const film = films[answers.length];
    const ms = Math.max(0, now() - ((row.data && row.data.qStart) || now()));
    const late = ms > EMOJI_SECONDS * 1000 + 2000;
    const ok = !late && String(option || '') === film.answer;
    const nextAnswers = answers.concat([{ pick: String(option || '').slice(0, 80), ok, ms: Math.min(ms, EMOJI_SECONDS * 1000) }]);
    const done = nextAnswers.length >= EMOJI_COUNT;
    const next = await save(row, { answers: nextAnswers, qStart: done ? null : now() }, done);
    return Object.assign(emojiOut(next, films), { right: ok, late, answer: film.answer });
  }

  // A finished game to put on a chat card, or null.
  async function resultFor(userId, game, day, level) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return null;
    if (game === 'sudoku') {
      const lv = levelOf(level);
      const row = await HellooDailyPlay.findOne({ userId, game, day, level: lv }).lean();
      if (!row || !row.done) return null;
      const d = row.data || {};
      return { day, level: lv, done: true, won: Boolean(d.won), seconds: Math.round(((d.doneAt || 0) - (d.startedAt || 0)) / 1000), mistakes: d.mistakes || 0, hints: d.hints || 0 };
    }
    if (game === 'emoji') {
      const row = await HellooDailyPlay.findOne({ userId, game, day, level: '' }).lean();
      if (!row || !row.done) return null;
      const a = (row.data && row.data.answers) || [];
      const score = a.filter((x) => x.ok).length;
      return { day, done: true, won: score >= 3, score, row: a.map((x) => (x.ok ? 'g' : 'x')).join(''), seconds: Math.round(a.reduce((n, x) => n + (x.ms || 0), 0) / 1000) };
    }
    return null;
  }
  return { sudoku, sudokuMove, emoji, emojiAnswer, resultFor };
}

module.exports = { DailyError, LEVELS, SUDOKU_MISTAKES, SUDOKU_HINTS, EMOJI_COUNT, EMOJI_SECONDS, sudokuFor, countSolutions, emojiFor, createHellooDaily, _films: FILMS };
