// (23 Dec 2026, the founder: "transaction history and the home dashboard card
// week history are misaligned".) History's "This Week" was the last seven
// days and the card's week was Sunday to Saturday — anchored on the newest
// payment, not today. Now both mean this Sunday up to today.
// Seeded: today paid 100, this Sunday received 200, last Friday paid 400
// (inside "the last 7 days" on most days, outside this week), three weeks
// ago paid 800. Both screens must say paid 100, received 200.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openPage, login, ACCOUNTS, teardown } from "./browser-harness.mjs";

after(teardown);
const A = ACCOUNTS.india, B = ACCOUNTS.india2;
const at = (n, h = 10) => { const d = new Date(); d.setHours(h, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
const sunday = (() => { const d = at(0); d.setDate(d.getDate() - d.getDay()); return d; })();
const lastFri = new Date(sunday); lastFri.setDate(lastFri.getDate() - 2);
const ledger = [
  { from: A, to: B, amount: 100, createdAt: at(0, Math.max(0, new Date().getHours() - 1)) },
  { from: B, to: A, amount: 200, createdAt: sunday },
  { from: A, to: B, amount: 400, createdAt: lastFri },
  { from: A, to: B, amount: 800, createdAt: at(-21) },
];
const textOf = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "));

test("the home card's week and History's This Week are the same payments", async () => {
  const { page, context } = await openPage({ account: A, ledger });
  await login(page, A);
  await page.waitForTimeout(2000);
  const home = await textOf(page);
  assert.match(home, /−100\.00/, "the card's paid figure for this week");
  assert.match(home, /\+200\.00/, "the card's received figure for this week");

  await page.getByRole("button", { name: "Profile", exact: true }).first().evaluate((n) => n.click());
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: /History/ }).first().evaluate((n) => n.click());
  await page.waitForTimeout(1500);
  // History's own total, by its spoken label ("Received this week: …").
  const total = async (side) => {
    const el = page.locator(`[aria-label^="${side} this week"]`).first();
    await el.waitFor({ timeout: 30000 });
    return el.getAttribute("aria-label");
  };
  const received = await total("Received");
  assert.match(received, /200\.00/, `History's received total for this week: ${received}`);
  // History's own Paid switch at the top of its screen — Home has a "Paid"
  // tab of its own underneath, which a plain first-match can pick.
  await page.evaluate(() => {
    const tabs = [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Paid");
    const top = tabs.map((b) => [b, b.getBoundingClientRect()]).filter(([, r]) => r.width > 0 && r.top >= 0 && r.top < 120).sort((x, y) => x[1].top - y[1].top)[0];
    (top ? top[0] : tabs[0]).click();
  });
  await page.waitForTimeout(1200);
  const paid = await total("Paid");
  assert.match(paid, /: 100\.00/, `History's paid total for this week (last Friday's 400 must be out): ${paid}`);
  await context.close();
});
