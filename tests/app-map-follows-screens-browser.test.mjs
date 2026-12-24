// The App Map ("Where to?") — 24 Dec 2026, the founder: "it's revealing
// everything on registration and during login … follow each screen and
// check the where-to part". Signed out, the map is not drawn at all. Signed
// in, it lists only the signed-in screens, and every one of them, opened
// from the map, is the one the map then says "You are here" for.
// (Scan & Pay opens the camera full screen, which hides the map on purpose.)
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openPage, login, ACCOUNTS, teardown } from "./browser-harness.mjs";

after(teardown);

test("signed out (welcome, registration, sign-in): no map, nothing about the app revealed", async () => {
  const { page, context } = await openPage({});
  await page.waitForTimeout(1500);
  assert.equal(await page.getByLabel("Open app map").count(), 0, "the map is on the welcome screen");
  await page.getByRole("button", { name: "I am IN" }).click();
  await page.getByTestId("gloobal-phone-step").waitFor({ timeout: 15000 });
  assert.equal(await page.getByLabel("Open app map").count(), 0, "the map is on registration");
  await context.close();
});

const SCREENS = ["Dashboard", "GLOOBAL Bank", "My Assets", "My Choices", "My Essentials", "Send Money", "PayLater", "Transaction History", "Creator Share", "Rent", "Pay & Services", "Receive (My QR)", "My Shop", "Shop Setup & Name", "Hooman Score", "Update GLOOBAL ID", "Referral Network", "Complaints & Reports", "Help & Support", "Security & App Lock", "Notifications", "How the GLOOBAL ID Works", "GLOOBAL Coverage", "About Us"];

test("signed in: only signed-in screens, and 'You are here' follows every one", { timeout: 540000 }, async () => {
  const A = ACCOUNTS.india;
  const wrong = [];
  const run = async (list) => {
    for (const label of list) {
      const { page, context } = await openPage({ account: A });
      try {
        await login(page, A);
        await page.waitForTimeout(1000);
        const map = page.getByRole("dialog", { name: "App map" });
        const open = async () => { await page.getByLabel("Open app map").first().click({ force: true }); await map.waitFor({ timeout: 5000 }); await page.waitForTimeout(200); };
        await open();
        if (label === SCREENS[0]) {
          const text = await map.innerText();
          for (const gone of ["Mobile Number", "Create GLOOBAL ID", "Referral Code", "Login"]) assert.ok(!new RegExp(`\\n${gone}\\n`).test(`\n${text}\n`), `${gone} is still on the signed-in map`);
        }
        await map.locator("button").filter({ hasText: label }).first().click();
        await page.waitForTimeout(2000);
        await open();
        const m = (await map.innerText()).match(/You are here\s*\n?\s*([^\n]+)/);
        const here = m ? m[1].trim() : "(none)";
        if (here !== label) wrong.push(`${label} → map says ${here}`);
      } catch (e) {
        wrong.push(`${label} → ${e.message.split("\n")[0]}`);
      }
      await context.close();
    }
  };
  const half = Math.ceil(SCREENS.length / 2);
  await Promise.all([run(SCREENS.slice(0, half)), run(SCREENS.slice(half))]);
  assert.deepEqual(wrong, [], wrong.join("\n"));
});
