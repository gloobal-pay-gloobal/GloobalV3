// lib/socialPay.js — paying to watch a long video on GLOOBAL Social (10 Dec 2026).
//
// The maker of a long video (format 'video') puts a price on it:
//
//   free    anyone may watch.
//   second  billed by the second actually played. The rate is shown a
//           minute at a time ("₹0.50 a minute"), charged to the second.
//           `cap` is the most one viewer ever pays for this video, over
//           every time they watch it; once they have paid it, it is theirs.
//   once    one price; watchable for `accessHours` (0 = for good).
//
// It works the way a Helloo paid call does (lib/helloo.js): the viewer sees
// what their balance covers and what the whole video would cost, says yes
// ONCE with their PIN, and the server then makes ONE payment for the
// seconds played when they stop (or when the app stopped reporting). The
// payment is an ordinary GLOOBAL payment through /api/transactions/send,
// carrying a signed instruction for exactly this session, so the maker's
// own Creator Share (their cashback rate) goes back to the viewer as it
// does on every payment.
//
// Who may set a price: anyone who can post a video — uploads are already
// hosted only under a verified GLOOBAL ID (lib/verifiedId.js).
//
// Money is in the maker's own currency; for now a viewer pays only when
// theirs is the same (as paid calls). The words "locked"/"held" are never
// used for the viewer's money: nothing is taken until the one payment.
const mongoose = require('mongoose');
const crypto = require('crypto');

const cents2 = (v) => Math.round(Number(v) * 100) / 100;
// Limits a maker can set, in their own money.
const PAY_LIMITS = { perMinuteMax: 1000, capMax: 100000, priceMax: 100000, accessHoursMax: 24 * 365 };
// A session never runs longer than this in one go.
const WATCH_MAX_SECONDS = 6 * 3600;
// The app reports what has played every ~15 s; a session that has not
// reported for this long is paid for and closed.
const WATCH_IDLE_MS = 2 * 60 * 1000;
const WATCH_MANDATE_HEADER = 'x-gloobal-watch-mandate';
const WATCH_MANDATE_TTL_MS = 2 * 60 * 1000;
// A payment that failed for a passing reason is tried again by the sweeper
// this many times before the session is closed unpaid.
const WATCH_PAY_TRIES = 10;

// What `seconds` cost at `perMinute`, to the cent, never above `cap`
// (a cap of 0 means none).
function watchCost(seconds, perMinute, cap = 0) {
  const raw = cents2((Math.max(0, Number(seconds) || 0) * (Number(perMinute) || 0)) / 60);
  return cap > 0 ? Math.min(raw, cents2(cap)) : raw;
}
// How many seconds a balance pays for at this rate, at most WATCH_MAX_SECONDS.
// When the balance reaches the cap, the cap is the limit, not the balance.
function watchSecondsFor(balance, perMinute, cap = 0) {
  const b = Number(balance) || 0;
  if (!(perMinute > 0)) return WATCH_MAX_SECONDS;
  if (cap > 0 && b >= cap) return WATCH_MAX_SECONDS;
  if (!(b > 0)) return 0;
  let s = Math.min(WATCH_MAX_SECONDS, Math.floor((b * 60) / perMinute));
  while (s > 0 && watchCost(s, perMinute) > b + 1e-9) s -= 1;
  return s;
}

// The maker's choice, cleaned. Returns { pay } or { error }.
function cleanPay(raw, { currency = '' } = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const mode = ['free', 'second', 'once'].includes(r.mode) ? r.mode : 'free';
  const money = (v) => cents2(Math.max(0, Number(v) || 0));
  if (mode === 'free') return { pay: { mode: 'free', perMinute: 0, cap: 0, price: 0, accessHours: 0, currency } };
  if (mode === 'second') {
    const perMinute = money(r.perMinute);
    const cap = money(r.cap);
    if (!(perMinute >= 0.01)) return { error: 'Set a price a minute (at least 0.01).' };
    if (perMinute > PAY_LIMITS.perMinuteMax) return { error: `A minute can cost at most ${PAY_LIMITS.perMinuteMax}.` };
    if (!(cap >= 0.01)) return { error: 'Set the most anyone pays for the whole video.' };
    if (cap > PAY_LIMITS.capMax) return { error: `The most can be at most ${PAY_LIMITS.capMax}.` };
    return { pay: { mode, perMinute, cap, price: 0, accessHours: 0, currency } };
  }
  const price = money(r.price);
  if (!(price >= 0.01)) return { error: 'Set a price (at least 0.01).' };
  if (price > PAY_LIMITS.priceMax) return { error: `A price can be at most ${PAY_LIMITS.priceMax}.` };
  const accessHours = Math.max(0, Math.min(PAY_LIMITS.accessHoursMax, Math.round(Number(r.accessHours) || 0)));
  return { pay: { mode, perMinute: 0, cap: 0, price, accessHours, currency } };
}
function payOut(p) {
  const pay = (p && p.pay) || {};
  if (!pay.mode || pay.mode === 'free') return { mode: 'free' };
  return pay.mode === 'second'
    ? { mode: 'second', perMinute: pay.perMinute, cap: pay.cap, currency: pay.currency }
    : { mode: 'once', price: pay.price, accessHours: pay.accessHours || 0, currency: pay.currency };
}
const isPriced = (p) => Boolean(p && p.pay && (p.pay.mode === 'second' || p.pay.mode === 'once'));

// ── The signed instruction the send route accepts in place of a PIN ──────
let money = null;
function configureSocialMoney(d) { money = d; }
function signWatch(watchId, at) {
  return crypto.createHmac('sha256', money.AUTH_TOKEN_SECRET).update(`watch:${watchId}:${at}`).digest('base64url');
}
function watchMandateHeader(watchId) { const at = Date.now(); return `${watchId}.${at}.${signWatch(watchId, at)}`; }
// null for an ordinary request; the watch for a valid fresh instruction
// with a payment waiting; throws otherwise.
async function readWatchMandate(req) {
  const raw = req.headers[WATCH_MANDATE_HEADER];
  if (!raw) return null;
  if (!money) throw new Error('videos cannot pay here');
  const [watchId, at, sig] = String(raw).split('.');
  if (!watchId || !at || !sig || !mongoose.isValidObjectId(watchId)) throw new Error('bad video instruction');
  const want = Buffer.from(signWatch(watchId, at));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw new Error('bad video instruction');
  if (Math.abs(Date.now() - Number(at)) > WATCH_MANDATE_TTL_MS) throw new Error('stale video instruction');
  const SocialWatch = require('../models/SocialWatch');
  const watch = await SocialWatch.findById(watchId).lean();
  if (!watch || !watch.approvedAt || !(watch.paying > 0)) throw new Error('no video payment waiting');
  return { watch };
}
// Exactly this viewer, this maker, the amount waiting, one currency, and
// never past what the session may charge.
function watchMandateCovers(mandate, { senderId, receiverId, amount, senderCurrency, receiverCurrency }) {
  const w = mandate.watch;
  const most = w.mode === 'once' ? w.price : w.cap;
  return String(w.viewer) === String(senderId)
    && String(w.payee) === String(receiverId)
    && cents2(amount) === cents2(w.paying)
    && cents2((w.charged || 0) + w.paying) <= cents2(most) + 1e-9
    && String(senderCurrency || '') === String(receiverCurrency || '')
    && String(senderCurrency || '') === w.currency;
}

// ── Sessions ──────────────────────────────────────────────────────────────
function createSocialPay({ User, SocialPost, currencyOf, checkPin, balanceOf = (u) => Math.max(0, Number(u && u.balance) || 0), clips = null }) {
  const SocialWatch = require('../models/SocialWatch');
  const sameId = (a, b) => String(a) === String(b);
  // The maker: the author, or the person who runs the shop that posted it.
  async function isMaker(post, viewerId) {
    if (!viewerId) return false;
    if (sameId(post.author, viewerId)) return true;
    return Boolean(await User.exists({ _id: post.author, shopOwnerId: viewerId }));
  }

  // Everything this viewer already paid for this video.
  async function paidBefore(postId, viewerId) {
    const rows = await SocialWatch.find({ post: postId, viewer: viewerId }).select('mode charged until paidAt status').lean();
    const charged = cents2(rows.reduce((t, w) => t + (w.charged || 0), 0));
    const once = rows.filter((w) => w.mode === 'once' && w.paidAt).sort((a, b) => (b.until ? new Date(b.until).getTime() : Infinity) - (a.until ? new Date(a.until).getTime() : Infinity))[0] || null;
    return { charged, once };
  }
  // May this viewer watch it right now, and why.
  async function accessFor(post, viewerId) {
    if (!isPriced(post)) return { ok: true, why: 'free' };
    if (await isMaker(post, viewerId)) return { ok: true, why: 'yours' };
    if (!viewerId) return { ok: false, why: 'sign_in' };
    if (post.pay.mode === 'once') {
      const { once } = await paidBefore(post._id, viewerId);
      if (once && (!once.until || new Date(once.until).getTime() > Date.now())) return { ok: true, why: 'bought', until: once.until || null };
      return { ok: false, why: once ? 'ended' : 'pay' };
    }
    const { charged } = await paidBefore(post._id, viewerId);
    if (post.pay.cap > 0 && charged >= cents2(post.pay.cap) - 1e-9) return { ok: true, why: 'paid_cap' };
    const open = await SocialWatch.findOne({ post: post._id, viewer: viewerId, mode: 'second', status: 'open' }).lean();
    if (open && open.seconds < open.maxSeconds) return { ok: true, why: 'watching', watchId: String(open._id) };
    return { ok: false, why: 'pay' };
  }
  // What it costs this viewer, and what their balance covers.
  async function quoteFor(post, viewer) {
    const pay = post.pay;
    const mine = viewer ? await currencyOf(viewer) : '';
    const balance = viewer ? cents2(balanceOf(viewer)) : 0;
    const sameMoney = mine === pay.currency;
    const { charged } = viewer ? await paidBefore(post._id, viewer._id) : { charged: 0 };
    const duration = Math.max(0, Math.round(post.duration || 0));
    if (pay.mode === 'once') {
      return { mode: 'once', price: pay.price, accessHours: pay.accessHours || 0, currency: pay.currency, duration,
        wallet: { balance, currency: mine, sameMoney, enough: sameMoney && balance >= pay.price } };
    }
    const capLeft = Math.max(0, cents2(pay.cap - charged));
    const whole = duration ? watchCost(duration, pay.perMinute, pay.cap) : pay.cap;
    const seconds = sameMoney ? watchSecondsFor(balance, pay.perMinute, capLeft) : 0;
    return { mode: 'second', perMinute: pay.perMinute, cap: pay.cap, currency: pay.currency, duration,
      // The whole video, for someone who has paid nothing yet; and for this
      // viewer, the most still to pay (what is left of the cap).
      wholeCost: whole, paidSoFar: charged, mostLeft: Math.min(capLeft, Math.max(0, cents2(whole - charged))),
      wallet: { balance, currency: mine, sameMoney, seconds, coversWhole: sameMoney && (duration ? seconds >= duration : balance >= capLeft) } };
  }

  // Pay what a session owes: the seconds played (within what it may charge),
  // less what is paid. One payment at a time; a crash mid-payment is
  // retried after a minute. 'paid' | 'nothing' | 'busy' | 'short' | 'failed'.
  async function settleWatch(watchId) {
    const w = await SocialWatch.findById(watchId).lean();
    if (!w || !w.approvedAt) return 'nothing';
    const owed = w.mode === 'once'
      ? cents2(w.price - (w.charged || 0))
      : cents2(watchCost(Math.min(w.seconds || 0, w.maxSeconds || 0), w.perMinute, w.cap) - (w.charged || 0));
    if (!(owed >= 0.01)) return 'nothing';
    const mine = await SocialWatch.findOneAndUpdate(
      { _id: w._id, $or: [{ paying: { $in: [0, null] } }, { payingAt: { $lt: new Date(Date.now() - 60 * 1000) } }] },
      { $set: { paying: owed, payingSeconds: w.seconds || 0, payingAt: new Date() } },
      { returnDocument: 'after', lean: true }
    );
    if (!mine) return 'busy';
    const [payer, payee, post] = await Promise.all([User.findById(w.viewer).lean(), User.findById(w.payee).lean(), SocialPost.findById(w.post).select('caption').lean()]);
    let outcome = 'failed'; let referenceId = ''; let message = '';
    if (payer && payee && money) {
      const s = Math.round(w.seconds || 0);
      const title = String((post && post.caption) || '').split('\n')[0].slice(0, 40);
      const note = w.mode === 'once' ? `Video${title ? ` · ${title}` : ''}` : `Video · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} watched${title ? ` · ${title}` : ''}`;
      try {
        const r = await fetch(`http://127.0.0.1:${money.PORT}/api/transactions/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${money.issueAuthToken(payer)}`, [WATCH_MANDATE_HEADER]: watchMandateHeader(String(w._id)), 'X-Forwarded-For': '127.0.0.1' },
          body: JSON.stringify({ senderSymbolId: payer.symbolId, receiverSymbolId: payee.symbolId, amount: owed, note, idempotencyKey: w.key || `watch-${String(w._id)}-${w.mode === 'once' ? 'once' : s}`, payMethod: 'GLOOBAL Bank', via: 'helloo' }),
        });
        const j = await r.json().catch(() => ({}));
        if (r.status === 201 || (r.status === 200 && j && j.success)) { outcome = 'paid'; referenceId = (j.transaction && j.transaction.referenceId) || j.referenceId || ''; }
        else if (r.status === 402 || /balance|insufficient/i.test(String(j && j.message))) { outcome = 'short'; message = (j && j.message) || ''; }
        else message = (j && j.message) || `HTTP ${r.status}`;
      } catch (e) { message = e.message; }
    }
    if (outcome === 'paid') {
      const set = { settledSeconds: mine.payingSeconds || 0, paying: 0, payingAt: null };
      if (w.mode === 'once') { set.paidAt = new Date(); set.until = w.until || null; }
      await SocialWatch.updateOne({ _id: w._id }, { $inc: { charged: owed }, $set: set, $push: referenceId ? { refs: referenceId } : {} });
      // Bought through someone's clip: their share (lib/filmClips.js).
      if (w.viaClip && clips && clips.payShare) await clips.payShare(w, owed).catch((e) => console.error('Clip share:', e && e.message));
      return 'paid';
    }
    await SocialWatch.updateOne({ _id: w._id }, Object.assign({ $set: Object.assign({ paying: 0, payingAt: null }, outcome === 'short' ? { short: true } : {}) }, outcome === 'failed' ? { $inc: { tries: 1 } } : {}));
    if (outcome !== 'short') console.error('Social video payment failed:', String(w._id), message);
    return outcome;
  }
  // Played seconds as reported, never more than the clock has run since it
  // started (plus a little), than the session may charge, or than the video.
  function boundSeconds(w, reported, duration) {
    const ran = Math.floor((Date.now() - new Date(w.approvedAt).getTime()) / 1000) + 5;
    let s = Math.max(w.seconds || 0, Math.floor(Number(reported) || 0));
    s = Math.min(s, ran, w.maxSeconds || 0);
    if (duration > 0) s = Math.min(s, Math.ceil(duration) + 2);
    return Math.max(0, s);
  }
  // Pay what is owed, then close. A payment that failed for a passing
  // reason (not "balance too low") leaves the session open so the sweeper
  // tries again a minute later, up to WATCH_PAY_TRIES times.
  async function closeWatch(w) {
    const r = await settleWatch(w._id);
    if (r === 'busy') return r;
    if (r === 'failed') {
      const now = await SocialWatch.findById(w._id).select('tries').lean();
      if (now && (now.tries || 0) < WATCH_PAY_TRIES) {
        await SocialWatch.updateOne({ _id: w._id }, { $set: { lastBeatAt: new Date(Date.now() - WATCH_IDLE_MS) } });
        return r;
      }
    }
    await SocialWatch.updateOne({ _id: w._id, status: 'open' }, { $set: { status: 'closed', closedAt: new Date() } });
    return r;
  }
  // Sessions the app stopped reporting on: pay and close.
  async function sweepIdle() {
    const idle = await SocialWatch.find({ mode: 'second', status: 'open', lastBeatAt: { $lt: new Date(Date.now() - WATCH_IDLE_MS) } }).limit(50).lean();
    for (const w of idle) await closeWatch(w).catch(() => {});
    return idle.length;
  }
  let sweeper = null;
  function startSweeper() { if (sweeper) return; sweeper = setInterval(() => { sweepIdle().catch(() => {}); }, 60 * 1000); sweeper.unref?.(); }

  function mount(app, { requireAuth, read, write, oid, fail, livePost }) {
    const sessionOut = (w, post) => ({
      id: String(w._id), mode: w.mode, perMinute: w.perMinute, currency: w.currency, maxSeconds: w.maxSeconds,
      seconds: w.seconds || 0, cost: w.mode === 'once' ? w.price : watchCost(Math.min(w.seconds || 0, w.maxSeconds || 0), w.perMinute, w.cap),
      charged: w.charged || 0, status: w.status, until: w.until || null, duration: (post && post.duration) || 0,
    });
    // What watching costs you, what your balance covers, and whether you
    // may watch now.
    app.get('/api/social/posts/:id/watch', read, requireAuth, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        // The person pays (and watches), also when acting as their shop.
        const me = req.socialOwner || req.authUser;
        const access = await accessFor(post, me._id);
        if (!isPriced(post)) return res.json({ success: true, pay: { mode: 'free' }, access });
        return res.json({ success: true, pay: payOut(post), quote: await quoteFor(post, me), access });
      } catch (error) { return fail(res, 'video price', error); }
    });
    // Say yes with your PIN. Per second: a session starts (nothing is paid
    // yet). Once: the one payment is made now.
    app.post('/api/social/posts/:id/watch', write, requireAuth, async (req, res) => {
      try {
        const post = await livePost(req, res);
        if (!post) return undefined;
        if (!isPriced(post)) return res.json({ success: true, access: { ok: true, why: 'free' } });
        const me = req.socialOwner || req.authUser;
        if (await isMaker(post, me._id)) return res.json({ success: true, access: { ok: true, why: 'yours' } });
        const before = await accessFor(post, me._id);
        if (before.ok) return res.json({ success: true, access: before });
        const quote = await quoteFor(post, me);
        if (!quote.wallet.sameMoney) return res.status(409).json({ success: false, code: 'video_other_money', quote, message: 'Paid videos work between people with the same money for now.' });
        if (post.pay.mode === 'once' && !quote.wallet.enough) return res.status(402).json({ success: false, code: 'video_wallet_short', quote, message: 'Your balance is less than the price. Add money, then watch.' });
        if (post.pay.mode === 'second' && quote.wallet.seconds < 1) return res.status(402).json({ success: false, code: 'video_wallet_empty', quote, message: 'Your balance is empty. Add money, then watch.' });
        // The price may have changed since the screen showed it.
        const saw = (req.body && req.body.saw) || {};
        const sawOk = post.pay.mode === 'once' ? cents2(saw.price) === cents2(post.pay.price) : cents2(saw.perMinute) === cents2(post.pay.perMinute);
        if (!sawOk) return res.status(409).json({ success: false, code: 'video_price_changed', quote, message: 'The price just changed. Look again, then watch.' });
        const pinOk = await checkPin(me, String((req.body && req.body.pin) || '')).catch(() => null);
        if (!pinOk || pinOk.ok === false) return res.status(401).json({ success: false, code: 'pin_wrong', message: (pinOk && pinOk.message) || 'That PIN is not right.' });
        const now = new Date();
        const viaClip = clips && clips.validVia ? await clips.validVia(post, req.body && req.body.viaClip) : null;
        if (post.pay.mode === 'once') {
          const hours = post.pay.accessHours || 0;
          // One key per purchase (this viewer, this video, their nth buy), so
          // two taps at once make one payment.
          const bought = await SocialWatch.countDocuments({ post: post._id, viewer: me._id, mode: 'once', paidAt: { $ne: null } });
          const key = `watch-once-${String(post._id)}-${String(me._id)}-${bought}`;
          const w = await SocialWatch.create({ post: post._id, viewer: me._id, payee: post.author, mode: 'once', price: post.pay.price, currency: post.pay.currency, approvedAt: now, lastBeatAt: now, status: 'closed', closedAt: now, key, viaClip, until: hours ? new Date(now.getTime() + hours * 3600 * 1000) : null });
          const r = await settleWatch(w._id);
          if (r !== 'paid') {
            await SocialWatch.deleteOne({ _id: w._id, charged: { $lte: 0 } });
            // The other tap of a double tap may have paid already: then it is theirs.
            const after = await accessFor(post, me._id);
            if (after.ok) return res.json({ success: true, access: after });
            return res.status(r === 'short' ? 402 : 502).json({ success: false, code: r === 'short' ? 'video_wallet_short' : 'video_pay_failed', message: r === 'short' ? 'Your balance is less than the price.' : 'The payment did not go through. Nothing was taken.' });
          }
          const done = await SocialWatch.findById(w._id).lean();
          return res.json({ success: true, access: { ok: true, why: 'bought', until: done.until || null }, watch: sessionOut(done, post) });
        }
        // Per second. One open session per viewer and video.
        for (const old of await SocialWatch.find({ post: post._id, viewer: me._id, mode: 'second', status: 'open' }).lean()) await closeWatch(old).catch(() => {});
        const capLeft = Math.max(0, cents2(post.pay.cap - (await paidBefore(post._id, me._id)).charged));
        const w = await SocialWatch.create({ post: post._id, viewer: me._id, payee: post.author, mode: 'second', perMinute: post.pay.perMinute, cap: capLeft, currency: post.pay.currency, maxSeconds: quote.wallet.seconds, approvedAt: now, lastBeatAt: now, status: 'open', viaClip });
        return res.json({ success: true, access: { ok: true, why: 'watching', watchId: String(w._id) }, watch: sessionOut(w.toObject(), post) });
      } catch (error) { return fail(res, 'watch', error); }
    });
    // While it plays (every ~15 s): the seconds played so far.
    const ownOpen = async (req, res) => {
      const id = oid(req.params.id);
      const w = id ? await SocialWatch.findOne({ _id: id, viewer: (req.socialOwner || req.authUser)._id, mode: 'second' }).lean() : null;
      if (!w) { res.status(404).json({ success: false, message: 'Not watching that.' }); return null; }
      return w;
    };
    app.post('/api/social/watch/:id/beat', write, requireAuth, async (req, res) => {
      try {
        const w = await ownOpen(req, res);
        if (!w) return undefined;
        const post = await SocialPost.findById(w.post).select('duration').lean();
        if (w.status !== 'open') return res.json({ success: true, watch: sessionOut(w, post), ended: true });
        const seconds = boundSeconds(w, req.body && req.body.seconds, post && post.duration);
        const now = await SocialWatch.findOneAndUpdate({ _id: w._id, status: 'open' }, { $set: { seconds, lastBeatAt: new Date() } }, { returnDocument: 'after', lean: true });
        // Out of balance-time (or at the cap): pay and close; the app stops.
        if (now && now.seconds >= now.maxSeconds) { await closeWatch(now); const fin = await SocialWatch.findById(w._id).lean(); return res.json({ success: true, watch: sessionOut(fin, post), ended: true }); }
        return res.json({ success: true, watch: sessionOut(now || w, post), ended: false });
      } catch (error) { return fail(res, 'watching', error); }
    });
    // Stopped (paused and left, back, or the end): the one payment.
    app.post('/api/social/watch/:id/stop', write, requireAuth, async (req, res) => {
      try {
        const w = await ownOpen(req, res);
        if (!w) return undefined;
        const post = await SocialPost.findById(w.post).select('duration').lean();
        if (w.status === 'open') {
          const seconds = boundSeconds(w, req.body && req.body.seconds, post && post.duration);
          await SocialWatch.updateOne({ _id: w._id, status: 'open' }, { $set: { seconds, lastBeatAt: new Date() } });
          const r = await closeWatch(await SocialWatch.findById(w._id).lean());
          const fin = await SocialWatch.findById(w._id).lean();
          return res.json({ success: true, result: r, watch: sessionOut(fin, post) });
        }
        return res.json({ success: true, result: 'nothing', watch: sessionOut(w, post) });
      } catch (error) { return fail(res, 'stop watching', error); }
    });
    // The maker changes the price (new viewers see the new one; what people
    // already bought stays theirs).
    app.put('/api/social/posts/:id/price', write, requireAuth, async (req, res) => {
      try {
        const id = oid(req.params.id);
        const post = id ? await SocialPost.findOne({ _id: id, author: req.authUser._id, format: 'video', removedAt: null }) : null;
        if (!post) return res.status(404).json({ success: false, message: 'That video is not yours.' });
        const cur = await currencyOf(req.authUser);
        const { pay, error } = cleanPay(req.body && req.body.pay, { currency: cur });
        if (error) return res.status(400).json({ success: false, code: 'bad_price', message: error });
        await SocialPost.updateOne({ _id: post._id }, { $set: { pay } });
        return res.json({ success: true, pay: payOut({ pay }) });
      } catch (error) { return fail(res, 'video price', error); }
    });
    startSweeper();
  }

  return { accessFor, quoteFor, settleWatch, sweepIdle, mount };
}

module.exports = {
  createSocialPay, cleanPay, payOut, isPriced, watchCost, watchSecondsFor,
  configureSocialMoney, readWatchMandate, watchMandateCovers, watchMandateHeader,
  WATCH_MANDATE_HEADER, WATCH_MAX_SECONDS, WATCH_IDLE_MS, PAY_LIMITS,
};
