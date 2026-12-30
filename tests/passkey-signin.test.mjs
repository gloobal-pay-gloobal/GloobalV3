// Signing in with fingerprint / face alone (server/lib/passkeySignin.js,
// 30 Dec 2026) — Helloo's way in, with no PIN. A real WebAuthn answer is
// made here with a P-256 key (what a phone's passkey is) and checked by the
// same @simplewebauthn/server the server uses.
//   - The finger or face must have been used (UV), not just the phone held.
//   - Each answer works once; an old or another account's key is refused.
//   - No passkey yet: no_passkey (Helloo sends the person to GLOOBAL).
//   - Helloo's origin uses GLOOBAL's passkey (rpID gloobalv3.netlify.app).
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server");
const require = createRequire(path.join(SERVER, "package.json"));
const { createPasskeySignin } = require(path.join(SERVER, "lib", "passkeySignin.js"));

const RP = "gloobalv3.netlify.app";
const HELLOO = "https://gloobalhelloo.netlify.app";
const b64u = (b) => Buffer.from(b).toString("base64url");

// A phone's passkey: a P-256 key, its public half as a COSE key.
function makePasskey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const x = Buffer.from(jwk.x, "base64url"), y = Buffer.from(jwk.y, "base64url");
  const cose = Buffer.concat([Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]), x, Buffer.from([0x22, 0x58, 0x20]), y]);
  const id = b64u(crypto.randomBytes(16));
  let counter = 0;
  return {
    stored: { id, publicKey: cose, counter: 0, transports: ["internal"] },
    // flags: 0x01 user present, 0x04 user verified (the finger / face).
    answer(challenge, { origin = HELLOO, rpId = RP, uv = true } = {}) {
      counter += 1;
      const auth = Buffer.concat([crypto.createHash("sha256").update(rpId).digest(), Buffer.from([uv ? 0x05 : 0x01]), Buffer.from([0, 0, 0, counter])]);
      const client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge, origin, crossOrigin: false }));
      const sig = crypto.sign("sha256", Buffer.concat([auth, crypto.createHash("sha256").update(client).digest()]), privateKey);
      return { id, rawId: id, type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: b64u(client), authenticatorData: b64u(auth), signature: b64u(sig), userHandle: null } };
    },
  };
}

function setup() {
  const key = makePasskey();
  const users = [
    { _id: "u1", symbolId: "ID-ASHA", mobile: "+919800000001", passkeys: [key.stored], save: async () => {} },
    { _id: "u2", symbolId: "ID-RAVI", mobile: "+919800000002", passkeys: [], save: async () => {} },
  ];
  const audits = [], pins = [], tokens = [];
  const User = { findOne: async (q) => users.find((u) => u.symbolId === q.symbolId) || null };
  const Pin = { updateOne: async (q, u) => { pins.push(q); } };
  const findUser = async (id) => ({ user: users.find((u) => u.mobile === id) || null });
  // The server's own: the challenge kept on the user, used once.
  const stashChallenge = async (u, c) => { u.currentChallenge = c; };
  const consumeChallenge = async (u) => { const c = u.currentChallenge; u.currentChallenge = null; return c || null; };
  // The server's getWebAuthnConfig, as written in server.js.
  const src = fs.readFileSync(path.join(SERVER, "server.js"), "utf8");
  const fnSrc = src.slice(src.indexOf("function getWebAuthnConfig(req) {"), src.indexOf("// ── WebAuthn challenge lifetime"));
  const getWebAuthnConfig = new Function(`${fnSrc}; return getWebAuthnConfig;`)();
  const lib = createPasskeySignin({
    User, Pin, findUser, getWebAuthnServer: async () => require("@simplewebauthn/server"), getWebAuthnConfig, stashChallenge, consumeChallenge,
    sessionToken: async (req, u, app) => { tokens.push({ u: u.symbolId, app }); return `tok-${u.symbolId}-${app}`; },
    publicUserPayload: async (u) => ({ symbolId: u.symbolId }),
    recordAudit: (a) => audits.push(a),
  });
  const call = (fn, body, origin = HELLOO) => new Promise((resolve) => {
    const req = { body, get: (h) => (h.toLowerCase() === "origin" ? origin : undefined), headers: { origin } };
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
    fn(req, res);
  });
  return { key, users, audits, pins, tokens, lib, call, getWebAuthnConfig };
}

test("Helloo signs in with the number and the phone's fingerprint — no PIN; GLOOBAL's passkey, Helloo's origin", async () => {
  const { key, lib, call, tokens, pins, audits, users, getWebAuthnConfig } = setup();
  assert.deepEqual(getWebAuthnConfig({ get: () => HELLOO }), { rpName: "Gloobal Pay", rpID: RP, origin: HELLOO });
  assert.equal(getWebAuthnConfig({ get: () => "http://localhost:5173" }).rpID, "localhost");
  const o = await call(lib.options, { identifier: "+919800000001" });
  assert.equal(o.status, 200);
  assert.equal(o.body.rpId, RP);
  assert.equal(o.body.userVerification, "required");
  assert.deepEqual(o.body.allowCredentials.map((c) => c.id), [key.stored.id]);
  const v = await call(lib.verify, { identifier: "+919800000001", response: key.answer(o.body.challenge), app: "helloo" });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.equal(v.body.token, "tok-ID-ASHA-helloo", "a Helloo session");
  assert.deepEqual(tokens, [{ u: "ID-ASHA", app: "helloo" }]);
  assert.equal(users[0].passkeys[0].counter, 1, "the counter moves");
  assert.equal(pins.length, 1, "counts as just confirmed it's you");
  assert.equal(audits.at(-1).status, "success");
});

test("the finger or face must have been used: a passkey answer without it is refused", async () => {
  const { key, lib, call, tokens, audits } = setup();
  const o = await call(lib.options, { identifier: "ID-ASHA" });
  const v = await call(lib.verify, { identifier: "ID-ASHA", response: key.answer(o.body.challenge, { uv: false }), app: "helloo" });
  assert.equal(v.status, 401); assert.equal(v.body.code, "refused");
  assert.equal(tokens.length, 0); assert.equal(audits.at(-1).status, "failed");
});

test("one answer signs in once; another site's answer and another phone's key are refused", async () => {
  const { key, lib, call, tokens } = setup();
  const o = await call(lib.options, { identifier: "ID-ASHA" });
  const ans = key.answer(o.body.challenge);
  assert.equal((await call(lib.verify, { identifier: "ID-ASHA", response: ans })).status, 200);
  const again = await call(lib.verify, { identifier: "ID-ASHA", response: ans });
  assert.equal(again.status, 400); assert.equal(again.body.code, "expired");
  // Made for a look-alike site: refused.
  const o2 = await call(lib.options, { identifier: "ID-ASHA" });
  assert.equal((await call(lib.verify, { identifier: "ID-ASHA", response: key.answer(o2.body.challenge, { origin: "https://gloobal-pay.example" }) })).status, 401);
  // A key this account never turned on.
  const other = makePasskey();
  const o3 = await call(lib.options, { identifier: "ID-ASHA" });
  const r3 = await call(lib.verify, { identifier: "ID-ASHA", response: other.answer(o3.body.challenge) });
  assert.equal(r3.status, 404); assert.equal(r3.body.code, "other_passkey");
  assert.equal(tokens.length, 1);
});

test("no fingerprint turned on yet → no_passkey; nobody with that number → no_account", async () => {
  const { lib, call } = setup();
  const none = await call(lib.options, { identifier: "+919800000002" });
  assert.equal(none.status, 404); assert.equal(none.body.code, "no_passkey");
  assert.match(none.body.message, /Turn it on in GLOOBAL/);
  const nobody = await call(lib.options, { identifier: "+919811111111" });
  assert.equal(nobody.status, 404); assert.equal(nobody.body.code, "no_account");
  const bare = await call(lib.verify, { identifier: "ID-ASHA" });
  assert.equal(bare.status, 400);
});

test("wired in: mounted behind the sign-in limits and the app-origin rule", () => {
  const src = fs.readFileSync(path.join(SERVER, "server.js"), "utf8");
  assert.match(src, /passkeySigninLib\.createPasskeySignin\(\{/);
  assert.match(src, /limits: \[credentialLimit, credentialAccountLimit, requireWebAuthnOrigin\]/);
});
