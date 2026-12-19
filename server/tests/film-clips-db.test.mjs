// Clips of paid films against a real MongoDB (19 Dec 2026): a film's
// fingerprint is kept, a copy is refused, an allowed clip is linked, and a
// sale through the clip pays its poster their share through the money core
// in one transaction — once, even if asked five times at once. Uses its own
// database.
//
//   cd server && node tests/film-clips-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_film_clips_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
const uri = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;

const mongoose = require("mongoose");
const M = Object.fromEntries(["User", "PlatformAccount", "SocialPost", "SocialMedia", "VideoPrint", "ClipShare", "Transaction", "MoneyMove", "MoneyCounter"].map((n) => [n, require(join(BACKEND, "models", n))]));
const { withAtomicSession } = require(join(BACKEND, "lib/atomicSession"));
const { createMoneyCore } = require(join(BACKEND, "lib/moneyCore"));
const { createFilmClips } = require(join(BACKEND, "lib/filmClips"));
const { ffmpegPath } = require(join(BACKEND, "lib/videoPrint"));

let failures = 0;
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };

const dir = fs.mkdtempSync(join(os.tmpdir(), "filmdb-"));
const ff = (args) => execFileSync(ffmpegPath(), ["-v", "error", "-y", ...args]);
ff(["-f", "lavfi", "-i", "mandelbrot=s=320x240:rate=25", "-t", "40", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", `${dir}/film.mp4`]);
ff(["-ss", "10", "-i", `${dir}/film.mp4`, "-t", "12", "-vf", "scale=480:360", "-c:v", "libx264", "-preset", "veryfast", "-crf", "32", `${dir}/clip.mp4`]);

await mongoose.connect(uri);
if (mongoose.connection.db.databaseName !== TEST_DB) { console.error("Refusing: not the test database."); process.exit(1); }
await mongoose.connection.db.dropDatabase();
await Promise.all(Object.values(M).map((m) => m.init()));

try {
  const users = mongoose.connection.db.collection("users");
  const maker = new mongoose.Types.ObjectId(), fan = new mongoose.Types.ObjectId(), viewer = new mongoose.Types.ObjectId();
  await users.insertMany([{ _id: maker, balance: 100 }, { _id: fan, balance: 0 }, { _id: viewer, balance: 0 }]);
  const moneyCore = createMoneyCore({ User: M.User, PlatformAccount: M.PlatformAccount, MoneyMove: M.MoneyMove, MoneyCounter: M.MoneyCounter, log: { error() {} } });
  let r = 0;
  const clips = createFilmClips({ ...M, moneyCore, withAtomicSession, newReference: async () => `CLIPREF${r++}`, currencyOf: async () => "INR", checkPin: async (u, p) => ({ ok: p === "135791" }), log: { error() {} } });

  const media = async (owner, file) => (await M.SocialMedia.create({ owner, kind: "video", mime: "video/mp4", size: 1, data: fs.readFileSync(file) }))._id;
  const filmMedia = await media(maker, `${dir}/film.mp4`);
  const filmVerdict = await clips.check({ mediaId: filmMedia, author: maker, format: "video" });
  const film = await M.SocialPost.create({ author: maker, format: "video", media: [{ id: filmMedia, kind: "video" }], caption: "Chandni Raat", pay: { mode: "once", price: 100, currency: "INR" }, duration: 800 });
  await clips.attach(film, filmVerdict);
  check("the film's fingerprint is kept", Boolean(await M.VideoPrint.findOne({ post: film._id })));

  const clipMedia = await media(fan, `${dir}/clip.mp4`);
  const refused = await clips.check({ mediaId: clipMedia, author: fan, format: "reel" });
  check("a copy is refused while clips are off", refused.ok === false && refused.code === "film_copy", refused.code);
  await clips.setRules({ _id: maker }, film._id, { allowed: true, pin: "135791" });
  const allowed = await clips.check({ mediaId: clipMedia, author: fan, format: "reel" });
  check("an allowed clip is found at 10–22 s of the film", allowed.ok && allowed.clipOf && allowed.clipOf.start === 10, JSON.stringify(allowed.clipOf));
  const clip = await M.SocialPost.create({ author: fan, format: "reel", media: [{ id: clipMedia, kind: "video" }] });
  await clips.attach(clip, allowed);

  const watch = { _id: new mongoose.Types.ObjectId(), post: film._id, viaClip: clip._id, payee: maker, viewer, currency: "INR", charged: 0 };
  const results = await Promise.all(Array.from({ length: 5 }, () => clips.payShare(watch, 100)));
  const paid = results.filter((x) => x.status === "paid").length;
  check("a sale shared five times at once pays the share once", paid === 1, results.map((x) => x.status).join(","));
  const bal = async (id) => (await users.findOne({ _id: id })).balance;
  check("the fan has their 10%, the maker paid it", (await bal(fan)) === 10 && (await bal(maker)) === 90, `${await bal(fan)} / ${await bal(maker)}`);
  check("one payment record and one sealed journal row", (await M.Transaction.countDocuments({ "metadata.kind": "clip_share" })) === 1 && (await M.MoneyMove.countDocuments({ reason: "clip_share" })) === 1);
  check("the money core's journal is whole", (await moneyCore.verify()).ok === true);
} finally {
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll film clip checks passed.");
process.exit(failures ? 1 : 0);
