// GLOOBAL staff · what the public reported, and what pays by itself
// (30 Nov). Staff see everything reported or hidden in Needed nearby, Used
// and Social, with who posted it and how many reported it — never who
// reported; restore and hide need a reason and are written to the audit
// log. Stand-in collections — no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const mongoose = require('mongoose');
const { createStaffReview } = require('../server/lib/staffReview');

const id = () => new mongoose.Types.ObjectId();
const same = (a, b) => String(a) === String(b);
function world() {
  const users = [{ _id: id(), fullName: 'Asha Rao', symbolId: 'ID-ASHA' }, { _id: id(), fullName: 'Bharat Jain', symbolId: 'ID-BHARAT' }];
  const doc = (o) => Object.assign({ _id: id(), createdAt: new Date('2026-11-29'), updatedAt: new Date('2026-11-30'), save: async function () { return this; } }, o);
  const needs = [doc({ owner: users[0]._id, title: 'Fresh paneer', area: 'Scheme 2', status: 'open', reports: [id()] }), doc({ owner: users[1]._id, title: 'Bad ask', area: '', status: 'hidden', reports: [id(), id(), id()] }), doc({ owner: users[0]._id, title: 'Clean ask', status: 'open', reports: [] })];
  const used = [doc({ owner: users[1]._id, title: 'Old cycle', area: 'Kala Kuan', status: 'live', reports: [id(), id()] })];
  const posts = [doc({ author: users[0]._id, caption: 'A fine post', format: 'post', hiddenAt: new Date(), removedAt: null }), doc({ author: users[0]._id, caption: '', format: 'reel', hiddenAt: null, removedAt: null })];
  const links = [1, 2, 3].map((n) => ({ kind: 'report', to: posts[0]._id, reason: n === 3 ? 'spam' : 'rude' })).concat([{ kind: 'report', to: posts[1]._id, reason: 'spam' }]);
  const status = (list, open) => ({ find: () => ({ sort: () => ({ limit: () => ({ lean: async () => list.filter((d) => d.status === 'hidden' || (d.status === open && d.reports.length)) }) }) }), findById: async (i) => list.find((d) => same(d._id, i)) || null });
  const SocialPost = { find: (f) => ({ sort: () => ({ limit: () => ({ lean: async () => posts.filter((d) => !d.removedAt && (d.hiddenAt || f.$or[1]._id.$in.some((x) => same(x, d._id)))) }) }) }), findById: async (i) => posts.find((d) => same(d._id, i)) || null };
  const SocialLink = { find: () => ({ select: () => ({ sort: () => ({ limit: () => ({ lean: async () => links.slice() }) }) }) }), countDocuments: async (f) => links.filter((l) => same(l.to, f.to)).length, deleteMany: async (f) => { for (let i = links.length - 1; i >= 0; i -= 1) if (same(links[i].to, f.to)) links.splice(i, 1); } };
  const places = [
    { _id: id(), userId: users[0]._id, name: 'Flat', counterpartySymbolId: 'ID-OWNER', amount: 12000, currency: 'INR', dueDay: 1, mode: 'auto', purpose: 'rent', mandateAt: new Date(), attempts: [{ month: '2026-11', outcome: 'paid', at: new Date() }] },
    { _id: id(), userId: users[1]._id, name: 'Milk', counterpartySymbolId: 'ID-DAIRY', amount: 1800.5, currency: 'INR', dueDay: 5, mode: 'auto', purpose: 'autopay', mandateAt: new Date(), attempts: [{ month: '2026-10', outcome: 'paid', at: new Date() }, { month: '2026-11', outcome: 'short', at: new Date('2026-11-05') }] },
    { _id: id(), userId: users[1]._id, name: 'Shop', counterpartySymbolId: 'ID-SHOP', amount: 500, currency: 'INR', dueDay: 9, mode: 'ask', purpose: 'autopay', mandateAt: null, attempts: [] },
  ];
  const RentPlace = { find: () => ({ select: () => ({ sort: () => ({ limit: () => ({ lean: async () => places }) }) }) }) };
  const User = { find: (f) => ({ select: () => ({ lean: async () => users.filter((u) => f._id.$in.some((x) => same(x, u._id))) }) }) };
  const audits = [];
  const staff = { audit: (req, who, action, st, message, meta) => audits.push({ action, message, meta }), requireStaff: (roles, action) => Object.assign((q, s, n) => n(), { roles, action }) };
  const review = createStaffReview({ staff, User, Need: status(needs, 'open'), UsedItem: status(used, 'live'), SocialPost, SocialLink, RentPlace, lookupLimit: () => {}, writeLimit: () => {} });
  const req = (kind, i, reason) => ({ params: { kind, id: String(i) }, body: { reason }, staff: { _id: id(), fullName: 'Sanjeev Santosh' } });
  return { review, needs, used, posts, links, audits, req };
}

test('the queue lists everything reported or hidden, hidden first, with who posted it and a count — never who reported', async () => {
  const w = world();
  const r = await w.review.reports({});
  assert.deepEqual(r.items.map((i) => [i.kind, i.title, i.hidden, i.reports]), [['need', 'Bad ask', true, 3], ['post', 'A fine post', true, 3], ['used', 'Old cycle', false, 2], ['need', 'Fresh paneer', false, 1], ['post', 'A reel with no words', false, 1]]);
  assert.deepEqual(r.counts, { hidden: 2, reported: 3, byKind: { need: 2, used: 1, post: 2 } });
  assert.deepEqual(r.items[1].by, { name: 'Asha Rao', gloobalId: 'ID-ASHA' });
  assert.deepEqual(r.items[1].reasons, ['rude', 'spam'], 'Social keeps the reasons people gave');
  assert.ok(!JSON.stringify(r).includes('reporter') && r.items.every((i) => typeof i.reports === 'number'));
  assert.deepEqual((await w.review.reports({ kind: 'used' })).items.map((i) => i.title), ['Old cycle']);
  assert.equal((await w.review.reports({ show: 'hidden' })).items.length, 2);
});

test('restore shows it again and clears its reports; it needs a reason and is written down', async () => {
  const w = world();
  assert.equal((await w.review.act(w.req('need', w.needs[1]._id, ''), 'restore')).body.code, 'reason');
  const r = await w.review.act(w.req('need', w.needs[1]._id, 'A real ask, reported by a rival'), 'restore');
  assert.deepEqual([r.status, r.body.hidden, r.body.reports], [200, false, 0]);
  assert.deepEqual([w.needs[1].status, w.needs[1].reports.length], ['open', 0]);
  const p = await w.review.act(w.req('post', w.posts[0]._id, 'Nothing wrong with it'), 'restore');
  assert.deepEqual([p.body.hidden, p.body.reports, w.posts[0].hiddenAt, w.links.length], [false, 0, null, 1], "Social's report links go too, or the next report would hide it again");
  assert.deepEqual(w.audits.map((a) => a.action), ['report.restore', 'report.restore']);
  assert.match(w.audits[0].message, /^Needed nearby: "Bad ask" shown again by Sanjeev — A real ask, reported by a rival$/);
  assert.equal((await w.review.act(w.req('need', w.needs[2]._id, 'nothing to do'), 'restore')).status, 409);
});

test('hide takes it down at once, without waiting for three reports', async () => {
  const w = world();
  const r = await w.review.act(w.req('used', w.used[0]._id, 'Stolen goods'), 'hide');
  assert.deepEqual([r.status, r.body.hidden, w.used[0].status], [200, true, 'hidden']);
  assert.equal((await w.review.act(w.req('used', w.used[0]._id, 'Stolen goods'), 'hide')).status, 409);
  assert.equal((await w.review.act(w.req('nothing', w.used[0]._id, 'because'), 'hide')).status, 404);
});

test('autopays: how many run by themselves, what they add up to, and the ones that did not go through', async () => {
  const a = await world().review.autopays();
  assert.deepEqual([a.saved, a.byItself, a.asks], [3, 2, 1]);
  assert.deepEqual(a.totals, [{ currency: 'INR', count: 2, monthly: 13800.5, rent: 1, autopay: 1 }]);
  assert.deepEqual(a.trouble.map((t) => [t.name, t.purpose, t.outcome, t.month, t.by.name]), [['Milk', 'autopay', 'short', '2026-11', 'Bharat Jain']]);
});

test('who may: reading is Admin, Support and Risk; changing is Admin and Risk; autopays is Admin, Finance and Support', () => {
  const routes = [];
  const app = { get: (p, l, guard) => routes.push(['GET', p, guard.roles, guard.action]), post: (p, l, guard) => routes.push(['POST', p, guard.roles, guard.action]) };
  world().review.mount(app);
  assert.deepEqual(routes, [
    ['GET', '/api/admin/reports', ['admin', 'support', 'risk'], 'view.reports'],
    ['POST', '/api/admin/reports/:kind/:id/restore', ['admin', 'risk'], 'report.restore'],
    ['POST', '/api/admin/reports/:kind/:id/hide', ['admin', 'risk'], 'report.hide'],
    ['GET', '/api/admin/autopays', ['admin', 'finance', 'support'], 'view.autopays'],
  ]);
  assert.match(readFileSync(new URL('../server/server.js', import.meta.url), 'utf8'), /require\('\.\/lib\/staffReview'\)\.createStaffReview\(\{ staff: admin, User, lookupLimit, writeLimit \}\)\.mount\(app\);/);
});
