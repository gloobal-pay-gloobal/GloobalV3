// Paying to watch a long video (lib/socialPay.js), end to end against a
// real server and database: the quote, the PIN, the seconds bounded by the
// clock, ONE payment when it stops, the cap across sessions, a one-time
// price and how long it lasts, the maker's Creator Share, and a changed
// price. (10 Dec 2026)
//
//   cd server && node tests/social-pay-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_social_pay_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5231";
process.env.PROTOTYPE_TRANSACTION_MAX_AMOUNT = "50000000";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const SocialPost = require(join(BACKEND, "models/SocialPost"));
const SocialMedia = require(join(BACKEND, "models/SocialMedia"));
const SocialWatch = require(join(BACKEND, "models/SocialWatch"));
const Transaction = require(join(BACKEND, "models/Transaction"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) =>
  Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";

const ACCOUNTS = [
  { key: "M", id: symbolId(61), mobile: "+919000000961", name: "Maya Maker", opening: 0, cashbackRate: 0.05 },
  { key: "V", id: symbolId(62), mobile: "+919000000962", name: "Vikram Viewer", opening: 100, cashbackRate: 0 },
  { key: "P", id: symbolId(63), mobile: "+919000000963", name: "Priya Poor", opening: 0.1, cashbackRate: 0 },
];
const byKey = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a]));
const tokens = {};
const userIds = {};
const KEYS = { p256dh: "BN4GvZtEZiZuqFxSKVZfSfluwKBD7UxHNBmWkfiZfCtgDE8Bwh-_D8-2R7oQPMtPyZ2q", auth: "tBHItJI5svbpez7KI4CCXg" };

const call = async (method, path, { body, token } = {}) => {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function registerAccount(account) {
  await call("POST", "/api/otp/send", { body: { mobileNumber: account.mobile, purpose: "registration" } });
  await call("POST", "/api/otp/verify", { body: { mobileNumber: account.mobile, otp: "123456", purpose: "registration" } });
  const registered = await call("POST", "/api/register-symbol", {
    body: { fullName: account.name, mobileNumber: account.mobile, symbolId: account.id, countryIso: "IN" },
  });
  tokens[account.key] = registered.body?.token;
  if (!tokens[account.key]) throw new Error(`could not register ${account.key}: ${j(registered.body)}`);
  await call("POST", "/api/pin/set", { body: { symbolId: account.id, pin: PIN }, token: tokens[account.key] });
}

async function setUp() {
  await mongoose.connection.db.dropDatabase();
  await Promise.all([User.init(), SocialPost.init(), SocialWatch.init(), Transaction.init()]);
  // A fresh database builds creatorProfile.handle's sparse unique index over
  // the `null` every new account stores, so the second registration would
  // collide with the first. That is a property of a brand-new database, not
  // of Helloo, and is sidestepped here rather than changed in User.
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const account of ACCOUNTS) await registerAccount(account);
  for (const account of ACCOUNTS) {
    const user = await User.findOneAndUpdate(
      { symbolId: account.id },
      { $set: { countryIso: "IN", balance: account.opening, cashbackRate: account.cashbackRate, hoomanShareRate: null } },
      { returnDocument: "after" }
    ).lean();
    userIds[account.key] = String(user._id);
  }
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);
}


const balanceOf = async (key) => Number((await User.findById(userIds[key]).select("balance").lean()).balance) || 0;
const videoPost = async (pay, duration) => {
  const media = await SocialMedia.create({ owner: userIds.M, kind: "video", mime: "video/webm", size: 4, data: Buffer.from("test") });
  const post = await SocialPost.create({ author: userIds.M, side: "self", format: "video", media: [{ id: media._id, kind: "video" }], caption: "Sales training\nPart 1", pay, duration });
  await SocialMedia.updateOne({ _id: media._id }, { $set: { post: post._id } });
  return String(post._id);
};
const backdate = (watchId, seconds) => SocialWatch.updateOne({ _id: watchId }, { $set: { approvedAt: new Date(Date.now() - seconds * 1000) } });
const paymentsFor = (key) => Transaction.countDocuments({ fromUserId: userIds[key], "metadata.socialWatchId": { $ne: null } });

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await setUp();

  console.log("\n1. per second: the quote");
  const sec = await videoPost({ mode: "second", perMinute: 6, cap: 30, price: 0, accessHours: 0, currency: "INR" }, 600);
  const q = await call("GET", `/api/social/posts/${sec}/watch`, { token: tokens.V });
  check("quote: ₹6 a minute, whole 10-minute video capped at ₹30", q.status === 200 && q.body.quote.perMinute === 6 && q.body.quote.wholeCost === 30, j(q.body));
  check("the balance covers the whole video", q.body.quote.wallet.coversWhole === true, j(q.body.quote.wallet));
  check("not watchable yet", q.body.access.ok === false, j(q.body.access));
  const feed = await call("GET", `/api/social/posts/${sec}`, { token: tokens.V });
  check("the post shows its price", feed.body?.post?.pay?.mode === "second" && feed.body.post.pay.perMinute === 6 && feed.body.post.duration === 600, j(feed.body?.post?.pay));

  console.log("\n2. saying yes");
  const wrongPin = await call("POST", `/api/social/posts/${sec}/watch`, { token: tokens.V, body: { pin: "000000", saw: { perMinute: 6 } } });
  check("a wrong PIN starts nothing", wrongPin.status === 401, j(wrongPin.body));
  const stale = await call("POST", `/api/social/posts/${sec}/watch`, { token: tokens.V, body: { pin: PIN, saw: { perMinute: 5 } } });
  check("a price the screen did not show starts nothing", stale.status === 409 && stale.body.code === "video_price_changed", j(stale.body));
  const go = await call("POST", `/api/social/posts/${sec}/watch`, { token: tokens.V, body: { pin: PIN, saw: { perMinute: 6 } } });
  check("PIN once: watching", go.status === 200 && go.body.access.ok && go.body.watch.id, j(go.body));
  check("nothing paid yet", (await balanceOf("V")) === 100 && (await paymentsFor("V")) === 0);
  const w1 = go.body.watch.id;
  const early = await call("POST", `/api/social/watch/${w1}/beat`, { token: tokens.V, body: { seconds: 5000 } });
  check("seconds can't run ahead of the clock", early.status === 200 && early.body.watch.seconds <= 6, j(early.body.watch));

  console.log("\n3. stop: one payment");
  await backdate(w1, 300);
  await call("POST", `/api/social/watch/${w1}/beat`, { token: tokens.V, body: { seconds: 60 } });
  const stop = await call("POST", `/api/social/watch/${w1}/stop`, { token: tokens.V, body: { seconds: 100 } });
  check("stopped after 1:40: paid ₹10", stop.status === 200 && stop.body.result === "paid" && stop.body.watch.charged === 10, j(stop.body));
  check("exactly one payment", (await paymentsFor("V")) === 1);
  const tx = await Transaction.findOne({ fromUserId: userIds.V, "metadata.socialWatchId": w1 }).lean();
  check("an ordinary GLOOBAL payment to the maker, paid by the bank through Helloo", tx && String(tx.toUserId) === userIds.M && /GLOOBAL Bank/.test(String(tx.metadata?.payMethod || tx.payMethod || "")), j(tx && { to: tx.toUserId, payMethod: tx.metadata?.payMethod || tx.payMethod }));
  check("the maker received it, less their 5% Creator Share back to the viewer", Math.abs((await balanceOf("M")) - 9.5) < 0.011, String(await balanceOf("M")));
  const stopAgain = await call("POST", `/api/social/watch/${w1}/stop`, { token: tokens.V, body: { seconds: 200 } });
  check("stopping twice pays nothing more", stopAgain.body.result === "nothing" && (await paymentsFor("V")) === 1, j(stopAgain.body));
  const after = await call("GET", `/api/social/posts/${sec}/watch`, { token: tokens.V });
  check("closed: watching again needs a yes again", after.body.access.ok === false);

  console.log("\n4. the cap counts across sessions");
  const go2 = await call("POST", `/api/social/posts/${sec}/watch`, { token: tokens.V, body: { pin: PIN, saw: { perMinute: 6 } } });
  const w2 = go2.body.watch.id;
  await backdate(w2, 3000);
  const stop2 = await call("POST", `/api/social/watch/${w2}/stop`, { token: tokens.V, body: { seconds: 900 } });
  check("15 more minutes would be ₹90, but only ₹20 was left of the ₹30 cap", stop2.body.watch.charged === 20, j(stop2.body.watch));
  const owned = await call("GET", `/api/social/posts/${sec}/watch`, { token: tokens.V });
  check("cap reached: theirs to watch, no more payments", owned.body.access.ok === true && owned.body.access.why === "paid_cap", j(owned.body.access));
  const go3 = await call("POST", `/api/social/posts/${sec}/watch`, { token: tokens.V, body: { pin: PIN, saw: { perMinute: 6 } } });
  check("saying yes again charges nothing", go3.body.access.why === "paid_cap" && (await paymentsFor("V")) === 2, j(go3.body));

  console.log("\n5. leaving without stopping");
  const sec2 = await videoPost({ mode: "second", perMinute: 3, cap: 50, price: 0, accessHours: 0, currency: "INR" }, 1200);
  const g = await call("POST", `/api/social/posts/${sec2}/watch`, { token: tokens.V, body: { pin: PIN, saw: { perMinute: 3 } } });
  await backdate(g.body.watch.id, 200);
  await call("POST", `/api/social/watch/${g.body.watch.id}/beat`, { token: tokens.V, body: { seconds: 40 } });
  await call("POST", `/api/social/posts/${sec2}/watch`, { token: tokens.V, body: { pin: PIN, saw: { perMinute: 3 } } });
  const old = await SocialWatch.findById(g.body.watch.id).lean();
  check("the session left open is paid (40 s = ₹2) and closed when a new one starts", old.status === "closed" && old.charged === 2, j({ status: old.status, charged: old.charged }));

  console.log("\n6. one-time price");
  const once = await videoPost({ mode: "once", perMinute: 0, cap: 0, price: 49, accessHours: 48, currency: "INR" }, 5400);
  const poor = await call("POST", `/api/social/posts/${once}/watch`, { token: tokens.P, body: { pin: PIN, saw: { price: 49 } } });
  check("a balance below the price: told so, nothing taken", poor.status === 402 && poor.body.code === "video_wallet_short", j(poor.body));
  const vBefore = await balanceOf("V");
  const buy = await call("POST", `/api/social/posts/${once}/watch`, { token: tokens.V, body: { pin: PIN, saw: { price: 49 } } });
  const hours = buy.body?.access?.until ? (new Date(buy.body.access.until).getTime() - Date.now()) / 3600000 : 0;
  check("bought for ₹49, watchable for 48 hours", buy.status === 200 && buy.body.access.why === "bought" && hours > 47.9 && hours <= 48, j(buy.body.access));
  check("₹49 left the viewer's balance once", Math.abs(vBefore - (await balanceOf("V")) - 49) < 0.011);
  const again = await call("POST", `/api/social/posts/${once}/watch`, { token: tokens.V, body: { pin: PIN, saw: { price: 49 } } });
  check("asking again doesn't charge again", again.body.access.why === "bought" && Math.abs(vBefore - (await balanceOf("V")) - 49) < 0.011, j(again.body));
  await SocialWatch.updateOne({ post: once, viewer: userIds.V }, { $set: { until: new Date(Date.now() - 1000) } });
  const ended = await call("GET", `/api/social/posts/${once}/watch`, { token: tokens.V });
  check("after the 48 hours: buy again", ended.body.access.ok === false && ended.body.access.why === "ended", j(ended.body.access));

  console.log("\n6b. a double tap on Buy");
  const once2 = await videoPost({ mode: "once", perMinute: 0, cap: 0, price: 5, accessHours: 0, currency: "INR" }, 600);
  const vBefore2 = await balanceOf("V");
  const [t1, t2] = await Promise.all([1, 2].map(() => call("POST", `/api/social/posts/${once2}/watch`, { token: tokens.V, body: { pin: PIN, saw: { price: 5 } } })));
  check("both taps answer 'bought'", t1.body?.access?.why === "bought" && t2.body?.access?.why === "bought", j([t1.body, t2.body]));
  const sends = await Transaction.countDocuments({ fromUserId: userIds.V, "metadata.socialPostId": once2 });
  check("but only ₹5 left once, in one payment", sends === 1 && Math.abs(vBefore2 - (await balanceOf("V")) - 5) < 0.011, `payments ${sends}, spent ${vBefore2 - (await balanceOf("V"))}`);

  console.log("\n7. the maker");
  const mine = await call("GET", `/api/social/posts/${once}/watch`, { token: tokens.M });
  check("the maker watches their own video free", mine.body.access.ok === true && mine.body.access.why === "yours", j(mine.body.access));
  const change = await call("PUT", `/api/social/posts/${once}/price`, { token: tokens.M, body: { pay: { mode: "once", price: 99, accessHours: 0 } } });
  check("the maker changes the price to ₹99, for good", change.status === 200 && change.body.pay.price === 99 && change.body.pay.accessHours === 0, j(change.body));
  const notMine = await call("PUT", `/api/social/posts/${once}/price`, { token: tokens.V, body: { pay: { mode: "free" } } });
  check("nobody else can", notMine.status === 404);
  const bad = await call("PUT", `/api/social/posts/${once}/price`, { token: tokens.M, body: { pay: { mode: "second", perMinute: 1 } } });
  check("a per-second price needs its most", bad.status === 400 && bad.body.code === "bad_price", j(bad.body));
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
