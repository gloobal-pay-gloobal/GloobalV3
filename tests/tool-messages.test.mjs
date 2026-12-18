// Apps that message people on Helloo (server/lib/toolMessages.js), on
// in-memory models: nothing arrives without the person's yes, the app writes
// only to their ID in the app, offers are approved with the maker's PIN and
// go only to people who allowed offers (as many as the budget pays), and a
// report stops an app — for that person, and for everyone after enough.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";
const require = createRequire(import.meta.url);
const { createSignInWithGloobal, sha256 } = require("../server/lib/signInWithGloobal.js");
const { createToolMessages, NEEDED_PER_DAY, REPORTS_STOP } = require("../server/lib/toolMessages.js");

const b64u = (b) => Buffer.from(b).toString("base64url");
function world() {
  const m = { ToolApp: fakeModel(), ToolGrant: fakeModel(), ToolAuth: fakeModel(), ToolToken: fakeModel(), SigningKey: fakeModel(), ToolSubject: fakeModel({ unique: [["clientId", "userId"], ["clientId", "symbols"]] }), ToolMessage: fakeModel(), AdCampaign: fakeModel(), AdView: fakeModel(), User: fakeModel() };
  const pushed = []; const live = [];
  const sig = createSignInWithGloobal({ ...m, secret: "s", issuer: "https://api.example", personCheckedUntil: async () => new Date(Date.now() + 60000) });
  const msgs = createToolMessages({ ...m, hashSecret: sha256, checkPin: async (u, pin) => pin === "135791", currencyOf: async () => "INR", notify: (to, p) => pushed.push({ to: String(to), ...p }), emit: (to, e) => live.push({ to: String(to), ...e }) });
  return { m, sig, msgs, pushed, live };
}
async function signIn(sig, app, person, messages) {
  const verifier = b64u(crypto.randomBytes(40));
  const r = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: app.redirectUris[0], scope: "openid", code_challenge: b64u(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256" });
  await sig.allow(person._id, new URL(r.redirect).searchParams.get("signin"), [], messages);
  return sig.subjectFor(person._id, app.clientId);
}
async function setUp() {
  const w = world();
  const maker = await w.m.User.create({ fullName: "Ravi Kumar" });
  const asha = await w.m.User.create({ fullName: "Asha" });
  const bina = await w.m.User.create({ fullName: "Bina" });
  const { app, clientSecret } = await w.sig.makeApp(maker._id, { name: "Daily Quiz", homeUrl: "https://quiz.example", redirectUris: ["https://quiz.example/cb"] });
  const creds = { id: app.clientId, secret: clientSecret };
  return { ...w, maker, asha, bina, app, creds };
}

test("needed messages: only to someone who allowed them, written to their ID in the app, never to anyone else", async () => {
  const { msgs, sig, m, app, creds, asha, bina, pushed, live } = await setUp();
  const a = await signIn(sig, app, asha, { needed: true, offers: false });
  const b = await signIn(sig, app, bina, undefined);   // said nothing: both off
  const from = await msgs.appFrom(creds);
  await assert.rejects(() => msgs.appFrom({ id: app.clientId, secret: "gts_wrong" }), (e) => e.code === "invalid_client");

  const sent = await msgs.sendNeeded(from, { to: a.sub, title: "Your quiz result", body: "You got 8 of 10.", link: "https://quiz.example/r/1" });
  assert.ok(sent.id);
  assert.equal(m.ToolMessage.rows[0].userId, asha._id);
  assert.equal(pushed[0].to, String(asha._id));
  assert.equal(pushed[0].url, `/?apps=${app.clientId}`);
  assert.equal(pushed[0].title, "Daily Quiz");
  assert.equal(live[0].type, "app_message");
  // The same ID written as symbols works too.
  await msgs.sendNeeded(from, { to: a.symbols, title: "Second" });

  await assert.rejects(() => msgs.sendNeeded(from, { to: b.sub, title: "Hi" }), (e) => e.status === 403 && e.code === "not_allowed");
  await assert.rejects(() => msgs.sendNeeded(from, { to: "01234567012345670123", title: "Hi" }), (e) => e.code === "unknown_person");
  await assert.rejects(() => msgs.sendNeeded(from, { to: "919000000001", title: "Hi" }), (e) => e.code === "bad_to", "a phone number is not an ID");
  await assert.rejects(() => msgs.sendNeeded(from, { to: a.sub, title: "Hi", link: "http://quiz.example" }), (e) => e.code === "bad_link");
  await assert.rejects(() => msgs.sendNeeded(from, { to: a.sub, title: "  " }), (e) => e.code === "bad_title");
  for (let i = 2; i < NEEDED_PER_DAY; i++) await msgs.sendNeeded(from, { to: a.sub, title: `n${i}` });
  await assert.rejects(() => msgs.sendNeeded(from, { to: a.sub, title: "one too many" }), (e) => e.code === "too_many");
});

test("a page-only app has no secret, so it can't send", async () => {
  const { msgs, sig, maker } = await setUp();
  const page = (await sig.makeApp(maker._id, { name: "Page", redirectUris: ["https://p.example/"], publicClient: true })).app;
  await assert.rejects(() => msgs.appFrom({ id: page.clientId, secret: "" }), (e) => e.code === "invalid_client");
});

test("the inbox: apps with unread counts; opening one reads it; a switch off stops the next message", async () => {
  const { msgs, sig, app, creds, asha } = await setUp();
  const a = await signIn(sig, app, asha, { needed: true, offers: false });
  const from = await msgs.appFrom(creds);
  await msgs.sendNeeded(from, { to: a.sub, title: "One" });
  await msgs.sendNeeded(from, { to: a.sub, title: "Two" });
  let box = await msgs.inbox(asha._id);
  assert.equal(box.unread, 2);
  assert.equal(box.apps[0].name, "Daily Quiz");
  assert.deepEqual(box.apps[0].settings, { needed: true, offers: false });
  const t = await msgs.thread(asha._id, app.clientId);
  assert.deepEqual(t.messages.map((x) => x.title), ["One", "Two"], "oldest first, like a chat");
  assert.equal((await msgs.inbox(asha._id)).unread, 0);
  assert.deepEqual(await msgs.setSettings(asha._id, app.clientId, { needed: false }), { needed: false, offers: false });
  await assert.rejects(() => msgs.sendNeeded(from, { to: a.sub, title: "Three" }), (e) => e.code === "not_allowed");
});

test("offers: approved with the maker's PIN, only to people who allowed offers, as many as the budget pays, never the maker", async () => {
  const { msgs, sig, m, app, maker, asha, bina, pushed } = await setUp();
  await signIn(sig, app, asha, { needed: false, offers: true });
  await signIn(sig, app, bina, { needed: true, offers: false });
  await signIn(sig, app, maker, { needed: true, offers: true });
  const terms = await msgs.offerTerms(maker, app.clientId);
  assert.deepEqual([terms.currency, terms.price, terms.people], ["INR", 0.5, 2]);
  const offer = { title: "20% off this week", text: "Premium quizzes, a fifth off.", link: "https://quiz.example/offer", budget: 10 };
  await assert.rejects(() => msgs.sendOffer(maker, app.clientId, { ...offer, pin: "000000" }), (e) => e.code === "bad_pin");
  await assert.rejects(() => msgs.sendOffer(maker, app.clientId, { ...offer, budget: 5, pin: "135791" }), (e) => e.code === "bad_budget");
  await assert.rejects(() => msgs.sendOffer(asha, app.clientId, { ...offer, pin: "135791" }), (e) => e.code === "not_found", "only the app's maker");
  const r = await msgs.sendOffer(maker, app.clientId, { ...offer, pin: "135791" });
  assert.equal(r.sentTo, 1, "Asha only: Bina didn't allow offers, and never the maker");
  const c = m.AdCampaign.rows[0];
  assert.deepEqual([c.toolClient, c.maxPerView, c.seconds, c.budget, c.currency, c.status], [app.clientId, 0.5, 5, 10, "INR", "active"]);
  assert.ok(c.mandateAt, "a standing instruction, as every ad is");
  assert.equal(m.ToolMessage.rows.filter((x) => x.kind === "offer").length, 1);
  assert.ok(pushed.some((p) => p.to === String(asha._id) && /paid to read/.test(p.body)));
  assert.equal(await msgs.offerAllowed(c, asha._id), true);
  assert.equal(await msgs.offerAllowed(c, bina._id), false);
  const t = await msgs.thread(asha._id, app.clientId);
  assert.deepEqual(t.messages[0].offer, { id: String(c._id), price: 0.5, currency: "INR", seconds: 5, paid: false, amount: 0, open: true });
  // She turns offers off: no longer paid for it.
  await msgs.setSettings(asha._id, app.clientId, { offers: false });
  assert.equal(await msgs.offerAllowed(c, asha._id), false);
  // The maker sees it, and can stop it.
  const mine = await msgs.myOffers(maker._id, app.clientId);
  assert.equal(mine[0].sentTo, 1);
  await msgs.stopOffer(maker._id, app.clientId, c._id);
  assert.equal(m.AdCampaign.rows[0].status, "ended");
});

test("the budget caps who is sent an offer", async () => {
  const { msgs, sig, m, app, maker } = await setUp();
  for (let i = 0; i < 25; i++) { const p = await m.User.create({ fullName: `P${i}` }); await signIn(sig, app, p, { offers: true }); }
  const r = await msgs.sendOffer(maker, app.clientId, { title: "Offer", budget: 10, pin: "135791" });
  assert.equal(r.sentTo, 20, "₹10 at ₹0.50 a reader: twenty people");
});

test("report: stops that app for the person at once; enough people reporting stops its messages for everyone", async () => {
  const { msgs, sig, m, app, creds, maker } = await setUp();
  const from = await msgs.appFrom(creds);
  const people = [];
  for (let i = 0; i < REPORTS_STOP + 1; i++) { const p = await m.User.create({ fullName: `R${i}` }); people.push({ p, id: await signIn(sig, app, p, { needed: true, offers: true }) }); }
  await msgs.sendOffer(maker, app.clientId, { title: "Offer", budget: 100, pin: "135791" });
  for (const { id } of people) await msgs.sendNeeded(from, { to: id.sub, title: "Spammy" });
  const first = people[0];
  const msg = m.ToolMessage.rows.find((x) => String(x.userId) === String(first.p._id) && x.kind === "needed");
  const r = await msgs.report(first.p._id, msg._id);
  assert.deepEqual(r.settings, { needed: false, offers: false });
  await assert.rejects(() => msgs.sendNeeded(from, { to: first.id.sub, title: "Again" }), (e) => e.code === "not_allowed");
  await msgs.report(first.p._id, msg._id);   // twice by one person counts once
  assert.equal(m.ToolApp.rows[0].reports, 1);
  for (const { p } of people.slice(1, REPORTS_STOP)) {
    const x = m.ToolMessage.rows.find((y) => String(y.userId) === String(p._id) && y.kind === "needed");
    await msgs.report(p._id, x._id);
  }
  assert.equal(m.ToolApp.rows[0].messagingStopped, true);
  assert.equal(m.AdCampaign.rows[0].status, "ended", "its running offers end too");
  const last = people[REPORTS_STOP];
  // The app is read afresh on every send, as each request does.
  await assert.rejects(async () => msgs.sendNeeded(await msgs.appFrom(creds), { to: last.id.sub, title: "Still?" }), (e) => e.code === "messaging_stopped");
  await assert.rejects(() => msgs.sendOffer(maker, app.clientId, { title: "Offer", budget: 10, pin: "135791" }), (e) => e.code === "messaging_stopped");
});

test("the Allow screen's switches are saved with the yes, and shown again next time", async () => {
  const { sig, msgs, app, asha } = await setUp();
  await signIn(sig, app, asha, { needed: true, offers: false });
  const list = await sig.connected(asha._id);
  assert.deepEqual(list[0].messages, { needed: true, offers: false });
  const verifier = b64u(crypto.randomBytes(40));
  const r = await sig.authorize({ response_type: "code", client_id: app.clientId, redirect_uri: app.redirectUris[0], scope: "openid", code_challenge: b64u(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256" });
  const d = await sig.details(asha._id, new URL(r.redirect).searchParams.get("signin"));
  assert.deepEqual(d.messages, { needed: true, offers: false });
  assert.deepEqual(msgs.settingsOf(null), { needed: false, offers: false });
});

test("over HTTP: the app's server sends with Basic auth; the person's inbox, switches and report", async () => {
  const express = require("../server/node_modules/express");
  const { m, sig, msgs, app: tool, creds, asha } = await setUp();
  const a = await signIn(sig, tool, asha, { needed: true, offers: false });
  const app = express();
  app.use(express.json());
  const auth = (req, res, next) => { req.authUser = { _id: asha._id }; next(); };
  msgs.mount(app, auth);
  const server = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const basic = "Basic " + Buffer.from(`${creds.id}:${creds.secret}`).toString("base64");
  try {
    const no = await fetch(`${base}/api/tools/v1/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: a.sub, title: "x" }) });
    assert.equal(no.status, 401);
    const ok = await fetch(`${base}/api/tools/v1/messages`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: basic }, body: JSON.stringify({ to: a.sub, title: "Your result", body: "8 of 10" }) });
    assert.equal(ok.status, 200);
    const box = await (await fetch(`${base}/api/tools/inbox`)).json();
    assert.equal(box.unread, 1);
    const t = await (await fetch(`${base}/api/tools/inbox/${tool.clientId}`)).json();
    assert.equal(t.messages[0].title, "Your result");
    const off = await (await fetch(`${base}/api/tools/inbox/${tool.clientId}/settings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ needed: false }) })).json();
    assert.deepEqual(off.settings, { needed: false, offers: false });
    const refused = await fetch(`${base}/api/tools/v1/messages`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: basic }, body: JSON.stringify({ to: a.sub, title: "again" }) });
    assert.equal(refused.status, 403);
    const rep = await fetch(`${base}/api/tools/messages/${t.messages[0].id}/report`, { method: "POST" });
    assert.equal(rep.status, 200);
    assert.equal(m.ToolApp.rows[0].reports, 1);
  } finally { server.close(); }
});
