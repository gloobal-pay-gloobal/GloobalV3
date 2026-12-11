// lib/hellooGamesMore.js — more games inside a Helloo chat (11 Dec 2026).
//
// Used through lib/hellooGames.js, which owns the shared rules (versions,
// errors) and sends each move here by the game's type:
//
//   - 'snakes'  Snakes & Ladders, 2-4 players. Server dice; exact 100 wins.
//   - 'dots'    Dots and Boxes, 2-4 players, 5 x 5 dots. Close a box, go again.
//   - 'chess'   Chess, two players. chess.js checks every move; the phones
//               get the legal moves to show.
//   - 'bingo'   5 x 5 Bingo, 2-8 players. Each card is SECRET: kept in
//               game.hidden, never in what the chat sees (gameOut), only
//               handed to its own player (gameMine).
//   - 'battle'  Battleship, two players. Each fleet is secret the same way.
//   - 'draw'    Draw & Guess, 2-8 players. The word is secret to all but the
//               one drawing.
//
// Just for fun: no money, no stakes, no prizes. Nothing here touches a balance.
const crypto = require('crypto');
const { Chess } = require('chess.js');

const rnd = (n) => crypto.randomInt(0, n);
function shuffled(list, rng = rnd) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rng(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function createMore({ GameError, bump, checkVersion }) {
  const seatOf = (game, by, sameId) => (game.seats || []).findIndex((s) => sameId(s, by));
  const mustSeat = (seat) => { if (seat < 0) throw new GameError('not_playing', 'You are not playing this game.', 403); };
  const notOver = (game) => { if (game.status === 'over') throw new GameError('game_over', 'This game is over.', 409); };
  const playing = (game) => { if (game.status !== 'playing') throw new GameError('not_started', 'The game has not started yet.', 409); };
  const myTurn = (game, seat) => { if (game.turnSeat !== seat) throw new GameError('not_your_turn', 'It is not your turn.', 409); };
  const nextSeat = (game, seat) => (seat + 1) % game.seats.length;

  // Whoever begins a group game sits first; others join; the first starts it.
  function join(game, by, members, sameId, max, extra = {}) {
    if (game.status !== 'waiting') throw new GameError('started', 'This game has started.', 409);
    if (seatOf(game, by, sameId) >= 0) throw new GameError('seated', 'You are already in this game.', 409);
    if (!members.some((m) => sameId(m, by))) throw new GameError('not_playing', 'You are not in this chat.', 403);
    if (game.seats.length >= max) throw new GameError('full', `This game is full: ${max} players.`, 409);
    return bump(game, Object.assign({ seats: game.seats.concat([by]), last: { seat: game.seats.length, kind: 'join' } }, extra));
  }
  function startCheck(game, seat, min = 2) {
    if (game.status !== 'waiting') throw new GameError('started', 'This game has started.', 409);
    if (seat !== 0) throw new GameError('not_starter', 'Whoever began the game starts it.', 403);
    if (game.seats.length < min) throw new GameError('need_players', 'Wait for at least one more player.', 409);
  }

  // ── Snakes & Ladders ───────────────────────────────────────────────────
  // Start off the board (0). Roll and move; a ladder's foot takes you up, a
  // snake's head takes you down. Past 100 you stay put: exactly 100 wins.
  // A 6 rolls again.
  const SNAKES_JUMPS = { 4: 25, 13: 46, 33: 49, 42: 63, 50: 69, 62: 81, 74: 92, 27: 5, 40: 3, 43: 18, 54: 31, 66: 45, 76: 58, 89: 53, 99: 41 };
  const newSnakes = (fromId) => ({ type: 'snakes', status: 'waiting', seats: [fromId], pos: [0], turnSeat: 0, dice: 0, winner: '', last: null, moves: 0, version: 0 });
  function snakesAct(game, by, b, sameId, { members = [], rng = () => crypto.randomInt(1, 7) } = {}) {
    notOver(game); checkVersion(game, b.version);
    const action = String(b.action || '');
    if (action === 'join') return join(game, by, members, sameId, 4, { pos: (game.pos || []).concat([0]) });
    const seat = seatOf(game, by, sameId); mustSeat(seat);
    if (action === 'start') { startCheck(game, seat); return bump(game, { status: 'playing', turnSeat: 0, last: { seat: 0, kind: 'start' } }); }
    playing(game); myTurn(game, seat);
    if (action !== 'roll') throw new GameError('bad_move', 'Roll the dice.');
    const dice = Number(rng());
    if (!Number.isInteger(dice) || dice < 1 || dice > 6) throw new Error('bad dice');
    const from = Number(game.pos[seat]) || 0;
    let to = from + dice;
    let via = '';
    if (to > 100) { to = from; via = 'stay'; }
    else if (SNAKES_JUMPS[to]) { via = SNAKES_JUMPS[to] > to ? 'ladder' : 'snake'; to = SNAKES_JUMPS[to]; }
    const pos = game.pos.slice(); pos[seat] = to;
    const last = { seat, kind: 'roll', dice, from, to, via, at: from + dice };
    if (to === 100) return bump(game, { pos, dice, status: 'over', winner: String(seat), last });
    return bump(game, { pos, dice, turnSeat: dice === 6 ? seat : nextSeat(game, seat), last });
  }

  // ── Dots and Boxes ─────────────────────────────────────────────────────
  // 5 x 5 dots, 4 x 4 boxes. 40 lines: 0-19 across (row r 0-4, col c 0-3:
  // r*4+c), 20-39 down (row r 0-3, col c 0-4: 20+r*5+c). Each holds the seat
  // that drew it. Closing a box claims it and draws again.
  const DOTS_EDGES = 40, DOTS_BOXES = 16;
  const boxEdges = (r, c) => [r * 4 + c, (r + 1) * 4 + c, 20 + r * 5 + c, 20 + r * 5 + c + 1];
  const newDots = (fromId) => ({ type: 'dots', status: 'waiting', seats: [fromId], edges: '.'.repeat(DOTS_EDGES), boxes: '.'.repeat(DOTS_BOXES), turnSeat: 0, winner: '', last: null, moves: 0, version: 0 });
  function dotsScores(game) {
    const s = (game.seats || []).map(() => 0);
    for (const ch of String(game.boxes || '')) if (ch !== '.') s[Number(ch)] = (s[Number(ch)] || 0) + 1;
    return s;
  }
  function dotsAct(game, by, b, sameId, { members = [] } = {}) {
    notOver(game); checkVersion(game, b.version);
    const action = String(b.action || '');
    if (action === 'join') return join(game, by, members, sameId, 4);
    const seat = seatOf(game, by, sameId); mustSeat(seat);
    if (action === 'start') { startCheck(game, seat); return bump(game, { status: 'playing', turnSeat: 0, last: { seat: 0, kind: 'start' } }); }
    playing(game); myTurn(game, seat);
    const line = Number(b.line);
    if (!Number.isInteger(line) || line < 0 || line >= DOTS_EDGES) throw new GameError('bad_line', 'Pick a line between two dots.');
    if (game.edges[line] !== '.') throw new GameError('taken', 'That line is drawn.', 409);
    const edges = game.edges.slice(0, line) + String(seat) + game.edges.slice(line + 1);
    let boxes = game.boxes;
    let closed = 0;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const i = r * 4 + c;
      if (boxes[i] !== '.') continue;
      const e = boxEdges(r, c);
      if (e.includes(line) && e.every((k) => edges[k] !== '.')) { boxes = boxes.slice(0, i) + String(seat) + boxes.slice(i + 1); closed++; }
    }
    const patch = { edges, boxes, last: { seat, kind: 'line', line, closed } };
    if (!boxes.includes('.')) {
      const scores = dotsScores(Object.assign({}, game, { boxes }));
      const top = Math.max(...scores);
      const winners = scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
      return bump(game, Object.assign(patch, { status: 'over', winner: winners.length > 1 ? 'draw' : String(winners[0]) }));
    }
    return bump(game, Object.assign(patch, { turnSeat: closed ? seat : nextSeat(game, seat) }));
  }

  // ── Chess ──────────────────────────────────────────────────────────────
  // x plays White (began it), o plays Black. The game is the list of moves;
  // replaying them gives the position and catches three-fold repetition.
  const newChess = (fromId, toId) => ({ type: 'chess', status: 'playing', x: fromId, o: toId, sans: [], fen: new Chess().fen(), winner: '', reason: '', last: null, moves: 0, version: 0 });
  function chessReplay(game) {
    const c = new Chess();
    for (const san of game.sans || []) c.move(san);
    return c;
  }
  function chessAct(game, by, b, sameId) {
    notOver(game); checkVersion(game, b.version);
    const mark = sameId(by, game.x) ? 'x' : sameId(by, game.o) ? 'o' : null;
    if (!mark) throw new GameError('not_playing', 'You are not playing this game.', 403);
    const action = String(b.action || 'move');
    if (action === 'resign') return bump(game, { status: 'over', winner: mark === 'x' ? 'o' : 'x', reason: 'resigned', last: Object.assign({}, game.last || {}, { resigned: mark }) });
    const c = chessReplay(game);
    if ((c.turn() === 'w' ? 'x' : 'o') !== mark) throw new GameError('not_your_turn', 'It is not your turn.', 409);
    const from = String(b.from || ''), to = String(b.to || '');
    if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to)) throw new GameError('bad_move', 'Pick a piece and a square.');
    const promotion = ['q', 'r', 'b', 'n'].includes(b.promotion) ? b.promotion : 'q';
    let mv;
    try { mv = c.move({ from, to, promotion }); } catch (e) { mv = null; }
    if (!mv) throw new GameError('illegal', 'That move is not allowed.', 409);
    const patch = { sans: (game.sans || []).concat([mv.san]), fen: c.fen(), last: { from: mv.from, to: mv.to, san: mv.san, captured: mv.captured || '' } };
    if (c.isCheckmate()) Object.assign(patch, { status: 'over', winner: mark, reason: 'checkmate' });
    else if (c.isDraw()) Object.assign(patch, { status: 'over', winner: 'draw', reason: c.isStalemate() ? 'stalemate' : c.isThreefoldRepetition() ? 'repetition' : c.isInsufficientMaterial() ? 'material' : 'fifty' });
    return bump(game, patch);
  }
  function chessOut(game) {
    const c = new Chess(game.fen || undefined);
    const board = c.board().flat().map((sq) => (sq ? (sq.color === 'w' ? sq.type.toUpperCase() : sq.type) : '.')).join('');
    const legal = {};
    if (game.status !== 'over') for (const m of c.moves({ verbose: true })) (legal[m.from] = legal[m.from] || []).push(m.to);
    return { board, turn: c.turn() === 'w' ? 'x' : 'o', check: c.inCheck(), legal, sans: (game.sans || []).slice(-6), reason: game.reason || '', last: game.last || null };
  }

  // ── Bingo ──────────────────────────────────────────────────────────────
  // Each player lays 1-25 on a 5 x 5 card, in secret. Take turns calling a
  // number; everyone's card crosses it. Every full row, column or diagonal
  // lights a letter of BINGO; five lights wins. If a call lights five for
  // more than one, the caller wins if among them, else the first seated.
  const BINGO_LINES = (() => {
    const l = [];
    for (let r = 0; r < 5; r++) l.push([0, 1, 2, 3, 4].map((c) => r * 5 + c));
    for (let c = 0; c < 5; c++) l.push([0, 1, 2, 3, 4].map((r) => r * 5 + c));
    l.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
    return l;
  })();
  const BINGO_MAX = 8;
  function bingoCount(card, called) {
    const set = new Set(called);
    return Math.min(5, BINGO_LINES.filter((line) => line.every((i) => set.has(card[i]))).length);
  }
  function cleanCard(raw) {
    if (!Array.isArray(raw) || raw.length !== 25) throw new GameError('bad_card', 'Fill every square with 1 to 25.');
    const card = raw.map(Number);
    const seen = new Set(card);
    if (seen.size !== 25 || card.some((n) => !Number.isInteger(n) || n < 1 || n > 25)) throw new GameError('bad_card', 'Use each number 1 to 25 once.');
    return card;
  }
  const newBingo = (fromId) => ({ type: 'bingo', status: 'waiting', seats: [fromId], ready: [false], marks: [0], called: [], turnSeat: 0, hidden: { cards: {} }, winner: '', last: null, moves: 0, version: 0 });
  function bingoAct(game, by, b, sameId, { members = [], rng = rnd } = {}) {
    notOver(game); checkVersion(game, b.version);
    const action = String(b.action || '');
    if (action === 'join') return join(game, by, members, sameId, BINGO_MAX, { ready: (game.ready || []).concat([false]), marks: (game.marks || []).concat([0]) });
    const seat = seatOf(game, by, sameId); mustSeat(seat);
    if (action === 'card') {
      if (game.status !== 'waiting') throw new GameError('started', 'Cards are set once the game starts.', 409);
      const card = b.shuffle ? shuffled(Array.from({ length: 25 }, (_, i) => i + 1), rng) : cleanCard(b.card);
      const cards = Object.assign({}, (game.hidden && game.hidden.cards) || {}, { [seat]: card });
      const ready = (game.ready || []).slice(); ready[seat] = true;
      return bump(game, { ready, hidden: Object.assign({}, game.hidden || {}, { cards }), last: { seat, kind: 'ready' } });
    }
    if (action === 'start') {
      startCheck(game, seat);
      if (!(game.ready || []).every(Boolean)) throw new GameError('not_ready', 'Wait until every card is ready.', 409);
      return bump(game, { status: 'playing', turnSeat: 0, last: { seat: 0, kind: 'start' } });
    }
    playing(game); myTurn(game, seat);
    if (action !== 'call') throw new GameError('bad_move', 'Call a number.');
    const n = Number(b.number);
    if (!Number.isInteger(n) || n < 1 || n > 25) throw new GameError('bad_number', 'Call a number from 1 to 25.');
    if ((game.called || []).includes(n)) throw new GameError('called', 'That number has been called.', 409);
    const called = (game.called || []).concat([n]);
    const cards = (game.hidden && game.hidden.cards) || {};
    const marks = game.seats.map((_, i) => (cards[i] ? bingoCount(cards[i], called) : 0));
    const last = { seat, kind: 'call', number: n };
    const full = marks.map((m, i) => (m >= 5 ? i : -1)).filter((i) => i >= 0);
    if (full.length) return bump(game, { called, marks, status: 'over', winner: String(full.includes(seat) ? seat : full[0]), last });
    return bump(game, { called, marks, turnSeat: nextSeat(game, seat), last });
  }

  // ── Battleship ─────────────────────────────────────────────────────────
  // 8 x 8 sea each. Five ships: 4, 3, 3, 2, 2 squares, straight, no overlap.
  // shots[s] is what seat s has fired at the other's sea: '.' not yet, 'o'
  // miss, 'x' hit, 's' a ship sunk (shown whole). A hit fires again.
  const SEA = 8, FLEET = [4, 3, 3, 2, 2];
  const FLEET_CELLS = FLEET.reduce((a, b) => a + b, 0);
  function cleanFleet(raw) {
    if (!Array.isArray(raw) || raw.length !== FLEET.length) throw new GameError('bad_fleet', 'Place all five ships.');
    const sizes = raw.map((s) => (Array.isArray(s) ? s.length : 0)).sort((a, b) => b - a);
    if (sizes.join() !== FLEET.join()) throw new GameError('bad_fleet', 'Ships are 4, 3, 3, 2 and 2 squares long.');
    const used = new Set();
    return raw.map((ship) => {
      const cells = ship.map(Number).sort((a, b) => a - b);
      if (cells.some((c) => !Number.isInteger(c) || c < 0 || c >= SEA * SEA || used.has(c))) throw new GameError('bad_fleet', 'Ships cannot overlap or leave the sea.');
      const across = cells.every((c, i) => i === 0 || (c === cells[i - 1] + 1 && Math.floor(c / SEA) === Math.floor(cells[0] / SEA)));
      const down = cells.every((c, i) => i === 0 || c === cells[i - 1] + SEA);
      if (!across && !down) throw new GameError('bad_fleet', 'Each ship is a straight line.');
      cells.forEach((c) => used.add(c));
      return cells;
    });
  }
  function randomFleet(rng = rnd) {
    for (;;) {
      const used = new Set();
      const fleet = [];
      let ok = true;
      for (const size of FLEET) {
        let placed = false;
        for (let tries = 0; tries < 200 && !placed; tries++) {
          const across = rng(2) === 0;
          const r = rng(across ? SEA : SEA - size + 1), c = rng(across ? SEA - size + 1 : SEA);
          const cells = Array.from({ length: size }, (_, k) => (across ? r * SEA + c + k : (r + k) * SEA + c));
          if (cells.some((x) => used.has(x))) continue;
          cells.forEach((x) => used.add(x)); fleet.push(cells); placed = true;
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return fleet;
    }
  }
  const newBattle = (fromId, toId) => ({ type: 'battle', status: 'setup', seats: [fromId, toId], ready: [false, false], shots: ['.'.repeat(SEA * SEA), '.'.repeat(SEA * SEA)], left: [FLEET.length, FLEET.length], turnSeat: 0, hidden: { fleets: {} }, winner: '', last: null, moves: 0, version: 0 });
  function battleAct(game, by, b, sameId, { rng = rnd } = {}) {
    notOver(game); checkVersion(game, b.version);
    const seat = seatOf(game, by, sameId); mustSeat(seat);
    const action = String(b.action || '');
    if (action === 'place') {
      if (game.status !== 'setup') throw new GameError('started', 'Ships are set once the battle starts.', 409);
      const fleet = b.shuffle ? randomFleet(rng) : cleanFleet(b.ships);
      const fleets = Object.assign({}, (game.hidden && game.hidden.fleets) || {}, { [seat]: fleet });
      const ready = game.ready.slice(); ready[seat] = true;
      return bump(game, { ready, hidden: Object.assign({}, game.hidden || {}, { fleets }), status: ready.every(Boolean) ? 'playing' : 'setup', turnSeat: 0, last: { seat, kind: 'ready' } });
    }
    if (game.status !== 'playing') throw new GameError('not_started', 'Both fleets must be placed first.', 409);
    myTurn(game, seat);
    if (action !== 'fire') throw new GameError('bad_move', 'Fire at a square.');
    const cell = Number(b.cell);
    if (!Number.isInteger(cell) || cell < 0 || cell >= SEA * SEA) throw new GameError('bad_cell', 'Pick a square.');
    let mine = game.shots[seat];
    if (mine[cell] !== '.') throw new GameError('taken', 'You have fired there.', 409);
    const theirs = game.hidden.fleets[1 - seat];
    const ship = theirs.find((s) => s.includes(cell));
    const set = (str, i, ch) => str.slice(0, i) + ch + str.slice(i + 1);
    mine = set(mine, cell, ship ? 'x' : 'o');
    let sunk = false;
    const left = game.left.slice();
    if (ship && ship.every((c) => mine[c] !== '.')) { sunk = true; for (const c of ship) mine = set(mine, c, 's'); left[1 - seat] -= 1; }
    const shots = game.shots.slice(); shots[seat] = mine;
    const last = { seat, kind: 'fire', cell, hit: Boolean(ship), sunk, size: sunk ? ship.length : 0 };
    const hits = mine.split('').filter((ch) => ch !== '.' && ch !== 'o').length;
    if (hits >= FLEET_CELLS) return bump(game, { shots, left, status: 'over', winner: String(seat), last });
    return bump(game, { shots, left, turnSeat: ship ? seat : 1 - seat, last });
  }

  // ── Draw & Guess ───────────────────────────────────────────────────────
  // Players take turns drawing a word only they can see; the rest guess.
  // Each round lasts DRAW_ROUND_MS. A right guess scores by speed and gives
  // the drawer points too. Two rounds a player, at most eight.
  const DRAW_ROUND_MS = 75 * 1000;
  const DRAW_POINTS = 2400; // drawing points kept a round
  const DRAW_WORDS = ['kite', 'mango', 'train', 'house', 'tree', 'sun', 'moon', 'star', 'fish', 'cat', 'dog', 'cow', 'elephant', 'lion', 'tiger', 'monkey', 'snake', 'bird', 'peacock', 'parrot', 'duck', 'rabbit', 'horse', 'camel', 'banana', 'apple', 'grapes', 'watermelon', 'pineapple', 'carrot', 'tomato', 'onion', 'chilli', 'samosa', 'pizza', 'burger', 'ice cream', 'cake', 'cup', 'teapot', 'bottle', 'glass', 'spoon', 'plate', 'bowl', 'umbrella', 'chair', 'table', 'bed', 'clock', 'lamp', 'phone', 'laptop', 'television', 'camera', 'guitar', 'drum', 'flute', 'bicycle', 'car', 'bus', 'truck', 'auto rickshaw', 'boat', 'ship', 'aeroplane', 'rocket', 'helicopter', 'bridge', 'mountain', 'river', 'rainbow', 'cloud', 'rain', 'snowman', 'flower', 'rose', 'lotus', 'leaf', 'cactus', 'football', 'cricket bat', 'ball', 'kite string', 'balloon', 'gift', 'candle', 'diya', 'crown', 'ring', 'glasses', 'hat', 'shoe', 'sock', 'shirt', 'saree', 'key', 'lock', 'door', 'window', 'ladder', 'scissors', 'pencil', 'book', 'bag', 'envelope', 'heart', 'smile', 'eye', 'hand', 'tooth', 'brush', 'comb', 'mirror', 'bell', 'fan', 'bucket', 'tent', 'castle', 'temple', 'pyramid', 'robot', 'ghost', 'alien', 'dinosaur', 'butterfly', 'spider', 'ant', 'bee', 'turtle', 'crab', 'octopus', 'whale', 'shark', 'penguin', 'owl', 'frog', 'mouse', 'pig', 'goat', 'sheep', 'chicken', 'egg', 'bread', 'cheese', 'popcorn', 'jalebi', 'laddoo', 'coconut', 'tea'];
  const drawHint = (word) => String(word || '').replace(/[a-z]/gi, '_');
  const cleanGuessText = (s) => String(s || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  const newDraw = (fromId) => ({ type: 'draw', status: 'waiting', seats: [fromId], scores: [0], round: 0, rounds: 0, turnSeat: 0, roundEnds: 0, strokes: [], guessed: [], guesses: [], hint: '', lastWord: '', hidden: { word: '' }, winner: '', last: null, moves: 0, version: 0 });
  function drawRound(game, round, now, rng) {
    const used = (game.hidden && game.hidden.used) || [];
    const pool = DRAW_WORDS.filter((w) => !used.includes(w));
    const word = (pool.length ? pool : DRAW_WORDS)[rng((pool.length ? pool : DRAW_WORDS).length)];
    return {
      round, turnSeat: round % game.seats.length, roundEnds: now + DRAW_ROUND_MS, strokes: [], guessed: [], guesses: [], hint: drawHint(word),
      hidden: Object.assign({}, game.hidden || {}, { word, used: used.concat([word]) }),
    };
  }
  function drawFinish(game, patch) {
    const scores = (patch.scores || game.scores).slice();
    const top = Math.max(...scores);
    const winners = scores.map((v, i) => (v === top ? i : -1)).filter((i) => i >= 0);
    return Object.assign(patch, { status: 'over', winner: winners.length > 1 ? 'draw' : String(winners[0]), roundEnds: 0, hint: '', strokes: [] });
  }
  function drawAct(game, by, b, sameId, { members = [], rng = rnd, now = Date.now() } = {}) {
    notOver(game);
    const action = String(b.action || '');
    // Drawing and guessing don't hang on a version: others' strokes arrive
    // all the time. Joining and starting do.
    if (action === 'join') { checkVersion(game, b.version); return join(game, by, members, sameId, 8, { scores: (game.scores || []).concat([0]) }); }
    const seat = seatOf(game, by, sameId); mustSeat(seat);
    if (action === 'start') {
      checkVersion(game, b.version); startCheck(game, seat);
      return bump(game, Object.assign({ status: 'playing', rounds: Math.min(8, game.seats.length * 2), last: { seat: 0, kind: 'start' } }, drawRound(game, 0, now, rng)));
    }
    playing(game);
    const timeUp = now >= Number(game.roundEnds || 0);
    const guessers = game.seats.length - 1;
    const allIn = (game.guessed || []).length >= guessers;
    if (action === 'draw' || action === 'clear') {
      myTurn(game, seat);
      if (timeUp || allIn) throw new GameError('round_over', 'This round is over.', 409);
      if (action === 'clear') return bump(game, { strokes: [] });
      const s = b.stroke || {};
      const p = Array.isArray(s.p) ? s.p.slice(0, 400).map((v) => Math.max(0, Math.min(1000, Math.round(Number(v) || 0)))) : [];
      if (p.length < 2 || p.length % 2) throw new GameError('bad_stroke', 'That line did not come through.');
      const have = (game.strokes || []).reduce((n, k) => n + (k.p ? k.p.length / 2 : 0), 0);
      if (have + p.length / 2 > DRAW_POINTS) throw new GameError('canvas_full', 'The page is full: clear it to draw more.', 409);
      const color = /^#[0-9a-f]{6}$/i.test(s.c) ? s.c : '#1F1535';
      const width = [3, 6, 12].includes(Number(s.w)) ? Number(s.w) : 6;
      const strokes = (game.strokes || []).slice();
      // A stroke can come in pieces: 'more' adds to the last one.
      if (s.more && strokes.length) { const lastStroke = strokes[strokes.length - 1]; strokes[strokes.length - 1] = Object.assign({}, lastStroke, { p: lastStroke.p.concat(p) }); }
      else strokes.push({ c: color, w: width, p });
      return bump(game, { strokes });
    }
    if (action === 'guess') {
      if (seat === game.turnSeat) throw new GameError('drawing', 'You are drawing this one.', 409);
      if (timeUp) throw new GameError('round_over', 'Time is up for this round.', 409);
      if ((game.guessed || []).includes(seat)) throw new GameError('guessed', 'You got it already.', 409);
      const text = cleanGuessText(b.text);
      if (!text) throw new GameError('bad_guess', 'Type a guess.');
      const word = (game.hidden && game.hidden.word) || '';
      const right = text === word || text.replace(/ /g, '') === word.replace(/ /g, '');
      const guesses = (game.guesses || []).concat([{ seat, text: right ? '' : text.slice(0, 24), ok: right }]).slice(-12);
      if (!right) return bump(game, { guesses, last: { seat, kind: 'miss' } });
      const left = Math.max(0, Number(game.roundEnds) - now);
      const scores = game.scores.slice();
      scores[seat] += 50 + Math.round((left / DRAW_ROUND_MS) * 50);
      scores[game.turnSeat] += 25;
      return bump(game, { guesses, scores, guessed: (game.guessed || []).concat([seat]), last: { seat, kind: 'got' } });
    }
    if (action === 'next') {
      if (!timeUp && !allIn && seat !== game.turnSeat) throw new GameError('round_on', 'This round is still going.', 409);
      const lastWord = (game.hidden && game.hidden.word) || '';
      const round = Number(game.round) + 1;
      if (round >= Number(game.rounds)) return bump(game, drawFinish(game, { lastWord, last: { seat, kind: 'end' } }));
      return bump(game, Object.assign({ lastWord, last: { seat, kind: 'next' } }, drawRound(game, round, now, rng)));
    }
    throw new GameError('bad_move', 'That is not a move in this game.');
  }

  // What every phone in the chat may see.
  function moreOut(game) {
    const base = { seats: (game.seats || []).map(String), turnSeat: Number(game.turnSeat) || 0, last: game.last || null };
    if (game.type === 'snakes') return Object.assign(base, { pos: (game.pos || []).map(Number), dice: Number(game.dice) || 0 });
    if (game.type === 'dots') return Object.assign(base, { edges: String(game.edges || '.'.repeat(DOTS_EDGES)), boxes: String(game.boxes || '.'.repeat(DOTS_BOXES)), scores: dotsScores(game) });
    if (game.type === 'chess') return Object.assign({ x: String(game.x || ''), o: String(game.o || '') }, chessOut(game));
    if (game.type === 'bingo') return Object.assign(base, { ready: (game.ready || []).map(Boolean), marks: (game.marks || []).map(Number), called: (game.called || []).map(Number) });
    if (game.type === 'battle') return Object.assign(base, { ready: (game.ready || []).map(Boolean), shots: (game.shots || []).map(String), left: (game.left || []).map(Number) });
    if (game.type === 'draw') {
      return Object.assign(base, {
        scores: (game.scores || []).map(Number), round: Number(game.round) || 0, rounds: Number(game.rounds) || 0, roundEnds: Number(game.roundEnds) || 0,
        strokes: Array.isArray(game.strokes) ? game.strokes : [], guessed: (game.guessed || []).map(Number), guesses: Array.isArray(game.guesses) ? game.guesses : [],
        hint: String(game.hint || ''), lastWord: String(game.lastWord || ''),
      });
    }
    return base;
  }
  // What only this player may see: their card, their fleet, the word they draw.
  function moreMine(game, by, sameId) {
    if (game.type === 'chess') return null;
    const seat = seatOf(game, by, sameId);
    if (seat < 0) return { seat: -1 };
    const h = game.hidden || {};
    if (game.type === 'bingo') return { seat, card: (h.cards && h.cards[seat]) || null };
    if (game.type === 'battle') return { seat, fleet: (h.fleets && h.fleets[seat]) || null };
    if (game.type === 'draw') return { seat, word: game.status === 'playing' && game.turnSeat === seat ? h.word || '' : '' };
    return { seat };
  }
  return {
    SNAKES_JUMPS, DOTS_EDGES, DOTS_BOXES, BINGO_LINES, SEA, FLEET, DRAW_WORDS, DRAW_ROUND_MS,
    newSnakes, newDots, newChess, newBingo, newBattle, newDraw,
    snakesAct, dotsAct, chessAct, bingoAct, battleAct, drawAct,
    bingoCount, randomFleet, cleanFleet, boxEdges, dotsScores, moreOut, moreMine,
  };
}

module.exports = { createMore, shuffled };
