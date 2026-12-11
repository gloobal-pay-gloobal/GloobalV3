// Helloo's phone notifications (11 Dec 2026): the words (lib/hellooPushText.js),
// the signed links for pictures and buttons (lib/pushLinks.js), and the rules
// the senders must keep. No database.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const T = require("../lib/hellooPushText");
const { createPushLinks, dataUrlBytes } = require("../lib/pushLinks");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => fs.readFileSync(path.join(HERE, "..", f), "utf8");

test("messages stack: the newest few lines, and how many are new", () => {
  const lines = ["Reached the station", "Where are you?", "Call me 📞"].map((text) => ({ who: "", text }));
  assert.deepEqual(T.messageText({ name: "Ravi Kumar", lines, count: 3 }), { title: "Ravi Kumar · 3 new", body: "Reached the station\nWhere are you?\nCall me 📞" });
  assert.deepEqual(T.messageText({ name: "Papa", lines: [{ who: "", text: "Khana kha liya?" }], count: 1 }), { title: "Papa", body: "Khana kha liya?" });
  const many = Array.from({ length: 9 }, (_, i) => ({ who: "", text: `line ${i + 1}` }));
  assert.equal(T.messageText({ name: "R", lines: many, count: 9 }).body.split("\n").length, T.MAX_LINES, "never more than four lines");
  assert.match(T.messageText({ name: "R", lines: many, count: 9 }).body, /line 9$/, "the newest is last");
});

test("a group names each writer", () => {
  const t = T.messageText({ name: "Chess club", group: true, count: 2, lines: [{ who: "Zoya", text: "Round 2 starts at 8" }, { who: "Kabir", text: "I'm in 👍" }] });
  assert.equal(t.title, "Chess club · 2 new");
  assert.equal(t.body, "Zoya: Round 2 starts at 8\nKabir: I'm in 👍");
});

test("Show message text off: who, never what", () => {
  assert.deepEqual(T.messageText({ name: "Papa", lines: [{ who: "", text: "secret" }], count: 1, showText: false }), { title: "Papa", body: "New message" });
  assert.deepEqual(T.messageText({ name: "Papa", lines: [{ who: "", text: "secret" }], count: 3, showText: false }), { title: "Papa · 3 new", body: "3 new messages" });
});

test("a business that paid says so, never how much", () => {
  const t = T.messageText({ name: "sharma-store", lines: [{ who: "", text: "Diwali offer" }], count: 1, paidBy: "sharma-store" });
  assert.equal(t.title, "sharma-store paid to reach you");
  assert.equal(t.body, "Diwali offer");
  assert.doesNotMatch(JSON.stringify(t), /CEL|₹|\d/, "no amount");
});

test("each kind of message says what it is; money is number first", () => {
  assert.equal(T.lineOf({ kind: "voice", voice: { seconds: 24.2 } }, ""), "🎤 Voice note · 24s");
  assert.equal(T.lineOf({ kind: "photo" }, ""), "📷 Photo");
  assert.equal(T.lineOf({ kind: "photo", text: "Look!" }, ""), "📷 Look!");
  assert.equal(T.lineOf({ kind: "text" }, "  hi   there "), "hi there");
  assert.equal(T.amountText(500, "INR"), "500 ₹");
  assert.equal(T.amountText(3, "CEL"), "3 CEL");
  assert.deepEqual(T.paymentText({ name: "Ravi Kumar", amount: 500, currency: "INR", note: "For dinner 🍛" }), { title: "+500 ₹ from Ravi Kumar", body: "For dinner 🍛 · in your Gloobal Bank" });
});

test("calls: a private chat's call rings as Helloo, with no name", () => {
  assert.deepEqual(T.callText({ name: "Ravi Kumar" }), { title: "Ravi Kumar", body: "📞 Voice call · free on Helloo" });
  assert.deepEqual(T.callText({ name: "Meera", video: true }), { title: "Meera", body: "📹 Video call · free on Helloo" });
  assert.deepEqual(T.callText({ name: "Papa", hush: true }), { title: "Helloo", body: "📞 Voice call" });
  assert.equal(T.missedText({ name: "Meera Iyer", video: true, times: 2 }).body, "📹 Missed video call · 2 times");
  assert.equal(T.missedText({ name: "Ravi" }).body, "📞 Missed voice call");
});

test("requests, social, games", () => {
  assert.deepEqual(T.askText({ name: "Ankit Verma", text: "Hi!" }), { title: "Ankit Verma wants to message you", body: "“Hi!”" });
  assert.equal(T.askText({ name: "Bright Tutors", kind: "call" }).title, "Bright Tutors wants to call you");
  assert.equal(T.likeText({ first: "ravi.kumar", others: 11 }).title, "ravi.kumar and 11 others liked your post");
  assert.equal(T.likeText({ first: "ravi.kumar", others: 1 }).title, "ravi.kumar and 1 other liked your post");
  assert.equal(T.likeText({ first: "ravi.kumar" }).title, "ravi.kumar liked your post");
  assert.deepEqual(T.turnText({ game: "chess", name: "Ravi", san: "Bb5", rated: true }), { title: "Your move · Chess with Ravi", body: "Ravi played Bb5. Rated game." });
  assert.equal(T.turnText({ game: "c4", name: "Ravi" }).title, "Your move · Connect Four with Ravi");
  assert.deepEqual(T.cupRoundText({ cup: "Chess club cup", round: 2, opponent: "Meera", white: true }), { title: "🏆 Round 2: you vs Meera", body: "Chess club cup · you are White" });
});

test("signed links: good for their one thing, for their time", () => {
  const L = createPushLinks("s".repeat(40));
  const face = L.sign("face", { w: "u1" }, 60_000);
  assert.equal(L.read("face", face).w, "u1");
  assert.equal(L.read("act", face), null, "a picture link cannot run a button");
  assert.equal(L.read("face", face.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), null, "a changed signature fails");
  const [body, sig] = face.split(".");
  const forged = Buffer.from(JSON.stringify({ w: "someone-else", e: Date.now() + 60_000 })).toString("base64url");
  assert.equal(L.read("face", `${forged}.${sig}`), null, "another person's picture cannot be asked for");
  assert.equal(L.read("face", L.sign("face", { w: "u1" }, -1)), null, "expired");
  assert.equal(createPushLinks("t".repeat(40)).read("face", face), null, "another server's secret");
  assert.ok(body);
  assert.equal(dataUrlBytes("data:image/png;base64,iVBORw0KGgo=").mime, "image/png");
  assert.equal(dataUrlBytes("data:text/html;base64,PGh0bWw+"), null, "only pictures");
});

test("the senders keep the rules", () => {
  const h = src("lib/helloo.js");
  // Private and muted chats never notify; a private call has no name or picture.
  assert.match(h, /if \(theirs\.muted \|\| theirs\.private\) return;/);
  assert.match(h, /if \(theirs\.muted \|\| theirs\.private\) continue;/);
  assert.match(h, /icon: hush \? '' : await pushFaceFor/);
  assert.match(h, /const quietFor = \(conversation, userId\) => \{ const t = stateOf\(conversation, userId\); return Boolean\(t\.muted \|\| t\.private\); \};/);
  // The name is the one the reader saved.
  assert.match(h, /const name = theirs\.savedName \|\| nameOn\(sender, senderSide\);/);
  // A hidden or emoji picture is never sent.
  assert.match(h, /HellooReach\.exists\(\{ userId, 'picture\.mode': \{ \$in: \['hidden', 'emoji'\] \} \}\)/);
  // At most two buttons (what Android shows a web app).
  assert.match(h, /for \(const b of list\.filter\(Boolean\)\.slice\(0, 2\)\)/);
  // Buttons only do these five things.
  const quick = h.slice(h.indexOf("const QUICK = {"), h.indexOf("};", h.indexOf("const QUICK = {")));
  assert.deepEqual([...quick.matchAll(/^\s+'?([a-z-]+)'?: \(x\)/gm)].map((m) => m[1]), ["read", "decline", "allow", "decline-ask", "follow"]);
  // Social: a like goes to the post's author only, never to the liker.
  const s = src("lib/social.js");
  assert.match(s, /if \(r\.upsertedCount && !sameId\(post\.author, me\._id\)\)/);
  assert.match(s, /if \(!m \|\| m\.kind !== 'photo' \|\| !post \|\| post\.removedAt \|\| post\.takenBackAt\) return res\.status\(404\)\.end\(\);/);
});
