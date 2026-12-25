// 25 Dec 2026, the founder: the six flags round the top one go round, and
// the keyboard only comes up when the search is tapped.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildOnce, openPage, teardown } from "./browser-harness.mjs";

const src = readFileSync(new URL("../frontend/components/dialogs/registerLogin.jsx", import.meta.url), "utf8");
after(teardown);

test("the picker's search does not take focus by itself", () => {
  const input = src.slice(src.indexOf('data-testid="country-search"') - 300, src.indexOf('placeholder="Search country or code"'));
  assert.doesNotMatch(input, /autoFocus/);
});

test("the ring turns in steps, pauses on a tapped flag, and the search focuses only on a tap", async () => {
  await buildOnce();
  const { page, context } = await openPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.getByRole("button", { name: "I am IN" }).click();
    await page.getByRole("button", { name: /^Country: / }).first().click();
    await page.getByTestId("country-peek-hint").waitFor({ timeout: 10000 });
    assert.notEqual(await page.evaluate(() => document.activeElement && document.activeElement.tagName), "INPUT", "the keyboard would open by itself");
    const ring = page.getByTestId("country-top-ring");
    const t0 = Number(await ring.getAttribute("data-turn"));
    await page.waitForFunction((t) => Number(document.querySelector('[data-testid="country-top-ring"]').dataset.turn) > t, t0, { timeout: 6000 });
    await page.getByTestId("country-top-row").nth(2).click();
    await page.waitForTimeout(400);
    const t1 = await ring.getAttribute("data-turn");
    await page.waitForTimeout(3800);
    assert.equal(await ring.getAttribute("data-turn"), t1, "the ring kept turning with a card open");
    await page.getByTestId("country-search").click();
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-testid")), "country-search");
  } finally { await context.close(); }
});

test("no turning for reduced motion", async () => {
  const { page, context } = await openPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "I am IN" }).click();
    await page.getByRole("button", { name: /^Country: / }).first().click();
    await page.getByTestId("country-peek-hint").waitFor({ timeout: 10000 });
    await page.waitForTimeout(3800);
    assert.equal(await page.getByTestId("country-top-ring").getAttribute("data-turn"), "0");
  } finally { await context.close(); }
});
