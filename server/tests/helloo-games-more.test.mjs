// lib/hellooGames.js (Connect Four, Ludo) and lib/hellooWord.js (Word of the
// day) — the rules only, no database.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const G = require("../lib/hellooGames");
const W = require("../lib/hellooWord");
const same = (a, b) => String(a) === String(b);
const A = "a-account", B = "b-account", C = "c-account", D = "d-account", E = "e-account";
const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };

// ── Connect Four ─────────────────────────────────────────────────────────
const c4 = (cols) => {
  let g = G.newC4(A, B);
  cols.forEach((c, i) => { g = G.c4Move(g, i % 2 === 0 ? A : B, c, g.version, same); });
  return g;
};

test("Connect Four: a disc drops to the lowest empty square", () => {
  const g = c4([3, 3]);
  assert.equal(g.board[5 * 7 + 3], "x");
  assert.equal(g.board[4 * 7 + 3], "o");
  assert.equal(g.last, 4 * 7 + 3);
  assert.equal(g.turn, "x");
});

test("Connect Four: four in a row wins, every direction", () => {
  const across = c4([0, 0, 1, 1, 2, 2, 3]);
  assert.equal(across.status, "over"); assert.equal(across.winner, "x"); assert.equal(across.line.length, 4);
  const down = c4([0, 1, 0, 1, 0, 1, 0]);
  assert.equal(down.winner, "x");
  // Rising to the right: x at (5,0) (4,1) (3,2) (2,3).
  const rise = c4([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]);
  assert.equal(rise.winner, "x");
  // Falling to the right: x at (2,0) (3,1) (4,2) (5,3).
  const fall = c4([3, 2, 2, 1, 1, 0, 1, 0, 0, 6, 0]);
  assert.equal(fall.winner, "x");
  assert.equal(code(() => G.c4Move(across, B, 5, across.version, same)), "game_over");
});

test("Connect Four: a full column is refused, turns and versions hold", () => {
  let g = c4([0, 0, 0, 0, 0, 0]);
  assert.equal(code(() => G.c4Move(g, A, 0, g.version, same)), "column_full");
  assert.equal(code(() => G.c4Move(g, B, 1, g.version, same)), "not_your_turn");
  assert.equal(code(() => G.c4Move(g, C, 1, g.version, same)), "not_playing");
  assert.equal(code(() => G.c4Move(g, A, 1, g.version - 1, same)), "game_moved");
  for (const bad of [-1, 7, 1.5, "x"]) assert.equal(code(() => G.c4Move(g, A, bad, g.version, same)), "bad_column", String(bad));
});

test("Connect Four: a full board with no four is a draw", () => {
  // A real game that filled the board with nobody getting four.
  const order = [2,3,1,2,2,0,4,0,0,0,6,0,3,1,6,3,6,6,5,0,2,6,1,2,3,3,2,5,5,4,6,4,4,5,4,1,4,5,1,5,1,3];
  let g = G.newC4(A, B);
  for (let i = 0; i < order.length && g.status === "playing"; i++) g = G.c4Move(g, g.turn === "x" ? A : B, order[i], g.version, same);
  assert.equal(g.status, "over");
  assert.equal(g.winner, "draw");
  assert.ok(!g.board.includes("."));
});

test("Connect Four is for two, and games for the chat get the right start", () => {
  assert.equal(code(() => G.gameFromBody({ game: { type: "c4" } }, { fromId: A, toId: null, inGroup: true })), "game_for_two");
  const g = G.gameFromBody({ game: { type: "c4" } }, { fromId: A, toId: B });
  assert.equal(g.board, G.C4_EMPTY); assert.equal(g.turn, "x");
  assert.equal(G.gameOut(g).last, -1);
  assert.equal(G.gamePreview(g).includes("Connect Four"), true);
});

// ── Ludo ─────────────────────────────────────────────────────────────────
const dice = (...rolls) => () => { if (!rolls.length) throw new Error("ran out of dice"); return rolls.shift(); };
const act = (g, by, body, rng) => G.ludoAct(g, by, body, g.version, same, { members: [A, B, C, D, E], rng });
const started = (n = 2) => {
  let g = G.newLudo(A);
  for (const p of [B, C, D].slice(0, n - 1)) g = act(g, p, { action: "join" });
  return act(g, A, { action: "start" });
};

test("Ludo: join, up to four, and only the one who began it starts it", () => {
  let g = G.gameFromBody({ game: { type: "ludo" } }, { fromId: A, toId: null, inGroup: true });
  assert.equal(g.status, "waiting");
  assert.equal(code(() => act(g, A, { action: "start" })), "need_players");
  assert.equal(code(() => act(g, A, { action: "join" })), "seated");
  assert.equal(code(() => G.ludoAct(g, "stranger", { action: "join" }, g.version, same, { members: [A, B] })), "not_playing");
  g = act(g, B, { action: "join" });
  assert.equal(code(() => act(g, B, { action: "start" })), "not_starter");
  assert.equal(code(() => act(g, B, { action: "roll" })), "not_started");
  g = act(g, C, { action: "join" }); g = act(g, D, { action: "join" });
  assert.equal(code(() => act(g, E, { action: "join" })), "full");
  assert.equal(g.tokens.length, 16);
  g = act(g, A, { action: "start" });
  assert.equal(g.status, "playing");
  assert.equal(code(() => act(g, E, { action: "join" })), "started");
  assert.deepEqual(G.gameOut(g).colors, ["red", "green", "yellow", "blue"]);
});

test("Ludo: no six with everyone in the yard passes the turn", () => {
  let g = started();
  g = act(g, A, { action: "roll" }, dice(4));
  assert.equal(g.turnSeat, 1); assert.equal(g.dice, 0); assert.equal(g.last.kind, "skip");
  assert.equal(code(() => act(g, A, { action: "roll" }, dice(6))), "not_your_turn");
});

test("Ludo: a six brings a token out and rolls again; one roll then one move", () => {
  let g = started();
  g = act(g, A, { action: "roll" }, dice(6));
  assert.equal(g.dice, 6);
  assert.equal(code(() => act(g, A, { action: "roll" }, dice(6))), "rolled");
  assert.equal(code(() => act(g, A, { action: "move", token: 9 })), "bad_token");
  g = act(g, A, { action: "move", token: 0 });
  assert.equal(g.tokens[0], 0); assert.equal(g.turnSeat, 0, "six: same player again");
  assert.equal(code(() => act(g, A, { action: "move", token: 0 })), "roll_first");
  g = act(g, A, { action: "roll" }, dice(3));
  assert.equal(code(() => act(g, A, { action: "move", token: 1 })), "cannot_move", "a token in the yard needs a six");
  g = act(g, A, { action: "move", token: 0 });
  assert.equal(g.tokens[0], 3); assert.equal(g.turnSeat, 1);
});

test("Ludo: landing on someone sends them home, except on a safe square", () => {
  // Green (seat 1) starts at 13. Red's place 14 is the same square as green's 1.
  let g = started();
  g = Object.assign({}, g, { tokens: [10, -1, -1, -1, 1, -1, -1, -1] });
  g = act(g, A, { action: "roll" }, dice(4));
  g = act(g, A, { action: "move", token: 0 });
  assert.equal(g.tokens[4], -1, "green's token went back");
  assert.equal(g.last.captured, 1);
  assert.equal(g.turnSeat, 0, "a capture rolls again");
  // Green's own start (13) is safe: red landing there takes nothing.
  g = Object.assign({}, g, { tokens: [9, -1, -1, -1, 0, -1, -1, -1], dice: 0, turnSeat: 0 });
  g = act(g, A, { action: "roll" }, dice(4));
  g = act(g, A, { action: "move", token: 0 });
  assert.equal(g.tokens[0], 13); assert.equal(g.tokens[4], 0);
  assert.equal(g.turnSeat, 1);
});

test("Ludo: home needs the exact count, and four home wins", () => {
  let g = started();
  g = Object.assign({}, g, { tokens: [56, 56, 56, 53, -1, -1, -1, -1] });
  g = act(g, A, { action: "roll" }, dice(5));
  assert.equal(g.last.kind, "skip", "53 + 5 overshoots home: nothing can move");
  g = Object.assign({}, g, { turnSeat: 0, dice: 0 });
  g = act(g, A, { action: "roll" }, dice(3));
  g = act(g, A, { action: "move", token: 3 });
  assert.equal(g.status, "over"); assert.equal(g.winner, "0");
  assert.equal(code(() => act(g, B, { action: "roll" }, dice(6))), "game_over");
});

test("Ludo: the dice must come from the server's roll, not the phone", () => {
  let g = started();
  g = act(g, A, { action: "roll", dice: 6 }, dice(2));
  assert.equal(g.last.kind, "skip");
});

test("gameAct sends each game to its own rules; score cards take no moves", () => {
  let g = G.newC4(A, B);
  g = G.gameAct(g, A, { col: 2, version: 0 }, same);
  assert.equal(g.moves, 1);
  assert.equal(code(() => G.gameAct({ type: "fruit", score: 5 }, A, {}, same)), "not_ttt");
  assert.equal(code(() => G.gameAct({ type: "word", day: "2026-12-11" }, A, {}, same)), "not_ttt");
});

// ── Word of the day ──────────────────────────────────────────────────────
test("Word: colours handle repeated letters", () => {
  assert.equal(W.scoreGuess("lassi", "lassi"), "ggggg");
  assert.equal(W.scoreGuess("sassy", "lassi"), "xgggx", "three s in the guess, two in the answer: the first is grey");
  assert.equal(W.scoreGuess("salsa", "lassi"), "ygygx", "one a in the answer, already green");
  assert.equal(W.scoreGuess("speed", "abide"), "xxyxy");
  assert.equal(W.scoreGuess("eerie", "abide"), "xxxyg");
});

test("Word: only real five-letter words", () => {
  assert.equal(code(() => W.cleanGuess("abc")), "bad_guess");
  assert.equal(code(() => W.cleanGuess("ab1de")), "bad_guess");
  assert.equal(code(() => W.cleanGuess("qzxvj")), "not_a_word");
  assert.equal(W.cleanGuess(" Lassi "), "lassi");
});

test("Word: one answer a day for everyone, by the phone's own date", () => {
  assert.equal(W.answerFor("2026-12-11"), W.answerFor("2026-12-11"));
  assert.notEqual(W.answerFor("2026-12-11"), W.answerFor("2026-12-12"));
  const at = new Date("2026-12-11T20:00:00Z");
  assert.equal(W.dayFor(0, at), "2026-12-11");
  assert.equal(W.dayFor(330, at), "2026-12-12", "India is past midnight");
  assert.equal(W.dayFor(-300, at), "2026-12-11");
  for (let d = 1; d <= 40; d++) assert.ok(W._answers.includes(W.answerFor(`2027-01-${String(Math.min(d, 28)).padStart(2, "0")}`)));
});

test("Word: the answer stays hidden until the game is over", () => {
  const open = W.wordOut({ guesses: ["crane"], rows: ["xxxxx"], done: false, won: false }, "2026-12-11");
  assert.equal(open.answer, null);
  const over = W.wordOut({ guesses: ["crane"], rows: ["xxxxx"], done: true, won: false }, "2026-12-11");
  assert.equal(over.answer, W.answerFor("2026-12-11"));
});

test("Word card: only a finished game, and it carries colours, never letters", () => {
  assert.equal(code(() => G.gameFromBody({ game: { type: "word", day: "2026-12-11" } }, { fromId: A, toId: B, word: null })), "word_not_done");
  const g = G.gameFromBody({ game: { type: "word", day: "2026-12-11" } }, { fromId: A, toId: B, word: { day: "2026-12-11", done: true, won: true, guesses: ["crane", "lassi"], rows: ["xxxxx", "ggggg"] } });
  assert.equal(g.tries, 2);
  assert.deepEqual(g.rows, ["xxxxx", "ggggg"]);
  assert.ok(!JSON.stringify(G.gameOut(g)).includes("lassi"));
  assert.match(G.gamePreview(g), /got it in 2/);
});

// The store, with a pretend table that behaves like Mongo's for these calls.
const fakeTable = () => {
  const rows = [];
  const match = (r, q) => same(r.userId, q.userId) && r.day === q.day
    && (q.done === undefined || r.done !== true)
    && (q.guesses === undefined || r.guesses.length === q.guesses.$size);
  return {
    rows,
    findOne: (q) => ({ lean: async () => rows.find((r) => match(r, q)) || null }),
    findOneAndUpdate: (q, u, o) => ({ lean: () => {
      let r = rows.find((x) => match(x, q));
      if (!r) {
        if (!o.upsert) return Promise.resolve(null);
        if (rows.some((x) => same(x.userId, q.userId) && x.day === q.day)) return Promise.reject(Object.assign(new Error("dup"), { code: 11000 }));
        r = { userId: q.userId, day: q.day, guesses: [], rows: [] }; rows.push(r);
      }
      r.guesses.push(u.$push.guesses); r.rows.push(u.$push.rows); Object.assign(r, u.$set);
      return Promise.resolve({ ...r, guesses: r.guesses.slice(), rows: r.rows.slice() });
    } }),
  };
};

test("Word store: guesses build up, a win ends it, and a played day says so", async () => {
  const table = fakeTable();
  const w = W.createHellooWord({ HellooWordDay: table });
  const day = W.dayFor(330);
  const answer = W.answerFor(day);
  const wrong = W._answers.find((x) => x !== answer);
  let s = await w.guess(A, 330, wrong);
  assert.equal(s.guesses.length, 1); assert.equal(s.done, false); assert.equal(s.answer, null);
  s = await w.guess(A, 330, answer);
  assert.equal(s.won, true); assert.equal(s.done, true); assert.equal(s.answer, answer);
  await assert.rejects(w.guess(A, 330, wrong), (e) => e.code === "word_done");
  const res = await w.resultFor(A, day);
  assert.equal(res.won, true); assert.equal(res.rows.length, 2);
  assert.equal(await w.resultFor(B, day), null);
  assert.equal((await w.today(B, 330)).guesses.length, 0);
});

test("Word store: six misses end it and show the answer", async () => {
  const w = W.createHellooWord({ HellooWordDay: fakeTable() });
  const answer = W.answerFor(W.dayFor(0));
  const wrong = W._answers.filter((x) => x !== answer).slice(0, 6);
  let s;
  for (const g of wrong) s = await w.guess(A, 0, g);
  assert.equal(s.done, true); assert.equal(s.won, false); assert.equal(s.answer, answer);
});

test("Word store: two taps at once count once", async () => {
  const w = W.createHellooWord({ HellooWordDay: fakeTable() });
  const answer = W.answerFor(W.dayFor(0));
  const [g1, g2] = W._answers.filter((x) => x !== answer).slice(0, 2);
  const out = await Promise.allSettled([w.guess(A, 0, g1), w.guess(A, 0, g2)]);
  assert.equal(out.filter((o) => o.status === "fulfilled").length, 1);
  assert.equal(out.find((o) => o.status === "rejected").reason.code, "word_moved");
});
