// Update 84 — Creator Share for each side (Hooman side and Creator side).
//
//   node --test tests/creator-share-sides.test.mjs
//
// No database: the rate choice lives in lib/creatorShare.js and is tested
// directly; the wiring into server.js is checked from source. The DB
// scenario (a real send on each side) is in merchant-share-flow.test.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(SERVER, "server.js"));
const share = require("./lib/creatorShare");
const src = readFileSync(join(SERVER, "server.js"), "utf8");
const userModel = readFileSync(join(SERVER, "models/User.js"), "utf8");

const person = (hooman, creator, extra = {}) => Object.assign({ hoomanShareRate: hooman, cashbackRate: creator }, extra);

test("hooman rate: null or missing reads as cashbackRate (copy to both sides, no bulk write)", () => {
  assert.equal(share.hoomanRateOf(person(null, 0.03)), 0.03);
  assert.equal(share.hoomanRateOf({ cashbackRate: 0.05 }), 0.05);
  assert.equal(share.hoomanRateOf(person(undefined, 0)), 0);
});

test("hooman rate: a set value wins, 0 included", () => {
  assert.equal(share.hoomanRateOf(person(0, 0.05)), 0);
  assert.equal(share.hoomanRateOf(person(0.02, 0.05)), 0.02);
});

test("rates are clamped to 0–7%", () => {
  assert.equal(share.hoomanRateOf(person(0.5, 0)), 0.07);
  assert.equal(share.creatorRateOf({ cashbackRate: -1 }), 0);
  assert.equal(share.creatorRateOf({ cashbackRate: "x" }), 0);
  assert.equal(share.MAX_SHARE_RATE, 0.07);
});

test("side: paying the creator name is the creator side; anything else is the hooman side", () => {
  const u = person(0, 0.04, { creatorProfile: { handle: "shop" } });
  assert.deepEqual(share.payeeShareFor(u, { toCreator: true, hasCreatorName: true }), { side: "creator", rate: 0.04 });
  assert.deepEqual(share.payeeShareFor(u, { toCreator: false, hasCreatorName: true }), { side: "hooman", rate: 0 });
  assert.deepEqual(share.payeeShareFor(u, {}), { side: "hooman", rate: 0 });
  // toCreator without a saved creator name is not a shop payment.
  assert.equal(share.payeeShareFor(u, { toCreator: true, hasCreatorName: false }).side, "hooman");
});

test("side: a further shop that is its own account always uses its own cashbackRate", () => {
  const shop = person(0, 0.06, { shopOwnerId: "owner1" });
  assert.deepEqual(share.payeeShareFor(shop, { toCreator: false }), { side: "creator", rate: 0.06 });
  assert.equal(share.lookupRateOf(shop), 0.06);
});

test("lookup shows the side being paid: a person shows hooman, a shop account shows creator", () => {
  assert.equal(share.lookupRateOf(person(0, 0.05)), 0);
  assert.equal(share.lookupRateOf(person(null, 0.05)), 0.05);
  assert.equal(share.lookupRateOf(person(0, 0.05), { side: "creator" }), 0.05);
});

test("User model: hoomanShareRate (null default, 0–0.07) and the one-time notice flag", () => {
  assert.match(userModel, /hoomanShareRate:\s*\{\s*type: Number,\s*default: null,\s*min: 0,\s*max: 0\.07/);
  assert.match(userModel, /hoomanShareNoticeAt:\s*\{\s*type: Date,\s*default: null/);
  // cashbackRate itself is untouched: it is the creator side.
  assert.match(userModel, /cashbackRate:\s*\{\s*type: Number,\s*default: 0,\s*min: 0,\s*max: 0\.07/);
});

test("send: the payee rate comes from payeeShareFor, and the side is recorded and returned", () => {
  assert.match(src, /const payeeShare = require\('\.\/lib\/creatorShare'\)\.payeeShareFor\(receiver, \{ toCreator, hasCreatorName: hasCreatorName\(receiver\) \}\);\s*const payeeCashbackRate = (?:offlineMandate \? 0 : )?payeeShare\.rate;/);
  assert.doesNotMatch(src, /const payeeCashbackRate = Number\(receiver\.cashbackRate\)/);
  assert.match(src, /shareSide: payeeShare\.side,\s*\/\/ What it was for/);
  assert.match(src, /cashbackRate: payeeCashbackRate,\s*\/\/ Update 84[^\n]*\n\s*shareSide: payeeShare\.side,/);
});

test("rate route: takes side, defaults to creator, same range, pins an unset hooman side", () => {
  const start = src.indexOf("app.patch('/api/creator/cashback-rate'");
  const route = src.slice(start, src.indexOf("\n});\n", start));
  assert.match(route, /rawSide === undefined \|\| rawSide === null \|\| rawSide === '' \? 'creator'/);
  assert.match(route, /side !== 'creator' && side !== 'hooman'/);
  assert.match(route, /rate < 0 \|\| rate > MAX_CREATOR_CASHBACK_RATE/);
  assert.match(route, /if \(side === 'hooman'\) \{\s*user\.hoomanShareRate = rate;/);
  assert.match(route, /user\.hoomanShareRate = share\.hoomanRateOf\(user\);\s*\}\s*user\.cashbackRate = rate;/);
  assert.match(route, /hoomanShareRate: share\.hoomanRateOf\(user\)/);
});

test("registration: a new account's hooman side starts at 0 and needs no notice", () => {
  assert.match(src, /hoomanShareRate: 0,\s*hoomanShareNoticeAt: createdAt,/);
});

test("lookup and profile: the side's rate to payers, both rates to the owner", () => {
  assert.match(src, /cashbackRate: require\('\.\/lib\/creatorShare'\)\.lookupRateOf\(resolved\.user\),/);
  assert.match(src, /creatorShareRate: require\('\.\/lib\/creatorShare'\)\.creatorRateOf\(user\),\s*hoomanShareRate: require\('\.\/lib\/creatorShare'\)\.hoomanRateOf\(user\),/);
  assert.match(src, /hoomanShareNotice: !user\.hoomanShareNoticeAt/);
  assert.match(src, /app\.post\('\/api\/creator\/share-notice', writeLimit, requireAuth, requireSelf\('symbolId'\)/);
  // Bazaar stays on the creator side.
  assert.match(src, /sharePct: Math\.round\(\(Number\(u\.cashbackRate\) \|\| 0\) \* 10000\) \/ 100,/);
});
