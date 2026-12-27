// tests/passport-stamps-browser.test.mjs
//
//   node --test tests/passport-stamps-browser.test.mjs
//
// "Where your money has been" on Personal Details, in a real browser, on
// the founder's phone width (360px). From his "check and test this part
// properly" (27 Dec 2026), with 50 stamps in 4 countries on screen:
//
//   1. The header broke in two on both sides — "WHERE YOUR MONEY / HAS
//      BEEN" and "50 STAMPS · 4 / COUNTRIES". Each half stays on one line
//      now; on a narrow phone the count moves under the label whole.
//   2. Country names: past ten letters a stamp printed initials or the ISO
//      code, so Saudi Arabia and South Africa were both "S.A.", the
//      Netherlands "NL", the Czech Republic "C.R.".
//   3. A stamp older than the hundred payments the phone holds could not
//      open its receipt, and sent the person to History, where it was not
//      either. The server now hands that one payment over by reference.
//   4. A failed payment abroad was stamped for the moment before the
//      server's list arrived (source check below).

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readSource } from "./harness.mjs";
import { ACCOUNTS, buildOnce, login, openPage, teardown } from "./browser-harness.mjs";

const T0 = Date.parse("2026-12-12T04:50:34Z");
function stampsFor(isos, n) {
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const iso = isos[i % isos.length];
    out.push({ referenceId: `REF-${1000 + i}`, iso, name: `Shop ${i}`, amount: 250 + i, currency: "INR", receivedAmount: 3 + i / 10, receivedCurrency: iso === "GB" ? "GBP" : "USD", at: new Date(T0 - i * 3.7 * 86400000 - i * 4111000).toISOString() });
  }
  return out;
}

// The payment behind stamp REF-1004 as the server's history route shapes a
// row: it is not in the page the phone loaded, only on the "server".
const OLDER = {
  id: "older-1004", referenceId: "REF-1004", direction: "sent", amount: 3.4, currency: "GBP", senderCurrency: "INR", debitAmount: 254, fxRate: 0.0094, status: "success", note: "",
  counterparty: { fullName: "Tom Whitfield", symbolId: ACCOUNTS.britain.symbolId, countryIso: "GB", currency: "GBP", fromSnapshot: true },
  cashbackRate: 0, cashback: 0, cashbackCredit: 0, shareReferenceId: null, cashbackDestination: null, receiptCode: "OLDREF1004", shareReceiptCode: null,
  createdAt: new Date(T0 - 4 * 3.7 * 86400000 - 4 * 4111000).toISOString(),
};

async function openPassport(options) {
  const opened = await openPage({ account: ACCOUNTS.india, viewport: { width: 360, height: 780 }, ...options });
  const { page } = opened;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, ACCOUNTS.india);
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: /^Personal Details$/i }).first().click({ force: true });
  await page.locator("[data-pd-passport]").waitFor({ state: "attached", timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.querySelector("[data-pd-passport]").scrollIntoView({ block: "center" }));
  await page.waitForTimeout(400);
  return opened;
}

const head = (page) => page.evaluate(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), text: el.innerText }; };
  const label = document.querySelector("[data-pd-passport-head] > span:first-of-type");
  return { label: box(label), count: box(document.querySelector("[data-pd-passport-count]")) };
});
const stampLabels = (page) => page.$$eval('[data-testid="identity-stamp"] [data-testid="passport-stamp"] svg[aria-label]', (els) => els.map((e) => e.getAttribute("aria-label")));

describe("the passport on Personal Details, 360px phone, 50 stamps in 4 countries", () => {
  let page; let errors;
  before(async () => {
    await buildOnce();
    const stamps = stampsFor(["US", "US", "US", "US", "GB", "AE", "SG"], 50);
    ({ page, errors } = await openPassport({ passport: { paymentsMade: 53, countries: 4, stamps, capped: false }, olderSent: [OLDER] }));
  });
  after(async () => { await teardown(); });

  test("each half of the header is one line, and the count reads the server's record", async () => {
    const h = await head(page);
    // One line of 10px type is about 12px tall; two lines was 24.
    assert.ok(h.label.h <= 15, `the label broke onto two lines (${h.label.h}px): ${h.label.text}`);
    assert.ok(h.count.h <= 15, `the count broke onto two lines (${h.count.h}px): ${h.count.text}`);
    assert.equal(h.count.text.replace(/\s+/g, " "), "50 STAMPS · 4 COUNTRIES");
  });

  test("the latest five, newest first, each with its country, date and time", async () => {
    const labels = await stampLabels(page);
    assert.equal(labels.length, 5);
    for (const l of labels) assert.match(l, /^[A-Z .-]+ \d{2} [A-Z]{3} \d{4} \d{2}:\d{2}:\d{2}$/, l);
    assert.equal(labels[0].split(" ")[0], "U.S.");
    assert.equal(labels[4].split(" ")[0], "U.K.");
    const when = labels.map((l) => { const [, d, m, y, t] = l.match(/(\d{2}) ([A-Z]{3}) (\d{4}) (\S+)$/); return Date.parse(`${d} ${m} ${y} ${t}`); });
    for (let i = 1; i < when.length; i += 1) assert.ok(when[i] < when[i - 1], `stamp ${i} is newer than the one before it`);
  });

  test("the eye says how many there are", async () => {
    assert.equal((await page.locator('[data-testid="passport-see-all"]').innerText()).trim(), "See all 50 stamps");
  });

  test("a stamp older than the phone's history still opens its receipt", async () => {
    await page.locator('[data-testid="passport-see-all"]').click({ force: true });
    await page.locator('[data-testid="passport-stamps-screen"]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    const stamp = page.locator('[data-stamp-index="4"]');
    await stamp.scrollIntoViewIfNeeded().catch(() => {});
    const b = await stamp.boundingBox();
    assert.ok(b, "stamp 5 is not on the screen");
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    const info = page.locator('[data-testid="passport-stamp-info"]');
    await info.waitFor({ timeout: 5000 });
    const text = (await info.innerText()).replace(/\s+/g, " ");
    assert.match(text, /United Kingdom/);
    assert.match(text, /You paid/);
    assert.match(text, /Time/);
    await page.locator('[data-testid="passport-open-receipt"]').click({ force: true });
    const ticket = page.locator('[data-testid="receipt-ticket"]');
    await ticket.waitFor({ state: "visible", timeout: 8000 });
    // On top of the stamps, not hidden behind them.
    const onTop = await page.evaluate(() => {
      const t = document.querySelector('[data-testid="receipt-ticket"]').getBoundingClientRect();
      const el = document.elementFromPoint(t.left + t.width / 2, t.top + Math.min(40, t.height / 2));
      return Boolean(el && el.closest('[data-testid="receipt-ticket"]'));
    });
    assert.ok(onTop, "the receipt opened underneath the stamps screen");
    assert.match((await ticket.innerText()).replace(/\s+/g, " "), /Tom Whitfield/);
  });

  test("nothing threw", () => { assert.deepEqual(errors, []); });
});

describe("long country names print whole, and no two countries print alike", () => {
  let page; let errors;
  before(async () => {
    await buildOnce();
    const stamps = stampsFor(["SA", "ZA", "NL", "CZ", "GW"], 5);
    ({ page, errors } = await openPassport({ passport: { paymentsMade: 5, countries: 5, stamps, capped: false } }));
  });
  after(async () => { await teardown(); });

  test("Saudi Arabia, South Africa, the Netherlands, Czechia, Guinea-Bissau", async () => {
    const names = (await stampLabels(page)).map((l) => l.replace(/ \d{2} [A-Z]{3} \d{4} .*$/, ""));
    assert.deepEqual(names, ["SAUDI ARABIA", "SOUTH AFRICA", "NETHERLANDS", "CZECHIA", "GUINEA-BISSAU"]);
  });

  test("every name fits inside its stamp", async () => {
    const widths = await page.$$eval('[data-testid="identity-stamp"] svg[aria-label]', (svgs) => svgs.map((svg) => {
      const name = [...svg.querySelectorAll("text")].find((t) => /[A-Z]{3}/.test(t.textContent) && t.textContent !== "GLOOBAL" && !/\d/.test(t.textContent));
      return { text: name && name.textContent, w: name ? Math.round(name.getBBox().width) : -1 };
    }));
    for (const { text, w } of widths) assert.ok(w > 0 && w <= 100, `"${text}" is ${w} units wide; the star's inner ring is 104`);
  });

  test("nothing threw", () => { assert.deepEqual(errors, []); });
});

describe("the edges: a wide phone, a capped record, no stamps at all", () => {
  after(async () => { await teardown(); });

  test("on a 412px phone the label and the count share one line", async () => {
    await buildOnce();
    const { page, context } = await openPassport({ viewport: { width: 412, height: 860 }, passport: { paymentsMade: 9, countries: 2, stamps: stampsFor(["US", "GB"], 9), capped: false } });
    const h = await head(page);
    // Same row: the two sit on one baseline in different faces, a pixel or
    // two apart at the top; a dropped count is a whole line (12px+) lower.
    assert.ok(Math.abs(h.label.top - h.count.top) <= 4, `the count dropped under the label on a phone that has room (${h.label.top} vs ${h.count.top})`);
    await context.close();
  });

  test("past the 2,000 payments the server reads, the count says so", async () => {
    const { page, context } = await openPassport({ passport: { paymentsMade: 2400, countries: 3, stamps: stampsFor(["US", "GB", "AE"], 12), capped: true } });
    assert.match((await head(page)).count.text, /^12\+ STAMPS · 3 COUNTRIES$/);
    await context.close();
  });

  test("no stamps: says so, and shows no eye", async () => {
    const { page, context } = await openPassport({ passport: { paymentsMade: 0, countries: 0, stamps: [], capped: false } });
    assert.equal((await head(page)).count.text, "NO STAMPS YET");
    assert.match(await page.locator("[data-pd-passport]").innerText(), /first stamp lands here/);
    assert.equal(await page.locator('[data-testid="passport-see-all"]').count(), 0);
    await context.close();
  });
});

describe("source: what a browser can't show here", () => {
  test("the phone's stand-in stamps skip payments that did not go through", () => {
    const src = readSource("frontend/features/identity/PersonalDetailsScreen.jsx");
    const set = src.match(/var PASSPORT_LOCAL_SKIP = new Set\(\[([^\]]+)\]\)/);
    assert.ok(set, "PASSPORT_LOCAL_SKIP is gone");
    for (const s of ["failed", "pending", "cancelled", "refunded", "reversed", "simulated"]) assert.match(set[1], new RegExp(`"${s}"`));
    assert.match(src, /!PASSPORT_LOCAL_SKIP\.has\(/);
  });

  test("the history route answers one payment by reference, the caller's own", () => {
    const src = readSource("server/server.js");
    const route = src.slice(src.indexOf("app.get('/api/transactions/:symbolId'"), src.indexOf("console.error('Transaction summary error:'"));
    assert.match(route, /requireSelf\('symbolId'\)/);
    assert.match(route, /if \(ref\) directionMatch\.referenceId = ref;/);
    assert.match(route, /\.limit\(ref \? 1 : 100\)/);
  });
});
