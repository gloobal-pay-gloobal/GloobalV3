// lib/hellooCompete.js — chess competitions in Helloo (11 Dec 2026).
//
//   - RATINGS. Every rated chess game moves both players' rating (Elo;
//     everyone starts at 1200). A one-to-one game is rated only when the
//     person who starts it says so; every tournament game is rated.
//   - TOURNAMENTS ("cups") inside a group chat. Anyone in the group starts
//     one; people join; the host starts it. It is played Swiss: every
//     round everybody plays someone on the same score they have not met,
//     and nobody is knocked out. A win is 1 point, a draw ½, a bye 1. Each
//     game is an ordinary chess card in the group, so everyone can watch.
//     When the last game of a round ends the next round is paired at once.
//   - TROPHIES for the top three, kept on the player's rating.
//
// For fun and for pride only: no entry fee, no stakes, no prize money
// (India's Promotion and Regulation of Online Gaming Act 2025 and the
// Online Gaming Rules 2026). Nothing here may ever touch a balance.
//
// Pure functions: the routes in lib/helloo.js load and save.

const START_RATING = 1200;
const CUP_MIN = 3;
const CUP_MAX = 64;
const CUP_ROUNDS = [3, 4, 5, 6, 7];
const CUP_NAME_MAX = 40;

class CompeteError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

// ── Ratings ──────────────────────────────────────────────────────────────
// New players move faster (K 40 for their first 10 games), then K 20.
const kFor = (games) => (Number(games) < 10 ? 40 : 20);
const expected = (a, b) => 1 / (1 + Math.pow(10, (b - a) / 400));
// score: 1 for a White win, 0.5 a draw, 0 a Black win.
function eloDeltas(white, black, score) {
  const w = Number(white.rating) || START_RATING;
  const b = Number(black.rating) || START_RATING;
  return {
    x: Math.round(kFor(white.games) * (score - expected(w, b))),
    o: Math.round(kFor(black.games) * ((1 - score) - expected(b, w))),
  };
}
// The rating document after one game.
function ratingAfter(r, delta, outcome) {
  const rating = Math.max(100, (Number(r.rating) || START_RATING) + delta);
  return {
    rating,
    games: (Number(r.games) || 0) + 1,
    wins: (Number(r.wins) || 0) + (outcome === 'win' ? 1 : 0),
    losses: (Number(r.losses) || 0) + (outcome === 'loss' ? 1 : 0),
    draws: (Number(r.draws) || 0) + (outcome === 'draw' ? 1 : 0),
    peak: Math.max(Number(r.peak) || START_RATING, rating),
    recent: (Array.isArray(r.recent) ? r.recent : []).concat([rating]).slice(-20),
  };
}

// ── Tournaments ──────────────────────────────────────────────────────────
// A cup lives on its group message (game.type 'cup'):
//   name, host, rounds (how many), round (now; 0 before it starts),
//   table [{ id, seed }]  — seed: the rating when it started,
//   pairs [[{ w, b, m, r }]] — one list a round: White, Black, the chess
//     card's message id, and the result: '' playing, '1-0', '0-1', 'd' a
//     draw, 'x' not finished when the host closed the round (½ each,
//     unrated), 'bye' (w sits out and gets 1).
//   winner — the champion's id once it is over.
const str = (v) => (v == null ? '' : String(v));
const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, CUP_NAME_MAX);

const bumpCup = (game, patch) => Object.assign({}, game, patch, {
  moves: (Number(game.moves) || 0) + 1,
  version: (Number(game.version) || 0) + 1,
});

function newCup(hostId, opts = {}) {
  const name = cleanName(opts.name) || 'Chess cup';
  const rounds = CUP_ROUNDS.includes(Number(opts.rounds)) ? Number(opts.rounds) : 5;
  const table = opts.play === false ? [] : [{ id: str(hostId), seed: 0 }];
  return { type: 'cup', status: 'waiting', name, host: hostId, rounds, round: 0, table, pairs: [], winner: '', moves: 0, version: 0 };
}

// Points are kept in halves: a win is 2, a draw 1.
function halves(result, white) {
  if (result === 'bye') return white ? 2 : 0;
  if (result === '1-0') return white ? 2 : 0;
  if (result === '0-1') return white ? 0 : 2;
  if (result === 'd' || result === 'x') return 1;
  return 0;
}

// Everyone's points, wins, who they met, their colours.
function tally(game) {
  const t = {};
  for (const p of game.table || []) t[p.id] = { id: p.id, seed: Number(p.seed) || 0, pts: 0, wins: 0, played: 0, met: [], whites: 0, blacks: 0, lastColor: '', byes: 0 };
  for (const round of game.pairs || []) {
    for (const g of round) {
      const W = t[g.w], B = g.b ? t[g.b] : null;
      if (g.r === 'bye') { if (W) { W.pts += 2; W.byes += 1; } continue; }
      if (W) { W.whites += 1; W.lastColor = 'w'; if (B) W.met.push(g.b); }
      if (B) { B.blacks += 1; B.lastColor = 'b'; if (W) B.met.push(g.w); }
      if (!g.r) continue;
      if (W) { W.pts += halves(g.r, true); W.played += 1; if (g.r === '1-0') W.wins += 1; }
      if (B) { B.pts += halves(g.r, false); B.played += 1; if (g.r === '0-1') B.wins += 1; }
    }
  }
  return t;
}

// The table, best first: points, then Buchholz (the points of everyone you
// met), then wins, then the rating you started with.
function standings(game) {
  const t = tally(game);
  const rows = Object.values(t).map((p) => Object.assign({}, p, { buch: p.met.reduce((s, id) => s + (t[id] ? t[id].pts : 0), 0) }));
  rows.sort((a, b) => b.pts - a.pts || b.buch - a.buch || b.wins - a.wins || b.seed - a.seed || (a.id < b.id ? -1 : 1));
  return rows.map((p, i) => ({ id: p.id, place: i + 1, points: p.pts / 2, buchholz: p.buch / 2, wins: p.wins, played: p.played, seed: p.seed }));
}

// How many rounds can be played without meeting someone twice.
const maxRounds = (n) => (n % 2 ? n : n - 1);

// White to whoever has had Black more; if even, whoever had Black last; if
// still even, the higher-placed player.
function colours(a, b) {
  const da = a.whites - a.blacks, db = b.whites - b.blacks;
  if (da !== db) return da < db ? [a, b] : [b, a];
  if (a.lastColor !== b.lastColor) return a.lastColor === 'b' || b.lastColor === 'w' ? [a, b] : [b, a];
  return [a, b];
}

// The next round's pairs. Round 1: the top half meets the bottom half by
// rating. Later: by points, never a rematch if it can be helped.
function pairRound(game, newId) {
  const t = tally(game);
  const order = standings(game).map((s) => t[s.id]);
  const roundNo = (game.pairs || []).length + 1;
  const out = [];
  let list = order.slice();
  if (list.length % 2) {
    let i = list.length - 1;
    while (i > 0 && list[i].byes > 0) i -= 1;
    const [bye] = list.splice(i, 1);
    out.push({ w: bye.id, b: '', m: '', r: 'bye' });
  }
  let matched = null;
  if (roundNo === 1) {
    const half = list.length / 2;
    matched = [];
    for (let i = 0; i < half; i++) matched.push(i % 2 ? [list[half + i], list[i]] : [list[i], list[half + i]]);
  } else {
    let steps = 0;
    const solve = (rest) => {
      if (!rest.length) return [];
      if (++steps > 20000) return null;
      const [a, ...others] = rest;
      for (let j = 0; j < others.length; j++) {
        const b = others[j];
        if (a.met.includes(b.id)) continue;
        const tail = solve(others.slice(0, j).concat(others.slice(j + 1)));
        if (tail) return [[a, b]].concat(tail);
      }
      return null;
    };
    matched = solve(list);
    if (!matched) { matched = []; for (let i = 0; i < list.length; i += 2) matched.push([list[i], list[i + 1]]); }
    matched = matched.map(([a, b]) => colours(a, b));
  }
  const boards = matched.map(([w, b]) => ({ w: w.id, b: b.id, m: str(newId()), r: '' }));
  return boards.concat(out);
}

function finish(game) {
  const top = standings(game);
  return { status: 'over', winner: top.length ? top[0].id : '' };
}

// After a result: if the round is done, pair the next one or end the cup.
// Returns the new game and the chess cards to post.
function advance(game, newId) {
  const now = (game.pairs || [])[game.round - 1] || [];
  if (now.some((g) => !g.r)) return { game, create: [] };
  if (game.round >= game.rounds) return { game: Object.assign({}, game, finish(game)), create: [] };
  const next = pairRound(game, newId);
  const g2 = Object.assign({}, game, { round: game.round + 1, pairs: (game.pairs || []).concat([next]) });
  return { game: g2, create: next.filter((p) => p.m).map((p, i) => ({ id: p.m, w: p.w, b: p.b, round: g2.round, board: i + 1 })) };
}

// A move on the cup itself.
//   join, leave       — before it starts, anyone in the group.
//   start             — the host, with 3 or more players.
//   close             — the host: the games still going this round end as
//                       a half point each (not rated) and play moves on.
//   end               — the host, before it starts: called off.
// ctx: { seeds: { id: rating } , newId }
function cupAct(game, by, b, sameId, ctx = {}) {
  if (Number(b.version) !== Number(game.version)) throw new CompeteError('game_moved', 'The cup changed just now. Look again.', 409);
  if (game.status === 'over') throw new CompeteError('game_over', 'This cup is over.', 409);
  const me = str(by);
  const isHost = sameId(by, game.host);
  const action = String(b.action || '');
  const table = game.table || [];
  const seated = table.some((p) => p.id === me);
  if (action === 'join') {
    if (game.status !== 'waiting') throw new CompeteError('cup_started', 'This cup has started.', 409);
    if (seated) throw new CompeteError('cup_joined', 'You are in.', 409);
    if (table.length >= CUP_MAX) throw new CompeteError('cup_full', `This cup is full (${CUP_MAX}).`, 409);
    return { game: bumpCup(game, { table: table.concat([{ id: me, seed: 0 }]) }), create: [] };
  }
  if (action === 'leave') {
    if (game.status !== 'waiting') throw new CompeteError('cup_started', 'This cup has started. Resign a game instead.', 409);
    if (!seated) throw new CompeteError('cup_not_in', 'You are not in this cup.', 409);
    return { game: bumpCup(game, { table: table.filter((p) => p.id !== me) }), create: [] };
  }
  if (!isHost) throw new CompeteError('not_host', 'Only the one who started this cup can do that.', 403);
  if (action === 'end') {
    if (game.status !== 'waiting') throw new CompeteError('cup_started', 'This cup has started.', 409);
    return { game: bumpCup(game, { status: 'over', winner: '' }), create: [] };
  }
  if (action === 'start') {
    if (game.status !== 'waiting') throw new CompeteError('cup_started', 'This cup has started.', 409);
    if (table.length < CUP_MIN) throw new CompeteError('cup_small', `A cup needs ${CUP_MIN} players or more.`, 409);
    const seeds = ctx.seeds || {};
    const seeded = table.map((p) => ({ id: p.id, seed: Number(seeds[p.id]) || START_RATING }));
    const g = Object.assign({}, game, { table: seeded, rounds: Math.min(game.rounds, maxRounds(seeded.length)), round: 0, pairs: [], status: 'playing' });
    const res = advance(Object.assign(g, { round: 0 }), ctx.newId);
    return { game: bumpCup(game, res.game), create: res.create };
  }
  if (action === 'close') {
    if (game.status !== 'playing') throw new CompeteError('cup_not_playing', 'Nothing to close yet.', 409);
    const pairs = (game.pairs || []).map((r) => r.map((p) => Object.assign({}, p)));
    const now = pairs[game.round - 1] || [];
    const closed = now.filter((p) => !p.r).map((p) => p.m);
    if (!closed.length) throw new CompeteError('round_done', 'Every game this round has finished.', 409);
    for (const p of now) if (!p.r) p.r = 'x';
    const res = advance(Object.assign({}, game, { pairs }), ctx.newId);
    return { game: bumpCup(game, res.game), create: res.create, closed };
  }
  throw new CompeteError('bad_action', 'That is not a move in a cup.');
}

// A chess game of the cup ended. result: '1-0', '0-1' or 'd'.
function cupResult(game, messageId, result, newId) {
  if (game.status !== 'playing') return null;
  const id = str(messageId);
  const pairs = (game.pairs || []).map((r) => r.map((p) => Object.assign({}, p)));
  const hit = pairs.flat().find((p) => p.m === id);
  if (!hit || hit.r) return null;
  hit.r = result;
  const res = advance(Object.assign({}, game, { pairs }), newId);
  return { game: bumpCup(game, res.game), create: res.create };
}

// What every phone in the group sees.
function cupOut(game) {
  return {
    type: 'cup', status: game.status || 'waiting', name: game.name || 'Chess cup', host: str(game.host),
    rounds: Number(game.rounds) || 0, round: Number(game.round) || 0,
    table: (game.table || []).map((p) => ({ id: p.id, seed: Number(p.seed) || 0 })),
    pairs: (game.pairs || []).map((r) => r.map((p) => ({ w: p.w, b: p.b, m: p.m, r: p.r }))),
    standings: standings(game),
    winner: game.winner || '', moves: Number(game.moves) || 0, version: Number(game.version) || 0,
  };
}
function cupPreview(game) {
  const name = game.name || 'Chess cup';
  if (game.status === 'waiting') return `🏆 ${name} · join in`;
  if (game.status === 'over') return game.winner ? `🏆 ${name} · over` : `🏆 ${name} · called off`;
  return `🏆 ${name} · round ${Number(game.round) || 0} of ${Number(game.rounds) || 0}`;
}

// The result of a finished chess card, as a cup result.
function chessResult(game) {
  if (!game || game.status !== 'over') return '';
  if (game.winner === 'x') return '1-0';
  if (game.winner === 'o') return '0-1';
  return 'd';
}

module.exports = {
  START_RATING, CUP_MIN, CUP_MAX, CUP_ROUNDS, CompeteError,
  kFor, expected, eloDeltas, ratingAfter,
  newCup, tally, standings, pairRound, advance, cupAct, cupResult, cupOut, cupPreview, chessResult, maxRounds,
};
