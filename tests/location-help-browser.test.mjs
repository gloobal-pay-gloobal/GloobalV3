// tests/location-help-browser.test.mjs
//
// (15 Dec) Android with the phone's location off: Chrome's "Location
// Accuracy" box, "No thanks", and the page gets code 1, the same as a block.
// The app used to say nothing, then "Location is blocked for GLOOBAL" on the
// next tap. Now it asks the browser what is true and says that, with the one
// tap that fixes it, and opens the map once it works.
//
//   node --test tests/location-help-browser.test.mjs
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openPage, teardown, login, ACCOUNTS } from "./browser-harness.mjs";

after(teardown);
const A = ACCOUNTS.alice || Object.values(ACCOUNTS)[0];

// The phone answers code 1 until `window.__locOn = true`; the browser's own
// permission state is `window.__perm` and can change, firing "change".
const fakeGeo = (perm) => `(() => {
  window.__perm = ${JSON.stringify(perm)};
  window.__locOn = false;
  window.__asks = 0;
  const listeners = new Set();
  const status = {
    get state() { return window.__perm; },
    addEventListener: (t, f) => listeners.add(f),
    removeEventListener: (t, f) => listeners.delete(f)
  };
  window.__setPerm = (p) => { window.__perm = p; listeners.forEach((f) => f()); };
  Object.defineProperty(navigator, "permissions", { value: { query: async () => status }, configurable: true });
  Object.defineProperty(navigator, "geolocation", { value: {
    getCurrentPosition: (ok, bad) => {
      window.__asks++;
      setTimeout(() => {
        if (window.__locOn && window.__perm !== "denied") ok({ coords: { latitude: 28.61, longitude: 77.21, accuracy: 20 }, timestamp: Date.now() });
        else bad({ code: 1, message: "User denied Geolocation" });
      }, 30);
    },
    watchPosition: () => 0, clearWatch: () => {}
  }, configurable: true });
})()`;

async function toBazaar(perm) {
  const { page, context } = await openPage({ account: A });
  await context.addInitScript(fakeGeo(perm));
  await page.reload();
  await page.waitForSelector("#root *", { timeout: 15000 });
  await login(page, A);
  await page.getByRole("button", { name: /Pay & Services|^More$/ }).first().click({ force: true });
  await page.getByPlaceholder("Search shops and items").waitFor({ timeout: 15000 });
  return { page, context };
}

const mapButton = (page) => page.getByRole("tab", { name: "Map" }).first();

test("phone's location off: says so, and one tap turns it on and opens the map", async () => {
  const { page, context } = await toBazaar("prompt");
  await mapButton(page).click();
  const sheet = page.getByTestId("location-help");
  await sheet.waitFor({ timeout: 10000 });
  assert.equal(await sheet.getAttribute("data-trouble"), "phone_off");
  const words = (await page.getByRole("dialog").innerText()).replace(/\s+/g, " ");
  assert.match(words, /Your phone's location is off/);
  assert.doesNotMatch(words, /blocked|browser settings/i, "nothing is blocked, so it doesn't say so");
  assert.equal(await page.getByTestId("location-help-steps").count(), 0);
  // They choose Turn on in Android's box this time.
  await page.evaluate(() => { window.__locOn = true; });
  await page.getByTestId("location-help-retry").click();
  await sheet.waitFor({ state: "detached", timeout: 10000 });
  await page.waitForFunction(() => [...document.querySelectorAll("button[role=tab]")].some((b) => b.innerText.trim() === "Map" && b.getAttribute("aria-selected") === "true"), null, { timeout: 10000 });
  await context.close();
});

test("really blocked: the three taps, and it carries on by itself once allowed", async () => {
  const { page, context } = await toBazaar("denied");
  await mapButton(page).click();
  const sheet = page.getByTestId("location-help");
  await sheet.waitFor({ timeout: 10000 });
  assert.equal(await sheet.getAttribute("data-trouble"), "blocked");
  assert.equal(await page.getByTestId("location-help-steps").locator("li").count(), 3);
  const asks = await page.evaluate(() => window.__asks);
  // They turn it on in the site's settings; nobody taps anything here.
  await page.evaluate(() => { window.__locOn = true; window.__setPerm("granted"); });
  await sheet.waitFor({ state: "detached", timeout: 10000 });
  assert.ok((await page.evaluate(() => window.__asks)) > asks, "asked again by itself");
  await context.close();
});

test("Not now closes it and leaves the list as it was", async () => {
  const { page, context } = await toBazaar("prompt");
  await mapButton(page).click();
  await page.getByTestId("location-help").waitFor({ timeout: 10000 });
  await page.getByTestId("location-help-later").click();
  await page.getByTestId("location-help").waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await page.getByPlaceholder("Search shops and items").count(), 1);
  await context.close();
});
