// GLOOBAL बाज़ार · Needed nearby (29 Nov): the demand side. An ask is one
// line; others add themselves with one tap and the list is ordered by how
// many want a thing; within a distance when the reader gives a place; who
// can supply is named only to the people who asked, and every one of them
// is told once. Stand-in collections — no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const mongoose = require('mongoose');
const { createNeeds, OPEN_AT_ONCE, MAX_KM } = require('../server/lib/needs');

const same = (a, b) => String(a) === String(b);
const HERE = { lat: 27.553, lng: 76.6346 };
function world() {
  let clock = Date.parse('2026-11-29T10:00:00Z');
  const rows = []; const notes = [];
  const users = ['Asha', 'Bharat', 'Chetan', 'Divya', 'Esha'].map((fullName, i) => ({ _id: new mongoose.Types.ObjectId(), fullName, symbolId: `ID${i}` }));
  const hit = (r, f) => Object.entries(f).every(([k, c]) => {
    const v = r[k];
    if (c instanceof RegExp) return c.test(String(v));
    if (c && c.$gt) return v > c.$gt;
    if (c && c.$in) return c.$in.some((x) => same(x, v));
    if (Array.isArray(v)) return v.some((x) => same(x, c));
    return same(v, c);
  });
  const wrap = (r) => Object.assign(r, { save: async () => r });
  const Need = {
    create: async (d) => { clock += 1000; const r = wrap(Object.assign({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(clock) }, d)); rows.push(r); return r; },
    countDocuments: async (f) => rows.filter((r) => hit(r, f)).length,
    findById: async (id) => rows.find((r) => same(r._id, id)) || null,
    find: (f) => { let out = rows.filter((r) => hit(r, f)); const q = { sort: () => { out = out.slice().sort((a, b) => b.createdAt - a.createdAt); return q; }, limit: (n) => { out = out.slice(0, n); return q; }, lean: async () => out }; return q; },
  };
  const User = { find: (f) => ({ select: () => ({ lean: async () => users.filter((u) => f._id.$in.some((x) => same(x, u._id))) }) }) };
  const Notification = { create: async (d) => { notes.push(d); return d; } };
  const routes = {};
  const app = { get: (p, ...h) => { routes[`GET ${p}`] = h[h.length - 1]; }, post: (p, ...h) => { routes[`POST ${p}`] = h[h.length - 1]; } };
  createNeeds({ User, Need, Notification, rateLimit: () => (q, s, n) => n(), windowMs: 1, currencyOf: async () => 'INR', now: () => clock }).mount(app, (q, s, n) => n());
  // Everybody here stands in Alwar unless a test says where (or `bare`).
  const call = async (who, route, { body = {}, query = {}, id = '', bare = false } = {}) => {
    if (!bare && route === 'POST /api/needs' && body.lat === undefined) body = Object.assign({}, HERE, body);
    if (!bare && route === 'GET /api/needs' && query.lat === undefined) query = Object.assign({}, HERE, query);
    let status = 200; let out = null;
    const res = { status: (c) => { status = c; return res; }, json: (j) => { out = j; return res; } };
    await routes[route]({ authUser: users[who], body, query, params: { id } }, res);
    return Object.assign({ status }, out);
  };
  return { call, rows, notes, users, tick: (ms) => { clock += ms; } };
}
const ALWAR = { lat: 27.553, lng: 76.6346 };

test('an ask is one line, rounded to about 100 m, and opens for 30 days with its asker counted', async () => {
  const w = world();
  const r = await w.call(0, 'POST /api/needs', { body: { title: '  Fresh   paneer every morning ', category: 'food', often: 'daily', price: 380, area: 'Scheme 2, Alwar', lat: 27.55312345, lng: 76.63456789 } });
  assert.equal(r.success, true);
  assert.equal(r.need.title, 'Fresh paneer every morning');
  assert.deepEqual([r.need.people, r.need.mine, r.need.daysLeft, r.need.often, r.need.price], [1, true, 30, 'daily', 380]);
  assert.deepEqual(w.rows[0].place, { lat: 27.553, lng: 76.635 });
  assert.equal((await w.call(0, 'POST /api/needs', { body: { title: 'ab' } })).code, 'title');
  assert.equal((await w.call(0, 'POST /api/needs', { body: { title: 'need a pistol' } })).code, 'not_allowed');
});

test(`no more than ${OPEN_AT_ONCE} asks open at a time`, async () => {
  const w = world();
  for (let i = 0; i < OPEN_AT_ONCE; i += 1) assert.equal((await w.call(0, 'POST /api/needs', { body: { title: `Thing number ${i}` } })).success, true);
  assert.equal((await w.call(0, 'POST /api/needs', { body: { title: 'One more thing' } })).code, 'too_many');
});

test('I need this too adds one tap at a time; the list is most wanted first, within the distance asked', async () => {
  const w = world();
  const paneer = (await w.call(0, 'POST /api/needs', { body: Object.assign({ title: 'Fresh paneer', category: 'food' }, ALWAR) })).need;
  const cycle = (await w.call(1, 'POST /api/needs', { body: Object.assign({ title: 'Cycle repair', category: 'repair' }, ALWAR) })).need;
  await w.call(2, 'POST /api/needs', { body: { title: 'Tuition for class 8', category: 'learning', lat: 28.61, lng: 77.2 } });
  assert.equal((await w.call(0, 'POST /api/needs/:id/too', { id: paneer.id })).code, 'own');
  assert.equal((await w.call(2, 'POST /api/needs/:id/too', { id: paneer.id })).need.people, 2);
  assert.equal((await w.call(3, 'POST /api/needs/:id/too', { id: paneer.id })).need.people, 3);
  const near = await w.call(3, 'GET /api/needs', { query: Object.assign({ km: 5 }, ALWAR) });
  assert.deepEqual(near.needs.map((n) => [n.title, n.people, n.too]), [['Fresh paneer', 3, true], ['Cycle repair', 1, false]]);
  assert.equal(near.people, 4, 'four asks within 5 km');
  assert.ok(near.needs.every((n) => n.km !== null && n.km < 1 && !('place' in n) && !('owner' in n)), 'a distance, never the place or who');
  assert.deepEqual((await w.call(3, 'GET /api/needs', { query: { cat: 'repair' } })).needs.map((n) => n.id), [cycle.id]);
  assert.deepEqual((await w.call(3, 'GET /api/needs', { query: { q: 'cycl' } })).needs.map((n) => n.title), ['Cycle repair']);
  assert.deepEqual((await w.call(3, 'GET /api/needs', { query: { q: 'tuit' } })).needs, [], 'Delhi is not nearby');
  // Tapped again, it takes them off.
  assert.equal((await w.call(3, 'POST /api/needs/:id/too', { id: paneer.id })).need.people, 2);
});

test(`nearby means nearby: ${MAX_KM} km at most, from the reader's own place, and no ask without a place (30 Nov)`, async () => {
  const w = world();
  // About 1.1 km, 4.4 km and 7.8 km north of the reader.
  for (const [title, lat] of [['One km away', 27.563], ['Four km away', 27.593], ['Eight km away', 27.623]]) await w.call(0, 'POST /api/needs', { body: { title, lat, lng: 76.6346 } });
  const titles = async (query) => (await w.call(1, 'GET /api/needs', { query })).needs.map((n) => n.title).sort();
  assert.deepEqual(await titles({ km: 2 }), ['One km away']);
  assert.deepEqual(await titles({ km: 5 }), ['Four km away', 'One km away']);
  assert.deepEqual(await titles({}), ['Four km away', 'One km away'], 'no distance asked: 5 km');
  assert.deepEqual(await titles({ km: 25 }), ['Four km away', 'One km away'], 'more than 5 km is not given');
  assert.deepEqual(await titles({ km: 0 }), ['Four km away', 'One km away'], 'there is no "anywhere"');
  const nowhere = await w.call(1, 'GET /api/needs', { query: {}, bare: true });
  assert.deepEqual([nowhere.needPlace, nowhere.needs.length, nowhere.people, nowhere.maxKm], [true, 0, 0, 5], 'without a place nothing is near');
  const noPlace = await w.call(0, 'POST /api/needs', { body: { title: 'Somewhere unknown' }, bare: true });
  assert.deepEqual([noPlace.status, noPlace.code], [400, 'place']);
  assert.equal(w.rows.length, 3);
  const ui = readFileSync(new URL('../frontend/features/needs/needs.jsx', import.meta.url), 'utf8');
  assert.match(ui, /var NEED_RADII = \[1, 2, 5\];/);
  assert.ok(!ui.includes('Anywhere') && !ui.includes('in your country'), 'no "anywhere" on the screen');
  assert.match(ui, /useEffectNd\(\(\) => \{ findPlace\(\); \}, \[\]\);/, 'it looks for where you are on opening');
  assert.match(ui, /data-testid="needs-no-place"/);
});

test('I can supply tells everybody who asked, once; only they see who', async () => {
  const w = world();
  const paneer = (await w.call(0, 'POST /api/needs', { body: { title: 'Fresh paneer' } })).need;
  await w.call(1, 'POST /api/needs/:id/too', { id: paneer.id });
  assert.equal((await w.call(1, 'POST /api/needs/:id/supply', { id: paneer.id, body: { note: 'x' } })).code, 'asked');
  const s = await w.call(2, 'POST /api/needs/:id/supply', { id: paneer.id, body: { note: 'Fresh every morning, 7 am' } });
  assert.deepEqual([s.success, s.told, s.need.supplying, s.need.suppliers], [true, 2, true, 1]);
  assert.equal(w.notes.length, 2);
  assert.deepEqual(w.notes.map((n) => [String(n.userId), n.type, n.title]), [[String(w.users[0]._id), 'offer', 'Chetan can supply · Fresh paneer'], [String(w.users[1]._id), 'offer', 'Chetan can supply · Fresh paneer']]);
  // Changing the line tells nobody again.
  assert.equal((await w.call(2, 'POST /api/needs/:id/supply', { id: paneer.id, body: { note: 'Also curd' } })).told, 0);
  assert.equal(w.notes.length, 2);
  const mine = await w.call(1, 'GET /api/needs/mine');
  assert.deepEqual(mine.needs[0].offers.map((o) => [o.person.name, o.note]), [['Chetan', 'Also curd']]);
  const stranger = (await w.call(3, 'GET /api/needs', { query: {} })).needs[0];
  assert.equal(stranger.suppliers, 1);
  assert.equal(stranger.offers, undefined, 'somebody who did not ask sees a number only');
});

test('found or removed leaves the list; 30 days end it until Still needed; three reports hide it', async () => {
  const w = world();
  const a = (await w.call(0, 'POST /api/needs', { body: { title: 'Fresh paneer' } })).need;
  const b = (await w.call(0, 'POST /api/needs', { body: { title: 'Cycle repair' } })).need;
  const c = (await w.call(0, 'POST /api/needs', { body: { title: 'Tuition for class 8' } })).need;
  assert.equal((await w.call(1, 'POST /api/needs/:id/close', { id: a.id, body: { how: 'found' } })).status, 404, 'only the asker');
  assert.equal((await w.call(0, 'POST /api/needs/:id/close', { id: a.id, body: { how: 'found' } })).status, 'found');
  for (const who of [1, 2]) await w.call(who, 'POST /api/needs/:id/report', { id: b.id });
  assert.equal((await w.call(1, 'GET /api/needs', { query: {} })).needs.length, 2, 'two reports: still there');
  await w.call(3, 'POST /api/needs/:id/report', { id: b.id });
  assert.deepEqual((await w.call(1, 'GET /api/needs', { query: {} })).needs.map((n) => n.id), [c.id]);
  w.tick(31 * 864e5);
  assert.equal((await w.call(1, 'GET /api/needs', { query: {} })).needs.length, 0, 'over after 30 days');
  assert.equal((await w.call(1, 'POST /api/needs/:id/too', { id: c.id })).status, 404);
  assert.equal((await w.call(0, 'GET /api/needs/mine')).needs.find((n) => n.id === c.id).status, 'expired');
  assert.equal((await w.call(0, 'POST /api/needs/:id/again', { id: c.id })).need.daysLeft, 30);
  assert.equal((await w.call(1, 'GET /api/needs', { query: {} })).needs.length, 1);
});

test('wired in: the server mounts it, the build includes it, Bazaar opens it', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.match(read('server/server.js'), /createNeeds\(\{ User, rateLimit, windowMs: WINDOW_MS, currencyOf:/);
  const build = read('build_app.mjs');
  assert.ok(build.indexOf('"features/used/used.jsx"') < build.indexOf('"features/needs/needs.jsx"') && build.indexOf('"features/needs/needs.jsx"') < build.indexOf('"features/bazaar/bazaar.jsx"'), 'after Used, before Bazaar');
  assert.match(read('frontend/features/bazaar/bazaar.jsx'), /data-testid="bazaar-needs" aria-label="Needed nearby: what people near you are asking for"/);
  const ui = read('frontend/features/needs/needs.jsx');
  assert.match(ui, /title="Needed nearby" subtitle="What people are asking for"/);
  assert.ok(!/\block(ed)?\b/i.test(ui.replace(/Location is blocked/g, '')), 'no "locked" wording');
});

test('a Bazaar search that finds nobody offers to ask for it, with the words carried over', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const bz = read('frontend/features/bazaar/bazaar.jsx');
  assert.match(bz, /\{query && !activeCount && typeof NeedFromSearch === "function" \? <div style=\{\{ marginTop: 14 \}\}><NeedFromSearch query=\{query\} here=\{here \|\| quietHere\} onAsk=\{\(words\) => \{ setNeedsAsk\(words\); setNeedsOpen\(true\); \}\}/);
  assert.match(bz, /<NeedsMarket here=\{here\} onHere=\{\(p\) => setHere\(p\)\} onClose=\{closeNeeds\} startAsk=\{needsAsk\}/);
  const ui = read('frontend/features/needs/needs.jsx');
  assert.match(ui, /useStateNd\(startAsk \? "ask" : "home"\)/, 'the ask screen comes first');
  assert.match(ui, /useStateNd\(String\(initialTitle \|\| ""\)\.slice\(0, 80\)\)/, 'with the searched words in it');
  assert.match(ui, /needsApi\.list\(\{ q: words\.slice\(0, 40\), here \}\)/, 'an ask already made nearby is shown instead of a second one');
  assert.match(ui, /data-testid="need-search-too"/);
  assert.match(ui, /Nobody sells "\{words\}" near you yet/);
});
