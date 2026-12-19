// tests/question-centre.test.mjs — GLOOBAL School's Question Centre
// (server/lib/questionCentre.js) with in-memory models. The real database
// version runs on GitHub (server/tests/question-centre-db.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fakeModel } from "./fake-models.mjs";

const require = createRequire(import.meta.url);
const { createQuestionCentre } = require("../server/lib/questionCentre.js");
const { QUESTIONS, BY_ID, BANDS, SUBJECTS } = require("../server/lib/schoolQuestions.js");

const oid = (n) => n.toString(16).padStart(24, "0");
let ids = 1;
function world({ at = "2026-12-19T06:00:00Z", weeklyAlways = false } = {}) {
  const SchoolKid = fakeModel();
  const SchoolRound = fakeModel();
  // ObjectId-like ids so the routes' id check passes.
  for (const M of [SchoolKid, SchoolRound]) { const create = M.create.bind(M); M.create = async (doc, o) => create(Array.isArray(doc) ? doc : { _id: oid(ids++), ...doc }, o); }
  const clock = { t: new Date(at) };
  const qc = createQuestionCentre({ SchoolKid, SchoolRound, now: () => new Date(clock.t), weeklyAlways });
  return { qc, SchoolKid, SchoolRound, clock, tick: (ms) => { clock.t = new Date(clock.t.getTime() + ms); } };
}
const parent = (n) => ({ _id: oid(9000 + n) });
const P1 = parent(1), P2 = parent(2);
const kidBody = (over = {}) => ({ name: "Aarav", classLevel: 4, school: "Kendriya Vidyalaya", city: "Jaipur", state: "Rajasthan", leaderboard: true, consent: true, ...over });
// The right answers, found the way only the server can: from the round's stored order.
const rightAnswers = async (w, roundId) => { const r = w.SchoolRound.rows.find((x) => String(x._id) === String(roundId)); return r.items.map((it) => it.perm.indexOf(0)); };

test("the question bank: 180 questions, 15 per class band and subject, four different options each", () => {
  assert.equal(QUESTIONS.length, 180);
  for (const b of BANDS) for (const s of SUBJECTS) assert.equal(QUESTIONS.filter((q) => q.band === b && q.subject === s).length, 15, `${b} ${s}`);
  for (const q of QUESTIONS) { assert.equal(new Set(q.options).size, 4, q.id); assert.ok(q.why && q.q, q.id); }
});

test("a parent adds a child only with consent; first name, class 1–12, up to 5", async () => {
  const w = world();
  await assert.rejects(w.qc.addKid(P1, kidBody({ consent: false })), /must agree/);
  await assert.rejects(w.qc.addKid(P1, kidBody({ name: "12345" })), /first name/);
  await assert.rejects(w.qc.addKid(P1, kidBody({ classLevel: 13 })), /class from 1 to 12/);
  await assert.rejects(w.qc.addKid({ _id: oid(5), shopOwnerId: "x" }, kidBody()), /shop/);
  const k = await w.qc.addKid(P1, kidBody({ name: "  Anaya   K. " }));
  assert.equal(k.name, "Anaya K.");
  assert.equal(k.bandName, "Class 1–5");
  for (let i = 0; i < 4; i++) await w.qc.addKid(P1, kidBody({ name: `Kid ${String.fromCharCode(65 + i)}` }));
  await assert.rejects(w.qc.addKid(P1, kidBody()), /Up to 5/);
  assert.equal((await w.qc.kids(P1)).length, 5);
  assert.equal((await w.qc.kids(P2)).length, 0, "another parent sees none of them");
});

test("another parent can never open, play for, or edit someone else's child", async () => {
  const w = world();
  const k = await w.qc.addKid(P1, kidBody());
  await assert.rejects(w.qc.home(P2, k.id), /No such child/);
  await assert.rejects(w.qc.daily(P2, k.id), /No such child/);
  await assert.rejects(w.qc.editKid(P2, k.id, { name: "Hacker" }), /No such child/);
  const r = await w.qc.daily(P1, k.id);
  await assert.rejects(w.qc.answer(P2, r.id, { kidId: k.id, answers: [] }), /No such child/);
});

test("today's set: the same 10 questions for every child in a band, the answers stay on the server, once a day", async () => {
  const w = world();
  const a = await w.qc.addKid(P1, kidBody({ name: "Aarav", classLevel: 3 }));
  const b = await w.qc.addKid(P2, kidBody({ name: "Meera", classLevel: 5 }));
  const ra = await w.qc.daily(P1, a.id), rb = await w.qc.daily(P2, b.id);
  assert.equal(ra.questions.length, 10);
  assert.deepEqual(ra.questions.map((q) => q.q), rb.questions.map((q) => q.q), "same questions for the band");
  const counts = ra.questions.reduce((c, q) => ({ ...c, [q.subject]: (c[q.subject] || 0) + 1 }), {});
  assert.deepEqual(counts, { maths: 3, science: 3, english: 2, gk: 2 });
  const json = JSON.stringify(ra);
  assert.ok(!/"right"|"why"|perm/.test(json), "nothing in the round gives the answer away");
  const again = await w.qc.daily(P1, a.id);
  assert.equal(again.id, ra.id, "asking again gives the same round");

  const answers = await rightAnswers(w, ra.id);
  answers[0] = (answers[0] + 1) % 4; // one wrong
  const done = await w.qc.answer(P1, ra.id, { kidId: a.id, answers });
  assert.equal(done.round.result.correct, 9);
  assert.equal(done.round.result.answers[0].correct, false);
  assert.ok(done.round.result.answers[0].why);
  assert.deepEqual(done.badges.map((x) => x.key), ["first-steps"]);
  const twice = await w.qc.answer(P1, ra.id, { kidId: a.id, answers: await rightAnswers(w, ra.id) });
  assert.equal(twice.round.result.correct, 9, "only the first answer counts");

  const older = await w.qc.addKid(P1, kidBody({ name: "Kabir", classLevel: 10 }));
  const rc = await w.qc.daily(P1, older.id);
  assert.ok(rc.questions.every((q) => BY_ID.get(QUESTIONS.find((x) => x.q === q.q).id).band === "9-12"), "Class 10 gets Class 9–12 questions");
  w.tick(24 * 3600 * 1000);
  const tomorrow = await w.qc.daily(P1, a.id);
  assert.notEqual(tomorrow.id, ra.id);
  assert.notDeepEqual(tomorrow.questions.map((q) => q.q), ra.questions.map((q) => q.q), "a new set tomorrow");
});

test("streaks and the perfect-10 badge", async () => {
  const w = world();
  const k = await w.qc.addKid(P1, kidBody());
  const keys = [];
  for (let d = 0; d < 7; d++) {
    const r = await w.qc.daily(P1, k.id);
    const out = await w.qc.answer(P1, r.id, { kidId: k.id, answers: await rightAnswers(w, r.id) });
    keys.push(...out.badges.map((b) => b.key));
    w.tick(24 * 3600 * 1000);
  }
  assert.deepEqual(keys, ["first-steps", "perfect", "streak-3", "streak-7"]);
  w.tick(24 * 3600 * 1000); // a day missed
  assert.equal((await w.qc.home(P1, k.id)).kid.streak, 0);
});

test("practice by subject: 10 questions of that subject and band, any number of times", async () => {
  const w = world();
  const k = await w.qc.addKid(P1, kidBody({ classLevel: 7 }));
  await assert.rejects(w.qc.practice(P1, k.id, { subject: "history" }), /Choose maths/);
  const r = await w.qc.practice(P1, k.id, { subject: "science" });
  assert.equal(r.questions.length, 10);
  assert.ok(r.questions.every((q) => q.subject === "science"));
  const r2 = await w.qc.practice(P1, k.id, { subject: "science" });
  assert.notEqual(r.id, r2.id);
});

test("challenge a friend: same questions, own order of options, higher score wins and gets the badge", async () => {
  const w = world();
  const a = await w.qc.addKid(P1, kidBody({ name: "Aarav" }));
  const b = await w.qc.addKid(P2, kidBody({ name: "Meera" }));
  const mine = await w.qc.challenge(P1, a.id, { subject: "maths" });
  assert.match(mine.code, /^[A-HJ-NP-Z2-9]{6}$/);
  await assert.rejects(w.qc.joinChallenge(P1, a.id, mine.code), /your own challenge/);
  await assert.rejects(w.qc.joinChallenge(P2, b.id, "ZZZZZZ"), /No challenge/);
  const right = await rightAnswers(w, mine.id);
  right[0] = (right[0] + 1) % 4; right[1] = (right[1] + 1) % 4;
  await w.qc.answer(P1, mine.id, { kidId: a.id, answers: right });
  const theirs = await w.qc.joinChallenge(P2, b.id, mine.code.toLowerCase());
  assert.deepEqual(theirs.questions.map((q) => q.q), mine.questions.map((q) => q.q));
  const out = await w.qc.answer(P2, theirs.id, { kidId: b.id, answers: await rightAnswers(w, theirs.id) });
  assert.ok(out.badges.some((x) => x.key === "challenge-won"));
  const res = await w.qc.challengeResult(P1, a.id, mine.code);
  assert.equal(res.leader, "Meera");
  assert.deepEqual(res.sides.map((s) => [s.name, s.correct]), [["Aarav", 8], ["Meera", 10]]);
  await assert.rejects(w.qc.challengeResult(P2, (await w.qc.addKid(P2, kidBody({ name: "Zoya" }))).id, mine.code), /Play this challenge first/);
});

test("the weekly contest: only on Sunday 9 am–9 pm India time, 15 questions, 10 minutes, once", async () => {
  // Saturday 19 Dec 2026, 11:30 India time.
  const w = world({ at: "2026-12-19T06:00:00Z" });
  const k = await w.qc.addKid(P1, kidBody());
  assert.equal((await w.qc.home(P1, k.id)).weekly.open, false);
  await assert.rejects(w.qc.startWeekly(P1, k.id), /opens on Sunday at 9 am/);
  w.clock.t = new Date("2026-12-20T03:31:00Z"); // Sunday 9:01 am India time
  const r = await w.qc.startWeekly(P1, k.id);
  assert.equal(r.questions.length, 15);
  assert.equal(r.limitMs, 10 * 60 * 1000);
  assert.equal((await w.qc.startWeekly(P1, k.id)).id, r.id, "once per child per week");
  w.tick(4 * 60 * 1000);
  const out = await w.qc.answer(P1, r.id, { kidId: k.id, answers: await rightAnswers(w, r.id) });
  assert.equal(out.round.result.correct, 15);
  w.clock.t = new Date("2026-12-20T15:31:00Z"); // 9:01 pm: closed
  assert.equal((await w.qc.home(P1, k.id)).weekly.open, false);
});

test("answers sent after the weekly contest's 10 minutes count for nothing", async () => {
  const w = world({ weeklyAlways: true });
  const k = await w.qc.addKid(P1, kidBody());
  const r = await w.qc.startWeekly(P1, k.id);
  w.tick(11 * 60 * 1000);
  const out = await w.qc.answer(P1, r.id, { kidId: k.id, answers: await rightAnswers(w, r.id) });
  assert.equal(out.round.result.correct, 0);
  assert.equal(out.round.result.late, true);
});

test("leaderboards: only children whose parent said yes, by first name and city; India, state, city and school", async () => {
  const w = world({ weeklyAlways: true });
  const a = await w.qc.addKid(P1, kidBody({ name: "Aarav", city: "Jaipur", school: "KV 1" }));
  const b = await w.qc.addKid(P2, kidBody({ name: "Meera", city: "Pune", state: "Maharashtra", school: "DPS" }));
  const c = await w.qc.addKid(parent(3), kidBody({ name: "Hidden", leaderboard: false }));
  const d = await w.qc.addKid(parent(4), kidBody({ name: "Older", classLevel: 9 }));
  for (const [p, k, wrong] of [[P1, a, 2], [P2, b, 0], [parent(3), c, 0], [parent(4), d, 0]]) {
    const r = await w.qc.startWeekly(p, k.id);
    const ans = await rightAnswers(w, r.id);
    for (let i = 0; i < wrong; i++) ans[i] = (ans[i] + 1) % 4;
    w.tick(1000);
    await w.qc.answer(p, r.id, { kidId: k.id, answers: ans });
  }
  const india = await w.qc.leaders(P1, a.id, { scope: "india" });
  assert.deepEqual(india.top.map((r) => [r.rank, r.name, r.correct]), [[1, "Meera", 15], [2, "Aarav", 13]], "Hidden is not shown; Class 9 is a different band");
  assert.equal(india.me.rank, 2);
  assert.ok(!JSON.stringify(india).includes("KV 1"), "schools are not shown on the India board");
  const city = await w.qc.leaders(P1, a.id, { scope: "city" });
  assert.deepEqual(city.top.map((r) => r.name), ["Aarav"]);
  const school = await w.qc.leaders(P2, b.id, { scope: "school" });
  assert.deepEqual(school.top.map((r) => r.name), ["Meera"]);
  const hidden = await w.qc.leaders(parent(3), c.id, { scope: "india" });
  assert.equal(hidden.onBoards, false);
  assert.equal(hidden.me, null);
  await w.qc.editKid(P1, a.id, { city: "" });
  await assert.rejects(w.qc.leaders(P1, a.id, { scope: "city" }), /Add Aarav's city/);
  const daily = await w.qc.leaders(P1, a.id, { board: "daily" });
  assert.equal(daily.label, "Today's sets, last 7 days");
});

test("removing a child removes everything kept about them", async () => {
  const w = world();
  const k = await w.qc.addKid(P1, kidBody());
  await w.qc.daily(P1, k.id);
  await w.qc.practice(P1, k.id, { subject: "gk" });
  assert.equal(w.SchoolRound.rows.length, 2);
  await w.qc.removeKid(P1, k.id);
  assert.equal(w.SchoolRound.rows.length, 0);
  assert.equal(w.SchoolKid.rows.length, 0);
});
