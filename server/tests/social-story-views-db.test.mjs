// A status (15 Dec 2026, the founder): who watched it, liked it and
// replied to it, seen only by its owner; replies private; a status kept in
// a highlight from the status itself.
//
//   cd server && node tests/social-story-views-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_social_story_views_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5262";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const SocialPost = require(join(BACKEND, "models/SocialPost"));
const SocialMedia = require(join(BACKEND, "models/SocialMedia"));
const SocialLink = require(join(BACKEND, "models/SocialLink"));
const SocialStoryView = require(join(BACKEND, "models/SocialStoryView"));
const SocialHighlight = require(join(BACKEND, "models/SocialHighlight"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) => Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";

// O posts a status; V and W watch it; X is a stranger who never sees it.
const ACCOUNTS = [
  { key: "O", id: symbolId(81), mobile: "+919000000981", name: "Omkar Owner" },
  { key: "V", id: symbolId(82), mobile: "+919000000982", name: "Vani Viewer" },
  { key: "W", id: symbolId(83), mobile: "+919000000983", name: "Wasim Watcher" },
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

const photoPostUnused = async (key, side, caption, extra = {}) => {
  const media = await SocialMedia.create({ owner: ids[key], kind: "photo", mime: "image/jpeg", size: 4, data: Buffer.from("test") });
  const tags = (caption.match(/#[a-z0-9]+/gi) || []).map((t) => t.slice(1).toLowerCase());
  const post = await SocialPost.create(Object.assign({ author: ids[key], side, media: [{ id: media._id, kind: "photo" }], caption, hashtags: tags }, extra));
  await SocialMedia.updateOne({ _id: media._id }, { $set: { post: post._id } });
  return String(post._id);
};

async function setUp() {
  await mongoose.connection.db.dropDatabase();
  await Promise.all([User.init(), SocialPost.init(), SocialLink.init(), SocialStoryView.init()]);
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const a of ACCOUNTS) await register(a);
  for (const a of ACCOUNTS) {
    const u = await User.findOneAndUpdate({ symbolId: a.id }, { $set: { countryIso: "IN", "socialOn.self": true } }, { returnDocument: "after" }).lean();
    ids[a.key] = String(u._id);
  }
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);
}
const story = async (key, caption) => {
  const media = await SocialMedia.create({ owner: ids[key], kind: "photo", mime: "image/jpeg", size: 4, data: Buffer.from("test") });
  const p = await SocialPost.create({ author: ids[key], side: "self", story: true, expiresAt: new Date(Date.now() + 864e5), media: [{ id: media._id, kind: "photo" }], caption });
  return String(p._id);
};

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await setUp();
  await SocialLink.create([
    { kind: "follow", from: ids.V, fromSide: "self", to: ids.O, toSide: "self" },
    { kind: "follow", from: ids.W, fromSide: "self", to: ids.O, toSide: "self" },
  ]);
  const s1 = await story("O", "Sunday at the farm");

  console.log("\n1. watching is recorded, once, never your own");
  const v1 = await call("POST", `/api/social/stories/${s1}/seen`, { token: tokens.V });
  await call("POST", `/api/social/stories/${s1}/seen`, { token: tokens.V });
  await call("POST", `/api/social/stories/${s1}/seen`, { token: tokens.W });
  const own = await call("POST", `/api/social/stories/${s1}/seen`, { token: tokens.O });
  check("seen", v1.status === 200, j(v1.body));
  check("the owner's own view is not counted", own.body?.own === true && (await SocialStoryView.countDocuments({ story: s1 })) === 2, String(await SocialStoryView.countDocuments({ story: s1 })));

  console.log("\n2. like and a private reply");
  const like = await call("POST", `/api/social/posts/${s1}/like`, { token: tokens.V, body: { on: true } });
  check("V likes it", like.status === 200, j(like.body));
  const reply = await call("POST", `/api/social/posts/${s1}/comments`, { token: tokens.V, body: { text: "Looks so peaceful!" } });
  check("V replies", reply.status === 200, j(reply.body));
  await call("POST", `/api/social/posts/${s1}/comments`, { token: tokens.W, body: { text: "Take me there" } });
  const wSees = await call("GET", `/api/social/posts/${s1}/comments`, { token: tokens.W });
  check("a reply is private: W sees only W's own", (wSees.body?.comments || []).length === 1 && wSees.body.comments[0].text === "Take me there", j(wSees.body?.comments));
  const oSees = await call("GET", `/api/social/posts/${s1}/comments`, { token: tokens.O });
  check("the owner sees every reply", (oSees.body?.comments || []).length === 2, j(oSees.body?.comments));

  console.log("\n3. Seen by, for the owner only");
  const seen = await call("GET", `/api/social/stories/${s1}/viewers`, { token: tokens.O });
  const vRow = (seen.body?.viewers || []).find((v) => v.who.name === "Vani Viewer");
  check("two watched, one liked, two replied", seen.status === 200 && seen.body.count === 2 && seen.body.likes === 1 && seen.body.replies === 2, j(seen.body && { count: seen.body.count, likes: seen.body.likes, replies: seen.body.replies }));
  check("V's row: liked, and the words", vRow && vRow.liked === true && vRow.replies[0].text === "Looks so peaceful!", j(vRow));
  check("each like says when (for the floating hearts)", vRow && vRow.likedAt && !Number.isNaN(new Date(vRow.likedAt).getTime()), j(vRow));
  const vList = await call("GET", "/api/social/stories", { token: tokens.V });
  const vItem = (vList.body?.people || []).flatMap((g) => g.items).find((x) => x.id === s1);
  check("someone else gets no numbers on a status, only their own like", vItem && vItem.likes === 0 && vItem.comments === 0 && vItem.views === 0 && vItem.liked === true, j(vItem && { likes: vItem.likes, comments: vItem.comments, liked: vItem.liked }));
  const oList = await call("GET", "/api/social/stories", { token: tokens.O });
  const oItem = (oList.body?.people || []).flatMap((g) => g.items).find((x) => x.id === s1);
  check("the owner gets them", oItem && oItem.likes === 1 && oItem.comments === 2, j(oItem && { likes: oItem.likes, comments: oItem.comments }));
  const wLike = await call("POST", `/api/social/posts/${s1}/like`, { token: tokens.W, body: { on: true } });
  check("liking someone's status tells you no count", wLike.status === 200 && wLike.body.likes === 0, j(wLike.body));
  await call("POST", `/api/social/posts/${s1}/like`, { token: tokens.W, body: { on: false } });
  const notYours = await call("GET", `/api/social/stories/${s1}/viewers`, { token: tokens.V });
  check("nobody else can see who watched", notYours.status === 403 && notYours.body.code === "not_yours", j(notYours.body));
  const act = await call("GET", "/api/social/activity", { token: tokens.O });
  const items = act.body?.items || [];
  check("the heart says it was a status", items.some((i) => i.type === "like" && i.post && i.post.story === true) && items.some((i) => i.type === "comment" && i.post && i.post.story === true), j(items.map((i) => [i.type, i.post && i.post.story])));

  console.log("\n4. highlight it from the status");
  const made = await call("POST", "/api/social/highlights", { token: tokens.O, body: { title: "Farm life", stories: [s1] } });
  check("a new highlight with its own name", made.status === 200 && made.body.highlight.title === "Farm life" && made.body.highlight.count === 1, j(made.body));
  const s2 = await story("O", "Harvest");
  const added = await call("PUT", `/api/social/highlights/${made.body.highlight.id}`, { token: tokens.O, body: { add: s2 } });
  check("another status added to it", added.status === 200 && added.body.highlight.count === 2, j(added.body));
  const twice = await call("PUT", `/api/social/highlights/${made.body.highlight.id}`, { token: tokens.O, body: { add: s2 } });
  check("…only once", twice.body?.highlight?.count === 2, j(twice.body));
  const vStory = await story("V", "Mine");
  const theirs = await call("PUT", `/api/social/highlights/${made.body.highlight.id}`, { token: tokens.O, body: { add: vStory } });
  check("someone else's status can't be added", theirs.status === 400, j(theirs.body));
  const h = await SocialHighlight.findById(made.body.highlight.id).lean();
  check("in order", h.stories.map(String).join() === [s1, s2].join(), j(h.stories));
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
