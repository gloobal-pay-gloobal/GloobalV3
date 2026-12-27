// tests/people-sheet-browser.test.mjs
//
//   node --test tests/people-sheet-browser.test.mjs
//
// The people list behind Send's contacts icon (27 Dec 2026). The founder,
// looking at Android's own "Select a contact" sheet: every phone draws it
// differently — make our own, a list of names and numbers, with Pay for
// people on GLOOBAL and Share for the rest.
//
// A website can never read the address book; the phone's picker hands over
// only what is ticked, and only on Android. So the picker is one way of
// ADDING to our list, and the list is ours: people you've paid, contacts on
// GLOOBAL (Pay), contacts not yet (Invite), and any number typed in.
//
// The phone's picker is faked here (headless Chromium has none) with the
// same shape Chrome returns: [{ name: [...], tel: [...] }].

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readSource } from "./harness.mjs";
import { ACCOUNTS, buildOnce, login, openPage, teardown } from "./browser-harness.mjs";

const CONTACTS = [
  { name: ["Ravi Menon"], tel: ["+91 90000 00005"] },
  { name: ["Priya Sharma"], tel: ["+91 98110 24567", "011 2345 6789"] },
  { name: ["Kenji Tokyo"], tel: ["+81 90000 00002"] },
  { name: ["Rahul Verma"], tel: ["98290 11223"] },
  { name: ["Ambulance"], tel: ["102"] },
  { name: ["Meera Iyer"], tel: ["+91 99620 55841"] },
  { name: ["Tom Whitfield"], tel: ["+44 9000 000003"] },
  { name: ["Arjun Kapoor"], tel: ["+91 70142 88310"] },
  { name: ["Dana Brooks"], tel: ["+1 900 000 0006"] },
  { name: ["Neha Gupta"], tel: ["09414 667788"] },
  { name: ["Vikram Singh"], tel: ["+91 80031 45526"] },
];
const pickerScript = (contacts, { share = "ok" } = {}) => `(() => {
  window.__shared = [];
  ${contacts ? `window.ContactsManager = function ContactsManager() {};
  Object.defineProperty(navigator, "contacts", { configurable: true, value: { select: async () => ${JSON.stringify(contacts)}, getProperties: async () => ["name", "tel"] } });` : ""}
  Object.defineProperty(navigator, "share", { configurable: true, value: async (d) => {
    ${share === "cancel" ? 'const e = new Error("cancelled"); e.name = "AbortError"; throw e;' : "window.__shared.push(d);"}
  } });
})();`;

const DAY = 86400000;
async function openSend(extra = {}) {
  const now = Date.now();
  const opened = await openPage({
    account: ACCOUNTS.india,
    viewport: { width: 360, height: 780 },
    ledger: [
      { from: ACCOUNTS.india, to: ACCOUNTS.india2, amount: 450, createdAt: now - 1 * DAY },
      { from: ACCOUNTS.india, to: ACCOUNTS.japan, amount: 1200, createdAt: now - 3 * DAY },
      { from: ACCOUNTS.india, to: ACCOUNTS.britain, amount: 800, createdAt: now - 6 * DAY },
      { from: ACCOUNTS.india, to: ACCOUNTS.india2, amount: 90, createdAt: now - 8 * DAY },
    ],
    ...extra,
  });
  await login(opened.page, ACCOUNTS.india);
  await opened.page.waitForTimeout(1200);
  await opened.page.getByRole("button", { name: /^Send$/ }).first().click({ force: true });
  await opened.page.getByRole("button", { name: "Choose from contacts" }).waitFor({ timeout: 15000 });
  return opened;
}
async function openPeople(page) {
  await page.getByRole("button", { name: "Choose from contacts" }).click({ force: true });
  await page.locator('[data-testid="people-sheet"]').waitFor({ timeout: 8000 });
  await page.waitForTimeout(300);
}
const rows = (page) => page.$$eval('[data-testid="people-row"]', (els) => els.map((e) => ({
  member: e.dataset.member === "1",
  // Name, number, button: not the avatar's initial or its flag.
  text: [e.querySelector("[data-people-name]"), e.querySelector("[data-people-number]"), e.querySelector("button")].map((x) => (x ? x.innerText : "")).join(" ").replace(/\s+/g, " ").trim(),
})));
const checkCalls = (api) => api.calls.filter((c) => c.path === "/api/contacts/check");

describe("Send's contacts icon opens our own list (Android, with the phone's picker)", () => {
  let page; let errors; let api; let context;
  before(async () => {
    await buildOnce();
    ({ page, errors, api, context } = await openSend({ initScript: pickerScript(CONTACTS) }));
    await openPeople(page);
  });
  after(async () => { await teardown(); });

  test("before any contact is added: people you've paid, newest first, once each", async () => {
    const recent = await page.locator('[data-testid="people-recent"] button').evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
    assert.deepEqual(recent, ["Pay Ravi Menon", "Pay Kenji Sato", "Pay Tom Whitfield"]);
    assert.equal((await rows(page)).length, 0);
  });

  test("ticked contacts land in two groups: on GLOOBAL with Pay, the rest with Invite", async () => {
    await page.locator('[data-testid="people-add-from-phone"]').click({ force: true });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="people-row"][data-member="1"]').length === 4, null, { timeout: 8000 });
    const list = await rows(page);
    // Eleven ticked; Ambulance (102) is no one's mobile.
    assert.equal(list.length, 10);
    assert.deepEqual(list.filter((r) => r.member).map((r) => r.text.split(" +")[0]), ["Dana Brooks", "Kenji Tokyo", "Ravi Menon", "Tom Whitfield"]);
    assert.equal(list.filter((r) => !r.member).length, 6);
    assert.ok(!list.some((r) => /Ambulance/.test(r.text)));
    assert.equal(await page.locator('[data-testid="people-pay"]').count(), 4);
    assert.equal(await page.locator('[data-testid="people-invite"]').count(), 6);
    assert.match(await page.locator('[data-testid="people-sheet"]').innerText(), /4 on GLOOBAL · 10 contacts/);
  });

  test("numbers read the same whatever way they were saved", async () => {
    const text = (await rows(page)).map((r) => r.text).join(" | ");
    assert.match(text, /Rahul Verma \+91 98290 11223/, "saved without +91");
    assert.match(text, /Neha Gupta \+91 94146 67788/, "saved with a leading 0");
    assert.match(text, /Priya Sharma \+91 98110 24567 · \+1/, "two numbers");
  });

  test("only numbers go to the server, never names", () => {
    const calls = checkCalls(api);
    assert.ok(calls.length >= 1);
    for (const c of calls) {
      assert.deepEqual(Object.keys(c.body), ["numbers"]);
      for (const n of c.body.numbers) assert.match(n, /^\+\d{8,15}$/);
    }
  });

  test("search by name, and a typed number is checked as it is typed", async () => {
    const search = page.locator('[data-testid="people-search"]');
    await search.fill("pri");
    await page.waitForTimeout(300);
    assert.deepEqual((await rows(page)).map((r) => r.text.split(" +")[0]), ["Priya Sharma"]);
    await search.fill("98765 43210");
    await page.waitForFunction(() => /Not on GLOOBAL yet/.test(document.querySelector('[data-testid="people-sheet"]').innerText), null, { timeout: 5000 });
    assert.equal(await page.locator('[data-testid="people-invite"]').count(), 1);
    // On GLOOBAL but not in the list: Maria Santos, +63.
    await search.fill("+63 917 000 0008");
    await page.waitForFunction(() => /On GLOOBAL ·/.test(document.querySelector('[data-testid="people-sheet"]').innerText), null, { timeout: 5000 });
    assert.match((await rows(page))[0].text, /^Maria Santos On GLOOBAL · \+63 917 000 000 8 Pay$|^Maria Santos On GLOOBAL · \+63 \d/);
    // Already in the list: its own row, not a second one.
    await search.fill("90000 00005");
    await page.waitForTimeout(800);
    assert.deepEqual((await rows(page)).map((r) => r.text), ["Ravi Menon +91 90000 00005 Pay"]);
    await search.fill("");
    await page.waitForTimeout(200);
  });

  test("Invite shares a link with this account's referral, then says Invited", async () => {
    const btn = page.getByRole("button", { name: "Invite Arjun Kapoor to GLOOBAL" });
    await btn.click({ force: true });
    await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 5000 });
    const shared = await page.evaluate(() => window.__shared[0]);
    assert.match(shared.text, /^Arjun, I pay on GLOOBAL/);
    assert.ok(shared.text.includes(`/r/${encodeURIComponent(ACCOUNTS.india.symbolId)}`), `no referral link: ${shared.text}`);
    assert.equal((await btn.innerText()).trim(), "Invited");
  });

  test("kept on this phone: back on Send later, the list is there without picking or asking again", async () => {
    const before = checkCalls(api).length;
    await page.reload();
    await page.waitForSelector("#root *", { timeout: 15000 });
    await login(page, ACCOUNTS.india);
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /^Send$/ }).first().click({ force: true });
    await openPeople(page);
    const list = await rows(page);
    assert.equal(list.length, 10);
    assert.equal(list.filter((r) => r.member).length, 4);
    assert.equal((await page.getByRole("button", { name: "Invite Arjun Kapoor to GLOOBAL" }).innerText()).trim(), "Invited");
    assert.equal(checkCalls(api).length, before, "asked the server again inside a day");
  });

  test("Pay opens the amount screen with that person", async () => {
    await page.getByRole("button", { name: "Pay Kenji Tokyo" }).click({ force: true });
    await page.locator('[data-testid="people-sheet"]').waitFor({ state: "detached", timeout: 5000 });
    await page.waitForFunction(() => /Kenji Sato/.test(document.body.innerText), null, { timeout: 8000 });
  });

  test("nothing threw", () => { assert.deepEqual(errors, []); });
});

describe("a phone with no picker (iPhone), and a share sheet backed out of", () => {
  after(async () => { await teardown(); });

  test("the add row says the browser can't open contacts; recent people and typing still work", async () => {
    await buildOnce();
    const { page, context } = await openSend({ initScript: pickerScript(null, { share: "cancel" }) });
    await openPeople(page);
    const add = page.locator('[data-testid="people-add-from-phone"]');
    assert.equal(await add.isDisabled(), true);
    assert.match(await add.innerText(), /This browser can't open contacts/);
    assert.equal(await page.locator('[data-testid="people-recent"] button').count(), 3);
    await page.locator('[data-testid="people-search"]').fill("98765 43210");
    const invite = page.locator('[data-testid="people-invite"]');
    await invite.waitFor({ timeout: 5000 });
    await invite.click({ force: true });
    await page.waitForTimeout(500);
    assert.equal((await invite.innerText()).trim(), "Invite", "backing out of the share sheet marked them invited");
    await context.close();
  });
});

describe("source: the server's check", () => {
  const src = readSource("server/server.js");
  const route = src.slice(src.indexOf("app.post('/api/contacts/check'"), src.indexOf("// One answer for every way of not finding them"));

  test("signed in, rate limited, fifty a request, a daily cap", () => {
    assert.match(route, /lookupLimit, requireAuth/);
    assert.match(route, /\.slice\(0, 50\)/);
    assert.match(route, /CONTACT_CHECK_DAILY/);
    assert.match(src, /const CONTACT_CHECK_DAILY = \d+;/);
  });

  test("keeps nothing and answers only for numbers on GLOOBAL, never the caller", () => {
    assert.doesNotMatch(route, /\.create\(|\.save\(|insertOne|updateOne|console\.log/);
    assert.match(route, /String\(u\._id\) !== me/);
    assert.match(route, /mobileNumber: \{ \$in: numbers \}/);
  });
});
