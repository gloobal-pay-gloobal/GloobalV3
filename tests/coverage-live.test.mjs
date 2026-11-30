// GLOOBAL Coverage · Payments right now (30 Nov): the last second, minute
// and hour, and when the last payment was. Counts only, one answer kept for
// two seconds, and the home screen asks again every five. Stand-in
// collection — no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const Transaction = require('../server/models/Transaction');

const T0 = Date.parse('2026-11-30T12:00:00.000Z');
// Payments at these many milliseconds before T0; one failed, one a top-up.
const rows = [300, 900, 20000, 59000, 61000, 3500000, 3700000].map((ago) => ({ type: 'send', status: 'success', createdAt: new Date(T0 - ago) }))
  .concat([{ type: 'send', status: 'failed', createdAt: new Date(T0 - 100) }, { type: 'topup', status: 'success', createdAt: new Date(T0 - 100) }]);
let asked = 0;
const hit = (r, f) => r.type === f.type && r.status === f.status && (!f.createdAt || ((!f.createdAt.$gte || r.createdAt >= f.createdAt.$gte) && (!f.createdAt.$lt || r.createdAt < f.createdAt.$lt)));
Transaction.countDocuments = async (f) => { asked += 1; return rows.filter((r) => hit(r, f)).length; };
Transaction.findOne = (f) => ({ sort: () => ({ lean: async () => rows.filter((r) => hit(r, f)).sort((a, b) => b.createdAt - a.createdAt)[0] || null }) });
const { liveNow } = require('../server/lib/coverageView');

test('counts successful payments in the last second, minute and hour, and names no one', async () => {
  const live = await liveNow({ now: new Date(T0) });
  assert.deepEqual([live.second, live.minute, live.hour], [2, 4, 6]);
  assert.equal(live.lastAt, new Date(T0 - 300).toISOString());
  assert.deepEqual(Object.keys(live).sort(), ['everySeconds', 'hour', 'lastAt', 'minute', 'now', 'second', 'success'], 'counts and times only');
});

test('one answer is kept for two seconds, then counted again', async () => {
  const before = asked;
  const again = await liveNow({ now: new Date(T0 + 1500) });
  assert.equal(asked, before, 'not counted again inside two seconds');
  assert.equal(again.now, new Date(T0).toISOString());
  const later = await liveNow({ now: new Date(T0 + 2500) });
  assert.equal(asked, before + 3);
  assert.deepEqual([later.second, later.minute, later.hour], [0, 3, 6]);
});

test('wired in: its own route and limit, and the home screen asks every five seconds', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const server = read('server/server.js');
  assert.match(server, /app\.get\('\/api\/coverage\/live', coverageLiveLimit, async/);
  assert.match(server, /rateLimit\(\{ name: 'coverage-live', max: 900, windowMs: WINDOW_MS \}\)/);
  assert.match(read('backend/services/api/gloobalApi.js'), /gloobalApiClient\.get\("\/api\/coverage\/live", \{ timeoutMs: 8000 \}\)/);
  const ui = read('frontend/features/coverage/CoverageDashboard.jsx');
  assert.ok(ui.indexOf('label="Money over time"') < ui.indexOf('    <CoverageLive />') && ui.indexOf('    <CoverageLive />') < ui.indexOf('    <CoverageSizeToday currency') && ui.indexOf('    <CoverageSizeToday currency') < ui.indexOf('<CoverageSection title="Can you trust these numbers?"'), 'chart, then Payments right now, then Payment size');
  assert.match(ui, /aria-expanded=\{open\} data-testid="coverage-live-toggle"/, 'closed until tapped, with a side arrow');
  assert.match(ui, /\[\["This second", live && live\.second\], \["This minute", live && live\.minute\], \["This hour", live && live\.hour\]\]/, 'three rows, one under another');
  assert.match(ui, /if \(typeof document !== "undefined" && document\.hidden\)/, 'it does not ask while the screen is hidden');
  assert.match(ui, /"not answering · trying again"/, 'never an old figure shown as live');
});
