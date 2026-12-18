// Paying with no internet (18 Dec 2026), end to end against a real server and
// database, through the real send route: Asha sets ₹200 aside with her PIN;
// her "phone" (WebCrypto, as in a real phone) signs notes; the shop brings
// one in and is paid from GLOOBAL Offline Pockets; the same note again pays
// nothing; a tampered phone's double spend is paid from her balance and
// switches her offline off; emptying returns what is left.
//
//   cd server && node tests/offline-pay-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_offline_pay_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5291";
process.env.PROTOTYPE_TRANSACTION_MAX_AMOUNT = "50000000";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";
process.env.OFFLINE_PAY = "on";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const OfflinePocket = require(join(BACKEND, "models/OfflinePocket"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) => Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";
const ACCOUNTS = [
  { key: "A", id: symbolId(61), mobile: "+919000000961", name: "Asha Offline", opening: 1000 },
  { key: "S", id: symbolId(62), mobile: "+919000000962", name: "Chai Stall", opening: 0 },
  { key: "F", id: symbolId(63), mobile: "+919000000963", name: "Fruit Cart", opening: 0 },
];
const byKey = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a]));
const tokens = {}; const userIds = {};
const call = async (method, path, { body, token } = {}) => {
  const h = {};
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (token) h.Authorization = `Bearer ${token}`;
  const r = await fetch(`${BASE}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let parsed = null; try { parsed = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: parsed };
};
let failures = 0;
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };
const j = (v) => JSON.stringify(v);
const balanceOf = async (key) => Number((await User.findById(userIds[key]).select("balance").lean()).balance) || 0;
const b64u = (b) => Buffer.from(b).toString("base64url");
const subtle = crypto.webcrypto.subtle;

async function phone() {
  const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const jwk = await subtle.exportKey("jwk", pair.publicKey);
  let n = 0;
  return {
    jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    async note(cert, amount, to) {
      const p = JSON.parse(Buffer.from(cert.split(".")[0], "base64url").toString()).p;
      const body = b64u(JSON.stringify({ p, n: ++n, a: amount, t: to, m: Date.now() }));
      const sig = b64u(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Buffer.from(body)));
      return `GLOOBAL-OFFLINE:${cert}~${body}.${sig}`;
    },
  };
}

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await mongoose.connection.db.dropDatabase();
  await User.init();
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const a of ACCOUNTS) {
    await call("POST", "/api/otp/send", { body: { mobileNumber: a.mobile, purpose: "registration" } });
    await call("POST", "/api/otp/verify", { body: { mobileNumber: a.mobile, otp: "123456", purpose: "registration" } });
    const r = await call("POST", "/api/register-symbol", { body: { fullName: a.name, mobileNumber: a.mobile, symbolId: a.id, countryIso: "IN" } });
    tokens[a.key] = r.body?.token;
    if (!tokens[a.key]) throw new Error(`could not register ${a.key}: ${j(r.body)}`);
    await call("POST", "/api/pin/set", { body: { symbolId: a.id, pin: PIN }, token: tokens[a.key] });
    const u = await User.findOneAndUpdate({ symbolId: a.id }, { $set: { countryIso: "IN", balance: a.opening, cashbackRate: 0, hoomanShareRate: null } }, { returnDocument: "after" }).lean();
    userIds[a.key] = String(u._id);
  }
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);

  console.log("\n1. setting ₹200 aside, with the PIN");
  const ph = await phone();
  const wrong = await call("POST", "/api/offline/pocket", { token: tokens.A, body: { amount: 200, pin: "000000", deviceKey: ph.jwk } });
  check("a wrong PIN sets nothing aside", wrong.status >= 400 && (await balanceOf("A")) === 1000, j(wrong.body));
  const fund = await call("POST", "/api/offline/pocket", { token: tokens.A, body: { amount: 200, pin: PIN, deviceKey: ph.jwk } });
  const cert = fund.body?.pocket?.cert;
  check("set aside: ₹200 left, a certificate for this phone", fund.status === 200 && fund.body.pocket.left === 200 && !!cert, j(fund.body));
  check("₹200 moved out of her balance", (await balanceOf("A")) === 800, String(await balanceOf("A")));

  console.log("\n2. a note brought in pays the shop, once");
  const tea = await ph.note(cert, 40, byKey.S.id);
  const r1 = await call("POST", "/api/offline/notes", { token: tokens.S, body: { notes: [tea] } });
  check("paid from the pocket", r1.status === 200 && r1.body.results[0].status === "paid" && r1.body.results[0].paidFrom === "pocket", j(r1.body));
  check("the shop has ₹40", (await balanceOf("S")) === 40, String(await balanceOf("S")));
  const r2 = await call("POST", "/api/offline/notes", { token: tokens.A, body: { notes: [tea] } });
  check("the same note from her phone: nothing more", r2.body?.results?.[0]?.status === "paid" && (await balanceOf("S")) === 40, j(r2.body));
  const st = await call("GET", "/api/offline/pocket", { token: tokens.A });
  check("₹160 left in the pocket", st.body?.pocket?.left === 160, j(st.body?.pocket));

  console.log("\n3. a tampered phone spends past the pocket");
  const big1 = await ph.note(cert, 150, byKey.F.id);
  const big2 = await ph.note(cert, 100, byKey.S.id);
  await call("POST", "/api/offline/notes", { token: tokens.F, body: { notes: [big1] } });
  const over = await call("POST", "/api/offline/notes", { token: tokens.S, body: { notes: [big2] } });
  check("still paid, from her own balance", over.body?.results?.[0]?.status === "over" && over.body.results[0].paidFrom === "balance", j(over.body));
  check("both shops paid", (await balanceOf("F")) === 150 && (await balanceOf("S")) === 140, `${await balanceOf("F")} / ${await balanceOf("S")}`);
  check("₹100 came from her balance", (await balanceOf("A")) === 700, String(await balanceOf("A")));
  check("her offline is switched off", (await OfflinePocket.findOne({ userId: userIds.A }).lean()).status === "blocked", "");
  const again = await call("POST", "/api/offline/pocket", { token: tokens.A, body: { amount: 200, pin: PIN, deviceKey: ph.jwk } });
  check("she can't set money aside again", again.body?.code === "offline_off", j(again.body));

  console.log("\n4. emptying a pocket");
  const ph2 = await phone();
  const f2 = await call("POST", "/api/offline/pocket", { token: tokens.F, body: { amount: 100, pin: PIN, deviceKey: ph2.jwk } });
  const fruitBefore = await balanceOf("F");
  await call("POST", "/api/offline/notes", { token: tokens.F, body: { notes: [await ph2.note(f2.body?.pocket?.cert, 30, byKey.S.id)] } });
  const other = await call("POST", "/api/offline/pocket/close", { token: tokens.F, body: { kid: "notthisphone" } });
  check("only from the phone that has it", other.body?.code === "other_phone", j(other.body));
  const closed = await call("POST", "/api/offline/pocket/close", { token: tokens.F, body: { kid: f2.body?.pocket?.kid } });
  check("₹70 back", closed.status === 200 && closed.body.returned === 70 && (await balanceOf("F")) === fruitBefore + 70, j(closed.body));
  const holder = await User.findOne({ fullName: "GLOOBAL Offline Pockets" }).lean();
  check("Offline Pockets holds nothing it shouldn't", Math.abs(Number(holder.balance) - 10) < 0.001, `holds ${holder.balance} (Asha's ₹10 left: 200 − 40 − 150)`);
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
