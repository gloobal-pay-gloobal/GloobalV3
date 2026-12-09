// A private chat has its own place (9 Dec 2026). Runs without a database:
// the key helpers, and the server code that keeps dialling, contacts,
// calls and an answered request off the private chat.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { hellooPrivateKey, hellooIsPrivateKey } = require("../lib/hellooPrivate.js");
const src = readFileSync(new URL("../lib/helloo.js", import.meta.url), "utf8");

test("a private key is the pair's key plus the chat's own id, and never doubles", () => {
  const k = hellooPrivateKey("a:b", "c1");
  assert.equal(k, "a:b~private~c1");
  assert.equal(hellooPrivateKey(k, "c2"), k);
  assert.ok(hellooIsPrivateKey(k));
  assert.ok(!hellooIsPrivateKey("a:b"));
  assert.notEqual(hellooPrivateKey("a:b", "c1"), hellooPrivateKey("a:b", "c2"));
});

test("opening a chat with someone never hands back a private chat", () => {
  const open = src.slice(src.indexOf("async function openChat("), src.indexOf("async function openChat(") + 2200);
  assert.match(open, /recent\.find\(\(c\) => !isPrivateChat\(c\) && !hellooIsPrivateKey\(c\.pairKey\)\)/);
  assert.match(open, /if \(found && !isPrivateChat\(found\)\) return found;/);
  assert.match(open, /if \(found\) await movePrivateOut\(found\);/);
});

test("saying yes to a request opens the everyday chat, not the private one", () => {
  const ask = src.slice(src.indexOf("app.post('/api/helloo/asks/:id'"), src.indexOf("app.post('/api/helloo/asks/:id'") + 2500);
  assert.match(ask, /openChat\(me, ask\.from\)/);
});

test("making a chat private keeps the person in contacts and moves the chat out", () => {
  const prefs = src.slice(src.indexOf("app.post('/api/helloo/chats/:id/prefs'"));
  assert.match(prefs, /if \(isPrivate && !mine\.private/);
  assert.match(prefs, /\$set: wipe \? \{ name: '' \} : \{\}, \$setOnInsert: \{ owner, contact: other \} \}, \{ upsert: true \}/);
  assert.match(prefs, /if \(!hellooIsPrivateKey\(conversation\.pairKey\)\) await movePrivateOut\(conversation\);/);
});

test("a call is quiet only when it is on the private chat, never because of the person", () => {
  assert.match(src, /if \(stateOf\(c, id\)\.private && !c\.group\) quiet\.add\(String\(c\._id\)\);/);
  assert.match(src, /!\(c\.conversationId && quiet\.has\(String\(c\.conversationId\)\)\)/);
  assert.match(src, /hellooIsPrivateFor\(other\._id, conversation\)/);
  assert.match(src, /hellooIsPrivateFor\(done\.calleeId, chat \|\| done\.conversationId\)/);
  assert.doesNotMatch(src, /members: \{ \$all: \[userId, otherId\], \$size: 2 \} \}\)\.select\('reads'\)/);
});

test("the call history and 'together' leave out what is private to you", () => {
  assert.match(src, /return !c \|\| \(onMySide\(req, c\) && !stateOf\(c, me\)\.private\);/);
  assert.match(src, /const chatIds = pairChats\.filter\(\(c\) => !stateOf\(c, me\)\.private\)/);
  assert.match(src, /conversationId: \{ \$nin: privateIds \}/);
});

test("moving a chat to the other side never says a private chat is there", () => {
  assert.match(src, /isPrivateChat\(there\)\) \{ await movePrivateOut\(there\); there = null; \}/);
});

test("going private keeps a contact name you saved, unless it is the private name", () => {
  assert.match(src, /const wipe = !had \|\| hellooNameKey\(had\.name\) === hellooNameKey\(savedName\)/);
});
