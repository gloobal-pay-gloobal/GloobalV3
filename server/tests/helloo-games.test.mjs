// lib/hellooGames.js — tic-tac-toe rules and Phal Kaat scores, no database.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const G = require("../lib/hellooGames");
const same = (a, b) => String(a) === String(b);
const X = "x-account", O = "o-account", Z = "someone-else";

const play = (cells) => {
  let g = G.newTtt(X, O);
  cells.forEach((c, i) => { g = G.tttMove(g, i % 2 === 0 ? X : O, c, g.version, same); });
  return g;
};
const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };

test("a new game: the inviter is X and goes first", () => {
  const g = G.gameFromBody({ game: { type: "ttt" } }, { fromId: X, toId: O, inGroup: false });
  assert.equal(g.board, ".........");
  assert.equal(g.x, X); assert.equal(g.o, O); assert.equal(g.turn, "x"); assert.equal(g.status, "playing");
});

test("tic-tac-toe is for two: not in a group", () => {
  assert.equal(code(() => G.gameFromBody({ game: { type: "ttt" } }, { fromId: X, toId: null, inGroup: true })), "game_for_two");
});

test("unknown games and bad scores are refused", () => {
  assert.equal(code(() => G.gameFromBody({ game: { type: "poker" } }, { fromId: X, toId: O })), "bad_game");
  for (const s of [-1, 1.5, "abc", G.FRUIT_MAX + 1, null]) assert.equal(code(() => G.gameFromBody({ game: { type: "fruit", score: s } }, { fromId: X, toId: O })), "bad_score", String(s));
  assert.deepEqual(G.gameFromBody({ game: { type: "fruit", score: 128 } }, { fromId: X, toId: O }), { type: "fruit", score: 128 });
});

test("turns alternate, and only the two players may move", () => {
  let g = G.newTtt(X, O);
  assert.equal(code(() => G.tttMove(g, O, 0, 0, same)), "not_your_turn");
  assert.equal(code(() => G.tttMove(g, Z, 0, 0, same)), "not_playing");
  g = G.tttMove(g, X, 4, 0, same);
  assert.equal(g.board, "....x....");
  assert.equal(g.turn, "o");
  assert.equal(code(() => G.tttMove(g, X, 0, g.version, same)), "not_your_turn");
});

test("a taken square, a bad square, and a stale board are refused", () => {
  let g = G.tttMove(G.newTtt(X, O), X, 4, 0, same);
  assert.equal(code(() => G.tttMove(g, O, 4, g.version, same)), "taken");
  for (const c of [-1, 9, 1.5, "a"]) assert.equal(code(() => G.tttMove(g, O, c, g.version, same)), "bad_cell", String(c));
  // Two taps that both saw version 0: the second is refused, not applied twice.
  assert.equal(code(() => G.tttMove(g, O, 0, 0, same)), "game_moved");
});

test("every winning line wins, and the game stops", () => {
  // X takes each line; O plays elsewhere.
  for (const line of [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]) {
    const others = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((c) => !line.includes(c));
    // O has only two marks when X completes the line, so O cannot win first.
    const os = others.slice(0, 3);
    const g = play([line[0], os[0], line[1], os[1], line[2]]);
    assert.equal(g.status, "over", String(line));
    assert.equal(g.winner, "x");
    assert.deepEqual(g.line, line);
    assert.equal(g.turn, "");
    assert.equal(code(() => G.tttMove(g, O, os[2] ?? others[3], g.version, same)), "game_over");
  }
});

test("a full board with no line is a draw", () => {
  // x o x / x o o / o x x
  const g = play([0, 1, 2, 4, 3, 5, 7, 6, 8]);
  assert.equal(g.status, "over");
  assert.equal(g.winner, "draw");
  assert.equal(G.gamePreview(g), "Tic-tac-toe · a draw");
});

test("what the phones get", () => {
  const g = play([4]);
  assert.deepEqual(G.gameOut(g), { type: "ttt", board: "....x....", x: X, o: O, turn: "o", status: "playing", winner: "", line: [], moves: 1, version: 1 });
  assert.deepEqual(G.gameOut({ type: "fruit", score: 77 }), { type: "fruit", score: 77 });
  assert.equal(G.gamePreview({ type: "fruit", score: 77 }), "Phal Kaat · 77 points");
});

test("a move never changes the game it was given", () => {
  const g = G.newTtt(X, O);
  G.tttMove(g, X, 0, 0, same);
  assert.equal(g.board, ".........");
  assert.equal(g.version, 0);
});
