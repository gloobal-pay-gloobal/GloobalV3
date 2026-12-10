// Step 3 of the 3 Dec 2026 audit fixes, tested without a database.
//
//   node --test tests/safety-step3.test.mjs
//
// - The books count what they used to miss (audit F4): PayLater fees held
//   for the partner bank, what GLOOBAL kept in its own account, shares it
//   gave back, and care accounts that open at 0.
// - PayLater above 100% is drawn only from what custody can spare after
//   every other holder's claim (audit F5).
//
// The models are the real Mongoose models with their query methods swapped
// for in-memory answers, restored after each test.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function swap(t, model, methods) {
  const was = {};
  for (const [k, v] of Object.entries(methods)) { was[k] = model[k]; model[k] = v; }
  t.after(() => { for (const [k, v] of Object.entries(was)) model[k] = v; });
}
// A query answer that can be awaited, .lean()-ed or .session()-ed.
const q = (v) => ({ lean: async () => v, session() { return this; }, select() { return this; }, sort() { return this; }, limit() { return this; }, then: (r, j) => Promise.resolve(v).then(r, j) });

// ── Books (lib/coverageView.js computeBooks) ───────────────────────────────
const coverageView = require("../lib/coverageView");
const User = require("../models/User");
const Country = require("../models/Country");
const CountryCurrencyPool = require("../models/CountryCurrencyPool");
const Disbursement = require("../models/Disbursement");
const PoolFunding = require("../models/PoolFunding");
const BankTransfer = require("../models/BankTransfer");
const PlatformAccount = require("../models/PlatformAccount");
const BooksBaseline = require("../models/BooksBaseline");

function booksWorld(t, { users, accounts, payouts }) {
  swap(t, Country, { find: () => q([]) });
  swap(t, User, { find: () => q(users) });
  swap(t, CountryCurrencyPool, { find: () => q([]) });
  swap(t, Disbursement, { aggregate: async () => (payouts ? [{ _id: "INR", t: payouts }] : []) });
  swap(t, PoolFunding, { aggregate: async () => [] });
  swap(t, BankTransfer, { aggregate: async () => [] });
  swap(t, PlatformAccount, { find: () => q(accounts) });
  swap(t, BooksBaseline, { find: () => q([]) });
}
const inr = (books) => books.currencies.find((c) => c.currency === "INR");

test("the books balance after a PayLater fee, a GLOOBAL payout, a cost share-back and a care account", async (t) => {
  // Two people opened with 10,000 each, and someone a helper looks after,
  // opened with 0. Then:
  //   - person 1 repaid a PayLater cost of 30: 10 to holders (custody),
  //     10 to the partner bank, 10 to GLOOBAL's own account;
  //   - GLOOBAL paid person 1 a payout of 50;
  //   - GLOOBAL paid a cost and gave 5 of it back as a Creator Share (its
  //     account −5, custody +5).
  booksWorld(t, {
    users: [
      { _id: "u1", balance: 10000 - 30 + 50, countryIso: "IN", mobileNumber: "+919800000001" },
      { _id: "u2", balance: 10000, countryIso: "IN", mobileNumber: "+919800000002" },
      { _id: "c1", balance: 0, countryIso: "IN", care: { managed: true } },
    ],
    accounts: [
      { purpose: "custody", currency: "INR", balance: 10 + 5 },
      { purpose: "paylater_bank", currency: "INR", balance: 10 },
      { purpose: "disbursement", currency: "INR", balance: 10 - 50 - 5, disbursedTotal: 50 },
    ],
    payouts: 50,
  });
  const books = await coverageView.computeBooks({ withBaseline: false });
  const r = inr(books);
  assert.equal(r.should.opening, 20000, "the care account is expected at what it opened with");
  assert.equal(r.should.payouts, 50);
  assert.equal(r.should.gloobalKept, -5, "GLOOBAL kept 10 of fees and gave 5 back");
  assert.equal(r.does.feesHeld, 10);
  assert.equal(r.does.custody, 15);
  assert.equal(r.difference, 0);
  assert.equal(r.ok, true);
  assert.equal(r.accounts, 3);
});

test("money added to My Assets is still counted as here (lib/addedAssets.js)", async (t) => {
  // One person opened with 10,000 and added 4,000 to My Assets.
  booksWorld(t, {
    users: [{ _id: "u1", balance: 6000, countryIso: "IN", mobileNumber: "+919800000001" }],
    accounts: [{ purpose: "assets_added", currency: "INR", balance: 4000 }],
  });
  const r = inr(await coverageView.computeBooks({ withBaseline: false }));
  assert.equal(r.does.addedAssets, 4000);
  assert.equal(r.difference, 0);
  assert.equal(r.ok, true);
});

test("a care account that has spent from its 0 shows as what it holds, not 10,000 missing", async (t) => {
  booksWorld(t, {
    users: [{ _id: "c1", balance: 0, countryIso: "IN", care: { managed: true } }],
    accounts: [],
  });
  const r = inr(await coverageView.computeBooks({ withBaseline: false }));
  assert.equal(r.should.opening, 0);
  assert.equal(r.difference, 0);
});

test("a real gap still shows: money missing from an account is not hidden", async (t) => {
  booksWorld(t, {
    users: [{ _id: "u1", balance: 9000, countryIso: "IN", mobileNumber: "+919800000001" }],
    accounts: [{ purpose: "paylater_bank", currency: "INR", balance: 0 }],
  });
  const r = inr(await coverageView.computeBooks({ withBaseline: false }));
  assert.equal(r.difference, -1000);
  assert.equal(r.ok, false);
});

test("the Coverage picture adds the partner bank's fees to what is here", async () => {
  const books = { ok: true, currencies: [{ currency: "INR", shouldExist: 100, doesExist: 100, should: { legacy: 0 }, does: { balances: 80, pools: 0, custody: 10, feesHeld: 10 } }] };
  const b = await coverageView.booksIn(books, "INR", async () => 1);
  assert.equal(b.parts.feesHeld, 10);
  assert.equal(b.parts.balances + b.parts.pools + b.parts.custody + b.parts.feesHeld, b.does);
});

// ── PayLater above 100% (lib/paylaterMath.js, lib/paylaterDaily.js) ────────
const math = require("../lib/paylaterMath");

test("above the person's own seeds, only what custody can spare after everyone else's claim", () => {
  const f = (a) => math.availableWithinCustody(a, 2);
  // A and B hold 100 each; custody holds the 200. A's 110% limit would take
  // B's money, so A gets their own 100 and no more.
  assert.equal(f({ available: 110, ownFree: 100, custody: 200, othersClaimable: 100 }), 100);
  // With 15 spare in custody (shared-out fees, say), the full 110.
  assert.equal(f({ available: 110, ownFree: 100, custody: 215, othersClaimable: 100 }), 110);
  assert.equal(f({ available: 110, ownFree: 100, custody: 205, othersClaimable: 100 }), 105);
  // Never more than the milestone limit, and never below their own part.
  assert.equal(f({ available: 50, ownFree: 100, custody: 0, othersClaimable: 0 }), 50);
  assert.equal(f({ available: 110, ownFree: 100, custody: 50, othersClaimable: 500 }), 100);
});

const { createPaylaterDaily } = require("../lib/paylaterDaily");
const PayLaterUse = require("../models/PayLaterUse");
const SeedGrowth = require("../models/SeedGrowth");

function paylaterWorld(t, { seeds, uses = [], custody, factor }) {
  // seeds: [{ userId, cashback }]; uses: [{ userId, outstanding }]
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
  const AssetSeed = { aggregate: agg(seeds, "cashback") };
  swap(t, SeedGrowth, { aggregate: () => q([]) });
  swap(t, PayLaterUse, {
    aggregate: (p) => agg(uses.filter((u) => !p[0].$match.currency || true), "outstanding")(p),
    findOne: () => q(null),
    create: async (rows) => rows.map((r) => ({ ...r, _id: "use-new" })),
  });
  const released = [];
  const deps = {
    User: { findById: (id) => q({ _id: id, paylaterFactor: factor }) },
    AssetSeed,
    PlatformAccount: { custodyFor: async () => ({ balance: custody }) },
    Transaction: {}, LedgerEntry: {},
    requireAuth: () => {}, writeLimit: () => {}, lookupLimit: () => {},
    withAtomicSession: async (work) => work({ id: "session" }),
    resolveOwnCurrency: async () => "INR",
    releaseFromCustody: async ({ amount }) => { released.push(amount); return { transaction: { _id: "tx" } }; },
    mintReference: () => "R", decimalsFor: () => 2,
  };
  return { paylater: createPaylaterDaily(deps), released };
}

const A = "64b0000000000000000000a1";
const B = "64b0000000000000000000b2";

test("a 110% limit takes only A's own 100 while B could claim theirs", async (t) => {
  const { paylater, released } = paylaterWorld(t, { seeds: [{ userId: A, cashback: 100 }, { userId: B, cashback: 100 }], custody: 200, factor: 1.1 });
  await assert.rejects(paylater.take({ _id: A }, 110, "k1"), /up to 100\.00/);
  const r = await paylater.take({ _id: A }, 110, "k2", { upTo: true });
  assert.equal(r.used, 100);
  assert.deepEqual(released, [100]);
});

test("with spare in custody, the full 110% is there", async (t) => {
  const { paylater } = paylaterWorld(t, { seeds: [{ userId: A, cashback: 100 }, { userId: B, cashback: 100 }], custody: 215, factor: 1.1 });
  const r = await paylater.take({ _id: A }, 110, "k3");
  assert.equal(r.used, 110);
});

test("a person borrowing cannot claim, so their seeds do not hold back the spare", async (t) => {
  // B has 100 seeds but 100 in use (custody already paid it out): B cannot
  // claim, so nothing of custody's 100 (A's seeds) is owed to B.
  const { paylater } = paylaterWorld(t, {
    seeds: [{ userId: A, cashback: 100 }, { userId: B, cashback: 100 }],
    uses: [{ userId: B, outstanding: 100 }],
    custody: 110, factor: 1.1,
  });
  const r = await paylater.take({ _id: A }, 110, "k4");
  assert.equal(r.used, 110);
});

test("at 100%, nothing changes: the person's own seeds are always theirs", async (t) => {
  const { paylater } = paylaterWorld(t, { seeds: [{ userId: A, cashback: 100 }], custody: 0, factor: 1 });
  const r = await paylater.take({ _id: A }, 100, "k5");
  assert.equal(r.used, 100);
});
