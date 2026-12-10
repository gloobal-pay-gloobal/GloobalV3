// lib/hellooGames.js — games inside a Helloo chat (11 Dec 2026).
//
// A game is a chat message of kind 'game'. It goes through the ordinary send
// route, so blocks, paid reach and private chats apply to it exactly as to
// any message. Two kinds so far:
//
//   - 'ttt' (tic-tac-toe): two people in a one-to-one chat. Its board lives
//     on the message; each move rewrites it (POST /api/helloo/messages/:id/
//     game) and both phones get the new card. The SERVER checks every move —
//     whose turn, an empty square, a game still going — and decides the
//     winner, so neither phone can cheat.
//   - 'fruit' (Phal Kaat): a solo score, sent to the chat as "beat my score".
//
// Just for fun: no money, no stakes, no prizes (India's Promotion and
// Regulation of Online Gaming Act 2025 bans online money games). Nothing
// here may ever touch a balance.

const GAME_TYPES = ['ttt', 'fruit'];
const TTT_EMPTY = '.........';
const TTT_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
// The highest score one minute of Phal Kaat can reach, with room to spare.
const FRUIT_MAX = 2000;

class GameError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}

function tttOutcome(board) {
  for (const line of TTT_LINES) {
    const [a, b, c] = line;
    if (board[a] !== '.' && board[a] === board[b] && board[a] === board[c]) return { winner: board[a], line };
  }
  if (!board.includes('.')) return { winner: 'draw', line: null };
  return null;
}

// A new tic-tac-toe game: whoever sends the invite is X and goes first.
function newTtt(fromId, toId) {
  return { type: 'ttt', board: TTT_EMPTY, x: fromId, o: toId, turn: 'x', status: 'playing', winner: '', line: [], moves: 0, version: 0 };
}

// Checks a new game from the phone and returns what is stored.
function gameFromBody(body, { fromId, toId, inGroup }) {
  const g = (body && body.game) || {};
  const type = String(g.type || '');
  if (!GAME_TYPES.includes(type)) throw new GameError('bad_game', 'That game is not here.');
  if (type === 'ttt') {
    if (inGroup || !toId) throw new GameError('game_for_two', 'Tic-tac-toe is for two: play it in a chat with one person.');
    return newTtt(fromId, toId);
  }
  const score = typeof g.score === 'number' ? g.score : NaN;
  if (!Number.isInteger(score) || score < 0 || score > FRUIT_MAX) throw new GameError('bad_score', 'That score cannot be sent.');
  return { type: 'fruit', score };
}

// One move. `game` is what the message holds now, `by` the mover's account
// id, `sameId` the id comparer. Returns the new game (never changes `game`).
function tttMove(game, by, cell, version, sameId) {
  if (!game || game.type !== 'ttt') throw new GameError('not_ttt', 'That is not a tic-tac-toe game.');
  if (game.status !== 'playing') throw new GameError('game_over', 'This game is over.', 409);
  if (Number(version) !== Number(game.version)) throw new GameError('game_moved', 'The board changed just now. Look again.', 409);
  const mark = sameId(by, game.x) ? 'x' : sameId(by, game.o) ? 'o' : null;
  if (!mark) throw new GameError('not_playing', 'You are not playing this game.', 403);
  if (game.turn !== mark) throw new GameError('not_your_turn', 'It is their turn.', 409);
  const at = Number(cell);
  if (!Number.isInteger(at) || at < 0 || at > 8) throw new GameError('bad_cell', 'Pick a square.');
  if (game.board[at] !== '.') throw new GameError('taken', 'That square is taken.', 409);
  const board = game.board.slice(0, at) + mark + game.board.slice(at + 1);
  const end = tttOutcome(board);
  return Object.assign({}, game, {
    board,
    moves: (Number(game.moves) || 0) + 1,
    version: (Number(game.version) || 0) + 1,
    turn: end ? '' : (mark === 'x' ? 'o' : 'x'),
    status: end ? 'over' : 'playing',
    winner: end ? end.winner : '',
    line: end && end.line ? end.line : [],
  });
}

// What the phones get. Ids as strings.
function gameOut(game) {
  if (!game || !game.type) return null;
  if (game.type === 'fruit') return { type: 'fruit', score: Number(game.score) || 0 };
  return {
    type: 'ttt', board: String(game.board || TTT_EMPTY), x: String(game.x || ''), o: String(game.o || ''),
    turn: game.turn || '', status: game.status || 'playing', winner: game.winner || '',
    line: Array.isArray(game.line) ? game.line.slice(0, 3) : [], moves: Number(game.moves) || 0, version: Number(game.version) || 0,
  };
}

function gamePreview(game) {
  if (!game) return 'Game';
  if (game.type === 'fruit') return `Phal Kaat · ${Number(game.score) || 0} points`;
  if (game.status === 'over') return game.winner === 'draw' ? 'Tic-tac-toe · a draw' : 'Tic-tac-toe · game over';
  return 'Tic-tac-toe';
}

module.exports = { GAME_TYPES, TTT_EMPTY, FRUIT_MAX, GameError, tttOutcome, newTtt, gameFromBody, tttMove, gameOut, gamePreview };
