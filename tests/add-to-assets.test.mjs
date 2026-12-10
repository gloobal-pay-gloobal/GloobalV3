// tests/add-to-assets.test.mjs
//
// Add to Assets on My Assets (frontend/features/assets/AddedAssets.jsx),
// walked in a real browser against a fake of server lib/addedAssets.js.
//
//   - switched off with nothing added: My Assets looks exactly as before;
//   - switched on: Add money → amount → PIN → the server is asked once, with
//     the PIN, and the card splits into "From Creator Shares" and "Added by you";
//   - Take out offers only what is not backing PayLater;
//   - switched off WITH money added: Take out is still there, Add money is not.
//
//   SHOTS=<dir> node --test tests/add-to-assets.test.mjs   (also saves screenshots)
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openPage, login, ACCOUNTS, teardown, API_ORIGIN, padFill } from "./browser-harness.mjs";

after(teardown);
const SHOTS = process.env.SHOTS || "";
const A = ACCOUNTS.india;
const seeds = [
  { id: "s1", amountPaid: 8000, cashbackRate: 0.05, yearsAccrued: 0, plantedAt: "2026-12-02T10:00:00Z", business: "Sharma Groceries" },
  { id: "s2", amountPaid: 6000, cashbackRate: 0.05, yearsAccrued: 0, plantedAt: "2026-11-28T10:00:00Z", business: "City Pharmacy" },
  { id: "s3", amountPaid: 10000, cashbackRate: 0.03, yearsAccrued: 0, plantedAt: "2026-11-20T10:00:00Z", business: "Asha Tailors" },
];

async function world({ enabled, added = 0, inUse = 0 }) {
  const { page, context } = await openPage({ account: A, deviceScaleFactor: SHOTS ? 2 : undefined, permissions: ["geolocation"], geolocation: { latitude: 19.076, longitude: 72.8777 } });
  const state = { enabled, added, inUse, calls: [] };
  const view = () => {
    const seedLimit = 1000;
    const free = Math.max(0, state.added - Math.max(0, state.inUse - seedLimit));
    return { success: true, enabled: state.enabled, countsForLimit: true, poolShare: true, bankName: null, currency: "INR", added: state.added, withdrawable: free, seeds: 1000, inUse: state.inUse, limit: seedLimit + state.added, earnedFromPool: state.added > 0 ? 12.4 : 0, bankInterest: null, pool: { days: 30, paid: 0.009 } };
  };
  await context.route(`${API_ORIGIN}/api/assets/**`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ seeds, totalCashbackEarned: 1000, totalClaimable: 1000 }) }));
  await context.route(`${API_ORIGIN}/api/assets-added/**`, async (r) => {
    const url = new URL(r.request().url());
    const body = r.request().postDataJSON ? (() => { try { return r.request().postDataJSON(); } catch { return null; } })() : null;
    if (url.pathname.endsWith("/me")) return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(view()) });
    state.calls.push({ path: url.pathname, body });
    if (url.pathname.endsWith("/add")) {
      if (!state.enabled) return r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ success: false, code: "not_open", message: "Add to Assets is not open yet." }) });
      state.added += body.amount;
      return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ...view(), amount: body.amount, replay: false }) });
    }
    if (url.pathname.endsWith("/take-out")) {
      state.added -= body.amount;
      return r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ...view(), amount: body.amount, replay: false }) });
    }
    return r.fulfill({ status: 404, body: "{}" });
  });
  await login(page, A);
  await page.waitForTimeout(1500);
  return { page, context, state };
}

async function openAssets(page) {
  await page.mouse.click(161, 804); // the Accounts tab
  await page.getByText("My Assets", { exact: true }).first().click();
  await page.getByTestId("assets-settle").waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
}
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
async function enterPin(page) {
  const pad = page.getByTestId("pay-pin");
  await pad.waitFor({ timeout: 10000 });
  for (const d of A.pin) await pad.getByRole("button", { name: `Digit ${d}`, exact: true }).click();
}

test("switched off with nothing added: My Assets is unchanged", async () => {
  const { page, context } = await world({ enabled: false });
  await openAssets(page);
  for (const id of ["assets-add-money", "assets-take-out", "assets-add-hint", "assets-split", "assets-added-section", "assets-pool-paid"]) {
    assert.equal(await page.getByTestId(id).count(), 0, `${id} shows while switched off`);
  }
  await context.close();
});

test("switched on: add ₹4,000 with the PIN, then the card splits", async () => {
  const { page, context, state } = await world({ enabled: true });
  await openAssets(page);
  await page.getByTestId("assets-add-hint").waitFor();
  assert.match(await page.getByTestId("assets-pool-paid").innerText(), /Pool paid last 30 days: 0\.90%/);
  await shot(page, "01-assets-before");
  await page.getByTestId("assets-add-money").click();
  await padFill(page, page.getByTestId("assets-added-amount"), "4000");
  assert.match(await page.getByTestId("assets-added-sheet").innerText(), /PayLater limit becomes 5,000\.00/);
  await shot(page, "02-add-sheet");
  await page.getByTestId("assets-added-confirm").click();
  await enterPin(page);
  await page.getByTestId("assets-added-done").waitFor({ timeout: 10000 });
  await shot(page, "03-added");
  assert.equal(state.calls.length, 1);
  assert.equal(state.calls[0].body.amount, 4000);
  assert.equal(state.calls[0].body.pin, A.pin);
  assert.ok(state.calls[0].body.idempotencyKey);
  await page.getByTestId("assets-added-done-ok").click();
  const split = await page.getByTestId("assets-split").innerText();
  assert.match(split, /From Creator Shares[\s\S]*1,000\.00[\s\S]*Added by you[\s\S]*4,000\.00/);
  assert.match(await page.getByTestId("assets-added-interest").innerText(), /Once the bank is connected/);
  assert.equal(await page.getByTestId("assets-add-hint").count(), 0);
  await shot(page, "04-assets-after");
  await context.close();
});

test("take out offers only what is not backing PayLater", async () => {
  // ₹4,000 added; ₹1,500 PayLater in use against a ₹1,000 seed limit: ₹500 backs it.
  const { page, context, state } = await world({ enabled: true, added: 4000, inUse: 1500 });
  await openAssets(page);
  assert.match(await page.getByTestId("assets-added-backing").innerText(), /500\.00/);
  await page.getByTestId("assets-take-out").click();
  const sheet = page.getByTestId("assets-added-sheet");
  assert.equal(await page.getByTestId("assets-added-amount").inputValue(), "3500");
  assert.match(await sheet.innerText(), /up to 3,500\.00/);
  await padFill(page, page.getByTestId("assets-added-amount"), "3600");
  assert.equal(await page.getByTestId("assets-added-confirm").isDisabled(), true, "more than is free can be confirmed");
  await sheet.getByRole("button", { name: "All", exact: true }).click();
  await shot(page, "05-take-out-sheet");
  await page.getByTestId("assets-added-confirm").click();
  await enterPin(page);
  await page.getByTestId("assets-added-done").waitFor({ timeout: 10000 });
  assert.equal(state.calls[0].path, "/api/assets-added/take-out");
  assert.equal(state.calls[0].body.amount, 3500);
  await context.close();
});

test("switched off with money added: Take out stays, Add money goes", async () => {
  const { page, context } = await world({ enabled: false, added: 4000 });
  await openAssets(page);
  assert.equal(await page.getByTestId("assets-take-out").count(), 1);
  assert.equal(await page.getByTestId("assets-add-money").count(), 0);
  assert.equal(await page.getByTestId("assets-add-hint").count(), 0);
  await context.close();
});
