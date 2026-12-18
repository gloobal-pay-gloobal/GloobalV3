// Sign in with GLOOBAL (18 Dec 2026), end to end against a real server and
// database: a verified GLOOBAL ID registers an app (an unverified one
// can't), a person is sent to authorize, allows after the fingerprint /
// face check, the app swaps the code with PKCE for an RS256 ID token that
// checks out against /oauth/jwks, asks userinfo, and the person takes the
// app back.
//
//   cd server && node tests/sign-in-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_sign_in_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5271";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";
process.env.OIDC_ISSUER = `http://127.0.0.1:${process.env.PORT}`;
process.env.GLOOBAL_APP_URL = "https://gloobal.app.test";

const mongoose = require("mongoose");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const ProfilePhoto = require(join(BACKEND, "models/ProfilePhoto"));
const SigningKey = require(join(BACKEND, "models/SigningKey"));
const ToolToken = require(join(BACKEND, "models/ToolToken"));
const ToolSubject = require(join(BACKEND, "models/ToolSubject"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) => Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";
const ACCOUNTS = [
  { key: "B", id: symbolId(81), mobile: "+919000000981", name: "Ravi Builder", verified: true },
  { key: "P", id: symbolId(82), mobile: "+919000000982", name: "Asha Person", verified: true },
  { key: "U", id: symbolId(83), mobile: "+919000000983", name: "Uma Unverified", verified: false },
];
const tokens = {}; const userIds = {};

const call = async (method, path, { body, token, headers = {}, form, redirect } = {}) => {
  const h = { ...headers };
  let payload;
  if (form) { h["Content-Type"] = "application/x-www-form-urlencoded"; payload = new URLSearchParams(form).toString(); }
  else if (body !== undefined) { h["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  if (token) h.Authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${path}`, { method, headers: h, body: payload, redirect: redirect || "follow" });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* not json */ }
  return { status: response.status, body: parsed, headers: response.headers };
};
let failures = 0;
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };
const j = (v) => JSON.stringify(v);
const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function setUp() {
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
    const u = await User.findOne({ symbolId: a.id }).lean();
    userIds[a.key] = String(u._id);
    if (a.verified) {
      // Verified as the app would leave them: a passkey and a live photo.
      await User.updateOne({ _id: u._id }, { $set: { passkeys: [{ id: `cred-${a.key}`, publicKey: Buffer.from("x"), counter: 0, transports: [] }] } });
      await ProfilePhoto.create({ userId: u._id, dataUrl: "data:image/jpeg;base64,AAAA", mimeType: "image/jpeg", bytes: 3 });
    }
  }
}

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
  });
  await setUp();

  console.log("\n1. the standard addresses");
  const conf = await call("GET", "/.well-known/openid-configuration", { headers: { Origin: "https://quiz.example" } });
  check("discovery names this server and PKCE S256", conf.status === 200 && conf.body.issuer === BASE && conf.body.code_challenge_methods_supported?.[0] === "S256", j(conf.body));
  check("open to any app's page (CORS *)", conf.headers.get("access-control-allow-origin") === "*", conf.headers.get("access-control-allow-origin"));

  console.log("\n2. registering an app");
  const notYet = await call("POST", "/api/tools/apps", { token: tokens.U, body: { name: "Uma's app", redirectUris: ["https://uma.example/cb"] } });
  check("an unverified GLOOBAL ID can't", notYet.status === 403 && notYet.body?.code === "verify_id", j(notYet.body));
  const made = await call("POST", "/api/tools/apps", { token: tokens.B, body: { name: "Daily Quiz", about: "A quiz", homeUrl: "https://quiz.example", redirectUris: ["https://quiz.example/cb"] } });
  const clientId = made.body?.app?.clientId; const secret = made.body?.clientSecret;
  check("a verified one can: client ID and a secret shown once", made.status === 200 && /^gt_/.test(clientId || "") && /^gts_/.test(secret || ""), j(made.body));
  const mine = await call("GET", "/api/tools/apps", { token: tokens.B });
  check("listed as theirs, no secret in the list", mine.body?.apps?.length === 1 && !j(mine.body).includes(secret), j(mine.body));

  console.log("\n3. the person signs in");
  const verifier = b64u(crypto.randomBytes(40));
  const challenge = b64u(crypto.createHash("sha256").update(verifier).digest());
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: "https://quiz.example/cb", scope: "openid profile", state: "st", nonce: "nn", code_challenge: challenge, code_challenge_method: "S256" });
  const go = await call("GET", `/oauth/authorize?${q}`, { redirect: "manual" });
  const loc = go.headers.get("location") || "";
  check("sent to GLOOBAL's Allow screen", go.status === 302 && loc.startsWith("https://gloobal.app.test/?signin="), loc);
  const reqId = new URL(loc).searchParams.get("signin");
  const d = await call("GET", `/api/tools/signin/${reqId}`, { token: tokens.P });
  check("the Allow screen: the app, who made it, what it asks", d.status === 200 && d.body.app.name === "Daily Quiz" && d.body.app.by === "Ravi Builder" && d.body.asks.join() === "openid,profile" && d.body.verified === true && d.body.checked === false, j(d.body));
  const early = await call("POST", `/api/tools/signin/${reqId}/allow`, { token: tokens.P, body: { scopes: ["profile"] } });
  check("not before the fingerprint / face check", early.status === 403 && early.body?.code === "person_check", j(early.body));
  await User.updateOne({ _id: userIds.P }, { $set: { viewCheckedUntil: new Date(Date.now() + 5 * 60 * 1000) } });
  const ok = await call("POST", `/api/tools/signin/${reqId}/allow`, { token: tokens.P, body: { scopes: ["profile"] } });
  const back = new URL(ok.body?.redirect || "https://x/");
  check("allowed: back to the app with a code and its state", ok.status === 200 && back.origin === "https://quiz.example" && back.searchParams.get("state") === "st" && !!back.searchParams.get("code"), j(ok.body));

  console.log("\n4. the app swaps the code");
  const basic = "Basic " + Buffer.from(`${clientId}:${secret}`).toString("base64");
  const bad = await call("POST", "/oauth/token", { headers: { Authorization: basic }, form: { grant_type: "authorization_code", code: back.searchParams.get("code"), redirect_uri: "https://quiz.example/cb", code_verifier: b64u(crypto.randomBytes(40)) } });
  check("a wrong PKCE verifier: no", bad.status === 400 && bad.body?.error === "invalid_grant", j(bad.body));
  // The code was spent by that try (one use only) — go round again.
  const go2 = await call("GET", `/oauth/authorize?${q}`, { redirect: "manual" });
  const req2 = new URL(go2.headers.get("location")).searchParams.get("signin");
  const ok2 = await call("POST", `/api/tools/signin/${req2}/allow`, { token: tokens.P, body: { scopes: ["profile"] } });
  const code2 = new URL(ok2.body.redirect).searchParams.get("code");
  const t = await call("POST", "/oauth/token", { headers: { Authorization: basic }, form: { grant_type: "authorization_code", code: code2, redirect_uri: "https://quiz.example/cb", code_verifier: verifier } });
  check("tokens", t.status === 200 && t.body.token_type === "Bearer" && !!t.body.id_token && t.headers.get("cache-control") === "no-store", j(t.body));
  const [h, b, s] = String(t.body?.id_token || "..").split(".");
  const claims = JSON.parse(Buffer.from(b || "", "base64url").toString() || "{}");
  const jwks = await call("GET", "/oauth/jwks");
  const key = (jwks.body?.keys || []).find((k) => k.kid === JSON.parse(Buffer.from(h || "", "base64url").toString() || "{}").kid);
  const good = key && crypto.verify("RSA-SHA256", Buffer.from(`${h}.${b}`), crypto.createPublicKey({ key, format: "jwk" }), Buffer.from(s, "base64url"));
  check("the ID token's signature checks out with /oauth/jwks", !!good, j(jwks.body));
  check("its claims: this server, this app, the nonce, a real person, the name", claims.iss === BASE && claims.aud === clientId && claims.nonce === "nn" && claims.verified_human === true && claims.name === "Asha Person" && !claims.gloobal_id, j(claims));
  check("the signing key is kept sealed in the database", (await SigningKey.countDocuments()) === 1 && !(await SigningKey.findOne().lean()).sealed.includes("PRIVATE"), "");
  const me = await call("GET", "/oauth/userinfo", { token: t.body?.access_token });
  check("userinfo: the same private ID", me.status === 200 && me.body.sub === claims.sub && me.body.name === "Asha Person", j(me.body));
  check("the private ID is not the account's own id", !String(claims.sub).includes(userIds.P), claims.sub);
  check("the ID in the app: 20 GLOOBAL symbols, and the same as digits for the app's code", /^[−+×=○□●■]{20}$/u.test(me.body?.gloobal_app_id || "") && /^[0-7]{20}$/.test(claims.sub) && [...me.body.gloobal_app_id].map((c) => "−+×=○□●■".indexOf(c)).join("") === claims.sub, j({ id: me.body?.gloobal_app_id, sub: claims.sub }));

  console.log("\n5. taking it back");
  const list = await call("GET", "/api/tools/connected", { token: tokens.P });
  check("listed under the apps you signed in to", list.body?.apps?.length === 1 && list.body.apps[0].name === "Daily Quiz", j(list.body));
  const del = await call("DELETE", `/api/tools/connected/${clientId}`, { token: tokens.P });
  const after = await call("GET", "/oauth/userinfo", { token: t.body?.access_token });
  check("removed: its token stops working at once", del.status === 200 && after.status === 401 && (await ToolToken.countDocuments({ clientId })) === 0, j(after.body));
  check("its ID for the person is kept, so signing in again is the same person to the app", (await ToolSubject.countDocuments({ clientId })) === 1, "");
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
