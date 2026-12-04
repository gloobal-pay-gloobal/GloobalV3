// tests/passkey-row.test.mjs
//
// Profile → Security shows whether fingerprint / Face ID is on for the
// account, and takes it off with the PIN (audit S2, 3 Dec 2026). Payments
// that were confirmed with the phone go back to the PIN.
//
//   node --test tests/passkey-row.test.mjs
//   SHOT=/some/folder node --test tests/passkey-row.test.mjs   (pictures)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, teardown, login, ACCOUNTS, API_ORIGIN } from "./browser-harness.mjs";

const A = ACCOUNTS.india;
const SHOT = process.env.SHOT || "";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

async function tap(locator) {
  await locator.waitFor({ timeout: 20000 });
  await locator.evaluate((node) => node.click());
}

async function openSecurity({ has, removeAnswer }) {
  const opened = await openPage({ account: A, deviceScaleFactor: SHOT ? 2 : 1 });
  const { context, page } = opened;
  const calls = [];
  let on = has;
  // Added after the harness's own routes, so these answer first.
  await context.route(`${API_ORIGIN}/api/passkey/**`, async (route) => {
    const url = new URL(route.request().url());
    const body = route.request().postDataJSON ? route.request().postDataJSON() : null;
    calls.push({ path: url.pathname, body });
    if (url.pathname === "/api/passkey/status") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ hasPasskey: on, passkeys: on ? [{ deviceType: "multiDevice", backedUp: true, addedAt: "2026-11-20T10:00:00.000Z" }] : [] }) });
    }
    if (url.pathname === "/api/passkey/remove") {
      const answer = removeAnswer(body);
      if (answer.status === 200) on = false;
      return route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
    }
    return route.fallback();
  });
  await login(page, A);
  await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
  await page.getByRole("button", { name: "Security", exact: true }).click({ force: true });
  await page.getByTestId("security-passkey").waitFor({ timeout: 15000 });
  return { ...opened, calls };
}

const lineText = (page) => page.getByTestId("security-passkey-line").innerText();

test("fingerprint / Face ID on: the row says so, and Remove takes it off with the PIN", async () => {
  const { page, context, calls } = await openSecurity({
    has: true,
    removeAnswer: (body) => (body && body.pin === A.pin ? { status: 200, body: { success: true, removed: 1, hasPasskey: false, paymentCheck: "pin" } } : { status: 401, body: { success: false, message: "Invalid PIN. 4 attempts left before this account is locked for 10 minutes." } }),
  });
  try {
    await page.waitForFunction(() => /On for this account/.test(document.querySelector('[data-testid="security-passkey-line"]')?.textContent || ""), null, { timeout: 15000 });
    assert.match(await lineText(page), /added 20 Nov 2026/);
    if (SHOT) await page.getByTestId("security-passkey").screenshot({ path: `${SHOT}/passkey-on.png` });

    await tap(page.getByTestId("security-passkey-remove"));
    await page.getByTestId("security-passkey-pin").waitFor({ timeout: 10000 });
    assert.match(await page.getByTestId("security-passkey-pin").innerText(), /Remove fingerprint \/ Face ID/);
    if (SHOT) await page.screenshot({ path: `${SHOT}/passkey-remove-pin.png` });

    // A wrong PIN is refused in words, and nothing is removed.
    for (const d of "999999") await tap(page.getByLabel(`Digit ${d}`, { exact: true }));
    await page.waitForFunction(() => /Invalid PIN/.test(document.body.innerText), null, { timeout: 10000 });
    if (SHOT) await page.screenshot({ path: `${SHOT}/passkey-remove-wrong.png` });

    for (const d of A.pin) await tap(page.getByLabel(`Digit ${d}`, { exact: true }));
    await page.waitForFunction(() => !document.querySelector('[data-testid="security-passkey-pin"]'), null, { timeout: 10000 });
    await page.waitForFunction(() => /^Off\./.test(document.querySelector('[data-testid="security-passkey-line"]')?.textContent || ""), null, { timeout: 10000 });
    assert.equal(await page.getByTestId("security-passkey-remove").count(), 0);
    assert.match(await page.getByTestId("security-passkey-note").innerText(), /now ask for your PIN/);
    if (SHOT) await page.getByTestId("security-passkey").screenshot({ path: `${SHOT}/passkey-removed.png` });

    const removes = calls.filter((c) => c.path === "/api/passkey/remove");
    assert.equal(removes.length, 2);
    assert.equal(removes[1].body.pin, A.pin);
    assert.equal(removes[1].body.symbolId, A.symbolId);
  } finally {
    await context.close();
  }
});

test("fingerprint / Face ID off: the row says so and offers nothing to remove", async () => {
  const { page, context } = await openSecurity({ has: false, removeAnswer: () => ({ status: 500, body: {} }) });
  try {
    await page.waitForFunction(() => /^Off\./.test(document.querySelector('[data-testid="security-passkey-line"]')?.textContent || ""), null, { timeout: 15000 });
    assert.equal(await page.getByTestId("security-passkey-remove").count(), 0);
  } finally {
    await context.close();
  }
});

test("other phones and browsers: Sign out asks once, then signs them out and keeps this phone in", async () => {
  const opened = await openPage({ account: A, deviceScaleFactor: SHOT ? 2 : 1 });
  const { context, page } = opened;
  const calls = [];
  await context.route(`${API_ORIGIN}/api/sessions/**`, async (route) => {
    calls.push({ path: new URL(route.request().url()).pathname, body: route.request().postDataJSON() });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, token: "fresh-token-for-this-phone", message: "Signed out of every other phone and browser." }) });
  });
  try {
    await login(page, A);
    await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
    await page.getByRole("button", { name: "Security", exact: true }).click({ force: true });
    const row = page.getByTestId("security-signout-others");
    await row.waitFor({ timeout: 15000 });
    if (SHOT) await row.screenshot({ path: `${SHOT}/signout-row.png` });
    await tap(page.getByTestId("security-signout-others-open"));
    await page.getByTestId("security-signout-confirm").waitFor({ timeout: 5000 });
    assert.match(await row.innerText(), /except this phone/);
    if (SHOT) await row.screenshot({ path: `${SHOT}/signout-ask.png` });
    assert.equal(calls.length, 0, "nothing happens until it is confirmed");
    await tap(page.getByTestId("security-signout-confirm"));
    await page.getByTestId("security-signout-note").waitFor({ timeout: 10000 });
    assert.match(await page.getByTestId("security-signout-note").innerText(), /Helloo too/);
    if (SHOT) await row.screenshot({ path: `${SHOT}/signout-done.png` });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, "/api/sessions/sign-out-others");
    assert.equal(calls[0].body.symbolId, A.symbolId);
    // This phone keeps going on the fresh token.
    const kept = await page.evaluate(() => { try { return localStorage.getItem("gloobal.session.v1") || ""; } catch (e) { return ""; } });
    assert.match(kept, /fresh-token-for-this-phone/);
  } finally {
    await context.close();
  }
});
