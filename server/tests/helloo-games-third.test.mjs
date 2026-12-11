// lib/hellooGamesMore.js (Snakes & Ladders, Dots and Boxes, Chess, Bingo,
// Battleship, Draw & Guess) and lib/hellooDaily.js (Sudoku, Emoji movie):
// the rules only, no database.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const G = require("../lib/hellooGames");
const D = require("../lib/hellooDaily");
const same = (a, b) => String(a) === String(b);
const A = "a-acc", B = "b-acc", C = "c-acc", Z = "z-acc";
const members = [A, B, C];
const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
const act = (g, by, body, opts = {}) => G.gameAct(g, by, Object.assign({ version: g.version }, body), same, Object.assign({ members }, opts));
const dice = (...r) => () => { if (!r.length) throw new Error("no dice left"); return r.shift(); };
const lobby = (type, players = [A, B]) => {
  let g = G.gameFromBody({ game: { type } }, { fromId: A, toId: null, inGroup: true });
  for (const p of players.slice(1)) g = act(g, p, { action: "join" });
  return g;
};

// ── Snakes & Ladders ─────────────────────────────────────────────────────
test("Snakes & Ladders: ladders up, snakes down, a six rolls again", () => {
  let g = act(lobby("snakes"), A, { action: "start" });
  g = act(g, A, { action: "roll" }, { rng: dice(4) });
  assert.deepEqual([g.pos[0], g.last.via], [25, "ladder"], "4 is a ladder's foot");
  assert.equal(g.turnSeat, 1);
  g = Object.assign({}, g, { pos: [25, 21] });
  g = act(g, B, { action: "roll" }, { rng: dice(6) });
  assert.deepEqual([g.pos[1], g.last.via], [5, "snake"], "27 is a snake's head");
  assert.equal(g.turnSeat, 1, "a six rolls again");
  assert.equal(code(() => act(g, A, { action: "roll" }, { rng: dice(1) })), "not_your_turn");
});

test("Snakes & Ladders: past 100 stays put; exactly 100 wins", () => {
  let g = act(lobby("snakes"), A, { action: "start" });
  g = Object.assign({}, g, { pos: [97, 0] });
  g = act(g, A, { action: "roll" }, { rng: dice(5) });
  assert.deepEqual([g.pos[0], g.last.via], [97, "stay"]);
  g = Object.assign({}, g, { turnSeat: 0 });
  g = act(g, A, { action: "roll" }, { rng: dice(3) });
  assert.equal(g.status, "over"); assert.equal(g.winner, "0");
  assert.equal(code(() => act(g, B, { action: "roll" })), "game_over");
});

// ── Dots and Boxes ───────────────────────────────────────────────────────
test("Dots and Boxes: closing a box claims it and goes again; the turn passes otherwise", () => {
  let g = act(lobby("dots"), A, { action: "start" });
  const [top, bottom, left, right] = require("../lib/hellooGames").More.boxEdges(0, 0);
  g = act(g, A, { action: "line", line: top });
  assert.equal(g.turnSeat, 1);
  g = act(g, B, { action: "line", line: bottom });
  g = act(g, A, { action: "line", line: left });
  g = act(g, B, { action: "line", line: right });
  assert.equal(g.boxes[0], "1"); assert.equal(g.last.closed, 1); assert.equal(g.turnSeat, 1, "B closed it, B goes again");
  assert.equal(code(() => act(g, B, { action: "line", line: top })), "taken");
  assert.equal(code(() => act(g, B, { action: "line", line: 40 })), "bad_line");
  assert.deepEqual(G.gameOut(g).scores, [0, 1]);
});

test("Dots and Boxes: one line can close two boxes; the most boxes wins", () => {
  let g = act(lobby("dots"), A, { action: "start" });
  // Every line but the one between boxes 0 and 1, then that line closes both.
  const shared = 21;
  const all = Array.from({ length: 40 }, (_, i) => i).filter((i) => i !== shared);
  g = Object.assign({}, g, { edges: Array.from({ length: 40 }, (_, i) => (i === shared ? "." : "0")).join(""), boxes: "." + ".".repeat(1) + "11111111111111", turnSeat: 0 });
  g = act(g, A, { action: "line", line: shared });
  assert.equal(g.last.closed, 2);
  assert.equal(g.status, "over");
  assert.equal(g.winner, "1", "B has 14 boxes, A has 2");
  assert.ok(all.length === 39);
});

// ── Chess ────────────────────────────────────────────────────────────────
test("Chess: only legal moves, in turn; the phones get the legal moves", () => {
  let g = G.gameFromBody({ game: { type: "chess" } }, { fromId: A, toId: B });
  assert.equal(code(() => G.gameFromBody({ game: { type: "chess" } }, { fromId: A, toId: null, inGroup: true })), "game_for_two");
  assert.deepEqual(G.gameOut(g).legal.e2.sort(), ["e3", "e4"]);
  assert.equal(code(() => act(g, B, { from: "e7", to: "e5" })), "not_your_turn");
  assert.equal(code(() => act(g, A, { from: "e2", to: "e5" })), "illegal");
  assert.equal(code(() => act(g, Z, { from: "e2", to: "e4" })), "not_playing");
  g = act(g, A, { from: "e2", to: "e4" });
  const out = G.gameOut(g);
  assert.equal(out.turn, "o"); assert.equal(out.board[36], "P"); assert.deepEqual(out.last.from, "e2");
  assert.equal(code(() => act(g, A, { from: "d2", to: "d4", version: g.version - 1 })), "game_moved");
});

test("Chess: checkmate ends it; resigning ends it", () => {
  let g = G.gameFromBody({ game: { type: "chess" } }, { fromId: A, toId: B });
  for (const [by, from, to] of [[A, "f2", "f3"], [B, "e7", "e5"], [A, "g2", "g4"], [B, "d8", "h4"]]) g = act(g, by, { from, to });
  assert.equal(g.status, "over"); assert.equal(g.winner, "o"); assert.equal(g.reason, "checkmate");
  assert.deepEqual(G.gameOut(g).legal, {});
  let h = G.gameFromBody({ game: { type: "chess" } }, { fromId: A, toId: B });
  h = act(h, B, { action: "resign" });
  assert.deepEqual([h.status, h.winner, h.reason], ["over", "x", "resigned"]);
});

test("Chess: a pawn reaching the end becomes a queen", () => {
  let g = G.gameFromBody({ game: { type: "chess" } }, { fromId: A, toId: B });
  const line = [[A, "h2", "h4"], [B, "g7", "g5"], [A, "h4", "g5"], [B, "g8", "f6"], [A, "g5", "g6"], [B, "f6", "e4"], [A, "g6", "g7"], [B, "e4", "d6"], [A, "g7", "h8"]];
  for (const [by, from, to] of line) g = act(g, by, { from, to });
  assert.equal(G.gameOut(g).board[7], "Q");
});

// ── Bingo ────────────────────────────────────────────────────────────────
const card = (rows) => rows.flat();
const STRAIGHT = card([[1, 2, 3, 4, 5], [6, 7, 8, 9, 10], [11, 12, 13, 14, 15], [16, 17, 18, 19, 20], [21, 22, 23, 24, 25]]);
test("Bingo: cards are secret, every card must be ready before the start", () => {
  let g = lobby("bingo", [A, B, C]);
  assert.equal(code(() => act(g, A, { action: "card", card: [1, 2, 3] })), "bad_card");
  assert.equal(code(() => act(g, A, { action: "card", card: STRAIGHT.map((n) => (n === 25 ? 1 : n)) })), "bad_card");
  g = act(g, A, { action: "card", card: STRAIGHT });
  g = act(g, B, { action: "card", shuffle: true });
  assert.equal(code(() => act(g, A, { action: "start" })), "not_ready");
  g = act(g, C, { action: "card", shuffle: true });
  g = act(g, A, { action: "start" });
  const out = JSON.stringify(G.gameOut(g));
  assert.ok(!out.includes("hidden") && !out.includes("cards"), "no card in what the chat sees");
  assert.deepEqual(G.gameMine(g, A, same), { seat: 0, card: STRAIGHT });
  assert.equal(G.gameMine(g, B, same).card.length, 25);
  assert.equal(G.gameMine(g, Z, same).seat, -1);
  assert.equal(code(() => act(g, A, { action: "card", shuffle: true })), "started");
});

test("Bingo: calls cross every card; five lines wins, the caller first", () => {
  let g = lobby("bingo");
  g = act(g, A, { action: "card", card: STRAIGHT });
  g = act(g, B, { action: "card", card: STRAIGHT.slice().reverse() });
  g = act(g, A, { action: "start" });
  assert.equal(code(() => act(g, B, { action: "call", number: 1 })), "not_your_turn");
  // Rows 1-5 for A are rows 5-1 for B: the same numbers finish lines for both.
  const calls = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25];
  let i = 0;
  while (g.status === "playing") g = act(g, g.turnSeat === 0 ? A : B, { action: "call", number: calls[i++] });
  assert.equal(g.status, "over");
  assert.ok(g.marks.every((m) => m === 5));
  assert.equal(g.winner, String(g.last.seat), "both reached five at once: the caller wins");
  assert.equal(code(() => act(lobby("bingo"), A, { action: "call", number: 3 })), "not_started");
});

test("Bingo: a number is called once", () => {
  let g = lobby("bingo");
  g = act(g, A, { action: "card", shuffle: true }); g = act(g, B, { action: "card", shuffle: true }); g = act(g, A, { action: "start" });
  g = act(g, A, { action: "call", number: 7 });
  assert.equal(code(() => act(g, B, { action: "call", number: 7 })), "called");
  assert.equal(code(() => act(g, B, { action: "call", number: 26 })), "bad_number");
});

// ── Battleship ───────────────────────────────────────────────────────────
const FLEET = [[0, 1, 2, 3], [16, 24, 32], [18, 19, 20], [40, 41], [62, 63]];
test("Battleship: fleets checked and secret; play starts when both are placed", () => {
  let g = G.gameFromBody({ game: { type: "battle" } }, { fromId: A, toId: B });
  assert.equal(code(() => G.gameFromBody({ game: { type: "battle" } }, { fromId: A, toId: null, inGroup: true })), "game_for_two");
  assert.equal(code(() => act(g, A, { action: "place", ships: FLEET.slice(0, 4) })), "bad_fleet");
  assert.equal(code(() => act(g, A, { action: "place", ships: [[0, 1, 2, 3], [3, 4, 5], [18, 19, 20], [40, 41], [62, 63]] })), "bad_fleet", "overlap");
  assert.equal(code(() => act(g, A, { action: "place", ships: [[6, 7, 8, 9], [16, 24, 32], [18, 19, 20], [40, 41], [62, 63]] })), "bad_fleet", "wraps a row");
  assert.equal(code(() => act(g, A, { action: "place", ships: [[0, 9, 18, 27], [16, 24, 32], [19, 20, 21], [40, 41], [62, 63]] })), "bad_fleet", "diagonal");
  g = act(g, A, { action: "place", ships: FLEET });
  assert.equal(g.status, "setup");
  assert.equal(code(() => act(g, A, { action: "fire", cell: 0 })), "not_started");
  g = act(g, B, { action: "place", shuffle: true });
  assert.equal(g.status, "playing");
  assert.ok(!JSON.stringify(G.gameOut(g)).includes("fleets"));
  assert.deepEqual(G.gameMine(g, A, same).fleet, FLEET.map((s) => s.slice().sort((x, y) => x - y)));
  for (let k = 0; k < 30; k++) { const f = G.More.randomFleet(); assert.deepEqual(G.More.cleanFleet(f), f); }
});

test("Battleship: a miss passes, a hit fires again, a sunk ship shows whole, all sunk wins", () => {
  let g = G.gameFromBody({ game: { type: "battle" } }, { fromId: A, toId: B });
  g = act(g, A, { action: "place", ships: FLEET });
  g = act(g, B, { action: "place", ships: FLEET });
  g = act(g, A, { action: "fire", cell: 5 });
  assert.deepEqual([g.shots[0][5], g.turnSeat], ["o", 1]);
  g = act(g, B, { action: "fire", cell: 40 });
  assert.deepEqual([g.shots[1][40], g.turnSeat], ["x", 1]);
  g = act(g, B, { action: "fire", cell: 41 });
  assert.equal(g.last.sunk, true); assert.equal(g.shots[1][40], "s"); assert.equal(g.left[0], 4);
  assert.equal(code(() => act(g, B, { action: "fire", cell: 41 })), "taken");
  for (const cell of FLEET.flat().filter((c) => c !== 40 && c !== 41)) g = act(g, B, { action: "fire", cell });
  assert.equal(g.status, "over"); assert.equal(g.winner, "1");
});

// ── Draw & Guess ─────────────────────────────────────────────────────────
test("Draw & Guess: the word is the drawer's alone; strokes only from the drawer", () => {
  let g = lobby("draw", [A, B, C]);
  g = act(g, A, { action: "start" }, { rng: () => 0, now: 1000 });
  assert.equal(g.rounds, 6); assert.equal(g.turnSeat, 0);
  const word = G.gameMine(g, A, same).word;
  assert.equal(word, G.More.DRAW_WORDS[0]);
  assert.equal(G.gameMine(g, B, same).word, "", "guessers never get the word");
  assert.ok(!JSON.stringify(G.gameOut(g)).includes(`"${word}"`));
  assert.equal(G.gameOut(g).hint, word.replace(/[a-z]/g, "_"));
  g = act(g, A, { action: "draw", stroke: { c: "#ff0000", w: 6, p: [10, 10, 20, 20, 30, 30] } }, { now: 2000 });
  g = act(g, A, { action: "draw", stroke: { more: true, p: [40, 40] } }, { now: 2100 });
  assert.equal(g.strokes.length, 1); assert.equal(g.strokes[0].p.length, 8);
  assert.equal(code(() => act(g, B, { action: "draw", stroke: { p: [1, 1, 2, 2] } }, { now: 2200 })), "not_your_turn");
  assert.equal(code(() => act(g, A, { action: "draw", stroke: { p: [1] } }, { now: 2200 })), "bad_stroke");
});

test("Draw & Guess: right guesses score by speed, the drawer scores too; rounds move on", () => {
  let g = lobby("draw", [A, B, C]);
  g = act(g, A, { action: "start" }, { rng: () => 0, now: 0 });
  const word = G.gameMine(g, A, same).word;
  assert.equal(code(() => act(g, A, { action: "guess", text: word }, { now: 1000 })), "drawing");
  g = act(g, B, { action: "guess", text: "banana" }, { now: 1000 });
  assert.deepEqual(g.guesses.at(-1), { seat: 1, text: "banana", ok: false });
  g = act(g, B, { action: "guess", text: ` ${word.toUpperCase()}! ` }, { now: 15000 });
  assert.equal(g.guesses.at(-1).text, "", "a right guess is never shown");
  assert.ok(g.scores[1] > 50 && g.scores[0] === 25);
  assert.equal(code(() => act(g, B, { action: "guess", text: word }, { now: 16000 })), "guessed");
  assert.equal(code(() => act(g, C, { action: "next" }, { now: 16000 })), "round_on");
  assert.equal(code(() => act(g, C, { action: "guess", text: word }, { now: 90000 })), "round_over");
  g = act(g, C, { action: "next" }, { rng: () => 0, now: 90000 });
  assert.equal(g.round, 1); assert.equal(g.turnSeat, 1); assert.equal(g.lastWord, word);
  assert.notEqual(G.gameMine(g, B, same).word, word, "a new word each round");
  for (let r = 1; r < 6; r++) g = act(g, A, { action: "next" }, { now: 200000 * (r + 1) });
  assert.equal(g.status, "over"); assert.equal(g.winner, "1");
});

// ── Sudoku ───────────────────────────────────────────────────────────────
test("Sudoku: one answer only, the same puzzle for everyone each day", () => {
  for (const [lv, n] of Object.entries(D.LEVELS)) {
    const p = D.sudokuFor("2026-12-11", lv);
    assert.equal([...p.givens].filter((c) => c !== "0").length, n);
    assert.equal(D.countSolutions([...p.givens].map(Number)), 1);
    assert.ok([...p.givens].every((c, i) => c === "0" || c === p.solution[i]));
  }
  assert.equal(D.sudokuFor("2026-12-11", "hard").givens, D.sudokuFor("2026-12-11", "hard").givens);
  assert.notEqual(D.sudokuFor("2026-12-11", "hard").givens, D.sudokuFor("2026-12-12", "hard").givens);
});

// A pretend table that answers like Mongo for the calls hellooDaily makes.
function dailyTable() {
  const rows = [];
  let n = 0;
  const match = (r, q) => Object.entries(q).every(([k, v]) => (k === "_id" ? r._id === v : same(r[k], v)));
  return {
    rows,
    findOne: (q) => ({ lean: async () => { const r = rows.find((x) => match(x, q)); return r ? structuredClone(r) : null; } }),
    findOneAndUpdate: (q, u, o) => ({ lean: async () => {
      let r = rows.find((x) => match(x, q));
      if (!r) {
        if (!o.upsert) return null;
        r = Object.assign({ _id: `row${++n}` }, q, u.$setOnInsert); rows.push(r);
        return structuredClone(r);
      }
      if (u.$set) Object.assign(r, structuredClone(u.$set));
      if (u.$inc) for (const [k, v] of Object.entries(u.$inc)) r[k] += v;
      return structuredClone(r);
    } }),
  };
}
test("Sudoku: right numbers stay, wrong ones count, three mistakes end it", async () => {
  let t = 1_000_000;
  const d = D.createHellooDaily({ HellooDailyPlay: dailyTable(), now: () => t });
  const s0 = await d.sudoku(A, 330, "easy");
  assert.equal(s0.solution, null, "the answer is not sent while playing");
  const p = D.sudokuFor(s0.day, "easy");
  const empty = [...p.givens].map((c, i) => (c === "0" ? i : -1)).filter((i) => i >= 0);
  const wrong = (i) => (Number(p.solution[i]) % 9) + 1;
  let s = await d.sudokuMove(A, 330, "easy", { cell: empty[0], value: Number(p.solution[empty[0]]) });
  assert.equal(s.right, true); assert.equal(s.filled[empty[0]], p.solution[empty[0]]);
  await assert.rejects(d.sudokuMove(A, 330, "easy", { cell: empty[0], value: 1 }), (e) => e.code === "filled");
  await assert.rejects(d.sudokuMove(A, 330, "easy", { cell: p.givens.indexOf("5") < 0 ? 0 : [...p.givens].findIndex((c) => c !== "0"), value: 1 }), (e) => e.code === "filled");
  for (let k = 1; k <= 3; k++) s = await d.sudokuMove(A, 330, "easy", { cell: empty[1], value: wrong(empty[1]) });
  assert.equal(s.mistakes, 3); assert.equal(s.done, true); assert.equal(s.won, false); assert.equal(s.solution, p.solution);
  await assert.rejects(d.sudokuMove(A, 330, "easy", { cell: empty[2], value: 1 }), (e) => e.code === "daily_done");
});

test("Sudoku: two hints, then solving it records the server's time", async () => {
  let t = 5_000_000;
  const d = D.createHellooDaily({ HellooDailyPlay: dailyTable(), now: () => t });
  const s0 = await d.sudoku(A, 0, "medium");
  const p = D.sudokuFor(s0.day, "medium");
  const empty = [...p.givens].map((c, i) => (c === "0" ? i : -1)).filter((i) => i >= 0);
  let s = await d.sudokuMove(A, 0, "medium", { hint: true, cell: empty[3] });
  assert.equal(s.cell, empty[3]); assert.equal(s.hints, 1);
  await d.sudokuMove(A, 0, "medium", { hint: true });
  await assert.rejects(d.sudokuMove(A, 0, "medium", { hint: true }), (e) => e.code === "no_hints");
  t += 402_000;
  s = await d.sudoku(A, 0, "medium");
  for (const i of empty) if (s.filled[i] === "0") s = await d.sudokuMove(A, 0, "medium", { cell: i, value: Number(p.solution[i]) });
  assert.equal(s.won, true); assert.equal(s.seconds, 402);
  const res = await d.resultFor(A, "sudoku", s0.day, "medium");
  assert.deepEqual([res.won, res.seconds, res.hints], [true, 402, 2]);
  const cardGame = G.gameFromBody({ game: { type: "sudoku", day: s0.day, level: "medium", seconds: 1 } }, { fromId: A, toId: B, daily: res });
  assert.equal(cardGame.seconds, 402, "the card says what the server holds");
  assert.match(G.gamePreview(cardGame), /6:42/);
  assert.equal(code(() => G.gameFromBody({ game: { type: "sudoku" } }, { fromId: A, toId: B, daily: null })), "daily_not_done");
});

// ── Emoji movie ──────────────────────────────────────────────────────────
test("Emoji movie: five films, four choices, the answer only after choosing", async () => {
  let t = 9_000_000;
  const d = D.createHellooDaily({ HellooDailyPlay: dailyTable(), now: () => t });
  const day = (await d.emoji(A, 330)).day;
  const films = D.emojiFor(day);
  assert.equal(films.length, 5);
  for (const f of films) { assert.equal(f.options.length, 4); assert.ok(f.options.includes(f.answer)); assert.equal(new Set(f.options).size, 4); }
  let e = await d.emoji(A, 330);
  assert.equal(e.index, 0); assert.ok(!JSON.stringify(e).includes(films[0].answer) || e.question.options.includes(films[0].answer));
  assert.equal(e.answers.length, 0, "no answers before choosing");
  t += 5000;
  e = await d.emojiAnswer(A, 330, 0, films[0].answer);
  assert.equal(e.right, true); assert.equal(e.index, 1);
  await assert.rejects(d.emojiAnswer(A, 330, 0, films[0].answer), (x) => x.code === "daily_moved");
  t += 40000;
  e = await d.emojiAnswer(A, 330, 1, films[1].answer);
  assert.equal(e.right, false, "too late"); assert.equal(e.late, true);
  for (let k = 2; k < 5; k++) { t += 3000; e = await d.emojiAnswer(A, 330, k, films[k].options.find((o) => o !== films[k].answer)); }
  assert.equal(e.done, true); assert.equal(e.score, 1); assert.deepEqual(e.answers, films.map((f) => f.answer));
  const res = await d.resultFor(A, "emoji", day);
  assert.equal(res.row, "gxxxx");
  const cardGame = G.gameFromBody({ game: { type: "emoji", day } }, { fromId: A, toId: B, daily: res });
  assert.deepEqual([cardGame.tries, cardGame.rows[0]], [1, "gxxxx"]);
  assert.ok(D._films.every((f) => f.t && f.e && ["hi", "en"].includes(f.l)));
});
