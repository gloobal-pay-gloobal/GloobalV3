// 27 Dec 2026, the founder: "we have 21 QRs, make it swipe to switch from
// one to another; currently we tap colours". Sideways on the code moves to
// the next or previous picture (wrapping round), the arrows do the same,
// the dots still work, and the choice is remembered like a tapped one.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, login, teardown, ACCOUNTS } from "./browser-harness.mjs";

after(teardown);
const A = ACCOUNTS.india;

test("swipe the code: left is the next picture, right the previous, round the ends; three dots, no count", async () => {
  await buildOnce();
  const { page, context, errors } = await openPage({ account: A, viewport: { width: 390, height: 844 } });
  try {
    await login(page, A);
    await page.getByRole("button", { name: "Receive", exact: true }).first().evaluate((n) => n.click());
    const sw = page.getByTestId("qr-swipe");
    await sw.waitFor({ timeout: 20000 });
    const name = async () => (await page.getByTestId("qr-style-name").innerText()).replace(/[\u2039\u203a]/g, "").trim();
    const current = () => page.getByTestId("qr-style-dot-current").getAttribute("aria-label");
    // Three dots only (27 Dec 2026), and no "n of 21" anywhere.
    assert.equal(await page.getByTestId("qr-style-picker").getByRole("radio").count(), 3);
    assert.doesNotMatch(await page.getByTestId("qr-style-name").innerText(), /\bof\b|\d/);
    // Go to Classic with the arrows (wherever this phone last was).
    for (let i = 0; i < 22 && (await name()) !== "Classic"; i++) await page.getByRole("button", { name: "Next picture" }).click();
    assert.equal(await name(), "Classic");
    // A loop: before Classic sits the last animal, after it the first.
    assert.equal(await page.getByTestId("qr-style-dot-prev").getAttribute("aria-label"), "Previous: Pig");
    assert.equal(await page.getByTestId("qr-style-dot-next").getAttribute("aria-label"), "Next: Elephant");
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
    assert.equal(await name(), "Elephant");
    assert.equal(await current(), "Elephant");
    await swipe(0.85, 0.25);
    assert.equal(await name(), "Whale");
    await swipe(0.25, 0.85);
    assert.equal(await name(), "Elephant");
    // A small up-and-down wobble is not a swipe.
    await page.mouse.move(b.x + b.width / 2, y); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 4, y + 60); await page.mouse.up();
    assert.equal(await name(), "Elephant");
    // A side dot steps like a swipe.
    await page.getByTestId("qr-style-dot-next").click();
    assert.equal(await name(), "Whale");
    await page.getByTestId("qr-style-dot-prev").click();
    await page.getByTestId("qr-style-dot-prev").click();
    assert.equal(await name(), "Classic");
    await page.getByRole("button", { name: "Previous picture" }).click();
    assert.equal(await name(), "Pig");
    // Remembered on this phone.
    assert.equal(await page.evaluate(() => Object.values(localStorage).some((v) => String(v).includes("pig"))), true, "the choice isn't remembered");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
