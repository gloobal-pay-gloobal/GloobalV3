// 27 Dec 2026, the founder: "we have 21 QRs, make it swipe to switch from
// one to another; currently we tap colours". Sideways on the code moves to
// the next or previous picture (wrapping round), the arrows do the same,
// the dots still work, and the choice is remembered like a tapped one.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, login, teardown, ACCOUNTS } from "./browser-harness.mjs";

after(teardown);
const A = ACCOUNTS.india;

test("swipe the code: left is the next picture, right the previous, round the ends; arrows and dots agree", async () => {
  await buildOnce();
  const { page, context, errors } = await openPage({ account: A, viewport: { width: 390, height: 844 } });
  try {
    await login(page, A);
    await page.getByRole("button", { name: "Receive", exact: true }).first().evaluate((n) => n.click());
    const sw = page.getByTestId("qr-swipe");
    await sw.waitFor({ timeout: 20000 });
    const name = async () => (await page.getByTestId("qr-style-name").innerText()).replace(/\s+/g, " ");
    const checked = () => page.getByTestId("qr-style-picker").locator('[aria-checked="true"]').getAttribute("aria-label");
    // Start from Classic, picked with a dot (dots still work).
    await page.getByTestId("qr-style-picker").getByRole("radio", { name: "Classic", exact: true }).click();
    assert.match(await name(), /Classic · 1 of 21/);
    const b = await sw.boundingBox();
    const y = b.y + b.height / 2;
    const swipe = async (from, to) => {
      await page.mouse.move(b.x + b.width * from, y);
      await page.mouse.down();
      for (let k = 1; k <= 10; k++) { await page.mouse.move(b.x + b.width * (from + (to - from) * k / 10), y + k); await page.waitForTimeout(16); }
      await page.mouse.up();
      await page.waitForTimeout(400);
    };
    await swipe(0.85, 0.25);
    assert.match(await name(), /Elephant · 2 of 21/);
    assert.equal(await checked(), "Elephant");
    await swipe(0.85, 0.25);
    assert.match(await name(), /Whale · 3 of 21/);
    await swipe(0.25, 0.85);
    assert.match(await name(), /Elephant · 2 of 21/);
    // A small up-and-down wobble is not a swipe.
    await page.mouse.move(b.x + b.width / 2, y); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 4, y + 60); await page.mouse.up();
    assert.match(await name(), /Elephant · 2 of 21/);
    // Round the ends: back past Classic lands on the last animal.
    await page.getByRole("button", { name: "Previous picture" }).click();
    await page.getByRole("button", { name: "Previous picture" }).click();
    assert.match(await name(), /· 21 of 21/);
    await page.getByRole("button", { name: "Next picture" }).click();
    assert.match(await name(), /Classic · 1 of 21/);
    // Remembered on this phone, like a tapped dot.
    await swipe(0.85, 0.25);
    assert.equal(await page.evaluate(() => Object.values(localStorage).some((v) => String(v).includes("elephant"))), true, "the swiped choice isn't remembered");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
