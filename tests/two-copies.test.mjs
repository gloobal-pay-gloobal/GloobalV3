// Running GLOOBAL as more than one copy (server/lib/leader.js, liveBus.js,
// instance.js): one copy holds the background-jobs lease and another takes
// over when it stops; live events pass between copies, never back to the
// copy that sent them; and with MULTI_INSTANCE off nothing changes.
// The same, with two real server processes on one database:
// server/tests/two-copies-db.test.mjs (on GitHub).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";
const require = createRequire(import.meta.url);
const leader = require("../server/lib/leader.js");
const { createLiveBus } = require("../server/lib/liveBus.js");

test("the jobs lease: one holder; it renews; another copy takes over only when it runs out or is handed over", async () => {
  const Lease = fakeModel({ unique: [["name"]] });
  let t = 1_000_000;
  const now = () => t;
  assert.equal(await leader.tryLead(Lease, "jobs", now, "copy-a"), true);
  assert.equal(await leader.tryLead(Lease, "jobs", now, "copy-b"), false, "B can't while A's lease runs");
  t += leader.RENEW_MS;
  assert.equal(await leader.tryLead(Lease, "jobs", now, "copy-a"), true, "A renews");
  t += leader.RENEW_MS;
  assert.equal(await leader.tryLead(Lease, "jobs", now, "copy-b"), false);
  t += leader.TTL_MS + 1;   // A stopped renewing (crashed)
  assert.equal(await leader.tryLead(Lease, "jobs", now, "copy-b"), true, "B takes over");
  assert.equal(await leader.tryLead(Lease, "jobs", now, "copy-a"), false, "and A, back, does not take it back");
  assert.equal(Lease.rows.length, 1);
});

test("one copy (MULTI_INSTANCE off): always the leader, and the bus writes nothing", async () => {
  delete process.env.MULTI_INSTANCE;
  assert.equal(leader.isLeader(), true);
  const LiveEvent = fakeModel();
  const bus = createLiveBus({ LiveEvent, deliver: () => {}, enabled: false, id: "x" });
  bus.publish("u1", { type: "message" });
  bus.start();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(LiveEvent.rows.length, 0);
});

test("live events: what copy A sends reaches phones on copy B, never back to A", async () => {
  const LiveEvent = fakeModel();   // no change streams here: the copies poll
  const gotA = []; const gotB = [];
  const a = createLiveBus({ LiveEvent, deliver: (to, e) => gotA.push({ to, e }), enabled: true, id: "copy-a" });
  const b = createLiveBus({ LiveEvent, deliver: (to, e) => gotB.push({ to, e }), enabled: true, id: "copy-b" });
  a.start(); b.start();
  try {
    await new Promise((r) => setTimeout(r, 30));
    a.publish("user-c", { type: "message", message: { id: "m1", text: "Hello from A" } });
    await new Promise((r) => setTimeout(r, 1800));
    assert.deepEqual(gotB, [{ to: "user-c", e: { type: "message", message: { id: "m1", text: "Hello from A" } } }]);
    assert.deepEqual(gotA, [], "the sending copy already delivered it to its own phones");
  } finally { a.stop(); b.stop(); }
});

test("every background job asks the leader first; Helloo's emit goes through the bus; SIGTERM stops cleanly", () => {
  const read = (p) => readFileSync(new URL(`../server/${p}`, import.meta.url), "utf8");
  assert.match(read("lib/rent.js"), /isLeader\(\) \? runRentAutoSettle/);
  assert.match(read("lib/care.js"), /if \(!require\('\.\/leader'\)\.isLeader\(\)\) return; runChecksNow/);
  assert.match(read("lib/staffAlerts.js"), /isLeader\(\) \? runOnce/);
  assert.match(read("lib/social.js"), /if \(!require\('\.\/leader'\)\.isLeader\(\)\) return; boostsFinished/);
  const helloo = read("lib/helloo.js");
  assert.match(helloo, /function emit\(userId, event\) \{\s*const n = emitHere\(userId, event\);\s*liveBus\.publish\(userId, event\);/);
  assert.match(helloo, /if \(!leader\.isLeader\(\)\) return;\s*try \{\s*const rows = await HellooCall\.find\(\{ status: 'ringing'/);
  const server = read("server.js");
  assert.match(server, /process\.on\('SIGTERM'/);
  assert.match(server, /ws\.close\(1012, 'restarting'\)/);
  assert.match(server, /require\('\.\/lib\/leader'\)\.start\(require\('\.\/models\/Lease'\)\)/);
});
