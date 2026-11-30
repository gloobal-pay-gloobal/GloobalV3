// GLOOBAL Coverage · Payment size (30 Nov): the lowest, average and highest
// payment of the period, in the reader's currency. The average always; the
// lowest and highest only from five payments, so neither points at one
// person's payment. No database: the folding is given its groups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../server/package.json', import.meta.url));
const { foldWindow, paymentSize } = require('../server/lib/coverageView');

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

test('under five payments only the average is given', async () => {
  const size = paymentSize(await fold([group('INR', 900, 3, 100, 500)]));
  assert.deepEqual([size.lowest, size.average, size.highest], [null, 300, null]);
});

test('no payments: nothing, not zeros', async () => {
  assert.deepEqual(paymentSize(await fold([])), { average: null, lowest: null, highest: null, minPayments: 5 });
});

test('the home shows the three figures for the chosen period', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const ui = read('frontend/features/coverage/CoverageDashboard.jsx');
  assert.match(ui, /\[\["Lowest", k\.size\.lowest\], \["Average", k\.size\.average\], \["Highest", k\.size\.highest\]\]/);
  assert.match(ui, /data-testid="coverage-size"/);
  assert.match(read('server/lib/coverageView.js'), /sourceMin: \{ \$min: '\$sourceAmount' \},\n\s+sourceMax: \{ \$max: '\$sourceAmount' \},/);
});
