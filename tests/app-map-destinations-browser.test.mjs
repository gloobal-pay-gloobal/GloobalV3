// tests/app-map-destinations-browser.test.mjs
//
//   node --test tests/app-map-destinations-browser.test.mjs
//
// 29 Dec 2026, the founder: opening the app map and tapping Pay & Services
// showed "Gloobal ID is unavailable" — the whole app down. Every app-map
// destination runs one tidy-up in the Dashboard before it opens anything
// (ONE SCREEN AT A TIME FROM THE MAP, 0204), and on 26 Dec that tidy-up kept
// a call to setShowIdTag after the ID peek it closed was removed (90af113):
// a ReferenceError on EVERY app-map tap, caught only by the app's outermost
// guard. Here each of the map's big four, and a few of its chips, is tapped
// in a real browser and must open with nothing thrown.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNTS, buildOnce, login, openPage, teardown } from "./browser-harness.mjs";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

async function tapFromMap(pick) {
  const { page, errors, context } = await openPage({ account: ACCOUNTS.india, viewport: { width: 360, height: 780 } });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await login(page, ACCOUNTS.india);
  await page.waitForTimeout(1200);
  await page.getByTestId("app-map-button").click({ force: true });
  const map = page.getByRole("dialog", { name: "App map" }).or(page.locator('[aria-label="App map"]')).first();
  await map.waitFor({ timeout: 8000 });
  await pick(page, map);
  await page.waitForTimeout(1500);
  const crashed = await page.getByText(/is unavailable$/).count();
  const thrown = errors.filter((e) => /crashed|ReferenceError|TypeError|is not defined/.test(e));
  await context.close();
  return { crashed, thrown };
}

for (const key of ["payservices", "send", "gbank", "scan"]) {
  test(`app map → ${key}: opens, nothing thrown`, async () => {
    const r = await tapFromMap((page) => page.locator(`[data-testid="app-map-big-${key}"]`).click({ force: true }));
    assert.equal(r.crashed, 0, `${key} took the app down`);
    assert.deepEqual(r.thrown, []);
  });
}
for (const label of ["Receive", "Security", "Transaction History"]) {
  test(`app map → ${label}: opens, nothing thrown`, async () => {
    const r = await tapFromMap((page, map) => map.getByRole("button", { name: new RegExp(`^${label}`) }).first().click({ force: true }));
    assert.equal(r.crashed, 0, `${label} took the app down`);
    assert.deepEqual(r.thrown, []);
  });
}
