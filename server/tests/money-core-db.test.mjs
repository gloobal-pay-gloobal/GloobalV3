// The money core against a real MongoDB (18 Dec 2026, update 106): many
// payments at once from one account that can only afford some of them; the
// same keyed movement sent ten times at once; a transaction that fails after
// moving money; then someone editing the journal. Uses its own database and
// deletes it at the end.
//
//   cd server && node tests/money-core-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_money_core_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
const uri = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;

const mongoose = require("mongoose");
const User = require(join(BACKEND, "models/User"));
const PlatformAccount = require(join(BACKEND, "models/PlatformAccount"));
const MoneyMove = require(join(BACKEND, "models/MoneyMove"));
const MoneyCounter = require(join(BACKEND, "models/MoneyCounter"));
const { withAtomicSession } = require(join(BACKEND, "lib/atomicSession"));
const { createMoneyCore } = require(join(BACKEND, "lib/moneyCore"));

let failures = 0;
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };

await mongoose.connect(uri);
if (mongoose.connection.db.databaseName !== TEST_DB) { console.error("Refusing: not the test database."); process.exit(1); }
await mongoose.connection.db.dropDatabase();
await Promise.all([MoneyMove.init(), MoneyCounter.init()]);

const quiet = { error() {} };
const core = createMoneyCore({ User, PlatformAccount, MoneyMove, MoneyCounter, mode: "enforce", log: quiet });
const coll = mongoose.connection.db.collection("users");
const a = new mongoose.Types.ObjectId(), b = new mongoose.Types.ObjectId();
await coll.insertMany([{ _id: a, balance: 20 }, { _id: b, balance: 0 }]);
const bal = async (id) => (await coll.findOne({ _id: id })).balance;
const pay = (from, to, amount, extra = {}) => ({ reason: "shop_sweep", currency: "INR", legs: [{ kind: "user", id: String(from), amount: -amount }, { kind: "user", id: String(to), amount }], ...extra });

try {
  // 1. Fifty ₹1 payments at once from an account holding ₹20.
  const results = await Promise.allSettled(Array.from({ length: 50 }, () => withAtomicSession((s) => core.move(s, pay(a, b, 1)))));
  const ok = results.filter((r) => r.status === "fulfilled").length;
  const notEnough = results.filter((r) => r.status === "rejected" && r.reason.code === "not_enough").length;
  check("50 payments at once from ₹20: exactly 20 go through", ok === 20, `${ok} through, ${notEnough} not enough`);
  check("the payer is at exactly ₹0, never below", (await bal(a)) === 0, String(await bal(a)));
  check("the receiver has exactly ₹20", (await bal(b)) === 20, String(await bal(b)));
  const seqs = (await MoneyMove.find().sort({ seq: 1 }).lean()).map((r) => r.seq);
  check("the journal is numbered 1..20 with no gaps", seqs.length === 20 && seqs.every((s, i) => s === i + 1), seqs.join(","));
  check("the tripwire finds the journal whole", (await core.verify()).ok === true);

  // 2. The same keyed movement ten times at once.
  const keyed = await Promise.allSettled(Array.from({ length: 10 }, () => withAtomicSession((s) => core.move(s, pay(b, a, 5, { moveKey: "refund:1" })))));
  check("a keyed movement sent ten times at once happens once", keyed.filter((r) => r.status === "fulfilled").length === 1 && (await bal(a)) === 5, `${await bal(a)}`);

  // 3. A transaction that fails after the core moved money leaves no trace.
  const movesBefore = await MoneyMove.countDocuments();
  await withAtomicSession(async (s) => { await core.move(s, pay(b, a, 3)); throw new Error("something later failed"); }).catch(() => {});
  check("a failed transaction moves nothing and writes no journal row", (await bal(a)) === 5 && (await bal(b)) === 15 && (await MoneyMove.countDocuments()) === movesBefore);
  check("the journal is still whole", (await core.verify()).ok === true);

  // 4. Someone edits history in the database.
  await mongoose.connection.db.collection("moneymoves").updateOne({ seq: 3 }, { $set: { "legs.1.amount": 500 } });
  const v = await core.verify();
  check("the tripwire catches the edited row", v.ok === false && /row 3/.test(v.why), v.why);
  const paused = await withAtomicSession((s) => core.move(s, pay(b, a, 1))).then(() => null, (e) => e.code);
  check("while tripped, the core moves no money", paused === "paused" && (await bal(a)) === 5, paused);
} finally {
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll money core checks passed.");
process.exit(failures ? 1 : 0);
