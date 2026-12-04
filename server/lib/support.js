// server/lib/support.js
//
// ── HELP & SUPPORT, BOTH SIDES (0216) ────────────────────────────────────
//
// A person or a shop asks from Help & Support in the app; it lands on the
// Support desk on the staff site; the team answers, or passes it to Finance,
// Risk or the founder; the answer reaches them in the app, as a notice and
// a push. Team notes on a conversation are never shown to the person.
//
// What each role sees of the person asking:
//   Support  their name, country, how long they've been here, and the
//            payments around the question — never their balance or their
//            full phone number. Support cannot change an account.
//   Finance, Risk, Admin  the same plus balance and the full number.
//   Finance and Risk see only what was passed to them.

const crypto = require('crypto');
const { recentPayments, paymentFor, namesFor, currencyOfAccount } = require('./staffTools');

const OPEN_LIMIT = 3;
const TEXT_MAX = 1000;
const TOPIC_WORDS = { payment: 'A payment', bank: 'GLOOBAL Bank', essentials: 'My Essentials', shop: 'My shop', account: 'My account', other: 'Something else' };
const ASK_LANGS = { en: 'English', hi: 'Hindi', hl: 'Hinglish', ta: 'Tamil', bn: 'Bengali', te: 'Telugu', mr: 'Marathi', gu: 'Gujarati', kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi', ur: 'Urdu', ar: 'Arabic', es: 'Spanish', fr: 'French', pt: 'Portuguese', de: 'German', id: 'Indonesian', ru: 'Russian', zh: 'Chinese', ja: 'Japanese', ko: 'Korean' };
const ROLE_WORDS = { finance: 'Finance', risk: 'Risk', admin: 'the founder' };
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const clean = (t) => String(t || '').replace(/\s+\n/g, '\n').trim().slice(0, TEXT_MAX);
const maskPhone = (p) => { const d = String(p || ''); return d.length > 6 ? `${d.slice(0, d.length - 8)}•••• ••${d.slice(-2)}` : '••••'; };

function createSupport({ User, Transaction, Complaint, SupportConversation, Notification, pushService, pruneNotifications, requireAuth, writeLimit, lookupLimit, staff }) {
  const newRef = async () => {
    for (let i = 0; i < 6; i += 1) {
      const ref = `H-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      if (!(await SupportConversation.exists({ ref }))) return ref;
    }
    return `H-${Date.now().toString(36).toUpperCase()}`;
  };
  // The payment a chat is about, from the person's side (0218).
  async function paymentOf(c) {
    if (!c.transactionId) return null;
    const t = await Transaction.findById(c.transactionId).select('fromUserId toUserId amount currency status referenceId metadata.senderCurrency metadata.debitAmount metadata.destinationAmount metadata.destinationCurrency metadata.cashback createdAt').lean();
    if (!t) return null;
    const names = await namesFor(User, [String(t.fromUserId) === String(c.userId) ? t.toUserId : t.fromUserId]);
    return paymentFor(t, c.userId, names);
  }
  // Alerts on the staff site's devices (0218): a new chat to Support (and
  // the founder), an answer to whoever has the chat, a pass to that desk.
  async function alertStaff(target, c, title, body, exceptUserId) {
    try {
      if (!pushService.isPushEnabled()) return;
      const ids = Array.isArray(target) && target.length && typeof target[0] === 'string' && ['admin', 'support', 'finance', 'risk', 'tech'].includes(target[0])
        ? await staff.teamUserIds(target) : target;
      const payload = { v: 1, kind: 'staff', title, body: String(body || '').slice(0, 160), url: `/#ticket/${String(c._id)}`, tag: `gloobal-staff-${c.ref}`, timestamp: Date.now() };
      for (const id of ids || []) {
        if (exceptUserId && String(id) === String(exceptUserId)) continue;
        await pushService.sendPushToUser(id, payload, { category: 'transactional', app: 'staff' });
      }
    } catch (e) { console.error('staff alert failed:', e.message); }
  }
  // What the person sees: their own words and the team's replies, never notes.
  const forCustomer = (c, payment) => ({
    payment: payment || null,
    id: String(c._id), ref: c.ref, topic: c.topic, topicWords: TOPIC_WORDS[c.topic], side: c.side, status: c.status,
    createdAt: c.createdAt, lastActivityAt: c.lastActivityAt, unread: c.customerUnread || 0,
    messages: (c.messages || []).filter((m) => !m.internal).map((m) => ({ from: m.from, name: m.from === 'staff' ? `${m.authorName || 'GLOOBAL'}, GLOOBAL Support` : m.from === 'system' ? 'GLOOBAL' : 'You', text: m.text, at: m.at })),
  });
  const summary = (c, viewer) => {
    // The preview is the last thing a person said, never the automatic line
    // or a team note.
    const visible = (c.messages || []).filter((m) => m.from !== 'system' && !m.internal);
    const last = visible[visible.length - 1];
    return { id: String(c._id), ref: c.ref, topic: c.topic, topicWords: TOPIC_WORDS[c.topic], side: c.side, status: c.status, passedTo: c.passedTo, lastActivityAt: c.lastActivityAt, createdAt: c.createdAt, unread: c.customerUnread || 0, preview: last ? String(last.text).slice(0, 140) : '', lastFrom: last ? last.from : null };
  };
  async function tellCustomer(c, text) {
    try {
      const title = 'GLOOBAL Support replied';
      const row = await Notification.create({ userId: c.userId, type: 'system', title, message: String(text).slice(0, 500), metadata: { event: 'support_reply', conversationId: String(c._id), ref: c.ref } });
      await pruneNotifications(c.userId);
      if (pushService.isPushEnabled()) {
        await pushService.sendPushToUser(c.userId, { v: 1, category: 'transactional', type: 'system', notificationId: String(row._id), supportId: String(c._id), title, body: String(text).slice(0, 200), url: '/', tag: `gloobal-support-${c.ref}`, timestamp: Date.now() }, { category: 'transactional', app: 'gloobal' });
      }
    } catch (e) { console.error('support notify failed:', e.message); }
  }

  function mount(app) {
    // ── the person's side ──
    app.get('/api/support/conversations', lookupLimit, requireAuth, async (req, res) => {
      try {
        const rows = await SupportConversation.find({ userId: req.authUser._id }).sort({ lastActivityAt: -1 }).limit(30).lean();
        return res.json({ success: true, conversations: rows.map((c) => summary(c, 'customer')), unread: rows.reduce((a, c) => a + (c.customerUnread || 0), 0) });
      } catch (error) {
        console.error('support list error:', error);
        return res.status(500).json({ success: false, message: 'Could not load your chats just now.' });
      }
    });
    // Their last payments, to pick the one a question is about (0218).
    app.get('/api/support/payments', lookupLimit, requireAuth, async (req, res) => {
      try { return res.json({ success: true, payments: await recentPayments(User, Transaction, req.authUser._id, 10) }); } catch (error) {
        console.error('support payments error:', error);
        return res.status(500).json({ success: false, message: 'Could not load your payments just now.' });
      }
    });
    app.post('/api/support/conversations', writeLimit, requireAuth, async (req, res) => {
      try {
        const text = clean(req.body && req.body.text);
        const topic = SupportConversation.TOPICS.includes(req.body && req.body.topic) ? req.body.topic : 'other';
        const side = req.body && req.body.side === 'shop' ? 'shop' : 'person';
        const via = req.body && req.body.via === 'ask' ? 'ask' : '';
        const askLang = String((req.body && req.body.askLang) || '');
        if (text.length < 2) return res.status(400).json({ success: false, message: 'Tell us a little about it first.' });
        const open = await SupportConversation.countDocuments({ userId: req.authUser._id, status: { $ne: 'done' } });
        if (open >= OPEN_LIMIT) return res.status(409).json({ success: false, code: 'too_many_open', message: `You already have ${open} chats open. Add to one of those, and we'll answer there.` });
        // A payment it is about: only one of their own.
        let transactionId = null;
        const tid = String((req.body && req.body.transactionId) || '');
        if (tid) {
          const t = /^[a-f0-9]{24}$/i.test(tid) ? await Transaction.findOne({ _id: tid, type: 'send', $or: [{ fromUserId: req.authUser._id }, { toUserId: req.authUser._id }] }).select('_id').lean() : null;
          if (!t) return res.status(400).json({ success: false, message: 'That payment is not one of yours.' });
          transactionId = t._id;
        }
        const now = new Date();
        const c = await SupportConversation.create({
          ref: await newRef(), userId: req.authUser._id, side, topic, status: 'new', lastActivityAt: now, transactionId,
          messages: [
            { from: 'customer', authorId: req.authUser._id, text, at: now },
            { from: 'system', text: 'Thanks — a person from GLOOBAL will answer here. You will also get a notice when they do.', at: new Date(now.getTime() + 1) },
            // Started from Ask GLOOBAL (0223): the desk sees where it came
            // from and the language it was asked in, so the reply can match.
            ...(via === 'ask' ? [{ from: 'system', text: `Started from Ask GLOOBAL${ASK_LANGS[askLang] ? ` — asked in ${ASK_LANGS[askLang]}` : ''}.`, internal: true, at: new Date(now.getTime() + 2) }] : []),
          ],
        });
        const pay = await paymentOf(c);
        alertStaff(['support', 'admin'], c, `New: ${TOPIC_WORDS[topic]}${side === 'shop' ? ' (shop)' : ''}`, text);
        return res.status(201).json({ success: true, conversation: forCustomer(c.toObject(), pay) });
      } catch (error) {
        console.error('support create error:', error);
        return res.status(500).json({ success: false, message: 'Could not send that just now.' });
      }
    });
    app.get('/api/support/conversations/:id', lookupLimit, requireAuth, async (req, res) => {
      try {
        const c = await SupportConversation.findOneAndUpdate({ _id: req.params.id, userId: req.authUser._id }, { $set: { customerUnread: 0 } }, { returnDocument: 'after' }).lean().catch(() => null);
        if (!c) return res.status(404).json({ success: false, message: 'That chat is not yours.' });
        return res.json({ success: true, conversation: forCustomer(c, await paymentOf(c)) });
      } catch (error) {
        return res.status(500).json({ success: false, message: 'Could not open that chat just now.' });
      }
    });
    app.post('/api/support/conversations/:id/messages', writeLimit, requireAuth, async (req, res) => {
      try {
        const text = clean(req.body && req.body.text);
        if (text.length < 1) return res.status(400).json({ success: false, message: 'Write something first.' });
        const c = await SupportConversation.findOne({ _id: req.params.id, userId: req.authUser._id }).catch(() => null);
        if (!c) return res.status(404).json({ success: false, message: 'That chat is not yours.' });
        c.messages.push({ from: 'customer', authorId: req.authUser._id, text });
        // Answering a chat the team was waiting on, or one they closed,
        // brings it back to the desk.
        if (c.status === 'waiting' || c.status === 'done') { c.status = c.assignedTo ? 'open' : 'new'; c.closedAt = null; }
        c.lastActivityAt = new Date();
        await c.save();
        // Whoever has the chat hears about it; nobody yet, then Support.
        const who = c.assignedTo ? [c.assignedTo] : ['support', 'admin'];
        alertStaff(who, c, `${TOPIC_WORDS[c.topic]}: they answered`, text);
        if (c.passedTo) alertStaff([c.passedTo], c, `${TOPIC_WORDS[c.topic]}: they answered`, text, c.assignedTo);
        return res.json({ success: true, conversation: forCustomer(c.toObject(), await paymentOf(c)) });
      } catch (error) {
        console.error('support message error:', error);
        return res.status(500).json({ success: false, message: 'Could not send that just now.' });
      }
    });

    // ── the Support desk (staff site) ──
    const DESK = ['admin', 'support', 'finance', 'risk'];
    // Finance and Risk see only what was passed to them; Support and Admin see all.
    const scope = (role) => (role === 'finance' || role === 'risk' ? { passedTo: role } : {});
    const tabFilter = (tab, me) => ({
      new: { status: 'new' },
      mine: { assignedTo: me, status: { $in: ['open', 'new'] } },
      open: { status: 'open' },
      waiting: { status: 'waiting' },
      done: { status: 'done' },
      passed: { passedTo: { $ne: null }, status: { $ne: 'done' } },
    }[tab] || { status: 'new' });

    app.get('/api/admin/support', lookupLimit, staff.requireStaff(DESK, 'view.support'), async (req, res) => {
      try {
        const me = req.staff._id, role = req.staffRole;
        const tab = String(req.query.tab || (role === 'finance' || role === 'risk' ? 'passed' : 'new'));
        const base = scope(role);
        const tabs = ['new', 'mine', 'open', 'waiting', 'done', 'passed'];
        const counts = {};
        for (const t of tabs) counts[t] = await SupportConversation.countDocuments({ ...base, ...tabFilter(t, me) });
        const rows = await SupportConversation.find({ ...base, ...tabFilter(tab, me) }).sort(tab === 'done' ? { lastActivityAt: -1 } : { lastActivityAt: 1 }).limit(100).lean();
        const people = new Map((await User.find({ _id: { $in: rows.map((r) => r.userId) } }).select('fullName creatorProfile.handle').lean()).map((u) => [String(u._id), u]));
        // Today: how fast the first reply came, and how many were answered.
        const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
        const firsts = await SupportConversation.find({ ...base, firstReplyAt: { $gte: dayStart } }).select('createdAt firstReplyAt').lean();
        const firstMinutes = firsts.length ? Math.round(firsts.reduce((a, c) => a + (c.firstReplyAt - c.createdAt), 0) / firsts.length / 60000) : null;
        const lateAfterMs = 60 * 60 * 1000;
        return res.json({
          success: true, tab, role, counts,
          stats: { firstReplyMinutes: firstMinutes, answeredToday: firsts.length },
          conversations: rows.map((c) => {
            const u = people.get(String(c.userId)) || {};
            const s = summary(c, 'staff');
            const waitingSince = c.status === 'new' ? c.createdAt : null;
            return { ...s, who: c.side === 'shop' ? ((u.creatorProfile && u.creatorProfile.handle) || u.fullName || 'A shop') : (u.fullName || 'Someone'), mine: String(c.assignedTo || '') === String(me), late: Boolean(waitingSince && Date.now() - new Date(waitingSince) > lateAfterMs) };
          }),
        });
      } catch (error) {
        console.error('desk list error:', error);
        return res.status(500).json({ success: false, message: 'Could not load the desk just now.' });
      }
    });

    async function deskConversation(req, res) {
      const c = await SupportConversation.findOne({ _id: req.params.id, ...scope(req.staffRole) }).catch(() => null);
      if (!c) { res.status(404).json({ success: false, message: 'Not on your desk.' }); return null; }
      return c;
    }
    async function context(c, role) {
      const u = await User.findById(c.userId).select('fullName symbolId mobileNumber countryIso createdAt balance creatorProfile.handle').lean();
      const seesMoney = role !== 'support';
      const payment = await paymentOf(c);
      // An open complaint on that same payment, if there is one.
      const complaint = payment && Complaint ? await Complaint.findOne({ transactionId: c.transactionId }).select('ref status').lean() : null;
      return {
        symbolId: (u && u.symbolId) || '',
        name: (u && u.fullName) || 'Someone', shop: (u && u.creatorProfile && u.creatorProfile.handle) || null,
        country: (u && u.countryIso) || '', since: u && u.createdAt,
        phone: seesMoney ? (u && u.mobileNumber) || '' : maskPhone(u && u.mobileNumber),
        balance: seesMoney && u ? round2(u.balance) : null,
        currency: await currencyOfAccount(u),
        recentPayments: await recentPayments(User, Transaction, c.userId, 5),
        payment: payment ? { ...payment, complaint: complaint ? { ref: complaint.ref, status: complaint.status } : null } : null,
        hidden: seesMoney ? [] : ['balance', 'full phone number'],
      };
    }
    const forStaff = async (c, role) => ({ ...summary(c, 'staff'), assignedTo: c.assignedTo ? String(c.assignedTo) : null, messages: c.messages.map((m) => ({ from: m.from, name: m.from === 'customer' ? '' : m.authorName, text: m.text, internal: m.internal, at: m.at })), customer: await context(c, role) });

    app.get('/api/admin/support/:id', lookupLimit, staff.requireStaff(DESK, 'view.support.conversation'), async (req, res) => {
      try { const c = await deskConversation(req, res); if (!c) return undefined; return res.json({ success: true, conversation: await forStaff(c.toObject(), req.staffRole) }); } catch (error) {
        console.error('desk open error:', error);
        return res.status(500).json({ success: false, message: 'Could not open that just now.' });
      }
    });
    const first = (name) => String(name || '').split(' ')[0].slice(0, 40);
    app.post('/api/admin/support/:id/reply', writeLimit, staff.requireStaff(DESK, 'support.reply'), async (req, res) => {
      try {
        const c = await deskConversation(req, res); if (!c) return undefined;
        const text = clean(req.body && req.body.text);
        if (!text) return res.status(400).json({ success: false, message: 'Write the reply first.' });
        const now = new Date();
        c.messages.push({ from: 'staff', authorId: req.staff._id, authorName: first(req.staff.fullName), text, at: now });
        if (!c.assignedTo) c.assignedTo = req.staff._id;
        if (!c.firstReplyAt) c.firstReplyAt = now;
        c.status = req.body && req.body.waiting ? 'waiting' : 'open';
        c.customerUnread = (c.customerUnread || 0) + 1;
        c.lastActivityAt = now;
        await c.save();
        tellCustomer(c, text);
        staff.audit(req, req.staff._id, 'support.reply', 'success', `${c.ref}: replied`, { ref: c.ref });
        return res.json({ success: true, conversation: await forStaff(c.toObject(), req.staffRole) });
      } catch (error) {
        console.error('desk reply error:', error);
        return res.status(500).json({ success: false, message: 'Could not send that just now.' });
      }
    });
    app.post('/api/admin/support/:id/note', writeLimit, staff.requireStaff(DESK, 'support.note'), async (req, res) => {
      try {
        const c = await deskConversation(req, res); if (!c) return undefined;
        const text = clean(req.body && req.body.text);
        if (!text) return res.status(400).json({ success: false, message: 'Write the note first.' });
        c.messages.push({ from: 'staff', authorId: req.staff._id, authorName: first(req.staff.fullName), text, internal: true });
        await c.save();
        return res.json({ success: true, conversation: await forStaff(c.toObject(), req.staffRole) });
      } catch (error) {
        return res.status(500).json({ success: false, message: 'Could not save that note just now.' });
      }
    });
    app.post('/api/admin/support/:id/status', writeLimit, staff.requireStaff(DESK, 'support.status'), async (req, res) => {
      try {
        const c = await deskConversation(req, res); if (!c) return undefined;
        const status = String((req.body && req.body.status) || '');
        if (!['open', 'waiting', 'done'].includes(status)) return res.status(400).json({ success: false, message: 'Open, waiting or done.' });
        c.status = status;
        if (status === 'done') { c.closedAt = new Date(); c.passedTo = null; }
        if (!c.assignedTo) c.assignedTo = req.staff._id;
        c.messages.push({ from: 'system', text: status === 'done' ? `Marked done by ${first(req.staff.fullName)}.` : status === 'waiting' ? 'Waiting on them.' : 'Opened again.', internal: true });
        c.lastActivityAt = new Date();
        await c.save();
        staff.audit(req, req.staff._id, 'support.status', 'success', `${c.ref}: ${status}`, { ref: c.ref });
        return res.json({ success: true, conversation: await forStaff(c.toObject(), req.staffRole) });
      } catch (error) {
        return res.status(500).json({ success: false, message: 'Could not change that just now.' });
      }
    });
    app.post('/api/admin/support/:id/pass', writeLimit, staff.requireStaff(DESK, 'support.pass'), async (req, res) => {
      try {
        const c = await deskConversation(req, res); if (!c) return undefined;
        const to = String((req.body && req.body.to) || '');
        if (!ROLE_WORDS[to]) return res.status(400).json({ success: false, message: 'Finance, Risk or the founder.' });
        const why = clean(req.body && req.body.note);
        c.passedTo = to;
        alertStaff([to], c, `Passed to you: ${TOPIC_WORDS[c.topic]}`, why || (c.messages.filter((m) => m.from === 'customer').slice(-1)[0] || {}).text, req.staff._id);
        if (c.status === 'new' || c.status === 'done') c.status = 'open';
        c.messages.push({ from: 'system', text: `Passed to ${ROLE_WORDS[to]} by ${first(req.staff.fullName)}${why ? `: ${why}` : '.'}`, internal: true });
        c.lastActivityAt = new Date();
        await c.save();
        staff.audit(req, req.staff._id, 'support.pass', 'success', `${c.ref}: to ${to}`, { ref: c.ref, to });
        return res.json({ success: true, conversation: await forStaff(c.toObject(), req.staffRole) });
      } catch (error) {
        return res.status(500).json({ success: false, message: 'Could not pass that on just now.' });
      }
    });
  }

  return { mount };
}

module.exports = { createSupport, TOPIC_WORDS };
