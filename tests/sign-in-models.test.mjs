// The real mongoose models behind Sign in with GLOOBAL check every document
// the sign-in code writes: required fields, enums, lengths. (The database
// itself is exercised by server/tests/sign-in-db.test.mjs on GitHub.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";
const require = createRequire(import.meta.url);
const { createSignInWithGloobal } = require("../server/lib/signInWithGloobal.js");
const real = {
  ToolApp: require("../server/models/ToolApp.js"), ToolGrant: require("../server/models/ToolGrant.js"), ToolAuth: require("../server/models/ToolAuth.js"),
  ToolToken: require("../server/models/ToolToken.js"), SigningKey: require("../server/models/SigningKey.js"), ToolSubject: require("../server/models/ToolSubject.js"),
};
const mongoose = require("../server/node_modules/mongoose");

// A fake that refuses anything the real schema would refuse, and checks
// every $set against it too.
function checked(Real) {
  const f = fakeModel();
  const validate = (doc, label) => {
    const err = new Real(doc).validateSync();
    assert.equal(err, undefined, `${Real.modelName} ${label}: ${err && err.message}`);
  };
  const create = f.create; f.create = async (doc) => { validate(doc, "create"); return create(doc); };
  const fou = f.findOneAndUpdate; f.findOneAndUpdate = async (q, u, o) => {
    const r = await fou(q, u, o);
    if (r) { const { _id, createdAt, updatedAt, ...rest } = r; validate(rest, "update"); }
    return r;
  };
  return f;
}

test("every document the sign-in writes passes the real schemas", async () => {
  const m = { ToolApp: checked(real.ToolApp), ToolGrant: checked(real.ToolGrant), ToolAuth: checked(real.ToolAuth), ToolToken: checked(real.ToolToken), SigningKey: checked(real.SigningKey), ToolSubject: checked(real.ToolSubject), User: fakeModel() };
  const oid = () => new mongoose.Types.ObjectId();
  const builder = await m.User.create({ _id: oid(), fullName: "Ravi", symbolId: "■■■□□□○○○△△△" });
  const person = await m.User.create({ _id: oid(), fullName: "Asha", symbolId: "□■□■□■○△○△○△" });
  const sig = createSignInWithGloobal({ ...m, secret: "s", issuer: "https://api.example", personCheckedUntil: async () => new Date(Date.now() + 60000) });
  const { app, clientSecret } = await sig.makeApp(builder._id, { name: "Daily Quiz", about: "x".repeat(200), homeUrl: "https://q.example", redirectUris: ["https://q.example/cb"] });
  const crypto = await import("node:crypto");
  const b64u = (b) => Buffer.from(b).toString("base64url");
  const verifier = b64u(crypto.randomBytes(40));
  const r = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: "https://q.example/cb", scope: "openid profile gloobal_id", state: "s", nonce: "n", code_challenge: b64u(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256" });
  const back = new URL((await sig.allow(person._id, new URL(r.redirect).searchParams.get("signin"), ["profile", "gloobal_id"])).redirect);
  const t = await sig.token({ grant_type: "authorization_code", code: back.searchParams.get("code"), redirect_uri: "https://q.example/cb", code_verifier: verifier }, { id: app.clientId, secret: clientSecret });
  const info = await sig.userinfo(t.access_token);
  assert.equal(info.gloobal_id, "□■□■□■○△○△○△", "ticked, so sent");
  await sig.jwks();
  // A name too long or an "about" too long is refused by the code before the schema sees it.
  await assert.rejects(() => sig.makeApp(builder._id, { name: "x".repeat(41), redirectUris: ["https://q.example/cb"] }), (e) => e.code === "bad_name");
});

test("the indexes the database needs: one client ID, one grant per person and app, sign-ins and tokens that clear themselves", () => {
  const idx = (Model) => Model.schema.indexes().map(([k, o]) => ({ k: Object.keys(k).join(","), o }));
  assert.ok(real.ToolApp.schema.path("clientId").options.unique);
  assert.ok(idx(real.ToolGrant).some((i) => i.k === "userId,clientId" && i.o.unique));
  assert.ok(idx(real.ToolAuth).some((i) => i.k === "expiresAt" && i.o.expireAfterSeconds === 0));
  assert.ok(idx(real.ToolToken).some((i) => i.k === "expiresAt" && i.o.expireAfterSeconds === 0));
  assert.ok(real.ToolToken.schema.path("tokenHash").options.unique);
  assert.ok(real.SigningKey.schema.path("kid").options.unique);
  assert.ok(idx(real.ToolSubject).some((i) => i.k === "clientId,userId" && i.o.unique), "one ID per person per app");
  assert.ok(idx(real.ToolSubject).some((i) => i.k === "clientId,symbols" && i.o.unique), "never two people's in one app");
});
