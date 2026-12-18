// Apps that message people on Helloo — GLOOBAL Tools, step 2.
//
// The founder's rule: email lets apps reach you because it is nearly free,
// so they flood it. On Helloo an app reaches a person only because that
// person said yes, and an app that wants their attention for an offer pays
// them for it.
//
//   - Two switches per app, both OFF unless the person turns them on (on the
//     Allow screen, in GLOOBAL's "Apps you signed in to", or in Helloo):
//       needed  receipts, alerts, replies to something they did
//       offers  promotions; each one pays the reader a fixed price
//   - Needed messages: the app's own server sends them
//     (POST /api/tools/v1/messages, with its client ID and secret), to the
//     person's ID in the app. It never learns their number.
//   - Offers: money, so the app's maker approves each one in GLOOBAL with
//     their PIN and a budget. It is an Ads & Earn standing instruction
//     (AdCampaign with toolClient): delivered only to people who allowed
//     offers, as many as the budget pays for, and each reader is paid by
//     the ordinary Ads & Earn route (lib/ads.js) — GLOOBAL keeps none of it.
//   - One tap stops an app; a report stops it for that person, and enough
//     reports stop the app's messages for everyone.
const NEEDED_PER_DAY = 30;           // needed messages one app may send one person a day
const REPORTS_STOP = 5;              // people reporting before an app's messages stop
const OFFER_SECONDS = 5;             // read for this long to be paid
const OFFER_PRICE = { INR: 0.5 };    // per reader, like a boosted post
const OFFER_BUDGET_MIN = 10;
const OFFER_BUDGET_MAX = 100000;
const GLOOBAL_SYMBOLS = ['−', '+', '×', '=', '○', '□', '●', '■'];

class ToolMessageError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => new ToolMessageError(status, code, message);
const cleanText = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
function cleanLink(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  try { const u = new URL(v); if (u.protocol !== 'https:' || u.username || u.password) throw new Error('no'); return u.toString(); }
  catch (e) { throw fail(400, 'bad_link', 'A link must start with https://'); }
}
const hostOf = (raw) => { try { return new URL(String(raw)).host; } catch (e) { return ''; } };
const sameId = (a, b) => String(a) === String(b);
// The person an app names: their ID in the app, as GLOOBAL symbols or as
// the digits (sub) — never anything else.
function symbolsFromTo(to) {
  const v = String(to || '').trim();
  if (/^[0-7]{20}$/.test(v)) return [...v].map((d) => GLOOBAL_SYMBOLS[Number(d)]).join('');
  if (/^[−+×=○□●■]{20}$/u.test(v)) return v;
  return '';
}

function createToolMessages({
  ToolApp, ToolGrant, ToolSubject, ToolMessage, AdCampaign, AdView, User,
  checkPin = async () => false, currencyOf = async () => 'INR', hostProblem = async () => null,
  notify = null, emit = null, rateLimit = () => (req, res, next) => next(), windowMs = 5 * 60 * 1000,
  now = () => Date.now(), hashSecret,
}) {
  const tellPhone = (userId, payload) => { if (notify) Promise.resolve(notify(userId, Object.assign({ type: 'helloo_app_message' }, payload))).catch(() => {}); };
  const tellLive = (userId, clientId) => { try { if (emit) emit(userId, { type: 'app_message', clientId }); } catch (e) { /* not online */ } };
  const settingsOf = (g) => ({ needed: Boolean(g && g.messages && g.messages.needed), offers: Boolean(g && g.messages && g.messages.offers) });

  // ── The person's switches ──────────────────────────────────────────────
  async function setSettings(userId, clientId, body) {
    const grant = await ToolGrant.findOne({ userId, clientId: String(clientId || '') }).lean();
    if (!grant) throw fail(404, 'not_connected', 'You are not signed in to this app with GLOOBAL.');
    const set = {};
    if (body && body.needed !== undefined) set['messages.needed'] = Boolean(body.needed);
    if (body && body.offers !== undefined) set['messages.offers'] = Boolean(body.offers);
    if (Object.keys(set).length) await ToolGrant.updateOne({ userId, clientId: grant.clientId }, { $set: set });
    return settingsOf(await ToolGrant.findOne({ userId, clientId: grant.clientId }).lean());
  }

  // ── An app sends a needed message (its own server, with its secret) ────
  async function appFrom(basic) {
    const clientId = String((basic && basic.id) || '');
    const app = clientId ? await ToolApp.findOne({ clientId }).lean() : null;
    const given = String((basic && basic.secret) || '');
    if (!app || app.status !== 'active' || app.publicClient || !app.secretHash || !given || hashSecret(given) !== app.secretHash) throw fail(401, 'invalid_client', 'Send with your app\'s client ID and secret (a page-only app can\'t send messages).');
    return app;
  }
  async function sendNeeded(app, body) {
    if (app.messagingStopped) throw fail(403, 'messaging_stopped', 'Messages from this app were stopped after people reported them.');
    const symbols = symbolsFromTo(body && body.to);
    if (!symbols) throw fail(400, 'bad_to', '"to" must be the person\'s ID in your app: the 20 digits (sub) or 20 GLOOBAL symbols.');
    const subject = await ToolSubject.findOne({ clientId: app.clientId, symbols }).lean();
    if (!subject) throw fail(404, 'unknown_person', 'Nobody with that ID has signed in to your app.');
    const grant = await ToolGrant.findOne({ userId: subject.userId, clientId: app.clientId }).lean();
    if (!grant || !settingsOf(grant).needed) throw fail(403, 'not_allowed', 'This person has not allowed messages from your app.');
    const title = cleanText(body.title, 80);
    if (!title) throw fail(400, 'bad_title', 'A message needs a title (up to 80 letters).');
    const text = cleanText(body.body, 1000);
    const link = cleanLink(body.link);
    const since = new Date(now() - 24 * 60 * 60 * 1000);
    const today = await ToolMessage.countDocuments({ clientId: app.clientId, userId: subject.userId, kind: 'needed', createdAt: { $gte: since } });
    if (today >= NEEDED_PER_DAY) throw fail(429, 'too_many', `Up to ${NEEDED_PER_DAY} messages a day to one person.`);
    const m = await ToolMessage.create({ clientId: app.clientId, userId: subject.userId, kind: 'needed', title, body: text, link, campaign: null, readAt: null, reportedAt: null });
    tellLive(subject.userId, app.clientId);
    tellPhone(subject.userId, { title: app.name, body: title, url: `/?apps=${encodeURIComponent(app.clientId)}`, tag: `tool-${app.clientId}` });
    return { id: String(m._id), sentAt: m.createdAt };
  }

  // ── The app's maker sends an offer (in GLOOBAL, with their PIN) ─────────
  async function ownApp(ownerId, clientId) {
    const app = await ToolApp.findOne({ clientId: String(clientId || '') }).lean();
    if (!app || !sameId(app.ownerId, ownerId)) throw fail(404, 'not_found', 'No such app of yours.');
    return app;
  }
  async function offerTerms(owner, clientId) {
    const app = await ownApp(owner._id, clientId);
    const currency = await currencyOf(owner);
    const people = await ToolGrant.countDocuments({ clientId: app.clientId, 'messages.offers': true });
    return { currency, price: OFFER_PRICE[currency] || 0, seconds: OFFER_SECONDS, budgetMin: OFFER_BUDGET_MIN, budgetMax: OFFER_BUDGET_MAX, people };
  }
  async function sendOffer(owner, clientId, body) {
    const app = await ownApp(owner._id, clientId);
    if (app.status !== 'active') throw fail(409, 'app_off', 'Turn the app on first.');
    if (app.messagingStopped) throw fail(403, 'messaging_stopped', 'Messages from this app were stopped after people reported them.');
    if (await hostProblem(owner._id)) throw fail(403, 'verify_id', 'Only a verified GLOOBAL ID can send offers.');
    const currency = await currencyOf(owner);
    const price = OFFER_PRICE[currency];
    if (!price) throw fail(409, 'no_price', 'Offers are not open in your currency yet.');
    const title = cleanText(body && body.title, 80);
    if (!title) throw fail(400, 'bad_title', 'Give the offer a title (up to 80 letters).');
    const text = cleanText(body.text, 1000);
    const link = cleanLink(body.link);
    const budget = Math.round(Number(body.budget) * 100) / 100;
    if (!(budget >= OFFER_BUDGET_MIN && budget <= OFFER_BUDGET_MAX)) throw fail(400, 'bad_budget', `A budget from ${OFFER_BUDGET_MIN} to ${OFFER_BUDGET_MAX}.`);
    // The standing instruction: approved with the PIN, as every ad is.
    if (!(await checkPin(owner, String((body && body.pin) || '')))) throw fail(401, 'bad_pin', 'That PIN is not right.');
    // Who it goes to: people who allowed this app's offers, most recent
    // first, as many as the budget pays for. Never the maker.
    const room = Math.floor(budget / price + 1e-9);
    const grants = await ToolGrant.find({ clientId: app.clientId, 'messages.offers': true }).sort({ lastUsedAt: -1 }).limit(room + 1).lean();
    const to = grants.filter((g) => !sameId(g.userId, owner._id)).slice(0, room);
    if (!to.length) throw fail(409, 'nobody', 'Nobody has allowed offers from this app yet.');
    const c = await AdCampaign.create({
      owner: owner._id, title, toolClient: app.clientId, text, link, seconds: OFFER_SECONDS,
      currency, maxPerView: price, budget, spent: 0, views: 0, mandateAt: new Date(now()), status: 'active',
    });
    for (const g of to) {
      await ToolMessage.create({ clientId: app.clientId, userId: g.userId, kind: 'offer', title, body: text, link, campaign: c._id, readAt: null, reportedAt: null });
      tellLive(g.userId, app.clientId);
      tellPhone(g.userId, { title: `${app.name} · offer`, body: `${title} · paid to read`, url: `/?apps=${encodeURIComponent(app.clientId)}`, tag: `tool-offer-${String(c._id)}` });
    }
    return { offer: offerOut(c.toObject ? c.toObject() : c, to.length), sentTo: to.length };
  }
  const cents = (v) => Math.round(Number(v || 0) * 100) / 100;
  const offerOut = (c, sentTo) => ({ id: String(c._id), title: c.title, text: c.text || '', link: c.link || '', currency: c.currency, price: c.maxPerView, budget: c.budget, spent: cents(c.spent), readers: c.views || 0, status: c.status, sentTo, at: c.createdAt });
  async function myOffers(ownerId, clientId) {
    const app = await ownApp(ownerId, clientId);
    const list = await AdCampaign.find({ owner: ownerId, toolClient: app.clientId }).sort({ createdAt: -1 }).limit(30).lean();
    const out = [];
    for (const c of list) out.push(offerOut(c, await ToolMessage.countDocuments({ campaign: c._id })));
    return out;
  }
  async function stopOffer(ownerId, clientId, id) {
    const app = await ownApp(ownerId, clientId);
    const c = await AdCampaign.findOne({ _id: id, owner: ownerId, toolClient: app.clientId });
    if (!c) throw fail(404, 'not_found', 'No such offer.');
    await AdCampaign.updateOne({ _id: c._id }, { $set: { status: 'ended', stopReason: '', endedAt: new Date(now()) } });
    return { ok: true };
  }
  // For lib/ads.js: may this person be paid for reading this offer?
  async function offerAllowed(campaign, userId) {
    if (!campaign || !campaign.toolClient) return false;
    const grant = await ToolGrant.findOne({ userId, clientId: campaign.toolClient }).lean();
    if (!settingsOf(grant).offers) return false;
    return Boolean(await ToolMessage.findOne({ userId, campaign: campaign._id, kind: 'offer' }).lean());
  }

  // ── The person's inbox (Helloo) ────────────────────────────────────────
  async function inbox(userId) {
    const rows = await ToolMessage.find({ userId }).sort({ createdAt: -1 }).limit(500).lean();
    const byApp = new Map();
    for (const m of rows) {
      if (!byApp.has(m.clientId)) byApp.set(m.clientId, { clientId: m.clientId, last: { title: m.title, kind: m.kind, at: m.createdAt }, unread: 0 });
      if (!m.readAt) byApp.get(m.clientId).unread += 1;
    }
    const out = [];
    for (const a of byApp.values()) {
      const app = await ToolApp.findOne({ clientId: a.clientId }).lean();
      const grant = await ToolGrant.findOne({ userId, clientId: a.clientId }).lean();
      out.push(Object.assign(a, { name: app ? app.name : 'Removed app', home: app ? hostOf(app.homeUrl) || hostOf((app.redirectUris || [])[0]) : '', connected: Boolean(grant), settings: settingsOf(grant) }));
    }
    return { apps: out, unread: out.reduce((n, a) => n + a.unread, 0) };
  }
  async function thread(userId, clientId) {
    const id = String(clientId || '');
    const app = await ToolApp.findOne({ clientId: id }).lean();
    const grant = await ToolGrant.findOne({ userId, clientId: id }).lean();
    const list = await ToolMessage.find({ userId, clientId: id }).sort({ createdAt: -1 }).limit(100).lean();
    if (!app && !list.length) throw fail(404, 'not_found', 'No messages from this app.');
    const camps = new Map();
    const ids = list.filter((m) => m.campaign).map((m) => m.campaign);
    if (ids.length) for (const c of await AdCampaign.find({ _id: { $in: ids } }).lean()) camps.set(String(c._id), c);
    const views = new Map();
    if (ids.length) for (const v of await AdView.find({ viewer: userId, campaign: { $in: ids } }).lean()) views.set(String(v.campaign), v);
    const messages = list.reverse().map((m) => {
      const out = { id: String(m._id), kind: m.kind, title: m.title, body: m.body || '', link: m.link || '', at: m.createdAt, read: Boolean(m.readAt), reported: Boolean(m.reportedAt) };
      if (m.kind === 'offer') {
        const c = camps.get(String(m.campaign)); const v = views.get(String(m.campaign));
        const paid = Boolean(v && v.status === 'paid');
        const open = Boolean(c && c.status === 'active' && c.budget - c.spent + 1e-9 >= c.maxPerView);
        out.offer = { id: String(m.campaign), price: c ? c.maxPerView : 0, currency: c ? c.currency : '', seconds: c ? c.seconds : OFFER_SECONDS, paid, amount: paid ? v.amount : 0, open: open && !paid };
      }
      return out;
    });
    await ToolMessage.updateMany({ userId, clientId: id, readAt: null }, { $set: { readAt: new Date(now()) } });
    return {
      app: { clientId: id, name: app ? app.name : 'Removed app', about: (app && app.about) || '', home: app ? hostOf(app.homeUrl) || hostOf((app.redirectUris || [])[0]) : '', by: app ? ((await User.findById(app.ownerId).select('fullName').lean()) || {}).fullName || '' : '' },
      connected: Boolean(grant), settings: settingsOf(grant), messages,
    };
  }
  async function report(userId, messageId) {
    const m = await ToolMessage.findOne({ _id: messageId, userId }).lean();
    if (!m) throw fail(404, 'not_found', 'No such message.');
    if (!m.reportedAt) {
      await ToolMessage.updateOne({ _id: m._id }, { $set: { reportedAt: new Date(now()) } });
      // Reported: nothing more from this app to this person...
      await ToolGrant.updateOne({ userId, clientId: m.clientId }, { $set: { 'messages.needed': false, 'messages.offers': false } });
      // ...and the first report from each person counts against the app.
      const before = await ToolMessage.countDocuments({ userId, clientId: m.clientId, reportedAt: { $ne: null } });
      if (before <= 1) {
        await ToolApp.updateOne({ clientId: m.clientId }, { $inc: { reports: 1 } });
        const app = await ToolApp.findOne({ clientId: m.clientId }).lean();
        if (app && app.reports >= REPORTS_STOP && !app.messagingStopped) {
          await ToolApp.updateOne({ clientId: m.clientId }, { $set: { messagingStopped: true } });
          await AdCampaign.updateMany({ toolClient: m.clientId, status: 'active' }, { $set: { status: 'ended', stopReason: 'reported', endedAt: new Date(now()) } });
        }
      }
    }
    return { ok: true, settings: { needed: false, offers: false } };
  }

  // ── Express ────────────────────────────────────────────────────────────
  const send = (res, e) => {
    if (e instanceof ToolMessageError) return res.status(e.status).json({ success: false, code: e.code, message: e.message });
    console.error('Tool messages error:', e);
    return res.status(500).json({ success: false, message: 'Something went wrong. Try again.' });
  };
  function basicFrom(req) {
    const h = String(req.get('authorization') || '');
    if (!/^basic /i.test(h)) return null;
    const raw = Buffer.from(h.slice(6).trim(), 'base64').toString('utf8');
    const i = raw.indexOf(':');
    return i < 0 ? null : { id: decodeURIComponent(raw.slice(0, i)), secret: decodeURIComponent(raw.slice(i + 1)) };
  }
  function mount(app, requireAuth) {
    const appLimit = rateLimit({ name: 'tool-send', max: 600, windowMs });
    const personLimit = rateLimit({ name: 'tool-inbox', max: 120, windowMs });
    const ownerLimit = rateLimit({ name: 'tool-offers', max: 30, windowMs });
    const notHelper = (req, res, next) => (req.actingHelperId ? res.status(403).json({ success: false, code: 'not_while_helping', message: 'Only the person themselves can do this.' }) : next());

    app.post('/api/tools/v1/messages', appLimit, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await sendNeeded(await appFrom(basicFrom(req)), req.body || {}))); } catch (e) { return send(res, e); }
    });

    app.get('/api/tools/inbox', personLimit, requireAuth, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await inbox(req.authUser._id))); } catch (e) { return send(res, e); }
    });
    app.get('/api/tools/inbox/:clientId', personLimit, requireAuth, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await thread(req.authUser._id, req.params.clientId))); } catch (e) { return send(res, e); }
    });
    app.post('/api/tools/inbox/:clientId/settings', personLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json({ success: true, settings: await setSettings(req.authUser._id, req.params.clientId, req.body || {}) }); } catch (e) { return send(res, e); }
    });
    app.post('/api/tools/messages/:id/report', personLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await report(req.authUser._id, req.params.id))); } catch (e) { return send(res, e); }
    });

    app.get('/api/tools/apps/:clientId/offers', ownerLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json({ success: true, terms: await offerTerms(req.authUser, req.params.clientId), offers: await myOffers(req.authUser._id, req.params.clientId) }); } catch (e) { return send(res, e); }
    });
    app.post('/api/tools/apps/:clientId/offers', ownerLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await sendOffer(req.authUser, req.params.clientId, req.body || {}))); } catch (e) { return send(res, e); }
    });
    app.post('/api/tools/apps/:clientId/offers/:id/stop', ownerLimit, requireAuth, notHelper, async (req, res) => {
      try { return res.json(Object.assign({ success: true }, await stopOffer(req.authUser._id, req.params.clientId, req.params.id))); } catch (e) { return send(res, e); }
    });
  }

  return { setSettings, sendNeeded, appFrom, offerTerms, sendOffer, myOffers, stopOffer, offerAllowed, inbox, thread, report, mount, settingsOf };
}

module.exports = { createToolMessages, ToolMessageError, symbolsFromTo, OFFER_PRICE, NEEDED_PER_DAY, REPORTS_STOP };
