// tests/sign-in-real-flow.test.mjs
//
// The whole of Sign in with GLOOBAL with nothing hand-faked in between:
// the sample tool (examples/sign-in-demo) on its own site, the REAL server
// code (server/lib/signInWithGloobal.js, mounted in Express) answering for
// the API, and GLOOBAL's REAL screens (the built bundle) where the person
// signs in to GLOOBAL with their PIN and taps Allow. Only two things are
// stood in for: the database (in-memory models) and the phone's
// fingerprint / face check (headless Chrome has no sensor), which is
// marked as done.
//
//   node --test tests/sign-in-real-flow.test.mjs
//   SHOT=/some/folder node --test tests/sign-in-real-flow.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";
import { buildOnce, openPage, teardown, login, ACCOUNTS, API_ORIGIN, ROOT_DIR } from "./browser-harness.mjs";

const require = createRequire(import.meta.url);
const express = require("../server/node_modules/express");
const { createSignInWithGloobal, openCors } = require("../server/lib/signInWithGloobal.js");
const A = ACCOUNTS.india;
const SHOT = process.env.SHOT || "";
const TOOL = "https://quiz.example";

before(async () => { await buildOnce(); });
after(async () => { await teardown(); });

async function realServer(appUrl) {
  const m = { ToolApp: fakeModel(), ToolGrant: fakeModel(), ToolAuth: fakeModel(), ToolToken: fakeModel(), SigningKey: fakeModel(), ToolSubject: fakeModel({ unique: [["clientId", "userId"], ["clientId", "symbols"]] }), User: fakeModel() };
  const builder = await m.User.create({ fullName: "Ravi Kumar", symbolId: "□■□■□■○△○△○△" });
  const person = await m.User.create({ fullName: A.fullName, symbolId: A.symbolId });
  let checked = true;
  const sig = createSignInWithGloobal({
    ...m, secret: "real-flow", issuer: API_ORIGIN, appUrl,
    personCheckedUntil: async () => (checked ? new Date(Date.now() + 60000) : null),
  });
  const app = express();
  app.use(express.json());
  app.use(openCors);
  // GLOOBAL's own pages call /api with the person's token, from the GLOOBAL origin.
  app.use("/api", (req, res, next) => {
    res.set("Access-Control-Allow-Origin", req.get("origin") || "*");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    if (req.method === "OPTIONS") return res.status(204).end();
    return next();
  });
  sig.mount(app, (req, res, next) => { req.authUser = { _id: person._id }; next(); }, { urlencoded: express.urlencoded({ extended: false }) });
  const server = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  const { app: tool } = await sig.makeApp(builder._id, { name: "Daily Quiz", about: "A five-minute quiz every morning.", homeUrl: TOOL, redirectUris: [`${TOOL}/demo/`], publicClient: true });
  return { sig, m, person, tool, server, base: `http://127.0.0.1:${server.address().port}`, setChecked: (v) => { checked = v; } };
}

// Send the API's sign-in paths to the real server code.
async function forward(context, base, calls) {
  const handler = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    calls.push(`${req.method()} ${url.pathname}`);
    const headers = {};
    for (const [k, v] of Object.entries(req.headers())) if (["authorization", "content-type", "origin", "access-control-request-method"].includes(k)) headers[k] = v;
    const res = await fetch(base + url.pathname + url.search, { method: req.method(), headers, body: ["GET", "HEAD", "OPTIONS"].includes(req.method()) ? undefined : req.postDataBuffer(), redirect: "manual" });
    const out = {};
    res.headers.forEach((v, k) => { out[k] = v; });
    return route.fulfill({ status: res.status, headers: out, body: Buffer.from(await res.arrayBuffer()) });
  };
  await context.route(`${API_ORIGIN}/api/tools/**`, handler);
  await context.route(`${API_ORIGIN}/oauth/**`, handler);
  await context.route(`${API_ORIGIN}/.well-known/**`, handler);
}

function serveTool(context, clientId) {
  const html = fs.readFileSync(path.join(ROOT_DIR, "examples/sign-in-demo/index.html"), "utf8")
    .replace('const ISSUER = "https://gloobal-pay.onrender.com";', `const ISSUER = "${API_ORIGIN}";`)
    .replace('const CLIENT_ID = "gt_PUT_YOUR_CLIENT_ID_HERE";', `const CLIENT_ID = "${clientId}";`);
  return context.route(`${TOOL}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
}

test("real screens, real server code: the tool → GLOOBAL (PIN sign-in, Allow) → back in the tool, checked and signed in", async () => {
  const opened = await openPage({ account: A, deviceScaleFactor: SHOT ? 2 : 1 });
  const { page, context, origin, errors } = opened;
  const srv = await realServer(origin);
  const calls = [];
  try {
    await forward(context, srv.base, calls);
    await serveTool(context, srv.tool.clientId);

    await page.goto(`${TOOL}/demo/`);
    await page.locator("#go").click();
    // On GLOOBAL now: sign in with the PIN, then the Allow screen.
    await page.waitForURL((u) => u.toString().startsWith(origin), { timeout: 15000 });
    await page.waitForSelector("#root *", { timeout: 15000 });
    await login(page, A);
    await page.getByTestId("signin-app-name").waitFor({ timeout: 20000 });
    assert.equal(await page.getByTestId("signin-app-name").innerText(), "Daily Quiz");
    assert.match(await page.getByTestId("signin-app-by").innerText(), /quiz\.example · made by Ravi Kumar/);
    assert.equal(await page.getByTestId("signin-share-profile").getAttribute("aria-checked"), "true");
    if (SHOT) await page.screenshot({ path: `${SHOT}/real-1-allow.png` });
    await page.getByTestId("signin-allow-go").evaluate((n) => n.click());

    // Back in the tool: it swapped the code, checked the signature, asked who.
    await page.locator("#signed-in").waitFor({ timeout: 20000 });
    assert.equal(await page.locator("#name").innerText(), A.fullName);
    assert.equal(await page.locator("#check").innerText(), "Signature checked");
    assert.equal(await page.locator("#human").innerText(), "Yes, verified by GLOOBAL");
    assert.equal(await page.locator("#sub").innerText(), (await srv.sig.subjectFor(srv.person._id, srv.tool.clientId)).sub);
    if (SHOT) await page.screenshot({ path: `${SHOT}/real-2-back-in-tool.png` });
    for (const want of ["GET /oauth/authorize", "GET /api/tools/signin/", "POST /api/tools/signin/", "POST /oauth/token", "GET /oauth/jwks", "GET /oauth/userinfo"]) {
      assert.ok(calls.some((c) => c.startsWith(want)), `${want} reached the real server code`);
    }
    // The person's side: the app is listed; removing it ends the tool's access.
    assert.equal((await srv.sig.connected(srv.person._id)).length, 1);
    assert.deepEqual(errors, []);
  } finally { srv.server.close(); await context.close(); }
});

test("real server code: not checked with fingerprint / face → the screen asks for it and nothing is shared", async () => {
  const opened = await openPage({ account: A });
  const { page, context, origin } = opened;
  const srv = await realServer(origin);
  srv.setChecked(false);
  const calls = [];
  try {
    await forward(context, srv.base, calls);
    await serveTool(context, srv.tool.clientId);
    await page.goto(`${TOOL}/demo/`);
    await page.locator("#go").click();
    await page.waitForURL((u) => u.toString().startsWith(origin), { timeout: 15000 });
    await page.waitForSelector("#root *", { timeout: 15000 });
    await login(page, A);
    await page.getByTestId("signin-app-name").waitFor({ timeout: 20000 });
    assert.match(await page.getByTestId("signin-allow-go").innerText(), /fingerprint \/ Face ID/);
    await page.getByTestId("signin-allow-go").evaluate((n) => n.click());
    // Headless Chrome has no sensor: the screen says so and stays.
    await page.getByTestId("signin-msg").waitFor({ timeout: 15000 });
    assert.ok(page.url().startsWith(origin), "still on GLOOBAL");
    assert.ok(!calls.some((c) => c.endsWith("/allow")), "never allowed without the check");
    assert.equal(srv.m.ToolGrant.rows.length, 0);
  } finally { srv.server.close(); await context.close(); }
});
