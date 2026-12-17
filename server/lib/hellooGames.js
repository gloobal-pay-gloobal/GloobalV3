// lib/hellooGames.js — games inside a Helloo chat (11 Dec 2026).
//
// A game is a chat message of kind 'game'. It goes through the ordinary send
// route, so blocks, paid reach and private chats apply to it exactly as to
// any message. The game's state lives on the message; each move rewrites it
// (POST /api/helloo/messages/:id/game) and every phone in the chat gets the
// new card. The SERVER checks every move and decides every result, so no
// phone can cheat — and in Ludo the server rolls the dice.
//
//   - 'ttt'   tic-tac-toe, two people.
//   - 'c4'    Connect Four, two people: drop discs, four in a row wins.
//   - 'ludo'  2-4 people, in a one-to-one chat or a group: whoever starts it
//             sits first, others join, the starter starts it.
//   - 'fruit' a Phal Kaat score, "beat my score".
//   - 'word'  a Word of the day result, built by the server from what was
//             really played (lib/hellooWord.js) — never from the phone.
//   - 'sudoku', 'emoji'  daily results the same way (lib/hellooDaily.js).
//   - 'snakes', 'dots', 'chess', 'bingo', 'battle', 'draw'  in
//             lib/hellooGamesMore.js. Bingo cards, Battleship fleets and the
//             word being drawn are secret: they live in game.hidden, which
//             gameOut never sends; gameMine gives each player only their own.
//   - 'cup'   a chess tournament in a group (lib/hellooCompete.js). Its
//             moves go through the cup route, not gameAct.
//
// Just for fun: no money, no stakes, no prizes (India's Promotion and
// Regulation of Online Gaming Act 2025 bans online money games). Nothing
// here may ever touch a balance.
const crypto = require('crypto');

const GAME_TYPES = ['ttt', 'c4', 'ludo', 'fruit', 'word', 'sudoku', 'emoji', 'snakes', 'dots', 'chess', 'bingo', 'battle', 'draw', 'cup', 'puzzle'];
// The four daily puzzles (lib/hellooPuzzles.js); the kind rides in `level`.
const PUZZLE_NAMES = { taara: 'Taara', dinraat: 'Din Raat', dhaaga: 'Dhaaga', sudoku6: 'Sudoku 6' };
const MORE_TYPES = ['snakes', 'dots', 'chess', 'bingo', 'battle', 'draw'];
const TTT_EMPTY = '.........';
const TTT_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const C4_COLS = 7;
const C4_ROWS = 6;
const C4_EMPTY = '.'.repeat(C4_COLS * C4_ROWS);
// The highest score one minute of Phal Kaat can reach, with room to spare.
const FRUIT_MAX = 2000;

// Ludo. Each seat's colour starts at its own square of the 52-square track.
// A token's place is counted from its own start: -1 in the yard, 0-50 on the
// track, 51-55 up its home column, 56 home. A 6 brings a token out. Landing
// on another colour's token sends it back to its yard, except on the safe
// squares (the four starts and the four stars). A 6, a capture or reaching
// home gives another roll. The first to bring all four home wins.
const LUDO_COLORS = ['red', 'green', 'yellow', 'blue'];
const LUDO_START = { red: 0, green: 13, yellow: 26, blue: 39 };
const LUDO_SAFE = [0, 8, 13, 21, 26, 34, 39, 47];
const LUDO_HOME = 56;
const LUDO_MAX = 4;

class GameError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

const bump = (game, patch) => Object.assign({}, game, patch, {
  moves: (Number(game.moves) || 0) + 1,
  version: (Number(game.version) || 0) + 1,
});
function checkVersion(game, version) {
  if (Number(version) !== Number(game.version)) throw new GameError('game_moved', 'The board changed just now. Look again.', 409);
}
const More = require('./hellooGamesMore').createMore({ GameError, bump, checkVersion });
const Compete = require('./hellooCompete');

// ── Tic-tac-toe ──────────────────────────────────────────────────────────
function tttOutcome(board) {
  for (const line of TTT_LINES) {
    const [a, b, c] = line;
    if (board[a] !== '.' && board[a] === board[b] && board[a] === board[c]) return { winner: board[a], line };
  }
  if (!board.includes('.')) return { winner: 'draw', line: null };
  return null;
}
function newTtt(fromId, toId) {
  return { type: 'ttt', board: TTT_EMPTY, x: fromId, o: toId, turn: 'x', status: 'playing', winner: '', line: [], moves: 0, version: 0 };
}
function markOf(game, by, sameId) {
  const mark = sameId(by, game.x) ? 'x' : sameId(by, game.o) ? 'o' : null;
  if (!mark) throw new GameError('not_playing', 'You are not playing this game.', 403);
  if (game.status !== 'playing') throw new GameError('game_over', 'This game is over.', 409);
  if (game.turn !== mark) throw new GameError('not_your_turn', 'It is their turn.', 409);
  return mark;
}
function tttMove(game, by, cell, version, sameId) {
  if (!game || game.type !== 'ttt') throw new GameError('not_ttt', 'That is not a tic-tac-toe game.');
  if (game.status !== 'playing') throw new GameError('game_over', 'This game is over.', 409);
  checkVersion(game, version);
  const mark = markOf(game, by, sameId);
  const at = Number(cell);
  if (!Number.isInteger(at) || at < 0 || at > 8) throw new GameError('bad_cell', 'Pick a square.');
  if (game.board[at] !== '.') throw new GameError('taken', 'That square is taken.', 409);
  const board = game.board.slice(0, at) + mark + game.board.slice(at + 1);
  const end = tttOutcome(board);
  return bump(game, { board, turn: end ? '' : (mark === 'x' ? 'o' : 'x'), status: end ? 'over' : 'playing', winner: end ? end.winner : '', line: end && end.line ? end.line : [] });
}

// ── Connect Four ─────────────────────────────────────────────────────────
// The board is 42 characters, row by row from the TOP. A disc drops to the
// lowest empty square of its column.
function newC4(fromId, toId) {
  return { type: 'c4', board: C4_EMPTY, x: fromId, o: toId, turn: 'x', status: 'playing', winner: '', line: [], moves: 0, version: 0 };
}
function c4Line(board, at) {
  const me = board[at]; const r0 = Math.floor(at / C4_COLS), c0 = at % C4_COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [at];
    for (const s of [1, -1]) {
      let r = r0 + dr * s, c = c0 + dc * s;
      while (r >= 0 && r < C4_ROWS && c >= 0 && c < C4_COLS && board[r * C4_COLS + c] === me) { line.push(r * C4_COLS + c); r += dr * s; c += dc * s; }
    }
    if (line.length >= 4) return line.sort((a, b) => a - b);
  }
  return null;
}
function c4Move(game, by, col, version, sameId) {
  if (!game || game.type !== 'c4') throw new GameError('not_c4', 'That is not a Connect Four game.');
  if (game.status !== 'playing') throw new GameError('game_over', 'This game is over.', 409);
  checkVersion(game, version);
  const mark = markOf(game, by, sameId);
  const c = Number(col);
  if (!Number.isInteger(c) || c < 0 || c >= C4_COLS) throw new GameError('bad_column', 'Pick a column.');
  let at = -1;
  for (let r = C4_ROWS - 1; r >= 0; r--) if (game.board[r * C4_COLS + c] === '.') { at = r * C4_COLS + c; break; }
  if (at < 0) throw new GameError('column_full', 'That column is full.', 409);
  const board = game.board.slice(0, at) + mark + game.board.slice(at + 1);
  const line = c4Line(board, at);
  const full = !board.includes('.');
  return bump(game, { board, turn: line || full ? '' : (mark === 'x' ? 'o' : 'x'), status: line || full ? 'over' : 'playing', winner: line ? mark : full ? 'draw' : '', line: line || [], last: at });
}

// ── Ludo ─────────────────────────────────────────────────────────────────
function newLudo(fromId) {
  return { type: 'ludo', status: 'waiting', seats: [fromId], tokens: [-1, -1, -1, -1], turnSeat: 0, dice: 0, winner: '', last: null, moves: 0, version: 0 };
}
const ludoAbs = (seat, p) => (LUDO_START[LUDO_COLORS[seat]] + p) % 52;
const ludoTokens = (game, seat) => (game.tokens || []).slice(seat * 4, seat * 4 + 4);
function ludoCanMove(p, dice) {
  if (p === LUDO_HOME) return false;
  if (p < 0) return dice === 6;
  return p + dice <= LUDO_HOME;
}
function ludoMovable(game, seat, dice) {
  return ludoTokens(game, seat).map((p, i) => (ludoCanMove(p, dice) ? i : -1)).filter((i) => i >= 0);
}
const ludoNext = (game, seat) => (seat + 1) % game.seats.length;
function ludoAct(game, by, body, version, sameId, { members = [], rng = () => crypto.randomInt(1, 7) } = {}) {
  if (!game || game.type !== 'ludo') throw new GameError('not_ludo', 'That is not a Ludo game.');
  if (game.status === 'over') throw new GameError('game_over', 'This game is over.', 409);
  checkVersion(game, version);
  const action = String((body && body.action) || '');
  const seat = (game.seats || []).findIndex((s) => sameId(s, by));
  if (action === 'join') {
    if (game.status !== 'waiting') throw new GameError('started', 'This game has started.', 409);
    if (seat >= 0) throw new GameError('seated', 'You are already in this game.', 409);
    if (!members.some((m) => sameId(m, by))) throw new GameError('not_playing', 'You are not in this chat.', 403);
    if (game.seats.length >= LUDO_MAX) throw new GameError('full', 'This game is full: four players.', 409);
    return bump(game, { seats: game.seats.concat([by]), tokens: game.tokens.concat([-1, -1, -1, -1]), last: { seat: game.seats.length, kind: 'join' } });
  }
  if (seat < 0) throw new GameError('not_playing', 'You are not playing this game.', 403);
  if (action === 'start') {
    if (game.status !== 'waiting') throw new GameError('started', 'This game has started.', 409);
    if (seat !== 0) throw new GameError('not_starter', 'Whoever began the game starts it.', 403);
    if (game.seats.length < 2) throw new GameError('need_players', 'Wait for at least one more player.', 409);
    return bump(game, { status: 'playing', turnSeat: 0, dice: 0, last: { seat: 0, kind: 'start' } });
  }
  if (game.status !== 'playing') throw new GameError('not_started', 'The game has not started yet.', 409);
  if (game.turnSeat !== seat) throw new GameError('not_your_turn', 'It is not your turn.', 409);
  if (action === 'roll') {
    if (game.dice) throw new GameError('rolled', 'You have rolled: move a token.', 409);
    const dice = Number(rng());
    if (!Number.isInteger(dice) || dice < 1 || dice > 6) throw new Error('bad dice');
    // Nothing can move: the turn passes.
    if (ludoMovable(game, seat, dice).length === 0) return bump(game, { dice: 0, turnSeat: ludoNext(game, seat), last: { seat, kind: 'skip', dice } });
    return bump(game, { dice, last: { seat, kind: 'roll', dice } });
  }
  if (action === 'move') {
    const dice = Number(game.dice);
    if (!dice) throw new GameError('roll_first', 'Roll the dice first.', 409);
    const token = Number(body.token);
    if (!Number.isInteger(token) || token < 0 || token > 3) throw new GameError('bad_token', 'Pick one of your tokens.');
    const tokens = game.tokens.slice();
    const at = seat * 4 + token;
    const p = tokens[at];
    if (!ludoCanMove(p, dice)) throw new GameError('cannot_move', 'That token cannot move that far.', 409);
    const np = p < 0 ? 0 : p + dice;
    tokens[at] = np;
    let captured = 0;
    if (np <= 50 && !LUDO_SAFE.includes(ludoAbs(seat, np))) {
      for (let s = 0; s < game.seats.length; s++) {
        if (s === seat) continue;
        for (let t = 0; t < 4; t++) {
          const q = tokens[s * 4 + t];
          if (q >= 0 && q <= 50 && ludoAbs(s, q) === ludoAbs(seat, np)) { tokens[s * 4 + t] = -1; captured += 1; }
        }
      }
    }
    const won = tokens.slice(seat * 4, seat * 4 + 4).every((q) => q === LUDO_HOME);
    const again = !won && (dice === 6 || captured > 0 || np === LUDO_HOME);
    return bump(game, { tokens, dice: 0, status: won ? 'over' : 'playing', winner: won ? String(seat) : '', turnSeat: won || again ? seat : ludoNext(game, seat), last: { seat, kind: 'move', dice, token, from: p, to: np, captured } });
  }
  throw new GameError('bad_action', 'That is not a move in Ludo.');
}

// ── New games and moves ──────────────────────────────────────────────────
// `word`: for a Word of the day card, the result the server already holds.
function gameFromBody(body, { fromId, toId, inGroup, word = null, daily = null }) {
  const g = (body && body.game) || {};
  const type = String(g.type || '');
  if (!GAME_TYPES.includes(type)) throw new GameError('bad_game', 'That game is not here.');
  if (type === 'cup') {
    if (!inGroup) throw new GameError('cup_in_group', 'A chess cup is played in a group.');
    return Compete.newCup(fromId, { name: g.name, rounds: g.rounds, play: g.play !== false });
  }
  if (['ttt', 'c4', 'chess', 'battle'].includes(type)) {
    if (inGroup || !toId) throw new GameError('game_for_two', `${GAME_NAMES[type]} is for two: play it in a chat with one person.`);
    if (type === 'chess') return Object.assign(More.newChess(fromId, toId), g.rated === true ? { rated: true } : {});
    if (type === 'battle') return More.newBattle(fromId, toId);
    return type === 'ttt' ? newTtt(fromId, toId) : newC4(fromId, toId);
  }
  if (type === 'ludo') return newLudo(fromId);
  if (type === 'snakes') return More.newSnakes(fromId);
  if (type === 'dots') return More.newDots(fromId);
  if (type === 'bingo') return More.newBingo(fromId);
  if (type === 'draw') return More.newDraw(fromId);
  if (type === 'puzzle') {
    if (!daily || !daily.done) throw new GameError('daily_not_done', 'Finish today\'s puzzle first.', 409);
    return { type, day: daily.day, level: daily.level, won: true, seconds: Number(daily.seconds) || 0 };
  }
  if (type === 'sudoku' || type === 'emoji') {
    if (!daily || !daily.done) throw new GameError('daily_not_done', 'Finish today\'s game first.', 409);
    if (type === 'sudoku') return { type, day: daily.day, level: daily.level, won: Boolean(daily.won), seconds: Number(daily.seconds) || 0, tries: Number(daily.mistakes) || 0, hints: Number(daily.hints) || 0 };
    return { type, day: daily.day, won: Boolean(daily.won), tries: Number(daily.score) || 0, rows: [String(daily.row || '')], seconds: Number(daily.seconds) || 0 };
  }
  if (type === 'word') {
    if (!word || !word.done) throw new GameError('word_not_done', 'Finish today\'s word first.', 409);
    return { type: 'word', day: word.day, tries: word.won ? word.guesses.length : 0, rows: word.rows.slice(0, 6) };
  }
  const score = typeof g.score === 'number' ? g.score : NaN;
  if (!Number.isInteger(score) || score < 0 || score > FRUIT_MAX) throw new GameError('bad_score', 'That score cannot be sent.');
  return { type: 'fruit', score };
}

function gameAct(game, by, body, sameId, opts = {}) {
  const b = body || {};
  if (!game || !game.type) throw new GameError('not_a_game', 'That is not a game.');
  if (game.type === 'ttt') return tttMove(game, by, b.cell, b.version, sameId);
  if (game.type === 'c4') return c4Move(game, by, b.col, b.version, sameId);
  if (game.type === 'ludo') return ludoAct(game, by, b, b.version, sameId, opts);
  if (game.type === 'snakes') return More.snakesAct(game, by, b, sameId, opts);
  if (game.type === 'dots') return More.dotsAct(game, by, b, sameId, opts);
  if (game.type === 'chess') return More.chessAct(game, by, b, sameId, opts);
  if (game.type === 'bingo') return More.bingoAct(game, by, b, sameId, opts);
  if (game.type === 'battle') return More.battleAct(game, by, b, sameId, opts);
  if (game.type === 'draw') return More.drawAct(game, by, b, sameId, opts);
  if (game.type === 'cup') throw new GameError('cup_route', 'Use the cup to do that.');
  throw new GameError('not_ttt', 'That card takes no moves.');
}

// What the phones get. Ids as strings.
function gameOut(game) {
  if (!game || !game.type) return null;
  if (game.type === 'fruit') return { type: 'fruit', score: Number(game.score) || 0 };
  if (game.type === 'word') return { type: 'word', day: game.day || '', tries: Number(game.tries) || 0, rows: Array.isArray(game.rows) ? game.rows.slice(0, 6) : [] };
  if (game.type === 'sudoku') return { type: 'sudoku', day: game.day || '', level: game.level || '', won: Boolean(game.won), seconds: Number(game.seconds) || 0, tries: Number(game.tries) || 0, hints: Number(game.hints) || 0 };
  if (game.type === 'puzzle') return { type: 'puzzle', day: game.day || '', level: game.level || '', won: Boolean(game.won), seconds: Number(game.seconds) || 0 };
  if (game.type === 'cup') return Compete.cupOut(game);
  if (game.type === 'emoji') return { type: 'emoji', day: game.day || '', won: Boolean(game.won), tries: Number(game.tries) || 0, rows: Array.isArray(game.rows) ? game.rows.slice(0, 1) : [], seconds: Number(game.seconds) || 0 };
  const base = { type: game.type, status: game.status || 'playing', winner: game.winner || '', moves: Number(game.moves) || 0, version: Number(game.version) || 0 };
  if (game.type === 'chess') {
    // Rated or friendly; how much each side's rating moved; the cup game.
    const extra = { rated: Boolean(game.rated) };
    if (game.delta) extra.delta = { x: Number(game.delta.x) || 0, o: Number(game.delta.o) || 0 };
    if (game.cup) Object.assign(extra, { cup: String(game.cup), cupRound: Number(game.cupRound) || 0, cupBoard: Number(game.cupBoard) || 0 });
    return Object.assign(base, More.moreOut(game), extra);
  }
  if (MORE_TYPES.includes(game.type)) return Object.assign(base, More.moreOut(game));
  if (game.type === 'ludo') {
    return Object.assign(base, {
      seats: (game.seats || []).map(String), colors: (game.seats || []).map((_, i) => LUDO_COLORS[i]),
      tokens: (game.tokens || []).slice(0, 16).map(Number), turnSeat: Number(game.turnSeat) || 0, dice: Number(game.dice) || 0,
      last: game.last || null,
    });
  }
  return Object.assign(base, {
    board: String(game.board || (game.type === 'c4' ? C4_EMPTY : TTT_EMPTY)), x: String(game.x || ''), o: String(game.o || ''),
    turn: game.turn || '', line: Array.isArray(game.line) ? game.line.slice(0, 7) : [],
  }, game.type === 'c4' ? { last: typeof game.last === 'number' ? game.last : -1 } : {});
}

const GAME_NAMES = { ttt: 'Tic-tac-toe', c4: 'Connect Four', ludo: 'Ludo', snakes: 'Snakes & Ladders', dots: 'Dots and Boxes', chess: 'Chess', bingo: 'Bingo', battle: 'Battleship', draw: 'Draw & Guess' };
// A player's own secret part of a game, or null.
function gameMine(game, by, sameId) { return game && MORE_TYPES.includes(game.type) ? More.moreMine(game, by, sameId) : null; }
function gamePreview(game) {
  if (!game) return 'Game';
  if (game.type === 'fruit') return `Phal Kaat · ${Number(game.score) || 0} points`;
  if (game.type === 'word') return game.tries ? `Word of the day · got it in ${game.tries}` : 'Word of the day · not today';
  if (game.type === 'sudoku') return game.won ? `Sudoku · solved in ${Math.floor((Number(game.seconds) || 0) / 60)}:${String((Number(game.seconds) || 0) % 60).padStart(2, '0')}` : 'Sudoku · not today';
  if (game.type === 'emoji') return `Emoji movie · ${Number(game.tries) || 0}/5`;
  if (game.type === 'puzzle') return `${PUZZLE_NAMES[game.level] || 'Puzzle'} · solved in ${Math.floor((Number(game.seconds) || 0) / 60)}:${String((Number(game.seconds) || 0) % 60).padStart(2, '0')}`;
  if (game.type === 'cup') return Compete.cupPreview(game);
  const name = GAME_NAMES[game.type] || 'Game';
  if (game.status === 'waiting') return `${name} · join in`;
  if (game.status === 'over') return game.winner === 'draw' ? `${name} · a draw` : `${name} · game over`;
  return name;
}

module.exports = {
  GAME_TYPES, TTT_EMPTY, C4_EMPTY, C4_COLS, C4_ROWS, FRUIT_MAX, LUDO_COLORS, LUDO_SAFE, LUDO_HOME, GameError,
  tttOutcome, newTtt, newC4, newLudo, gameFromBody, tttMove, c4Move, ludoAct, ludoMovable, gameAct, gameOut, gamePreview, gameMine,
  MORE_TYPES, More, Compete,
};
