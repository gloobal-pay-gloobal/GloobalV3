// Step 4 of the 3 Dec 2026 audit fixes (connections), tested without a
// database.
//
//   node --test tests/safety-step4.test.mjs
//
// - GET /api/geo/search exists (audit C3) and POST
//   /api/sessions/sign-out-others exists (audit C6): both answer 401 to a
//   caller with no session, not 404. The real server is started with no
//   database; nothing here reaches one, or the outside place search.
// - A helper cannot sign the person they help out of their devices.
// - Admin reads each account's balance in that account's own currency
//   (audit C5).
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("a helper cannot sign the person they help out of their devices", () => {
  const care = require("../lib/care");
  assert.equal(care.refusedWhileHelping("POST", "/api/sessions/sign-out-others"), true);
  assert.equal(care.refusedWhileHelping("POST", "/API/Sessions/Sign-Out-Others"), true);
});

test("Admin reads a balance in the account's own currency", async (t) => {
  const Country = require("../models/Country");
  const was = Country.find;
  Country.find = () => ({ lean: async () => [] });
  t.after(() => { Country.find = was; });
  const { currencyOfAccount } = require("../lib/staffTools");
  // Stored as 'IN' (the default) but a +1 number: a US account.
  assert.equal(await currencyOfAccount({ countryIso: "IN", mobileNumber: "+12025550100" }), "USD");
  assert.equal(await currencyOfAccount({ countryIso: "IN", mobileNumber: "+919800000001" }), "INR");
  assert.equal(await currencyOfAccount(null), null);
});

function startServer() {
  const port = 5600 + Math.floor(Math.random() * 300);
  const env = { ...process.env, PORT: String(port), AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), RENDER: "true" };
  delete env.MONGO_URI;
  const child = spawn(process.execPath, ["server.js"], { cwd: serverDir, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const ready = new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = async () => {
      try { await fetch(`http://127.0.0.1:${port}/api/__nothing__`); resolve(); } catch (e) {
        if (child.exitCode !== null) return reject(new Error(`server exited: ${out.slice(-400)}`));
        if (Date.now() - started > 20000) return reject(new Error("server did not start"));
        setTimeout(tick, 200);
      }
    };
    tick();
  });
  return { port, child, ready };
}

test("the new routes exist and ask for a session", async (t) => {
  const s = startServer();
  t.after(() => s.child.kill());
  await s.ready;
  const search = await fetch(`http://127.0.0.1:${s.port}/api/geo/search?q=Jaipur`);
  assert.equal(search.status, 401);
  const out = await fetch(`http://127.0.0.1:${s.port}/api/sessions/sign-out-others`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ symbolId: "x" }) });
  assert.equal(out.status, 401);
  // A route that does not exist answers 404, so the two above are real.
  const none = await fetch(`http://127.0.0.1:${s.port}/api/geo/nowhere`);
  assert.equal(none.status, 404);
});
