// Add to Assets (lib/addedAssets.js) end to end against a real server and
// database: the off switch, the PIN, adding, a replayed tap, the PayLater
// limit 1:1, the day's fee share recorded apart, taking out, the part that
// backs PayLater staying until it is repaid, and taking out while it is off.
// (10 Dec 2026)
//
//   cd server && node tests/added-assets-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_added_assets_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5233";
process.env.PROTOTYPE_TRANSACTION_MAX_AMOUNT = "50000000";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";
process.env.ADD_TO_ASSETS = "off";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const BankAccount = require(join(BACKEND, "models/BankAccount"));
const PlatformAccount = require(join(BACKEND, "models/PlatformAccount"));
const PayLaterDay = require(join(BACKEND, "models/PayLaterDay"));
const SeedGrowth = require(join(BACKEND, "models/SeedGrowth"));
const Transaction = require(join(BACKEND, "models/Transaction"));
const LedgerEntry = require(join(BACKEND, "models/LedgerEntry"));
const math = require(join(BACKEND, "lib/paylaterMath"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) =>
  Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "246802";
const A = { key: "A", id: symbolId(71), mobile: "+919000000971", name: "Asha Adder", opening: 10000 };
let token = null;
let userId = null;

const call = async (method, path, { body } = {}) => {
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* not json */ }
  return { status: response.status, body: parsed };
};

let failures = 0;
const check = (label, ok, detail) => {
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failures += 1;
};
const j = (value) => JSON.stringify(value);
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.011;
const balance = async () => Number((await User.findById(userId).select("balance").lean()).balance) || 0;
const heldAccount = async () => Number((await PlatformAccount.findOne({ purpose: "assets_added", currency: "INR" }).lean())?.balance) || 0;

async function setUp() {
  await mongoose.connection.db.dropDatabase();
  await User.init();
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  const plain = async (m, p, body, t) => {
    const r = await fetch(`${BASE}${p}`, { method: m, headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(body) });
    return r.json().catch(() => null);
  };
  await plain("POST", "/api/otp/send", { mobileNumber: A.mobile, purpose: "registration" });
  await plain("POST", "/api/otp/verify", { mobileNumber: A.mobile, otp: "123456", purpose: "registration" });
  const reg = await plain("POST", "/api/register-symbol", { fullName: A.name, mobileNumber: A.mobile, symbolId: A.id, countryIso: "IN" });
  token = reg && reg.token;
  if (!token) throw new Error(`could not register: ${j(reg)}`);
  await plain("POST", "/api/pin/set", { symbolId: A.id, pin: PIN }, token);
  const user = await User.findOneAndUpdate({ symbolId: A.id }, { $set: { countryIso: "IN", balance: A.opening } }, { returnDocument: "after" }).lean();
  userId = String(user._id);
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);
  await BankAccount.create({ userId, status: "open", step: 6, openedAt: new Date() });
}

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await setUp();

  console.log("\n1. switched off");
  const off = await call("GET", "/api/assets-added/me");
  check("the screen is told it is off", off.status === 200 && off.body.enabled === false && off.body.added === 0, j(off.body));
  const refused = await call("POST", "/api/assets-added/add", { body: { amount: 100, pin: PIN, idempotencyKey: "a0" } });
  check("adding is refused", refused.status === 403 && refused.body.code === "not_open", j(refused.body));
  check("nothing moved", near(await balance(), 10000));

  console.log("\n2. switched on: adding");
  process.env.ADD_TO_ASSETS = "on";
  const wrong = await call("POST", "/api/assets-added/add", { body: { amount: 4000, pin: "000000", idempotencyKey: "a1" } });
  check("a wrong PIN moves nothing", wrong.status === 401 && near(await balance(), 10000), j(wrong.body));
  const added = await call("POST", "/api/assets-added/add", { body: { amount: 4000, pin: PIN, idempotencyKey: "a2" } });
  check("₹4,000 added", added.status === 201 && added.body.added === 4000 && added.body.withdrawable === 4000, j(added.body));
  check("the balance went down by ₹4,000", near(await balance(), 6000));
  check("it is set aside in its own account, not custody", near(await heldAccount(), 4000));
  const again = await call("POST", "/api/assets-added/add", { body: { amount: 4000, pin: PIN, idempotencyKey: "a2" } });
  check("the same tap twice adds once", again.status === 200 && again.body.replay === true && near(await balance(), 6000) && again.body.added === 4000, j(again.body));
  const tx = await Transaction.findOne({ type: "assets_add", fromUserId: userId }).lean();
  const le = tx && await LedgerEntry.findOne({ transactionId: tx._id }).lean();
  check("one transaction and one ledger entry", Boolean(tx && le && le.entryType === "debit" && near(le.balanceAfter, 6000)), j({ tx: tx && tx.amount, le: le && le.balanceAfter }));
  const short = await call("POST", "/api/assets-added/add", { body: { amount: 999999, pin: PIN, idempotencyKey: "a3" } });
  check("more than the balance: nothing moves", short.status === 409 && short.body.code === "balance" && near(await balance(), 6000), j(short.body));

  console.log("\n3. the PayLater limit");
  const pl = await call("GET", "/api/paylater/me");
  check("limit ₹4,000, 1:1 with what was added", pl.status === 200 && pl.body.added === 4000 && pl.body.limit === 4000, j({ added: pl.body?.added, limit: pl.body?.limit }));

  console.log("\n4. the day's fees");
  const yesterday = math.dayKey(new Date(Date.now() - 86400000));
  await PayLaterDay.create({ currency: "INR", day: yesterday, collected: 80, toHolders: 40, toBank: 20, toGloobal: 20, repayments: 1 });
  const custody = await PlatformAccount.forPurpose("custody", "INR");
  await PlatformAccount.updateOne({ _id: custody._id }, { $inc: { balance: 40 } });
  await call("GET", "/api/paylater/me");
  const g = await SeedGrowth.findOne({ userId, day: yesterday }).lean();
  check("the only holder gets all ₹40, all of it from added money", Boolean(g && near(g.amount, 40) && near(g.fromAdded, 40)), j(g));
  const view = await call("GET", "/api/assets-added/me");
  check("the screen shows ₹40 earned and what the pool paid (1%)", near(view.body.earnedFromPool, 40) && Math.abs(view.body.pool.paid - 0.01) < 1e-9 && view.body.bankInterest === null, j(view.body));

  console.log("\n5. taking out, and the part backing PayLater");
  // Spare in custody so PayLater can be used above the (zero) seeds.
  await PlatformAccount.updateOne({ _id: custody._id }, { $inc: { balance: 5000 } });
  const use = await call("POST", "/api/paylater/use", { body: { amount: 1500, idempotencyKey: "u1" } });
  check("₹1,500 used from PayLater", use.status === 201 && use.body.used === 1500, j(use.body));
  const v2 = await call("GET", "/api/assets-added/me");
  check("₹2,500 can leave; ₹1,500 is backing PayLater", v2.body.withdrawable === 2500, j(v2.body));
  const tooMuch = await call("POST", "/api/assets-added/take-out", { body: { amount: 4000, pin: PIN, idempotencyKey: "t1" } });
  check("taking all ₹4,000 is refused", tooMuch.status === 409 && tooMuch.body.code === "backing_paylater", j(tooMuch.body));
  const bal0 = await balance();
  const out = await call("POST", "/api/assets-added/take-out", { body: { amount: 2500, pin: PIN, idempotencyKey: "t2" } });
  check("₹2,500 taken out", out.status === 201 && out.body.amount === 2500 && out.body.added === 1500, j(out.body));
  check("back in the balance", near(await balance(), bal0 + 2500));
  check("the set-aside account is down to ₹1,500", near(await heldAccount(), 1500));

  console.log("\n6. switched off again: taking out still works");
  process.env.ADD_TO_ASSETS = "off";
  const repay = await call("POST", "/api/paylater/repay", { body: { idempotencyKey: "r1" } });
  check("PayLater repaid", repay.status === 201, j(repay.body));
  const last = await call("POST", "/api/assets-added/take-out", { body: { pin: PIN, idempotencyKey: "t3" } });
  check("the last ₹1,500 comes out with the switch off", last.status === 201 && last.body.amount === 1500 && last.body.added === 0, j(last.body));
  check("the set-aside account is empty", near(await heldAccount(), 0));
  const offAdd = await call("POST", "/api/assets-added/add", { body: { amount: 10, pin: PIN, idempotencyKey: "a4" } });
  check("adding is refused again", offAdd.status === 403);
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
