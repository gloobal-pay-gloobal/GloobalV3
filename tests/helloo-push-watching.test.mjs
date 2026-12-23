// Helloo notifications (23 Dec 2026, the founder: "I have not seen any kind
// of Helloo notification"). The server sent one only when the account had no
// socket open; a phone keeps the socket for minutes after Helloo leaves the
// screen, so none was sent. Now a socket says "here" or "away", and every
// notification is decided by watching(): is anyone LOOKING at Helloo.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("../server/lib/helloo.js", import.meta.url), "utf8");

test("a socket says whether Helloo is on screen", () => {
  assert.match(src, /if \(frame\?\.type === 'here' \|\| frame\?\.type === 'away'\) \{ ws\.seen = frame\.type; return; \}/);
});
test("watching() counts only a socket that is on screen", () => {
  assert.match(src, /function watching\(userId\) \{[\s\S]{0,200}ws\.readyState === 1 && ws\.seen !== 'away'/);
});
test("every Helloo notification asks watching(), not whether a socket is open", () => {
  for (const re of [
    /emit\(otherId, \{ type: 'message', message: out \}\);\n    if \(watching\(otherId\) \|\| !pushService\.isPushEnabled\(\)\) return;/,
    /if \(!sameId\(m, sender\._id\) && !watching\(m\)\) offline\.push\(m\);/,
    /status === 'missed' && pushService\.isPushEnabled\(\) && !watching\(done\.calleeId\)/,
    /sameId\(next, moverId\) \|\| watching\(next\)/,
    /if \(!userId \|\| watching\(userId\) \|\| quietFor/,
    /if \(!watching\(other\) && pushService\.isPushEnabled\(\)\)/,
    /if \(!watching\(ask\.from\) && pushService\.isPushEnabled\(\)\)/,
  ]) assert.match(src, re);
  assert.doesNotMatch(src, /const live = emit\([^)]*\);\n\s*if \(live > 0 \|\| !pushService/, "a message notification went back to 'is a socket open'");
});
