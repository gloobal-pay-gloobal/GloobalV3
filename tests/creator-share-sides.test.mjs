// tests/creator-share-sides.test.mjs — Creator Share for each side (Update 84).
//
// One feature, Creator Share, with two settings: the Hooman side (paid by
// GLOOBAL ID, number or personal QR) and the Creator side (paid at the shop's
// creator name). On the real screens:
//
//   1. Settings: an account from before the split (no hooman rate saved, 3%
//      shop share) sees the one-time note, sets personal to 0% in one tap,
//      and the two settings read Hooman side 0.00% / Creator side 3.00%.
//   2. Paying: Ravi keeps his personal side at 0% and his shop at 4%. Paid
//      as a person, the Send screen says he shares nothing and the receipt
//      offers no share. Paid at his shop, the dot says he shares, and the
//      revealed share is 4.00%.
//
// Source checks for the pieces sit at the end. SHOT=<dir> saves screenshots.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNTS, ROOT_DIR, buildOnce, login, openPage, teardown, padFill } from "./browser-harness.mjs";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

const SHOT = process.env.SHOT || "";

async function tap(locator) {
  await locator.waitFor({ timeout: 20000 });
  await locator.evaluate((node) => node.click());
}

async function pinIfAsked(page, account) {
  await page.waitForTimeout(1200);
  const biometric = page.getByLabel("Verify with fingerprint and Face ID", { exact: true });
  if (await biometric.count()) {
    await tap(biometric.first());
    await page.waitForTimeout(1200);
  }
  if (await page.getByLabel("Digit 1", { exact: true }).count()) {
    for (const d of account.pin) await tap(page.getByLabel(`Digit ${d}`, { exact: true }));
    await page.waitForTimeout(600);
    const submit = page.getByLabel("Log in", { exact: true });
    if (await submit.count()) await tap(submit.last()).catch(() => {});
  }
}

const accountsWith = (changes) => {
  const out = {};
  for (const [k, v] of Object.entries(ACCOUNTS)) out[k] = Object.assign({}, v, changes[k] || {});
  return out;
};

const where = { permissions: ["geolocation"], geolocation: { latitude: 19.076, longitude: 72.8777 }, ...(SHOT ? { deviceScaleFactor: 2 } : {}) };

test("settings: two sides, and the one-time note sets personal to 0% in one tap", async () => {
  const accounts = accountsWith({ india: { cashbackRate: 0.03, hoomanShareNotice: true } });
  const { page, context, api } = await openPage({ account: accounts.india, accounts, ...where });
  try {
    await login(page, accounts.india);
    await tap(page.getByRole("button", { name: "Receive", exact: true }).first());
    const badge = page.getByRole("button", { name: /^My Share, currently/ });
    await badge.waitFor({ timeout: 20000 });
    // Before the note is answered, the personal side still reads as 3%.
    assert.match(await badge.getAttribute("aria-label"), /currently 3%/);
    await tap(badge);

    const note = page.getByTestId("hooman-share-notice");
    await note.waitFor({ timeout: 20000 });
    assert.match(await note.innerText(), /Your personal side now has its own share/);
    const tabs = page.getByTestId("share-sides");
    assert.match(await tabs.innerText(), /Hooman side\s*3\.00%[\s\S]*Creator side\s*3\.00%/);
    if (SHOT) await page.screenshot({ path: join(SHOT, "creator-share-sides-note.png") });

    await tap(note.getByRole("button", { name: "Set personal to 0%" }));
    await pinIfAsked(page, accounts.india);
    await note.waitFor({ state: "detached", timeout: 20000 });
    await page.waitForFunction(() => /Hooman side\s*0\.00%/.test(document.querySelector('[data-testid="share-sides"]')?.innerText || ""), null, { timeout: 15000 });
    assert.match(await tabs.innerText(), /Hooman side\s*0\.00%[\s\S]*Creator side\s*3\.00%/);
    const calls = api.state.shareRateCalls || [];
    assert.deepEqual(calls.at(-1), { symbolId: accounts.india.symbolId, side: "hooman", rate: 0 });

    // The Creator side keeps its own rate, and the sheet edits that one.
    await tap(tabs.locator('[data-share-side="creator"]'));
    await page.waitForTimeout(400);
    assert.match(await page.getByText(/of every payment your shop receives/).innerText(), /shop/);
    assert.equal(await page.getByRole("slider").first().inputValue(), "3");
    if (SHOT) await page.screenshot({ path: join(SHOT, "creator-share-sides-settings.png") });
    await tap(tabs.locator('[data-share-side="hooman"]'));
    await page.waitForTimeout(400);
    assert.equal(await page.getByRole("slider").first().inputValue(), "0");
    assert.ok(await page.getByText(/of every payment you receive personally/).count());
  } finally {
    await context.close();
  }
});

async function sendFromScreen(page, account, amount) {
  const field = page.getByLabel(/^Amount the receiver gets, in their own currency/);
  await field.waitFor({ timeout: 25000 });
  await padFill(page, field, String(amount));
  await page.waitForTimeout(700);
}

async function confirmAndPay(page, account) {
  await page.getByRole("button", { name: /^(Send|Simulate)\s/ }).last().click({ force: true });
  const sheet = page.getByRole("dialog", { name: "Choose how to pay" });
  await sheet.waitFor({ timeout: 20000 });
  await tap(sheet.getByRole("button", { name: /Bank$/i }).first());
  await page.getByLabel("Digit 1", { exact: true }).waitFor({ timeout: 25000 });
  for (const d of account.pin) await tap(page.getByLabel(`Digit ${d}`, { exact: true }));
  await pinIfAsked(page, account);
  await page.getByTestId("receipt-counterparty").waitFor({ timeout: 45000 });
}

async function scratch(page) {
  const box = await page.getByTestId("unlock-scratch").boundingBox();
  await page.mouse.move(box.x + 5, box.y + 10);
  await page.mouse.down();
  for (let row = 10; row < box.height; row += 26) {
    await page.mouse.move(box.x + box.width - 5, box.y + row, { steps: 8 });
    await page.mouse.move(box.x + 5, box.y + row + 13, { steps: 8 });
  }
  await page.mouse.up();
}

test("paying: the person's side shares 0%, the shop's side shares 4%", async () => {
  const accounts = accountsWith({ india2: { cashbackRate: 0.04, hoomanShareRate: 0 } });
  const A = accounts.india;
  const B = accounts.india2;
  const { page, context, api } = await openPage({ account: A, accounts, ...where });
  try {
    await login(page, A);

    // 1. As a person — by GLOOBAL ID.
    await page.getByLabel("Send", { exact: true }).click({ force: true });
    await page.getByLabel("Symbol −", { exact: true }).waitFor({ timeout: 25000 });
    for (const s of B.symbolId) await page.getByLabel(`Symbol ${s}`, { exact: true }).click({ force: true });
    await page.getByRole("button", { name: "Search", exact: true }).click({ force: true });
    await sendFromScreen(page, A, 100);
    const dot = page.locator("[data-shares]").first();
    assert.equal(await dot.getAttribute("data-shares"), "no", "Ravi's personal side shares nothing");
    if (SHOT) await page.screenshot({ path: join(SHOT, "creator-share-sides-pay-hooman.png") });
    await confirmAndPay(page, A);
    const sentPersonal = api.calls.filter((c) => c.path === "/api/transactions/send").at(-1);
    assert.notEqual(sentPersonal.body.toCreator, true);
    assert.equal(await page.getByTestId("receipt-reveal-share").count(), 0, "no share to reveal at 0%");

    // 2. At his shop — the creator name.
    const back = page.getByRole("dialog", { name: "Transaction receipt" }).getByRole("button", { name: /^Back$/i });
    if (await back.count()) await tap(back.first());
    await page.waitForTimeout(800);
    await page.evaluate((creator) => window.dispatchEvent(new CustomEvent("gloobal:payAgainCreator", { detail: { creator } })), {
      symbolId: B.symbolId, handle: "ravi.shop", handleFirst: "ravi", handleLast: "shop", countryIso: "IN", cashbackRate: 0.04
    });
    await sendFromScreen(page, A, 100);
    const dot2 = page.locator("[data-shares]").first();
    assert.equal(await dot2.getAttribute("data-shares"), "yes", "Ravi's shop shares");
    if (SHOT) await page.screenshot({ path: join(SHOT, "creator-share-sides-pay-creator.png") });
    await confirmAndPay(page, A);
    const sentShop = api.calls.filter((c) => c.path === "/api/transactions/send").at(-1);
    assert.equal(sentShop.body.toCreator, true);
    await tap(page.getByTestId("receipt-reveal-share"));
    await page.getByTestId("unlock-question").waitFor({ timeout: 15000 });
    await page.getByTestId("unlock-question").locator("button[aria-pressed]").first().click();
    await page.getByTestId("unlock-face-coupon").waitFor({ timeout: 15000 }).catch(() => {});
    await page.getByTestId("unlock-scratch").waitFor({ timeout: 15000 });
    await scratch(page);
    await page.getByTestId("unlock-rate").waitFor({ timeout: 15000 });
    assert.equal(await page.getByTestId("unlock-rate").innerText(), "4.00% of what you paid");
    if (SHOT) await page.screenshot({ path: join(SHOT, "creator-share-sides-revealed.png") });
  } finally {
    await context.close();
  }
});

test("source: the pieces are wired", () => {
  const dash = readFileSync(join(ROOT_DIR, "frontend/screens/Dashboard/Dashboard.jsx"), "utf8");
  const sides = readFileSync(join(ROOT_DIR, "frontend/features/creator/shareSides.jsx"), "utf8");
  const api = readFileSync(join(ROOT_DIR, "backend/services/api/gloobalApi.js"), "utf8");
  const app = readFileSync(join(ROOT_DIR, "frontend/App.jsx"), "utf8");
  const build = readFileSync(join(ROOT_DIR, "build_app.mjs"), "utf8");
  assert.match(build, /"features\/creator\/shareSides\.jsx",/);
  assert.match(sides, /label: "Hooman side"/);
  assert.match(sides, /label: "Creator side"/);
  assert.match(sides, /Set personal to 0%/);
  assert.match(dash, /GloobalApi\.setCreatorCashbackRate\(symbolId, myShareRate \/ 100, side\)/);
  assert.match(dash, /GloobalApi\.setCreatorCashbackRate\(symbolId, 0, "hooman"\)/);
  // The personal Receive badge shows the hooman side; the shop setup the creator side.
  assert.match(dash, /My Share, currently \$\{myShareRateText\(myShareRates\.hooman\)\}%/);
  assert.match(dash, /shareRate=\{myShareRates\.creator\}/);
  assert.match(api, /if \(side === "hooman" \|\| side === "creator"\) body\.side = side;/);
  assert.match(api, /"\/api\/creator\/share-notice"/);
  // A shop payment carries the creator side's rate to the Send screen.
  assert.match(app, /shareRate: Number\.isFinite\(Number\(creator\.cashbackRate\)\) && creator\.cashbackRate !== null/);
});
