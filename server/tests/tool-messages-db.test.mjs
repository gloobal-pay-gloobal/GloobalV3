// Apps that message people on Helloo (18 Dec 2026), end to end against a
// real server and database: a person signs in to an app allowing needed
// messages and offers; the app's server sends a needed message with its
// secret; the maker sends an offer with their PIN; the person reads it and
// is paid ₹0.50 by the ordinary Ads & Earn route, once; someone who didn't
// allow offers can't be paid; the offer never shows in Ads & Earn.
//
//   cd server && node tests/tool-messages-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_tool_messages_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5273";
process.env.PROTOTYPE_TRANSACTION_MAX_AMOUNT = "50000000";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";
process.env.OIDC_ISSUER = `http://127.0.0.1:${process.env.PORT}`;
process.env.GLOOBAL_APP_URL = "https://gloobal.app.test";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const ProfilePhoto = require(join(BACKEND, "models/ProfilePhoto"));
const AdView = require(join(BACKEND, "models/AdView"));
const AdCampaign = require(join(BACKEND, "models/AdCampaign"));
const ToolMessage = require(join(BACKEND, "models/ToolMessage"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) => Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";
const ACCOUNTS = [
  { key: "M", id: symbolId(91), mobile: "+919000000991", name: "Ravi Maker", opening: 500 },
  { key: "A", id: symbolId(92), mobile: "+919000000992", name: "Asha Reader", opening: 0 },
  { key: "B", id: symbolId(93), mobile: "+919000000993", name: "Bina NoOffers", opening: 0 },
];
const tokens = {}; const userIds = {};
const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const call = async (method, path, { body, token, headers = {}, redirect } = {}) => {
  const h = { ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (token) h.Authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: redirect || "follow" });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* not json */ }
  return { status: response.status, body: parsed, headers: response.headers };
};
let failures = 0;
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };
const j = (v) => JSON.stringify(v);
const balanceOf = async (key) => Number((await User.findById(userIds[key]).select("balance").lean()).balance) || 0;

async function setUp() {
  await mongoose.connection.db.dropDatabase();
  await Promise.all([User.init(), AdCampaign.init(), AdView.init()]);
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const a of ACCOUNTS) {
    await call("POST", "/api/otp/send", { body: { mobileNumber: a.mobile, purpose: "registration" } });
    await call("POST", "/api/otp/verify", { body: { mobileNumber: a.mobile, otp: "123456", purpose: "registration" } });
    const r = await call("POST", "/api/register-symbol", { body: { fullName: a.name, mobileNumber: a.mobile, symbolId: a.id, countryIso: "IN" } });
    tokens[a.key] = r.body?.token;
    if (!tokens[a.key]) throw new Error(`could not register ${a.key}: ${j(r.body)}`);
    await call("POST", "/api/pin/set", { body: { symbolId: a.id, pin: PIN }, token: tokens[a.key] });
    const u = await User.findOneAndUpdate({ symbolId: a.id }, { $set: { countryIso: "IN", balance: a.opening, cashbackRate: 0, hoomanShareRate: null, viewCheckedUntil: new Date(Date.now() + 30 * 60 * 1000), passkeys: [{ id: `cred-${a.key}`, publicKey: Buffer.from("x"), counter: 0, transports: [] }] } }, { returnDocument: "after" }).lean();
    userIds[a.key] = String(u._id);
    await ProfilePhoto.create({ userId: u._id, dataUrl: "data:image/jpeg;base64,AAAA", mimeType: "image/jpeg", bytes: 3 });
  }
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);
}
async function signIn(key, clientId, messages, secret) {
  const verifier = b64u(crypto.randomBytes(40));
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: "https://quiz.example/cb", scope: "openid", code_challenge: b64u(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256" });
  const go = await call("GET", `/oauth/authorize?${q}`, { redirect: "manual" });
  const reqId = new URL(go.headers.get("location")).searchParams.get("signin");
  const ok = await call("POST", `/api/tools/signin/${reqId}/allow`, { token: tokens[key], body: { scopes: [], messages } });
  const code = new URL(ok.body.redirect).searchParams.get("code");
  const t = await call("POST", "/oauth/token", { body: { grant_type: "authorization_code", code, redirect_uri: "https://quiz.example/cb", client_id: clientId, client_secret: secret, code_verifier: verifier } });
  return t.body;
}

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await setUp();

  console.log("\n1. the app, and two people signing in");
  const made = await call("POST", "/api/tools/apps", { token: tokens.M, body: { name: "Daily Quiz", homeUrl: "https://quiz.example", redirectUris: ["https://quiz.example/cb"], publicClient: true } });
  const pub = made.body?.app?.clientId;
  const conf = await call("POST", "/api/tools/apps", { token: tokens.M, body: { name: "Daily Quiz Server", homeUrl: "https://quiz.example", redirectUris: ["https://quiz.example/cb"] } });
  const clientId = conf.body?.app?.clientId; const secret = conf.body?.clientSecret;
  check("apps made", !!pub && !!clientId && !!secret, j({ made: made.body, conf: conf.body }));
  const ta = await signIn("A", clientId, { needed: true, offers: true }, secret);
  const tb = await signIn("B", clientId, { needed: false, offers: false }, secret);
  const asha = (await call("GET", "/oauth/userinfo", { headers: { Authorization: `Bearer ${ta?.access_token}` } })).body;
  const bina = (await call("GET", "/oauth/userinfo", { headers: { Authorization: `Bearer ${tb?.access_token}` } })).body;
  check("both signed in, each with their ID in the app", /^[0-7]{20}$/.test(asha?.sub || "") && /^[0-7]{20}$/.test(bina?.sub || ""), j({ asha, bina }));

  console.log("\n2. a needed message, from the app's server");
  const basic = "Basic " + Buffer.from(`${clientId}:${secret}`).toString("base64");
  const sent = await call("POST", "/api/tools/v1/messages", { headers: { Authorization: basic }, body: { to: asha.sub, title: "Your quiz result", body: "8 of 10" } });
  check("to Asha, who allowed it", sent.status === 200 && !!sent.body.id, j(sent.body));
  const refused = await call("POST", "/api/tools/v1/messages", { headers: { Authorization: basic }, body: { to: bina.sub, title: "Hi" } });
  check("not to Bina, who didn't", refused.status === 403 && refused.body?.code === "not_allowed", j(refused.body));
  const box = await call("GET", "/api/tools/inbox", { token: tokens.A });
  check("in Asha's Helloo inbox, unread", box.body?.unread === 1 && box.body.apps[0].name === "Daily Quiz Server", j(box.body));

  console.log("\n3. an offer, approved with the maker's PIN");
  const terms = await call("GET", `/api/tools/apps/${clientId}/offers`, { token: tokens.M });
  check("₹0.50 a reader, 1 person allows offers", terms.body?.terms?.price === 0.5 && terms.body.terms.people === 1, j(terms.body));
  const badPin = await call("POST", `/api/tools/apps/${clientId}/offers`, { token: tokens.M, body: { title: "20% off", text: "This week", budget: 10, pin: "000000" } });
  check("needs the PIN", badPin.body?.code === "bad_pin", j(badPin.body));
  const offer = await call("POST", `/api/tools/apps/${clientId}/offers`, { token: tokens.M, body: { title: "20% off", text: "This week", link: "https://quiz.example/offer", budget: 10, pin: PIN } });
  const offerId = offer.body?.offer?.id;
  check("sent to Asha only", offer.status === 200 && offer.body.sentTo === 1, j(offer.body));
  check("one message for Asha, none for Bina", (await ToolMessage.countDocuments({ kind: "offer", userId: userIds.A })) === 1 && (await ToolMessage.countDocuments({ kind: "offer", userId: userIds.B })) === 0, "");
  const adsNext = await call("GET", "/api/ads/next", { token: tokens.B });
  check("never in Ads & Earn", adsNext.body?.ad === null, j(adsNext.body));

  console.log("\n4. reading it pays ₹0.50, once, and only to her");
  const th = await call("GET", `/api/tools/inbox/${clientId}`, { token: tokens.A });
  const om = (th.body?.messages || []).find((m) => m.kind === "offer");
  check("the offer in her thread: ₹0.50, open", om && om.offer.id === offerId && om.offer.price === 0.5 && om.offer.open === true, j(om));
  const bStart = await call("POST", `/api/ads/${offerId}/start`, { token: tokens.B });
  check("Bina, who didn't allow offers, can't be paid for it", bStart.status === 404, j(bStart.body));
  const s1 = await call("POST", `/api/ads/${offerId}/start`, { token: tokens.A });
  check("start", s1.status === 200 && s1.body.price === 0.5 && s1.body.seconds === 5, j(s1.body));
  await AdView.updateOne({ campaign: offerId, viewer: userIds.A }, { $set: { startedAt: new Date(Date.now() - 6000) } });
  const c1 = await call("POST", `/api/ads/${offerId}/claim`, { token: tokens.A });
  check("paid ₹0.50", c1.status === 200 && c1.body.paid === true && c1.body.amount === 0.5, j(c1.body));
  check("from the maker's balance to hers", (await balanceOf("M")) === 499.5 && (await balanceOf("A")) === 0.5, `${await balanceOf("M")} / ${await balanceOf("A")}`);
  const again = await call("POST", `/api/ads/${offerId}/start`, { token: tokens.A });
  check("only once", again.body?.code === "seen", j(again.body));
  const th2 = await call("GET", `/api/tools/inbox/${clientId}`, { token: tokens.A });
  const om2 = (th2.body?.messages || []).find((m) => m.kind === "offer");
  check("her thread shows it paid", om2 && om2.offer.paid === true && om2.offer.amount === 0.5, j(om2));
  const mine = await call("GET", `/api/tools/apps/${clientId}/offers`, { token: tokens.M });
  check("the maker sees 1 reader, ₹0.50 spent", mine.body?.offers?.[0]?.readers === 1 && mine.body.offers[0].spent === 0.5, j(mine.body?.offers));
  const adsList = await call("GET", "/api/ads/campaigns", { token: tokens.M });
  check("not listed among the maker's ads", !(adsList.body?.campaigns || []).some((c) => c.id === offerId), "");

  console.log("\n5. stop and report");
  const off = await call("POST", `/api/tools/inbox/${clientId}/settings`, { token: tokens.A, body: { needed: false } });
  check("Asha stops needed messages", off.body?.settings?.needed === false, j(off.body));
  const after = await call("POST", "/api/tools/v1/messages", { headers: { Authorization: basic }, body: { to: asha.sub, title: "Again" } });
  check("the app can't reach her now", after.status === 403, j(after.body));
  const rep = await call("POST", `/api/tools/messages/${om2.id}/report`, { token: tokens.A });
  check("reported", rep.status === 200 && rep.body.settings.offers === false, j(rep.body));
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
