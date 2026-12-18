// tests/sign-in-demo-e2e.test.mjs
//
// The sample tool (examples/sign-in-demo/index.html) against the real
// sign-in code (server/lib/signInWithGloobal.js, on in-memory models), in a
// real browser: the tool's button → GLOOBAL's authorize → the person says
// yes → back to the tool, which swaps the code with PKCE, checks the ID
// token's RS256 signature against the published key, and asks who it is.
//
//   node --test tests/sign-in-demo-e2e.test.mjs
//   SHOT=/some/folder node --test tests/sign-in-demo-e2e.test.mjs   (pictures)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const express = require("../server/node_modules/express");
const { createSignInWithGloobal, openCors } = require("../server/lib/signInWithGloobal.js");
const SHOT = process.env.SHOT || "";

test("the sample tool signs a person in with GLOOBAL, end to end, and checks the ID token itself", async () => {
  const m = { ToolApp: fakeModel(), ToolGrant: fakeModel(), ToolAuth: fakeModel(), ToolToken: fakeModel(), SigningKey: fakeModel(), ToolSubject: fakeModel({ unique: [["clientId", "userId"], ["clientId", "symbols"]] }), User: fakeModel() };
  const builder = await m.User.create({ fullName: "Ravi Kumar", symbolId: "□■□■□■○△○△○△" });
  const person = await m.User.create({ fullName: "Asha Raman", symbolId: "■■■□□□○○○△△△" });

  const app = express();
  app.use(express.json());
  app.use(openCors);
  const server = await new Promise((ok) => { const s = app.listen(0, "127.0.0.1", () => ok(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  // The tool lives on a different origin from GLOOBAL, as a real one would.
  const toolApp = express();
  const toolServer = await new Promise((ok) => { const s = toolApp.listen(0, "localhost", () => ok(s)); });
  const toolBase = `http://localhost:${toolServer.address().port}`;

  const sig = createSignInWithGloobal({
    ...m, secret: "e2e-secret", issuer: base, appUrl: `${base}/app`,
    personCheckedUntil: async () => new Date(Date.now() + 60000),
  });
  sig.mount(app, (req, res, next) => { req.authUser = { _id: person._id }; next(); }, { urlencoded: express.urlencoded({ extended: false }) });
  const { app: tool } = await sig.makeApp(builder._id, { name: "Daily Quiz", redirectUris: [`${toolBase}/demo/`], publicClient: true });

  // GLOOBAL's own app, cut down to the one thing that matters here: the
  // person (already signed in) says yes, keeping their name shared.
  app.get("/app/", (req, res) => res.type("html").send(`<!doctype html><title>GLOOBAL</title><p id="allowing">Allowing…</p><script>
    const id = new URLSearchParams(location.search).get("signin");
    fetch("/api/tools/signin/" + id + "/allow", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scopes: ["profile"] }) })
      .then((r) => r.json()).then((r) => location.assign(r.redirect));
  </script>`));
  const html = fs.readFileSync(path.join(ROOT, "examples/sign-in-demo/index.html"), "utf8")
    .replace('const ISSUER = "https://gloobal-pay.onrender.com";', `const ISSUER = "${base}";`)
    .replace('const CLIENT_ID = "gt_PUT_YOUR_CLIENT_ID_HERE";', `const CLIENT_ID = "${tool.clientId}";`);
  assert.ok(html.includes(base) && html.includes(tool.clientId), "the sample's two settings were found");
  toolApp.get("/demo/", (req, res) => res.type("html").send(html));

  const { chromium } = await import("playwright");
  const browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {});
  try {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: SHOT ? 2 : 1 })).newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${toolBase}/demo/`);
    await page.locator("#go").waitFor();
    if (SHOT) await page.screenshot({ path: `${SHOT}/6-tool-button.png` });
    await page.locator("#go").click();
    await page.locator("#signed-in").waitFor({ timeout: 20000 });
    assert.equal(await page.locator("#human").innerText(), "Yes, verified by GLOOBAL");
    assert.equal(await page.locator("#name").innerText(), "Asha Raman");
    assert.equal(await page.locator("#check").innerText(), "Signature checked");
    assert.equal(await page.locator("#sub").innerText(), (await sig.subjectFor(person._id, tool.clientId)).sub);
    assert.ok(!page.url().includes("code="), "the code is cleared from the address");
    if (SHOT) await page.screenshot({ path: `${SHOT}/7-tool-signed-in.png` });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close(); toolServer.close();
  }
});
