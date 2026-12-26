// 26 Dec 2026, the founder: "anyone can type any registered ID and after
// that it's PIN — if we allow editing the login ID while an ID is already
// active, it breaks the security."
//
// 1. A phone that holds a GLOOBAL ID logs in to that ID only: no symbol pad,
//    no login by number, and "Use another account" asks that ID's PIN first,
//    then signs the phone out properly.
// 2. A new phone for an account needs the code sent to the account's own
//    number before the PIN (server/lib/trustedDevice.js), when the server has
//    it switched on (the fake server here: options.newDeviceCode).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, teardown, ACCOUNTS } from "./browser-harness.mjs";

after(teardown);
const A = ACCOUNTS.india;
const tap = (loc) => loc.evaluate((n) => n.click());

test("a phone that holds an ID: locked to it, no pad, no login by number", async () => {
  await buildOnce();
  const { page, context, errors } = await openPage({ account: A });
  try {
    await page.getByTestId("gloobal-id-locked").waitFor({ timeout: 20000 });
    assert.equal(await page.getByLabel("Symbol +", { exact: true }).count(), 0, "the symbol pad is still there, so the ID can be changed");
    assert.equal(await page.getByLabel("Delete last symbol", { exact: true }).count(), 0);
    assert.match(await page.getByTestId("gloobal-id-locked").innerText(), /Welcome back[\s\S]*Locked to this phone/);
    // No switch to logging in by mobile number on a locked phone.
    assert.equal(await page.getByRole("button", { name: /mobile|number/i }).filter({ hasText: /^(Mobile|Number)/i }).count(), 0);
    assert.equal(await page.getByTestId("gloobal-use-another").count(), 1);
    // The ID itself still logs in: Log in, PIN, dashboard.
    await page.getByLabel("Log in", { exact: true }).click();
    for (const d of A.pin) await page.getByLabel(`Digit ${d}`, { exact: true }).click();
    await page.getByLabel("Send", { exact: true }).waitFor({ timeout: 30000 });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("Use another account: a wrong PIN keeps the lock; the right one signs the phone out to a clean login", async () => {
  const { page, context } = await openPage({ account: A });
  try {
    await page.getByTestId("gloobal-id-locked").waitFor({ timeout: 20000 });
    await tap(page.getByTestId("gloobal-use-another"));
    await page.getByText(/use another account on this phone/i).waitFor({ timeout: 10000 });
    for (const d of "999999") await page.getByLabel(`Digit ${d}`, { exact: true }).last().click();
    await page.getByText(/recogni[sz]ed|not right|wrong/i).first().waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Cancel" }).last().click();
    await page.waitForTimeout(400);
    assert.equal(await page.getByTestId("gloobal-id-locked").count(), 1, "a wrong PIN unlocked the phone");

    await tap(page.getByTestId("gloobal-use-another"));
    await page.getByText(/use another account on this phone/i).waitFor({ timeout: 10000 });
    for (const d of A.pin) await page.getByLabel(`Digit ${d}`, { exact: true }).last().click();
    await page.getByLabel("Symbol +", { exact: true }).first().waitFor({ timeout: 15000 });
    assert.equal(await page.getByTestId("gloobal-id-locked").count(), 0);
    const remembered = await page.evaluate(() => Object.keys(localStorage).filter((k) => /session/i.test(k) && localStorage.getItem(k)));
    assert.deepEqual(remembered.filter((k) => /gloobal.*session/i.test(k)), [], "the phone still remembers the old ID");
  } finally { await context.close(); }
});

test("a new phone: the code goes to the account's own number, then the PIN signs in", async () => {
  const { page, context, api } = await openPage({ newDeviceCode: true });
  try {
    await page.getByRole("button", { name: "I am IN" }).click({ timeout: 20000 });
    await page.getByTestId("gloobal-open-login").click({ timeout: 20000 });
    for (const ch of Array.from(A.symbolId)) await page.getByLabel(`Symbol ${ch}`, { exact: true }).click();
    await page.getByLabel("Log in", { exact: true }).click();
    for (const d of A.pin) await page.getByLabel(`Digit ${d}`, { exact: true }).click();
    const step = page.getByTestId("gloobal-device-code-step");
    await step.waitFor({ timeout: 20000 });
    assert.match(await step.innerText(), /This phone is new for this/i);
    assert.match(await step.innerText(), new RegExp(String(A.mobileNumber).slice(-3)), "it doesn't say which number the code went to");
    const sent = api.calls.filter((c) => c.path === "/api/login/device-code");
    assert.equal(sent.length, 1);
    // A wrong code first: stays on the step.
    for (const d of "000000") await page.getByLabel(`Digit ${d}`, { exact: true }).click();
    await page.getByTestId("gloobal-code-go").click();
    await page.getByText(/not right/i).first().waitFor({ timeout: 10000 });
    for (const d of "123456") await page.getByLabel(`Digit ${d}`, { exact: true }).click();
    await page.getByTestId("gloobal-code-go").click();
    await page.getByLabel("Send", { exact: true }).waitFor({ timeout: 30000 });
    const logins = api.calls.filter((c) => c.path === "/api/login");
    const last = logins[logins.length - 1].body;
    assert.equal(last.deviceCode, "123456");
    assert.match(last.deviceId, /^[A-Za-z0-9_-]{16,64}$/, "the phone's own id isn't sent");
    assert.equal(last.pin, A.pin, "the PIN typed before the code didn't go with it");
  } finally { await context.close(); }
});
