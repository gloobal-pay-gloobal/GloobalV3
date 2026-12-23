// One ID, one device (23 Dec 2026): when the server says this phone's
// session was replaced by a sign-in elsewhere, the phone goes back to the
// sign-in screen and says why in plain words, not "your session expired".
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openPage, login, ACCOUNTS, API_ORIGIN, teardown } from "./browser-harness.mjs";

after(teardown);

test("a phone signed out by a newer sign-in elsewhere is told so", async () => {
  const A = ACCOUNTS.india;
  const { page, context } = await openPage({ account: A });
  await login(page, A);
  // From now on the server answers as it does for a replaced token.
  await context.route(`${API_ORIGIN}/api/**`, (route) => route.fulfill({
    status: 401, contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ success: false, reason: "replaced", code: "auth_token_invalid", message: "Sign in to continue." })
  }));
  // The next thing the person does reaches the server (here: Profile).
  await page.getByRole("button", { name: "Profile", exact: true }).first().evaluate((n) => n.click());
  const words = page.getByText("Your GLOOBAL ID was opened on another phone or browser", { exact: false });
  await words.first().waitFor({ timeout: 30000 });
  const stored = await page.evaluate(() => localStorage.getItem("gloobal.session.v1"));
  assert.ok(!stored || !JSON.parse(stored).token, "the replaced token is still kept on the phone");
  await context.close();
});

// The phone opened fresh: the refusal can come before any screen listens
// for it, so the request layer keeps the reason until a screen has said it
// (App.jsx and Helloo read GLOOBAL_SIGNED_OUT_WHY_KEY when they start).
test("the request layer keeps 'replaced' until a screen has said it", async () => {
  const fs = await import("node:fs");
  const { chromium } = await import("playwright");
  const src = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const browser = await chromium.launch();
  const context = await browser.newContext();
  const PAGE = "https://app.gloobal.test/";
  await context.route(PAGE, (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>t</title>" }));
  await context.route(`${API_ORIGIN}/**`, (r) => r.fulfill({ status: 401, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ success: false, reason: "replaced", code: "auth_token_invalid" }) }));
  const page = await context.newPage();
  await page.goto(PAGE);
  await page.addScriptTag({ type: "module", content: `
    var session = { user: { symbolId: "S" } }; var token = "tok";
    function gloobalSessionReadRaw() { return session; }
    function gloobalAuthToken() { return token; }
    function gloobalAuthTokenSave(t) { token = t; }
    function gloobalAuthTokenClear() { token = null; }
    ${src("backend/services/storage/localCopy.js")}
    ${src("backend/services/api/httpClient.js")}
    window.T = { events: [], get: (p) => gloobalApiClient.get(p, { timeoutMs: 3000 }).then(() => "ok", (e) => e.status), token: () => token };
    window.addEventListener(GLOOBAL_SESSION_EXPIRED_EVENT, (e) => T.events.push(e.detail.reason));` });
  await page.waitForFunction(() => !!window.T);
  const out = await page.evaluate(async () => ({ status: await T.get("/api/profile/S"), why: localStorage.getItem("gloobal.signedOutWhy.v1"), token: T.token(), events: T.events }));
  assert.equal(out.status, 401);
  assert.equal(out.why, "replaced", "the reason was not kept for a screen that starts later");
  assert.equal(out.token, null, "the replaced token was kept");
  assert.deepEqual(out.events, ["replaced"]);
  const app = src("frontend/App.jsx");
  assert.match(app, /localStorage\.getItem\(GLOOBAL_SIGNED_OUT_WHY_KEY\) === "replaced"/, "GLOOBAL never says it on a fresh open");
  await browser.close();
});
