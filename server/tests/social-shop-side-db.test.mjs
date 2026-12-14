// The shop side of Soocial (14 Dec 2026), end to end against a real server
// and database:
//   - a shop's For you, Explore, search and reels show shops only, never a
//     person's own posts or profile;
//   - a person's side never shows a shop's question ("ask");
//   - a shop asks other shops; the answer shows under the question;
//   - milestones of shops you follow (followers passing 100), with Cheer;
//   - a shop's page says since when and how it is growing;
//   - Explore's extras on the shop side: rising hashtags, makers, behind
//     the counter.
//
//   cd server && node tests/social-shop-side-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_social_shop_side_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5233";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const SocialPost = require(join(BACKEND, "models/SocialPost"));
const SocialMedia = require(join(BACKEND, "models/SocialMedia"));
const SocialLink = require(join(BACKEND, "models/SocialLink"));
const SocialCheer = require(join(BACKEND, "models/SocialCheer"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) => Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";

// K and M run shops beside their own profiles; P is only a person; N is a
// shop nobody follows yet (a maker for Explore).
const ACCOUNTS = [
  { key: "K", id: symbolId(71), mobile: "+919000000971", name: "Kailash Kaka", shop: "kaka.bakery", bio: "Three generations, one oven." },
  { key: "M", id: symbolId(72), mobile: "+919000000972", name: "Meena Rao", shop: "meenas.kitchen", bio: "From one jar of mango pickle." },
  { key: "P", id: symbolId(73), mobile: "+919000000973", name: "Priya Person" },
  { key: "N", id: symbolId(74), mobile: "+919000000974", name: "Naveen Nath", shop: "chai.point", bio: "Our chai, forty years one way." },
];
const tokens = {};
const ids = {};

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
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };
const j = (v) => JSON.stringify(v);
const asShop = (key) => `as=${ids[key]}`;

async function register(a) {
  await call("POST", "/api/otp/send", { body: { mobileNumber: a.mobile, purpose: "registration" } });
  await call("POST", "/api/otp/verify", { body: { mobileNumber: a.mobile, otp: "123456", purpose: "registration" } });
  const r = await call("POST", "/api/register-symbol", { body: { fullName: a.name, mobileNumber: a.mobile, symbolId: a.id, countryIso: "IN" } });
  tokens[a.key] = r.body?.token;
  if (!tokens[a.key]) throw new Error(`could not register ${a.key}: ${j(r.body)}`);
  await call("POST", "/api/pin/set", { body: { symbolId: a.id, pin: PIN }, token: tokens[a.key] });
}

const photoPost = async (key, side, caption, extra = {}) => {
  const media = await SocialMedia.create({ owner: ids[key], kind: "photo", mime: "image/jpeg", size: 4, data: Buffer.from("test") });
  const tags = (caption.match(/#[a-z0-9]+/gi) || []).map((t) => t.slice(1).toLowerCase());
  const post = await SocialPost.create(Object.assign({ author: ids[key], side, media: [{ id: media._id, kind: "photo" }], caption, hashtags: tags }, extra));
  await SocialMedia.updateOne({ _id: media._id }, { $set: { post: post._id } });
  return String(post._id);
};

async function setUp() {
  await mongoose.connection.db.dropDatabase();
  await Promise.all([User.init(), SocialPost.init(), SocialLink.init(), SocialCheer.init()]);
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const a of ACCOUNTS) await register(a);
  for (const a of ACCOUNTS) {
    const set = { countryIso: "IN", "socialOn.self": true };
    if (a.shop) Object.assign(set, { "creatorProfile.handle": a.shop, "creatorProfile.category": "food", "socialOn.shop": true, "socialProfile.shop.bio": a.bio });
    const u = await User.findOneAndUpdate({ symbolId: a.id }, { $set: set }, { returnDocument: "after" }).lean();
    ids[a.key] = String(u._id);
  }
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);
}

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await setUp();

  const kPersonal = await photoPost("K", "self", "Sunday at home with the kids");
  const kShop = await photoPost("K", "shop", "5 a.m. and the first tray is out #makingof");
  const mShop = await photoPost("M", "shop", "How we pack namkeen #makingof #zerowaste");
  const mPersonal = await photoPost("M", "self", "My daughter's birthday");
  const pPersonal = await photoPost("P", "self", "Morning walk");
  const nShop = await photoPost("N", "shop", "Forty years of chai #makingof");
  // K's shop follows M's shop, and K's shop follows P the person.
  await SocialLink.create([
    { kind: "follow", from: ids.K, fromSide: "shop", to: ids.M, toSide: "shop" },
    { kind: "follow", from: ids.K, fromSide: "shop", to: ids.P, toSide: "self" },
    { kind: "follow", from: ids.P, fromSide: "self", to: ids.K, toSide: "self" },
  ]);

  console.log("\n1. the shop side is shops only");
  const feed = await call("GET", `/api/social/feed?${asShop("K")}`, { token: tokens.K });
  const seen = new Set((feed.body?.posts || []).map((p) => p.id));
  check("For you, as a shop: shop posts", feed.status === 200 && seen.has(mShop) && seen.has(nShop), j([...seen]));
  check("…and no person's own post, even one the shop follows", !seen.has(pPersonal) && !seen.has(mPersonal) && !seen.has(kPersonal), j([...seen]));
  const ex = await call("GET", `/api/social/explore?plain=1&${asShop("K")}`, { token: tokens.K });
  const grid = new Set((ex.body?.grid || []).map((p) => p.id));
  check("Explore, as a shop: shop posts only", ex.status === 200 && grid.has(nShop) && !grid.has(pPersonal) && !grid.has(mPersonal), j([...grid]));
  const sr = await call("GET", `/api/social/search?q=Priya&${asShop("K")}`, { token: tokens.K });
  check("search, as a shop: no persons", sr.status === 200 && (sr.body?.people || []).every((c) => c.side === "shop"), j(sr.body?.people));
  const srSelf = await call("GET", "/api/social/search?q=Priya", { token: tokens.K });
  check("search, as yourself: persons are found", (srSelf.body?.people || []).some((c) => c.side === "self"), j(srSelf.body?.people));
  const personal = await call("GET", "/api/social/feed", { token: tokens.P });
  const pseen = new Set((personal.body?.posts || []).map((p) => p.id));
  check("a person's side still shows people", pseen.has(pPersonal), j([...pseen]));

  console.log("\n2. Explore's extras, on the shop side");
  check("rising hashtags: #makingof, used by several shops", (ex.body?.talked || []).some((t) => t.tag === "makingof" && t.posts >= 2), j(ex.body?.talked));
  const makers = ex.body?.makers || [];
  check("makers: a shop K does not follow, in its own words", makers.some((m) => m.handle === "chai.point" && /forty years/i.test(m.story)), j(makers));
  check("makers: never a shop K already follows, nor K itself", !makers.some((m) => m.handle === "meenas.kitchen" || m.handle === "kaka.bakery"), j(makers.map((m) => m.handle)));
  const maker = makers.find((m) => m.handle === "chai.point") || {};
  check("a maker says since when and how it is growing", maker.shopNow && maker.shopNow.since === new Date().getFullYear() && maker.shopNow.postsMonth >= 1, j(maker.shopNow));
  const exSelf = await call("GET", "/api/social/explore?plain=1", { token: tokens.P });
  check("a person's Explore carries none of that", exSelf.body && exSelf.body.makers === undefined && exSelf.body.talked === undefined, j(Object.keys(exSelf.body || {})));

  console.log("\n3. ask shops");
  const short = await call("POST", `/api/social/posts?${asShop("K")}`, { token: tokens.K, body: { format: "ask", caption: "Hot?" } });
  check("too short a question is refused", short.status === 400 && short.body.code === "ask_short", j(short.body));
  const notShop = await call("POST", "/api/social/posts", { token: tokens.P, body: { format: "ask", caption: "How do you keep deliveries hot in winter?" } });
  check("a person cannot ask shops", notShop.status === 403 && notShop.body.code === "shops_only", j(notShop.body));
  const ask = await call("POST", `/api/social/posts?${asShop("K")}`, { token: tokens.K, body: { format: "ask", caption: "How do you keep deliveries hot in winter without plastic?" } });
  check("a shop asks other shops, words only", ask.status === 200 && ask.body.post.format === "ask" && ask.body.post.media.length === 0, j(ask.body));
  const askId = ask.body?.post?.id;
  const ans = await call("POST", `/api/social/posts/${askId}/comments?${asShop("M")}`, { token: tokens.M, body: { text: "Cloth-lined steel boxes." } });
  check("another shop answers", ans.status === 200, j(ans.body));
  const mFeed = await call("GET", `/api/social/feed?${asShop("M")}`, { token: tokens.M });
  const asked = (mFeed.body?.posts || []).find((p) => p.id === askId);
  check("the question is on shops' For you, its answer under it", asked && asked.answer && /steel boxes/.test(asked.answer.text) && asked.answer.by.handle === "meenas.kitchen", j(asked));
  const pFeed = await call("GET", "/api/social/feed", { token: tokens.P });
  check("never on a person's side", !(pFeed.body?.posts || []).some((p) => p.id === askId));
  const pEx = await call("GET", "/api/social/explore?plain=1", { token: tokens.P });
  check("not in a person's Explore either", !(pEx.body?.grid || []).some((p) => p.id === askId));

  console.log("\n4. milestones and Cheer");
  // 100 followers for M's shop this week.
  await SocialLink.insertMany(Array.from({ length: 99 }, () => ({ kind: "follow", from: new mongoose.Types.ObjectId(), fromSide: "self", to: ids.M, toSide: "shop" })));
  const mf = await call("GET", `/api/social/feed?${asShop("K")}`, { token: tokens.K });
  const ms = (mf.body?.milestones || []).find((m) => m.key === "followers:100");
  check("K's shop sees M's shop pass 100 followers", ms && ms.shop.handle === "meenas.kitchen" && ms.cheers === 0 && ms.cheered === false, j(mf.body?.milestones));
  const cheer = await call("POST", `/api/social/cheer?${asShop("K")}`, { token: tokens.K, body: { to: ACCOUNTS[1].id, key: "followers:100" } });
  check("Cheer", cheer.status === 200 && cheer.body.cheers === 1 && cheer.body.cheered === true, j(cheer.body));
  const again = await call("POST", `/api/social/cheer?${asShop("K")}`, { token: tokens.K, body: { to: ACCOUNTS[1].id, key: "followers:100" } });
  check("one cheer per shop, however many taps", again.body.cheers === 1, j(again.body));
  const mf2 = await call("GET", `/api/social/feed?${asShop("K")}`, { token: tokens.K });
  const ms2 = (mf2.body?.milestones || []).find((m) => m.key === "followers:100");
  check("the milestone now says cheered, by whom", ms2 && ms2.cheered === true && ms2.cheers === 1 && ms2.cheerFaces[0].handle === "kaka.bakery", j(ms2));
  const bad = await call("POST", `/api/social/cheer?${asShop("K")}`, { token: tokens.K, body: { to: ACCOUNTS[1].id, key: "sales:1000000" } });
  check("only real milestones can be cheered", bad.status === 400 && bad.body.code === "bad_key", j(bad.body));
  const off = await call("POST", `/api/social/cheer?${asShop("K")}`, { token: tokens.K, body: { to: ACCOUNTS[1].id, key: "followers:100", on: false } });
  check("a cheer can be taken back", off.body.cheers === 0, j(off.body));

  console.log("\n5. a shop's page");
  const prof = await call("GET", `/api/social/profile/${encodeURIComponent(ACCOUNTS[1].id)}?${asShop("K")}`, { token: tokens.K });
  const now = prof.body?.profile?.shopNow;
  check("since when, followers this month, posts this month", now && now.since === new Date().getFullYear() && now.followersMonth >= 100 && now.postsMonth >= 1, j(now));
  check("its story is its bio", /mango pickle/.test(prof.body?.profile?.bio || ""), j(prof.body?.profile?.bio));
  const pp = await call("GET", `/api/social/profile/${encodeURIComponent(ACCOUNTS[2].id)}?side=self`, { token: tokens.K });
  check("a person's page has no shop numbers", pp.status === 200 && pp.body.profile.shopNow === undefined, j(pp.body?.profile));
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
