// lib/hellooBusiness.js — Business chat on Helloo: the two-way Helloo
// Business API (29 Dec 2026).
//
// The founder: "Can we build our own two way Helloo business API, keep them
// [OpenBSP] as reference". A shop's own system — its server, or an AI — gets
// every new message to the shop at its webhook, and replies with its key; the
// shop's team answers in one shop inbox; a chat moves between the system and
// a person when it should.
//
// From OpenBSP: webhooks for new messages, API keys, a delivery log, and an
// MCP server so any AI agent can work the inbox. GLOOBAL's own rules on top:
//   - No customer's number, ever. The shop's system knows a customer by
//     their Helloo name and an ID made for that one shop (cu_…).
//   - The system replies only in a chat the customer started.
//   - Everything the system writes is labelled ("the shop's assistant"),
//     and a team member's reply carries their first name. Only this server
//     sets the label (lib/businessInternal.js).
//   - Handing over: when the customer asks for a person, when money goes
//     wrong, or when the system leaves them unanswered, the chat waits for
//     a person. While a person has it, the system cannot write there.
//   - Asking to be paid is a GLOOBAL pay card in the chat; the money moves
//     only when the customer pays it, with their own PIN.
//
// Routes
//   The shop (signed in; ?as=<shop> for the owner, ?shop=<shop> for its team)
//     GET  /api/helloo/business                 settings, numbers, deliveries
//     PUT  /api/helloo/business                 who answers, webhook, events (owner)
//     POST /api/helloo/business/key             a new key; the old one stops (owner)
//     GET  /api/helloo/business/signing-secret  (owner)
//     POST /api/helloo/business/test            send a test delivery now (owner)
//     POST /api/helloo/business/team            add by GLOOBAL ID (owner)
//     DELETE /api/helloo/business/team/:userId  (owner)
//     GET  /api/helloo/business/teams           the shops whose team I am on
//     GET  /api/helloo/business/inbox           the shop's chats, who has each
//     GET  /api/helloo/business/chats/:id       one chat, with the team's notes
//     POST /api/helloo/business/chats/:id/take | give-back | note | reply
//   The shop's system (Authorization: Bearer hb_live_<id>.<secret>)
//     GET  /api/business/v1/chats               ?state=waiting|system|person
//     GET  /api/business/v1/chats/:id/messages
//     POST /api/business/v1/messages            { chat, text }
//     POST /api/business/v1/payments            { chat, amount, note }
//     POST /api/business/v1/chats/:id/handover  { reason }
//     POST /api/business/mcp                    MCP (JSON-RPC 2.0) for AI agents
//   Deliveries to the shop's webhook: message.received, payment.received,
//   chat.handed_over, chat.taken, chat.given_back, ping — each signed:
//     X-Helloo-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(signing
//     secret, "<t>.<body>")>
//   A failed delivery is tried again (1, 5, 30 minutes; 2, 6, 12 hours).
const crypto = require('crypto');
const net = require('net');

const KEY_PREFIX = 'hb_live_';
const TEAM_MAX = 20;
const TEXT_MAX = 4000;
const RETRY_AFTER_MS = [60e3, 5 * 60e3, 30 * 60e3, 2 * 3600e3, 6 * 3600e3, 12 * 3600e3];
const DELIVERY_TIMEOUT_MS = 8000;
// The customer asked for a person, in the words people use (and the chip's).
const ASK_WORDS = [
  'talk to a person', 'talk to someone', 'talk to a human', 'speak to someone', 'speak to a person', 'real person', 'human please', 'customer care', 'agent please', 'call me',
  'kisi se baat', 'insaan se baat', 'aadmi se baat', 'baat karni hai', 'बात करनी', 'किसी से बात', 'इंसान', 'व्यक्ति से बात',
];
const MONEY_WORDS = ['refund', 'money back', 'wrong payment', 'paid twice', 'charged twice', 'dispute', 'not received my money', 'paise wapas', 'पैसे वापस', 'रिफंड'];
const EVENT_OF = { 'message.received': 'message', 'payment.received': 'payment', 'chat.handed_over': 'handover', 'chat.taken': 'handover', 'chat.given_back': 'handover' };

class BizError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => new BizError(status, code, message);
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
const lower = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ');
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';

// ── WHERE HELLOO MAY SEND ───────────────────────────────────────────────
// A webhook is a web address on the shop's own server: https, a real name,
// and never an address inside a network (this server's own, a router's, a
// cloud's metadata). Checked when it is saved and again before every send,
// because a name can be pointed somewhere else later.
function privateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateAddress(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

function createHellooBusiness(deps) {
  const { HellooBusiness, HellooBusinessDelivery, HellooConversation, HellooMessage, User } = deps;
  // Helloo's own refusals (the customer blocked the shop, say) come back as
  // the answer, not as a crash.
  const sendAsShop = async (args) => {
    try { return await deps.sendAsShop(args); } catch (e) {
      if (e instanceof BizError) throw e;
      if (e && e.status && e.status < 500) throw fail(e.status, 'send_refused', e.message || 'Helloo did not send that.');
      throw fail(502, 'send_failed', 'Helloo could not send that just now. Try again.');
    }
  };
  const fetchImpl = deps.fetch || ((...a) => fetch(...a));
  const lookup = deps.lookup || ((host) => require('dns').promises.lookup(host, { all: true }));
  const allowPrivate = Boolean(deps.allowPrivate);
  const idSecret = deps.idSecret || crypto.randomBytes(32).toString('hex');
  const now = deps.now || (() => Date.now());
  const findByGloobalId = deps.findByGloobalId || (async () => null);
  const menuOf = deps.menuOf || (async () => []);
  const rateLimit = deps.rateLimit || (() => (req, res, next) => next());
  const windowMs = deps.windowMs || 60e3;

  const nameOf = (u) => (u && (u.fullName || [u.firstName, u.lastName].filter(Boolean).join(' ') || (u.creatorProfile && u.creatorProfile.handle))) || 'Someone';
  // One customer, one shop: the ID the shop's system knows them by.
  const customerId = (shopId, userId) => 'cu_' + crypto.createHmac('sha256', idSecret).update(`${shopId}:${userId}`).digest('hex').slice(0, 16);

  async function checkUrl(raw) {
    const v = clean(raw, 300);
    if (!v) return '';
    let u;
    try { u = new URL(v); } catch (e) { throw fail(400, 'bad_webhook', 'The web address must start with https://'); }
    if (u.protocol !== 'https:' && !(allowPrivate && u.protocol === 'http:')) throw fail(400, 'bad_webhook', 'The web address must start with https://');
    if (u.username || u.password) throw fail(400, 'bad_webhook', 'The web address cannot hold a name or password.');
    if (!allowPrivate) {
      const host = u.hostname.replace(/^\[|\]$/g, '');
      if (net.isIP(host) || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw fail(400, 'bad_webhook', 'Use your server\'s web name, not an address inside a network.');
      let found = [];
      try { found = await lookup(host); } catch (e) { throw fail(400, 'bad_webhook', 'That web address could not be found.'); }
      if (!found.length || found.some((a) => privateAddress(a.address))) throw fail(400, 'bad_webhook', 'That web address points inside a network.');
    }
    return u.toString();
  }

  // ── WHICH SHOP, AND MAY THIS PERSON ─────────────────────────────────────
  // The owner acts as the shop (?as=, as everywhere in Helloo); a team member
  // names it (?shop=). Settings and keys are the owner's alone.
  async function access(req, { owner: ownerOnly = false } = {}) {
    const me = req.authUser;
    if (!me) throw fail(401, 'sign_in', 'Sign in to continue.');
    // 'self' is Helloo saying "as myself": no shop.
    const as = req.query.as === 'self' ? '' : String(req.query.as || '');
    if (as) {
      if (sameId(as, me._id)) {
        if (!(me.creatorProfile && me.creatorProfile.handle)) throw fail(403, 'not_a_shop', 'This account has no shop.');
        return { shop: me, ownerId: me._id, me, owner: true };
      }
      const shop = await User.findOne({ _id: as, shopOwnerId: me._id }).lean();
      if (!shop) throw fail(403, 'not_your_shop', 'That shop is not yours.');
      return { shop, ownerId: me._id, me, owner: true };
    }
    const shopId = String(req.query.shop || '');
    if (!shopId || ownerOnly) throw fail(403, 'owner_only', 'Only the shop\'s owner can change this.');
    const biz = await HellooBusiness.findOne({ shopId }).lean();
    if (!biz || !(biz.team || []).some((t) => sameId(t.userId, me._id))) throw fail(403, 'not_on_team', 'You are not on this shop\'s team.');
    const shop = await User.findById(shopId).lean();
    return { shop, ownerId: biz.ownerId, me, owner: false, biz };
  }
  const bizOf = (shopId) => HellooBusiness.findOne({ shopId }).lean();
  async function bizFor(a) {
    const found = a.biz || (await bizOf(a.shop._id));
    if (found) return found;
    const made = await HellooBusiness.create({ shopId: a.shop._id, ownerId: a.ownerId });
    return made.toObject ? made.toObject() : made;
  }

  // Is this chat one of the shop's? (A first shop is the owner's own
  // account, where a chat is the shop's only on its shop side.)
  function sideOf(conversation, userId) {
    const r = (conversation.reads || []).find((x) => sameId(x.userId, userId));
    return (r && r.side) || '';
  }
  function isShopChat(conversation, shop) {
    if (!conversation || conversation.group || !(conversation.members || []).some((m) => sameId(m, shop._id))) return false;
    if (shop.shopOwnerId) return true;
    return sideOf(conversation, shop._id) !== 'self';
  }
  async function shopChat(shop, chatId) {
    const id = String(chatId || '').replace(/^ch_/, '');
    if (!/^[a-f0-9]{24}$/i.test(id)) throw fail(404, 'chat_not_found', 'That chat is not here.');
    const c = await HellooConversation.findById(id).lean();
    if (!isShopChat(c, shop)) throw fail(404, 'chat_not_found', 'That chat is not here.');
    return c;
  }
  const customerOf = (c, shop) => (c.members || []).find((m) => !sameId(m, shop._id));
  const handlerOf = (c) => (c.business && c.business.handler) || 'system';
  async function chatOut(c, shop, users) {
    const cid = customerOf(c, shop);
    const u = users ? users.get(String(cid)) : await User.findById(cid).lean();
    const b = c.business || {};
    return {
      chat: String(c._id),
      customer: { id: customerId(shop._id, cid), name: nameOf(u) },
      handler: handlerOf(c),
      person: b.personName || '',
      reason: b.reason || '',
      since: b.at || null,
      last: { text: (c.last && c.last.preview) || '', fromShop: Boolean(c.last && sameId(c.last.from, shop._id)), at: c.lastMessageAt || null },
    };
  }
  const messageOut = (m, shop) => {
    const out = { id: String(m._id), from: sameId(m.from, shop._id) ? 'shop' : 'customer', kind: m.kind, at: m.createdAt };
    if (m.kind === 'text' || m.kind === 'photo' || m.kind === 'video') out.text = m.text || '';
    if (m.by && m.by.kind) out.by = { kind: m.by.kind, name: m.by.name || '' };
    if (m.ask && m.ask.amount > 0) out.ask = { amount: m.ask.amount, currency: m.ask.currency || '', note: m.ask.note || '' };
    if (m.kind === 'payment' && m.payment) out.payment = { amount: m.payment.destAmount || m.payment.amount, currency: m.payment.destCurrency || m.payment.currency, referenceId: m.payment.referenceId || '' };
    return out;
  };

  async function shopChats(shop, state, limit = 50) {
    const rows = await HellooConversation.find({ members: shop._id }).sort({ lastMessageAt: -1 }).limit(200).lean();
    const mine = rows.filter((c) => isShopChat(c, shop) && c.lastMessageAt).filter((c) => !state || handlerOf(c) === state).slice(0, limit);
    const ids = mine.map((c) => customerOf(c, shop)).filter(Boolean);
    const users = new Map((ids.length ? await User.find({ _id: { $in: ids } }).lean() : []).map((u) => [String(u._id), u]));
    return Promise.all(mine.map((c) => chatOut(c, shop, users)));
  }
  async function chatMessages(c, shop, limit = 50) {
    const rows = await HellooMessage.find({ conversationId: c._id }).sort({ createdAt: -1 }).limit(limit).lean();
    return rows.reverse().filter((m) => !m.deletedAt).map((m) => messageOut(m, shop));
  }

  // ── DELIVERIES ───────────────────────────────────────────────────────────
  function signed(secret, body, at) {
    const t = Math.floor(at / 1000);
    return `t=${t},v1=${crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
  }
  async function attempt(row, biz) {
    const body = JSON.stringify({ id: row.eventId, event: row.event, created: new Date(row.createdAt || now()).toISOString(), data: row.payload });
    const started = now();
    let code = 0; let error = '';
    try {
      const url = await checkUrl(biz.webhookUrl);
      if (!url) throw fail(400, 'no_webhook', 'No web address');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), DELIVERY_TIMEOUT_MS);
      try {
        const r = await fetchImpl(url, { method: 'POST', redirect: 'manual', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'User-Agent': 'Helloo-Business/1', 'X-Helloo-Event': row.event, 'X-Helloo-Delivery': row.eventId, 'X-Helloo-Signature': signed(biz.signingSecret, body, now()) }, body });
        code = r.status;
      } finally { clearTimeout(timer); }
    } catch (e) { error = clean(e && (e.code === 'no_webhook' ? 'no web address' : e.name === 'AbortError' ? 'took too long' : e.message), 120); }
    const ok = code >= 200 && code < 300;
    const tries = (row.tries || 0) + 1;
    const wait = RETRY_AFTER_MS[tries - 1];
    const status = ok ? 'ok' : wait ? 'pending' : 'failed';
    const ms = now() - started;
    await HellooBusinessDelivery.updateOne({ eventId: row.eventId }, { $set: { status, tries, code, ms, error, nextAt: new Date(now() + (wait || 0)) } });
    await HellooBusiness.updateOne({ shopId: biz.shopId }, { $set: { lastDeliveryAt: new Date(now()), lastDeliveryOk: ok } });
    return { ok, code, ms, error };
  }
  async function enqueue(biz, event, payload) {
    const want = EVENT_OF[event];
    if (!biz.webhookUrl || !biz.signingSecret || (want && biz.events && biz.events[want] === false)) return null;
    const row = await HellooBusinessDelivery.create({ shopId: biz.shopId, eventId: 'evt_' + crypto.randomBytes(12).toString('hex'), event, payload, nextAt: new Date(now()) });
    const plain = row.toObject ? row.toObject() : row;
    attempt(plain, biz).catch((e) => console.error('Helloo business delivery error:', e));
    return plain;
  }
  // Every half minute: the deliveries due another try.
  async function tick() {
    const due = await HellooBusinessDelivery.find({ status: 'pending', nextAt: { $lt: new Date(now() + 1) }, tries: { $gt: 0 } }).sort({ nextAt: 1 }).limit(25).lean();
    for (const row of due) {
      const biz = await bizOf(row.shopId);
      if (!biz) { await HellooBusinessDelivery.updateOne({ eventId: row.eventId }, { $set: { status: 'failed', error: 'shop gone' } }); continue; }
      await attempt(row, biz);
    }
    return due.length;
  }
  let timer = null;
  function start() { if (!timer) { timer = setInterval(() => { tick().catch((e) => console.error('Helloo business tick error:', e)); }, 30e3); if (timer.unref) timer.unref(); } }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  // ── WHO HAS THE CHAT ───────────────────────────────────────────────────
  async function setHandler(c, shop, biz, handler, extra = {}, event = '') {
    const b = Object.assign({}, c.business || {}, { handler, at: new Date(now()), tries: 0 }, extra);
    if (handler !== 'person') { b.personId = null; b.personName = ''; }
    await HellooConversation.updateOne({ _id: c._id }, { $set: { business: b } });
    const next = Object.assign({}, c, { business: b });
    if (event && biz) enqueue(biz, event, await chatOut(next, shop)).catch(() => {});
    return next;
  }

  // A message just saved in Helloo (lib/helloo.js → businessInternal).
  async function onMessage({ conversation, message, senderId }) {
    if (!conversation || conversation.group || !message) return null;
    const shopIdCandidate = (conversation.members || []).find((m) => !sameId(m, senderId));
    if (!shopIdCandidate) return null;
    const biz = await bizOf(shopIdCandidate);
    if (!biz) return null;
    const shop = await User.findById(shopIdCandidate).lean();
    if (!shop || !isShopChat(conversation, shop)) return null;
    let c = (await HellooConversation.findById(conversation._id).lean()) || conversation;
    const from = await User.findById(senderId).lean();
    const customer = { id: customerId(shop._id, senderId), name: nameOf(from) };
    if (message.kind === 'payment') {
      const p = message.payment || {};
      await enqueue(biz, 'payment.received', { chat: String(c._id), customer, amount: p.destAmount || p.amount, currency: p.destCurrency || p.currency, referenceId: p.referenceId || '', at: message.createdAt });
      return 'payment';
    }
    const handler = handlerOf(c);
    const text = lower(message.text);
    const systemAnswers = biz.mode !== 'people';
    if (systemAnswers && handler === 'system') {
      const rules = biz.handover || {};
      const asked = rules.ask !== false && ASK_WORDS.some((w) => text.includes(w));
      const money = rules.money !== false && MONEY_WORDS.some((w) => text.includes(w));
      const tries = ((c.business && c.business.tries) || 0) + 1;
      const stuck = rules.stuck !== false && tries >= 3;
      if (biz.mode === 'first' && (asked || money || stuck)) {
        c = await setHandler(c, shop, biz, 'waiting', { reason: asked ? 'asked' : money ? 'money' : 'no_answer' }, 'chat.handed_over');
      } else {
        await HellooConversation.updateOne({ _id: c._id }, { $set: { 'business.tries': tries } });
      }
    }
    if (systemAnswers) {
      await enqueue(biz, 'message.received', { chat: String(c._id), customer, handler: handlerOf(c), message: messageOut(message, shop) });
    }
    return handlerOf(c);
  }

  // The shop's system writes (or asks to be paid).
  async function systemSend(biz, shop, chatId, { text, ask }) {
    if (biz.mode === 'people') throw fail(403, 'system_off', 'This shop answers its chats itself. Turn on "Your system first" in Business chat.');
    const c = await shopChat(shop, chatId);
    const h = handlerOf(c);
    if (h === 'person') throw fail(409, 'person_answering', `${(c.business && c.business.personName) || 'A person'} from the shop is answering this chat. Your system is paused here.`);
    if (h === 'waiting') throw fail(409, 'handed_over', 'This chat is waiting for a person.');
    const cid = customerOf(c, shop);
    const started = await HellooMessage.findOne({ conversationId: c._id, from: cid }).lean();
    if (!started) throw fail(403, 'not_started', 'Your system can reply only in a chat the customer started.');
    const body = clean(text, TEXT_MAX);
    if (!body) throw fail(400, 'no_text', 'Write something to send.');
    const sent = await sendAsShop({ shopId: shop._id, ownerId: biz.ownerId, chatId: c._id, text: body, by: { kind: 'system', name: '' }, ask });
    await HellooConversation.updateOne({ _id: c._id }, { $set: { 'business.tries': 0, 'business.handler': 'system' } });
    return { chat: String(c._id), message: sent };
  }
  async function systemAsk(biz, shop, { chat, amount, note }) {
    const value = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(value) || value <= 0 || value > 1e7) throw fail(400, 'bad_amount', 'Ask for an amount above zero.');
    const n = clean(note, 120);
    const currency = String((shop.currency || deps.currencyOf && (await deps.currencyOf(shop)) || 'INR')).toUpperCase();
    return systemSend(biz, shop, chat, { text: `Pay ${value} ${currency}${n ? ` · ${n}` : ''}`, ask: { amount: value, currency, note: n } });
  }

  // ── THE SHOP'S SYSTEM SIGNS IN WITH ITS KEY ────────────────────────────
  async function fromKey(req) {
    const h = String(req.get('authorization') || '');
    const token = /^bearer /i.test(h) ? h.slice(7).trim() : '';
    const m = /^hb_live_([A-Za-z0-9]{8,32})\.([A-Za-z0-9_-]{20,})$/.exec(token);
    if (!m) throw fail(401, 'bad_key', 'Send your key: Authorization: Bearer hb_live_….');
    const biz = await HellooBusiness.findOne({ keyId: m[1] }).lean();
    const want = biz && biz.keyHash ? Buffer.from(biz.keyHash) : null;
    const got = Buffer.from(sha256(m[2]));
    if (!want || want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw fail(401, 'bad_key', 'That key is not right, or a newer one replaced it.');
    const shop = await User.findById(biz.shopId).lean();
    if (!shop) throw fail(401, 'bad_key', 'That shop is gone.');
    return { biz, shop };
  }

  // ── MCP: ANY AI AGENT CAN WORK THE INBOX ───────────────────────────────
  const TOOLS = [
    { name: 'list_chats', description: 'The shop\'s recent chats, newest first, with who is answering each (system, waiting for a person, or a person).', inputSchema: { type: 'object', properties: { state: { type: 'string', enum: ['system', 'waiting', 'person'] } } } },
    { name: 'read_chat', description: 'The last 50 messages of one chat.', inputSchema: { type: 'object', properties: { chat: { type: 'string' } }, required: ['chat'] } },
    { name: 'send_message', description: 'Reply in a chat the customer started, as the shop\'s assistant. Refused while a person has the chat.', inputSchema: { type: 'object', properties: { chat: { type: 'string' }, text: { type: 'string' } }, required: ['chat', 'text'] } },
    { name: 'request_payment', description: 'Put a GLOOBAL pay card in the chat. The customer pays it with their own PIN; nothing moves until they do.', inputSchema: { type: 'object', properties: { chat: { type: 'string' }, amount: { type: 'number' }, note: { type: 'string' } }, required: ['chat', 'amount'] } },
    { name: 'hand_over', description: 'Hand the chat to the shop\'s team, when a person should answer.', inputSchema: { type: 'object', properties: { chat: { type: 'string' }, reason: { type: 'string' } }, required: ['chat'] } },
    { name: 'read_menu', description: 'The items on the shop\'s GLOOBAL Bazaar menu, with prices.', inputSchema: { type: 'object', properties: {} } },
  ];
  async function handover(biz, shop, chatId, reason) {
    const c = await shopChat(shop, chatId);
    if (handlerOf(c) === 'person') return chatOut(c, shop);
    const next = await setHandler(c, shop, biz, 'waiting', { reason: clean(reason, 40) || 'system' }, 'chat.handed_over');
    return chatOut(next, shop);
  }
  async function callTool(biz, shop, name, args = {}) {
    if (name === 'list_chats') return { chats: await shopChats(shop, ['system', 'waiting', 'person'].includes(args.state) ? args.state : '', 30) };
    if (name === 'read_chat') { const c = await shopChat(shop, args.chat); return { chat: await chatOut(c, shop), messages: await chatMessages(c, shop) }; }
    if (name === 'send_message') return systemSend(biz, shop, args.chat, { text: args.text });
    if (name === 'request_payment') return systemAsk(biz, shop, args);
    if (name === 'hand_over') return { chat: await handover(biz, shop, args.chat, args.reason) };
    if (name === 'read_menu') return { items: await menuOf(shop._id) };
    throw fail(404, 'no_tool', `There is no tool called ${clean(name, 40)}.`);
  }
  async function mcp(req, body) {
    const rpc = (id, result) => ({ jsonrpc: '2.0', id, result });
    const err = (id, code, message) => ({ jsonrpc: '2.0', id: id == null ? null : id, error: { code, message } });
    if (!body || body.jsonrpc !== '2.0' || typeof body.method !== 'string') return err(null, -32600, 'Not a JSON-RPC 2.0 request.');
    const { id, method, params = {} } = body;
    if (method.startsWith('notifications/')) return null;
    if (method === 'initialize') return rpc(id, { protocolVersion: (params && params.protocolVersion) || '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'helloo-business', version: '1.0.0' }, instructions: 'You answer chats for a shop on Helloo. Always be clear you are the shop\'s assistant. Hand the chat over when the customer asks for a person or when money has gone wrong.' });
    if (method === 'ping') return rpc(id, {});
    if (method === 'tools/list') return rpc(id, { tools: TOOLS });
    if (method === 'tools/call') {
      try {
        const { biz, shop } = await fromKey(req);
        const result = await callTool(biz, shop, params.name, params.arguments || {});
        return rpc(id, { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result, isError: false });
      } catch (e) {
        if (!(e instanceof BizError)) throw e;
        if (e.status === 401) return err(id, -32001, e.message);
        return rpc(id, { content: [{ type: 'text', text: e.message }], isError: true });
      }
    }
    return err(id, -32601, `Unknown method ${clean(method, 40)}.`);
  }

  // ── WHAT THE OWNER SEES ─────────────────────────────────────────────────
  async function settingsOut(biz, shop, owner) {
    const start = new Date(now()); start.setHours(0, 0, 0, 0);
    const [chats, bySystem, waiting, deliveries, teamUsers] = await Promise.all([
      shopChats(shop, '', 200),
      HellooMessage.countDocuments({ from: shop._id, 'by.kind': 'system', createdAt: { $gte: start } }),
      shopChats(shop, 'waiting', 200),
      HellooBusinessDelivery.find({ shopId: shop._id }).sort({ createdAt: -1 }).limit(12).lean(),
      (biz.team || []).length ? User.find({ _id: { $in: biz.team.map((t) => t.userId) } }).lean() : [],
    ]);
    const today = chats.filter((c) => c.last.at && new Date(c.last.at) >= start).length;
    const names = new Map(teamUsers.map((u) => [String(u._id), u]));
    const out = {
      shop: { id: String(shop._id), name: (shop.creatorProfile && shop.creatorProfile.handle) || nameOf(shop) },
      owner,
      mode: biz.mode || 'people',
      handover: { ask: biz.handover?.ask !== false, stuck: biz.handover?.stuck !== false, money: biz.handover?.money !== false },
      events: { message: biz.events?.message !== false, payment: biz.events?.payment !== false, handover: biz.events?.handover !== false },
      away: biz.away || '',
      stats: { chatsToday: today, bySystemToday: bySystem, waiting: waiting.length },
      team: (biz.team || []).map((t) => ({ id: String(t.userId), name: t.name || nameOf(names.get(String(t.userId))), payments: Boolean(t.payments), addedAt: t.addedAt })),
    };
    if (owner) {
      out.key = biz.keyId ? { id: KEY_PREFIX + biz.keyId, madeAt: biz.keyMadeAt } : null;
      out.webhookUrl = biz.webhookUrl || '';
      out.lastDelivery = biz.lastDeliveryAt ? { at: biz.lastDeliveryAt, ok: Boolean(biz.lastDeliveryOk) } : null;
      out.deliveries = deliveries.map((d) => ({ id: d.eventId, event: d.event, status: d.status, code: d.code || 0, ms: d.ms || 0, tries: d.tries || 0, error: d.error || '', at: d.createdAt }));
    }
    return out;
  }

  const send = (res, e) => {
    if (e instanceof BizError) return res.status(e.status).json({ success: false, code: e.code, message: e.message });
    console.error('Helloo business error:', e);
    return res.status(500).json({ success: false, message: 'Could not do that right now.' });
  };
  const handle = (fn) => async (req, res) => { try { const out = await fn(req, res); if (out !== undefined) res.json(Object.assign({ success: true }, out)); } catch (e) { send(res, e); } };

  function mount(app, requireAuth) {
    const shopLimit = rateLimit({ name: 'biz-shop', max: 240, windowMs });
    const keyLimit = rateLimit({ name: 'biz-key', max: 600, windowMs });
    const notHelper = (req, res, next) => (req.actingHelperId ? res.status(403).json({ success: false, code: 'not_while_helping', message: 'Only the shop\'s owner can do this.' }) : next());

    app.get('/api/helloo/business', shopLimit, requireAuth, handle(async (req) => {
      const a = await access(req);
      return { business: await settingsOut(await bizFor(a), a.shop, a.owner) };
    }));
    app.put('/api/helloo/business', shopLimit, requireAuth, notHelper, handle(async (req) => {
      const a = await access(req, { owner: true });
      const biz = await bizFor(a);
      const b = req.body || {};
      const set = {};
      if (b.mode !== undefined) { if (!['people', 'first', 'only'].includes(b.mode)) throw fail(400, 'bad_mode', 'Choose who answers.'); set.mode = b.mode; }
      if (b.handover) for (const k of ['ask', 'stuck', 'money']) if (typeof b.handover[k] === 'boolean') set[`handover.${k}`] = b.handover[k];
      if (b.events) for (const k of ['message', 'payment', 'handover']) if (typeof b.events[k] === 'boolean') set[`events.${k}`] = b.events[k];
      if (b.webhookUrl !== undefined) set.webhookUrl = await checkUrl(b.webhookUrl);
      if (b.away !== undefined) set.away = clean(b.away, 300);
      if ((set.mode === 'first' || set.mode === 'only') && !biz.keyId) throw fail(400, 'no_key', 'Make a key for your system first.');
      await HellooBusiness.updateOne({ shopId: a.shop._id }, { $set: set });
      return { business: await settingsOut(await bizOf(a.shop._id), a.shop, true) };
    }));
    app.post('/api/helloo/business/key', shopLimit, requireAuth, notHelper, handle(async (req) => {
      const a = await access(req, { owner: true });
      await bizFor(a);
      const keyId = crypto.randomBytes(12).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 12).padEnd(12, 'x');
      const secret = crypto.randomBytes(32).toString('base64url');
      const signingSecret = 'whsec_' + crypto.randomBytes(24).toString('base64url');
      await HellooBusiness.updateOne({ shopId: a.shop._id }, { $set: { keyId, keyHash: sha256(secret), keyMadeAt: new Date(now()), signingSecret } });
      return { key: { id: KEY_PREFIX + keyId, secret: `${KEY_PREFIX}${keyId}.${secret}`, signingSecret } };
    }));
    app.get('/api/helloo/business/signing-secret', shopLimit, requireAuth, notHelper, handle(async (req) => {
      const a = await access(req, { owner: true });
      const biz = await bizFor(a);
      return { signingSecret: biz.signingSecret || '' };
    }));
    app.post('/api/helloo/business/test', shopLimit, requireAuth, notHelper, handle(async (req) => {
      const a = await access(req, { owner: true });
      const biz = await bizFor(a);
      if (!biz.webhookUrl) throw fail(400, 'no_webhook', 'Add your web address first.');
      if (!biz.signingSecret) throw fail(400, 'no_key', 'Make a key for your system first.');
      const row = await HellooBusinessDelivery.create({ shopId: biz.shopId, eventId: 'evt_' + crypto.randomBytes(12).toString('hex'), event: 'ping', payload: { shop: String(a.shop._id), test: true }, nextAt: new Date(now()) });
      const r = await attempt(row.toObject ? row.toObject() : row, biz);
      return { test: r };
    }));
    app.post('/api/helloo/business/team', shopLimit, requireAuth, notHelper, handle(async (req) => {
      const a = await access(req, { owner: true });
      const biz = await bizFor(a);
      const person = await findByGloobalId(clean((req.body || {}).gloobalId, 40));
      if (!person) throw fail(404, 'no_such_id', 'No one has that GLOOBAL ID.');
      if (sameId(person._id, a.ownerId) || sameId(person._id, a.shop._id)) throw fail(400, 'already_owner', 'That is you — you answer as the owner.');
      if (person.shopOwnerId) throw fail(400, 'a_shop', 'Add a person, not a shop.');
      const team = (biz.team || []).filter((t) => !sameId(t.userId, person._id));
      if (team.length >= TEAM_MAX) throw fail(400, 'team_full', `A team can have ${TEAM_MAX} people.`);
      team.push({ userId: person._id, name: firstName(nameOf(person)), role: 'answer', payments: Boolean((req.body || {}).payments), addedAt: new Date(now()) });
      await HellooBusiness.updateOne({ shopId: a.shop._id }, { $set: { team } });
      return { business: await settingsOut(await bizOf(a.shop._id), a.shop, true) };
    }));
    app.delete('/api/helloo/business/team/:userId', shopLimit, requireAuth, notHelper, handle(async (req) => {
      const a = await access(req, { owner: true });
      const biz = await bizFor(a);
      await HellooBusiness.updateOne({ shopId: a.shop._id }, { $set: { team: (biz.team || []).filter((t) => !sameId(t.userId, req.params.userId)) } });
      return { business: await settingsOut(await bizOf(a.shop._id), a.shop, true) };
    }));
    // The shops whose team this person is on (their own Helloo shows each).
    app.get('/api/helloo/business/teams', shopLimit, requireAuth, handle(async (req) => {
      const me = req.authUser;
      const rows = await HellooBusiness.find({ 'team.userId': me._id }).limit(TEAM_MAX).lean();
      const shops = rows.length ? await User.find({ _id: { $in: rows.map((r) => r.shopId) } }).lean() : [];
      return { shops: shops.map((s) => ({ id: String(s._id), name: (s.creatorProfile && s.creatorProfile.handle) || nameOf(s) })) };
    }));
    app.get('/api/helloo/business/inbox', shopLimit, requireAuth, handle(async (req) => {
      const a = await access(req);
      const state = ['system', 'waiting', 'person'].includes(req.query.state) ? req.query.state : '';
      return { chats: await shopChats(a.shop, state) };
    }));
    app.get('/api/helloo/business/chats/:id', shopLimit, requireAuth, handle(async (req) => {
      const a = await access(req);
      const c = await shopChat(a.shop, req.params.id);
      return { chat: await chatOut(c, a.shop), mine: sameId(c.business && c.business.personId, a.me._id), notes: ((c.business && c.business.notes) || []).map((n) => ({ name: n.name || '', text: n.text || '', at: n.at })), messages: await chatMessages(c, a.shop) };
    }));
    app.post('/api/helloo/business/chats/:id/take', shopLimit, requireAuth, handle(async (req) => {
      const a = await access(req);
      const biz = await bizFor(a);
      const c = await shopChat(a.shop, req.params.id);
      if (handlerOf(c) === 'person' && !sameId(c.business.personId, a.me._id)) throw fail(409, 'taken', `${c.business.personName || 'Someone'} is already answering this chat.`);
      const next = await setHandler(c, a.shop, biz, 'person', { personId: a.me._id, personName: firstName(nameOf(a.me)), reason: (c.business && c.business.reason) || '' }, 'chat.taken');
      return { chat: await chatOut(next, a.shop), mine: true };
    }));
    app.post('/api/helloo/business/chats/:id/give-back', shopLimit, requireAuth, handle(async (req) => {
      const a = await access(req);
      const biz = await bizFor(a);
      const c = await shopChat(a.shop, req.params.id);
      if (handlerOf(c) === 'person' && !sameId(c.business.personId, a.me._id) && !a.owner) throw fail(409, 'taken', `${c.business.personName || 'Someone'} is answering this chat.`);
      if (biz.mode === 'people') throw fail(400, 'system_off', 'Your system is not answering chats. Turn it on in Who answers.');
      const next = await setHandler(c, a.shop, biz, 'system', { reason: '' }, 'chat.given_back');
      return { chat: await chatOut(next, a.shop), mine: false };
    }));
    app.post('/api/helloo/business/chats/:id/note', shopLimit, requireAuth, handle(async (req) => {
      const a = await access(req);
      const c = await shopChat(a.shop, req.params.id);
      const text = clean((req.body || {}).text, 500);
      if (!text) throw fail(400, 'no_text', 'Write the note.');
      const notes = ((c.business && c.business.notes) || []).concat([{ by: a.me._id, name: firstName(nameOf(a.me)), text, at: new Date(now()) }]).slice(-30);
      await HellooConversation.updateOne({ _id: c._id }, { $set: { business: Object.assign({}, c.business || {}, { notes }) } });
      return { notes: notes.map((n) => ({ name: n.name, text: n.text, at: n.at })) };
    }));
    app.post('/api/helloo/business/chats/:id/reply', shopLimit, requireAuth, handle(async (req) => {
      const a = await access(req);
      const c = await shopChat(a.shop, req.params.id);
      if (!(handlerOf(c) === 'person' && sameId(c.business.personId, a.me._id))) throw fail(409, 'take_first', 'Take over the chat to reply.');
      const text = clean((req.body || {}).text, TEXT_MAX);
      if (!text) throw fail(400, 'no_text', 'Write something to send.');
      const message = await sendAsShop({ shopId: a.shop._id, ownerId: a.ownerId, chatId: c._id, text, by: { kind: 'person', userId: a.me._id, name: firstName(nameOf(a.me)) } });
      return { message };
    }));

    // The shop's system.
    app.get('/api/business/v1/chats', keyLimit, handle(async (req) => { const { shop } = await fromKey(req); return { chats: await shopChats(shop, ['system', 'waiting', 'person'].includes(req.query.state) ? req.query.state : '') }; }));
    app.get('/api/business/v1/chats/:id/messages', keyLimit, handle(async (req) => { const { shop } = await fromKey(req); const c = await shopChat(shop, req.params.id); return { chat: await chatOut(c, shop), messages: await chatMessages(c, shop) }; }));
    app.post('/api/business/v1/messages', keyLimit, handle(async (req) => { const { biz, shop } = await fromKey(req); const b = req.body || {}; return systemSend(biz, shop, b.chat, { text: b.text }); }));
    app.post('/api/business/v1/payments', keyLimit, handle(async (req) => { const { biz, shop } = await fromKey(req); return systemAsk(biz, shop, req.body || {}); }));
    app.post('/api/business/v1/chats/:id/handover', keyLimit, handle(async (req) => { const { biz, shop } = await fromKey(req); return { chat: await handover(biz, shop, req.params.id, (req.body || {}).reason) }; }));
    app.post('/api/business/mcp', keyLimit, async (req, res) => {
      try {
        const body = req.body;
        if (Array.isArray(body)) { const out = (await Promise.all(body.map((b) => mcp(req, b)))).filter(Boolean); return out.length ? res.json(out) : res.status(202).end(); }
        const out = await mcp(req, body);
        return out ? res.json(out) : res.status(202).end();
      } catch (e) { return send(res, e); }
    });
    app.get('/api/business/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ success: false, message: 'Send MCP requests with POST.' }));
  }

  return { mount, onMessage, tick, start, stop, customerId, checkUrl, signed, ASK_WORDS, MONEY_WORDS, KEY_PREFIX, privateAddress };
}

module.exports = { createHellooBusiness, privateAddress };
