// Paying to watch a long video (lib/socialPay.js, 10 Dec 2026). Runs
// without a database: the money rules and the signed instruction.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const sp = require("../lib/socialPay.js");
const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");
const social = readFileSync(new URL("../lib/social.js", import.meta.url), "utf8");

test("per second: charged to the second, never above the cap", () => {
  assert.equal(sp.watchCost(60, 1), 1);
  assert.equal(sp.watchCost(10, 1), 0.17);
  assert.equal(sp.watchCost(1, 0.5), 0.01);
  assert.equal(sp.watchCost(3600, 1, 30), 30);
  assert.equal(sp.watchCost(-5, 1), 0);
});

test("what a balance covers: whole seconds, or the cap when the balance reaches it", () => {
  assert.equal(sp.watchSecondsFor(1, 1), 60);
  assert.equal(sp.watchSecondsFor(0, 1), 0);
  assert.equal(sp.watchSecondsFor(50, 1, 30), sp.WATCH_MAX_SECONDS);
  assert.equal(sp.watchSecondsFor(10, 1, 30), 600);
  for (const [b, r] of [[0.17, 1], [3.33, 0.7], [99.99, 2.5]]) assert.ok(sp.watchCost(sp.watchSecondsFor(b, r), r) <= b + 1e-9);
});

test("the maker's price is cleaned", () => {
  assert.deepEqual(sp.cleanPay({ mode: "free" }, { currency: "INR" }).pay.mode, "free");
  assert.equal(sp.cleanPay({ mode: "second", perMinute: 0.5 }).error, "Set the most anyone pays for the whole video.");
  assert.match(sp.cleanPay({ mode: "second", perMinute: 0, cap: 10 }).error, /price a minute/);
  assert.deepEqual(sp.cleanPay({ mode: "second", perMinute: "0.505", cap: 45 }, { currency: "INR" }).pay, { mode: "second", perMinute: 0.51, cap: 45, price: 0, accessHours: 0, currency: "INR" });
  assert.deepEqual(sp.cleanPay({ mode: "once", price: 49, accessHours: 48 }, { currency: "INR" }).pay, { mode: "once", perMinute: 0, cap: 0, price: 49, accessHours: 48, currency: "INR" });
  assert.equal(sp.cleanPay({ mode: "once", price: 49 }).pay.accessHours, 0);
  assert.match(sp.cleanPay({ mode: "once", price: 10 ** 9 }).error, /at most/);
  assert.equal(sp.cleanPay({ mode: "weird" }).pay.mode, "free");
});

test("the signed instruction covers exactly one payment", () => {
  const w = { viewer: "v1", payee: "p1", mode: "second", paying: 3.2, charged: 1, cap: 30, currency: "INR" };
  const ok = { senderId: "v1", receiverId: "p1", amount: 3.2, senderCurrency: "INR", receiverCurrency: "INR" };
  assert.ok(sp.watchMandateCovers({ watch: w }, ok));
  assert.ok(!sp.watchMandateCovers({ watch: w }, Object.assign({}, ok, { amount: 3.21 })));
  assert.ok(!sp.watchMandateCovers({ watch: w }, Object.assign({}, ok, { receiverId: "x" })));
  assert.ok(!sp.watchMandateCovers({ watch: w }, Object.assign({}, ok, { senderId: "x" })));
  assert.ok(!sp.watchMandateCovers({ watch: w }, Object.assign({}, ok, { receiverCurrency: "USD" })));
  assert.ok(!sp.watchMandateCovers({ watch: Object.assign({}, w, { charged: 27 }) }, ok), "never past the cap");
  assert.ok(sp.watchMandateCovers({ watch: { viewer: "v1", payee: "p1", mode: "once", price: 49, paying: 49, charged: 0, currency: "INR" } }, Object.assign({}, ok, { amount: 49 })));
});

test("the send route takes the video's instruction in place of a PIN, and never uses PayLater for it", () => {
  assert.match(server, /watchMandate = rentMandate \|\| adMandate \|\| callMandate \? null : await require\('\.\/lib\/socialPay'\)\.readWatchMandate\(req\)/);
  assert.match(server, /const standing = rentMandate \|\| adMandate \|\| callMandate \|\| watchMandate( \|\| offlineMandate)?;/);
  assert.match(server, /watchMandateCovers\(watchMandate,/);
  assert.match(server, /!callMandate && !watchMandate( && !offlineMandate)?\) \{/);
  assert.match(server, /configureSocialMoney\(\{ AUTH_TOKEN_SECRET, PORT, issueAuthToken: issueServiceToken \}\)/);
});

test("a priced video's file is served only to someone who may watch it", () => {
  assert.match(social, /if \(!access\.ok\) return res\.status\(402\)\.json\(\{ success: false, code: 'video_needs_payment'/);
  assert.match(social, /if \(format === 'video' && body\.pay && body\.pay\.mode && body\.pay\.mode !== 'free'\)/);
});

const payLib = readFileSync(new URL("../lib/socialPay.js", import.meta.url), "utf8");
test("a double tap on Buy pays once: every attempt at one purchase shares one payment key", () => {
  assert.match(payLib, /const key = `watch-once-\$\{String\(post\._id\)\}-\$\{String\(me\._id\)\}-\$\{bought\}`;/);
  assert.match(payLib, /idempotencyKey: w\.key \|\| /);
});
test("a payment that failed for a passing reason is tried again, not dropped", () => {
  assert.match(payLib, /if \(r === 'failed'\) \{/);
  assert.match(payLib, /if \(now && \(now\.tries \|\| 0\) < WATCH_PAY_TRIES\)/);
  assert.match(payLib, /outcome === 'failed' \? \{ \$inc: \{ tries: 1 \} \} : \{\}/);
});
