// The top-7 ring (25 Dec 2026, smoothed 27 Dec 2026, the founder): the six
// flags round #1 turn slowly and continuously (one circle in 90 s, not a jump
// every few seconds), a finger turns the ring like the dial pad, a tap still
// opens the card, sizes step down by rank, and the keyboard only comes up
// when the search is tapped.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildOnce, openPage, teardown } from "./browser-harness.mjs";

const src = readFileSync(new URL("../frontend/components/dialogs/registerLogin.jsx", import.meta.url), "utf8");
after(teardown);

const openPicker = async (page) => {
  await page.getByRole("button", { name: "I am IN" }).click();
  await page.getByRole("button", { name: /^Country: / }).first().click();
  await page.getByTestId("country-peek-hint").waitFor({ timeout: 10000 });
};
const angle = async (page) => Number(await page.getByTestId("country-top-ring").getAttribute("data-angle"));

test("the picker's search does not take focus by itself", () => {
  const input = src.slice(src.indexOf('data-testid="country-search"') - 300, src.indexOf('placeholder="Search country or code"'));
  assert.doesNotMatch(input, /autoFocus/);
});

test("the ring turns slowly and continuously, pauses on a tapped flag, and the search focuses only on a tap", async () => {
  await buildOnce();
  const { page, context } = await openPage({ viewport: { width: 390, height: 844 } });
  try {
    await openPicker(page);
    assert.notEqual(await page.evaluate(() => document.activeElement && document.activeElement.tagName), "INPUT", "the keyboard would open by itself");
    const a0 = await angle(page);
    await page.waitForTimeout(2500);
    const a1 = await angle(page);
    // About 4 degrees a second: moving, but slowly (no jump of 60).
    assert.ok(a1 - a0 >= 5 && a1 - a0 <= 20, `turned ${a1 - a0} degrees in 2.5 s`);
    await page.getByTestId("country-top-row").nth(2).dispatchEvent("click");
    await page.waitForTimeout(300);
    const b0 = await angle(page);
    await page.waitForTimeout(2500);
    assert.equal(await angle(page), b0, "the ring kept turning with a card open");
    await page.getByTestId("country-search").click();
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-testid")), "country-search");
  } finally { await context.close(); }
});

test("a finger turns the ring like the dial pad, and a drag doesn't open a card", async () => {
  const { page, context } = await openPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openPicker(page);
    assert.equal(await angle(page), 0);
    const box = await page.getByTestId("country-top-seven").boundingBox();
    const c = { x: box.x + box.width / 2, y: box.y + 176 };
    await page.mouse.move(c.x + 150, c.y);
    await page.mouse.down();
    for (let k = 1; k <= 20; k++) {
      const t = (Math.PI / 2) * k / 20;
      await page.mouse.move(c.x + 150 * Math.cos(t), c.y + 150 * Math.sin(t));
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(1500);
    const a = await angle(page);
    assert.ok(a >= 80, `a quarter-turn drag turned the ring only ${a} degrees`);
    assert.equal(await page.getByTestId("country-peek").count(), 0, "the drag opened a country card");
    // A plain tap still opens the card.
    const r = await page.getByTestId("country-top-row").nth(1).boundingBox();
    await page.mouse.click(r.x + r.width / 2, r.y + 20);
    await page.getByTestId("country-peek").waitFor({ timeout: 5000 });
  } finally { await context.close(); }
});

test("no turning by itself for reduced motion", async () => {
  const { page, context } = await openPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openPicker(page);
    await page.waitForTimeout(2500);
    assert.equal(await angle(page), 0);
  } finally { await context.close(); }
});

test("#1 is the biggest flag, each rank a step smaller, #7 the smallest", async () => {
  const { page, context } = await openPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openPicker(page);
    const sizes = await page.getByTestId("country-top-row").evaluateAll((ns) => ns
      .map((n) => ({ rank: Number(n.dataset.rank), w: n.querySelector('[data-testid="country-top-flag"]').getBoundingClientRect().width }))
      .sort((a, b) => a.rank - b.rank).map((x) => Math.round(x.w)));
    assert.equal(sizes.length, 7);
    for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] < sizes[i - 1], `rank ${i + 1} (${sizes[i]}px) is not smaller than rank ${i} (${sizes[i - 1]}px)`);
    assert.ok(sizes[6] >= 48, "#7 is too small to tap");
  } finally { await context.close(); }
});
