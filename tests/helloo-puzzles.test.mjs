// tests/helloo-puzzles.test.mjs — Helloo's four daily puzzles (17 Dec 2026).
//
//   node --test tests/helloo-puzzles.test.mjs
//
// Each day's Taara, Din Raat, Dhaaga and Sudoku 6 has exactly one answer, the
// same for everyone on that date; the phone never gets the answer; only the
// right grid counts, and the time is the server's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const P = require("../server/lib/hellooPuzzles.js");

const days = Array.from({ length: 30 }, (_, d) => new Date(Date.UTC(2027, 0, 1) + d * 864e5).toISOString().slice(0, 10));

test("every kind, every day for a month: one answer, and it follows the rules", () => {
  for (const day of days) {
    const t = P.puzzleFor("taara", day);
    const n = t.puzzle.size, reg = t.puzzle.regions, cols = [...t.solution].map(Number);
    assert.equal(P.taaraCount(n, [...reg].map((ch) => ch.charCodeAt(0) - 97), 3), 1, `taara ${day}`);
    assert.equal(new Set(cols).size, n);
    assert.equal(new Set(cols.map((c, r) => reg[r * n + c])).size, n, "one star a region");
    cols.forEach((c, r) => { if (r) assert.ok(Math.abs(cols[r - 1] - c) > 1, "stars never touch"); });

    const d = P.puzzleFor("dinraat", day);
    const g = [...d.puzzle.givens].map(Number);
    assert.equal(P.drFill(g, 6, d.puzzle.marks, 3).count, 1, `dinraat ${day}`);
    const sol = [...d.solution].map(Number);
    for (let k = 0; k < 6; k++) {
      assert.equal(sol.slice(k * 6, k * 6 + 6).filter((v) => v === 1).length, 3);
      assert.equal([0, 1, 2, 3, 4, 5].map((r) => sol[r * 6 + k]).filter((v) => v === 1).length, 3);
    }

    const h = P.puzzleFor("dhaaga", day);
    const path = h.solution.split(",").map(Number);
    assert.equal(new Set(path).size, 36, "the thread passes every square once");
    const r = P.dhSolve(6, h.puzzle.numbers, h.puzzle.walls, 3);
    assert.equal(r.over, false);
    assert.equal(r.found.length, 1, `dhaaga ${day}`);
    assert.equal(r.found[0].join(","), h.solution);

    const s = P.puzzleFor("sudoku6", day);
    assert.equal(P.s6Count([...s.puzzle.givens].map(Number), 3), 1, `sudoku6 ${day}`);
  }
});

test("the same day gives everyone the same puzzle; the next day a new one", () => {
  for (const kind of P.KINDS) {
    assert.deepEqual(P.puzzleFor(kind, "2027-02-01").puzzle, P.puzzleFor(kind, "2027-02-01").puzzle);
    assert.notDeepEqual(P.puzzleFor(kind, "2027-02-01").puzzle, P.puzzleFor(kind, "2027-02-02").puzzle);
  }
});

// A small in-memory stand-in for the HellooDailyPlay model.
function fakeModel() {
  const rows = [];
  let id = 0;
  const match = (r, q) => Object.entries(q).every(([k, v]) => String(r[k]) === String(v));
  const lean = (v) => ({ lean: async () => (v ? JSON.parse(JSON.stringify(v)) : null) });
  return {
    rows,
    findOne: (q) => lean(rows.find((r) => match(r, q))),
    find: (q) => lean(rows.filter((r) => match(r, q))),
    findById: (x) => lean(rows.find((r) => String(r._id) === String(x))),
    findOneAndUpdate: (q, u) => {
      let r = rows.find((x) => match(x, q));
      if (!r && u.$setOnInsert) { r = Object.assign({ _id: String(++id) }, q, JSON.parse(JSON.stringify(u.$setOnInsert))); rows.push(r); }
      else if (r) { if (u.$set) Object.assign(r, JSON.parse(JSON.stringify(u.$set))); if (u.$inc) for (const [k, v] of Object.entries(u.$inc)) r[k] = (r[k] || 0) + v; }
      return lean(r);
    },
  };
}

test("open hides the answer; a wrong grid does not count; the right one does, timed by the server", async () => {
  let clock = 1_000_000;
  const model = fakeModel();
  const game = P.createHellooPuzzles({ HellooDailyPlay: model, now: () => clock });
  const p = await game.open("u1", 0, "sudoku6");
  assert.equal(p.solution, null);
  assert.equal(p.done, false);
  assert.equal(JSON.stringify(p).includes(P.puzzleFor("sudoku6", p.day).solution), false, "the answer never leaves the server");
  await assert.rejects(game.solve("u1", 0, "sudoku6", "1".repeat(36)), (e) => e.code === "not_solved");
  clock += 83_000;
  const done = await game.solve("u1", 0, "sudoku6", P.puzzleFor("sudoku6", p.day).solution);
  assert.equal(done.done, true);
  assert.equal(done.seconds, 83);
  const list = await game.today("u1", 0);
  assert.deepEqual(list.map((x) => [x.kind, x.done]), [["taara", false], ["dinraat", false], ["dhaaga", false], ["sudoku6", true]]);
  assert.deepEqual(await game.resultFor("u1", "sudoku6", p.day), { day: p.day, level: "sudoku6", done: true, won: true, seconds: 83 });
  assert.equal(await game.resultFor("u1", "taara", p.day), null, "an unsolved puzzle cannot be shared");
  // The thread is sent as the squares in order.
  const h = P.puzzleFor("dhaaga", p.day);
  const solved = await game.solve("u1", 0, "dhaaga", h.solution.split(",").map(Number));
  assert.equal(solved.done, true);
  await assert.rejects(game.open("u1", 0, "nope"), (e) => e.code === "bad_puzzle");
});
