// tests/bottom-bar-one-set.test.mjs
//
// Home, Accounts, Choices and Profile as one set (9 Dec 2026, the founder):
// a floating rounded bar; the tab you are on opens into a pill with its
// icon and name side by side, the others show the icon. Each tab keeps its
// name for screen readers.
//
//   node --test tests/bottom-bar-one-set.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, teardown, login, ACCOUNTS } from "./browser-harness.mjs";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

test("one rounded bar; the open tab shows its name in full, at 320px too", async () => {
  const { page, context, errors } = await openPage({ account: ACCOUNTS.india });
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await login(page, ACCOUNTS.india);
    const bar = page.getByTestId("dash-tabbar");
    await bar.waitFor({ timeout: 20000 });
    const shape = await bar.locator("div").first().evaluate((n) => { const cs = getComputedStyle(n); const r = n.getBoundingClientRect(); return { radius: parseFloat(cs.borderTopLeftRadius), height: r.height, left: r.left, right: innerWidth - r.right }; });
    assert.ok(shape.radius >= shape.height / 2, "fully rounded ends");
    assert.ok(shape.left >= 10 && shape.right >= 10, "floats in from the edges");
    for (const [name, key] of [["Accounts", "accounts"], ["Profile", "profile"], ["Home", "home"]]) {
      await page.getByRole("button", { name, exact: true }).click();
      const tab = page.getByTestId(`dash-tab-${key}`);
      await page.waitForFunction((k) => document.querySelector(`[data-testid=dash-tab-${k}]`)?.getAttribute("aria-current") === "page", key, { timeout: 5000 });
      assert.equal(await tab.innerText(), name, `${name} shows its name`);
      const cut = await bar.evaluate((n) => [...n.querySelectorAll("button > span")].some((s) => s.getBoundingClientRect().width > 2 && s.scrollWidth > s.clientWidth + 1));
      assert.equal(cut, false, `a name is cut short with ${name} open`);
      assert.equal(await page.locator("[data-testid^=dash-tab-][aria-current=page]").count(), 1);
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
