// lib/hellooCompete.js — chess ratings and Swiss cups: the rules only, no
// database.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const C = require("../lib/hellooCompete");
const G = require("../lib/hellooGames");
const same = (a, b) => String(a) === String(b);
const code = (fn) => { try { fn(); return null; } catch (e) { return e.code; } };
let n = 0;
const newId = () => `m${++n}`;
const act = (g, by, body, ctx = {}) => C.cupAct(g, by, Object.assign({ version: g.version }, body), same, Object.assign({ newId }, ctx));
const players = (k) => Array.from({ length: k }, (_, i) => `p${i + 1}`);
// A cup with these players, started, seeds falling p1 > p2 > ...
function started(ids, rounds = 5) {
  let g = C.newCup(ids[0], { name: "Sunday cup", rounds });
  for (const p of ids.slice(1)) g = act(g, p, { action: "join" }).game;
  const seeds = Object.fromEntries(ids.map((p, i) => [p, 2000 - i * 50]));
  return act(g, ids[0], { action: "start" }, { seeds });
}
// Finish every game of the round: the higher seed wins unless told.
function playRound(g, pick = null) {
  const round = g.pairs[g.round - 1];
  let res = { game: g, create: [] };
  for (const p of round.filter((x) => !x.r)) {
    const seedW = g.table.find((t) => t.id === p.w).seed, seedB = g.table.find((t) => t.id === p.b).seed;
    const r = pick ? pick(p) : seedW >= seedB ? "1-0" : "0-1";
    res = C.cupResult(res.game, p.m, r, newId);
  }
  return res;
}

test("Ratings: an even game moves 20 points for new players, a big upset more", () => {
  const even = C.eloDeltas({ rating: 1200, games: 0 }, { rating: 1200, games: 0 }, 1);
  assert.deepEqual(even, { x: 20, o: -20 });
  const settled = C.eloDeltas({ rating: 1200, games: 30 }, { rating: 1200, games: 30 }, 0.5);
  assert.deepEqual(settled, { x: 0, o: 0 });
  const upset = C.eloDeltas({ rating: 1000, games: 30 }, { rating: 1400, games: 30 }, 1);
  assert.ok(upset.x >= 18 && upset.o <= -18, "beating someone 400 points higher is worth nearly all of K");
  const after = C.ratingAfter({ rating: 1200, games: 0, peak: 1200 }, 20, "win");
  assert.deepEqual([after.rating, after.games, after.wins, after.peak, after.recent], [1220, 1, 1, 1220, [1220]]);
});

test("Cup: a group game only; join, leave, the host starts with 3 or more", () => {
  assert.equal(code(() => G.gameFromBody({ game: { type: "cup" } }, { fromId: "p1", toId: "p2", inGroup: false })), "cup_in_group");
  let g = G.gameFromBody({ game: { type: "cup", name: "  Diwali   cup  ", rounds: 4 } }, { fromId: "p1", toId: null, inGroup: true });
  assert.deepEqual([g.name, g.rounds, g.table.length, g.status], ["Diwali cup", 4, 1, "waiting"]);
  g = act(g, "p2", { action: "join" }).game;
  assert.equal(code(() => act(g, "p2", { action: "join" })), "cup_joined");
  assert.equal(code(() => act(g, "p1", { action: "start" })), "cup_small");
  assert.equal(code(() => act(g, "p2", { action: "start" })), "not_host");
  g = act(g, "p3", { action: "join" }).game;
  g = act(g, "p3", { action: "leave" }).game;
  assert.equal(g.table.length, 2);
  assert.equal(code(() => act(Object.assign({}, g, { version: 99 }), "p3", { action: "join", version: 1 })), "game_moved");
  assert.equal(G.gameOut(g).type, "cup");
  assert.match(G.gamePreview(g), /Diwali cup · join in/);
});

test("Round 1: top half meets bottom half, alternating colours", () => {
  const { game: g, create } = started(players(8));
  assert.equal(g.status, "playing");
  assert.equal(g.round, 1);
  assert.equal(g.rounds, 5);
  const r1 = g.pairs[0].map((p) => [p.w, p.b]);
  assert.deepEqual(r1, [["p1", "p5"], ["p6", "p2"], ["p3", "p7"], ["p8", "p4"]]);
  assert.equal(create.length, 4);
  assert.deepEqual(create.map((c) => [c.round, c.board]), [[1, 1], [1, 2], [1, 3], [1, 4]]);
});

test("Swiss: no rematches, winners meet winners, colours even out", () => {
  let { game: g } = started(players(8), 5);
  const met = new Set();
  const key = (a, b) => [a, b].sort().join("|");
  for (let r = 1; r <= 5; r++) {
    for (const p of g.pairs[r - 1]) {
      if (!p.b) continue;
      assert.ok(!met.has(key(p.w, p.b)), `round ${r}: ${p.w} and ${p.b} have met`);
      met.add(key(p.w, p.b));
    }
    if (r === 2) {
      // After round 1 the four winners are on 1 point and play each other.
      const st = C.standings(g);
      const winners = st.filter((s) => s.points === 1).map((s) => s.id);
      for (const p of g.pairs[1].slice(0, 2)) assert.ok(winners.includes(p.w) && winners.includes(p.b));
    }
    g = playRound(g).game;
  }
  assert.equal(g.status, "over");
  assert.equal(g.winner, "p1", "the top seed won every game");
  const t = C.tally(g);
  for (const p of Object.values(t)) assert.ok(Math.abs(p.whites - p.blacks) <= 1, `${p.id} colours ${p.whites}/${p.blacks}`);
  const st = C.standings(g);
  assert.deepEqual([st[0].points, st[0].played], [5, 5]);
});

test("Odd numbers: one bye a round, never twice to the same player", () => {
  let { game: g } = started(players(5), 5);
  assert.equal(g.rounds, 5);
  const byes = [];
  for (let r = 1; r <= 5; r++) {
    const bye = g.pairs[r - 1].filter((p) => p.r === "bye");
    assert.equal(bye.length, 1);
    byes.push(bye[0].w);
    g = playRound(g).game;
  }
  assert.equal(new Set(byes).size, 5, "everyone sat out once");
  assert.equal(g.status, "over");
  const total = C.standings(g).reduce((s, p) => s + p.points, 0);
  assert.equal(total, 10 + 5, "ten games and five byes");
});

test("Few players: rounds are cut so nobody meets anyone twice", () => {
  const { game: g } = started(players(4), 7);
  assert.equal(g.rounds, 3);
});

test("Draws, results only once, and the host closes a slow round", () => {
  let { game: g } = started(players(4), 3);
  const [b1, b2] = g.pairs[0];
  let r = C.cupResult(g, b1.m, "d", newId);
  g = r.game;
  assert.equal(r.create.length, 0, "round 1 is not finished");
  assert.equal(C.cupResult(g, b1.m, "1-0", newId), null, "a result counts once");
  assert.equal(C.cupResult(g, "nope", "1-0", newId), null);
  assert.equal(code(() => act(g, "p2", { action: "close" })), "not_host");
  const c = act(g, "p1", { action: "close" });
  assert.deepEqual(c.closed, [b2.m]);
  g = c.game;
  assert.equal(g.round, 2);
  assert.equal(c.create.length, 2);
  const st = C.standings(g);
  assert.ok(st.every((s) => s.points === 0.5), "a draw and a closed game: half each");
  assert.equal(code(() => act(g, "p1", { action: "join" })), "cup_started");
});

test("Called off before it starts; the result of a chess card", () => {
  let g = C.newCup("p1", { name: "x" });
  g = act(g, "p1", { action: "end" }).game;
  assert.deepEqual([g.status, g.winner], ["over", ""]);
  assert.equal(code(() => act(g, "p1", { action: "join" })), "game_over");
  assert.equal(C.chessResult({ status: "over", winner: "x" }), "1-0");
  assert.equal(C.chessResult({ status: "over", winner: "o" }), "0-1");
  assert.equal(C.chessResult({ status: "over", winner: "draw" }), "d");
  assert.equal(C.chessResult({ status: "playing" }), "");
});

test("A rated one-to-one chess game says so on its card", () => {
  const g = G.gameFromBody({ game: { type: "chess", rated: true } }, { fromId: "a", toId: "b", inGroup: false });
  assert.equal(G.gameOut(g).rated, true);
  const f = G.gameFromBody({ game: { type: "chess" } }, { fromId: "a", toId: "b", inGroup: false });
  assert.equal(G.gameOut(f).rated, false);
  const cupGame = Object.assign({}, g, { cup: "c1", cupRound: 2, cupBoard: 3, delta: { x: 12, o: -12 } });
  const out = G.gameOut(cupGame);
  assert.deepEqual([out.cup, out.cupRound, out.cupBoard, out.delta.x], ["c1", 2, 3, 12]);
});

test("Big cup: 64 players, 7 rounds, still no rematches", () => {
  let { game: g } = started(players(64), 7);
  const seen = new Set();
  let i = 0;
  for (let r = 1; r <= 7; r++) {
    for (const p of g.pairs[r - 1]) { const k = [p.w, p.b].sort().join("|"); assert.ok(!seen.has(k)); seen.add(k); }
    g = playRound(g, () => (++i % 3 === 0 ? "d" : i % 3 === 1 ? "1-0" : "0-1")).game;
  }
  assert.equal(g.status, "over");
  assert.equal(C.standings(g).length, 64);
});
