// The number on the app's icon (30 Nov): what the account has not seen yet
// — messages, payments, missed calls — on GLOOBAL's and Helloo's home-screen
// icon. Every push carries the count, the service worker sets it while the
// app is closed, and the app sets it while open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const push = require('../server/services/pushService');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('every push carries the count for its own app, counted as it is sent', async () => {
  const asked = [];
  push.setBadgeCounter(async (userId, app) => { asked.push([userId, app]); return app === 'helloo' ? 7 : app === 'staff' ? undefined : 3; });
  assert.deepEqual(await push.withBadge('u1', { title: 'Paid' }, undefined), { title: 'Paid', badge: 3 });
  assert.deepEqual(await push.withBadge('u1', { title: 'Hi' }, 'helloo'), { title: 'Hi', badge: 7 });
  assert.deepEqual(await push.withBadge('u1', { title: 'Desk' }, 'staff'), { title: 'Desk' }, 'the staff site has no number');
  assert.deepEqual(asked, [['u1', undefined], ['u1', 'helloo'], ['u1', 'staff']]);
});

test('a push that says its own number keeps it; a counter that fails changes nothing', async () => {
  push.setBadgeCounter(async () => 5);
  assert.deepEqual(await push.withBadge('u', { title: 'x', badge: 0 }), { title: 'x', badge: 0 });
  push.setBadgeCounter(async () => { throw new Error('database away'); });
  assert.deepEqual(await push.withBadge('u', { title: 'x' }), { title: 'x' }, 'the notice still goes');
  push.setBadgeCounter(async () => 12345678);
  assert.equal((await push.withBadge('u', {})).badge, 9999);
  push.setBadgeCounter(null);
  assert.deepEqual(await push.withBadge('u', { title: 'x' }), { title: 'x' });
});

test("GLOOBAL's worker reads the number and sets or clears the icon; without one it leaves the icon alone", async () => {
  const sw = await import('../gloobal-essentials-preview/src/push-sw-core.js');
  assert.equal(sw.gloobalParsePushPayload(JSON.stringify({ title: 'Paid', body: 'x', badge: 4 })).badge, 4);
  assert.equal(sw.gloobalParsePushPayload(JSON.stringify({ title: 'Paid', body: 'x' })).badge, null);
  assert.equal(sw.gloobalParsePushPayload(JSON.stringify({ title: 'Paid', body: 'x', badge: '4' })).badge, null, 'only a real number');
  const calls = [];
  const self = { navigator: { setAppBadge: async (n) => { calls.push(['set', n]); }, clearAppBadge: async () => { calls.push(['clear']); } } };
  await sw.gloobalApplyBadge(self, 4); await sw.gloobalApplyBadge(self, 0); await sw.gloobalApplyBadge(self, null);
  assert.deepEqual(calls, [['set', 4], ['clear']]);
  assert.equal(sw.gloobalApplyBadge({}, 3), null, 'a phone that cannot set it: nothing happens');
});

test('who counts what: Helloo its unread messages and unseen missed calls, GLOOBAL its unread notifications', () => {
  const server = read('server/server.js');
  assert.match(server, /pushService\.setBadgeCounter\(async \(userId, app\) => \{\n  if \(app === 'staff'\) return undefined;\n  if \(app === 'helloo'\) return \(await helloo\.badgeFor\(userId\)\)\.total;\n  return Notification\.countDocuments\(\{ userId, readAt: null \}\);/);
  const helloo = read('server/lib/helloo.js');
  // Since update 74 every side of the person counts (personal and each shop
  // they run), so the same rules run per side (`id`).
  assert.match(helloo, /const open = all\.filter\(\(c\) => \{ const st = stateOf\(c, id\); return !st\.private &&/, 'a private chat makes no sign');
  assert.match(helloo, /HellooCall\.find\(\{ calleeId: \{ \$in: ids \}, status: \{ \$in: \['missed', 'cancelled'\] \}, createdAt: \{ \$gt: since \} \}\)/, 'a call they declined themselves is one they saw');
  assert.match(helloo, /const shops = await User\.find\(\{ shopOwnerId: userId \}\)/, 'every shop the person runs counts too');
  assert.match(helloo, /app\.post\('\/api\/helloo\/calls\/seen', hellooWrite, requireAuth/);
  assert.ok(helloo.indexOf("app.post('/api/helloo/calls/seen'") < helloo.indexOf("app.post('/api/helloo/calls/:id/:action'"), '"seen" is matched before the call actions');
  assert.match(read('server/models/HellooPresence.js'), /callsSeenAt: \{ type: Date, default: null \}/);
  assert.match(read('frontend/App.jsx'), /GloobalApi\.getUnreadNotificationCount\(\)\.then\(gloobalPushSetAppBadge\)\.catch\(\(\) => \{\}\);\n    \};/, 'counted again when the app comes back to the front');
});
