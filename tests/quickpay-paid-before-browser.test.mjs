// (24 Dec 2026, the founder: "the top search bar ... if I paid someone before
// with an ID starting with ====, they come in a list with a pay icon at the
// side; same with mobile".) Typing the start of an ID, a mobile number you
// typed to pay them before, or a name lists the people you have paid, each
// with a pay button that goes straight to Send.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openPage, login, ACCOUNTS, teardown } from "./browser-harness.mjs";

after(teardown);
const A = ACCOUNTS.india;
const ago = (h) => new Date(Date.now() - h * 3600e3);
const ledger = [
  { from: A, to: ACCOUNTS.philippines, amount: 300, createdAt: ago(5) },
  { from: A, to: ACCOUNTS.india2, amount: 200, createdAt: ago(30) },
  { from: A, to: ACCOUNTS.japan, amount: 100, createdAt: ago(60) },
  { from: ACCOUNTS.mexico, to: A, amount: 50, createdAt: ago(10) }, // received: not "paid"
];

async function typeInBar(page, text) {
  const box = page.getByPlaceholder("ID, mobile or name");
  await box.fill("");
  await box.fill(text);
  await page.waitForTimeout(500);
  return page.getByTestId("quickpay-paid-row").allInnerTexts();
}

test("the start of an ID, a mobile you typed, or a name lists people you've paid", async () => {
  const { page, context } = await openPage({
    account: A,
    ledger,
    // A number typed to pay Ravi before, kept on this phone.
    initScript: `localStorage.setItem("gloobal.quickPay.paidMobiles.v1", JSON.stringify({ "++++++++++++": "9876543210" }))`
  });
  await login(page, A);
  await page.waitForTimeout(1500);

  let rows = await typeInBar(page, "====");
  assert.equal(rows.length, 1, rows.join(" | "));
  assert.match(rows[0], /Maria Santos/);

  rows = await typeInBar(page, "++");
  assert.equal(rows.length, 1); assert.match(rows[0], /Ravi Menon/);

  rows = await typeInBar(page, "98765");
  assert.equal(rows.length, 1, rows.join(" | ")); assert.match(rows[0], /Ravi Menon/); assert.match(rows[0], /Mobile ••• 3210/);

  rows = await typeInBar(page, "+9198765");
  assert.equal(rows.length, 1, "the same number typed with +91");

  rows = await typeInBar(page, "ken");
  assert.equal(rows.length, 1); assert.match(rows[0], /Kenji Sato/);

  rows = await typeInBar(page, "××");
  assert.equal(rows.length, 0, "Lucia only paid me; she is not someone I paid");

  rows = await typeInBar(page, "●●");
  assert.equal(rows.length, 0, "never paid: no row");

  // The pay button goes to Send with that person.
  await typeInBar(page, "====");
  await page.screenshot({ path: "/tmp/gshots/paid-before.png" });
  await page.getByTestId("quickpay-paid-pay").first().click();
  await page.getByText("Maria Santos").first().waitFor({ timeout: 15000 });
  assert.equal(await page.getByTestId("quickpay-paid-row").count(), 0, "the list stays up on the Send screen");
  await context.close();
});
