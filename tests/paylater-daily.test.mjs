// tests/paylater-daily.test.mjs
//
//   node --test tests/paylater-daily.test.mjs
//
// PayLater by the day (23 Nov 2026): using costs 1.5% a month counted by the
// day, holders share what was collected that day, and the limit is the
// person's own seeds. The arithmetic, without a database.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const m = require("../server/lib/paylaterMath.js");

describe("using is charged by the day", () => {
  test("₹1,000 in use: 3, 10, 15 and 30 days — the founder's table", () => {
    assert.equal(m.useFee(1000, 3), 1.5);
    assert.equal(m.useFee(1000, 10), 5);
    assert.equal(m.useFee(1000, 15), 7.5);
    assert.equal(m.useFee(1000, 30), 15);
  });
  test("the day it was taken counts; the same day is one day", () => {
    const t = new Date("2026-12-01T10:00:00Z");
    assert.equal(m.daysInUse(t, new Date("2026-12-01T18:00:00Z")), 1);
    assert.equal(m.daysInUse(t, new Date("2026-12-04T10:00:00Z")), 3);
    assert.equal(m.daysInUse(t, new Date("2026-12-04T10:00:01Z")), 4);
  });
  test("nothing in use costs nothing", () => { assert.equal(m.useFee(0, 30), 0); assert.equal(m.useFee(-5, 3), 0); });
});

describe("the limit is the person's own seeds", () => {
  test("1:1 today; the factor is there for milestones and capped", () => {
    assert.equal(m.limitFor(1000), 1000);
    assert.equal(m.limitFor(1000, 1.05), 1050);
    assert.equal(m.limitFor(1000, 0.5), 1000, "never below their own seeds");
    assert.equal(m.limitFor(1000, 9), 1200, "capped");
    assert.equal(m.availableFor(1000, 400), 600);
    assert.equal(m.availableFor(1000, 1400), 0);
  });
});

describe("a repayment pays the cost first, then what is in use", () => {
  test("full, partial, and more than is owed", () => {
    assert.deepEqual(m.applyRepayment({ outstanding: 1000, feeDue: 5, paying: 1005 }), { fee: 5, principal: 1000, used: 1005, feeLeft: 0, outstandingLeft: 0 });
    assert.deepEqual(m.applyRepayment({ outstanding: 1000, feeDue: 5, paying: 3 }), { fee: 3, principal: 0, used: 3, feeLeft: 2, outstandingLeft: 1000 });
    assert.deepEqual(m.applyRepayment({ outstanding: 1000, feeDue: 5, paying: 505 }), { fee: 5, principal: 500, used: 505, feeLeft: 0, outstandingLeft: 500 });
    assert.equal(m.applyRepayment({ outstanding: 1000, feeDue: 5, paying: 5000 }).used, 1005, "never takes more than is owed");
  });
});

describe("what is collected is split 1 : 0.25 : 0.25 and always adds up", () => {
  test("₹15 → 10, 2.50, 2.50", () => assert.deepEqual(m.splitCollected(15), { collected: 15, holders: 10, bank: 2.5, gloobal: 2.5 }));
  test("awkward amounts still add up to the paisa", () => {
    for (const c of [0.01, 0.02, 0.05, 1, 7.77, 100.01, 99999.99]) {
      const s = m.splitCollected(c);
      assert.equal(m.toMinor(s.holders + s.bank + s.gloobal), c, String(c));
      assert.ok(s.holders >= 0 && s.bank >= 0 && s.gloobal >= 0);
    }
  });
});

describe("holders share the day's collection in proportion to what they held", () => {
  test("the founder's day: ₹1,00,000 pool, 30% in use → ₹10 to holders, 14 paise per ₹1,000", () => {
    const collected = m.useFee(30000, 1);
    assert.equal(collected, 15);
    const { holders } = m.splitCollected(collected);
    const r = m.shareAmongHolders(holders, [{ id: "a", held: 1000 }, { id: "b", held: 69000 }]);
    assert.equal(r.shared, 10);
    assert.equal(r.shares.find((x) => x.id === "a").amount, 0.14);
    assert.equal(m.toMinor(r.shares.reduce((s, x) => s + x.amount, 0)), 10, "every paisa is given, none invented");
  });
  test("more use, more growth: 50% in use is 1% a month to holders", () => {
    const { holders } = m.splitCollected(m.useFee(50000, 30));
    assert.equal(m.toMinor(holders / 50000 * 100), 1);
  });
  test("thirds, a holder with nothing, and a day with nothing collected", () => {
    const r = m.shareAmongHolders(0.1, [{ id: "a", held: 1 }, { id: "b", held: 1 }, { id: "c", held: 1 }, { id: "d", held: 0 }]);
    assert.equal(m.toMinor(r.shares.reduce((s, x) => s + x.amount, 0)), 0.1);
    assert.ok(r.shares.every((x) => x.amount > 0 && x.id !== "d"));
    assert.deepEqual(m.shareAmongHolders(0, [{ id: "a", held: 5 }]).shares, []);
    assert.deepEqual(m.shareAmongHolders(5, []).shares, []);
  });
  test("how much of the pool is in use", () => { assert.equal(m.usedShare(30, 70), 0.3); assert.equal(m.usedShare(0, 0), 0); });
});

describe("the record milestones are read from", () => {
  test("early inside half the term, on time inside it, late after", () => {
    const o = new Date("2026-12-01T00:00:00Z");
    assert.equal(m.repaymentTiming(o, new Date("2026-12-10T00:00:00Z")), "early");
    assert.equal(m.repaymentTiming(o, new Date("2026-12-25T00:00:00Z")), "on_time");
    assert.equal(m.repaymentTiming(o, new Date("2027-01-05T00:00:00Z")), "late");
  });
});

describe("the server keeps the rule", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const server = src("server/server.js");
  test("PayLater is mounted, and seeds are not released from under what is in use", () => {
    assert.match(server, /require\('\.\/lib\/paylaterDaily'\)\.createPaylaterDaily\(/);
    assert.match(server, /paylater\.mount\(app\);/);
    assert.equal((server.match(/paylater\.inUseFor\(user\._id, null, session\)\) > 0\) return \{ paylaterInUse: true \}/g) || []).length, 2, "inside the claim and the settle writes");
    assert.equal((server.match(/code: 'paylater_in_use'/g) || []).length, 4);
  });
  test("the fixed 1% a month stops at a moment; growth after it is what was collected", () => {
    assert.match(server, /const FIXED_GROWTH_ENDS_AT = new Date\(process\.env\.PAYLATER_DAILY_FROM \|\| '2026-11-25T00:00:00\.000Z'\);/);
    assert.match(server, /const growsUntil = Math\.min\(Date\.now\(\), FIXED_GROWTH_ENDS_AT\.getTime\(\)\);/);
    const daily = src("server/lib/paylaterDaily.js");
    assert.doesNotMatch(daily, /recordDisbursement/, "growth is never paid from GLOOBAL's own account");
    assert.match(daily, /PlatformAccount\.forPurpose\('paylater_bank', currency, session\)/);
  });
  test("the factor is 1 for everybody, and cannot be set above the cap", () => {
    assert.match(src("server/models/User.js"), /paylaterFactor: \{\s*type: Number,\s*default: 1,\s*min: 1,\s*max: 1\.2\s*\}/);
  });
});

describe("the app reads PayLater from the server", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  test("the screen's limit and available are the server's once it answers", () => {
    const screen = src("frontend/features/paylater/PayLaterScreen.jsx");
    assert.match(screen, /const live = usePaylaterLive\(true\);/);
    assert.match(screen, /paylaterAvailable = Number\(live\.me\.available\) \|\| 0;/);
    assert.match(screen, /\{live\.me \? <PayLaterLiveCards live=\{live\} ccyCode=\{ccyCode\} \/> : <>/);
  });
  test("each tap makes its key once, so a retry never moves money twice", () => {
    const live = src("frontend/features/paylater/PayLaterLive.jsx");
    assert.match(live, /const r = await call\(generateRequestId\(\)\);/);
    assert.match(live, /window\.dispatchEvent\(new Event\("gloobal:balanceChanged"\)\)/);
    assert.match(live, /data-amount-pad="2"/, "amounts use the app's own pad");
  });
  test("the new calls do not take the name of one that already exists", () => {
    const api = src("backend/services/api/gloobalApi.js");
    const names = [...api.matchAll(/^  (?:async )?([A-Za-z_]\w*)\(/gm)].map((m) => m[1]);
    const twice = names.filter((n, i) => names.indexOf(n) !== i);
    assert.deepEqual(twice, [], "a second definition silently replaces the first");
    assert.match(api, /async getPaylater\(symbolId\)/);
    assert.match(api, /async getPaylaterDaily\(\)/);
  });
  test("it is in the build", () => assert.match(src("build_app.mjs"), /"features\/paylater\/PayLaterLive\.jsx",\s*"features\/paylater\/PayLaterScreen\.jsx"/));
});

test("checkout: choosing PayLater uses it on the server, in the payment itself", async () => {
  const fs = await import("node:fs");
  const server = fs.readFileSync(new URL("../server/server.js", import.meta.url), "utf8");
  const send = server.slice(server.indexOf("const senderBalanceBefore = accountBalanceOf(sender);") - 2500, server.indexOf("withMongoTransaction(performTransfer)") + 400);
  assert.match(send, /paylater\.useForPayment\(sender, debitAmount/);
  assert.match(send, /\/paylater\/i\.test\(cleanPayMethod\) && !rentMandate && !adMandate && !callMandate/);
  // Before the courtesy balance check, so PayLater's part counts toward it.
  assert.ok(send.indexOf("paylater.useForPayment") < send.indexOf("const senderBalanceBefore"));
  // Every way out before the money moves hands it back.
  const between = send.slice(send.indexOf("const senderBalanceBefore"));
  assert.equal((between.match(/return res\.status\(4\d\d\)/g) || []).length, (between.match(/await returnPaylaterPart\(\);\s*return res\.status/g) || []).length);
  assert.match(server, /catch \(transferError\) \{\s*\/\/[^\n]*\n\s*await returnPaylaterPart\(\);/);
  assert.match(server, /paylater\.linkUseToPayment\(paySplit\.useId, completedTransaction\.referenceId\)/);
  assert.match(server, /'GLOOBAL PayLater \+ GLOOBAL Bank'/);
  const sheet = fs.readFileSync(new URL("../frontend/screens/SendMoney/SendMoney.jsx", import.meta.url), "utf8");
  assert.match(sheet, /Covers part — the rest from GLOOBAL Bank/);
  assert.match(sheet, /GloobalApi\.getPaylaterDaily\(\)/);
});

test("the milestone scale: 1.00, then 1.05, then 1.10 — earned by paying back, kept Hooman Score, and lost by paying late", () => {
  const f = (timings, hoomanKept = true) => m.milestoneFactor({ timings, hoomanKept }).factor;
  assert.equal(f([]), 1);
  assert.equal(f(["on_time", "on_time"]), 1);
  assert.equal(f(["on_time", "early", "on_time"]), 1.05);
  assert.equal(f(["on_time", "early", "on_time"], false), 1, "Hooman Score not kept: no extra");
  assert.equal(m.milestoneFactor({ timings: [], hoomanKept: false }).needsHooman, true);
  const ten = ["early", "early", "early", "early", "early", "on_time", "on_time", "on_time", "on_time", "on_time"];
  assert.equal(f(ten), 1.1);
  assert.equal(f(["early", "early", "early", "early", "on_time", "on_time", "on_time", "on_time", "on_time", "on_time"]), 1.05, "10 paid back but only 4 early");
  assert.equal(f(["late", ...ten]), 1, "a late repayment brings it straight back");
  // Late long ago (outside the last 20) no longer counts against them.
  assert.equal(f([...ten, ...ten, "late"]), 1.1);
  // Handed back unused is not a repayment.
  assert.equal(f(["returned", "returned", "returned"]), 1);
  assert.ok(m.milestoneFactor({ timings: ten, hoomanKept: true }).factor <= m.MAX_FACTOR);
});

// (28 Nov) Paying back in parts must never cost more than paying back once.
test("a part-repayment does not start a new day", () => {
  const H = 3600e3, t0 = new Date("2026-11-30T04:00:00Z");
  const at = (h) => new Date(t0.getTime() + h * H);
  // What a run of repayments costs, the way lib/paylaterDaily.js applies them.
  const cost = (steps) => {
    let out = 1000, through = t0, carried = 0, total = 0;
    for (const [h, pay] of steps) {
      const due = m.toMinor(carried + m.useFee(out, m.daysToCharge(through, at(h))));
      const r = m.applyRepayment({ outstanding: out, feeDue: due, paying: pay == null ? out + due : pay });
      total = m.toMinor(total + r.fee); out = r.outstandingLeft; carried = r.feeLeft;
      through = m.paidThroughAfter(through, at(h));
    }
    assert.equal(out, 0);
    return total;
  };
  assert.equal(cost([[8, null]]), 0.5, "all at once, the same day");
  assert.equal(cost([[4, 500], [8, null]]), 0.5, "in two halves the same day: was 0.75");
  assert.equal(cost([[2, 250], [4, 250], [6, 250], [8, null]]), 0.5, "in four parts: was 1.26");
  assert.equal(cost([[120, null]]), 2.5, "five days, once");
  // Half on day 3.5 (four days on 1,000), the rest on day 5 (one more day on what is left).
  assert.equal(cost([[84, 500], [120, null]]), 2.25);
  assert.ok(cost([[84, 500], [120, null]]) <= cost([[120, null]]), "paying part early never costs more");
  // The pieces themselves.
  assert.equal(m.daysToCharge(t0, at(0)), 1, "the moment of taking is day one");
  assert.equal(m.daysToCharge(t0, at(1)), 1);
  assert.equal(m.daysToCharge(at(24), at(8)), 0, "the day already paid for is still running");
  assert.equal(m.daysToCharge(at(24), at(25)), 1);
  assert.equal(m.paidThroughAfter(t0, at(8)).getTime(), at(24).getTime());
  assert.equal(m.paidThroughAfter(at(24), at(8)).getTime(), at(24).getTime(), "nothing charged, nothing moved");
});
