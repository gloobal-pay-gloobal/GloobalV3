// tests/film-clips.test.mjs — clips of paid films (server/lib/filmClips.js,
// lib/videoPrint.js), with real videos made by ffmpeg and real fingerprints:
// a copy of a paid film is refused; once the maker allows clips, a short
// clip is let through and linked to the film, by its rules; a sale through
// a clip pays the clip's poster their share through the money core.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";

const require = createRequire(import.meta.url);
const { createFilmClips, cleanRules, covered, rulesOf } = require("../server/lib/filmClips.js");
const { fingerprint, findIn, ffmpegPath } = require("../server/lib/videoPrint.js");
const { createMoneyCore } = require("../server/lib/moneyCore.js");

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "clips-"));
const V = {};
const ff = (args) => execFileSync(ffmpegPath(), ["-v", "error", "-y", ...args]);
before(() => {
  // A "film": a minute of a Mandelbrot zoom (every second looks different).
  ff(["-f", "lavfi", "-i", "mandelbrot=s=320x240:rate=25", "-t", "60", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", `${DIR}/film.mp4`]);
  const cut = (name, from, len, vf = "scale=480:360") => ff(["-ss", String(from), "-i", `${DIR}/film.mp4`, "-t", String(len), "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "32", `${DIR}/${name}.mp4`]);
  cut("clip20", 20, 15);           // a 15 s clip, bigger and more compressed
  cut("clip5", 5, 10);
  cut("clip15", 15, 24);
  cut("clip45", 45, 10);
  cut("long", 0, 40);              // 40 s: longer than clips may be
  cut("flip", 8, 10, "hflip,scale=200:150"); // mirrored and small
  ff(["-f", "lavfi", "-i", "testsrc2=s=320x240:rate=25", "-t", "12", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", `${DIR}/other.mp4`]);
  for (const f of fs.readdirSync(DIR)) V[f.replace(".mp4", "")] = fs.readFileSync(path.join(DIR, f));
});

const oid = (n) => n.toString(16).padStart(24, "0");
let n = 100;
function world() {
  const m = { SocialPost: fakeModel(), SocialMedia: fakeModel(), VideoPrint: fakeModel(), ClipShare: fakeModel({ unique: [["key"]] }), Transaction: fakeModel(), User: fakeModel(), MoneyMove: fakeModel(), MoneyCounter: fakeModel(), PlatformAccount: fakeModel() };
  const maker = { _id: oid(1), balance: 0 }, fan = { _id: oid(2), balance: 0 }, viewer = { _id: oid(3), balance: 500 }, fan2 = { _id: oid(4), balance: 0 };
  m.User.rows.push(maker, fan, viewer, fan2);
  const moneyCore = createMoneyCore({ User: m.User, PlatformAccount: m.PlatformAccount, MoneyMove: m.MoneyMove, MoneyCounter: m.MoneyCounter, log: { error() {} } });
  const pins = [];
  const clips = createFilmClips({
    ...m, moneyCore, withAtomicSession: (work) => work({ inTransaction: () => true }), newReference: async () => `REF${n++}`,
    currencyOf: async () => "INR", checkPin: async (u, pin) => { pins.push(pin); return { ok: pin === "135791" }; }, log: { error() {} },
  });
  const upload = async (who, buf) => { const media = await m.SocialMedia.create({ _id: oid(n++), owner: who._id, kind: "video", data: buf, post: null }); return media._id; };
  const post = async (who, buf, { format = "reel", pay = { mode: "free" }, duration = 0 } = {}) => {
    const mediaId = await upload(who, buf);
    const verdict = await clips.check({ mediaId, author: who._id, format });
    if (!verdict.ok) return { verdict };
    const p = await m.SocialPost.create({ _id: oid(n++), author: who._id, format, pay, duration, media: [{ id: mediaId, kind: "video" }], caption: format === "video" ? "Chandni Raat — the film\nA story" : "my favourite scene", removedAt: null, clips: {}, clipOf: {} });
    await clips.attach(p, verdict);
    return { verdict, post: m.SocialPost.rows.find((r) => r._id === p._id) };
  };
  return { m, clips, maker, fan, viewer, fan2, post, pins, moneyCore };
}
const PAID = { mode: "once", price: 100, accessHours: 0, currency: "INR" };

test("rules: cleaned within limits; covered seconds of overlapping parts", () => {
  assert.deepEqual(cleanRules({ allowed: true }), { allowed: true, maxSeconds: 30, blockLastMinutes: 10, maxCoverage: 25, perPage: 3, share: 10 });
  assert.throws(() => cleanRules({ maxSeconds: 500 }), /maxSeconds/);
  assert.throws(() => cleanRules({ share: 50 }), /share/);
  assert.equal(covered([{ start: 0, end: 10 }, { start: 5, end: 20 }, { start: 30, end: 35 }]), 25);
  assert.equal(rulesOf({}).allowed, false, "off until the maker turns clips on");
});

test("the fingerprint finds a clip in its film, even resized, recompressed or mirrored; not other videos", async () => {
  const film = await fingerprint(V.film);
  assert.equal(film.codes.length, 120);
  const hit = findIn(await fingerprint(V.clip20), film);
  assert.ok(hit && hit.start === 20 && hit.end === 35, JSON.stringify(hit));
  const flip = findIn(await fingerprint(V.flip), film);
  assert.ok(flip && flip.start === 8, JSON.stringify(flip));
  assert.equal(findIn(await fingerprint(V.other), film), null);
});

test("a copy of a paid film is refused until its maker allows clips; then a short clip is linked to the film", async () => {
  const w = world();
  const { post: film } = await w.post(w.maker, V.film, { format: "video", pay: PAID, duration: 700 });
  assert.ok(w.m.VideoPrint.rows.some((p) => p.post === film._id), "the film's fingerprint is kept");
  const refused = await w.post(w.fan, V.clip20);
  assert.equal(refused.verdict.ok, false);
  assert.equal(refused.verdict.code, "film_copy");
  assert.match(refused.verdict.message, /Chandni Raat — the film/);

  // The maker turns clips on: a share needs their PIN.
  await assert.rejects(w.clips.setRules(w.maker, film._id, { allowed: true, pin: "000000" }), /PIN/);
  await assert.rejects(w.clips.setRules(w.fan, film._id, { allowed: true, pin: "135791" }), /not yours/);
  const rules = await w.clips.setRules(w.maker, film._id, { allowed: true, pin: "135791" });
  assert.equal(rules.agreed, true);

  const ok = await w.post(w.fan, V.clip20);
  assert.equal(ok.verdict.ok, true);
  assert.equal(String(ok.post.clipOf.film), film._id);
  assert.deepEqual([ok.post.clipOf.start, ok.post.clipOf.end], [20, 35]);
  const link = (await w.clips.linksFor([ok.post]))(ok.post);
  assert.deepEqual(link, { film: film._id, title: "Chandni Raat — the film", start: 20, end: 35, pay: { mode: "once", price: 100, currency: "INR" } });

  // The maker posting their own film again is not a copy.
  assert.equal((await w.post(w.maker, V.clip5)).verdict.ok, true);
  // A video that is not from the film goes through untouched.
  const other = await w.post(w.fan, V.other);
  assert.equal(other.verdict.ok, true);
  assert.ok(!other.post.clipOf.film);
});

test("the maker's rules: length, a long-video upload, the ending, clips per page, and how much of the film clips may cover", async () => {
  const w = world();
  const { post: film } = await w.post(w.maker, V.film, { format: "video", pay: PAID, duration: 100 });
  await w.clips.setRules(w.maker, film._id, { allowed: true, blockLastMinutes: 1, perPage: 2, maxCoverage: 30, share: 0 });
  assert.equal((await w.post(w.fan, V.long)).verdict.code, "clip_too_long");
  assert.equal((await w.post(w.fan, V.clip20, { format: "video" })).verdict.code, "film_copy");
  assert.equal((await w.post(w.fan, V.clip45)).verdict.code, "clip_ending", "the last minute of a 100 s film starts at 40 s");
  assert.equal((await w.post(w.fan, V.clip5)).verdict.ok, true);
  assert.equal((await w.post(w.fan, V.clip20)).verdict.ok, true);
  assert.equal((await w.post(w.fan, V.flip)).verdict.code, "clip_per_page");
  // 10 s + 15 s of a 100 s film are covered; 9 s more would pass 30%.
  assert.equal((await w.post(w.fan2, V.clip15)).verdict.code, "clip_coverage");
  const view = await w.clips.filmView(w.maker, film._id);
  assert.equal(view.clips, 2);
  assert.equal(view.covered, 25);
});

test("a sale through a clip pays its poster the share through the money core, once; never to the maker or the buyer themselves", async () => {
  const w = world();
  const { post: film } = await w.post(w.maker, V.film, { format: "video", pay: PAID, duration: 700 });
  await w.clips.setRules(w.maker, film._id, { allowed: true, pin: "135791" });
  const { post: clip } = await w.post(w.fan, V.clip20);
  assert.equal(String(await w.clips.validVia(film, clip._id)), clip._id);
  assert.equal(await w.clips.validVia(film, oid(999)), null);
  // The viewer paid ₹100 to the maker (the payment itself is the send route's).
  w.maker.balance += 100; w.viewer.balance -= 100;
  const watch = { _id: oid(500), post: film._id, viaClip: clip._id, payee: w.maker._id, viewer: w.viewer._id, currency: "INR", charged: 0 };
  const paid = await w.clips.payShare(watch, 100);
  assert.equal(paid.status, "paid");
  assert.equal(paid.amount, 10);
  assert.equal(w.fan.balance, 10);
  assert.equal(w.maker.balance, 90);
  assert.equal(w.m.Transaction.rows.length, 1);
  assert.equal(w.m.Transaction.rows[0].metadata.kind, "clip_share");
  assert.equal(w.m.MoneyMove.rows[0].reason, "clip_share");
  assert.equal((await w.moneyCore.verify()).ok, true);
  assert.equal((await w.clips.payShare(watch, 100)).status, "done", "the same payment is shared once");
  assert.equal(w.fan.balance, 10);
  // Per-second viewing pays in parts: each part is shared.
  assert.equal((await w.clips.payShare({ ...watch, charged: 100 }, 7.77)).amount, 0.77);

  // The viewer's own clip earns them nothing.
  const { post: theirClip } = await w.post(w.viewer, V.clip5);
  assert.equal((await w.clips.payShare({ ...watch, _id: oid(501), viaClip: theirClip._id }, 100)).why, "the viewer posted the clip");
  // No share once the maker turns it off.
  await w.clips.setRules(w.maker, film._id, { allowed: true, share: 0 });
  assert.equal((await w.clips.payShare({ ...watch, _id: oid(502) }, 100)).status, "skipped");
  assert.equal(w.fan.balance, 10.77);
});
