// lib/addedAssets.js — Add to Assets.
//
// A person moves their own money from their GLOOBAL Bank balance into My
// Assets, and back out whenever they like. While it is there:
//
//   - it is set aside for them in the platform account 'assets_added', which
//     stands in for the partner bank's account until that bank is connected.
//     It is NEVER lent: PayLater spending still comes out of custody.
//   - it counts toward their PayLater limit 1:1 (switch ADD_TO_ASSETS_LIMIT);
//     the part of a PayLater balance it backs cannot be taken out until that
//     part is repaid, the way a bank marks a deposit against a card.
//   - it earns a share of each day's PayLater fees, exactly like Creator Share
//     seeds (lib/paylaterDaily.js, switch ADD_TO_ASSETS_POOL_SHARE). What it
//     earned is shown as what the pool really paid — never a promised rate.
//   - any interest the partner bank pays is its own figure (bankInterest),
//     shown only once the bank reports it.
//
// ── IT IS OFF ───────────────────────────────────────────────────────────
// Adding money needs ADD_TO_ASSETS=on in the server's environment. It stays
// off until the partner bank is connected and agrees. Taking money out is
// always allowed, so switching it off never traps anybody's money.
const mongoose = require('mongoose');

class AddedAssetsError extends Error {
  constructor(code, message, status = 409) { super(message); this.code = code; this.status = status; }
}

const switches = (env = process.env) => ({
  enabled: String(env.ADD_TO_ASSETS || '').trim().toLowerCase() === 'on',
  countsForLimit: String(env.ADD_TO_ASSETS_LIMIT || '').trim().toLowerCase() !== 'off',
  poolShare: String(env.ADD_TO_ASSETS_POOL_SHARE || '').trim().toLowerCase() !== 'off',
  bankName: String(env.ADD_TO_ASSETS_BANK_NAME || '').trim().slice(0, 60) || null,
});

// How much of what was added can leave right now. Any PayLater in use beyond
// what the seeds alone allow is backed by the added money, so that part stays.
function withdrawableOf({ added, inUse, seedLimit, countsForLimit }) {
  const a = Math.max(0, Number(added) || 0);
  if (!countsForLimit) return a;
  const backing = Math.max(0, (Number(inUse) || 0) - Math.max(0, Number(seedLimit) || 0));
  return Math.max(0, a - backing);
}

// The pool's actual return over the closed days given: the sum of what each
// unit held earned per day. 0.009 means 0.9% over those days. Never projected.
function poolPaidOver(days) {
  return (days || []).reduce((s, d) => s + Math.max(0, Number(d && d.perUnit) || 0), 0);
}

function createAddedAssets({
  User, AddedAsset, PlatformAccount, Transaction, LedgerEntry, SeedGrowth, PayLaterDay,
  requireAuth, writeLimit, lookupLimit, withAtomicSession, resolveOwnCurrency, decimalsFor,
  mintReference, checkPin, paylater,
  isBankOpen = async () => true, onHold = async () => null,
  env = process.env,
}) {
  const dec = (currency) => { const d = Number(decimalsFor ? decimalsFor(currency) : 2); return Number.isInteger(d) && d >= 0 ? d : 2; };
  const minor = (v, currency) => { const f = 10 ** dec(currency); return Math.round((Number(v) || 0) * f) / f; };
  const sw = () => switches(env);

  async function factorOf(userId) {
    try { const m = await paylater.milestoneOf(userId); return Number(m && m.factor) || 1; } catch (e) { return 1; }
  }

  async function view(user) {
    const s = sw();
    const currency = await resolveOwnCurrency(user);
    const [row, factor, earned, days] = await Promise.all([
      AddedAsset.findOne({ userId: user._id, currency }).lean(),
      factorOf(user._id),
      SeedGrowth.aggregate([{ $match: { userId: new mongoose.Types.ObjectId(String(user._id)), currency } }, { $group: { _id: null, t: { $sum: { $ifNull: ['$fromAdded', 0] } } } }]),
      PayLaterDay.find({ currency, closedAt: { $ne: null } }).sort({ day: -1 }).limit(30).select('day perUnit').lean(),
    ]);
    const parts = await paylater.limitParts(user._id, currency, factor);
    const added = minor(row ? row.amount : 0, currency);
    return {
      enabled: s.enabled,
      countsForLimit: s.countsForLimit,
      poolShare: s.poolShare,
      bankName: s.bankName,
      currency,
      added,
      withdrawable: minor(withdrawableOf({ added, inUse: parts.inUse, seedLimit: parts.seedLimit, countsForLimit: s.countsForLimit }), currency),
      seeds: minor(parts.seeds, currency),
      inUse: minor(parts.inUse, currency),
      limit: minor(parts.seedLimit + (s.countsForLimit ? added : 0), currency),
      earnedFromPool: minor(earned[0] ? earned[0].t : 0, currency),
      bankInterest: row && row.bankInterest > 0 ? minor(row.bankInterest, currency) : null,
      pool: { days: days.length, paid: poolPaidOver(days) },
      firstAddedAt: row ? row.firstAddedAt : null,
    };
  }

  async function add(user, amountAsked, key, pin) {
    const s = sw();
    if (!s.enabled) throw new AddedAssetsError('not_open', 'Add to Assets is not open yet.', 403);
    const currency = await resolveOwnCurrency(user);
    const amount = minor(amountAsked, currency);
    if (!(amount > 0) || !Number.isFinite(amount)) throw new AddedAssetsError('amount', 'Enter an amount above zero.', 400);
    const idempotencyKey = `assets-add:${user._id}:${key}`;
    const again = await Transaction.findOne({ type: 'assets_add', 'metadata.idempotencyKey': idempotencyKey }).lean();
    if (again) return { replay: true, amount: minor(again.amount, currency), reference: again.referenceId };
    if (!(await isBankOpen(user._id))) throw new AddedAssetsError('bank_closed', 'Open GLOOBAL Bank to add money to My Assets.');
    if (await onHold(user._id)) throw new AddedAssetsError('on_hold', 'This account is on hold.', 423);
    const pinOk = await Promise.resolve(checkPin(user, String(pin || ''))).catch(() => null);
    if (!pinOk || pinOk.ok === false) throw new AddedAssetsError('pin_wrong', (pinOk && pinOk.message) || 'That PIN is not right.', (pinOk && pinOk.status) || 401);
    return withAtomicSession(async (session) => {
      const before = await User.findOneAndUpdate({ _id: user._id, balance: { $gte: amount - 1e-9 } }, { $inc: { balance: -amount } }, { returnDocument: 'before', session });
      if (!before) throw new AddedAssetsError('balance', 'Your balance does not cover that. Nothing was moved.');
      const held = await PlatformAccount.forPurpose('assets_added', currency, session);
      await PlatformAccount.updateOne({ _id: held._id }, { $inc: { balance: amount } }, { session });
      const now = new Date();
      await AddedAsset.updateOne(
        { userId: user._id, currency },
        { $inc: { amount, addedTotal: amount }, $setOnInsert: { userId: user._id, currency, takenTotal: 0, bankInterest: 0, firstAddedAt: now } },
        { upsert: true, session }
      );
      const balanceBefore = minor(before.balance, currency);
      const [transaction] = await Transaction.create([{
        fromUserId: user._id, toUserId: null, amount, currency, type: 'assets_add', status: 'success', authMethod: 'pin',
        note: 'Added to My Assets', referenceId: mintReference(),
        metadata: { idempotencyKey, payMethod: 'GLOOBAL Bank', addedToAssets: true, bankName: s.bankName },
      }], { session });
      await LedgerEntry.create([{
        transactionId: transaction._id, userId: user._id, entryType: 'debit', amount,
        balanceBefore, balanceAfter: minor(balanceBefore - amount, currency), currency, note: 'Added to My Assets',
        metadata: { transactionReferenceId: transaction.referenceId },
      }], { session, ordered: true });
      return { replay: false, amount, reference: transaction.referenceId };
    });
  }

  async function takeOut(user, amountAsked, key, pin) {
    const s = sw();
    const currency = await resolveOwnCurrency(user);
    const idempotencyKey = `assets-takeout:${user._id}:${key}`;
    const again = await Transaction.findOne({ type: 'assets_takeout', 'metadata.idempotencyKey': idempotencyKey }).lean();
    if (again) return { replay: true, amount: minor(again.amount, currency), reference: again.referenceId };
    const pinOk = await Promise.resolve(checkPin(user, String(pin || ''))).catch(() => null);
    if (!pinOk || pinOk.ok === false) throw new AddedAssetsError('pin_wrong', (pinOk && pinOk.message) || 'That PIN is not right.', (pinOk && pinOk.status) || 401);
    const factor = await factorOf(user._id);
    return withAtomicSession(async (session) => {
      const row = await AddedAsset.findOne({ userId: user._id, currency }).session(session);
      const added = minor(row ? row.amount : 0, currency);
      if (!(added > 0)) throw new AddedAssetsError('nothing_added', 'There is nothing added to take out.');
      const parts = await paylater.limitParts(user._id, currency, factor, session);
      const free = minor(withdrawableOf({ added, inUse: parts.inUse, seedLimit: parts.seedLimit, countsForLimit: s.countsForLimit }), currency);
      const asked = amountAsked === undefined || amountAsked === null || amountAsked === '' ? free : minor(amountAsked, currency);
      if (!(asked > 0) || !Number.isFinite(asked)) {
        throw new AddedAssetsError(free > 0 ? 'amount' : 'backing_paylater', free > 0 ? 'Enter an amount above zero.' : 'This money is backing what you are using in PayLater. Repay PayLater first.', free > 0 ? 400 : 409);
      }
      if (asked > free + 1e-9) {
        throw new AddedAssetsError('backing_paylater', `You can take out up to ${free.toFixed(dec(currency))} now. The rest is backing what you are using in PayLater.`);
      }
      const moved = await AddedAsset.updateOne({ _id: row._id, amount: { $gte: asked - 1e-9 } }, { $inc: { amount: -asked, takenTotal: asked } }, { session });
      if (!moved.modifiedCount) throw new AddedAssetsError('changed', 'That just changed. Nothing was moved.');
      const held = await PlatformAccount.forPurpose('assets_added', currency, session);
      const out = await PlatformAccount.updateOne({ _id: held._id, balance: { $gte: asked - 1e-9 } }, { $inc: { balance: -asked } }, { session });
      if (!out.modifiedCount) { const e = new Error('assets_added account short'); e.code = 'custody_short'; throw e; }
      const before = await User.findOneAndUpdate({ _id: user._id }, { $inc: { balance: asked } }, { returnDocument: 'before', session });
      const balanceBefore = minor(before.balance, currency);
      const [transaction] = await Transaction.create([{
        fromUserId: null, toUserId: user._id, amount: asked, currency, type: 'assets_takeout', status: 'success', authMethod: 'pin',
        note: 'Taken out of My Assets', referenceId: mintReference(),
        metadata: { idempotencyKey, payMethod: 'GLOOBAL Bank', addedToAssets: true },
      }], { session });
      await LedgerEntry.create([{
        transactionId: transaction._id, userId: user._id, entryType: 'credit', amount: asked,
        balanceBefore, balanceAfter: minor(balanceBefore + asked, currency), currency, note: 'Taken out of My Assets',
        metadata: { transactionReferenceId: transaction.referenceId },
      }], { session, ordered: true });
      return { replay: false, amount: asked, reference: transaction.referenceId };
    });
  }

  function mount(app) {
    const fail = (res, error, what) => {
      if (error instanceof AddedAssetsError) return res.status(error.status).json({ success: false, code: error.code, message: error.message });
      if (error?.code === 'not_atomic' || error?.code === 'custody_short') return res.status(503).json({ success: false, message: 'This is not available right now. Nothing was moved.' });
      if (error?.code === 11000) return res.status(409).json({ success: false, code: 'duplicate', message: 'That was already done.' });
      console.error(`Add to Assets ${what} error:`, error);
      return res.status(500).json({ success: false, message: 'Could not do that just now. Nothing was moved.' });
    };
    const keyOf = (req) => (typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim() ? req.body.idempotencyKey.trim().slice(0, 80) : null);
    const me = async (req) => { const u = await User.findById(req.authUser._id); if (!u) throw new AddedAssetsError('no_account', 'Account not found.', 404); return u; };

    app.get('/api/assets-added/me', lookupLimit, requireAuth, async (req, res) => {
      try { return res.json({ success: true, ...(await view(await me(req))) }); } catch (error) { return fail(res, error, 'view'); }
    });
    app.post('/api/assets-added/add', writeLimit, requireAuth, async (req, res) => {
      try {
        const key = keyOf(req);
        if (!key) return res.status(400).json({ success: false, code: 'key', message: 'This needs an idempotency key.' });
        const user = await me(req);
        const r = await add(user, Number(req.body?.amount), key, req.body?.pin);
        return res.status(r.replay ? 200 : 201).json({ success: true, ...r, ...(await view(await me(req))) });
      } catch (error) { return fail(res, error, 'add'); }
    });
    app.post('/api/assets-added/take-out', writeLimit, requireAuth, async (req, res) => {
      try {
        const key = keyOf(req);
        if (!key) return res.status(400).json({ success: false, code: 'key', message: 'This needs an idempotency key.' });
        const user = await me(req);
        const raw = req.body?.amount;
        const r = await takeOut(user, raw === undefined || raw === null || raw === '' ? undefined : Number(raw), key, req.body?.pin);
        return res.status(r.replay ? 200 : 201).json({ success: true, ...r, ...(await view(await me(req))) });
      } catch (error) { return fail(res, error, 'take out'); }
    });
  }

  return { mount, view, add, takeOut, AddedAssetsError };
}

module.exports = { createAddedAssets, AddedAssetsError, switches, withdrawableOf, poolPaidOver };
