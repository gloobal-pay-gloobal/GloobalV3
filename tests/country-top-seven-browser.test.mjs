// (24 Dec 2026, the founder: on Send "the UI is broken here — I want that
// same list we use for flags everywhere, full screen", with "only the top 7
// countries shown, the rest searchable — and other countries then make the
// effort to come into that same top 7".) Ranked by recent activity (24 Dec
// 2026): Send by payments in 30 days, sign-in by new members, Coverage by a
// filter. A flag's numbers come on a tap. Test figures: browser-harness.mjs.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openPage, login, ACCOUNTS, teardown } from "./browser-harness.mjs";

after(teardown);

const names = async (page) => (await page.getByTestId("country-top-row").allInnerTexts()).map((t) => t.split("\n").map((x) => x.trim()).find((x) => /^[A-Z][a-z]/.test(x)));
const flag = (page, name) => page.getByTestId("country-top-row").filter({ hasText: name }).first().click();

test("Send: seven ranked by payments in 30 days, numbers on a tap, Choose picks", async () => {
  const A = ACCOUNTS.india;
  const { page, context } = await openPage({ account: A });
  // The ring turns by itself (27 Dec 2026); this file is about the ranking,
  // so motion is off and the test tool can tap a flag that stands still.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, A);
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: /^Send/ }).first().evaluate((n) => n.click());
  await page.getByRole("button", { name: /^Country: / }).first().click();
  const picker = page.getByTestId("send-country-picker");
  await picker.waitFor({ timeout: 10000 });
  const box = await picker.boundingBox();
  const view = page.viewportSize();
  assert.ok(box.width >= view.width - 1 && box.height >= view.height - 1, "the list is not full screen");
  await page.getByText("Most payments in the last 30 days").waitFor({ timeout: 10000 });
  assert.equal(await page.getByTestId("country-top-row").count(), 7);
  assert.deepEqual((await names(page)).slice(0, 3), ["Japan", "India", "Philippines"], "Japan leads on payments, ahead of India");
  // Nothing crowded until a flag is tapped.
  assert.equal(await page.getByTestId("country-peek").count(), 0);
  assert.equal(await page.getByTestId("country-race").count(), 0, "the bars card is back");
  await page.getByTestId("country-peek-hint").waitFor();

  await flag(page, "Japan");
  const peek = page.getByTestId("country-peek");
  await peek.waitFor();
  assert.match(await peek.innerText(), /#1 Japan/);
  assert.match(await page.getByTestId("country-peek-value").innerText(), /31 payments in the last 30 days/);
  assert.match(await peek.innerText(), /Ahead of India by 3 payments/);
  assert.ok(await picker.isVisible(), "a tap picked the country instead of showing its numbers");

  await flag(page, "Singapore");
  assert.match(await peek.innerText(), /#7 Singapore/);
  assert.match(await peek.innerText(), /2 payments more to pass United States for #6/);
  assert.match(await peek.innerText(), /Mexico is next in line, 3 payments behind/);
  await page.getByTestId("country-peek-choose").click();
  await picker.waitFor({ state: "detached", timeout: 5000 });
  assert.match(await page.getByRole("button", { name: /^Country: / }).first().getAttribute("aria-label"), /Singapore/);

  // The second way to pick: tap the same flag twice. And search still picks in one tap.
  await page.getByRole("button", { name: /^Country: / }).first().click();
  await picker.waitFor();
  await flag(page, "Japan"); await flag(page, "Japan");
  await picker.waitFor({ state: "detached", timeout: 5000 });
  assert.match(await page.getByRole("button", { name: /^Country: / }).first().getAttribute("aria-label"), /Japan/);
  await page.getByRole("button", { name: /^Country: / }).first().click();
  await page.getByPlaceholder("Search country or code").fill("phil");
  await page.getByTestId("country-row").first().click();
  await picker.waitFor({ state: "detached", timeout: 5000 });
  assert.match(await page.getByRole("button", { name: /^Country: / }).first().getAttribute("aria-label"), /Philippines/);
  await context.close();
});

test("Registration: seven ranked by new members in 30 days", async () => {
  const { page, context } = await openPage({});
  // The ring turns by itself (27 Dec 2026); this file is about the ranking,
  // so motion is off and the test tool can tap a flag that stands still.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "I am IN" }).click();
  await page.getByRole("button", { name: /^Country: / }).first().click();
  await page.getByText("Most new members in the last 30 days").waitFor({ timeout: 10000 });
  assert.deepEqual((await names(page)).slice(0, 3), ["India", "Philippines", "Japan"]);
  await flag(page, "Philippines");
  assert.match(await page.getByTestId("country-peek").innerText(), /#2 Philippines[\s\S]*7 new members in the last 30 days[\s\S]*3 new members more to pass India for #1/);
  await context.close();
});

test("Coverage: the same list with a filter (members, payments, money; 30 days or all time)", async () => {
  const A = ACCOUNTS.india;
  const { page, context } = await openPage({ account: A });
  // The ring turns by itself (27 Dec 2026); this file is about the ranking,
  // so motion is off and the test tool can tap a flag that stands still.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await context.route("**/api/projects**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, projects: [], counts: {}, nextCursor: null }) }));
  await login(page, A);
  await page.getByRole("button", { name: "Accounts", exact: true }).click({ force: true });
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: /Gloobal coverage/i }).first().click({ force: true });
  await page.waitForTimeout(2000);
  await page.evaluate(() => { [...document.querySelectorAll('[role="button"],button')].find((e) => /man Projects/.test(e.textContent || ""))?.click(); });
  await page.getByRole("button", { name: /Change country/i }).first().click({ force: true });
  await page.getByTestId("coverage-country-picker").waitFor({ timeout: 10000 });
  await page.getByTestId("country-rank-filter").waitFor();
  assert.equal((await names(page))[0], "India");
  await page.getByTestId("country-rank-money").click();
  await page.getByText("Most money sent in the last 30 days").waitFor();
  assert.deepEqual((await names(page)).slice(0, 2), ["Japan", "United Kingdom"]);
  await flag(page, "Japan");
  assert.match(await page.getByTestId("country-peek-value").innerText(), /\u20B94,10,000 in the last 30 days/);
  await page.getByTestId("country-rank-members").click();
  await page.getByTestId("country-rank-period-all").click();
  await page.getByText("Most members of all time").waitFor({ timeout: 10000 });
  assert.deepEqual((await names(page)).slice(0, 2), ["India", "Japan"]);
  await flag(page, "Mexico"); await page.getByTestId("country-peek-choose").click();
  await page.getByTestId("coverage-country-picker").waitFor({ state: "detached", timeout: 5000 });
  assert.match(await page.getByRole("button", { name: /Change country/i }).first().getAttribute("aria-label"), /Mexico/);
  await context.close();
});
