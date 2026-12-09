// GLOOBAL Coverage · Payment size (30 Nov): the lowest, average and highest
// payment of the period, in the reader's currency. The average always; the
// lowest and highest only from five payments, so neither points at one
// person's payment. No database: the folding is given its groups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const { foldWindow, paymentSize, startOfDayIn, periodWindow } = require('../server/lib/coverageView');

const group = (cur, total, n, min, max, bucket = '2026-11-30') => ({ _id: { bucket, partyId: 'p', snapshotIso: 'IN', sourceCurrency: cur, destinationCurrency: cur }, sourceTotal: total, destinationTotal: total, shareTotal: 0, transactions: n, exactRows: n, sourceMin: min, sourceMax: max });
const fold = (groups) => foldWindow(groups, { accountCountries: new Map(), rateTo: async (c) => (c === 'USD' ? 90 : null), target: 'INR' });

test('lowest and highest are single payments, converted like the money; average is money over payments', async () => {
  // Rupees: 4 payments, 50 to 2,000. Dollars: 2 payments of 1 and 30 (90 and 2,700 rupees).
  const cur = await fold([group('INR', 3050, 4, 50, 2000), group('USD', 31, 2, 1, 30)]);
  assert.equal(cur.payments, 6);
  assert.equal(Math.round(cur.money), 3050 + 31 * 90);
  const size = paymentSize(cur);
  assert.deepEqual([size.lowest, size.highest, size.minPayments], [50, 2700, 5]);
  assert.equal(size.average, Math.round(((3050 + 2790) / 6) * 100) / 100);
});

test('the period view: under five payments only the average is given', async () => {
  const size = paymentSize(await fold([group('INR', 900, 3, 100, 500)]));
  assert.deepEqual([size.lowest, size.average, size.highest], [null, 300, null]);
});

test("today's payment size: lowest, average and highest from the first payment (9 Dec)", async () => {
  const one = paymentSize(await fold([group('INR', 250, 1, 250, 250)]), 1);
  assert.deepEqual([one.lowest, one.average, one.highest, one.minPayments], [250, 250, 250, 1]);
  const three = paymentSize(await fold([group('INR', 900, 3, 100, 500)]), 1);
  assert.deepEqual([three.lowest, three.average, three.highest], [100, 300, 500]);
  assert.deepEqual(paymentSize(await fold([]), 1), { average: null, lowest: null, highest: null, minPayments: 1 });
});

test('the card says which way a figure moved, and a new day is not a move', () => {
  const ui = readFileSync(new URL('../frontend/features/coverage/CoverageDashboard.jsx', import.meta.url), 'utf8');
  const body = ui.slice(ui.indexOf('function coverageSizeMoves('), ui.indexOf('function CoverageSizeToday('));
  const moves = new Function(`${body}; return coverageSizeMoves;`)();
  assert.deepEqual(moves({ lowest: 100, average: 300, highest: 500 }, { lowest: 50, average: 280, highest: 500 }), { lowest: 'down', average: 'down' });
  assert.deepEqual(moves({ lowest: 100, average: 300, highest: 500 }, { lowest: 100, average: 320, highest: 900 }), { average: 'up', highest: 'up' });
  assert.deepEqual(moves(null, { lowest: 1, average: 1, highest: 1 }), {});
  assert.deepEqual(moves({ lowest: null, average: null, highest: null }, { lowest: 5, average: 5, highest: 5 }), {});
  assert.match(ui, /last\.current\.from === r\.from && last\.current\.currency === r\.currency/);
});

test('no payments: nothing, not zeros', async () => {
  assert.deepEqual(paymentSize(await fold([])), { average: null, lowest: null, highest: null, minPayments: 5 });
});

test('payment size on the home is TODAY up to now, asked for again every five seconds, not the period on the switch', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const ui = read('frontend/features/coverage/CoverageDashboard.jsx');
  assert.match(ui, /<CoverageSizeToday currency=\{currency\} tz=\{tz\} fullFig=\{fullFig\} \/>/);
  assert.match(ui, /GloobalApi\.getCoverageSize\(currency, tz\)/);
  assert.match(ui, /`Today · up to \$\{asOf\}`/);
  assert.match(ui, /\[\["Lowest", "lowest"\], \["Average", "average"\], \["Highest", "highest"\]\]/);
  assert.match(ui, /Math\.max\(5, Number\(r && r\.everySeconds\) \|\| 5\) \* 1000/);
  assert.ok(!/k\.size\./.test(ui), 'the 7-day figure is not used for this any more');
  const lib = read('server/lib/coverageView.js');
  assert.match(lib, /sourceMin: \{ \$min: '\$sourceAmount' \},\n\s+sourceMax: \{ \$max: '\$sourceAmount' \},/);
  assert.match(lib, /const w = periodWindow\('today', now, zone\);\n  const groups = await windowGroups\(\{ from: w\.from, to: null, bucket: w\.bucket, tz: zone \}\);/, "since midnight in the reader's zone");
  assert.match(lib, /const SIZE_KEEP_MS = 5000;\nconst SIZE_MIN_PAYMENTS = 1;/);
  assert.match(lib, /\.\.\.paymentSize\(cur, SIZE_MIN_PAYMENTS\) \};/);
  assert.match(read('server/server.js'), /app\.get\('\/api\/coverage\/size', coverageLiveLimit, async/);
});

test('payment size is closed until tapped: one row with a side arrow, then three rows one under another', () => {
  const ui = readFileSync(new URL('../frontend/features/coverage/CoverageDashboard.jsx', import.meta.url), 'utf8');
  assert.match(ui, /aria-expanded=\{open\} data-testid="coverage-size-toggle"/);
  assert.match(ui, /\{open \? <div data-testid="coverage-size-rows"/);
});

test('big counts are shortened and a huge change is capped, so nothing spills', () => {
  const ui = readFileSync(new URL('../frontend/features/coverage/CoverageDashboard.jsx', import.meta.url), 'utf8');
  const body = ui.slice(ui.indexOf('function coverageCount(n) {'), ui.indexOf('function CoverageChange('));
  const { coverageCount, coverageChangeText } = new Function(`${body}; return { coverageCount, coverageChangeText };`)();
  assert.deepEqual([0, 7, 1264, 99999, 100000, 2892660, 173559600, 123456789, 4100000000].map(coverageCount), ['0', '7', '1,264', '99,999', '100K', '2.9M', '174M', '123M', '4.1B']);
  assert.deepEqual([16, 99.94, 250, 999, 11326211.8, -7899999].map(coverageChangeText), ['16.0%', '99.9%', '250%', '999%', '999%+', '999%+']);
  assert.match(ui, /\["Payments", coverageCount\(k\.payments\.value\)/);
  assert.match(ui, /\{live \? coverageCount\(value\) : "–"\}/);
});

test("today starts at midnight where the reader is, minutes included: India and Nepal too (9 Dec)", () => {
  const at = new Date('2026-12-09T05:10:00Z'); // 10:40 in India
  assert.equal(startOfDayIn(at, 'Asia/Kolkata').toISOString(), '2026-12-08T18:30:00.000Z');
  assert.equal(startOfDayIn(at, 'Asia/Kathmandu').toISOString(), '2026-12-08T18:15:00.000Z');
  assert.equal(startOfDayIn(at, 'UTC').toISOString(), '2026-12-09T00:00:00.000Z');
  assert.equal(startOfDayIn(at, 'America/New_York').toISOString(), '2026-12-09T05:00:00.000Z');
  assert.equal(startOfDayIn(new Date('2026-12-09T03:00:00Z'), 'America/New_York').toISOString(), '2026-12-08T05:00:00.000Z');
  // Daylight saving: the day of the change in Europe.
  assert.equal(startOfDayIn(new Date('2026-03-29T12:00:00Z'), 'Europe/London').toISOString(), '2026-03-29T00:00:00.000Z');
  assert.equal(startOfDayIn(new Date('2026-10-25T12:00:00Z'), 'Europe/London').toISOString(), '2026-10-24T23:00:00.000Z');
  // A payment at 00:10 in India is today's.
  const w = periodWindow('today', new Date('2026-12-08T19:00:00Z'), 'Asia/Kolkata');
  assert.ok(new Date('2026-12-08T18:40:00Z') >= w.from, '00:10 in India is inside today');
});
