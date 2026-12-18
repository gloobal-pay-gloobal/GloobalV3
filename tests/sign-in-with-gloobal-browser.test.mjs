// tests/sign-in-with-gloobal-browser.test.mjs
//
// Sign in with GLOOBAL, as a person sees it: an app sends them to
// GLOOBAL (?signin=), they see who made it and what it will know, untick
// what they don't want shared, allow, and land back in the app. Then
// Security lists the app and takes it back; Build with GLOOBAL makes one.
//
//   node --test tests/sign-in-with-gloobal-browser.test.mjs
//   SHOT=/some/folder node --test tests/sign-in-with-gloobal-browser.test.mjs   (pictures)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { buildOnce, openPage, teardown, login, ACCOUNTS, API_ORIGIN } from "./browser-harness.mjs";

const A = ACCOUNTS.india;
const SHOT = process.env.SHOT || "";
const REQ = "rq_Ab12Cd34Ef56Gh78";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

const tap = async (locator) => { await locator.waitFor({ timeout: 20000 }); await locator.evaluate((n) => n.click()); };
const json = (route, status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function withTools(opened) {
  const { context } = opened;
  const calls = [];
  const state = {
    connected: [{ clientId: "gt_quiz", appId: "●■○=−+×□■●○=+−×□●■○=", name: "Daily Quiz", home: "quiz.example", scopes: ["openid", "profile"], messages: { needed: true, offers: false }, since: "2026-12-01T10:00:00Z", lastUsedAt: "2026-12-17T09:00:00Z" }],
    offers: [],
    apps: [],
  };
  await context.route(`${API_ORIGIN}/api/tools/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const body = req.method() === "GET" || req.method() === "DELETE" ? null : req.postDataJSON();
    calls.push({ method: req.method(), path: url.pathname, body });
    if (url.pathname === `/api/tools/signin/${REQ}`) {
      return json(route, 200, { success: true, app: { name: "Daily Quiz", about: "A five-minute quiz every morning.", home: "quiz.example", backTo: "quiz.example", by: "Ravi Kumar" }, asks: ["openid", "profile", "gloobal_id"], before: null, messages: { needed: false, offers: false }, verified: true, checked: true });
    }
    if (url.pathname === `/api/tools/signin/${REQ}/allow`) return json(route, 200, { success: true, redirect: "https://quiz.example/cb?code=c0de&state=s1" });
    if (url.pathname === `/api/tools/signin/${REQ}/deny`) return json(route, 200, { success: true, redirect: "https://quiz.example/cb?error=access_denied&state=s1" });
    if (url.pathname === "/api/tools/connected") return json(route, 200, { success: true, apps: state.connected });
    const settings = url.pathname.match(/^\/api\/tools\/inbox\/([^/]+)\/settings$/);
    if (settings) {
      const a = state.connected.find((x) => x.clientId === settings[1]);
      a.messages = Object.assign({}, a.messages, body);
      return json(route, 200, { success: true, settings: a.messages });
    }
    const offers = url.pathname.match(/^\/api\/tools\/apps\/([^/]+)\/offers$/);
    if (offers && req.method() === "GET") return json(route, 200, { success: true, terms: { currency: "INR", price: 0.5, seconds: 5, budgetMin: 10, budgetMax: 100000, people: 42 }, offers: state.offers });
    if (offers && req.method() === "POST") {
      if (body.pin !== A.pin) return json(route, 401, { success: false, code: "bad_pin", message: "That PIN is not right." });
      const o = { id: "of1", title: body.title, text: body.text, link: body.link, currency: "INR", price: 0.5, budget: body.budget, spent: 0, readers: 0, status: "active", sentTo: 20 };
      state.offers.unshift(o);
      return json(route, 200, { success: true, offer: o, sentTo: 20 });
    }
    if (url.pathname.startsWith("/api/tools/connected/") && req.method() === "DELETE") {
      state.connected = state.connected.filter((a) => a.clientId !== url.pathname.split("/").pop());
      return json(route, 200, { success: true, ok: true });
    }
    if (url.pathname === "/api/tools/apps" && req.method() === "GET") return json(route, 200, { success: true, apps: state.apps });
    if (url.pathname === "/api/tools/apps" && req.method() === "POST") {
      const app = { clientId: "gt_9f3a1c0b7e2d4a6b8c10", name: body.name, about: body.about, homeUrl: body.homeUrl, redirectUris: String(body.redirectUris).split(/\s+/).filter(Boolean), publicClient: !!body.publicClient, status: "active" };
      state.apps.unshift(app);
      return json(route, 200, { success: true, app, clientSecret: "gts_kQ2v9XbZ1mN4pR7sT0uW3yA6cE8gJ5hL" });
    }
    return route.fallback();
  });
  // The app the person is sent back to.
  await context.route("https://quiz.example/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Daily Quiz</title><h1 id='back'>Back in Daily Quiz</h1>" }));
  return { calls, state };
}

test("an app sends the person to GLOOBAL: who made it, what it will know, allow, and back to the app", async () => {
  const opened = await openPage({ account: A, deviceScaleFactor: SHOT ? 2 : 1 });
  const { page, origin, errors } = opened;
  const { calls } = await withTools(opened);
  try {
    await page.goto(`${origin}/?signin=${REQ}`);
    await page.waitForSelector("#root *", { timeout: 15000 });
    await login(page, A);
    await page.getByTestId("signin-allow").waitFor({ timeout: 20000 });
    await page.getByTestId("signin-app-name").waitFor();
    assert.equal(await page.getByTestId("signin-app-name").innerText(), "Daily Quiz");
    assert.match(await page.getByTestId("signin-app-by").innerText(), /made by Ravi Kumar, a verified GLOOBAL ID/);
    assert.match(await page.getByTestId("signin-never").innerText(), /no password/i);
    assert.ok(!page.url().includes("signin="), "the address no longer carries the sign-in");
    // First visit: the name is on, the GLOOBAL ID itself off. The person
    // turns the ID on and off again to check.
    assert.equal(await page.getByTestId("signin-share-profile").getAttribute("aria-checked"), "true");
    assert.equal(await page.getByTestId("signin-share-gloobal_id").getAttribute("aria-checked"), "false");
    await tap(page.getByTestId("signin-share-gloobal_id"));
    assert.equal(await page.getByTestId("signin-share-gloobal_id").getAttribute("aria-checked"), "true");
    await tap(page.getByTestId("signin-share-gloobal_id"));
    assert.equal(await page.getByTestId("signin-share-gloobal_id").getAttribute("aria-checked"), "false");
    // Messages on Helloo: both off until turned on; she allows the needed ones.
    assert.equal(await page.getByTestId("signin-msg-needed").getAttribute("aria-checked"), "false");
    assert.equal(await page.getByTestId("signin-msg-offers").getAttribute("aria-checked"), "false");
    await tap(page.getByTestId("signin-msg-needed"));
    if (SHOT) await page.screenshot({ path: `${SHOT}/1-allow.png`, fullPage: true });
    if (SHOT) { await page.getByTestId("signin-messages").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOT}/1b-allow-messages.png` }); }
    await tap(page.getByTestId("signin-allow-go"));
    await page.waitForURL(/quiz\.example\/cb\?code=c0de/, { timeout: 15000 });
    const allowCall = calls.find((c) => c.path.endsWith("/allow"));
    assert.deepEqual(allowCall.body, { scopes: ["profile"], messages: { needed: true, offers: false } }, "only what was left on is shared, and only the messages she allowed");
    assert.deepEqual(errors, []);
  } finally { await opened.context.close(); }
});

test("Security: the apps you signed in to, one taken back; Build with GLOOBAL makes an app and shows the secret once", async () => {
  const opened = await openPage({ account: A, deviceScaleFactor: SHOT ? 2 : 1 });
  const { page, errors } = opened;
  const { calls } = await withTools(opened);
  try {
    await login(page, A);
    await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
    await page.getByRole("button", { name: "Security", exact: true }).click({ force: true });
    await page.getByTestId("security-connected-apps").waitFor({ timeout: 15000 });
    await page.waitForFunction(() => /1 app, no passwords/.test(document.querySelector('[data-testid="security-connected-apps-line"]')?.textContent || ""), null, { timeout: 15000 });
    await page.getByTestId("security-build").scrollIntoViewIfNeeded();
    if (SHOT) await page.screenshot({ path: `${SHOT}/2-security.png` });

    await tap(page.getByTestId("security-connected-apps"));
    await page.getByTestId("connected-app").waitFor();
    assert.match(await page.getByTestId("connected-app").innerText(), /Knows: a verified person, your name/);
    assert.equal(await page.getByTestId("connected-app-id").getAttribute("aria-label"), "●■○= −+×□ ■●○= +−×□ ●■○=", "the ID in fours, like a transaction ID");
    // Her Helloo switches for the app, turned here too.
    assert.equal(await page.getByTestId("connected-app-needed").getAttribute("aria-checked"), "true");
    await tap(page.getByTestId("connected-app-offers"));
    await page.waitForFunction(() => document.querySelector('[data-testid="connected-app-offers"]')?.getAttribute("aria-checked") === "true");
    assert.ok(calls.some((c) => c.path === "/api/tools/inbox/gt_quiz/settings" && c.body.offers === true));
    if (SHOT) await page.screenshot({ path: `${SHOT}/3-connected.png` });
    await tap(page.getByTestId("connected-app-remove"));
    assert.equal(await page.getByTestId("connected-app-remove").innerText(), "Tap to remove");
    await tap(page.getByTestId("connected-app-remove"));
    await page.getByTestId("connected-apps-empty").waitFor();
    assert.ok(calls.some((c) => c.method === "DELETE" && c.path === "/api/tools/connected/gt_quiz"));
    await tap(page.getByTestId("connected-apps-close"));

    await tap(page.getByTestId("security-build"));
    await tap(page.getByTestId("tools-build-new"));
    await page.getByTestId("tools-build-name").fill("Daily Quiz");
    await page.getByTestId("tools-build-about").fill("A five-minute quiz every morning.");
    await page.getByTestId("tools-build-home").fill("https://quiz.example");
    await page.getByTestId("tools-build-redirects").fill("https://quiz.example/cb");
    if (SHOT) await page.screenshot({ path: `${SHOT}/4-build-form.png` });
    await tap(page.getByTestId("tools-build-save"));
    await page.getByTestId("tools-build-made").waitFor();
    assert.equal(await page.getByTestId("tools-build-client-id").innerText(), "gt_9f3a1c0b7e2d4a6b8c10");
    assert.match(await page.getByTestId("tools-build-secret").innerText(), /^gts_/);
    assert.match(await page.getByTestId("tools-build-conf").innerText(), /\/\.well-known\/openid-configuration$/);
    if (SHOT) await page.screenshot({ path: `${SHOT}/5-build-made.png` });
    assert.deepEqual(errors, []);
  } finally { await opened.context.close(); }
});

test("the Allow screen fits a small phone (320x568): nothing off the side, the buttons reachable", async () => {
  const opened = await openPage({ account: A, deviceScaleFactor: SHOT ? 2 : 1 });
  const { page, origin, errors } = opened;
  await withTools(opened);
  try {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`${origin}/?signin=${REQ}`);
    await page.waitForSelector("#root *", { timeout: 15000 });
    await login(page, A);
    await page.getByTestId("signin-app-name").waitFor({ timeout: 20000 });
    const wide = await page.evaluate(() => document.scrollingElement.scrollWidth);
    assert.ok(wide <= 321, `scrolls sideways (${wide})`);
    const off = await page.evaluate(() => [...document.querySelectorAll('[data-testid="signin-allow"] button, [data-testid="signin-allow"] [role=switch]')].map((b) => b.getBoundingClientRect()).filter((r) => r.width && (r.left < -0.5 || r.right > 320.5)).length);
    assert.equal(off, 0);
    await page.getByTestId("signin-allow-go").scrollIntoViewIfNeeded();
    if (SHOT) await page.screenshot({ path: `${SHOT}/8-allow-small.png` });
    assert.deepEqual(errors, []);
  } finally { await opened.context.close(); }
});

test("signing in to GLOOBAL first, with a reload on the way, still lands on the Allow screen; Don't allow goes back to the app", async () => {
  const opened = await openPage({ account: A });
  const { page, origin, errors } = opened;
  const { calls } = await withTools(opened);
  try {
    await page.goto(`${origin}/?signin=${REQ}`);
    await page.waitForSelector("#root *", { timeout: 15000 });
    await page.reload();
    await page.waitForSelector("#root *", { timeout: 15000 });
    await login(page, A);
    await page.getByTestId("signin-app-name").waitFor({ timeout: 20000 });
    await tap(page.getByTestId("signin-deny"));
    await page.waitForURL(/quiz\.example\/cb\?error=access_denied/, { timeout: 15000 });
    assert.ok(calls.some((c) => c.path.endsWith("/deny")));
    // Back in GLOOBAL later (same tab): the answered sign-in doesn't come back.
    await page.goto(`${origin}/`);
    await page.waitForSelector("#root *", { timeout: 15000 });
    assert.equal(await page.evaluate(() => sessionStorage.getItem("gloobal.signin.v1")), null);
    assert.deepEqual(errors, []);
  } finally { await opened.context.close(); }
});

test("an expired sign-in says so plainly, with a way out", async () => {
  const opened = await openPage({ account: A });
  const { page, origin, context } = opened;
  await context.route(`${API_ORIGIN}/api/tools/signin/**`, (route) => json(route, 404, { success: false, code: "expired", message: "This sign-in has run out. Go back to the app and tap Sign in with GLOOBAL again." }));
  try {
    await page.goto(`${origin}/?signin=${REQ}`);
    await page.waitForSelector("#root *", { timeout: 15000 });
    await login(page, A);
    await page.getByTestId("signin-error").waitFor({ timeout: 20000 });
    assert.match(await page.getByTestId("signin-error").innerText(), /run out/);
    await tap(page.getByTestId("signin-error-close"));
    await page.getByTestId("signin-allow").waitFor({ state: "detached", timeout: 10000 });
  } finally { await context.close(); }
});

test("Build with GLOOBAL: an app's offer, approved with the PIN, sent to the people who allow offers", async () => {
  const opened = await openPage({ account: A, deviceScaleFactor: SHOT ? 2 : 1 });
  const { page, errors } = opened;
  const { calls, state } = await withTools(opened);
  state.apps = [{ clientId: "gt_9f3a1c0b7e2d4a6b8c10", name: "Daily Quiz", about: "", homeUrl: "https://quiz.example", redirectUris: ["https://quiz.example/cb"], publicClient: false, status: "active" }];
  try {
    await login(page, A);
    await page.getByRole("button", { name: "Profile", exact: true }).click({ force: true });
    await page.getByRole("button", { name: "Security", exact: true }).click({ force: true });
    await tap(page.getByTestId("security-build"));
    await page.getByTestId("tools-offer-terms").waitFor({ timeout: 15000 });
    assert.match(await page.getByTestId("tools-offer-terms").innerText(), /42 people allow offers/);
    await tap(page.getByTestId("tools-offer-new"));
    await page.getByTestId("tools-offer-title").fill("20% off this week");
    await page.getByTestId("tools-offer-text").fill("Premium quizzes, a fifth off until Sunday.");
    await page.getByTestId("tools-offer-budget").fill("10");
    await tap(page.getByTestId("tools-offer-pin"));
    for (const d of A.pin) await tap(page.getByTestId(`pin-key-${d}`));
    await page.getByTestId("tools-offer-pin-sheet").waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("tools-offer-form").scrollIntoViewIfNeeded();
    if (SHOT) await page.screenshot({ path: `${SHOT}/9-offer-form.png` });
    await tap(page.getByTestId("tools-offer-send"));
    await page.getByTestId("tools-offer-note").waitFor();
    assert.match(await page.getByTestId("tools-offer-note").innerText(), /Sent to 20 people/);
    const sent = calls.find((c) => c.method === "POST" && c.path.endsWith("/offers"));
    assert.deepEqual([sent.body.title, sent.body.budget, sent.body.pin], ["20% off this week", 10, A.pin]);
    await page.getByTestId("tools-offer-row").waitFor();
    if (SHOT) await page.screenshot({ path: `${SHOT}/10-offer-sent.png` });
    assert.deepEqual(errors, []);
  } finally { await opened.context.close(); }
});
