// Add to Assets (lib/addedAssets.js, lib/paylaterDaily.js) — no database.
//
// What must hold:
//   - it is OFF unless ADD_TO_ASSETS=on, and taking out still works when off;
//   - added money raises the PayLater limit 1:1 (no milestone factor), but is
//     never in custody, so custody still bounds what can be used on it;
//   - the part of PayLater in use that the added money backs cannot leave;
//   - it shares in the day's PayLater fees like seeds, and the share it
//     earned is recorded apart (fromAdded) so the screen can say so;
//   - what the pool paid is the sum of closed days, never a projection.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { switches, withdrawableOf, poolPaidOver, createAddedAssets } = require("../lib/addedAssets");
const { createPaylaterDaily } = require("../lib/paylaterDaily");
const PayLaterUse = require("../models/PayLaterUse");
const SeedGrowth = require("../models/SeedGrowth");
const PayLaterDay = require("../models/PayLaterDay");

function swap(t, model, methods) {
  const was = {};
  for (const [k, v] of Object.entries(methods)) { was[k] = model[k]; model[k] = v; }
  t.after(() => { for (const [k, v] of Object.entries(was)) model[k] = v; });
}
const q = (v) => ({ lean: async () => v, session() { return this; }, select() { return this; }, sort() { return this; }, limit() { return this; }, then: (r, j) => Promise.resolve(v).then(r, j) });

const A = "64b0000000000000000000a1";
const B = "64b0000000000000000000b2";

test("the switches: off unless it says on; the limit and the pool share are on unless they say off", () => {
  assert.equal(switches({}).enabled, false);
  assert.equal(switches({ ADD_TO_ASSETS: "off" }).enabled, false);
  assert.equal(switches({ ADD_TO_ASSETS: "ON " }).enabled, true);
  assert.equal(switches({}).countsForLimit, true);
  assert.equal(switches({ ADD_TO_ASSETS_LIMIT: "off" }).countsForLimit, false);
  assert.equal(switches({}).poolShare, true);
  assert.equal(switches({ ADD_TO_ASSETS_POOL_SHARE: "off" }).poolShare, false);
  assert.equal(switches({}).bankName, null);
  assert.equal(switches({ ADD_TO_ASSETS_BANK_NAME: "Partner Bank" }).bankName, "Partner Bank");
});

test("what can leave: all of it, less the PayLater it is backing", () => {
  // Seeds allow 1,000. 1,500 in use: 500 of it is backed by the added 4,000.
  assert.equal(withdrawableOf({ added: 4000, inUse: 1500, seedLimit: 1000, countsForLimit: true }), 3500);
  // Within the seeds: all of it.
  assert.equal(withdrawableOf({ added: 4000, inUse: 800, seedLimit: 1000, countsForLimit: true }), 4000);
  // Backing everything.
  assert.equal(withdrawableOf({ added: 4000, inUse: 6000, seedLimit: 1000, countsForLimit: true }), 0);
  // Not counted for the limit: it backs nothing.
  assert.equal(withdrawableOf({ added: 4000, inUse: 6000, seedLimit: 1000, countsForLimit: false }), 4000);
});

test("what the pool paid is the sum of the closed days, nothing more", () => {
  assert.equal(poolPaidOver([]), 0);
  assert.ok(Math.abs(poolPaidOver([{ perUnit: 0.0003 }, { perUnit: 0.0002 }, { perUnit: -1 }, {}]) - 0.0005) < 1e-12);
});

function world(t, { seeds = [], uses = [], added = {}, custody = 0, factor = 1, counts = true, earns = true }) {
  const agg = (rows, field) => (pipeline) => {
    const match = pipeline[0].$match;
    const group = pipeline[1].$group;
    let mine = rows;
    if (match.userId) mine = rows.filter((r) => String(r.userId) === String(match.userId));
    if (group._id === null) return q(mine.length ? [{ _id: null, t: mine.reduce((s, r) => s + r[field], 0), all: 0 }] : []);
    const by = new Map();
    for (const r of mine) by.set(String(r.userId), (by.get(String(r.userId)) || 0) + (r[field] || 0));
    return q([...by].map(([id, v]) => ({ _id: id, t: v })));
  };
  swap(t, SeedGrowth, { aggregate: () => q([]) });
  swap(t, PayLaterUse, {
    aggregate: (p) => agg(uses, "outstanding")(p),
    findOne: () => q(null),
    create: async (rows) => rows.map((r) => ({ ...r, _id: "use-new" })),
  });
  const AddedAsset = {
    findOne: ({ userId }) => q(added[String(userId)] ? { amount: added[String(userId)] } : null),
    find: () => q(Object.entries(added).map(([userId, amount]) => ({ userId, amount }))),
  };
  const released = [];
  const paylater = createPaylaterDaily({
    User: { findById: (id) => q({ _id: id, paylaterFactor: factor }) },
    AssetSeed: { aggregate: agg(seeds, "cashback") },
    PlatformAccount: { custodyFor: async () => ({ balance: custody }) },
    Transaction: {}, LedgerEntry: {},
    requireAuth: () => {}, writeLimit: () => {}, lookupLimit: () => {},
    withAtomicSession: async (work) => work({ id: "session" }),
    resolveOwnCurrency: async () => "INR",
    releaseFromCustody: async ({ amount }) => { released.push(amount); return { transaction: { _id: "tx" } }; },
    mintReference: () => "R", decimalsFor: () => 2,
    AddedAsset, addedCounts: () => counts, addedEarns: () => earns,
  });
  return { paylater, released };
}

test("added money raises the limit 1:1, with no milestone factor on it", async (t) => {
  const { paylater } = world(t, { seeds: [{ userId: A, cashback: 1000 }], added: { [A]: 4000 }, factor: 1.1 });
  const p = await paylater.limitParts(A, "INR", 1.1);
  assert.equal(p.seedLimit, 1100);
  assert.equal(p.limit, 5100);
});

test("with the limit switch off, added money does not count", async (t) => {
  const { paylater } = world(t, { seeds: [{ userId: A, cashback: 1000 }], added: { [A]: 4000 }, counts: false });
  const p = await paylater.limitParts(A, "INR", 1);
  assert.equal(p.limit, 1000);
});

test("added money is never lent: above the seeds, custody still decides", async (t) => {
  // A: 1,000 seeds + 4,000 added. Custody holds only A's 1,000 and B's 500.
  // B could claim their 500, so A can use their own 1,000 and nothing more.
  const { paylater, released } = world(t, {
    seeds: [{ userId: A, cashback: 1000 }, { userId: B, cashback: 500 }],
    added: { [A]: 4000 }, custody: 1500,
  });
  await assert.rejects(paylater.take({ _id: A }, 3000, "k1"), /up to 1000\.00/);
  // With spare in custody, the added money's part of the limit is usable.
  const w2 = world(t, { seeds: [{ userId: A, cashback: 1000 }, { userId: B, cashback: 500 }], added: { [A]: 4000 }, custody: 5000 });
  const r = await w2.paylater.take({ _id: A }, 3000, "k2");
  assert.equal(r.used, 3000);
  assert.deepEqual(released, []);
  assert.deepEqual(w2.released, [3000]);
});

test("the day's fees are shared with added money too, and its part is recorded apart", async (t) => {
  // A holds 1,000 seeds + 3,000 added; B holds 4,000 seeds. 80 to share.
  const { paylater } = world(t, { seeds: [{ userId: A, cashback: 1000 }, { userId: B, cashback: 4000 }], added: { [A]: 3000 } });
  const writes = [];
  swap(t, PayLaterDay, {
    find: () => q([{ _id: "d1", day: "2026-12-09", toHolders: 80, carried: 0 }]),
    findOneAndUpdate: async () => ({ _id: "d1", day: "2026-12-09", toHolders: 80, carried: 0 }),
    updateOne: async () => ({}),
  });
  swap(t, SeedGrowth, { aggregate: () => q([]), updateOne: async (f, u) => { writes.push({ id: String(f.userId), ...u.$inc }); return {}; } });
  await paylater.closeDays("INR", new Date("2026-12-10T06:00:00Z"));
  const a = writes.find((w) => w.id === A);
  const b = writes.find((w) => w.id === B);
  assert.equal(a.amount, 40);
  assert.equal(a.fromAdded, 30);
  assert.equal(b.amount, 40);
  assert.equal(b.fromAdded, 0);
});

test("with the pool-share switch off, added money earns nothing from the pool", async (t) => {
  const { paylater } = world(t, { seeds: [{ userId: A, cashback: 1000 }, { userId: B, cashback: 4000 }], added: { [A]: 3000 }, earns: false });
  const writes = [];
  swap(t, PayLaterDay, {
    find: () => q([{ _id: "d1", day: "2026-12-09", toHolders: 50, carried: 0 }]),
    findOneAndUpdate: async () => ({ _id: "d1", day: "2026-12-09", toHolders: 50, carried: 0 }),
    updateOne: async () => ({}),
  });
  swap(t, SeedGrowth, { aggregate: () => q([]), updateOne: async (f, u) => { writes.push({ id: String(f.userId), ...u.$inc }); return {}; } });
  await paylater.closeDays("INR", new Date("2026-12-10T06:00:00Z"));
  assert.equal(writes.find((w) => w.id === A).amount, 10);
  assert.equal(writes.find((w) => w.id === B).amount, 40);
});

function addedWorld(env, { pinOk = true } = {}) {
  const calls = [];
  const svc = createAddedAssets({
    User: {}, AddedAsset: { findOne: () => q(null) }, PlatformAccount: {}, Transaction: { findOne: () => q(null) }, LedgerEntry: {},
    SeedGrowth: {}, PayLaterDay: {},
    requireAuth: () => {}, writeLimit: () => {}, lookupLimit: () => {},
    withAtomicSession: async (work) => { calls.push("session"); return work({}); },
    resolveOwnCurrency: async () => "INR", decimalsFor: () => 2, mintReference: () => "R",
    checkPin: async () => (pinOk ? { ok: true } : { ok: false, status: 401, message: "Wrong PIN." }),
    paylater: { milestoneOf: async () => ({ factor: 1 }), limitParts: async () => ({ inUse: 0, seedLimit: 0, seeds: 0 }) },
    env,
  });
  return { svc, calls };
}

test("adding money is refused while it is off, before anything is touched", async () => {
  const { svc, calls } = addedWorld({});
  await assert.rejects(svc.add({ _id: A }, 100, "k", "123456"), (e) => e.code === "not_open" && e.status === 403);
  assert.deepEqual(calls, []);
});

test("a wrong PIN moves nothing", async () => {
  const { svc, calls } = addedWorld({ ADD_TO_ASSETS: "on" }, { pinOk: false });
  await assert.rejects(svc.add({ _id: A }, 100, "k", "000000"), (e) => e.code === "pin_wrong" && e.status === 401);
  assert.deepEqual(calls, []);
});

test("taking out is still allowed while it is off", async () => {
  // Nothing added, so it stops at "nothing to take out" — past the switch.
  const { svc } = addedWorld({});
  await assert.rejects(svc.takeOut({ _id: A }, 100, "k", "123456"), (e) => e.code === "nothing_added");
});
