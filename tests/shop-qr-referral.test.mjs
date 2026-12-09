// tests/shop-qr-referral.test.mjs
//
// A shop's QR is also its invite (9 Dec 2026, the founder). Someone without
// GLOOBAL scans the QR on the shop's wall with the phone's own camera, the
// app opens on the pay link, and they make an account first: the referral
// step already holds the account the QR names, with its name, and can still
// be changed or skipped. An invite link's ?ref= wins over the QR.
//
//   node --test tests/shop-qr-referral.test.mjs
//   SHOT=/some/folder node --test tests/shop-qr-referral.test.mjs   (pictures)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildOnce, openPage, teardown } from "./browser-harness.mjs";

const SHOT = process.env.SHOT || "";
// The server's canonical symbol order, written out so the link is not
// computed by the code under test.
const SYMBOL_ORDER = ["−", "+", "×", "=", "○", "□", "●", "■"];
const SHOP_ID = "■●□○=×+−■●□○";
const digitsOf = (id) => Array.from(id).map((c) => SYMBOL_ORDER.indexOf(c)).join("");

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

const ok = (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"success":true}' });

// Opens the app the way a phone camera does: straight at the QR's link.
async function openAt(urlPath) {
  const opened = await openPage({ deviceScaleFactor: SHOT ? 2 : 1 });
  const { tmp } = await buildOnce();
  const html = fs.readFileSync(path.join(tmp, "index.html"));
  // The harness server serves "/" only; a deploy rewrites every path to the
  // app (netlify.toml), so this does the same for the pay-link paths.
  for (const p of ["/s/**", "/p/**", "/u/**"]) {
    await opened.context.route(`${opened.origin}${p}`, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: html }));
  }
  const { page } = opened;
  const previews = [];
  await page.route("**/api/otp/send", ok);
  await page.route("**/api/otp/verify", ok);
  await page.route("**/api/referrals/preview", (r) => {
    const body = r.request().postDataJSON();
    previews.push(body.symbolId);
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body.symbolId === SHOP_ID ? { exists: true, name: "Sharma General Store" } : { exists: true, name: "Asha" }) });
  });
  await page.goto(`${opened.origin}${urlPath}`);
  await page.waitForSelector("#root *", { timeout: 15000 });
  return { ...opened, previews };
}

async function toReferralStep(page) {
  await page.getByRole("button", { name: "I am IN" }).click();
  await page.getByTestId("gloobal-phone-step").waitFor({ timeout: 15000 });
  for (const d of "9876543210") await page.getByLabel(`Digit ${d}`, { exact: true }).click();
  await page.getByLabel("Create", { exact: true }).click();
  await page.getByTestId("gloobal-code-step").waitFor({ timeout: 10000 });
  await page.getByLabel("Verify code", { exact: true }).click();
  await page.getByTestId("gloobal-symbol-step").waitFor({ timeout: 10000 });
  await page.getByLabel("Use suggested Gloobal ID 1").click();
  await page.getByLabel("Choose", { exact: true }).click();
  await page.getByText("Who invited you?").waitFor({ timeout: 10000 });
}

const slotsFilled = (page) => page.evaluate(() => document.querySelectorAll("[data-testid=gloobal-symbol-slots] [data-filled]").length);

test("a new person who scans a shop's QR finds the shop already in 'Who invited you?'", async () => {
  const { page, context, errors, previews } = await openAt(`/s/${digitsOf(SHOP_ID)}`);
  try {
    await toReferralStep(page);
    await page.waitForFunction(() => /Sharma General Store invited you/.test(document.body.innerText), null, { timeout: 10000 });
    assert.equal(await slotsFilled(page), 12, "the shop's ID is in the twelve places");
    assert.ok(previews.includes(SHOP_ID), "the name was asked for with the shop's ID");
    if (SHOT) await page.screenshot({ path: `${SHOT}/shop-qr-referral.png` });
    // Still the person's choice: Skip goes on without it.
    assert.equal(await page.getByTestId("gloobal-referral-skip").count(), 1);
    assert.equal(await page.getByLabel("Continue", { exact: true }).isDisabled(), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("the older /p/ sticker works the same way", async () => {
  const { page, context } = await openAt(`/p/${digitsOf(SHOP_ID)}`);
  try {
    await toReferralStep(page);
    await page.waitForFunction(() => /Sharma General Store invited you/.test(document.body.innerText), null, { timeout: 10000 });
    assert.equal(await slotsFilled(page), 12);
  } finally { await context.close(); }
});

test("opened at the plain address, the referral step is empty as before", async () => {
  const { page, context } = await openAt("/");
  try {
    await toReferralStep(page);
    assert.equal(await slotsFilled(page), 0);
  } finally { await context.close(); }
});

test("a malformed QR link leaves the referral step empty", async () => {
  const { page, context } = await openAt("/s/0123");
  try {
    await toReferralStep(page);
    assert.equal(await slotsFilled(page), 0);
  } finally { await context.close(); }
});
