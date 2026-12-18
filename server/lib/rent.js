// lib/rent.js — places rent moves for, and the one that pays by itself (0195).
//
// Routes (all signed in):
//   GET    /api/rent/places              mine, with this month's state
//   POST   /api/rent/places              add one (PIN when it pays by itself)
//   PATCH  /api/rent/places/:id          change it (PIN again for auto)
//   DELETE /api/rent/places/:id          remove it (history stays: it is in
//                                        the payments, not here)
//   POST   /api/rent/places/:id/remind   creating only: nudge who pays me
//
// Auto-settle: once an hour, every active `live` place in `auto` mode whose
// due day is today in its owner's zone, and which has not been paid this
// month, is paid through the SAME route a thumb pays through —
// POST /api/transactions/send — called over loopback with a short-lived
// mandate header in place of the PIN. The route checks the mandate against
// the place (owner, payee, amount) and the place's `mandateAt`, the PIN the
// owner gave when they switched it on. So the payment is an ordinary one:
// same ledger, same receipt, same Creator Share, same idempotency; nothing
// here moves money on its own.
//
// Short balance on the day: nothing is sent, the owner gets one note with a
// tap to pay, and the month is marked tried so the note is not repeated.
// No PayLater, no overdraft, no second try until they act.
const crypto = require('crypto');
const mongoose = require('mongoose');
const RentPlace = require('../models/RentPlace');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { accountCountryIso } = require('./accountCountry');
const { localCurrencyFor } = require('./countryCurrency');
const { formatMoneyPair } = require('./notificationText');
const rentLink = require('./rentLink');
// 0224: rent figures in notifications carry both names, like every figure
// in the app: the owner's own money by its sign ("12,000.00₹ │ GEU"); a
// nudge to somebody else by the code, since their money may differ.

const MANDATE_HEADER = 'x-gloobal-rent-mandate';
const MANDATE_TTL_MS = 2 * 60 * 1000;

let deps = null;
function configureRent(d) { deps = d; rentLink.configureRentLink(d); }

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
// What a saved payment is called in notes and notices.
const labelOf = (place) => (place && place.purpose === 'autopay' ? 'Autopay' : 'Rent');
const monthKey = (d) => `${d.y}-${String(d.m).padStart(2, '0')}`;

function cleanTz(raw) {
  const tz = String(raw || '').trim();
  if (!tz || tz.length > 64) return 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch (e) { return 'UTC'; }
}

// y/m/d of `now` in a zone.
function partsIn(now, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(now).filter((x) => x.type !== 'literal').map((x) => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day };
}

// The next due date on or after today, as y/m/d in the place's zone.
function nextDue(place, now = new Date()) {
  const t = partsIn(now, place.tz || 'UTC');
  if (t.d <= place.dueDay) return { y: t.y, m: t.m, d: place.dueDay };
  const m = t.m === 12 ? 1 : t.m + 1;
  const y = t.m === 12 ? t.y + 1 : t.y;
  return { y, m, d: place.dueDay };
}

function daysUntil(due, now = new Date(), tz = 'UTC') {
  const t = partsIn(now, tz);
  const a = Date.UTC(t.y, t.m - 1, t.d);
  const b = Date.UTC(due.y, due.m - 1, due.d);
  return Math.round((b - a) / 86400000);
}

// The first instant of a y/m in UTC, used to bound "this month's" payments.
// A month in the owner's zone starts up to 14 h either side of UTC's; a
// day's slack on both ends keeps a payment on the 1st from being counted
// against the wrong month without being clever about zones.
function monthBounds(y, m) {
  return { from: new Date(Date.UTC(y, m - 1, 1) - 86400000), to: new Date(Date.UTC(y, m, 1) + 86400000) };
}

// Which payments belong to a place.
//   A place I live: payments FROM me stamped with this place (a stamp on
//   anybody else's payment counts for nothing).
//   A place I am creating, connected: the payments its tenant made FOR this
//   place — the same stamped payments their own page counts. Buying from
//   the owner's shop is not rent.
//   A place I am creating, not connected: they pay from their own phone,
//   with their own place or none. A payment from them counts when it was
//   paid as rent (stamped), or is at least the rent and not a shop basket.
async function placeFilter(place) {
  if (place.kind === 'creating') {
    const payer = await User.findOne({ symbolId: place.counterpartySymbolId }).select('_id').lean();
    const base = { fromUserId: payer ? payer._id : null, toUserId: place.userId, status: 'success', type: 'send' };
    if (place.linkId) {
      const tenantPlace = await RentPlace.findOne({ linkId: place.linkId, kind: 'live' }).select('_id').lean();
      if (tenantPlace) return { ...base, 'metadata.rentPlaceId': String(tenantPlace._id) };
    }
    return { ...base, $or: [{ 'metadata.rentPlaceId': { $type: 'string' } }, { amount: { $gte: round2(place.amount) }, 'metadata.items': null }] };
  }
  return { 'metadata.rentPlaceId': String(place._id), fromUserId: place.userId, status: 'success', type: 'send' };
}

// Is this instant inside the month y/m, in the place's own zone? Exact:
// a payment on the 31st is October's and nobody else's.
function inMonth(at, t, tz) {
  const p = partsIn(new Date(at), tz || 'UTC');
  return p.y === t.y && p.m === t.m;
}
// What a payment was worth to the place: the figure it was checked against
// when it was made (rentAmount), else the amount on the payment.
const rentWorth = (tx) => round2(tx && tx.metadata && tx.metadata.rentAmount != null ? tx.metadata.rentAmount : tx.amount);

// This month's payments for a place, newest first, in the place's month.
// The query reaches a day either side (a zone is up to 14 h from UTC) and
// each row is then placed in its real month.
async function monthPayments(place, now = new Date()) {
  const tz = place.tz || 'UTC';
  const t = partsIn(now, tz);
  const { from, to } = monthBounds(t.y, t.m);
  const filter = await placeFilter(place);
  if (filter.fromUserId === null) return [];
  const rows = await Transaction.find({ ...filter, createdAt: { $gte: from, $lt: to } })
    .sort({ createdAt: -1 }).select('referenceId amount currency createdAt fromUserId metadata.rentShort metadata.rentAmount').lean();
  return rows.filter((r) => inMonth(r.createdAt, t, tz));
}
// The month as the place sees it: the payment that settled it, if any, and
// what part payments have come in so far when none has. A part payment
// (metadata.rentShort) never marks the month paid.
function monthStateFrom(rows) {
  const paid = rows.find((r) => !(r.metadata && r.metadata.rentShort)) || null;
  const paidSoFar = paid ? 0 : round2(rows.reduce((a, r) => a + rentWorth(r), 0));
  return { paid, paidSoFar };
}
async function monthState(place, now = new Date()) {
  return monthStateFrom(await monthPayments(place, now));
}
// This month's payment for a place, if it is paid in full.
async function paidThisMonth(place, now = new Date()) {
  return (await monthState(place, now)).paid;
}

async function placeHistory(place, limit = 24) {
  const filter = await placeFilter(place);
  if (filter.fromUserId === null) return [];
  return Transaction.find(filter)
    .sort({ createdAt: -1 }).limit(limit).select('referenceId receiptCode amount currency createdAt metadata.sourceAmount metadata.sourceCurrency metadata.rentAuto metadata.rentShort').lean();
}

async function publicPlace(place, me, now = new Date()) {
  const other = await User.findOne({ symbolId: place.counterpartySymbolId }).select('symbolId fullName countryIso nameIsMobile creatorProfile.handle').lean();
  const due = nextDue(place, now);
  const { paid, paidSoFar } = await monthState(place, now);
  const owed = await amountDue(place, now, paidSoFar);
  const t = partsIn(now, place.tz || 'UTC');
  const thisMonth = monthKey(t);
  const tried = (place.attempts || []).find((a) => a.month === thisMonth) || null;
  return {
    id: String(place._id),
    kind: place.kind,
    purpose: place.purpose === 'autopay' ? 'autopay' : 'rent',
    toCreator: place.toCreator === true,
    name: place.name,
    amount: place.amount,
    currency: place.currency,
    dueDay: place.dueDay,
    mode: place.kind === 'live' ? place.mode : null,
    remindDaysBefore: place.remindDaysBefore,
    tz: place.tz,
    active: place.active,
    mandate: Boolean(place.mandateAt),
    counterparty: other ? {
      symbolId: other.symbolId,
      name: other.creatorProfile && other.creatorProfile.handle ? String(other.creatorProfile.handle).replace(/\./g, ' ') : (other.fullName && !other.nameIsMobile ? other.fullName : 'GLOOBAL User'),
      countryIso: other.countryIso || null,
      // 0262: the shop's name, so paying an autopay by hand goes to the shop.
      handle: (other.creatorProfile && other.creatorProfile.handle) || null,
    } : { symbolId: place.counterpartySymbolId, name: 'GLOOBAL User', countryIso: null, handle: null },
    nextDue: { date: `${due.y}-${String(due.m).padStart(2, '0')}-${String(due.d).padStart(2, '0')}`, inDays: daysUntil(due, now, place.tz || 'UTC') },
    thisMonth: paid ? { paid: true, at: paid.createdAt, referenceId: paid.referenceId, amount: paid.amount } : { paid: false, tried: tried ? { at: tried.at, outcome: tried.outcome } : null, paidSoFar, left: owed.amount },
    createdAt: place.createdAt,
    ...(await linkedView(place)),
  };
}
// 0232: a connected place carries its connection and this month's bill.
async function linkedView(place) {
  if (!place.linkId) return { link: null, bill: null };
  const s = await rentLink.linkedPlaceState(place);
  return {
    link: { id: String(place.linkId), status: s && s.link ? s.link.status : 'ended', pending: Boolean(s && s.pending) },
    bill: s && s.bill ? { lines: s.bill.lines, total: s.bill.total } : null,
  };
}
// What a place still asks for this month: the bill when connected, else
// the rent — less any part payments already made this month. `total` is
// the whole figure; `amount` is what is left of it.
async function amountDue(place, now = new Date(), paidSoFar = null) {
  const sofar = paidSoFar === null ? (await monthState(place, now)).paidSoFar : paidSoFar;
  const left = (total) => Math.max(0, round2(total - sofar));
  if (!place.linkId) return { amount: left(place.amount), total: round2(place.amount), ok: true, pending: false };
  const s = await rentLink.linkedPlaceState(place);
  if (!s || !s.connected || !s.bill) return { amount: left(place.amount), total: round2(place.amount), ok: false, pending: false };
  return { amount: left(s.bill.total), total: s.bill.total, ok: true, pending: s.pending };
}

// A payment made by hand "for this place" (Pay now): may it carry the
// place's stamp, and does it settle the month? Only the place's own person
// paying the place's own payee is rent; less than what is left is a part
// payment — it is kept and counted, but the month stays unpaid and the
// meter readings stay on the bill.
async function rentStamp(placeId, senderId, receiverSymbolId, amount) {
  if (!mongoose.isValidObjectId(placeId)) return null;
  const place = await RentPlace.findById(placeId).lean();
  if (!place || place.kind !== 'live' || String(place.userId) !== String(senderId) || place.counterpartySymbolId !== receiverSymbolId) return null;
  const due = await amountDue(place);
  const worth = round2(amount);
  return { amount: worth, short: worth < round2(due.amount) };
}

function cleanPlaceInput(body, kind) {
  const name = String(body.name || '').trim().slice(0, 60);
  const counterparty = String(body.counterpartySymbolId || body.symbolId || '').trim();
  const amount = round2(body.amount);
  const dueDay = Number(body.dueDay);
  const mode = kind === 'live' && body.mode === 'auto' ? 'auto' : 'ask';
  const remind = Number.isFinite(Number(body.remindDaysBefore)) ? Math.max(0, Math.min(10, Math.round(Number(body.remindDaysBefore)))) : 2;
  const errors = [];
  if (!name) errors.push('Give the place a name.');
  if (!counterparty) errors.push(kind === 'live' ? 'Whose GLOOBAL ID do you pay?' : 'Whose GLOOBAL ID pays you?');
  if (!(amount > 0) || amount > 1e8) errors.push('The rent must be more than zero.');
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 28) errors.push('Pick a day from the 1st to the 28th, so every month has it.');
  return { name, counterparty, amount, dueDay, mode, remind, tz: cleanTz(body.tz), errors };
}

// ── The mandate ──────────────────────────────────────────────────────────
function signMandate(placeId, at) {
  return crypto.createHmac('sha256', deps.AUTH_TOKEN_SECRET).update(`rent:${placeId}:${at}`).digest('base64url');
}
function makeMandateHeader(placeId) {
  const at = Date.now();
  return `${placeId}.${at}.${signMandate(placeId, at)}`;
}
// Called by the send route. Answers the place when the header is a valid,
// fresh mandate for a place that pays by itself; null for an ordinary
// request; throws a message for a forged or stale one.
async function readRentMandate(req) {
  const raw = req.headers[MANDATE_HEADER];
  if (!raw) return null;
  const [placeId, at, sig] = String(raw).split('.');
  if (!placeId || !at || !sig || !mongoose.isValidObjectId(placeId)) throw new Error('bad rent mandate');
  const want = Buffer.from(signMandate(placeId, at));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw new Error('bad rent mandate');
  if (Math.abs(Date.now() - Number(at)) > MANDATE_TTL_MS) throw new Error('stale rent mandate');
  const place = await RentPlace.findById(placeId).lean();
  if (!place || !place.active || place.kind !== 'live' || place.mode !== 'auto' || !place.mandateAt) throw new Error('no standing instruction for this place');
  // A connected place pays the bill of the terms both accepted, and never
  // while a change of terms is waiting for the tenant.
  const due = await amountDue(place);
  if (!due.ok || due.pending) throw new Error('no standing instruction for this place');
  if (!(due.amount > 0)) throw new Error('nothing left to pay for this place');
  place.mandateAmount = due.amount;
  return place;
}
// The send route calls this once sender, receiver and amount are known.
function mandateCovers(place, { senderId, receiverSymbolId, amount }) {
  return String(place.userId) === String(senderId)
    && place.counterpartySymbolId === receiverSymbolId
    && round2(amount) === round2(place.mandateAmount === undefined ? place.amount : place.mandateAmount);
}

// ── Auto-settle ──────────────────────────────────────────────────────────
async function settleOne(place, now = new Date(), figure = place.amount) {
  const owner = await User.findById(place.userId).lean();
  if (!owner) return 'no-owner';
  const t = partsIn(now, place.tz || 'UTC');
  const month = monthKey(t);
  const token = deps.issueAuthToken(owner);
  // The figure is the PAYER's money, in the place's currency (which is the
  // payer's own, set when the place was made). It used to go as the legacy
  // `amount`, which the send route reads in the RECEIVER's currency: ₹15,000
  // rent to someone abroad would have left as 15,000 of their currency
  // (audit F1, 3 Dec 2026). Saying so with amountBasis 'source' makes the
  // route charge exactly this figure and convert it for the receiver; naming
  // sourceCurrency makes it refuse, rather than guess, if the payer's
  // currency has changed since the place was made.
  const body = {
    senderSymbolId: owner.symbolId,
    receiverSymbolId: place.counterpartySymbolId,
    amountBasis: 'source',
    sourceAmount: figure,
    sourceCurrency: place.currency,
    note: `${labelOf(place)} · ${place.name}`.slice(0, 140),
    idempotencyKey: `rent-${place._id}-${month}`,
    rentPlaceId: String(place._id),
    rentAuto: true,
    // 0262: an autopay to a shop is paid to its shop side.
    toCreator: place.toCreator === true ? true : undefined,
  };
  let outcome = 'error'; let referenceId = null; let message = '';
  try {
    const r = await fetch(`http://127.0.0.1:${deps.PORT}/api/transactions/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, [MANDATE_HEADER]: makeMandateHeader(String(place._id)), 'X-Forwarded-For': '127.0.0.1' },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 201 || (r.status === 200 && j && j.success)) { outcome = 'paid'; referenceId = (j.transaction && j.transaction.referenceId) || j.referenceId || null; }
    else if (r.status === 402 || /balance|insufficient/i.test(String(j && j.message))) { outcome = 'short'; message = (j && j.message) || ''; }
    else { outcome = 'failed'; message = (j && j.message) || `HTTP ${r.status}`; }
  } catch (e) {
    outcome = 'failed'; message = e.message;
  }
  await RentPlace.updateOne({ _id: place._id }, { $push: { attempts: { month, at: now, outcome, referenceId } } });
  const fmt = (n) => { try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: place.currency }).format(n); } catch (e) { return `${place.currency} ${n}`; } };
  if (outcome === 'paid') {
    await Notification.create({ userId: owner._id, type: 'payment', title: `${labelOf(place)} paid · ${place.name}`, message: `${fmt(figure)} sent by itself, as you set. Receipt ${referenceId || ''}.`.trim(), metadata: { rentPlaceId: String(place._id), referenceId } }).catch(() => {});
  } else if (outcome === 'short') {
    await Notification.create({ userId: owner._id, type: 'payment', title: `${labelOf(place)} not sent · ${place.name}`, message: `GLOOBAL Bank was short of ${fmt(figure)} today, so nothing was sent. Add money and tap to pay.`, metadata: { rentPlaceId: String(place._id), rentShort: true } }).catch(() => {});
  } else {
    await Notification.create({ userId: owner._id, type: 'payment', title: `${labelOf(place)} not sent · ${place.name}`, message: `We couldn't send it by itself today${message ? ` (${message})` : ''}. Tap to pay.`, metadata: { rentPlaceId: String(place._id), rentFailed: true } }).catch(() => {});
    console.error('rent auto-settle failed:', String(place._id), message);
  }
  return outcome;
}

// Every place due today in its own zone, not yet paid and not yet tried
// this month. Reminders too: `remindDaysBefore` days ahead, once.
async function runRentAutoSettle(now = new Date()) {
  const places = await RentPlace.find({ kind: 'live', active: true }).lean();
  const done = [];
  for (const place of places) {
    // 0232: a connected place asks for its bill; one whose connection is
    // not (or no longer) in force asks for nothing; a change of terms that
    // waits for the tenant turns paying-by-itself into a reminder.
    const owed = await amountDue(place, now);
    if (!owed.ok) continue;
    const figure = owed.amount;
    const auto = place.mode === 'auto' && place.mandateAt && !owed.pending;
    const t = partsIn(now, place.tz || 'UTC');
    const month = monthKey(t);
    const due = nextDue(place, now);
    const inDays = daysUntil(due, now, place.tz || 'UTC');
    const paid = await paidThisMonth(place, now);
    // Reminder, ahead of the day, for both modes.
    if (!paid && place.remindDaysBefore > 0 && inDays === place.remindDaysBefore && !(place.reminders || []).some((r) => r.month === month && r.kind === 'ahead')) {
      const owner = await User.findById(place.userId).select('_id').lean();
      if (owner) {
        await Notification.create({ userId: owner._id, type: 'payment', title: `${labelOf(place)} in ${inDays} day${inDays === 1 ? '' : 's'} · ${place.name}`, message: auto ? `${formatMoneyPair(figure, place.currency)} will be sent by itself on the ${place.dueDay}. Keep it in GLOOBAL Bank.` : `${formatMoneyPair(figure, place.currency)} is due on the ${place.dueDay}. Tap to pay.`, metadata: { rentPlaceId: String(place._id) } }).catch(() => {});
        await RentPlace.updateOne({ _id: place._id }, { $push: { reminders: { month, at: now, kind: 'ahead' } } });
      }
    }
    // On the due day — or, if the server slept through it, on the first day
    // after it that it is awake this month: late beats never. A place set
    // up (or told to pay by itself) after this month's due day waits for
    // next month; whatever happened this month was settled without it.
    if (t.d < place.dueDay || paid || !(figure > 0)) continue;
    if (t.d > place.dueDay) {
      const since = partsIn(new Date((auto && place.mandateAt) || place.createdAt || now), place.tz || 'UTC');
      const before = since.y < t.y || (since.y === t.y && (since.m < t.m || (since.m === t.m && since.d <= place.dueDay)));
      if (!before) continue;
    }
    const late = t.d > place.dueDay;
    if ((place.attempts || []).some((a) => a.month === month)) continue;
    if (auto) {
      done.push([String(place._id), await settleOne(place, now, figure)]);
    } else if (!(place.reminders || []).some((r) => r.month === month && r.kind === 'day')) {
      const owner = await User.findById(place.userId).select('_id').lean();
      if (owner) await Notification.create({ userId: owner._id, type: 'payment', title: `${late ? `${labelOf(place)} is due` : `${labelOf(place)} due today`} · ${place.name}`, message: `${formatMoneyPair(figure, place.currency)}${owed.pending ? ' · the new terms wait for you, so it did not pay by itself' : ''}. Tap to pay.`, metadata: { rentPlaceId: String(place._id) } }).catch(() => {});
      await RentPlace.updateOne({ _id: place._id }, { $push: { reminders: { month, at: now, kind: 'day' } } });
    }
  }
  return done;
}

// ── Routes ───────────────────────────────────────────────────────────────
function registerRentRoutes(app, { requireAuth, writeLimit, lookupLimit, verifyPin }) {
  rentLink.registerRentLinkRoutes(app, { requireAuth, writeLimit, lookupLimit });
  const own = async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) { res.status(404).json({ success: false, message: 'No such place.' }); return null; }
    const place = await RentPlace.findOne({ _id: req.params.id, userId: req.authUser._id });
    if (!place) { res.status(404).json({ success: false, message: 'No such place.' }); return null; }
    return place;
  };

  app.get('/api/rent/places', lookupLimit, requireAuth, async (req, res) => {
    try {
      // The Rent screen keeps places; the Autopay screen (?purpose=all)
      // keeps every saved payment, places and autopays alike.
      const which = req.query.purpose === 'all' ? {} : { purpose: { $ne: 'autopay' } };
      const rows = await RentPlace.find({ userId: req.authUser._id, ...which }).sort({ createdAt: 1 }).lean();
      const places = [];
      for (const p of rows) places.push(await publicPlace(p, req.authUser));
      return res.json({ success: true, places });
    } catch (error) {
      console.error('rent places error:', error);
      return res.status(500).json({ success: false, message: 'Could not load your places just now.' });
    }
  });

  app.get('/api/rent/places/:id', lookupLimit, requireAuth, async (req, res) => {
    try {
      const place = await own(req, res); if (!place) return undefined;
      const history = await placeHistory(place);
      return res.json({ success: true, place: await publicPlace(place, req.authUser), history: history.map((h) => ({ referenceId: h.referenceId, receiptCode: h.receiptCode || null, amount: h.amount, currency: h.currency, at: h.createdAt, auto: Boolean(h.metadata && h.metadata.rentAuto), part: Boolean(h.metadata && h.metadata.rentShort) })) });
    } catch (error) {
      console.error('rent place error:', error);
      return res.status(500).json({ success: false, message: 'Could not load this place just now.' });
    }
  });

  app.post('/api/rent/places', writeLimit, requireAuth, async (req, res) => {
    try {
      const kind = req.body && req.body.kind === 'creating' ? 'creating' : 'live';
      const c = cleanPlaceInput(req.body || {}, kind);
      if (c.errors.length) return res.status(400).json({ success: false, message: c.errors[0] });
      if (c.counterparty === req.authUser.symbolId) return res.status(400).json({ success: false, message: 'That is your own GLOOBAL ID.' });
      const other = await User.findOne({ symbolId: c.counterparty }).select('_id creatorProfile.handle').lean();
      if (!other) return res.status(404).json({ success: false, message: 'No GLOOBAL account has that ID.' });
      // 0262: an autopay is a payment I make (never one I expect), and it
      // goes to a shop's shop side only when that account has a shop.
      const purpose = kind === 'live' && req.body && req.body.purpose === 'autopay' ? 'autopay' : 'rent';
      const toCreator = purpose === 'autopay' && req.body.toCreator === true && Boolean(other.creatorProfile && other.creatorProfile.handle);
      const count = await RentPlace.countDocuments({ userId: req.authUser._id, active: true });
      if (count >= 20) return res.status(409).json({ success: false, message: 'Twenty places is the most one account keeps.' });
      let mandateAt = null;
      if (kind === 'live' && c.mode === 'auto') {
        const ok = await verifyPin(req.authUser, req.body.pin);
        if (!ok.verified) return res.status(ok.status || 401).json({ success: false, message: ok.message || 'Enter your PIN to let this place pay by itself.' });
        mandateAt = new Date();
      }
      const currency = (await localCurrencyFor(accountCountryIso(req.authUser))) || 'INR';
      const place = await RentPlace.create({ userId: req.authUser._id, kind, name: c.name, counterpartySymbolId: c.counterparty, amount: c.amount, currency, dueDay: c.dueDay, mode: c.mode, remindDaysBefore: c.remind, tz: c.tz, mandateAt, purpose, toCreator });
      return res.status(201).json({ success: true, place: await publicPlace(place, req.authUser) });
    } catch (error) {
      console.error('rent place create error:', error);
      return res.status(500).json({ success: false, message: 'Could not save this place just now.' });
    }
  });

  app.patch('/api/rent/places/:id', writeLimit, requireAuth, async (req, res) => {
    try {
      const place = await own(req, res); if (!place) return undefined;
      const b = { ...(req.body || {}) };
      // 0232: a connected place's rent, day and person come from the terms
      // both accepted; only its name, reminders and paying-by-itself are
      // its own.
      if (place.linkId) { delete b.amount; delete b.dueDay; delete b.counterpartySymbolId; delete b.symbolId; }
      if (place.linkId && b.mode === 'auto') {
        const due = await amountDue(place);
        if (!due.ok) return res.status(409).json({ success: false, message: 'This connection has ended.' });
        if (due.pending) return res.status(409).json({ success: false, message: 'Accept or answer the new terms first.' });
      }
      const c = cleanPlaceInput({ ...place.toObject(), counterpartySymbolId: place.counterpartySymbolId, ...b, mode: b.mode === undefined ? place.mode : b.mode, tz: b.tz === undefined ? place.tz : b.tz }, place.kind);
      if (c.errors.length) return res.status(400).json({ success: false, message: c.errors[0] });
      // The instruction changed: amount, day, payee or switching auto on
      // — the PIN is asked again.
      const instructionChanged = c.amount !== place.amount || c.dueDay !== place.dueDay || c.counterparty !== place.counterpartySymbolId;
      const turningAuto = place.kind === 'live' && c.mode === 'auto' && (place.mode !== 'auto' || instructionChanged || !place.mandateAt);
      if (turningAuto) {
        const ok = await verifyPin(req.authUser, b.pin);
        if (!ok.verified) return res.status(ok.status || 401).json({ success: false, message: ok.message || 'Enter your PIN to let this place pay by itself.' });
        place.mandateAt = new Date();
      } else if (c.mode !== 'auto' || instructionChanged) {
        place.mandateAt = c.mode === 'auto' ? place.mandateAt : null;
        if (instructionChanged) place.mandateAt = null;
      }
      if (c.counterparty !== place.counterpartySymbolId) {
        const other = await User.findOne({ symbolId: c.counterparty }).select('_id').lean();
        if (!other) return res.status(404).json({ success: false, message: 'No GLOOBAL account has that ID.' });
      }
      place.name = c.name; place.counterpartySymbolId = c.counterparty; place.amount = c.amount; place.dueDay = c.dueDay;
      place.mode = place.kind === 'live' ? c.mode : 'ask'; place.remindDaysBefore = c.remind; place.tz = c.tz;
      if (typeof b.active === 'boolean') place.active = b.active;
      await place.save();
      return res.json({ success: true, place: await publicPlace(place, req.authUser) });
    } catch (error) {
      console.error('rent place update error:', error);
      return res.status(500).json({ success: false, message: 'Could not change this place just now.' });
    }
  });

  app.delete('/api/rent/places/:id', writeLimit, requireAuth, async (req, res) => {
    try {
      const place = await own(req, res); if (!place) return undefined;
      if (place.linkId && place.active) return res.status(409).json({ success: false, message: 'End the connection first, from the place\'s page.' });
      await RentPlace.deleteOne({ _id: place._id });
      return res.json({ success: true });
    } catch (error) {
      console.error('rent place delete error:', error);
      return res.status(500).json({ success: false, message: 'Could not remove this place just now.' });
    }
  });

  // A place I am creating: one nudge a month to whoever pays me.
  app.post('/api/rent/places/:id/remind', writeLimit, requireAuth, async (req, res) => {
    try {
      const place = await own(req, res); if (!place) return undefined;
      if (place.kind !== 'creating') return res.status(400).json({ success: false, message: 'Only a place you are creating can remind.' });
      const t = partsIn(new Date(), place.tz || 'UTC');
      const month = monthKey(t);
      if ((place.reminders || []).some((r) => r.month === month && r.kind === 'nudge')) return res.status(429).json({ success: false, message: 'You already reminded them this month.' });
      const other = await User.findOne({ symbolId: place.counterpartySymbolId }).select('_id').lean();
      if (!other) return res.status(404).json({ success: false, message: 'No GLOOBAL account has that ID.' });
      const me = req.authUser;
      const myName = me.creatorProfile && me.creatorProfile.handle ? String(me.creatorProfile.handle).replace(/\./g, ' ') : (me.fullName && !me.nameIsMobile ? me.fullName : 'Your landlord');
      await Notification.create({ userId: other._id, type: 'payment', title: `Rent for ${place.name}`, message: `${myName} is expecting ${formatMoneyPair(place.amount, place.currency, { own: false })} on the ${place.dueDay}. Pay to ${me.symbolId}.`, metadata: { rentNudge: true, toSymbolId: me.symbolId, amount: place.amount } }).catch(() => {});
      await RentPlace.updateOne({ _id: place._id }, { $push: { reminders: { month, at: new Date(), kind: 'nudge' } } });
      return res.json({ success: true });
    } catch (error) {
      console.error('rent remind error:', error);
      return res.status(500).json({ success: false, message: 'Could not send a reminder just now.' });
    }
  });
}

function startRentAutoSettle() {
  // One copy of the server runs it (lib/leader.js).
  const tick = () => (require('./leader').isLeader() ? runRentAutoSettle().catch((e) => console.error('rent auto-settle error:', e)) : null);
  setTimeout(tick, 15000).unref();
  setInterval(tick, 60 * 60 * 1000).unref();
}

module.exports = { settleOne, amountDue, rentStamp, monthStateFrom, inMonth, monthBounds, partsIn, configureRent, registerRentRoutes, readRentMandate, mandateCovers, runRentAutoSettle, startRentAutoSettle, nextDue, daysUntil, MANDATE_HEADER };
