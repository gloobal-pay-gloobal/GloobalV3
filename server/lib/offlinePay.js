// Paying with no internet — signed notes (18 Dec 2026).
//
// The founder: GLOOBAL should work even where there is no signal, at least
// for the daily things. How it works, with both phones offline:
//
//   1. While online, a person sets money aside in an OFFLINE POCKET on their
//      phone (₹200 by default, up to RBI's offline limit). It is an ordinary
//      payment, with their PIN, into GLOOBAL's "Offline Pockets" account — so
//      nothing they spend online can ever touch it — and GLOOBAL gives the
//      phone a CERTIFICATE it signs: "this phone may spend up to ₹200
//      offline", naming the phone's own public key.
//   2. The phone has its own signing key (WebCrypto, P-256). The private half
//      never leaves the phone.
//   3. To pay a shop offline, the phone writes a NOTE — ₹40, to this shop,
//      note number 1 — signs it, and shows certificate + note as one QR.
//   4. The shop's phone checks both signatures with no internet: GLOOBAL's on
//      the certificate (GLOOBAL's public key is kept on every phone) and the
//      payer's phone's on the note. Good: "Received ₹40, settles when online".
//   5. Whichever phone gets internet first brings the note in. GLOOBAL pays
//      the shop out of the pocket — an ordinary payment from Offline Pockets,
//      approved by the signed note (a standing instruction, like rent and ad
//      payments; lib/ads.js). Each note number counts once.
//
// The one thing no offline system can stop in the moment: a TAMPERED phone
// paying two shops with the same ₹200. GLOOBAL's answer is its identity
// rule — one person, one verified ID. When the notes come in and add up to
// more than the pocket, the shop is still paid, from the payer's own
// balance, and that person's offline pockets are switched off.
//
// Off unless OFFLINE_PAY=on: real money waits for the partner bank and RBI's
// offline framework (small amounts, ₹500 a payment, ₹2,000 at a time).
const crypto = require('crypto');
const mongoose = require('mongoose');

const CURRENCY = 'INR';
const POCKET_DEFAULT = 200;
const POCKET_MAX = 2000;      // RBI: total offline at any time
const NOTE_MAX = 500;          // RBI: one offline payment
const POCKET_DAYS = 30;
const MANDATE_HEADER = 'x-gloobal-offline-mandate';
const MANDATE_TTL_MS = 2 * 60 * 1000;
const STUCK_MS = 60 * 1000;
const QR_PREFIX = 'GLOOBAL-OFFLINE:';
const SYMBOLS = ['−', '+', '×', '=', '○', '□', '●', '■'];

class OfflineError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const fail = (status, code, message) => new OfflineError(status, code, message);
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const cents = (v) => Math.round(Number(v) * 100) / 100;
const sameId = (a, b) => String(a) === String(b);
const enabled = () => String(process.env.OFFLINE_PAY || '').toLowerCase() === 'on';

// ── Keys ──────────────────────────────────────────────────────────────────
// The phone's key id: a hash of its public key.
const kidOf = (jwk) => b64u(crypto.createHash('sha256').update(`${jwk.x}.${jwk.y}`).digest()).slice(0, 16);
function goodPhoneKey(jwk) {
  return jwk && jwk.kty === 'EC' && jwk.crv === 'P-256' && /^[A-Za-z0-9_-]{43}$/.test(String(jwk.x || '')) && /^[A-Za-z0-9_-]{43}$/.test(String(jwk.y || '')) && !jwk.d;
}
const publicKeyOf = (jwk) => crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, format: 'jwk' });
// P-256 signatures as WebCrypto makes them: r||s, 64 bytes.
const verify = (pub, text, sig) => { try { return crypto.verify('SHA256', Buffer.from(text), { key: pub, dsaEncoding: 'ieee-p1363' }, unb64u(sig)); } catch (e) { return false; } };

// GLOOBAL's own offline key: made once, kept sealed in the database (like the
// sign-in key; models/SigningKey.js, use 'offline').
function createOfflineKey({ SigningKey, secret }) {
  const sealKey = crypto.createHmac('sha256', String(secret)).update('gloobal-offline-key-v1').digest();
  const seal = (text) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', sealKey, iv); const body = Buffer.concat([c.update(text, 'utf8'), c.final()]); return [iv, c.getAuthTag(), body].map(b64u).join('.'); };
  const unseal = (s) => { const [iv, tag, body] = String(s).split('.').map(unb64u); const d = crypto.createDecipheriv('aes-256-gcm', sealKey, iv); d.setAuthTag(tag); return Buffer.concat([d.update(body), d.final()]).toString('utf8'); };
  const fromPem = (pem) => {
    const privateKey = crypto.createPrivateKey(pem);
    const j = crypto.createPublicKey(privateKey).export({ format: 'jwk' });
    const jwk = { kty: 'EC', crv: 'P-256', x: j.x, y: j.y };
    return { privateKey, publicKey: crypto.createPublicKey(privateKey), jwk, kid: kidOf(jwk) };
  };
  let ready = null;
  async function readable() {
    for (const k of (await SigningKey.find({ use: 'offline' }).sort({ createdAt: 1 }).limit(20).lean()) || []) {
      try { return fromPem(unseal(k.sealed)); } catch (e) { /* sealed under another secret */ }
    }
    return null;
  }
  async function load() {
    const found = await readable();
    if (found) return found;
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    const key = fromPem(pem);
    try { await SigningKey.create({ kid: `off-${key.kid}`, use: 'offline', alg: 'ES256', sealed: seal(pem) }); } catch (e) { /* another copy made one */ }
    return (await readable()) || key;
  }
  const get = () => { if (!ready) ready = load().catch((e) => { ready = null; throw e; }); return ready; };
  return {
    get,
    async sign(text) { const k = await get(); return b64u(crypto.sign('SHA256', Buffer.from(text), { key: k.privateKey, dsaEncoding: 'ieee-p1363' })); },
    async publicJwk() { const k = await get(); return Object.assign({ kid: k.kid }, k.jwk); },
  };
}

// ── Reading a note's QR (the same checks the shop's phone makes) ─────────
// → { cert, note, certText, noteText } or throws.
function readOfflineQr(text, gloobalPub) {
  const t = String(text || '').trim();
  if (!t.startsWith(QR_PREFIX)) throw fail(400, 'not_offline', 'This is not a GLOOBAL offline payment.');
  const [certText, noteText] = t.slice(QR_PREFIX.length).split('~');
  const [cb, cs] = String(certText || '').split('.');
  const [nb, ns] = String(noteText || '').split('.');
  if (!cb || !cs || !nb || !ns) throw fail(400, 'bad_note', 'This offline payment is damaged.');
  if (!verify(gloobalPub, cb, cs)) throw fail(400, 'bad_certificate', 'This pocket was not given by GLOOBAL.');
  let cert; let note;
  try { cert = JSON.parse(unb64u(cb).toString('utf8')); note = JSON.parse(unb64u(nb).toString('utf8')); } catch (e) { throw fail(400, 'bad_note', 'This offline payment is damaged.'); }
  const phoneKey = Array.isArray(cert.d) ? { kty: 'EC', crv: 'P-256', x: cert.d[0], y: cert.d[1] } : null;
  if (!goodPhoneKey(phoneKey)) throw fail(400, 'bad_certificate', 'This pocket was not given by GLOOBAL.');
  cert.k = kidOf(phoneKey);
  if (!verify(publicKeyOf(phoneKey), nb, ns)) throw fail(400, 'bad_signature', 'This payment was not signed by the payer\'s phone.');
  if (note.p !== cert.p) throw fail(400, 'bad_note', 'This payment does not belong to that pocket.');
  if (!(Number.isInteger(note.n) && note.n >= 1)) throw fail(400, 'bad_note', 'This payment has no number.');
  if (!(cents(note.a) >= 0.01 && cents(note.a) <= NOTE_MAX && cents(note.a) <= cents(cert.a))) throw fail(400, 'bad_amount', 'This payment\'s amount is not allowed offline.');
  if (!(Number(note.m) <= Number(cert.e))) throw fail(400, 'expired', 'This pocket had run out when the payment was made.');
  return { cert, note, certText, noteText };
}

function createOfflinePay({
  User, OfflinePocket, OfflineNote, SystemAccount, SigningKey,
  secret, checkHelper = () => false, rateLimit = () => (req, res, next) => next(), windowMs = 5 * 60 * 1000,
  currencyOf = async () => CURRENCY, notify = null,
  // One ordinary payment through the send route (POST /api/transactions/send),
  // made over loopback. → { ok, referenceId, short, message }.
  pay = null, now = () => Date.now(),
}) {
  const key = createOfflineKey({ SigningKey, secret });
  const mandateKey = crypto.createHmac('sha256', String(secret)).update('gloobal-offline-mandate-v1').digest();
  const signMandate = (what, at) => b64u(crypto.createHmac('sha256', mandateKey).update(`${what}.${at}`).digest());
  const mandateFor = (what) => { const at = now(); return `${what}.${at}.${signMandate(what, at)}`; };

  // ── The Offline Pockets account ─────────────────────────────────────────
  let escrowWait = null;
  function escrow() {
    if (!escrowWait) {
      escrowWait = (async () => {
        const found = await SystemAccount.findOne({ key: 'offline-pockets' }).lean();
        if (found) { const u = await User.findById(found.userId).lean(); if (u) return u; }
        // A GLOOBAL ID nobody has, shares nothing (it only holds people's money).
        let symbolId = '';
        for (let i = 0; i < 20 && !symbolId; i++) {
          const s = Array.from(crypto.randomBytes(12)).map((b) => SYMBOLS[b % 8]).join('');
          if (!(await User.findOne({ symbolId: s }).lean())) symbolId = s;
        }
        const u = await User.create({ fullName: 'GLOOBAL Offline Pockets', symbolId, countryIso: 'IN', mobileNumber: null, balance: 0, cashbackRate: 0, hoomanShareRate: 0 });
        try { await SystemAccount.create({ key: 'offline-pockets', userId: u._id }); } catch (e) {
          // Another copy made it first: use theirs.
          const theirs = await SystemAccount.findOne({ key: 'offline-pockets' }).lean();
          if (theirs) return User.findById(theirs.userId).lean();
        }
        return u.toObject ? u.toObject() : u;
      })().catch((e) => { escrowWait = null; throw e; });
    }
    return escrowWait;
  }

  // ── The pocket ──────────────────────────────────────────────────────────
  const pocketOut = (p) => p && { id: String(p._id), amount: p.amount, spent: cents(p.spent), left: cents(p.amount - p.spent - (p.returned || 0)), currency: p.currency, status: p.status, cert: p.status === 'active' ? p.cert : '', kid: p.deviceKid, expiresAt: p.expiresAt };
  async function state(user) {
    const pocket = await OfflinePocket.findOne({ userId: user._id, status: 'active' }).lean();
    const blocked = Boolean(await OfflinePocket.findOne({ userId: user._id, status: 'blocked' }).lean());
    return { enabled: enabled(), currency: CURRENCY, terms: { default: POCKET_DEFAULT, max: POCKET_MAX, noteMax: NOTE_MAX, days: POCKET_DAYS }, pocket: pocketOut(pocket), blocked, gloobalKey: await key.publicJwk() };
  }

  async function fund(user, body) {
    if (!enabled()) throw fail(409, 'not_yet', 'Paying offline is coming soon.');
    if ((await currencyOf(user)) !== CURRENCY) throw fail(409, 'not_here', 'Paying offline is in India first.');
    if (await OfflinePocket.findOne({ userId: user._id, status: 'blocked' }).lean()) throw fail(403, 'offline_off', 'Paying offline is switched off on this account. Contact GLOOBAL from Help & Support.');
    if (await OfflinePocket.findOne({ userId: user._id, status: 'active' }).lean()) throw fail(409, 'has_pocket', 'You already have an offline pocket on a phone. Empty it first.');
    const amount = cents(body && body.amount != null ? body.amount : POCKET_DEFAULT);
    if (!(amount >= 1 && amount <= POCKET_MAX)) throw fail(400, 'bad_amount', `Set aside ₹1 to ₹${POCKET_MAX}.`);
    const jwk = body && body.deviceKey;
    if (!goodPhoneKey(jwk)) throw fail(400, 'bad_key', 'This phone could not make its key.');
    const holder = await escrow();
    const id = new mongoose.Types.ObjectId();
    // The money moves first, with the person's PIN, through the send route.
    const r = await pay({ from: user, to: holder, amount, pin: String((body && body.pin) || ''), note: 'Set aside to pay offline', key: `offline-fund-${id}` });
    if (!r.ok) throw fail(r.status || 402, r.code || 'not_paid', r.message || 'Could not set the money aside.');
    const t = now();
    const expiresAt = t + POCKET_DAYS * 24 * 60 * 60 * 1000;
    const kid = kidOf(jwk);
    // Kept short: it travels in a QR with every payment. p pocket, u payer's
    // name, a amount, d the phone's public key (x, y), e when it runs out.
    const certBody = b64u(JSON.stringify({ p: String(id), u: String(user.fullName || 'GLOOBAL user').slice(0, 40), a: amount, d: [jwk.x, jwk.y], e: expiresAt }));
    const cert = `${certBody}.${await key.sign(certBody)}`;
    const pocket = await OfflinePocket.create({ _id: id, userId: user._id, currency: CURRENCY, amount, spent: 0, returned: 0, deviceKey: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, deviceKid: kid, cert, status: 'active', fundRef: r.referenceId || '', expiresAt: new Date(expiresAt) });
    return { pocket: pocketOut(pocket.toObject ? pocket.toObject() : pocket), gloobalKey: await key.publicJwk() };
  }

  // Emptying it: what is left goes back to the person's balance. Their phone
  // brings in its own offline payments first, so nothing honest is left out;
  // a note that arrives later is paid from their balance.
  async function close(user, body) {
    const active = await OfflinePocket.findOne({ userId: user._id, status: 'active' }).lean();
    if (!active) throw fail(404, 'no_pocket', 'There is no offline pocket to empty.');
    // Only from the phone that holds it: that phone brings its own offline
    // payments in first, so none is left out.
    if (String((body && body.kid) || '') !== active.deviceKid) throw fail(409, 'other_phone', 'Empty it from the phone that has the pocket.');
    const pocket = await OfflinePocket.findOneAndUpdate({ _id: active._id, status: 'active' }, { $set: { status: 'closed', closedAt: new Date(now()) } }, { returnDocument: 'after' });
    if (!pocket) throw fail(404, 'no_pocket', 'There is no offline pocket to empty.');
    // Notes still being paid finish first.
    for (const n of (await OfflineNote.find({ pocketId: pocket._id, status: { $in: ['queued', 'failed'] } }).lean()) || []) await settle(n).catch(() => {});
    const fresh = await OfflinePocket.findOne({ _id: pocket._id }).lean();
    const left = cents(fresh.amount - fresh.spent - (fresh.returned || 0));
    if (left >= 0.01) {
      const took = await OfflinePocket.findOneAndUpdate(
        { _id: pocket._id, $expr: { $lte: [{ $add: ['$spent', '$returned', left] }, { $add: ['$amount', 0.001] }] } },
        { $inc: { returned: left } },
        { returnDocument: 'after' }
      );
      if (took) {
        const holder = await escrow();
        const r = await pay({ from: holder, to: user, amount: left, mandate: mandateFor(`r:${pocket._id}:${Math.round(left * 100)}`), note: 'Offline pocket emptied', key: `offline-return-${pocket._id}` });
        if (!r.ok) {
          await OfflinePocket.updateOne({ _id: pocket._id }, { $inc: { returned: -left }, $set: { status: 'active', closedAt: null } });
          throw fail(503, 'try_again', 'Could not move it back just now. Try again in a moment.');
        }
        await OfflinePocket.updateOne({ _id: pocket._id }, { $set: { returnRef: r.referenceId || '' } });
      }
    }
    return { returned: left > 0 ? left : 0 };
  }

  // ── Notes coming in ─────────────────────────────────────────────────────
  async function bringIn(byUser, texts) {
    if (!Array.isArray(texts) || !texts.length) throw fail(400, 'no_notes', 'No offline payments sent.');
    const gloobalPub = (await key.get()).publicKey;
    const out = [];
    for (const text of texts.slice(0, 50)) {
      try {
        const { cert, note } = readOfflineQr(text, gloobalPub);
        const pocket = await OfflinePocket.findOne({ _id: cert.p }).lean();
        // The certificate must be the one GLOOBAL gave this pocket, for this phone.
        if (!pocket || pocket.deviceKid !== cert.k) throw fail(400, 'bad_certificate', 'This pocket is not known to GLOOBAL.');
        const to = await User.findOne({ symbolId: String(note.t || '') }).lean();
        if (!to) throw fail(400, 'unknown_shop', 'The account this was paid to does not exist.');
        if (sameId(to._id, pocket.userId)) throw fail(400, 'to_self', 'A payment to yourself.');
        let row = await OfflineNote.findOne({ pocketId: pocket._id, n: note.n }).lean();
        if (!row) {
          try {
            row = (await OfflineNote.create({ pocketId: pocket._id, n: note.n, payerId: pocket.userId, toUserId: to._id, toSymbolId: to.symbolId, amount: cents(note.a), currency: pocket.currency, madeAt: new Date(Number(note.m)), raw: String(text).slice(0, 4000), status: 'queued', paidFrom: '', broughtBy: byUser._id }));
            row = row.toObject ? row.toObject() : row;
          } catch (e) {
            row = await OfflineNote.findOne({ pocketId: pocket._id, n: note.n }).lean();
            if (!row) throw e;
          }
        } else if (row.raw !== String(text).slice(0, 4000)) {
          // The same number, a different payment: the phone was tampered with.
          await OfflinePocket.updateOne({ _id: pocket._id }, { $set: { status: 'blocked' } });
          throw fail(409, 'reused_number', 'This payment number was already used for a different payment.');
        }
        const done = ['queued', 'failed'].includes(row.status) || (row.status === 'paying' && new Date(row.updatedAt).getTime() < now() - STUCK_MS) ? await settle(row) : row;
        out.push({ pocket: String(pocket._id), n: note.n, amount: cents(note.a), to: to.symbolId, status: done.status, paidFrom: done.paidFrom || '' });
      } catch (e) {
        if (!(e instanceof OfflineError)) throw e;
        out.push({ error: e.code, message: e.message });
      }
    }
    return { results: out };
  }

  async function settle(row) {
    const mine = await OfflineNote.findOneAndUpdate(
      { _id: row._id, $or: [{ status: { $in: ['queued', 'failed'] } }, { status: 'paying', updatedAt: { $lt: new Date(now() - STUCK_MS) } }] },
      { $set: { status: 'paying' }, $inc: { tries: 1 } },
      { returnDocument: 'after' }
    );
    if (!mine) return OfflineNote.findOne({ _id: row._id }).lean();
    const note = mine.toObject ? mine.toObject() : mine;
    const [payer, to, holder] = await Promise.all([User.findById(note.payerId).lean(), User.findById(note.toUserId).lean(), escrow()]);
    // Out of the pocket, if it still has room...
    let from = 'pocket';
    if (!note.paidFrom || note.paidFrom === 'pocket') {
      const reserved = note.paidFrom === 'pocket' ? true : Boolean(await OfflinePocket.findOneAndUpdate(
        { _id: note.pocketId, $expr: { $lte: [{ $add: ['$spent', '$returned', note.amount] }, { $add: ['$amount', 0.001] }] } },
        { $inc: { spent: note.amount } },
        { returnDocument: 'after' }
      ));
      if (!reserved) from = 'balance';
    } else from = note.paidFrom;
    await OfflineNote.updateOne({ _id: note._id }, { $set: { paidFrom: from } });
    // ...otherwise the pocket was over-spent (a tampered phone): the shop is
    // still paid, from the payer's own balance, and their offline is switched off.
    if (from === 'balance') await OfflinePocket.updateOne({ _id: note.pocketId }, { $set: { status: 'blocked' } });
    const sender = from === 'pocket' ? holder : payer;
    const r = await pay({ from: sender, to, amount: note.amount, mandate: mandateFor(`n:${note._id}`), note: `Paid offline by ${(payer && payer.fullName) || 'GLOOBAL user'}`, key: `offline-note-${note._id}` });
    if (r.ok) {
      await OfflineNote.updateOne({ _id: note._id }, { $set: { status: from === 'pocket' ? 'paid' : 'over', referenceId: r.referenceId || '' } });
    } else if (from === 'balance' && r.short) {
      await OfflineNote.updateOne({ _id: note._id }, { $set: { status: 'owed' } });
      if (notify) notify(note.payerId, { title: 'Offline payment owed', body: `₹${note.amount} you paid offline is owed to ${to ? to.fullName : 'a shop'}. Add money to settle it.` });
    } else {
      // Not paid: give the pocket its room back and try again next time.
      if (from === 'pocket') await OfflinePocket.updateOne({ _id: note.pocketId }, { $inc: { spent: -note.amount } });
      await OfflineNote.updateOne({ _id: note._id }, { $set: { status: 'failed', paidFrom: '' } });
    }
    return OfflineNote.findOne({ _id: note._id }).lean();
  }

  // ── For the send route: is this payment what a note (or an emptying) allows?
  async function readMandate(req) {
    const raw = req.headers[MANDATE_HEADER];
    if (!raw) return null;
    const [kind, id, extra, at, sig] = String(raw).split(/[.:]/);
    const what = kind === 'r' ? `r:${id}:${extra}` : `n:${id}`;
    const parts = kind === 'r' ? [kind, id, extra, at, sig] : [kind, id, extra, at];
    const atV = kind === 'r' ? at : extra; const sigV = kind === 'r' ? sig : at;
    if (!parts.every(Boolean) || !mongoose.isValidObjectId(id)) throw new Error('bad offline instruction');
    const want = Buffer.from(signMandate(what, atV)); const got = Buffer.from(String(sigV));
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw new Error('bad offline instruction');
    if (Math.abs(now() - Number(atV)) > MANDATE_TTL_MS) throw new Error('stale offline instruction');
    if (kind === 'n') {
      const note = await OfflineNote.findOne({ _id: id }).lean();
      if (!note || note.status !== 'paying') throw new Error('no offline payment waiting');
      return { kind: 'note', note, escrowId: (await escrow())._id };
    }
    const pocket = await OfflinePocket.findOne({ _id: id }).lean();
    if (!pocket || pocket.status !== 'closed') throw new Error('no offline pocket being emptied');
    return { kind: 'return', pocket, amount: cents(Number(extra) / 100), escrowId: (await escrow())._id };
  }
  function mandateCovers(m, { senderId, receiverId, amount, senderCurrency, receiverCurrency }) {
    if (!m || String(senderCurrency || '') !== CURRENCY || String(receiverCurrency || '') !== CURRENCY) return false;
    if (m.kind === 'note') {
      const fromOk = m.note.paidFrom === 'balance' ? sameId(senderId, m.note.payerId) : sameId(senderId, m.escrowId);
      return fromOk && sameId(receiverId, m.note.toUserId) && cents(amount) === cents(m.note.amount);
    }
    return sameId(senderId, m.escrowId) && sameId(receiverId, m.pocket.userId) && cents(amount) === cents(m.amount) && cents(m.amount) <= cents(m.pocket.returned || 0);
  }

  async function history(user) {
    const [sent, got] = await Promise.all([
      OfflineNote.find({ payerId: user._id }).sort({ createdAt: -1 }).limit(50).lean(),
      OfflineNote.find({ toUserId: user._id }).sort({ createdAt: -1 }).limit(50).lean(),
    ]);
    const row = (n) => ({ pocket: String(n.pocketId), n: n.n, amount: n.amount, currency: n.currency, to: n.toSymbolId, madeAt: n.madeAt, status: n.status, paidFrom: n.paidFrom });
    return { sent: sent.map(row), received: got.map(row) };
  }

  // ── Express ─────────────────────────────────────────────────────────────
  const send = (res, e) => {
    if (e instanceof OfflineError) return res.status(e.status).json({ success: false, code: e.code, message: e.message });
    console.error('Offline pay error:', e);
    return res.status(500).json({ success: false, message: 'Something went wrong. Try again.' });
  };
  function mount(app, requireAuth) {
    const limit = rateLimit({ name: 'offline', max: 60, windowMs });
    const notHelper = (req, res, next) => (req.actingHelperId ? res.status(403).json({ success: false, code: 'not_while_helping', message: 'Only the person themselves can do this.' }) : next());
    app.get('/api/offline/key', async (req, res) => {
      try { res.set('Cache-Control', 'public, max-age=3600'); return res.json({ success: true, key: await key.publicJwk() }); } catch (e) { return send(res, e); }
    });
    app.get('/api/offline/pocket', limit, requireAuth, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await state(req.authUser))); } catch (e) { return send(res, e); }
    });
    app.post('/api/offline/pocket', limit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await fund(req.authUser, req.body || {}))); } catch (e) { return send(res, e); }
    });
    app.post('/api/offline/pocket/close', limit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await close(req.authUser, req.body || {}))); } catch (e) { return send(res, e); }
    });
    app.post('/api/offline/notes', limit, requireAuth, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await bringIn(req.authUser, (req.body || {}).notes))); } catch (e) { return send(res, e); }
    });
    app.get('/api/offline/history', limit, requireAuth, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await history(req.authUser))); } catch (e) { return send(res, e); }
    });
  }

  return { state, fund, close, bringIn, settle, readMandate, mandateCovers, history, escrow, mount, key, mandateFor };
}

// The ordinary payment, over loopback, as rent and ads pay (lib/ads.js).
function loopbackPay({ PORT, issueAuthToken }) {
  return async ({ from, to, amount, pin, mandate, note, key }) => {
    try {
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${issueAuthToken(from)}`, 'X-Forwarded-For': '127.0.0.1' };
      if (mandate) headers[MANDATE_HEADER] = mandate;
      const r = await fetch(`http://127.0.0.1:${PORT}/api/transactions/send`, {
        method: 'POST', headers,
        body: JSON.stringify(Object.assign({ senderSymbolId: from.symbolId, receiverSymbolId: to.symbolId, amount, note: String(note || '').slice(0, 140), idempotencyKey: key, payMethod: 'GLOOBAL Bank' }, pin ? { pin } : {})),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 201 || (r.status === 200 && j && j.success)) return { ok: true, referenceId: (j.transaction && j.transaction.referenceId) || j.referenceId || '' };
      const short = r.status === 402 || /balance|insufficient/i.test(String(j && j.message));
      return { ok: false, short, status: r.status, code: j && j.code, message: (j && j.message) || `HTTP ${r.status}` };
    } catch (e) { return { ok: false, message: e.message }; }
  };
}

module.exports = { createOfflinePay, readOfflineQr, loopbackPay, kidOf, goodPhoneKey, MANDATE_HEADER, QR_PREFIX, POCKET_DEFAULT, POCKET_MAX, NOTE_MAX, OfflineError };
