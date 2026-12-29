// tests/helloo-business.test.mjs
//
//   node --test tests/helloo-business.test.mjs
//
// Business chat on Helloo, the two-way Helloo Business API (29 Dec 2026):
// lib/hellooBusiness.js mounted in a real Express app on in-memory models,
// with a real web server standing in for the shop's own system.
//
// A shop turns on "Your system first" with a key and a webhook; a customer's
// message reaches the webhook signed, with no phone number; the system
// replies (labelled) and asks to be paid; "talk to someone" hands the chat to
// the team, and the system can't write there; a team member added by GLOOBAL
// ID takes it, replies with their first name, gives it back; an AI agent does
// the same through MCP; a failed delivery is tried again; a webhook may not
// point inside a network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { fakeModel } from "./fake-models.mjs";

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server");
const require = createRequire(path.join(SERVER, "package.json"));
const express = require("express");
const { createHellooBusiness, privateAddress } = require(path.join(SERVER, "lib", "hellooBusiness.js"));

const M = { HellooBusiness: fakeModel({ unique: [["shopId"]] }), HellooBusinessDelivery: fakeModel(), HellooConversation: fakeModel(), HellooMessage: fakeModel(), User: fakeModel() };
let clock = Date.now();
const users = {};
let api, hook, biz, base, hookUrl;
const got = [];          // what the shop's system received
let hookStatus = 200;    // what it answers
let secret = "", signing = "";

async function say(chat, from, text, extra = {}) {
  const m = await M.HellooMessage.create({ conversationId: chat._id, from, kind: "text", text, clientId: crypto.randomUUID(), createdAt: new Date(clock++), ...extra });
  await M.HellooConversation.updateOne({ _id: chat._id }, { $set: { lastMessageAt: m.createdAt, last: { from, kind: m.kind, preview: text } } });
  return m;
}
const settle = () => new Promise((r) => setTimeout(r, 60));
async function call(method, url, { as, shop, user, body, key } = {}) {
  const q = as ? `${url.includes("?") ? "&" : "?"}as=${as}` : shop ? `${url.includes("?") ? "&" : "?"}shop=${shop}` : "";
  const r = await fetch(base + url + q, { method, headers: { "Content-Type": "application/json", ...(user ? { "x-user": String(user._id) } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: r.status === 202 ? null : await r.json() };
}

before(async () => {
  hook = http.createServer((req, res) => {
    let raw = ""; req.on("data", (d) => (raw += d)); req.on("end", () => { got.push({ headers: req.headers, raw, body: JSON.parse(raw || "{}") }); res.writeHead(hookStatus); res.end("ok"); });
  });
  await new Promise((r) => hook.listen(0, "127.0.0.1", r));
  hookUrl = `http://127.0.0.1:${hook.address().port}/helloo/hook`;

  users.owner = await M.User.create({ fullName: "Sanjeev Santosh", symbolId: "OWNER" });
  users.shop = await M.User.create({ fullName: "Rasoi Ghar", shopOwnerId: users.owner._id, creatorProfile: { handle: "rasoi.ghar" }, currency: "INR" });
  users.customer = await M.User.create({ fullName: "Ananya Rao", mobileNumber: "+919800012345", symbolId: "ANANYA" });
  users.staff = await M.User.create({ fullName: "Priya Nair", symbolId: "PRIYA" });
  users.other = await M.User.create({ fullName: "Kabir Mehta", symbolId: "KABIR" });
  users.chat = await M.HellooConversation.create({ pairKey: "a", members: [users.customer._id, users.shop._id], reads: [{ userId: users.customer._id, side: "self" }, { userId: users.shop._id, side: "shop" }] });
  users.quiet = await M.HellooConversation.create({ pairKey: "b", members: [users.other._id, users.shop._id], reads: [] });

  const app = express();
  app.use(express.json());
  const requireAuth = async (req, res, next) => { req.authUser = await M.User.findById(req.get("x-user")); return req.authUser ? next() : res.status(401).json({ success: false }); };
  biz = createHellooBusiness({
    ...M, allowPrivate: true, now: () => clock, idSecret: "test",
    findByGloobalId: (id) => M.User.findOne({ symbolId: id }),
    menuOf: async () => [{ name: "Veg thali", price: 180 }],
    // Stands in for Helloo's own send (lib/helloo.js), which keeps `by`
    // and `ask` only from inside the server.
    sendAsShop: async ({ shopId, chatId, text, by, ask }) => {
      const m = await M.HellooMessage.create({ conversationId: chatId, from: shopId, kind: "text", text, clientId: crypto.randomUUID(), by, ask: ask || {}, createdAt: new Date(clock++) });
      return { id: String(m._id), text, by, ask };
    },
  });
  biz.mount(app, requireAuth);
  api = app.listen(0, "127.0.0.1");
  await new Promise((r) => api.on("listening", r));
  base = `http://127.0.0.1:${api.address().port}`;
});
after(() => { api.close(); hook.close(); });

const S = () => String(users.shop._id);

test("a shop starts with its team answering; the system needs a key first; settings are the owner's", async () => {
  let r = await call("GET", "/api/helloo/business", { as: S(), user: users.owner });
  assert.equal(r.status, 200);
  assert.equal(r.body.business.mode, "people");
  assert.equal(r.body.business.key, null);
  r = await call("PUT", "/api/helloo/business", { as: S(), user: users.owner, body: { mode: "first" } });
  assert.equal(r.body.code, "no_key");
  r = await call("GET", "/api/helloo/business", { as: S(), user: users.staff });
  assert.equal(r.body.code, "not_your_shop", "someone else can't act as the shop");
  r = await call("POST", "/api/helloo/business/key", { as: S(), user: users.owner });
  assert.match(r.body.key.secret, /^hb_live_[A-Za-z0-9]{12}\.[A-Za-z0-9_-]{40,}$/);
  assert.match(r.body.key.signingSecret, /^whsec_/);
  secret = r.body.key.secret; signing = r.body.key.signingSecret;
  r = await call("PUT", "/api/helloo/business", { as: S(), user: users.owner, body: { mode: "first", webhookUrl: hookUrl } });
  assert.equal(r.status, 200);
  assert.equal(r.body.business.mode, "first");
  assert.equal(r.body.business.key.id, secret.split(".")[0]);
  assert.equal(JSON.stringify(r.body).includes(secret.split(".")[1]), false, "the secret is never shown again");
});

test("a customer's message reaches the shop's system, signed, with no phone number", async () => {
  const m = await say(users.chat, users.customer._id, "Hi! Is the veg thali available now?");
  await biz.onMessage({ conversation: users.chat, message: m, senderId: users.customer._id });
  await settle();
  const d = got.at(-1);
  assert.equal(d.body.event, "message.received");
  assert.equal(d.body.data.message.text, "Hi! Is the veg thali available now?");
  assert.equal(d.body.data.customer.name, "Ananya Rao");
  assert.match(d.body.data.customer.id, /^cu_[a-f0-9]{16}$/);
  assert.equal(d.raw.includes("9800012345") || d.raw.includes("ANANYA"), false, "no number, no GLOOBAL ID");
  const [t, v1] = d.headers["x-helloo-signature"].split(",").map((x) => x.split("=")[1]);
  assert.equal(v1, crypto.createHmac("sha256", signing).update(`${t}.${d.raw}`).digest("hex"), "signed with the signing secret");
});

test("the system replies with its key, labelled, and asks to be paid; a wrong key is refused", async () => {
  let r = await call("POST", "/api/business/v1/messages", { key: secret, body: { chat: String(users.chat._id), text: "Yes! Ready now — ₹180. Shall I add one?" } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.message.by, { kind: "system", name: "" });
  r = await call("POST", "/api/business/v1/payments", { key: secret, body: { chat: String(users.chat._id), amount: 360, note: "2 veg thalis" } });
  assert.deepEqual(r.body.message.ask, { amount: 360, currency: "INR", note: "2 veg thalis" });
  r = await call("POST", "/api/business/v1/messages", { key: secret.replace(/.$/, (c) => (c === "a" ? "b" : "a")), body: { chat: String(users.chat._id), text: "x" } });
  assert.equal(r.status, 401);
  r = await call("POST", "/api/business/v1/messages", { key: secret, body: { chat: String(users.quiet._id), text: "Hello!" } });
  assert.equal(r.body.code, "not_started", "only in a chat the customer started");
});

test("'talk to someone' hands the chat to the team; the system cannot write there", async () => {
  got.length = 0;
  const m = await say(users.chat, users.customer._id, "Can I talk to someone? I want to change my address");
  await biz.onMessage({ conversation: users.chat, message: m, senderId: users.customer._id });
  await settle();
  assert.deepEqual(got.map((g) => g.body.event).sort(), ["chat.handed_over", "message.received"]);
  assert.equal(got.find((g) => g.body.event === "chat.handed_over").body.data.reason, "asked");
  const r = await call("POST", "/api/business/v1/messages", { key: secret, body: { chat: String(users.chat._id), text: "Sure!" } });
  assert.equal(r.body.code, "handed_over");
});

test("a team member added by GLOOBAL ID takes it, replies with their first name, gives it back", async () => {
  let r = await call("POST", "/api/helloo/business/team", { as: S(), user: users.owner, body: { gloobalId: "PRIYA" } });
  assert.deepEqual(r.body.business.team.map((t) => t.name), ["Priya"]);
  r = await call("GET", "/api/helloo/business/teams", { user: users.staff });
  assert.deepEqual(r.body.shops.map((s) => s.name), ["rasoi.ghar"]);
  r = await call("GET", "/api/helloo/business/inbox?state=waiting", { shop: S(), user: users.staff });
  assert.deepEqual(r.body.chats.map((c) => c.customer.name), ["Ananya Rao"]);
  r = await call("PUT", "/api/helloo/business", { shop: S(), user: users.staff, body: { mode: "people" } });
  assert.equal(r.body.code, "owner_only", "the team can't change settings");
  r = await call("GET", "/api/helloo/business/inbox", { shop: S(), user: users.other });
  assert.equal(r.body.code, "not_on_team");

  r = await call("POST", `/api/helloo/business/chats/${users.chat._id}/reply`, { shop: S(), user: users.staff, body: { text: "Hi" } });
  assert.equal(r.body.code, "take_first");
  r = await call("POST", `/api/helloo/business/chats/${users.chat._id}/take`, { shop: S(), user: users.staff });
  assert.equal(r.body.chat.handler, "person");
  assert.equal(r.body.chat.person, "Priya");
  r = await call("POST", "/api/business/v1/messages", { key: secret, body: { chat: String(users.chat._id), text: "Sure!" } });
  assert.equal(r.body.code, "person_answering");
  assert.match(r.body.message, /Priya/);
  r = await call("POST", `/api/helloo/business/chats/${users.chat._id}/reply`, { shop: S(), user: users.staff, body: { text: "Hi Ananya, Priya here — what's the new address?" } });
  assert.deepEqual(r.body.message.by.name, "Priya");
  r = await call("POST", `/api/helloo/business/chats/${users.chat._id}/note`, { shop: S(), user: users.staff, body: { text: "Regular customer" } });
  assert.equal(r.body.notes[0].text, "Regular customer");
  r = await call("GET", `/api/business/v1/chats/${users.chat._id}/messages`, { key: secret });
  assert.equal(JSON.stringify(r.body).includes("Regular customer"), false, "notes are the team's alone");
  assert.equal(r.body.messages.filter((x) => x.by && x.by.kind === "person").length, 1);
  r = await call("POST", `/api/helloo/business/chats/${users.chat._id}/give-back`, { shop: S(), user: users.staff });
  assert.equal(r.body.chat.handler, "system");
  r = await call("POST", "/api/business/v1/messages", { key: secret, body: { chat: String(users.chat._id), text: "Anything else?" } });
  assert.equal(r.status, 200);
});

test("an AI agent works the inbox through MCP", async () => {
  let r = await call("POST", "/api/business/mcp", { key: secret, body: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } } });
  assert.equal(r.body.result.serverInfo.name, "helloo-business");
  r = await call("POST", "/api/business/mcp", { key: secret, body: { jsonrpc: "2.0", method: "notifications/initialized" } });
  assert.equal(r.status, 202);
  r = await call("POST", "/api/business/mcp", { key: secret, body: { jsonrpc: "2.0", id: 2, method: "tools/list" } });
  assert.deepEqual(r.body.result.tools.map((t) => t.name), ["list_chats", "read_chat", "send_message", "request_payment", "hand_over", "read_menu"]);
  r = await call("POST", "/api/business/mcp", { key: secret, body: { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "read_menu", arguments: {} } } });
  assert.equal(r.body.result.structuredContent.items[0].name, "Veg thali");
  r = await call("POST", "/api/business/mcp", { key: secret, body: { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "send_message", arguments: { chat: String(users.chat._id), text: "Your thali is on its way!" } } } });
  assert.equal(r.body.result.isError, false);
  r = await call("POST", "/api/business/mcp", { key: secret, body: { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "hand_over", arguments: { chat: String(users.chat._id), reason: "refund" } } } });
  assert.equal(r.body.result.structuredContent.chat.handler, "waiting");
  r = await call("POST", "/api/business/mcp", { key: secret, body: { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "send_message", arguments: { chat: String(users.chat._id), text: "x" } } } });
  assert.equal(r.body.result.isError, true, "a refusal is the tool's answer, not a crash");
  r = await call("POST", "/api/business/mcp", { key: "hb_live_nopenopenope.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", body: { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "list_chats", arguments: {} } } });
  assert.equal(r.body.error.code, -32001);
});

test("a failed delivery is tried again later; the owner sees it; a test delivery reports back", async () => {
  await call("POST", `/api/helloo/business/chats/${users.chat._id}/give-back`, { as: S(), user: users.owner });
  await settle();
  hookStatus = 500; got.length = 0;
  const m = await say(users.chat, users.customer._id, "Thank you!");
  await biz.onMessage({ conversation: users.chat, message: m, senderId: users.customer._id });
  await settle();
  let row = M.HellooBusinessDelivery.rows.find((x) => x.event === "message.received" && x.payload.message.text === "Thank you!");
  assert.deepEqual([row.status, row.tries, row.code], ["pending", 1, 500]);
  hookStatus = 200;
  assert.equal(await biz.tick(), 0, "not before its time");
  clock += 61e3;
  assert.equal(await biz.tick(), 1);
  row = M.HellooBusinessDelivery.rows.find((x) => x.eventId === row.eventId);
  assert.deepEqual([row.status, row.tries], ["ok", 2]);
  let r = await call("GET", "/api/helloo/business", { as: S(), user: users.owner });
  assert.ok(r.body.business.deliveries.some((x) => x.status === "ok" && x.tries === 2));
  assert.equal(r.body.business.lastDelivery.ok, true);
  r = await call("POST", "/api/helloo/business/test", { as: S(), user: users.owner });
  assert.equal(r.body.test.ok, true);
  assert.equal(got.at(-1).body.event, "ping");
  r = await call("GET", "/api/helloo/business", { shop: S(), user: users.staff });
  assert.equal(r.body.business.deliveries, undefined, "the team doesn't see keys or deliveries");
  assert.equal(r.body.business.key, undefined);
});

test("a webhook must be https, on a real name, and never inside a network", async () => {
  const strict = createHellooBusiness({ ...M, sendAsShop: async () => ({}), lookup: async (h) => (h === "inside.example.com" ? [{ address: "10.0.0.7" }] : [{ address: "203.0.113.9" }]) });
  await assert.rejects(strict.checkUrl("http://shop.example.com/hook"), /https/);
  await assert.rejects(strict.checkUrl("https://localhost/hook"), /inside a network/);
  await assert.rejects(strict.checkUrl("https://169.254.169.254/latest"), /inside a network/);
  await assert.rejects(strict.checkUrl("https://inside.example.com/hook"), /points inside a network/);
  assert.equal(await strict.checkUrl("https://rasoighar.in/helloo/hook"), "https://rasoighar.in/helloo/hook");
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.4", "172.20.0.1", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"]) assert.equal(privateAddress(ip), true, ip);
  assert.equal(privateAddress("8.8.8.8"), false);
});
