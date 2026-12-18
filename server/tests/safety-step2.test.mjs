// Step 2 of the 3 Dec 2026 audit fixes, tested without a database.
//
//   node --test tests/safety-step2.test.mjs
//
// - Rent autopay pays the place's figure in the PAYER's own currency, and
//   says so, so the send route converts it for the receiver (audit F1).
// - A shop is made in its owner's currency, and money is swept from a shop
//   to its owner only when the two are the same currency (audit F2).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// ── Rent autopay (lib/rent.js settleOne) ────────────────────────────────────
const rent = require("../lib/rent");
const User = require("../models/User");
const RentPlace = require("../models/RentPlace");
const Notification = require("../models/Notification");

function stubRent(t, answer = { status: 201, body: { success: true, transaction: { referenceId: "R-1" } } }) {
  const owner = { _id: "64b000000000000000000001", symbolId: "OWNER-ID" };
  const sent = [];
  const saved = { attempts: [], notices: [] };
  const was = { findById: User.findById, updateOne: RentPlace.updateOne, create: Notification.create, fetch: globalThis.fetch };
  User.findById = () => ({ lean: async () => owner });
  RentPlace.updateOne = async (q, u) => { saved.attempts.push(u.$push.attempts); return { modifiedCount: 1 }; };
  Notification.create = async (doc) => { saved.notices.push(doc); return doc; };
  globalThis.fetch = async (url, opts) => {
    sent.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
    return { status: answer.status, json: async () => answer.body };
  };
  rent.configureRent({ issueAuthToken: () => "token", PORT: 5999, AUTH_TOKEN_SECRET: "s".repeat(40) });
  t.after(() => {
    User.findById = was.findById; RentPlace.updateOne = was.updateOne; Notification.create = was.create; globalThis.fetch = was.fetch;
  });
  return { sent, saved };
}

const place = (over = {}) => ({
  _id: "64b0000000000000000000aa", userId: "64b000000000000000000001", name: "Flat 4B", purpose: "rent",
  counterpartySymbolId: "LANDLORD-ID", amount: 15000, currency: "INR", dueDay: 5, tz: "Asia/Kolkata", ...over,
});

test("rent autopay sends the figure as the payer's own money, in the place's currency", async (t) => {
  const { sent, saved } = stubRent(t);
  const outcome = await rent.settleOne(place(), new Date("2026-12-05T04:00:00Z"));
  assert.equal(outcome, "paid");
  assert.equal(sent.length, 1);
  const body = sent[0].body;
  assert.equal(body.amountBasis, "source");
  assert.equal(body.sourceAmount, 15000);
  assert.equal(body.sourceCurrency, "INR");
  // The legacy field, which the send route reads in the RECEIVER's currency,
  // is no longer sent at all.
  assert.equal("amount" in body, false);
  assert.equal(body.receiverSymbolId, "LANDLORD-ID");
  assert.equal(body.idempotencyKey, "rent-64b0000000000000000000aa-2026-12");
  assert.equal(saved.attempts[0].outcome, "paid");
});

test("a part of the month's rent goes the same way, as the figure asked", async (t) => {
  const { sent } = stubRent(t);
  await rent.settleOne(place({ amount: 15000, currency: "USD" }), new Date("2026-12-05T04:00:00Z"), 4000);
  assert.equal(sent[0].body.sourceAmount, 4000);
  assert.equal(sent[0].body.sourceCurrency, "USD");
});

test("if the payer's currency changed since the place was made, nothing is sent and the owner is told", async (t) => {
  const { saved } = stubRent(t, { status: 409, body: { success: false, message: "The currencies on your screen no longer match this account. Please retry the payment." } });
  const outcome = await rent.settleOne(place(), new Date("2026-12-05T04:00:00Z"));
  assert.equal(outcome, "failed");
  assert.equal(saved.attempts[0].outcome, "failed");
  assert.match(saved.notices[0].message, /no longer match/);
});

// ── Shops (lib/shops.js) ───────────────────────────────────────────────────
const { createShops } = require("../lib/shops");
const { createMoneyCore } = require("../lib/moneyCore");
const { fakeModel } = await import("../../tests/fake-models.mjs");

function shopWorld({ shop, owner }) {
  const users = new Map([[String(shop._id), { ...shop }], [String(owner._id), { ...owner }]]);
  const ledger = [];
  const q = (v) => ({ session() { return this; }, select() { return this; }, sort() { return this; }, lean: async () => v, then: (r, j) => Promise.resolve(v).then(r, j) });
  const FakeUser = {
    findById: (id) => q(users.get(String(id)) || null),
    async updateOne(filter, update) {
      const u = users.get(String(filter._id));
      for (const [k, v] of Object.entries(update.$inc || {})) u[k] = (u[k] || 0) + v;
      return { modifiedCount: 1 };
    },
    // What the money core (lib/moneyCore.js) uses to move the money.
    async findOneAndUpdate(filter, update) {
      const u = users.get(String(filter._id));
      if (!u || (filter.balance && !((u.balance || 0) >= filter.balance.$gte))) return null;
      for (const [k, v] of Object.entries(update.$inc || {})) u[k] = (u[k] || 0) + v;
      return { ...u };
    },
    findOne: (filter) => q(users.get(String(filter._id)) || null),
  };
  const moneyCore = createMoneyCore({ User: FakeUser, PlatformAccount: fakeModel(), MoneyMove: fakeModel(), MoneyCounter: fakeModel(), log: { error() {} } });
  const deps = {
    User: FakeUser,
    Transaction: { findOne: () => q({ _id: "tx-1", currency: "INR" }) },
    LedgerEntry: { create: async (rows) => { ledger.push(...rows); return rows; } },
    Notification: { updateMany: async () => ({}) },
    CreatorLogo: {},
    requireAuth: () => {}, writeLimit: () => {}, lookupLimit: () => {},
    withAtomicSession: (work) => work({ inTransaction: () => true }),
    mintSymbolId: () => "SHOP-NEW",
    moneyCore,
  };
  return { users, ledger, deps, moneyCore };
}

const CURRENCY_OF = { IN: "INR", US: "USD", GB: "GBP" };
const currencyOfAccount = async (u) => CURRENCY_OF[require("../lib/accountCountry").accountCountryIso(u)] || null;

test("a shop in its owner's currency is swept to the owner as before", async () => {
  const w = shopWorld({
    shop: { _id: "s1", symbolId: "SHOP-1", shopOwnerId: "o1", countryIso: "IN", balance: 500 },
    owner: { _id: "o1", symbolId: "OWN-1", countryIso: "IN", mobileNumber: "+919800000000", balance: 100 },
  });
  const shops = createShops({ ...w.deps, currencyOfAccount });
  const r = await shops.sweep("s1");
  assert.equal(r.moved, 500);
  assert.equal(w.users.get("s1").balance, 0);
  assert.equal(w.users.get("o1").balance, 600);
  assert.equal(w.ledger.length, 2);
  assert.equal((await w.moneyCore.status()).moves, 1, "the sweep is one sealed row in the money core's journal");
  assert.equal((await w.moneyCore.verify()).ok, true);
});

test("a shop in rupees is not swept to an owner in dollars: the shop keeps it", async () => {
  // The case from the audit: the owner is stored as 'IN' (the default) but
  // their +1 number makes them a US account.
  const w = shopWorld({
    shop: { _id: "s2", symbolId: "SHOP-2", shopOwnerId: "o2", countryIso: "IN", balance: 500 },
    owner: { _id: "o2", symbolId: "OWN-2", countryIso: "IN", mobileNumber: "+12025550100", balance: 100 },
  });
  const shops = createShops({ ...w.deps, currencyOfAccount });
  const r = await shops.sweep("s2");
  assert.equal(r.moved, 0);
  assert.equal(r.held, "currency");
  assert.equal(r.shopCurrency, "INR");
  assert.equal(r.ownerCurrency, "USD");
  assert.equal(w.users.get("s2").balance, 500, "nothing left the shop");
  assert.equal(w.users.get("o2").balance, 100, "nothing reached the owner");
  assert.equal(w.ledger.length, 0);
});

test("when either currency cannot be told, nothing is swept", async () => {
  const w = shopWorld({
    shop: { _id: "s3", symbolId: "SHOP-3", shopOwnerId: "o3", countryIso: "ZZ", balance: 50 },
    owner: { _id: "o3", symbolId: "OWN-3", countryIso: "IN", mobileNumber: "+919800000001", balance: 0 },
  });
  const shops = createShops({ ...w.deps, currencyOfAccount });
  const r = await shops.sweep("s3");
  assert.equal(r.moved, 0);
  assert.equal(w.users.get("s3").balance, 50);
});

test("a new shop takes its owner's country as GLOOBAL reads it, not the stored default", async () => {
  const made = [];
  function FakeUserModel(doc) { Object.assign(this, doc); made.push(this); }
  FakeUserModel.prototype.set = function set(k, v) { this[k] = v; };
  FakeUserModel.prototype.save = async function save() { return this; };
  const chain = (v) => ({ session: async () => v });
  FakeUserModel.countDocuments = () => chain(0);
  FakeUserModel.exists = () => chain(null);
  const shops = createShops({
    User: FakeUserModel, Transaction: {}, LedgerEntry: {}, Notification: {}, CreatorLogo: {},
    requireAuth: () => {}, writeLimit: () => {}, lookupLimit: () => {}, withAtomicSession: (w) => w({}), mintSymbolId: () => "SHOP-NEW", currencyOfAccount,
  });
  const shop = await shops.createShop({ _id: "o4", fullName: "Asha", countryIso: "IN", mobileNumber: "+12025550101", cashbackRate: 2 });
  assert.equal(shop.countryIso, "US");
  const shop2 = await shops.createShop({ _id: "o5", fullName: "Ravi", countryIso: "IN", mobileNumber: "+919800000002", cashbackRate: 2 });
  assert.equal(shop2.countryIso, "IN");
});
