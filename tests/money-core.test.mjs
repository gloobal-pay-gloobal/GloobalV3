// tests/money-core.test.mjs
//
// Tries to break every rule of the money core (server/lib/moneyCore.js),
// then throws thousands of random movements at it and checks that no money
// was created or destroyed, nobody went below zero, and the journal still
// proves every step. The real database version runs on GitHub
// (server/tests/money-core-db.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";

const require = createRequire(import.meta.url);
const { createMoneyCore, checkPlan, REASONS } = require("../server/lib/moneyCore.js");

const inTx = { inTransaction: () => true };
const quiet = { error() {} };

function world({ mode = "enforce", people = { a: 100, b: 50, c: 0 } } = {}) {
  const User = fakeModel();
  const PlatformAccount = fakeModel();
  const MoneyMove = fakeModel({ unique: [["seq"]] });
  const MoneyCounter = fakeModel();
  for (const [id, balance] of Object.entries(people)) User.rows.push({ _id: id, balance });
  PlatformAccount.rows.push({ _id: "costs", balance: 0 });
  let t = Date.UTC(2026, 11, 18);
  const core = createMoneyCore({ User, PlatformAccount, MoneyMove, MoneyCounter, mode, log: quiet, now: () => new Date((t += 1000)) });
  const bal = (id) => User.rows.find((r) => r._id === id).balance;
  return { core, User, PlatformAccount, MoneyMove, MoneyCounter, bal };
}

const pay = (from, to, amount, extra = {}) => ({ reason: "shop_sweep", currency: "INR", legs: [{ kind: "user", id: from, amount: -amount }, { kind: "user", id: to, amount }], ...extra });
const code = (c) => (e) => e && e.code === c;

test("rule 1: legs that do not add up to zero are refused before anything moves", async () => {
  const w = world();
  await assert.rejects(w.core.move(inTx, { reason: "shop_sweep", legs: [{ kind: "user", id: "a", amount: -10 }, { kind: "user", id: "b", amount: 11 }] }), code("bad_plan"));
  await assert.rejects(w.core.move(inTx, { reason: "shop_sweep", legs: [{ kind: "user", id: "a", amount: -0.1 }, { kind: "user", id: "b", amount: 0.1 + 1e-5 }] }), code("bad_plan"));
  assert.equal(w.bal("a"), 100);
  assert.equal(w.bal("b"), 50);
  assert.equal(w.MoneyMove.rows.length, 0);
});

test("rule 1: money never moves outside a database transaction", async () => {
  const w = world();
  await assert.rejects(w.core.move(null, pay("a", "b", 5)), code("not_atomic"));
  await assert.rejects(w.core.move({ inTransaction: () => false }, pay("a", "b", 5)), code("not_atomic"));
  assert.equal(w.bal("a"), 100);
});

test("rule 5: nobody pays more than they have; a person never goes below zero", async () => {
  const w = world();
  await assert.rejects(w.core.move(inTx, pay("c", "a", 0.01)), code("not_enough"));
  await assert.rejects(w.core.move(inTx, pay("b", "a", 50.01)), code("not_enough"));
  const ok = await w.core.move(inTx, pay("b", "a", 50));
  assert.deepEqual(ok.legs.map((l) => l.after), [0, 150]);
  assert.equal(w.bal("b"), 0);
});

test("GLOOBAL's own expense account may go below zero; a person's may not", async () => {
  const w = world();
  await w.core.move(inTx, { reason: "shop_sweep", legs: [{ kind: "platform", id: "costs", amount: -20 }, { kind: "user", id: "c", amount: 20 }] });
  assert.equal(w.PlatformAccount.rows[0].balance, -20);
  assert.equal(w.bal("c"), 20);
});

test("only named reasons, known account kinds, real amounts, each account once", async () => {
  const w = world();
  const bad = [
    { ...pay("a", "b", 1), reason: "because" },
    { reason: "shop_sweep", legs: [{ kind: "bank", id: "x", amount: -1 }, { kind: "user", id: "b", amount: 1 }] },
    { reason: "shop_sweep", legs: [{ kind: "user", id: "a", amount: -1 }, { kind: "user", id: "a", amount: 1 }] },
    { reason: "shop_sweep", legs: [{ kind: "user", id: "a", amount: 0 }, { kind: "user", id: "b", amount: 0 }] },
    { reason: "shop_sweep", legs: [{ kind: "user", id: "a", amount: NaN }, { kind: "user", id: "b", amount: NaN }] },
    { reason: "shop_sweep", legs: [{ kind: "user", id: "a", amount: -Infinity }, { kind: "user", id: "b", amount: Infinity }] },
    { reason: "shop_sweep", legs: [{ kind: "user", id: "a", amount: -1 }] },
    { ...pay("a", "b", 1), currency: "rupees" },
    { ...pay("a", "b", 1), moveKey: "" },
  ];
  for (const plan of bad) await assert.rejects(w.core.move(inTx, plan), code("bad_plan"), JSON.stringify(plan));
  assert.equal(w.bal("a"), 100);
  assert.throws(() => checkPlan(null), code("bad_plan"));
  assert.ok(REASONS.has("shop_sweep"));
});

test("rule 6: a movement with a key happens once, however often it is sent", async () => {
  const w = world();
  await w.core.move(inTx, pay("a", "b", 10, { moveKey: "sweep:1" }));
  await assert.rejects(w.core.move(inTx, pay("a", "b", 10, { moveKey: "sweep:1" })), code("duplicate"));
  assert.equal(w.bal("a"), 90);
  assert.equal(w.bal("b"), 60);
});

test("rule 8: every movement is numbered and sealed to the one before; the tripwire checks the chain", async () => {
  const w = world();
  const one = await w.core.move(inTx, pay("a", "b", 10));
  const two = await w.core.move(inTx, pay("b", "c", 5));
  assert.equal(one.seq, 1);
  assert.equal(two.seq, 2);
  assert.equal(w.MoneyMove.rows[1].prevHash, one.hash);
  assert.deepEqual(await w.core.verify(), { ok: true, checked: 2, upTo: 2 });
  await w.core.move(inTx, pay("c", "a", 1));
  assert.deepEqual(await w.core.verify(), { ok: true, checked: 1, upTo: 3 });
  assert.equal((await w.core.status()).tripped, false);
});

test("the tripwire trips on a changed row, and while tripped the core moves no money", async () => {
  const w = world();
  await w.core.move(inTx, pay("a", "b", 10));
  await w.core.move(inTx, pay("b", "c", 5));
  w.MoneyMove.rows[0].legs[1].amount = 1000; // someone edits history
  const r = await w.core.verify();
  assert.equal(r.ok, false);
  assert.match(r.why, /row 1/);
  await assert.rejects(w.core.move(inTx, pay("a", "b", 1)), code("paused"));
  assert.equal(w.bal("a"), 90);
  assert.equal((await w.core.status()).tripped, true);
  assert.equal((await w.core.verify()).tripped, true); // stays tripped until people release it
});

test("the tripwire trips on a deleted row, a re-sealed row and rows missing at the end", async () => {
  const gap = world();
  for (let i = 0; i < 3; i++) await gap.core.move(inTx, pay("a", "b", 1));
  gap.MoneyMove.rows.splice(1, 1);
  assert.match((await gap.core.verify()).why, /row 2 is missing/);

  // Changing a row AND re-sealing it still breaks the link to the next row.
  const { sealOf } = require("../server/lib/moneyCore.js");
  const forged = world();
  for (let i = 0; i < 2; i++) await forged.core.move(inTx, pay("a", "b", 1));
  const r1 = forged.MoneyMove.rows[0];
  r1.legs[0].amount = -5; r1.legs[1].amount = 5;
  r1.hash = sealOf(r1, r1.prevHash);
  assert.match((await forged.core.verify()).why, /chain broken at row 2/);

  const tail = world();
  for (let i = 0; i < 3; i++) await tail.core.move(inTx, pay("a", "b", 1));
  tail.MoneyMove.rows.pop();
  assert.match((await tail.core.verify()).why, /after 2 are missing/);
});

test("in watch mode the tripwire records a trip but does not stop money", async () => {
  const w = world({ mode: "watch" });
  await w.core.move(inTx, pay("a", "b", 10));
  w.MoneyMove.rows[0].reason = "changed";
  assert.equal((await w.core.verify()).ok, false);
  await w.core.move(inTx, pay("a", "b", 1));
  assert.equal(w.bal("a"), 89);
});

test("thousands of random movements: no money created or destroyed, nobody below zero, the journal proves every step", async () => {
  const ids = ["p1", "p2", "p3", "p4", "p5", "p6"];
  const w = world({ people: Object.fromEntries(ids.map((id, i) => [id, [0, 1, 7.5, 100, 2500.25, 0.01][i]])) });
  let seed = 20261218;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const total = () => w.User.rows.reduce((s, r) => s + Math.round(r.balance * 100), 0) + w.PlatformAccount.rows.reduce((s, r) => s + Math.round(r.balance * 100), 0);
  const start = total();
  let moved = 0, refused = 0;
  for (let i = 0; i < 3000; i++) {
    const from = ids[Math.floor(rnd() * ids.length)];
    let to = ids[Math.floor(rnd() * ids.length)];
    const amount = Math.round(rnd() * 40 * 100) / 100 || 0.01;
    const three = rnd() < 0.2;
    const plan = three
      ? { reason: "shop_sweep", legs: [{ kind: "user", id: from, amount: -amount }, { kind: "user", id: to, amount: Math.round(amount * 60) / 100 }, { kind: "platform", id: "costs", amount: Math.round((amount - Math.round(amount * 60) / 100) * 100) / 100 }] }
      : pay(from, to, amount);
    const before = w.bal(from);
    try {
      await w.core.move(inTx, plan);
      moved++;
    } catch (e) {
      assert.ok(["not_enough", "bad_plan"].includes(e.code), e.message);
      if (e.code === "not_enough") assert.ok(before < amount);
      refused++;
    }
    for (const r of w.User.rows) assert.ok(r.balance >= -1e-9, `${r._id} went below zero`);
    assert.equal(total(), start, "money was created or destroyed");
  }
  assert.ok(moved > 500 && refused > 50, `${moved} moved, ${refused} refused`);
  const v = await w.core.verify();
  assert.equal(v.ok, true, v.why);
  assert.equal(v.upTo, moved);
});
