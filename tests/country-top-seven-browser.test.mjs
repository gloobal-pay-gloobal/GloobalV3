// (24 Dec 2026, the founder: on Send "the UI is broken here — I want that
// same list we use for flags everywhere, full screen", with "only the top 7
// countries shown, the rest searchable — and other countries then make the
// effort to come into that same top 7".) The test server says IN 61, JP 4,
// GB 3, MX 1 members; the rest of the seven fill from the usual order.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openPage, login, ACCOUNTS, teardown } from "./browser-harness.mjs";

after(teardown);

test("Send opens the full-screen list: seven ranked by members, the rest by search", async () => {
  const A = ACCOUNTS.india;
  const { page, context } = await openPage({ account: A });
  await login(page, A);
  await page.waitForTimeout(1000);
  await page.getByRole("button", { name: /^Send/ }).first().evaluate((n) => n.click());
  await page.getByRole("button", { name: /^Country: / }).first().click();
  const picker = page.getByTestId("send-country-picker");
  await picker.waitFor({ timeout: 10000 });
  const box = await picker.boundingBox();
  const view = page.viewportSize();
  assert.ok(box.width >= view.width - 1 && box.height >= view.height - 1, "the list is not full screen");

  const rows = page.getByTestId("country-top-row");
  // The numbers are in one card under the flower: the seven as bars, then
  // who is next in line and how many members it needs.
  await page.getByTestId("country-race").waitFor({ timeout: 10000 });
  assert.equal(await rows.count(), 7, "seven countries on show");
  const names = (await rows.allInnerTexts()).map((t) => t.split("\n").map((x) => x.trim()).find((x) => /^[A-Z][a-z]/.test(x)));
  assert.deepEqual(names.slice(0, 4), ["India", "Japan", "United Kingdom", "Mexico"], names.join(", "));
  const bars = page.getByTestId("country-race-bar");
  assert.equal(await bars.count(), 7);
  assert.match(await bars.nth(0).innerText(), /61/);
  assert.match(await page.getByTestId("country-race-next").innerText(), /is next in line: 1 more member to enter the top 7/);
  assert.equal(await page.getByText("Philippines").count(), 0, "a country outside the seven is on show without a search");

  await page.getByPlaceholder("Search country or code").fill("phil");
  await page.getByTestId("country-row").first().waitFor();
  assert.match(await page.getByTestId("country-row").first().innerText(), /Philippines/);
  await page.getByTestId("country-row").first().click();
  await picker.waitFor({ state: "detached", timeout: 5000 });
  assert.match(await page.getByRole("button", { name: /^Country: / }).first().getAttribute("aria-label"), /Philippines/);

  // Picked from outside the seven: the card says where it stands.
  await page.getByRole("button", { name: /^Country: / }).first().click();
  const mine = page.getByTestId("country-race-mine");
  await mine.waitFor({ timeout: 5000 });
  assert.match(await mine.innerText(), /Philippines is #\d+: \d+ more members? to reach the top 7/);
  await context.close();
});
