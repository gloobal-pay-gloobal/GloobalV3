// Two copies of the server at once (18 Dec 2026, the founder: someone is
// always paying somewhere, so GLOOBAL can never be down). Against a real
// database, with MULTI_INSTANCE=on: copy A runs in this process, copy B in a
// child process, on the same database.
//   - A Helloo message sent through copy A reaches a phone connected to
//     copy B, at once (lib/liveBus.js).
//   - Exactly one copy holds the background-jobs lease (lib/leader.js).
//   - Copy B stopped with SIGTERM (what Render does on every deploy) tells
//     its phones to reconnect (1012), hands over, and exits cleanly; copy A
//     then holds the lease.
//
//   cd server && node tests/two-copies-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_two_copies_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
const PORT_A = process.env.TEST_PORT || "5281";
const PORT_B = String(Number(PORT_A) + 1);
process.env.PORT = PORT_A;
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";
process.env.MULTI_INSTANCE = "on";
process.env.RENDER_INSTANCE_ID = "copy-a";

const mongoose = require("mongoose");
const { WebSocket } = require("ws");
require(join(BACKEND, "server.js"));
const User = require(join(BACKEND, "models/User"));
const Lease = require(join(BACKEND, "models/Lease"));

const A_URL = `http://127.0.0.1:${PORT_A}`;
const B_URL = `http://127.0.0.1:${PORT_B}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) => Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";
const ACCOUNTS = [
  { key: "A", id: symbolId(51), mobile: "+919000000951", name: "Asha Sender" },
  { key: "C", id: symbolId(53), mobile: "+919000000953", name: "Chandra Other Copy" },
];
const byKey = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a]));
const tokens = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };
const j = (v) => JSON.stringify(v);
const call = async (base, method, path, { body, token } = {}) => {
  const h = {};
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (token) h.Authorization = `Bearer ${token}`;
  const r = await fetch(`${base}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let parsed = null; try { parsed = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: parsed };
};
function openSocket(port, key) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/helloo/live`);
    const events = []; const closes = [];
    ws.on("message", (raw) => { const f = JSON.parse(String(raw)); if (f.type === "ready") resolve({ ws, events, closes }); else events.push(f); });
    ws.on("close", (code) => closes.push(code));
    ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token: tokens[key] })));
    ws.on("error", reject);
    setTimeout(() => reject(new Error("socket did not become ready")), 8000);
  });
}
async function waitFor(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(200); }
  return false;
}

let copyB = null;
async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
    setTimeout(() => reject(new Error("timed out connecting to MongoDB")), 40000);
  });
  if (mongoose.connection.name !== TEST_DB) throw new Error(`refusing to run against "${mongoose.connection.name}"`);
  await mongoose.connection.db.dropDatabase();
  await User.init();
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const a of ACCOUNTS) {
    await call(A_URL, "POST", "/api/otp/send", { body: { mobileNumber: a.mobile, purpose: "registration" } });
    await call(A_URL, "POST", "/api/otp/verify", { body: { mobileNumber: a.mobile, otp: "123456", purpose: "registration" } });
    const r = await call(A_URL, "POST", "/api/register-symbol", { body: { fullName: a.name, mobileNumber: a.mobile, symbolId: a.id, countryIso: "IN" } });
    tokens[a.key] = r.body?.token;
    if (!tokens[a.key]) throw new Error(`could not register ${a.key}: ${j(r.body)}`);
    await call(A_URL, "POST", "/api/pin/set", { body: { symbolId: a.id, pin: PIN }, token: tokens[a.key] });
  }

  console.log("\n1. a second copy on the same database");
  copyB = spawn(process.execPath, ["server.js"], { cwd: BACKEND, env: { ...process.env, PORT: PORT_B, RENDER_INSTANCE_ID: "copy-b" }, stdio: ["ignore", "pipe", "pipe"] });
  let bLog = "";
  copyB.stdout.on("data", (b) => { bLog += b; }); copyB.stderr.on("data", (b) => { bLog += b; });
  const bUp = await waitFor(async () => (await call(B_URL, "GET", "/api/health").catch(() => ({}))).body?.ok === true, 40000);
  check("copy B is up and connected", bUp, bLog.slice(-400));

  console.log("\n2. a message sent through copy A reaches a phone on copy B");
  const sockC = await openSocket(PORT_B, "C");
  const open = await call(A_URL, "POST", "/api/helloo/chats", { token: tokens.A, body: { with: byKey.C.id } });
  const chatId = open.body?.chat?.id;
  const sent = await call(A_URL, "POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "a-1", kind: "text", text: "Hello from copy A" } });
  check("sent on copy A", sent.status === 201, j(sent.body));
  const got = await waitFor(() => sockC.events.some((e) => e.type === "message" && e.message && e.message.id === sent.body.message.id), 5000);
  check("delivered live on copy B", got, j(sockC.events));
  check("once, not twice", sockC.events.filter((e) => e.type === "message" && e.message && e.message.id === sent.body?.message?.id).length === 1, "");

  console.log("\n3. one copy runs the background jobs");
  const leased = await waitFor(async () => { const l = await Lease.findOne({ name: "jobs" }).lean(); return l && ["copy-a", "copy-b"].includes(l.holder) && new Date(l.until) > new Date(); }, 15000);
  const lease = await Lease.findOne({ name: "jobs" }).lean();
  check("exactly one holder", leased && (await Lease.countDocuments({ name: "jobs" })) === 1, j(lease));

  console.log("\n4. copy B stops cleanly (a deploy)");
  const exited = new Promise((resolve) => copyB.on("exit", (code) => resolve(code)));
  copyB.kill("SIGTERM");
  const code = await Promise.race([exited, sleep(30000).then(() => "timeout")]);
  check("exits by itself, cleanly", code === 0, `code=${code} · ${bLog.slice(-300)}`);
  check("its phones are told to reconnect (1012)", sockC.closes.includes(1012), j(sockC.closes));
  const takeover = await waitFor(async () => { const l = await Lease.findOne({ name: "jobs" }).lean(); return l && l.holder === "copy-a" && new Date(l.until) > new Date(); }, 15000);
  check("copy A holds the jobs lease now", takeover, j(await Lease.findOne({ name: "jobs" }).lean()));
  const health = await call(A_URL, "GET", "/api/health");
  check("copy A still answers", health.body?.ok === true, j(health.body));
  copyB = null;
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    if (copyB) copyB.kill("SIGKILL");
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
