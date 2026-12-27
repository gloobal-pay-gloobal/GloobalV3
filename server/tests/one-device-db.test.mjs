// One GLOOBAL ID, one device per app (23 Dec 2026, the founder: "make a
// rule: open one ID at only one device"). The real server on a test
// database: a new sign-in signs the old device out and says why; GLOOBAL
// and Helloo count separately; a laptop is a device like a phone; the
// device that holds the session keeps it through a PIN check; the old
// device's notifications stop, the new one's stay.
//
//   node tests/one-device-db.test.mjs
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));

require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not set — this test needs server/.env.");
  process.exit(1);
}

const TEST_DB = "gloobal_one_device_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5297";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";

const mongoose = require("mongoose");

require(join(BACKEND, "server.js"));

const User = require(join(BACKEND, "models/User"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) =>
  Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "246813";

const call = async (method, path, { body, token, ua } = {}) => {
  const headers = {};
  if (ua) headers["User-Agent"] = ua;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let parsed = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
};

let failures = 0;
const check = (label, ok, detail) => {
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failures += 1;
};

const untilConnected = () =>
  new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
    setTimeout(() => reject(new Error("timed out connecting to MongoDB")), 40000);
  });

async function register(seed, mobileNumber, fullName) {
  const id = symbolId(seed);
  await call("POST", "/api/otp/send", { body: { mobileNumber, purpose: "registration" } });
  await call("POST", "/api/otp/verify", { body: { mobileNumber, otp: "123456", purpose: "registration" } });
  const registered = await call("POST", "/api/register-symbol", {
    body: { fullName, mobileNumber, symbolId: id },
  });
  const token = registered.body?.token;
  if (!token) throw new Error(`could not register ${fullName}: ${JSON.stringify(registered.body)}`);
  await call("POST", "/api/pin/set", { body: { symbolId: id, pin: PIN }, token });
  return { id, mobileNumber, token };
}

// A request that needs a live session and touches nothing. `requireSelf` on
// this route means it also proves the token still names the right account.
const sessionIsAlive = async (account, token) => {
  const { status } = await call("GET", `/api/profile/${encodeURIComponent(account.id)}`, { token });
  return status === 200;
};

const PushSubscription = require(join(BACKEND, "models/PushSubscription"));
const Notification = require(join(BACKEND, "models/Notification"));
const login = (account, extra = {}) => call("POST", "/api/login", { body: Object.assign({ symbolId: account.id, pin: PIN }, extra), ua: extra.ua });
const reasonOf = async (token, account) => (await call("GET", `/api/profile/${encodeURIComponent(account.id)}`, { token })).body?.reason;

async function run() {
  await untilConnected();
  if (mongoose.connection.name !== TEST_DB) {
    throw new Error(`refusing to run against "${mongoose.connection.name}" — expected ${TEST_DB}`);
  }
  console.log(`db: ${mongoose.connection.name}\n`);

  console.log("one ID, one device: the newest GLOOBAL sign-in wins");
  {
    const asha = await register(3001, "+919000003001", "Asha One");
    const phoneA = await login(asha, { ua: "Phone A" });
    check("phone A signs in", phoneA.status === 200 && Boolean(phoneA.body?.token), `status ${phoneA.status}`);
    check("the registration's own session ended when phone A signed in", (await sessionIsAlive(asha, asha.token)) === false);
    check("phone A works", await sessionIsAlive(asha, phoneA.body.token));

    const laptop = await login(asha, { ua: "Laptop browser" });
    check("a laptop browser signs in", laptop.status === 200, `status ${laptop.status}`);
    check("the laptop works", await sessionIsAlive(asha, laptop.body.token));
    check("phone A is signed out", (await sessionIsAlive(asha, phoneA.body.token)) === false);
    check("and is told why: replaced", (await reasonOf(phoneA.body.token, asha)) === "replaced");

    const stored = await User.findOne({ symbolId: asha.id }).select("activeSessions").lean();
    check("the account holds one GLOOBAL session, the laptop's", stored?.activeSessions?.gloobal?.ua === "Laptop browser", JSON.stringify(stored?.activeSessions));

    await new Promise((r) => setTimeout(r, 400));
    const alerts = await Notification.countDocuments({ userId: stored._id, type: "security", "metadata.event": "session_replaced" });
    check("a security alert was left for the person", alerts >= 1, `${alerts} alerts`);
  }

  console.log("\nGLOOBAL and Helloo count separately");
  {
    const ravi = await register(3002, "+919000003002", "Ravi Two");
    const gl = await login(ravi);
    const he = await login(ravi, { app: "helloo" });
    check("a Helloo sign-in leaves GLOOBAL signed in", await sessionIsAlive(ravi, gl.body.token));
    check("and Helloo works", await sessionIsAlive(ravi, he.body.token));
    const he2 = await login(ravi, { app: "helloo" });
    check("a second Helloo sign-in ends the first Helloo", (await sessionIsAlive(ravi, he.body.token)) === false);
    check("but not GLOOBAL", await sessionIsAlive(ravi, gl.body.token));
    check("the new Helloo works", await sessionIsAlive(ravi, he2.body.token));
    const verifyInHelloo = await call("POST", "/api/pin/verify", { body: { symbolId: ravi.id, pin: PIN }, token: he2.body.token });
    check("a PIN check inside Helloo succeeds", verifyInHelloo.status === 200, `status ${verifyInHelloo.status}`);
    check("and does not sign the GLOOBAL phone out", await sessionIsAlive(ravi, gl.body.token));
    check("and Helloo stays signed in", await sessionIsAlive(ravi, verifyInHelloo.body?.token || he2.body.token));
  }

  console.log("\nthe device that holds the session keeps it");
  {
    const mira = await register(3003, "+919000003003", "Mira Three");
    const phone = await login(mira);
    const pinCheck = await call("POST", "/api/pin/verify", { body: { symbolId: mira.id, pin: PIN }, token: phone.body.token });
    check("a PIN check while signed in succeeds", pinCheck.status === 200, `status ${pinCheck.status}`);
    check("and leaves this phone signed in", await sessionIsAlive(mira, phone.body.token));
    const others = await call("POST", "/api/sessions/sign-out-others", { body: { symbolId: mira.id }, token: phone.body.token });
    check("'sign out other devices' keeps this phone", others.status === 200 && await sessionIsAlive(mira, others.body?.token), `status ${others.status}`);
  }

  console.log("\nthe old device stops getting notifications; the new one keeps its own");
  {
    const dev = await register(3004, "+919000003004", "Dev Four");
    const userId = (await User.findOne({ symbolId: dev.id }))._id;
    const first = await login(dev);
    await PushSubscription.create({ userId, endpoint: "https://push.example/old-phone", keys: { p256dh: "x", auth: "y" }, app: "gloobal" });
    await PushSubscription.create({ userId, endpoint: "https://push.example/helloo-phone", keys: { p256dh: "x", auth: "y" }, app: "helloo" });
    await new Promise((r) => setTimeout(r, 30));
    const second = await login(dev);
    check("the new device signs in", second.status === 200);
    await PushSubscription.create({ userId, endpoint: "https://push.example/new-phone", keys: { p256dh: "x", auth: "y" }, app: "gloobal" });
    await new Promise((r) => setTimeout(r, 800));
    const left = (await PushSubscription.find({ userId }).lean()).map((s) => s.endpoint).sort();
    check("the old phone's GLOOBAL notifications are gone, the new phone's and Helloo's stay",
      JSON.stringify(left) === JSON.stringify(["https://push.example/helloo-phone", "https://push.example/new-phone"]), JSON.stringify(left));
    check("the first device is signed out", (await sessionIsAlive(dev, first.body.token)) === false);
  }

  // 27 Dec 2026, the founder: Helloo on his phone and laptop kept signing
  // each other out. Helloo holds one phone and one computer together now.
  console.log("\nHelloo: one phone and one computer together");
  {
    const PHONE_UA = "Mozilla/5.0 (Linux; Android 14; RMX3700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
    const LAPTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    const neel = await register(3005, "+919000003005", "Neel Five");
    const phone = await login(neel, { app: "helloo", ua: PHONE_UA });
    const laptop = await login(neel, { app: "helloo", ua: LAPTOP_UA });
    check("the laptop signs in to Helloo", laptop.status === 200);
    check("and the phone stays signed in", await sessionIsAlive(neel, phone.body.token));
    check("and the laptop works", await sessionIsAlive(neel, laptop.body.token));
    const phone2 = await login(neel, { app: "helloo", ua: PHONE_UA });
    check("a second phone ends the first phone", (await sessionIsAlive(neel, phone.body.token)) === false);
    check("but not the laptop", await sessionIsAlive(neel, laptop.body.token));
    check("and the second phone works", await sessionIsAlive(neel, phone2.body.token));
    const gl1 = await login(neel, { ua: LAPTOP_UA });
    const gl2 = await login(neel, { ua: PHONE_UA });
    check("GLOOBAL is still one device: the phone's sign-in ends the laptop's", (await sessionIsAlive(neel, gl1.body.token)) === false);
    check("and the GLOOBAL phone works", await sessionIsAlive(neel, gl2.body.token));
  }

  console.log(`\n${failures === 0 ? "all checks passed" : `${failures} check(s) failed`}`);
  return failures;
}

let exitCode = 1;
try {
  exitCode = (await run()) === 0 ? 0 : 1;
} catch (error) {
  console.error("HARNESS ERROR:", error);
} finally {
  try {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === TEST_DB) {
      await mongoose.connection.dropDatabase();
      console.log(`dropped test database ${TEST_DB}`);
    }
    await mongoose.disconnect();
  } catch (error) {
    console.error("cleanup error:", error.message);
  }
  process.exit(exitCode);
}
