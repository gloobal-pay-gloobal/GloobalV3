// Step 1 of the 3 Dec 2026 audit fixes, tested without a database.
//
//   node --test tests/safety-step1.test.mjs
//
// - The fixed prototype code may not open an account that already exists on
//   the live server, and real money cannot be switched on while it is in use
//   (lib/otpGuard.js, audit S1).
// - Wrong PINs count in two separate runs: sign-in and inside a session
//   (lib/pinLockout.js, audit S4).
// - A helper cannot slip past "not while helping" by changing letter case
//   (lib/care.js, audit S5).
// - Fingerprint / Face ID answers only GLOOBAL's own sites (audit S2).
//
// The last part starts the real server with no database at all: every check
// tested there answers before the database is ever asked.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "..");

const otpGuard = require("../lib/otpGuard");
const care = require("../lib/care");
const { createPinLockout } = require("../lib/pinLockout");

// ── lib/otpGuard.js ─────────────────────────────────────────────────────────
test("the fixed code never opens an existing account on the live server", () => {
  assert.equal(otpGuard.codeMayOpenExistingAccount({ env: { RENDER: "true" } }), false);
  assert.equal(otpGuard.codeMayOpenExistingAccount({ env: { NODE_ENV: "production" } }), false);
  // Local runs and tests keep the old behaviour.
  assert.equal(otpGuard.codeMayOpenExistingAccount({ env: {} }), true);
  // Once a real SMS provider is wired in, it may again.
  assert.equal(otpGuard.codeMayOpenExistingAccount({ env: { RENDER: "true" }, prototypeInUse: false }), true);
});

test("REAL_MONEY cannot be switched on while the code is the fixed one", () => {
  assert.equal(otpGuard.realMoneyRefusal({ env: {} }), "");
  assert.equal(otpGuard.realMoneyRefusal({ env: { REAL_MONEY: "false" } }), "");
  assert.match(otpGuard.realMoneyRefusal({ env: { REAL_MONEY: "true" } }), /fixed prototype code/);
  assert.match(otpGuard.realMoneyRefusal({ env: { REAL_MONEY: " TRUE " } }), /fixed prototype code/);
  assert.equal(otpGuard.realMoneyRefusal({ env: { REAL_MONEY: "true" }, prototypeInUse: false }), "");
});

// ── lib/care.js ─────────────────────────────────────────────────────────────
test("a helper is refused whatever the letter case or spelling of the path", () => {
  const refused = [
    "/api/pin/set", "/API/PIN/set", "/Api/Pin/Change", "/api/%70in/set", "//api/pin/set", "/api/pin/set/",
    "/api/passkey/register/options", "/API/PASSKEY/REGISTER/VERIFY", "/api/passkey/remove", "/api/Passkey/Remove",
    "/api/FACE/enroll", "/api/bank/OPEN", "/api/Profile/Change-Symbol-Id", "/API/ADMIN/today", "/api/care/People",
    "/api/pin/set?x=1",
  ];
  for (const p of refused) assert.equal(care.refusedWhileHelping("POST", p), true, p);
  const allowed = ["/api/pin/verify", "/API/PIN/VERIFY", "/api/pin/verify/", "/api/transactions/send", "/api/helloo/chats"];
  for (const p of allowed) assert.equal(care.refusedWhileHelping("POST", p), false, p);
  assert.equal(care.refusedWhileHelping("GET", "/API/CARE/ACTING"), false);
});

// ── lib/pinLockout.js, with an in-memory Pin model ─────────────────────────
// Just the operations the lockout uses: findById().select().lean(),
// updateOne(filter, { $set }), findOneAndUpdate(filter, { $inc }).lean().
function fakePinModel(initial) {
  const rows = new Map(initial.map((r) => [String(r._id), { failedAttempts: 0, lockedUntil: null, sessionFailedAttempts: 0, sessionLockedUntil: null, lastVerifiedAt: null, ...r }]));
  const matches = (row, filter) => Object.entries(filter).every(([k, v]) => {
    if (k === "_id") return String(row._id) === String(v);
    const have = row[k] ?? null;
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("$ne" in v && have === v.$ne) return false;
      if ("$lte" in v && !(have && new Date(have) <= v.$lte)) return false;
      return true;
    }
    return v === null ? have === null : String(have) === String(v);
  });
  const apply = (row, update) => {
    for (const [k, v] of Object.entries(update.$set || {})) row[k] = v;
    for (const [k, v] of Object.entries(update.$inc || {})) row[k] = (row[k] || 0) + v;
  };
  const q = (value) => ({ select() { return this; }, lean: async () => (value ? { ...value } : null) });
  return {
    rows,
    findById: (id) => q(rows.get(String(id))),
    async updateOne(filter, update) {
      for (const row of rows.values()) if (matches(row, filter)) { apply(row, update); return { modifiedCount: 1 }; }
      return { modifiedCount: 0 };
    },
    findOneAndUpdate(filter, update) {
      let found = null;
      for (const row of rows.values()) if (matches(row, filter)) { apply(row, update); found = row; break; }
      return q(found);
    },
  };
}

const record = (Pin, id) => ({ _id: id, userId: id, pinHash: "h" });

async function wrongPin(lock, Pin, id, lane) {
  const r = record(Pin, id);
  await lock.beginPinAttempt(r, lane);
  if (lock.pinLockRemainingMs(r) > 0) return "locked";
  await lock.registerPinFailure(r);
  return "wrong";
}

test("five wrong PINs at sign-in pause sign-in, but not the person's payments", async () => {
  const Pin = fakePinModel([{ _id: "u1", pinHash: "h" }]);
  const lock = createPinLockout({ Pin });
  for (let i = 0; i < 5; i += 1) assert.equal(await wrongPin(lock, Pin, "u1", "signin"), "wrong");
  assert.equal(await wrongPin(lock, Pin, "u1", "signin"), "locked", "sign-in is paused");
  // Inside the session the run is separate and untouched.
  const r = record(Pin, "u1");
  await lock.beginPinAttempt(r, "session");
  assert.equal(lock.pinLockRemainingMs(r), 0, "payments still go through");
  await lock.registerPinSuccess(r);
  const row = Pin.rows.get("u1");
  assert.equal(row.failedAttempts, 0, "a correct PIN ends the sign-in run too");
  assert.equal(row.lockedUntil, null);
  assert.ok(row.lastVerifiedAt instanceof Date);
});

test("five wrong PINs inside a session pause the session run only", async () => {
  const Pin = fakePinModel([{ _id: "u2", pinHash: "h" }]);
  const lock = createPinLockout({ Pin });
  for (let i = 0; i < 5; i += 1) assert.equal(await wrongPin(lock, Pin, "u2", "session"), "wrong");
  assert.equal(await wrongPin(lock, Pin, "u2", "session"), "locked");
  const r = record(Pin, "u2");
  await lock.beginPinAttempt(r, "signin");
  assert.equal(lock.pinLockRemainingMs(r), 0);
  await lock.registerPinSuccess(r);
  assert.equal(Pin.rows.get("u2").sessionLockedUntil, null);
  assert.equal(Pin.rows.get("u2").sessionFailedAttempts, 0);
});

test("the default run is the session run, and the lock message names no code reset", async () => {
  const Pin = fakePinModel([{ _id: "u3", pinHash: "h" }]);
  const lock = createPinLockout({ Pin });
  for (let i = 0; i < 5; i += 1) await wrongPin(lock, Pin, "u3", undefined);
  assert.ok(Pin.rows.get("u3").sessionLockedUntil instanceof Date);
  assert.equal(Pin.rows.get("u3").lockedUntil, null);
  const r = record(Pin, "u3");
  await lock.beginPinAttempt(r);
  const body = lock.pinLockoutResponse(r);
  assert.equal(body.status, 423);
  assert.ok(body.retryAfterSeconds > 0 && body.retryAfterSeconds <= 600);
  assert.doesNotMatch(body.message, /OTP|reset/i);
});

test("an elapsed pause ends that run: five more tries, not one", async () => {
  const past = new Date(Date.now() - 1000);
  const Pin = fakePinModel([{ _id: "u4", pinHash: "h", failedAttempts: 5, lockedUntil: past }]);
  const lock = createPinLockout({ Pin });
  assert.equal(await wrongPin(lock, Pin, "u4", "signin"), "wrong");
  assert.equal(Pin.rows.get("u4").failedAttempts, 1);
  assert.equal(Pin.rows.get("u4").lockedUntil, null);
});

// ── The real server, with no database ───────────────────────────────────────
function startServer(extraEnv = {}) {
  const port = 5600 + Math.floor(Math.random() * 300);
  const env = { ...process.env, PORT: String(port), AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), ...extraEnv };
  delete env.MONGO_URI; // never a real database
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
  return { port, child, ready, output: () => out };
}
const post = (port, p, body, headers = {}) => fetch(`http://127.0.0.1:${port}${p}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("the live server refuses PIN reset by code and pin_reset codes", async (t) => {
  const s = startServer({ RENDER: "true" });
  t.after(() => s.child.kill());
  await s.ready;
  const reset = await post(s.port, "/api/pin/reset", { symbolId: "x", mobileNumber: "+919999999999", newPin: "123456" });
  assert.equal(reset.status, 403);
  assert.equal((await reset.json()).code, "reset_by_code_off");
  const code = await post(s.port, "/api/otp/send", { mobileNumber: "+919999999999", purpose: "pin_reset" });
  assert.equal(code.status, 403);
  assert.equal((await code.json()).code, "reset_by_code_off");
});

test("fingerprint / Face ID answers only GLOOBAL's own sites", async (t) => {
  const s = startServer({ RENDER: "true" });
  t.after(() => s.child.kill());
  await s.ready;
  for (const p of ["/api/passkey/auth/options", "/api/passkey/auth/verify", "/api/passkey/register/options", "/api/payment-check/device/options"]) {
    const r = await post(s.port, p, { symbolId: "x" }, { Origin: "https://not-gloobal.example" });
    assert.equal(r.status, 403, p);
    assert.equal((await r.json()).code, "origin_not_allowed", p);
  }
});

test("adding fingerprint / Face ID needs a signed-in session first", async (t) => {
  const s = startServer({ RENDER: "true" });
  t.after(() => s.child.kill());
  await s.ready;
  const r = await post(s.port, "/api/passkey/register/options", { symbolId: "x" }, { Origin: "https://gloobalv3.netlify.app" });
  assert.equal(r.status, 401);
  const rm = await post(s.port, "/api/passkey/remove", { symbolId: "x", pin: "123456" }, { Origin: "https://gloobalv3.netlify.app" });
  assert.equal(rm.status, 401);
});

test("REAL_MONEY=true stops the server from starting while the code is fixed", async () => {
  const env = { ...process.env, PORT: "0", AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"), REAL_MONEY: "true", RENDER: "true" };
  delete env.MONGO_URI;
  const child = spawn(process.execPath, ["server.js"], { cwd: serverDir, env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => { child.kill(); resolve("still running"); }, 20000);
    child.on("exit", (c) => { clearTimeout(timer); resolve(c); });
  });
  assert.equal(code, 1);
  assert.match(out, /FATAL: REAL_MONEY is on/);
});
