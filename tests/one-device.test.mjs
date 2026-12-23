// One GLOOBAL ID, one device per app (23 Dec 2026, the founder: "make a rule:
// open one ID at only one device"). His answers: the newest sign-in wins and
// the old device is signed out and told why; GLOOBAL and Helloo count
// separately; a laptop browser is a device like a phone.
// The decisions (server/lib/oneDevice.js) and how server.js uses them.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const od = require("../server/lib/oneDevice.js");
const SERVER = fs.readFileSync(new URL("../server/server.js", import.meta.url), "utf8");

const user = (sessions = {}) => ({ _id: "u1", activeSessions: sessions });
const tok = (o = {}) => Object.assign({ sub: "u1", iat: 1, exp: 9e15 }, o);

describe("which token is still the session", () => {
  test("the phone that signed in last keeps working", () => {
    assert.equal(od.isReplaced(tok({ sid: "B" }), user({ gloobal: { sid: "B" } })), false);
  });
  test("the phone that signed in before is refused", () => {
    assert.equal(od.isReplaced(tok({ sid: "A" }), user({ gloobal: { sid: "B" } })), true);
  });
  test("a laptop browser is a device like a phone: same rule", () => {
    // Nothing in a token says phone or browser: the newest sign-in wins.
    assert.equal(od.isReplaced(tok({ sid: "laptop" }), user({ gloobal: { sid: "phone" } })), true);
  });
  test("GLOOBAL and Helloo count separately", () => {
    const u = user({ gloobal: { sid: "G2" }, helloo: { sid: "H1" } });
    assert.equal(od.isReplaced(tok({ sid: "H1", app: "helloo" }), u), false, "Helloo on the old phone is not touched by a GLOOBAL sign-in elsewhere");
    assert.equal(od.isReplaced(tok({ sid: "H0", app: "helloo" }), u), true);
    assert.equal(od.isReplaced(tok({ sid: "G2" }), user({ helloo: { sid: "H9" } })), false, "a Helloo sign-in never ends GLOOBAL");
  });
  test("a token from before the rule works until the next sign-in", () => {
    assert.equal(od.isReplaced(tok({}), user({})), false);
    assert.equal(od.isReplaced(tok({}), { _id: "u1" }), false);
    assert.equal(od.isReplaced(tok({}), user({ gloobal: { sid: "new" } })), true, "once somebody signs in, old tokens are out");
  });
  test("the server's own calls and a helper's session are not devices", () => {
    const u = user({ gloobal: { sid: "B" } });
    assert.equal(od.isReplaced(tok({ svc: true }), u), false);
    assert.equal(od.isReplaced(tok({ act: "helper" }), u), false);
  });
});

describe("a sign-in from the device that already holds the session keeps it", () => {
  test("same account, same app, same number: kept", () => {
    assert.equal(od.sidToKeep(tok({ sid: "B" }), user({ gloobal: { sid: "B" } })), "B");
    assert.equal(od.sidToKeep(tok({ sid: "H", app: "helloo" }), user({ helloo: { sid: "H" } }), "helloo"), "H");
  });
  test("anything else is a new device", () => {
    const u = user({ gloobal: { sid: "B" } });
    assert.equal(od.sidToKeep(null, u), null, "no token at all");
    assert.equal(od.sidToKeep(tok({ sid: "A" }), u), null, "an old, replaced token");
    assert.equal(od.sidToKeep(tok({ sid: "B", sub: "someone-else" }), u), null, "another account's token");
    assert.equal(od.sidToKeep(tok({ sid: "B", app: "helloo" }), u), null, "a Helloo token for a GLOOBAL sign-in");
    assert.equal(od.sidToKeep(tok({ sid: "B", svc: true }), u), null, "a service token");
  });
});

describe("server.js applies the rule", () => {
  test("every device sign-in goes through sessionToken", () => {
    for (const route of ["'/api/pin/verify'", "'/api/pin/reset'", "'/api/login'", "'/api/passkey/auth/verify'", "'/api/sessions/sign-out-others'"]) {
      const at = SERVER.indexOf(`app.post(${route}`);
      assert.ok(at > 0, `${route} is gone`);
      const body = SERVER.slice(at, SERVER.indexOf("\napp.", at + 10));
      assert.match(body, /await sessionToken\(req, /, `${route} mints a token outside the one-device rule`);
      assert.doesNotMatch(body, /token: issueAuthToken\(/, `${route} still mints a plain token`);
    }
    const reg = SERVER.indexOf("app.post('/api/register-symbol'");
    assert.match(SERVER.slice(reg, SERVER.indexOf("\napp.", reg + 10)), /token: await sessionToken\(req, newUser\)/);
  });
  test("a replaced token is refused, and says so", () => {
    assert.match(SERVER, /if \(oneDevice\.isReplaced\(claims, user\)\) return null;/);
    assert.match(SERVER, /if \(oneDevice\.isReplaced\(claims, user\)\) return \{ reason: 'replaced'/);
  });
  test("a renewal keeps the session number", () => {
    const at = SERVER.indexOf("const maybeRefreshAuthToken");
    assert.match(SERVER.slice(at, SERVER.indexOf("\n};", at)), /claims\.sid \? \{ sid: claims\.sid \}/);
  });
  test("the server's calls to itself carry service tokens", () => {
    for (const lib of ["rent.configureRent", "loopbackPay", "adsLib.configureAds", "hellooLib.configureHellooMoney", "configureSocialMoney"]) {
      const at = SERVER.indexOf(lib + "(");
      assert.ok(at > 0, lib);
      assert.match(SERVER.slice(at, at + 160), /issueAuthToken: issueServiceToken/, `${lib} would be signed out by the rule`);
    }
  });
  test("the old device is told, and stops getting this app's notifications", () => {
    const at = SERVER.indexOf("const sessionToken = async");
    const body = SERVER.slice(at, SERVER.indexOf("\n};", at));
    assert.match(body, /'session_replaced'/);
    assert.match(body, /PushSubscription\.deleteMany\(\{ userId, app: key, updatedAt: \{ \$lt: signedInAt \} \}\)/, "the new device's own subscription must survive");
  });
});
