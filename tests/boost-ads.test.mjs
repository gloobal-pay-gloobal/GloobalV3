// A boosted Soocial post (15 Dec 2026): Ads & Earn's money path with one
// fixed price for everyone, aimed at a place (near, towns, states, the
// country), and never shown in Ads & Earn itself. Stand-in collections and a
// stand-in send route, as in ads-earn.test.mjs. No database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const mongoose = require('mongoose');

const get = (o, path) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
const eq = (a, b) => (a == null && b == null) || (a != null && b != null && String(a) === String(b));
const val = (doc, e) => (typeof e === 'string' && e[0] === '$' ? get(doc, e.slice(1)) : e && e.$add ? e.$add.reduce((t, x) => t + val(doc, x), 0) : e && e.$subtract ? val(doc, e.$subtract[0]) - val(doc, e.$subtract[1]) : e);
function match(doc, q) {
  return Object.entries(q).every(([k, c]) => {
    if (k === '$or') return c.some((s) => match(doc, s));
    if (k === '$expr') { const one = (e) => { const [[op, x]] = Object.entries(e); if (op === '$and') return x.every(one); const [a, b] = x; return op === '$gte' ? val(doc, a) >= val(doc, b) : val(doc, a) <= val(doc, b); }; return one(c); }
    const v = get(doc, k);
    if (c && typeof c === 'object' && !(c instanceof Date) && !(c instanceof mongoose.Types.ObjectId)) {
      return Object.entries(c).every(([op, x]) => {
        if (op === '$in') return x.some((y) => eq(v, y));
        if (op === '$nin') return !x.some((y) => eq(v, y));
        if (op === '$lt') return v < x;
        if (op === '$gte') return v >= x;
        if (op === '$gt') return v > x;
        if (op === '$lte') return v != null && v <= x;
        if (op === '$ne') return !eq(v, x);
        throw new Error('op ' + op);
      });
    }
    return eq(v, c);
  });
}
function model(defaults = {}) {
  const rows = [];
  const wrap = (r) => Object.assign(r, { toObject: () => ({ ...r }), save: async () => r });
  const q = (list, one) => { let out = list; const api = { select: () => api, lean: () => api, limit: (n) => { out = out.slice(0, n); return api; }, sort: (s) => { const ks = Object.entries(s); out = [...out].sort((a, b) => { for (const [k, d] of ks) { if (get(a, k) > get(b, k)) return d; if (get(a, k) < get(b, k)) return -d; } return 0; }); return api; }, then: (a, b) => Promise.resolve(one ? out[0] || null : out).then(a, b) }; return api; };
  const apply = (r, u) => { Object.assign(r, u.$set || {}); for (const [k, n] of Object.entries(u.$inc || {})) r[k] = Math.round(((r[k] || 0) + n) * 1000) / 1000; r.updatedAt = new Date(); };
  return {
    rows,
    find: (f = {}) => q(rows.filter((r) => match(r, f))),
    findOne: (f = {}) => q(rows.filter((r) => match(r, f)), true),
    findById: (id) => q(rows.filter((r) => eq(r._id, id)), true),
    exists: async (f) => (rows.some((r) => match(r, f)) ? { _id: 1 } : null),
    create: async (d) => { if (d.campaign && rows.some((r) => eq(r.campaign, d.campaign) && eq(r.viewer, d.viewer))) { const e = new Error('dup'); e.code = 11000; throw e; } const r = wrap({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date(), ...JSON.parse(JSON.stringify(defaults)), ...d }); rows.push(r); return r; },
    updateMany: async (f, u) => { rows.filter((x) => match(x, f)).forEach((r) => apply(r, u)); return {}; },
    updateOne: async (f, u, o = {}) => { let r = rows.find((x) => match(x, f)); if (!r && o.upsert) { r = wrap({ _id: new mongoose.Types.ObjectId(), ...(u.$setOnInsert || {}) }); rows.push(r); } if (r) apply(r, u); return {}; },
    findOneAndUpdate: (f, u) => { const r = rows.find((x) => match(x, f)); if (r) apply(r, u); return q(r ? [r] : [], true); },
    aggregate: async () => [],
  };
}
const stub = (rel, exp) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports: exp }; return exp; };
const Campaign = stub('./models/AdCampaign', model({ spent: 0, views: 0, fullViews: 0, status: 'active', stopReason: '', topics: [] }));
const View = stub('./models/AdView', model({ status: 'started', tries: 0, reserved: false, liked: null, referenceId: '', amount: 0, watched: 0, full: false }));
stub('./models/AdPrefs', model());
const Media = stub('./models/SocialMedia', model({ post: null, ad: null }));
stub('./models/Notification', { create: async () => ({}) });
stub('./models/AccountHold', { findOne: () => ({ select: () => ({ lean: async () => null }) }) });
const Prefs = require('./models/AdPrefs');
const User = model();

const id = () => new mongoose.Types.ObjectId();
const brand = { _id: id(), symbolId: 'BRAND', countryIso: 'IN' };
const asha = { _id: id(), symbolId: 'ASHA1', countryIso: 'IN' };
const ravi = { _id: id(), symbolId: 'RAVI1', countryIso: 'IN' };
const brandShop = { _id: id(), symbolId: 'BSHOP', countryIso: 'IN', shopOwnerId: brand._id };
User.rows.push(brand, asha, ravi, brandShop);

const ads = require('./lib/ads.js');
ads.configureAds({ AUTH_TOKEN_SECRET: 'a-secret-for-tests-only-0123456789', PORT: 1, issueAuthToken: (u) => `tok-${u.symbolId}` });
let pinOk = true;
const made = ads.createAds({ User, rateLimit: () => (q, s, n) => n(), windowMs: 1000, currencyOf: async () => 'INR', checkPin: async () => (pinOk ? { ok: true } : { ok: false, status: 401, message: 'That PIN is not right.' }) });
const routes = {};
const app = new Proxy({}, { get: (_, verb) => (path, ...fns) => { routes[`${verb} ${path}`] = fns; } });
made.mount(app, (req, res, next) => { req.authUser = req._who; next(); });
const call = (route, who, { params = {}, body = {}, query = {} } = {}) => new Promise((resolve) => {
  const fns = routes[route]; assert.ok(fns, route);
  const req = { params, body, query, headers: {}, _who: who };
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
  const run = (i) => (i < fns.length ? fns[i](req, res, () => run(i + 1)) : null);
  run(0);
});
// The send route's stand-in: records what it was asked, answers as told.
let pay = { status: 201, body: { success: true, transaction: { referenceId: 'GLOOBAL-TXN-1' } } };
const sent = [];
globalThis.fetch = async (url, init) => { sent.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return { status: pay.status, json: async () => pay.body }; };


const watched = (campaignId, viewer, secondsAgo) => { const v = View.rows.find((x) => eq(x.campaign, campaignId) && eq(x.viewer, viewer._id)); v.startedAt = new Date(Date.now() - secondsAgo * 1000); return v; };
// Alwar (27.5625, 76.625), Jaipur (26.9196, 75.7878), Mumbai (19.076, 72.8777).
const ALWAR = { lat: 27.5625, lng: 76.625 }; const JAIPUR = { lat: 26.9196, lng: 75.7878 }; const MUMBAI = { lat: 19.076, lng: 72.8777 };
const boost = async (place, over = {}) => Campaign.create({ owner: brand._id, title: 'Boost · New shop', media: { id: id(), kind: 'photo' }, seconds: 5, topics: [], near: { lat: null, lng: null, km: 0 }, post: id(), place: Object.assign({ cities: [], states: [], country: 'IN', label: '' }, place), currency: 'INR', maxPerView: 0.5, budget: 50, mandateAt: new Date(), hashtags: [], days: 7, endsAt: new Date(Date.now() + 7 * 864e5), tz: 0, dayKey: '', daySpent: 0, ...over });
const q = (at) => (at ? { lat: String(at.lat), lng: String(at.lng) } : {});

test('a boost is never shown in Ads & Earn', async () => {
  const b = await boost({ kind: 'country' });
  await call('put /api/ads/prefs', asha, { body: { price: 0.1, topics: [] } });
  assert.equal((await call('get /api/ads/next', asha)).body.ad, null);
  b.status = 'ended';
});

test('the place: near, a town (and 15 km round it), a state, the country', () => {
  const places = require('./lib/boostPlaces.js');
  const alwar = places.search('IN', 'city', 'Alwar')[0];
  const near = { near: { lat: ALWAR.lat, lng: ALWAR.lng, km: 10 }, place: { kind: 'near' } };
  assert.ok(ads.inReach(near, { lat: 27.6, lng: 76.6 }, 'IN')); assert.ok(!ads.inReach(near, JAIPUR, 'IN')); assert.ok(!ads.inReach(near, null, 'IN'));
  const town = { place: { kind: 'city', cities: [alwar.id], country: 'IN' } };
  assert.ok(ads.inReach(town, ALWAR, 'IN')); assert.ok(ads.inReach(town, { lat: 27.65, lng: 76.65 }, 'IN'), 'just outside, within 15 km');
  assert.ok(!ads.inReach(town, JAIPUR, 'IN')); assert.ok(!ads.inReach(town, null, 'IN'), 'no place shared: not shown');
  const raj = { place: { kind: 'state', states: ['IN.24'], country: 'IN' } };
  assert.ok(ads.inReach(raj, JAIPUR, 'IN')); assert.ok(ads.inReach(raj, ALWAR, 'IN')); assert.ok(!ads.inReach(raj, MUMBAI, 'IN'));
  const india = { place: { kind: 'country', country: 'IN' } };
  assert.ok(ads.inReach(india, null, 'IN'), 'the whole country needs no place'); assert.ok(!ads.inReach(india, null, 'NP'));
});

test('watching a boost pays its one fixed price, whatever the viewer asks in Ads & Earn', async () => {
  const b = await boost({ kind: 'state', states: ['IN.24'] });
  await call('put /api/ads/prefs', ravi, { body: { price: 3 } });
  assert.equal((await call('post /api/ads/:id/start', ravi, { params: { id: String(b._id) }, query: q(MUMBAI) })).status, 404, 'out of the state');
  const st = await call('post /api/ads/:id/start', ravi, { params: { id: String(b._id) }, query: q(JAIPUR) });
  assert.equal(st.status, 200); assert.equal(st.body.price, 0.5, 'the boost price, not the 3 they ask for ads');
  assert.equal(View.rows.find((v) => eq(v.campaign, b._id)).town, 'Jaipur', 'the town, for the poster’s counts');
  watched(b._id, ravi, 6);
  sent.length = 0;
  const cl = await call('post /api/ads/:id/claim', ravi, { params: { id: String(b._id) } });
  assert.equal(cl.body.paid, true); assert.equal(cl.body.amount, 0.5);
  assert.equal(sent[0].body.amount, 0.5); assert.equal(sent[0].body.receiverSymbolId, 'RAVI1');
  assert.match(sent[0].body.note, /^Boosted post watched/);
  assert.equal((await call('post /api/ads/:id/start', ravi, { params: { id: String(b._id) }, query: q(JAIPUR) })).body.code, 'seen', 'once per person');
  assert.equal((await call('post /api/ads/:id/start', brandShop, { params: { id: String(b._id) }, query: q(JAIPUR) })).status, 404, 'never the poster’s own shop');
  b.status = 'ended';
});

test('a boost ends when what is left would not pay one more person', async () => {
  const b = await boost({ kind: 'country' }, { budget: 0.75, days: 1 });
  const st = await call('post /api/ads/:id/start', asha, { params: { id: String(b._id) } });
  assert.equal(st.status, 200, JSON.stringify(st.body));
  watched(b._id, asha, 6);
  pay = { status: 201, body: { success: true, transaction: { referenceId: 'R2' } } };
  assert.equal((await call('post /api/ads/:id/claim', asha, { params: { id: String(b._id) } })).body.paid, true);
  assert.equal(b.status, 'ended'); assert.equal(b.stopReason, 'done');
});
