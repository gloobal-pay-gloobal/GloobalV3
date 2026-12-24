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
  await page.waitForFunction(() => /61 members/.test(document.body.innerText), null, { timeout: 10000 });
  assert.equal(await rows.count(), 7, "seven countries on show");
  const names = (await rows.allInnerTexts()).map((t) => t.split("\n").map((x) => x.trim()).find((x) => /^[A-Z][a-z]/.test(x)));
  assert.deepEqual(names.slice(0, 4), ["India", "Japan", "United Kingdom", "Mexico"], names.join(", "));
  assert.match(await rows.nth(0).innerText(), /61 members/);
  assert.match(await rows.nth(6).innerText(), /Be the first/);
  assert.equal(await page.getByText("Philippines").count(), 0, "a country outside the seven is on show without a search");

  await page.getByPlaceholder("Search country or code").fill("phil");
  await page.getByTestId("country-row").first().waitFor();
  assert.match(await page.getByTestId("country-row").first().innerText(), /Philippines/);
  await page.getByTestId("country-row").first().click();
  await picker.waitFor({ state: "detached", timeout: 5000 });
  assert.match(await page.getByRole("button", { name: /^Country: / }).first().getAttribute("aria-label"), /Philippines/);

  // Picked from outside the seven: shown under them next time.
  await page.getByRole("button", { name: /^Country: / }).first().click();
  await page.getByText("Your choice").waitFor({ timeout: 5000 });
  await context.close();
});
