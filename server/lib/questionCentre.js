// server/lib/questionCentre.js
//
// GLOOBAL School, part 1: the Question Centre in Helloo, a competition for
// Indian school children from Class 1 to Class 12.
//
//   • A parent adds a child under their own GLOOBAL ID, with their consent.
//     The child gets no account, no chats, no ads and no payments: only
//     questions. A first name, class and place are all that is kept.
//   • Today's set: the same 10 questions for every child in a class band each
//     India day (3 maths, 3 science, 2 English, 2 general knowledge), once.
//   • Practice: 10 questions of one subject, as often as they like.
//   • Challenge a friend: play 10 questions, share a code, and a friend's
//     child plays the same questions; the higher score wins, then the faster.
//   • The weekly contest: 15 questions in 10 minutes, every Sunday from
//     9 am to 9 pm India time, once per child.
//   • Leaderboards for India, a state, a city and a school — only children
//     whose parent said yes appear, by first name, class and city.
//   • Badges. Sponsors' gifts come later, and are never money.
//
// The right answers never leave the server before a child answers: each
// round keeps its own shuffled order of options, and grading happens here.
// Questions: lib/schoolQuestions.js. Screens: Helloo, screens/School.jsx.

const crypto = require('crypto');
const { QUESTIONS, BY_ID, BANDS, SUBJECTS, SUBJECT_NAMES, BAND_NAMES, bandForClass } = require('./schoolQuestions');

const KIDS_MAX = 5;
const ROUND_SIZE = 10;
const DAILY_MIX = { maths: 3, science: 3, english: 2, gk: 2 };
const WEEKLY_MIX = { maths: 4, science: 4, english: 4, gk: 3 };
const WEEKLY_LIMIT_MS = 10 * 60 * 1000;
const WEEKLY_GRACE_MS = 20 * 1000;
const WEEKLY_OPEN_HOUR = 9;   // India time, Sundays
const WEEKLY_CLOSE_HOUR = 21;
const IST_MS = 5.5 * 60 * 60 * 1000;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOARD_SIZE = 20;

const BADGES = {
  'first-steps': { name: 'First steps', words: 'Answered a first round of questions' },
  'streak-3': { name: '3-day streak', words: "Today's set three days in a row" },
  'streak-7': { name: '7-day streak', words: "Today's set seven days in a row" },
  perfect: { name: 'Perfect 10', words: 'Every answer right in a round of 10' },
  'challenge-won': { name: 'Challenge winner', words: 'Won a challenge against a friend' },
  'weekly-top-10': { name: 'Top 10 in India', words: 'In the top 10 of a weekly contest across India' },
};

class SchoolError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const dayKeyOf = (d) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
const istParts = (d) => { const x = new Date(d.getTime() + IST_MS); return { day: x.getUTCDay(), hour: x.getUTCHours(), key: x.toISOString().slice(0, 10) }; };
const addDays = (key, n) => { const d = new Date(`${key}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// The India-time instant of a given hour on a given India date.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDay = (key) => { const [y, m, d] = key.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const istAt = (key, hour) => new Date(Date.parse(`${key}T00:00:00Z`) + hour * 3600 * 1000 - IST_MS);

// A repeatable shuffle from a seed (today's set is the same for everyone).
function seeded(seed) {
  let h = crypto.createHash('sha256').update(String(seed)).digest();
  let i = 0;
  return () => {
    if (i + 4 > h.length) { h = crypto.createHash('sha256').update(h).digest(); i = 0; }
    const v = h.readUInt32BE(i); i += 4;
    return v / 4294967296;
  };
}
function shuffle(list, rnd) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const randomRnd = () => () => crypto.randomInt(0, 2 ** 32) / 2 ** 32;

function pick(band, mix, rnd) {
  const out = [];
  for (const [subject, n] of Object.entries(mix)) {
    out.push(...shuffle(QUESTIONS.filter((q) => q.band === band && q.subject === subject), rnd).slice(0, n));
  }
  return shuffle(out, rnd);
}
// Each question's options in a fresh order for this round.
const itemsFor = (questions) => questions.map((q) => ({ id: q.id, perm: shuffle([0, 1, 2, 3], randomRnd()) }));

const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,19}$/u;

function createQuestionCentre({ SchoolKid, SchoolRound, now = () => new Date(), weeklyAlways = process.env.SCHOOL_WEEKLY_ALWAYS === 'on' } = {}) {

  function weekly(at = now()) {
    const p = istParts(at);
    // The contest's Sunday: today if Sunday, else the coming one.
    const sunday = p.day === 0 ? p.key : addDays(p.key, 7 - p.day);
    const opensAt = istAt(sunday, WEEKLY_OPEN_HOUR);
    const closesAt = istAt(sunday, WEEKLY_CLOSE_HOUR);
    let open = at >= opensAt && at < closesAt;
    if (weeklyAlways) open = true;
    // After Sunday's close, the next contest is a week on.
    if (!weeklyAlways && at >= closesAt) return { weekKey: addDays(sunday, 7), open: false, opensAt: istAt(addDays(sunday, 7), WEEKLY_OPEN_HOUR), closesAt: istAt(addDays(sunday, 7), WEEKLY_CLOSE_HOUR), lastWeekKey: sunday };
    return { weekKey: sunday, open, opensAt, closesAt, lastWeekKey: addDays(sunday, -7) };
  }

  function view(kid) {
    return {
      id: String(kid._id), name: kid.name, classLevel: kid.classLevel, band: bandForClass(kid.classLevel), bandName: BAND_NAMES[bandForClass(kid.classLevel)],
      school: kid.school || '', city: kid.city || '', state: kid.state || '', leaderboard: Boolean(kid.leaderboard),
      badges: (kid.badges || []).map((b) => ({ key: b.key, at: b.at, ...(BADGES[b.key] || { name: b.key, words: '' }) })),
      streak: streakNow(kid),
    };
  }
  // A streak counts only if today's or yesterday's set was done.
  function streakNow(kid) {
    const s = kid.streak || {};
    const today = dayKeyOf(now());
    return s.lastDay === today || s.lastDay === addDays(today, -1) ? Number(s.count || 0) : 0;
  }

  function readKidInput(body, partial) {
    const out = {};
    if (!partial || body.name !== undefined) {
      const name = clean(body.name, 20);
      if (!NAME_RE.test(name)) throw new SchoolError(400, "Write the child's first name, in letters only.");
      out.name = name;
    }
    if (!partial || body.classLevel !== undefined) {
      const c = Number(body.classLevel);
      if (!Number.isInteger(c) || c < 1 || c > 12) throw new SchoolError(400, 'Choose a class from 1 to 12.');
      out.classLevel = c;
    }
    for (const [k, max] of [['school', 60], ['city', 40], ['state', 40]]) if (!partial || body[k] !== undefined) out[k] = clean(body[k], max);
    if (!partial || body.leaderboard !== undefined) out.leaderboard = body.leaderboard === true;
    return out;
  }

  async function ownKid(parent, kidId) {
    if (!kidId || !/^[a-f0-9]{24}$/i.test(String(kidId))) throw new SchoolError(404, 'No such child.');
    const kid = await SchoolKid.findOne({ _id: kidId, parentId: parent._id });
    if (!kid) throw new SchoolError(404, 'No such child.');
    return kid;
  }

  async function kids(parent) {
    const list = await SchoolKid.find({ parentId: parent._id }).sort({ createdAt: 1 }).lean();
    return list.map(view);
  }

  async function addKid(parent, body = {}) {
    if (parent.shopOwnerId) throw new SchoolError(403, 'A shop cannot add children.');
    if (body.consent !== true) throw new SchoolError(400, "A parent or guardian must agree before adding a child.");
    const data = readKidInput(body, false);
    const count = await SchoolKid.countDocuments({ parentId: parent._id });
    if (count >= KIDS_MAX) throw new SchoolError(400, `Up to ${KIDS_MAX} children per GLOOBAL ID.`);
    const kid = await SchoolKid.create({ ...data, parentId: parent._id, consentAt: now(), badges: [], streak: { count: 0, lastDay: '' } });
    return view(kid);
  }

  async function editKid(parent, kidId, body = {}) {
    const kid = await ownKid(parent, kidId);
    const data = readKidInput(body, true);
    await SchoolKid.updateOne({ _id: kid._id }, { $set: data });
    return view({ ...(kid.toObject ? kid.toObject() : kid), ...data });
  }

  async function removeKid(parent, kidId) {
    const kid = await ownKid(parent, kidId);
    await SchoolRound.deleteMany({ kidId: kid._id });
    await SchoolKid.deleteOne({ _id: kid._id });
    return { removed: true };
  }

  // What the child sees: options in this round's order, never the answer.
  function shown(round) {
    return {
      id: String(round._id), kind: round.kind, subject: round.subject, subjectName: round.subject ? SUBJECT_NAMES[round.subject] : null,
      code: round.code || null, startedAt: round.startedAt, limitMs: round.limitMs || 0,
      questions: round.items.map((it, n) => { const q = BY_ID.get(it.id); return { n, subject: q.subject, subjectName: SUBJECT_NAMES[q.subject], q: q.q, options: it.perm.map((i) => q.options[i]) }; }),
      done: Boolean(round.submittedAt),
      result: round.submittedAt ? resultOf(round) : null,
    };
  }
  function resultOf(round) {
    return {
      correct: round.correct, total: round.items.length, ms: round.ms, late: Boolean(round.late),
      answers: round.items.map((it, n) => {
        const q = BY_ID.get(it.id);
        const chose = round.answers ? round.answers[n] : null;
        return { chose: chose == null || chose < 0 ? null : chose, right: it.perm.indexOf(0), correct: chose != null && chose >= 0 && it.perm[chose] === 0, why: q.why };
      }),
    };
  }

  async function newRound(kid, kind, questions, extra = {}) {
    const band = bandForClass(kid.classLevel);
    return SchoolRound.create({ kidId: kid._id, parentId: kid.parentId, kind, band, subject: null, items: itemsFor(questions), startedAt: now(), submittedAt: null, correct: null, ms: null, late: false, challengeOf: null, ...extra });
  }

  async function daily(parent, kidId) {
    const kid = await ownKid(parent, kidId);
    const band = bandForClass(kid.classLevel);
    const dayKey = dayKeyOf(now());
    const existing = await SchoolRound.findOne({ kidId: kid._id, kind: 'daily', dayKey });
    if (existing) return shown(existing);
    const qs = pick(band, DAILY_MIX, seeded(`daily:${dayKey}:${band}`));
    try {
      return shown(await newRound(kid, 'daily', qs, { dayKey }));
    } catch (e) {
      if (e && e.code === 11000) return shown(await SchoolRound.findOne({ kidId: kid._id, kind: 'daily', dayKey }));
      throw e;
    }
  }

  function subjectOf(v) {
    const s = String(v || '');
    if (!SUBJECTS.includes(s)) throw new SchoolError(400, 'Choose maths, science, English or general knowledge.');
    return s;
  }

  async function practice(parent, kidId, body = {}) {
    const kid = await ownKid(parent, kidId);
    const subject = subjectOf(body.subject);
    const band = bandForClass(kid.classLevel);
    const qs = shuffle(QUESTIONS.filter((q) => q.band === band && q.subject === subject), randomRnd()).slice(0, ROUND_SIZE);
    return shown(await newRound(kid, 'practice', qs, { subject }));
  }

  async function newCode() {
    for (let i = 0; i < 8; i++) {
      const code = Array.from({ length: 6 }, () => CODE_LETTERS[crypto.randomInt(0, CODE_LETTERS.length)]).join('');
      if (!(await SchoolRound.findOne({ code }).lean())) return code;
    }
    throw new SchoolError(503, 'Could not make a challenge code just now. Try again.');
  }

  async function challenge(parent, kidId, body = {}) {
    const kid = await ownKid(parent, kidId);
    const subject = subjectOf(body.subject);
    const band = bandForClass(kid.classLevel);
    const qs = shuffle(QUESTIONS.filter((q) => q.band === band && q.subject === subject), randomRnd()).slice(0, ROUND_SIZE);
    return shown(await newRound(kid, 'challenge', qs, { subject, code: await newCode() }));
  }

  const codeOf = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

  async function joinChallenge(parent, kidId, codeIn) {
    const kid = await ownKid(parent, kidId);
    const code = codeOf(codeIn);
    const first = code.length === 6 ? await SchoolRound.findOne({ code, kind: 'challenge' }).lean() : null;
    if (!first) throw new SchoolError(404, 'No challenge with that code.');
    if (String(first.kidId) === String(kid._id)) throw new SchoolError(400, 'This is your own challenge. Share the code with a friend.');
    const mine = await SchoolRound.findOne({ kidId: kid._id, challengeOf: first._id });
    if (mine) return shown(mine);
    const qs = first.items.map((it) => BY_ID.get(it.id));
    return shown(await newRound(kid, 'challenge', qs, { subject: first.subject, challengeOf: first._id, band: first.band }));
  }

  async function startWeekly(parent, kidId) {
    const kid = await ownKid(parent, kidId);
    const w = weekly();
    const band = bandForClass(kid.classLevel);
    const existing = await SchoolRound.findOne({ kidId: kid._id, kind: 'weekly', weekKey: w.weekKey });
    if (existing) return shown(existing);
    if (!w.open) throw new SchoolError(400, 'The weekly contest opens on Sunday at 9 am India time.');
    const qs = pick(band, WEEKLY_MIX, seeded(`weekly:${w.weekKey}:${band}`));
    try {
      return shown(await newRound(kid, 'weekly', qs, { weekKey: w.weekKey, limitMs: WEEKLY_LIMIT_MS }));
    } catch (e) {
      if (e && e.code === 11000) return shown(await SchoolRound.findOne({ kidId: kid._id, kind: 'weekly', weekKey: w.weekKey }));
      throw e;
    }
  }

  async function award(kid, keys) {
    const have = new Set((kid.badges || []).map((b) => b.key));
    const fresh = keys.filter((k) => BADGES[k] && !have.has(k));
    if (!fresh.length) return [];
    const at = now();
    const badges = [...(kid.badges || []), ...fresh.map((key) => ({ key, at }))];
    await SchoolKid.updateOne({ _id: kid._id }, { $set: { badges } });
    kid.badges = badges;
    return fresh.map((key) => ({ key, ...BADGES[key] }));
  }

  async function answer(parent, roundId, body = {}) {
    const kid = await ownKid(parent, body.kidId);
    if (!/^[a-f0-9]{24}$/i.test(String(roundId || ''))) throw new SchoolError(404, 'No such round.');
    const round = await SchoolRound.findOne({ _id: roundId, kidId: kid._id });
    if (!round) throw new SchoolError(404, 'No such round.');
    if (round.submittedAt) return { round: shown(round), badges: [] };
    const raw = Array.isArray(body.answers) ? body.answers : [];
    const answers = round.items.map((_, n) => { const a = Number(raw[n]); return Number.isInteger(a) && a >= 0 && a <= 3 ? a : -1; });
    const at = now();
    const ms = Math.max(0, at.getTime() - new Date(round.startedAt).getTime());
    const late = round.limitMs > 0 && ms > round.limitMs + WEEKLY_GRACE_MS;
    const correct = late ? 0 : round.items.reduce((s, it, n) => s + (answers[n] >= 0 && it.perm[answers[n]] === 0 ? 1 : 0), 0);
    // Only the first answer counts, even if sent twice at once.
    const saved = await SchoolRound.findOneAndUpdate({ _id: round._id, submittedAt: null }, { $set: { answers, correct, ms: round.limitMs ? Math.min(ms, round.limitMs) : ms, late, submittedAt: at } }, { returnDocument: 'after' });
    if (!saved) return { round: shown(await SchoolRound.findOne({ _id: round._id })), badges: [] };

    const keys = ['first-steps'];
    if (correct === round.items.length && round.items.length >= ROUND_SIZE) keys.push('perfect');
    if (round.kind === 'daily') {
      const s = kid.streak || {};
      const count = s.lastDay === addDays(round.dayKey, -1) ? Number(s.count || 0) + 1 : s.lastDay === round.dayKey ? Number(s.count || 0) : 1;
      await SchoolKid.updateOne({ _id: kid._id }, { $set: { streak: { count, lastDay: round.dayKey } } });
      kid.streak = { count, lastDay: round.dayKey };
      if (count >= 3) keys.push('streak-3');
      if (count >= 7) keys.push('streak-7');
    }
    if (round.kind === 'challenge') {
      const pair = await challengePair(saved);
      if (pair && pair.winner) {
        if (String(pair.winner) === String(kid._id)) keys.push('challenge-won');
        else {
          const other = await SchoolKid.findOne({ _id: pair.winner });
          if (other) await award(other, ['challenge-won']);
        }
      }
    }
    const badges = await award(kid, keys);
    return { round: shown(saved), badges };
  }

  // A challenge's two sides, once both have answered.
  async function challengePair(round) {
    const first = round.challengeOf ? await SchoolRound.findOne({ _id: round.challengeOf }).lean() : round;
    if (!first) return null;
    const second = round.challengeOf ? round : (await SchoolRound.find({ challengeOf: first._id, submittedAt: { $ne: null } }).sort({ submittedAt: 1 }).limit(1).lean())[0];
    if (!second || !first.submittedAt || !second.submittedAt) return null;
    const better = (a, b) => (a.correct !== b.correct ? a.correct > b.correct : a.ms < b.ms);
    const winner = first.correct === second.correct && first.ms === second.ms ? null : better(first, second) ? first.kidId : second.kidId;
    return { first, second, winner };
  }

  async function challengeResult(parent, kidId, codeIn) {
    const kid = await ownKid(parent, kidId);
    const code = codeOf(codeIn);
    const first = await SchoolRound.findOne({ code, kind: 'challenge' }).lean();
    if (!first) throw new SchoolError(404, 'No challenge with that code.');
    const mineIsFirst = String(first.kidId) === String(kid._id);
    const joined = await SchoolRound.find({ challengeOf: first._id }).sort({ submittedAt: 1 }).lean();
    if (!mineIsFirst && !joined.some((r) => String(r.kidId) === String(kid._id))) throw new SchoolError(404, 'Play this challenge first.');
    const ids = [first.kidId, ...joined.map((r) => r.kidId)];
    const names = new Map((await SchoolKid.find({ _id: { $in: ids } }).lean()).map((k) => [String(k._id), k]));
    const side = (r) => { const k = names.get(String(r.kidId)) || {}; return { name: k.name || 'A friend', classLevel: k.classLevel || null, mine: String(r.kidId) === String(kid._id), done: Boolean(r.submittedAt), correct: r.submittedAt ? r.correct : null, total: r.items.length, ms: r.submittedAt ? r.ms : null }; };
    const sides = [side(first), ...joined.map(side)];
    const done = sides.filter((s) => s.done).sort((a, b) => (b.correct - a.correct) || (a.ms - b.ms));
    return { code, subjectName: SUBJECT_NAMES[first.subject] || '', sides, leader: done.length >= 2 ? done[0].name : null };
  }

  const placeKey = (v) => clean(v, 60).toLowerCase();

  async function leaders(parent, kidId, { scope = 'india', board = 'weekly' } = {}) {
    const kid = await ownKid(parent, kidId);
    const band = bandForClass(kid.classLevel);
    if (!['india', 'state', 'city', 'school'].includes(scope)) throw new SchoolError(400, 'Unknown leaderboard.');
    if (!['weekly', 'daily'].includes(board)) throw new SchoolError(400, 'Unknown leaderboard.');
    const field = { state: 'state', city: 'city', school: 'school' }[scope];
    if (field && !placeKey(kid[field])) throw new SchoolError(400, `Add ${kid.name}'s ${field} to see this leaderboard.`);
    const w = weekly();
    let rows;
    let label;
    if (board === 'weekly') {
      // The contest running now, or else the last one.
      let weekKey = w.weekKey;
      let rounds = await SchoolRound.find({ kind: 'weekly', band, weekKey, submittedAt: { $ne: null } }).lean();
      if (!rounds.length && !w.open) { weekKey = w.lastWeekKey; rounds = await SchoolRound.find({ kind: 'weekly', band, weekKey, submittedAt: { $ne: null } }).lean(); }
      label = `Weekly contest, Sunday ${niceDay(weekKey)}`;
      rows = rounds.map((r) => ({ kidId: String(r.kidId), correct: r.correct, ms: r.ms }));
      if (scope === 'india' && weekKey !== w.weekKey) await awardTop10(rows);
    } else {
      // Today's sets over the last 7 India days, added up.
      const today = dayKeyOf(now());
      const days = Array.from({ length: 7 }, (_, i) => addDays(today, -i));
      const rounds = await SchoolRound.find({ kind: 'daily', band, dayKey: { $in: days }, submittedAt: { $ne: null } }).lean();
      const sum = new Map();
      for (const r of rounds) { const s = sum.get(String(r.kidId)) || { kidId: String(r.kidId), correct: 0, ms: 0 }; s.correct += r.correct; s.ms += r.ms; sum.set(s.kidId, s); }
      rows = [...sum.values()];
      label = "Today's sets, last 7 days";
    }
    const kidsById = new Map((await SchoolKid.find({ _id: { $in: rows.map((r) => r.kidId) } }).lean()).map((k) => [String(k._id), k]));
    const mineKey = field ? placeKey(kid[field]) : null;
    const ranked = rows
      .filter((r) => { const k = kidsById.get(r.kidId); return k && k.leaderboard && (!field || placeKey(k[field]) === mineKey); })
      .sort((a, b) => (b.correct - a.correct) || (a.ms - b.ms))
      .map((r, i) => { const k = kidsById.get(r.kidId); return { rank: i + 1, name: k.name, classLevel: k.classLevel, city: k.city || '', correct: r.correct, ms: r.ms, mine: r.kidId === String(kid._id) }; });
    const me = ranked.find((r) => r.mine) || null;
    return { scope, board, band, bandName: BAND_NAMES[band], label, place: field ? clean(kid[field], 60) : 'India', top: ranked.slice(0, BOARD_SIZE), me, onBoards: Boolean(kid.leaderboard), count: ranked.length };
  }

  async function awardTop10(rows) {
    const top = rows.slice().sort((a, b) => (b.correct - a.correct) || (a.ms - b.ms));
    const shownKids = await SchoolKid.find({ _id: { $in: top.map((r) => r.kidId) } });
    const byId = new Map(shownKids.map((k) => [String(k._id), k]));
    let rank = 0;
    for (const r of top) {
      const k = byId.get(r.kidId);
      if (!k || !k.leaderboard) continue;
      rank += 1;
      if (rank > 10) break;
      await award(k, ['weekly-top-10']);
    }
  }

  async function home(parent, kidId) {
    const kid = await ownKid(parent, kidId);
    const dayKey = dayKeyOf(now());
    const w = weekly();
    const [today, wk] = await Promise.all([
      SchoolRound.findOne({ kidId: kid._id, kind: 'daily', dayKey }).lean(),
      SchoolRound.findOne({ kidId: kid._id, kind: 'weekly', weekKey: w.weekKey }).lean(),
    ]);
    return {
      kid: view(kid),
      today: today && today.submittedAt ? { done: true, correct: today.correct, total: today.items.length } : { done: false },
      weekly: { open: w.open, opensAt: w.opensAt, closesAt: w.closesAt, done: Boolean(wk && wk.submittedAt), started: Boolean(wk), correct: wk && wk.submittedAt ? wk.correct : null, total: 15, minutes: WEEKLY_LIMIT_MS / 60000 },
    };
  }

  function about() {
    return { bands: BANDS.map((b) => ({ key: b, name: BAND_NAMES[b] })), subjects: SUBJECTS.map((s) => ({ key: s, name: SUBJECT_NAMES[s] })), badges: Object.entries(BADGES).map(([key, b]) => ({ key, ...b })), kidsMax: KIDS_MAX };
  }

  function mount(app, { requireAuth, writeLimit = (q, r, n) => n(), lookupLimit = (q, r, n) => n() }) {
    const send = (res, e) => {
      if (e instanceof SchoolError) return res.status(e.status).json({ success: false, message: e.message });
      console.error('Question Centre error:', e);
      return res.status(500).json({ success: false, message: 'Something went wrong in the Question Centre. Try again.' });
    };
    const wrap = (fn) => async (req, res) => { try { return res.json({ success: true, ...(await fn(req)) }); } catch (e) { return send(res, e); } };
    app.get('/api/school', lookupLimit, requireAuth, wrap(async (req) => ({ ...about(), kids: await kids(req.authUser) })));
    app.post('/api/school/kids', writeLimit, requireAuth, wrap(async (req) => ({ kid: await addKid(req.authUser, req.body || {}) })));
    app.patch('/api/school/kids/:id', writeLimit, requireAuth, wrap(async (req) => ({ kid: await editKid(req.authUser, req.params.id, req.body || {}) })));
    app.delete('/api/school/kids/:id', writeLimit, requireAuth, wrap(async (req) => removeKid(req.authUser, req.params.id)));
    app.get('/api/school/kids/:id/home', lookupLimit, requireAuth, wrap((req) => home(req.authUser, req.params.id)));
    app.post('/api/school/kids/:id/daily', writeLimit, requireAuth, wrap(async (req) => ({ round: await daily(req.authUser, req.params.id) })));
    app.post('/api/school/kids/:id/practice', writeLimit, requireAuth, wrap(async (req) => ({ round: await practice(req.authUser, req.params.id, req.body || {}) })));
    app.post('/api/school/kids/:id/challenge', writeLimit, requireAuth, wrap(async (req) => ({ round: await challenge(req.authUser, req.params.id, req.body || {}) })));
    app.post('/api/school/kids/:id/challenge/:code', writeLimit, requireAuth, wrap(async (req) => ({ round: await joinChallenge(req.authUser, req.params.id, req.params.code) })));
    app.get('/api/school/kids/:id/challenge/:code', lookupLimit, requireAuth, wrap((req) => challengeResult(req.authUser, req.params.id, req.params.code)));
    app.post('/api/school/kids/:id/weekly', writeLimit, requireAuth, wrap(async (req) => ({ round: await startWeekly(req.authUser, req.params.id) })));
    app.post('/api/school/rounds/:id/answer', writeLimit, requireAuth, wrap((req) => answer(req.authUser, req.params.id, req.body || {})));
    app.get('/api/school/kids/:id/leaders', lookupLimit, requireAuth, wrap((req) => leaders(req.authUser, req.params.id, { scope: String(req.query.scope || 'india'), board: String(req.query.board || 'weekly') })));
  }

  return { kids, addKid, editKid, removeKid, home, daily, practice, challenge, joinChallenge, challengeResult, startWeekly, answer, leaders, weekly, about, mount };
}

module.exports = { createQuestionCentre, SchoolError, BADGES, dayKeyOf };
