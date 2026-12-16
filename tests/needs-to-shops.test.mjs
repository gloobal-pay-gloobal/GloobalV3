// Needed nearby → the shops that sell it (15 Dec 2026, the founder's loop).
// A new need is told to the nearest shops of that kind within the asker's
// distance, never the asker's own, at most 30 shops a need and 10 needs a
// shop a day. Stand-in collections — no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const mongoose = require('mongoose');
const { createNeeds, needShopKinds } = require('../server/lib/needs');
const bazaar = require('../server/lib/bazaar');
const { looseKey } = require('../server/lib/searchKey');

const same = (a, b) => String(a) === String(b);
const ALWAR = { lat: 27.553, lng: 76.6346 };
const oid = () => new mongoose.Types.ObjectId();
function world(shops) {
  const clock = Date.parse('2026-12-15T10:00:00Z');
  const rows = []; const notes = [];
  const asha = { _id: oid(), fullName: 'Asha' };
  const Need = {
    create: async (d) => { const r = Object.assign({ _id: oid(), createdAt: new Date(clock), save: async () => r }, d); rows.push(r); return r; },
    countDocuments: async () => 0,
  };
  const inBox = (u, f) => { const p = u.creatorProfile.addressParts; const la = f['creatorProfile.addressParts.lat']; const ln = f['creatorProfile.addressParts.lng']; return p.lat >= la.$gte && p.lat <= la.$lte && p.lng >= ln.$gte && p.lng <= ln.$lte; };
  const User = { find: (f) => ({ select: () => ({ limit: () => ({ lean: async () => shops.filter((u) => !same(u._id, f._id.$ne) && u.creatorProfile.addressPublic && inBox(u, f) && f.$or.some((o) => (o['creatorProfile.category'] || o['creatorProfile.category2']).$in.includes(o['creatorProfile.category'] ? u.creatorProfile.category : u.creatorProfile.category2))) }) }) }) };
  const Notification = { create: async (d) => { notes.push(Object.assign({ createdAt: new Date(clock) }, d)); return d; }, countDocuments: async (f) => notes.filter((n) => same(n.userId, f.userId) && n.metadata && n.metadata.needForShop).length };
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
  createNeeds({ User, Need, Notification, rateLimit: () => (q, s, n) => n(), windowMs: 1, currencyOf: async () => 'INR', now: () => clock }).mount(app, (q, s, n) => n());
  const ask = async (body, who = asha) => { let out; const res = { status: () => res, json: (j) => { out = j; return res; } }; await routes['POST /api/needs']({ authUser: who, body: Object.assign({}, ALWAR, body), query: {}, params: {} }, res); await new Promise((r) => setTimeout(r, 20)); return out; };
  return { ask, notes, asha };
}
const shop = (category, dLat, extra = {}) => ({ _id: oid(), shopOwnerId: null, creatorProfile: Object.assign({ category, category2: '', addressPublic: true, addressParts: { lat: ALWAR.lat + dLat, lng: ALWAR.lng } }, extra) });

test('the kind of a need, from its kind and its words', () => {
  assert.deepEqual(needShopKinds({ title: 'x', category: 'food' }, bazaar, looseKey).sort(), ['farm', 'food', 'grocery', 'sweets']);
  assert.ok(needShopKinds({ title: 'maths tuition for class 8', category: 'other' }, bazaar, looseKey).includes('education'));
  assert.ok(needShopKinds({ title: 'cement 10 bags', category: 'other' }, bazaar, looseKey).includes('building'));
  assert.deepEqual(needShopKinds({ title: 'something odd', category: 'other' }, bazaar, looseKey), []);
});

test('a food need reaches food shops nearby, nearest first; not far ones, not other kinds, not hidden addresses', async () => {
  const near = shop('sweets', 0.005); const nearer = shop('food', 0.001); const far = shop('food', 0.2); const wrong = shop('electronics', 0.001); const hidden = shop('food', 0.002, { addressPublic: false });
  const w = world([near, nearer, far, wrong, hidden]);
  assert.equal((await w.ask({ title: 'Fresh paneer every morning', category: 'food', often: 'daily' })).success, true);
  assert.deepEqual(w.notes.map((n) => String(n.userId)), [String(nearer._id), String(near._id)]);
  assert.match(w.notes[0].title, /Needed near your shop · Fresh paneer every morning/);
  assert.match(w.notes[0].message, /under 1 km away.*\(daily\)/);
});

test('never the asker’s own shop; a shop is told at most 10 needs a day', async () => {
  const s = shop('food', 0.001);
  const w = world([s]);
  const mineShop = shop('food', 0.001, {});
  const w2 = world([mineShop]);
  mineShop.shopOwnerId = w2.asha._id;
  await w2.ask({ title: 'Samosa for 20 people', category: 'food' });
  assert.equal(w2.notes.length, 0);
  for (let i = 0; i < 12; i += 1) await w.ask({ title: `Snack number ${i}`, category: 'food' }, { _id: oid(), fullName: `P${i}` });
  assert.equal(w.notes.length, 10);
});
