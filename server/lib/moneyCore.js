// server/lib/moneyCore.js
//
// ── THE MONEY CORE ──────────────────────────────────────────────────────
//
// The one small place that changes balances. Everything else in GLOOBAL —
// Helloo, Soocial, Ads & Earn, boosts, shops, offline pay, and whatever is
// built next — ASKS this file to move money and never touches a balance
// itself. A bug or a hole in any of those can then break that feature, but
// it has no path to create, destroy or take money.
//
// It is kept small on purpose so it can be read in one sitting, checked
// rule by rule, and changed rarely. See docs/money-core.md and the money
// constitution. tests/money-core.test.mjs tries to break each rule;
// tests/money-core-ratchet.test.mjs stops new balance-changing code from
// growing anywhere else.
//
// What it guarantees for every movement it makes:
//
//   Rule 1  Money is never created or destroyed: the legs of a movement add
//           up to exactly zero, and all of them are written in ONE database
//           transaction or none is. It refuses to run outside a transaction.
//   Rule 5  A person's balance never goes below zero: each debit checks the
//           balance in the same write that takes the money.
//   Rule 6  A movement given a key happens once, however often it is sent.
//   Rule 8  Every movement is added to a numbered journal (MoneyMove), each
//           row sealed with a hash of itself and the row before. Rows are
//           never edited or deleted; the tripwire checks the chain.
//
// The tripwire (verify) needs no AI and no one awake: arithmetic and hashes,
// run every minute by whichever copy of the server leads. If the journal has
// a gap, a changed row or a row that does not balance, it trips — and while
// tripped the core moves no money (MONEY_TRIPWIRE=enforce, the default; set
// it to "watch" to record without stopping). Releasing a trip is a manual
// step for people, never an API: see docs/money-core.md.

const crypto = require('crypto');

// Why money may move. A movement with any other reason is refused, so every
// rupee that moves is one of a known, named kind. Added to as each money
// path moves behind the core.
const REASONS = new Set([
  'shop_sweep', // a shop's takings to the account that runs it (lib/shops.js)
  'clip_share', // a film's maker to the poster of the clip a sale came through (lib/filmClips.js)
]);

// Where money may sit. A person never goes below zero; GLOOBAL's own
// platform accounts may (an expense account is negative by design: see
// models/PlatformAccount.js).
const KINDS = {
  user: { negativeAllowed: false },
  platform: { negativeAllowed: true },
};

const MICRO = 1e6; // amounts are compared in millionths, never as raw floats
const toMicro = (n) => Math.round(Number(n) * MICRO);
const MAX_AMOUNT = 1e12;
const MAX_LEGS = 8;
const GENESIS = '0'.repeat(64);

class MoneyRuleError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'MoneyRuleError';
    this.code = code;
    this.httpStatus = code === 'not_enough' || code === 'bad_plan' ? 400 : code === 'duplicate' ? 409 : 503;
  }
}

// The seal of one journal row: everything that matters about it, plus the
// seal of the row before. Change any of it and the seal no longer matches.
function sealOf(row, prevHash) {
  const canonical = JSON.stringify([
    row.seq,
    row.moveKey || null,
    row.reason,
    row.currency || null,
    row.legs.map((l) => [l.kind, String(l.id), Number(l.amount), Number(l.after)]),
    new Date(row.at).toISOString(),
    prevHash,
  ]);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

// Checks a planned movement against the rules before anything is touched.
// Pure: no database. Returns the legs as they will be written.
function checkPlan(plan) {
  const bad = (why) => { throw new MoneyRuleError('bad_plan', why); };
  if (!plan || typeof plan !== 'object') bad('No movement given.');
  const { reason, legs, currency = null, moveKey } = plan;
  if (!REASONS.has(reason)) bad(`Money may not move for "${reason}".`);
  if (currency !== null && !/^[A-Z]{3}$/.test(String(currency))) bad('Unknown currency.');
  if (moveKey !== undefined && (typeof moveKey !== 'string' || !moveKey || moveKey.length > 200)) bad('Bad movement key.');
  if (!Array.isArray(legs) || legs.length < 2 || legs.length > MAX_LEGS) bad('A movement needs 2 to 8 legs.');
  const seen = new Set();
  let sum = 0;
  const out = legs.map((leg) => {
    const kind = leg && leg.kind;
    if (!KINDS[kind]) bad(`Unknown account kind "${kind}".`);
    if (!leg.id) bad('A leg names no account.');
    const amount = Number(leg.amount);
    if (!Number.isFinite(amount) || toMicro(amount) === 0 || Math.abs(amount) > MAX_AMOUNT) bad('Each leg moves a real, non-zero amount.');
    const key = `${kind}:${String(leg.id)}`;
    if (seen.has(key)) bad('An account appears twice in one movement.');
    seen.add(key);
    sum += toMicro(amount);
    return { kind, id: String(leg.id), amount };
  });
  if (sum !== 0) bad('The legs do not add up to zero: money would be created or destroyed.');
  return out;
}

function createMoneyCore({ User, PlatformAccount, MoneyMove, MoneyCounter, now = () => new Date(), mode = process.env.MONEY_TRIPWIRE || 'enforce', log = console } = {}) {
  const stores = { user: User, platform: PlatformAccount };

  async function isTripped(session) {
    const t = await MoneyCounter.findOne({ _id: 'tripwire' }, null, session ? { session } : {}).lean();
    return t && t.tripped ? t : null;
  }

  // Moves money. Must be called inside a database transaction (the caller's
  // withAtomicSession); throws MoneyRuleError, which aborts that
  // transaction, when any rule would break.
  async function move(session, plan) {
    if (!session || typeof session.inTransaction !== 'function' || !session.inTransaction()) {
      throw new MoneyRuleError('not_atomic', 'Money only moves inside a database transaction.');
    }
    const legs = checkPlan(plan);
    if (mode === 'enforce') {
      const t = await isTripped(session);
      if (t) throw new MoneyRuleError('paused', 'Money movements are paused by the tripwire until people have checked the books.');
    }
    if (plan.moveKey !== undefined) {
      const done = await MoneyMove.findOne({ moveKey: plan.moveKey }, null, { session }).lean();
      if (done) throw new MoneyRuleError('duplicate', 'This movement has already happened.');
    }

    // Debits first, each checking the balance in the same write (rule 5).
    const ordered = [...legs].sort((a, b) => a.amount - b.amount);
    const written = new Map();
    for (const leg of ordered) {
      const Model = stores[leg.kind];
      const filter = { _id: leg.id };
      if (leg.amount < 0 && !KINDS[leg.kind].negativeAllowed) filter.balance = { $gte: -leg.amount };
      const doc = await Model.findOneAndUpdate(filter, { $inc: { balance: leg.amount } }, { session, returnDocument: 'after' });
      if (!doc) {
        const exists = await Model.findOne({ _id: leg.id }, null, { session }).lean();
        if (!exists) throw new MoneyRuleError('no_account', `No ${leg.kind} account ${leg.id}.`);
        throw new MoneyRuleError('not_enough', 'Not enough money.');
      }
      written.set(`${leg.kind}:${leg.id}`, { ...leg, after: Number(doc.balance) });
    }
    const legsOut = legs.map((l) => written.get(`${l.kind}:${l.id}`));

    // The next journal number, in order (rule 8). Two movements at once
    // both write this row, so the database runs them one after the other.
    const c = await MoneyCounter.findOneAndUpdate({ _id: 'moves' }, { $inc: { seq: 1 } }, { session, upsert: true, returnDocument: 'after' });
    const seq = Number(c.seq);
    const prevHash = c.lastHash || GENESIS;
    const row = { seq, reason: plan.reason, currency: plan.currency || null, legs: legsOut, at: now(), prevHash };
    if (plan.moveKey !== undefined) row.moveKey = plan.moveKey;
    row.hash = sealOf(row, prevHash);
    await MoneyMove.create([row], { session });
    await MoneyCounter.updateOne({ _id: 'moves', seq }, { $set: { lastHash: row.hash } }, { session });
    return { seq, hash: row.hash, legs: legsOut };
  }

  async function trip(why) {
    await MoneyCounter.findOneAndUpdate({ _id: 'tripwire' }, { $set: { tripped: true, trippedAt: now(), trippedWhy: why } }, { upsert: true, returnDocument: 'after' });
    log.error(`MONEY TRIPWIRE: ${why}`);
  }

  // The tripwire: walks the journal from where it last stopped and checks
  // every row is there, unchanged, in order and balanced.
  async function verify({ limit = 5000 } = {}) {
    const t = (await MoneyCounter.findOne({ _id: 'tripwire' }).lean()) || {};
    if (t.tripped) return { ok: false, tripped: true, why: t.trippedWhy };
    let expect = Number(t.checkedSeq || 0) + 1;
    let prev = t.checkedHash || GENESIS;
    const rows = await MoneyMove.find({ seq: { $gt: Number(t.checkedSeq || 0) } }).sort({ seq: 1 }).limit(limit).lean();
    for (const row of rows) {
      let why = null;
      if (row.seq !== expect) why = `journal row ${expect} is missing`;
      else if (row.prevHash !== prev) why = `journal chain broken at row ${row.seq}`;
      else if (sealOf(row, row.prevHash) !== row.hash) why = `journal row ${row.seq} was changed`;
      else if (!Array.isArray(row.legs) || row.legs.length < 2 || row.legs.reduce((s, l) => s + toMicro(l.amount), 0) !== 0) why = `journal row ${row.seq} does not balance`;
      else if (row.legs.some((l) => !KINDS[l.kind])) why = `journal row ${row.seq} names an unknown account kind`;
      if (why) { await trip(why); return { ok: false, tripped: true, why }; }
      expect += 1;
      prev = row.hash;
    }
    const checkedSeq = expect - 1;
    if (rows.length < limit) {
      const moves = await MoneyCounter.findOne({ _id: 'moves' }).lean();
      if (moves && Number(moves.seq) > checkedSeq) {
        const why = `journal rows after ${checkedSeq} are missing`;
        await trip(why);
        return { ok: false, tripped: true, why };
      }
    }
    if (rows.length) await MoneyCounter.findOneAndUpdate({ _id: 'tripwire' }, { $set: { checkedSeq, checkedHash: prev } }, { upsert: true, returnDocument: 'after' });
    return { ok: true, checked: rows.length, upTo: checkedSeq };
  }

  async function status() {
    const [t, m] = await Promise.all([MoneyCounter.findOne({ _id: 'tripwire' }).lean(), MoneyCounter.findOne({ _id: 'moves' }).lean()]);
    return { mode, moves: m ? Number(m.seq) : 0, checkedUpTo: t ? Number(t.checkedSeq || 0) : 0, tripped: Boolean(t && t.tripped), why: (t && t.trippedWhy) || '' };
  }

  // Runs the tripwire every minute on the copy that leads (lib/leader.js).
  function start({ everyMs = 60 * 1000, isLeader = () => require('./leader').isLeader() } = {}) {
    const timer = setInterval(() => {
      if (!isLeader()) return;
      verify().catch((e) => log.error('Money tripwire check failed (non-fatal):', e && e.message));
    }, everyMs);
    if (timer.unref) timer.unref();
    return () => clearInterval(timer);
  }

  return { move, verify, status, start, mode };
}

module.exports = { createMoneyCore, checkPlan, sealOf, MoneyRuleError, REASONS, KINDS, GENESIS };
