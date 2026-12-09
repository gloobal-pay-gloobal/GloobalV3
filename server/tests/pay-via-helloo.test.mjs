// A payment made in Helloo records what actually paid it (9 Dec 2026):
// "GLOOBAL Bank · via Helloo", "GLOOBAL PayLater · via Helloo", … — never
// just "helloo". No database.
//
//   node --test tests/pay-via-helloo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { payMethodFor } = require('../lib/payVia');

test('Helloo sends the method and via: the label is the method, then "via Helloo"', () => {
  const bank = payMethodFor({ payMethod: 'Gloobal Bank', via: 'helloo' });
  assert.equal(bank.method, 'Gloobal Bank');
  assert.equal(bank.via, 'helloo');
  assert.equal(bank.withVia('GLOOBAL Bank'), 'GLOOBAL Bank · via Helloo');
  // The server's own split labels keep the method first, so /paylater/i and
  // /essentials/i (PayLater's list, the badges, history) still find it.
  assert.equal(bank.withVia('GLOOBAL PayLater + GLOOBAL Bank'), 'GLOOBAL PayLater + GLOOBAL Bank · via Helloo');
  assert.match(bank.withVia('My Essentials'), /essentials/i);
});

test('an older Helloo build that sends "helloo" alone was paying from the bank, and says so', () => {
  const old = payMethodFor({ payMethod: 'helloo' });
  assert.equal(old.method, 'GLOOBAL Bank');
  assert.equal(old.via, 'helloo');
  assert.equal(old.withVia(old.method), 'GLOOBAL Bank · via Helloo');
  assert.equal(payMethodFor({ payMethod: 'Helloo ' }).method, 'GLOOBAL Bank');
});

test('a payment made in GLOOBAL is unchanged, and an unknown via is ignored', () => {
  const g = payMethodFor({ payMethod: 'Gloobal PayLater' });
  assert.equal(g.method, 'Gloobal PayLater');
  assert.equal(g.via, '');
  assert.equal(g.withVia('GLOOBAL PayLater'), 'GLOOBAL PayLater');
  assert.equal(payMethodFor({ payMethod: 'Gloobal Bank', via: 'somewhere' }).via, '');
  assert.equal(payMethodFor({}).method, '');
  // Helloo's own reach and give-back payments keep their exact names.
  assert.equal(payMethodFor({ payMethod: 'helloo-reach' }).method, 'helloo-reach');
});

test('the payment route records it, and says via on the row', () => {
  const src = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(src, /const \{ method: cleanPayMethod, via: viaClean, withVia \} = payMethodFor\(\{ payMethod, via \}\);/);
  assert.match(src, /payMethod: withVia\(paySplit \? paySplit\.label : \(cleanPayMethod \|\| null\)\) \|\| null,\n\s+via: viaClean \|\| null,/);
  assert.match(src, /'metadata\.payMethod': withVia\('GLOOBAL Bank'\)/);
});

test("Helloo's chat says which side of the other person it is with", () => {
  const src = readFileSync(new URL('../lib/helloo.js', import.meta.url), 'utf8');
  assert.match(src, /out\.side = rawCard\.handle && \(rawCard\.shopOnly \|\| side !== 'self'\) \? 'shop' : 'self';/);
});
