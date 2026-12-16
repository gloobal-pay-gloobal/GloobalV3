// Boosting a Soocial post (15 Dec 2026), end to end against a real server
// and database: the fixed price and smallest boost, places by name, the
// PIN, one boost per post, the post in the right people's feeds, a viewer
// paid the fixed price by one payment from the poster, the poster's counts
// by town, and pause and end.
//
//   cd server && node tests/social-boost-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_social_boost_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5263";
process.env.PROTOTYPE_TRANSACTION_MAX_AMOUNT = "50000000";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";
process.env.BOOST_SWEEP_MS = "700";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const SocialPost = require(join(BACKEND, "models/SocialPost"));
const SocialMedia = require(join(BACKEND, "models/SocialMedia"));
const AdCampaign = require(join(BACKEND, "models/AdCampaign"));
const AdView = require(join(BACKEND, "models/AdView"));
const Transaction = require(join(BACKEND, "models/Transaction"));
const Notification = require(join(BACKEND, "models/Notification"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) =>
  Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";

const ACCOUNTS = [
  { key: "B", id: symbolId(71), mobile: "+919000000971", name: "Bina Booster", opening: 500, cashbackRate: 0 },
  { key: "J", id: symbolId(72), mobile: "+919000000972", name: "Jai Jaipur", opening: 0, cashbackRate: 0 },
  { key: "K", id: symbolId(73), mobile: "+919000000973", name: "Kiran Mumbai", opening: 0, cashbackRate: 0 },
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
  await Promise.all([User.init(), SocialPost.init(), AdCampaign.init(), AdView.init(), Transaction.init()]);
  // A fresh database builds creatorProfile.handle's sparse unique index over
  // the `null` every new account stores, so the second registration would
  // collide with the first. That is a property of a brand-new database, not
  // of Helloo, and is sidestepped here rather than changed in User.
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const account of ACCOUNTS) await registerAccount(account);
  for (const account of ACCOUNTS) {
    const user = await User.findOneAndUpdate(
      { symbolId: account.id },
      { $set: { countryIso: "IN", balance: account.opening, cashbackRate: account.cashbackRate, hoomanShareRate: null, "socialOn.self": true } },
      { returnDocument: "after" }
    ).lean();
    userIds[account.key] = String(user._id);
  }
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);
}


const balanceOf = async (key) => Number((await User.findById(userIds[key]).select("balance").lean()).balance) || 0;
const photoPost = async (key, caption) => {
  const media = await SocialMedia.create({ owner: userIds[key], kind: "photo", mime: "image/jpeg", size: 4, data: Buffer.from("test") });
  const post = await SocialPost.create({ author: userIds[key], side: "self", media: [{ id: media._id, kind: "photo" }], caption });
  await SocialMedia.updateOne({ _id: media._id }, { $set: { post: post._id } });
  return String(post._id);
};
const JAIPUR = "lat=26.9196&lng=75.7878"; const MUMBAI = "lat=19.076&lng=72.8777";


async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await setUp();
  const post = await photoPost("B", "New shop open in Jaipur");

  console.log("\n1. the terms and the places");
  const t = await call("GET", "/api/social/boost/terms", { token: tokens.B });
  check("₹0.50 a person, smallest boost ₹50", t.status === 200 && t.body.currency === "INR" && t.body.price === 0.5 && t.body.min === 50 && t.body.places === true, j(t.body));
  const st = await call("GET", "/api/social/boost/places?kind=state&q=raj", { token: tokens.B });
  check("states by name", (st.body?.places || []).some((p) => p.id === "IN.24" && p.name === "Rajasthan"), j(st.body));
  const ct = await call("GET", "/api/social/boost/places?kind=city&q=Jaip", { token: tokens.B });
  check("towns and cities by name", (ct.body?.places || []).some((p) => p.name === "Jaipur" && p.state === "Rajasthan"), j(ct.body));

  console.log("\n2. making the boost");
  const base = { post, kind: "state", states: ["IN.24"], budget: 100, days: 7 };
  const noPin = await call("POST", "/api/social/boost", { token: tokens.B, body: Object.assign({}, base, { pin: "000000" }) });
  check("needs the PIN", noPin.body?.code === "bad_pin", j(noPin.body));
  const small = await call("POST", "/api/social/boost", { token: tokens.B, body: Object.assign({}, base, { budget: 20, pin: PIN }) });
  check("not under ₹50", small.body?.code === "bad_budget", j(small.body));
  const notMine = await call("POST", "/api/social/boost", { token: tokens.J, body: Object.assign({}, base, { pin: PIN }) });
  check("only your own post", notMine.body?.code === "not_yours", j(notMine.body));
  const made = await call("POST", "/api/social/boost", { token: tokens.B, body: Object.assign({}, base, { pin: PIN }) });
  check("made: Rajasthan, ₹100, 7 days", made.status === 200 && made.body.boost.label === "in Rajasthan" && made.body.boost.left === 100 && made.body.boost.status === "active", j(made.body));
  const twice = await call("POST", "/api/social/boost", { token: tokens.B, body: Object.assign({}, base, { pin: PIN }) });
  check("one boost a post at a time", twice.body?.code === "running", j(twice.body));
  const boostId = made.body?.boost?.id;

  console.log("\n3. who sees it");
  const jFeed = await call("GET", `/api/social/feed?${JAIPUR}`, { token: tokens.J });
  const shown = (jFeed.body?.posts || []).find((p) => p.id === post);
  check("someone in Jaipur sees it, marked boosted", shown && shown.boost && shown.boost.id === boostId && shown.boost.price === 0.5, j(shown && shown.boost));
  const kFeed = await call("GET", `/api/social/feed?${MUMBAI}`, { token: tokens.K });
  check("someone in Mumbai does not", !(kFeed.body?.posts || []).some((p) => p.boost), j((kFeed.body?.posts || []).map((p) => p.id)));
  const bFeed = await call("GET", `/api/social/feed?${JAIPUR}`, { token: tokens.B });
  check("not to its own poster", !(bFeed.body?.posts || []).some((p) => p.boost), "");
  const adsNext = await call("GET", `/api/ads/next?${JAIPUR}`, { token: tokens.J });
  check("never in Ads & Earn", adsNext.body?.ad === null, j(adsNext.body));

  console.log("\n4. watching it pays ₹0.50, once");
  const s1 = await call("POST", `/api/ads/${boostId}/start?${JAIPUR}`, { token: tokens.J });
  check("start", s1.status === 200 && s1.body.price === 0.5, j(s1.body));
  await AdView.updateOne({ campaign: boostId, viewer: userIds.J }, { $set: { startedAt: new Date(Date.now() - 6000) } });
  const c1 = await call("POST", `/api/ads/${boostId}/claim`, { token: tokens.J });
  check("paid ₹0.50", c1.status === 200 && c1.body.paid === true && c1.body.amount === 0.5, j(c1.body));
  check("from the poster's balance to the viewer's", (await balanceOf("B")) === 499.5 && (await balanceOf("J")) === 0.5, `${await balanceOf("B")} / ${await balanceOf("J")}`);
  const again = await call("POST", `/api/ads/${boostId}/start?${JAIPUR}`, { token: tokens.J });
  check("only once a person", again.body?.code === "seen", j(again.body));
  const jFeed2 = await call("GET", `/api/social/feed?${JAIPUR}`, { token: tokens.J });
  check("and not boosted at them again", !(jFeed2.body?.posts || []).some((p) => p.boost), "");

  console.log("\n5. the poster's counts, pause and end");
  const mine = await call("GET", `/api/social/boost/post/${post}`, { token: tokens.B });
  check("1 person, ₹0.50 spent, Jaipur", mine.body?.boost?.people === 1 && mine.body.boost.spent === 0.5 && (mine.body.boost.towns || [])[0]?.town === "Jaipur", j(mine.body?.boost));
  const other = await call("GET", `/api/social/boost/post/${post}`, { token: tokens.J });
  check("nobody else sees them", other.body?.boost === null, j(other.body?.boost));
  const p = await call("POST", `/api/social/boost/${boostId}`, { token: tokens.B, body: { action: "pause" } });
  check("paused", p.body?.boost?.status === "paused", j(p.body));
  const jFeed3 = await call("GET", `/api/social/feed?${JAIPUR}`, { token: tokens.K });
  check("a paused boost shows to no one", !(jFeed3.body?.posts || []).some((x) => x.boost), "");
  const e = await call("POST", `/api/social/boost/${boostId}`, { token: tokens.B, body: { action: "end" } });
  check("ended; what it did not spend was never taken", e.body?.boost?.status === "ended" && (await balanceOf("B")) === 499.5, j(e.body));

  console.log("\n6. paid you after, My money, and the finished notice (16 Dec)");
  await Transaction.create({ fromUserId: userIds.J, toUserId: userIds.B, amount: 20, currency: "INR", type: "send", status: "success", referenceId: "boost-buy-1" }).catch(async (err) => { check("a payment row could be made", false, err.message); });
  const after = await call("GET", `/api/social/boost/post/${post}`, { token: tokens.B });
  check("Jai, who watched, paid Bina ₹20 after", after.body?.boost?.buyers === 1 && after.body.boost.bought === 20, j(after.body?.boost));
  const jm = await call("GET", "/api/helloo/earnings", { token: tokens.J });
  check("Jai's money: ₹0.50 earned for watching a boost", jm.status === 200 && jm.body.watched?.total === 0.5 && jm.body.watched.boosts === 0.5 && jm.body.watched.rows[0]?.boost === true, j(jm.body?.watched));
  const bm = await call("GET", "/api/helloo/earnings", { token: tokens.B });
  check("Bina's money: ₹0.50 spent, 1 watched, 1 paid her ₹20 after", bm.status === 200 && bm.body.spent?.total === 0.5 && bm.body.spent.rows[0]?.people === 1 && bm.body.spent.buyers === 1 && bm.body.spent.bought === 20, j(bm.body?.spent));
  const jr = await call("GET", "/api/helloo/reach", { token: tokens.J });
  check("Jai's Me card counts the watching", jr.body?.month?.watched === 0.5, j(jr.body?.month));
  // A boost whose days ran out: the sweep ends it and tells its poster once.
  const post2 = await photoPost("B", "Second post");
  const m2 = await call("POST", "/api/social/boost", { token: tokens.B, body: { post: post2, kind: "state", states: ["IN.24"], budget: 50, days: 1, pin: PIN } });
  await AdCampaign.updateOne({ _id: m2.body?.boost?.id }, { $set: { endsAt: new Date(Date.now() - 1000) } });
  await sleep(2500);
  const told = await Notification.find({ userId: userIds.B, title: /Your boost has finished/ }).lean();
  const c2 = await AdCampaign.findById(m2.body?.boost?.id).lean();
  check("its days over: ended by time, Bina told once", c2 && c2.status === "ended" && c2.stopReason === "time" && told.length === 1 && /people watched/.test(told[0].message), j({ status: c2 && c2.status, reason: c2 && c2.stopReason, told: told.map((n) => n.message) }));
  check("not for a boost she ended herself", !told.some((n) => String(n.metadata?.adCampaignId || "") === String(boostId)), "");
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
