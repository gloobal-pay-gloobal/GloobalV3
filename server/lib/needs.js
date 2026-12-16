// GLOOBAL बाज़ार · Needed nearby: the demand side of the market.
//
// Shops and Used say what is on offer. This says what people are asking
// for and cannot find: one line, a kind, how often, and roughly where.
// Others near them add themselves with one tap ("I need this too"), so the
// list reads as how many people want a thing nearby — which is what
// somebody deciding what to sell, cook, repair or teach needs to know.
// Anyone who can supply a need says so, and everybody who asked is told.
//
// Nothing here moves or holds money, and GLOOBAL keeps 0%.
//
//   POST /api/needs                     ask for something
//   GET  /api/needs?cat&q&km&lat&lng    what is needed within km (5 at most) of lat,lng, most wanted first
//   GET  /api/needs/mine                what I asked for or joined, with who can supply
//   POST /api/needs/:id/too             I need this too (again: not any more)
//   POST /api/needs/:id/supply          I can supply this { note }
//   POST /api/needs/:id/close           the asker: found | remove
//   POST /api/needs/:id/again           the asker: still needed, 30 more days
//   POST /api/needs/:id/report          three different people hide it
const mongoose = require('mongoose');

const CATEGORIES = ['food', 'daily', 'repair', 'home', 'health', 'learning', 'transport', 'other'];
const OFTEN = ['once', 'weekly', 'daily'];
const LIVE_DAYS = 30;
// Nearby means nearby: a reader sees asks within this of where they stand,
// never further, and never without saying where they are.
const MAX_KM = 5;
const OPEN_AT_ONCE = 5;
const OFFERS_PER_NEED = 20;
const REPORTS_TO_HIDE = 3;
// The same short list Used refuses: things that may not be asked for here.
const NOT_ALLOWED = /\b(gun|guns|pistol|revolver|rifle|ammunition|bullets?|explosives?|ganja|charas|cocaine|heroin|mdma|opium|ivory|kidney|sim\s*cards?\s*(bulk|lot)|aadhaar\s*card|pan\s*card|passport|answer\s*key)\b/i;

const oid = (v) => (mongoose.Types.ObjectId.isValid(String(v || '')) ? new mongoose.Types.ObjectId(String(v)) : null);
const sameId = (a, b) => String(a || '') === String(b || '');
const clean = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (v) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) && n >= 1 && n <= 1e8 ? n : 0; };
function kmBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function placeOf(lat, lng) {
  const a = Number(lat); const b = Number(lng);
  if (lat === undefined || lat === null || lat === '' || !Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lng: b };
}
// About 100 m, so a need never holds a doorstep.
const roundPlace = (p) => (p ? { lat: Math.round(p.lat * 1000) / 1000, lng: Math.round(p.lng * 1000) / 1000 } : { lat: null, lng: null });
const hasPlace = (n) => Boolean(n.place && n.place.lat !== null && n.place.lat !== undefined);
// Most wanted first; between equals, the newer one.
const byWanted = (a, b) => (b.wants.length - a.wants.length) || (new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

// Shops a need is told to (15 Dec 2026, the founder's loop: what people ask
// for nearby should reach the shops that sell it). By the need's kind, and
// by the words in it matched against the बाज़ार's category words.
const NEED_KIND_SHOPS = {
  food: ['food', 'sweets', 'grocery', 'farm'], daily: ['grocery', 'home'], repair: ['repair', 'work', 'building', 'electronics'],
  home: ['home', 'building', 'work'], health: ['health', 'beauty'], learning: ['education'], transport: ['travel'], other: [],
};
const NEED_SHOPS_TOLD = 30;      // at most this many shops told about one need
const NEED_SHOP_DAY_CAP = 10;    // and a shop is told at most this many needs a day
function needShopKinds(need, bazaar, looseKey) {
  const out = new Set(NEED_KIND_SHOPS[need.category] || []);
  const words = String(need.title || '').split(/[\s.,]+/).map(looseKey).filter((w) => w.length >= 4);
  for (const [cat, list] of Object.entries(bazaar.BAZAAR_CATEGORY_WORDS)) {
    const keys = list.concat([cat]).map(looseKey).filter((k) => k.length >= 4);
    if (words.some((w) => keys.some((k) => k === w || (w.length >= 5 && k.startsWith(w)) || (k.length >= 5 && w.startsWith(k))))) out.add(cat);
  }
  out.delete('other'); out.delete('community'); out.delete('creator');
  return [...out];
}

function createNeeds({ User, Need = require('../models/Need'), Notification = require('../models/Notification'), rateLimit, windowMs, currencyOf, now = () => Date.now() }) {
  const needsRead = rateLimit({ name: 'needs-read', max: 600, windowMs });
  const needsWrite = rateLimit({ name: 'needs-write', max: 60, windowMs });
  const open = (extra = {}) => Object.assign({ status: 'open', expiresAt: { $gt: new Date(now()) } }, extra);

  async function people(ids) {
    const uniq = [...new Set(ids.map(String))].map(oid).filter(Boolean);
    const users = uniq.length ? await User.find({ _id: { $in: uniq } }).select('_id symbolId fullName').lean() : [];
    return new Map(users.map((u) => [String(u._id), u]));
  }
  const personOut = (u) => (u ? { accountId: String(u._id), gloobalId: u.symbolId || '', name: u.fullName || '' } : null);
  // What a reader gets. Who else needs it is a number, never names; who
  // can supply it is named only to the people who asked.
  function needOut(n, meId, where, who) {
    const mine = sameId(n.owner, meId);
    const too = !mine && n.wants.some((w) => sameId(w, meId));
    const asked = mine || too;
    const supplying = n.offers.some((o) => sameId(o.by, meId));
    const expired = n.status === 'open' && new Date(n.expiresAt).getTime() <= now();
    return Object.assign({
      id: String(n._id), title: n.title, category: n.category, often: n.often, price: n.price || 0, currency: n.currency,
      area: n.area || '', km: where && hasPlace(n) ? Math.round(kmBetween(where, n.place) * 10) / 10 : null,
      people: n.wants.length, suppliers: n.offers.length,
      status: expired ? 'expired' : n.status, at: n.createdAt, mine, too, supplying,
    }, asked && who ? {
      offers: n.offers.map((o) => ({ person: personOut(who.get(String(o.by))), note: o.note || '', at: o.at })).filter((o) => o.person),
    } : {}, mine ? { daysLeft: Math.max(0, Math.ceil((new Date(n.expiresAt).getTime() - now()) / 864e5)) } : {});
  }

  function mount(app, requireAuth) {
    const fail = (res, where, error) => { console.error(`Needs ${where} error:`, error); return res.status(500).json({ success: false, message: 'Something went wrong. Try again.' }); };
    const whereOf = (req) => placeOf(req.query.lat, req.query.lng);
    const gone = (res) => res.status(404).json({ success: false, code: 'gone', message: 'That is not here any more.' });
    const findOpen = async (req) => { const id = oid(req.params.id); const n = id ? await Need.findById(id) : null; return n && n.status === 'open' && new Date(n.expiresAt).getTime() > now() ? n : null; };

    // A new need is told to the nearest shops that sell that kind of thing,
    // within the same distance its asker reaches; never the asker's own.
    async function tellShops(n, me) {
      const bazaar = require('./bazaar');
      const { looseKey } = require('./searchKey');
      const kinds = needShopKinds(n, bazaar, looseKey);
      if (!kinds.length || !n.place || n.place.lat == null) return 0;
      const box = bazaar.bazaarBoundingBox(n.place.lat, n.place.lng, MAX_KM);
      const rows = await User.find({
        _id: { $ne: me._id }, shopOwnerId: { $ne: me._id },
        'creatorProfile.addressPublic': true,
        'creatorProfile.addressParts.lat': { $gte: box.minLat, $lte: box.maxLat }, 'creatorProfile.addressParts.lng': { $gte: box.minLng, $lte: box.maxLng },
        $or: [{ 'creatorProfile.category': { $in: kinds } }, { 'creatorProfile.category2': { $in: kinds } }],
      }).select('_id shopOwnerId creatorProfile.addressParts creatorProfile.handle').limit(300).lean();
      const near = rows
        .map((u) => ({ u, m: bazaar.bazaarDistanceM(n.place.lat, n.place.lng, u.creatorProfile.addressParts.lat, u.creatorProfile.addressParts.lng) }))
        .filter((x) => x.m <= MAX_KM * 1000 && !(x.u.shopOwnerId && sameId(x.u.shopOwnerId, me._id)))
        .sort((a, b) => a.m - b.m).slice(0, NEED_SHOPS_TOLD);
      const since = new Date(now() - 864e5);
      let told = 0;
      for (const { u, m } of near) {
        const today = await Notification.countDocuments({ userId: u._id, 'metadata.needForShop': true, createdAt: { $gte: since } });
        if (today >= NEED_SHOP_DAY_CAP) continue;
        const km = m < 1000 ? 'under 1 km' : `${Math.round(m / 100) / 10} km`;
        await Notification.create({
          userId: u._id, type: 'offer', title: `Needed near your shop · ${n.title}`.slice(0, 100),
          message: `Someone ${km} away is looking for this${n.often !== 'once' ? ` (${n.often})` : ''}. If you have it, answer in GLOOBAL बाज़ार → Needed nearby.`,
          metadata: { needId: String(n._id), needForShop: true },
        }).catch(() => {});
        told += 1;
      }
      return told;
    }

    app.post('/api/needs', needsWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser; const b = req.body || {};
        const title = clean(b.title, 80);
        if (title.length < 3) return res.status(400).json({ success: false, code: 'title', message: 'Say what you need in a few words.' });
        if (NOT_ALLOWED.test(title)) return res.status(400).json({ success: false, code: 'not_allowed', message: 'That cannot be asked for here.' });
        // An ask with no place could be shown to nobody near, so it is not taken.
        const place = placeOf(b.lat, b.lng);
        if (!place) return res.status(400).json({ success: false, code: 'place', message: `Turn on location first, so people within ${MAX_KM} km can see your ask.` });
        const openNow = await Need.countDocuments(open({ owner: me._id }));
        if (openNow >= OPEN_AT_ONCE) return res.status(400).json({ success: false, code: 'too_many', message: `You can have ${OPEN_AT_ONCE} needs open at a time. Close one first.` });
        const n = await Need.create({
          owner: me._id, title, category: CATEGORIES.includes(b.category) ? b.category : 'other', often: OFTEN.includes(b.often) ? b.often : 'once',
          price: money(b.price), currency: await currencyOf(me), area: clean(b.area, 60), place: roundPlace(place),
          wants: [me._id], offers: [], status: 'open', expiresAt: new Date(now() + LIVE_DAYS * 864e5), reports: [],
        });
        tellShops(n, me).catch((e) => console.error('needs → shops:', e.message));
        return res.json({ success: true, need: needOut(n, me._id, null, new Map()) });
      } catch (error) { return fail(res, 'ask', error); }
    });

    app.get('/api/needs', needsRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser; const where = whereOf(req);
        const cat = String(req.query.cat || '');
        // No place given: nothing is near. Further than 5 km is not asked for.
        if (!where) return res.json({ success: true, zeroFee: true, needPlace: true, maxKm: MAX_KM, people: 0, needs: [] });
        const asked = Number(req.query.km);
        const km = Number.isFinite(asked) && asked > 0 ? Math.min(asked, MAX_KM) : MAX_KM;
        const q = clean(req.query.q, 40);
        const f = open({ currency: await currencyOf(me) });
        if (CATEGORIES.includes(cat)) f.category = cat;
        if (q.length >= 2) f.title = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        let rows = await Need.find(f).sort({ createdAt: -1 }).limit(600).lean();
        // The reader's place is used for this answer alone.
        rows = rows.filter((n) => hasPlace(n) && kmBetween(where, n.place) <= km);
        const total = rows.reduce((s, n) => s + n.wants.length, 0);
        rows = rows.sort(byWanted).slice(0, 40);
        const who = await people(rows.filter((n) => n.wants.some((w) => sameId(w, me._id))).flatMap((n) => n.offers.map((o) => o.by)));
        return res.json({ success: true, zeroFee: true, km, maxKm: MAX_KM, people: total, needs: rows.map((n) => needOut(n, me._id, where, who)) });
      } catch (error) { return fail(res, 'browse', error); }
    });

    app.get('/api/needs/mine', needsRead, requireAuth, async (req, res) => {
      try {
        const me = req.authUser;
        const rows = await Need.find({ wants: me._id, status: { $in: ['open', 'found'] } }).sort({ createdAt: -1 }).limit(60).lean();
        const who = await people(rows.flatMap((n) => n.offers.map((o) => o.by)));
        return res.json({ success: true, needs: rows.map((n) => needOut(n, me._id, null, who)) });
      } catch (error) { return fail(res, 'mine', error); }
    });

    // I need this too. Tapped again, it takes me off. The asker stays on.
    app.post('/api/needs/:id/too', needsWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser; const n = await findOpen(req);
        if (!n) return gone(res);
        if (sameId(n.owner, me._id)) return res.status(400).json({ success: false, code: 'own', message: 'This is your own ask.' });
        const at = n.wants.findIndex((w) => sameId(w, me._id));
        if (at >= 0) n.wants.splice(at, 1); else n.wants.push(me._id);
        await n.save();
        return res.json({ success: true, need: needOut(n, me._id, null, await people(n.offers.map((o) => o.by))) });
      } catch (error) { return fail(res, 'too', error); }
    });

    // I can supply this: one line each, and everybody who asked is told.
    app.post('/api/needs/:id/supply', needsWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser; const n = await findOpen(req);
        if (!n) return gone(res);
        if (n.wants.some((w) => sameId(w, me._id))) return res.status(400).json({ success: false, code: 'asked', message: 'You asked for this yourself.' });
        const note = clean(req.body && req.body.note, 140);
        if (NOT_ALLOWED.test(note)) return res.status(400).json({ success: false, code: 'not_allowed', message: 'That cannot be offered here.' });
        const had = n.offers.find((o) => sameId(o.by, me._id));
        if (had) { had.note = note; had.at = new Date(now()); } else {
          if (n.offers.length >= OFFERS_PER_NEED) return res.status(400).json({ success: false, code: 'full', message: 'Enough people have already answered this one.' });
          n.offers.push({ by: me._id, note, at: new Date(now()) });
        }
        await n.save();
        if (!had) {
          const name = me.fullName || 'Somebody';
          await Promise.all(n.wants.map((w) => Notification.create({
            userId: w, type: 'offer', title: `${name} can supply · ${n.title}`.slice(0, 100),
            message: note ? `"${note}" — open Needed nearby in GLOOBAL बाज़ार to see them.` : 'Open Needed nearby in GLOOBAL बाज़ार to see them.',
            metadata: { needId: String(n._id), by: String(me._id) },
          }).catch(() => {})));
        }
        return res.json({ success: true, told: had ? 0 : n.wants.length, need: needOut(n, me._id, null, new Map()) });
      } catch (error) { return fail(res, 'supply', error); }
    });

    app.post('/api/needs/:id/close', needsWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser; const id = oid(req.params.id);
        const n = id ? await Need.findById(id) : null;
        if (!n || !sameId(n.owner, me._id) || n.status === 'removed') return gone(res);
        n.status = req.body && req.body.how === 'found' ? 'found' : 'removed';
        await n.save();
        return res.json({ success: true, status: n.status });
      } catch (error) { return fail(res, 'close', error); }
    });

    // Still needed: thirty more days from today.
    app.post('/api/needs/:id/again', needsWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser; const id = oid(req.params.id);
        const n = id ? await Need.findById(id) : null;
        if (!n || !sameId(n.owner, me._id) || n.status !== 'open') return gone(res);
        n.expiresAt = new Date(now() + LIVE_DAYS * 864e5);
        await n.save();
        return res.json({ success: true, need: needOut(n, me._id, null, await people(n.offers.map((o) => o.by))) });
      } catch (error) { return fail(res, 'again', error); }
    });

    app.post('/api/needs/:id/report', needsWrite, requireAuth, async (req, res) => {
      try {
        const me = req.authUser; const n = await findOpen(req);
        if (!n || sameId(n.owner, me._id)) return gone(res);
        if (!n.reports.some((r) => sameId(r, me._id))) n.reports.push(me._id);
        if (n.reports.length >= REPORTS_TO_HIDE) n.status = 'hidden';
        await n.save();
        return res.json({ success: true });
      } catch (error) { return fail(res, 'report', error); }
    });
  }

  return { mount };
}

module.exports = { needShopKinds, NEED_KIND_SHOPS, createNeeds, CATEGORIES, OFTEN, LIVE_DAYS, OPEN_AT_ONCE, REPORTS_TO_HIDE, MAX_KM };
