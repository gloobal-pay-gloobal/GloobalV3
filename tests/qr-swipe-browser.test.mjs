// 27 Dec 2026, the founder: "we have 21 QRs, make it swipe to switch from
// one to another; currently we tap colours". Sideways on the code moves to
// the next or previous picture (wrapping round), the arrows do the same,
// the dots still work, and the choice is remembered like a tapped one.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, login, teardown, ACCOUNTS } from "./browser-harness.mjs";

after(teardown);
const A = ACCOUNTS.india;

const openReceive = async (page) => {
  await page.getByRole("button", { name: "Receive", exact: true }).first().evaluate((n) => n.click());
  await page.getByTestId("qr-swipe").waitFor({ timeout: 20000 });
};
const name = async (page) => (await page.getByTestId("qr-style-name").innerText()).replace(/[\u2039\u203a]/g, "").trim();
const dots = (page) => page.getByTestId("qr-style-dot").evaluateAll((ns) => ns.map((n) => `${n.dataset.key}${n.getAttribute("aria-checked") === "true" ? "*" : ""}`));

test("swipe the code: left is the next picture, right the previous, round the ends; no count", async () => {
  await buildOnce();
  const { page, context, errors } = await openPage({ account: A, viewport: { width: 390, height: 844 } });
  try {
    await login(page, A);
    await openReceive(page);
    assert.doesNotMatch(await page.getByTestId("qr-style-name").innerText(), /\bof\b|\d/);
    await page.getByTestId("qr-style-dot").first().click();
    assert.equal(await name(page), "Classic");
    const sw = page.getByTestId("qr-swipe");
    const b = await sw.boundingBox();
    const y = b.y + b.height / 2;
    const swipe = async (from, to) => {
      await page.mouse.move(b.x + b.width * from, y);
      await page.mouse.down();
      for (let k = 1; k <= 10; k++) { await page.mouse.move(b.x + b.width * (from + (to - from) * k / 10), y + k); await page.waitForTimeout(16); }
      await page.mouse.up();
      await page.waitForTimeout(350);
    };
    await swipe(0.85, 0.25);
    assert.equal(await name(page), "Elephant");
    await swipe(0.85, 0.25);
    assert.equal(await name(page), "Whale");
    await swipe(0.25, 0.85);
    assert.equal(await name(page), "Elephant");
    // A small up-and-down wobble is not a swipe.
    await page.mouse.move(b.x + b.width / 2, y); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 4, y + 60); await page.mouse.up();
    assert.equal(await name(page), "Elephant");
    // Round the ends.
    await page.getByRole("button", { name: "Previous picture" }).click();
    await page.getByRole("button", { name: "Previous picture" }).click();
    assert.equal(await name(page), "Pig");
    await page.getByRole("button", { name: "Next picture" }).click();
    assert.equal(await name(page), "Classic");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("three dots: Classic fixed first, then the picture now (it follows), then the pick before; picks are remembered", async () => {
  const { page, context, errors } = await openPage({ account: A, viewport: { width: 390, height: 844 } });
  try {
    await login(page, A);
    await page.evaluate(() => localStorage.removeItem("gloobal.qrRecent"));
    await openReceive(page);
    await page.getByTestId("qr-style-dot").first().click();
    // No picks yet: Classic, then the first animals.
    assert.deepEqual(await dots(page), ["classic*", "elephant", "whale"]);
    // Stay on Elephant a moment: that's a pick.
    await page.getByRole("button", { name: "Next picture" }).click();
    await page.waitForTimeout(1500);
    // Walk quickly to Lion (the ones passed are not picks), then stay.
    for (let i = 0; i < 30 && (await name(page)) !== "Lion"; i++) {
      await page.getByRole("button", { name: "Next picture" }).click();
      assert.equal((await dots(page))[0].replace("*", ""), "classic", "Classic left the first place");
      assert.equal((await dots(page))[1], `${(await name(page)).toLowerCase()}*`, "the middle dot doesn't follow the swipe");
    }
    assert.equal(await name(page), "Lion");
    await page.waitForTimeout(1500);
    assert.deepEqual(await dots(page), ["classic", "lion*", "elephant"]);
    // One tap back to the earlier pick.
    await page.getByTestId("qr-style-dot").nth(2).click();
    assert.equal(await name(page), "Elephant");
    await page.waitForTimeout(1500);
    assert.deepEqual(await dots(page), ["classic", "elephant*", "lion"]);
    // Remembered on this phone: a fresh page shows the same picks.
    const recent = await page.evaluate(() => JSON.parse(localStorage.getItem("gloobal.qrRecent") || "[]"));
    assert.deepEqual(recent.slice(0, 2), ["elephant", "lion"]);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
