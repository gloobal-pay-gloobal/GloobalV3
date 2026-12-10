// lib/hellooWord.js — Word of the day in Helloo (11 Dec 2026).
//
// One five-letter word a day, the same for everybody on the same date (their
// own date: the phone sends its offset from UTC in minutes, `tz`, as Ads &
// Earn does). Six tries. Each guess is checked HERE, so the answer is never
// in the app for anyone to read, and a result sent to a chat is built from
// what was really played, not from what a phone says.
//
// After a guess, each letter is:
//   g  right letter, right place
//   y  in the word, somewhere else
//   x  not in the word (or already used up by g/y)
// A letter that appears once in the answer lights up only once.
//
// English for now. Hindi needs a word list and a keyboard checked by a Hindi
// speaker first; it is not guessed at here.
const ANSWERS = require('./data/wordAnswers.json');
const GUESSES = new Set(require('./data/wordGuesses.json'));
for (const a of ANSWERS) GUESSES.add(a);

const WORD_LENGTH = 5;
const WORD_TRIES = 6;
// Day 0 of the list. The order is shuffled once, the same way every time, so
// the list's alphabetical order never shows.
const FIRST_DAY = Date.UTC(2026, 11, 1);
const ORDER = (() => {
  let s = 0x9e3779b9;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  const a = ANSWERS.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
})();

class WordError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

// The phone's own date, as YYYY-MM-DD.
function dayFor(tzMinutes, now = new Date()) {
  const tz = Number.isFinite(Number(tzMinutes)) ? Math.max(-840, Math.min(840, Math.round(Number(tzMinutes)))) : 0;
  return new Date(now.getTime() + tz * 60000).toISOString().slice(0, 10);
}
function answerFor(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new WordError('bad_day', 'That day is not right.');
  const n = Math.floor((Date.parse(`${day}T00:00:00Z`) - FIRST_DAY) / 864e5);
  return ORDER[((n % ORDER.length) + ORDER.length) % ORDER.length];
}

function scoreGuess(guess, answer) {
  const out = Array(WORD_LENGTH).fill('x');
  const left = {};
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (guess[i] === answer[i]) out[i] = 'g';
    else left[answer[i]] = (left[answer[i]] || 0) + 1;
  }
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (out[i] === 'g') continue;
    if (left[guess[i]] > 0) { out[i] = 'y'; left[guess[i]] -= 1; }
  }
  return out.join('');
}

function cleanGuess(raw) {
  const g = String(raw || '').trim().toLowerCase();
  if (!/^[a-z]{5}$/.test(g)) throw new WordError('bad_guess', 'Five letters, A to Z.');
  if (!GUESSES.has(g)) throw new WordError('not_a_word', 'That is not in the word list.', 422);
  return g;
}

// What a phone sees. The answer only once the day's game is done.
function wordOut(row, day) {
  const r = row || { guesses: [], rows: [], done: false, won: false };
  return {
    day, length: WORD_LENGTH, tries: WORD_TRIES,
    guesses: (r.guesses || []).slice(0, WORD_TRIES), rows: (r.rows || []).slice(0, WORD_TRIES),
    done: Boolean(r.done), won: Boolean(r.won),
    answer: r.done ? answerFor(day) : null,
  };
}

function createHellooWord({ HellooWordDay }) {
  async function today(userId, tz) {
    const day = dayFor(tz);
    const row = await HellooWordDay.findOne({ userId, day }).lean();
    return wordOut(row, day);
  }
  async function guess(userId, tz, raw) {
    const day = dayFor(tz);
    const g = cleanGuess(raw);
    const answer = answerFor(day);
    const row = await HellooWordDay.findOne({ userId, day }).lean();
    const had = (row && row.guesses) || [];
    if (row && row.done) throw new WordError('word_done', 'You have played today. A new word tomorrow.', 409);
    const pattern = scoreGuess(g, answer);
    const won = pattern === 'ggggg';
    const done = won || had.length + 1 >= WORD_TRIES;
    // Only if nobody added a guess in between (two quick taps count once).
    const updated = await HellooWordDay.findOneAndUpdate(
      { userId, day, done: { $ne: true }, guesses: { $size: had.length } },
      { $push: { guesses: g, rows: pattern }, $set: { done, won } },
      { upsert: !row, new: true }
    ).lean().catch((e) => { if (e && e.code === 11000) return null; throw e; });
    if (!updated) throw new WordError('word_moved', 'That was already counted. Look again.', 409);
    return wordOut(updated, day);
  }
  // The finished game to put on a chat card, or null.
  async function resultFor(userId, day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return null;
    const row = await HellooWordDay.findOne({ userId, day }).lean();
    return row && row.done ? { day, done: true, won: Boolean(row.won), guesses: row.guesses || [], rows: row.rows || [] } : null;
  }
  return { today, guess, resultFor };
}

module.exports = { WORD_LENGTH, WORD_TRIES, WordError, dayFor, answerFor, scoreGuess, cleanGuess, wordOut, createHellooWord, _answers: ANSWERS };
