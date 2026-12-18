// Sign in with GLOOBAL (server/lib/signInWithGloobal.js): the whole
// OpenID Connect round trip on in-memory models — an app sends a person to
// GLOOBAL, the person allows after the fingerprint / face check, the app
// swaps the one-time code (PKCE) for a signed ID token, and asks who it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createSignInWithGloobal, SignInError, goodRedirect } = require("../server/lib/signInWithGloobal.js");

import { fakeModel } from "./fake-models.mjs";

const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const pkce = () => { const verifier = b64u(crypto.randomBytes(32)); return { verifier, challenge: b64u(crypto.createHash("sha256").update(verifier).digest()) }; };
const decode = (jwt) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));

function world({ verified = true, checked = true } = {}) {
  const m = { ToolApp: fakeModel(), ToolGrant: fakeModel(), ToolAuth: fakeModel(), ToolToken: fakeModel(), SigningKey: fakeModel(), ToolSubject: fakeModel({ unique: [["clientId", "userId"], ["clientId", "symbols"]] }), User: fakeModel() };
  const state = { verified, checked };
  const sig = createSignInWithGloobal({
    ...m, secret: "test-secret", issuer: "https://api.example", appUrl: "https://app.example",
    hostProblem: async () => (state.verified ? null : { code: "verify_id" }),
    personCheckedUntil: async () => (state.checked ? new Date(Date.now() + 60000) : null),
  });
  return { m, sig, state };
}
async function people(m) {
  const builder = await m.User.create({ fullName: "Asha Builder", symbolId: "■■■□□□○○○△△△" });
  const person = await m.User.create({ fullName: "Ravi Kumar", symbolId: "□■□■□■○△○△○△" });
  return { builder, person };
}
async function goThrough(sig, app, person, { scope = "openid profile", chosen = ["profile"], nonce = "n-1" } = {}) {
  const { verifier, challenge } = pkce();
  const r = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: app.redirectUris[0], scope, state: "st-9", nonce, code_challenge: challenge, code_challenge_method: "S256" });
  const reqId = new URL(r.redirect).searchParams.get("signin");
  const back = await sig.allow(person._id, reqId, chosen);
  const u = new URL(back.redirect);
  return { verifier, reqId, code: u.searchParams.get("code"), state: u.searchParams.get("state"), back: u };
}

test("redirect addresses: https, or http on this computer; never a # part", () => {
  assert.equal(goodRedirect("https://tool.example/cb"), true);
  assert.equal(goodRedirect("http://localhost:3000/cb"), true);
  assert.equal(goodRedirect("http://tool.example/cb"), false);
  assert.equal(goodRedirect("https://tool.example/cb#x"), false);
  assert.equal(goodRedirect("javascript:alert(1)"), false);
});

test("only a verified GLOOBAL ID can make an app; the secret is shown once and kept as a hash", async () => {
  const { m, sig, state } = world();
  const { builder } = await people(m);
  state.verified = false;
  await assert.rejects(() => sig.makeApp(builder._id, { name: "Quiz", redirectUris: ["https://quiz.example/cb"] }), (e) => e instanceof SignInError && e.code === "verify_id");
  state.verified = true;
  await assert.rejects(() => sig.makeApp(builder._id, { name: "Quiz", redirectUris: ["http://quiz.example/cb"] }), (e) => e.code === "bad_redirect");
  const made = await sig.makeApp(builder._id, { name: "Quiz", about: "Daily quiz", homeUrl: "https://quiz.example", redirectUris: ["https://quiz.example/cb"] });
  assert.match(made.app.clientId, /^gt_[0-9a-f]{20}$/);
  assert.match(made.clientSecret, /^gts_/);
  assert.ok(!JSON.stringify(m.ToolApp.rows).includes(made.clientSecret), "the secret itself is never stored");
  const page = await sig.makeApp(builder._id, { name: "Page tool", redirectUris: ["https://page.example/"], publicClient: true });
  assert.equal(page.clientSecret, undefined);
  assert.equal((await sig.myApps(builder._id)).length, 2);
});

test("the round trip: allow after fingerprint / face, swap the code with PKCE, a signed ID token and userinfo", async () => {
  const { m, sig, state } = world();
  const { builder, person } = await people(m);
  const { app, clientSecret } = await sig.makeApp(builder._id, { name: "Quiz", homeUrl: "https://quiz.example", redirectUris: ["https://quiz.example/cb"] });

  // Wrong app or wrong return address: refused, never redirected.
  await assert.rejects(() => sig.authorize({ client_id: "gt_nope", redirect_uri: "https://quiz.example/cb" }), (e) => e.code === "unknown_app");
  await assert.rejects(() => sig.authorize({ client_id: app.clientId, redirect_uri: "https://evil.example/cb" }), (e) => e.code === "bad_redirect");
  // No PKCE: sent back with an error.
  const noPkce = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: "https://quiz.example/cb", scope: "openid", state: "s" });
  assert.equal(new URL(noPkce.redirect).searchParams.get("error"), "invalid_request");

  const { verifier, challenge } = pkce();
  const r = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: "https://quiz.example/cb", scope: "openid profile gloobal_id", state: "st-9", nonce: "n-1", code_challenge: challenge, code_challenge_method: "S256" });
  const to = new URL(r.redirect);
  assert.equal(to.origin, "https://app.example");
  const reqId = to.searchParams.get("signin");

  const d = await sig.details(person._id, reqId);
  assert.equal(d.app.name, "Quiz");
  assert.equal(d.app.by, "Asha Builder");
  assert.deepEqual(d.asks, ["openid", "profile", "gloobal_id"]);
  assert.equal(d.before, null);

  // Not checked with fingerprint / face: no.
  state.checked = false;
  await assert.rejects(() => sig.allow(person._id, reqId, ["profile"]), (e) => e.code === "person_check");
  state.checked = true;
  // Ticks the name only, not the GLOOBAL ID.
  const back = new URL((await sig.allow(person._id, reqId, ["profile"])).redirect);
  assert.equal(back.origin + back.pathname, "https://quiz.example/cb");
  assert.equal(back.searchParams.get("state"), "st-9");
  const code = back.searchParams.get("code");
  await assert.rejects(() => sig.allow(person._id, reqId, []), (e) => e.code === "answered");

  // Wrong verifier, wrong secret: no.
  await assert.rejects(() => sig.token({ grant_type: "authorization_code", code, redirect_uri: "https://quiz.example/cb", client_id: app.clientId, client_secret: "gts_wrong", code_verifier: verifier }), (e) => e.code === "invalid_client");
  const t = await sig.token({ grant_type: "authorization_code", code, redirect_uri: "https://quiz.example/cb", code_verifier: verifier }, { id: app.clientId, secret: clientSecret });
  assert.equal(t.token_type, "Bearer");
  assert.equal(t.scope, "openid profile");
  const claims = decode(t.id_token);
  assert.equal(claims.iss, "https://api.example");
  assert.equal(claims.aud, app.clientId);
  assert.equal(claims.nonce, "n-1");
  assert.equal(claims.verified_human, true);
  assert.equal(claims.name, "Ravi Kumar");
  assert.equal(claims.gloobal_id, undefined, "not ticked, not sent");
  assert.deepEqual(claims.amr, ["hwk", "user"]);

  // The signature checks out with the published key.
  const { keys } = await sig.jwks();
  const pub = crypto.createPublicKey({ key: keys[0], format: "jwk" });
  const [h, b, s] = t.id_token.split(".");
  assert.equal(JSON.parse(Buffer.from(h, "base64url")).kid, keys[0].kid);
  assert.ok(crypto.verify("RSA-SHA256", Buffer.from(`${h}.${b}`), pub, Buffer.from(s, "base64url")));
  assert.ok(!JSON.stringify(keys[0]).includes('"d"'), "only the public half is published");

  // The code works once; using it again ends what it gave.
  await assert.rejects(() => sig.token({ grant_type: "authorization_code", code, redirect_uri: "https://quiz.example/cb", code_verifier: verifier }, { id: app.clientId, secret: clientSecret }), (e) => e.code === "invalid_grant");
  await assert.rejects(() => sig.userinfo(t.access_token), (e) => e.code === "invalid_token");
});

test("a private ID per app: the same person is someone different to each app, and the same to one app every time", async () => {
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const a = (await sig.makeApp(builder._id, { name: "Page A", redirectUris: ["https://a.example/"], publicClient: true })).app;
  const b = (await sig.makeApp(builder._id, { name: "Page B", redirectUris: ["https://b.example/"], publicClient: true })).app;
  const subOf = async (app) => {
    const g = await goThrough(sig, app, person, { scope: "openid", chosen: [] });
    const t = await sig.token({ grant_type: "authorization_code", code: g.code, redirect_uri: app.redirectUris[0], client_id: app.clientId, code_verifier: g.verifier });
    const info = await sig.userinfo(t.access_token);
    assert.equal(info.sub, decode(t.id_token).sub);
    assert.equal(info.name, undefined, "openid alone: no name");
    return info.sub;
  };
  const a1 = await subOf(a); const a2 = await subOf(a); const b1 = await subOf(b);
  assert.equal(a1, a2);
  assert.notEqual(a1, b1);
  assert.ok(!a1.includes(String(person._id)));
});

test("connected apps: the person sees them and takes access back in one tap", async () => {
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const app = (await sig.makeApp(builder._id, { name: "Page", redirectUris: ["https://p.example/"], publicClient: true })).app;
  const g = await goThrough(sig, app, person, { scope: "openid profile", chosen: ["profile"] });
  const t = await sig.token({ grant_type: "authorization_code", code: g.code, redirect_uri: "https://p.example/", client_id: app.clientId, code_verifier: g.verifier });
  const list = await sig.connected(person._id);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Page");
  assert.deepEqual(list[0].scopes, ["openid", "profile"]);
  await sig.disconnect(person._id, app.clientId);
  assert.equal((await sig.connected(person._id)).length, 0);
  await assert.rejects(() => sig.userinfo(t.access_token), (e) => e.code === "invalid_token");
});

test("saying no sends the person back with access_denied; a builder edits, turns off and renews the secret", async () => {
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const { app, clientSecret } = await sig.makeApp(builder._id, { name: "Quiz", redirectUris: ["https://quiz.example/cb"] });
  const { challenge } = pkce();
  const r = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: "https://quiz.example/cb", scope: "openid", state: "z", code_challenge: challenge, code_challenge_method: "S256" });
  const back = new URL((await sig.deny(person._id, new URL(r.redirect).searchParams.get("signin"))).redirect);
  assert.equal(back.searchParams.get("error"), "access_denied");
  assert.equal(back.searchParams.get("state"), "z");

  await assert.rejects(() => sig.editApp(person._id, app.clientId, { name: "Mine now" }), (e) => e.code === "not_found");
  const edited = await sig.editApp(builder._id, app.clientId, { name: "Quiz Daily", redirectUris: ["https://quiz.example/cb", "http://localhost:5173/cb"] });
  assert.equal(edited.name, "Quiz Daily");
  const { clientSecret: fresh } = await sig.newSecret(builder._id, app.clientId);
  assert.notEqual(fresh, clientSecret);
  await sig.editApp(builder._id, app.clientId, { status: "off" });
  await assert.rejects(() => sig.authorize({ client_id: app.clientId, redirect_uri: "https://quiz.example/cb" }), (e) => e.code === "unknown_app");
});

test("discovery speaks the standard: code flow, PKCE S256, RS256, pairwise subjects", () => {
  const { sig } = world();
  const d = sig.discovery();
  assert.equal(d.issuer, "https://api.example");
  assert.equal(d.authorization_endpoint, "https://api.example/oauth/authorize");
  assert.deepEqual(d.code_challenge_methods_supported, ["S256"]);
  assert.deepEqual(d.id_token_signing_alg_values_supported, ["RS256"]);
  assert.deepEqual(d.subject_types_supported, ["pairwise"]);
});

test("over HTTP: open CORS on the standard endpoints, a 302 to GLOOBAL, a form-encoded token swap with Basic auth", async () => {
  const express = require("../server/node_modules/express");
  const { openCors } = require("../server/lib/signInWithGloobal.js");
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const { app: tool, clientSecret } = await sig.makeApp(builder._id, { name: "Quiz", redirectUris: ["https://quiz.example/cb"] });
  const app = express();
  app.use(express.json());
  app.use(openCors);
  sig.mount(app, (req, res, next) => { req.authUser = { _id: person._id }; next(); }, { urlencoded: express.urlencoded({ extended: false }) });
  const server = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const pre = await fetch(`${base}/oauth/token`, { method: "OPTIONS", headers: { Origin: "https://quiz.example", "Access-Control-Request-Method": "POST" } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), "*");
    const conf = await (await fetch(`${base}/.well-known/openid-configuration`)).json();
    assert.equal(conf.token_endpoint, "https://api.example/oauth/token");

    const { verifier, challenge } = pkce();
    const q = new URLSearchParams({ response_type: "code", client_id: tool.clientId, redirect_uri: "https://quiz.example/cb", scope: "openid profile", state: "s1", code_challenge: challenge, code_challenge_method: "S256" });
    const go = await fetch(`${base}/oauth/authorize?${q}`, { redirect: "manual" });
    assert.equal(go.status, 302);
    const reqId = new URL(go.headers.get("location")).searchParams.get("signin");
    const bad = await fetch(`${base}/oauth/authorize?client_id=${tool.clientId}&redirect_uri=https://evil.example/`, { redirect: "manual" });
    assert.equal(bad.status, 400);

    const details = await (await fetch(`${base}/api/tools/signin/${reqId}`)).json();
    assert.equal(details.app.name, "Quiz");
    const allowed = await (await fetch(`${base}/api/tools/signin/${reqId}/allow`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scopes: ["profile"] }) })).json();
    const code = new URL(allowed.redirect).searchParams.get("code");

    const tok = await fetch(`${base}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(`${tool.clientId}:${clientSecret}`).toString("base64") },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: "https://quiz.example/cb", code_verifier: verifier }),
    });
    assert.equal(tok.status, 200);
    assert.equal(tok.headers.get("cache-control"), "no-store");
    const t = await tok.json();
    const me = await (await fetch(`${base}/oauth/userinfo`, { headers: { Authorization: `Bearer ${t.access_token}` } })).json();
    assert.equal(me.name, "Ravi Kumar");
    assert.equal(me.verified_human, true);
    const nobody = await fetch(`${base}/oauth/userinfo`, { headers: { Authorization: "Bearer gat_nothing" } });
    assert.equal(nobody.status, 401);
    assert.match(nobody.headers.get("www-authenticate"), /invalid_token/);
  } finally { server.close(); }
});

test("the signing key is made once and kept: a second server (or a restart) signs with the same key; a new secret makes a new one", async () => {
  const SigningKey = fakeModel();
  const mk = (secret) => createSignInWithGloobal({ ToolApp: fakeModel(), ToolGrant: fakeModel(), ToolAuth: fakeModel(), ToolToken: fakeModel(), SigningKey, ToolSubject: fakeModel({ unique: [["clientId", "userId"], ["clientId", "symbols"]] }), User: fakeModel(), secret, issuer: "https://api.example" });
  const one = (await mk("s1").jwks()).keys[0];
  const two = (await mk("s1").jwks()).keys[0];
  assert.equal(one.kid, two.kid);
  assert.equal(SigningKey.rows.length, 1);
  assert.ok(!SigningKey.rows[0].sealed.includes("PRIVATE KEY"), "kept sealed, never as plain text");
  const other = (await mk("s2").jwks()).keys[0];
  assert.notEqual(other.kid, one.kid);
});

test("an app its maker turns off can't ask about anyone; a state too long is refused, not cut short", async () => {
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const app = (await sig.makeApp(builder._id, { name: "Page", redirectUris: ["https://p.example/"], publicClient: true })).app;
  const g = await goThrough(sig, app, person, { scope: "openid", chosen: [] });
  const t = await sig.token({ grant_type: "authorization_code", code: g.code, redirect_uri: "https://p.example/", client_id: app.clientId, code_verifier: g.verifier });
  assert.ok((await sig.userinfo(t.access_token)).sub);
  await sig.editApp(builder._id, app.clientId, { status: "off" });
  await assert.rejects(() => sig.userinfo(t.access_token), (e) => e.status === 401 && e.code === "invalid_token");
  await sig.editApp(builder._id, app.clientId, { status: "active" });
  const { challenge } = pkce();
  const r = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: "https://p.example/", scope: "openid", state: "x".repeat(501), code_challenge: challenge, code_challenge_method: "S256" });
  assert.equal(new URL(r.redirect).searchParams.get("error"), "invalid_request");
});

test("a person whose account is gone: the app's token stops working (401), it doesn't crash", async () => {
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const app = (await sig.makeApp(builder._id, { name: "Page", redirectUris: ["https://p.example/"], publicClient: true })).app;
  const g = await goThrough(sig, app, person, { scope: "openid", chosen: [] });
  const t = await sig.token({ grant_type: "authorization_code", code: g.code, redirect_uri: "https://p.example/", client_id: app.clientId, code_verifier: g.verifier });
  await m.User.deleteOne({ _id: person._id });
  await assert.rejects(() => sig.userinfo(t.access_token), (e) => e.status === 401 && e.code === "invalid_token");
});

test("codes: one app can't use another's; the return address must match; an old code has run out", async () => {
  let clock = Date.now();
  const m = { ToolApp: fakeModel(), ToolGrant: fakeModel(), ToolAuth: fakeModel(), ToolToken: fakeModel(), SigningKey: fakeModel(), ToolSubject: fakeModel({ unique: [["clientId", "userId"], ["clientId", "symbols"]] }), User: fakeModel() };
  const sig = createSignInWithGloobal({ ...m, secret: "s", issuer: "https://api.example", personCheckedUntil: async () => new Date(clock + 60000), now: () => clock });
  const { builder, person } = await people(m);
  const a = (await sig.makeApp(builder._id, { name: "Page A", redirectUris: ["https://a.example/"], publicClient: true })).app;
  const b = (await sig.makeApp(builder._id, { name: "Page B", redirectUris: ["https://b.example/"], publicClient: true })).app;
  const g1 = await goThrough(sig, a, person, { scope: "openid", chosen: [] });
  await assert.rejects(() => sig.token({ grant_type: "authorization_code", code: g1.code, redirect_uri: "https://a.example/", client_id: b.clientId, code_verifier: g1.verifier }), (e) => e.code === "invalid_grant");
  const g2 = await goThrough(sig, a, person, { scope: "openid", chosen: [] });
  await assert.rejects(() => sig.token({ grant_type: "authorization_code", code: g2.code, redirect_uri: "https://a.example/other", client_id: a.clientId, code_verifier: g2.verifier }), (e) => e.code === "invalid_grant");
  const g3 = await goThrough(sig, a, person, { scope: "openid", chosen: [] });
  clock += 3 * 60 * 1000;
  await assert.rejects(() => sig.token({ grant_type: "authorization_code", code: g3.code, redirect_uri: "https://a.example/", client_id: a.clientId, code_verifier: g3.verifier }), (e) => e.code === "invalid_grant");
  // An Allow screen opened after ten minutes: run out.
  const { challenge } = pkce();
  const r = await sig.authorize({ response_type: "code", client_id: a.clientId, redirect_uri: "https://a.example/", scope: "openid", code_challenge: challenge, code_challenge_method: "S256" });
  clock += 11 * 60 * 1000;
  await assert.rejects(() => sig.details(person._id, new URL(r.redirect).searchParams.get("signin")), (e) => e.code === "expired");
});

test("the ID in an app: twenty GLOOBAL symbols like a transaction ID, the same digits for the app's code, kept after the app is removed", async () => {
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const app = (await sig.makeApp(builder._id, { name: "Page", redirectUris: ["https://p.example/"], publicClient: true })).app;
  const g = await goThrough(sig, app, person, { scope: "openid", chosen: [] });
  const t = await sig.token({ grant_type: "authorization_code", code: g.code, redirect_uri: "https://p.example/", client_id: app.clientId, code_verifier: g.verifier });
  const info = await sig.userinfo(t.access_token);
  assert.match(info.gloobal_app_id, /^[−+×=○□●■]{20}$/u);
  assert.match(info.sub, /^[0-7]{20}$/);
  const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
  assert.equal([...info.gloobal_app_id].map((c) => SYMBOLS.indexOf(c)).join(""), info.sub, "the digits are the symbols, one for one");
  assert.equal(decode(t.id_token).gloobal_app_id, info.gloobal_app_id);
  assert.equal((await sig.connected(person._id))[0].appId, info.gloobal_app_id);
  // Removed and signed in again: still the same person to the app.
  await sig.disconnect(person._id, app.clientId);
  const g2 = await goThrough(sig, app, person, { scope: "openid", chosen: [] });
  const t2 = await sig.token({ grant_type: "authorization_code", code: g2.code, redirect_uri: "https://p.example/", client_id: app.clientId, code_verifier: g2.verifier });
  assert.equal((await sig.userinfo(t2.access_token)).sub, info.sub);
  assert.equal(m.ToolSubject.rows.length, 1);
});

test("two people can never share an ID in one app: if the symbols are taken, the next free ones are used", async () => {
  const { m, sig } = world();
  const { builder, person } = await people(m);
  const app = (await sig.makeApp(builder._id, { name: "Page", redirectUris: ["https://p.example/"], publicClient: true })).app;
  // Work out the person's first choice, then give it to someone else first.
  const probe = createSignInWithGloobal({ ToolApp: fakeModel(), ToolGrant: fakeModel(), ToolAuth: fakeModel(), ToolToken: fakeModel(), SigningKey: fakeModel(), ToolSubject: fakeModel(), User: fakeModel(), secret: "test-secret", issuer: "https://api.example" });
  const first = (await probe.subjectFor(person._id, app.clientId)).symbols;
  await m.ToolSubject.create({ clientId: app.clientId, userId: "someone-else", symbols: first });
  const mine = await sig.subjectFor(person._id, app.clientId);
  assert.notEqual(mine.symbols, first);
  assert.match(mine.symbols, /^[−+×=○□●■]{20}$/u);
  assert.equal((await sig.subjectFor(person._id, app.clientId)).symbols, mine.symbols, "and kept from then on");
  // In another app, a different ID altogether.
  const other = (await sig.makeApp(builder._id, { name: "Other", redirectUris: ["https://o.example/"], publicClient: true })).app;
  assert.notEqual((await sig.subjectFor(person._id, other.clientId)).symbols, mine.symbols);
});
