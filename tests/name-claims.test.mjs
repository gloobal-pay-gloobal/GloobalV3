// tests/name-claims.test.mjs
//
//   node --test tests/name-claims.test.mjs
//
// "This name is ours" (28 Nov): a brand asks for a creator name somebody
// else holds; the holder answers once; a GLOOBAL reviewer decides with a
// reason; the holder picks a new name and the name moves, the shop keeping
// everything else; the name's history says "returned" and why. The real
// server/lib/nameClaims.js runs here on stand-in collections (no database).

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(new URL("../server/package.json", import.meta.url));
const { createNameClaims, NameClaimError } = require("./lib/nameClaims");

// ── Stand-in collections ────────────────────────────────────────────────
let ids = 0;
const same = (a, b) => (a == null && b == null) || (a != null && b != null && String(a) === String(b));
const get = (doc, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), doc);
const set = (doc, path, v) => { const ks = path.split("."); let o = doc; for (const k of ks.slice(0, -1)) o = o[k] || (o[k] = {}); if (v === undefined) delete o[ks.at(-1)]; else o[ks.at(-1)] = v; };
function match(doc, q) {
  return Object.entries(q || {}).every(([k, c]) => {
    if (k === "$or") return c.some((x) => match(doc, x));
    const v = get(doc, k);
    if (c && typeof c === "object" && !(c instanceof Date)) {
      return Object.entries(c).every(([op, x]) => {
        if (op === "$in") return x.some((y) => same(v, y));
        if (op === "$gt") return v > x;
        if (op === "$lt") return v != null && v < x;
        if (op === "$ne") return !same(v, x);
        throw new Error("op " + op);
      });
    }
    return same(v, c);
  });
}
function model() {
  const rows = [];
  const wrap = (r) => Object.defineProperty(r, "save", { value: async () => r, enumerable: false });
  const q = (list, one) => {
    let out = list;
    const api = {
      select: () => api, lean: () => api, session: () => api,
      sort: (s) => { const [[k, d]] = Object.entries(s); out = [...out].sort((a, b) => (a[k] > b[k] ? d : a[k] < b[k] ? -d : 0)); return api; },
      limit: (n) => { out = out.slice(0, n); return api; },
      then: (a, b) => Promise.resolve(one ? out[0] || null : out).then(a, b),
    };
    return api;
  };
  const apply = (r, u) => {
    for (const [k, v] of Object.entries(u.$set || {})) set(r, k, v);
    for (const k of Object.keys(u.$unset || {})) set(r, k, undefined);
    for (const [k, v] of Object.entries(u.$push || {})) (r[k] || (r[k] = [])).push(v);
  };
  return {
    rows,
    find: (f = {}) => q(rows.filter((r) => match(r, f))),
    findOne: (f = {}) => q(rows.filter((r) => match(r, f)), true),
    findById: (id) => q(rows.filter((r) => same(r._id, id)), true),
    exists: (f) => q(rows.filter((r) => match(r, f)), true),
    countDocuments: async (f) => rows.filter((r) => match(r, f)).length,
    create: async (list) => (Array.isArray(list) ? list : [list]).map((d) => { const r = wrap({ _id: `id${++ids}`, createdAt: new Date(Date.now() + ids), ...d }); rows.push(r); return r; }),
    updateOne: async (f, u) => { const r = rows.find((x) => match(x, f)); if (r) apply(r, u); return { matchedCount: r ? 1 : 0 }; },
    updateMany: async (f, u) => { const hit = rows.filter((x) => match(x, f)); hit.forEach((r) => apply(r, u)); return { matchedCount: hit.length }; },
    deleteOne: async (f) => { const i = rows.findIndex((x) => match(x, f)); if (i >= 0) rows.splice(i, 1); return { deletedCount: i >= 0 ? 1 : 0 }; },
  };
}

const User = model(), NameClaim = model(), NameHistory = model(), NameListing = model(), NameThread = model(), Notification = model();
let clock = new Date("2026-11-28T06:00:00Z");
const DAY = 86400000;
const buildCreatorHandle = (a, b) => {
  const first = String(a || "").trim().toLowerCase(), last = String(b || "").trim().toLowerCase();
  if (first.length < 2) return { ok: false, code: "invalid_handle", message: "A creator name needs a first part." };
  return { ok: true, handle: last ? `${first}.${last}` : first };
};
const reviewers = new Set();
const claims = createNameClaims({
  User, NameClaim, NameHistory, NameListing, NameThread, Notification,
  withAtomicSession: async (work) => work(null),
  buildCreatorHandle,
  shops: { idsOf: async (ownerId) => User.rows.filter((u) => same(u.shopOwnerId, ownerId)).map((u) => u._id) },
  isReviewer: async (u) => reviewers.has(String(u._id)),
  now: () => clock,
});
const person = async (fullName, handle, extra = {}) => (await User.create({ fullName, creatorProfile: handle ? { handle, handleFirst: handle, handleLast: "", items: ["x"], reviews: 4 } : undefined, balance: 500, ...extra }))[0];
const refuses = (code) => (e) => e instanceof NameClaimError && e.code === code;
const told = (u) => Notification.rows.filter((n) => same(n.userId, u._id)).map((n) => n.title);
const PROOF = "Haldiram's has sold sweets under this name since 1937; trademark registered in India.";

let squatter, brand, reviewer, bystander;

test("asking: it needs a brand, real proof, a shop of your own, and a name somebody else holds", async () => {
  squatter = await person("Ravi", "haldiram");
  brand = await person("Haldiram Foods", "haldiram.official");
  reviewer = await person("GLOOBAL reviewer", null); reviewers.add(String(reviewer._id));
  bystander = await person("No shop yet", null);
  await assert.rejects(() => claims.file(brand, "haldiram", { brand: "Haldiram's", proof: "ours" }), refuses("proof"));
  await assert.rejects(() => claims.file(brand, "haldiram", { brand: "", proof: PROOF }), refuses("brand"));
  await assert.rejects(() => claims.file(brand, "nobody-has-this", { brand: "Haldiram's", proof: PROOF }), refuses("free"));
  await assert.rejects(() => claims.file(squatter, "haldiram", { brand: "Mine", proof: PROOF }), refuses("own"));
  await assert.rejects(() => claims.file(bystander, "haldiram", { brand: "Haldiram's", proof: PROOF }), refuses("no_shop"));
  const c = await claims.file(brand, "Haldiram", { brand: "Haldiram's", proof: PROOF, registration: "TM-123456" });
  assert.deepEqual([c.handle, c.status, c.holderName, c.holderPaid], ["haldiram", "open", "haldiram", 0]);
  assert.deepEqual(told(squatter), ["Somebody says haldiram is their brand's name"], "the holder is told at once");
  assert.equal(User.rows.find((u) => same(u._id, squatter._id)).creatorProfile.handle, "haldiram", "nothing changes yet");
  await assert.rejects(() => claims.file(brand, "haldiram", { brand: "Haldiram's", proof: PROOF }), refuses("already"), "one open claim per name");
});

test("the holder answers once; each side sees its own view, and only the reviewer sees what was paid", async () => {
  const c = NameClaim.rows[0];
  await assert.rejects(() => claims.reply(brand, c._id, "It is ours."), refuses("not_found"), "only the holder answers");
  await claims.reply(squatter, c._id, "I picked it because I like the sweets.");
  await assert.rejects(() => claims.reply(squatter, c._id, "And another thing."), refuses("replied"));
  const [mineB] = await claims.mine(brand), [mineS] = await claims.mine(squatter);
  assert.deepEqual([mineB.role, mineS.role, mineS.canReply, "holderPaid" in mineB], ["claimant", "holder", false, false]);
  assert.equal((await claims.mine(bystander)).length, 0);
  const [q] = await claims.queue();
  assert.deepEqual([q.role, q.holderReply, q.holderPaid, q.registration], ["reviewer", "I picked it because I like the sweets.", 0, "TM-123456"]);
});

test("GLOOBAL decides with a reason; a side cannot decide its own claim", async () => {
  const c = NameClaim.rows[0];
  await assert.rejects(() => claims.decide(reviewer, c._id, { accept: true, reason: "ok" }), refuses("reason"));
  reviewers.add(String(brand._id));
  await assert.rejects(() => claims.decide(brand, c._id, { accept: true, reason: "It is obviously ours, clearly." }), refuses("own_side"));
  reviewers.delete(String(brand._id));
  const d = await claims.decide(reviewer, c._id, { accept: true, reason: "A known brand since 1937; the holder has no connection to it." });
  assert.equal(d.status, "accepted");
  assert.equal(d.moveAt.getTime(), clock.getTime() + 7 * DAY, "seven days' notice");
  assert.equal(User.rows.find((u) => same(u._id, squatter._id)).creatorProfile.handle, "haldiram", "still theirs during the notice");
  assert.ok(told(squatter).includes("haldiram is going back to Haldiram's"));
  assert.ok(told(brand).includes("haldiram will be yours"));
  assert.equal((await claims.mine(squatter))[0].mustPick, true);
  await assert.rejects(() => claims.decide(reviewer, c._id, { accept: false, reason: "Changed my mind about this." }), refuses("decided"));
});

test("the holder picks a new name: the name moves, the shop keeps everything else, the history says why", async () => {
  const c = NameClaim.rows[0];
  await NameListing.create({ handle: "haldiram", forSale: true, price: 9999 });
  await NameThread.create({ handle: "haldiram", status: "open", messages: [] });
  await assert.rejects(() => claims.pickNext(brand, c._id, { first: "x" }), refuses("not_found"));
  await assert.rejects(() => claims.pickNext(squatter, c._id, { first: "haldiram" }), refuses("next_name"));
  await assert.rejects(() => claims.pickNext(squatter, c._id, { first: "haldiram", last: "official" }), refuses("next_taken"));
  const m = await claims.pickNext(squatter, c._id, { first: "ravi", last: "sweets" });
  assert.deepEqual([m.status, m.holderNewHandle], ["moved", "ravi.sweets"]);
  const s = User.rows.find((u) => same(u._id, squatter._id)), b = User.rows.find((u) => same(u._id, brand._id));
  assert.deepEqual([s.creatorProfile.handle, b.creatorProfile.handle], ["ravi.sweets", "haldiram"]);
  assert.deepEqual([s.creatorProfile.items, s.creatorProfile.reviews, s.balance], [["x"], 4, 500], "items, reviews and money stay with the shop");
  assert.equal(User.rows.some((u) => u.creatorProfile && u.creatorProfile.handle === "haldiram.official"), false, "the brand's old name is free again");
  const h = NameHistory.rows.at(-1);
  assert.deepEqual([h.handle, h.kind, h.price, h.toName, h.fromNewHandle], ["haldiram", "returned", 0, "Haldiram's", "ravi.sweets"]);
  assert.match(h.reason, /A known brand since 1937/);
  assert.equal(NameListing.rows.length, 0, "it is no longer for sale");
  assert.equal(NameThread.rows[0].status, "closed");
  assert.ok(told(brand).includes("haldiram is yours now"));
  assert.ok(told(squatter).includes("Your shop is now ravi.sweets"));
  assert.equal(await User.rows.filter((u) => u.balance !== 500).length, 0, "no money moved");
});

test("no pick in time: the name still moves when the notice ends, and the shop is left to choose", async () => {
  const holder = await person("Meena", "bikaji");
  const owner = await person("Bikaji Foods", "bikaji.real");
  const c = await claims.file(owner, "bikaji", { brand: "Bikaji", proof: "Bikaji has been a registered snack brand in India for decades." });
  await claims.decide(reviewer, c._id, { accept: true, reason: "A registered brand; the holder gave no answer." });
  assert.equal(await claims.moveDue(), 0, "not yet");
  clock = new Date(clock.getTime() + 8 * DAY);
  await claims.mine(owner); // anybody looking is enough
  const h = User.rows.find((u) => same(u._id, holder._id)), o = User.rows.find((u) => same(u._id, owner._id));
  assert.deepEqual([h.creatorProfile.handle, o.creatorProfile.handle], [undefined, "bikaji"]);
  assert.ok(told(holder).includes("bikaji has gone back to Bikaji"));
});

test("refused: the name stays, both are told why, and the same claim waits 90 days; withdrawing ends it", async () => {
  const holder = await person("Sharma Sweets", "sharma");
  const other = await person("Another Sharma", "sharma.ji");
  const c = await claims.file(other, "sharma", { brand: "Sharma", proof: "My family name is Sharma and my shop has used it for years." });
  await claims.decide(reviewer, c._id, { accept: false, reason: "A common family name that many real shops use." });
  assert.equal(User.rows.find((u) => same(u._id, holder._id)).creatorProfile.handle, "sharma");
  assert.ok(told(holder).includes("sharma stays yours"));
  assert.ok(told(other).includes("GLOOBAL did not move sharma"));
  await assert.rejects(() => claims.file(other, "sharma", { brand: "Sharma", proof: "My family name is Sharma and my shop has used it for years." }), refuses("refused_recently"));
  clock = new Date(clock.getTime() + 91 * DAY);
  const again = await claims.file(other, "sharma", { brand: "Sharma", proof: "My family name is Sharma and my shop has used it for years." });
  await assert.rejects(() => claims.withdraw(holder, again._id), refuses("not_found"));
  assert.equal((await claims.withdraw(other, again._id)).status, "withdrawn");
  assert.equal((await claims.queue()).length, 0);
});

test("a name the holder bought: the reviewer sees what was paid; and three open claims is the limit", async () => {
  const buyer = await person("Paid For It", "amul");
  await NameHistory.create({ handle: "amul", toShopId: buyer._id, fromShopId: "x", price: 2500, currency: "INR", kind: "sale", at: clock });
  const co = await person("Amul Co-op", "amul.coop");
  await claims.file(co, "amul", { brand: "Amul", proof: "Amul is the registered brand of the Gujarat co-operative since 1946." });
  assert.deepEqual([(await claims.queue())[0].holderPaid, (await claims.queue())[0].holderPaidCurrency], [2500, "INR"]);
  for (const n of ["one", "two"]) { await person(n, `brand${n}`); await claims.file(co, `brand${n}`, { brand: "Amul", proof: "This too is one of our registered product names in India." }); }
  await person("three", "brandthree");
  await assert.rejects(() => claims.file(co, "brandthree", { brand: "Amul", proof: "This too is one of our registered product names in India." }), refuses("too_many"));
});

test("the server: routes are mounted before /api/names/:handle, and only reviewers decide", () => {
  const server = fs.readFileSync(new URL("../server/server.js", import.meta.url), "utf8");
  assert.ok(server.indexOf("nameClaims.mount(app") > 0 && server.indexOf("nameClaims.mount(app") < server.indexOf("names.mount(app);"));
  assert.match(server, /isReviewer: \(user\) => projectReview\.isReviewer\(user\)/);
  const lib = fs.readFileSync(new URL("../server/lib/nameClaims.js", import.meta.url), "utf8");
  assert.match(lib, /app\.post\('\/api\/review\/name-claims\/:id\/decide', writeLimit, requireAuth, reviewerOnly,/);
  assert.match(lib, /app\.get\('\/api\/review\/name-claims', lookupLimit, requireAuth, reviewerOnly,/);
  assert.doesNotMatch(lib, /balance/, "no money moves in a claim");
});
