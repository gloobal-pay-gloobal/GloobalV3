// server/lib/trustedDevice.js (26 Dec 2026): a new phone proves itself with a
// code to the account's own number, before the PIN; switched off until real
// codes are sent; phones remembered from today either way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const T = require("../lib/trustedDevice.js");
const server = readFileSync(new URL("../server.js", import.meta.url), "utf8");

test("device ids: only a plain random id is accepted", () => {
  assert.equal(T.cleanDeviceId("abcDEF0123456789_-xy"), "abcDEF0123456789_-xy");
  assert.equal(T.cleanDeviceId("short"), "");
  assert.equal(T.cleanDeviceId("has spaces in it here!!"), "");
  assert.equal(T.cleanDeviceId({ toString: () => "x".repeat(100) }), "");
});

test("a phone is remembered per account, hashed: the same phone is a different entry for another account", () => {
  const id = "PHONEPHONEPHONE123";
  assert.notEqual(T.deviceHash("a1", id), T.deviceHash("a2", id));
  const user = { _id: "a1", trustedDevices: [{ h: T.deviceHash("a1", id) }] };
  assert.equal(T.isTrusted(user, id), true);
  assert.equal(T.isTrusted({ _id: "a2", trustedDevices: user.trustedDevices }, id), false);
  assert.equal(T.isTrusted(user, ""), false);
});

test("the code is asked only when switched on AND real codes are sent", () => {
  assert.equal(T.codeRequired({ env: {}, realCodes: true }), false);
  assert.equal(T.codeRequired({ env: { NEW_DEVICE_CODE: "on" }, realCodes: false }), false, "a fixed code everyone knows must not be the gate");
  assert.equal(T.codeRequired({ env: { NEW_DEVICE_CODE: "on" }, realCodes: true }), true);
  assert.equal(T.codeRequired({ env: { NEW_DEVICE_CODE: "ON " }, realCodes: true }), true);
});

test("the number is shown masked, last three digits only", () => {
  assert.equal(T.maskMobile("+918114491364"), "+\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022364");
  assert.equal(T.maskMobile(""), "");
});

test("trust: newest first, one entry per phone, at most ten", async () => {
  const ops = [];
  const User = { updateOne: async (q, u) => { ops.push(u); } };
  const { trust } = T.createTrustedDevices({ User });
  const user = { _id: "u1", trustedDevices: [] };
  for (let i = 0; i < 12; i++) await trust(user, `PHONE${String(i).padStart(12, "0")}`);
  await trust(user, `PHONE${String(3).padStart(12, "0")}`);
  assert.equal(user.trustedDevices.length, T.MAX_TRUSTED);
  assert.equal(user.trustedDevices[0].h, T.deviceHash("u1", `PHONE${String(3).padStart(12, "0")}`));
  assert.ok(ops.some((u) => u.$push && u.$push.trustedDevices.$slice === T.MAX_TRUSTED));
});

test("server: the code is checked BEFORE the PIN on both sign-in routes, and phones are remembered on every sign-in", () => {
  const login = server.slice(server.indexOf("app.post('/api/login',"), server.indexOf("app.post('/api/login',") + 4000);
  assert.ok(login.indexOf("newDeviceGate(req, user)") > 0 && login.indexOf("newDeviceGate(req, user)") < login.indexOf("beginPinAttempt(pinRecord, 'signin')"), "/api/login checks the PIN before the new-phone code");
  assert.match(login, /consumeDeviceOtp\(deviceGate\)/);
  const verify = server.slice(server.indexOf("app.post('/api/pin/verify',"), server.indexOf("app.post('/api/pin/verify',") + 5000);
  assert.match(verify, /verifyLane === 'signin' \? await newDeviceGate\(req, user\)/, "/api/pin/verify signs in without the new-phone check");
  assert.ok(verify.indexOf("newDeviceGate") < verify.indexOf("beginPinAttempt(pinRecord, verifyLane)"));
  const token = server.slice(server.indexOf("const sessionToken = async"), server.indexOf("const sessionToken = async") + 1500);
  assert.match(token, /trustDevice\(user, deviceId/);
  // The code goes to the account's own number: the route never takes a number from the caller.
  const send = server.slice(server.indexOf("app.post('/api/login/device-code'"), server.indexOf("app.post('/api/login/device-code'") + 1200);
  assert.match(send, /mobileNumber: user\.mobileNumber/);
  assert.doesNotMatch(send, /req\.body\.mobileNumber/);
});
